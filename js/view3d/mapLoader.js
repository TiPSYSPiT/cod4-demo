/* Loads the exported map (maps3d/<map>/, written by tools/export/export_maps.py) into three.js
 * objects: the textured, lightmapped world, the props (props.js) and the objectives.
 * Without exported data the minimap image becomes a ground plane (or a grid). CoD world
 * coordinates stay as they are (+Z up); the camera's up vector is Z. */
import * as THREE from 'three';
import { blendOptions, isMultiply, coverageOptions } from './blend.js';
import { fetchJSON, fetchBinary, checkedView } from './data.js';
import { loadTexture } from './textures.js';
import { Props } from './props.js';
import { LightGrid, ProbeSet, materialShading, gameWorld, setLights } from './lighting.js';
import { matInfo } from './matinfo.js';

/** the rest of a long job in a task of its own (a message, not a timer: no wait): the browser draws and reacts in between -
 *  the 3D view's start ran as one task of 0.9 s (its WebGL context, the world, the props' lighting, the sound). Only where
 *  the browser compiles shaders in parallel (Chrome: the longest frame gap of a load 0.8 -> 0.6 s); without (Firefox, which
 *  compiles them while it draws) the split start left a longer gap (0.73 -> 0.93 s, measured): there it stays one piece */
let splitting = true;
export function setTaskSplitting(on) { splitting = !!on; }
export const taskSplitting = () => splitting;
export const nextTask = () => (splitting ? new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => { c.port1.close(); r(); }; c.port2.postMessage(0); }) : Promise.resolve());

const C4 = window.C4;
const BASE = 'maps3d/';
const LIGHTMAP_SCALE = 2.0;          // the composite lightmap (scene lighting, blended decals): x 2
let manifest = null;

/** maps3d/index.json (cached); null when there is none */
async function loadManifest() {
  if (manifest !== null) return manifest;
  try { manifest = await fetchJSON(BASE + 'index.json', { cache: 'no-cache' }); } catch (err) { console.warn('maps3d/index.json:', err.message); manifest = { maps: {} }; }
  return manifest;
}

/** raw map name of the demo -> the exported map to use (exact name, else the registry alias) */
export async function resolveMap(raw) {
  const m = await loadManifest();
  const name = String(raw || '').toLowerCase();
  if (Object.hasOwn(m.maps, name)) return name;            // (own keys: "__proto__" is no map)
  const key = C4.maps && C4.maps.resolve(name);
  return key && Object.hasOwn(m.maps, key) ? key : null;
}

const ARRAYS = { float32: Float32Array, int8: Int8Array, uint8: Uint8Array, uint16: Uint16Array, uint32: Uint32Array };
/** a layout entry {type, offset, length (bytes)} of world.bin as a typed array (checked: data.js) */
function view(buf, a, what = 'world.bin') { const T = ARRAYS[a.type]; return checkedView(T, buf, a.offset, a.length / T.BYTES_PER_ELEMENT, what); }

// (the texture loader: textures.js; the other modules import it from here)
export { loadTexture };

/** material of one draw group (see world.json groups) */
function makeMaterial(g, tex, lightmaps) {
  // (forceSinglePass: three.js draws a transparent double-sided material twice - back faces, then front - and
  // re-derives its program before each pass; the game draws it once)
  const opts = { side: g.doubleSided ? THREE.DoubleSide : THREE.FrontSide, forceSinglePass: true };
  if (tex) opts.map = tex;
  else opts.color = new THREE.Color(g.color || (g.water ? '#3c5560' : '#8a8a84'));
  const lm = g.lightmap >= 0 ? lightmaps[g.lightmap] : null;
  const multiply = isMultiply(g.blend);
  if (lm && !multiply) { opts.lightMap = lm; opts.lightMapIntensity = LIGHTMAP_SCALE * Math.PI; }
  if (g.alphaTest && g.textureAlpha && !worldAlpha(g)) {          // (else the shader's own test: worldAlpha)
    opts.alphaTest = g.alphaTest === 'gt0' ? 0.05 : 0.5;
    if (!g.blend) Object.assign(opts, coverageOptions());          // (the cut-out's edge antialiased: blend.js)
  }
  if (g.water) { opts.transparent = true; opts.opacity = 0.75; opts.depthWrite = false; }
  // the game's blend factors (blend.js): multiply decals (also the 2x ones, destcolor/srccolor), additive
  // light shafts (invdestcolor/one), premultiplied decals; the framebuffer's alpha stays 1
  Object.assign(opts, blendOptions(g.blend));
  if (g.decal || g.blend) { opts.polygonOffset = true; opts.polygonOffsetFactor = -1; opts.polygonOffsetUnits = -4; }
  const mat = new THREE.MeshBasicMaterial(opts);
  mat.name = g.material;
  mat.userData.matinfo = matInfo(g.decal ? 'decal' : 'world', g, { alpha: worldAlpha(g) });
  // a shadow caster's material: only in the shadow maps (shadows.js draws it with a depth material)
  if (g.shadowOnly) mat.visible = false;
  // a material the game's colour pass never draws (no lit / emissive technique, e.g. wc/caulk_shadow): not
  // drawn, and no shadow either (shadows.js)
  if (g.noDraw) { mat.visible = false; mat.userData.noDraw = true; }
  return mat;
}

/** how the game's world shaders draw a material's alpha (their pixel shaders, tools/export/d3dshader.py): the blended technique sets
 *  (b0, defined in common_mp: lm_*_b0*; a blend state on the lit pass) output colour map alpha x vertex alpha and blend - the ground
 *  layers (dirt, gravel, rubble, grass decals) fade out at their edges; the alpha-tested ones (t0: lm_*_t0*; an alpha test, no
 *  blending) cut at colour map alpha x vertex alpha >= 0.5 and draw opaque. -> 'blend' | 'blend128' (blended, and the state's GE128
 *  alpha test drops what is under 0.5) | 'cut' | null (opaque, or a multiply / additive blend, which the vertex alpha does not
 *  enter). tools/audit/material_audit.py checks every map against this rule */
function worldAlpha(g) {
  if (g.blend === 'one/invsrcalpha' || g.blend === 'srcalpha/invsrcalpha') return g.alphaTest === 'ge128' ? 'blend128' : 'blend';
  if (g.blend) return null;
  return g.alphaTest ? 'cut' : null;
}

/** the vertex alpha (worldAlpha) for a material without the game's world shading (lighting.js gameWorld does the same) */
function vertexAlphaCut(mat, mode = 'cut') {
  mat.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec4 color;
varying float vVa;`)
      .replace('#include <fog_vertex>', `#include <fog_vertex>
vVa = color.a;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying float vVa;`)
      .replace('#include <opaque_fragment>', mode.startsWith('blend') ? `diffuseColor.a *= vVa;
if (diffuseColor.a ${mode === 'blend128' ? '< 0.5' : '<= 0.0'}) discard;
#include <opaque_fragment>` : `if (diffuseColor.a * vVa < 0.5) discard;
diffuseColor.a = 1.0;
#include <opaque_fragment>`);
  };
  mat.needsUpdate = true;
  return mat;
}

/* ---------- brush models with render surfaces ---------- */

/** Is a brush model hidden when the map starts? maps/mp/_load.gsc setupExploders (the stock script and Promod's are the same):
 *  a script_brushmodel with script_exploder (or script_prefab_exploder, which it copies) and the targetname "exploder" or
 *  "exploderchunk" gets hide() and notsolid() - the debris an exploder shows when it fires. No other map script of the game
 *  touches these entities (mp_bog's glass panes and their shattered twins, mp_cargoship's hold panels, mp_countdown's missile:
 *  single player leftovers no multiplayer script names), so everything else is drawn. Not drawn either: a model no entity
 *  places, and a gametype's object (script_gameobjectname: _gameobjects.gsc deletes those of the other gametypes; none has
 *  render surfaces in the 26 maps). -> the reason or null */
function brushModelHidden(m) {
  if (!m.origin) return 'no entity';
  const k = m.keys || {};
  if ((k.script_exploder != null || k.script_prefab_exploder != null) && (m.targetname === 'exploder' || m.targetname === 'exploderchunk')) return 'exploder';
  if (k.script_gameobjectname) return 'gametype object';
  return null;
}

/** The map's brush models with render surfaces (world.json "brushModels", groups with "brushModel": tools/export/export_maps.py
 *  brush_model_surfaces): their vertices are in the model's own space, the game draws them at the entity's origin and angles.
 *  The vertices of the models that are shown are moved there in the world's own buffers (P positions, N normals int8 x 4,
 *  I indices) - a brush model's vertices are its own (no world surface, no other model uses them), so the world mesh draws them
 *  with the material, lightmap and shading of their groups, casts their shadow and the traces (fx.js worldTracer) hit them
 *  where they are. The entities are drawn in their state at the map's start; what a script or the demo does to them later
 *  (an exploder firing) is not followed. -> {hidden: Set of groups not to draw, models: [{index, targetname, origin, hidden,
 *  triangles}]} or null (no such models; data exported before they were told apart: drawn as it was) */
function placeBrushModels(info, P, N, I) {
  const list = info.brushModels;
  if (!list || !list.length) return null;
  const out = { hidden: new Set(), models: [] }, known = new Set();
  const moved = new Uint8Array(P.length / 3);
  const rad = Math.PI / 180;
  for (const m of list) {
    const hidden = brushModelHidden(m);
    out.models.push({ index: m.index, targetname: m.targetname || null, origin: m.origin || null, hidden, triangles: m.triangles });
    const o = m.origin || [0, 0, 0], a = m.angles || [0, 0, 0], turned = !!(a[0] || a[1] || a[2]);
    // AnglesToAxis (pitch, yaw, roll): world = origin + x forward + y left + z up
    const sp = Math.sin(a[0] * rad), cp = Math.cos(a[0] * rad), sy = Math.sin(a[1] * rad), cy = Math.cos(a[1] * rad), sr = Math.sin(a[2] * rad), cr = Math.cos(a[2] * rad);
    const f = [cp * cy, cp * sy, -sp], l = [sr * sp * cy - cr * sy, sr * sp * sy + cr * cy, sr * cp], u = [cr * sp * cy + sr * sy, cr * sp * sy - sr * cy, cr * cp];
    for (const gi of m.groups || []) {
      const g = info.groups[gi];
      if (!g || g.brushModel !== m.index) continue;
      known.add(g);
      if (hidden) { out.hidden.add(g); continue; }
      for (let k = g.start; k < g.start + g.count; k++) {
        const v = I[k];
        if (moved[v]) continue;
        moved[v] = 1;
        const p = 3 * v, n = 4 * v, x = P[p], y = P[p + 1], z = P[p + 2];
        if (!turned) { P[p] = x + o[0]; P[p + 1] = y + o[1]; P[p + 2] = z + o[2]; continue; }
        const nx = N[n], ny = N[n + 1], nz = N[n + 2];
        for (let c = 0; c < 3; c++) {
          P[p + c] = o[c] + x * f[c] + y * l[c] + z * u[c];
          N[n + c] = Math.max(-127, Math.min(127, Math.round(nx * f[c] + ny * l[c] + nz * u[c])));
        }
      }
    }
  }
  // (a group of a brush model the list does not place: not drawn at the world origin either)
  for (const g of info.groups) if (g.brushModel != null && !known.has(g)) out.hidden.add(g);
  return out;
}

/* ---------- the map's files ---------- */

/** a promise that is awaited later: a failure before that is no "unhandled rejection" */
export const quiet = p => { p.catch(() => null); return p; };

/** The files of an exported map, all asked for at once (they were fetched one after the other: nine round trips before the
 *  props' first texture): world.json, then world.bin, the light grid with its sight model and colours and the reflection
 *  probes as soon as world.json names them; props.json with its two binaries, the dynamic entities' two files (dynents.json,
 *  dynents.bin - where the map has them: Props.fetchDyn) and entities.json with the script models'
 *  collision beside them. Nothing here needs the 3D view, so the files can be asked for before it exists (view3d.js
 *  prefetch3d). -> {name, gameLighting, onProgress (world.bin's, set by loadWorld), and the promises info, world,
 *  lightGrid, probes, propFiles, entities} */
export function fetchMapFiles(name, { gameLighting = true } = {}) {
  const dir = BASE + name + '/';
  const F = { name, gameLighting, onProgress: null };
  F.info = quiet(fetchJSON(dir + 'world.json'));
  F.world = quiet(F.info.then(info => {
    // the length world.bin must have: the end of its last array (the layout); checked on arrival (data.js)
    const expected = Math.max(...Object.values(info.layout).map(a => a.offset + a.length));
    return fetchBinary(dir + info.file, { expected, onProgress: f => { if (F.onProgress) F.onProgress(f); } });
  }));
  // the light grid: the game's lighting of players and props; the reflection probes: the specular maps of the world,
  // props and players (lighting.js)
  F.lightGrid = quiet(F.info.then(info => (gameLighting ? LightGrid.load(dir, info.lightGrid, info.sight, info.lights) : null)));
  F.probes = quiet(F.info.then(info => (gameLighting ? ProbeSet.load(dir, info.probes) : null)));
  F.propFiles = quiet(Props.fetch(dir));
  F.entities = quiet(fetchEntities(dir));
  return F;
}

/** entities.json (objectives, spawns, script models) and the script models' collision (script_coll.bin: model space,
 *  float32 x 9 per triangle, then a uint8 surface type each) -> {ents, collision: ArrayBuffer or null} */
async function fetchEntities(dir) {
  const ents = await fetchJSON(dir + 'entities.json');
  let collision = null;
  if (ents.collision && ents.collision.triangles) {
    collision = await fetchBinary(dir + ents.collision.file).catch(err => { console.warn('script model collision:', err.message); return null; });
  }
  return { ents, collision };
}

/** the world mesh + props + objectives of an exported map -> {group, info, bounds}. files: fetchMapFiles() of this map,
 *  started earlier (asked for again if its world.json failed then). step(key, 'start' | 'end', note): the load's steps
 *  (main.js, loadSteps.js) - 'world' (its geometry: world.bin's progress comes through onProgress), 'light' (the light grid
 *  and the reflection probes), 'props' (the map models built) */
export async function loadWorld(mapName, { onProgress, gameLighting = true, files = null, step = () => {} } = {}) {
  await nextTask();                                         // (after the view's WebGL context: a task of its own)
  const t0 = performance.now();
  let F = files && files.name === mapName && files.gameLighting === gameLighting ? files : null;
  if (F) { try { await F.info; } catch (err) { F = null; } }
  if (!F) F = fetchMapFiles(mapName, { gameLighting });
  F.onProgress = onProgress;
  const info = await F.info;
  const buf = await F.world;
  const L = info.layout;
  // the brush models with render surfaces (script_brushmodel entities): to their entities; the groups of the hidden ones
  // leave info.groups, so nothing draws or traces them (fx.js worldTracer reads info.groups)
  const P = view(buf, L.position), N = view(buf, L.normal), I = view(buf, L.index);
  const brush = placeBrushModels(info, P, N, I);
  if (brush && brush.hidden.size) info.groups = info.groups.filter(g => !brush.hidden.has(g));
  const geo = new THREE.BufferGeometry();
  // the world is drawn unlit (albedo x baked lightmap, as the game does); normals (int8 x4) and the
  // reflection probe per vertex are only needed for the reflections of materials with a specular map
  geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(view(buf, L.uv), 2));
  geo.setAttribute('uv1', new THREE.BufferAttribute(view(buf, L.uv2), 2, true));
  // the game's world shading (lighting.js gameWorld): normals, vertex colours, the reflection probe
  // and the primary light of each vertex
  const gameWorldOn = gameLighting && L.probe && L.light && info.gameLightmaps && info.gameLightmaps.length;
  // the vertex colours: the world shading multiplies by them, the alpha-tested decals fade by their alpha
  geo.setAttribute('color', new THREE.BufferAttribute(view(buf, L.color), 4, true));
  if (gameWorldOn) {
    geo.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(N, 4), 3, 0, true));
    geo.setAttribute('probe', new THREE.BufferAttribute(view(buf, L.probe), 1));
    geo.setAttribute('light', new THREE.BufferAttribute(view(buf, L.light), 1));
  }
  geo.setIndex(new THREE.BufferAttribute(I, 1));
  geo.computeBoundingSphere();

  const loader = new THREE.TextureLoader();
  const texCache = new Map();
  const texture = (file, repeat) => {
    if (!file) return null;
    if (texCache.has(file)) return texCache.get(file);
    const t = loadTexture(BASE + file, loader);
    t.flipY = false;                                        // D3D texture coordinates: v = 0 at the top
    t.colorSpace = THREE.NoColorSpace;                      // gamma-space math, like the game
    if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; }
    texCache.set(file, t);
    return t;
  };
  const lightmaps = (info.lightmaps || []).map(f => {
    const t = f ? texture(mapName + '/' + f, false) : null;
    if (t) t.channel = 1;                                   // sample with the lightmap coordinates (uv1)
    return t;
  });
  // the game's lightmaps (secondary: both layers with the light direction in alpha, primary: the sun's
  // visibility), read by the game's formula
  const gameLms = (gameWorldOn ? info.gameLightmaps : []).map(e => e && {
    secondary: texture(mapName + '/' + e.secondary, false), primary: e.primary ? texture(mapName + '/' + e.primary, false) : null });
  // the map's primary lights (the sun, lamps) for the world and model shaders
  if (gameLighting) setLights(info.lights, info.sun && info.sun.index != null ? info.sun.index : 1);
  const materials = [];
  let skipped = 0, last = null;
  for (const g of info.groups) {
    // nothing to draw: untextured decals / blended surfaces (portal glows, signs whose image is unknown)
    if (!g.texture && !g.water && (g.decal || g.blend)) { skipped++; continue; }
    // brush models: the export puts the groups of one material side by side, model by model - drawn as one group
    // (mp_cargoship's 40 hold panels: 6 materials, not 82 draw calls)
    const same = g.brushModel != null ? JSON.stringify({ ...g, start: 0, count: 0, brushModel: 0 }) : null;
    if (same && last && last.same === same && last.group.start + last.group.count === g.start) { last.group.count += g.count; continue; }
    geo.addGroup(g.start, g.count, materials.length);
    last = { same, group: geo.groups[geo.groups.length - 1] };
    // the game's lightmap shading also for alpha-blended surfaces (decals, signs, posters): the older
    // lightmap<N>.webp does not match the lightmap coordinates any more (black patches); multiply and
    // additive blends stay unlit
    const game = gameWorldOn && g.lightmap >= 0 && (!g.blend || g.blend === 'one/invsrcalpha') && !g.water && gameLms[g.lightmap];
    const m = makeMaterial(g, texture(g.texture, true), game ? [] : lightmaps), alpha = worldAlpha(g);
    if (game) gameWorld(m, gameLms[g.lightmap], materialShading(g, f => texture(f, true)), alpha);
    else if (alpha) vertexAlphaCut(m, alpha);
    // draw order: opaque, alpha tested, decals, blended
    m.userData.order = g.blend || g.water ? 3 : g.decal ? 2 : g.alphaTest ? 1 : 0;
    materials.push(m);
  }
  const mesh = new THREE.Mesh(geo, materials);
  mesh.name = 'world';
  mesh.matrixAutoUpdate = false;
  // groups sorted so transparent ones draw last (three sorts objects, not groups)
  geo.groups.sort((a, b) => materials[a.materialIndex].userData.order - materials[b.materialIndex].userData.order);
  const group = new THREE.Group();
  group.add(mesh);
  const out = { group, info, mesh, skippedGroups: skipped, props: null, sites: [], brushModels: brush ? brush.models : [] };
  out.worldMs = performance.now() - t0;
  step('world', 'end');
  // the light grid: the game's lighting of players and props (lighting.js)
  out.lightGrid = null;
  out.probes = null;
  step('light', 'start');
  if (gameLighting) {
    try { out.lightGrid = await F.lightGrid; } catch (err) { console.warn('light grid not loaded:', err); }
    // the reflection probes (specular maps of the world, props and players)
    try { out.probes = await F.probes; } catch (err) { console.warn('reflection probes not loaded:', err); }
  }
  step('light', 'end', !gameLighting ? 'scene lights' : out.lightGrid ? '' : 'not loaded');
  step('props', 'start');
  try {
    const pf = await F.propFiles;
    const tp = performance.now();
    // (with the map's dynamic entities, lit at their origins with the reflection probe the game picks there: props.js)
    // (the props' light grid samples first, in slices of ~8 ms - then the props in a task of their own)
    const pre = pf && splitting ? await Props.lightSamples(pf, out.lightGrid) : null;
    if (pf) await nextTask();
    out.props = pf ? Props.build(pf, f => texture(f, true), out.lightGrid, out.probes, pre) : null;
    if (out.props) group.add(out.props.group);
    out.propsMs = performance.now() - tp;
    step('props', 'end', out.props ? '' : 'none');
  } catch (err) { console.warn('props not loaded:', err); step('props', 'end', 'not loaded'); }
  // the objectives, and the map's script models (destructible cars, ...: scriptModels.js)
  try {
    const { ents, collision } = await F.entities;
    out.sites = sitesOf(ents);
    out.entities = { spawns: ents.spawns || [], hurt: ents.hurt || [] };       // (mapMarks.js)
    out.scriptModels = ents.scriptModels || [];
    if (collision) {
      const n = ents.collision.triangles;
      out.scriptCollision = { models: ents.collision.models, P: checkedView(Float32Array, collision, 0, 9 * n, ents.collision.file),
        S: checkedView(Uint8Array, collision, 36 * n, n, ents.collision.file) };
    }
  } catch (err) { out.scriptModels = out.scriptModels || []; }
  return out;
}

/* ---------- objectives: S&D bomb sites (labels A / B) ---------- */
function sitesOf(ents) {
  const sites = [];
  for (const e of ents.objectives || []) {
    if (e.origin && e.targetname === 'bombzone' && e.label) sites.push({ label: e.label.replace(/^_/, '').toUpperCase(), origin: e.origin });
  }
  return sites;
}

/** fallback without exported geometry: the compass image as a ground plane (or a grid) */
export function groundPlane(match) {
  const R = match.rect, z = match.zRange[0] - 2;
  const group = new THREE.Group();
  const w = R.maxX - R.minX, h = R.maxY - R.minY;
  const geo = new THREE.PlaneGeometry(w, h);
  const mat = new THREE.MeshBasicMaterial({ color: 0x1b222c });
  const plane = new THREE.Mesh(geo, mat);
  plane.position.set((R.minX + R.maxX) / 2, (R.minY + R.maxY) / 2, z);
  group.add(plane);
  const img = match.mapEntry && match.mapEntry.image;
  if (img && match.calibrated) {
    new THREE.TextureLoader().load(C4.maps.IMAGE_DIR + img, t => {
      t.colorSpace = THREE.NoColorSpace;
      mat.map = t; mat.color.set(0xffffff); mat.needsUpdate = true;
    });
  }
  const grid = new THREE.GridHelper(Math.max(w, h), Math.round(Math.max(w, h) / 256), 0x3a4656, 0x252d38);
  grid.rotation.x = Math.PI / 2;
  grid.position.set(plane.position.x, plane.position.y, z + 0.5);
  grid.material.transparent = true; grid.material.opacity = 0.35;
  group.add(grid);
  return { group, plane };
}
