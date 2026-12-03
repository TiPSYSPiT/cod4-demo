// The Hits tab (js/c4/analysis/hits.js, js/c4/ui/hits.js):
//   - a CODTV demo (ARGS.codtv, default damage/demo0014.dm_1) and a stock demo (ARGS.demos[0]): the groups add up to the hits,
//     HEAD = the head hits (CODTV: head + helmet; stock: the server's head flag), every hit has a group, the table shows the
//     data's counts; the Scoreboard's DMG agrees (CODTV: the hits' damage events); the JSON export carries DemoData.hits
//   - the filters (player, team, weapon, round) and the Head / Chest toggle change both views: the table's total = the hits of
//     the filter, the chart's hit count too
//   - 5 hits checked in the 3D view: the shooter's first-person camera at the hit, the victim's animated head bone projected -
//     its offset from the crosshair against the chart's (the analysis places the head by the stance's aiming pose and rewinds
//     the victim by the shooter's lag; the 3D view shows the animated pose without the rewind: they differ by that)
//   - a demo without hits (ARGS.nohits, default Match_mp_cluster_jOZum75b.dm_1): the n/a message
//   - the layout at a 1280 px window (an iframe): no horizontal scroll
const out = { rows: {}, fails: [] };
const fail = (what, v) => { out.fails.push(what + (v === undefined ? '' : ': ' + JSON.stringify(v))); };
const HT = () => document.getElementById('tab-hits');
async function openHits() {
  document.getElementById('details-btn').click(); await S(300);
  document.querySelector('#tabs button[data-tab="hits"]').click(); await S(500);
}
const closeDetails = () => { if (!document.getElementById('details').hidden) document.getElementById('details-close').click(); };
/** the group table: {group: count}, total */
function table() {
  const rows = [...HT().querySelectorAll('table.hits-groups tr')].map(tr => [...tr.children].map(td => td.textContent.replace('≈', '').trim()));
  const g = {}; let total = null;
  for (const r of rows) { if (r[0] === 'TOTAL') total = +r[1]; else g[r[0]] = +r[1]; }
  return { g, total };
}
const statHits = () => { const b = [...HT().querySelectorAll('.hits-stats div')].find(x => /hits/.test(x.textContent) && !/near/.test(x.textContent)); return b ? +b.querySelector('b').textContent : null; };
function checkDemo(label, d) {
  const H = d.hits, T = table();
  const sum = Object.values(T.g).reduce((a, x) => a + x, 0);
  const headData = H.hits.filter(h => h.group === 'HEAD').length, headFlag = H.hits.filter(h => h.head).length;
  const row = { hits: H.hits.length, misses: H.misses.length, exact: H.exact, table: T.g, total: T.total, headFlag };
  if (sum !== H.hits.length || T.total !== H.hits.length) fail(label + ': the groups do not add up to the hits', row);
  if (T.g.HEAD !== headData || headData !== headFlag) fail(label + ': HEAD is not the head hits', row);
  if (H.hits.some(h => !h.group)) fail(label + ': a hit without a group');
  for (const [k, n] of Object.entries(T.g)) if (H.hits.filter(h => h.group === k).length !== n) fail(label + ': table count ' + k, n);
  if (statHits() !== H.hits.length) fail(label + ': the chart\'s hit count', statHits());
  if (!HT().querySelector('.hits-figure canvas') || !HT().querySelector('.hits-chart canvas')) fail(label + ': a canvas missing');
  return row;
}

// ---- the CODTV demo
{
  const name = ARGS.codtv || 'damage/demo0014.dm_1';
  const o = await openDemo(name);
  if (!o.ok) fail('CODTV demo not opened');
  else {
    const d = cod4.replay.d;
    await openHits();
    out.rows.codtv = checkDemo('CODTV', d);
    // exact: the groups from the hit locations; the hits = the CODTV hits counted (live) - their damage = the Scoreboard's DMG
    const exactBad = d.hits.hits.filter(h => h.exact).filter(h => {
      const want = { helmet: 'HEAD', head: 'HEAD', neck: 'NECK', torso_upper: 'CHEST', torso_lower: 'STOMACH' }[h.loc] || (/arm|hand/.test(h.loc) ? 'ARMS' : /leg|foot/.test(h.loc) ? 'LEGS' : h.loc === 'gun' ? 'GUN' : null);
      return want !== h.group;
    }).length;
    if (exactBad) fail('CODTV: a group that is not its hit location', exactBad);
    const dmg = new Map();
    for (const h of d.codtvDamage) if (!h.team && h.shooter !== h.victim && d.hits.hits.some(x => x.t === h.t && x.shooter === h.shooter && x.victim === h.victim)) dmg.set(h.shooter, (dmg.get(h.shooter) || 0) + h.damage);
    const dmgBad = d.players.filter(p => p.damageRecorded != null && (dmg.get(p.client) || 0) !== p.damageRecorded).map(p => p.cleanName);
    out.rows.codtv.damageVsScoreboard = dmgBad.length ? dmgBad : 'equal';
    if (dmgBad.length) fail('CODTV: the hits\' damage differs from the Scoreboard\'s DMG', dmgBad);
    if (!/"hits":\{"version"/.test(JSON.stringify({ hits: d.hits }))) fail('CODTV: no hits in the export');
    closeDetails();
  }
}

// ---- a stock demo: the table, the filters, the toggle, 5 hits in the 3D view
{
  const name = (ARGS.demos || [])[0];
  const o = await openDemo(name);
  if (!o.ok) fail('stock demo not opened');
  else {
    const d = cod4.replay.d, H = d.hits;
    await openHits();
    out.rows.stock = checkDemo('stock', d);
    // the filters
    const selects = [...HT().querySelectorAll('.hits-bar select')];
    const byLabel = l => selects.find(s => s.closest('label').textContent.startsWith(l));
    const set = async (sel, v) => { sel.value = v; sel.dispatchEvent(new Event('change')); await S(150); };
    const checks = [];
    const shooter = H.hits[0].shooter, weapon = H.hits.find(h => h.weapon).weapon, round = H.hits[H.hits.length >> 1].round, team = H.hits[0].team;
    for (const [label, v, pass] of [['Player', String(shooter), h => h.shooter === shooter], ['Weapon', weapon, h => h.weapon === weapon],
      ['Round', String(round), h => h.round === round], ['Team', team, h => h.team === team]]) {
      const sel = byLabel(label);
      if (!sel) { fail('no ' + label + ' filter'); continue; }
      await set(sel, v);
      const want = H.hits.filter(pass).length, T = table();
      checks.push(label + ' ' + T.total + '/' + want + ' chart ' + statHits());
      if (T.total !== want || statHits() !== want) fail('filter ' + label, { table: T.total, chart: statHits(), want });
      await set(sel, '');
    }
    out.rows.filters = checks.join('; ');
    // the Head / Chest toggle: the chart's median is the data's of the target (head and chest may round to the same value)
    const med = () => { const b = [...HT().querySelectorAll('.hits-stats div')].find(x => /median/.test(x.textContent)); return b ? b.querySelector('b').textContent : null; };
    const want = key => { const v = H.hits.filter(h => h[key]).map(h => Math.hypot(...h[key])).sort((a, b) => a - b); return v[v.length >> 1].toFixed(1) + '°'; };
    const mHead = med();
    [...HT().querySelectorAll('.hits-head .mseg button')].find(b => b.textContent === 'Chest').click(); await S(150);
    const mChest = med(), on = HT().querySelector('.hits-head .mseg button.on');
    out.rows.toggle = { head: mHead, chest: mChest, want: [want('aimHead'), want('aimChest')], on: on && on.textContent };
    if (!on || on.textContent !== 'Chest' || mHead !== want('aimHead') || mChest !== want('aimChest')) fail('the Head / Chest toggle', out.rows.toggle);
    closeDetails();
    // 5 hits in the 3D view: the shooter's first-person view at the hit, the victim's animated head bone on the screen
    await to3d();
    const R = cod4.replay, v = R.views['3d'];
    // (hits whose victim the 3D view shows at that moment: a victim outside the recorder's snapshot then has no place there)
    const cands = H.hits.filter(h => h.aimHead && h.dist > 300 && h.stance === 'stand' && R.match.sampleAt(h.victim, h.t) && R.match.sampleAt(h.shooter, h.t));
    const picks = cands.filter((h, i, a) => i % Math.max(1, Math.floor(a.length / 5)) === 0).slice(0, 5);
    const rows = [];
    for (const h of picks) {
      if (R.focus !== h.shooter) R.setFocus(h.shooter);
      v.setMode('fp');
      R.seek(h.t); await S(400);
      R.pb.seek(h.t, 1); v.draw(h.t); v.t = h.t; v.renderFrame(0, 0, true);
      const it = v.actors.items.get(h.victim), ch = it && it.char;
      if (!ch || !it.visible) { rows.push({ t: h.t, note: 'victim not shown' }); continue; }
      ch.updateWorld();
      const bone = ch.byName.get('j_head');
      const P = new v.camera.position.constructor().setFromMatrixPosition(bone.matrixWorld);
      const cam = v.camera, fwd = cam.getWorldDirection(new v.camera.position.constructor());
      const right = new v.camera.position.constructor().crossVectors(fwd, cam.up).normalize(), up = new v.camera.position.constructor().crossVectors(right, fwd).normalize();
      const dir = P.clone().sub(cam.position);
      const dy = Math.atan2(dir.dot(right), dir.dot(fwd)) * 180 / Math.PI, dp = Math.atan2(dir.dot(up), dir.dot(fwd)) * 180 / Math.PI;
      const diff = Math.hypot(dy - h.aimHead[0], dp - h.aimHead[1]);
      rows.push({ t: h.t, shooter: h.shooter, victim: h.victim, chart: h.aimHead, view3d: [+dy.toFixed(2), +dp.toFixed(2)], diff: +diff.toFixed(2), dist: h.dist, lag: H.lag[h.shooter] });
    }
    out.rows.view3d = rows;
    const diffs = rows.filter(r => r.diff != null).map(r => r.diff).sort((a, b) => a - b);
    if (diffs.length < 3) fail('3D check: fewer than 3 hits checked', rows);
    else if (diffs[diffs.length >> 1] > 1.5 || diffs[diffs.length - 1] > 4) fail('3D check: the chart and the 3D view differ (median > 1.5° or one > 4°)', diffs);
  }
}

// ---- a demo without hits: the n/a message
{
  const name = ARGS.nohits || 'Match_mp_cluster_jOZum75b.dm_1';
  const o = await openDemo(name);
  if (o.ok) {
    await openHits();
    const b = HT().querySelector('.banner');
    out.rows.noHits = b ? b.textContent.slice(0, 60) : null;
    if (!b || !/n\/a/.test(b.textContent) || HT().querySelector('canvas')) fail('no hits: not the n/a message');
    closeDetails();
  } else out.rows.noHits = 'demo not opened (' + name + ')';
}

// ---- the layout at 1280 px
{
  const f = document.createElement('iframe');
  f.width = 1280; f.height = 800; f.style.cssText = 'position:fixed;left:0;top:0;z-index:99999;border:0';
  f.src = 'index.html?view=2d&demo=demos/' + encodeURIComponent((ARGS.demos || [])[0]);
  document.body.append(f);
  const t0 = performance.now();
  let w = null;
  while (performance.now() - t0 < 90000) { await S(200); try { w = f.contentWindow; if (w.cod4 && w.document.body.classList.contains('loaded')) break; } catch (e) { /* loading */ } }
  try {
    w.document.getElementById('details-btn').click(); await S(300);
    const t1 = performance.now();
    w.document.querySelector('#tabs button[data-tab="hits"]').click();
    while (!w.document.querySelector('#tab-hits canvas') && performance.now() - t1 < 5000) await S(10);
    out.rows.layout1280 = { open: Math.round(performance.now() - t1), over: w.document.documentElement.scrollWidth - w.innerWidth,
      boxOver: (() => { const b = w.document.querySelector('.details-body'); return b ? b.scrollWidth - b.clientWidth : null; })() };
    if (out.rows.layout1280.over > 0 || out.rows.layout1280.boxOver > 0) fail('1280 px: horizontal scroll', out.rows.layout1280);
  } catch (err) { fail('1280 px: ' + err.message); }
  f.remove();
}

out.ok = !out.fails.length;
const r = out.rows;
out.summary = (out.ok ? '' : 'FAILED: ' + out.fails.slice(0, 6).join('; ') + ' | ') + 'CODTV ' + JSON.stringify(r.codtv) + '; stock ' + JSON.stringify(r.stock) +
  '; filters ' + r.filters + '; toggle ' + JSON.stringify(r.toggle) + '; 3D ' + JSON.stringify(r.view3d) + '; no hits ' + JSON.stringify(r.noHits) + '; 1280 px ' + JSON.stringify(r.layout1280);
return JSON.stringify(out);
