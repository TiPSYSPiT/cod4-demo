/* Assemble DemoData - the only object the UI renders from.
 *
 *   C4.analyzeDemo(bytes, fileInfo, onProgress) -> DemoData
 *
 * All times in DemoData are milliseconds since the first snapshot.
 * (From the 2D demo viewer this project started from; this project's additions are marked "3D viewer:".) */
C4.define('build', function (C4) {
  'use strict';
  const { stripColors, parseInfostring, fmtTime } = C4.text;
  const K = C4.constants;
  const W = C4.weapons;
  const N = C4.names;

  const CS_RANGES = [[20, 147, 'dvar name'], [148, 275, 'dvar value'], [277, 308, 'use trigger'],
    [309, 820, 'localized string'], [830, 1341, 'model'], [1342, 1597, 'sound'], [1598, 1697, 'effect'],
    [1698, 1953, 'effect tag'], [1954, 1969, 'shellshock'], [1970, 2001, 'script menu'],
    [2002, 2257, 'material'], [2259, 2266, 'status icon'], [2267, 2281, 'head icon'], [2282, 2313, 'tag']];
  const CS_SINGLE = { 0: 'serverinfo', 1: 'systeminfo', 2: 'game version', 3: 'message', 4: 'scores 1',
    5: 'scores 2', 9: 'fog', 10: 'motd', 11: 'game end time', 12: 'map centre', 13: 'vote time',
    14: 'vote string', 15: 'vote yes', 16: 'vote no', 821: 'ambient', 822: 'north yaw', 823: 'minimap',
    824: 'vision set', 825: 'night vision set', 2258: 'weapon list', 2314: 'items' };
  function csCategory(i) {
    if (CS_SINGLE[i]) return CS_SINGLE[i];
    for (const [a, b, n] of CS_RANGES) if (i >= a && i <= b) return n;
    return i >= 2442 ? 'extended' : 'other';
  }

  const pad2 = n => String(n).padStart(2, '0');
  /** "Sun Aug 30 18:22:12 2026" (ctime, server local time) -> "20260830182212"; null if not in that form.
   * Parsed by hand: Date() would apply the browser's time zone. */
  function ctimeStamp(text) {
    const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
    const m = /^\s*\w{3}\s+(\w{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2}):(\d{2})\s+(\d{4})\s*$/.exec(String(text));
    const mon = m ? MONTHS.indexOf(m[1].toLowerCase()) : -1;
    return mon < 0 ? null : m[6] + pad2(mon + 1) + pad2(m[2]) + pad2(m[3]) + m[4] + m[5];
  }
  /** Date -> "YYYYMMDDHHMMSS" in local time */
  function localStamp(dt) {
    return dt.getFullYear() + pad2(dt.getMonth() + 1) + pad2(dt.getDate()) + pad2(dt.getHours()) + pad2(dt.getMinutes()) + pad2(dt.getSeconds());
  }

  /** the kind of file (parser/demo.js summary.recording) - a demo with a protocol record does not say whether a server or a
   *  client wrote it; the 64-bit CoD4X client's recordings have none (docs/x64-demo-analysis.md) */
  const RECORDING_LABELS = { 'protocol-record': 'CoD4X demo (protocol record)', 'client-legacy-start': '64-bit CoD4X client recording', stock: 'Stock CoD4 demo' };
  function protocolLabel(p) {
    if (p === 1) return 'Stock CoD4';
    if (p <= 17) return 'CoD4X ' + p + ' (legacy position encoding)';
    return 'CoD4X ' + p;
  }

  function analyzeDemo(bytes, fileInfo, onProgress) {
    const { collector: col, visitor } = C4.collect.createCollector();
    let summary = null, fatal = null;
    // the map of the first map load, passed once with the progress as soon as it is read (the worker tells the page, which
    // asks for the 3D map's files while the analysis is still running: js/app/main.js)
    let told = false;
    const progress = onProgress && (frac => {
      let map;
      if (!told && col.gamestates.length) {
        told = true;
        map = parseInfostring(col.gamestates[0].configstrings.get(K.CS.SERVERINFO) || '').mapname || undefined;
      }
      onProgress(frac, map);
    });
    try {
      summary = C4.demo.parseDemo(bytes, visitor, progress);
    } catch (err) {
      if (err instanceof C4.demo.DemoError) throw err;
      fatal = err;                                  // keep what was read so far
    }
    if (col.firstTime === null) {
      if (fatal) throw fatal;
      // (the parser's first finding says why - e.g. a gamestate it does not know)
      const why = col.issues.find(i => /gamestate/i.test(i.text)) || col.issues[0];
      throw new C4.demo.DemoError('The demo contains no readable snapshot.' + (why ? ' ' + why.text : ''));
    }
    return build(col, summary, fatal, fileInfo || {});
  }

  function build(col, summary, fatal, fileInfo) {
    const t0 = col.firstTime;
    const endTime = col.lastTime - t0;
    const rel = t => (t == null ? null : Math.max(0, Math.min(t - t0, endTime)));
    const warnings = [];
    if (fatal) warnings.push('Reading stopped because of an internal error: ' + (fatal.message || fatal) + '. Results are partial.');
    const damaged = summary && summary.damaged ? summary.damaged : [];
    if (damaged.length) {
      const bytes = damaged.reduce((a, d) => a + d.bytesSkipped, 0);
      warnings.push('The demo is damaged: ' + damaged.length + ' damaged part(s) (' + bytes.toLocaleString('en') + ' bytes, first at byte ' +
        damaged[0].offset.toLocaleString('en') + ') were skipped and reading went on behind them. What was in these bytes is missing.');
    }
    if (summary && summary.truncated) warnings.push('The demo is truncated (the last record is cut off). Everything up to that point is shown.');
    if (summary && !summary.cleanEnd && !summary.truncated) warnings.push('The demo has no end marker.');
    const proto = summary ? summary.protocol : col.protocol;
    if (![1, 17, 19, 21].includes(proto)) warnings.push('Protocol ' + proto + ' has not been tested (tested: stock CoD4, CoD4X 17, 19, 21). The field tables may differ - check the results.');
    if (summary && summary.stats.snapshotsDropped) {
      const st = summary.stats, afterDamage = st.snapshotsDroppedAfterDamage || 0, other = st.snapshotsDropped - afterDamage;
      // after a damaged part the snapshots refer (delta) to snapshots in the skipped bytes: they cannot be
      // decoded any more (positions, kills, grenades); server commands (chat, scores, round results) still are
      if (afterDamage) warnings.push(afterDamage + ' snapshot(s) after the damaged part could not be decoded: they build on snapshots in the skipped bytes. ' +
        'Positions, kills and grenades from there on are missing; chat, scores and round results are read again.');
      if (other) warnings.push(other + ' snapshot(s) could not be decoded (delta reference missing in the file) and were skipped.');
    }

    // Map loads: every gamestate starts a section with its own configstrings. A demo can contain a
    // map change (the next map is loaded at the end of the recording) - its configstrings, e.g. the
    // weapon list, must not be used for the match: weapon indices are assigned per map load in the
    // order the weapons are registered, so the same index is another weapon on the next map.
    // Demo-wide values come from the section covering most of the recording ("main" map); weapon
    // names are resolved with the list valid at the time of the event.
    const gsList = col.gamestates && col.gamestates.length ? col.gamestates : [{ t: null, configstrings: col.csInitial || col.cs }];
    const sections = gsList.map((g, i) => ({
      start: g.t == null ? 0 : rel(g.t), configstrings: g.configstrings,
      end: i + 1 < gsList.length ? (gsList[i + 1].t == null ? 0 : rel(gsList[i + 1].t)) : endTime
    }));
    let mainIdx = 0;
    sections.forEach((s, i) => { if (s.end - s.start > sections[mainIdx].end - sections[mainIdx].start) mainIdx = i; });
    const main = sections[mainIdx];
    const sectionAt = t => { let i = 0; while (i + 1 < sections.length && t >= sections[i + 1].start) i++; return i; };
    // configstrings of the main map: its gamestate + the updates while it is loaded
    const csInit = main.configstrings;
    const cs = new Map(csInit);
    for (const ch of col.csChanges) { const t = rel(ch.t || col.firstTime); if (t >= main.start && t < main.end) cs.set(ch.index, ch.value); }
    const serverinfo = parseInfostring(cs.get(K.CS.SERVERINFO) || '');
    const systeminfo = parseInfostring(cs.get(K.CS.SYSTEMINFO) || '');
    const splitList = s => String(s || '').split(/\s+/).filter(Boolean);
    const weapons = splitList(cs.get(K.CS.WEAPONFILES));
    // weapon list over time: each gamestate, then the updates of config string 2258
    const weaponLists = sections.map(s => ({ t: s.start, list: splitList(s.configstrings.get(K.CS.WEAPONFILES)) }));
    for (const ch of col.csChanges) if (ch.index === K.CS.WEAPONFILES) weaponLists.push({ t: rel(ch.t || col.firstTime), list: splitList(ch.value) });
    weaponLists.sort((a, b) => a.t - b.t);
    /** weapon index -> internal name, with the weapon list valid at time t (ms since the first snapshot) */
    const weaponName = (i, t) => {
      if (i === 0) return 'none';
      let list = weaponLists.length ? weaponLists[0].list : weapons;
      for (const w of weaponLists) { if (w.t <= t) list = w.list; else break; }
      return i > 0 && i <= list.length ? list[i - 1] : null;
    };
    // the main map as a time window: before / after it the recording shows another map
    const mapName = cfg => (parseInfostring(cfg.get(K.CS.SERVERINFO) || '').mapname || '');
    const mapWindow = { start: main.start, end: main.end < endTime ? main.end : endTime + 1 };
    // 3D viewer: one entry per change of the map - a reconnect sends the same gamestate several
    // times (Match_mp_cluster_jOZum75b: 4 gamestates of mp_backlot_fix at 13:23, reported 4 times)
    const mapChanges = [];
    for (let i = 1; i < sections.length; i++) {
      const name = mapName(sections[i].configstrings);
      if (name !== mapName(sections[i - 1].configstrings)) mapChanges.push({ t: sections[i].start, map: name });
    }

    // dvars announced by the server (names 20..147, values +128)
    const dvars = {};
    for (let i = 0; i < 128; i++) {
      const name = cs.get(K.CS.CODINFO + i);
      if (name) dvars[name] = cs.get(K.CS.CODINFO_VALUE + i) || '';
    }
    let attackSide = 'allies', attackSideHeuristic = true;
    if (/attack/i.test(dvars.g_TeamName_Allies || '')) { attackSide = 'allies'; attackSideHeuristic = false; }
    else if (/attack/i.test(dvars.g_TeamName_Axis || '')) { attackSide = 'axis'; attackSideHeuristic = false; }

    // times
    const commands = col.commands.map(c => ({ t: rel(c.t || col.firstTime), seq: c.seq, text: c.text, d: c.d }));
    const csOldByCmd = new Map();
    {
      // old values of config string commands, in order
      const cur = new Map(csInit);
      for (const c of commands) {
        if (c.d.verb === 'd' && c.d.index != null) { csOldByCmd.set(c, cur.has(c.d.index) ? cur.get(c.d.index) : null); cur.set(c.d.index, c.d.value); }
      }
    }
    const csChanges = col.csChanges.map(ch => ({ t: rel(ch.t || col.firstTime), index: ch.index, old: ch.old, value: ch.value }));

    // ruleset / promod headers: the most frequent non-empty value over the demo
    const mostFrequent = idx => {
      const count = new Map();
      const add = v => { const s = stripColors(v || '').trim(); if (s) count.set(s, (count.get(s) || 0) + 1); };
      add(csInit.get(idx));
      for (const ch of csChanges) if (ch.index === idx) add(ch.value);
      let best = null, n = 0;
      for (const [s, k] of count) if (k > n) { best = s; n = k; }
      return best;
    };
    // Ruleset: the Promod HUD header ("Knockout Knife MR12 OT3", "Match Knife MR12"). Its config
    // string index differs between Promod versions (381, 385, 389 ...) and the gamestate value can be
    // left over from the previous match - so the header with "MR<n>" set most often during the demo
    // wins; config string 381 of the whole demo only as fallback.
    const rulesetHud = (() => {
      const count = new Map();
      for (const ch of csChanges) {
        if (!((ch.index >= 380 && ch.index <= 400) || ch.index === 733)) continue;
        if (ch.t < mapWindow.start || ch.t >= mapWindow.end) continue;      // the main map only
        const s = stripColors(ch.value || '').trim();
        if (/\bMR\d+\b/i.test(s)) count.set(s, (count.get(s) || 0) + 1);
      }
      let best = null, n = 0;
      for (const [s, k] of count) if (k > n) { best = s; n = k; }
      return best || mostFrequent(381);
    })();
    const promodHeader = mostFrequent(380);
    const fsGame = serverinfo.fs_game || systeminfo.fs_game || '';

    // teams
    const teams = C4.teams.analyzeTeams(
      { teamTimeline: col.teamTimeline.map(e => ({ t: rel(e.t), client: e.client, team: e.team })) }, endTime);

    const names = col.names;
    const povClient = col.gamestate ? col.gamestate.clientNum : null;
    const allClients = new Set([...names.keys(), ...teams.teamOf.keys()]);
    const playerName = cl => {
      if (cl === K.ENTITYNUM_WORLD) return 'World';
      if (cl == null) return 'n/a';
      if (cl >= 64) return 'Entity ' + cl;
      const n = names.get(cl);
      return n ? n.name : 'Client ' + cl;
    };

    // kills
    const kills = col.kills.map((k, index) => {
      const t = rel(k.t);
      const isMod = (k.parm & 0x80) !== 0;
      const mod = isMod ? K.MEANS_OF_DEATH[k.parm & 0x7f] || 'MOD_UNKNOWN' : null;
      const weapon = isMod ? null : k.parm;
      const world = k.attacker === K.ENTITYNUM_WORLD || k.attacker === K.ENTITYNUM_NONE;
      const entityAttacker = !world && k.attacker >= 64;
      const suicide = k.attacker === k.victim || mod === 'MOD_SUICIDE';
      // teams at the moment of the kill; a team kill = both on the same side (client states)
      const aTeam = entityAttacker || world ? null : teams.teamAt(k.attacker, t);
      const vTeam = teams.teamAt(k.victim, t);
      const aSide = teams.rawSideAt(k.attacker, t), vSide = teams.rawSideAt(k.victim, t);
      const teamkill = !suicide && !world && !entityAttacker && (aSide === 1 || aSide === 2) && aSide === vSide;
      let wName = weapon != null ? weaponName(weapon, t) : null;
      let weaponHeuristic = false, weaponSource = weapon != null ? 'obituary' : null;
      // The obituary of a headshot names the means of death (MOD_HEAD_SHOT) instead of the weapon.
      // A headshot is no weapon: the kill gets the weapon that killed - exact from the lethal head
      // impact of the killer at the kill (EV_BULLET_HIT, not sent to the victim), else the weapon the
      // killer held (≈), else unknown. The headshot itself is only k.headshot.
      if (mod === 'MOD_HEAD_SHOT') {
        const imp = col.lethalImpacts.find(x => x.shooter === k.attacker && x.head && x.t >= k.t - 100 && x.t <= k.t + 50);
        if (imp) { wName = weaponName(imp.weapon, t); weaponSource = 'impact'; }
        else if (k.attackerWeapon != null) { wName = weaponName(k.attackerWeapon, t); weaponHeuristic = true; weaponSource = 'held'; }
        if (wName === 'none') { wName = null; weaponHeuristic = false; weaponSource = null; }
      }
      let label;
      if (mod === 'MOD_HEAD_SHOT') label = wName ? W.label(wName) : 'Unknown weapon';
      else if (mod) label = W.MOD_LABELS[mod] || mod;
      else label = wName ? W.label(wName) : 'Weapon #' + weapon;
      const dist = k.attackerPos && k.victimPos && !suicide && !world
        ? Math.round(Math.hypot(k.attackerPos[0] - k.victimPos[0], k.attackerPos[1] - k.victimPos[1], k.attackerPos[2] - k.victimPos[2]))
        : null;
      const kill = {
        index, t, attacker: k.attacker, victim: k.victim, weapon, weaponName: wName, weaponLabel: label,
        weaponHeuristic, weaponSource, mod, headshot: mod === 'MOD_HEAD_SHOT', knife: mod === 'MOD_MELEE',
        falling: mod === 'MOD_FALLING', suicide, world, entityAttacker, teamkill,
        attackerTeam: aTeam || null, victimTeam: vTeam || null,
        attackerPos: k.attackerPos, victimPos: k.victimPos, distance: dist, round: -1
      };
      // frag grenade / bomb / car kill - the central rules (weapons.js), used by every tab and the export
      kill.nade = W.isFragGrenadeKill(kill);
      kill.bomb = W.isBombKill(kill);
      kill.car = W.isCarKill(kill);
      return kill;
    });

    // rounds
    // bomb events: detected once (C4.events.bombEvents), checked per round (rounds.js), used everywhere
    const R = C4.rounds.analyzeRounds({ commands, csChanges, teams, kills, attackSide, endTime,
      clients: Array.from(teams.byClient.keys()), ruleset: rulesetHud, mapWindow, mapChanges,
      bombEvents: C4.events.bombEvents(commands), isSD: (serverinfo.g_gametype || '').toLowerCase() === 'sd' });
    // bomb position over time (S&D): the same central detection (events.js bombTrack) on top of the
    // accepted bomb events and round results; only observations of the main map
    const bombSD = (serverinfo.g_gametype || '').toLowerCase() === 'sd';
    const bombObs = col.bombObs.map(o => Object.assign({}, o, { t: rel(o.t) })).filter(o => o.t >= mapWindow.start && o.t < mapWindow.end);
    const bombTrack = C4.events.bombTrack(bombObs, R.rounds, bombSD);
    // the bomb timer: the plant's setGameEndTime (sd.gsc: now + bombtimer; CS 11, the game's end time in
    // server ms, CG_ParseGameEndTime) - exact; else the plant -> explosion time of the demo's exploded
    // rounds, else the gametype's default bombtimer (45 s, stock and Promod)
    {
      const ends = csChanges.filter(ch => ch.index === K.CS.GAMEENDTIME).map(ch => ({ t: ch.t, end: (parseInt(ch.value, 10) || 0) - t0 }));
      const fuses = [];
      for (let i = 0; i + 1 < bombTrack.length; i++) {
        if (bombTrack[i].state === 'planted' && bombTrack[i + 1].state === 'exploded') fuses.push(bombTrack[i + 1].t - bombTrack[i].t);
      }
      fuses.sort((a, b) => a - b);
      const fuse = fuses.length ? fuses[fuses.length >> 1] : 45000;
      let plantAt = null;
      for (const b of bombTrack) {
        if (b.state !== 'planted') { plantAt = null; continue; }
        if (plantAt == null) {
          plantAt = b.t;
          const ck = ends.find(h => h.t >= b.t - 200 && h.t <= b.t + 1500 && h.end - h.t >= 10000);
          b.explodeAt = ck ? ck.end : b.t + fuse;
          b.timerSource = ck ? 'clock' : fuses.length ? 'exploded rounds' : 'default';
        } else {
          // (a later entry of the same plant: a better position) - the same timer
          const first = bombTrack.find(x => x.t === plantAt && x.state === 'planted');
          b.explodeAt = first.explodeAt; b.timerSource = first.timerSource;
        }
      }
    }
    for (const mc of mapChanges) {
      warnings.push('Map change at ' + fmtTime(mc.t) + ': the recording continues on ' + (mc.map || 'another map') +
        '. Everything from then on belongs to that map and is not counted (phase aftermatch).');
    }
    const rounds = R.rounds;
    for (let i = 0; i < rounds.length; i++) for (const ki of rounds[i].kills) kills[ki].round = i;
    // phase of every kill (warmup, knife, live, halftime, timeout, aftermatch): only "live" counts.
    // Other game modes have no round logic: the whole demo is "live" there. A S&D demo without any
    // match round has no live time at all (warm-up only).
    const isSD = (serverinfo.g_gametype || '').toLowerCase() === 'sd';
    if (!isSD && !rounds.some(r => r.kind === 'round')) R.phases = [{ phase: 'live', start: 0, detail: 'no round logic for this game mode' }];
    const noMatch = isSD && R.matchStart == null;
    if (noMatch) warnings.push('No match round in this demo (warm-up only) - the scoreboard counts nothing.');
    const phaseAt = t => C4.rounds.phaseAt(R.phases, t);
    for (const k of kills) k.phase = phaseAt(k.t);
    if (R.initialScore.A + R.initialScore.B > 0) {
      warnings.push('The recording starts in the middle of the match at ' + R.initialScore.A + ':' + R.initialScore.B +
        ' - the first ' + (R.initialScore.A + R.initialScore.B) + ' rounds are not in the demo.');
    }
    // Half numbers of a recording that starts mid-match: halftimes before the recording are not in the
    // demo. Derived from the Promod ruleset ("MR12" = 12 rounds per half, "OT3" = 3 per overtime half)
    // and the score at the start (heuristic). The half the recording starts in is incomplete unless the
    // recording starts exactly at a half boundary.
    const halfInfo = { offset: 0, heuristic: false, firstPartial: false, unknown: false };
    const playedBefore = R.initialScore.A + R.initialScore.B;
    const firstMatchRound = rounds.find(r => r.kind === 'round');
    if (playedBefore > 0 && firstMatchRound) {
      // MR / OT from the one ruleset parser (rounds.js); the overtime length only if the ruleset names it
      const rule = C4.rounds.winRule(rulesetHud);
      const mr = rule ? rule.mr : 0, ot = rule && rule.otFromRuleset ? rule.ot : 0;
      let off = null, boundary = false;
      if (mr && playedBefore < 2 * mr) { off = Math.floor(playedBefore / mr); boundary = playedBefore % mr === 0; }
      else if (mr && ot) { off = 2 + Math.floor((playedBefore - 2 * mr) / ot); boundary = (playedBefore - 2 * mr) % ot === 0; }
      if (off == null) { halfInfo.unknown = true; halfInfo.firstPartial = true; }
      else {
        // a halftime already recorded before the first round is counted by the round analysis
        off -= R.halftimes.filter(h => h < firstMatchRound.segStart + 1).length;
        halfInfo.offset = Math.max(0, off);
        halfInfo.heuristic = true;
        halfInfo.firstPartial = !boundary;
      }
      for (const r of rounds) r.half += halfInfo.offset;
    }

    // players: the game's scoreboard (b) first, as it stood at the official match end.
    // - Scoreboards reset to zero after the last round (map restart after the match) are ignored.
    // - After the official match end only scoreboards before the first kill / bomb event / score
    //   reset count (the server may go on, e.g. a new round or strat mode after the deciding win).
    // - Scoreboards before the match start show the warm-up (Promod resets the scoreboard at the
    //   start); a recording that starts mid-match keeps them.
    // - A player who reconnects starts at 0 again: his sessions are summed (last entry of each).
    const boards = col.scoreboards.map(sb => ({ t: rel(sb.t), entries: sb.entries }));
    const isZero = sb => sb.entries.length > 0 && sb.entries.every(e => !e.score && !e.kills && !e.deaths && !e.assists);
    let validUntil = Infinity;
    for (let i = 1; i < boards.length; i++) {
      if (isZero(boards[i]) && !isZero(boards[i - 1]) && R.lastRoundEnd != null && boards[i].t > R.lastRoundEnd) { validUntil = boards[i].t; break; }
    }
    if (R.matchEnd != null) {
      let firstChange = kills.reduce((m, k) => (k.t > R.matchEnd && k.t < m ? k.t : m), Infinity);
      if (R.matchEndSource === 'score reset') firstChange = Math.min(firstChange, R.matchEnd);
      validUntil = Math.min(validUntil, firstChange);
      for (const b of R.bomb) if (b.t > R.matchEnd && (b.action === 'planted' || b.action === 'defused')) { validUntil = Math.min(validUntil, b.t); break; }
    }
    // (S&D demo without a match round: no scoreboard of the game counts - it only shows the warm-up)
    const validFrom = noMatch ? Infinity : R.initialScore.A + R.initialScore.B > 0 || R.matchStart == null ? -Infinity : R.matchStart;
    // Sessions: a reconnect (client slot freed and taken again) starts a new session in which the
    // game's scoreboard counts from 0. The sessions come from the slot events, not from the
    // scoreboards - those are only sent now and then (a session can have none at all), and the
    // counters alone are no signal (Promod shows other values during a timeout, then restores them).
    const slotEv = col.slotEvents.map(s => ({ t: rel(s.t), client: s.client, kind: s.kind }));
    const splits = new Map();           // client -> times it came back (start of sessions 1, 2, ...)
    const gaps = new Map();             // client -> [[slot freed, taken again (or Infinity))]
    for (const s of slotEv) {
      if (s.kind !== 'disconnected') continue;
      const back = slotEv.find(c => c.kind === 'connected' && c.client === s.client && c.t > s.t);
      if (!gaps.has(s.client)) gaps.set(s.client, []);
      gaps.get(s.client).push([s.t, back ? back.t : Infinity]);
      if (!back) continue;
      if (!splits.has(s.client)) splits.set(s.client, []);
      if (!splits.get(s.client).includes(back.t)) splits.get(s.client).push(back.t);
    }
    const sessionOf = (cl, t) => { const s = splits.get(cl) || []; let i = 0; while (i < s.length && t >= s[i]) i++; return i; };
    // reconnects during the counted match time (not the warm-up or the aftermatch)
    const matchReconnects = cl => (splits.get(cl) || []).filter(t => t > validFrom && t < validUntil);
    // last scoreboard entry per client and session. An entry sent while the slot is free already
    // shows the reset values (seen: 0/0 between leaving and coming back) - it is ignored.
    const inGap = (cl, t) => (gaps.get(cl) || []).some(([a, b]) => t >= a && t < b);
    const sessionBoards = new Map();    // client -> Map(session -> entry)
    for (const sb of boards) {
      if (sb.t >= validUntil) break;
      if (sb.t < validFrom) continue;
      for (const e of sb.entries) {
        if (e.client == null || inGap(e.client, sb.t)) continue;
        if (!sessionBoards.has(e.client)) sessionBoards.set(e.client, new Map());
        sessionBoards.get(e.client).set(sessionOf(e.client, sb.t), Object.assign({ t: sb.t }, e));
      }
    }
    const lastEntry = new Map();        // the game's values at the match end, summed over the sessions
    for (const [cl, m] of sessionBoards) {
      const list = [...m.entries()].sort((a, b) => a[0] - b[0]).map(x => x[1]);
      const sum = k => list.some(x => x[k] == null) ? null : list.reduce((a, x) => a + x[k], 0);
      const cur = list[list.length - 1];
      lastEntry.set(cl, Object.assign({}, cur, { score: sum('score'), kills: sum('kills'), deaths: sum('deaths'), assists: sum('assists'),
        sessions: matchReconnects(cl).length + 1, t: cur.t }));
    }
    /** a kill at time t is not in the game's scoreboard of client cl: after the last scoreboard entry
     * of its session, or in a session without any scoreboard */
    const afterScoreboard = (cl, t) => {
      const m = sessionBoards.get(cl);
      if (!m) return false;
      const e = m.get(sessionOf(cl, t));
      return !e || t > e.t;
    };
    // sessions with match events but without a scoreboard: score / assists of the player are incomplete
    const sessionsWithoutBoard = new Map();
    const own = new Map(), after = new Map();
    const bump = (map, cl, key) => { if (cl == null || cl >= 64) return; const o = map.get(cl) || { kills: 0, deaths: 0, headshots: 0, teamkills: 0, teamKilled: 0, nadeKills: 0, nadeDeaths: 0 }; o[key]++; map.set(cl, o); };
    // team kills of the running match only: phase "live" and within the round's live time (live start
    // = CS 11 to the round win). Warm-up, knife round, halftime, timeouts and the aftermatch are
    // other phases; the excluded ones are counted per phase in diagnostics.
    const teamkillsExcluded = { warmup: 0, knife: 0, halftime: 0, timeout: 0, aftermatch: 0, outsideLivePhase: 0 };
    for (const k of kills) {
      if (!k.teamkill) continue;
      const r = k.round >= 0 ? rounds[k.round] : null;
      if (k.phase !== 'live') teamkillsExcluded[k.phase]++;
      else if (r && (k.t < r.start || (r.end != null && k.t > r.end))) teamkillsExcluded.outsideLivePhase++;
      else {
        // the same team kill from both sides: TK for the killer, "team killed" (TKd) for the victim
        bump(own, k.attacker, 'teamkills');
        bump(own, k.victim, 'teamKilled');
      }
    }
    for (const k of kills) {
      // only the running match (phase "live"): no warm-up, knife round, halftime, timeout, aftermatch
      if (k.phase !== 'live') continue;
      // counting rules measured against the Promod scoreboard (kdRule): team kills and suicides
      // give the shooter no kill; deaths by the world (falling) are not counted as deaths
      const { credit, death } = kdRule(k);
      if (death) bump(own, k.victim, 'deaths');
      if (credit) bump(own, k.attacker, 'kills');
      if (credit && k.headshot) bump(own, k.attacker, 'headshots');
      // frag grenade kills / deaths, same kill events and rules as K/D: an own grenade or a team
      // mate's grenade gives the victim a nade death but nobody a nade kill
      if (credit && k.nade) bump(own, k.attacker, 'nadeKills');
      if (death && k.nade) bump(own, k.victim, 'nadeDeaths');
      // kills after a player's last scoreboard entry: the last scoreboard can be older than the last round
      if (death && afterScoreboard(k.victim, k.t)) bump(after, k.victim, 'deaths');
      if (credit && afterScoreboard(k.attacker, k.t)) bump(after, k.attacker, 'kills');
      for (const cl of [death ? k.victim : null, credit ? k.attacker : null]) {
        if (cl == null || !sessionBoards.has(cl) || sessionBoards.get(cl).has(sessionOf(cl, k.t))) continue;
        if (!sessionsWithoutBoard.has(cl)) sessionsWithoutBoard.set(cl, new Set());
        sessionsWithoutBoard.get(cl).add(sessionOf(cl, k.t));
      }
    }
    const resolver = C4.events.nameResolver(col.nameHistory, names);
    const status = R.status;
    // the weapon pickups, the dry fire of an empty weapon, the throw without grenades (player events)
    const PARM_WEAPON = new Set([9, 10, 32, 33]);         // (the events that name their weapon in the parameter)
    const weapItems = col.weapEvents.filter(r => r[2] === 9 || r[2] === 10 || r[2] === 11 || r[2] === 13).map(r => {
      const t = rel(r[0]), w = weaponName(PARM_WEAPON.has(r[2]) ? r[3] : r[4], t);
      return { t, client: r[1], event: r[2], weapon: w, label: w ? W.label(w) : null };
    }).filter(e => e.t >= mapWindow.start && e.t < mapWindow.end);
    // (team: shooter and victim on the same side at the hit - the team kill's rule; friendly fire on: the hit is in the demo)
    // (the CODTV hits not sure by their shot's start - collect.js codtvUnsure: kept where the victim's own player state shows
    // the damage in that snapshot: his health drops there, or his damage counter moves there or in the next one (it can follow
    // a snapshot later) - psHud rows: t, client, health, max, ident, damageEvent ...)
    const psDamaged = (() => {
      const a = col.psHud || [], N = 17, n = Math.floor(a.length / N), set = new Set();
      for (let i = 1; i < n; i++) {
        const r = i * N, q = r - N;
        if (a[r + 1] !== a[q + 1]) continue;
        if (a[r + 2] < a[q + 2] || a[r + 5] !== a[q + 5]) set.add(a[r] + ':' + a[r + 1]);
        if (a[r + 5] !== a[q + 5]) set.add(a[q] + ':' + a[q + 1]);
      }
      return set;
    })();
    const confirmed = (col.codtvUnsure || []).filter(h => psDamaged.has(h.t + ':' + h.victim));
    const codtvHits = (confirmed.length ? (col.codtvHits || []).concat(confirmed).sort((a, b) => a.t - b.t) : (col.codtvHits || [])).map(h => {
      const t = rel(h.t), aSide = teams.rawSideAt(h.shooter, t);
      return Object.assign({}, h, { t, weapon: weaponName(h.weapon, t), team: (aSide === 1 || aSide === 2) && aSide === teams.rawSideAt(h.victim, t) });
    }).filter(h => h.t >= mapWindow.start && h.t < mapWindow.end);
    const events = C4.events.buildEvents({ weapItems, commands, rounds, kills, slotEvents: col.slotEvents.map(s => ({ t: rel(s.t) - (s.t === col.firstTime ? 1 : 0), client: s.client, kind: s.kind })), resolver, povClient, playerName, endTime, status, halftimes: R.halftimes, halftimeFromSound: R.halftimeFromSound, phaseAt, bomb: R.bomb, codtvHits });
    const leftAt = new Map(), joinedAt = new Map();
    for (const e of events) {
      if (e.type === 'left' && e.clients.length) leftAt.set(e.clients[0], e.t);
      if (e.type === 'joined' && e.clients.length && !joinedAt.has(e.clients[0])) joinedAt.set(e.clients[0], e.t);
      if (e.type === 'disconnected' && e.clients.length && e.t < endTime - 5000 && !leftAt.has(e.clients[0])) leftAt.set(e.clients[0], e.t);
    }
    // a player who came back after leaving did not leave early
    for (const s of col.slotEvents) if (s.kind === 'connected' && leftAt.has(s.client) && rel(s.t) > leftAt.get(s.client)) leftAt.delete(s.client);
    // bomb plants / defuses per player: the bomb events of the central detection (already one per
    // executed server command and at most one plant / defuse per S&D round), counted in the live
    // match only; unresolved names are listed in diagnostics
    const plants = new Map(), defuses = new Map(), bombUnresolved = [];
    for (const e of events) {
      if (e.type !== 'bomb_planted' && e.type !== 'bomb_defused') continue;
      const ri = C4.events.roundAt(rounds, e.t);
      if (ri < 0 || e.phase !== 'live') continue;
      const cl = e.clients.length ? e.clients[0] : null;
      if (cl == null) { bombUnresolved.push({ t: e.t, text: e.text }); continue; }
      const m = e.type === 'bomb_planted' ? plants : defuses;
      m.set(cl, (m.get(cl) || 0) + 1);
    }

    const byTeam = { A: [], B: [] };
    const players = [];
    for (const cl of Array.from(allClients).filter(c => c < 64).sort((a, b) => a - b)) {
      const n = names.get(cl) || { name: 'Client ' + cl, clantag: '' };
      const team = teams.teamOf.get(cl) || 'spectator';
      const e = lastEntry.get(cl);
      const o = own.get(cl) || { kills: 0, deaths: 0 };
      const a = after.get(cl) || { kills: 0, deaths: 0 };
      const p = {
        client: cl, name: n.name, cleanName: stripColors(n.name).trim(), cod4xTag: n.clantag || '',
        team, isPov: cl === povClient,
        score: e ? e.score : null,
        kills: e ? e.kills + a.kills : o.kills, deaths: e ? e.deaths + a.deaths : o.deaths,
        assists: e ? e.assists : null, ping: e ? e.ping : null,
        statsSource: e ? (a.kills || a.deaths ? 'scoreboard+killfeed' : 'scoreboard') : 'killfeed',
        scoreboardTime: e ? e.t : null, killsAfterScoreboard: a.kills, deathsAfterScoreboard: a.deaths,
        scoreboardSessions: e ? e.sessions : 0,     // > 1: reconnected, the sessions are summed
        // a session with match events but no scoreboard: its score / assists are missing (K / D come from the kill feed)
        scoreIncomplete: !!(e && sessionsWithoutBoard.has(cl)),
        ownKills: o.kills, ownDeaths: o.deaths,
        // headshot share of the kills in the kill feed of this demo (the scoreboard has no headshots)
        headshots: o.headshots || 0, headshotPct: o.kills ? (o.headshots || 0) / o.kills * 100 : null,
        plants: plants.get(cl) || 0, defuses: defuses.get(cl) || 0,
        teamkills: o.teamkills || 0, teamKilled: o.teamKilled || 0,
        nadeKills: o.nadeKills || 0, nadeDeaths: o.nadeDeaths || 0,
        joinedAt: joinedAt.has(cl) ? joinedAt.get(cl) : null, leftAt: leftAt.has(cl) ? leftAt.get(cl) : null,
        clan: '', clanHeuristic: false
      };
      p.leftEarly = p.leftAt != null;
      players.push(p);
      if (team === 'A' || team === 'B') byTeam[team].push(p);
    }
    const tagInfo = C4.teams.clanTags(byTeam);
    for (const p of players) {
      const t = tagInfo.tags.get(p.client);
      if (t) { p.clan = t.tag; p.clanHeuristic = t.heuristic; }
      else if (p.team === 'spectator') {
        const m = p.cleanName.match(/^\s*[[({<]([^\])}>]{1,12})[\])}>]/);
        if (m) { p.clan = m[0].trim(); p.clanHeuristic = true; }
      }
    }
    // own count vs. game scoreboard (the brief asks for console.debug of the differences)
    const diagnostics = { scoreboardMismatches: [], scoreboardResetIgnored: validUntil !== Infinity, bombUnresolved, teamkillsExcluded,
      // a second plant / defuse in one S&D round (kept: the first) - with the raw server message
      bombRejected: R.bombRejected,
      // reliable server commands received again with the same sequence number (not executed twice)
      commandsRepeated: summary && summary.stats ? summary.stats.serverCommandsRepeated || 0 : 0,
      scoreboardWindow: { from: Number.isFinite(validFrom) ? validFrom : null, until: Number.isFinite(validUntil) ? validUntil : null },
      // reconnected players: per session its start and the last scoreboard entry (null = none sent)
      scoreboardSessions: [...splits].filter(([cl]) => lastEntry.has(cl) && matchReconnects(cl).length).map(([cl, s]) => ({ client: cl, name: playerName(cl),
        sessions: [null, ...s].map((start, i) => ({ start, board: (sessionBoards.get(cl) && sessionBoards.get(cl).get(i)) || null })) })) };
    for (const p of players) {
      if (p.statsSource !== 'killfeed' && (p.kills !== p.ownKills || p.deaths !== p.ownDeaths)) {
        diagnostics.scoreboardMismatches.push({ client: p.client, name: p.cleanName, shown: [p.kills, p.deaths],
          killfeed: [p.ownKills, p.ownDeaths], addedAfterScoreboard: [p.killsAfterScoreboard, p.deathsAfterScoreboard] });
      }
    }
    const teamList = ['A', 'B'].map(key => ({
      key,
      name: tagInfo.teamNames[key] ? tagInfo.teamNames[key].name : 'Team ' + key,
      nameHeuristic: !!tagInfo.teamNames[key],
      clients: byTeam[key].map(p => p.client),
      wins: R.finalScore[key],
      halves: [],
      startSide: key === 'A' ? 'axis' : 'allies'
    }));
    for (const t of teamList) {
      const halves = [];
      for (const r of rounds) {
        if (r.kind !== 'round') continue;
        halves[r.half - 1] = (halves[r.half - 1] || 0) + (r.winnerTeam === t.key ? 1 : 0);
      }
      t.halves = Array.from(halves, v => v == null ? null : v);   // null = half not in the recording
    }

    // cross-check the final score with the team scores the server sent at the last round win
    if (R.serverScore) {
      diagnostics.serverScore = R.serverScore;
      if (R.serverScore.A !== R.finalScore.A || R.serverScore.B !== R.finalScore.B) {
        warnings.push('Final score from the round analysis (' + R.finalScore.A + ':' + R.finalScore.B +
          ') differs from the team scores sent by the server (' + R.serverScore.A + ':' + R.serverScore.B + ').');
      }
    }

    // chat and console
    const chat = C4.events.buildChat({ commands, resolver, rounds, phaseAt });
    const consoleLines = C4.events.buildConsole({ commands, resolver, rounds, gamestate: col.gamestate,
      issues: col.issues.map(i => ({ t: 0, text: i.text })), csCategory, csOld: csOldByCmd, phaseAt });

    // positions -> typed arrays
    const positions = {};
    const kept = [];                  // [client, its track, the indices kept] (finishPositions)
    for (const [cl, tr] of col.tracks) {
      // only the samples on the main map (after a map change the coordinates belong to another map)
      const keep = [];
      for (let i = 0; i < tr.t.length; i++) { const t = tr.t[i] - t0; if (t >= mapWindow.start && t < mapWindow.end) keep.push(i); }
      if (!keep.length) continue;
      // (plain loops: TypedArray.from with a mapping function goes through the iterator and a call per element -
      // 12 % of the analysis of a 19 MB demo; the same values and the same conversion per element)
      const n = keep.length;
      const pick = (arr, Type) => { const out = new Type(n); for (let k = 0; k < n; k++) out[k] = arr[keep[k]]; return out; };
      const ts = new Int32Array(n);
      for (let k = 0; k < n; k++) ts[k] = tr.t[keep[k]] - t0;
      kept.push([cl, tr, keep]);
      positions[cl] = {
        t: ts,
        x: pick(tr.x, Float32Array), y: pick(tr.y, Float32Array), z: pick(tr.z, Float32Array),
        // (the angles rounded to 0.1 degree, as the collector used to store them: what the analysis modules below
        // work on - their results, and with them the JSON export, do not move by a rounding digit. finishPositions
        // puts the full precision in for the views)
        yaw: roundedTenths(tr.yaw, keep), pitch: roundedTenths(tr.pitch, keep),
        flags: pick(tr.flags, Uint8Array), weapon: pick(tr.weapon, Uint8Array),
        // 3D viewer: animation indices of the "multiplayer" anim tree (bit 0x200 = restart toggle)
        legs: pick(tr.legs, Uint16Array), torso: pick(tr.torso, Uint16Array),
        // ... and the angle controllers' inputs: movement direction (degrees relative to the view),
        // lean (-1 .. 1), prone body / waist pitch (degrees)
        moveDir: pick(tr.moveDir, Int8Array), lean: pick(tr.lean, Float32Array),
        torsoPitch: pick(tr.torsoPitch, Float32Array), waistPitch: pick(tr.waistPitch, Float32Array)
      };
    }

    // grenades
    const grenades = [];
    // a detonation: where, when, and for the 3D effects the event, surface, normal and (smoke) start time
    const detOut = d => ({ t: rel(d.t), x: d.x, y: d.y, z: d.z, event: d.event, surf: d.surf, dir: d.dir,
      start: d.start != null ? rel(d.start) : null });
    // (only while the main map is loaded: after a map change the positions belong to another map)
    const onMainMap = t => t != null && t >= mapWindow.start && t < mapWindow.end;
    /** the snapshots' times on the main map, relative, each once and rising */
    const snapTimesOf = (abs, n, rel, keep) => {
      const out = new Int32Array(n);
      let m = 0;
      for (let i = 0; i < n; i++) { const t = rel(abs[i]); if (keep(t) && (m === 0 || t > out[m - 1])) out[m++] = t; }
      return out.slice(0, m);
    };
    for (const key of col.grenadeOrder) {
      const g = col.grenades.get(key);
      if (!onMainMap(rel(g.first))) continue;
      const wName = weaponName(g.weapon, rel(g.first));
      grenades.push({
        entity: g.entity, weapon: wName, kind: W.grenadeKind(wName) || 'other',
        launch: rel(g.launch), first: rel(g.first), last: rel(g.last),
        segments: g.segments.map(s => [s[0] - t0, s[1], s[2], s[3], s[4], s[5], s[6], s[7]].concat(s.length > 8 ? [s[8], s[9] - t0].concat(s.slice(10)) : [])),
        detonation: g.detonation ? detOut(g.detonation) : null,
        thrower: null
      });
    }
    for (const d of col.detonations) {
      if (!onMainMap(rel(d.t))) continue;
      const wName = weaponName(d.weapon, rel(d.t));
      grenades.push({ entity: null, weapon: wName, kind: W.grenadeKind(wName) || 'other', launch: null,
        first: rel(d.t), last: rel(d.t), segments: [], detonation: detOut(d), thrower: null });
    }
    grenades.sort((a, b) => (a.first - b.first));
    // thrower ≈: the grenade entity names no thrower (otherEntityNum / attackerEntityNum are 0). A grenade
    // seen from its launch (first sighting <= 150 ms after it) starts at the thrower's hand: the nearest
    // living player at the first sighting, if he is close (< 96 units) and clearly the nearest (the next
    // one >= 32 units farther). Otherwise thrower stays null.
    const posAt = (cl, t) => {
      const P = positions[cl]; if (!P) return null;
      let lo = 0, hi = P.t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (P.t[m] <= t) lo = m + 1; else hi = m; }
      const i = lo - 1;
      return i >= 0 && t - P.t[i] <= 100 && !(P.flags[i] & C4.collect.PF.DEAD) ? [P.x[i], P.y[i], P.z[i]] : null;
    };
    for (const g of grenades) {
      if (g.launch == null || !g.segments.length || g.first - g.launch > 150) continue;
      const s = g.segments[0], dt = Math.max(0, (g.first - s[0]) / 1000);
      const gx = s[2] + (s[1] === 5 ? s[5] * dt : 0), gy = s[3] + (s[1] === 5 ? s[6] * dt : 0);
      let best = null, bd = Infinity, second = Infinity;
      for (const cl of Object.keys(positions)) {
        if (+cl >= 64) continue;
        const p = posAt(cl, g.first); if (!p) continue;
        const dd = Math.hypot(p[0] - gx, p[1] - gy);
        if (dd < bd) { second = bd; bd = dd; best = +cl; } else if (dd < second) second = dd;
      }
      if (best != null && bd < 96 && second - bd >= 32) { g.thrower = best; g.throwerHeuristic = true; }
    }

    // POV damage (povDamage.js): health / damage of the player state, bullet hits on the POV, the
    // POV's own bullet impacts and his local sounds ("s <n>" = sound config string 1342 + n, resolved with the
    // config strings valid at that time - a map change loads another sound list)
    const soundChanges = new Map();
    for (const ch of csChanges) {
      if (ch.index < K.CS.SOUNDALIASES || ch.index > K.CS.SOUNDALIASES + 255) continue;
      if (!soundChanges.has(ch.index)) soundChanges.set(ch.index, []);
      soundChanges.get(ch.index).push(ch);
    }
    const csValueAt = (index, t) => {
      const s = sections[sectionAt(t)];
      let v = s.configstrings.has(index) ? s.configstrings.get(index) : null;
      for (const ch of soundChanges.get(index) || []) { if (ch.t > t) break; if (ch.t >= s.start) v = ch.value; }
      return v;
    };
    const sounds = [];
    for (const c of commands) {
      if (c.d.verb !== 's') continue;
      const n = parseInt(c.d.args && c.d.args[0], 10);
      if (!Number.isFinite(n)) continue;
      sounds.push({ t: c.t, name: String(csValueAt(K.CS.SOUNDALIASES + n, c.t) || '').toLowerCase() });
    }
    const povDamage = C4.povDamage.analyze({
      pov: povClient, povName: povClient != null ? playerName(povClient) : null,
      states: col.povStates.map(s => Object.assign({}, s, { t: rel(s.t) })),
      hitsTaken: col.hitsTaken.map(h => ({ t: rel(h.t), victim: h.victim, attacker: h.attacker, weapon: weaponName(h.weapon, rel(h.t)) })),
      povImpacts: col.povImpacts.map(h => ({ t: rel(h.t), weapon: weaponName(h.weapon, rel(h.t)), headshot: h.headshot, lethal: h.lethal, victim: h.victim, dist: h.dist })),
      codtvHits,
      sounds, kills, rounds, phaseAt, roundAt: C4.events.roundAt, sideAt: teams.rawSideAt, weaponName,
      grenades, povTrack: povClient != null ? positions[povClient] : null, playerName
    });

    // own-kill metrics (ownKills.js): shots / sound events per client, relative times, sorted
    const relTimes = map => { const out = new Map(); for (const [cl, a] of map) out.set(cl, a.map(rel).sort((x, y) => x - y)); return out; };
    const psEye = new Map();
    for (const [cl, e] of col.psEye) psEye.set(cl, { t: e.t.map(rel), vh: e.vh });
    // team key while the player was in a team (A / B, normalised over the halftime swap); null otherwise
    const strictTeamAt = (cl, t) => { for (const s of teams.membership.get(cl) || []) if (t >= s.t0 && t <= s.t1) return s.key; return null; };
    const ownKills = C4.ownKills.analyze({ kills, positions, pov: povClient, players, rounds, sideAt: teams.rawSideAt, teamAt: strictTeamAt,
      shots: relTimes(col.shots), impactShots: relTimes(col.impactShots), ammoShots: relTimes(col.ammoShots), sounds: relTimes(col.sounds), psEye });

    // map calibration from config string 823 (compass image rectangle)
    let minimap = null;
    const mm = String(cs.get(K.CS.MINIMAP) || '').replace(/"/g, '').trim().split(/\s+/);
    if (mm.length >= 5 && mm.slice(1, 5).every(v => Number.isFinite(parseFloat(v)))) {
      minimap = { material: mm[0], corners: mm.slice(1, 5).map(parseFloat) };
    }

    // 3D viewer: the fog the server sent (config string 9, written by setExpFog: start, density =
    // ln 2 / halfway distance, colour 0..1, transition ms; R_SetFrameFog: visibility = exp(-density x
    // (distance - start)))
    let fog = null;
    const fv = String(cs.get(9) || '').trim().split(/\s+/).map(parseFloat);
    if (fv.length >= 5 && fv.slice(0, 5).every(Number.isFinite) && fv[1] > 0) fog = { start: fv[0], density: fv[1], color: fv.slice(2, 5) };

    const mapRaw = serverinfo.mapname || '';
    const recordDate = serverinfo.g_mapStartTime
      ? { text: serverinfo.g_mapStartTime, source: 'map start time on the server (g_mapStartTime)', heuristic: true,
          stamp: ctimeStamp(serverinfo.g_mapStartTime) }
      : fileInfo.lastModified
        ? { text: new Date(fileInfo.lastModified).toLocaleString('en-GB'), source: 'file date', heuristic: true, fileDate: true,
            stamp: localStamp(new Date(fileInfo.lastModified)) }
        : null;

    const meta = {
      fileName: fileInfo.name || null, fileSize: fileInfo.size || null,
      protocol: summary ? summary.protocol : col.protocol,
      protocolLabel: protocolLabel(summary ? summary.protocol : col.protocol),
      cleanEnd: summary ? summary.cleanEnd : false, truncated: summary ? summary.truncated : true, damaged,
      stats: summary ? summary.stats : null,
      recording: summary ? summary.recording : null, recordingLabel: summary ? RECORDING_LABELS[summary.recording] || null : null,
      // (snapshots per second of the server's time: the server's sv_fps and the client's snaps - 20 to 125)
      snapshotRate: summary && summary.stats && col.firstTime != null && col.lastTime > col.firstTime ? Math.round(summary.stats.snapshots / ((col.lastTime - col.firstTime) / 1000)) : null,
      map: mapRaw, mapKey: N.mapKey(mapRaw), mapDisplay: N.mapDisplay(mapRaw),
      gametype: serverinfo.g_gametype || '', gametypeDisplay: N.gametypeDisplay(serverinfo.g_gametype),
      fsGame, mod: fsGame.replace(/^mods\//, ''),
      ruleset: rulesetHud, promodVersion: promodHeader,
      hostname: serverinfo.sv_hostname || '', serverVersion: serverinfo.version || serverinfo.shortversion || '',
      gameVersion: cs.get(K.CS.GAME_VERSION) || '',
      povClient, povName: povClient != null ? playerName(povClient) : null,
      durationMs: endTime, firstServerTime: t0, recordDate,
      // the analysed map as a time window, and map changes in the recording ({t, map})
      mapWindow: { start: mapWindow.start, end: Math.min(mapWindow.end, endTime) }, mapChanges,
      minimap, fog, fogRaw: cs.has(9) ? cs.get(9) : null, northYaw: parseFloat(cs.get(K.CS.NORTHYAW) || '0') || 0,
      weapons, dvars, attackSide, attackSideHeuristic,
      sideNames: { axis: dvars.g_TeamName_Axis || 'Axis', allies: dvars.g_TeamName_Allies || 'Allies' },
      scorelimit: dvars.ui_scorelimit != null ? parseInt(dvars.ui_scorelimit, 10) : null,
      timelimit: dvars.ui_timelimit != null ? parseFloat(dvars.ui_timelimit) : null,
      isSearchAndDestroy: (serverinfo.g_gametype || '').toLowerCase() === 'sd'
    };

    const data = {
      format: 'cod4-demo-viewer/1',
      meta, serverinfo, systeminfo, warnings, diagnostics,
      teams: teamList, players, rounds, initialScore: R.initialScore, halfInfo, halftimes: R.halftimes,
      // game phases over the whole demo [{phase, start, detail}] and the official match start / end
      phases: R.phases, match: { start: R.matchStart, end: R.matchEnd, endSource: R.matchEndSource, decided: R.matchDecided, winRule: R.winRule }, swaps: teams.swaps,
      kills, events, chat, console: consoleLines,
      eventTypes: C4.events.EVENT_TYPES,
      positions, grenades,
      // 3D viewer: body + attached models (head ...) per client over time, from the client states
      playerModels: (() => {
        const name = i => (i ? cs.get(K.CS.MODELS + i) || null : null);
        const out = {};
        for (const e of col.modelTimeline || []) {
          (out[e.client] || (out[e.client] = [])).push({ t: rel(e.t), body: name(e.model), attach: e.attach.map(name).filter(Boolean) });
        }
        return out;
      })(),
      // 3D viewer: player corpses (entity type 2) with the server's death animation (legs / torso:
      // anim tree indices), only on the main map
      // 3D viewer: the players' weapon model variants (entity weaponModel: CG_Item / the DObj's worldModel[n],
      // Promod's camouflages) per client: [[t, variant], ...] on every change, times relative
      weaponModels: (() => { const out = {}; for (const [t, cl, v] of col.weaponModels || []) (out[cl] || (out[cl] = [])).push([rel(t), v]); return out; })(),
      // (states [t, trType, trTime, base xyz, delta xyz, yaw]: times relative, trTime too)
      corpses: (col.corpses || []).map(c => Object.assign({}, c, { t0: c.t0 - t0, t1: c.t1 - t0,
        states: (c.states || []).map(s => { const o = s.slice(); o[0] -= t0; o[2] -= t0; return o; }) }))
        .filter(c => c.t0 >= mapWindow.start && c.t0 < mapWindow.end),
      // damage statistics of the recording player (povDamage.js) and own-kill metrics
      // of the POV team (ownKills.js) - the sources of the POV tab
      povDamage, ownKills,
      // CODTV bullet hits recorded in this demo: damage, body part, shooter and victim
      codtvDamage: codtvHits,
      // CODTV hits without damage (a dying player, a teammate): {t, shooter, victim} - the record's coverage (combat.js, hits.js)
      codtvZero: (col.codtvZero || []).map(h => ({ t: rel(h.t), shooter: h.shooter, victim: h.victim })).filter(h => h.t >= mapWindow.start && h.t < mapWindow.end),
      // position / state of the bomb over time (S&D, events.js bombTrack) - drawn by the map tab
      bombTrack,
      // fire events seen per client (the POV / followed player: player state ring; others: while in the
      // POV's snapshots) - "shots fired (seen)": {client: [t, ...]}
      shotsSeen: Object.fromEntries([...relTimes(col.shots)].map(([cl, a]) => [cl, a])),
      // the time of every snapshot on the main map, relative, rising (Int32Array): the frame stepping's steps (Match.snapAfter /
      // snapBefore) - 8, 10, 20 or 50 ms apart by the server (sv_fps 125 / 100 / 50 / 20)
      snapTimes: snapTimesOf(col.snapTimes, col.snapN, rel, onMainMap),
      // 3D viewer: the effects the demo records for the 3D view (fx.js): bullet impacts and scripted
      // effects (rows as in collect.js, t relative) and the effect names (CS_EFFECT_NAMES + id) of the main map
      // 3D viewer: the map's script entities (collect.js onScriptEntity): one record per appearance,
      // states [t, eType, model, pos trType, trTime, trDuration, base xyz, delta xyz, apos trType, trTime,
      // trDuration, base xyz, delta xyz, eFlags, solid], times relative (trTime too)
      // 3D viewer: the dropped weapons (collect.js items): {num, t0, t1, weapon (name), states [t, index, pos trType,
      // trTime, base xyz, delta xyz, angles xyz, eFlags]} - times relative, on the main map
      items: (col.items || []).filter(r => onMainMap(rel(r.t0))).map(r => ({ num: r.num, t0: rel(r.t0), t1: rel(r.t1),
        weapon: weaponName(r.states[0][1] % 128, rel(r.t0)),
        states: r.states.map(s => { const o = s.slice(); o[0] = rel(o[0]); o[3] = o[3] - t0; return o; }) })),
      scriptEnts: (col.scriptEnts || []).filter(r => onMainMap(rel(r.t0))).map(r => ({ num: r.num, t0: rel(r.t0), t1: rel(r.t1),
        states: r.states.map(s => { const o = s.slice(); o[0] = rel(o[0]); o[4] = rel(o[4]); o[13] = rel(o[13]); return o; }) })),
      // 3D viewer: the sounds the replay plays (js/view3d/sound.js), times relative, on the main map:
      // player events [t, client, event, eventParm, weapon name, quiet]; the other entities' events [t,
      // entity, event, eventParm, weapon name, x, y, z, surfType, alias (sound alias events)]; the
      // entities' loop sounds {num, alias, t0, t1, x, y, z}; the POV's local sounds {t, name} (announcer,
      // hit marker); alias names from the config strings valid at that time
      // 3D viewer: the recorder's player state commandTime per snapshot (relative time, absolute command time)
      psCommandTime: (() => {
        const a = col.psCommandTimes || [], n = a.length >> 1, t = new Int32Array(n), ct = new Int32Array(n);
        for (let i = 0; i < n; i++) { t[i] = rel(a[2 * i]); ct[i] = a[2 * i + 1]; }
        return { t, ct };
      })(),
      // 3D viewer: the recorder's weapon per snapshot (relative time; collect.js psWeapon): the view
      // model's animation (weapAnim: the WeapAnimFiles index, bit 0x200 toggles on a restart), state and
      // its timers, the bob cycle, the velocity and ground entity (the view model's movement)
      psWeapon: (() => {
        const a = col.psWeapon || [], N = 16, n = Math.floor(a.length / N);
        const o = { t: new Int32Array(n), client: new Uint8Array(n), anim: new Uint16Array(n), state: new Uint8Array(n), time: new Int32Array(n),
          delay: new Int32Array(n), bob: new Uint8Array(n), vx: new Float32Array(n), vy: new Float32Array(n), vz: new Float32Array(n),
          ground: new Uint16Array(n), pmFlags: new Uint32Array(n), weapFlags: new Uint16Array(n), shots: new Uint8Array(n), weapon: new Uint8Array(n),
          offhand: new Uint8Array(n) };
        for (let i = 0; i < n; i++) {
          const r = i * N;
          o.t[i] = rel(a[r]); o.client[i] = a[r + 1]; o.anim[i] = a[r + 2]; o.state[i] = a[r + 3]; o.time[i] = a[r + 4]; o.delay[i] = a[r + 5];
          o.bob[i] = a[r + 6]; o.vx[i] = a[r + 7]; o.vy[i] = a[r + 8]; o.vz[i] = a[r + 9]; o.ground[i] = a[r + 10]; o.pmFlags[i] = a[r + 11];
          o.weapFlags[i] = a[r + 12]; o.shots[i] = a[r + 13]; o.weapon[i] = a[r + 14]; o.offhand[i] = a[r + 15];
        }
        return o;
      })(),
      // 3D viewer: every player's weapon events [t, client, event, eventParm, weapon name] (collect.js weapEvents)
      weapEvents: (col.weapEvents || []).map(r => { const t = rel(r[0]); return [t, r[1], r[2], r[3], weaponName(r[4], t)]; }).filter(r => onMainMap(r[0])),
      // 3D viewer: the followed player's shell shocks (collect.js shocks; relative times)
      shocks: (col.shocks || []).map(h => Object.assign({}, h, { start: rel(h.start) })),
      // 3D viewer: the scripts' hit marker HUD element of the followed player on every change (collect.js hitMarks;
      // the server times relative as the rest)
      hitMarks: (col.hitMarks || []).map(h => Object.assign({}, h, { t: rel(h.t), fadeStart: h.fadeStart ? rel(h.fadeStart) : 0,
        scaleStart: h.scaleStart ? rel(h.scaleStart) : 0 })),
      // 3D viewer: the recorder's HUD state per snapshot (collect.js psHud): health, maxHealth, ident (the player
      // under the crosshair), damage event / yaw / pitch / count / duration, flinch, cursor hint + string, offhandSecondary;
      // the movement type and otherFlags (bytes: the viewer's Player HP - whose state it is, alive or not)
      psHud: (() => {
        const a = col.psHud || [], N = 17, n = Math.floor(a.length / N);
        const keys = ['client', 'health', 'maxHealth', 'ident', 'damageEvent', 'damageYaw', 'damagePitch', 'damageCount', 'damageDuration',
          'flinch', 'hint', 'hintString', 'offhandSecondary', 'mantle', 'pmType', 'otherFlags'];
        const bytes = new Set(['pmType', 'otherFlags']);
        const o = { t: new Int32Array(n) };
        for (const k of keys) o[k] = bytes.has(k) ? new Uint8Array(n) : new Int16Array(n);
        for (let i = 0; i < n; i++) { const r = i * N; o.t[i] = rel(a[r]); keys.forEach((k, j) => { o[k][i] = a[r + 1 + j]; }); }
        // the server's HUD (hud.js): per row its state (ref), a state the elements of start[i] .. start[i + 1] in ids, the
        // elements flat (stride: C4.delta.HUD_INDEX); t0 turns their server times into the replay's. The config strings they
        // read over time: localized strings, materials, the scoreboard's status icons
        const E = col.hudElems || [], St = col.hudStates || [], NH = E.length ? E[0].length : 0;
        o.ref = Uint32Array.from(col.psHudRef || []);
        o.objRef = Uint32Array.from(col.psObjRef || []);
        // the server's messages to the recorder's game message windows (CG_DeployServerCommand: e, f the lower left, c, g bold)
        o.messages = commands.filter(c => c.d && 'efcg'.includes(c.d.verb || '-') && c.d.text).map(c => [c.t, c.d.verb === 'e' || c.d.verb === 'f' ? 0 : 1, c.d.text]);
        o.objs = col.objStates || [];
        const start = new Uint32Array(St.length + 1);
        St.forEach((s, i) => { start[i + 1] = start[i] + s.length; });
        const ids = new Uint32Array(start[St.length]), elems = new Int32Array(E.length * NH);
        St.forEach((s, i) => ids.set(s, start[i]));
        E.forEach((e, i) => elems.set(e, i * NH));
        // (and the game's end time: Promod's round timer, timeleft())
        const want = i => i === K.CS.GAMEENDTIME || (i >= K.CS.HINT_STRINGS && i < K.CS.NORTHYAW) || (i >= K.CS.SERVER_MATERIALS && i < K.CS.WEAPONFILES) || (i > K.CS.WEAPONFILES && i <= K.CS.WEAPONFILES + 8);
        const init = {};
        for (const [i, v] of csInit) if (want(i)) init[i] = v;
        o.elems = { t0, start, ids, data: elems, stride: NH, cs: { init,
          changes: csChanges.filter(x => want(x.index) && x.t >= main.start && x.t < main.end).map(x => [x.t, x.index, x.value]) } };
        // the menus' dvars over time (hud.js): ui_bomb_timer, a server info dvar (_globallogic.gsc makeDvarServerInfo; config string 0)
        // - the bomb planted; the client dvars the server set on the recorder (setClientDvar: "v" commands) that the HUD shows -
        // Promod's alive counts. [[t, value]] in time order (the first: the value at the start, if known)
        const info = v => { const m = /\\ui_bomb_timer\\([^\\]*)/.exec(v || ''); return m ? m[1] : null; };
        const bomb = [], i0 = info(csInit.get(K.CS.SERVERINFO));
        if (i0 != null) bomb.push([-Infinity, i0]);
        for (const x of csChanges) if (x.index === K.CS.SERVERINFO) { const v = info(x.value); if (v != null && (!bomb.length || bomb[bomb.length - 1][1] !== v)) bomb.push([x.t, v]); }
        // (and Promod's ready-up panel: self_ready, waiting_on, self_kills, match_cancelled)
        // (and the recorder's own options the server set: cg_drawhealth - FPS Promod's health bar -, cg_friendlynamefadeout - promod_x's
        // "names never fade")
        o.dvars = { ui_bomb_timer: bomb, self_alive: [], opposing_alive: [], self_ready: [], waiting_on: [], self_kills: [], match_cancelled: [],
          cg_drawhealth: [], cg_friendlynamefadeout: [] };
        for (const c of commands) if (c.d && c.d.verb === 'v') for (const [k, v] of c.d.dvars) { const a = o.dvars[String(k).toLowerCase()]; if (a && k !== 'ui_bomb_timer') a.push([c.t, v]); }
        o.cmdHints = (col.cmdHints || []).map(([t, cl, ev, parm]) => [rel(t), cl, ev, parm]);
        // the chat the server sent the recorder (CG_ServerCommand "h" all, "i" team): [t, text] - the HUD's chat lines
        o.chat = commands.filter(c => c.d && (c.d.verb === 'h' || c.d.verb === 'i') && c.d.text).map(c => [c.t, c.d.text]);
        return o;
      })(),
      // 3D viewer: the scores the server sent ("b": only while the recorder looked at the scoreboard): the game's scoreboard
      scoreboards: col.scoreboards.map(sb => ({ t: rel(sb.t), axis: sb.axis, allies: sb.allies, limit: sb.limit, entries: sb.entries })),
      // 3D viewer: the same scores per client: the ping over time (the stats popup) on every change
      scoreboardTrack: (() => {
        const tr = {};
        for (const sb of col.scoreboards) {
          const t = rel(sb.t);
          if (!onMainMap(t)) continue;
          for (const e of sb.entries) {
            if (e.client == null || e.client < 0 || e.client >= 64) continue;
            const o = tr[e.client] || (tr[e.client] = { t: [], ping: [] }), n = o.t.length;
            if (!n || o.ping[n - 1] !== e.ping) { o.t.push(t); o.ping.push(e.ping | 0); }
          }
        }
        for (const o of Object.values(tr)) { o.t = Int32Array.from(o.t); o.ping = Uint16Array.from(o.ping); }
        return tr;
      })(),
      // 3D viewer: the recorder's ammo (kind 0) and clip (kind 1) slots on every change: [t, kind, slot, value]
      psAmmo: (() => { const a = col.psAmmo || [], out = []; for (let i = 0; i + 3 < a.length; i += 4) out.push([rel(a[i]), a[i + 1], a[i + 2], a[i + 3]]); return out; })(),
      // 3D viewer: the recorder's own aim per snapshot (relative time; collect.js psAim)
      psAim: (() => {
        // (breath: holdBreathScale - 0 while the sniper holds the breath, up to the gasp's scale after it)
        const a = col.psAim || [], N = 11, n = Math.floor(a.length / N);
        const o = { t: new Int32Array(n), client: new Uint8Array(n), aim: new Float32Array(n), ads: new Float32Array(n), vh: new Float32Array(n),
          lean: new Float32Array(n), perks: new Uint32Array(n), spreadOverride: new Uint8Array(n), spreadOverrideState: new Uint8Array(n),
          breath: new Float32Array(n), grenadeLeft: new Int32Array(n) };
        for (let i = 0; i < n; i++) {
          const r = i * N;
          o.t[i] = rel(a[r]); o.client[i] = a[r + 1]; o.aim[i] = a[r + 2]; o.ads[i] = a[r + 3]; o.vh[i] = a[r + 4]; o.lean[i] = a[r + 5];
          o.perks[i] = a[r + 6]; o.spreadOverride[i] = a[r + 7]; o.spreadOverrideState[i] = a[r + 8]; o.breath[i] = a[r + 9]; o.grenadeLeft[i] = a[r + 10];
        }
        return o;
      })(),
      sounds3d: {
        // (the pickups and the offhand's prepare / use name their weapon in the event parameter)
        events: (col.sndEvents || []).map(r => { const t = rel(r[0]); return [t, r[1], r[2], r[3], weaponName(PARM_WEAPON.has(r[2]) ? r[3] : r[4], t), r[5]]; })
          .filter(r => onMainMap(r[0])),
        entEvents: (col.sndEntEvents || []).map(r => {
          const t = rel(r[0]);
          const alias = r[2] === 3 || r[2] === 4 ? String(csValueAt(K.CS.SOUNDALIASES + r[3], t) || '').toLowerCase() || null : null;
          return [t, r[1], r[2], r[3], weaponName(r[4], t), r[5], r[6], r[7], r[8], alias];
        }).filter(r => onMainMap(r[0])),
        loops: (col.loopSounds || []).map(r => ({ num: r.num, alias: String(csValueAt(K.CS.SOUNDALIASES + r.index, rel(r.t0)) || '').toLowerCase(),
          t0: rel(r.t0), t1: rel(r.t1), x: r.x, y: r.y, z: r.z })).filter(r => r.alias && onMainMap(r.t0)),
        local: sounds.filter(x => x.name && onMainMap(x.t)),
        // the ambient track the server set (CS_AMBIENT 821: "n\<alias>\t\<time>"; none on Promod servers)
        ambient: (String(cs.get(821) || '').match(/(?:^|\\)n\\([^\\]+)/) || [])[1] || null
      },
      fx3d: {
        // the camera shakes (EV_EARTHQUAKE): [t, x, y, z, scale, radius, duration ms]
        quakes: (col.quakes || []).map(r => [rel(r[0])].concat(r.slice(1))).filter(r => onMainMap(r[0])),
        impacts: (col.impacts || []).map(r => [rel(r[0])].concat(r.slice(1))).filter(r => onMainMap(r[0])),
        playFx: (col.playFx || []).map(r => [rel(r[0])].concat(r.slice(1))).filter(r => onMainMap(r[0])),
        effectNames: (() => {
          const out = {};
          for (let i = 1; i < 100; i++) { const n = cs.get(K.CS.EFFECT_NAMES + i); if (n) out[i] = n; }
          return out;
        })()
      },
      // weapon index -> name over time: [{t, list}] (list[i - 1] = weapon i, valid from t on) - the
      // weapon a player holds (positions[].weapon) at time t; weapon indices are per map load
      weaponLists
    };
    // round combat statistics: opening duels, trades, multikills, clutches; rounds played, damage, ADR (combat.js)
    C4.combat.analyze(data, { sideAt: teams.rawSideAt });
    // the Hits tab: every bullet hit's place on the body and the shooter's aim offset, the near misses (hits.js)
    if (C4.hits) C4.hits.analyze(data, { sideAt: teams.rawSideAt, weaponName });
    // 3D viewer: the positions as the views replay them - after every analysis module has read them as snapshot rows
    finishPositions(positions, kept, col.archive, t0, mapWindow.start, mapWindow.end - 1);
    return data;
  }

  // the recorder's rows on the command time base (recorderTrack)
  const LAG_WINDOW_MS = 1000;       // the lag is the median of serverTime - commandTime over this long ...
  const LAG_BAND_MS = 3;            // ... followed once it is this far away, a millisecond per row
  const LAG_SERVER_SET_MS = 30;     // a commandTime this far ahead of the lag is not a command's: the server set it
  const LAG_STALL_MS = 250;         // ... and one this far behind it is of a client whose commands stopped coming
  const LAG_MAX_MS = 2000;          // (a larger lag counts as this for the median)
  const TRACK_GAP_MS = 500;         // two rows farther apart than this are not connected (C4.mapConfig.GAP_MS)

  /** the kept values of a column rounded to 0.1 (a function of its own, not one made per player: 800,000 values a demo) */
  function roundedTenths(arr, keep) {
    const n = keep.length, out = new Float32Array(n);
    for (let k = 0; k < n; k++) out[k] = Math.round(arr[keep[k]] * 10) / 10;
    return out;
  }

  /** The positions for the views: the angles in full precision (the analysis modules read them rounded to 0.1 degree,
   *  see build), the recorder's own rows re-timed and his client's frames between them (recorderTrack). */
  function finishPositions(positions, kept, frames, t0, tMin, tMax) {
    for (const [cl, tr, keep] of kept) {
      const P = positions[cl];
      for (let k = 0; k < keep.length; k++) { P.yaw[k] = tr.yaw[keep[k]]; P.pitch[k] = tr.pitch[keep[k]]; }
      if (tr.cmd) recorderTrack(P, tr.cmd, keep, frames, t0, tMin, tMax);
    }
  }

  /* The recorder's own rows are not states at their snapshot's time: a snapshot carries his player state as of
   * ps.commandTime, the time of the last command the server ran for him, and that advances by 47, 49, 55 or 57 ms from
   * one 50 ms snapshot to the next (his client's 8 ms frames against the server's 50 ms). Placed at the snapshot times
   * he moves 0.81 .. 1.15 times as fast as he did, changing with every snapshot - a stutter of the first-person camera.
   *
   * 1. His rows go where their command time is: t = commandTime - t0 + lag. The lag (serverTime - commandTime, 80 - 90 ms
   *    of ping and interpolation) is one whole number over long stretches: the median over LAG_WINDOW_MS, followed only
   *    when it has moved by LAG_BAND_MS, a millisecond per row. So on average the rows stay at their snapshots' times
   *    - against the other players, the events and the kills, which are on snapshot time - and their spacing is the
   *    command times'. Left on their snapshot time: the rows of a dead player (nothing is drawn from them, and a
   *    death must not come before its kill), a commandTime the server set itself (ClientSpawn: level.time,
   *    game_mp/g_client_mp.cpp:412-415 - no lag at all) and the rows of a stalled connection (no new command for
   *    LAG_STALL_MS: the same state snapshot after snapshot, which would all fall on one moment). The times stay
   *    strictly increasing and inside the map's window. P.snap keeps the rows' snapshot times: the join to what is
   *    stored per snapshot (psWeapon, psAim, psHud, psCommandTime).
   *
   * 2. Between two of his living rows that both came from his client's archive (collect.js ArchiveFrames: the server
   *    confirmed the prediction at both ends) the frames of that archive are his path at 125 Hz - what he saw, where
   *    the rows give a chord of 50 ms. They are stored with the positions as P.archive, on the same time base (linear
   *    between the two rows' times): t (replay ms), x, y, z, yaw, pitch, vz (the velocity's, to tell a stair step
   *    from a fall), bob (bobCycle), moveDir (movementDir) and link (1: the next frame continues this one - the same
   *    stretch). Match.sampleInto (js/app/match.js) reads origin and angles from them wherever a frame with a link
   *    is around the time, and from the rows elsewhere: dead, spectating, following another player, after a prediction
   *    miss (the server sent the origin), over gaps. */
  function recorderTrack(P, cmd, keep, F, t0, tMin, tMax) {
    const PF = C4.collect.PF, n = P.t.length;
    // his player state's rows among the kept ones: index, command time, archive frame (-1: none)
    const row = [], ct = [], frame = [];
    for (let e = 0, k = 0; e < cmd.row.length; e++) {
      while (k < n && keep[k] < cmd.row[e]) k++;
      if (k < n && keep[k] === cmd.row[e]) { row.push(k); ct.push(cmd.ct[e]); frame.push(cmd.frame[e]); }
    }
    const m = row.length;
    if (!m) return;
    P.snap = P.t.slice();
    const snapT = new Int32Array(m), rowLag = new Int32Array(m);
    for (let e = 0; e < m; e++) { snapT[e] = P.t[row[e]]; rowLag[e] = Math.max(0, Math.min(LAG_MAX_MS, snapT[e] + t0 - ct[e])); }
    // (the median of the rows within the window around row e: their lags counted per millisecond)
    const onCmd = new Uint8Array(m), counts = new Uint16Array(LAG_MAX_MS + 1);
    for (let e = 0, a = 0, b = 0, lag = 0; e < m; e++) {
      const s = snapT[e];
      for (; snapT[a] < s - LAG_WINDOW_MS / 2; a++) counts[rowLag[a]]--;
      for (; b < m && snapT[b] <= s + LAG_WINDOW_MS / 2; b++) counts[rowLag[b]]++;
      let med = 0;
      for (let below = counts[0], half = (b - a) >> 1; below <= half; below += counts[med]) med++;
      if (e === 0 || s - snapT[e - 1] > TRACK_GAP_MS) lag = med;
      else if (med - lag >= LAG_BAND_MS) lag++;
      else if (lag - med >= LAG_BAND_MS) lag--;
      const late = s + t0 - ct[e] - lag;           // how far this row's command is behind the lag's
      if ((P.flags[row[e]] & PF.DEAD) || late < -LAG_SERVER_SET_MS || late > LAG_STALL_MS) continue;
      // (not back onto a row that stayed on its snapshot's time: only two states of one command share a moment)
      if (row[e] > 0 && s - late <= P.t[row[e] - 1] && !(e > 0 && onCmd[e - 1] && row[e - 1] === row[e] - 1)) continue;
      P.t[row[e]] = s - late; onCmd[e] = 1;
    }
    for (let k = 0; k < n; k++) { const lo = k ? P.t[k - 1] + 1 : tMin; if (P.t[k] < lo) P.t[k] = lo; }
    for (let k = n - 1, hi = tMax; k >= 0 && P.t[k] > hi; k--, hi--) P.t[k] = hi;

    // the stretches of client frames: from row e to the next, both his own frames, the command times rising
    const covered = new Uint8Array(m);
    let count = 0;
    for (let e = 0; e + 1 < m; e++) {
      const k = row[e], dc = ct[e + 1] - ct[e];
      if (row[e + 1] !== k + 1 || !onCmd[e] || !onCmd[e + 1] || frame[e] < 0 || frame[e + 1] <= frame[e]) continue;
      if (dc > TRACK_GAP_MS || snapT[e + 1] - snapT[e] > TRACK_GAP_MS) continue;
      let ok = true;
      for (let j = frame[e] + 1; j <= frame[e + 1] && ok; j++) {
        ok = F.ct[j] > F.ct[j - 1] && Number.isFinite(F.x[j] + F.y[j] + F.z[j] + F.yaw[j] + F.pitch[j]);
      }
      if (!ok) continue;
      covered[e] = 1;
      count += frame[e + 1] - frame[e] + (e > 0 && covered[e - 1] ? 0 : 1);
    }
    if (!count) return;
    const A = { t: new Float64Array(count), x: new Float32Array(count), y: new Float32Array(count), z: new Float32Array(count),
      yaw: new Float32Array(count), pitch: new Float32Array(count), vz: new Float32Array(count),
      bob: new Uint8Array(count), moveDir: new Int8Array(count), link: new Uint8Array(count) };
    let w = 0;
    for (let e = 0; e + 1 < m; e++) {
      if (!covered[e]) continue;
      const ta = P.t[row[e]], tb = P.t[row[e] + 1], last = frame[e + 1], more = e + 2 < m && covered[e + 1];
      // (the frame of row e is already there as the last one of the stretch before)
      for (let j = frame[e] + (e > 0 && covered[e - 1] ? 1 : 0); j <= last; j++, w++) {
        A.t[w] = j === last ? tb : ta + (F.ct[j] - ct[e]) * (tb - ta) / (ct[e + 1] - ct[e]);
        A.x[w] = F.x[j]; A.y[w] = F.y[j]; A.z[w] = F.z[j]; A.yaw[w] = F.yaw[j]; A.pitch[w] = F.pitch[j]; A.vz[w] = F.vz[j];
        A.bob[w] = F.bob[j]; A.moveDir[w] = F.moveDir[j];
        A.link[w] = j < last || more ? 1 : 0;
      }
    }
    P.archive = A;
  }

  /** K / D of one kill - THE rule of the scoreboard (only kills of phase "live" count; the caller
   * checks the phase): team kills and suicides give the shooter no kill, deaths by the world
   * (falling) are no deaths. Used by the player totals and the map tab's round table. */
  function kdRule(k) {
    return { credit: !k.suicide && !k.world && !k.entityAttacker && !k.teamkill, death: !k.world };
  }

  C4.analyzeDemo = analyzeDemo;
  C4.build = { csCategory, protocolLabel, kdRule };
});
