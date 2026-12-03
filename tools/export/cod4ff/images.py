"""Materials and images (GfxImage).

Most images are not top-level assets. They are written inline where a
material's texture table first uses them; the sequential parser reads them
there (read_material), and an image that is an asset of its own with the
image reader (smallassets.py).

In CoD4 PC zones, an image usually holds only metadata (name, size,
format). Its pixel data is loaded from images/<name>.iwi in the .iwd
archives (resourceSize = 0). Only images that the linker generated keep
their pixels in the zone, such as reflection probes and lightmaps.

Layouts (IW3 PC, verified on mp_strike.ff):

Material, 80 bytes
    0x00  ptr     info.name
    0x04  u8      info.gameFlags
    0x05  u8      info.sortKey
    0x06  u8      info.textureAtlasRowCount
    0x07  u8      info.textureAtlasColumnCount
    0x08  u8[8]   info.drawSurf
    0x10  u32     info.surfaceTypeBits
    0x14  u16     info.hashIndex        (+2 padding)
    0x18  u8[34]  stateBitsEntry        index into stateBitsTable or 0xFF
    0x3A  u8      textureCount
    0x3B  u8      constantCount
    0x3C  u8      stateBitsCount
    0x3D  u8      stateFlags
    0x3E  u8      cameraRegion          (+1 padding)
    0x40  ptr     techniqueSet          (asset pointer, usually a reference)
    0x44  ptr     textureTable          MaterialTextureDef[textureCount]
    0x48  ptr     constantTable         MaterialConstantDef[constantCount]
    0x4C  ptr     stateBitsTable        GfxStateBits[stateBitsCount]
    -> name\\0, [techniqueSet], textureTable + the images, constantTable, stateBitsTable

MaterialTextureDef, 12 bytes
    0x00  u32     nameHash              hash of the sampler name, e.g. "colorMap"
    0x04  char    nameStart             first letter of that name ('c')
    0x05  char    nameEnd               last letter ('p')
    0x06  u8      samplerState
    0x07  u8      semantic              TS_*; 11 = water map
    0x08  ptr     image (or water_t* for the water semantic)

GfxImage, 36 bytes
    0x00  u32     mapType               3 = 2D, 4 = 3D, 5 = cube
    0x04  ptr     texture.loadDef
    0x08  u8[2]   picmip
    0x0A  u8      noPicmip
    0x0B  u8      semantic
    0x0C  u8      track                 (+3 padding)
    0x10  u32[2]  cardMemory            bytes the texture needs on the card
    0x18  u16     width
    0x1A  u16     height
    0x1C  u16     depth
    0x1E  u8      category              IMG_CATEGORY_*
    0x1F  u8      delayLoadPixels
    0x20  ptr     name
    -> name\\0 (the name is loaded before the texture), then the loadDef

GfxImageLoadDef, 16 bytes + data
    0x00  u8      levelCount            0 = full mip chain
    0x01  u8      flags                 0x02 no mipmaps, 0x04 cube, 0x08 volume
    0x02  u16[3]  dimensions
    0x08  u32     format                D3DFORMAT (21 = A8R8G8B8, "DXT1", ...)
    0x0C  u32     resourceSize
    0x10  u8[]    data                  resourceSize bytes, in DDS order

water_t, 68 bytes (+ M*N complex_s H0, M*N float wTerm, then the image)
"""

import re
import struct

from .assetnames import _placeholder
from .assets import AssetParseError, AssetReader, UnsupportedAsset
from .blockwalk import POP_TEMP, PUSH_TEMP, StreamWalker
from .dds import ImageError, iwi_to_dds, zone_image_to_dds
from .extraction import safe_path
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL, ZoneReader, is_block_reference, is_inline_pointer

ASSET_MATERIAL = 4
ASSET_IMAGE = 6

MATERIAL_SIZE = 80
IMAGE_SIZE = 36
LOAD_DEF_HEADER_SIZE = 16
TEXTURE_DEF_SIZE = 12   # MaterialTextureDef
WATER_SIZE = 68         # water_t
CONSTANT_DEF_SIZE = 32   # MaterialConstantDef: nameHash, name[12], float literal[4]
STATE_BITS_SIZE = 8      # GfxStateBits: u32 loadBits[2]

MAX_NAME_LEN = 256
MAX_TEXTURES = 32
MAX_CONSTANTS = 32
STATE_BITS_ENTRY_COUNT = 34
TS_WATER_MAP = 11
IMG_CATEGORY_LOAD_FROM_FILE = 3

MAP_TYPE_NAMES = {3: "2d", 4: "3d", 5: "cube"}
SEMANTIC_NAMES = {0: "2d", 1: "function", 2: "colorMap", 5: "normalMap", 8: "specularMap",
                  11: "waterMap"}
CATEGORY_NAMES = {0: "unknown", 1: "auto_generated", 2: "lightmap", 3: "load_from_file",
                  4: "raw", 5: "water", 6: "render_target", 7: "temp"}

D3DFMT_NAMES = {21: "A8R8G8B8", 22: "X8R8G8B8", 23: "R5G6B5", 25: "A1R5G5B5", 26: "A4R4G4B4",
                28: "A8", 50: "L8", 51: "A8L8", 81: "L16", 111: "R16F", 112: "G16R16F",
                113: "A16B16G16R16F", 114: "R32F"}

_NAME_RE = re.compile(r"^[\x21-\x7e][\x20-\x7e]*$")


def d3d_format_name(value):
    """D3DFORMAT as text: FourCC codes ("DXT1") or the D3DFMT name."""
    if value > 0xFF:
        code = value.to_bytes(4, "little")
        if all(0x20 < c < 0x7F for c in code):
            return code.decode("ascii")
    return D3DFMT_NAMES.get(value, "D3DFMT_%d" % value)


# --------------------------------------------------------------------------
# Readers
# --------------------------------------------------------------------------

def read_gfx_image(r):
    """Read a GfxImage struct plus its name and loadDef. See the module docstring."""
    a = AssetReader(r)
    start = r.pos
    map_type = r.u32()
    texture_ptr = r.u32()
    r.skip(2)                       # picmip
    no_picmip = r.u8()
    semantic = r.u8()
    r.skip(4)                       # track + padding
    card_memory = r.u32()
    r.skip(4)
    width, height, depth = r.u16(), r.u16(), r.u16()
    category = r.u8()
    delay_load = r.u8()
    name_ptr = r.u32()
    if (map_type == 0 and texture_ptr == PTR_NULL and name_ptr == PTR_FOLLOWING
            and not any(r.data[start:start + IMAGE_SIZE - 4]) and r.data[r.pos:r.pos + 1] == b","):
        # ',name' placeholder of an image from another zone (all fields zero
        # except the name pointer, which is the last field of GfxImage)
        name = a.string(MAX_NAME_LEN).decode("latin-1")
        return {"type": ASSET_IMAGE, "typeName": "image", "name": name, "nameRef": None,
                "offset": start, "end": r.pos, "mapType": 0, "width": 0, "height": 0,
                "depth": 0, "category": 0, "semantic": 0, "cardMemory": 0, "loadDef": None,
                "placeholder": True, "allocs": _temp_frame(start, [[4, IMAGE_SIZE, start, None, ASSET_IMAGE]] + a.allocs, r.pos)}
    if (map_type not in MAP_TYPE_NAMES or not (1 <= width <= 8192 and 1 <= height <= 8192)
            or not 1 <= depth <= 1024 or category > 7 or no_picmip > 1 or delay_load > 1):
        raise AssetParseError("Not a GfxImage")

    name, name_ref = None, None
    if is_inline_pointer(name_ptr):
        name = a.string(MAX_NAME_LEN).decode("latin-1")
        if not _NAME_RE.match(name):
            raise AssetParseError("Implausible image name")
    elif is_block_reference(name_ptr):
        name_ref = name_ptr         # the same string was stored earlier
    elif name_ptr != PTR_NULL:
        raise AssetParseError("Invalid image name pointer")

    load_def = None
    if is_inline_pointer(texture_ptr):
        if texture_ptr == PTR_INSERT:
            # insert pointer: the loader keeps a pointer slot for later references
            a.allocs.append([4, 4, r.pos, None, "insertSlot"])
        # the load definition and the pixels behind it are loaded in the temp block
        # (Load_GfxTextureLoad, db_load.cpp:2084: DB_PushStreamPos(0); Load_GfxImageLoadDef)
        a.allocs.append([0, 0, r.pos, None, PUSH_TEMP])
        a.allocs.append([4, LOAD_DEF_HEADER_SIZE, r.pos, None, "loadDef"])
        level_count, flags = r.u8(), r.u8()
        dims = (r.u16(), r.u16(), r.u16())
        fmt = r.u32()
        size = r.u32()
        if dims != (width, height, depth) or size > r.remaining():
            raise AssetParseError("GfxImageLoadDef does not match the image")
        load_def = {"levelCount": level_count, "flags": flags, "format": fmt,
                    "resourceSize": size, "dataOffset": r.pos}
        a.allocs.append([1, size, r.pos, None, "temp"])
        r.skip(size)
        a.allocs.append([0, 0, r.pos, None, POP_TEMP])
    elif texture_ptr != PTR_NULL and not is_block_reference(texture_ptr):
        raise AssetParseError("Invalid image texture pointer")

    return {"type": ASSET_IMAGE, "typeName": "image", "name": name, "nameRef": name_ref,
            "offset": start, "end": r.pos, "mapType": map_type, "width": width, "height": height,
            "depth": depth, "category": category, "semantic": semantic,
            "cardMemory": card_memory, "loadDef": load_def,
            "allocs": _temp_frame(start, [[4, IMAGE_SIZE, start, None, ASSET_IMAGE]] + a.allocs, r.pos)}


def _temp_frame(start, allocs, end):
    """An asset loaded through its pointer: the struct is allocated in the temp block, and the
    temp block is released again when the asset is loaded (Load_<Type>Ptr: DB_PushStreamPos(0)
    ... DB_PopStreamPos()). The two markers let blockwalk.block_sizes() follow that."""
    return [[0, 0, start, None, PUSH_TEMP]] + allocs + [[0, 0, end, None, POP_TEMP]]


def _read_water(r):
    """water_t with its arrays; returns the image record (or None)."""
    r.skip(4)                                   # writable.floatTime
    h0_ptr, wterm_ptr = r.u32(), r.u32()
    m, n = r.i32(), r.i32()
    if not (0 <= m <= 1024 and 0 <= n <= 1024):
        raise AssetParseError("Implausible water_t size")
    r.skip(4 * 4 + 8 + 4 + 16)                  # Lx, Lz, gravity, windvel, winddir, amplitude, codeConstant
    image_ptr = r.u32()
    # (a later material with the same water map points to this struct)
    allocs = [[4, WATER_SIZE, r.pos - WATER_SIZE, ("water", None)]]
    if is_inline_pointer(h0_ptr):
        allocs.append([4, m * n * 8, r.pos, None])
        r.skip(m * n * 8)
    if is_inline_pointer(wterm_ptr):
        allocs.append([4, m * n * 4, r.pos, None])
        r.skip(m * n * 4)
    image = read_gfx_image(r) if is_inline_pointer(image_ptr) else None
    return image, allocs + (image["allocs"] if image else [])


def read_material(r, techset_reader=None):
    """Read a Material with its texture table (including inline images).

    Returns a record with "textures": [{semantic, nameStart, nameEnd, nameHash,
    image, imageRef}] where image is an image record, or None if the image
    was stored earlier (then imageRef is the reference), the state bits, the
    constants and surfaceTypeBits. Raises UnsupportedAsset if the technique
    set is stored inline, because we cannot skip over it.

    Reference targets in "allocs": the image fields of the texture table and
    the insert slots of the images, each with the value ("image", image
    record). A later material that uses an image loaded here holds a reference
    to that field (the engine's Load_GfxImagePtr: DB_ConvertOffsetToAlias), or
    to the slot when the image came through an insert pointer.
    """
    start = r.pos
    name_ptr = r.u32()
    r.skip(12)                                  # rest of MaterialInfo: flags, sort key, atlas, drawSurf
    surface_type_bits = r.u32()                 # 1 << surface type (bullet impacts)
    r.skip(4)                                   # hashIndex
    state_bits_entry = r.read_bytes(STATE_BITS_ENTRY_COUNT)
    texture_count, constant_count, state_bits_count = r.u8(), r.u8(), r.u8()
    r.skip(1)                                   # stateFlags
    camera_region = r.u8()
    r.skip(1)
    techset_ptr, texture_ptr, constant_ptr, state_bits_ptr = r.u32(), r.u32(), r.u32(), r.u32()

    if (not (is_inline_pointer(name_ptr) or is_block_reference(name_ptr))
            or texture_count > MAX_TEXTURES or constant_count > MAX_CONSTANTS
            or state_bits_count > STATE_BITS_ENTRY_COUNT or camera_region > 3
            or any(b != 0xFF and b >= state_bits_count for b in state_bits_entry)):
        raise AssetParseError("Not a Material")
    name, name_ref = None, None
    allocs = [[4, MATERIAL_SIZE, start, None, ASSET_MATERIAL]]
    if is_inline_pointer(name_ptr):
        a = AssetReader(r)
        name = a.string(MAX_NAME_LEN).decode("latin-1")
        allocs += a.allocs
        if not _NAME_RE.match(name):
            raise AssetParseError("Implausible material name")
    else:
        # The name repeats a string stored earlier, e.g. a stringtable cell
        # ("rank_pvt4" in mp/rankicontable.csv); resolved via refs.py later.
        name_ref = name_ptr
    techset = None
    if is_inline_pointer(techset_ptr):
        # the material brings its technique set along: read by the caller's reader
        # (techset.read_techniqueset_ptr)
        if techset_reader is None:
            raise UnsupportedAsset("material %r has an inline technique set" % name)
        walker = StreamWalker(r)
        techset = techset_reader(walker, techset_ptr)
        allocs += walker.allocs

    textures = None
    table_alloc = None
    if texture_count and is_inline_pointer(texture_ptr):
        fields = {}         # offset in the table -> ("image", image record), filled in below
        table_alloc = [4, texture_count * TEXTURE_DEF_SIZE, r.pos, fields]
        allocs.append(table_alloc)
        defs = []
        for _ in range(texture_count):
            name_hash = r.u32()
            name_start, name_end, _sampler, semantic = r.u8(), r.u8(), r.u8(), r.u8()
            defs.append([name_hash, name_start, name_end, semantic, r.u32()])
        textures = []
        for i, (name_hash, name_start, name_end, semantic, ptr) in enumerate(defs):
            image = None
            if is_inline_pointer(ptr):
                if semantic == TS_WATER_MAP:
                    image, water_allocs = _read_water(r)
                    allocs += water_allocs
                else:
                    # the image struct is in the temp block; an insert pointer allocates its
                    # 4-byte slot in the virtual block before the image's name (DB_InsertPointer)
                    slot = [4, 4, r.pos, None, "insertSlot"] if ptr == PTR_INSERT else None
                    image = read_gfx_image(r)
                    # (the image's allocations start with the temp marker and its struct)
                    head, rest = image["allocs"][:2], image["allocs"][2:]
                    if slot:
                        slot[3] = ("image", image)
                    allocs += head + ([slot] if slot else []) + rest
                    fields[TEXTURE_DEF_SIZE * i + 8] = ("image", image)
            textures.append({"semantic": semantic, "nameStart": chr(name_start), "nameHash": name_hash,
                             "nameEnd": chr(name_end), "image": image,
                             "imageRef": ptr if image is None and is_block_reference(ptr) else None})
    constants = []
    constants_offset = None
    if constant_count and is_inline_pointer(constant_ptr):
        constants_offset = r.pos
        allocs.append([16, constant_count * CONSTANT_DEF_SIZE, r.pos, None])
        for _ in range(constant_count):         # envMapParms, colorTint, ...
            r.u32()
            cname = bytes(r.data[r.pos:r.pos + 12]).split(b"\0", 1)[0].decode("latin-1")
            r.skip(12)
            constants.append({"name": cname, "value": [r.f32() for _ in range(4)]})
    if state_bits_count and is_inline_pointer(state_bits_ptr):
        allocs.append([4, state_bits_count * STATE_BITS_SIZE, r.pos, None])
        # alpha test, blending, culling ... per technique (stateBitsEntry indexes this table)
        state_bits = [[r.u32(), r.u32()] for _ in range(state_bits_count)]
    else:
        state_bits = None

    return {"type": ASSET_MATERIAL, "typeName": "material", "name": name, "nameRef": name_ref,
            "offset": start, "end": r.pos, "textureCount": texture_count, "textures": textures,
            "techsetRef": techset_ptr if is_block_reference(techset_ptr) else None,
            "stateBitsEntry": list(state_bits_entry), "stateBits": state_bits,
            "constantCount": constant_count, "constantsOffset": constants_offset,
            "constants": constants, "surfaceTypeBits": surface_type_bits,
            "techniqueSet": techset,
            "allocs": _temp_frame(start, allocs, r.pos), "tableAlloc": table_alloc}


# --------------------------------------------------------------------------
# Collecting the results
# --------------------------------------------------------------------------

def resolve_names(materials, images, strings):
    """Fill in names that are references, using the StringLookup from refs.py."""
    for rec in list(materials) + list(images):
        if rec["name"] is None and rec["nameRef"] is not None:
            s = strings.get(rec["nameRef"])
            if s is not None:
                rec["name"] = s.decode("latin-1")
                rec["nameSource"] = "reference"


def loaded_materials_and_images(zone, records, techset_reader=None):
    """The materials and images of a zone from the records of the sequential pass:
    (materials, images), lists of read_material / read_gfx_image records.

    Every Material and GfxImage struct the pass loaded - an entry of the asset list or one
    stored inside a model, an effect, a menu, a weapon, a font, a light definition, the map -
    is an allocation tagged with its asset type in the record that loaded it. Each is read
    again at that place, so the lists hold exactly the materials and images of the zone: none
    is missed because its bytes fit no pattern, and no bytes of something else (a menu item,
    lightmap pixels) pass for a material. A ',name' placeholder material (a material of another
    zone) is left out, as the scan leaves it out; a placeholder image is listed, as it is when
    a material holds it.
    """
    places = {ASSET_MATERIAL: [], ASSET_IMAGE: []}
    seen = set()
    for rec in records:
        for a in rec.get("allocs") or ():
            if len(a) >= 5 and a[4] in places and a[1] == (MATERIAL_SIZE if a[4] == ASSET_MATERIAL else IMAGE_SIZE)                     and (a[4], a[2]) not in seen:
                seen.add((a[4], a[2]))
                places[a[4]].append(a[2])
    materials = [read_material(ZoneReader(zone, pos), techset_reader) for pos in places[ASSET_MATERIAL]
                 if any(zone[pos + 4:pos + MATERIAL_SIZE])]
    nested = {t["image"]["offset"] for m in materials for t in (m["textures"] or []) if t["image"]}
    images = [read_gfx_image(ZoneReader(zone, pos)) for pos in places[ASSET_IMAGE] if pos not in nested]
    return materials, images


def collect_images(materials, images, strings):
    """Combine images from material texture tables and top-level images.

    Returns (materials, images): both sorted by offset and unique; nested
    images are included in the image list. Every image gets "material" (the
    first material that contains it) and "nameSource":
        "inline"     name stored with the image
        "reference"  name resolved from a string reference
        None         no name known (a reference into what the pass did not read)
    """
    materials = sorted({m["offset"]: m for m in materials}.values(), key=lambda m: m["offset"])
    nested = [t["image"] for m in materials for t in (m["textures"] or []) if t["image"]]
    for rec in materials + nested + list(images):
        rec.setdefault("nameSource", "inline" if rec["name"] else None)
    resolve_names(materials, nested + list(images), strings)

    by_offset = {}
    for mat in materials:
        for tex in mat["textures"] or []:
            img = tex["image"]
            if img is None or img["offset"] in by_offset:
                continue
            img["material"] = mat["name"]
            by_offset[img["offset"]] = img
    for img in images:
        if img["offset"] not in by_offset:
            img["material"] = None
            by_offset[img["offset"]] = img
    return materials, [by_offset[o] for o in sorted(by_offset)]


# --------------------------------------------------------------------------
# Output
# --------------------------------------------------------------------------

def build_image_output(materials, images, zone, iwd=None):
    """Create the DDS files and the info.json lists for images and materials.

    Pixel data comes from the zone (embedded images) or, if an IwdIndex is
    given, from images/<name>.iwi in the .iwd archives.
    Returns (image_infos, material_infos, files, stats).
    """
    files = []
    used = set()
    infos = []
    stats = {"images": len(images), "named": 0, "embedded": 0, "fromIwd": 0,
             "notInIwd": 0, "failed": 0, "materials": len(materials)}
    for img in images:
        load_def = img["loadDef"]
        info = {
            "name": img["name"],
            "nameSource": img["nameSource"],
            "material": img["material"],
            "mapType": MAP_TYPE_NAMES.get(img["mapType"]),
            "width": img["width"], "height": img["height"], "depth": img["depth"],
            "format": d3d_format_name(load_def["format"]) if load_def else None,
            "category": CATEGORY_NAMES.get(img["category"]),
            "semantic": SEMANTIC_NAMES.get(img["semantic"], img["semantic"]),
            "embeddedBytes": load_def["resourceSize"] if load_def else 0,
            "source": None, "archive": None, "file": None, "error": None,
        }
        infos.append(info)
        if img["name"] is None:
            continue
        stats["named"] += 1
        # a ',name' placeholder: the image belongs to another zone; its pixels are in the archives
        # like any other image's (the placeholder has no category)
        placeholder = bool(img.get("placeholder"))
        file_name = img["name"][1:] if placeholder else img["name"]
        path = "images/" + safe_path(file_name) + ".dds"
        if path.lower() in used:
            continue                    # the same image stored twice: keep the first
        try:
            if info["embeddedBytes"]:
                data = zone_image_to_dds(img, zone)
                info["source"] = "zone"
                stats["embedded"] += 1
            elif img["category"] != IMG_CATEGORY_LOAD_FROM_FILE and not placeholder:
                info["error"] = "no pixel data: the game creates this image at runtime"
                continue
            elif iwd is not None:
                iwi_path = "images/%s.iwi" % file_name
                raw = iwd.read(iwi_path)
                if raw is None:
                    stats["notInIwd"] += 1
                    info["error"] = "not found in the .iwd archives"
                    continue
                data, _ = iwi_to_dds(raw)
                info["source"] = "iwd"
                info["archive"] = iwd.find(iwi_path)[0]
                stats["fromIwd"] += 1
            else:
                if placeholder:
                    info["error"] = "defined in another zone (a ',name' placeholder)"
                continue
        except ImageError as e:
            info["error"] = str(e)
            stats["failed"] += 1
            continue
        used.add(path.lower())
        info["file"] = path
        files.append({"path": path, "data": data})

    material_infos = []
    for mat in materials:
        material_infos.append({
            "name": mat["name"],
            "nameSource": mat["nameSource"],
            "textures": None if mat["textures"] is None else [
                {"sampler": t["nameStart"] + ".." + t["nameEnd"],
                 "semantic": SEMANTIC_NAMES.get(t["semantic"], t["semantic"]),
                 "image": t["image"]["name"] if t["image"] else None,
                 "imageRef": t.get("imageRef"),
                 "imageNameRef": t["image"]["nameRef"] if t["image"] and not t["image"]["name"] else None}
                for t in mat["textures"]],
            "stateBitsEntry": mat.get("stateBitsEntry"),
            "stateBits": mat.get("stateBits"),
            "constants": mat.get("constants"),
            "surfaceTypeBits": mat.get("surfaceTypeBits"),
        })
    return infos, material_infos, files, stats


def read_material_inline(r, techset_reader=None):
    """A material pointed to by an inline pointer: a ',name' placeholder or a full material.

    Returns (name or None, name reference or None, record or None).
    """
    name = _placeholder(r.data, r.pos, 80)
    if name is not None:
        r.skip(80)
        pos = r.pos
        r.cstring()
        return name, None, {"placeholder": True, "name": name, "nameRef": None,
                            "allocs": _temp_frame(pos - MATERIAL_SIZE, [
                                [4, MATERIAL_SIZE, pos - MATERIAL_SIZE, None, ASSET_MATERIAL],
                                [1, len(name) + 1, pos, True]], r.pos)}
    zone, start = r.data, r.pos
    if start + MATERIAL_SIZE <= len(zone) and not any(zone[start + 4:start + MATERIAL_SIZE]):
        name_ptr = struct.unpack_from("<I", zone, start)[0]
        if is_block_reference(name_ptr):
            # a placeholder whose ',name' the zone stored before: only the empty struct is here
            # (common.ff: a menu item's background)
            r.skip(MATERIAL_SIZE)
            return None, name_ptr, {"placeholder": True, "name": None, "nameRef": name_ptr,
                                    "allocs": _temp_frame(start, [[4, MATERIAL_SIZE, start, None, ASSET_MATERIAL]],
                                                          r.pos)}
    rec = read_material(r, techset_reader)
    return rec["name"], rec["nameRef"], rec


def read_material_asset(r):
    """A top-level material (asset type 4) for the sequential parser."""
    start = r.pos
    name, name_ref, rec = read_material_inline(r)
    if rec.get("placeholder"):
        rec.update({"type": ASSET_MATERIAL, "typeName": "material", "offset": start,
                    "end": r.pos, "textureCount": 0, "textures": []})
    return rec
