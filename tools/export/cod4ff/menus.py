"""Menus: MenuList (asset type 20) and menuDef_t (type 21) -> .menu source files.

A menu list names a set of menus ("ui_mp/code.txt"); its menus are stored
inline behind it. Everything a menu needs follows its struct in declaration
order, so a menu list can be read completely, which also lets the
sequential parser continue behind it.

Block layout (see blockwalk.py): the MenuList and menuDef_t structs are
asset structs (temp block); items, arrays, expressions, key handlers, type
data and strings are in the virtual block.

windowDef_t, 156 bytes
    0x00  ptr    name
    0x04  rect   rect          float x, y, w, h; int horzAlign, vertAlign
    0x1C  rect   rectClient
    0x34  ptr    group
    0x38  int    style, border, ownerDraw, ownerDrawFlags
    0x48  float  borderSize
    0x4C  u32    staticFlags, dynamicFlags
    0x54  int    nextTime
    0x58  float  foreColor[4], backColor[4], borderColor[4], outlineColor[4]
    0x98  ptr    background    (Material)
menuDef_t, 284 bytes
    0x00  window
    0x9C  ptr    font;  int fullScreen, itemCount, fontIndex, cursorItem, fadeCycle
    0xB4  float  fadeClamp, fadeAmount, fadeInAmount, blurRadius
    0xC4  ptr    onOpen, onClose, onESC (scripts), onKey (ItemKeyHandler list)
    0xD4  stmt   visibleExp
    0xDC  ptr    allowedBinding, soundName;  int imageTrack
    0xE8  float  focusColor[4], disableColor[4]
    0x108 stmt   rectXExp, rectYExp
    0x118 ptr    items         itemDef_s*[itemCount]
itemDef_s, 372 bytes
    0x00  window
    0x9C  rect   textRect
    0xB4  int    type, dataType, alignment, fontEnum, textAlignMode
    0xC8  float  textalignx, textaligny, textscale
    0xD4  int    textStyle, gameMsgWindowIndex, gameMsgWindowMode
    0xE0  ptr    text;  u32 itemFlags;  ptr parent (never stored)
    0xEC  ptr    mouseEnterText, mouseExitText, mouseEnter, mouseExit, action,
                 onAccept, onFocus, leaveFocus, dvar, dvarTest (strings)
    0x114 ptr    onKey;  ptr enableDvar;  int dvarFlags;  ptr focusSound (sound asset)
    0x124 float  special;  int cursorPos
    0x12C ptr    typeData      listBoxDef_s / editFieldDef_s / multiDef_s / enum dvar name
    0x130 int    imageTrack
    0x134 stmt   visibleExp, textExp, materialExp, rectXExp, rectYExp,
                 rectWExp, rectHExp, forecolorAExp
statement_s, 8 bytes: int numEntries; ptr entries (expressionEntry*[numEntries])
expressionEntry, 12 bytes: int type (0 operator, 1 operand);
    operator: int op;  operand: int dataType (0 int, 1 float, 2 string); value
ItemKeyHandler, 12 bytes: int key; ptr action; ptr next
"""

import struct

from .assetnames import _placeholder
from .assets import AssetParseError
from .blockwalk import BLOCK_TEMP, BlockWalker
from .images import read_material_inline
from .sounds import ALIAS_LIST_SIZE, _target, read_alias_list
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL, is_inline_pointer

ASSET_SOUND = 7
ASSET_MENULIST = 20
ASSET_MENU = 21

WINDOW_SIZE = 156
MENU_SIZE = 284
ITEM_SIZE = 372
LISTBOX_SIZE = 340
EDITFIELD_SIZE = 32
MULTI_SIZE = 392
KEY_HANDLER_SIZE = 12
ENTRY_SIZE = 12
MAX_MENUS = 1024
MAX_ITEMS = 1024
MAX_ENTRIES = 4096

ITEM_TYPE_LISTBOX = 6
ITEM_TYPE_MULTI = 12
ITEM_TYPE_DVARENUM = 13
EDITFIELD_TYPES = (0, 4, 9, 10, 11, 14, 16, 17, 18)

EET_OPERATOR, EET_OPERAND = 0, 1
VAL_INT, VAL_FLOAT, VAL_STRING = 0, 1, 2


def _u32(raw, offset):
    return struct.unpack_from("<I", raw, offset)[0]


def _mark(alloc, field, name):
    """Record that the pointer field at alloc+field stands for the asset `name`.

    name can be a {"ref"} value: the asset's name is itself a reference, which
    blockwalk.resolve follows when a later reference lands on this field.
    """
    if alloc is not None and isinstance(name, (str, dict)):
        if not isinstance(alloc[3], dict):
            alloc[3] = {}
        alloc[3][field] = name.encode("latin-1") if isinstance(name, str) else name


def _material(w, ptr):
    """Material behind a pointer: name, {"ref"} or None. Its data is recorded in w."""
    if is_inline_pointer(ptr):
        slot = None
        if ptr == PTR_INSERT:                       # pointer slot for later references
            w.alloc(4, 4, w.r.pos, None)
            w.allocs[-1].append("insertSlot")
            slot = w.allocs[-1]
        name, name_ref, rec = read_material_inline(w.r)
        w.allocs += rec["allocs"]
        if slot is not None and name:
            slot[3] = name.encode("latin-1")
        if name is None and name_ref is not None:
            return w.ref(name_ref)
        return name
    if ptr == PTR_NULL:
        return None
    return w.asset_ref(ptr)


def _sound(w, ptr):
    """Sound alias list behind a pointer (item focusSound): name, {"ref"} or None."""
    if is_inline_pointer(ptr):
        name = _placeholder(w.r.data, w.r.pos, ALIAS_LIST_SIZE)
        if name is not None:                        # ',name': a sound of another zone
            w.push(BLOCK_TEMP)
            w.asset_struct(ALIAS_LIST_SIZE, ASSET_SOUND)
            w.string(PTR_FOLLOWING)
            w.pop()
            return name
        return read_alias_list(w.r, w)["name"]
    if ptr == PTR_NULL:
        return None
    return w.asset_ref(ptr)


def _statement(w, raw, offset):
    """statement_s at raw[offset] -> list of tokens, None, or {"ref"}.

    Tokens: ("op", operator index), ("int", n), ("float", x), ("string", text).
    """
    count, entries_ptr = struct.unpack_from("<iI", raw, offset)
    if count == 0 or entries_ptr == PTR_NULL:
        return None
    if not 0 < count <= MAX_ENTRIES:
        raise AssetParseError("Implausible expression length %d" % count)
    if not is_inline_pointer(entries_ptr):
        return w.asset_ref(entries_ptr)             # the whole expression was stored before
    tokens = []
    ptrs = w.pointers(count, "entries")
    w.allocs[-1][3] = tokens                        # a reference to this array means these tokens
    for p in ptrs:
        if not is_inline_pointer(p):
            tokens.append(("entry", w.asset_ref(p)))
            continue
        etype, a, b = struct.unpack("<iII", w.struct(ENTRY_SIZE, "entry"))
        if etype == EET_OPERATOR:
            tokens.append(("op", a))
        elif etype == EET_OPERAND and a == VAL_INT:
            tokens.append(("int", struct.unpack("<i", struct.pack("<I", b))[0]))
        elif etype == EET_OPERAND and a == VAL_FLOAT:
            tokens.append(("float", struct.unpack("<f", struct.pack("<I", b))[0]))
        elif etype == EET_OPERAND and a == VAL_STRING:
            tokens.append(("string", w.string(b)))
        else:
            raise AssetParseError("Unknown expression entry %d/%d" % (etype, a))
    return tokens


def _key_handlers(w, ptr):
    """ItemKeyHandler list -> [(key, script)]."""
    out = []
    while is_inline_pointer(ptr):
        key, action_ptr, next_ptr = struct.unpack("<iII", w.struct(KEY_HANDLER_SIZE, "keyHandler"))
        out.append((key, w.string(action_ptr)))
        ptr = next_ptr
    if ptr != PTR_NULL:
        out.append((None, w.asset_ref(ptr)))
    return out


def _window(raw):
    """Fields of a windowDef_t (without the pointed-to data)."""
    win = {}
    win["rect"] = struct.unpack_from("<4f2i", raw, 4)
    win["style"], win["border"], win["ownerDraw"], win["ownerDrawFlags"] = \
        struct.unpack_from("<4i", raw, 56)
    win["borderSize"] = struct.unpack_from("<f", raw, 72)[0]
    win["staticFlags"], win["dynamicFlags"] = struct.unpack_from("<2I", raw, 76)
    win["foreColor"] = struct.unpack_from("<4f", raw, 88)
    win["backColor"] = struct.unpack_from("<4f", raw, 104)
    win["borderColor"] = struct.unpack_from("<4f", raw, 120)
    win["outlineColor"] = struct.unpack_from("<4f", raw, 136)
    return win


def _window_data(w, raw, win, alloc=None):
    """The window's name, group and background, in stream order.

    alloc: the struct's alloc if it is in the virtual block (items), so that
    an inline background can be marked as a reference target.
    """
    win["name"] = w.string(_u32(raw, 0))
    win["group"] = w.string(_u32(raw, 52))
    bg_ptr = _u32(raw, 152)
    win["background"] = _material(w, bg_ptr)
    if bg_ptr == PTR_FOLLOWING:
        _mark(alloc, 152, win["background"])


def read_item(w):
    raw = w.struct(ITEM_SIZE, "item")
    item_alloc = w.allocs[-1]
    item = _window(raw)
    item["textRect"] = struct.unpack_from("<4f2i", raw, 156)
    (item["type"], item["dataType"], item["alignment"], item["fontEnum"],
     item["textAlignMode"]) = struct.unpack_from("<5i", raw, 180)
    item["textalignx"], item["textaligny"], item["textscale"] = struct.unpack_from("<3f", raw, 200)
    item["textStyle"], item["gameMsgWindowIndex"], item["gameMsgWindowMode"] = \
        struct.unpack_from("<3i", raw, 212)
    item["itemFlags"] = _u32(raw, 228)
    item["dvarFlags"] = struct.unpack_from("<i", raw, 284)[0]
    item["special"] = struct.unpack_from("<f", raw, 292)[0]
    item["imageTrack"] = struct.unpack_from("<i", raw, 304)[0]
    if not 0 <= item["type"] <= 0x13:
        raise AssetParseError("Implausible item type %d" % item["type"])

    _window_data(w, raw, item, item_alloc)
    item["text"] = w.string(_u32(raw, 224))
    for i, key in enumerate(("mouseEnterText", "mouseExitText", "mouseEnter", "mouseExit",
                             "action", "onAccept", "onFocus", "leaveFocus", "dvar", "dvarTest")):
        item[key] = w.string(_u32(raw, 236 + 4 * i))
    item["onKey"] = _key_handlers(w, _u32(raw, 276))
    item["enableDvar"] = w.string(_u32(raw, 280))
    item["focusSound"] = _sound(w, _u32(raw, 288))
    if _u32(raw, 288) == PTR_FOLLOWING:
        _mark(item_alloc, 288, item["focusSound"])
    item["typeData"] = _type_data(w, item["type"], _u32(raw, 300))
    for i, key in enumerate(("visibleExp", "textExp", "materialExp", "rectXExp", "rectYExp",
                             "rectWExp", "rectHExp", "forecolorAExp")):
        item[key] = _statement(w, raw, 308 + 8 * i)
    return item


def _type_data(w, item_type, ptr):
    """An item's typeData (Load_itemDefData_t, db_load.cpp:5048). The game loads it for the
    list box, edit field, multi and dvar enum types only - for every other type the field's
    value means nothing - and whatever is not null follows in the stream: these pointers are
    never references (Load_listBoxDef_ptr :4963, Load_editFieldDef_ptr, Load_multiDef_ptr)."""
    if ptr == PTR_NULL:
        return None
    if item_type == ITEM_TYPE_DVARENUM:
        return {"enumDvarName": w.string(ptr)}      # the pointer is the string itself (an XString)
    if item_type == ITEM_TYPE_LISTBOX:
        raw = w.struct(LISTBOX_SIZE, "listBox")
        lb_alloc = w.allocs[-1]
        columns = struct.unpack_from("<i", raw, 28)[0]
        if not 0 <= columns <= 16:
            raise AssetParseError("Implausible listbox column count %d" % columns)
        lb = {"elementWidth": struct.unpack_from("<f", raw, 16)[0],
              "elementHeight": struct.unpack_from("<f", raw, 20)[0],
              "elementStyle": struct.unpack_from("<i", raw, 24)[0],
              "columns": [struct.unpack_from("<4i", raw, 32 + 16 * i) for i in range(columns)],
              "notselectable": struct.unpack_from("<i", raw, 292)[0],
              "noScrollBars": struct.unpack_from("<i", raw, 296)[0],
              "usePaging": struct.unpack_from("<i", raw, 300)[0],
              "selectBorder": struct.unpack_from("<4f", raw, 304),
              "disableColor": struct.unpack_from("<4f", raw, 320)}
        lb["onDoubleClick"] = w.string(_u32(raw, 288))
        lb["selectIcon"] = _material(w, _u32(raw, 336))
        if _u32(raw, 336) == PTR_FOLLOWING:
            _mark(lb_alloc, 336, lb["selectIcon"])
        return {"listBox": lb}
    if item_type in EDITFIELD_TYPES:
        vals = struct.unpack("<4f4i", w.struct(EDITFIELD_SIZE, "editField"))
        return {"editField": dict(zip(("minVal", "maxVal", "defVal", "range", "maxChars",
                                        "maxCharsGotoNext", "maxPaintChars", "paintOffset"), vals))}
    if item_type == ITEM_TYPE_MULTI:
        raw = w.struct(MULTI_SIZE, "multi")
        count, str_def = struct.unpack_from("<2i", raw, 384)
        if not 0 <= count <= 32:
            raise AssetParseError("Implausible multi count %d" % count)
        dvar_list = [w.string(p) for p in struct.unpack_from("<32I", raw, 0)]
        dvar_str = [w.string(p) for p in struct.unpack_from("<32I", raw, 128)]
        values = struct.unpack_from("<32f", raw, 256)
        return {"multi": {"count": count, "strDef": str_def, "dvarList": dvar_list[:count],
                          "dvarStr": dvar_str[:count], "dvarValue": list(values[:count])}}
    return None


def read_menu(w, ptr=None):
    """A menuDef_t (an asset: its struct is in the temp block, Load_menuDef_ptr,
    db_load.cpp:5201) with all its items (virtual block, Load_menuDef_t :5162). ptr: the
    pointer it is loaded through (an insert pointer gets its slot)."""
    r = w.r
    start = r.pos
    w.push(BLOCK_TEMP)
    raw = w.asset_struct(MENU_SIZE, ASSET_MENU)
    slot = None
    if ptr == PTR_INSERT:
        w.alloc(4, 4, r.pos, None, "insertSlot")
        slot = w.allocs[-1]
    menu = _window(raw)
    (menu["fullScreen"], menu["itemCount"], menu["fontIndex"], menu["cursorItem"],
     menu["fadeCycle"]) = struct.unpack_from("<5i", raw, 160)
    menu["fadeClamp"], menu["fadeAmount"], menu["fadeInAmount"], menu["blurRadius"] = \
        struct.unpack_from("<4f", raw, 180)
    menu["imageTrack"] = struct.unpack_from("<i", raw, 228)[0]
    menu["focusColor"] = struct.unpack_from("<4f", raw, 232)
    menu["disableColor"] = struct.unpack_from("<4f", raw, 248)
    if not 0 <= menu["itemCount"] <= MAX_ITEMS:
        raise AssetParseError("Implausible item count %d" % menu["itemCount"])

    _window_data(w, raw, menu)
    menu["font"] = w.string(_u32(raw, 156))
    menu["onOpen"] = w.string(_u32(raw, 196))
    menu["onClose"] = w.string(_u32(raw, 200))
    menu["onESC"] = w.string(_u32(raw, 204))
    menu["onKey"] = _key_handlers(w, _u32(raw, 208))
    menu["visibleExp"] = _statement(w, raw, 212)
    menu["allowedBinding"] = w.string(_u32(raw, 220))
    menu["soundName"] = w.string(_u32(raw, 224))
    menu["rectXExp"] = _statement(w, raw, 264)
    menu["rectYExp"] = _statement(w, raw, 272)
    items_ptr = _u32(raw, 280)
    menu["items"] = []
    if menu["itemCount"] and is_inline_pointer(items_ptr):
        for p in w.pointers(menu["itemCount"], "itemArray"):
            menu["items"].append(read_item(w) if is_inline_pointer(p) else w.asset_ref(p))
    elif menu["itemCount"] and items_ptr != PTR_NULL:
        menu["items"] = w.asset_ref(items_ptr)
    menu["offset"] = start
    if slot is not None:
        slot[3] = ("menu", menu.get("name"))
    w.pop()
    return menu


def read_menu_asset(r):
    """A top-level menuDef_t (asset type 21)."""
    w = BlockWalker(r)
    start = r.pos
    menu = read_menu(w)
    return {"type": ASSET_MENU, "typeName": "menu", "name": menu["name"], "offset": start,
            "end": r.pos, "menus": [menu], "allocs": w.allocs, "stringRefs": w.refs,
            "assetRefs": w.asset_refs}


def read_menu_list(r):
    """A MenuList (asset type 20) with all its menus."""
    start = r.pos
    w = BlockWalker(r)
    w.push(BLOCK_TEMP)                  # Load_MenuListPtr, db_load.cpp:5262
    name_ptr, count, menus_ptr = struct.unpack("<IiI", w.asset_struct(12, ASSET_MENULIST))
    if not 0 <= count <= MAX_MENUS or not is_inline_pointer(name_ptr):
        raise AssetParseError("Not a MenuList")
    name = w.string(name_ptr)
    menus = []
    if count and is_inline_pointer(menus_ptr):
        ptrs = w.pointers(count, "menuArray")
        array = w.allocs[-1]
        for i, p in enumerate(ptrs):
            if is_inline_pointer(p):
                menus.append(read_menu(w, p))
                # a later list with the same menu points to this pointer field
                _target(array, 4 * i, ("menu", menus[-1].get("name")))
            else:
                menus.append(w.asset_ref(p))
    elif count and menus_ptr != PTR_NULL:
        raise AssetParseError("MenuList menus are not inline")
    w.pop()
    return {"type": ASSET_MENULIST, "typeName": "menulist", "name": name, "offset": start,
            "end": r.pos, "menus": menus, "allocs": w.allocs, "stringRefs": w.refs,
            "assetRefs": w.asset_refs}
