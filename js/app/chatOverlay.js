/* The in-game chat over the view (the player bar's Chat button, key T - replay.js setChat): all chat and team chat as the
 * game shows it (CG_DrawChatMessages): the newest line lowest, at most CHAT_LINES, each for CHAT_TIME of demo time and then
 * faded out in CHAT_FADE - in step with the playback (a seek, a round jump, every speed: the lines of the time shown). The
 * sender's name in its team's colour, "(Team)" for team chat, "(Dead)" for a dead sender. A DOM layer in the stage (#viewport):
 * the same in 2D, 3D and fullscreen; independent of the HUD button. The 3D game HUD's own chat is not drawn on the page
 * (hud.js chatShown) - only in a video export, with the chat on.
 * Note: a demo holds the team chat of the recording player's team only (the server sends no other).
 */
import { upperBound } from './match.js';

const C4 = window.C4;
const { el } = C4.ui;

// the game's cg_chatHeight, cg_chatTime and the fade (hudConfig.js CHAT)
export const CHAT_LINES = 8, CHAT_TIME = 12000, CHAT_FADE = 200;

export class ChatOverlay {
  /** replay: the Replay; stage: the element over the view (#viewport) */
  constructor(replay, stage) {
    this.R = replay;
    this.msgs = (replay.d.chat || []).filter(c => c && c.text != null && Number.isFinite(c.t)).slice().sort((a, b) => a.t - b.t);
    this.times = this.msgs.map(c => c.t);
    this.box = el('div', { class: 'chat-ov', 'aria-hidden': 'true' });
    this.box.hidden = true;
    stage.append(this.box);
    this.on = false;
    this.rows = [];               // [{c, node}] shown now, oldest first
    this.key = null;
    this.noteTimer = 0;
  }

  get empty() { return !this.msgs.length; }

  setOn(on) {
    this.on = !!on;
    this.box.hidden = !this.on;
    this.key = null;
    clearTimeout(this.noteTimer);
    if (this.note) { this.note.remove(); this.note = null; }
    // (a demo without chat: the button works, a short note says why nothing comes)
    if (this.on && this.empty) {
      this.note = el('div', { class: 'chat-line chat-note' }, 'No chat in this demo');
      this.box.append(this.note);
      this.noteTimer = setTimeout(() => { if (this.note) { this.note.remove(); this.note = null; } }, 3000);
    }
  }

  /** the lines at demo time t (Replay.frame: every frame drawn, playing or not) */
  update(t) {
    if (!this.on || this.empty) return;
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

  destroy() { clearTimeout(this.noteTimer); this.box.remove(); }
}
