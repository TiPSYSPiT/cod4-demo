#!/usr/bin/env python3
"""First-person view models for the 3D view (cod4-demo) -> maps3d/_characters/viewmodels.json,
the gun and hand models (kind "viewmodel", maps3d/_characters/<name>.json/.bin) and the view
animations (maps3d/_characters/vanims/<name>.bin).

What the game draws in first person is one DObj of two models: the hands (WeaponDef handModel,
replaced in multiplayer by the player's character script: setViewmodel("viewhands_...")) and the
gun (gunModel). They share their skeleton by bone name (tag_weapon ...), and the weapon's view
animations (idleAnim, fireAnim, ...) pose both. The weapon files are plain text in the .iwd
archives (weapons/mp/<weapon>: "WEAPONFILE\\key\\value..."), the character scripts are rawfiles
of common_mp.ff (character/character_mp_*.gsc: setModel(body) + setViewmodel(hands)), the gun
models, the base hands and the animations are in common_mp.ff, the other hands in map zones.

viewmodels.json:
    weapons   weapon name (as the demo names it: m4_mp, gl_m16_mp ...) -> {gun, hands (the weapon
              file's own), anims {idle, fire, ... -> clip name}, hide (hideTags: the gun's bones of
              attachments this weapon does not have), knife (knifeModel: on the hands' tag_knife_attach
              during a melee), params (the weapon file's ADS, kick, spread, sway, offset, reticle and
              melee numbers, its class and scope overlay)}
    overlays  scope overlay shader -> {texture, w, h} (the whole scope with its reticle, maps3d/_textures)
    promod    {source, weapons: name -> {params (the numbers that differ from the stock file; null = left
              out), fx (its effects: no muzzle flashes)}} - used for the demos of a Promod server
    hands     body model (body_mp_usmc_assault ...) -> the hands model its character script sets
    clips     clip name -> as anims.json clips (file vanims/<name>.bin)
    missing   what was named but not found

Usage:
    py tools/export/viewmodels_export.py --game "C:/Games/CoD4"   [--out maps3d] [--force]
    py tools/export/viewmodels_export.py --game "C:/Games/CoD4" --params-only      (only the weapon files' numbers again)
    --promod DIR: the source of Promod (default: the folder cod4-promod_x beside the project's; "none": without it)
"""

import argparse
import json
import re
import sys
import zipfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from anims_export import _Blob, _clip                                   # noqa: E402
from parser_hooks import rawfile                                         # noqa: E402
from characters_export import export_characters                         # noqa: E402
from game_iwd import GameIwd                                             # noqa: E402
from cod4ff.zone import parse_zone                                       # noqa: E402
from props_export import load_extra_zone, material_entry, set_engine_zones                # noqa: E402
from xanim import find_xanims, read_xanim                                # noqa: E402

# the view animations of a weapon file (WeaponDef szXAnims, bg_weapons_load_obj.cpp) -> short key
ANIM_KEYS = {
    "idleAnim": "idle", "emptyIdleAnim": "emptyIdle", "fireAnim": "fire", "holdFireAnim": "holdFire",
    "lastShotAnim": "lastShot", "rechamberAnim": "rechamber", "meleeAnim": "melee", "meleeChargeAnim": "meleeCharge",
    "reloadAnim": "reload", "reloadEmptyAnim": "reloadEmpty", "reloadStartAnim": "reloadStart", "reloadEndAnim": "reloadEnd",
    "raiseAnim": "raise", "firstRaiseAnim": "firstRaise", "dropAnim": "drop", "altRaiseAnim": "altRaise",
    "altDropAnim": "altDrop", "quickRaiseAnim": "quickRaise", "quickDropAnim": "quickDrop",
    "emptyRaiseAnim": "emptyRaise", "emptyDropAnim": "emptyDrop", "sprintInAnim": "sprintIn",
    "sprintLoopAnim": "sprintLoop", "sprintOutAnim": "sprintOut", "detonateAnim": "detonate",
    "adsFireAnim": "adsFire", "adsLastShotAnim": "adsLastShot", "adsRechamberAnim": "adsRechamber",
    "adsUpAnim": "adsUp", "adsDownAnim": "adsDown",
}
# the clips exported: every view animation a weapon names (the night vision ones are not used in MP)
EXPORT_ANIMS = tuple(k for k in ANIM_KEYS.values() if not k.startswith("nightVision"))
# the weapon file's numbers the 3D view's first-person weapon uses (viewmodel.js / viewanim.js): ADS
# (zoom, transition times, overlay size), the gun kick, the hip spread and its growth / decay, the idle
# sway, the turn sway, the position offsets per stance and movement, the reticle, melee and fire times
PARAMS = ("adsZoomFov", "adsZoomInFrac", "adsZoomOutFrac", "adsTransInTime", "adsTransOutTime", "adsBobFactor",
          "adsCrosshairInFrac", "adsCrosshairOutFrac", "adsOverlayWidth", "adsOverlayHeight", "adsSpread",
          "hipGunKickPitchMin", "hipGunKickPitchMax", "hipGunKickYawMin", "hipGunKickYawMax", "hipGunKickAccel",
          "hipGunKickSpeedMax", "hipGunKickSpeedDecay", "hipGunKickStaticDecay",
          # (BG_CalculateWeaponPosition_GunRecoil: the kick's caps; BG_WeaponFireRecoil: the reduced kick of a burst's first bullets)
          "gunMaxPitch", "gunMaxYaw", "hipGunKickReducedKickBullets", "hipGunKickReducedKickPercent",
          "adsGunKickReducedKickBullets", "adsGunKickReducedKickPercent",
          "adsGunKickPitchMin", "adsGunKickPitchMax", "adsGunKickYawMin", "adsGunKickYawMax", "adsGunKickAccel",
          "adsGunKickSpeedMax", "adsGunKickSpeedDecay", "adsGunKickStaticDecay",
          "hipSpreadStandMin", "hipSpreadDuckedMin", "hipSpreadProneMin", "hipSpreadMax", "hipSpreadDuckedMax",
          "hipSpreadProneMax", "hipSpreadFireAdd", "hipSpreadMoveAdd", "hipSpreadDecayRate", "hipSpreadDuckedDecay",
          "hipSpreadProneDecay",
          "hipIdleAmount", "hipIdleSpeed", "adsIdleAmount", "adsIdleSpeed", "idleCrouchFactor", "idleProneFactor",
          "swayMaxAngle", "swayLerpSpeed", "swayPitchScale", "swayYawScale", "swayHorizScale", "swayVertScale",
          "adsSwayMaxAngle", "adsSwayLerpSpeed", "adsSwayPitchScale", "adsSwayYawScale", "adsSwayHorizScale", "adsSwayVertScale",
          "standMoveF", "standMoveR", "standMoveU", "standRotP", "standRotY", "standRotR",
          "duckedOfsF", "duckedOfsR", "duckedOfsU", "duckedMoveF", "duckedMoveR", "duckedMoveU", "duckedRotP", "duckedRotY", "duckedRotR",
          "proneOfsF", "proneOfsR", "proneOfsU", "proneMoveF", "proneMoveR", "proneMoveU", "proneRotP", "proneRotY", "proneRotR",
          "posMoveRate", "posRotRate", "posProneMoveRate", "posProneRotRate",
          "reticleCenterSize", "reticleSideSize", "fireTime", "meleeTime", "meleeDelay", "meleeChargeTime", "meleeChargeDelay",
          "rechamberWhileAds", "moveSpeedScale", "adsAimPitch", "reloadTime",
          # aimDownSight: only such a weapon has the gun kick and the ADS sway (BG_IsAimDownSightWeapon); rechamberTime: the
          # bolt's weapon state time (viewanim.js TIMED: the start of the recorder's rechamber animation)
          "aimDownSight", "rechamberTime",
          # the view animations' times (GetWeaponAnimRate: viewanim.js STRETCH)
          "holdFireTime", "reloadStartTime", "reloadEndTime", "dropTime", "raiseTime", "altDropTime", "altRaiseTime", "quickDropTime",
          "quickRaiseTime", "firstRaiseTime", "emptyRaiseTime", "emptyDropTime", "sprintInTime", "sprintLoopTime", "sprintOutTime",
          "standMoveMinSpeed", "duckedMoveMinSpeed", "proneMoveMinSpeed", "standRotMinSpeed", "duckedRotMinSpeed", "proneRotMinSpeed",
          # the crosshair (CG_DrawReticleSides / Center, CG_CalcCrosshairColor)
          "reticleMinOfs", "hipReticleSidePos", "cookOffHold", "enemyCrosshairRange", "crosshairColorChange", "boltAction",
          # the Weapons tab: damage and its falloff, the hit locations' multipliers, magazine, reload, movement
          "damage", "minDamage", "playerDamage", "maxDamageRange", "minDamageRange", "meleeDamage", "clipSize", "maxAmmo",
          "reloadEmptyTime", "shotCount", "adsMoveSpeedScale", "explosionRadius", "explosionInnerDamage", "explosionOuterDamage",
          "fuseTime", "locHead", "locHelmet", "locNeck", "locTorsoUpper", "locTorsoLower", "locRightArmUpper", "locLeftArmUpper",
          "locRightArmLower", "locLeftArmLower", "locRightHand", "locLeftHand", "locRightLegUpper", "locLeftLegUpper",
          "locRightLegLower", "locLeftLegLower", "locRightFoot", "locLeftFoot", "locGun")
STRINGS = ("weaponClass", "weaponType", "playerAnimType", "fireType", "inventoryType", "adsOverlayShader", "adsOverlayReticle",
           "reticleSide", "reticleCenter", "displayName", "penetrateType", "projectileModel",
           # the HUD: the ammo / clip slot of the player state (BG_SetupAmmoIndexes / ClipIndexes: the n-th name
           # in the weapon list's order) and the weapon's HUD icon
           "ammoName", "clipName", "hudIcon")
# the effects of a weapon file (fx.js: the world / view muzzle flash and casings)
FX_FIELDS = (("flash", "worldFlashEffect"), ("viewFlash", "viewFlashEffect"), ("shellEject", "worldShellEjectEffect"),
             ("viewShellEject", "viewShellEjectEffect"), ("lastShotEject", "worldLastShotEjectEffect"),
             ("viewLastShotEject", "viewLastShotEjectEffect"))
EXACT = ("ammoName", "clipName")
# The source of Promod (read only), for the demos of Promod servers: its weapon files (weapons/mp: what such a server
# used - their numbers where they differ from the stock files, and their effects: Promod has no muzzle flashes), its
# effects (fx: fx_export.py) and its sounds (soundaliases, sound: sound_export.py). The exporters take the folder with
# --promod; without the option it is the folder cod4-promod_x beside the project's. (The exported data names the
# source by the package's own name, "promod_x-master ..." - a fixed label, not the folder's name.)
PROMOD_DEFAULT = Path(__file__).resolve().parents[3] / "cod4-promod_x"
PROMOD_HELP = ("the source of Promod (the folder with weapons/mp, fx and soundaliases; read only), for the demos of Promod "
               "servers. Default: cod4-promod_x beside the project folder; \"none\": export without Promod's files")


def promod_root(arg=None):
    """--promod -> the folder of Promod's source, or None for "none". A folder that is not there ends the export with
    a message - not with data that silently lacks Promod's numbers, effects and sounds"""
    if arg is not None and str(arg).lower() == "none":
        return None
    root = Path(arg) if arg else PROMOD_DEFAULT
    if not (root / "weapons" / "mp").is_dir():
        sys.exit("Promod's source is not in %s (no weapons/mp there): name its folder with --promod DIR, or give "
                 "--promod none to export without Promod's weapon files, effects and sounds" % root)
    return root


def promod_weapons(root):
    """the folder of Promod's weapon files (promod_root's folder -> weapons/mp), None without Promod"""
    return Path(root) / "weapons" / "mp" if root else None


def weapon_params(kv):
    """the weapon file's numbers and strings the viewer uses"""
    params = {}
    for k in PARAMS:
        try:
            params[k] = float(kv[k])
        except (KeyError, ValueError):
            pass
    params.update({k: kv[k].lower() for k in STRINGS if kv.get(k) and k not in EXACT})
    # (the ammo / clip names as the game compares them: strcmp after the loader's trim - case kept)
    params.update({k: kv[k].strip() for k in EXACT if kv.get(k) and kv[k].strip()})
    return params


def ammo_params(kv):
    """the HUD's ammo fields of a weapon file - every weapon, also those without a view model (the default weapon, the
    turrets, the killstreak items): they all take an ammo / clip slot of the player state. The ammo / clip names as the
    game compares them (BG_SetupAmmoIndexes / ClipIndexes: strcmp of the names the loader lowercased - I_strlwr,
    bg_weapons_load_obj.cpp; a missing name is "", which shares the slot of weapon 0); a missing number is the engine's 0"""
    num = lambda k: float(kv[k]) if (kv.get(k) or "").strip() not in ("", None) and _is_number(kv[k]) else None
    out = {"ammoName": (kv.get("ammoName") or "").strip().lower(), "clipName": (kv.get("clipName") or "").strip().lower()}
    for k in ("clipSize", "maxAmmo", "lowAmmoWarningThreshold", "sharedAmmoCap", "reloadAmmoAdd", "reloadStartAdd"):
        v = num(k)
        if v is not None:
            out[k] = v
    for k in ("clipOnly", "suppressAmmoReserveDisplay"):
        if (kv.get(k) or "").strip() == "1":
            out[k] = True
    for k in ("offhandClass", "ammoCounterClip", "inventoryType", "sharedAmmoCapName", "altWeapon", "weaponClass"):
        v = (kv.get(k) or "").strip()
        if v and v.lower() != "none":
            out[k] = v.lower() if k in ("altWeapon", "inventoryType", "weaponClass") else v
    return out


def _is_number(s):
    try:
        float(s)
        return True
    except ValueError:
        return False


def promod_ammo(files, promod):
    """Promod's weapon files (promod: their folder, promod_weapons; None: no Promod): per weapon the ammo fields that
    differ from the stock file (null: left out)"""
    out = {}
    if promod is None:
        return out
    for f in sorted(promod.iterdir()):
        if not f.is_file() or f.name.lower() not in files:
            continue
        parts = f.read_text(encoding="latin-1").split("\\")
        if not parts or parts[0].strip() != "WEAPONFILE":
            continue
        pm, stock = ammo_params(dict(zip(parts[1::2], parts[2::2]))), ammo_params(files[f.name.lower()])
        diff = {k: v for k, v in pm.items() if stock.get(k) != v}
        diff.update({k: None for k in stock if k not in pm})
        if diff:
            out[f.name.lower()] = diff
    return out


def promod_params(path, stock):
    """a Promod weapon file's numbers that differ from the stock ones (null: Promod leaves it out - the game's default)"""
    parts = Path(path).read_text(encoding="latin-1").split("\\")
    pm = weapon_params(dict(zip(parts[1::2], parts[2::2])))
    diff = {k: v for k, v in pm.items() if stock.get(k) != v}
    diff.update({k: None for k in stock if k not in pm})
    return diff


def weapon_files(game):
    """weapons/mp/<name> of the .iwd archives of <game>/main (a later archive wins, as in the game)
    -> name -> {key: value}"""
    out = {}
    for path in sorted((Path(game) / "main").glob("*.iwd"), key=lambda p: p.name.lower()):
        try:
            zf = zipfile.ZipFile(path)
        except (OSError, zipfile.BadZipFile):
            continue
        for member in zf.namelist():
            low = member.lower()
            if not low.startswith("weapons/mp/") or low.endswith("/"):
                continue
            text = zf.read(member).decode("latin-1")
            parts = text.split("\\")
            if not parts or parts[0].strip() != "WEAPONFILE":
                continue
            out[low.rsplit("/", 1)[1]] = dict(zip(parts[1::2], parts[2::2]))
    return out


def character_hands(res):
    """body model -> hands model, from the character scripts (the rawfiles character/character_mp_*.gsc) of an
    opened fast file"""
    out = {}
    names = set(f["path"][4:] for f in res["files"] if re.fullmatch(r"raw/character/character_mp_[a-z0-9_]+\.gsc", f["path"]))
    for name in sorted(names):
        text = rawfile(res, name)
        if not text:
            continue
        body = re.search(r'setModel\(\s*"([^"]+)"', text)
        hands = re.search(r'setViewmodel\(\s*"([^"]+)"', text, re.I)
        if body and hands:
            out.setdefault(body.group(1).lower(), hands.group(1).lower())
    return out


def zone_materials(ff_path):
    """name -> material record of a zone (the full parse the map export uses)"""
    from export_maps import zone_material_infos
    mats = {}
    for m in zone_material_infos(ff_path):
        if m.get("name") and (m["name"] not in mats or not mats[m["name"]].get("stateBits")):
            mats[m["name"]] = m
    return mats


def main(argv=None):
    ap = argparse.ArgumentParser(description="Export the first-person view models (guns, hands, view animations) for cod4-demo.")
    ap.add_argument("--game", required=True, help="CoD4 install folder (with zone/ and main/)")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "maps3d"), help="output folder (default: <project>/maps3d)")
    ap.add_argument("--tex-size", type=int, default=None, help="max edge in px of the first-person models' textures - colour, normal "
                    "and specular maps (default 2048: the game's own size, none of its images is larger)")
    ap.add_argument("--force", action="store_true", help="re-export models that are already exported")
    ap.add_argument("--ammo-only", action="store_true", help="only (re)write the ammo fields of every weapon file into the existing "
                    "viewmodels.json (\"ammo\", \"promod\".ammo) - no model, animation or texture is touched")
    ap.add_argument("--params-only", action="store_true", help="only (re)write the weapon files' numbers (\"params\" of the weapons "
                    "and of \"promod\".weapons) into the existing viewmodels.json - after a change of PARAMS / STRINGS; no model, "
                    "animation or texture is touched")
    ap.add_argument("--promod", help=PROMOD_HELP)
    args = ap.parse_args(argv)
    promod_dir = promod_weapons(promod_root(args.promod))
    if args.params_only:
        path = Path(args.out) / "_characters" / "viewmodels.json"
        files = weapon_files(args.game)
        meta = json.loads(path.read_text(encoding="utf-8"))
        for name, w in meta["weapons"].items():
            w["params"] = weapon_params(files[name])
        changed = 0
        # (--promod none: Promod's numbers stay as they are)
        for name, w in (meta.get("promod", {}).get("weapons", {}) if promod_dir else {}).items():
            before = w["params"]
            w["params"] = promod_params(promod_dir / name, meta["weapons"].get(name, {}).get("params", {}))
            changed += w["params"] != before
        path.write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8", newline="\n")
        print("params: %d weapons, %d Promod weapons (%d with other differences than before) -> %s" % (
            len(meta["weapons"]), len(meta.get("promod", {}).get("weapons", {})), changed, path))
        return
    if args.ammo_only:
        path = Path(args.out) / "_characters" / "viewmodels.json"
        files = weapon_files(args.game)
        meta = json.loads(path.read_text(encoding="utf-8"))
        meta["ammo"] = {n: ammo_params(kv) for n, kv in sorted(files.items())}
        meta.setdefault("promod", {})["ammo"] = promod_ammo(files, promod_dir)
        path.write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8", newline="\n")
        print("ammo fields: %d weapon files, %d Promod files with other ammo fields -> %s" % (len(meta["ammo"]), len(meta["promod"]["ammo"]), path))
        return
    set_engine_zones(args.game)                     # material references of the models (material_entry)
    from export_maps import (VIEW_SIZE, TextureCache, color_map_name, find_maps, material_shading,  # noqa: E402
                             material_style)
    helpers = {"color_map_name": color_map_name, "material_style": material_style,
               "material_shading": material_shading}
    out_dir = Path(args.out)
    chars = out_dir / "_characters"
    # the first-person models' textures at the game's size, all three kinds: the gun and the hands fill a large part of
    # the screen at arm's length (the world weapons' and the maps' copies of the same images are written again larger)
    view_size = args.tex_size or VIEW_SIZE
    textures = TextureCache(out_dir, view_size, False, view_size, view_size, first_person=True)
    iwd = GameIwd(args.game)
    missing = []

    # the weapon files: gun, hands and view animations per weapon
    files = weapon_files(args.game)
    weapons = {}
    for name, kv in sorted(files.items()):
        gun = (kv.get("gunModel") or "").lower()
        if not gun:
            continue
        anims = {ANIM_KEYS[k]: v.strip().lower() for k, v in kv.items() if k in ANIM_KEYS and v.strip()}
        # the gun's parts this weapon does not have (the attachments of the other variants): hidden bones
        hide = [t.strip().lower() for t in (kv.get("hideTags") or "").splitlines() if t.strip()]
        params = weapon_params(kv)
        # notetrackSoundMap: the animations' notes -> the aliases the first person hears (PlayNoteMappedSoundAliases)
        notes = dict(l.lower().split()[:2] for l in (kv.get("notetrackSoundMap") or "").splitlines() if len(l.split()) >= 2)
        weapons[name] = {"notes": notes, "gun": gun, "hands": (kv.get("handModel") or "").lower() or None, "anims": anims, "hide": hide,
                         "knife": (kv.get("knifeModel") or "").lower() or None, "params": params}
    print("weapon files: %d, %d with a view model" % (len(files), len(weapons)))

    # common_mp.ff: the gun models, the base hands, the character scripts and the animations
    common_ff = sorted(Path(args.game).glob("zone/*/common_mp.ff"))[0]
    common = load_extra_zone(common_ff)
    cstrings = parse_zone(common["zone"])["scriptStrings"]
    hands_of = character_hands(common["res"])
    print("character scripts: %d bodies -> %s" % (len(hands_of), ", ".join(sorted(set(hands_of.values())))))
    # (+ the thrown grenades' models, projectileModel: the 3D view draws them in flight)
    projectiles = {w["params"].get("projectileModel") for w in weapons.values()} - {None}
    wanted = ({w["gun"] for w in weapons.values()} | {w["hands"] for w in weapons.values() if w["hands"]} | set(hands_of.values())
              | {w["knife"] for w in weapons.values() if w["knife"]} | projectiles)
    cmats = zone_materials(common_ff)
    present = [m for n, m in common["byName"].items() if n in wanted]
    mref = lambda n, rec: material_entry(n, rec, cmats, textures, iwd, helpers)
    st = export_characters(common["zone"], cstrings, present, common["handleNames"], mref, out_dir, args.force,
                           select=lambda n: "viewmodel" if n in wanted else None)
    textures.save()
    print("common_mp.ff view models: %d exported, %d up to date%s" % (
        len(st["exported"]), st["skipped"], (", failed: " + ", ".join("%s (%s)" % kv for kv in st["failed"].items())) if st["failed"] else ""))
    failed = dict(st["failed"])
    done = set(json.loads((chars / "index.json").read_text(encoding="utf-8")))
    # the hands only map zones hold (viewhands_desert_opfor ...): the first zone that has them
    todo = {h for h in hands_of.values() if (args.force or h not in done) and h not in common["byName"]}
    if todo:
        for name, (ff, extra) in sorted(find_maps(args.game).items()):
            if not todo:
                break
            mz = load_extra_zone(ff)
            here = [mz["byName"][n] for n in sorted(todo) if n in mz["byName"]]
            if not here:
                continue
            zmats = zone_materials(ff)
            ziwd = GameIwd(args.game, extra=[extra] if extra else [])
            names = {m["name"] for m in here}
            # a ",name" placeholder: a material another zone holds (the woodland hands' gloves: common_mp.ff's)
            zref = lambda n, rec: (material_entry(n[1:], None, cmats, textures, iwd, helpers) if n.startswith(",") and n[1:] in cmats
                                   else material_entry(n, rec, zmats, textures, ziwd, helpers))
            st = export_characters(mz["zone"], parse_zone(mz["zone"])["scriptStrings"], here, mz["handleNames"],
                                   zref, out_dir, args.force,
                                   select=lambda n, w=names: "viewmodel" if n in w else None)
            textures.save()
            print("%s: hands %s exported%s" % (name, ", ".join(st["exported"]) or "-", (", failed: " + ", ".join(st["failed"])) if st["failed"] else ""))
            failed.update(st["failed"])
            todo -= names - set(st["failed"])
        missing += sorted("hands %s (no zone)" % h for h in todo)
    index = json.loads((chars / "index.json").read_text(encoding="utf-8"))

    # the view animations the viewer uses now (the idle pose), in their own files
    found = {k.lower(): v for k, v in find_xanims(common["res"], static=True).items()}
    (chars / "vanims").mkdir(parents=True, exist_ok=True)
    clips, clip_files = {}, {}                  # clip_files: a clip's bytes -> the file that holds them
    for w in weapons.values():
        for key in EXPORT_ANIMS:
            name = w["anims"].get(key)
            if not name or name in clips:
                continue
            s = found.get(name)
            if s is None:
                missing.append("anim %s" % name)
                continue
            try:
                a = read_xanim(common["zone"], s, cstrings)
            except Exception as err:                     # noqa: BLE001 - a layout the reader does not know
                missing.append("anim %s (%s)" % (name, err))
                continue
            if a["mismatch"]:
                missing.append("anim %s (layout)" % name)
                continue
            blob = _Blob()
            c = _clip(a, blob.put)
            # (a clip with the same data byte for byte as an earlier one - a pose two weapons have under two names -
            # names that one's file: the viewer loads the clip's "file")
            data, own = bytes(blob.data), "vanims/%s.bin" % name
            file = clip_files.setdefault(data, own)
            clips[name] = dict(c, file=file)
            if a.get("notes"):
                clips[name]["notes"] = a["notes"]
            if file == own:
                (chars / own).write_bytes(data)
            elif (chars / own).exists():
                (chars / own).unlink()          # (its own copy, of an export before the clips shared files)
    # the table: only weapons whose gun model is exported
    table = {}
    for name, w in weapons.items():
        if w["gun"] not in index:
            missing.append("gun %s (%s)" % (w["gun"], name))
            continue
        table[name] = {"gun": w["gun"], "hands": w["hands"] if w["hands"] in index else None, "anims": w["anims"], "hide": w["hide"],
                       "knife": w["knife"] if w["knife"] in index else None, "params": w["params"], "notes": w["notes"]}
        if w["knife"] and w["knife"] not in index:
            missing.append("knife %s (%s)" % (w["knife"], name))
    hands = {b: h for b, h in hands_of.items() if h in index}
    # the sniper scopes' overlay (adsOverlayShader -> the image of the same name in the .iwd archives,
    # the whole scope with its reticle, drawn in a square of the screen height), up to 1024 px
    overlays, big = {}, TextureCache(out_dir, 1024, False)
    images = [n for n in iwd._entries if n.startswith("images/")]
    for shader in sorted({w["params"].get("adsOverlayShader") for w in table.values()} - {None}):
        cands = sorted((n for n in images if n[7:].startswith(shader) and not n[7:].startswith(shader + "_low")), key=len)
        tex = big.get(cands[0][7:].rsplit(".", 1)[0], iwd) if cands else None
        if tex:
            overlays[shader] = {"texture": tex["file"], "w": tex["w"], "h": tex["h"]}
        else:
            missing.append("overlay %s" % shader)
    big.save()
    # Promod: per weapon the numbers that differ from the stock file and its effects
    promod = {}
    if promod_dir is not None:
        for f in sorted(promod_dir.iterdir()):
            if not f.is_file() or f.name.lower() not in files:
                continue
            parts = f.read_text(encoding="latin-1").split("\\")
            if not parts or parts[0].strip() != "WEAPONFILE":
                continue
            kv = dict(zip(parts[1::2], parts[2::2]))
            diff = promod_params(f, weapons.get(f.name.lower(), {}).get("params", {}))
            fx = {key: (kv.get(field) or "").strip().lower() or None for key, field in FX_FIELDS}
            promod[f.name.lower()] = {"params": diff, "fx": fx}
        print("Promod: %d weapon files, %d with other numbers" % (len(promod), sum(1 for w in promod.values() if w["params"])))
    meta = {"format": "cod4-demo-viewmodels/1", "source": [common_ff.name, "main/*.iwd weapons/mp"],
            "weapons": table, "hands": hands, "clips": clips, "overlays": overlays,
            "promod": {"source": "promod_x-master weapons/mp", "weapons": promod, "ammo": promod_ammo(files, promod_dir)},
            # the ammo fields of every weapon file (ammo_params): the player state's ammo / clip slots, the HUD
            "ammo": {n: ammo_params(kv) for n, kv in sorted(files.items())},
            "missing": sorted(set(missing)) + sorted("%s (%s)" % kv for kv in failed.items()),
            "note": "First-person gun + hands per weapon (the weapon files), hands per body model (the character "
                    "scripts), view animations (XAnimParts) - Activision's assets, see maps3d/NOTICE.md."}
    (chars / "viewmodels.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8", newline="\n")
    # (the view models' geometry files: the ones their JSON files name - models with the same geometry share one,
    # characters_export.share_geometry)
    bins = {json.loads((chars / e["file"]).read_text(encoding="utf-8"))["file"] for e in index.values() if e["kind"] == "viewmodel"}
    size = sum((chars / f).stat().st_size for f in bins if (chars / f).exists())
    size += sum(f.stat().st_size for f in (chars / "vanims").glob("*.bin"))
    print("view models: %d weapons, %d bodies with hands, %d clips, %.1f MB; missing: %s" % (
        len(table), len(hands), len(clips), size / 1e6, ", ".join(meta["missing"]) or "none"))
    if textures.resized:
        print("textures written again at the first-person size (%d px): %d" % (view_size, len(textures.resized)))


if __name__ == "__main__":
    main()
