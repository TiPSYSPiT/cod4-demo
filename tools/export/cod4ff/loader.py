"""High-level entry point: bytes of a .ff file -> parse results and output files."""

from .assetnames import AssetSlots
from .assets import SEQUENTIAL_READERS, parse_assets_sequential, read_map_ents
from .assettypes import XFILE_BLOCK_NAMES
from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL, BlockMap, block_sizes
from .extraction import assign_asset_names, asset_coverage, build_output, coverage, merge_records
from .clipmap import read_clipmap_asset
from .fastfile import decompress_zone, read_ff_header
from .fx import read_fx_asset
from .gfxworld import read_gfxworld_asset
from .images import build_image_output, collect_images, loaded_materials_and_images, read_material_asset
from .menu_writer import build_menu_output
from .menus import read_menu_asset, read_menu_list
from .smallassets import (read_font_asset, read_image_asset, read_impactfx_asset, read_lightdef_asset,
                          read_sndcurve_asset)
from .sounds import read_alias_list
from .info import build_info
from .refs import resolve_references
from .techset import read_techniqueset_asset, read_techniqueset_ptr
from .weapons import build_weapon_output, read_weapon_asset
from .xmodelstream import read_physpreset_asset, read_xmodel_asset
from .worldassets import read_comworld_asset, read_gameworld_mp_asset, read_gameworld_sp_asset
from .xanim import read_xanim_asset
from .zone import ZoneError, ZoneReader, parse_zone

ASSET_WEAPON = 23


def zone_name_from_file_name(file_name):
    """"mp_strike.ff" -> "mp_strike" (the zone's own name)."""
    base = file_name.replace("\\", "/").rsplit("/", 1)[-1]
    return base[:-3] if base.lower().endswith(".ff") else base


def is_mp_zone(zone_name):
    """MP zones (weapons live in weapons/mp): mp_*, *_mp and the CoD4X patches."""
    name = zone_name.lower()
    return name.startswith("mp_") or name.endswith("_mp") or name.startswith("cod4x")


def player_anim_types(records):
    """Names for playerAnimType from mp/playeranimtypes.txt, if the zone has it."""
    for rec in records:
        if rec["typeName"] == "rawfile" and rec["name"].lower() == "mp/playeranimtypes.txt":
            return [line.strip() for line in rec["data"].decode("latin-1").splitlines() if line.strip()]
    return []


XASSETLIST_SIZE = 16        # {scriptStringCount, scriptStrings, assetCount, assets}


def sequential_readers():
    """The readers of the sequential pass by asset type: every type whose stream is read
    completely, so that the pass can step over it to the next asset of the list."""
    readers = dict(SEQUENTIAL_READERS)
    readers.update({1: read_physpreset_asset, 3: read_xmodel_asset, 4: read_material_asset,
                    5: read_techniqueset_asset, 6: read_image_asset, 7: read_alias_list,
                    8: read_sndcurve_asset, 25: read_fx_asset,
                    19: read_font_asset, 20: read_menu_list, 21: read_menu_asset,
                    2: read_xanim_asset, 23: read_weapon_asset,
                    12: read_comworld_asset, 13: read_gameworld_sp_asset, 14: read_gameworld_mp_asset,
                    17: read_lightdef_asset, 26: read_impactfx_asset,
                    10: read_clipmap_asset, 11: read_clipmap_asset, 16: read_gfxworld_asset})
    return readers


def map_ents_records(zone_bytes, records, strings):
    """The entity string of a map as a record of its own (asset type 15, written as
    raw/<map>.d3dbsp.ents), from the clip map the sequential pass read: the MapEnts struct is
    stored inside it. Its name is usually a reference to the map's name, which the ComWorld
    stored before: the string the reference points to (strings: the refs.StringLookup)."""
    out = []
    for rec in records:
        clip = rec.get("clipMap")
        if clip and clip.get("mapEnts") is not None:
            name_ptr = int.from_bytes(zone_bytes[clip["mapEnts"]:clip["mapEnts"] + 4], "little")
            name = strings.get(name_ptr)
            try:
                ents = read_map_ents(ZoneReader(zone_bytes, clip["mapEnts"]),
                                     name.decode("latin-1") if name else None)
            except ZoneError:
                continue
            ents["method"] = "sequential"
            ents["unresolvedRefs"] = 0
            out.append(ents)
    return out


def sequential_blocks(records, header, data_start):
    """The size each memory block needs for the assets the sequential pass read, next to the
    zone header's block sizes (blockwalk.block_sizes). When the pass read the whole asset list
    the two must be equal; before that the computed size is how far the block is filled.

    The temp block starts with the 16 bytes of the XAssetList struct: the game reads that struct
    into a variable of its own (database/db_file_load.cpp, Load_XAssetListCustom), but the
    linker counted it, and everything of an asset is loaded while it is still on the temp block.
    """
    allocs = [a for rec in records for a in rec["allocs"]]
    _pos, high = block_sizes(allocs, {BLOCK_TEMP: XASSETLIST_SIZE, BLOCK_VIRTUAL: data_start})
    return {name: {"computed": high.get(i, 0), "header": header["blockSizes"][name]}
            for i, name in enumerate(XFILE_BLOCK_NAMES) if header["blockSizes"][name] or high.get(i, 0)}


def walk_fastfile(data, readers=None):
    """Decompress a fast file and read its asset list in sequence; no output files are built.

    readers: the readers of the sequential pass, {asset type: reader} (default:
    sequential_readers(), every type). A smaller set makes the pass stop at the first asset
    of a type left out, as it stops at an asset it cannot read.

    Returns {"ffHeader", "zone": decompressed zone bytes, "zoneInfo": zone.parse_zone's dict,
    "assets": the asset list (with names), "sequential": the pass's result (records,
    parsedCount, skipped, stoppedAt), "records": the pass's records and the map's entity string,
    sorted by offset, "strings": the refs.StringLookup, "slots": the assetnames.AssetSlots (with
    the name of every entry read), "refStats", "blocks": the blockwalk.BlockMap (where a
    reference into a memory block points in the zone)}. What the pass read has its exact place
    in the memory blocks (it starts right behind the asset array), so every reference into it
    resolves. An asset the pass cannot read stops it ("sequential"["stoppedAt"]): the result
    then holds the assets before it, and nothing behind it.
    """
    ff_header = read_ff_header(data)
    zone_bytes = decompress_zone(data)
    zone = parse_zone(zone_bytes)
    assets = zone["assets"]
    sequential = parse_assets_sequential(zone_bytes, assets, zone["dataOffset"],
                                         sequential_readers() if readers is None else readers)
    complete = sequential["stoppedAt"] is None
    records = merge_records(sequential["records"])
    slots = AssetSlots(zone_bytes, zone)
    ref_stats, strings = resolve_references(records, zone_bytes, (zone["dataOffset"], slots.data_start))
    # (the entity string of a map is part of the clip map, not an entry of the list)
    records = merge_records(records + map_ents_records(zone_bytes, records, strings))
    for rec in records:                 # an asset of the pass named by a string stored before it
        if "index" in rec and rec.get("name") is None and isinstance(rec.get("nameRef"), int):
            text = strings.get(rec["nameRef"])
            # (a map's impact effect table is named "": the game asks for it by that name,
            # CG_RegisterImpactEffects_FastFile, cgame/cg_effects_load_obj.cpp:331)
            if text or (text is not None and complete):
                rec["name"] = text.decode("latin-1")
    assign_asset_names(assets, records)
    for rec in records:                 # references to an entry of the asset list: its name
        if "index" in rec and rec.get("name"):
            slots.names[rec["index"]] = rec["name"]
    return {"ffHeader": ff_header, "zone": zone_bytes, "zoneInfo": zone, "assets": assets,
            "sequential": sequential, "records": records, "strings": strings, "slots": slots,
            "refStats": ref_stats, "blocks": BlockMap(sequential["records"], slots.data_start)}


def open_fastfile(data, file_name, iwd=None, readers=None):
    """Parse a complete fast file and extract the simple assets and images.

    iwd: optional IwdIndex; images whose pixels are not in the zone are then
    taken from images/<name>.iwi in the .iwd archives.

    readers: the readers of the sequential pass (see walk_fastfile).

    Returns {"info": info.json dict, "zone": decompressed zone bytes,
    "files": [{"path", "data"}], "records": the parsed records, "strings":
    the refs.StringLookup, "slots": the assetnames.AssetSlots, "assets": the
    asset list, "blocks": the blockwalk.BlockMap}. Raises FastFileError / ZoneError with a
    readable message if the file cannot be read at all.
    """
    walked = walk_fastfile(data, readers)
    zone_bytes, zone, assets = walked["zone"], walked["zoneInfo"], walked["assets"]
    sequential, records, strings, slots = walked["sequential"], walked["records"], walked["strings"], walked["slots"]
    zone_name = zone_name_from_file_name(file_name)
    weapons = [r for r in records if r["type"] == ASSET_WEAPON]
    weapon_infos, weapon_files, weapon_stats = build_weapon_output(
        weapons, zone_bytes, strings, slots, zone["scriptStrings"], player_anim_types(records),
        "weapons/mp" if is_mp_zone(zone_name) else "weapons/sp")
    menu_infos, menu_files, menu_stats = build_menu_output(
        [r for r in records if r["type"] in (20, 21)], strings, slots,
        "ui_mp" if is_mp_zone(zone_name) else "ui")
    # materials and images (names can be references into the strings above): every Material and
    # GfxImage struct the pass loaded
    materials, top_images = loaded_materials_and_images(zone_bytes, records, read_techniqueset_ptr)
    materials, images = collect_images(materials, top_images, strings)
    image_infos, material_infos, image_files, image_stats = build_image_output(
        materials, images, zone_bytes, iwd)
    # output files
    extracted, files = build_output(records)
    files += image_files + weapon_files + menu_files

    extraction = {
        "sequential": {"parsed": sequential["parsedCount"], "noData": len(sequential["skipped"]),
                       "stoppedAt": sequential["stoppedAt"],
                       "blocks": sequential_blocks(sequential["records"], zone["header"], slots.data_start)},
        "references": walked["refStats"],
        "coverage": coverage(assets, records),
        "assetCoverage": asset_coverage(assets, records),
        "extracted": extracted,
        "imageStats": image_stats,
        "images": image_infos,
        "materials": material_infos,
        "weaponStats": weapon_stats,
        "weapons": weapon_infos,
        "menuStats": menu_stats,
        "menus": menu_infos,
        "files": [f["path"] for f in files],
    }
    info = build_info(file_name, len(data), walked["ffHeader"], len(zone_bytes), zone, extraction)
    return {"info": info, "zone": zone_bytes, "files": files, "records": records, "strings": strings,
            "slots": slots, "assets": assets, "blocks": walked["blocks"]}
