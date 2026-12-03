// Files that are no (whole) demos, through the file input: a message on the page, never a hang, and a good demo opens after.
const real = await demoBytes(ARGS.demos[0]);
const rnd = n => { const a = new Uint8Array(n); let x = 12345; for (let i = 0; i < n; i++) { x = (x * 1103515245 + 12345) >>> 0; a[i] = x >>> 24; } return a; };
const cases = [['empty.dm_1', new Uint8Array(0)], ['random.dm_1', rnd(200000)], ['truncated-30pct.dm_1', real.slice(0, Math.floor(real.length * 0.3))],
  ['truncated-header.dm_1', real.slice(0, 40)], ['notes.txt', new TextEncoder().encode('not a demo at all\n')]];
const out = { cases: [] };
const state = () => ({ error: !document.getElementById('error').hidden ? document.getElementById('error').textContent.slice(0, 120) : null,
  loaded: document.body.classList.contains('loaded'), progress: !document.getElementById('progress').hidden });
for (const [name, bytes] of cases) {
  const inp = document.getElementById('file-input'), dt = new DataTransfer();
  dt.items.add(new File([bytes], name)); inp.files = dt.files;
  const t0 = performance.now();
  inp.dispatchEvent(new Event('change', { bubbles: true }));
  let st;
  while (performance.now() - t0 < 30000) { await S(300); st = state(); if (st.error || (!st.progress && performance.now() - t0 > 2000)) break; }
  out.cases.push({ name, ms: Math.round(performance.now() - t0), ...st, handled: !!(st.error || st.loaded) && !st.progress });
}
const after = await openDemo(ARGS.demos[0]);
out.ok = out.cases.every(c => c.handled) && after.ok;
out.summary = out.cases.map(c => c.name + ': ' + (c.error ? 'message' : c.loaded ? 'opened' : 'NOT HANDLED')).join(', ') + '; good demo after: ' + after.ok;
return JSON.stringify(out);
