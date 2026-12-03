"""The game's sounds for the replay: the sound alias lists (snd_alias_list_t) of localized_common_mp.ff
and of each map zone, with their audio (maps3d/_sound).

Where the data is: the MP aliases are in localized_common_mp.ff (2769 lists: weapons, footsteps,
impacts, explosions, the announcer), each map zone adds its own (ambient sounds, its effects' and
destructibles' sounds). An alias plays either a loaded sound - 16-bit PCM inline in the fast file
(LoadedSound: AILSOUNDINFO, then the data) - or a streamed file sound/<dir>/<name> of the .iwd archives.

How they are read: the sound assets are the records of the parser's pass (parser_hooks.records: every
entry of the asset list with its place), each read here with cod4ff.sounds.read_alias_list. An alias whose SoundFile (or string) the
linker stored once before refers to it with a virtual-block reference; the pass placed every piece of
the virtual block, so the reference's target is looked up at its place (resolve_run). A loaded sound
the zone holds already is referred to through the pointer field of the SoundFile that loaded it.

Promod's own sounds (its soundaliases/promod.csv and sound/promod) are a set of their own in
aliases.json ("promod"): the viewer puts them over the stock aliases for a Promod server's demo.
"""

import json
import re
import struct
from collections import Counter
from pathlib import Path

from cod4ff.sounds import ALIAS_SIZE, LOADED_SOUND_SIZE, SOUND_FILE_SIZE, read_alias_list
from cod4ff.zone import ZoneReader


def read_sound_run(res):
    """The sound assets of an opened fast file -> [alias list records]: every sound entry of the asset list, read at
    the place the parser's pass found it (records of their own: resolve_run fills them in, the pass's stay as they are).
    """
    from parser_hooks import records
    return [read_alias_list(ZoneReader(res["zone"], src["offset"])) for src in records(res, "sound")]


def resolve_run(res, recs):
    """Resolve the string, SoundFile, LoadedSound and curve references of a zone's alias lists in place (recs:
    read_sound_run). A reference points at data the zone loaded before (database/db_load.cpp Load_snd_alias_t:
    DB_ConvertOffsetToPointer / ...ToAlias); the parser's pass knows where every piece of the virtual block came
    from in the stream (parser_hooks.zone_offset), so the target is the alias that holds that very field:
      a string                      the text at that place (parser_hooks.string_at)
      a SoundFile                   the alias whose SoundFile struct lies there
      a LoadedSound                 the alias whose SoundFile loaded it: its pointer field (SoundFile + 4), or the
                                    slot of its insert pointer (right behind the 44-byte LoadedSound struct)
      a falloff curve               the alias that loaded the curve through its pointer field (alias + 0x48), or the
                                    SndCurve entry of the asset list; the curve's name, where it is itself a
                                    reference to a string stored before, is that string
    Returns (resolved, unresolved) counts."""
    from parser_hooks import asset_name, records, string_at, zone_offset
    zb = res["zone"]
    file_at = {al["filePos"]: al for rec in recs for al in rec["aliases"] if "filePos" in al}
    curve_at = {}                                   # zone offset of an alias's curve pointer field -> that alias
    for rec in recs:
        array = next((a[2] for a in rec["allocs"] if len(a) > 4 and a[4] == "aliasArray"), None)
        for i, al in enumerate(rec["aliases"]):
            if array is not None and "curveKnots" in al:
                curve_at[array + ALIAS_SIZE * i + 0x48] = al
    curve_assets = {r["name"]: r for r in records(res, "sndcurve")}
    ok = bad = 0

    def res_string(ref):
        nonlocal ok, bad
        text = string_at(res, ref["ref"])
        if text is None:
            bad += 1
            return ref
        ok += 1
        return text

    def loaded_owner(ptr):
        """the alias whose SoundFile loaded the LoadedSound a pointer refers to"""
        at = zone_offset(res, ptr)
        if at is None:
            return None
        return file_at.get(at[0] - SOUND_FILE_SIZE - LOADED_SOUND_SIZE) if at[1] else file_at.get(at[0] - 4)

    # a SoundFile stored inline whose loaded sound the zone holds already (exp_suitcase_bomb_secondary: the
    # grenades' explosions; the helicopters' secondary explosion): cod4ff.sounds leaves such an alias without a
    # file. Before the SoundFile references: they may point to one of these
    todo = [al for al in file_at.values() if al.get("loaded") and al.get("file") is None]
    while todo:
        left = []
        for al in todo:
            src = loaded_owner(struct.unpack_from("<I", zb, al["filePos"] + 4)[0])
            if src is not None and src is not al and src.get("loaded") and isinstance(src.get("file"), dict):
                al["file"] = src["file"]
                if "info" in src:
                    al["info"] = src["info"]
                ok += 1
            else:
                left.append(al)
        if len(left) == len(todo):
            bad += len(left)
            break
        todo = left

    # the name of a curve stored with an alias, where the zone stored that string before (before the references to
    # the curve: they take its name)
    for al in curve_at.values():
        if isinstance(al.get("volumeFalloffCurve"), dict):
            al["volumeFalloffCurve"] = res_string(al["volumeFalloffCurve"])

    for rec in recs:
        if isinstance(rec.get("name"), dict):
            rec["name"] = res_string(rec["name"])
        for al in rec["aliases"]:
            for key in ("name", "subtitle", "secondaryAliasName", "chainAliasName"):
                if isinstance(al.get(key), dict):
                    al[key] = res_string(al[key])
            f = al.get("file")
            if isinstance(f, dict) and "ref" in f:
                at = zone_offset(res, f["ref"])
                src = file_at.get(at[0]) if at and not at[1] else None
                if src is None or src.get("file") is None or "ref" in src["file"]:
                    bad += 1
                else:
                    ok += 1
                    al["file"], al["loaded"] = src["file"], src["loaded"]
                    if "info" in src:
                        al["info"] = src["info"]
            elif isinstance(f, dict):
                # (the file's name too: artillery_impact's mortar_dirt01.wav ... are stored once before)
                for key in ("dir", "name"):
                    if isinstance(f.get(key), dict):
                        f[key] = res_string(f[key])
            c = al.get("volumeFalloffCurve")
            if isinstance(c, dict):
                at = zone_offset(res, c["ref"])
                src = curve_at.get(at[0]) if at and not at[1] else None
                if src is None:                     # (a curve that is an asset of its own: its entry of the list)
                    asset = curve_assets.get(asset_name(res, c["ref"]))
                    src = {"volumeFalloffCurve": asset["name"], "curveKnots": asset["knots"]} if asset else None
                if src is None:
                    bad += 1
                else:
                    ok += 1
                    al["volumeFalloffCurve"], al["curveKnots"] = src["volumeFalloffCurve"], src["curveKnots"]
    return ok, bad


# --- what the replay plays ---------------------------------------------------------------------------

SURFACE_TYPES = ["default", "bark", "brick", "carpet", "cloth", "concrete", "dirt", "flesh", "foliage", "glass",
                 "grass", "gravel", "ice", "metal", "mud", "paper", "plaster", "rock", "sand", "snow", "water", "wood",
                 "asphalt", "ceramic", "plastic", "rubber", "cushion", "fruit", "paintedmetal"]
# CG_RegisterSounds: the per-surface tables (CG_RegisterSurfaceTypeSounds: <prefix>_<surface>, else
# <prefix>_default) - impacts, explosions, footsteps, landings
SURFACE_PREFIXES = ["grenade_explode", "rocket_explode", "bullet_small", "bullet_large", "bullet_ap",
                    "bulletspray_small", "bullet_small_exit", "bullet_large_exit", "bullet_ap_exit",
                    "bulletspray_small_exit", "step_sprint", "step_sprint_plr", "step_run", "step_run_plr",
                    "step_walk", "step_walk_plr", "step_prone", "step_prone_plr", "land", "land_plr",
                    "qstep_sprint", "qstep_sprint_plr", "qstep_run", "qstep_run_plr", "qstep_walk",
                    "qstep_walk_plr", "qstep_prone", "qstep_prone_plr", "qland", "qland_plr"]
# ... and the single ones (gear rattle while moving, landing damage, melee hits, bullets passing by)
CODE_ALIASES = ["land_damage", "gear_rattle_sprint", "gear_rattle_plr_sprint", "gear_rattle_run",
                "gear_rattle_plr_run", "gear_rattle_walk", "gear_rattle_plr_walk", "qgear_rattle_sprint",
                "qgear_rattle_plr_sprint", "qgear_rattle_run", "qgear_rattle_plr_run", "qgear_rattle_walk",
                "qgear_rattle_plr_walk", "movement_foliage", "whizby", "melee_hit", "melee_hit_other",
                "melee_knife_hit_body", "melee_knife_hit_other",
                # HoldBreathUpdate: the sniper's breath (cgMedia playerBreathIn / Out / Gasp, the heart beat)
                "weap_sniper_breathin", "weap_sniper_breathout", "weap_sniper_breathgasp", "weap_sniper_heartbeat"]
# the WeaponDef sound fields the client plays for the events a demo holds (CG_EntityEvent, CG_FireWeapon)
WEAPON_FIELDS = ["fireSound", "fireSoundPlayer", "fireLastSound", "fireLastSoundPlayer", "reloadSound",
                 "reloadSoundPlayer", "reloadEmptySound", "reloadEmptySoundPlayer", "reloadStartSound",
                 "reloadEndSound", "rechamberSound", "raiseSound", "firstRaiseSound", "putawaySound",
                 "pullbackSound", "meleeSwipeSound", "meleeHitSound", "meleeMissSound", "projExplosionSound",
                 "projDudSound", "detonateSound", "altSwitchSound",
                 # EV_ITEM_PICKUP / EV_AMMO_PICKUP (the picked up weapon's), EV_NOAMMO (the dry fire)
                 "pickupSound", "pickupSoundPlayer", "ammoPickupSound", "ammoPickupSoundPlayer",
                 "emptyFireSound", "emptyFireSoundPlayer"]

_LITERAL = re.compile(r'"([A-Za-z0-9_\-]{2,64})"')
# _battlechatter_mp.gsc: level.teamPrefix["allies"] = "US_1"; ... level.teamPrefix[team] + "_" + level.bcSounds[type]
_TEAM_PREFIX = re.compile(r'level\.teamPrefix\s*\[[^\]]*\]\s*=\s*"([A-Za-z0-9_\-]{2,64})"')
_JOINED = re.compile(r'level\.teamPrefix\s*\[[^+\n]*\]\s*\+\s*"_"\s*\+')
_FLAG_LOOP = 1


def channels_table(res):
    """soundaliases/channels.def (a rawfile of code_post_gfx_mp.ff, opened: parser_hooks.open_file) -> [{name, is3d}]
    in channel order"""
    from parser_hooks import rawfile
    text = rawfile(res, "soundaliases/channels.def")
    if text is None:
        return None
    text = text.split("\0", 1)[0]
    out = []
    for line in text.splitlines():
        cells = [c.strip() for c in line.split(",")]
        if cells[0] and not cells[0].startswith("#"):
            # 3d / 2d; restricted (the default): a new sound on the channel stops the entity's previous one
            out.append({"name": cells[0], "is3d": len(cells) > 2 and cells[2] == "3d",
                        "restricted": not (len(cells) > 3 and cells[3] == "unrestricted")})
    return out


def read_zone_aliases(res):
    """{lower-case name: alias list record} of the sound assets of an opened fast file, references resolved"""
    zb = res["zone"]
    recs = read_sound_run(res)
    resolve_run(res, recs)
    out = {}
    for rec in recs:
        name = rec["name"] if isinstance(rec["name"], str) else next(
            (a["name"] for a in rec["aliases"] if isinstance(a["name"], str)), None)
        if name:
            rec["zone"] = zb
            out[name.lower()] = rec
    return out


def script_aliases(texts, known):
    """the alias names the scripts use: string literals that are alias names, or a literal prefix + a
    literal (game["voice"][team] + "mp_cmd_followme", the announcer's "US_1mc_" + "lastalive"); and the ones
    a script joins with "_" where it keeps its prefixes in level.teamPrefix (_battlechatter_mp.gsc: the
    team's "US_1" + "_" + "inform_reloading_generic" - a player's shout to his team, playSoundToTeam)"""
    lits = {m.group(1).lower() for t in texts for m in _LITERAL.finditer(t)}
    out = {n for n in lits if n in known}
    prefixes = {n for n in lits if n.endswith("_")}
    for name in known:
        for k in range(2, len(name) - 1):
            if name[:k] in prefixes and name[k:] in lits:
                out.add(name)
                break
    for t in texts:
        if not _JOINED.search(t):
            continue
        heads = {m.group(1).lower() for m in _TEAM_PREFIX.finditer(t)}
        tails = {m.group(1).lower() for m in _LITERAL.finditer(t)}
        out.update(n for n in (h + "_" + s for h in heads for s in tails) if n in known)
    return out


def weapon_sounds(res):
    """{weapon: {field: alias name, "bounceSound": prefix}} of common_mp.ff's WeaponDefs: the fields
    stored inline or as a resolvable reference; an attachment variant (m4_acog_mp) refers to its base
    weapon's struct, which the zone's lookup does not hold - then the base weapon's value"""
    from cod4ff import weapons as cw
    from parser_hooks import records
    lookup = res.get("strings")
    fields = {n: off for n, off, cnt, kind in cw.POINTER_FIELDS if n in WEAPON_FIELDS or n == "bounceSound"}
    out = {}
    for walk in records(res, "weapon"):             # (the WeaponDefs as the parser's pass read them)
        wname = cw.weapon_name(walk, lookup)
        if not wname:
            continue
        w = {}
        for field, off in fields.items():
            v = walk["values"].get(off)
            if isinstance(v, dict) and "ref" in v:
                b = lookup.get(v["ref"], "struct") if lookup else None
                v = b.decode("latin-1") if isinstance(b, (bytes, bytearray)) else {"unresolved": True}
            if isinstance(v, (bytes, bytearray)):
                v = v.decode("latin-1")
            if isinstance(v, str) and v:
                w[field] = v.lower()
            elif isinstance(v, dict):
                w.setdefault("_unresolved", []).append(field)
        out[wname] = w
    for wname, w in out.items():
        base = re.sub(r"_(acog|reflex|grip|gl|silencer)_mp$", "_mp", wname)
        for field in w.pop("_unresolved", []):
            if base != wname and field in out.get(base, {}):
                w[field] = out[base][field]
    # a field the struct leaves unresolved or empty: the weapon file's text (raw/weapons/mp/<name>) - the
    # grenades' pin pull / throw, the dry fire of the player
    for f in res.get("files", []):
        if not f["path"].startswith("raw/weapons/mp/"):
            continue
        t = f["data"].decode("latin-1").split("\\")
        kv = dict(zip(t[1::2], t[2::2]))
        w = out.get(f["path"].rsplit("/", 1)[-1].lower())
        if w is None:
            continue
        for field in WEAPON_FIELDS:
            if field not in w and (kv.get(field) or "").strip():
                w[field] = kv[field].strip().lower()
    # the grenades' bounce prefix is a reference to a struct the lookup does not hold: the table they
    # all use (grenade_bounce_<surface>)
    for wname, w in out.items():
        if "bounceSound" not in w and re.match(r"(frag|flash|smoke|concussion)_grenade", wname):
            w["bounceSound"] = "grenade_bounce"
    return out


def wanted_names(aliases, weapons, scripts, extra=()):
    """the alias names to export, closed over the aliases' secondary and chain aliases"""
    want = set(CODE_ALIASES) | set(extra) | set(scripts)
    prefixes = set(SURFACE_PREFIXES)
    for w in weapons.values():
        for field, v in w.items():
            if field == "bounceSound":
                prefixes.add(v)
            else:
                want.add(v)
    for p in prefixes:
        want.update("%s_%s" % (p, s) for s in SURFACE_TYPES)
    want = {n for n in want if n in aliases}
    todo = list(want)
    while todo:
        rec = aliases[todo.pop()]
        for al in rec["aliases"]:
            for key in ("secondaryAliasName", "chainAliasName"):
                n = al.get(key)
                if isinstance(n, str) and n.lower() in aliases and n.lower() not in want:
                    want.add(n.lower())
                    todo.append(n.lower())
    return want


# IMA ADPCM (4 bits per sample, WAVE_FORMAT_IMA_ADPCM): a quarter of the 16-bit PCM; the 3D view decodes
# it itself (js/view3d/sound.js) - the browsers' decodeAudioData does not take it everywhere
_IMA_STEP = [7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80,
             88, 97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544,
             598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749,
             3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442, 11487,
             12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767]
_IMA_INDEX = [-1, -1, -1, -1, 2, 4, 6, 8]
_IMA_BLOCK = 1024                          # bytes per channel and block -> 2041 samples
_IMA_SPB = (_IMA_BLOCK - 4) * 2 + 1        # samples per block and channel
_IMA_PART = 16                             # blocks an encoding process takes at a time (a long sound is shared out)
_IMA_BEST = 8                              # the encoder's search keeps this many paths whatever their step index
_IMA_PER_STEP = 2                          # ... and this many of every step index
_IMA_AHEAD = 16                            # ... while their error is within a quarter of the range of this many samples ahead


def _ima_tables():
    """per step index and per level of the difference (-8 .. 7, list position level + 8; the level whose step holds
    the difference): what the decoder adds to its sample with that level's code, and the codes the search tries - that
    level's and its two neighbours', and the four large codes of the difference's sign, which raise the step index by
    2, 4, 6 and 8 - as (what the decoder adds, the next step index, the code)"""
    adds, tries = [], []
    for i, step in enumerate(_IMA_STEP):
        row = []
        for level in range(-8, 8):
            code = level if level >= 0 else 7 - level
            vd = (step >> 3) + (step if code & 4 else 0) + (step >> 1 if code & 2 else 0) + (step >> 2 if code & 1 else 0)
            row.append((-vd if code & 8 else vd, min(88, max(0, i + _IMA_INDEX[code & 7])), code))
        adds.append([r[0] for r in row])
        tries.append([tuple(r for j, r in enumerate(row) if k - 1 <= j <= k + 1 or (j >= 12 if k >= 8 else j < 4)) for k in range(16)])
    return adds, tries


_IMA_ADD, _IMA_TRY = _ima_tables()


def _ima_block(samples, first):
    """The IMA ADPCM codes of one channel of one block: samples after the block's first, which the block's header
    stores as it is -> (step index for the header, codes, squared error of the decoded samples).

    A block is decoded on its own from its header (first sample, step index), so both are free per block, and the
    codes are searched instead of taking the nearest code sample by sample. A path is (decoded sample, step index)
    with its squared error so far against the source - against what js/view3d/sound.js decodeWav returns. Every
    sample each path goes on with the codes around the difference and with the large codes, which overshoot now and
    leave a larger step for what comes; paths that meet in the same state keep the better one. Kept are the best
    paths and the best of every step index: the decoder's step follows the signal late (down by one index per
    sample, up by eight at most), so a path that is worse now but holds another step is the better one when the
    signal changes - a shot's onset, the edges of a clipped wave. (The encoder before took the nearest code and
    started every file at step index 0: the first samples of a shot were smeared, and so was every edge after a
    stretch at the 16-bit limit, where the step had run down.) A path whose squared error is further behind the best
    one's than the square of a quarter of the next samples' range is dropped - it would not catch up: quiet stretches
    cost little time (on the sounds tried the limit costs 0.02 dB on average, under 0.1 dB for any of them).
    The search starts from every step index at once. Whole numbers only: the same bytes on every run."""
    steps, adds, tries = _IMA_STEP, _IMA_ADD, _IMA_TRY
    nodes = [(0, (first << 7) | i, None, i) for i in range(89)]      # (error, state, the path before, its code)
    for t, x in enumerate(samples):
        ahead = samples[t:t + _IMA_AHEAD]
        margin = ((max(ahead) - min(ahead)) >> 2) + 8
        margin *= margin
        # the best path with its nearest code: no path that is further behind than the margin is worth a look
        cost, key = nodes[0][0], nodes[0][1]
        pred, idx = key >> 7, key & 127
        level = ((x - pred) << 2) // steps[idx]
        p = pred + adds[idx][15 if level > 7 else 0 if level < -8 else level + 8]
        e = x - (32767 if p > 32767 else -32768 if p < -32768 else p)
        limit = cost + e * e + margin
        new = {}
        get = new.get
        for node in nodes:
            cost = node[0]
            if cost > limit:
                continue
            key = node[1]
            pred, idx = key >> 7, key & 127
            level = ((x - pred) << 2) // steps[idx]
            for add, nxt, code in tries[idx][15 if level > 7 else 0 if level < -8 else level + 8]:
                p = pred + add
                if p > 32767:
                    p = 32767
                elif p < -32768:
                    p = -32768
                e = x - p
                c = cost + e * e
                if c > limit:
                    continue
                k = (p << 7) | nxt
                old = get(k)
                if old is None or c < old[0]:
                    new[k] = (c, k, node, code)
        # (error, state) orders them: a state is there once, so the paths behind are never compared
        nodes = sorted(new.values())
        if len(nodes) > _IMA_BEST:
            rest, nodes = nodes[_IMA_BEST:], nodes[:_IMA_BEST]
            limit = nodes[0][0] + margin
            count = {}
            for v in nodes:
                count[v[1] & 127] = count.get(v[1] & 127, 0) + 1
            for v in rest:
                if v[0] > limit:
                    break
                i = v[1] & 127
                c = count.get(i, 0)
                if c < _IMA_PER_STEP:
                    count[i] = c + 1
                    nodes.append(v)
    node = min(nodes)
    err, codes = node[0], []
    while node[2] is not None:
        codes.append(node[3])
        node = node[2]
    codes.reverse()
    return node[3], codes, err


def ima_blocks(pcm, channels):
    """16-bit PCM (interleaved bytes: whole blocks, but for a sound's end) -> (the IMA ADPCM blocks' bytes, the sum
    of the squared samples, the sum of the squared errors of what the viewer decodes from them)"""
    import array
    a = array.array("h")
    a.frombytes(pcm[:len(pcm) // (2 * channels) * 2 * channels])
    if struct.pack("=h", 1) != struct.pack("<h", 1):
        a.byteswap()
    n = len(a) // channels
    spb = _IMA_SPB
    out = bytearray()
    noise = 0
    for b0 in range(0, n, spb):
        block = bytearray()
        chans = []
        for c in range(channels):
            first = a[b0 * channels + c]
            rest = a[(b0 + 1) * channels + c:min(n, b0 + spb) * channels:channels]
            index, codes, err = _ima_block(rest.tolist(), first)
            block += struct.pack("<hBB", first, index, 0)
            codes += [0] * (spb - 1 - len(codes))
            noise += err
            chans.append(codes)
        # 8 samples (4 bytes) per channel in turn, the low nibble first
        for k in range(0, spb - 1, 8):
            for c in range(channels):
                cd = chans[c]
                block += bytes((cd[k + j] | (cd[k + j + 1] << 4)) for j in range(0, 8, 2))
        out += block
    return bytes(out), sum(v * v for v in a), noise


def ima_file(blocks, channels, rate, n):
    """the IMA ADPCM RIFF WAVE file of a sound's blocks (n samples per channel)"""
    align = _IMA_BLOCK * channels
    fmt = struct.pack("<HHIIHHHH", 0x11, channels, rate, rate * align // _IMA_SPB, align, 4, 2, _IMA_SPB)
    body = b"WAVE" + b"fmt " + struct.pack("<I", len(fmt)) + fmt + b"fact" + struct.pack("<II", 4, n) + \
        b"data" + struct.pack("<I", len(blocks)) + blocks
    return b"RIFF" + struct.pack("<I", len(body)) + body


def ima_encode(pcm, channels, rate):
    """16-bit PCM (interleaved bytes) -> (an IMA ADPCM RIFF WAVE file, the sum of the squared samples, the sum of
    the squared errors of what the viewer decodes from it)"""
    pcm = pcm[:len(pcm) // (2 * channels) * 2 * channels]
    blocks, signal, noise = ima_blocks(pcm, channels)
    return ima_file(blocks, channels, rate, len(pcm) // (2 * channels)), signal, noise


def ima_wav(pcm, channels, rate):
    """16-bit PCM (interleaved bytes) -> an IMA ADPCM RIFF WAVE file"""
    return ima_encode(pcm, channels, rate)[0]


def wav_pcm(data):
    """a PCM RIFF WAVE file -> (pcm bytes, channels, rate) or None"""
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        return None
    p, fmt, pcm = 12, None, None
    while p + 8 <= len(data):
        cid, size = data[p:p + 4], struct.unpack_from("<I", data, p + 4)[0]
        if cid == b"fmt ":
            fmt = struct.unpack_from("<HHIIHH", data, p + 8)
        elif cid == b"data":
            pcm = data[p + 8:p + 8 + size]
        p += 8 + size + (size & 1)
    if not fmt or pcm is None or fmt[0] != 1 or fmt[5] != 16:
        return None
    return pcm, fmt[1], fmt[2]


def _safe_path(p):
    p = p.replace("\\", "/").lstrip(",").lstrip("/").lower()
    return "/".join(re.sub(r"[^a-z0-9_.\-]", "_", part) for part in p.split("/") if part not in ("", ".", ".."))


# What a WAV source (16-bit PCM) is written as (export_maps.py --sound-format):
#   flac    FLAC, <name>.flac: the source's samples bit for bit (flac.py; the browsers decode it) - the default
#   adpcm   IMA ADPCM, <name>.wav: a quarter of the PCM, lossy
#   hybrid  FLAC for the sounds whose ADPCM stays below --sound-snr dB against the source, ADPCM for the others
# A sound has one file: its name with .wav or with .flac, and aliases.json / sounds.json name the one that is there
# (the viewer goes by what the file holds, not by its name).
SOUND_FORMATS = ("adpcm", "flac", "hybrid")
_CODEC = {"adpcm": 2, "flac": 1}           # raised when an encoder's output changes: what an older one wrote is redone


def sound_marker(fmt, min_snr):
    """names what wrote a sound's file ("audio" in aliases.json and sounds.json): files written by anything else are
    encoded again"""
    return {"adpcm": "adpcm/%d" % _CODEC["adpcm"], "flac": "flac/%d" % _CODEC["flac"],
            "hybrid": "hybrid/%d+%d below %g dB" % (_CODEC["adpcm"], _CODEC["flac"], min_snr)}[fmt]


def _old_marker(path):
    """the marker of the export that wrote a aliases.json / sounds.json before (None: before there were markers)"""
    try:
        return json.loads(path.read_text(encoding="utf-8")).get("audio")
    except (OSError, ValueError, AttributeError):
        return None


def _flac_name(rel):
    return (rel[:-4] if rel.endswith(".wav") else rel) + ".flac"


def _adpcm_will_do(signal, noise, min_snr):
    """the hybrid format's rule: the ADPCM's error is at least min_snr dB below the sound"""
    return not noise or signal >= noise * 10 ** (min_snr / 10)


def flac_file(pcm, channels, rate):
    """16-bit PCM (interleaved bytes, whole samples) -> a FLAC file, or None (no samples: nothing to lose). The file
    is decoded again with a decoder of its own (flac_check.py) and must give the PCM back bit for bit, or the export
    stops."""
    import flac
    import flac_check
    data = flac.encode(pcm, channels, rate)
    if data is not None:
        back = flac_check.decode(data)
        if back["pcm"] != pcm or back["rate"] != rate or back["channels"] != channels:
            raise ValueError("flac: the encoded sound does not decode to its source")
    return data


def encode_sound(job):
    """(pcm bytes, channels, rate, format, least SNR in dB) -> (".wav" | ".flac", the file's bytes)"""
    pcm, channels, rate, fmt, min_snr = job
    pcm = pcm[:len(pcm) // (2 * channels) * 2 * channels]
    data = None
    if fmt != "flac":
        data, signal, noise = ima_encode(pcm, channels, rate)
        if fmt == "adpcm" or _adpcm_will_do(signal, noise, min_snr):
            return ".wav", data
    lossless = flac_file(pcm, channels, rate)
    if lossless is None:
        return ".wav", data or ima_wav(pcm, channels, rate)
    return ".flac", lossless


def _encode_part(task):
    """the encoding processes' work: ("adpcm", pcm of some of a sound's blocks, channels) -> ima_blocks' result;
    ("flac", pcm, channels, rate) -> flac_file's"""
    return ima_blocks(task[1], task[2]) if task[0] == "adpcm" else flac_file(*task[1:])


class SoundFiles:
    """writes the audio the exported aliases play into maps3d/_sound (each file once)"""

    def __init__(self, out_dir, iwd, loaded_by_name, force=False, fmt="flac", min_snr=25.0, jobs=None):
        import os
        self.dir = out_dir / "_sound"
        self.force = force
        self.fmt, self.min_snr = fmt, min_snr
        self.marker = sound_marker(fmt, min_snr)
        self.redo = False                       # the files of what is being exported were written by another marker
        self.jobs = max(1, jobs or os.cpu_count() or 1)
        self.iwd = iwd
        self.loaded = loaded_by_name            # lower-case loaded sound name -> (zone bytes, info)
        self.written = {}                       # the game's relative path -> bytes (0: no audio)
        self.names = {}                         # the game's relative path -> the file's, relative to _sound
        self.failed = {}                        # the game's relative path -> (why there is no audio, counted per alias)
        self.missing = Counter()

    def _locate(self, al, zb, count=True):
        """the alias's audio -> (path relative to _sound as the game names it, where its data is) or None (no data
        anywhere)"""
        missing = self.missing if count else Counter()
        f = al.get("file")
        if not isinstance(f, dict) or "ref" in f or not isinstance(f.get("name"), str):
            missing["unresolved"] += 1
            return None
        if al.get("loaded"):
            name = f["name"]
            if name.lstrip(",").lower() == "null.wav":   # the game's silent sound (SND_IsNullSoundFile)
                missing["silent"] += 1
                return None
            info = al.get("info") or {}
            src = (zb, info) if info.get("dataPos") is not None and info.get("dataLen") else \
                self.loaded.get(name.lstrip(",").lower())
            if not src:
                missing["loaded"] += 1
                return None
            return _safe_path(name), ("loaded",) + tuple(src)
        d = f.get("dir") if isinstance(f.get("dir"), str) else ""
        src = "sound/%s/%s" % (d, f["name"]) if d else "sound/" + f["name"]
        return _safe_path(src[len("sound/"):]), ("iwd", src)

    def _name_of(self, rel, first):
        """the file of a sound that has been made, or None (counted as missing like before: a source that is not there
        with every alias, one that cannot be read once)"""
        if self.written.get(rel):
            return self.names[rel]
        why, every = self.failed.get(rel, ("format", False))
        if every or first:
            self.missing[why] += 1
        return None

    def file_for(self, al, zb):
        """the alias's audio -> its file's path relative to _sound, or None (no data anywhere)"""
        loc = self._locate(al, zb)
        if loc is None:
            return None
        first = loc[0] not in self.written
        if first:                                # (prepare() has made most of them)
            self._make([loc])
        return self._name_of(loc[0], first)

    def prepare(self, aliases):
        """make the files of many aliases ((alias, zone bytes) pairs) at once: the encoding takes its time (the search
        of the ADPCM encoder, the FLAC encoder), so the sounds are encoded side by side in several processes"""
        self._make([loc for loc in (self._locate(al, zb, False) for al, zb in aliases) if loc])

    def add_file(self, name, path):
        """a sound file outside the archives (a mod's sound/<name>), written like a streamed one -> its
        path relative to _sound, or None"""
        rel = _safe_path(name)
        first = rel not in self.written
        if first:
            self._make([(rel, ("path", path))])
        return self._name_of(rel, first)

    def _fail(self, rel, why, every):
        self.written[rel] = 0
        self.failed[rel] = (why, every)

    def _kept(self, rel):
        """the file an earlier export wrote for a WAV source, when it is what this export would write (the export is the
        same each time; --force-sounds redoes it, and so does another format or encoder: self.redo) -> its name or None"""
        if self.force or self.redo:
            return None
        wav, fl = rel, _flac_name(rel)
        for name in {"adpcm": (wav,), "flac": (fl,), "hybrid": (fl, wav)}[self.fmt]:
            if (self.dir / name).exists():
                other = self.dir / (wav if name == fl else fl)
                if other.exists():               # (the other format's file of a former export)
                    other.unlink()
                return name
        return None

    def _make(self, locs):
        """write the files of the located sounds that are not there yet"""
        jobs = []
        for rel, src in locs:
            if rel in self.written:
                continue
            self.written[rel] = 0                # (a second alias of the same file in locs)
            if src[0] == "loaded":
                zb, inf = src[1], src[2]
                if inf.get("format") != 1 or inf.get("bits") != 16 or inf.get("channels") not in (1, 2):
                    self._fail(rel, "format", True)
                    continue
                w = bytes(zb[inf["dataPos"]:inf["dataPos"] + inf["dataLen"]]), inf["channels"], inf["rate"]
            else:
                if src[0] == "iwd":
                    if not self.iwd or self.iwd.find(src[1]) is None:
                        self._fail(rel, "streamed", True)
                        continue
                    raw = (lambda name=src[1]: self.iwd.read(name))
                else:
                    if not src[1].is_file():
                        self._fail(rel, "streamed", True)
                        continue
                    raw = src[1].read_bytes
                if not rel.endswith(".wav"):     # mp3: the browsers decode it themselves - a copy
                    path = self.dir / rel
                    if not path.exists() or self.force:
                        path.parent.mkdir(parents=True, exist_ok=True)
                        path.write_bytes(raw())
                    self.written[rel], self.names[rel] = path.stat().st_size, rel
                    continue
                w = None
            name = self._kept(rel)
            if name:
                self.written[rel], self.names[rel] = (self.dir / name).stat().st_size, name
                continue
            if w is None:
                w = wav_pcm(raw())
                if w is None:                    # not 16-bit PCM
                    self._fail(rel, "format", False)
                    continue
            jobs.append((rel, tuple(w) + (self.fmt, self.min_snr)))
        if not jobs:
            return

        def keep(rel, result):
            ext, data = result
            name = rel if ext == ".wav" else _flac_name(rel)
            other = self.dir / (_flac_name(rel) if ext == ".wav" else rel)
            path = self.dir / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
            if other != path and other.exists():  # a sound has one file
                other.unlink()
            self.written[rel], self.names[rel] = len(data), name

        # (the encoders are slow - the ADPCM's search most: a second and more of processor time per second of sound)
        if self.jobs > 1 and sum(len(j[1][0]) for j in jobs) > 200000:
            from concurrent.futures import ProcessPoolExecutor
            # the long sounds first; an ADPCM sound in parts of whole blocks, so that a long one does not wait on one process
            jobs.sort(key=lambda j: (-len(j[1][0]), j[0]))
            tasks, parts = [], []
            for rel, (pcm, channels, rate, fmt, min_snr) in jobs:
                pcm = pcm[:len(pcm) // (2 * channels) * 2 * channels]
                if fmt == "flac":
                    tasks.append(("flac", pcm, channels, rate))
                    parts.append(0)
                else:
                    size = _IMA_PART * _IMA_SPB * 2 * channels
                    cuts = range(0, max(len(pcm), 1), size)
                    tasks += [("adpcm", pcm[i:i + size], channels) for i in cuts]
                    parts.append(len(cuts))
            workers = min(self.jobs, len(tasks), 60)
            if len(jobs) >= 50:
                print("sounds: encoding %d files (%s) in %d processes ..." % (len(jobs), self.marker, workers), flush=True)
            with ProcessPoolExecutor(workers) as pool:
                done, lossless = pool.map(_encode_part, tasks), []
                for (rel, (pcm, channels, rate, fmt, min_snr)), k in zip(jobs, parts):
                    pcm = pcm[:len(pcm) // (2 * channels) * 2 * channels]
                    if not k:
                        data = next(done)
                        keep(rel, (".flac", data) if data is not None else (".wav", ima_wav(pcm, channels, rate)))
                        continue
                    got = [next(done) for _ in range(k)]
                    if fmt == "adpcm" or _adpcm_will_do(sum(g[1] for g in got), sum(g[2] for g in got), min_snr):
                        keep(rel, (".wav", ima_file(b"".join(g[0] for g in got), channels, rate, len(pcm) // (2 * channels))))
                    else:
                        lossless.append((rel, ("flac", pcm, channels, rate)))
                # hybrid: the sounds whose ADPCM is not good enough
                for (rel, task), data in zip(lossless, pool.map(_encode_part, [t for _, t in lossless])):
                    keep(rel, (".flac", data))
        else:
            for rel, job in jobs:
                keep(rel, encode_sound(job))


def alias_entries(rec, files, channels):
    """an alias list -> [entry] for sounds.json (the aliases whose audio exists)"""
    out = []
    zb = rec.get("zone")
    for al in rec["aliases"]:
        f = files.file_for(al, zb)
        if not f:
            continue
        flags = al["flags"]
        e = {"f": f, "vol": [round(al["volMin"], 4), round(al["volMax"], 4)],
             "pitch": [round(al["pitchMin"], 4), round(al["pitchMax"], 4)],
             "dist": [round(al["distMin"], 2), round(al["distMax"], 2)],
             "ch": (flags & 0x3F00) >> 8, "flags": flags, "prob": round(al["probability"], 4)}
        curve = al.get("volumeFalloffCurve")
        e["curve"] = (curve if isinstance(curve, str) else "").lstrip(",") or "default"
        if channels and e["ch"] < len(channels):
            e["is3d"] = channels[e["ch"]]["is3d"]
        if flags & _FLAG_LOOP:
            e["loop"] = True
        if al.get("startDelay"):
            e["delay"] = al["startDelay"]
        for key, short in (("secondaryAliasName", "secondary"), ("chainAliasName", "chain")):
            if isinstance(al.get(key), str):
                e[short] = al[key].lower()
        if al.get("slavePercentage") not in (None, 1.0):
            e["slave"] = round(al["slavePercentage"], 4)
        out.append(e)
    return out


def curves_of(alias_maps):
    """{curve name: knots} of the inline SndCurves ("default": the linear one)"""
    out = {"default": [[0, 1], [1, 0]]}
    for aliases in alias_maps:
        for rec in aliases.values():
            for al in rec["aliases"]:
                n = al.get("volumeFalloffCurve")
                if "curveKnots" in al and isinstance(n, str) and n and not n.startswith(",") and al["curveKnots"]:
                    out.setdefault(n, [[round(a, 4), round(b, 4)] for a, b in al["curveKnots"]])
    return out


def promod_aliases(root, channels, files):
    """Promod's own aliases (the source of Promod, read only): <root>/soundaliases/promod.csv - the game's
    alias table, one alias per line, the columns its first line names; what a line leaves out is the game's
    default (Com_LoadSoundAliasDefaults, Com_SoundAliasBuildFinish: volume and pitch 1, dist_max = 5 x
    dist_min, loaded, not looping) - with the audio of <root>/sound -> {name: [entry]} like alias_entries.
    The server's promod_planted / _defused / _destroyed, and its own mp_bomb_plant / mp_bomb_defuse: on a
    Promod server they replace the stock ones (the mod's fast file is loaded over the game's)."""
    import csv
    path = Path(root) / "soundaliases" / "promod.csv"
    if not path.is_file() or not channels:
        return {}
    index = {c["name"].lower(): i for i, c in enumerate(channels)}
    out = {}
    with open(path, newline="", encoding="latin-1") as fh:
        for row in csv.DictReader(fh):
            row = {(k or "").strip().lower(): (v or "").strip() for k, v in row.items()}
            name = row.get("name", "")
            if not name or name.startswith("#") or not row.get("file"):
                continue

            def num(key, default):
                try:
                    return float(row[key]) if row.get(key) else default
                except ValueError:
                    return default
            f = files.add_file(row["file"], Path(root) / "sound" / row["file"])
            ch = index.get(row.get("channel", "").lower())
            if not f or ch is None:
                continue
            vol, pitch, dmin = num("vol_min", 1.0), num("pitch_min", 1.0), num("dist_min", 120.0)
            loop, ms = row.get("loop", "").lower(), row.get("masterslave", "").lower()
            # snd_alias_t.flags: looping 1, master 2, slave 4, random start 0x20, the type (1 loaded, 2 streamed) << 6, the channel << 8
            flags = (ch << 8) | ((2 if row.get("type", "").lower() == "streamed" else 1) << 6)
            flags |= (_FLAG_LOOP if loop in ("looping", "rlooping") else 0) | (0x20 if loop == "rlooping" else 0)
            flags |= 2 if ms == "master" else 4 if ms else 0
            e = {"f": f, "vol": [round(vol, 4), round(num("vol_max", vol), 4)],
                 "pitch": [round(pitch, 4), round(num("pitch_max", pitch), 4)],
                 "dist": [round(dmin, 2), round(num("dist_max", 0.0) or dmin * 5, 2)],
                 "ch": ch, "flags": flags, "prob": round(num("probability", 1.0), 4),
                 "curve": row.get("volumefalloffcurve", "") or "default", "is3d": channels[ch]["is3d"]}
            if flags & _FLAG_LOOP:
                e["loop"] = True
            if num("startdelay", 0):
                e["delay"] = int(num("startdelay", 0))
            for key, short in (("secondaryaliasname", "secondary"), ("chainaliasname", "chain")):
                if row.get(key):
                    e[short] = row[key].lower()
            if ms and ms != "master":
                e["slave"] = round(num("masterslave", 1.0), 4)
            out.setdefault(name.lower(), []).append(e)
    return out


class CommonSounds:
    """the shared part: localized_common_mp.ff's aliases, the channel table, the weapons' sounds and
    the gametype scripts' aliases"""

    def __init__(self, game, common_res, out_dir, iwd, force=False, promod=None, fmt="flac", min_snr=25.0, jobs=None):
        from game_iwd import zone_path
        from parser_hooks import open_file
        # (the aliases of the language the archives are read in: zone/english/ - the voice-overs' file names are its)
        zfile = zone_path(game, "localized_common_mp.ff", getattr(iwd, "language", "english"))
        if not zfile:
            raise FileNotFoundError("localized_common_mp.ff not found below %s/zone" % game)
        self.aliases = read_zone_aliases(open_file(zfile))
        post = sorted(Path(game).glob("zone/*/code_post_gfx_mp.ff"))
        self.channels = channels_table(open_file(post[0])) if post else None
        self.weapons = weapon_sounds(common_res) if common_res else {}
        self.scripts = [f["data"].decode("latin-1") for f in (common_res or {}).get("files", [])
                        if f["path"].endswith(".gsc")]
        # the aliases of the view animations' notes (the weapon files' notetrackSoundMap): first person only
        from viewmodels_export import weapon_files
        self.notes = {v for kv in weapon_files(game).values() for line in (kv.get("notetrackSoundMap") or "").lower().splitlines()
                      for v in line.split()[1:2]}
        self.loaded = {}
        for rec in self.aliases.values():
            for al in rec["aliases"]:
                info = al.get("info") or {}
                if al.get("loaded") and info.get("dataPos") is not None and info.get("dataLen") and \
                        isinstance((al.get("file") or {}).get("name"), str):
                    self.loaded.setdefault(al["file"]["name"].lower(), (rec["zone"], info))
        self.files = SoundFiles(out_dir, iwd, self.loaded, force, fmt, min_snr, jobs)
        self.curves = curves_of([self.aliases])
        self.out_dir = out_dir
        self.exported = None
        # the folder of Promod's source (viewmodels_export.promod_root: its soundaliases and sound folders); None: none
        self.promod = Path(promod) if promod else None

    def write(self):
        """maps3d/_sound/aliases.json: what every map shares - the client code's aliases, the weapons',
        the gametype scripts' (announcer, quick chat, bomb), the channel table and the falloff curves"""
        want = wanted_names(self.aliases, self.weapons, script_aliases(self.scripts, self.aliases), self.notes)
        d = self.out_dir / "_sound"
        out = {}
        # (the files an export of another format or encoder left are written again: its marker is in aliases.json)
        self.files.redo = _old_marker(d / "aliases.json") != self.files.marker
        try:
            self.files.prepare((al, self.aliases[n].get("zone")) for n in sorted(want) for al in self.aliases[n]["aliases"])
            for n in sorted(want):
                entries = alias_entries(self.aliases[n], self.files, self.channels)
                if entries:
                    out[n] = entries
            self.exported = out
            doc = {"format": 1, "source": "localized_common_mp.ff", "audio": self.files.marker, "channels": self.channels,
                   "curves": self.curves, "surfaceTypes": SURFACE_TYPES, "weapons": self.weapons, "aliases": out,
                   "note": "Activision's sound aliases, extracted from the game files; see maps3d/NOTICE.md."}
            # what a Promod server's demo plays instead (sound.js: over the stock aliases for a Promod demo only)
            pm = promod_aliases(self.promod, self.channels, self.files) if self.promod else {}
        finally:
            self.files.redo = False
        if pm:
            doc["promod"] = {"source": "soundaliases/promod.csv", "aliases": pm,
                             "note": "Promod's own sounds (its soundaliases and sound/promod), not Activision's."}
        d.mkdir(parents=True, exist_ok=True)
        (d / "aliases.json").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8", newline="\n")
        return {"aliases": len(out), "dropped": len(want) - len(out)}


def export_map_sounds(name, res, common, map_dir):
    """maps3d/<map>/sounds.json: the aliases the replay of a match on this map may play - the client
    code's (impacts, explosions, footsteps per surface), the weapons', the ones the gametype and map
    scripts use (announcer, quick chat, bomb, destructible cars), the effects' sound elements and the
    map's createfx loop sounds - with the map zone's own aliases replacing the shared ones; the audio
    in maps3d/_sound -> summary"""
    own = read_zone_aliases(res)
    aliases = dict(common.aliases)
    aliases.update(own)
    for rec in own.values():                 # loaded sounds a map zone holds itself
        for al in rec["aliases"]:
            info = al.get("info") or {}
            if al.get("loaded") and info.get("dataPos") is not None and info.get("dataLen") and \
                    isinstance((al.get("file") or {}).get("name"), str):
                common.loaded.setdefault(al["file"]["name"].lower(), (rec["zone"], info))
    texts = common.scripts + [f["data"].decode("latin-1") for f in res["files"] if f["path"].endswith(".gsc")]
    scripts = script_aliases(texts, aliases)
    # the effects' sound elements (fx.json) and the createfx loop sounds (CG_AddClientEntSound)
    extra, emitters = set(), []
    try:
        fx = json.loads((map_dir / "fx.json").read_text(encoding="utf-8"))
        for d in fx.get("defs", {}).values():
            for e in d.get("elems", []):
                for v in e.get("visuals") or []:
                    if isinstance(v, dict) and isinstance(v.get("sound"), str):
                        extra.add(v["sound"].lower())
    except (OSError, ValueError):
        pass
    from fx_export import _rawfile, parse_createfx
    text = _rawfile(res, "maps/createfx/%s_fx.gsc" % name)
    if text:
        for s in parse_createfx(text)[1]:
            emitters.append({"origin": s["origin"], "alias": s["soundalias"].lower()})
            extra.add(s["soundalias"].lower())
    # the map's ambient track (maps/mp/<map>.gsc: ambientPlay("ambient_..."); 2D, looping)
    ambient = None
    for f in res["files"]:
        if f["path"].endswith(".gsc"):
            m = re.search(r'ambientPlay\s*\(\s*"([^"]+)"', f["data"].decode("latin-1"), re.I)
            if m:
                ambient = m.group(1).lower()
                extra.add(ambient)
                break
    # the map zone's aliases that the zone itself names outside its sound run (its effects' sound
    # elements, e.g. the burning cars' explo_metal_rand; its scripts' strings)
    zb = res["zone"]
    if own:
        spans = {}                           # (per run of sound assets: mp_crash_snow has two, its effects between them)
        for r in own.values():
            lo, hi = spans.get(r.get("run", 0), (r["offset"], r["end"]))
            spans[r.get("run", 0)] = (min(lo, r["offset"]), max(hi, r["end"]))
        for n, rec in own.items():
            key = rec["aliases"][0]["name"] if rec["aliases"] and isinstance(rec["aliases"][0]["name"], str) else n
            needle = key.encode("latin-1") + b"\0"
            i = zb.find(needle)
            while i >= 0 and any(lo <= i < hi for lo, hi in spans.values()):
                i = zb.find(needle, i + 1)
            if i >= 0:
                extra.add(n)
    want = wanted_names(aliases, common.weapons, scripts, extra)
    if common.exported is None:
        common.write()
    # in sounds.json: the map zone's own aliases and the ones only this map needs; the shared ones
    # are in _sound/aliases.json
    out_aliases, dropped = {}, []
    mine = [n for n in sorted(want) if n in own or n not in common.exported]
    # (as in aliases.json: the marker of the export that wrote this map's files)
    common.files.redo = _old_marker(map_dir / "sounds.json") != common.files.marker
    try:
        common.files.prepare((al, aliases[n].get("zone")) for n in mine for al in aliases[n]["aliases"])
        for n in mine:
            entries = alias_entries(aliases[n], common.files, common.channels)
            if entries:
                out_aliases[n] = entries
            else:
                dropped.append(n)
    finally:
        common.files.redo = False
    curves = {k: v for k, v in curves_of([own]).items() if k not in common.curves}
    doc = {"format": 1, "map": name, "audio": common.files.marker, "curves": curves, "aliases": out_aliases,
           "emitters": [e for e in emitters if e["alias"] in out_aliases or e["alias"] in common.exported],
           "ambient": ambient if ambient and (ambient in out_aliases or ambient in common.exported) else None,
           "note": "Activision's sound aliases, extracted from the game files; see maps3d/NOTICE.md."}
    (map_dir / "sounds.json").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8", newline="\n")
    return {"aliases": len(out_aliases), "shared": len(common.exported), "own": len(own),
            "ownUsed": len(set(own) & set(out_aliases)), "dropped": len(dropped),
            "emitters": len(doc["emitters"]), "scriptAliases": len(scripts & set(out_aliases))}
