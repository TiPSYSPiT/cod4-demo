"""The kill feed's icons as the game has them: assets/killfeed/<image>.png and the table in js/c4/analysis/weapons.js.

Per weapon the weapon file (main/*.iwd weapons/mp) names killIcon, killIconRatio and flipKillIcon (CG_Obituary); the materials
(hud_icon_ak47, killiconmelee ...) name their image in the fast files (scanned, as the materials do not carry the image's name
everywhere: a material without one uses the image of its own name). The means of death without a weapon use the client's
materials. Images come from the .iwd archives, unchanged (Activision's files - see maps3d/NOTICE.md). Files of the folder no
longer in the table are removed.

    py tools/export/killicons_export.py --game "C:/Games/Call of Duty 4"
"""
import argparse
import json
import re
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from game_iwd import GameIwd                                             # noqa: E402
from parser_hooks import open_file                                       # noqa: E402
from export_maps import iwi_surfaces, decode_surface                     # noqa: E402
from viewmodels_export import weapon_files                               # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
ZONES = ("code_post_gfx_mp.ff", "common_mp.ff", "localized_common_mp.ff")
# the client's own (CG_Obituary): the means of death that replace the weapon
CLIENT = {"MOD_MELEE": "killiconmelee", "MOD_HEAD_SHOT": "killiconheadshot", "MOD_CRUSH": "killiconcrush", "MOD_FALLING": "killiconfalling",
          "MOD_SUICIDE": "killiconsuicide", "MOD_DIED": "killicondied", "MOD_IMPACT": "killiconimpact"}
# a material whose image the zone holds as a reference to an earlier one (killicondied loads it just before)
SAME_IMAGE = {"killiconsuicide": "killicondied"}
RATIO = {"1:1": 1, "2:1": 2, "4:1": 4}


def material_images(game):
    """material name -> image name, where the fast files name it: the materials the parser's pass loaded (the
    extraction's records, parser_hooks.open_file), their 2D image where it is stored with the material"""
    out = {}
    for z in ZONES:
        for p in sorted(Path(game).glob("zone/*/" + z)):
            for m in open_file(p)["info"]["extraction"]["materials"]:
                for t in m.get("textures") or []:
                    if m.get("name") and t.get("image") and t.get("semantic") == "2d":
                        out.setdefault(m["name"].lower(), t["image"].lower())
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--game", required=True, help="CoD4 install folder (with main/ and zone/)")
    args = ap.parse_args(argv)
    iwd = GameIwd(args.game)
    images = material_images(args.game)

    def image_of(mat):
        return images.get(SAME_IMAGE.get(mat, mat)) or images.get(mat) or mat

    table, wanted = {}, {}
    for name, kv in sorted(weapon_files(args.game).items()):
        mat = (kv.get("killIcon") or "").strip().lower()
        if not mat:
            continue
        img = image_of(mat)
        table[name] = (img, RATIO.get((kv.get("killIconRatio") or "1:1").strip(), 1), 1 if (kv.get("flipKillIcon") or "0").strip() == "1" else 0)
        wanted[img] = mat
    mods = {k: image_of(m) for k, m in CLIENT.items()}
    for k, img in mods.items():
        wanted[img] = CLIENT[k]

    out = ROOT / "assets" / "killfeed"
    out.mkdir(parents=True, exist_ok=True)
    icons, missing = {}, []
    for img in sorted(wanted):
        data = iwd.read("images/" + img + ".iwi")
        if data is None:
            missing.append(img)
            continue
        fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
        pic = decode_surface(fmt, w, h, surfaces[0]).convert("RGBA")
        pic.save(out / (img + ".png"), "PNG", optimize=True)
        box = pic.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox() or (0, 0, w, h)
        icons[img + ".png"] = {"size": [w, h], "box": [box[0], box[1], box[2] - box[0], box[3] - box[1]]}
    for f in out.glob("*.png"):
        if f.name not in icons:
            f.unlink()
            print("removed", f.name)

    # the table in weapons.js, between its markers
    weapons = {n: "%s.png|%d|%d" % v for n, v in table.items() if v[0] + ".png" in icons}
    block = ["  const ICONS = {"]
    block += ["    %s: %s," % (json.dumps(k), json.dumps(v, separators=(", ", ": "))) for k, v in sorted(icons.items())]
    block[-1] = block[-1].rstrip(",")
    block += ["  };", "  // weapon -> 'image|killIconRatio|flipKillIcon' (the weapon files)", "  const KILL_ICON = {"]
    block += ["    %s: %s," % (json.dumps(k), json.dumps(v)) for k, v in sorted(weapons.items())]
    block[-1] = block[-1].rstrip(",")
    block += ["  };", "  // the means of death the client draws itself (CG_Obituary; DIED: anything without an icon)",
              "  const MOD_ICON = " + json.dumps({k: v + ".png" for k, v in mods.items()}, separators=(", ", ": ")) + ";"]
    p = ROOT / "js" / "c4" / "analysis" / "weapons.js"
    s = p.read_text(encoding="utf-8")
    new, n = re.subn(r"(  // <killicons>[^\n]*\n).*?(  // </killicons>)", lambda m: m.group(1) + "\n".join(block) + "\n" + m.group(2), s, flags=re.S)
    if n != 1:
        sys.exit("weapons.js: no <killicons> markers")
    p.write_text(new, encoding="utf-8", newline="\n")
    size = sum(f.stat().st_size for f in out.glob("*.png"))
    print("kill icons: %d images, %.0f KB, %d weapons%s" % (len(icons), size / 1024, len(weapons), (", missing: " + ", ".join(missing)) if missing else ""))


if __name__ == "__main__":
    main()
