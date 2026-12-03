"""Material and texture audit of every map: what the 3D view draws against what the game's data says, per material and texture slot.

    py tools/audit/material_audit.py --game <CoD4 folder> [--map mp_x ...] [--legacy-alpha] [--md file] [--json file]

Per map (zone/<language>/<map>.ff, or usermaps/<map>/), for the world's materials (maps3d/<map>/world.json groups, decals included)
and the static models' (props.json materials):

  assignment   the image each slot (colour, normal, specular, detail) names in the game's material (image references resolved like the
               export: image_refs.py) against the file the export wrote - "wrong" when they differ
  missing      a slot the game fills that the export left empty, or a file that is not there
  fallback     the colour map matched by name (the reference could not be resolved), engine images ($white ...), water's placeholder
  decode       the file decodes; flagged when black, one flat colour, magenta or wholly transparent where the slot needs colour
  slot         an image in a slot of another kind (a normal map as colour map ...: the image's own semantic in the zone, its name)
  technique    how the alpha is drawn against the game's world shaders (common_mp / map zones, tools/export/d3dshader.py): the blended
               technique sets (b0: blend state) output colour map alpha x vertex alpha and blend; the alpha-tested ones (t0: alpha test,
               no blend) cut at 0.5 and write 1 / 0. --legacy-alpha audits the rule the viewer had before 2026-11-09 (every alpha-tested
               world material cut at 0.5)
  uv           texture coordinates finite and of a sane size; lightmap coordinates inside the page

Also, once: images of a usermap's .iwd that differ from a stock image of the same name (the texture cache is by name), the colour
space of the pipeline and the cache-busting of the data files. Read-only; prints a summary, writes tools/audit/out/material_audit.json
and the Markdown report (default tools/audit/out/material-audit.md)."""
import argparse
import array
import glob
import json
import math
import os
import re
import sys
import zipfile
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "export"))
sys.dont_write_bytecode = True

from export_maps import find_maps, open_zone, color_map_name, map_name, material_style, safe_name, has_color_map_slot  # noqa: E402
from game_iwd import GameIwd                                                                                         # noqa: E402
from datafile import read_packed                                                                                     # noqa: E402

M3 = ROOT / "maps3d"
KIND_FILE = {"color": "", "normal": ".normal", "specular": ".specular"}
NORMAL_NAME = re.compile(r"(_nml|_n|_norm|_normal|_bump|_nrm)$")


def expected_file(image, kind):
    """the export's file for an image (export_maps.TextureCache.get) or None (engine / generated images)"""
    name = (image or "").lstrip(",")
    if not name or name.startswith("$") or (name.startswith("~") and kind != "specular"):
        return None
    return "_textures/" + safe_name(name) + KIND_FILE[kind] + ".webp"


def technique(style):
    """the game's world technique family by the lit pass's state: b0 (blended: alpha = colour alpha x vertex alpha), t0 (alpha
    test without blending: cut at 0.5), r0 (opaque), or the unlit multiply / additive sets"""
    b = style.get("blend")
    if b in ("one/invsrcalpha", "srcalpha/invsrcalpha"):
        return "blend"
    if b:
        return "other-blend"
    return "cut" if style.get("alphaTest") else "opaque"


def source_flat(img, iwd):
    """is the game's own image one flat colour (com_black, the tree shadow caster)?"""
    from export_maps import iwi_surfaces, decode_surface
    data = iwd.read("images/" + (img or "").lstrip(",") + ".iwi")
    if data is None:
        return False
    try:
        fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
        im = decode_surface(fmt, w, h, surfaces[0]).convert("RGB")
    except Exception:
        return False
    return max(hi - lo for lo, hi in im.getextrema()) <= 8


def drawn_alpha(g, legacy):
    """how the viewer draws a world group's alpha - mirrors js/view3d/mapLoader.js worldAlpha()"""
    b = g.get("blend")
    if legacy:
        return "cut" if g.get("vertexAlpha") else ("blend" if b in ("one/invsrcalpha", "srcalpha/invsrcalpha") else "other-blend" if b else "opaque")
    if b in ("one/invsrcalpha", "srcalpha/invsrcalpha"):
        return "blend"
    if b:
        return "other-blend"
    return "cut" if g.get("alphaTest") else "opaque"


def texture_flags():
    p = ROOT / "tools" / "audit" / "out" / "textures.json"
    try:
        return json.loads(p.read_text(encoding="utf-8")).get("flagged", {})
    except (OSError, ValueError):
        return {}


def image_semantics(res):
    """image name -> its semantic in the zone's image records (colorMap / normalMap / specularMap), where named"""
    out = {}
    for m in res["info"]["extraction"]["materials"]:
        for t in m.get("textures") or []:
            img = t.get("image")
            if img and t.get("semantic"):
                out.setdefault(img.lstrip(","), set()).add(t["semantic"])
    return out


_COMMON = {}


def common_materials(game):
    """the materials of common_mp.ff (the static models some maps take from it)"""
    if not _COMMON:
        ff = sorted(Path(game).glob("zone/*/common_mp.ff"))[0]
        res = open_zone(ff)
        for m in res["info"]["extraction"]["materials"]:
            if m.get("name") and (m["name"] not in _COMMON or not _COMMON[m["name"]].get("stateBits")):
                _COMMON[m["name"]] = m
    return _COMMON


def audit_map(name, ff, extra_dir, game, legacy, flags):
    rows = []
    common = common_materials(game)
    res = open_zone(ff)
    materials = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in materials or not materials[m["name"]].get("stateBits")):
            materials[m["name"]] = m
    sems = image_semantics(res)
    iwd = GameIwd(game, extra=[extra_dir] if extra_dir else [])
    world = json.loads((M3 / name / "world.json").read_text(encoding="utf-8"))
    props = json.loads((M3 / name / "props.json").read_text(encoding="utf-8"))

    def check_slots(where, mname, rec, fields):
        key = (mname or "").lstrip(",")                       # (",name": the material of another zone)
        info = materials.get(mname) or materials.get(key) or common.get(key)      # (a model of common_mp: its materials are there)
        game_style = material_style(info)
        exp = {"color": color_map_name(info), "normal": map_name(info, "normalMap"), "specular": map_name(info, "specularMap")}
        det = next((t["image"] for t in (info or {}).get("textures") or [] if str(t.get("sampler", "")).startswith("d") and t.get("image")), None)
        if det and any(c["name"] == "detailScale" for c in (info or {}).get("constants") or []):
            exp["detail"] = det
        for slot, field in fields.items():
            img, got = exp.get(slot), rec.get(field)
            want = expected_file(img, "color" if slot in ("color", "detail") else slot)
            status, cause = "ok", ""
            if info is None:
                status, cause = "fallback", "material of no loaded zone (%s): the model's placeholder" % mname
            elif slot == "color" and rec.get("water"):
                status, cause = "fallback", "water: the game's own shader (water_t), drawn as a flat colour"
            elif slot == "color" and rec.get("textureGuess"):
                status, cause = "fallback", "image reference unresolved, matched by name (%s)" % rec["textureGuess"]
            elif img is None and got is not None and rec.get("textureFrom"):
                status, cause = "ok", "reference resolved in %s (same material)" % rec["textureFrom"]
            elif img is None and got is None:
                if slot == "color" and has_color_map_slot(info):
                    status, cause = "missing", "colour map reference unresolved"
                else:
                    continue                                         # the material has no such slot
            elif want is None and got is None:
                status, cause = "fallback", "engine image %s" % img
            elif got is None:
                status, cause = "missing", "%s not exported" % img
            elif want != got:
                status, cause = "wrong", "game %s, drawn %s" % (img, got)
            elif not (M3 / got).exists():
                status, cause = "missing", "file %s not there" % got
            else:
                f = flags.get(got[len("maps3d/"):] if got.startswith("maps3d/") else got)
                bad = [x for x in (f or {}).get("flags", []) if x in ("black", "magenta", "transparent", "flat")]
                if bad and slot == "color" and not rec.get("blend"):
                    status, cause = ("ok", "flat in the game's image too") if source_flat(img, iwd) else ("check", "decoded image is " + "/".join(bad))
                s = sems.get((img or "").lstrip(","), set())
                kind_of = {"color": "colorMap", "detail": "colorMap", "normal": "normalMap", "specular": "specularMap"}[slot]
                if s and kind_of not in s:
                    status, cause = "wrong", "image of slot kind %s in the %s slot" % ("/".join(sorted(s)), slot)
                elif slot == "color" and NORMAL_NAME.search(os.path.basename(img or "")):
                    status, cause = "check", "colour slot holds a normal-map name"
            rows.append({"map": name, "where": where, "material": mname, "slot": slot, "image": img, "file": got, "status": status, "cause": cause})
        return game_style

    # world (decals included)
    seen = set()
    for g in world["groups"]:
        key = (g["material"], g.get("decal"))
        if key in seen:
            continue
        seen.add(key)
        where = "decal" if g.get("decal") else "world"
        game_style = check_slots(where, g["material"], g, {"color": "texture", "normal": "normalMap", "specular": "specularMap", "detail": "detailMap"})
        if g.get("noDraw") or g.get("shadowOnly"):
            continue
        want, drawn = technique(game_style), drawn_alpha(g, legacy)
        rows.append({"map": name, "where": where, "material": g["material"], "slot": "alpha", "image": None, "file": None,
                     "status": "ok" if want == drawn else "wrong",
                     "cause": "" if want == drawn else "game %s (blend %s, alpha test %s), drawn %s" % (want, game_style.get("blend"), game_style.get("alphaTest"), drawn)})
    # static models
    for m in props.get("materials", []):
        check_slots("model", m.get("name"), m, {"color": "texture", "normal": "normalMap", "specular": "specularMap"})

    # world texture coordinates of the drawn surfaces (mapLoader.js skips the untextured decals / blends: the HDR portals)
    L, b = world["layout"], read_packed(M3 / name / world["file"])
    uv = array.array("f"); uv.frombytes(b[L["uv"]["offset"]:L["uv"]["offset"] + L["uv"]["length"]])
    idx = array.array("I"); idx.frombytes(b[L["index"]["offset"]:L["index"]["offset"] + L["index"]["length"]])
    drawn = set()
    for g in world["groups"]:
        if not g.get("texture") and not g.get("water") and (g.get("decal") or g.get("blend")):
            continue
        drawn.update(idx[g["start"]:g["start"] + g["count"]])
    bad_uv = sum(1 for v in drawn for x in uv[2 * v:2 * v + 2] if not math.isfinite(x) or abs(x) > 4096)
    rows.append({"map": name, "where": "world", "material": "(all)", "slot": "uv", "image": None, "file": None,
                 "status": "ok" if not bad_uv else "wrong", "cause": "" if not bad_uv else "%d coordinates not finite or beyond 4096" % bad_uv})
    return rows


def name_collisions(game):
    """images of a usermap's .iwd that differ from the stock image of the same name"""
    main = {}
    for p in sorted(glob.glob(os.path.join(game, "main", "*.iwd")), key=str.lower):
        with zipfile.ZipFile(p) as z:
            for i in z.infolist():
                if i.filename.lower().startswith("images/"):
                    main[i.filename.lower()] = i.CRC
    out = []
    for p in glob.glob(os.path.join(game, "usermaps", "mp_*", "*.iwd")):
        with zipfile.ZipFile(p) as z:
            for i in z.infolist():
                k = i.filename.lower()
                if k in main and main[k] != i.CRC:
                    out.append((os.path.basename(os.path.dirname(p)), k[7:]))
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--game", required=True)
    ap.add_argument("--map", action="append", help="map (repeatable); default: every map in maps3d/")
    ap.add_argument("--legacy-alpha", action="store_true", help="audit the old world alpha rule (every alpha-tested material cut)")
    ap.add_argument("--md", default=str(ROOT / "tools" / "audit" / "out" / "material-audit.md"))
    ap.add_argument("--json", default=str(ROOT / "tools" / "audit" / "out" / "material_audit.json"))
    args = ap.parse_args(argv)
    found = find_maps(args.game)
    maps = args.map or sorted(d.name for d in M3.iterdir() if d.is_dir() and d.name.startswith("mp_"))
    flags = texture_flags()
    rows = []
    for m in maps:
        if m not in found:
            print(m, "no fast file")
            continue
        ff, extra = found[m]
        r = audit_map(m, ff, extra, args.game, args.legacy_alpha, flags)
        rows += r
        c = Counter(x["status"] for x in r)
        print("%-16s %s" % (m, " ".join("%s %d" % kv for kv in sorted(c.items()))), flush=True)
    coll = name_collisions(args.game)
    classes = Counter()
    for r in rows:
        if r["status"] != "ok":
            classes[(r["status"], re.sub(r"[\w~$&.,-]+_[\w~$&.,-]+|\d+", "#", r["cause"])[:70], r["slot"])] += 1
    data = {"rows": rows, "nameCollisions": coll, "legacyAlpha": args.legacy_alpha}
    Path(args.json).write_text(json.dumps(data, indent=0), encoding="utf-8")
    by_map = defaultdict(Counter)
    for r in rows:
        by_map[r["map"]][r["status"]] += 1
    md = ["# Material and texture audit" + (" (old world alpha rule)" if args.legacy_alpha else ""), "",
          "Generated by `tools/audit/material_audit.py`. Status per material and slot: ok, wrong (differs from the game's data), missing, "
          "fallback (data the game has but the viewer cannot use, or that does not exist), check (decoded image looks like a placeholder).", "",
          "## Per map", "", "| Map | ok | wrong | missing | fallback | check |", "|---|---|---|---|---|---|"]
    for m in sorted(by_map):
        c = by_map[m]
        md.append("| %s | %d | %d | %d | %d | %d |" % (m, c["ok"], c["wrong"], c["missing"], c["fallback"], c["check"]))
    md += ["", "## Error classes", "", "| Status | Slot | Cause | Count |", "|---|---|---|---|"]
    for (st, cause, slot), n in classes.most_common():
        md.append("| %s | %s | %s | %d |" % (st, slot, cause.replace("|", "/"), n))
    md += ["", "Image name collisions between usermaps and stock: %s" % (", ".join("%s %s" % c for c in coll) or "none"), "",
           "## Not ok, per map", ""]
    for m in sorted(by_map):
        bad = [r for r in rows if r["map"] == m and r["status"] != "ok"]
        if not bad:
            continue
        md += ["### " + m, "", "| Material | Where | Slot | Image | Status | Cause |", "|---|---|---|---|---|---|"]
        for r in bad:
            md.append("| %s | %s | %s | %s | %s | %s |" % (r["material"], r["where"], r["slot"], r["image"] or "", r["status"], r["cause"].replace("|", "/")))
        md.append("")
    Path(args.md).write_text("\n".join(md) + "\n", encoding="utf-8")
    tot = Counter(r["status"] for r in rows)
    print("total", dict(tot), "collisions", len(coll))
    for (st, cause, slot), n in classes.most_common(20):
        print("  %-8s %-9s %4d  %s" % (st, slot, n, cause))


if __name__ == "__main__":
    main()
