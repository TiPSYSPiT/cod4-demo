// POV ammo audit: the first-person HUD's ammo (js/view3d/ammo.js) over every demo in demos/, checked against the demo itself.
//   node tools/audit/ammo_audit.mjs [demo ...]
// Per snapshot of the recording player (the player state), with the weapon the player state holds:
//   clip size   the clip shown never exceeds the weapon's clip size
//   shots       every drop of the clip shown is the player's shots of that snapshot - one round each (burst and shotgun shells
//               included); the shots: the fire events (EV_FIRE_WEAPON / _LASTSHOT). The demo's event ring drops one now and then:
//               a drop without an event is a shot when the player state says so - weaponShotCount, or the weapon in
//               WEAPON_FIRING (bg_weapons.h:235) in that snapshot or the one before (counted as "events lost") - and
//               unverifiable (counted, no violation) when snapshots are missing before it (the shot is in one of them)
//   reloads     the rounds loaded (the clip's rise plus the snapshot's shots) come from the reserve shown: clip + reserve stays;
//               a rise with the reserve not going down is a refill (spawn, pickup) and counted apart
//   switches    after a weapon switch the new weapon's numbers are valid at once (weapons that share an ammo pool read the same
//               slot by construction: a reserve that changes at a switch is a pickup)
// Every violation is listed with demo, time and weapon. Also: the weapons seen with an example of the raw slots, the value
// shown before this fix (the old mapping: no slot 0, the names as written) and now, and the slots the demos calibrated.
// Writes tools/audit/out/ammo_audit.json; exit code 1 on any violation. Read-only.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { loadC4, ROOT } from './load_c4.mjs';

const { AmmoBook } = await import(pathToFileURL(path.join(ROOT, 'js/view3d/ammo.js')).href);
const { C4 } = loadC4();
const TABLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'maps3d/_characters/viewmodels.json'), 'utf8'));
const dir = path.join(ROOT, 'demos');
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter(f => /\.dm_\d+$/i.test(f)).sort();
const isPromod = d => { const m = d.meta || {}; return /promod/i.test(m.mod || '') || /promod/i.test(m.fsGame || '') || !!m.promodVersion; };
const FIRE = new Set([26, 27]);
const GAP_MS = 60;
const FIRING = 5;                           // weaponstate_t WEAPON_FIRING                          // snapshots 50 ms apart: a longer step skipped one (its shot is not in the demo)
const ms = t => { const s = Math.floor(t / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// the HUD's mapping before this fix (hud.js slotOf of 2026-11-12): from slot 0, the weapon files' names as written,
// the weapon's own name where the table had none
function legacySlots(list, promod) {
  const ammo = [], clip = [], map = new Map();
  for (const raw of list) {
    const n = String(raw).toLowerCase(), w = TABLE.weapons[n];
    let P = w && w.params;
    const pm = promod && P && TABLE.promod && TABLE.promod.weapons[n];
    if (pm) { P = Object.assign({}, P); for (const [k, v] of Object.entries(pm.params || {})) { if (v == null) delete P[k]; else P[k] = v; } }
    const an = (P && P.ammoName) || n, cn = (P && P.clipName) || n;
    let a = ammo.indexOf(an); if (a < 0) { a = ammo.length; ammo.push(an); }
    let c = clip.indexOf(cn); if (c < 0) { c = clip.length; clip.push(cn); }
    map.set(n, [a, c]);
  }
  return map;
}

const report = { demos: [], violations: [], weapons: {}, calibrated: [] };
let nViol = 0;
for (const f of files) {
  const buf = fs.readFileSync(path.join(dir, f));
  let d;
  try { d = C4.analyzeDemo(new Uint8Array(buf), { name: f, size: buf.length }, () => {}); } catch (err) { report.demos.push({ demo: f, error: err.message }); continue; }
  const promod = isPromod(d), book = new AmmoBook(d, TABLE, promod), W = d.psWeapon;
  for (const c of book.calibrated) report.calibrated.push(Object.assign({ demo: f }, c, { list: undefined }));
  // the recorder's fire events per client, time-sorted
  const fire = new Map();
  for (const r of d.weapEvents || []) if (FIRE.has(r[2])) { let a = fire.get(r[1]); if (!a) fire.set(r[1], a = []); a.push(r[0]); }
  const firesIn = (cl, a, b) => { const x = fire.get(cl); if (!x) return 0; let n = 0; for (const t of x) if (t > a && t <= b) n++; return n; };
  const st = { demo: f, map: d.meta.map, promod, snapshots: 0, shots: 0, reloads: 0, refills: 0, switches: 0, unverifiable: 0, eventsLost: 0, violations: 0 };
  const viol = (t, weapon, what) => {
    st.violations++; nViol++;
    if (report.violations.length < 2000) report.violations.push({ demo: f, t, time: ms(t), weapon, what });
  };
  const legacyCache = new Map();
  let prev = null;
  for (let i = 0; i < W.t.length; i++) {
    const t = W.t[i], cl = W.client[i];
    if (cl >= 64) { prev = null; continue; }
    const a = book.at(cl, t);
    if (!a || !a.weapon) { prev = null; continue; }
    st.snapshots++;
    const P = a.P, n = a.weapon;
    // the weapons seen: an example of the raw slots, the value before / now
    const list = book.listAt(t);
    let ws = report.weapons[n];
    if (!ws) report.weapons[n] = ws = { snapshots: 0, demos: new Set(), example: null, differ: 0 };
    ws.snapshots++; ws.demos.add(f);
    if (list && a.reserve != null) {
      let L = legacyCache.get(list); if (!L) legacyCache.set(list, L = legacySlots(list, promod));
      const old = L.get(n), oldClip = old ? book.value(1, old[1], t) : null, oldAmmo = old ? book.value(0, old[0], t) : null;
      const before = P && P.clipOnly ? String(oldClip) : oldClip + ' | ' + oldAmmo, now = a.clip == null ? String(a.reserve) : a.clip + ' | ' + a.reserve;
      if (before !== now) { ws.differ++; if (!ws.example || ws.example.before === ws.example.now) ws.example = { demo: f, time: ms(t), before, now, clipSlot: book.slotOf(list, n, 1), ammoSlot: book.slotOf(list, n, 0) }; }
      else if (!ws.example) ws.example = { demo: f, time: ms(t), before, now, clipSlot: book.slotOf(list, n, 1), ammoSlot: book.slotOf(list, n, 0) };
    }
    if (P && a.clip != null && P.clipSize > 0 && a.clip > P.clipSize) viol(t, n, 'clip ' + a.clip + ' over the clip size ' + P.clipSize);
    if (a.reserve != null && a.reserve < 0) viol(t, n, 'negative reserve ' + a.reserve);
    if (prev && prev.cl === cl && t - prev.t <= 1000) {
      if (prev.a.weapon === n && a.clip != null && prev.a.clip != null && !(P && P.offhandClass)) {
        const dc = a.clip - prev.a.clip, dr = a.reserve - prev.a.reserve;
        let shots = firesIn(cl, prev.t, t);
        if (dc < 0 && shots < -dc && (W.shots[i] || W.state[i] === FIRING || W.state[i - 1] === FIRING)) {     // (an event lost)
          st.eventsLost += -dc - shots; shots = -dc;
        }
        const loaded = dc + shots;              // (a reload and a shot in one snapshot: +4 and -1)
        if (loaded < 0 && t - prev.t > GAP_MS) { st.unverifiable++; st.shots -= loaded; }
        else if (loaded < 0) viol(t, n, 'clip ' + prev.a.clip + ' -> ' + a.clip + ' with ' + shots + ' shot(s) (' + (t - prev.t) + ' ms since the snapshot before)');
        else if (loaded === 0 && dr === 0) st.shots += shots;
        else if (loaded > 0) {
          st.shots += shots;
          if (dr === -loaded) st.reloads++;
          else if (dr >= 0) st.refills++;
          else viol(t, n, 'reload: clip ' + prev.a.clip + ' -> ' + a.clip + ' (' + shots + ' shot(s)) but reserve ' + prev.a.reserve + ' -> ' + a.reserve);
        }
      } else if (prev.a.weapon !== n) {
        st.switches++;
        if (P && a.clip != null && P.clipSize > 0 && (a.clip < 0 || a.clip > P.clipSize)) viol(t, n, 'after the switch from ' + prev.a.weapon + ': clip ' + a.clip);
      }
    }
    prev = { cl, t, a, list };
  }
  report.demos.push(st);
  console.log((st.violations ? 'FAIL ' : 'ok   ') + f.padEnd(52) + ' snapshots ' + String(st.snapshots).padStart(6) + '  shots ' + String(st.shots).padStart(5) +
    '  reloads ' + String(st.reloads).padStart(4) + '  refills ' + String(st.refills).padStart(4) + '  switches ' + String(st.switches).padStart(4) + '  unverifiable ' + String(st.unverifiable).padStart(3) + '  events lost ' + String(st.eventsLost).padStart(3) + '  violations ' + st.violations);
}
for (const w of Object.values(report.weapons)) w.demos = w.demos.size;
fs.mkdirSync(path.join(ROOT, 'tools/audit/out'), { recursive: true });
fs.writeFileSync(path.join(ROOT, 'tools/audit/out/ammo_audit.json'), JSON.stringify(report, null, 1));
console.log('\nweapons seen (before = the old mapping, now = ammo.js; "differ": snapshots where they disagree)');
for (const [n, w] of Object.entries(report.weapons).sort()) {
  const e = w.example || {};
  console.log('  ' + n.padEnd(26) + ' snapshots ' + String(w.snapshots).padStart(6) + '  differ ' + String(w.differ).padStart(6) + '  e.g. ' + (e.demo || '') + ' ' + (e.time || '') + ': before ' + e.before + '  now ' + e.now);
}
const cal = new Map();
for (const c of report.calibrated) { const k = c.weapon + ' ' + c.kind; cal.set(k, (cal.get(k) || 0) + 1); }
console.log('\ncalibrated by the demos (weapon kind: lists): ' + ([...cal].map(([k, n]) => k + ' x' + n).join(', ') || 'none'));
console.log('\n' + nViol + ' violation(s)' + (report.violations.length ? ', e.g.:' : ''));
for (const v of report.violations.slice(0, 25)) console.log('  ' + v.demo + ' ' + v.time + ' ' + v.weapon + ': ' + v.what);
process.exit(nViol ? 1 : 0);
