"""Checks the ES module graph of the site without a browser (Python standard library only).

    py tools/check_imports.py                 (the project this file belongs to)
    py tools/check_imports.py --root DIR      (another copy, e.g. a git checkout before a push)

From every HTML entry (index.html and the test and dev pages under tools/validate, tools/probes and
tools/characters) it follows the module scripts and every import - static (`import ... from`,
`import '...'`, `export ... from`) and dynamic with a literal path (`import('./x.js')`) - and reports:
  - a module that does not exist, or exists only with a different upper / lower case (GitHub Pages
    is case-sensitive, Windows is not)
  - an imported name the module does not export (`export function / class / const / let / var`,
    `export { a as b }`, `export default`, `export * from`, followed)
  - a bare specifier ('three', 'three/addons/...') the page's import map does not resolve, an import
    map that is not valid JSON, comes after a module script, or points at missing files
  - a classic <script src> that does not exist
With --url it also downloads every one of those files from the deployed site (the module graph, the
classic scripts, the stylesheets and the fonts they use) and reports a missing file (HTTP 404), a
failed request or a module not served as JavaScript - what the browser reports only as "Failed to
fetch dynamically imported module".
Exit code 1 when anything is wrong. Run it before every push, with tools/check_deploy.py; after the
push: py tools/check_imports.py --url https://tipsyspit.github.io/cod4-demo/"""
import argparse, json, os, re, sys, urllib.error, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# the folders whose pages are checked with index.html when no page is named
TOOL_PAGES = ['tools/validate', 'tools/probes', 'tools/characters']

RE_SCRIPT = re.compile(r'<script\b([^>]*)>(.*?)</script>', re.S | re.I)
RE_ATTR = re.compile(r'([\w-]+)\s*=\s*(["\'])(.*?)\2', re.S)
RE_IMPORT_FROM = re.compile(r'^\s*import\s+([^;\'"`]+?)\s+from\s+([\'"])(.+?)\2', re.M)   # (a clause has no quotes or semicolons)
RE_IMPORT_BARE = re.compile(r'^\s*import\s*([\'"])(.+?)\1', re.M)
RE_EXPORT_FROM = re.compile(r'^\s*export\s+(\*(?:\s+as\s+\w+)?|\{[^}]*\})\s*from\s*([\'"])(.+?)\2', re.S | re.M)
RE_DYNAMIC = re.compile(r'\bimport\(\s*([\'"])([^\'"]+)\1\s*\)')
RE_EXPORT_DECL = re.compile(r'^\s*export\s+(?:async\s+)?(?:function\*?|class|const|let|var)\s+([\w$]+)', re.M)
RE_EXPORT_VARS = re.compile(r'^\s*export\s+(?:const|let|var)\s+(.+?);', re.S | re.M)
RE_EXPORT_LIST = re.compile(r'^\s*export\s*\{([^}]*)\}(?!\s*from)', re.S | re.M)
RE_EXPORT_DEFAULT = re.compile(r'^\s*export\s+default\b', re.M)


def strip_comments(src):
    """block comments and whole-line // comments out (enough for import / export lines)"""
    src = re.sub(r'/\*.*?\*/', lambda m: '\n' * m.group(0).count('\n'), src, flags=re.S)
    return re.sub(r'^\s*//.*$', '', src, flags=re.M)


def case_problem(root, rel):
    """None when every part of rel exists with this exact case, else the part as it is on disk"""
    cur = root
    for part in rel.replace('\\', '/').split('/'):
        try:
            names = os.listdir(cur)
        except OSError:
            return 'missing'
        if part in names:
            cur = os.path.join(cur, part)
            continue
        other = [n for n in names if n.lower() == part.lower()]
        return ('on disk: ' + os.path.relpath(os.path.join(cur, other[0]), root).replace('\\', '/')) if other else 'missing'
    return None


class Checker:
    def __init__(self, root):
        self.root = root
        self.problems = []
        self.exports = {}                # rel path -> set of names (None: unknown / not a module)
        self.checked = set()
        self.assets = set()              # classic scripts, stylesheets, fonts (for --url)

    def problem(self, where, text):
        self.problems.append('%s: %s' % (where, text))

    def read(self, rel):
        with open(os.path.join(self.root, rel), encoding='utf-8') as f:
            return f.read()

    # ---- the module exports ----
    def exported(self, rel, seen=None):
        if rel in self.exports:
            return self.exports[rel]
        seen = seen or set()
        if rel in seen:
            return set()
        seen.add(rel)
        src = strip_comments(self.read(rel))
        names = set(RE_EXPORT_DECL.findall(src))
        for m in RE_EXPORT_VARS.finditer(src):
            for part in re.split(r',(?![^{\[]*[}\]])', m.group(1)):
                n = re.match(r'\s*([\w$]+)\s*(=|$)', part)
                if n:
                    names.add(n.group(1))
        for m in RE_EXPORT_LIST.finditer(src):
            for item in m.group(1).split(','):
                item = item.strip()
                if item:
                    names.add(re.split(r'\s+as\s+', item)[-1].strip())
        if RE_EXPORT_DEFAULT.search(src):
            names.add('default')
        for m in RE_EXPORT_FROM.finditer(src):
            what, spec = m.group(1), m.group(3)
            if what.startswith('{'):
                for item in what.strip('{} ').split(','):
                    if item.strip():
                        names.add(re.split(r'\s+as\s+', item.strip())[-1].strip())
            elif ' as ' in what:
                names.add(what.split(' as ')[1].strip())
            else:                          # export * from: the other module's names (not default)
                target = self.resolve(rel, spec, None)
                if target and os.path.exists(os.path.join(self.root, target)):
                    names |= self.exported(target, seen) - {'default'}
        self.exports[rel] = names
        return names

    # ---- resolving ----
    def resolve(self, base_rel, spec, imap):
        """the project-relative path of a specifier, or None (bare and not in the import map)"""
        if spec.startswith(('http:', 'https:', 'data:', 'blob:')):
            return 'EXTERNAL:' + spec
        if spec.startswith(('./', '../', '/')):
            base = os.path.dirname(base_rel)
            path = spec[1:] if spec.startswith('/') else os.path.join(base, spec)
            return os.path.normpath(path.split('?')[0].split('#')[0]).replace('\\', '/')
        if imap is None:
            return None
        imports = imap.get('imports', {})
        target = None
        if spec in imports:
            target = imports[spec]
        else:                              # the longest matching prefix ending with '/'
            best = max((k for k in imports if k.endswith('/') and spec.startswith(k)), key=len, default=None)
            if best:
                target = imports[best] + spec[len(best):]
        if target is None:
            return None
        return self.resolve(imap['_base'], target, None)

    # ---- the graph ----
    def check_module(self, rel, imap, via):
        key = (rel, imap['_base'] if imap else None)
        if key in self.checked:
            return
        self.checked.add(key)
        cp = case_problem(self.root, rel)
        if cp:
            self.problem(via, 'imports %s - %s' % (rel, cp))
            return
        src = strip_comments(self.read(rel))
        deps = []
        for m in RE_IMPORT_FROM.finditer(src):
            deps.append((m.group(3), m.group(1)))
        for m in RE_IMPORT_BARE.finditer(src):
            deps.append((m.group(2), None))
        for m in RE_EXPORT_FROM.finditer(src):
            deps.append((m.group(3), m.group(1) if m.group(1).startswith('{') else None))
        for m in RE_DYNAMIC.finditer(src):
            deps.append((m.group(2), None))
        for spec, clause in deps:
            target = self.resolve(rel, spec, imap)
            if target is None:
                self.problem(rel, "bare specifier '%s' is not in the import map" % spec)
                continue
            if target.startswith('EXTERNAL:'):
                continue
            if case_problem(self.root, target):
                self.problem(rel, "imports '%s' -> %s - %s" % (spec, target, case_problem(self.root, target)))
                continue
            if clause:
                self.check_names(rel, spec, target, clause)
            self.check_module(target, imap, rel)

    def check_names(self, rel, spec, target, clause):
        clause = clause.strip()
        wanted = []
        brace = re.search(r'\{([^}]*)\}', clause)
        if brace:
            for item in brace.group(1).split(','):
                item = item.strip()
                if item:
                    wanted.append(re.split(r'\s+as\s+', item)[0].strip())
        head = clause.split('{')[0].strip().rstrip(',').strip()
        if head and not head.startswith('*'):
            wanted.append('default')       # import x from / import x, {..} from
        have = self.exported(target)
        for name in wanted:
            if name not in have:
                self.problem(rel, "imports '%s' from '%s', which does not export it" % (name, spec))

    # ---- an HTML page ----
    def check_html(self, rel):
        html = self.read(rel)
        base = os.path.dirname(rel)
        bm = re.search(r'<base\s+href=(["\'])(.*?)\1', html, re.I)
        if bm:
            base = os.path.normpath(os.path.join(base, bm.group(2))).replace('\\', '/')
            base = '' if base == '.' else base
        imap, seen_module = None, False
        for m in RE_SCRIPT.finditer(html):
            attrs = {k.lower(): v for k, _, v in RE_ATTR.findall(m.group(1))}
            typ = attrs.get('type', '').lower()
            if typ == 'importmap':
                if seen_module:
                    self.problem(rel, 'the import map comes after a module script (it must come first)')
                try:
                    imap = json.loads(m.group(2))
                except ValueError as e:
                    self.problem(rel, 'the import map is not valid JSON: %s' % e)
                    imap = {'imports': {}}
                imap['_base'] = os.path.join(base, 'index.html').replace('\\', '/')
                for k, v in imap.get('imports', {}).items():
                    t = self.resolve(imap['_base'], v, None)
                    if t.startswith('EXTERNAL:'):
                        continue
                    if v.endswith('/'):
                        if not os.path.isdir(os.path.join(self.root, t)):
                            self.problem(rel, "import map '%s' -> %s: no such folder" % (k, v))
                    elif case_problem(self.root, t):
                        self.problem(rel, "import map '%s' -> %s - %s" % (k, v, case_problem(self.root, t)))
                continue
            src = attrs.get('src')
            if typ == 'module':
                seen_module = True
            if not src or src.startswith(('http:', 'https:')):
                if typ == 'module' and m.group(2).strip():   # an inline module: its imports
                    for d in RE_IMPORT_FROM.finditer(strip_comments(m.group(2))):
                        t = self.resolve(os.path.join(base, 'x.html'), d.group(3), imap)
                        if t is None:
                            self.problem(rel, "inline module: bare specifier '%s' is not in the import map" % d.group(3))
                        elif not t.startswith('EXTERNAL:'):
                            self.check_module(t, imap, rel + ' (inline module)')
                continue
            target = os.path.normpath(os.path.join(base, src.split('?')[0])).replace('\\', '/')
            if typ != 'module':
                self.assets.add(target)
            cp = case_problem(self.root, target)
            if cp:
                self.problem(rel, '<script src="%s"> - %s' % (src, cp))
            elif typ == 'module':
                self.check_module(target, imap, rel)


    def stylesheets(self, rel):
        """the page's stylesheets and the fonts / images they load (url(...))"""
        html = self.read(rel)
        base = os.path.dirname(rel)
        for m in re.finditer(r'<link\b[^>]*rel=["\']stylesheet["\'][^>]*href=["\']([^"\']+)["\']', html, re.I):
            href = m.group(1)
            if href.startswith(('http:', 'https:')):
                continue
            css = os.path.normpath(os.path.join(base, href)).replace('\\', '/')
            self.assets.add(css)
            if os.path.exists(os.path.join(self.root, css)):
                for u in re.findall(r'url\(\s*["\']?([^"\')]+)["\']?\s*\)', self.read(css)):
                    if not u.startswith(('data:', 'http:', 'https:', '#')):
                        self.assets.add(os.path.normpath(os.path.join(os.path.dirname(css), u)).replace('\\', '/'))


def check_url(base, files):
    """every file from the deployed site: (path, problem) list"""
    out = []
    for rel in files:
        url = base.rstrip('/') + '/' + rel
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={'Cache-Control': 'no-cache'}), timeout=60) as r:
                ctype = (r.headers.get('Content-Type') or '').split(';')[0].strip()
                r.read()
        except urllib.error.HTTPError as e:
            out.append((rel, 'HTTP %d%s' % (e.code, ' - not on the site (not pushed?)' if e.code == 404 else '')))
            continue
        except Exception as e:
            out.append((rel, 'request failed: %s' % e))
            continue
        if rel.endswith('.js') and not re.search(r'javascript|ecmascript', ctype, re.I):
            out.append((rel, 'served as "%s" - modules must be text/javascript' % ctype))
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--root', default=ROOT, help='the site folder (default: this project)')
    ap.add_argument('pages', nargs='*', help='HTML entry pages relative to the root (default: index.html and the pages under '
                    + ', '.join(TOOL_PAGES) + ')')
    ap.add_argument('--url', help='also download every file of index.html from this deployed site (e.g. https://tipsyspit.github.io/cod4-demo/)')
    a = ap.parse_args()
    root = os.path.abspath(a.root)
    pages = a.pages
    if not pages:
        pages = ['index.html']
        for d in TOOL_PAGES:
            tests = os.path.join(root, *d.split('/'))
            if os.path.isdir(tests):
                pages += sorted(d + '/' + f for f in os.listdir(tests) if f.endswith('.html'))
    c = Checker(root)
    for p in pages:
        c.check_html(p.replace('\\', '/'))
    modules = sorted({k[0] for k in c.checked})
    if a.url:
        # the site's own page only (the pages under tools/ are dev tools: a visitor never loads them)
        site = Checker(root)
        site.check_html('index.html')
        site.stylesheets('index.html')
        files = sorted({k[0] for k in site.checked} | site.assets | {'index.html'})
        bad = check_url(a.url, files)
        if bad:
            for rel, why in bad:
                c.problem(a.url.rstrip('/') + '/' + rel, why)
        else:
            print('ok: all %d files of index.html (modules, scripts, stylesheet, fonts) download from %s' % (len(files), a.url))
    if c.problems:
        print('%d problem(s) in the module graph of %s (%d modules):' % (len(c.problems), ', '.join(pages), len(modules)))
        for p in sorted(set(c.problems)):
            print('  ' + p)
        sys.exit(1)
    print('ok: %d pages, %d modules, every import resolves (exact case) and every imported name is exported' % (len(pages), len(modules)))


if __name__ == '__main__':
    main()
