// Cursor hints (text and icon), the mantle hint, the flinch when hit, the camera bob (only without Promod), the intermission
// camera and hurt triggers in 2D and 3D, the sound hint of a page without a click.
await openDemo(ARGS.demos[1] || ARGS.demos[0]);
const R = cod4.replay, d = R.d, H = d.psHud, out = { problems: [] }, bad = s => { if (out.problems.length < 12) out.problems.push(s); };
if (R.pb.playing) R.pb.toggle();
// the sound hint, before any click (the suite runs without a user gesture)
await to3d();
const v = R.views['3d'];
for (let i = 0; i < 150 && !v.sound; i++) await S(100);
out.activated = navigator.userActivation ? navigator.userActivation.hasBeenActive : null;
if (out.activated === false && v.soundHint.hidden) bad('no sound hint before the first click');
if (out.activated === false) {
  const r = v.soundHint.getBoundingClientRect();
  await realInput({ move: [r.left + 5, r.top + 5] }, { down: [r.left + 5, r.top + 5] }, { up: [r.left + 5, r.top + 5] }); await S(400);
  if (!v.soundHint.hidden) bad('the sound hint stays after a click');
}
for (let i = 0; i < 100 && !(v.hud.txt && v.viewmodel.anim); i++) await S(100);
// hints
const seen = {};
for (let i = 0; i < H.t.length; i++) if (H.hint[i]) { const k = H.hint[i] + ':' + (H.hintString[i] >= 0 ? 's' : '-'); if (!(k in seen)) seen[k] = i; }
out.hints = Object.keys(seen);
// a hint's text: the use string of the trigger (CG_GetUseString), with the key
out.useTexts = [...new Set(H.hintString.filter(x => x >= 0))].map(x => v.hud.txt.localize(v.hud.csAt(C4.constants.CS.HINT_STRINGS + x, H.t[H.t.length - 1]) + '\x15F'));
if (!out.useTexts.length || out.useTexts.some(s => !s || /^[A-Z]+_[A-Z0-9_]+$/.test(s))) bad('use strings ' + JSON.stringify(out.useTexts));
const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
const g = c.getContext('2d', { willReadFrequently: true });
const belowCentre = () => { const a = g.getImageData(240, 360 + 40, 800, 160).data; let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > 60) n++; return n; };
v.setMode('fp');
const row = Object.values(seen)[0];
if (row == null) bad('no cursor hint in the demo');
else {
  const t = H.t[row] + 5, cl = H.client[row];
  R.focus = cl; R.seek(t); R.frame(t); await S(400); v.renderFrame(0, 0, true);
  g.clearRect(0, 0, 1280, 720); v.drawHud(g, 1280, 720, cl, false);
  out.hintPixels = belowCentre();
  if (out.hintPixels < 50) bad('hint not drawn: ' + out.hintPixels);
}
const mantle = H.t.findIndex((x, i) => H.mantle[i] & 8);
out.mantleRows = H.mantle.filter(x => x & 8).length;
if (mantle >= 0) {
  const t = H.t[mantle] + 5, cl = H.client[mantle];
  R.focus = cl; R.seek(t); R.frame(t); await S(300); v.renderFrame(0, 0, true);
  g.clearRect(0, 0, 1280, 720); v.drawHud(g, 1280, 720, cl, false);
  if (belowCentre() < 50) bad('mantle hint not drawn');
}
// flinch
const A = v.viewmodel.anim, cl = H.client[Math.floor(H.t.length / 2)], L = A.hitsOf(cl);
out.hits = L.t.length;
if (!L.t.length) bad('no hits of the recorder');
else {
  const t0 = L.t[Math.floor(L.t.length / 2)], k = dt => A.damageKick(cl, t0 + dt, n => v.viewmodel.entry(n));
  const a = k(100), b = k(499), z = k(600);
  out.kick = a && a.map(x => +x.toFixed(2));
  if (!a || Math.hypot(a[0], a[1]) < 1) bad('flinch at its peak: ' + a);
  if (b && Math.hypot(b[0], b[1]) > 0.3) bad('flinch not back: ' + b);
  if (z) bad('flinch after 500 ms');
  // through the camera
  R.focus = cl; R.seek(t0 + 100); await S(300);
  const tg = v.cameraTarget();
  if (tg.target && !(Math.abs(tg.target.pitch - R.match.sampleAt(cl, v.t).pitch) > 0.01 || tg.target.roll)) bad('flinch not on the camera');
}
// bob: none on Promod, some on a stock server
const P = (await import('./js/view3d/viewmodel.js')).isPromod(R.match), s = R.match.sampleAt(cl, H.t[Math.floor(H.t.length / 2)]);
out.promod = P;
if (s && A.viewBob(cl, H.t[Math.floor(H.t.length / 2)], s, 0) !== null) bad('bob with bg_bobMax 0');
// a running moment of the recorder with bg_bobMax 8
const W = A.rec.W; let run = -1;
for (let i = 100; i < W.t.length; i += 7) if (W.client[i] === cl && Math.hypot(W.vx[i], W.vy[i]) > 170 && W.ground[i] !== 1023) { run = i; break; }
if (run >= 0) { const sr = R.match.sampleAt(cl, W.t[run]); const b = sr && A.viewBob(cl, W.t[run] + 10, sr, 8); out.bob = b && [+b.up.toFixed(2), +b.right.toFixed(2)]; if (b && (Math.abs(b.up) > 8 || Math.abs(b.right) > 8)) bad('bob over bg_bobMax'); }
// layers
document.querySelector('#view-toggle [data-view="2d"]').click(); await S(800);
const v2 = R.views['2d'], px = () => { const cv = v2.renderer.canvas; return cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; };
R.opts.mapCams = false; R.opts.hurt = false; R.invalidate(); await S(300);
const a0 = px();
R.opts.mapCams = true; R.invalidate(); await S(900); R.invalidate(); await S(300);
const b0 = px();
let diff = 0; for (let i = 0; i < a0.length; i += 4) if (a0[i] !== b0[i]) diff++;
out.camPixels = diff;
if (diff < 30) bad('intermission camera not in 2D: ' + diff);
out.hurtBoxes = v2.mapEnts && v2.mapEnts.hurt ? v2.mapEnts.hurt.length : null;
// a map with a hurt trigger (mp_strike: the kill plane under the map)
const hs = (await (await fetch('maps3d/mp_strike/entities.json')).json()).hurt || [];
out.strikeHurt = hs.length;
if (!hs.length || hs[0].maxs[0] <= hs[0].mins[0]) bad('mp_strike hurt triggers ' + JSON.stringify(hs).slice(0, 80));
R.opts.mapCams = false;
await to3d();
const mm = v.mapMarks;
if (!mm) bad('no map marks');
else {
  out.marks3d = [mm.cams.children.length, mm.hurt.children.length / 2];
  if (!mm.cams.children.length) bad('no intermission camera in 3D');
  R.opts.hurt = true; R.opts.mapCams = true; R.invalidate(); await S(300);
  if (!mm.hurt.visible || !mm.cams.visible) bad('3D layers not on');
  R.opts.hurt = false; R.opts.mapCams = false; R.invalidate();
}
out.ok = !out.problems.length;
out.summary = `hints ${out.hints} (${out.hintPixels} px) ${JSON.stringify(out.useTexts)}, mantle rows ${out.mantleRows}, ${out.hits} hits, kick ${out.kick}, promod ${out.promod}, bob ${out.bob}, intermission ${out.camPixels} px, hurt ${out.hurtBoxes} here, ${out.strikeHurt} on strike` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
