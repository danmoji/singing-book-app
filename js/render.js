/* =============================================================================
 * render.js — turns bracket-markup lyrics into aligned chord-above-lyric HTML.
 * Exposes: window.Render
 * ============================================================================= */
(function () {
  'use strict';

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  // Split a single lyric line into chunks: [{ chord, text }, ...].
  // Leading text before the first chord gets an empty chord.
  function parseLine(line) {
    const chunks = [];
    const re = /\[([^\]]*)\]/g;
    let last = 0, m;

    while ((m = re.exec(line)) !== null) {
      const between = line.slice(last, m.index);
      if (chunks.length === 0) {
        // Text before the very first chord becomes a chord-less chunk.
        if (between) chunks.push({ chord: '', text: between });
      } else {
        // Text after a chord belongs to that (previous) chord's chunk.
        chunks[chunks.length - 1].text += between;
      }
      chunks.push({ chord: m[1].trim(), text: '' });
      last = re.lastIndex;
    }
    const tail = line.slice(last);
    if (chunks.length === 0) {
      chunks.push({ chord: '', text: line });
    } else {
      chunks[chunks.length - 1].text += tail;
    }
    return chunks;
  }

  /**
   * Render raw lyrics to HTML with chords above syllables.
   * @param {string} lyricsRaw
   * @param {number} semitones  transposition offset to apply to chord names
   * @param {boolean} tappable  wrap chords in tappable buttons (detail view)
   * @param {boolean} hideChords  when truthy, render lyric-only (no chord rows)
   */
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

      if (!hasChords) {
        html += '<div class="ln lyric-only">' + esc(line) + '</div>';
        continue;
      }

      let row = '<div class="ln chordline">';
      for (const ch of chunks) {
        let chordName = ch.chord;
        let chordHtml = '&nbsp;';
        if (chordName) {
          const shown = window.Chords.transposeChord(chordName, semitones);
          if (tappable) {
            chordHtml = '<button type="button" class="chord tap" data-chord="' +
              esc(shown) + '">' + esc(shown) + '</button>';
          } else {
            chordHtml = '<span class="chord">' + esc(shown) + '</span>';
          }
        }
        const text = ch.text.length ? esc(ch.text) : '&nbsp;';
        // Trailing zero-width space gives inline flow (Fit mode) a break
        // opportunity between chunks; invisible in the flex layout.
        row += '<span class="chunk"><span class="chrow">' + chordHtml +
               '</span><span class="lyric">' + text + '</span></span>&#8203;';
      }
      row += '</div>';
      html += row;
    }
    return html;
  }

  window.Render = { render };
})();
