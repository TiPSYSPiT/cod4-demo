/* The game's text for the first-person HUD and the scoreboard: the fonts (glyph tables over one image), the localized
 * strings and the materials of the server's HUD elements - maps3d/_hud/hud.json (tools/export/hud_export.py), loaded once
 * for all demos. Without them (no export) the callers keep to the browser's font.
 *
 * Drawn as the engine draws text (DrawText2D, gfx_d3d/rb_backend.cpp:1591; R_AddCmdDrawText, r_rendercmds.cpp): each glyph its
 * image at x0 / y0 from the pen times the scale, the pen moved by dx; the styles ITEM_TEXTSTYLE_SHADOWED (3: a black copy one
 * screen pixel right and down) and SHADOWEDMORE (6: two pixels); a glow (glowColor x 0.1, four enlarged copies at +-2, added);
 * the colour codes ^0 .. ^9 (^7: the text's own colour again); a hud element's pulse (setPulseFX: typed out, decayed letter by
 * letter - SetupPulseFXVars / GetDecayingLetterInfo with the engine's random numbers). */

import { fetchJSONOnce } from './data.js';
import { loadImage } from '../app/retry.js';
import { BINDS } from './hudConfig.js';

const BASE = 'maps3d/';
const FONT_SMALL = 0.25, FONT_BIG = 0.4, FONT_EXTRABIG = 0.55;      // ui_smallFont, ui_bigFont, ui_extraBigFont
// g_color_table ^0 .. ^6 (^7 and a code past it: the text's own colour); ^8, ^9 the viewer's team and the other's (CL_LookupColor):
// the caller's, else white
const CODES = [[0, 0, 0], [1, 0.36, 0.36], [0, 1, 0], [1, 1, 0], [0, 0, 1], [0, 1, 1], [1, 0.36, 1]];
const NO_TEAMS = [[1, 1, 1], [1, 1, 1]];
const MYRANDOMCHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz1234567890';     // r_font.cpp:12
const GLOW_OFFSETS = [[-1, 1], [-1, 1], [1, -1], [1, 1]];          // rb_backend.cpp:1584 MY_OFFSETS (twice the first: as the game)
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const canvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));
const rgb = c => 'rgb(' + c.map(v => Math.round(clamp01(v) * 255)).join(',') + ')';
const image = src => loadImage(src);
/** RandWithSeed (universal/com_math.cpp:238): the seed's next state -> [0, 32767] */
const rand = S => { S.v = (Math.imul(1103515245, S.v) + 12345) | 0; return (Math.trunc(S.v / 0x10000) >>> 0) % 0x8000; };
const randomLetter = seed => MYRANDOMCHARS.charCodeAt(rand({ v: seed }) % 62);   // R_FontGetRandomLetter

class Fonts {
  constructor(info, atlas) {
    this.atlas = atlas;
    this.fonts = {};
    for (const [name, f] of Object.entries(info)) {
      const map = new Map();
      for (const g of f.glyphs) map.set(g[0], g);
      // (a letter the font lacks: glyphs[14], the '.' - R_GetCharacterGlyph)
      this.fonts[name] = { name, height: f.height, map, fallback: map.get(46) || map.get(63) || f.glyphs[0] };
    }
    this.cache = new Map();
  }
  /** UI_GetFontHandle: kind 0 default, 2 big, 3 small, 4 bold, 5 console, 6 objective; real: the size the choice goes by */
  pick(kind, real) {
    const F = this.fonts;
    if (kind === 2) return F.bigFont;
    if (kind === 3) return F.smallFont;
    if (kind === 5) return F.consoleFont;
    if (kind === 6) return F.objectiveFont;
    if (real <= FONT_SMALL) return F.smallFont;
    if (kind === 4) return real >= FONT_BIG ? F.boldFont : F.normalFont;
    if (real >= FONT_EXTRABIG) return F.extraBigFont;
    return real >= FONT_BIG ? F.bigFont : F.normalFont;
  }
  glyph(font, code) { return (code >= 32 && font.map.get(code)) || font.fallback; }
  /** the text's width (virtual units; colour codes skipped) */
  width(font, text, scale) {
    const k = scale * 48 / font.height;
    let w = 0, best = 0;
    for (let i = 0; i < text.length; i++) {
      const c = text.charCodeAt(i);
      if (c === 94 && i + 1 < text.length && /[0-9]/.test(text[i + 1])) { i++; continue; }
      if (c === 10) { best = Math.max(best, w); w = 0; continue; }
      w += this.glyph(font, c)[3] * k;
    }
    return Math.max(best, w);
  }
  /** the colour runs of a text: [[text, colour]]; ^7 (and ^ past the table) the base colour again; teams: [^8, ^9] */
  runs(text, base, teams = NO_TEAMS) {
    const out = [];
    let cur = '', col = base;
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '^' && i + 1 < text.length && /[0-9]/.test(text[i + 1])) {
        if (cur) out.push([cur, col]);
        const n = Number(text[i + 1]);
        cur = ''; col = n < 7 ? CODES[n] : n === 7 ? base : teams[n - 8];
        i++;
        continue;
      }
      cur += text[i];
    }
    if (cur) out.push([cur, col]);
    return out;
  }
  /** one run at kx x ky device pixels per glyph pixel, tinted -> {canvas, ox, oy, adv} (ox / oy: the canvas' corner from the pen
   *  at the baseline, device pixels). grow: the glow's quads (1.75 x 1.125 the glyph, centred on it) */
  run(font, text, kx, ky, color, grow = false) {
    const key = font.name + '|' + Math.round(kx * 1000) + '|' + Math.round(ky * 1000) + '|' + (grow ? 'g' : '') + Math.round(color[0] * 255) + '.' +
      Math.round(color[1] * 255) + '.' + Math.round(color[2] * 255) + '|' + text;
    let r = this.cache.get(key);
    if (r) return r;
    const gw = grow ? 1.75 : 1, gh = grow ? 1.125 : 1;
    let x = 0, minX = 0, minY = 0, maxY = 0, maxX = 0;
    const quad = g => [x + g[1] - g[4] * (gw - 1) / 2, g[2] - g[5] * (gh - 1) / 2, g[4] * gw, g[5] * gh];
    for (const ch of text) {
      const g = this.glyph(font, ch.charCodeAt(0)), [qx, qy, qw, qh] = quad(g);
      minX = Math.min(minX, qx); minY = Math.min(minY, qy); maxY = Math.max(maxY, qy + qh); maxX = Math.max(maxX, qx + qw);
      x += g[3];
    }
    const w = Math.max(1, Math.ceil((Math.max(maxX, x) - minX) * kx) + 2), h = Math.max(1, Math.ceil((maxY - minY) * ky) + 2);
    const cv = canvas(w, h), c = cv.getContext('2d'), A = this.atlas;
    c.imageSmoothingEnabled = true;
    c.imageSmoothingQuality = 'high';
    x = 0;
    for (const ch of text) {
      const g = this.glyph(font, ch.charCodeAt(0)), [qx, qy, qw, qh] = quad(g);
      if (g[4] && g[5]) c.drawImage(A, g[6] * A.width, g[7] * A.height, (g[8] - g[6]) * A.width, (g[9] - g[7]) * A.height, 1 + (qx - minX) * kx, 1 + (qy - minY) * ky, qw * kx, qh * ky);
      x += g[3];
    }
    c.globalCompositeOperation = 'source-in';
    c.fillStyle = rgb(color);
    c.fillRect(0, 0, w, h);
    cv.hudStatic = true;               // (never drawn on again: hudFrame.js may take two draws of it for the same picture)
    r = { canvas: cv, ox: minX * kx - 1, oy: minY * ky - 1, adv: x * kx };
    if (this.cache.size > 600) this.cache.clear();
    this.cache.set(key, r);
    return r;
  }
}

/** setPulseFX at server time now (SetupPulseFXVars / GetDecayingLetterInfo): the letters drawn -> [[char, alpha factor, original
 *  char]] (null: nothing to draw). The decay's "decode" characters (an effect material the export does not hold) are drawn as a
 *  random letter */
function pulseLetters(text, now, birth, letterTime, decayStart, decayDuration) {
  const chars = [], codes = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '^' && i + 1 < text.length && /[0-9]/.test(text[i + 1])) { codes.push([chars.length, text.slice(i, i + 2)]); i++; continue; }
    chars.push(text[i]);
  }
  const elapsed = now - birth, n = chars.length;
  if (elapsed > decayDuration + decayStart) return null;
  const out = chars.map(c => [c, 1, c]);
  if (letterTime > 0 && elapsed < letterTime * n) {
    // typed out: elapsed / letterTime letters, then one random one at 3/4 alpha
    const shown = Math.max(0, Math.floor(elapsed / letterTime));
    let rem = elapsed % letterTime;
    if ((letterTime / 4 | 0)) rem = Math.trunc(rem / (letterTime / 4 | 0));
    const S = { v: shown + rem + n + birth };
    rand(S); rand(S);
    out.length = Math.min(n, shown + 1);
    if (out.length === shown + 1) { out[shown][0] = String.fromCharCode(randomLetter(S.v)); out[shown][1] = 192 / 255; }
  } else if (elapsed > decayStart && decayDuration > 0) {
    // decayed: each letter goes at its own tick (30 a second, in the order of a seeded random sequence), scrambled for 60 ms before
    const S = { v: n + birth };
    rand(S); rand(S);
    const ticks = Math.max(1, Math.trunc(decayDuration / 1000 * 30)), period = Math.trunc(decayDuration / ticks), t = elapsed - decayStart;
    for (const L of out) {
      const limit = period * (rand(S) % ticks);
      if (t >= limit) { L[1] = 0; continue; }
      if (t + 60 >= limit) {
        const sc = { v: t + L[2].charCodeAt(0) + birth };
        const extra = rand(sc) % 2;
        L[0] = String.fromCharCode(extra ? MYRANDOMCHARS.charCodeAt(rand({ v: sc.v }) % 62) : randomLetter(sc.v));
        L[1] = 1 - (t + 60 - limit) / 60;
      }
    }
  }
  // (the colour codes back in their places)
  for (let k = codes.length - 1; k >= 0; k--) if (codes[k][0] <= out.length) out.splice(codes[k][0], 0, [codes[k][1], -1, codes[k][1]]);
  return out;
}

class HudText {
  constructor(data, atlas, images) {
    this.data = data;
    this.fonts = new Fonts(data.fonts, atlas);
    this.images = images;              // image name -> Image
    this.tints = new Map();
  }
  /** a localized string: a reference -> its text; "REF\x15param\x14REF2..." with &&1, &&2 (\x15: a plain text, as a script's
   *  setText("...") stores it); a [{command}] in it: the key bound to it (ReplaceDirective, cg_hudelem.cpp:260) */
  localize(s) {
    if (!s) return '';
    return this.translate(s).replace(/\[\{([^}]*)\}\]/g, (m, cmd) => this.keyName(cmd));
  }
  /** GetKeyBindingLocalizedString: the keys of the game's default binds (hudConfig.js BINDS) - one, or "A or B"; none:
   *  KEY_UNBOUND(command) (GetHudelemDirective) */
  keyName(cmd) {
    const S = this.data.strings, tr = k => (Object.hasOwn(S, k) ? S[k] : k);
    const keys = Object.hasOwn(BINDS, cmd) ? BINDS[cmd] : null;
    if (!keys) return tr('KEY_UNBOUND') + '(' + cmd + ')';
    const names = keys.map(k => (k.startsWith('KEY_') ? tr(k) : k));
    return names.length > 1 ? names[0] + ' ' + tr('KEY_OR') + ' ' + names[1] : names[0];
  }
  translate(s) {
    const S = this.data.strings, get = k => (Object.hasOwn(S, k) ? S[k] : null);
    const parts = s.split(/([\x14\x15])/), head = parts[0], params = [];
    for (let i = 1; i < parts.length; i += 2) { const v = parts[i] === '\x14' ? get(parts[i + 1]) : null; params.push(v != null ? v : parts[i + 1]); }
    if (!head) return params.join('');
    const out = get(head);
    return (out != null ? out : head).replace(/&&(\d)/g, (m, n) => (params[n - 1] != null ? params[n - 1] : ''));
  }
  /** the text's width in device pixels (xs: the horizontal scale's share of s - ScrPlace's sx / sy, 1 on a screen as wide as 4:3) */
  width(str, scale, s, kind = 0, real = scale * s, xs = 1) { return this.fonts.width(this.fonts.pick(kind, real), str, scale) * s * xs; }
  /** a text at a device position (x: the pen, y: the baseline) -> its width (device pixels). scale: virtual, s: device pixels per
   *  virtual unit (the vertical; xs the horizontal's share), color [r, g, b] (^ codes switch it; teams: [^8, ^9]); style 3 shadowed,
   *  6 shadowed more (RB_DrawText: a black copy 1 / 2 screen pixels right and down, with the text's alpha). o: {glow: [r, g, b, a]
   *  (a hud element's glowColor / glowAlpha), glowG (the 2D context the glow goes to: the live view's glow layer - a canvas the
   *  page adds onto the picture, CSS plus-lighter; else g itself), pulse: {now, birth, letter, decayStart, decayDuration}, xs,
   *  snap (false: the place as given - a hud element's text, DrawHudElemString; else whole pixels as UI_DrawText's)}
   *  The glow is the game's (DrawText2D's second pass, rb_backend.cpp:1866; the material fonts/gamefonts_pc_glow - the font's own
   *  image, blend SRCALPHA / ONE: added, it only brightens): after the letters, glowColor x 0.1 at the text's alpha, four copies
   *  of each glyph 1.75 x 1.125 as large, +-2 glyph pixels off. Added onto the HUD's own transparent canvas it would lay the glow
   *  colour down as paint - dark boxes over the view -, hence its own layer added onto the finished picture */
  draw(g, str, x, y, scale, s, color, alpha = 1, style = 3, kind = 0, real = scale * s, teams = NO_TEAMS, o = null) {
    if (!str || alpha <= 0) return 0;
    const F = this.fonts, font = F.pick(kind, real), xs = (o && o.xs) || 1, ky = scale * 48 / font.height * s, kx = ky * xs;
    const shadow = style === 6 ? 2 : style === 3 ? 1 : 0, snap = !o || o.snap !== false;
    const P = o && o.pulse, glow = o && o.glow && o.glow[3] > 0 ? o.glow : null;
    const at = v => (snap ? Math.round(v) : v);
    let py = y, total = 0;
    g.save();
    g.globalAlpha = clamp01(alpha);
    for (const line of str.split('\n')) {
      // the line's pieces: colour runs - or, pulsing, its letters one by one (their own alpha, the original letter's advance)
      const pieces = [];
      if (P) {
        const L = pulseLetters(line, P.now, P.birth, P.letter, P.decayStart, P.decayDuration);
        if (!L) { g.restore(); return 0; }
        let col = color;
        for (const [ch, a, orig] of L) {
          if (a === -1) { const n = Number(ch[1]); col = n < 7 ? CODES[n] : n === 7 ? color : teams[n - 8]; continue; }
          pieces.push({ text: ch, col, a, adv: F.glyph(font, orig.charCodeAt(0))[3] * kx, centre: (F.glyph(font, orig.charCodeAt(0))[4] - F.glyph(font, ch.charCodeAt(0))[4]) / 2 * kx });
        }
      } else for (const [t, c] of F.runs(line, color, teams)) pieces.push({ text: t, col: c, a: 1, adv: null, centre: 0 });
      let px = x;
      for (const p of pieces) {
        const r = F.run(font, p.text, kx, ky, p.col);
        if (p.a > 0) {
          if (p.a !== 1) g.globalAlpha = clamp01(alpha * p.a);
          if (shadow) { const sr = F.run(font, p.text, kx, ky, [0, 0, 0]); g.drawImage(sr.canvas, at(px + p.centre + sr.ox) + shadow, at(py + sr.oy) + shadow); }
          g.drawImage(r.canvas, at(px + p.centre + r.ox), at(py + r.oy));
          if (p.a !== 1) g.globalAlpha = clamp01(alpha);
        }
        px += p.adv != null ? p.adv : r.adv;
      }
      // the glow, after the letters, added: glowColor x 0.1 at the text's alpha, four enlarged copies 2 glyph pixels off
      if (glow) {
        const G = (o && o.glowG) || g;
        G.save();
        G.globalCompositeOperation = 'lighter';
        let gx = x;
        for (const p of pieces) {
          const r = F.run(font, p.text, kx, ky, glow.slice(0, 3).map(v => v * 0.1), true);
          if (p.a > 0) for (const [dx, dy] of GLOW_OFFSETS) { G.globalAlpha = clamp01(alpha * p.a); G.drawImage(r.canvas, at(gx + p.centre + r.ox + dx * 2 * kx), at(py + r.oy + dy * 2 * ky)); }
          gx += p.adv != null ? p.adv : r.adv;
        }
        G.restore();
      }
      total = Math.max(total, px - x);
      py += scale * 48 * s;
    }
    g.restore();
    return total;
  }
  /** a material of the HUD elements in a device rectangle, tinted, with alpha */
  pic(g, material, x, y, w, h, color, alpha) {
    const M = this.data.materials, name = String(material).toLowerCase();
    if (!Object.hasOwn(M, name) || alpha <= 0) return false;
    g.save();
    g.globalAlpha = clamp01(alpha);
    if (M[name] == null) { g.fillStyle = rgb(name === 'black' ? [0, 0, 0] : color); g.fillRect(x, y, w, h); }
    else { const img = this.tinted(M[name], color); if (img) g.drawImage(img, x, y, w, h); }
    g.restore();
    return true;
  }
  /** an image of hud.json (by its name) tinted -> a canvas / the image */
  tinted(name, color) {
    const img = this.images.get(name);
    if (!img || color.every(c => c >= 0.999)) return img || null;
    const key = name + '|' + color.map(c => c.toFixed(2)).join(',');
    let cv = this.tints.get(key);
    if (!cv) {
      cv = canvas(img.width, img.height);
      const c = cv.getContext('2d');
      c.drawImage(img, 0, 0);
      c.globalCompositeOperation = 'multiply';
      c.fillStyle = rgb(color);
      c.fillRect(0, 0, img.width, img.height);
      c.globalCompositeOperation = 'destination-in';
      c.drawImage(img, 0, 0);
      cv.hudStatic = true;             // (finished: hudFrame.js)
      if (this.tints.size > 64) this.tints.clear();
      this.tints.set(key, cv);
    }
    return cv;
  }
}

let loading = null;
/** hud.json, the font image and the HUD elements' images (once) -> HudText, or null without the export */
export function loadHudText() {
  if (!loading) {
    loading = (async () => {
      try {
        const d = await fetchJSONOnce(BASE + '_hud/hud.json').catch(() => null);    // (hud.js reads it too: one request)
        if (!d || !d.fonts || !d.images[d.fontImage]) return null;
        const atlas = await image(BASE + d.images[d.fontImage].file), images = new Map();
        await Promise.all(Object.values(d.materials).filter(Boolean).map(async n => {
          if (d.images[n]) { try { images.set(n, await image(BASE + d.images[n].file)); } catch (err) { /* drawn as nothing */ } }
        }));
        return new HudText(d, atlas, images);
      } catch (err) {
        console.warn('HUD text not available:', err.message);
        return null;
      }
    })();
  }
  return loading;
}

/** the config strings the HUD reads over time (DemoData psHud.elems.cs) -> (index, t) => the value at t */
export function configStrings(d) {
  const E = d.psHud && d.psHud.elems, cs = new Map();
  if (E) {
    for (const [i, v] of Object.entries(E.cs.init)) cs.set(Number(i), [[-Infinity, v]]);
    for (const [t, i, v] of E.cs.changes) { if (!cs.has(i)) cs.set(i, []); cs.get(i).push([t, v]); }
  }
  return (i, t) => { const a = cs.get(i); let v = ''; if (a) for (const [ct, cv] of a) { if (ct <= t) v = cv; else break; } return v; };
}

export { pulseLetters as _pulseLetters, rand as _rand };
