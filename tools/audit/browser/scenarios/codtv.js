// CODTV bullet damage (collect.js codtvPlayerHit, events.js "damage", actors.js projectHitDamage): a CODTV demo
// (ARGS.codtv, default damage/demo0014.dm_1) - one damage event per hit, a click on one jumps 2 s before it, the 3D overlay
// ("Hit damage": the watched shooter's hits over the victim, a cross on the impact) shows the event list's damage and body part
// at the same time, after seeks back and forth and during 4x playback only hits of the last 2.5 s; the option off / on, kept
// in the page's storage, Reset to defaults; and the stock demos (ARGS.demos): no CODTV hit, no damage event, no overlay.
const out = { rows: [], fails: [] };
const fail = (what, v) => { out.fails.push(what + (v === undefined ? '' : ': ' + JSON.stringify(v))); };
const visible = sel => [...document.querySelectorAll(sel)].filter(n => n.style.display !== 'none');
const LIFE = 2500;
/** one live 3D frame at t (not frame3d: that is the export's path, which leaves the labels and this overlay out) */
/** focus a player (R.setFocus toggles: the same player again would clear it) */
const focusOn = cl => { if (cod4.replay.focus !== cl) cod4.replay.setFocus(cl); };
const frameOverlay = t => { const R = cod4.replay, v = R.views['3d']; R.pb.seek(t, 1); v.draw(t); v.t = t; v.renderFrame(0, 0, true); };

// ---- the CODTV demo
const cname = ARGS.codtv || 'damage/demo0014.dm_1';
let o = await openDemo(cname);
if (!o.ok) fail('CODTV demo not opened');
else {
  const R = cod4.replay, d = R.d, hits = d.codtvDamage || [], ev = d.events.filter(e => e.type === 'damage');
  const row = { name: cname, hits: hits.length, events: ev.length };
  out.rows.push(row);
  if (!hits.length) fail('no CODTV hits');
  if (ev.length !== hits.length) fail('damage events != hits', [ev.length, hits.length]);
  const label = h => (h.hitloc ? h.damage + ' ' + h.hitloc : String(h.damage));
  for (const e of ev.slice(0, 20)) if (!e.text.includes(e.damage + (e.hitloc ? ' ' + e.hitloc : '')) || !e.text.includes('damage done')) fail('event text', e.text);
  // the Events tab: the damage rows, a click on one -> 2 s before it
  document.getElementById('details-btn').click(); await S(300);
  document.querySelector('#tabs button[data-tab="events"]').click(); await S(600);
  const rows = [...document.querySelectorAll('#tab-events .clickable')].filter(r => /damage done/.test(r.textContent));
  row.eventRows = rows.length;
  if (!rows.length) fail('no damage row in the Events tab');
  else {
    const target = ev.find(e => rows[0].textContent.includes(e.text.slice(0, 40))) || ev[0];
    rows[0].click(); await S(500);
    row.clickSeek = Math.round(R.pb.t - target.t);
    if (Math.abs(R.pb.t - Math.max(0, target.t - 2000)) > 600) fail('click on a damage event did not seek 2 s before it', [R.pb.t, target.t]);
    if (!document.getElementById('details').hidden) fail('details overlay still open after the click');
  }
  // the 3D overlay at 5 hits: a free camera on the shot line looking at the impact (250 units before it, else at the
  // shooter's eye), the frame of the hit + 300 ms; a hit whose impact no placement shows (a wall in between, a camera
  // pushed out of a wall) gives its place to the next one
  row.load3d = await to3d();
  const v = R.views['3d'];
  const checkAt = (t, shooter) => {
    // the overlay's texts and crosses against the hits the event list has for this shooter in the 2.5 s before t
    frameOverlay(t);
    const texts = visible('.p3-dmg').map(n => n.textContent), crosses = visible('.p3-hit').length;
    const expect = hits.filter(h => h.shooter === shooter && h.t <= R.pb.t && R.pb.t - h.t < LIFE).map(label);
    const stray = texts.filter(x => !expect.includes(x));
    return { texts, crosses, expect, stray };
  };
  const seen = h => { const p = new v.camera.position.constructor(h.x, h.y, h.z).project(v.camera); return p.z < 1 && Math.abs(p.x) < 0.9 && Math.abs(p.y) < 0.9; };
  const place = (h, s, near) => {
    const ex = s.x, ey = s.y, ez = s.z + 60, dx = h.x - ex, dy = h.y - ey, dz = h.z - ez, len = Math.hypot(dx, dy, dz) || 1;
    const back = near ? Math.min(250, len * 0.8) / len : 1.15;
    v.cams.place(h.x - dx * back, h.y - dy * back, h.z - dz * back + 4, Math.atan2(dy, dx) * 180 / Math.PI, -Math.atan2(dz, Math.hypot(dx, dy)) * 180 / Math.PI);
  };
  row.checks = []; row.skipped = 0;
  for (const f of [0, 0.2, 0.4, 0.6, 0.8]) {
    let h = null;
    for (let i = Math.floor(f * (hits.length - 1)); i < hits.length && !h; i++) {
      const c = hits[i], s = R.match.sampleAt(c.shooter, c.t);
      if (!s) continue;
      focusOn(c.shooter); v.setMode('free');
      for (const near of [true, false]) {
        place(c, s, near); R.seek(c.t + 300); await S(250); frameOverlay(R.pb.t);
        if (seen(c)) { h = c; break; }
      }
      if (!h) row.skipped++;
    }
    if (!h) continue;
    const c = checkAt(R.pb.t, h.shooter);
    row.checks.push({ t: h.t, hit: label(h), shown: c.texts, crosses: c.crosses });
    if (!c.texts.includes(label(h))) fail('overlay does not show the hit', { t: h.t, hit: label(h), shown: c.texts });
    if (c.stray.length) fail('overlay shows hits the event list has not', c.stray);
    if (!c.crosses) fail('no impact cross', h.t);
  }
  if (row.checks.length < 5) fail('overlay checks', row.checks.length);
  const picks = row.checks.map(c => hits.find(h => h.t === c.t));
  while (picks.length < 3) picks.push(hits[Math.floor(hits.length / 2)]);
  // seeks back and forth and 4x playback: only hits of the last 2.5 s
  const sh = picks[2].shooter;
  focusOn(sh); v.setMode('follow');
  let scrubBad = 0, scrubN = 0;
  for (let k = 0; k < 40; k++) {
    const t = hits[(k * 7919) % hits.length].t + (k % 2 ? 800 : -400);
    R.seek(t); await S(30);
    const c = checkAt(R.pb.t, sh); scrubN++;
    if (c.stray.length) scrubBad++;
  }
  row.scrub = scrubN + ' seeks, ' + scrubBad + ' wrong';
  if (scrubBad) fail('overlay wrong after seeks', scrubBad);
  R.seek(picks[2].t - 3000);
  R.pb.speed = 4;
  if (!R.pb.playing) R.pb.toggle();
  let frames = 0, bad = 0;
  const t1 = performance.now();
  while (performance.now() - t1 < 4000) {
    await new Promise(r => requestAnimationFrame(r));
    const texts = visible('.p3-dmg').map(n => n.textContent);
    const expect = hits.filter(h => h.shooter === (R.focus != null ? R.focus : R.match.followedAt(R.pb.t)) && h.t <= R.pb.t + 50 && R.pb.t - h.t < LIFE + 100).map(label);
    frames++; if (texts.some(x => !expect.includes(x))) bad++;
  }
  if (R.pb.playing) R.pb.toggle();
  R.pb.speed = 1;
  row.play4x = frames + ' frames, ' + bad + ' wrong';
  if (bad) fail('overlay wrong during 4x playback', bad);
  // the option: off hides everything, remembered; Reset to defaults turns it on again
  R.seek(picks[2].t + 300); await S(100);
  v.setHitDamage(false, true);
  frameOverlay(R.pb.t);
  row.offNodes = visible('.p3-dmg').length + visible('.p3-hit').length;
  if (row.offNodes) fail('overlay drawn with the option off', row.offNodes);
  row.stored = localStorage.getItem('cod4demo.hitDamage');
  if (row.stored !== 'off') fail('option not stored', row.stored);
  if (v.hitDamageBox.checked) fail('the Display checkbox still on');
  await C4.app.reload3d(); await S(1500);
  const v2 = R.views['3d'];
  if (v2.actors.hitDamage !== false || v2.hitDamageBox.checked) fail('the stored choice not used by a rebuilt 3D view');
  v2.resetDefaults(); await S(300);
  if (v2.actors.hitDamage !== true || !v2.hitDamageBox.checked || localStorage.getItem('cod4demo.hitDamage') != null) fail('Reset to defaults did not turn it on');
  row.reset = v2.actors.hitDamage;
}

// ---- stock demos: nothing of it
for (const name of ARGS.demos || []) {
  o = await openDemo(name);
  const r = { name: name.slice(0, 24), ok: o.ok };
  out.rows.push(r);
  if (!o.ok) { fail('stock demo not opened', name); continue; }
  const d = cod4.replay.d;
  r.hits = (d.codtvDamage || []).length; r.events = d.events.filter(e => e.type === 'damage').length;
  if (r.hits || r.events) fail('CODTV data in a stock demo', r);
  await to3d();
  const R = cod4.replay, rounds = R.d.rounds.filter(x => x.kind === 'round');
  R.seek(rounds[Math.floor(rounds.length / 2)].start + 20000); await S(300);
  frameOverlay(R.pb.t);
  r.overlay = visible('.p3-dmg').length + visible('.p3-hit').length;
  if (r.overlay) fail('overlay nodes in a stock demo', r.overlay);
}
out.ok = !out.fails.length;
out.summary = (out.ok ? '' : 'FAILED: ' + out.fails.slice(0, 6).join('; ') + ' | ') + out.rows.map(r => JSON.stringify(r)).join('; ');
return JSON.stringify(out);
