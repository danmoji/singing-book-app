/* =============================================================================
 * app.js — views, navigation, search, editor, performance mode, backup.
 * ============================================================================= */
(function () {
  'use strict';

  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // ------------------------------ app state --------------------------------
  const state = {
    songs: [],
    filtered: [],
    current: null,        // song being viewed
    viewKey: null,        // currently selected display key (transposed)
    editingId: null,      // id of song being edited, or null for new
    perform: {
      playing: false,
      counting: false,
      bpm: 100,
      mode: 'normal',
      fontPx: 22,
      raf: null,
      lastTs: 0,
      wakeLock: null,
      hideTimer: null,
      acc: 0
    }
  };

  const PREF = {
    get fontSize() { return parseInt(localStorage.getItem('pref.fontSize') || '22', 10); },
    set fontSize(v) { localStorage.setItem('pref.fontSize', String(v)); },
    get formatMode() { return localStorage.getItem('pref.formatMode') === 'fit' ? 'fit' : 'normal'; },
    set formatMode(v) { localStorage.setItem('pref.formatMode', v === 'fit' ? 'fit' : 'normal'); }
  };

  // ------------------------------ navigation -------------------------------
  function show(viewId) {
    $$('.view').forEach(v => v.classList.toggle('active', v.id === viewId));
    window.scrollTo(0, 0);
  }

  // ------------------------------ toast ------------------------------------
  let toastTimer = null;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg;
    t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
  }

  /* ============================ SONG LIST ================================= */
  async function loadSongs() {
    state.songs = await DB.getAll();
    applyFilter();
  }

  function applyFilter() {
    const q = $('#search-input').value.trim().toLowerCase();
    let list = state.songs.filter(s => {
      if (!q) return true;
      return (s.title || '').toLowerCase().includes(q) ||
             (s.artist || '').toLowerCase().includes(q);
    });

    const sort = $('#sort-select').value;
    list.sort((a, b) => {
      if (sort === 'artist') {
        return (a.artist || '').localeCompare(b.artist || '') ||
               (a.title || '').localeCompare(b.title || '');
      }
      if (sort === 'recent') {
        return (b.created_at || '').localeCompare(a.created_at || '');
      }
      return (a.title || '').localeCompare(b.title || '');
    });

    state.filtered = list;
    renderList();
  }

  function renderList() {
    const ul = $('#song-list');
    ul.innerHTML = '';
    const list = state.filtered;

    $('#empty-state').hidden = state.songs.length !== 0;
    $('#song-count').textContent = state.songs.length
      ? list.length + ' / ' + state.songs.length + ' songs'
      : '';

    for (const s of list) {
      const li = document.createElement('li');
      li.className = 'song-row';
      li.dataset.id = s.id;
      li.innerHTML =
        '<div class="song-row-main">' +
          '<span class="song-row-title">' + escapeHtml(s.title || '(untitled)') + '</span>' +
          '<span class="song-row-artist">' + escapeHtml(s.artist || '') + '</span>' +
        '</div>' +
        (s.default_key ? '<span class="key-badge">' + escapeHtml(s.default_key) + '</span>' : '');
      li.addEventListener('click', () => openDetail(s.id));
      ul.appendChild(li);
    }
  }

  /* ============================ SONG DETAIL =============================== */
  async function openDetail(id) {
    const song = await DB.get(id);
    if (!song) { toast('Song not found'); return; }
    state.current = song;
    state.viewKey = song.default_key || 'C';
    renderDetail();
    show('view-detail');
  }

  function currentDelta() {
    return window.Chords.keyDelta(state.current.default_key || 'C', state.viewKey);
  }

  function renderDetail() {
    const s = state.current;
    $('#detail-title').textContent = s.title || '(untitled)';
    $('#detail-artist').textContent = s.artist || '';
    $('#detail-rhythm').textContent = s.rhythm_pattern || '—';
    $('#key-current').textContent = state.viewKey;

    const delta = currentDelta();
    $('#key-reset').hidden = delta === 0;

    // Chords used, transposed, tappable for diagrams.
    const chordsBox = $('#detail-chords');
    chordsBox.innerHTML = '';
    const chords = (s.chords_used && s.chords_used.length)
      ? s.chords_used
      : window.Chords.extractChords(s.lyrics_raw);
    if (!chords.length) {
      chordsBox.innerHTML = '<span class="muted">none</span>';
    }
    for (const c of chords) {
      const shown = window.Chords.transposeChord(c, delta);
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'chord-chip';
      b.textContent = shown;
      b.addEventListener('click', () => openChordModal(shown));
      chordsBox.appendChild(b);
    }

    $('#detail-hidechords').checked = !!s.hide_chords;

    // Preview render (tappable chords; honor hide_chords).
    const pv = $('#detail-preview');
    pv.innerHTML = window.Render.render(s.lyrics_raw, delta, true, s.hide_chords);
    pv.querySelectorAll('.chord.tap').forEach(btn => {
      btn.addEventListener('click', () => openChordModal(btn.dataset.chord));
    });
  }

  function stepKey(dir) {
    state.viewKey = window.Chords.transposeKey(state.viewKey, dir);
    renderDetail();
  }

  /* ============================ CHORD DIAGRAM ============================= */
  function openChordModal(name) {
    $('#chord-modal-name').textContent = name;
    const diagram = window.Chords.getDiagram(name);
    const box = $('#chord-diagram');
    const note = $('#chord-modal-note');
    if (diagram) {
      box.innerHTML = drawDiagram(diagram);
      note.textContent = '';
    } else {
      box.innerHTML = '<div class="no-diagram">🎸</div>';
      note.textContent = 'No diagram available for this chord shape.';
    }
    openModal('#chord-modal');
  }

  // Render an SVG fretboard diagram from { frets, fingers }.
  function drawDiagram(d) {
    const frets = d.frets;
    const fingers = d.fingers || [];
    const strings = 6;
    const played = frets.filter(f => f > 0);
    const minFret = played.length ? Math.min.apply(null, played) : 1;
    const maxFret = played.length ? Math.max.apply(null, played) : 4;
    // Window of frets to show (at least 4).
    let startFret = minFret <= 4 && maxFret <= 4 ? 1 : minFret;
    const shownFrets = Math.max(4, maxFret - startFret + 1);

    const W = 200, H = 240;
    const padX = 26, padTop = 40, padBottom = 20;
    const gridW = W - padX * 2;
    const gridH = H - padTop - padBottom;
    const dx = gridW / (strings - 1);
    const dy = gridH / shownFrets;

    let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="fretboard" role="img">';

    // Nut (thick) if starting at fret 1.
    if (startFret === 1) {
      svg += '<rect x="' + padX + '" y="' + (padTop - 5) + '" width="' + gridW +
             '" height="5" class="nut"/>';
    } else {
      svg += '<text x="' + (padX - 10) + '" y="' + (padTop + dy * 0.6) +
             '" class="fret-num">' + startFret + 'fr</text>';
    }

    // Horizontal fret lines.
    for (let i = 0; i <= shownFrets; i++) {
      const y = padTop + i * dy;
      svg += '<line x1="' + padX + '" y1="' + y + '" x2="' + (padX + gridW) +
             '" y2="' + y + '" class="fret-line"/>';
    }
    // Vertical strings.
    for (let i = 0; i < strings; i++) {
      const x = padX + i * dx;
      svg += '<line x1="' + x + '" y1="' + padTop + '" x2="' + x + '" y2="' +
             (padTop + gridH) + '" class="string-line"/>';
    }

    // Open / muted markers above the nut, and finger dots.
    for (let i = 0; i < strings; i++) {
      const x = padX + i * dx;
      const f = frets[i];
      if (f === -1) {
        svg += '<text x="' + x + '" y="' + (padTop - 12) + '" class="mark muted">✕</text>';
      } else if (f === 0) {
        svg += '<circle cx="' + x + '" cy="' + (padTop - 16) + '" r="6" class="mark-open"/>';
      } else {
        const rel = f - startFret;
        const cy = padTop + rel * dy + dy / 2;
        svg += '<circle cx="' + x + '" cy="' + cy + '" r="9" class="dot"/>';
        const fg = fingers[i];
        if (fg) svg += '<text x="' + x + '" y="' + (cy + 4) + '" class="finger">' + fg + '</text>';
      }
    }
    svg += '</svg>';
    return svg;
  }

  /* ============================ EDIT / ADD =============================== */
  function populateKeySelect(sel, selected) {
    const opts = [];
    for (const k of window.Chords.KEYS) { opts.push(k); opts.push(k + 'm'); }
    // Sort so majors and their minors group nicely by pitch.
    sel.innerHTML = opts.map(k =>
      '<option value="' + k + '"' + (k === selected ? ' selected' : '') + '>' + k + '</option>'
    ).join('');
  }

  function openEditor(song) {
    state.editingId = song ? song.id : null;
    $('#edit-heading').textContent = song ? 'Edit Song' : 'New Song';
    $('#f-title').value = song ? song.title : '';
    $('#f-artist').value = song ? song.artist : '';
    populateKeySelect($('#f-key'), song ? song.default_key : 'C');
    $('#f-rhythm').value = song ? song.rhythm_pattern : '';
    $('#f-bpm').value = song && song.bpm != null ? song.bpm : '';
    $('#f-beats').value = song && song.beats_per_measure != null ? song.beats_per_measure : '';
    $('#f-countin').value = song && song.count_in_beats != null ? song.count_in_beats : '';
    $('#f-lyrics').value = song ? song.lyrics_raw : '';
    $('#f-chords').value = song ? (song.chords_used || []).join(', ') : '';
    $('#f-tags').value = song ? (song.tags || []).join(', ') : '';
    $('#edit-preview').hidden = true;
    $('#toggle-preview').textContent = 'Show preview ▾';
    buildChordPalette();
    show('view-edit');
  }

  const PALETTE = ['C', 'D', 'E', 'F', 'G', 'A', 'B', 'Am', 'Dm', 'Em', 'G7', 'D7', 'A7', 'E7', 'Cmaj7', 'F', 'Bm', 'Bb'];
  function buildChordPalette() {
    const box = $('#chord-palette');
    box.innerHTML = '';
    PALETTE.forEach(c => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'pal-chip';
      b.textContent = c;
      b.addEventListener('click', () => insertChord(c));
      box.appendChild(b);
    });
  }

  function insertChord(chord) {
    const ta = $('#f-lyrics');
    const start = ta.selectionStart;
    const end = ta.selectionEnd;
    const tag = '[' + chord + ']';
    ta.value = ta.value.slice(0, start) + tag + ta.value.slice(end);
    const pos = start + tag.length;
    ta.focus();
    ta.setSelectionRange(pos, pos);
    if (!$('#edit-preview').hidden) refreshEditPreview();
  }

  function refreshEditPreview() {
    $('#edit-preview').innerHTML = window.Render.render($('#f-lyrics').value, 0, false);
  }

  function deriveChordsField() {
    const chords = window.Chords.extractChords($('#f-lyrics').value);
    $('#f-chords').value = chords.join(', ');
    toast(chords.length ? 'Detected ' + chords.length + ' chords' : 'No chords found');
  }

  async function saveSong() {
    const title = $('#f-title').value.trim();
    if (!title) { toast('Title is required'); $('#f-title').focus(); return; }

    const chordsField = $('#f-chords').value.trim();
    let chords = chordsField
      ? chordsField.split(',').map(c => c.trim()).filter(Boolean)
      : window.Chords.extractChords($('#f-lyrics').value);

    const tags = $('#f-tags').value.split(',').map(t => t.trim()).filter(Boolean);

    const base = state.editingId ? await DB.get(state.editingId) : null;
    const song = DB.makeSong({
      id: base ? base.id : undefined,
      created_at: base ? base.created_at : undefined,
      title,
      artist: $('#f-artist').value.trim(),
      default_key: $('#f-key').value,
      rhythm_pattern: $('#f-rhythm').value.trim(),
      bpm: $('#f-bpm').value,
      beats_per_measure: $('#f-beats').value,
      count_in_beats: $('#f-countin').value,
      lyrics_raw: $('#f-lyrics').value,
      chords_used: chords,
      tags
    });

    await DB.put(song);
    await loadSongs();
    toast('Saved');
    openDetail(song.id);
  }

  async function deleteCurrent() {
    const s = state.current;
    if (!s) return;
    if (!confirm('Delete "' + (s.title || 'this song') + '"? This cannot be undone.')) return;
    await DB.remove(s.id);
    await loadSongs();
    toast('Deleted');
    show('view-list');
  }

  /* ============================ PERFORMANCE ============================== */
  function enterPerform() {
    const s = state.current;
    const delta = currentDelta();
    $('#perform-title').textContent = s.title || '';
    $('#perform-rhythm').textContent = s.rhythm_pattern || '—';
    const box = $('#perform-render');
    box.innerHTML = window.Render.render(s.lyrics_raw, delta, false, s.hide_chords);
    applyFormat(PREF.formatMode);
    state.perform.bpm = (state.current.bpm) || 100;
    $('#bpm-val').textContent = state.perform.bpm;
    $('#perform-scroll').scrollTop = 0;
    stopScroll();
    show('view-perform');
    requestWakeLock();
    scheduleHideControls();
  }

  function exitPerform() {
    stopScroll();
    releaseWakeLock();
    show('view-detail');
  }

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

  function changeBpm(dir) {
    state.perform.bpm = Math.max(30, Math.min(300, state.perform.bpm + dir * 2));
    $('#bpm-val').textContent = state.perform.bpm;
  }

  // Auto-hide the control bar; tapping the song area toggles scroll.
  function scheduleHideControls() {
    clearTimeout(state.perform.hideTimer);
    $('#perform-controls').classList.remove('hidden');
    $('#perform-hint').classList.remove('hidden');
    state.perform.hideTimer = setTimeout(() => {
      $('#perform-controls').classList.add('hidden');
      $('#perform-hint').classList.add('hidden');
    }, 4000);
  }

  async function requestWakeLock() {
    try {
      if ('wakeLock' in navigator) {
        state.perform.wakeLock = await navigator.wakeLock.request('screen');
      }
    } catch (e) { /* unsupported or denied — non-fatal */ }
  }
  function releaseWakeLock() {
    try {
      if (state.perform.wakeLock) { state.perform.wakeLock.release(); state.perform.wakeLock = null; }
    } catch (e) { /* ignore */ }
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' &&
        $('#view-perform').classList.contains('active')) {
      requestWakeLock();
    }
  });

  /* ============================ IMPORT / EXPORT ========================== */
  function exportSongs() {
    const data = {
      app: 'campfire-songbook',
      version: 1,
      exported_at: new Date().toISOString(),
      songs: state.songs
    };
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const stamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = 'songbook-' + stamp + '.json';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    $('#menu-status').textContent = 'Exported ' + state.songs.length + ' songs.';
  }

  async function importSongs(file) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const incoming = Array.isArray(data) ? data : (data.songs || []);
      if (!Array.isArray(incoming) || !incoming.length) {
        $('#menu-status').textContent = 'No songs found in file.';
        return;
      }
      const mode = confirm(
        'Import ' + incoming.length + ' songs.\n\n' +
        'OK = MERGE with existing songs.\n' +
        'Cancel = REPLACE all existing songs.'
      );
      if (!mode) {
        await DB.clear();
      }
      let added = 0;
      for (const raw of incoming) {
        const song = DB.makeSong(raw);
        if (!song.chords_used.length) {
          song.chords_used = window.Chords.extractChords(song.lyrics_raw);
        }
        await DB.put(song);
        added++;
      }
      await loadSongs();
      $('#menu-status').textContent =
        (mode ? 'Merged ' : 'Replaced with ') + added + ' songs.';
      toast('Imported ' + added + ' songs');
    } catch (e) {
      $('#menu-status').textContent = 'Import failed: ' + e.message;
    }
  }

  /* ============================ MODALS ================================== */
  function openModal(sel) { $(sel).hidden = false; }
  function closeModal(el) { el.hidden = true; }

  function syncSettingsUI() {
    $('#set-font-val').textContent = PREF.fontSize;
    $$('#set-format .seg-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === PREF.formatMode));
  }

  /* ============================ HELPERS ================================= */
  function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  /* ============================ WIRING ================================== */
  function wire() {
    // List
    $('#search-input').addEventListener('input', applyFilter);
    $('#sort-select').addEventListener('change', applyFilter);
    $('#btn-add').addEventListener('click', () => openEditor(null));
    $('#btn-menu').addEventListener('click', () => { $('#menu-status').textContent=''; syncSettingsUI(); openModal('#menu-modal'); });

    // Detail nav
    $$('[data-nav="list"]').forEach(b => b.addEventListener('click', () => show('view-list')));
    $('#key-up').addEventListener('click', () => stepKey(1));
    $('#key-down').addEventListener('click', () => stepKey(-1));
    $('#key-reset').addEventListener('click', () => {
      state.viewKey = state.current.default_key || 'C'; renderDetail();
    });
    $('#detail-edit').addEventListener('click', () => openEditor(state.current));
    $('#detail-delete').addEventListener('click', deleteCurrent);
    $('#btn-perform').addEventListener('click', enterPerform);
    $('#detail-hidechords').addEventListener('change', async (e) => {
      if (!state.current) return;
      state.current.hide_chords = e.target.checked;
      const fresh = await DB.get(state.current.id);
      if (fresh) { fresh.hide_chords = e.target.checked; fresh.updated_at = DB.nowISO(); await DB.put(fresh); }
      state.songs = await DB.getAll();
      renderDetail();
    });

    // Editor
    $('#edit-cancel').addEventListener('click', () => {
      if (state.editingId) openDetail(state.editingId); else show('view-list');
    });
    $('#edit-save').addEventListener('click', saveSong);
    $('#rederive-chords').addEventListener('click', deriveChordsField);
    $('#toggle-preview').addEventListener('click', () => {
      const pv = $('#edit-preview');
      pv.hidden = !pv.hidden;
      $('#toggle-preview').textContent = pv.hidden ? 'Show preview ▾' : 'Hide preview ▴';
      if (!pv.hidden) refreshEditPreview();
    });
    $('#f-lyrics').addEventListener('input', () => {
      if (!$('#edit-preview').hidden) refreshEditPreview();
    });

    // Performance
    $('#perform-exit').addEventListener('click', exitPerform);
    $('#play-toggle').addEventListener('click', (e) => { e.stopPropagation(); toggleScroll(); scheduleHideControls(); });
    $('#bpm-up').addEventListener('click', (e) => { e.stopPropagation(); changeBpm(1); scheduleHideControls(); });
    $('#bpm-down').addEventListener('click', (e) => { e.stopPropagation(); changeBpm(-1); scheduleHideControls(); });
    $('#font-up').addEventListener('click', (e) => { e.stopPropagation(); PREF.fontSize = Math.min(48, PREF.fontSize + 2); setRenderFont(PREF.fontSize); scheduleHideControls(); });
    $('#font-down').addEventListener('click', (e) => { e.stopPropagation(); PREF.fontSize = Math.max(12, PREF.fontSize - 2); setRenderFont(PREF.fontSize); scheduleHideControls(); });
    $$('#fmt-toggle .seg-btn').forEach(b =>
      b.addEventListener('click', (e) => { e.stopPropagation(); PREF.formatMode = b.dataset.mode; applyFormat(b.dataset.mode); scheduleHideControls(); }));
    window.addEventListener('resize', () => {
      if ($('#view-perform').classList.contains('active') && state.perform.mode === 'fit') autoFit();
    });
    // Tap song area toggles scroll + reveals controls.
    $('#perform-scroll').addEventListener('click', () => { toggleScroll(); scheduleHideControls(); });

    // Backup
    $('#set-font-up').addEventListener('click', () => { PREF.fontSize = Math.min(48, PREF.fontSize + 2); syncSettingsUI(); });
    $('#set-font-down').addEventListener('click', () => { PREF.fontSize = Math.max(12, PREF.fontSize - 2); syncSettingsUI(); });
    $$('#set-format .seg-btn').forEach(b =>
      b.addEventListener('click', () => { PREF.formatMode = b.dataset.mode; syncSettingsUI(); }));
    $('#btn-export').addEventListener('click', exportSongs);
    $('#btn-import').addEventListener('click', () => $('#import-file').click());
    $('#import-file').addEventListener('change', (e) => {
      if (e.target.files && e.target.files[0]) importSongs(e.target.files[0]);
      e.target.value = '';
    });

    // Generic modal close
    $$('[data-close-modal]').forEach(el =>
      el.addEventListener('click', () => closeModal(el.closest('.modal'))));

    // Escape closes modals / exits perform.
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        const openM = $$('.modal').find(m => !m.hidden);
        if (openM) { closeModal(openM); return; }
        if ($('#view-perform').classList.contains('active')) exitPerform();
      }
    });
  }

  /* ============================ BOOT =================================== */
  async function boot() {
    wire();
    try {
      await DB.ensureSeed();
      await loadSongs();
    } catch (e) {
      toast('Storage error: ' + e.message);
    }
    // Register service worker for offline use.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('service-worker.js').catch(() => {});
    }
  }

  document.addEventListener('DOMContentLoaded', boot);
})();
