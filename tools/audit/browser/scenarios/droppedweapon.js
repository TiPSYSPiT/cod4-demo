// The dropped weapons at a distance (worldWeapons.js updateLods): in every drawn frame every weapon lying on the ground is
// drawn while (the eye's distance to its origin + the LOD bias) x tan(fov_y / 2) x 2.118673086166382 is inside its model's
// last LOD distance (weapons.json lodDist) and not drawn beyond it - the game's rule for a scene entity (XModelGetLodForDist
// returns -1 beyond the last LOD), without hysteresis; a model without a distance (the grenades in flight) is always drawn;
// a pooled mesh that is not placed is never drawn. Checked (1) on the app's own frames (first person, follow, free) and
// (2) with a free camera put at 0.3, 0.97, 1.03 and 3 times the cut-off distance from weapons lying on the ground at
// times spread over the demo: the weapon must be drawn at the first two and gone at the last two, in the frame and in
// the shadow passes (a mesh that is not visible is in no pass). The distances are worked out here from the camera and
// the mesh's matrix, not read from the view.
await import('three');
await openDemo(ARGS.demo || ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'];
for (let i = 0; i < 600 && !(v.fx && v.fx.ready && v.actors.animReady && v.worldWeapons && v.worldWeapons.table && v.worldWeapons.projectiles); i++) await S(100);
const W = v.worldWeapons;
if (!W || !W.updateLods) return JSON.stringify({ ok: false, summary: 'no LOD rule for the dropped weapons in this build' });
const LOD_ZOOM = 2.118673086166382;
const table = W.table.lodDist || {}, projectile = new Set(Object.values(W.projectiles));
const out = { ok: true, frames: 0, inside: 0, beyond: 0, noDist: 0, bad: 0, synthetic: 0, syntheticShown: 0, syntheticGone: 0, items: (R.d.items || []).length, models: {}, cutoff: {}, notes: [] };
const note = s => { if (out.notes.length < 12) out.notes.push(s); };
const bias = W.lodBias || 0;
/** every pooled mesh against the rule, for the camera of the frame just drawn -> the placed entries [{name, e, d, far}] */
const check = (cam, what) => {
  const k = Math.tan(cam.fov * Math.PI / 360) * LOD_ZOOM, c = cam.position, placed = [];
  for (const [name, list] of W.pool) {
    const used = W.used.get(name) || 0;
    list.forEach((e, i) => {
      const m = e.mesh;
      if (i >= used) { if (m.visible) { out.bad++; note(what + ': ' + name + ' drawn but not placed'); } return; }
      const el = m.matrix.elements, d = (Math.hypot(el[12] - c.x, el[13] - c.y, el[14] - c.z) + bias) * k;
      // (the distance the entry carries: the table's for a weapon on the ground, none for a model flying as a projectile)
      let far = table[name] > 0 ? table[name] : 0;
      if (e.far !== far && !(e.far === 0 && projectile.has(name))) { out.bad++; note(what + ': ' + name + ' carries the distance ' + e.far + ', the table has ' + far); }
      if (e.far === 0) far = 0;
      out.models[name] = far;
      if (!(far > 0)) { out.noDist++; if (!m.visible) { out.bad++; note(what + ': ' + name + ' has no distance but is not drawn'); } }
      else if (d < far) { out.inside++; if (!m.visible) { out.bad++; note(what + ': ' + name + ' not drawn at ' + d.toFixed(1) + ' inside ' + far); } }
      else { out.beyond++; if (m.visible) { out.bad++; note(what + ': ' + name + ' drawn at ' + d.toFixed(1) + ' beyond ' + far); } }
      placed.push({ name, e, d, far });
    });
  }
  return placed;
};
// (1) the app's frames
const f0 = v.renderFrame;
let on = false;
v.renderFrame = function (...a) { const r = f0.apply(this, a); if (r && on) { out.frames++; check(this.camera, 'frame ' + out.frames); } return r; };
const rounds = R.d.rounds.filter(r => r.kind === 'round');
const play = async ms => { if (!R.pb.playing) R.pb.toggle(); on = true; await S(ms); on = false; };
v.setPlayersMode('models');
for (const [mode, k, ms] of [['fp', 2, 5000], ['follow', 3, 4000], ['free', 1, 3000], ['fp', 6, 4000], ['follow', 9, 4000]]) {
  v.setMode(mode); R.seek(rounds[Math.min(k, rounds.length - 1)].start + 25000); await S(600);
  await play(ms);
}
if (R.pb.playing) R.pb.toggle();
await S(300);
v.renderFrame = f0;
// (2) a free camera around the cut-off distance of weapons on the ground
v.setMode('free');
const items = (R.d.items || []).filter(it => it.t1 - it.t0 > 400);
const picks = [];
for (let i = 0; i < Math.min(ARGS.items || 24, items.length); i++) picks.push(items[Math.floor(i * items.length / Math.min(ARGS.items || 24, items.length))]);
for (const it of picks) {
  const t = (it.t0 + it.t1) / 2;
  R.seek(t); await S(0);
  v.draw(t); v.t = t;
  v.exporting = true;
  try {
    v.renderFrame(0, 0, true);
    // the weapon of this record: the placed entry with a distance that lies nearest to the record's state
    const s = it.states[Math.max(0, it.states.findLastIndex(x => x[0] <= t))];
    let best = null, bd = Infinity;
    for (const [name, list] of W.pool) {
      const used = W.used.get(name) || 0;
      for (let i = 0; i < used; i++) {
        const e = list[i], el = e.mesh.matrix.elements, q = Math.hypot(el[12] - s[4], el[13] - s[5], el[14] - s[6]);
        if (e.far > 0 && q < bd) { bd = q; best = { name, e }; }
      }
    }
    if (!best || bd > 600) continue;                               // (not drawn at this time: hidden by the server, the model not loaded)
    const el = best.e.mesh.matrix.elements, x = el[12], y = el[13], z = el[14], far = table[best.name];
    for (const [f, yaw] of [[0.3, 20], [0.97, 110], [1.03, 200], [3, 290]]) {
      const k = Math.tan(v.camera.fov * Math.PI / 360) * LOD_ZOOM, dist = Math.max(0, far * f / k - bias), a = yaw * Math.PI / 180, pitch = -20 * Math.PI / 180;
      // (looking at the weapon from that distance)
      v.cams.place(x - Math.cos(a) * Math.cos(pitch) * dist, y - Math.sin(a) * Math.cos(pitch) * dist, z - Math.sin(pitch) * dist, yaw, -20);
      v.renderFrame(0, 0, true);
      const placed = check(v.camera, 'item ' + it.num + ' x' + f);
      const me = placed.find(p => p.e === best.e);
      out.synthetic++;
      if (!me) { out.bad++; note('item ' + it.num + ': not placed any more'); continue; }
      const want = f < 1;
      if (Math.abs(me.d / far - f) > 0.01) { out.bad++; note('item ' + it.num + ': the camera is at ' + (me.d / far).toFixed(3) + ' of the distance, not at ' + f); }
      if (best.e.mesh.visible !== want) { out.bad++; note('item ' + it.num + ' ' + best.name + ' x' + f + ': ' + (best.e.mesh.visible ? 'drawn' : 'not drawn')); }
      if (best.e.mesh.visible) out.syntheticShown++; else out.syntheticGone++;
      // (what the passes draw: a mesh that is not visible is in none - the frame's count of drawn models)
      if (W.drawn !== placed.filter(p => p.e.mesh.visible).length) { out.bad++; note('item ' + it.num + ': drawn count ' + W.drawn); }
    }
  } finally { v.exporting = false; }
}
// the cut-off distances (units from the eye) of the models seen, for the two fields of view of the cameras
const fpFov = 2 * Math.atan(Math.tan(80 * 1.125 * Math.PI / 360) * 0.75) * 180 / Math.PI;
for (const [name, far] of Object.entries(out.models)) if (far > 0) out.cutoff[name] = { lodDist: far, firstPerson: Math.round(far / (Math.tan(fpFov * Math.PI / 360) * LOD_ZOOM) - bias), otherCameras: Math.round(far / (Math.tan(60 * Math.PI / 360) * LOD_ZOOM) - bias) };
v.setMode('fp'); v.needsRender = true;
out.ok = out.bad === 0 && out.frames > 0 && out.inside > 0 && (!picks.length || (out.syntheticShown > 0 && out.syntheticGone > 0));
out.summary = `${out.frames} frames + ${out.synthetic} cameras at ${picks.length} weapons on the ground (${out.items} in the demo): inside the distance ${out.inside}, beyond ${out.beyond}, without a distance ${out.noDist}; around the cut-off drawn ${out.syntheticShown}, gone ${out.syntheticGone}; wrong ${out.bad}`;
return JSON.stringify(out);
