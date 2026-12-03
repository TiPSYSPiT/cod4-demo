"""CPU profiles of the hot paths (DevTools' sampling profiler), as tables of the functions with the most self time.

    py tools/bench/profile.py parse  [demo]          the analysis on the main thread (parser + collector + build)
    py tools/bench/profile.py 3d     [map] [mode]    the 3D view playing (fp / follow / free turn), 8 s
    py tools/bench/profile.py 2d     [demo]          the 2D view playing at 4x with trails + heatmap, 8 s
    py tools/bench/profile.py load3d [map]           opening a demo in 3D (the main thread from the file to the map in)

-> tools/bench/out/profiles/<kind>_<name>.json (top functions; the full .cpuprofile next to it, for DevTools)."""
import json, os, sys, threading, time
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import server as pages  # noqa: E402
from bench import Bench, MAPS3D, LARGE, OUT  # noqa: E402


def top(profile, n=40):
    nodes = {x['id']: x for x in profile['nodes']}
    self_us = {}
    dt = profile.get('timeDeltas') or []
    samples = profile.get('samples') or []
    for i, s in enumerate(samples):
        self_us[s] = self_us.get(s, 0) + (dt[i] if i < len(dt) else 0)
    by = {}
    total = sum(self_us.values()) or 1
    for nid, us in self_us.items():
        cf = nodes[nid]['callFrame']
        key = '%s %s:%d' % (cf['functionName'] or '(anonymous)', os.path.basename(cf['url'].split('?')[0]) or cf['url'], cf['lineNumber'] + 1)
        by[key] = by.get(key, 0) + us
    rows = sorted(by.items(), key=lambda kv: -kv[1])[:n]
    # per file
    files = {}
    for k, us in by.items():
        f = k.split(' ', 1)[1].rsplit(':', 1)[0]
        files[f] = files.get(f, 0) + us
    return {'totalMs': round(total / 1000), 'functions': [[k, round(us / 1000, 1), round(us / total * 100, 1)] for k, us in rows],
            'files': [[f, round(us / 1000), round(us / total * 100, 1)] for f, us in sorted(files.items(), key=lambda kv: -kv[1])[:20]]}


def main():
    if len(sys.argv) < 2 or sys.argv[1] not in ('parse', '3d', '2d', 'load3d'):
        sys.exit(__doc__)
    kind = sys.argv[1]
    arg = sys.argv[2] if len(sys.argv) > 2 else None
    port = 8797
    srv = pages.make(port)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    B = Bench('profiles', port, True)
    os.makedirs(os.path.join(OUT, 'profiles'), exist_ok=True)
    b = B.browser(uncapped=kind in ('3d', '2d'))
    p = b.page
    try:
        p.call('Profiler.enable')
        p.call('Profiler.setSamplingInterval', interval=200)
        if kind == 'parse':
            demo = arg or LARGE
            B.open_app(b)
            p.ev("window.__buf = null; fetch(%s).then(r => r.arrayBuffer()).then(b => { window.__buf = b; }); 1" % json.dumps(B.base + 'demos/' + demo))
            p.wait('window.__buf', 60)
            p.ev("C4.analyzeDemo(new Uint8Array(__buf.slice(0)), {name: 'x.dm_1'}); 1", 300)       # (warm the JIT as a long worker run does)
            p.call('Profiler.start')
            p.ev("C4.analyzeDemo(new Uint8Array(__buf.slice(0)), {name: 'x.dm_1'}); 1", 300)
            name = demo
        elif kind == 'load3d':
            m = arg or 'mp_strike'
            B.open_app(b, '?view=3d')
            p.call('Profiler.start')
            B.load_file(b, MAPS3D[m])
            p.wait('__ready3d()', 400, 0.2)
            B.wait_idle(p, 1.5)
            name = m
        elif kind == '3d':
            m = arg or 'mp_strike'
            mode = sys.argv[3] if len(sys.argv) > 3 else 'fp'
            B.open_app(b, '?view=3d')
            B.load_file(b, MAPS3D[m])
            p.wait('__ready3d()', 400, 0.2)
            B.wait_idle(p, 1.5)
            time.sleep(3)
            p.ev('''(() => { const R = cod4.replay, v = R.views['3d'], rs = R.d.rounds.filter(x => x.kind === 'round'); R.focus = null; v.setMode(%s); R.seek(rs[Math.min(3, rs.length - 1)].start + 3000); R.pb.toggle(); return 1; })()''' % json.dumps(mode))
            time.sleep(1.5)
            p.call('Profiler.start')
            time.sleep(8)
            name = m + '_' + mode
        elif kind == '2d':
            demo = arg or LARGE
            B.open_app(b, '?view=2d')
            B.load_file(b, demo)
            time.sleep(2)
            p.ev('''(() => { const R = cod4.replay, v = R.views['2d'], rs = R.d.rounds.filter(x => x.kind === 'round'); R.setOption('trails', true); v.heatUi.opts.cat = 'positions'; v.heatUi.opts.upTo = true;
              R.seek(rs[Math.min(3, rs.length - 1)].start + 2000); R.pb.speed = 4; R.pb.toggle(); return 1; })()''')
            time.sleep(1)
            p.call('Profiler.start')
            time.sleep(8)
            name = demo
        prof = p.call('Profiler.stop')['profile']
        base = os.path.join(OUT, 'profiles', '%s_%s' % (kind, name.replace('.dm_1', '')))
        json.dump(prof, open(base + '.cpuprofile', 'w'))
        t = top(prof)
        json.dump(t, open(base + '.json', 'w'), indent=1)
        print('total sampled ms', t['totalMs'])
        for f in t['files'][:14]:
            print('  %-40s %7d ms %5.1f %%' % tuple(f))
        print()
        for f in t['functions'][:40]:
            print('  %-70s %8.1f ms %5.1f %%' % tuple(f))
    finally:
        b.close()


if __name__ == '__main__':
    main()
