"""A list of all materials with their technique set, textures and constants.

Materials are stored where they are first used: inside menus, models and
effects. The sequential parser read every one of them (images.
loaded_materials_and_images). A texture that an earlier material already
loaded is a reference to the image field of that material's texture table
(images.read_material records these fields as reference targets: ("image",
image record)) or to the image's entry of the asset list; the parser placed
every such target, so the reference is looked up.
"""

import json
import struct

from .images import loaded_materials_and_images
from .refs import IMAGE
from .techset import read_techniqueset_ptr

CONSTANT_SIZE = 32
SAMPLERS = {2: "colorMap", 5: "normalMap", 8: "specularMap"}


def _image_name(image, strings):
    """Name of an image record; its name can be a reference to a string stored earlier."""
    if image["name"]:
        return image["name"]
    value = strings.get(image["nameRef"]) if image["nameRef"] else None
    return value.decode("latin-1") if isinstance(value, bytes) else None


def _target_image_name(target, strings):
    """Name of the image a reference target stands for: ("image", image record), the value of a
    texture table's image field or of an image's insert slot (images.read_material)."""
    if isinstance(target, tuple) and len(target) == 2 and target[0] == "image":
        return _image_name(target[1], strings)
    return None


def _constants(zone, offset, count):
    out = []
    for i in range(count if offset is not None else 0):
        o = offset + i * CONSTANT_SIZE
        name = zone[o + 4:o + 16].split(b"\0", 1)[0].decode("latin-1")
        out.append({"name": name, "value": [round(v, 6) for v in struct.unpack_from("<4f", zone, o + 16)]})
    return out


def build_materials(zone, records, strings, slots):
    """records: the records of the sequential pass. Returns (list of material dicts, stats)."""
    materials, _ = loaded_materials_and_images(zone, records, read_techniqueset_ptr)
    out = []
    stats = {"materials": 0, "textures": 0, "unnamedImages": 0}
    for rec in sorted(materials, key=lambda m: m["offset"]):
        name = rec["name"] or (strings.get(rec["nameRef"]) or b"").decode("latin-1") or None
        textures = []
        for t in rec["textures"] or []:
            image = None
            if t["image"]:
                image = _image_name(t["image"], strings)
            elif t["imageRef"]:
                image = _target_image_name(strings.get(t["imageRef"], IMAGE), strings) or slots.name(t["imageRef"])
            stats["textures"] += 1
            stats["unnamedImages"] += image is None
            textures.append({"sampler": SAMPLERS.get(t["semantic"], "%s..%s" % (t["nameStart"], t["nameEnd"])),
                             "semantic": t["semantic"], "image": image})
        o = rec["offset"]
        out.append({
            "name": name, "techniqueSet": slots.name(rec["techsetRef"]) if rec["techsetRef"] else
            (rec["techniqueSet"] or {}).get("name"),
            "gameFlags": zone[o + 4], "sortKey": zone[o + 5], "textureAtlas": [zone[o + 6], zone[o + 7]],
            "surfaceTypeBits": struct.unpack_from("<I", zone, o + 16)[0],
            "textures": textures, "constants": _constants(zone, rec["constantsOffset"], rec["constantCount"]),
        })
        stats["materials"] += 1
    return out, stats


def materials_json(materials):
    return (json.dumps(materials, indent=1, ensure_ascii=False) + "\n").encode("utf-8")
