"""The small asset types of the sequential parser: Font, GfxLightDef, FxImpactTable, SndCurve.

Each reader starts at the asset's struct, reads everything it points to in
the order the game's loader does (KisakCOD database/db_load.cpp) and returns
a record with the allocations of the stream walker (blockwalk.py), so the
sequential parser can step over the asset to the next entry of the list.

Font_s, 24 bytes (gfx_d3d/r_font.h)                       Load_Font, db_load.cpp:7068
    0x00  ptr   fontName
    0x04  int   pixelHeight, glyphCount
    0x0C  ptr   material, glowMaterial       Material handles (Load_MaterialHandle :2635)
    0x14  ptr   glyphs                       Glyph[glyphCount], 24 bytes each (r_font.h:5)
    -> fontName\\0, the two materials, the glyphs (4-byte aligned)
    The struct is in the temp block (Load_FontHandle :7094).

GfxLightDef, 16 bytes (gfx_d3d/r_gfx.h:462)                Load_GfxLightDef, db_load.cpp:2769
    0x00  ptr   name
    0x04  GfxLightImage attenuation {ptr image; u8 samplerState (+3)}
    0x0C  int   lmapLookupStart
    -> name\\0, then the image (Load_GfxImagePtr :2149)
    The struct is in the temp block (Load_GfxLightDefPtr :2780).

FxImpactTable, 8 bytes (gfx_d3d/fxprimitives.h:475)        Load_FxImpactTable, db_load.cpp:5491
    0x00  ptr   name
    0x04  ptr   table                        FxImpactEntry[12], 132 bytes each:
                                             FxEffectDef *nonflesh[29], *flesh[4]
    -> name\\0, the table (4-byte aligned), then entry by entry every effect
       handle in field order (Load_FxImpactEntry :5467, Load_FxEffectDefHandle :3777)
    The struct is in the temp block (Load_FxImpactTablePtr :5506).

SndCurve, 72 bytes: see sounds.py (read_snd_curve).
"""

import re
import struct

from .assets import AssetParseError
from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL
from .images import read_gfx_image
from .xmodelstream import AssetWalk
from .zone import PTR_INSERT, PTR_NULL

ASSET_SND_CURVE = 8
ASSET_LIGHT_DEF = 17
ASSET_FONT = 19
ASSET_IMPACT_FX = 26
FONT_SIZE = 24
GLYPH_SIZE = 24
LIGHT_DEF_SIZE = 16
IMPACT_TABLE_SIZE = 8
IMPACT_ENTRY_SIZE = 132         # 33 effect handles
IMPACT_ENTRY_COUNT = 12
MAX_GLYPHS = 65536

_NAME_RE = re.compile(r"^[\x21-\x7e][\x20-\x7e]*$")


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def _finish(w, rec):
    rec.update(allocs=w.allocs, stringRefs=w.refs, materials=w.materials, dataRefs=w.data_refs,
               assetRefs=w.asset_refs)
    return rec


def _name(w, ptr, what):
    """An asset's name: text, or None with the reference recorded (a string stored before)."""
    if ptr in (PTR_NULL, PTR_INSERT):
        raise AssetParseError("Not a %s (name pointer)" % what)
    name = w.string(ptr)
    if name is not None and not _NAME_RE.match(name):
        raise AssetParseError("Implausible %s name %r" % (what, name[:64]))
    return name, (ptr if name is None else None)


def read_font_asset(r):
    """A top-level Font (asset type 19) for the sequential parser."""
    zone, start = r.data, r.pos
    if start + FONT_SIZE > len(zone):
        raise AssetParseError("Font exceeds the zone")
    name_ptr, pixel_height, glyph_count, material, glow, glyphs = struct.unpack_from("<I2i3I", zone, start)
    if not 0 < pixel_height < 1024 or not 0 <= glyph_count <= MAX_GLYPHS:
        raise AssetParseError("Not a Font")
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    w.struct(FONT_SIZE, ASSET_FONT)
    w.push(BLOCK_VIRTUAL)
    name, name_ref = _name(w, name_ptr, "font")
    w.material(material, start + 12)
    w.material(glow, start + 16)
    glyphs_at = w.array(glyphs, glyph_count, GLYPH_SIZE)
    w.pop()
    w.pop()
    r.pos = w.r.pos
    return _finish(w, {"type": ASSET_FONT, "typeName": "font", "name": name, "nameRef": name_ref,
                       "offset": start, "end": r.pos, "pixelHeight": pixel_height,
                       "glyphCount": glyph_count, "glyphsAt": glyphs_at,
                       "material": w.inline_materials.get(start + 12),
                       "glowMaterial": w.inline_materials.get(start + 16)})


def read_image_asset(r):
    """A top-level GfxImage (asset type 6) for the sequential parser (Load_GfxImagePtr,
    db_load.cpp:2149; the reader is images.read_gfx_image)."""
    return read_gfx_image(r)


def read_lightdef_asset(r):
    """A top-level GfxLightDef (asset type 17) for the sequential parser."""
    zone, start = r.data, r.pos
    if start + LIGHT_DEF_SIZE > len(zone):
        raise AssetParseError("GfxLightDef exceeds the zone")
    name_ptr, image_ptr, sampler, lookup_start = struct.unpack_from("<IIB3xi", zone, start)
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    w.struct(LIGHT_DEF_SIZE, ASSET_LIGHT_DEF)
    w.push(BLOCK_VIRTUAL)
    name, name_ref = _name(w, name_ptr, "lightdef")
    image = w.image_asset(image_ptr)
    w.pop()
    w.pop()
    r.pos = w.r.pos
    return _finish(w, {"type": ASSET_LIGHT_DEF, "typeName": "lightdef", "name": name, "nameRef": name_ref,
                       "offset": start, "end": r.pos, "image": image and image.get("name"),
                       "samplerState": sampler, "lmapLookupStart": lookup_start})


def read_impactfx_asset(r):
    """A top-level FxImpactTable (asset type 26) for the sequential parser."""
    zone, start = r.data, r.pos
    if start + IMPACT_TABLE_SIZE > len(zone):
        raise AssetParseError("FxImpactTable exceeds the zone")
    name_ptr, table_ptr = struct.unpack_from("<2I", zone, start)
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    w.struct(IMPACT_TABLE_SIZE, ASSET_IMPACT_FX)
    w.push(BLOCK_VIRTUAL)
    name, name_ref = _name(w, name_ptr, "impactfx")
    table = w.array(table_ptr, IMPACT_ENTRY_COUNT, IMPACT_ENTRY_SIZE)
    effects = []
    if table is not None:
        for i in range(IMPACT_ENTRY_COUNT * IMPACT_ENTRY_SIZE // 4):
            field = table + 4 * i
            effects.append(w.fx(_u32(zone, field), field))
    w.pop()
    w.pop()
    r.pos = w.r.pos
    return _finish(w, {"type": ASSET_IMPACT_FX, "typeName": "impactfx", "name": name, "nameRef": name_ref,
                       "offset": start, "end": r.pos, "effects": effects})


def read_sndcurve_asset(r):
    """A top-level SndCurve (asset type 8) for the sequential parser (Load_SndCurvePtr,
    db_load.cpp:1603; the reader is sounds.read_snd_curve)."""
    from .blockwalk import BlockWalker
    from .sounds import read_snd_curve
    start = r.pos
    w = BlockWalker(r)
    knots = []
    name = read_snd_curve(w, knots)
    if not isinstance(name, str) or not _NAME_RE.match(name):
        raise AssetParseError("Implausible SndCurve name")
    return {"type": ASSET_SND_CURVE, "typeName": "sndcurve", "name": name, "offset": start, "end": r.pos,
            "knots": knots, "allocs": w.allocs, "stringRefs": w.refs}
