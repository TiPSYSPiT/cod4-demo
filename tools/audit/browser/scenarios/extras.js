// Dropped weapons in 2D, the rules in Match info, the ping in the stats popup, the faction icons, the 3D switches, the HUD's
// messages (the kill feed: the same window in every camera).
await openDemo(ARGS.demos[1] || ARGS.demos[0]);
const R = cod4.replay, d = R.d, out = { problems: [] }, bad = s => { if (out.problems.length < 12) out.problems.push(s); };
if (R.pb.playing) R.pb.toggle();
const rs = d.rounds.filter(r => r.kind === 'round');
// the rules
[...document.querySelectorAll('.rail button')].find(b => /info/i.test(b.title + b.getAttribute('aria-label'))).click(); await S(300);
out.rules = [...document.querySelectorAll('.ov-item')].map(n => n.textContent.replace(/\s+/g, ' ').trim()).filter(s => /Friendly|Round time|Score limit|Bomb timer/.test(s));
if (out.rules.length < 3) bad('rules: ' + JSON.stringify(out.rules));
[...document.querySelectorAll('.rail button')].find(b => /info/i.test(b.title + b.getAttribute('aria-label'))).click(); await S(200);
// the faction icons follow the sides
const k = rs[Math.floor(rs.length / 2)].start + 20000;
R.seek(k); await S(500);
const icons = () => [...document.querySelectorAll('.rp-card .faction-icon')].map(n => n.title);
out.faction = icons();
if (out.faction.length !== 2 || out.faction[0] === out.faction[1]) bad('faction icons ' + out.faction);
for (const n of document.querySelectorAll('.faction-icon')) if (!n.complete || !n.naturalWidth) bad('faction image not loaded');
if (d.halftimes && d.halftimes.length) {
  const after = rs.find(r => r.start > d.halftimes[0]);
  if (after) { R.seek(after.start + 20000); await S(500); if (icons()[0] === out.faction[0]) bad('the icons do not swap at half time'); }
}
// the ping
const cl = d.players.find(p => d.scoreboardTrack && d.scoreboardTrack[p.client]);
if (!cl) bad('no ping track');
else {
  C4.mapStats.open(document.querySelector('.rp-rows .rp-row'), cl.client, R.statsCtx);
  await S(300);
  out.ping = (document.querySelector('.stats-spark') ? 'sparkline' : 'none');
  C4.mapStats.close();
}
// dropped weapons in 2D: the layer on, an item on the ground, pixels change
document.querySelector('#view-toggle [data-view="2d"]').click(); await S(800);
const v2 = R.views['2d'], it = d.items.find(x => x.t1 - x.t0 > 8000);
if (!it) bad('no dropped weapon');
else {
  const shot = () => { const c = v2.renderer.canvas; return c.getContext('2d').getImageData(0, 0, c.width, c.height).data; };
  R.seek(it.t0 + 5000); await S(500);
  R.opts.items = false; R.invalidate(); await S(300);
  const a = shot();
  R.opts.items = true; R.invalidate(); await S(400);
  const b = shot();
  let diff = 0; for (let i = 0; i < a.length; i += 4) if (a[i] !== b[i] || a[i + 1] !== b[i + 1]) diff++;
  out.itemPixels = diff;
  if (diff < 10) bad('dropped weapon not drawn: ' + diff);
  R.opts.items = false;
}
// the switches
await to3d();
const v = R.views['3d'];
for (let i = 0; i < 200 && !v.fx; i++) await S(100);
v.setItems(false); v.setCasings(false);
if (v.worldWeapons.enabled || v.fx.casings !== false) bad('switches off');
v.setItems(true); v.setCasings(true);
if (!v.worldWeapons.enabled || v.fx.casings === false) bad('switches on');
if (!v.itemsBox.checked || !v.casingsBox.checked) bad('switch boxes');
// the kill feed in first person
const kill = d.kills.find(x => x.attacker < 64 && x.attacker !== x.victim && x.t > rs[1].start);
v.setMode('fp'); R.focus = kill.attacker; R.seek(kill.t + 1000); await S(600); v.renderFrame(0, 0, true);
const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
const g = c.getContext('2d', { willReadFrequently: true });
v.feed.draw(g, kill.t + 1000, { h: 720, pov: kill.attacker, assets: v.feedAssets });
const px = g.getImageData(0, 720 - 160, 400, 100).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 80) n++;
out.feedPixels = n;
if (n < 100) bad('no obituary lower left: ' + n);
v.setMode('orbit'); await S(300); v.renderFrame(0, 0, true);
out.ok = !out.problems.length;
out.summary = `${out.rules.length} rules, factions ${out.faction}, ping ${out.ping}, dropped weapon ${out.itemPixels} px, obituary ${out.feedPixels} px` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
