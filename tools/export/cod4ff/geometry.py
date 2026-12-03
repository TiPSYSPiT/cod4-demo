"""Map geometry export (--geometry): render world, collision, entities and a preview.

Per map (<out>/<map>/):
    meta.json        map info, bounds, counts, file sizes, stream offsets, preview mapping
    world.bin/.json  GfxWorld render geometry: positions (float32 xyz), colors
                     (uint8 RGBA) and indices (uint32), grouped by material;
                     the sky is left out, decals are marked; static model
                     instances (name + placement, no geometry)
    collision.bin/.json  clipMap_t: brushes (convex volumes, triangulated) and
                     collision triangles (terrain / patches), grouped by contents
    entities.json    map_ents: spawns, objectives and all other entities
    preview.png      top-down view, height as grayscale, spawns as colored dots

Coordinates are CoD world units (inches), right-handed, +Z up, unchanged.
"""

import array
import json
import math
import re
import struct
import sys

from .blockwalk import asset_name
from .clipmap import BRUSH_SIDE_SIZE, BRUSH_SIZE, DMATERIAL_SIZE, PLANE_SIZE, submodel_brushes
from .gfxworld import SMODEL_DRAW_INST_SIZE, SURFACE_SIZE, VERTEX_SIZE, GeometryError
from .zone import is_block_reference

LITTLE = sys.byteorder == "little"

PREVIEW_SIZE = 1024             # longest side in pixels

# contents flags (bit meanings checked against the brush materials of mp_strike:
# 0x10000 only on clip_player, 0x800 on sky_*, 0x1000000 on mantle_*, ...)
CONTENTS_SOLID = 0x1
CONTENTS_GLASS = 0x10
CONTENTS_WATER = 0x20
CONTENTS_MISSILECLIP = 0x80
CONTENTS_SKY = 0x800
CONTENTS_CLIPSHOT = 0x2000
CONTENTS_PLAYERCLIP = 0x10000
CONTENTS_MANTLE = 0x1000000

# collision classes in output order: (name, test)
COLLISION_CLASSES = (
    ("solid", lambda c: c & CONTENTS_SOLID),
    ("glass", lambda c: c & CONTENTS_GLASS),
    ("playerclip", lambda c: c & CONTENTS_PLAYERCLIP),
    ("weaponclip", lambda c: c & (CONTENTS_MISSILECLIP | CONTENTS_CLIPSHOT)),
    ("water", lambda c: c & CONTENTS_WATER),
    ("sky", lambda c: c & CONTENTS_SKY),
    ("mantle", lambda c: c & CONTENTS_MANTLE),
    ("nonsolid", lambda c: True),           # portals, hints: no collision
)
# brushes of brush entities ("model" "*k"): by entity, not by contents
SUBMODEL_CLASSES = ("trigger", "brushmodel")

SPAWN_COLORS = {                # game mode -> RGB for preview.png
    "dm": (235, 64, 52), "tdm": (52, 120, 235), "sd": (255, 166, 0), "dom": (60, 200, 80),
    "sab": (215, 80, 215), "ctf": (0, 210, 210), "koth": (240, 230, 60),
    "intermission": (255, 255, 255), "other": (160, 160, 160),
}
OBJECTIVE_TARGETNAMES = re.compile(
    r"^(flag_primary|flag_secondary|flag_descriptor|bombzone|bombtrigger|sd_bomb.*|sab_bomb.*|"
    r"hq_hardpoint|radiotrigger|ctf_.*|koth_.*)$")


# --------------------------------------------------------------------------
# Entities
# --------------------------------------------------------------------------

_ENT_RE = re.compile(r"\{([^{}]*)\}")
_KV_RE = re.compile(r'"([^"]*)"\s+"([^"]*)"')


def _floats(text, n):
    try:
        v = [float(x) for x in text.split()]
    except ValueError:
        return None
    return v if len(v) == n else None


def parse_entities(text):
    """Entity string -> list of {key: value} dicts in file order."""
    return [dict(_KV_RE.findall(block)) for block in _ENT_RE.findall(text)]


def classify_entities(ents):
    """Sort the entities into spawns, objectives and others."""
    out = {"spawns": [], "objectives": [], "other": []}
    for i, kv in enumerate(ents):
        cls = kv.get("classname", "")
        e = {"index": i, "classname": cls}
        if "origin" in kv:
            e["origin"] = _floats(kv["origin"], 3)
        if "angles" in kv:
            e["angles"] = _floats(kv["angles"], 3)
        e["keys"] = kv
        m = re.match(r"^mp_([a-z]+)_spawn(?:_([a-z]+))?(?:_(start))?$", cls)
        if m:
            e["mode"] = m.group(1)
            e["team"] = m.group(2)
            e["start"] = bool(m.group(3))
            out["spawns"].append(e)
        elif cls in ("mp_global_intermission", "info_player_start"):
            e["mode"] = "intermission" if cls == "mp_global_intermission" else "other"
            e["team"] = None
            e["start"] = False
            out["spawns"].append(e)
        elif "script_gameobjectname" in kv or OBJECTIVE_TARGETNAMES.match(kv.get("targetname", "")):
            out["objectives"].append(e)
        else:
            out["other"].append(e)
    return out


# --------------------------------------------------------------------------
# Render world
# --------------------------------------------------------------------------

def _material_names(zone, gw, refs, strings, slots):
    """Surface material references -> names.

    A surface's material is a reference to the pointer field that loaded it:
    &materialMemory[i].material, an array the GfxWorld loaded before its
    surfaces. The sequential parser placed every such field, so the reference
    is looked up (blockwalk.asset_name).
    """
    result = {}
    for v in set(refs):
        name = asset_name(v, strings, slots) if is_block_reference(v) else None
        if name:
            result[v] = name
    return result


def _static_model_names(zone, gw, strings, slots):
    """XModel name per static model instance (None if unknown).

    The model pointer is one of: inline (the model is loaded right there: the
    GfxWorld reader's name), a reference to an asset list entry, or a
    reference to the model field of an earlier instance that loaded the model
    inline - a target the sequential parser placed (blockwalk.asset_name). A
    model of another zone (a ',name' placeholder) is named without the comma.
    """
    D, count = gw["smodelDrawInsts"], gw["smodelCount"]
    names = []
    for i in range(count if D is not None else 0):
        f = D + i * SMODEL_DRAW_INST_SIZE + 0x38
        if f in gw["inlineModels"]:
            names.append(gw["inlineModels"][f])
        else:
            name = asset_name(struct.unpack_from("<I", zone, f)[0], strings, slots)
            names.append(name.lstrip(",") if name else None)
    return names


def build_world(zone, gw, strings, slots):
    """world.bin + world.json content and preview triangles. strings, slots: the reference
    lookup and the asset list names of the sequential pass (loader.walk_fastfile)."""
    u32 = lambda p: struct.unpack_from("<I", zone, p)[0]
    n_verts, n_surf = gw["vertexCount"], gw["surfaceCount"]
    V, S, I = gw["vertices"], gw["surfaces"], gw["indices"]
    mat_refs = [u32(S + i * SURFACE_SIZE + 16) for i in range(n_surf)]
    mat_names = _material_names(zone, gw, mat_refs, strings, slots)

    # sky: skyStartSurfs index sortedSurfIndex; all surfaces with the sky material(s)
    sky_refs = set()
    for k in range(gw["skySurfCount"] if gw["skyStartSurfs"] is not None else 0):
        start = u32(gw["skyStartSurfs"] + 4 * k)
        surf = struct.unpack_from("<H", zone, gw["sortedSurfIndex"] + 2 * start)[0]
        if surf < n_surf:
            sky_refs.add(mat_refs[surf])
    # decals: sortedSurfIndex = all static surfaces, then those that are no decal
    static, no_decal = gw["staticSurfaceCount"], gw["staticSurfaceCountNoDecal"]
    if gw["sortedSurfIndex"] is not None:
        not_decal = set(struct.unpack_from("<%dH" % no_decal, zone, gw["sortedSurfIndex"] + 2 * static))
        is_decal = lambda i: i < static and i not in not_decal
    else:
        is_decal = lambda i: gw["decalSurfs"][0] <= i < gw["decalSurfs"][1]

    # positions and colors (GfxColor is a D3DCOLOR: bytes B, G, R, A)
    pos = bytearray(12 * n_verts)
    col = bytearray(4 * n_verts)
    mv = memoryview(zone)
    for i in range(n_verts):
        o = V + i * VERTEX_SIZE
        pos[12 * i:12 * i + 12] = mv[o:o + 12]
        col[4 * i:4 * i + 4] = mv[o + 16:o + 20]
    bgra = bytes(col)
    col[0::4], col[2::4] = bgra[2::4], bgra[0::4]
    if not LITTLE:
        p = array.array("f", pos)
        p.byteswap()
        pos = bytearray(p.tobytes())

    # indices grouped by (decal, material); indices are relative to firstVertex
    groups = {}
    skipped_sky = 0
    for i in range(n_surf):
        s = S + i * SURFACE_SIZE
        if mat_refs[i] in sky_refs:
            skipped_sky += 1
            continue
        first_vertex, _, tri_count, base_index = struct.unpack_from("<iHHi", zone, s + 4)
        idx = struct.unpack_from("<%dH" % (3 * tri_count), zone, I + 2 * base_index)
        key = (is_decal(i), mat_names.get(mat_refs[i], "unknown_%08x" % mat_refs[i]))
        g = groups.setdefault(key, {"indices": array.array("I"), "surfaces": 0})
        g["indices"].extend(first_vertex + k for k in idx)
        g["surfaces"] += 1
    indices = array.array("I")
    group_list = []
    for (decal, name) in sorted(groups):
        g = groups[(decal, name)]
        group_list.append({"material": name, "decal": decal, "start": len(indices),
                           "count": len(g["indices"]), "surfaces": g["surfaces"]})
        indices.extend(g["indices"])
    if max(indices, default=0) >= n_verts:
        raise GeometryError("World index out of range")
    if not LITTLE:
        indices.byteswap()

    static_models = []
    D = gw["smodelDrawInsts"]
    model_names = _static_model_names(zone, gw, strings, slots)
    for i in range(gw["smodelCount"] if D is not None else 0):
        o = D + i * SMODEL_DRAW_INST_SIZE
        vals = struct.unpack_from("<13f", zone, o + 4)
        static_models.append({"model": model_names[i], "origin": _round(vals[0:3]),
                              "axis": [_round(vals[3:6]), _round(vals[6:9]), _round(vals[9:12])],
                              "scale": round(vals[12], 5)})

    data = bytes(pos) + bytes(col) + indices.tobytes()
    layout = {
        "position": {"offset": 0, "length": len(pos), "type": "float32", "itemSize": 3,
                     "count": n_verts},
        "color": {"offset": len(pos), "length": len(col), "type": "uint8", "itemSize": 4,
                  "count": n_verts, "normalized": True},
        "index": {"offset": len(pos) + len(col), "length": 4 * len(indices), "type": "uint32",
                  "count": len(indices)},
    }
    info = {"file": "world.bin", "byteLength": len(data), "littleEndian": True,
            "attributes": layout, "vertexCount": n_verts, "triangleCount": len(indices) // 3,
            "surfaceCount": n_surf, "skySurfacesOmitted": skipped_sky,
            "materialCount": len(set(g["material"] for g in group_list)),
            "groups": group_list, "staticModels": static_models,
            "bounds": {"mins": list(gw["mins"]), "maxs": list(gw["maxs"])}}
    return data, info, (pos, indices, [g for g in group_list if not g["decal"]])


def _round(v, n=3):
    return [round(x, n) for x in v]


# --------------------------------------------------------------------------
# Collision
# --------------------------------------------------------------------------

def _clip(poly, n, d, eps=0.01):
    """Keep the part of poly with n.p <= d (Sutherland-Hodgman)."""
    out = []
    count = len(poly)
    for k in range(count):
        a, b = poly[k], poly[(k + 1) % count]
        da = n[0] * a[0] + n[1] * a[1] + n[2] * a[2] - d
        db = n[0] * b[0] + n[1] * b[1] + n[2] * b[2] - d
        if da <= eps:
            out.append(a)
        if (da < -eps and db > eps) or (da > eps and db < -eps):
            t = da / (da - db)
            out.append((a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1]), a[2] + t * (b[2] - a[2])))
    return out


def brush_faces(mins, maxs, planes):
    """Polygons of the convex brush given by its box and extra planes (n, d) with n.p <= d.

    Each polygon is counter-clockwise seen from outside.
    """
    all_planes = [((1.0, 0.0, 0.0), maxs[0]), ((-1.0, 0.0, 0.0), -mins[0]),
                  ((0.0, 1.0, 0.0), maxs[1]), ((0.0, -1.0, 0.0), -mins[1]),
                  ((0.0, 0.0, 1.0), maxs[2]), ((0.0, 0.0, -1.0), -mins[2])]
    for n, d in planes:
        length = math.sqrt(n[0] * n[0] + n[1] * n[1] + n[2] * n[2])
        if length < 1e-6:
            continue
        n = (n[0] / length, n[1] / length, n[2] / length)
        d /= length
        if any(abs(d - d2) < 0.01 and n[0] * m[0] + n[1] * m[1] + n[2] * m[2] > 0.99999
               for m, d2 in all_planes):
            continue                            # same plane as one we already have
        all_planes.append((n, d))
    size = max(maxs[i] - mins[i] for i in range(3)) * 2 + 16
    faces = []
    for i, (n, d) in enumerate(all_planes):
        # two axes u, v with u x v = n; start with a big square on the plane
        a = (1.0, 0.0, 0.0) if abs(n[0]) < 0.9 else (0.0, 1.0, 0.0)
        u = (a[1] * n[2] - a[2] * n[1], a[2] * n[0] - a[0] * n[2], a[0] * n[1] - a[1] * n[0])
        ul = math.sqrt(u[0] * u[0] + u[1] * u[1] + u[2] * u[2])
        u = (u[0] / ul, u[1] / ul, u[2] / ul)
        v = (n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0])
        c = ((mins[0] + maxs[0]) / 2, (mins[1] + maxs[1]) / 2, (mins[2] + maxs[2]) / 2)
        dist = n[0] * c[0] + n[1] * c[1] + n[2] * c[2] - d
        c = (c[0] - n[0] * dist, c[1] - n[1] * dist, c[2] - n[2] * dist)
        poly = [tuple(c[k] + su * size * u[k] + sv * size * v[k] for k in range(3))
                for su, sv in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for j, (m, d2) in enumerate(all_planes):
            if j != i:
                poly = _clip(poly, m, d2)
                if len(poly) < 3:
                    break
        if len(poly) >= 3:
            faces.append(poly)
    return faces


def angles_to_matrix(angles):
    """(pitch, yaw, roll) in degrees -> 3x3 rotation (columns = forward, left, up)."""
    p, y, r = (math.radians(a) for a in angles)
    cp, sp, cy, sy, cr, sr = math.cos(p), math.sin(p), math.cos(y), math.sin(y), math.cos(r), math.sin(r)
    # Rz(yaw) * Ry(pitch) * Rx(roll); positive pitch looks down
    return ((cy * cp, cy * sp * sr - sy * cr, cy * sp * cr + sy * sr),
            (sy * cp, sy * sp * sr + cy * cr, sy * sp * cr - cy * sr),
            (-sp, cp * sr, cp * cr))


def build_collision(zone, cm, entities, blocks):
    """collision.bin + collision.json content.

    entities: the parsed entity list; brush entities ("model" "*k") place the
    brushes of submodel k (stored relative to the entity origin).
    blocks: the blockwalk.BlockMap of the sequential pass. A brush's sides are a
    pointer into the clip map's brush side array, a side's plane a pointer into
    the plane array the GfxWorld loaded (database/db_load.cpp Load_cbrush_t /
    Load_cbrushside_t: DB_ConvertOffsetToPointer): where each points in the zone
    is where the parser placed that array.
    """
    u32 = lambda p: struct.unpack_from("<I", zone, p)[0]
    counts = cm["counts"]
    B, SIDES, M = cm["brushes"], cm["brushSides"], cm["materials"]
    planes = cm["planesOffset"]                 # stream offset of the plane array (GfxWorld)

    def side_planes(i):
        b = B + i * BRUSH_SIZE
        numsides = u32(b + 28)
        if numsides == 0:
            return []
        o = blocks.zone_offset(u32(b + 32))
        if o is None or SIDES is None or (o - SIDES) % BRUSH_SIDE_SIZE:
            raise GeometryError("Brush %d: unexpected sides pointer" % i)
        first = (o - SIDES) // BRUSH_SIDE_SIZE
        if not 0 <= first or first + numsides > counts["brushSides"]:
            raise GeometryError("Brush %d: sides out of range" % i)
        result = []
        for k in range(first, first + numsides):
            p = blocks.zone_offset(u32(SIDES + k * BRUSH_SIDE_SIZE))
            if p is None or (p - planes) % PLANE_SIZE or not 0 <= (p - planes) // PLANE_SIZE < counts["planes"]:
                raise GeometryError("Brush side %d: unexpected plane pointer" % k)
            nx, ny, nz, d = struct.unpack_from("<4f", zone, p)
            result.append(((nx, ny, nz), d))
        return result

    # submodels: brush index -> (class, rotation, origin)
    placement = {}
    submodels = []
    by_model = {}
    for e in entities:
        m = re.match(r"^\*(\d+)$", e.get("model", ""))
        if m:
            by_model.setdefault(int(m.group(1)), e)
    for k in range(1, counts["subModels"]):
        brushes = submodel_brushes(zone, cm, k)
        e = by_model.get(k)
        entry = {"model": "*%d" % k, "classname": e.get("classname") if e else None,
                 "brushes": len(brushes) if brushes is not None else None}
        if brushes is None:
            entry["error"] = "brush list not found"
        else:
            cls = "trigger" if e and e.get("classname", "").startswith("trigger_") else "brushmodel"
            origin = (e and _floats(e.get("origin", ""), 3)) or [0.0, 0.0, 0.0]
            angles = (e and _floats(e.get("angles", ""), 3)) or [0.0, 0.0, 0.0]
            rot = angles_to_matrix(angles) if any(angles) else None
            entry.update({"group": cls, "origin": origin, "angles": angles, "placed": e is not None})
            for bi in brushes:
                placement[bi] = (cls, rot, origin)
        submodels.append(entry)

    per_class = {name: {"positions": array.array("f"), "indices": array.array("I"), "brushes": 0,
                        "contents": set(), "degenerate": 0}
                 for name in [n for n, _ in COLLISION_CLASSES] + list(SUBMODEL_CLASSES)}
    for i in range(counts["brushes"]):
        b = B + i * BRUSH_SIZE
        mins = struct.unpack_from("<3f", zone, b)
        contents = u32(b + 12)
        maxs = struct.unpack_from("<3f", zone, b + 16)
        place = placement.get(i)
        if place:
            cls = place[0]
        else:
            cls = next(name for name, test in COLLISION_CLASSES if test(contents))
        target = per_class[cls]
        faces = brush_faces(mins, maxs, side_planes(i))
        if place:
            faces = [[_transform(p, place[1], place[2]) for p in poly] for poly in faces]
        target["brushes"] += 1
        target["contents"].add(contents)
        if len(faces) < 4:
            target["degenerate"] += 1
            continue
        _add_polygons(target, faces)

    # collision triangles (terrain, curved patches)
    terrain = {"positions": array.array("f"), "indices": array.array("I"), "brushes": 0,
               "contents": set(), "degenerate": 0}
    if cm["verts"] is not None and cm["triIndices"] is not None:
        terrain["positions"].frombytes(bytes(zone[cm["verts"]:cm["verts"] + 12 * counts["verts"]]))
        tri = struct.unpack_from("<%dH" % (3 * counts["tris"]), zone, cm["triIndices"])
        if max(tri, default=0) >= counts["verts"]:
            raise GeometryError("Collision triangle index out of range")
        terrain["indices"].extend(tri)
        if not LITTLE:
            terrain["positions"].byteswap()

    positions, indices = array.array("f"), array.array("I")
    groups = []
    names = [n for n, _ in COLLISION_CLASSES] + list(SUBMODEL_CLASSES)
    for name, part in [(n, per_class[n]) for n in names] + [("terrain", terrain)]:
        if not part["indices"] and not part["brushes"]:
            continue
        base = len(positions) // 3
        groups.append({"name": name, "start": len(indices), "count": len(part["indices"]),
                       "brushes": part["brushes"], "degenerateBrushes": part["degenerate"],
                       "contents": ["0x%08X" % c for c in sorted(part["contents"])]})
        positions.extend(part["positions"])
        indices.extend(k + base for k in part["indices"])
    if not LITTLE:
        positions.byteswap()
        indices.byteswap()
    pos_bytes, idx_bytes = positions.tobytes(), indices.tobytes()
    materials = [bytes(zone[M + i * DMATERIAL_SIZE:M + i * DMATERIAL_SIZE + 64]).split(b"\0", 1)[0]
                 .decode("latin-1") for i in range(counts["materials"] if M is not None else 0)]
    info = {"file": "collision.bin", "byteLength": len(pos_bytes) + len(idx_bytes), "littleEndian": True,
            "attributes": {
                "position": {"offset": 0, "length": len(pos_bytes), "type": "float32", "itemSize": 3,
                             "count": len(positions) // 3},
                "index": {"offset": len(pos_bytes), "length": len(idx_bytes), "type": "uint32",
                          "count": len(indices)}},
            "vertexCount": len(positions) // 3, "triangleCount": len(indices) // 3,
            "brushCount": counts["brushes"], "collisionTriangles": counts["tris"],
            "groups": groups, "submodels": submodels, "materials": sorted(set(materials)),
            "note": "brushes are convex volumes (box + extra planes), triangulated; "
                    "'terrain' holds the clipmap collision triangles. World brush groups come "
                    "from the contents flags (solid 0x1, glass 0x10, water 0x20, missile/shot "
                    "clip 0x80/0x2000, sky 0x800, playerclip 0x10000, mantle 0x1000000); "
                    "brushes of brush entities (model \"*k\") are moved to the entity origin "
                    "and grouped as 'trigger' (trigger_*) or 'brushmodel'."}
    return pos_bytes + idx_bytes, info


def _transform(p, rot, origin):
    if rot is not None:
        p = (rot[0][0] * p[0] + rot[0][1] * p[1] + rot[0][2] * p[2],
             rot[1][0] * p[0] + rot[1][1] * p[1] + rot[1][2] * p[2],
             rot[2][0] * p[0] + rot[2][1] * p[1] + rot[2][2] * p[2])
    return (p[0] + origin[0], p[1] + origin[1], p[2] + origin[2])


def _add_polygons(target, faces):
    pos, idx = target["positions"], target["indices"]
    seen = {}
    for poly in faces:
        ids = []
        for p in poly:
            key = (round(p[0], 2), round(p[1], 2), round(p[2], 2))
            k = seen.get(key)
            if k is None:
                k = seen[key] = len(pos) // 3
                pos.extend(key)
            if not ids or ids[-1] != k:
                ids.append(k)
        if len(ids) > 1 and ids[0] == ids[-1]:
            ids.pop()
        for t in range(1, len(ids) - 1):
            idx.extend((ids[0], ids[t], ids[t + 1]))


# --------------------------------------------------------------------------
# Preview
# --------------------------------------------------------------------------

def preview_area(classified, world_bounds):
    """World XY rectangle for the preview: minimap corners, else the spawns, else the world."""
    corners = [e["origin"] for e in classified["other"]
               if e["keys"].get("targetname") == "minimap_corner" and e.get("origin")]
    if len(corners) >= 2:
        xs, ys = [c[0] for c in corners], [c[1] for c in corners]
        source, margin = "minimap_corner", 0.05
    else:
        pts = [e["origin"] for e in classified["spawns"] if e.get("origin")]
        if len(pts) >= 2:
            xs, ys = [p[0] for p in pts], [p[1] for p in pts]
            source, margin = "spawns", 0.25
        else:
            xs = [world_bounds[0][0], world_bounds[1][0]]
            ys = [world_bounds[0][1], world_bounds[1][1]]
            source, margin = "world bounds", 0.0
    w, h = max(xs) - min(xs), max(ys) - min(ys)
    pad = max(w, h) * margin
    return (min(xs) - pad, min(ys) - pad, max(xs) + pad, max(ys) + pad), source


def render_preview(pos, indices, groups, area, classified):
    """Top-down height map (highest surface per pixel) with spawn dots. Returns (PNG bytes, info)."""
    from PIL import Image, ImageDraw
    import io
    x0, y0, x1, y1 = area
    scale = PREVIEW_SIZE / max(x1 - x0, y1 - y0)
    width, height = max(1, round((x1 - x0) * scale)), max(1, round((y1 - y0) * scale))
    zbuf = [-1e30] * (width * height)
    xyz = array.array("f")
    xyz.frombytes(bytes(pos))
    if not LITTLE:
        xyz.byteswap()
    # vertices in pixel space (y down = north up)
    px = [(xyz[3 * k] - x0) * scale for k in range(len(xyz) // 3)]
    py = [(y1 - xyz[3 * k + 1]) * scale for k in range(len(xyz) // 3)]
    pz = xyz[2::3]
    for g in groups:
        for t in range(g["start"], g["start"] + g["count"], 3):
            a, b, c = indices[t], indices[t + 1], indices[t + 2]
            _raster(zbuf, width, height, px[a], py[a], pz[a], px[b], py[b], pz[b], px[c], py[c], pz[c])
    filled = sorted(z for z in zbuf if z > -1e29)
    img = Image.new("RGB", (width, height), (0, 0, 0))
    lo = hi = 0.0
    if filled:
        lo, hi = filled[len(filled) // 50], filled[-1 - len(filled) // 50]
        span = max(hi - lo, 1.0)
        img.putdata([(0, 0, 0) if z <= -1e29 else (v, v, v) for z in zbuf
                     for v in (int(40 + 215 * min(max((z - lo) / span, 0.0), 1.0)),)])
    draw = ImageDraw.Draw(img)
    modes = set()
    for e in classified["spawns"]:
        if not e.get("origin"):
            continue
        mode = e["mode"] if e["mode"] in SPAWN_COLORS else "other"
        modes.add(mode)
        x, y = (e["origin"][0] - x0) * scale, (y1 - e["origin"][1]) * scale
        r = 4 if e["start"] else 3
        draw.ellipse((x - r, y - r, x + r, y + r), fill=SPAWN_COLORS[mode], outline=(0, 0, 0))
    # legend
    modes = [m for m in SPAWN_COLORS if m in modes]
    for k, mode in enumerate(modes):
        y = 8 + 14 * k
        draw.rectangle((8, y, 18, y + 10), fill=SPAWN_COLORS[mode], outline=(0, 0, 0))
        draw.text((24, y - 1), mode, fill=(255, 255, 255))
    buf = io.BytesIO()
    img.save(buf, "PNG", optimize=True)
    info = {"file": "preview.png", "width": width, "height": height,
            "worldToPixel": {"x0": round(x0, 3), "y1": round(y1, 3), "scale": round(scale, 8),
                             "formula": "px = (x - x0) * scale, py = (y1 - y) * scale"},
            "area": {"mins": [round(x0, 1), round(y0, 1)], "maxs": [round(x1, 1), round(y1, 1)]},
            "heightRange": [round(lo, 1), round(hi, 1)],
            "legend": {m: "#%02x%02x%02x" % SPAWN_COLORS[m] for m in modes},
            "note": "gray = height of the highest render surface (dark = low, bright = high); "
                    "larger dots are start spawns"}
    return buf.getvalue(), info


def _raster(zbuf, width, height, ax, ay, az, bx, by, bz, cx, cy, cz):
    minx, maxx = int(min(ax, bx, cx)), int(max(ax, bx, cx))
    miny, maxy = int(min(ay, by, cy)), int(max(ay, by, cy))
    if maxx < 0 or maxy < 0 or minx >= width or miny >= height:
        return
    if minx == maxx and miny == maxy:           # smaller than a pixel
        k = miny * width + minx
        z = max(az, bz, cz)
        if z > zbuf[k]:
            zbuf[k] = z
        return
    area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if abs(area) < 1e-9:
        return
    minx, miny = max(minx, 0), max(miny, 0)
    maxx, maxy = min(maxx, width - 1), min(maxy, height - 1)
    inv = 1.0 / area
    for y in range(miny, maxy + 1):
        sy = y + 0.5
        row = y * width
        for x in range(minx, maxx + 1):
            sx = x + 0.5
            w0 = ((bx - sx) * (cy - sy) - (by - sy) * (cx - sx)) * inv
            w1 = ((cx - sx) * (ay - sy) - (cy - sy) * (ax - sx)) * inv
            w2 = 1.0 - w0 - w1
            if w0 >= -1e-6 and w1 >= -1e-6 and w2 >= -1e-6:
                z = w0 * az + w1 * bz + w2 * cz
                if z > zbuf[row + x]:
                    zbuf[row + x] = z


# --------------------------------------------------------------------------
# Entry point
# --------------------------------------------------------------------------

def export_map(data, map_name):
    """Extract the geometry of one map fast file.

    Returns {"files": {file name: bytes}, "summary": dict}. Raises
    GeometryError (or ZoneError) if the map data cannot be read.
    """
    from .loader import walk_fastfile
    walked = walk_fastfile(data)
    zone, strings, slots = walked["zone"], walked["strings"], walked["slots"]
    stop = walked["sequential"]["stoppedAt"]
    why = "" if stop is None else " (the fast file is read up to asset #%d, %s: %s)" % (stop["index"], stop["typeName"], stop["reason"])
    gw = next((r["world"] for r in walked["records"] if r["typeName"] == "gfxworld"), None)
    if gw is None:
        raise GeometryError("No GfxWorld" + why)
    gw_pos = gw["offset"]
    cm = next((r["clipMap"] for r in walked["records"] if r["typeName"] in ("clipmap", "clipmap_pvs")), None)
    if cm is None:
        raise GeometryError("No clipMap_t" + why)
    cm = dict(cm)
    cm_pos = cm["offset"]
    if cm["planes"] is None:
        cm["planesOffset"] = gw["planes"]       # shared with GfxWorld (same count)
        if cm["counts"]["planes"] != gw["planeCount"] or gw["planes"] is None:
            raise GeometryError("clipMap_t planes do not match GfxWorld planes")
    else:
        cm["planesOffset"] = cm["planes"]
        cm["planesRef"] = None
    next_asset = _next_asset_check(zone, cm["end"])

    world_bin, world_info, preview_geom = build_world(zone, gw, strings, slots)
    if cm["planesRef"] is None:
        raise GeometryError("clipMap_t with its own plane array is not supported yet")
    text = (cm["entityString"] or b"").decode("latin-1")
    ents = parse_entities(text)
    classified = classify_entities(ents)
    collision_bin, collision_info = build_collision(zone, cm, ents, walked["blocks"])
    entities = {"count": len(ents),
                "counts": {k: len(v) for k, v in classified.items()},
                "spawnCounts": _spawn_counts(classified["spawns"]),
                **classified}

    area, area_source = preview_area(classified, (gw["mins"], gw["maxs"]))
    png, preview_info = render_preview(*preview_geom, area, classified)
    preview_info["areaSource"] = area_source

    files = {
        "world.bin": world_bin,
        "world.json": _json(world_info),
        "collision.bin": collision_bin,
        "collision.json": _json(collision_info),
        "entities.json": _json(entities),
        "preview.png": png,
    }
    meta = {
        "map": map_name,
        "baseName": gw["baseName"],
        "coordinates": {"units": "CoD world units (1 unit = 1 inch)", "up": "+Z",
                        "handedness": "right-handed", "transformed": False},
        "bounds": {"world": {"mins": list(gw["mins"]), "maxs": list(gw["maxs"])},
                   "preview": preview_info["area"]},
        "counts": {"worldVertices": world_info["vertexCount"],
                   "worldTriangles": world_info["triangleCount"],
                   "worldSurfaces": world_info["surfaceCount"],
                   "materials": world_info["materialCount"],
                   "staticModels": len(world_info["staticModels"]),
                   "brushes": collision_info["brushCount"],
                   "collisionVertices": collision_info["vertexCount"],
                   "collisionTriangles": collision_info["triangleCount"],
                   "entities": len(ents), **{"entities_" + k: v for k, v in entities["counts"].items()}},
        "preview": preview_info,
        "stream": {"zoneSize": len(zone), "gfxworld": [_hex(gw_pos), _hex(gw["end"])],
                   "clipmap": [_hex(cm_pos), _hex(cm["end"])],
                   "mapEnts": _hex(cm.get("mapEnts", 0)), "nextAsset": next_asset},
    }
    meta["files"] = {name: len(content) for name, content in files.items()}
    files["meta.json"] = _json(meta)
    meta["files"]["meta.json"] = len(files["meta.json"])
    summary = {"map": map_name, "files": meta["files"], "counts": meta["counts"],
               "stream": meta["stream"]}
    return {"files": files, "summary": summary}


def _next_asset_check(zone, pos):
    """What follows the clipmap: usually the map's first rawfile (name, len, data pointer),
    sometimes a ',name' placeholder of an asset from another zone (all-zero struct)."""
    if pos + 12 > len(zone):
        return None
    name_ptr, length, data_ptr = struct.unpack_from("<3I", zone, pos)
    if name_ptr == 0xFFFFFFFF and data_ptr == 0xFFFFFFFF:
        end = zone.find(b"\0", pos + 12, pos + 268)
        if end > 0:
            return {"offset": _hex(pos), "rawfile": zone[pos + 12:end].decode("latin-1")}
    if name_ptr == 0xFFFFFFFF:
        comma = zone.find(b",", pos + 4, pos + 1024)
        end = zone.find(b"\0", comma, comma + 256) if comma > 0 else -1
        if end > comma > 0 and not any(zone[pos + 4:comma]):
            return {"offset": _hex(pos), "placeholder": zone[comma + 1:end].decode("latin-1")}
    return {"offset": _hex(pos)}


def _spawn_counts(spawns):
    counts = {}
    for e in spawns:
        counts[e["mode"]] = counts.get(e["mode"], 0) + 1
    return counts


def _hex(v):
    return "0x%X" % v


_NUMBER_LIST_RE = re.compile(r"\[\s*(-?[0-9.eE+-]+(?:,\s*-?[0-9.eE+-]+)*)\s*\]")


def _json(obj):
    """Indented JSON with lists of numbers on one line."""
    text = json.dumps(obj, indent=1, ensure_ascii=False)
    text = _NUMBER_LIST_RE.sub(lambda m: "[" + re.sub(r",\s+", ", ", m.group(1)) + "]", text)
    return (text + "\n").encode("utf-8")
