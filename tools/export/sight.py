"""The map's sight-blocking collision for the 3D view (cod4-demo): what the light grid's sight traces
test (rb_light.cpp R_IsValidLightGridSample -> CM_BoxSightTrace(0, sample, gridPoint, 0, 0, 0, 8193)).

A sight trace of the world model (cm_trace.cpp CM_BoxSightTrace, model 0) walks the world's BSP and
tests in every leaf
    the brushes whose contents match the mask (CM_SightTraceThroughBrush: the segment against the
        brush's box and its extra side planes; a segment starting inside counts as blocked), and
    the terrain / patch triangles of the leaf's collision AABB trees whose material contents match
        (CM_SightTraceThroughAabbTree, CM_TracePointThroughTriangle: one-sided, hit only from the front).
Brushes of brush entities ("*k" submodels) are not part of the world tree and are left out.

maps3d/<map>/sight.bin (little endian):
    brushes  f32 mins[3], f32 maxs[3], u32 first plane, u32 plane count      (32 bytes)
    planes   f32 normal[3], f32 dist                                           (16 bytes)
    tris     f32 v0[3], v1[3], v2[3]                                           (36 bytes)
"""

import struct

from cod4ff.clipmap import (BRUSH_SIDE_SIZE, BRUSH_SIZE, DMATERIAL_SIZE, LEAF_SIZE, PARTITION_SIZE,
                            AABB_TREE_SIZE, submodel_brushes)
from parser_hooks import zone_offset

MASK = 0x1 | 0x2000          # CONTENTS_SOLID | 0x2000, the mask of R_IsValidLightGridSample (8193)


def _u32(zone, p):
    return struct.unpack_from("<I", zone, p)[0]


def export(res, cm):
    """-> (bytes, meta) of sight.bin. res: the opened map zone, cm: its clip map. A brush's sides are a pointer into
    the clip map's brush side array, a side's plane a pointer into the plane array (the GfxWorld's, loaded before, or
    the clip map's own): each is read where the parser's pass placed it (parser_hooks.zone_offset)."""
    zone = res["zone"]
    counts = cm["counts"]
    B, SIDES = cm["brushes"], cm["brushSides"]

    def at(ptr, what):
        hit = zone_offset(res, ptr)
        if hit is None or hit[1]:
            raise ValueError("%s: the pointer %08x leads nowhere" % (what, ptr))
        return hit[0]

    # brushes of submodels 1.. (brush entities) are not in the world tree
    sub = set()
    for k in range(1, counts["subModels"]):
        sub.update(submodel_brushes(zone, cm, k) or [])

    brush_bytes, plane_bytes = bytearray(), bytearray()
    n_brushes = n_planes = skipped_sub = skipped_contents = 0
    for i in range(counts["brushes"]):
        b = B + i * BRUSH_SIZE
        contents = _u32(zone, b + 12)
        if i in sub:
            skipped_sub += 1
            continue
        if not contents & MASK:
            skipped_contents += 1
            continue
        mins = struct.unpack_from("<3f", zone, b)
        maxs = struct.unpack_from("<3f", zone, b + 16)
        numsides = _u32(zone, b + 28)
        first = n_planes
        if numsides:
            k0 = (at(_u32(zone, b + 32), "brush %d" % i) - SIDES) // BRUSH_SIDE_SIZE
            for k in range(k0, k0 + numsides):
                p = at(_u32(zone, SIDES + k * BRUSH_SIDE_SIZE), "brush side %d" % k)
                plane_bytes += bytes(zone[p:p + 16])
                n_planes += 1
        brush_bytes += struct.pack("<6f2I", *mins, *maxs, first, numsides)
        n_brushes += 1

    # terrain / patches: the AABB trees of the world's leafs whose material blocks sight
    tri_bytes = bytearray()
    n_tris = 0
    if cm["aabbTrees"] is not None and cm["partitions"] is not None and cm["triIndices"] is not None:
        M, T, P = cm["materials"], cm["aabbTrees"], cm["partitions"]
        mat_contents = [_u32(zone, M + m * DMATERIAL_SIZE + 68) for m in range(counts["materials"])]
        roots = set()
        for li in range(counts["leafs"]):
            first, n = struct.unpack_from("<2H", zone, cm["leafs"] + li * LEAF_SIZE)
            roots.update(range(first, first + n))
        verts = cm["verts"]
        seen_parts = set()
        for r in sorted(roots):
            if not mat_contents[struct.unpack_from("<H", zone, T + r * AABB_TREE_SIZE + 24)[0]] & MASK:
                continue
            todo = [r]
            while todo:
                node = todo.pop()
                t = T + node * AABB_TREE_SIZE
                child_count, idx = struct.unpack_from("<HI", zone, t + 26)
                if child_count:
                    todo.extend(range(idx, idx + child_count))
                    continue
                if idx in seen_parts:
                    continue
                seen_parts.add(idx)
                tri_count = zone[P + idx * PARTITION_SIZE]
                first_tri = struct.unpack_from("<i", zone, P + idx * PARTITION_SIZE + 4)[0]
                for ti in range(first_tri, first_tri + tri_count):
                    for v in struct.unpack_from("<3H", zone, cm["triIndices"] + 6 * ti):
                        tri_bytes += bytes(zone[verts + 12 * v: verts + 12 * v + 12])
                    n_tris += 1

    blob = bytes(brush_bytes) + bytes(plane_bytes) + bytes(tri_bytes)
    meta = {"file": "sight.bin", "brushes": n_brushes, "planes": n_planes, "tris": n_tris, "mask": MASK,
            "sections": {"brushes": 0, "planes": len(brush_bytes), "tris": len(brush_bytes) + len(plane_bytes)},
            "skipped": {"submodelBrushes": skipped_sub, "otherContents": skipped_contents},
            "note": "the world's sight-blocking brushes and terrain triangles (contents & 0x2001) for the "
                    "light grid's sight traces (R_IsValidLightGridSample)"}
    return blob, meta
