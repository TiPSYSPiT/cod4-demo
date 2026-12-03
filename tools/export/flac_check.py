"""A FLAC decoder that checks what flac.py wrote: the sound export decodes every FLAC file with it before the file
is kept and compares the samples with the source PCM, bit for bit. Written from the format's description (RFC 9639)
and on purpose without anything of flac.py - not its tables, not its bit packing - so that an error of the encoder
is not repeated here. It checks what a strict decoder checks: the stream marker, STREAMINFO, every frame's sync
code, header CRC-8, frame number, reserved bits, padding and CRC-16, the sample count and the MD5 of the samples.

    py tools/export/flac_check.py file.flac [...]        prints rate, channels, samples of each file (exit 1 on an error)
"""
import hashlib
import sys


class FlacError(Exception):
    pass


def _crc(data, width, poly):
    """the CRC of the bytes, bit by bit (most significant bit first, start value 0)"""
    reg, top, mask = 0, 1 << (width - 1), (1 << width) - 1
    for byte in data:
        reg ^= byte << (width - 8)
        for _ in range(8):
            reg = ((reg << 1) ^ poly) & mask if reg & top else (reg << 1) & mask
    return reg


_CRC16_ROWS = None


def _crc16(data):
    """CRC-16 (x^16 + x^15 + x^2 + 1) of a frame; byte-wise with the rows the bit-wise routine gives"""
    global _CRC16_ROWS
    if _CRC16_ROWS is None:
        _CRC16_ROWS = [_crc(bytes([i]), 16, 0x8005) for i in range(256)]
    rows, reg = _CRC16_ROWS, 0
    for byte in data:
        reg = ((reg & 0xFF) << 8) ^ rows[(reg >> 8) ^ byte]
    return reg


class _Bits:
    """the bits of a byte string as text ('0' / '1'): the unary codes are found with str.index"""

    def __init__(self, data):
        self.s = bin(int.from_bytes(b"\x01" + data, "big"))[3:]
        self.p = 0

    def u(self, n):
        if n == 0:
            return 0
        p = self.p
        if p + n > len(self.s):
            raise FlacError("the frame ends inside a value")
        self.p = p + n
        return int(self.s[p:p + n], 2)

    def i(self, n):
        v = self.u(n)
        return v - (1 << n) if n and v >> (n - 1) else v

    def unary(self):
        try:
            q = self.s.index("1", self.p)
        except ValueError:
            raise FlacError("the frame ends inside a unary code") from None
        n = q - self.p
        self.p = q + 1
        return n


def _residual(b, n, order):
    method = b.u(2)
    if method > 1:
        raise FlacError("reserved residual coding method")
    pbits, escape = (4, 15) if method == 0 else (5, 31)
    po = b.u(4)
    if n % (1 << po):
        raise FlacError("the block size is not a multiple of the partition count")
    size = n >> po
    out = []
    s = b.s
    for part in range(1 << po):
        cnt = size - order if part == 0 else size
        if cnt < 0:
            raise FlacError("a partition shorter than the predictor order")
        k = b.u(pbits)
        if k == escape:
            raw = b.u(5)
            out.extend(b.i(raw) for _ in range(cnt))
            continue
        p = b.p
        for _ in range(cnt):
            q = s.find("1", p)
            if q < 0:
                raise FlacError("the frame ends inside a unary code")
            v = q - p
            p = q + 1
            if k:
                v = (v << k) | int(s[p:p + k], 2)
                p += k
            out.append(-((v + 1) >> 1) if v & 1 else v >> 1)
        if p > len(s):
            raise FlacError("the frame ends inside the residual")
        b.p = p
    return out


def _subframe(b, n, bps):
    if b.u(1):
        raise FlacError("subframe padding bit set")
    typ = b.u(6)
    wasted = 0
    if b.u(1):
        wasted = b.unary() + 1
        bps -= wasted
        if bps <= 0:
            raise FlacError("more wasted bits than bits")
    if typ == 0:
        x = [b.i(bps)] * n
    elif typ == 1:
        x = [b.i(bps) for _ in range(n)]
    elif 8 <= typ <= 12:
        order = typ - 8
        if order > n:
            raise FlacError("fixed predictor order above the block size")
        x = [b.i(bps) for _ in range(order)]
        res = _residual(b, n, order)
        if order == 0:
            x = res
        elif order == 1:
            for r in res:
                x.append(r + x[-1])
        elif order == 2:
            for r in res:
                x.append(r + 2 * x[-1] - x[-2])
        elif order == 3:
            for r in res:
                x.append(r + 3 * x[-1] - 3 * x[-2] + x[-3])
        else:
            for r in res:
                x.append(r + 4 * x[-1] - 6 * x[-2] + 4 * x[-3] - x[-4])
    elif typ >= 32:
        order = typ - 31
        if order > n:
            raise FlacError("predictor order above the block size")
        x = [b.i(bps) for _ in range(order)]
        precision = b.u(4) + 1
        if precision == 16:
            raise FlacError("reserved coefficient precision")
        shift = b.i(5)
        if shift < 0:
            raise FlacError("negative predictor shift")
        # coefficient j belongs to the sample j + 1 before; newest last, as the history list is
        coefs = [b.i(precision) for _ in range(order)][::-1]
        res = _residual(b, n, order)
        for r in res:
            acc = 0
            for c, v in zip(coefs, x[-order:]):
                acc += c * v
            if not -2147483648 <= acc <= 2147483647:
                raise FlacError("a prediction sum above 32 bits")
            x.append(r + (acc >> shift))
    else:
        raise FlacError("reserved subframe type %d" % typ)
    if len(x) != n:
        raise FlacError("a subframe of %d samples in a block of %d" % (len(x), n))
    return [v << wasted for v in x] if wasted else x


_BLOCK_SIZES = {1: 192, 2: 576, 3: 1152, 4: 2304, 5: 4608}
_RATES = {1: 88200, 2: 176400, 3: 192000, 4: 8000, 5: 16000, 6: 22050, 7: 24000, 8: 32000, 9: 44100, 10: 48000, 11: 96000}


def decode(data):
    """a FLAC file -> {rate, channels, bits, samples, pcm: the samples as interleaved little-endian bytes (16 bits),
    frames, blockSize}; FlacError when anything is not as the format says"""
    if data[:4] != b"fLaC":
        raise FlacError("no fLaC marker")
    p, info = 4, None
    while True:
        if p + 4 > len(data):
            raise FlacError("the metadata ends early")
        last, typ, size = data[p] >> 7, data[p] & 127, int.from_bytes(data[p + 1:p + 4], "big")
        body = data[p + 4:p + 4 + size]
        if len(body) != size:
            raise FlacError("a metadata block ends early")
        if info is None:
            if typ != 0 or size != 34:
                raise FlacError("the first metadata block is not STREAMINFO")
            v = int.from_bytes(body[10:18], "big")
            info = {"minBlock": int.from_bytes(body[0:2], "big"), "maxBlock": int.from_bytes(body[2:4], "big"),
                    "minFrame": int.from_bytes(body[4:7], "big"), "maxFrame": int.from_bytes(body[7:10], "big"),
                    "rate": v >> 44, "channels": ((v >> 41) & 7) + 1, "bits": ((v >> 36) & 31) + 1,
                    "samples": v & ((1 << 36) - 1), "md5": body[18:34]}
        p += 4 + size
        if last:
            break
    if info["bits"] != 16:
        raise FlacError("%d bits per sample (the export writes 16)" % info["bits"])
    if not 16 <= info["minBlock"] <= info["maxBlock"]:
        raise FlacError("block sizes %d..%d" % (info["minBlock"], info["maxBlock"]))
    nch, rate, total = info["channels"], info["rate"], info["samples"]
    chans = [[] for _ in range(nch)]
    done, number, sizes = 0, 0, []
    while p < len(data):
        if done >= total:
            raise FlacError("data after the last sample")
        if data[p] != 0xFF or data[p + 1] != 0xF8:
            raise FlacError("frame %d: no sync code of a fixed block size stream" % number)
        size_code, rate_code = data[p + 2] >> 4, data[p + 2] & 15
        assign, bits_code = data[p + 3] >> 4, (data[p + 3] >> 1) & 7
        if data[p + 3] & 1:
            raise FlacError("frame %d: reserved bit set" % number)
        # the frame number, coded like UTF-8
        q = p + 4
        lead = data[q]
        extra = 0 if lead < 0x80 else 8 - (lead ^ 0xFF).bit_length() - 1
        if lead >= 0x80 and not 1 <= extra <= 6:
            raise FlacError("frame %d: frame number lead byte" % number)
        num = lead if lead < 0x80 else lead & (0x7F >> (extra + 1))
        for k in range(extra):
            if data[q + 1 + k] >> 6 != 2:
                raise FlacError("frame %d: frame number continuation byte" % number)
            num = (num << 6) | (data[q + 1 + k] & 0x3F)
        q += 1 + extra
        if num != number:
            raise FlacError("frame %d is numbered %d" % (number, num))
        if size_code == 0:
            raise FlacError("frame %d: reserved block size" % number)
        if size_code == 6:
            n, q = data[q] + 1, q + 1
        elif size_code == 7:
            n, q = int.from_bytes(data[q:q + 2], "big") + 1, q + 2
        else:
            n = _BLOCK_SIZES[size_code] if size_code < 6 else 256 << (size_code - 8)
        if rate_code == 12:
            frate, q = data[q] * 1000, q + 1
        elif rate_code == 13:
            frate, q = int.from_bytes(data[q:q + 2], "big"), q + 2
        elif rate_code == 14:
            frate, q = int.from_bytes(data[q:q + 2], "big") * 10, q + 2
        elif rate_code == 15:
            raise FlacError("frame %d: invalid sample rate code" % number)
        else:
            frate = _RATES[rate_code] if rate_code else rate
        if frate != rate:
            raise FlacError("frame %d: rate %d, the stream's is %d" % (number, frate, rate))
        if bits_code not in (0, 4):
            raise FlacError("frame %d: sample size code %d" % (number, bits_code))
        if _crc(data[p:q], 8, 0x07) != data[q]:
            raise FlacError("frame %d: header CRC" % number)
        q += 1
        if assign < 8:
            if assign + 1 != nch:
                raise FlacError("frame %d: %d channels, the stream has %d" % (number, assign + 1, nch))
        elif assign > 10 or nch != 2:
            raise FlacError("frame %d: channel assignment %d" % (number, assign))
        last_frame = done + n >= total
        if n != info["maxBlock"] and not last_frame:
            raise FlacError("frame %d: %d samples in a stream of block size %d" % (number, n, info["maxBlock"]))
        if n > info["maxBlock"] or done + n > total:
            raise FlacError("frame %d: %d samples" % (number, n))
        # (a subframe is at most a header, the warm-up, the coefficients and less than 4 bytes per sample)
        b = _Bits(data[q:q + nch * (n * 4 + 256)])
        sub = [_subframe(b, n, 16 + (1 if (assign == 8 and c == 1) or (assign == 9 and c == 0) or (assign == 10 and c == 1) else 0))
               for c in range(nch)]
        if assign == 8:                                  # left, side
            sub[1] = [a - s for a, s in zip(sub[0], sub[1])]
        elif assign == 9:                                # side, right
            sub[0] = [s + r for s, r in zip(sub[0], sub[1])]
        elif assign == 10:                               # mid, side
            left, right = [], []
            for m, s in zip(sub[0], sub[1]):
                m = (m << 1) | (s & 1)
                left.append((m + s) >> 1)
                right.append((m - s) >> 1)
            sub = [left, right]
        pad = -b.p % 8
        if b.u(pad):
            raise FlacError("frame %d: padding bits set" % number)
        end = q + b.p // 8
        if end + 2 > len(data) or _crc16(data[p:end]) != int.from_bytes(data[end:end + 2], "big"):
            raise FlacError("frame %d: frame CRC" % number)
        for c in range(nch):
            if min(sub[c]) < -32768 or max(sub[c]) > 32767:
                raise FlacError("frame %d: a sample outside 16 bits" % number)
            chans[c].extend(sub[c])
        sizes.append(end + 2 - p)
        p = end + 2
        done += n
        number += 1
    if done != total:
        raise FlacError("%d samples in the frames, %d in STREAMINFO" % (done, total))
    if sizes and (min(sizes) != info["minFrame"] or max(sizes) != info["maxFrame"]):
        raise FlacError("frame sizes %d..%d, STREAMINFO says %d..%d" % (min(sizes), max(sizes), info["minFrame"], info["maxFrame"]))
    import array
    a = array.array("h", bytes(2 * nch * total))
    for c in range(nch):
        a[c::nch] = array.array("h", chans[c])
    if sys.byteorder != "little":
        a.byteswap()
    pcm = a.tobytes()
    if hashlib.md5(pcm).digest() != info["md5"]:
        raise FlacError("the MD5 of the samples is not STREAMINFO's")
    return {"rate": rate, "channels": nch, "bits": 16, "samples": total, "pcm": pcm, "frames": number,
            "blockSize": info["maxBlock"]}


if __name__ == "__main__":
    bad = 0
    for name in sys.argv[1:]:
        try:
            with open(name, "rb") as fh:
                d = decode(fh.read())
            print("%s: %d Hz, %d channel(s), %d samples, %d frames - ok" % (name, d["rate"], d["channels"], d["samples"], d["frames"]))
        except FlacError as err:
            bad += 1
            print("%s: %s" % (name, err))
    sys.exit(1 if bad else 0)
