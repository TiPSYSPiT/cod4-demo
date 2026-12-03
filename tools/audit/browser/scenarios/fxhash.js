// The effects' output as hashes (a change to fx.js must draw the same): at fixed moments the sprites' vertex data - compare two runs.
await openDemo(ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'];
for (let i = 0; i < 300 && !v.fx; i++) await S(100);
await S(4000);
const fx = v.fx, rs = R.d.rounds.filter(r => r.kind === 'round'), hashes = [];
v.setMode('fp');
for (let k = 0; k < 24; k++) {
  const r = rs[(k * 3) % rs.length], t = r.start + 5000 + (k * 4931) % 50000;
  R.seek(t); R.frame(t); v.renderFrame(0, 0, true); v.renderFrame(0, 0, true);
  let h = 0, n = 0;
  for (const b of fx.batches.values()) {
    const g = b.mesh.geometry;
    if (!b.mesh.visible || !g.attributes.position) continue;
    const c = g.drawRange.count / 6 * 4;
    n += c;
    for (const nm of ['position', 'uv', 'color']) { const A = g.attributes[nm], a = A.array; for (let i = 0; i < c * A.itemSize; i += 7) h = (Math.imul(h, 31) + Math.round(a[i] * 64)) | 0; }
  }
  hashes.push((h >>> 0).toString(16) + ':' + n);
}
return JSON.stringify({ ok: true, hashes, summary: hashes.join(' ') });
