"""Resolve references by reconstructing the virtual memory block.

Why: the linker stores every string only once. When a stringtable cell, a
localize value or a weapon's string repeats a string that was loaded before,
the stream contains a reference pointer instead of the text:
value - 1 = (block << 28) | offset, with block 4 = XFILE_BLOCK_VIRTUAL.
Likewise, a weapon's sound refers to the 4-byte sound name struct that an
earlier weapon stored, and an asset loaded through an insert pointer is
referred to through its pointer slot. Resolving a reference means knowing
where the target was placed in the block.

How: the loader places every allocation at the next free, suitably aligned
position of the block (structs and pointer arrays: 4 bytes, strings: 1,
arrays of shorts 2, a material's constants and a model's collision nodes
16; blockwalk.py). Padding is not part of the stream. The sequential parser
reads the asset list from its first entry, whose data starts right behind
the asset array - a known place in the block - and records every allocation
of every asset it reads. Laid out from there, each target has its exact
offset (the alignment is by the real block position). Nothing is placed by
guessing: what the parser did not read (the assets behind one it cannot
read) has no place, and a reference into it stays unresolved.

Targets have a kind, and a reference only matches a target of its kind:
    "string"  the first byte of a string
    "struct"  a name struct or pointer slot that stands for a name
    "image"   the image field of a texture table or an image's pointer slot;
              the target's value is ("image", image record)
    "technique", "vertexDecl", "vertexShader", "pixelShader", "literal"
              the parts of a technique set (techset.py), which later
              technique sets refer to
"""

from .assets import ASSET_LOCALIZE_ENTRY, ASSET_STRINGTABLE
from .zone import XFILE_BLOCK_VIRTUAL, split_reference

MAX_ALIGNMENT = 128         # the largest alignment of an allocation (blockwalk.py)

STRING, STRUCT, IMAGE = "string", "struct", "image"
# Kinds of targets that only one kind of pointer can refer to. Their value is a tuple
# (kind, payload): an image field or slot (images.py), and the parts of a technique set
# (techset.py).
TYPED_KINDS = (IMAGE, "technique", "vertexDecl", "vertexShader", "pixelShader", "literal",
               # what a pointer of a sound alias or a menu list refers to (sounds.py, menus.py)
               "soundFile", "loadedSound", "sndCurve", "speakerMap", "menu",
               "water",            # a water map's water_t (images.py)
               "bounceSounds")     # a weapon's bounce sound array (weapons.py)

# Asset types whose struct is stored in the virtual block. For the others the
# game keeps the struct in the temp block (it copies it into its asset pool),
# and only the data the struct points to is in the virtual block.
# RawFile is not one of them: without its struct, the references behind the 84
# rawfiles of Promod's mod.ff land exactly on their strings, and the engine
# loads it into the temp block (database/db_load.cpp Load_RawFilePtr:
# DB_PushStreamPos(0)). The engine's rule: every asset struct loaded through
# a Load_<Type>Ptr goes to the temp block except StringTable (and
# XModelPieces).
VIRTUAL_STRUCT_TYPES = {32,                # stringtable
                        "insertSlot",       # pointer slot of an insert pointer (0xFFFFFFFE)
                        # sub-structs of menus and sounds
                        "item", "listBox", "editField", "multi", "entries", "entry",
                        "keyHandler", "itemArray", "menuArray", "aliasArray", "soundFile",
                        "speakerMap"}


def _align(value, alignment):
    return (value + alignment - 1) // alignment * alignment


def iter_refs(rec):
    """Yield every unresolved {"ref": ptr[, "target": kind]} value of a record."""
    if rec["type"] == ASSET_STRINGTABLE:
        if rec.get("nameRef"):
            yield rec["nameRef"]
        for v in rec["values"]:
            if isinstance(v, dict):
                yield v
    elif rec["type"] == ASSET_LOCALIZE_ENTRY and isinstance(rec["value"], dict):
        yield rec["value"]
    else:
        for v in rec.get("stringRefs", ()):
            yield v


def _key(ref):
    """(target kind, virtual offset) of a reference, or None if not in the virtual block."""
    block, offset = split_reference(ref["ref"])
    if block != XFILE_BLOCK_VIRTUAL:
        return None
    return ref.get("target", STRING), offset


def pass_allocs(records, start):
    """The allocations of the records the sequential pass read, in stream order: of the
    records that follow each other without a gap from zone offset start (the first asset's
    data). A record stored inside the one before it (the entity string in the clip map) is
    part of that record."""
    allocs, end = [], start
    for rec in records:
        if rec["offset"] < end:
            continue
        if rec["offset"] != end or "sequential" not in (rec.get("methods") or ()):
            break
        allocs += rec["allocs"]
        end = rec["end"]
    return allocs


def _layout(allocs, phase, zone):
    """Targets relative to the start of the allocations, if the start = phase modulo the
    largest alignment (so that phase stands for the true block offset).

    An alloc is [alignment, size, zone offset, value]: value True means "a
    string starts here" (its bytes are read from the zone), bytes means "a
    struct that stands for these bytes" (a sound name struct, a pointer
    slot), a dict {field offset: target} the pointer fields inside the struct,
    anything else means "no reference target".

    Returns ({(kind, relative offset): bytes}, size). Allocs tagged with an
    asset type (5th element) only count if that type's struct is stored in
    the virtual block (VIRTUAL_STRUCT_TYPES).
    """
    points = {}
    v = phase
    for alloc in allocs:
        alignment, size, offset, value = alloc[:4]
        if len(alloc) > 4 and alloc[4] not in VIRTUAL_STRUCT_TYPES:
            continue
        v = _align(v, alignment)
        if value is True:
            points[(STRING, v - phase)] = bytes(zone[offset:offset + size - 1])
        elif isinstance(value, dict):
            # pointer fields inside the struct: a later reference to the asset
            # that was loaded through such a field points to the field itself
            for field, target in value.items():
                points[(_target_kind(target), v - phase + field)] = target
        elif value is not None and value is not False:
            points[(_target_kind(value), v - phase)] = value    # e.g. a name, or an expression's tokens
        v += size
    return points, v - phase


def _target_kind(value):
    """Kind of a struct-like target: an image's field or slot (images.read_material) and the
    other typed targets are of their own kind - only one kind of pointer refers to them."""
    if isinstance(value, tuple) and len(value) == 2 and value[0] in TYPED_KINDS:
        return value[0]
    return STRUCT


class StringLookup:
    """Targets at known virtual block offsets, for resolving reference pointers."""

    def __init__(self, known):
        self._known = known

    def __len__(self):
        return len(self._known)

    def get(self, ptr, target=STRING):
        """What a reference pointer stands for, or None: the bytes of a string or name
        (target "string" / "struct"), or ("image", image record) (target "image")."""
        key = _key({"ref": ptr, "target": target})
        return None if key is None else self._known.get(key)


def resolve_references(records, zone, data_start):
    """Replace {"ref": ptr} values in stringtable / localize records where possible.

    records: the records of the sequential pass, sorted by offset. data_start =
    (zone offset, block offset) of the first asset's data: right behind the
    XAsset array, which follows the script strings (assetnames.AssetSlots).
    Returns (statistics, lookup): statistics = {total, resolved, unresolved},
    and a StringLookup for the other assets.
    """
    base = data_start[1]
    phase = base % MAX_ALIGNMENT
    points, _size = _layout(pass_allocs(records, data_start[0]), phase, zone)
    lookup = StringLookup({(kind, base + rel): value for (kind, rel), value in points.items()})

    total = resolved = 0
    for rec in records:
        unresolved_here = 0
        if rec["type"] == ASSET_STRINGTABLE:
            if rec.get("nameRef"):
                total += 1
                s = lookup.get(rec["nameRef"]["ref"])
                if s is None:
                    unresolved_here += 1
                    rec["name"] = "stringtable_%x.csv" % rec["offset"]
                else:
                    rec["name"] = s.decode("latin-1")
                    resolved += 1
            values = rec["values"]
            for i, v in enumerate(values):
                if isinstance(v, dict):
                    total += 1
                    s = lookup.get(v["ref"])
                    if s is None:
                        unresolved_here += 1
                    else:
                        values[i] = s
                        resolved += 1
        elif rec["type"] == ASSET_LOCALIZE_ENTRY and isinstance(rec["value"], dict):
            total += 1
            s = lookup.get(rec["value"]["ref"])
            if s is None:
                unresolved_here += 1
            else:
                rec["value"] = s
                resolved += 1
        rec["unresolvedRefs"] = unresolved_here

    return {"total": total, "resolved": resolved, "unresolved": total - resolved}, lookup
