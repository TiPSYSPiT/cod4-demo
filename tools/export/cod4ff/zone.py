"""Zone data: the decompressed content of a fast file.

Layout (IW3 PC, little-endian):

    XFile (zone header), 44 bytes at offset 0
        0x00  uint32  size           bytes of zone data after this header
        0x04  uint32  externalSize   size of data streamed from outside (images)
        0x08  uint32  blockSize[9]   memory needed per XFILE_BLOCK (see assettypes)

    XAssetList, 16 bytes at offset 44
        0x00  int32   scriptStringCount
        0x04  ptr     scriptStrings  -> const char*[scriptStringCount]
        0x08  int32   assetCount
        0x0C  ptr     assets         -> XAsset[assetCount]

    then, because both pointers are "following":
        ptr[scriptStringCount]           one pointer per script string
        char[] ...                       a null-terminated string per "following" pointer
        XAsset[assetCount]               8 bytes each: uint32 type, ptr header
        asset data ...                   every asset struct in list order

Pointer values in the stream (32 bit):
    0x00000000  null
    0xFFFFFFFF  "following": the pointed-to data comes next in the stream
    0xFFFFFFFE  "insert": data also comes next in the stream, and the loader
                additionally remembers its address so that later pointers can
                refer to it
    anything else: reference to data that was already loaded. value - 1 holds
                the block index in the top 4 bits and the offset inside that
                block in the low 28 bits.
"""

import struct

from .assettypes import XFILE_BLOCK_NAMES, asset_type_name

ZONE_HEADER_SIZE = 44
ASSET_LIST_SIZE = 16
ASSET_ENTRY_SIZE = 8

PTR_NULL = 0x00000000
PTR_FOLLOWING = 0xFFFFFFFF
PTR_INSERT = 0xFFFFFFFE

XFILE_BLOCK_VIRTUAL = 4  # the block that holds asset structs and their strings

BLOCK_BITS = 4  # 9 blocks -> the top 4 bits of a reference hold the block index


class ZoneError(Exception):
    """Raised when the zone data does not have the expected structure."""


class ZoneReader:
    """Little-endian cursor over the zone bytes."""

    def __init__(self, data, pos=0):
        self.data = data
        self.pos = pos

    def remaining(self):
        return len(self.data) - self.pos

    def _need(self, n, what):
        if n < 0 or self.pos + n > len(self.data):
            raise ZoneError("Unexpected end of zone data at offset 0x%X while reading %s"
                            % (self.pos, what))

    def u8(self):
        self._need(1, "uint8")
        v = self.data[self.pos]
        self.pos += 1
        return v

    def u16(self):
        self._need(2, "uint16")
        v = struct.unpack_from("<H", self.data, self.pos)[0]
        self.pos += 2
        return v

    def u32(self):
        self._need(4, "uint32")
        v = struct.unpack_from("<I", self.data, self.pos)[0]
        self.pos += 4
        return v

    def i32(self):
        self._need(4, "int32")
        v = struct.unpack_from("<i", self.data, self.pos)[0]
        self.pos += 4
        return v

    def f32(self):
        self._need(4, "float")
        v = struct.unpack_from("<f", self.data, self.pos)[0]
        self.pos += 4
        return v

    def read_bytes(self, n):
        self._need(n, "%d bytes" % n)
        v = bytes(self.data[self.pos:self.pos + n])
        self.pos += n
        return v

    def skip(self, n):
        self._need(n, "%d bytes" % n)
        self.pos += n

    def cbytes(self, max_len=None):
        """Read a null-terminated string and return its bytes (without the terminator).

        With max_len, fail if no terminator is found within max_len bytes.
        """
        limit = len(self.data) if max_len is None else min(len(self.data), self.pos + max_len + 1)
        end = self.data.find(b"\0", self.pos, limit)
        if end < 0:
            raise ZoneError("Unterminated string at offset 0x%X" % self.pos)
        v = bytes(self.data[self.pos:end])
        self.pos = end + 1
        return v

    def cstring(self, max_len=None):
        """Read a null-terminated string (latin-1, so every byte maps to one char)."""
        return self.cbytes(max_len).decode("latin-1")


def is_inline_pointer(value):
    """True if the pointed-to data follows directly in the stream."""
    return value == PTR_FOLLOWING or value == PTR_INSERT


def is_block_reference(value):
    """True if the pointer refers to data that was loaded earlier."""
    return value not in (PTR_NULL, PTR_FOLLOWING, PTR_INSERT)


def split_reference(value):
    """Split a reference pointer into (block index, offset inside that block)."""
    offset = value - 1
    return offset >> (32 - BLOCK_BITS), offset & ((1 << (32 - BLOCK_BITS)) - 1)


def describe_pointer(value):
    """Human-readable form of a stream pointer value."""
    if value == PTR_NULL:
        return "null"
    if value == PTR_FOLLOWING:
        return "following"
    if value == PTR_INSERT:
        return "insert"
    block, block_offset = split_reference(value)
    name = XFILE_BLOCK_NAMES[block] if block < len(XFILE_BLOCK_NAMES) else "block%d" % block
    return "ref:%s+0x%X" % (name, block_offset)


def parse_zone_header(r):
    """Read the 44-byte XFile header at the reader position."""
    size = r.u32()
    external_size = r.u32()
    block_sizes = {}
    for name in XFILE_BLOCK_NAMES:
        block_sizes[name] = r.u32()
    return {
        "size": size,
        "externalSize": external_size,
        "blockSizes": block_sizes,
    }


def parse_asset_list(r):
    """Read XAssetList, the script strings and the asset headers.

    Returns {scriptStrings: [...], assets: [{index, type, typeName, pointer}],
    dataOffset} where dataOffset is the zone offset at which the asset data
    starts.
    """
    script_string_count = r.i32()
    script_strings_ptr = r.u32()
    asset_count = r.i32()
    assets_ptr = r.u32()

    # Sanity checks so that a damaged file gives a clear error instead of
    # trying to read billions of entries.
    if script_string_count < 0 or script_string_count * 4 > r.remaining():
        raise ZoneError("Implausible script string count %d" % script_string_count)
    if asset_count < 0 or asset_count * ASSET_ENTRY_SIZE > r.remaining():
        raise ZoneError("Implausible asset count %d" % asset_count)

    # --- script strings: pointer array, then one C string per inline pointer
    script_strings = []
    if script_string_count > 0 and is_inline_pointer(script_strings_ptr):
        string_ptrs = [r.u32() for _ in range(script_string_count)]
        for p in string_ptrs:
            if is_inline_pointer(p):
                script_strings.append(r.cstring())
            else:
                # null, or a reference we cannot resolve without block tracking
                script_strings.append(None)
    elif script_string_count > 0:
        raise ZoneError("Script string array is not inline (pointer %s)"
                        % describe_pointer(script_strings_ptr))

    # --- asset headers: XAsset { uint32 type; ptr header; }
    assets = []
    if asset_count > 0 and is_inline_pointer(assets_ptr):
        for i in range(asset_count):
            type_id = r.u32()
            header_ptr = r.u32()
            assets.append({
                "index": i,
                "type": type_id,
                "typeName": asset_type_name(type_id),
                "pointer": describe_pointer(header_ptr),
            })
    elif asset_count > 0:
        raise ZoneError("Asset array is not inline (pointer %s)" % describe_pointer(assets_ptr))

    return {
        "scriptStrings": script_strings,
        "assets": assets,
        "dataOffset": r.pos,
    }


def parse_zone(zone):
    """Parse zone header and asset list of a decompressed zone."""
    if len(zone) < ZONE_HEADER_SIZE + ASSET_LIST_SIZE:
        raise ZoneError("Zone data is too small (%d bytes)" % len(zone))
    r = ZoneReader(zone)
    header = parse_zone_header(r)
    warnings = []
    if header["size"] + ZONE_HEADER_SIZE != len(zone):
        warnings.append("Zone header says %d bytes of data, but %d bytes follow the header"
                        % (header["size"], len(zone) - ZONE_HEADER_SIZE))
    asset_list = parse_asset_list(r)
    return {
        "header": header,
        "scriptStrings": asset_list["scriptStrings"],
        "assets": asset_list["assets"],
        "dataOffset": asset_list["dataOffset"],
        "warnings": warnings,
    }
