"""GitHub Pages readiness of the site (read-only): what the viewer needs on the live site is index.html, favicon.ico,
.nojekyll, js/, css/, vendor/, assets/ and maps3d/ (demos/ is not part of it, .gitignore; docs/ and tools/ are
published with the branch but no page of the viewer loads them - they are not checked here).

    py tools/audit/site_audit.py

Checks
- maps3d/manifest.json against the files: every file listed, same size and hash (tools/check_deploy.py
  hashes text with LF), no file missing from it
- references, with the exact upper / lower case of every path component (Windows ignores case, GitHub Pages
  does not): index.html (src / href), css url(), the JS modules' imports, path literals in js/ and assets/,
  and every string in the JSON files under maps3d/ that names a file (texture, binary, image ...)
- names starting with "_" (Jekyll drops them) against .nojekyll
- sizes: total, the largest files, files over 50 MB (GitHub warns) and 100 MB (GitHub refuses)
- leftovers in the served code: local absolute paths, localhost URLs, debugger statements, console.log
- index.html: title, meta description, viewport, favicon; the Content-Security-Policy's script hashes against its inline
  scripts (the loading indicator's boot script, the import map) - a script whose hash is not listed does not run
"""
import base64
import hashlib
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', '..'))
SITE_DIRS = ['js', 'css', 'vendor', 'assets', 'maps3d']
SITE_FILES = ['index.html', 'favicon.ico', '.nojekyll']
TEXT = {'.json', '.md', '.txt', '.js', '.css', '.html', '.py', '.yml'}
FILE_EXT = re.compile(r'\.(js|mjs|json|css|html|png|jpg|jpeg|webp|gif|svg|ico|bin|wav|flac|mp3|ogg|woff2?|ttf)$', re.I)
problems = []


def problem(sev, what):
    problems.append((sev, what))


def site_files():
    out = [f for f in SITE_FILES if os.path.exists(os.path.join(ROOT, f))]
    for d in SITE_DIRS:
        for base, dirs, files in os.walk(os.path.join(ROOT, d)):
            for f in files:
                out.append(os.path.relpath(os.path.join(base, f), ROOT).replace(os.sep, '/'))
    return out


_listing = {}


def exact(rel):
    """does rel (posix, relative to ROOT) exist with this exact case? -> (exists, exact_case)"""
    parts = [p for p in rel.split('/') if p not in ('', '.')]
    cur = ROOT
    exact_case = True
    for p in parts:
        if p == '..':
            cur = os.path.dirname(cur)
            continue
        if cur not in _listing:
            try:
                _listing[cur] = os.listdir(cur)
            except OSError:
                return False, False
        names = _listing[cur]
        if p in names:
            cur = os.path.join(cur, p)
        else:
            low = [n for n in names if n.lower() == p.lower()]
            if not low:
                return False, False
            exact_case = False
            cur = os.path.join(cur, low[0])
    return True, exact_case


def check_ref(src, rel, bases):
    """a reference from file src: rel resolved against each base dir (posix); ok when one resolves"""
    rel = rel.split('?')[0].split('#')[0]
    if not rel or rel.startswith(('http:', 'https:', 'data:', 'blob:', '//', 'mailto:')):
        return True
    tried = []
    for b in bases:
        cand = os.path.normpath(os.path.join(b, rel)).replace(os.sep, '/')
        ok, case = exact(cand)
        if ok:
            if not case:
                problem('critical', '%s: "%s" exists only with another case (%s) - 404 on GitHub Pages' % (src, rel, cand))
            return True
        tried.append(cand)
    return False


def manifest_check():
    mpath = os.path.join(ROOT, 'maps3d', 'manifest.json')
    if not os.path.exists(mpath):
        problem('major', 'maps3d/manifest.json missing')
        return
    files = json.load(open(mpath, encoding='utf-8'))['files']
    on_disk = set()
    for base, dirs, fs in os.walk(os.path.join(ROOT, 'maps3d')):
        for f in fs:
            rel = os.path.relpath(os.path.join(base, f), os.path.join(ROOT, 'maps3d')).replace(os.sep, '/')
            if rel != 'manifest.json':
                on_disk.add(rel)
    bad = 0
    for rel, (size, h) in files.items():
        p = os.path.join(ROOT, 'maps3d', rel)
        if rel not in on_disk:
            problem('critical', 'manifest lists maps3d/%s - not on disk' % rel)
            continue
        b = open(p, 'rb').read()
        if os.path.splitext(rel)[1].lower() in TEXT:
            b = b.replace(b'\r\n', b'\n')
        if len(b) != size or hashlib.sha256(b).hexdigest()[:12] != h:
            bad += 1
            if bad <= 5:
                problem('critical', 'maps3d/%s: size / hash differ from the manifest (the 3D view rejects it)' % rel)
    for rel in sorted(on_disk - set(files)):
        problem('minor', 'maps3d/%s: not in the manifest (loaded without a version)' % rel)
    print('manifest: %d entries, %d files on disk, %d mismatching' % (len(files), len(on_disk), bad))


def code_refs(files):
    n = 0
    # index.html
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    for m in re.finditer(r'(?:src|href)="([^"]+)"', html):
        n += 1
        if not check_ref('index.html', m.group(1), ['.']):
            problem('critical', 'index.html: "%s" not found' % m.group(1))
    imap = re.search(r'<script type="importmap">(.*?)</script>', html, re.S)
    if imap:
        for k, v in json.loads(imap.group(1)).get('imports', {}).items():
            n += 1
            if not check_ref('index.html importmap', v, ['.']):
                problem('critical', 'import map "%s": "%s" not found' % (k, v))
    for f in files:
        if f.startswith('vendor/') or not f.endswith(('.js', '.css')):
            continue
        src = open(os.path.join(ROOT, f), encoding='utf-8', errors='replace').read()
        d = os.path.dirname(f) or '.'
        if f.endswith('.css'):
            for m in re.finditer(r'url\(\s*["\']?([^"\')]+)["\']?\s*\)', src):
                n += 1
                if not m.group(1).startswith('data:') and not check_ref(f, m.group(1), [d]):
                    problem('critical', '%s: url(%s) not found' % (f, m.group(1)))
            continue
        for m in re.finditer(r'(?:import|export)\s[^;]*?from\s+[\'"]([^\'"]+)[\'"]|import\(\s*[\'"]([^\'"]+)[\'"]\s*\)', src):
            spec = m.group(1) or m.group(2)
            if not spec.startswith('.'):
                continue                          # (bare: the import map)
            n += 1
            if not check_ref(f, spec, [d]):
                problem('critical', '%s: import "%s" not found' % (f, spec))
        # whole path literals (no concatenation): relative to the page
        for m in re.finditer(r'[\'"`]((?:\./)?(?:assets|maps3d|vendor|js|css)/[A-Za-z0-9_./-]+)[\'"`]', src):
            lit = m.group(1)
            if not FILE_EXT.search(lit):
                continue                          # (a folder or a prefix)
            n += 1
            if not check_ref(f, lit, ['.']):
                problem('major', '%s: path literal "%s" not found' % (f, lit))
    return n


def data_refs():
    """strings in maps3d/*.json (and assets/maps) that name a file: resolved against maps3d/, the JSON's own
    folder and the page"""
    n, unresolved = 0, []
    for base, dirs, fs in os.walk(os.path.join(ROOT, 'maps3d')):
        for f in fs:
            if not f.endswith('.json') or f == 'manifest.json':
                continue
            p = os.path.join(base, f)
            rel_dir = os.path.relpath(base, ROOT).replace(os.sep, '/')
            try:
                doc = json.load(open(p, encoding='utf-8'))
            except ValueError:
                problem('critical', '%s: not valid JSON' % os.path.relpath(p, ROOT))
                continue

            def walk(v):
                nonlocal n
                if isinstance(v, dict):
                    for x in v.values():
                        walk(x)
                elif isinstance(v, list):
                    for x in v:
                        walk(x)
                elif isinstance(v, str) and FILE_EXT.search(v) and '/' in v or isinstance(v, str) and FILE_EXT.search(v) and not v.startswith(('xmodel', 'fx/', 'maps/', 'sound/')):
                    if v.startswith(('xmodel', 'fx/', 'maps/', 'sound/', 'materials/', 'images/')) or ' ' in v:
                        return                    # (game-internal names: sources, not served files)
                    n += 1
                    # (a map's binary is stored gzipped, as <file>.gz: tools/export/datafile.py - the header names the plain file)
                    names = [v, v + '.gz'] if v.endswith('.bin') else [v]
                    if not any(check_ref(os.path.relpath(p, ROOT), x, ['maps3d', 'maps3d/_sound', rel_dir, '.']) for x in names):
                        unresolved.append('%s: %s' % (os.path.relpath(p, ROOT).replace(os.sep, '/'), v))
            walk(doc)
    for u in unresolved[:15]:
        problem('major', 'data reference not found: ' + u)
    if len(unresolved) > 15:
        problem('major', '... %d data references not found in all' % len(unresolved))
    return n


def main():
    files = site_files()
    manifest_check()
    n1 = code_refs(files)
    n2 = data_refs()
    # the maps' registry (2D images)
    bg = open(os.path.join(ROOT, 'assets', 'maps', 'maps.js'), encoding='utf-8').read()
    n3 = 0
    for m in re.finditer(r'image:\s*[\'"]([^\'"]+)[\'"]', bg):
        n3 += 1
        if not check_ref('assets/maps/maps.js', m.group(1), ['maps3d', 'assets/maps', '.']):
            problem('critical', 'maps.js: image "%s" not found' % m.group(1))
    # killfeed icons
    ic = open(os.path.join(ROOT, 'js', 'c4', 'analysis', 'weapons.js'), encoding='utf-8').read()
    for m in re.finditer(r"['\"]([A-Za-z0-9_.@-]+\.png)['\"]", ic):
        n3 += 1
        if not check_ref('js/c4/analysis/weapons.js', m.group(1), ['assets/killfeed']):
            problem('critical', 'weapons.js: icon "%s" not found' % m.group(1))
    print('references checked: %d code, %d data, %d registry / icons' % (n1, n2, n3))
    # underscores
    under = sorted({p for f in files for p in f.split('/') if p.startswith('_')})
    if under and not os.path.exists(os.path.join(ROOT, '.nojekyll')):
        problem('critical', 'names starting with "_" (%s) but no .nojekyll - GitHub Pages (Jekyll) drops them' % ', '.join(under[:5]))
    print('names starting with "_": %s; .nojekyll: %s' % (', '.join(under) or '-', os.path.exists(os.path.join(ROOT, '.nojekyll'))))
    # sizes
    sizes = sorted(((os.path.getsize(os.path.join(ROOT, f)), f) for f in files), reverse=True)
    total = sum(s for s, _ in sizes)
    print('site: %d files, %.1f MB' % (len(sizes), total / 1e6))
    for s, f in sizes[:12]:
        print('   %7.1f MB  %s' % (s / 1e6, f))
    for s, f in sizes:
        if s > 100e6:
            problem('critical', '%s: %.1f MB - GitHub refuses files over 100 MB' % (f, s / 1e6))
        elif s > 50e6:
            problem('minor', '%s: %.1f MB - GitHub warns about files over 50 MB' % (f, s / 1e6))
    if total > 1e9:
        problem('major', 'site %.0f MB - GitHub Pages sites are limited to 1 GB' % (total / 1e6))
    # leftovers in the served code
    pat = [(re.compile(r'[A-Za-z]:\\\\|[A-Za-z]:/(?:Users|Claude|Windows)', re.I), 'local absolute path'),
           (re.compile(r'localhost|127\.0\.0\.1'), 'localhost URL'), (re.compile(r'\bdebugger\b'), 'debugger statement'),
           (re.compile(r'console\.log\('), 'console.log')]
    for f in files:
        if f.startswith(('vendor/', 'maps3d/')) or not f.endswith(('.js', '.css', '.html')):
            continue
        for i, line in enumerate(open(os.path.join(ROOT, f), encoding='utf-8', errors='replace'), 1):
            for rx, what in pat:
                if rx.search(line):
                    problem('minor', '%s:%d: %s: %s' % (f, i, what, line.strip()[:120]))
    # page head
    html = open(os.path.join(ROOT, 'index.html'), encoding='utf-8').read()
    for rx, what in [(r'<title>[^<]+</title>', 'title'), (r'<meta name="description"', 'meta description'),
                     (r'<meta name="viewport"', 'viewport'), (r'rel="(?:shortcut )?icon"', 'favicon link'), (r'<html lang=', 'lang')]:
        if not re.search(rx, html):
            problem('minor', 'index.html: no %s' % what)
    # the CSP's script hashes: one per inline script, as the browser computes it (its HTML parser turns CR LF into LF)
    csp = re.search(r'<meta http-equiv="Content-Security-Policy" content="([^"]*)"', html)
    listed = set(re.findall(r"'(sha256-[A-Za-z0-9+/=]+)'", csp.group(1))) if csp else set()
    for body in re.findall(r'<script(?: type="importmap")?>(.*?)</script>', html, re.S):
        hsh = 'sha256-' + base64.b64encode(hashlib.sha256(body.replace('\r\n', '\n').encode('utf-8')).digest()).decode()
        if csp and hsh not in listed:
            problem('critical', 'index.html: an inline script whose hash is not in the Content-Security-Policy (it would not run): ' + hsh)
        listed.discard(hsh)
    for hsh in sorted(listed):
        problem('minor', 'index.html: the Content-Security-Policy lists a script hash no inline script has: ' + hsh)
    t = re.search(r'<title>([^<]+)</title>', html)
    d = re.search(r'<meta name="description" content="([^"]*)"', html)
    print('title: %s | description: %s' % (t.group(1) if t else '-', d.group(1)[:100] if d else '-'))
    print('\n%d problem(s)' % len(problems))
    for sev, what in sorted(problems, key=lambda x: ['critical', 'major', 'minor'].index(x[0])):
        print('  [%s] %s' % (sev, what))


if __name__ == '__main__':
    sys.exit(main())
