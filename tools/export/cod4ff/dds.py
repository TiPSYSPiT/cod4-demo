"""Write DDS files from embedded zone images and from .iwi files.

DDS data order: for each face (1, or 6 for cube maps): mip 0 (largest) to
the smallest mip; a volume texture stores all depth slices per mip.

Embedded zone images (GfxImageLoadDef data) are already in this order.
Verified on the reflection probe cube maps of mp_strike: read face by face,
all 6 faces are coherent pictures.

IWI version 6 (CoD4), little-endian:
    0x00  char[3]  "IWi"
    0x03  u8       version = 6
    0x04  u8       format    see IWI_FORMATS
    0x05  u8       flags     0x01 no picmip, 0x02 no mipmaps, 0x04 cube, 0x08 volume
    0x06  u16[3]   width, height, depth
    0x0C  u32[4]   file size when the 0/1/2/3 largest mips are skipped (picmip)
    0x1C  data     mips from the SMALLEST to the largest; each mip holds all
                   faces (cube) or all depth slices (volume)
"""

import struct


class ImageError(Exception):
    """The image cannot be converted."""


# Pixel formats we can write: name -> (block bytes, block size in pixels, DDS pixel format)
# DDS pixel format: (flags, fourCC, bit count, R mask, G mask, B mask, A mask)
_DDPF_FOURCC, _DDPF_RGB, _DDPF_ALPHAPIXELS, _DDPF_ALPHA, _DDPF_LUMINANCE = 0x4, 0x40, 0x1, 0x2, 0x20000
PIXEL_FORMATS = {
    "DXT1": (8, 4, (_DDPF_FOURCC, b"DXT1", 0, 0, 0, 0, 0)),
    "DXT3": (16, 4, (_DDPF_FOURCC, b"DXT3", 0, 0, 0, 0, 0)),
    "DXT5": (16, 4, (_DDPF_FOURCC, b"DXT5", 0, 0, 0, 0, 0)),
    "ATI2": (16, 4, (_DDPF_FOURCC, b"ATI2", 0, 0, 0, 0, 0)),
    "A8R8G8B8": (4, 1, (_DDPF_RGB | _DDPF_ALPHAPIXELS, b"\0\0\0\0", 32,
                        0x00FF0000, 0x0000FF00, 0x000000FF, 0xFF000000)),
    "X8R8G8B8": (4, 1, (_DDPF_RGB, b"\0\0\0\0", 32, 0x00FF0000, 0x0000FF00, 0x000000FF, 0)),
    "R8G8B8": (3, 1, (_DDPF_RGB, b"\0\0\0\0", 24, 0x00FF0000, 0x0000FF00, 0x000000FF, 0)),
    "A8L8": (2, 1, (_DDPF_LUMINANCE | _DDPF_ALPHAPIXELS, b"\0\0\0\0", 16, 0x00FF, 0, 0, 0xFF00)),
    "L8": (1, 1, (_DDPF_LUMINANCE, b"\0\0\0\0", 8, 0xFF, 0, 0, 0)),
    "A8": (1, 1, (_DDPF_ALPHA, b"\0\0\0\0", 8, 0, 0, 0, 0xFF)),
}

# IWI v6 format byte -> pixel format name (6..10 are wavelet compressed)
IWI_FORMATS = {1: "A8R8G8B8", 2: "R8G8B8", 3: "A8L8", 4: "L8", 5: "A8",
               0x0B: "DXT1", 0x0C: "DXT3", 0x0D: "DXT5", 0x0E: "ATI2"}
IWI_WAVELET_FORMATS = (6, 7, 8, 9, 10)
IWI_HEADER_SIZE = 28
IWI_FLAG_NOMIPMAPS, IWI_FLAG_CUBEMAP, IWI_FLAG_VOLMAP = 0x02, 0x04, 0x08

# D3DFORMAT of embedded images -> pixel format name
D3D_FORMATS = {21: "A8R8G8B8", 22: "X8R8G8B8", 28: "A8", 50: "L8", 51: "A8L8"}
LOAD_DEF_FLAG_NOMIPMAPS, LOAD_DEF_FLAG_CUBE, LOAD_DEF_FLAG_VOLUME = 0x02, 0x04, 0x08


def mip_count(width, height, depth=1):
    """Number of levels of a full mip chain down to 1x1x1."""
    n = 1
    while width > 1 or height > 1 or depth > 1:
        width, height, depth = max(1, width // 2), max(1, height // 2), max(1, depth // 2)
        n += 1
    return n


def level_sizes(fmt, width, height, depth, levels):
    """Bytes of one face per mip level (all depth slices included)."""
    block_bytes, block, _ = PIXEL_FORMATS[fmt]
    sizes = []
    for _ in range(levels):
        blocks = ((width + block - 1) // block) * ((height + block - 1) // block)
        sizes.append(blocks * block_bytes * depth)
        width, height, depth = max(1, width // 2), max(1, height // 2), max(1, depth // 2)
    return sizes


def build_dds(fmt, width, height, depth, levels, faces, volume, data):
    """Return the bytes of a DDS file. data must already be in DDS order."""
    block_bytes, block, pf = PIXEL_FORMATS[fmt]
    flags = 0x1 | 0x2 | 0x4 | 0x1000                     # CAPS, HEIGHT, WIDTH, PIXELFORMAT
    if block > 1:
        flags |= 0x80000                                  # LINEARSIZE
        pitch = ((width + 3) // 4) * ((height + 3) // 4) * block_bytes
    else:
        flags |= 0x8                                      # PITCH
        pitch = width * block_bytes
    caps, caps2 = 0x1000, 0                               # TEXTURE
    if levels > 1:
        flags |= 0x20000                                  # MIPMAPCOUNT
        caps |= 0x8 | 0x400000                            # COMPLEX, MIPMAP
    if faces == 6:
        caps |= 0x8
        caps2 |= 0x200 | 0xFC00                           # CUBEMAP + all six faces
    if volume:
        flags |= 0x800000                                 # DEPTH
        caps |= 0x8
        caps2 |= 0x200000                                 # VOLUME
    header = struct.pack("<4s7I44x", b"DDS ", 124, flags, height, width, pitch,
                         depth if volume else 0, levels)
    header += struct.pack("<2I4s5I", 32, pf[0], pf[1], *pf[2:])
    header += struct.pack("<4I4x", caps, caps2, 0, 0)
    return header + bytes(data)


def zone_image_to_dds(image, zone):
    """Convert an image with embedded pixels (GfxImageLoadDef data) to DDS."""
    load_def = image["loadDef"]
    fmt = D3D_FORMATS.get(load_def["format"])
    if fmt is None:
        code = load_def["format"].to_bytes(4, "little")
        fmt = code.decode("latin-1") if code in (b"DXT1", b"DXT3", b"DXT5") else None
    if fmt is None:
        raise ImageError("unsupported D3D format %d" % load_def["format"])
    faces = 6 if image["mapType"] == 5 else 1
    volume = image["mapType"] == 4
    depth = image["depth"] if volume else 1
    size = load_def["resourceSize"]
    # levelCount 0 means "full chain"; the no-mipmaps flag means one level
    candidates = [load_def["levelCount"]] if load_def["levelCount"] else []
    candidates += [1 if load_def["flags"] & LOAD_DEF_FLAG_NOMIPMAPS
                   else mip_count(image["width"], image["height"], depth)]
    for levels in candidates:
        if sum(level_sizes(fmt, image["width"], image["height"], depth, levels)) * faces == size:
            start = load_def["dataOffset"]
            return build_dds(fmt, image["width"], image["height"], depth, levels, faces, volume,
                             zone[start:start + size])
    raise ImageError("embedded data size %d does not match %s %dx%d" % (
        size, fmt, image["width"], image["height"]))


def read_iwi_header(data):
    if len(data) < IWI_HEADER_SIZE or data[:3] != b"IWi":
        raise ImageError("not an IWI file")
    if data[3] != 6:
        raise ImageError("IWI version %d is not CoD4 (6)" % data[3])
    fmt, flags = data[4], data[5]
    width, height, depth = struct.unpack_from("<3H", data, 6)
    return {"format": fmt, "flags": flags, "width": width, "height": height, "depth": depth}


def iwi_to_dds(data):
    """Convert a CoD4 .iwi (version 6) file to DDS. Returns (dds bytes, header dict)."""
    h = read_iwi_header(data)
    if h["format"] in IWI_WAVELET_FORMATS:
        # decoded like the game does (wavelet.py): the DDS holds the largest level, uncompressed
        from . import wavelet
        if not wavelet.available():
            raise ImageError("wavelet-compressed IWI (format %d) cannot be decoded (no iw3mp.exe tables)" % h["format"])
        faces = 6 if h["flags"] & IWI_FLAG_CUBEMAP else 1
        try:
            fmt, surfaces = wavelet.decode(h["format"], h["width"], h["height"], h["flags"], faces, data, IWI_HEADER_SIZE)
        except (ValueError, IndexError) as err:
            raise ImageError("wavelet-compressed IWI (format %d): %s" % (h["format"], err))
        return build_dds(fmt, h["width"], h["height"], 1, 1, faces, False, b"".join(surfaces)), h
    fmt = IWI_FORMATS.get(h["format"])
    if fmt is None:
        raise ImageError("unknown IWI format %d" % h["format"])
    faces = 6 if h["flags"] & IWI_FLAG_CUBEMAP else 1
    volume = bool(h["flags"] & IWI_FLAG_VOLMAP)
    depth = h["depth"] if volume else 1
    levels = 1 if h["flags"] & IWI_FLAG_NOMIPMAPS else mip_count(h["width"], h["height"], depth)
    sizes = level_sizes(fmt, h["width"], h["height"], depth, levels)
    if IWI_HEADER_SIZE + sum(sizes) * faces != len(data):
        raise ImageError("IWI size %d does not match %s %dx%d" % (
            len(data), fmt, h["width"], h["height"]))

    # Split the file (smallest mip first, all faces per mip) into [level][face] ...
    parts = [[None] * faces for _ in range(levels)]
    pos = IWI_HEADER_SIZE
    for level in reversed(range(levels)):
        for face in range(faces):
            parts[level][face] = data[pos:pos + sizes[level]]
            pos += sizes[level]
    # ... and join them face by face, largest mip first, as DDS wants it.
    ordered = b"".join(parts[level][face] for face in range(faces) for level in range(levels))
    return build_dds(fmt, h["width"], h["height"], depth, levels, faces, volume, ordered), h
