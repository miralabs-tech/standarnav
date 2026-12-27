import { afterEach, describe, expect, it, vi } from "vitest";
import { userEvent } from "vitest/browser";
import { createInputSystem, type InputSystem } from "../input-system";
import { type SpatialPlugin, type SpatialPluginOptions, spatialPlugin } from "./spatial";

const cleanups: VoidFunction[] = [];

afterEach(() => {
  for (const dispose of cleanups.splice(0, cleanups.length)) dispose();
  document.body.querySelector("#nav-root")?.remove();
});

function box(id: string, x: number, y: number, width = 100, height = 40, extra = ""): string {
  return `<button id="${id}" ${extra} style="position:absolute;left:${x}px;top:${y}px;width:${width}px;height:${height}px"></button>`;
}

interface Scene {
  readonly host: HTMLElement;
  readonly plugin: SpatialPlugin;
  readonly input: InputSystem;
  move(direction: "up" | "down" | "left" | "right", source?: "gamepad" | "keyboard"): void;
  arrow(key: string): KeyboardEvent;
  active(): string;
  at(id: string): HTMLElement;
}

function scene(html: string, options: SpatialPluginOptions = {}): Scene {
  const host = document.createElement("div");
  host.id = "nav-root";
  host.style.cssText = "position:fixed;left:0;top:0;width:560px;height:340px";
  host.innerHTML = html;
  document.body.append(host);

  const plugin = spatialPlugin({ root: host, ...options });
  const input = createInputSystem({ plugins: [plugin] });
  cleanups.push(() => {
    input.destroy();
    host.remove();
  });

  return {
    host,
    plugin,
    input,
    move(direction, source = "gamepad"): void {
      const intent = `move${direction[0]?.toUpperCase()}${direction.slice(1)}` as
        | "moveUp"
        | "moveDown"
        | "moveLeft"
        | "moveRight";
      input.emit({ intent, source });
    },
    arrow(key): KeyboardEvent {
      const event = new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      document.dispatchEvent(event);
      return event;
    },
    active: (): string => document.activeElement?.id ?? "",
    at: (id): HTMLElement => host.querySelector(`#${id}`) as HTMLElement,
  };
}

/** A three by three grid of plain buttons, carrying no attributes whatsoever. */
function grid(): string {
  let html = "";
  for (let row = 0; row < 3; row++) {
    for (let column = 0; column < 3; column++) {
      html += box(`c${row}${column}`, column * 120, row * 60);
    }
  }
  return html;
}

describe("spatialPlugin — plain HTML", () => {
  it("makes an unannotated grid navigable with no application code", () => {
    const view = scene(grid());

    view.move("down");
    expect(view.active()).toBe("c00");

    view.move("right");
    expect(view.active()).toBe("c01");
    view.move("down");
    expect(view.active()).toBe("c11");
    view.move("left");
    expect(view.active()).toBe("c10");
    view.move("up");
    expect(view.active()).toBe("c00");
  });

  it("stops at the edge and says so", () => {
    const view = scene(grid());
    const onBounds = vi.fn();
    cleanups.push(view.plugin.onBoundsHit(onBounds));

    view.plugin.focus("#c00");
    view.move("up");

    expect(view.active()).toBe("c00");
    expect(onBounds).toHaveBeenCalledWith("up");
  });

  it("marks the focused element and its container for the styles", () => {
    const view = scene(grid());

    view.plugin.focus("#c11");

    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c11");
    expect(view.host.hasAttribute("data-snav-active")).toBe(true);

    view.move("right");
    expect(document.querySelectorAll("[data-snav-focused]")).toHaveLength(1);
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c12");
  });

  it("skips what is marked ignorable", () => {
    const view = scene(
      box("a", 0, 0) + box("skipme", 120, 0, 100, 40, "data-snav-ignore") + box("b", 240, 0),
    );
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("b");
  });

  it("takes an explicit redirection over the geometry", () => {
    const view = scene(
      box("a", 0, 0, 100, 40, 'data-snav-right="#far"') + box("near", 120, 0) + box("far", 240, 0),
    );
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("far");
  });

  it("ignores a redirection to a target that cannot take the focus", () => {
    const view = scene(
      box("a", 0, 0, 100, 40, 'data-snav-right="#far"') +
        box("near", 120, 0) +
        box("far", 240, 0, 100, 40, "disabled"),
    );
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("near");
    expect(view.at("far").hasAttribute("data-snav-focused")).toBe(false);
  });
});

describe("spatialPlugin — a focus the browser refuses", () => {
  it("steps over the controls of a disabled fieldset", () => {
    const view = scene(
      `${box("a", 0, 0)}<fieldset disabled>${box("b", 120, 0)}</fieldset>${box("c", 240, 0)}`,
    );
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("c");
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c");
    expect(view.at("b").hasAttribute("data-snav-focused")).toBe(false);
  });

  /**
   * A `focus` method that does nothing: the engine cannot tell it from a browser that
   * refuses, and it refuses the same way on every engine. The second `<summary>` that
   * was the witness here until 2026-09-24 is no candidate any more (ADR-0030), and no
   * other element was measured that chromium, firefox and webkit all refuse while the
   * selector still accepts it: the `<embed>` and `<object>` that refuse do so on some
   * engines only, as ADR-0030 records.
   */
  function refusing(): Scene {
    const view = scene(`${box("a", 0, 0)}${box("second", 120, 0)}`);
    // Replaced, not spied on: a spy would call through, and nothing is to happen.
    view.at("second").focus = (): void => {};
    return view;
  }

  it("writes nothing when the focus does not land", () => {
    const view = refusing();
    view.plugin.focus("#a");

    expect(view.plugin.focus("#second")).toBe(false);

    expect(view.active()).toBe("a");
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("a");
  });

  it("reports a move whose target refused the focus as not made", () => {
    const view = refusing();
    view.plugin.focus("#a");

    expect(view.plugin.move("right")).toBe(false);

    expect(view.active()).toBe("a");
    expect(view.at("second").hasAttribute("data-snav-focused")).toBe(false);
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("a");
  });
});

describe("spatialPlugin — the two modes", () => {
  it("leaves the arrow keys to the composites by default", () => {
    const view = scene(grid());
    view.plugin.focus("#c00");

    const event = view.arrow("ArrowRight");

    expect(view.active()).toBe("c00");
    expect(event.defaultPrevented).toBe(false);
  });

  it("still crosses the whole page with a gamepad in composite mode", () => {
    const view = scene(grid());
    view.plugin.focus("#c00");

    view.move("right", "gamepad");

    expect(view.active()).toBe("c01");
  });

  it("gives the arrow keys the run of the page in app mode", () => {
    const view = scene(grid(), { mode: "app" });
    view.plugin.focus("#c00");

    const event = view.arrow("ArrowRight");

    expect(view.active()).toBe("c01");
    expect(event.defaultPrevented).toBe(true);
  });
});

const columns =
  `<div id="left" data-snav="container" style="position:absolute;left:0;top:0;width:100px;height:160px">` +
  box("l1", 0, 0) +
  box("l2", 0, 60) +
  box("l3", 0, 120) +
  `</div>` +
  `<div id="right" data-snav="container" style="position:absolute;left:200px;top:0;width:100px;height:160px">` +
  box("r1", 0, 0) +
  box("r2", 0, 60) +
  box("r3", 0, 120) +
  `</div>`;

describe("spatialPlugin — containers", () => {
  it("bubbles out of a container and enters the next by geometry", () => {
    const view = scene(columns);
    view.plugin.focus("#l2");

    view.move("right");

    expect(view.active()).toBe("r2");
  });

  it("remembers where it left a container", () => {
    const view = scene(columns);
    view.plugin.focus("#l3");
    view.move("right");
    expect(view.active()).toBe("r3");

    view.move("up");
    expect(view.active()).toBe("r2");

    // Geometry alone would answer `l2`; the container's memory answers `l3`.
    view.move("left");
    expect(view.active()).toBe("l3");
  });

  it("enters at the first child when told to", () => {
    const view = scene(
      columns.replace(
        'id="right" data-snav="container"',
        'id="right" data-snav="container" data-snav-enter="first"',
      ),
    );
    view.plugin.focus("#l3");

    view.move("right");

    expect(view.active()).toBe("r1");
  });

  it("falls back to geometry when the remembered child is gone", () => {
    const view = scene(columns);
    view.plugin.focus("#r3");
    view.plugin.focus("#l3");
    document.querySelector("#r3")?.remove();

    view.move("right");

    expect(view.active()).toBe("r2");
  });

  it("refuses to leave in a blocked direction", () => {
    const view = scene(
      columns.replace(
        'id="left" data-snav="container"',
        'id="left" data-snav="container" data-snav-block="right"',
      ),
    );
    view.plugin.focus("#l2");

    view.move("right");

    expect(view.active()).toBe("l2");
  });

  it("refuses to leave a trap at all", () => {
    const view = scene(
      columns.replace(
        'id="left" data-snav="container"',
        'id="left" data-snav="container" data-snav-trap',
      ),
    );
    view.plugin.focus("#l2");

    view.move("right");
    expect(view.active()).toBe("l2");

    view.move("up");
    expect(view.active()).toBe("l1");
  });

  it("wraps round on the axis it was told to", () => {
    const view = scene(
      columns.replace(
        'id="left" data-snav="container"',
        'id="left" data-snav="container" data-snav-wrap="y"',
      ),
    );
    view.plugin.focus("#l3");

    view.move("down");

    expect(view.active()).toBe("l1");
  });
});

describe("spatialPlugin — imperative surface", () => {
  it("lets a machine veto a move before the focus goes anywhere", () => {
    const view = scene(grid());
    view.plugin.focus("#c00");
    cleanups.push(
      view.plugin.onWillMove((event) => {
        if (event.to.id === "c01") event.preventDefault();
      }),
    );

    view.move("right");

    expect(view.active()).toBe("c00");
  });

  it("focuses the first candidate of a container on demand", () => {
    const view = scene(columns);

    const found = view.plugin.focusFirst(document.querySelector("#right"));

    expect(found).toBe(true);
    expect(view.active()).toBe("r1");
  });

  it("reports a target it cannot find", () => {
    const view = scene(grid());

    expect(view.plugin.focus("#nothing")).toBe(false);
  });
});

/**
 * The right stick scrolls the page, and needs nothing focused to do it.
 *
 * input.md §3 says the stick's scroll is independent of the focus. Before
 * 2026-09-14 the engine read the scroller off the focused element's ancestors and
 * stopped at the root, which on a page is `body` — an element whose `scrollTop` is
 * 0 for ever in standards mode, because the document scrolls through `<html>`. So
 * the stick moved nothing on any page of the documentation site, and a page with
 * no focusable in it could not be read past the fold at all. The host here is
 * `position: fixed`, so it is the spacer that makes the document scroll.
 */
describe("spatialPlugin — the right stick", () => {
  function tallDocument(): void {
    const spacer = document.createElement("div");
    spacer.id = "spacer";
    spacer.style.cssText = "height:4000px";
    document.body.append(spacer);
    cleanups.push(() => {
      spacer.remove();
      document.scrollingElement?.scrollTo(0, 0);
    });
  }

  function pageTop(): number {
    return document.scrollingElement?.scrollTop ?? 0;
  }

  it("scrolls the document when nothing has the focus", () => {
    tallDocument();
    // The site's own configuration, and it is the whole case: with no `root` the
    // plugin roots itself at `body`, and a walk that starts from `body` — which
    // is what `activeElement` answers once nothing has the focus — stops there.
    // Rooted at the test host instead, the same walk climbed past `body` to
    // `<html>` and the old code passed on a page it never scrolled.
    const input = createInputSystem({ plugins: [spatialPlugin()] });
    cleanups.push(() => input.destroy());
    (document.activeElement as HTMLElement | null)?.blur();
    expect(document.activeElement).toBe(document.body);

    input.emit({ intent: "scrollY", source: "gamepad", value: 1 });

    expect(pageTop()).toBeGreaterThan(0);
  });

  it("scrolls the document from a focused control whose ancestors do not scroll", () => {
    tallDocument();
    const view = scene(grid());
    view.plugin.focus("#c00");

    view.input.emit({ intent: "scrollY", source: "gamepad", value: 1 });

    expect(pageTop()).toBeGreaterThan(0);
  });

  it("prefers the focused control's own scroller to the page", () => {
    tallDocument();
    const view = scene(
      `<div id="list" style="position:absolute;left:0;top:0;width:200px;height:100px;overflow:auto">` +
        `<div style="height:800px">${box("inside", 0, 0)}</div></div>`,
    );
    view.plugin.focus("#inside");
    const list = document.querySelector<HTMLElement>("#list");
    if (list === null) throw new Error("no list");

    view.input.emit({ intent: "scrollY", source: "gamepad", value: 1 });

    expect(list.scrollTop).toBeGreaterThan(0);
    expect(pageTop()).toBe(0);
  });

  it("reports nothing to scroll when the page fits, rather than scrolling something else", () => {
    const view = scene(grid());
    (document.activeElement as HTMLElement | null)?.blur();

    view.input.emit({ intent: "scrollY", source: "gamepad", value: 1 });

    expect(pageTop()).toBe(0);
  });
});

/**
 * The trap that caught two components in one day (2026-09-05), pinned at the engine
 * because the rule is the engine's and not any component's.
 *
 * `collectNavNodes` filters on `[data-snav-ignore]` and a zero-size rect, and
 * `isFocusable` (`focus/tabbable.ts:52-59`) checks the selector, `disabled`,
 * visibility and `inert` — **never `aria-hidden`**. So a control taken out of the
 * tab order on purpose, because the keyboard already reaches what it does, is still
 * a d-pad target; and one that is *also* `aria-hidden` is a target a screen reader
 * has nothing at all to say about.
 *
 * Both readings are deliberate and neither is a bug in the engine: a roving
 * collection's items are `tabindex="-1"` precisely so that the container owns one
 * tab stop, and steering to them is the whole point of the d-pad. Which is why the
 * remedy is an opt-out and not a filter — `toast.connect.ts:85` was the first to
 * take it, `search-field:clear-trigger` and `date-field`'s two steppers the next.
 *
 * The three cases below have to be read together: the first says the trap exists,
 * the second says the opt-out closes it, and the third is what stops someone
 * "fixing" the first by dropping every `tabindex="-1"` and taking every collection
 * in the library out of the gamepad's reach.
 */
describe("what a d-pad will and will not steer to", () => {
  it("steers to a focusable the tab order skipped, aria-hidden included", () => {
    const view = scene(
      box("segment", 0, 0, 60, 40) +
        box("stepper", 80, 0, 24, 40, 'tabindex="-1" aria-hidden="true"'),
    );
    view.plugin.focus("#segment");

    view.move("right");

    expect(view.active()).toBe("stepper");
  });

  it("skips it once it says so, and lands on what is behind it", () => {
    const view = scene(
      box("segment", 0, 0, 60, 40) +
        box("stepper", 80, 0, 24, 40, 'tabindex="-1" aria-hidden="true" data-snav-ignore') +
        box("next", 160, 0, 60, 40),
    );
    view.plugin.focus("#segment");

    view.move("right");

    expect(view.active()).toBe("next");
  });

  it("still steers to a roving item, which is the d-pad's whole job", () => {
    const view = scene(box("first", 0, 0, 80, 40) + box("second", 100, 0, 80, 40, 'tabindex="-1"'));
    view.plugin.focus("#first");

    view.move("right");

    expect(view.active()).toBe("second");
  });
});

/**
 * ADR-0034. A scrolling group gets `tabindex="-1"` so Firefox does not make it a tab
 * stop of its own, which puts it in `FOCUSABLE_SELECTOR`; it holds the controls, so it
 * is the larger box and the nearest edge, and it won every move into the group.
 */
describe("a focusable host that holds focusables", () => {
  function hosted(attributes: string): string {
    return (
      box("above", 0, 0, 100, 40) +
      `<div id="host" ${attributes} style="position:absolute;left:0;top:80px;width:400px;height:60px;overflow:auto">` +
      box("one", 200, 10, 80, 40) +
      box("two", 300, 10, 80, 40) +
      `</div>`
    );
  }

  it("is never the target of a move, and its children are", () => {
    const view = scene(hosted('tabindex="-1"'));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("one");
  });

  it("is entered as a container when it is also declared one", () => {
    const view = scene(hosted('tabindex="-1" data-snav="container" data-snav-enter="first"'));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("one");
  });

  it("is entered as a container when it is declared one and stays in the tab order", () => {
    const view = scene(hosted('tabindex="0" data-snav="container" data-snav-enter="first"'));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("one");
  });

  it("stays a target while it holds nothing focusable", () => {
    const view = scene(
      box("above", 0, 0, 100, 40) +
        `<div id="host" tabindex="-1" style="position:absolute;left:0;top:80px;width:400px;height:60px"></div>`,
    );
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("host");
  });

  it("keeps an editing host that holds a control, whatever its tabIndex reads", () => {
    const view = scene(hosted('contenteditable="true"'));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("host");
  });

  it("keeps a host that is in the tab order and not a container", () => {
    const view = scene(hosted('tabindex="0"'));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("host");
  });
});

/**
 * A rail inside a row inside a page — the ordinary television layout, and the one
 * the inherited suite never built: its only two containers are siblings, so
 * `childContainerOf`, the container-scored-as-one-unit rule and the recursive
 * descent of `enterContainer` had never executed before these cases.
 */
function nested(): string {
  return (
    `<div id="page" data-snav="container" style="position:absolute;left:0;top:0;width:560px;height:340px">` +
    `<div id="row" data-snav="container" style="position:absolute;left:0;top:0;width:560px;height:100px">` +
    `<div id="rail" data-snav="container" style="position:absolute;left:0;top:0;width:260px;height:100px">` +
    box("rail-a", 0, 20, 100, 40) +
    box("rail-b", 120, 20, 100, 40) +
    `</div>` +
    box("row-far", 320, 20, 100, 40) +
    `</div>` +
    box("below", 0, 200, 100, 40) +
    `</div>`
  );
}

describe("spatialPlugin — nested containers", () => {
  it("enters a nested container rather than landing on it", () => {
    const view = scene(nested());
    view.plugin.focus("#below");

    view.move("up");

    // The rail is a candidate of #page scored as one unit; the move descends
    // through row and rail and lands on a real focusable.
    expect(view.active()).toBe("rail-a");
  });

  it("descends recursively, two containers deep", () => {
    const view = scene(nested());
    view.plugin.focus("#row-far");

    view.move("left");

    expect(view.active()).toBe("rail-b");
  });

  it("remembers where it left a nested container and returns there", () => {
    const view = scene(nested());
    view.plugin.focus("#rail-b");
    view.move("down");
    expect(view.active()).toBe("below");

    view.move("up");

    // `last` is the default entry strategy, and the memory is per container.
    expect(view.active()).toBe("rail-b");
  });

  it("marks every container on the active path, and only those", () => {
    const view = scene(nested());

    view.plugin.focus("#rail-a");

    const active = [...document.querySelectorAll("[data-snav-active]")].map((node) => node.id);
    expect(active.sort()).toEqual(["nav-root", "page", "rail", "row"]);

    view.plugin.focus("#below");
    const after = [...document.querySelectorAll("[data-snav-active]")].map((node) => node.id);
    expect(after.sort()).toEqual(["nav-root", "page"]);
  });
});

describe("spatialPlugin — pointerFollowsFocus", () => {
  it("is off in composite mode, so a hover changes nothing", () => {
    const view = scene(grid());
    view.plugin.focus("#c00");

    pointAt(view.at("c22"));

    expect(view.active()).toBe("c00");
  });

  it("is on in app mode, so a mouse and a pad do not fight over two cursors", () => {
    const view = scene(grid(), { mode: "app" });
    view.plugin.focus("#c00");

    pointAt(view.at("c22"));

    expect(view.active()).toBe("c22");
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c22");
  });

  it("bypasses the onWillMove veto, which a hover is not subject to", () => {
    const view = scene(grid(), { mode: "app" });
    const veto = vi.fn((event: { preventDefault(): void }) => event.preventDefault());
    view.plugin.focus("#c00");
    cleanups.push(view.plugin.onWillMove(veto));

    pointAt(view.at("c22"));

    // Deliberate: the handler calls focusElement and remember directly rather than
    // commit, so a machine that vetoes d-pad moves does not also freeze the mouse.
    expect(view.active()).toBe("c22");
    expect(veto).not.toHaveBeenCalled();
  });
});

describe("spatialPlugin — scrolling the focus into view", () => {
  it("centres when the container asks for it", () => {
    const view = scene(
      `<div id="rail" data-snav="container" data-snav-scroll="center" style="position:absolute;left:0;top:0;width:300px;height:60px">` +
        box("a", 0, 0) +
        box("b", 140, 0) +
        `</div>`,
    );
    view.plugin.focus("#a");
    const spy = vi.spyOn(view.at("b"), "scrollIntoView");

    view.move("right");

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ block: "center", inline: "center" }),
    );
  });

  it("stays at nearest when it does not", () => {
    const view = scene(
      `<div id="rail" data-snav="container" style="position:absolute;left:0;top:0;width:300px;height:60px">` +
        box("a", 0, 0) +
        box("b", 140, 0) +
        `</div>`,
    );
    view.plugin.focus("#a");
    const spy = vi.spyOn(view.at("b"), "scrollIntoView");

    view.move("right");

    expect(spy).toHaveBeenCalledWith(
      expect.objectContaining({ block: "nearest", inline: "nearest" }),
    );
  });
});

describe("spatialPlugin — the candidate filter", () => {
  /**
   * A button cannot be collapsed by width and height alone: Chromium's UA sheet
   * gives it padding, a 2px border and a minimum, so `box(id, x, y, 0, 0)` measures
   * 16 x 6 and never reaches the size filter at all. Measured with Playwright on
   * 2026-09-20. Resetting all three is what makes these fixtures test the thing
   * they are named after.
   */
  function collapsible(id: string, x: number, width: number, height: number): string {
    return (
      `<button id="${id}" style="position:absolute;left:${x}px;top:0;` +
      `width:${width}px;height:${height}px;padding:0;border:0;min-width:0"></button>`
    );
  }

  it("drops an element with no size at all", () => {
    const view = scene(box("a", 0, 0) + collapsible("empty", 120, 0, 0) + box("b", 240, 0));
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("b");
  });

  it("drops one that is flat on a single axis", () => {
    // ADR-0009 C1, accepted for v0: the filter is `width === 0 || height === 0`.
    // The source asked for both, which let a 0 x 40 element take the focus — it
    // paints nothing, so nothing can be seen to have been focused. This is the
    // fixture ADR-0009 required before the rule moved; it now pins the rule it
    // moved to, and putting the operator back fails here.
    const view = scene(box("a", 0, 0) + collapsible("thin", 120, 0, 40) + box("b", 240, 0));
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("b");
  });

  it("keeps an element the width of a hairline", () => {
    // The rule is zero, not small. A 1px divider or a deliberately slim control is
    // a real target and C1 must not reach it.
    const view = scene(box("a", 0, 0) + collapsible("hair", 120, 1, 40) + box("b", 240, 0));
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("hair");
  });
});

describe("spatialPlugin — teardown", () => {
  it("takes its attributes off the page with it", () => {
    const view = scene(grid());
    view.plugin.focus("#c11");
    expect(document.querySelectorAll("[data-snav-focused], [data-snav-active]").length).toBe(2);

    view.input.destroy();

    expect(document.querySelectorAll("[data-snav-focused], [data-snav-active]")).toHaveLength(0);
  });
});

describe("spatialPlugin — the right stick, horizontally and by the numbers", () => {
  function rail(): Scene {
    return scene(
      `<div id="rail" style="position:absolute;left:0;top:0;width:200px;height:60px;overflow:auto;white-space:nowrap">` +
        `<div style="width:2000px;height:20px"></div>` +
        box("a", 0, 20, 100, 40) +
        `</div>`,
    );
  }

  it("scrolls a horizontal container on scrollX", () => {
    const view = rail();
    view.plugin.focus("#a");

    view.input.emit({ intent: "scrollX", source: "gamepad", value: 1 });

    expect(view.at("rail").scrollLeft).toBeGreaterThan(0);
  });

  it("goes the other way on a negative value", () => {
    const view = rail();
    view.plugin.focus("#a");
    view.at("rail").scrollLeft = 400;

    view.input.emit({ intent: "scrollX", source: "gamepad", value: -1 });

    expect(view.at("rail").scrollLeft).toBeLessThan(400);
  });

  it("does nothing at all on a zero value", () => {
    const view = rail();
    view.plugin.focus("#a");

    view.input.emit({ intent: "scrollX", source: "gamepad", value: 0 });

    expect(view.at("rail").scrollLeft).toBe(0);
  });

  it("moves 24 pixels at full deflection, and half that at half", () => {
    // ANALOGUE_SCROLL_RATE, asserted rather than described: it is the difference
    // between a stick that feels like a scroll and one that feels like a jump.
    const view = rail();
    view.plugin.focus("#a");

    view.input.emit({ intent: "scrollX", source: "gamepad", value: 1 });
    expect(view.at("rail").scrollLeft).toBe(24);

    view.at("rail").scrollLeft = 0;
    view.input.emit({ intent: "scrollX", source: "gamepad", value: 0.5 });
    expect(view.at("rail").scrollLeft).toBe(12);
  });

  it("is silent when the plugin was told not to scroll", () => {
    const view = scene(
      `<div id="rail" style="position:absolute;left:0;top:0;width:200px;height:60px;overflow:auto">` +
        `<div style="width:2000px;height:20px"></div>` +
        box("a", 0, 20, 100, 40) +
        `</div>`,
      { analogueScroll: false },
    );
    view.plugin.focus("#a");

    view.input.emit({ intent: "scrollX", source: "gamepad", value: 1 });

    expect(view.at("rail").scrollLeft).toBe(0);
  });
});

describe("spatialPlugin — scroll and rescan", () => {
  /**
   * A real virtualised list, not merely a tall one: the later row does not exist
   * as a focusable until the container has scrolled. A list whose rows are all
   * mounted never reaches this path at all — every row is already a candidate,
   * `findBestCandidate` answers, and nothing scrolls.
   */
  function virtualised(): Scene {
    const view = scene(
      // A declared container, because the walk for a scroller starts at the
      // container the move is leaving, never at the focused element.
      `<div id="list" data-snav="container" style="position:absolute;left:0;top:0;width:200px;height:100px;overflow:auto">` +
        box("row0", 0, 0, 100, 40) +
        `<div id="spacer" style="position:absolute;top:0;left:0;width:1px;height:900px"></div>` +
        `<div id="late" style="display:none"></div>` +
        `</div>`,
    );
    const list = view.at("list");
    list.addEventListener("scroll", () => {
      if (list.scrollTop <= 0) return;
      const late = view.at("late");
      late.innerHTML = box("row1", 0, 0, 100, 40);
      late.style.cssText = `position:absolute;left:0;top:${list.scrollTop + 20}px;width:100px;height:40px`;
    });
    return view;
  }

  it("scrolls when nothing is reachable, then lands a frame later", async () => {
    const view = virtualised();
    view.plugin.focus("#row0");
    const list = view.at("list");
    expect(list.scrollTop).toBe(0);

    view.move("down");

    expect(list.scrollTop).toBeGreaterThan(0);
    // The rescan waits a frame, because an adapter mounts the new rows after the
    // scroll — and waits exactly one, or a list with an unreachable end would run
    // to the bottom on a single press.
    expect(view.active()).toBe("row0");

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    expect(view.active()).toBe("row1");
  });

  it("scrolls four fifths of the viewport, not a whole one", () => {
    // SCROLL_STEP_RATIO. A full page would step past whatever the user was
    // reading; a fifth kept is the overlap that leaves a list legible.
    const view = virtualised();
    view.plugin.focus("#row0");
    const list = view.at("list");

    view.move("down");

    expect(list.scrollTop).toBe(Math.round(0.8 * list.clientHeight));
  });
});

describe("spatialPlugin — the inherited hard limit", () => {
  it("terminates on a container nest deeper than MAX_CONTAINER_DEPTH", () => {
    // Seventeen nested containers, one more than the bound. The case is not that
    // the move succeeds — it is that the walk stops rather than looping.
    let html = "";
    for (let depth = 0; depth < 17; depth++) {
      html += `<div id="d${depth}" data-snav="container" style="position:absolute;left:0;top:0;width:${400 - depth}px;height:${300 - depth}px">`;
    }
    html += box("deep", 0, 0);
    html += "</div>".repeat(17);
    const view = scene(`${html}${box("outside", 300, 200)}`);
    view.plugin.focus("#deep");

    expect(() => {
      view.move("right");
      view.move("down");
    }).not.toThrow();
    expect(view.active()).not.toBe("");
  });
});

describe("spatialPlugin — the WeakRef fallback", () => {
  it("remembers, and forgets a removed child, with no WeakRef at all", () => {
    // ADR-0013's fallback path, and the only thing that ever executes it: WeakRef
    // is Chromium 84 / Safari 14.1 / Firefox 79, so every engine running this
    // suite has one. The constructor is read inside the handle rather than at
    // module scope precisely so this deletion works.
    const saved = Reflect.get(globalThis, "WeakRef");
    Reflect.deleteProperty(globalThis, "WeakRef");
    cleanups.push(() => {
      Reflect.set(globalThis, "WeakRef", saved);
    });
    expect(Reflect.get(globalThis, "WeakRef")).toBeUndefined();

    const view = scene(columns);
    view.plugin.focus("#l3");
    view.move("right");
    expect(view.active()).toBe("r3");
    view.move("up");
    expect(view.active()).toBe("r2");

    // The memory answers, exactly as it does with a real WeakRef.
    view.move("left");
    expect(view.active()).toBe("l3");

    // And a remembered child that leaves the document is not returned: the strong
    // reference drops itself on the first read that finds it detached.
    view.move("right");
    view.at("r2").remove();
    view.plugin.focus("#l1");
    view.move("right");
    expect(view.active()).toBe("r1");
  });
});

describe("spatialPlugin — base scope under a live trap", () => {
  it("keeps a modal navigable by d-pad while the page underneath stays silenced", () => {
    // The intent-bus unit tests pin this rule against fake handlers. This is the
    // only case that runs it against the real plugin, which is the only `base`
    // scope the library has: the engine is pushed at setup and therefore sits
    // below everything a component opens later.
    const view = scene(
      columns.replace(
        'id="right" data-snav="container"',
        'id="right" data-snav="container" data-snav-trap',
      ),
    );
    const pageComponent = vi.fn();
    view.plugin.focus("#r1");

    cleanups.push(view.input.pushScope(pageComponent));
    cleanups.push(view.input.pushScope(() => {}, { trapped: true }));

    view.move("down");

    // The engine moved inside the trapping surface…
    expect(view.active()).toBe("r2");
    // …and the component between the engine and the modal never heard the intent.
    expect(pageComponent).not.toHaveBeenCalled();
  });
});

describe("spatialPlugin — shadow DOM", () => {
  it.skip("steers into an open shadow root (ADR-0008: light DOM only in v0)", () => {
    // Ships skipped on purpose, as the acceptance test of any future attempt —
    // ADR-0008 asks for exactly this fixture so the feature cannot be declared
    // done by inspection. It fails today because getFocusables goes through a
    // plain querySelectorAll, which does not cross a shadow boundary, while
    // `contains` in the same dom module is shadow-aware. That inconsistency is
    // the ADR's own open item.
    const view = scene(`${box("outside", 0, 0)}<div id="host" data-snav="container"></div>`);
    const host = view.at("host");
    host.style.cssText = "position:absolute;left:200px;top:0;width:100px;height:40px";
    const shadow = host.attachShadow({ mode: "open" });
    const inner = document.createElement("button");
    inner.id = "inner";
    inner.style.cssText = "width:100px;height:40px";
    shadow.append(inner);

    view.plugin.focus("#outside");
    view.move("right");

    expect(shadow.activeElement?.id).toBe("inner");
  });
});

describe("spatialPlugin — what every engine refuses is no candidate (ADR-0030)", () => {
  it("steps over a second summary, which chromium, firefox and webkit all refuse", () => {
    const view = scene(
      `${box("a", 0, 0)}<details open>` +
        `<summary id="first" style="position:absolute;left:0;top:200px;width:100px;height:40px">one</summary>` +
        `<summary id="second" style="position:absolute;left:120px;top:0;width:100px;height:40px">two</summary>` +
        `</details>${box("c", 240, 0)}`,
    );
    view.plugin.focus("#a");

    expect(view.plugin.move("right")).toBe(true);

    expect(view.active()).toBe("c");
    expect(view.at("second").hasAttribute("data-snav-focused")).toBe(false);
  });

  it("steps over a link and a nested editable inside an editing host", () => {
    // The host sits below the row, and its two children are placed in it.
    const view = scene(
      box("a", 0, 0) +
        `<div id="editor" contenteditable style="position:absolute;left:0;top:200px;width:100px;height:40px">` +
        `<a id="link" href="#x" style="position:absolute;left:120px;top:-200px;width:100px;height:40px">link</a>` +
        `<span id="nested" contenteditable="true" style="position:absolute;left:240px;top:-200px;width:100px;height:40px">nested</span>` +
        `</div>${box("c", 360, 0)}`,
    );
    view.plugin.focus("#a");

    expect(view.plugin.move("right")).toBe(true);

    expect(view.active()).toBe("c");
    expect(document.querySelectorAll("[data-snav-focused]")).toHaveLength(1);
  });
});

describe("spatialPlugin — a refused candidate hands the move on (ADR-0030)", () => {
  /** The same stub as `refusing()` above: a focus that never lands, on every engine. */
  function refuse(view: Scene, ...ids: string[]): void {
    for (const id of ids) view.at(id).focus = (): void => {};
  }

  /** Every `to` onWillMove is asked about from here on, which is once per attempt. */
  function attempts(view: Scene): string[] {
    const seen: string[] = [];
    cleanups.push(view.plugin.onWillMove((event) => seen.push(event.to.id)));
    return seen;
  }

  it("lands on the next best in the same container, asking onWillMove once per attempt", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0) + box("c", 240, 0));
    refuse(view, "b");
    view.plugin.focus("#a");
    const seen = attempts(view);

    expect(view.plugin.move("right")).toBe(true);

    expect(view.active()).toBe("c");
    expect(seen).toEqual(["b", "c"]);
    expect(view.at("b").hasAttribute("data-snav-focused")).toBe(false);
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c");
  });

  it("wraps past a refusal, on the same filtered list", () => {
    const view = scene(
      `<div id="rail" data-snav="container" data-snav-wrap="x" style="position:absolute;left:0;top:0;width:400px;height:40px">` +
        box("w0", 0, 0) +
        box("w1", 120, 0) +
        box("w2", 240, 0) +
        `</div>`,
    );
    refuse(view, "w0");
    view.plugin.focus("#w2");
    const seen = attempts(view);

    view.move("right");

    expect(view.active()).toBe("w1");
    expect(seen).toEqual(["w0", "w1"]);
  });

  it("walks out to the parent container when nothing left in its own takes the focus", () => {
    const view = scene(
      `<div id="row" data-snav="container" style="position:absolute;left:0;top:0;width:230px;height:40px">` +
        box("a", 0, 0) +
        box("b", 120, 0) +
        `</div>${box("c", 300, 0)}`,
    );
    refuse(view, "b");
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("c");
  });

  it("says the bounds are hit once every candidate refused", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0) + box("c", 240, 0));
    refuse(view, "b", "c");
    const onBounds = vi.fn();
    cleanups.push(view.plugin.onBoundsHit(onBounds));
    view.plugin.focus("#a");
    const seen = attempts(view);

    expect(view.plugin.move("right")).toBe(false);

    expect(view.active()).toBe("a");
    expect(seen).toEqual(["b", "c"]);
    expect(onBounds).toHaveBeenCalledWith("right");
  });

  it("still ends the move on a veto, with no next candidate and no bounds hit", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0) + box("c", 240, 0));
    const onBounds = vi.fn();
    cleanups.push(view.plugin.onBoundsHit(onBounds));
    view.plugin.focus("#a");
    const seen = attempts(view);
    cleanups.push(view.plugin.onWillMove((event) => event.preventDefault()));

    expect(view.plugin.move("right")).toBe(false);

    expect(view.active()).toBe("a");
    expect(seen).toEqual(["b"]);
    expect(onBounds).not.toHaveBeenCalled();
  });

  it("stops where an application's focus handler sent the focus, and never pulls it back", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0) + box("c", 240, 0) + box("z", 0, 200));
    view.at("b").addEventListener("focus", () => view.at("z").focus());
    view.plugin.focus("#a");
    const seen = attempts(view);

    expect(view.plugin.move("right")).toBe(false);

    expect(view.active()).toBe("z");
    expect(seen).toEqual(["b"]);
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("a");
  });

  it("falls through to the geometry when a redirection's target refuses", () => {
    const view = scene(
      box("a", 0, 0, 100, 40, 'data-snav-right="#far"') + box("near", 120, 0) + box("far", 240, 0),
    );
    refuse(view, "far");
    view.plugin.focus("#a");
    const seen = attempts(view);

    view.move("right");

    expect(view.active()).toBe("near");
    expect(seen).toEqual(["far", "near"]);
  });

  it("stops on a vetoed redirection, and on one the application sent elsewhere", () => {
    const view = scene(
      box("a", 0, 0, 100, 40, 'data-snav-right="#far"') +
        box("near", 120, 0) +
        box("far", 240, 0) +
        box("z", 0, 200),
    );
    view.plugin.focus("#a");
    const veto = view.plugin.onWillMove((event) => event.preventDefault());

    expect(view.plugin.move("right")).toBe(false);
    expect(view.active()).toBe("a");

    veto();
    view.at("far").addEventListener("focus", () => view.at("z").focus());

    expect(view.plugin.move("right")).toBe(false);
    expect(view.active()).toBe("z");
    expect(view.at("near").hasAttribute("data-snav-focused")).toBe(false);
  });

  it("enters by geometry when the remembered child refuses", () => {
    const view = scene(columns);
    view.plugin.focus("#r3");
    view.plugin.focus("#l3");
    refuse(view, "r3");

    view.move("right");

    expect(view.active()).toBe("r2");
  });

  it("enters at the next child when the first one refuses", () => {
    const view = scene(
      columns.replace(
        'id="right" data-snav="container"',
        'id="right" data-snav="container" data-snav-enter="first"',
      ),
    );
    refuse(view, "r1");
    view.plugin.focus("#l3");

    view.move("right");

    expect(view.active()).toBe("r2");
  });

  it("skips a nested container as a unit when nothing inside it takes the focus", () => {
    const view = scene(
      box("a", 0, 0) +
        `<div id="dead" data-snav="container" style="position:absolute;left:120px;top:0;width:220px;height:40px">` +
        box("d1", 0, 0) +
        box("d2", 120, 0) +
        `</div>${box("c", 380, 0)}`,
    );
    refuse(view, "d1", "d2");
    view.plugin.focus("#a");
    const seen = attempts(view);

    view.move("right");

    expect(view.active()).toBe("c");
    expect(seen).toEqual(["d1", "d2", "c"]);
  });

  it("focuses the first child that takes the focus on focusFirst", () => {
    const view = scene(columns);
    refuse(view, "r1");

    expect(view.plugin.focusFirst(view.at("right"))).toBe(true);

    expect(view.active()).toBe("r2");
  });

  it("does not look further on focus(target), which names its one target", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0) + box("c", 240, 0));
    refuse(view, "b");
    view.plugin.focus("#a");

    expect(view.plugin.focus("#b")).toBe(false);

    expect(view.active()).toBe("a");
  });

  it("takes only the direction as a callback, never an index as its refused set", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0) + box("c", 240, 0) + box("d", 360, 0));
    refuse(view, "b");
    view.plugin.focus("#a");

    (["right", "right"] as const).forEach(view.plugin.move);

    expect(view.active()).toBe("d");
  });

  it("carries what refused over the rescan frame, so it is not tried twice", async () => {
    const view = scene(
      `<div id="list" data-snav="container" style="position:absolute;left:0;top:0;width:200px;height:100px;overflow:auto">` +
        box("row0", 0, 0, 100, 40) +
        box("stuck", 0, 50, 100, 40) +
        `<div style="position:absolute;top:0;left:0;width:1px;height:900px"></div>` +
        `<div id="late" style="display:none"></div>` +
        `</div>`,
    );
    const list = view.at("list");
    list.addEventListener("scroll", () => {
      if (list.scrollTop <= 0) return;
      const late = view.at("late");
      late.innerHTML = box("row1", 0, 0, 100, 40);
      late.style.cssText = `position:absolute;left:0;top:${list.scrollTop + 20}px;width:100px;height:40px`;
    });
    refuse(view, "stuck");
    view.plugin.focus("#row0");
    const seen = attempts(view);

    view.move("down");
    expect(list.scrollTop).toBeGreaterThan(0);

    await new Promise<void>((resolve) => {
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });
    expect(view.active()).toBe("row1");
    // The stuck row is still the nearest after the scroll: carried over, it is skipped.
    expect(seen).toEqual(["stuck", "row1"]);
  });

  it("tells a focus sent out of a shadow root from a refusal inside it", () => {
    const outer = document.createElement("div");
    outer.id = "nav-root";
    document.body.append(outer);
    const shadow = outer.attachShadow({ mode: "open" });
    shadow.innerHTML =
      `<div id="inner" style="position:fixed;left:0;top:0;width:560px;height:340px">` +
      `${box("s1", 0, 0)}${box("s2", 120, 0)}</div>`;
    const start = document.createElement("button");
    const away = document.createElement("button");
    document.body.append(start, away);
    const plugin = spatialPlugin({ root: shadow.querySelector<HTMLElement>("#inner") });
    const input = createInputSystem({ plugins: [plugin] });
    cleanups.push(() => {
      input.destroy();
      outer.remove();
      start.remove();
      away.remove();
    });
    shadow.querySelector("#s1")?.addEventListener("focus", () => away.focus());
    start.focus();

    // The shadow root's own active element is null before and after, which alone
    // would read as a refusal and try #s2.
    expect(plugin.focusFirst()).toBe(false);

    expect(document.activeElement).toBe(away);
    expect(shadow.activeElement).toBeNull();
  });

  it("tells a focus moved inside a shadow root from a refusal outside it", () => {
    const view = scene(box("a", 0, 0) + box("b", 120, 0));
    const holder = document.createElement("div");
    document.body.append(holder);
    cleanups.push(() => holder.remove());
    const shadow = holder.attachShadow({ mode: "open" });
    shadow.innerHTML = `<button id="i1">one</button><button id="i2">two</button>`;
    const inner = (id: string): HTMLElement => shadow.querySelector(`#${id}`) as HTMLElement;
    view.at("a").addEventListener("focus", () => inner("i2").focus());
    inner("i1").focus();

    // The document answers the host before and after, which alone would read as a
    // refusal and try #b.
    expect(view.plugin.focusFirst()).toBe(false);

    expect(shadow.activeElement).toBe(inner("i2"));
    expect(view.at("b").hasAttribute("data-snav-focused")).toBe(false);
  });

  for (const [name, markup] of [
    [
      "an <embed> with a type and no source, refused by chromium and webkit",
      `<embed id="b" type="image/png" style="position:absolute;left:120px;top:0;width:100px;height:40px">`,
    ],
    [
      "an empty <object>, refused by firefox",
      `<object id="b" style="position:absolute;left:120px;top:0;width:100px;height:40px"></object>`,
    ],
  ] as const) {
    it(`lands wherever the browser takes the focus: ${name}`, () => {
      const view = scene(box("a", 0, 0) + markup + box("c", 240, 0));
      view.at("b").focus();
      const takes = document.activeElement === view.at("b");
      view.plugin.focus("#a");

      view.move("right");

      expect(view.active()).toBe(takes ? "b" : "c");
    });
  }
});

describe("spatialPlugin — a hover marks only what took the focus (ADR-0005)", () => {
  function hover(element: HTMLElement): void {
    pointAt(element);
  }

  it("writes nothing on a hovered element that refuses, and the marker stays where it was", () => {
    const view = scene(grid(), { mode: "app" });
    view.plugin.focus("#c00");
    view.at("c22").focus = (): void => {};

    hover(view.at("c22"));

    expect(view.active()).toBe("c00");
    expect(view.at("c22").hasAttribute("data-snav-focused")).toBe(false);
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c00");
  });

  it("writes nothing when an application's focus handler sends the focus elsewhere", () => {
    const view = scene(grid(), { mode: "app" });
    view.plugin.focus("#c00");
    view.at("c22").addEventListener("focus", () => view.at("c11").focus());

    hover(view.at("c22"));

    expect(view.active()).toBe("c11");
    expect(view.at("c22").hasAttribute("data-snav-focused")).toBe(false);
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("c00");
  });

  it("leaves a container's memory on the child that had the focus", () => {
    const view = scene(columns, { mode: "app" });
    view.plugin.focus("#r2");
    view.plugin.focus("#l3");
    view.at("r3").focus = (): void => {};
    hover(view.at("r3"));
    const seen: string[] = [];
    cleanups.push(view.plugin.onWillMove((event) => seen.push(event.to.id)));

    view.move("right");

    expect(view.active()).toBe("r2");
    expect(seen).toEqual(["r2"]);
  });
});

describe("spatialPlugin — an image-map area is scored by its shape over its image (ADR-0031)", () => {
  const SOURCE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg'/%3E";

  function picture(
    id: string,
    usemap: string,
    x: number,
    y: number,
    width = 300,
    height = 120,
  ): string {
    return (
      `<img id="${id}" usemap="#${usemap}" alt="" width="${width}" height="${height}" src="${SOURCE}"` +
      ` style="position:absolute;left:${x}px;top:${y}px">`
    );
  }

  function map(name: string, ...areas: string[]): string {
    return `<map name="${name}">${areas.join("")}</map>`;
  }

  function area(id: string, shape: string, coords = ""): string {
    return `<area id="${id}" shape="${shape}" coords="${coords}" href="#" alt="${id}">`;
  }

  function walk(view: Scene, direction: "left" | "right", steps: number): string[] {
    const landed: string[] = [];
    for (let step = 0; step < steps; step++) {
      view.move(direction);
      landed.push(view.active());
    }
    return landed;
  }

  it("reaches each shape of a map in turn", () => {
    // The polygon's trailing odd coordinate is dropped: kept, its 0 would stretch the box
    // back over the circle, and the move from the circle would pass it by.
    const view = scene(
      box("before", 0, 100) +
        picture("shapes-image", "shapes", 120, 60) +
        map(
          "shapes",
          area("rect", "rect", "10,10,90,110"),
          area("circle", "circle", "150,60,40"),
          area("poly", "poly", "210,10,290,10,250,110,0"),
        ) +
        box("after", 440, 100),
    );
    view.plugin.focus("#before");

    expect(walk(view, "right", 4)).toEqual(["rect", "circle", "poly", "after"]);
    expect(walk(view, "left", 3)).toEqual(["poly", "circle", "rect"]);
  });

  it("moves from an area by its shape, not from the corner of the viewport", () => {
    // `wide` sits above the rest of the image: from the image's whole box it is the
    // better move up, and from the area it is not aligned at all.
    const view = scene(
      picture("middle-image", "middle", 160, 100, 240, 120) +
        map("middle", area("mid", "rect", "20,40,60,80")) +
        box("up", 150, 20) +
        box("wide", 280, 20, 120) +
        box("down", 150, 260) +
        box("left", 20, 140) +
        box("right", 440, 140),
    );

    for (const direction of ["up", "down", "left", "right"] as const) {
      view.plugin.focus("#mid");
      view.move(direction);
      expect(view.active(), direction).toBe(direction);
    }
  });

  it("takes the whole image for a default shape", () => {
    const view = scene(
      box("a", 0, 130) +
        picture("whole-image", "whole", 140, 100, 200, 100) +
        map("whole", area("all", "DEFAULT")) +
        box("b", 400, 130),
    );
    view.plugin.focus("#a");

    expect(walk(view, "right", 2)).toEqual(["all", "b"]);
    expect(walk(view, "left", 1)).toEqual(["all"]);
  });

  it("normalises a rectangle written backwards", () => {
    // Read as written, the box has a negative height and overlaps nothing across the move,
    // so the aligned button past it would win.
    const view = scene(
      box("before", 0, 100) +
        picture("backwards-image", "backwards", 120, 60) +
        map("backwards", area("reversed", "rect", "90,110,10,10")) +
        box("after", 440, 100),
    );
    view.plugin.focus("#before");

    expect(walk(view, "right", 2)).toEqual(["reversed", "after"]);
  });

  it("drops a shape that describes nothing", () => {
    const view = scene(
      box("before", 0, 100) +
        picture("nothing-image", "nothing", 120, 60) +
        map(
          "nothing",
          area("three", "rect", "10,10,90"),
          area("point", "circle", "100,60,0"),
          area("negative", "circle", "150,60,-40"),
          area("line", "poly", "210,10,290,110"),
        ) +
        box("after", 440, 100),
    );
    view.plugin.focus("#before");

    view.move("right");

    expect(view.active()).toBe("after");
    expect(document.querySelectorAll("[data-snav-focused]")).toHaveLength(1);
  });

  it("reads the shape over the first visible of two images using one map", () => {
    const view = scene(
      box("before", 0, 100) +
        picture("first-image", "twin", 120, 60) +
        picture("second-image", "twin", 120, 220) +
        map("twin", area("shared", "rect", "10,10,90,110")) +
        box("after", 440, 100),
    );
    view.plugin.focus("#before");

    view.move("right");

    expect(view.active()).toBe("shared");

    // Firefox focuses the area over the second image once the first is hidden; chromium and
    // webkit refuse it, and the move goes on. Over the hidden image's empty box it would sit
    // left of `low-before`, out of the move on every engine.
    view.host.remove();
    const hidden = scene(
      box("low-before", 0, 260) +
        picture("hidden-image", "half", 120, 60).replace('style="', 'style="display:none;') +
        picture("shown-image", "half", 120, 220) +
        map("half", area("half-shown", "rect", "10,10,90,110")) +
        box("low-after", 440, 260),
    );
    hidden.at("half-shown").focus();
    const takes = document.activeElement === hidden.at("half-shown");
    hidden.plugin.focus("#low-before");

    hidden.move("right");

    expect(hidden.active()).toBe(takes ? "half-shown" : "low-after");
  });

  it("does not offer an area whose map no image uses", () => {
    // `#Orphan` is not `orphan`: all three engines match the name case-sensitively.
    const view = scene(
      box("before", 0, 100) +
        picture("orphan-image", "Orphan", 120, 60) +
        map("orphan", area("lost", "rect", "10,10,90,110")) +
        box("after", 440, 100),
    );
    view.plugin.focus("#before");

    view.move("right");

    expect(view.active()).toBe("after");
  });

  it("scrolls the image into view, not the area", () => {
    const view = scene(
      box("before", 0, 100) +
        picture("scrolled-image", "scrolled", 120, 60) +
        map("scrolled", area("target", "rect", "10,10,90,110")),
    );
    view.plugin.focus("#before");
    const spy = vi.spyOn(Element.prototype, "scrollIntoView");
    cleanups.push(() => spy.mockRestore());

    view.move("right");

    expect(view.active()).toBe("target");
    expect(spy.mock.contexts).toEqual([view.at("scrolled-image")]);
  });

  it("a hover lands on an area", () => {
    const view = scene(
      box("before", 0, 100) +
        picture("hovered-image", "hovered", 120, 60) +
        map("hovered", area("under", "rect", "10,10,90,110")),
      { mode: "app" },
    );
    view.plugin.focus("#before");

    pointAt(view.at("under"));

    expect(view.active()).toBe("under");
    expect(document.querySelector("[data-snav-focused]")?.id).toBe("under");
  });

  it("lays the coords over an image scaled by CSS as written, unscaled", () => {
    // Every engine hit-tests the coords in CSS pixels from the image's corner whatever size CSS
    // gives the image (2026-09-26), and so does the engine: scaled with the image, the area would
    // sit level with `low-left` rather than with `left`.
    const view = scene(
      picture("scaled-image", "scaled", 160, 100, 200, 100).replace(
        'style="',
        'style="width:400px;height:200px;',
      ) +
        map("scaled", area("stretched", "rect", "20,40,60,70")) +
        box("left", 20, 140) +
        box("low-left", 20, 200),
    );
    view.plugin.focus("#stretched");

    view.move("left");

    expect(view.active()).toBe("left");
  });

  it("reaches the area of a second map of the same name, where the engine focuses it", () => {
    // Every engine wires the image to the first map of its name; chromium and webkit focus the
    // areas of the second all the same, and firefox refuses them, so the move goes on.
    const view = scene(
      box("before", 0, 100) +
        picture("twice-image", "twice", 120, 60) +
        map("twice", area("first-of-two", "rect", "10,10,90,110")) +
        map("twice", area("second-of-two", "rect", "210,10,290,110")) +
        box("after", 440, 100),
    );
    view.at("second-of-two").focus();
    const takes = document.activeElement === view.at("second-of-two");
    view.plugin.focus("#before");

    expect(walk(view, "right", 2)).toEqual(["first-of-two", takes ? "second-of-two" : "after"]);
  });

  it("does not offer an area whose usemap has no leading #", () => {
    // Without the `#`, no engine wires the map, and none focuses its area.
    const view = scene(
      box("before", 0, 100) +
        picture("unhashed-image", "unhashed", 120, 60).replace('usemap="#', 'usemap="') +
        map("unhashed", area("unwired", "rect", "10,10,90,110")) +
        box("after", 440, 100),
    );
    view.plugin.focus("#before");

    view.move("right");

    expect(view.active()).toBe("after");
  });
});

describe("spatialPlugin — what the visibility rule keeps (ADR-0009)", () => {
  /** A `box` with a rule of its own in front, so the case can be read on the button itself. */
  function styled(id: string, x: number, css: string): string {
    return box(id, x, 0).replace('style="', `style="${css};`);
  }

  it("lands on a candidate a clip-path clips to nothing", () => {
    // Rule 4: nothing reads `clip-path`, a documented limitation, so a button clipped away is
    // still the nearest target on the right.
    const view = scene(
      box("a", 0, 0) + styled("clipped", 120, "clip-path:inset(100%)") + box("b", 240, 0),
    );
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("clipped");
  });

  it("lands on a candidate at opacity: 0, which v0 keeps", () => {
    // (C2) is refused for v0 and deferred to v1 (ROADMAP.md): this fixture pins what v0 does,
    // and it is the one to invert when the rule lands.
    const view = scene(box("a", 0, 0) + styled("clear", 120, "opacity:0") + box("b", 240, 0));
    view.plugin.focus("#a");

    view.move("right");

    expect(view.active()).toBe("clear");
  });

  it("lands on a candidate an overflow: hidden ancestor clips, and scrolls it into view", async () => {
    // Rule 3: a clipped candidate is reached, not filtered, and the box that hides it scrolls
    // to show it, which is how a row of cards works. The scroll is smooth, hence the wait.
    const view = scene(
      `<div id="clip" style="position:absolute;left:0;top:0;width:100px;height:40px;overflow:hidden">` +
        box("a", 0, 0) +
        box("clipped", 120, 0) +
        `</div>` +
        box("b", 400, 0),
    );
    view.plugin.focus("#a");
    const clip = view.at("clip");
    expect(clip.scrollLeft).toBe(0);

    view.move("right");

    expect(view.active()).toBe("clipped");
    await vi.waitFor(() => expect(clip.scrollLeft).toBeGreaterThan(0));
  });

  it("lands on a candidate outside its scroller's viewport, with no rescan", async () => {
    // The last row of the gap table, and the reason the rule is not "drop what is off screen":
    // a mounted row below the fold is a candidate, so the move lands on it in the same call and
    // `scrollFocusIntoView` brings it in. Only a row that does not exist yet needs the rescan.
    const view = scene(
      `<div id="list" style="position:absolute;left:0;top:0;width:200px;height:100px;overflow:auto">` +
        box("row0", 0, 0) +
        box("row1", 0, 300) +
        `</div>`,
    );
    view.plugin.focus("#row0");
    const list = view.at("list");
    expect(list.scrollTop).toBe(0);

    view.move("down");

    expect(view.active()).toBe("row1");
    await vi.waitFor(() => expect(list.scrollTop).toBeGreaterThan(0));
  });
});

describe("spatialPlugin — a visually-hidden input", () => {
  const hidden =
    "position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;" +
    "clip:rect(0,0,0,0);clip-path:inset(50%);white-space:nowrap;border-width:0";

  function radio(id: string): string {
    return (
      `<label style="display:inline-block;width:80px;height:40px">` +
      `<input type="radio" name="group" id="${id}" style="${hidden}">${id}</label>`
    );
  }

  it("is reached through its label when a d-pad steps into the group", () => {
    const view = scene(
      box("before", 0, 0) +
        `<div style="position:absolute;left:0;top:60px;white-space:nowrap">${radio("r1")}${radio("r2")}</div>` +
        box("after", 0, 120),
    );
    view.plugin.focus("#before");

    view.move("down");

    expect(view.active()).toBe("r1");
  });
});

describe("spatialPlugin — entering by the tab stop (ADR-0038)", () => {
  const LINKS = ["home", "search", "library", "profile"];
  const CONTAINER = 'data-snav="container"';
  const BY_TAB_STOP = `${CONTAINER} data-snav-enter="tabbable"`;

  function item(id: string, left: number, tabIndex = 0, extra = ""): string {
    return box(id, left, 0, 80, 40, `tabindex="${tabIndex}" ${extra}`);
  }

  /** Four links under a roving tabindex, Library being the current page. */
  function links(left = 0): string {
    return LINKS.map((id, index) => item(id, left + index * 90, id === "library" ? 0 : -1)).join(
      "",
    );
  }

  function zone(id: string, attributes: string, inner: string, left = 0): string {
    return `<div id="${id}" ${attributes} style="position:absolute;left:${left}px;top:0;width:540px;height:40px">${inner}</div>`;
  }

  function page(bar: string): Scene {
    return scene(
      `${item("above", 0)}<div style="position:absolute;left:0;top:100px;width:540px;height:40px">${bar}</div>`,
    );
  }

  /** What the application does when the page changes: one link stays in the tab order. */
  function setStop(view: Scene, id: string): void {
    for (const link of LINKS) view.at(link).tabIndex = link === id ? 0 : -1;
  }

  /** Goes to `id`, takes the stop along as a roving tabindex does, and leaves upwards. */
  function leaveFrom(view: Scene, id: string): void {
    view.plugin.focus(`#${id}`);
    if (LINKS.includes(id)) setStop(view, id);
    view.move("up");
    expect(view.active()).toBe("above");
  }

  async function tabFromAbove(view: Scene): Promise<string> {
    view.at("above").focus();
    await userEvent.keyboard("{Tab}");
    return view.active();
  }

  it("lands where Tab lands, not on the nearest", async () => {
    const view = page(zone("bar", BY_TAB_STOP, links()));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("library");
    expect(await tabFromAbove(view)).toBe("library");
  });

  it("follows the stop the application moved after the bar was left", async () => {
    const view = page(zone("bar", BY_TAB_STOP, links()));
    leaveFrom(view, "search");
    setStop(view, "profile");

    view.move("down");

    expect(view.active()).toBe("profile");
    expect(await tabFromAbove(view)).toBe("profile");
  });

  it("follows it through parents that remember the link that was left", () => {
    const view = page(
      zone("outer", CONTAINER, zone("header", CONTAINER, zone("bar", BY_TAB_STOP, links()))),
    );
    leaveFrom(view, "search");
    setStop(view, "profile");

    view.move("down");

    expect(view.active()).toBe("profile");
  });

  it("always takes the first stop of a bar that has several", async () => {
    const view = page(zone("bar", BY_TAB_STOP, item("logo", 0) + links(90) + item("login", 450)));
    leaveFrom(view, "search");
    view.move("down");
    expect(view.active()).toBe("logo");

    leaveFrom(view, "login");
    view.move("down");

    expect(view.active()).toBe("logo");
    expect(await tabFromAbove(view)).toBe("logo");
  });

  it("comes back to the current page past a logo when the list alone carries the value", () => {
    const view = page(
      zone("header", CONTAINER, item("logo", 0) + zone("bar", BY_TAB_STOP, links(), 90)),
    );
    leaveFrom(view, "search");
    setStop(view, "profile");
    view.move("down");
    expect(view.active()).toBe("profile");

    leaveFrom(view, "logo");
    view.move("down");

    expect(view.active()).toBe("logo");
  });

  it("finds the stop inside a nested container that says nothing", async () => {
    const view = page(zone("bar", BY_TAB_STOP, zone("group", CONTAINER, links())));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("library");
    expect(await tabFromAbove(view)).toBe("library");
  });

  it("lets the outermost of two such containers answer for a parent that remembers", () => {
    const list = zone("list", BY_TAB_STOP, links(), 90);
    const view = page(zone("outer", CONTAINER, zone("bar", BY_TAB_STOP, item("logo", 0) + list)));
    leaveFrom(view, "search");

    view.move("down");

    expect(view.active()).toBe("logo");
  });

  it("falls back to the nearest, then to the memory, with no stop to take", () => {
    const view = page(zone("bar", BY_TAB_STOP, links()));
    view.at("library").style.visibility = "hidden";
    view.plugin.focus("#above");
    view.move("down");
    expect(view.active()).toBe("home");

    view.plugin.focus("#profile");
    view.move("up");
    view.move("down");

    expect(view.active()).toBe("profile");
  });

  it("skips a stop that is ignored or has no box", () => {
    const flat = `<button id="flat" style="position:absolute;width:0;height:0;padding:0;border:0"></button>`;
    const view = page(
      zone("bar", BY_TAB_STOP, item("ignored", 0, 0, "data-snav-ignore") + flat + links(90)),
    );
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("library");
  });

  it("hands over to the next stop when the first refuses the focus", () => {
    const view = page(zone("bar", BY_TAB_STOP, item("logo", 0) + links(90)));
    view.at("logo").focus = (): void => {};
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("library");
  });

  it("changes nothing on an element that is no container", () => {
    const view = page(
      zone("header", CONTAINER, zone("bar", 'data-snav-enter="tabbable"', links())),
    );
    leaveFrom(view, "search");
    setStop(view, "profile");

    view.move("down");

    expect(view.active()).toBe("search");
  });

  it("takes the first of a native radio group, where Tab takes the checked one", async () => {
    const radio = (id: string, left: number, checked = ""): string =>
      `<input type="radio" name="size" id="${id}" ${checked} style="position:absolute;left:${left}px;top:0;width:80px;height:40px;margin:0">`;
    const view = page(zone("bar", BY_TAB_STOP, radio("small", 0) + radio("large", 90, "checked")));
    view.plugin.focus("#above");

    view.move("down");

    expect(view.active()).toBe("small");
    expect(await tabFromAbove(view)).toBe("large");
  });
});

let pointerX = 0;

/** A mouse that moves onto `element`: a move at one point, then the crossing at the next (ADR-0036). */
function pointAt(element: HTMLElement): void {
  pointerX += 2;
  document.dispatchEvent(new PointerEvent("pointermove", { clientX: pointerX - 1 }));
  element.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: pointerX }));
}
