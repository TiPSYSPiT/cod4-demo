/* The hits of the Damage toggle (replay.js: the player bar's Damage button; drawn by the 2D view, view2d.js drawHits, and
 * the 3D view, actors.js projectHitDamage): one list per demo, sorted by time.
 *   - the CODTV hits (DemoData.codtvDamage): the damage, the hit location, the impact point - exact
 *   - the server's hit events the CODTV record does not hold (DemoData.hits.hits that are not exact): where the bullet went,
 *     a headshot, the lethal one - no amount (the demo has none: none is invented)
 * Each: { t, shooter, victim, dmg (number | null), part ('head', 'chest', ...), head, lethal, x, y, z (the impact | null) }.
 */
import { upperBound } from './match.js';

/** how long a hit stays on the view (demo time, ms) - it rises and fades meanwhile */
export const HIT_LIFE = 2500;

// the game's hit locations (G_GetHitLocationString) as a short body part
const PART = {
  head: 'head', helmet: 'head', neck: 'neck', torso_upper: 'chest', torso_lower: 'stomach',
  right_arm_upper: 'arm', left_arm_upper: 'arm', right_arm_lower: 'arm', left_arm_lower: 'arm', right_hand: 'hand', left_hand: 'hand',
  right_leg_upper: 'leg', left_leg_upper: 'leg', right_leg_lower: 'leg', left_leg_lower: 'leg', right_foot: 'foot', left_foot: 'foot',
  gun: 'gun', none: ''
};
const GROUP = { HEAD: 'head', NECK: 'neck', CHEST: 'chest', STOMACH: 'stomach', ARMS: 'arm', LEGS: 'leg' };

const cache = new WeakMap();

/** the demo's hits for the Damage toggle (above), built once per demo */
export function hitMarks(d) {
  if (cache.has(d)) return cache.get(d);
  const out = [];
  // the lethal hit: the kill of the victim by the shooter right after it (CODTV sends the damage before the kill)
  const kills = new Map();
  for (const k of d.kills || []) { if (!kills.has(k.victim)) kills.set(k.victim, []); kills.get(k.victim).push(k); }
  const lethal = (shooter, victim, t) => (kills.get(victim) || []).some(k => k.attacker === shooter && k.t >= t - 50 && k.t <= t + 300);
  for (const h of d.codtvDamage || []) {
    if (!(Number.isFinite(h.damage) && h.damage > 0)) continue;
    const part = PART[h.hitloc] != null ? PART[h.hitloc] : '';
    out.push({ t: h.t, shooter: h.shooter, victim: h.victim, dmg: h.damage, part, head: part === 'head', lethal: lethal(h.shooter, h.victim, h.t),
      x: Number.isFinite(h.x) ? h.x : null, y: Number.isFinite(h.y) ? h.y : null, z: Number.isFinite(h.z) ? h.z : null });
  }
  // (an exact hit is a CODTV one: in the list above already)
  for (const h of (d.hits && d.hits.hits) || []) {
    if (h.exact) continue;
    const part = PART[h.loc] != null ? PART[h.loc] : GROUP[h.group] || '';
    out.push({ t: h.t, shooter: h.shooter, victim: h.victim, dmg: null, part, head: !!h.head || part === 'head', lethal: !!h.lethal, x: null, y: null, z: null });
  }
  out.sort((a, b) => a.t - b.t);
  const res = { list: out, times: out.map(h => h.t), amounts: out.some(h => h.dmg != null) };
  cache.set(d, res);
  return res;
}

/** the hits still shown at t: those of the last HIT_LIFE, oldest first -> [{h, age (0..1)}] */
export function hitsAt(d, t) {
  const M = hitMarks(d), from = t - HIT_LIFE, out = [];
  // (a hit exactly HIT_LIFE old has faded out)
  for (let i = upperBound(M.times, from); i < M.list.length && M.list[i].t <= t; i++) out.push({ h: M.list[i], age: (t - M.list[i].t) / HIT_LIFE });
  return out;
}

/** a hit's label: "84 head" (with the amount where the demo has it), else the body part */
export function hitLabel(h) {
  const part = h.part || 'hit';
  return h.dmg != null ? h.dmg + ' ' + part : part;
}
