// The recorder's own track (build.js recorderTrack) in the browser: the parsed data after the worker's transfer, the JSON export's hash, the
// worker's analysis time (new workers), and the first-person camera as a function of the time (two orders, the same poses).
const out = { problems: [] }, bad = s => { if (out.problems.length < 8) out.problems.push(s); };
const name = ARGS.demos[0], bytes = await demoBytes(name);
const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
// the worker as the app runs it (three new workers; the minimum)
const runs = [];
for (let k = 0; k < 3; k++) {
  const w = C4.createParserWorker(), copy = bytes.slice().buffer, t0 = performance.now();
  const data = await new Promise((res, rej) => { w.onmessage = e => { if (e.data.type === 'done') res(e.data.data); if (e.data.type === 'error') rej(new Error(e.data.message)); }; w.postMessage({ buffer: copy, fileInfo: { name, size: bytes.length } }, [copy]); });
  runs.push(Math.round(performance.now() - t0)); w.terminate();
  if (k === 0) {
    const P = data.positions[data.meta.povClient], A = P && P.archive;
    out.archive = A ? A.t.length : 0; out.snap = !!(P && P.snap);
    if (A && !(A.t instanceof Float64Array && A.x instanceof Float32Array && A.link instanceof Uint8Array && A.x.length === A.t.length)) bad('archive columns');
    out.exportSha = await hex(new TextEncoder().encode(JSON.stringify(Object.assign({}, data, { positions: '(omitted)' }), null, 1)));
  }
}
out.workerMs = Math.min(...runs);
const o = await openDemo(name); if (!o.ok) bad('demo did not open');
await to3d();
const R = cod4.replay, v = R.views['3d'], d = R.d, pov = d.meta.povClient, W = d.psWeapon;
v.setMode('fp'); R.focus = null;
// a second of the recorder running (his player state's speed), every 4 ms: forward, then backward
let t0 = null;
for (let i = 40; i + 40 < W.t.length && t0 == null; i++) { let ok = W.client[i] === pov; for (let k = 0; ok && k < 24; k++) ok = W.client[i + k] === pov && Math.hypot(W.vx[i + k], W.vy[i + k]) > 150 && W.t[i + k] - W.t[i] === 50 * k; if (ok && d.rounds.some(r => r.kind === 'round' && W.t[i] > r.start + 2000 && W.t[i] < r.end - 3000)) t0 = W.t[i]; }
if (t0 == null) bad('no running second');
const pose = t => { frame3d(t); const c = v.camera; c.updateMatrixWorld(); return Array.from(c.matrixWorld.elements).join(','); };
const times = []; for (let t = t0; t <= t0 + 1000; t += 4) times.push(t);
const fwd = times.map(pose), rev = times.slice().reverse().map(pose).reverse();
out.poseDiff = fwd.filter((p, i) => p !== rev[i]).length;
if (out.poseDiff) bad('the camera pose depends on the order: ' + out.poseDiff + ' of ' + times.length);
if (fwd.some(p => /NaN/.test(p))) bad('NaN in a camera pose');
// the camera's travel per 4 ms over that second: the spread of the steps (a stutter shows as a large spread)
const pos = times.map(t => { const s = R.match.sampleAt(pov, t); return s ? [s.x, s.y] : null; }), steps = [];
for (let i = 1; i < pos.length; i++) if (pos[i] && pos[i - 1]) steps.push(Math.hypot(pos[i][0] - pos[i - 1][0], pos[i][1] - pos[i - 1][1]));
const avg = steps.reduce((a, b) => a + b, 0) / steps.length;
out.stepSpread = +(Math.sqrt(steps.reduce((a, b) => a + (b - avg) ** 2, 0) / steps.length) / avg).toFixed(4);
out.ok = !out.problems.length;
out.summary = `frames ${out.archive}, snap ${out.snap}, export ${out.exportSha}, worker ${out.workerMs} ms (${runs.join(' ')}), fp camera ${times.length} poses forward = backward: ${!out.poseDiff}, step spread ${out.stepSpread}` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
