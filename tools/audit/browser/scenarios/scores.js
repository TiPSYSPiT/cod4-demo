// The Tab scoreboard: shown only while Tab is held, in 2D and 3D.
await openDemo(ARGS.demos[0]);
const R = cod4.replay, d = R.d, rs = d.rounds.filter(r => r.kind === 'round'), out = { problems: [] }, bad = s => out.problems.push(s);
const tab = type => window.dispatchEvent(new KeyboardEvent(type, { code: 'Tab', key: 'Tab', bubbles: true, cancelable: true }));
const cv = () => document.querySelector('.scores-canvas');
const paint = () => { const c = cv(), a = c.getContext('2d').getImageData(c.width / 2 - 100, c.height / 2 - 150, 200, 300).data; let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i]) n++; return n; };
if (!d.scoreboards.length) bad('no scoreboards in the demo');
R.seek(rs[Math.floor(rs.length / 2)].start + 20000); await S(400);
for (const view of ['2d', '3d']) {
  if (view === '3d') await to3d(); else { document.querySelector('#view-toggle [data-view="2d"]').click(); await S(600); }
  if (!cv().hidden) bad(view + ': shown without Tab');
  tab('keydown'); await S(300);
  if (cv().hidden || paint() < 500) bad(view + ': not drawn');
  tab('keyup'); await S(100);
  if (!cv().hidden) bad(view + ': stays after Tab');
}
out.boards = d.scoreboards.length;
out.ok = !out.problems.length;
out.summary = `${out.boards} scoreboards in the demo` + (out.problems.length ? ': ' + out.problems.join('; ') : ', shown only with Tab in 2D and 3D');
return JSON.stringify(out);
