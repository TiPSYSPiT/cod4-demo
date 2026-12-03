"""The game's player animation indices (entity / player state legsAnim, torsoAnim) -> animation names
(cod4-demo).

legsAnim / torsoAnim are indices into the "multiplayer" anim tree (bit 0x200 toggles when the same
animation restarts). The tree is compiled at load time from two rawfiles of common_mp.ff:
    animtrees/multiplayer.atr   the tree: blocks { } of animation names, ": complete / additive ..."
    mp/playeranim.script        the player animation script: "both / legs / torso <anim>" lines
Compilation (KisakCOD script/scr_animtree.cpp, bgame/bg_animation_mp.cpp):
  - only animations the scripts reference are kept (AnimTreeParseInternal: bIgnore), except inside
    blocks marked "complete"; a block stays when anything in it stays (an empty referenced block
    gets a "void" child)
  - the referenced names: every animation of playeranim.script plus "torso", "legs", "turning"
    (BG_FindAnims); no GSC script of the game uses the multiplayer tree
  - numbering (Scr_CreateAnimationTree): root 0, the file's top block 1; the children of a block
    get consecutive indices in the order the script VM lists them - the reverse of the file order,
    because GetVariable inserts at the front - first the non-additive ones, then the additive
    blocks; each block's own children get the next free range, depth first in that order.
"""

import re

TOGGLE = 0x200


def _tokens(text):
    text = re.sub(r"//[^\n]*", "", text)
    text = re.sub(r"/\*.*?\*/", "", text, flags=re.S)
    lines = []
    for line in text.splitlines():
        toks = re.findall(r"[{}:]|[^\s{}:]+", line)
        if toks:
            lines.append(toks)
    return lines


def parse_atr(text):
    """-> root node {name, children: [node], flags: set} in file order (leaves have children None)"""
    root = {"name": "root", "children": [], "flags": set()}
    stack = [root]
    pending = None
    for toks in _tokens(text):
        i = 0
        while i < len(toks):
            t = toks[i]
            if t == "{":
                if pending is None:
                    raise ValueError("block without a name")
                pending["children"] = []
                stack.append(pending)
                pending = None
            elif t == "}":
                stack.pop()
                pending = None
            elif t == ":":
                if pending is not None:
                    pending["flags"] = {x.lower() for x in toks[i + 1:]}
                i = len(toks)
                continue
            else:
                pending = {"name": t.lower(), "children": None, "flags": set()}
                stack[-1]["children"].append(pending)
            i += 1
    return root


def script_anims(text):
    """names of all animations playeranim.script plays (after LEGS / TORSO / BOTH)"""
    names = set()
    for toks in _tokens(text):
        for k, t in enumerate(toks[:-1]):
            if t.lower() in ("both", "legs", "torso"):
                names.add(toks[k + 1].lower())
    return names | {"torso", "legs", "turning"}


def _filter(node, names, complete):
    """the kept children of a block (AnimTreeParseInternal), file order"""
    kept = []
    for ch in node["children"]:
        ignore = not complete and ch["name"] not in names
        if ch["children"] is None:
            if not ignore:
                kept.append({"name": ch["name"], "children": None, "flags": ch["flags"]})
            continue
        sub_complete = complete or ("complete" in ch["flags"] and not ignore)
        kids = _filter(ch, names, sub_complete)
        if not kids and not ignore:
            kids = [{"name": "void_loop" if "loopsync" in ch["flags"] else "void", "children": None, "flags": set()}]
        if kids:
            kept.append({"name": ch["name"], "children": kids, "flags": ch["flags"]})
    return kept


def number(root_kept, reverse=True):
    """-> list index -> {name, parent, kind leaf|block} as Scr_CreateAnimationTree assigns them"""
    out = {0: {"name": "root", "parent": -1, "block": True}}

    def create(children, child_index, parent_index):
        order = list(reversed(children)) if reverse else list(children)   # script VM sibling order
        idx = child_index
        free = child_index + len(order)
        for additive in (False, True):
            for ch in order:
                is_block = ch["children"] is not None
                if not is_block:
                    if additive:
                        continue
                    out[idx] = {"name": ch["name"], "parent": parent_index, "block": False}
                    idx += 1
                    continue
                if ("additive" in ch["flags"]) != additive:
                    continue
                me = idx
                free = create(ch["children"], free, me)
                out[me] = {"name": ch["name"], "parent": parent_index, "block": True}
                idx += 1
        return free

    size = create(root_kept, 1, 0)
    return [out[i] for i in range(size)]


# Measured correction: the demos' torso indices (fire, reload and throw events against the torso
# animation the server sent) sit 15 lower than this reconstruction gives, while every legs index
# matches. The difference lies in the turret blocks numbered in between (mounted SAW gunner, never
# used on the sample maps): 15 = the leaves of the three prone sub-blocks, which are left out here.
# Which turret entries the game really omits is not known; no other animation depends on it.
EMPTY_BLOCKS = {"pronesawgunner_aim_15down", "pronesawgunner_aim_level", "pronesawgunner_aim_15up"}


def _empty(nodes):
    for n in nodes:
        if n["children"] is not None:
            if n["name"] in EMPTY_BLOCKS:
                n["children"] = []
            else:
                _empty(n["children"])


def anim_table(atr_text, script_text):
    """-> (list of {name, parent, block}, set of referenced names)"""
    names = script_anims(script_text)
    tree = parse_atr(atr_text)
    kept = _filter(tree, names, False)
    _empty(kept)
    return number(kept), names


# ---- the player animation script's data per animation (bg_animation_mp.cpp BG_ParseCommands) ----
MOVETYPES = ["", "idle", "idlecr", "idleprone", "walk", "walkbk", "walkcr", "walkcrbk", "walkprone", "walkpronebk",
             "run", "runbk", "runcr", "runcrbk", "turnright", "turnleft", "turnrightcr", "turnleftcr", "climbup",
             "climbdown", "sprint", "mantle_root", "mantle_up_57", "mantle_up_51", "mantle_up_45", "mantle_up_39",
             "mantle_up_33", "mantle_up_27", "mantle_up_21", "mantle_over_high", "mantle_over_mid", "mantle_over_low",
             "flinch_forward", "flinch_backward", "flinch_left", "flinch_right", "stumble_forward", "stumble_backward",
             "stumble_walk_forward", "stumble_walk_backward", "stumble_crouch_forward", "stumble_crouch_backward",
             "stumble_sprint_forward"]
SECTIONS = ("defines", "animations", "canned_animations", "statechanges", "events")


def script_meta(text):
    """animation name -> {blend, movetypes, events, strafe} as the game derives them when it parses
    mp/playeranim.script a second time (BG_FinalizePlayerAnims -> BG_AnimParseAnimScript):
      blend      initialLerp in ms: 30 for an animation of the fireweapon event, a command's
                 "blendtime N" overrides; the last command wins; None = not set (-1 in the game)
      movetypes  the movetypes (ANIMATIONS section) whose legs / both commands play it
      events     the events (EVENTS section) whose commands play it
      strafe     "left" / "right" when a command is under a "strafing left / right" condition"""
    meta = {}
    section, stack = None, []           # stack of block headers inside the section
    for toks in _tokens(text):
        head = toks[0].lower()
        if len(toks) == 1 and head in SECTIONS:
            section, stack = head, []
            continue
        if head == "{":
            continue
        if head == "}":
            if stack:
                stack.pop()
            continue
        # a block header is a line followed by "{" (on the next line in this script)
        part = head if head in ("both", "legs", "torso") else None
        if part is None:
            stack.append(" ".join(toks).lower())
            continue
        if section not in ("animations", "events") or len(toks) < 2:
            continue
        name = toks[1].lower()
        m = meta.setdefault(name, {"blend": None, "movetypes": set(), "events": set(), "strafe": None})
        rest = [t.lower() for t in toks[2:]]
        if section == "animations":
            # STATE x / movetype / conditions
            movetype = stack[1] if len(stack) > 1 else None
            if movetype in MOVETYPES and part != "torso":
                m["movetypes"].add(movetype)
            cond = stack[2] if len(stack) > 2 else ""
            if "strafing left" in cond:
                m["strafe"] = "left"
            elif "strafing right" in cond:
                m["strafe"] = "right"
        else:
            event = stack[0] if stack else None
            if event:
                m["events"].add(event)
            if event == "fireweapon":
                m["blend"] = 30
        if "blendtime" in rest and rest.index("blendtime") + 1 < len(rest):
            m["blend"] = int(rest[rest.index("blendtime") + 1])
    for m in meta.values():
        m["movetypes"] = sorted(m["movetypes"], key=MOVETYPES.index)
        m["events"] = sorted(m["events"])
    return meta
