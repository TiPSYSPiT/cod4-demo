"""Dynamic entities of a map (cod4-demo): the small physics clutter the client simulates - bottles, cans, cinder blocks,
crates, tyres - as a second placement list beside the props (props_export.py).

The game (KisakCOD DynEntity/DynEntity_client.h, qcommon/qcommon.h clipMap_t): clipMap_t.dynEntDefList[2] - list 0 the
model entities (DYNENT_DRAW_MODEL), list 1 the brush-model entities (none on the stock maps) - of DynEntityDef, 96 bytes:

    0x00 i32 type (1 clutter, 2 destruct)   0x04 GfxPlacement pose: f32 quat[4] (x, y, z, w), f32 origin[3]
    0x20 XModel* xModel                     0x24 u16 brushModel, u16 physicsBrushModel
    0x28 FxEffectDef* destroyFx             0x2C XModelPieces* destroyPieces   0x30 PhysPreset* physPreset
    0x34 i32 health                         0x38 PhysMass mass (f32 x 9)       0x5C i32 contents

The client copies each def's pose at map start (DynEntCl_InitEntities) and gives an entity a physics body only when a
bullet, a knife or an explosion hits it (DynEntCl_DynEntImpactEvent -> DynEntCl_CreatePhysObj): until then it rests where
the map placed it. A demo does not record that motion, so the viewer draws every entity at its def's pose.

dynents.bin (little endian, sections 4-byte aligned; offsets in dynents.json "sections") - the props' layout:
    instances  float32 x 14 per entity: model index, origin xyz, axis rows (forward xyz, left xyz, up xyz), scale 1 -
               the axis is the game's UnitQuatToAxis(pose.quat); world = origin + x*forward + y*left + z*up
    position / normal / color / uv / index   the models' geometry, as in props.bin
    type       uint8 per entity: DynEntityDef.type
dynents.json: as props.json (format, materials, models); a model has every LOD of the game ("lod", "dist": the distance
up to which the game draws it - XModelGetLodForDist, none beyond the last), its "radius" (XModel.radius: the game's cull
sphere around the origin) and "lodRamp" (XModel.lodRampType: 0 rigid, 1 skinned). No "probe" section and no collision:
the game picks an entity's reflection probe and lighting at its origin at run time (R_AllocModelLighting_PrimaryLight),
and nothing but the client's own effect traces touches the entities (the server does not know them).
"""

import array
import json
import struct
from pathlib import Path

from cod4ff.clipmap import DYN_ENT_DEF_SIZE
from parser_hooks import asset_name
from xmodel import decode_surface, surface_colors
from props_export import STRIDE, _sections, engine_materials, material_entry
from datafile import write_packed

FORMAT = "cod4-demo-props/2"
TYPES = {1: "clutter", 2: "destruct"}       # DynEntityType (DynEntity_client.h); dynEntProps: both client only, with physics


def unit_quat_to_axis(q):
    """KisakCOD universal/com_math.cpp UnitQuatToAxis: quat (x, y, z, w) -> the rows forward, left, up"""
    x, y, z, w = q
    sx, sy, sz = x + x, y + y, z + z
    xx, xy, xz, xw = sx * x, sx * y, sx * z, sx * w
    yy, yz, yw = sy * y, sy * z, sy * w
    zw, zz = sz * w, sz * z
    return (1.0 - (yy + zz), xy + zw, xz - yw,
            xy - zw, 1.0 - (xx + zz), yz + xw,
            xz + yw, yz - xw, 1.0 - (xx + yy))


def read_defs(zone, cm):
    """the DynEntityDefs of a clip map (cod4ff.clipmap.read_clipmap) -> [list 0, list 1] of dicts (raw fields; "at": the
    def's stream offset)"""
    out = []
    for k in range(2):
        base, n = cm["dynEntDefs"][k], cm["dynEntCount"][k]
        defs = []
        for i in range(n if base is not None else 0):
            d = base + i * DYN_ENT_DEF_SIZE
            typ, = struct.unpack_from("<i", zone, d)
            xm, = struct.unpack_from("<I", zone, d + 32)
            brush, pbrush = struct.unpack_from("<2H", zone, d + 36)
            fx, pieces, preset = struct.unpack_from("<3I", zone, d + 40)
            defs.append({"at": d, "type": typ, "quat": struct.unpack_from("<4f", zone, d + 4),
                         "origin": struct.unpack_from("<3f", zone, d + 20), "xModel": xm, "brushModel": brush,
                         "physicsBrushModel": pbrush, "destroyFx": fx, "destroyPieces": pieces, "physPreset": preset,
                         "health": struct.unpack_from("<i", zone, d + 52)[0], "mass": struct.unpack_from("<9f", zone, d + 56),
                         "contents": struct.unpack_from("<i", zone, d + 92)[0]})
        out.append(defs)
    return out


def model_names(res, cm, defs):
    """XModel name per def of list 0 (None: unknown). The pointer is inline (the model is loaded right there, the map being
    its first user: the clip map reader's name), or a reference to the asset list's entry of the model or to the pointer
    field of an earlier def that loaded it - what it stands for is the parser's pass's (parser_hooks.asset_name)."""
    names = []
    for d in defs:
        if d["at"] + 32 in cm["inlineModels"]:
            names.append(cm["inlineModels"][d["at"] + 32])
        else:
            n = asset_name(res, d["xModel"])
            names.append(n.lstrip(",") if n else None)
    return names


def export_dynents(res, cm, models_data, handle_names, materials, textures, iwd, helpers, extra=None):
    """-> (dynents.bin bytes, dynents.json dict, stats dict)

    res:           the opened map zone (parser_hooks.open_file / export_maps.open_zone)
    cm:            its clip map (parser_hooks.clip_map: cod4ff.clipmap.read_clipmap's dict)
    models_data:   the zone's models (xmodel.zone_models), handle_names: their material names (xmodel.zone_handles)
    materials, textures, iwd, helpers, extra: as props_export.export_props
    """
    zone = res["zone"]
    model_defs, brush_defs = read_defs(zone, cm)
    names = model_names(res, cm, model_defs)
    by_name = {}
    for m in models_data:
        by_name.setdefault(m["name"], m)

    mat_list, mat_index = [], {}

    def material_ref(mname, record, own=True):
        """own: the model is this zone's; else a model of the zones loaded before it (extra: common_mp.ff), whose
        materials are those zones' (props_export.engine_materials)"""
        if mname is None:
            return -1
        if mname not in mat_index:
            mat_index[mname] = len(mat_list)
            mat_list.append(material_entry(mname, record, materials if own else (engine_materials() or materials),
                                           textures, iwd, helpers))
        return mat_index[mname]

    pos, nrm, uv, idx, col = array.array("f"), bytearray(), array.array("f"), array.array("H"), bytearray()
    models, model_index, inst, types = [], {}, array.array("f"), bytearray()
    fallback = {}
    for i, d in enumerate(model_defs):
        mname = names[i] or "unknown"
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
                entry["fallback"] = fallback[mname] = "no model data in this zone" if names[i] else "model name unknown"
            else:
                entry["mins"] = [round(v, 2) for v in m["mins"]]
                entry["maxs"] = [round(v, 2) for v in m["maxs"]]
                entry["radius"] = round(struct.unpack_from("<f", mzone, m["offset"] + 0xA8)[0], 3)
                entry["lodRamp"] = mzone[m["offset"] + 7]
                entry["contents"] = struct.unpack_from("<i", mzone, m["offset"] + 0xA0)[0]
                for k, lod in enumerate(m["lods"]):         # every LOD: the game picks among all of them
                    v_start, i_start, surfs, ok = len(pos) // 3, len(idx), [], True
                    for j in range(lod["surfIndex"], lod["surfIndex"] + lod["numsurfs"]):
                        s = decode_surface(mzone, m["surfaces"][j])
                        if s is None:
                            ok = False
                            break
                        p, n, t, tri = s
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
                                      "material": material_ref(mnames[j] if j < len(mnames) else None, rec, mzone is zone)})
                    if not ok:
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
        inst.extend(d["origin"])
        inst.extend(unit_quat_to_axis(d["quat"]))
        inst.append(1.0)
        types.append(d["type"] & 255)
    blob, sections = _sections([("instances", inst.tobytes()), ("position", pos.tobytes()), ("normal", bytes(nrm)),
                                ("uv", uv.tobytes()), ("index", idx.tobytes()), ("type", bytes(types)), ("color", bytes(col))])
    by_type = {}
    for d in model_defs:
        by_type[TYPES.get(d["type"], str(d["type"]))] = by_type.get(TYPES.get(d["type"], str(d["type"])), 0) + 1
    stats = {"instances": len(model_defs), "byType": by_type, "brushEntities": len(brush_defs),
             "models": len(models), "modelsWithGeometry": sum(1 for m in models if m["lods"]),
             "instancesWithGeometry": sum(m["count"] for m in models if m["lods"]),
             "fallbackModels": fallback, "unnamed": sum(1 for n in names if not n),
             "vertices": len(pos) // 3, "indices": len(idx),
             "lod0InstanceTriangles": sum(m["count"] * m["lods"][0]["indexCount"] // 3 for m in models if m["lods"]),
             "lowInstanceTriangles": sum(m["count"] * m["lods"][-1]["indexCount"] // 3 for m in models if m["lods"]),
             "materials": len(mat_list), "materialsTextured": sum(1 for m in mat_list if m["texture"]),
             "lod0SurfacesWithoutMaterial": sum(1 for m in models for l in m["lods"][:1] for s in l["surfaces"] if s["material"] < 0),
             "destructible": sum(1 for d in model_defs if d["health"] > 0), "withDestroyFx": sum(1 for d in model_defs if d["destroyFx"])}
    doc = {"format": FORMAT, "kind": "dynents", "file": "dynents.bin", "stride": STRIDE, "sections": sections,
           "fields": "instances: model index, origin xyz, axis rows (forward xyz, left xyz, up xyz), scale; type: DynEntityDef.type per instance (1 clutter, 2 destruct)",
           "instanceCount": len(model_defs), "materials": mat_list, "models": models, "stats": stats,
           "note": "The map's dynamic entities (clipMap_t.dynEntDefList[0]) at the pose the map places them; Activision's "
                   "models, extracted from the game files (see maps3d/NOTICE.md)."}
    return blob, doc, stats


def write_dynents(map_dir, blob, doc):
    """dynents.bin (gzipped, datafile.py) and dynents.json of a map"""
    map_dir = Path(map_dir)
    write_packed(map_dir / doc["file"], blob)
    (map_dir / "dynents.json").write_text(json.dumps(doc, indent=1), encoding="utf-8", newline="\n")
