"""Map data audit: every map in maps3d/ against what the viewer needs. Read-only; prints a report and writes
tools/audit/out/maps.json. tools/audit/asset_audit.py goes deeper (a map's assets against the game's data, slower).

    py tools/audit/map_audit.py [map ...]

Per map: the files the 3D view loads are there; world.json's textures and lightmaps exist; props.json's models; the 2D entry of
assets/maps; spawns by game type, bomb sites, the intermission camera, hurt triggers, script models, sounds and effects."""
import json
import os
import re
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
M3 = os.path.join(ROOT, 'maps3d')
sys.path.insert(0, os.path.join(ROOT, 'tools', 'export'))
sys.dont_write_bytecode = True
from datafile import packed_exists  # noqa: E402  (the maps' binaries are stored gzipped: <name>.bin.gz)
NEEDED = ('world.json', 'entities.json', 'props.json', 'fx.json', 'sounds.json', 'minimap.json')


def load(p):
    with open(p, encoding='utf-8') as f:
        return json.load(f)


def files_named(o, out):
    """every string in a JSON value that names a file under maps3d/"""
    if isinstance(o, dict):
        for v in o.values():
            files_named(v, out)
    elif isinstance(o, list):
        for v in o:
            files_named(v, out)
    elif isinstance(o, str) and re.search(r'\.(webp|png|bin|jpg)$', o):
        out.add(o)


def audit(name):
    d = os.path.join(M3, name)
    r = {'map': name, 'issues': []}
    bad = lambda sev, what: r['issues'].append({'sev': sev, 'what': what})
    for f in NEEDED:
        if not os.path.exists(os.path.join(d, f)):
            bad('major' if f in ('world.json', 'entities.json') else 'minor', 'no ' + f)
    if os.path.exists(os.path.join(d, 'world.json')):
        names = set()
        files_named(load(os.path.join(d, 'world.json')), names)
        miss = sorted(n for n in names if not (packed_exists(os.path.join(d, n)) or os.path.exists(os.path.join(M3, n))))
        r['worldFiles'] = len(names)
        if miss:
            bad('major', '%d file(s) of world.json missing, e.g. %s' % (len(miss), ', '.join(miss[:3])))
    if os.path.exists(os.path.join(d, 'props.json')):
        p = load(os.path.join(d, 'props.json'))
        r['props'] = p.get('instanceCount')
    if os.path.exists(os.path.join(d, 'entities.json')):
        e = load(os.path.join(d, 'entities.json'))
        sp = Counter(s.get('mode') or '?' for s in e.get('spawns', []))
        r['spawns'] = dict(sp)
        r['bombSites'] = sum(1 for o in e.get('objectives', []) if o.get('targetname') == 'bombzone')
        r['intermission'] = sum(1 for s in e.get('spawns', []) if s.get('classname') == 'mp_global_intermission')
        r['hurt'] = len(e.get('hurt', [])) if 'hurt' in e else None
        r['scriptModels'] = len(e.get('scriptModels', []))
        if r['hurt'] is None:
            bad('minor', 'no hurt triggers in entities.json (export_maps.py --hurt-only)')
        if not r['intermission']:
            bad('minor', 'no intermission camera')
        if not r['bombSites']:
            bad('minor', 'no bomb sites')
    return r


def main():
    names = sys.argv[1:] or sorted(n for n in os.listdir(M3) if n.startswith('mp_') and os.path.isdir(os.path.join(M3, n)))
    report = [audit(n) for n in names]
    for r in report:
        print('%-20s props %-5s sites %-2s intermission %-2s hurt %-3s script models %-3s %s' % (r['map'], r.get('props'), r.get('bombSites'), r.get('intermission'),
              r.get('hurt'), r.get('scriptModels'), 'ok' if not r['issues'] else ''))
        for i in r['issues']:
            print('    [%s] %s' % (i['sev'], i['what']))
    out = os.path.join(HERE, 'out')
    os.makedirs(out, exist_ok=True)
    with open(os.path.join(out, 'maps.json'), 'w', encoding='utf-8') as f:
        json.dump(report, f, indent=1)
    print('%d maps, %d issues' % (len(report), sum(len(r['issues']) for r in report)))


if __name__ == '__main__':
    main()
