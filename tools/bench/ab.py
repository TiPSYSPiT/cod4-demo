"""A/B performance comparison, back to back: two copies of the site (A: the baseline - another copy of the project, e.g. a git
worktree of an earlier commit or an unpacked backup; B: this folder) measured alternately in the same time window, so that the
machine's own state (other programs on the GPU / CPU, power states - it moves frame times by up to 2x between runs made at
different times) affects both alike.

    git worktree add ../cod4-demo-base <commit>                        (one way to get the baseline)
    py tools/bench/ab.py <name> --a ../cod4-demo-base [--b .] [--only 3d,2d,parse,demoload] [--maps mp_strike,mp_crash] [--rounds 3]

Each round measures A then B (B then A in every second round); the report gives per number the median of the rounds for A and
B and the change. -> tools/bench/out/ab_<name>.json and .md"""
import argparse, json, os, statistics, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import server as pages  # noqa: E402
from bench import Bench, MAPS3D, OUT, ROOT  # noqa: E402

KEYS3D = [('fp 1x', 'frame', 'p50'), ('fp 1x', 'frame', 'p95'), ('fp 1x', 'js', 'p50'), ('fp 1x', 'js', 'p95'), ('fp 1x', 'gpu', 'p50'), ('fp 1x', 'fps'),
          ('fp 4x', 'frame', 'p50'), ('fp 4x', 'js', 'p50'), ('follow 1x', 'frame', 'p50'), ('follow 1x', 'js', 'p50'),
          ('free turn', 'frame', 'p50'), ('free turn', 'js', 'p50'), ('free turn', 'gpu', 'p50'), ('fp 1x', 'calls'),
          ('firstView', 'longTaskMs'), ('firstView', 'frames', 'max'), ('firstView', 'over50'), ('firstView', 'over100'),
          ('idlePaused fp', 'taskMsPerS'), ('idlePaused fp', 'renderCallsPerS'), ('scrub', 'p50'), ('switch', 'to3d1')]


def g(d, *p):
    for k in p:
        if not isinstance(d, dict) or k not in d:
            return None
        d = d[k]
    return d


def collect(side, key, val, store):
    store.setdefault(key, {}).setdefault(side, []).append(val)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('name')
    ap.add_argument('--a', required=True, help='the baseline: the folder of another copy of the site')
    ap.add_argument('--b', default=ROOT, help='the version to compare (default: this project)')
    ap.add_argument('--only', default='3d')
    ap.add_argument('--maps', default='mp_strike,mp_crash')
    ap.add_argument('--rounds', type=int, default=3)
    ap.add_argument('--nets', default='local', help='demoload: network profiles (local, cable)')
    a = ap.parse_args()
    roots = {'A': os.path.abspath(a.a), 'B': os.path.abspath(a.b)}
    for r in roots.values():
        if not os.path.isfile(os.path.join(r, 'index.html')):
            ap.error('no index.html in ' + r)
    ports = {'A': 8810, 'B': 8811}
    for s in 'AB':
        srv = pages.make(ports[s], root=roots[s])
        threading.Thread(target=srv.serve_forever, daemon=True).start()
    store = {}
    only = a.only.split(',')
    maps = a.maps.split(',')
    t0 = time.time()
    for r in range(a.rounds):
        for side in ('AB' if r % 2 == 0 else 'BA'):
            B = Bench('ab_' + side, ports[side], quick=True)
            print('round %d %s' % (r + 1, side), flush=True)
            if '3d' in only:
                res = B.view3d(maps)
                for m in maps:
                    for k in KEYS3D:
                        v = g(res.get(m), *k)
                        if v is not None:
                            collect(side, m + ' ' + ' '.join(k), v, store)
            if '2d' in only:
                res = B.view2d()
                for k in [x for x in res if x.endswith('x')]:
                    for q in (('frame', 'p50'), ('frame', 'p95'), ('js', 'p50'), ('js', 'p95'), ('js', 'p99')):
                        collect(side, '2d ' + k + ' ' + ' '.join(q), g(res, k, *q), store)
                for k in [x for x in res if x.startswith('scrub')]:
                    collect(side, '2d ' + k + ' p50', g(res, k, 'total', 'p50'), store)
                    collect(side, '2d ' + k + ' p95', g(res, k, 'total', 'p95'), store)
            if 'parse' in only:
                B.parse()
                for d, v in B.res['parse'].items():
                    collect(side, 'parse ' + d + ' worker(first)', v['worker'][0], store)
                    collect(side, 'parse ' + d + ' main warm', v['mainWarm'], store)
                    collect(side, 'parse ' + d + ' collector', v['collect'], store)
                    collect(side, 'parse ' + d + ' build', v['build'], store)
            if 'demoload' in only:
                # (the 3D loads of the maps given, on localhost: cold and warm caches)
                res = B.demoload(cases=[(MAPS3D[m], '3d') for m in maps], nets=a.nets.split(','))
                for k, v in res.items():
                    if 'marks' not in v:
                        continue
                    for mk in ('shown', 'view3d', 'world', 'first3d', 'fx'):
                        if mk in v['marks']:
                            collect(side, 'load ' + k + ' ' + mk, v['marks'][mk], store)
                    collect(side, 'load ' + k + ' longest task', v['longest'], store)
                    if v.get('afterFx'):
                        collect(side, 'load ' + k + ' after fx: longest task', v['afterFx']['longest'], store)
                        collect(side, 'load ' + k + ' after fx: long tasks ms', v['afterFx']['longTaskMs'], store)
                    if 'fxReady' in v['marks']:
                        collect(side, 'load ' + k + ' fxReady', v['marks']['fxReady'], store)
                    collect(side, 'load ' + k + ' long tasks ms', v['longTaskMs'], store)
    rows = []
    for k, v in store.items():
        A, Bv = v.get('A', []), v.get('B', [])
        if not A or not Bv:
            continue
        ma, mb = statistics.median(A), statistics.median(Bv)
        ch = (mb - ma) / ma * 100 if ma else 0
        rows.append([k, ma, mb, ch, A, Bv])
    out = {'name': a.name, 'roots': roots, 'rounds': a.rounds, 'minutes': round((time.time() - t0) / 60, 1), 'rows': rows}
    json.dump(out, open(os.path.join(OUT, 'ab_%s.json' % a.name), 'w'), indent=1)
    md = ['# A/B %s (A: %s, B: %s; %d rounds, medians)\n' % (a.name, roots['A'], roots['B'], a.rounds), '| number | A | B | change | A runs | B runs |', '|---|---|---|---|---|---|']
    for k, ma, mb, ch, A, Bv in rows:
        md.append('| %s | %s | %s | %+.0f %% | %s | %s |' % (k, round(ma, 1), round(mb, 1), ch, [round(x, 1) for x in A], [round(x, 1) for x in Bv]))
    text = '\n'.join(md) + '\n'
    open(os.path.join(OUT, 'ab_%s.md' % a.name), 'w', encoding='utf-8').write(text)
    print(text)


if __name__ == '__main__':
    main()
