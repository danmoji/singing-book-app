/* =============================================================================
 * db.js — IndexedDB data layer (CRUD) + first-run seed data.
 * Exposes: window.DB
 * ============================================================================= */
(function () {
  'use strict';

  const DB_NAME = 'campfire-songbook';
  const DB_VERSION = 1;
  const STORE = 'songs';
  let _db = null;

  function open() {
    if (_db) return Promise.resolve(_db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE)) {
          const os = db.createObjectStore(STORE, { keyPath: 'id' });
          os.createIndex('title', 'title', { unique: false });
          os.createIndex('artist', 'artist', { unique: false });
          os.createIndex('created_at', 'created_at', { unique: false });
        }
      };
      req.onsuccess = () => { _db = req.result; resolve(_db); };
      req.onerror = () => reject(req.error);
    });
  }

  function tx(mode) {
    return open().then(db => db.transaction(STORE, mode).objectStore(STORE));
  }

  function getAll() {
    return tx('readonly').then(os => new Promise((resolve, reject) => {
      const req = os.getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    }));
  }

  function get(id) {
    return tx('readonly').then(os => new Promise((resolve, reject) => {
      const req = os.get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    }));
  }

  function put(song) {
    return tx('readwrite').then(os => new Promise((resolve, reject) => {
      const req = os.put(song);
      req.onsuccess = () => resolve(song);
      req.onerror = () => reject(req.error);
    }));
  }

  function remove(id) {
    return tx('readwrite').then(os => new Promise((resolve, reject) => {
      const req = os.delete(id);
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }));
  }

  function clear() {
    return tx('readwrite').then(os => new Promise((resolve, reject) => {
      const req = os.clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    }));
  }

  function count() {
    return tx('readonly').then(os => new Promise((resolve, reject) => {
      const req = os.count();
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }));
  }

  function uuid() {
    if (crypto && crypto.randomUUID) return crypto.randomUUID();
    // Fallback UUID v4.
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
      const r = (Math.random() * 16) | 0;
      const v = c === 'x' ? r : (r & 0x3) | 0x8;
      return v.toString(16);
    });
  }

  function nowISO() { return new Date().toISOString(); }

  // Coerce to a number within [min,max]; fall back to def when blank/invalid.
  function clampNum(v, min, max, def) {
    if (v === undefined || v === null || v === '') return def;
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

  /* ------------------------------ seed data ------------------------------- */
  const SEED = [
    {
      title: 'House of the Rising Sun',
      artist: 'Traditional',
      default_key: 'Am',
      rhythm_pattern: 'D-DU-UDU (6/8 feel)',
      bpm: 76, beats_per_measure: 3, count_in_beats: 3,
      tags: ['classic', 'singalong'],
      lyrics_raw:
        'There [Am]is a [C]house in [D]New Or[F]leans\n' +
        'They [Am]call the [C]Rising [E]Sun [E]\n' +
        'And it\'s [Am]been the [C]ruin of [D]many a poor [F]boy\n' +
        'And [Am]God I [E]know I\'m [Am]one [E]\n'
    },
    {
      title: 'Knockin\' on Heaven\'s Door',
      artist: 'Bob Dylan',
      default_key: 'G',
      rhythm_pattern: 'D DU DU',
      bpm: 72, beats_per_measure: 4, count_in_beats: 4,
      tags: ['easy', 'singalong'],
      lyrics_raw:
        '[G]Mama take this [D]badge off [Am]of me\n' +
        '[G]I can\'t use it [D]any[C]more\n' +
        '[G]It\'s getting [D]dark too [Am]dark to see\n' +
        '[G]Feel like I\'m [D]knockin\' on [C]heaven\'s door\n' +
        '\n' +
        '[G]Knock knock [D]knockin\' on [Am]heaven\'s door\n' +
        '[G]Knock knock [D]knockin\' on [C]heaven\'s door\n'
    },
    {
      title: 'Malé hodiny',
      artist: 'Ukázka',
      default_key: 'Am',
      rhythm_pattern: 'DDUDU',
      bpm: 120, beats_per_measure: 4, count_in_beats: 4,
      tags: ['ukázka'],
      lyrics_raw:
        '[Am]Malé [C]hodiny, spím [G]jak [F]zabitý\n' +
        '[Am]ráno mě [C]probudí [E]tvůj hlas [E]\n' +
        '[F]Kytara [C]v koutě, [G]oheň už [Am]zhas\n'
    }
  ];

  function ensureSeed() {
    return count().then(n => {
      if (n > 0) return;
      const chunks = SEED.map(s => {
        const song = makeSong(s);
        song.chords_used = window.Chords.extractChords(song.lyrics_raw);
        return put(song);
      });
      return Promise.all(chunks);
    });
  }

  window.DB = {
    getAll, get, put, remove, clear, count,
    makeSong, ensureSeed, uuid, nowISO, STORE
  };
})();
