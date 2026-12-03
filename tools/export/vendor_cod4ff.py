#!/usr/bin/env python3
"""The exporters' fast file parser, tools/export/cod4ff, is a generated copy of the package cod4ff of the project
cod4-ff (its python/cod4ff). This tool makes the copy and checks it. The copy is never edited by hand: a change is
made in cod4-ff and brought over with `update`.

    py tools/export/vendor_cod4ff.py update [--source DIR]
    py tools/export/vendor_cod4ff.py check  [--source DIR]

--source DIR  the cod4-ff project folder (the one with python/cod4ff). Default: the folder `cod4-ff` beside this
              project's folder.

update  copies every module of the source package into tools/export/cod4ff (byte for byte; a source checked out
        with CRLF line endings is written with LF, as this repository stores text), removes modules the source no
        longer has, and writes the record tools/export/cod4ff/VENDORED.json: the source's version and the SHA-256
        of every module (of its text with LF line endings). The record holds no date and no path, so the same
        source gives the same record.
check   1. the copy against its record (a module edited by hand, missing or added shows here);
        2. the record against the source, when the source folder is there (the copy is out of date, or cod4-ff
           has moved on). Exit code 0: all equal; 1: a difference; 2: the source named with --source is missing.

The whole package is copied, not only the modules the exporters import: the copy is then simply the source's
package folder, which one list of hashes proves, and no import list has to be kept in step. The five modules only
cod4-ff's own command line uses (fxwriter, materials, modcsv, soundaliases, sourcefiles: about 500 lines) come along
unused.
"""
import argparse
import hashlib
import json
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
COPY = HERE / "cod4ff"
RECORD = "VENDORED.json"
FORMAT = "cod4-demo-vendored/1"


def default_source():
    """the folder cod4-ff beside the project folder (tools/export/../..)"""
    return HERE.parent.parent.parent / "cod4-ff"


def package_dir(source):
    """the package folder of a source: DIR/python/cod4ff, or DIR itself when it is the package"""
    source = Path(source)
    for p in (source / "python" / "cod4ff", source):
        if (p / "__init__.py").is_file() and (p / "loader.py").is_file():
            return p
    return None


def module_bytes(path):
    """a module's bytes with LF line endings (the form the copy and the hashes use)"""
    return path.read_bytes().replace(b"\r\n", b"\n")


def modules(folder):
    """{file name: SHA-256} of the package's modules (the .py files of the folder itself)"""
    return {p.name: hashlib.sha256(module_bytes(p)).hexdigest() for p in sorted(Path(folder).glob("*.py"))}


def tool_version(folder):
    m = re.search(r'^TOOL_VERSION\s*=\s*"([^"]*)"', (Path(folder) / "__init__.py").read_text(encoding="utf-8"), re.M)
    return m.group(1) if m else None


def make_record(folder):
    files = modules(folder)
    digest = hashlib.sha256("".join("%s %s\n" % (h, n) for n, h in sorted(files.items())).encode("ascii")).hexdigest()
    return {"format": FORMAT,
            "note": "tools/export/cod4ff is a generated copy of cod4-ff's python/cod4ff (tools/export/vendor_cod4ff.py); "
                    "do not edit it - change cod4-ff and run `vendor_cod4ff.py update`",
            "source": "cod4-ff python/cod4ff", "version": tool_version(folder),
            "tree": digest, "files": files}


def read_record():
    p = COPY / RECORD
    if not p.is_file():
        return None
    return json.loads(p.read_text(encoding="utf-8"))


def compare(have, want):
    """-> (missing, extra, different) file names of `have` against `want` ({name: hash})"""
    return (sorted(set(want) - set(have)), sorted(set(have) - set(want)),
            sorted(n for n in set(have) & set(want) if have[n] != want[n]))


def update(source):
    pkg = package_dir(source)
    if pkg is None:
        print("no cod4ff package in %s (expected %s)" % (source, Path(source) / "python" / "cod4ff"))
        return 2
    before = modules(COPY) if COPY.is_dir() else {}
    src = modules(pkg)
    COPY.mkdir(parents=True, exist_ok=True)
    for name in src:
        (COPY / name).write_bytes(module_bytes(pkg / name))
    removed = sorted(set(before) - set(src))
    for name in removed:
        (COPY / name).unlink()
    record = make_record(COPY)
    (COPY / RECORD).write_text(json.dumps(record, indent=1) + "\n", encoding="utf-8", newline="\n")
    missing, extra, different = compare(before, src)
    print("%s -> %s" % (pkg, COPY))
    print("%d modules; new: %d, changed: %d, removed: %d, unchanged: %d" % (
        len(src), len(missing), len(different), len(removed), len(src) - len(missing) - len(different)))
    for label, names in (("new", missing), ("changed", different), ("removed", removed)):
        for n in names:
            print("  %s: %s" % (label, n))
    print("record: %s (version %s, tree %s)" % (COPY / RECORD, record["version"], record["tree"][:12]))
    return 0


def check(source, explicit):
    record = read_record()
    if record is None:
        print("no record %s: the copy was not made by `vendor_cod4ff.py update`" % (COPY / RECORD))
        return 1
    bad = False
    missing, extra, different = compare(modules(COPY), record["files"])
    if missing or extra or different:
        bad = True
        print("the copy differs from its record (edited by hand?): different %s, missing %s, not in the record %s" % (
            different, missing, extra))
    else:
        print("copy = record: %d modules, version %s, tree %s" % (len(record["files"]), record["version"], record["tree"][:12]))
    pkg = package_dir(source)
    if pkg is None:
        if explicit:
            print("no cod4ff package in %s" % source)
            return 2
        print("source not checked: no folder %s (name it with --source DIR)" % source)
        return 1 if bad else 0
    missing, extra, different = compare(record["files"], modules(pkg))
    if missing or extra or different:
        bad = True
        print("the record differs from the source %s (run `vendor_cod4ff.py update`): different %s, only in the source %s, "
              "only in the copy %s" % (pkg, different, missing, extra))
    else:
        print("record = source: %s" % pkg)
    return 1 if bad else 0


def main(argv=None):
    ap = argparse.ArgumentParser(description="Make or check tools/export/cod4ff, the generated copy of cod4-ff's parser.")
    ap.add_argument("action", choices=("update", "check"))
    ap.add_argument("--source", metavar="DIR", help="the cod4-ff project folder (default: the folder cod4-ff beside this project)")
    a = ap.parse_args(argv)
    source = Path(a.source) if a.source else default_source()
    return update(source) if a.action == "update" else check(source, bool(a.source))


if __name__ == "__main__":
    sys.dont_write_bytecode = True
    sys.exit(main())
