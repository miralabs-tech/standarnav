# Roadmap

Status: `@standarx/nav@0.4.1` is on npm since 2026-11-11 ([ADR-0012](docs/adr/0012-versioning-and-release.md)). <!-- x-release-please-version-date -->
The first, `0.1.0`, went out on 2026-09-22; every release since is in [CHANGELOG.md](CHANGELOG.md).
Nothing has been run on a television, and no demo exists yet.

This file lists what is still open. What is done is in the git history and, from `0.1.0` on, in the
CHANGELOG release-please writes.

## How this file is maintained

- An item that depends on a measurement says "measure first"; it cannot be closed by an opinion.
- New work is added to the section it belongs to, never silently retitled.
- An item is removed when it ships, not ticked — the commit is the record.

## v0: what is still open

The engine navigates between focusable elements, the five controls that hold a value are wired, the
`<select>` question is answered, the on-screen keyboard is built, and the first version is
published. What follows is what v0 still owes, and none of it blocks the next release: the
keyboard's open items are limitations of a shipped module, documented rather than discovered, and
the release section has no open item: the trusted publisher path and the merge rule set on
2026-09-26 are both proven ([ADR-0012](docs/adr/0012-versioning-and-release.md)).

Controls that hold a value were the last gap to close before the first publication. The grammar was always public —
`pushEngageScope` takes hold of a control, the directional intents become adjustments, confirm
commits and back restores the entry value (`src/engage.ts:49`) — and nothing used it. The four
controls it was written for are now wired in the playground — the listbox beside them takes a
trapped scope instead, because a list is moved through rather than adjusted — and all five are
driven by `src/engage.browser.test.ts`, and the `<select>` question is settled in
[ADR-0021](docs/adr/0021-native-select-on-television.md).

Four constraints came out of writing them, and all four are worth knowing before the surface
freezes at v1. A number field cannot be a native `<input type="number">`: that is a text-entry
target, and `select` is not one of the intents allowed to cross one, so A never reaches the control.
Engage can only be released by the bus — its dispose detaches in silence — so a control the user
tabs out of while holding it has to redo the commit-or-restore bookkeeping itself. A trapped scope
does not confine the focus; `data-snav-trap` on the container does, because the engine is a `base`
scope and is asked through a trap on purpose. Since 2026-10-10 an unclaimed `select` keeps its
default inside a trap, the pad click and Enter's native activation; the rest is still swallowed
([ADR-0032](docs/adr/0032-trap-leaves-unclaimed-select.md)).

### Virtual keyboard

A television has no keyboard, and this one is built: `@standarx/nav/keyboard` with `/keyboard/qwerty`,
`/keyboard/azerty` and `/keyboard/alphabetic` as data entries, capped in
[ADR-0017](docs/adr/0017-size-budgets.md) and driven by `src/keyboard/keyboard.browser.test.ts`.

The design is [ADR-0022](docs/adr/0022-virtual-keyboard.md): the keys take real focus,
because the alternative is the virtual cursor [ADR-0005](docs/adr/0005-real-dom-focus.md) refuses; a
layout is data in its own module and the consumer passes it in, because a self-registering layout is
a side effect and a registry is how a French application ends up shipping Cyrillic; insertion is
`beforeinput`, then the mutation, then `input`, so a mask or a length limit can refuse a keystroke;
and composition is deferred, so a CJK layout needs its own record first. `back` closes the keyboard
and **keeps** what was typed — deliberately unlike engage mode, where B restores, because a slider's
value is re-set with one press and thirty seconds of typing on a remote is not re-entered at all.
The field draws no caret while the keys hold the focus; the keyboard's own preview row, at the
bottom of its box, draws one mirrored from the field's selection, and the directions move it from
that row. `data-snav-editing` is the field-side hook and the application styles it.

Writing it corrected three things the record had not foreseen, and the first amendment to ADR-0022
carries them: a controlled React field rejected a keystroke on the one path that assigns `value`
directly, because that is the property React instruments — fixed by going through the prototype's
setter; a field with no selection at all, `type="email"` among them, would have thrown on
`setRangeText`; and the caret had to be placed on open, because `focus()` leaves it at 0 and a space
then lands in front of what is already there. Driving it on a real page corrected more, and the two
later amendments carry those: a keyboard that opened on hover, a box with no paint, an open keyboard
that swallowed the page's activations, a shift key that dropped the focus to `body`, and a stale
playground rule that stretched the box over the field.

- [ ] **A clear-all and a forward-delete action.** Erasing a forty-character email is forty presses,
      and the caret sits between characters where `⌫` removes the one before it. Both are new
      `action` values a layout carries; the azerty layout line is at 97% of its cap, so the first
      layout to carry them needs an [ADR-0017](docs/adr/0017-size-budgets.md) amendment
- [ ] Feedback when an application cancels `beforeinput`: the preview row does not change and the
      user presses again. `edit()` returns `false` on that path and nothing reads it
- [ ] Up from the preview row lands on the key nearest the row's centre, not on the key the user
      came from. Remembering that key costs a hidden state; measure whether the extra presses matter
      on a real remote first
- [ ] Selection in the preview row. A range the application set is drawn as a caret at its start and
      the next key edits the range; the keyboard never creates one
- [ ] A CJK layout, and the composition ADR it needs first. The package stands aside from IME today
      (`src/input-system.ts:159-161`), and a layout that composes would have to own it
- [ ] `contenteditable`. The keyboard declines it deliberately — inserting into a range is easy and
      erasing one character backward across element boundaries is not — and the refusal is pinned by
      a test. Closing it means choosing between `selection.modify`, which is not a standard, and a
      text-node walk

### Release tooling

The wiring is in place: `release-please-config.json`, `.release-please-manifest.json` and
[.github/workflows/release.yml](.github/workflows/release.yml), three jobs — release-please, a
verify that replays every gate on the tag, then a publish that calls the npm CLI, the one
documented exception to the no-`npm` rule. It released `0.1.0` on 2026-09-22 with a signed
provenance statement, 116.6 kB packed and 99 files by its own log
([ADR-0012](docs/adr/0012-versioning-and-release.md), sixth amendment), `0.2.0` on 2026-09-23
through the trusted publisher with no secret in the run, 113.7 kB packed and 103 files (seventh
amendment), `0.3.0` on 2026-09-26 on its first attempt, the verbose log showing the token
exchange, 140.8 kB packed and 115 files (eighth amendment), and `0.3.1` on 2026-10-10 on its first attempt (tenth amendment).

Two things about its shape are worth knowing before reading it. The publish job lives in the
**same run** as release-please rather than in a tag-triggered workflow, because GitHub does not
trigger workflows on events made with the default token — the same rule that leaves the release
pull request with no checks would have left a tag-triggered publish never running at all. And the
verify job exists precisely because of that missing-checks half: the version bump and the CHANGELOG
that land on `main` were never seen by CI. The merge rule of ADR-0012's amendment of 2026-09-26, a
merge commit with an empty body, was proven the same day on the merge commit `fa46f7d` of the pull
request that carried it (second amendment of that date).

### Benchmarks still missing

- [ ] Find a benchmark runner, then write two benchmarks. `vitest` 5 exports no `bench` function, so
      neither exists. Until one does, the only performance gate is the median-of-51 guard in
      `src/spatial/geometry.test.ts:156-177`, and it measures `findBestCandidate` alone — not
      `collectNavNodes`, `getBoundingClientRect`, `querySelectorAll` or `checkVisibility`
- [ ] The second benchmark covers an end-to-end move, so that blind spot is measured rather than
      described; every figure it prints records the machine, the browser and the date
      ([ADR-0018](docs/adr/0018-testing-strategy.md))
- [ ] Decide whether the timing guard belongs in CI at all, where machine variance is not
      controlled — measure first

### Documentation and demo

- [ ] README: recorded GIF of a real navigation session
- [ ] Demo video and GIF rendered with Remotion: one composition drives the playground fixtures with
      scripted intents and exports an MP4 for the documentation and a GIF for the README. Its one
      prerequisite, the engine wired into the playground, is done

### Device verification

- [ ] One real television verified, Tizen or webOS, with a dated device report: model, firmware,
      Chromium version, what worked, what did not
- [ ] One gamepad verified on desktop with a dated report: pad model, browser, mapping observed
- [ ] Publish both reports under `docs/` so later claims can point at them

## v1

- [ ] Freeze the public API: entry points, attribute names, option names, event payloads
- [ ] Write the deprecation policy that the freeze implies
- [ ] SSR and hydration guard: no DOM access at import time, no attribute written before mount
- [ ] Full `docs/en`, with a strict file-by-file `docs/fr` mirror
- [ ] CI gate that fails when a `docs/en` page has no `docs/fr` mirror
- [ ] Legacy build decision for the 2020-2021 television runtimes, on the date
      [ADR-0013](docs/adr/0013-browser-baseline-and-fallbacks.md) proposes, **2026-12-31**: the
      es2020 output does not parse on Chromium below 80, and Tizen 5.5/6.0 are Chromium 69/76,
      webOS 5/6 are Chromium 68/79 (the table with its vendor URLs is in
      [docs/research/tv-runtime-compatibility.md](docs/research/tv-runtime-compatibility.md)). The
      rule is settled: no device report by that date means no legacy build — silence defaults to
      dropping it, not to keeping it
- [ ] Second device family verified with its own dated report
- [ ] Focus ring under `forced-colors: active`. `box-shadow` is suppressed outright in a
      forced-colours theme, so the ring disappears, and an inline style cannot carry the media query
      a stylesheet would have used ([ADR-0020](docs/adr/0020-focus-ring-defaults.md)). The fix is a
      `matchMedia` read in the plugin, or an optional stylesheet
- [ ] Shadow DOM traversal and coherence. v0 does not traverse shadow roots in `getFocusables`
      (`src/tabbable.ts:102`, where `querySelectorAll` stops at the boundary), while the shadow-aware
      `contains` in `src/dom/query.ts:24` already walks out through hosts and is deliberately unused
      — the seam the v1 path will call. The inconsistency is deliberate and documented in
      [ADR-0008](docs/adr/0008-shadow-dom.md), whose skipped acceptance fixture stays in place until
      this lands (`src/spatial/spatial.browser.test.ts:994-1016`). The direction is full coherence:
      walk from the scan root collecting `element.shadowRoot`, one `querySelectorAll` per open root
      concatenated in document order, replace `Node.contains` with the shadow-aware `contains` in
      the spatial hot path, and resolve `document.activeElement` through `shadowRoot.activeElement`
      chains
- [ ] Implement (C2): exclude `opacity: 0` candidates, passing `opacityProperty: true` to
      `checkVisibility` where the browser offers it
      ([ADR-0009](docs/adr/0009-hidden-candidates.md)). Refused for v0 and deferred here: opacity
      comes from a computed style, so it costs a `getComputedStyle` call per candidate in the hot
      navigation loop, and opacity inherited from an ancestor escapes `checkVisibility`'s
      own-element check anyway — the change would not close the gap it targets. Its fixture,
      "lands on a candidate at opacity: 0, which v0 keeps" in `src/spatial/spatial.browser.test.ts`,
      pins the v0 rule since 2026-09-26 and is the one to invert when this lands
- [ ] The remaining `@standarx/nav/debug` diagnostics of
      [ADR-0010](docs/adr/0010-dev-mode-diagnostics.md) — items 1, 2, 3 and 5, scoped out of v0
      because only item 4, `explainMove`, had anything to ship: (1) a reachability scan,
      `scanUnreachable(root)`, reporting elements that look interactive and are not focusable, with
      a confidence level per signal — `role` and `onclick` at High, a `cursor: pointer` computed
      style at Low and gated behind its own open rider, **(O1)**, on whether the scan runs it by
      default; (2) a depth warning when the container walk saturates `MAX_CONTAINER_DEPTH` without
      finding a boundary; (3) a redirection warning for every `data-snav-up/down/left/right` that
      resolves to nothing or to a non-focusable element; and (5) a short printed note on how to make
      an element navigable, shown when the scan finds nothing

## Later

- [ ] Vidaa and Vizio remote key codes, added only once a device report exists — no public
      documentation of their runtime versions was found
- [ ] Other TV platforms not in the default keymap today: Roku, Fire TV, Android TV
- [ ] Focus ring positioned with CSS anchor positioning instead of a WAAPI overlay, once the
      baseline allows it
- [ ] Revisit `MAX_CONTAINER_DEPTH`, 16 today (`src/spatial/spatial.ts:60`), if a real layout ever
      hits it — measure first
- Not planned: publishing to GitHub Packages, declined by the owner on 23-09-2026. Installing a public
  npm package from it still needs an access token, and its documentation scopes a package to the name
  of the account, so `@standarx/nav` would need a second name. Neither page says anything about
  provenance (`https://docs.github.com/en/packages/working-with-a-github-packages-registry/working-with-the-npm-registry`
  and `https://docs.github.com/en/packages/learn-github-packages/about-permissions-for-github-packages`,
  fetched 25-12-2026). Reopen only if GitHub allows anonymous npm installs or a custom scope

## Owner actions outside the repository

These are decisions nobody else can make.

- [ ] Install the Renovate GitHub App on the organisation. `renovate.json` is committed, but no
      installation reads it yet
- [ ] Reserve the brand on the third-party `standarx` GitHub organisation
      ([ADR-0001](docs/adr/0001-name-scope-and-attribute-prefix.md))

## Success metrics

- [ ] Record the first external user, with the issue or repository link
- [ ] Record the first third-party issue that is not from the owner
- [ ] Record weekly downloads with the command and date used to read them — measure first; the
      number exists since 2026-09-22 and nothing has read it yet
