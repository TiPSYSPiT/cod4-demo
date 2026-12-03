"""MaterialTechniqueSet (asset type 5) with its techniques, passes and shaders.

Read like the engine does (KisakCOD database/db_load.cpp; structs in
gfx_d3d/r_material.h and r_gfx.h):

MaterialTechniqueSet, 148 bytes (r_material.h:500)          Load_MaterialTechniqueSet, db_load.cpp:2543
    0x00  ptr   name
    0x04  u8    worldVertFormat, hasBeenUploaded, unused (+1 padding)
    0x08  ptr   remappedTechniqueSet     set at run time, nothing in the stream
    0x0C  ptr   techniques[34]           TECHNIQUE_COUNT (r_material.h:51)
    -> name\\0, then per technique pointer in order: -1 the technique follows,
       0 none, else a reference to a technique loaded before
       (Load_MaterialTechniquePtr, db_load.cpp:2510: DB_ConvertOffsetToPointer)

MaterialTechnique, 8 bytes + 20 per pass (r_material.h:357)  Load_MaterialTechnique, db_load.cpp:2439
    0x00  ptr   name
    0x04  u16   flags, passCount
    0x08  MaterialPass passArray[passCount]
    -> the passes' data, pass by pass, and only then the technique's name\\0

MaterialPass, 20 bytes (r_material.h:345)                    Load_MaterialPass, db_load.cpp:2393
    0x00  ptr   vertexDecl               MaterialVertexDeclaration, 100 bytes (r_material.h:295)
    0x04  ptr   vertexShader             MaterialVertexShader, 16 bytes (r_material.h:308)
    0x08  ptr   pixelShader              MaterialPixelShader, 16 bytes
    0x0C  u8    perPrimArgCount, perObjArgCount, stableArgCount, customSamplerFlags
    0x10  ptr   args                     MaterialShaderArgument[sum of the three counts], 8 bytes
    -> vertexDecl (-1: follows; else a reference), vertexShader, pixelShader
       (the same), then the arguments if the pointer is not null

Material{Vertex,Pixel}Shader, 16 bytes                       Load_MaterialVertexShader, db_load.cpp:2257
    0x00  ptr   name
    0x04  ptr   prog.vs / prog.ps        the Direct3D object, set at run time
    0x08  ptr   prog.loadDef.program     u32[programSize]: the compiled shader (D3D9 bytecode)
    0x0C  u16   prog.loadDef.programSize, loadForRenderer
    -> name\\0, then the program if its pointer is not null (4-byte aligned)

MaterialShaderArgument, 8 bytes (r_material.h:339)           Load_MaterialArgumentDef, db_load.cpp:2321
    0x00  u16   type (MTL_ARG_*, r_material.h:67), dest
    0x04  u32   literalConst pointer / codeConst / codeSampler / nameHash
    -> for the types 1 and 7 (literal vertex / pixel constant): -1 four floats
       follow, else a reference to four floats loaded before

Everything is allocated in the virtual block with 4-byte alignment except
the strings (1). The technique set struct itself is in the temp block
(Load_MaterialTechniqueSetPtr, db_load.cpp:2554). A ',name' placeholder (a
technique set of another zone) is the struct with all pointers null; nearly
every zone starts with two of them (",sm2/2d" and ",2d").

References inside technique sets have kinds of their own (refs.py): a
technique pointer can only refer to a technique, a shader pointer to a
shader. Their targets are recorded with the walker, so a complete read can
be checked: every reference must land on the start of such a struct.
"""

import re
import struct

from .assets import ASSET_TECHNIQUESET, AssetParseError
from .blockwalk import BLOCK_TEMP, BLOCK_VIRTUAL, StreamWalker
from .zone import PTR_FOLLOWING, PTR_INSERT, PTR_NULL

TECHSET_SIZE = 148
TECHNIQUE_COUNT = 34
TECHNIQUE_HEADER_SIZE = 8
PASS_SIZE = 20
VERTEX_DECL_SIZE = 100
SHADER_SIZE = 16
ARGUMENT_SIZE = 8
LITERAL_SIZE = 16                   # float[4]
MTL_ARG_LITERAL_VERTEX_CONST, MTL_ARG_LITERAL_PIXEL_CONST = 1, 7
MAX_PASSES = 16
MAX_PROGRAM_DWORDS = 1 << 16        # programSize is a u16

TECHNIQUE, VERTEX_DECL, VERTEX_SHADER, PIXEL_SHADER, LITERAL = "technique", "vertexDecl", "vertexShader", "pixelShader", "literal"

_NAME_RE = re.compile(r"^[\x21-\x7e][\x20-\x7e]*$")


def _name(text, what):
    if not isinstance(text, str) or not _NAME_RE.match(text) or len(text) > 256:
        raise AssetParseError("Implausible %s name %r" % (what, str(text)[:64]))
    return text


def _pointer(w, ptr, kind, reader):
    """A pointer that is null, followed by its data (-1) or a reference to data loaded before."""
    if ptr == PTR_NULL:
        return None
    if ptr == PTR_FOLLOWING:
        return reader(w)
    if ptr == PTR_INSERT:
        raise AssetParseError("A %s pointer cannot be an insert pointer" % kind)
    return w.ref(ptr, kind)


def _read_vertex_decl(w):
    pos = w.load(VERTEX_DECL_SIZE, 4, (VERTEX_DECL, None))
    return {"offset": pos, "streamCount": w.zone[pos]}


def _read_shader(w, kind):
    r, zone = w.r, w.zone
    pos = w.load(SHADER_SIZE, 4)
    alloc = w.last
    name_ptr, _object, program_ptr, program_size, load_for_renderer = struct.unpack_from("<3I2H", zone, pos)
    name = w.xstring(name_ptr, 256)
    if isinstance(name, str):
        _name(name, kind)
    if alloc is not None:
        alloc[3] = (kind, name if isinstance(name, str) else None)
    program = None
    if program_ptr != PTR_NULL:             # any non-null value: the program follows (db_load.cpp:2219, 2230)
        if program_size == 0 or 4 * program_size > r.remaining():
            raise AssetParseError("Implausible shader program size %d" % program_size)
        program = w.load(4 * program_size, 4)
    return {"offset": pos, "name": name, "program": program, "programSize": program_size,
            "loadForRenderer": load_for_renderer}


def _read_arguments(w, count):
    zone = w.zone
    pos = w.load(ARGUMENT_SIZE * count, 4)
    args = []
    for i in range(count):
        arg_type, dest, value = struct.unpack_from("<2HI", zone, pos + ARGUMENT_SIZE * i)
        arg = {"type": arg_type, "dest": dest, "value": value}
        if arg_type in (MTL_ARG_LITERAL_VERTEX_CONST, MTL_ARG_LITERAL_PIXEL_CONST):
            if value == PTR_FOLLOWING:
                lit = w.load(LITERAL_SIZE, 4, (LITERAL, None))
                arg["value"] = list(struct.unpack_from("<4f", zone, lit))
            elif value != PTR_NULL:
                arg["value"] = w.ref(value, LITERAL)
        args.append(arg)
    return args


def read_technique(w):
    """A MaterialTechnique at the walker position (Load_MaterialTechnique, db_load.cpp:2439)."""
    r, zone = w.r, w.zone
    pos = r.pos
    if TECHNIQUE_HEADER_SIZE > r.remaining():
        raise AssetParseError("Technique exceeds the zone")
    name_ptr, flags, pass_count = struct.unpack_from("<I2H", zone, pos)
    if not 1 <= pass_count <= MAX_PASSES:
        raise AssetParseError("Implausible technique pass count %d" % pass_count)
    w.load(TECHNIQUE_HEADER_SIZE + PASS_SIZE * pass_count, 4)
    alloc = w.last
    passes = []
    for i in range(pass_count):
        p = pos + TECHNIQUE_HEADER_SIZE + PASS_SIZE * i
        decl_ptr, vs_ptr, ps_ptr, per_prim, per_obj, stable, sampler_flags, args_ptr = struct.unpack_from("<3I4BI", zone, p)
        entry = {
            "vertexDecl": _pointer(w, decl_ptr, VERTEX_DECL, _read_vertex_decl),
            "vertexShader": _pointer(w, vs_ptr, VERTEX_SHADER, lambda w_: _read_shader(w_, VERTEX_SHADER)),
            "pixelShader": _pointer(w, ps_ptr, PIXEL_SHADER, lambda w_: _read_shader(w_, PIXEL_SHADER)),
            "perPrimArgCount": per_prim, "perObjArgCount": per_obj, "stableArgCount": stable,
            "customSamplerFlags": sampler_flags, "args": [],
        }
        if args_ptr != PTR_NULL:            # any non-null value: the arguments follow (db_load.cpp:2414)
            entry["args"] = _read_arguments(w, per_prim + per_obj + stable)
        passes.append(entry)
    name = w.xstring(name_ptr, 256)
    if isinstance(name, str):
        _name(name, "technique")
    if alloc is not None:
        alloc[3] = (TECHNIQUE, name if isinstance(name, str) else None)
    return {"offset": pos, "name": name, "flags": flags, "passes": passes}


def read_techniqueset(w):
    """A MaterialTechniqueSet at the walker position, in the block the walker is in (the temp
    block when it is loaded through a pointer). Returns the record without "allocs"."""
    r, zone = w.r, w.zone
    start = r.pos
    if TECHSET_SIZE > r.remaining():
        raise AssetParseError("Technique set exceeds the zone")
    name_ptr = struct.unpack_from("<I", zone, start)[0]
    world_vert_format = zone[start + 4]
    pointers = struct.unpack_from("<%dI" % TECHNIQUE_COUNT, zone, start + 12)
    if name_ptr in (PTR_NULL, PTR_INSERT) or world_vert_format > 32:
        raise AssetParseError("Not a technique set")
    w.load(TECHSET_SIZE, 4, None, ASSET_TECHNIQUESET if w.block == BLOCK_TEMP else None)
    w.push(BLOCK_VIRTUAL)
    name = w.xstring(name_ptr, 256)
    if isinstance(name, str):
        _name(name, "techniqueset")
    techniques = [_pointer(w, ptr, TECHNIQUE, read_technique) for ptr in pointers]
    w.pop()
    return {"type": ASSET_TECHNIQUESET, "typeName": "techniqueset", "name": name if isinstance(name, str) else None,
            "nameRef": name["ref"] if isinstance(name, dict) else None,
            "offset": start, "end": r.pos, "worldVertFormat": world_vert_format,
            "placeholder": not any(pointers) and isinstance(name, str) and name.startswith(","),
            "techniques": techniques}


def read_techniqueset_ptr(w, ptr):
    """A technique set behind a pointer of another asset (Load_MaterialTechniqueSetPtr,
    db_load.cpp:2554): the struct goes to the temp block, an insert pointer gets its slot."""
    w.push(BLOCK_TEMP)
    slot = w.insert_slot(ptr)
    rec = read_techniqueset(w)
    if slot is not None and rec["name"]:
        slot[3] = rec["name"].encode("latin-1")
    w.pop()
    return rec


def read_techniqueset_asset(r):
    """A top-level technique set for the sequential parser (assets.parse_assets_sequential)."""
    w = StreamWalker(r)
    w.push(BLOCK_TEMP)
    rec = read_techniqueset(w)
    w.pop()
    rec.update(allocs=w.allocs, stringRefs=w.refs)
    return rec
