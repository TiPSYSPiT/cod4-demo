/* Props (static models) of an exported map: real model geometry (props.json format 2, written by
 * tools/export/props_export.py) drawn as one InstancedMesh per model - the geometry of a model is
 * shared by all its placements - with one material per surface. Models without geometry, and
 * the "Boxes" mode, use see-through boxes of the model bounds. Modes: off | boxes | high | low.
 *
 * The frame draws only the placements that can be in its picture (cull): a model's placements lie all over the map, and
 * three.js draws an InstancedMesh whole or not at all - two thirds of the props' triangles went to the graphics card for
 * places behind and beside the view. The placements of a model are drawn in their order, as before, the ones surely outside
 * the camera's frustum left out; the shadow maps of the static casters are rendered with all of them (uncull).
 *
 * The map's dynamic entities (dynents.json, tools/export/dynents_export.py: the clip map's DynEntityDef list - bottles, cans,
 * cinder blocks, crates, tyres the client pushes around with physics when they are shot) are a second placement list in the
 * same form and go through the same machinery: one InstancedMesh per model and LOD, the same cull, the same shadow layer, the
 * Props mode. A demo does not record their motion (it is the client's own physics), so each is drawn where the map places it -
 * where the game has it until something hits it (DynEntCl_InitEntities copies the def's pose; a physics body is made only by
 * an impact: DynEntCl_DynEntImpactEvent). What the game does differently from a static model, and this does too:
 *  - the LOD is picked among all of the model's LODs by the distance from the eye to the entity's origin (R_SkinXModel:
 *    R_GetBaseLodDist(pose.origin), XModelGetLodForDist), none beyond the last one's distance - the entity is not drawn there;
 *  - light grid and reflection probe are taken at the origin (R_AllocModelLighting_PrimaryLight, R_CalcReflectionProbeIndex),
 *    not at the bounds' centre.
 * They cast sun shadows like the static models (R_AddAllSceneEntSurfacesRangeSunShadow) and are in no collision, trace or
 * analysis: only the client's own effect traces touch them in the game. */
import * as THREE from 'three';
import { gridLit, setInstanceLighting, materialShading, lightingAtlas } from './lighting.js';
import { blendOptions, coverageOptions } from './blend.js';
import { matInfo } from './matinfo.js';
import { fetchData, fetchJSON, fetchBinary, checkedView, dataListed } from './data.js';

const PROP_GAIN = 1.25;
const FOLIAGE = /foliage|grass|bush|shrub|tree|plant|leaf|leaves|vine|weed|flower|ivy|hedge|reed|fern/i;
const SECTION_TYPES = { position: Float32Array, normal: Int8Array, uv: Float32Array, index: Uint16Array, probe: Uint8Array, color: Uint8Array };
// cull: the placements kept are those that can show while the camera has turned less than CULL_TURN (radians) and moved less
// than CULL_MOVE (units) since they were picked, with the same projection - then they are picked anew
const CULL_TURN = 0.14, CULL_MOVE = 40;
// the LOD distance of a prop and of a dynamic entity is the eye's distance times the view's zoom: tan(fov_y / 2) x this
// (R_UpdateLodParms invFovScale; r_lodScaleRigid 1 and r_lodBiasRigid 0, the game's defaults)
const LOD_ZOOM = 2.118673086166382;

/** placement matrix of instance i: world = origin + scale * (x*forward + y*left + z*up) */
function placement(buf, o, out) {
  const s = buf[o + 13];
  return out.set(buf[o + 4] * s, buf[o + 7] * s, buf[o + 10] * s, buf[o + 1],
                 buf[o + 5] * s, buf[o + 8] * s, buf[o + 11] * s, buf[o + 2],
                 buf[o + 6] * s, buf[o + 9] * s, buf[o + 12] * s, buf[o + 3],
                 0, 0, 0, 1);
}

function propMaterial(m, texture, gameLit, vertexColors = false) {
  if (!m) return new THREE.MeshLambertMaterial({ color: 0x8c8780 });
  // the vertex colours: the model shaders (lp_*) multiply the colour map by them - foliage tint and shading
  const opts = { side: m.doubleSided ? THREE.DoubleSide : THREE.FrontSide, forceSinglePass: true, vertexColors };   // (one pass: mapLoader.js)
  const tex = texture(m.texture);
  // props have no lightmap: with the light grid lit like in the game, else by the scene lights, a
  // little brighter to sit with the lightmapped world
  const gain = gameLit ? 1 : PROP_GAIN;
  if (tex) { opts.map = tex; opts.color = new THREE.Color(gain, gain, gain); } else opts.color = new THREE.Color(m.color || '#8c8780').multiplyScalar(gain);
  if (m.alphaTest && m.textureAlpha) {
    opts.alphaTest = m.alphaTest === 'gt0' ? 0.05 : 0.5;
    if (!m.blend) Object.assign(opts, coverageOptions());          // (foliage, fences: the edge antialiased - blend.js)
  }
  // the game's blend factors (blend.js), the framebuffer's alpha kept
  Object.assign(opts, blendOptions(m.blend));
  const mat = new THREE.MeshLambertMaterial(opts);
  mat.name = m.name || '';
  mat.userData.matinfo = matInfo('static model', m);
  // a shadow caster's material (e.g. mc/mtl_tree_shadow_caster): the game draws it only into the shadow
  // maps - hidden here, the shadow pass (shadows.js) swaps in a depth material that still casts
  if (m.shadowOnly) mat.visible = false;
  // no lit / emissive technique: the game never draws it - nor does it cast (shadows.js)
  if (m.noDraw) { mat.visible = false; mat.userData.noDraw = true; }
  return mat;
}

/** the props' collision placed in the world (props_coll.bin, props.json "collision": every model's
 *  collision triangles in model space, tools/export/props_export.py), for the bullet and debris traces
 *  of the effects (trace.js) - what the game's traces hit (foliage has none, a palm tree only its
 *  trunk). pj: props.json, inst: its instance floats, coll: the props_coll.bin buffer
 *  -> {positions: Float32Array (9 per triangle), surface: Uint8Array} or null (also used by tools/validate) */
export function propCollision(pj, inst, coll) {
  const C = pj.collision;
  if (!C || !coll || !C.triangles) return null;
  const T = new Float32Array(coll, 0, C.triangles * 9), surf = new Uint8Array(coll, C.triangles * 36, C.triangles);
  const S = pj.stride;
  let n = 0;
  for (let i = 0; i < pj.instanceCount; i++) { const r = C.models[inst[i * S]]; if (r) n += r[1]; }
  const pos = new Float32Array(n * 9), sf = new Uint8Array(n);
  let w = 0;
  for (let i = 0; i < pj.instanceCount; i++) {
    const o = i * S, r = C.models[inst[o]];
    if (!r) continue;
    const s = inst[o + 13];
    for (let k = r[0]; k < r[0] + r[1]; k++) {
      for (let v = 0; v < 3; v++) {
        const x = T[9 * k + 3 * v], y = T[9 * k + 3 * v + 1], z = T[9 * k + 3 * v + 2], q = 9 * w + 3 * v;
        // world = origin + scale * (x * forward + y * left + z * up)
        pos[q] = inst[o + 1] + s * (x * inst[o + 4] + y * inst[o + 7] + z * inst[o + 10]);
        pos[q + 1] = inst[o + 2] + s * (x * inst[o + 5] + y * inst[o + 8] + z * inst[o + 11]);
        pos[q + 2] = inst[o + 3] + s * (x * inst[o + 6] + y * inst[o + 9] + z * inst[o + 12]);
      }
      sf[w++] = surf[k];
    }
  }
  return { positions: pos, surface: sf };
}

const CULL_M = new THREE.Matrix4();

/** per placement of `list` (indexes into the instances `inst`, stride S) the sphere around the model's geometry there:
 *  [x, y, z, radius] each. P: the vertex positions, lods: the model's LODs that are drawn ({vertexStart, vertexCount}) */
/** one sphere (THREE.Sphere) around the spheres of placementSpheres ([x, y, z, r] each): their box's centre, the farthest
 *  sphere's edge from it - an infinite one (no vertex) makes it infinite */
function unionSphere(sp) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (let k = 0; k < sp.length; k += 4) {
    if (!Number.isFinite(sp[k + 3])) return new THREE.Sphere(new THREE.Vector3(), Infinity);
    const r = sp[k + 3];
    x0 = Math.min(x0, sp[k] - r); x1 = Math.max(x1, sp[k] + r); y0 = Math.min(y0, sp[k + 1] - r); y1 = Math.max(y1, sp[k + 1] + r);
    z0 = Math.min(z0, sp[k + 2] - r); z1 = Math.max(z1, sp[k + 2] + r);
  }
  const c = new THREE.Vector3((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  let far = 0;
  for (let k = 0; k < sp.length; k += 4) far = Math.max(far, Math.hypot(sp[k] - c.x, sp[k + 1] - c.y, sp[k + 2] - c.z) + sp[k + 3]);
  return new THREE.Sphere(c, far);
}

function placementSpheres(P, lods, inst, list, S) {
  let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
  for (const lod of lods) {
    for (let v = lod.vertexStart * 3, e = (lod.vertexStart + lod.vertexCount) * 3; v < e; v += 3) {
      const x = P[v], y = P[v + 1], z = P[v + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
  }
  const out = new Float32Array(list.length * 4);
  if (!(x1 >= x0)) return out.fill(Infinity);          // (no vertex, or a number that is none: never left out)
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, cz = (z0 + z1) / 2;
  let far = 0;
  for (const lod of lods) {
    for (let v = lod.vertexStart * 3, e = (lod.vertexStart + lod.vertexCount) * 3; v < e; v += 3) {
      const d = (P[v] - cx) * (P[v] - cx) + (P[v + 1] - cy) * (P[v + 1] - cy) + (P[v + 2] - cz) * (P[v + 2] - cz);
      if (d > far) far = d;
    }
  }
  far = Math.sqrt(far);
  list.forEach((i, k) => {
    const o = i * S, s = inst[o + 13];
    // the matrix' columns (placement): the model's axes times the scale
    const ax = inst[o + 4] * s, ay = inst[o + 5] * s, az = inst[o + 6] * s, bx = inst[o + 7] * s, by = inst[o + 8] * s, bz = inst[o + 9] * s;
    const gx = inst[o + 10] * s, gy = inst[o + 11] * s, gz = inst[o + 12] * s;
    // the largest stretch is at most the square root of the sum of all squares (which is exact for one axis alone)
    const la = Math.hypot(ax, ay, az), lb = Math.hypot(bx, by, bz), lg = Math.hypot(gx, gy, gz);
    const square = Math.abs(ax * bx + ay * by + az * bz) < 1e-4 * la * lb && Math.abs(ax * gx + ay * gy + az * gz) < 1e-4 * la * lg && Math.abs(bx * gx + by * gy + bz * gz) < 1e-4 * lb * lg;
    const stretch = square ? Math.max(la, lb, lg) * 1.001 : Math.hypot(la, lb, lg);
    const x = inst[o + 1] + cx * ax + cy * bx + cz * gx, y = inst[o + 2] + cx * ay + cy * by + cz * gy, z = inst[o + 3] + cx * az + cy * bz + cz * gz;
    out[k * 4] = x; out[k * 4 + 1] = y; out[k * 4 + 2] = z;
    out[k * 4 + 3] = far * stretch * 1.001 + 1 + 1e-4 * (Math.abs(x) + Math.abs(y) + Math.abs(z));
  });
  return out;
}

/** the next slice of a long job in a task of its own (a message, not a timer: no wait) */
const nextSlice = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); });

/** the placements of props.bin and of the dynamic entities, as the constructor reads them -> {inst, D (dynents.json or
 *  null), dinst} */
function placements(pj, bin, dyn) {
  const sec = pj.sections || { instances: { offset: 0, length: bin.byteLength } };
  const inst = checkedView(Float32Array, bin, sec.instances.offset, sec.instances.length / 4, pj.file + ' instances');
  const D = dyn && dyn.pj && dyn.pj.instanceCount && dyn.pj.sections ? dyn.pj : null;
  const dinst = D ? checkedView(Float32Array, dyn.bin, D.sections.instances.offset, D.sections.instances.length / 4, D.file + ' instances') : null;
  return { inst, D, dinst };
}

/** the game's lighting per placement: the light grid at the centre of a prop's bounds, at a dynamic entity's origin (out of
 *  the grid: neutral, counted as unlit). A generator (it yields every 64 samples: Props.lightSamples runs it in slices) ->
 *  {samples, dsamples, unlit} */
function* lightSampling(pj, inst, D, dinst, lightGrid) {
  const S = pj.stride, DS = D ? D.stride : 0;
  let unlit = 0;
  const lightAt = (x, y, z) => {
    const out = {};
    if (!lightGrid.sample(x, y, z, out)) { out.cube = new Float32Array(18).fill(0.5); out.sun = 1; unlit++; }
    return out;
  };
  const samples = new Array(pj.instanceCount);
  for (let i = 0; i < pj.instanceCount; i++) {
    const m = pj.models[inst[i * S]], o = i * S, s = inst[o + 13];
    let x = inst[o + 1], y = inst[o + 2], z = inst[o + 3];
    if (m.mins) {
      const c = [0, 1, 2].map(k => (m.mins[k] + m.maxs[k]) / 2 * s);
      x += c[0] * inst[o + 4] + c[1] * inst[o + 7] + c[2] * inst[o + 10];
      y += c[0] * inst[o + 5] + c[1] * inst[o + 8] + c[2] * inst[o + 11];
      z += c[0] * inst[o + 6] + c[1] * inst[o + 9] + c[2] * inst[o + 12];
    }
    samples[i] = lightAt(x, y, z);
    if ((i & 63) === 63) yield;
  }
  const dsamples = D ? new Array(D.instanceCount) : null;
  for (let i = 0; D && i < D.instanceCount; i++) {
    dsamples[i] = lightAt(dinst[i * DS + 1], dinst[i * DS + 2], dinst[i * DS + 3]);
    if ((i & 63) === 63) yield;
  }
  return { samples, dsamples, unlit };
}

export class Props {
  /** -> Props or null when the map has no props.json */
  static async load(dir, texture, lightGrid, probes = null) {
    const files = await Props.fetch(dir);
    return files ? Props.build(files, texture, lightGrid, probes) : null;
  }

  /** the map's prop files; they need neither the textures nor the light grid, so mapLoader.js fetchMapFiles asks for them
   *  beside the world's -> {pj: props.json, bin: props.bin, coll: props_coll.bin or null, dyn: the dynamic entities' files
   *  {pj: dynents.json, bin: dynents.bin} or null}, or null without props */
  static async fetch(dir) {
    const dynFiles = Props.fetchDyn(dir);                   // (beside the props' own files, not after them)
    const r = await fetchData(dir + 'props.json').catch(err => (/HTTP 404/.test(err.message) ? null : Promise.reject(err)));
    if (!r) return null;                                    // (a map without props)
    const pj = await r.json();
    if (!pj.instanceCount) return null;
    // props.bin's length: the end of its last section (checked on arrival, data.js)
    const expected = pj.sections ? Math.max(...Object.values(pj.sections).map(x => x.offset + x.length)) : 0;
    const [bin, coll, dyn] = await Promise.all([fetchBinary(dir + pj.file, { expected }),
      pj.collision ? fetchBinary(dir + pj.collision.file).catch(err => { console.warn('prop collision:', err.message); return null; }) : null,
      dynFiles]);
    return { pj, bin, coll, dyn };
  }

  /** the map's dynamic entities (dynents.json + dynents.bin) -> {pj, bin} or null: a map without any, an export from before
   *  they were written (not in the manifest: not asked for), or files that fail to load (the props are drawn without them) */
  static async fetchDyn(dir) {
    try {
      if (!(await dataListed(dir + 'dynents.json'))) return null;
      const pj = await fetchJSON(dir + 'dynents.json');
      if (!pj.instanceCount || !pj.sections) return null;
      const expected = Math.max(...Object.values(pj.sections).map(x => x.offset + x.length));
      return { pj, bin: await fetchBinary(dir + pj.file, { expected }) };
    } catch (err) { console.warn('dynamic entities not loaded:', err.message); return null; }
  }

  /** files: Props.fetch() -> Props. probes: the map's ProbeSet (lighting.js) or null - the dynamic entities' reflection probes */
  static build(files, texture, lightGrid, probes = null, pre = null) {
    const props = new Props(files.pj, files.bin, texture, lightGrid, files.dyn || null, probes, pre);
    props.collisionData = files.coll;
    return props;
  }

  /** the light grid samples of build's placements, computed in slices of about 8 ms (the page gets a turn between them -
   *  a map's thousands of samples were 0.2 s of one task) -> what build takes as `pre`, or null without a light grid */
  static async lightSamples(files, lightGrid) {
    if (!lightGrid) return null;
    const { inst, D, dinst } = placements(files.pj, files.bin, files.dyn || null);
    const it = lightSampling(files.pj, inst, D, dinst, lightGrid);
    let t0 = performance.now(), r;
    while (!(r = it.next()).done) if (performance.now() - t0 > 8) { await nextSlice(); t0 = performance.now(); }
    return r.value;
  }

  /** a prop model as a standalone model (for script entities that show it: scriptModels.js) in the
   *  shape of characters.js's library models {geo, mats, shadings, triangles}, or null */
  modelFor(name) {
    this.single = this.single || new Map();
    if (this.single.has(name)) return this.single.get(name);
    let out = null;
    const model = this.arrays && this.pj.models.find(m => m.name === name && m.lods && m.lods.length);
    if (model) {
      const { P, N, U, I, C } = this.arrays, lod = model.lods[0], v0 = lod.vertexStart, n = lod.vertexCount;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P.subarray(v0 * 3, (v0 + n) * 3), 3));
      geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(N.subarray(v0 * 4, (v0 + n) * 4), 4), 3, 0, true));
      geo.setAttribute('uv', new THREE.BufferAttribute(U.subarray(v0 * 2, (v0 + n) * 2), 2));
      if (C) geo.setAttribute('color', new THREE.BufferAttribute(C.subarray(v0 * 4, (v0 + n) * 4), 4, true));
      geo.setIndex(new THREE.BufferAttribute(I.subarray(lod.indexStart, lod.indexStart + lod.indexCount), 1));
      const mats = [], shadings = [];
      lod.surfaces.forEach((s, k) => {
        geo.addGroup(s.indexStart, s.indexCount, k);
        const m = s.material >= 0 ? this.entries[s.material] : null;
        mats.push(propMaterial(m, this.texture, true, !!C));
        shadings.push(m ? materialShading(m, this.texture) : null);
      });
      out = { name, geo, mats, shadings, matKeys: lod.surfaces.map(s => s.material), triangles: lod.indexCount / 3 };
    }
    this.single.set(name, out);
    return out;
  }

  /** the placed collision triangles (propCollision), built on first use */
  collision() {
    if (this._collision === undefined) this._collision = propCollision(this.pj, this.inst, this.collisionData);
    return this._collision;
  }

  /** lightGrid: the map's LightGrid (lighting.js) - props are then lit like in the game (per placement
   *  at the centre of its bounds), else by the scene lights. dyn: the dynamic entities' files {pj: dynents.json, bin} or
   *  null; probes: the map's ProbeSet or null (the reflection probe of each dynamic entity) */
  constructor(pj, bin, texture, lightGrid, dyn = null, probes = null, pre = null) {
    this.pj = pj;
    this.group = new THREE.Group();
    this.group.name = 'props';
    const sec = pj.sections || { instances: { offset: 0, length: bin.byteLength } };
    const S = pj.stride;
    const inst = checkedView(Float32Array, bin, sec.instances.offset, sec.instances.length / 4, pj.file + ' instances');
    this.inst = inst;
    this.instanceCount = pj.instanceCount;
    // instances per model
    const byModel = pj.models.map(() => []);
    for (let i = 0; i < pj.instanceCount; i++) byModel[inst[i * S]].push(i);
    const M = new THREE.Matrix4();
    this.counts = { high: { tris: 0 }, low: { tris: 0 }, boxes: { tris: 0 } };

    // real models (mid: the LODs between a dynamic entity's first and last - drawn in the "high" mode only)
    this.high = new THREE.Group(); this.low = new THREE.Group(); this.mid = new THREE.Group();
    const entries = pj.materials || [];
    const probeOf = sec.probe ? checkedView(Uint8Array, bin, sec.probe.offset, sec.probe.length, pj.file + ' probe') : null;
    // the dynamic entities: their own placements, models and materials (the props' layout)
    const D = dyn && dyn.pj && dyn.pj.instanceCount && dyn.pj.sections ? dyn.pj : null;
    const dsec = D ? D.sections : null, DS = D ? D.stride : 0;
    const dinst = D ? checkedView(Float32Array, dyn.bin, dsec.instances.offset, dsec.instances.length / 4, D.file + ' instances') : null;
    // (kept for tools and the map's audit: dynents.json, the placements, DynEntityDef.type per placement - 1 clutter, 2 destruct)
    this.dyn = D ? { pj: D, inst: dinst, type: dsec.type ? checkedView(Uint8Array, dyn.bin, dsec.type.offset, dsec.type.length, D.file + ' type') : null } : null;
    this.dynCount = D ? D.instanceCount : 0;
    // with the game's lighting: the light grid's block of every placement in one 3D texture (lighting.js
    // lightingAtlas), the normal / specular / detail maps, the reflection probe of each placement. The dynamic entities'
    // blocks - the light grid at each entity's origin (R_AllocModelLighting_PrimaryLight) - are a texture of their own: the
    // props' one keeps its size, which the shader reads it by, so not one pixel of a prop changes with the entities
    // (the game's lighting per placement: lightSampling - computed beforehand in slices by Props.lightSamples, else here)
    let lit = null;
    if (lightGrid) {
      lit = pre;
      if (!lit) { const it = lightSampling(pj, inst, D, dinst, lightGrid); let r; while (!(r = it.next()).done) { /* to the end */ } lit = r.value; }
      if (lit.unlit) this.unlit = lit.unlit;
    }
    const samples = lit ? lit.samples : null;
    const atlas = samples ? lightingAtlas(samples) : null;
    const dsamples = lit && D ? lit.dsamples : null;
    const datlas = dsamples ? lightingAtlas(dsamples) : null;
    const colors = !!(pj.sections && pj.sections.color && pj.sections.color.length);
    const mats = entries.map(m => lightGrid ? gridLit(propMaterial(m, texture, true, colors), null, materialShading(m, texture), atlas) : propMaterial(m, texture, false, colors));
    const noMat = lightGrid ? gridLit(propMaterial(null, null, true), null, null, atlas) : propMaterial(null, null, false);
    const surfaceMat = k => k < 0 ? noMat : mats[k];
    const fallback = [];
    this.texture = texture; this.entries = entries;
    // one model's placements as instanced meshes, one per LOD of lodSets ([LOD, group, the mode's triangle counter - the
    // props' only]): geometry views
    // into the file's arrays A, the placements `list` of the instances `from` (stride st), each lit by its block of the
    // light texture `lit` ({atlas, samples} or null) and the reflection probe probe(i). dynamic: the entity rule for the LOD
    // pick (updateLods) -> the model's record
    const addModel = (model, list, lodSets, A, from, st, lit, probe, surfMat, dynamic) => {
      const { P, N, U, I, C } = A;
      const rec = { list, meshes: [], dist: lodSets.map(([lod]) => (lod.dist > 0 ? lod.dist : Infinity)), single: model.lods.length < 2, dyn: dynamic };
      // a sphere around each placement's geometry (world: x, y, z, radius), for cull: the model's vertices of the drawn LODs
      // (their box's centre, the farthest vertex from it), placed by the placement's matrix - the radius times the
      // matrix' largest stretch, a little more for the rounding of the 32-bit numbers the graphics card works with
      rec.sphere = placementSpheres(P, lodSets.map(([lod]) => lod), from, list, st);
      // the meshes' bounding sphere for three's culling: around these spheres (three's own computeBoundingSphere walks
      // every vertex of every LOD once more - most of the main thread's time when a map's props are built)
      const bound = unionSphere(rec.sphere);
      for (const [lod, target, count] of lodSets) {
        const geo = new THREE.BufferGeometry();
        const v0 = lod.vertexStart, n = lod.vertexCount;
        geo.setAttribute('position', new THREE.BufferAttribute(P.subarray(v0 * 3, (v0 + n) * 3), 3));
        geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(N.subarray(v0 * 4, (v0 + n) * 4), 4), 3, 0, true));
        geo.setAttribute('uv', new THREE.BufferAttribute(U.subarray(v0 * 2, (v0 + n) * 2), 2));
        if (C) geo.setAttribute('color', new THREE.BufferAttribute(C.subarray(v0 * 4, (v0 + n) * 4), 4, true));
        geo.setIndex(new THREE.BufferAttribute(I.subarray(lod.indexStart, lod.indexStart + lod.indexCount), 1));
        if (lit) setInstanceLighting(geo, lit.atlas, list, lit.samples, probe && list.map(probe));
        const surfMats = [];
        lod.surfaces.forEach((s, k) => { geo.addGroup(s.indexStart, s.indexCount, k); surfMats.push(surfMat(s.material)); });
        const mesh = new THREE.InstancedMesh(geo, surfMats, list.length);
        mesh.name = model.name;
        list.forEach((i, k) => mesh.setMatrixAt(k, placement(from, i * st, M)));
        mesh.instanceMatrix.needsUpdate = true;
        mesh.boundingSphere = bound.clone();               // over all placements, for culling
        mesh.userData.model = model.name;
        if (dynamic) mesh.userData.dynEnt = true;
        // (the full order kept: the LOD pick repacks the instances - matrices and lighting - per frame it changes)
        mesh.userData.full = { matrix: mesh.instanceMatrix.array.slice(),
          block: geo.attributes.lgBlock ? geo.attributes.lgBlock.array.slice() : null, info: geo.attributes.lgInfo ? geo.attributes.lgInfo.array.slice() : null };
        rec.meshes.push(mesh);
        target.add(mesh);
        if (count) count.tris += list.length * lod.indexCount / 3;
      }
      rec.sets = rec.meshes.map(() => []);                  // per mesh: the placements of the LOD pick (pack)
      rec.drawn = rec.meshes.map(() => null);               // per mesh: the placements in the mesh's buffers now
      // the point the LOD distance is measured to (world): the placement's origin, as the game measures it for a static
      // model (GfxStaticModelDrawInst.placement.origin) and for an entity; a prop's scale beside it (updateLods)
      rec.origin = new Float32Array(list.length * 3);
      rec.scale = dynamic ? null : new Float32Array(list.length);
      list.forEach((i, k) => {
        const o = i * st;
        rec.origin[k * 3] = from[o + 1]; rec.origin[k * 3 + 1] = from[o + 2]; rec.origin[k * 3 + 2] = from[o + 3];
        if (rec.scale) rec.scale[k] = from[o + 13] > 0 ? from[o + 13] : 1;
      });
      // per placement: the mesh (LOD) it is drawn with - a prop: 0 LOD 0, 1 the coarse LOD, 2 none; a dynamic entity: the
      // mesh's index, meshes.length none (updateLods)
      rec.pick = new Int8Array(list.length).fill(-1);
      this.lodRecs.push(rec);
      return rec;
    };
    if (pj.sections) {
      const view = name => { const T = SECTION_TYPES[name]; return checkedView(T, bin, sec[name].offset, sec[name].length / T.BYTES_PER_ELEMENT, pj.file + ' ' + name); };
      const P = view('position'), N = view('normal'), U = view('uv'), I = view('index'), C = colors ? view('color') : null;
      this.arrays = { P, N, U, I, C };
      this.lodRecs = [];
      pj.models.forEach((model, mi) => {
        const list = byModel[mi];
        if (!list.length) return;
        if (!model.lods || !model.lods.length) { fallback.push(mi); return; }
        addModel(model, list, [[model.lods[0], this.high, this.counts.high], [model.lods[model.lods.length - 1], this.low, this.counts.low]],
          this.arrays, inst, S, atlas && { atlas, samples }, probeOf && (i => probeOf[i]), surfaceMat, false);
      });
    } else {
      pj.models.forEach((m, mi) => fallback.push(mi));        // format 1: placements only
    }
    this.modelCount = pj.models.length - fallback.length;
    this.fallbackModels = fallback.map(mi => pj.models[mi].name);

    // the dynamic entities' models: every LOD of the game (the first under `high`, the last under `low`, the ones between
    // under `mid`), lit at the entity's origin, the reflection probe the game picks there (lighting.js ProbeSet.nearest)
    const dynByModel = D ? D.models.map(() => []) : [], dynFallback = [];
    this.dynModelCount = 0;
    if (D && this.lodRecs) {
      for (let i = 0; i < D.instanceCount; i++) dynByModel[dinst[i * DS]].push(i);
      const dview = name => { const T = SECTION_TYPES[name]; return checkedView(T, dyn.bin, dsec[name].offset, dsec[name].length / T.BYTES_PER_ELEMENT, D.file + ' ' + name); };
      const dcolors = !!(dsec.color && dsec.color.length);
      const A = { P: dview('position'), N: dview('normal'), U: dview('uv'), I: dview('index'), C: dcolors ? dview('color') : null };
      // the entities' materials: their own objects (they read the entities' light texture), made when a surface uses one -
      // an entry no surface names asks for no texture
      const made = new Map();
      const dmat = k => {
        if (!made.has(k)) {
          const m = D.materials[k];
          made.set(k, lightGrid ? gridLit(propMaterial(m, texture, true, dcolors), null, materialShading(m, texture), datlas) : propMaterial(m, texture, false, dcolors));
        }
        return made.get(k);
      };
      const dnoMat = lightGrid ? gridLit(propMaterial(null, null, true), null, null, datlas) : noMat;
      const probe = probes && probes.nearest ? (i => probes.nearest(dinst[i * DS + 1], dinst[i * DS + 2], dinst[i * DS + 3])) : null;
      D.models.forEach((model, mi) => {
        const list = dynByModel[mi];
        if (!list.length) return;
        if (!model.lods || !model.lods.length) { dynFallback.push(mi); return; }
        const L = model.lods, last = L.length - 1;
        const sets = L.length < 2 ? [[L[0], this.high], [L[0], this.low]]
          : L.map((lod, k) => [lod, k === 0 ? this.high : k === last ? this.low : this.mid]);
        addModel(model, list, sets, A, dinst, DS, datlas && { atlas: datlas, samples: dsamples }, probe, k => (k < 0 || !D.materials[k] ? dnoMat : dmat(k)), true);
        this.dynModelCount++;
      });
    }

    // boxes: every placement ("boxes" mode) and the models without geometry (in the model modes)
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const B = new THREE.Matrix4(), C = new THREE.Matrix4();
    // (models: indexes into `of`, the props' models or the dynamic entities'; by: their placements; from / st: the instances)
    const boxes = (models, color, opacity, of = pj.models, by = byModel, from = inst, st = S) => {
      const list = [];
      for (const mi of models) for (const i of by[mi]) if (of[mi].mins) list.push(i);
      const mesh = new THREE.InstancedMesh(boxGeo, new THREE.MeshLambertMaterial({ color, transparent: true, opacity, depthWrite: false }), list.length);
      list.forEach((i, k) => {
        const m = of[from[i * st]];
        B.makeScale(Math.max(1, m.maxs[0] - m.mins[0]), Math.max(1, m.maxs[1] - m.mins[1]), Math.max(1, m.maxs[2] - m.mins[2]));
        C.makeTranslation((m.mins[0] + m.maxs[0]) / 2, (m.mins[1] + m.maxs[1]) / 2, (m.mins[2] + m.maxs[2]) / 2);
        mesh.setMatrixAt(k, placement(from, i * st, M).multiply(C).multiply(B));
      });
      mesh.renderOrder = 1;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      return mesh;
    };
    const all = pj.models.map((m, mi) => mi);
    this.boxes = new THREE.Group();
    this.boxes.add(boxes(all.filter(mi => !FOLIAGE.test(pj.models[mi].name)), 0xd8d0c2, 0.45),
                   boxes(all.filter(mi => FOLIAGE.test(pj.models[mi].name)), 0x7fa86a, 0.18));
    this.counts.boxes.tris = this.instanceCount * 12;
    this.fallbackBoxes = new THREE.Group();
    this.fallbackBoxes.add(boxes(fallback, 0xd8d0c2, 0.45));
    if (D) {
      // the dynamic entities in the "boxes" mode, and those whose model has no geometry in the model modes
      this.boxes.add(boxes(D.models.map((m, mi) => mi), 0xd8d0c2, 0.45, D.models, dynByModel, dinst, DS));
      if (dynFallback.length) this.fallbackBoxes.add(boxes(dynFallback, 0xd8d0c2, 0.45, D.models, dynByModel, dinst, DS));
    }
    this.dynFallbackModels = dynFallback.map(mi => D.models[mi].name);
    this.group.add(this.high, this.mid, this.low, this.boxes, this.fallbackBoxes);
    // (the props never move - their places are the instances' matrices: no matrix of their own recomputed every frame)
    this.group.traverse(o => { o.updateMatrix(); o.matrixAutoUpdate = false; });
    this.lodBias = 0;                                         // (updateLods)
    this.setMode(this.modelCount ? 'high' : 'boxes');
  }

  /** off | boxes | high (the game's LOD by distance: updateLods) | low (the coarsest LOD everywhere) */
  setMode(mode) {
    if (!this.modelCount && (mode === 'high' || mode === 'low')) mode = 'boxes';
    this.mode = mode;
    if (this.lodRecs) {
      // (low: every placement on the coarse LOD; high: the pick is made again by the next updateLods)
      for (const rec of this.lodRecs) {
        rec.pick.fill(-1);
        const last = rec.meshes.length - 1;                   // (a prop: 1; a dynamic entity: its coarsest LOD)
        if (mode === 'low') this.pack(rec, last, rec.list.map((_, k) => k));
        else if (mode === 'high') { this.pack(rec, 0, rec.list.map((_, k) => k)); for (let m = 1; m <= last; m++) this.pack(rec, m, []); }   // (one LOD: both meshes the same, the coarse one empty)
      }
      this.lodEye = null;
    }
    this.high.visible = mode === 'high';
    this.mid.visible = mode === 'high';                           // (the dynamic entities' LODs between the first and the last)
    this.low.visible = mode === 'low' || mode === 'high';         // (high: the coarse LOD's placements far away)
    this.boxes.visible = mode === 'boxes';
    this.fallbackBoxes.visible = mode === 'high' || mode === 'low';
    return mode;
  }

  /** the game's LOD per placement, as it picks a static model's (gfx_d3d/r_add_staticmodel.cpp
   *  R_AddAllStaticModelSurfacesCamera): the distance from the eye to the placement's origin times the view's zoom
   *  (R_UpdateLodParms: tan(fov_y / 2) x LOD_ZOOM), not drawn from the placement's cull distance on - the model's last
   *  LOD distance times the placement's scale (r_bsp_load_obj.cpp: XModelGetLodOutDist x scale) -, else the LOD of that
   *  distance divided by the scale (XModelGetLodForDist): LOD 0 below its distance, the coarse LOD beyond (the LODs
   *  between the two are not exported). No hysteresis, as in the game. Only models whose pick changed are repacked.
   *  camera: the view's camera.
   *  A dynamic entity (rec.dyn) as the game picks it (R_SkinXModel): the distance from the eye to its origin
   *  (R_GetBaseLodDist) times the view's zoom (R_GetAdjustedLodDist: tan(fov_y / 2) x LOD_ZOOM), the first of all the
   *  model's LODs whose distance is beyond that (XModelGetLodForDist), none when there is no such LOD - no hysteresis.
   *  this.lodBias (units, 0): the game's r_lodBiasRigid, added to the distance before the zoom (R_UpdateLodParms: scale and
   *  bias are both multiplied by it). The stock game has 0; Promod sets its clients' r_lodbiasrigid to -1000 (promod/
   *  client.gsc use_config: every rigid model keeps each LOD 1000 units longer and is culled 1000 units later) - set by
   *  the view for a Promod demo with the Graphics option Promod client settings (view3d.js load; with this.lodEye reset) */
  updateLods(camera) {
    if (this.mode !== 'high' || !this.lodRecs) return false;
    const e = camera.position, kd = Math.tan(camera.fov * Math.PI / 360) * LOD_ZOOM;
    // (the picks are kept while the eye has moved less than 4 units and the zoom is the same)
    if (this.lodEye && this.lodEye.distanceToSquared(e) < 16 && Math.abs(this.lodK - kd) < 0.01) return false;
    this.lodEye = (this.lodEye || new THREE.Vector3()).copy(e); this.lodK = kd;
    const bias = this.lodBias || 0;
    let changed = false;
    for (const rec of this.lodRecs) {
      if (rec.dyn) { if (this.pickDyn(rec, e, kd)) changed = true; continue; }
      const O = rec.origin, SC = rec.scale, n = rec.list.length, d0 = rec.dist[0], out = rec.single ? d0 : rec.dist[1];
      let dirty = false;
      for (let j = 0; j < n; j++) {
        // originDist = distance x ramp scale + ramp bias; culled at cullDist = the last LOD's distance x the placement's
        // scale; the LOD of originDist / scale
        const dx = O[j * 3] - e.x, dy = O[j * 3 + 1] - e.y, dz = O[j * 3 + 2] - e.z, d = (Math.sqrt(dx * dx + dy * dy + dz * dz) + bias) * kd;
        const sc = SC[j], p = d >= out * sc ? 2 : d < d0 * sc ? 0 : 1;
        if (p !== rec.pick[j]) { rec.pick[j] = p; dirty = true; }
      }
      if (!dirty) continue;
      changed = true;
      const a = [], b = [];
      for (let j = 0; j < n; j++) { if (rec.pick[j] === 0) a.push(j); else if (rec.pick[j] === 1) b.push(j); }
      this.pack(rec, 0, a);
      if (!rec.single) this.pack(rec, 1, b);
    }
    return changed;
  }

  /** the LOD pick of a dynamic entity's model (updateLods): per placement the first mesh whose LOD distance is beyond the
   *  eye's (e) distance x kd, meshes.length when none is (not drawn); the meshes are repacked when a pick changed -> changed */
  pickDyn(rec, e, kd) {
    const bias = this.lodBias || 0;
    const C = rec.origin, n = rec.list.length, D = rec.dist, nm = rec.single ? 1 : rec.meshes.length, none = rec.meshes.length;
    let dirty = false;
    for (let j = 0; j < n; j++) {
      const dx = C[j * 3] - e.x, dy = C[j * 3 + 1] - e.y, dz = C[j * 3 + 2] - e.z, d = (Math.sqrt(dx * dx + dy * dy + dz * dz) + bias) * kd;
      let p = none;
      for (let q = 0; q < nm; q++) if (D[q] > d) { p = q; break; }
      if (p !== rec.pick[j]) { rec.pick[j] = p; dirty = true; }
    }
    if (!dirty) return false;
    const lists = rec.meshes.map(() => []);
    for (let j = 0; j < n; j++) if (rec.pick[j] < none) lists[rec.pick[j]].push(j);
    for (let q = 0; q < nm; q++) this.pack(rec, q, lists[q]);
    return true;
  }

  /** the instances `which` (indexes into the model's placement list, ascending) are mesh m of rec: the LOD pick's. While
   *  the frame's cull holds (this.pose), only those of them that can be in the picture go into the buffers */
  pack(rec, m, which) {
    if (!rec.meshes[m]) return;
    rec.sets[m] = which;
    this.write(rec, m, this.pose ? this.inView(rec, which) : which);
  }

  /** the instances `which` into the buffers of mesh m of rec: their matrices and lighting, in this order */
  write(rec, m, which) {
    const mesh = rec.meshes[m];
    const F = mesh.userData.full, geo = mesh.geometry, M = mesh.instanceMatrix.array;
    const B = geo.attributes.lgBlock, I = geo.attributes.lgInfo, n = which.length;
    const fm = F.matrix, fb = F.block, fi = F.info, ba = B && B.array, ia = I && I.array;
    for (let k = 0; k < n; k++) {
      const j = which[k];
      for (let s = j * 16, d = k * 16, e = d + 16; d < e; d++, s++) M[d] = fm[s];
      if (ba) { ba[k * 3] = fb[j * 3]; ba[k * 3 + 1] = fb[j * 3 + 1]; ba[k * 3 + 2] = fb[j * 3 + 2]; }
      if (ia) { ia[k * 2] = fi[j * 2]; ia[k * 2 + 1] = fi[j * 2 + 1]; }
    }
    rec.drawn[m] = which;
    mesh.count = n;
    mesh.visible = n > 0;                              // (an empty instanced mesh is still a draw call)
    if (!n) return;
    // (to the graphics card: the part that is drawn - of this write, whatever an earlier one that has not been sent held)
    const send = (a, count) => { a.clearUpdateRanges(); a.addUpdateRange(0, count); a.needsUpdate = true; };
    send(mesh.instanceMatrix, n * 16);
    if (B) send(B, n * 3);
    if (I) send(I, n * 2);
  }

  /** of the placements `which` of rec those that can be in the picture while this.pose holds (`which` itself when all can):
   *  a placement is left out only when its sphere - grown by the camera's allowed move, and by its allowed turn at the
   *  sphere's far side - lies wholly outside one of the frustum's planes as they were when the pose was taken. A point of
   *  the sphere seen by the camera now is at most that far from a point the camera saw then (turned back about the eye, moved
   *  back with it), so a placement with any point in the frustum now is kept */
  inView(rec, which) {
    const P = this.pose, pl = P.planes, S = rec.sphere, ex = P.x, ey = P.y, ez = P.z;
    let out = null;
    for (let k = 0; k < which.length; k++) {
      const j = which[k], x = S[j * 4], y = S[j * 4 + 1], z = S[j * 4 + 2], r0 = S[j * 4 + 3] + CULL_MOVE;
      const dx = x - ex, dy = y - ey, dz = z - ez, r = r0 + CULL_TURN * (Math.sqrt(dx * dx + dy * dy + dz * dz) + r0);
      let inside = true;
      for (let q = 0; q < 24; q += 4) if (pl[q] * x + pl[q + 1] * y + pl[q + 2] * z + pl[q + 3] < -r) { inside = false; break; }
      if (inside) { if (out) out.push(j); } else if (!out) out = which.slice(0, k);
    }
    return out || which;
  }

  /** before the frame is drawn: the buffers hold the placements that can be in camera's picture. The pick is kept while the
   *  camera stays within CULL_TURN / CULL_MOVE of where it was made and projects the same (inView); then - and for a model
   *  whose LOD pick changed (pack) - it is made anew. camera: the frame's, its matrices up to date */
  cull(camera) {
    if (!this.lodRecs || (this.mode !== 'high' && this.mode !== 'low')) return;      // (no models drawn: nothing to pick)
    const e = camera.matrixWorld.elements, pr = camera.projectionMatrix.elements, q = camera.quaternion;
    let P = this.pose;
    if (P) {
      const dx = e[12] - P.x, dy = e[13] - P.y, dz = e[14] - P.z;
      const dot = Math.abs(q.x * P.qx + q.y * P.qy + q.z * P.qz + q.w * P.qw) / Math.sqrt((q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w) * (P.qx * P.qx + P.qy * P.qy + P.qz * P.qz + P.qw * P.qw));
      let same = dx * dx + dy * dy + dz * dz < CULL_MOVE * CULL_MOVE && dot >= P.cos;
      for (let i = 0; same && i < 16; i++) if (pr[i] !== P.proj[i]) same = false;
      if (same) return;
    } else P = this.pose = { planes: new Float64Array(24), proj: new Float64Array(16), cos: Math.cos(CULL_TURN / 2) * (1 + 1e-9) };
    // (a little inside the allowed move and turn: the test above is in rounded numbers)
    P.x = e[12]; P.y = e[13]; P.z = e[14]; P.qx = q.x; P.qy = q.y; P.qz = q.z; P.qw = q.w;
    for (let i = 0; i < 16; i++) P.proj[i] = pr[i];
    // the frustum's planes (inward normals of length 1, world): rows of projection x view, as THREE.Frustum
    const m = CULL_M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse).elements, pl = P.planes;
    const plane = (i, a, b, c, d) => { const l = Math.hypot(a, b, c) || 1; pl[i] = a / l; pl[i + 1] = b / l; pl[i + 2] = c / l; pl[i + 3] = d / l; };
    plane(0, m[3] - m[0], m[7] - m[4], m[11] - m[8], m[15] - m[12]);
    plane(4, m[3] + m[0], m[7] + m[4], m[11] + m[8], m[15] + m[12]);
    plane(8, m[3] + m[1], m[7] + m[5], m[11] + m[9], m[15] + m[13]);
    plane(12, m[3] - m[1], m[7] - m[5], m[11] - m[9], m[15] - m[13]);
    plane(16, m[3] - m[2], m[7] - m[6], m[11] - m[10], m[15] - m[14]);
    plane(20, m[3] + m[2], m[7] + m[6], m[11] + m[10], m[15] + m[14]);
    for (const rec of this.lodRecs) {
      for (let k = 0; k < rec.meshes.length; k++) {
        if (!rec.meshes[k]) continue;
        const list = this.inView(rec, rec.sets[k]), now = rec.drawn[k];
        let same = now !== null && now.length === list.length;
        for (let i = 0; same && i < list.length; i++) if (now[i] !== list[i]) same = false;
        if (!same) this.write(rec, k, list);
      }
    }
  }

  /** every placement of the LOD pick in the buffers again: for a render that is not the camera's (the static casters'
   *  shadow maps - shadows.js beforeStatic) */
  uncull() {
    if (!this.pose) return;
    this.pose = null;
    for (const rec of this.lodRecs) {
      for (let k = 0; k < rec.meshes.length; k++) if (rec.meshes[k] && rec.drawn[k] !== rec.sets[k] && (!rec.drawn[k] || rec.drawn[k].length !== rec.sets[k].length)) this.write(rec, k, rec.sets[k]);
    }
  }

  /** triangles drawn for all placements in the current mode */
  get triangles() { return this.mode === 'off' ? 0 : this.counts[this.mode].tris; }
}
