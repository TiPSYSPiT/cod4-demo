"""The Hits tab's player figure and hit-box data from the game's model (Chrome, through the project's own character code):
    py tools/hits/make_hitfigure.py [--out DIR] [--ff C:/Claude/cod4/zone/english/mp_backlot.ff]
writes <out>/assets/hits/figure.png and <out>/js/c4/analysis/hitfigure.js (out: the project root by default) and
<out>/tools/hits/out/figure_debug.png (the bind pose's hit boxes over the figure, a check; not part of the site).
The hit location of every bone (XModel.partClassification, u8[numBones]) is read from the fast file that holds the two
models: the array follows the bone translations in the zone stream (cod4ff xmodelstream.py: trans f32[4][child bones], then
partClassification u8[numBones]) - read with the map exporter's own zone code (tools/export), nothing written there."""
import argparse
import base64
import json
import struct
import sys
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools' / 'bench'))
sys.path.insert(0, str(ROOT / 'tools' / 'export'))
MODELS = ['body_mp_usmc_assault', 'head_mp_usmc_tactical_mich']
HITLOC = ['none', 'helmet', 'head', 'neck', 'torso_upper', 'torso_lower', 'right_arm_upper', 'left_arm_upper', 'right_arm_lower', 'left_arm_lower',
          'right_hand', 'left_hand', 'right_leg_upper', 'left_leg_upper', 'right_leg_lower', 'left_leg_lower', 'right_foot', 'left_foot', 'gun']


def part_classification(ff):
    """{model: {bones: {bone name: hit location name}}} of the MODELS in fast file ff"""
    import export_maps  # noqa: F401  (cod4ff on the path)
    from xmodel import zone_models
    from cod4ff.zone import parse_zone
    res = export_maps.open_zone(Path(ff))
    zone = res['zone']
    strings = parse_zone(zone)['scriptStrings']
    out = {}
    for m in zone_models(res):
        if m['name'] not in MODELS or m.get('transAt') is None or m.get('boneNamesAt') is None:
            continue
        nb, child = m['numBones'], m['numBones'] - m['numRootBones']
        at = m['transAt'] + 16 * child
        names = [strings[i] for i in struct.unpack_from('<%dH' % nb, zone, m['boneNamesAt'])]
        out[m['name']] = {'bones': {n: HITLOC[c] for n, c in zip(names, zone[at:at + nb])}}
        # (a sanity check: the head bone is "head", the neck "neck" - the array was read at its place)
        b = out[m['name']]['bones']
        if b.get('j_head') != 'head' or b.get('j_neck') not in ('neck', None):
            raise SystemExit('partClassification of %s not where expected' % m['name'])
    missing = [n for n in MODELS if n not in out]
    if missing:
        raise SystemExit('models not in %s: %s' % (ff, missing))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default=str(ROOT))
    ap.add_argument('--ff', default='C:/Claude/cod4/zone/english/mp_backlot.ff')
    ap.add_argument('--port', type=int, default=8907)
    a = ap.parse_args()
    pc = part_classification(a.ff)
    import server as pages
    from cdp import Browser
    srv = pages.make(a.port, root=str(ROOT), cache=False)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        b = Browser(9999, gpu=True, size=(800, 600))
        try:
            p = b.page
            b.goto('http://127.0.0.1:%d/cod4-demo/tools/hits/hitfigure.html' % a.port)
            p.wait('window.__loaded === true', 60, 0.1)
            p.ev('window.__run(%s); 1' % json.dumps(pc))
            p.wait('!!window.__out', 120, 0.2)
            o = p.evj('JSON.stringify(window.__out)')
            if o.get('error'):
                raise SystemExit('the page failed: %s' % o['error'])
            errs = [x for x in p.log() if x.startswith(('exception', 'console.error'))]
            if errs:
                raise SystemExit('page errors: %s' % errs[:3])
        finally:
            b.close()
    finally:
        srv.shutdown()
    out = Path(a.out)
    (out / 'assets' / 'hits').mkdir(parents=True, exist_ok=True)
    (out / 'js' / 'c4' / 'analysis').mkdir(parents=True, exist_ok=True)
    png = base64.b64decode(o['png'].split(',', 1)[1])
    (out / 'assets' / 'hits' / 'figure.png').write_bytes(png)
    (out / 'js' / 'c4' / 'analysis' / 'hitfigure.js').write_bytes(o['js'].encode('utf-8'))
    (out / 'tools' / 'hits' / 'out').mkdir(parents=True, exist_ok=True)
    (out / 'tools' / 'hits' / 'out' / 'figure_debug.png').write_bytes(base64.b64decode(o['debug'].split(',', 1)[1]))
    print('figure.png %d bytes, hitfigure.js %d bytes, %d bones, %d boxes -> %s' % (len(png), len(o['js'].encode('utf-8')), o['bones'], o['boxes'], out))


if __name__ == '__main__':
    main()
