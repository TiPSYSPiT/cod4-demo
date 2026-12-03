"""The benchmark's numbers as markdown tables: py tools/bench/report.py <tag> [<baseTag>] -> prints and writes out/<tag>/bench.md
With a base: each cell 'base -> now (change %)'."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'out')


def load(tag):
    return json.load(open(os.path.join(OUT, tag, 'bench.json')))


def g(d, *path, default=None):
    for k in path:
        if not isinstance(d, dict) or k not in d:
            return default
        d = d[k]
    return d


def cell(a, b=None, unit=''):
    if a is None and b is None:
        return '-'
    if b is None:
        return '%s%s' % (fmt(a), unit)
    if a is None:
        return '- -> %s%s' % (fmt(b), unit)
    ch = ''
    if isinstance(a, (int, float)) and isinstance(b, (int, float)) and a:
        pct = (b - a) / abs(a) * 100
        ch = ' (%+.0f %%)' % pct
    return '%s -> %s%s%s' % (fmt(a), fmt(b), unit, ch)


def fmt(v):
    if isinstance(v, float):
        return ('%.1f' % v) if abs(v) < 100 else ('%.0f' % v)
    return str(v)


def table(head, rows):
    out = ['| ' + ' | '.join(head) + ' |', '|' + '---|' * len(head)]
    for r in rows:
        out.append('| ' + ' | '.join(str(x) for x in r) + ' |')
    return '\n'.join(out) + '\n'


def rows_of(cur, base, spec, keys):
    rows = []
    for key in keys:
        r = [key.replace('|', ' · ')]
        for path, unit in spec:
            a = g(base, key, *path) if base is not None else None
            b = g(cur, key, *path)
            r.append(cell(a, b, unit) if base is not None else cell(b, None, unit))
        rows.append(r)
    return rows


def report(tag, basetag=None):
    cur = load(tag)
    base = load(basetag) if basetag else None
    B = (lambda *p: g(base, *p)) if base else (lambda *p: None)
    md = ['# Benchmark %s%s\n' % (tag, (' vs ' + basetag) if basetag else ''), 'Run %s - %s.\n' % (cur.get('started'), cur.get('finished'))]
    pl = cur.get('pageload')
    if pl:
        md.append('## Page load\n')
        rows = []
        for net, runs in pl.items():
            for i, r in enumerate(runs):
                b = B('pageload', net)[i] if B('pageload', net) else None
                f = lambda k, u='': cell(b.get(k) if b else None, r.get(k), u) if base else cell(r.get(k), None, u)
                rows.append([net + ' ' + r['kind'], f('requests'), f('wireKB', ' KB'), f('bodyKB', ' KB'), f('fcp', ' ms'), f('usable', ' ms'), f('load', ' ms'), f('longTasks'), f('scriptMs', ' ms')])
        md.append(table(['network, cache', 'requests', 'transferred', 'decoded', 'first paint', 'usable', 'load event', 'long tasks', 'script'], rows))
    pa = cur.get('parse')
    if pa:
        md.append('## Demo analysis (parser worker and its parts)\n')
        spec = [(('mb',), ' MB'), (('worker',), ' ms'), (('msPerMB',), ' ms/MB'), (('cloneMs',), ' ms'), (('parseBare',), ' ms'), (('collect',), ' ms'), (('build',), ' ms'), (('resultKB',), ' KB')]
        md.append(table(['demo', 'size', 'worker (3 runs)', 'per MB (best)', 'result clone', 'bare decode', 'collector', 'analysis (build)', 'result (JSON)'], rows_of(pa, B('parse'), spec, list(pa))))
    dl = cur.get('demoload')
    if dl:
        md.append('## Demo load (a file chosen -> ...; ms after the choice)\n')
        spec = [(('marks', 'shown'), ''), (('marks', 'view2d'), ''), (('marks', 'world'), ''), (('marks', 'first3d'), ''), (('marks', 'fx'), ''), (('wall',), ' s'),
                (('requests',), ''), (('wireMB',), ' MB'), (('longTasks',), ''), (('longest',), ' ms'), (('heapPeakMB',), ' MB'), (('process', 'renderer', 'private'), ' MB'), (('process', 'GPU', 'private'), ' MB')]
        md.append(table(['demo, view, network', 'shown', '2D drawn', '3D map in', 'first 3D frame', 'effects in', 'all loaded', 'requests', 'transferred', 'long tasks', 'longest task', 'JS heap peak', 'renderer memory', 'GPU process memory'],
                        rows_of(dl, B('demoload'), spec, list(dl))))
    v2 = cur.get('view2d')
    if v2:
        md.append('## 2D view (large demo)\n')
        keys = [k for k in v2 if k.endswith('x')]
        spec = [(('fps',), ''), (('frame', 'p50'), ' ms'), (('frame', 'p95'), ' ms'), (('frame', 'p99'), ' ms'), (('js', 'p50'), ' ms'), (('js', 'p95'), ' ms'), (('js', 'p99'), ' ms'), (('long50',), '')]
        md.append(table(['layers, speed', 'fps', 'frame p50', 'p95', 'p99', 'JS p50', 'JS p95', 'JS p99', 'frames > 50 ms'], rows_of(v2, B('view2d'), spec, keys)))
        sk = [k for k in v2 if k.startswith('scrub')]
        spec = [(('total', 'p50'), ' ms'), (('total', 'p95'), ' ms'), (('viewDraw', 'p50'), ' ms'), (('viewDraw', 'p95'), ' ms')]
        md.append(table(['scrubbing', 'seek + frame p50', 'p95', 'view draw p50', 'p95'], rows_of(v2, B('view2d'), spec, sk)))
        tabs = v2.get('tabs') or {}
        spec = [(('sync',), ' ms'), (('painted',), ' ms'), (('nodes',), '')]
        md.append(table(['details tab', 'click -> laid out', 'click -> painted', 'DOM nodes'], rows_of(tabs, B('view2d', 'tabs'), spec, list(tabs))))
        md.append('Idle while paused: %s ms of tasks per second.\n' % cell(B('view2d', 'idlePaused', 'taskMsPerS'), g(v2, 'idlePaused', 'taskMsPerS')) if base else
                  'Idle while paused: %s ms of tasks per second.\n' % g(v2, 'idlePaused', 'taskMsPerS'))
    v3 = cur.get('view3d')
    if v3:
        md.append('## 3D view\n')
        rows = []
        for m, r in v3.items():
            for k in ('fp 1x', 'fp 4x', 'follow 1x', 'free turn'):
                a, b = (B('view3d', m, k) if base else None), r.get(k)
                f = lambda *p, u='': cell(g(a, *p), g(b, *p), u) if base else cell(g(b, *p), None, u)
                rows.append([m + ' ' + k, f('fps'), f('frame', 'p50', u=' ms'), f('frame', 'p95', u=' ms'), f('frame', 'p99', u=' ms'), f('js', 'p50', u=' ms'), f('js', 'p95', u=' ms'),
                             f('gpu', 'p50', u=' ms'), f('gpu', 'p95', u=' ms'), f('calls'), f('tris'), f('long50')])
        md.append(table(['map, camera', 'fps', 'frame p50', 'p95', 'p99', 'JS p50', 'JS p95', 'GPU p50', 'GPU p95', 'draw calls', 'triangles', 'frames > 50 ms'], rows))
        rows = []
        for m, r in v3.items():
            a = B('view3d', m) if base else None
            f = lambda *p, u='': cell(g(a, *p), g(r, *p), u) if base else cell(g(r, *p), None, u)
            rows.append([m, f('firstView', 'over50'), f('firstView', 'over100'), f('firstView', 'frames', 'max', u=' ms'), f('firstView', 'longTaskMs', u=' ms'), f('firstView', 'programs'),
                         f('switch', 'to2d1', u=' ms'), f('switch', 'to3d1', u=' ms'), f('scrub', 'p50', u=' ms'), f('scrub', 'p95', u=' ms'), f('idlePaused fp', 'taskMsPerS', u=' ms/s'), f('idlePaused fp', 'renderCallsPerS'), f('idlePaused free', 'taskMsPerS', u=' ms/s'),
                         f('mem3d', 'texMB', u=' MB'), f('mem3d', 'geoMB', u=' MB'), f('mem3d', 'textures'), f('mem3d', 'meshes'), f('heapMB', u=' MB')])
        md.append(table(['map', 'first 8 s: frames > 50 ms', '> 100 ms', 'longest frame', 'long tasks', 'programs', '3D -> 2D', '2D -> 3D', 'scrub p50', 'scrub p95', 'paused, first person: tasks', 'renders/s', 'paused, free camera: tasks',
                         'textures (GPU)', 'geometry', 'textures', 'meshes', 'JS heap'], rows))
    me = cur.get('memory')
    if me:
        md.append('## Memory over time and across demos\n')
        keys = [k for k in me if k != 'log']
        spec = [(('heapMB',), ' MB'), (('domNodes',), ''), (('listeners',), ''), (('mem3d', 'gpuTextures'), ''), (('mem3d', 'gpuGeometries'), ''), (('mem3d', 'texMB'), ' MB'),
                (('process', 'renderer', 'private'), ' MB'), (('process', 'GPU', 'private'), ' MB')]
        md.append(table(['moment', 'JS heap (after GC)', 'DOM nodes', 'listeners', 'GPU textures', 'GPU geometries', 'texture memory', 'renderer process', 'GPU process'], rows_of(me, B('memory'), spec, keys)))
    th = cur.get('throttle4x')
    if th:
        md.append('## CPU throttled 4x\n')
        dlt = th.get('demoload') or {}
        spec = [(('marks', 'shown'), ' ms'), (('marks', 'first3d'), ' ms'), (('wall',), ' s'), (('longest',), ' ms')]
        md.append(table(['load', 'shown', 'first 3D frame', 'all loaded', 'longest task'], rows_of(dlt, B('throttle4x', 'demoload'), spec, list(dlt))))
        v = th.get('view2d') or {}
        spec = [(('fps',), ''), (('frame', 'p50'), ' ms'), (('frame', 'p95'), ' ms'), (('frame', 'p99'), ' ms'), (('js', 'p50'), ' ms'), (('js', 'p95'), ' ms')]
        md.append(table(['2D', 'fps', 'frame p50', 'p95', 'p99', 'JS p50', 'JS p95'], rows_of(v, B('throttle4x', 'view2d'), spec, [k for k in v if k.endswith('x')])))
        v = (th.get('view3d') or {}).get('mp_strike') or {}
        bb = B('throttle4x', 'view3d', 'mp_strike')
        spec = [(('fps',), ''), (('frame', 'p50'), ' ms'), (('frame', 'p95'), ' ms'), (('frame', 'p99'), ' ms'), (('js', 'p50'), ' ms'), (('js', 'p95'), ' ms'), (('gpu', 'p50'), ' ms')]
        md.append(table(['3D strike', 'fps', 'frame p50', 'p95', 'p99', 'JS p50', 'JS p95', 'GPU p50'], rows_of(v, bb, spec, [k for k in ('fp 1x', 'fp 4x', 'follow 1x', 'free turn') if k in v])))
    if cur.get('errors'):
        md.append('Errors: %s\n' % json.dumps(cur['errors']))
    text = '\n'.join(md)
    open(os.path.join(OUT, tag, 'bench%s.md' % ('_vs_' + basetag if basetag else '')), 'w', encoding='utf-8').write(text)
    return text


def compare(a, b):
    return report(b, a)


if __name__ == '__main__':
    if len(sys.argv) < 2 or sys.argv[1].startswith('-'):
        sys.exit(__doc__)
    print(report(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None))
