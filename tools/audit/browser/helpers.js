// Page helpers for the browser scenarios (prepended to every scenario by cdp.mjs / bidi.mjs; runs in the page).
// ARGS: the runner's arguments for this run (window.__args); a demo from disk comes as window.__inject {name, b64}.
const S = ms => new Promise(r => setTimeout(r, ms));
const ARGS = window.__args || {};

/** the bytes of a demo: window.__inject (a file from disk) or demos/<name> on the site */
async function demoBytes(name) {
  if (window.__inject && (!name || name === window.__inject.name)) return Uint8Array.from(atob(window.__inject.b64), c => c.charCodeAt(0));
  return new Uint8Array(await (await fetch('demos/' + name)).arrayBuffer());
}

/** open a demo through the file input (as the user's file picker) -> {name, ok, ms} */
async function openDemo(name) {
  const bytes = await demoBytes(name);
  name = name || window.__inject.name;
  const inp = document.getElementById('file-input'); const dt = new DataTransfer(); dt.items.add(new File([bytes], name)); inp.files = dt.files;
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  const t0 = performance.now();
  while (!(window.cod4 && document.getElementById('file-name').textContent === name && (document.body.classList.contains('loaded') || !document.getElementById('error').hidden)) && performance.now() - t0 < 60000) await S(300);
  await S(800);
  return { name, ok: document.getElementById('error').hidden, ms: Math.round(performance.now() - t0) };
}

/** the 3D view, loaded (its world, its props - or 10 s without any - and the players' light grid) -> ms */
async function to3d() {
  const t0 = performance.now();
  if (!cod4.replay.views['3d'] || document.body.dataset.view !== '3d') document.querySelector('#view-toggle [data-view="3d"]').click();
  let tw = null;
  while (performance.now() - t0 < 180000) {
    const v = cod4.replay.views['3d'];
    // (a fixed 10 s after the world is there, for what loads after it: the models, their textures, the sounds - the
    // scenarios are written against this wait)
    if (v && v.world) { tw = tw || performance.now(); if (performance.now() - tw > 10000) break; }
    await S(200);
  }
  await S(2500);
  return Math.round(performance.now() - t0);
}

/** one 3D frame at demo time t, drawn now (the export's path: no HUD canvas) */
function frame3d(t) {
  const R = cod4.replay, v = R.views['3d'];
  R.pb.seek(t, 1); v.draw(t); v.t = t; v.exporting = true; v.renderFrame(0, 0, true); v.exporting = false;   // (draw: the players at t)
}

/** a frame through the view's own loop (the HUD canvas too) at demo time t */
async function frameLive(t, ms = 300) {
  const R = cod4.replay, v = R.views['3d'];
  R.pb.seek(t, 1); v.needsRender = true; await S(ms);
}

/** real input through the driver, in order (the browser's own mouse and keyboard: a real user activation, so the real
 *  fullscreen): {move: [x, y]}, {down: [x, y]}, {up: [x, y]}, {key: 'f' | ' ' | 'ArrowRight'}; for a suite with the
 *  driver option input */
async function realInput(...steps) {
  const id = window.__inputN = (window.__inputN || 0) + 1;
  (window.__inputQ = window.__inputQ || []).push({ id, steps });
  for (let i = 0; i < 400 && !(window.__inputDone && window.__inputDone[id]); i++) await S(25);
}

/** the export dialog: export the current view with its default settings (downloads suppressed) -> status text */
async function exportCurrent(setup) {
  window.__exportNoDownload = true;
  const R = cod4.replay;
  R.exportBtn.click(); await S(1800);
  const d = document.querySelector('.export-dlg');
  if (setup) await setup(d);
  [...d.querySelectorAll('button.tb.pri')].find(b => b.textContent.trim() === 'Export').click();
  const t1 = performance.now(); let st = '';
  while (performance.now() - t1 < 600000) { await S(1000); st = d.querySelector('.ex-status')?.textContent || ''; if (/^Saved |fail|could not|no video encoder/i.test(st)) break; }
  d.querySelector('.ex-close')?.click(); await S(400);
  return st.slice(0, 140);
}
