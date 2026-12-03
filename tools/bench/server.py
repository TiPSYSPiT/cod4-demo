"""A local server that answers like GitHub Pages, for the benchmark (tools/bench/README.md).

    py tools/bench/server.py [port] [--root DIR] [--prefix /cod4-demo/] [--no-cache]

What GitHub Pages does and this server copies (measured on https://tipsyspit.github.io/cod4-demo/, 2026-11-09):
- gzip (Content-Encoding: gzip, Vary: Accept-Encoding) for every file except images / audio / video that are compressed
  already (webp, png, jpg, gif, mp3, wav are sent as they are - .flac too here, not measured on Pages; .bin, .json, .js, .css, .html, .ico are gzipped);
  a .gz file (the maps' packed binaries) is sent as it is here - how Pages serves that type was not measured (a .zip
  comes from Pages without Content-Encoding; the viewer copes with either: js/view3d/data.js);
- Cache-Control: max-age=600 and Expires, a weak ETag and Last-Modified, 304 Not Modified on If-None-Match /
  If-Modified-Since;
- the site under a sub path (the repository name): http://127.0.0.1:<port>/cod4-demo/index.html.
--no-cache sends Cache-Control: no-store instead (like tools/serve.py: always the current files).
The gzipped bytes are kept in memory per file (path, size, mtime), so a repeated request costs no compression time.
"""
import argparse
import email.utils
import gzip
import http.server
import os
import threading
import urllib.parse

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
TYPES = {'.html': 'text/html; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.mjs': 'application/javascript; charset=utf-8',
         '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.md': 'text/markdown; charset=utf-8',
         '.txt': 'text/plain; charset=utf-8', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.png': 'image/png', '.jpg': 'image/jpeg',
         '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/vnd.microsoft.icon', '.wav': 'audio/wav', '.mp3': 'audio/mpeg', '.flac': 'audio/flac',
         '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.wasm': 'application/wasm', '.bin': 'application/octet-stream',
         '.dm_1': 'application/octet-stream', '.gz': 'application/gzip'}
RAW = ('image/webp', 'image/png', 'image/jpeg', 'image/gif', 'audio/', 'video/', 'font/woff2', 'font/woff', 'application/gzip')
_gz = {}
_lock = threading.Lock()


def gz_bytes(path, st):
    key = (path, st.st_size, st.st_mtime_ns)
    with _lock:
        hit = _gz.get(key)
    if hit is None:
        with open(path, 'rb') as f:
            hit = gzip.compress(f.read(), 6)
        with _lock:
            _gz[key] = hit
    return hit


class Handler(http.server.BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    root = ROOT
    prefix = '/cod4-demo/'
    cache = True

    def log_message(self, fmt, *args):
        if args and str(args[1])[:1] in '45':
            super().log_message(fmt, *args)

    def do_HEAD(self):
        self.do_GET(head=True)

    def do_GET(self, head=False):
        url = urllib.parse.urlsplit(self.path)
        p = urllib.parse.unquote(url.path)
        if not p.startswith(self.prefix):
            return self.send_error(404)
        rel = p[len(self.prefix):] or 'index.html'
        path = os.path.normpath(os.path.join(self.root, rel))
        if not path.startswith(self.root) or '..' in rel.split('/'):
            return self.send_error(403)
        if os.path.isdir(path):
            if not p.endswith('/'):
                self.send_response(301)
                self.send_header('Location', p + '/')
                self.send_header('Content-Length', '0')
                self.end_headers()
                return
            idx = os.path.join(path, 'index.html')
            if os.path.exists(idx):
                path = idx
            else:
                return self.listing(path, p, head)
        if not os.path.isfile(path):
            return self.send_error(404)
        st = os.stat(path)
        ext = os.path.splitext(path)[1].lower()
        ctype = TYPES.get(ext, 'application/octet-stream')
        etag = 'W/"%x-%x"' % (int(st.st_mtime), st.st_size)
        lm = email.utils.formatdate(st.st_mtime, usegmt=True)
        if self.cache and (self.headers.get('If-None-Match') == etag or
                           (self.headers.get('If-Modified-Since') == lm and not self.headers.get('If-None-Match'))):
            self.send_response(304)
            self.send_header('ETag', etag)
            self.send_header('Cache-Control', 'max-age=600')
            self.send_header('Content-Length', '0')
            self.end_headers()
            return
        zip_ok = 'gzip' in (self.headers.get('Accept-Encoding') or '') and not ctype.startswith(RAW)
        if zip_ok:
            body = gz_bytes(path, st)
        else:
            with open(path, 'rb') as f:
                body = f.read()
        self.send_response(200)
        self.send_header('Content-Type', ctype)
        self.send_header('Content-Length', str(len(body)))
        if zip_ok:
            self.send_header('Content-Encoding', 'gzip')
            self.send_header('Vary', 'Accept-Encoding')
        if self.cache:
            self.send_header('Cache-Control', 'max-age=600')
            self.send_header('Expires', email.utils.formatdate(None, usegmt=True))
            self.send_header('ETag', etag)
            self.send_header('Last-Modified', lm)
        else:
            self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if not head:
            try:
                self.wfile.write(body)
            except (ConnectionError, OSError):
                pass

    def listing(self, path, p, head):
        names = sorted(os.listdir(path))
        html = '<!DOCTYPE html><meta charset="utf-8"><ul>' + ''.join(
            '<li><a href="%s">%s</a>' % (urllib.parse.quote(n + ('/' if os.path.isdir(os.path.join(path, n)) else '')), n) for n in names) + '</ul>'
        body = html.encode()
        self.send_response(200)
        self.send_header('Content-Type', 'text/html; charset=utf-8')
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.end_headers()
        if not head:
            self.wfile.write(body)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True
    allow_reuse_address = False          # (Windows: never share a port another server listens on)

    def handle_error(self, request, client_address):
        import sys, traceback
        e = sys.exc_info()[1]
        if isinstance(e, (ConnectionResetError, ConnectionAbortedError, BrokenPipeError)):
            return                              # (a browser closing its connections: nothing to report)
        print('server error for %s: %r' % (client_address, e), file=sys.stderr, flush=True)
        traceback.print_exc()


def make(port, root=ROOT, prefix='/cod4-demo/', cache=True, bind='127.0.0.1'):
    h = type('H', (Handler,), {'root': os.path.normpath(root), 'prefix': prefix, 'cache': cache})
    return Server((bind, port), h)


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('port', nargs='?', type=int, default=8795)
    ap.add_argument('--root', default=ROOT)
    ap.add_argument('--prefix', default='/cod4-demo/')
    ap.add_argument('--no-cache', action='store_true')
    a = ap.parse_args()
    srv = make(a.port, a.root, a.prefix, not a.no_cache)
    print('serving %s at http://127.0.0.1:%d%s (%s)' % (a.root, a.port, a.prefix, 'no-store' if a.no_cache else 'max-age=600, gzip'), flush=True)
    srv.serve_forever()


if __name__ == '__main__':
    main()
