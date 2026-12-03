// The held weapon at a distance (characters.js held / setLod): in every drawn frame, for every shown player and corpse
// with a weapon: the weapon mesh is drawn while the LOD distance is inside its model's last LOD distance and not drawn
// beyond it (8 % hysteresis band: either), whichever body LOD is shown; its world matrix is its tag bone's times its own;
// the character's triangle count is the sum of what is drawn. The counts by body LOD show the weapons drawn at
// body LOD 1 and coarser (before this rule: none there).
const THREE = await import('three');
await openDemo(ARGS.demo || ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'];
for (let i = 0; i < 600 && !(v.fx && v.fx.ready && v.actors.animReady); i++) await S(100);
v.setPlayersMode('models');
const out = { ok: true, frames: 0, byLod: {}, bad: 0, badMatrix: 0, badTriangles: 0, beyond: 0, band: 0, noDist: 0, parents: {}, notes: [] };
const note = s => { if (out.notes.length < 10) out.notes.push(s); };
const M4 = new THREE.Matrix4();
const check = ch => {
  if (!ch || !ch.group.visible) return;
  const lod = ch.parts[0].lod, d = ch.lodDist;
  let tri = 0;
  for (const P of ch.parts) tri += P.model.lods ? P.model.lods[P.lod].triangles : P.model.triangles;
  for (const [m, bone] of [[ch.weapon, 'tag_weapon_right'], [ch.knife, 'tag_inhand']]) {
    if (!m) continue;
    if (m.visible) tri += m.userData.triangles;
    const far = m.userData.model.lodDist;
    const key = lod + (m.visible ? ' shown' : ' hidden');
    out.byLod[key] = (out.byLod[key] || 0) + 1;
    out.parents[m.parent === ch.group ? 'group' : m.parent === ch.bodyMesh ? 'bodyMesh' : 'other'] = 1;
    if (d === undefined) continue;                                   // (a build without the fix: counts only)
    if (!(far > 0)) { out.noDist++; if (!m.visible) { out.bad++; note('no distance but hidden: ' + m.name); } continue; }
    if (d >= far * 1.08) { out.beyond++; if (m.visible) { out.bad++; note(m.name + ' shown at ' + d.toFixed(0) + ' beyond ' + far); } }
    else if (d < far * 0.92) { if (!m.visible) { out.bad++; note(m.name + ' hidden at ' + d.toFixed(0) + ' inside ' + far); } }
    else out.band++;
    if (m.visible) {
      const b = ch.byName.get(bone);
      M4.multiplyMatrices(b.matrixWorld, m.matrix);
      for (let i = 0; i < 16; i++) if (M4.elements[i] !== m.matrixWorld.elements[i]) { out.badMatrix++; note('matrix of ' + m.name); break; }
    }
  }
  if (tri !== ch.triangles) { out.badTriangles++; note('triangles ' + ch.triangles + ' counted, ' + tri + ' drawn'); }
};
const f0 = v.renderFrame;
let on = false;
v.renderFrame = function (...a) {
  const r = f0.apply(this, a);
  if (r && on) { out.frames++; for (const it of this.actors.items.values()) check(it.char); for (const h of this.actors.corpses.values()) if (h.shown) check(h.char); }
  return r;
};
const rounds = R.d.rounds.filter(r => r.kind === 'round');
const play = async ms => { if (!R.pb.playing) R.pb.toggle(); on = true; await S(ms); on = false; };
for (const [mode, k, ms] of [['follow', 2, 5000], ['fp', 3, 4000], ['follow', 6, 4000], ['free', 1, 3000], ['follow', 9, 4000]]) {
  v.setMode(mode); R.seek(rounds[Math.min(k, rounds.length - 1)].start + 12000); await S(600);
  await play(ms);
}
if (R.pb.playing) R.pb.toggle();
v.renderFrame = f0;
out.ok = out.bad === 0 && out.badMatrix === 0 && out.badTriangles === 0 && out.frames > 0;
out.summary = `${out.frames} frames; weapons by body LOD: ${JSON.stringify(out.byLod)}; parent ${Object.keys(out.parents).join('/')}; beyond the distance ${out.beyond}, in the band ${out.band}, wrong ${out.bad}, wrong matrices ${out.badMatrix}, wrong triangle counts ${out.badTriangles}`;
return JSON.stringify(out);
