"""World weapon models for the animated players (cod4-demo) -> maps3d/_characters/weapon_*.json/.bin
+ weapons.json.

The demo names the weapon a player holds (its index in the weapon list: ak47_mp, ak47_silencer_mp ...) and the
model variant (the entity's weaponModel: Promod's camouflages); the weapon file then names the world model -
worldModel, worldModel2 .. worldModel16 (the DObj's weapDef->worldModel[weaponModel], cg_main_mp.cpp) - and the
knife the player holds during a knife melee (worldKnifeModel on tag_inhand). Read from the weapon files of the
game (main/*.iwd weapons/mp) and, for the demos of a Promod server, Promod's (cod4-promod_x/weapons/mp, read
only; --promod, viewmodels_export.promod_root). Scopes / red dots are part of the variant models or not drawn in third person.
The models are exported like the characters (characters_export.py, kind "weapon", all vertices on their own
bones in the bind pose) and attached to tag_weapon_right; a model whose bone arrays the zone shares with another
(the gold Desert Eagle, the M84 flashbang) has them by their reference (xmodel.link_shared_arrays).

    py tools/export/weapons_export.py --game "C:/Games/Call of Duty 4"   (also run by export_maps.py)
"""

import argparse
import json
from pathlib import Path

from characters_export import export_characters

VARIANTS = 16                      # worldModel .. worldModel16
# every variant (camouflages, gold) and the knife only of the weapons the sample demos use (the user's choice:
# 3.3 MB instead of 12.2 MB for all); the other weapons get their plain model, a missing variant falls back to it
DEMO_WEAPONS = {"ak47_mp", "ak47_silencer_mp", "ak74u_mp", "deserteagle_mp", "g3_mp", "g3_silencer_mp", "m1014_mp", "m40a3_mp",
                "m4_mp", "m4_silencer_mp", "remington700_mp", "usp_silencer_mp", "winchester1200_mp", "frag_grenade_mp",
                "flash_grenade_mp", "smoke_grenade_mp", "concussion_grenade_mp"}


def world_models(kv):
    """a weapon file's world models [worldModel, worldModel2 .. 16] (None where empty) and its knife"""
    models = [(kv.get("worldModel" + ("" if i == 1 else str(i))) or "").strip().lower() or None for i in range(1, VARIANTS + 1)]
    return {"models": models, "knife": (kv.get("worldKnifeModel") or "").strip().lower() or None}


def weapon_tables(game, promod_dir):
    """-> (stock {weapon: world_models}, promod {weapon: world_models} where it differs from the stock file)"""
    from viewmodels_export import weapon_files
    stock = {n: world_models(kv) for n, kv in weapon_files(game).items()}
    promod = {}
    if promod_dir and Path(promod_dir).is_dir():
        for f in sorted(Path(promod_dir).iterdir()):
            if not f.is_file():
                continue
            t = f.read_text(encoding="latin-1").split("\\")
            if not t or t[0].strip() != "WEAPONFILE":
                continue
            w = world_models(dict(zip(t[1::2], t[2::2])))
            if w != stock.get(f.name.lower()):
                promod[f.name.lower()] = w
    return stock, promod


def export_weapons(common, material_ref, out_dir, script_strings, game, promod_dir=None, force=False):
    """common: load_extra_zone(common_mp.ff); material_ref(name, record) -> material entry
    -> stats {exported, skipped, failed, missing, weapons}"""
    stock, promod = weapon_tables(game, promod_dir)
    wanted = set()
    for table in (stock, promod):
        for name, w in table.items():
            if name in DEMO_WEAPONS:
                wanted |= {m for m in w["models"] if m}
                if w["knife"]:
                    wanted.add(w["knife"])
            elif w["models"][0]:
                wanted.add(w["models"][0])
    present = [m for n, m in common["byName"].items() if n in wanted]
    missing = sorted(wanted - set(common["byName"]))
    out = Path(out_dir) / "_characters"
    select = lambda n: "weapon" if n in wanted else None
    stats = export_characters(common["zone"], script_strings, present, common["handleNames"], material_ref, out_dir, force, select=select)
    index = json.loads((out / "index.json").read_text(encoding="utf-8"))
    have = lambda m: m if m in index else None
    clean = lambda t: {n: {"models": [have(m) for m in w["models"]], "knife": have(w["knife"])}
                       for n, w in sorted(t.items()) if any(have(m) for m in w["models"])}
    tables = {"weapons": clean(stock), "promod": clean(promod)}
    # each named model's last LOD distance: beyond it the game does not draw the model (XModelGetLodForDist returns
    # -1); 0 would mean "at any distance" and is left out
    named = sorted({m for t in tables.values() for w in t.values() for m in w["models"] + [w["knife"]] if m})
    lod_dist = {m: common["byName"][m]["lods"][-1]["dist"] for m in named
                if m in common["byName"] and common["byName"][m]["lods"] and common["byName"][m]["lods"][-1]["dist"] > 0}
    (out / "weapons.json").write_text(json.dumps({
        "format": "cod4-demo-weapons/2", "source": [common["file"], "main/*.iwd weapons/mp", "promod_x-master weapons/mp"],
        "attachTo": "tag_weapon_right", "knifeTag": "tag_inhand", **tables, "lodDist": lod_dist,
        "missing": missing + sorted(set(stats["failed"])),
        "note": "weapon -> its world models by variant (worldModel .. worldModel16: the entity's weaponModel) and the knife "
                "of a knife melee (worldKnifeModel, tag_inhand); 'promod': the weapons whose Promod file names others; "
                "lodDist: model -> its last LOD's distance in units, up to which the game draws it in a player's hands"},
        indent=1), encoding="utf-8", newline="\n")
    stats["missing"] = missing
    stats["weapons"] = len(tables["weapons"])
    return stats


def main(argv=None):
    ap = argparse.ArgumentParser(description="Export the world weapon models (third person) for cod4-demo.")
    ap.add_argument("--game", required=True, help="CoD4 install folder (with zone/ and main/)")
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[2] / "maps3d"), help="output folder (default: <project>/maps3d)")
    ap.add_argument("--tex-size", type=int, default=1024, help="max edge of the colour maps in px (default 1024; normal maps 512, "
                    "specular maps 256, as export_maps.py)")
    ap.add_argument("--force", action="store_true", help="re-export models that are already exported")
    from viewmodels_export import PROMOD_HELP, promod_root, promod_weapons
    ap.add_argument("--promod", help=PROMOD_HELP)
    args = ap.parse_args(argv)
    promod_dir = promod_weapons(promod_root(args.promod))
    from game_iwd import GameIwd
    from export_maps import TextureCache, color_map_name, material_shading, material_style, open_zone
    from props_export import load_extra_zone, material_entry, set_engine_zones
    set_engine_zones(args.game)                     # material references of the models (material_entry)
    from cod4ff.zone import parse_zone
    common_ff = sorted(Path(args.game).glob("zone/*/common_mp.ff"))[0]
    common = load_extra_zone(common_ff)
    res = open_zone(common_ff)
    cmats = {}
    for m in res["info"]["extraction"]["materials"]:
        if m.get("name") and (m["name"] not in cmats or not cmats[m["name"]].get("stateBits")):
            cmats[m["name"]] = m
    textures = TextureCache(Path(args.out), args.tex_size, False)
    iwd = GameIwd(args.game)
    helpers = {"color_map_name": color_map_name, "material_style": material_style,
               "material_shading": material_shading}
    w = export_weapons(common, lambda n, rec: material_entry(n, rec, cmats, textures, iwd, helpers), args.out,
                       parse_zone(common["zone"])["scriptStrings"], args.game, promod_dir, args.force)
    textures.save()
    print("weapon models: %d weapons, %d exported, %d up to date%s" % (
        w["weapons"], len(w["exported"]), w["skipped"], (", failed: " + ", ".join("%s (%s)" % kv for kv in w["failed"].items())) if w["failed"] else ""))


if __name__ == "__main__":
    main()
