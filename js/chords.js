/* =============================================================================
 * chords.js — chord parsing, transposition engine, and chord-diagram library.
 * Exposes a single global: window.Chords
 * ============================================================================= */
(function () {
  'use strict';

  // Chromatic scale, sharps by convention (spec §7).
  const SHARP = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  // Map every accepted note spelling -> pitch class 0..11.
  const NOTE_TO_PITCH = {
    'C': 0, 'B#': 0,
    'C#': 1, 'DB': 1,
    'D': 2,
    'D#': 3, 'EB': 3,
    'E': 4, 'FB': 4,
    'F': 5, 'E#': 5,
    'F#': 6, 'GB': 6,
    'G': 7,
    'G#': 8, 'AB': 8,
    'A': 9,
    'A#': 10, 'BB': 10,
    'B': 11, 'CB': 11
  };

  // The 12 selectable keys used by the stepper (major spellings, sharps).
  const KEYS = SHARP.slice();

  /**
   * Parse a chord token like "Am", "C#m7", "F", "G/B", "Bbsus4".
   * Returns { root, pitch, suffix, bass, bassPitch } or null if not a chord.
   */
  function parseChord(token) {
    if (!token) return null;
    const raw = String(token).trim();
    if (!raw) return null;

    // Split slash chord (e.g. C/G). Only the last slash is the bass separator.
    let bass = null, bassPitch = null, main = raw;
    const slash = raw.split('/');
    if (slash.length === 2) {
      const b = parseNote(slash[1]);
      if (b) { bass = b.name; bassPitch = b.pitch; main = slash[0]; }
    }

    const note = parseNote(main);
    if (!note) return null;

    const suffix = main.slice(note.len);
    return { root: note.name, pitch: note.pitch, suffix, bass, bassPitch, raw };
  }

  // Parse just the leading note (A-G plus optional #/b) from a string.
  function parseNote(str) {
    if (!str) return null;
    const s = str.trim();
    const m = /^([A-Ga-g])([#b]?)/.exec(s);
    if (!m) return null;
    const key = (m[1].toUpperCase() + (m[2] || '')).toUpperCase();
    if (!(key in NOTE_TO_PITCH)) return null;
    return { name: m[1].toUpperCase() + (m[2] || ''), pitch: NOTE_TO_PITCH[key], len: m[0].length };
  }

  // Is this bracket-token actually a chord (vs a section label like [Chorus])?
  function isChord(token) {
    const c = parseChord(token);
    if (!c) return false;
    // Reject tokens whose "suffix" contains letters that aren't a plausible
    // chord quality, e.g. "[Chorus]" -> root C, suffix "horus".
    return /^(m|maj|min|dim|aug|sus|add|M|\+|°|ø)?[0-9#b+\-()majinsudMg°ø ]*$/i.test(c.suffix);
  }

  // Semitone distance to shift when moving from one key to another.
  function keyDelta(fromKey, toKey) {
    const f = parseNote(fromKey);
    const t = parseNote(toKey);
    if (!f || !t) return 0;
    return ((t.pitch - f.pitch) % 12 + 12) % 12;
  }

  // Transpose a single chord token by N semitones. Non-chords pass through.
  function transposeChord(token, semitones) {
    const c = parseChord(token);
    if (!c || !isChord(token)) return token;
    const newPitch = ((c.pitch + semitones) % 12 + 12) % 12;
    let out = SHARP[newPitch] + c.suffix;
    if (c.bass !== null) {
      const nb = ((c.bassPitch + semitones) % 12 + 12) % 12;
      out += '/' + SHARP[nb];
    }
    return out;
  }

  // Transpose a whole key label (used to display the current key).
  function transposeKey(key, semitones) {
    const n = parseNote(key);
    if (!n) return key;
    const isMinor = /m(in)?$/i.test(key) && !/maj/i.test(key);
    const newPitch = ((n.pitch + semitones) % 12 + 12) % 12;
    return SHARP[newPitch] + (isMinor ? 'm' : '');
  }

  // Extract the distinct chord names, in order of appearance, from raw lyrics.
  function extractChords(lyricsRaw) {
    const seen = new Set();
    const out = [];
    const re = /\[([^\]]+)\]/g;
    let m;
    while ((m = re.exec(lyricsRaw || '')) !== null) {
      const tok = m[1].trim();
      if (isChord(tok) && !seen.has(tok)) { seen.add(tok); out.push(tok); }
    }
    return out;
  }

  /* ---------------------------------------------------------------------------
   * Chord diagram library.
   * Open voicings are stored explicitly; anything else is generated from
   * movable barre shapes so every root/quality still gets a real diagram.
   * frets array = [string6(lowE) ... string1(highE)], -1 = muted, 0 = open.
   * fingers array (optional) mirrors frets, 0 = open/none.
   * ------------------------------------------------------------------------- */
  const OPEN = {
    'C':      { frets: [-1, 3, 2, 0, 1, 0], fingers: [0, 3, 2, 0, 1, 0] },
    'Cmaj7':  { frets: [-1, 3, 2, 0, 0, 0], fingers: [0, 3, 2, 0, 0, 0] },
    'C7':     { frets: [-1, 3, 2, 3, 1, 0], fingers: [0, 3, 2, 4, 1, 0] },
    'Cadd9':  { frets: [-1, 3, 2, 0, 3, 0], fingers: [0, 2, 1, 0, 3, 0] },
    'Csus2':  { frets: [-1, 3, 0, 0, 1, 0], fingers: [0, 3, 0, 0, 1, 0] },

    'D':      { frets: [-1, -1, 0, 2, 3, 2], fingers: [0, 0, 0, 1, 3, 2] },
    'Dm':     { frets: [-1, -1, 0, 2, 3, 1], fingers: [0, 0, 0, 2, 3, 1] },
    'D7':     { frets: [-1, -1, 0, 2, 1, 2], fingers: [0, 0, 0, 2, 1, 3] },
    'Dm7':    { frets: [-1, -1, 0, 2, 1, 1], fingers: [0, 0, 0, 2, 1, 1] },
    'Dmaj7':  { frets: [-1, -1, 0, 2, 2, 2], fingers: [0, 0, 0, 1, 1, 1] },
    'Dsus2':  { frets: [-1, -1, 0, 2, 3, 0], fingers: [0, 0, 0, 1, 3, 0] },
    'Dsus4':  { frets: [-1, -1, 0, 2, 3, 3], fingers: [0, 0, 0, 1, 2, 3] },

    'E':      { frets: [0, 2, 2, 1, 0, 0], fingers: [0, 2, 3, 1, 0, 0] },
    'Em':     { frets: [0, 2, 2, 0, 0, 0], fingers: [0, 2, 3, 0, 0, 0] },
    'E7':     { frets: [0, 2, 0, 1, 0, 0], fingers: [0, 2, 0, 1, 0, 0] },
    'Em7':    { frets: [0, 2, 0, 0, 0, 0], fingers: [0, 2, 0, 0, 0, 0] },
    'Emaj7':  { frets: [0, 2, 1, 1, 0, 0], fingers: [0, 3, 1, 2, 0, 0] },
    'Esus4':  { frets: [0, 2, 2, 2, 0, 0], fingers: [0, 1, 2, 3, 0, 0] },

    'F':      { frets: [1, 3, 3, 2, 1, 1], fingers: [1, 3, 4, 2, 1, 1] },
    'Fmaj7':  { frets: [-1, -1, 3, 2, 1, 0], fingers: [0, 0, 3, 2, 1, 0] },

    'G':      { frets: [3, 2, 0, 0, 0, 3], fingers: [2, 1, 0, 0, 0, 3] },
    'G7':     { frets: [3, 2, 0, 0, 0, 1], fingers: [3, 2, 0, 0, 0, 1] },
    'Gmaj7':  { frets: [3, 2, 0, 0, 0, 2], fingers: [3, 1, 0, 0, 0, 2] },
    'Gsus4':  { frets: [3, 3, 0, 0, 1, 3], fingers: [2, 3, 0, 0, 1, 4] },

    'A':      { frets: [-1, 0, 2, 2, 2, 0], fingers: [0, 0, 1, 2, 3, 0] },
    'Am':     { frets: [-1, 0, 2, 2, 1, 0], fingers: [0, 0, 2, 3, 1, 0] },
    'A7':     { frets: [-1, 0, 2, 0, 2, 0], fingers: [0, 0, 2, 0, 3, 0] },
    'Am7':    { frets: [-1, 0, 2, 0, 1, 0], fingers: [0, 0, 2, 0, 1, 0] },
    'Amaj7':  { frets: [-1, 0, 2, 1, 2, 0], fingers: [0, 0, 2, 1, 3, 0] },
    'Asus2':  { frets: [-1, 0, 2, 2, 0, 0], fingers: [0, 0, 1, 2, 0, 0] },
    'Asus4':  { frets: [-1, 0, 2, 2, 3, 0], fingers: [0, 0, 1, 2, 3, 0] },

    'B7':     { frets: [-1, 2, 1, 2, 0, 2], fingers: [0, 2, 1, 3, 0, 4] }
  };

  // Movable shapes: relative fret offsets over the root fret, with root string.
  // rootString: 6 = low E string, 5 = A string. baseOpenPitch = open pitch of
  // that string (E=4, A=9). fret of barre = (rootPitch - openPitch) mod 12.
  const SHAPES = {
    // suffix : { E: eShapeOffsets, A: aShapeOffsets }
    '':     { E: [0, 2, 2, 1, 0, 0], A: [-1, 0, 2, 2, 2, 0] },
    'm':    { E: [0, 2, 2, 0, 0, 0], A: [-1, 0, 2, 2, 1, 0] },
    '7':    { E: [0, 2, 0, 1, 0, 0], A: [-1, 0, 2, 0, 2, 0] },
    'm7':   { E: [0, 2, 0, 0, 0, 0], A: [-1, 0, 2, 0, 1, 0] },
    'maj7': { E: [0, 2, 1, 1, 0, 0], A: [-1, 0, 2, 1, 2, 0] },
    'sus4': { E: [0, 2, 2, 2, 0, 0], A: [-1, 0, 2, 2, 3, 0] },
    'sus2': { E: [0, -1, -1, -1, 0, 0], A: [-1, 0, 2, 2, 0, 0] }
  };
  const OPEN_PITCH = { 6: 4, 5: 9 }; // low E and A string open pitches

  // Normalize a quality suffix to one we know how to build a barre shape for.
  function normalizeSuffix(suffix) {
    let s = (suffix || '').trim();
    s = s.replace(/^min/i, 'm').replace(/^maj$/i, 'maj7'); // loose
    const known = ['maj7', 'm7', 'sus4', 'sus2', 'm', '7', ''];
    for (const k of known) {
      if (k === '' && s === '') return '';
      if (k !== '' && s.toLowerCase() === k.toLowerCase()) return k;
    }
    return null; // unknown quality -> no generated diagram
  }

  // Build a barre-chord diagram for a given root pitch + normalized suffix.
  function buildBarre(rootPitch, suffix) {
    const shapeSet = SHAPES[suffix];
    if (!shapeSet) return null;

    // Prefer E-shape (root on 6th string) if it lands at a low fret, else A-shape.
    const candidates = [];
    if (shapeSet.E) candidates.push({ rootString: 6, shape: shapeSet.E });
    if (shapeSet.A) candidates.push({ rootString: 5, shape: shapeSet.A });

    let best = null;
    for (const cand of candidates) {
      const base = ((rootPitch - OPEN_PITCH[cand.rootString]) % 12 + 12) % 12;
      // Represent at the lowest sensible position (1..12).
      const barreFret = base === 0 ? 12 : base;
      if (!best || barreFret < best.barreFret) {
        best = { barreFret, cand };
      }
    }
    if (!best) return null;

    const { barreFret, cand } = best;
    const frets = cand.shape.map(off => (off < 0 ? -1 : off + barreFret));
    // A rough finger map: barre (1) on the min fretted fret, others sequential.
    const minFret = Math.min.apply(null, frets.filter(f => f > 0));
    const fingers = frets.map(f => {
      if (f < 0) return 0;
      if (f === 0) return 0;
      if (f === minFret) return 1;
      return Math.min(4, f - minFret + 1);
    });
    return { frets, fingers, barre: minFret };
  }

  /**
   * Look up a diagram for a chord NAME (already transposed).
   * Returns { frets, fingers, name } or null when nothing is available.
   */
  function getDiagram(name) {
    if (!name) return null;
    // 1. Exact open-voicing match.
    if (OPEN[name]) return Object.assign({ name }, OPEN[name]);

    const c = parseChord(name);
    if (!c) return null;

    // 2. Try the exact spelling as a barre shape.
    const norm = normalizeSuffix(c.suffix);
    if (norm !== null) {
      const barre = buildBarre(c.pitch, norm);
      if (barre) return Object.assign({ name }, barre);
    }
    return null; // graceful fallback handled by caller
  }

  window.Chords = {
    SHARP, KEYS,
    parseChord, isChord, keyDelta,
    transposeChord, transposeKey, extractChords,
    getDiagram
  };
})();
