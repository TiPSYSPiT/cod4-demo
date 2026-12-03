"""IW3 (CoD4 PC) enums: asset types and zone memory blocks."""

# XAssetType, IW3 PC. The index in this list is the numeric type id stored in
# the zone's asset list. Verified against mp_strike.ff (type 4 = Material with
# an inline GfxImage, type 5 = 148-byte MaterialTechniqueSet).
ASSET_TYPE_NAMES = [
    "xmodelpieces",       # 0
    "physpreset",         # 1
    "xanimparts",         # 2
    "xmodel",             # 3
    "material",           # 4
    "techniqueset",       # 5
    "image",              # 6
    "sound",              # 7
    "sndcurve",           # 8
    "loaded_sound",       # 9
    "clipmap",            # 10
    "clipmap_pvs",        # 11  (the MP/SP map collision data; contains map_ents inline)
    "comworld",           # 12
    "gameworld_sp",       # 13
    "gameworld_mp",       # 14
    "map_ents",           # 15  (normally not a separate asset in IW3 zones)
    "gfxworld",           # 16
    "lightdef",           # 17
    "ui_map",             # 18
    "font",               # 19
    "menulist",           # 20
    "menu",               # 21
    "localize_entry",     # 22
    "weapon",             # 23
    "snddriver_globals",  # 24
    "fx",                 # 25
    "impactfx",           # 26
    "aitype",             # 27
    "mptype",             # 28
    "character",          # 29
    "xmodelalias",        # 30
    "rawfile",            # 31
    "stringtable",        # 32
]


def asset_type_name(type_id):
    """Return the readable name of an asset type id ("unknown_<n>" if out of range)."""
    if 0 <= type_id < len(ASSET_TYPE_NAMES):
        return ASSET_TYPE_NAMES[type_id]
    return "unknown_%d" % type_id


# XFILE_BLOCK_*, IW3 PC. The zone header stores one size per block; the game
# allocates these memory blocks and streams the asset data into them.
XFILE_BLOCK_NAMES = [
    "temp",              # 0  freed after loading
    "runtime",           # 1
    "large_runtime",     # 2
    "physical_runtime",  # 3
    "virtual",           # 4  most asset structs live here
    "large",             # 5
    "physical",          # 6
    "vertex",            # 7  vertex buffers
    "index",             # 8  index buffers
]
