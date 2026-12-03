"""Static models (props) of a map: placements + real model geometry (cod4-demo).

props.bin (little endian, sections 4-byte aligned; offsets in props.json "sections"):
    instances  float32 x 14 per placement: model index, origin xyz, axis rows (forward xyz,
               left xyz, up xyz), scale  -  world = origin + scale * (x*forward + y*left + z*up)
    position   float32 x 3 per vertex (model space, CoD units, +Z up)
    normal     int8 x 4 per vertex (unit normal * 127, 4th byte padding)
    color      uint8 x 4 per vertex (RGBA: the vertex colour the model shaders multiply the colour map by)
    uv         float32 x 2 per vertex (D3D convention, v = 0 at the image top)
    index      uint16, triangles relative to the LOD's first vertex, counter-clockwise (WebGL)
    probe      uint8 per placement: the reflection probe of the placement (GfxStaticModelDrawInst)

props.json: materials [{name, texture, textureAlpha, color, alphaTest, blend, doubleSided}],
models [{name, count, mins, maxs, lods: [{lod, dist, vertexStart, vertexCount, indexStart,
indexCount, surfaces: [{indexStart, indexCount, material}]}], fallback: reason or absent}].
Exported LODs: LOD 0 and the model's last LOD (for the "low detail" option). A model without
geometry (data in another zone, parse error, too many vertices) has no lods and is drawn as a box.
"""

import array
import struct
from pathlib import Path

from xmodel import decode_surface, surface_colors, zone_handles, zone_models
from datafile import write_packed

STRIDE = 14


def _sections(parts):
    blob, out = bytearray(), {}
    for name, raw in parts:
        out[name] = {"offset": len(blob), "length": len(raw)}
        blob += raw
        blob += b"\0" * (-len(blob) % 4)
    return bytes(blob), out


def collision_triangles(zone, model, contents_mask=0x11):
    """The model's collision as triangles in model space (XModelCollSurf_s / XModelCollTri_s, what the
    game's traces hit: xmodel.cpp XModelTraceLine): each XModelCollTri_s holds its plane (n, d) and two
    barycentric planes svec, tvec (s = svec.p - svec.w, t = tvec.p - tvec.w); the corners are the points
    of the plane with (s, t) = (0, 0), (1, 0), (0, 1). Surfaces whose contents miss contents_mask
    (solid, glass) are left out -> [(x0, y0, z0, x1, ..., z2, surface type)]"""
    out = []
    for cs in model.get("collSurfs") or []:
        if cs["tris"] is None or not (cs["contents"] & contents_mask):
            continue
        surface = (cs["surfFlags"] >> 20) & 31                  # SURF_TYPEINDEX
        for k in range(cs["count"]):
            n0, n1, n2, d, s0, s1, s2, sw, t0, t1, t2, tw = struct.unpack_from("<12f", zone, cs["tris"] + 48 * k)
            det = n0 * (s1 * t2 - s2 * t1) - n1 * (s0 * t2 - s2 * t0) + n2 * (s0 * t1 - s1 * t0)
            if abs(det) < 1e-9:
                continue
            def solve(bs, bt):                                  # Cramer's rule: n.p = d, svec.p = sw + bs, tvec.p = tw + bt
                b0, b1, b2 = d, sw + bs, tw + bt
                x = (b0 * (s1 * t2 - s2 * t1) - n1 * (b1 * t2 - s2 * b2) + n2 * (b1 * t1 - s1 * b2)) / det
                y = (n0 * (b1 * t2 - s2 * b2) - b0 * (s0 * t2 - s2 * t0) + n2 * (s0 * b2 - b1 * t0)) / det
                z = (n0 * (s1 * b2 - b1 * t1) - n1 * (s0 * b2 - b1 * t0) + b0 * (s0 * t1 - s1 * t0)) / det
                return (x, y, z)
            out.append(solve(0, 0) + solve(1, 0) + solve(0, 1) + (surface,))
    return out


def export_prop_collision(map_dir, props, zone, by_name, extra=None):
    """props_coll.bin: the collision triangles of every prop model (collision_triangles, model space;
    float32 x 9 per triangle, then one uint8 surface type per triangle) and props.json "collision":
    {file, triangles, models: [[first triangle, count] or null per model]} - the viewer places them
    like the models for its bullet and debris traces. props is changed in place -> summary"""
    tris, ranges, without = [], [], 0
    for entry in props["models"]:
        m, mzone = by_name.get(entry["name"]), zone
        if m is None and extra and entry["name"] in extra["byName"]:
            m, mzone = extra["byName"][entry["name"]], extra["zone"]
        t = collision_triangles(mzone, m) if m is not None else []
        if not t:
            ranges.append(None)
            without += 1
            continue
        ranges.append([len(tris), len(t)])
        tris.extend(t)
    pos = array.array("f", [v for t in tris for v in t[:9]])
    surf = bytes(t[9] for t in tris)
    blob = pos.tobytes() + surf
    write_packed(Path(map_dir) / "props_coll.bin", blob)
    props["collision"] = {"file": "props_coll.bin", "triangles": len(tris), "models": ranges,
                          "layout": "float32 x 9 per triangle (model space), then uint8 surface type per triangle",
                          "note": "the models' collision surfaces (XModelCollSurf_s), solid and glass contents"}
    return {"triangles": len(tris), "models": len(ranges) - without, "without": without, "bytes": len(blob)}


# the zones the game loads before a map's (code_post_gfx_mp.ff, common_mp.ff): their materials by name, for a model's material
# reference "," + name (set_engine_zones; loaded on first use)
_ENGINE = {"game": None, "materials": None}


def set_engine_zones(game):
    """the game folder whose code_post_gfx_mp.ff / common_mp.ff resolve material references (material_entry)"""
    if _ENGINE["game"] != game:
        _ENGINE.update(game=game, materials=None)


def engine_material(name):
    """a material of the zones loaded before the map's, by name (None: unknown / no game folder set)"""
    return engine_materials().get(name)


def engine_materials():
    """the materials of code_post_gfx_mp.ff and common_mp.ff by name, their image references resolved (open_zone) - the
    materials of the models a map takes from common_mp.ff ({}: no game folder set)"""
    if _ENGINE["game"] is None:
        return {}
    if _ENGINE["materials"] is None:
        from export_maps import zone_material_infos
        mats = {}
        for zname in ("code_post_gfx_mp.ff", "common_mp.ff"):
            for ff in sorted(Path(_ENGINE["game"]).glob("zone/*/" + zname))[:1]:
                try:
                    infos = zone_material_infos(ff)
                except Exception as err:          # a zone that does not open: its references stay unresolved
                    print("material references: %s not read (%s)" % (ff.name, err))
                    continue
                for m in infos:
                    if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
                        mats[m["name"]] = m
        _ENGINE["materials"] = mats
    return _ENGINE["materials"]


def material_entry(mname, record, materials, textures, iwd, helpers):
    """Material of a model surface: colour map (shared texture cache), alpha test / blend / culling.
    record: the inline material record (state bits) if the model loaded it, else None.
    A name "," + name is the linker's reference to a material of a zone loaded before this one (the head models' ",mc/lambert1"
    -> mc/lambert1 of code_post_gfx_mp.ff, colour map "grey"): the game finds it by its name (DB_FindXAssetHeader), so does this."""
    info = materials.get(mname) or {}
    if not info.get("textures") and mname.startswith(","):
        info = materials.get(mname[1:]) or engine_material(mname[1:]) or info
    if record and (record.get("stateBits") or not info.get("stateBits")):
        info = dict(info, stateBits=record.get("stateBits") or info.get("stateBits"),
                    stateBitsEntry=record.get("stateBitsEntry") or info.get("stateBitsEntry"))
    image = helpers["color_map_name"](info)
    tex = textures.get(image, iwd) if image else None
    entry = {"name": mname, "texture": tex["file"] if tex else None, "textureAlpha": bool(tex and tex["alpha"]),
             "color": tex["color"] if tex else None, **helpers["material_style"](info)}
    if "material_shading" in helpers:
        entry.update(helpers["material_shading"](info, textures, iwd))
    return entry


def export_props(zone, gw, placement_names, models_data, handle_names, handle_stats, materials, textures, iwd, helpers, extra=None):
    """-> (props.bin bytes, props.json dict, summary dict)

    placement_names: XModel name per static model instance (None = unknown; export_maps.static_model_names)
    models_data:     the zone's models (xmodel.zone_models), handle_names / handle_stats: their material names and
                     the statistics of how they were resolved (xmodel.zone_handles)
    materials:       material name -> info (textures, state bits) from the zone extraction
    helpers:         {color_map_name, material_style} of export_maps
    extra:           models of another zone (common_mp.ff), see load_extra_zone - used for models
                     whose data is not in the map's own zone
    """
    gfx_size = 76
    D, count = gw["smodelDrawInsts"], gw["smodelCount"]
    by_name = {}
    for m in models_data:
        by_name.setdefault(m["name"], m)

    # materials: one entry per name
    mat_list, mat_index = [], {}

    def material_ref(mname, record, own=True):
        """own: the model is this zone's; else a model of the zones loaded before it (extra: common_mp.ff), whose
        materials are those zones' (engine_materials)"""
        if mname is None:
            return -1
        if mname not in mat_index:
            mat_index[mname] = len(mat_list)
            mat_list.append(material_entry(mname, record, materials if own else (engine_materials() or materials),
                                           textures, iwd, helpers))
        return mat_index[mname]

    pos, nrm, uv, idx, col = array.array("f"), bytearray(), array.array("f"), array.array("H"), bytearray()
    models, model_index, inst = [], {}, array.array("f")
    probes = bytearray()
    fallback = {}
    for i in range(count if D is not None else 0):
        vals = struct.unpack_from("<13f", zone, D + i * gfx_size + 4)
        probes.append(zone[D + i * gfx_size + 0x44])        # reflectionProbeIndex
        mname = placement_names[i] or "unknown"
        if mname not in model_index:
            model_index[mname] = len(models)
            entry = {"name": mname, "count": 0, "mins": None, "maxs": None, "lods": []}
            m, mzone, mnames = by_name.get(mname), zone, None
            if m is not None:
                mnames = handle_names.get(m["offset"], [])
            elif extra and mname in extra["byName"]:
                m, mzone = extra["byName"][mname], extra["zone"]
                mnames = extra["handleNames"].get(m["offset"], [])
                entry["source"] = extra["file"]
            if m is None:
                entry["fallback"] = fallback[mname] = "no model data in this zone" if placement_names[i] else "model name unknown"
            else:
                entry["mins"] = [round(v, 2) for v in m["mins"]]
                entry["maxs"] = [round(v, 2) for v in m["maxs"]]
                names = mnames
                wanted = [0, len(m["lods"]) - 1] if len(m["lods"]) > 1 else [0]
                for k in wanted:
                    if not m["lods"]:
                        break
                    lod = m["lods"][k]
                    v_start, i_start, surfs, ok = len(pos) // 3, len(idx), [], True
                    for j in range(lod["surfIndex"], lod["surfIndex"] + lod["numsurfs"]):
                        d = decode_surface(mzone, m["surfaces"][j])
                        if d is None:
                            ok = False
                            break
                        p, n, t, tri = d
                        base = len(pos) // 3 - v_start
                        if base + len(p) // 3 > 65535:
                            ok = False
                            break
                        s_start = len(idx)
                        pos.extend(p); nrm += n; uv.extend(t)
                        col += surface_colors(mzone, m["surfaces"][j])
                        idx.extend(x + base for x in tri)
                        rec = m["handleRecords"][j] if j < len(m["handleRecords"]) else None
                        surfs.append({"indexStart": s_start - i_start, "indexCount": len(idx) - s_start,
                                      "material": material_ref(names[j] if j < len(names) else None, rec, mzone is zone)})
                    if not ok:
                        # roll back this LOD
                        del pos[v_start * 3:]; del nrm[v_start * 4:]; del uv[v_start * 2:]; del idx[i_start:]; del col[v_start * 4:]
                        if k == 0:
                            entry["fallback"] = fallback[mname] = "surface could not be decoded"
                            break
                        continue
                    entry["lods"].append({"lod": k, "dist": lod["dist"], "vertexStart": v_start,
                                          "vertexCount": len(pos) // 3 - v_start, "indexStart": i_start,
                                          "indexCount": len(idx) - i_start, "surfaces": surfs})
                if not entry["lods"] and mname not in fallback:
                    entry["fallback"] = fallback[mname] = "no LOD surfaces"
            models.append(entry)
        models[model_index[mname]]["count"] += 1
        inst.append(float(model_index[mname]))
        inst.extend(vals)
    blob, sections = _sections([("instances", inst.tobytes()), ("position", pos.tobytes()), ("normal", bytes(nrm)),
                                ("uv", uv.tobytes()), ("index", idx.tobytes()), ("probe", bytes(probes)), ("color", bytes(col))])
    lod0_tris = sum(m["count"] * m["lods"][0]["indexCount"] // 3 for m in models if m["lods"])
    low_tris = sum(m["count"] * m["lods"][-1]["indexCount"] // 3 for m in models if m["lods"])
    missing_mat = sum(1 for m in models for l in m["lods"][:1] for s in l["surfaces"] if s["material"] < 0)
    stats = {"instances": len(inst) // STRIDE, "models": len(models),
             "modelsWithGeometry": sum(1 for m in models if m["lods"]),
             "instancesWithGeometry": sum(m["count"] for m in models if m["lods"]),
             "fallbackModels": fallback, "vertices": len(pos) // 3, "indices": len(idx),
             "lod0InstanceTriangles": lod0_tris, "lowInstanceTriangles": low_tris,
             "materials": len(mat_list), "materialsTextured": sum(1 for m in mat_list if m["texture"]),
             "lod0SurfacesWithoutMaterial": missing_mat, "materialHandles": handle_stats}
    props = {"format": "cod4-demo-props/2", "file": "props.bin", "stride": STRIDE, "sections": sections,
             "fields": "instances: model index, origin xyz, axis rows (forward xyz, left xyz, up xyz), scale",
             "instanceCount": len(inst) // STRIDE, "materials": mat_list, "models": models, "stats": stats,
             "note": "Activision's models, extracted from the game files (see maps3d/NOTICE.md). Models without "
                     "lods are drawn as boxes of their bounds."}
    return blob, props, stats


def load_extra_zone(path):
    """Models of another zone (e.g. common_mp.ff) for props whose data the map zone does not hold; and of a map zone
    for the steps that ask for its models by name. The fast file is opened once per run (parser_hooks.open_file) and
    its models are read once (xmodel.zone_models)."""
    from parser_hooks import open_file
    res = open_file(path)
    names, _ = zone_handles(res)
    by_name = {}
    for m in zone_models(res):
        by_name.setdefault(m["name"], m)
    return {"file": Path(path).name, "zone": res["zone"], "byName": by_name, "handleNames": names, "res": res}
