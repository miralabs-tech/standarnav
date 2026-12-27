# ADR-0038: A container can be entered by its first tab stop

Status: Accepted
Date: 2026-12-27
Deciders: Wesley Cormier

## Context

standarui measured on 2026-12-27, with `@standarx/nav@0.4.3` on chromium, firefox and webkit, that its
toolbar and its tabs, containers with a roving `tabindex`, are entered by the d-pad on the nearest
link or on the one left last, while Tab lands on the current page or the chosen tab. With tabs in
automatic activation, the entry changed the selected tab.

The cause is in the engine. Its focus memory is written only by its own moves (`remember`,
`src/spatial/spatial.ts:289-305`), and none of its three entry strategies
([ADR-0006](0006-declarative-first.md)) reads the tab stop: `last` returns what was left, `first`
follows document order and `nearest` the geometry. A stop the application moves is invisible to all
three.

## Decision

**1. `data-snav-enter="tabbable"` enters a container by its first tab stop.** It is a fourth value of
the existing attribute (`entryStrategy`, `src/spatial/containers.ts:42-44`). A move that enters the
container lands on its first tab stop in document order, the element Tab would reach, looked for
through nested containers too (`firstTabStop`, `src/spatial/spatial.ts:407-421`). What is ignored,
has no box or refuses the focus is skipped.

**2. It always takes the first stop.** Whatever element was left last, the stop wins
(`enterContainer`, `src/spatial/spatial.ts:432-435`).

**3. With no stop to take, it behaves as `last`**: the remembered element, then the nearest
(`src/spatial/spatial.ts:437-471`).

**4. A parent in `last` does not bypass it.** When a parent remembers an element that sits inside a
container carrying the value, it does not return that element: it hands the entry to that container,
the outermost one when several are nested (`src/spatial/spatial.ts:445-455`, with
`TABBABLE_ENTRY_SELECTOR`, `src/spatial/containers.ts:19`).

**5. Nothing else moves.** An unknown value is still read as `last`, so a page that carries
`tabbable` behaves under an older engine as it did without the attribute. A container without the value behaves as before, and
on an element that is not `data-snav="container"` the value does nothing.

## Consequences

- A component with a roving `tabindex` says once, in its markup, that the d-pad enters it where Tab
  does.
- A bar that mixes a logo or a search field with a roving list is entered by the logo or the field,
  its first stop. Put the value on the list's own container, nested in a plain container that also
  holds the logo: coming back then lands on the current page, not on the logo.
- A native radio group reports every radio as a tab stop, so it is entered by its first radio, where
  Tab goes to the checked one.
- Positive `tabindex` values are not reordered: document order is used.
- `focusFirst(container)` still takes the first candidate of the container it is given
  (`src/spatial/spatial.ts:575-583`) and does not read that container's value.
- Shipped as a `feat`, so 0.5.0 while the major is 0
  ([ADR-0012](0012-versioning-and-release.md)); a `^0.4.1` range excludes it.
- Bytes, min+gzip: the spatial engine goes from 3 888 B to 4 016 B of its 4 096 B cap (4.00 kB), 80
  bytes left. The core is unchanged at 3 584 B and debug at 503 B. No cap moved.

## Alternatives considered

| Option | Why not |
|---|---|
| **The element left last while it is still a tab stop, else the first stop** | It finds one's place in a mixed bar, but the rule is double and the arrival can differ from Tab. The owner chose the first stop, always, on 2026-12-27. |
| **A CSS selector as the value** | An invalid one throws in the middle of a move, and it does not follow the roving stop. |
| **A marker attribute on the preferred child** | A second public attribute that repeats `tabindex`. |
| **A function that writes the engine's memory** | A component cannot reach the plugin. |
| **Change the default `last`** | Every existing page would move. |

## Evidence

- Code: `firstTabStop` and `enterContainer`, `src/spatial/spatial.ts:406-472`; `isTabbable`,
  `src/tabbable.ts:98-100`; the value and the selector, `src/spatial/containers.ts:19` and
  `src/spatial/containers.ts:42-44`.
- Tests: twelve cases in the describe "spatialPlugin — entering by the tab stop (ADR-0038)",
  `src/spatial/spatial.browser.test.ts:1764`, five of them compared with a real Tab key press, and
  "reads the entry by the tab stop" in `src/spatial/containers.test.ts:49`.
- Measured 2026-12-27 without the engine change: nine of the twelve fail on chromium; the three
  others pin what must not move: the fallback with no stop, an element that is no container, the
  native radio group.
- `bun run test:unit` on 2026-12-27: 143 passed in 15 files. `bun run test:browser` the same day: 558
  passed and 1 skipped in 19 files on each of chromium, firefox and webkit. In total on chromium,
  701 passed and 1 skipped (702) in 34 files.
- On the playground, the same day, with Playwright's real keys on the three engines and a roving
  `tabindex` set on the Rail, its stop on Rail 6: ArrowUp from Grid 1 enters on Rail 6 with
  `tabbable` and on Rail 1 with `last`; after leaving from Rail 5 and moving the stop to Rail 2, it
  comes back on Rail 2.
- Bytes: `bun run build` then `scripts/size-budget.ts` printing bytes, 2026-12-27.
- Report: standarui's request of 2026-12-27. Its first two cases and the nested one are replayed by the
  tests above; its own tabs were not run here.
