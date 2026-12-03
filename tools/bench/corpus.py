"""The parser's safety net over every local demo: the analysis of each .dm_1 under demos/ (recursively) by two versions of the
site (A: the baseline - another copy of the project, B: this folder), compared by the SHA-256 of the JSON export and of every
typed array of the result.

    py tools/bench/corpus.py --a <baseline folder> [--b .]     -> tools/bench/out/corpus.json; exit code 1 on any difference"""
import argparse, glob, json, os, sys, threading
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import server as pages  # noqa: E402
from bench import Bench, OUT, ROOT, DEMO_DIR  # noqa: E402

HASH = r'''(async (url) => {
  const buf = await (await fetch(url, { cache: 'no-store' })).arrayBuffer();
  const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('');
  let d;
  try { d = C4.analyzeDemo(new Uint8Array(buf), { name: url.split('/').pop(), size: buf.byteLength, lastModified: 0 }); }
  catch (e) { return JSON.stringify({ error: String(e && e.message || e) }); }
  const typed = {};
  const walk = async (o, path, depth) => {
    if (!o || typeof o !== 'object' || depth > 6) return;
    if (ArrayBuffer.isView(o)) { typed[path] = o.constructor.name + ':' + o.length + ':' + await hex(o.buffer.slice(o.byteOffset, o.byteOffset + o.byteLength)); return; }
    if (Array.isArray(o)) { if (o.length && ArrayBuffer.isView(o[0])) for (let i = 0; i < o.length; i++) await walk(o[i], path + '[' + i + ']', depth + 1); return; }
    for (const k of Object.keys(o)) await walk(o[k], path + '.' + k, depth + 1);
  };
  await walk(d, 'data', 0);
  const exp = JSON.stringify(Object.assign({}, d, { positions: '(omitted)' }), null, 1);
  return JSON.stringify({ exportSha: await hex(new TextEncoder().encode(exp)), bytes: exp.length, typed: await hex(new TextEncoder().encode(JSON.stringify(typed))) });
})'''


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--a', required=True, help='the baseline: the folder of another copy of the site')
    ap.add_argument('--b', default=ROOT, help='the version to compare (default: this project)')
    a = ap.parse_args()
    for r in (a.a, a.b):
        if not os.path.isfile(os.path.join(r, 'index.html')):
            ap.error('no index.html in ' + os.path.abspath(r))
    demos = sorted(os.path.relpath(f, DEMO_DIR).replace(os.sep, '/') for f in glob.glob(os.path.join(DEMO_DIR, '**', '*.dm_1'), recursive=True))
    res = {}
    for side, root, port in (('A', a.a, 8814), ('B', a.b, 8815)):
        srv = pages.make(port, root=os.path.abspath(root))
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        B = Bench('corpus_' + side, port, quick=True)
        b = B.browser()
        try:
            B.open_app(b)
            for d in demos:
                r = b.page.evj('(%s)(%s)' % (HASH, json.dumps(B.base + 'demos/' + d)), 600)
                res.setdefault(d, {})[side] = r
            print(side, len(demos), 'demos analysed', b.page.log()[:3], flush=True)
        finally:
            b.close()
    diff = [d for d, v in res.items() if v.get('A') != v.get('B')]
    json.dump({'demos': len(demos), 'different': diff, 'res': res}, open(os.path.join(OUT, 'corpus.json'), 'w'), indent=1)
    print('%d demos, %d identical, %d different' % (len(demos), len(demos) - len(diff), len(diff)))
    for d in diff[:20]:
        print('  DIFFERENT', d, res[d])
    sys.exit(1 if diff else 0)


if __name__ == '__main__':
    main()
