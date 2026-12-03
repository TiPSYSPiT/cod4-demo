"""Weapons (WeaponDef, asset type 23) -> weapon files.

A weapon file is one line of backslash-separated key/value pairs, as the
game reads it from weapons/mp/<name>:

    WEAPONFILE\\displayName\\WEAPON_AK47\\modeName\\\\playerAnimType\\autorifle\\...

The keys, their WeaponDef offsets and value types come from the game's field
table (weapon_fields.py, generated from iw3mp.exe). Numbers, enums and flags
are read straight from the 2168-byte struct. Strings and asset names are
behind pointers:

  * inline pointer: the data follows after the struct, in the order the
    game loads the pointer fields (POINTER_FIELDS below: the declaration
    order, as in Load_WeaponDef of the engine's database/db_load.cpp);
  * reference to an asset list entry (xmodel, fx): named via assetnames.py;
  * reference to an earlier string: via the StringLookup of refs.py.

Nested assets are read with the stream walker (blockwalk.py) and the
parser's own readers: materials (images.py), models (xmodelstream.py),
effects (fx.py), sound names (struct { const char* soundName; }), and
',name' placeholders of assets from other zones (the weapon file names such
an asset without the comma, like the game's own weapon files).
Values that stay unknown are written empty and listed in info.json.
"""

import re
import struct

from .assetnames import ASSET_WEAPON
from .assets import AssetParseError
from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL
from .weapon_fields import WEAPON_ENUMS, WEAPON_FIELDS
from .xmodelstream import AssetWalk
from .zone import (PTR_FOLLOWING, PTR_NULL, XFILE_BLOCK_VIRTUAL, ZoneError, is_block_reference,
                   is_inline_pointer, split_reference)

WEAPON_DEF_SIZE = 2168
BOUNCE_SOUND_COUNT = 29          # one alias per surface type

# Field types of the game's field table
FT_STRING, FT_INT, FT_QBOOLEAN, FT_FLOAT, FT_MILLISECONDS = 0, 4, 5, 6, 7
FT_FX, FT_XMODEL, FT_MATERIAL, FT_SOUND = 8, 9, 10, 11
FT_PLAYER_ANIM_TYPE, FT_BOUNCE_SOUND, FT_HIDE_TAGS, FT_NOTETRACK_SOUND_MAP = 20, 23, 33, 34
FT_ENUMS = {12: "weaponType", 13: "weaponClass", 14: "overlayReticle", 15: "penetrateType",
            16: "impactType", 17: "stance", 18: "projExplosion", 19: "offhandClass",
            21: "activeReticleType", 22: "guidedMissileType", 24: "stickiness",
            25: "overlayInterface", 26: "inventoryType", 27: "fireType", 28: "ammoCounterClip",
            29: "iconRatio", 30: "iconRatio", 31: "iconRatio", 32: "iconRatio"}
FT_POINTER_TYPES = (FT_STRING, FT_FX, FT_XMODEL, FT_MATERIAL, FT_SOUND, FT_BOUNCE_SOUND)

# Offsets of fields outside the field table
HIDE_TAGS = (216, 8)                   # ScriptString hideTags[8]
NOTETRACK_KEYS = (232, 16)             # ScriptString notetrackSoundMapKeys[16]
NOTETRACK_VALUES = (264, 16)           # ScriptString notetrackSoundMapValues[16]
AI_VS_AI_KNOT_COUNT = 1924
AI_VS_PLAYER_KNOT_COUNT = 1928
WEAPON_CLASS = 304

# All pointer fields in the order the game loads them: (name, offset, array count, kind).
# Offsets are verified against the game's field table.
POINTER_FIELDS = [
    ('szInternalName', 0, 1, 'string'),
    ('szDisplayName', 4, 1, 'string'),
    ('szOverlayName', 8, 1, 'string'),
    ('gunXModel', 12, 16, 'xmodel'),
    ('handXModel', 76, 1, 'xmodel'),
    ('szXAnims', 80, 33, 'string'),
    ('szModeName', 212, 1, 'string'),
    ('viewFlashEffect', 332, 1, 'fx'),
    ('worldFlashEffect', 336, 1, 'fx'),
    ('pickupSound', 340, 1, 'sound'),
    ('pickupSoundPlayer', 344, 1, 'sound'),
    ('ammoPickupSound', 348, 1, 'sound'),
    ('ammoPickupSoundPlayer', 352, 1, 'sound'),
    ('projectileSound', 356, 1, 'sound'),
    ('pullbackSound', 360, 1, 'sound'),
    ('pullbackSoundPlayer', 364, 1, 'sound'),
    ('fireSound', 368, 1, 'sound'),
    ('fireSoundPlayer', 372, 1, 'sound'),
    ('fireLoopSound', 376, 1, 'sound'),
    ('fireLoopSoundPlayer', 380, 1, 'sound'),
    ('fireStopSound', 384, 1, 'sound'),
    ('fireStopSoundPlayer', 388, 1, 'sound'),
    ('fireLastSound', 392, 1, 'sound'),
    ('fireLastSoundPlayer', 396, 1, 'sound'),
    ('emptyFireSound', 400, 1, 'sound'),
    ('emptyFireSoundPlayer', 404, 1, 'sound'),
    ('meleeSwipeSound', 408, 1, 'sound'),
    ('meleeSwipeSoundPlayer', 412, 1, 'sound'),
    ('meleeHitSound', 416, 1, 'sound'),
    ('meleeMissSound', 420, 1, 'sound'),
    ('rechamberSound', 424, 1, 'sound'),
    ('rechamberSoundPlayer', 428, 1, 'sound'),
    ('reloadSound', 432, 1, 'sound'),
    ('reloadSoundPlayer', 436, 1, 'sound'),
    ('reloadEmptySound', 440, 1, 'sound'),
    ('reloadEmptySoundPlayer', 444, 1, 'sound'),
    ('reloadStartSound', 448, 1, 'sound'),
    ('reloadStartSoundPlayer', 452, 1, 'sound'),
    ('reloadEndSound', 456, 1, 'sound'),
    ('reloadEndSoundPlayer', 460, 1, 'sound'),
    ('detonateSound', 464, 1, 'sound'),
    ('detonateSoundPlayer', 468, 1, 'sound'),
    ('nightVisionWearSound', 472, 1, 'sound'),
    ('nightVisionWearSoundPlayer', 476, 1, 'sound'),
    ('nightVisionRemoveSound', 480, 1, 'sound'),
    ('nightVisionRemoveSoundPlayer', 484, 1, 'sound'),
    ('altSwitchSound', 488, 1, 'sound'),
    ('altSwitchSoundPlayer', 492, 1, 'sound'),
    ('raiseSound', 496, 1, 'sound'),
    ('raiseSoundPlayer', 500, 1, 'sound'),
    ('firstRaiseSound', 504, 1, 'sound'),
    ('firstRaiseSoundPlayer', 508, 1, 'sound'),
    ('putawaySound', 512, 1, 'sound'),
    ('putawaySoundPlayer', 516, 1, 'sound'),
    ('bounceSound', 520, 1, 'bounceSound'),
    ('viewShellEjectEffect', 524, 1, 'fx'),
    ('worldShellEjectEffect', 528, 1, 'fx'),
    ('viewLastShotEjectEffect', 532, 1, 'fx'),
    ('worldLastShotEjectEffect', 536, 1, 'fx'),
    ('reticleCenter', 540, 1, 'material'),
    ('reticleSide', 544, 1, 'material'),
    ('worldModel', 700, 16, 'xmodel'),
    ('worldClipModel', 764, 1, 'xmodel'),
    ('rocketModel', 768, 1, 'xmodel'),
    ('knifeModel', 772, 1, 'xmodel'),
    ('worldKnifeModel', 776, 1, 'xmodel'),
    ('hudIcon', 780, 1, 'material'),
    ('ammoCounterIcon', 788, 1, 'material'),
    ('szAmmoName', 804, 1, 'string'),
    ('szClipName', 812, 1, 'string'),
    ('szSharedAmmoCapName', 832, 1, 'string'),
    ('overlayMaterial', 1072, 1, 'material'),
    ('overlayMaterialLowRes', 1076, 1, 'material'),
    ('killIcon', 1304, 1, 'material'),
    ('dpadIcon', 1316, 1, 'material'),
    ('szAltWeaponName', 1340, 1, 'string'),
    ('projectileModel', 1412, 1, 'xmodel'),
    ('projExplosionEffect', 1420, 1, 'fx'),
    ('projDudEffect', 1428, 1, 'fx'),
    ('projExplosionSound', 1432, 1, 'sound'),
    ('projDudSound', 1436, 1, 'sound'),
    ('projTrailEffect', 1704, 1, 'fx'),
    ('projIgnitionEffect', 1732, 1, 'fx'),
    ('projIgnitionSound', 1736, 1, 'sound'),
    # The AI accuracy graphs are loaded here, at their place in the struct, and not last
    # (Load_WeaponDef: accuracyGraphName[0], accuracyGraphKnots[0], originalAccuracyGraphKnots[0],
    # then the same for [1]). Only single-player weapons store them inline.
    ('aiVsAiAccuracyGraphName', 1900, 1, 'string'),
    ('aiVsAiAccuracyGraphKnots', 1908, 1, "knots:%d" % AI_VS_AI_KNOT_COUNT),
    ('originalAiVsAiAccuracyGraphKnots', 1916, 1, "knots:%d" % AI_VS_AI_KNOT_COUNT),
    ('aiVsPlayerAccuracyGraphName', 1904, 1, 'string'),
    ('aiVsPlayerAccuracyGraphKnots', 1912, 1, "knots:%d" % AI_VS_PLAYER_KNOT_COUNT),
    ('originalAiVsPlayerAccuracyGraphKnots', 1920, 1, "knots:%d" % AI_VS_PLAYER_KNOT_COUNT),
    ('szUseHintString', 2012, 1, 'string'),
    ('dropHintString', 2016, 1, 'string'),
    ('szScript', 2036, 1, 'string'),
    ('fireRumble', 2152, 1, 'string'),
    ('meleeImpactRumble', 2156, 1, 'string'),
]

_NAME_RE = re.compile(r"^[A-Za-z0-9_\-]+$")
MOVE_SPEED_SCALE = next(o for k, o, _ in WEAPON_FIELDS if k == "moveSpeedScale")
_ENUM_LIMITS = [(o, len(WEAPON_ENUMS[FT_ENUMS[t]])) for _, o, t in WEAPON_FIELDS if t in FT_ENUMS]
_BOOL_FIELDS = [o for _, o, t in WEAPON_FIELDS if t == FT_QBOOLEAN]

# Every pointer slot of the struct, and the strings that are set in every weapon:
# szXAnims[1..32] and szModeName (an unset one points to the zone's empty string;
# szXAnims[0], the root, is always null). Measured: the 617 weapons in the 62
# zones of a patched install (stock zones, usermaps, CoD4X).
_FIELD_OFFSET = {name: offset for name, offset, _, _ in POINTER_FIELDS}
_POINTER_SLOTS = [offset + 4 * k for _, offset, count, _ in POINTER_FIELDS for k in range(count)]
_SET_STRING_SLOTS = ([_FIELD_OFFSET["szXAnims"] + 4 * k for k in range(1, 33)]
                     + [_FIELD_OFFSET["szModeName"]])


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def _pointers_plausible(zone, s):
    """True if the pointer fields at s can be those of a WeaponDef.

    Every pointer is null, inline or a reference into the virtual block (the
    block's size is XFile.blockSize[4] of the zone header, see zone.py), and
    the strings that every weapon has are set.
    """
    virtual_size = _u32(zone, 8 + 4 * XFILE_BLOCK_VIRTUAL)
    for at in _POINTER_SLOTS:
        v = _u32(zone, s + at)
        if v != PTR_NULL and not is_inline_pointer(v):
            block, offset = split_reference(v)
            if block != XFILE_BLOCK_VIRTUAL or offset >= virtual_size:
                return False
    return all(_u32(zone, s + at) != PTR_NULL for at in _SET_STRING_SLOTS)


def is_weapon(zone, s):
    """Plausibility test for a WeaponDef struct at zone offset s.

    All 19 enum fields must be in range and all 28 boolean fields 0 or 1,
    the name pointer must not be null, moveSpeedScale must be positive or 0
    (turrets, non-player weapons and the empty weapon "none", the last one
    of common_mp.ff), and all pointer fields must be plausible. The pointer
    test keeps blocks of zeros and image data out: of the 619 hits in the
    62 zones of a patched install it rejects 2, the two that are not in the
    asset lists (ambush.ff, coup.ff).
    """
    if s < 0 or s + WEAPON_DEF_SIZE + 1 > len(zone) or _u32(zone, s) == PTR_NULL:
        return False
    for offset, limit in _ENUM_LIMITS:
        if _u32(zone, s + offset) >= limit:
            return False
    for offset in _BOOL_FIELDS:
        if _u32(zone, s + offset) > 1:
            return False
    for offset in (0, 4, 8):
        v = _u32(zone, s + offset)
        if not (is_inline_pointer(v) or v == PTR_NULL or (is_block_reference(v) and (v - 1) >> 28 < 9)):
            return False
    speed = struct.unpack_from("<f", zone, s + MOVE_SPEED_SCALE)[0]
    if not (0.01 < speed <= 10 or speed == 0):
        return False
    if is_inline_pointer(_u32(zone, s)):
        end = zone.find(b"\0", s + WEAPON_DEF_SIZE, s + WEAPON_DEF_SIZE + 128)
        name = zone[s + WEAPON_DEF_SIZE:end]
        if end < 0 or not _NAME_RE.match(name.decode("latin-1")):
            return False
    return _pointers_plausible(zone, s)


class _Unresolved:
    """Marker for a value we could not determine."""

    def __repr__(self):
        return "<unresolved>"


UNRESOLVED = _Unresolved()


class _Stop(ZoneError):
    """Data behind a pointer field that cannot be a weapon's."""


class WeaponWalk(AssetWalk):
    """The stream walker for a weapon. An asset stored inside a weapon stands for its name as
    the zone has it: a ',name' placeholder keeps its comma (weapon_values drops it)."""

    def asset_name(self, rec):
        return rec["name"]


def read_weapon_record(w):
    """Read the WeaponDef at the walker position (Load_WeaponDef, db_load.cpp:5578) and the
    data behind its pointer fields, in the order the game loads them (POINTER_FIELDS).

    The 2168-byte struct is an asset struct (temp block, Load_WeaponDefPtr :5836); what it
    points to is in the virtual block: strings; a sound as a 4-byte name struct
    { const char* soundName; } followed by the name (Load_snd_alias_list_name :1762 ->
    Load_XStringPtr :1020); the 29 bounce sounds as an array of such structs; materials, models
    and effects as assets of their own, read by the parser's readers (images.py,
    xmodelstream.py, fx.py); the accuracy graphs' knots.

    Returns a record for refs.py and weapon_values():
        values      {struct offset: str | [str] | {"ref": ptr, "kind": kind}}
        allocs      block layout of the weapon (the walker's allocations); ends before the
                    field at which the walk stopped
        stringRefs  the string / sound-name / material references
        stoppedAt   the field whose data could not be read (the struct is no weapon), else None
        end         zone offset behind the weapon (None when the walk stopped)
        name / nameRef   szInternalName, or its pointer when the name is a reference
    A reference to a sound's name struct stands for the sound name, one to the slot of an
    insert pointer for the asset loaded through it.
    """
    zone, r = w.zone, w.r
    s = r.pos
    walk = {"type": ASSET_WEAPON, "typeName": "weapon", "name": None, "nameRef": None, "offset": s, "end": None,
            "values": {}, "allocs": w.allocs, "stringRefs": w.refs, "stoppedAt": None, "materials": w.materials,
            "layoutComplete": True, "dataRefs": w.data_refs, "assetRefs": w.asset_refs}
    values = walk["values"]
    w.push(BLOCK_TEMP)
    w.struct(WEAPON_DEF_SIZE, ASSET_WEAPON)
    w.push(BLOCK_VIRTUAL)
    for name, offset, count, kind in POINTER_FIELDS:
        for k in range(count):
            at = offset + 4 * k
            ptr = _u32(zone, s + at)
            if ptr == PTR_NULL:
                values[at] = [] if kind == "bounceSound" else ""
            elif not is_inline_pointer(ptr):
                # Sounds refer to an earlier name struct, assets (outside the
                # asset list) to the pointer slot of an insert pointer.
                target = "string" if kind == "string" else "struct"
                values[at] = {"ref": ptr, "kind": kind, "target": target}
                if kind in ("string", "sound", "material"):
                    w.refs.append(values[at])
                elif kind in ("xmodel", "fx"):
                    w.asset_refs.append((ptr, kind))
                else:                                   # the bounce sound array, a graph's knots
                    w.data_refs.append((ptr, 4, None))
            elif walk["stoppedAt"]:
                values[at] = UNRESOLVED                 # inline data we cannot reach
            else:
                marks = len(w.allocs), len(w.refs), len(w.asset_refs), len(w.data_refs), len(w.materials)
                try:
                    values[at] = _read_inline(w, kind, ptr, s, at)
                except (ZoneError, struct.error, IndexError) as e:
                    # (a false hit of the scan: its "data" is not a weapon's, or runs past the zone's end)
                    walk["stoppedAt"] = "%s (%s)" % (name, e)
                    walk["layoutComplete"] = False
                    values[at] = UNRESOLVED
                    for lst, n in zip((w.allocs, w.refs, w.asset_refs, w.data_refs, w.materials), marks):
                        del lst[n:]
    if walk["layoutComplete"]:
        w.pop()
        w.pop()
        walk["end"] = r.pos
    first = values.get(0)
    if isinstance(first, str):
        walk["name"] = first
    elif isinstance(first, dict):
        walk["nameRef"] = first["ref"]
    return walk


def read_weapon_asset(r):
    """A top-level weapon (asset type 23) for the sequential parser."""
    zone, start = r.data, r.pos
    if not is_weapon(zone, start):
        raise AssetParseError("Not a WeaponDef")
    walk = read_weapon_record(WeaponWalk(zone, start))
    if walk["stoppedAt"]:
        raise AssetParseError("WeaponDef: %s" % walk["stoppedAt"])
    r.pos = walk["end"]
    return walk


def _read_inline(w, kind, ptr, s, at):
    """The data behind an inline pointer field of the weapon; returns the field's value."""
    zone, r = w.zone, w.r
    if kind == "string":
        return w.string(PTR_FOLLOWING)
    if kind == "sound":
        return _read_sound_name(w)
    if kind == "bounceSound":
        base = w.array(PTR_FOLLOWING, BOUNCE_SOUND_COUNT, 4)
        array = len(w.allocs) - 1
        names = []
        for i in range(BOUNCE_SOUND_COUNT):
            p = _u32(zone, base + 4 * i)
            if p == PTR_NULL:
                names.append("")
            elif is_inline_pointer(p):
                names.append(_read_sound_name(w))
            else:
                ref = {"ref": p, "kind": "sound", "target": "struct"}
                w.refs.append(ref)
                names.append(ref)
        w.allocs[array][3] = ("bounceSounds", names)    # a later weapon with the same sounds points to this array
        return names
    if kind == "material":
        n = len(w.materials)
        w.material(ptr, s + at)
        name = w.inline_materials.get(s + at)
        if name:
            return name
        rec = w.materials[-1] if len(w.materials) > n else None
        if rec is not None and rec.get("nameRef"):
            ref = w.refs[-1]                        # (the walker recorded the name's reference)
            ref["kind"] = "string"
            return ref
        return UNRESOLVED
    if kind == "xmodel":
        w.xmodel(ptr, s + at)
        return w.models[-1]["name"] or ""
    if kind == "fx":
        w.fx(ptr, s + at)
        return w.effects[-1]["name"] or ""
    if kind.startswith("knots:"):
        count = struct.unpack_from("<i", zone, s + int(kind[6:]))[0]
        if not 0 <= count <= 64:
            raise _Stop("implausible knot count")
        w.array(PTR_FOLLOWING, count, 8)            # vec2_t knots[count]
        return None
    raise _Stop("unknown pointer kind %s" % kind)


def _read_sound_name(w):
    """snd_alias_list_name { const char* soundName; } plus the string."""
    zone, r = w.zone, w.r
    struct_pos = w.array(PTR_FOLLOWING, 1, 4)
    entry = w.allocs[-1]
    ptr = _u32(zone, struct_pos)
    if ptr == PTR_NULL:
        return ""
    if not is_inline_pointer(ptr):
        ref = {"ref": ptr, "kind": "string"}
        w.refs.append(ref)
        entry[3] = {0: ref}                         # a reference to the struct means that string
        return ref
    name_pos = r.pos
    name = w.string(PTR_FOLLOWING)                  # (ZoneError if the string does not end)
    entry[3] = bytes(zone[name_pos:r.pos - 1])      # a reference to the struct means this name
    return name


def resolve_value(value, strings, slots):
    """Turn a walked value into text (or UNRESOLVED) using the final lookups."""
    if isinstance(value, dict):
        if value["kind"] == "bounceSound":          # the sound array of an earlier weapon
            b = strings.get(value["ref"], "bounceSounds")
            return resolve_value(b[1], strings, slots) if isinstance(b, tuple) else UNRESOLVED
        b = None
        if value["kind"] in ("xmodel", "fx", "material") and slots is not None:
            name = slots.name(value["ref"])
            if name:
                return name
        b = strings.get(value["ref"], value.get("target", "string"))
        if isinstance(b, dict) and "ref" in b:      # a name struct whose name is itself a reference
            b = strings.get(b["ref"], b.get("target", "string"))
        return b.decode("latin-1") if isinstance(b, bytes) else UNRESOLVED
    if isinstance(value, list):
        return [resolve_value(v, strings, slots) for v in value]
    return value


# --------------------------------------------------------------------------
# Weapon file
# --------------------------------------------------------------------------

def format_float(value):
    """Shortest decimal text that reads back as the same 32-bit float."""
    if value != value or value in (float("inf"), float("-inf")):
        return "0"
    packed = struct.pack("<f", value)
    for digits in range(1, 10):
        text = "%.*g" % (digits, value)
        if struct.pack("<f", float(text)) == packed:
            break
    if "e" in text:                                 # the game's atof reads plain decimals best
        text = ("%.9f" % float(text)).rstrip("0").rstrip(".")
    return text


def format_seconds(ms):
    """Milliseconds (int) -> seconds text, e.g. 85 -> "0.085"."""
    text = ("%.3f" % (ms / 1000.0)).rstrip("0").rstrip(".")
    return text if text not in ("", "-0") else "0"


def weapon_values(zone, walk, strings, slots, script_strings, anim_types):
    """Build [(key, value text)] in the game's field order.

    strings / slots resolve the references (refs.StringLookup and
    assetnames.AssetSlots). Returns (pairs, unresolved keys).
    """
    s = walk["offset"]
    pairs = []
    unresolved = []
    values = walk["values"]
    for key, offset, ftype in WEAPON_FIELDS:
        raw = _u32(zone, s + offset)
        if ftype in FT_POINTER_TYPES:
            v = resolve_value(values.get(offset, UNRESOLVED), strings, slots)
            if ftype == FT_BOUNCE_SOUND:
                v = _bounce_prefix(v)
            elif ftype in (FT_FX, FT_XMODEL, FT_MATERIAL) and isinstance(v, str) and v.startswith(","):
                v = v[1:]           # ',name': an asset of another zone; the game's weapon file has the plain name
            if v is UNRESOLVED:
                unresolved.append(key)
                v = ""
        elif ftype == FT_INT:
            v = str(struct.unpack_from("<i", zone, s + offset)[0])
        elif ftype == FT_QBOOLEAN:
            v = "1" if raw else "0"
        elif ftype == FT_FLOAT:
            v = format_float(struct.unpack_from("<f", zone, s + offset)[0])
        elif ftype == FT_MILLISECONDS:
            v = format_seconds(struct.unpack_from("<i", zone, s + offset)[0])
        elif ftype in FT_ENUMS:
            v = WEAPON_ENUMS[FT_ENUMS[ftype]][raw]
        elif ftype == FT_PLAYER_ANIM_TYPE:
            v = anim_types[raw] if raw < len(anim_types) else str(raw)
        elif ftype == FT_HIDE_TAGS:
            v = "\n".join(_script_strings(zone, s, HIDE_TAGS, script_strings))
        elif ftype == FT_NOTETRACK_SOUND_MAP:
            keys = _script_strings(zone, s, NOTETRACK_KEYS, script_strings, keep_empty=True)
            vals = _script_strings(zone, s, NOTETRACK_VALUES, script_strings, keep_empty=True)
            v = "\n".join("%s %s" % kv for kv in zip(keys, vals) if kv[0])
        else:
            v = str(raw)
        pairs.append((key, v))
    return pairs, unresolved


def _script_strings(zone, s, field, script_strings, keep_empty=False):
    offset, count = field
    out = []
    for i in range(count):
        idx = struct.unpack_from("<H", zone, s + offset + 2 * i)[0]
        name = script_strings[idx] if 0 < idx < len(script_strings) and script_strings[idx] else ""
        if name or keep_empty:
            out.append(name)
    return out


def _bounce_prefix(names):
    """bounceSound is stored as 29 aliases "<prefix>_<surface>"; the file holds the prefix."""
    if names is UNRESOLVED or not isinstance(names, list):
        return UNRESOLVED
    if not names or not names[0]:
        return ""
    if names[0] is UNRESOLVED:
        return UNRESOLVED
    return names[0][:-len("_default")] if names[0].endswith("_default") else names[0]


def weapon_file_text(pairs):
    """The weapon file content: WEAPONFILE\\key\\value\\... (Windows-1252)."""
    parts = ["WEAPONFILE"]
    for key, value in pairs:
        parts += [key, value]
    return "\\".join(parts).encode("cp1252", errors="replace")


# --------------------------------------------------------------------------
# Output
# --------------------------------------------------------------------------

# Fields that are empty for most weapons. If their references all point to
# one string, that string is the zone's (single, shared) empty string.
def weapon_name(walk, strings):
    v = resolve_value(walk["values"].get(0, UNRESOLVED), strings, None)
    return v if isinstance(v, str) and _NAME_RE.match(v or "-") and v else None


def build_weapon_output(weapons, zone, strings, slots, script_strings, anim_types, folder):
    """Create weapon files. folder is "weapons/mp" or "weapons/sp".

    Returns (infos, files, stats).
    """
    infos, files = [], []
    used = set()
    stats = {"weapons": len(weapons), "written": 0, "fullyResolved": 0, "unresolvedValues": 0}
    for w in weapons:
        name = weapon_name(w, strings)
        pairs, unresolved = weapon_values(zone, w, strings, slots, script_strings, anim_types)
        info = {"name": name, "offset": w["offset"], "file": None,
                "unresolved": unresolved, "stoppedAt": w["stoppedAt"]}
        infos.append(info)
        stats["unresolvedValues"] += len(unresolved)
        if not unresolved:
            stats["fullyResolved"] += 1
        if name is None or name.lower() in used:
            continue
        used.add(name.lower())
        info["file"] = "raw/%s/%s" % (folder, name)
        files.append({"path": info["file"], "data": weapon_file_text(pairs)})
        stats["written"] += 1
    return infos, files, stats
