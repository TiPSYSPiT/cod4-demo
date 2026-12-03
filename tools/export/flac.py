"""A FLAC encoder for the sound export (16-bit PCM, mono or stereo), in plain Python: no encoder is installed where
the export runs, and the browsers decode FLAC themselves (decodeAudioData).

The stream (RFC 9639): "fLaC", one STREAMINFO block (block size, the smallest and largest frame, rate, channels, 16 bits,
the sample count, the MD5 of the samples), then frames of a fixed block size (BLOCK samples, the last one shorter), each
with its header CRC-8 and its frame CRC-16. It stays inside the format's streamable subset (block size <= 4608, predictor
order <= 12, Rice partition order <= 8), which every decoder takes.

Per channel and block the smallest of: a constant, the verbatim samples, the fixed predictors (order 0-4) and linear
prediction of every order 1-12 from several windows of the block (the whole block, its halves, the block without
each third: a shot's onset and its tail get their own predictor), the coefficients in 12 bits; the residual Rice coded
with the partition order and the parameters that give the fewest bits (counted exactly). Stereo: left / right, left /
side, side / right or mid / side, whichever is smallest.

Speed: Python is slow per sample, so the per-sample work is done on whole blocks at once - the block's samples are the
digits (64 bits each) of one big integer, a predictor is a multiplication by the integer of its coefficients, the shift,
the zigzag folding and the Rice sums are shifts and masks of that integer. The prediction sums stay below 2^31 (12
coefficients of 12 bits, 17-bit samples), so a decoder's 32-bit arithmetic is exact.
"""
import array
import hashlib
import math
import struct
import sys
from operator import mul

BLOCK = 4096                    # samples per frame
MAX_LPC_ORDER = 12              # the subset's limit up to 48 kHz
PRECISION = 12                  # bits of a predictor coefficient: order 12 x 2^11 x 2^16 < 2^31
MAX_PARTITION_ORDER = 8         # the subset's limit
MAX_RICE = 14                   # the largest parameter of the 4-bit Rice code (15: the escape code, not used)
EXACT = 3                       # predictors whose bits are counted exactly (the best by the estimate)

_SLOT = 64
_SLOT_MAX = (1 << _SLOT) - 1
_X_OFF = 1 << 20                # added to a sample: the digits are not negative
_HALF = 1 << 62                 # added to a prediction sum before the shift
_E_OFF = 1 << 40                # a residual's digit is residual + _E_OFF
_FOLD = (1 << 41) - 1


def _crc_table(poly, bits):
    top, mask, out = 1 << (bits - 1), (1 << bits) - 1, []
    for i in range(256):
        c = i << (bits - 8)
        for _ in range(8):
            c = ((c << 1) ^ poly) & mask if c & top else (c << 1) & mask
        out.append(c)
    return out


_CRC8 = _crc_table(0x07, 8)
_CRC16 = _crc_table(0x8005, 16)


def crc8(data):
    c = 0
    for b in data:
        c = _CRC8[c ^ b]
    return c


def crc16(data):
    c = 0
    for b in data:
        c = ((c << 8) & 0xFFFF) ^ _CRC16[(c >> 8) ^ b]
    return c


_ONES = {}


def _ones(n):
    """the integer with n digits of 1"""
    v = _ONES.get(n)
    if v is None:
        v = _ONES[n] = ((1 << (_SLOT * n)) - 1) // _SLOT_MAX
    return v


def _digits(v, n):
    """the n digits of a big integer"""
    a = array.array("Q")
    a.frombytes(v.to_bytes(8 * n, "little"))
    if sys.byteorder != "little":
        a.byteswap()
    return a


def _folded(x0, n, coefs, shift):
    """the residual of a predictor (coefs[j] x sample[i - 1 - j], >> shift) for the block x0 (digits sample + _X_OFF),
    zigzag folded (0, -1, 1, -2 ... -> 0, 1, 2, 3 ...) -> the big integer whose digit i is the folded residual of sample i
    (the digits below the order are not residuals), and its digit count"""
    p = len(coefs)
    m = n + p + 1
    ones = _ones(m)
    if p:
        c = 0
        for j, q in enumerate(coefs):
            c += q << (_SLOT * (j + 1))
        # digit i of the product: sum of coefs[j] x sample[i - 1 - j]
        t = (((x0 - _X_OFF * _ones(n)) * c + _HALF * ones) >> shift) & (ones * (_SLOT_MAX >> shift))
        e = x0 - t + ones * (_E_OFF - _X_OFF + (_HALF >> shift))
    else:
        e = x0 + ones * (_E_OFF - _X_OFF)
    # digit = residual + _E_OFF -> twice that: bit 41 says "not negative"
    w = e << 1
    neg = ones - ((w >> 41) & ones)
    return (w ^ (neg * _FOLD)) & (ones * _FOLD), m


def _partition_sums(u, order, n, po):
    """the sums of the folded residuals u (an array, index = sample) per partition of order po; the first partition is
    without the predictor's warm-up samples"""
    size = n >> po
    return [sum(u[max(order, a):a + size]) for a in range(0, n, size)]


def _max_partition_order(n, order):
    po = 0
    while po < MAX_PARTITION_ORDER and not (n >> po) & 1 and (n >> (po + 1)) > order:
        po += 1
    return po


def _estimate(u, order, n):
    """the Rice bits of a residual, estimated from its sums in 32 partitions (the mean gives the parameter) - to rank
    the predictors; the best ones are counted exactly"""
    po = min(5, _max_partition_order(n, order))
    sums = _partition_sums(u, order, n, po)
    best = None
    while True:
        size = n >> po
        bits = 0
        for i, s in enumerate(sums):
            cnt = size - order if i == 0 else size
            k = max(0, (s // cnt).bit_length() - 1) if cnt else 0
            if k > MAX_RICE:
                k = MAX_RICE
            bits += 4 + cnt * (k + 1) + (s >> k) - (cnt >> 1 if k else 0)
        if best is None or bits < best:
            best = bits
        if po == 0:
            return best + 6
        sums = [sums[i] + sums[i + 1] for i in range(0, len(sums), 2)]
        po -= 1


def _rice_plan(big, m, order, n):
    """the partition order and the Rice parameters with the fewest bits for a folded residual (the big integer of
    _folded), counted exactly -> (bits, partition order, [parameter per partition])"""
    pmax = _max_partition_order(n, order)
    ones = _ones(m)
    # per parameter k: the sum of (u >> k) of every partition at the finest order
    per_k = []
    for k in range(MAX_RICE + 1):
        v = _digits((big >> k) & (ones * (_SLOT_MAX >> k)) if k else big, m)
        per_k.append(_partition_sums(v, order, n, pmax))
        if k and not any(per_k[-1]):
            break                                   # (larger parameters only cost more)
    best = None
    po = pmax
    while True:
        size = n >> po
        total, params = 6, []
        for i in range(1 << po):
            cnt = size - order if i == 0 else size
            bk, bb = 0, None
            for k, sums in enumerate(per_k):
                b = cnt * (k + 1) + sums[i]
                if bb is None or b < bb:
                    bk, bb = k, b
            total += 4 + bb
            params.append(bk)
        if best is None or total < best[0]:
            best = (total, po, params)
        if po == 0:
            return best
        per_k = [[s[i] + s[i + 1] for i in range(0, len(s), 2)] for s in per_k]
        po -= 1


def _rice_bits(u, order, n, po, params):
    """the residual as Rice codes -> (value, bit count); u: the folded residuals (index = sample)"""
    out, bits = (po << 0), 6                         # coding method 00 (4-bit parameters), the partition order
    size = n >> po
    for i, k in enumerate(params):
        a = i * size
        part = u[max(order, a):a + size]
        out = (out << 4) | k
        bits += 4
        one, mask = 1 << k, (1 << k) - 1
        # (in pieces: shifting the growing integer for every code would cost more than the codes)
        for c0 in range(0, len(part), 128):
            acc = ln = 0
            for v in part[c0:c0 + 128]:
                q = (v >> k) + k + 1                 # the quotient in unary (zeros, a one), then the k low bits
                acc = (acc << q) | one | (v & mask)
                ln += q
            out = (out << ln) | acc
            bits += ln
    return out, bits


_WINDOWS = {}


def _windows(n):
    """the windows the predictors are computed from: the whole block (Tukey, half of it tapered); for a full block also
    its two halves (overlapping) and the block without each of its thirds - one of them fits a block that changes
    inside (a shot's onset, its tail) better than the whole"""
    w = _WINDOWS.get(n)
    if w is not None:
        return w

    def ramp(k, np_):                               # the taper's k-th value of np_
        return 0.5 - 0.5 * math.cos(math.pi * k / np_)

    def tukey(p, a, b):                             # 1 inside [a, b), tapered over p / 2 of it at both ends, 0 outside
        win = [0.0] * n
        np_ = int(p / 2 * (b - a))
        for i in range(a, b):
            d = min(i - a + 1, b - i)
            win[i] = ramp(d, np_) if np_ and d < np_ else 1.0
        return win

    out = [tukey(0.5, 0, n)]
    if n >= 1024:
        parts, ov = 2, 1 / (1 - 0.1) - 1
        for k in range(parts):
            out.append(tukey(0.2, int(k / (parts + ov) * n), min(n, int((k + 1 + ov) / (parts + ov) * n))))
        parts, ov = 3, 1 / (1 - 0.2) - 1
        for k in range(parts):
            a, b = int(k / (parts + ov) * n), min(n, int((k + 1 + ov) / (parts + ov) * n))
            left, right = tukey(0.2, 0, a) if a else [0.0] * n, tukey(0.2, b, n) if b < n else [0.0] * n
            out.append([x + y for x, y in zip(left, right)])
    _WINDOWS[n] = out
    return out


def _lpc_candidates(x, n, max_order):
    """quantized predictors of every order 1..max_order from every window -> {(shift, coefficients)}"""
    out = {}
    for win in _windows(n):
        w = list(map(mul, x, win))
        autoc = [sum(map(mul, w, w[lag:])) for lag in range(max_order + 1)]
        if autoc[0] <= 0.0:
            continue
        # Levinson-Durbin: the predictor of every order
        lpc, err = [0.0] * max_order, autoc[0]
        for i in range(max_order):
            r = -autoc[i + 1]
            for j in range(i):
                r -= lpc[j] * autoc[i - j]
            r /= err
            lpc[i] = r
            for j in range(i >> 1):
                tmp = lpc[j]
                lpc[j] += r * lpc[i - 1 - j]
                lpc[i - 1 - j] += r * tmp
            if i & 1:
                lpc[i >> 1] += lpc[i >> 1] * r
            err *= 1.0 - r * r
            q = _quantize([-c for c in lpc[:i + 1]])
            if q:
                out[q] = True
            if err <= 0.0:
                break
    return list(out)


def _quantize(coefs):
    """coefficients -> (shift, integers of PRECISION bits), the rounding error carried on to the next one; None when
    they do not fit (a shift below 0, which decoders do not take)"""
    cmax = max(abs(c) for c in coefs)
    if not cmax > 0.0 or cmax != cmax or cmax == math.inf:
        return None
    shift = PRECISION - 1 - (math.frexp(cmax)[1] - 1) - 1
    if shift > 15:
        shift = 15
    if shift < 0:
        return None
    qmax = (1 << (PRECISION - 1)) - 1
    err, out = 0.0, []
    for c in coefs:
        err += c * (1 << shift)
        v = int(math.floor(err + 0.5)) if err >= 0 else -int(math.floor(-err + 0.5))
        v = qmax if v > qmax else -qmax - 1 if v < -qmax - 1 else v
        err -= v
        out.append(v)
    return shift, tuple(out)


_FIXED = [(), (1,), (2, -1), (3, -3, 1), (4, -6, 4, -1)]


def _plan(x, bps):
    """the smallest subframe for a channel's block -> a plan: {bits, kind, ...}"""
    n = len(x)
    lo, hi = min(x), max(x)
    if lo == hi:
        return {"bits": 8 + bps, "kind": "constant", "value": lo, "bps": bps}
    # wasted bits: zeros at the low end of every sample are stored once
    orv = 0
    for v in x:
        orv |= v
        if orv & 1:
            break
    wasted = (orv & -orv).bit_length() - 1
    if wasted:
        x = [v >> wasted for v in x]
        bps -= wasted
    head = 8 + (wasted if wasted else 0)
    best = {"bits": head + n * bps, "kind": "verbatim", "x": x, "bps": bps, "wasted": wasted}
    x0 = int.from_bytes(array.array("Q", [v + _X_OFF for v in x]).tobytes(), "little") if sys.byteorder == "little" else \
        sum((v + _X_OFF) << (_SLOT * i) for i, v in enumerate(x))
    cands = [(0, c) for c in _FIXED if len(c) < n]
    if n >= 32:
        cands += _lpc_candidates(x, n, min(MAX_LPC_ORDER, n - 1))
    ranked = []
    for shift, coefs in cands:
        big, m = _folded(x0, n, coefs, shift)
        u = _digits(big, m)
        ranked.append((_estimate(u, len(coefs), n), len(ranked), shift, coefs, big, m, u))
    ranked.sort()
    for est, _, shift, coefs, big, m, u in ranked[:EXACT]:
        order = len(coefs)
        fixed = coefs in _FIXED and shift == 0
        bits, po, params = _rice_plan(big, m, order, n)
        bits += head + order * bps + (0 if fixed else 4 + 5 + order * PRECISION)
        if bits < best["bits"]:
            best = {"bits": bits, "kind": "fixed" if fixed else "lpc", "x": x, "bps": bps, "wasted": wasted, "shift": shift,
                    "coefs": coefs, "u": u, "po": po, "params": params}
    return best


def _write(plan):
    """a plan's subframe -> (value, bit count)"""
    kind, bps = plan["kind"], plan["bps"]
    mask = (1 << bps) - 1
    if kind == "constant":
        return plan["value"] & mask, 8 + bps                       # (type 000000 and no wasted bits: a zero byte)
    x, wasted = plan["x"], plan["wasted"]
    order = len(plan.get("coefs", ()))
    typ = 1 if kind == "verbatim" else 8 | order if kind == "fixed" else 32 | (order - 1)
    out, bits = typ << 1 | (1 if wasted else 0), 8
    if wasted:
        out, bits = (out << wasted) | 1, bits + wasted             # unary: wasted - 1 zeros, a one
    if kind == "verbatim":
        for v in x:
            out = (out << bps) | (v & mask)
        return out, bits + len(x) * bps
    for v in x[:order]:
        out = (out << bps) | (v & mask)
    bits += order * bps
    if kind == "lpc":
        out = (out << 9) | ((PRECISION - 1) << 5) | plan["shift"]
        for q in plan["coefs"]:
            out = (out << PRECISION) | (q & ((1 << PRECISION) - 1))
        bits += 9 + order * PRECISION
    r, rb = _rice_bits(plan["u"], order, len(x), plan["po"], plan["params"])
    out, bits = (out << rb) | r, bits + rb
    if bits != plan["bits"]:
        raise AssertionError("flac: a subframe of %d bits was counted as %d" % (bits, plan["bits"]))
    return out, bits


def _utf8(v):
    """the frame number, coded like UTF-8 (up to 36 bits)"""
    if v < 0x80:
        return bytes([v])
    n = 2
    while v >= 1 << (5 * n + 1) and n < 7:
        n += 1
    out = [((0xFF << (8 - n)) & 0xFF) | (v >> (6 * (n - 1)))]
    for k in range(n - 2, -1, -1):
        out.append(0x80 | ((v >> (6 * k)) & 0x3F))
    return bytes(out)


_RATE_CODE = {88200: 1, 176400: 2, 192000: 3, 8000: 4, 16000: 5, 22050: 6, 24000: 7, 32000: 8, 44100: 9, 48000: 10,
              96000: 11}
_SIZE_CODE = {192: 1, 576: 2, 1152: 3, 2304: 4, 4608: 5, 256: 8, 512: 9, 1024: 10, 2048: 11, 4096: 12, 8192: 13,
              16384: 14, 32768: 15}


def _frame(chans, rate, number):
    """one frame of the channels' blocks -> bytes"""
    n = len(chans[0])
    if len(chans) == 2:
        left, right = chans
        side = [a - b for a, b in zip(left, right)]
        mid = [(a + b) >> 1 for a, b in zip(left, right)]
        pl, pr, ps, pm = _plan(left, 16), _plan(right, 16), _plan(side, 17), _plan(mid, 16)
        assign, plans = min(((pl["bits"] + pr["bits"], 1, (pl, pr)), (pl["bits"] + ps["bits"], 8, (pl, ps)),
                             (ps["bits"] + pr["bits"], 9, (ps, pr)), (pm["bits"] + ps["bits"], 10, (pm, ps))),
                            key=lambda t: t[:2])[1:]
    else:
        assign, plans = len(chans) - 1, [_plan(c, 16) for c in chans]
    size_code, tail = _SIZE_CODE.get(n), b""
    if size_code is None:
        size_code, tail = (6, bytes([n - 1])) if n <= 256 else (7, struct.pack(">H", n - 1))
    rate_code = _RATE_CODE.get(rate)
    if rate_code is None:
        if rate % 10 == 0 and rate // 10 < 65536:
            rate_code, tail = 14, tail + struct.pack(">H", rate // 10)
        elif rate < 65536:
            rate_code, tail = 13, tail + struct.pack(">H", rate)
        else:
            rate_code = 0                           # (from STREAMINFO)
    # sync 11111111 111110, reserved 0, fixed block size 0; block size, rate; channels, 16 bits (100), reserved 0
    head = bytes([0xFF, 0xF8, size_code << 4 | rate_code, assign << 4 | 4 << 1]) + _utf8(number) + tail
    head += bytes([crc8(head)])
    out = bits = 0
    for p in plans:
        v, b = _write(p)
        out, bits = (out << b) | v, bits + b
    pad = -bits % 8
    body = head + (out << pad).to_bytes((bits + pad) // 8, "big")
    return body + struct.pack(">H", crc16(body))


def encode(pcm, channels, rate, block=BLOCK):
    """16-bit PCM (interleaved bytes, little endian) -> a FLAC file, or None (no samples, or more than 2 channels)"""
    pcm = bytes(pcm[:len(pcm) // (2 * channels) * 2 * channels])
    a = array.array("h")
    a.frombytes(pcm)
    if sys.byteorder != "little":
        a.byteswap()
    n = len(a) // channels
    if not n or channels not in (1, 2) or not 0 < rate < 1 << 20:
        return None
    chans = [a[c::channels].tolist() for c in range(channels)]
    frames = [_frame([c[b0:b0 + block] for c in chans], rate, i) for i, b0 in enumerate(range(0, n, block))]
    sizes = [len(f) for f in frames]
    info = struct.pack(">HH", block, block) + min(sizes).to_bytes(3, "big") + max(sizes).to_bytes(3, "big") + \
        (rate << 44 | (channels - 1) << 41 | 15 << 36 | n).to_bytes(8, "big") + hashlib.md5(pcm).digest()
    return b"fLaC" + bytes([0x80]) + len(info).to_bytes(3, "big") + info + b"".join(frames)
