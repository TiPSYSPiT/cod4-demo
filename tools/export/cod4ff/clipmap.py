"""clipMap_t (asset types 10 clipmap / 11 clipmap_pvs): the collision world of a map.

MP maps use clipmap_pvs. Like GfxWorld, its name is a reference; the
sequential parser reads it at its entry of the asset list (read_clipmap_asset,
read_clipmap). The MapEnts (entity string) is embedded:
clipMap_t.mapEnts is an inline pointer, so map_ents is not a separate asset.

Stream order (IW3 PC, 284-byte struct, verified on mp_strike.ff):
fields in declaration order, except that leafbrushes comes before
leafbrushNodes (the loader pulls a reordered group of fields to the
position of the first one of the group).
Plane pointers (clipMap_t.planes, cbrushside_t.plane, cNode_t.plane) are
references into the plane array that GfxWorld loaded before.

clipMap_t, 284 bytes
    0x00  ptr   name                0x04  i32  isInUse
    0x08  i32   planeCount          0x0C  ptr  planes            cplane_s[] (20 bytes)
    0x10  u32   numStaticModels     0x14  ptr  staticModelList   cStaticModel_s[] (80 bytes)
    0x18  u32   numMaterials        0x1C  ptr  materials         dmaterial_t[] (72 bytes)
    0x20  u32   numBrushSides       0x24  ptr  brushsides        cbrushside_t[] (12 bytes)
    0x28  u32   numBrushEdges       0x2C  ptr  brushEdges        u8[]
    0x30  u32   numNodes            0x34  ptr  nodes             cNode_t[] (8 bytes)
    0x38  u32   numLeafs            0x3C  ptr  leafs             cLeaf_t[] (44 bytes)
    0x40  u32   leafbrushNodesCount 0x44  ptr  leafbrushNodes    cLeafBrushNode_s[] (20 bytes)
    0x48  u32   numLeafBrushes      0x4C  ptr  leafbrushes       u16[]
    0x50  u32   numLeafSurfaces     0x54  ptr  leafsurfaces      u32[]
    0x58  u32   vertCount           0x5C  ptr  verts             f32[3][]
    0x60  i32   triCount            0x64  ptr  triIndices        u16[3 * triCount]
                                    0x68  ptr  triEdgeIsWalkable u8[(3 * triCount + 31) / 32 * 4]
    0x6C  i32   borderCount         0x70  ptr  borders           CollisionBorder[] (28 bytes)
    0x74  i32   partitionCount      0x78  ptr  partitions        CollisionPartition[] (12 bytes)
    0x7C  i32   aabbTreeCount       0x80  ptr  aabbTrees         CollisionAabbTree[] (32 bytes)
    0x84  u32   numSubModels        0x88  ptr  cmodels           cmodel_t[] (72 bytes)
    0x8C  u16   numBrushes          0x90  ptr  brushes           cbrush_t[] (80 bytes)
    0x94  i32   numClusters         0x98  i32  clusterBytes      0x9C ptr visibility
    0xA0  i32   vised               0xA4  ptr  mapEnts           MapEnts
    0xA8  ptr   box_brush           0xAC  cmodel_t box_model (72 bytes)
    0xF4  u16   dynEntCount[2]      0xF8  ptr  dynEntDefList[2]  DynEntityDef[] (96 bytes)
    0x100..0x117 runtime pointers   0x118 u32  checksum

cplane_s: f32 normal[3], f32 dist, u8 type, u8 signbits, pad[2]
cStaticModel_s: u16 writable (+2), XModel*, f32 origin[3], f32 invScaledAxis[3][3], absmin, absmax
dmaterial_t: char material[64], i32 surfaceFlags, i32 contentFlags
cbrushside_t: cplane_s* plane, u32 materialNum, i16 firstAdjacentSideOffset, u8 edgeCount
cbrush_t (16-byte aligned): f32 mins[3], i32 contents, f32 maxs[3], u32 numsides,
    cbrushside_t* sides, i16 axialMaterialNum[2][3], u8* baseAdjacentSide, ...
MapEnts: ptr name, ptr entityString, i32 numEntityChars (including the terminating 0)
"""

import struct

from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL
from .gfxworld import _Walk, _u32
from .xmodelstream import read_xmodelpieces
from .zone import PTR_INSERT, is_inline_pointer

ASSET_CLIPMAP_PVS, ASSET_MAP_ENTS = 11, 15
DYN_ENT_POSE_SIZE, DYN_ENT_CLIENT_SIZE, DYN_ENT_COLL_SIZE = 32, 12, 20     # (runtime block)
CLIPMAP_SIZE = 284
PLANE_SIZE = 20
STATIC_MODEL_SIZE = 80
DMATERIAL_SIZE = 72
BRUSH_SIDE_SIZE = 12
NODE_SIZE = 8
LEAF_SIZE = 44
LEAF_BRUSH_NODE_SIZE = 20
BORDER_SIZE = 28
PARTITION_SIZE = 12
AABB_TREE_SIZE = 32
CMODEL_SIZE = 72
BRUSH_SIZE = 80
MAP_ENTS_SIZE = 12
DYN_ENT_DEF_SIZE = 96
XMODEL_PIECES_SIZE = 12
XMODEL_PIECE_SIZE = 16


def read_clipmap(zone, pos, w=None):
    """Read the clipMap_t at pos (Load_clipMap_t, db_load.cpp:4495). Returns counts, array
    offsets and the entity string.

    w: the walker to read with, positioned behind the 284-byte struct (the sequential parser's,
    which records every allocation with its block and alignment); default: a _Walk that only
    steps over the data. Alignments: 2 for the u16 arrays, 1 for byte arrays, 16 for the
    brushes, else 4; the dynamic entities' pose, client and collision lists are reserved in the
    runtime block and have no bytes in the stream.
    """
    h = lambda off: _u32(zone, pos + off)
    if w is None:
        w = _Walk(zone, pos + CLIPMAP_SIZE)
    r = w.r
    counts = {"planes": h(0x08), "staticModels": h(0x10), "materials": h(0x18),
              "brushSides": h(0x20), "brushEdges": h(0x28), "nodes": h(0x30), "leafs": h(0x38),
              "leafBrushNodes": h(0x40), "leafBrushes": h(0x48), "leafSurfaces": h(0x50),
              "verts": h(0x58), "tris": h(0x60), "borders": h(0x6C), "partitions": h(0x74),
              "aabbTrees": h(0x7C), "subModels": h(0x84), "brushes": h(0x8C) & 0xFFFF,
              "clusters": h(0x94)}
    out = {"offset": pos, "counts": counts, "nameRef": h(0x00), "planesRef": h(0x0C)}

    w.string(h(0x00))
    out["planes"] = w.array(h(0x0C), counts["planes"], PLANE_SIZE)
    sm = out["staticModels"] = w.array(h(0x14), counts["staticModels"], STATIC_MODEL_SIZE)
    for i in range(counts["staticModels"] if sm is not None else 0):
        f = sm + i * STATIC_MODEL_SIZE + 4
        w.xmodel(_u32(zone, f), f)
    out["materials"] = w.array(h(0x1C), counts["materials"], DMATERIAL_SIZE)
    sides = out["brushSides"] = w.array(h(0x24), counts["brushSides"], BRUSH_SIDE_SIZE)
    for p in w.ptrs(sides, counts["brushSides"], BRUSH_SIDE_SIZE, 0):
        w.array(p, 1, PLANE_SIZE)
    w.array(h(0x2C), counts["brushEdges"], 1, 1)
    nodes = w.array(h(0x34), counts["nodes"], NODE_SIZE)
    for p in w.ptrs(nodes, counts["nodes"], NODE_SIZE, 0):
        w.array(p, 1, PLANE_SIZE)
    # leafbrushes is written before leafbrushNodes
    out["leafs"] = w.array(h(0x3C), counts["leafs"], LEAF_SIZE)
    w.array(h(0x4C), counts["leafBrushes"], 2, 2)
    lbn = out["leafBrushNodes"] = w.array(h(0x44), counts["leafBrushNodes"], LEAF_BRUSH_NODE_SIZE)
    lists = out["leafBrushLists"] = {}         # node index -> stream offset of an inline u16 list
    for i in range(counts["leafBrushNodes"] if lbn is not None else 0):
        e = lbn + i * LEAF_BRUSH_NODE_SIZE
        leaf_count = struct.unpack_from("<h", zone, e + 2)[0]
        if leaf_count > 0:
            o = w.array(_u32(zone, e + 8), leaf_count, 2, 2)
            if o is not None:
                lists[i] = o
    w.array(h(0x54), counts["leafSurfaces"], 4)
    out["verts"] = w.array(h(0x5C), counts["verts"], 12)
    tri_count = counts["tris"]
    out["triIndices"] = w.array(h(0x64), 3 * tri_count, 2, 2)
    w.array(h(0x68), (3 * tri_count + 31) // 32 * 4, 1, 1)
    w.array(h(0x70), counts["borders"], BORDER_SIZE)
    parts = out["partitions"] = w.array(h(0x78), counts["partitions"], PARTITION_SIZE)
    for i in range(counts["partitions"] if parts is not None else 0):
        e = parts + i * PARTITION_SIZE
        # (an inline pointer brings one CollisionBorder: Load_CollisionPartition, db_load.cpp:4401)
        w.array(_u32(zone, e + 8), 1, BORDER_SIZE)
    out["aabbTrees"] = w.array(h(0x80), counts["aabbTrees"], AABB_TREE_SIZE)
    out["cmodels"] = w.array(h(0x88), counts["subModels"], CMODEL_SIZE)
    brushes = out["brushes"] = w.array(h(0x90), counts["brushes"], BRUSH_SIZE, 16)
    inline_sides = {}
    for i in range(counts["brushes"] if brushes is not None else 0):
        inline_sides.update(_read_brush_data(w, brushes + i * BRUSH_SIZE))
    out["inlineSides"] = inline_sides
    w.array(h(0x9C), counts["clusters"] * h(0x98), 1, 1)
    # MapEnts (Load_MapEntsPtr :4229: the 12-byte struct in the temp block)
    out["entityString"] = None
    if is_inline_pointer(h(0xA4)):
        w.push(BLOCK_TEMP)
        w.slot(h(0xA4))
        me = r.pos
        w.struct(MAP_ENTS_SIZE, ASSET_MAP_ENTS)
        w.push(BLOCK_VIRTUAL)
        w.string(_u32(zone, me))
        n = _u32(zone, me + 8)
        text = w.array(_u32(zone, me + 4), n, 1, 1)
        if text is not None:
            out["entityString"] = bytes(zone[text:text + n]).split(b"\0", 1)[0]
        w.pop()
        w.pop()
        out["mapEnts"] = me
    box = w.array(h(0xA8), 1, BRUSH_SIZE, 16)
    if box is not None:
        _read_brush_data(w, box)
    # DynEntityDef lists (Load_DynEntityDef :4145)
    dyn_counts = struct.unpack_from("<2H", zone, pos + 0xF4)
    out["dynEntDefs"] = [None, None]            # stream offset of each list's DynEntityDef array (0: models, 1: brush models)
    for k in range(2):
        defs = out["dynEntDefs"][k] = w.array(h(0xF8 + 4 * k), dyn_counts[k], DYN_ENT_DEF_SIZE)
        for i in range(dyn_counts[k] if defs is not None else 0):
            d = defs + i * DYN_ENT_DEF_SIZE
            w.xmodel(_u32(zone, d + 32), d + 32)
            w.fx(_u32(zone, d + 40), d + 40)
            read_xmodelpieces(w, _u32(zone, d + 44))
            w.physpreset(_u32(zone, d + 48), d + 48)
    for off, size in ((0x100, DYN_ENT_POSE_SIZE), (0x108, DYN_ENT_CLIENT_SIZE), (0x110, DYN_ENT_COLL_SIZE)):
        for k in range(2):                      # dynEntPoseList, dynEntClientList, dynEntCollList
            w.runtime(h(off + 4 * k), dyn_counts[k], size)
    out["dynEntCount"] = dyn_counts
    out["inlineModels"] = w.inline_models       # stream offset of a model pointer field -> name of the XModel loaded there
    out["end"] = r.pos
    return out


def read_clipmap_asset(r):
    """A top-level clipMap_t (asset types 10 and 11) for the sequential parser (Load_clipMap_ptr,
    db_load.cpp:4700: the struct in the temp block)."""
    from .assets import AssetParseError
    from .xmodelstream import AssetWalk
    zone, start = r.data, r.pos
    if start + CLIPMAP_SIZE > len(zone) or _u32(zone, start) in (0, PTR_INSERT) or _u32(zone, start + 4) > 1:
        raise AssetParseError("Not a clipMap_t")
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    w.struct(CLIPMAP_SIZE, ASSET_CLIPMAP_PVS)
    w.push(BLOCK_VIRTUAL)
    clip = read_clipmap(zone, start, w)
    w.pop()
    w.pop()
    r.pos = w.r.pos
    return {"type": ASSET_CLIPMAP_PVS, "typeName": "clipmap_pvs", "name": None, "nameRef": clip["nameRef"],
            "offset": start, "end": r.pos, "clipMap": clip, "allocs": w.allocs, "stringRefs": w.refs,
            "materials": w.materials, "dataRefs": w.data_refs, "assetRefs": w.asset_refs}


def submodel_brushes(zone, cm, k):
    """Brush indices of submodel k (cmodels[k], the "*k" of a brush entity), or None.

    cmodel_t.leaf.leafBrushNode is the root of a small tree in leafbrushNodes:
    a node with leafBrushCount > 0 lists brush indices, a node with 0 or -1
    has two children at node + childOffset[0/1] (both 0: empty).
    """
    if cm["cmodels"] is None or cm["leafBrushNodes"] is None or not 0 < k < cm["counts"]["subModels"]:
        return None
    root = struct.unpack_from("<i", zone, cm["cmodels"] + k * CMODEL_SIZE + 28 + 36)[0]
    result, todo, seen = [], [root], set()
    while todo:
        node = todo.pop()
        if node in seen or not 0 <= node < cm["counts"]["leafBrushNodes"]:
            return None
        seen.add(node)
        e = cm["leafBrushNodes"] + node * LEAF_BRUSH_NODE_SIZE
        count = struct.unpack_from("<h", zone, e + 2)[0]
        if count > 0:
            lst = cm["leafBrushLists"].get(node)
            if lst is None:
                return None                     # a reference into leafbrushes[]: not needed so far
            result.extend(struct.unpack_from("<%dH" % count, zone, lst))
        else:                                   # 0 or -1: inner node (dist, range, childOffset[2])
            c0, c1 = struct.unpack_from("<2H", zone, e + 16)
            if c0 or c1:
                todo += [node + c0, node + c1]
            # else: an empty leaf (a submodel without brushes points to node 0)
    return sorted(set(result))


def _read_brush_data(w, b):
    """Data behind a cbrush_t's pointers; returns {stream offset of the brush: sides offset}."""
    zone = w.zone
    numsides = _u32(zone, b + 28)
    sides = w.array(_u32(zone, b + 32), numsides, BRUSH_SIDE_SIZE)
    for p in w.ptrs(sides, numsides, BRUSH_SIDE_SIZE, 0):
        w.array(p, 1, PLANE_SIZE)
    w.array(_u32(zone, b + 48), 1, 1, 1)           # baseAdjacentSide: inline, it is one byte (Load_cbrush_t :4444)
    return {b: sides} if sides is not None else {}
