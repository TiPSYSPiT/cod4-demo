"""Deployment of the site (GitHub Pages): the data manifest and a check of the live site against the local files.

    py tools/check_deploy.py manifest [--lf]
        writes maps3d/manifest.json: size and hash of every file under maps3d/ (the 3D view loads each
        with ?v=<hash>, js/view3d/data.js: a JSON header and its binary always come as the same version,
        and the sizes are checked on arrival). Text files (.json, .md) are hashed with LF line endings, as
        git stores them; --lf also rewrites the local .json files with LF (the export writes LF).
        The maps' binaries are stored gzipped (<name>.bin.gz, tools/export/datafile.py): a plain .bin a tool
        left in a map folder is packed first, and every .gz is verified.

    py tools/check_deploy.py check --url https://<user>.github.io/<repo>/ [--full] [--map mp_strike]
        compares the live site with the local folder: the manifests, every data file's size (HEAD,
        without compression), and the hash of the code (index.html, js/, css/, vendor/, assets/), the
        JSON files and the maps' binaries (--full: of every file). Reports files missing, of another
        size or content, served as an HTML page (a 404 page) or as a Git LFS pointer. Exit code 1 on a
        mismatch.
"""
import argparse
import hashlib
import json
import os
import subprocess
import sys
import time
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools" / "export"))
import datafile  # noqa: E402

DATA = ROOT / "maps3d"
MANIFEST = DATA / "manifest.json"
TEXT = {".json", ".md", ".txt", ".js", ".css", ".html", ".py", ".yml"}
CODE_DIRS = ["js", "css", "vendor", "assets"]
CODE_FILES = ["index.html", ".nojekyll", "favicon.ico"]


def content(path):
    """the bytes as the site serves them: text files with LF line endings"""
    b = path.read_bytes()
    return b.replace(b"\r\n", b"\n") if path.suffix.lower() in TEXT else b


def digest(b):
    return hashlib.sha256(b).hexdigest()


def write_manifest(lf=False):
    # the maps' binaries: gzipped on disk (datafile.py) - what is still plain is packed, what is packed must unpack
    if any(next(d.glob("*.bin"), None) for d in datafile.map_dirs(DATA)):
        datafile.pack_tree(DATA)
    bad = datafile.check_tree(DATA)
    if bad:
        sys.exit("%d packed file(s) are damaged - export the map(s) again" % len(bad))
    files, converted = {}, 0
    for p in sorted(DATA.rglob("*")):
        if not p.is_file() or p == MANIFEST:
            continue
        b = content(p)
        if lf and p.suffix.lower() == ".json" and b != p.read_bytes():
            p.write_bytes(b)
            converted += 1
        files[p.relative_to(DATA).as_posix()] = [len(b), digest(b)[:12]]
    # (no time stamp: the same files give the same manifest, byte for byte)
    doc = {"format": "cod4-demo-manifest/1",
           "note":"size (bytes, text with LF) and the first 12 hex digits of the SHA-256 of every file under maps3d/ "
                   "(tools/check_deploy.py manifest); the 3D view loads each with ?v=<hash> (js/view3d/data.js)",
           "files": files}
    MANIFEST.write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8", newline="\n")
    total = sum(v[0] for v in files.values())
    print("maps3d/manifest.json: %d files, %.1f MB%s" % (len(files), total / 1e6, ", %d JSON files rewritten with LF" % converted if lf else ""))


def request(url, method="GET"):
    """-> (status, headers, body bytes or None); no compression, no cache"""
    req = urllib.request.Request(url, method=method, headers={"Accept-Encoding": "identity", "Cache-Control": "no-cache",
                                                               "User-Agent": "cod4-demo-check_deploy"})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                return r.status, r.headers, (r.read() if method == "GET" else None)
        except urllib.error.HTTPError as e:
            if e.code < 500 or attempt == 2:            # (5xx: the server throttles many parallel requests)
                return e.code, e.headers, None
            time.sleep(2 + 2 * attempt)
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if attempt == 2:
                return 0, {}, str(e).encode()
            time.sleep(1 + attempt)


def sniff(b):
    head = (b or b"")[:64].lstrip().lower()
    if head.startswith(b"version https://git-lfs"):
        return "a Git LFS pointer"
    if head.startswith((b"<!doctype", b"<html", b"<head", b"<body")):
        return "an HTML page"
    return None


def check(url, full=False, only_map=None, jobs=8):
    base = url.rstrip("/") + "/"
    if not MANIFEST.exists():
        sys.exit("no maps3d/manifest.json - run: py tools/check_deploy.py manifest")
    local = json.loads(MANIFEST.read_text(encoding="utf-8"))["files"]
    problems = []
    st, _, body = request(base + "maps3d/manifest.json")
    remote = None
    if st != 200:
        problems.append("maps3d/manifest.json: HTTP %s on the site (not deployed?)" % st)
    else:
        try:
            remote = json.loads(body)["files"]
        except ValueError:
            problems.append("maps3d/manifest.json: the site's copy is not valid JSON (%s)" % (sniff(body) or "%d bytes" % len(body)))
    if remote is not None:
        for k in sorted(set(local) - set(remote)):
            problems.append("maps3d/%s: in the local manifest, not in the site's (the site is older)" % k)
        for k in sorted(set(remote) - set(local)):
            problems.append("maps3d/%s: only in the site's manifest" % k)
        for k in sorted(set(local) & set(remote)):
            if local[k] != remote[k]:
                problems.append("maps3d/%s: manifest differs (local %s, site %s)" % (k, local[k], remote[k]))
    # the files to check: data (size by HEAD, hash for JSON / map binaries / --full) and the code (hash)
    items = []
    for k, (size, h) in local.items():
        if only_map and not (k.startswith(only_map + "/") or k.startswith("_") or k == "index.json"):
            continue
        p = Path(k)
        deep = full or p.suffix in (".json", ".bin", ".gz") and not k.startswith("_characters/") or k == "index.json"
        items.append(("maps3d/" + k, size, h, deep))
    for d in CODE_DIRS:
        for p in sorted((ROOT / d).rglob("*")):
            if p.is_file() and not p.name.startswith("."):
                b = content(p)
                items.append((p.relative_to(ROOT).as_posix(), len(b), digest(b)[:12], True))
    for f in CODE_FILES:
        p = ROOT / f
        if p.exists():
            b = content(p)
            items.append((f, len(b), digest(b)[:12], True))

    def one(item):
        path, size, h, deep = item
        stt, headers, b = request(base + path, "GET" if deep else "HEAD")
        if stt != 200:
            return "%s: HTTP %s" % (path, stt or (b or b"").decode(errors="replace"))
        if deep:
            what = sniff(b)
            if what and len(b) != size:
                return "%s: the site serves %s (%d bytes) instead of the file (%d bytes)" % (path, what, len(b), size)
            got = b.replace(b"\r\n", b"\n") if Path(path).suffix.lower() in TEXT else b
            if len(got) != size or digest(got)[:12] != h:
                return "%s: size / content differs (local %d bytes %s, site %d bytes %s)" % (path, size, h, len(got), digest(got)[:12])
        else:
            n = headers.get("Content-Length")
            if headers.get("Content-Encoding") not in (None, "identity"):
                return None                                     # compressed despite identity: no size to compare
            if n is not None and int(n) != size:
                return "%s: size differs (local %d, site %s)" % (path, size, n)
        return None

    t0 = time.time()
    with ThreadPoolExecutor(jobs) as ex:
        for i, res in enumerate(ex.map(one, items)):
            if res:
                problems.append(res)
            if (i + 1) % 500 == 0:
                print("  %d / %d files checked ..." % (i + 1, len(items)), flush=True)
    deep = sum(1 for x in items if x[3])
    print("%s: %d files checked (%d by content, %d by size) in %.0f s" % (base, len(items), deep, len(items) - deep, time.time() - t0))
    for p in problems:
        print("  MISMATCH " + p)
    print("OK - the site matches the local files" if not problems else "%d mismatch(es)" % len(problems))
    return 1 if problems else 0


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    sub = ap.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("manifest", help="write maps3d/manifest.json")
    m.add_argument("--lf", action="store_true", help="also rewrite the local .json files under maps3d/ with LF line endings")
    c = sub.add_parser("check", help="compare the live site with the local files")
    c.add_argument("--url", required=True, help="the site, e.g. https://<user>.github.io/<repo>/")
    c.add_argument("--full", action="store_true", help="hash every file (downloads all of maps3d/, about 620 MB)")
    c.add_argument("--map", help="only this map's folder (and the shared ones)")
    c.add_argument("--jobs", type=int, default=8)
    a = ap.parse_args()
    # the page's code too (tools/check_imports.py): before the push the local module graph, after it the
    # same files on the site - a missing module breaks the 3D view ("Failed to fetch dynamically imported module")
    imports = [sys.executable, os.path.join(os.path.dirname(os.path.abspath(__file__)), "check_imports.py")]
    if a.cmd == "manifest":
        write_manifest(a.lf)
        return subprocess.call(imports)
    code = subprocess.call(imports + ["--url", a.url])
    return check(a.url, a.full, a.map, a.jobs) or code


if __name__ == "__main__":
    sys.exit(main())
