"""Player animation clips for the 3D view (cod4-demo) -> maps3d/_characters/anims.json + anims.bin
+ anims/<name>.bin.

The clips are the player animations (pb_*, pl_*, pt_*, mp_mantle_*) of common_mp.ff, read by
xanim.py. Each clip is a list of tracks per bone:
    rotation    frames u16[n], values int16[4n] (quaternion x y z w * 32767, local rotation)
    translation frames u16[n], values float32[3n] (offset added to the model's rest translation)
A track ([bone, "q" | "t", keys, frames offset, values offset]) with one key is static. Times are
frame / framerate. rootTrans / rootYaw: the root motion
(deltaPart), stride / speed: ground distance per cycle and per second (locomotion phase).

Clips are keyed by the game's name (lowercase). The core set (ALIASES: the clips the viewer picks
from the movement when a demo has no animation state) is in anims.bin and loaded at once; every
other animation of the game's player anim tree is in its own file anims/<name>.bin, loaded when a
player first plays it - a clip with the same data byte for byte as an earlier one of the tree (the
game has some animations under two names) names that one's file instead ("file" of the clip, which
is what the viewer loads). "tree" lists the anim tree: index (entity legsAnim / torsoAnim & 0x1ff)
-> name (animtree.py). "game" per clip: what the game derives from mp/playeranim.script (blend
time, move speed, movetypes, events, strafe; animtree.script_meta) - used for the game's blend
rules and leg yaw in the viewer.
"""

import array
import json
import math
from pathlib import Path

from animtree import anim_table, script_meta
from parser_hooks import rawfile
from xanim import find_xanims, read_xanim

# viewer name -> game animation (rifle set): the movement-based choice (animator.js, Phase 2)
ALIASES = {
    # idle / aim per stance
    "stand_idle": "pb_stand_alert", "crouch_idle": "pb_crouch_alert", "prone_idle": "pb_prone_aim",
    # walking (aiming), running, sprinting - forward / back / left / right
    "stand_walk_f": "pb_stand_shoot_walk_forward", "stand_walk_b": "pb_stand_shoot_walk_back",
    "stand_walk_l": "pb_stand_shoot_walk_left", "stand_walk_r": "pb_stand_shoot_walk_right",
    "stand_run_f": "pb_combatrun_forward_loop", "stand_run_b": "pb_combatrun_back_loop",
    "stand_run_l": "pb_combatrun_left_loop", "stand_run_r": "pb_combatrun_right_loop",
    "sprint": "pb_sprint",
    "crouch_run_f": "pb_crouch_run_forward", "crouch_run_b": "pb_crouch_run_back",
    "crouch_run_l": "pb_crouch_run_left", "crouch_run_r": "pb_crouch_run_right",
    "prone_crawl_f": "pb_prone_crawl", "prone_crawl_b": "pb_prone_crawl_back",
    "prone_crawl_l": "pb_prone_crawl_left", "prone_crawl_r": "pb_prone_crawl_right",
    # deaths (pb_crouch_death_falltohands is the same data as clutchchest)
    "death_stand_1": "pb_stand_death_frontspin", "death_stand_2": "pb_stand_death_head_collapse",
    "death_stand_3": "pb_stand_death_headchest_topple", "death_stand_4": "pb_stand_death_legs",
    "death_stand_5": "pb_stand_death_lowerback", "death_stand_6": "pb_stand_death_neckdeath",
    "death_stand_7": "pb_stand_death_nervedeath",
    "death_crouch_1": "pb_crouch_death_clutchchest", "death_crouch_2": "pb_crouch_death_fetal",
    "death_crouch_3": "pb_crouch_death_flip",
    "death_prone_1": "pb_prone_death_quickdeath",
    "death_run_1": "pb_death_run_forward_crumple", "death_run_2": "pb_death_run_onfront",
    "death_run_3": "pb_death_run_stumble",
    # bomb plant (S&D)
    "plant_stand": "pb_stand_bombplant", "plant_crouch": "pb_crouch_bombplant", "plant_prone": "pb_prone_bombplant",
}


def _clip(a, put):
    """track list + clip metadata of a decoded XAnimParts; put(array) -> offset in the clip's file"""
    tracks = []
    for bone, t in a["bones"].items():
        for kind, tr in (("q", t["rot"]), ("t", t["trans"])):
            if tr is None:
                continue
            if tr[0] == "static":
                frames, vals = [0], [tr[1]]
            else:
                frames, vals = tr[1], tr[2]
            f = put(array.array("H", frames))
            if kind == "q":
                v = put(array.array("h", [max(-32767, min(32767, int(round(c * 32767)))) for q in vals for c in q]))
            else:
                v = put(array.array("f", [c for p in vals for c in p]))
            tracks.append([bone, kind, len(frames), f, v])
    clip = {"numframes": a["numframes"], "framerate": a["framerate"],
            # (a single-frame pose - numframes 0, pt_crouch_pullout_pose: one frame long)
            "duration": round(max(1, a["numframes"]) / a["framerate"], 4), "loop": a["loop"], "tracks": tracks}
    root = a["root"]
    if root["trans"]:
        frames, vals = root["trans"]
        clip["rootTrans"] = {"frames": frames, "values": vals}
        clip["stride"] = round(math.hypot(vals[-1][0] - vals[0][0], vals[-1][1] - vals[0][1]), 3)
        clip["speed"] = round(clip["stride"] / clip["duration"], 2)
    if root["rot"]:
        clip["rootYaw"] = {"frames": root["rot"][0], "values": root["rot"][1]}
    return clip


class _Blob:
    def __init__(self):
        self.data = bytearray()

    def put(self, arr):
        off = len(self.data)
        self.data.extend(arr.tobytes())
        self.data.extend(b"\0" * (-len(self.data) % 4))
        return off


def export_anims(res, script_strings, out_dir, source="common_mp.ff"):
    """res: common_mp.ff opened (parser_hooks.open_file) -> stats {clips, core, tree, missing, bytes}"""
    zone = res["zone"]
    # (static: also the single-frame poses the tree names - the weapon switch poses pt_crouch / prone_pullout_pose)
    found = {k.lower(): v for k, v in find_xanims(res, static=True).items()}
    out = Path(out_dir) / "_characters"
    (out / "anims").mkdir(parents=True, exist_ok=True)
    # the game's player anim tree: index -> name
    atr, script = rawfile(res, "animtrees/multiplayer.atr"), rawfile(res, "mp/playeranim.script")
    tree = anim_table(atr, script)[0] if atr and script else []
    smeta = script_meta(script) if script else {}

    def game_meta(name, clip):
        """what the game derives per animation (BG_FinalizePlayerAnims / BG_ParseCommands): blend time
        (initialLerp, ms, None = by the movement rule), moveSpeed (root motion length / duration, 0 for
        death, reload and mantle animations), movetypes, events, strafe"""
        m = smeta.get(name, {"blend": None, "movetypes": [], "events": [], "strafe": None})
        speed = 0.0
        if "rootTrans" in clip:
            v = clip["rootTrans"]["values"]
            speed = math.sqrt(sum((v[-1][c] - v[0][c]) ** 2 for c in range(3))) / clip["duration"]
        if "death" in m["events"] or "reload" in m["events"] or any(t.startswith("mantle") for t in m["movetypes"]):
            speed = 0.0
        return {"blend": m["blend"], "moveSpeed": round(speed, 2), "movetypes": m["movetypes"],
                "events": m["events"], "strafe": m["strafe"]}
    clips, missing, total = {}, [], 0
    core = _Blob()

    def read(name):
        s = found.get(name)
        if s is None:
            missing.append(name)
            return None
        try:
            a = read_xanim(zone, s, script_strings)
        except Exception as err:
            missing.append("%s (%s)" % (name, err))
            return None
        if a["mismatch"]:
            missing.append("%s (layout)" % name)
            return None
        return a

    for name in dict.fromkeys(ALIASES.values()):
        a = read(name)
        if a:
            c = _clip(a, core.put)
            clips[name] = dict(c, file="anims.bin", game=game_meta(name, c))
    (out / "anims.bin").write_bytes(bytes(core.data))
    total += len(core.data)
    files = {}                                  # a clip's bytes -> the file that holds them (the tree's first such clip)
    for node in tree:
        name = node["name"]
        if node["block"] or name in clips or name in ("void", "void_loop"):
            continue
        a = read(name)
        if not a:
            continue
        blob = _Blob()
        c = _clip(a, blob.put)
        data, own = bytes(blob.data), "anims/%s.bin" % name
        file = files.setdefault(data, own)
        clips[name] = dict(c, file=file, game=game_meta(name, c))
        if file == own:
            (out / own).write_bytes(data)
            total += len(data)
        elif (out / own).exists():
            (out / own).unlink()                # (its own copy, of an export before the clips shared files)
    meta = {"format": "cod4-demo-anims/2", "source": source,
            "aliases": {k: v for k, v in ALIASES.items() if v in clips},
            "tree": [None if n["block"] else n["name"] for n in tree], "toggleBit": 0x200,
            "clips": clips, "missing": missing,
            "note": "Player animations (XAnimParts) of the game; see maps3d/NOTICE.md. "
                    "tree: entity legsAnim / torsoAnim & 0x1ff -> clip name."}
    (out / "anims.json").write_text(json.dumps(meta, separators=(",", ":")), encoding="utf-8", newline="\n")
    return {"clips": len(clips), "core": len(set(ALIASES.values()) & set(clips)), "tree": len(tree),
            "missing": missing, "bytes": total}
