# ADR-0036: pointerFollowsFocus follows the mouse, not the layout

Status: Accepted
Date: 2026-11-11
Deciders: Wesley Cormier

## Context

In `app` mode `spatialPlugin` follows the pointer by default ([ADR-0007](0007-navigation-modes.md)):
a capture `pointerover` listener on the document focuses the focusable it reaches
(`src/spatial/spatial.ts:602-632`). Browsers also send `pointerover` when the mouse has not moved
at all: a node mounted under it, or a scroll that brings another node under it, becomes the new
target. Every one of those events moved the focus.

A consumer, miralabs-ui, measured the effect in its pull request #158: under chromium and webkit a
button mounted under a parked mouse took the focus back right after a gamepad `moveDown`. The product
risk is a pad scrolling a list while the mouse rests on it, with the focus jumping to the row under
the cursor. Its own test now parks the mouse outside the scene to stay green.

Measured here on 2026-11-11 with a Playwright probe (headless, mouse parked, 300 ms wait):

| Event under a resting mouse | chromium | firefox | webkit |
|---|---|---|---|
| a button mounted under it | nothing in 300 ms | `pointerover` | `pointerover` |
| a list scrolled under it | `pointerover` | `pointerover` | `pointerover`, then a `pointermove` |

Every event in the table carries the `clientX` and `clientY` the mouse already had. The webkit
`pointermove` rules out the fix the consumer suggested, following only after a `pointermove`.

## Decision

**1. A `pointerover` at unchanged coordinates is ignored.** The plugin keeps the last `clientX` and
`clientY` it saw, from `pointermove` and from `pointerover` (one position per mouse since the
amendment of 2026-12-25 below). A `pointerover` at the same coordinates comes from the layout and
leaves the focus where it is. A `pointerover` at new coordinates comes from the mouse and is followed
as before.

**2. No recorded coordinates means record, not follow.** Until the plugin has seen one pointer
event there is no evidence the mouse moved, so the first `pointerover` after the set-up only records
its coordinates. That covers the consumer's case in both orders: a scene mounted under a mouse parked
before the plugin started, and a node mounted under a mouse parked after it. A real mouse sends a
`pointermove` with the first crossing, so the next crossing is followed.

**3. Nothing else changes.** The hover still bypasses `onWillMove`. It still writes the
marker and the container memory only when the focus landed ([ADR-0005](0005-real-dom-focus.md)).
`pointerFollowsFocus: false` still turns the whole listener off. (Since 2026-12-25 a hover is also
ignored while a pad or a keyboard is the last device used,
[ADR-0037](0037-hover-follows-the-last-device-used.md).)

## Consequences

- A pad that scrolls a list, or a scene that mounts under a parked mouse, keeps its focus on every
  engine. The next real mouse move takes the focus again.
- The first element a mouse crosses after the set-up is not focused, only the next one. A synthetic
  `pointerover` dispatched with no coordinates is ignored once the plugin has seen one at `0, 0`. The
  five such dispatches in `src/spatial/spatial.browser.test.ts` now go through `pointAt`, a move at
  one point then the crossing at the next. In miralabs-ui `origin/main`, read on 2026-11-11 and not
  run, three tests dispatch a synthetic `pointerover`, for a tooltip, a toast stack and the vanilla
  parity scene; none of them asserts that the focus follows the pointer.
- A second capture listener, `pointermove`, is installed while the pointer is followed. It only
  stores two numbers (one short string per mouse since the amendment of 2026-12-25).
- A layout change that happens while the mouse is moving is followed as before: its `pointerover`
  arrives at new coordinates.
- Shipped as a `fix`. Bytes: no cap moved. The spatial engine goes from 3 726 B to 3 791 B min+gzip,
  of a 3 840 B cap (3.75 kB), so 49 bytes are left.

## Amendment, 2026-12-25: one position per mouse, not one for every pointer

Decision 1 kept a single last position for the whole document. A consumer, standarui, reported the
hole on 2026-12-25 from its CI, on Firefox under Linux: two pointers of type `mouse` at rest,
`pointerId` 1 at (238.9, 49.8) and `pointerId` 0 at (149.3, 209.1), each sent a trusted `pointerover`
on every change of the page, with no `pointermove`. Each event was compared with the position of the
other pointer and read as a move, so the focus jumped to the hovered element: 8 runs red out of 8,
green with `pointerFollowsFocus: false`. That trace is the consumer's. Where its second pointer comes
from was not found here: the whole browser suite of this repository, run on 2026-12-25 on Firefox under
Linux, only ever received trusted events from `pointerId` 0.

**Each mouse has its own position.** `moved` (`src/spatial/spatial.ts:605-611`) compares an event with
the last position of the same `pointerId`. Decision 2 now holds for each mouse: its first event only
records.

**Fingers and pens share one.** Chromium gives a finger a new `pointerId` at each contact: 2, 3 and 4
for three taps, where firefox and webkit gave 0 three times (measured 2026-12-25 with Playwright's
`touchscreen.tap`). A position per id would therefore grow for as long as the page lives, and would
never follow a finger, whose first event would always be the one that only records. With one shared
position a contact at a new spot is followed, as before. It matters on webkit, where the same three
taps left no button focused: there the tap itself does not focus it.

What it leaves open: two pens, or a pen and a finger, at rest together still share one position. And
the first contact of a finger after the set-up only records, even when a mouse was seen before it.

Tests: four cases in `src/spatial/pointer-follow.browser.test.ts`, under "each resting pointer keeps
its own position (ADR-0036)", with dispatched events that carry the ids of the report: two mice at
rest, a mouse and a pen at rest, a mouse that moves while another rests, and a finger that comes back
under a new id. Without the change the first three fail on chromium, firefox and webkit, and the
fourth passes. With it, `bun run test:browser` on 2026-12-25 gives 528 passed and 1 skipped in 19
files on each of the three engines, and the same on Firefox under Linux (Ubuntu 24.04 in WSL). Bytes,
`bun run build` then `scripts/size-budget.ts` printing bytes, the same day: the spatial engine goes from
3 791 B to 3 814 B min+gzip of a 3 840 B cap, so 26 bytes are left and no cap moved.

## Alternatives considered

| Option | Why not |
|---|---|
| **Follow only after a `pointermove`** | The consumer's suggestion. Webkit sends a synthetic `pointermove` after a scroll, so a scroll under a resting mouse would still steal the focus there. |
| **Ignore `pointerover` for one frame after each engine move** | It covers the pad's own scroll, not a mount or a scroll the application makes, and it adds a timer to the plugin. |
| **Change nothing, document `pointerFollowsFocus: false`** | No bytes, but every `app` page that mixes a pad and a mouse keeps the jump. |

## Evidence

- Code: the `followPointer` block in `setup`, `src/spatial/spatial.ts:602-632`, with `moved`
  comparing the coordinates.
- Tests: `src/spatial/pointer-follow.browser.test.ts`, four cases driven by `userEvent.hover`, that
  is by the real mouse: a scroll under a resting mouse, a mouse that moves after it, a node mounted
  under a mouse parked after the set-up, and a scene mounted under a mouse parked before it. Measured
  2026-11-11 with `bun run test --project browser src/spatial/`: 103 passed and 1 skipped on
  chromium, firefox and webkit (the last two with `SNAV_BROWSER`). With the change to `spatial.ts`
  stashed, the new file fails 3 of 4 on chromium and firefox and 2 of 4 on webkit, where the scene
  mounted under a mouse parked before it is green without the change.
- Bytes: `bun run build` then `scripts/size-budget.ts` printing bytes, on 2026-11-11: spatial engine
  3 726 B without the change, 3 791 B with it, cap 3 840 B.
- Request: miralabs-ui, measured in its pull request #158; its test "keeps the crossing when the mouse
  rests where the scene will mount" in `packages/react/src/components/gamepad.browser.test.tsx` of that
  repository.
