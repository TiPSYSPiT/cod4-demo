"""Reading XModel, PhysPreset and XModelPieces data in stream order.

One reader per type (read_xmodel_record, read_physpreset_record,
read_xmodelpieces), driven by a walker (blockwalk.py), for three users:

  * the map readers: GfxWorld static models and clipmap dynamic entities can
    load an XModel or PhysPreset inline, when the map is the first user of
    it. The geometry export does not need the model data, but it must know
    exactly where it ends (read_xmodel / read_physpreset return the name);
  * the sequential parser: XModel and PhysPreset as top-level assets
    (read_xmodel_asset, read_physpreset_asset; walker AssetWalk), with the
    block layout of every allocation as the engine makes it
    (database/db_load.cpp: Load_XModel 3148, Load_XSurface 2017,
    Load_PhysPreset 2934, Load_PhysGeomList 3137, Load_BrushWrapper 3074);
  * callers that need the geometry (cod4-demo): the record names the zone
    offsets of the bone arrays, surfaces, vertices and triangles.

A model that belongs to another zone is only a ',name' placeholder: an
all-zero struct (except the name pointer) followed by ",name".

Alignments in the virtual block (the engine's AllocLoad_* calls): bone names
and quats 2, parent list and part classification 1, vertex blend data and
collision leafs 2, collision nodes 16, everything else 4. Vertices (block 7)
and triangle indices (block 8) are aligned to 16.

XModel, 220 bytes (IW3 PC)
    0x00  ptr   name                  0x04  u8 numBones, numRootBones, numsurfs, lodRampType
    0x08  ptr   boneNames   u16[numBones] (script strings)
    0x0C  ptr   parentList  u8[numBones - numRootBones]
    0x10  ptr   quats       i16[4][numBones - numRootBones]
    0x14  ptr   trans       f32[4][numBones - numRootBones]
    0x18  ptr   partClassification u8[numBones]
    0x1C  ptr   baseMat     DObjAnimMat[numBones] (32 bytes)
    0x20  ptr   surfs       XSurface[numsurfs] (56 bytes)
    0x24  ptr   materialHandles Material*[numsurfs]
    0x28  XModelLodInfo lodInfo[4] (28 bytes each)
    0x98  ptr   collSurfs   XModelCollSurf_s[numCollSurfs] (44 bytes)
    0x9C  i32   numCollSurfs          0xA4 ptr boneInfo XBoneInfo[numBones] (40 bytes)
    0xD4  ptr   physPreset            0xD8 ptr physGeoms PhysGeomList (44 bytes)

XSurface, 56 bytes
    0x00  u8 tileMode, deformed, u16 vertCount, triCount, u8 zoneHandle (+1)
    0x08  u16 baseTriIndex, baseVertIndex
    0x0C  ptr triIndices   u16[3][triCount]
    0x10  i16 vertInfo.vertCount[4]      0x18 ptr vertInfo.vertsBlend
    0x1C  ptr verts0       GfxPackedVertex[vertCount] (32 bytes)
    0x20  u32 vertListCount              0x24 ptr vertList XRigidVertList[] (12 bytes)
    0x28  i32 partBits[4]
    stream order: vertsBlend, verts0, vertList (+ collision trees), triIndices
XRigidVertList: u16 boneOffset, vertCount, triOffset, triCount, ptr collisionTree
XSurfaceCollisionTree, 40 bytes: f32 trans[3], scale[3], u32 nodeCount, ptr nodes (16 bytes),
    u32 leafCount, ptr leafs (u16)
PhysPreset, 44 bytes: ptr name, ..., 0x1C ptr sndAliasPrefix
PhysGeomList, 44 bytes: u32 count, ptr geoms (PhysGeomInfo, 68 bytes: ptr brush, ...)
BrushWrapper, 80 bytes: cbrush_t fields, 0x48 i32 totalEdgeCount, 0x4C ptr planes;
    stream order: sides (12 bytes, each with its plane), baseAdjacentSide, planes
"""

import bisect
import re
import struct

from .assetnames import _placeholder, read_xmodel_header
from .assets import AssetParseError
from .blockwalk import BLOCK_TEMP
from .gfxworld import _Walk
from .images import read_gfx_image, read_material_inline
from .techset import read_techniqueset_ptr
from .zone import is_block_reference, is_inline_pointer

_MODEL_NAME_RE = re.compile(r"^[A-Za-z0-9_\-./@#&$]+$")

PTR_FOLLOWING = 0xFFFFFFFF
ASSET_PHYS_PRESET, ASSET_XMODEL = 1, 3
XMODEL_SIZE = 220
XSURFACE_SIZE = 56
PHYS_PRESET_SIZE = 44
PHYS_GEOM_LIST_SIZE = 44
PHYS_GEOM_INFO_SIZE = 68
BRUSH_WRAPPER_SIZE = 80
XMODEL_PIECES_SIZE = 12
XMODEL_PIECE_SIZE = 16


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def read_xmodel_record(w):
    """Read the XModel at the walker position (Load_XModel, db_load.cpp:3148) and return its record.

    This is the one reader of a model's stream: read_xmodel() (map readers)
    returns its name, the sequential parser its record, and cod4-demo's
    geometry export builds on the same record. The offsets in it are zone
    offsets (None: the array is not stored here - null or a reference):

        name, nameRef, offset, end, placeholder
        numBones, numRootBones, boneNamesAt, parentsAt, quatsAt, transAt, baseMatAt, boneInfoAt
        surfaces   [{vertCount, triCount, verts, tris, vertsPtr, trisPtr, deformed, blend,
                     blendCounts, vertLists, vertListCount, skinned}]
        handlesAt, handles (the pointer value per surface)
        collSurfs  [{tris, count, contents, surfFlags}]
        lods       [{dist, surfIndex, numsurfs}], mins, maxs

    A ',name' placeholder (a model of another zone) gives {name, placeholder: True}.
    """
    zone, r = w.zone, w.r
    s = r.pos
    name = _placeholder(zone, s, XMODEL_SIZE)
    if name is not None:                        # ',name': a model from another zone
        w.struct(XMODEL_SIZE, ASSET_XMODEL)
        w.string(PTR_FOLLOWING)
        return {"type": ASSET_XMODEL, "typeName": "xmodel", "name": name, "nameRef": None,
                "placeholder": True, "offset": s, "end": r.pos}
    w.struct(XMODEL_SIZE, ASSET_XMODEL)
    bones, root_bones, numsurfs = zone[s + 4], zone[s + 5], zone[s + 6]
    if not 1 <= root_bones <= bones:
        raise w.error("Implausible XModel bone counts at 0x%X" % s)
    name_ptr = _u32(zone, s)
    name = w.string(name_ptr)
    # a name the zone stored before (as an image's or a material's) is a reference to that string
    name_ref = name_ptr if name is None and name_ptr and not is_inline_pointer(name_ptr) else None
    child_bones = bones - root_bones
    bone_names_at = w.array(_u32(zone, s + 0x08), bones, 2, 2)
    parents_at = w.array(_u32(zone, s + 0x0C), child_bones, 1, 1)
    quats_at = w.array(_u32(zone, s + 0x10), child_bones, 8, 2)
    trans_at = w.array(_u32(zone, s + 0x14), child_bones, 16, 4)
    w.array(_u32(zone, s + 0x18), bones, 1, 1)
    base_mat_at = w.array(_u32(zone, s + 0x1C), bones, 32, 4)
    surfs = w.array(_u32(zone, s + 0x20), numsurfs, XSURFACE_SIZE)
    surfaces = [_read_xsurface(w, surfs + i * XSURFACE_SIZE) for i in range(numsurfs if surfs is not None else 0)]
    handles_at = w.array(_u32(zone, s + 0x24), numsurfs, 4)
    handles = []
    for i in range(numsurfs if handles_at is not None else 0):
        ptr = _u32(zone, handles_at + 4 * i)
        handles.append(ptr)
        w.material(ptr, handles_at + 4 * i)
    coll_count = struct.unpack_from("<i", zone, s + 0x9C)[0]
    coll = w.array(_u32(zone, s + 0x98), coll_count, 44)
    coll_surfs = []                             # XModelCollSurf_s: the model's collision (traces)
    for i in range(coll_count if coll is not None else 0):
        c = coll + i * 44
        tri_count = struct.unpack_from("<i", zone, c + 4)[0]
        tris_at = w.array(_u32(zone, c), tri_count, 48)
        contents, surf_flags = struct.unpack_from("<iI", zone, c + 36)
        coll_surfs.append({"tris": tris_at, "count": tri_count, "contents": contents, "surfFlags": surf_flags})
    bone_info_at = w.array(_u32(zone, s + 0xA4), bones, 40)
    w.physpreset(_u32(zone, s + 0xD4))
    geoms = w.array(_u32(zone, s + 0xD8), 1, PHYS_GEOM_LIST_SIZE)
    if geoms is not None:
        count = _u32(zone, geoms)
        infos = w.array(_u32(zone, geoms + 4), count, PHYS_GEOM_INFO_SIZE)
        for i in range(count if infos is not None else 0):
            brush = w.array(_u32(zone, infos + i * PHYS_GEOM_INFO_SIZE), 1, BRUSH_WRAPPER_SIZE)
            if brush is not None:
                _read_brush_wrapper(w, brush)
    lods = []
    num_lods = struct.unpack_from("<h", zone, s + 0xC4)[0]
    for k in range(max(1, min(4, num_lods))):
        dist, n, first = struct.unpack_from("<fHH", zone, s + 0x28 + 28 * k)
        if n and first + n <= numsurfs:
            lods.append({"dist": round(dist, 1), "surfIndex": first, "numsurfs": n})
    return {"type": ASSET_XMODEL, "typeName": "xmodel", "name": name, "nameRef": name_ref, "placeholder": False,
            "offset": s, "end": r.pos, "numBones": bones, "numRootBones": root_bones,
            "boneNamesAt": bone_names_at, "parentsAt": parents_at, "quatsAt": quats_at, "transAt": trans_at,
            "baseMatAt": base_mat_at, "boneInfoAt": bone_info_at, "surfaces": surfaces,
            "handlesAt": handles_at, "handles": handles, "collSurfs": coll_surfs, "lods": lods,
            "mins": struct.unpack_from("<3f", zone, s + 0xAC), "maxs": struct.unpack_from("<3f", zone, s + 0xB8)}


def read_xmodel(w):
    """Read an inline XModel at the walker position; returns its name (a placeholder's
    without the comma)."""
    return _model_name(read_xmodel_record(w))


def _model_name(rec):
    return rec["name"][1:] if rec["placeholder"] else rec["name"]


def _read_xsurface(w, s):
    """The data behind an XSurface (Load_XSurface, db_load.cpp:2017); returns its geometry offsets."""
    zone = w.zone
    vert_count, tri_count = struct.unpack_from("<2H", zone, s + 2)
    blend = struct.unpack_from("<4h", zone, s + 0x10)
    blend_at = w.array(_u32(zone, s + 0x18), blend[0] + 3 * blend[1] + 5 * blend[2] + 7 * blend[3], 2, 2)
    verts = w.array(_u32(zone, s + 0x1C), vert_count, 32, 16, "vertex")
    list_count = _u32(zone, s + 0x20)
    lists = w.array(_u32(zone, s + 0x24), list_count, 12)
    for i in range(list_count if lists is not None else 0):
        tree = w.array(_u32(zone, lists + i * 12 + 8), 1, 40)
        if tree is not None:
            w.array(_u32(zone, tree + 28), _u32(zone, tree + 24), 16, 16)
            w.array(_u32(zone, tree + 36), _u32(zone, tree + 32), 2, 2)
    tris = w.array(_u32(zone, s + 0x0C), tri_count, 6, 16, "index")
    return {"vertCount": vert_count, "triCount": tri_count, "verts": verts, "tris": tris,
            "vertsPtr": _u32(zone, s + 0x1C), "trisPtr": _u32(zone, s + 0x0C),
            "deformed": bool(zone[s + 1]), "blend": blend_at, "blendCounts": list(blend),
            "vertLists": lists, "vertListCount": list_count,
            "skinned": bool(blend[1] or blend[2] or blend[3])}


def _read_brush_wrapper(w, b):
    zone = w.zone
    numsides = _u32(zone, b + 28)
    sides = w.array(_u32(zone, b + 32), numsides, 12)
    for i in range(numsides if sides is not None else 0):
        w.array(_u32(zone, sides + 12 * i), 1, 20)
    w.array(_u32(zone, b + 48), _u32(zone, b + 0x48), 1, 1)
    w.array(_u32(zone, b + 0x4C), numsides, 20)


def read_physpreset(w):
    """Read an inline PhysPreset at the walker position (Load_PhysPreset, db_load.cpp:2934);
    returns its name."""
    return read_physpreset_record(w)["name"]


def read_physpreset_record(w):
    zone, r = w.zone, w.r
    s = r.pos
    w.struct(PHYS_PRESET_SIZE, ASSET_PHYS_PRESET)
    name_ptr = _u32(zone, s)
    name = w.string(name_ptr)
    prefix = w.string(_u32(zone, s + 0x1C))
    return {"type": ASSET_PHYS_PRESET, "typeName": "physpreset", "name": name, "sndAliasPrefix": prefix,
            "nameRef": name_ptr if name is None and name_ptr and not is_inline_pointer(name_ptr) else None,
            "offset": s, "end": r.pos}


def read_xmodelpieces(w, ptr):
    """XModelPieces behind a pointer (Load_XModelPiecesPtr, db_load.cpp:3355): 12 bytes
    {name, numpieces, pieces}, in the block of its owner - one of the two asset types whose
    struct is not loaded into the temp block. Then the name and the XModelPiece array (16 bytes
    each: an XModel pointer and an offset); the models follow piece by piece. The engine has no
    top-level case for this type (Load_XAssetHeader, db_load.cpp:7143) and no asset list of the
    install names one: it only occurs behind a DynEntityDef of a clip map.
    Returns {name, models: [name]} or None when the pointer is not inline."""
    zone = w.zone
    pieces = w.array(ptr, 1, XMODEL_PIECES_SIZE)
    if pieces is None:
        return None
    name = w.string(_u32(zone, pieces))
    count = _u32(zone, pieces + 4)
    arr = w.array(_u32(zone, pieces + 8), count, XMODEL_PIECE_SIZE)
    for i in range(count if arr is not None else 0):
        f = arr + i * XMODEL_PIECE_SIZE
        w.xmodel(_u32(zone, f), f)
    return {"name": name, "count": count, "pieces": arr}


# --------------------------------------------------------------------------
# Top-level assets of the sequential parser
# --------------------------------------------------------------------------

class AssetWalk(_Walk):
    """The walker of the sequential parser: gfxworld._Walk, always recording and strict about
    the engine's rules where the map readers only step over data.

      * A -1 pointer allocates even when its array has no elements: the position is still
        rounded up to the array's alignment (DB_AllocStreamPos).
      * Vertices and triangle indices go to the vertex and index block, an asset struct to the
        temp block, inside PUSH_TEMP / POP_TEMP markers (Load_XModelPtr, Load_MaterialHandle,
        Load_PhysPresetPtr: DB_PushStreamPos(0) ... DB_PopStreamPos()).
      * A material's inline handle field and the slot of an insert pointer are reference
        targets (the material's name); references are collected in .refs.
      * A material may bring its technique set along (techset.py).
    """

    def __init__(self, zone, pos):
        super().__init__(zone, pos, record=True)
        self._arrays = []           # (zone offset, end, entry) of the arrays recorded, for mark()
        self._starts = []           # their zone offsets
        self.models = []            # records of inline models
        self.effects = []           # records of inline effects
        # references besides the string references, kept to check the layout with: to an
        # array loaded before (bone data, shared vertices: DB_ConvertOffsetToPointer) and to an
        # asset loaded before (DB_ConvertOffsetToAlias: its insert slot or its asset list entry)
        self.data_refs = []
        self.asset_refs = []

    def array(self, ptr, count, size, align=4, block=None):
        if not is_inline_pointer(ptr):
            if ptr:
                self.data_refs.append((ptr, align, block))
            return None
        start = self.r.pos
        self.slot(ptr)
        if count <= 0:
            self.allocs.append([align, 0, start, None] + ([block] if block else []))
            return None
        entry = [align, count * size, start, None] + ([block] if block else [])
        self.allocs.append(entry)
        self._arrays.append((start, start + count * size, entry))
        self._starts.append(start)
        self.r.skip(count * size)
        return start

    def string(self, ptr):
        if ptr and not is_inline_pointer(ptr):
            self.ref(ptr)
            return None
        return super().string(ptr)

    def asset_name(self, rec):
        """The name an inline model or effect stands for where a later pointer refers to it (its
        handle field or slot): a ',name' placeholder's without the comma."""
        return rec["name"][1:] if rec["placeholder"] and rec["name"] else rec["name"]

    def asset_ref(self, ptr, kind="material"):
        self.asset_refs.append((ptr, kind))

    def mark(self, field_pos, value):
        """The pointer field at zone offset field_pos (inside an array recorded before) stands
        for value: a later reference to the asset loaded through it points to the field."""
        i = bisect.bisect_right(self._starts, field_pos) - 1    # (the arrays are recorded in stream order)
        if i >= 0:
            start, end, entry = self._arrays[i]
            if start <= field_pos < end:
                if not isinstance(entry[3], dict):
                    entry[3] = {}
                entry[3][field_pos - start] = value

    def material(self, ptr, field_pos):
        if not is_inline_pointer(ptr):
            if ptr:
                self.asset_ref(ptr)
            return
        slot = self.insert_slot(ptr)
        name, name_ref, rec = read_material_inline(self.r, read_techniqueset_ptr)
        self.inline_materials[field_pos] = name
        self.materials.append(rec)
        self.allocs += rec["allocs"]
        target = name.encode("latin-1") if name else ({"ref": name_ref} if name_ref else None)
        if target is not None:
            self.mark(field_pos, target)
            if slot is not None:            # (a dict value lists fields: a name reference goes in as field 0)
                slot[3] = {0: target} if isinstance(target, dict) else target
        if name is None and name_ref:
            self.ref(name_ref)

    def xmodel(self, ptr, field_pos):
        if not is_inline_pointer(ptr):
            if ptr:
                self.asset_ref(ptr, "xmodel")
            return
        self.push(BLOCK_TEMP)
        slot = self.insert_slot(ptr)
        rec = read_xmodel_record(self)
        self.pop()
        self.inline_models[field_pos] = _model_name(rec)
        self.models.append(rec)
        name = self.asset_name(rec)
        if name:
            self.mark(field_pos, name.encode("latin-1"))
            if slot is not None:
                slot[3] = name.encode("latin-1")

    def physpreset(self, ptr, field_pos=None):
        if not is_inline_pointer(ptr):
            if ptr:
                self.asset_ref(ptr, "physpreset")
            return
        self.push(BLOCK_TEMP)
        slot = self.insert_slot(ptr)
        rec = read_physpreset_record(self)
        self.pop()
        # what a later handle to this preset lands on stands for its name (or, when the name
        # is itself a reference, for that reference)
        target = rec["name"].encode("latin-1") if rec["name"] else (
            {"ref": rec["nameRef"], "target": "string"} if rec.get("nameRef") else None)
        if target is not None:
            if field_pos is not None:
                self.mark(field_pos, target)
            if slot is not None:
                slot[3] = {0: target} if isinstance(target, dict) else target

    def fx(self, ptr, field_pos):
        """An effect behind a handle (Load_FxEffectDefHandle, db_load.cpp:3777); returns the
        inline effect's name (a placeholder's without the comma), None for null or a reference."""
        if not is_inline_pointer(ptr):
            if ptr:
                self.asset_ref(ptr, "fx")
            return None
        from .fx import read_fx_record
        self.push(BLOCK_TEMP)
        slot = self.insert_slot(ptr)
        rec = read_fx_record(self)
        self.pop()
        self.effects.append(rec)
        name = self.asset_name(rec)
        if name:
            self.mark(field_pos, name.encode("latin-1"))
            if slot is not None:
                slot[3] = name.encode("latin-1")
        return rec["name"][1:] if rec["placeholder"] else rec["name"]

    def image(self, ptr):
        self.image_asset(ptr)

    def image_asset(self, ptr):
        """A GfxImage behind a pointer (Load_GfxImagePtr, db_load.cpp:2149); returns its record
        or None when the pointer is null or a reference."""
        if not is_inline_pointer(ptr):
            if ptr:
                self.asset_ref(ptr, "image")
            return None
        slot = self.insert_slot(ptr)
        image = read_gfx_image(self.r)
        self.images.append(image)
        self.allocs += image["allocs"]
        if slot is not None:
            slot[3] = ("image", image)
        if image.get("nameRef"):
            self.ref(image["nameRef"])
        return image

    def error(self, message):
        return AssetParseError(message)


def read_xmodel_asset(r):
    """A top-level XModel for the sequential parser (Load_XModelPtr, db_load.cpp:3274)."""
    zone, start = r.data, r.pos
    if read_xmodel_header(zone, start) is None and _placeholder(zone, start, XMODEL_SIZE) is None:
        raise AssetParseError("Not an XModel")
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    rec = read_xmodel_record(w)
    w.pop()
    rec.update(allocs=w.allocs, stringRefs=w.refs, materials=w.materials,
               dataRefs=w.data_refs, assetRefs=w.asset_refs,
               handleNames=[w.inline_materials.get(rec["handlesAt"] + 4 * i) for i in range(len(rec["handles"]))]
               if rec.get("handlesAt") is not None else [])
    r.pos = w.r.pos
    return rec


def read_physpreset_asset(r):
    """A top-level PhysPreset for the sequential parser (Load_PhysPresetPtr, db_load.cpp:2945)."""
    zone, start = r.data, r.pos
    name_ptr = _u32(zone, start) if start + PHYS_PRESET_SIZE <= len(zone) else 0
    if name_ptr != PTR_FOLLOWING and not is_block_reference(name_ptr):
        raise AssetParseError("Not a PhysPreset")
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    rec = read_physpreset_record(w)
    w.pop()
    # (code_post_gfx.ff's preset "default" is named by a reference: the name of a sound curve)
    if (rec["name"] is None and not rec["nameRef"]) or (rec["name"] is not None and not _MODEL_NAME_RE.match(rec["name"])):
        raise AssetParseError("Implausible PhysPreset name %r" % (rec["name"],))
    rec.update(allocs=w.allocs, stringRefs=w.refs)
    r.pos = w.r.pos
    return rec
