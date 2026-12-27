# ADR-0009: Which candidates count as visible

Status: Accepted
Date: 2026-09-18
Deciders: Wesley Cormier

The owner settled the two behaviour changes on 2026-09-20, and they were settled the opposite way
from each other. **(C1)**, dropping a candidate with any zero dimension, is **accepted for v0** and
is the one change this record announces; it is written and shipped in this pull request, with three
fixtures holding it in place. **(C2)**, dropping `opacity: 0`, is **refused for v0 and deferred to
v1**. They do not ship together — which is what this ADR originally assumed — and the amendment at
the foot of the record says why. Every other rule below describes what the code already does: it is
inherited from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not
re-derived here.

## Context

A move is only as good as its candidate list. Every element the engine keeps is a place the focus can
land, and every element it drops is a place the user cannot reach. The rule has to be one rule, in one
place, or the d-pad and the Tab key disagree.

The rules as they stand in this repository, all of them in two modules. Every rule below except the
last was inherited from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md))
and not re-derived here; the last is the one (C1) has since changed.

| Rule | Where | What it does |
|---|---|---|
| `FOCUSABLE_SELECTOR` | `src/tabbable.ts:18-39` | The shape of a candidate: form controls without `disabled`, `a[href]`, `area[href]`, `iframe`, `object`, `embed`, `audio/video[controls]`, `summary`, `[contenteditable]`, `[tabindex]`. |
| `isHidden` | `src/tabbable.ts:48-61` | `checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })` where the browser has it; otherwise `offsetParent === null && getClientRects().length === 0`. Since 2026-09-26 the fallback reads the computed `visibility` after the boxes (rule 5, second amendment of that date). |
| `isInert` | `src/tabbable.ts:63-65` | `closest("[inert]")`. An inert subtree is still visible, so it is a separate question. |
| `aria-disabled` | `isFocusable`, `src/tabbable.ts:67-85`, with the comment saying so at `:82-83` | Stays focusable, on purpose: APG wants disabled menu items and toolbar buttons reachable, unlike natively disabled controls. |
| `aria-hidden` | not filtered anywhere | Deliberate. A roving item is `tabindex="-1"` so the container owns one tab stop, and steering to it is the d-pad's whole job. The opt-out is `data-snav-ignore`, not a filter. |
| Zero-size filter | `collectNavNodes`, `src/spatial/spatial.ts:201` | `rect.width === 0 \|\| rect.height === 0`. Either dimension, since (C1); the inherited rule asked for both, so a 0x40 element stayed a candidate. |

The `aria-hidden` reading is documented and tested, not accidental:
`src/spatial/spatial.browser.test.ts:452-508` states the trap ("the trap that caught two components
in one day"), then pins three cases together — the d-pad reaches a
focusable the tab order skipped even when it is `aria-hidden`; the ignore attribute closes it and the
move lands on what is behind; and a roving item stays reachable, which is what stops someone "fixing"
the first case by filtering every `tabindex="-1"` out of the engine.

What is tested today: `hidden`, `display: none`, `inert` and `aria-disabled` — "ignores hidden and
inert subtrees" and "keeps aria-disabled items reachable, as APG asks"
(`src/tabbable.browser.test.ts:36-51`).

What is not tested, and where the rules are therefore only as good as a reading (**no longer**
since 2026-09-26: every row has its fixture, and the first row's rule was changed by it, second
amendment of that date):

| Gap | Current behaviour, by reading | Consequence |
|---|---|---|
| `visibility: hidden` on the fallback path | `checkVisibility({ visibilityProperty: true })` excludes it; the fallback does not, because such an element still has client rects and an offset parent | The rule differs between a modern desktop browser and the fallback runtimes — and the fallback is the live path on the whole supported TV tier, since `checkVisibility` is Chrome 105 / Safari 17.4 / Firefox 106 (caniuse and MDN BCD, fetched 2026-09-18) while the supported tier starts at Chromium 85 ([ADR-0013](0013-browser-baseline-and-fallbacks.md)) |
| `opacity: 0` | Kept. Not asked of `checkVisibility` (the `opacityProperty` option is not passed at `src/tabbable.ts:57`) and invisible to the fallback | A fade-out overlay stays a target while it is transparent |
| `clip-path` | Kept. Nothing reads it | An element clipped to nothing is a target |
| Clipped by an `overflow: hidden` ancestor | Kept | Sometimes right, sometimes not: see the decision |
| Outside the scroller's viewport | Kept | This is exactly how a long list works: the move lands, then `scrollFocusIntoView` brings it in with `scrollIntoView` (`src/spatial/spatial.ts:307-319`) |

The last two are the reason this ADR is not "exclude everything you cannot see". `scrollAndRescan`
(`src/spatial/spatial.ts:495-522`) scrolls by `SCROLL_STEP_RATIO` of the scroller and rescans one
frame later, precisely because a virtualised list mounts its next rows on the scroll. A visibility rule that drops
off-screen candidates would break the feature that exists to reach them.

## Decision

Fixtures first. No rule below changes in the code until a browser fixture exists that fails on today's
behaviour and passes on the new one. The fixture set lives in `src/spatial/spatial.browser.test.ts`
and `src/tabbable.browser.test.ts`, one case per line of the gap table above, including the two cases
that are expected to keep their current behaviour.

Both files exist at HEAD and part of that set is written: the three zero-size
cases at `src/spatial/spatial.browser.test.ts:723-771`, and `hidden`, `inert` and `aria-disabled` at
`src/tabbable.browser.test.ts:36-51`. The rows still without a fixture are `visibility: hidden` on
the fallback path, `opacity: 0`, `clip-path`, and the two clipping rows — each of them a row whose
rule this decision leaves unchanged, except the first, which rule 5 changes and which therefore
still owes its fixture. **No longer** since 2026-09-26: all five have one, and rule 5 is written
(second amendment of that date).

Then, in order:

1. **(C1) Exclude a candidate whose rect has any zero dimension — accepted for v0.**
   `rect.width === 0 || rect.height === 0` replaces the `&&` inherited from the predecessor
   implementation ([ADR-0002](0002-license-and-copyright.md)). A 0x40 element occupies no space on
   screen; scoring it gives the focus a destination with no visible
   location. The owner accepted it on 2026-09-20 over the objection that a 0-width cell is a
   plausible way to model a collapsed column: a collapsed column should be skipped over rather than
   entered, which is what the change does. It is **implemented at HEAD**:
   `src/spatial/spatial.ts:201` is `if (rect.width === 0 || rect.height === 0) continue;`, inside
   `collectNavNodes`, and the comment above it (`:196-200`) names this rule and the ADR it comes
   from. Three fixtures hold it: "drops an element with no size at all"
   (`src/spatial/spatial.browser.test.ts:738`), "drops one
   that is flat on a single axis" (`:747`, the case that fails if the operator is put back) and
   "keeps an element the width of a hairline" (`:761`, which bounds the rule at zero so a 1px
   divider stays a target).
2. **(C2) Exclude `opacity: 0` — refused for v0, deferred to v1.** The mechanism would be
   `opacityProperty: true` passed to `checkVisibility` where the browser accepts it, with
   `getComputedStyle(node).opacity === "0"` on the element itself where it does not. Refused on two
   counts, both of which are about the fallback rather than the modern path. Opacity is only
   readable from a computed style, so the fallback costs one `getComputedStyle` per candidate in the
   hot loop — and the fallback is the live path across the whole supported tier, because
   `checkVisibility` is Chrome 105 / Safari 17.4 / Firefox 106 while the tier starts at Chromium 85
   ([ADR-0013](0013-browser-baseline-and-fallbacks.md)). And the test it buys is incomplete anyway:
   opacity inherited from an ancestor does not reach the child's computed value, so a candidate
   inside a transparent parent still passes. Paying a per-candidate style read for a test that
   misses the common case is the wrong trade for v0. It is a v1 item, and v1 is where the ancestor
   question is answered rather than skipped.
3. **Keep overflow-clipped candidates reachable.** They are not excluded. They are reached through
   scroll-and-rescan, which is how virtualised lists work. If a fixture later shows a case where that
   produces a move to nowhere, the answer is a better rescan, not a filter.
4. **Leave `clip-path` as a documented limitation.** No code, no cost, one line in the documentation.
   Reading `clip-path` means parsing a shape and intersecting it with a rect, per candidate, per move.
   It stays out until a fixture proves a real need.
5. **Align the fallback with `checkVisibility` for `visibility: hidden`.** The fallback gains a
   `getComputedStyle(node).visibility === "hidden"` test so the two paths answer the same thing on the
   tier the project actually supports. This is not a behaviour change on the modern path; it is the
   removal of a divergence. Written on 2026-09-26 as `!== "visible"` rather than `=== "hidden"`,
   because `checkVisibility` drops `visibility: collapse` too on all three engines (second
   amendment of that date).
6. **Keep `aria-disabled` and `aria-hidden` as they are.** Both are load-bearing, both are tested, and
   both have an opt-out (`disabled`, `data-snav-ignore`). See [ADR-0008](0008-shadow-dom.md) for the
   other half of "what the scan can see".

## Consequences

- The visibility rule stays in one module (`src/tabbable.ts`), asked by the tab order helpers
  (`getTabbables`) and by the spatial engine's `collectNavNodes` alike — and by anything that comes
  to trap or restore focus, a feature inherited from the predecessor implementation
  ([ADR-0002](0002-license-and-copyright.md)) and not re-derived here. A divergence between the Tab
  key and the d-pad becomes a test failure, not a support ticket.
- One new `getComputedStyle` call appears on the fallback path, for rule 5 and only for candidates
  that already passed the selector test; the modern path stays one `checkVisibility` call per
  candidate. With (C2) refused, that is one style read per candidate and not two, which is the
  measurable part of refusing it. Neither is measured: this repository has no benchmark at all, and
  the timing guard it does have (`src/spatial/geometry.test.ts:156-177`, median of 51 samples under
  1 ms for 200 candidates) calls `findBestCandidate` alone — never `collectNavNodes`,
  `getBoundingClientRect`, `querySelectorAll` or `checkVisibility`. Measuring the full scan is a
  separate task; see [ADR-0018](0018-testing-strategy.md), decision 7, for why there is no bench.
- Rule 5 is a `fix`, and it shipped in `0.3.1` on 2026-10-10 (`75903a7`, the `tabbable` entry of the
  CHANGELOG).
- (C1) is breaking for anyone relying on the tolerance it replaced, and it is the only breaking change
  this record announces. It ships on its own, with a line in CHANGELOG naming the escape hatch:
  `data-snav-ignore` to remove a candidate, a non-zero size on both axes to keep one. (C2) carries
  no announcement because it does not ship; when it reaches v1 it gets its own line, and an element
  kept only by its transparency is a candidate until then.
- The documentation gains a short "why can my element not be reached" list, which is the same list the
  development-mode scan of [ADR-0010](0010-dev-mode-diagnostics.md) reports.
- The fixtures for the zero-size rule exist (`src/spatial/spatial.browser.test.ts:723-771`, three
  cases) and they pin the decided rule, which is what made (C1) land as a visible inversion rather
  than as a silent edit: the case at `:747` fails the moment the operator goes back to `&&`, and the
  case at `:761` fails the moment the rule creeps from zero to small. The README claims nothing
  about clipping, and states the same size and opacity rules as this record: an element with a
  zero dimension on either axis is not a candidate, and `opacity: 0` is kept for v0 and deferred
  to v1.

## Amendment, 2026-09-20: the two changes are separated

This record was written on the premise that (C1) and (C2) would land in one version, and every
consequence above was costed for the pair. The owner settled them separately, so the premise is
gone and the record is rewritten around the split rather than left reading as one decision.

What separates them is the fallback path, not the rule. (C1) reads a rect the engine already takes
— `getBoundingClientRect` is called for every candidate whatever else happens
(`src/spatial/spatial.ts:195`) — so changing `&&` to `||` costs nothing and asks
for no new browser API. (C2) reads a property that exists only in a computed style. On the modern
path that is an option flag on the `checkVisibility` call the engine already makes; on the fallback
path, which is the live path across the supported tier, it is a fresh `getComputedStyle` for every
candidate of every move. And the answer it returns is partial either way, because opacity
inherited from an ancestor is not in the child's computed value: the fade-out overlay this ADR gave
as the motivating case is usually the ancestor, not the candidate.

So the two changes have different costs, different risks and different completeness, and bundling
them would have made the cheap one wait for the expensive one. (C1) is v0 work and is done, behind
the fixtures this record asked for first. (C2) is a v1 item and is recorded in
[ROADMAP.md](../../ROADMAP.md) as one.

The status line moves from Proposed to Accepted with this amendment. The decision the record now
carries is a decision, not a question: rules 3 to 6 were never in doubt, rule 5 is a divergence
removal rather than a behaviour change, and the two riders that held the status open are closed.

## Amendment, 2026-09-24: the candidate set drops what every engine refuses

This record is about what the engine drops for being invisible. [Issue #19](https://github.com/StandarX-miralabs-tech/standarnav/issues/19)
showed the candidate set also kept elements that are visible and that no engine will focus, which
the d-pad then chose and could not land on. Two changes to the first row of the Context table,
measured on chromium, firefox and webkit on 2026-09-24 and recorded in
[ADR-0030](0030-refused-focus-next-candidate.md):

- The `summary` arm is `details>summary:first-of-type`. A second `<summary>`, one nested deeper in
  its `<details>` and one outside any `<details>` are refused on all three; the first child
  `<summary>` is the only one the browser treats as the control.
- `isFocusable` rejects an element with no `tabindex` inside an editing host that is a link, or
  that is focusable only for being editable (`src/tabbable.ts:73-81`). The arms that take the focus
  in their own right, which such an element does not match, are now a named list
  (`NATIVE_SELECTOR`, `:18-30`), and `FOCUSABLE_SELECTOR` is that list followed by `a[href]`,
  `[contenteditable]:read-write` and `[tabindex]` (`:32-39`).

So the row's list now reads: form controls without `disabled`, `area[href]`, `iframe`, `object`,
`embed`, `audio/video[controls]`, the first `<summary>` of a `<details>`, then `a[href]`,
`[contenteditable]` and `[tabindex]`, minus a link and an editable-only element inside a host that
carry no `tabindex`. The rule is one rule in one place still: the d-pad and the Tab key read the same
`isFocusable`, and `isTabbable` stopped calling such a link a Tab stop. What some engines refuse and
others focus — an `<embed>` with a `type` and no `src`, an empty `<object>`, a link with a
`tabindex` inside a host on firefox — stays a candidate, and the spatial engine goes on to the next
one when the browser refuses it (ADR-0030). Tests: "drops a link and a nested editable of an
editing host, unless they carry a tabindex" and "takes only the first summary child of a details as
focusable" in `src/tabbable.browser.test.ts`, which fail at cc0b219.

## Amendment, 2026-09-26: an image-map area is a candidate, by its shape

[Issue #30](https://github.com/StandarX-miralabs-tech/standarnav/issues/30) found the visibility
row wrong for one element. Chromium and webkit report an `<area href>` of a map in use with no
client rect, no offset parent and `checkVisibility()` `false`, yet focus it and reach it with Tab,
as firefox does; so `isHidden` dropped on two engines a candidate all three focus. Measured on
2026-09-26 and recorded in [ADR-0031](0031-image-map-area-candidate.md), the candidate set and two
rows of the Context table change:

- **The candidate set** gains the areas of the image maps in use: `area[href]` was in the selector
  already, and an area is no longer hidden when an image uses its map and is itself visible. An
  area of a map no image uses, or one outside any `<map>`, stays out, as every engine refuses it.
- **`isHidden`** answers for an `<area>` with the image that uses its map: hidden when there is
  none, otherwise what `isHidden` says of the image (`src/tabbable.ts:49-52`). The image is the
  first `img[usemap]` of the area's tree naming the map by its `name` or `id` that is not hidden,
  or the last when all are, found by `imageOf` (`:155-176`). `isInert` still reads the area itself, so `inert` on the map's ancestors drops it
  although every engine focuses it; ADR-0031 records that as a deviation.
- **The zero-size filter** reads its rect through `rectOf` (`src/dom/platform.ts:14-48`) on the same
  line, `src/spatial/spatial.ts:195`: `getBoundingClientRect()` for every candidate except an area
  with an image, whose rect is its `shape` and `coords` laid over the image's box. That box is
  all zero for an area on chromium and webkit and the image's whole rect on firefox. A shape that
  describes nothing — too few coordinates, or a negative radius — is a zero rect, and (C1) drops it
  at `:201` like any other.

The rule is still one rule in one place: the Tab key and the d-pad read the same `isFocusable`.
Tests: "keeps an area of an image map in use, and drops one no image uses"
(`src/tabbable.browser.test.ts`) and "drops a shape that describes nothing"
(`src/spatial/spatial.browser.test.ts`), which fail at cf28e57, the first on chromium and webkit,
the second on firefox.

## Amendment, 2026-09-26 (second): every row of the gap table has its fixture, and rule 5 is written

The decision above asked for fixtures first, one per row of the gap table, and left rule 5 owing
its own. Both are done, measured on chromium, firefox and webkit on 2026-09-26 with `SNAV_BROWSER`
at each in turn, and the reading of `src/tabbable.ts:55-60` that the Evidence section calls "not
measured in a browser" is now a measurement.

**Rule 5, as written.** `isHidden` keeps its line count, so that no anchor below it moves: the
fallback at `src/tabbable.ts:59-60` reads the layout boxes first, as before, and then the computed
`visibility` of the element, `getComputedStyle(node).visibility !== "visible"`. Not `=== "hidden"`,
as the rule above is worded: `checkVisibility({ visibilityProperty: true })` is `false` for
`visibility: collapse` on all three engines, and no engine focuses a collapsed control either, so
the fallback reads what `checkVisibility` reads. The box test reads `offsetParent` as
`!node.offsetParent` rather than `=== null`, because an SVG element has no such property at all:
a `<g tabindex="0">` under `display: none` passed the old test on the fallback path, `undefined`
being not `null`, and is dropped by `checkVisibility`; it is dropped by both paths now. The style
is read once per candidate that has a box, on the fallback path only, the cost the Consequences
above priced for rule 5 and the same read refusing (C2) saved; the modern path is still one
`checkVisibility` call per candidate. A child set back to `visibility: visible` inside a hidden
parent is focused by every engine and kept by both paths. The core line reads 3 488 B min+gzip,
24 bytes more than the 3 464 B of the amendment of 2026-09-26 to
[ADR-0017](0017-size-budgets.md), under the unchanged 3.50 kB (3 584 B), 96 bytes of room; no
cap moves.

**The fixtures.** In `src/tabbable.browser.test.ts`:

- "drops visibility: hidden on the fallback path, as checkVisibility does" — `hidden`, `collapse`,
  a hidden parent, a child set back to `visible`, a `display: none` parent, a `position: fixed`
  button hidden and one shown, and an SVG `<g tabindex="0">` under `display: none` and one shown,
  each asked of `checkVisibility({ visibilityProperty: true })` and of `focus()`, then of
  `isFocusable` and `getTabbables` with `checkVisibility` present and with the method deleted from
  `Element.prototype` for the case, the way the `WeakRef` case of
  [ADR-0013](0013-browser-baseline-and-fallbacks.md) deletes the constructor. It fails at a0c2668,
  the commit before rule 5, with the fallback listing `hidden`, `collapsed` and `inherited` among
  the tabbables.
- "never counts a clickable div without a tabindex, until it is given one" — the `div` of the open
  item of [ROADMAP.md](../../ROADMAP.md), listening to `click` and refused by `focus()` on all
  three engines; `tabindex="0"` makes it a Tab stop, and nothing else does.

In `src/spatial/spatial.browser.test.ts`, the describe block "spatialPlugin — what the visibility
rule keeps (ADR-0009)", one case per row of the gap table this decision leaves unchanged:

- "lands on a candidate a clip-path clips to nothing" — rule 4, the documented limitation.
- "lands on a candidate at opacity: 0, which v0 keeps" — (C2) refused for v0: the fixture pins the
  v0 rule and is the one to invert when (C2) lands in v1.
- "lands on a candidate an overflow: hidden ancestor clips, and scrolls it into view" — rule 3: the
  move lands on the clipped button and `scrollFocusIntoView` scrolls the clipping box to show it,
  smoothly, hence the wait in the test.
- "lands on a candidate outside its scroller's viewport, with no rescan" — the last row: a mounted
  row below the fold is a candidate, the move lands on it in the same call, and the scroller
  follows. Only a row that does not exist yet needs the rescan of `scrollAndRescan`.

The two items of ROADMAP.md that asked for these fixtures are removed with this amendment, as
that file's rules want, and the heading they sat under, "Test fixtures still missing", is retitled
"Benchmarks still missing" since that is all it holds now. Suite state with them, 2026-09-26:
`bun run test` → 628 passed, 1 skipped (629) in 32 files, of which `bun run test:unit` 121 in 14
and `bun run test:browser` 507 and the skip in 18; `SNAV_BROWSER=firefox bun run test:browser`
and the same with `webkit` → 507 passed, 1 skipped in 18 files each.

What this amendment does not change: the Context table, the gap table and the Evidence above keep
their text, with a pointer to this amendment where a sentence no longer holds, and rule 5 keeps
its wording `=== "hidden"` as the decision was taken, with the measured `!== "visible"` beside it.

## Alternatives considered

**IntersectionObserver-based visibility.** Observe every candidate, keep a live set of what is on
screen, filter the scan against it. Rejected: it is asynchronous by construction, so the first move
after a mutation reads a stale set; it needs an observer per scroll root and a lifecycle to tear them
down; and it answers "is on screen", which is the wrong question — off-screen candidates are exactly
what scroll-and-rescan exists to reach.

**Pure geometric clipping against every scroll ancestor.** For each candidate, walk up to the root
intersecting the rect with each clipping ancestor. Rejected for the hot path: it multiplies the per-move
cost by the depth of the tree, on runtimes whose supported tier starts at Chromium 85
([ADR-0013](0013-browser-baseline-and-fallbacks.md)), and it still
answers the wrong question for virtualised lists. It stays a plausible tool for the development-mode
scan, where cost does not matter.

**Exclude everything a screen reader ignores (`aria-hidden` included).** Rejected, and pinned by a test
so it stays rejected: `src/spatial/spatial.browser.test.ts:452-508`.

## Evidence

- `src/tabbable.ts:18-39`, `:48-61`, `:63-65`, `:67-85` — `FOCUSABLE_SELECTOR`, `isHidden`,
  `isInert`, `isFocusable` and the `aria-disabled` comment at `:82-83`.
- `src/tabbable.browser.test.ts:36-51` — the only visibility coverage that exists:
  `hidden`, `display: none`, `inert`, `aria-disabled`. Since 2026-09-26 the fallback path and every
  row of the gap table have theirs too, named in the second amendment of that date.
- `src/spatial/spatial.ts:201` — the zero-size filter, either dimension, inside `collectNavNodes`
  (`:171-206`).
- `src/spatial/spatial.ts:307-319`, `:495-522` — `scrollFocusIntoView` on landing, and
  `scrollAndRescan` one frame later.
- `src/spatial/spatial.browser.test.ts:452-508` — the `aria-hidden` decision and
  its three cases (the block comment at `:452-473`, then the cases at `:475`, `:487` and `:500`).
- The guard `src/spatial/geometry.test.ts:156-177`, "scores 200 candidates in well under a
  millisecond", and what it does not measure. Any benchmark figure for the full scan is inherited
  from the predecessor implementation ([ADR-0002](0002-license-and-copyright.md)) and not re-derived
  here: this repository has no benchmark and no `bench` script ([ADR-0018](0018-testing-strategy.md),
  decision 7).
- State at HEAD in this repository: the zero-size filter is
  `rect.width === 0 || rect.height === 0` at `src/spatial/spatial.ts:201`, under a comment at
  `:196-200` naming (C1) and this record — so (C1) is decided and written.
  `src/tabbable.ts:48-61` carries `isHidden` with the
  `checkVisibility({ contentVisibilityAuto: true, visibilityProperty: true })` call and the
  `offsetParent === null && getClientRects().length === 0` fallback: `opacityProperty` is not
  passed, and the fallback has no `visibility` test, so rule 5 is also still to be written. **No
  longer** since 2026-09-26: the fallback reads the computed `visibility` at `:60`, after the boxes
  at `:59` (second amendment of that date).
  `src/tabbable.ts:67-85` is `isFocusable`, with `aria-disabled` deliberately absent and the
  comment saying so; nothing filters `aria-hidden` anywhere.
- Fixtures in this repository: `src/spatial/spatial.browser.test.ts:723-771`, the
  candidate filter — "drops an element with no size at all" (`:738`), "drops one that is flat on a
  single axis" (`:747`) and "keeps an element the width of a hairline" (`:761`), the last being the
  bound that stops (C1) reaching a real target. A shared helper at `:731-736` resets padding, border
  and `min-width`, because a Chromium UA button measures 16 x 6 at width 0 and would never reach the
  filter at all. `src/spatial/spatial.browser.test.ts:474-508`, the three `aria-hidden` cases,
  carrying the trap they pin. Suite state at HEAD: `bun run test:unit` → 121 passed in
  14 files; `bun run test:browser` → 507 passed and 1 skipped in 18 files, the skip being the
  shadow-DOM fixture of [ADR-0008](0008-shadow-dom.md).
- `checkVisibility` availability: Chrome 105, Safari 17.4, Firefox 106 (caniuse and MDN browser-compat
  data, fetched 2026-09-18; table with URLs in
  [docs/research/tv-runtime-compatibility.md](../research/tv-runtime-compatibility.md)). Supported
  tier of this project: Chromium 85, Safari 15, Firefox 79
  ([ADR-0013](0013-browser-baseline-and-fallbacks.md), decided 2026-09-18).
- Behaviour of `visibility: hidden` and `opacity: 0` under the fallback is derived by reading the two
  lines of `src/tabbable.ts:59-60`, not measured in a browser. The fixtures required by this decision are
  what will turn that reading into a fact. Measured on 2026-09-26 on chromium, firefox and webkit
  (second amendment of that date).
