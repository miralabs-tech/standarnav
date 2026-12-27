# ADR-0018: Testing strategy

Status: Accepted
Date: 2026-09-18
Deciders: Wesley Cormier

## Context

This repository extracts an input system ([ADR-0003](0003-package-boundaries.md)) whose contract is
written in the DOM: which element `document.activeElement` points to after a move, whether a
candidate is visible, what a composed path contains, what a scroller does when the focus leaves the
viewport. The parts that are not DOM are ordinary arithmetic and string parsing: geometry, the
container parsers, the dead zones, the repeat ladder, the keymap table, the intent bus.

The tests are split along that line, and `vitest.config.ts` states it in the file itself —
"anything that touches the DOM runs against a real engine, because focus order, composed paths and
computed visibility are exactly where jsdom and the browsers disagree".

The material to port was a known quantity: roughly 160 core cases and 8 React-adapter cases,
inherited from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not
re-derived here. What the port produced is countable in this repository instead, and the amendment
below record it: 357 passed and 1 skipped across 23 test files today.

Those browser tests are not unit tests of a plugin in isolation:
`src/spatial/spatial.browser.test.ts:3` and `src/gamepad/gamepad.browser.test.ts:2` both import
`createInputSystem`, and the scene helper mounts the plugin inside it
(`src/spatial/spatial.browser.test.ts:34-35`). The scope stack, the keyboard source and the modality
writer are therefore under test on every assertion.

Two blind spots came with the suite. The benchmark measured `findBestCandidate` alone — inherited
from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived
here — and the regression gate in `src/spatial/geometry.test.ts:156-177`, the `scoring cost` case
taking the median of 51 samples under 1 ms for 200 candidates, has the same shape: neither one calls
`collectNavNodes`, `getBoundingClientRect`, `querySelectorAll` or `checkVisibility`. And several
behaviours ship with no test at all; they are listed in decision 6 below.

## Decision

**1. Two Vitest projects, as configured today.**

| Project | Environment | Include | What runs there |
|---|---|---|---|
| `unit` | node | `src/**/*.test.ts(x)`, `scripts/**/*.test.ts` | geometry, containers parsers, dead-zone, repeat, keymap, intent-bus |
| `browser` | `@vitest/browser-playwright` | `src/**/*.browser.test.ts(x)` | spatial, input-system, gamepad plugin, focus-ring, modality, adapters |

The config declares one browser instance, chosen by `SNAV_BROWSER` and defaulting to chromium
(`vitest.config.ts`). The three-browser matrix lives in CI instead: chromium, firefox
and webkit (`.github/workflows/ci.yml:103-129`). The file suffix is the routing rule:
`*.browser.test.ts` is excluded from the node project (`vitest.config.ts`). Both projects also
take `.tsx`, because the React adapter and its tests are `.tsx` (`:26-27`, `:42`).

**2. Fixtures are positioned with inline styles only, never with CSS classes.** A geometric test
must read as its own specification: the numbers the assertion depends on are in the fixture string,
not in a stylesheet a later refactor can move. The `box()` helper here is that discipline in one
function (`src/spatial/spatial.browser.test.ts:13-15`, one `style="position:absolute;left:…"` per
box).

**3. The "never virtual focus" gate.** Every move assertion reads `document.activeElement`, never a
key, an index or a library-held pointer. This is the executable form of
[ADR-0005](0005-real-dom-focus.md): if the engine ever grows a virtual mode, the whole browser suite
fails, which is the point.

**4. Tests go through the real input system.** The browser tests keep constructing
`createInputSystem({ plugins: [plugin] })` and emitting intents into it, rather than driving a
plugin through a hand-written host. What ships is the composition, so the composition is what is
measured. A small fake host is added for one purpose only: the plugin contract itself — `setup`
returning its teardown, `pause`/`resume`, the context methods a plugin may call — where a real
system would hide which call actually happened.

**5. One adapter parity suite.** The behaviours an adapter must reproduce (provider mounts and
destroys the system, scope pushed on mount and released on unmount, innermost asked first, modality
readable, intents reaching a handler, no leak after unmount) live in a single suite that each adapter
mounts with its own mounting function. React first, then vanilla, Vue, Svelte, Angular, in the
adapter order this repository adopted. An adapter that does not pass the suite does not ship.

Amended 2026-09-19, when the suite was written and React ran it: this originally required scopes to
be *released in LIFO order* on unmount. React tears a tree down parent-first, so its outer scope is
released before its inner one — and it makes no difference, because `createIntentBus` removes a
scope by identity (`indexOf` then `splice`, `src/intent-bus.ts:157-158`) rather than by position.
The requirement would have failed every adapter for something unobservable while saying nothing
about a real leak, so the suite asserts that every scope pushed is released and that nothing reaches
a handler afterwards. Dispatch order, which *is* observable, is asserted separately and still LIFO.

**6. Port first, then fill the gaps.** The inherited case count above — the core cases and the React
adapter cases — is ported before new behaviour is written. Then these, which the inherited suite does
not cover:

| Test to add | Why |
|---|---|
| Scroll-and-rescan on a virtualised scroller | `scrollAndRescan` (`src/spatial/spatial.ts:495-522`) re-enters the move one frame of `raf` later, behind a `rescanning` lock, untested |
| `pointerFollowsFocus` in `app` mode | default-on path, `followPointer` at `src/spatial/spatial.ts:252`, untested |
| `data-snav-scroll="center"` | rail centring, the `SCROLL_ATTRIBUTE` read at `src/spatial/spatial.ts:313`, untested |
| `explainMove` parity with the real winner | the diagnostic re-implemented the winner rule instead of sharing it, inherited from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived here |
| The spatial plugin's handling of `scrollX` | `scrollY` is covered by four cases (`src/spatial/spatial.browser.test.ts:399-449`); no case emits `scrollX` into the plugin |
| Zero-size filter with one zero dimension | the filter tested both dimensions, `width === 0 && height === 0` — inherited from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived here — so a 0x40 element stayed a candidate; [ADR-0009](0009-hidden-candidates.md) requires this fixture before the filter changes |
| `WeakRef` fallback path | the strong reference validated with `isConnected`, the fallback the browser baseline requires, needs its own run |
| The inherited hard limits | `MAX_CONTAINER_DEPTH = 16` (`src/spatial/spatial.ts:61`), `MAX_PADS = 4` (`src/gamepad/gamepad.ts:43`) and `MAX_BUTTONS = 20` (`:58`) are asserted nowhere; one fixture each pins the behaviour at the boundary |

**7. Benchmarks: two, not one — and neither exists yet.** The intent stands: `findBestCandidate` on
200 and 2 000 candidates, plus a second benchmark measuring an end-to-end move — candidate
collection, `getBoundingClientRect`, filtering, scoring — on 200 candidates in the browser project.
Neither is written. `vitest` 5.0.1 exports no `bench` function (only the `vitest bench` CLI
survives, and it renames the project, so a `--project` filter no longer matches), so the benchmark —
inherited from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not
re-derived here — waits on a runner being chosen first. Until then the only performance gate is the
median-of-51 guard, kept as an ordinary test in `src/spatial/geometry.test.ts:156-177` with a margin
of roughly two hundred times the historical figure — enough to catch an algorithmic regression and
not enough to flake on a loaded runner. Every published figure records the machine, the browser and
the date of the run; without them it is not a number this project prints.

**8. Gamepad tests drive frames through the `GamepadRuntime` seam.** `getGamepads`, `requestFrame`
and `cancelFrame` are injected (`src/gamepad/gamepad.ts:73-77` and `:107`), so a test
advances time and pad state frame by frame with no hardware and no timers. See
[ADR-0019](0019-gamepad-engine-design.md).

## Amendment, 2026-09-20: the eight gaps of decision 6 are closed

The port landed and the table in decision 6 is no longer a list of gaps. Every row has a fixture,
and one row was factually reversed by the work rather than merely filled. Each entry below names
the file that covers it.

| Row of decision 6 | Covered by |
|---|---|
| Scroll-and-rescan on a virtualised scroller | `src/spatial/spatial.browser.test.ts:853-911` — two cases: it scrolls when nothing is reachable and lands a frame later (`:880`), and it scrolls four fifths of the viewport rather than a whole one (`:900`) |
| `pointerFollowsFocus` in `app` mode | `src/spatial/spatial.browser.test.ts:652-685` — three cases, including that it is off in `composite` and that it bypasses the `onWillMove` veto |
| `data-snav-scroll="center"` | `src/spatial/spatial.browser.test.ts:687-721` — centres when the container asks, stays at `nearest` when it does not |
| `explainMove` parity with the real winner | `src/debug.browser.test.ts:56-111` and `:113-196` — see the reversal below |
| The spatial plugin's handling of `scrollX` | `src/spatial/spatial.browser.test.ts:785-851` — five cases: both signs, a zero value, the 24-pixel rate at full and half deflection, and silence when scrolling is off |
| Zero-size filter with one zero dimension | `src/spatial/spatial.browser.test.ts:723-771` — three cases pinning the `||` filter [ADR-0009](0009-hidden-candidates.md) C1 shipped in this pull request: no size at all (`:738`), flat on a single axis (`:747`), and a 1px hairline kept (`:761`), which is the bound that stops the rule reaching a real target |
| `WeakRef` fallback path | `src/spatial/spatial.browser.test.ts:934-966` — the property is deleted from `globalThis` for the duration of the case, so the strong-reference branch actually runs |
| The inherited hard limits | depth 16 at `src/spatial/spatial.browser.test.ts:913-932`; `MAX_PADS = 4` and `MAX_BUTTONS = 20` at `src/gamepad/gamepad.browser.test.ts:303-325`, driven by a harness offering six slots and a settable button count so the engine's own bound is what the assertion reads |

**The `explainMove` row is reversed, not filled.** Decision 6 recorded that the diagnostic
re-implemented the winner rule instead of sharing it. That is no longer true: `src/debug.ts` imports
`findBestCandidate` and calls it for the winner (`src/debug.ts:14-20`, `:70`), keeping
`scoreCandidates` only for the per-candidate table it displays (`:69`). There is one ranking
implementation, which is what [ADR-0010](0010-dev-mode-diagnostics.md) decision 4 asked for. The
tests that remain are therefore not parity tests against a second implementation but assertions
about where the *diagnostic* is meant to differ from the *engine* —
`src/debug.browser.test.ts:113-179` pins three such places: `explainMove` does not model a
directional redirection, scores one container while the engine walks out of it, and does not model
wrapping. Those differences are now the interesting thing to assert, because the winner rule is
shared and can no longer drift.

**The adapter parity suite of decision 5 grew.** `src/adapter-parity.ts` is the shared suite and
React passes it (`src/react/react.browser.test.tsx:895`). It now exposes a `ParityTree` shape and an
`update(tree)` capability on `ParityAdapter` (`src/adapter-parity.ts:49-84`, `:101`), which is what
lets a case re-render the tree rather than only mount and unmount it. The behaviours it asserts
beyond the original list: LIFO dispatch order, a scope released when only its own subtree unmounts
while the tree stays up, a trap stopping the walk before the scope beneath it, a base scope still
asked through that trap, and a base scope re-registering when it changes on a rerender — the last
being the shape of bug where a prop is honoured on mount and ignored on update
(`src/adapter-parity.ts:151`, `:166`, `:183`, `:194`, `:232`).

**A composition test was added, which decision 6 did not ask for.**
`src/composition.browser.test.ts` mounts the gamepad plugin, the spatial plugin and the focus ring
on one `createInputSystem` and asserts what only the composition can show: a pad press moves the
focus and takes the ring with it, the modality lands on the document once whichever engine moved
last, one `destroy()` unwinds all three, and a pause stops the focus moving until resume
(`:96-160`). Decision 4 says what ships is the composition, so the composition is what is measured;
this is that decision taken one level further up than a single plugin.

**Suite state on the day of this amendment.** `bun run test:unit` → 100 passed in 10 files.
`bun run test:browser` → 243 passed and 1 skipped in 12 files. 343 passed, 1 skipped in total,
across 22 test files. The single skip is the shadow-DOM fixture of
[ADR-0008](0008-shadow-dom.md) (`src/spatial/spatial.browser.test.ts:995-1017`), which ships skipped
on purpose. Both commands run in this repository on 2026-09-21, vitest 5.0.1, the browser project
on chromium.

One configuration change belongs here too: `vitest.config.ts` no longer sets `passWithNoTests`, so
a project that matches no file now fails the run instead of passing it. That was harmless while
there was nothing to run and is a real gate now that there is.

## Amendment, 2026-09-22: decision 5 binds adapters, and the vanilla auto-mount is not one

Decision 5 asks every adapter to reproduce the behaviours of `src/adapter-parity.ts`, and the
amendment above records that the suite grew from six to eleven cases. `@standarx/nav/auto`
([ADR-0023](0023-vanilla-auto-mount.md)) ships without running it, and this record says why
rather than leaving a subpath that quietly skipped the gate.

**The suite's first case is the one that cannot be met.** "Builds exactly one system, and not
during the first render" (`src/adapter-parity.ts:117`) asserts over `ParityProbe.renders()` — what
the system was on each render pass — and the `ParityAdapter` contract asks for `mount`, `update`,
`settle` and `act` around a provider with two nested scope components (`:86-107`). A vanilla
helper has no render pass, no provider and no components. Satisfying the suite would mean
inventing all three for the fixture, and a test that asserts its own fixture is not a gate.

**What it runs instead.** Fourteen browser cases in `src/auto/auto.browser.test.ts`, on the three
engines like every other browser file: the two plugin shapes, the two forwarded
`createInputSystem` options, four on the mode read from the markup, three on a document still
parsing, and two on `destroy`. Decision 2 (a behaviour touching the DOM is a `*.browser.test.ts`)
and decision 3 (three engines) apply unchanged; only decision 5 does not, and only because it is
addressed to adapters.

**Suite state on the day of this amendment.** `bun run test:unit` → 100 passed in 10 files.
`bun run test:browser` → 257 passed and 1 skipped in 13 files. 357 passed, 1 skipped in total,
across 23 test files. The single skip is still the shadow-DOM fixture of
[ADR-0008](0008-shadow-dom.md). Both commands run in this repository on 2026-09-22.

## Consequences

- CI runs the browser project three times, once per matrix entry (`ci.yml`), and four times more
  on chromium alone, in the `react-floor`, `vue-floor`, `svelte-floor` and `angular-floor` jobs
  (`ci.yml`), the last three of which also run the unit project again. It is the price
  of testing focus in engines that disagree about focus, and it is what makes a webkit regression
  visible before a user finds it.
- Playwright browsers must be installed in CI, and a test that needs a browser cannot run in a
  bare node environment. Contributors run one browser locally by default.
- Tests are slower to write than jsdom tests: a fixture must be laid out, not merely rendered.
- Real hardware stays out of reach. No test in this repository proves anything about a television,
  a Steam Deck or a physical pad; device testing is a roadmap item, not a claim.
- The end-to-end benchmark will likely be slower than the arithmetic one by a wide margin. That
  number is not measured yet; no budget is written until it is.

## Alternatives considered

- **jsdom for everything.** Rejected. Focus order, composed paths, computed visibility and scroll
  geometry are approximations there, and they are precisely the engine's contract. A green jsdom
  suite would assert the approximation.
- **`@playwright/test` as a separate runner.** Rejected for now: a second runner means a second
  config, a second reporter and a second way to write a fixture, for a gain that
  `@vitest/browser-playwright` already delivers inside one command. Revisit only if visual or
  multi-page scenarios appear.
- **A fake host for all plugin tests.** Rejected as the default: it tests the plugin against a mock
  of the system rather than against the system. Kept for the plugin contract alone (decision 4).
- **Real-device CI.** Out of scope for v0; no hardware, no budget, and nothing to gate on yet.

## Evidence

- `vitest.config.ts` in this repository: projects `unit` and `browser`, provider
  `playwright()`, `SNAV_BROWSER` selector, include and exclude globs, `.tsx` in both projects, and
  no `passWithNoTests` — the comment at `:14-17` records why it was there and why it is gone.
- `.github/workflows/ci.yml`: nine jobs — `lint` (`:18`), `typecheck` (`:32`),
  `build` (`:42`), `test` (`:60`), `react-floor` (`:75`), `browser` (`:103`) fanned over
  chromium, firefox and webkit at `:103-129` with `fail-fast: false` (`:106`) and `SNAV_BROWSER` set
  per entry (`:129`), `vue-floor` (`:136`), `svelte-floor` (`:171`) and `angular-floor` (`:204`), which is eleven checks. The `build` job runs `bun run build`, then
  `git diff --exit-code` as the exports-map drift gate, then `check:package`, then `check:size`
  (`:42-58`). `react-floor` installs `react@^18.3.1` over the lockfile and re-runs `typecheck` and
  the chromium browser project against the declared peer floor (`:75-101`), so the range
  `package.json` advertises is a range something actually runs. `vue-floor` does the same, the unit project included, for the
  Vue peer with exactly `vue@3.3.0` (`.github/workflows/ci.yml:136-163`), and `svelte-floor` for the
  Svelte peer with exactly `svelte@5.0.0`, the unit project included (`.github/workflows/ci.yml:171-195`),
  and `angular-floor` for the Angular peer with exactly 20.0.0 of `@angular/core` and of the
  Angular packages the tests load, the unit project included (`.github/workflows/ci.yml:204-228`).
- Suite counts, this repository, 2026-09-21: `bun run test:unit` → 100 passed in 10 files;
  `bun run test:browser` → 243 passed, 1 skipped, in 12 files. The skip is
  `src/spatial/spatial.browser.test.ts:996` ([ADR-0008](0008-shadow-dom.md)).
- Port budget: roughly 160 core cases and 8 React-adapter cases, inherited from the predecessor
  implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived here. The bullet
  above is the figure a reader of this repository can check instead.
- `src/spatial/spatial.browser.test.ts:13-15` and `:27-39`: `box()` builds every fixture from one
  inline `style="position:absolute;left:…"` string, and `scene()` is the scene helper —
  `spatialPlugin({ root: host, ...options })` at `:34`, then
  `createInputSystem({ plugins: [plugin] })` at `:35`.
- `src/gamepad/gamepad.browser.test.ts:41-59`: `harness()` holds a `GamepadRuntime` stub with a
  single pending frame callback.
- Scope of the inherited measurement: `findBestCandidate` on 200 and 2 000 candidates, inherited
  from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived
  here. Its narrower surviving half is `src/spatial/geometry.test.ts:156-177` — 200 candidates, and
  the median of 51 samples under 1 ms.
- Behaviours once untested: `rescan` and `pointerFollowsFocus` both have fixtures now, named in the
  amendment table above.
- Historical figure, not re-measured: 4.3 µs for 200 candidates, inherited from the predecessor
  implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived here. Quote it only
  with that attribution attached.
- Related: [ADR-0003](0003-package-boundaries.md), [ADR-0005](0005-real-dom-focus.md),
  [ADR-0009](0009-hidden-candidates.md), [ADR-0019](0019-gamepad-engine-design.md).
