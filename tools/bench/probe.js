/* Benchmark probe: injected into every page before its own scripts (Page.addScriptToEvaluateOnNewDocument,
 * tools/bench/bench.py). It only watches - it changes nothing in the app: long tasks, paints, the moment the page is
 * usable (main.js init: the icons of the static buttons are in), and per animation frame the app's state (demo shown,
 * 3D view made, map loaded, first 3D frame) and the main thread's JS heap. Results: window.__bench. */
(() => {
  'use strict';
  const B = window.__bench = { marks: {}, longtasks: [], heapPeak: 0, heapSamples: 0, frames: null };
  const now = () => performance.now();
  const mark = (k, t = now()) => { if (B.marks[k] == null) B.marks[k] = t; };
  try {
    new PerformanceObserver(l => { for (const e of l.getEntries()) B.longtasks.push([Math.round(e.startTime), Math.round(e.duration)]); })
      .observe({ type: 'longtask', buffered: true });
  } catch (e) { /* not supported */ }
  try {
    new PerformanceObserver(l => { for (const e of l.getEntries()) mark(e.name, e.startTime); }).observe({ type: 'paint', buffered: true });
  } catch (e) { /* not supported */ }
  try {
    new PerformanceObserver(l => { const e = l.getEntries().pop(); if (e) B.marks.lcp = e.startTime; }).observe({ type: 'largest-contentful-paint', buffered: true });
  } catch (e) { /* not supported */ }
  document.addEventListener('DOMContentLoaded', () => mark('dcl'));
  window.addEventListener('load', () => mark('load'));
  // usable: main.js init() put the icons into the static buttons (the drop zone and the file input are wired then)
  const usable = () => { const b = document.getElementById('details-btn'); return b && b.querySelector('svg'); };
  const mo = new MutationObserver(() => { if (usable()) { mark('usable'); mo.disconnect(); } });
  document.addEventListener('DOMContentLoaded', () => { if (usable()) mark('usable'); else mo.observe(document.body, { childList: true, subtree: true }); });
  // the moment a demo file is chosen (the file inputs' change event, before the app's own listener)
  document.addEventListener('change', e => { if (e.target && e.target.type === 'file') { B.marks.file = now(); } }, true);
  // every animation frame's interval (main-thread stalls show as long intervals)
  B.ft = [];
  let lastT = null;
  // the app's state per frame
  const tick = () => {
    if (B.quiet) { lastT = null; requestAnimationFrame(tick); return; }     // (the idle measurement: the probe itself costs nothing)
    const t = now();
    if (lastT != null && B.ft.length < 200000) B.ft.push([Math.round(t), +(t - lastT).toFixed(2)]);
    lastT = t;
    if (performance.memory) { const h = performance.memory.usedJSHeapSize; if (h > B.heapPeak) B.heapPeak = h; B.heapSamples++; }
    const prog = document.getElementById('progress');
    if (prog && !prog.hidden) mark('progress');
    const c = window.cod4;
    if (c && c.replay) {
      mark('shown');
      const R = c.replay, v2 = R.views['2d'], v3 = R.views['3d'];
      if (v2 && R.view === v2) mark('view2d');
      if (v3) {
        mark('view3d');
        if (v3.world) mark('world');
        if (v3.world && v3.renderer && v3.renderer.info.render.frame > 0) {
          // (the first frame drawn after the map's geometry is in)
          if (B.frameAtWorld == null) B.frameAtWorld = v3.renderer.info.render.frame;
          else if (v3.renderer.info.render.frame > B.frameAtWorld) mark('first3d');
        }
        if (v3.world && v3.world.props) mark('props');
        if (v3.fx) mark('fx');
        if (v3.actors && v3.actors.animReady) mark('anims');
        if (v3.feedAssets) mark('feed');
        if (v3.sky) mark('sky');
      }
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  B.reset = () => { B.marks = {}; B.longtasks = []; B.heapPeak = 0; B.heapSamples = 0; B.frameAtWorld = null; B.ft = []; };
})();
