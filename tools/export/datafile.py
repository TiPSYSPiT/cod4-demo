"""The maps' binary files are stored gzipped: maps3d/<map>/<name>.bin.gz instead of <name>.bin.

GitHub Pages compresses a .bin on the way to the browser anyway, so the download is the same; stored gzipped the
files take a third of the space in the repository and on the site (world.bin, props.bin, props_coll.bin, dynents.bin,
sight.bin, lightgrid.bin, script_coll.bin and cells.bin of the 26 maps: 588 MB -> 176 MB; the site's limit is 1 GB). The JSON
headers keep naming the plain file ("file": "world.bin"); the 3D view finds the .gz in maps3d/manifest.json and unpacks
it in the browser (js/view3d/data.js fetchBinary), the tools read and write through this module.

    write_packed(path, data)   data -> <path>.gz (a plain <path> left by an older export is removed)
    read_packed(path)          the data of <path>.gz, else of a plain <path>
    packed_exists(path)        is there either?

    py tools/export/datafile.py pack [DIR]       every plain *.bin of the map folders under DIR (default maps3d) -> .gz
    py tools/export/datafile.py unpack [DIR]     the other way (the plain files back, the .gz removed)
    py tools/export/datafile.py check [DIR]      list plain or doubled files, verify every .gz; exit code 1 on a finding

The gzip stream has no time stamp and no file name: the same data gives the same bytes (and the same hash in the
manifest). Only the maps' own folders are packed - the shared ones (_characters, _fx, _hud, _sound, _textures) are
read by other loaders and stay as they are.
"""
import gzip
import struct
import sys
import zlib
from pathlib import Path

SUFFIX = ".gz"
LEVEL = 9


def packed_path(path):
    return Path(str(path) + SUFFIX)


def pack_bytes(data):
    return gzip.compress(bytes(data), LEVEL, mtime=0)


def write_packed(path, data):
    path = Path(path)
    packed_path(path).write_bytes(pack_bytes(data))
    if path.exists():
        path.unlink()


def read_packed(path):
    path = Path(path)
    gz = packed_path(path)
    if gz.exists() and not path.exists():
        return gzip.decompress(gz.read_bytes())
    return path.read_bytes()        # (a plain file is the newer one: an export step that does not pack wrote it)


def packed_exists(path):
    return Path(path).exists() or packed_path(path).exists()


def map_dirs(root):
    """the folders of the exported maps under root (those with a world.json)"""
    return sorted(d for d in Path(root).iterdir() if d.is_dir() and not d.name.startswith("_") and (d / "world.json").exists())


def pack_tree(root, log=print):
    n = before = after = 0
    for d in map_dirs(root):
        for p in sorted(d.glob("*.bin")):
            data = p.read_bytes()
            write_packed(p, data)
            n += 1
            before += len(data)
            after += packed_path(p).stat().st_size
    log("packed %d files: %.1f MB -> %.1f MB" % (n, before / 1e6, after / 1e6))
    return n


def unpack_tree(root, log=print):
    n = 0
    for d in map_dirs(root):
        for gz in sorted(d.glob("*.bin" + SUFFIX)):
            plain = gz.with_name(gz.name[:-len(SUFFIX)])
            if not plain.exists():
                plain.write_bytes(gzip.decompress(gz.read_bytes()))
            gz.unlink()
            n += 1
    log("unpacked %d files" % n)
    return n


def check_tree(root, log=print):
    """-> the findings: plain files (not packed yet), files present both ways, .gz files that do not unpack"""
    bad = []
    for d in map_dirs(root):
        for p in sorted(d.glob("*.bin")):
            bad.append("%s/%s: %s" % (d.name, p.name, "plain and packed - the plain one is newer, pack again" if packed_path(p).exists() else "not packed"))
        for gz in sorted(d.glob("*.bin" + SUFFIX)):
            try:
                raw = gz.read_bytes()
                data = gzip.decompress(raw)
                crc, size = struct.unpack("<II", raw[-8:])
                if zlib.crc32(data) != crc or len(data) != size:
                    raise ValueError("checksum")
            except (OSError, EOFError, ValueError, zlib.error) as e:
                bad.append("%s/%s: does not unpack (%s)" % (d.name, gz.name, e))
    for b in bad:
        log("  " + b)
    return bad


def main(argv):
    if len(argv) < 2 or argv[1] not in ("pack", "unpack", "check"):
        print(__doc__)
        return 2
    root = Path(argv[2]) if len(argv) > 2 else Path(__file__).resolve().parents[2] / "maps3d"
    if argv[1] == "pack":
        pack_tree(root)
        return 0
    if argv[1] == "unpack":
        unpack_tree(root)
        return 0
    bad = check_tree(root)
    print("ok: every binary of the map folders is packed and unpacks" if not bad else "%d finding(s)" % len(bad))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
