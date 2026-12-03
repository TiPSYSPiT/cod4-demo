// The deaths' blend (animator.js blendIn): over every kill of the demos, the victim's main joints in world space around the kill - the living
// model before it, his corpse after it - at 10 ms steps: the displacement kill - 10 ms -> kill + 10 ms, the largest
// 10 ms step in the 300 ms after (and, as the reference, in the 300 ms before). The hand-over's class per kill; the
// same times in another order give the same poses.
const JOINTS = ['pelvis', 'j_spine4', 'head', 'j_wrist_le', 'j_wrist_ri', 'j_ankle_le', 'j_ankle_ri'];
const out = { rows: [], demos: [] };
const q = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return +s[Math.min(s.length - 1, Math.floor(p * s.length))].toFixed(2); };
const stats = a => `${q(a, 0.5)} / ${q(a, 0.9)} / ${q(a, 1)}`;
for (const name of ARGS.demos) {
  const o = await openDemo(name);
  if (!o.ok) { out.rows.push({ name, ok: false }); continue; }
  await to3d();
  const R = cod4.replay, v = R.views['3d'], A = v.actors, M = A.M, d = M.d, an = A.animator;
  A.setMode('models');
  await A.loadAnimations();
  // every character model of the demo in memory: a corpse's character is then built in the frame that asks for it
  const names = new Set();
  for (const list of Object.values(d.playerModels || {})) for (const e of list) for (const n of [e.body, ...(e.attach || [])]) if (n && (n.startsWith('body_') || n.startsWith('head_'))) names.add(n);
  await Promise.all([...names].map(n => A.library.load(n).catch(() => null)));
  await S(500);
  const shown = new Set(d.players.map(p => p.client));
  const opts = () => ({ shown, focus: null, hover: null, labels: false, lastKnown: false, tracer: v.fx && v.fx.tracer, scripts: v.scriptModels });
  const kills = d.kills.filter(k => k.victim < 64);
  /** the victim's joints at t: [x, y, z, ...] of the living model or of his newest corpse, with which = 'live' | 'corpse'; null: neither drawn */
  const joints = (k, t) => {
    A.update(t, opts());
    let ch = null, which = null;
    const it = A.items.get(k.victim);
    if (it && it.visible && it.modelShown && it.char && it.char.group.visible) { ch = it.char; which = 'live'; }
    if (t >= k.t || !ch) {
      let best = null;
      for (const c of an.corpsesAt(t)) if (c.cl === k.victim && c.t0 >= k.t - 1500 && (!best || c.t0 > best.t0)) best = c;
      const h = best && A.corpses.get(best.id);
      if (h && h.shown && h.char) { ch = h.char; which = 'corpse'; } else if (t >= k.t) ch = null;
    }
    if (!ch) return null;
    ch.group.updateMatrixWorld(true);
    const p = [];
    for (const n of JOINTS) { const b = ch.byName.get(n); if (!b) return null; const e = b.matrixWorld.elements; p.push(e[12], e[13], e[14]); }
    p.push(ch.group.position.x, ch.group.position.y, ch.group.position.z);       // (the model's origin last)
    p.which = which;
    return p;
  };
  const dist = (a, b) => { let m = 0; for (let i = 0; i < JOINTS.length; i++) m = Math.max(m, Math.hypot(a[3 * i] - b[3 * i], a[3 * i + 1] - b[3 * i + 1], a[3 * i + 2] - b[3 * i + 2])); return m; };
  const rootDist = (a, b) => { const i = JOINTS.length; return Math.hypot(a[3 * i] - b[3 * i], a[3 * i + 1] - b[3 * i + 1], a[3 * i + 2] - b[3 * i + 2]); };
  // cut: easeDeaths off (the controllers cut as in the game); unseen: no victim counts as drawn before his death (no hand-over: must
  // equal the build before); nocorpse: the demo's corpse entities taken away (the simulated corpses)
  const variants = A.easeDeaths === undefined ? ['before', 'nocorpse'] : ['after', 'cut', 'unseen', 'nocorpse'];
  const corpses0 = d.corpses;
  const demo = { name, kills: kills.length, corpses: (d.corpses || []).length, variants: {}, classes: {}, determinism: null };
  for (const variant of variants) {
    if (variant === 'cut') A.easeDeaths = false; else if (A.easeDeaths !== undefined) A.easeDeaths = true;
    if (variant === 'unseen') an.handovers = { get: () => null, set() {} };
    if (variant === 'nocorpse') { d.corpses = []; an.sims = new WeakMap(); if (an.handovers) an.handovers = new WeakMap(); }
    const rows = [], keep = new Map();
    for (const k of kills) {
      const P = [];
      for (let n = -30; n <= 30; n++) P.push(n === 0 ? null : joints(k, k.t + 10 * n));
      keep.set(k, P);
      const a = P[29], b = P[31], row = { t: k.t, victim: k.victim };
      if (!a || a.which !== 'live') { row.skip = 'no living model at kill - 10 ms'; rows.push(row); continue; }
      if (!b || b.which !== 'corpse') { row.skip = 'no corpse at kill + 10 ms'; rows.push(row); continue; }
      row.hand = dist(a, b); row.handRoot = rootDist(a, b);
      { const u = joints(k, k.t - 1), w = joints(k, k.t + 1); row.jump = u && w ? dist(u, w) : -1; }
      { const l = joints(k, k.t + 1000); row.late = l && l.which === 'corpse' ? +l.reduce((m, x) => m + x, 0).toFixed(2) : null; }
      let post = 0, postAt = 0, pre = 0;
      for (let i = 31; i < 60; i++) if (P[i] && P[i + 1] && P[i].which === 'corpse' && P[i + 1].which === 'corpse') { const s = dist(P[i], P[i + 1]); if (s > post) { post = s; postAt = (i - 30) * 10; } }
      for (let i = 0; i < 29; i++) if (P[i] && P[i + 1] && P[i].which === 'live' && P[i + 1].which === 'live') pre = Math.max(pre, dist(P[i], P[i + 1]));
      row.post = post; row.postAt = postAt; row.pre = pre;
      rows.push(row);
    }
    const ok = rows.filter(r => !r.skip);
    demo.variants[variant] = { measured: ok.length, skipped: rows.filter(r => r.skip).reduce((m, r) => (m[r.skip] = (m[r.skip] || 0) + 1, m), {}),
      hand: stats(ok.map(r => r.hand)), jump: stats(ok.map(r => r.jump)), handRoot: stats(ok.map(r => r.handRoot)), post: stats(ok.map(r => r.post)), pre: stats(ok.map(r => r.pre)),
      worst: [...ok].sort((x, y) => Math.max(y.hand, y.post) - Math.max(x.hand, x.post)).slice(0, 6).map(r => ({ t: r.t, victim: r.victim, hand: +r.hand.toFixed(2), handRoot: +r.handRoot.toFixed(2), post: +r.post.toFixed(2), postAt: r.postAt, pre: +r.pre.toFixed(2) })),
      rows: rows.map(r => r.skip ? r : { t: r.t, victim: r.victim, late: r.late, jump: +r.jump.toFixed(3), hand: +r.hand.toFixed(3), handRoot: +r.handRoot.toFixed(3), post: +r.post.toFixed(3), postAt: r.postAt, pre: +r.pre.toFixed(3) }) };
    // determinism: the same times again, the kills in reverse and the times backwards, after a seek far away - identical numbers
    if (variant === 'after' || variant === 'before') {
      A.update(kills[kills.length - 1].t + 20000, opts()); A.update(0, opts());
      let same = 0, diff = 0, maxDiff = 0;
      for (const k of [...kills].reverse()) {
        const P = keep.get(k);
        for (let n = 29; n >= -29; n -= 4) {
          if (n === 0) continue;
          const p = joints(k, k.t + 10 * n), r = P[n + 30];
          if (!p !== !r) { diff++; continue; }
          if (!p) continue;
          let e = 0; for (let i = 0; i < p.length; i++) e = Math.max(e, Math.abs(p[i] - r[i]));
          if (e === 0 && p.which === r.which) same++; else { diff++; maxDiff = Math.max(maxDiff, e); if (e > 1e-4) (demo.diffs = demo.diffs || []).push([k.t, n, p.which, r.which, +e.toFixed(4), (an.corpsesAt(k.t + 10 * n).find(c => c.cl === k.victim && c.layers) || {}).layers]); }
        }
      }
      demo.determinism = { same, diff, maxDiff };
    }
    // the living pose just before the kills, as a sum: must not differ between the builds
    if (variant === 'after' || variant === 'before') { let sum = 0; for (const k of kills) { const p = keep.get(k)[29]; if (p && p.which === 'live') for (const x of p) sum += x; } demo.liveSum = sum; }
  }
  if (A.easeDeaths !== undefined) A.easeDeaths = true;
  d.corpses = corpses0; an.sims = new WeakMap(); if (an.handovers) an.handovers = new WeakMap();
  // the hand-over's class per kill
  if (an.handoverOf) {
    const C = an.corpseRecords(), lib = A.anims, cls = {}, detail = [];
    for (const k of kills) {
      const c = an.corpseKills ? C[an.corpseKills.indexOf(k)] : null, fb = c ? null : an.fallbackOf(k);
      const key = c ? lib.treeName(c.legs) : fb && fb.key;
      let what;
      if (!key) what = 'no corpse drawn';
      else {
        const h = an.handoverOf(k, key);
        if (h) what = h.ms + ' ms' + (c ? '' : ' (corpse not in the demo)');
        else {
          const P = d.positions[k.victim], s = P ? M.sampleNow(k.victim, k.t - 1e-3) : null;
          what = 'no blend: ' + (!P ? 'victim has no samples' : !s ? 'victim not alive in the samples before the kill' : s.age > 150 ? 'victim last sent ' + (s.age > 1200 ? '> 1200' : '151..1200') + ' ms before' : 'no animation state');
        }
        if (h) detail.push({ t: k.t, ms: h.ms, torsoMs: h.torsoMs, legs: h.legs, torso: h.torso, key });
      }
      cls[what] = (cls[what] || 0) + 1;
    }
    demo.classes = cls; demo.detail = detail;
  }
  out.demos.push(demo);
}
out.ok = out.demos.length === ARGS.demos.length && out.demos.every(d => !d.determinism || d.determinism.maxDiff < 1e-5);
out.summary = out.demos.map(d => d.name.slice(0, 18) + ': ' + Object.entries(d.variants).map(([n, s]) => `${n} n=${s.measured} jump ${s.jump} hand ${s.hand} post ${s.post} pre ${s.pre}`).join(' | ') +
  ' | det ' + JSON.stringify(d.determinism) + ' | ' + JSON.stringify(d.classes)).join(' ;; ');
return JSON.stringify(out);
