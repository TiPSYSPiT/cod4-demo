"""GfxWorld (asset type 16): the render geometry of a map.

A map zone holds exactly one GfxWorld. Its name is a reference to the
".d3dbsp" name that comworld stored before. The sequential parser reads it
when it comes to its entry of the asset list (read_gfxworld_asset), forward
in stream order (read_gfxworld). Only the parts needed for the geometry
export are kept; everything else is stepped over with its exact size, so the
read ends precisely at the next asset (gameworld_mp / gameworld_sp).

Stream order (IW3 PC, 732-byte struct, verified on mp_strike.ff):
fields in declaration order, except that vd (the vertices) and vld are
written right after materialMemory (the loader pulls a reordered group of
fields to the position of the first one of the group). Arrays of structs are written as one block,
followed by the data behind each element's pointers, element by element.
Pointers into XFILE_BLOCK_RUNTIME (textures, visibility bits, ...) have no
data in the stream.

GfxWorld, 732 bytes (offsets of the fields that matter here)
    0x000  ptr     name
    0x004  ptr     baseName
    0x008  i32     planeCount
    0x00C  i32     nodeCount
    0x010  i32     indexCount
    0x014  ptr     indices               u16[indexCount]
    0x018  i32     surfaceCount
    0x020  i32     skySurfCount
    0x024  ptr     skyStartSurfs         i32[skySurfCount]
    0x028  ptr     skyImage              GfxImage
    0x030  u32     vertexCount
    0x034  ptr     vd.vertices           GfxWorldVertex[vertexCount] (44 bytes)
    0x03C  u32     vertexLayerDataSize
    0x040  ptr     vld.data              u8[vertexLayerDataSize]
    0x048  SunLightParseParams (128 bytes)
    0x0C8  ptr     sunLight              GfxLight (64 bytes)
    0x0DC  u32     primaryLightCount
    0x0E0  i32     cullGroupCount
    0x0E4  u32     reflectionProbeCount
    0x0E8  ptr     reflectionProbes      GfxReflectionProbe[] (16 bytes)
    0x0F0  GfxWorldDpvsPlanes {cellCount, planes (cplane_s, 20 bytes), nodes (u16), sceneEntCellBits}
    0x104  ptr     cells                 GfxCell[cellCount] (56 bytes)
    0x108  i32     lightmapCount
    0x10C  ptr     lightmaps             GfxLightmapArray[] {primary, secondary image}
    0x110  GfxLightGrid (56 bytes)
    0x150  i32     modelCount
    0x154  ptr     models                GfxBrushModel[] (56 bytes)
    0x158  f32[3]  mins, f32[3] maxs
    0x174  i32     materialMemoryCount
    0x178  ptr     materialMemory        MaterialMemory[] {Material*, int}
    0x17C  sunflare_t (96 bytes; spriteMaterial, flareMaterial)
    0x1DC  f32[16] outdoorLookupMatrix
    0x21C  ptr     outdoorImage
    0x23C  ptr     shadowGeom            GfxShadowGeometry[primaryLightCount]
    0x240  ptr     lightRegion           GfxLightRegion[primaryLightCount]
    0x244  GfxWorldDpvsStatic (104 bytes)
    0x2AC  GfxWorldDpvsDynamic (48 bytes, runtime data only)

GfxSurface, 48 bytes
    0x00  i32     tris.vertexLayerData
    0x04  i32     tris.firstVertex
    0x08  u16     tris.vertexCount
    0x0A  u16     tris.triCount
    0x0C  i32     tris.baseIndex      first index in indices[]; the indices are
                                      relative to firstVertex
    0x10  ptr     material
    0x14  u8      lightmapIndex, reflectionProbeIndex, primaryLightIndex, flags
    0x18  f32[6]  bounds

GfxStaticModelDrawInst, 76 bytes
    0x00  f32     cullDist
    0x04  f32[3]  placement.origin
    0x10  f32[9]  placement.axis
    0x34  f32     placement.scale
    0x38  ptr     model (XModel)
"""

import struct

from .blockwalk import BLOCK_RUNTIME, BLOCK_TEMP, BLOCK_VIRTUAL, StreamWalker
from .images import read_gfx_image, read_material_inline
from .zone import PTR_INSERT, ZoneError, ZoneReader, is_inline_pointer

ASSET_GFXWORLD, ASSET_LIGHT_DEF = 16, 17
GFXWORLD_SIZE = 732
VERTEX_SIZE = 44
SURFACE_SIZE = 48
SMODEL_DRAW_INST_SIZE = 76

# sizes of the arrays that are only skipped
PLANE_SIZE = 20
LIGHT_SIZE = 64
LIGHT_DEF_SIZE = 16
REFLECTION_PROBE_SIZE = 16
CELL_SIZE = 56
AABB_TREE_SIZE = 44
PORTAL_SIZE = 68
LIGHTMAP_ARRAY_SIZE = 8
LIGHT_GRID_ENTRY_SIZE = 4
LIGHT_GRID_COLORS_SIZE = 168
BRUSH_MODEL_SIZE = 56
SHADOW_GEOM_SIZE = 12
LIGHT_REGION_SIZE = 8
LIGHT_REGION_HULL_SIZE = 80
LIGHT_REGION_AXIS_SIZE = 20
STATIC_MODEL_INST_SIZE = 28
CULL_GROUP_SIZE = 32
MATERIAL_MEMORY_SIZE = 8


class GeometryError(ZoneError):
    """The map geometry could not be read."""


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


class _Walk(StreamWalker):
    """Forward reader over the data behind the pointers of a struct.

    The stream walker (blockwalk.StreamWalker) with the method names of the
    map readers: an array or string is only read when its pointer is inline,
    and the layout is only recorded on request (record=True).
    """

    def __init__(self, zone, pos, record=False):
        super().__init__(ZoneReader(zone, pos), record)     # allocs: memory layout, in the format of assets.py
        self.materials = []         # inline Material records
        self.images = []            # inline GfxImage records
        self.inline_materials = {}  # stream offset of the pointer field -> name
        self.inline_models = {}     # stream offset of the pointer field -> XModel name

    def array(self, ptr, count, size, align=4, block=None):
        """Skip an array behind ptr; returns its stream offset or None.

        block: a tag for data outside the virtual block ("vertex", "index").
        """
        if not is_inline_pointer(ptr) or count <= 0:
            return None
        start = self.r.pos
        self.slot(ptr)
        if self.allocs is not None:
            self.allocs.append([align, count * size, start, None] + ([block] if block else []))
        self.r.skip(count * size)
        return start

    def slot(self, ptr):
        """An insert pointer adds a pointer slot in front of the data."""
        if ptr == PTR_INSERT and self.allocs is not None:
            self.allocs.append([4, 4, self.r.pos, None, "insertSlot"])

    def struct(self, size, tag):
        """A struct outside the virtual block (it only takes up stream bytes)."""
        if self.allocs is not None:
            self.allocs.append([4, size, self.r.pos, None, tag])
        self.r.skip(size)

    def string(self, ptr):
        if not is_inline_pointer(ptr):
            return None
        start = self.r.pos
        text = self.r.cstring(1024)
        if self.allocs is not None:
            self.allocs.append([1, self.r.pos - start, start, True])
        return text

    def image(self, ptr):
        if is_inline_pointer(ptr):
            self.images.append(read_gfx_image(self.r))

    def material(self, ptr, field_pos):
        """A Material pointer; inline materials are read and remembered by field position."""
        if is_inline_pointer(ptr):
            self.slot(ptr)
            name, _, rec = read_material_inline(self.r)
            self.inline_materials[field_pos] = name
            self.materials.append(rec)
            if self.allocs is not None:
                self.allocs += rec["allocs"]

    def xmodel(self, ptr, field_pos):
        """An XModel pointer; inline models are stepped over and remembered by field position."""
        if is_inline_pointer(ptr):
            from .xmodelstream import read_xmodel
            self.inline_models[field_pos] = read_xmodel(self)

    def physpreset(self, ptr, field_pos=None):
        if is_inline_pointer(ptr):
            from .xmodelstream import read_physpreset
            read_physpreset(self)

    def runtime(self, ptr, count, size, align=4):
        """An array of the runtime block (DB_PushStreamPos(1) ... DB_PopStreamPos()): reserved
        there when its pointer is not null; none of it is in the stream."""
        if ptr and self.allocs is not None:
            self.push(BLOCK_RUNTIME)
            self.allocs.append([align, max(count, 0) * size, self.r.pos, None, "runtime"])
            self.pop()

    def lightdef(self, ptr):
        """A GfxLightDef behind a pointer (Load_GfxLightDefPtr, db_load.cpp:2780): 16 bytes in the
        temp block {name, image, samplerState, lmapLookupStart}, then the name and the image."""
        if is_inline_pointer(ptr):
            self.push(BLOCK_TEMP)
            self.slot(ptr)
            d = self.r.pos
            self.struct(LIGHT_DEF_SIZE, ASSET_LIGHT_DEF)
            self.push(BLOCK_VIRTUAL)
            self.string(_u32(self.zone, d))
            self.image(_u32(self.zone, d + 4))
            self.pop()
            self.pop()

    def fx(self, ptr, field_pos):
        """An effect behind a handle (Load_FxEffectDefHandle, db_load.cpp:3777), stepped over."""
        if is_inline_pointer(ptr):
            from .fx import read_fx_record
            self.push(BLOCK_TEMP)
            self.slot(ptr)
            read_fx_record(self)
            self.pop()

    def error(self, message):
        return GeometryError(message)

    def no_asset(self, ptr, what):
        if is_inline_pointer(ptr):
            raise GeometryError("Inline %s at 0x%X is not supported" % (what, self.r.pos))

    def ptrs(self, base, count, size, field):
        """Pointer values of field (byte offset) in each element of an array."""
        if base is None:
            return []
        return [_u32(self.zone, base + i * size + field) for i in range(count)]


def read_gfxworld(zone, pos, w=None):
    """Read the GfxWorld at pos (Load_GfxWorld, db_load.cpp:6774). Returns a dict with offsets
    of the arrays we need.

    w: the walker to read with, positioned behind the 732-byte struct (the sequential parser's,
    which records every allocation with its block and alignment); default: a _Walk that only
    steps over the data. Alignments: 2 for the u16 arrays, 1 for byte arrays, 16 / 128 for some
    runtime arrays, else 4. The arrays of the runtime block (textures, visibility bits, ...)
    are reserved there and have no bytes in the stream.
    """
    h = lambda off, fmt="<I": struct.unpack_from(fmt, zone, pos + off)[0]
    if w is None:
        w = _Walk(zone, pos + GFXWORLD_SIZE)
    r = w.r
    plane_count, node_count, index_count = h(0x08), h(0x0C), h(0x10)
    surface_count, sky_count, vertex_count = h(0x18), h(0x20), h(0x30)
    sun_light_index, primary_light_count, cull_group_count, probe_count = h(0xD8), h(0xDC), h(0xE0), h(0xE4)
    cell_count = h(0xF0)
    lightmap_count, model_count, material_memory_count = h(0x108), h(0x150), h(0x174)
    dpvs = pos + 0x244
    smodel_count, static_surface_count, static_surface_count_no_decal = struct.unpack_from("<3I", zone, dpvs)
    ranges = struct.unpack_from("<6I", zone, dpvs + 12)     # lit, decal, emissive [begin, end)
    smodel_vis_count, surface_vis_count = struct.unpack_from("<2I", zone, dpvs + 0x24)
    dyn = pos + 0x2AC                                       # GfxWorldDpvsDynamic
    dyn_words = struct.unpack_from("<2I", zone, dyn)
    dyn_clients = struct.unpack_from("<2I", zone, dyn + 8)

    out = {"offset": pos, "planeCount": plane_count, "nodeCount": node_count,
           "indexCount": index_count, "surfaceCount": surface_count, "vertexCount": vertex_count,
           "smodelCount": smodel_count, "staticSurfaceCount": static_surface_count,
           "staticSurfaceCountNoDecal": static_surface_count_no_decal,
           "litSurfs": ranges[0:2], "decalSurfs": ranges[2:4], "emissiveSurfs": ranges[4:6],
           "modelCount": model_count, "cellCount": cell_count,
           "mins": struct.unpack_from("<3f", zone, pos + 0x158),
           "maxs": struct.unpack_from("<3f", zone, pos + 0x164),
           "nameRef": h(0x00)}

    w.string(h(0x00))
    out["baseName"] = w.string(h(0x04))
    out["indices"] = w.array(h(0x14), index_count, 2, 2)
    out["skyStartSurfs"] = w.array(h(0x24), sky_count, 4)
    out["skySurfCount"] = sky_count
    image_count = len(w.images)
    w.image(h(0x28))                                        # skyImage
    out["skyImage"] = w.images[image_count]["name"] if len(w.images) > image_count else None
    # vd / vld come last
    sun_light = w.array(h(0xC8), 1, LIGHT_SIZE)
    if sun_light is not None:
        w.lightdef(_u32(zone, sun_light + 60))              # GfxLight.def (Load_GfxLight :2811)
    probes = out["reflectionProbes"] = w.array(h(0xE8), probe_count, REFLECTION_PROBE_SIZE)
    out["reflectionProbeCount"] = probe_count
    for p in w.ptrs(probes, probe_count, REFLECTION_PROBE_SIZE, 12):
        w.image(p)
    w.runtime(h(0xEC), probe_count, 4)                      # reflectionProbeTextures
    # dpvsPlanes (Load_GfxWorldDpvsPlanes :6742)
    out["planes"] = w.array(h(0xF4), plane_count, PLANE_SIZE)
    out["nodes"] = w.array(h(0xF8), node_count, 2, 2)
    w.runtime(h(0xFC), cell_count << 8, 4)                  # sceneEntCellBits
    # cells (Load_GfxCell :6280)
    cells = out["cells"] = w.array(h(0x104), cell_count, CELL_SIZE)
    cell_probes = out["cellProbes"] = []        # per cell: (stream offset of its u8 probe list, count)
    for i in range(cell_count if cells is not None else 0):
        c = cells + i * CELL_SIZE
        tree_count, tree_ptr, portal_count, portal_ptr, cg_count, cg_ptr = struct.unpack_from("<6I", zone, c + 24)
        rp_count, rp_ptr = zone[c + 48], _u32(zone, c + 52)
        trees = w.array(tree_ptr, tree_count, AABB_TREE_SIZE)
        for t in range(tree_count if trees is not None else 0):
            tr = trees + t * AABB_TREE_SIZE
            w.array(_u32(zone, tr + 36), struct.unpack_from("<H", zone, tr + 34)[0], 2, 2)
        portals = w.array(portal_ptr, portal_count, PORTAL_SIZE)
        for p in range(portal_count if portals is not None else 0):
            po = portals + p * PORTAL_SIZE
            w.no_asset(_u32(zone, po + 32), "GfxPortal.cell")
            w.array(_u32(zone, po + 36), zone[po + 40], 12)
        w.array(cg_ptr, cg_count, 4)
        cell_probes.append((w.array(rp_ptr, rp_count, 1, 1), rp_count))
    # lightmaps
    lightmaps = w.array(h(0x10C), lightmap_count, LIGHTMAP_ARRAY_SIZE)
    for i in range(lightmap_count if lightmaps is not None else 0):
        w.image(_u32(zone, lightmaps + 8 * i))
        w.image(_u32(zone, lightmaps + 8 * i + 4))
    # lightGrid (Load_GfxLightGrid :6431)
    lg = pos + 0x110
    grid_mins = struct.unpack_from("<3H", zone, lg + 8)
    grid_maxs = struct.unpack_from("<3H", zone, lg + 14)
    row_axis = _u32(zone, lg + 20)
    if row_axis > 2:
        raise GeometryError("Implausible GfxLightGrid.rowAxis %d" % row_axis)
    # the header fields and the stream offsets of the light grid's four arrays
    out["lightGrid"] = {
        "sunPrimaryLightIndex": _u32(zone, lg + 4), "mins": grid_mins, "maxs": grid_maxs,
        "rowAxis": row_axis, "colAxis": _u32(zone, lg + 24),
        "rowDataStart": w.array(_u32(zone, lg + 28), grid_maxs[row_axis] - grid_mins[row_axis] + 1, 2, 2),
        "rawRowDataSize": _u32(zone, lg + 32), "rawRowData": w.array(_u32(zone, lg + 36), _u32(zone, lg + 32), 1, 1),
        "entryCount": _u32(zone, lg + 40), "entries": w.array(_u32(zone, lg + 44), _u32(zone, lg + 40), LIGHT_GRID_ENTRY_SIZE),
        "colorCount": _u32(zone, lg + 48), "colors": w.array(_u32(zone, lg + 52), _u32(zone, lg + 48), LIGHT_GRID_COLORS_SIZE)}
    w.runtime(h(0x148), lightmap_count, 4)                  # lightmapPrimaryTextures
    w.runtime(h(0x14C), lightmap_count, 4)                  # lightmapSecondaryTextures
    out["models"] = w.array(h(0x154), model_count, BRUSH_MODEL_SIZE)
    mm = w.array(h(0x178), material_memory_count, MATERIAL_MEMORY_SIZE)
    out["materialMemoryOffset"], out["materialMemoryCount"] = mm, material_memory_count
    for i in range(material_memory_count if mm is not None else 0):
        w.material(_u32(zone, mm + 8 * i), mm + 8 * i)
    out["vertices"] = w.array(h(0x34), vertex_count, VERTEX_SIZE)
    w.array(h(0x40), h(0x3C), 1, 1)
    # sunflare_t materials
    w.material(h(0x180), pos + 0x180)
    w.material(h(0x184), pos + 0x184)
    w.image(h(0x21C))                                       # outdoorImage
    lights = primary_light_count - (sun_light_index + 1)    # the lights that are not the sun
    w.runtime(h(0x220), cell_count * ((cell_count + 31) >> 5), 4)   # cellCasterBits
    w.runtime(h(0x224), dyn_clients[0], 6)                  # sceneDynModel
    w.runtime(h(0x228), dyn_clients[1], 4)                  # sceneDynBrush
    w.runtime(h(0x22C), lights << 12, 4)                    # primaryLightEntityShadowVis
    w.runtime(h(0x230), dyn_clients[0] * lights, 4)         # primaryLightDynEntShadowVis[0]
    w.runtime(h(0x234), dyn_clients[1] * lights, 4)         # primaryLightDynEntShadowVis[1]
    w.runtime(h(0x238), dyn_clients[0], 1, 1)               # nonSunPrimaryLightForModelDynEnt
    shadow = w.array(h(0x23C), primary_light_count, SHADOW_GEOM_SIZE)
    for i in range(primary_light_count if shadow is not None else 0):
        s = shadow + i * SHADOW_GEOM_SIZE
        sc, mc = struct.unpack_from("<2H", zone, s)
        w.array(_u32(zone, s + 4), sc, 2, 2)
        w.array(_u32(zone, s + 8), mc, 2, 2)
    regions = w.array(h(0x240), primary_light_count, LIGHT_REGION_SIZE)
    for i in range(primary_light_count if regions is not None else 0):
        g = regions + i * LIGHT_REGION_SIZE
        hull_count = _u32(zone, g)
        hulls = w.array(_u32(zone, g + 4), hull_count, LIGHT_REGION_HULL_SIZE)
        for k in range(hull_count if hulls is not None else 0):
            hu = hulls + k * LIGHT_REGION_HULL_SIZE
            w.array(_u32(zone, hu + 76), _u32(zone, hu + 72), LIGHT_REGION_AXIS_SIZE)
    # dpvs, static (Load_GfxWorldDpvsStatic :6635): the visibility data is runtime
    for k in range(3):
        w.runtime(_u32(zone, dpvs + 0x2C + 4 * k), smodel_count, 1, 1)             # smodelVisData
    for k in range(3):
        w.runtime(_u32(zone, dpvs + 0x38 + 4 * k), static_surface_count, 1, 1)     # surfaceVisData
    w.runtime(_u32(zone, dpvs + 0x44), 2 * smodel_vis_count, 4, 128)               # lodData
    out["sortedSurfIndex"] = w.array(_u32(zone, dpvs + 0x48), static_surface_count + static_surface_count_no_decal, 2, 2)
    out["smodelInsts"] = w.array(_u32(zone, dpvs + 0x4C), smodel_count, STATIC_MODEL_INST_SIZE)
    surfaces = w.array(_u32(zone, dpvs + 0x50), surface_count, SURFACE_SIZE)
    out["surfaces"] = surfaces
    for i in range(surface_count if surfaces is not None else 0):
        f = surfaces + i * SURFACE_SIZE + 16
        w.material(_u32(zone, f), f)
    w.array(_u32(zone, dpvs + 0x54), cull_group_count, CULL_GROUP_SIZE)
    draw = w.array(_u32(zone, dpvs + 0x58), smodel_count, SMODEL_DRAW_INST_SIZE)
    out["smodelDrawInsts"] = draw
    for i in range(smodel_count if draw is not None else 0):
        f = draw + i * SMODEL_DRAW_INST_SIZE + 0x38
        w.xmodel(_u32(zone, f), f)
    w.runtime(_u32(zone, dpvs + 0x5C), static_surface_count, 8)                    # surfaceMaterials
    w.runtime(_u32(zone, dpvs + 0x60), surface_vis_count, 4, 128)                  # surfaceCastsSunShadow
    # dpvs, dynamic (Load_GfxWorldDpvsDynamic :6566): runtime only
    w.runtime(_u32(zone, dyn + 0x10), cell_count * dyn_words[0], 4)                # dynEntCellBits
    w.runtime(_u32(zone, dyn + 0x14), cell_count * dyn_words[1], 4)
    for k in range(3):                                                             # dynEntVisData[0 / 1][k]
        w.runtime(_u32(zone, dyn + 0x18 + 4 * k), 32 * dyn_words[0], 1, 16)
        w.runtime(_u32(zone, dyn + 0x24 + 4 * k), 32 * dyn_words[1], 1, 16)
    out["end"] = r.pos
    out["images"] = w.images
    out["inlineMaterials"] = w.inline_materials
    out["inlineModels"] = w.inline_models
    return out


def read_gfxworld_asset(r):
    """A top-level GfxWorld (asset type 16) for the sequential parser (Load_GfxWorldPtr,
    db_load.cpp:6956: the struct in the temp block)."""
    from .assets import AssetParseError
    from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL
    from .xmodelstream import AssetWalk
    zone, start = r.data, r.pos
    if start + GFXWORLD_SIZE > len(zone) or _u32(zone, start) in (0, PTR_INSERT):
        raise AssetParseError("Not a GfxWorld")
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    w.struct(GFXWORLD_SIZE, ASSET_GFXWORLD)
    w.push(BLOCK_VIRTUAL)
    world = read_gfxworld(zone, start, w)
    w.pop()
    w.pop()
    r.pos = w.r.pos
    return {"type": ASSET_GFXWORLD, "typeName": "gfxworld", "name": None, "nameRef": world["nameRef"],
            "offset": start, "end": r.pos, "world": world, "allocs": w.allocs, "stringRefs": w.refs,
            "materials": w.materials, "dataRefs": w.data_refs, "assetRefs": w.asset_refs}
