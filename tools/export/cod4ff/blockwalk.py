"""The stream walker: reading asset data the way the game's loader does, and
recording where every piece of it is placed in the zone's memory blocks.

The engine (database/db_stream.cpp, db_stream_load.cpp) loads a zone into
nine memory blocks (assettypes.XFILE_BLOCK_NAMES) with one write position
each:

  DB_PushStreamPos(block)   make `block` the current block (db_stream.cpp:31)
  DB_PopStreamPos()         back to the block before; when the block left is
                            the temp block (0), its position is set back to
                            where it was at the push (db_stream.cpp:71-78),
                            so the temp block only ever holds what the asset
                            being loaded needs
  DB_AllocStreamPos(mask)   round the current position up to mask + 1 bytes
                            (db_stream.cpp:85-90); every array and struct
                            behind a pointer is allocated with its own
                            alignment: 1 (strings, bytes), 2 (shorts), 4 (the
                            default), 16 (vertices, collision nodes) or 128
  Load_Stream(...)          copy the next bytes of the stream to the current
                            position and advance it (db_stream_load.cpp:5-29);
                            in the runtime block (1) nothing is read, the
                            bytes are only reserved
  DB_InsertPointer()        4 bytes, aligned to 4, in the virtual block: the
                            slot of an "insert" pointer (-2), which later
                            references to that asset point to
                            (db_stream.cpp:100-109)

Rule for asset structs (database/db_load.cpp): every Load_<Type>Ptr /
Load_<Type>Handle pushes the temp block for the struct itself (the game
copies it into its asset pool) and the Load_<Type> behind it pushes the
virtual block for everything the struct points to. StringTable and
XModelPieces are the two types that stay in the block they are loaded from.

A walker records one entry per allocation:

    [alignment, size, zone offset, value]            in the virtual block
    [alignment, size, zone offset, value, tag]       tagged

value: True for a string, bytes / a dict / a tuple for a reference target
(refs.py), None otherwise. The tag says where a tagged entry lives: an asset
type id or "temp" / "loadDef" (temp block), "vertex", "index", "runtime", or
one of refs.VIRTUAL_STRUCT_TYPES (a named sub-struct in the virtual block).
Two tags are markers without data: PUSH_TEMP / POP_TEMP frame what is loaded
while the temp block is the current one, so that block_sizes() can follow
the temp block's position like the engine does.

StreamWalker is the one walker; BlockWalker (sounds, menus) and
gfxworld._Walk (map geometry, models) are its two older faces and keep their
method names.

String references are returned as {"ref": ptr} and collected in .refs;
they are resolved when the pass is done (refs.StringLookup). BlockMap answers
where a reference to data points in the zone.
"""

from .assets import AssetParseError
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL, is_block_reference, is_inline_pointer

BLOCK_TEMP, BLOCK_RUNTIME, BLOCK_VIRTUAL, BLOCK_VERTEX, BLOCK_INDEX = 0, 1, 4, 7, 8
BLOCK_TAGS = {BLOCK_TEMP: "temp", BLOCK_RUNTIME: "runtime", 2: "largeRuntime", 3: "physicalRuntime",
              5: "large", 6: "physical", BLOCK_VERTEX: "vertex", BLOCK_INDEX: "index"}
_TAG_BLOCKS = {tag: block for block, tag in BLOCK_TAGS.items()}
_TAG_BLOCKS["loadDef"] = BLOCK_TEMP         # an image's GfxImageLoadDef (images.py)
PUSH_TEMP, POP_TEMP = "push0", "pop0"


class StreamWalker:
    """Reads at self.r and records the allocations (self.allocs; None: not recorded)."""

    def __init__(self, r, record=True):
        self.r = r
        self.zone = r.data
        self.allocs = [] if record else None
        self.refs = []
        self.block = BLOCK_VIRTUAL          # the asset list is loaded in the virtual block
        self._pushed = []

    # ---- the engine's stream calls -------------------------------------

    def push(self, block):
        """DB_PushStreamPos."""
        self._pushed.append(self.block)
        self.block = block
        if block == BLOCK_TEMP and self.allocs is not None:
            self.allocs.append([0, 0, self.r.pos, None, PUSH_TEMP])

    def pop(self):
        """DB_PopStreamPos."""
        if self.block == BLOCK_TEMP and self.allocs is not None:
            self.allocs.append([0, 0, self.r.pos, None, POP_TEMP])
        self.block = self._pushed.pop()

    def alloc(self, alignment, size, pos, value=None, tag=None):
        """Record an allocation of the current block (DB_AllocStreamPos + Load_Stream)."""
        if self.allocs is None:
            return None
        if tag is None and self.block != BLOCK_VIRTUAL:
            tag = BLOCK_TAGS[self.block]
        entry = [alignment, size, pos, value] if tag is None else [alignment, size, pos, value, tag]
        self.allocs.append(entry)
        return entry

    def insert_slot(self, ptr, value=None):
        """The pointer slot of an insert pointer (DB_InsertPointer: always in the virtual block)."""
        if ptr == PTR_INSERT and self.allocs is not None:
            entry = [4, 4, self.r.pos, value, "insertSlot"]
            self.allocs.append(entry)
            return entry
        return None

    def load(self, size, alignment=4, value=None, tag=None):
        """Allocate and load size bytes at the reader position; returns their zone offset."""
        pos = self.r.pos
        if size > self.r.remaining():
            raise AssetParseError("Data of %d bytes exceeds the zone" % size)
        entry = self.alloc(alignment, size, pos, value, tag)
        self.r.skip(size)
        self.last = entry
        return pos

    def xstring(self, ptr, max_len=None):
        """Load_XString (db_load.cpp:987): text for -1, None for null, else {"ref": ptr}."""
        if ptr == PTR_FOLLOWING:
            pos = self.r.pos
            b = self.r.cbytes(max_len)
            self.alloc(1, len(b) + 1, pos, True)
            return b.decode("latin-1")
        if ptr == PTR_NULL:
            return None
        if ptr == PTR_INSERT:
            raise AssetParseError("A string pointer cannot be an insert pointer")
        return self.ref(ptr)

    def ref(self, ptr, target="string"):
        ref = {"ref": ptr, "target": target}
        self.refs.append(ref)
        return ref

    def asset_ref(self, ptr):
        """A pointer to an asset stored earlier: its insert slot stands for the name."""
        return self.ref(ptr, "struct")


class BlockWalker(StreamWalker):
    """The walker of the sound and menu readers (always recording, in the virtual block)."""

    def __init__(self, r):
        super().__init__(r)
        self.asset_refs = []        # (pointer, asset kind): references kept only to check the layout with

    def alloc(self, alignment, size, pos, value=None, tag=None):
        self.allocs.append([alignment, size, pos, value] if tag is None else [alignment, size, pos, value, tag])

    def struct(self, size, tag, alignment=4):
        """Read a sub-struct (tagged, see refs.VIRTUAL_STRUCT_TYPES)."""
        pos = self.r.pos
        raw = self.r.read_bytes(size)
        self.allocs.append([alignment, size, pos, None, tag])
        return raw

    def asset_struct(self, size, asset_type):
        """Read an asset struct; whether it is in the virtual block depends on its type."""
        pos = self.r.pos
        raw = self.r.read_bytes(size)
        self.allocs.append([4, size, pos, None, asset_type])
        return raw

    def pointers(self, count, tag):
        """Read an inline pointer array (tagged)."""
        if count * 4 > self.r.remaining():
            raise AssetParseError("Pointer array exceeds zone data")
        self.allocs.append([4, 4 * count, self.r.pos, None, tag])
        return [self.r.u32() for _ in range(count)]

    def string(self, ptr):
        """A string pointer: text, None for null, or {"ref": ptr}."""
        if is_inline_pointer(ptr):
            pos = self.r.pos
            b = self.r.cbytes()
            self.alloc(1, len(b) + 1, pos, True)
            return b.decode("latin-1")
        if ptr == PTR_NULL:
            return None
        if is_block_reference(ptr):
            return self.ref(ptr)
        raise AssetParseError("Invalid string pointer 0x%08X" % ptr)


def alloc_block(alloc, virtual_tags):
    """Block index of an allocation entry (None for a temp marker)."""
    if len(alloc) < 5:
        return BLOCK_VIRTUAL
    tag = alloc[4]
    if tag in (PUSH_TEMP, POP_TEMP):
        return None
    if tag in virtual_tags:
        return BLOCK_VIRTUAL
    return _TAG_BLOCKS.get(tag, BLOCK_TEMP)     # an asset type id: the struct is in the temp block


def place(allocs, start=None, pos=None):
    """Replay allocation entries like the loader and yield (block, offset, entry) for each one.

    start: {block: position} to begin with (default 0 everywhere); pos: a dict that receives the
    position of every block at the end. The virtual, vertex and index blocks only grow. The temp
    block is set back at every POP_TEMP to where it was at the matching PUSH_TEMP; temp entries
    outside such a pair (readers that are not on the walker's push / pop yet) just add up.
    """
    from .refs import VIRTUAL_STRUCT_TYPES
    if pos is None:
        pos = {}
    pos.update(start or {})
    saved = []
    for alloc in allocs:
        block = alloc_block(alloc, VIRTUAL_STRUCT_TYPES)
        if block is None:
            if alloc[4] == PUSH_TEMP:
                saved.append(pos.get(BLOCK_TEMP, 0))
            elif saved:
                pos[BLOCK_TEMP] = saved.pop()
            continue
        alignment = alloc[0]
        p = (pos.get(block, 0) + alignment - 1) // alignment * alignment
        pos[block] = p + alloc[1]
        yield block, p, alloc


def block_sizes(allocs, start=None):
    """The size each block needs for these allocations: ({block: position at the end},
    {block: highest position reached}). For the temp block the second one is what counts (see
    place()); where a reader does not frame its temp data yet, it is an upper bound.
    """
    pos = {}
    high = dict(start or {})
    for block, p, alloc in place(allocs, start, pos):
        if p + alloc[1] > high.get(block, 0):
            high[block] = p + alloc[1]
    return pos, high


class BlockMap:
    """Where the sequential pass placed what it read: its allocations replayed like the loader
    (place() - the replay that gives the zone header's block sizes), kept to answer where a
    reference to data loaded before points in the zone (the engine's DB_ConvertOffsetToPointer:
    a pointer into an array - a brush's sides, a side's plane, a surface's shared vertices).

    records: the pass's records in list order; data_start: the virtual block offset of the
    first asset's data (assetnames.AssetSlots.data_start). The map is built on first use.
    """

    def __init__(self, records, data_start, temp_start=16):
        self._records, self._start = records, {BLOCK_TEMP: temp_start, BLOCK_VIRTUAL: data_start}
        self._virtual = self._starts = self._buffers = None

    def _build(self):
        buffers, virtual = {BLOCK_VERTEX: {}, BLOCK_INDEX: {}}, []
        allocs = [a for rec in self._records for a in rec["allocs"]]
        for block, p, alloc in place(allocs, self._start):
            if not alloc[1]:
                continue
            if block in buffers:
                buffers[block][p] = (alloc[2], alloc[1])
            elif block == BLOCK_VIRTUAL:
                virtual.append((p, alloc[1], alloc[2], alloc[4] if len(alloc) > 4 else None))
        virtual.sort(key=lambda v: v[0])
        self._virtual, self._starts, self._buffers = virtual, [v[0] for v in virtual], buffers

    def buffers(self, block):
        """{block offset: (zone offset, size)} of the arrays of the vertex (7) or index (8) block."""
        if self._buffers is None:
            self._build()
        return self._buffers[block]

    def zone_offset(self, ptr):
        """The zone offset of the data a reference into the virtual block points to, or None
        (not such a reference, a target the pass did not read, or the 4-byte slot of an insert
        pointer, which has no bytes in the stream: see slot_owner)."""
        hit = self._hit(ptr)
        if hit is None or hit[3] == "insertSlot" or hit[2] is None:
            return None
        return hit[2] + hit[4]

    def slot_owner(self, ptr):
        """For a reference to the slot of an insert pointer: the zone offset right behind the
        struct that was loaded through it (where the slot was allocated), else None."""
        hit = self._hit(ptr)
        return hit[2] if hit is not None and hit[3] == "insertSlot" and hit[4] == 0 else None

    def _hit(self, ptr):
        import bisect
        if not is_block_reference(ptr):
            return None
        block, off = ((ptr - 1) >> 28) & 0xF, (ptr - 1) & 0x0FFFFFFF
        if block != BLOCK_VIRTUAL:
            return None
        if self._virtual is None:
            self._build()
        i = bisect.bisect_right(self._starts, off) - 1
        if i < 0:
            return None
        p, size, zone_pos, tag = self._virtual[i]
        return (p, size, zone_pos, tag, off - p) if p <= off < p + size else None


def resolve(value, strings, slots=None):
    """Replace {"ref": ptr} values (also inside lists/dicts).

    strings is a refs.StringLookup; slots an assetnames.AssetSlots for
    references to asset list entries. Unresolvable references become None
    and are counted. Returns (resolved value, number of unresolved references).
    """
    if isinstance(value, dict):
        if "ref" in value and set(value) <= {"ref", "target", "kind"}:
            target = value.get("target", "string")
            if target == "struct" and slots is not None:
                name = slots.name(value["ref"])
                if name is not None:
                    return name, 0
            b = strings.get(value["ref"], target)
            if b is None:
                return None, 1
            if isinstance(b, bytes):
                return b.decode("latin-1"), 0
            return resolve(b, strings, slots)   # e.g. the tokens of a reused expression
        out, missing = {}, 0
        for k, v in value.items():
            out[k], m = resolve(v, strings, slots)
            missing += m
        return out, missing
    if isinstance(value, (list, tuple)):
        out, missing = [], 0
        for v in value:
            r, m = resolve(v, strings, slots)
            out.append(r)
            missing += m
        return (out if isinstance(value, list) else tuple(out)), missing
    return value, 0


def asset_name(ptr, strings, slots):
    """The name a handle that refers to an asset loaded before stands for (a Material, XModel
    or effect handle: the engine's DB_ConvertOffsetToAlias): the name of the asset list entry
    or of the asset loaded through the field or insert slot it points to. None: null, an inline
    pointer, or a target the pass did not read. A ',name' placeholder's name keeps its comma."""
    if not is_block_reference(ptr):
        return None
    name, _missing = resolve({"ref": ptr, "target": "struct"}, strings, slots)
    return name if isinstance(name, str) else None
