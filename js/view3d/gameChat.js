/* The game's own chat, as CoD4 draws it (cgame_mp: CG_AddToTeamChat cg_servercmds_mp.cpp:1010, CG_DrawChatMessages
 * cg_draw_mp.cpp:224): the server's chat commands as the recording client received them (psHud.chat: [t, raw]), localized,
 * cut at 53 characters at the last space (a cut line goes on in its last colour); the last cg_chatHeight (8) lines, the newest
 * lowest, its bottom at cg_hudChatPosition (5, 204) of the 640 x 480 virtual screen - (5, 110) while the scoreboard shows
 * (cg_hudChatIntermissionPosition); each line for cg_chatTime (12 s), no fade-in, faded out over its last 200 ms; on a
 * hudcolorbar of its first colour code x 0.25 at 0.6 alpha; the text white, ITEM_TEXTSTYLE_SHADOWED, the colour codes ^0 - ^9
 * (^8 / ^9 the viewer's team's colour and the other's); the font height 16 virtual units on a view up to 768 device pixels
 * high, 10 above. Used by the Chat button's "CoD4 original" (chatOverlay.js: a canvas over the 2D and the 3D view) and the
 * 3D view's video export (hud.js). */
import { CHAT } from './hudConfig.js';

const WHITE = [1, 1, 1];
const NO_TEAMS = [[1, 1, 1], [1, 1, 1]];
const CODES = [[0, 0, 0], [1, 0.36, 0.36], [0, 1, 0], [1, 1, 0], [0, 0, 1], [0, 1, 1], [1, 0.36, 1], [1, 1, 1]];
const clamp01 = x => (x < 0 ? 0 : x > 1 ? 1 : x);
const lower = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m; } return lo - 1; };
const canvas = (w, h) => (typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(w, h) : Object.assign(document.createElement('canvas'), { width: w, height: h }));

/** the chat's lines (CG_AddToTeamChat): raw [t, text] -> [{t, text}] in order, each message localized by txt (hudtext.js),
 *  without the escape character 25, cut at CHAT.lineChars + 1 printable characters at the last space */
export function chatLines(raw, txt) {
  const out = [];
  for (const [t, msg] of raw || []) {
    const str = txt.translate(msg).replace(/\x19/g, '');
    let line = '', len = 0, lastColor = '7', lastSpace = -1, i = 0;
    while (i < str.length) {
      if (len > CHAT.lineChars) {
        let rest = '';
        if (lastSpace >= 0) { rest = line.slice(lastSpace + 1); line = line.slice(0, lastSpace); }
        out.push({ t, text: line });
        line = '^' + lastColor + rest; len = rest.replace(/\^[0-9]/g, '').length; lastSpace = -1;
        continue;
      }
      if (str[i] === '^' && i + 1 < str.length && str[i + 1] !== '^' && /[0-9]/.test(str[i + 1])) { lastColor = str[i + 1]; line += str.slice(i, i + 2); i += 2; continue; }
      if (str[i] === ' ') lastSpace = line.length;
      line += str[i++]; len++;
    }
    out.push({ t, text: line });
  }
  return out;
}

/** a colour code's colour (CL_LookupColor: g_color_table; ^8 / ^9 the team colours) */
export function codeColor(c, teams = NO_TEAMS) {
  const n = Number(c);
  return n >= 8 ? teams[n - 8] || WHITE : CODES[n] || WHITE;
}

/** hudcolorbar (32 x 8: white at 0.6 alpha, fading out over its last 5 columns) - drawn once; a finished copy per colour */
let bar = null;
const bars = new Map();
function colorBar() {
  if (bar) return bar;
  const c = canvas(32, 8), g = c.getContext('2d'), alphas = [0.6, 0.4, 0.333, 0.267, 0.133, 0.067];
  for (let x = 0; x < 32; x++) { g.fillStyle = 'rgba(255,255,255,' + (x < 27 ? 0.6 : alphas[x - 26]) + ')'; g.fillRect(x, 0, 1, 8); }
  c.hudStatic = true;
  return (bar = c);
}
export function tintedBar(color) {
  const key = color.map(v => v.toFixed(3)).join(',');
  let c = bars.get(key);
  if (!c) {
    c = canvas(32, 8);
    const g = c.getContext('2d');
    g.drawImage(colorBar(), 0, 0);
    g.globalCompositeOperation = 'source-in';
    g.fillStyle = 'rgb(' + color.map(v => Math.round(clamp01(v) * 255)).join(',') + ')';
    g.fillRect(0, 0, 32, 8);
    c.hudStatic = true;
    bars.set(key, c);
  }
  return c;
}

/** the lines shown at t: [{L, alpha, i}] - at most CHAT.height, oldest first (CG_DrawChatMessages' loop) */
export function chatShown(lines, times, t) {
  const n = lower(times, t) + 1, out = [];
  for (let i = n - 1; i >= 0 && i >= n - CHAT.height; i--) {
    const left = CHAT.time - (t - lines[i].t);
    if (left <= 0) break;
    out.unshift({ i, L: lines[i], alpha: left <= CHAT.fade ? left / CHAT.fade : 1 });
  }
  return out;
}

/** CG_DrawChatMessages into the 2D context g, placed by P (scrPlace.js): the lines at t, their bottom at the virtual y0 (CHAT.y;
 *  CHAT.yScores while the scoreboard shows). txt: the game's fonts (hudtext.js); teams: [^8, ^9] (killfeed.js teamColors) */
export function drawChat(g, P, t, lines, times, txt, teams = NO_TEAMS, y0 = CHAT.y) {
  const shown = chatShown(lines, times, t);
  if (!shown.length) return 0;
  const fontHeight = P.H <= 768 ? 16 : 10, fontWidth = P.W <= 768 ? 12 : 8, scale = fontHeight / 48;
  const n = shown[shown.length - 1].i + 1;
  for (const { i, L, alpha } of shown) {
    const y = y0 - (n - i) * fontHeight;
    // the bar: the line's first colour (a ^ code at its start), x 0.25, 0.6 alpha - on hudcolorbar's own alpha
    const m = /^\^([0-9])/.exec(L.text), base = m ? codeColor(m[1], teams) : WHITE;
    const w = Math.trunc(txt.width(L.text, scale, 1, 0, scale * P.sy)) + fontWidth * 3;
    g.save(); g.globalAlpha = clamp01(alpha * 0.6);
    g.drawImage(tintedBar(base.map(c => c * 0.25)), P.x(0, 1), P.y(y, 1), P.w(w, 1), P.h(fontHeight, 1));
    g.restore();
    // (UI_DrawText at cg_hudChatPosition's x, the baseline one unit above the bar's bottom, shadowed)
    txt.draw(g, L.text, Math.round(P.x(CHAT.x, 1)), Math.round(P.y(y + fontHeight - 1, 1)), scale, P.sy, WHITE, alpha, 3, 0, scale * P.sy, teams, { xs: P.sx / P.sy });
  }
  return shown.length;
}
