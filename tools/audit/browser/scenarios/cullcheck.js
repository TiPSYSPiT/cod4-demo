// Proof by enumeration for the props' cull (props.js cull / inView / write): for a camera, every placement the cull left
// out must be invisible - all vertices of its mesh's drawn triangles outside one and the same plane of that camera's
// frustum (then the triangles' hull is outside too) - and the mesh's buffers must hold exactly the kept placements, in
// their order, with their matrices and lighting. Checked (1) on the app's own drawn frames (first person, follow, seeks)
// and (2) on synthetic cameras: random places in the props' bounds, random directions with roll, random fields of view,
// walked in small steps so that the kept pick (CULL_TURN / CULL_MOVE) is exercised as well as fresh picks.
// The map's dynamic entities (dynents.json) are records of the same list - one mesh per LOD of the model instead of two -
// and are checked the same way, counted apart (dyn...): on a map that has them, the check fails unless some were left out
// and some kept, and unless the synthetic walks also ran with every entity in the buffers of some mesh (the "low" mode and
// a camera at each walk's start in the "high" mode put them on LODs; a walk in the "low" mode has all of them picked).
const THREE = await import('three');
await openDemo(ARGS.demo || ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'];
for (let i = 0; i < 600 && !(v.fx && v.fx.ready); i++) await S(100);
const P = v.world && v.world.props;
if (!P || !P.lodRecs || !P.cull) return JSON.stringify({ ok: false, summary: 'no props cull in this build' });
const out = { ok: true, frames: 0, poses: 0, keptPose: 0, freshPose: 0, culled: 0, kept: 0, bad: 0, badBuffers: 0,
  dynEntities: P.dynCount || 0, dynRecords: P.lodRecs.filter(r => r.dyn).length, dynMeshes: 0, dynCulled: 0, dynKept: 0, dynBad: 0, dynBadBuffers: 0, lowPoses: 0, notes: [] };
for (const rec of P.lodRecs) if (rec.dyn) out.dynMeshes += rec.meshes.length;
const verts = new Map();
const vertsOf = mesh => {
  let a = verts.get(mesh);
  if (!a) {
    const pos = mesh.geometry.attributes.position.array, idx = mesh.geometry.index.array, seen = new Uint8Array(pos.length / 3), list = [];
    const groups = mesh.geometry.groups.length ? mesh.geometry.groups : [{ start: 0, count: idx.length }];
    for (const g of groups) for (let i = g.start; i < g.start + g.count; i++) { const k = idx[i]; if (!seen[k]) { seen[k] = 1; list.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]); } }
    verts.set(mesh, a = new Float64Array(list));
  }
  return a;
};
const fr = new THREE.Frustum(), M = new THREE.Matrix4(), W = new THREE.Matrix4();
const note = s => { if (out.notes.length < 12) out.notes.push(s); };
const check = (cam, what) => {
  cam.updateMatrixWorld();
  fr.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const pl = fr.planes.map(p => [p.normal.x, p.normal.y, p.normal.z, p.constant]);
  for (const rec of P.lodRecs) for (let k = 0; k < rec.meshes.length; k++) {
    const mesh = rec.meshes[k]; if (!mesh) continue;
    if (!mesh.parent.visible) continue;                        // (a LOD the mode does not draw: the "low" mode's high / mid meshes)
    const sets = rec.sets[k], drawn = rec.drawn[k] || [];
    const F = mesh.userData.full, B = mesh.instanceMatrix.array, lb = mesh.geometry.attributes.lgBlock, li = mesh.geometry.attributes.lgInfo;
    let okBuf = mesh.count === drawn.length && mesh.visible === (drawn.length > 0);
    for (let i = 0; okBuf && i < drawn.length; i++) {
      const j = drawn[i];
      for (let q = 0; q < 16; q++) if (B[i * 16 + q] !== F.matrix[j * 16 + q]) okBuf = false;
      if (lb) for (let q = 0; q < 3; q++) if (lb.array[i * 3 + q] !== F.block[j * 3 + q]) okBuf = false;
      if (li) for (let q = 0; q < 2; q++) if (li.array[i * 2 + q] !== F.info[j * 2 + q]) okBuf = false;
    }
    out.kept += drawn.length;
    if (rec.dyn) out.dynKept += drawn.length;
    let d = 0;
    const V = vertsOf(mesh);
    for (let i = 0; i < sets.length; i++) {
      const j = sets[i];
      if (d < drawn.length && drawn[d] === j) { d++; continue; }
      out.culled++;
      if (rec.dyn) out.dynCulled++;
      const e = W.fromArray(F.matrix, j * 16).premultiply(mesh.matrixWorld).elements;
      let hidden = false;
      for (let p = 0; p < 6 && !hidden; p++) {
        const a = pl[p][0], b = pl[p][1], c = pl[p][2];
        const la = a * e[0] + b * e[1] + c * e[2], lbb = a * e[4] + b * e[5] + c * e[6], lc = a * e[8] + b * e[9] + c * e[10], ld = a * e[12] + b * e[13] + c * e[14] + pl[p][3];
        let all = true;
        for (let q = 0; q < V.length; q += 3) if (la * V[q] + lbb * V[q + 1] + lc * V[q + 2] + ld >= 0) { all = false; break; }
        hidden = all;
      }
      if (!hidden) { out.bad++; if (rec.dyn) out.dynBad++; note(what + ': ' + mesh.name + ' placement ' + j + ' left out but not outside a plane'); }
    }
    if (d !== drawn.length) okBuf = false;                     // (the buffers' placements are not a part of the LOD pick, in order)
    if (!okBuf) { out.badBuffers++; if (rec.dyn) out.dynBadBuffers++; note(what + ': buffers of ' + mesh.name + ' lod ' + k); }
  }
};
// (1) the app's frames
const f0 = v.renderFrame;
let on = false;
v.renderFrame = function (...a) { const r = f0.apply(this, a); if (r && on) { out.frames++; check(this.camera, 'frame ' + out.frames); } return r; };
const rounds = R.d.rounds.filter(r => r.kind === 'round');
const play = async ms => { if (!R.pb.playing) R.pb.toggle(); on = true; await S(ms); on = false; };
v.setPlayersMode('models');
for (const [mode, k, ms] of [['fp', 2, 6000], ['fp', 0, 2500], ['fp', 5, 2500], ['follow', 2, 4000], ['follow', 7, 2500]]) {
  v.setMode(mode); R.seek(rounds[Math.min(k, rounds.length - 1)].start + 8000); await S(600);
  await play(ms);
}
if (R.pb.playing) R.pb.toggle();
await S(300);
v.renderFrame = f0;
// (2) synthetic cameras
let seed = 12345;
const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
for (const rec of P.lodRecs) for (let i = 0; i < rec.sphere.length; i += 4) {
  const s = rec.sphere; if (!(s[i + 3] < Infinity)) continue;
  x0 = Math.min(x0, s[i]); x1 = Math.max(x1, s[i]); y0 = Math.min(y0, s[i + 1]); y1 = Math.max(y1, s[i + 1]); z0 = Math.min(z0, s[i + 2]); z1 = Math.max(z1, s[i + 2]);
}
const cam = v.camera.clone();
const axis = new THREE.Vector3(), dq = new THREE.Quaternion();
const walks = ARGS.walks || 120, steps = ARGS.steps || 25;
for (let w = 0; w < walks; w++) {
  cam.position.set(x0 + rnd() * (x1 - x0), y0 + rnd() * (y1 - y0), z0 + rnd() * (z1 - z0 + 200));
  cam.quaternion.set(rnd() - .5, rnd() - .5, rnd() - .5, rnd() - .5).normalize();
  cam.fov = w % 3 === 0 ? v.camera.fov : 8 + rnd() * 100; cam.aspect = w % 4 === 0 ? 0.6 + rnd() * 2 : v.camera.aspect;
  cam.updateProjectionMatrix();
  const big = w % 5 === 4;                                     // (some walks in steps beyond the kept pick's limits)
  // the LOD pick of the walk: the camera's at its start (the dynamic entities beyond their last LOD's distance are in no
  // mesh then), every sixth walk in the "low" mode (every placement, every entity picked on the coarsest LOD)
  const low = w % 6 === 5;
  if (P.mode !== (low ? 'low' : 'high')) P.setMode(low ? 'low' : 'high');
  if (!low) { P.lodEye = null; cam.updateMatrixWorld(); P.updateLods(cam); }
  for (let s = 0; s < steps; s++) {
    cam.updateMatrixWorld();
    const before = P.pose ? [P.pose.x, P.pose.y, P.pose.z, P.pose.qx, P.pose.qy, P.pose.qz, P.pose.qw].join() : '';
    P.cull(cam);
    const after = [P.pose.x, P.pose.y, P.pose.z, P.pose.qx, P.pose.qy, P.pose.qz, P.pose.qw].join();
    if (before === after) out.keptPose++; else out.freshPose++;
    out.poses++;
    if (low) out.lowPoses++;
    check(cam, 'walk ' + w + ' step ' + s);
    const move = (big ? 120 : 14) * rnd(), turn = (big ? 0.5 : 0.045) * rnd();
    axis.set(rnd() - .5, rnd() - .5, rnd() - .5).normalize();
    cam.position.addScaledVector(axis, move);
    axis.set(rnd() - .5, rnd() - .5, rnd() - .5).normalize();
    cam.quaternion.premultiply(dq.setFromAxisAngle(axis, turn)).normalize();
  }
  if (w % 10 === 9) await S(0);
}
if (P.mode !== 'high') P.setMode('high');
P.uncull(); v.needsRender = true;
await S(300);
out.ok = out.bad === 0 && out.badBuffers === 0 && out.culled > 0 && out.keptPose > 0 && out.frames > 0 &&
  (!out.dynEntities || (out.dynRecords > 0 && out.dynCulled > 0 && out.dynKept > 0 && out.lowPoses > 0));
out.summary = `${out.frames} frames + ${out.poses} synthetic cameras (${out.keptPose} on a kept pick, ${out.freshPose} fresh, ${out.lowPoses} in the low mode): ${out.culled} placements left out, ${out.kept} kept; visible among the left out ${out.bad}; wrong buffers ${out.badBuffers}` +
  ` | dynamic entities: ${out.dynEntities} in ${out.dynRecords} models / ${out.dynMeshes} meshes, ${out.dynCulled} left out, ${out.dynKept} kept; visible among the left out ${out.dynBad}; wrong buffers ${out.dynBadBuffers}`;
return JSON.stringify(out);
