"""D3D9 shader bytecode (vs_3_0 / ps_3_0) from the fast files: find, name and disassemble (cod4-demo).

The zones carry the game's compiled shaders (MaterialVertexShader / MaterialPixelShader: name, the
D3D object, then GfxVertex/PixelShaderLoadDef {u32 *program; u16 programSize; u16 loadForRenderer}
with the name string and the program dwords following in the stream). The bytecode is the
documented D3D9 token format: version token, CTAB comment (constant table with names), instruction
tokens with destination / source parameter tokens, end token 0x0000FFFF.

Used to read the game's own lighting formulas (docs/findings.md); nothing of it is exported.

    py tools/export/d3dshader.py mp_strike --game "C:/Games/Call of Duty 4"                  list the shaders and their constants
    py tools/export/d3dshader.py mp_strike <name filter> --game "C:/Games/Call of Duty 4"    disassemble the matching shaders
The zone is a map (as export_maps.py finds it) or any other fast file of zone/<language>/ (common_mp ...).
"""

import struct
import sys

OPCODES = {0: 'nop', 1: 'mov', 2: 'add', 3: 'sub', 4: 'mad', 5: 'mul', 6: 'rcp', 7: 'rsq', 8: 'dp3', 9: 'dp4',
           10: 'min', 11: 'max', 12: 'slt', 13: 'sge', 14: 'exp', 15: 'log', 16: 'lit', 17: 'dst', 18: 'lrp',
           19: 'frc', 20: 'm4x4', 21: 'm4x3', 22: 'm3x4', 23: 'm3x3', 24: 'm3x2', 25: 'call', 26: 'callnz',
           27: 'loop', 28: 'ret', 29: 'endloop', 30: 'label', 31: 'dcl', 32: 'pow', 33: 'crs', 34: 'sgn',
           35: 'abs', 36: 'nrm', 37: 'sincos', 38: 'rep', 39: 'endrep', 40: 'if', 41: 'ifc', 42: 'else',
           43: 'endif', 44: 'break', 45: 'breakc', 46: 'mova', 47: 'defb', 48: 'defi', 65: 'texkill',
           66: 'texld', 78: 'expp', 79: 'logp', 80: 'cnd', 81: 'def', 88: 'cmp', 90: 'dp2add', 91: 'dsx',
           92: 'dsy', 93: 'texldd', 94: 'setp', 95: 'texldl', 96: 'breakp'}
REGTYPES = {0: 'r', 1: 'v', 2: 'c', 3: 'a', 4: 'rast', 5: 'attr', 6: 'o', 7: 'i', 8: 'oC', 9: 'oDepth', 10: 's',
            11: 'c2_', 12: 'c3_', 13: 'c4_', 14: 'b', 15: 'aL', 16: 'half', 17: 'misc', 18: 'label', 19: 'p'}
USAGE = {0: 'position', 1: 'blendweight', 2: 'blendindices', 3: 'normal', 4: 'psize', 5: 'texcoord',
         6: 'tangent', 7: 'binormal', 8: 'tessfactor', 9: 'positiont', 10: 'color', 11: 'fog', 12: 'depth',
         13: 'sample'}
SRCMOD = {0: '{}', 1: '-{}', 2: '{}_bias', 3: '-{}_bias', 4: '{}_bx2', 5: '-{}_bx2', 6: '(1-{})', 7: '{}_x2',
          8: '-{}_x2', 9: '{}_dz', 10: '{}_dw', 11: 'abs({})', 12: '-abs({})', 13: '!{}'}
COMPARE = {1: 'gt', 2: 'eq', 3: 'ge', 4: 'lt', 5: 'ne', 6: 'le'}


def u32(z, p):
    return struct.unpack_from('<I', z, p)[0]


def find_programs(zone):
    """-> [(start, end, kind 'ps' / 'vs', name)] of every program in the zone"""
    out = []
    for ver, kind in ((b'\x00\x03\xff\xff', 'ps'), (b'\x00\x03\xfe\xff', 'vs')):
        i = 0
        while True:
            i = zone.find(ver, i)
            if i < 0:
                break
            e = _program_end(zone, i)
            if e:
                out.append((i, e, kind, _name_before(zone, i)))
                i = e
            else:
                i += 4
    return sorted(out)


def _program_end(zone, start):
    p = start + 4
    while p + 4 <= len(zone) and p - start < 400000:
        tok = u32(zone, p)
        if tok == 0x0000FFFF:
            return p + 4
        op = tok & 0xFFFF
        if op == 0xFFFE:
            p += 4 + 4 * (tok >> 16)
        else:
            if tok & 0x80000000 or op not in OPCODES:
                return None
            p += 4 + 4 * ((tok >> 24) & 0xF)
    return None


def _name_before(zone, start):
    """the shader name string just before the program (the loadDef's name in stream order)"""
    e = start
    while e > 0 and zone[e - 1] != 0:
        e -= 1
    if e != start:
        return None
    b = e - 1
    s = b
    while s > 0 and 32 <= zone[s - 1] < 127:
        s -= 1
    return bytes(zone[s:b]).decode('latin-1') or None


def ctab(zone, start, end):
    """-> {register key ('c12', 's3', ...): name} of the program's constant table"""
    p = start + 4
    out = {}
    while p < end:
        tok = u32(zone, p)
        if tok & 0xFFFF != 0xFFFE:
            break
        n = tok >> 16
        if zone[p + 4:p + 8] == b'CTAB':
            base = p + 8
            nconst, cinfo = u32(zone, base + 12), u32(zone, base + 16)
            for i in range(nconst):
                nm, regset, regidx, regcnt = struct.unpack_from('<IHHH', zone, base + cinfo + 20 * i)
                name = bytes(zone[base + nm:zone.index(b'\0', base + nm)]).decode('latin-1')
                prefix = {0: 'b', 1: 'i', 2: 'c', 3: 's'}.get(regset, '?')
                for k in range(regcnt):
                    out[prefix + str(regidx + k)] = name + ('[%d]' % k if regcnt > 1 else '')
        p += 4 + 4 * n
    return out


def _reg(tok):
    t = ((tok >> 28) & 7) | ((tok >> 8) & 0x18)
    return REGTYPES.get(t, 't%d' % t), tok & 0x7FF


def _dst(tok):
    rt, n = _reg(tok)
    mask = (tok >> 16) & 0xF
    m = '' if mask == 0xF else '.' + ''.join('xyzw'[i] for i in range(4) if mask & (1 << i))
    mod = (tok >> 20) & 0xF
    return ('%s%d%s' % (rt, n, m)), ('_sat' if mod & 1 else '') + ('_pp' if mod & 2 else '')


def _src(tok):
    rt, n = _reg(tok)
    sw = (tok >> 16) & 0xFF
    comps = ''.join('xyzw'[(sw >> (2 * i)) & 3] for i in range(4))
    s = '' if comps == 'xyzw' else '.' + (comps[0] if len(set(comps)) == 1 else comps)
    return SRCMOD.get((tok >> 24) & 0xF, '?{}').format('%s%d%s' % (rt, n, s))


def disassemble(zone, start, end, names=None):
    names = names or {}
    lines = []
    p = start + 4
    ind = 0
    while p < end:
        tok = u32(zone, p)
        op = tok & 0xFFFF
        if op == 0xFFFF:
            break
        if op == 0xFFFE:
            p += 4 + 4 * (tok >> 16)
            continue
        n = (tok >> 24) & 0xF
        args = [u32(zone, p + 4 + 4 * k) for k in range(n)]
        name = OPCODES.get(op, 'op%d' % op)
        if op == 31:                                    # dcl usage + dst
            d, _ = _dst(args[1])
            if d.startswith('s'):
                txt = 'dcl_%s %s' % ({2: '2d', 3: 'cube', 4: 'volume'}.get((args[0] >> 27) & 0xF, '?'), d)
            else:
                txt = 'dcl_%s%d %s' % (USAGE.get(args[0] & 0x1F, '?'), (args[0] >> 16) & 0xF, d)
        elif op == 81:
            d, _ = _dst(args[0])
            txt = 'def %s, %s' % (d, ', '.join('%g' % v for v in struct.unpack('<4f', struct.pack('<4I', *args[1:5]))))
        elif op in (47, 48):
            d, _ = _dst(args[0])
            txt = '%s %s, %s' % (name, d, ', '.join(str(v) for v in args[1:]))
        else:
            if op in (42, 43, 29, 39):
                ind -= 1
            ctl = (tok >> 16) & 0xFF
            if op in (41, 45, 94) and ctl in COMPARE:
                name += '_' + COMPARE[ctl]
            if op == 66 and ctl:
                name = {1: 'texldp', 2: 'texldb'}.get(ctl, name)
            no_dst = op in (40, 41, 42, 43, 27, 29, 38, 39, 44, 45, 28, 25, 26, 30, 65, 96)
            parts, k = [], 0
            if not no_dst and args:
                d, mod = _dst(args[0])
                name += mod
                parts.append(d)
                k = 1
            while k < len(args):
                s = _src(args[k])
                if args[k] & 0x2000 and k + 1 < len(args):     # relative addressing
                    s += '[%s]' % _src(args[k + 1])
                    k += 1
                parts.append(s)
                k += 1
            txt = '  ' * max(0, ind) + name + ' ' + ', '.join(parts)
            if op in (40, 41, 42, 27, 38):
                ind += 1
        # annotate constants / samplers by name
        notes = sorted({names[t] for t in names if (' ' + t in txt or ',' + t in txt or '-' + t in txt or '(' + t in txt)
                        and not any(ch.isdigit() for ch in txt[txt.find(t) + len(t):txt.find(t) + len(t) + 1])})
        lines.append(txt + ('    ; ' + ', '.join(notes) if notes else ''))
        p += 4 + 4 * n
    return lines


if __name__ == '__main__':
    import argparse
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    import export_maps
    from cod4ff.fastfile import decompress_zone
    ap = argparse.ArgumentParser(description='List or disassemble the compiled shaders of a fast file.')
    ap.add_argument('zone', help='a map (mp_strike) or another fast file of zone/<language>/ (common_mp)')
    ap.add_argument('filter', nargs='?', help='disassemble the shaders whose name contains this; without it: the list')
    ap.add_argument('game_dir', nargs='?', help=argparse.SUPPRESS)      # (the folder as a third argument, as before)
    ap.add_argument('--game', help='CoD4 install folder (with zone/ and usermaps/)')
    a = ap.parse_args()
    game = a.game or a.game_dir
    if not game:
        ap.error('the game folder is missing: --game DIR (the CoD4 install folder, as for export_maps.py)')
    zname = a.zone
    maps = export_maps.find_maps(game) if a.game else {}
    ff = maps[zname][0] if zname in maps else next(iter(sorted(Path(game).glob('zone/*/' + zname + '.ff'))), None)
    if ff is None:
        sys.exit('no %s.ff below %s/zone (nor a map of that name in usermaps)' % (zname, game))
    zone = decompress_zone(ff.read_bytes())         # (only the zone's bytes are needed: no full parse)
    progs = find_programs(zone)
    flt = a.filter
    for s, e, kind, name in progs:
        if flt is None:
            print(kind, name, (e - s) // 4, 'tokens', sorted(set(ctab(zone, s, e).values())))
        elif name and flt in name:
            print('=====', kind, name)
            for line in disassemble(zone, s, e, ctab(zone, s, e)):
                print(line)
