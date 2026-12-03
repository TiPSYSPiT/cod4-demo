// The Scoreboard's DMG and ADR (combat.js damage, js/c4/ui/scoreboard.js):
//   - a CODTV demo (ARGS.codtv, default damage/demo0014.dm_1 - a deathmatch): each player's recorded damage = the sum of his
//     damage events (the Events tab's, on enemies, in the counted time) and DMG = it x the record's scale (combat.js scale: 1,
//     or measured on the recording player's health: then ≈ in the cell); a player the record does not cover completely
//     (combat.js coverage): n/a with the reason; the same in the table, the score JSON and - for the POV - the POV damage export
//     (its raw value = the recorded damage); ADR n/a (no rounds in the game mode)
//   - a demo without damage data (ARGS.demos[0]): DMG / ADR "n/a" everywhere, in the team totals too, null in the JSON;
//     the rounds played counted
//   - the same demo with synthetic values (set on its players, the tab rendered again): the cells, ADR with one decimal, the
//     team totals (DMG = sum, ADR = DMG / player rounds), the team damage tooltip, sorting by DMG and ADR
//   - the layout at a 1280 px window (the viewer in an iframe of that width): no horizontal scroll, no header cut but "Defuses"
const out = { rows: {}, fails: [] };
const fail = (what, v) => { out.fails.push(what + (v === undefined ? '' : ': ' + JSON.stringify(v))); };
const SB = () => document.getElementById('tab-scoreboard');
async function openScoreboard() {
  document.getElementById('details-btn').click(); await S(300);
  document.querySelector('#tabs button[data-tab="scoreboard"]').click(); await S(400);
}
function closeDetails() { if (!document.getElementById('details').hidden) document.getElementById('details-close').click(); }
/** the scoreboard as cells: {head: [labels], rows: [{name, cells: {label: {text, title}}, total}]} */
function table() {
  const t = SB().querySelector('table');
  const head = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
  const rows = [];
  for (const tr of t.querySelectorAll('tbody tr')) {
    const tds = [...tr.children];
    if (tds.length !== head.length) continue;
    const cells = {};
    // (title: every tooltip in the cell - the value's and a mark's, ≈)
    tds.forEach((td, i) => { const all = [...td.querySelectorAll('[title]')].map(x => x.title).join(' | '); cells[head[i]] = { text: td.textContent.trim(), title: all || td.title || '' }; });
    rows.push({ name: cells.Player.text, total: /Team total/.test(cells.Player.text), cells });
  }
  return { head, rows };
}
/** the counted damage of a player from the Events tab's damage events (enemies only - the codtvDamage team flag - and the
 *  counted time: live match rounds up to the decision, or every hit without round logic) */
function expectedDamage(d) {
  const roundLogic = d.rounds.some(r => r.kind === 'round');
  const team = new Map(), key = h => h.t + '/' + h.shooter + '/' + h.victim + '/' + h.damage;
  for (const h of d.codtvDamage || []) team.set(key(h), (team.get(key(h)) || 0) + (h.team ? 1 : 0));
  const sum = new Map();
  for (const e of d.events.filter(x => x.type === 'damage')) {
    if (e.shooter === e.victim) continue;
    if (roundLogic) {
      const ri = C4.events.roundAt(d.rounds, e.t), r = ri >= 0 ? d.rounds[ri] : null;
      if (!r || r.kind !== 'round' || e.t < (r.start != null ? r.start : r.segStart) || e.t > (r.end != null ? r.end : r.segEnd)) continue;
    }
    const k = key(e);
    if (team.get(k) > 0) { team.set(k, team.get(k) - 1); continue; }
    sum.set(e.shooter, (sum.get(e.shooter) || 0) + e.damage);
  }
  return sum;
}

// ---- the CODTV demo
{
  const name = ARGS.codtv || 'damage/demo0014.dm_1';
  const o = await openDemo(name);
  if (!o.ok) fail('CODTV demo not opened');
  else {
    const d = cod4.replay.d, exp = expectedDamage(d), json = C4.tabs.scoreboard.scoreJson(d);
    await openScoreboard();
    const T = table(), jsonPlayers = new Map();
    for (const t of json.teams) for (const p of t.players) jsonPlayers.set(p.name, p);
    const rows = [];
    for (const p of d.players) {
      const e = exp.get(p.client) || 0, r = T.rows.find(x => x.name.startsWith(p.cleanName));
      const cell = r ? r.cells.DMG.text : null, adr = r ? r.cells.ADR : null;
      const sc = d.damageScale || { factor: 1 };
      rows.push({ name: p.cleanName, events: e, recorded: p.damageRecorded, dmg: p.damage, cell, adr: adr && adr.text, incomplete: p.damageIncomplete ? p.damageIncomplete.killsWithout + '/' + p.damageIncomplete.kills : null });
      if (p.damageIncomplete) {
        // (a player the record misses hits of: n/a with the reason)
        if (p.damage != null || (r && !(cell === 'n/a' && /does not cover this player/.test(r.cells.DMG.title)))) fail('incomplete record: DMG not n/a with the reason', { name: p.cleanName, cell, title: r && r.cells.DMG.title });
      } else {
        if (p.damageRecorded !== e) fail('the recorded damage is not the sum of the damage events', { name: p.cleanName, recorded: p.damageRecorded, events: e });
        if (p.damage !== Math.round(e * sc.factor)) fail('DMG is not the recorded damage x the scale', { name: p.cleanName, dmg: p.damage, events: e, factor: sc.factor });
        if (r && cell.replace('≈', '').trim() !== String(p.damage)) fail('table cell', { name: p.cleanName, cell, dmg: p.damage });
        if (r && (sc.factor !== 1 || sc.verified === false) !== /≈/.test(cell)) fail('table cell: ≈ is not where the damage was scaled or its scale unverified', { name: p.cleanName, cell, factor: sc.factor });
        if (r && d.rounds.every(x => x.kind !== 'round') && !(adr.text === 'n/a' && /no rounds in this game mode/.test(adr.title))) fail('ADR without rounds: not n/a', adr);
      }
      const jp = jsonPlayers.get(p.cleanName);
      if (jp && (jp.damage !== p.damage || jp.damageRecorded !== p.damageRecorded)) fail('score JSON damage', { name: p.cleanName, json: jp.damage, dmg: p.damage });
    }
    out.rows.codtv = rows;
    out.rows.scale = d.damageScale;
    if (!rows.some(r => r.dmg > 0)) fail('no damage in the CODTV demo');
    const pov = d.players.find(p => p.isPov), pd = d.povDamage && d.povDamage.overview;
    out.rows.pov = { scoreboard: pov && pov.damage, recorded: pov && pov.damageRecorded, povDamage: pd && pd.damageDealt };
    if (pov && pd && pov.damageRecorded != null && pd.damageDealt !== pov.damageRecorded) fail('POV damage export differs from the Scoreboard\'s recorded damage', out.rows.pov);
    // the note above the table: a sentence when the record does not cover every player, or its scale is not 1 / not verifiable
    const noteText = SB().querySelector('.note').textContent;
    const incomplete = d.players.some(p => p.damageIncomplete), sc0 = d.damageScale || { factor: 1, verified: true };
    out.rows.note = { coverage: /damage record (covers only|does not cover)/.test(noteText), scale: /before the mod's bullet scaling: DMG ≈/.test(noteText), unverifiable: /cannot be checked/.test(noteText) };
    if (out.rows.note.coverage !== incomplete) fail('the note\'s coverage sentence', { incomplete, note: out.rows.note });
    if (out.rows.note.scale !== (sc0.factor !== 1)) fail('the note\'s scale sentence', { factor: sc0.factor, note: out.rows.note });
    // the scale not verifiable (simulated: no health record of the recording player): DMG as recorded, ≈ "not verifiable"
    // with the kill hint, and the note says so
    const keep = d.povDamage;
    d.povDamage = Object.assign({}, keep, { timeline: { health: { t: [], hp: [] }, events: [] } });
    C4.combat.damage(d, null);
    let root = SB(); root.replaceChildren(); C4.tabs.scoreboard.render(root, C4.app);
    const T2 = table(), pr = pov && T2.rows.find(x => x.name.startsWith(pov.cleanName));
    out.rows.unverified = { scale: d.damageScale, cell: pr && pr.cells.DMG.text, title: pr && pr.cells.DMG.title.slice(0, 200), note: /cannot be checked/.test(SB().querySelector('.note').textContent) };
    if (pov && pov.damage != null && (!pr || !/≈/.test(pr.cells.DMG.text) || !/not verifiable/.test(pr.cells.DMG.title) || pov.damage !== pov.damageRecorded || !out.rows.unverified.note))
      fail('unverifiable scale: not marked / not as recorded', out.rows.unverified);
    d.povDamage = keep;
    C4.combat.damage(d, null);
    root = SB(); root.replaceChildren(); C4.tabs.scoreboard.render(root, C4.app);
    closeDetails();
  }
}

// ---- a demo without damage data, then the same with synthetic values
{
  const name = (ARGS.demos || [])[0];
  const o = await openDemo(name);
  if (!o.ok) fail('demo not opened', name);
  else {
    const d = cod4.replay.d;
    await openScoreboard();
    let T = table();
    const notNa = T.rows.filter(r => r.cells.DMG.text !== 'n/a' || r.cells.ADR.text !== 'n/a' || !/No damage data/.test(r.cells.DMG.title));
    const json = C4.tabs.scoreboard.scoreJson(d);
    const jsonBad = json.teams.some(t => t.teamTotal.damage !== null || t.teamTotal.adr !== null || t.players.some(p => p.damage !== null || p.adr !== null || typeof p.roundsPlayed !== 'number'));
    out.rows.noData = { rows: T.rows.length, notNa: notNa.length, roundsPlayed: d.players.filter(p => p.team === 'A' || p.team === 'B').map(p => p.roundsPlayed) };
    if (notNa.length) fail('without damage data: not n/a', notNa.slice(0, 2).map(r => r.name));
    if (jsonBad) fail('without damage data: the JSON is not null / no rounds played');
    // synthetic values: DMG 100 x kills + client, rounds played as counted, team damage for one player
    const players = d.players.filter(p => p.team === 'A' || p.team === 'B');
    for (const p of players) { p.damage = 100 * p.kills + p.client; p.teamDamage = p === players[0] ? 37 : 0; p.adr = p.roundsPlayed ? p.damage / p.roundsPlayed : null; }
    const root = SB();
    root.replaceChildren();
    C4.tabs.scoreboard.render(root, C4.app);
    T = table();
    let bad = 0;
    for (const p of players) {
      const r = T.rows.find(x => !x.total && x.name.startsWith(p.cleanName));
      if (!r) { bad++; continue; }
      const adr = p.adr == null ? 'n/a' : p.adr.toFixed(1);
      if (r.cells.DMG.text !== String(p.damage) || r.cells.ADR.text !== adr) { bad++; fail('synthetic: cell', { name: p.cleanName, dmg: r.cells.DMG.text, adr: r.cells.ADR.text, want: [p.damage, adr] }); }
    }
    const tot = T.rows.filter(r => r.total);
    const teams = ['A', 'B'].map(k => players.filter(p => p.team === k)).filter(a => a.length);
    tot.forEach((r, i) => {
      const ps = teams[i], dmg = ps.reduce((a, p) => a + p.damage, 0), rounds = ps.reduce((a, p) => a + (p.roundsPlayed || 0), 0);
      const adr = rounds ? (dmg / rounds).toFixed(1) : 'n/a';
      if (r.cells.DMG.text !== String(dmg) || r.cells.ADR.text !== adr) fail('synthetic: team total', { dmg: r.cells.DMG.text, adr: r.cells.ADR.text, want: [dmg, adr] });
    });
    const p0 = T.rows.find(r => !r.total && r.name.startsWith(players[0].cleanName));
    if (!p0 || !/\+37 damage on teammates/.test(p0.cells.DMG.title)) fail('synthetic: team damage tooltip', p0 && p0.cells.DMG.title);
    // sorting: DMG (descending first), then ascending; ADR
    const order = label => table().rows.filter(r => !r.total).map(r => r.cells[label].text);
    const th = label => [...SB().querySelectorAll('thead th')].find(x => x.textContent.trim() === label);
    const sorted = (a, desc) => a.every((v, i) => !i || (desc ? +a[i - 1] >= +v : +a[i - 1] <= +v));
    const groups = () => { const g = []; let cur = []; for (const tr of SB().querySelectorAll('tbody tr')) { if (tr.classList.contains('team-head')) { if (cur.length) g.push(cur); cur = []; } else { const c = [...tr.children]; if (c.length > 3 && !/Team total/.test(tr.textContent)) cur.push(c); } } if (cur.length) g.push(cur); return g; };
    const idx = label => [...SB().querySelectorAll('thead th')].findIndex(x => x.textContent.trim() === label);
    const groupSorted = (label, desc) => groups().every(g => sorted(g.map(c => c[idx(label)].textContent.trim()).filter(v => v !== 'n/a'), desc));
    th('DMG').click(); await S(100);
    const dmgDesc = groupSorted('DMG', true);
    th('DMG').click(); await S(100);
    const dmgAsc = groupSorted('DMG', false);
    th('ADR').click(); await S(100);
    const adrDesc = groupSorted('ADR', true);
    out.rows.synthetic = { cellsWrong: bad, totals: tot.map(r => r.cells.DMG.text + ' / ' + r.cells.ADR.text), sort: { dmgDesc, dmgAsc, adrDesc } };
    if (!dmgDesc || !dmgAsc || !adrDesc) fail('sorting', out.rows.synthetic.sort);
    // the synthetic values in the score JSON
    const j2 = C4.tabs.scoreboard.scoreJson(d);
    const jp = j2.teams[0].players.find(p => p.name === players.filter(x => x.team === d.teams.find(t => t.name === j2.teams[0].clan).key)[0]?.cleanName);
    const jt = j2.teams[0].teamTotal;
    out.rows.json = { teamTotal: { damage: jt.damage, adr: jt.adr, roundsPlayed: jt.roundsPlayed, teamDamage: jt.teamDamage } };
    if (typeof jt.damage !== 'number' || typeof jt.adr !== 'number' || Math.round(jt.adr * 10) !== jt.adr * 10) fail('synthetic: JSON team total', out.rows.json);
    closeDetails();
  }
}

// ---- the layout at a 1280 px window: the viewer in an iframe of that width
{
  const f = document.createElement('iframe');
  f.width = 1280; f.height = 800; f.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;border:0';
  f.src = 'index.html?view=2d&demo=demos/' + encodeURIComponent((ARGS.demos || [])[0]);
  document.body.append(f);
  const t0 = performance.now();
  let w = null;
  while (performance.now() - t0 < 90000) { await S(200); try { w = f.contentWindow; if (w.cod4 && w.document.body.classList.contains('loaded')) break; } catch (e) { /* loading */ } }
  try {
    w.document.getElementById('details-btn').click(); await S(500);
    const t = w.document.querySelector('#tab-scoreboard table'), box = t.parentElement;
    // (the statistics columns: Clan and Player cut long names with "…" by design, the full name in their tooltip)
    const cut = [...t.querySelectorAll('td.col-stat, th.col-stat')].filter(c => c.scrollWidth > c.clientWidth + 1).map(c => c.textContent.trim().slice(0, 12));
    const names = [...t.querySelectorAll('td.col-player')].filter(c => c.scrollWidth > c.clientWidth + 1 && !c.title).length;
    if (names) fail('1280 px: a cut player name without its tooltip', names);
    const ths = [...t.querySelectorAll('thead th')];
    out.rows.layout1280 = { overflow: box.scrollWidth - box.clientWidth, page: w.document.documentElement.scrollWidth - w.innerWidth, cut: [...new Set(cut)],
      player: Math.round(ths[1].getBoundingClientRect().width), stat: Math.round(ths[2].getBoundingClientRect().width) };
    if (out.rows.layout1280.overflow > 0 || out.rows.layout1280.page > 0) fail('1280 px: horizontal scroll', out.rows.layout1280);
    if (out.rows.layout1280.cut.some(x => x !== 'Defuses')) fail('1280 px: cut cells', out.rows.layout1280.cut);
  } catch (err) { fail('1280 px: ' + err.message); }
  f.remove();
}

out.ok = !out.fails.length;
const r = out.rows;
out.summary = (out.ok ? '' : 'FAILED: ' + out.fails.slice(0, 6).join('; ') + ' | ') +
  'CODTV ' + JSON.stringify(r.codtv && r.codtv.map(x => x.name + ' ' + (x.incomplete ? 'n/a (' + x.incomplete + ' kills without data)' : x.dmg + (x.recorded !== x.dmg ? ' (recorded ' + x.recorded + ')' : '') + '=' + x.events) + ' ' + x.adr)) +
  ', scale ' + JSON.stringify(r.scale) + ', POV ' + JSON.stringify(r.pov) + ', note ' + JSON.stringify(r.note) + ', unverified ' + JSON.stringify(r.unverified) +
  '; no data ' + JSON.stringify(r.noData) + '; synthetic ' + JSON.stringify(r.synthetic) + ' ' + JSON.stringify(r.json) + '; 1280 px ' + JSON.stringify(r.layout1280);
return JSON.stringify(out);
