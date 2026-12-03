// The props' LOD pick against the game's rule for a static model (props.js updateLods; gfx_d3d/r_add_staticmodel.cpp
// R_AddAllStaticModelSurfacesCamera): originDist = (the eye's distance to the placement's origin + the LOD bias) x
// tan(fov_y / 2) x 2.118673086166382; not drawn from the placement's cull distance on - the model's last LOD distance x the
// placement's scale -, else LOD 0 while originDist / scale is below LOD 0's distance and the coarse LOD beyond (the LODs
// between the two are not exported); no hysteresis. The rule is worked out here from the placements' data (props.bin:
// origin and scale) and the camera, not read from the view. Checked (1) exactly: at cameras spread over the demo (first
// person and follow) the picks are made anew and every placement's must be the rule's; (2) on the app's own frames while
// the demo plays: the view keeps its picks while the eye has moved less than 4 units, so a placement right at a switch
// distance may be a frame late - at most 0.2 % of the picks may differ.
const o = await openDemo(ARGS.demo || ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'];
for (let i = 0; i < 600 && !(v.fx && v.fx.ready && v.actors.animReady); i++) await S(100);
const P = v.world.props, ST = P.pj.stride, inst = P.inst, LOD_ZOOM = 2.118673086166382;
const out = { ok: true, problems: [], map: R.d.meta.map, placements: P.instanceCount, scaled: 0, bias: P.lodBias || 0, exact: { cameras: 0, picks: 0, wrong: 0 }, byMode: {} };
const bad = s => { if (out.problems.length < 8) out.problems.push(s); };
for (let i = 0; i < P.instanceCount; i++) if (Math.abs(inst[i * ST + 13] - 1) > 1e-4) out.scaled++;
const recs = P.lodRecs.filter(r => !r.dyn);
/** the game's pick of placement j of a model's record: 0 LOD 0, 1 the coarse LOD, 2 not drawn */
const rule = (rec, j, e, kd, bias) => {
  const q = rec.list[j] * ST, sc = inst[q + 13] > 0 ? inst[q + 13] : 1, d0 = rec.dist[0], last = rec.single ? d0 : rec.dist[1];
  const d = (Math.hypot(inst[q + 1] - e.x, inst[q + 2] - e.y, inst[q + 3] - e.z) + bias) * kd;
  return d >= last * sc ? 2 : d / sc < d0 ? 0 : 1;
};
const compare = (cam, acc, strict) => {
  const e = cam.position, kd = Math.tan(cam.fov * Math.PI / 360) * LOD_ZOOM, bias = P.lodBias || 0;
  for (const rec of recs) {
    for (let j = 0; j < rec.list.length; j++) {
      const g = rule(rec, j, e, kd, bias), p = rec.pick[j];
      acc.picks++;
      if (p < 2) acc.drawn++;
      if (g < 2) acc.ruleDrawn++;
      if (p !== g) { acc.wrong++; if (strict) bad(`${rec.meshes[0].name || 'model'} placement ${rec.list[j]}: pick ${p}, the rule ${g}`); }
    }
  }
};
const rounds = R.d.rounds.filter(r => r.kind === 'round');
const at = k => rounds[Math.min(k, rounds.length - 1)].start;
v.setPlayersMode('models');
if (P.mode !== 'high') P.setMode('high');
// (1) exact, the picks made anew
for (const mode of ['fp', 'follow']) {
  v.setMode(mode);
  for (let k = 0; k < 6; k++) {
    R.seek(at(1 + k * 2) + 5000 + k * 3700); await S(250);
    v.needsRender = true; await S(120);
    v.camera.updateMatrixWorld();
    P.lodEye = null; P.updateLods(v.camera);
    const acc = { picks: 0, wrong: 0, drawn: 0, ruleDrawn: 0 };
    compare(v.camera, acc, true);
    out.exact.cameras++; out.exact.picks += acc.picks; out.exact.wrong += acc.wrong;
  }
}
if (out.exact.wrong) out.ok = false;
if (!out.exact.picks) { out.ok = false; bad('no prop placements with models'); }
// (2) the app's frames while the demo plays
const f0 = v.renderFrame;
let on = false, n = 0, acc = null;
v.renderFrame = function (...a) { const r = f0.apply(this, a); if (r && on && (n++ % 6) === 0) { acc.frames++; compare(this.camera, acc, false); } return r; };
try {
  for (const [mode, k, ms] of [['fp', 2, 5000], ['fp', 6, 5000], ['follow', 3, 5000]]) {
    acc = out.byMode[mode] = out.byMode[mode] || { frames: 0, picks: 0, wrong: 0, drawn: 0, ruleDrawn: 0 };
    v.setMode(mode); R.seek(at(k) + 8000); await S(600);
    if (!R.pb.playing) R.pb.toggle();
    on = true; await S(ms); on = false;
    if (R.pb.playing) R.pb.toggle();
    await S(200);
  }
} finally { v.renderFrame = f0; }
for (const [mode, a] of Object.entries(out.byMode)) {
  a.share = a.picks ? a.wrong / a.picks : 0;
  if (!a.frames) { out.ok = false; bad(mode + ': no frames'); }
  if (a.share > 0.002) { out.ok = false; bad(`${mode}: ${(100 * a.share).toFixed(2)} % of the picks differ from the rule on the app's frames`); }
}
v.setMode('fp'); v.needsRender = true;
out.summary = `${out.map}: ${out.placements} placements (${out.scaled} scaled), LOD bias ${out.bias}; exact at ${out.exact.cameras} cameras: ${out.exact.wrong} of ${out.exact.picks} picks differ; playing: ` +
  Object.entries(out.byMode).map(([m, a]) => `${m} ${a.frames} frames ${(100 * a.share).toFixed(3)} % differ, drawn per frame ${Math.round(a.drawn / Math.max(1, a.frames))} / the rule ${Math.round(a.ruleDrawn / Math.max(1, a.frames))}`).join(', ') +
  (out.problems.length ? ' | ' + out.problems.join('; ') : '');
return JSON.stringify(out);
