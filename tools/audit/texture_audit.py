"""Texture audit: every image of maps3d/_textures and the maps' lightmaps decodes, and none is a placeholder. Read-only; prints a report
and writes tools/audit/out/textures.json.

    py tools/audit/texture_audit.py

Per image: decodes, size a power of two (what mipmaps want), alpha; flags: all black, one flat colour, magenta (the usual missing-texture
colour), a colour map wholly transparent. Flat images are listed, not errors in themselves: some of the game's maps are flat (a material's
$white, plain specular maps)."""
import json
import os
import sys
from collections import Counter

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
M3 = os.path.join(ROOT, 'maps3d')


def check(path):
    im = Image.open(path)
    im.load()
    w, h = im.size
    rgba = im.convert('RGBA').resize((min(w, 32), min(h, 32)))
    px = list(rgba.getdata())
    r = [p[0] for p in px]; g = [p[1] for p in px]; b = [p[2] for p in px]; a = [p[3] for p in px]
    n = len(px)
    mean = (sum(r) / n, sum(g) / n, sum(b) / n)
    spread = max(max(r) - min(r), max(g) - min(g), max(b) - min(b))
    flags = []
    if max(mean) < 3 and max(a) > 0:
        flags.append('black')
    if mean[0] > 200 and mean[2] > 200 and mean[1] < 60:
        flags.append('magenta')
    if spread <= 2:
        flags.append('flat')
    if max(a) == 0:
        flags.append('transparent')
    if w & (w - 1) or h & (h - 1):
        flags.append('npot')
    return w, h, flags, [round(x) for x in mean]


def main():
    files = []
    for d, _, names in os.walk(M3):
        for n in names:
            if n.endswith('.webp'):
                files.append(os.path.join(d, n))
    report, kinds, broken = {}, Counter(), []
    for f in files:
        rel = os.path.relpath(f, M3).replace(os.sep, '/')
        try:
            w, h, flags, mean = check(f)
        except Exception as err:                    # (a file that does not decode)
            broken.append((rel, str(err)))
            continue
        kind = 'normal' if '.normal.' in rel else 'specular' if '.specular.' in rel else 'lightmap' if 'lightmap' in rel else 'colour'
        for x in flags:
            kinds[kind + ' ' + x] += 1
        if flags:
            report[rel] = {'size': [w, h], 'flags': flags, 'mean': mean}
    with open(os.path.join(ROOT, 'tools', 'audit', 'out', 'textures.json'), 'w', encoding='utf-8') as f:
        json.dump({'files': len(files), 'broken': broken, 'flagged': report}, f, indent=1)
    print('%d images, %d do not decode' % (len(files), len(broken)))
    for k, v in sorted(kinds.items()):
        print('  %-24s %d' % (k, v))
    for rel, r in sorted(report.items()):
        if any(x in r['flags'] for x in ('magenta', 'transparent')) or ('black' in r['flags'] and '.specular.' not in rel and 'lightmap' not in rel):
            print('  ', rel, r)
    return 1 if broken else 0


if __name__ == '__main__':
    sys.exit(main())
