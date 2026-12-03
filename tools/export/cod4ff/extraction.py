"""Merge the parse results and build the output files.

Steps (see loader.py):
  1. merge_records      the records of the sequential pass, sorted by zone offset
  2. (refs.py)          resolve string references
  3. assign_asset_names give entries of the asset list their names
  4. build_output       group duplicates, create the file contents

Output files (paths are relative to the per-fast-file output folder):
  raw/<name>             rawfile, stringtable (.csv), original path
  raw/<name>.ents        map_ents (the map's entity string)
  localize.txt           all localize entries: KEY = "value"
"""

import codecs
import re

from .assets import ASSET_LOCALIZE_ENTRY, ASSET_MAP_ENTS, ASSET_RAWFILE, ASSET_STRINGTABLE
from .assettypes import asset_type_name

EXTRACTABLE_TYPES = (ASSET_RAWFILE, ASSET_STRINGTABLE, ASSET_LOCALIZE_ENTRY, ASSET_MAP_ENTS)
# Types whose count in the asset list we compare with what we found.
COVERAGE_TYPES = (ASSET_LOCALIZE_ENTRY, ASSET_RAWFILE, ASSET_STRINGTABLE)
LOCALIZE_FILE = "localize.txt"
UNRESOLVED_LOCALIZE = "<unresolved reference>"
UNRESOLVED_CELL = b"<unresolved>"

_WINDOWS_RESERVED = {"CON", "PRN", "AUX", "NUL"} | {"COM%d" % i for i in range(1, 10)} \
    | {"LPT%d" % i for i in range(1, 10)}
_BAD_PATH_CHARS_RE = re.compile(r'[<>:"|?*\x00-\x1f]')


# --------------------------------------------------------------------------
# Text helpers
# --------------------------------------------------------------------------

def _c1_fallback(err):
    # Bytes that Windows-1252 leaves undefined (0x81, 0x8D, ...) map to the
    # same code point, exactly like the browser's TextDecoder("windows-1252").
    return "".join(chr(b) for b in err.object[err.start:err.end]), err.end


codecs.register_error("cod4ff-c1", _c1_fallback)


def decode_cp1252(data):
    """Decode game text (Windows-1252) to str."""
    return data.decode("cp1252", errors="cod4ff-c1")


def escape_localize(text):
    """Escape a localize value for one line in double quotes."""
    return (text.replace("\\", "\\\\").replace('"', '\\"')
            .replace("\n", "\\n").replace("\r", "\\r").replace("\t", "\\t"))


def safe_path(name):
    """Turn an asset name into a safe relative path with '/' separators.

    Drops empty, '.' and '..' parts, replaces characters that Windows does
    not allow and prefixes reserved device names (CON, NUL, ...).
    """
    parts = []
    for part in name.replace("\\", "/").split("/"):
        if part in ("", ".", ".."):
            continue
        part = _BAD_PATH_CHARS_RE.sub("_", part).rstrip(" .") or "_"
        if part.split(".")[0].upper() in _WINDOWS_RESERVED:
            part = "_" + part
        parts.append(part)
    return "/".join(parts) or "_"


def stringtable_to_csv(rec):
    """Build the .csv bytes of a stringtable record (unresolved cells are marked)."""
    cols = rec["columns"]
    lines = []
    for row in range(rec["rows"]):
        cells = []
        for v in rec["values"][row * cols:(row + 1) * cols]:
            if isinstance(v, dict):
                v = UNRESOLVED_CELL
            if any(c in v for c in (b",", b'"', b"\n", b"\r")):
                v = b'"' + v.replace(b'"', b'""') + b'"'
            cells.append(v)
        lines.append(b",".join(cells) + b"\n")
    return b"".join(lines)


# --------------------------------------------------------------------------
# Steps
# --------------------------------------------------------------------------

def merge_records(records):
    """The records sorted by zone offset, one per offset, each with "methods": how it was read
    (["sequential"]: every record is the sequential pass's)."""
    by_offset = {}
    for rec in records:
        rec["methods"] = [rec["method"]]
        by_offset.setdefault(rec["offset"], rec)
    return [by_offset[o] for o in sorted(by_offset)]


def assign_asset_names(asset_list, records):
    """Set "name" on asset list entries where it is known: a record of the sequential pass
    knows its list index."""
    for entry in asset_list:
        entry["name"] = None
    for rec in records:
        if "index" in rec:
            asset_list[rec["index"]]["name"] = rec["name"]


def coverage(asset_list, records):
    """Compare list counts with found counts for the simple asset types."""
    result = {}
    for type_id in COVERAGE_TYPES:
        in_list = sum(1 for e in asset_list if e["type"] == type_id)
        found = sum(1 for r in records if r["type"] == type_id)
        if in_list or found:
            result[asset_type_name(type_id)] = {"inList": in_list, "found": found}
    return result


def asset_coverage(asset_list, records):
    """What the parser makes of every asset type of the list: {typeName: {listed, named, parsed}}.

    listed  entries of that type in the asset list
    named   of these, the entries whose name is known
    parsed  of these, the entries whose data was read to its end: the records of the
            sequential pass (a ',name' placeholder of an asset of another zone included: the
            empty struct and the name are all there is)
    When the sequential pass reads the whole list, "parsed" equals "listed" for every type but
    the ones that have no data in the stream (snddriver_globals; see the README, "Coverage").
    Behind a stop of the pass nothing is read: "parsed" counts the entries before it.
    Materials and images found inside other assets are not entries of the list and not counted.
    """
    listed, named, parsed = {}, {}, {}
    for e in asset_list:
        listed[e["type"]] = listed.get(e["type"], 0) + 1
        named[e["type"]] = named.get(e["type"], 0) + (e.get("name") is not None)
    for rec in records:
        if "index" in rec:
            parsed[rec["type"]] = parsed.get(rec["type"], 0) + 1
    return {asset_type_name(t): {"listed": listed[t], "named": named[t], "parsed": min(listed[t], parsed.get(t, 0))}
            for t in sorted(listed)}


def _content(rec):
    t = rec["type"]
    if t == ASSET_STRINGTABLE:
        return stringtable_to_csv(rec)
    if t == ASSET_LOCALIZE_ENTRY:
        return rec["value"] if isinstance(rec["value"], bytes) else None
    return rec["data"]


def build_output(records):
    """Group the records into extracted assets and create the output files.

    Returns (extracted, files): extracted is the list for info.json, files is
    a list of {"path", "data"} with the file contents (bytes).
    """
    groups = []          # one entry per distinct (type, name, content)
    by_key = {}
    for rec in records:
        # skip other types and the empty end-of-zone marker (see assets.read_rawfile)
        if rec["type"] not in EXTRACTABLE_TYPES or (rec.get("marker") and not rec["data"]):
            continue
        content = _content(rec)
        key = (rec["type"], rec["name"])
        same = [g for g in by_key.get(key, []) if g["content"] == content]
        if same:
            g = same[0]
            g["occurrences"] += 1
            continue
        g = {"rec": rec, "content": content, "occurrences": 1, "methods": list(rec["methods"])}
        groups.append(g)
        by_key.setdefault(key, []).append(g)

    files = []
    used_paths = set()
    localize_lines = []
    extracted = []
    for g in groups:
        rec = g["rec"]
        t = rec["type"]
        if t == ASSET_LOCALIZE_ENTRY:
            path = LOCALIZE_FILE
            if g["content"] is None:
                localize_lines.append("%s = %s" % (rec["name"], UNRESOLVED_LOCALIZE))
            else:
                localize_lines.append('%s = "%s"'
                                      % (rec["name"], escape_localize(decode_cp1252(g["content"]))))
        else:
            path = "raw/" + safe_path(rec["name"]) + (".ents" if t == ASSET_MAP_ENTS else "")
            path = _unique_path(path, used_paths)
            files.append({"path": path, "data": g["content"]})
        extracted.append({
            "type": rec["typeName"],
            "name": rec["name"],
            "file": path,
            "size": len(g["content"]) if g["content"] is not None else 0,
            "offset": rec["offset"],
            "methods": g["methods"],
            "occurrences": g["occurrences"],
            "unresolvedRefs": rec.get("unresolvedRefs", 0),
        })

    if localize_lines:
        files.append({"path": LOCALIZE_FILE,
                      "data": ("\n".join(localize_lines) + "\n").encode("utf-8")})
    return extracted, files


def _unique_path(path, used):
    """Avoid overwriting: Windows paths are case-insensitive, so compare lower-case."""
    candidate, n = path, 2
    while candidate.lower() in used:
        dot = path.rfind(".")
        slash = path.rfind("/")
        if dot > slash:
            candidate = "%s~%d%s" % (path[:dot], n, path[dot:])
        else:
            candidate = "%s~%d" % (path, n)
        n += 1
    used.add(candidate.lower())
    return candidate
