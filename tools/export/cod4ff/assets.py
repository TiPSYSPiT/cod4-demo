"""Readers for the asset types we understand, and the sequential asset parser.

Every reader starts at the first byte of an asset struct (the data the asset
header pointer points to) and returns a record dict:

    {type, typeName, name, offset, end, allocs, ...type specific fields}

offset/end are the zone offsets of the asset's first byte and of the byte
after its last one.

Stream layout rules:
  - A struct is written field by field. Data behind an inline pointer
    (0xFFFFFFFF / 0xFFFFFFFE) follows after the struct, in field order.
  - Strings are kept as bytes (the game uses Windows-1252). Names are
    decoded as latin-1 so that every byte maps to one character.
  - A string pointer can also be a reference to an identical string that
    was loaded earlier, because the linker stores each string only once.
    Readers keep such a value as {"ref": pointer}, and refs.py resolves it
    later where possible.

allocs records how the loader places the asset in the virtual memory block.
It is a list of [alignment, size, zone offset, is_string], one entry per
allocation. Alignment padding exists only in memory, never in the stream.
refs.py uses this list to compute block offsets for reference resolution.
"""

import re
import struct

from .assettypes import asset_type_name
from .zone import PTR_NULL, ZoneError, ZoneReader, is_inline_pointer, is_block_reference

ASSET_TECHNIQUESET = 5
ASSET_MAP_ENTS = 15
ASSET_LOCALIZE_ENTRY = 22
ASSET_RAWFILE = 31
ASSET_STRINGTABLE = 32

MAX_NAME_LEN = 256
MAX_RAWFILE_LEN = 64 * 1024 * 1024
MAX_STRINGTABLE_CELLS = 1000000

# Generic asset names: printable ASCII.
_NAME_RE = re.compile(r"^[\x21-\x7e][\x20-\x7e]*$")
# File-like names (rawfile): path characters only, "with.extension" or not.
_PATH_RE = re.compile(r"^[A-Za-z0-9_\-./\\ ,]+$")
_FILE_NAME_RE = re.compile(r"^[A-Za-z0-9_\-./\\ ,]+\.[A-Za-z0-9_]{1,12}$")
_CSV_NAME_RE = re.compile(r"^[A-Za-z0-9_\-./\\ ,]+\.csv$", re.IGNORECASE)
# Localize keys are "<FILE>_<KEY>", e.g. "MENU_START_GAME", "CGAME_SPECTATOR".
# A few contain a space, '-' or ',' ("MENU_SERVER NAME", "MENU_ENTER CD-KEY",
# "SUBTITLE_CARGOSHIP_GM2_AIRCRAFTINBOUND, CARGOSHIP_GM2_AIRCRAFTINBOUND2112").
_LOCALIZE_KEY_RE = re.compile(r"^[A-Z][A-Z0-9]*_[A-Z0-9_\-, ]*[A-Z0-9_]$")
# Text may contain tab / LF / CR but no other control characters.
_TEXT_BAD_BYTES_RE = re.compile(rb"[\x00-\x08\x0b\x0c\x0e-\x1f]")


class AssetParseError(ZoneError):
    """The data at this position is not a valid asset of the expected type."""


class UnsupportedAsset(ZoneError):
    """A valid asset whose layout we cannot parse (yet)."""


def is_text(data):
    """True if data looks like text (no control characters except TAB/LF/CR)."""
    return _TEXT_BAD_BYTES_RE.search(data) is None


class AssetReader:
    """Wraps a ZoneReader and records the allocations of one asset."""

    def __init__(self, r):
        self.r = r
        self.start = r.pos
        self.allocs = []

    def struct(self, size, asset_type):
        """The asset struct itself (4-byte aligned); the caller reads its fields.

        The alloc is tagged with the asset type: whether an asset struct is
        stored in the virtual block depends on the type (refs.VIRTUAL_STRUCT_TYPES).
        """
        self.allocs.append([4, size, self.r.pos, False, asset_type])

    def array(self, count, item_size=4):
        """An inline pointer array (4-byte aligned). Returns the pointers."""
        if count * item_size > self.r.remaining():
            raise AssetParseError("Array exceeds zone data")
        self.allocs.append([4, count * item_size, self.r.pos, False])
        return [self.r.u32() for _ in range(count)]

    def string(self, max_len=None):
        """An inline null-terminated string (1-byte aligned). Returns its bytes."""
        pos = self.r.pos
        v = self.r.cbytes(max_len)
        self.allocs.append([1, len(v) + 1, pos, True])
        return v

    def name(self, ptr, pattern, what):
        """An inline name string that has to match pattern."""
        if not is_inline_pointer(ptr):
            raise AssetParseError("%s name is not inline" % what)
        name = self.string(MAX_NAME_LEN).decode("latin-1")
        if not name or not pattern.match(name):
            raise AssetParseError("Implausible %s name %r" % (what, name[:64]))
        return name

    def string_or_ref(self, ptr):
        """A string pointer's value: bytes, b"" for null, or {"ref": ptr}."""
        if is_inline_pointer(ptr):
            return self.string()
        if ptr == PTR_NULL:
            return b""
        if is_block_reference(ptr):
            return {"ref": ptr}
        raise AssetParseError("Invalid string pointer 0x%08X" % ptr)

    def record(self, type_id, name, **fields):
        rec = {"type": type_id, "typeName": asset_type_name(type_id), "name": name,
               "offset": self.start, "end": self.r.pos, "allocs": self.allocs}
        rec.update(fields)
        return rec


# --------------------------------------------------------------------------
# RawFile (type 31) - GSC/CSC scripts, configs, vision files, ...
#   0x00  ptr    name
#   0x04  int32  len        size of the buffer without the terminating \0
#   0x08  ptr    buffer
#   = 12 bytes, -> name\0, then len bytes buffer + \0
#
# Names: usually a path with extension ("maps/mp/mp_strike.gsc"). Some have
# no extension ("rumble/pistol_fire", "info/bullet_penetration_mp"); those
# must contain a '/' and have text content. A bare name without '/' is only
# accepted for the rawfile that every zone ends with ("marker"). It carries
# the zone's own name ("common_mp") and is either empty or holds the
# linker's error log, e.g. 'ERROR: Unable to load "localizedstrings/mpui.str"!'.
# --------------------------------------------------------------------------
def read_rawfile(r, name_may_be_reference=False):
    """name_may_be_reference: for the sequential parser - a rawfile whose name the zone stored
    before (as another asset's string) has a reference there; its name is then None and
    "nameRef" the pointer (resolved when the pass is done, loader.py)."""
    a = AssetReader(r)
    a.struct(12, ASSET_RAWFILE)
    name_ptr = r.u32()
    length = r.i32()
    buffer_ptr = r.u32()
    if length < 0 or length > MAX_RAWFILE_LEN:
        raise AssetParseError("Implausible rawfile length %d" % length)
    name_ref = None
    if name_may_be_reference and is_block_reference(name_ptr):
        name, name_ref = None, name_ptr
    else:
        name = a.name(name_ptr, _PATH_RE, "rawfile")
    data = b""
    if is_inline_pointer(buffer_ptr):
        if length + 1 > r.remaining():
            raise AssetParseError("Rawfile buffer exceeds zone data")
        a.allocs.append([1, length + 1, r.pos, False])
        data = r.read_bytes(length)
        if r.u8() != 0:
            raise AssetParseError("Rawfile buffer is not null-terminated")
    elif buffer_ptr != PTR_NULL:
        raise AssetParseError("Rawfile buffer is not inline")

    marker = False
    if name is None:
        if not is_text(data):
            raise AssetParseError("Rawfile named by reference has no text content")
        return a.record(ASSET_RAWFILE, None, data=data, marker=False, nameRef=name_ref)
    if not _FILE_NAME_RE.match(name):
        if "/" in name and re.search(r"[A-Za-z0-9]", name):
            if length == 0 or not is_text(data):
                raise AssetParseError("Rawfile without extension has no text content")
        elif r.remaining() == 0 and is_text(data):
            marker = True
        else:
            raise AssetParseError("Implausible rawfile name %r" % name[:64])
    return a.record(ASSET_RAWFILE, name, data=data, marker=marker)


# --------------------------------------------------------------------------
# StringTable (type 32) - .csv tables
#   0x00  ptr    name
#   0x04  int32  columnCount
#   0x08  int32  rowCount
#   0x0C  ptr    values     const char*[columnCount * rowCount], row by row
#   = 16 bytes, -> name\0, then the pointer array, then one string per
#   inline pointer. Cells that repeat an earlier string are references.
#   The name can be a reference too, if a menu or script used the same
#   string before (rec["nameRef"]; refs.py then fills in rec["name"]).
# --------------------------------------------------------------------------
def read_stringtable(r):
    a = AssetReader(r)
    a.struct(16, ASSET_STRINGTABLE)
    name_ptr = r.u32()
    columns = r.i32()
    rows = r.i32()
    values_ptr = r.u32()
    if columns < 0 or rows < 0 or columns * rows > MAX_STRINGTABLE_CELLS:
        raise AssetParseError("Implausible stringtable size %dx%d" % (columns, rows))
    name, name_ref = None, None
    if is_block_reference(name_ptr):
        name_ref = {"ref": name_ptr}
    else:
        name = a.name(name_ptr, _CSV_NAME_RE, "stringtable")
    cells = columns * rows
    if is_inline_pointer(values_ptr):
        # (also for a table without cells: the allocation still rounds the block position up
        # to 4 - Load_StringTable, db_load.cpp:6095; code_post_gfx_mp.ff has seven such tables)
        values = [a.string_or_ref(p) for p in a.array(cells)]
    elif cells > 0 and values_ptr != PTR_NULL:
        raise AssetParseError("Stringtable values are not inline")
    else:
        values = [b""] * cells
    return a.record(ASSET_STRINGTABLE, name, columns=columns, rows=rows, values=values,
                    nameRef=name_ref)


# --------------------------------------------------------------------------
# LocalizeEntry (type 22) - one translated UI string
#   0x00  ptr    value      text in the zone's language (Windows-1252)
#   0x04  ptr    name       key, e.g. "CGAME_SPECTATOR"
#   = 8 bytes, -> value\0 (unless it is a reference), then name\0
#
# Unlike the other types, the 8-byte struct itself is not stored in the
# virtual block, only the two strings are (the engine loads it into the temp
# block, db_load.cpp Load_LocalizeEntryPtr). The string references confirm it:
# with the struct counted they miss their targets, without it they all
# resolve (e.g. PLATFORM_YES -> "Ja").
# --------------------------------------------------------------------------
def read_localize_entry(r):
    a = AssetReader(r)
    a.struct(8, ASSET_LOCALIZE_ENTRY)
    value_ptr = r.u32()
    name_ptr = r.u32()
    value = a.string_or_ref(value_ptr)
    if isinstance(value, bytes) and not is_text(value):
        raise AssetParseError("Localize value is not text")
    name = a.name(name_ptr, _LOCALIZE_KEY_RE, "localize")
    return a.record(ASSET_LOCALIZE_ENTRY, name, value=value)


# --------------------------------------------------------------------------
# MapEnts (type 15) - the map's entity string. In IW3 it is not a separate
# asset but written inline inside clipMap_t (clipmap.read_clipmap reads it
# there; loader.map_ents_records makes it a record of its own).
#   0x00  ptr    name            usually a reference to the comworld name
#   0x04  ptr    entityString
#   0x08  int32  numEntityChars  including the terminating \0
#   = 12 bytes, -> [name\0 if inline], then entityString
# --------------------------------------------------------------------------
def read_map_ents(r, fallback_name):
    a = AssetReader(r)
    a.struct(12, ASSET_MAP_ENTS)
    name_ptr = r.u32()
    string_ptr = r.u32()
    num_chars = r.i32()
    if not is_inline_pointer(string_ptr) or num_chars < 2 or num_chars > r.remaining():
        raise AssetParseError("Not a map entity string")
    if is_inline_pointer(name_ptr):
        name = a.name(name_ptr, _NAME_RE, "map_ents")
    elif is_block_reference(name_ptr) and fallback_name:
        name = fallback_name  # (a reference: the caller passes the string it points to)
    else:
        raise AssetParseError("Map entity string without a name")
    a.allocs.append([1, num_chars, r.pos, False])
    text = r.read_bytes(num_chars)
    if text[:1] != b"{" or text[-1:] != b"\0" or not is_text(text[:-1]):
        raise AssetParseError("Not a map entity string")
    return a.record(ASSET_MAP_ENTS, name, data=text[:-1])


# Readers of this module usable for the sequential parser, by asset type id (the loader adds
# those of the other modules: loader.sequential_readers).
SEQUENTIAL_READERS = {
    ASSET_LOCALIZE_ENTRY: read_localize_entry,
    ASSET_RAWFILE: lambda r: read_rawfile(r, True),
    ASSET_STRINGTABLE: read_stringtable,
}


# Asset types the game's loader has no case for (Load_XAssetHeader, db_load.cpp:7143:
# xmodelpieces, ui_map, snddriver_globals, aitype, mptype, character, xmodelalias): it reads
# nothing for such an entry of the asset list, whatever its pointer says. Of these only
# snddriver_globals is listed in the game's fast files (code_post_gfx.ff, code_post_gfx_mp.ff).
NO_STREAM_TYPES = (0, 18, 24, 27, 28, 29, 30)


def parse_assets_sequential(zone, assets, data_offset, readers=None):
    """Parse assets in list order for as long as we know every type.

    readers: {asset type: reader}, default SEQUENTIAL_READERS; the loader adds
    the readers of other modules (technique sets, models, materials, sounds,
    menus).

    The stream has no length fields per asset, so the first asset of a type
    without a reader ends the sequential pass. Returns
    {records, parsedCount, skipped, stoppedAt} where stoppedAt is None if all
    assets were parsed, else {index, typeName, offset, reason}; skipped lists
    the entries that have no data in the stream (NO_STREAM_TYPES).
    """
    from .blockwalk import POP_TEMP, PUSH_TEMP
    r = ZoneReader(zone, data_offset)
    records = []
    skipped = []
    for a in assets:
        reader = (readers or SEQUENTIAL_READERS).get(a["type"])
        stop = None
        if a["type"] in NO_STREAM_TYPES and reader is None:
            skipped.append(a["index"])
            continue
        if reader is None:
            stop = "no parser for asset type %s" % a["typeName"]
        elif a["pointer"] not in ("following", "insert"):
            stop = "asset header is not inline (%s)" % a["pointer"]
        else:
            pos = r.pos
            try:
                rec = reader(r)
            except (ZoneError, struct.error, IndexError) as e:
                # (struct.error / IndexError: a reader that ran past the end of the zone)
                r.pos = pos
                stop = str(e) or type(e).__name__
        if stop is not None:
            return {"records": records, "parsedCount": len(records), "skipped": skipped,
                    "stoppedAt": {"index": a["index"], "typeName": a["typeName"],
                                  "offset": r.pos, "reason": stop}}
        # Every asset of the list is loaded through its Load_<Type>Ptr: the temp block holds its
        # struct while it is loaded and is released again behind it (blockwalk.py). An insert
        # pointer (-2) would add its slot; no asset list of the game uses one. Readers on the
        # stream walker have pushed the temp block themselves.
        allocs = rec["allocs"]
        if not (allocs and len(allocs[0]) > 4 and allocs[0][4] == PUSH_TEMP and allocs[-1][4] == POP_TEMP):
            rec["allocs"] = [[0, 0, pos, None, PUSH_TEMP]] + allocs + [[0, 0, r.pos, None, POP_TEMP]]
        if a["pointer"] == "insert":
            rec["allocs"].insert(1, [4, 4, pos, None, "insertSlot"])
        rec["index"] = a["index"]
        rec["method"] = "sequential"
        if rec["type"] != a["type"]:            # (one reader for two types: clipmap / clipmap_pvs)
            rec["type"], rec["typeName"] = a["type"], a["typeName"]
        records.append(rec)
    return {"records": records, "parsedCount": len(records), "skipped": skipped, "stoppedAt": None}
