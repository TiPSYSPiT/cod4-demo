"""Sound alias lists (snd_alias_list_t, asset type 7).

An alias plays a streamed file sound/<dir>/<name> of the .iwd archives or a
loaded sound, whose PCM data follows its LoadedSound in the fast file (the
record keeps its AILSOUNDINFO and the data's zone offset in alias["info"]).
The alias list holds the playback parameters. The reader is used for
top-level sound assets and for sounds nested in other assets (e.g. a menu
item's focusSound).

snd_alias_list_t, 12 bytes
    0x00  ptr    aliasName
    0x04  ptr    head          snd_alias_t[count]
    0x08  int    count
    -> aliasName\\0, the alias array, then per alias its data (in field order)

snd_alias_t, 92 bytes
    0x00  ptr    aliasName, subtitle, secondaryAliasName, chainAliasName
    0x10  ptr    soundFile            SoundFile (12 bytes)
    0x14  int    sequence
    0x18  float  volMin, volMax, pitchMin, pitchMax, distMin, distMax
    0x30  int    flags
    0x34  float  slavePercentage, probability, lfePercentage, centerPercentage
    0x44  int    startDelay
    0x48  ptr    volumeFalloffCurve   SndCurve asset (72 bytes)
    0x4C  float  envelopMin, envelopMax, envelopPercentage
    0x58  ptr    speakerMap           SpeakerMap (408 bytes)

SoundFile, 12 bytes: u8 type (1 loaded, 2 streamed), u8 exists, 2 padding,
    then LoadedSound* or { const char* dir; const char* name; }
LoadedSound, 44 bytes: ptr name; AILSOUNDINFO (36 bytes, data_len at +8); ptr data
SndCurve, 72 bytes: ptr filename; int knotCount; float knots[8][2]
SpeakerMap, 408 bytes: bool isDefault (+3); ptr name; MSSChannelMap[2][2] (100 bytes each)

Blocks (KisakCOD database/db_load.cpp): the alias list, the LoadedSound and
the SndCurve are asset structs, loaded while the temp block is pushed
(Load_snd_alias_list_ptr :1719, Load_LoadedSoundPtr :1535, Load_SndCurvePtr
:1603); what they point to is in the virtual block (:1697, :1524, :1594),
except a loaded sound's PCM data, which Load_MssSound (:1493) puts into the
temp block again.
"""

import struct

from .assets import AssetParseError
from .blockwalk import BLOCK_TEMP, BlockWalker
from .zone import PTR_INSERT, PTR_NULL, is_block_reference, is_inline_pointer

ASSET_SOUND = 7
ASSET_SND_CURVE = 8
ASSET_LOADED_SOUND = 9
ALIAS_LIST_SIZE = 12
ALIAS_SIZE = 92
SOUND_FILE_SIZE = 12
LOADED_SOUND_SIZE = 44
SND_CURVE_SIZE = 72
SPEAKER_MAP_SIZE = 408
MAX_ALIASES = 256

SAT_LOADED, SAT_STREAMED = 1, 2

ALIAS_FLOATS = ("volMin", "volMax", "pitchMin", "pitchMax", "distMin", "distMax")
ALIAS_FLOATS2 = ("slavePercentage", "probability", "lfePercentage", "centerPercentage")
ENVELOPE = ("envelopMin", "envelopMax", "envelopPercentage")


def _u32(raw, offset):
    return struct.unpack_from("<I", raw, offset)[0]


def read_snd_curve(w, knots_out=None, ptr=None):
    """A SndCurve (asset type 8) stored inline (struct in the temp block). Returns its name;
    knots_out (a list) receives its knots [[fraction, value], ...]. ptr: the pointer it is
    loaded through (an insert pointer gets its slot, Load_SndCurvePtr db_load.cpp:1603)."""
    r = w.r
    w.push(BLOCK_TEMP)
    w.alloc(4, SND_CURVE_SIZE, r.pos, None)
    w.allocs[-1].append(ASSET_SND_CURVE)
    if ptr == PTR_INSERT:
        w.alloc(4, 4, r.pos, ("sndCurve", None), "insertSlot")
    name_ptr = r.u32()
    knots = r.i32()
    if not 0 <= knots <= 8:
        raise AssetParseError("Implausible SndCurve knot count %d" % knots)
    raw = r.read_bytes(64)
    if knots_out is not None:
        knots_out.extend([list(struct.unpack_from("<2f", raw, 8 * i)) for i in range(knots)])
    name = w.string(name_ptr)
    w.pop()
    return name


def read_alias_list(r, walker=None):
    """Read a snd_alias_list_t with all aliases. Returns a record.

    walker: a BlockWalker to record into (for nested sounds); a new one
    otherwise. The alias list struct itself is in the temp block.
    """
    w = walker or BlockWalker(r)
    start = r.pos
    w.push(BLOCK_TEMP)
    name_ptr, head_ptr, count = struct.unpack("<IIi", w.asset_struct(ALIAS_LIST_SIZE, ASSET_SOUND))
    if not 0 <= count <= MAX_ALIASES:
        raise AssetParseError("Implausible alias count %d" % count)
    name = w.string(name_ptr)
    aliases = []
    if count and is_inline_pointer(head_ptr):
        raw = w.struct(ALIAS_SIZE * count, "aliasArray")
        array = w.allocs[-1]
        for i in range(count):
            aliases.append(_read_alias_data(w, raw[i * ALIAS_SIZE:(i + 1) * ALIAS_SIZE], array, i * ALIAS_SIZE))
    elif count and head_ptr != PTR_NULL and not is_block_reference(head_ptr):
        raise AssetParseError("Invalid alias array pointer")
    w.pop()
    return {"type": ASSET_SOUND, "typeName": "sound", "name": name, "offset": start,
            "end": r.pos, "aliases": aliases, "allocs": w.allocs, "stringRefs": w.refs,
            "assetRefs": w.asset_refs}


def _target(alloc, field, value):
    """The field at alloc + field is what later references point to. These targets have kinds
    of their own (refs.TYPED_KINDS): only a pointer of that kind refers to them."""
    if not isinstance(alloc[3], dict):
        alloc[3] = {}
    alloc[3][field] = value


def _read_alias_data(w, raw, array, offset):
    """The data behind one alias (Load_snd_alias_t, db_load.cpp:1641). array / offset: the
    alias array's allocation and the alias's offset in it."""
    r = w.r
    ptrs = struct.unpack_from("<5I", raw, 0)
    alias = {}
    for key, ptr in zip(("name", "subtitle", "secondaryAliasName", "chainAliasName"), ptrs[:4]):
        alias[key] = w.string(ptr)
    alias["sequence"] = struct.unpack_from("<i", raw, 20)[0]
    for i, key in enumerate(ALIAS_FLOATS):
        alias[key] = struct.unpack_from("<f", raw, 24 + 4 * i)[0]
    alias["flags"] = struct.unpack_from("<I", raw, 48)[0]
    for i, key in enumerate(ALIAS_FLOATS2):
        alias[key] = struct.unpack_from("<f", raw, 52 + 4 * i)[0]
    alias["startDelay"] = struct.unpack_from("<i", raw, 68)[0]
    for i, key in enumerate(ENVELOPE):
        alias[key] = struct.unpack_from("<f", raw, 76 + 4 * i)[0]

    # soundFile (SoundFile struct, virtual block)
    alias["file"] = None
    alias["loaded"] = False
    if is_inline_pointer(ptrs[4]):
        alias["filePos"] = r.pos                     # zone offset of the SoundFile (target of later references)
        sf = w.struct(SOUND_FILE_SIZE, "soundFile")
        file_alloc = w.allocs[-1]
        _target(file_alloc, 0, ("soundFile", None))  # a later alias with the same file points here
        ftype = sf[0]
        a, b = struct.unpack_from("<2I", sf, 4)
        if ftype == SAT_STREAMED:
            alias["file"] = {"dir": w.string(a), "name": w.string(b)}
        elif ftype == SAT_LOADED:
            alias["loaded"] = True
            if is_inline_pointer(a):                 # LoadedSound asset
                w.push(BLOCK_TEMP)
                ls = w.asset_struct(LOADED_SOUND_SIZE, ASSET_LOADED_SOUND)
                if a == PTR_INSERT:                  # Load_LoadedSoundPtr :1535: DB_InsertPointer
                    w.alloc(4, 4, r.pos, ("loadedSound", None), "insertSlot")
                lname_ptr, info, data_ptr = _u32(ls, 0), ls[4:40], _u32(ls, 40)
                alias["file"] = {"dir": None, "name": w.string(lname_ptr)}
                # a SoundFile that names the same loaded sound later points to this pointer field
                _target(file_alloc, 4, ("loadedSound", alias["file"]["name"]))
                # AILSOUNDINFO: format, data_ptr, data_len, rate, bits, channels, samples, block_size, initial_ptr
                fmt, _, dlen, rate, bits, chans, samples, block = struct.unpack_from("<iIIIiiII", info, 0)
                alias["info"] = {"format": fmt, "rate": rate, "bits": bits, "channels": chans,
                                 "samples": samples, "blockSize": block, "dataLen": dlen}
                # an insert pointer: the loader keeps a pointer slot for later references
                # (the engine's Load_MssSound calls DB_InsertPointer)
                if data_ptr == PTR_INSERT:
                    w.alloc(4, 4, r.pos, None)
                    w.allocs[-1].append("insertSlot")
                if is_inline_pointer(data_ptr):
                    alias["info"]["dataPos"] = r.pos
                    w.alloc(1, dlen, r.pos, None, "temp")              # data_len bytes in the temp block
                    r.skip(dlen)
                w.pop()
            elif a != PTR_NULL:
                w.asset_refs.append((a, "loaded_sound"))
        else:
            raise AssetParseError("Unknown SoundFile type %d" % ftype)
    elif ptrs[4] != PTR_NULL:
        alias["file"] = w.asset_ref(ptrs[4])

    # volumeFalloffCurve (SndCurve asset)
    curve_ptr = struct.unpack_from("<I", raw, 72)[0]
    alias["volumeFalloffCurve"] = None
    if is_inline_pointer(curve_ptr):
        alias["curveKnots"] = []
        alias["volumeFalloffCurve"] = read_snd_curve(w, alias["curveKnots"], curve_ptr)
        # a later alias with the same curve points to this alias's pointer field
        _target(array, offset + 72, ("sndCurve", alias["volumeFalloffCurve"]))
    elif curve_ptr != PTR_NULL:
        alias["volumeFalloffCurve"] = w.asset_ref(curve_ptr)

    # speakerMap (virtual block)
    alias["speakerMap"] = None
    map_ptr = struct.unpack_from("<I", raw, 88)[0]
    if is_inline_pointer(map_ptr):
        sm = w.struct(SPEAKER_MAP_SIZE, "speakerMap")
        alloc = w.allocs[-1]
        alias["speakerMap"] = w.string(struct.unpack_from("<I", sm, 4)[0])
        if isinstance(alias["speakerMap"], str):    # later aliases refer to this struct
            alloc[3] = alias["speakerMap"].encode("latin-1")
        else:                                       # (its own name is a reference or missing)
            _target(alloc, 0, ("speakerMap", alias["speakerMap"]))
    elif is_block_reference(map_ptr):
        alias["speakerMap"] = w.asset_ref(map_ptr)
    return alias
