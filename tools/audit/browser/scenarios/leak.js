// Memory on demo changes: the demos twice round with forced GCs; the runner counts the live viewer objects afterwards.
const rows = [];
for (let round = 0; round < 2; round++) for (const f of ARGS.demos) {
  await openDemo(f); await to3d(); await S(3000);
  if (window.gc) { window.gc(); await S(400); window.gc(); }
  rows.push(performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1e6) : null);
}
const n = ARGS.demos.length, first = rows.slice(0, n), second = rows.slice(n);
const growth = second[0] != null ? Math.max(...second.map((r, i) => r - first[i])) : null;
return JSON.stringify({ ok: growth == null || growth < 40, rows, growthMB: growth, summary: `heap ${rows.join(' ')} MB (second round at most ${growth} MB above the first)` });
