# Design: Performance Formatting, Tempo & Metronome

Date: 2026-07-06
Status: Approved (design), pending implementation plan

## 1. Purpose

Extend the Campfire Songbook PWA's Performance ("VIEW") mode and song data
model with formatting control, per-song tempo metadata, a BPM-driven
auto-scroll, a count-in metronome, per-song chord hiding, and a fix for the
Performance control bar whose buttons currently render off-screen.

All work stays within the existing constraints (§2 of `spec.md`): pure
front-end PWA, vanilla JS, offline-first, IndexedDB storage, no external
assets or network calls.

## 2. Requirements (from user)

1. Formatting control in Performance: **Normal** (current behavior) or
   **Fit** (auto-shrink font + tight spacing so the whole song fits the
   screen with no scrolling when possible).
2. Set a **default font size** (in the ⋮ Settings menu).
3. **Bug fix:** Performance bottom-bar buttons are pushed off the right edge
   of the screen and are effectively invisible.
4. Show the **current font size as a number** between the A− / A＋ buttons.
5. Make the **formatting toggle** available in the Performance bar next to the
   font buttons, mirroring the Settings default.
6. **Hide chords** per song, via a checkbox in the Song Detail view (set
   before hitting Play). Persisted per song.
7. Per-song tempo metadata: **beats per measure**, **default BPM**, and
   **count-in beats** (beats before scroll starts).
8. Show and adjust **BPM** in the Performance bar instead of a raw scroll
   speed.
9. On Play, an audible **count-in** (metronome clicks) to set the tempo.

## 3. Decisions (resolved during brainstorming)

- **Compact = Fit-to-screen.** Fit applies tight spacing *and* auto-shrinks
  the font until the song fits the viewport; scroll only engages if it still
  overflows at the minimum font size.
- **BPM drives both** the metronome and the scroll speed via one number
  (`pxPerSec = (bpm/60) × pxPerBeat`).
- **Tempo fields = beats-per-measure + count-in + default BPM**, all optional
  with defaults.
- **Metronome is count-in only:** clicks during the lead-in, then silent while
  the song plays/scrolls. Clicks are **uniform** (no downbeat accent).
- **Hide chords is per-song** (checkbox in Detail view), not a global toggle.

## 4. Data Model Changes (`js/db.js`)

`makeSong()` gains four optional fields, all defaulted so existing and
imported songs keep working:

| Field               | Type    | Default | Meaning                                        |
|---------------------|---------|---------|------------------------------------------------|
| `bpm`               | number  | 100     | Default tempo; drives metronome + scroll speed |
| `beats_per_measure` | number  | 4       | Time-signature top; stored metadata, also the default value for `count_in_beats` when that is unset |
| `count_in_beats`    | number  | 4       | Number of lead-in clicks before scroll begins  |
| `hide_chords`       | boolean | false   | If true, Performance & Detail render lyrics only |

Normalization in `makeSong()` coerces numeric fields with `Number(...)` and
clamps to sane ranges (`bpm` 30–300, `beats_per_measure` 1–12,
`count_in_beats` 0–16). Because export/import route incoming records through
`makeSong()`, the new fields round-trip automatically. Seed songs get
representative values.

Records written before this change lack the fields; all read sites apply the
same defaults (`song.bpm || 100`, etc.) so old data behaves correctly without
a migration.

## 5. Global Preferences (`PREF` in `js/app.js`)

- `fontSize` (existing) — also serves as the **default font size** set in
  Settings and used when entering Performance in Normal mode.
- `formatMode`: `'normal'` | `'fit'` (default `'normal'`) — default formatting
  applied on entering Performance; the in-bar toggle updates and persists it.

`speed` is removed (replaced by per-song/session BPM). `hide_chords` is a
per-song field, NOT a global preference.

## 6. Settings Menu (`#menu-modal` → "Settings & Backup")

A new **Display** section is added above the existing Export/Import buttons:

- **Default font size:** `A−  [ 22 ]  A＋` (updates `PREF.fontSize`).
- **Default formatting:** segmented toggle `[ Normal | Fit to screen ]`
  (updates `PREF.formatMode`).

The heading changes from "Backup & data" to "Settings & Backup".

## 7. Edit / Add Form (`#view-edit`)

A compact numeric row is added near the Key / Strum fields with three small
number inputs:

- **BPM** (`#f-bpm`)
- **Beats / measure** (`#f-beats`)
- **Count-in (beats)** (`#f-countin`)

All optional; blank falls back to defaults on save. `saveSong()` reads and
passes them to `DB.makeSong()`.

## 8. Song Detail View (`#view-detail`)

Add a **"Hide chords"** checkbox just above the VIEW / PERFORM button. When
toggled it:

1. Writes `hide_chords` to the current song record via `DB.put()` (persists).
2. Re-renders the Detail preview honoring the flag (chords hidden/shown).
3. Is respected on entering Performance for that song.

## 9. Performance Bar Redesign (`#perform-controls`)

### Root cause of the bug
The bar is a single non-wrapping flex row with `overflow-x: auto` and
`.pc-strum { margin-left: auto }`. On narrow screens the right-hand groups are
pushed past the viewport edge and only reachable by horizontal scrolling —
effectively invisible.

### Fix
Rebuild as a **wrapping two-row bar** that cannot overflow horizontally:
remove `overflow-x`, remove `margin-left: auto`, add `flex-wrap: wrap`, keep
safe-area bottom padding.

```
┌───────────────────────────────────────────────┐
│ ✕   BPM− [100] BPM＋    ▶/⏸        Strum: D-DU  │  ← playback row
│ A− [22] A＋        Format: [ Normal | Fit ]     │  ← display row
└───────────────────────────────────────────────┘
```

- Font size **number** shown between `A−` / `A＋`.
- **Format** toggle mirrors the Settings default (same underlying `formatMode`).
- No chords toggle in the bar (decided per-song in Detail beforehand).
- Existing auto-hide-after-4s behavior is preserved; the `perform-hint` bottom
  offset is adjusted for the taller two-row bar.

## 10. Formatting Modes

- **Normal:** current spacing; `A−` / `A＋` change font live and persist to
  `PREF.fontSize`.
- **Fit:** a `.fit` class applies minimum line-height and reduced
  letter-spacing to `.perform-render`; then an auto-size routine binary-searches
  the font size (min 10px, max the current default) for the largest value where
  the rendered song's scrollHeight ≤ the scroll viewport's clientHeight.
  - If it fits: no scrolling required.
  - If it does not fit even at 10px: clamp to 10px and allow scroll.
  - In Fit mode, `A−` / `A＋` are disabled and the number shows the
    auto-computed size.
  - Re-fits on `resize`/orientation change and whenever the rendered content
    changes (e.g. chords hidden).

## 11. Hide Chords Rendering (`js/render.js`)

`render(lyricsRaw, semitones, tappable, hideChords)` gains a `hideChords`
option. When true, each line is emitted as a lyric-only line: chunk chord rows
are dropped and only the concatenated lyric text is rendered (reusing the
existing `lyric-only` line style). Driven by the per-song `hide_chords` field
in both the Detail preview and Performance render.

## 12. BPM-Driven Scroll (`js/app.js`)

- The bar's `BPM−` / `BPM＋` (step 2) replace the old speed control.
- Live BPM is seeded from `song.bpm` on entering Performance and held in
  `state.perform.bpm`. In-bar changes are **session-only** — they do not
  rewrite the song. The saved default is edited in the form (§7).
- Scroll speed: `pxPerSec = (bpm / 60) × pxPerBeat`, where `pxPerBeat` scales
  with the current rendered font size (`pxPerBeat = fontSizePx × K`, K tuned so
  typical BPMs give a comfortable scroll) so scroll feel stays consistent
  across font sizes. The existing rAF accumulator loop is retained; only the
  `pxPerSec` derivation changes.

## 13. Metronome (`js/metronome.js` — new module)

- Web Audio API only; a short synthesized click (oscillator burst with a fast
  gain envelope). **No audio files** — stays fully offline.
- `AudioContext` is created lazily on the Play tap (a user gesture) to satisfy
  mobile autoplay policies.
- On **Play**: schedule `count_in_beats` clicks at the current BPM. Clicks are
  **uniform** — every beat is the same pitch (no downbeat accent). After the
  count-in completes, the metronome goes silent and auto-scroll begins
  (count-in only).
- If the song fits in Fit mode (no scroll needed), Play still plays the
  count-off, then stops.
- Exposes e.g. `window.Metronome.countIn({ bpm, beats, onDone })` and a
  `stop()` to cancel scheduled clicks when playback is toggled off or
  Performance is exited.

## 14. Service Worker (`service-worker.js`)

- Add `./js/metronome.js` to the `SHELL` cache list.
- Bump `CACHE_NAME` from `campfire-songbook-v1` to `campfire-songbook-v2` so
  the updated shell (new script + changed HTML/CSS/JS) is fetched and cached.

## 15. Files Touched

| File                 | Change |
|----------------------|--------|
| `index.html`         | Edit-form tempo fields; Settings Display section; rebuilt control-bar markup; Detail "Hide chords" checkbox; new `<script src="js/metronome.js">`. |
| `styles.css`         | Wrapping two-row control bar; `.fit` tight-spacing class; font-size number & segmented-toggle styles; settings/detail additions. |
| `js/db.js`           | New fields + normalization in `makeSong`; seed values. |
| `js/render.js`       | `hideChords` option. |
| `js/app.js`          | `PREF` changes; Settings wiring; edit-form fields; Detail checkbox; Fit auto-size; BPM scroll; metronome hookup; control-bar wiring. |
| `js/metronome.js`    | **New** — Web Audio click + count-in scheduler. |
| `service-worker.js`  | Cache `js/metronome.js`; bump `CACHE_NAME` to v2. |

## 16. Out of Scope / Non-Goals

- No per-song formatMode (formatting default is global; per-song only for
  chord hiding and tempo metadata).
- No on-beat metronome during the whole song (count-in only, per decision).
- No syncing scroll to actual lyric/beat positions (BPM→scroll is a tunable
  proportional approximation, consistent with the "memory aid" framing).
- No audio sample files; click is synthesized.
- No writing session BPM changes back to the stored song.

## 17. Testing / Verification Notes

- Manual verification in a browser (this is a UI-heavy PWA with no test
  harness): control bar fully visible and wraps on a narrow viewport;
  Fit mode shrinks a long song to fit; BPM changes speed up both count-in and
  scroll; count-in plays then goes silent; Hide-chords checkbox persists across
  reload and hides chords in both Detail preview and Performance; Settings
  default font size / formatting apply on next Performance entry;
  export/import round-trips the new fields; service worker serves the new
  shell offline after `CACHE_NAME` bump.
