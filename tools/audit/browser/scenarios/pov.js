// The first-person view against the engine: cg_fov 80 x cg_fovScale 1.125 as the 4:3 screen's horizontal fov, the sights' zoom scaled too,
// the view model on the world's projection with its own near plane, the reload leaving the sights at the player state's pace.
await openDemo(ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'], VM = v.viewmodel, d = R.d, A = d.psAim, out = { problems: [] }, bad = s => out.problems.push(s);
const vert = f => 2 * Math.atan(Math.tan(f * Math.PI / 360) * 0.75) * 180 / Math.PI, near = (a, b) => Math.abs(a - b) < 0.01;
v.setMode('fp'); R.focus = null;
const go = async t => { R.seek(t); R.frame(t); v.renderFrame(0, 0, true); await S(0); return VM.state; };

// the hip: 73.74 degrees vertical; a square pixel at any size
const hip = [...Array(A.t.length).keys()].filter(i => A.ads[i] === 0 && A.ads[i + 40] === 0).map(i => A.t[i + 20]).find(t => d.rounds.some(r => r.kind === 'round' && t > r.start + 3000 && t < r.end));
await go(hip);
if (!near(v.camera.fov, 73.74)) bad('hip fov ' + v.camera.fov);
const e = v.camera.projectionMatrix.elements, c = v.renderer.domElement;
if (Math.abs(e[5] / e[0] / (c.width / c.height) - 1) > 1e-3) bad('pixels not square: ' + e[5] / e[0]);
if (v.camera.near !== 4 || VM.camera.near !== 0.1) bad('near planes ' + v.camera.near + ' ' + VM.camera.near);

// full sights: the weapon's zoom x 1.125, on the view model too
out.zoom = {};
for (let i = 1; i < A.t.length; i += 7) {
  if (A.ads[i] !== 1 || A.ads[i - 1] !== 1 || A.ads[i + 1] !== 1) continue;
  const st = await go(A.t[i]); if (!st) continue;
  const P = st.entry && st.entry.params, w = String(st.weapon).replace(/_mp$/, '');
  if (!P || !P.adsZoomFov || st.ads !== 1 || out.zoom[w]) continue;
  out.zoom[w] = +v.camera.fov.toFixed(2);
  if (!near(v.camera.fov, vert(P.adsZoomFov * 1.125))) bad(w + ': fov ' + v.camera.fov + ' for zoom ' + P.adsZoomFov);
  if (VM.shown && VM.camera.fov !== v.camera.fov) bad(w + ': the view model has its own fov');
  if (Object.keys(out.zoom).length >= 4) break;
}
if (!Object.keys(out.zoom).length) bad('no full ADS found');

// the fraction is the player state's, also during an action: the fov never jumps by more than the fraction allows
// (at the time the row is shown at: the recorder's rows stand at their command time, viewanim.js rowTimes)
const RT = VM.anim.rec ? VM.anim.rowTimes() : A.t;
let steps = 0;
for (let i = 1; i + 1 < A.t.length && steps < 400; i++) {
  if (!(A.ads[i] > 0 && A.ads[i] < 1) || A.client[i] !== A.client[i - 1]) continue;
  const st = await go(RT[i]);
  if (st && st.recorder && Math.abs(st.ads - A.ads[i]) > 1e-3) bad('fraction at ' + RT[i] + ': ' + st.ads + ' for ' + A.ads[i]);
  steps++;
}
out.ok = !out.problems.length;
out.summary = `hip 73.74, zoom ${JSON.stringify(out.zoom)}, ${steps} transition frames` + (out.problems.length ? ': ' + out.problems.slice(0, 5).join('; ') : '');
return JSON.stringify(out);
