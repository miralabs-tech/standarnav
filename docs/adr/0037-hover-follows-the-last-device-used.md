# ADR-0037: A hover follows the last device used, and an injected intent counts as one

Status: Accepted
Date: 2026-12-25
Deciders: Wesley Cormier

## Context

In `app` mode `pointerFollowsFocus` is on by default ([ADR-0007](0007-navigation-modes.md)), so that a
mouse and a pad do not show two cursors. It was on all the time, whatever device the user held: right
after a pad or a key, one tile brushed by the mouse took the focus, and the next press of A acted on
the wrong element. Measured on 2026-12-25 on chromium, firefox and webkit: one crossing after a
gamepad modality moved the focus, while `data-snav-input` still read `gamepad`.

The package already knew better. The modality tracker leaves a pad or a keyboard session to the
mouse only on a `pointerdown` or after 300 ms of continuous movement (`POINTER_INTENT_MS`,
`src/modality.ts:26`), so that a brushed mouse does not kill the ring. The hover alone ignored it.

The owner added a case on 2026-12-25: an application driven by a program, an agent for example, which
simulates the input. It has to keep the focus as a pad or a keyboard does. A key it dispatches already
counted as the keyboard. An intent it injects through `emit` did not: it moved the focus and left the
modality on `pointer`, so the ring stayed hidden and the mouse could still take the focus back.

## Decision

**1. A hover moves the focus only while the mouse is the last device used.** The `pointerover` listener
of `spatialPlugin` returns while the modality is `keyboard` or `gamepad` (`isFocusVisible`,
`src/spatial/spatial.ts:621`). A `pointerdown`, or 300 ms of continuous movement, gives the modality
back to the mouse, and the next crossing is followed. With a mouse alone nothing changes.

**2. A finger is not held back.** A contact is an intent of its own, and on webkit the tap itself does
not focus a button ([ADR-0036](0036-pointer-follows-the-mouse-not-the-layout.md), amendment of
2026-12-25).

**3. An injected intent sets the modality of its source.** `emit` (`src/input-system.ts:139`) publishes
`gamepad` for the source `gamepad`, and `keyboard` for `keyboard` and `remote`, before the walk, so
the ring and the hover read the right device when the focus moves. `emit` is the way to drive an
application from a program.

**4. The defaults and the types do not move.** `pointerFollowsFocus` stays on in `app` and off in
`composite`, and `false` still turns the listener off.

## Consequences

- A mouse knocked next to a pad no longer moves the focus.
- A quick gesture, under 300 ms, from a pad to a tile no longer takes it on hover: a click does, or a
  longer movement. The movement that hands the modality back is not itself followed; the next
  crossing is.
- An application that called `emit` while the user held a mouse now shows the focus ring and writes
  `data-snav-input="keyboard"` or `"gamepad"`. That is the point: the intent says which device it
  stands for.
- `spatialPlugin().move()`, `focus()` and `focusFirst()` do not touch the modality. An application calls
  them on a mouse user's behalf too, to place the focus in a dialog it opens, and a ring there would be
  wrong.
- A program that drives a real pointer is a mouse: its events are the browser's own, and nothing tells
  them from a hand.
- Shipped as a `fix`. Bytes, min+gzip: the spatial engine goes from 3 814 B to 3 852 B, its cap raised
  to 4.00 kB by the amendment of 2026-12-25 to [ADR-0017](0017-size-budgets.md). The core goes from
  3 570 B to 3 584 B, the whole of its 3.50 kB cap: the next byte in the core needs an amendment.

## Alternatives considered

| Option | Why not |
|---|---|
| **Off by default, the application opts in** | With a mouse, the hovered tile and the focused one differ: the two cursors ADR-0007 set out to avoid. It also breaks every `app` page, so a minor version that a `^0.4.1` range refuses. |
| **Keep following always** | A knocked mouse steals the focus from the pad, and turning the option off brings the two cursors back. |
| **A new `source` for programs** | One more value in `IntentSource` for every consumer to handle, when `source` already names the device the program stands for. |

## Evidence

- Code: the `pointerover` listener, `src/spatial/spatial.ts:614-630`; `emit`,
  `src/input-system.ts:135-145`.
- Tests: seven cases in `src/spatial/pointer-follow.browser.test.ts`, under "a hover follows only while
  the mouse is the last device used (ADR-0037)", and "reads an injected intent as the device its source
  names" in `src/input-system.browser.test.ts`. Without the change five of the eight fail on chromium,
  firefox and webkit; the three others pin what must not move: a long movement, a click and a finger.
- `bun run test:unit` on 2026-12-25: 142 passed in 15 files. `bun run test:browser` the same day: 536
  passed and 1 skipped in 19 files on each of the three engines.
- On the playground, the same day, with Playwright's real mouse and keyboard on the three engines: after
  ArrowDown, one crossing leaves the focus where it is; 700 ms of movement takes it.
- Bytes: `bun run build` then `scripts/size-budget.ts` printing bytes, 2026-12-25.
- Request: the owner's answer of 2026-12-25, after standarui reported the hover as always on.
