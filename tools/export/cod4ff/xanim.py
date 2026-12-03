"""XAnimParts (asset type 2): the stream of an animation.

Read like the engine does (KisakCOD database/db_load.cpp; struct in
xanim/xanim.h:151):

XAnimParts, 88 bytes                                       Load_XAnimParts, db_load.cpp:1316
    0x00  ptr   name
    0x04  u16   dataByteCount, dataShortCount, dataIntCount, randomDataByteCount,
                randomDataIntCount, numframes
    0x10  u8    bLoop, bDelta, boneCount[10], notifyCount, assetType, isDefault (+1)
    0x20  u32   randomDataShortCount, indexCount
    0x28  f32   framerate, frequency
    0x30  ptr   names, dataByte, dataShort, dataInt, randomDataShort, randomDataByte,
                randomDataInt, indices, notify, deltaPart
    -> name\\0, then in this order (alignment in the virtual block in brackets):
       names           u16[boneCount[9]] script strings                          [2]
       notify          XAnimNotifyInfo[notifyCount], 8 bytes each                [4]
       deltaPart       XAnimDeltaPart, 8 bytes {ptr trans, ptr quat}             [4]
       dataByte        u8[dataByteCount]                                         [1]
       dataShort       i16[dataShortCount]                                       [2]
       dataInt         i32[dataIntCount]                                         [4]
       randomDataShort i16[randomDataShortCount]                                 [2]
       randomDataByte  u8[randomDataByteCount]                                   [1]
       randomDataInt   i32[randomDataIntCount]                                   [4]
       indices         u16[indexCount] if numframes >= 256, else u8[indexCount]  [2 / 1]
                                                           (Load_XAnimIndices :1080)
    The struct is in the temp block (Load_XAnimPartsPtr :1381).

The delta part (root motion; Load_XAnimDeltaPart :1160):
    trans  XAnimPartTrans [4]: u16 size, u8 smallTrans (+1), then          (:1278, :1264)
           size == 0: one vec3 (12 bytes)
           size > 0:  XAnimPartTransFrames: f32 mins[3], size[3], ptr frames, then the frame
                      indices right behind it, u16 or u8 [size + 1] by numframes  (:1246, :1177)
                      -> frames: u8[3][size + 1] [1] if smallTrans, else u16[3][size + 1] [4]
                                                           (Load_XAnimDynamicFrames :1221)
    quat   XAnimDeltaPartQuat [4]: u16 size (+2), then                     (:1151, :1137)
           size == 0: one XQuat2 (i16[2])
           size > 0:  ptr frames, the frame indices [size + 1] right behind it
                      -> frames: i16[2][size + 1] [4]                      (:1119, :1099)

None of these pointers is ever a reference: whatever is not null follows in the stream.

read_xanim_record() is the one reader of this stream; it gives the zone offset of every array,
which is all a decoder needs (cod4-demo's xanim.py decodes the bone tracks from them).
"""

import re
import struct

from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL

ASSET_XANIMPARTS = 2
XANIM_SIZE = 88
NOTIFY_SIZE = 8

_NAME_RE = re.compile(r"^,?[A-Za-z0-9_][A-Za-z0-9_\-.@#$+ ]*$")
_HEADER = struct.Struct("<I6H2B10s3BxIIff10I")


def _follows(ptr):
    return PTR_FOLLOWING if ptr != PTR_NULL else PTR_NULL


def read_xanim_record(w):
    """Read the XAnimParts at the walker position; returns its record: name, placeholder,
    offset, end, the struct's fields (numframes, loop, delta = bDelta, boneCount, ...), and the
    zone offsets of the arrays (None: not stored):

        namesAt, notifyAt, deltaAt, dataByteAt, dataShortAt, dataIntAt, randomDataShortAt,
        randomDataByteAt, randomDataIntAt, indicesAt
        deltaPart  {transAt, transSize, smallTrans, transFramesAt (the XAnimPartTransFrames),
                    transIndicesAt, transDataAt (the frames, or the one vec3),
                    quatAt, quatSize, quatIndicesAt, quatDataAt (the frames, or the one XQuat2)}
    """
    zone, r = w.zone, w.r
    s = r.pos
    if s + XANIM_SIZE > len(zone):
        raise w.error("XAnimParts exceeds the zone")
    (name_ptr, nbyte, nshort, nint, nrbyte, nrint, numframes, loop, delta, bone_count, notify_count,
     asset_type, is_default, nrshort, nindex, framerate, frequency,
     names_ptr, byte_ptr, short_ptr, int_ptr, rshort_ptr, rbyte_ptr, rint_ptr, idx_ptr, notify_ptr,
     delta_ptr) = _HEADER.unpack_from(zone, s)
    if name_ptr in (PTR_NULL, PTR_INSERT) or loop > 1 or delta > 1 or is_default > 1:
        raise w.error("Not an XAnimParts at 0x%X" % s)
    bone_count = list(bone_count)
    wide = numframes >= 256
    w.struct(XANIM_SIZE, ASSET_XANIMPARTS)
    w.push(BLOCK_VIRTUAL)
    name = w.string(name_ptr)
    if name is not None and not _NAME_RE.match(name):
        raise w.error("Implausible animation name %r" % name[:64])
    rec = {"type": ASSET_XANIMPARTS, "typeName": "xanimparts", "name": name,
           "nameRef": name_ptr if name is None else None,
           "placeholder": bool(name and name.startswith(",") and not any(zone[s + 4:s + XANIM_SIZE])),
           "offset": s, "numframes": numframes, "loop": bool(loop), "delta": bool(delta),
           "boneCount": bone_count, "notifyCount": notify_count, "framerate": framerate,
           "frequency": frequency, "indexCount": nindex,
           "counts": {"dataByte": nbyte, "dataShort": nshort, "dataInt": nint, "randomDataShort": nrshort,
                      "randomDataByte": nrbyte, "randomDataInt": nrint}}
    rec["namesAt"] = w.array(_follows(names_ptr), bone_count[9], 2, 2)
    rec["notifyAt"] = w.array(_follows(notify_ptr), notify_count, NOTIFY_SIZE)
    rec["deltaAt"] = part = w.array(_follows(delta_ptr), 1, 8)
    rec["deltaPart"] = d = {"transAt": None, "transSize": 0, "smallTrans": False, "transFramesAt": None,
                            "transIndicesAt": None, "transDataAt": None, "quatAt": None, "quatSize": 0,
                            "quatIndicesAt": None, "quatDataAt": None}
    if part is not None:
        trans_ptr, quat_ptr = struct.unpack_from("<2I", zone, part)
        index_size = 2 if wide else 1
        if trans_ptr:
            # the 4-byte header and what follows it at once are one allocation
            at = r.pos
            size, small = struct.unpack_from("<HB", zone, at)
            d.update(transAt=at, transSize=size, smallTrans=bool(small))
            if size:
                d["transFramesAt"] = at + 4
                d["transIndicesAt"] = at + 32
                frames_ptr = struct.unpack_from("<I", zone, at + 28)[0]
                w.array(PTR_FOLLOWING, 1, 32 + index_size * (size + 1))
                if small:
                    d["transDataAt"] = w.array(_follows(frames_ptr), size + 1, 3, 1)
                else:
                    d["transDataAt"] = w.array(_follows(frames_ptr), size + 1, 6)
            else:
                w.array(PTR_FOLLOWING, 1, 16)
                d["transDataAt"] = at + 4
        if quat_ptr:
            at = r.pos
            size = struct.unpack_from("<H", zone, at)[0]
            d.update(quatAt=at, quatSize=size)
            if size:
                d["quatIndicesAt"] = at + 8
                frames_ptr = struct.unpack_from("<I", zone, at + 4)[0]
                w.array(PTR_FOLLOWING, 1, 8 + index_size * (size + 1))
                d["quatDataAt"] = w.array(_follows(frames_ptr), size + 1, 4)
            else:
                w.array(PTR_FOLLOWING, 1, 8)
                d["quatDataAt"] = at + 4
    rec["dataByteAt"] = w.array(_follows(byte_ptr), nbyte, 1, 1)
    rec["dataShortAt"] = w.array(_follows(short_ptr), nshort, 2, 2)
    rec["dataIntAt"] = w.array(_follows(int_ptr), nint, 4)
    rec["randomDataShortAt"] = w.array(_follows(rshort_ptr), nrshort, 2, 2)
    rec["randomDataByteAt"] = w.array(_follows(rbyte_ptr), nrbyte, 1, 1)
    rec["randomDataIntAt"] = w.array(_follows(rint_ptr), nrint, 4)
    if wide:
        rec["indicesAt"] = w.array(_follows(idx_ptr), nindex, 2, 2)
    else:
        rec["indicesAt"] = w.array(_follows(idx_ptr), nindex, 1, 1)
    w.pop()
    rec["end"] = r.pos
    return rec


def read_xanim_asset(r):
    """A top-level animation (asset type 2) for the sequential parser (Load_XAnimPartsPtr,
    db_load.cpp:1381)."""
    from .xmodelstream import AssetWalk
    zone, start = r.data, r.pos
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    rec = read_xanim_record(w)
    w.pop()
    rec.update(allocs=w.allocs, stringRefs=w.refs)
    r.pos = w.r.pos
    return rec
