// Player model and weapon inventory: what every demo in demos/ (and its subfolders) uses (bodies, heads, weapons with their camouflage variants) against
// what the export holds (maps3d/_characters: models with their materials, weapons.json, viewmodels.json, anims.json). Read-only;
// prints a report and writes tools/audit/out/models.json.
//   node tools/audit/model_inventory.mjs [demo ...]
import fs from 'node:fs';
import path from 'node:path';
import { loadC4, ROOT } from './load_c4.mjs';

const { C4 } = loadC4();
const CH = path.join(ROOT, 'maps3d', '_characters'), dir = path.join(ROOT, 'demos');
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const weapons = json(path.join(CH, 'weapons.json')), views = json(path.join(CH, 'viewmodels.json')), anims = json(path.join(CH, 'anims.json'));
// every demo of demos/ and its subfolders (paths relative to demos/)
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir, { recursive: true }).map(f => f.split(path.sep).join('/')).filter(f => /\.dm_\d+$/i.test(f)).sort();
const bodies = new Map(), heads = new Map(), held = new Map(), byMap = new Map(), combos = new Map();
const add = (m, k, demo) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(demo); };

for (const f of files) {
  const d = C4.analyzeDemo(new Uint8Array(fs.readFileSync(path.join(dir, f))), { name: f, size: 1 }, () => {});
  const map = d.meta.map;
  if (!byMap.has(map)) byMap.set(map, { demos: 0, bodies: new Set() });
  byMap.get(map).demos++;
  // the characters as the view composes them (actors.js modelsAt: the body and its head)
  for (const list of Object.values(d.playerModels || {})) for (const e of list) {
    const ns = [e.body, ...(e.attach || [])].filter(Boolean), b = ns.find(n => n.startsWith('body_'));
    if (b) add(combos, b + '|' + (ns.find(n => n.startsWith('head_')) || ''), map);
  }
  for (const list of Object.values(d.playerModels || {})) for (const e of list) for (const n of [e.body, ...(e.attach || [])].filter(Boolean)) {
    if (n.startsWith('body_')) { add(bodies, n, f); byMap.get(map).bodies.add(n); }
    if (n.startsWith('head_')) add(heads, n, f);
  }
  // the weapons held: the entities' weapon (positions), the recorder's, the kills', with the camouflage variant
  const names = new Set();
  for (const P of Object.values(d.positions || {})) if (P.weapon) { const seen = new Set(); for (let i = 0; i < P.weapon.length; i++) { const w = P.weapon[i]; if (seen.has(w)) continue; seen.add(w); const n = weaponName(d, w, P.t[i]); if (n) names.add(n); } }
  const W = d.psWeapon;
  if (W && W.weapon) { const seen = new Set(); for (let i = 0; i < W.weapon.length; i++) for (const w of [W.weapon[i], W.offhand && W.offhand[i]]) { if (!w || seen.has(w)) continue; seen.add(w); const n = weaponName(d, w, W.t[i]); if (n) names.add(n); } }
  for (const k of d.kills) if (k.weaponName && k.weaponName !== 'none') names.add(k.weaponName);
  for (const w of d.items || []) if (w.weapon) names.add(w.weapon);
  for (const n of names) add(held, n.toLowerCase(), f);
}
function weaponName(d, idx, t) { let list = null; for (const w of d.weaponLists || []) { if (list == null || w.t <= t) list = w.list; } return list && idx > 0 ? list[idx - 1] || null : null; }

// (the geometry file is the one the model's JSON names: models with the same geometry share one - characters_export.py)
const has = n => { try { return fs.existsSync(path.join(CH, JSON.parse(fs.readFileSync(path.join(CH, n + '.json'), 'utf8')).file)); } catch { return false; } };
const report = { bodies: [], heads: [], weapons: [], maps: {}, clips: 0 }, textures = new Set();
const modelInfo = n => {
  if (!has(n)) return { status: 'missing' };
  const m = json(path.join(CH, n + '.json')), mats = m.materials || [], used = new Set((m.surfaces || []).map(x => x.material));
  const bad = [...used].map(i => mats[i]).filter(x => !x || !x.noDraw && !x.texture || x.texture && !fs.existsSync(path.join(ROOT, 'maps3d', x.texture)));
  for (const i of used) { const x = mats[i]; if (x) for (const k of ['texture', 'normalMap', 'specularMap']) if (x[k]) textures.add(x[k]); }
  return { status: bad.length ? 'no colour map: ' + bad.map(x => x ? x.name : '?').join(',') : 'ok', lods: (m.lods || []).length || 1, bones: (m.bones || []).length, surfaces: used.size,
    normal: [...used].filter(i => mats[i] && mats[i].normalMap).length, spec: [...used].filter(i => mats[i] && mats[i].specularMap).length };
};
for (const [n, s] of bodies) report.bodies.push({ name: n, demos: s.size, ...modelInfo(n) });
for (const [n, s] of heads) report.heads.push({ name: n, demos: s.size, ...modelInfo(n) });
for (const [n, s] of held) {
  const w = weapons.weapons[n] || weapons.weapons[n + '_mp'], v = views.weapons[n] || views.weapons[n + '_mp'];
  const world = w ? [...new Set((w.models || []).filter(Boolean))] : [];
  const missing = world.filter(x => !has(x));
  const info = [...world, v && v.gun, v && v.hands, w && w.knife].filter(Boolean).filter(has).map(x => [x, modelInfo(x)]).filter(([, i]) => i.status !== 'ok').map(([x, i]) => x + ': ' + i.status);
  report.weapons.push({ name: n, demos: s.size, world: world.length, worldMissing: missing, view: !!v, gun: v && v.gun, gunFile: v && v.gun ? has(v.gun) : null, knife: w && w.knife ? has(w.knife) : null, issues: [...new Set(info)] });
}
for (const [m, v] of byMap) report.maps[m] = { demos: v.demos, bodies: [...v.bodies].sort() };
report.combos = [...combos].map(([k, maps]) => ({ body: k.split('|')[0], head: k.split('|')[1] || null, maps: [...maps].sort() })).sort((a, b) => a.body + a.head < b.body + b.head ? -1 : 1);
report.clips = Object.keys(anims.clips || {}).length;
fs.mkdirSync(path.join(ROOT, 'tools/audit/out'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools/audit/out/models.json'), JSON.stringify(report, null, 1));
const byName = (a, b) => a.name < b.name ? -1 : 1;
console.log('maps', JSON.stringify(Object.fromEntries(Object.entries(report.maps).map(([k, v]) => [k, v.demos]))), 'clips', report.clips);
for (const k of ['bodies', 'heads']) { console.log('--', k, report[k].length); for (const r of report[k].sort(byName)) console.log(r.name.padEnd(42), String(r.demos).padStart(3), r.status, 'lods', r.lods, 'bones', r.bones, 'surfs', r.surfaces, 'normal', r.normal, 'spec', r.spec); }
const hands = new Set(Object.values(views.hands || {}));
report.hands = [...hands].sort().map(n => ({ name: n, ...modelInfo(n) }));
for (const r of report.hands) console.log('hands', r.name.padEnd(36), r.status, 'surfs', r.surfaces, 'normal', r.normal, 'spec', r.spec);
report.textures = [...textures].sort();
fs.writeFileSync(path.join(ROOT, 'tools/audit/out/models.json'), JSON.stringify(report, null, 1));
console.log('-- weapons', report.weapons.length);
for (const r of report.weapons.sort(byName)) console.log(r.name.padEnd(26), String(r.demos).padStart(3), 'world', r.world, r.worldMissing.length ? 'MISSING ' + r.worldMissing.join(',') : '', 'view', r.view ? (r.gun || '-') + (r.gunFile ? '' : ' MISSING') : 'NONE', r.knife === false ? 'knife MISSING' : '', r.issues.join(' | '));
