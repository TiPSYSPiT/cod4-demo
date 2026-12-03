"""Builds the info.json document.

Do not put anything machine-specific (absolute paths, timestamps) in here:
the same fast file must give the same document on every machine and run.
"""

from . import TOOL_NAME, TOOL_VERSION
from .assettypes import asset_type_name
from .fastfile import FF_HEADER_SIZE

INFO_FORMAT_VERSION = 2      # 2: without scanHits, linkedAssets, references.chains / calibratedChains / emptyStringInferred


def count_assets_by_type(assets):
    """Return {typeName: count}, ordered by numeric type id."""
    counts = {}
    for a in assets:
        counts[a["type"]] = counts.get(a["type"], 0) + 1
    return {asset_type_name(t): counts[t] for t in sorted(counts)}


def build_info(file_name, file_size, ff_header, zone_size, zone, extraction):
    """Assemble the info.json dict from the parse results."""
    assets = zone["assets"]
    return {
        "infoFormat": INFO_FORMAT_VERSION,
        "tool": {"name": TOOL_NAME, "version": TOOL_VERSION},
        "file": {
            "name": file_name,
            "size": file_size,
        },
        "fastFile": {
            "magic": ff_header["magic"],
            "version": ff_header["version"],
            "zlibHeader": ff_header["zlibHeader"],
            "compressedSize": file_size - FF_HEADER_SIZE,
            "zoneSize": zone_size,
        },
        "zoneHeader": zone["header"],
        "scriptStrings": {
            "count": len(zone["scriptStrings"]),
            "strings": zone["scriptStrings"],
        },
        "assets": {
            "count": len(assets),
            "dataOffset": zone["dataOffset"],
            "byType": count_assets_by_type(assets),
            "list": assets,
        },
        "extraction": {
            "count": len(extraction["extracted"]),
            "byType": _count_by_key(extraction["extracted"], "type"),
            "fileCount": len(extraction["files"]),
            "sequential": extraction["sequential"],
            "references": extraction["references"],
            "coverage": extraction["coverage"],
            "assetCoverage": extraction["assetCoverage"],
            "assets": extraction["extracted"],
            "imageStats": extraction["imageStats"],
            "images": extraction["images"],
            "materials": extraction["materials"],
            "weaponStats": extraction["weaponStats"],
            "weapons": extraction["weapons"],
            "menuStats": extraction["menuStats"],
            "menus": extraction["menus"],
        },
        "warnings": zone["warnings"],
    }


def _count_by_key(items, key):
    counts = {}
    for item in items:
        counts[item[key]] = counts.get(item[key], 0) + 1
    return counts
