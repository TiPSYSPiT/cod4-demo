// The first-person HUD's server elements: the fonts and strings loaded, at a moment with each kind of element pixels drawn
// and no reference left unresolved; the objectives in the data.
await openDemo(ARGS.demos[1] || ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'], d = R.d, H = d.psHud, E = H.elems, HE = C4.delta.HUD_INDEX, hud = v.hud;
for (let i = 0; i < 100 && !hud.txt; i++) await S(100);
const out = { problems: [] }, bad = s => { if (out.problems.length < 10) out.problems.push(s); };
if (!hud.txt) bad('no fonts');
v.setMode('fp');
const seen = {}; let last = -1;
for (let i = 0; i < H.t.length; i += 5) {
  if (H.t[i] < 60000) continue;                  // (past the start: a player to show)
  if (H.ref[i] === last) continue;
  last = H.ref[i];
  for (let k = E.start[last]; k < E.start[last + 1]; k++) { const b = E.ids[k] * E.stride, ty = E.data[b + HE.type]; if ((E.data[b + HE['color.rgba']] >>> 24) && !(ty in seen)) seen[ty] = [H.t[i] + 200, H.client[i]]; }
}
out.types = Object.keys(seen);
for (const need of ['1', '2', '6', '7']) if (!(need in seen)) bad('no element of type ' + need);
const c = document.createElement('canvas'); c.width = 1280; c.height = 720;
const g = c.getContext('2d', { willReadFrequently: true });
const painted = () => { g.clearRect(0, 0, 1280, 720); v.drawHud(g, 1280, 720, R.focus, false); const a = g.getImageData(0, 0, 1280, 720).data; let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i] > 40) n++; return n; };
out.pixels = {};
for (const [ty, [t, cl]] of Object.entries(seen)) {
  R.focus = cl; R.seek(t); R.frame(t); await S(250); v.renderFrame(0, 0, true);
  out.pixels[ty] = painted();
  if (out.pixels[ty] < 300) bad('type ' + ty + ': ' + out.pixels[ty] + ' pixels');
}
// every text reference of the elements resolves (a raw REFERENCE on the screen is a missing string)
const T = hud.txt, refs = new Set();
for (let i = 0; i < E.data.length / E.stride; i++) for (const f of ['text', 'label']) {
  const n = E.data[i * E.stride + HE[f]];
  const s = n ? E.cs.init[C4.constants.CS.LOCALIZED + n] : null;
  if (s && !refs.has(s)) { refs.add(s); if (/^[A-Z]+_[A-Z0-9_]+$/.test(T.localize(s))) bad('unresolved ' + s); }
}
out.refs = refs.size;
out.objectiveStates = H.objs.length;
if (!H.objs.some(l => l.length)) bad('no objectives');
out.ok = !out.problems.length;
out.summary = `element types ${out.types.join(' ')}, ${out.refs} strings, ${out.objectiveStates} objective states` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
