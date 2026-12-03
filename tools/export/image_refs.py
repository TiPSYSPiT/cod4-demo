"""Image references of materials (cod4-demo).

The linker stores every image once. A material that uses an image an earlier material loaded holds a
reference instead (db_load.cpp Load_GfxImagePtr -> DB_ConvertOffsetToAlias): the virtual block
offset of the pointer that loaded it - the image field of the earlier material's texture table
(MaterialTextureDef.u.image, +8 of the 12-byte def), the 4-byte slot of an insert pointer
(DB_InsertPointer), or the asset list's entry of an image that is an asset of its own. The extraction
leaves such an image unnamed ("image": null, "imageRef": the pointer). The parser's sequential pass
placed every one of these targets when it read the zone (cod4ff/images.py: the image fields and slots
are reference targets of the kind "image"), so the reference is looked up, not searched for:

    image_name(res, pointer)            the name of the image a reference points to
    name_image_refs(res, materials)     fills the unnamed images of the extraction's material records

Without this, the second material of a tree (the birch's canopy, the palm's bark) had no texture and
was drawn as a solid block (docs/asset-audit.md).
"""

from parser_hooks import string_at


def image_name(res, ptr):
    """The name of the image a material's image reference points to (None: not a reference the pass placed).
    res: an opened fast file (parser_hooks.open_file). The target is the image record the pass read where the
    image was loaded; an image whose own name is a reference to a string stored before has that string's text;
    a ',name' placeholder (an image of another zone) keeps its comma."""
    v = res["strings"].get(ptr, "image")
    if v is not None:
        img = v[1]
        return img.get("name") or (string_at(res, img["nameRef"]) if img.get("nameRef") else None)
    i = res["slots"].index(ptr)                 # an image that is an entry of the asset list
    return res["slots"].names.get(i) if i is not None else None


def name_image_refs(res, materials):
    """Fill in the unnamed images of the extraction's materials (info.json "materials" records, changed in
    place): an image used by reference ("imageRef") gets the name of the image the reference points to,
    marked "imageFrom": "reference"; an image whose name is a string reference the extraction left open
    ("imageNameRef") that string, marked "name reference".
    -> {"references": distinct image references of the materials, "resolved": of these, the ones that name
    an image, "texturesNamed": texture slots filled}"""
    refs, resolved, named = {}, set(), 0
    for m in materials:
        for t in m.get("textures") or []:
            if t.get("image"):
                continue
            if t.get("imageRef"):
                ptr = t["imageRef"]
                if ptr not in refs:
                    refs[ptr] = image_name(res, ptr)
                if refs[ptr]:
                    t["image"] = refs[ptr]
                    t["imageFrom"] = "reference"
                    resolved.add(ptr)
                    named += 1
            elif t.get("imageNameRef"):
                text = string_at(res, t["imageNameRef"])
                if text:
                    t["image"] = text
                    t["imageFrom"] = "name reference"
                    named += 1
    return {"references": len(refs), "resolved": len(resolved), "texturesNamed": named}
