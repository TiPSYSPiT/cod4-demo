"""Export every image that can be decoded from a CoD4 install as PNG.

Sources:
  iwd    images/*.iwi in the .iwd archives (read with zipfile, not unpacked)
  ff     images with embedded pixels (GfxImageLoadDef) in the fast files;
         images that only carry a name are counted as "skipped"
  loose  image files lying in the install folder (.jpg, .bmp, .gif, .ico,
         .png, .tga, .dds, .iwi)

Wavelet-compressed images (IWI formats 6 - 10: perk icons, some effect
sprites) are decoded when the game's executable is found (wavelet.py).

Only the largest mip level is exported. Cube maps become six files
<name>_face0.png .. _face5.png, volume textures one file per slice
(<name>_slice0.png ..). Everything goes flat into one output folder.

Duplicates: same name and same pixels -> written once; same name and
different pixels -> the later one gets the suffix __<source> (archive or
zone name). The archives of a folder are processed in the game's search
order (iwd.search_order: the archive the game of the chosen language reads
a path from comes first), so the plain name belongs to the version the game
uses. The localized archives of other languages come last: their images
that differ get the suffix (gamefonts_pc__localized_german_iw00.png).

Requires Pillow (pip install pillow).
"""

import hashlib
import io
import os
import re
import zipfile
from pathlib import Path

from .dds import (IWI_FLAG_CUBEMAP, IWI_FLAG_NOMIPMAPS, IWI_FLAG_VOLMAP, IWI_FORMATS,
                  IWI_HEADER_SIZE, IWI_WAVELET_FORMATS, ImageError, D3D_FORMATS, build_dds,
                  level_sizes, mip_count, read_iwi_header)
from .iwd import DEFAULT_LANGUAGE, search_order

LOOSE_EXTENSIONS = (".jpg", ".jpeg", ".png", ".bmp", ".gif", ".ico", ".tga", ".dds", ".iwi")
_BAD_CHARS_RE = re.compile(r'[<>:"/\\|?*\x00-\x1f]')
_RESERVED = {"CON", "PRN", "AUX", "NUL"} | {"COM%d" % i for i in range(1, 10)} \
    | {"LPT%d" % i for i in range(1, 10)}


def require_pillow():
    """Import Pillow or raise ImportError with a helpful message."""
    try:
        from PIL import Image  # noqa: F401
    except ImportError:
        raise ImportError("Pillow is required for --images: pip install pillow")
    return Image


def safe_file_name(name):
    """An image name as a Windows file name (flat: '/' and '\\' are replaced too)."""
    name = _BAD_CHARS_RE.sub("_", name).rstrip(" .") or "_"
    if name.split(".")[0].upper() in _RESERVED:
        name = "_" + name
    return name


# --------------------------------------------------------------------------
# Decoding
# --------------------------------------------------------------------------

def decode_surface(fmt, width, height, data):
    """One 2D surface (a single mip level) -> PIL image."""
    Image = require_pillow()
    size = (width, height)
    if fmt in ("DXT1", "DXT3", "DXT5", "ATI2"):
        dds = build_dds(fmt, width, height, 1, 1, 1, False, data)
        img = Image.open(io.BytesIO(dds))
        img.load()
        return img
    if fmt == "A8R8G8B8":
        return Image.frombuffer("RGBA", size, bytes(data), "raw", "BGRA", 0, 1)
    if fmt == "X8R8G8B8":
        return Image.frombuffer("RGB", size, bytes(data), "raw", "BGRX", 0, 1)
    if fmt == "R8G8B8":
        return Image.frombuffer("RGB", size, bytes(data), "raw", "BGR", 0, 1)
    if fmt == "A8L8":
        return Image.frombuffer("LA", size, bytes(data), "raw", "LA", 0, 1)
    if fmt == "L8":
        return Image.frombuffer("L", size, bytes(data), "raw", "L", 0, 1)
    if fmt == "A8":
        alpha = Image.frombuffer("L", size, bytes(data), "raw", "L", 0, 1)
        return Image.merge("LA", (Image.new("L", size, 255), alpha))
    raise ImageError("no decoder for format %s" % fmt)


def _drop_opaque_alpha(img):
    """RGBA/LA with a fully opaque alpha channel -> RGB/L (smaller PNG, same pixels)."""
    if img.mode in ("RGBA", "LA") and img.getchannel("A").getextrema() == (255, 255):
        return img.convert("RGB" if img.mode == "RGBA" else "L")
    return img


def iwi_surfaces(data):
    """Largest mip of an IWI -> (format name, width, height, kind, [surface bytes]).

    kind is "2d", "cube" (6 faces) or "3d" (one surface per depth slice).
    The file stores the mips from the smallest to the largest, each with all
    faces, so the largest level is at the end.
    """
    h = read_iwi_header(data)
    if h["format"] in IWI_WAVELET_FORMATS:
        # decoded like the game does (wavelet.py; the decode tables come from the game's executable)
        from . import wavelet
        if not wavelet.available():
            raise ImageError("wavelet-compressed IWI (format %d) cannot be decoded (no iw3mp.exe tables)" % h["format"])
        faces = 6 if h["flags"] & IWI_FLAG_CUBEMAP else 1
        try:
            fmt, surfaces = wavelet.decode(h["format"], h["width"], h["height"], h["flags"], faces, data, IWI_HEADER_SIZE)
        except (ValueError, IndexError) as err:
            raise ImageError("wavelet-compressed IWI (format %d): %s" % (h["format"], err))
        return fmt, h["width"], h["height"], 1, "cube" if faces == 6 else "2d", surfaces
    fmt = IWI_FORMATS.get(h["format"])
    if fmt is None:
        raise ImageError("unknown IWI format %d" % h["format"])
    faces = 6 if h["flags"] & IWI_FLAG_CUBEMAP else 1
    volume = bool(h["flags"] & IWI_FLAG_VOLMAP)
    depth = h["depth"] if volume else 1
    levels = 1 if h["flags"] & IWI_FLAG_NOMIPMAPS else mip_count(h["width"], h["height"], depth)
    sizes = level_sizes(fmt, h["width"], h["height"], depth, levels)
    if IWI_HEADER_SIZE + sum(sizes) * faces != len(data):
        raise ImageError("file size does not match %s %dx%d" % (fmt, h["width"], h["height"]))
    level0 = sizes[0]
    start = len(data) - level0 * faces
    kind = "cube" if faces == 6 else ("3d" if depth > 1 else "2d")
    return fmt, h["width"], h["height"], depth, kind, _split(data[start:], faces, depth, level0)


def ff_surfaces(image, zone):
    """Largest mip of an embedded zone image -> same tuple as iwi_surfaces.

    Embedded data is in DDS order: face by face, largest mip first; a volume
    texture's first level holds all its depth slices.
    """
    load_def = image["loadDef"]
    fmt = D3D_FORMATS.get(load_def["format"])
    if fmt is None:
        code = load_def["format"].to_bytes(4, "little")
        fmt = code.decode("latin-1") if code in (b"DXT1", b"DXT3", b"DXT5") else None
    if fmt is None:
        raise ImageError("unsupported D3D format %d" % load_def["format"])
    faces = 6 if image["mapType"] == 5 else 1
    depth = image["depth"] if image["mapType"] == 4 else 1
    w, h, size = image["width"], image["height"], load_def["resourceSize"]
    for levels in ([load_def["levelCount"]] if load_def["levelCount"] else []) + \
            [1, mip_count(w, h, depth)]:
        sizes = level_sizes(fmt, w, h, depth, levels)
        if sum(sizes) * faces == size:
            break
    else:
        raise ImageError("embedded data size %d does not match %s %dx%d" % (size, fmt, w, h))
    face_size = sum(sizes)
    start = load_def["dataOffset"]
    data = b"".join(bytes(zone[start + f * face_size:start + f * face_size + sizes[0]])
                    for f in range(faces))
    kind = "cube" if faces == 6 else ("3d" if depth > 1 else "2d")
    return fmt, w, h, depth, kind, _split(data, faces, depth, sizes[0])


def _split(data, faces, depth, level0_size):
    """Largest level (all faces / slices) -> list of single surfaces."""
    if faces == 6:
        return [data[i * level0_size:(i + 1) * level0_size] for i in range(6)]
    if depth > 1:
        slice_size = level0_size // depth
        return [data[i * slice_size:(i + 1) * slice_size] for i in range(depth)]
    return [data[:level0_size]]


# --------------------------------------------------------------------------
# Writing with duplicate handling
# --------------------------------------------------------------------------

class ImageWriter:
    """Writes PNGs into one flat folder and decides about duplicates."""

    def __init__(self, out_dir, compress_level=6):
        self.out_dir = Path(out_dir)
        self.compress_level = compress_level
        self.used = set()               # lower-case base names already written
        self.seen = set()               # (lower-case image name, pixel hash)

    def write(self, name, source_label, images, kind):
        """Write one image (a list of PIL images for cube faces / slices).

        Returns (status, files): status "ok" or "duplicate".
        """
        images = [_drop_opaque_alpha(i) for i in images]
        digest = hashlib.sha1()
        for img in images:
            digest.update(img.mode.encode() + repr(img.size).encode() + img.tobytes())
        key = (safe_file_name(name).lower(), digest.hexdigest())
        if key in self.seen:
            return "duplicate", []      # same name, same pixels
        self.seen.add(key)

        base = safe_file_name(name)
        if base.lower() in self.used:  # same name, other pixels: suffix with the source
            candidate = "%s__%s" % (base, safe_file_name(source_label))
            n = 2
            while candidate.lower() in self.used:
                candidate = "%s__%s_%d" % (base, safe_file_name(source_label), n)
                n += 1
            base = candidate
        self.used.add(base.lower())

        files = []
        suffix = {"cube": "_face%d", "3d": "_slice%d"}.get(kind)
        for i, img in enumerate(images):
            file_name = base + (suffix % i if suffix else "") + ".png"
            img.save(self.out_dir / file_name, "PNG", compress_level=self.compress_level)
            files.append(file_name)
        return "ok", files


# --------------------------------------------------------------------------
# The three sources
# --------------------------------------------------------------------------

def find_files(root, extensions):
    out = []
    for dirpath, _dirs, files in os.walk(root):
        for f in files:
            if os.path.splitext(f)[1].lower() in extensions:
                out.append(Path(dirpath) / f)
    return sorted(out, key=lambda p: str(p).lower())


def _entry(source_file, source_type, name, **fields):
    e = {"source": {"file": source_file, "type": source_type}, "name": name,
         "format": None, "width": None, "height": None, "depth": None, "kind": None,
         "status": None, "reason": None, "files": []}
    e.update(fields)
    return e


def export_iwd(root, writer, report, progress=None, language=DEFAULT_LANGUAGE):
    """All images/*.iwi of all .iwd archives, the version the game of this language uses first."""
    by_folder = {}
    for p in find_files(root, (".iwd",)):
        by_folder.setdefault(p.parent, []).append(p)
    archives = []
    for folder in sorted(by_folder, key=lambda p: str(p).lower(), reverse=True):
        used, skipped = search_order([folder], language)
        # search_order: a later archive wins, so the game's version of a path is in the last one
        archives += list(reversed(used)) + skipped
    for n, archive in enumerate(archives, 1):
        rel = str(archive.relative_to(root))
        if progress:
            progress("iwd %d/%d %s" % (n, len(archives), rel))
        try:
            zf = zipfile.ZipFile(archive)
        except (OSError, zipfile.BadZipFile) as e:
            report.append(_entry(rel, "iwd", None, status="error", reason="archive: %s" % e))
            continue
        with zf:
            for info in zf.infolist():
                if not info.filename.lower().endswith(".iwi"):
                    continue
                name = info.filename.replace("\\", "/").rsplit("/", 1)[-1][:-4]
                entry = _entry("%s:%s" % (rel, info.filename), "iwd", name)
                report.append(entry)
                try:
                    data = zf.read(info)
                    fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
                    entry.update(format=fmt, width=w, height=h, depth=depth, kind=kind)
                    images = [decode_surface(fmt, w, h, s) for s in surfaces]
                    entry["status"], entry["files"] = writer.write(name, archive.stem, images, kind)
                except Exception as e:           # one broken image must not stop the run
                    entry["status"], entry["reason"] = "error", str(e)
                    if entry["format"] is None:
                        try:
                            h = read_iwi_header(data)
                            entry.update(format="IWI format %d" % h["format"], width=h["width"],
                                         height=h["height"], depth=h["depth"])
                        except Exception:
                            pass


def export_ff(root, writer, report, progress=None):
    """Images with embedded pixels from all fast files."""
    from .images import collect_images, loaded_materials_and_images
    from .loader import walk_fastfile
    from .techset import read_techniqueset_ptr

    files = find_files(root, (".ff",))
    for n, path in enumerate(files, 1):
        rel = str(path.relative_to(root))
        if progress:
            progress("ff %d/%d %s" % (n, len(files), rel))
        try:
            walked = walk_fastfile(path.read_bytes())
            zone = walked["zone"]
            materials, top_images = loaded_materials_and_images(zone, walked["records"], read_techniqueset_ptr)
            _, images = collect_images(materials, top_images, walked["strings"])
        except Exception as e:
            report.append(_entry(rel, "ff", None, status="error", reason="fast file: %s" % e))
            continue
        stop = walked["sequential"]["stoppedAt"]
        if stop is not None:                # (the images of the assets before it are exported)
            report.append(_entry(rel, "ff", None, status="error", reason="fast file read up to asset #%d (%s): %s" % (
                stop["index"], stop["typeName"], stop["reason"])))
        for img in images:
            name = img["name"] or "%s_image_%x" % (path.stem, img["offset"])
            entry = _entry(rel, "ff", name, width=img["width"], height=img["height"],
                           depth=img["depth"], kind={3: "2d", 4: "3d", 5: "cube"}.get(img["mapType"]))
            report.append(entry)
            load_def = img["loadDef"]
            if not load_def or not load_def["resourceSize"]:
                entry["status"] = "skipped"
                entry["reason"] = "no pixel data in the fast file (loaded from .iwd)"
                continue
            try:
                fmt, w, h, depth, kind, surfaces = ff_surfaces(img, zone)
                entry.update(format=fmt, kind=kind)
                pil = [decode_surface(fmt, w, h, s) for s in surfaces]
                entry["status"], entry["files"] = writer.write(name, path.stem, pil, kind)
            except Exception as e:
                entry["status"], entry["reason"] = "error", str(e)


def export_loose(root, writer, report, progress=None):
    """Image files lying in the install folder."""
    Image = require_pillow()
    for path in find_files(root, LOOSE_EXTENSIONS):
        rel = str(path.relative_to(root))
        name = path.stem
        entry = _entry(rel, "loose", name)
        report.append(entry)
        try:
            data = path.read_bytes()
            if path.suffix.lower() == ".iwi":
                fmt, w, h, depth, kind, surfaces = iwi_surfaces(data)
                entry.update(format=fmt, width=w, height=h, depth=depth, kind=kind)
                images = [decode_surface(fmt, w, h, s) for s in surfaces]
            else:
                img = Image.open(io.BytesIO(data))
                entry.update(format=img.format, width=img.width, height=img.height, depth=1,
                             kind="2d")
                img = img.convert("RGBA") if img.mode in ("P", "PA", "1", "CMYK") or \
                    "transparency" in img.info else img
                images = [img]
            entry["status"], entry["files"] = writer.write(name, path.name, images, entry["kind"])
        except Exception as e:
            entry["status"], entry["reason"] = "error", str(e)


def export_all_images(root, out_dir, progress=None, language=DEFAULT_LANGUAGE):
    """Run all three sources. Returns the report entries."""
    require_pillow()
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    writer = ImageWriter(out_dir)
    report = []
    export_iwd(root, writer, report, progress, language)
    export_ff(root, writer, report, progress)
    export_loose(root, writer, report, progress)
    return report
