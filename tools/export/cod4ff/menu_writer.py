"""Write menus as .menu source (the syntax of the game's menu files).

    {
        menuDef
        {
            name            "main"
            rect            0 0 640 480 0 0
            visible         1
            onOpen          { "exec" "..." ; }
            itemDef
            {
                name        "button"
                type        1
                text        "@MENU_PLAY"
                visible     when ( dvarbool( "ui_x" ) == 1 );
                action      { "play" "mouse_click" ; }
            }
        }
    }

Keywords are the game's own (menu_tables.py, from iw3mp.exe). Values that
are default or empty are left out. Event scripts are stored in the fast
file as the token string the parser produced ("play" "mouse_click" ;),
which is valid source inside { }. Expressions are stored as a token list
in infix order (see expression()).

The source files' #include / #define macros are not kept by the linker, so
the output has everything expanded. The original file names of menus that
were loaded through a .txt menu list are not stored either; each such menu
is written to <folder of the list>/<menu name>.menu.

Source style (source_style=True, --menu-files): the layout of the stock
files, with named constants, plain action scripts and the stock file names
(see menu_layout.py). The files then need ui/menudef.h like the originals.
"""

import re

from .menu_layout import (HORIZONTAL_ALIGNS, ITEM_TYPES, OWNER_DRAWS, TEXT_ALIGNS, TEXT_FONTS, TEXT_STYLES, VERTICAL_ALIGNS,
                          WINDOW_BORDERS, WINDOW_STYLES, group_menus)
from .menu_tables import ITEM_KEYWORDS, MENU_KEYWORDS, OPERATORS
from .weapons import format_float

OP_RIGHTPAREN = 1
OP_LEFTPAREN = 16
OP_FIRSTFUNCTION = 23

# windowDef_t.staticFlags
MENU_FLAGS = ((0x1000000, "popup"), (0x2000000, "outOfBoundsClick"),
              (0x4000000, "legacySplitScreenScale"), (0x20000000, "hiddenDuringScope"),
              (0x10000000, "hiddenDuringFlashbang"), (0x40000000, "hiddenDuringUI"))
ITEM_FLAGS = ((0x100000, "decoration"), (0x800000, "autowrapped"), (0x200000, "horizontalscroll"))
WINDOW_VISIBLE = 0x4                   # dynamicFlags: "visible 1"
# itemDef_s.dvarFlags -> keyword for the enableDvar string
DVAR_FLAG_KEYWORDS = ((0x1, "enableDvar"), (0x2, "disableDvar"), (0x4, "showDvar"),
                      (0x8, "hideDvar"), (0x10, "focusDvar"))
ITEM_TYPE_LISTBOX, ITEM_TYPE_SLIDER, ITEM_TYPE_MULTI = 6, 10, 12

UNRESOLVED = "<unresolved>"
KEY_COLUMN = 20                        # value column in source style (tab width 4)
_SCRIPT_TOKEN_RE = re.compile(r'"(?:\\.|[^"\\])*"|;|[^\s;"]+')
_PLAIN_WORD_RE = re.compile(r"^[A-Za-z0-9_./\-]+$")


def quote(text):
    if text is None:
        return '"%s"' % UNRESOLVED
    return '"%s"' % text.replace("\\", "\\\\").replace('"', '\\"')


def num(value):
    return format_float(value) if isinstance(value, float) else str(value)


def expression(tokens):
    """Token list -> source text, e.g. ( dvarstring( "fs_game" ) == "" ).

    The stored tokens start with the opening parenthesis of "when(" /
    "exp ...(" but not its closing one; a function token includes its own
    "(" and is closed by a ")" token. Missing closing parentheses are added.
    """
    out = []
    depth = 0
    for kind, value in tokens:
        if kind == "op":
            name = _operator(value)
            if value >= OP_FIRSTFUNCTION:
                out.append(name + "(")
                depth += 1
            else:
                out.append(name)
                depth += {OP_LEFTPAREN: 1, OP_RIGHTPAREN: -1}.get(value, 0)
        elif kind == "int":
            out.append(str(value))
        elif kind == "float":
            out.append(format_float(value))
        elif kind == "string":
            out.append(quote(value))
        else:
            out.append(UNRESOLVED)
    out += [")"] * max(0, depth)
    return " ".join(out)


def _operator(index):
    return OPERATORS[index] if 0 <= index < len(OPERATORS) else "op%d" % index


def script_statements(script):
    """A stored token string ("play" "x" ; ...) as statements without needless quotes."""
    statements, current = [], []
    for token in _SCRIPT_TOKEN_RE.findall(script):
        if token == ";":
            statements.append(current)
            current = []
            continue
        if len(token) > 2 and token[0] == '"' and _PLAIN_WORD_RE.match(token[1:-1]):
            token = token[1:-1]
        current.append(token)
    statements.append(current)
    return [" ".join(s) + ";" for s in statements if s]


class _Out:
    def __init__(self, keywords, source_style=False):
        self.lines = []
        self.keywords = keywords
        self.unresolved = 0
        self.source_style = source_style

    def line(self, depth, text):
        self.lines.append("\t" * depth + text)

    def kv(self, depth, key, *values):
        assert key in self.keywords, key
        if self.source_style:
            tabs = max(1, (KEY_COLUMN - len(key) + 3) // 4)
            self.line(depth, (key + "\t" * tabs + " ".join(values)).rstrip())
        else:
            self.line(depth, ("%-20s" % key + " ".join(values)).rstrip())

    def string(self, depth, key, value):
        if value is None:
            return
        self.kv(depth, key, quote(value))

    def script(self, depth, key, value):
        if value is None:
            return
        if not self.source_style:
            self.kv(depth, key, "{ %s }" % value.strip())
            return
        assert key in self.keywords, key
        self.line(depth, key)
        self.line(depth, "{")
        for statement in script_statements(value):
            self.line(depth + 1, statement)
        self.line(depth, "}")

    def inline_script(self, value):
        """The body of an execKey handler."""
        if self.source_style:
            return "{ %s }" % " ".join(script_statements(value or ""))
        return "{ %s }" % (value or "").strip()

    def symbol(self, depth, key, value, names):
        """A number that has a named constant in source style."""
        if value != 0:
            self.kv(depth, key, names.get(value, num(value)) if self.source_style else num(value))

    def number(self, depth, key, value, default=0):
        if value != default:
            self.kv(depth, key, num(value))

    def color(self, depth, key, rgba, default=(0.0, 0.0, 0.0, 0.0)):
        if tuple(rgba) != default:
            self.kv(depth, key, *(num(c) for c in rgba))

    def exp(self, depth, what, tokens):
        if tokens:
            self.kv(depth, "exp", "%s %s;" % (what, expression(tokens)))


def _window(o, depth, win, is_item):
    o.string(depth, "name", win.get("name"))
    x, y, w, h, ha, va = win["rect"]
    if o.source_style:
        o.kv(depth, "rect", num(x), num(y), num(w), num(h),
             HORIZONTAL_ALIGNS.get(ha, num(ha)), VERTICAL_ALIGNS.get(va, num(va)))
    else:
        o.kv(depth, "rect", *(num(v) for v in (x, y, w, h, ha, va)))
    o.string(depth, "group", win.get("group")) if is_item else None
    o.symbol(depth, "style", win["style"], WINDOW_STYLES)
    o.symbol(depth, "border", win["border"], WINDOW_BORDERS)
    o.number(depth, "borderSize" if not is_item else "bordersize", win["borderSize"], 0.0)
    o.symbol(depth, "ownerdraw", win["ownerDraw"], OWNER_DRAWS)
    o.number(depth, "ownerdrawFlag", win["ownerDrawFlags"])
    o.color(depth, "forecolor", win["foreColor"], (1.0, 1.0, 1.0, 1.0))
    o.color(depth, "backcolor", win["backColor"])
    o.color(depth, "bordercolor", win["borderColor"])
    o.color(depth, "outlinecolor", win["outlineColor"])
    o.string(depth, "background", win.get("background"))
    for bit, key in (ITEM_FLAGS if is_item else MENU_FLAGS):
        if win["staticFlags"] & bit:
            o.kv(depth, key)
    if win.get("visibleExp"):
        o.kv(depth, "visible", "when %s;" % expression(win["visibleExp"]))
    elif win["dynamicFlags"] & WINDOW_VISIBLE:
        o.kv(depth, "visible", "1")


def _key_handlers(o, depth, handlers):
    for key, script in handlers or []:
        if key is None:
            continue
        if 32 < key < 127 and chr(key) not in '"\\':
            o.kv(depth, "execKey", quote(chr(key)), o.inline_script(script))
        else:
            o.kv(depth, "execKeyInt", str(key), o.inline_script(script))


def menu_lines(menu, depth=1, source_style=False):
    """Source lines of one menuDef."""
    o = _Out(MENU_KEYWORDS, source_style)
    o.line(depth, "menuDef")
    o.line(depth, "{")
    d = depth + 1
    _window(o, d, menu, False)
    o.number(d, "fullscreen", menu["fullScreen"])
    o.color(d, "focuscolor", menu["focusColor"])
    o.color(d, "disablecolor", menu["disableColor"])
    o.number(d, "fadeClamp", menu["fadeClamp"], 0.0)
    o.number(d, "fadeCycle", menu["fadeCycle"])
    o.number(d, "fadeAmount", menu["fadeAmount"], 0.0)
    o.number(d, "fadeInAmount", menu["fadeInAmount"], 0.0)
    o.number(d, "blurWorld", menu["blurRadius"], 0.0)
    o.string(d, "soundLoop", menu.get("soundName"))
    o.string(d, "allowedBinding", menu.get("allowedBinding"))
    o.script(d, "onOpen", menu.get("onOpen"))
    o.script(d, "onClose", menu.get("onClose"))
    o.script(d, "onESC", menu.get("onESC"))
    _key_handlers(o, d, menu.get("onKey"))
    o.exp(d, "rect X", menu.get("rectXExp"))
    o.exp(d, "rect Y", menu.get("rectYExp"))
    lines = o.lines
    for item in menu.get("items") or []:
        if isinstance(item, dict) and "rect" in item:
            lines += item_lines(item, d, source_style)
    lines.append("\t" * depth + "}")
    return lines


def item_lines(item, depth, source_style=False):
    o = _Out(ITEM_KEYWORDS, source_style)
    o.line(depth, "itemDef")
    o.line(depth, "{")
    d = depth + 1
    _window(o, d, item, True)
    o.symbol(d, "type", item["type"], ITEM_TYPES)
    o.string(d, "text", item.get("text"))
    if item["itemFlags"] & 0x1:
        o.kv(d, "textsavegame")
    if item["itemFlags"] & 0x2:
        o.kv(d, "textcinematicsubtitle")
    o.symbol(d, "textfont", item["fontEnum"], TEXT_FONTS)
    o.number(d, "align", item["alignment"])
    o.symbol(d, "textalign", item["textAlignMode"], TEXT_ALIGNS)
    o.number(d, "textalignx", item["textalignx"], 0.0)
    o.number(d, "textaligny", item["textaligny"], 0.0)
    o.number(d, "textscale", item["textscale"], 0.0)
    o.symbol(d, "textstyle", item["textStyle"], TEXT_STYLES)
    o.number(d, "gamemsgwindowindex", item["gameMsgWindowIndex"])
    o.number(d, "gamemsgwindowmode", item["gameMsgWindowMode"])
    o.string(d, "dvar", item.get("dvar"))
    o.string(d, "dvarTest", item.get("dvarTest"))
    for bit, key in DVAR_FLAG_KEYWORDS:
        if item["dvarFlags"] & bit and item.get("enableDvar") is not None:
            o.kv(d, key, o.inline_script(item["enableDvar"]))
    o.string(d, "focusSound", item.get("focusSound"))
    if item["type"] != ITEM_TYPE_LISTBOX:
        o.number(d, "special", item["special"], 0.0)
    _type_data(o, d, item)
    for key in ("mouseEnterText", "mouseExitText", "mouseEnter", "mouseExit", "onFocus",
                "leaveFocus", "action"):
        o.script(d, key, item.get(key))
    o.script(d, "accept", item.get("onAccept"))
    _key_handlers(o, d, item.get("onKey"))
    o.exp(d, "text", item.get("textExp"))
    o.exp(d, "material", item.get("materialExp"))
    o.exp(d, "rect X", item.get("rectXExp"))
    o.exp(d, "rect Y", item.get("rectYExp"))
    o.exp(d, "rect W", item.get("rectWExp"))
    o.exp(d, "rect H", item.get("rectHExp"))
    o.exp(d, "forecolor A", item.get("forecolorAExp"))
    o.line(depth, "}")
    return o.lines


def _type_data(o, d, item):
    data = item.get("typeData")
    if not isinstance(data, dict):
        return
    if "listBox" in data:
        lb = data["listBox"]
        o.number(d, "feeder", item["special"], 0.0)
        o.number(d, "elementwidth", lb["elementWidth"], 0.0)
        o.number(d, "elementheight", lb["elementHeight"], 0.0)
        o.number(d, "elementtype", lb["elementStyle"])
        if lb["columns"]:
            o.kv(d, "columns", str(len(lb["columns"])),
                 *(" ".join(str(v) for v in col) for col in lb["columns"]))
        if lb["notselectable"]:
            o.kv(d, "notselectable")
        if lb["noScrollBars"]:
            o.kv(d, "noscrollbars")
        if lb["usePaging"]:
            o.kv(d, "usepaging")
        o.color(d, "selectBorder", lb["selectBorder"])
        o.color(d, "disablecolor", lb["disableColor"])
        o.string(d, "selectIcon", lb.get("selectIcon"))
        o.script(d, "doubleclick", lb.get("onDoubleClick"))
    elif "editField" in data:
        ef = data["editField"]
        if item["type"] == ITEM_TYPE_SLIDER and item.get("dvar") is not None:
            o.kv(d, "dvarFloat", quote(item["dvar"]),
                 *(num(ef[k]) for k in ("defVal", "minVal", "maxVal")))
        o.number(d, "maxChars", ef["maxChars"])
        o.number(d, "maxCharsGotoNext", ef["maxCharsGotoNext"])
        o.number(d, "maxPaintChars", ef["maxPaintChars"])
    elif "multi" in data:
        mu = data["multi"]
        if mu["strDef"]:
            pairs = ["%s %s" % (quote(a), quote(b)) for a, b in zip(mu["dvarList"], mu["dvarStr"])]
            o.kv(d, "dvarStrList", "{ %s }" % " ".join(pairs))
        else:
            pairs = ["%s %s" % (quote(a), num(v)) for a, v in zip(mu["dvarList"], mu["dvarValue"])]
            o.kv(d, "dvarFloatList", "{ %s }" % " ".join(pairs))
    elif "enumDvarName" in data:
        o.string(d, "dvarEnumList", data["enumDvarName"])


def menu_file(menus, source_style=False):
    """A .menu file with the given menus."""
    lines = ['#include "ui/menudef.h"', ""] if source_style else []
    lines.append("{")
    for m in menus:
        lines += menu_lines(m, 1, source_style)
    lines.append("}")
    return ("\n".join(lines) + "\n").encode("cp1252", errors="replace")


def menu_list_file(paths):
    """A .txt menu list that loads the given .menu files."""
    lines = ["{"] + ['\tloadMenu { "%s" }' % p for p in paths] + ["}"]
    return ("\n".join(lines) + "\n").encode("cp1252", errors="replace")


def build_menu_output(records, strings, slots, ui_folder, source_style=False):
    """Create .menu (and .txt menu list) files for the menu list / menu records.

    References are resolved with the StringLookup; what stays unresolved is
    written as "<unresolved>" or left out, and counted. source_style: stock
    file layout and readable values (see the module docstring); a menu list
    without menus then becomes an empty file, which is what mod.csv expects.
    Returns (infos, files, stats).
    """
    from .blockwalk import resolve
    from .extraction import safe_path

    files, infos = [], []
    used = set()
    stats = {"menuLists": 0, "menus": 0, "items": 0, "unresolvedRefs": 0}

    def add(path, data):
        base, n = path, 2
        while path.lower() in used:
            dot = base.rfind(".")
            path = "%s~%d%s" % (base[:dot], n, base[dot:])
            n += 1
        used.add(path.lower())
        files.append({"path": path, "data": data})
        return path

    for rec in records:
        menus, missing = resolve(rec["menus"], strings, slots)
        name, missing_name = resolve(rec["name"], strings, slots)
        missing += missing_name
        menus = [m for m in menus if isinstance(m, dict) and "rect" in m]
        # ',name' placeholders stand for menus of another zone: nothing to write
        external = [m["name"][1:] for m in menus if (m.get("name") or "").startswith(",")]
        menus = [m for m in menus if not (m.get("name") or "").startswith(",")]
        stats["menus"] += len(menus)
        stats["items"] += sum(len(m["items"]) for m in menus if isinstance(m["items"], list))
        stats["unresolvedRefs"] += missing
        info = {"type": rec["typeName"], "name": name, "menus": [m.get("name") for m in menus],
                "externalMenus": external, "files": [], "unresolvedRefs": missing}
        infos.append(info)
        if rec["typeName"] == "menulist":
            stats["menuLists"] += 1
            list_name = name or "menulist_%x.txt" % rec["offset"]
            if list_name.lower().endswith(".menu"):
                data = menu_file(menus, source_style) if menus or not source_style else b""
                info["files"].append(add("raw/" + safe_path(list_name), data))
            else:
                folder = list_name.replace("\\", "/").rsplit("/", 1)[0] if "/" in list_name else ui_folder
                paths = []
                groups = (group_menus(menus, folder) if source_style else
                          [("%s/%s.menu" % (folder, m.get("name") or "menu_%d" % i), [m])
                           for i, m in enumerate(menus)])
                for path, group in groups:
                    p = add("raw/" + safe_path(path), menu_file(group, source_style))
                    info["files"].append(p)
                    paths.append(p[len("raw/"):])
                info["files"].append(add("raw/" + safe_path(list_name), menu_list_file(paths)))
        else:
            for i, m in enumerate(menus):
                menu_name = m.get("name") or "menu_%x" % rec["offset"]
                info["files"].append(add("raw/%s/%s.menu" % (ui_folder, safe_path(menu_name)),
                                         menu_file([m])))
    return infos, files, stats
