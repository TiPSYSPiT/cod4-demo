"""The small world assets of a map zone: ComWorld, GameWorldMp, GameWorldSp.

Readers for the sequential parser, on the stream walker (blockwalk.py), in the
order of the game's loader (KisakCOD database/db_load.cpp).

ComWorld, 16 bytes (xanim/xanim.h:435)                     Load_ComWorld, db_load.cpp:4804
    0x00  ptr   name
    0x04  int   isInUse
    0x08  u32   primaryLightCount
    0x0C  ptr   primaryLights            ComPrimaryLight[primaryLightCount], 68 bytes each
                                         (xanim.h:418; its last field, 0x40, is ptr defName)
    -> name\\0, the lights (4-byte aligned), then light by light its defName\\0
       (Load_ComPrimaryLight :4782)
    The struct is in the temp block (Load_ComWorldPtr :4819).

GameWorldMp, 4 bytes: ptr name -> name\\0                   Load_GameWorldMp, db_load.cpp:3672
    The struct is in the temp block (Load_GameWorldMpPtr :3712).

GameWorldSp, 44 bytes (game/g_bsp.h:5)                     Load_GameWorldSp, db_load.cpp:3661
    0x00  ptr   name
    0x04  PathData path, 40 bytes (game/pathnode.h)        Load_PathData :3618
          0x00  u32   nodeCount
          0x04  ptr   nodes              pathnode_t[nodeCount], 128 bytes each
          0x08  ptr   basenodes          pathbasenode_t[nodeCount], 16 bytes each: in the
                                         RUNTIME block, 16-byte aligned, no bytes in the stream
          0x0C  u32   chainNodeCount
          0x10  ptr   chainNodeForNode   u16[nodeCount]                               [2]
          0x14  ptr   nodeForChainNode   u16[nodeCount]                               [2]
          0x18  int   visBytes
          0x1C  ptr   pathVis            u8[visBytes]                                 [1]
          0x20  int   nodeTreeCount
          0x24  ptr   nodeTree           pathnode_tree_t[nodeTreeCount], 16 bytes each
    -> name\\0; the nodes, then node by node its links (pathlink_s[totalLinkCount], 12 bytes;
       the pointer is at 0x40 of the node, the count a u16 at 0x3E; Load_pathnode_constant_t
       :3456); the base nodes (runtime); chainNodeForNode; nodeForChainNode; pathVis; the tree
       nodes, then tree node by tree node (Load_pathnode_tree_t :3562): a leaf (axis < 0) its
       u16 node list [2] (Load_pathnode_tree_nodes_t :3504), an inner node its two children,
       each a pointer to a pathnode_tree_t that follows (-1) or was loaded before
       (Load_pathnode_tree_ptr :3515).
    None of the array pointers is a reference except a tree node's children.
    The struct is in the temp block (Load_GameWorldSpPtr :3681).
"""

import re
import struct

from .assets import AssetParseError
from .blockwalk import BLOCK_RUNTIME, BLOCK_TEMP, BLOCK_VIRTUAL
from .xmodelstream import AssetWalk
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL

ASSET_COMWORLD, ASSET_GAMEWORLD_SP, ASSET_GAMEWORLD_MP = 12, 13, 14
COMWORLD_SIZE = 16
PRIMARY_LIGHT_SIZE = 68
GAMEWORLD_SP_SIZE = 44
GAMEWORLD_MP_SIZE = 4
PATHNODE_SIZE = 128
PATHLINK_SIZE = 12
PATHBASENODE_SIZE = 16
TREE_NODE_SIZE = 16
MAX_TREE_DEPTH = 64

_NAME_RE = re.compile(r"^[\x21-\x7e][\x20-\x7e]*$")


def _u32(zone, pos):
    return struct.unpack_from("<I", zone, pos)[0]


def _follows(ptr):
    return PTR_FOLLOWING if ptr != PTR_NULL else PTR_NULL


def _begin(r, size, asset_type, what):
    zone, start = r.data, r.pos
    if start + size > len(zone):
        raise AssetParseError("%s exceeds the zone" % what)
    name_ptr = _u32(zone, start)
    if name_ptr in (PTR_NULL, PTR_INSERT):
        raise AssetParseError("Not a %s (name pointer)" % what)
    w = AssetWalk(zone, start)
    w.push(BLOCK_TEMP)
    w.struct(size, asset_type)
    w.push(BLOCK_VIRTUAL)
    name = w.string(name_ptr)
    if name is not None and not _NAME_RE.match(name):
        raise AssetParseError("Implausible %s name %r" % (what, name[:64]))
    return w, name, (name_ptr if name is None else None)


def _end(r, w, rec):
    w.pop()
    w.pop()
    r.pos = w.r.pos
    rec.update(end=r.pos, allocs=w.allocs, stringRefs=w.refs, dataRefs=w.data_refs, assetRefs=w.asset_refs)
    return rec


def read_comworld_asset(r):
    """A top-level ComWorld (asset type 12) for the sequential parser."""
    zone, start = r.data, r.pos
    w, name, name_ref = _begin(r, COMWORLD_SIZE, ASSET_COMWORLD, "ComWorld")
    in_use, count, lights_ptr = struct.unpack_from("<iII", zone, start + 4)
    if count > 4096:
        raise AssetParseError("Implausible ComWorld light count %d" % count)
    lights = w.array(_follows(lights_ptr), count, PRIMARY_LIGHT_SIZE)
    defs = []
    for i in range(count if lights is not None else 0):
        defs.append(w.string(_u32(zone, lights + i * PRIMARY_LIGHT_SIZE + 64)))
    return _end(r, w, {"type": ASSET_COMWORLD, "typeName": "comworld", "name": name, "nameRef": name_ref,
                       "offset": start, "primaryLightCount": count, "primaryLightsAt": lights,
                       "lightDefs": defs})


def read_gameworld_mp_asset(r):
    """A top-level GameWorldMp (asset type 14) for the sequential parser."""
    start = r.pos
    w, name, name_ref = _begin(r, GAMEWORLD_MP_SIZE, ASSET_GAMEWORLD_MP, "GameWorldMp")
    return _end(r, w, {"type": ASSET_GAMEWORLD_MP, "typeName": "gameworld_mp", "name": name,
                       "nameRef": name_ref, "offset": start})


def read_gameworld_sp_asset(r):
    """A top-level GameWorldSp (asset type 13) for the sequential parser."""
    zone, start = r.data, r.pos
    w, name, name_ref = _begin(r, GAMEWORLD_SP_SIZE, ASSET_GAMEWORLD_SP, "GameWorldSp")
    (node_count, nodes_ptr, base_ptr, chain_count, chain_ptr, node_for_chain_ptr, vis_bytes, vis_ptr,
     tree_count, tree_ptr) = struct.unpack_from("<4I2IiIiI", zone, start + 4)
    if node_count > 1 << 16 or not 0 <= vis_bytes <= 1 << 28 or not 0 <= tree_count <= 1 << 20:
        raise AssetParseError("Implausible GameWorldSp path data")
    nodes = w.array(_follows(nodes_ptr), node_count, PATHNODE_SIZE)
    for i in range(node_count if nodes is not None else 0):
        node = nodes + i * PATHNODE_SIZE
        link_count = struct.unpack_from("<H", zone, node + 62)[0]
        w.array(_follows(_u32(zone, node + 64)), link_count, PATHLINK_SIZE)
    if base_ptr != PTR_NULL:
        # DB_PushStreamPos(1): reserved in the runtime block, nothing of it is in the stream
        w.push(BLOCK_RUNTIME)
        w.alloc(16, PATHBASENODE_SIZE * node_count, w.r.pos)
        w.pop()
    w.array(_follows(chain_ptr), node_count, 2, 2)
    w.array(_follows(node_for_chain_ptr), node_count, 2, 2)
    w.array(_follows(vis_ptr), vis_bytes, 1, 1)
    tree = w.array(_follows(tree_ptr), tree_count, TREE_NODE_SIZE)
    for i in range(tree_count if tree is not None else 0):
        _tree_node(w, tree + i * TREE_NODE_SIZE, 0)
    return _end(r, w, {"type": ASSET_GAMEWORLD_SP, "typeName": "gameworld_sp", "name": name,
                       "nameRef": name_ref, "offset": start, "nodeCount": node_count, "nodesAt": nodes,
                       "nodeTreeCount": tree_count})


def _tree_node(w, node, depth):
    """What a pathnode_tree_t points to (Load_pathnode_tree_info_t, db_load.cpp:3548)."""
    zone = w.zone
    if depth > MAX_TREE_DEPTH:
        raise AssetParseError("Path node tree is too deep")
    axis = struct.unpack_from("<i", zone, node)[0]
    if axis < 0:
        count, ptr = struct.unpack_from("<iI", zone, node + 8)
        w.array(_follows(ptr), count, 2, 2)
        return
    for k in range(2):
        child = w.array(_u32(zone, node + 8 + 4 * k), 1, TREE_NODE_SIZE)     # (-1: follows; else a reference)
        if child is not None:
            _tree_node(w, child, depth + 1)
