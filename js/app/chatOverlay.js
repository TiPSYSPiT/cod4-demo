/* The in-game chat over the view (the player bar's Chat button, key T - replay.js setChat), in two looks:
 *   'original' - CoD4's own (gameChat.js: CG_DrawChatMessages - its place in the 640 x 480 screen, the game's font, the colour
 *                codes, the colour bars, 53 characters a line, 8 lines, 12 s, the 200 ms fade, the scoreboard's place), drawn
 *                on a canvas over the view with the game's fonts (hudtext.js); the default
 *   'custom'   - the viewer's readable lines: the sender's name in its team's colour, "(Team)" for team chat, "(Dead)" for a
 *                dead sender, at most CHAT_LINES, each for CHAT_TIME of demo time and then faded out in CHAT_FADE (a DOM layer)
 * Both in step with the playback (a seek, a round jump, every speed: the lines of the time shown), the same in 2D, 3D and
 * fullscreen; independent of the HUD button. The 3D game HUD's own chat is drawn only in a video export (hud.js chatShown).
 * Note: a demo holds the team chat of the recording player's team only (the server sends no other).
 */
import '../c4/ui/killfeed.js';                     // C4.killfeed (the team colours of ^8 / ^9)
import { upperBound } from './match.js';
import { loadHudText } from '../view3d/hudtext.js';
import { ScrPlace } from '../view3d/scrPlace.js';
import { CHAT } from '../view3d/hudConfig.js';
import { chatLines, chatShown, drawChat } from '../view3d/gameChat.js';

const C4 = window.C4;
const { el } = C4.ui;

// the game's cg_chatHeight, cg_chatTime and the fade (hudConfig.js CHAT)
export const CHAT_LINES = 8, CHAT_TIME = 12000, CHAT_FADE = 200;
export const CHAT_MODES = ['off', 'original', 'custom'];

export class ChatOverlay {
  /** replay: the Replay; stage: the element over the view (#viewport) */
  constructor(replay, stage) {
    this.R = replay;
    this.msgs = (replay.d.chat || []).filter(c => c && c.text != null && Number.isFinite(c.t)).slice().sort((a, b) => a.t - b.t);
    this.times = this.msgs.map(c => c.t);
    this.box = el('div', { class: 'chat-ov', 'aria-hidden': 'true' });
    this.box.hidden = true;
    // the game's look: a canvas over the whole view (device pixels), drawn when what it shows changes
    this.canvas = el('canvas', { class: 'chat-game', 'aria-hidden': 'true' });
    this.canvas.hidden = true;
    stage.append(this.canvas, this.box);
    this.stage = stage;
    this.mode = 'off';
    this.rows = [];               // [{c, node}] shown now, oldest first
    this.key = null;
    this.gameKey = null;
    this.noteTimer = 0;
    this.txt = null;              // the game's fonts and strings (hudtext.js), loaded with the first 'original'
    this.raw = (replay.d.psHud && replay.d.psHud.chat) || [];
  }

  get empty() { return !this.msgs.length && !this.raw.length; }
  get on() { return this.mode !== 'off'; }

  /** 'off' / 'original' / 'custom'; user: turned on by the viewer (a demo without chat says so then - not at a demo's start) */
  setMode(mode, user = false) {
    this.mode = CHAT_MODES.includes(mode) ? mode : 'off';
    this.key = null;
    this.gameKey = null;
    this.canvas.hidden = this.mode !== 'original';
    clearTimeout(this.noteTimer);
    if (this.note) { this.note.remove(); this.note = null; }
    // (a demo without chat: the button works, a short note says why nothing comes)
    if (user && this.on && this.empty) {
      this.note = el('div', { class: 'chat-line chat-note' }, 'No chat in this demo');
      this.box.append(this.note);
      this.noteTimer = setTimeout(() => { if (this.note) { this.note.remove(); this.note = null; } this.box.hidden = this.mode !== 'custom'; }, 3000);
    }
    this.box.hidden = !(this.mode === 'custom' || this.note);
    if (this.mode !== 'custom') { this.rows = []; this.box.replaceChildren(...(this.note ? [this.note] : [])); }
    if (this.mode === 'original' && !this.txt) {
      loadHudText().then(x => {
        this.txt = x;
        this.lines = chatLines(this.raw, x);
        this.lineTimes = this.lines.map(l => l.t);
        this.gameKey = null;
        this.R.pb.invalidate();
      });
    }
  }

  /** the lines at demo time t (Replay.frame: every frame drawn, playing or not) */
  update(t) {
    if (this.mode === 'original') { this.drawGame(t); return; }
    if (this.mode !== 'custom' || !this.msgs.length) return;
    const n = upperBound(this.times, t), show = [];
    for (let i = n - 1; i >= 0 && show.length < CHAT_LINES; i--) {
      if (t - this.msgs[i].t >= CHAT_TIME) break;
      show.unshift(i);
    }
    const key = show.join();
    if (key !== this.key) {
      this.key = key;
      const kept = new Map(this.rows.map(r => [r.i, r]));
      this.rows = show.map(i => kept.get(i) || { i, c: this.msgs[i], node: this.line(this.msgs[i]) });
      this.box.replaceChildren(...this.rows.map(r => r.node), ...(this.note ? [this.note] : []));
    }
    for (const r of this.rows) {
      const left = CHAT_TIME - (t - r.c.t), a = left <= CHAT_FADE ? Math.max(0, left / CHAT_FADE) : 1;
      const s = a.toFixed(2);
      if (r.alpha !== s) { r.alpha = s; r.node.style.opacity = s; }
    }
  }

  /** a message's line: tags, the name in its team's colour, the text (all text nodes: nothing of a demo is read as HTML) */
  line(c) {
    const M = this.R.match, app = this.R.app, p = M.player(c.client);
    const team = p && (p.team === 'A' || p.team === 'B') ? p.team : 'spectator';
    const name = p ? p.cleanName : (c.sender || 'Unknown');
    return el('div', { class: 'chat-line' + (c.scope === 'team' ? ' team' : '') },
      c.dead ? el('span', { class: 'chat-tag' }, '(Dead) ') : null,
      c.scope === 'team' ? el('span', { class: 'chat-tag' }, '(Team) ') : null,
      el('span', { class: 'chat-name', style: { color: app.teamColor(team) } }, name),
      el('span', { class: 'chat-sep' }, ': '),
      el('span', { class: 'chat-text' }, c.text));
  }

  /** the game's look at t: drawn again only when its lines, their fades, the view's size or the scoreboard changed */
  drawGame(t) {
    if (!this.txt || !this.lines.length) return;
    const shown = chatShown(this.lines, this.lineTimes, t), c = this.canvas;
    const dpr = window.devicePixelRatio || 1, r = this.stage.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
    const scores = !!this.R.scoresShown, v = this.R.view, pov = this.R.povAt(t);
    const key = w + 'x' + h + '|' + scores + '|' + pov + '|' + (v && v.key) + '|' + shown.map(s => s.i + ':' + s.alpha.toFixed(2)).join();
    if (key === this.gameKey) return;
    this.gameKey = key;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const g = c.getContext('2d');
    g.clearRect(0, 0, w, h);
    if (!shown.length) return;
    // the placement of the 3D HUD (the viewer's controls over the view as the safe area), the whole view in 2D
    const ins = v && v.key === '3d' && v.uiInsets && v.renderer ? v.uiInsets(dpr) : null;
    const P = new ScrPlace(w, h, ins);
    const feed = this.feed || (this.feed = new C4.killfeed.Feed(this.R.d));
    const teams = feed.teamColors((this.R.match.player(pov) || {}).team, t);
    drawChat(g, P, t, this.lines, this.lineTimes, this.txt, teams, scores ? CHAT.yScores : CHAT.y);
  }

  destroy() { clearTimeout(this.noteTimer); this.box.remove(); this.canvas.remove(); }
}
