"""The 2D map of a map: the compass image and the world rectangle it covers, as the game sets them up.

The game (maps/mp/_compass.gsc setupMiniMap, called by the map's script maps/mp/<map>.gsc) takes the two
"minimap_corner" entities of the map entity string, finds the north-west and south-east corners with the
map's north (worldspawn "northyaw", default 0 = +x: g_spawn_mp.cpp), widens the rectangle to the aspect
ratio scr_RequiredMapAspectratio (1, set by maps/mp/_load.gsc) and sends "<material> x1 y1 x2 y2" as config
string 823 - the rectangle the viewer reads from a demo. Without a demo the viewer needs the same
rectangle from here.

Outputs:
    maps3d/<map>/minimap.json   {material, image, bounds [x1, y1, x2, y2], corners, northYaw, display}
    assets/maps/<map>.png       the compass image, turned into the 2D view's orientation (compass_turns), for maps
                                the hand-written registry (assets/maps/maps.js) does not have
    assets/maps/usermaps.js     the registry of those maps (generated: C4.define module adding them to
                                C4.maps.MAPS)
"""
import json
import math
import re
from pathlib import Path

from cod4ff.geometry import parse_entities
from cod4ff.imageexport import iwi_surfaces, decode_surface
from parser_hooks import clip_map, rawfile

ASPECT = 1.0                                   # scr_RequiredMapAspectratio (maps/mp/_load.gsc)
PROJECT = Path(__file__).resolve().parents[2]
ASSETS = PROJECT / "assets" / "maps"


def own_data(out_dir):
    """is this output folder the project's own maps3d/ ? Only then the export writes into the site's assets/maps/
    (the usermaps' images and registry): an export into another folder (--out) holds that folder's maps only"""
    return Path(out_dir).resolve() == (PROJECT / "maps3d").resolve()


def entity_string(res):
    """the map entity string (MapEnts) of an opened map zone: the clip map's, as the parser's pass read it"""
    cm = clip_map(res)
    return (cm["entityString"] or b"").decode("latin-1") if cm else None


def setup_minimap(corners, north_yaw=0.0, aspect=ASPECT):
    """maps/mp/_compass.gsc setupMiniMap: two corner origins -> [north-west x, y, south-east x, y]"""
    dot = lambda a, b: a[0] * b[0] + a[1] * b[1]
    c0, c1 = (corners[0][0], corners[0][1]), (corners[1][0], corners[1][1])
    diff = (c1[0] - c0[0], c1[1] - c0[1])
    y = math.radians(north_yaw)
    north = (math.cos(y), math.sin(y))
    west = (-north[1], north[0])
    if dot(diff, west) > 0:
        if dot(diff, north) > 0:
            nw, se = c1, c0
        else:
            k = dot(diff, north)
            nw = (c1[0] - north[0] * k, c1[1] - north[1] * k)
            se = (c0[0] + north[0] * k, c0[1] + north[1] * k)
    else:
        if dot(diff, north) > 0:
            k = dot(diff, north)
            nw = (c0[0] + north[0] * k, c0[1] + north[1] * k)
            se = (c1[0] - north[0] * k, c1[1] - north[1] * k)
        else:
            nw, se = c0, c1
    if aspect > 0:
        d = (nw[0] - se[0], nw[1] - se[1])
        north_part, west_part = dot(d, north), dot(d, west)
        ratio = west_part / north_part
        if ratio < aspect:
            add = (west[0] * west_part * (aspect / ratio - 1) * 0.5, west[1] * west_part * (aspect / ratio - 1) * 0.5)
        else:
            add = (north[0] * north_part * (ratio / aspect - 1) * 0.5, north[1] * north_part * (ratio / aspect - 1) * 0.5)
        nw = (nw[0] + add[0], nw[1] + add[1])
        se = (se[0] - add[0], se[1] - add[1])
    return [round(v, 2) for v in (nw[0], nw[1], se[0], se[1])]


def minimap_material(res, name):
    """the material the map script hands to setupMiniMap, else the usual compass_map_<map>"""
    gsc = rawfile(res, "maps/mp/%s.gsc" % name) or ""
    m = re.search(r'setupMiniMap\s*\(\s*"([^"]+)"', gsc)
    return m.group(1) if m else "compass_map_" + name


def find_image(iwd, material, name):
    """the compass image: the material's own name, compass_map_<map>, or the one compass image of the
    map's .iwd -> (image name, iwi bytes) or (None, None)"""
    for img in (material, "compass_map_" + name):
        data = iwd.read("images/%s.iwi" % img)
        if data is not None:
            return img, data
    own = [p for p in iwd._entries if p.startswith("images/compass") and name[3:] in p]
    if len(own) == 1:
        img = own[0][len("images/"):-len(".iwi")]
        return img, iwd.read(own[0])
    return None, None


def compass_turns(north_yaw):
    """The quarter turns clockwise that bring the game's compass image into the 2D view's orientation -> (0..3, exact).
    The game draws the image with its top towards the map's north, north = (cos northyaw, sin northyaw), east =
    (north.y, -north.x) (cg_compass.cpp CG_CompassDrawPlayerMap: texture u along east, v along south; g_spawn_mp.cpp: no
    "northyaw" key = 0 = +x). The 2D view, the HUD's minimap and the ground plane place the PNG axis-aligned with its top at
    max y (js/c4/ui/map/renderer.js drawRaster), i.e. with north = +y. So PNG = image turned clockwise by (90 - northyaw)
    degrees: once for the usual northyaw 0 (the hand-made PNGs of the stock maps are just that), not at all for northyaw 90
    (mp_bog, mp_creek, mp_killhouse). exact: False for a northyaw that is no multiple of 90 - the rectangle is then not
    axis-aligned in the world and the nearest quarter turn is only the best an axis-aligned image can do."""
    q = (90.0 - north_yaw) / 90.0
    return int(round(q)) % 4, abs(q - round(q)) < 1e-3


def compass_image(data, north_yaw=0.0, max_size=1024):
    """the compass image (.iwi bytes) as the PNG the viewer expects: RGBA, at most max_size, turned by compass_turns"""
    from PIL import Image
    fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
    pic = decode_surface(fmt, w, h, surfaces[0]).convert("RGBA")
    if max(pic.size) > max_size:
        pic = pic.resize((max_size, max_size), Image.LANCZOS)
    turns = compass_turns(north_yaw)[0]
    # (Pillow's ROTATE_90 turns counter-clockwise: ROTATE_270 is one quarter turn clockwise)
    return pic.transpose((None, Image.ROTATE_270, Image.ROTATE_180, Image.ROTATE_90)[turns]) if turns else pic


def display_name(name):
    """mp_marketcenter -> Marketcenter (usermaps carry no localized name)"""
    return " ".join(w.capitalize() for w in name[3:].split("_")) if name.startswith("mp_") else name


def registry_keys():
    """map names (and aliases) of the hand-written registry assets/maps/maps.js"""
    text = (ASSETS / "maps.js").read_text(encoding="utf-8")
    return set(re.findall(r"^\s*(mp_\w+)\s*:", text, re.M)) | set(re.findall(r"(mp_\w+)\s*:\s*'mp_", text))


def export_minimap(name, res, iwd, map_dir):
    """minimap.json for the map (res: its zone opened, parser_hooks.open_file), and the compass image as
    assets/maps/<map>.png when the registry lacks the map -> the minimap record or None (no corners)"""
    text = entity_string(res)
    if not text:
        return None
    ents = parse_entities(text)
    ws = next((e for e in ents if e.get("classname") == "worldspawn"), {})
    corners = [[float(v) for v in e["origin"].split()] for e in ents if e.get("targetname") == "minimap_corner" and "origin" in e]
    north_yaw = float(ws.get("northyaw") or 0)
    rec = {"material": minimap_material(res, name), "northYaw": north_yaw, "corners": corners,
           "display": display_name(name), "note": "maps/mp/_compass.gsc setupMiniMap from the entity string (tools/export/minimap_export.py)"}
    if len(corners) != 2:
        rec["bounds"] = None
        rec["error"] = "%d minimap_corner entities (the game needs 2)" % len(corners)
    else:
        rec["bounds"] = setup_minimap(corners, north_yaw)
    img, data = find_image(iwd, rec["material"], name)
    rec["image"] = img
    if name not in registry_keys() and data is not None:
        # (turned into the 2D view's orientation: saved as the game's image is, the map lay a quarter turn off under the
        # players - mp_coastal, mp_manorhouse, mp_marketcenter)
        pic = compass_image(data, north_yaw)
        turns, exact = compass_turns(north_yaw)
        if own_data(Path(map_dir).parent):
            ASSETS.mkdir(parents=True, exist_ok=True)
            pic.save(ASSETS / (name + ".png"), optimize=True)
        rec["png"] = "assets/maps/%s.png" % name
        rec["imageTurn"] = turns                 # quarter turns clockwise against the game's image
        if not exact:
            rec["warning"] = "northyaw %g is no multiple of 90: the image is turned to the nearest quarter" % north_yaw
        rec["size"] = list(pic.size)
    (Path(map_dir) / "minimap.json").write_text(json.dumps(rec, indent=1), encoding="utf-8", newline="\n")
    return rec


def write_registry(out_dir):
    """assets/maps/usermaps.js: every exported map with a minimap.json and an image that the hand-written
    registry does not have (the usermaps) -> list of names; None, and nothing written, when out_dir is not the
    project's own maps3d/ (own_data)"""
    if not own_data(out_dir):
        return None
    known = registry_keys()
    entries = {}
    for f in sorted(Path(out_dir).glob("mp_*/minimap.json")):
        name = f.parent.name
        rec = json.loads(f.read_text(encoding="utf-8"))
        if name in known or not rec.get("png") or not (ASSETS / (name + ".png")).exists():
            continue
        entries[name] = {"display": rec["display"], "image": name + ".png", "bounds": rec["bounds"], "usermap": True}
    lines = ["/* GENERATED by tools/export/export_maps.py (minimap_export.py) - do not edit; the hand-written",
             " * registry is maps.js. The usermaps the export found (C:/<game>/usermaps/<map>/) that maps.js does not",
             " * have: display name from the map name, the compass image from the map's .iwd, bounds = the rectangle",
             " * of the map's setupMiniMap (minimap_corner entities, northyaw, aspect ratio 1) - what config string",
             " * 823 of a demo of the map holds. */",
             "C4.define('usermaps', function (C4) {",
             "  'use strict';",
             "  Object.assign(C4.maps.MAPS, " + json.dumps(entries, indent=2).replace("\n", "\n  ") + ");",
             "});", ""]
    (ASSETS / "usermaps.js").write_text("\n".join(lines), encoding="utf-8", newline="\n")
    return sorted(entries)
