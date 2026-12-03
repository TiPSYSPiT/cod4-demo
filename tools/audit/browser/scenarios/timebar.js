// The round labels (apart, inside the bar, a click jumps and lights the round) and the fullscreen player bar by real input.
// Fullscreen needs the window's focus; without it (headless Firefox) only the browser's switch is emulated (mode 'emulated').
const out = { problems: [] }, bad = s => { if (out.problems.length < 12) out.problems.push(s); };
await openDemo(ARGS.demos[0]);
const R = cod4.replay, T = R.timeline;
if (R.pb.playing) R.pb.toggle();
const nodes = () => [...T.lane.querySelectorAll('.tl-mark')], bar = document.getElementById('controls');
const boxes = nodes().map(n => n.getBoundingClientRect()).sort((a, b) => a.left - b.left);
out.labels = boxes.length;
if (boxes.length < 5) bad('labels ' + boxes.length);
boxes.forEach((b, i) => { if (i && b.left < boxes[i - 1].right) bad('labels touch'); if (b.bottom > bar.getBoundingClientRect().bottom) bad('label below the bar'); });
const n = nodes()[Math.floor(nodes().length / 2)], r = n.getBoundingClientRect();
n.dispatchEvent(new MouseEvent('click', { clientX: r.left + r.width / 2, clientY: r.top + 3, bubbles: true })); await S(500);
const cur = document.querySelector('.tl-mark.current');
if (!cur || cur.textContent !== n.textContent) bad('the clicked round is not lit: ' + (cur && cur.textContent) + ' / ' + n.textContent);
// fullscreen
await to3d();
const st = document.getElementById('viewport');
out.mode = document.hasFocus() ? 'real' : 'emulated';
if (out.mode === 'emulated') {
  let curEl = null;
  const flip = el => { curEl = el; document.dispatchEvent(new Event('fullscreenchange')); };
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => curEl });
  st.requestFullscreen = () => { flip(st); return Promise.resolve(); };
  document.exitFullscreen = () => { flip(null); return Promise.resolve(); };
}
const shown = () => st.classList.contains('fs-ui'), idle = () => st.classList.contains('fs-idle');
await realInput({ move: [400, 300] }, { key: 'f' }); await S(900);
if (document.fullscreenElement !== st) bad('F: not in fullscreen (focus ' + document.hasFocus() + ')');
else {
  const H = innerHeight, W = innerWidth;
  out.size = [W, H];
  if (shown()) bad('bar shown at the start');
  await realInput({ move: [W / 2, H / 2] }); await S(400);
  if (shown()) bad('bar shown by a move over the view');
  await realInput({ move: [W / 2, H - 4] }); await S(500);
  if (!shown()) bad('bar not in at the bottom');
  await S(2600);
  if (!shown()) bad('bar gone while the mouse is at the bottom');
  await realInput({ move: [W / 2, H / 2] }); await S(2500);
  if (shown()) bad('bar stays after leaving');
  await S(600);
  if (!idle()) bad('cursor not idle');
  await realInput({ key: 'ArrowRight' }); await S(300);
  if (!shown()) bad('a seek does not show the bar');
  await realInput({ key: 'f' }); await S(700);
  if (document.fullscreenElement || st.classList.contains('fs') || shown() || idle()) bad('state left after fullscreen');
}
out.ok = !out.problems.length;
out.summary = `${out.labels} labels, ${out.mode} fullscreen` + (out.problems.length ? ': ' + out.problems.join('; ') : ', all checks');
return JSON.stringify(out);
