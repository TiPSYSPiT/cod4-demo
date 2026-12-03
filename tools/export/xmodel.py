"""XModel geometry from a zone (cod4-demo): the model record of the parser's stream reader
(cod4ff/xmodelstream.py read_xmodel_record: surfaces with their vertices and triangles, LODs, material
handles), plus what the 3D view needs on top - the inline materials' records and the model's layout.

Structures (KisakCOD xanim/xmodel.h, xanim/xanim.h, gfx_d3d/r_gfx.h):

XModel, 220 bytes
    0x00 ptr name                 0x04 u8 numBones, numRootBones, numsurfs, lodRampType
    0x20 ptr surfs  XSurface[numsurfs]          0x24 ptr materialHandles Material*[numsurfs]
    0x28 XModelLodInfo lodInfo[4] (28 bytes: f32 dist, u16 numsurfs, u16 surfIndex, ...)
    0xAC f32 mins[3], 0xB8 maxs[3]  0xC4 i16 numLods
    LOD k draws surfs[lodInfo[k].surfIndex .. + numsurfs] with materialHandles[same range].
XSurface, 56 bytes
    0x02 u16 vertCount, 0x04 u16 triCount, 0x0C ptr triIndices u16[3][triCount] (relative to
    the surface), 0x10 i16 vertInfo.vertCount[4], 0x1C ptr verts0 GfxPackedVertex[vertCount]
GfxPackedVertex, 32 bytes
    xyz f32[3], binormalSign f32, color (B G R A), texCoord (2 x 16 bit, Vec2UnpackTexCoords:
    u = high word, v = low word), normal PackedUnitVec, tangent PackedUnitVec

Static models are drawn from verts0 with only the placement matrix (r_draw_staticmodel.cpp):
the vertices are in model space (bind pose), so no bone transform is needed for props.
"""

import array
import math
import struct

from cod4ff import gfxworld as gfx
from cod4ff.assetnames import _placeholder
from cod4ff.images import read_material_inline
from cod4ff.xmodelstream import XMODEL_SIZE, XSURFACE_SIZE, read_xmodel_record
from cod4ff.zone import is_inline_pointer

VERTEX_SIZE = 32


class ModelWalk(gfx._Walk):
    """Stream walker that keeps the records of inline materials (names, textures, state bits)."""

    def __init__(self, zone, pos):
        super().__init__(zone, pos)         # (without the parser's own layout recording: its self.allocs stays None)
        self.material_records = {}          # field position -> material record
        self.surfaces_at = None             # where the model's XSurface array is

    def array(self, ptr, count, size, align=4, block=None):
        at = super().array(ptr, count, size, align, block)
        if size == XSURFACE_SIZE and at is not None:
            self.surfaces_at = at
        return at

    def material(self, ptr, field_pos):
        if is_inline_pointer(ptr):
            name, _, rec = read_material_inline(self.r)
            self.inline_materials[field_pos] = name
            self.material_records[field_pos] = rec


def read_xmodel_full(zone, pos):
    """Read the XModel at pos.

    Returns None for a ',name' placeholder (model data in another zone), else a dict with
    name, end, bounds, lods, surfaces [{vertCount, triCount, verts, tris}] (stream offsets),
    handles (pointer value per surface), handleNames / handleRecords (inline materials)."""
    if _placeholder(zone, pos, XMODEL_SIZE) is not None:
        return None
    # The stream itself is read by the parser's one model reader (cod4ff.xmodelstream.read_xmodel_record: bones,
    # surfaces with their vertex / triangle offsets, material handles, collision, LODs, bounds - a name the zone
    # stored before, as an image's or a material's, comes back as nameRef: zone_models names the model with the
    # string the reference points to, mp_creek's jeepride_shrubgroup_02). The walker adds what only the 3D export needs.
    w = ModelWalk(zone, pos)
    m = read_xmodel_record(w)
    handles_at, handles = m["handlesAt"], m["handles"]
    if w.surfaces_at is not None:
        for i, s in enumerate(m["surfaces"]):
            s["offset"] = w.surfaces_at + XSURFACE_SIZE * i      # (the XSurface itself: link_shared_arrays)
    fields = [handles_at + 4 * i for i in range(len(handles))] if handles_at is not None else []
    return {"name": m["name"], "nameRef": m["nameRef"], "offset": pos, "end": m["end"], "numBones": m["numBones"],
            "surfaces": m["surfaces"], "lods": m["lods"],
            "numRootBones": m["numRootBones"],
            "boneNamesAt": m["boneNamesAt"], "parentsAt": m["parentsAt"], "baseMatAt": m["baseMatAt"],
            "quatsAt": m["quatsAt"], "transAt": m["transAt"],
            "handlesAt": handles_at, "handles": handles,
            "handleNames": [w.inline_materials.get(f) for f in fields],
            "handleRecords": [w.material_records.get(f) for f in fields],
            "mins": m["mins"], "maxs": m["maxs"], "collSurfs": m["collSurfs"], "boneInfoAt": m["boneInfoAt"]}


# the pointer fields of the arrays a model can share with another one of its zone (XModel, XSurface: the offsets above)
MODEL_ARRAYS = (("boneNamesAt", 0x08), ("parentsAt", 0x0C), ("quatsAt", 0x10), ("transAt", 0x14), ("baseMatAt", 0x1C))
SURFACE_ARRAYS = (("blend", 0x18), ("vertLists", 0x24))


def link_shared_arrays(res, m):
    """The arrays a model does not store itself. The zone holds an array of the same bytes once - the bone names and
    bind matrices of a car's colours and parts, the rigid vertex lists of a surface -, and every further model has the
    block offset of the first one's instead (Load_XModel, db_load.cpp:3164 boneNames, 3177 parentList, 3190 quats,
    3203 trans, 3229 baseMat; Load_XSurface, db_load.cpp:2049 vertList, and vertInfo.vertsBlend the same way:
    DB_ConvertOffsetToPointer, db_stream_load.cpp:48). Each is at the place the parser's pass put the data that offset
    names (parser_hooks.zone_offset) - the same array whichever zone the model is read from."""
    from parser_hooks import zone_offset
    zone = res["zone"]

    def place(field):
        ptr = struct.unpack_from("<I", zone, field)[0]
        if not ptr or is_inline_pointer(ptr):
            return None
        at = zone_offset(res, ptr)
        return at[0] if at and not at[1] else None

    for key, off in MODEL_ARRAYS:
        if m[key] is None:
            m[key] = place(m["offset"] + off)
    for s in m["surfaces"]:
        for key, off in SURFACE_ARRAYS:
            if s[key] is None and "offset" in s:
                s[key] = place(s["offset"] + off)


def zone_models(res):
    """The models of an opened fast file (parser_hooks.open_file / export_maps.open_zone), read once and shared by
    every exporter of the run: every XModel struct the parser's pass loaded - the entries of the asset list and the
    models stored inside other assets (the map's static models and dynamic entities, an effect's debris) - read at
    its place; a ',name' placeholder (a model of another zone) has no data and is left out. A model whose name is a
    reference to a string the zone stored before (mp_creek's jeepride_shrubgroup_02: the name of its image) has
    that string's text (parser_hooks.string_at); the bone and skin arrays it shares with another model of the zone
    are found by their reference (link_shared_arrays), the vertex and index buffers too (link_shared_buffers)."""
    from parser_hooks import buffer_places, string_at, xmodel_offsets
    res = res.get("shared", res)
    if "models" not in res:
        models = []
        for s in xmodel_offsets(res):
            m = read_xmodel_full(res["zone"], s)
            if m is None:
                continue
            if not m["name"] and m.get("nameRef"):
                m["name"] = string_at(res, m["nameRef"])
            if m["name"]:
                link_shared_arrays(res, m)
                models.append(m)
        link_shared_buffers(models, buffer_places(res))
        res["models"] = models
    return res["models"]


def zone_handles(res):
    """-> ({model offset: [material name or None per surface]}, statistics {inline, resolved, unresolved, null}) of
    zone_models(res). A surface's material handle either loaded the material right there (the name is the inline
    material's) or refers to a material loaded before it: to the handle field or insert slot that loaded it, or to its
    entry of the asset list (database/db_load.cpp Load_MaterialHandle -> DB_ConvertOffsetToAlias) - a target the
    parser's pass placed (parser_hooks.asset_name). A ',name' is a material of a zone loaded before this one."""
    from parser_hooks import asset_name, string_at
    res = res.get("shared", res)
    if "handles" not in res:
        out, stats = {}, {"inline": 0, "resolved": 0, "unresolved": 0, "null": 0}
        for m in zone_models(res):
            names = []
            for i, (h, n) in enumerate(zip(m["handles"], m["handleNames"])):
                if is_inline_pointer(h):
                    rec = m["handleRecords"][i] or {}
                    n = n or (string_at(res, rec["nameRef"]) if rec.get("nameRef") else None)
                    stats["inline" if n else "unresolved"] += 1
                elif not h:
                    n = None
                    stats["null"] += 1
                else:
                    n = asset_name(res, h)
                    stats["resolved" if n else "unresolved"] += 1
                names.append(n)
            out[m["offset"]] = names
        res["handles"] = (out, stats)
    return res["handles"]


def link_shared_buffers(models, places):
    """Surfaces whose vertices or triangle indices are references to data loaded earlier (models sharing geometry:
    a weapon's camouflages, a car's colours). Vertices go to block 7 and indices to block 8; the reference is the
    block offset of the array (database/db_load.cpp Load_XSurface: DB_ConvertOffsetToPointer), and the parser's pass
    knows where it allocated every array of the two blocks (places: parser_hooks.buffer_places). A hit must also have
    exactly the surface's size."""
    from cod4ff.zone import split_reference
    for blk, key, ptr_key, esize in ((7, "verts", "vertsPtr", VERTEX_SIZE), (8, "tris", "trisPtr", 6)):
        for m in models:
            for s in m["surfaces"]:
                ptr = s.get(ptr_key)
                if s[key] is not None or not ptr or is_inline_pointer(ptr):
                    continue
                block, off = split_reference(ptr)
                hit = places[blk].get(off) if block == blk else None
                if hit and hit[1] == (s["vertCount"] if blk == 7 else s["triCount"]) * esize:
                    s[key] = hit[0]
                    s[key + "Shared"] = True


# --------------------------------------------------------------------------
# Vertex decoding
# --------------------------------------------------------------------------

def _texcoord_table():
    """16-bit packed texture coordinate -> float (KisakCOD Vec2UnpackTexCoords), all 65536 values."""
    out = array.array("f", bytes(4 * 65536))
    for h in range(1, 65536):
        a = (h << 14) & 0xFFFC000
        b = (~(h << 14)) & 0x10000000
        bits = ((h << 16) & 0x80000000) | ((((a - b) & 0xFFFFFFFF) ^ 0x80000000) >> 1)
        out[h] = struct.unpack("<f", struct.pack("<I", bits))[0]
    return out


TEXCOORD = _texcoord_table()


def decode_surface(zone, surf):
    """-> (positions [x,y,z..], normals int8 [x,y,z,0..], uvs [u,v..], triangles [a,b,c..] CCW) or None"""
    if surf["verts"] is None or surf["tris"] is None:
        return None
    n, tri = surf["vertCount"], surf["triCount"]
    pos, uv = array.array("f"), array.array("f")
    nrm = bytearray(4 * n)
    for i, v in enumerate(struct.iter_unpack("<3ff4BHH4B4B", zone[surf["verts"]:surf["verts"] + VERTEX_SIZE * n])):
        pos.extend(v[0:3])
        uv.append(TEXCOORD[v[9]])        # u = high word
        uv.append(TEXCOORD[v[8]])        # v = low word
        s = (v[13] + 192.0) / 32385.0
        nx, ny, nz = (v[10] - 127.0) * s, (v[11] - 127.0) * s, (v[12] - 127.0) * s
        ln = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        nrm[4 * i:4 * i + 3] = struct.pack("<3b", *(max(-127, min(127, round(c / ln * 127))) for c in (nx, ny, nz)))
    idx = struct.unpack_from("<%dH" % (3 * tri), zone, surf["tris"])
    if idx and max(idx) >= n:
        return None
    tris = array.array("H")
    for k in range(0, len(idx), 3):
        tris.extend((idx[k], idx[k + 2], idx[k + 1]))      # D3D clockwise -> WebGL counter-clockwise
    return pos, nrm, uv, tris


def surface_colors(zone, surf):
    """-> the vertex colours of a surface as RGBA bytes (GfxPackedVertex.color, stored B G R A like the
    world's vertices), or None. The model shaders multiply the colour map by them (lp_*: tint, baked
    shading of foliage; alpha too)"""
    if surf["verts"] is None:
        return None
    out = bytearray(4 * surf["vertCount"])
    for i in range(surf["vertCount"]):
        p = surf["verts"] + VERTEX_SIZE * i + 16
        out[4 * i:4 * i + 4] = bytes((zone[p + 2], zone[p + 1], zone[p], zone[p + 3]))
    return bytes(out)
