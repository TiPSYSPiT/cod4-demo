"""Impact mark scan: do the effect marks the 3D view draws lie on a surface, as the game's do?

    py tools/audit/marks_scan.py [--demo name ...] [--jobs 3] [--port 8870]

The game never draws a mark as a free quad: FX_CreateImpactMark -> FX_ImpactMark -> R_MarkFragments_* (KisakCOD
fx_marks.cpp, r_marks.cpp) clips the mark's box (origin +- radius along the three axes of the effect's frame) against
the world's triangles (and models') that face the mark's normal (R_MarkFragment_IsTriangleRejected: within 60 degrees),
and draws only those fragments. Where no surface is inside the box nothing is drawn. The 3D view (js/view3d/fx.js
addMarks / drawMarks) draws each mark as one flat quad on the plane of the effect's frame.

Per demo in demos/ (recursive), loaded in the viewer (headless Chrome, tools/bench): every mark of
FxSystem.marks, sampled at its centre and at 4 points half way to its edges, each traced along the mark's normal
against the viewer's own trace world (world without decals + prop collision, fx.js worldTracer):
  floating   no sample has a surface within 4 units of the quad's plane (the quad hangs in the air)
  partial    some samples have none (the quad sticks out over an edge or a step)
  ok         all samples on a surface
  orphaned   on a surface when made, but not at the end of its round (a script model's surface - glass, a car - is gone)
A mark the view clips onto the surfaces of its box (fx.js clipMark: craters, size >= MARK_CLIP_MIN) is not a quad and
counts as
  clipped    drawn as the fragments on the surfaces in its box
  empty      no surface in its box: not drawn (as in the game)
and every grenade detonation the server sent without a surface (dir byte 0, surface type 0: G_ExplodeMissile's 16 unit
trace down hit nothing - an air burst), with its height above the ground.

Also, for every map of assets/maps (no demo needed): the world's draw groups drawn translucent without a texture
(mapLoader.js makeMaterial's placeholder colours: water #3c5560 at 0.75, others #8a8a84) - the other kind of dark,
semi-transparent surface the view can show where the game shows something else.

Read-only. Prints a Markdown report, writes tools/audit/out/marks_scan.json and tools/audit/out/marks-scan.md."""
import argparse
import array
import json
import os
import queue
import sys
import threading
import time
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'bench'))
sys.dont_write_bytecode = True
import server as pages                  # noqa: E402
from quality import Capture             # noqa: E402
sys.path.insert(0, str(ROOT / 'tools' / 'export'))
from datafile import read_packed       # noqa: E402
from bench import DEMO_DIR              # noqa: E402

OUT = ROOT / 'tools' / 'audit' / 'out'
ON_SURFACE = 4.0                        # a sample within this distance of a surface (along the normal) is on it
AIRBURST_MIN = 16.0                     # G_ExplodeMissile's trace down: no surface within 16 units

SCAN_JS = r'''(async (ON, AIR) => {
  const R = cod4.replay, v = R.views['3d'], F = v.fx, M = R.match, d = M.d;
  for (let i = 0; i < 900 && !F.ready; i++) await __sleep(200);       // every shot traced (the bullet marks)
  const T = F.tracer;
  if (!T) return JSON.stringify({ error: 'no trace world' });
  T.build();
  const names = new Map([...F.batches].map(([k, b]) => [b, k]));
  const all = d.rounds || [], rounds = all.filter(r => r.kind === 'round');
  // [round number (or the segment's kind), seconds into it]
  const roundOf = rel => { const r = all.find(x => rel >= x.segStart && rel < x.segEnd); if (!r) return null;
    const i = rounds.indexOf(r); return [i < 0 ? r.kind : i + 1, Math.round((rel - (r.start != null && r.start <= rel ? r.start : r.segStart)) / 1000)]; };
  const segEnd = rel => { const r = all.find(x => rel >= x.segStart && rel < x.segEnd); return r ? r.segEnd - 1 : rel; };
  const add = (a, b, s) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // the distance from p to the first surface along -n (searched from 'up' in front of p to 'down' behind it), or null
  // (the trace world of a time: the script models - glass, cars - as they are then, fx.js tracerAt)
  const along = (p, n, up, down, tr = T) => { const a = add(p, n, up), h = tr.trace(a, add(p, n, -down)); return h ? dist(a, h.point) - up : null; };
  // a sample is on a surface within ON units, or within a 30% slope of its distance from the centre (a crater on uneven ground)
  const supported = (q, n, tr) => {
    const rt = q.rt, rb = q.rb, s = q.s0;
    return [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]].map(([a, b]) => {
      const x = add(add(q.p, rt, a * s), rb, b * s), tol = Math.max(ON, 0.3 * Math.hypot(a, b) * s), h = along(x, n, tol, tol, tr);
      return h != null && Math.abs(h) <= tol;
    });
  };
  const per = {}, airbursts = [];
  for (const m of F.marks || []) {
    const q = m.q, rt = q.rt, rb = q.rb, s = q.s0;
    const c = [rt[1] * rb[2] - rt[2] * rb[1], rt[2] * rb[0] - rt[0] * rb[2], rt[0] * rb[1] - rt[1] * rb[0]];
    const n = [-c[0], -c[1], -c[2]];                                   // the frame's axis 0 (the surface normal)
    const rel = m.begin - F.t0, at = F.tracerAt(rel);
    let cls;
    if (m.clip && F.clipMark) {                                        // (clipped onto its surfaces: fx.js clipMark)
      if (!m.frags) m.frags = F.clipMark(m);
      cls = m.frags.length ? 'clipped' : 'empty';
    } else { const on = supported(q, n, at); cls = on.every(Boolean) ? 'ok' : on.some(Boolean) ? 'partial' : 'floating'; }
    // on a surface when made, but that surface is gone before the round ends (a script model: glass broken, car blown up)
    if (cls === 'ok' && at !== T) { const later = supported(q, n, F.tracerAt(segEnd(rel))); if (!later.some(Boolean)) cls = 'orphaned'; }
    const name = names.get(m.batch) || '?';
    const e = per[name] || (per[name] = { ok: 0, partial: 0, floating: 0, orphaned: 0, clipped: 0, empty: 0, size: 0, examples: { partial: [], floating: [], orphaned: [] } });
    e[cls]++; e.size = Math.max(e.size, Math.round(s));
    if (e.examples[cls] && e.examples[cls].length < 4) {
      const ground = along(q.p, [0, 0, 1], 1, 4096, at);
      e.examples[cls].push({ p: q.p.map(Math.round), above: ground == null ? null : Math.round(ground), round: roundOf(rel), size: Math.round(s) });
    }
  }
  for (const g of d.grenades || []) {
    const det = g.detonation;
    if (!det || det.event == null || det.dir !== 0 || det.surf !== 0) continue;
    const o = [det.x, det.y, det.z], ground = along(o, [0, 0, 1], 1, 4096);
    airbursts.push({ weapon: g.weapon, p: o.map(Math.round), above: ground == null ? null : Math.round(ground), round: roundOf(det.t),
      mark: (F.marks || []).some(m => dist(m.q.p, o) < 2) });
  }
  return JSON.stringify({ map: d.meta && d.meta.map, marks: (F.marks || []).length, per, airbursts });
})'''


def demos(only):
    out = []
    for r, _, fs in os.walk(DEMO_DIR):
        for f in fs:
            if '.dm_' in f:
                out.append(os.path.relpath(os.path.join(r, f), DEMO_DIR).replace('\\', '/'))
    out.sort()
    return [d for d in out if not only or any(o in d for o in only)]


def scan_demo(cap, demo):
    b = cap.browser()
    try:
        cap.open(b, demo, '3d')
        p = b.page
        p.wait('__ready3d()', 400, 0.2)
        cap.idle(p)
        r = p.evj('(%s)(%g, %g)' % (SCAN_JS, ON_SURFACE, AIRBURST_MIN), 400)
        r['console'] = [x for x in p.log() if 'error' in json.dumps(x).lower()][:5]
        return r
    finally:
        b.close()


def placeholders(map_name):
    """the world's groups drawn translucent without a texture (makeMaterial's placeholder colour)"""
    wj = ROOT / 'maps3d' / map_name / 'world.json'
    if not wj.exists():
        return None
    w = json.loads(wj.read_text(encoding='utf-8'))
    out = []
    pos = idx = None
    for g in w['groups']:
        if g.get('texture') or g.get('noDraw') or g.get('shadowOnly'):
            continue
        if not (g.get('water') or g.get('blend') or g.get('decal')):
            continue                                       # (an opaque grey surface is not translucent)
        if pos is None:
            raw = read_packed(ROOT / 'maps3d' / map_name / 'world.bin')
            L = w['layout']
            pos = array.array('f'); pos.frombytes(raw[L['position']['offset']:L['position']['offset'] + L['position']['length']])
            idx = array.array('I'); idx.frombytes(raw[L['index']['offset']:L['index']['offset'] + L['index']['length']])
        lo, hi = [1e9] * 3, [-1e9] * 3
        for k in range(g['start'], g['start'] + g['count']):
            v = idx[k]
            for c in range(3):
                x = pos[3 * v + c]
                lo[c] = min(lo[c], x); hi[c] = max(hi[c], x)
        out.append({'material': g['material'], 'triangles': g['count'] // 3, 'blend': g.get('blend'), 'water': bool(g.get('water')),
                    'drawn': ('#3c5560 x 0.75' if g.get('water') else (g.get('color') or '#8a8a84')),
                    'bounds': [[round(x) for x in lo], [round(x) for x in hi]]})
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('--demo', nargs='*', default=[])
    ap.add_argument('--jobs', type=int, default=3)
    ap.add_argument('--port', type=int, default=8870)
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    todo = queue.Queue()
    for d in demos(a.demo):
        todo.put(d)
    results, lock = {}, threading.Lock()

    def worker(k):
        port = a.port + k
        srv = pages.make(port, cache=False)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        cap = Capture('marks_scan', port)
        cap.cdp = 9700 + 40 * k
        try:
            while True:
                try:
                    d = todo.get_nowait()
                except queue.Empty:
                    return
                t0 = time.time()
                for attempt in range(2):
                    try:
                        r = scan_demo(cap, d)
                        break
                    except Exception as e:      # (a browser that hung: once more in a new one)
                        r = {'error': repr(e)[:300]}
                with lock:
                    results[d] = r
                    fl = sum(e['floating'] for e in r.get('per', {}).values()); orph = sum(e.get('orphaned', 0) for e in r.get('per', {}).values())
                    print('%-55s %-16s %5.0fs  marks %5s  floating %3d  orphaned %3d  airbursts %d %s' % (d, r.get('map'), time.time() - t0, r.get('marks'), fl, orph,
                          len(r.get('airbursts', [])), r.get('error', '')), flush=True)
        finally:
            srv.shutdown()

    th = [threading.Thread(target=worker, args=(k,)) for k in range(a.jobs)]
    for t in th:
        t.start()
    for t in th:
        t.join()

    # per map
    maps = sorted(p.stem for p in (ROOT / 'assets' / 'maps').glob('mp_*.png'))
    by_map = defaultdict(lambda: {'demos': 0, 'marks': 0, 'per': defaultdict(lambda: {'ok': 0, 'partial': 0, 'floating': 0, 'orphaned': 0, 'clipped': 0, 'empty': 0, 'size': 0, 'examples': {'partial': [], 'floating': [], 'orphaned': []}}),
                                  'airbursts': 0, 'airburst_marks': 0, 'airburst_examples': [], 'errors': []})
    for d, r in sorted(results.items()):
        m = r.get('map') or '?'
        B = by_map[m]
        if r.get('error'):
            B['errors'].append(d + ': ' + r['error']); continue
        B['demos'] += 1; B['marks'] += r['marks']
        for name, e in r['per'].items():
            E = B['per'][name]
            for c in ('ok', 'partial', 'floating', 'orphaned', 'clipped', 'empty'):
                E[c] += e.get(c, 0)
            E['size'] = max(E['size'], e['size'])
            for c in ('partial', 'floating', 'orphaned'):
                for x in e['examples'][c]:
                    if len(E['examples'][c]) < 4:
                        E['examples'][c].append(dict(x, demo=d))
        B['airbursts'] += len(r['airbursts'])
        B['airburst_marks'] += sum(1 for x in r['airbursts'] if x['mark'])
        for x in r['airbursts']:
            if len(B['airburst_examples']) < 5:
                B['airburst_examples'].append(dict(x, demo=d))
    report = {'maps': {}, 'demos': results}
    md = ['# Impact mark scan', '', 'tools/audit/marks_scan.py, %s. A mark is "floating" when none of its 5 samples (centre, 4 half way to the edges) has a surface within %g units of its plane along its normal, "partial" when some have none. Air bursts: grenade detonations without a surface (dir byte 0, surface 0).' % (time.strftime('%Y-%m-%d %H:%M'), ON_SURFACE), '']
    for m in sorted(set(maps) | set(k for k in by_map if k != '?')):
        B = by_map.get(m)
        ph = placeholders(m)
        report['maps'][m] = {'scan': json.loads(json.dumps(B)) if B else None, 'placeholders': ph}
        md.append('## %s' % m)
        if not B or not B['demos']:
            md.append('- no demo in demos/ (marks come from a demo\'s explosions and shots: nothing to check)')
        else:
            S = lambda c: sum(e[c] for e in B['per'].values())
            md.append('- %d demo(s), %d marks: %d floating, %d partial, %d orphaned quads; %d clipped, %d empty (not drawn); %d air bursts (%d with a mark)' % (
                B['demos'], B['marks'], S('floating'), S('partial'), S('orphaned'), S('clipped'), S('empty'), B['airbursts'], B['airburst_marks']))
            for name, e in sorted(B['per'].items(), key=lambda kv: -(kv[1]['floating'] * 1e6 + kv[1]['orphaned'] * 1e3 + kv[1]['partial'])):
                if not (e['floating'] or e['partial'] or e['orphaned'] or e['clipped'] or e['empty']):
                    continue
                md.append('  - `%s` (size up to %d): ok %d, partial %d, floating %d, orphaned %d, clipped %d, empty %d' % (name, e['size'], e['ok'], e['partial'], e['floating'], e['orphaned'], e['clipped'], e['empty']))
                for c in ('floating', 'orphaned', 'partial'):
                    for x in e['examples'][c][:2]:
                        md.append('    - %s at %s, %s units above the ground, round %s at %ss (%s)' % (c, x['p'], x['above'], (x['round'] or ['?'])[0], (x['round'] or [0, '?'])[1], x['demo']))
            for x in B['airburst_examples'][:3]:
                md.append('  - air burst %s at %s, %s above the ground, round %s at %ss, mark drawn: %s (%s)' % (x['weapon'], x['p'], x['above'], (x['round'] or ['?'])[0], (x['round'] or [0, '?'])[1], x['mark'], x['demo']))
            for e in B['errors']:
                md.append('  - error: ' + e)
        if ph:
            for x in ph:
                md.append('- translucent untextured world surface `%s`: %d triangles, blend %s, drawn %s, bounds %s' % (x['material'], x['triangles'], x['blend'], x['drawn'], x['bounds']))
        md.append('')
    (OUT / 'marks_scan.json').write_text(json.dumps(report, indent=1), encoding='utf-8')
    (OUT / 'marks-scan.md').write_text('\n'.join(md) + '\n', encoding='utf-8')
    print('\n'.join(md))


if __name__ == '__main__':
    main()
