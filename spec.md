# Campfire Songbook PWA — Build Specification

## 1. Purpose

A personal, offline-first Progressive Web App (PWA) for browsing, managing, and
performing songs with guitar chords during campfire sessions. Installed to a
phone's home screen, it must work with zero internet connection after the
first install. No login, no backend, no analytics, no external calls.

## 2. Platform & Tech Constraints

- Pure front-end PWA: HTML + CSS + vanilla JavaScript (no build step required,
  no frameworks needed — keep dependencies minimal so it stays easy to
  maintain and inspect).
- Must be installable via "Add to Home Screen" on both Android (Chrome) and
  iOS (Safari).
- Must work fully offline after first load:
  - `manifest.json` for installability (name, icons, theme colors,
    `display: standalone`).
  - Service Worker that caches the app shell (HTML/CSS/JS) so it loads with
    no network at all.
- All song data is stored on-device using `localStorage` or `IndexedDB`
  (prefer `IndexedDB` since song count/lyrics may grow and it handles
  structured data better; `localStorage` is acceptable if simplicity is
  prioritized and data size stays modest).
- No server, no sync, no external APIs. Everything self-contained in the
  browser sandbox.
- Should be usable one-handed / in the dark (large tap targets, no reliance
  on precise gestures).

## 3. Data Model

Each song is a record with the following fields:

| Field         | Type            | Notes                                                   |
|---------------|-----------------|-----------------------------------------------------------|
| `id`          | string (UUID)   | Unique identifier                                          |
| `title`       | string          | Song name                                                   |
| `artist`      | string          | Artist/band name                                             |
| `default_key` | string          | Original key, e.g. "C", "Em", "G"                           |
| `chords_used` | string[]        | Derived or manually curated list of distinct chords, e.g. ["Am", "C", "G", "F"] |
| `lyrics_raw`  | string          | The lyrics with inline chord markup (see §4 format)         |
| `rhythm_pattern` | string       | Strumming pattern in simple text notation, e.g. `D-DU-UDU` (see §5.5) |
| `tags`        | string[]        | Optional, e.g. "easy", "singalong" (nice-to-have, not core) |
| `created_at`  | ISO datetime    | For sorting/debug                                           |
| `updated_at`  | ISO datetime    | For sorting/debug                                            |

`chords_used` can be auto-extracted by parsing `lyrics_raw` for chord tokens
rather than requiring manual entry — but allow manual override/edit too.

## 4. Chord Markup Format (for storage and editing)

Store lyrics as plain text lines, with a **separate chord line placed directly
above the lyric line it applies to**, using a lightweight inline marker so
chord position within the line is preserved. Recommended approach:

- Use bracket notation inline in the text, e.g.:
  ```
  [Am]Malé [C]hodiny, spím [G]jak [F]zabitý
  ```
- This is the same convention used by ChordPro / Ultimate Guitar-style chord
  sheets: the chord tag `[Am]` is placed immediately before the syllable it
  falls on.
- Rationale: bracket-inline notation keeps a single line per lyric line
  (simpler data model, simpler editing, no risk of chord/lyric lines drifting
  out of alignment) and is trivial to parse for transposition and for
  rendering chords above lyrics.
- The editor UI (§6.3) should let the user type lyrics normally and insert
  chord tags via a lightweight "insert chord above cursor" control, so they
  aren't hand-typing brackets constantly — but the underlying stored format
  is always the bracketed inline text.

## 5. Core Features

### 5.1 Song List View (home screen)
- Scrollable list of all songs, showing title + artist (+ optionally default
  key as a small badge).
- **Full-text search bar** at the top, filtering live as you type, matching
  against `title` and `artist` (case-insensitive, substring match; matching
  against lyrics content is a nice-to-have stretch goal, not required for v1).
- Tapping a song opens the **Song Detail View**.
- A prominent "+" button to add a new song.
- Sort options (nice-to-have): alphabetical by title, alphabetical by artist,
  recently added.

### 5.2 Add / Edit Song
- Form with fields: Title, Artist, Default Key (dropdown or free text, e.g.
  C, C#, D, D#, E, F, F#, G, G#, A, A#, B, plus minor variants), Lyrics+Chords
  editor (see §6.3), and auto-derived/editable Chords Used list.
- Save writes to IndexedDB/localStorage; Cancel discards changes.
- Edit reuses the same form, pre-filled, for an existing song.
- Delete song option (with confirmation).

### 5.3 Song Detail View
- Shows song metadata: title, artist, default key.
- **Key selector**: a dropdown or +/- semitone stepper. Changing the key
  transposes all chords in the song live (see §7 Transposition Logic). This
  is a *display-time* transform only — the stored `lyrics_raw` and
  `default_key` are never mutated by changing the view key.
- Shows the chords used (in the currently selected/transposed key). Each
  chord in this list is tappable and opens a **chord diagram popup** (see
  §5.6) showing finger positions for that chord shape.
- Shows the song's **rhythm/strumming pattern** (see §5.5) as a text string,
  e.g. `D-DU-UDU`, displayed near the metadata.
- Edit and Delete buttons for this song.
- A prominent **"VIEW" button** that switches into Performance View (§5.4) —
  this is the mode actually used while playing guitar around the fire.

### 5.4 Performance ("VIEW") Mode
This is the most important UX surface — designed for reading while playing,
often in low light, hands mostly occupied with the guitar.

Requirements:
- Full-screen, distraction-free: hide navigation chrome, search bar, buttons
  — just chords-over-lyrics, large and legible.
- Chords rendered visually **above** the syllable they apply to (parsed from
  the bracket markup), not just inline in brackets — this is the "somehow
  view the song" rendering the user asked for. Use a monospace or
  tabular-aligned font so chord-above-lyric alignment doesn't drift.
- **Font size control** (+/-), persisted as a user preference.
- Displays the **rhythm/strumming pattern** (e.g. `D-DU-UDU`) in a small,
  persistent, non-intrusive spot (e.g. header or footer bar) so it's visible
  as a reminder without competing with the lyrics for attention.
- **Dark mode / high-contrast mode** by default or toggleable — important for
  actual night-time campfire use.
- **Auto-scroll**: a play/pause control that scrolls the lyrics upward at a
  steady, adjustable speed (slider or +/- buttons for speed), so the whole
  song can be read hands-free without manual scrolling while playing.
  - Auto-scroll speed should be adjustable on the fly (e.g. tap +/- during
    playback) since songs vary in tempo.
  - Tapping the screen pauses/resumes auto-scroll.
- Since the transposed key was already chosen in Song Detail View before
  entering VIEW mode, Performance View just renders that already-transposed
  chord/lyric content — no controls needed for key changes mid-performance,
  though a quick key nudge (+/- semitone) in this view is a reasonable
  stretch goal for on-the-fly capo/key changes.
- An obvious, large "exit" control (e.g. tap top corner, or a persistent
  small back arrow) to leave Performance View and return to Song Detail.
- Keep screen awake while in Performance View if possible (Screen Wake Lock
  API), since phones auto-locking mid-song is a real annoyance — treat as
  a nice-to-have if the API/browser support is unreliable.

### 5.5 Rhythm / Strumming Pattern (core feature)
- Each song has a `rhythm_pattern` field (see §3), entered as free-form
  **simple text notation** — the user just types their own shorthand for the
  strum, e.g. `D-DU-UDU`, `D D DU D`, `DDUDU`, etc. No enforced syntax or
  validation; treat it as a display string, not something the app parses or
  interprets musically.
- Editable in the Add/Edit Song form as a single-line text input, positioned
  near the Default Key field.
- Displayed in both Song Detail View and Performance View (see §5.3, §5.4)
  as a constant visual reminder of the strum feel — this is the whole point
  of storing it, since it's easy to forget a song's groove between practices.
- Not tied to tempo/BPM and not auto-generated — purely a manually-entered
  memory aid.

### 5.6 Chord Diagrams (core feature)
- The app ships with a **built-in library of standard open/common chord
  shapes** for guitar (e.g. C, G, D, A, E, Am, Em, Dm, F, and common
  variants like 7ths, sus chords, etc. — cover the common campfire chord
  vocabulary; an exhaustive library of every possible voicing is not
  required).
- Each chord name found in a song (in `chords_used`, and inline via tapping
  in Song Detail View per §5.3) is **automatically matched** against this
  library and rendered as a small fretboard diagram popup/modal: strings,
  frets, finger dots, open/muted string markers.
- Diagrams shown reflect the **currently transposed key** — i.e. if the user
  transposes the song, tapping a chord shows the diagram for the
  post-transposition chord name, not the original.
- If a chord name has no match in the built-in library (e.g. an unusual
  jazz voicing), show a graceful fallback (e.g. "no diagram available" in
  the popup) rather than erroring — no requirement for user-drawn custom
  diagrams in v1, since the built-in library is the agreed scope.
- This library is static data bundled with the app (works fully offline,
  consistent with §2 constraints) — not fetched from any external chord API.

## 6. UI/UX Notes

### 6.1 Navigation flow
```
Song List (search) 
   -> tap song -> Song Detail (pick key, see chords) 
        -> tap VIEW -> Performance View (auto-scroll, large text)
        -> tap Edit -> Add/Edit Song form
   -> tap "+" -> Add/Edit Song form (new)
```

### 6.2 Song List
- Simple, scannable rows: Title (bold) / Artist (subdued), optional key badge.
- Search input always visible at top, filters instantly, no submit button.

### 6.3 Lyrics + Chords Editor
- A textarea-based editor is acceptable for v1: user types lyrics as plain
  text and inserts `[Chord]` tags manually inline where needed.
- Nice-to-have for a smoother authoring experience (not required for v1, but
  worth designing for extensibility): a "chord palette" of common chords
  that, when tapped, inserts `[Chord]` at the current cursor position, so the
  user doesn't have to type brackets by hand around a campfire while
  transcribing a new song.
- Live preview toggle: show rendered chords-above-lyrics preview next to/
  below the raw editor so the user can check alignment before saving.

## 7. Transposition Logic

- Represent chords internally using a 12-note chromatic scale (using sharps
  by convention, e.g. C, C#, D, D#, E, F, F#, G, G#, A, A#, B) mapped to
  integers 0–11.
- Parse each chord token into: root note, optional accidental (#/b), and
  the remaining chord quality/extension suffix (e.g. "m", "7", "maj7", "sus4",
  "add9", "dim", "aug", etc.) — the suffix is preserved as-is; only the root
  note shifts.
- Transposition = shift the root note by N semitones (N = difference between
  selected key and default key, using each key's position on the chromatic
  scale, could be positive or negative, wrapping mod 12).
- Support flat input (Bb, Eb, etc.) by normalizing to the sharp equivalent
  internally, but consider preserving the user's flat/sharp preference for
  display if feasible (nice-to-have; defaulting everything to sharps for v1
  is acceptable).
- Apply this transform to every chord token found in `lyrics_raw` when
  rendering (Song Detail preview and Performance View), based on the
  semitone delta between `default_key` and the currently selected display
  key. The underlying stored data is never modified by this operation.

## 8. Storage & Data Management

- All songs persisted in IndexedDB (or localStorage, see §2) — no cloud sync.
- Provide an **Export** function: dump all songs as a single JSON file the
  user can save (e.g. via a "Save file" / share action) — this doubles as a
  backup mechanism and a way to move the songbook to another device.
- Provide an **Import** function: load a previously exported JSON file and
  merge or replace the current song collection.
- These import/export features are important given there's no cloud backend
  — they're the only backup/transfer mechanism, so treat them as core (not
  optional) functionality.

## 9. Nice-to-Have / Stretch Features (explicitly out of scope for v1 unless time permits)

- Tag-based filtering (easy/singalong/language, etc.)
- Setlist/favorites mode: pick an ordered subset of songs for one evening.
- Full-text search across lyrics content, not just title/artist.
- Screen Wake Lock during Performance View.
- Flat/sharp display preference per user.
- On-the-fly key nudge from within Performance View.

## 10. Deliverables Expected From This Build

1. `index.html` — app shell.
2. `manifest.json` — PWA manifest with icons/name/theme.
3. `service-worker.js` — offline caching of app shell assets.
4. CSS (inline or separate file) implementing a clean, high-contrast,
   large-tap-target UI suitable for outdoor/night use.
5. JavaScript implementing:
   - IndexedDB (or localStorage) data layer (CRUD for songs, incl.
     `rhythm_pattern` field).
   - Search/filter logic for the song list.
   - Chord parsing + transposition engine (§7).
   - Chord-above-lyric rendering engine for both Song Detail preview and
     Performance View.
   - Auto-scroll engine with adjustable speed and play/pause.
   - Built-in chord diagram data library + lookup/render logic (§5.6),
     including matching against the currently transposed chord name.
   - Import/Export to/from JSON.
6. A couple of example songs pre-seeded in the app on first run (including a
   sample `rhythm_pattern` value), so the UI isn't empty on first launch.

## 11. Non-Goals

- No user accounts, no cloud sync, no multi-device real-time sharing.
- No audio/video playback, no metronome, no tuner (keep scope to the
  songbook itself).
- No monetization, ads, or telemetry of any kind.