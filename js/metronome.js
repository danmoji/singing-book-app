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
