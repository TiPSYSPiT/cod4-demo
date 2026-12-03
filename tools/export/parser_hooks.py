"""How this project's exporters open a fast file, and what they read from the parser's pass.

tools/export/cod4ff is a generated copy of cod4-ff's parser (vendor_cod4ff.py). The parser reads the whole
asset list of every fast file of the game in sequence, each asset as the game's loader does
(database/db_load.cpp), and so knows every asset, its name and the exact place of every string and struct a
reference can point to; since cod4-ff 0.4.0 it has no pattern scanner and no calibration any more
(docs/findings.md, "The sequential pass of cod4-ff 0.3.0"). The exporters use that pass since 25 November 2026.

    open_fastfile(data, file_name, iwd=None)    cod4ff.loader.open_fastfile with all the parser's readers
    open_file(path)                             the same for a file on disk, shared: every step of a run that asks
                                                for the same fast file gets the one result (a fast file is
                                                decompressed and walked once)

What the exporters take from the result instead of searching the zone themselves (the result's "records": one per
asset of the list, with every allocation the pass made, [alignment, size, zone offset, value, tag]):

    struct_offsets(res, type, size)             where the pass loaded a struct of an asset type - as an entry of the
                                                list or inside another asset (a model inside the map, an effect
                                                inside a weapon): the struct is an allocation tagged with its type
    xmodel_offsets(res), fx_offsets(res)        ... of the XModels (220 bytes) and FxEffectDefs (32 bytes)
    record(res, type name), records(res, ...)   the records of an asset type ("gfxworld", "weapon", "sound" ...)
    world(res), clip_map(res), com_world(res)   the map: cod4ff.gfxworld.read_gfxworld's / clipmap.read_clipmap's
                                                dict as the pass read it, the ComWorld's record
    asset_name(res, pointer)                    what a handle that refers to an asset loaded before stands for: the
                                                name of the list entry or of the asset loaded through the field (or
                                                insert slot) it points to (db_load.cpp DB_ConvertOffsetToAlias)
    string_at(res, pointer)                     the string a string reference points to
    zone_offset(res, pointer)                   where in the zone the data lies that a reference into the virtual
                                                block points to (the parser's block map: cod4ff.blockwalk.BlockMap)
    buffer_places(res)                          where the pass placed every vertex and index array (blocks 7 and 8):
                                                what a model's reference to vertices or triangles loaded before
                                                points to (db_load.cpp Load_XSurface -> DB_ConvertOffsetToPointer)
    rawfile(res, name)                          the text of a rawfile of the zone
"""
from collections import OrderedDict
from pathlib import Path

from cod4ff import loader as _loader
from cod4ff.blockwalk import BLOCK_INDEX, BLOCK_VERTEX
from cod4ff.blockwalk import asset_name as _asset_name

KEEP = 4                # fast files kept open: common_mp.ff, code_post_gfx_mp.ff, the map in work (and one more)
_OPEN = OrderedDict()   # path -> open_fastfile's result


def open_fastfile(data, file_name, iwd=None):
    """cod4ff.loader.open_fastfile as the exporters use it (see the module text)"""
    return _loader.open_fastfile(data, file_name, iwd)


def open_file(path):
    """open_fastfile of a fast file on disk. The result is shared by every caller of a run (the last KEEP files are
    kept): a caller must not change what is in it - the exporters that fill in the materials' records work on a copy
    (export_maps.open_zone)."""
    path = Path(path)
    key = str(path.resolve()).lower()
    res = _OPEN.get(key)
    if res is None:
        res = open_fastfile(path.read_bytes(), path.name)
        res["path"] = path
        _OPEN[key] = res
        while len(_OPEN) > KEEP:
            _OPEN.popitem(last=False)
    else:
        _OPEN.move_to_end(key)
    return res


def struct_offsets(res, asset_type, size):
    """zone offsets of the structs of an asset type the pass loaded, in stream order"""
    out = set()
    for rec in res["records"]:
        for a in rec.get("allocs") or ():
            if len(a) >= 5 and a[4] == asset_type and a[1] == size:
                out.add(a[2])
    return sorted(out)


def xmodel_offsets(res):
    """the XModel structs of the zone (the ',name' placeholders of models of other zones included)"""
    res = res.get("shared", res)
    if "xmodelOffsets" not in res:
        res["xmodelOffsets"] = struct_offsets(res, 3, 220)
    return res["xmodelOffsets"]


def fx_offsets(res):
    """the FxEffectDef structs of the zone (placeholders included)"""
    res = res.get("shared", res)
    if "fxOffsets" not in res:
        res["fxOffsets"] = struct_offsets(res, 25, 32)
    return res["fxOffsets"]


def records(res, *type_names):
    """the pass's records of these asset types, in list order"""
    return [r for r in res["records"] if r["typeName"] in type_names]


def record(res, *type_names):
    """the first record of these asset types, or None"""
    return next((r for r in res["records"] if r["typeName"] in type_names), None)


def world(res):
    """the GfxWorld of a map zone as the pass read it (cod4ff.gfxworld.read_gfxworld's dict), or None"""
    rec = record(res, "gfxworld")
    return rec["world"] if rec else None


def clip_map(res):
    """the clip map of a map zone as the pass read it (cod4ff.clipmap.read_clipmap's dict), or None"""
    rec = record(res, "clipmap", "clipmap_pvs")
    return rec["clipMap"] if rec else None


def com_world(res):
    """the ComWorld record of a map zone (primaryLightCount, primaryLightsAt, lightDefs), or None"""
    return record(res, "comworld")


def asset_name(res, ptr):
    """The name a reference to an asset loaded before stands for (a Material, XModel or effect handle; None: null,
    not a reference, or - in a fast file the pass did not read to its end - not placed). A ',name' placeholder's name
    keeps its comma."""
    return _asset_name(ptr, res["strings"], res["slots"]) if ptr else None


def string_at(res, ptr):
    """the string a string reference points to (None: not placed)"""
    b = res["strings"].get(ptr)
    return b.decode("latin-1") if isinstance(b, (bytes, bytearray)) else None


def buffer_places(res):
    """{block: {block offset: (zone offset, size)}} of the arrays the pass allocated in the vertex block (7) and the
    index block (8)"""
    return {BLOCK_VERTEX: res["blocks"].buffers(BLOCK_VERTEX), BLOCK_INDEX: res["blocks"].buffers(BLOCK_INDEX)}


def zone_offset(res, ptr):
    """Where a reference into the virtual block points, as a zone offset: (zone offset, False) inside data the pass
    read from the stream; (the zone offset right behind the slot's owner, True) for the 4-byte slot of an insert
    pointer, which has no bytes in the stream (the asset loaded through it follows there); None for anything else."""
    at = res["blocks"].zone_offset(ptr)
    if at is not None:
        return at, False
    at = res["blocks"].slot_owner(ptr)
    return (at, True) if at is not None else None


def rawfile(res, name):
    """the text of the zone's rawfile <name> (latin-1), or None"""
    for f in res["files"]:
        if f["path"] == "raw/" + name:
            return f["data"].decode("latin-1")
    return None
