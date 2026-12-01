/* The steps of a demo's load with their times - ported from the CoD2 viewer (js/app/loadSteps.js there), with the CoD4
 * viewer's own steps (main.js newTrack): a link's download, reading the file, parsing (the worker's real progress), the
 * match analysis, then the view's own - 3D: its code (three.js: usually loaded ahead, while the viewer picks a file), the map
 * geometry (real progress: its bytes), the lighting, the map models, the textures (n of m), the shaders, the first frame;
 * 2D: the map image. main.js makes one per load with the steps it expects (the view the demo opens in) and shows it in the
 * progress area until the viewer is up, then in a panel over the view; the views report through the replay's `loadTrack`
 * (only the steps it has). A bar weighted by the steps, the time per step and in all (ms under 1 s, else s), from the moment
 * the file was picked; the panel fades out when every step is done.
 * Over the CoD2 version: the panel over the view shows only after SHOW_MS (a fast 3D start never flashes it), a step can
 * carry a tag next to its time ("cache": its file came from the browser's cache - Resource Timing, watch()), and the display
 * is written only when something changed, at most every RENDER_MS, nothing read from the layout. */
const C4 = window.C4;
const { el } = C4.ui;
const RENDER_MS = 200;
const SHOW_MS = 150;
const fmt = ms => (ms < 1000 ? Math.round(ms) + ' ms' : (ms / 1000).toFixed(1) + ' s');
const lc = s => s.charAt(0).toLowerCase() + s.slice(1);

/** a resource entry that came from the browser's cache: its body was not transferred (a fresh answer's transferSize is the
 *  body and the headers; a cached one's 0, a revalidated one's the headers). A cross-origin entry without Timing-Allow-Origin
 *  has no sizes at all: not counted as cached. */
const fromCache = e => e.encodedBodySize > 0 && e.transferSize < e.encodedBodySize;

export class LoadTrack {
  /** t0: when the load began (performance.now()) */
  constructor(t0 = performance.now()) {
    this.t0 = t0;
    this.steps = new Map();          // key -> {label, doing, weight, start, end, frac, detail, note, tag}
    this.finished = false;
    this.ui = null;
    this.timer = 0;
    this.dirty = true;
    this.watches = [];               // [{key, test, entries}] (watch)
    this.seen = [];                  // the files that arrived since the load began: {name, transferSize, encodedBodySize}
    this.observer = null;
  }
  /** a step expected: label (its row), doing (the head line while it runs: "Parsing the messages"), weight (its share
   *  of the bar) */
  add(key, label, doing, weight = 1) {
    if (!this.steps.has(key)) this.steps.set(key, { label, doing, weight, start: null, end: null, frac: 0, detail: '', note: '', tag: '' });
    this.changed();
    return this;
  }
  has(key) { return this.steps.has(key) && !this.finished; }
  /** still to come or running */
  open(key) { const s = this.steps.get(key); return !!s && !this.finished && s.end == null; }
  /** the step began (also: progress / end begin it) */
  start(key) {
    const s = this.steps.get(key);
    if (!s || this.finished || s.start != null) return;
    s.start = performance.now();
    this.changed();
  }
  /** real progress of a step: frac 0..1, detail: a short text ("42 %", "120 of 310"). The bar never goes back: a step's share
   *  only grows (the Textures' "of m" grows while the players' and effects' textures are asked for - the text tells) */
  progress(key, frac, detail = '') {
    const s = this.steps.get(key);
    if (!s || this.finished || s.end != null) return;
    if (s.start == null) s.start = performance.now();
    const f = Math.max(s.frac, Math.min(1, frac));
    if (f === s.frac && detail === s.detail) return;
    s.frac = f;
    s.detail = detail;
    this.changed();
  }
  /** the step is done; note: shown instead of its time ("none", "not loaded", "ready") */
  end(key, note = '') {
    const s = this.steps.get(key);
    if (!s || this.finished || s.end != null) return;
    if (s.start == null) s.start = performance.now();
    s.end = performance.now();
    s.frac = 1;
    s.note = note;
    this.tagCached(key, s);
    this.changed();
    this.check();
  }
  /** the steps that will not come (another view chosen, no 3D data): done without a time */
  skip(keys, note = 'skipped') {
    for (const k of keys) { const s = this.steps.get(k); if (s && s.end == null) { s.end = s.start = performance.now(); s.note = note; } }
    this.changed();
    this.check();
  }
  /** the steps not done yet */
  pending() { return [...this.steps.entries()].filter(([, s]) => s.end == null).map(([k]) => k); }
  check() {
    if (this.finished || this.pending().length) return;
    this.finished = true;
    this.total = performance.now() - this.t0;
    this.render(true);
    this.stopTimer();
    this.unwatch();
    const p = this.ui && this.ui.panel;
    if (p) {
      // (not shown yet - it waits SHOW_MS: gone at once; else it fades out)
      if (!p.classList.contains('show')) p.remove();
      else { p.classList.add('out'); setTimeout(() => p.remove(), 320); }
    }
    if (this.onFinish) this.onFinish(this);
  }
  /** the step times as one line (the info popover, the console) */
  summary() {
    return [...this.steps.values()].filter(s => s.end != null && !s.note).map(s => lc(s.label) + ' ' + fmt(s.end - s.start) + (s.tag ? ' (' + s.tag + ')' : '')).join(', ');
  }

  /* ---------- from the browser's cache? (Resource Timing) ---------- */
  /** the files of step `key` are those whose address matches `test` (a RegExp, or a function of the address): when they all
   *  came from the browser's cache, the step is tagged "cache" (at its end, or when they arrive after it ended) */
  watch(key, test) {
    if (!this.steps.has(key) || this.finished || typeof PerformanceObserver === 'undefined') return;
    const w = { key, test: typeof test === 'function' ? test : n => test.test(n), entries: [] };
    this.watches.push(w);
    // (the files that arrived before this watch - a map's files are asked for while the demo is still parsed: prefetch3d)
    for (const e of this.seen) if (w.test(e.name)) w.entries.push(e);
    if (w.entries.length) this.tagCached(key);
    if (!this.observer) {
      try {
        this.observer = new PerformanceObserver(list => {
          for (const e of list.getEntries()) {
            if (e.startTime < this.t0) continue;              // (files of the page's start, of a load before)
            this.seen.push({ name: e.name, transferSize: e.transferSize, encodedBodySize: e.encodedBodySize });
            for (const x of this.watches) if (x.test(e.name)) { x.entries.push(e); this.tagCached(x.key); }
          }
        });
        this.observer.observe({ type: 'resource', buffered: true });
      } catch (err) { this.observer = null; }
    }
  }
  tagCached(key, s = this.steps.get(key)) {
    if (!s || s.end == null) return;
    const es = this.watches.filter(w => w.key === key).flatMap(w => w.entries);
    const tag = es.length && es.every(fromCache) ? 'cache' : '';
    if (tag !== s.tag) { s.tag = tag; this.changed(); }
  }
  unwatch() {
    if (this.observer) { this.observer.disconnect(); this.observer = null; }
    this.seen = [];
  }

  /* ---------- the display ---------- */
  /** show in nodes {now, total, fill, steps} (main.js: the progress area's), or - over the view - in a panel of its own
   *  (panelIn) */
  attach(nodes) {
    this.ui = nodes;
    this.rows = null;
    this.changed();
    if (!this.timer && !this.finished) this.timer = setInterval(() => this.render(), RENDER_MS);
    this.render(true);
  }
  /** the panel over the view (parent: the stage), shown after SHOW_MS if the load is not done by then */
  panelIn(parent) {
    if (this.finished) return;
    const now = el('span', { class: 'boot-now' }), total = el('span', { class: 'boot-total' });
    const fill = el('div', { class: 'progress-fill' }), steps = el('ol', { class: 'boot-steps' });
    const panel = el('div', { class: 'load-panel glass', role: 'status', 'aria-label': 'Loading the demo' },
      el('div', { class: 'boot-head' }, now, total), el('div', { class: 'progress-bar' }, fill), steps);
    parent.append(panel);
    this.attach({ now, total, fill, steps, panel });
    setTimeout(() => { if (!this.finished && this.ui && this.ui.panel === panel) panel.classList.add('show'); }, SHOW_MS);
  }
  stopTimer() { clearInterval(this.timer); this.timer = 0; }
  detach() {
    this.stopTimer();
    if (this.ui && this.ui.panel) this.ui.panel.remove();
    this.ui = null;
  }
  /** gone without finishing (another demo, an error, cancelled) */
  dispose() { this.finished = true; this.unwatch(); this.detach(); }
  changed() { this.dirty = true; }
  render(force = false) {
    const u = this.ui;
    if (!u) return;
    const put = (e, v) => { if (e && e.textContent !== v) e.textContent = v; };
    put(u.total, fmt(this.finished ? this.total : performance.now() - this.t0));
    if (!this.dirty && !force) return;
    this.dirty = false;
    let sum = 0, got = 0, cur = null;
    for (const s of this.steps.values()) {
      sum += s.weight;
      got += s.weight * (s.end != null ? 1 : s.frac);
      if (!cur && s.end == null && s.start != null) cur = s;
    }
    if (!cur) for (const s of this.steps.values()) if (s.end == null) { cur = s; break; }
    const sx = 'scaleX(' + (sum ? got / sum : 0).toFixed(3) + ')';
    if (u.fill.style.transform !== sx) u.fill.style.transform = sx;
    put(u.now, this.finished ? 'Ready' : cur ? cur.doing + (cur.detail ? ' … ' + cur.detail : ' …') : 'Loading …');
    // the rows: built once per display, then only their class and time
    if (!this.rows || this.rows.size !== this.steps.size) {
      this.rows = new Map();
      u.steps.replaceChildren();
      for (const [k, s] of this.steps) {
        const time = el('time'), li = el('li', null, el('span', null, s.label), time);
        u.steps.append(li);
        this.rows.set(k, { li, time });
      }
    }
    for (const [k, s] of this.steps) {
      const r = this.rows.get(k), cls = s.end != null ? (s.note ? 'done skip' : 'done') : s.start != null ? 'now' : '';
      if (r.li.className !== cls) r.li.className = cls;
      put(r.time, s.end != null ? (s.note || fmt(s.end - s.start) + (s.tag ? ' · ' + s.tag : '')) : '');
    }
  }
}
