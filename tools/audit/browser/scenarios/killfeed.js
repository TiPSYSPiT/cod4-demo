// The option defaults and "Reset to defaults" (every control of the Display and Graphics popovers, the camera), the game's kill
// feed (message window, icons, colours) and the Scoreboard tab's background.
await openDemo(ARGS.demos[0]);
const R = cod4.replay, d = R.d, out = { problems: [] }, bad = s => out.problems.push(s);
await to3d();
const v = R.views['3d'], W = C4.killfeed.WINDOWS[0], M = C4.killfeed.MessageWindow;

// Reset to defaults: from any saved state back to app/defaults.js, nothing left saved. The defaults are written out
// here (a default changed in defaults.js must be changed here too - on purpose).
const DISPLAY = { players: 'models', props: 'high', xray: 'off', viewLines: false, rings: false, enemyNames: true, killfeed: true, hud: true,
  items: true, casings: true, tracers: false, hitDamage: true, sound: true, volume: 0.3, camera: 'fp' };
const GRAPHICS = { lighting: 'game', shadows: 'on', specular: 'off', fx: 'demo', viewmodel: 'on', crosshair: 'on', decals: 'off', marks: 'on', antialias: 'on', scale: '100', promod: 'on' };
const OPTION_KEYS = ['players', 'props', 'xray', 'viewLines', 'rings', 'enemyNames', 'killfeed', 'hud', 'items', 'casings', 'tracers', 'hitDamage', 'sound',
  'sound.volume', 'graphics', 'camera2'].map(k => 'cod4demo.' + k);
const saved = () => OPTION_KEYS.filter(k => localStorage.getItem(k) != null);
// (the popovers' own controls, changed as the viewer changes them: each choice applies and is remembered)
const pick = (sel, value) => { sel.value = value; sel.dispatchEvent(new Event('change')); };
const tick = (box, on) => { box.checked = on; box.dispatchEvent(new Event('change')); };
const resetButton = V => [...V.panels.find(p => p.key === 'display').node.querySelectorAll('button')].find(b => /Reset to defaults/.test(b.textContent));
/** the view's state and its controls against the defaults -> the options that differ */
const offDefault = V => {
  const A = V.actors, B = V.switchBoxes, wrong = [], is = (name, got, want) => { if (got !== want) wrong.push(name + ' ' + got); };
  is('players', A.mode, DISPLAY.players); is('players control', V.playersSel.value, DISPLAY.players);
  is('props', V.world.props.mode, DISPLAY.props); is('props control', V.propsSel.value, DISPLAY.props);
  is('xray', V.xrayMode, DISPLAY.xray); is('xray control', V.xraySel.value, DISPLAY.xray);
  for (const k of ['viewLines', 'rings', 'enemyNames']) { is(k, A[k], DISPLAY[k]); is(k + ' control', B[k].checked, DISPLAY[k]); }
  is('killfeed', V.killfeedOn, DISPLAY.killfeed); is('killfeed control', V.killfeedBox.checked, DISPLAY.killfeed);
  is('hud', V.hud.enabled, DISPLAY.hud); is('hud control', V.hudBox.checked, DISPLAY.hud);
  is('items', V.itemsOn, DISPLAY.items); is('items control', V.itemsBox.checked, DISPLAY.items);
  is('casings', V.casingsOn, DISPLAY.casings); is('casings control', V.casingsBox.checked, DISPLAY.casings);
  is('tracers', V.tracers.enabled, DISPLAY.tracers); is('tracers control', V.tracersBox.checked, DISPLAY.tracers);
  is('hitDamage', A.hitDamage, DISPLAY.hitDamage); is('hitDamage control', V.hitDamageBox.checked, DISPLAY.hitDamage);
  is('sound', V.soundWanted, DISPLAY.sound); is('volume', V.soundVolume, DISPLAY.volume); is('volume control', Number(V.soundVol.value), DISPLAY.volume);
  is('camera', V.cams.mode, DISPLAY.camera); is('camera control', V.modeSel.value, DISPLAY.camera);
  for (const [k, val] of Object.entries(GRAPHICS)) { if (!V.gSelects[k]) wrong.push('no Graphics control ' + k); else is('graphics ' + k, V.gSelects[k].value, val); }
  for (const k of Object.keys(V.gSelects)) if (!(k in GRAPHICS)) wrong.push('a Graphics control this check does not know: ' + k);
  is('POV weapon', V.viewmodel.enabled, true); is('crosshair', V.viewmodel.crosshair, true);
  // (the 3D picture: multisampled, at the page's pixels per CSS pixel)
  is('antialiasing', V.renderer.getContext().getContextAttributes().antialias, true); is('render scale', V.renderer.getPixelRatio(), Math.min(2, devicePixelRatio || 1));
  return wrong;
};
// the start: nothing chosen, everything at its default
if (saved().length) bad('options saved before any choice: ' + saved().join(' '));
if (offDefault(v).length) bad('the start is not the defaults: ' + offDefault(v).join(', '));
// 1. every Display option, the volume, the camera and the Graphics options that switch at once: changed, then Reset - the
//    same view goes back, at once
pick(v.playersSel, 'simple'); pick(v.propsSel, 'low'); pick(v.xraySel, 'names');
tick(v.switchBoxes.viewLines, true); tick(v.switchBoxes.rings, true); tick(v.switchBoxes.enemyNames, false);
tick(v.killfeedBox, false); tick(v.hudBox, false); tick(v.itemsBox, false); tick(v.casingsBox, false); tick(v.tracersBox, true); tick(v.hitDamageBox, false); tick(v.soundBtn, false);
v.soundVol.value = '0.6'; v.soundVol.dispatchEvent(new Event('input'));
v.modeSel.querySelector('button[data-v="orbit"]').click();
pick(v.gSelects.viewmodel, 'off'); pick(v.gSelects.crosshair, 'off'); pick(v.gSelects.decals, 'on'); pick(v.gSelects.marks, 'off'); pick(v.gSelects.scale, '75');
await S(300);
if (v.renderer.domElement.width !== Math.floor(v.w * Math.min(2, devicePixelRatio || 1) * 0.75) || v.hudCanvas.width !== Math.round(v.w * Math.min(2, devicePixelRatio || 1))) bad('Render scale 75 %: the 3D canvas is ' + v.renderer.domElement.width + ' wide, the HUD canvas ' + v.hudCanvas.width + ', the view ' + v.w);
if (saved().length !== OPTION_KEYS.length) bad('a changed option was not saved: ' + OPTION_KEYS.filter(k => !saved().includes(k)).join(' '));
out.changed = offDefault(v).length;
if (out.changed !== 37) bad('the changes did not all apply: ' + out.changed + ' differences from the defaults, 37 expected');
resetButton(v).click();
await S(500);
if (R.views['3d'] !== v) bad('Reset rebuilt the 3D view although only options that switch at once had changed');
if (offDefault(R.views['3d']).length) bad('Reset to defaults (same view): ' + offDefault(R.views['3d']).join(', '));
if (saved().length) bad('Reset to defaults left saved options: ' + saved().join(' '));
// 2. a saved Graphics choice that needs the map loaded again (an earlier visit's: stored, not applied here): Reset
//    forgets it and rebuilds the view
localStorage.setItem('cod4demo.graphics', JSON.stringify({ fx: 'all' }));
resetButton(R.views['3d']).click();
// (the rebuilt view: its map loaded, the kill feed's font and icons there)
for (let i = 0; i < 600 && !(R.views['3d'] && R.views['3d'] !== v && R.views['3d'].world && R.views['3d'].feedAssets); i++) await S(200);
await S(2500);
const V = R.views['3d'], F = V.feed;
if (V === v) bad('Reset did not rebuild the 3D view for a saved Effects choice');
if (offDefault(V).length) bad('Reset to defaults (rebuilt view): ' + offDefault(V).join(', '));
if (saved().length) bad('Reset to defaults left saved options: ' + saved().join(' '));
const oldKeys = Object.keys(localStorage).filter(k => k.startsWith('cod4demo3d.'));
if (oldKeys.length) bad('keys with the old prefix: ' + oldKeys.join(' '));

// the window: 4 lines, the fifth fades the oldest out at once, emptied by a map_restart
const w = new M(W, [0, 1000, 2000, 3000, 4000].map(t => ({ t })), [6000]);
if (w.lines[0].end !== 4000 + W.fadeOut) bad('the fifth line does not push the first out: ' + w.lines[0].end);
if (w.lines[1].end !== 1000 + W.time) bad('a line ends early: ' + w.lines[1].end);
if (w.at(6100).length) bad('lines survive the map_restart');
if (Math.abs(w.alpha(w.lines[0], 4250) - 0.5) > 1e-6) bad('fade out: ' + w.alpha(w.lines[0], 4250));

// every kill has the game's icon; a headshot only the headshot's; the weapons as the weapon files say
for (const k of d.kills) {
  const ic = C4.weapons.killIcons(k);
  if (!ic.game) bad('no icon for kill at ' + k.t);
  else if (k.headshot && ic.game.file !== 'death_headshot.png') bad('headshot icon at ' + k.t + ': ' + ic.game.file);
}
const ak = C4.weapons.weaponIcon('ak47_mp'), usp = C4.weapons.weaponIcon('usp_silencer_mp'), c4 = C4.weapons.weaponIcon('c4_mp');
if (!ak.flip || ak.lines[0] !== 2.8 || ak.lines[1] !== 0.7) bad('ak47: ' + JSON.stringify(ak));
if (!usp || !usp.flip || usp.lines[0] !== 1.4) bad('usp: ' + JSON.stringify(usp));
if (!c4 || c4.flip) bad('c4: ' + JSON.stringify(c4));

// colours relative to the viewer: same team ^8, the other ^9, no team ^7
const k = d.kills.find(x => x.attackerTeam && x.victimTeam && x.attackerTeam !== x.victimTeam && x.attacker !== x.victim);
const L = F.line(k, k.attackerTeam), N = F.line(k, null);
if (!L.attacker.startsWith('^8') || !L.victim.startsWith(' ^9')) bad('team codes: ' + L.attacker + L.victim);
if (!N.attacker.startsWith('^7') || !N.victim.startsWith(' ^7')) bad('codes without a team: ' + N.attacker + N.victim);

// drawn lower left, in every camera
R.seek(k.t + 700); R.frame(k.t + 700);
for (const mode of ['fp', 'orbit']) {
  V.setMode(mode); V.needsRender = true; await S(300);
  const c = V.hudCanvas, h = c.height, a = c.getContext('2d').getImageData(0, Math.round(h * 0.7), Math.round(c.width * 0.45), Math.round(h * 0.3)).data;
  let n = 0; for (let i = 3; i < a.length; i += 4) if (a[i]) n++;
  if (n < 200) bad(mode + ': no kill feed on the canvas (' + n + ')');
}

// the Scoreboard tab on the page's background
document.querySelector('#details-btn').click(); await S(300);
document.querySelector('[data-tab="scoreboard"]').click(); await S(100);
const bg = s => getComputedStyle(document.querySelector(s)).backgroundColor;
if (bg('.details') !== bg('body')) bad('Scoreboard tab background: ' + bg('.details'));
document.querySelector('#details-btn').click(); await S(100);

out.ok = !out.problems.length;
out.summary = `${d.kills.length} kills` + (out.problems.length ? ': ' + out.problems.slice(0, 6).join('; ') : `, defaults (${OPTION_KEYS.length} saved options, ${Object.keys(GRAPHICS).length} Graphics controls), Reset (same view and rebuilt view), window, icons, colours, position, Scoreboard tab as expected`);
return JSON.stringify(out);
