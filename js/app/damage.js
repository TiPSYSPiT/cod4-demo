/* Damage - the one place the viewer works out damage (DOM-free; once per demo, main.js finish, before the demo shows):
 * every hit's full damage, the victim's health before it and its effective damage, and from them the players' DMG, team
 * damage, damage per round and ADR (the Scoreboard tab, its JSON, the export), the POV damage export's dealt damage
 * (povDamage), the Events tab's damage rows and the damage list (damageTicker.js). Nothing else computes damage.
 *
 * The hits:
 *   - the CODTV hits (DemoData.codtvDamage): the damage, the hit location, the impact point - exact. The full damage
 *     ("real": what the game subtracted): a server that records the bullet's damage before the hit location's multiplier and
 *     Promod's x1.4 (its measured scale, combat.js scale, is not 1: the FPS Promod servers) gets them as the game applies
 *     them - G_DamageClient: (int)(the weapon file's loc* multiplier x damage), then Promod's Callback_PlayerDamage
 *     (maps/mp/gametypes/_globallogic.gsc): int(iDamage * 1.4) for a bullet, with the game's 32-bit floats (an AK-47 head
 *     hit: 40 -> 56 -> 78; an M40A3 on the upper torso: 70 -> 315 -> 441) - and Promod's "scope hitbox arms fix" after it
 *     (Callback_PlayerDamage): an M40A3 / R700 hit on the right upper arm does 100, on a lower arm too while the two face
 *     each other (promodArmFix). A server that records the damage done (scale 1:
 *     promod_x) as it is. The weapon files: maps3d/_characters/viewmodels.json (Promod's over the stock ones)
 *   - the server's hit events the CODTV record does not hold (DemoData.hits.hits that are not exact): where the bullet went
 *     (the hit location estimated from the impact, hits.js), a headshot, the lethal one - no amount
 *   - the kills the record has no hit for: a grenade, C4, a claymore, an RPG or a grenade launcher, a car's explosion, a
 *     knife, a grenade's or a launcher round's direct impact (nonBulletKill) - the server makes its CODTV record only for a
 *     bullet's hit (EV_BULLET_HIT; g_client_script_cmd_mp.cpp: weapType WEAPTYPE_BULLET and a bullet's means of death), so
 *     the demo has no amount for them. Such a kill is one hit, "approx": its effective damage is the victim's health right
 *     before it (exact where the demo has it, else simulated as below), its full damage unknown; Promod's x1.4 is a
 *     bullet's only. Shown with a "≈" (the damage list, the Scoreboard tab's DMG / ADR)
 * The effective damage of a hit: min(its full damage, the victim's health right before it) - overkill does not count; the lethal
 * hit on a victim whose health before it is exact (a) took all of it (checked against the player state: a kill from 100 whose
 * recorded damage is lower - an arm hit - still took 100).
 * The victim's health before a hit:
 *   a) exact where the demo has it: the health of the player the demo shows (player state stats[0], DemoData.psHud) in the
 *      snapshot before the hit - the simulation below is set to it
 *   b) else simulated per life, in time order over every CODTV hit (teammates' too - they take health, they do not count):
 *      MAX_HEALTH at a spawn (a round's start, the first hit after a death), minus each hit's full damage; regeneration as
 *      Promod's (and the stock game's) _healthoverlay.gsc playerHealthRegen: every 50 ms; none while less than
 *      REGEN_DELAY has passed since the damage was noticed (the tick after it); then straight to full health, or - after
 *      the health fell to VERY_HURT of the maximum or below ("veryHurt") - REGEN_STEP per tick up to it. Several attackers
 *      take from the same health. Damage the record does not have (grenades, melee, falls, the bomb) is not in it: there
 *      the simulation is too high until the next exact value or spawn.
 * DMG: the effective damage of the CODTV hits and the approx kills on enemies while a match round was live, up to its decision
 * (without round logic: every hit); team damage the same on teammates; ADR = DMG / the rounds played (combat.js roundsPlayed). A player
 * the CODTV record does not cover completely (combat.js coverage): n/a.
 */
import { upperBound } from './match.js';

// CoD4 / Promod (_healthoverlay.gsc): the health of a player, the regeneration
export const MAX_HEALTH = 100, REGEN_DELAY = 5000, REGEN_TICK = 50, REGEN_STEP = 10, VERY_HURT = 0.55;
// Promod's bullet damage multiplier (_globallogic.gsc Callback_PlayerDamage)
const PROMOD_BULLET = 1.4;
// a hit and the kill it caused: the kill within this window after (or a moment before) the damage
const KILL_AFTER = 300, KILL_BEFORE = 50;
// the player state's health counts for a hit when its snapshot is at most this much before it
const EXACT_WINDOW = 200;

// a hit location's multiplier in the weapon file (WeaponDef locationDamageMultipliers: loc* keys; missing: 1)
const LOC_KEY = {
  none: 'locNone', helmet: 'locHelmet', head: 'locHead', neck: 'locNeck', torso_upper: 'locTorsoUpper', torso_lower: 'locTorsoLower',
  right_arm_upper: 'locRightArmUpper', left_arm_upper: 'locLeftArmUpper', right_arm_lower: 'locRightArmLower', left_arm_lower: 'locLeftArmLower',
  right_hand: 'locRightHand', left_hand: 'locLeftHand', right_leg_upper: 'locRightLegUpper', left_leg_upper: 'locLeftLegUpper',
  right_leg_lower: 'locRightLegLower', left_leg_lower: 'locLeftLegLower', right_foot: 'locRightFoot', left_foot: 'locLeftFoot', gun: 'locGun'
};
const GROUP = { HEAD: 'head', NECK: 'neck', CHEST: 'chest', STOMACH: 'stomach', ARMS: 'arm', LEGS: 'leg' };
// the weapons that do no bullet damage (their kills have no CODTV hit): grenades, C4, claymores, RPGs, grenade launchers
// (gl_* and the *_gl_mp attachments), cars and barrels, the airstrike and the helicopter
const NON_BULLET = /^(frag_grenade|c4|claymore|rpg|at4|gl_|concussion_grenade|flash_grenade|smoke_grenade|destructible_car|explodable_barrel|artillery|airstrike|cobra_|hind_|helicopter)|_gl_mp$/;

// Promod's scope hitbox arms fix (_globallogic.gsc Callback_PlayerDamage, promod 2.93: after the x1.4): the snipers, the arms
const PROMOD_SNIPERS = new Set(['m40a3_mp', 'remington700_mp']), ARM_FIX_DAMAGE = 100, ARM_FIX_DIST = 100, ARM_FIX_ANGLE = 20;
/** Promod's scope hitbox arms fix for a recorded hit (not one through a wall or a player: iDFlags 8, the game's
 *  DAMAGE_PENETRATION - the record's shot start away from the shooter, collect.js "through"): an M40A3 / R700 on the right
 *  upper arm does 100; on a lower arm while the two players face each other - more than 100 units apart and the victim's
 *  view turned round within 20 degrees of the shooter's (angleDiff: yaws only) -> true where it applies */
export function promodArmFix(d, h, weapon) {
  if (!PROMOD_SNIPERS.has(weapon) || h.through) return false;
  if (h.hitloc === 'right_arm_upper') return true;
  if (h.hitloc !== 'left_arm_lower' && h.hitloc !== 'right_arm_lower') return false;
  const at = cl => {
    const P = d.positions && d.positions[cl];
    if (!P || !P.t.length) return null;
    const i = upperBound(P.t, h.t) - 1;
    return i >= 0 && h.t - P.t[i] <= 300 ? i : null;
  };
  const v = at(h.victim), s = at(h.shooter);
  if (v == null || s == null) return false;
  const V = d.positions[h.victim], S = d.positions[h.shooter];
  if (Math.hypot(V.x[v] - S.x[s], V.y[v] - S.y[s], V.z[v] - S.z[s]) <= ARM_FIX_DIST) return false;
  let mine = V.yaw[v] + 180;
  if (mine > 180) mine -= 360;
  let diff = mine - S.yaw[s];
  if (diff > 180) diff -= 360; else if (diff < -180) diff += 360;
  return diff > -ARM_FIX_ANGLE && diff < ARM_FIX_ANGLE;
}

/** a kill by a player whose damage the CODTV record cannot hold: explosives, the knife, a direct impact - not a fall, the
 *  world, a suicide or the bomb -> 'explosive' / 'knife' / 'impact', else null */
export function nonBulletKill(k) {
  if (!k || k.attacker == null || k.attacker >= 64 || k.victim == null || k.victim >= 64 || k.suicide || k.world || k.falling || k.bomb) return null;
  if (k.knife || k.mod === 'MOD_MELEE') return 'knife';
  if (k.mod === 'MOD_IMPACT') return 'impact';
  if (k.nade || k.car || (k.weaponName && NON_BULLET.test(k.weaponName))) return 'explosive';
  return null;
}

const models = new WeakMap();

/** a server that records the damage before the hit location's multiplier and Promod's x1.4 (its measured scale is not 1) */
export const recordsBase = d => { const sc = d.damageScale; return !!(sc && sc.verified && sc.factor !== 1); };
/** the full damage needs the weapon files (main.js loads them before buildDamage) */
export const needsWeapons = d => recordsBase(d) && (d.codtvDamage || []).length > 0;

/** the full damage of a recorded hit (above): both products 32-bit floats, then (int) truncates (checked against a server
 *  that records the damage done: an AK-47 head hit, 40 x 1.4 = 55.99999 as a double but 56 as a float, is int(56 x 1.4) =
 *  78 there) */
export function fullDamage(raw, P, loc) {
  const k = P && LOC_KEY[loc] && P[LOC_KEY[loc]] != null ? Number(P[LOC_KEY[loc]]) : 1;
  const afterLoc = Math.max(1, Math.trunc(Math.fround(Math.fround(k) * raw)));
  return Math.trunc(Math.fround(afterLoc * Math.fround(PROMOD_BULLET)));
}

/** the damage model of a demo (built by main.js with the weapon files; else now, without them) */
export function damageModel(d) { return models.get(d) || buildDamage(d, null); }

/** the model: { hits, byShooter: Map shooter -> { idx, times }, amounts, base, anomalies } - and the players' damage
 *  fields, the POV damage export's dealt damage and the Events tab's damage rows written into the demo's data */
export function buildDamage(d, table) {
  const C4 = window.C4, W = C4.weaponFile;
  const base = recordsBase(d), T = base && table && table.weapons ? C4.weapons.promodTable(table, d.meta) : null;
  const promod = !!(W && W.isPromod(d.meta)), params = new Map();
  const paramsOf = w => { if (!params.has(w)) params.set(w, T && W ? W.params(T, w, promod) : null); return params.get(w); };
  const hits = [];
  for (const h of d.codtvDamage || []) {
    if (!(Number.isFinite(h.damage) && h.damage > 0)) continue;
    const loc = h.hitloc || 'none';
    // (a base-recording server without the weapon files: no number - never a wrong one; Promod's arm fix after its x1.4)
    const armFix = base && promod && T && promodArmFix(d, h, h.weapon);
    const dmg = !base ? h.damage : T ? (armFix ? ARM_FIX_DAMAGE : fullDamage(h.damage, paramsOf(h.weapon), loc)) : null;
    hits.push({ t: h.t, shooter: h.shooter, victim: h.victim, raw: h.damage, dmg, armFix: !!armFix, eff: null, hpBefore: null, hpExact: false, loc, exact: true,
      head: loc === 'head' || loc === 'helmet', lethal: false, team: !!h.team, counted: false, round: -1,
      x: Number.isFinite(h.x) ? h.x : null, y: Number.isFinite(h.y) ? h.y : null, z: Number.isFinite(h.z) ? h.z : null });
  }
  // the lethal CODTV hit: per kill the last hit of the killer on the victim in the window before it
  const byPair = new Map();
  hits.forEach((h, i) => { const k = h.shooter + ':' + h.victim; if (!byPair.has(k)) byPair.set(k, []); byPair.get(k).push(i); });
  for (const k of d.kills || []) {
    const ids = byPair.get(k.attacker + ':' + k.victim);
    if (!ids) continue;
    let best = -1;
    for (const i of ids) { const t = hits[i].t; if (t >= k.t - KILL_AFTER && t <= k.t + KILL_BEFORE && (best < 0 || t >= hits[best].t)) best = i; }
    if (best >= 0) hits[best].lethal = true;
  }
  // the kills without a record of their damage (nonBulletKill): one approx hit each, unless a CODTV hit of the killer on the
  // victim was lethal (then it is that one)
  for (const k of d.kills || []) {
    const kind = nonBulletKill(k);
    if (!kind) continue;
    const ids = byPair.get(k.attacker + ':' + k.victim);
    if (ids && ids.some(i => hits[i].lethal && hits[i].t >= k.t - KILL_AFTER && hits[i].t <= k.t + KILL_BEFORE)) continue;
    hits.push({ t: k.t, shooter: k.attacker, victim: k.victim, raw: null, dmg: null, eff: null, hpBefore: null, hpExact: false, loc: 'none', exact: false,
      approx: true, kind, weapon: k.weaponName || k.mod || null, kill: k, head: false, lethal: true, team: !!k.teamkill, counted: false, round: -1,
      x: null, y: null, z: null });
  }
  const anomalies = simulateHealth(d, hits);
  countDamage(d, hits);
  // (an exact hit is a CODTV one: in the list above already)
  for (const h of (d.hits && d.hits.hits) || []) {
    if (h.exact) continue;
    const loc = h.loc || GROUP[h.group] || 'none';
    hits.push({ t: h.t, shooter: h.shooter, victim: h.victim, raw: null, dmg: null, eff: null, hpBefore: null, hpExact: false, loc, exact: false,
      head: !!h.head || loc === 'head' || loc === 'helmet', lethal: !!h.lethal, team: false, counted: false, round: -1, x: null, y: null, z: null });
  }
  hits.sort((a, b) => a.t - b.t);
  const byShooter = new Map();
  hits.forEach((h, i) => { let s = byShooter.get(h.shooter); if (!s) byShooter.set(h.shooter, s = { idx: [], times: [] }); s.idx.push(i); s.times.push(h.t); });
  const model = { hits, byShooter, amounts: hits.some(h => h.exact), base, pending: base && !T && hits.some(h => h.exact), anomalies };
  models.set(d, model);
  writeDamage(d, model);
  return model;
}

/** the victims' health before each CODTV hit (a, b above) and the hits' effective damage -> { exact, simulated, missedLife }
 *  (missedLife: a hit on a player the simulation had at 0 without a kill - a life it did not see; he gets full health) */
function simulateHealth(d, hits) {
  const H = d.psHud, ev = [];
  hits.forEach((h, i) => { if (h.dmg != null || h.approx) ev.push({ t: h.t, k: 1, i }); });
  for (const k of d.kills || []) if (k.victim != null && k.victim < 64) ev.push({ t: k.t, k: 2, v: k.victim });
  for (const r of d.rounds || []) ev.push({ t: r.segStart, k: 0 });
  ev.sort((a, b) => a.t - b.t || a.k - b.k || (a.i || 0) - (b.i || 0));
  const state = new Map(), out = { exact: 0, simulated: 0, missedLife: 0 };
  const fresh = () => ({ hp: MAX_HEALTH, max: MAX_HEALTH, hurt: -Infinity, very: false, dead: false, lastHit: -Infinity });
  const tick = t => Math.ceil(t / REGEN_TICK) * REGEN_TICK;
  const regen = (s, t) => {
    if (s.hp >= s.max) return;
    const first = tick(s.hurt + REGEN_DELAY);
    if (t < first) return;
    if (!s.very) { s.hp = s.max; return; }
    s.hp = Math.min(s.max, s.hp + REGEN_STEP * (Math.floor((t - first) / REGEN_TICK) + 1));
    if (s.hp >= s.max) s.very = false;
  };
  /** the player state's health of client cl in the snapshot before t (within EXACT_WINDOW) -> [health, max] or null */
  const exactAt = (cl, t, after) => {
    if (!H || !H.t || !H.t.length) return null;
    const i = upperBound(H.t, t - 1) - 1;
    if (i < 0 || H.client[i] !== cl || t - H.t[i] > EXACT_WINDOW || H.t[i] <= after || H.health[i] <= 0) return null;
    return [H.health[i], H.maxHealth && H.maxHealth[i] > 0 ? H.maxHealth[i] : MAX_HEALTH];
  };
  for (const e of ev) {
    if (e.k === 0) { state.clear(); continue; }
    if (e.k === 2) { const s = state.get(e.v); if (s) { s.dead = true; s.hp = 0; } else state.set(e.v, Object.assign(fresh(), { dead: true, hp: 0 })); continue; }
    const h = hits[e.i];
    let s = state.get(h.victim);
    if (!s || s.dead) state.set(h.victim, s = fresh());
    regen(s, h.t);
    const ex = exactAt(h.victim, h.t, s.lastHit);
    if (ex) { s.hp = ex[0]; s.max = ex[1]; s.very = s.hp <= VERY_HURT * s.max; h.hpExact = true; out.exact++; }
    else out.simulated++;
    // (the record has a hit, so the victim lives: a simulation at 0 missed a life - full health)
    if (s.hp <= 0) { s.hp = s.max; s.very = false; out.missedLife++; }
    h.hpBefore = s.hp;
    // (an approx kill: the health left was its damage - the kill that follows ends the life)
    if (h.approx) { h.eff = s.hp; s.hp = 0; s.lastHit = h.t; continue; }
    // (the lethal hit on a victim whose health before it is exact: it took all of it - the player state shows the death from
    // there, also where the recorded damage is lower: two one-shot arm kills from 100 in the x64 demos counted 61 and 98)
    h.eff = h.lethal && h.hpExact ? s.hp : Math.min(h.dmg, s.hp);
    s.hp = h.lethal && h.hpExact ? 0 : Math.max(0, s.hp - h.dmg);
    s.hurt = tick(h.t);
    s.lastHit = h.t;
    if (s.hp <= VERY_HURT * s.max) s.very = true;
  }
  return out;
}

/** which CODTV hits count (while a match round is live, up to its decision; without round logic every hit) and their round */
function countDamage(d, hits) {
  const C4 = window.C4, live = r => r.kind === 'round', roundLogic = (d.rounds || []).some(live);
  for (const h of hits) {
    if (h.dmg == null && !h.approx) continue;
    const ri = C4.events.roundAt(d.rounds, h.t);
    h.round = ri;
    if (!roundLogic) { h.counted = true; continue; }
    if (ri < 0 || !live(d.rounds[ri])) continue;
    const r = d.rounds[ri], from = r.start != null ? r.start : r.segStart, until = r.end != null ? r.end : r.segEnd;
    h.counted = h.t >= from && h.t <= until;
  }
}

/** the model into the demo's data: the players' damage fields, the POV damage export's dealt damage, the damage events */
function writeDamage(d, M) {
  const has = M.amounts && !M.pending, sc = d.damageScale;
  const per = new Map(d.players.map(p => [p.client, { dmg: 0, team: 0, approx: 0, byRound: new Map() }]));
  for (const h of M.hits) {
    if (!(h.exact || h.approx) || !h.counted || h.eff == null || h.shooter === h.victim) continue;
    const s = per.get(h.shooter);
    if (!s) continue;
    if (h.team) { s.team += h.eff; continue; }
    s.dmg += h.eff;
    if (h.approx) s.approx++;
    s.byRound.set(h.round, (s.byRound.get(h.round) || 0) + h.eff);
  }
  for (const p of d.players) {
    const s = per.get(p.client), ok = has && !p.damageIncomplete;
    p.damage = ok ? s.dmg : null;
    p.teamDamage = ok ? s.team : null;
    p.damageByRound = ok ? [...s.byRound].sort((a, b) => a[0] - b[0]).map(([round, damage]) => ({ round, damage })) : null;
    p.damageUnverified = ok && !!sc && !sc.verified;
    p.damageApprox = ok ? s.approx : 0;                // (the kills counted with the victim's health left: DMG / ADR "≈")
    p.adr = ok && p.roundsPlayed ? s.dmg / p.roundsPlayed : null;
  }
  // the POV damage export (povDamage.js): the damage the recording player dealt - full and effective - per round bucket,
  // in all and per opponent
  const pd = d.povDamage, pov = d.meta && d.meta.povClient;
  // (filled anew: a second build of the same demo does not add to the first)
  if (pd) for (const o of [...(pd.rounds || []), pd.otherLive, pd.overview, ...(pd.opponents || [])]) if (o) { o.damageDealt = null; o.damageDealtCapped = null; }
  if (pd && has && pov != null) {
    const bucketOf = ri => (pd.rounds || []).find(b => b.round === ri) || pd.otherLive || null;
    // (an approx kill: its full damage unknown - the health it took for both)
    const add = (o, h) => { o.damageDealt = (o.damageDealt || 0) + (h.dmg != null ? h.dmg : h.eff); o.damageDealtCapped = (o.damageDealtCapped || 0) + h.eff; };
    const opp = new Map((pd.opponents || []).map(o => [o.client, o]));
    let any = false;
    for (const h of M.hits) {
      if (!(h.exact || h.approx) || !h.counted || h.team || h.shooter !== pov || h.eff == null) continue;
      any = true;
      const b = bucketOf(h.round);
      if (b) add(b, h);
      if (pd.overview) add(pd.overview, h);
      if (opp.has(h.victim)) add(opp.get(h.victim), h);
    }
    if (!any && pd.overview) { pd.overview.damageDealt = null; pd.overview.damageDealtCapped = null; }
  }
  // the Events tab's damage rows (events.js "damage"): the full and the effective damage of each hit
  const byKey = new Map();
  for (const h of M.hits) if (h.exact) { const k = h.t + ':' + h.shooter + ':' + h.victim + ':' + h.raw + ':' + h.loc; if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(h); }
  const strip = s => String(s || '').replace(/\^[0-9]/g, '');
  const name = cl => { const p = d.players.find(x => x.client === cl); return p ? strip(p.cleanName || p.name) : '#' + cl; };
  for (const e of d.events || []) {
    if (e.type !== 'damage') continue;
    const list = byKey.get(e.t + ':' + e.shooter + ':' + e.victim + ':' + e.damage + ':' + (e.hitloc || 'none'));
    const h = list && list.shift();
    if (!h || h.dmg == null) continue;
    e.damageFull = h.dmg;
    e.damageEffective = h.eff;
    e.text = name(e.shooter) + ' damage done: ' + h.dmg + ' ' + h.loc + ' (effective ' + h.eff + ') to ' + name(e.victim);
  }
}
