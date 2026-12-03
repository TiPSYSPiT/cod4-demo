/* Demo validation (dev tool): parse every demo with the viewer's parser, check the data for
 * plausibility and test the player positions against the exported 3D map (world + props).
 *
 *   py tools/serve.py 8766 --directory ..          (the folder above the project: the site under /cod4-demo/)
 *   http://127.0.0.1:8766/cod4-demo/tools/validate/validate.html?dir=/cod4-demo/demos/
 *
 * Results: window.validation (JSON) and window.validationMd (docs/validation.md body). */
const C4 = window.C4;
const PF = C4.collect.PF;
const MAPS3D = new URL('../../maps3d/', location.href).href;
const $ = id => document.getElementById(id);
const status = t => { $('status').textContent = t; };
/** fetch with retries (the local dev server sometimes drops a connection under load) */
async function fetchOk(url, tries = 3) {
  for (let i = 1; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(url + ': HTTP ' + r.status); return r; }
    catch (err) { if (i >= tries) throw err; await new Promise(res => setTimeout(res, 500 * i)); }
  }
}
/** a map's binary -> ArrayBuffer: stored gzipped (<file>.gz, tools/export/datafile.py; unpacked here as js/view3d/data.js
 *  does), else the plain file of an older export */
async function fetchBin(url) {
  const r = await fetch(url + '.gz').catch(() => null);
  if (r && r.ok) {
    const b = new Uint8Array(await r.arrayBuffer());
    if (b[0] !== 0x1f || b[1] !== 0x8b) return b.buffer;          // (a server that unpacked it on the way)
    return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  }
  return (await fetchOk(url)).arrayBuffer();
}

const SAMPLE_EVERY = 8;          // every n-th position sample of a player is tested against the geometry
const STEP = 18;                 // a floor up to this far above the feet counts (stairs, slopes, interpolation)
const ON_FLOOR = 6;              // feet within this distance of a floor = standing
const CELL = 64;                 // grid cell of the triangle index (world units)

/* ---------------- demo list + parsing ---------------- */
async function listDemos(dir) {
  const out = [];
  const html = await (await fetchOk(dir)).text();
  for (const m of html.matchAll(/href="([^"]+)"/g)) {
    const href = decodeURIComponent(m[1]);
    if (href.startsWith('?') || href.startsWith('..') || href.startsWith('/')) continue;
    if (href.endsWith('/')) out.push(...await listDemos(dir + href));
    else if (/\.dm_1$/i.test(href)) out.push(dir + href);
  }
  return out.sort();
}

function parse(buffer, fileInfo) {
  return new Promise((resolve, reject) => {
    const w = C4.createParserWorker();
    const timer = setTimeout(() => { w.terminate(); reject(new Error('timeout')); }, 240000);
    w.onmessage = ev => {
      const m = ev.data;
      if (m.type === 'done') { clearTimeout(timer); w.terminate(); resolve(m.data); }
      else if (m.type === 'error') { clearTimeout(timer); w.terminate(); reject(new Error(m.message)); }
    };
    w.onerror = e => { clearTimeout(timer); w.terminate(); reject(new Error(e.message)); };
    w.postMessage({ buffer, fileInfo }, [buffer]);
  });
}

/* ---------------- map geometry: triangle grid for vertical rays, prop boxes ---------------- */
let manifest = null;
let charIndex = null;
// the viewer's own animation choice (animator.js) and weapon mapping (actors.js)
let anim = null;
async function animTools() {
  if (!anim) {
    const [{ Match }, { Animator }, { AnimationLibrary }, { weaponModelName, isPromod }, { Controllers }] = await Promise.all([
      import('../../js/app/match.js'), import('../../js/view3d/animator.js'), import('../../js/view3d/characters.js'), import('../../js/view3d/actors.js'),
      import('../../js/view3d/controllers.js')]);
    const { LightGrid, ProbeSet } = await import('../../js/view3d/lighting.js');
    const lib = new AnimationLibrary(MAPS3D + '_characters/');
    const ok = await lib.load();
    // Phase 3: all clip files at once (the viewer loads them on demand)
    if (ok) await Promise.all([...new Set(Object.values(lib.meta.clips).map(c => c.file))].map(f => lib.fetchFile(f)));
    let table = null;
    // (weapons.json format 2: weapon -> its world models by variant, Promod's apart - actors.js weaponModelName)
    try { const j = await (await fetchOk(MAPS3D + '_characters/weapons.json')).json(); table = j && j.weapons ? j : null; } catch (err) { table = null; }
    const { demoEffectList, shotImpacts, shotTracer } = await import('../../js/view3d/fx.js');
    const { HitBoxes } = await import('../../js/view3d/hitboxes.js');
    let common = null;
    try { common = await (await fetchOk(MAPS3D + '_fx/common.json')).json(); } catch (err) { common = null; }
    anim = { Match, Animator, Controllers, LightGrid, ProbeSet, lib: ok ? lib : null, table, weaponModelName, isPromod, grids: new Map(),
      demoEffectList, shotImpacts, shotTracer, HitBoxes, fxCommon: common, fxMaps: new Map() };
  }
  return anim;
}
const NO_WEAPON_MODEL = /^(none|knife|defaultweapon|briefcase_bomb|briefcase_bomb_defuse|airstrike|artillery|helicopter|radar|.*_detonator|c4|claymore|flash_grenade|frag_grenade_short|cobra_.*|hind_.*|destructible_car|explodable_barrel)(_mp)?$/;
// Phase 3: categories of the game's animation names (pb_*, pl_*, pt_*, mp_mantle_*)
const NO_STANCE = /jump|land|mantle|death|stumble|shellshock|pain|chicken|laststand/;
const animStance = n => /prone/.test(n) ? 'prone' : /crouch|_cr_|crch/.test(n) ? 'crouch' : 'stand';
const animCategory = n => /death/.test(n) ? 'death' : /mantle/.test(n) ? 'mantle' : /jump|land/.test(n) ? 'jump / land' : /bombplant/.test(n) ? 'bomb plant'
  : /sprint|run_fast/.test(n) ? 'sprint' : /turn/.test(n) ? 'turn' : /crawl/.test(n) ? 'crawl' : /run/.test(n) ? 'run' : /walk/.test(n) ? 'walk'
  : /grenade|throw|pullpin/.test(n) ? 'grenade' : /stumble|pain|shellshock/.test(n) ? 'hit / stumble' : /alert|ads|aim|idle|hold/.test(n) ? 'idle / aim' : 'other';
const torsoCategory = n => /reload/.test(n) ? 'reload' : /melee/.test(n) ? 'melee' : /grenade|throw|pullpin/.test(n) ? 'grenade'
  : /shoot|fire/.test(n) ? 'fire' : /pullout/.test(n) ? 'weapon raise' : /flinch/.test(n) ? 'flinch' : 'full-body clip as torso';
const geoCache = new Map();
const SURFACES = ['default', 'bark', 'brick', 'carpet', 'cloth', 'concrete', 'dirt', 'flesh', 'foliage', 'glass', 'grass', 'gravel', 'ice', 'metal',
  'mud', 'paper', 'plaster', 'rock', 'sand', 'snow', 'water', 'wood', 'asphalt', 'ceramic', 'plastic', 'rubber', 'cushion', 'fruit', 'paintedmetal'];

async function mapGeometry(raw) {
  if (!manifest) manifest = await (await fetchOk(MAPS3D + 'index.json')).json();
  let name = String(raw || '').toLowerCase();
  if (!manifest.maps[name]) { const k = C4.maps.resolve(name); name = k && manifest.maps[k] ? k : null; }
  if (!name) return null;
  if (geoCache.has(name)) return geoCache.get(name);
  geoCache.clear();                                   // one map in memory at a time
  const t0 = performance.now();
  const info = await (await fetchOk(MAPS3D + name + '/world.json')).json();
  const bin = await fetchBin(MAPS3D + name + '/' + info.file);
  const L = info.layout;
  const P = new Float32Array(bin, L.position.offset, L.position.length / 4);
  const I = new Uint32Array(bin, L.index.offset, L.index.length / 4);
  const tris = [];                                    // [Float32Array coords, source] chunks
  let worldCount = 0;
  {
    let n = 0;
    for (const g of info.groups) if (!g.decal && !g.blend && !g.water) n += g.count / 3;
    const T = new Float32Array(n * 9);
    let k = 0;
    for (const g of info.groups) {
      if (g.decal || g.blend || g.water) continue;
      for (let i = g.start; i < g.start + g.count; i++) { const v = I[i] * 3; T[k++] = P[v]; T[k++] = P[v + 1]; T[k++] = P[v + 2]; }
    }
    tris.push(T); worldCount = n;
  }
  // props: LOD 0 triangles of every placement (not foliage), and boxes for the inside test
  const pj = await (await fetchOk(MAPS3D + name + '/props.json')).json();
  const pbin = await fetchBin(MAPS3D + name + '/' + pj.file);
  const sec = pj.sections;
  const inst = new Float32Array(pbin, sec.instances.offset, sec.instances.length / 4);
  const PP = new Float32Array(pbin, sec.position.offset, sec.position.length / 4);
  const PI = new Uint16Array(pbin, sec.index.offset, sec.index.length / 2);
  const FOLIAGE = /foliage|grass|bush|shrub|tree|plant|leaf|leaves|vine|weed|flower|ivy|hedge|reed|fern/i;
  let propTris = 0;
  const boxes = [];
  for (let i = 0; i < pj.instanceCount; i++) {
    const m = pj.models[inst[i * 14]];
    if (FOLIAGE.test(m.name)) continue;
    if (m.lods && m.lods.length) propTris += m.lods[0].indexCount / 3;
    if (m.mins) boxes.push(i);
  }
  const PT = new Float32Array(propTris * 9);
  const propOf = new Int32Array(propTris);
  let k = 0, t = 0;
  const xf = (o, x, y, z, out) => {                  // model space -> world (placement of instance at o)
    const s = inst[o + 13];
    out[0] = inst[o + 1] + s * (x * inst[o + 4] + y * inst[o + 7] + z * inst[o + 10]);
    out[1] = inst[o + 2] + s * (x * inst[o + 5] + y * inst[o + 8] + z * inst[o + 11]);
    out[2] = inst[o + 3] + s * (x * inst[o + 6] + y * inst[o + 9] + z * inst[o + 12]);
  };
  const tmp = [0, 0, 0];
  for (let i = 0; i < pj.instanceCount; i++) {
    const o = i * 14, mi = inst[o], m = pj.models[mi];
    if (FOLIAGE.test(m.name) || !m.lods || !m.lods.length) continue;
    const lod = m.lods[0];
    for (let j = lod.indexStart; j < lod.indexStart + lod.indexCount; j++) {
      const v = (lod.vertexStart + PI[j]) * 3;
      xf(o, PP[v], PP[v + 1], PP[v + 2], tmp);
      PT[k++] = tmp[0]; PT[k++] = tmp[1]; PT[k++] = tmp[2];
      if (j % 3 === 2) propOf[t++] = mi;
    }
  }
  tris.push(PT);
  // grid over all triangles
  const b = info.bounds;
  const g = { minX: b.mins[0] - 64, minY: b.mins[1] - 64, nx: 0, ny: 0 };
  g.nx = Math.ceil((b.maxs[0] + 64 - g.minX) / CELL); g.ny = Math.ceil((b.maxs[1] + 64 - g.minY) / CELL);
  const all = [tris[0], tris[1]];
  const counts = new Uint32Array(g.nx * g.ny + 1);
  const cellsOf = (T, i, fn) => {
    const o = i * 9;
    const x0 = Math.min(T[o], T[o + 3], T[o + 6]), x1 = Math.max(T[o], T[o + 3], T[o + 6]);
    const y0 = Math.min(T[o + 1], T[o + 4], T[o + 7]), y1 = Math.max(T[o + 1], T[o + 4], T[o + 7]);
    const cx0 = Math.max(0, Math.floor((x0 - g.minX) / CELL)), cx1 = Math.min(g.nx - 1, Math.floor((x1 - g.minX) / CELL));
    const cy0 = Math.max(0, Math.floor((y0 - g.minY) / CELL)), cy1 = Math.min(g.ny - 1, Math.floor((y1 - g.minY) / CELL));
    if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 4096) return;           // huge sky / terrain shells
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) fn(cy * g.nx + cx);
  };
  for (let c = 0; c < 2; c++) for (let i = 0; i < all[c].length / 9; i++) cellsOf(all[c], i, cell => counts[cell + 1]++);
  for (let i = 1; i < counts.length; i++) counts[i] += counts[i - 1];
  const fill = counts.slice();
  const items = new Uint32Array(counts[counts.length - 1]);
  for (let c = 0; c < 2; c++) for (let i = 0; i < all[c].length / 9; i++) { const id = c ? (i | 0x80000000) >>> 0 : i; cellsOf(all[c], i, cell => { items[fill[cell]++] = id; }); }
  // prop boxes grid (inside test): instance list per cell
  const boxCells = new Map();
  for (const i of boxes) {
    const o = i * 14, m = pj.models[inst[o]], s = inst[o + 13];
    const dims = [0, 1, 2].map(a => (m.maxs[a] - m.mins[a]) * s);
    if (Math.min(...dims) < 16) continue;            // thin things (wires, signs, poles): no "inside"
    const corners = [];
    for (const x of [m.mins[0], m.maxs[0]]) for (const y of [m.mins[1], m.maxs[1]]) for (const z of [m.mins[2], m.maxs[2]]) { xf(o, x, y, z, tmp); corners.push([tmp[0], tmp[1]]); }
    const cx0 = Math.max(0, Math.floor((Math.min(...corners.map(c => c[0])) - g.minX) / CELL)), cx1 = Math.min(g.nx - 1, Math.floor((Math.max(...corners.map(c => c[0])) - g.minX) / CELL));
    const cy0 = Math.max(0, Math.floor((Math.min(...corners.map(c => c[1])) - g.minY) / CELL)), cy1 = Math.min(g.ny - 1, Math.floor((Math.max(...corners.map(c => c[1])) - g.minY) / CELL));
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) { const key = cy * g.nx + cx; if (!boxCells.has(key)) boxCells.set(key, []); boxCells.get(key).push(i); }
  }
  // the obstacles of the 3D view's bullet and debris traces (fx.js worldTracer): every world group but
  // the decals, and the props' collision triangles (props.js propCollision)
  const [{ worldTracer }, { propCollision }] = await Promise.all([import('../../js/view3d/fx.js'), import('../../js/view3d/props.js')]);
  let coll = null;
  if (pj.collision) { try { coll = await fetchBin(MAPS3D + name + '/' + pj.collision.file); } catch (err) { coll = null; } }
  const tracer = worldTracer(P, I, info.groups, propCollision(pj, inst, coll));
  // the map's script models (destructible cars ...) and the bounds of every model they can show
  let ents = {};
  try { ents = await (await fetchOk(MAPS3D + name + '/entities.json')).json(); } catch (err) { ents = {}; }
  // their collision (script_coll.bin, as mapLoader.js reads it)
  let scriptCollision = null;
  if (ents.collision && ents.collision.triangles) {
    try {
      const buf = await fetchBin(MAPS3D + name + '/' + ents.collision.file), n = ents.collision.triangles;
      scriptCollision = { models: ents.collision.models, P: new Float32Array(buf, 0, 9 * n), S: new Uint8Array(buf, 36 * n, n) };
    } catch (err) { scriptCollision = null; }
  }
  const geo = { name, info, grid: g, counts, items, world: tris[0], props: tris[1], propOf, pj, inst, boxCells, tracer,
    scriptSpawns: ents.scriptModels || [], modelBounds: ents.modelBounds || {}, scriptCollision,
    worldTriangles: worldCount, propTriangles: propTris, ms: Math.round(performance.now() - t0) };
  geoCache.set(name, geo);
  return geo;
}

/** highest floor at or below z: {z, prop: model index or -1} or null */
function floorBelow(geo, x, y, z) {
  const g = geo.grid;
  const cx = Math.floor((x - g.minX) / CELL), cy = Math.floor((y - g.minY) / CELL);
  if (cx < 0 || cy < 0 || cx >= g.nx || cy >= g.ny) return null;
  const cell = cy * g.nx + cx;
  let best = null, bestProp = -1;
  for (let k = geo.counts[cell]; k < geo.counts[cell + 1]; k++) {
    const id = geo.items[k];
    const isProp = id >= 0x80000000, i = isProp ? id - 0x80000000 : id;
    const T = isProp ? geo.props : geo.world, o = i * 9;
    const ax = T[o], ay = T[o + 1], bx = T[o + 3], by = T[o + 4], cx2 = T[o + 6], cy2 = T[o + 7];
    const d = (by - cy2) * (ax - cx2) + (cx2 - bx) * (ay - cy2);
    if (Math.abs(d) < 1e-6) continue;
    const l1 = ((by - cy2) * (x - cx2) + (cx2 - bx) * (y - cy2)) / d;
    const l2 = ((cy2 - ay) * (x - cx2) + (ax - cx2) * (y - cy2)) / d;
    const l3 = 1 - l1 - l2;
    if (l1 < -1e-4 || l2 < -1e-4 || l3 < -1e-4) continue;
    const hz = l1 * T[o + 2] + l2 * T[o + 5] + l3 * T[o + 8];
    if (hz <= z + STEP && (best === null || hz > best)) { best = hz; bestProp = isProp ? geo.propOf[i] : -1; }
  }
  return best === null ? null : { z: best, prop: bestProp };
}

/** prop instance whose (shrunk) box contains the point, or -1 */
function insideProp(geo, x, y, z) {
  const g = geo.grid;
  const list = geo.boxCells.get(Math.floor((y - g.minY) / CELL) * g.nx + Math.floor((x - g.minX) / CELL));
  if (!list) return -1;
  const inst = geo.inst;
  for (const i of list) {
    const o = i * 14, m = geo.pj.models[inst[o]], s = inst[o + 13];
    const dx = x - inst[o + 1], dy = y - inst[o + 2], dz = z - inst[o + 3];
    // local = R^T * d / s  (rows of R are forward, left, up)
    const lx = (dx * inst[o + 4] + dy * inst[o + 5] + dz * inst[o + 6]) / s;
    const ly = (dx * inst[o + 7] + dy * inst[o + 8] + dz * inst[o + 9]) / s;
    const lz = (dx * inst[o + 10] + dy * inst[o + 11] + dz * inst[o + 12]) / s;
    const shrink = 6 / s;
    if (lx > m.mins[0] + shrink && lx < m.maxs[0] - shrink && ly > m.mins[1] + shrink && ly < m.maxs[1] - shrink &&
        lz > m.mins[2] + shrink && lz < m.maxs[2] - shrink) return i;
  }
  return -1;
}

/* ---------------- checks of one demo ---------------- */
async function checkDemo(url, data) {
  const d = data, m = d.meta;
  const issues = [];
  const issue = (level, check, text, detail) => issues.push({ level, check, text, detail });
  const playersAB = d.players.filter(p => p.team === 'A' || p.team === 'B');
  const live = d.kills.filter(k => k.phase === 'live');
  const res = {
    file: url.replace(/^.*\/demos\//, ''), size: m.fileSize, map: m.map, gametype: m.gametype, mod: m.mod || '',
    ruleset: m.ruleset || '', protocol: m.protocolLabel, durationMs: m.durationMs,
    players: { A: playersAB.filter(p => p.team === 'A').length, B: playersAB.filter(p => p.team === 'B').length,
      spectators: d.players.length - playersAB.length, withPositions: Object.keys(d.positions).length },
    teams: d.teams.map(t => ({ key: t.key, name: t.name, wins: t.wins })),
    rounds: { total: d.rounds.length, match: d.rounds.filter(r => r.kind === 'round').length, kinds: {} },
    kills: { total: d.kills.length, live: live.length, teamkills: live.filter(k => k.teamkill).length,
      suicides: d.kills.filter(k => k.suicide).length, world: d.kills.filter(k => k.world).length,
      headshots: live.filter(k => k.headshot).length },
    bomb: { planted: d.events.filter(e => e.type === 'bomb_planted').length, defused: d.events.filter(e => e.type === 'bomb_defused').length,
      exploded: d.rounds.filter(r => /explod/i.test(r.reason || '')).length },
    parse: { cleanEnd: m.cleanEnd, truncated: m.truncated, bytesSkipped: m.stats ? m.stats.bytesSkipped : null,
      snapshots: m.stats ? m.stats.snapshots : null, snapshotsDropped: m.stats ? m.stats.snapshotsDropped : null,
      warnings: d.warnings.slice() },
    issues
  };
  for (const r of d.rounds) res.rounds.kinds[r.kind] = (res.rounds.kinds[r.kind] || 0) + 1;

  // kill feed icons (C4.weapons.killIcons: the side panel's, the 3D kill feed's and the exports' mapping):
  // every kill, the icon it gets, the special cases, and the weapons shown as text for want of an icon
  const KI = res.killIcons = { kills: d.kills.length, withIcon: 0, icons: {}, weapons: {}, missing: {}, heuristic: 0,
    special: { headshot: 0, suicide: 0, grenade: 0, knife: 0, falling: 0, car: 0, teamkill: 0, bomb: 0, world: 0 } };
  for (const k of d.kills) {
    const ic = C4.weapons.killIcons(k), wpn = k.weaponName && k.weaponName !== 'none' ? k.weaponName : k.mod || 'unknown';
    KI.weapons[wpn] = (KI.weapons[wpn] || 0) + 1;
    if (ic.weapon) { KI.withIcon++; KI.icons[ic.weapon.file] = (KI.icons[ic.weapon.file] || 0) + 1; if (ic.weapon.heuristic) KI.heuristic++; }
    else KI.missing[wpn + ' ("' + ic.text + '")'] = (KI.missing[wpn + ' ("' + ic.text + '")'] || 0) + 1;
    const S = KI.special;
    if (ic.headshot) S.headshot++;
    if (k.suicide) S.suicide++;
    if (ic.weapon && ic.weapon.file === 'grenade.png') S.grenade++;
    if (ic.weapon && ic.weapon.file === 'knife.png') S.knife++;
    if (k.falling) S.falling++;
    if (k.car) S.car++;
    if (k.teamkill) S.teamkill++;
    if (k.bomb) S.bomb++;
    if (k.world) S.world++;
  }
  if (Object.keys(KI.missing).length) issue('info', 'killfeed', 'kills shown with the weapon name for want of an icon', top(KI.missing, 6));

  // parse state
  if (m.truncated || !m.cleanEnd) issue('info', 'parse', 'recording ends without the end-of-demo marker (stopped mid-stream)');
  if (m.stats && m.stats.bytesSkipped) issue('warn', 'parse', 'damaged part skipped: ' + m.stats.bytesSkipped + ' bytes');
  if (m.stats && m.stats.snapshotsDropped) issue('warn', 'parse', m.stats.snapshotsDropped + ' snapshots could not be decoded (delta base missing)');
  for (const w of d.warnings) issue('warn', 'parse', w);

  // timeline gaps: no position sample of any player for > 1 s inside the map window
  const times = [];
  for (const P of Object.values(d.positions)) for (let i = 0; i < P.t.length; i++) times.push(P.t[i]);
  times.sort((a, b) => a - b);
  const mw = m.mapWindow || { start: 0, end: m.durationMs };
  // a gap that ends at a round restart is the map restart itself (expected); others are not explained
  let gaps = 0, restartGaps = 0, maxGap = 0, maxGapAt = 0;
  for (let i = 1; i < times.length; i++) {
    const g = times[i] - times[i - 1];
    if (times[i] < mw.start || times[i - 1] > mw.end || g <= 1000) continue;
    // the server reloads the map at a restart (knife -> match, halftime, overtime): no snapshots for ~7 s
    const near = t => Math.abs(t - times[i]) <= 10000 || Math.abs(t - times[i - 1]) <= 10000;
    if (d.rounds.some(r => near(r.segStart)) || (d.halftimes || []).some(near) || d.phases.some(p => near(p.start))) { restartGaps++; continue; }
    gaps++;
    if (g > maxGap) { maxGap = g; maxGapAt = times[i - 1]; }
  }
  res.timeline = { gaps, restartGaps, maxGapMs: maxGap, maxGapAt };
  if (restartGaps) issue('info', 'timeline', restartGaps + ' gap(s) > 1 s at a restart, halftime or phase change (expected: the server reloads the map, ~7 s)');
  if (gaps) issue(maxGap > 5000 ? 'warn' : 'info', 'timeline', gaps + ' gap(s) > 1 s without any position sample, longest ' + (maxGap / 1000).toFixed(1) + ' s at ' + C4.ui_fmt(maxGapAt) + ' (' + C4.rounds.phaseAt(d.phases, maxGapAt) + ')');

  // kills: duplicates, double deaths, deaths without a killfeed entry
  const dup = [];
  for (let i = 1; i < d.kills.length; i++) for (let j = i - 1; j >= 0 && d.kills[i].t - d.kills[j].t <= 200; j--) {
    const a = d.kills[i], b = d.kills[j];
    if (a.attacker === b.attacker && a.victim === b.victim) dup.push(a);
  }
  res.kills.duplicates = dup.length;
  if (dup.length) issue('error', 'kills', dup.length + ' duplicate kill(s) (same attacker and victim within 200 ms)', dup.slice(0, 5).map(k => C4.ui_fmt(k.t)));
  // a victim killed twice in the same round without being alive in between
  // match rounds only: in the knife round, warm-up and after the match players respawn
  const segOf = t => { for (const r of d.rounds) if (r.kind === 'round' && t >= r.segStart && t < r.segEnd) return r; return null; };
  let doubles = 0;
  const lastDeath = new Map();
  for (const k of d.kills) {
    if (k.victim >= 64) continue;
    const prev = lastDeath.get(k.victim), r = segOf(k.t);
    if (prev && r && segOf(prev.t) === r && m.gametype === 'sd') {
      const P = d.positions[k.victim];
      let alive = false;
      if (P) for (let i = 0; i < P.t.length; i++) if (P.t[i] > prev.t + 300 && P.t[i] < k.t - 50 && !(P.flags[i] & PF.DEAD) && (P.flags[i] & PF.TRANSMITTED)) { alive = true; break; }
      if (!alive) doubles++;
    }
    lastDeath.set(k.victim, k);
  }
  res.kills.doubleDeaths = doubles;
  if (doubles) issue('warn', 'kills', doubles + ' player(s) killed twice in one S&D round without a sample alive in between');
  // deaths seen in the positions (alive -> dead flag) without a kill of that victim within 1 s
  let unmatched = 0, deathsSeen = 0;
  const killsBy = new Map();
  for (const k of d.kills) { if (!killsBy.has(k.victim)) killsBy.set(k.victim, []); killsBy.get(k.victim).push(k.t); }
  for (const [cl, P] of Object.entries(d.positions)) {
    let wasAlive = false;
    for (let i = 0; i < P.t.length; i++) {
      const dead = !!(P.flags[i] & PF.DEAD);
      if (dead && wasAlive && (P.flags[i] & PF.TRANSMITTED)) {
        deathsSeen++;
        const ks = killsBy.get(Number(cl)) || [];
        if (!ks.some(t => Math.abs(t - P.t[i]) <= 1000)) unmatched++;
      }
      wasAlive = !dead;
    }
  }
  res.kills.deathsSeen = deathsSeen; res.kills.deathsWithoutKill = unmatched;
  if (unmatched) issue(unmatched > 2 ? 'warn' : 'info', 'kills', unmatched + ' of ' + deathsSeen + ' deaths seen in the positions have no killfeed entry within 1 s');
  // scoreboard vs killfeed
  const mm = d.diagnostics.scoreboardMismatches || [];
  res.kills.scoreboardMismatches = mm.length;
  const midMatch = d.rounds.some(r => r.startedBeforeRecording) || (d.initialScore && (d.initialScore.A || d.initialScore.B));
  if (mm.length) issue('info', 'stats', mm.length + ' player(s) whose scoreboard K/D differs from the killfeed count' +
    (midMatch ? ' (expected: the scoreboard includes the rounds before the recording started)' : ''),
    mm.slice(0, 6).map(x => x.name + ': scoreboard ' + (x.shown || []).join('/') + ', killfeed ' + (x.killfeed || []).join('/')));

  // teams: kills between known teams, teamkill flag, kills per round vs opponents present
  const noTeam = live.filter(k => !k.world && !k.suicide && k.attacker < 64 && (!k.attackerTeam || !k.victimTeam)).length;
  if (noTeam) issue('warn', 'teams', noTeam + ' live kill(s) with an unknown team of attacker or victim');
  const tkWrong = live.filter(k => k.attackerTeam && k.victimTeam && !k.suicide && (k.attackerTeam === k.victimTeam) !== !!k.teamkill).length;
  if (tkWrong) issue('error', 'teams', tkWrong + ' kill(s) whose teamkill flag disagrees with the teams');
  if (m.gametype === 'sd') {
    let over = 0;
    for (const r of d.rounds) {
      if (r.kind !== 'round') continue;
      const present = { A: new Set(), B: new Set() };
      for (const [cl, P] of Object.entries(d.positions)) {
        const p = d.players.find(x => x.client === Number(cl));
        if (!p || (p.team !== 'A' && p.team !== 'B')) continue;
        for (let i = 0; i < P.t.length; i++) if (P.t[i] >= r.segStart && P.t[i] < r.segEnd) { present[p.team].add(cl); break; }
      }
      const enemyKills = { A: 0, B: 0 };
      for (const k of d.kills) if (k.t >= r.segStart && k.t < r.segEnd && !k.teamkill && !k.suicide && !k.world && k.attackerTeam && k.victimTeam) enemyKills[k.attackerTeam]++;
      for (const t of ['A', 'B']) {
        const opp = present[t === 'A' ? 'B' : 'A'].size;
        if (opp && enemyKills[t] > opp) over++;
      }
    }
    if (over) issue('error', 'teams', over + ' round/team(s) with more enemy kills than opponents present');
  }
  // score: round wins vs teams vs the server's team scores
  const wins = { A: 0, B: 0 };
  for (const r of d.rounds) if (r.kind === 'round' && r.winnerTeam) wins[r.winnerTeam]++;
  const init = d.initialScore || { A: 0, B: 0 };
  const server = d.diagnostics.serverScore;
  res.score = { A: (init.A || 0) + wins.A, B: (init.B || 0) + wins.B, server };
  for (const t of d.teams) {
    if (t.wins !== res.score[t.key]) issue('error', 'stats', 'team ' + t.name + ': ' + t.wins + ' wins, but rounds add up to ' + res.score[t.key]);
    if (server && server[t.key] != null && server[t.key] !== t.wins) issue('warn', 'stats', 'team ' + t.name + ': ' + t.wins + ' wins vs server team score ' + server[t.key]);
  }
  const noWinner = d.rounds.filter(r => r.kind === 'round' && r.end != null && !r.winnerTeam).length;
  if (noWinner) issue('warn', 'rounds', noWinner + ' finished round(s) without a winner');
  const killsOutside = live.filter(k => k.round < 0).length;
  if (killsOutside) issue('warn', 'rounds', killsOutside + ' live kill(s) outside every round');
  // scoreboard team kill totals vs killfeed (credited live kills)
  for (const t of d.teams) {
    const sb = d.players.filter(p => p.team === t.key).reduce((a, p) => a + (p.kills || 0), 0);
    const kf = live.filter(k => k.attackerTeam === t.key && C4.build.kdRule(k).credit).length;
    if (Math.abs(sb - kf) > 2 && !d.rounds.some(r => r.startedBeforeRecording)) issue('info', 'stats', 'team ' + t.name + ': scoreboard kills ' + sb + ' vs killfeed ' + kf);
  }

  // positions vs the 2D compass rectangle and the 3D map
  const rect = m.minimap && m.minimap.corners ? { minX: Math.min(m.minimap.corners[0], m.minimap.corners[2]), maxX: Math.max(m.minimap.corners[0], m.minimap.corners[2]),
    minY: Math.min(m.minimap.corners[1], m.minimap.corners[3]), maxY: Math.max(m.minimap.corners[1], m.minimap.corners[3]) } : null;
  const known = C4.maps.entry(m.map);
  if (!rect) issue('warn', '2d', 'no compass rectangle (config string 823) - the 2D background is placed with maps.js or not at all');
  else if (known && known.bounds) {
    const kb = known.bounds;
    const off = (a, b) => Math.abs(a - b) > 1;
    if (off(Math.min(kb[0], kb[2]), rect.minX) || off(Math.max(kb[0], kb[2]), rect.maxX) || off(Math.min(kb[1], kb[3]), rect.minY) || off(Math.max(kb[1], kb[3]), rect.maxY))
      issue('warn', '2d', 'compass rectangle of the demo differs from maps.js (' + JSON.stringify(m.minimap.corners) + ' vs ' + JSON.stringify(kb) + ')');
  }
  let geo = null;
  try { geo = await mapGeometry(m.map); } catch (err) { issue('warn', '3d', 'map geometry could not be loaded: ' + err.message); }
  if (!geo) issue('warn', '3d', 'no exported 3D map for ' + m.map);
  const pos = { samples: 0, outsideRect: 0, outsideWorld: 0, onWorld: 0, onProp: 0, air: 0, noFloor: 0, insideProp: 0, insideBy: {}, onPropBy: {}, worstOutside: null,
    airHeights: { '6-16': 0, '16-32': 0, '32-64': 0, '64-128': 0, '128+': 0 }, stillAir: 0, stillSpots: {} };
  const bucket = h => h < 16 ? '6-16' : h < 32 ? '16-32' : h < 64 ? '32-64' : h < 128 ? '64-128' : '128+';
  const wb = geo && geo.info.bounds;
  // the 3D view's script models (scriptModels.js): an air sample in the box of one (at its state at that
  // time: destroyed cars sit lower) stands on it
  let script = null;
  pos.onScript = 0; pos.onScriptBy = {};
  if (geo) {
    const [{ Match }, { ScriptModels }] = await Promise.all([import('../../js/app/match.js'), import('../../js/view3d/scriptModels.js')]);
    script = new ScriptModels(new Match(d, { teamColor: () => '#888' }), geo.scriptSpawns, null, null, null);
    script.setCollision(geo.scriptCollision);
    const items = script.items, n = d.scriptEnts ? d.scriptEnts.length : 0;
    const destroyed = items.filter(it => it.states.some(s => /destroyed/.test(s[2] || ''))).length;
    res.scriptModels = { entities: items.length, demoRecords: n, linked: script.linkedCount, spawns: geo.scriptSpawns.length,
      destroyed, props: geo.pj.models.map(m => m.name), models: [...new Set(items.flatMap(it => it.states.map(s => s[2]).concat(it.spawn ? [it.spawn.model] : [])).filter(m => m && m[0] !== '*'))] };
  }
  const onScriptModel = (x, y, z, t) => {
    for (const it of script.items) {
      const st = script.stateAt(it, t), b = st && geo.modelBounds[st.model];
      if (!b) continue;
      // into the model's frame (yaw only: the cars stand level once they settle)
      const yaw = -st.angles[1] * Math.PI / 180, dx = x - st.origin[0], dy = y - st.origin[1];
      const lx = dx * Math.cos(yaw) - dy * Math.sin(yaw), ly = dx * Math.sin(yaw) + dy * Math.cos(yaw), lz = z - st.origin[2];
      if (lx >= b[0][0] - 2 && lx <= b[1][0] + 2 && ly >= b[0][1] - 2 && ly <= b[1][1] + 2 && lz >= b[0][2] && lz <= b[1][2] + ON_FLOOR) return st.model;
    }
    return null;
  };
  for (const [cl, P] of Object.entries(d.positions)) {
    for (let i = 0; i < P.t.length; i += SAMPLE_EVERY) {
      if ((P.flags[i] & PF.DEAD) || !(P.flags[i] & PF.TRANSMITTED)) continue;
      if (P.t[i] < mw.start || P.t[i] > mw.end) continue;
      if (C4.rounds.phaseAt(d.phases, P.t[i]) !== 'live') continue;     // warm-up: players climb anywhere
      const x = P.x[i], y = P.y[i], z = P.z[i];
      pos.samples++;
      if (rect && (x < rect.minX - 64 || x > rect.maxX + 64 || y < rect.minY - 64 || y > rect.maxY + 64)) pos.outsideRect++;
      if (!geo) continue;
      if (x < wb.mins[0] - 64 || x > wb.maxs[0] + 64 || y < wb.mins[1] - 64 || y > wb.maxs[1] + 64 || z < wb.mins[2] - 64 || z > wb.maxs[2] + 64) {
        pos.outsideWorld++; if (!pos.worstOutside) pos.worstOutside = { client: Number(cl), t: P.t[i], x, y, z }; continue;
      }
      const f = floorBelow(geo, x, y, z);
      if (!f) pos.noFloor++;
      else if (z - f.z <= ON_FLOOR) {
        if (f.prop >= 0) { pos.onProp++; const n = geo.pj.models[f.prop].name; pos.onPropBy[n] = (pos.onPropBy[n] || 0) + 1; } else pos.onWorld++;
      } else if (script && onScriptModel(x, y, z, P.t[i])) {
        const n = onScriptModel(x, y, z, P.t[i]); pos.onScript++; pos.onScriptBy[n] = (pos.onScriptBy[n] || 0) + 1;
      } else {
        pos.air++; pos.airHeights[bucket(z - f.z)]++;
        // not moving vertically (neighbour samples at the same height): standing on something not exported
        const still = i > 0 && i + 1 < P.t.length && P.t[i + 1] - P.t[i - 1] <= 200 && Math.abs(P.z[i + 1] - z) < 0.5 && Math.abs(P.z[i - 1] - z) < 0.5;
        if (still) { pos.stillAir++; const key = Math.round(x / 64) * 64 + ',' + Math.round(y / 64) * 64 + ',' + Math.round(z); pos.stillSpots[key] = (pos.stillSpots[key] || 0) + 1; }
      }
      const ip = insideProp(geo, x, y, z + 40);
      if (ip >= 0) { pos.insideProp++; const n = geo.pj.models[geo.inst[ip * 14]].name; pos.insideBy[n] = (pos.insideBy[n] || 0) + 1; }
    }
  }
  res.positions = pos;

  // characters: every body / head the demo uses must be exported; stances; players without a model
  if (!charIndex) { try { charIndex = await (await fetchOk(MAPS3D + '_characters/index.json')).json(); } catch (err) { charIndex = {}; } }
  const used = new Map(), factions = { A: new Set(), B: new Set() };
  let alivePlayers = 0, withoutModel = 0;
  for (const [cl, list] of Object.entries(d.playerModels || {})) {
    const p = d.players.find(x => x.client === Number(cl));
    for (const e of list) for (const n of [e.body, ...e.attach].filter(x => x && /^(body|head)_/.test(x))) {
      used.set(n, (used.get(n) || 0) + 1);
      if (p && (p.team === 'A' || p.team === 'B') && n.startsWith('body_')) factions[p.team].add(n.split('_')[2]);
    }
  }
  const stances = { stand: 0, crouch: 0, prone: 0 };
  let transitions = 0;
  for (const [cl, P] of Object.entries(d.positions)) {
    const p = d.players.find(x => x.client === Number(cl));
    if (!p || (p.team !== 'A' && p.team !== 'B')) continue;
    let prev = null, alive = false;
    for (let i = 0; i < P.t.length; i++) {
      if ((P.flags[i] & PF.DEAD) || !(P.flags[i] & PF.TRANSMITTED)) continue;
      alive = true;
      const st = P.flags[i] & PF.PRONE ? 'prone' : P.flags[i] & PF.CROUCH ? 'crouch' : 'stand';
      stances[st]++;
      if (prev && prev !== st) transitions++;
      prev = st;
    }
    if (alive) { alivePlayers++; if (!((d.playerModels || {})[cl] || []).some(e => [e.body, ...e.attach].some(n => n && n.startsWith('body_')))) withoutModel++; }
  }
  const missing = [...used.keys()].filter(n => !charIndex[n]);
  res.characters = { models: Object.fromEntries(used), missing, factions: { A: [...factions.A], B: [...factions.B] }, stances, transitions, alivePlayers, withoutModel };
  if (missing.length) issue('warn', 'characters', missing.length + ' character model(s) not exported - those players are drawn as capsules', missing);
  if (withoutModel) issue('warn', 'characters', withoutModel + ' of ' + alivePlayers + ' playing clients have no model in the demo - capsules');
  // animations: the clips the viewer plays (Phase 3: the game's own legs / torso animations from the
  // demo, Phase 2 fallback: chosen from the movement), weapons held, deaths, bomb plants
  const A = await animTools();
  if (A.lib) {
    const M = new A.Match(d, { teamColor: () => '#888888' }), an = new A.Animator(M, A.lib), lib = A.lib, ctl = new A.Controllers(M, lib);
    const ctrl = { samples: 0, bad: 0, legsOff: { '0-5': 0, '5-20': 0, '20-45': 0, '45+': 0 }, lean: 0, slope: 0, maxSpine: 0 };
    // the game's model lighting: the map's light grid at the players' lighting origins
    const gname = geo ? geo.name : null;
    if (gname && !A.grids.has(gname)) {
      let g = null;
      try {
        const wi = await (await fetchOk(MAPS3D + gname + '/world.json')).json();
        g = await A.LightGrid.load(MAPS3D + gname + '/', wi.lightGrid, wi.sight, wi.lights);
        if (g && wi.probes) g.probes = await A.ProbeSet.load(MAPS3D + gname + '/', wi.probes, { texture: false });
      } catch (err) { g = null; }
      A.grids.set(gname, g);
    }
    const grid = gname ? A.grids.get(gname) : null;
    const light = { samples: 0, grid: 0, default: 0, below: 0, sun: 0, dark: 0, traced: 0, traces: 0, blocked: 0, changed: 0,
                    probes: 0, probeSeen: 0, probeInCell: 0, probeSame: 0, demos: 1, fogDemos: d.meta.fog ? 1 : 0, noSight: grid && !grid.sight ? 1 : 0 }, ls = {}, lsB = {};
    const legsCat = {}, torsoCat = {}, weapons = {}, unresolved = {}, unmapped = {}, deathCat = {};
    let samples = 0, game = 0, noState = 0, notExported = 0, badWeight = 0, missingClip = 0, torsoSamples = 0;
    let stanceChecked = 0, stanceAgree = 0, pov = 0, povGame = 0;
    for (const [cl, P] of Object.entries(d.positions)) {
      const p = d.players.find(x => x.client === Number(cl));
      if (!p || (p.team !== 'A' && p.team !== 'B')) continue;
      for (let i = 0; i < P.t.length; i += SAMPLE_EVERY) {
        const t = P.t[i];
        if (!(P.flags[i] & PF.TRANSMITTED) || (P.flags[i] & PF.DEAD)) continue;
        const s = M.sampleAt(Number(cl), t);
        if (!s) continue;
        const st = s.prone ? 'prone' : s.crouch ? 'crouch' : 'stand';
        const layers = an.alive(Number(cl), t, s, st) || [];
        samples++;
        if (P.flags[i] & PF.FROM_PS) pov++;
        if (an.source === 'game') {
          game++;
          // the game's angle controllers (controllers.js) of this sample
          const c = ctl.at(Number(cl), t);
          if (c) {
            ctrl.samples++;
            if (![...c.angles, ...c.tag, ...c.offset].every(Number.isFinite)) ctrl.bad++;
            const off = Math.abs(c.tag[1]);
            ctrl.legsOff[off < 5 ? '0-5' : off < 20 ? '5-20' : off < 45 ? '20-45' : '45+']++;
            if (P.lean && Math.abs(P.lean[i]) > 0.05) ctrl.lean++;
            if (P.torsoPitch && (P.torsoPitch[i] || P.waistPitch[i])) ctrl.slope++;
            ctrl.maxSpine = Math.max(ctrl.maxSpine, Math.abs(c.angles[0] + c.angles[3]));
          }
          if (P.flags[i] & PF.FROM_PS) povGame++;
        } else if (!P.legs || !(P.legs[i] & 0x1ff)) noState++;
        else { notExported++; const n = lib.tree[P.legs[i] & 0x1ff] || '#' + (P.legs[i] & 0x1ff); unmapped[n] = (unmapped[n] || 0) + 1; }
        const sum = layers.filter(l => !l.torso).reduce((a, l) => a + l.weight, 0);   // torso layers override the upper body
        if (Math.abs(sum - 1) > 0.02) badWeight++;
        if (layers.some(l => !lib.has(l.key))) missingClip++;
        if (an.source === 'game') {
          const legs = lib.treeName(P.legs[i]);
          legsCat[animCategory(legs)] = (legsCat[animCategory(legs)] || 0) + 1;
          if (!NO_STANCE.test(legs)) { stanceChecked++; if (animStance(legs) === st) stanceAgree++; }
          const tl = layers.find(l => l.torso);
          if (tl) { torsoSamples++; const c = torsoCategory(tl.key); torsoCat[c] = (torsoCat[c] || 0) + 1; }
        }
        const lz = s.z + (st === 'prone' ? 12 : st === 'crouch' ? 20 : 32);
        if (grid && grid.sample(s.x, s.y, lz, ls)) {
          light.samples++; light[ls.source]++;
          if (ls.sun > 0.5) light.sun++;
          if ((ls.cube[12] + ls.cube[13] + ls.cube[14]) / 3 < 0.1 && ls.sun < 0.5) light.dark++;
          // the sight traces of flagged grid points (R_IsValidLightGridSample) and what they change
          // against counting every flagged point as blocked
          if (ls.traces) {
            light.traced++; light.traces += ls.traces; light.blocked += ls.suppressed;
            grid.useSight = false; grid.sample(s.x, s.y, lz, lsB); grid.useSight = true;
            let dmax = Math.abs(ls.sun - lsB.sun);
            for (let k = 0; k < 18; k++) dmax = Math.max(dmax, Math.abs(ls.cube[k] - lsB.cube[k]));
            if (dmax > 0.02) light.changed++;
          }
          // the reflection probe of the player, as the game picks it: the nearest probe of the DPVS
          // cell; compared with the nearest probe a sight trace reaches (the rule before the cells)
          if (grid.probes) {
            light.probes++;
            const pc = {}, k = grid.probes.nearest(s.x, s.y, lz, pc);
            if (pc.cell >= 0) light.probeInCell++;
            if (k && grid.sight && !grid.sight.blocked([s.x, s.y, lz], grid.probes.origins[k])) light.probeSeen++;
            if (grid.sight) {
              const O = grid.probes.origins, order = [];
              for (let j = 1; j < O.length; j++) order.push([(O[j][0] - s.x) ** 2 + (O[j][1] - s.y) ** 2 + (O[j][2] - lz) ** 2, j]);
              order.sort((a, b) => a[0] - b[0]);
              let old = order.length ? order[0][1] : 0;
              for (let j = 0; j < Math.min(4, order.length); j++) if (!grid.sight.blocked([s.x, s.y, lz], O[order[j][1]])) { old = order[j][1]; break; }
              if (old === k) light.probeSame++;
            }
          }
        }
        const wn = M.weaponName(s.weapon, t);
        if (wn) {
          const model = A.weaponModelName(A.table && Object.assign({}, A.table, { usePromod: A.isPromod(M) }), wn);
          if (model) weapons[model] = (weapons[model] || 0) + 1;
          else if (!NO_WEAPON_MODEL.test(wn) && !/grenade/.test(wn)) unresolved[wn] = (unresolved[wn] || 0) + 1;
        }
      }
    }
    // deaths: the demo's corpse entities (the server's death animation) or the Phase 2 choice
    const C = d.corpses || [];
    let deaths = 0, deathsCorpse = 0, deathsFallback = 0, rootMax = 0, corpsesExported = 0;
    for (const c of C) {
      const n = lib.treeName(c.legs);
      if (n) { corpsesExported++; const k = animCategory(n); deathCat[k + ' ' + animStance(n)] = (deathCat[k + ' ' + animStance(n)] || 0) + 1; }
    }
    for (const k of d.kills) {
      if (k.victim >= 64 || !M.deathPos(k)) continue;
      deaths++;
      const c = C.find(x => x.client === k.victim && Math.abs(x.t0 - k.t) < 1500);
      if (c && lib.treeName(c.legs)) {
        deathsCorpse++;
        // (how far the server moved it: the death animation's delta and the drop)
        for (const s of c.states || []) rootMax = Math.max(rootMax, Math.hypot(s[3] - c.x, s[4] - c.y));
      } else if (an.fallbackOf(k)) deathsFallback++;
    }
    // bomb plants: the planter's legs animation 2.5 s before the "planted the bomb" event
    an.plantAt(-1, 0);
    let plantsAnimated = 0;
    const plantLegs = {};
    for (const pl of an.plants) {
      const s = M.sampleAt(pl.cl, pl.t - 2500);
      const layers = s ? an.alive(pl.cl, pl.t - 2500, s, s.prone ? 'prone' : s.crouch ? 'crouch' : 'stand') : null;
      if (layers && layers.some(l => /plant/.test(l.key))) plantsAnimated++;
      const top = layers && layers.filter(l => !l.torso).sort((x, y) => y.weight - x.weight)[0];
      const k = top ? top.key + (s && !M.weaponName(s.weapon, pl.t - 2500) ? ' (bomb case)' : '') : 'not visible';
      plantLegs[k] = (plantLegs[k] || 0) + 1;
    }
    // the sounds (sound.js): the shared aliases and the map's
    if (!A.sound) {
      try {
        // (the local server drops requests under load, and a failed import stays failed: retried under
        // another URL)
        let mod = null;
        for (let k = 0; k < 4 && !mod; k++) {
          try { mod = await import('../../js/view3d/sound.js' + (k ? '?retry=' + k : '')); } catch (err) { if (k === 3) throw err; await new Promise(r => setTimeout(r, 500)); }
        }
        mod.setSoundBase(MAPS3D);
        A.sound = { mod, common: await (await fetchOk(MAPS3D + '_sound/aliases.json')).json(), maps: new Map(), decoded: new Map() };
      } catch (err) { A.sound = { common: null, error: err.message }; }
    }
    if (A.sound.common && gname && !A.sound.maps.has(gname)) {
      let m = null;
      try { m = await (await fetchOk(MAPS3D + gname + '/sounds.json')).json(); } catch (err) { m = null; }
      A.sound.maps.set(gname, m);
    }
    const S = A.sound.common && gname ? new A.sound.mod.SoundSystem(A.sound.common, A.sound.maps.get(gname)) : null;
    if (!S) res.soundSkipped = A.sound.error || (gname ? 'no aliases' : 'no 3D map');
    let impactSounds = null;
    // the effects the demo records (fx.js demoEffectList) against the exported definitions: the map's
    // fx.json and the shared _fx/common.json
    if (gname && !A.fxMaps.has(gname)) {
      let m = null;
      try { m = await (await fetchOk(MAPS3D + gname + '/fx.json')).json(); } catch (err) { m = null; }
      A.fxMaps.set(gname, m);
    }
    const fxMap = gname ? A.fxMaps.get(gname) : null;
    if (A.fxCommon) {
      const defs = Object.assign({}, A.fxCommon.defs, fxMap ? fxMap.defs : {});
      const ev = A.demoEffectList(M, defs, A.fxCommon.weapons, (fxMap && fxMap.impacts) || A.fxCommon.impacts);
      const fxs = { demos: 1, kinds: {}, missing: {}, shots: 0, flashes: 0, noFlash: {} };
      for (const e of ev.list) fxs.kinds[e.kind] = (fxs.kinds[e.kind] || 0) + 1;
      for (const e of ev.missing) { const k = e.kind + ': ' + (e.name || 'no effect'); fxs.missing[k] = (fxs.missing[k] || 0) + 1; }
      for (const [cl, times] of Object.entries(d.shotsSeen || {})) for (const t of times) {
        fxs.shots++;
        const s = M.sampleAt(Number(cl), t), wn = s ? M.weaponName(s.weapon, t) : null, W = wn && A.fxCommon.weapons[wn];
        if (W && W.flash && defs[W.flash]) fxs.flashes++;
        else { const k = wn || 'unknown'; fxs.noFlash[k] = (fxs.noFlash[k] || 0) + 1; }
      }
      fxs.playFx = (d.fx3d && d.fx3d.playFx || []).length;
      fxs.empty = ev.empty || 0;
      // projectiles with the weapon's trail effect (rockets, launched grenades: fx.js setDemo)
      fxs.trails = (d.grenades || []).filter(g => { const W = A.fxCommon.weapons[g.weapon]; return W && W.trail && defs[W.trail] && g.segments && g.segments.length; }).length;
      // the bullets' impacts on the world (fx.js shotImpacts): shots traced, hits, with an effect, surfaces
      if (geo && geo.tracer) {
        const impacts = (fxMap && fxMap.impacts) || A.fxCommon.impacts;
        fxs.traced = 0; fxs.hit = 0; fxs.withEffect = 0; fxs.surfaces = {}; fxs.exits = 0; fxs.penetrated = 0; fxs.propHits = 0; fxs.hits = 0;
        fxs.scriptHits = 0; fxs.scriptBy = {};
        // the players as obstacles (fx.js shotTracer) against the server's flesh impacts of the same
        // shooter (EV_BULLET_HIT on flesh, otherEntityNum = shooter, within 100 ms of the shot)
        fxs.players = { shots: 0, stopped: 0, serverHit: 0, serverHitStopped: 0, noServerHitStopped: 0, fleshImpacts: 0, fleshMatched: 0, byBoxes: 0, byPose: 0 };
        // the players' bone boxes (hitboxes.js; the capsule where a model is missing)
        const hitBoxes = new A.HitBoxes(MAPS3D + '_characters/');
        await hitBoxes.loadFor(M);
        // in the animated pose at the shot: the demo's animation layers and the angle controllers
        if (lib) hitBoxes.setAnimation({ animator: an, anims: lib, controllers: ctl, ready: () => true });
        // the spread the client guesses: ADS from the legs animation (CG_IsPlayerADS); ?ads=off: hip only
        const adsTest = new URLSearchParams(location.search).get('ads') === 'off' ? null : hitBoxes.adsTest();
        // the client's view of the shot (fx.js): the frame 50 ms before the shot's snapshot, the recorder's
        // commandTime as the seed; ?view=snapshot: the shot's own snapshot and the demo time
        // ?own=off: the recorder's own shots guessed as the other players' (not from its player state)
        const shotView = new URLSearchParams(location.search).get('view') === 'snapshot' ? null : { lag: Number(new URLSearchParams(location.search).get('lag') || 50), seed: true,
          own: new URLSearchParams(location.search).get('own') !== 'off',
          muzzle: new URLSearchParams(location.search).get('muzzle') === 'off' ? null : (c, tt, s) => hitBoxes.muzzle(c, tt, s) };
        fxs.adsShots = 0;
        const matched = new Set(), ownFlesh = new Set();
        const flesh = new Map();
        for (const r of (d.fx3d && d.fx3d.impacts) || []) if (r[5] === 7) { if (!flesh.has(r[8])) flesh.set(r[8], []); flesh.get(r[8]).push(r[0]); }
        fxs.propTriangles = geo.tracer.propTriangles || 0;
        const tt = performance.now();
        if (!geo.tracer.built) { geo.tracer.build(); fxs.bvhMs = Math.round(performance.now() - tt); }
        const t1 = performance.now();
        for (const [cl, times] of Object.entries(d.shotsSeen || {})) for (const t of times) {
          // the world, the props and the script models (cars) where they stand at the shot (scriptModels.js trace)
          const tv = shotView ? t - shotView.lag : t;
          const tracer = A.shotTracer(script && script.coll ? script.tracerFor(geo.tracer, tv) : geo.tracer, M, tv, Number(cl), hitBoxes);
          const hits = A.shotImpacts(M, A.fxCommon.weapons, impacts, tracer, Number(cl), t, A.fxCommon.penetration, adsTest, shotView);
          if (hits && !hits.own && adsTest && adsTest(Number(cl), t)) fxs.adsShots++;
          if (hits) {
            const P = fxs.players, fl = flesh.get(Number(cl)) || [], server = fl.some(x => Math.abs(x - t) <= 100);
            P.shots++; if (hits.players) P.stopped++; if (hits.playerBoxes) P.byBoxes++; if (hits.playerPosed) P.byPose++;
            if (server) { P.serverHit++; if (hits.players) P.serverHitStopped++; } else if (hits.players) P.noServerHitStopped++;
            if (hits.players) for (const x of fl) if (Math.abs(x - t) <= 100) matched.add(cl + ':' + x);
            // the recorder's own shots (from its player state) and the server's hits of them
            if (hits.own) { P.ownShots = (P.ownShots || 0) + 1; for (const x of fl) if (Math.abs(x - t) <= 100) ownFlesh.add(cl + ':' + x); }
          }
          if (!hits) continue;
          fxs.traced++;
          const ex = hits.filter(h => h.exit).length;
          fxs.exits += ex; if (ex) fxs.penetrated++;
          if (hits.length) fxs.hit++;
          if (hits.some(h => h.name && defs[h.name])) fxs.withEffect++;
          for (const h of hits) if (!h.exit) {
            const k = SURFACES[h.surface] || h.surface; fxs.surfaces[k] = (fxs.surfaces[k] || 0) + 1;
            fxs.hits++; if (h.tri >= geo.tracer.worldTriangles) fxs.propHits++;
            if (h.tri < -1) { fxs.scriptHits++; }
          }
          // their sounds (sound.js impactCues): the impact type's table, exits included
          if (S) for (const h of hits) {
            impactSounds = impactSounds || { hits: 0, sound: 0, none: {} };
            impactSounds.hits++;
            const pre = { bullet_small: 'bullet_small', bullet_large: 'bullet_large', bullet_ap: 'bullet_ap', shotgun: 'bulletspray_small' }[h.impactType];
            if (pre && S.surface(pre + (h.exit ? '_exit' : ''), h.surface)) impactSounds.sound++;
            else { const k = (h.impactType || '?') + (h.exit ? ' exit' : '') + ' ' + (SURFACES[h.surface] || h.surface); impactSounds.none[k] = (impactSounds.none[k] || 0) + 1; }
          }
        }
        fxs.traceMs = performance.now() - t1;
        for (const [cl, fl] of flesh) for (const x of fl) {
          fxs.players.fleshImpacts++; if (matched.has(cl + ':' + x)) fxs.players.fleshMatched++;
          if (ownFlesh.has(cl + ':' + x)) { fxs.players.ownFlesh = (fxs.players.ownFlesh || 0) + 1; if (matched.has(cl + ':' + x)) fxs.players.ownFleshMatched = (fxs.players.ownFleshMatched || 0) + 1; }
        }
      }
      fxs.effectNames = Object.values((d.fx3d && d.fx3d.effectNames) || {}).length;
      // the debris models the demo's effects draw (model elements) against maps3d/_characters
      fxs.models = {}; fxs.modelsMissing = {};
      const seenDefs = new Set();
      for (const e of ev.list) {
        if (seenDefs.has(e.name)) continue;
        seenDefs.add(e.name);
        for (const el of defs[e.name].elems) if (el.type === 5) for (const v of el.visuals) {
          const n = v && v.model ? v.model.replace(/^,/, '') : null;
          if (n && charIndex[n]) fxs.models[n] = (fxs.models[n] || 0) + 1;
          else fxs.modelsMissing[n || 'unresolved'] = (fxs.modelsMissing[n || 'unresolved'] || 0) + 1;
        }
      }
      res.fx = fxs;
      if (ev.missing.length) issue('info', 'effects', ev.missing.length + ' demo effects without a definition', top(fxs.missing, 5));
    }
    // the sounds of the demo (sound.js setDemo) against the exported aliases; every audio file the demo's
    // sounds can play (all aliases of each list) decoded once (IMA ADPCM / PCM WAV here, FLAC and MP3 by the browser)
    if (S) {
      const sum = S.setDemo(M, A.fxCommon ? { weapons: A.fxCommon.weapons } : null);
      const ds = d.sounds3d || {}, W = S.weaponSounds;
      const fire = new Set(Object.values(W).flatMap(w => [w.fireSound, w.fireSoundPlayer, w.fireLastSound, w.fireLastSoundPlayer]).filter(Boolean));
      const kindOf = a => fire.has(a) ? 'shots' : /^q?(step|gear_rattle|land)/.test(a) ? 'footsteps / landings' : /^bullet/.test(a) ? 'bullet impacts (demo)'
        : /^(grenade|rocket)_explode|explosion|projexplosion/.test(a) || (A.fxCommon && Object.values(W).some(w => w.projExplosionSound === a)) ? 'explosions'
        : /^grenade_bounce/.test(a) ? 'grenade bounces' : /^(weap_|melee)/.test(a) ? 'weapon handling' : 'server / other';
      const snd = { cues: sum.cues, loops: sum.loops, kinds: {}, missing: {}, shots: 0, shotCues: 0, steps: 0, stepCues: 0,
        entAliases: 0, entAliasCues: 0, local: (ds.local || []).length, localCues: 0, ambient: ds.ambient || null, impacts: impactSounds,
        files: 0, decoded: 0, failed: [] };
      for (const c of S.cues) { const k = c.ent === -2 ? 'local (announcer, hit marker)' : kindOf(c.alias || c.plr); snd.kinds[k] = (snd.kinds[k] || 0) + 1; }
      for (const r of ds.events || []) {
        if (r[2] === 26 || r[2] === 27 || r[2] === 38) { snd.shots++; if (!(W[r[4]] && (W[r[4]].fireSound || W[r[4]].fireSoundPlayer))) { const k = 'no fire sound: ' + r[4]; snd.missing[k] = (snd.missing[k] || 0) + 1; } }
        if (r[2] >= 72 && r[2] <= 76) snd.steps++;
      }
      snd.shotCues = S.cues.filter(c => fire.has(c.alias) || fire.has(c.plr)).length;
      snd.stepCues = S.cues.filter(c => /^q?step_/.test(c.alias || c.plr || '')).length;
      for (const r of ds.entEvents || []) if (r[9]) { snd.entAliases++; if (S.has(r[9])) snd.entAliasCues++; else snd.missing[r[9]] = (snd.missing[r[9]] || 0) + 1; }
      for (const l of ds.local || []) { if (S.has(l.name)) snd.localCues++; else snd.missing[l.name] = (snd.missing[l.name] || 0) + 1; }
      const files = new Set();
      for (const c of S.cues) for (const n of [c.alias, c.plr]) for (const e of S.aliases[n] || []) files.add(e.f);
      for (const l of S.loopList) for (const e of S.aliases[l.alias] || []) files.add(e.f);
      snd.files = files.size;
      for (const f of files) {
        if (!A.sound.decoded.has(f)) {
          const a = await S.decode(f);
          A.sound.decoded.set(f, a ? +(a.channels[0].length / a.rate).toFixed(2) : null);
        }
        if (A.sound.decoded.get(f) != null) snd.decoded++; else snd.failed.push(f);
      }
      res.sound = snd;
      if (snd.failed.length) issue('error', 'sound', snd.failed.length + ' audio files could not be decoded', snd.failed.slice(0, 5));
      if (snd.shots && snd.shotCues < snd.shots * 0.99) issue('warn', 'sound', (snd.shots - snd.shotCues) + ' of ' + snd.shots + ' shots without a fire sound');
    }
    res.animations = { samples, game, noState, notExported, unmapped, badWeight, missingClip, legsCat, torsoSamples, torsoCat, stanceChecked, stanceAgree,
      pov, povGame, weapons, unresolved, corpses: C.length, corpsesExported, deathCat, deaths, deathsCorpse, deathsFallback,
      rootMax: Math.round(rootMax), plants: an.plants.length, plantsAnimated, plantLegs, ctrl, light };
    if (ctrl.bad) issue('error', 'animations', ctrl.bad + ' samples with non-finite controller angles');
    if (badWeight) issue('warn', 'animations', badWeight + ' of ' + samples + ' samples: clip weights do not sum to 1');
    if (missingClip) issue('error', 'animations', missingClip + ' samples use a clip that is not exported');
    if (notExported) issue('warn', 'animations', notExported + ' samples play an animation that is not exported (movement-based fallback)', top(unmapped, 5));
    if (stanceChecked && stanceAgree / stanceChecked < 0.9) issue('warn', 'animations', 'legs animation and stance flags agree for only ' + (100 * stanceAgree / stanceChecked).toFixed(1) + ' % of the samples');
    if (Object.keys(unresolved).length) issue('info', 'weapons', 'weapons without a world model: ' + Object.keys(unresolved).join(', '));
    const noDeath = deaths - deathsCorpse - deathsFallback;
    if (noDeath) issue('info', 'animations', noDeath + ' of ' + deaths + ' deaths without a death animation');
  }
  res.geometry = geo ? { map: geo.name, worldTriangles: geo.worldTriangles, propTriangles: geo.propTriangles, ms: geo.ms } : null;
  const share = n => pos.samples ? n / pos.samples : 0;
  if (rect && share(pos.outsideRect) > 0.002) issue('warn', '2d', (100 * share(pos.outsideRect)).toFixed(1) + ' % of the positions are outside the compass rectangle');
  if (geo && pos.samples < 200) issue('info', '3d', 'only ' + pos.samples + ' live-phase position samples - the map checks are skipped');
  else if (geo) {
    if (share(pos.outsideWorld) > 0.001) issue('warn', '3d', (100 * share(pos.outsideWorld)).toFixed(2) + ' % of the positions are outside the 3D map bounds', pos.worstOutside);
    const ground = share(pos.onWorld + pos.onProp);
    if (ground < 0.75) issue('warn', '3d', 'only ' + (100 * ground).toFixed(1) + ' % of the positions stand on a floor of the 3D map (expected > 75 %)');
    if (share(pos.noFloor) > 0.01) issue('warn', '3d', (100 * share(pos.noFloor)).toFixed(1) + ' % of the positions have no floor below them');
    if (share(pos.insideProp) > 0.005) issue('info', 'props', (100 * share(pos.insideProp)).toFixed(2) + ' % of the positions are inside a prop box', top(pos.insideBy, 5));
  }
  return res;
}

const top = (obj, n) => Object.entries(obj).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ' + v);
C4.ui_fmt = ms => { const s = Math.max(0, Math.round(ms / 1000)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

/* ---------------- report ---------------- */
function markdown(results, failures, started) {
  const L = [];
  const pct = (n, d) => d ? (100 * n / d).toFixed(1) + ' %' : '-';
  const dur = ms => C4.ui_fmt(ms);
  L.push('## Demos', '', '| Demo | Map | Mode | Length | Players A/B (+spec) | Rounds (match/all) | Score | Kills (live / TK / suicide / world) | Bomb P/D/E | Parse | Issues |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    const errs = r.issues.filter(i => i.level === 'error').length, warns = r.issues.filter(i => i.level === 'warn').length, infos = r.issues.filter(i => i.level === 'info').length;
    const parse = (r.parse.cleanEnd ? 'clean' : 'ends mid-stream') + (r.parse.bytesSkipped ? ', ' + r.parse.bytesSkipped + ' B skipped' : '') + (r.parse.warnings.length ? ', ' + r.parse.warnings.length + ' warning(s)' : '');
    const score = r.teams.map(t => t.name.replace(/\|/g, '/') + ' ' + t.wins).join(' : ');
    L.push('| `' + r.file + '` | ' + r.map + ' | ' + r.gametype + ' | ' + dur(r.durationMs) + ' | ' + r.players.A + '/' + r.players.B + (r.players.spectators ? ' (+' + r.players.spectators + ')' : '') +
      ' | ' + r.rounds.match + '/' + r.rounds.total + ' | ' + score + ' | ' + r.kills.total + ' (' + r.kills.live + ' / ' + r.kills.teamkills + ' / ' + r.kills.suicides + ' / ' + r.kills.world + ')' +
      ' | ' + r.bomb.planted + '/' + r.bomb.defused + '/' + r.bomb.exploded + ' | ' + parse + ' | ' + (errs ? errs + ' error ' : '') + (warns ? warns + ' warn ' : '') + (infos ? infos + ' info' : '') + (errs + warns + infos ? '' : 'none') + ' |');
  }
  for (const f of failures) L.push('| `' + f.file + '` | - | - | - | - | - | - | - | - | **failed: ' + f.error + '** | - |');
  // per map
  const maps = {};
  for (const r of results) {
    const k = r.geometry ? r.geometry.map : r.map;
    const M = maps[k] || (maps[k] = { demos: 0, samples: 0, outsideRect: 0, outsideWorld: 0, onWorld: 0, onProp: 0, onScript: 0, air: 0, noFloor: 0, insideProp: 0, insideBy: {}, onPropBy: {}, onScriptBy: {}, airHeights: {}, geometry: r.geometry, script: { entities: 0, linked: 0, destroyed: 0, models: new Set() } });
    for (const [b, v] of Object.entries(r.positions.airHeights)) M.airHeights[b] = (M.airHeights[b] || 0) + v;
    M.demos++;
    for (const key of ['samples', 'outsideRect', 'outsideWorld', 'onWorld', 'onProp', 'onScript', 'air', 'noFloor', 'insideProp', 'stillAir']) M[key] = (M[key] || 0) + (r.positions[key] || 0);
    for (const [n, v] of Object.entries(r.positions.onScriptBy || {})) M.onScriptBy[n] = (M.onScriptBy[n] || 0) + v;
    if (r.scriptModels) { (M.script.props || (M.script.props = new Set(r.scriptModels.props))); M.script.entities += r.scriptModels.entities; M.script.linked += r.scriptModels.linked; M.script.destroyed += r.scriptModels.destroyed; r.scriptModels.models.forEach(m => M.script.models.add(m)); }
    M.stillSpots = M.stillSpots || {};
    for (const [n, v] of Object.entries(r.positions.stillSpots)) M.stillSpots[n] = (M.stillSpots[n] || 0) + v;
    for (const [n, v] of Object.entries(r.positions.insideBy)) M.insideBy[n] = (M.insideBy[n] || 0) + v;
    for (const [n, v] of Object.entries(r.positions.onPropBy)) M.onPropBy[n] = (M.onPropBy[n] || 0) + v;
  }
  L.push('', '## Positions against the 2D and 3D map', '',
    'Every ' + SAMPLE_EVERY + 'th transmitted position of a living player during the live match (warm-up, knife round and pauses are left out). *On floor*: a world or prop surface at most ' + ON_FLOOR + ' units below the feet ' +
    '(found by a vertical ray, surfaces up to ' + STEP + ' units above the feet count). *Air*: the floor is further below (jumps, falls, ' +
    'ladders, and things that are not in the export, e.g. destructible cars and brush models). *Inside prop*: the chest point inside the ' +
    'box of a prop at least 16 units thick (shrunk by 6 units).', '',
    '| Map | Demos | Samples | Outside compass rect | Outside 3D bounds | On world floor | On prop | On script model | Air | No floor | Inside prop box | Standing most on (props) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [k, M] of Object.entries(maps)) {
    L.push('| ' + k + ' | ' + M.demos + ' | ' + M.samples + ' | ' + pct(M.outsideRect, M.samples) + ' | ' + pct(M.outsideWorld, M.samples) + ' | ' + pct(M.onWorld, M.samples) + ' | ' + pct(M.onProp, M.samples) +
      ' | ' + pct(M.onScript, M.samples) + ' | ' + pct(M.air, M.samples) + ' | ' + pct(M.noFloor, M.samples) + ' | ' + pct(M.insideProp, M.samples) + ' | ' + top(M.onPropBy, 3).join(', ') + ' |');
  }
  L.push('', 'Script models (`js/view3d/scriptModels.js`: the script_model entities of the map and the script entities of the demo; *on script model*: an air sample in the box of one at its state at that time):', '',
    '| Map | Script entities (per demo, summed) | Linked to a map entity | Destroyed during the demo | Models | Not exported (neither a script nor a prop model) | Standing most on |', '|---|---|---|---|---|---|---|');
  for (const [k, M] of Object.entries(maps)) {
    const missing = [...M.script.models].filter(m => !charIndex[m] && !(M.script.props && M.script.props.has(m)));
    L.push('| ' + k + ' | ' + M.script.entities + ' | ' + M.script.linked + ' | ' + M.script.destroyed + ' | ' + M.script.models.size + ' | ' + (missing.length ? missing.slice(0, 6).join(', ') + (missing.length > 6 ? ' (+' + (missing.length - 6) + ')' : '') : 'none') +
      ' | ' + top(M.onScriptBy, 2).join(', ') + ' |');
  }
  L.push('', 'Height of the feet above the floor for the samples counted as *air* (share of all samples):', '',
    '| Map | 6-16 | 16-32 | 32-64 | 64-128 | 128+ | Still in the air | Most frequent still spots (x, y, z: samples) |', '|---|---|---|---|---|---|---|---|');
  for (const [k, M] of Object.entries(maps)) L.push('| ' + k + ' | ' + ['6-16', '16-32', '32-64', '64-128', '128+'].map(b => pct(M.airHeights[b] || 0, M.samples)).join(' | ') +
    ' | ' + pct(M.stillAir, M.samples) + ' | ' + top(M.stillSpots, 3).join(', ') + ' |');
  // sounds per map
  const sm = {};
  for (const r of results) {
    const x = r.sound; if (!x) continue;
    const k = r.geometry ? r.geometry.map : r.map;
    const T = sm[k] || (sm[k] = { demos: 0, cues: 0, loops: 0, shots: 0, shotCues: 0, steps: 0, stepCues: 0, imp: 0, impSound: 0, ent: 0, entCues: 0, local: 0, localCues: 0, kinds: {}, missing: {}, files: 0, failed: 0, ambient: new Set() });
    T.demos++; T.cues += x.cues; T.loops += x.loops; T.shots += x.shots; T.shotCues += x.shotCues; T.steps += x.steps; T.stepCues += x.stepCues;
    T.ent += x.entAliases; T.entCues += x.entAliasCues; T.local += x.local; T.localCues += x.localCues; T.files = Math.max(T.files, x.files); T.failed += x.failed.length;
    if (x.impacts) { T.imp += x.impacts.hits; T.impSound += x.impacts.sound; }
    for (const [n, v] of Object.entries(x.kinds)) T.kinds[n] = (T.kinds[n] || 0) + v;
    for (const [n, v] of Object.entries(x.missing)) T.missing[n] = (T.missing[n] || 0) + v;
    if (x.ambient) T.ambient.add(x.ambient);
  }
  if (Object.keys(sm).length) {
    L.push('', '## Sound', '', 'The sounds the 3D view plays (`js/view3d/sound.js`) against the exported aliases (`maps3d/_sound/aliases.json`, `maps3d/<map>/sounds.json`). ' +
      '*Cues*: the sound events of the demo with an alias (player events, the server\'s sound alias events, explosions, the demo\'s bullet impacts, the local sounds); ' +
      '*world impacts*: the traced bullet hits (fx.js) with an impact sound; *files*: the audio files the demo\'s aliases can play, each decoded once (failures counted).', '',
      '| Map | Demos | Cues | Shots with sound | Footsteps with sound | World impacts with sound | Server sounds with alias | Local sounds with alias | Loops | Most frequent | Without alias | Files (decode failures) |', '|---|---|---|---|---|---|---|---|---|---|---|---|');
    for (const [k, T] of Object.entries(sm)) {
      L.push('| ' + k + ' | ' + T.demos + ' | ' + T.cues + ' | ' + pct(T.shotCues, T.shots) + ' of ' + T.shots + ' | ' + pct(T.stepCues, T.steps) + ' of ' + T.steps +
        ' | ' + pct(T.impSound, T.imp) + ' of ' + T.imp + ' | ' + pct(T.entCues, T.ent) + ' of ' + T.ent + ' | ' + pct(T.localCues, T.local) + ' of ' + T.local + ' | ' + T.loops +
        ' | ' + top(T.kinds, 3).join(', ') + ' | ' + (top(T.missing, 4).join(', ') || 'none') + ' | ' + T.files + ' (' + T.failed + ') |');
    }
  }
  // kill feed icons over all demos
  const KF = { kills: 0, withIcon: 0, heuristic: 0, icons: {}, weapons: {}, missing: {}, special: {} };
  for (const r of results) {
    const k = r.killIcons;
    if (!k) continue;
    KF.kills += k.kills; KF.withIcon += k.withIcon; KF.heuristic += k.heuristic;
    for (const key of ['icons', 'weapons', 'missing', 'special']) for (const [n, v] of Object.entries(k[key])) KF[key][n] = (KF[key][n] || 0) + v;
  }
  const iconOfWeapon = w => { const ic = C4.weapons.weaponIcon(w); return ic ? ic.file : '-'; };
  L.push('', '## Kill feed icons', '', 'Every kill of the demos through `C4.weapons.killIcons` - the mapping the side panel, the 3D kill feed ' +
    '(`js/c4/ui/killfeed.js`) and the MP4 / GIF exports use. A kill without a weapon icon shows the name of the weapon as text.', '',
    '| Check | Result |', '|---|---|',
    '| Kills with a weapon icon | ' + KF.withIcon + ' of ' + KF.kills + ' (' + pct(KF.withIcon, KF.kills) + ') |',
    '| Weapons / means of death used (kills, icon) | ' + Object.entries(KF.weapons).sort((a, b) => b[1] - a[1]).map(([w, n]) => w + ' ' + n + ' (' + iconOfWeapon(w) + ')').join(', ') + ' |',
    '| Icons drawn | ' + Object.entries(KF.icons).sort((a, b) => b[1] - a[1]).map(([f, n]) => f + ' ' + n).join(', ') + ' |',
    '| Special cases (kills) | ' + Object.entries(KF.special).map(([n, v]) => n + ' ' + v).join(', ') + ' |',
    '| Headshots whose weapon is the one the killer held (the obituary names none; marked ≈) | ' + KF.heuristic + ' |',
    '| Shown as text for want of an icon | ' + (Object.entries(KF.missing).map(([n, v]) => n + ' ' + v).join(', ') || 'none') + ' |');
  L.push('', '## Player models', '', 'Bodies and heads from the client states of the demo (`DemoData.playerModels`), checked against `maps3d/_characters`. ' +
    'Stances: share of the transmitted samples of playing clients; transitions = stance changes.', '',
    '| Map | Demos | Factions team A / B (over both halves) | Models used | Missing | Stand / crouch / prone | Stance changes |', '|---|---|---|---|---|---|---|');
  const cm = {};
  for (const r of results) {
    const c = r.characters; if (!c) continue;
    const M = cm[r.map] || (cm[r.map] = { demos: 0, A: new Set(), B: new Set(), models: new Set(), missing: new Set(), st: { stand: 0, crouch: 0, prone: 0 }, tr: 0 });
    M.demos++; c.factions.A.forEach(f => M.A.add(f)); c.factions.B.forEach(f => M.B.add(f));
    Object.keys(c.models).forEach(n => M.models.add(n)); c.missing.forEach(n => M.missing.add(n));
    for (const k in c.stances) M.st[k] += c.stances[k]; M.tr += c.transitions;
  }
  for (const [k, M] of Object.entries(cm)) {
    const n = M.st.stand + M.st.crouch + M.st.prone;
    L.push('| ' + k + ' | ' + M.demos + ' | ' + [...M.A].join(', ') + ' / ' + [...M.B].join(', ') + ' | ' + M.models.size + ' | ' + (M.missing.size ? [...M.missing].join(', ') : 'none') +
      ' | ' + ['stand', 'crouch', 'prone'].map(s => pct(M.st[s], n)).join(' / ') + ' | ' + M.tr + ' |');
  }
  // animations
  const an = { demos: 0 };
  const addObj = (key, o) => { const t = an[key] || (an[key] = {}); for (const [k, v] of Object.entries(o || {})) t[k] = (t[k] || 0) + v; };
  for (const r of results) {
    const a = r.animations; if (!a) continue;
    an.demos++;
    for (const k of ['samples', 'game', 'noState', 'notExported', 'badWeight', 'missingClip', 'torsoSamples', 'stanceChecked', 'stanceAgree', 'pov', 'povGame',
      'corpses', 'corpsesExported', 'deaths', 'deathsCorpse', 'deathsFallback', 'plants', 'plantsAnimated']) an[k] = (an[k] || 0) + (a[k] || 0);
    an.rootMax = Math.max(an.rootMax || 0, a.rootMax || 0);
    if (a.light) { const l = an.light || (an.light = {}); for (const [k, v] of Object.entries(a.light)) l[k] = (l[k] || 0) + v; }
    if (a.ctrl) {
      const c = an.ctrl || (an.ctrl = { samples: 0, bad: 0, legsOff: {}, lean: 0, slope: 0, maxSpine: 0 });
      c.samples += a.ctrl.samples; c.bad += a.ctrl.bad; c.lean += a.ctrl.lean; c.slope += a.ctrl.slope; c.maxSpine = Math.max(c.maxSpine, a.ctrl.maxSpine);
      for (const [k, v] of Object.entries(a.ctrl.legsOff)) c.legsOff[k] = (c.legsOff[k] || 0) + v;
    }
    for (const k of ['legsCat', 'torsoCat', 'weapons', 'unresolved', 'unmapped', 'deathCat', 'plantLegs']) addObj(k, a[k]);
  }
  if (an.demos) {
    const wsum = Object.values(an.weapons || {}).reduce((a, b) => a + b, 0), usum = Object.values(an.unresolved || {}).reduce((a, b) => a + b, 0);
    const list = (o, n, d) => Object.entries(o || {}).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ' + (d ? pct(v, d) : v)).join(', ');
    L.push('', '## Player animations', '', 'The animation the viewer plays (`js/view3d/animator.js`) for every ' + SAMPLE_EVERY + 'th transmitted sample of a living player: ' +
      'the game\'s own legs / torso animation of the sample (Phase 3), or the movement-based choice where the demo has none. Categories by animation name. ' +
      'Stance check: the stance in the name of the legs animation (prone / crouch / stand) against the stance flags of the sample, ' +
      'without jumps, mantles, deaths and hit reactions.', '',
      '| Check | Result |', '|---|---|',
      '| Samples (' + an.demos + ' demos) | ' + an.samples + ' |',
      '| Driven by the game\'s animation state | ' + pct(an.game, an.samples) + ' (recording player: ' + pct(an.povGame, an.pov) + ' of ' + an.pov + ') |',
      '| Movement-based fallback | ' + pct(an.noState, an.samples) + ' no animation state, ' + pct(an.notExported, an.samples) + ' animation not exported' + (an.notExported ? ' (' + list(an.unmapped, 5) + ')' : '') + ' |',
      '| Legs animation agrees with the stance flags | ' + pct(an.stanceAgree, an.stanceChecked) + ' of ' + an.stanceChecked + ' |',
      '| Legs animations | ' + list(an.legsCat, 12, an.game) + ' |',
      '| Torso animation over the upper body | ' + pct(an.torsoSamples, an.game) + ' of the samples: ' + list(an.torsoCat, 8, an.torsoSamples) + ' |',
      '| Clip weights sum to 1 / clips missing | ' + pct(an.samples - an.badWeight, an.samples) + ' / ' + an.missingClip + ' |',
      '| Weapon in the hands drawn | ' + pct(wsum, wsum + usum) + ' of the samples with a firearm; ' + Object.keys(an.weapons || {}).length + ' models |',
      '| Weapons without a world model | ' + (usum ? list(an.unresolved, 10) : 'none') + ' |',
      '| Deaths animated | ' + (an.deathsCorpse + an.deathsFallback) + ' of ' + an.deaths + ': ' + an.deathsCorpse + ' with the corpse entity of the demo (the server\'s death animation), ' +
        an.deathsFallback + ' with a clip chosen from the movement |',
      '| Corpse entities | ' + an.corpses + ', animation exported for ' + an.corpsesExported + ' (' + list(an.deathCat, 6) + ') |',
      '| Largest movement of a corpse (by the server: death animation delta, drop) | ' + an.rootMax + ' units |',
      '| Bomb plants: legs animation of the planter 2.5 s before the plant | ' + an.plants + ' plants: ' + list(an.plantLegs, 6) + ' |');
    if (an.ctrl) {
      const c = an.ctrl;
      L.push('', 'The angle controllers of the game (`js/view3d/controllers.js`) for the same samples:', '', '| Check | Result |', '|---|---|',
        '| Samples / non-finite angles | ' + c.samples + ' / ' + c.bad + ' |',
        '| Legs yaw off the view yaw (root yaw) | ' + Object.entries(c.legsOff).map(([k, v]) => k + '° ' + pct(v, c.samples)).join(', ') + ' |',
        '| Leaning | ' + pct(c.lean, c.samples) + ' |',
        '| Prone on a slope (fTorsoPitch / fWaistPitch) | ' + pct(c.slope, c.samples) + ' |',
        '| Largest spine pitch (back_low + back_mid) | ' + c.maxSpine.toFixed(0) + '° |');
    }
    if (an.light && an.light.samples) {
      const l = an.light;
      L.push('', 'The model lighting of the game (`js/view3d/lighting.js`, the map light grid) at the lighting origins of the same samples:', '', '| Check | Result |', '|---|---|',
        '| Lit from grid points / the default for open sky / the default below the grid | ' + pct(l.grid, l.samples) + ' / ' + pct(l.default, l.samples) + ' / ' + pct(l.below, l.samples) + ' |',
        '| In the sun (visibility > 0.5) | ' + pct(l.sun, l.samples) + ' |',
        '| Dark (no sun, upward light < 0.1) | ' + pct(l.dark, l.samples) + ' |',
        '| Positions with grid points that need a sight trace (the game\'s needsTrace) | ' + pct(l.traced, l.samples) + ' |',
        '| Sight traces against the collision model: blocked | ' + l.traces + ' traces, ' + pct(l.blocked, l.traces) + ' blocked |',
        '| Lighting changed by the traces (vs. every flagged point blocked; > 0.02) | ' + pct(l.changed, l.samples) + ' |',
        '| Reflection probe (the game\'s rule): position inside a DPVS cell / the probe of the cell is visible from the player | ' + pct(l.probeInCell, l.probes) + ' / ' + pct(l.probeSeen, l.probes) + ' |',
        '| Reflection probe: the same as the nearest probe a sight trace reaches | ' + pct(l.probeSame, l.probes) + ' |',
        '| Demos whose server sent fog (config string 9, setExpFog) | ' + (l.fogDemos || 0) + ' of ' + (l.demos || 0) + ' |');
    }
  }
  // effects of the demos
  const fxT = { demos: 0, kinds: {}, missing: {}, shots: 0, flashes: 0, noFlash: {}, playFx: 0, traced: 0, hit: 0, withEffect: 0, surfaces: {}, traceMs: 0, bvh: [] };
  for (const r of results) {
    const f = r.fx; if (!f) continue;
    fxT.demos++; fxT.shots += f.shots; fxT.flashes += f.flashes; fxT.playFx += f.playFx; fxT.empty = (fxT.empty || 0) + (f.empty || 0);
    if (f.players) { const P = fxT.players || (fxT.players = {}); for (const [k, v] of Object.entries(f.players)) P[k] = (P[k] || 0) + v; }
    fxT.adsShots = (fxT.adsShots || 0) + (f.adsShots || 0);
    fxT.traced += f.traced || 0; fxT.hits = (fxT.hits || 0) + (f.hits || 0); fxT.propHits = (fxT.propHits || 0) + (f.propHits || 0); fxT.scriptHits = (fxT.scriptHits || 0) + (f.scriptHits || 0); fxT.trails = (fxT.trails || 0) + (f.trails || 0); fxT.exits = (fxT.exits || 0) + (f.exits || 0); fxT.penetrated = (fxT.penetrated || 0) + (f.penetrated || 0);
    for (const n of Object.keys(f.models || {})) (fxT.models || (fxT.models = new Set())).add(n);
    for (const n of Object.keys(f.modelsMissing || {})) (fxT.modelsMissing || (fxT.modelsMissing = new Set())).add(n); fxT.hit += f.hit || 0; fxT.withEffect += f.withEffect || 0; fxT.traceMs += f.traceMs || 0;
    if (f.bvhMs != null) fxT.bvh.push(f.bvhMs);
    for (const [n, v] of Object.entries(f.surfaces || {})) fxT.surfaces[n] = (fxT.surfaces[n] || 0) + v;
    for (const k of ['kinds', 'missing', 'noFlash']) for (const [n, v] of Object.entries(f[k])) fxT[k][n] = (fxT[k][n] || 0) + v;
  }
  if (fxT.demos) {
    const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
    const list = (o, n) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, v]) => k + ' ' + v).join(', ');
    L.push('', '## Effects of the demos', '', 'The effects the demos record (`js/view3d/fx.js` demoEffectList: detonations, bullet impacts on players, ' +
      'scripted effects) and the muzzle flashes of the shots seen, against the exported effect definitions (`maps3d/<map>/fx.json`, `maps3d/_fx/common.json`).', '',
      '| Check | Result |', '|---|---|',
      '| Demos | ' + fxT.demos + ' |',
      '| Effects with a definition | ' + sum(fxT.kinds) + ': ' + list(fxT.kinds, 8) + ' |',
      '| Effects without a definition | ' + (sum(fxT.missing) ? sum(fxT.missing) + ': ' + list(fxT.missing, 8) : 'none') + ' |',
      '| Scripted effects (EV_PLAY_FX) | ' + fxT.playFx + ' |',
      '| Impacts whose table entry is empty (the game plays nothing there: fatal headshots have only an exit effect) | ' + (fxT.empty || 0) + ' |',
      '| Shots with a muzzle flash | ' + pct(fxT.flashes, fxT.shots) + ' of ' + fxT.shots + (sum(fxT.noFlash) ? ' (without: ' + list(fxT.noFlash, 6) + ')' : '') + ' |',
      '| Shots traced against the world (bullet weapons) / hitting it / with an impact effect | ' + fxT.traced + ' / ' + pct(fxT.hit, fxT.traced) + ' / ' + pct(fxT.withEffect, fxT.traced) + ' |',
      '| Surfaces hit | ' + list(fxT.surfaces, 10) + ' |',
      '| Shots through a wall (exit effects) | ' + pct(fxT.penetrated || 0, fxT.traced) + ' (' + (fxT.exits || 0) + ' exits) |',
      '| Bullet hits on props (their collision surfaces) | ' + pct(fxT.propHits || 0, fxT.hits || 0) + ' of ' + (fxT.hits || 0) + ' |',
      '| Bullet hits on script models (the cars where they stand at the shot: their collision surfaces) | ' + pct(fxT.scriptHits || 0, fxT.hits || 0) + ' of ' + (fxT.hits || 0) + ' |',
      '| Traced shots stopped by a player (fx.js shotTracer: the hit boxes in the animated pose) | ' + pct((fxT.players || {}).stopped || 0, (fxT.players || {}).shots || 0) + ' of ' + ((fxT.players || {}).shots || 0) + ' |',
      '| The server\'s flesh impacts (EV_BULLET_HIT on a player) with a traced shot of the same shooter within 100 ms that a player stops | ' + pct((fxT.players || {}).fleshMatched || 0, (fxT.players || {}).fleshImpacts || 0) + ' of ' + ((fxT.players || {}).fleshImpacts || 0) + ' |',
      '| ... of the shots without one | ' + pct((fxT.players || {}).noServerHitStopped || 0, ((fxT.players || {}).shots || 0) - ((fxT.players || {}).serverHit || 0)) + ' of ' + (((fxT.players || {}).shots || 0) - ((fxT.players || {}).serverHit || 0)) + ' |',
      '| The recorder\'s own shots (from its player state: spread, ADS, view height, lean) / the server\'s flesh impacts of them matched | ' + ((fxT.players || {}).ownShots || 0) + ' / ' + pct((fxT.players || {}).ownFleshMatched || 0, (fxT.players || {}).ownFlesh || 0) + ' of ' + ((fxT.players || {}).ownFlesh || 0) + ' |',
      '| Other players\' shots guessed as aimed down the sights (CG_IsPlayerADS: the legs animation) | ' + pct(fxT.adsShots || 0, fxT.traced - ((fxT.players || {}).ownShots || 0)) + ' |',
      '| Projectiles with a smoke trail (rockets, launched grenades) | ' + (fxT.trails || 0) + ' |',
      '| Debris models of the demo effects exported / missing | ' + (fxT.models ? [...fxT.models].sort().join(', ') : '-') + ' / ' + (fxT.modelsMissing ? [...fxT.modelsMissing].sort().join(', ') : '-') + ' |',
      '| Trace time per shot / building the hierarchy | ' + (fxT.traced ? (fxT.traceMs / fxT.traced).toFixed(3) : '-') + ' ms / ' + (fxT.bvh.length ? Math.min(...fxT.bvh) + '-' + Math.max(...fxT.bvh) : '-') + ' ms |');
  }
  L.push('', '## Issues per demo', '');
  for (const r of results) {
    if (!r.issues.length) continue;
    L.push('**`' + r.file + '`**', '');
    for (const i of r.issues) L.push('- ' + i.level + ' · ' + i.check + ' · ' + i.text + (i.detail ? ' (' + (Array.isArray(i.detail) ? i.detail.join('; ') : JSON.stringify(i.detail)) + ')' : ''));
    L.push('');
  }
  L.push('', '_Generated by `tools/validate/validate.html` on ' + new Date(started).toISOString().slice(0, 16).replace('T', ' ') + ' UTC, ' + results.length + ' demos parsed, ' + failures.length + ' failed._');
  return { text: L.join('\n'), maps };
}

async function run() {
  const q = new URLSearchParams(location.search);
  const dir = q.get('dir') || '/cod4-demo/demos/';
  const started = Date.now();
  status('Listing ' + dir + ' …');
  let list = await listDemos(dir);
  if (q.get('only')) list = list.filter(u => u.includes(q.get('only')));
  const results = [], failures = [];
  for (let i = 0; i < list.length; i++) {
    const url = list[i];
    status('(' + (i + 1) + '/' + list.length + ') ' + url);
    try {
      const buf = await (await fetchOk(url)).arrayBuffer();
      const t0 = performance.now();
      const data = await parse(buf, { name: url.split('/').pop(), size: buf.byteLength, lastModified: Date.now() });
      const parseMs = performance.now() - t0;
      const r = await checkDemo(url, data);
      r.parseMs = Math.round(parseMs);
      results.push(r);
    } catch (err) {
      console.error(url, err);
      failures.push({ file: url.replace(/^.*\/demos\//, ''), error: err.message });
    }
  }
  const md = markdown(results, failures, started);
  window.validation = { results, failures, maps: md.maps, done: true };
  window.validationMd = md.text;
  status('Done: ' + results.length + ' demos, ' + failures.length + ' failed.');
  const pre = document.createElement('pre');
  pre.textContent = md.text;
  $('out').append(pre);
}
run().catch(err => { console.error(err); status('Failed: ' + err.message); window.validation = { error: err.message, done: true }; });
