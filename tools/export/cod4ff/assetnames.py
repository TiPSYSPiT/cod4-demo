"""Names of top-level xmodel, fx and weapon assets, and asset references.

Asset references: when an asset points to another asset of the asset list
(a weapon to its xmodels and effects), the stream contains a reference to
that asset's entry in the XAsset array: &assets[i].header in the virtual
block. The array follows the script strings, which start the virtual block:

    virtual 0          scriptStrings pointer array, then the script strings
    slot_base          XAsset[assetCount], 8 bytes each (type, header)
    ref - 1 = (4 << 28) | (slot_base + 8 * i + 4)

(Verified: in common_mp every xmodel and fx reference of all 111 weapons
points to an entry of the matching type.)

Names: the sequential parser reads the asset of every entry and so knows its
name (loader.walk_fastfile fills AssetSlots.names). XModel and FxEffectDef
start with their name pointer, so an inline name directly follows the struct;
read_xmodel_header / read_fx_header check whether the bytes at an offset can
be such a struct (the pass's readers and tools/stream_check.py use them).

XModel, 220 bytes
    0x00  ptr    name
    0x04  u8     numBones, numRootBones, numsurfs, lodRampType
    0x08  ptr    boneNames, parentList, quats, trans, partClassification,
                 baseMat, surfs, materialHandles           (8 pointers)
    0x28  28*4   lodInfo[4]
    0x98  ptr    collSurfs;  int numCollSurfs, contents;  ptr boneInfo
    0xA8  float  radius, mins[3], maxs[3]
    0xC4  u16    numLods;  i16 collLod;  u8 streamInfo (+3);  int memUsage
    0xD0  u8     flags, bad (+2);  ptr physPreset, physGeoms
FxEffectDef, 32 bytes
    ptr name; int flags, totalSize, msecLoopingLife, elemDefCountLooping,
    elemDefCountOneShot, elemDefCountEmission; ptr elemDefs
A placeholder (an asset of another zone) is the struct with all fields
zero and a name starting with ','.
"""

import math
import re
import struct

from .zone import PTR_FOLLOWING, XFILE_BLOCK_VIRTUAL, is_block_reference, split_reference

ASSET_XMODEL = 3
ASSET_FX = 25
ASSET_WEAPON = 23

XMODEL_SIZE = 220
FX_SIZE = 32

_ASSET_NAME_RE = re.compile(rb",?[A-Za-z0-9_\-./~$#@&+]{2,200}")


def _name_at(zone, pos):
    end = zone.find(b"\0", pos, pos + 256)
    if end <= pos:
        return None
    raw = zone[pos:end]
    return raw.decode("latin-1") if _ASSET_NAME_RE.fullmatch(raw) else None


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def _ptr_ok(value):
    return value in (0, 0xFFFFFFFF, 0xFFFFFFFE) or split_reference(value)[0] in (0, 4)


def _is_virtual_ref(value):
    return is_block_reference(value) and split_reference(value)[0] == XFILE_BLOCK_VIRTUAL


def _placeholder(zone, s, size):
    """',name' placeholder: name pointer inline, rest of the struct zero."""
    if s < 0 or s + size + 2 > len(zone) or _u32(zone, s) != PTR_FOLLOWING:
        return None
    if any(zone[s + 4:s + size]) or zone[s + size] != 0x2C:        # ','
        return None
    return _name_at(zone, s + size)


def read_xmodel_header(zone, s):
    """Name of the XModel at s ("" if the name is a reference), or None."""
    if s < 0 or s + XMODEL_SIZE + 4 > len(zone):
        return None
    name_ptr = _u32(zone, s)
    if name_ptr != PTR_FOLLOWING and not _is_virtual_ref(name_ptr):
        return None
    bones, root_bones, surfs, lod_ramp = zone[s + 4], zone[s + 5], zone[s + 6], zone[s + 7]
    # numsurfs is a u8 with no small limit: a destructible car holds all its parts and LODs
    # (vehicle_80s_hatch1_red_destructible_mp: 123, the wagons 141). No model of the stock zones,
    # the DLC maps and five custom maps has 0 surfaces (29,457 headers checked), so 0 is taken as
    # "not an XModel".
    if not 1 <= root_bones <= bones or surfs == 0 or lod_ramp > 1:
        return None
    if not all(_ptr_ok(_u32(zone, s + o)) for o in range(8, 40, 4)):
        return None
    if not 1 <= struct.unpack_from("<H", zone, s + 196)[0] <= 4:
        return None
    radius = struct.unpack_from("<f", zone, s + 168)[0]
    mins = struct.unpack_from("<3f", zone, s + 172)
    maxs = struct.unpack_from("<3f", zone, s + 184)
    if not (math.isfinite(radius) and 0 <= radius < 1e6):
        return None
    if not all(math.isfinite(a) and math.isfinite(b) and a <= b for a, b in zip(mins, maxs)):
        return None
    return _name_at(zone, s + XMODEL_SIZE) if name_ptr == PTR_FOLLOWING else ""


def read_fx_header(zone, s):
    """Name of the FxEffectDef at s ("" if the name is a reference), or None."""
    if s < 0 or s + FX_SIZE + 4 > len(zone):
        return None
    name_ptr, flags, total, looping_life, a, b, c, elems = struct.unpack_from("<IiiiiiiI", zone, s)
    if name_ptr != PTR_FOLLOWING and not _is_virtual_ref(name_ptr):
        return None
    if not (0 <= a < 64 and 0 <= b < 64 and 0 <= c < 64 and 0 < total < 1 << 24
            and 0 <= looping_life < 1 << 24 and 0 <= flags < 256):
        return None
    if (a + b + c > 0) != (elems == PTR_FOLLOWING):
        return None
    return _name_at(zone, s + FX_SIZE) if name_ptr == PTR_FOLLOWING else ""


class AssetSlots:
    """Resolves references to asset list entries (&assets[i].header)."""

    def __init__(self, zone, zone_info):
        count = len(zone_info["assets"])
        script_strings = len(zone_info["scriptStrings"])
        array_stream = zone_info["dataOffset"] - 8 * count
        # everything from the script string pointers up to the asset array is in the block
        strings_len = array_stream - (44 + 16 + 4 * script_strings)
        self.base = (4 * script_strings + strings_len + 3) // 4 * 4
        self.count = count
        # the first asset's data follows the XAsset array (verified on ui.ff)
        self.data_start = self.base + 8 * count
        self.names = {}                 # list index -> name

    def index(self, ptr):
        """List index a reference points to, or None."""
        if not _is_virtual_ref(ptr):
            return None
        rel = split_reference(ptr)[1] - 4 - self.base
        if rel < 0 or rel % 8 or rel // 8 >= self.count:
            return None
        return rel // 8

    def name(self, ptr):
        i = self.index(ptr)
        return None if i is None else self.names.get(i)
