// Stair smoothing: steps found, the offset continuous, within cg_viewZSmoothingMax, the same after a seek.
await openDemo(ARGS.demos[1] || ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'], VM = v.viewmodel, out = { problems: [] }, bad = s => { if (out.problems.length < 8) out.problems.push(s); };
for (let i = 0; i < 300 && !(VM.anim && VM.anim.rec); i++) await S(100);
const A = VM.anim, W = A.rec.W, cl = W.client[Math.floor(W.t.length / 2)], St = A.stepsOf(cl);
out.steps = St.t.length;
if (St.t.length < 10) bad('steps ' + St.t.length);
let max = 0, jump = 0, prev = null;
for (let i = 0; i < St.t.length; i += 7) for (let t = St.from[i] - 40; t < St.t[i] + 140; t += 4) {
  const o = A.stepOffset(cl, t), m = R.match.sampleAt(cl, t);
  max = Math.max(max, Math.abs(o));
  // (the eye's height, not the offset alone: with the recorder's own frames a step is 8 ms of the track, and the offset takes it back as fast)
  if (prev && m && prev.m && prev.t === t - 4 && Math.abs(o) < 15.9 && Math.abs(prev.o) < 15.9) jump = Math.max(jump, Math.abs(m.z + o - prev.z - prev.o));
  prev = { t, o, m, z: m ? m.z : 0 };
}
out.max = +max.toFixed(2); out.maxPerStep = +jump.toFixed(2);
if (max > 16.001) bad('offset ' + max);
if (jump > 5) bad('eye jumps ' + jump);       // (a step of 18 units spread over 100 ms: 0.72 per 4 ms, plus the eye's own rise on the track)
const t0 = St.t[0] + 30, a = A.stepOffset(cl, t0);
R.seek(t0 + 5000); await S(100);
if (A.stepOffset(cl, t0) !== a) bad('depends on the seek');
// how even the eye climbs on the densest stairs: the frames' height change (60 fps), its spread with and without the smoothing
let best = 0, bi = 0;
for (let i = 0, j = 0; i < St.t.length; i++) { while (St.t[i] - St.t[j] > 1000) j++; if (i - j > best) { best = i - j; bi = j; } }
const spread = on => { const a = []; let p = null; for (let t = St.t[bi]; t < St.t[bi] + 1000; t += 16.67) { const m = R.match.sampleAt(cl, t); if (!m) continue; const z = m.z + (on ? A.stepOffset(cl, t) : 0); if (p != null) a.push(z - p); p = z; } const avg = a.reduce((x, y) => x + y, 0) / a.length; return +Math.sqrt(a.reduce((x, y) => x + (y - avg) ** 2, 0) / a.length).toFixed(2); };
out.frameSpread = { before: spread(false), after: spread(true) };
if (out.frameSpread.after >= out.frameSpread.before) bad('no smoother: ' + JSON.stringify(out.frameSpread));
out.ok = !out.problems.length;
out.summary = `${out.steps} steps, offset at most ${out.max}, the eye at most ${out.maxPerStep} per 4 ms, frame height spread ${out.frameSpread.before} -> ${out.frameSpread.after} units` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
