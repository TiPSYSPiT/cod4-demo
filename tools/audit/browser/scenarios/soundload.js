// What a demo fetches and decodes for its sounds, from the page's own network log (Resource Timing):
//   at load     the requests below maps3d/_sound and for sounds.json once the 3D view is up (sound on, nothing played)
//   first use   after `play` ms of playback from the middle round (the sounds are fetched 4 s before their cue)
//   whole demo  every file the demo's cues and loops can play (all aliases of each list, as tools/validate does),
//               decoded through SoundSystem.decode: files and bytes by kind, the decoded size (Float32 samples x 4
//               bytes), which decoder took them (decodeWav runs in the page's main thread, decodeAudioData is the
//               browser's)
//   thread      beats of a message loop of the main thread while one long sound is decoded: decodeWav is one call
//               (no beat can run inside it), decodeAudioData lets the loop run
//   --args '{"demos":["a.dm_1"],"play":8000,"long":"amb_emitters/emt_distant_traffic1"}'
performance.setResourceTimingBufferSize(50000);
const mod = await import(new URL('js/view3d/sound.js', location.href).href);
const out = { rows: [] };
const net = () => performance.getEntriesByType('resource').filter(e => /maps3d\/(_sound\/|[^/]+\/sounds\.json)/.test(e.name))
  .map(e => ({ url: e.name.split('maps3d/')[1].split('?')[0], bytes: e.encodedBodySize, status: e.responseStatus }));
const kinds = list => { const o = {}; for (const e of list) { const k = e.url.split('.').pop(); o[k] = o[k] || { files: 0, bytes: 0 }; o[k].files++; o[k].bytes += e.bytes; } return o; };
for (const name of ARGS.demos) {
  performance.clearResourceTimings();
  const o = await openDemo(name), row = { name, ok: o.ok };
  out.rows.push(row);
  if (!o.ok) continue;
  await to3d();
  const R = cod4.replay, v = R.views['3d'];
  for (let i = 0; i < 100 && !(v.sound && v.sound.cues); i++) await S(200);
  const snd = v.sound;
  if (!snd || !snd.cues) { row.ok = false; row.error = 'no sound system'; continue; }
  row.map = R.d.meta && R.d.meta.map;
  row.enabled = !!snd.enabled; row.cues = snd.cues.length; row.loops = snd.loopList.length;
  row.atLoad = net();
  // first use: playback from the middle round
  const rounds = R.d.rounds.filter(r => r.kind === 'round'), r = rounds[Math.floor(rounds.length / 2)];
  v.setMode('follow'); R.seek(r.start + 15000); await S(400);
  const n0 = net().length;
  if (!snd.enabled) v.setSound(true);
  if (!R.pb.playing) R.pb.toggle();
  await S(ARGS.play || 8000);
  if (R.pb.playing) R.pb.toggle();
  await S(1500);
  row.firstUse = { ms: ARGS.play || 8000, requests: net().length - n0, kinds: kinds(net().slice(n0)) };
  // the whole demo: every file its cues and loops can play
  const files = new Set();
  for (const c of snd.cues) for (const n of [c.alias, c.plr]) for (const e of snd.aliases[n] || []) files.add(e.f);
  for (const l of snd.loopList) for (const e of snd.aliases[l.alias] || []) files.add(e.f);
  performance.clearResourceTimings();
  const S1 = new mod.SoundSystem({ aliases: {} }, null);
  const dec = { decodeWav: { files: 0, samples: 0 }, decodeAudioData: { files: 0, samples: 0 }, failed: [] };
  let bytes = 0, at48k = 0;
  for (const f of [...files].sort()) {
    const a = await S1.decode(f);
    if (!a) { dec.failed.push(f); continue; }
    const n = a.channels.reduce((s, c) => s + c.length, 0), d = dec[/\.wav$/.test(f) ? 'decodeWav' : 'decodeAudioData'];
    d.files++; d.samples += n; bytes += n * 4;
    at48k += /\.mp3$/.test(f) ? n * 4 : Math.ceil(n * 48000 / a.rate) * 4;       // (what decoding at 48 kHz would hold)
  }
  const all = net().filter(e => !/\.json$/.test(e.url));
  row.whole = { files: files.size, requests: all.length, bytes: all.reduce((s, e) => s + e.bytes, 0), kinds: kinds(all), decodedBytes: bytes, decodedBytesAt48k: at48k,
    decoders: dec, notOk: all.filter(e => e.status && e.status !== 200).length };
  row.fileList = [...files].sort();
  if (dec.failed.length || row.whole.requests !== files.size) row.ok = false;
}
// the thread: beats of the main thread's message loop while a long sound is decoded
if (ARGS.long) {
  const th = out.thread = {};
  let beats = 0, on = true;
  const ch = new MessageChannel();
  ch.port1.onmessage = () => { beats++; if (on) ch.port2.postMessage(0); };
  ch.port2.postMessage(0);
  for (const ext of ['wav', 'flac']) {
    const r = await fetch('maps3d/_sound/' + ARGS.long + '.' + ext + '?thread');
    if (!r.ok) { th[ext] = 'not in this export'; continue; }
    const buf = await r.arrayBuffer();
    await S(50);
    const b0 = beats;
    if (ext === 'wav') { const a = mod.decodeWav(buf); th.wav = { decoder: 'decodeWav', samples: a.channels[0].length, beatsWhileDecoding: beats - b0 }; }
    else {
      const info = mod.flacInfo(buf), ab = await new OfflineAudioContext(info.channels, 1, info.rate).decodeAudioData(buf);
      th.flac = { decoder: 'decodeAudioData', samples: ab.length, beatsWhileDecoding: beats - b0 };
    }
  }
  on = false;
}
out.ok = out.rows.every(r => r.ok);
out.summary = out.rows.map(r => r.ok ? `${r.name.slice(0, 24)}: at load ${r.atLoad.map(e => e.url.split('/').pop()).join(', ')}; ${r.firstUse.ms} ms played ${r.firstUse.requests} files; whole demo ${r.whole.files} files ${(r.whole.bytes / 1e6).toFixed(2)} MB ${JSON.stringify(r.whole.kinds)}, decoded ${(r.whole.decodedBytes / 1e6).toFixed(1)} MB` : r.name + ' FAILED ' + (r.error || '')).join(' | ') +
  (out.thread ? ' | thread ' + JSON.stringify(out.thread) : '');
return JSON.stringify(out);
