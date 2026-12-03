// Seeks and frames in first person with the player models (the driver's __alloc samples the allocations).
await openDemo(ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'], VM = v.viewmodel, rs = R.d.rounds.filter(r => r.kind === 'round');
for (let i = 0; i < 300 && !(VM.table && VM.anim && VM.anim.animsReady); i++) await S(100);
v.setPlayersMode('models'); v.setMode('fp'); R.seek(rs[2].start + 8000); await S(1500);
const pass = async () => {
  const a = [];
  for (let k = 0; k < 40; k++) { const r = rs[(k * 5) % rs.length], t = r.start + ((k * 7919) % 40000), t0 = performance.now(); R.seek(t); R.frame(t); v.renderFrame(0, 0, true); a.push(performance.now() - t0); await S(30); }
  return a.sort((x, y) => x - y);
};
const cold = await pass(), warm = await pass();
let t = rs[3].start + 15000; R.seek(t); await S(500);
if (window.__alloc) { window.__alloc('start'); await S(300); }
const fr = [];
for (let i = 0; i < 300; i++) { t += 16.67; const a = performance.now(); R.frame(t); v.renderFrame(1 / 60, 1 / 60, true); fr.push(performance.now() - a); }
if (window.__alloc) window.__alloc('stop');
await S(600);
fr.sort((a, b) => a - b);
const f = x => +x.toFixed(1);
return JSON.stringify({ ok: true, seek: { cold: f(cold[20]), warm: f(warm[20]), max: f(cold[39]) }, frame: { med: f(fr[150]), p95: f(fr[285]) },
  summary: `seek median ${f(cold[20])} ms cold, ${f(warm[20])} ms warm (max ${f(cold[39])}); frame median ${f(fr[150])} ms, p95 ${f(fr[285])} ms` });
