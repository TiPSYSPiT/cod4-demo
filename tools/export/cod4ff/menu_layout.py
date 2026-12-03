"""How menus are laid out in source form: file names and named constants.

A .txt menu list stores its menus in order, but not the files they came from.
The stock multiplayer UI keeps several menus in one file, so a list of 27
menus can come from 6 files. STOCK_MENU_FILES is that standard layout (file
names only); menus that are not in it get a file of their own.

The constants are the names from the game's ui/menudef.h. Their values were
checked against menus that exist both compiled and as source. A value without
a name stays a number.
"""

STOCK_MENU_FILES = {
    "hud.menu": ("low health", "mantlehint", "cursorhints", "invalidcmdhint", "stance", "compass_old",
                 "dpad", "xpbar", "fullscreenmap", "scorebars", "weaponinfo", "amitalking", "talkers",
                 "killcam", "centerobituary", "scorebar", "holdbreathhint", "gamemessages",
                 "boldgamemessages", "subtitles"),
    "main.menu": ("cdkey_menu", "main", "main_text"),
    "wm_quickmessage.menu": ("quickmessage",),
}
_FILE_OF_MENU = {menu: name for name, menus in STOCK_MENU_FILES.items() for menu in menus}

WINDOW_STYLES = {0: "WINDOW_STYLE_EMPTY", 1: "WINDOW_STYLE_FILLED", 2: "WINDOW_STYLE_GRADIENT",
                 3: "WINDOW_STYLE_SHADER", 4: "WINDOW_STYLE_TEAMCOLOR", 5: "WINDOW_STYLE_DVAR_SHADER",
                 6: "WINDOW_STYLE_LOADBAR"}
WINDOW_BORDERS = {1: "WINDOW_BORDER_FULL", 2: "WINDOW_BORDER_HORZ", 3: "WINDOW_BORDER_VERT",
                  4: "WINDOW_BORDER_KCGRADIENT", 5: "WINDOW_BORDER_RAISED", 6: "WINDOW_BORDER_SUNKEN"}
ITEM_TYPES = {0: "ITEM_TYPE_TEXT", 1: "ITEM_TYPE_BUTTON", 2: "ITEM_TYPE_RADIOBUTTON",
              3: "ITEM_TYPE_CHECKBOX", 4: "ITEM_TYPE_EDITFIELD", 5: "ITEM_TYPE_COMBO",
              6: "ITEM_TYPE_LISTBOX", 7: "ITEM_TYPE_MODEL", 8: "ITEM_TYPE_OWNERDRAW",
              9: "ITEM_TYPE_NUMERICFIELD", 10: "ITEM_TYPE_SLIDER", 11: "ITEM_TYPE_YESNO",
              12: "ITEM_TYPE_MULTI", 13: "ITEM_TYPE_DVARENUM", 14: "ITEM_TYPE_BIND",
              15: "ITEM_TYPE_MENUMODEL", 16: "ITEM_TYPE_VALIDFILEFIELD", 17: "ITEM_TYPE_DECIMALFIELD",
              18: "ITEM_TYPE_UPREDITFIELD", 19: "ITEM_TYPE_GAME_MESSAGE_WINDOW"}
TEXT_FONTS = {0: "UI_FONT_DEFAULT", 1: "UI_FONT_NORMAL", 2: "UI_FONT_BIG", 3: "UI_FONT_SMALL",
              4: "UI_FONT_BOLD", 5: "UI_FONT_CONSOLE", 6: "UI_FONT_OBJECTIVE"}
TEXT_ALIGNS = {0: "ITEM_ALIGN_LEFT", 1: "ITEM_ALIGN_CENTER", 2: "ITEM_ALIGN_RIGHT",
               4: "ITEM_ALIGN_TOP_LEFT", 5: "ITEM_ALIGN_TOP_CENTER", 6: "ITEM_ALIGN_TOP_RIGHT",
               8: "ITEM_ALIGN_MIDDLE_LEFT", 9: "ITEM_ALIGN_MIDDLE_CENTER", 10: "ITEM_ALIGN_MIDDLE_RIGHT",
               12: "ITEM_ALIGN_BOTTOM_LEFT", 13: "ITEM_ALIGN_BOTTOM_CENTER", 14: "ITEM_ALIGN_BOTTOM_RIGHT"}
TEXT_STYLES = {0: "ITEM_TEXTSTYLE_NORMAL", 1: "ITEM_TEXTSTYLE_BLINK", 3: "ITEM_TEXTSTYLE_SHADOWED",
               6: "ITEM_TEXTSTYLE_SHADOWEDMORE", 128: "ITEM_TEXTSTYLE_MONOSPACE"}
HORIZONTAL_ALIGNS = {0: "HORIZONTAL_ALIGN_SUBLEFT", 1: "HORIZONTAL_ALIGN_LEFT", 2: "HORIZONTAL_ALIGN_CENTER",
                     3: "HORIZONTAL_ALIGN_RIGHT", 4: "HORIZONTAL_ALIGN_FULLSCREEN",
                     5: "HORIZONTAL_ALIGN_NOSCALE", 6: "HORIZONTAL_ALIGN_TO640",
                     7: "HORIZONTAL_ALIGN_CENTER_SAFEAREA"}
VERTICAL_ALIGNS = {0: "VERTICAL_ALIGN_SUBTOP", 1: "VERTICAL_ALIGN_TOP", 2: "VERTICAL_ALIGN_CENTER",
                   3: "VERTICAL_ALIGN_BOTTOM", 4: "VERTICAL_ALIGN_FULLSCREEN",
                   5: "VERTICAL_ALIGN_NOSCALE", 6: "VERTICAL_ALIGN_TO480",
                   7: "VERTICAL_ALIGN_CENTER_SAFEAREA"}

OWNER_DRAWS = {5: "CG_PLAYER_AMMO_VALUE", 20: "CG_PLAYER_STANCE", 72: "CG_CURSORHINT", 80: "CG_MANTLE_HINT",
               81: "CG_PLAYER_WEAPON_NAME", 90: "CG_CENTER_MESSAGE", 103: "CG_OFFHAND_WEAPON_ICON_FRAG",
               104: "CG_OFFHAND_WEAPON_ICON_SMOKEFLASH", 105: "CG_OFFHAND_WEAPON_AMMO_FRAG",
               106: "CG_OFFHAND_WEAPON_AMMO_SMOKEFLASH", 112: "CG_PLAYER_LOW_HEALTH_OVERLAY",
               113: "CG_INVALID_CMD_HINT", 117: "CG_PLAYER_WEAPON_AMMO_CLIP_GRAPHIC",
               119: "CG_PLAYER_WEAPON_AMMO_STOCK", 146: "CG_PLAYER_COMPASS_TICKERTAPE_NO_OBJ",
               150: "CG_PLAYER_COMPASS_PLAYER", 151: "CG_PLAYER_COMPASS_BACK", 152: "CG_PLAYER_COMPASS_POINTERS",
               158: "CG_PLAYER_COMPASS_FRIENDS", 159: "CG_PLAYER_COMPASS_MAP", 170: "CG_PLAYER_COMPASS_ENEMIES"}


def group_menus(menus, folder):
    """[(file path, [menus])] in list order; neighbours from one stock file stay together."""
    groups = []
    for i, m in enumerate(menus):
        name = m.get("name") or "menu_%d" % i
        path = "%s/%s" % (folder, _FILE_OF_MENU.get(name.lower(), name + ".menu"))
        if groups and groups[-1][0] == path:
            groups[-1][1].append(m)
        else:
            groups.append((path, [m]))
    return groups
