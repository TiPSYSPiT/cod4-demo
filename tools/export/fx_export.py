"""The map's ambient effects: createfx placements + FX definitions -> maps3d/<map>/fx.json.

The game plays them client side (cg_client_side_effects_mp.cpp CG_StartClientSideEffects): it reads
maps/mp/<map>_fx.gsc for the names (level._effect["id"] = loadfx("path")) and
maps/createfx/<map>_fx.gsc for the placements (createOneshotEffect: origin, angles, fxid, delay) and
spawns each one with FX_SpawnOrientedEffect(def, delay * 1000, origin, AnglesToAxis(angles)), i.e.
started delay seconds (-15 by default) before time 0, so the looping ones run from the start.

FX definitions (KisakCOD gfx_d3d/fxprimitives.h, database/db_load.cpp Load_FxEffectDef):
    FxEffectDef  32 bytes   name, flags, totalSize, msecLoopingLife, elemDefCountLooping,
                            elemDefCountOneShot, elemDefCountEmission, elemDefs
    then (virtual block) the name, the FxElemDef array (252 bytes each), and per element its
    velSamples ((velIntervalCount + 1) x 96), visSamples ((visStateIntervalCount + 1) x 48),
    visuals (one inline handle or an array; materials, models, effect / sound names),
    effectOnImpact / OnDeath / Emitted names and the trail def.
A material, model or effect loaded inline (handle -1 / -2) is stored right there; a later handle to the
same asset is a reference to the handle field or insert slot that loaded it, or to its entry of the asset
list (DB_ConvertOffsetToAlias), and a name stored before is a reference to that string. The parser's
sequential pass placed every such target (cod4ff/fx.py is the reader of the stream), so a reference is
looked up: parser_hooks.asset_name / string_at (read_fx_def).

A Promod server's demos: Promod's fast file replaces 49 effects by definitions that draw nothing
(promod_empty_fx, from its .efx sources) -> _fx/common.json "promod".emptyFx.
"""

import re
import struct
from collections import Counter
from pathlib import Path

from cod4ff.assetnames import _placeholder
from cod4ff.zone import PTR_FOLLOWING, PTR_NULL

FX_DEF_SIZE, ELEM_DEF_SIZE, VEL_SAMPLE_SIZE, VIS_SAMPLE_SIZE = 32, 252, 96, 48
ELEM_SPRITE_BILLBOARD, ELEM_SPRITE_ORIENTED, ELEM_TAIL, ELEM_TRAIL, ELEM_CLOUD, ELEM_MODEL = 0, 1, 2, 3, 4, 5
ELEM_OMNI_LIGHT, ELEM_SPOT_LIGHT, ELEM_SOUND, ELEM_DECAL, ELEM_RUNNER = 6, 7, 8, 9, 10
ELEM_TYPE_NAMES = ["billboard", "oriented", "tail", "trail", "cloud", "model", "omniLight", "spotLight",
                   "sound", "decal", "runner"]


class FxParseError(Exception):
    pass


def _floats(b, off, n):
    return [round(v, 6) for v in struct.unpack_from("<%df" % n, b, off)]


def _range(b, off):
    base, amp = struct.unpack_from("<2f", b, off)
    return [round(base, 6), round(amp, 6)]


def _irange(b, off):
    return list(struct.unpack_from("<2i", b, off))


EFFECT_NAME_FIELDS = (("effectOnImpact", 216), ("effectOnDeath", 220), ("effectEmitted", 224))


def read_fx_def(res, s):
    """The FxEffectDef at zone offset s of an opened fast file -> the definition dict the viewer plays.

    The stream is read by the parser's one effect reader (cod4ff.fx.read_fx_record: the order and size of
    everything behind the definition, the inline materials and models, the references in stream order). A
    reference is answered by the parser's pass (parser_hooks): a name by the string it points to, a material or
    model handle by the asset loaded through the field, slot or asset list entry it points to. A ',name' is an
    asset of another zone (the comma stays, as in the stream). Visuals keep "_materials": the records of the
    materials stored with them (read_zone_fx collects and removes them)."""
    from cod4ff.fx import read_fx_record
    from cod4ff.xmodelstream import AssetWalk
    from cod4ff.zone import ZoneError
    from parser_hooks import asset_name, string_at
    zone = res["zone"]
    name_ptr, flags, total, looping_life, n_loop, n_one, n_emit, elems_ptr = struct.unpack_from("<IiiiiiiI", zone, s)
    d = {"flags": flags, "msecLoopingLife": looping_life, "counts": [n_loop, n_one, n_emit], "elems": []}
    n = n_loop + n_one + n_emit
    try:
        rec = read_fx_record(AssetWalk(zone, s))
    except (ZoneError, struct.error, IndexError) as err:
        raise FxParseError("effect at %x: %s" % (s, err))
    if n and elems_ptr != PTR_FOLLOWING:
        raise FxParseError("element array not inline")
    if name_ptr != PTR_NULL:
        d["name"] = rec["name"]             # (None: a reference, answered below)

    # the definition
    for i, el in enumerate(rec["elems"]):
        b = bytes(zone[el["offset"]:el["offset"] + ELEM_DEF_SIZE])
        e = _elem_fields(b)
        e["class"] = "looping" if i < n_loop else "oneShot" if i < n_loop + n_one else "emission"
        if el["velAt"] is not None:
            e["vel"] = [_floats(zone, el["velAt"] + k * VEL_SAMPLE_SIZE, 24) for k in range(e["velIntervalCount"] + 1)]
        if el["visAt"] is not None:
            e["vis"] = [_vis_sample(zone, el["visAt"] + k * VIS_SAMPLE_SIZE) for k in range(e["visStateIntervalCount"] + 1)]
        e["visuals"] = [{} for _ in range(e["visualCount"] * (2 if e["type"] == ELEM_DECAL else 1))]
        d["elems"].append(e)

    def holder_of(path):
        if path[0] == "name":
            return d, "name"
        if path[0] == "elem":
            return d["elems"][path[1]], path[2]
        return d["elems"][path[1]]["visuals"][path[2]], rec["elems"][path[1]]["visuals"][path[2]]["kind"]

    def close_elem(i):
        """what an element holds behind its visuals: the effect names stored with it, the trail"""
        el, e = rec["elems"][i], d["elems"][i]
        for key, off in EFFECT_NAME_FIELDS:
            if _u32(zone, el["offset"] + off):
                e[key] = el[key]            # (None: a reference)
        if el["trailAt"] is not None:
            # FxTrailDef {scrollTimeMsec, repeatDist, splitDist, vertCount, verts, indCount, inds}: the ribbon's
            # cross-section (FxTrailVertex {pos[2], normal[2], texCoord}) and the index pairs that join two
            # sections (fx_draw.cpp FX_DrawTrail)
            scroll, repeat, split, vcount, vptr, icount, iptr = struct.unpack_from("<4iIiI", zone, el["trailAt"])
            verts = [_floats(zone, el["trailVertsAt"] + 20 * k, 5) for k in range(vcount)] if vptr else []
            inds = list(struct.unpack_from("<%dH" % icount, zone, el["trailIndsAt"])) if iptr else []
            e["trail"] = {"scrollTimeMsec": scroll, "repeatDist": repeat, "splitDist": split, "verts": verts, "inds": inds}

    # the values, with the keys in the order the stream gives them
    for i, el in enumerate(rec["elems"]):
        for k, visual in enumerate(el["visuals"]):
            if k >= len(d["elems"][i]["visuals"]):
                raise FxParseError("effect at %x: element %d has a visual it does not count" % (s, i))
            holder, kind = d["elems"][i]["visuals"][k], visual["kind"]
            if kind == "material":
                holder["material"] = visual["name"]
                mat = visual["record"]
                if mat is not None and not mat.get("placeholder"):
                    holder.setdefault("_materials", {})[visual["name"]] = mat
            elif kind == "model":
                model = visual["record"]    # (a model stored with the effect: its record; else a reference)
                holder["model"] = (model["name"] or (string_at(res, model["nameRef"]) if model.get("nameRef") else None)) if model else None
            elif kind is not None and visual["ptr"] != PTR_NULL:
                holder[kind] = visual["name"]
        close_elem(i)

    for ev in rec["events"]:
        if ev[0] == "ref":                  # ("ref", pointer, "string" | "material" | "xmodel", where the value belongs)
            holder, key = holder_of(ev[3])
            holder[key] = string_at(res, ev[1]) if ev[2] == "string" else asset_name(res, ev[1])
    # (a material stored with the effect whose name is a reference: its record under the name it has now)
    for e in d["elems"]:
        for vis in e["visuals"]:
            if None in vis.get("_materials", {}):
                vis["_materials"][vis.get("material")] = vis["_materials"].pop(None)
    return d


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def _vis_sample(b, off):
    def state(o):
        c = list(b[o:o + 4])
        rd, rt, s0, s1, sc = struct.unpack_from("<5f", b, o + 4)
        return {"color": c, "rotationDelta": round(rd, 7), "rotationTotal": round(rt, 7),
                "size": [round(s0, 4), round(s1, 4)], "scale": round(sc, 5)}
    return {"base": state(off), "amplitude": state(off + 24)}


def _elem_fields(b):
    flags = struct.unpack_from("<i", b, 0)[0]
    atlas = struct.unpack_from("<6Bh", b, 168)
    t, vcount, vel_n, vis_n = b[176], b[177], b[178], b[179]
    return {
        "flags": flags & 0xFFFFFFFF, "type": t, "typeName": ELEM_TYPE_NAMES[t] if t < len(ELEM_TYPE_NAMES) else str(t),
        "spawn": _irange(b, 4), "spawnRange": _range(b, 12), "fadeInRange": _range(b, 20),
        "fadeOutRange": _range(b, 28), "spawnFrustumCullRadius": round(struct.unpack_from("<f", b, 36)[0], 3),
        "spawnDelayMsec": _irange(b, 40), "lifeSpanMsec": _irange(b, 48),
        "spawnOrigin": [_range(b, 56 + 8 * k) for k in range(3)], "spawnOffsetRadius": _range(b, 80),
        "spawnOffsetHeight": _range(b, 88), "spawnAngles": [_range(b, 96 + 8 * k) for k in range(3)],
        "angularVelocity": [_range(b, 120 + 8 * k) for k in range(3)], "initialRotation": _range(b, 144),
        "gravity": _range(b, 152), "reflectionFactor": _range(b, 160),
        "atlas": {"behavior": atlas[0], "index": atlas[1], "fps": atlas[2], "loopCount": atlas[3],
                  "colIndexBits": atlas[4], "rowIndexBits": atlas[5], "entryCount": atlas[6]},
        "visualCount": vcount, "velIntervalCount": vel_n, "visStateIntervalCount": vis_n,
        "collMins": _floats(b, 192, 3), "collMaxs": _floats(b, 204, 3),
        "emitDist": _range(b, 228), "emitDistVariance": _range(b, 236),
        "sortOrder": b[248], "lightingFrac": b[249], "useItemClip": b[250],
    }


# --------------------------------------------------------------------------
# All FX definitions of a zone
# --------------------------------------------------------------------------

def read_zone_fx(res):
    """-> ({name: definition}, {material name: material record}, stats) of an opened fast file: every FxEffectDef
    with data the parser's pass loaded (parser_hooks.fx_offsets: the entries of the asset list and the effects
    stored inside weapons and the map; a ',name' placeholder is an effect of another zone and has no data), in
    stream order - of two definitions of one name the later one stays"""
    from parser_hooks import fx_offsets
    zone = res["zone"]
    defs, materials, stats = {}, {}, Counter()
    for s in fx_offsets(res):
        if _placeholder(zone, s, FX_DEF_SIZE) is not None:
            continue
        try:
            d = read_fx_def(res, s)
        except FxParseError as err:
            stats["failed"] += 1
            stats["failed: " + str(err)[:60]] += 1
            continue
        for e in d["elems"]:
            for vis in e["visuals"]:
                materials.update(vis.pop("_materials", {}))
                stats["refsUnresolved"] += sum(1 for k in ("material", "model", "effect", "sound") if k in vis and vis[k] is None)
            stats["refsUnresolved"] += sum(1 for k, _off in EFFECT_NAME_FIELDS if k in e and e[k] is None)
        if d.get("name"):
            defs[d["name"]] = d
        else:
            stats["unnamed"] += 1
    stats["defs"] = len(defs)
    return defs, materials, dict(stats)


# --------------------------------------------------------------------------
# createfx placements
# --------------------------------------------------------------------------

_LOADFX_RE = re.compile(r'level\._effect\[\s*"([^"]+)"\s*\]\s*=\s*loadfx\s*\(\s*"([^"]+)"\s*\)')
_VEC_RE = r'\(\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*,\s*([-\d.e]+)\s*\)'


def parse_effect_mapping(text):
    """maps/mp/<map>_fx.gsc -> {fxid: effect file name} (CG_ParseClientEffectMapping)"""
    out = {}
    for line in text.splitlines():
        line = line.split("//", 1)[0]
        m = _LOADFX_RE.search(line)
        if m:
            out[m.group(1)] = m.group(2)
    return out


def parse_createfx(text):
    """maps/createfx/<map>_fx.gsc -> [{fxid, origin, angles, delay, soundalias?}] and the loop sounds
    (CG_ParseClientEffects: createOneshotEffect entries; createLoopSound entries are sounds only)"""
    effects, sounds = [], []
    for block in re.split(r'\n\s*ent\s*=\s*', text)[1:]:
        o = re.search(r'ent\.v\[\s*"origin"\s*\]\s*=\s*' + _VEC_RE, block)
        a = re.search(r'ent\.v\[\s*"angles"\s*\]\s*=\s*' + _VEC_RE, block)
        f = re.search(r'ent\.v\[\s*"fxid"\s*\]\s*=\s*"([^"]+)"', block)
        dl = re.search(r'ent\.v\[\s*"delay"\s*\]\s*=\s*([-\d.e]+)', block)
        snd = re.search(r'ent\.v\[\s*"soundalias"\s*\]\s*=\s*"([^"]+)"', block)
        if block.startswith("maps\\mp\\_utility::createOneshotEffect") and o and a and f and dl:
            e = {"fxid": f.group(1), "origin": [float(v) for v in o.groups()],
                 "angles": [float(v) for v in a.groups()], "delay": float(dl.group(1))}
            if snd:
                e["soundalias"] = snd.group(1)
            effects.append(e)
        elif block.startswith("maps\\mp\\_createfx::createLoopSound") and o and snd:
            sounds.append({"origin": [float(v) for v in o.groups()], "soundalias": snd.group(1)})
    return effects, sounds


# --------------------------------------------------------------------------
# Export
# --------------------------------------------------------------------------

FORMAT = 1
_SKIP_MATERIAL = re.compile(r"distort", re.I)       # heat distortion: a refraction pass, not drawn


def zone_fx(res):
    """FX definitions and materials of an opened fast file (cod4ff.loader.open_fastfile result)
    -> {"defs": {name: def}, "materials": {name: material record}, "stats": {...}}"""
    defs, inline_mats, stats = read_zone_fx(res)
    mats = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
            mats[m["name"]] = m
    for name, m in inline_mats.items():
        if name and name not in mats:
            mats[name] = m
    return {"defs": defs, "materials": mats, "stats": stats}


def _rawfile(res, path):
    for f in res["files"]:
        if f["path"] == "raw/" + path:
            return f["data"].decode("latin-1")
    return None


class _Library:
    """FX definitions and materials of several zones (the first one wins), by lower-case name"""

    def __init__(self, zones):
        self.zones = zones
        self.lowered = [{k.lower(): v for k, v in z["defs"].items()} for z in zones]

    def find(self, fname):
        for z in self.lowered:
            d = z.get(fname)
            if d is not None and d["elems"]:
                return d
        for z in self.lowered:
            if fname in z:
                return z[fname]
        return None

    def closure(self, names):
        """the definitions of names and of every effect they start (runners, impact / death /
        emitted effects) -> ({name: def}, missing names)"""
        defs, missing, todo = {}, set(), list(names)
        while todo:
            fname = todo.pop()
            fname = fname and fname.lower().lstrip(",")
            if not fname or fname in defs or fname in missing:
                continue
            d = self.find(fname)
            if d is None:
                missing.add(fname)
                continue
            defs[fname] = d
            for e in d["elems"]:
                for v in e["visuals"]:
                    if v.get("effect"):
                        v["effect"] = v["effect"].lower().lstrip(",")
                        todo.append(v["effect"])
                for k in ("effectOnImpact", "effectOnDeath", "effectEmitted"):
                    if e.get(k):
                        e[k] = e[k].lower().lstrip(",")
                        todo.append(e[k])
        return defs, missing

    def materials(self, defs, textures, iwd, helpers):
        """the materials of the definitions' sprites: colour map (TextureCache), blend, colorTint"""
        materials, mstats = {}, Counter()
        for d in defs.values():
            for e in d["elems"]:
                for v in e["visuals"]:
                    mname = v.get("material")
                    if "material" in v and mname is None:
                        mstats["unresolved"] += 1
                    if not mname:
                        continue
                    v["material"] = mname = mname.lstrip(",")
                    if mname in materials:
                        continue
                    info, mats = None, {}
                    for z in self.zones:
                        m = z["materials"].get(mname)
                        if m and (m.get("stateBits") or m.get("textures")):
                            info, mats = m, z["materials"]
                            break
                    entry = {"skip": True} if _SKIP_MATERIAL.search(mname) else {}
                    if info is None:
                        mstats["notFound"] += 1
                        materials[mname] = dict(entry, missing=True)
                        continue
                    image = helpers["color_map_name"](info)
                    # (an image named through a reference: image_refs.py "reference")
                    how = next((t.get("imageFrom") for t in info.get("textures") or []
                                if t.get("semantic") == "colorMap" and t.get("image") == image), None) if image else None
                    tex = textures.get(image, iwd) if image else None
                    style = helpers["material_style"](info)
                    entry.update({"texture": tex["file"] if tex else None, "image": image, "blend": style["blend"],
                                  "alphaTest": style["alphaTest"]})
                    if how:
                        entry["imageFrom"] = how
                    # a colour map that could not be named or read: the sprites of this material are not drawn
                    # (fx.js) - an absent sprite is closer to the game than one without its picture
                    if not tex and any(t.get("semantic") == "colorMap" for t in info.get("textures") or []):
                        entry["missing"] = True
                    for c in info.get("constants") or []:
                        if c["name"] == "colorTint":
                            entry["colorTint"] = [round(x, 4) for x in c["value"]]
                    materials[mname] = entry
                    mstats["textured" if tex else "untextured"] += 1
        return materials, dict(mstats)


SURFACE_TYPES = ["default", "bark", "brick", "carpet", "cloth", "concrete", "dirt", "flesh", "foliage", "glass",
                 "grass", "gravel", "ice", "metal", "mud", "paper", "plaster", "rock", "sand", "snow", "water", "wood",
                 "asphalt", "ceramic", "plastic", "rubber", "cushion", "fruit", "paintedmetal"]
# the rows of the impact table (CG_ImpactEffectForWeapon: impactType -> row, + 1 for an exit wound)
IMPACT_ROWS = ["bullet_small", "bullet_small_exit", "bullet_large", "bullet_large_exit", "shotgun", "shotgun_exit",
               "bullet_ap", "bullet_ap_exit", "grenade_bounce", "grenade_explode", "rocket_explode", "projectile_dud"]


def read_impact_table(res):
    """The zone's FxImpactTable (cgMedia.fx: 12 rows of FxImpactEntry {nonflesh[29], flesh[4]}), the record of the
    parser's pass (cod4ff.smallassets.read_impactfx_asset): a handle of it holds the effect itself or refers to an
    effect loaded before - in the map zones to the asset list's entries of the impact effects, placeholders of
    common_mp.ff (parser_hooks.asset_name) -> 12 x 33 effect names (None: no effect) or None without a table"""
    from parser_hooks import asset_name, record
    rec = record(res, "impactfx")
    size = len(IMPACT_ROWS) * 33 * 4
    table = next((a[2] for a in rec["allocs"] if len(a) == 4 and a[1] == size), None) if rec else None
    if table is None:
        return None
    names = []
    for i, inline in enumerate(rec["effects"]):
        name = inline if inline is not None else asset_name(res, _u32(res["zone"], table + 4 * i))
        names.append(name.lstrip(",").lower() if name else None)
    if not any(names):
        return None
    return [names[r * 33:(r + 1) * 33] for r in range(len(IMPACT_ROWS))]


def _write(path, obj):
    import json
    path.write_text(json.dumps(obj, separators=(",", ":")), encoding="utf-8", newline="\n")


# Promod's own effects (the fx folder of Promod's source, read only - viewmodels_export.promod_root): its
# fast file replaces effects of the game (mod.csv "fx,impacts/small_brick" ...) by definitions that draw nothing
_EFX_VISUALS = ("billboardSprite", "orientedSprite", "cloud", "tail", "trail", "decal", "model", "runner", "sound")


def efx_is_empty(text):
    """Does an effect source file (.efx, "iwfx 2": elements { name "..."; ...; <visual kind> { assets }; }) draw,
    play or start nothing? An element counts when it is not disabled (editorFlags) and names an asset in its
    visuals block (billboardSprite / orientedSprite / cloud / tail / trail / decal / model / runner / sound:
    fx_load_obj.cpp FX_ParseAssetArray), is a light (light; / spotLight;) or names an effect to start
    (fxOnImpact / fxOnDeath / emission)"""
    text = re.sub(r"//[^\n]*", "", text)
    depth, start, elems = 0, None, []
    for m in re.finditer(r"[{}]", text):                # the top-level blocks: one per element
        if m.group() == "{":
            if depth == 0:
                start = m.end()
            depth += 1
        else:
            depth -= 1
            if depth == 0 and start is not None:
                elems.append(text[start:m.start()])
    for body in elems:
        flags = re.search(r"\beditorFlags\b([^;]*);", body)
        if flags and "disabled" in flags.group(1).split():
            continue
        if re.search(r"\b(?:light|spotLight)\s*;", body):
            return False
        if any(v.strip() for v in re.findall(r'\b(?:fxOnImpact|fxOnDeath|emission)\s+"([^"]*)"', body)):
            return False
        for block in re.findall(r"\b(?:%s)\s*\{([^{}]*)\}" % "|".join(_EFX_VISUALS), body):
            if re.search(r'"[^"\s]+"|[^\s";]+', block):
                return False
    return True


def promod_empty_fx(fx_dir):
    """the effects Promod empties: the names (lower case, as the definitions') of its .efx files that draw
    nothing (efx_is_empty) -> sorted list; [] without the folder (None: no Promod)"""
    if fx_dir is None or not Path(fx_dir).is_dir():
        return []
    fx_dir = Path(fx_dir)
    return sorted(f.relative_to(fx_dir).with_suffix("").as_posix().lower() for f in fx_dir.rglob("*.efx")
                  if efx_is_empty(f.read_text(encoding="latin-1")))


def export_common_fx(res, common, textures, iwd, out_dir, helpers, promod=None):
    """maps3d/_fx/common.json: the effects of common_mp.ff the demos can play - the weapons' world muzzle
    flashes and projectile explosions (projExplosionEffect), the first-person ones (viewFlashEffect,
    viewShellEjectEffect), the impact effects, the effects the gametype scripts load (loadfx: the bomb's
    explosion ...) - with the materials, and per weapon {flash, viewFlash, explosion, impactType,
    explosionKind, shellEject, viewShellEject, lastShotEject, viewLastShotEject, boltAction} -> summary.
    promod: the folder of Promod's source (viewmodels_export.promod_root; None: none)"""
    weapons, names = {}, set()
    for f in res["files"]:
        path = f["path"]
        text = f["data"].decode("latin-1")
        if path.startswith("raw/weapons/mp/"):
            t = text.split("\\")
            kv = dict(zip(t[1::2], t[2::2]))
            w = {"flash": (kv.get("worldFlashEffect") or "").lower() or None,
                 "explosion": (kv.get("projExplosionEffect") or "").lower() or None,
                 "impactType": kv.get("impactType") or None, "explosionKind": kv.get("projExplosion") or None,
                 "type": kv.get("weaponType") or None, "class": kv.get("weaponClass") or None}
            # the spread the clients guess for other players' shots (CG_GuessSpreadForWeapon) and the
            # range / pellets of their traces (CG_DrawBulletImpacts)
            num = lambda k: float(kv[k]) if kv.get(k) not in (None, "") else None
            w["spread"] = [num(k) for k in ("hipSpreadStandMin", "hipSpreadMax", "hipSpreadDuckedMin", "hipSpreadDuckedMax",
                                            "hipSpreadProneMin", "hipSpreadProneMax", "adsSpread")]
            w["shotCount"] = int(num("shotCount") or 1)
            # bullets through walls (FireBulletPenetrate): the depth table's row
            w["penetrateType"] = kv.get("penetrateType") or None
            w["minDamageRange"] = num("minDamageRange")
            # the first-person effects (the view model's tag_flash / tag_brass) and the casings' rule
            # (CG_FireWeapon: a shot ejects one unless the weapon is a bolt action, whose EV_EJECT_BRASS does;
            # the last shot's own eject effect when the weapon has both)
            for key, field in (("viewFlash", "viewFlashEffect"), ("viewShellEject", "viewShellEjectEffect"),
                               ("lastShotEject", "worldLastShotEjectEffect"), ("viewLastShotEject", "viewLastShotEjectEffect")):
                w[key] = (kv.get(field) or "").lower() or None
            if (kv.get("worldShellEjectEffect") or "").strip():
                w["shellEject"] = kv["worldShellEjectEffect"].lower()
            w["boltAction"] = kv.get("boltAction") == "1"
            weapons[path[len("raw/weapons/mp/"):]] = w
            names.update(x for x in (w["flash"], w["explosion"], w["viewFlash"], w.get("shellEject"), w["viewShellEject"],
                                     w["lastShotEject"], w["viewLastShotEject"]) if x)
        elif path.endswith(".gsc"):
            names.update(m.group(1).lower() for m in re.finditer(r'loadfx\s*\(\s*"([^"]+)"', text, re.I))
    # the WeaponDefs' effect fields (the weapon files leave out what the zone stores as a reference to an
    # earlier asset: the projectiles' trails): what the reference points to (parser_hooks.asset_name)
    from cod4ff import weapons as cw
    from parser_hooks import asset_name, records
    fields = {"worldFlashEffect": "flash", "projExplosionEffect": "explosion", "projTrailEffect": "trail",
              "projIgnitionEffect": "ignition", "worldShellEjectEffect": "shellEject"}
    offsets = {n: off for n, off, cnt, kind in cw.POINTER_FIELDS if kind == "fx" and n in fields}
    for walk in records(res, "weapon"):             # (the WeaponDefs as the parser's pass read them)
        wname = cw.weapon_name(walk, res.get("strings"))
        if not wname or wname not in weapons:
            continue
        for field, off in offsets.items():
            v = walk["values"].get(off)
            if isinstance(v, dict) and weapons[wname].get(fields[field]) is None:
                name = (asset_name(res, v["ref"]) or "").lstrip(",")
                if name:
                    weapons[wname][fields[field]] = name.lower()
                    names.add(name.lower())
    impacts = read_impact_table(res)
    names.update(x for row in impacts or [] for x in row if x)
    names.update(k.lower() for k in common["defs"] if k.lower().startswith(("impacts/", "explosions/")))
    # BG_LoadPenetrationDepthTable: info/bullet_penetration_mp, <type>_<surface> -> the depth a bullet
    # passes (small / medium / large; surface 0 none)
    penetration = None
    text = _rawfile(res, "info/bullet_penetration_mp")
    if text:
        t = text.split("\\")
        kv = dict(zip(t[1::2], t[2::2]))
        penetration = {kind: [0.0] + [float(kv.get("%s_%s" % (kind, st), 0) or 0) for st in SURFACE_TYPES[1:]]
                       for kind in ("small", "medium", "large")}
    lib = _Library([common])
    defs, missing = lib.closure(sorted(names))
    materials, mstats = lib.materials(defs, textures, iwd, helpers)
    common["exported"] = set(defs)          # the maps' fx.json hold the other common effects they use
    # the bullet tracers' beam (CG_DrawTracer: material gfx_tracer - its image images/tracer#0, a soft glow
    # drawn additive along the tracer)
    tracer = textures.get("tracer#0", iwd)
    # a Promod server's demos: the effects its fast file empties (the small calibres' bullet impacts, the impacts
    # on wood / metal / cloth, the mud decals, the car glass) - fx.js draws nothing for them
    empty = promod_empty_fx(Path(promod) / "fx" if promod else None)
    fx_dir = out_dir / "_fx"
    fx_dir.mkdir(parents=True, exist_ok=True)
    _write(fx_dir / "common.json", {"format": FORMAT, "source": "common_mp.ff", "weapons": weapons,
                                    "surfaceTypes": SURFACE_TYPES, "impactRows": IMPACT_ROWS, "impacts": impacts,
                                    "penetration": penetration,
                                    "tracer": {"texture": tracer["file"]} if tracer else None,
                                    "promod": {"source": "promod_x-master fx", "emptyFx": empty},
                                    "defs": defs, "materials": materials,
                                    "note": "Activision's effect definitions, extracted from the game files; see maps3d/NOTICE.md."})
    return {"weapons": len(weapons), "defs": len(defs), "missing": sorted(missing), "materials": mstats,
            "promodEmpty": len(empty),
            "models": sorted(fx_model_names(defs)),
            "bytes": (fx_dir / "common.json").stat().st_size}


def fx_model_names(defs):
    """the XModels the model elements of defs draw (a ',name' placeholder: the model of another zone)"""
    return {v["model"].lstrip(",") for d in defs.values() for e in d["elems"] if e["type"] == ELEM_MODEL
            for v in e["visuals"] if v and v.get("model")}


def export_fx(name, res, common, textures, iwd, map_dir, helpers):
    """maps3d/<map>/fx.json: the createfx placements with the definitions they use (also the effects
    their runners spawn), the map's impact table, every effect definition the map zone holds itself
    (destructible cars, the effects of its scripts) and the materials of those; the effects of
    common_mp.ff are in _fx/common.json -> summary"""
    mapping = {k: v.lower() for k, v in parse_effect_mapping(_rawfile(res, "maps/mp/%s_fx.gsc" % name) or "").items()}
    createfx_text = _rawfile(res, "maps/createfx/%s_fx.gsc" % name)
    placements, sounds = parse_createfx(createfx_text) if createfx_text else ([], [])
    own = zone_fx(res)
    own_full = {k.lower() for k, d in own["defs"].items() if d["elems"]}
    # also what the map zone's scripts load (maps/mp/_explosive_barrels.gsc: props/barrelexp of common_mp.ff)
    loaded = sorted({m.group(1).lower() for f in res["files"] if f["path"].endswith(".gsc")
                     for m in re.finditer(r'loadfx\s*\(\s*"([^"]+)"', f["data"].decode("latin-1"), re.I)})
    lib = _Library([own] + ([common] if common else []))
    names = [mapping.get(p["fxid"]) for p in placements] + sorted(own_full) + list(mapping.values()) + loaded
    defs, missing = lib.closure(names)
    shared = (common.get("exported") or {k.lower() for k in common["defs"]}) if common else set()
    in_common = {k for k in defs if k in shared and k not in own_full}
    defs = {k: v for k, v in defs.items() if k not in in_common}
    materials, mstats = lib.materials(defs, textures, iwd, helpers)
    impacts = read_impact_table(res)
    placed = [p for p in placements if mapping.get(p["fxid"]) in defs or mapping.get(p["fxid"]) in in_common]
    out = {"format": FORMAT, "map": name,
           "effects": [{"fx": mapping.get(p["fxid"]), "id": p["fxid"], "origin": p["origin"], "angles": p["angles"],
                        "delay": p["delay"]} for p in placed],
           "impacts": impacts, "defs": defs, "commonDefs": sorted(in_common), "materials": materials,
           "note": "Activision's effect definitions, extracted from the game files; see maps3d/NOTICE.md."}
    _write(map_dir / "fx.json", out)
    wanted = {mapping.get(p["fxid"]) for p in placements}
    return {"placements": len(placements), "placed": len(placed), "defs": len(defs), "commonDefs": len(in_common),
            "missing": sorted(m for m in missing if m in wanted),
            "impactTable": sum(1 for r in impacts or [] for x in r if x), "materials": mstats,
            "sounds": len(sounds), "parse": own["stats"]}
