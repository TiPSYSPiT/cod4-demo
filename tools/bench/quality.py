"""Quality baseline and regression check (tools/bench/README.md): the same pictures and data before and after a change.

    py tools/bench/quality.py capture <tag> [--only json,2d,3d] [--demos a.dm_1,b.dm_1] [--port 8796]
    py tools/bench/quality.py compare <baseTag> <tag> [--sheet out.jpg]

capture writes tools/bench/out/<tag>/quality/:
  json/<demo>.json            the app's JSON export of the demo (exactly what the Export button downloads)
  json/<demo>.digest.json     SHA-256 of every typed array of the parsed data (positions and the other columns), the
                              export's SHA-256, the derived data the views compute (heatmap points, trails, samples)
  2d/<demo>_<n>.png           the 2D map canvas at fixed match times and layer settings (also at device pixel ratio 2)
  3d/<map>_<n>.png            the 3D canvas (+ the HUD canvas drawn over it) at fixed times and cameras
  text/<demo>.json            the panels' text at each 2D time (clock, team panel, feed, score pill)
compare: JSON byte-identical, digests equal, per image the pixels that differ (any channel by >= 1), the largest
channel difference and the PSNR; the panels' text equal. Exit code 1 on any difference."""
import argparse, re, base64, hashlib, json, math, os, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
from cdp import Browser  # noqa: E402
import server as pages  # noqa: E402
from bench import ROOT, OUT, PROBE, DEMO_DIR, SMALL, LARGE, MAPS3D  # noqa: E402

# a dedicated worker's own script and imports: their requests finish on the worker's target, never on the page's (wait_idle / idle)
WORKER_RE = re.compile(r'Worker\.js(\?|$)')
# how many textures of the 3D view are on their way (js/view3d/textures.js loadingCount; 0 before the module is there)
TEXTURES_JS = "(async () => { try { const m = await import(new URL('js/view3d/textures.js', document.baseURI).href); return m.loadingCount ? m.loadingCount() : 0; } catch (e) { return 0; } })()"
SIZE = (1600, 900)
DEMOS = [SMALL, LARGE] + list(MAPS3D.values())

# the 2D: times picked from the demo itself (so they are the same in every version), each with several layer settings
TIMES_2D = r'''(() => { const R = cod4.replay, d = R.d, rs = d.rounds.filter(x => x.kind === 'round'); const out = [];
  const r = i => rs[Math.max(0, Math.min(rs.length - 1, i))];
  out.push(['round2+5s', r(1).start + 5000]); out.push(['mid+20s', r(Math.floor(rs.length / 2)).start + 20000]); out.push(['last+10s', r(rs.length - 1).start + 10000]);
  const ks = d.kills.filter(k => k.round >= 0 && !k.world && !k.suicide); if (ks.length) out.push(['kill+300', ks[Math.floor(ks.length / 3)].t + 300]);
  const nade = R.match.grenades.find(g => g.g.kind === 'smoke' && g.g.detonation); if (nade) out.push(['smoke+2s', nade.g.detonation.t + 2000]);
  const fr = R.match.grenades.find(g => g.g.kind === 'frag' && g.g.detonation); if (fr) out.push(['frag-200', fr.g.detonation.t - 200]);
  return JSON.stringify(out); })()'''
CONFIGS_2D = [('default', {}), ('trails', {'trails': True}), ('heat-positions', {'heat': 'positions'}), ('heat-kills', {'heat': 'kills', 'upTo': True}),
              ('lastknown', {'lastKnown': True}), ('rot1', {'rot': 1})]
SET_2D = r'''(async (t, c) => { const R = cod4.replay, v = R.views['2d'];
  if (R.pb.playing) R.pb.toggle();
  R.opts.trails = !!c.trails; R.opts.lastKnown = !!c.lastKnown;
  v.heatUi.opts.cat = c.heat || 'off'; v.heatUi.opts.upTo = !!c.upTo; v.heatLayer.invalidate && v.heatLayer.invalidate();
  v.renderer.setRotation(c.rot || 0);
  R.seek(t); R.frame(R.pb.t);
  await __raf(); R.frame(R.pb.t);
  const text = { clock: document.querySelector('#controls .clock').innerText, teams: document.getElementById('teams').innerText, head: document.getElementById('drawer-head').innerText,
    score: document.getElementById('overview').innerText, feedCurrent: (document.querySelector('#feed .map-ev.current') || {}).innerText || null, future: document.querySelectorAll('#feed .map-ev.future').length };
  return JSON.stringify({ png: v.renderer.canvas.toDataURL('image/png').split(',')[1], text }); })'''

# the 3D: fixed free cameras over the map (spawns, bomb sites; from entities.json) at a fixed time, and the demo's own
# scenes (first person at a kill, follow, a grenade, the sky)
SCENES_3D = r'''(() => { const R = cod4.replay, M = R.match, d = M.d, pov = d.meta.povClient;
  const ks = d.kills.filter(k => k.round >= 0);
  const own = ks.find(k => k.attacker === pov && !k.nade) || ks[0];
  const nade = ks.find(k => k.nade) || ks[Math.floor(ks.length / 2)];
  const rs = d.rounds.filter(x => x.kind === 'round');
  return JSON.stringify({ own: own.t, nade: nade.t, nadePos: M.deathPos(nade), round: rs[Math.min(2, rs.length - 1)].start + 8000, focus: pov }); })()'''
SHOT_3D = r'''(async (mode, t, place, focus, xray, RENDERS) => { const R = cod4.replay, v = R.views['3d'];
  if (R.pb.playing) R.pb.toggle();
  // (the 3D frame as the scene's passes leave it: the view draws the blurred backdrop of the page's glass panels into the
  // canvas under them - js/view3d/panelBlur.js - which is part of the page's look, not of the frame compared here)
  if (v.panelBlur) v.panelBlur.enabled = false;
  v.setXray(xray || 'off');
  R.focus = focus; R.seek(t);
  if (mode === 'free') { R.focus = null; v.setMode('free'); v.cams.place(...place); } else v.setMode(mode);
  R.seek(t); R.frame(R.pb.t);
  for (let i = 0; i < 14; i++) { v.needsRender = true; await __sleep(120); }
  R.frame(R.pb.t);
  // (the same state rendered RENDERS times: the GPU's own variation - a few pixels on alpha-tested foliage edges, by 1 - is
  // the comparison's tolerance: a pixel passes when it equals one of the base's renders)
  const pngs = [];
  for (let k = 0; k < RENDERS; k++) {
    v.renderFrame(0, 0, true);
    const c = v.renderer.domElement, h = v.hudCanvas;
    const out = document.createElement('canvas'); out.width = c.width; out.height = c.height;
    const g = out.getContext('2d'); g.drawImage(c, 0, 0); g.drawImage(h, 0, 0, c.width, c.height);
    pngs.push(out.toDataURL('image/png').split(',')[1]);
  }
  const labels = [...v.labels.querySelectorAll('*')].filter(e => !e.hidden && e.offsetParent !== null && e.childElementCount === 0).map(e => e.textContent + '@' + e.style.left + ',' + e.style.top).slice(0, 60);
  return JSON.stringify({ pngs, labels }); })'''
RENDERS = 5
# everything the 3D view loads after its start, before a picture is taken: the HUD's images, fonts and icons, the
# first-person weapon data, the kill feed's icons
HUD_READY = r'''(() => { const v = cod4.replay.views['3d'], h = v.hud;
  return !!(h.imgList && Object.keys(h.imgList).length && h.txt && h.icons && h.table && [...h.images.values()].every(i => i.ready) && v.feedAssets &&
    v.fx && v.fx.ready); })()'''

DIGEST = r'''(async () => { const d = cod4.data, R = cod4.replay;
  const hex = async buf => [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map(b => b.toString(16).padStart(2, '0')).join('');
  const out = { typed: {} };
  const walk = async (o, path, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    if (ArrayBuffer.isView(o)) { out.typed[path] = o.constructor.name + ':' + o.length + ':' + await hex(o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength)); return; }
    if (Array.isArray(o)) { if (o.length && ArrayBuffer.isView(o[0])) for (let i = 0; i < o.length; i++) await walk(o[i], path + '[' + i + ']', depth + 1); return; }
    for (const k of Object.keys(o)) await walk(o[k], path + '.' + k, depth + 1);
  };
  await walk(d, 'data', 0);
  const exp = JSON.stringify(Object.assign({}, d, { positions: '(omitted)' }), null, 1);
  out.exportSha = await hex(new TextEncoder().encode(exp));
  out.exportBytes = exp.length;
  // the derived data the views compute (the heatmap's points per category, trails and samples of every player)
  const enc = x => new TextEncoder().encode(JSON.stringify(x, (k, v) => ArrayBuffer.isView(v) ? Array.from(v) : v));
  out.heat = {};
  for (const cat of ['positions', 'kills', 'deaths', 'landings', 'smokes', 'shots']) { try { out.heat[cat] = await hex(enc(C4.heatPoints.build(d, cat))); } catch (e) { out.heat[cat] = 'error ' + e.message; } }
  const M = R.match, [a, b] = R.pb.range, samples = [], trails = [];
  for (const p of d.players) { if (!d.positions[p.client]) continue; for (let k = 0; k <= 40; k++) { const t = a + (b - a) * k / 40; samples.push(M.sampleAt(p.client, t)); trails.push(M.trailOf(p.client, t)); } }
  out.samples = await hex(enc(samples)); out.trails = await hex(enc(trails));
  out.match = await hex(enc({ grenades: M.grenades.map(g => [g.start, g.end, g.pts]), live: M.live, rect: M.rect, bbox: M.bbox, zRange: M.zRange }));
  return JSON.stringify({ digest: out, exp }); })()'''


def entity_views(m):
    """free cameras: an S&D spawn of each side and two bomb sites"""
    e = json.load(open(os.path.join(ROOT, 'maps3d', m, 'entities.json'), encoding='utf-8'))
    out = []
    for cls in ('mp_sd_spawn_attacker', 'mp_sd_spawn_defender'):
        s = next((x for x in e.get('spawns', []) if x.get('classname') == cls), None)
        if s:
            o = s['origin']
            out.append([o[0], o[1], o[2] + 60, (s.get('angles') or [0, 0, 0])[1], -8])
    sites = [x for x in e.get('objectives', []) if 'bombzone' in str(x.get('targetname', '')) or x.get('script_label') in ('_a', '_b')]
    seen = []
    for x in sites:
        o = x['origin']
        if any(abs(o[0] - a[0]) + abs(o[1] - a[1]) < 300 for a in seen):
            continue
        seen.append(o)
        yaw = 225.0
        out.append([o[0] - 260 * math.cos(math.radians(yaw)), o[1] - 260 * math.sin(math.radians(yaw)), o[2] + 120, yaw, -22])
        if len(seen) == 2:
            break
    return out


def unrecovered(p):
    """the failed requests whose URL never arrived (the browser cancels some now and then; the app's loaders try again)"""
    ok = {r['url'] for r in p.net.values() if r.get('status') and r.get('status') < 400 and r.get('t1') is not None and not r.get('failed')}
    return [[r['url'], r.get('failed')] for r in p.net.values() if r.get('failed') and r['url'] not in ok]


class Capture:
    def __init__(self, tag, port):
        self.dir = os.path.join(OUT, tag, 'quality')
        for k in ('json', '2d', '3d', 'text'):
            os.makedirs(os.path.join(self.dir, k), exist_ok=True)
        self.base = 'http://127.0.0.1:%d/cod4-demo/' % port
        self.cdp = 9900

    def browser(self, dpr=1):
        self.cdp += 1
        b = Browser(self.cdp, gpu=True, size=SIZE)
        if dpr != 1:
            b.page.call('Emulation.setDeviceMetricsOverride', width=SIZE[0], height=SIZE[1], deviceScaleFactor=dpr, mobile=False)
        b.page.call('Page.addScriptToEvaluateOnNewDocument', source=PROBE)
        return b

    def open(self, b, demo, view):
        from bench import JS_LIB
        b.goto(self.base + 'index.html?view=' + view, 'window.__bench && window.__bench.marks.usable != null', 120)
        b.page.ev(JS_LIB + '; 1')
        b.page.ev('window.cod4 = null; 1')
        b.set_file('#file-input', os.path.join(DEMO_DIR, demo))
        b.page.wait('window.cod4 && cod4.replay && cod4.replay.view && cod4.replay.view.key === %s' % json.dumps(view), 400, 0.1)

    def idle(self, p, quiet=1.5, timeout=60):
        """no request open for `quiet` seconds"""
        t0 = last = time.time()
        while time.time() - t0 < timeout:
            p.ev('1')
            if any(r.get('t1') is None and not r.get('failed') and r.get('url', '').startswith('http') and not WORKER_RE.search(r['url']) for r in p.net.values()):
                last = time.time()
            elif p.ev(TEXTURES_JS):
                last = time.time()            # (textures on their way: their requests come from a worker, they are not in this log)
            elif time.time() - last > quiet:
                return
            time.sleep(0.1)

    def save_png(self, sub, name, b64):
        open(os.path.join(self.dir, sub, name + '.png'), 'wb').write(base64.b64decode(b64))

    def json_and_2d(self, demo, dpr=1):
        for k in range(4):
            log = self._json_and_2d(demo, dpr)
            if log is not None:
                return log
            print('  2d', demo, 'captured again in a new browser', flush=True)
        raise RuntimeError('2D capture of %s failed 4 times (downloads)' % demo)

    def _json_and_2d(self, demo, dpr=1):
        name = demo.replace('.dm_1', '')
        b = self.browser(dpr)
        try:
            self.open(b, demo, '2d')
            p = b.page
            time.sleep(1.0)
            p.wait("cod4.replay.views['2d'].renderer.img || cod4.replay.views['2d'].renderer.image || true", 30)
            time.sleep(1.0)                                   # (the map image)
            if dpr == 1:
                r = p.evj(DIGEST, 300)
                open(os.path.join(self.dir, 'json', name + '.json'), 'w', encoding='utf-8', newline='\n').write(r['exp'])
                json.dump(r['digest'], open(os.path.join(self.dir, 'json', name + '.digest.json'), 'w'), indent=1, sort_keys=True)
            times = p.evj(TIMES_2D)
            texts = {}
            n = 0
            for label, t in times:
                for cname, c in (CONFIGS_2D if dpr == 1 else CONFIGS_2D[:3]):
                    r = p.evj('(%s)(%s, %s)' % (SET_2D, json.dumps(t), json.dumps(c)), 60)
                    key = '%s_%s_%s%s' % (name, label, cname, '' if dpr == 1 else '_dpr%g' % dpr)
                    self.save_png('2d', key, r['png'])
                    texts[key] = r['text']
                    n += 1
            json.dump(texts, open(os.path.join(self.dir, 'text', name + ('' if dpr == 1 else '_dpr%g' % dpr) + '.json'), 'w', encoding='utf-8'), indent=1, sort_keys=True, ensure_ascii=False)
            failed = unrecovered(p)
            if failed:
                print('  2d', name, 'failed downloads:', failed[:5], flush=True)
                return None
            log = p.log()
            print('  2d', name, 'dpr', dpr, n, 'images', 'console:', log[:4], flush=True)
            return log
        finally:
            b.close()

    def view3d(self, m, demo, retry=True):
        log = self._view3d(m, demo)
        for k in range(3 if retry else 0):
            if log is not None:
                break
            print('  3d', m, 'captured again in a new browser', flush=True)
            log = self._view3d(m, demo)
        if log is None:
            raise RuntimeError('3D capture of %s failed 4 times (downloads / HUD)' % m)
        return log

    def _view3d(self, m, demo):
        b = self.browser()
        try:
            self.open(b, demo, '3d')
            p = b.page
            p.wait('__ready3d()', 400, 0.2)
            try:
                p.wait(HUD_READY, 60, 0.2)
            except TimeoutError:
                # (the HUD's hud.json was not loaded - the browser cancelled the request, a known intermittent issue: the HUD
                # draws without its images and the view never becomes ready; captured again in a new browser)
                print('  3d', m, 'HUD images not loaded:', p.ev("JSON.stringify((h => ({ imgList: h.imgList && Object.keys(h.imgList).length, txt: !!h.txt, icons: !!h.icons, table: !!h.table }))(cod4.replay.views['3d'].hud))"), flush=True)
                return None
            self.idle(p)
            time.sleep(1)
            sc = p.evj(SCENES_3D)
            n = sc['nadePos'] or [0, 0, 0]
            shots = [('fp_fire', 'fp', sc['own'] - 80, None, None), ('fp_kill', 'fp', sc['own'] + 1500, None, None),
                     ('follow', 'follow', sc['round'], None, None), ('orbit', 'orbit', sc['round'], None, None),
                     ('nade', 'free', sc['nade'] + 120, [n[0] - 260, n[1] - 120, n[2] + 120, 25, -20], None),
                     ('sky', 'free', sc['round'], [n[0], n[1], n[2] + 300, 60, 12], None),
                     ('xray', 'free', sc['round'], [n[0] - 400, n[1] - 400, n[2] + 250, 45, -18], 'names')]
            for i, v in enumerate(entity_views(m)):
                shots.append(('cam%d' % i, 'free', sc['round'], v, None))
            labels = {}
            for s, mode, t, place, xray in shots:
                args = ','.join(json.dumps(a) for a in (mode, t, place, sc['focus'], xray, RENDERS))
                if os.environ.get('QVERBOSE'):
                    print('    shot', s, flush=True)
                p.evj('(%s)(%s)' % (SHOT_3D, args), 120)
                self.idle(p, 0.6)                     # (models / images this camera asked for: loaded, then the shot again)
                p.wait(HUD_READY, 60, 0.1)
                r = p.evj('(%s)(%s)' % (SHOT_3D, args), 120)
                for k, png in enumerate(r['pngs']):
                    self.save_png('3d', '%s_%s%s' % (m, s, '' if k == 0 else '~%d' % k), png)
                labels['%s_%s' % (m, s)] = r['labels']
            json.dump(labels, open(os.path.join(self.dir, 'text', m + '_3d_labels.json'), 'w', encoding='utf-8'), indent=1, ensure_ascii=False)
            failed = unrecovered(p)
            if failed:
                print('  3d', m, 'failed downloads:', failed[:5], flush=True)
                return None
            log = p.log()
            print('  3d', m, len(shots), 'images', 'console:', log[:4], flush=True)
            return log
        finally:
            b.close()

    def run(self, only, demos):
        logs = {}
        if 'json' in only or '2d' in only:
            for d in demos:
                logs[d] = self.json_and_2d(d)
            logs[SMALL + '@dpr2'] = self.json_and_2d(SMALL, 2)
        if '3d' in only:
            for m, d in MAPS3D.items():
                if d in demos:
                    logs[m + '@3d'] = self.view3d(m, d)
        json.dump(logs, open(os.path.join(self.dir, 'console.json'), 'w'), indent=1)


# ---------------------------------------------------------------------------------------------- compare
def chmax(d):
    """the largest channel difference per pixel (L mode); not convert('L'), whose luma rounds a difference of 1 in one channel to 0"""
    from PIL import ImageChops
    b = d.split()
    m = b[0]
    for x in b[1:]:
        m = ImageChops.lighter(m, x)
    return m


def img_diff(a, b, variants=()):
    """b against a. variants: further renders of a's state - a pixel of b counts as different only when it differs from a and
    from every variant (the GPU's own variation from render to render); its difference is then the one against a"""
    from PIL import Image, ImageChops
    A, B = Image.open(a).convert('RGBA'), Image.open(b).convert('RGBA')
    if A.size != B.size:
        return {'size': [A.size, B.size], 'diffPx': A.size[0] * A.size[1], 'maxDelta': 255, 'psnr': 0}
    d = ImageChops.difference(A, B)
    raw = chmax(d).point(lambda v: 255 if v else 0)
    zero = Image.new('RGBA', d.size, (0, 0, 0, 0))
    for v in variants:
        V = Image.open(v).convert('RGBA')
        if V.size != B.size:
            continue
        exact = chmax(ImageChops.difference(V, B)).point(lambda x: 255 if x == 0 else 0)    # where b equals this render (all channels)
        d = ImageChops.composite(zero, d, exact)
    bands = d.split()
    mx = max(x.getextrema()[1] for x in bands)
    # pixels where any channel differs
    anyd = ImageChops.lighter(ImageChops.lighter(bands[0], bands[1]), ImageChops.lighter(bands[2], bands[3]))
    hist = anyd.histogram()
    n = A.size[0] * A.size[1]
    diffpx = n - hist[0]
    se = sum(sum(c * (i * i) for i, c in enumerate(x.histogram())) for x in bands[:3])
    mse = se / (n * 3)
    out = {'diffPx': diffpx, 'diffPct': round(diffpx / n * 100, 4), 'maxDelta': mx, 'psnr': round(10 * math.log10(255 * 255 / mse), 2) if mse else 'inf'}
    if variants:
        out['renders'] = 1 + len(variants)
        out['rawDiffPx'] = n - raw.histogram()[0]          # (against the first render alone)
    return out


def compare(base, tag, sheet=None):
    A, B = os.path.join(OUT, base, 'quality'), os.path.join(OUT, tag, 'quality')
    bad = []
    rep = {'json': {}, 'digest': {}, 'images': {}, 'text': {}}
    for f in sorted(os.listdir(os.path.join(A, 'json'))):
        pa, pb = os.path.join(A, 'json', f), os.path.join(B, 'json', f)
        if not os.path.exists(pb):
            rep['json'][f] = 'missing'
            bad.append(f)
            continue
        if f.endswith('.digest.json'):
            da, db = json.load(open(pa)), json.load(open(pb))
            diffs = sorted(k for k in set(flat(da)) | set(flat(db)) if flat(da).get(k) != flat(db).get(k))
            rep['digest'][f] = 'equal' if not diffs else diffs[:20]
            if diffs:
                bad.append(f)
        else:
            ha, hb = sha(pa), sha(pb)
            rep['json'][f] = 'identical' if ha == hb else 'DIFFERENT'
            if ha != hb:
                bad.append(f)
    worst = []
    for sub in ('2d', '3d'):
        names = sorted(os.listdir(os.path.join(A, sub)))
        for f in names:
            if '~' in f:
                continue                              # (a further render of the same state: the tolerance)
            pb = os.path.join(B, sub, f)
            if not os.path.exists(pb):
                rep['images'][sub + '/' + f] = 'missing'
                bad.append(f)
                continue
            variants = [os.path.join(A, sub, x) for x in names if x.startswith(f[:-4] + '~')]
            r = img_diff(os.path.join(A, sub, f), pb, variants)
            rep['images'][sub + '/' + f] = r
            if r['diffPx']:
                bad.append(f)
                worst.append((r['diffPx'], sub, f))
    for f in sorted(os.listdir(os.path.join(A, 'text'))):
        pb = os.path.join(B, 'text', f)
        ta = json.load(open(os.path.join(A, 'text', f), encoding='utf-8'))
        tb = json.load(open(pb, encoding='utf-8')) if os.path.exists(pb) else None
        rep['text'][f] = 'equal' if ta == tb else 'DIFFERENT'
        if ta != tb:
            bad.append(f)
    imgs = [v for v in rep['images'].values() if isinstance(v, dict)]
    rep['summary'] = {'json files': len(rep['json']), 'json identical': sum(1 for v in rep['json'].values() if v == 'identical'),
                      'digests equal': sum(1 for v in rep['digest'].values() if v == 'equal'), 'digests': len(rep['digest']),
                      'images': len(rep['images']), 'images pixel-identical': sum(1 for v in imgs if v['diffPx'] == 0),
                      'largest channel delta': max([v['maxDelta'] for v in imgs] or [0]),
                      'most differing pixels': max([v['diffPx'] for v in imgs] or [0]),
                      'lowest PSNR': min([v['psnr'] for v in imgs if v['psnr'] != 'inf'] or ['inf']),
                      'text files equal': sum(1 for v in rep['text'].values() if v == 'equal'), 'text files': len(rep['text']),
                      'failures': len(bad)}
    os.makedirs(os.path.join(OUT, tag), exist_ok=True)
    json.dump(rep, open(os.path.join(OUT, tag, 'quality_vs_%s.json' % base), 'w'), indent=1)
    if sheet and worst:
        contact(A, B, sorted(worst, reverse=True)[:8], sheet)
    return rep, bad


def contact(A, B, rows, path):
    from PIL import Image, ImageChops
    W = 480
    ims = []
    for _, sub, f in rows:
        a = Image.open(os.path.join(A, sub, f)).convert('RGB')
        b = Image.open(os.path.join(B, sub, f)).convert('RGB')
        d = chmax(ImageChops.difference(a, b)).point(lambda v: 255 if v else 0).convert('RGB')
        h = int(a.height * W / a.width)
        ims.append([x.resize((W, h)) for x in (a, b, d)])
    H = sum(r[0].height for r in ims)
    s = Image.new('RGB', (3 * W, H))
    y = 0
    for r in ims:
        for i, x in enumerate(r):
            s.paste(x, (i * W, y))
        y += r[0].height
    s.save(path, quality=85)


def flat(d, pre=''):
    out = {}
    for k, v in d.items():
        if isinstance(v, dict):
            out.update(flat(v, pre + k + '.'))
        else:
            out[pre + k] = v
    return out


def sha(p):
    h = hashlib.sha256()
    with open(p, 'rb') as f:
        for c in iter(lambda: f.read(1 << 20), b''):
            h.update(c)
    return h.hexdigest()


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    c = sub.add_parser('capture')
    c.add_argument('tag')
    c.add_argument('--only', default='json,2d,3d')
    c.add_argument('--demos', default=','.join(DEMOS))
    c.add_argument('--port', type=int, default=8796)
    c.add_argument('--root', default=ROOT, help='the site to capture (default: this project; another copy of it for a baseline)')
    k = sub.add_parser('compare')
    k.add_argument('base')
    k.add_argument('tag')
    k.add_argument('--sheet')
    a = ap.parse_args()
    if a.cmd == 'compare':
        rep, bad = compare(a.base, a.tag, a.sheet)
        print(json.dumps(rep['summary'], indent=1))
        for f in bad[:30]:
            print('  differs:', f)
        sys.exit(1 if bad else 0)
    srv = pages.make(a.port, root=os.path.abspath(a.root))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    Capture(a.tag, a.port).run(a.only.split(','), a.demos.split(','))


if __name__ == '__main__':
    main()
