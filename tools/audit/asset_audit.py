"""Asset audit of the exported maps (cod4-demo): what the game's zone holds against what the export
wrote, per static model (prop), dynamic entity model, script model and world material, grouped by root cause.

    py tools/audit/asset_audit.py --game <CoD4 folder> [--map mp_strike ... | --all] [--md docs/asset-audit.md]

Reads the map's fast file (materials with their texture tables, techniques and state bits, the XModels
with their LODs, surfaces and vertex colours, the image references) and the exported maps3d/<map>/
files (props.json / props.bin, dynents.json, world.json / world.bin, entities.json, maps3d/_characters, the
texture cache; --data: another folder than the project's maps3d). Writes maps3d/<map>/audit.json (the 3D view's
audit mode colours the assets by it: the same data gives the same file) and the report (Markdown). Default maps:
those of the sample demos (docs/validation.md); --all: every exported map.
"""

import argparse
import array
import copy
import json
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "tools" / "export"))

from export_maps import find_maps, color_map_name                        # noqa: E402
from cod4ff.dds import IWI_FORMATS, read_iwi_header                      # noqa: E402
from game_iwd import GameIwd                                             # noqa: E402
from parser_hooks import open_file, string_at                            # noqa: E402
from image_refs import image_name, name_image_refs                       # noqa: E402
from xmodel import zone_models                                           # noqa: E402
from datafile import read_packed                                         # noqa: E402

DEMO_MAPS = ["mp_strike", "mp_backlot_x", "mp_crash", "mp_cluster", "mp_crossfire", "mp_citystreets"]
MAPS3D = ROOT / "maps3d"
LIT = range(7, 21)                     # TECHNIQUE_LIT .. TECHNIQUE_LIT_INSTANCED_OMNI_SHADOW
UNLIT, EMISSIVE, SHADOW_DEPTH, SHADOW_COLOR = 4, 5, 2, 3

# the statuses of the audit mode (worst first)
BLEND_FACTORS = {"zero", "one", "srccolor", "invsrccolor", "srcalpha", "invsrcalpha", "destalpha", "invdestalpha",
                 "destcolor", "invdestcolor"}         # export_maps.py BLEND, all drawn by js/view3d/blend.js
STATUS_ORDER = ["fallback", "no-material", "missing-texture", "shadow-only", "non-render", "unsupported", "ok"]


def technique_class(info):
    """How the game draws a material, from the techniques its technique set has (stateBitsEntry 255 =
    the technique is missing): lit (the lit passes), emissive (glows, effects), unlit, shadowcaster
    (only the shadow map passes: never drawn in the colour pass), none"""
    e = (info or {}).get("stateBitsEntry") or []
    has = lambda t: t < len(e) and e[t] != 0xFF
    if any(has(t) for t in LIT):
        return "lit"
    if has(EMISSIVE):
        return "emissive"
    if has(SHADOW_DEPTH) or has(SHADOW_COLOR):
        return "shadowcaster"
    if has(UNLIT):
        return "unlit"
    return "none"


class Formats:
    """IWI header format of an image in the .iwd archives (cached)"""

    def __init__(self, iwd):
        self.iwd, self.cache = iwd, {}

    def get(self, name):
        name = (name or "").lstrip(",")
        if not name or name.startswith("$") or name.startswith("~"):
            return "engine" if name.startswith("$") else "generated" if name.startswith("~") else None
        if name not in self.cache:
            raw = self.iwd.read("images/" + name + ".iwi")
            if raw is None:
                self.cache[name] = "not in iwd"
            else:
                try:
                    h = read_iwi_header(raw)
                    f = h.get("format")
                    self.cache[name] = IWI_FORMATS.get(f, str(f)) + " %dx%d" % (h.get("width", 0), h.get("height", 0))
                except Exception as err:          # wavelet IWIs and the like
                    self.cache[name] = "unreadable (%s)" % err
        return self.cache[name]


def _sections(meta, blob):
    out = {}
    for k, s in meta.items():
        out[k] = blob[s["offset"]:s["offset"] + s["length"]]
    return out


def vertex_colours(zone, model):
    """(vertices, non-white vertices, min rgb, min alpha) of a model's surfaces (GfxPackedVertex.color)"""
    n = nonwhite = 0
    mn_rgb, mn_a = 255, 255
    for s in model["surfaces"]:
        if s["verts"] is None:
            continue
        for k in range(s["vertCount"]):
            c = zone[s["verts"] + 32 * k + 16:s["verts"] + 32 * k + 20]
            n += 1
            if c != b"\xff\xff\xff\xff":
                nonwhite += 1
                mn_rgb = min(mn_rgb, c[0], c[1], c[2])
                mn_a = min(mn_a, c[3])
    return n, nonwhite, mn_rgb, mn_a


def audit_material(name, entry, info, formats, null_before, null_after):
    """issues of one material: entry = the exported material (props.json / world.json group /
    character material), info = the extraction record (textures, techniques) -> (status, issues, row)"""
    issues = []
    tclass = technique_class(info)
    color = color_map_name(info)
    slot = any(t.get("semantic") == "colorMap" for t in (info or {}).get("textures") or [])
    tex = entry.get("texture") if entry else None
    drawn = not (entry or {}).get("shadowOnly") and not (entry or {}).get("noDraw")
    status = "ok"
    if info is None:
        issues.append("material not in the zone extraction")
    if tclass == "shadowcaster":
        issues.append("shadow caster only (no colour pass)" + ("; drawn by the viewer" if drawn else "; hidden"))
        if drawn:
            status = "shadow-only"
    elif tclass in ("unlit", "none") and info is not None:
        # a known technique set without a lit or the emissive technique: the game's scene never draws it
        issues.append("technique set: %s - no colour pass in the game" % tclass + ("; drawn by the viewer" if drawn else "; hidden"))
        if drawn:
            status = "non-render"
    elif tclass in ("emissive", "unlit", "none"):
        issues.append("technique set: %s" % tclass)
    if name in null_before:
        issues.append("image reference" + (" resolved" if name not in null_after else " NOT resolved"))
    if slot and not tex and drawn and tclass != "shadowcaster" and not (entry or {}).get("water"):
        issues.append("no colour map exported" + (" (engine image %s)" % color if color and color.startswith("$") else ""))
        if status == "ok":
            status = "missing-texture"
    if entry and entry.get("textureGuess"):
        issues.append("colour map guessed by name (%s)" % entry["textureGuess"])
    if entry and entry.get("blend") and entry["blend"] not in ("one/invsrcalpha",) and drawn:
        issues.append("blend %s" % entry["blend"])
    if entry and entry.get("water"):
        issues.append("water (own shader)")
    fmt = formats.get(color) if color else None
    row = {"name": name, "class": tclass, "texture": color, "format": fmt,
           "alphaTest": (entry or {}).get("alphaTest"), "blend": (entry or {}).get("blend"),
           "doubleSided": (entry or {}).get("doubleSided"), "textureAlpha": (entry or {}).get("textureAlpha"),
           "status": status, "issues": issues}
    return status, issues, row


def worst(statuses):
    for s in STATUS_ORDER:
        if s in statuses:
            return s
    return "ok"


def audit_map(name, ff, formats):
    t0 = time.time()
    res = open_file(ff)
    zone = res["zone"]
    infos = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in infos or not infos[m["name"]].get("stateBits")):
            infos[m["name"]] = m
    models = zone_models(res)                   # the XModels the parser's pass loaded
    by_name = {}
    for m in models:
        by_name.setdefault(m["name"], m)
    # image references: the materials whose colour map is a reference, before and after resolving
    ref_stats = name_image_refs(res, copy.deepcopy(res["info"]["extraction"]["materials"]))
    null_before, null_after = set(), set()
    for mname, info in infos.items():
        for t in info.get("textures") or []:
            if t.get("semantic") != "colorMap" or t.get("image"):
                continue
            if t.get("imageRef"):                    # an image another material loaded
                null_before.add(mname)
                if not image_name(res, t["imageRef"]):
                    null_after.add(mname)
            elif t.get("imageNameRef"):              # an image whose name is a string reference
                null_before.add(mname)
                if not string_at(res, t["imageNameRef"]):
                    null_after.add(mname)

    d = MAPS3D / name
    props = json.loads((d / "props.json").read_text(encoding="utf-8"))
    world = json.loads((d / "world.json").read_text(encoding="utf-8"))
    ents = json.loads((d / "entities.json").read_text(encoding="utf-8"))
    tex_index = json.loads((MAPS3D / "_textures" / "textures.json").read_text(encoding="utf-8"))
    blob = read_packed(d / "props.bin")
    sec = _sections(props["sections"], blob)
    inst = array.array("f"); inst.frombytes(sec["instances"])
    S = props["stride"]

    out = {"map": name, "models": {}, "world": {}, "script": {}, "materials": {}}
    mat_rows = {}

    def material(mname, entry):
        st, iss, row = audit_material(mname, entry, infos.get(mname), formats, null_before, null_after)
        mat_rows.setdefault(mname, row)
        return st, iss

    # static models
    placements = defaultdict(list)
    for i in range(props["instanceCount"]):
        o = i * S
        f, l, u = inst[o + 4:o + 7], inst[o + 7:o + 10], inst[o + 10:o + 13]
        det = f[0] * (l[1] * u[2] - l[2] * u[1]) - f[1] * (l[0] * u[2] - l[2] * u[0]) + f[2] * (l[0] * u[1] - l[1] * u[0])
        placements[int(inst[o])].append((inst[o + 13], det))
    prop_rows = []
    has_colors = "color" in props["sections"]
    ppos = array.array("f"); ppos.frombytes(sec["position"])
    for k, m in enumerate(props["models"]):
        statuses, issues = [], []
        zm = by_name.get(m["name"])
        if not m["lods"]:
            statuses.append("fallback"); issues.append("box: " + (m.get("fallback") or "no geometry"))
        lod0 = m["lods"][0] if m["lods"] else None
        mats = []
        for s in (lod0["surfaces"] if lod0 else []):
            if s["material"] < 0:
                statuses.append("no-material"); issues.append("surface without material (unresolved handle)")
                continue
            e = props["materials"][s["material"]]
            st, iss = material(e["name"], e)
            statuses.append(st)
            issues += ["%s: %s" % (e["name"], x) for x in iss]
            mats.append(e["name"])
        vc = vertex_colours(zone, zm) if zm else (0, 0, 255, 255)
        if vc[1]:
            issues.append("vertex colours (%d of %d not white, rgb down to %d, alpha down to %d)%s" % (
                vc[1], vc[0], vc[2], vc[3], "" if has_colors else " - not exported"))
            if not has_colors:
                statuses.append("unsupported")
        skinned = sum(1 for s in (zm or {}).get("surfaces", []) if s.get("skinned") or s.get("deformed"))
        if skinned:
            issues.append("%d skinned / deformed surfaces (drawn in the bind pose)" % skinned)
        # several bones / rigid vertex lists: the game draws static models from verts0 with the placement
        # only (r_draw_staticmodel.cpp) - the vertices are in model space; checked: every exported vertex
        # lies within the model's bounds
        lists = sum(s.get("vertListCount") or 0 for s in (zm or {}).get("surfaces", []))
        if zm and (zm["numBones"] > 1 or lists > 1):
            issues.append("%d bones, %d rigid vertex lists" % (zm["numBones"], lists))
        for l in m["lods"][:1]:                # (the bounds are LOD 0's: low LODs reach past them a little)
            v0, nv = l["vertexStart"], l["vertexCount"]
            if m["mins"] and nv and any(
                    min(ppos[3 * v0 + c:3 * (v0 + nv):3]) < m["mins"][c] - 8 or max(ppos[3 * v0 + c:3 * (v0 + nv):3]) > m["maxs"][c] + 8
                    for c in range(3)):
                issues.append("LOD %d: vertices outside the model's bounds" % l["lod"]); statuses.append("unsupported")
        pl = placements.get(k, [])
        scales = [p[0] for p in pl]
        mirrored = sum(1 for p in pl if p[1] < 0)
        if mirrored:
            issues.append("%d mirrored placements" % mirrored); statuses.append("unsupported")
        if scales and (min(scales) < 0.05 or max(scales) > 8):
            issues.append("unusual scale %.2f..%.2f" % (min(scales), max(scales)))
        status = worst(statuses)
        out["models"][m["name"]] = {"status": status, "issues": sorted(set(issues))}
        prop_rows.append({"name": m["name"], "count": m["count"], "lodsZone": len(zm["lods"]) if zm else None,
                          "lodsExported": [l["lod"] for l in m["lods"]], "surfaces": len(lod0["surfaces"]) if lod0 else 0,
                          "vertices": lod0["vertexCount"] if lod0 else 0, "triangles": lod0["indexCount"] // 3 if lod0 else 0,
                          "scale": (min(scales), max(scales)) if scales else None, "mirrored": mirrored,
                          "materials": mats, "source": m.get("source") or "map zone", "status": status,
                          "issues": sorted(set(issues))})

    # dynamic entities (dynents.json, in the props' format: tools/export/dynents_export.py). The 3D view draws their
    # models like the props', so its audit mode looks them up in "models" as well: a model that is both has one
    # entry, with the worse status
    dyn_file, dyn_rows, dyn_count = d / "dynents.json", [], 0
    if dyn_file.exists():
        dyn = json.loads(dyn_file.read_text(encoding="utf-8"))
        dyn_count = dyn["instanceCount"]
        for m in dyn["models"]:
            statuses, issues = [], []
            if not m["lods"]:
                statuses.append("fallback"); issues.append("box: " + (m.get("fallback") or "no geometry"))
            for s in (m["lods"][0]["surfaces"] if m["lods"] else []):
                if s["material"] < 0:
                    statuses.append("no-material"); issues.append("surface without material (unresolved handle)")
                    continue
                e = dyn["materials"][s["material"]]
                st, iss = material(e["name"], e)
                statuses.append(st)
                issues += ["%s: %s" % (e["name"], x) for x in iss]
            status = worst(statuses)
            dyn_rows.append({"name": m["name"], "count": m["count"], "status": status, "issues": sorted(set(issues))})
            have = out["models"].get(m["name"])
            if have is None:
                out["models"][m["name"]] = {"status": status, "issues": sorted(set(issues)), "dynEnt": True}
            else:
                have["status"] = worst([have["status"], status])
                have["issues"] = sorted(set(have["issues"]) | set(issues))

    # world materials (draw groups)
    wblob = read_packed(d / world["file"])
    L = world["layout"]
    col = wblob[L["color"]["offset"]:L["color"]["offset"] + L["color"]["length"]]
    idx = array.array("I"); idx.frombytes(wblob[L["index"]["offset"]:L["index"]["offset"] + L["index"]["length"]])
    world_rows = {}
    for g in world["groups"]:
        st, iss = material(g["material"], g)
        iss = list(iss)
        if g.get("blend") == "one/invsrcalpha" or g.get("alphaTest"):
            vs = set(idx[g["start"]:g["start"] + g["count"]])
            amin = min((col[4 * v + 3] for v in vs), default=255)
            if amin < 255:
                iss.append("alpha from the vertex colours (down to %d)%s" % (amin, "" if g.get("vertexAlpha") else " - not used by the viewer"))
                if not g.get("vertexAlpha"):
                    st = worst([st, "unsupported"])
        r = world_rows.setdefault(g["material"], {"name": g["material"], "triangles": 0, "groups": 0, "decal": g["decal"],
                                                 "status": "ok", "issues": set()})
        r["triangles"] += g["count"] // 3
        r["groups"] += 1
        r["status"] = worst([r["status"], st])
        r["issues"] |= set(iss)
    for r in world_rows.values():
        r["issues"] = sorted(r["issues"])
        out["world"][r["name"]] = {"status": r["status"], "issues": r["issues"]}

    # script models (the models the map's script entities show: entities.json collision models)
    script_names = sorted(set((ents.get("collision") or {}).get("models", {}).keys()) | {e["model"] for e in ents.get("scriptModels", [])})
    script_rows = []
    for sn in script_names:
        f = MAPS3D / "_characters" / (sn + ".json")
        if not f.exists():
            out["script"][sn] = {"status": "fallback", "issues": ["not exported"]}
            script_rows.append({"name": sn, "status": "fallback", "issues": ["not exported"]})
            continue
        c = json.loads(f.read_text(encoding="utf-8"))
        statuses, issues = [], []
        for s in c.get("surfaces", []):
            if s.get("material") is None or s["material"] < 0:
                statuses.append("no-material"); issues.append("surface without material")
                continue
            e = c["materials"][s["material"]]
            st, iss = material(e["name"], e)
            statuses.append(st)
            issues += ["%s: %s" % (e["name"], x) for x in iss]
        zm = by_name.get(sn)
        vc = vertex_colours(zone, zm) if zm else (0, 0, 255, 255)
        if vc[1]:
            issues.append("vertex colours (%d of %d not white)%s" % (vc[1], vc[0], "" if "color" in c.get("sections", {}) else " - not exported"))
            if "color" not in c.get("sections", {}):
                statuses.append("unsupported")
        status = worst(statuses)
        out["script"][sn] = {"status": status, "issues": sorted(set(issues))}
        script_rows.append({"name": sn, "vertices": c.get("vertexCount"), "triangles": c.get("triangleCount"),
                            "surfaces": len(c.get("surfaces", [])), "status": status, "issues": sorted(set(issues))})

    # effects: the runners whose effect is a guess (fx_export.py guess_references) and runners that fire an
    # effect looping forever again and again (dust/dust_wind_fast's wrong guess: a growing grey cloud)
    fxj = json.loads((d / "fx.json").read_text(encoding="utf-8"))
    common_doc = json.loads((MAPS3D / "_fx" / "common.json").read_text(encoding="utf-8"))
    alldefs = {k.lower(): v for k, v in common_doc["defs"].items()}
    alldefs.update({k.lower(): v for k, v in fxj["defs"].items()})
    fx_rows = []
    for dn, df in fxj["defs"].items():
        for e in df["elems"]:
            for vis in e["visuals"]:
                if "effect" not in vis:
                    continue
                child = alldefs.get((vis["effect"] or "").lower().lstrip(","))
                forever = bool(child and (child.get("msecLoopingLife") or 0) >= 0x7FFFFFFF and (child.get("counts") or [0])[0] > 0)
                bad = forever and e.get("class") == "looping"
                if vis.get("guess") or vis["effect"] is None or bad:
                    fx_rows.append({"effect": dn, "runner": e.get("class"), "child": vis["effect"], "guess": vis.get("guess"),
                                    "status": "unsupported" if bad or vis["effect"] is None else "ok",
                                    "issues": (["a looping runner fires an effect that loops forever"] if bad else [])
                                    + (["child unresolved"] if vis["effect"] is None else [])
                                    + (["child guessed (%s)" % vis["guess"]] if vis.get("guess") else [])})
    out["effects"] = fx_rows
    # the effects' materials: colour map, blend (every pair the game uses is drawn with its factors,
    # js/view3d/blend.js - an unmapped invdestcolor/one drew the floodlight beams as black cards) - the map's own and,
    # under them, the shared ones of _fx/common.json (the weapons', impacts' and explosions' effects every map draws)
    out["fxMaterials"] = {}
    for mn, fm in {**(common_doc.get("materials") or {}), **fxj["materials"]}.items():
        if fm.get("skip"):
            continue
        issues, status = [], "ok"
        b = fm.get("blend")
        if b and not all(x in BLEND_FACTORS for x in b.split("/")):
            issues.append("blend %s not mapped" % b); status = "unsupported"
        elif b and b != "srcalpha/invsrcalpha":
            issues.append("blend %s" % b)
        if fm.get("missing") or not fm.get("texture"):
            issues.append("no colour map exported (drawn as a soft round sprite)")
            if status == "ok":
                status = "missing-texture"
        out["fxMaterials"][mn] = {"status": status, "issues": issues}

    # normal maps written without the game's swizzle (TextureCache: x = alpha, y = green)
    normals_bad = sorted(k for k, v in tex_index.items() if k.endswith(".normal") and v.get("kind") == "2d")
    # textures with alpha written without the colour of their transparent texels (export_maps.py TextureCache:
    # premultiplied resize, WebP without "exact")
    alpha_bad = sorted(k for k, v in tex_index.items() if v.get("alpha") and v.get("exact") != 2)
    out["materials"] = mat_rows
    summary = {"map": name, "props": props["instanceCount"], "propModels": len(props["models"]),
               "propTriangles": props["stats"]["lod0InstanceTriangles"], "worldTriangles": world["triangleCount"],
               "worldMaterials": len(world_rows), "scriptModels": len(script_names),
               "dynEnts": dyn_count, "dynModels": len(dyn_rows),
               "imageRefs": ref_stats, "colourMapRefs": len(null_before), "colourMapRefsUnresolved": len(null_after),
               "normalMapsUnswizzled": len(normals_bad), "alphaTexturesWithoutExact": len(alpha_bad)}
    out["summary"] = summary
    (d / "audit.json").write_text(json.dumps(out, indent=1, default=list), encoding="utf-8", newline="\n")
    # (not in the file: the run's time - the file is published, and the same data gives the same file)
    summary = dict(summary, seconds=round(time.time() - t0, 1), dynRows=dyn_rows)
    summary["effectRunners"] = fx_rows
    return summary, prop_rows, world_rows, script_rows, mat_rows, normals_bad


# --------------------------------------------------------------------------
# Report
# --------------------------------------------------------------------------

CAUSES = [
    ("image-ref", "Colour maps that are image references", lambda i: "image reference" in i),
    ("shadow", "Shadow-caster materials drawn in the colour pass", lambda i: "shadow caster only" in i and "drawn by the viewer" in i),
    ("vertex-colour", "Model vertex colours not exported", lambda i: "vertex colours" in i and "not exported" in i),
    ("vertex-alpha", "World decals whose alpha is the vertex colour's", lambda i: "alpha from the vertex colours" in i and "not used" in i),
    ("no-material", "Surfaces without a material (unresolved material handles)", lambda i: "surface without material" in i),
    ("no-texture", "No colour map exported", lambda i: "no colour map exported" in i),
    ("guess", "Colour map guessed by name", lambda i: "guessed by name" in i),
    ("technique", "Technique sets the viewer draws differently (emissive / unlit)", lambda i: "technique set:" in i),
    ("blend", "Blend modes other than alpha (additive, multiply)", lambda i: i.startswith("blend ") or ": blend " in i),
    ("skinned", "Skinned / deformed static models", lambda i: "skinned" in i),
    ("bones", "Static models with several bones or rigid vertex lists (drawn from model-space vertices, as the game does)", lambda i: "rigid vertex lists" in i),
    ("bounds", "Vertices outside the model's bounds", lambda i: "outside the model's bounds" in i),
]


def md_report(results, path):
    L = ["# Asset audit (generated)", "",
         "Generated by `tools/audit/asset_audit.py` from the game's fast files and the exported `maps3d/` "
         "files; the 3D view's audit mode (`?audit=1`) colours the assets by the same statuses. Statuses: "
         "`fallback` (a box), `no-material`, `missing-texture`, `shadow-only` (a shadow-caster material in the "
         "colour pass), `non-render` (a material the game never draws - no lit or emissive technique - drawn), `unsupported` (data the viewer does not use: vertex colours, vertex alpha, mirrored "
         "placements), `ok`.", "",
         "| Map | Props (models) | Prop triangles (LOD 0) | World triangles | World materials | Script models | Colour maps as image references (unresolved) | Image references resolved | Normal maps unswizzled | Statuses (props / world / script) |",
         "|---|---|---|---|---|---|---|---|---|---|"]
    for s, props, world, script, mats, normals in results:
        cnt = lambda rows: Counter(r["status"] for r in rows)
        fmt = lambda c: ", ".join("%s %d" % (k, c[k]) for k in STATUS_ORDER if c.get(k))
        L.append("| %s | %d (%d) | %d | %d | %d | %d | %d (%d) | %d of %d | %d | %s / %s / %s |" % (
            s["map"], s["props"], s["propModels"], s["propTriangles"], s["worldTriangles"], s["worldMaterials"],
            s["scriptModels"], s["colourMapRefs"], s["colourMapRefsUnresolved"], s["imageRefs"]["resolved"],
            s["imageRefs"]["references"], s["normalMapsUnswizzled"], fmt(cnt(props)), fmt(cnt(world.values())), fmt(cnt(script))))
    L += ["", "## Findings by root cause", ""]
    for key, title, test in CAUSES:
        hits = defaultdict(set)
        for s, props, world, script, mats, normals in results:
            for kind, rows in (("prop", props), ("world", world.values()), ("script", script)):
                for r in rows:
                    if any(test(i) for i in r["issues"]):
                        hits[(kind, r["name"])].add(s["map"])
        L.append("### %s (%d assets)" % (title, len(hits)))
        L.append("")
        if not hits:
            L += ["None.", ""]
            continue
        by_kind = defaultdict(list)
        for (kind, n), maps in sorted(hits.items()):
            by_kind[kind].append("`%s` (%s)" % (n, ", ".join(sorted(maps))))
        for kind in ("prop", "script", "world"):
            if by_kind[kind]:
                L.append("- %s: %s" % ({"prop": "Static models", "script": "Script models", "world": "World materials"}[kind],
                                       "; ".join(by_kind[kind])))
        L.append("")
    ab = results[0][0].get("alphaTexturesWithoutExact", 0) if results else 0
    L += ["### Textures with alpha whose transparent texels lost their colour (%d textures)" % ab, "",
          ("The texture cache resized them premultiplied and wrote WebP without `exact`: the colour under alpha 0 "
           "became black or noise (black under the multiply decals, dark fringes on alpha-tested cards)." if ab else "None."), ""]
    nb = sorted({n for r in results for n in r[5]})
    L += ["### Normal maps without the game's swizzle (%d textures)" % len(nb), "",
          ("The texture cache wrote them as read (x is in the alpha channel, the shaders read red): " + ", ".join("`%s`" % n for n in nb[:40]) + (" ..." if len(nb) > 40 else "")) if nb else "None.", ""]

    L += ["### Effect runners with a guessed or unresolved effect", "",
          "| Map | Effect | Runner | Effect it fires | Status | Issues |", "|---|---|---|---|---|---|"]
    for s, *_ in results:
        for r in s.get("effectRunners", []):
            L.append("| %s | %s | %s | %s | %s | %s |" % (s["map"], r["effect"], r["runner"], r["child"] or "-", r["status"], "; ".join(r["issues"])))
    L += ["", "## Inventory per map", ""]
    for s, props, world, script, mats, normals in results:
        L += ["<details><summary>%s: %d static models, %d world materials, %d script models</summary>" % (
            s["map"], len(props), len(world), len(script)), "", "Static models:", "",
            "| Model | Placements | LODs (zone / exported) | Surfaces | Vertices | Triangles (LOD 0) | Scale | Materials (technique set class, colour map format) | Status | Issues |",
            "|---|---|---|---|---|---|---|---|---|---|"]
        for r in sorted(props, key=lambda r: r["name"]):
            ms = ", ".join("%s (%s, %s)" % (m, mats[m]["class"], mats[m]["format"] or "-") for m in dict.fromkeys(r["materials"]))
            sc = "%.2f-%.2f" % r["scale"] if r["scale"] else "-"
            L.append("| %s | %d | %s / %s | %d | %d | %d | %s%s | %s | %s | %s |" % (
                r["name"], r["count"], r["lodsZone"], ",".join(map(str, r["lodsExported"])), r["surfaces"], r["vertices"],
                r["triangles"], sc, " (%d mirrored)" % r["mirrored"] if r["mirrored"] else "", ms or "-", r["status"],
                "; ".join(r["issues"]) or "-"))
        L += ["", "World materials:", "",
              "| Material | Triangles | Decal | Technique set class | Colour map (format) | Alpha test / blend | Status | Issues |",
              "|---|---|---|---|---|---|---|---|"]
        for r in sorted(world.values(), key=lambda r: -r["triangles"]):
            m = mats.get(r["name"], {})
            L.append("| %s | %d | %s | %s | %s (%s) | %s / %s | %s | %s |" % (
                r["name"], r["triangles"], "yes" if r["decal"] else "-", m.get("class"), m.get("texture") or "-",
                m.get("format") or "-", m.get("alphaTest") or "-", m.get("blend") or "-", r["status"], "; ".join(r["issues"]) or "-"))
        L += ["", "Script models:", "", "| Model | Vertices | Triangles | Surfaces | Status | Issues |", "|---|---|---|---|---|---|"]
        for r in script:
            L.append("| %s | %s | %s | %s | %s | %s |" % (r["name"], r.get("vertices", "-"), r.get("triangles", "-"),
                                                       r.get("surfaces", "-"), r["status"], "; ".join(r["issues"]) or "-"))
        L += ["", "</details>", ""]
    Path(path).write_text("\n".join(L) + "\n", encoding="utf-8", newline="\n")


def main(argv=None):
    global MAPS3D
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--game", required=True, help="CoD4 install folder (with zone/ and main/)")
    ap.add_argument("--map", action="append", help="map name (repeatable); default: the maps of the sample demos")
    ap.add_argument("--all", action="store_true", help="every exported map (the folders of --data with a world.json)")
    ap.add_argument("--data", default=str(MAPS3D), help="the exported data to audit; audit.json is written there (default: <project>/maps3d)")
    ap.add_argument("--md", help="write the Markdown report here (e.g. docs/asset-audit-generated.md)")
    ap.add_argument("--json", help="also write all results as one JSON file")
    a = ap.parse_args(argv)
    MAPS3D = Path(a.data)
    maps = find_maps(a.game)
    iwd = GameIwd(a.game)
    formats = Formats(iwd)
    results = []
    names = a.map or (sorted(p.parent.name for p in MAPS3D.glob("mp_*/world.json")) if a.all else DEMO_MAPS)
    for name in names:
        if name not in maps:
            print("%s: no fast file" % name)
            continue
        ff, extra_iwd = maps[name]
        if extra_iwd:
            formats.iwd = GameIwd(a.game, extra=[extra_iwd])
        r = audit_map(name, ff, formats)
        formats.iwd = iwd
        results.append(r)
        s = r[0]
        print("%s: %d prop models, %d models of %d dynamic entities, %d world materials, %d script models; colour map refs %d (unresolved %d); %.1f s" % (
            name, s["propModels"], s["dynModels"], s["dynEnts"], s["worldMaterials"], s["scriptModels"], s["colourMapRefs"], s["colourMapRefsUnresolved"], s["seconds"]))
        print("   statuses: props %s, dynamic entities %s, world %s, script %s" % (
            dict(Counter(x["status"] for x in r[1])), dict(Counter(x["status"] for x in s["dynRows"])),
            dict(Counter(x["status"] for x in r[2].values())), dict(Counter(x["status"] for x in r[3]))))
    if a.md:
        md_report(results, a.md)
    if a.json:
        Path(a.json).write_text(json.dumps([r[0] for r in results], indent=1), encoding="utf-8", newline="\n")


if __name__ == "__main__":
    main()
