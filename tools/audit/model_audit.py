"""Player model and weapon audit: every exported character part, weapon and carried model that the demos (or the game's character
scripts) use, checked against what the 3D view needs to draw it like the game. Read-only; prints a table, writes
tools/audit/out/model_audit.json and the Markdown report (default tools/audit/out/model-audit.md).

    py tools/audit/model_audit.py [--inventory tools/audit/out/models.json] [--raw <cod4-ff output>/common_mp/raw] [--md file]

Inputs: maps3d/_characters (index.json, the models' json / bin, weapons.json, viewmodels.json, anims.json); the demos' use from
tools/audit/out/models.json (node tools/audit/model_inventory.mjs - bodies, heads, their combinations, weapons held); the game's
character scripts (character/character_mp_*.gsc of common_mp.ff, as the fast file extractor writes them: setModel + attach) for the
combinations the game itself makes.

Per model:
  surfaces    every surface has a material; its index range lies in the index buffer; every index names a vertex; the LODs (meta.lods)
              cover every surface once, LOD 0 first
  materials   a drawn surface (not noDraw / shadowOnly) has a colour map and the file is there - otherwise "missing" with the cause:
              a reference to another zone's material (the name starts with ',') or no colour map resolved; alpha test or blending on
              a colour map without alpha (the cut-out / blend has nothing to work with)
  skin        per vertex the weights add up to 1 (255 +- 3 of the uint8 weights), every bone index names a bone of the model
  geometry    normals of length ~1, texture coordinates finite and of a sane size
  bones       (heads) the bones the head shares with each body it is combined with: the head's bind pose of each shared bone
              relative to its shared parent against the body's (a different offset puts the head part off the body's bone); the
              head's own bones that the game's animations move (they need their rotation and translation tracks)
  weapons     each held weapon's world models (all camouflage variants) and knife exported; a muzzle tag (tag_flash) on guns
  --poses     the attachment check in a browser: every head combination of the scripts posed by ten game animations (stand, run,
              crouch, crouch run, prone, crawl, sprint, jump, two deaths), the head's helmet chain against its bind place on the head
"""
import argparse
import array
import glob
import json
import math
import os
import re
import sys
from collections import Counter, defaultdict

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
CH = os.path.join(ROOT, 'maps3d', '_characters')
M3 = os.path.join(ROOT, 'maps3d')


def jload(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


# ---------- quaternion helpers (x, y, z, w) ----------
def qmul(a, b):
    ax, ay, az, aw = a
    bx, by, bz, bw = b
    return (aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx,
            aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz)


def qinv(a):
    return (-a[0], -a[1], -a[2], a[3])


def qrot(q, v):
    return qmul(qmul(q, (v[0], v[1], v[2], 0.0)), qinv(q))[:3]


def qangle(a, b):
    """angle between two rotations (degrees)"""
    d = abs(sum(x * y for x, y in zip(a, b)))
    return math.degrees(2 * math.acos(min(1.0, d)))


def local_of(bones, i):
    """local transform of bone i relative to its parent (the meta's pos / quat are model space)"""
    b = bones[i]
    if b['parent'] < 0:
        return tuple(b['pos']), tuple(b['quat'])
    p = bones[b['parent']]
    pq = qinv(tuple(p['quat']))
    return qrot(pq, [b['pos'][k] - p['pos'][k] for k in range(3)]), qmul(pq, tuple(b['quat']))


# ---------- model data ----------
class Model:
    def __init__(self, name, entry):
        self.name = name
        self.entry = entry
        self.meta = jload(os.path.join(CH, entry['file']))
        self.bin_path = os.path.join(CH, self.meta['file'])
        self._data = None

    def arr(self, key, code):
        if self._data is None:
            with open(self.bin_path, 'rb') as f:
                self._data = f.read()
        s = self.meta['sections'].get(key)
        if not s or not s['length']:
            return None
        a = array.array(code)
        a.frombytes(self._data[s['offset']:s['offset'] + s['length']])
        return a


def check_model(m, problems):
    """problems: list of (part, status, cause) appended to"""
    meta, name = m.meta, m.name
    S = meta['surfaces']
    mats = meta.get('materials') or []
    nv = meta.get('vertexCount') or 0
    idx = m.arr('index', 'H')
    pos = m.arr('position', 'f')
    nv = len(pos) // 3 if pos is not None else nv
    # surfaces and LODs
    covered = Counter()
    lods = meta.get('lods') or [{'surfaceStart': 0, 'surfaceCount': len(S)}]
    for L in lods:
        for j in range(L['surfaceStart'], L['surfaceStart'] + L['surfaceCount']):
            covered[j] += 1
    if lods[0]['surfaceStart'] != 0:
        problems.append((name, 'wrong', 'LOD 0 does not start at surface 0'))
    for k, s in enumerate(S):
        if covered[k] != 1:
            problems.append((name, 'wrong', 'surface %d in %d LODs' % (k, covered[k])))
        if s['indexStart'] + s['indexCount'] > len(idx) or s['indexCount'] % 3:
            problems.append((name, 'wrong', 'surface %d index range outside the index buffer' % k))
        if s['material'] < 0 or s['material'] >= len(mats):
            problems.append((name, 'missing', 'surface %d has no material' % k))
    if idx is not None and len(idx) and max(idx) >= nv:
        problems.append((name, 'wrong', 'an index names vertex %d of %d' % (max(idx), nv)))
    # materials of the surfaces
    seen = set()
    for k, s in enumerate(S):
        if s['material'] < 0 or s['material'] >= len(mats) or s['material'] in seen:
            continue
        seen.add(s['material'])
        x = mats[s['material']]
        if x.get('noDraw') or x.get('shadowOnly'):
            continue
        mn = x.get('name', '?')
        if not x.get('texture'):
            cause = ('material reference "%s" (another zone\'s material) not resolved: no colour map' % mn) if mn.startswith(',') else \
                    ('material "%s": no colour map resolved' % mn)
            problems.append((name + ' / ' + mn, 'missing', cause))
            continue
        if not os.path.exists(os.path.join(M3, x['texture'])):
            problems.append((name + ' / ' + mn, 'missing', 'colour map file %s not there' % x['texture']))
        for slot in ('normalMap', 'specularMap'):
            if x.get(slot) and not os.path.exists(os.path.join(M3, x[slot])):
                problems.append((name + ' / ' + mn, 'missing', '%s file %s not there' % (slot, x[slot])))
        if x.get('alphaTest') and not x.get('textureAlpha'):
            # (the export drops an alpha channel only when it is opaque everywhere: the game's image has none either, its alpha
            # test passes everywhere - drawn opaque, as in the game)
            problems.append((name + ' / ' + mn, 'info', 'alpha test %s on an opaque colour map: drawn opaque, as the game does' % x.get('alphaTest')))
    # skin
    si, sw = m.arr('skinIndex', 'B'), m.arr('skinWeight', 'B')
    nb = len(meta['bones'])
    if si is not None and sw is not None:
        bad_sum = bad_idx = 0
        for v in range(len(sw) // 4):
            w = sw[4 * v:4 * v + 4]
            if abs(sum(w) - 255) > 3:
                bad_sum += 1
            for j in range(4):
                if w[j] and si[4 * v + j] >= nb:
                    bad_idx += 1
        if bad_sum:
            problems.append((name, 'wrong', '%d vertices whose weights do not add up to 1' % bad_sum))
        if bad_idx:
            problems.append((name, 'wrong', '%d weights name a bone the model does not have' % bad_idx))
    # geometry
    nrm = m.arr('normal', 'b')
    if nrm is not None:
        zero = sum(1 for v in range(len(nrm) // 4) if (nrm[4 * v] ** 2 + nrm[4 * v + 1] ** 2 + nrm[4 * v + 2] ** 2) < 60 ** 2)
        if zero:
            problems.append((name, 'wrong', '%d normals far from unit length' % zero))
    uv = m.arr('uv', 'f')
    if uv is not None:
        odd = sum(1 for t in uv if not math.isfinite(t) or abs(t) > 64)
        if odd:
            problems.append((name, 'wrong', '%d texture coordinates not finite or > 64' % odd))


def shared_bone_check(head, body, problems, tol_pos=0.05, tol_deg=0.5):
    """the head's bind of each bone it shares with the body, relative to the shared parent, against the body's"""
    hb, bb = head.meta['bones'], body.meta['bones']
    bi = {b['name']: i for i, b in enumerate(bb)}
    worst = (0.0, 0.0, None)
    for i, b in enumerate(hb):
        if b['name'] not in bi or b['parent'] < 0 or hb[b['parent']]['name'] not in bi:
            continue
        j = bi[b['name']]
        if bb[j]['parent'] < 0 or bb[bb[j]['parent']]['name'] != hb[b['parent']]['name']:
            continue
        (hp, hq), (bp, bq) = local_of(hb, i), local_of(bb, j)
        dp = math.dist(hp, bp)
        da = qangle(hq, bq)
        if dp > worst[0] or da > worst[1]:
            worst = (max(dp, worst[0]), max(da, worst[1]), b['name'])
    if worst[0] > tol_pos or worst[1] > tol_deg:
        problems.append(('%s on %s' % (head.name, body.name), 'info',
                         'shared bone bind differs from the body (up to %.2f units, %.1f deg at %s; the head is drawn on the body\'s bones)' % worst))
    return worst


def pose_check(port):
    """turntable.js attachmentReport() in a browser on this checkout (tools/bench: its server and Chrome)"""
    import threading
    sys.path.insert(0, os.path.join(ROOT, 'tools', 'bench'))
    import server as pages
    from bench import Bench
    srv = pages.make(port, cache=False)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    B = Bench('model_audit', port, True)
    b = B.browser()
    try:
        B.open_app(b)
        return b.page.evj("(async () => JSON.stringify(await (await import('./js/view3d/turntable.js')).attachmentReport()))()", 600)
    finally:
        b.close()
        srv.shutdown()


def script_combos(raw):
    """(body, head or None, script) of the game's character scripts"""
    out = []
    for f in sorted(glob.glob(os.path.join(raw, 'character', 'character_mp_*.gsc'))):
        s = open(f, encoding='utf-8', errors='replace').read()
        main = s.split('precache()')[0]
        body = re.findall(r'setModel\("([^"]+)"\)', main)
        heads = re.findall(r'attach\("([^"]+)"', main)
        if body:
            out.append((body[0], heads[0] if heads else None, os.path.basename(f)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--inventory', default=os.path.join(HERE, 'out', 'models.json'))
    ap.add_argument('--raw', help='the rawfiles of common_mp.ff as the fast file extractor (cod4-ff) writes them, <its output>/'
                    'common_mp/raw: adds the combinations of the game\'s character scripts; without it only the demos\' are checked')
    ap.add_argument('--md', default=os.path.join(HERE, 'out', 'model-audit.md'))
    ap.add_argument('--poses', action='store_true', help='also the attachment check in a browser (turntable.js attachmentReport; '
                    'tools/bench drives Chrome)')
    ap.add_argument('--port', type=int, default=8797)
    a = ap.parse_args()
    idx = jload(os.path.join(CH, 'index.json'))
    inv = jload(a.inventory) if os.path.exists(a.inventory) else {}
    weapons = jload(os.path.join(CH, 'weapons.json'))
    views = jload(os.path.join(CH, 'viewmodels.json'))
    anims = jload(os.path.join(CH, 'anims.json'))
    rows = []                                         # (part, status, cause)
    models = {}

    def model(n):
        if n not in models:
            models[n] = Model(n, idx[n]) if n in idx and os.path.exists(os.path.join(CH, idx[n]['file'])) else None
        return models[n]

    # the combinations: the game's scripts and the demos'
    combos = {}
    if a.raw and not os.path.isdir(os.path.join(a.raw, 'character')):
        ap.error('--raw: no character/ folder in ' + a.raw)
    if not a.raw:
        print('no --raw: the combinations of the game\'s character scripts are not checked, only the demos\'')
    else:
        for body, head, script in script_combos(a.raw):
            combos.setdefault((body, head), set()).add('script ' + script.replace('.gsc', ''))
    for c in inv.get('combos', []):
        combos.setdefault((c['body'], c['head']), set()).update('demo ' + m for m in c['maps'])
    used = set()
    for body, head in combos:
        used.add(body)
        if head:
            used.add(head)
    for k in ('bodies', 'heads'):
        for r in inv.get(k, []):
            used.add(r['name'])
    # the head-only bones the game's animations move
    animated = defaultdict(set)
    for c in anims['clips'].values():
        for t in c['tracks']:
            animated[t[0]].add(t[1])
    # weapons held in the demos: world models (every variant), knife, the first-person gun and hands
    held = [w['name'] for w in inv.get('weapons', [])]
    weapon_models = {}
    for w in held:
        e = weapons['weapons'].get(w) or weapons['weapons'].get(w + '_mp')
        if not e:
            rows.append(('weapon ' + w, 'missing', 'not in weapons.json'))
            continue
        for v, n in enumerate(e.get('models') or []):
            if n:
                weapon_models.setdefault(n, set()).add(w)
        if e.get('knife'):
            weapon_models.setdefault(e['knife'], set()).add(w + ' (knife)')
        vm = views.get('weapons', {}).get(w) or views.get('weapons', {}).get(w + '_mp')
        if vm:
            for n in (vm.get('gun'), vm.get('hands')):
                if n:
                    weapon_models.setdefault(n, set()).add(w + ' (view)')
    for n in ('prop_suitcase_bomb',):
        weapon_models.setdefault(n, set()).add('carried bomb')

    names = sorted(used) + sorted(set(weapon_models) - used)
    status = {}
    for n in names:
        m = model(n)
        if m is None:
            rows.append((n, 'missing', 'not exported (maps3d/_characters)'))
            status[n] = 'missing'
            continue
        before = len(rows)
        check_model(m, rows)
        kind = m.meta.get('kind')
        if kind == 'head':
            own = [b['name'] for b in m.meta['bones'] if b['name'] in animated and not any(b['name'] == x['name'] for x in (model('body_mp_usmc_assault') or m).meta['bones'])]
            if own:
                key = [o for o in own if o in ('j_head_end', 'j_helmet', 'j_jaw')]
                rows.append((n, 'info', '%d own bones moved by the game\'s animations, %d with translation tracks (%s): rotation and '
                             'translation applied (characters.js)' % (len(own), sum('t' in animated[o] for o in own),
                                                                     ', '.join('%s %s' % (o, '+'.join(sorted(animated[o]))) for o in key))))
        if kind == 'weapon' and n in weapon_models and not any('knife' in u or 'view' in u for u in weapon_models[n]):
            bones = [b['name'] for b in m.meta['bones']]
            if not any(b in bones for b in ('tag_flash',)) and not re.search(r'c4|claymore|grenade|frag|flash|smoke|concussion|rpg|knife|bomb|briefcase', n):
                rows.append((n, 'info', 'no tag_flash (muzzle flash / tracer start falls back)'))
        status[n] = 'ok' if not any(r[1] in ('missing', 'wrong') for r in rows[before:]) else 'problem'
    # head on body: shared bones
    for (body, head), src in sorted(combos.items(), key=lambda x: (x[0][0], x[0][1] or '')):
        if head and model(body) and model(head):
            shared_bone_check(model(head), model(body), rows)
    for w in weapons.get('missing', []):
        rows.append((w, 'missing', 'world model not in the game\'s zones (weapons.json missing)'))
    poses = pose_check(a.port) if a.poses else None
    if poses is not None:
        bad = defaultdict(list)
        for r in poses:
            if r.get('error'):
                rows.append((r['combo'], 'missing', 'not loaded: ' + r['error']))
            elif r['dPos'] > 0.5:
                bad[r['combo']].append(r)
        n_clips = len({r.get('clip') for r in poses})
        for combo, rs in sorted(bad.items()):
            w = max(rs, key=lambda r: r['dPos'])
            rows.append((combo, 'wrong', '%s up to %.2f units off its place on the head in %d of %d motions (helmet / cap drawn off the head)'
                         % (w['bone'], w['dPos'], len(rs), n_clips)))
        worst = max((r['dPos'] for r in poses if not r.get('error')), default=0)
        rows.append(('attachment check', 'info', '%d combination x motion pairs: the helmet chain at most %.2f units off its bind place on the head' % (len(poses), worst)))

    # report
    out = {'poses': poses, 'combos': [{'body': b, 'head': h, 'source': sorted(s)} for (b, h), s in sorted(combos.items(), key=lambda x: (x[0][0], x[0][1] or ''))],
           'models': {n: {'kind': models[n].meta.get('kind') if models.get(n) else None, 'status': status.get(n),
                          'usedBy': sorted(weapon_models.get(n, []))} for n in names},
           'rows': [{'part': p, 'status': s, 'cause': c} for p, s, c in rows]}
    os.makedirs(os.path.join(HERE, 'out'), exist_ok=True)
    with open(os.path.join(HERE, 'out', 'model_audit.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, indent=1)
    lines = ['# Model audit', '', 'Generated by `py tools/audit/model_audit.py`. %d models (%d combinations, %d weapons held in the demos).' %
             (len(names), len(combos), len(held)), '', '## Combinations', '', '| body | head | source |', '|---|---|---|']
    for c in out['combos']:
        lines.append('| %s | %s | %s |' % (c['body'], c['head'] or '(in the body)', ', '.join(c['source'][:6]) + (' ...' if len(c['source']) > 6 else '')))
    lines += ['', '## Models', '', '| model | kind | status |', '|---|---|---|']
    for n in names:
        lines.append('| %s | %s | %s |' % (n, out['models'][n]['kind'], status.get(n)))
    lines += ['', '## Findings', '', '| model / part | status | cause |', '|---|---|---|']
    for p, s, c in rows:
        lines.append('| %s | %s | %s |' % (p, s, c.replace('|', '/')))
    with open(a.md, 'w', encoding='utf-8', newline='\n') as f:
        f.write('\n'.join(lines) + '\n')
    cnt = Counter(s for _, s, _ in rows)
    print('models', len(names), 'combos', len(combos), 'weapons', len(held), 'findings', dict(cnt))
    for p, s, c in rows:
        if s != 'info' or '-v' in sys.argv:
            print('%-8s %-60s %s' % (s, p, c))
    print('report:', os.path.relpath(a.md, ROOT))


if __name__ == '__main__':
    main()
