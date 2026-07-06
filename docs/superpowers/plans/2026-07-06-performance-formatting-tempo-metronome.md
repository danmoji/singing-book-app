# Performance Formatting, Tempo & Metronome Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add per-song tempo metadata, a BPM-driven auto-scroll with a count-in metronome, Normal/Fit formatting, a default font-size setting, per-song chord hiding, and fix the off-screen Performance control bar.

**Architecture:** Extend the existing vanilla-JS PWA (globals `window.DB`, `window.Chords`, `window.Render`, plus app.js). Add one new global module `window.Metronome` (Web Audio). All state persists in IndexedDB (per-song fields) or `localStorage` (global display prefs). No frameworks, no network, no audio files.

**Tech Stack:** HTML + CSS + vanilla JS, IndexedDB, Web Audio API, Service Worker (offline shell cache).

## Global Constraints

- Pure front-end PWA: HTML + CSS + vanilla JS, **no build step, no frameworks, no new dependencies**.
- Must work **fully offline** — no network calls, no external assets (metronome click is synthesized, not a file).
- Song data persists in **IndexedDB**; global display prefs in `localStorage`.
- Chromatic/transpose conventions unchanged (spec §7 — sharps).
- Chord markup is inline `[Chord]` bracket notation (spec §4).
- Large tap targets, dark/high-contrast, usable one-handed at night.
- New per-song fields must be **backward compatible** — old records without them read with defaults; no destructive migration.
- Service worker `CACHE_NAME` MUST be bumped whenever shell files change.

## How to run & verify (read before starting)

A service worker requires `http(s)`, not `file://`. Serve the folder locally:

```bash
# from the project root (C:\Users\Matej.Beber\Projects\singing-book-app)
python -m http.server 8080
# then open http://localhost:8080 in a desktop browser
```

- To re-seed from scratch during testing: DevTools → Application → IndexedDB → delete `campfire-songbook`, then reload.
- To pick up service-worker changes: DevTools → Application → Service Workers → "Update on reload" (or Unregister + reload).
- "DevTools console check" steps mean: open the browser console on the running app and run the given expression; the app's globals (`DB`, `Chords`, `Render`, `Metronome`) are available there.

---

## Task 0: (Optional) Initialize git for frequent commits

**Files:** none (repo setup)

- [ ] **Step 1: Init and make a baseline commit**

```bash
git init
printf "node_modules/\n.DS_Store\n" > .gitignore
git add -A
git commit -m "chore: baseline before performance/tempo feature"
```

Expected: repo created, one commit. If you skip this task, ignore the "Commit" step at the end of each task below.

---

## Task 1: Data model — per-song tempo & hide-chords fields

**Files:**
- Modify: `js/db.js` (`makeSong`, `SEED`)

**Interfaces:**
- Produces: `DB.makeSong(data)` returns a song object that now always includes `bpm` (number 30–300), `beats_per_measure` (number 1–12), `count_in_beats` (number 0–16), `hide_chords` (boolean). Later tasks read `song.bpm`, `song.beats_per_measure`, `song.count_in_beats`, `song.hide_chords`.

- [ ] **Step 1: Add a numeric clamp helper and new fields in `makeSong`**

In `js/db.js`, replace the `makeSong` function (currently lines ~96-110) with:

```javascript
  // Coerce to a number within [min,max]; fall back to def when blank/invalid.
  function clampNum(v, min, max, def) {
    const n = Number(v);
    if (!isFinite(n)) return def;
    return Math.max(min, Math.min(max, Math.round(n)));
  }

  // Build a well-formed song record from partial input.
  function makeSong(data) {
    const t = nowISO();
    const beats = clampNum(data.beats_per_measure, 1, 12, 4);
    return {
      id: data.id || uuid(),
      title: (data.title || '').trim(),
      artist: (data.artist || '').trim(),
      default_key: data.default_key || 'C',
      chords_used: Array.isArray(data.chords_used) ? data.chords_used : [],
      lyrics_raw: data.lyrics_raw || '',
      rhythm_pattern: (data.rhythm_pattern || '').trim(),
      bpm: clampNum(data.bpm, 30, 300, 100),
      beats_per_measure: beats,
      // Count-in defaults to one measure when unset/blank.
      count_in_beats: clampNum(
        (data.count_in_beats === undefined || data.count_in_beats === null || data.count_in_beats === '')
          ? beats : data.count_in_beats,
        0, 16, beats),
      hide_chords: !!data.hide_chords,
      tags: Array.isArray(data.tags) ? data.tags : [],
      created_at: data.created_at || t,
      updated_at: t
    };
  }
```

- [ ] **Step 2: Give seed songs representative tempo values**

In `js/db.js`, in the `SEED` array, add tempo fields to each entry. For "House of the Rising Sun" add `default_key: 'Am'` already present — add alongside it:

```javascript
    // House of the Rising Sun
      bpm: 76, beats_per_measure: 3, count_in_beats: 3,
    // Knockin' on Heaven's Door
      bpm: 72, beats_per_measure: 4, count_in_beats: 4,
    // Malé hodiny
      bpm: 120, beats_per_measure: 4, count_in_beats: 4,
```

Concretely, edit each SEED object to include its `bpm`, `beats_per_measure`, `count_in_beats` keys (place them after `rhythm_pattern`). Example for the first entry:

```javascript
    {
      title: 'House of the Rising Sun',
      artist: 'Traditional',
      default_key: 'Am',
      rhythm_pattern: 'D-DU-UDU (6/8 feel)',
      bpm: 76, beats_per_measure: 3, count_in_beats: 3,
      tags: ['classic', 'singalong'],
      lyrics_raw: /* unchanged */
    },
```

- [ ] **Step 3: DevTools console check (defaults + clamping)**

Reload the app, then in the console run:

```javascript
DB.makeSong({ title: 'x' })            // -> bpm:100, beats_per_measure:4, count_in_beats:4, hide_chords:false
DB.makeSong({ title: 'x', bpm: 9999 }) // -> bpm:300 (clamped)
DB.makeSong({ title: 'x', beats_per_measure: 3 }) // -> count_in_beats:3 (defaults to beats)
DB.makeSong({ title: 'x', hide_chords: 'yes' })   // -> hide_chords:true
```

Expected: values match the comments. Delete the IndexedDB and reload to confirm seeds load with their bpm values (Application → IndexedDB → `campfire-songbook` → `songs`).

- [ ] **Step 4: Commit**

```bash
git add js/db.js
git commit -m "feat(db): add bpm, beats_per_measure, count_in_beats, hide_chords fields"
```

---

## Task 2: Render — hide-chords option

**Files:**
- Modify: `js/render.js` (`render` signature + line emission)

**Interfaces:**
- Consumes: existing `parseLine`, `esc`, `window.Chords.transposeChord`.
- Produces: `Render.render(lyricsRaw, semitones, tappable, hideChords)` — when `hideChords` is truthy, every line renders lyric-only (no chord row).

- [ ] **Step 1: Add the `hideChords` parameter and lyric-only path**

In `js/render.js`, change the `render` signature and add an early lyric-only branch. Replace the function body's loop header:

```javascript
  function render(lyricsRaw, semitones, tappable, hideChords) {
    semitones = semitones || 0;
    const lines = (lyricsRaw || '').split('\n');
    let html = '';

    for (const line of lines) {
      if (line.trim() === '') { html += '<div class="ln blank"></div>'; continue; }

      const chunks = parseLine(line);

      // Hide-chords mode: emit only the joined lyric text, no chord row.
      if (hideChords) {
        const text = chunks.map(c => c.text).join('');
        html += '<div class="ln lyric-only">' + esc(text) + '</div>';
        continue;
      }

      const hasChords = chunks.some(c => c.chord);
      // ... rest unchanged ...
```

Leave the remainder of the loop (the `hasChords` handling and chordline building) exactly as-is.

- [ ] **Step 2: DevTools console check**

```javascript
Render.render('[Am]Hello [C]world', 0, false, true)
// -> a single <div class="ln lyric-only">Hello world</div>, NO .chord spans
Render.render('[Am]Hello [C]world', 0, false, false)
// -> chordline with chords (unchanged behavior)
```

Expected: with `hideChords=true` the output contains no `class="chord"`; with `false` it does.

- [ ] **Step 3: Commit**

```bash
git add js/render.js
git commit -m "feat(render): add hideChords option for lyric-only rendering"
```

---

## Task 3: Metronome module (Web Audio count-in)

**Files:**
- Create: `js/metronome.js`
- Modify: `index.html` (add `<script>` before `js/app.js`)

**Interfaces:**
- Produces global `window.Metronome` with:
  - `Metronome.countIn({ bpm, beats, onDone })` — plays `beats` uniform synthesized clicks at `bpm`, then calls `onDone()` after the last beat's interval. Creates/resumes the AudioContext lazily (call from a user-gesture handler). Returns immediately.
  - `Metronome.stop()` — cancels any pending count-in timers and its scheduled `onDone` (used when playback is toggled off / Performance exited).

- [ ] **Step 1: Create `js/metronome.js`**

```javascript
/* =============================================================================
 * metronome.js — Web Audio count-in clicks (no audio files; fully offline).
 * Exposes: window.Metronome
 * ============================================================================= */
(function () {
  'use strict';

  let ctx = null;
  const timers = [];   // pending setTimeout ids (clicks + onDone)

  function ensureCtx() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // One short click: a quick sine burst with a fast decay envelope.
  function click() {
    if (!ctx) return;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = 1000;            // uniform pitch (no accent)
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.6, t + 0.001);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.06);
  }

  function stop() {
    while (timers.length) clearTimeout(timers.pop());
  }

  /**
   * Play `beats` uniform clicks at `bpm`, then call onDone() one beat after
   * the final click (so scroll begins on the downbeat after the count-in).
   */
  function countIn(opts) {
    opts = opts || {};
    const bpm = Math.max(30, Math.min(300, Number(opts.bpm) || 100));
    const beats = Math.max(0, Math.min(16, Math.round(Number(opts.beats) || 0)));
    const onDone = typeof opts.onDone === 'function' ? opts.onDone : function () {};
    const interval = 60000 / bpm; // ms per beat

    stop();
    if (!ensureCtx() || beats === 0) { onDone(); return; }

    for (let i = 0; i < beats; i++) {
      timers.push(setTimeout(click, i * interval));
    }
    // Fire onDone one interval after the last click.
    timers.push(setTimeout(onDone, beats * interval));
  }

  window.Metronome = { countIn, stop };
})();
```

- [ ] **Step 2: Load the script in `index.html`**

Add before the `js/app.js` script tag (currently line ~201):

```html
  <script src="js/render.js"></script>
  <script src="js/metronome.js"></script>
  <script src="js/app.js"></script>
```

- [ ] **Step 3: DevTools console check**

With the app open (click the page first so the gesture unlocks audio), run:

```javascript
Metronome.countIn({ bpm: 120, beats: 4, onDone: () => console.log('GO') })
```

Expected: 4 evenly-spaced clicks (0.5s apart at 120 BPM), then "GO" logged ~0.5s after the 4th click. `Metronome.stop()` mid-count silences remaining clicks.

- [ ] **Step 4: Commit**

```bash
git add js/metronome.js index.html
git commit -m "feat: add Web Audio count-in metronome module"
```

---

## Task 4: Edit form — BPM / beats / count-in fields

**Files:**
- Modify: `index.html` (edit form, after the existing key/strum `.field-row`)
- Modify: `js/app.js` (`openEditor`, `saveSong`)

**Interfaces:**
- Consumes: `DB.makeSong` (Task 1), reads inputs `#f-bpm`, `#f-beats`, `#f-countin`.
- Produces: saved songs carry user-entered tempo fields.

- [ ] **Step 1: Add the inputs in `index.html`**

After the existing `<div class="field-row">…Default key / Strum pattern…</div>` block (ends ~line 116), insert:

```html
      <div class="field-row">
        <label class="field">
          <span class="field-label">BPM</span>
          <input id="f-bpm" class="field-input" type="number" inputmode="numeric" min="30" max="300" placeholder="100" />
        </label>
        <label class="field">
          <span class="field-label">Beats / measure</span>
          <input id="f-beats" class="field-input" type="number" inputmode="numeric" min="1" max="12" placeholder="4" />
        </label>
        <label class="field">
          <span class="field-label">Count-in beats</span>
          <input id="f-countin" class="field-input" type="number" inputmode="numeric" min="0" max="16" placeholder="4" />
        </label>
      </div>
```

- [ ] **Step 2: Populate fields in `openEditor`**

In `js/app.js` `openEditor`, after the `$('#f-rhythm').value = …` line add:

```javascript
    $('#f-bpm').value = song && song.bpm != null ? song.bpm : '';
    $('#f-beats').value = song && song.beats_per_measure != null ? song.beats_per_measure : '';
    $('#f-countin').value = song && song.count_in_beats != null ? song.count_in_beats : '';
```

- [ ] **Step 3: Read fields in `saveSong`**

In `js/app.js` `saveSong`, add the three values into the `DB.makeSong({…})` call:

```javascript
      rhythm_pattern: $('#f-rhythm').value.trim(),
      bpm: $('#f-bpm').value,
      beats_per_measure: $('#f-beats').value,
      count_in_beats: $('#f-countin').value,
      lyrics_raw: $('#f-lyrics').value,
```

(`makeSong` clamps/defaults blank values, so raw strings are fine.)

- [ ] **Step 4: Manual verification**

Serve the app. Edit a seed song → set BPM 90, Beats 3, Count-in 2 → Save → Edit again. Expected: the three fields show 90 / 3 / 2. Leave them blank on a new song → Save → reopen: they show the defaults (100 / 4 / 4). Confirm the record in Application → IndexedDB.

- [ ] **Step 5: Commit**

```bash
git add index.html js/app.js
git commit -m "feat(editor): add BPM, beats-per-measure, count-in inputs"
```

---

## Task 5: Song Detail — per-song "Hide chords" checkbox

**Files:**
- Modify: `index.html` (detail body, above `#btn-perform`)
- Modify: `js/app.js` (`renderDetail`, wiring)

**Interfaces:**
- Consumes: `state.current`, `DB.put`, `DB.get`, `Render.render(..., hideChords)` (Task 2).
- Produces: toggling persists `state.current.hide_chords`; `renderDetail` and Performance honor it.

- [ ] **Step 1: Add the checkbox markup**

In `index.html`, immediately before `<button id="btn-perform" …>` (line ~81) insert:

```html
      <label class="toggle-row">
        <input id="detail-hidechords" type="checkbox" />
        <span>Hide chords (I've learned this song)</span>
      </label>
```

- [ ] **Step 2: Reflect + persist in `js/app.js`**

In `renderDetail`, set the checkbox and render the preview with the flag. Change the preview render line and add checkbox sync:

```javascript
    $('#detail-hidechords').checked = !!s.hide_chords;

    // Preview render (tappable chords; honor hide_chords).
    const pv = $('#detail-preview');
    pv.innerHTML = window.Render.render(s.lyrics_raw, delta, true, s.hide_chords);
    pv.querySelectorAll('.chord.tap').forEach(btn => {
      btn.addEventListener('click', () => openChordModal(btn.dataset.chord));
    });
```

- [ ] **Step 3: Wire the checkbox (persist to the song)**

In `wire()`, in the Detail section add:

```javascript
    $('#detail-hidechords').addEventListener('change', async (e) => {
      if (!state.current) return;
      state.current.hide_chords = e.target.checked;
      const fresh = await DB.get(state.current.id);
      if (fresh) { fresh.hide_chords = e.target.checked; fresh.updated_at = DB.nowISO(); await DB.put(fresh); }
      state.songs = await DB.getAll();
      renderDetail();
    });
```

- [ ] **Step 4: Style the toggle row (in `styles.css`)**

```css
.toggle-row {
  display: flex; align-items: center; gap: 10px;
  min-height: var(--tap); margin: 6px 0 4px;
  color: var(--text); font-size: 16px;
}
.toggle-row input { width: 24px; height: 24px; accent-color: var(--accent); }
```

- [ ] **Step 5: Manual verification**

Open a song → tick "Hide chords". Expected: preview immediately drops chords (lyrics only). Reload the app, reopen the song: checkbox still ticked, preview still lyric-only. Untick → chords return.

- [ ] **Step 6: Commit**

```bash
git add index.html js/app.js styles.css
git commit -m "feat(detail): per-song hide-chords checkbox, persisted"
```

---

## Task 6: Settings menu — default font size & default formatting

**Files:**
- Modify: `index.html` (`#menu-modal`)
- Modify: `js/app.js` (`PREF`, settings wiring, remove `speed`)

**Interfaces:**
- Produces: `PREF.fontSize` (int), `PREF.formatMode` (`'normal'|'fit'`). Later tasks read both on entering Performance.

- [ ] **Step 1: Replace `PREF` in `js/app.js`**

```javascript
  const PREF = {
    get fontSize() { return parseInt(localStorage.getItem('pref.fontSize') || '22', 10); },
    set fontSize(v) { localStorage.setItem('pref.fontSize', String(v)); },
    get formatMode() { return localStorage.getItem('pref.formatMode') === 'fit' ? 'fit' : 'normal'; },
    set formatMode(v) { localStorage.setItem('pref.formatMode', v === 'fit' ? 'fit' : 'normal'); }
  };
```

(Removes the old `speed` accessor.)

- [ ] **Step 2: Add the Display section in `#menu-modal`**

In `index.html`, change the modal heading and add the section above `#btn-export`:

```html
      <h3 class="chord-modal-name">Settings &amp; Backup</h3>

      <div class="settings-section">
        <span class="section-label">Display</span>
        <div class="settings-row">
          <span class="settings-label">Default font size</span>
          <div class="inline-stepper">
            <button id="set-font-down" class="step-btn small" aria-label="Smaller">A−</button>
            <span id="set-font-val" class="stepper-val">22</span>
            <button id="set-font-up" class="step-btn small" aria-label="Larger">A＋</button>
          </div>
        </div>
        <div class="settings-row">
          <span class="settings-label">Default formatting</span>
          <div class="seg-toggle" id="set-format">
            <button type="button" data-mode="normal" class="seg-btn">Normal</button>
            <button type="button" data-mode="fit" class="seg-btn">Fit to screen</button>
          </div>
        </div>
      </div>
```

- [ ] **Step 3: Add settings styles (`styles.css`)**

```css
.settings-section { margin-bottom: 18px; }
.settings-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin: 10px 0; }
.settings-label { color: var(--text); font-size: 15px; }
.inline-stepper { display: flex; align-items: center; gap: 10px; }
.step-btn.small { width: 40px; height: 40px; font-size: 18px; }
.stepper-val { min-width: 34px; text-align: center; font-weight: 800; color: var(--accent-2); font-size: 17px; }
.seg-toggle { display: inline-flex; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; }
.seg-btn { min-height: 40px; padding: 0 12px; background: var(--bg-3); border: none; color: var(--text-dim); font-size: 14px; font-weight: 700; }
.seg-btn.active { background: var(--accent); color: #1a1205; }
```

- [ ] **Step 4: Wire settings in `js/app.js`**

Add a helper and wire in `wire()` (Backup section). Also refresh the controls when the menu opens:

```javascript
  function syncSettingsUI() {
    $('#set-font-val').textContent = PREF.fontSize;
    $$('#set-format .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === PREF.formatMode));
  }
```

In `wire()`:

```javascript
    $('#set-font-up').addEventListener('click', () => { PREF.fontSize = Math.min(48, PREF.fontSize + 2); syncSettingsUI(); });
    $('#set-font-down').addEventListener('click', () => { PREF.fontSize = Math.max(12, PREF.fontSize - 2); syncSettingsUI(); });
    $$('#set-format .seg-btn').forEach(b =>
      b.addEventListener('click', () => { PREF.formatMode = b.dataset.mode; syncSettingsUI(); }));
```

And update the existing menu-open handler to call `syncSettingsUI()`:

```javascript
    $('#btn-menu').addEventListener('click', () => { $('#menu-status').textContent=''; syncSettingsUI(); openModal('#menu-modal'); });
```

- [ ] **Step 5: Manual verification**

Open ⋮ menu. Expected: heading "Settings & Backup", font value shows current (22), format toggle highlights Normal. Tap A＋ twice → 26; reload, reopen → still 26. Tap "Fit to screen" → it highlights; reload → still Fit.

- [ ] **Step 6: Commit**

```bash
git add index.html styles.css js/app.js
git commit -m "feat(settings): default font size and formatting mode"
```

---

## Task 7: Performance control bar — redesign (fix off-screen buttons)

**Files:**
- Modify: `index.html` (`#perform-controls` markup)
- Modify: `styles.css` (`.perform-controls` and children)
- Modify: `js/app.js` (control references, no behavior yet beyond font/format display)

**Interfaces:**
- Produces DOM ids used by Tasks 8–9: `#bpm-down`, `#bpm-up`, `#bpm-val`, `#play-toggle`, `#font-down`, `#font-up`, `#font-val`, `#fmt-toggle`, `#perform-rhythm`, `#perform-exit`.

- [ ] **Step 1: Replace the `#perform-controls` markup in `index.html`**

Replace the entire current `<div id="perform-controls">…</div>` block (lines ~150-167) with a two-row wrapping bar:

```html
    <div id="perform-controls" class="perform-controls">
      <div class="pc-row">
        <button id="perform-exit" class="pc-btn" aria-label="Exit performance">✕</button>
        <div class="pc-group">
          <span class="pc-caption">BPM</span>
          <button id="bpm-down" class="pc-btn" aria-label="Slower">−</button>
          <span id="bpm-val" class="pc-val">100</span>
          <button id="bpm-up" class="pc-btn" aria-label="Faster">＋</button>
        </div>
        <button id="play-toggle" class="pc-btn play" aria-label="Play/pause">▶</button>
        <div class="pc-group pc-strum">
          <span class="pc-caption">Strum</span>
          <span id="perform-rhythm" class="pc-rhythm">—</span>
        </div>
      </div>
      <div class="pc-row">
        <div class="pc-group">
          <span class="pc-caption">Font</span>
          <button id="font-down" class="pc-btn" aria-label="Smaller font">A−</button>
          <span id="font-val" class="pc-val">22</span>
          <button id="font-up" class="pc-btn" aria-label="Larger font">A＋</button>
        </div>
        <div class="pc-group">
          <span class="pc-caption">Format</span>
          <div class="seg-toggle" id="fmt-toggle">
            <button type="button" data-mode="normal" class="seg-btn">Normal</button>
            <button type="button" data-mode="fit" class="seg-btn">Fit</button>
          </div>
        </div>
      </div>
    </div>
```

- [ ] **Step 2: Replace the control-bar CSS (`styles.css`)**

Replace the `.perform-controls`, `.pc-group`, `.pc-strum` rules (and add `.pc-row`, `.pc-val`) so the bar wraps and never overflows horizontally:

```css
.perform-controls {
  position: fixed; left: 0; right: 0; bottom: 0; z-index: 40;
  display: flex; flex-direction: column; gap: 8px;
  padding: 10px 12px calc(10px + var(--safe-bottom));
  background: rgba(10,10,12,.94);
  border-top: 1px solid var(--line);
  transition: transform .25s ease, opacity .25s ease;
}
.perform-controls.hidden { transform: translateY(120%); opacity: 0; pointer-events: none; }
.pc-row { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.pc-group { display: flex; align-items: center; gap: 6px; }
.pc-caption { color: var(--muted); font-size: 11px; text-transform: uppercase; }
.pc-val { min-width: 34px; text-align: center; font-weight: 800; color: var(--accent-2); font-size: 16px; }
.pc-strum { margin-left: auto; }
.pc-rhythm { font-family: ui-monospace, monospace; font-weight: 700; color: var(--accent-2); font-size: 15px; white-space: nowrap; }
```

(Keep the existing `.pc-btn`, `.pc-btn.play`, `.pc-btn.play.on` rules. `.pc-strum { margin-left:auto }` is now safe because rows wrap.)

- [ ] **Step 3: Adjust the hint offset (`styles.css`)**

The bar is taller (two rows). Bump the hint clearance:

```css
.perform-hint { bottom: calc(140px + var(--safe-bottom)); }
```

(Edit the existing `.perform-hint` rule's `bottom` value.)

- [ ] **Step 4: Manual verification (the bug fix)**

Open a song → VIEW/PERFORM. In DevTools device toolbar, set a narrow phone width (e.g. 360px). Expected: **every** control is visible — exit, BPM −/value/＋, play, strum, and the whole Font + Format row wraps below. No horizontal scrolling, nothing clipped at the right edge. Rotate/resize wider: controls reflow onto fewer rows.

- [ ] **Step 5: Commit**

```bash
git add index.html styles.css
git commit -m "fix(perform): wrapping two-row control bar; no more off-screen buttons"
```

---

## Task 8: Formatting modes — Normal / Fit auto-size

**Files:**
- Modify: `styles.css` (`.perform-render.fit`)
- Modify: `js/app.js` (`enterPerform`, new `applyFormat`, `autoFit`, font button handlers, resize listener)

**Interfaces:**
- Consumes: `PREF.fontSize`, `PREF.formatMode`, `#font-val`, `#fmt-toggle`, `#perform-render`, `#perform-scroll`.
- Produces: `state.perform.fontPx` (the active rendered font size, read by Task 9's scroll math); `applyFormat(mode)`; `autoFit()`.

- [ ] **Step 1: Add the Fit CSS class (`styles.css`)**

```css
.perform-render.fit { line-height: 1.02; letter-spacing: -0.02em; }
.perform-render.fit .ln.chordline { padding: 1px 0; }
.perform-render.fit .chrow { height: 1.15em; }
.perform-render.fit .ln.blank { height: .5em; }
```

- [ ] **Step 2: Add format + fit logic in `js/app.js`**

Add these functions near `applyFontSize`, and track `fontPx` in `state.perform`:

```javascript
  // Set the rendered font size in px (used by both modes). Also updates the bar number.
  function setRenderFont(px) {
    px = Math.max(10, Math.min(48, Math.round(px)));
    state.perform.fontPx = px;
    $('#perform-render').style.fontSize = px + 'px';
    $('#font-val').textContent = px;
  }

  // Normal: use the saved pref size and enable font buttons.
  // Fit: add tight class, disable font buttons, and shrink to fit the viewport.
  function applyFormat(mode) {
    state.perform.mode = mode;
    $$('#fmt-toggle .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === mode));
    const render = $('#perform-render');
    const fitting = mode === 'fit';
    render.classList.toggle('fit', fitting);
    $('#font-up').disabled = fitting;
    $('#font-down').disabled = fitting;
    if (fitting) autoFit();
    else setRenderFont(PREF.fontSize);
  }

  // Largest font in [10, PREF.fontSize] whose rendered height fits the scroll viewport.
  function autoFit() {
    const scroll = $('#perform-scroll');
    const render = $('#perform-render');
    const maxPx = Math.max(10, PREF.fontSize);
    const avail = scroll.clientHeight
      - (parseFloat(getComputedStyle(scroll).paddingTop) + parseFloat(getComputedStyle(scroll).paddingBottom))
      - $('#perform-title').offsetHeight - 24;
    let lo = 10, hi = maxPx, best = 10;
    while (lo <= hi) {
      const mid = Math.floor((lo + hi) / 2);
      render.style.fontSize = mid + 'px';
      if (render.scrollHeight <= avail) { best = mid; lo = mid + 1; }
      else { hi = mid - 1; }
    }
    setRenderFont(best);
  }
```

- [ ] **Step 3: Use format mode in `enterPerform`**

Replace the `applyFontSize(PREF.fontSize)` call in `enterPerform` with mode application, and render honoring `hide_chords`:

```javascript
    const box = $('#perform-render');
    box.innerHTML = window.Render.render(s.lyrics_raw, delta, false, s.hide_chords);
    applyFormat(PREF.formatMode);
```

(Remove the now-unused `applyFontSize` function, or leave it unused — prefer removing to keep things tidy.)

- [ ] **Step 4: Rewire font + format buttons in `wire()`**

Replace the old `#font-up`/`#font-down` handlers and add format-toggle + resize handlers:

```javascript
    $('#font-up').addEventListener('click', (e) => { e.stopPropagation(); PREF.fontSize = Math.min(48, PREF.fontSize + 2); setRenderFont(PREF.fontSize); scheduleHideControls(); });
    $('#font-down').addEventListener('click', (e) => { e.stopPropagation(); PREF.fontSize = Math.max(12, PREF.fontSize - 2); setRenderFont(PREF.fontSize); scheduleHideControls(); });
    $$('#fmt-toggle .seg-btn').forEach(b =>
      b.addEventListener('click', (e) => { e.stopPropagation(); PREF.formatMode = b.dataset.mode; applyFormat(b.dataset.mode); scheduleHideControls(); }));
    window.addEventListener('resize', () => {
      if ($('#view-perform').classList.contains('active') && state.perform.mode === 'fit') autoFit();
    });
```

- [ ] **Step 5: Manual verification**

Open a long song → VIEW. In Normal, A＋/A− change size and the number updates. Tap **Fit**: font shrinks so the whole song is visible without scrolling (or as much as fits at 10px), font buttons disabled, number shows the computed size. Rotate the device (device toolbar) → it re-fits. Switch back to Normal → returns to your saved size. Set default formatting = Fit in Settings, enter a fresh song → opens in Fit.

- [ ] **Step 6: Commit**

```bash
git add styles.css js/app.js
git commit -m "feat(perform): Normal/Fit formatting with auto-shrink-to-fit"
```

---

## Task 9: BPM-driven scroll + count-in metronome on play

**Files:**
- Modify: `js/app.js` (`state.perform`, `enterPerform`, `startScroll`, `stopScroll`, `toggleScroll`, new `changeBpm`, wiring; remove `changeSpeed`)

**Interfaces:**
- Consumes: `state.perform.fontPx` (Task 8), `Metronome.countIn/stop` (Task 3), `state.current.bpm/beats_per_measure/count_in_beats`.
- Produces: BPM-controlled scroll; count-in before scroll; `#bpm-val` display.

- [ ] **Step 1: Update `state.perform` defaults**

In the `state.perform` object, remove `speed` and add:

```javascript
    perform: {
      playing: false,
      bpm: 100,
      mode: 'normal',
      fontPx: 22,
      raf: null,
      lastTs: 0,
      wakeLock: null,
      hideTimer: null,
      acc: 0
    }
```

- [ ] **Step 2: Seed BPM in `enterPerform`**

After `applyFormat(...)`, add:

```javascript
    state.perform.bpm = (state.current.bpm) || 100;
    $('#bpm-val').textContent = state.perform.bpm;
```

(Remove the old `state.perform.speed = PREF.speed;` line.)

- [ ] **Step 3: Count-in then scroll in `startScroll`**

Replace `startScroll`/`stopScroll`/`toggleScroll` so Play triggers a count-in first, and the rAF loop derives px/sec from BPM and font size:

```javascript
  function toggleScroll() {
    if (state.perform.playing || state.perform.counting) stopScroll();
    else startScroll();
  }

  function startScroll() {
    const sc = $('#perform-scroll');
    if (sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 2) sc.scrollTop = 0;
    $('#play-toggle').textContent = '⏸';
    $('#play-toggle').classList.add('on');

    const s = state.current;
    const beats = (s.count_in_beats != null) ? s.count_in_beats : (s.beats_per_measure || 4);
    state.perform.counting = true;
    window.Metronome.countIn({
      bpm: state.perform.bpm,
      beats: beats,
      onDone: () => {
        state.perform.counting = false;
        beginScrollLoop();
      }
    });
  }

  function beginScrollLoop() {
    const sc = $('#perform-scroll');
    // Nothing to scroll (e.g. Fit mode fits everything): stay put.
    if (sc.scrollHeight - sc.clientHeight <= 1) { stopScroll(); return; }
    state.perform.playing = true;
    state.perform.lastTs = 0;
    state.perform.acc = 0;
    const step = (ts) => {
      if (!state.perform.playing) return;
      if (!state.perform.lastTs) state.perform.lastTs = ts;
      const dt = ts - state.perform.lastTs;
      state.perform.lastTs = ts;
      // px/sec derived from BPM, scaled by rendered font size for consistent feel.
      const pxPerBeat = state.perform.fontPx * 0.9;
      const pxPerSec = (state.perform.bpm / 60) * pxPerBeat;
      state.perform.acc += (pxPerSec * dt) / 1000;
      if (state.perform.acc >= 1) {
        const whole = Math.floor(state.perform.acc);
        sc.scrollTop += whole;
        state.perform.acc -= whole;
      }
      if (sc.scrollTop >= sc.scrollHeight - sc.clientHeight - 1) { stopScroll(); return; }
      state.perform.raf = requestAnimationFrame(step);
    };
    state.perform.raf = requestAnimationFrame(step);
  }

  function stopScroll() {
    state.perform.playing = false;
    state.perform.counting = false;
    window.Metronome.stop();
    if (state.perform.raf) cancelAnimationFrame(state.perform.raf);
    state.perform.raf = null;
    $('#play-toggle').textContent = '▶';
    $('#play-toggle').classList.remove('on');
  }
```

- [ ] **Step 4: Add `changeBpm`; remove `changeSpeed`**

```javascript
  function changeBpm(dir) {
    state.perform.bpm = Math.max(30, Math.min(300, state.perform.bpm + dir * 2));
    $('#bpm-val').textContent = state.perform.bpm;
  }
```

- [ ] **Step 5: Rewire in `wire()` (replace speed handlers)**

```javascript
    $('#play-toggle').addEventListener('click', (e) => { e.stopPropagation(); toggleScroll(); scheduleHideControls(); });
    $('#bpm-up').addEventListener('click', (e) => { e.stopPropagation(); changeBpm(1); scheduleHideControls(); });
    $('#bpm-down').addEventListener('click', (e) => { e.stopPropagation(); changeBpm(-1); scheduleHideControls(); });
```

Also ensure `exitPerform` calls `stopScroll()` (it already does) so `Metronome.stop()` runs on exit.

- [ ] **Step 6: Manual verification**

Open a song → VIEW. Tap ▶. Expected: you hear `count_in_beats` uniform clicks at the song's BPM, then scrolling begins (no more clicks). Tap ⏸ (or the song area) during the count-in → clicks stop and no scroll starts. Tap BPM ＋/− → value changes; press ▶ again → clicks and scroll are faster/slower together. In Fit mode where the song fully fits, ▶ plays the count-off then stops with nothing to scroll. Exit → clicks/scroll fully stopped.

- [ ] **Step 7: Commit**

```bash
git add js/app.js
git commit -m "feat(perform): BPM-driven scroll with count-in metronome"
```

---

## Task 10: Service worker — cache metronome.js, bump version

**Files:**
- Modify: `service-worker.js`

- [ ] **Step 1: Add the new file and bump the cache name**

```javascript
const CACHE_NAME = 'campfire-songbook-v2';

const SHELL = [
  './',
  './index.html',
  './styles.css',
  './manifest.json',
  './js/chords.js',
  './js/db.js',
  './js/render.js',
  './js/metronome.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-512-maskable.png',
  './icons/apple-touch-icon.png'
];
```

- [ ] **Step 2: Manual verification (offline)**

Reload twice (first reload installs the new SW; DevTools → Application → Service Workers, confirm `v2` activated and old cache deleted). Then DevTools → Network → check "Offline" and reload. Expected: the app loads fully, including `metronome.js`, and the count-in still clicks (Web Audio needs no network).

- [ ] **Step 3: Commit**

```bash
git add service-worker.js
git commit -m "chore(sw): cache metronome.js, bump cache to v2"
```

---

## Self-Review (completed by plan author)

**Spec coverage:**
- Formatting Normal/Fit → Task 8. ✓
- Default font size setting → Task 6. ✓
- Off-screen control-bar bug → Task 7. ✓
- Font-size number in bar → Tasks 7 (markup) + 8 (`#font-val` updates). ✓
- Format toggle in bar mirroring Settings → Tasks 6 + 7 + 8. ✓
- Per-song hide-chords checkbox in Detail → Tasks 1 (field) + 2 (render) + 5 (UI). ✓
- Per-song beats/BPM/count-in fields → Tasks 1 (model) + 4 (form). ✓
- BPM shown/adjustable in bar instead of speed → Tasks 7 + 9. ✓
- Count-in metronome on play → Tasks 3 + 9. ✓
- Offline / SW update → Task 10. ✓

**Type/name consistency:** DOM ids introduced in Task 7 (`#bpm-val`, `#font-val`, `#fmt-toggle`, `#bpm-up/down`) are consumed consistently in Tasks 8–9. `state.perform.fontPx` set in Task 8, read in Task 9. `Metronome.countIn({bpm,beats,onDone})`/`stop()` defined in Task 3, called in Task 9. `PREF.formatMode` defined in Task 6, used in Tasks 6/8. `Render.render(...,hideChords)` defined in Task 2, used in Tasks 5/8. Consistent.

**Placeholder scan:** No TBD/TODO; every code step shows concrete code. ✓
