/**
 * Real key presses, not a dispatched `KeyboardEvent`: only a trusted keydown makes the
 * browser check a radio or step a range, and that native default is what is under
 * test (ADR-0026). Measured 2026-09-23 on chromium, firefox and webkit: ArrowDown and
 * ArrowRight check the next radio and take the focus with them, ArrowRight and
 * ArrowLeft step a range by one. Only chromium and firefox wrap from the last radio to
 * the first, so what presses past an end in `app` mode asserts that nothing moves, and in
 * `composite` that the key was left alone.
 */

import { afterEach, describe, expect, it } from "vitest";
import { userEvent } from "vitest/browser";
import { createInputSystem, type InputSystem } from "./input-system";
import { type SpatialMode, type SpatialPlugin, spatialPlugin } from "./spatial/spatial";
import type { NavigationIntent } from "./types";

const cleanups: VoidFunction[] = [];

afterEach(() => {
  for (const dispose of cleanups.splice(0, cleanups.length)) dispose();
});

function button(id: string, x: number, y: number): string {
  return `<button id="${id}" style="position:absolute;left:${x}px;top:${y}px;width:80px;height:40px"></button>`;
}

const CONTROLS = `
  <div id="group" style="position:absolute;left:10px;top:40px">
    <label style="display:block"><input type="radio" name="size" id="r1" checked> S</label>
    <label style="display:block"><input type="radio" name="size" id="r2"> M</label>
    <label style="display:block"><input type="radio" name="size" id="r3"> L</label>
  </div>
  ${button("aside", 200, 50)}
  <input type="range" id="range" min="0" max="10" value="5"
    style="position:absolute;left:10px;top:160px;width:160px">
  ${button("beside", 300, 150)}
  ${button("below", 10, 240)}
`;

interface Scene {
  readonly input: InputSystem;
  readonly plugin: SpatialPlugin;
  /** Every target the spatial engine was about to focus, in order. */
  readonly moves: string[];
  at(id: string): HTMLElement;
  checked(): string;
  active(): string;
}

function scene(html = CONTROLS, mode: SpatialMode = "app"): Scene {
  const host = document.createElement("div");
  host.style.cssText = "position:fixed;left:0;top:0;width:560px;height:340px";
  host.innerHTML = html;
  document.body.append(host);

  const plugin = spatialPlugin({ root: host, mode });
  const input = createInputSystem({ plugins: [plugin] });
  const moves: string[] = [];
  const stopWatching = plugin.onWillMove((event) => moves.push(event.to.id));
  cleanups.push(() => {
    stopWatching();
    input.destroy();
    host.remove();
  });

  return {
    input,
    plugin,
    moves,
    at: (id): HTMLElement => host.querySelector(`#${id}`) as HTMLElement,
    checked: (): string => host.querySelector<HTMLInputElement>(":checked")?.id ?? "",
    active: (): string => document.activeElement?.id ?? "",
  };
}

const AXES: Readonly<Record<"vertical" | "horizontal", readonly NavigationIntent[]>> = {
  vertical: ["moveUp", "moveDown"],
  horizontal: ["moveLeft", "moveRight"],
};

/**
 * The recipe of docs/en/navigation.md: the keyboard arrows along the control's own axis
 * are the browser's, and the other axis stays the engine's, so there is always a way out.
 */
function answerNative(view: Scene, control: HTMLElement, axis: keyof typeof AXES): void {
  cleanups.push(
    view.input.pushScope(
      (event) =>
        event.source === "keyboard" &&
        AXES[axis].includes(event.intent) &&
        control.contains(document.activeElement)
          ? "native"
          : false,
      { within: control },
    ),
  );
}

describe("app mode, a native control and a scope answering native", () => {
  it("lets the arrow keys check the next radio, and a pad still leaves the group", async () => {
    const view = scene();
    answerNative(view, view.at("group"), "vertical");
    view.at("r1").focus();

    await userEvent.keyboard("{ArrowDown}");
    expect(view.checked()).toBe("r2");
    expect(view.active()).toBe("r2");

    await userEvent.keyboard("{ArrowDown}");
    expect(view.checked()).toBe("r3");
    expect(view.active()).toBe("r3");
    expect(view.moves).toEqual([]);

    // The scope answers for the keyboard only, so a d-pad is still the engine's.
    view.input.emit({ intent: "moveDown", source: "gamepad" });
    expect(view.active()).toBe("range");
    expect(view.checked()).toBe("r3");
    expect(view.moves).toEqual(["range"]);
  });

  it("leaves the radio group along the other axis, checking nothing", async () => {
    const view = scene();
    answerNative(view, view.at("group"), "vertical");
    view.at("r1").focus();

    await userEvent.keyboard("{ArrowRight}");

    expect(view.active()).toBe("aside");
    expect(view.checked()).toBe("r1");
    expect(view.moves).toEqual(["aside"]);
  });

  it("lets ArrowRight and ArrowLeft step a range, and ArrowDown leave it", async () => {
    const view = scene();
    const range = view.at("range") as HTMLInputElement;
    answerNative(view, range, "horizontal");
    range.focus();

    await userEvent.keyboard("{ArrowRight}");
    expect(range.value).toBe("6");
    await userEvent.keyboard("{ArrowLeft}");
    await userEvent.keyboard("{ArrowLeft}");
    expect(range.value).toBe("4");
    expect(view.active()).toBe("range");
    expect(view.moves).toEqual([]);

    await userEvent.keyboard("{ArrowDown}");
    expect(view.active()).toBe("below");
    expect(range.value).toBe("4");
    expect(view.moves).toEqual(["below"]);
  });
});

describe("app mode, a native control and no such scope", () => {
  it("moves the focus spatially, checking nothing and stepping nothing, as before", async () => {
    const view = scene();
    const range = view.at("range") as HTMLInputElement;
    view.at("r1").focus();

    await userEvent.keyboard("{ArrowDown}");
    expect(view.active()).toBe("r2");
    expect(view.checked()).toBe("r1");

    range.focus();
    await userEvent.keyboard("{ArrowRight}");
    expect(view.active()).toBe("beside");
    expect(range.value).toBe("5");

    expect(view.moves).toEqual(["r2", "beside"]);
  });
});

describe("an arrow with nowhere to go from a native radio", () => {
  function group(display: "block" | "inline-block", dir: "ltr" | "rtl", checked: string): string {
    const radios = ["r1", "r2", "r3"].map(
      (id) =>
        `<label style="display:${display}"><input type="radio" name="size" id="${id}"${
          id === checked ? " checked" : ""
        }> ${id}</label>`,
    );
    return `<div id="group" dir="${dir}">${radios.join("")}</div>`;
  }

  it.each([
    ["the top of a column", "block", "ltr", "r1", "ArrowUp"],
    ["the bottom of a column", "block", "ltr", "r3", "ArrowDown"],
    ["the start of a row", "inline-block", "ltr", "r1", "ArrowLeft"],
    ["the end of a row", "inline-block", "ltr", "r3", "ArrowRight"],
    ["the start of a right-to-left row", "inline-block", "rtl", "r1", "ArrowRight"],
    ["the end of a right-to-left row", "inline-block", "rtl", "r3", "ArrowLeft"],
    ["the side of a column", "block", "ltr", "r1", "ArrowRight"],
  ] as const)("checks nothing in app mode at %s", async (_, display, dir, from, key) => {
    const view = scene(group(display, dir, from));
    let changes = 0;
    view.at("group").addEventListener("change", () => changes++);
    view.at(from).focus();

    await userEvent.keyboard(`{${key}}`);

    expect(view.checked()).toBe(from);
    expect(view.active()).toBe(from);
    expect(changes).toBe(0);
  });

  it("checks nothing when the application vetoes the move", async () => {
    const view = scene(group("block", "ltr", "r1"));
    view.plugin.onWillMove((event) => event.preventDefault());
    view.at("r1").focus();

    await userEvent.keyboard("{ArrowDown}");

    expect(view.checked()).toBe("r1");
    expect(view.active()).toBe("r1");
  });

  it("still leaves the group when a scope declines its end and a neighbour lies beyond", async () => {
    const view = scene(group("block", "ltr", "r2") + button("below", 10, 240));
    cleanups.push(
      view.input.pushScope((event) =>
        event.intent === "moveDown" && view.active() !== "r3" ? "native" : false,
      ),
    );
    view.at("r2").focus();

    await userEvent.keyboard("{ArrowDown}");
    expect(view.checked()).toBe("r3");
    expect(view.moves).toEqual([]);

    await userEvent.keyboard("{ArrowDown}");
    expect(view.active()).toBe("below");
    expect(view.checked()).toBe("r3");
  });

  it("leaves the key to the browser in composite mode, and on any other control", async () => {
    const prevented: boolean[] = [];
    const watch = (event: KeyboardEvent): void => {
      prevented.push(event.defaultPrevented);
    };
    window.addEventListener("keydown", watch);
    cleanups.push(() => window.removeEventListener("keydown", watch));

    const composite = scene(group("block", "ltr", "r3"), "composite");
    composite.at("r3").focus();
    await userEvent.keyboard("{ArrowDown}");
    composite.input.destroy();

    const view = scene(`<input type="range" id="range" min="0" max="10" value="5">`);
    const range = view.at("range") as HTMLInputElement;
    range.focus();
    await userEvent.keyboard("{ArrowRight}");

    expect(prevented).toEqual([false, false]);
    expect(range.value).toBe("6");
  });
});
