"""The light grid of a map (GfxWorld.lightGrid) for the 3D view (cod4-demo): the game's model
lighting.

Layout (KisakCOD gfx_d3d/r_gfx.h, rb_light.cpp R_GetLightGridSampleEntryQuad / R_LightGridLookup):
    grid points every 32 units in x / y and 64 in z; point = (floor(coord) + 0x20000) >> 5 (z: >> 6)
    GfxLightGrid (56 bytes): hasLightRegions, sunPrimaryLightIndex, u16 mins[3], maxs[3], rowAxis,
        colAxis, rowDataStart (u16 per row: 4-byte offset into rawRowData, 0xFFFF = empty), rawRowData,
        entries (4 bytes: u16 colorsIndex, u8 primaryLightIndex, u8 needsTrace), colors (168 bytes:
        rgb[56][3])
    a row (GfxLightGridRow, 12 bytes: u16 colStart, colCount, zStart, zCount, u32 firstEntry) is
        followed by run-length blocks: u8 columns, u8 zCount (0 = an empty run of 2 bytes), then
        baseZ (u8, or u16 when the row's zCount > 255); each column of a run holds zCount entries
        from baseZ on.
    The 56 colours of an entry are the surface texels of a 4 x 4 x 4 cube (64 - 8 inner) that the
    model shader looks up with the vertex normal (R_SetLightGridColors writes them into a 3D block):
    slice 0 = colours 0-15, slice 1 = 16-27 (the ring), slice 2 = 28-39 (the ring), slice 3 = 40-55.
    primaryLightIndex: the primary light that reaches the point (the sun is sunPrimaryLightIndex,
    0 = none). The sun is not in the colours: the shader adds it with the sun's direction.
"""

import struct

# (slice, row, col) of each of the 56 colours in the 4 x 4 x 4 block (R_SetLightGridColors)
CUBE_POS = []
for k in range(16):
    CUBE_POS.append((0, k // 4, k % 4))
_RING = [(0, 0), (0, 1), (0, 2), (0, 3), (1, 0), (1, 3), (2, 0), (2, 3), (3, 0), (3, 1), (3, 2), (3, 3)]
for sl in (1, 2):
    for r, c in _RING:
        CUBE_POS.append((sl, r, c))
for k in range(16):
    CUBE_POS.append((3, k // 4, k % 4))
assert len(CUBE_POS) == 56


def decode(zone, lg):
    """-> dict {mins, maxs, rowAxis, colAxis, sunIndex, points: {(x, y, z): entry index}}"""
    mins, maxs, ra, ca = lg["mins"], lg["maxs"], lg["rowAxis"], lg["colAxis"]
    rows = maxs[ra] - mins[ra] + 1
    starts = struct.unpack_from("<%dH" % rows, zone, lg["rowDataStart"])
    raw = lg["rawRowData"]
    points = {}
    for ri, st in enumerate(starts):
        if st == 0xFFFF:
            continue
        p = raw + 4 * st
        col_start, col_count, z_start, z_count, first = struct.unpack_from("<4HI", zone, p)
        wide = z_count > 255
        q = p + 12
        col = 0
        entry = first
        while col < col_count:
            n, zc = zone[q], zone[q + 1]
            if zc == 0:
                q += 2
                col += n
                continue
            base = zone[q + 2] + ((zone[q + 3] << 8) if wide else 0)
            q += 4 if wide else 3
            for c in range(n):
                for k in range(zc):
                    pos = [0, 0, 0]
                    pos[ra] = mins[ra] + ri
                    pos[ca] = col_start + col + c
                    pos[2] = z_start + base + k
                    points[tuple(pos)] = entry + c * zc + k
            entry += n * zc
            col += n
    return {"mins": mins, "maxs": maxs, "rowAxis": ra, "colAxis": ca, "sunIndex": lg["sunPrimaryLightIndex"],
            "points": points}


def entry(zone, lg, i):
    """(colorsIndex, primaryLightIndex, needsTrace)"""
    return struct.unpack_from("<HBB", zone, lg["entries"] + 4 * i)


def colors(zone, lg, ci):
    """the 56 rgb colours of colour set ci"""
    b = zone[lg["colors"] + 168 * ci: lg["colors"] + 168 * (ci + 1)]
    return [(b[3 * k], b[3 * k + 1], b[3 * k + 2]) for k in range(56)]


# the six faces of the cube: +X, -X, +Y, -Y, +Z, -Z - axes measured against the maps' sun and sky:
# slice = z (slice 3 = up, brighter on every map), row = y, column = x, index 3 = the positive side
FACES = [(2, 3), (2, 0), (1, 3), (1, 0), (0, 3), (0, 0)]   # (axis in (slice, row, col), index)


def ambient_cube(cols):
    """the 56 colours -> 6 face colours (+X, -X, +Y, -Y, +Z, -Z), each the mean of its 16 texels"""
    out = []
    for axis, idx in FACES:
        sel = [c for k, c in enumerate(cols) if CUBE_POS[k][axis] == idx]
        out.append(tuple(int(round(sum(c[j] for c in sel) / len(sel))) for j in range(3)))
    return out


def export(zone, lg, colors_path=None):
    """-> (bytes, meta) of maps3d/<map>/lightgrid.bin (format 2):
        columns  u16 x, u16 y, u16 z0, u16 count, u32 first point  (12 bytes, sorted by x, y)
        points   u16 palette index, u8 primary light index (the light that reaches the point: the
                 sun = meta.sunIndex, a lamp, 0 = none), u8 needsTrace (bit = the game's corner
                 index: bit 0 z, bit 1 column axis, bit 2 row axis)  (4 bytes)
        palette  u8 rgb x 6 faces (+X, -X, +Y, -Y, +Z, -Z)  (18 bytes; the six faces of the cube)
    colors_path: also write the full 56 colours of each palette entry as a lossless WebP image
    (56 x palette, RGB, a row per entry, the game's colour order) - the model shaders' 4 x 4 x 4 block.
    Grid point coordinates: x = (floor(wx) + 0x20000) >> 5, y likewise, z = (floor(wz) + 0x20000) >> 6."""
    d = decode(zone, lg)
    cols = {}
    for (x, y, z), e in d["points"].items():
        cols.setdefault((x, y), []).append((z, e))
    col_bytes, pt_bytes = bytearray(), bytearray()
    # colour sets 0 and 1 are the game's defaults where the grid has no point (R_ExtrapolateLightingAtPoint:
    # below a column 0, else 1 - with full sun): always palette entries 0 and 1
    used = {0: 0, 1: 1} if lg["colorCount"] > 1 else {}
    n_points = 0
    for (x, y) in sorted(cols):
        lst = sorted(cols[(x, y)])
        z0 = lst[0][0]
        # a column is contiguous in z (one run of the row); fill gaps with "no point" defensively
        count = lst[-1][0] - z0 + 1
        col_bytes += struct.pack("<4HI", x, y, z0, count, n_points)
        byz = dict(lst)
        for z in range(z0, z0 + count):
            e = byz.get(z)
            if e is None:
                pt_bytes += struct.pack("<HBB", 0xFFFF, 0, 0)
            else:
                ci, prim, _trace = entry(zone, lg, e)
                pi = used.setdefault(ci, len(used))
                pt_bytes += struct.pack("<HBB", pi, prim, _trace)
            n_points += 1
    pal = bytearray()
    full = bytearray()
    for ci in sorted(used, key=used.get):
        set56 = colors(zone, lg, ci)
        for rgb in ambient_cube(set56):
            pal += bytes(rgb)
        for rgb in set56:
            full += bytes(rgb)
    colors_meta = None
    if colors_path is not None:
        # WebP images are at most 16383 pixels high: PER_ROW palette entries side by side
        from PIL import Image
        per_row = 4
        rows = (len(used) + per_row - 1) // per_row
        full += bytes(168 * (rows * per_row - len(used)))
        img = Image.new("RGB", (56 * per_row, rows))
        for k in range(per_row):        # entry e -> row e // per_row, columns (e % per_row) x 56
            img.paste(Image.frombytes("RGB", (56, rows), b"".join(
                bytes(full[168 * (r * per_row + k):168 * (r * per_row + k + 1)]) for r in range(rows))), (56 * k, 0))
        img.save(colors_path, "WEBP", lossless=True, quality=100, method=6)
        colors_meta = {"file": colors_path.name, "perRow": per_row, "rows": rows, "entries": len(used),
                       "layout": "palette entry e: row e / perRow, x = (e % perRow) x 56; 56 colours, the 4 x 4 x 4 "
                                 "block's shell in the game's order (R_SetLightGridColors)"}
    blob = bytes(col_bytes) + bytes(pt_bytes) + bytes(pal)
    meta = {"file": "lightgrid.bin", "format": 2, "sunIndex": d["sunIndex"], "colors": colors_meta,
            "columns": len(cols), "points": n_points, "palette": len(used),
            "sections": {"columns": 0, "points": len(col_bytes), "palette": len(col_bytes) + len(pt_bytes)},
            "cell": [32, 32, 64], "offset": 0x20000, "rowAxis": d["rowAxis"], "colAxis": d["colAxis"],
            "defaults": "palette 0 below the grid, 1 elsewhere (with the sun)",
            "note": "the game's light grid (model lighting): ambient cube per grid point + sun visibility"}
    return blob, meta
