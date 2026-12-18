/* The damage list over the view (the player bar's Damage button in its third state "List", key G - replay.js setDamage): the
 * hits the POV player deals (Replay.povAt: the selected player, else the one the demo shows), grouped by victim - a run of
 * hits on one victim is one group, the next victim starts a new one. The newest group at the top, at most TICKER_GROUPS; a
 * group stays TICKER_TIME of demo time after its last hit and fades out in TICKER_FADE (the game's kill feed:
 * con_gameMsgWindow0MsgTime / FadeOutTime); the list starts empty at each round's start. Per group the victim in its team's
 * colour and the damage summed (where the demo has amounts), per hit the full damage and the game's hit location
 * ("441 torso_upper"; damage.js), a headshot in yellow with "HS", the hit that killed in red with "✖" - and where that hit
 * took more than its record ("61 → 100": the victim's health before it was exact and he died - a bullet that went through him
 * and hit him again, whose second hit the record does not have; damage.js, the effective damage) both. A demo without
 * amounts: the hit location alone (estimated from the impact, hits.js) and a note saying so.
 * In step with the playback - a seek, a round jump, every speed: the list is worked out from the time and the POV player
 * each frame, and the page's elements are only touched where it changed (a group added, a hit appended, a group gone, a
 * fade). A DOM layer in the stage (#viewport): the same in 2D, 3D and fullscreen; independent of the HUD button; hidden while
 * the scoreboard (Tab) is shown, moved aside for the kill feed column in fullscreen (styles.css .dmg-tk).
 */
import { upperBound } from './match.js';
import { damageModel } from './damage.js';

const C4 = window.C4;
const { el } = C4.ui;

export const TICKER_GROUPS = 4, TICKER_LINES = 6, TICKER_TIME = 5000, TICKER_FADE = 500;
/** the health a recorded lethal hit took where that is more than its record (damage.js: exact health before it - the effective
 *  damage) -> the health, else null */
const took = h => (h.lethal && h.hpExact && h.dmg != null && h.eff != null && h.eff > h.dmg ? h.eff : null);

export class DamageTicker {
  /** replay: the Replay; stage: the element over the view (#viewport) */
  constructor(replay, stage) {
    this.R = replay;
    this.d = replay.d;
    this.players = new Map(this.d.players.map(p => [p.client, p]));
    this.box = el('div', { class: 'dmg-tk', 'aria-hidden': 'true' });
    this.box.hidden = true;
    this.note = el('div', { class: 'dmg-tk-note' });
    this.note.hidden = true;
    this.box.append(this.note);
    stage.append(this.box);
    this.on = false;
    this.shown = new Map();          // group id (the list index of its first hit) -> { node, head, tot, from, to, start, more }
    this.key = null;
  }

  /** the demo's hits (damage.js) */
  get M() { return damageModel(this.d); }

  setOn(on) {
    this.on = !!on;
    this.box.hidden = !this.on;
    this.key = null;
    if (!this.on) this.clear();
  }

  clear() {
    for (const g of this.shown.values()) g.node.remove();
    this.shown.clear();
    this.note.hidden = true;
  }

  /** the start of the round (segment) at t: the list starts empty there */
  roundStart(t) {
    const ri = C4.events.roundAt(this.d.rounds, t);
    return ri >= 0 ? this.d.rounds[ri].segStart : -Infinity;
  }

  /** the groups shown at t, newest first: [{ id, victim, from, to, last }] (from / to: positions in the shooter's hits) */
  groupsAt(S, t) {
    const out = [], L = this.M.hits, r0 = this.roundStart(t), gone = t - TICKER_TIME - TICKER_FADE;
    let j = upperBound(S.times, t) - 1;
    while (j >= 0 && S.times[j] >= r0 && out.length < TICKER_GROUPS) {
      const last = S.times[j];
      if (last <= gone) break;                       // (this group and every older one have faded out)
      const victim = L[S.idx[j]].victim;
      let k = j;
      while (k > 0 && S.times[k - 1] >= r0 && L[S.idx[k - 1]].victim === victim) k--;
      out.push({ id: S.idx[k], victim, from: k, to: j, last });
      j = k - 1;
    }
    return out;
  }

  update(t) {
    if (!this.on) return;
    const pov = this.R.povAt(t), p = pov != null ? this.players.get(pov) : null;
    const isPlayer = !!p && (p.team === 'A' || p.team === 'B' || this.R.noTeams());
    const S = isPlayer ? this.M.byShooter.get(pov) : null;
    const groups = S ? this.groupsAt(S, t) : [];
    const key = (isPlayer ? pov : 'none') + '|' + groups.map(g => g.id + '-' + g.to).join(',');
    if (key !== this.key) {
      this.key = key;
      this.render(S, groups, isPlayer);
    }
    // the fades: only a group past its TICKER_TIME changes
    for (const g of groups) {
      const s = this.shown.get(g.id), a = Math.max(0, Math.min(1, (g.last + TICKER_TIME + TICKER_FADE - t) / TICKER_FADE));
      const o = a >= 1 ? '' : String(Math.round(a * 20) / 20);
      if (s.fade !== o) { s.fade = o; s.node.style.opacity = o; }
    }
  }

  /** the page's elements for these groups: new ones made, hits appended, gone ones removed, the order newest first */
  render(S, groups, isPlayer) {
    const L = this.M.hits, M = this.M, want = new Set(groups.map(g => g.id));
    for (const [id, s] of this.shown) if (!want.has(id)) { s.node.remove(); this.shown.delete(id); }
    // the note: no player in view, or a demo whose body parts are estimated (no amounts)
    const note = !isPlayer ? 'No player in view – select a player' : groups.length && !M.amounts ? 'Hit location estimated · no damage values in this demo' : '';
    if (this.note.textContent !== note) this.note.textContent = note;
    this.note.hidden = !note;
    let prev = this.note;
    for (const g of groups) {
      let s = this.shown.get(g.id);
      if (!s) {
        const p = this.players.get(g.victim);
        const name = el('span', { class: 'n' }, p ? p.cleanName || p.name : '#' + g.victim);
        if (p) name.style.color = this.R.app.teamColor(p.team);
        const tot = el('span', { class: 'tot' });
        const node = el('div', { class: 'dmg-tk-g' }, el('div', { class: 'dmg-tk-h' }, name, tot));
        s = { node, tot, from: g.from, to: g.from - 1, start: g.from, more: null, fade: '' };
        this.shown.set(g.id, s);
      }
      this.lines(S, s, g);
      if (M.amounts) {
        // (an approx kill adds the health it took - the sum then "≈")
        let sum = 0, approx = false;
        for (let j = g.from; j <= g.to; j++) { const h = L[S.idx[j]]; if (h.dmg != null) sum += Math.max(h.dmg, took(h) || 0); else if (h.approx && h.eff != null) { sum += h.eff; approx = true; } }
        const text = sum ? (approx ? '≈' : '') + sum : '';
        if (s.tot.textContent !== text) s.tot.textContent = text;
      }
      if (prev.nextSibling !== s.node) prev.after(s.node);
      prev = s.node;
    }
  }

  /** a group's hit lines: the last TICKER_LINES of its hits (a "+n earlier" line above when there are more); appended as the
   *  group grows, cut back after a seek backwards */
  lines(S, s, g) {
    const start = Math.max(g.from, g.to - TICKER_LINES + 1);
    if (start !== s.start) {                         // (the window moved: the lines again)
      while (s.node.childNodes.length > 1) s.node.lastChild.remove();
      s.more = null; s.start = start; s.to = start - 1;
    }
    if (start > g.from) {
      if (!s.more) { s.more = el('div', { class: 'dmg-tk-more' }); s.node.firstChild.after(s.more); }
      const text = '+' + (start - g.from) + ' earlier';
      if (s.more.textContent !== text) s.more.textContent = text;
    } else if (s.more) { s.more.remove(); s.more = null; }
    while (s.to > g.to) { s.node.lastChild.remove(); s.to--; }
    for (let j = s.to + 1; j <= g.to; j++) s.node.append(this.line(this.M.hits[S.idx[j]]));
    s.to = g.to;
  }

  /** one hit: "441 torso_upper   HS ✖"; a kill the record has no amount for (a grenade, C4, a claymore, a launcher, a car, the
   *  knife, a direct impact - damage.js approx): the kill feed's icon of the weapon and "≈42", the victim's health it took */
  line(h) {
    const cls = 'dmg-tk-l' + (h.lethal ? ' kill' : h.head ? ' hs' : '');
    const kids = [];
    if (h.approx) {
      const W = window.C4.weapons, icons = h.kill && W && W.killIcons ? W.killIcons(h.kill) : null, label = icons ? icons.text : h.kind;
      kids.push(el('span', { class: 'v', title: 'The victim\'s health the ' + h.kind + ' took (estimated: the demo has no amount for it)' }, h.eff != null && this.M.amounts ? '≈' + h.eff : ''));
      kids.push(el('span', { class: 'p w' }, icons && icons.weapon && window.C4.ui.iconNode ? window.C4.ui.iconNode(icons.weapon, label) : label));
      kids.push(el('span', { class: 'm' }, '✖'));
      return el('div', { class: cls + ' approx' }, ...kids);
    }
    const more = took(h);
    if (more != null) kids.push(el('span', { class: 'v', title: 'The record has ' + h.dmg + '; the victim had ' + more + ' health left and died: the hit took all of it (most likely the bullet went through him and hit him again - the record has the first hit only)' }, h.dmg + ' → ' + more));
    else if (h.dmg != null) kids.push(el('span', { class: 'v' }, String(h.dmg)));
    kids.push(el('span', { class: 'p' }, h.loc));
    const mark = (h.head ? 'HS' : '') + (h.head && h.lethal ? ' ' : '') + (h.lethal ? '✖' : '');
    if (mark) kids.push(el('span', { class: 'm' }, mark));
    return el('div', { class: cls }, ...kids);
  }

  destroy() {
    this.box.remove();
  }
}
