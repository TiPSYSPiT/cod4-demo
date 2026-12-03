"""Reproducible performance benchmark of the viewer (headless Chrome over CDP, Python stdlib only).
See tools/bench/README.md for the steps and what each number means.

    py tools/bench/bench.py run <tag> [--only pageload,parse,demoload,2d,3d,memory,throttle] [--quick] [--port 8790]
    py tools/bench/bench.py compare <tagA> <tagB>          the two runs side by side (markdown)

Results: tools/bench/out/<tag>/bench.json (+ bench.md). The site is served by tools/bench/server.py (GitHub Pages'
headers: gzip, max-age=600, ETag) from this project; the demos come from demos/ (not part of the site)."""
import argparse, re, json, os, random, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cdp import Browser  # noqa: E402
import server as pages  # noqa: E402

ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
OUT = os.path.join(HERE, 'out')
PROBE = open(os.path.join(HERE, 'probe.js'), encoding='utf-8').read()
DEMO_DIR = os.path.join(ROOT, 'demos')
# the test demos: a small and a large one (the parser), and one per 3D map (small / medium / large maps)
SMALL, LARGE = '20260914_inf_vs_warz_backlot.dm_1', 'Match_mp_strike_JsjiwJTx.dm_1'
MAPS3D = {'mp_crash': '20260928_inf_vs_deox_crash.dm_1', 'mp_strike': 'FPS_324092_mp_strike_pdy1.dm_1',
          'mp_backlot_x': 'FPS_324087_mp_backlot_x_BDaN.dm_1', 'mp_citystreets': 'dmglive_Match_mp_citystreets_EMrLg06G.dm_1'}
# network profiles of the load tests (DevTools' emulation): none = localhost as it is; cable = 50 Mbit/s, 20 ms
NETS = {'local': None, 'cable': {'latency': 20, 'downloadThroughput': 50e6 / 8, 'uploadThroughput': 10e6 / 8}}
# a dedicated worker's own script and imports: their requests finish on the worker's target, never on the page's (wait_idle / idle)
WORKER_RE = re.compile(r'Worker\.js(\?|$)')
# how many textures of the 3D view are on their way (js/view3d/textures.js loadingCount; 0 before the module is there)
TEXTURES_JS = "(async () => { try { const m = await import(new URL('js/view3d/textures.js', document.baseURI).href); return m.loadingCount ? m.loadingCount() : 0; } catch (e) { return 0; } })()"
SIZE = (1600, 900)

JS_LIB = r'''
window.__q = (a, p) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
window.__stats = a => ({ n: a.length, mean: +(a.reduce((x, y) => x + y, 0) / Math.max(1, a.length)).toFixed(2), p50: +__q(a, .5).toFixed(2), p95: +__q(a, .95).toFixed(2), p99: +__q(a, .99).toFixed(2), max: +(a.length ? Math.max(...a) : 0).toFixed(2) });
window.__sleep = ms => new Promise(r => setTimeout(r, ms));
window.__raf = () => new Promise(r => requestAnimationFrame(() => r()));
/* record ms of frames: the rAF intervals, the JS of the replay's frame (Replay.frame: panels + view.draw) and of the 3D
   view's renderFrame, the 3D GPU time (EXT_disjoint_timer_query_webgl2 around renderFrame), draw calls and triangles
   summed over all passes of a frame */
window.__record = async (ms, during) => {
  const R = cod4.replay, v3 = R.view && R.view.key === '3d' ? R.view : null;
  const pb = R.pb, of = pb.onFrame, now = () => performance.now();
  let js = 0, rjs = 0; const jsF = [], rF = [], gpu = [], calls = [], tris = [], dts = [];
  pb.onFrame = t => { const a = now(); of(t); js += now() - a; };
  let orf = null, gl = null, ext = null, pend = [], I = null;
  if (v3) {
    orf = v3.renderFrame;
    gl = v3.renderer.getContext(); ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    I = v3.renderer.info; I.autoReset = false; I.reset();
    v3.renderFrame = function (...a) {
      const q = ext ? gl.createQuery() : null; if (q) gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
      const t0 = now(); const r = orf.apply(this, a); rjs += now() - t0;
      if (q) { gl.endQuery(ext.TIME_ELAPSED_EXT); if (r) pend.push(q); else gl.deleteQuery(q); }
      return r;
    };
  }
  const poll = () => { while (pend.length && gl.getQueryParameter(pend[0], gl.QUERY_RESULT_AVAILABLE)) { const q = pend.shift(); if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6); gl.deleteQuery(q); } };
  let last = null, stop = false;
  const tick = t => { if (stop) return; if (last != null) { dts.push(t - last); jsF.push(js); rF.push(rjs); if (I) { calls.push(I.render.calls); tris.push(I.render.triangles); I.reset(); } } js = 0; rjs = 0; last = t; if (gl && ext) poll(); requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  if (during) during();
  await __sleep(ms); stop = true;
  pb.onFrame = of; if (v3) { v3.renderFrame = orf; I.autoReset = true; for (let k = 0; k < 20 && pend.length; k++) { await __raf(); poll(); } }
  const drop = 3, sl = a => a.slice(drop);
  const ft = sl(dts);
  return { frames: ft.length, fps: +(1000 / (ft.reduce((a, b) => a + b, 0) / Math.max(1, ft.length))).toFixed(1), frame: __stats(ft), js: __stats(sl(jsF).map((x, i) => x + sl(rF)[i])),
    replayJs: __stats(sl(jsF)), render3dJs: v3 ? __stats(sl(rF)) : null, gpu: gpu.length ? __stats(gpu.slice(drop)) : null,
    calls: calls.length ? Math.round(sl(calls).reduce((a, b) => a + b, 0) / Math.max(1, sl(calls).length)) : null,
    tris: tris.length ? Math.round(sl(tris).reduce((a, b) => a + b, 0) / Math.max(1, sl(tris).length)) : null,
    long50: ft.filter(x => x > 50).length };
};
/* GPU-side resources of the 3D view: three.js' counts, the textures' pixel memory (with mip levels), programs */
window.__mem3d = () => { const v = cod4.replay.views['3d']; if (!v) return null; const seen = new Set(); let bytes = 0, tex = 0;
  const add = t => { if (!t || !t.isTexture || seen.has(t)) return; seen.add(t); const i = t.image || (t.source && t.source.data); const w = i && (i.width || i.videoWidth), h = i && i.height; if (!w) return; tex++;
    const bpp = t.type === 1015 || t.type === 1016 ? (t.type === 1015 ? 16 : 8) : 4; bytes += w * h * (i.depth || 1) * bpp * (t.generateMipmaps !== false && t.minFilter !== 1006 && t.minFilter !== 1003 ? 4 / 3 : 1); };
  for (const sc of [v.scene, v.viewmodel.scene]) sc.traverse(o => { const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : []; for (const m of ms) { for (const k in m) add(m[k]); if (m.uniforms) for (const u of Object.values(m.uniforms)) add(u && u.value); } });
  let meshes = 0, inst = 0, geoBytes = 0; const gs = new Set();
  v.scene.traverse(o => { if (o.isMesh || o.isLine || o.isPoints) { meshes++; if (o.isInstancedMesh) inst++; const g = o.geometry; if (g && !gs.has(g)) { gs.add(g); for (const a of Object.values(g.attributes)) geoBytes += a.array ? a.array.byteLength : 0; if (g.index) geoBytes += g.index.array.byteLength; } } });
  const i = v.renderer.info; return { texMB: +(bytes / 1048576).toFixed(1), textures: tex, gpuTextures: i.memory.textures, gpuGeometries: i.memory.geometries, geoMB: +(geoBytes / 1048576).toFixed(1), meshes, instanced: inst, programs: i.programs.length }; };
window.__ready3d = () => { const R = window.cod4 && cod4.replay, v = R && R.views['3d']; return !!(v && v.world && v.world.props !== undefined && v.fx && v.actors.animReady && v.feedAssets && (v.sky || !v.world.info.sky)); };
'''


def pct(a, p):
    if not a:
        return 0
    s = sorted(a)
    return s[min(len(s) - 1, int(len(s) * p))]


def stats(a):
    return {'n': len(a), 'p50': round(pct(a, .5), 2), 'p95': round(pct(a, .95), 2), 'p99': round(pct(a, .99), 2), 'max': round(max(a), 2) if a else 0,
            'mean': round(sum(a) / len(a), 2) if a else 0}


class Bench:
    def __init__(self, tag, port, quick):
        self.tag, self.port, self.quick = tag, port, quick
        self.base = 'http://127.0.0.1:%d/cod4-demo/' % port
        self.res = {'tag': tag, 'started': time.strftime('%Y-%m-%d %H:%M:%S'), 'size': SIZE}
        self.dir = os.path.join(OUT, tag)
        os.makedirs(self.dir, exist_ok=True)
        prev = os.path.join(self.dir, 'bench.json')
        if os.path.exists(prev):                      # (another run of the same tag: its other sections are kept)
            old = json.load(open(prev))
            old.update(self.res)
            self.res = old
        self.cdp_port = 9600 + random.randint(0, 300)

    def save(self):
        json.dump(self.res, open(os.path.join(self.dir, 'bench.json'), 'w'), indent=1)

    def browser(self, uncapped=False, **kw):
        self.cdp_port += 1
        b = Browser(self.cdp_port, gpu=True, size=SIZE, uncapped=uncapped, **kw)
        b.page.call('Page.addScriptToEvaluateOnNewDocument', source=PROBE)
        return b

    def lib(self, p):
        p.ev(JS_LIB + '; 1')

    def wait_idle(self, p, quiet=1.5, timeout=240):
        """no request open for `quiet` seconds"""
        t0 = time.time()
        last_busy = time.time()
        while time.time() - t0 < timeout:
            p.ev('1')
            open_ = [r for r in p.net.values() if r.get('t1') is None and not r.get('failed') and r.get('url', '').startswith('http') and not WORKER_RE.search(r['url'])]
            if open_:
                last_busy = time.time()
            elif p.ev(TEXTURES_JS):
                last_busy = time.time()       # (textures on their way: their requests come from a worker, they are not in this log)
            elif time.time() - last_busy > quiet:
                return
            time.sleep(0.1)

    def open_app(self, b, extra=''):
        b.goto(self.base + 'index.html' + extra, 'window.__bench && window.__bench.marks.usable != null', 120)
        self.lib(b.page)

    def load_file(self, b, demo, ready='window.cod4 && cod4.replay', timeout=400):
        p = b.page
        p.ev('window.cod4 = null; __bench.reset(); 1')
        p.net_reset()
        b.set_file('#file-input', os.path.join(DEMO_DIR, demo))
        p.wait(ready, timeout, 0.05)

    def marks(self, p, origin='file'):
        m = p.evj('JSON.stringify(__bench.marks)')
        o = m.get(origin, 0)
        return {k: round(v - o) for k, v in sorted(m.items(), key=lambda kv: kv[1]) if k != origin}

    # ------------------------------------------------------------------ page load
    def pageload(self):
        out = {}
        for net, cond in NETS.items():
            b = self.browser()
            try:
                p = b.page
                if cond:
                    p.call('Network.emulateNetworkConditions', offline=False, **cond)
                runs = []
                for i, kind in enumerate(['cold', 'warm']):
                    p.net_reset()
                    p.call('Performance.disable')
                    p.call('Performance.enable')
                    self.open_app(b)
                    p.ev("new Promise(r => { if (document.readyState === 'complete') r(); else addEventListener('load', r); })")
                    self.wait_idle(p, 1.0)
                    time.sleep(0.5)
                    m = p.evj("JSON.stringify({ marks: __bench.marks, lt: __bench.longtasks, nav: performance.getEntriesByType('navigation')[0].toJSON() })")
                    met = {x['name']: x['value'] for x in p.call('Performance.getMetrics')['metrics']}
                    s = p.net_summary(self.base)
                    runs.append({'kind': kind, 'requests': s['requests'], 'wireKB': round(s['wire'] / 1024), 'bodyKB': round(s['body'] / 1024), 'fromCache': s['cached'],
                                 'kinds': {k: {'n': v['n'], 'wireKB': round(v['wire'] / 1024), 'bodyKB': round(v['body'] / 1024)} for k, v in s['kinds'].items()},
                                 'fcp': round(m['marks'].get('first-contentful-paint', 0)), 'lcp': round(m['marks'].get('lcp', 0)), 'dcl': round(m['marks'].get('dcl', 0)),
                                 'usable': round(m['marks'].get('usable', 0)), 'load': round(m['marks'].get('load', 0)),
                                 'longTasks': len(m['lt']), 'longTaskMs': sum(x[1] for x in m['lt']), 'scriptMs': round(met.get('ScriptDuration', 0) * 1000),
                                 'taskMs': round(met.get('TaskDuration', 0) * 1000), 'heapMB': round(met.get('JSHeapUsedSize', 0) / 1048576, 1),
                                 'files': s['files'][:60], 'log': p.log()})
                    print('  pageload', net, kind, {k: runs[-1][k] for k in ('requests', 'wireKB', 'fcp', 'usable', 'load', 'longTasks')}, flush=True)
                out[net] = runs
            finally:
                b.close()
        self.res['pageload'] = out

    # ------------------------------------------------------------------ parser micro benchmark
    def parse(self):
        b = self.browser()
        out = {}
        try:
            self.open_app(b)
            p = b.page
            for demo in (SMALL, LARGE):
                r = p.evj(r'''(async (url) => {
                  const buf = await (await fetch(url, { cache: 'no-store' })).arrayBuffer(), mb = buf.byteLength / 1048576, now = () => performance.now();
                  const runs = [];
                  // the worker as the app runs it: post (transfer the file) -> done (the result transferred / cloned back)
                  for (let k = 0; k < 3; k++) {
                    const w = C4.createParserWorker(), copy = buf.slice(0);
                    const t0 = now(); let tFirst = null;
                    const data = await new Promise((res, rej) => { w.onmessage = e => { if (e.data.type === 'progress' && tFirst == null) tFirst = now(); if (e.data.type === 'done') res(e.data.data); if (e.data.type === 'error') rej(new Error(e.data.message)); }; w.postMessage({ buffer: copy, fileInfo: { name: 'x.dm_1', size: buf.byteLength } }, [copy]); });
                    const t1 = now(); w.terminate();
                    runs.push({ worker: t1 - t0, startup: tFirst - t0 });
                    if (k === 2) {
                      // the cost of the result's way back: a structured clone of the same object (positions transferred, as the worker does)
                      const tl = C4.transferList(data); const c0 = now(); structuredClone(Object.assign({}, data, { positions: null })); const c1 = now();
                      runs.cloneMs = c1 - c0; runs.transferables = tl.length;
                      runs.resultKB = Math.round(JSON.stringify(Object.assign({}, data, { positions: '(omitted)' })).length / 1024);
                      let pb = 0; for (const P of Object.values(data.positions)) for (const a of Object.values(P)) for (const b of ArrayBuffer.isView(a) ? [a] : Object.values(a)) pb += b.byteLength; runs.positionsKB = Math.round(pb / 1024);
                    }
                  }
                  // the same on the main thread: the parse (demo.js + the collector's visitor) and the analysis (build.js)
                  const bytes = new Uint8Array(buf);
                  const m0 = now(); C4.analyzeDemo(bytes, { name: 'x.dm_1', size: buf.byteLength }); const m1 = now();
                  const { visitor } = C4.collect.createCollector(); const p0 = now(); C4.demo.parseDemo(bytes, visitor); const p1 = now();
                  const f = () => {}, nop = { onProtocol: f, onArchive: f, onGamestate: f, onConfigClient: f, onServerCommand: f, onIssue: f, onSnapshot: f };
                  const q0 = now(); C4.demo.parseDemo(bytes, nop); const q1 = now();
                  const m2 = now(); C4.analyzeDemo(bytes, { name: 'x.dm_1', size: buf.byteLength }); const m3 = now();
                  return JSON.stringify({ mb: +mb.toFixed(2), worker: runs.map(r => Math.round(r.worker)), workerStartup: runs.map(r => Math.round(r.startup)), cloneMs: +runs.cloneMs.toFixed(1),
                    resultKB: runs.resultKB, positionsKB: runs.positionsKB, mainCold: Math.round(m1 - m0), mainWarm: Math.round(m3 - m2), parseWithCollect: Math.round(p1 - p0),
                    parseBare: Math.round(q1 - q0), collect: Math.round((p1 - p0) - (q1 - q0)), build: Math.round((m3 - m2) - (p1 - p0)) });
                })(%s)''' % json.dumps(self.base + 'demos/' + demo), 600)
                r['msPerMB'] = round(min(r['worker']) / r['mb'])
                out[demo] = r
                print('  parse', demo, r, flush=True)
        finally:
            b.close()
        self.res['parse'] = out

    # ------------------------------------------------------------------ demo load (the user's path: a file chosen)
    def demoload(self, throttle=None, cases=None, nets=None):
        """cases: [(demo, view)] (default: the small and large demo in 2D, every 3D map); nets: the network profiles"""
        out = {}
        cases = cases or [(SMALL, '2d'), (LARGE, '2d')] + [(d, '3d') for d in MAPS3D.values()]
        if throttle:
            cases = [(LARGE, '2d'), (MAPS3D['mp_strike'], '3d')]
        for demo, view in cases:
            for net in (nets or (['local'] if throttle else ['local', 'cable'])):
                if view == '2d' and net == 'cable':
                    continue                        # (a 2D load reads no site files after the page: the network does not matter)
                b = self.browser()
                try:
                    # (3D on localhost: a second load in the same browser after it, as a returning visitor: the HTTP cache
                    # and the browser's GPU shader cache warm)
                    passes = [net, net + '-warm'] if view == '3d' and net == 'local' and not throttle else [net]
                    for label in passes:
                        try:
                            try:
                                out[demo + '|' + view + '|' + label] = self.measure_load(b, demo, view, net, throttle, label)
                            except TimeoutError:
                                # (once more, in a new browser: the failed requests and the console of the first try are kept)
                                failed = [[r['url'], r.get('failed')] for r in b.page.net.values() if r.get('failed')][:20]
                                print('  demoload retry', demo, view, label, 'failed requests:', failed, b.page.log()[:3], flush=True)
                                b.close()
                                b = self.browser()
                                out[demo + '|' + view + '|' + label] = self.measure_load(b, demo, view, net, throttle, label)
                                out[demo + '|' + view + '|' + label]['retried'] = failed
                        except TimeoutError:
                            # (what never arrived, and the console: the case is reported, the others still run)
                            st = b.page.evj("""JSON.stringify((() => { const R = window.cod4 && cod4.replay, v = R && R.views['3d'];
                              return v ? { world: !!v.world, props: v.world && v.world.props !== undefined, fx: !!v.fx, anims: !!v.actors.animReady, feed: !!v.feedAssets,
                                sky: !!v.sky, skyWanted: !!(v.world && v.world.info.sky), hint: v.hint.textContent } : { replay: !!R }; })())""")
                            out[demo + '|' + view + '|' + label] = {'timeout': st, 'log': b.page.log(), 'open': [r['url'] for r in b.page.net.values() if r.get('t1') is None and not r.get('failed')][:20],
                                                                   'failed': [[r['url'], r.get('failed')] for r in b.page.net.values() if r.get('failed')][:20]}
                            print('  demoload TIMEOUT', demo, view, label, st, flush=True)
                finally:
                    b.close()
        return out


    def measure_load(self, b, demo, view, net, throttle, label):
        p = b.page
        self.open_app(b, '?view=' + view)
        self.wait_idle(p, 0.5)
        if NETS[net]:
            p.call('Network.emulateNetworkConditions', offline=False, **NETS[net])
        if throttle:
            p.call('Emulation.setCPUThrottlingRate', rate=throttle)
        t0 = time.time()
        self.load_file(b, demo)
        if view == '3d':
            p.wait('__ready3d()', 150, 0.1)
            self.wait_idle(p, 1.5)
            # (every shot traced: the effects' trace hierarchy and the bullet impacts, fx.js setWorld)
            try:
                p.wait("cod4.replay.views['3d'].fx.ready", 120, 0.1)
            except TimeoutError:
                print('  demoload: fx.ready not reached in 120 s', p.evj('''JSON.stringify((fx => ({ built: fx.tracer && fx.tracer.built, building: !!(fx.tracer && fx.tracer.building),
                  traced: fx.impactCache && fx.impactCache.size }))(cod4.replay.views['3d'].fx))'''), flush=True)
                raise
            p.ev('__bench.marks.fxReady = performance.now(); 1')
        else:
            p.ev('__raf().then(__raf)')
        wall = time.time() - t0
        time.sleep(0.3)
        mk = self.marks(p)
        lt = p.evj('JSON.stringify(__bench.longtasks)')
        t_file = p.ev('__bench.marks.file')
        lt = [x for x in lt if x[0] >= t_file]
        ft = p.evj('JSON.stringify(__bench.ft)')
        ft = [x[1] for x in ft if x[0] >= t_file]
        s = p.net_summary(self.base)
        p.call('HeapProfiler.collectGarbage')
        heap = p.ev('performance.memory.usedJSHeapSize') / 1048576
        peak = p.ev('__bench.heapPeak') / 1048576
        mem = b.memory()
        if throttle:
            p.call('Emulation.setCPUThrottlingRate', rate=1)
        if NETS[net]:
            p.call('Network.emulateNetworkConditions', offline=False, latency=0, downloadThroughput=-1, uploadThroughput=-1)
        r = {'view': view, 'net': label, 'mb': round(os.path.getsize(os.path.join(DEMO_DIR, demo)) / 1048576, 2), 'marks': mk, 'wall': round(wall, 2),
             'requests': s['requests'], 'fromCache': s['cached'], 'wireMB': round(s['wire'] / 1048576, 1), 'bodyMB': round(s['body'] / 1048576, 1),
             'kinds': {k: {'n': v['n'], 'wireMB': round(v['wire'] / 1048576, 2)} for k, v in s['kinds'].items()},
             'longTasks': len(lt), 'longTaskMs': sum(x[1] for x in lt), 'longest': max([x[1] for x in lt] or [0]),
             'frames': stats(ft), 'heapAfterGcMB': round(heap, 1), 'heapPeakMB': round(peak, 1), 'process': mem, 'log': p.log()}
        if view == '3d':
            # the long tasks from the effects' arrival to every shot traced (BVH, impacts)
            m0, m1 = p.evj('JSON.stringify([__bench.marks.fx, __bench.marks.fxReady])')
            lt2 = [x for x in p.evj('JSON.stringify(__bench.longtasks)') if m0 is not None and m0 <= x[0] <= m1]
            r['afterFx'] = {'longTasks': len(lt2), 'longTaskMs': sum(x[1] for x in lt2), 'longest': max([x[1] for x in lt2] or [0])}
            r['mem3d'] = p.evj('JSON.stringify(__mem3d())')
            r['files'] = s['files'][:25]
        print('  demoload', demo, view, label, {k: r[k] for k in ('marks', 'wireMB', 'longTasks', 'longest', 'heapPeakMB')}, flush=True)
        return r

    # ------------------------------------------------------------------ 2D
    def view2d(self, throttle=None):
        b = self.browser(uncapped=True)
        out = {}
        try:
            p = b.page
            self.open_app(b, '?view=2d')
            if throttle:
                p.call('Emulation.setCPUThrottlingRate', rate=throttle)
            self.load_file(b, LARGE, 'window.cod4 && cod4.replay && cod4.replay.view && cod4.replay.view.key === "2d"')
            time.sleep(1.5)
            setup = r'''((trails, heat) => { const R = cod4.replay, v = R.views['2d'], rs = R.d.rounds.filter(x => x.kind === 'round');
              R.setOption('trails', trails); v.heatUi.opts.cat = heat ? 'positions' : 'off'; v.heatUi.opts.upTo = heat ? true : v.heatUi.opts.upTo;
              if (R.pb.playing) R.pb.toggle(); R.seek(rs[Math.min(3, rs.length - 1)].start + 2000); R.invalidate(); return 1; })'''
            dur = 4000 if self.quick else 8000
            for cfg, trails, heat in (('default', False, False), ('trails+grenades+heatmap', True, True)):
                for speed in (1, 4):
                    p.ev('(%s)(%s, %s)' % (setup, json.dumps(trails), json.dumps(heat)))
                    time.sleep(0.6)
                    r = p.evj('(async () => { const R = cod4.replay; R.pb.speed = %d; R.pb.toggle(); const r = await __record(%d); R.pb.toggle(); R.pb.speed = 1; return JSON.stringify(r); })()' % (speed, dur), 120)
                    out['%s %dx' % (cfg, speed)] = r
                    print('  2d', cfg, speed, 'x', {k: r[k] for k in ('fps', 'frame', 'js')}, flush=True)
                # scrubbing: random seeks, each drawn at once (the timeline's drag)
                p.ev('(%s)(%s, %s)' % (setup, json.dumps(trails), json.dumps(heat)))
                out['scrub ' + cfg] = p.evj(r'''(() => { const R = cod4.replay, [a, b] = R.pb.range, ms = [], draw = []; let s = 12345; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
                  const v = R.view, od = v.draw.bind(v); let dms = 0; v.draw = t => { const t0 = performance.now(); od(t); dms += performance.now() - t0; };
                  for (let i = 0; i < 80; i++) { const t = a + rnd() * (b - a); dms = 0; const t0 = performance.now(); R.seek(t); R.frame(R.pb.t); ms.push(performance.now() - t0); draw.push(dms); }
                  v.draw = od; return JSON.stringify({ total: __stats(ms), viewDraw: __stats(draw) }); })()''')
                print('  2d scrub', cfg, out['scrub ' + cfg], flush=True)
            p.ev('(%s)(false, false)' % setup)
            # idle while paused: tasks per second (the loops that run without anything to draw)
            out['idlePaused'] = self.idle(p)
            # the details tabs: the first render (click -> the panel laid out and painted), then a re-open
            out['tabs'] = p.evj(r'''(async () => { const res = {}; document.getElementById('details-btn').click(); await __raf();
              for (const pass of ['first', 'again']) for (const b of document.querySelectorAll('#tabs button')) {
                const t0 = performance.now(); b.click(); document.body.offsetHeight; const t1 = performance.now(); await __raf(); await __raf();
                const panel = document.getElementById('tab-' + b.dataset.tab);
                // (a tab that loads its data first - Weapons: viewmodels.json - is done when its loading line is gone)
                for (let k = 0; k < 400 && panel.querySelector(':scope > .muted'); k++) await __sleep(25);
                if (panel.querySelector(':scope > .muted') === null) { await __raf(); await __raf(); }
                res[b.dataset.tab + ' ' + pass] = { sync: +(t1 - t0).toFixed(1), painted: +(performance.now() - t0).toFixed(1), nodes: panel.querySelectorAll('*').length };
              }
              document.getElementById('details-close').click(); return JSON.stringify(res); })()''', 120)
            print('  2d tabs', out['tabs'], flush=True)
            out['log'] = p.log()
        finally:
            b.close()
        return out

    def idle(self, p, seconds=3, frames=False):
        """paused: the main thread's task and script time per second; frames: the 3D frames rendered per second"""
        p.ev('(() => { const R = cod4.replay; if (R.pb.playing) R.pb.toggle(); __bench.quiet = true; return 1; })()')
        time.sleep(1)
        f0 = p.ev("(() => { const v = cod4.replay.views['3d']; return v ? v.renderer.info.render.frame : 0; })()") if frames else 0
        m0 = {x['name']: x['value'] for x in p.call('Performance.getMetrics')['metrics']}
        time.sleep(seconds)
        m1 = {x['name']: x['value'] for x in p.call('Performance.getMetrics')['metrics']}
        f1 = p.ev("(() => { const v = cod4.replay.views['3d']; return v ? v.renderer.info.render.frame : 0; })()") if frames else 0
        p.ev('__bench.quiet = false; 1')
        out = {'taskMsPerS': round((m1['TaskDuration'] - m0['TaskDuration']) * 1000 / seconds, 2), 'scriptMsPerS': round((m1['ScriptDuration'] - m0['ScriptDuration']) * 1000 / seconds, 2)}
        if frames:
            out['renderCallsPerS'] = round((f1 - f0) / seconds, 1)        # (renderer.render calls: each frame has several passes)
        return out

    # ------------------------------------------------------------------ 3D
    def view3d(self, maps=None, throttle=None):
        out = {}
        for m in maps or MAPS3D:
            b = self.browser(uncapped=True)
            try:
                p = b.page
                self.open_app(b, '?view=3d')
                if throttle:
                    p.call('Emulation.setCPUThrottlingRate', rate=throttle)
                self.load_file(b, MAPS3D[m])
                # the first view: play at once (every frame renders), shader compiles show as long frames
                p.ev('(() => { const R = cod4.replay; if (!R.pb.playing) R.pb.toggle(); return 1; })()')
                p.wait('__ready3d()', 400, 0.1)
                p.ev('__bench.marks.ready = performance.now(); 1')
                time.sleep(6)
                first = p.evj(r'''(() => { const B = __bench, w = B.marks.first3d || B.marks.world, ft = B.ft.filter(x => x[0] >= w && x[0] < w + 8000).map(x => x[1]);
                  const lt = B.longtasks.filter(x => x[0] >= w && x[0] < w + 8000);
                  return JSON.stringify({ frames: __stats(ft), over50: ft.filter(x => x > 50).length, over100: ft.filter(x => x > 100).length, longTasks: lt.length, longTaskMs: lt.reduce((a, x) => a + x[1], 0), programs: cod4.replay.views['3d'].renderer.info.programs.length }); })()''')
                r = {'firstView': first}
                dur = 4000 if self.quick else 8000
                pos = r'''((mode, speed, round) => { const R = cod4.replay, v = R.views['3d'], rs = R.d.rounds.filter(x => x.kind === 'round'); if (R.pb.playing) R.pb.toggle();
                  R.focus = null; v.setMode(mode); R.seek(rs[Math.min(round, rs.length - 1)].start + 3000); R.pb.speed = speed; return 1; })'''
                for name, mode, speed in (('fp 1x', 'fp', 1), ('fp 4x', 'fp', 4), ('follow 1x', 'follow', 1)):
                    p.ev('(%s)(%s, %d, 3)' % (pos, json.dumps(mode), speed))
                    time.sleep(1.5)
                    r[name] = p.evj('(async () => { const R = cod4.replay; R.pb.toggle(); const r = await __record(%d); R.pb.toggle(); R.pb.speed = 1; return JSON.stringify(r); })()' % dur, 120)
                    print('  3d', m, name, {k: r[name][k] for k in ('fps', 'frame', 'js', 'gpu', 'calls', 'tris')}, flush=True)
                    if name in ('fp 1x', 'follow 1x'):
                        # paused in this camera (first person is the default): the work per second without anything to show
                        r['idlePaused ' + mode] = self.idle(p, frames=True)
                # a free camera turning on the spot over the map (every frame renders; paused)
                r['free turn'] = p.evj(r'''(async () => { const R = cod4.replay, v = R.views['3d'], b = R.match.bbox, z = R.match.zRange;
                  v.cams.place((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z[1] + 200, 0, -25); await __sleep(500);
                  let a = 0, stop = false; const f = () => { if (stop) return; a += 1.5; v.cams.place((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z[1] + 200, a, -25); v.needsRender = true; requestAnimationFrame(f); };
                  const r = await __record(%d, f); stop = true; return JSON.stringify(r); })()''' % dur, 120)
                print('  3d', m, 'free turn', {k: r['free turn'][k] for k in ('fps', 'frame', 'js', 'gpu', 'calls', 'tris')}, flush=True)
                r['idlePaused free'] = self.idle(p, frames=True)
                # 2D <-> 3D: the click until the other view has drawn (both made already)
                r['switch'] = p.evj(r'''(async () => { const res = {}; const v3 = cod4.replay.views['3d'];
                  for (const k of [0, 1]) { let t0 = performance.now(); document.querySelector('#view-toggle [data-view="2d"]').click(); await __raf(); await __raf(); res['to2d' + k] = +(performance.now() - t0).toFixed(1);
                    const f0 = v3.renderer.info.render.frame; t0 = performance.now(); document.querySelector('#view-toggle [data-view="3d"]').click();
                    while (v3.renderer.info.render.frame === f0) await __raf(); await __raf(); res['to3d' + k] = +(performance.now() - t0).toFixed(1); await __sleep(300); }
                  return JSON.stringify(res); })()''', 60)
                # scrubbing in 3D: seek + the frame's JS + the render, finished on the GPU (1 pixel read back)
                r['scrub'] = p.evj(r'''(() => { const R = cod4.replay, v = R.views['3d'], gl = v.renderer.getContext(), px = new Uint8Array(4), [a, b] = R.pb.range, ms = []; let s = 777; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
                  v.setMode('fp');
                  for (let i = 0; i < 40; i++) { const t = a + rnd() * (b - a); const t0 = performance.now(); R.seek(t); R.frame(R.pb.t); v.renderFrame(0, 0, true); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms.push(performance.now() - t0); }
                  return JSON.stringify(__stats(ms)); })()''', 120)
                r['mem3d'] = p.evj('JSON.stringify(__mem3d())')
                p.call('HeapProfiler.collectGarbage')
                r['heapMB'] = round(p.ev('performance.memory.usedJSHeapSize') / 1048576, 1)
                r['process'] = b.memory()
                r['log'] = p.log()
                print('  3d', m, 'first', first, 'switch', r['switch'], 'scrub', r['scrub'], 'mem', r['mem3d'], flush=True)
                out[m] = r
            finally:
                b.close()
        return out

    # ------------------------------------------------------------------ memory over time and across demos
    def memory(self):
        b = self.browser()
        out = {}
        try:
            p = b.page
            self.open_app(b, '?view=3d')
            p.call('HeapProfiler.enable')

            def snap(label):
                p.call('HeapProfiler.collectGarbage')
                time.sleep(0.5)
                p.call('HeapProfiler.collectGarbage')
                info = p.evj('JSON.stringify({ heap: performance.memory.usedJSHeapSize / 1048576, mem3d: __mem3d && window.cod4 && cod4.replay ? __mem3d() : null, nodes: document.getElementsByTagName("*").length })')
                dc = p.call('Memory.getDOMCounters')
                out[label] = {'heapMB': round(info['heap'], 1), 'domNodes': dc.get('nodes'), 'listeners': dc.get('jsEventListeners'), 'mem3d': info['mem3d'], 'process': b.memory()}
                print('  memory', label, out[label]['heapMB'], 'MB heap', dc, flush=True)

            snap('page')
            first = MAPS3D['mp_strike']
            self.load_file(b, first)
            p.wait('__ready3d()', 400, 0.1)
            self.wait_idle(p, 2)
            snap('after load (strike, 3D)')
            play = 60 if self.quick else 300
            p.ev('(() => { const R = cod4.replay, v = R.views["3d"], rs = R.d.rounds.filter(x => x.kind === "round"); v.setMode("fp"); R.seek(rs[0].start); if (!R.pb.playing) R.pb.toggle(); return 1; })()')
            time.sleep(play)
            p.ev('(() => { const R = cod4.replay; if (R.pb.playing) R.pb.toggle(); return 1; })()')
            snap('after %d s playback' % play)
            self.load_file(b, MAPS3D['mp_crash'])
            p.wait('__ready3d()', 400, 0.1)
            self.wait_idle(p, 2)
            snap('after 2nd demo (crash, 3D)')
            self.load_file(b, first)
            p.wait('__ready3d()', 400, 0.1)
            self.wait_idle(p, 2)
            snap('after 1st demo again')
            self.load_file(b, MAPS3D['mp_crash'])
            p.wait('__ready3d()', 400, 0.1)
            self.wait_idle(p, 2)
            snap('after 2nd demo again')
            out['log'] = p.log()
        finally:
            b.close()
        self.res['memory'] = out

    def run(self, only):
        steps = {'pageload': self.pageload, 'parse': self.parse,
                 'demoload': lambda: self.res.__setitem__('demoload', self.demoload()),
                 '2d': lambda: self.res.__setitem__('view2d', self.view2d()),
                 '3d': lambda: self.res.__setitem__('view3d', self.view3d()),
                 'memory': self.memory,
                 'throttle': lambda: self.res.__setitem__('throttle4x', {'demoload': self.demoload(throttle=4), 'view2d': self.view2d(throttle=4),
                                                                         'view3d': self.view3d(['mp_strike'], throttle=4)})}
        for k in only:
            print('==', k, flush=True)
            t0 = time.time()
            try:
                steps[k]()
                (self.res.get('errors') or {}).pop(k, None)          # (an earlier run's error of this section: gone)
            except Exception as e:
                import traceback
                traceback.print_exc()
                self.res.setdefault('errors', {})[k] = repr(e)
            print('== %s done in %.0f s' % (k, time.time() - t0), flush=True)
            self.save()
        self.res['finished'] = time.strftime('%Y-%m-%d %H:%M:%S')
        self.save()


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    r = sub.add_parser('run')
    r.add_argument('tag')
    r.add_argument('--only', default='pageload,parse,demoload,2d,3d,memory,throttle')
    r.add_argument('--quick', action='store_true')
    r.add_argument('--port', type=int, default=8795)
    c = sub.add_parser('compare')
    c.add_argument('a')
    c.add_argument('b')
    a = ap.parse_args()
    if a.cmd == 'compare':
        import report
        print(report.compare(a.a, a.b))
        return
    srv = pages.make(a.port)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    Bench(a.tag, a.port, a.quick).run(a.only.split(','))


if __name__ == '__main__':
    main()
