#!/usr/bin/env python3
"""Export CoD4 multiplayer maps for the cod4-demo 3D view.

Reads the map fast files (zone/<language>/mp_*.ff, usermaps/<map>/<map>.ff) of a CoD4 install
and writes web-friendly files the browser loads as they are:

    maps3d/index.json                 every exported map (the viewer's list of maps) with its counts and bounds,
                                      format version - nothing that changes when the same data is exported again
    maps3d/_textures/<image>.webp     colour, normal and specular maps (shared by all maps), max --tex-size /
                                      --normal-tex-size / --map-tex-size px (TextureCache)
    maps3d/_textures/textures.json    size, alpha and average colour per texture
    maps3d/<map>/world.bin            render geometry (GfxWorld), see FORMAT below
    maps3d/<map>/world.json           layout of world.bin, draw groups (material, texture,
                                      lightmap, alpha test / blend / culling), bounds, sun
    maps3d/<map>/lightmap<N>.webp     baked lighting per lightmap bank
    maps3d/<map>/props.bin/.json      static models (props) as placements + model bounds
                                      (drawn as proxy boxes; no model geometry)
    maps3d/<map>/dynents.bin/.json    dynamic entities (the client's physics clutter) as placements + their models
                                      (dynents_export.py; only these: --dyn-ents)
    maps3d/<map>/entities.json        spawns and objectives (bomb sites ...)
A map's .bin files are written gzipped, as <name>.bin.gz (datafile.py: the JSON files keep the plain names).

FORMAT of world.bin (little endian, all sections 4-byte aligned):
    position  float32 x3   CoD world units, +Z up (unchanged)
    normal    int8    x4   unit normal * 127 (4th byte padding)
    color     uint8   x4   vertex colour RGBA
    uv        float32 x2   colour map coordinates (D3D convention: v = 0 at the image top)
    uv2       uint16  x2   lightmap coordinates * 65535 (same convention)
    probe     uint8        reflection probe of the vertex's surface (probes.webp row)
    light     uint8        primary light of the vertex's surface (the sun: world.json sun.index)
    index     uint32       triangles, counter-clockwise front faces (WebGL), grouped

Usage:
    py tools/export/export_maps.py --game "C:/Games/CoD4"                 all maps
    py tools/export/export_maps.py --game "C:/Games/CoD4" --map mp_strike one map
    options: --out maps3d  --tex-size 1024  --normal-tex-size 512  --map-tex-size 256  --force (re-encode cached textures)
             --textures-only (only write the textures again that the limits allow larger)
             --promod DIR (the source of Promod, for the demos of Promod servers; default: the folder cod4-promod_x
             beside the project's, "none": without it)

Requires Python 3.10+ and Pillow with WebP support (pip install pillow).
The fast file parser, tools/export/cod4ff, is a generated copy of cod4-ff's (vendor_cod4ff.py makes and checks it);
its sequential pass reads every asset of a fast file. The exporters open a fast file through parser_hooks.py (once
per run: the result is shared) and take the map's GfxWorld and clip map, the models, effects and weapons and what a
reference stands for from the pass's records - nothing is searched for by pattern here. See docs/findings.md.
"""

import argparse
import array
import copy
import io
import json
import math
import re
import struct
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from cod4ff import gfxworld as gfx                                       # noqa: E402
from cod4ff.geometry import classify_entities, parse_entities            # noqa: E402
from cod4ff.imageexport import decode_surface, iwi_surfaces              # noqa: E402
from parser_hooks import asset_name, clip_map, com_world, open_file, string_at   # noqa: E402
from parser_hooks import world as gfx_world                              # noqa: E402
from cod4ff.zone import is_block_reference, is_inline_pointer, parse_zone   # noqa: E402
from minimap_export import export_minimap, write_registry   # noqa: E402
from props_export import export_prop_collision, export_props, load_extra_zone, material_entry, set_engine_zones, engine_materials   # noqa: E402
from image_refs import name_image_refs                                   # noqa: E402
from game_iwd import GameIwd, folder_iwd                                 # noqa: E402
from characters_export import export_characters                         # noqa: E402
from anims_export import export_anims                                    # noqa: E402
import light_grid                                                        # noqa: E402
import sight                                                             # noqa: E402
from datafile import read_packed, write_packed                          # noqa: E402
from weapons_export import export_weapons                                # noqa: E402
from viewmodels_export import PROMOD_HELP, promod_root, promod_weapons   # noqa: E402
from xmodel import zone_handles, zone_models                             # noqa: E402
from fx_export import export_common_fx, export_fx, fx_model_names, zone_fx                                 # noqa: E402
from sound_export import SOUND_FORMATS, CommonSounds, export_map_sounds  # noqa: E402
from dynents_export import export_dynents, write_dynents   # noqa: E402

_COMMON_FX = None                   # common_mp.ff's effect definitions and materials (main)
_COMMON_SOUND = [None]               # sound_export.CommonSounds: localized_common_mp.ff's aliases (main)
_FX_MODELS = [None]                 # exports the effects' debris models of common_mp.ff (main)


def _map_fx_models(out_dir):
    """the debris models the maps' fx.json draw"""
    names = set()
    for f in Path(out_dir).glob("mp_*/fx.json"):
        try:
            names |= fx_model_names(json.loads(f.read_text(encoding="utf-8"))["defs"])
        except (OSError, ValueError, KeyError):
            pass
    return names


_PRECACHED = set()                   # the models the scripts of common_mp.ff precache (gametypes: the bomb case, flags)
_PRECACHE_RE = re.compile(r'precachemodel\s*\(\s*"([^"]+)"', re.I)


def precached_models(res):
    """the models the scripts of an opened fast file precache (precacheModel("..."))"""
    out = set()
    for f in res["files"]:
        if f["path"].endswith(".gsc"):
            out.update(m.group(1).lower() for m in _PRECACHE_RE.finditer(f["data"].decode("latin-1")))
    return out


_SCRIPT_SKIP = re.compile(r"^(body_|head_|viewmodel_|viewhands_|weapon_|worldmodel_|fx_|projectile_|tag_|defaultactor|defaultvehicle)")
_SCRIPT_NAME = re.compile(r"^[a-z0-9_\-]+$")


def export_script_models(map_dir, ff_path, res, ents, textures, iwd, helpers, out_dir, common=None, force=False):
    """The map's script models (script_model entities: destructible cars, bomb sites, the gametypes'
    objects) into entities.json "scriptModels" {model, origin, angles, targetname, destructible, mins,
    maxs}, and every XModel of the map zone that is no prop, character, weapon or effect model (the
    destroyed variants and parts the scripts swap in) plus the script models' own models from
    common_mp.ff as rigid models (kind "script") into maps3d/_characters -> summary"""
    mz = load_extra_zone(ff_path)
    props_file = Path(map_dir) / "props.json"
    props = {m["name"] for m in json.loads(props_file.read_text(encoding="utf-8"))["models"]} if props_file.exists() else set()
    model_of = lambda n: mz["byName"].get(n) or (common["byName"].get(n) if common else None)
    script = []
    for e in ents:
        if e.get("classname") != "script_model" or not e.get("model"):
            continue
        name = e["model"].lower()
        m = model_of(name)
        entry = {"model": name, "origin": [float(v) for v in e.get("origin", "0 0 0").split()],
                 "angles": [float(v) for v in e.get("angles", "0 0 0").split()]}
        for k, key in (("targetname", "targetname"), ("destructible", "destructible_type"), ("script_gameobjectname", "script_gameobjectname")):
            if e.get(key):
                entry[k] = e[key]
        if m is not None:
            entry["mins"] = [round(v, 2) for v in m["mins"]]
            entry["maxs"] = [round(v, 2) for v in m["maxs"]]
        script.append(entry)
    ej = Path(map_dir) / "entities.json"
    entities = json.loads(ej.read_text(encoding="utf-8")) if ej.exists() else {}
    entities["scriptModels"] = script
    ej.write_text(json.dumps(entities, indent=1), encoding="utf-8", newline="\n")
    # the models: the zone's other models, and the script models' own (zone or common_mp.ff)
    names = {n for n in mz["byName"] if n not in props and _SCRIPT_NAME.match(n) and not _SCRIPT_SKIP.match(n)}
    names |= {e["model"] for e in script}
    # what the scripts spawn: precached by the map's own scripts and the gametypes of common_mp.ff
    names |= {n for n in precached_models(res) | _PRECACHED if _SCRIPT_NAME.match(n) and not _SCRIPT_SKIP.match(n) and model_of(n) is not None}
    # the bounds of every model a script entity can show (the destroyed variants too: tools/validate)
    bounds = {}
    for n in sorted(names):
        m = model_of(n)
        if m is not None:
            bounds[n] = [[round(v, 2) for v in m["mins"]], [round(v, 2) for v in m["maxs"]]]
    entities["modelBounds"] = bounds
    # the collision of the models a script entity can show - the spawns' own, their destructibles' other
    # states (vehicle_..._destroyed), the precached ones (XModelCollSurf: what the game's traces hit, as
    # for the props) - into script_coll.bin (model space; float32 x 9 per triangle, then a uint8 surface
    # type per triangle) and entities.json "collision" {file, models: {name: [first triangle, count]}}:
    # the 3D view's bullet and debris traces
    from props_export import collision_triangles
    shown = {e["model"] for e in script} | {n for n in precached_models(res) | _PRECACHED}
    prefixes = tuple({e["destructible"].lower() for e in script if e.get("destructible")})
    shown |= {n for n in bounds if prefixes and n.startswith(prefixes)}
    tris, ranges = [], {}
    for n in sorted(shown & set(bounds)):
        m = mz["byName"].get(n)
        mzone = mz["zone"]
        if m is None and common:
            m, mzone = common["byName"].get(n), common["zone"]
        t = collision_triangles(mzone, m) if m is not None else []
        if t:
            ranges[n] = [len(tris), len(t)]
            tris.extend(t)
    blob = array.array("f", [v for t in tris for v in t[:9]]).tobytes() + bytes(t[9] for t in tris)
    write_packed(Path(map_dir) / "script_coll.bin", blob)
    entities["collision"] = {"file": "script_coll.bin", "triangles": len(tris), "models": ranges}
    ej.write_text(json.dumps(entities, indent=1), encoding="utf-8", newline="\n")
    coll = ranges
    mats = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
            mats[m["name"]] = m
    stats = {"entities": len(script), "exported": [], "skipped": 0, "failed": {}}
    for zone_models, label in ((mz, "zone"), (common, "common")):
        if not zone_models:
            continue
        present = [zone_models["byName"][n] for n in sorted(names) if n in zone_models["byName"] and (label == "zone" or n not in mz["byName"])]
        if not present:
            continue
        wanted = {m["name"] for m in present}
        # (a model of common_mp.ff names the materials of common_mp.ff - the map's own table does not hold them, and their
        # image references are offsets in common_mp's block: the bomb's plexi and bomb materials)
        zmats = mats if label == "zone" else (engine_materials() or mats)
        st = export_characters(zone_models["zone"], parse_zone(zone_models["zone"])["scriptStrings"], present, zone_models["handleNames"],
                               lambda n, rec, zm=zmats: material_entry(n, rec, zm, textures, iwd, helpers), out_dir, force,
                               select=lambda n, w=wanted: "script" if n in w else None)
        stats["exported"] += st["exported"]
        stats["skipped"] += st["skipped"]
        stats["failed"].update(st["failed"])
    stats["models"] = len(names)
    stats["collision"] = {"models": len(coll), "triangles": sum(c[1] for c in coll.values())}
    return stats


def export_zone_fx_models(map_dir, ff_path, res, textures, iwd, helpers, out_dir, common_names=(), force=False):
    """the debris models of a map's own effects (fx.json model elements) that only this map zone holds
    (fruit stands, large window shards, ...): rigid like the effects' models of common_mp.ff, into
    maps3d/_characters (kind "fx") -> summary or None"""
    try:
        names = fx_model_names(json.loads((Path(map_dir) / "fx.json").read_text(encoding="utf-8"))["defs"])
    except (OSError, ValueError, KeyError):
        return None
    names -= set(common_names)
    if not names:
        return None
    mz = load_extra_zone(ff_path)
    present = [mz["byName"][n] for n in sorted(names) if n in mz["byName"]]
    if not present:
        return {"names": sorted(names), "exported": [], "skipped": 0, "failed": {}, "missing": sorted(names)}
    mats = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
            mats[m["name"]] = m
    wanted = {m["name"] for m in present}
    st = export_characters(mz["zone"], parse_zone(mz["zone"])["scriptStrings"], present, mz["handleNames"],
                           lambda n, rec: material_entry(n, rec, mats, textures, iwd, helpers), out_dir, force,
                           select=lambda n: "fx" if n in wanted else None)
    st["missing"] = sorted(names - wanted)
    return st

FORMAT = "cod4-demo-world/1"
NO_LIGHTMAP = 31                     # GfxSurface.lightmapIndex of a surface without baked light
TECH_ORDER = (7, 8, 4, 5)            # lit, lit sun, unlit, emissive: the pass that says how a surface is drawn
# GfxStateBits loadBits[0] (KisakCOD gfx_d3d/r_state.h)
ATEST_DISABLE, ATEST_MASK = 0x800, 0x3000
ATEST = {0x1000: "gt0", 0x2000: "lt128", 0x3000: "ge128"}
CULL_MASK, CULL_NONE = 0xC000, 0x4000
BLEND = {1: "zero", 2: "one", 3: "srccolor", 4: "invsrccolor", 5: "srcalpha", 6: "invsrcalpha",
         7: "destalpha", 8: "invdestalpha", 9: "destcolor", 10: "invdestcolor"}
WATER_IMAGES = {"case64blue"}         # water is drawn by its own shader; its colour slot is a placeholder


# --------------------------------------------------------------------------
# Finding the maps
# --------------------------------------------------------------------------

def hurt_triggers(ents, cm, zone):
    """the map's trigger_hurt brushes (falls, map edges; SP_trigger_hurt: "dmg" per touch, 5 when not set): the bounds of their
    brush models (clipMap_t cmodels: mins, maxs first; the entity's "*N" names the model) -> [{mins, maxs, dmg}]"""
    out = []
    for e in ents:
        mdl = e.get("model") or ""
        if e.get("classname") != "trigger_hurt" or not mdl.startswith("*") or not mdl[1:].isdigit() or cm.get("cmodels") is None:
            continue
        b = struct.unpack_from("<6f", zone, cm["cmodels"] + int(mdl[1:]) * 72)
        # (the model's bounds are around the entity's origin)
        o = [float(v) for v in (e.get("origin") or "0 0 0").split()]
        out.append({"mins": [round(b[i] + o[i], 1) for i in range(3)], "maxs": [round(b[3 + i] + o[i], 1) for i in range(3)], "dmg": int(float(e.get("dmg") or 5))})
    return out


# --------------------------------------------------------------------------
# Brush models with render surfaces
# --------------------------------------------------------------------------
# A script_brushmodel ("model" "*N") can have render surfaces: GfxWorld.models[N] (GfxBrushModel, 56 bytes: writable bounds,
# bounds, u16 surfaceCount @48, u16 startSurfIndex @50, u16 surfaceCountNoDecal @52) names a run of GfxSurfaces behind the
# static ones. Their vertices are in the model's own space, around (0, 0, 0): the game draws them at the entity's origin and
# angles (R_AddBModelSurfacesCamera with the entity's placement). Written into the world as they are they stood at the world
# origin - mp_countdown's missile06 (1,104 triangles) in the middle of the map instead of in its silo. So they get draw groups
# of their own ("brushModel": N, behind the world's groups in the same buffers) and world.json "brushModels" says where each
# belongs; the viewer places them (js/view3d/mapLoader.js). 103 models on 9 of the 26 maps, 4,547 triangles; the other maps'
# brush models (the gametypes' bomb zones ...) have no surfaces and their world.bin does not change.

def brush_model_surfaces(zone, gw):
    """{GfxSurface index: brush model index N} of the brush models with render surfaces (model 0 is the world)"""
    out = {}
    if gw.get("models") is None:
        return out
    static = gw["staticSurfaceCount"]
    for k in range(1, gw["modelCount"]):
        count, start = struct.unpack_from("<2H", zone, gw["models"] + gfx.BRUSH_MODEL_SIZE * k + 48)
        if count and start >= static and start + count <= gw["surfaceCount"]:
            for i in range(start, start + count):
                out[i] = k
    return out


def brush_model_list(ents, group_list, bounds):
    """world.json "brushModels": per brush model with draw groups its entity (the entity string's "*N": classname, origin,
    angles, targetname and its other keys - script_exploder / script_prefab_exploder decide whether maps/mp/_load.gsc
    setupExploders hides it at the start), its groups (indices into "groups"), triangles and the bounds of its vertices in
    its own space. bounds: {N: [mins, maxs]}. A model no entity names has no origin (the game never draws it)."""
    by_model = {}
    for e in ents:
        m = e.get("model") or ""
        if m.startswith("*") and m[1:].isdigit():
            by_model.setdefault(int(m[1:]), e)
    floats = lambda s: [float(v) for v in s.split()]
    out = []
    for k in sorted({g["brushModel"] for g in group_list if g.get("brushModel") is not None}):
        idx = [i for i, g in enumerate(group_list) if g.get("brushModel") == k]
        rec = {"index": k}
        e = by_model.get(k)
        if e is not None:
            rec["classname"] = e.get("classname")
            rec["origin"] = floats(e.get("origin") or "0 0 0")
            rec["angles"] = floats(e.get("angles") or "0 0 0")
            if e.get("targetname"):
                rec["targetname"] = e["targetname"]
            rec["keys"] = {key: v for key, v in e.items() if key not in ("classname", "origin", "angles", "targetname", "model")}
        rec["groups"] = idx
        rec["triangles"] = sum(group_list[i]["count"] for i in idx) // 3
        if k in bounds:
            rec["mins"], rec["maxs"] = ([round(v, 1) for v in b] for b in bounds[k])
        out.append(rec)
    return out


def split_brush_models(map_dir, zone, gw, ents):
    """The brush models' draw groups for a map that is already exported (--brush-models): world.bin's index section and
    world.json's groups are rewritten as a full export writes them - each brush model's triangles taken out of the world's
    groups into groups of their own behind them (by material, then by model) - and "brushModels" added. Nothing else changes: the
    vertices, the other sections and every field of the groups (the textures a later step filled) stay; a group that
    held only brush model triangles goes. -> summary, None when the map has no brush model with surfaces"""
    bm_of = brush_model_surfaces(zone, gw)
    wj, wb = Path(map_dir) / "world.json", Path(map_dir) / "world.bin"
    world = json.loads(wj.read_text(encoding="utf-8"))
    if not bm_of:
        return None
    S, I = gw["surfaces"], gw["indices"]
    owner = {}                                  # vertex -> brush model (a surface's vertices are its own)
    for i, k in bm_of.items():
        s = S + i * gfx.SURFACE_SIZE
        first_vertex, _, tri_count, base_index = struct.unpack_from("<iHHi", zone, s + 4)
        for x in struct.unpack_from("<%dH" % (3 * tri_count), zone, I + 2 * base_index):
            owner[first_vertex + x] = k
    blob = bytearray(read_packed(wb))
    L = world["layout"]["index"]
    old = array.array("I")
    old.frombytes(bytes(blob[L["offset"]:L["offset"] + L["length"]]))
    V = world["layout"]["position"]["offset"]
    indices, group_list, parts, bounds = array.array("I"), [], {}, {}
    for g in world["groups"]:
        tris = old[g["start"]:g["start"] + g["count"]]
        keep = array.array("I")
        for t in range(0, len(tris), 3):
            k = owner.get(tris[t])
            if k is None:
                keep.extend(tris[t:t + 3])
                continue
            key = (g["decal"], g["material"], g["lightmap"], k)
            if key not in parts:
                parts[key] = (dict(g), array.array("I"))
            parts[key][1].extend(tris[t:t + 3])
        if len(keep):
            group_list.append(dict({key: v for key, v in g.items() if key != "brushModel"}, start=len(indices), count=len(keep)))
            indices.extend(keep)
    for key in sorted(parts):
        g, tris = parts[key]
        g.pop("brushModel", None)
        group_list.append(dict(g, start=len(indices), count=len(tris), brushModel=key[3]))
        indices.extend(tris)
        b = bounds.setdefault(key[3], [[math.inf] * 3, [-math.inf] * 3])
        for v in set(tris):
            p = struct.unpack_from("<3f", blob, V + 12 * v)
            b[0] = [min(a, c) for a, c in zip(b[0], p)]
            b[1] = [max(a, c) for a, c in zip(b[1], p)]
    raw = indices.tobytes()
    if len(raw) != L["length"]:
        raise ValueError("index section: %d bytes, was %d" % (len(raw), L["length"]))
    blob[L["offset"]:L["offset"] + L["length"]] = raw
    world["groups"] = group_list
    world.pop("brushModels", None)
    models = brush_model_list(ents, group_list, bounds)
    # (behind "texturesMissing", where a full export puts it)
    world = {key: v for key, v in world.items() if key != "note"} | {"brushModels": models} | ({"note": world["note"]} if "note" in world else {})
    write_packed(wb, bytes(blob))
    wj.write_text(json.dumps(world, indent=1), encoding="utf-8", newline="\n")
    return {"models": len(models), "groups": sum(len(m["groups"]) for m in models), "triangles": sum(m["triangles"] for m in models),
            "withoutEntity": [m["index"] for m in models if "origin" not in m]}


def find_maps(game):
    """{map name: (fast file path, extra iwd folder or None)}; usermaps override zone files."""
    game = Path(game)
    maps = {}
    for ff in sorted((game / "zone").glob("*/mp_*.ff")):
        if not ff.stem.endswith("_load"):
            maps.setdefault(ff.stem.lower(), (ff, None))
    for ff in sorted((game / "usermaps").glob("mp_*/mp_*.ff")):
        if not ff.stem.endswith("_load") and ff.stem.lower() == ff.parent.name.lower():
            maps[ff.stem.lower()] = (ff, ff.parent)
    return maps


# --------------------------------------------------------------------------
# What the map's handles stand for (the pass's records: parser_hooks.asset_name)
# --------------------------------------------------------------------------
# A map names its static models, its surfaces' materials and its dynamic entities' models by handle: the asset is
# stored right there the first time (the name is the walker's: gw / cm "inlineModels", "inlineMaterials"), and every
# later handle is a reference to the asset list's entry or to the field that loaded it (database/db_load.cpp
# Load_XModelPtr / Load_MaterialHandle -> DB_ConvertOffsetToAlias). The parser's pass placed every such target.

def static_model_names(res, gw):
    """the XModel name per static model instance of the GfxWorld (GfxStaticModelDrawInst.model; None: unknown); a
    model of another zone (a ',name' placeholder) by its name"""
    zone, D, count = res["zone"], gw["smodelDrawInsts"], gw["smodelCount"]
    names = []
    for i in range(count if D is not None else 0):
        f = D + i * gfx.SMODEL_DRAW_INST_SIZE + 0x38
        if f in gw["inlineModels"]:
            names.append(gw["inlineModels"][f])
        else:
            n = asset_name(res, struct.unpack_from("<I", zone, f)[0])
            names.append(n.lstrip(",") if n else None)
    return names


def surface_material_names(res, refs):
    """{GfxSurface.material pointer: material name} of the surfaces' references to the materials the map loaded
    before them (its materialMemory array)"""
    out = {}
    for v in set(refs):
        n = asset_name(res, v) if is_block_reference(v) else None
        if n:
            out[v] = n
    return out


# --------------------------------------------------------------------------
# Materials
# --------------------------------------------------------------------------

_ZONE_MATERIALS = {}                # fast file -> (its materials with the image references named, the statistics)


def _zone_key(path):
    return str(Path(path).resolve()).lower()


def open_zone(path):
    """A fast file opened for the exporters: parser_hooks.open_file's shared result with the images the materials
    name by reference (image_refs.py: without them the second material of a model that shares an image - a tree's
    canopy, a palm's bark - had no colour map). The fast file is opened and its image references are named once
    per run; every caller gets its own copy of the materials' records (res["info"]["extraction"]["materials"]),
    everything else is the shared result ("shared": that result)."""
    res = open_file(path)
    key = _zone_key(path)
    if key not in _ZONE_MATERIALS:
        mats = copy.deepcopy(res["info"]["extraction"]["materials"])
        _ZONE_MATERIALS[key] = (mats, name_image_refs(res, mats))
    return _with_materials(res, *_ZONE_MATERIALS[key])


def _with_materials(res, mats, stats):
    out = dict(res)
    out["shared"] = res
    out["info"] = dict(res["info"], extraction=dict(res["info"]["extraction"], materials=copy.deepcopy(mats)))
    out["imageRefs"] = dict(stats)
    return out


def zone_material_infos(path):
    """the materials' records of a fast file as open_zone gives them (a copy), without opening the fast file again
    where a step of this run has opened it before"""
    key = _zone_key(path)
    if key in _ZONE_MATERIALS:
        return copy.deepcopy(_ZONE_MATERIALS[key][0])
    return open_zone(path)["info"]["extraction"]["materials"]


LIT_TECHNIQUES = range(7, 21)          # TECHNIQUE_LIT .. TECHNIQUE_LIT_INSTANCED_OMNI_SHADOW


def technique_class(info):
    """How the game draws a material, from the techniques of its technique set (stateBitsEntry 255: the
    set lacks the technique; KisakCOD r_material.h MaterialTechniqueType): "lit", "emissive" (glows,
    effects), "shadowcaster" (only the shadow map passes - TECHNIQUE_BUILD_SHADOWMAP_DEPTH / COLOR: the game
    never draws it in the colour pass, e.g. mc/mtl_tree_shadow_caster), "unlit" or "none"
    """
    e = (info or {}).get("stateBitsEntry") or []
    has = lambda t: t < len(e) and e[t] != 0xFF
    if any(has(t) for t in LIT_TECHNIQUES):
        return "lit"
    if has(5):
        return "emissive"
    if has(2) or has(3):
        return "shadowcaster"
    if has(4):
        return "unlit"
    return "none"


def material_style(info):
    """How a material is drawn, from the state bits of its lit pass."""
    style = {"alphaTest": None, "blend": None, "doubleSided": False, "depthWrite": True}
    if not info or not info.get("stateBits") or not info.get("stateBitsEntry"):
        return style
    tclass = technique_class(info)
    if tclass == "shadowcaster":
        style["shadowOnly"] = True          # not drawn in the colour pass; the viewer lets it cast shadows
    elif tclass in ("unlit", "none"):
        # neither a lit nor the emissive technique (nor a shadow map one): the game's standard scene never
        # draws it - TECHNIQUE_UNLIT is used only with r_fullbright (r_draw_method.cpp R_InitDrawMethod);
        # e.g. wc/caulk_shadow on mp_cluster. Not drawn, casts nothing
        style["noDraw"] = True
    entry, bits = info["stateBitsEntry"], info["stateBits"]
    slot = next((entry[t] for t in TECH_ORDER if t < len(entry) and entry[t] != 0xFF and entry[t] < len(bits)), None)
    if slot is None:
        return style
    b0, b1 = bits[slot]
    if not b0 & ATEST_DISABLE and b0 & ATEST_MASK:
        style["alphaTest"] = ATEST.get(b0 & ATEST_MASK)
    src, dst, op = b0 & 0xF, (b0 >> 4) & 0xF, (b0 >> 8) & 0x7
    if op and not (src == 2 and dst == 1):
        style["blend"] = BLEND.get(src, str(src)) + "/" + BLEND.get(dst, str(dst))
    style["doubleSided"] = (b0 & CULL_MASK) == CULL_NONE
    style["depthWrite"] = bool(b1 & 1)
    return style


def color_map_name(info):
    """the colour map: semantic colorMap, sampler colorMap ("c..p") before others (the detail map
    "d..p" has the colorMap semantic too)"""
    texs = [t for t in (info or {}).get("textures") or [] if t.get("semantic") == "colorMap" and t.get("image")]
    texs.sort(key=lambda t: 0 if str(t.get("sampler", "c")).startswith("c") else 1)
    return texs[0]["image"] if texs else None


def map_name(info, semantic):
    for t in (info or {}).get("textures") or []:
        if t.get("semantic") == semantic and t.get("image"):
            return t["image"]
    return None


def material_shading(info, textures, iwd):
    """normal / specular map and the reflection constants of a material (the game's lit techniques):
    {"normalMap", "specularMap", "envMapParms" [min, max, exponent, sun intensity], "colorTint"}"""
    out = {}
    for key, sem, kind in (("normalMap", "normalMap", "normal"), ("specularMap", "specularMap", "specular")):
        img = map_name(info, sem)
        tex = textures.get(img, iwd, kind) if img else None
        if tex:
            out[key] = tex["file"]
    for c in (info or {}).get("constants") or []:
        if c["name"] in ("envMapParms", "colorTint", "detailScale"):
            out[c["name"]] = [round(v, 4) for v in c["value"]]
    # the detail map (sampler "d..p", the d0 shaders: colour + detail - 0.5 at uv x detailScale)
    det = next((t["image"] for t in (info or {}).get("textures") or []
                if str(t.get("sampler", "")).startswith("d") and t.get("image")), None)
    tex = textures.get(det, iwd) if det and "detailScale" in out else None
    if tex:
        out["detailMap"] = tex["file"]
    else:
        out.pop("detailScale", None)
    return out


def is_water(info):
    """a material the game draws with its water shader: it has a water map (MaterialTextureDef semantic waterMap)"""
    return any(t.get("semantic") == "waterMap" for t in (info or {}).get("textures") or [])


def has_color_map_slot(info):
    return any(t.get("semantic") == "colorMap" for t in (info or {}).get("textures") or [])


def safe_name(name):
    return re.sub(r"[^A-Za-z0-9_.\-]", "_", name.lstrip(",*~")) or "_"


# The texture sizes (the longer edge in px; a texture is never larger than its image in the .iwd archives - the game's
# size at its highest texture setting, r_picmip 0). The game's images are at most 2048 px.
#   colour maps    1024  --tex-size         (62 of the 1,924 are larger in the game: vehicles, a few walls, the player bodies)
#   normal maps     512  --normal-tex-size  (first-person frames of three maps: at 256 px 59 - 70 % of the screen showed a
#                                           normal map at least half a mip level coarser than the game's, at 512 px 1 - 5 %)
#   specular maps   256  --map-tex-size     (loaded only with Specular Lighting on; as WebP they take eight times the bytes
#                                           of a normal map of the same size)
#   first person   2048  viewmodels_export.py --tex-size: the view models and hands fill a large part of the screen at arm's
#                                           length - every map of theirs at the game's size
TEX_SIZE, NORMAL_SIZE, MAP_SIZE, VIEW_SIZE = 1024, 512, 256, 2048
# The average colour of a texture ("color" of textures.json, copied into the materials of the maps and models) is taken
# from a copy of at most this edge - the limits of the first exports - whatever size the file has: a texture written
# again at another size keeps its colour, and the files that carry it stay as they are.
AVERAGE_EDGE = {"color": 1024, "normal": 256, "specular": 256}


class TextureCache:
    """The images of the .iwd archives -> shared WebP files (one per image name and kind).

    max_size, normal_size, map_size: the limits of this exporter's colour, normal and specular maps. The files are
    shared by all exporters, so the largest need wins: a file smaller than this cache's limit and than its image is
    written again at the limit (an export with lower limits made it: an older one, or another exporter's - the world
    weapons' before the view models'); a larger file stays. first_person: the cache of the first-person models
    (viewmodels_export.py): its limit is noted in the texture's record ("view") and holds for every exporter that
    writes the file again (--force)."""

    def __init__(self, out_dir, max_size=TEX_SIZE, force=False, map_size=MAP_SIZE, normal_size=None, first_person=False):
        self.dir = out_dir / "_textures"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.max_size, self.force = max_size, force
        self.map_size = map_size                # specular maps
        self.normal_size = NORMAL_SIZE if normal_size is None else normal_size
        self.first_person = first_person
        self.index_file = self.dir / "textures.json"
        try:
            self.index = json.loads(self.index_file.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            self.index = {}
        self.done = set()
        self.full = set()                       # the textures seen at their image's size in this run (not looked at again)
        self.resized = []                       # the textures written again at another size: (key, old size, new size)

    def limit(self, kind):
        return self.max_size if kind == "color" else min(self.max_size, self.normal_size if kind == "normal" else self.map_size)

    @staticmethod
    def _resized(img, limit):
        """the image with its longer edge at most limit"""
        if max(img.size) <= limit:
            return img
        from PIL import Image
        # colour and alpha resized apart: Pillow resamples RGBA premultiplied, which turns the colour
        # of transparent texels black (the multiply decals use it; the game filters unpremultiplied)
        k = limit / max(img.size)
        size = (max(1, round(img.size[0] * k)), max(1, round(img.size[1] * k)))
        rgb, a = img.convert("RGB").resize(size, Image.LANCZOS), img.getchannel("A").resize(size, Image.LANCZOS)
        return Image.merge("RGBA", (*rgb.split(), a))

    def get(self, image, iwd, kind="color"):
        """image name -> texture record {file, w, h, alpha, color} or None.
        kind: "color" (colour map), "normal" (normal map: the game's DXT5 layout x = alpha,
        y = green -> stored as R = x, G = y, B = 128; z is rebuilt in the shader) or "specular"
        (specular map: rgb = specular colour, alpha = glossiness; the packed "~..." images)."""
        name = (image or "").lstrip(",")         # ",name": an image of another zone - still in the .iwd
        if not name or name.startswith("$") or (name.startswith("~") and kind != "specular"):
            return None                     # engine images; generated images are specular maps
        key = safe_name(name) + ("" if kind == "color" else "." + kind)
        rec = self.index.get(key)
        file = self.dir / (key + ".webp")
        # (entries an earlier version wrote with the image's kind "2d" instead of the map kind: normal
        # maps without the swizzle below, colour maps at the normal maps' size - written again)
        stale = rec and rec.get("kind", "color") != kind
        # (and textures with alpha written without "exact": the encoder had replaced the colour of their
        # transparent texels - black under the multiply decals, dark fringes on alpha-tested leaves)
        stale = stale or (rec and rec.get("alpha") and rec.get("exact") != 2)
        limit = self.limit(kind)
        if self.first_person:
            if rec and rec.get("view") != limit:
                rec["view"] = limit
        elif rec:
            limit = max(limit, rec.get("view") or 0)        # (a first-person model's texture: never below that size)
        data = None
        if rec and not stale and file.exists() and (not self.force or key in self.done):
            if max(rec["w"], rec["h"]) >= limit or key in self.done or key in self.full:
                return dict(rec, file="_textures/" + key + ".webp")
            # smaller than the limit: the size of its image - or reduced by a lower limit, then written again
            data = iwd.read("images/" + name + ".iwi")
            try:
                from cod4ff.dds import read_iwi_header
                head = read_iwi_header(data)
                reduced = max(head["width"], head["height"]) > max(rec["w"], rec["h"])
            except Exception:               # no image (any more), no IWI header: the file stays
                reduced = False
            if not reduced:
                self.full.add(key)
                return dict(rec, file="_textures/" + key + ".webp")
        if data is None:
            data = iwd.read("images/" + name + ".iwi")
        if data is None:
            return None
        try:
            fmt, w, h, depth, image_kind, surfaces = iwi_surfaces(data)
            if image_kind != "2d":
                return None
            img = decode_surface(fmt, w, h, surfaces[0])
        except Exception as err:            # wavelet IWIs, unknown formats
            print("    texture %s: %s" % (name, err))
            return None
        from PIL import Image
        img = img.convert("RGBA")
        if kind == "normal":
            _r, g, _b, a = img.split()
            img = Image.merge("RGBA", (a, g, Image.new("L", img.size, 128), Image.new("L", img.size, 255)))
        source = img
        img = self._resized(source, limit)
        alpha_lo = img.getchannel("A").getextrema()[0]
        average = img if limit <= AVERAGE_EDGE[kind] else self._resized(source, AVERAGE_EDGE[kind])
        small = average.convert("RGB").resize((1, 1), Image.BOX).getpixel((0, 0))
        has_alpha = alpha_lo < 250
        out = img if has_alpha else img.convert("RGB")
        # exact: keep the colour of the transparent texels (WebP would otherwise change it to compress
        # better: the multiply decals use it, and filtering blends it into the edges of alpha-tested cards)
        out.save(file, "WEBP", quality=80, method=4, **({"alpha_quality": 90, "exact": True} if has_alpha else {}))
        if rec and not stale and (rec["w"], rec["h"]) != img.size:
            self.resized.append((key, (rec["w"], rec["h"]), img.size))
        view = self.limit(kind) if self.first_person else (rec or {}).get("view")
        rec = {"w": img.size[0], "h": img.size[1], "alpha": has_alpha, "color": "#%02x%02x%02x" % small[:3],
               "source": name}
        if has_alpha:
            rec["exact"] = 2                    # (2: also resized without premultiplying)
        if kind != "color":
            rec["kind"] = kind
        if view:
            rec["view"] = view
        self.index[key] = rec
        self.done.add(key)
        return dict(rec, file="_textures/" + key + ".webp")

    def save(self):
        self.index_file.write_text(json.dumps(self.index, indent=1, sort_keys=True), encoding="utf-8", newline="\n")


def refresh_textures(out_dir, game, tex_size=TEX_SIZE, map_size=MAP_SIZE, normal_size=None):
    """Write every texture again that is smaller than the limits allow and than its image (--textures-only: after a
    change of the limits or of their defaults). The exporters do that for the textures they ask for; this does it for
    all of them at once and writes nothing else. The textures are the records of textures.json (image name, kind). The
    ones of the first-person models - the materials of the models of kind "viewmodel" in _characters/ - get the view
    models' limit: the one their records carry ("view": what viewmodels_export.py was last run with), else VIEW_SIZE.
    An image is read from main/*.iwd, one that only a custom map brings from that map's archive (no image of the
    exported textures differs between the archives that hold it).
    -> {"files", "firstPerson", "resized": [(key, old size, new size)], "kinds", "bytesBefore", "bytesAfter", "missing"}"""
    out_dir = Path(out_dir)
    std = TextureCache(out_dir, tex_size, False, map_size, normal_size)
    first = set()
    chars = out_dir / "_characters"
    try:
        models = json.loads((chars / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        models = {}
    for name, e in models.items():
        if e.get("kind") != "viewmodel":
            continue
        try:
            mats = json.loads((chars / (name + ".json")).read_text(encoding="utf-8")).get("materials") or []
        except (OSError, ValueError):
            continue
        for m in mats:
            for field in ("texture", "normalMap", "specularMap", "detailMap"):
                if m.get(field):
                    first.add(m[field].rsplit("/", 1)[-1].rsplit(".webp", 1)[0])
    first &= set(std.index)
    views = {std.index[k]["view"] for k in first if std.index[k].get("view")}
    view_size = max(views) if views else VIEW_SIZE
    fp = TextureCache(out_dir, view_size, False, view_size, view_size, first_person=True)
    fp.index = std.index                        # one index, written once
    main = GameIwd(game)
    extras = [extra for _name, (_ff, extra) in sorted(find_maps(game).items()) if extra]
    more = []                                   # the custom maps' archives, opened when an image is not in main
    size = lambda: sum(p.stat().st_size for p in std.dir.glob("*.webp"))
    before, missing = size(), []
    for key in sorted(std.index):
        rec = std.index[key]
        path = "images/" + rec["source"] + ".iwi"
        iwd = main
        if not main.find(path):
            while len(more) < len(extras) and not any(i.find(path) for i in more):
                more.append(folder_iwd(extras[len(more)]))
            iwd = next((i for i in more if i.find(path)), main)
        if (fp if key in first else std).get(rec["source"], iwd, rec.get("kind", "color")) is None:
            missing.append(key)
    std.save()
    resized = std.resized + fp.resized
    kinds = {k: sum(1 for key, _a, _b in resized if std.index[key].get("kind", "color") == k) for k in ("color", "normal", "specular")}
    return {"files": len(std.index), "firstPerson": len(first), "resized": resized, "kinds": kinds, "bytesBefore": before,
            "bytesAfter": size(), "missing": missing}


# --------------------------------------------------------------------------
# Lightmaps
# --------------------------------------------------------------------------

def _dds_pixels(dds, mode, raw):
    if not dds or len(dds) < 128 or dds[:4] != b"DDS ":
        return None
    from PIL import Image
    h, w = struct.unpack_from("<2I", dds, 12)
    bpp = struct.unpack_from("<I", dds, 88)[0] // 8
    if len(dds) < 128 + w * h * bpp:
        return None
    return Image.frombuffer(mode, (w, h), dds[128:128 + w * h * bpp], "raw", raw, 0, 1)


def export_game_lightmaps(embedded, map_dir, max_size=2048):
    """the game's lightmaps as the world shaders read them (lm_*.hlsl, docs/findings.md):
    lightmap<N>_secondary.webp - RGBA, layer A in the upper half, layer B in the lower half (rgb: the
    light without / with direction, alpha: the light direction in the texture's tangent space);
    lightmap<N>_primary.webp - the sun's visibility (L8, twice the resolution).
    -> list of {"secondary", "primary"} (None where a bank has no data)"""
    from PIL import Image
    out = []
    for k in range(64):
        dds = embedded.get("images/_lightmap%d_secondary.dds" % k)
        if dds is None:
            break
        sec = _dds_pixels(dds, "RGBA", "BGRA")
        prim = _dds_pixels(embedded.get("images/_lightmap%d_primary.dds" % k), "L", "L")
        if sec is None or sec.size[1] % 2:
            out.append(None)
            continue
        entry = {"secondary": "lightmap%d_secondary.webp" % k}
        # (exact: the alpha is the light direction - the light's colour must survive where it is 0)
        sec.convert("RGBA").save(map_dir / entry["secondary"], "WEBP", quality=90, alpha_quality=100, method=4, exact=True)
        if prim is not None:
            if max(prim.size) > max_size:
                f = max_size / max(prim.size)
                prim = prim.resize((int(prim.size[0] * f), int(prim.size[1] * f)), Image.BILINEAR)
            entry["primary"] = "lightmap%d_primary.webp" % k
            # lossless: the game tests the baked sun visibility for exactly 0 (lm_sm_sun_*: no shadow map there)
            prim.convert("RGB").save(map_dir / entry["primary"], "WEBP", lossless=True, quality=100, method=4)
        out.append(entry)
    return out


def export_lights(res, gw, iwd):
    """the map's primary lights (ComWorld.primaryLights, 68 bytes each: type, canUseShadowMap, exponent,
    color, dir, origin, radius, cosHalfFovOuter / Inner / Expanded, rotationLimit, translationLimit,
    defName) with the falloff ramp of their light def (light_point_<x> -> images/falloff_<x>.iwi,
    32 values 0..1). Index 0 is empty, the sun is a directional light (type 1). -> list or None
    res: the opened map zone - the ComWorld is the record of the parser's pass (cod4ff.worldassets), a definition's
    name the string stored with the light or, where an earlier light named it, the string its reference points to"""
    try:
        zone, cw = res["zone"], com_world(res)
        n = struct.unpack_from("<I", zone, gw["offset"] + 0xDC)[0]
        if not n or cw is None or cw["primaryLightCount"] != n or cw["primaryLightsAt"] is None:
            return None
        arr = cw["primaryLightsAt"]
        out, ramps = [], {}
        for k in range(n):
            o = arr + 68 * k
            typ, can_shadow, exponent = zone[o], zone[o + 1], zone[o + 2]
            f = struct.unpack_from("<16f", zone, o + 4)
            ptr = struct.unpack_from("<I", zone, o + 64)[0]
            dname = cw["lightDefs"][k]
            if dname is None and ptr and not is_inline_pointer(ptr):
                dname = string_at(res, ptr)
            if dname and not dname.isprintable():
                dname = None
            light = {"type": typ, "shadow": can_shadow, "exponent": exponent,
                     "color": [round(v, 4) for v in f[0:3]], "dir": [round(v, 5) for v in f[3:6]],
                     "origin": [round(v, 2) for v in f[6:9]], "radius": round(f[9], 2),
                     "cosOuter": round(f[10], 5), "cosInner": round(f[11], 5), "cosExpanded": round(f[12], 5),
                     "rotationLimit": round(f[13], 5), "def": dname}
            if dname and typ in (2, 3):
                m = re.match(r"^light_(?:point|spot|omni)_(.+)$", dname)
                cands = (["falloff_none"] if "no_falloff" in dname else []) + ["falloff_" + (m.group(1) if m else dname)]
                img = next((c for c in cands if iwd.find("images/" + c + ".iwi")), cands[0])
                if img not in ramps:
                    ramps[img] = None
                    data = iwd.read("images/" + img + ".iwi")
                    if data is not None:
                        try:
                            fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
                            im = decode_surface(fmt, w, h, surfaces[0]).convert("L")
                            ramps[img] = [round(im.getpixel((x, h // 2)) / 255, 4) for x in range(w)]
                        except Exception as err:            # unreadable image: no ramp
                            print("  falloff %s: %s" % (img, err))
                light["falloffImage"] = img
                light["falloff"] = ramps[img]
            out.append(light)
        return out
    except Exception as err:
        print("  primary lights not exported: %s" % err)
        return None


def sun_constants(zone, gw_pos):
    """the sun as the game's shaders get it (R_InterpretSunLightParseParamsIntoLights, R_SetSunConstants):
    sunDiffuse = sunColor x (sunLight - ambientScale) x (1 - diffuseFraction), sunSpecular = the same
    (r_specularColorScale 1), sunPosition = AngleVectors(angles) (towards the sun)"""
    sp = gw_pos + 0x48
    amb = struct.unpack_from("<f", zone, sp + 64)[0]
    dfrac, slight = struct.unpack_from("<2f", zone, sp + 80)
    color = struct.unpack_from("<3f", zone, sp + 88)
    ang = struct.unpack_from("<3f", zone, sp + 116)
    p, y = math.radians(ang[0]), math.radians(ang[1])
    k = (slight - amb) * (1 - dfrac)
    return {"diffuse": [round(c * k, 4) for c in color],
            "dir": [round(v, 5) for v in (math.cos(p) * math.cos(y), math.cos(p) * math.sin(y), -math.sin(p))],
            "diffuseFraction": round(dfrac, 4)}


def lightmap_webp(primary_dds, secondary_dds, max_size=2048):
    """One lightmap bank -> RGB WebP of the light a surface receives.

    Layout (KisakCOD R_LoadLightmaps): per 512 x 512 tile of the BSP the bank holds two RGBA
    layers in the secondary image (layer A in the upper half, layer B in the lower half) and an
    L8 image at twice the resolution in the primary. Sampled on real surfaces of mp_strike,
    A is the dark shadow / ambient colour, B the sunlit colour and the primary the sun
    visibility (high on open asphalt, low indoors), so the light is lerp(A, B, primary).
    The game's directional part (alpha) is not reproduced."""
    from PIL import Image
    sec = _dds_pixels(secondary_dds, "RGBA", "BGRA")
    if sec is None or sec.size[1] % 2:
        return None
    w, h = sec.size[0], sec.size[1] // 2
    a = sec.crop((0, 0, w, h)).convert("RGB")
    b = sec.crop((0, h, w, 2 * h)).convert("RGB")
    prim = _dds_pixels(primary_dds, "L", "L")
    if prim is None:
        img = Image.blend(a, b, 0.5)
    else:
        size = prim.size
        if max(size) > max_size:
            size = (size[0] * max_size // max(size), size[1] * max_size // max(size))
            prim = prim.resize(size, Image.BILINEAR)
        img = Image.composite(b.resize(size, Image.BILINEAR), a.resize(size, Image.BILINEAR), prim)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=82, method=4)
    return buf.getvalue()


# --------------------------------------------------------------------------
# One map
# --------------------------------------------------------------------------

def export_probes(zone, gw, embedded, map_dir):
    """reflection probes -> probes.webp + meta {file, size, count, origins} or None"""
    from PIL import Image
    n = gw.get("reflectionProbeCount") or 0
    P = gw.get("reflectionProbes")
    faces = []
    for k in range(n):
        dds = embedded.get("images/_reflection_probe%d.dds" % k)
        if not dds or dds[:4] != b"DDS ":
            break
        h, w = struct.unpack_from("<2I", dds, 12)
        levels = max(1, struct.unpack_from("<I", dds, 28)[0])
        face_bytes = sum(max(1, w >> m) * max(1, h >> m) * 4 for m in range(levels))
        row = []
        for f in range(6):
            # the zone holds the cube in DDS order (face by face, mips after each face; cod4ff dds.py);
            # pixels RGBM (R_ColorCorrectBGRAPixel): colour = rgb x alpha / 255 x 4 -> stored here as
            # colour / 2 (the viewer multiplies by 2)
            o = 128 + f * face_bytes
            rgba = Image.frombuffer("RGBA", (w, h), dds[o:o + w * h * 4], "raw", "BGRA", 0, 1)
            raw = rgba.tobytes()
            img = Image.frombytes("RGB", (w, h), bytes(min(255, int(raw[i + c] * raw[i + 3] * 2 / 255 + 0.5))
                                                      for i in range(0, len(raw), 4) for c in range(3)))
            row.append(img)
        faces.append(row)
    if not faces or P is None:
        return None
    size = faces[0][0].size[0]
    sheet = Image.new("RGB", (6 * size, len(faces) * size))
    for k, row in enumerate(faces):
        for f, img in enumerate(row):
            sheet.paste(img, (f * size, k * size))
    sheet.save(map_dir / "probes.webp", "WEBP", quality=90, method=4)
    origins = [[round(v, 1) for v in struct.unpack_from("<3f", zone, P + 16 * k)] for k in range(len(faces))]
    cells = export_cells(zone, gw, map_dir)
    return {"file": "probes.webp", "size": size, "count": len(faces), "origins": origins, "cells": cells,
            "encoding": "colour / 2 (gamma space, x 2 in the viewer)",
            "faces": "the game's face order (shots +X, -X, +Y, -Y, +Z, -Z of r_reflection_probe.cpp); a row per probe"}


def export_sky(gw, iwd, map_dir, max_size=1024):
    """the sky: the GfxWorld's skyImage, a cube map in the .iwd, drawn by the sky shader as
    texCUBE(skyMap, world direction) -> sky.webp (the six faces side by side in the D3D order +X, -X,
    +Y, -Y, +Z, -Z) + meta or None"""
    from PIL import Image
    name = (gw.get("skyImage") or "").lstrip(",")
    if not name:
        return None
    data = iwd.read("images/" + name + ".iwi")
    if data is None:
        print("  sky image %s not found" % name)
        return None
    try:
        fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
        if kind != "cube" or len(surfaces) < 6:
            return None
        faces = [decode_surface(fmt, w, h, surfaces[f]).convert("RGB") for f in range(6)]
    except Exception as err:
        print("  sky %s: %s" % (name, err))
        return None
    size = min(w, max_size)
    sheet = Image.new("RGB", (6 * size, size))
    for f, img in enumerate(faces):
        sheet.paste(img.resize((size, size), Image.LANCZOS) if img.size[0] != size else img, (f * size, 0))
    sheet.save(map_dir / "sky.webp", "WEBP", quality=88, method=4)
    return {"file": "sky.webp", "image": name, "size": size, "faces": "+X, -X, +Y, -Y, +Z, -Z (D3D cube order)"}


def export_cells(zone, gw, map_dir):
    """the DPVS cell tree with each cell's reflection probes (R_CalcReflectionProbeIndex: the probe of a
    moving model is the nearest probe of its cell) -> cells.bin + meta or None.
    cells.bin: nodes u16[nodeCount] (mnode_t: cellIndex, rightChildOffset - a value <= cellCount is
    cell + 1 (0 = outside), above it plane + cellCount + 1, the plane index renumbered into the
    planes section), planes f32[4] (normal, dist) per used plane, cell probe lists: u16 start per cell
    + 1, then u8 probe indices."""
    try:
        nc, cc = gw["nodeCount"], gw["cellCount"]
        if not nc or gw.get("nodes") is None or gw.get("planes") is None:
            return None
        nodes = list(struct.unpack_from("<%dH" % nc, zone, gw["nodes"]))
        # walk the tree to find the node entries (the others are child offsets)
        used, remap, todo, seen = [], {}, [0], set()
        while todo:
            i = todo.pop()
            if i in seen or i >= nc:
                continue
            seen.add(i)
            v = nodes[i]
            if v < cc + 1:
                continue
            pl = v - cc - 1
            if pl not in remap:
                remap[pl] = len(used)
                used.append(pl)
            nodes[i] = remap[pl] + cc + 1
            todo += [i + 2, i + nodes[i + 1]]
        planes = b"".join(bytes(zone[gw["planes"] + 20 * pl: gw["planes"] + 20 * pl + 16]) for pl in used)
        starts, lists = [], bytearray()
        for off, n in gw["cellProbes"]:
            starts.append(len(lists))
            if off is not None:
                lists += bytes(zone[off:off + n])
        starts.append(len(lists))
        node_bytes = struct.pack("<%dH" % nc, *nodes)
        node_bytes += b"\0" * (-len(node_bytes) % 4)        # planes: float32, 4-byte aligned
        start_bytes = struct.pack("<%dH" % len(starts), *starts)
        blob = node_bytes + planes + start_bytes + bytes(lists)
        write_packed(map_dir / "cells.bin", blob)
        o1 = len(node_bytes)
        return {"file": "cells.bin", "cellCount": cc, "nodeCount": nc, "planeCount": len(used),
                "sections": {"nodes": 0, "planes": o1, "starts": o1 + len(planes), "lists": o1 + len(planes) + len(start_bytes)}}
    except Exception as err:
        print("  probe cells not exported: %s" % err)
        return None


def export_sight(res, cm, map_dir):
    """the world's sight-blocking collision (light grid sight traces; res: the opened map zone, cm: its clip map)
    -> sight.bin; meta or None"""
    try:
        if cm is None:
            raise ValueError("the zone has no clip map")
        blob, meta = sight.export(res, cm)
        write_packed(map_dir / "sight.bin", blob)
        return meta
    except Exception as err:
        print("  sight collision not exported: %s" % err)
        return None


def export_map_dynents(map_dir, res, cm, materials, textures, iwd, extra=None):
    """dynents.json / dynents.bin of a map: the clip map's dynamic entities (dynents_export.py). res: the opened map
    zone (its models and their material names: xmodel.zone_models / zone_handles) -> stats"""
    helpers = {"color_map_name": color_map_name, "material_style": material_style,
               "material_shading": material_shading}
    handle_names, _ = zone_handles(res)
    blob, doc, stats = export_dynents(res, cm, zone_models(res), handle_names, materials, textures, iwd, helpers, extra)
    write_dynents(map_dir, blob, doc)
    return stats


def export_map(name, ff_path, iwd, textures, out_dir, extra=None, force_characters=False):
    t0 = time.time()
    res = open_zone(ff_path)                    # materials (names, textures, state bits), embedded images
    zone = res["zone"]
    materials = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in materials or not materials[m["name"]].get("stateBits")):
            materials[m["name"]] = m
    embedded = {f["path"]: f["data"] for f in res["files"] if f["path"].startswith("images/")}

    gw = gfx_world(res)                             # the map as the parser's pass read it
    if gw is None:
        raise gfx.GeometryError("GfxWorld not found")
    gw_pos = gw["offset"]
    zone_info = parse_zone(zone)

    u32 = lambda p: struct.unpack_from("<I", zone, p)[0]
    n_verts, n_surf = gw["vertexCount"], gw["surfaceCount"]
    V, S, I = gw["vertices"], gw["surfaces"], gw["indices"]
    mat_refs = [u32(S + i * gfx.SURFACE_SIZE + 16) for i in range(n_surf)]
    mat_names = surface_material_names(res, mat_refs)
    sky_refs = set()
    for k in range(gw["skySurfCount"] if gw["skyStartSurfs"] is not None else 0):
        surf = struct.unpack_from("<H", zone, gw["sortedSurfIndex"] + 2 * u32(gw["skyStartSurfs"] + 4 * k))[0]
        if surf < n_surf:
            sky_refs.add(mat_refs[surf])
    static, no_decal = gw["staticSurfaceCount"], gw["staticSurfaceCountNoDecal"]
    not_decal = set(struct.unpack_from("<%dH" % no_decal, zone, gw["sortedSurfIndex"] + 2 * static)) \
        if gw["sortedSurfIndex"] is not None else set()

    # vertices
    pos = array.array("f")
    nrm = bytearray(4 * n_verts)
    col = bytearray(4 * n_verts)
    uv = array.array("f")
    uv2 = array.array("H")
    clamp16 = lambda v: 0 if v <= 0 else 65535 if v >= 1 else int(v * 65535 + 0.5)
    for i, v in enumerate(struct.iter_unpack("<3ff4B2f2f4B4B", zone[V:V + gfx.VERTEX_SIZE * n_verts])):
        pos.extend(v[0:3])
        col[4 * i:4 * i + 4] = bytes((v[6], v[5], v[4], v[7]))          # D3DCOLOR B, G, R, A
        uv.extend(v[8:10])
        uv2.append(clamp16(v[10]))
        uv2.append(clamp16(v[11]))
        s = (v[15] + 192.0) / 32385.0                                     # Vec3UnpackUnitVec
        nx, ny, nz = (v[12] - 127.0) * s, (v[13] - 127.0) * s, (v[14] - 127.0) * s
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        nrm[4 * i:4 * i + 3] = struct.pack("<3b", *(max(-127, min(127, round(c / ln * 127))) for c in (nx, ny, nz)))

    # the entity string (the clip map's MapEnts): the brush models' entities below, spawns and objectives further down
    cm = clip_map(res)
    ents = []
    if cm is not None:
        ents = parse_entities((cm["entityString"] or b"").decode("latin-1"))

    # triangles grouped by (decal, material, lightmap); winding reversed for WebGL. A brush model's surfaces (model space:
    # brush_model_surfaces) go into groups of their own, behind the world's
    groups = {}
    bm_of = brush_model_surfaces(zone, gw)
    bm_groups, bm_bounds = {}, {}
    used = bytearray(n_verts)
    vprobe = bytearray(n_verts)                 # reflection probe of the vertex's surface
    vlight = bytearray(n_verts)                 # primary light of the vertex's surface (sun: lm_sun)
    for i in range(n_surf):
        if mat_refs[i] in sky_refs:
            continue
        s = S + i * gfx.SURFACE_SIZE
        first_vertex, _, tri_count, base_index = struct.unpack_from("<iHHi", zone, s + 4)
        lightmap, probe, plight = zone[s + 0x14], zone[s + 0x15], zone[s + 0x16]
        idx = struct.unpack_from("<%dH" % (3 * tri_count), zone, I + 2 * base_index)
        # a decal layer (r_drawDecals 0 leaves it out): a static surface outside the cells' no-decal ranges; a brush model's
        # surface by its flag (GfxSurface.flags & 2, R_BuildNoDecalSubModels: its triangles all lie on another surface's)
        decal = i not in not_decal if i < static else bool(zone[s + 0x17] & 2)
        mname = mat_names.get(mat_refs[i], "unknown_%08x" % mat_refs[i])
        lm = -1 if lightmap == NO_LIGHTMAP else lightmap
        if i in bm_of:
            g = bm_groups.setdefault((decal, mname, lm, bm_of[i]), array.array("I"))
            bb = bm_bounds.setdefault(bm_of[i], [[math.inf] * 3, [-math.inf] * 3])
            for x in set(idx):
                p = pos[3 * (first_vertex + x):3 * (first_vertex + x) + 3]
                bb[0] = [min(a, c) for a, c in zip(bb[0], p)]
                bb[1] = [max(a, c) for a, c in zip(bb[1], p)]
        else:
            g = groups.setdefault((decal, mname, lm), array.array("I"))
        for k in range(0, len(idx), 3):
            a, b, c = first_vertex + idx[k], first_vertex + idx[k + 1], first_vertex + idx[k + 2]
            g.extend((a, c, b))
            used[a] = used[b] = used[c] = 1
            vprobe[a] = vprobe[b] = vprobe[c] = probe
            vlight[a] = vlight[b] = vlight[c] = plight
    indices = array.array("I")
    group_list = []
    tex_missing = set()
    # (the world's groups first, as ever; then the brush models' in the same order, model by model within a material: the
    # viewer draws neighbours of one material as one group)
    for key, tris, brush_model in [(key, groups[key], None) for key in sorted(groups)] + \
                                  [(key[:3], bm_groups[key], key[3]) for key in sorted(bm_groups)]:
        decal, mname, lm = key
        info = materials.get(mname)
        image = color_map_name(info)
        # a water material (a waterMap sampler: the game's water shader) without a colour image: water all the same,
        # not a blended surface without a texture (which is not drawn)
        water = image is None and is_water(info)
        style = material_style(info)
        tex = None
        water = water or bool(image and image.lstrip(",") in WATER_IMAGES)
        if image and not water:
            tex = textures.get(image, iwd)
            if tex is None:
                tex_missing.add(image)
        entry = {"material": mname, "start": len(indices), "count": len(tris), "decal": decal,
                 "lightmap": lm, "texture": tex["file"] if tex else None,
                 "textureAlpha": bool(tex and tex["alpha"]), "color": tex["color"] if tex else None, **style}
        if water:
            entry["water"] = True
        if style["alphaTest"]:
            # the game's alpha-tested world shaders (lm_*_t0*: the r0 ones write alpha 1) cut at colour map
            # alpha x vertex alpha >= 0.5 and write 1 or 0: the decals fade by the vertex alpha
            entry["vertexAlpha"] = True
        entry.update(material_shading(info, textures, iwd))
        bits = (info or {}).get("surfaceTypeBits") or 0
        if bits:                                # the surface type (bullet impacts: fx.js / trace.js)
            entry["surface"] = (bits & -bits).bit_length()      # bit (type - 1): concrete = bit 4 = type 5
        if brush_model is not None:
            entry["brushModel"] = brush_model        # (model space: placed by its entity, world.json "brushModels")
        group_list.append(entry)
        indices.extend(tris)

    # bounds of the drawn geometry (the GfxWorld bounds include the distant skybox shell)
    xs, ys, zs = pos[0::3], pos[1::3], pos[2::3]
    sel = [k for k in range(n_verts) if used[k]]
    bounds = {"mins": [round(min(a[k] for k in sel), 1) for a in (xs, ys, zs)],
              "maxs": [round(max(a[k] for k in sel), 1) for a in (xs, ys, zs)]} if sel else None

    map_dir = out_dir / name
    map_dir.mkdir(parents=True, exist_ok=True)
    sections = [("position", pos.tobytes(), "float32", 3), ("normal", bytes(nrm), "int8", 4),
                ("color", bytes(col), "uint8", 4), ("uv", uv.tobytes(), "float32", 2),
                ("uv2", uv2.tobytes(), "uint16", 2), ("probe", bytes(vprobe), "uint8", 1),
                ("light", bytes(vlight), "uint8", 1),
                ("index", indices.tobytes(), "uint32", 1)]
    blob, layout = bytearray(), {}
    for sname, raw, typ, size in sections:
        layout[sname] = {"offset": len(blob), "length": len(raw), "type": typ, "itemSize": size}
        blob += raw
        blob += b"\0" * (-len(blob) % 4)
    write_packed(map_dir / "world.bin", bytes(blob))

    # lightmaps
    lightmaps = []
    for k in range(64):
        dds = embedded.get("images/_lightmap%d_secondary.dds" % k)
        if dds is None:
            break
        webp = lightmap_webp(embedded.get("images/_lightmap%d_primary.dds" % k), dds)
        fname = "lightmap%d.webp" % k
        if webp:
            (map_dir / fname).write_bytes(webp)
        lightmaps.append(fname if webp else None)

    game_lightmaps = export_game_lightmaps(embedded, map_dir)
    sky = export_sky(gw, iwd, map_dir)

    # reflection probes: cube maps of 64 x 64 per face (A8R8G8B8 with mips) -> probes.webp, one row of
    # six faces per probe in the DDS / D3D face order (+X, -X, +Y, -Y, +Z, -Z), level 0 only
    probes = export_probes(zone, gw, embedded, map_dir)

    # sun (SunLightParseParams at 0x48: name[64], ambientScale, ambientColor[3], diffuseFraction,
    # sunLight, sunColor[3], diffuseColor[3], diffuseColorHasBeenSet (4), angles[3])
    sp = gw_pos + 0x48
    sun = {"ambientScale": round(struct.unpack_from("<f", zone, sp + 64)[0], 4),
           "ambientColor": [round(v, 4) for v in struct.unpack_from("<3f", zone, sp + 68)],
           "sunLight": round(struct.unpack_from("<f", zone, sp + 84)[0], 4),
           "sunColor": [round(v, 4) for v in struct.unpack_from("<3f", zone, sp + 88)],
           "angles": [round(v, 3) for v in struct.unpack_from("<3f", zone, sp + 116)]}
    sun.update(sun_constants(zone, gw_pos))
    if gw.get("lightGrid"):
        sun["index"] = gw["lightGrid"]["sunPrimaryLightIndex"]
    lights = export_lights(res, gw, iwd)

    # the light grid (model lighting of players and props)
    lg_meta = None
    try:
        lg_blob, lg_meta = light_grid.export(zone, gw["lightGrid"], map_dir / "lightgrid_colors.webp")
        write_packed(map_dir / "lightgrid.bin", lg_blob)
    except Exception as err:
        print("  light grid not exported: %s" % err)
    sight_meta = export_sight(res, cm, map_dir)

    world = {"format": FORMAT, "map": name, "source": ff_path.name, "file": "world.bin", "byteLength": len(blob),
             "vertexCount": n_verts, "triangleCount": len(indices) // 3, "layout": layout, "groups": group_list,
             "lightmaps": lightmaps, "gameLightmaps": game_lightmaps, "bounds": bounds,
             "worldBounds": {"mins": [round(v, 1) for v in gw["mins"]], "maxs": [round(v, 1) for v in gw["maxs"]]},
             "sun": sun, "sky": sky, "lights": lights, "lightGrid": lg_meta, "sight": sight_meta, "probes": probes, "texturesMissing": sorted(tex_missing),
             **({"brushModels": brush_model_list(ents, group_list, bm_bounds)} if bm_groups else {}),
             "note": "Activision's geometry, extracted from the game files; see maps3d/NOTICE.md."}
    (map_dir / "world.json").write_text(json.dumps(world, indent=1), encoding="utf-8", newline="\n")

    # props: static model placements + model geometry (props_export.py, xmodel.py). The zone's models - the entries of
    # the asset list and the ones the map stores inside its GfxWorld and clip map - are read once (zone_models)
    char_names, handle_stats = zone_handles(res)
    char_models = zone_models(res)
    props_bin, props, pstats = export_props(
        zone, gw, static_model_names(res, gw), char_models, char_names, handle_stats, materials, textures, iwd,
        {"color_map_name": color_map_name, "material_style": material_style,
         "material_shading": material_shading}, extra)
    write_packed(map_dir / "props.bin", props_bin)
    (map_dir / "props.json").write_text(json.dumps(props, indent=1), encoding="utf-8", newline="\n")

    # player characters (body_mp_* / head_mp_*), shared by all maps in maps3d/_characters
    # the props' collision (bullet and debris traces of the 3D view)
    export_prop_collision(map_dir, props, zone, {m["name"]: m for m in char_models}, extra)
    (map_dir / "props.json").write_text(json.dumps(props, indent=1), encoding="utf-8", newline="\n")
    helpers = {"color_map_name": color_map_name, "material_style": material_style,
               "material_shading": material_shading}
    cstats = export_characters(zone, zone_info["scriptStrings"], char_models, char_names,
                               lambda n, rec: material_entry(n, rec, materials, textures, iwd, helpers), out_dir, force_characters)
    # the dynamic entities: the clip map's own placement list (bottles, cans, cinder blocks ... - dynents_export.py)
    if cm is not None:
        try:
            ds = export_map_dynents(map_dir, res, cm, materials, textures, iwd, extra)
            print("  dynamic entities: %d (%s), %d/%d models with geometry, %d without a name" % (
                ds["instances"], ", ".join("%d %s" % (n, t) for t, n in sorted(ds["byType"].items())) or "none",
                ds["modelsWithGeometry"], ds["models"], ds["unnamed"]))
        except Exception as err:
            print("  dynamic entities not exported: %s" % err)

    # entities: spawns + objectives (bomb sites, flags, ...) of the entity string read above
    classified = classify_entities(ents)
    slim = lambda e: {k: v for k, v in {"classname": e["classname"], "origin": e.get("origin"), "angles": e.get("angles"),
                                         "mode": e.get("mode"), "team": e.get("team"), "start": e.get("start"),
                                         "targetname": e["keys"].get("targetname"),
                                         "label": e["keys"].get("script_label"),
                                         "gameobject": e["keys"].get("script_gameobjectname")}.items() if v not in (None, "")}
    entities = {"spawns": [slim(e) for e in classified["spawns"]], "objectives": [slim(e) for e in classified["objectives"]],
                "hurt": hurt_triggers(ents, cm, zone) if cm is not None else []}
    (map_dir / "entities.json").write_text(json.dumps(entities, indent=1), encoding="utf-8", newline="\n")
    try:
        sm = export_script_models(map_dir, ff_path, res, ents, textures, iwd, dict(helpers, material_shading=material_shading),
                                  out_dir, extra, force_characters)
        print("  script models: %d entities, %d models (%d exported, %d up to date)" % (sm["entities"], sm["models"], len(sm["exported"]), sm["skipped"]))
    except Exception as err:
        print("  script models not exported: %s" % err)

    # ambient effects (createfx placements + their definitions)
    fx_summary = None
    try:
        fx_summary = export_fx(name, res, _COMMON_FX, textures, iwd, map_dir, helpers)
        fm = export_zone_fx_models(map_dir, ff_path, res, textures, iwd, dict(helpers, material_shading=material_shading),
                                   out_dir, extra["byName"] if extra else (), force_characters)
        if fm:
            print("  effect models of the map zone: %d exported, %d up to date, not in the zone: %s" % (
                len(fm["exported"]), fm["skipped"], ", ".join(fm["missing"]) or "-"))
    except Exception as err:
        print("  effects not exported: %s" % err)

    # sounds (the aliases the replay plays, their audio in maps3d/_sound)
    if _COMMON_SOUND[0]:
        try:
            snd = export_map_sounds(name, res, _COMMON_SOUND[0], map_dir)
            print("  sounds: %d aliases (%d of the map zone), %d emitters" % (snd["aliases"], snd["ownUsed"], snd["emitters"]))
        except Exception as err:
            print("  sounds not exported: %s" % err)

    sizes = {p.name: p.stat().st_size for p in map_dir.iterdir() if p.is_file()}
    summary = {"map": name, "vertices": n_verts, "triangles": len(indices) // 3, "groups": len(group_list),
               "textured": sum(1 for g in group_list if g["texture"]), "lightmaps": len([x for x in lightmaps if x]),
               "props": pstats["instances"], "propModels": pstats["models"], "propModelsWithGeometry": pstats["modelsWithGeometry"],
               "propInstancesWithGeometry": pstats["instancesWithGeometry"], "propFallback": pstats["fallbackModels"],
               "propTrianglesLod0": pstats["lod0InstanceTriangles"], "propTrianglesLow": pstats["lowInstanceTriangles"],
               "propMaterials": pstats["materials"], "propMaterialsTextured": pstats["materialsTextured"],
               "propSurfacesWithoutMaterial": pstats["lod0SurfacesWithoutMaterial"], "propHandles": pstats["materialHandles"],
               "characters": cstats, "fx": fx_summary,
               "texturesMissing": len(tex_missing), "bytes": sum(sizes.values()), "files": sizes,
               "bounds": bounds, "seconds": round(time.time() - t0, 1)}
    return summary


# --------------------------------------------------------------------------
# Entry point
# --------------------------------------------------------------------------

def main(argv=None):
    ap = argparse.ArgumentParser(description="Export CoD4 MP maps for cod4-demo (geometry, textures, lightmaps, props).")
    ap.add_argument("--game", required=True, help="CoD4 install folder (with zone/ and main/)")
    ap.add_argument("--map", action="append", help="map name (repeatable); default: all mp_*.ff")
    ap.add_argument("--usermaps", action="store_true", help="all maps of <game>/usermaps/<map>/ (custom maps: their own .ff and .iwd, stock assets as the fallback)")
    ap.add_argument("--minimap-only", action="store_true", help="only (re)write the 2D maps: maps3d/<map>/minimap.json, the compass image and assets/maps/usermaps.js")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "maps3d"), help="output folder (default: <project>/maps3d)")
    ap.add_argument("--tex-size", type=int, default=TEX_SIZE, help="max edge of the colour maps in px (default %d)" % TEX_SIZE)
    ap.add_argument("--normal-tex-size", type=int, default=None, help="max edge of the normal maps in px (default %d; with --map-tex-size "
                    "and without this option: that size, as before)" % NORMAL_SIZE)
    ap.add_argument("--map-tex-size", type=int, default=None, help="max edge of the specular maps in px (default %d) - and of the normal "
                    "maps, unless --normal-tex-size is given" % MAP_SIZE)
    ap.add_argument("--textures-only", action="store_true", help="only write the textures again that are smaller than the limits allow "
                    "(after a change of the limits or of the defaults): every texture of _textures/textures.json, the first-person "
                    "models' at viewmodels_export.py's limit (default %d = the game's size); nothing else is written" % VIEW_SIZE)
    ap.add_argument("--force", action="store_true", help="re-encode textures that are already in the cache")
    ap.add_argument("--force-models", action="store_true", help="re-export the player and weapon models (materials) even if up to date")
    ap.add_argument("--anims-only", action="store_true", help="only export the player animations and weapon models (from common_mp.ff)")
    ap.add_argument("--fx-only", action="store_true", help="only (re)export the ambient effects of each map (fx.json)")
    ap.add_argument("--hurt-only", action="store_true", help="only add the hurt triggers to the entities.json of maps already exported")
    ap.add_argument("--script-models", action="store_true", help="only (re)export the script models of each map (entities.json scriptModels and their models)")
    ap.add_argument("--prop-collision", action="store_true", help="only (re)export the props' collision triangles (props_coll.bin)")
    ap.add_argument("--characters-only", action="store_true", help="only (re)export the player models (body / head) of each map, with their hit boxes")
    ap.add_argument("--sounds-only", action="store_true", help="only (re)export the sounds of each map (sounds.json, maps3d/_sound)")
    ap.add_argument("--force-sounds", action="store_true", help="re-encode the sound files that are already in maps3d/_sound")
    ap.add_argument("--sound-format", choices=SOUND_FORMATS, default="flac", help="what a WAV sound is written as: flac (lossless .flac; the default), adpcm (IMA ADPCM .wav, a quarter of the PCM, lossy), hybrid (flac for the sounds whose ADPCM stays below --sound-snr, adpcm for the rest); another format than the files have re-encodes them")
    ap.add_argument("--sound-snr", type=float, default=25.0, help="--sound-format hybrid: the signal-to-noise ratio in dB below which a sound is written as FLAC (default 25)")
    ap.add_argument("--sound-jobs", type=int, default=0, help="processes that encode the sounds side by side (default: one per processor)")
    ap.add_argument("--lightgrid-only", action="store_true", help="only (re)export the lighting data of each map: light grid, sight collision, reflection probes (world.json)")
    ap.add_argument("--brush-models", action="store_true", help="only give the brush models with render surfaces their own draw groups in maps already exported (world.bin index section, world.json groups + brushModels); maps without such models stay untouched")
    ap.add_argument("--dyn-ents", action="store_true", help="only (re)export the dynamic entities of maps already exported (dynents.json, dynents.bin: the clip map's physics clutter at the pose the map places it, with its models; the textures of materials not exported yet)")
    ap.add_argument("--promod", help=PROMOD_HELP)
    args = ap.parse_args(argv)
    # (the specular maps' limit; the normal maps': their own option, else an explicit --map-tex-size as before)
    args.normal_tex_size = args.normal_tex_size or args.map_tex_size or NORMAL_SIZE
    args.map_tex_size = args.map_tex_size or MAP_SIZE
    set_engine_zones(args.game)                     # material references of the models (props_export.material_entry)

    try:
        from PIL import features
        if not features.check("webp"):
            sys.exit("Pillow has no WebP support - install a Pillow build with WebP (pip install --upgrade pillow)")
    except ImportError:
        sys.exit("Pillow is required: pip install pillow")

    # the wavelet-compressed images (perk icons, some effect sprites) need the game's decode tables
    from cod4ff import wavelet
    if not wavelet.load_tables(args.game):
        print("wavelet decode tables not found in iw3mp.exe / iw3sp.exe: wavelet-compressed images are skipped")
    maps = find_maps(args.game)
    if not maps:
        sys.exit("No mp_*.ff found below %s/zone or %s/usermaps" % (args.game, args.game))
    if args.usermaps:
        # every custom map (find_maps: a usermaps folder overrides a zone file of the same name)
        wanted = sorted(n for n, (ff, extra) in maps.items() if extra is not None)
        if args.map:
            wanted = sorted(set(wanted) | {m.lower() for m in args.map})
        print("usermaps: " + (", ".join(wanted) or "none in %s/usermaps" % args.game))
    else:
        wanted = [m.lower() for m in args.map] if args.map else sorted(maps)
    unknown = [m for m in wanted if m not in maps]
    if unknown:
        sys.exit("Unknown map(s): %s. Found: %s" % (", ".join(unknown), ", ".join(sorted(maps))))
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    if args.brush_models:
        # (only the map zones: no textures, no common_mp.ff - world.bin's index section and world.json of the maps that have such models)
        for name in wanted:
            ff, _extra = maps[name]
            if not (out_dir / name / "world.json").exists():
                continue
            res = open_file(ff)
            zone, gw, cm = res["zone"], gfx_world(res), clip_map(res)
            ents = parse_entities((cm["entityString"] or b"").decode("latin-1")) if cm is not None else []
            st = split_brush_models(out_dir / name, zone, gw, ents)
            print("%s: %s" % (name, "no brush model with render surfaces - unchanged" if st is None else
                              "%d brush models in %d groups, %d triangles%s" % (st["models"], st["groups"], st["triangles"],
                              ", without an entity: %s" % st["withoutEntity"] if st["withoutEntity"] else "")))
        return 0
    if args.dyn_ents:
        # (only the map zones, and common_mp.ff for the models a map places but does not store: dynents.json / dynents.bin of
        # each map; a texture is encoded only when no exported material has it yet)
        textures = TextureCache(out_dir, args.tex_size, args.force, args.map_tex_size, args.normal_tex_size)
        common = sorted(Path(args.game).glob("zone/*/common_mp.ff"))
        common_models = load_extra_zone(common[0]) if common else None
        total = done = 0
        for name in wanted:
            ff, _extra = maps[name]
            if not (out_dir / name / "world.json").exists():
                continue
            t0 = time.time()
            res = open_zone(ff)
            mats = {}
            for m in res["info"]["extraction"]["materials"]:
                if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
                    mats[m["name"]] = m
            cm = clip_map(res)
            if cm is None:
                print("%s: no clip map" % name)
                continue
            st = export_map_dynents(out_dir / name, res, cm, mats,
                                    textures, GameIwd(args.game, extra=[_extra] if _extra else []), common_models)
            textures.save()
            total += st["instances"]
            done += 1
            print("%s: dynamic entities %d (%s; %d brush-model entities), %d/%d models with geometry, %d without a name, "
                  "%d/%d materials textured, %d LOD0 surfaces without material, %.1fs%s" % (
                      name, st["instances"], ", ".join("%d %s" % (n, t) for t, n in sorted(st["byType"].items())) or "none",
                      st["brushEntities"], st["modelsWithGeometry"], st["models"], st["unnamed"], st["materialsTextured"],
                      st["materials"], st["lod0SurfacesWithoutMaterial"], time.time() - t0,
                      ", drawn as boxes: " + ", ".join("%s (%s)" % kv for kv in sorted(st["fallbackModels"].items())) if st["fallbackModels"] else ""))
        print("dynamic entities: %d on %d maps" % (total, done))
        return 0
    if args.textures_only:
        st = refresh_textures(out_dir, args.game, args.tex_size, args.map_tex_size, args.normal_tex_size)
        print("textures: %d files (%d of the first-person models), %d written again larger (%d colour, %d normal, %d specular "
              "maps), %.1f -> %.1f MB%s" % (
                  st["files"], st["firstPerson"], len(st["resized"]), st["kinds"]["color"], st["kinds"]["normal"],
                  st["kinds"]["specular"], st["bytesBefore"] / 1e6, st["bytesAfter"] / 1e6,
                  "; no image in the archives: " + ", ".join(st["missing"]) if st["missing"] else ""))
        return 0
    textures = TextureCache(out_dir, args.tex_size, args.force, args.map_tex_size, args.normal_tex_size)
    index_file = out_dir / "index.json"
    try:
        index = json.loads(index_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        index = {"format": FORMAT, "maps": {}}
    index["format"] = FORMAT
    for entry in index["maps"].values():
        # (what older exports noted: the day of the export and the bytes of the map's folder at that moment - both
        # changed with every export of the same data, and nothing reads them; maps3d/manifest.json has the sizes)
        entry.pop("exported", None)
        entry.pop("bytes", None)
    failed = []
    # Promod's source: its weapon files, effects and sounds, for the demos of Promod servers (--promod)
    promod = promod_root(args.promod)
    # models that a map places but does not store (fx_me_brick_01, prop_flag_opfor ...) are in common_mp.ff
    common_models = None
    common = sorted(Path(args.game).glob("zone/*/common_mp.ff"))
    if common:
        try:
            common_models = load_extra_zone(common[0])
            print("common models: %d from %s" % (len(common_models["byName"]), common[0]))
            common_strings = parse_zone(common_models["zone"])["scriptStrings"]
            a = export_anims(common_models["res"], common_strings, out_dir)
            print("player animations: %d clips (%d core), anim tree %d entries, %.1f MB, %d missing%s" % (
                a["clips"], a["core"], a["tree"], a["bytes"] / 1e6, len(a["missing"]),
                (" (turret animations not in common_mp.ff)" if all("saw_gunner" in m or "pullout" in m for m in a["missing"]) else
                 ": " + ", ".join(a["missing"])) if a["missing"] else ""))
            # world weapon models (held by the animated players), materials from common_mp.ff itself
            res = open_zone(common[0])
            global _COMMON_FX
            _COMMON_FX = zone_fx(res)
            _PRECACHED.update(precached_models(res))
            print("common effects: %d definitions" % len(_COMMON_FX["defs"]))
            cmats = {}
            for m in res["info"]["extraction"]["materials"]:
                if m.get("name") and (m["name"] not in cmats or not cmats[m["name"]].get("stateBits")):
                    cmats[m["name"]] = m
            # (the archives of one language: the localized files - voice-overs, waypoint words - English, not the last installed)
            ciwd = GameIwd(args.game)
            helpers = {"color_map_name": color_map_name, "material_style": material_style,
               "material_shading": material_shading}
            w = export_weapons(common_models, lambda n, rec: material_entry(n, rec, cmats, textures, ciwd, helpers),
                               out_dir, common_strings, args.game, promod_weapons(promod), args.force or args.force_models)
            textures.save()
            print("weapon models: %d weapons, %d exported, %d up to date%s" % (
                w["weapons"], len(w["exported"]), w["skipped"],
                (", failed: " + ", ".join("%s (%s)" % kv for kv in w["failed"].items())) if w["failed"] else ""))
            # the effects the demos play (muzzle flashes, explosions, impacts, gametype effects): _fx/common.json
            cfx = export_common_fx(res, _COMMON_FX, textures, ciwd, out_dir, helpers, promod)
            textures.save()
            print("common effects: %d weapons, %d definitions, %.1f MB, materials %s%s" % (
                cfx["weapons"], cfx["defs"], cfx["bytes"] / 1e6, cfx["materials"],
                ", missing: " + ", ".join(cfx["missing"]) if cfx["missing"] else ""))

            def fx_models(names):
                """the effects' debris models (model elements) of common_mp.ff, rigid like the weapons"""
                present = [m for n, m in common_models["byName"].items() if n in names]
                st = export_characters(common_models["zone"], common_strings, present, common_models["handleNames"],
                                       lambda n, rec: material_entry(n, rec, cmats, textures, ciwd, helpers),
                                       out_dir, args.force or args.force_models, select=lambda n: "fx" if n in names else None)
                textures.save()
                print("effect models: %d used, %d exported, %d up to date, not in common_mp.ff: %s%s" % (
                    len(names), len(st["exported"]), st["skipped"], ", ".join(sorted(set(names) - set(common_models["byName"]))) or "-",
                    (", failed: " + ", ".join("%s (%s)" % kv for kv in st["failed"].items())) if st["failed"] else ""))
            _FX_MODELS[0] = fx_models
            fx_models(set(cfx["models"]))
            if not (args.anims_only or args.script_models or args.prop_collision or args.fx_only or args.lightgrid_only or args.characters_only):
                try:
                    _COMMON_SOUND[0] = CommonSounds(args.game, res, out_dir, ciwd, args.force_sounds, promod, fmt=args.sound_format,
                                                    min_snr=args.sound_snr, jobs=args.sound_jobs)
                    print("sounds: %d aliases in localized_common_mp.ff, %d weapons, %d channels" % (
                        len(_COMMON_SOUND[0].aliases), len(_COMMON_SOUND[0].weapons), len(_COMMON_SOUND[0].channels or [])))
                except Exception as err:
                    print("sounds not exported: %s" % err)
        except Exception as err:
            print("common_mp.ff could not be read (%s) - props missing in a map zone stay boxes" % err)
    if args.anims_only:
        return 0
    if args.characters_only:
        helpers = {"color_map_name": color_map_name, "material_style": material_style,
                   "material_shading": material_shading}
        for name in wanted:
            ff, _extra = maps[name]
            res = open_zone(ff)
            mz = load_extra_zone(ff)
            mats = {}
            for m in res["info"]["extraction"]["materials"]:
                if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
                    mats[m["name"]] = m
            iwd = GameIwd(args.game, extra=[_extra] if _extra else [])
            models = list(mz["byName"].values())
            st = export_characters(mz["zone"], parse_zone(mz["zone"])["scriptStrings"], models, mz["handleNames"],
                                   lambda n, rec: material_entry(n, rec, mats, textures, iwd, helpers), out_dir, True)
            textures.save()
            print("%s: player models %d exported%s" % (name, len(st["exported"]),
                  (", failed: " + ", ".join("%s (%s)" % kv for kv in st["failed"].items())) if st["failed"] else ""))
        return 0
    if args.script_models:
        helpers = {"color_map_name": color_map_name, "material_style": material_style,
                   "material_shading": material_shading}
        for name in wanted:
            ff, _extra = maps[name]
            res = open_zone(ff)
            cm = clip_map(res)
            ents = parse_entities((cm["entityString"] or b"").decode("latin-1")) if cm is not None else []
            st = export_script_models(out_dir / name, ff, res, ents, textures, GameIwd(args.game, extra=[_extra] if _extra else []), helpers,
                                      out_dir, common_models, args.force or args.force_models)
            textures.save()
            print("%s: %d script models, %d models (%d exported, %d up to date), collision %d models / %d triangles%s" % (
                name, st["entities"], st["models"], len(st["exported"]), st["skipped"], st["collision"]["models"], st["collision"]["triangles"],
                (", failed: " + ", ".join("%s (%s)" % kv for kv in st["failed"].items())) if st["failed"] else ""))
        return 0
    if args.hurt_only:
        for name in wanted:
            ff, _extra = maps[name]
            ej = out_dir / name / "entities.json"
            if not ej.exists():
                continue
            res = open_file(ff)
            zone, cm = res["zone"], clip_map(res)
            if cm is None:
                print("%s: no clip map" % name)
                continue
            info = json.loads(ej.read_text(encoding="utf-8"))
            info["hurt"] = hurt_triggers(parse_entities((cm["entityString"] or b"").decode("latin-1")), cm, zone)
            ej.write_text(json.dumps(info, indent=1), encoding="utf-8", newline="\n")
            print("%s: %d hurt triggers" % (name, len(info["hurt"])))
        return 0
    if args.prop_collision:
        for name in wanted:
            ff, _extra = maps[name]
            pj_file = out_dir / name / "props.json"
            if not pj_file.exists():
                continue
            mz = load_extra_zone(ff)
            props = json.loads(pj_file.read_text(encoding="utf-8"))
            st = export_prop_collision(out_dir / name, props, mz["zone"], mz["byName"], common_models)
            pj_file.write_text(json.dumps(props, indent=1), encoding="utf-8", newline="\n")
            print("%s: prop collision %d triangles of %d models (%d without), %.0f KB" % (
                name, st["triangles"], st["models"], st["without"], st["bytes"] / 1024))
        return 0
    if args.sounds_only:
        if not _COMMON_SOUND[0]:
            sys.exit("the sounds need common_mp.ff and localized_common_mp.ff")
        for name in wanted:
            ff, _extra = maps[name]
            res = open_zone(ff)
            map_dir = out_dir / name
            map_dir.mkdir(parents=True, exist_ok=True)
            st = export_map_sounds(name, res, _COMMON_SOUND[0], map_dir)
            print("%s: sounds %d aliases of its own + %d shared (%d of the map zone, %d without audio), %d emitters" % (
                name, st["aliases"], st["shared"], st["ownUsed"], st["dropped"], st["emitters"]))
        f = _COMMON_SOUND[0].files
        print("sound files: %d, %.1f MB%s" % (sum(1 for v in f.written.values() if v), sum(f.written.values()) / 1e6,
                                              ", missing: %s" % dict(f.missing) if f.missing else ""))
        return 0
    if args.fx_only:
        helpers = {"color_map_name": color_map_name, "material_style": material_style}
        for name in wanted:
            ff, _extra = maps[name]
            res = open_zone(ff)
            map_dir = out_dir / name
            map_dir.mkdir(parents=True, exist_ok=True)
            fx_iwd = GameIwd(args.game, extra=[_extra] if _extra else [])
            fx = export_fx(name, res, _COMMON_FX, textures, fx_iwd, map_dir, helpers)
            fm = export_zone_fx_models(map_dir, ff, res, textures, fx_iwd, dict(helpers, material_shading=material_shading), out_dir,
                                       common_models["byName"] if common_models else (), args.force or args.force_models)
            textures.save()
            if fm:
                print("%s: effect models of the map zone: %d exported, %d up to date, not in the zone: %s" % (
                    name, len(fm["exported"]), fm["skipped"], ", ".join(fm["missing"]) or "-"))
            print("%s: effects %s" % (name, fx and "%d/%d placed, %d definitions (+ %d shared), impact table %d, materials %s%s" % (
                fx["placed"], fx["placements"], fx["defs"], fx["commonDefs"], fx["impactTable"], fx["materials"],
                ", missing: " + ", ".join(fx["missing"]) if fx["missing"] else "")))
        if _FX_MODELS[0]:
            _FX_MODELS[0](_map_fx_models(out_dir))
        return 0
    if args.minimap_only:
        for name in wanted:
            ff, extra = maps[name]
            iwd = GameIwd(args.game, extra=[extra] if extra else [])
            (out_dir / name).mkdir(parents=True, exist_ok=True)
            rec = export_minimap(name, open_file(ff), iwd, out_dir / name)
            print("%s: minimap %s" % (name, rec and {k: rec.get(k) for k in ("material", "image", "bounds", "png", "error")}))
        print("registry assets/maps/usermaps.js: %s" % registry_line(write_registry(out_dir)))
        return 0
    if args.lightgrid_only:
        for name in wanted:
            ff, _extra = maps[name]
            res = open_file(ff)
            zone, gw = res["zone"], gfx_world(res)
            map_dir = out_dir / name
            blob, meta = light_grid.export(zone, gw["lightGrid"], map_dir / "lightgrid_colors.webp")
            write_packed(map_dir / "lightgrid.bin", blob)
            sight_meta = export_sight(res, clip_map(res), map_dir)
            embedded = {f["path"]: f["data"] for f in res["files"] if f["path"].startswith("images/")}
            probes = export_probes(zone, gw, embedded, map_dir)
            game_lightmaps = export_game_lightmaps(embedded, map_dir)
            wj = map_dir / "world.json"
            w = json.loads(wj.read_text(encoding="utf-8"))
            w["lightGrid"] = meta
            w["sight"] = sight_meta
            w["probes"] = probes
            w["gameLightmaps"] = game_lightmaps
            w["sky"] = export_sky(gw, GameIwd(args.game, extra=[_extra] if _extra else []), map_dir)
            w["sun"].update(sun_constants(zone, gw["offset"]))
            if gw.get("lightGrid"):
                w["sun"]["index"] = gw["lightGrid"]["sunPrimaryLightIndex"]
            w["lights"] = export_lights(res, gw, GameIwd(args.game, extra=[_extra] if _extra else []))
            wj.write_text(json.dumps(w, indent=1), encoding="utf-8", newline="\n")
            print("%s: light grid %d points in %d columns, %d colour sets, %.0f KB; sight %s" % (
                name, meta["points"], meta["columns"], meta["palette"], len(blob) / 1024,
                sight_meta and "%d brushes, %d planes, %d triangles" % (
                    sight_meta["brushes"], sight_meta["planes"], sight_meta["tris"])))
        return 0
    for name in wanted:
        ff, extra = maps[name]
        print("%s  (%s)" % (name, ff))
        iwd = GameIwd(args.game, extra=[extra] if extra else [])
        try:
            s = export_map(name, ff, iwd, textures, out_dir, common_models, args.force or args.force_models)
        except Exception as err:
            import traceback
            traceback.print_exc()
            print("  FAILED: %s" % err)
            failed.append(name)
            continue
        finally:
            textures.save()
        print("  world: %d vertices, %d triangles, %d groups (%d textured, %d textures missing), %d lightmaps" % (
                  s["vertices"], s["triangles"], s["groups"], s["textured"], s["texturesMissing"], s["lightmaps"]))
        print("  props: %d instances, %d/%d models with geometry (%d instances), %d LOD0 / %d low triangles in total, "
              "%d/%d materials textured, %d LOD0 surfaces without material" % (
                  s["props"], s["propModelsWithGeometry"], s["propModels"], s["propInstancesWithGeometry"],
                  s["propTrianglesLod0"], s["propTrianglesLow"], s["propMaterialsTextured"], s["propMaterials"],
                  s["propSurfacesWithoutMaterial"]))
        if s["propFallback"]:
            print("  props drawn as boxes: " + ", ".join("%s (%s)" % kv for kv in sorted(s["propFallback"].items())))
        c = s["characters"]
        print("  characters: %d exported, %d already there%s" % (len(c["exported"]), c["skipped"],
              (", failed: " + ", ".join("%s (%s)" % kv for kv in c["failed"].items())) if c["failed"] else ""))
        print("  %.1f MB, %.1fs" % (s["bytes"] / 1e6, s["seconds"]))
        # the 2D map: the compass image and its world rectangle (minimap_export.py)
        try:
            mm = export_minimap(name, open_file(ff), iwd, out_dir / name)
            print("  minimap: %s" % (mm and {k: mm.get(k) for k in ("material", "image", "bounds", "png", "error")}))
        except Exception as err:
            print("  minimap FAILED: %s" % err)
        index["maps"][name] = {"triangles": s["triangles"], "props": s["props"],
                               "propModels": s["propModels"], "propModelsWithGeometry": s["propModelsWithGeometry"],
                               "propTrianglesLod0": s["propTrianglesLod0"], "propTrianglesLow": s["propTrianglesLow"],
                               "propFallback": sorted(s["propFallback"]),
                               "bounds": s["bounds"]}
        index["maps"] = dict(sorted(index["maps"].items()))
        index_file.write_text(json.dumps(index, indent=1), encoding="utf-8", newline="\n")   # after every map
    if _FX_MODELS[0]:
        _FX_MODELS[0](_map_fx_models(out_dir))
    print("registry assets/maps/usermaps.js: %s" % registry_line(write_registry(out_dir)))
    tex_bytes = sum(p.stat().st_size for p in (out_dir / "_textures").glob("*.webp"))
    print("textures: %d files, %.1f MB (shared)" % (len(list((out_dir / "_textures").glob("*.webp"))), tex_bytes / 1e6))
    if textures.resized:
        print("textures written again at another size (the limits changed): %d" % len(textures.resized))
    if failed:
        print("FAILED: " + ", ".join(failed))
        return 1
    return 0


def registry_line(names):
    """what the export says about the usermaps' registry (minimap_export.write_registry)"""
    if names is None:
        return "not written (--out is not the project's maps3d)"
    return ", ".join(names) or "no usermaps"


def refresh_manifest():
    """maps3d/manifest.json after every export (sizes + hashes: the 3D view's cache-busting and the check of
    the deployed site, tools/check_deploy.py) - only for the project's own maps3d/"""
    sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
    from check_deploy import DATA, write_manifest
    out = next((sys.argv[i + 1] for i, a in enumerate(sys.argv[:-1]) if a == "--out"), None)
    if out is None or Path(out).resolve() == DATA.resolve():
        write_manifest()


if __name__ == "__main__":
    rc = main()
    refresh_manifest()
    sys.exit(rc)
