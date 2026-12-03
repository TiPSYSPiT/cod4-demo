"""Paired A/B of the 3D frame times: both versions loaded at the same time (two headless browsers), short recordings taken in
turn A, B, A, B, ... at the same demo moment and camera. The machine changes speed by up to 2x now and then (other programs, power
states); a pair is taken within seconds, so the median of the pairs' B / A ratios is robust against it.

    py tools/bench/abframes.py <name> --a <the other copy of the site> [--b .] [--maps mp_strike,mp_crash] [--pairs 8] [--modes fp1,fp4,follow,free]

-> tools/bench/out/abf_<name>.json / .md"""
import argparse, json, os, statistics, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import server as pages  # noqa: E402
from bench import Bench, MAPS3D, OUT, ROOT  # noqa: E402

MODES = {'fp1': ('fp', 1), 'fp4': ('fp', 4), 'follow': ('follow', 1), 'free': ('free', 0)}
SET = r'''((mode, speed) => { const R = cod4.replay, v = R.views['3d'], rs = R.d.rounds.filter(x => x.kind === 'round'); if (R.pb.playing) R.pb.toggle();
  R.focus = null; R.seek(rs[Math.min(3, rs.length - 1)].start + 3000);
  if (mode === 'free') { const b = R.match.bbox, z = R.match.zRange; v.cams.place((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z[1] + 200, 0, -25); }
  else v.setMode(mode);
  R.pb.speed = speed || 1; return 1; })'''
REC = r'''(async (mode, ms) => { const R = cod4.replay, v = R.views['3d'];
  let f = null, stop = false;
  if (mode === 'free') { const b = R.match.bbox, z = R.match.zRange; let a = 0; f = () => { if (stop) return; a += 1.5; v.cams.place((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z[1] + 200, a, -25); v.needsRender = true; requestAnimationFrame(f); }; }
  else R.pb.toggle();
  const r = await __record(ms, f); stop = true; if (mode !== 'free' && R.pb.playing) R.pb.toggle();
  return JSON.stringify({ frame: r.frame.p50, frame95: r.frame.p95, js: r.js.p50, js95: r.js.p95, gpu: r.gpu ? r.gpu.p50 : null, fps: r.fps, calls: r.calls }); })'''
PARK = r'''(() => { const R = cod4.replay, v = R.views['3d']; if (R.pb.playing) R.pb.toggle(); R.focus = null; const b = R.match.bbox, z = R.match.zRange;
  v.cams.place((b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, z[1] + 200, 0, -25); return 1; })()'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('--a', required=True, help='the version before: the folder of another copy of the site')
    ap.add_argument('--b', default=ROOT, help='the version to compare (default: this project)')
    ap.add_argument('--maps', default='mp_strike,mp_crash')
    ap.add_argument('--pairs', type=int, default=8)
    ap.add_argument('--modes', default='fp1,fp4,follow,free')
    ap.add_argument('--ms', type=int, default=3000)
    a = ap.parse_args()
    roots = {'A': os.path.abspath(a.a), 'B': os.path.abspath(a.b)}
    for r in roots.values():
        if not os.path.isfile(os.path.join(r, 'index.html')):
            ap.error('no index.html in ' + r)
    ports = {'A': 8812, 'B': 8813}
    for s in 'AB':
        srv = pages.make(ports[s], root=roots[s])
        threading.Thread(target=srv.serve_forever, daemon=True).start()
    res = {}
    for m in a.maps.split(','):
        pages_ = {}
        browsers = []
        try:
            for s in 'AB':
                B = Bench('abf_' + s, ports[s], quick=True)
                b = B.browser(uncapped=True)
                browsers.append(b)
                B.open_app(b, '?view=3d')
                B.load_file(b, MAPS3D[m])
                b.page.wait('__ready3d()', 400, 0.2)
                B.wait_idle(b.page, 2)
                b.page.ev(PARK)
                pages_[s] = b.page
            time.sleep(3)
            for mode in a.modes.split(','):
                cm, speed = MODES[mode]
                rows = []
                for k in range(a.pairs):
                    pair = {}
                    for s in ('AB' if k % 2 == 0 else 'BA'):
                        p = pages_[s]
                        p.ev('(%s)(%s, %d)' % (SET, json.dumps(cm), speed))
                        time.sleep(0.8)
                        pair[s] = p.evj('(%s)(%s, %d)' % (REC, json.dumps(cm), a.ms), 60)
                        p.ev(PARK)
                    rows.append(pair)
                    print(m, mode, k, 'A js %.1f frame %.1f | B js %.1f frame %.1f' % (pair['A']['js'], pair['A']['frame'], pair['B']['js'], pair['B']['frame']), flush=True)
                out = {}
                for key in ('frame', 'frame95', 'js', 'js95', 'gpu', 'fps', 'calls'):
                    rat = [r['B'][key] / r['A'][key] for r in rows if r['A'].get(key) and r['B'].get(key)]
                    if rat:
                        out[key] = {'A': statistics.median(r['A'][key] for r in rows if r['A'].get(key) is not None),
                                    'B': statistics.median(r['B'][key] for r in rows if r['B'].get(key) is not None),
                                    'ratio': statistics.median(rat), 'ratios': [round(x, 3) for x in rat]}
                res[m + ' ' + mode] = out
        finally:
            for b in browsers:
                b.close()
    json.dump({'roots': roots, 'pairs': a.pairs, 'res': res}, open(os.path.join(OUT, 'abf_%s.json' % a.name), 'w'), indent=1)
    md = ['# Paired A/B %s (A: %s, B: %s; %d pairs; median of the pairs\' B/A)\n' % (a.name, roots['A'], roots['B'], a.pairs),
          '| map, camera | number | A (median) | B (median) | B/A (median of pairs) | pairs B/A |', '|---|---|---|---|---|---|']
    for k, out in res.items():
        for key, v in out.items():
            md.append('| %s | %s | %.2f | %.2f | %+.1f %% | %s |' % (k, key, v['A'], v['B'], (v['ratio'] - 1) * 100, v['ratios']))
    text = '\n'.join(md) + '\n'
    open(os.path.join(OUT, 'abf_%s.md' % a.name), 'w', encoding='utf-8').write(text)
    print(text)


if __name__ == '__main__':
    main()
