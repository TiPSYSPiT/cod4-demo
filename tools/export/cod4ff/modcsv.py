"""mod.csv: the linker's zone source list, rebuilt from a fast file's asset list.

The linker writes the assets in the order of mod.csv, each one after the
assets it depends on. So walking the asset list and leaving out what is only
a dependency (techniquesets, materials, images) gives the original order.

Lost in the fast file: comments, the case of file names (the asset list keeps
what the first use spelled), and how a sound alias file was named and loaded
(see soundaliases.py: "sound,<name>,,all_mp" is an assumption).
"""

# asset type -> mod.csv keyword; other types are dependencies of these
KEYWORDS = {"rawfile": "rawfile", "stringtable": "stringtable", "menulist": "menufile", "xmodel": "xmodel",
            "fx": "fx", "weapon": "weapon", "xanim": "xanim", "impactfx": "impactfx", "font": "font"}


def _name(entry):
    return (entry.get("name") or "").lstrip(",")


def build_mod_csv(assets, zone_name, sound_file=None):
    """mod.csv text for the asset list. sound_file: name of the sound alias file, or None.

    Returns (text, problems): problems lists the asset list entries without a name.
    """
    lines = []
    problems = []
    previous = None
    localize = set()
    for a in assets:
        kind = a["typeName"]
        name = _name(a)
        if kind == "localize_entry":
            prefix = name.split("_", 1)[0].lower()
            if prefix in localize:
                continue
            localize.add(prefix)
            keyword, line = "localize", "localize,%s" % prefix
        elif kind == "sound":
            if not sound_file or "sound" == previous:
                continue
            keyword, line = "sound", "sound,%s,,all_mp" % sound_file
        elif kind in KEYWORDS:
            if kind == "rawfile" and name == zone_name:     # the end-of-zone marker
                continue
            if not name:
                problems.append("asset #%d (%s) has no name" % (a["index"], kind))
                continue
            if a.get("name", "").startswith(","):           # placeholder of another zone
                continue
            keyword, line = KEYWORDS[kind], "%s,%s" % (KEYWORDS[kind], name)
        else:
            continue
        if previous is not None and keyword != previous:
            lines.append("")
        lines.append(line)
        previous = keyword
    return "\n".join(lines) + "\n", problems
