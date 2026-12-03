"""Serve the site locally: no browser caching (python -m http.server lets browsers keep old ES modules after an
update) and a large listen backlog (http.server's backlog of 5 refuses connections on Windows while the 3D view
loads a map's textures, models and sounds in a burst).

    py tools/serve.py                               http://127.0.0.1:8765/  (this folder)
    py tools/serve.py 8766 --directory ..           another port and folder (the folder above the project: the site under
                                                    /cod4-demo/ as on GitHub Pages, which the validation pages expect)
"""
import argparse
import functools
import http.server
import os

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))


class NoCache(http.server.SimpleHTTPRequestHandler):
    extensions_map = dict(http.server.SimpleHTTPRequestHandler.extensions_map,
                          **{'.js': 'text/javascript', '.mjs': 'text/javascript', '.webp': 'image/webp', '.json': 'application/json'})

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        if args and str(args[1]).startswith(('4', '5')):        # (only the failed requests)
            super().log_message(fmt, *args)


class Server(http.server.ThreadingHTTPServer):
    request_queue_size = 256
    daemon_threads = True


def main():
    ap = argparse.ArgumentParser(description=__doc__.split('\n\n')[0])
    ap.add_argument('port', nargs='?', type=int, default=8765)
    ap.add_argument('--directory', default=ROOT, help='folder to serve (default: the project)')
    ap.add_argument('--bind', default='127.0.0.1')
    args = ap.parse_args()
    handler = functools.partial(NoCache, directory=args.directory)
    with Server((args.bind, args.port), handler) as srv:
        print('serving', args.directory, 'at http://%s:%d/' % (args.bind, args.port), flush=True)
        srv.serve_forever()


if __name__ == '__main__':
    main()
