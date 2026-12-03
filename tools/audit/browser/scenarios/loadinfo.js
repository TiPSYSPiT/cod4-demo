// The loading info (index.html's boot script: the page's loading indicator; js/app/loadSteps.js: a demo's load steps).
//   - the page: every step of the indicator ends, in order, and it goes when the app is up (a page load in an iframe of this
//     page); a fast page never shows it (no flash)
//   - a small and a large demo by the file input (3D): every step in its order, the times adding up, the bar never going
//     back, the parse's progress seen, the panel over the view only after 150 ms and gone when done, "Loaded in" in the
//     info popover
//   - a demo by ?demo= (an iframe): the Download step with its bytes; loaded again: tagged "cache" exactly when Resource Timing
//     says its files came from the browser's cache (a server that allows caching: tools/bench/server.py)
//   - 2D: the Map image step instead of the 3D ones; 2D chosen while the 3D view loads: its steps "not shown"
//   - another demo opened while one is parsed: only the second one's steps; a broken file: the error, no steps left; Cancel
//     while parsing: the note, the start page, nothing shown later
// ARGS.demos: the small demo first; ARGS.large: the large one (default: the largest of ARGS.demos).
const out = { rows: {}, fails: [] };
const fail = (what, v) => { out.fails.push(what + (v === undefined ? '' : ': ' + JSON.stringify(v))); };
const D = ARGS.demos || [];
const small = D[0], large = ARGS.large || D[D.length - 1];
const ORDER_3D = ['read', 'parse', 'analyse', 'world', 'light', 'props', 'frame'];

/** a page of the viewer in an iframe (this origin: the same storage, cache) -> its window once `ready(w)` */
async function framePage(query, ready, ms = 90000) {
  const f = document.createElement('iframe');
  f.width = 1100; f.height = 720; f.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;border:0';
  f.src = 'index.html' + query;
  document.body.append(f);
  const t0 = performance.now();
  let w = null;
  while (performance.now() - t0 < ms) {
    await S(100);
    try { w = f.contentWindow; if (ready(w)) break; } catch (err) { /* loading */ }
  }
  return { f, w };
}
/** a track's steps -> [{k, start, end, ms, note, tag}] */
const stepsOf = T => [...T.steps].map(([k, s]) => ({ k, start: s.start, end: s.end, ms: s.end != null && s.start != null ? Math.round(s.end - s.start) : null, note: s.note, tag: s.tag }));
/** the checks of a finished 3D load */
function check3d(name, T, samples) {
  const st = stepsOf(T), by = Object.fromEntries(st.map(s => [s.k, s]));
  const row = { total: Math.round(T.total), steps: st.map(s => s.k + ' ' + (s.note || s.ms + ' ms') + (s.tag ? ' (' + s.tag + ')' : '')).join(', ') };
  if (!T.finished) fail(name + ': not finished', row);
  for (const s of st) if (s.end == null) fail(name + ': step not done', s.k);
  // (the chain of the load: each step starts when or after the one before it began, and ends after it began)
  for (let i = 1; i < ORDER_3D.length; i++) {
    const a = by[ORDER_3D[i - 1]], b = by[ORDER_3D[i]];
    if (a && b && !b.note && !a.note && b.start + 1 < a.start) fail(name + ': ' + b.k + ' began before ' + a.k);
  }
  if (by.frame && by.world && !by.world.note && by.frame.end < by.world.end) fail(name + ': first frame before the map');
  const last = Math.max(...st.map(s => s.end || 0));
  if (Math.abs(T.t0 + T.total - last) > 50) fail(name + ': the total is not the last step\'s end', { total: T.total, last: last - T.t0 });
  // the samples of the display while it loaded: the bar's share never goes back
  let prev = -1, back = 0, heads = new Set();
  for (const sm of samples) { if (sm.bar + 0.001 < prev) back++; prev = Math.max(prev, sm.bar); heads.add(sm.head.replace(/\d+/g, '#')); }
  row.samples = samples.length;
  row.heads = [...heads].slice(0, 12);
  if (back) fail(name + ': the bar went back', back);
  if (![...heads].some(h => /^Parsing the messages … #/.test(h))) fail(name + ': the parse\'s progress not seen', row.heads);
  return row;
}
/** watch the display (the progress area, then the panel over the view) until the load is done -> samples, panel timing */
async function watchLoad(start) {
  const samples = [], panel = { created: null, shown: null, gone: null };
  const mo = new MutationObserver(list => {
    for (const m of list) {
      for (const n of m.addedNodes) if (n.classList && n.classList.contains('load-panel')) panel.created = performance.now();
      if (m.type === 'attributes' && m.target.classList.contains('load-panel') && m.target.classList.contains('show') && panel.shown == null) panel.shown = performance.now();
      for (const n of m.removedNodes) if (n.classList && n.classList.contains('load-panel')) panel.gone = performance.now();
    }
  });
  mo.observe(document.getElementById('viewport'), { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  const t0 = performance.now(), before = window.cod4 && cod4.replay;
  start();
  while (performance.now() - t0 < 180000) {
    const box = document.querySelector('#viewport .load-panel') || (!document.getElementById('progress').hidden ? document.getElementById('progress') : null);
    if (box) {
      const fill = box.querySelector('.progress-fill'), m = /scaleX\(([\d.]+)\)/.exec(fill.style.transform);
      samples.push({ t: performance.now() - t0, bar: m ? +m[1] : 0, head: box.querySelector('.boot-now').textContent });
    }
    // (the demo shown before stays until this one is: its replay is not this load's)
    const R = window.cod4 && cod4.replay, T = R && R !== before && R.loadTrack;
    if (T && T.finished && (!document.querySelector('#viewport .load-panel') || panel.gone)) break;
    await S(40);
  }
  await S(400);
  mo.disconnect();
  return { samples, panel };
}

// ---- the page's loading indicator (a fresh page in an iframe)
{
  const { f, w } = await framePage('?view=2d', x => x.C4boot && x.C4boot.ready, 30000);
  const B = w && w.C4boot;
  if (!B || !B.ready) fail('page: the indicator did not finish', B && { failed: B.failed, end: B.end });
  else {
    const seq = ['page', 'parser', 'analysis', 'ui', 'app'];
    for (let i = 1; i < seq.length; i++) if (!(B.end[seq[i]] >= B.end[seq[i - 1]])) fail('page: ' + seq[i] + ' ended before ' + seq[i - 1]);
    const box = w.document.getElementById('boot');
    out.rows.page = { total: Math.round(B.total), summary: B.summary, files: B.files, kB: Math.round(B.kB), shown: box.classList.contains('show'), hidden: box.hidden };
    if (B.failed || B.missing.length) fail('page: failed / missing', { failed: B.failed, missing: B.missing });
    if (B.total < 140 && box.classList.contains('show')) fail('page: a fast load showed the indicator (flash)');
    await S(400);
    if (!box.hidden) fail('page: the indicator still there');
  }
  f.remove();
}

// ---- a small and a large demo by the file input, in 3D
localStorage.setItem('cod4demo.view2', '3d');
for (const [label, name] of [['small', small], ['large', large]]) {
  if (!name) continue;
  const bytes = await demoBytes(name);
  const { samples, panel } = await watchLoad(() => {
    const inp = document.getElementById('file-input'), dt = new DataTransfer();
    dt.items.add(new File([bytes], name)); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const T = cod4.replay && cod4.replay.loadTrack;
  if (!T) { fail(label + ': no load steps'); continue; }
  const row = check3d(label, T, samples);
  row.MB = +(bytes.length / 1e6).toFixed(1);
  row.panel = { shownAfter: panel.shown != null && panel.created != null ? Math.round(panel.shown - panel.created) : null, gone: panel.gone != null };
  if (panel.shown != null && panel.shown - panel.created < 140) fail(label + ': the panel showed before 150 ms');
  if (document.querySelector('#viewport .load-panel')) fail(label + ': the panel still there');
  // the info popover: "Loaded in"
  const info = [...document.querySelectorAll('#rail button')].find(b => b.title === 'Match info');
  info.click(); await S(200);
  const pop = document.querySelector('.pop-info');
  row.info = pop ? (pop.textContent.match(/Loaded in [\d.]+ m?s/) || [''])[0] : '';
  if (!row.info) fail(label + ': no "Loaded in" in the info popover');
  document.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  out.rows[label] = row;
}

// ---- 2D chosen while the 3D view loads: its steps "not shown"; a demo that opens in 2D: the Map image step
{
  const bytes = await demoBytes(small), before = window.cod4 && cod4.replay;
  const inp = document.getElementById('file-input'), dt = new DataTransfer();
  dt.items.add(new File([bytes], small)); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  let t0 = performance.now();
  while (!(window.cod4 && cod4.replay && cod4.replay !== before && cod4.replay.loadTrack && cod4.replay.views['3d']) && performance.now() - t0 < 60000) await S(20);
  document.querySelector('#view-toggle [data-view="2d"]').click();
  await S(300);
  const T = cod4.replay.loadTrack, st = stepsOf(T);
  out.rows.to2d = st.filter(s => s.note).map(s => s.k + ': ' + s.note).join(', ');
  if (!T.finished || !st.some(s => s.note === 'not shown')) fail('2D during the 3D load: the 3D steps not "not shown"', out.rows.to2d);
  // (the choice is remembered: the next demo opens in 2D)
  await openDemo(small);
  const T2 = cod4.replay.loadTrack, s2 = stepsOf(T2);
  out.rows.open2d = s2.map(s => s.k + ' ' + (s.note || s.ms + ' ms') + (s.tag ? ' (' + s.tag + ')' : '')).join(', ');
  if (!s2.some(s => s.k === 'image') || s2.some(s => s.k === 'world')) fail('2D: not the Map image step', out.rows.open2d);
  t0 = performance.now();
  while (!T2.finished && performance.now() - t0 < 20000) await S(100);
  if (!T2.finished) fail('2D: not finished');
  document.querySelector('#view-toggle [data-view="3d"]').click(); await S(500);
  localStorage.setItem('cod4demo.view2', '3d');
}

// ---- another demo while one is parsed: only the second's steps
{
  const a = await demoBytes(large), b = await demoBytes(small);
  const open = (bytes, name) => { const inp = document.getElementById('file-input'), dt = new DataTransfer(); dt.items.add(new File([bytes], name)); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true })); };
  open(a, large);
  let t0 = performance.now();
  while (!/Parsing the messages … \d/.test(document.getElementById('progress-label').textContent) && performance.now() - t0 < 30000) await S(10);
  const before = window.cod4 && cod4.replay;
  open(b, small);
  t0 = performance.now();
  while (!(window.cod4 && cod4.replay && cod4.replay !== before && cod4.replay.loadTrack && cod4.replay.loadTrack.finished) && performance.now() - t0 < 120000) await S(100);
  await S(1500);
  const name = document.getElementById('file-name').textContent;
  out.rows.switch = { shown: name, panels: document.querySelectorAll('#viewport .load-panel').length, steps: document.getElementById('progress-steps').childElementCount };
  if (name !== small) fail('another demo: not the second one shown', name);
  if (document.querySelectorAll('#viewport .load-panel').length) fail('another demo: a panel left');
}

// ---- a broken file: the error, no steps left
{
  const junk = new Uint8Array(300000); for (let i = 0; i < junk.length; i++) junk[i] = (i * 2654435761) >>> 24;
  const inp = document.getElementById('file-input'), dt = new DataTransfer();
  dt.items.add(new File([junk], 'broken.dm_1')); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  const t0 = performance.now();
  while (document.getElementById('error').hidden && performance.now() - t0 < 20000) await S(50);
  const err = document.getElementById('error');
  out.rows.broken = { error: err.hidden ? null : err.textContent.slice(0, 90), progress: !document.getElementById('progress').hidden, cancel: !document.getElementById('progress-cancel').hidden };
  if (err.hidden) fail('broken file: no error shown');
  if (!document.getElementById('progress').hidden || !document.getElementById('progress-cancel').hidden) fail('broken file: the progress area left', out.rows.broken);
}

// ---- Cancel while parsing: the note, the start page, nothing shown later
{
  const bytes = await demoBytes(large);
  const inp = document.getElementById('file-input'), dt = new DataTransfer();
  dt.items.add(new File([bytes], large)); inp.files = dt.files; inp.dispatchEvent(new Event('change', { bubbles: true }));
  let t0 = performance.now();
  while (!/Parsing the messages … \d/.test(document.getElementById('progress-label').textContent) && performance.now() - t0 < 30000) await S(10);
  const cancel = document.getElementById('progress-cancel');
  const visible = !cancel.hidden;
  cancel.click();
  await S(4000);
  const err = document.getElementById('error');
  out.rows.cancel = { button: visible, note: err.hidden ? null : err.textContent.slice(0, 80), note2: err.classList.contains('banner-note'), dropzone: !document.getElementById('dropzone').hidden,
    loaded: document.body.classList.contains('loaded') };
  if (!visible) fail('Cancel: no button while parsing');
  if (err.hidden || !/cancelled/.test(err.textContent) || document.getElementById('dropzone').hidden) fail('Cancel: no note, or not the start page', out.rows.cancel);
  if (document.body.classList.contains('loaded') || !document.getElementById('viewer').hidden) fail('Cancel: the demo was shown anyway');
}

// ---- ?demo= (an iframe): the Download step; loaded again: "cache" exactly when its files came from the cache
for (const pass of ['first', 'again']) {
  const { f, w } = await framePage('?view=3d&demo=demos/' + encodeURIComponent(small), x => x.cod4 && x.cod4.replay && x.cod4.replay.loadTrack && x.cod4.replay.loadTrack.finished, 120000);
  const T = w && w.cod4 && w.cod4.replay && w.cod4.replay.loadTrack;
  if (!T || !T.finished) { fail('?demo= ' + pass + ': not finished'); f.remove(); continue; }
  const st = stepsOf(T), by = Object.fromEntries(st.map(s => [s.k, s]));
  const entries = re => w.performance.getEntriesByType('resource').filter(e => re.test(e.name)).map(e => ({ t: e.transferSize, enc: e.encodedBodySize }));
  const dl = entries(/\/demos\/[^/]+\.dm_1$/i), world = entries(/\/maps3d\/[^/]+\/world\.(json|bin)/);
  const cached = es => es.length > 0 && es.every(e => e.enc > 0 && e.t < e.enc);
  out.rows['link_' + pass] = { download: by.download && (by.download.ms + ' ms' + (by.download.tag ? ' (' + by.download.tag + ')' : '')), world: by.world && (by.world.ms + ' ms' + (by.world.tag ? ' (' + by.world.tag + ')' : '')),
    dlCached: cached(dl), worldCached: cached(world), total: Math.round(T.total) };
  if (!by.download) fail('?demo=: no Download step');
  else if ((by.download.tag === 'cache') !== cached(dl)) fail('?demo= ' + pass + ': the Download step\'s "cache" does not match Resource Timing', out.rows['link_' + pass]);
  if (by.world && world.length && (by.world.tag === 'cache') !== cached(world)) fail('?demo= ' + pass + ': the Map geometry step\'s "cache" does not match Resource Timing', out.rows['link_' + pass]);
  f.remove();
  await S(500);
}

out.ok = !out.fails.length;
const r = out.rows;
out.summary = (out.ok ? '' : 'FAILED: ' + out.fails.slice(0, 6).join('; ') + ' | ') +
  'page ' + JSON.stringify(r.page) + '; small ' + JSON.stringify(r.small) + '; large ' + JSON.stringify(r.large) + '; 2D during 3D: ' + r.to2d + '; opens in 2D: ' + r.open2d +
  '; switch ' + JSON.stringify(r.switch) + '; broken ' + JSON.stringify(r.broken) + '; cancel ' + JSON.stringify(r.cancel) + '; ?demo= ' + JSON.stringify(r.link_first) + ' then ' + JSON.stringify(r.link_again);
return JSON.stringify(out);
