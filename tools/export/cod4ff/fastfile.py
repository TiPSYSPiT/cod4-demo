"""Fast file container: 12-byte header followed by one zlib stream.

Layout of a CoD4 PC fast file (all integers little-endian):

    offset  size  field
    0x00    8     magic    "IWffu100"  (IW fast file, 'u' = unsigned/unencrypted)
    0x08    4     version  5 for CoD4 PC
    0x0C    ...   zlib stream (header usually 78 DA, 78 01 for mod-tools builds)

Decompressing the zlib stream yields the zone data (see zone.py).
"""

import struct
import zlib

FF_HEADER_SIZE = 12
FF_MAGIC = b"IWffu100"
FF_VERSION_COD4_PC = 5

# Header combinations of other games. Only used to give a helpful error
# message instead of failing somewhere inside the zone parser.
KNOWN_OTHER_FORMATS = {
    ("IWffu100", 0x183): "Call of Duty: World at War (PC)",
    ("IWffu100", 0x114): "Call of Duty: Modern Warfare 2 (PC)",
    ("IWffu100", 0x001): "Call of Duty: Modern Warfare 3 (PC)",
}


class FastFileError(Exception):
    """Raised for files that are not (supported) CoD4 PC fast files."""


def read_ff_header(data):
    """Read and validate the 12-byte fast file header.

    Returns a dict {magic, version, zlibHeader}. Raises FastFileError for
    anything that is not an unsigned CoD4 PC fast file.
    """
    if len(data) < FF_HEADER_SIZE + 2:
        raise FastFileError("File is too small (%d bytes) to be a fast file" % len(data))

    magic_bytes = bytes(data[0:8])
    magic = magic_bytes.decode("latin-1")
    version = struct.unpack_from("<I", data, 8)[0]

    if not magic_bytes.startswith(b"IWff"):
        raise FastFileError("Not a fast file: magic is %r, expected 'IWffu100'" % magic)
    if magic_bytes != FF_MAGIC:
        raise FastFileError(
            "Unsupported fast file magic %r: only unsigned PC fast files ('IWffu100') "
            "are supported (signed/console fast files are not)" % magic)
    if version != FF_VERSION_COD4_PC:
        known = KNOWN_OTHER_FORMATS.get((magic, version))
        if known:
            hint = "this looks like a %s fast file" % known
        elif struct.unpack_from(">I", data, 8)[0] < 0x10000:
            hint = "the version is big-endian, this looks like a console fast file"
        else:
            hint = "unknown game"
        raise FastFileError(
            "Unsupported fast file version %d (0x%X), expected %d for CoD4 PC: %s"
            % (version, version, FF_VERSION_COD4_PC, hint))

    return {
        "magic": magic,
        "version": version,
        "zlibHeader": bytes(data[12:14]).hex(),
    }


def decompress_zone(data):
    """Inflate the zlib stream that starts at offset 12. Returns the zone bytes."""
    inflater = zlib.decompressobj()
    try:
        zone = inflater.decompress(memoryview(data)[FF_HEADER_SIZE:])
    except zlib.error as e:
        raise FastFileError("Decompression failed, the file is damaged: %s" % e)
    if not inflater.eof:
        raise FastFileError("The compressed data ends too early, the file is incomplete")
    return zone
