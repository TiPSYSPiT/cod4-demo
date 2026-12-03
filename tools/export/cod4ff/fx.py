"""FxEffectDef (asset type 25): the stream of an effect definition.

Read like the engine does (KisakCOD database/db_load.cpp; structs in
gfx_d3d/fxprimitives.h):

FxEffectDef, 32 bytes (fxprimitives.h:67)                 Load_FxEffectDef, db_load.cpp:3998
    0x00  ptr   name
    0x04  int   flags, totalSize, msecLoopingLife
    0x10  int   elemDefCountLooping, elemDefCountOneShot, elemDefCountEmission
    0x1C  ptr   elemDefs                 FxElemDef[sum of the three counts]
    -> name\\0, the element array (4-byte aligned), then element by element its data
    The struct is in the temp block (Load_FxEffectDefHandle :3777).

FxElemDef, 252 bytes (fxprimitives.h:429)                 Load_FxElemDef, db_load.cpp:3952
    0xB0  u8    elemType, visualCount, velIntervalCount, visStateIntervalCount
    0xB4  ptr   velSamples               FxElemVelStateSample[velIntervalCount + 1], 96 bytes
    0xB8  ptr   visSamples               FxElemVisStateSample[visStateIntervalCount + 1], 48 bytes
    0xBC  FxElemDefVisuals visuals       one handle, or a pointer to an array of them
    0xD8  ptr   effectOnImpact, effectOnDeath, effectEmitted     effect names (strings)
    0xF4  ptr   trailDef                 FxTrailDef, 28 bytes
    -> velSamples, visSamples, the visuals, the three effect names, the trail def with its
       vertices (20 bytes each) and indices (u16, 2-byte aligned) (Load_FxTrailDef :3935)

The visuals (Load_FxElemDefVisuals :3903, Load_FxElemVisuals :3852):
    elemType 9 (decal)        an array of FxElemMarkVisuals[visualCount], 8 bytes: two Material
                              handles each (Load_FxElemMarkVisuals :3830)
    visualCount > 1           an array of FxElemVisuals[visualCount], 4 bytes each
    else                      the field itself is the one FxElemVisuals
    one FxElemVisuals by elemType: 5 an XModel pointer, 10 an effect name (string), 8 a sound
    name (string), 6 and 7 (lights) nothing, every other type a Material handle.

None of the pointers to arrays is ever a reference: whatever is not null follows in the
stream. A Material, XModel or effect behind a handle is an asset: its struct goes to the temp
block, an insert pointer (-2) gets its 4-byte slot, a later handle to the same asset refers
to the handle field (or slot) that loaded it first.

read_fx_record() is the one reader of this stream. The sequential parser reads the effects of
the asset list with it, the weapon and impact table readers the effects stored inside them,
and cod4-demo's effect export builds its definitions from the record: every array's zone
offset is in it, and "events" lists in stream order what the reader met (for a caller that
keeps a layout of its own).
"""

import re
import struct

from .assetnames import _placeholder
from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL, is_inline_pointer

ASSET_FX = 25
FX_DEF_SIZE = 32
ELEM_DEF_SIZE = 252
VEL_SAMPLE_SIZE = 96
VIS_SAMPLE_SIZE = 48
MARK_VISUALS_SIZE = 8
TRAIL_DEF_SIZE = 28
TRAIL_VERTEX_SIZE = 20
ELEM_MODEL, ELEM_OMNI_LIGHT, ELEM_SPOT_LIGHT, ELEM_SOUND, ELEM_DECAL, ELEM_RUNNER = 5, 6, 7, 8, 9, 10
MAX_ELEMS = 256

_NAME_RE = re.compile(r"^,?[A-Za-z0-9_\-./ ]+$")


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def _follows(ptr):
    """A pointer to an array of an effect: null, or the array follows (never a reference)."""
    return PTR_FOLLOWING if ptr != PTR_NULL else PTR_NULL


class _Events:
    """What the reader met, in stream order, for callers with a layout of their own:
    ("ref", pointer, kind, path)       a reference: kind "string", "material" or "xmodel"
    ("material", i0, i1, path)         an inline material: w.allocs[i0:i1] are its allocations
    ("xmodel", i0, i1, path)           an inline model
    path: ("name",), ("elem", i, key) or ("visual", i, k) - where the value belongs."""

    def __init__(self, w):
        self.w = w
        self.list = []

    def mark(self):
        return len(self.w.allocs) if self.w.allocs is not None else 0

    def ref(self, ptr, kind, path):
        self.list.append(("ref", ptr, kind, path))


def read_fx_record(w):
    """Read the FxEffectDef at the walker position; returns its record:

        name, nameRef, placeholder, offset, end, flags, totalSize, msecLoopingLife,
        counts [looping, oneShot, emission], elemsAt
        elems  [{offset, type, visualCount, velIntervalCount, visStateIntervalCount, velAt,
                 visAt, visualsAt, visuals [{kind, ptr, field, name, record}], effectOnImpact,
                 effectOnDeath, effectEmitted, trailAt, trailVertsAt, trailIndsAt}]
        events (see _Events)

    Offsets are zone offsets (None: not stored). A visual's kind is "material", "model",
    "effect", "sound" or None (a light); name is the inline name (None for a reference),
    record the inline material's record.
    """
    zone, r = w.zone, w.r
    s = r.pos
    name = _placeholder(zone, s, FX_DEF_SIZE)
    if name is not None:                        # ',name': an effect of another zone
        w.struct(FX_DEF_SIZE, ASSET_FX)
        w.string(PTR_FOLLOWING)
        return {"type": ASSET_FX, "typeName": "fx", "name": name, "nameRef": None, "placeholder": True,
                "offset": s, "end": r.pos, "elems": [], "events": []}
    if s + FX_DEF_SIZE > len(zone):
        raise w.error("FxEffectDef exceeds the zone")
    name_ptr, flags, total, looping_life, n_loop, n_one, n_emit, elems_ptr = struct.unpack_from("<IiiiiiiI", zone, s)
    count = n_loop + n_one + n_emit
    if min(n_loop, n_one, n_emit) < 0 or count > MAX_ELEMS or name_ptr in (PTR_NULL, PTR_INSERT):
        raise w.error("Not an FxEffectDef at 0x%X" % s)
    ev = _Events(w)
    w.struct(FX_DEF_SIZE, ASSET_FX)
    w.push(BLOCK_VIRTUAL)
    name = w.string(name_ptr)
    if name is None:
        ev.ref(name_ptr, "string", ("name",))
    elif not _NAME_RE.match(name):
        raise w.error("Implausible effect name %r" % name[:64])
    elems = []
    base = w.array(_follows(elems_ptr), count, ELEM_DEF_SIZE)
    for i in range(count if base is not None else 0):
        e = base + i * ELEM_DEF_SIZE
        etype, visual_count, vel_n, vis_n = zone[e + 176:e + 180]
        vel_ptr, vis_ptr, visuals_ptr = struct.unpack_from("<3I", zone, e + 180)
        elem = {"offset": e, "type": etype, "visualCount": visual_count, "velIntervalCount": vel_n,
                "visStateIntervalCount": vis_n, "visuals": []}
        elem["velAt"] = w.array(_follows(vel_ptr), vel_n + 1, VEL_SAMPLE_SIZE)
        elem["visAt"] = w.array(_follows(vis_ptr), vis_n + 1, VIS_SAMPLE_SIZE)
        elem["visualsAt"] = None
        if etype == ELEM_DECAL:
            arr = elem["visualsAt"] = w.array(_follows(visuals_ptr), visual_count, MARK_VISUALS_SIZE)
            for k in range(2 * visual_count if arr is not None else 0):
                elem["visuals"].append(_material(w, ev, _u32(zone, arr + 4 * k), arr + 4 * k, ("visual", i, k)))
        elif visual_count > 1:
            arr = elem["visualsAt"] = w.array(_follows(visuals_ptr), visual_count, 4)
            for k in range(visual_count if arr is not None else 0):
                elem["visuals"].append(_visual(w, ev, etype, _u32(zone, arr + 4 * k), arr + 4 * k, ("visual", i, k)))
        else:
            # the field itself is the handle, also when the element says it has no visual
            # (Load_FxElemDefVisuals, db_load.cpp:3903: its last branch)
            visual = _visual(w, ev, etype, visuals_ptr, e + 188, ("visual", i, 0))
            if visual_count or visuals_ptr:
                elem["visuals"].append(visual)
        for key, off in (("effectOnImpact", 216), ("effectOnDeath", 220), ("effectEmitted", 224)):
            ptr = _u32(zone, e + off)
            elem[key] = w.string(ptr)
            if ptr and elem[key] is None:
                ev.ref(ptr, "string", ("elem", i, key))
        elem["trailAt"] = trail = w.array(_follows(_u32(zone, e + 244)), 1, TRAIL_DEF_SIZE)
        elem["trailVertsAt"] = elem["trailIndsAt"] = None
        if trail is not None:
            vert_count, verts_ptr, ind_count, inds_ptr = struct.unpack_from("<iIiI", zone, trail + 12)
            elem["trailVertsAt"] = w.array(_follows(verts_ptr), vert_count, TRAIL_VERTEX_SIZE)
            elem["trailIndsAt"] = w.array(_follows(inds_ptr), ind_count, 2, 2)
        elems.append(elem)
    w.pop()
    return {"type": ASSET_FX, "typeName": "fx", "name": name, "nameRef": name_ptr if name is None else None,
            "placeholder": False, "offset": s, "end": r.pos, "flags": flags, "totalSize": total,
            "msecLoopingLife": looping_life, "counts": [n_loop, n_one, n_emit], "elemsAt": base,
            "elems": elems, "events": ev.list}


def _visual(w, ev, etype, ptr, field, path):
    """One FxElemVisuals (Load_FxElemVisuals, db_load.cpp:3852)."""
    if etype == ELEM_MODEL:
        visual = {"kind": "model", "ptr": ptr, "field": field, "name": None, "record": None}
        if is_inline_pointer(ptr):
            i0, models = ev.mark(), getattr(w, "models", None)
            n = len(models) if models is not None else 0
            w.xmodel(ptr, field)
            visual["name"] = w.inline_models.get(field)
            if models is not None and len(models) > n:
                visual["record"] = models[-1]
            ev.list.append(("xmodel", i0, ev.mark(), path))
        elif ptr:
            ev.ref(ptr, "xmodel", path)
        return visual
    if etype in (ELEM_RUNNER, ELEM_SOUND):
        visual = {"kind": "effect" if etype == ELEM_RUNNER else "sound", "ptr": ptr, "field": field,
                  "name": w.string(ptr)}
        if ptr and visual["name"] is None:
            ev.ref(ptr, "string", path)
        return visual
    if etype in (ELEM_OMNI_LIGHT, ELEM_SPOT_LIGHT):
        return {"kind": None, "ptr": ptr, "field": field, "name": None}
    return _material(w, ev, ptr, field, path)


def _material(w, ev, ptr, field, path):
    """A Material handle of an effect (Load_MaterialHandle, db_load.cpp:2635)."""
    visual = {"kind": "material", "ptr": ptr, "field": field, "name": None, "record": None}
    if is_inline_pointer(ptr):
        i0, n = ev.mark(), len(w.materials)
        w.material(ptr, field)
        visual["name"] = w.inline_materials.get(field)
        if len(w.materials) > n:
            visual["record"] = w.materials[-1]
        ev.list.append(("material", i0, ev.mark(), path))
        if visual["name"] is None and visual["record"] and visual["record"].get("nameRef"):
            ev.ref(visual["record"]["nameRef"], "string", path)
    elif ptr:
        ev.ref(ptr, "material", path)
    return visual


def read_fx_asset(r):
    """A top-level effect (asset type 25) for the sequential parser (Load_FxEffectDefHandle,
    db_load.cpp:3777)."""
    from .xmodelstream import AssetWalk
    zone, start = r.data, r.pos
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    rec = read_fx_record(w)
    w.pop()
    rec.update(allocs=w.allocs, stringRefs=w.refs, materials=w.materials, dataRefs=w.data_refs,
               assetRefs=w.asset_refs)
    r.pos = w.r.pos
    return rec
