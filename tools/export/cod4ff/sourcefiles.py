"""Source files of a mod: what a mod's source tree holds beyond the plain assets.

build_source_files() turns a parsed fast file into the files that were the
linker's input, as far as they can be recovered. Each returned file says how
it was made:

    decompiled     rebuilt from compiled data without assumptions
    reconstructed  also contains values the fast file does not store
                   (file names, defaults); "assumptions" lists them

Options of extract.py: --str, --modcsv, --menu-files, --soundaliases,
--materials, --efx, or --source-tree for all of them.
"""

import re
from collections import defaultdict

from .fxwriter import build_effects
from .materials import build_materials, materials_json
from .menu_layout import STOCK_MENU_FILES
from .menu_writer import build_menu_output
from .modcsv import build_mod_csv
from .soundaliases import build_sound_aliases

PARTS = ("str", "modcsv", "menus", "soundaliases", "materials", "efx")
ASSET_MENULIST, ASSET_MENU = 20, 21


def localize_to_str(text, language="LANG_ENGLISH"):
    """localize.txt lines (KEY = "value") -> {file name: (.str text, [keys])}, one file per key prefix."""
    groups = defaultdict(list)
    for line in text.splitlines():
        m = re.match(r'^(\S+) = "(.*)"$', line)
        if m:
            groups[m.group(1).partition("_")[0].lower()].append((m.group(1), m.group(2)))
    files = {}
    for prefix, items in groups.items():
        lines = ['VERSION\t\t\t\t"1"', 'CONFIG\t\t\t\t"C:\\trees\\cod3\\cod3\\bin\\StringEd.cfg"', 'FILENOTES\t\t\t""', ""]
        for key, value in items:
            lines += ["REFERENCE\t\t\t%s" % key.partition("_")[2], '%s\t\t"%s"' % (language, value), ""]
        files[prefix + ".str"] = ("\n".join(lines + ["ENDMARKER"]), [k for k, _ in items])
    return files


def _file(path, data, asset_type, method, assumptions=(), **extra):
    if isinstance(data, str):
        data = data.encode("cp1252", errors="replace")
    return {"path": path, "data": data, "assetType": asset_type, "method": method,
            "assumptions": list(assumptions), **extra}


def build_source_files(parsed, zone_name, parts=PARTS):
    """Returns (files, notes): files as described above, notes = {part: details}."""
    zone, assets, strings, slots = parsed["zone"], parsed["assets"], parsed["strings"], parsed["slots"]
    files, notes = [], {}
    sound = build_sound_aliases(parsed["records"], strings, slots)

    if "str" in parts:
        raw = next((f["data"] for f in parsed["files"] if f["path"] == "localize.txt"), None)
        if raw is not None:
            for name, (text, keys) in localize_to_str(raw.decode("utf-8")).items():
                files.append(_file("english/localizedstrings/" + name, text, "localize_entry", "reconstructed",
                                   ["language LANG_ENGLISH", "file name from the key prefix"], keys=keys))
    if "modcsv" in parts:
        text, problems = build_mod_csv(assets, zone_name, sound[0] if sound else None)
        files.append(_file("mod.csv", text, "mod.csv", "reconstructed",
                           ["order from the asset list", "sound line uses the assumed file name and all_mp"]))
        notes["modcsv"] = problems
    if "menus" in parts:
        records = [r for r in parsed["records"] if r["type"] in (ASSET_MENULIST, ASSET_MENU)]
        infos, menu_files, stats = build_menu_output(records, strings, slots, "ui_mp", source_style=True)
        stock = {"ui_mp/" + name for name in STOCK_MENU_FILES}
        for f in menu_files:
            path = f["path"][len("raw/"):]
            if path.endswith(".txt"):
                files.append(_file(path, f["data"], "menulist", "reconstructed", ["stock menu file names"]))
            elif not f["data"]:
                files.append(_file(path, f["data"], "menulist", "reconstructed", ["menu list without menus"]))
            elif path in stock:
                files.append(_file(path, f["data"], "menu", "reconstructed", ["stock menu file name and grouping"]))
            else:
                files.append(_file(path, f["data"], "menu", "decompiled"))
        notes["menus"] = stats
    if "soundaliases" in parts and sound:
        name, text, missing = sound
        files.append(_file("soundaliases/%s.csv" % name, text, "sound", "reconstructed",
                           ["file name from the sound folder", "loadspec all_mp"]))
        notes["soundaliases"] = {"unresolvedRefs": missing}
    if "materials" in parts:
        materials, stats = build_materials(zone, parsed["records"], strings, slots)
        files.append(_file("materials.json", materials_json(materials), "material", "decompiled"))
        notes["materials"] = stats
    if "efx" in parts:
        effects, skipped = build_effects(zone, assets, parsed["records"])
        for path, text in effects.items():
            files.append(_file(path, text, "fx", "reconstructed",
                               ["element name, editor flags and unused graph curves are editor defaults"]))
        notes["efx"] = {"written": len(effects), "notWritten": skipped}
    return files, notes
