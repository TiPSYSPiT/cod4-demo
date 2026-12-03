"""The first-person HUD's images (js/view3d/hud.js): maps3d/_hud/<image>.webp + maps3d/_hud/hud.json.

The images the HUD menu (Promod's ui_mp/hud.menu, the stock one's layout) and the client code draw: the
minimap's frame and tickertape, the compass pings (the player, teammates, enemies firing), the stance icons,
the hit marker (damage_feedback: the scripts' HUD element), the crosshair's reticles (RETICLES: read by
viewmodel.js), the cursor hints, the offhand grenades' icons and the
weapons' HUD icons (the weapon files' hudIcon: viewmodels.json). Read from the game's .iwd archives (Activision's
files - see maps3d/NOTICE.md), written at their own size (alpha kept).

For the text of the HUD, the server's HUD elements and the scoreboard (js/view3d/hudtext.js):
  the fonts      Font_s of localized_code_post_gfx_mp.ff (glyph tables over one image, gamefonts_pc of the localized .iwd)
  the materials  what a script's HUD element can name (precacheShader) -> its image, or a plain fill
  the strings    the localized references of localized_code_post_gfx_mp.ff and localized_common_mp.ff; STRINGS_EN (written by
                 hand) only for a key the zones do not hold

The localized parts (the waypoints' words, the font image and its glyph tables, the strings) are one language's: the archives
main/iw_*.iwd + main/localized_<language>_iw*.iwd (game_iwd.py) and the zones of zone/<language>/ - English by default
(--language); --only writes just the named images.

    py tools/export/hud_export.py --game "C:/Games/Call of Duty 4"
    py tools/export/hud_export.py --game "C:/Games/Call of Duty 4" --only waypoint_bomb,waypoint_defend
"""
import argparse
import json
import re
import struct
import sys
import zlib
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_maps import iwi_surfaces, decode_surface                     # noqa: E402
from game_iwd import GameIwd, LANGUAGE, zone_path                       # noqa: E402

IMAGES = ["minimap_background", "minimap_tickertape", "minimap_tickertape_background", "compassping_player",
          "compassping_green_mp", "compassping_enemyfiring", "compassping_grenade", "compassping_explosion",
          # (the images of the compass's own materials, common_mp.ff / localized_common_mp.ff: compassping_friendly_mp ->
          # compassping_green_hollow_mp - the friendly arrow; compassping_friendlyfiring_mp -> compassping_green_mp; the
          # tickertape minimap_tickertape_mp -> minimap_tickertape_256x16)
          "compassping_green_hollow_mp", "minimap_tickertape_256x16",
          "stance_stand", "stance_crouch", "stance_prone", "stance_flash", "damage_feedback",
          "hint_usable", "hint_health", "hint_mantle", "weapon_fraggrenade", "weapon_flashbang", "weapon_smokegrenade",
          "weapon_concgrenade", "ammocounterback"]
# the images of the reticle materials (common_mp.ff: reticle_side_small, reticle_center_cross, reticle_flechette,
# reticle_m203), a few pixels each: lossless
RETICLES = ["side_small", "center_cross", "flechette_reticle", "m203_reticle"]
# the HUD elements' materials (Promod's and the stock scripts' precacheShader) -> the image of the material (common_mp.ff),
# None: a plain fill in the element's colour
MATERIALS = {"faction_128_arab": "faction_128_arab_gold", "faction_128_sas": "faction_128_sas_black",
             "faction_128_usmc": "faction_128_usmc_silver", "faction_128_ussr": "faction_128_russia_red",
             "hud_status_connecting": "hud_status_connecting", "hud_status_dead": "hud_status_dead",
             "hud_suitcase_bomb": "hud_suitcase_bomb", "line_horizontal": "line_horizontal",
             "progress_bar_bg": "progress_bar_background", "progress_bar_fg": "progress_bar_frame", "progress_bar_fill": None,
             "score_bar_allies": "score_bar_allies", "score_bar_bg": "score_bar_bg", "score_bar_opfor": "score_bar_opfor",
             # (Promod's status icons of the living players: their own materials have no image of that name, the compass's
             # pings stand in)
             "compassping_friendlyfiring_mp": "compassping_green_mp", "compassping_enemy": "compassping_enemyfiring",
             "white": None, "black": None}
# the objectives: the compass's (their images by colour; localized_common_mp.ff) and the waypoints', named as their images
for _site in ("", "_a", "_b", "_c", "_d", "_e"):
    MATERIALS["compass_waypoint_target" + _site] = "compass_waypoint_red" + _site
    MATERIALS["compass_waypoint_defuse" + _site] = "compass_waypoint_red" + _site
    MATERIALS["compass_waypoint_capture" + _site] = "compass_waypoint_red" + _site
    MATERIALS["compass_waypoint_defend" + _site] = "compass_waypoint_green" + _site
    MATERIALS["compass_waypoint_captureneutral" + _site] = "compass_waypoint_white" + _site
    for _kind in ("waypoint_defend", "waypoint_capture", "waypoint_captureneutral"):
        MATERIALS[_kind + _site] = _kind + _site
for _site in ("", "_a", "_b"):
    MATERIALS["waypoint_target" + _site] = "waypoint_target" + _site
    MATERIALS["waypoint_defuse" + _site] = "waypoint_defuse" + _site
MATERIALS.update({"compass_waypoint_bomb": "compass_waypoint_yellow", "waypoint_bomb": "waypoint_bomb", "waypoint_bomb_enemy": "waypoint_bomb_red",
                  "waypoint_kill": "waypoint_kill", "waypoint_targetneutral": "waypoint_targetneutral",
                  "offscreenobjectivepointer": "offscreenobjectivepointer"})
FONT_ZONE = "localized_code_post_gfx_mp.ff"
STRING_ZONE_COMMON = "localized_common_mp.ff"
FONTS = ("smallFont", "normalFont", "bigFont", "extraBigFont", "boldFont", "consoleFont", "objectiveFont")
FONT_IMAGE = "gamefonts_pc"
STRING_PREFIXES = ("MP_", "OBJECTIVES_", "PLATFORM_", "CGAME_", "GAME_")
# English by hand: only for a key the game's zones do not hold (see the top of this file)
STRINGS_EN = {
    "CGAME_SB_SCORE": "Score", "CGAME_SB_KILLS": "Kills", "CGAME_SB_ASSISTS": "Assists", "CGAME_SB_DEATHS": "Deaths", "CGAME_SB_PING": "Ping",
    "CGAME_SPECTATORS": "Spectators", "CGAME_YOUKILLED": "You killed &&1", "CGAME_YOUWEREKILLED": "Killed by &&1", "CGAME_TEAMMATE": "TEAMMATE", "GAME_UNKNOWNCLIENTCOMMAND": "Unknown cmd &&1",
    "MP_BOMB_DEFUSED": "Bomb defused!", "MP_CAPTURING_FLAG": "Capturing flag...",
    # (the English zone stores this one as a reference to an identical string the reader does not follow)
    "MP_DOM_CAPTURING_FLAG": "Capturing flag...", "MP_DEFEAT": "Defeat!", "MP_DEFUSING_EXPLOSIVE": "Defusing...",
    "MP_DRAW": "Draw", "MP_ENEMIES_ELIMINATED": "Enemies eliminated", "MP_EXPLOSIVES_DEFUSED_BY": "Explosives defused by &&1",
    "MP_EXPLOSIVES_DROPPED_BY": "Explosives dropped by &&1", "MP_EXPLOSIVES_PLANTED_BY": "Explosives planted by &&1",
    "MP_EXPLOSIVES_RECOVERED_BY": "Explosives recovered by &&1", "MP_FIRSTPLACE_NAME": "1st: &&1", "MP_HALFTIME": "Halftime",
    "MP_INTERMISSION": "Intermission", "MP_MATCH_BONUS_IS": "Match bonus: &&1", "MP_MATCH_STARTING": "Match starting",
    "MP_MATCH_STARTING_IN": "Match starting in: ", "MP_MATCH_TIE": "Match tied", "MP_NO_RESPAWN": "No respawn", "MP_OVERTIME": "Overtime",
    "MP_PLANTING_EXPLOSIVE": "Planting...", "MP_PLAYERS_FORFEITED": "Players forfeited", "MP_PLUS": "+", "MP_ROUNDEND": "Round end",
    "MP_ROUND_DRAW": "Round draw", "MP_ROUND_LIMIT_REACHED": "Round limit reached.", "MP_ROUND_LOSS": "Round lost", "MP_ROUND_WIN": "Round won",
    "MP_SCORE_LIMIT_REACHED": "Score limit reached.", "MP_SECONDPLACE_NAME": "2nd: &&1", "MP_SPAWN_NEXT_ROUND": "You will spawn next round.",
    "MP_SUDDEN_DEATH": "Sudden death", "MP_SWITCHING_SIDES": "Switching sides", "MP_TARGET_DESTROYED": "Target destroyed",
    "MP_THIRDPLACE_NAME": "3rd: &&1", "MP_TIE_BREAKER": "Tie breaker", "MP_TIME_LIMIT_REACHED": "Time limit reached.", "MP_VICTORY": "Victory!",
    "MP_WAITING_FOR_PLAYERS": "Waiting for players", "MP_WAITING_FOR_TEAMS": "Waiting for teams", "MP_WAITING_TO_SPAWN": "Waiting to spawn",
    "MP_YOU_HAVE_RECOVERED_THE_BOMB": "You have recovered the bomb!",
    "PLATFORM_HOLD_TO_DEFUSE_EXPLOSIVES": "Hold USE [&&1] to defuse explosives", "PLATFORM_HOLD_TO_PLANT_EXPLOSIVES": "Hold USE [&&1] to plant explosives",
    "PLATFORM_SWAPWEAPONS": "Press^3 &&1 ^7to swap for:", "PLATFORM_PICKUPNEWWEAPON": "Press^3 &&1 ^7to pick up:", "PLATFORM_THROWBACKGRENADE": "^3&&1 ^7Throw back",
    "PLATFORM_MANTLE": "Press ^3&&1 ^7to:", "PLATFORM_HOLD_TO_USE": "Press^3 &&1 ^7to use:", "PLATFORM_PRESS_TO_RESPAWN": "Press USE [{+activate}] to respawn", "PLATFORM_PRESS_TO_SKIP": "Press USE [{+activate}] to skip", "PLATFORM_PRESS_TO_SPAWN": "Press USE [{+activate}] to spawn"}


def zone_of(game, name, language=LANGUAGE):
    """the decompressed zone of a fast file of the install: zone/<language>/ (game_iwd.zone_path)"""
    p = zone_path(game, name, language)
    return zlib.decompress(p.read_bytes()[12:]) if p else None


def read_font(zone, name):
    """Font_s (fontName, pixelHeight, glyphCount, material, glowMaterial, glyphs; the name and any inline material after
    the struct, then the glyphs: letter, x0, y0, dx, pixelWidth, pixelHeight, s0, t0, s1, t1)"""
    o = zone.find(b"fonts/" + name.encode() + b"\0")
    if o < 0:
        return None
    _p, height, count = struct.unpack_from("<3i", zone, o - 24)
    i = o
    while i + 48 < min(len(zone), o + 4096):          # (the first glyphs are the space and the "!")
        if zone[i:i + 2] == b" \0" and zone[i + 24:i + 26] == b"!\0" and 0 <= struct.unpack_from("<f", zone, i + 8)[0] <= 1:
            break
        i += 1
    else:
        return None
    glyphs = []
    for k in range(count):
        letter, x0, y0, dx, pw, ph, _pad, s0, t0, s1, t1 = struct.unpack_from("<HbbBBBB4f", zone, i + 24 * k)
        glyphs.append([letter, x0, y0, dx, pw, ph, round(s0, 6), round(t0, 6), round(s1, 6), round(t1, 6)])
    return {"height": height, "glyphs": glyphs}


def read_strings(zone):
    """the localize entries (value and key inline) of a zone the HUD can show"""
    out = {}
    for m in re.finditer(rb"\xff{8}([^\x00\xff][^\x00]*)\x00([A-Z][A-Z0-9_]*)\x00", zone):
        key = m.group(2).decode("ascii")
        if key.startswith(STRING_PREFIXES):
            out[key] = m.group(1).decode("cp1252", "replace")
    return out


def export(game, out_dir, only=None, language=LANGUAGE):
    """all images, fonts and strings into _hud/ and hud.json; only: just these images (their files and hud.json entries; the
    fonts, strings and the other images stay as they are)"""
    iwd = GameIwd(game, language)
    hud = out_dir / "_hud"
    hud.mkdir(parents=True, exist_ok=True)
    names = IMAGES + RETICLES + sorted({v for v in MATERIALS.values() if v}) + [FONT_IMAGE]
    vm = out_dir / "_characters" / "viewmodels.json"
    if vm.exists():
        weapons = json.loads(vm.read_text(encoding="utf-8")).get("weapons", {})
        names += sorted({w["params"].get("hudIcon") for w in weapons.values() if w.get("params", {}).get("hudIcon")} - set(names))
    if only:
        names = [n for n in only]
    images, missing = {}, []
    for name in names:
        data = iwd.read("images/" + name + ".iwi")
        if data is None:
            missing.append(name)
            continue
        try:
            fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
            img = decode_surface(fmt, w, h, surfaces[0]).convert("RGBA")
        except Exception as err:                       # (wavelet images, unknown formats)
            missing.append("%s (%s)" % (name, err))
            continue
        if name in RETICLES or name == FONT_IMAGE:
            img.save(hud / (name + ".webp"), "WEBP", lossless=True, exact=True)
        else:
            img.save(hud / (name + ".webp"), "WEBP", quality=90, alpha_quality=95, exact=True)
        images[name] = {"file": "_hud/" + name + ".webp", "w": img.size[0], "h": img.size[1]}
        src = iwd.find("images/" + name + ".iwi")
        print("  %-36s %-28s %dx%d" % (name, src[0] if src else "?", img.size[0], img.size[1]))
    if only:
        doc = json.loads((hud / "hud.json").read_text(encoding="utf-8"))
        doc["images"].update(images)
        (hud / "hud.json").write_text(json.dumps(doc, separators=(",", ":")), encoding="utf-8")
        print("HUD: %d images written%s" % (len(images), (", missing: " + ", ".join(missing)) if missing else ""))
        return
    zone = zone_of(game, FONT_ZONE, language)
    fonts = {n: read_font(zone, n) for n in FONTS} if zone else {}
    missing += [n for n, f in fonts.items() if not f]
    # the game's strings of the language (localized_code_post_gfx_mp.ff: CGAME_ / PLATFORM_ ...; localized_common_mp.ff: the MP_
    # messages), STRINGS_EN only for a key neither holds
    strings = {}
    for zname in (STRING_ZONE_COMMON, FONT_ZONE):
        z = zone if zname == FONT_ZONE else zone_of(game, zname, language)
        if z:
            strings.update(read_strings(z))
    fallback = {k: v for k, v in STRINGS_EN.items() if k not in strings}
    strings.update(fallback)
    print("strings: %d of the game (%s), %d from STRINGS_EN: %s" % (len(strings) - len(fallback), language, len(fallback), ", ".join(sorted(fallback)) or "-"))
    (hud / "hud.json").write_text(json.dumps({"format": "cod4-demo-hud/2", "images": images, "materials": MATERIALS,
                                              "fontImage": FONT_IMAGE, "fonts": {n: f for n, f in fonts.items() if f}, "strings": strings,
                                              "note": "Activision's images, fonts and strings, extracted from the game files; see "
                                                      "maps3d/NOTICE.md. Localized parts: the English archives and zones."},
                                             separators=(",", ":")), encoding="utf-8")
    print("HUD: %d images, %d fonts, %d strings%s" % (len(images), len(fonts), len(strings), (", missing: " + ", ".join(missing)) if missing else ""))


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--game", required=True, help="CoD4 install folder (with main/)")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "maps3d"), help="output folder")
    ap.add_argument("--only", help="comma-separated image names: write just these (hud.json's other parts unchanged)")
    ap.add_argument("--language", default=LANGUAGE, help="the localized archives to read (default %s)" % LANGUAGE)
    args = ap.parse_args()
    export(args.game, Path(args.out), args.only.split(",") if args.only else None, args.language)


if __name__ == "__main__":
    main()
