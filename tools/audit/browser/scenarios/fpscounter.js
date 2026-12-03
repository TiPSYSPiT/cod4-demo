// The FPS counter (js/app/fps.js; Layers popover, Viewer: FPS counter): off by default and its module not loaded; switched on
// by its checkbox - remembered, shown over the view under the fullscreen toggle, clear of the panels; the text while the view
// plays ("144 FPS · 6.9 ms · max 9 ms") in 3D and 2D against what the page itself measures over the same time (its frames by
// requestAnimationFrame: the counter's frames can be fewer, never more), "idle" for a paused view that draws nothing; a hidden
// page stops it, and the first reading after it comes back is not low; the export's frames not counted; kept over a page
// load (an iframe of this page: the same storage), off after Reset to defaults and by its checkbox.
const out = { rows: {}, fails: [] };
const fail = (what, v) => { out.fails.push(what + (v === undefined ? '' : ': ' + JSON.stringify(v))); };
const RX = /^(\d+) FPS · (\d+\.\d) ms(?: · max (\d+) ms)?$/;
const KEY = 'cod4demo.fps';
const fpsNode = () => document.querySelector('#viewport .fps');
const loaded = () => performance.getEntriesByType('resource').some(e => /\/js\/app\/fps\.js(\?|$)/.test(e.name));
const layersBox = () => {
  const btn = [...document.querySelectorAll('#rail button')].find(b => b.title === 'Layers');
  btn.click();
  const row = [...document.querySelectorAll('.pop-layers label.sw')].find(l => /FPS counter/.test(l.textContent));
  return { btn, box: row && row.querySelector('input') };
};
const closePops = () => document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
const rect = n => { const r = n.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; };
const overlap = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
/** the counter's readings over `ms`, each against what the page saw in exactly that reading's window: the animation frames
 *  (requestAnimationFrame here) and the frames the view drew (Replay.countFrame, recorded) - the counter's own windows are
 *  the times between its ticks. -> {readings: [{text, fps, page: {raf, drawn}}], worst: the largest difference to the frames
 *  drawn, in frames per window} */
async function reading(ms = 3000) {
  const R = cod4.replay, meter = C4.app.fps.meter;
  const rafs = [], drawn = [], ticks = [];
  let run = true;
  requestAnimationFrame(function k(t) { if (run) { rafs.push(performance.now()); requestAnimationFrame(k); } });
  const count = R.countFrame, tick = meter.tick;
  R.countFrame = function (...a) { drawn.push(performance.now()); return count.apply(this, a); };
  meter.tick = function () { const t0 = this.t0; tick.call(this); ticks.push({ t0, t1: this.t0, text: this.text }); };
  await S(ms);
  run = false;
  R.countFrame = count;
  meter.tick = tick;
  const inW = (a, w) => a.filter(t => t > w.t0 && t <= w.t1).length;
  const readings = ticks.slice(1).map(w => {
    const m = RX.exec(w.text), dt = w.t1 - w.t0;
    return { text: w.text, fps: m ? +m[1] : null, page: { raf: Math.round(inW(rafs, w) * 1000 / dt), drawn: Math.round(inW(drawn, w) * 1000 / dt) }, frames: inW(drawn, w), dt };
  });
  // (a frame at the window's edge may fall on either side: one frame per window is the counter's resolution)
  const worst = Math.max(0, ...readings.map(r => (r.fps == null ? 99 : Math.abs(r.fps - r.page.drawn) * r.dt / 1000)));
  return { readings, worst: +worst.toFixed(2), text: readings.length ? readings[readings.length - 1].text : fpsNode().textContent };
}

localStorage.removeItem(KEY);
let o = await openDemo((ARGS.demos || [])[0]);
if (!o.ok) fail('demo not opened');
else {
  await to3d();
  const R = cod4.replay, v = R.views['3d'];
  // off by default, its module not loaded
  out.rows.default = { node: !!fpsNode(), module: loaded(), stored: localStorage.getItem(KEY) };
  if ((fpsNode() && !fpsNode().hidden) || loaded()) fail('on or loaded by default', out.rows.default);
  let { box } = layersBox();
  if (!box) fail('no FPS counter checkbox in the Layers popover');
  else {
    if (box.checked) fail('the checkbox on by default');
    box.click(); await S(800);
    closePops();
    out.rows.on = { stored: localStorage.getItem(KEY), node: !!fpsNode(), module: loaded() };
    if (localStorage.getItem(KEY) !== 'on') fail('not stored', localStorage.getItem(KEY));
    if (!fpsNode() || fpsNode().hidden) fail('not shown after the checkbox');
    // where: under the fullscreen toggle, clear of the panels
    const n = fpsNode(), fs = document.getElementById('fs-btn');
    if (n && fs && !fs.hidden) {
      const a = rect(n), f = rect(fs);
      out.rows.place = { fps: a, fs: f };
      if (a.t < f.b - 1 || Math.abs(a.r - f.r) > 2) fail('not under the fullscreen toggle', out.rows.place);
      for (const id of ['overview', 'drawer', 'rail', 'controls']) { const e = document.getElementById(id); if (e && !e.hidden && overlap(a, rect(e))) fail('over the ' + id); }
    }
    // 3D playing (first person: a frame every animation frame), then paused
    R.seek(R.d.rounds.filter(r => r.kind === 'round')[0].start + 15000);
    R.pb.speed = 1;
    if (!R.pb.playing) R.pb.toggle();
    await S(1200);
    const p3 = await reading();
    out.rows.play3d = { last: p3.text, worst: p3.worst, readings: p3.readings.map(r => r.fps + '/' + r.page.drawn + '/' + r.page.raf).join(' ') };
    const check = (what, rd) => {
      if (!rd.readings.length) { fail(what + ': no reading'); return; }
      for (const r of rd.readings) {
        const m = RX.exec(r.text);
        if (!m) { fail(what + ': not "N FPS · x ms · max y ms"', r.text); return; }
        const fps = +m[1], ms = +m[2], max = m[3] != null ? +m[3] : null;
        if (fps > r.page.raf + 2 * 1000 / r.dt + 1) fail(what + ': more frames than animation frames', r);
        if (Math.abs(ms - 1000 / fps) > 1000 / fps * 0.1 + 0.2) fail(what + ': the mean time does not match the rate', r.text);
        if (max != null && max + 1 < ms) fail(what + ': the longest gap shorter than the mean', r.text);
      }
      if (rd.worst > 1.01) fail(what + ': a reading differs from the frames drawn in its window by more than one frame', rd.readings);
    };
    check('3D', p3);
    R.pb.toggle();
    await S(1800);
    out.rows.paused3d = fpsNode().textContent;
    if (fpsNode().textContent !== 'idle') fail('3D paused: not idle', fpsNode().textContent);
    // a hidden page: the timer stops; back, the first window starts then
    const meter = C4.app.fps.meter;
    const hide = h => { Object.defineProperty(document, 'hidden', { configurable: true, get: () => h }); document.dispatchEvent(new Event('visibilitychange')); };
    if (!R.pb.playing) R.pb.toggle();
    await S(600);
    hide(true);
    const stopped = meter.timer === 0;
    await S(1500);
    hide(false);
    delete document.hidden;
    const restarted = meter.timer !== 0, back = performance.now() - meter.t0;
    // (the first window after the page came back: it starts then, so its reading is the frames drawn in it - not divided by
    // the hidden time)
    const after = await reading(1200);
    out.rows.hidden = { stopped, restarted, windowAfterReturnMs: Math.round(back), first: after.readings.length ? after.readings[0].text + ' (drawn ' + after.readings[0].page.drawn + ')' : null };
    if (!stopped || !restarted || back > 50) fail('hidden page: the timer not stopped / restarted', out.rows.hidden);
    check('after the page came back', after);
    // the export's frames are not counted (exportVideo3d.js: view.exporting, renderFrame forced)
    R.pb.toggle();
    await S(300);
    const fe = R.frames;
    v.exporting = true;
    for (let k = 0; k < 5; k++) { v.renderFrame(0, 0, true); await new Promise(r => requestAnimationFrame(r)); }
    v.exporting = false;
    out.rows.exportFrames = R.frames - fe;
    if (R.frames !== fe) fail('export frames counted', R.frames - fe);
    // 2D playing
    document.querySelector('#view-toggle [data-view="2d"]').click(); await S(600);
    if (!R.pb.playing) R.pb.toggle();
    await S(1000);
    const p2 = await reading();
    out.rows.play2d = { last: p2.text, worst: p2.worst, readings: p2.readings.map(r => r.fps + '/' + r.page.drawn + '/' + r.page.raf).join(' ') };
    check('2D', p2);
    R.pb.toggle();
    await S(1800);
    out.rows.paused2d = fpsNode().textContent;
    if (fpsNode().textContent !== 'idle') fail('2D paused: not idle', fpsNode().textContent);
    document.querySelector('#view-toggle [data-view="3d"]').click(); await S(800);
    // kept over a page load: an iframe of this page (the same storage) shows it on with the checkbox on
    const f = document.createElement('iframe');
    f.width = 1100; f.height = 720; f.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;border:0';
    f.src = 'index.html?view=2d&demo=demos/' + encodeURIComponent((ARGS.demos || [])[0]);
    document.body.append(f);
    const t0 = performance.now();
    let w = null;
    while (performance.now() - t0 < 60000) { await S(300); w = f.contentWindow; try { if (w.cod4 && w.C4.app.fps.meter && w.C4.app.fps.box) break; } catch (err) { /* loading */ } }
    try {
      const fn = w.document.querySelector('#viewport .fps');
      out.rows.reload = { on: w.C4.app.fps.on, box: w.C4.app.fps.box.checked, shown: !!fn && !fn.hidden };
      if (!out.rows.reload.on || !out.rows.reload.box || !out.rows.reload.shown) fail('not kept over a page load', out.rows.reload);
    } catch (err) { fail('page load: ' + err.message); }
    f.remove();
    // Reset to defaults (the 3D Display popover): off, unchecked, forgotten
    R.views['3d'].resetDefaults(); await S(300);
    out.rows.reset = { on: C4.app.fps.on, box: C4.app.fps.box.checked, stored: localStorage.getItem(KEY), shown: !!fpsNode() && !fpsNode().hidden };
    if (out.rows.reset.on || out.rows.reset.box || out.rows.reset.stored != null || out.rows.reset.shown) fail('Reset to defaults did not switch it off', out.rows.reset);
    // on again, then off by the checkbox: stored 'off'
    ({ box } = layersBox());
    box.click(); await S(300); box.click(); await S(300);
    closePops();
    out.rows.off = { stored: localStorage.getItem(KEY), shown: !!fpsNode() && !fpsNode().hidden };
    if (out.rows.off.stored !== 'off' || out.rows.off.shown) fail('the checkbox did not switch it off', out.rows.off);
  }
}
localStorage.removeItem(KEY);
out.ok = !out.fails.length;
const r = out.rows;
out.summary = (out.ok ? '' : 'FAILED: ' + out.fails.slice(0, 6).join('; ') + ' | ') +
  '3D playing "' + (r.play3d && r.play3d.last) + '" (readings counter/drawn/rAF per s: ' + (r.play3d && r.play3d.readings) + '; worst ' + (r.play3d && r.play3d.worst) + ' frames), paused ' + r.paused3d +
  '; 2D "' + (r.play2d && r.play2d.last) + '" (' + (r.play2d && r.play2d.readings) + '; worst ' + (r.play2d && r.play2d.worst) + '), paused ' + r.paused2d +
  '; hidden page: ' + JSON.stringify(r.hidden) + '; export frames ' + r.exportFrames + '; reload ' + JSON.stringify(r.reload) + '; reset ' + JSON.stringify(r.reset);
return JSON.stringify(out);
