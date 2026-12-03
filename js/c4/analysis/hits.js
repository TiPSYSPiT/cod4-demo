/* The Hits tab's data (DemoData.hits; DOM-free, in the worker): every bullet hit on a player - where it hit (hit location, the
 * engine's hit box and the point within it) and the shooter's aim offset to the victim's head and chest at that moment - and
 * the shots that missed with an enemy close to the crosshair ("near misses", ≈).
 *
 * The hits. A CODTV demo (codtvDamage): its hits with their victim and exact hit location - and, where its record missed a
 * hit (one server records only the hits around the recording player), the server's own event of that hit (below; no CODTV
 * record of the shooter at that moment, damage 0 included, and a living player at the impact). Any other demo: the server's bullet
 * event for a player hit (event 41, PlayerCmd_finishPlayerDamage: sent to every client but the victim, so present for every
 * shooter whose hit reaches the recorder's snapshot - fx3d.impacts, surfType 7): the exact impact point, the shooter, an exact
 * head flag (hit location head - not helmet, not neck) and the kill flag; the victim is the player nearest to the impact.
 * Lag compensation: the server traced the bullet against the victim where he was the shooter's lag earlier
 * (G_AntiLagRewindClientPos), the demo shows him later - per shooter the rewind (0..400 ms) that brings his hits closest to their
 * victims' body axis (the median of his hits: about his ping) places the victim at the hit.
 * The hit location (stock, ≈): as the engine picks it (xanim/dobj.cpp DObjTraceline, game/bullet.h riflePriorityMap) - the
 * bullet's ray (the shooter's eye through the impact point) against the game's hit boxes of the victim's stance (C4.hitFigure:
 * body_mp_usmc_assault + head, placed with the stance pose - the demo does not carry the animated pose), the box of the highest
 * priority the ray passes (head 9, neck 9, torso_upper 8, torso_lower 7 ...: a chest hit counts as chest even where the ray
 * meets the trunk box first); a ray that passes none (the real pose differs): the box nearest the impact. Head and helmet only
 * with the head flag, which is exact (and agrees with the CODTV locations: 22 of 24 head hits flagged, no other hit).
 * The aim offset: the angle between the shooter's view (positions: 20 Hz entity angles, the recorder's 125 Hz frames where
 * present) from his eye (the stance's view height) and the victim's head / chest (the stance pose's head box centre / the
 * collarbone boxes' centre), as yaw and pitch: + = the target right of / above the crosshair. A view known to ~0.1° - the
 * offsets of hits scatter ~1° (the weapon's spread, the 20 Hz angles, lag).
 * Only the counted time: a match round while live, up to its decision (as the Scoreboard); without round logic every hit. */
C4.define('hits', function (C4) {
  'use strict';
  const EYE = { stand: 60, crouch: 40, prone: 11 };       // view heights (bg_pmove.cpp)
  const LAGS = [0, 25, 50, 75, 100, 125, 150, 200, 250, 300, 400];
  const VICTIM_DIST = 90;          // an impact this far from a player's body centre at most
  // units: a box this much larger for the ray - the victim's place is known to a few units (20 Hz, the lag rewind) and his pose is
  // the stance's aiming animation, not the one he played: measured on the CODTV demo's exact locations, 0 / 2 / 4 / 6 units put
  // 45 / 60 / 71 / 54 % of the hits into their group - the small neck box (priority 9) less: with 4 it took chest hits (a fifth of
  // a match's hits neck; the CODTV demo: 11 %), with 1 the CODTV hits are 76 % right and a stock match's 10 % neck
  const HIT_TOL = 4, NECK_TOL = 1;
  const RAY_PAST = 1.6;            // the ray to 1.6 x the impact's distance (a box behind the impact can still win)
  const MISS_CONE = 6;             // degrees: a shot without a hit is a near miss of the enemy this close to the crosshair
  const NO_HIT_MS = 150;           // a shot with an impact of the shooter this close is a hit
  const POS_GAP = 120;             // ms: a position this far from t at most
  // the groups of the table (g_HitLocNames index -> group): HEAD = head and helmet, the game's headshot (_globallogic.gsc
  // isHeadShot); NECK apart; CHEST = torso_upper; STOMACH = torso_lower; ARMS with the hands; LEGS with the feet
  const GROUPS = ['HEAD', 'NECK', 'CHEST', 'STOMACH', 'ARMS', 'LEGS', 'GUN'];
  const LOC_GROUP = [-1, 0, 0, 1, 2, 3, 4, 4, 4, 4, 4, 4, 5, 5, 5, 5, 5, 5, 6];
  const r1 = v => Math.round(v * 10) / 10, r2 = v => Math.round(v * 100) / 100, r3 = v => Math.round(v * 1000) / 1000;

  /** the boxes of a stance as objects (cached) */
  const cache = {};
  function boxes(stance) {
    if (cache[stance]) return cache[stance];
    const F = C4.hitFigure, list = (stance === 'bind' ? F.figure.boxes : F.stances[stance] || F.stances.stand);
    cache[stance] = list.map(a => {
      const bone = a[0], R = a.slice(1, 10), p = a.slice(10, 13), mins = a.slice(13, 16), maxs = a.slice(16, 19);
      return { bone, loc: F.boneLoc[bone], R, p, mins, maxs, c: [0, 1, 2].map(k => (mins[k] + maxs[k]) / 2), h: [0, 1, 2].map(k => Math.max(0.01, (maxs[k] - mins[k]) / 2)) };
    });
    return cache[stance];
  }
  /** a model-space point into box b's frame -> [x, y, z] */
  function inBox(b, L) {
    const d = [L[0] - b.p[0], L[1] - b.p[1], L[2] - b.p[2]], R = b.R;
    return [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]];
  }
  /** the point's distance outside box b (0 inside) and its place relative to it (per axis: -1..1 within the box, beyond it
   *  outside - the tab maps it into the box) */
  function onBox(b, L) {
    const q = inBox(b, L);
    let o = 0;
    for (let k = 0; k < 3; k++) { const e = Math.max(b.mins[k] - q[k], 0, q[k] - b.maxs[k]); o += e * e; }
    return { dist: Math.sqrt(o), uvw: q.map((v, k) => (v - b.c[k]) / b.h[k]) };
  }
  /** the centre of a box in model space */
  const centre = b => [0, 1, 2].map(k => b.p[k] + b.R[3 * k] * b.c[0] + b.R[3 * k + 1] * b.c[1] + b.R[3 * k + 2] * b.c[2]);
  /** where a ray (model space: from O along D, D's length = the distance to the impact) enters box b, expanded by HIT_TOL ->
   *  the ray parameter (0..RAY_PAST) or null (slab test, as DObjTraceline in the bone's frame) */
  function rayBox(b, O, D) {
    const o = inBox(b, O), R = b.R, dd = [R[0] * D[0] + R[3] * D[1] + R[6] * D[2], R[1] * D[0] + R[4] * D[1] + R[7] * D[2], R[2] * D[0] + R[5] * D[1] + R[8] * D[2]];
    let lo = 0, hi = RAY_PAST;
    for (let k = 0; k < 3; k++) {
      const tol = b.loc === 3 ? NECK_TOL : HIT_TOL, a = b.mins[k] - tol, c = b.maxs[k] + tol;
      if (Math.abs(dd[k]) < 1e-9) { if (o[k] < a || o[k] > c) return null; continue; }
      let t1 = (a - o[k]) / dd[k], t2 = (c - o[k]) / dd[k];
      if (t1 > t2) { const x = t1; t1 = t2; t2 = x; }
      lo = Math.max(lo, t1); hi = Math.min(hi, t2);
      if (lo > hi) return null;
    }
    return lo;
  }
  /** the hit box of an impact L (model space; O: the shooter's eye, the ray from it through L) in a stance - the exact location
   *  loc (CODTV: its box on the ray, else its nearest), else the box of the highest priority on the ray (head only with the
   *  head flag), else the box nearest L -> {box, loc, uvw (L relative to the box: -1..1 inside), dist (L off the box)} */
  function classify(L, stance, { loc = null, head = false, O = null } = {}) {
    const F = C4.hitFigure, list = boxes(stance);
    // (the head and helmet boxes only with the head flag: the server's head hits are all "head" - no helmet hit in the CODTV
    // data either - and a helmet box (priority 9) on the ray would outrank the chest of a ray that grazes it)
    const allowed = b => (loc != null ? b.loc === loc || (loc === 2 && b.loc === 1) : head ? b.loc === 2 || b.loc === 1 : b.loc !== 2 && b.loc !== 1);
    let best = null;
    if (O) {
      const D = [L[0] - O[0], L[1] - O[1], L[2] - O[2]];
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (!allowed(b)) continue;
        const u = rayBox(b, O, D);
        if (u == null) continue;
        const pri = F.priority[b.loc];
        if (!best || pri > best.pri || (pri === best.pri && u < best.u)) best = { box: i, pri, u };
      }
    }
    if (best) {
      // (the place: the impact's own, relative to the box the ray picked)
      const b = list[best.box], o = onBox(b, L);
      return { box: best.box, loc: loc != null ? loc : b.loc, uvw: o.uvw, dist: o.dist, ray: true };
    }
    for (let i = 0; i < list.length; i++) {
      const b = list[i];
      if (!allowed(b)) continue;
      const o = onBox(b, L);
      if (!best || o.dist < best.dist) best = { box: i, loc: loc != null ? loc : b.loc, uvw: o.uvw, dist: o.dist, ray: false };
    }
    return best;
  }
  /** the target points of a stance in model space: head (the head box's centre), chest (the collarbone boxes' centre) */
  const targets = {};
  function target(stance) {
    if (targets[stance]) return targets[stance];
    const list = boxes(stance);
    const of = loc => { const bs = list.filter(b => b.loc === loc), cs = bs.map(centre); return [0, 1, 2].map(k => cs.reduce((a, c) => a + c[k], 0) / Math.max(1, cs.length)); };
    targets[stance] = { head: of(2), chest: of(4) };
    return targets[stance];
  }

  function analyze(d, ctx = {}) {
    const F = C4.hitFigure;
    if (!F) return;
    const PF = C4.collect.PF;
    const weaponName = ctx.weaponName || (() => null);
    const sideAt = ctx.sideAt || (() => 0);
    const teamOf = new Map(d.players.map(p => [p.client, p.team]));
    // the counted time (combat.js damage: live match rounds up to the decision; without round logic everything)
    const roundLogic = d.rounds.some(r => r.kind === 'round');
    const roundOf = t => {
      if (!roundLogic) return -1;
      const ri = C4.events.roundAt(d.rounds, t), r = ri >= 0 ? d.rounds[ri] : null;
      if (!r || r.kind !== 'round') return null;
      return t >= (r.start != null ? r.start : r.segStart) && t <= (r.end != null ? r.end : r.segEnd) ? ri : null;
    };
    // a player's state at t: the snapshot rows interpolated (the recorder's 125 Hz frames for his view where present)
    const at = (cl, t, view = false) => {
      const P = d.positions[cl];
      if (!P || !P.t.length) return null;
      let lo = 0, hi = P.t.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (P.t[m] <= t) lo = m + 1; else hi = m; }
      const i = Math.max(0, lo - 1), j = Math.min(P.t.length - 1, lo);
      if (Math.abs(P.t[i] - t) > POS_GAP && Math.abs(P.t[j] - t) > POS_GAP) return null;
      const f = P.t[j] === P.t[i] ? 0 : Math.max(0, Math.min(1, (t - P.t[i]) / (P.t[j] - P.t[i])));
      const L = (a, b) => a + (b - a) * f;
      let dy = P.yaw[j] - P.yaw[i]; dy -= Math.round(dy / 360) * 360;
      const fl = P.flags[f < 0.5 ? i : j];
      const s = { x: L(P.x[i], P.x[j]), y: L(P.y[i], P.y[j]), z: L(P.z[i], P.z[j]), yaw: P.yaw[i] + dy * f, pitch: L(P.pitch[i], P.pitch[j]),
        stance: fl & PF.PRONE ? 'prone' : fl & PF.CROUCH ? 'crouch' : 'stand', dead: !!(fl & PF.DEAD), weapon: P.weapon ? P.weapon[f < 0.5 ? i : j] : 0 };
      const A = view && P.archive;
      if (A && A.t && A.t.length) {
        let a = 0, b = A.t.length;
        while (a < b) { const m = (a + b) >> 1; if (A.t[m] <= t) a = m + 1; else b = m; }
        if (a > 0 && a < A.t.length && A.t[a] - A.t[a - 1] <= 20) {
          const k = (t - A.t[a - 1]) / (A.t[a] - A.t[a - 1]);
          let ay = A.yaw[a] - A.yaw[a - 1]; ay -= Math.round(ay / 360) * 360;
          s.x = A.x[a - 1] + (A.x[a] - A.x[a - 1]) * k; s.y = A.y[a - 1] + (A.y[a] - A.y[a - 1]) * k; s.z = A.z[a - 1] + (A.z[a] - A.z[a - 1]) * k;
          s.yaw = A.yaw[a - 1] + ay * k; s.pitch = A.pitch[a - 1] + (A.pitch[a] - A.pitch[a - 1]) * k;
        }
      }
      return s;
    };
    /** a world point in the frame of player state v: [fwd, left, up] */
    const local = (v, x, y, z) => { const a = v.yaw * Math.PI / 180, dx = x - v.x, dy = y - v.y; return [dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a), z - v.z]; };
    const world = (v, L) => { const a = v.yaw * Math.PI / 180; return [v.x + Math.cos(a) * L[0] - Math.sin(a) * L[1], v.y + Math.sin(a) * L[0] + Math.cos(a) * L[1], v.z + L[2]]; };
    /** the view's offset to a world point: [yaw (+ right), pitch (+ above)], degrees */
    const offset = (s, p) => {
      const ez = s.z + EYE[s.stance];
      const ty = Math.atan2(p[1] - s.y, p[0] - s.x) * 180 / Math.PI, tp = -Math.atan2(p[2] - ez, Math.hypot(p[0] - s.x, p[1] - s.y)) * 180 / Math.PI;
      let dy = s.yaw - ty; dy -= Math.round(dy / 360) * 360;
      return [r2(dy), r2(s.pitch - tp)];
    };
    const aims = (s, v) => { const T = target(v.stance); return s ? { head: offset(s, world(v, T.head)), chest: offset(s, world(v, T.chest)) } : null; };
    // the player nearest an impact at t (its body: the axis from the feet to 70 above)
    const clients = Object.keys(d.positions).map(Number).filter(cl => cl < 64);
    const nearest = (x, y, z, t, not) => {
      let best = null, bd = VICTIM_DIST;
      for (const cl of clients) {
        if (cl === not) continue;
        const v = at(cl, t);
        if (!v) continue;
        const dz = z < v.z ? v.z - z : z > v.z + 70 ? z - v.z - 70 : 0, dd = Math.hypot(v.x - x, v.y - y, dz);
        if (dd < bd) { bd = dd; best = cl; }
      }
      return best;
    };

    // ---- the hits
    const codtv = (d.codtvDamage || []).filter(h => h.shooter !== h.victim);
    const hasCodtv = codtv.length > 0;
    const raw = [];
    for (const h of codtv) {
      const lethal = d.kills.some(k => k.attacker === h.shooter && k.victim === h.victim && Math.abs(k.t - h.t) <= 60);
      raw.push({ t: h.t, shooter: h.shooter, victim: h.victim, x: h.x, y: h.y, z: h.z, weapon: h.weapon || null, head: h.hitloc === 'head' || h.hitloc === 'helmet',
        lethal, loc: F.locs.indexOf(h.hitloc), exact: true });
    }
    // the server's own hit events: all of them in a demo without CODTV; with CODTV only those its record has nothing of the
    // shooter for at that moment (damage 0 included: a hit on a dying player) and that hit a living player
    const marks = new Map();
    for (const h of codtv.concat(d.codtvZero || [])) { let a = marks.get(h.shooter); if (!a) marks.set(h.shooter, a = []); a.push(h.t); }
    const marked = (cl, t) => (marks.get(cl) || []).some(x => Math.abs(x - t) <= 60);
    const deadAt = (cl, t) => d.kills.some(k => k.victim === cl && k.t < t - 10 && k.t > t - 3000);
    for (const r of (d.fx3d && d.fx3d.impacts) || []) {
      if (r[5] !== 7 || r[8] >= 64 || (hasCodtv && marked(r[8], r[0]))) continue;
      const victim = nearest(r[1], r[2], r[3], r[0], r[8]);
      if (victim == null || (hasCodtv && deadAt(victim, r[0]))) continue;
      raw.push({ t: r[0], shooter: r[8], victim, x: r[1], y: r[2], z: r[3], weapon: weaponName(r[6], r[0]), head: !!(r[7] & 1), lethal: !!(r[7] & 2), loc: null, exact: false });
    }
    raw.sort((a, b) => a.t - b.t);
    // lag per shooter: the median of the rewinds that bring his hits closest to their victims' body axis
    const best = new Map();
    for (const h of raw) {
      let b = null;
      for (const lag of LAGS) { const v = at(h.victim, h.t - lag); if (!v) continue; const dd = Math.hypot(v.x - h.x, v.y - h.y); if (!b || dd < b.d) b = { lag, d: dd }; }
      if (b) { let a = best.get(h.shooter); if (!a) best.set(h.shooter, a = []); a.push(b.lag); }
    }
    const lag = {};
    for (const [cl, a] of best) lag[cl] = a.slice().sort((x, y) => x - y)[a.length >> 1];
    const hits = [];
    for (const h of raw) {
      const ri = roundOf(h.t);
      if (ri === null) continue;
      const v = at(h.victim, h.t - (lag[h.shooter] || 0)) || at(h.victim, h.t);
      if (!v) continue;
      const L = local(v, h.x, h.y, h.z);
      const s = at(h.shooter, h.t, true);
      const O = s ? local(v, s.x, s.y, s.z + EYE[s.stance]) : null;
      const c = classify(L, v.stance, h.loc != null && h.loc >= 0 ? { loc: h.loc, O } : { head: h.head, O });
      if (!c) continue;
      const a = aims(s, v);
      hits.push({ t: h.t, shooter: h.shooter, victim: h.victim, team: teamOf.get(h.shooter) || null, round: ri, weapon: h.weapon,
        loc: F.locs[c.loc], group: GROUPS[LOC_GROUP[c.loc]] || null, exact: h.exact, head: h.head, lethal: h.lethal,
        stance: v.stance, back: O ? O[0] < 0 : L[0] < 0, bone: boxes(v.stance)[c.box].bone, uvw: c.uvw.map(r2), off: r1(c.dist), ray: c.ray,
        dist: s ? Math.round(Math.hypot(v.x - s.x, v.y - s.y, v.z - s.z)) : null, aimHead: a && a.head, aimChest: a && a.chest });
    }
    // ---- the near misses: shots with no impact of the shooter within NO_HIT_MS and an enemy within MISS_CONE of the crosshair
    const impactTimes = new Map();
    for (const h of raw) { let a = impactTimes.get(h.shooter); if (!a) impactTimes.set(h.shooter, a = []); a.push(h.t); }
    for (const a of impactTimes.values()) a.sort((x, y) => x - y);
    const hasImpact = (cl, t) => { const a = impactTimes.get(cl); if (!a) return false; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < t - NO_HIT_MS) lo = m + 1; else hi = m; } return lo < a.length && a[lo] <= t + NO_HIT_MS; };
    const misses = [];
    for (const [k, ts] of Object.entries(d.shotsSeen || {})) {
      const shooter = Number(k);
      if (shooter >= 64) continue;
      for (const t of ts) {
        if (hasImpact(shooter, t)) continue;
        const ri = roundOf(t);
        if (ri === null) continue;
        const s = at(shooter, t, true);
        if (!s || s.dead) continue;
        const ss = sideAt(shooter, t);
        let bv = null, ba = MISS_CONE, bcl = null;
        for (const cl of clients) {
          if (cl === shooter) continue;
          const vs = sideAt(cl, t);
          if ((ss === 1 || ss === 2) && vs === ss) continue;                    // (a teammate)
          const v = at(cl, t - (lag[shooter] || 0));
          if (!v || v.dead) continue;
          const o = offset(s, world(v, target(v.stance).chest)), ang = Math.hypot(o[0], o[1]);
          if (ang < ba) { ba = ang; bv = v; bcl = cl; }
        }
        if (!bv) continue;
        // where the crosshair passed the enemy: the view ray at his distance, in his frame
        const ez = s.z + EYE[s.stance], p = s.pitch * Math.PI / 180, y = s.yaw * Math.PI / 180;
        const dh = Math.hypot(bv.x - s.x, bv.y - s.y), k2 = dh / Math.max(0.2, Math.cos(p));
        const L = local(bv, s.x + Math.cos(p) * Math.cos(y) * k2, s.y + Math.cos(p) * Math.sin(y) * k2, ez - Math.sin(p) * k2);
        const a = aims(s, bv);
        misses.push({ t, shooter, victim: bcl, team: teamOf.get(shooter) || null, round: ri, weapon: weaponName(s.weapon, t), stance: bv.stance,
          back: L[0] < 0, side: r1(L[1]), up: r1(L[2]), dist: Math.round(Math.hypot(bv.x - s.x, bv.y - s.y, bv.z - s.z)), aimHead: a.head, aimChest: a.chest });
      }
    }
    misses.sort((a, b) => a.t - b.t);
    hits.sort((a, b) => a.t - b.t);
    // exact: every hit with its exact location (a complete CODTV record); source: where the hits come from
    const nExact = hits.filter(h => h.exact).length;
    d.hits = { version: 1, model: F.model, exact: hits.length > 0 && nExact === hits.length, exactHits: nExact,
      source: !hasCodtv ? 'server hit events' : nExact === hits.length ? 'codtv' : 'codtv + server hit events', lag, groups: GROUPS, hits, misses };
  }

  C4.hits = { analyze, classify, target, boxes, GROUPS, LOC_GROUP };
});
