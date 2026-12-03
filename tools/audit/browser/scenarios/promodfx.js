// Promod's client settings in the picture (view3d.js load, Graphics option Promod client settings; promod/client.gsc
// use_config): for a demo of a Promod server with the option on (the default) the effects' particle clouds are not drawn
// (fx_drawClouds 0), the effects' lights light nothing (r_dlightLimit 0), no fog (r_fog 0), and the lights' specular
// highlights are scaled to nothing (r_specularColorScale 0); with the option off all four are the stock game's.
// Checked (1) on the view's state, (2) with effects of the map's data played in front of the camera - one with a cloud
// element, one with a light: the same effect draws fewer sprites without its cloud and exactly as many as with it when
// the setting is the stock one, its light is there but never among the lights the picture is lit with -, (3) on moments
// spread over the demo: no light lights the picture, (4) after switching the option off in the Graphics popover (the 3D
// view is made anew): the stock settings, and the effect's light lights. ARGS.shots: also pictures of (2).
// A demo of another server: only that the option does nothing there.
await openDemo(ARGS.demo || ARGS.demos[0]); await to3d();
const R = cod4.replay, out = { ok: true, problems: [], map: R.d.meta.map, shots: {} }, bad = s => { out.ok = false; if (out.problems.length < 10) out.problems.push(s); };
const L = await import(new URL('js/view3d/lighting.js', document.baseURI).href);
const ready = async () => { for (let i = 0; i < 600 && !(R.views['3d'] && R.views['3d'].world && R.views['3d'].fx); i++) await S(100); await S(3000); return R.views['3d']; };
let v = await ready();
const meta = R.d.meta, promodDemo = /promod/i.test(meta.mod || '') || /promod/i.test(meta.fsGame || '') || !!meta.promodVersion;   // (actors.js isPromod)
out.promodDemo = promodDemo;
const T_CLOUD = 4, T_OMNI = 6;
const rounds = R.d.rounds.filter(r => r.kind === 'round'), t0 = rounds[Math.min(2, rounds.length - 1)].start + 12000;

/** the settings of a view against what they must be: on = Promod's */
const state = (V, on, label) => {
  if (!!V.promodClient !== on) bad(label + ': promodClient ' + V.promodClient);
  if (V.fx.noClouds !== on || V.fx.noLights !== on) bad(label + ': effects noClouds ' + V.fx.noClouds + ', noLights ' + V.fx.noLights);
  if (L.specularState().lights !== (on ? 0 : 1)) bad(label + ': the lights\' specular scale ' + L.specularState().lights);
  if (on && V.scene.fog) bad(label + ': fog drawn');
  if (!on && !!V.scene.fog !== !!(R.d.meta.fog && V.world && V.world.lightGrid)) bad(label + ': fog ' + !!V.scene.fog + ', the server\'s ' + JSON.stringify(R.d.meta.fog));
};

/** one effect definition played alone in front of the camera, the effects' clock stepped: per step the sprites, the
 *  effect's lights and the lights the picture is lit with -> {sprites, lights, lit, shot} */
const play = (V, name, dist, up, dur, shot) => {
  const fx = V.fx, def = fx.defs[name], cam = V.camera;
  V.setMode('fp'); frame3d(t0); frame3d(t0);
  cam.updateMatrixWorld();
  const m = cam.matrixWorld.elements;
  let f = [-m[8], -m[9], 0]; const fl = Math.hypot(f[0], f[1]) || 1; f = [f[0] / fl, f[1] / fl, 0];
  const origin = [cam.position.x + f[0] * dist, cam.position.y + f[1] * dist, cam.position.z + up];
  const placed = fx.effects, base = 1e6;
  fx.effects = [{ def, frame: { origin, axis: [[1, 0, 0], [0, 1, 0], [0, 0, 1]] }, begin: base + 100, seed: 4242, light: null }];
  const r = { sprites: 0, lights: 0, lit: 0, shot: null };
  let best = -1, bestAt = 0;
  try {
    for (let dt = 0; dt <= dur; dt += 25) {
      fx.update(base + dt, cam, null, { ambient: true, demo: false });
      r.sprites += fx.count; r.lights = Math.max(r.lights, fx.lights.length); r.lit = Math.max(r.lit, L.DLIGHTS.count.value);
      if (fx.count + 50 * fx.lights.length > best) { best = fx.count + 50 * fx.lights.length; bestAt = dt; }
    }
    if (shot) {
      // (the frame with the effect at its strongest: the view's own render with the effects' clock held there)
      const upd = fx.update, opts = V.fxOpts;
      fx.update = (t, ...a) => upd.call(fx, base + bestAt, a[0], a[1], { ambient: true, demo: false });
      V.fxOpts = { ambient: true, demo: false };
      try { frame3d(t0); frame3d(t0); r.shot = V.renderer.domElement.toDataURL('image/jpeg', 0.88); } finally { fx.update = upd; V.fxOpts = opts; }
    }
  } finally { fx.effects = placed; L.DLIGHTS.count.value = 0; }
  return r;
};
/** the first definition of the map's effect data with an element of this type and something to draw */
const has = (V, n, type) => !!V.fx.defs[n] && (V.fx.defs[n].elems || []).some(e => e.type === type);
const pick = (V, type, want) => has(V, want, type) ? want : Object.keys(V.fx.defs).sort().find(n => has(V, n, type));

const cloudFx = pick(v, T_CLOUD, 'explosions/small_vehicle_explosion'), lightFx = pick(v, T_OMNI, 'explosions/grenadeexp_default');
out.effects = { cloud: cloudFx || null, light: lightFx || null };
if (!cloudFx) bad('no effect with a cloud element in the map\'s data');
if (!lightFx) bad('no effect with a light in the map\'s data');

// (an effect's textures and debris models load when it is first drawn: each is played once before anything is counted)
const warm = async V => { for (const n of [cloudFx, lightFx]) if (n) play(V, n, 220, 10, 1500, false); await S(1500); for (const n of [cloudFx, lightFx]) if (n) play(V, n, 220, 10, 1500, false); await S(500); };
await warm(v);
if (!promodDemo) {
  // not a Promod server's demo: the option does nothing
  state(v, false, 'a demo of another server');
} else {
  // (1) the option on (the default)
  state(v, true, 'option on');
  // (2) the effects, with Promod's settings and - the two flags turned by hand in the same view - with the stock ones
  const fx = v.fx, run = (name, flags, shot) => { fx.noClouds = flags; fx.noLights = flags; try { return play(v, name, 220, 10, 1500, shot); } finally { fx.noClouds = fx.noLights = true; } };
  if (cloudFx) {
    const on = run(cloudFx, true, ARGS.shots), off = run(cloudFx, false, ARGS.shots);
    out.cloud = { name: cloudFx, spritesPromod: on.sprites, spritesStock: off.sprites };
    if (!(off.sprites > on.sprites)) bad(cloudFx + ': ' + on.sprites + ' sprites without clouds, ' + off.sprites + ' with');
    if (ARGS.shots) { out.shots.cloud_promod = on.shot; out.shots.cloud_stock = off.shot; }
  }
  if (lightFx) {
    const on = run(lightFx, true, ARGS.shots), off = run(lightFx, false, ARGS.shots);
    out.light = { name: lightFx, lightsPromod: on.lights, litPromod: on.lit, lightsStock: off.lights, litStock: off.lit };
    if (!(on.lights > 0)) bad(lightFx + ': no light element reached');
    if (on.lit !== 0) bad(lightFx + ': ' + on.lit + ' lights light the picture with Promod\'s settings');
    if (!(off.lit > 0)) bad(lightFx + ': no light lights the picture with the stock settings');
    if (ARGS.shots) { out.shots.light_promod = on.shot; out.shots.light_stock = off.shot; }
  }
  // (3) the demo's own frames: no light lights the picture
  out.moments = { n: 0, withLights: 0, lit: 0 };
  for (let k = 0; k < 24; k++) {
    const r = rounds[(k * 3) % rounds.length], t = r.start + 5000 + (k * 4931) % 50000;
    R.seek(t); R.frame(t); v.renderFrame(0, 0, true); v.renderFrame(0, 0, true);
    out.moments.n++;
    if (v.fx.lights.length) out.moments.withLights++;
    if (L.DLIGHTS.count.value) out.moments.lit++;
  }
  if (out.moments.lit) bad(out.moments.lit + ' of ' + out.moments.n + ' moments of the demo are lit by an effect\'s light');
  // (4) the option off: the view is made anew with the stock settings
  const sel = v.gSelects.promod;
  sel.value = 'off'; sel.dispatchEvent(new Event('change'));
  for (let i = 0; i < 600 && R.views['3d'] === v; i++) await S(100);
  const v2 = await ready();
  if (v2 === v) bad('the option did not make the 3D view anew');
  else {
    state(v2, false, 'option off');
    await warm(v2);
    if (lightFx) {
      const off = play(v2, lightFx, 220, 10, 1500, false);
      out.lightOff = { lights: off.lights, lit: off.lit };
      if (!(off.lit > 0)) bad(lightFx + ' with the option off: no light lights the picture');
    }
    if (cloudFx && out.cloud) {
      const off = play(v2, cloudFx, 220, 10, 1500, false);
      out.cloudOff = { sprites: off.sprites };
      if (off.sprites !== out.cloud.spritesStock) bad(cloudFx + ' with the option off: ' + off.sprites + ' sprites, ' + out.cloud.spritesStock + ' expected');
    }
  }
  try { localStorage.removeItem('cod4demo.graphics'); } catch (err) { /* not stored */ }
}
out.summary = `${out.map}${promodDemo ? '' : ' (not a Promod demo)'}: ` + (out.problems.length ? out.problems.join('; ') :
  promodDemo ? `settings as Promod's with the option on and the stock game's with it off; ${cloudFx}: ${out.cloud.spritesPromod} sprites without its cloud, ${out.cloud.spritesStock} with; ` +
    `${lightFx}: ${out.light.lightsPromod} light(s), ${out.light.litPromod} lighting the picture (stock: ${out.light.litStock}); ${out.moments.n} moments of the demo, ${out.moments.withLights} with effect lights, none lighting the picture`
    : 'the option does nothing');
return JSON.stringify(out);
