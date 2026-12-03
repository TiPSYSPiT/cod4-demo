// Demo parsing audit: runs the viewer's own parser + analysis (load_c4.mjs) over every demo in demos/ and
// checks the result for consistency. Read-only; prints a report and writes tools/audit/out/demos.json.
//   node tools/audit/demo_audit.mjs [demo ...]
import fs from 'node:fs';
import path from 'node:path';
import { loadC4, ROOT } from './load_c4.mjs';

const { C4 } = loadC4();
const PF = { TRANSMITTED: 1, CROUCH: 2, PRONE: 4, FIRING: 8, DEAD: 16, FROM_PS: 32, LINKED: 64 };
const dir = path.join(ROOT, 'demos');
const files = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(dir).filter(f => /\.dm_\d+$/i.test(f));
const report = [];

for (const f of files) {
  const r = { demo: f, issues: [] };
  const bytes = fs.readFileSync(path.join(dir, f));
  let d;
  const t0 = Date.now();
  try { d = C4.analyzeDemo(new Uint8Array(bytes), { name: f, size: bytes.length }, () => {}); } catch (err) {
    r.issues.push({ sev: 'critical', what: 'parse failed: ' + err.message }); report.push(r); continue;
  }
  r.ms = Date.now() - t0;
  const m = d.meta, s = m.stats || {};
  Object.assign(r, {
    protocol: m.protocolLabel, map: m.map, gametype: m.gametype, mod: m.ruleset || m.mod || 'stock',
    cleanEnd: m.cleanEnd, truncated: m.truncated, damaged: (m.damaged || []).length, snapshots: s.snapshots, dropped: s.snapshotsDropped,
    warnings: (d.warnings || []).map(w => (typeof w === 'string' ? w : w.text || JSON.stringify(w))), diagIssues: (d.diagnostics && d.diagnostics.issues) || [],
    players: d.players.length, rounds: d.rounds.filter(x => x.kind === 'round').length, kills: d.kills.length
  });
  if (!m.cleanEnd) r.issues.push({ sev: 'minor', what: 'demo does not end cleanly (truncated ' + m.truncated + ')' });
  if (r.damaged) r.issues.push({ sev: 'major', what: r.damaged + ' damaged message(s)' });
  if (s.snapshotsDropped) r.issues.push({ sev: 'minor', what: s.snapshotsDropped + ' snapshots dropped' });
  for (const w of r.warnings) r.issues.push({ sev: 'minor', what: 'warning: ' + w });
  for (const w of r.diagIssues) r.issues.push({ sev: 'major', what: 'diagnostics: ' + JSON.stringify(w).slice(0, 200) });

  // players and teams
  const byClient = new Map(d.players.map(p => [p.client, p]));
  const noTeam = d.players.filter(p => !p.team && (p.kills || p.deaths));
  if (noTeam.length) r.issues.push({ sev: 'major', what: noTeam.length + ' active player(s) without a team: ' + noTeam.map(p => p.cleanName).join(', ') });
  const nameless = d.players.filter(p => !p.cleanName);
  if (nameless.length) r.issues.push({ sev: 'minor', what: nameless.length + ' player(s) without a name' });

  // kills: weapons, means of death, participants, K/D sums
  // (suicides, falls and world kills name no weapon - the game's obituary has none either)
  const noWeapon = k => k.suicide || k.world || k.knife || ['MOD_SUICIDE', 'MOD_FALLING', 'MOD_TRIGGER_HURT', 'MOD_EXPLOSIVE'].includes(k.mod);
  const unknownWeapon = d.kills.filter(k => !noWeapon(k) && (!k.weaponName || /unknown|^\d+$/.test(k.weaponName)));
  const heuristic = d.kills.filter(k => k.weaponHeuristic);
  const badClient = d.kills.filter(k => (k.attacker != null && k.attacker >= 0 && k.attacker < 64 && !byClient.has(k.attacker)) || !byClient.has(k.victim));
  if (unknownWeapon.length) r.issues.push({ sev: 'major', what: unknownWeapon.length + ' kill(s) with an unknown weapon: ' + [...new Set(unknownWeapon.map(k => k.weapon + '/' + k.weaponName))].slice(0, 5).join(', ') });
  if (heuristic.length) r.issues.push({ sev: 'minor', what: heuristic.length + ' kill weapon(s) guessed (weaponHeuristic)' });
  if (badClient.length) r.issues.push({ sev: 'major', what: badClient.length + ' kill(s) with an attacker / victim that is not a player' });
  const mods = {};
  for (const k of d.kills) mods[k.mod || k.meansOfDeath || '?'] = (mods[k.mod || k.meansOfDeath || '?'] || 0) + 1;
  r.meansOfDeath = mods;
  const killsBy = {}, deathsOf = {};
  for (const k of d.kills) {
    if (k.attacker != null && k.attacker !== k.victim && k.attacker >= 0 && k.attacker < 64) killsBy[k.attacker] = (killsBy[k.attacker] || 0) + 1;
    deathsOf[k.victim] = (deathsOf[k.victim] || 0) + 1;
  }
  const kd = [];
  for (const p of d.players) {
    if (p.scoreboardDeaths != null && p.scoreboardDeaths !== (deathsOf[p.client] || 0)) kd.push(p.cleanName + ' deaths scoreboard ' + p.scoreboardDeaths + ' / obituaries ' + (deathsOf[p.client] || 0));
  }
  if (kd.length) r.issues.push({ sev: 'minor', what: 'death counts differ from the scoreboard: ' + kd.slice(0, 4).join('; ') + (kd.length > 4 ? ' ...' : '') });

  // rounds, scores, halves
  const rounds = d.rounds.filter(x => x.kind === 'round');
  const noWinner = rounds.filter(x => !x.winnerTeam && x.end != null);
  if (noWinner.length) r.issues.push({ sev: 'major', what: noWinner.length + ' finished round(s) without a winner' });
  const wins = {};
  for (const x of rounds) if (x.winnerTeam) wins[x.winnerTeam] = (wins[x.winnerTeam] || 0) + 1;
  const ss = d.diagnostics && d.diagnostics.serverScore;
  if (ss) {
    for (const k of Object.keys(ss)) {
      const mine = (wins[k] || 0) + ((d.initialScore || {})[k] || 0);
      if (mine !== ss[k]) r.issues.push({ sev: 'major', what: 'team ' + k + ': ' + mine + ' round wins counted, server score ' + ss[k] });
    }
  }
  r.score = Object.fromEntries((d.teams || []).map(t => [t.key, t.wins]));
  r.serverScore = ss || null;
  for (let i = 1; i < rounds.length; i++) if (rounds[i].start != null && rounds[i - 1].end != null && rounds[i].start < rounds[i - 1].end) r.issues.push({ sev: 'major', what: 'round ' + (i + 1) + ' starts before round ' + i + ' ends' });
  r.unknownReasons = rounds.filter(x => x.end != null && !x.reason).length;
  if (r.unknownReasons) r.issues.push({ sev: 'minor', what: r.unknownReasons + ' round(s) without an end reason' });

  // bomb (S&D)
  const ev = {};
  for (const e of d.events) ev[e.type] = (ev[e.type] || 0) + 1;
  r.eventTypes = ev;
  if (r.gametype === 'sd') {
    const plants = d.events.filter(e => /plant/i.test(e.type));
    const anon = plants.filter(e => !e.clients || !e.clients.length);
    if (anon.length) r.issues.push({ sev: 'minor', what: anon.length + ' plant event(s) without a planter' });
    const planted = (d.bombTrack || []).filter(b => b.state === 'planted');
    const lastKnown = planted.filter(b => b.source && b.source !== 'model');
    if (lastKnown.length) r.issues.push({ sev: 'minor', what: lastKnown.length + ' planted bomb position(s) not from the bomb model (' + [...new Set(lastKnown.map(b => b.source))].join(', ') + ')' });
  }

  // positions: jumps of living players (not at a round start / spawn, not from a gap in the samples)
  const starts = d.rounds.map(x => x.segStart).concat(d.rounds.map(x => x.start)).filter(x => x != null);       // (every kind: knife rounds, warm-up respawn too)
  let jumps = 0, gaps = 0; const jumpEx = [];
  for (const [cl, P] of Object.entries(d.positions)) {
    for (let i = 1; i < P.t.length; i++) {
      const dt = P.t[i] - P.t[i - 1];
      if (dt > 300) { gaps++; continue; }
      if ((P.flags[i] | P.flags[i - 1]) & PF.DEAD) continue;
      const dist = Math.hypot(P.x[i] - P.x[i - 1], P.y[i] - P.y[i - 1], P.z[i] - P.z[i - 1]);
      // (between the rounds the server moves the players to their spawns)
      const inRound = d.rounds.some(x => x.start != null && P.t[i] > x.start && P.t[i] < (x.end != null ? x.end : x.segEnd));
      if (dist > 120 + dt * 0.6 && inRound && !starts.some(s => Math.abs(P.t[i] - s) < 4000)) {
        jumps++; if (jumpEx.length < 3) jumpEx.push('client ' + cl + ' t=' + P.t[i] + ' ' + Math.round(dist) + 'u in ' + dt + 'ms');
      }
    }
  }
  r.positionJumps = jumps; r.positionGaps = gaps;
  // headshot weapons: source of each weapon
  const hs = d.kills.filter(k => k.headshot);
  r.headshots = { total: hs.length, bySource: hs.reduce((a, k) => (a[k.weaponSource || 'none'] = (a[k.weaponSource || 'none'] || 0) + 1, a), {}) };
  if (hs.some(k => !k.weaponName)) r.issues.push({ sev: 'major', what: hs.filter(k => !k.weaponName).length + ' headshot(s) without a weapon' });
  if (jumps) r.issues.push({ sev: jumps > 20 ? 'major' : 'minor', what: jumps + ' position jump(s) of living players outside round starts, e.g. ' + jumpEx.join('; ') });

  // timeline markers
  const markers = { kills: d.kills.length, plants: ev.plant || ev.bomb_planted || 0, halftimes: (d.halftimes || []).length, swaps: (d.swaps || []).length };
  r.markers = markers;
  report.push(r);
  console.log('\n== ' + f + ' (' + r.ms + ' ms)  ' + [r.protocol, r.mod, r.gametype, r.map].join(' | '));
  console.log('   players ' + r.players + ', rounds ' + r.rounds + ', kills ' + r.kills + ', score ' + JSON.stringify(r.score) + (r.serverScore ? ' server ' + JSON.stringify(r.serverScore) : '') + ', snapshots ' + r.snapshots + ', clean end ' + r.cleanEnd);
  console.log('   means of death ' + JSON.stringify(mods));
  console.log('   events ' + JSON.stringify(ev));
  console.log('   headshots ' + JSON.stringify(r.headshots));
  for (const i of r.issues) console.log('   [' + i.sev + '] ' + i.what);
  if (!r.issues.length) console.log('   no issues');
}
const out = path.join(ROOT, 'tools', 'audit', 'out');
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(out, 'demos.json'), JSON.stringify(report, null, 1));
