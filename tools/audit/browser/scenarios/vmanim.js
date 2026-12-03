// The first-person weapon is a function of the replay time: the same times asked in another order, after seeks and
// with a fresh animator give the same state (layers, offsets, crosshair); the recorder's animation runs are sane.
await openDemo(ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'], VM = v.viewmodel, M = R.match, out = { problems: [] }, bad = s => { if (out.problems.length < 8) out.problems.push(s); };
v.setMode('fp'); R.focus = null;
for (let i = 0; i < 300 && !(VM.table && VM.anim && VM.anim.rec && VM.anim.animsReady); i++) await S(100);
const A = VM.anim, W = A.rec.W, cl = W.client[Math.floor(W.t.length / 2)];
// every weapon and clip of the recorder loaded (as the video export waits for them)
await VM.preload(v.viewModelPairs([cl]));
const entryOf = n => VM.entry(n), clipInfo = n => VM.clipInfo(n);
const runs = A.recorderRuns(entryOf);
// the runs: starts in order, each between its first row and the row before it (on the times the rows are shown at)
let order = 0, outside = 0;
const RT = A.rowTimes();
for (let r = 1; r < runs.n; r++) {
  if (runs.how[r] && runs.start[r] < runs.start[r - 1]) order++;                 // (a first row after a gap can have begun before it)
  const i = runs.first[r];
  if (runs.how[r] && !(runs.start[r] >= RT[i - 1] - 0.01 && runs.start[r] <= RT[i] + 0.01)) outside++;
}
if (order) bad(order + ' run starts out of order');
if (outside) bad(outside + ' run starts outside the interval of their rows');
out.runs = runs.n; out.how = [0, 1, 2, 3].map(h => runs.how.reduce((n, x) => n + (x === h), 0));
// random times of the recorder's life (and some of another player), three passes
let seed = 4711; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const other = Object.keys(M.d.positions).map(Number).find(c => c !== cl && M.d.positions[c].t.length > 2000);
const times = [];
for (let k = 0; k < 600; k++) { const c = k % 4 === 3 && other != null ? other : cl, P = M.d.positions[c]; times.push([c, P.t[Math.floor(rnd() * P.t.length)] + Math.floor(rnd() * 50000) / 1000]); }
const snap = (anim, c, t) => {
  const s = M.sampleNow(c, t);
  if (!s) return 'none';
  const st = anim.state(c, t, s, entryOf, clipInfo);
  return JSON.stringify([st.weapon, st.layers.map(l => [l.clip, l.time, l.weight, !!l.override]), st.offset, st.ads, st.spread, st.knife, st.action, st.viewSway || 0]);
};
const a = times.map(([c, t]) => snap(A, c, t));
for (let k = 0; k < 12; k++) { R.seek(times[(k * 37) % times.length][1]); await S(60); }        // the view draws other times in between
const fresh = new A.constructor(M, A.anims); fresh.animsReady = A.animsReady;
const b = []; for (let k = times.length - 1; k >= 0; k--) b[k] = snap(fresh, times[k][0], times[k][1]);
const c3 = times.map(([c, t]) => snap(A, c, t));
let same = 0, shown = 0;
for (let k = 0; k < times.length; k++) { if (a[k] === b[k] && a[k] === c3[k]) same++; else if (out.problems.length < 3) bad('differs at ' + times[k][1] + ' (client ' + times[k][0] + ')'); if (a[k] !== 'none') shown++; }
out.same = same; out.shown = shown;
// a digest of the states (to compare browsers; the trigonometry may differ in the last bits)
let h = 0; for (const s of a) for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0;
out.digest = (h >>> 0).toString(16);
if (shown < 300) bad('only ' + shown + ' states with a weapon');
out.ok = !out.problems.length;
out.summary = `${runs.n} runs (starts: row ${out.how[0]}, weaponTime ${out.how[1]}, chained ${out.how[2]}, middle ${out.how[3]}), ${same} / ${times.length} times identical in three passes (${shown} with a weapon), digest ${out.digest}` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
