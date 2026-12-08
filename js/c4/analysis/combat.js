/* Round combat statistics from the kills and rounds (DOM-free; build.js runs it on the finished data):
 * the opening duel (the round's first kill: first blood), trades (a kill that avenges a teammate the victim
 * killed within TRADE_MS), multikills (kills of one player in one round) and clutches (the last player of
 * a team alive against one or more enemies; won when the team wins the round). Only match rounds, only
 * kills while the round is live (up to its decision), with the scoreboard rule for credit (kdRule). The
 * players of a round are the team members the demo shows in it (a position in the round) - a player never
 * sent to the POV in a round is not counted there.
 * Damage (damage()): the rounds a player played, his damage and ADR - from the CODTV bullet hits only
 * (codtvDamage: a CoD4X server's demo; no other demo has damage values). A server's CODTV record is not always complete
 * (one records only the hits around the recording player) nor always the damage done (one records it before the mod's x1.4
 * bullet scaling): both are checked per demo - coverage(), scale(). */
C4.define('combat', function (C4) {
  'use strict';
  const TRADE_MS = 5000;
  const live = r => r.kind === 'round';

  /** has the client a position in round r (segStart .. segEnd): the demo shows him in it - he spawned */
  function inRound(d, client, r) {
    const P = d.positions && d.positions[client];
    if (!P || !P.t.length) return false;
    let lo = 0, hi = P.t.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (P.t[m] < r.segStart) lo = m + 1; else hi = m; }
    return lo < P.t.length && P.t[lo] < r.segEnd;
  }
  /** the players of team key in round r: members with a position in it */
  function roster(d, r, key) {
    const out = [];
    for (const p of d.players) if (p.team === key && inRound(d, p.client, r)) out.push(p.client);
    return out;
  }

  /** The Scoreboard's DMG and ADR, per player: p.roundsPlayed, p.damage, p.adr, p.teamDamage.
   *   roundsPlayed  the match rounds the player was on a team (allies / axis) when the round went live (after its
   *                 strat time) and spawned in (a position in the round) - a late join counts from his first full
   *                 round, a team switch on both sides, a player who left before a round or sat it out on the team
   *                 (a substitute) not for it; without any positions in the demo the team alone; null without round
   *                 logic (deathmatch and the like)
   *   damage        the raw damage of his bullet hits on enemies while a match round was live, up to its decision -
   *                 the value the server recorded (after the mod's scaling, overkill included: not capped at the
   *                 victim's health); null when the demo has no damage data. Grenades, melee, falls and the bomb are
   *                 not in the data. Without round logic: every live hit
   *   adr           damage / roundsPlayed (null without either, or with 0 rounds)
   *   teamDamage    his hits' damage on teammates (friendly fire on), not in damage
   *  sideAt(client, t): the side the client is on (1 axis, 2 allies, else none) */
  /** Is a player's CODTV record complete? Every hit of his the demo shows has to be in it: a bullet kill of his without his
   *  CODTV hit at the kill (the lethal hit always does damage), or the server's own hit event of his (fx3d.impacts, surfType
   *  flesh: sent to every client but the victim) on a living player with no CODTV record of his at that moment (damage 0
   *  included: a hit on a dying player) - a hit the record missed. -> Map client -> {kills, killsWithout, hitsWithout} */
  const KILL_WINDOW = [150, 60], MARK_WINDOW = 60;
  function coverage(d) {
    const hits = d.codtvDamage || [], zero = d.codtvZero || [], out = new Map();
    const PF = C4.collect.PF;
    const get = cl => { let c = out.get(cl); if (!c) out.set(cl, c = { kills: 0, killsWithout: 0, hitsWithout: 0 }); return c; };
    const marks = new Map();
    for (const h of hits.concat(zero)) { let a = marks.get(h.shooter); if (!a) marks.set(h.shooter, a = []); a.push(h.t); }
    for (const a of marks.values()) a.sort((x, y) => x - y);
    const marked = (cl, t, w) => { const a = marks.get(cl); if (!a) return false; let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] < t - w) lo = m + 1; else hi = m; } return lo < a.length && a[lo] <= t + w; };
    const bullet = k => k.attacker < 64 && k.victim < 64 && k.attacker !== k.victim && !k.knife && !k.nade && !k.bomb && !k.car && !k.falling && !k.suicide && !k.world && !k.teamkill;
    for (const k of d.kills) {
      if (!bullet(k)) continue;
      const c = get(k.attacker);
      c.kills++;
      if (!hits.some(h => h.shooter === k.attacker && h.victim === k.victim && h.t >= k.t - KILL_WINDOW[0] && h.t <= k.t + KILL_WINDOW[1])) c.killsWithout++;
    }
    // a living player at the impact (positions: the nearest within 80 units, not dead at that moment)
    const alive = (x, y, z, t, not) => {
      for (const [k, P] of Object.entries(d.positions || {})) {
        const cl = Number(k);
        if (cl === not || !P.t.length) continue;
        let lo = 0, hi = P.t.length;
        while (lo < hi) { const m = (lo + hi) >> 1; if (P.t[m] < t) lo = m + 1; else hi = m; }
        const i = Math.min(lo, P.t.length - 1);
        if (Math.abs(P.t[i] - t) > 120 || (P.flags[i] & PF.DEAD)) continue;
        const dz = z < P.z[i] ? P.z[i] - z : z > P.z[i] + 70 ? z - P.z[i] - 70 : 0;
        if (Math.hypot(P.x[i] - x, P.y[i] - y, dz) <= 80) return true;
      }
      return false;
    };
    for (const r of (d.fx3d && d.fx3d.impacts) || []) {
      if (r[5] !== 7 || r[8] >= 64 || marked(r[8], r[0], MARK_WINDOW)) continue;
      if (alive(r[1], r[2], r[3], r[0], r[8])) get(r[8]).hitsWithout++;
    }
    return out;
  }
  /** The scale of the record's damage: the recording player's own health is exact (player state) - the health he lost at a
   *  CODTV hit on him (one hit in its moment, not his last: the lethal one is cut by the health left) against the hit's
   *  damage; the median of those ratios. One server records the damage done (1.00), another the weapon's damage before the
   *  mod's bullet scaling (Promod: int(x 1.4) - 1.38 .. 1.40). Fewer than 3 such hits: not verifiable - the factor stays 1 and
   *  the values are marked; a hint from the recording player's own kills (the recorded damage on his victims in the life he
   *  killed them: about 100 when the record is the damage done, about 71 = 100 / 1.4 when it is before the scaling - others
   *  may have hurt the victim first, so only a hint). -> {factor (1 when not measurable or within 5 %), measured, samples,
   *  verified, killMedian, kills} */
  function scale(d) {
    const pov = d.meta && d.meta.povClient, H = d.povDamage && d.povDamage.timeline && d.povDamage.timeline.health;
    const hits = (d.codtvDamage || []).filter(h => h.victim === pov && !h.team);
    if (pov == null || !H || !H.t || !H.t.length || !hits.length) return Object.assign({ factor: 1, measured: null, samples: 0, verified: false }, killHint(d, pov));
    const hpAt = t => { let lo = 0, hi = H.t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (H.t[m] <= t) lo = m + 1; else hi = m; } return lo ? H.hp[lo - 1] : null; };
    const ratios = [];
    for (const h of hits) {
      if (hits.some(x => x !== h && Math.abs(x.t - h.t) <= 60)) continue;              // (two hits in one moment: one drop)
      const before = hpAt(h.t - 60), after = hpAt(h.t + 60);
      if (before == null || after == null || after <= 0 || before - after <= 0) continue;
      ratios.push((before - after) / h.damage);
    }
    if (ratios.length < 3) return Object.assign({ factor: 1, measured: null, samples: ratios.length, verified: false }, killHint(d, pov));
    ratios.sort((a, b) => a - b);
    const m = ratios[ratios.length >> 1];
    return { factor: Math.abs(m - 1) <= 0.05 ? 1 : Math.round(m * 100) / 100, measured: Math.round(m * 1000) / 1000, samples: ratios.length, verified: true };
  }
  /** the recorded damage on the recording player's victims in the life he killed them (all their CODTV hits since their death
   *  before, or the round's start) -> {killMedian, kills} (killMedian null with fewer than 3 kills) */
  function killHint(d, pov) {
    if (pov == null) return { killMedian: null, kills: 0 };
    const hits = d.codtvDamage || [], sums = [];
    for (const k of d.kills) {
      if (k.attacker !== pov || k.victim >= 64 || k.victim === pov || k.knife || k.nade || k.teamkill || k.suicide) continue;
      const prev = d.kills.filter(x => x.victim === k.victim && x.t < k.t).reduce((a, x) => Math.max(a, x.t), -1);
      const ri = C4.events.roundAt(d.rounds, k.t), from = Math.max(prev, ri >= 0 ? d.rounds[ri].segStart : -1);
      const sum = hits.filter(h => h.victim === k.victim && h.t > from && h.t <= k.t + 60).reduce((a, h) => a + h.damage, 0);
      if (sum > 0) sums.push(sum);
    }
    sums.sort((a, b) => a - b);
    return { killMedian: sums.length >= 3 ? sums[sums.length >> 1] : null, kills: sums.length };
  }

  function damage(d, sideAt) {
    const hits = d.codtvDamage || [], has = hits.length > 0;
    const matchRounds = d.rounds.filter(live);
    const roundLogic = matchRounds.length > 0;
    const per = new Map(d.players.map(p => [p.client, { rounds: 0, damage: 0, team: 0 }]));
    if (roundLogic && sideAt) {
      const shown = Object.values(d.positions || {}).some(P => P && P.t && P.t.length);
      for (const r of matchRounds) {
        const at = r.start != null ? r.start : r.segStart;
        for (const p of d.players) {
          const s = sideAt(p.client, at);
          if ((s === 1 || s === 2) && (!shown || inRound(d, p.client, r))) per.get(p.client).rounds++;
        }
      }
    }
    // the hits that count: while a match round is live, up to its decision (as the kills: combat, kdRule) - without
    // round logic every hit of the live phase
    const counts = h => {
      if (!roundLogic) return true;
      const ri = C4.events.roundAt(d.rounds, h.t);
      if (ri < 0) return false;
      const r = d.rounds[ri];
      if (!live(r)) return false;
      const from = r.start != null ? r.start : r.segStart, until = r.end != null ? r.end : r.segEnd;
      return h.t >= from && h.t <= until;
    };
    for (const h of hits) {
      const s = per.get(h.shooter);
      if (!s || h.shooter === h.victim || !counts(h)) continue;
      if (h.team) s.team += h.damage; else s.damage += h.damage;
    }
    // the record's coverage and scale (a player it does not cover completely: n/a; damage scaled when not 1: ≈)
    const cov = has ? coverage(d) : new Map(), sc = has ? scale(d) : { factor: 1, measured: null, samples: 0 };
    if (has) d.damageScale = sc;
    for (const p of d.players) {
      const s = per.get(p.client), c = cov.get(p.client);
      const missing = c && (c.killsWithout || c.hitsWithout) ? { kills: c.kills, killsWithout: c.killsWithout, hitsWithout: c.hitsWithout } : null;
      p.roundsPlayed = roundLogic ? s.rounds : null;
      p.damageIncomplete = has ? missing : null;
      p.damageRecorded = has && !missing ? s.damage : null;
      p.damage = has && !missing ? Math.round(s.damage * sc.factor) : null;
      p.damageScaled = has && !missing && sc.factor !== 1;
      p.damageUnverified = has && !missing && !sc.verified;
      p.teamDamage = has && !missing ? Math.round(s.team * sc.factor) : null;
      p.adr = p.damage != null && p.roundsPlayed ? p.damage / p.roundsPlayed : null;
    }
  }

  /** sets r.combat {opening (kill index), trades [kill index], multikills [{client, kills}], clutches
   *  [{client, team, vs, t, won}]} on the match rounds, p.combat {openingKills, openingDeaths, trades,
   *  tradedDeaths, multi {2..5}, clutchesWon, clutchesPlayed, clutches [{round, vs, won}]} on the players
   *  and k.opening / k.tradeOf / k.tradedBy on the kills; the damage (damage(): p.roundsPlayed, p.damage, p.adr,
   *  p.teamDamage). ctx.sideAt: the client's side at a time (build.js teams.rawSideAt) */
  function analyze(d, ctx = {}) {
    damage(d, ctx.sideAt);
    const kdRule = C4.build.kdRule;
    const stats = new Map(d.players.map(p => [p.client, { openingKills: 0, openingDeaths: 0, trades: 0, tradedDeaths: 0,
      multi: { 2: 0, 3: 0, 4: 0, 5: 0 }, clutchesWon: 0, clutchesPlayed: 0, clutches: [] }]));
    const S = cl => stats.get(cl);
    for (let ri = 0; ri < d.rounds.length; ri++) {
      const r = d.rounds[ri];
      if (!live(r)) continue;
      const until = r.end != null ? r.end : r.segEnd;
      const ks = r.kills.map(i => d.kills[i]).filter(k => k.phase === 'live' && k.t <= until);
      const credited = ks.filter(k => kdRule(k).credit);
      const combat = { opening: null, trades: [], multikills: [], clutches: [] };
      // the opening duel
      const first = credited[0];
      if (first) {
        first.opening = true;
        combat.opening = first.index;
        if (S(first.attacker)) S(first.attacker).openingKills++;
        if (S(first.victim)) S(first.victim).openingDeaths++;
      }
      // trades: the killer of a teammate killed within TRADE_MS
      credited.forEach((k, i) => {
        for (let j = i - 1; j >= 0; j--) {
          const p = credited[j];
          if (k.t - p.t > TRADE_MS) break;
          if (p.attacker === k.victim && p.victimTeam === k.attackerTeam && p.victim !== k.attacker) {
            k.tradeOf = p.index;
            p.tradedBy = k.index;
            combat.trades.push(k.index);
            if (S(k.attacker)) S(k.attacker).trades++;
            if (S(p.victim)) S(p.victim).tradedDeaths++;
            break;
          }
        }
      });
      // multikills
      const per = new Map();
      for (const k of credited) per.set(k.attacker, (per.get(k.attacker) || 0) + 1);
      for (const [cl, n] of per) {
        if (n < 2) continue;
        combat.multikills.push({ client: cl, kills: n });
        if (S(cl)) S(cl).multi[Math.min(5, n)]++;
      }
      combat.multikills.sort((a, b) => b.kills - a.kills);
      // clutches: per team the moment it is down to its last player while the enemy still lives
      const keys = ['A', 'B'], alive = {};
      for (const key of keys) alive[key] = new Set(roster(d, r, key));
      if (alive.A.size && alive.B.size) {
        const done = new Set();
        const check = t => {
          for (const key of keys) {
            const other = alive[key === 'A' ? 'B' : 'A'];
            if (done.has(key) || alive[key].size !== 1 || !other.size) continue;
            done.add(key);
            const cl = [...alive[key]][0];
            const c = { client: cl, team: key, vs: other.size, t, won: r.winnerTeam === key };
            combat.clutches.push(c);
            const s = S(cl);
            if (s) { s.clutchesPlayed++; if (c.won) s.clutchesWon++; s.clutches.push({ round: ri, vs: c.vs, won: c.won }); }
          }
        };
        check(r.start != null ? r.start : r.segStart);
        for (const k of ks) {
          for (const key of keys) alive[key].delete(k.victim);
          check(k.t);
        }
      }
      r.combat = combat;
    }
    for (const p of d.players) p.combat = stats.get(p.client);
  }

  C4.combat = { analyze, damage, coverage, scale, killHint, TRADE_MS };
});
