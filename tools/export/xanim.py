"""XAnimParts (player animations) from a zone, as keyframe tracks (cod4-demo).

Layout (KisakCOD xanim/xanim.h, database/db_load.cpp Load_XAnimParts), 88 bytes:
    0x00 ptr name             0x04 u16 dataByteCount, dataShortCount, dataIntCount,
    0x0A u16 randomDataByteCount, randomDataIntCount, 0x0E u16 numframes
    0x10 u8 bLoop, bDelta     0x12 u8 boneCount[10]   0x1C u8 notifyCount, assetType, isDefault
    0x20 u32 randomDataShortCount   0x24 u32 indexCount   0x28 f32 framerate, frequency
    0x30 ptr names, dataByte, dataShort, dataInt, randomDataShort, randomDataByte, randomDataInt,
         indices, notify, deltaPart
Stream order after the struct: name, names u16[boneCount[9]] (script strings), notify (8 bytes
each), deltaPart (root motion, see _read_delta), dataByte, dataShort, dataInt, randomDataShort, randomDataByte,
randomDataInt, indices (u8 if numframes < 256 else u16). Non-null pointers are always inline.
The stream itself is read by the parser (cod4ff/xanim.py, read_xanim_record: the one reader of
this layout, also the sequential pass's); read_xanim() decodes the tracks from its offsets.

Decoding follows XAnimCalcParts (xanim/xanim_calc.cpp). boneCount[] per part type:
    0 no rotation (identity)          1 animated rotation, 2 components (z, w)
    2 animated rotation, 4 components 3 static rotation (z, w)   4 static rotation (4)
    5 animated translation, u8 keys   6 animated translation, u16 keys
    7 static translation              8 no translation           9 = number of bones
Rotation parts are in name order; translation parts name their bone in dataByte. A key table
(frame numbers, tableSize + 1 entries) precedes each animated part. Rotations are the bone's
local rotation (absolute); translations are offsets added to the model's rest translation
(dobj_skel.cpp: childMat->trans + model->trans).
"""

import math
import struct

from cod4ff.blockwalk import BLOCK_TEMP
from cod4ff.xanim import read_xanim_record
from cod4ff.xmodelstream import AssetWalk

XANIM_SIZE = 88


def _u16(z, p, n):
    return list(struct.unpack_from("<%dH" % n, z, p)) if n else []


def _read_delta(zone, d, numframes):
    """XAnimDeltaPart (root motion, XAnim_CalcDeltaForTime): the movement of the whole model, from
    the offsets the parser found (the "deltaPart" of cod4ff.xanim.read_xanim_record).
    -> {"trans": [frames], [[x, y, z]...] | None, "rot": [frames], [yaw degrees...] | None}"""
    wide = numframes >= 256
    out = {"trans": None, "rot": None}

    def indices(p, size):
        return _u16(zone, p, size + 1) if wide else list(zone[p:p + size + 1])

    if d["transAt"] is not None:
        size, small = d["transSize"], d["smallTrans"]
        if size:
            p = d["transDataAt"]
            if p is not None:
                mins_size = struct.unpack_from("<6f", zone, d["transFramesAt"])
                frames = indices(d["transIndicesAt"], size)
                raw = list(zone[p:p + 3 * (size + 1)]) if small else _u16(zone, p, 3 * (size + 1))
                vals = [[round(mins_size[c] + mins_size[3 + c] * raw[3 * j + c], 3) for c in range(3)] for j in range(size + 1)]
                out["trans"] = (frames, vals)
        else:
            out["trans"] = ([0], [[round(v, 3) for v in struct.unpack_from("<3f", zone, d["transDataAt"])]])
    if d["quatAt"] is not None:
        size = d["quatSize"]
        yaw = lambda z, w: round(math.degrees(2 * math.atan2(z, w)), 3)
        if size:
            p = d["quatDataAt"]
            if p is not None:
                frames = indices(d["quatIndicesAt"], size)
                raw = struct.unpack_from("<%dh" % (2 * (size + 1)), zone, p)
                out["rot"] = (frames, [yaw(raw[2 * j], raw[2 * j + 1]) for j in range(size + 1)])
        else:
            z, w = struct.unpack_from("<2h", zone, d["quatDataAt"])
            out["rot"] = ([0], [yaw(z, w)])
    return out


def read_xanim(zone, s, script_strings):
    """-> dict {name, numframes, framerate, loop, delta, root (see _read_delta), bones: {name: {rot, trans}}, end}

    rot / trans: None (not animated by this clip), ("static", value) or
    ("keys", [frame...], [value...]); rot values are normalised quaternions [x, y, z, w].

    The stream is read by the parser (cod4ff.xanim.read_xanim_record, the one reader of an
    animation's layout); this function decodes the tracks from the offsets it gives."""
    name_ptr, = struct.unpack_from("<I", zone, s)
    framerate, = struct.unpack_from("<f", zone, s + 40)
    # numframes 0: a single-frame pose (the view models' idle poses), every part static
    if name_ptr != 0xFFFFFFFF or not 0 < framerate <= 1000:
        raise ValueError("not an XAnimParts")
    walk = AssetWalk(zone, s)
    walk.push(BLOCK_TEMP)
    rec = read_xanim_record(walk)
    walk.pop()
    name, numframes, loop, delta, bc = rec["name"], rec["numframes"], rec["loop"], rec["delta"], rec["boneCount"]
    counts = rec["counts"]
    nbyte, nshort, nint = counts["dataByte"], counts["dataShort"], counts["dataInt"]
    nrshort, nrbyte, nindex = counts["randomDataShort"], counts["randomDataByte"], rec["indexCount"]
    nb = bc[9]
    ids = _u16(zone, rec["namesAt"], nb) if rec["namesAt"] is not None else []
    names = [script_strings[i] if i < len(script_strings) else "bone%d" % i for i in ids]
    # XAnimNotifyInfo: the name (a script string) and the time (a fraction of the clip), 8 bytes each
    notes = []
    if rec["notifyAt"] is not None:
        p = rec["notifyAt"]
        for i in range(rec["notifyCount"]):
            sid, = struct.unpack_from("<H", zone, p + 8 * i)
            at, = struct.unpack_from("<f", zone, p + 8 * i + 4)
            if sid < len(script_strings) and script_strings[sid]:
                notes.append([script_strings[sid].lower(), round(at, 4)])
    root = _read_delta(zone, rec["deltaPart"], numframes) if rec["deltaAt"] is not None else {"trans": None, "rot": None}
    data_byte, data_short, data_int = rec["dataByteAt"], rec["dataShortAt"], rec["dataIntAt"]
    rshort, rbyte = rec["randomDataShortAt"], rec["randomDataByteAt"]
    wide = numframes >= 256
    idx = rec["indicesAt"]
    end = rec["end"]

    # cursors over the data streams (element offsets)
    cur = {"b": 0, "s": 0, "i": 0, "rs": 0, "rb": 0, "x": 0}
    B = lambda n: list(zone[data_byte + cur["b"]: data_byte + cur["b"] + n])
    S = lambda n: _u16(zone, data_short + 2 * cur["s"], n)
    SS = lambda n: list(struct.unpack_from("<%dh" % n, zone, data_short + 2 * cur["s"])) if n else []
    F = lambda n: list(struct.unpack_from("<%df" % n, zone, data_int + 4 * cur["i"]))

    def key_table():
        """frame numbers of the next animated part (tableSize + 1 keys)"""
        table = S(1)[0]
        cur["s"] += 1
        if wide:
            if table >= 64:
                coarse = ((table - 1) >> 8) + 1
                cur["s"] += coarse + 1
                frames = _u16(zone, idx + 2 * cur["x"], table + 1)
                cur["x"] += table + 1
            else:
                frames = S(table + 1)
                cur["s"] += table + 1
        else:
            frames = B(table + 1)
            cur["b"] += table + 1
        return table, frames

    def norm(q):
        n = math.sqrt(sum(c * c for c in q)) or 1.0
        return [round(c / n, 5) for c in q]

    bones = {n: {"rot": None, "trans": None} for n in names}
    k = 0
    for _ in range(bc[0]):                                   # no rotation: identity
        bones[names[k]]["rot"] = ("static", [0.0, 0.0, 0.0, 1.0]); k += 1
    for _ in range(bc[1]):                                   # animated (z, w)
        table, frames = key_table()
        raw = struct.unpack_from("<%dh" % (2 * (table + 1)), zone, rshort + 2 * cur["rs"])
        cur["rs"] += 2 * table + 2
        vals = [norm([0.0, 0.0, raw[2 * j] / 32767.0, raw[2 * j + 1] / 32767.0]) for j in range(table + 1)]
        bones[names[k]]["rot"] = ("keys", frames, vals); k += 1
    for _ in range(bc[2]):                                   # animated full quaternion
        table, frames = key_table()
        raw = struct.unpack_from("<%dh" % (4 * (table + 1)), zone, rshort + 2 * cur["rs"])
        cur["rs"] += 4 * table + 4
        vals = [norm([raw[4 * j + c] / 32767.0 for c in range(4)]) for j in range(table + 1)]
        bones[names[k]]["rot"] = ("keys", frames, vals); k += 1
    for _ in range(bc[3]):                                   # static (z, w)
        v = SS(2); cur["s"] += 2
        bones[names[k]]["rot"] = ("static", norm([0.0, 0.0, v[0] / 32767.0, v[1] / 32767.0])); k += 1
    for _ in range(bc[4]):                                   # static full
        v = SS(4); cur["s"] += 4
        bones[names[k]]["rot"] = ("static", norm([c / 32767.0 for c in v])); k += 1
    for small in (True, False):                              # animated translations (5: u8, 6: u16)
        for _ in range(bc[5] if small else bc[6]):
            bone = names[B(1)[0]]; cur["b"] += 1
            table, frames = key_table()
            mins_size = F(6); cur["i"] += 6
            if small:
                raw = list(zone[rbyte + cur["rb"]: rbyte + cur["rb"] + 3 * (table + 1)]); cur["rb"] += 3 * table + 3
            else:
                raw = _u16(zone, rshort + 2 * cur["rs"], 3 * (table + 1)); cur["rs"] += 3 * table + 3
            vals = [[round(mins_size[c] + mins_size[3 + c] * raw[3 * j + c], 4) for c in range(3)] for j in range(table + 1)]
            bones[bone]["trans"] = ("keys", frames, vals)
    for _ in range(bc[7]):                                   # static translation
        bone = names[B(1)[0]]; cur["b"] += 1
        bones[bone]["trans"] = ("static", [round(v, 4) for v in F(3)]); cur["i"] += 3
    for _ in range(bc[8]):                                   # no translation
        cur["b"] += 1
    # every stream must be used up exactly - a check of the layout
    used = {"dataByte": (cur["b"], nbyte), "dataShort": (cur["s"], nshort), "dataInt": (cur["i"], nint),
            "randomDataShort": (cur["rs"], nrshort), "randomDataByte": (cur["rb"], nrbyte), "indices": (cur["x"], nindex)}
    mismatch = {k: v for k, v in used.items() if v[0] != v[1]}
    return {"notes": notes, "name": name, "numframes": numframes, "framerate": round(framerate, 4), "loop": bool(loop),
            "delta": bool(delta), "root": root, "bones": bones, "end": end, "mismatch": mismatch}


def find_xanims(res, static=False):
    """name -> struct offset of every XAnimParts of an opened fast file: the animations of its asset list as the
    parser's pass read them (parser_hooks.records). static: also the single-frame poses (numframes 0)"""
    from parser_hooks import records
    zone, out = res["zone"], {}
    for rec in records(res, "xanimparts"):
        s = rec["offset"]
        numframes = struct.unpack_from("<H", zone, s + 14)[0]
        framerate = struct.unpack_from("<f", zone, s + 40)[0]
        if rec.get("name") and (0 < numframes or static and numframes == 0) and numframes < 20000 and 0 < framerate <= 1000:
            out.setdefault(rec["name"], s)
    return out
