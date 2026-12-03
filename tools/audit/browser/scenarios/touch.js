// 2D map: one finger pans, two pinch.
await openDemo(ARGS.demos[0]);
document.querySelector('#view-toggle [data-view="2d"]').click(); await S(800);
const R = cod4.replay, r = R.views['2d'].renderer || R.views['2d'].r, out = { problems: [] }, bad = s => out.problems.push(s);
await realInput({ touch: [[600, 400]] }, { touch: [[660, 430]] }, { touch: [[700, 460]] }, { touch: [] }); await S(200);
if (r.pan.x !== 100 || r.pan.y !== 60) bad('pan ' + JSON.stringify(r.pan));
const z0 = r.zoom;
await realInput({ touch: [[600, 400], [700, 400]] }, { touch: [[570, 400], [730, 400]] }, { touch: [[540, 400], [760, 400]] }, { touch: [] }); await S(200);
out.zoom = +r.zoom.toFixed(2);
if (Math.abs(r.zoom / z0 - 2.2) > 0.01) bad('zoom ' + r.zoom);
// 3D free camera: two fingers fly forward
await to3d();
const v = R.views['3d'];
v.setMode('free'); await S(300);
const p0 = v.camera.position.clone();
await realInput({ touch: [[600, 400], [700, 400]] }, { touch: [[500, 400], [800, 400]] }, { touch: [] }); await S(300);
out.flown = Math.round(v.camera.position.distanceTo(p0));
if (out.flown < 10) bad('free camera ' + out.flown);
out.ok = !out.problems.length;
out.summary = `pan, pinch to ${out.zoom}, free camera flew ${out.flown} units` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
