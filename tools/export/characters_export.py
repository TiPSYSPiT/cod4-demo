"""Player character models (body_mp_*, head_mp_*) with skeleton and skin weights (cod4-demo).

Written once per model name into maps3d/_characters/ (the same model is in many map zones):
    <name>.bin   sections (offsets in the json): position f32x3, normal i8x4, uv f32x2,
                 skinIndex u8x4, skinWeight u8x4 (normalised), index u16 (CCW, WebGL)
    <name>.json  "file" (the .bin with the geometry: the model's own or, where several models have the same
                 geometry byte for byte - a weapon's camouflages, a car's colours -, the one of the first of
                 them by name: share_geometry), bones [{name, parent, pos [x,y,z], quat [x,y,z,w]}] - bind
                 pose in model space (X forward, Y left, Z up, feet at z 0), surfaces [{indexStart,
                 indexCount, material}], materials (as props, in the order the surfaces first use them), counts
    index.json   name -> {file (the .json), kind body|head|viewmodel|fx|weapon|script (KIND_RANK), faction,
                 bones, vertices, triangles}

Skin weights (KisakCOD gfx_d3d/r_model_skin.cpp): a "deformed" surface lists its vertices in
groups of 1, 2, 3 and 4 bones (XSurfaceVertexInfo.vertCount[4]); vertsBlend holds per vertex
b0 | b0 b1 w1 | b0 b1 w1 b2 w2 | b0 b1 w1 b2 w2 b3 w3 (u16), a bone is (value / 64) and a weight
(value / 65536), the first bone gets 1 - the others. A rigid surface lists runs of vertices that
follow one bone (XRigidVertList.boneOffset / 64). Vertices are in the bind pose; the engine
skins with inverse(baseMat) * pose, which is what three.js SkinnedMesh does with boneInverses.
"""

import array
import hashlib
import json
import math
import struct
from pathlib import Path

from xmodel import decode_surface, surface_colors

CHARACTER_PREFIXES = ("body_mp_", "head_mp_")
# Several exporters can ask for the same model (the C4 is a world weapon and the projectile the view models' exporter
# writes, a cinder block a script model and an effect's debris). The kind it is written with is the highest of this
# order - not the one of whichever exporter ran last: an exporter that asks for a lower kind keeps the higher one (and
# its fields), and a model is exported again without --force when the kind asked for is higher than the one it has.
KIND_RANK = {"script": 0, "weapon": 1, "fx": 2, "viewmodel": 3, "body": 4, "head": 4}


def _same(path, data):
    return path.exists() and path.read_bytes() == data


def _release(out, file, owner, index):
    """Before <file> gets other bytes: every other model that names it (share_geometry) takes a copy of what it holds
    now as its own file"""
    for other in index:
        f = out / (other + ".json")
        if other == owner or not f.exists():
            continue
        try:
            j = json.loads(f.read_text(encoding="utf-8"))
        except ValueError:
            continue
        if j.get("file") == file:
            (out / (other + ".bin")).write_bytes((out / file).read_bytes())
            j["file"] = other + ".bin"
            f.write_text(json.dumps(j, indent=1), encoding="utf-8", newline="\n")


def share_geometry(out_dir):
    """Models whose geometry file is the same byte for byte (the camouflages of a weapon, the colours of a car, a body
    in woodland and desert: the same vertices, weights and triangles under other materials) name one file: the .bin of
    the first of them by name. The viewer reads the file name from the model's JSON (js/view3d/characters.js). What the
    files are named depends only on the models there are, not on the order they were exported in; a model exported
    again finds the file it shares and keeps it (export_characters).
    -> {"models": models that share a file, "files": the files they share, "removed": files no model names any more}"""
    out = Path(out_dir) / "_characters"
    try:
        index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {"models": 0, "files": 0, "removed": 0}
    docs, data = {}, {}                         # model -> its JSON; file -> its bytes
    for name in index:
        try:
            j = json.loads((out / (name + ".json")).read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        f = j.get("file")
        if f and f not in data and (out / f).exists():
            data[f] = (out / f).read_bytes()
        if f in data:
            docs[name] = j
    groups = {}                                 # the bytes' hash -> the models with these bytes
    for name in sorted(docs):
        groups.setdefault(hashlib.sha1(data[docs[name]["file"]]).digest(), []).append(name)
    keep = set()
    for names in groups.values():
        target = names[0] + ".bin"              # (sorted: the first by name)
        keep.add(target)
        blob = data[docs[names[0]]["file"]]
        if not _same(out / target, blob):
            (out / target).write_bytes(blob)
        for n in names:
            if docs[n]["file"] != target:
                docs[n]["file"] = target
                (out / (n + ".json")).write_text(json.dumps(docs[n], indent=1), encoding="utf-8", newline="\n")
    removed = 0
    for name in docs:
        f = out / (name + ".bin")
        if name + ".bin" not in keep and f.exists():
            f.unlink()
            removed += 1
    shared = [names for names in groups.values() if len(names) > 1]
    return {"models": sum(len(names) for names in shared), "files": len(shared), "removed": removed}


def faction_of(name):
    """body_mp_usmc_assault -> usmc, head_mp_arab_regular_suren -> arab, body_mp_sas_urban_sniper -> sas"""
    parts = name.split("_")
    return parts[2] if len(parts) > 2 else None


def _skeleton(zone, model, script_strings):
    nb, root = model["numBones"], model["numRootBones"]
    if model["boneNamesAt"] is None or model["baseMatAt"] is None or (nb > root and model["parentsAt"] is None):
        return None
    ids = struct.unpack_from("<%dH" % nb, zone, model["boneNamesAt"])
    names = [script_strings[i] if i < len(script_strings) else "bone%d" % i for i in ids]
    parents = [-1] * root + [i - zone[model["parentsAt"] + i - root] for i in range(root, nb)]
    bones = []
    for i in range(nb):
        qx, qy, qz, qw, tx, ty, tz, _ = struct.unpack_from("<8f", zone, model["baseMatAt"] + 32 * i)
        n = math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw) or 1.0
        bones.append({"name": names[i], "parent": parents[i], "pos": [round(tx, 4), round(ty, 4), round(tz, 4)],
                      "quat": [round(qx / n, 6), round(qy / n, 6), round(qz / n, 6), round(qw / n, 6)]})
    return bones


def _skin(zone, surf, nb, rigid_ok=False):
    """-> (indices bytes 4/vertex, weights bytes 4/vertex) or None"""
    n = surf["vertCount"]
    idx = bytearray(4 * n)
    wts = bytearray(4 * n)
    if surf["blend"] is not None and sum(surf["blendCounts"]):
        b = surf["blend"]
        v = 0
        for group, count in enumerate(surf["blendCounts"]):
            per = 1 + 2 * group
            for _ in range(count):
                vals = struct.unpack_from("<%dH" % per, zone, b)
                b += 2 * per
                bones = [vals[0] // 64] + [vals[1 + 2 * k] // 64 for k in range(group)]
                ws = [vals[2 + 2 * k] / 65536.0 for k in range(group)]
                w = [max(0.0, 1.0 - sum(ws))] + ws
                if max(bones) >= nb or v >= n:
                    return None
                q = [int(round(x * 255)) for x in w]
                q[0] += 255 - sum(q)                        # exact sum after quantising
                for k in range(len(bones)):
                    idx[4 * v + k] = bones[k]
                    wts[4 * v + k] = max(0, min(255, q[k]))
                v += 1
        return (bytes(idx), bytes(wts)) if v == n else None
    if surf["vertLists"] is not None and surf["vertListCount"]:
        v = 0
        for k in range(surf["vertListCount"]):
            bone_off, count = struct.unpack_from("<2H", zone, surf["vertLists"] + 12 * k)
            bone = bone_off // 64
            if bone >= nb:
                return None
            for _ in range(count):
                if v >= n:
                    return None
                idx[4 * v] = bone
                wts[4 * v] = 255
                v += 1
        return (bytes(idx), bytes(wts)) if v == n else None
    if nb == 1 or rigid_ok:
        # a rigid model without bone lists (a surface with no XRigidVertList at all): everything on the root bone
        for v in range(n):
            wts[4 * v] = 255
        return bytes(idx), bytes(wts)
    return None


def export_characters(zone, script_strings, models, handle_names, material_ref, out_dir, force=False, select=None):
    """Export every body_mp_* / head_mp_* model of the zone that is not exported yet.

    material_ref(name, record) -> material entry (dict as props.json materials) or None
    select(name) -> kind or None: other models to export the same way (weapons: kind "weapon",
    drawn unskinned and attached to a bone); a model that already has a higher kind keeps it (KIND_RANK)
    (a model whose bone arrays are another model's - the zone stores them once - has them by their reference:
    xmodel.link_shared_arrays)
    -> stats {exported, skipped, failed: {name: reason}}"""
    if select is None:
        select = lambda n: ("head" if n.startswith("head_") else "body") if n.startswith(CHARACTER_PREFIXES) else None
    out = Path(out_dir) / "_characters"
    out.mkdir(parents=True, exist_ok=True)
    index_file = out / "index.json"
    try:
        index = json.loads(index_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        index = {}
    stats = {"exported": [], "skipped": 0, "failed": {}}
    seen = set()
    for m in models:
        name = m["name"]
        kind = select(name)
        if kind is None or name in seen:
            continue
        seen.add(name)
        # the kind the model has, where that is the higher one: kept, whoever writes the model (KIND_RANK)
        have = index[name].get("kind") if name in index and (out / (name + ".json")).exists() else None
        if have is not None and not force and KIND_RANK.get(have, 0) >= KIND_RANK[kind]:
            stats["skipped"] += 1
            continue
        label = have if have is not None and KIND_RANK.get(have, 0) > KIND_RANK[kind] else kind
        if not m["lods"]:
            stats["failed"][name] = "no LOD"
            continue
        bones = _skeleton(zone, m, script_strings)
        if bones is None:
            stats["failed"][name] = "skeleton not readable"
            continue
        # view models: the skeleton's own local translation per child bone (XModel trans), which the game
        # adds to an animation's translation (dobj_skel.cpp) - zero on the view hands, whose animations
        # carry the whole offset; not the bind pose's. Packed float[3] (the zone reserves 16 bytes a bone)
        if label == "viewmodel" and m.get("transAt") is not None:
            root = m["numRootBones"]
            for i in range(root, len(bones)):
                bones[i]["trans"] = [round(v, 4) for v in struct.unpack_from("<3f", zone, m["transAt"] + 12 * (i - root))]
        names = handle_names.get(m["offset"], [])
        pos, nrm, uv, sidx, swt, tri = array.array("f"), bytearray(), array.array("f"), bytearray(), bytearray(), array.array("H")
        col = bytearray()                       # vertex colours (RGBA), the lp_* shaders multiply by them
        surfaces, materials, mat_index, reason = [], [], {}, None
        # the player models: every LOD (XModelGetLodForDist: LOD k up to its distance - 300 / 500 / 1200 units on the
        # stock bodies and heads), each a range of the surfaces on the same skeleton; the other kinds LOD 0 only
        lod_list = m["lods"] if kind in ("body", "head") else m["lods"][:1]
        lods_out, mark = [], None
        for k, lod in enumerate(lod_list):
            if reason:
                break
            mark = (len(pos), len(nrm), len(uv), len(sidx), len(swt), len(tri), len(col), len(surfaces))
            for j in range(lod["surfIndex"], lod["surfIndex"] + lod["numsurfs"]):
                s = m["surfaces"][j]
                d = decode_surface(zone, s)
                sk = _skin(zone, s, m["numBones"], kind in ("weapon", "fx", "script", "viewmodel")) if d else None
                if d is None or sk is None:
                    reason = "surface %d: %s" % (j, "geometry" if d is None else "skin weights")
                    break
                p, n, t, tr = d
                base = len(pos) // 3
                if base + len(p) // 3 > 65535:
                    reason = "too many vertices"
                    break
                start = len(tri)
                pos.extend(p); nrm += n; uv.extend(t); sidx += sk[0]; swt += sk[1]
                col += surface_colors(zone, s)
                tri.extend(x + base for x in tr)
                mname = names[j] if j < len(names) else None
                mi = -1
                if mname:
                    if mname not in mat_index:
                        rec = m["handleRecords"][j] if j < len(m["handleRecords"]) else None
                        entry = material_ref(mname, rec)
                        mat_index[mname] = len(materials)
                        materials.append(entry)
                    mi = mat_index[mname]
                surfaces.append({"indexStart": start, "indexCount": len(tri) - start, "material": mi})
            if reason and k > 0:
                # (a coarser LOD that cannot be read: the model keeps the LODs before it)
                del pos[mark[0]:]; del nrm[mark[1]:]; del uv[mark[2]:]; del sidx[mark[3]:]; del swt[mark[4]:]; del tri[mark[5]:]
                del col[mark[6]:]; del surfaces[mark[7]:]
                reason = None
                break
            if not reason:
                lods_out.append({"dist": lod["dist"], "surfaceStart": mark[7], "surfaceCount": len(surfaces) - mark[7],
                                 "triangles": (len(tri) - mark[5]) // 3})
        if reason:
            stats["failed"][name] = reason
            continue
        # (the file the model had before: for the geometry file it shares and the texture slots, below)
        old = None
        if (out / (name + ".json")).exists():
            try:
                old = json.loads((out / (name + ".json")).read_text(encoding="utf-8"))
            except ValueError:
                old = None
        # Zones that hold the same model can define one of its materials differently (mp_manorhouse.ff's
        # mc/com_glass_shattered_inside has the engine's flat normal map, the stock zones' glass_shattered_nml), and
        # this file is the model's one file for all maps: a texture slot this zone leaves empty keeps what the file
        # had from the zone that wrote it before
        if old:
            before = {e.get("name"): e for e in old.get("materials", [])}
            for e in materials:
                o = before.get(e.get("name"))
                if not o or o is e:
                    continue
                if not e.get("texture") and o.get("texture"):
                    for k in ("texture", "textureAlpha", "color", "textureGuess"):
                        if k in o:
                            e[k] = o[k]
                for k in ("normalMap", "specularMap", "detailMap"):
                    if not e.get(k) and o.get(k):
                        e[k] = o[k]
        blob, sections = bytearray(), {}
        for sname, raw in (("position", pos.tobytes()), ("normal", bytes(nrm)), ("uv", uv.tobytes()),
                           ("skinIndex", bytes(sidx)), ("skinWeight", bytes(swt)), ("index", tri.tobytes()),
                           ("color", bytes(col))):
            sections[sname] = {"offset": len(blob), "length": len(raw)}
            blob += raw
            blob += b"\0" * (-len(blob) % 4)
        # the bones' hit boxes (XBoneInfo: bounds in bone space, the sphere's centre offset and radius^2;
        # DObjTraceline tests the bones with a radius): body and head models
        hit = None
        if kind in ("body", "head") and m.get("boneInfoAt") is not None:
            hit = []
            for i in range(m["numBones"]):
                v = struct.unpack_from("<10f", zone, m["boneInfoAt"] + 40 * i)
                if v[9] > 0 and all(abs(x) < 1e4 for x in v):
                    hit.append({"bone": i, "mins": [round(x, 3) for x in v[0:3]], "maxs": [round(x, 3) for x in v[3:6]],
                                "offset": [round(x, 3) for x in v[6:9]], "radius2": round(v[9], 3)})
        # the geometry file: the one the model shares with others (share_geometry) while that still holds these bytes,
        # else its own - which other models may name: they keep what it held
        data, file = bytes(blob), name + ".bin"
        shared = (old or {}).get("file")
        if shared and shared != file and _same(out / shared, data):
            file = shared
        elif not _same(out / file, data):
            if (out / file).exists():
                _release(out, file, name, index)
            (out / file).write_bytes(data)
        meta = {"format": "cod4-demo-character/1", "name": name, "kind": label,
                "faction": faction_of(name) if label not in ("weapon", "fx", "script", "viewmodel") else None,
                "file": file, "sections": sections, "vertexCount": len(pos) // 3,
                "triangleCount": lods_out[0]["triangles"] if lods_out else len(tri) // 3, "bones": bones, "surfaces": surfaces, "materials": materials,
                "bounds": {"mins": [round(v, 2) for v in m["mins"]], "maxs": [round(v, 2) for v in m["maxs"]]}}
        if len(lods_out) > 1:
            meta["lods"] = lods_out              # (surfaces: LOD 0's first, then each coarser LOD's)
        if hit:
            meta["hitBoxes"] = hit
        (out / (name + ".json")).write_text(json.dumps(meta, indent=1), encoding="utf-8", newline="\n")
        index[name] = {"file": name + ".json", "kind": label, "faction": meta["faction"], "bones": len(bones),
                       "vertices": meta["vertexCount"], "triangles": meta["triangleCount"]}
        stats["exported"].append(name)
    index_file.write_text(json.dumps(dict(sorted(index.items())), indent=1), encoding="utf-8", newline="\n")
    if stats["exported"]:
        share_geometry(out_dir)
    return stats
