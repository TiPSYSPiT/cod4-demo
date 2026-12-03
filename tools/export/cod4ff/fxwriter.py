"""Effects (FxEffectDef, asset type 25) as .efx source, for empty effects only.

Mods that remove an effect replace it with an effect that has one invisible
one-shot element and no visuals. Those can be written back as .efx. Real
effects cannot: their graphs are stored as sampled values and their element
names are gone, so read_empty_effect() returns None for them.

FxEffectDef, 32 bytes: ptr name, i32 flags, totalSize, msecLoopingLife,
elemDefCountLooping, elemDefCountOneShot, elemDefCountEmission, ptr elemDefs
FxElemDef, 252 bytes (the fields used here):
    0x00  i32    flags
    0x04  i32[2] spawn (looping interval and count, or one-shot range)
    0x0C  f32[2] spawnRange, 0x14 fadeInRange, 0x1C fadeOutRange
    0x24  f32    spawnFrustumCullRadius
    0x28  i32[2] spawnDelayMsec, 0x30 lifeSpanMsec
    0x38  f32[2] spawnOrigin[3], 0x50 spawnOffsetRadius, 0x58 spawnOffsetHeight
    0x60  f32[2] spawnAngles[3], 0x78 angularVelocity[3], 0x90 initialRotation
    0x98  f32[2] gravity (1 = 100 in the editor), 0xA0 reflectionFactor
    0xA8  atlas  (8 bytes)
    0xB0  u8     elemType, visualCount, velIntervalCount, visStateIntervalCount
    0xB4  ptr    velSamples, visSamples, visuals
    0xC0  f32[6] collMins, collMaxs
    0xD8  ptr    effectOnImpact, effectOnDeath, effectEmitted
    0xE4  f32[2] emitDist, emitDistVariance
    0xF4  ptr    trailDef
    0xF8  u8     sortOrder, lightingFrac
then the velocity samples (96 bytes each): the first float is the speed at
the start, in units per millisecond.

Not stored, so written with the editor's defaults: the element name, the
editor flags, the looping spawn values and graph curves whose scale is 0.
"""

import struct

from .weapons import format_float
from .zone import is_inline_pointer

EFFECT_SIZE = 32
ELEM_SIZE = 252
ELEM_TYPE_NONE = 5
EMPTY_FLAGS = 0x05000040        # spawnOffsetNone runRelToSpawn
SPEED_SCALE = 100               # velGraph scale of the editor


def read_empty_effect(zone, pos):
    """The FxElemDef values of an empty effect at pos, or None for any other effect."""
    name_ptr, _, _, _, looping, one_shot, emission, elem_ptr = struct.unpack_from("<IiiiiiiI", zone, pos)
    if (looping, one_shot, emission) != (0, 1, 0) or not is_inline_pointer(elem_ptr):
        return None
    e = pos + EFFECT_SIZE
    if is_inline_pointer(name_ptr):
        e = zone.index(b"\0", e) + 1
    if e + ELEM_SIZE + 96 > len(zone):
        return None
    flags = struct.unpack_from("<I", zone, e)[0]
    elem_type, visual_count, vel_count, vis_count = zone[e + 0xB0:e + 0xB4]
    refs = struct.unpack_from("<3I", zone, e + 0xD8) + struct.unpack_from("<I", zone, e + 0xF4)
    if flags != EMPTY_FLAGS or elem_type != ELEM_TYPE_NONE or visual_count or (vel_count, vis_count) != (1, 1) or any(refs):
        return None

    def rng(off, count=1):
        return struct.unpack_from("<%df" % (2 * count), zone, e + off)

    mins = struct.unpack_from("<3f", zone, e + 0xC0)
    maxs = struct.unpack_from("<3f", zone, e + 0xCC)
    return {
        "oneShot": struct.unpack_from("<2i", zone, e + 4), "spawnRange": rng(0x0C), "fadeIn": rng(0x14),
        "fadeOut": rng(0x1C), "cullRadius": struct.unpack_from("<f", zone, e + 0x24)[0],
        "delay": struct.unpack_from("<2i", zone, e + 0x28), "life": struct.unpack_from("<2i", zone, e + 0x30),
        "origin": rng(0x38, 3), "offsetRadius": rng(0x50), "offsetHeight": rng(0x58), "angles": rng(0x60, 3),
        "angleVel": rng(0x78, 3), "rotation": rng(0x90), "gravity": rng(0x98), "reflection": rng(0xA0),
        "collOffset": [(a + b) / 2 for a, b in zip(mins, maxs)], "collRadius": (maxs[0] - mins[0]) / 2,
        "sortOrder": zone[e + 0xF8], "lightingFrac": zone[e + 0xF9] / 255.0, "emitDist": rng(0xE4),
        "emitVariance": rng(0xEC), "speed": struct.unpack_from("<f", zone, e + ELEM_SIZE)[0],
    }


def _f(*values):
    return " ".join(format_float(float(v)) for v in values)


def _graph(key, scale, first, second):
    """A graph with two curves; each curve is a list of 'time value' rows."""
    lines = ["\t%s %s" % (key, _f(scale)), "\t{"]
    for curve in (first, second):
        lines += ["\t\t{"] + ["\t\t\t%s" % row for row in curve] + ["\t\t}"]
    return lines + ["\t};"]


FLAT = ("0 0", "1 0")
FADE = ("0 1", "1 0")


def efx_text(fx):
    """The .efx source of an empty effect (see read_empty_effect)."""
    def pair(key, values):
        return "\t%s %s;" % (key, _f(*values))

    lines = ["iwfx 2", "", "{", '\tname "shell";', "\teditorFlags useBackCompatVel boundingSphere;",
             "\tflags spawnOffsetNone runRelToSpawn;",
             pair("spawnRange", fx["spawnRange"]), pair("fadeInRange", fx["fadeIn"]), pair("fadeOutRange", fx["fadeOut"]),
             pair("spawnFrustumCullRadius", (fx["cullRadius"],)), "\tspawnLooping 200 0;",
             pair("spawnOneShot", fx["oneShot"]), pair("spawnDelayMsec", fx["delay"]), pair("lifeSpanMsec", fx["life"])]
    for i, axis in enumerate("XYZ"):
        lines.append(pair("spawnOrg" + axis, fx["origin"][2 * i:2 * i + 2]))
    lines += [pair("spawnOffsetRadius", fx["offsetRadius"]), pair("spawnOffsetHeight", fx["offsetHeight"])]
    for i, axis in enumerate(("Pitch", "Yaw", "Roll")):
        lines.append(pair("spawnAngle" + axis, fx["angles"][2 * i:2 * i + 2]))
    for i, axis in enumerate(("Pitch", "Yaw", "Roll")):
        lines.append(pair("angleVel" + axis, fx["angleVel"][2 * i:2 * i + 2]))
    base, amplitude = fx["reflection"]
    lines += [pair("initialRot", fx["rotation"]), pair("gravity", [v * 100 for v in fx["gravity"]]),
              pair("elasticity", (base + amplitude, -amplitude)), "\tatlasBehavior startFixed;", "\tatlasIndex 0;",
              "\tatlasFps 0;", "\tatlasLoopCount 0;", "\tatlasColIndexBits 0;", "\tatlasRowIndexBits 0;",
              "\tatlasEntryCount 0;"]
    start = fx["speed"] * 1000 / SPEED_SCALE
    lines += _graph("velGraph0X", SPEED_SCALE, ("0 " + _f(start), "1 0"), FLAT)
    for key in ("velGraph0Y", "velGraph0Z", "velGraph1X", "velGraph1Y", "velGraph1Z", "rotGraph"):
        lines += _graph(key, 0, FLAT, FLAT)
    lines += _graph("sizeGraph0", 0, FADE, FADE) + _graph("sizeGraph1", 0, FADE, FADE)
    lines += _graph("scaleGraph", 1, ("0 1", "1 1"), FADE)
    lines += _graph("colorGraph", 1, ("0 1 1 1", "1 0 0 0"), ("0 1 1 1", "1 0 0 0"))
    lines += _graph("alphaGraph", 1, FADE, FADE)
    lines += [pair("lightingFrac", (fx["lightingFrac"],)), pair("collOffset", fx["collOffset"]),
              pair("collRadius", (fx["collRadius"],)), '\tfxOnImpact "";', '\tfxOnDeath "";',
              "\tsortOrder %d;" % fx["sortOrder"], '\temission "";', pair("emitDist", fx["emitDist"]),
              pair("emitDistVariance", fx["emitVariance"]), "\ttrailSplitDist 0;", "\ttrailScrollTime 0;",
              "\ttrailRepeatDist 0;", "\tmodel", "\t{", "\t};", "}"]
    return "\n".join(lines) + "\n"


def build_effects(zone, assets, records):
    """records: the records of the sequential pass (an effect entry of the asset list is the
    record with its index). Returns ({path: text}, [names not written])."""
    by_index = {r["index"]: r for r in records if "index" in r}
    files, skipped = {}, []
    for a in assets:
        if a["typeName"] != "fx":
            continue
        rec = by_index.get(a["index"])
        fx = read_empty_effect(zone, rec["offset"]) if rec and a.get("name") else None
        if fx is None:
            skipped.append(a.get("name") or "(unnamed, asset #%d)" % a["index"])
        else:
            files["fx/%s.efx" % a["name"]] = efx_text(fx)
    return files, skipped
