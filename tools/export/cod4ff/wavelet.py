"""Wavelet-compressed IWI images (formats 6 - 10).

The game decodes them level by level from the smallest mip (KisakCOD gfx_d3d/r_image_wavelet.cpp,
Image_LoadWavelet / Wavelet_DecompressLevel): each level is the one before plus, per 2 x 2 block and
channel, three Huffman-coded coefficients of a Haar-like transform (and the block's parity bit); a level
may first add a delta to the level before. Levels of 1 pixel in width or height are stored raw.

The three Huffman decode tables (blue / red-green / alpha, 4096 entries of {short value, short bits})
are static data of the game's executable: they are read from the user's own iw3mp.exe / iw3sp.exe
(found by their first entries, checked by their SHA-1), not shipped here. A caller that wants these
images decoded calls load_tables(<game folder>) once; without the tables imageexport.iwi_surfaces and
dds.iwi_to_dds report such an image as not decodable.
"""

import hashlib
import struct
from pathlib import Path

TABLE_BYTES = 4096 * 4
_SIGNATURE = bytes.fromhex("0c000600000003000a0006000700060004000500020005000900060001000500")
_SHA1 = "b7cecea10d094132e438fafe51e33d86d850a515"       # blue, red-green, alpha as one run
_TABLES = None

# IWI format -> (channels, bytes per pixel of the decoded image, the decoded image's format name)
FORMATS = {6: (4, 4, "A8R8G8B8"), 7: (3, 4, "X8R8G8B8"), 8: (2, 2, "A8L8"), 9: (1, 1, "L8"), 10: (1, 1, "A8")}


def load_tables(game_dir):
    """Find the decode tables in the game's executables -> True when found"""
    global _TABLES
    for exe in ("iw3mp.exe", "iw3sp.exe"):
        p = Path(game_dir) / exe
        if not p.is_file():
            continue
        data = p.read_bytes()
        i = data.find(_SIGNATURE)
        while i >= 0:
            run = data[i:i + 3 * TABLE_BYTES]
            if len(run) == 3 * TABLE_BYTES and hashlib.sha1(run).hexdigest() == _SHA1:
                _TABLES = [list(struct.iter_unpack("<hh", run[k * TABLE_BYTES:(k + 1) * TABLE_BYTES])) for k in range(3)]
                return True
            i = data.find(_SIGNATURE, i + 1)
    return False


def available():
    return _TABLES is not None


class _Bits:
    """WaveletDecode's bit reader: value = the next 16 bits, LSB first"""

    def __init__(self, data, pos):
        self.data, self.pos, self.bit, self.value, self.started = data, pos, 0, 0, False

    def start(self):
        if not self.started:
            self.value = self.data[self.pos] | (self.data[self.pos + 1] << 8)
            self.pos += 2
            self.started = True

    def consume(self, n):
        d, p = self.data, self.pos
        word = d[p] | (d[p + 1] << 8) | (d[p + 2] << 16) | (d[p + 3] << 24) if p + 3 < len(d) else \
            int.from_bytes(bytes(d[p:p + 4]).ljust(4, b"\0"), "little")
        self.value = ((self.value >> n) | ((word >> self.bit) << (16 - n))) & 0xFFFF
        self.bit += n
        self.pos += self.bit >> 3
        self.bit &= 7

    def decode(self, table, bit_count, bias):
        value, bits = table[self.value & 0xFFF]
        self.consume(bits)
        if value == -32768:
            value = (self.value & ((1 << bit_count) - 1)) - bias
            self.consume(bit_count)
        return value


def _level(src, w, h, channels, bpp, rd):
    """one level (Wavelet_DecompressLevel) -> bytearray of w x h x bpp"""
    blue, red_green, alpha = _TABLES
    if w > 1 and h > 1:
        if src is None:
            raise ValueError("wavelet level without the level before")
        rd.start()
        needs_delta = rd.value & 1
        rd.consume(1)
        if needs_delta:                                         # Wavelet_AddDeltaToMipmap
            for i in range(w * h // 4):
                for c in range(channels):
                    k = i * bpp + c
                    src[k] = (src[k] + rd.decode(alpha, 9, 255)) & 0xFF
        dst = bytearray(w * h * bpp)
        stride = bpp * w
        s = 0
        for y in range(0, h, 2):
            row = y * stride
            for x in range(0, w, 2):
                o = row + x * bpp

                def block(chan, c0, c1, c2):
                    base = 2 * src[s + chan]
                    dst[o + chan] = (parity + ((c2 + c1 + c0 + base) >> 1)) & 0xFF
                    dst[o + chan + bpp] = ((c0 + base - (c2 + c1)) >> 1) & 0xFF
                    dst[o + chan + stride] = ((c1 - c2 + base - c0) >> 1) & 0xFF
                    dst[o + chan + bpp + stride] = ((base - c0 - (c1 - c2)) >> 1) & 0xFF

                if channels != 1:
                    parity = rd.value & 1
                    rd.consume(1)
                    b0, b1, b2 = rd.decode(blue, 9, 255), rd.decode(blue, 9, 255), rd.decode(blue, 9, 255)
                    block(0, b0, b1, b2)
                    if channels >= 3:
                        for chan in (1, 2):
                            parity = rd.value & 1
                            rd.consume(1)
                            block(chan, b0 + rd.decode(red_green, 10, 510), b1 + rd.decode(red_green, 10, 510),
                                  b2 + rd.decode(red_green, 10, 510))
                if channels == 3:
                    if bpp != 3:
                        for k in (o + 3, o + 3 + bpp, o + 3 + stride, o + 3 + bpp + stride):
                            dst[k] = 255
                else:
                    parity = rd.value & 1
                    rd.consume(1)
                    block(channels - 1, rd.decode(alpha, 9, 255), rd.decode(alpha, 9, 255), rd.decode(alpha, 9, 255))
                s += bpp
        return dst
    # 1 pixel wide or high: stored raw
    w, h = max(1, w), max(1, h)
    dst = bytearray(w * h * bpp)
    for i in range(w * h):
        for c in range(channels):
            dst[i * bpp + c] = rd.data[rd.pos]
            rd.pos += 1
        if bpp != channels:
            dst[i * bpp + 3] = 255
    return dst


def decode(fmt, width, height, flags, faces, data, start):
    """the largest level of a wavelet IWI (data: the file, start: after the header) -> (format name of the
    decoded pixels - "A8R8G8B8" / "X8R8G8B8" (bytes B G R A / B G R x), "A8L8", "L8", "A8" -, [bytes per face])"""
    if _TABLES is None:
        raise ValueError("the wavelet decode tables were not found (iw3mp.exe)")
    channels, bpp, name = FORMATS[fmt]
    if flags & 2:                                               # IMG_FLAG_NOMIPMAPS
        levels = 1
    else:
        levels, w, h = 1, width, height
        while w > 1 or h > 1:
            w, h = max(1, w >> 1), max(1, h >> 1)
            levels += 1
    rd = _Bits(data, start)
    prev = [None] * faces
    for mip in range(levels - 1, -1, -1):
        for f in range(faces):
            prev[f] = _level(prev[f], width >> mip, height >> mip, channels, bpp, rd)
    return name, [bytes(p) for p in prev]
