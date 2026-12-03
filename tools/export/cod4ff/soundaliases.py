"""Sound alias lists (asset type 7) as a soundaliases/*.csv source file.

snd_alias_t.flags: bit 0 looping, bits 6-7 type (1 loaded, 2 streamed), bits 8-13
channel. Only channels confirmed by a source file have a name; others stay
numbers. Not stored in the fast file: the .csv name and the loadspec column,
so the caller's defaults (the sound folder, all_mp) are assumptions.
"""

from collections import Counter

from .blockwalk import resolve
from .weapons import format_float

ASSET_SOUND = 7
CHANNELS = {1: "auto", 31: "announcer"}
TYPES = {1: "loaded", 2: "streamed"}
DEFAULT_LOADSPEC = "all_mp"

COLUMNS = ("name", "file", "type", "dist_min", "dist_max", "channel", "loadspec", "startdelay", "speakermap")
# stored values that have a column of their own only if they differ from the default
OPTIONAL = (("sequence", "sequence", 0), ("vol_min", "volMin", 1.0), ("vol_max", "volMax", 1.0),
            ("pitch_min", "pitchMin", 1.0), ("pitch_max", "pitchMax", 1.0),
            ("probability", "probability", 1.0), ("lfe_percentage", "lfePercentage", 0.0),
            ("center_percentage", "centerPercentage", 0.0), ("envelop_min", "envelopMin", 0.0),
            ("envelop_max", "envelopMax", 0.0), ("envelop_percentage", "envelopPercentage", 0.0))


def _number(value):
    return format_float(value) if isinstance(value, float) else str(value)


def _row(alias):
    source = alias["file"] if isinstance(alias["file"], dict) else {}
    path = "/".join(p for p in (source.get("dir"), source.get("name")) if p)
    flags = alias["flags"]
    channel = (flags >> 8) & 63
    return {"name": alias["name"] or "", "file": path, "type": TYPES.get((flags >> 6) & 3, ""),
            "dist_min": _number(alias["distMin"]), "dist_max": _number(alias["distMax"]),
            "channel": CHANNELS.get(channel, str(channel)), "loadspec": DEFAULT_LOADSPEC,
            "startdelay": str(alias["startDelay"]) if alias["startDelay"] else "",
            "speakermap": alias["speakerMap"] or ""}


def build_sound_aliases(records, strings, slots):
    """Returns (csv name without extension, csv text, unresolved references) or None."""
    aliases = []
    missing = 0
    for rec in records:
        if rec["type"] == ASSET_SOUND:
            resolved, m = resolve(rec["aliases"], strings, slots)
            aliases += resolved
            missing += m
    if not aliases:
        return None
    folders = Counter(a["file"].get("dir") for a in aliases if isinstance(a["file"], dict))
    name = (folders.most_common(1)[0][0] or "sounds").split("/")[0] if folders else "sounds"
    optional = [(col, key, default) for col, key, default in OPTIONAL
                if any(a[key] != default for a in aliases)]
    header = list(COLUMNS) + [col for col, _, _ in optional]
    lines = [",".join(header)]
    for a in aliases:
        row = _row(a)
        lines.append(",".join([row[c] for c in COLUMNS] + [_number(a[key]) for _, key, _ in optional]))
    return name, "\n".join(lines) + "\n", missing
