"""Leftovers of the CoD2 viewer this project took code from (docs/changes-cod2-port.md): its names, its namespace, zPAM and the
things CoD4 does not have. Scans the viewer's code, styles and pages; a comment that names CoD2 or zPAM on purpose (a comparison)
is reported apart. Read-only; prints every hit.

    py tools/audit/leftovers.py"""
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
HARD = re.compile(r'\bC2\b|cod2demo|window\.cod2|\bcod2\.|js/c2/|\.dm_1[0-9]|hudicon_(american|british|russian|german)|mp_toujane|mp_carentan_|kar98k|mosin_nagant')
SOFT = re.compile(r'\bCoD ?2\b|\bzPAM\b', re.I)
# the settings' old key prefix: only the migration may name it
OLD_KEYS = re.compile(r'cod4demo3d\.')
OLD_KEYS_ALLOWED = 'js/app/settings.js'
SKIP_DIRS = {'vendor', 'node_modules', 'maps3d', 'demos', 'out', '.git', '.claude', '__pycache__', 'audit'}
EXTS = ('.js', '.mjs', '.css', '.html', '.py')


def main():
    import sys
    sys.stdout.reconfigure(encoding='utf-8', errors='replace')
    hard, soft = [], []
    for root, dirs, files in os.walk(ROOT):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for f in files:
            if not f.endswith(EXTS):
                continue
            p = os.path.join(root, f)
            rel = os.path.relpath(p, ROOT).replace(os.sep, '/')
            for n, line in enumerate(open(p, encoding='utf-8', errors='replace'), 1):
                if HARD.search(line) or (OLD_KEYS.search(line) and rel != OLD_KEYS_ALLOWED):
                    hard.append('%s:%d  %s' % (rel, n, line.strip()[:110]))
                elif SOFT.search(line):
                    soft.append('%s:%d  %s' % (rel, n, line.strip()[:110]))
    print('code left from CoD2, or the old storage prefix outside the migration: %d' % len(hard))
    for x in hard:
        print('  ' + x)
    print('mentions of CoD2 / zPAM (comments, comparisons): %d' % len(soft))
    for x in soft[:40]:
        print('  ' + x)
    return 1 if hard else 0


if __name__ == '__main__':
    raise SystemExit(main())
