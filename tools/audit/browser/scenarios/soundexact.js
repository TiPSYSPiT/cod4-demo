// The decoded sound files against reference samples, sample for sample (no tolerance): what the page's decoders
// return must be sample / 32768.
//   --args '{"list":"refs/list.json"}'   list: [{f: path below maps3d/_sound, ref: URL of the reference (16-bit PCM, little
//   endian, interleaved, no header), ch, rate, n (samples per channel)}]  [, "max": N files]
// A .wav (IMA ADPCM): the page's decodeWav against the reference (an independent decode of the same file).
// A .flac: decodeAudioData on an OfflineAudioContext at the file's own rate as the browser returns it (raw: exact, or
// the float of sample / 32767 for a sample above zero - Chromium), and what the viewer keeps (SoundSystem.decode:
// sound.js exactPcm16 after it) against the source PCM.
const mod = await import(new URL('js/view3d/sound.js', location.href).href);
const list = (await (await fetch(ARGS.list)).json()).slice(0, ARGS.max || 1e9);
const base = 'maps3d/_sound/';
const S0 = new mod.SoundSystem({ aliases: {} }, null);
const out = { files: 0, samples: 0, wav: { files: 0, samples: 0, equal: 0, other: 0 }, flacRaw: { files: 0, samples: 0, exact: 0, by32767: 0, other: 0, maxDiff: 0 },
  viewer: { files: 0, samples: 0, equal: 0, other: 0 }, formats: {}, bad: [], shortest: null, longest: null };
const k32767 = Math.fround(1 / 32767);
const cmp = (chans, pcm, nc, tally, raw) => {
  for (let c = 0; c < nc; c++) {
    const d = chans[c];
    for (let i = 0, o = c; i < d.length; i++, o += nc) {
      const s = pcm[o], v = d[i];
      if (v === s / 32768) tally[raw ? 'exact' : 'equal']++;
      else if (raw && s > 0 && (v === Math.fround(s * k32767) || v === Math.fround(s / 32767))) { tally.by32767++; const dd = v - s / 32768; if (dd > tally.maxDiff) tally.maxDiff = dd; }
      else tally.other++;
    }
  }
};
for (const f of list) {
  const buf = await (await fetch(base + f.f)).arrayBuffer();
  const pcm = new Int16Array(await (await fetch(f.ref)).arrayBuffer());
  const key = f.rate + ' Hz x ' + f.ch + (/\.flac$/.test(f.f) ? ' flac' : ' wav');
  out.formats[key] = (out.formats[key] || 0) + 1;
  out.files++; out.samples += f.n * f.ch;
  if (!out.shortest || f.n < out.shortest[1]) out.shortest = [f.f, f.n];
  if (!out.longest || f.n > out.longest[1]) out.longest = [f.f, f.n];
  const shape = (a, what) => { if (!a || a.rate !== f.rate || a.channels.length !== f.ch || a.channels[0].length !== f.n || pcm.length !== f.n * f.ch) { out.bad.push([f.f, what, a ? [a.rate, a.channels.length, a.channels[0].length] : null, [f.rate, f.ch, f.n, pcm.length]]); return false; } return true; };
  try {
    if (/\.wav$/.test(f.f)) {
      const a = mod.decodeWav(buf);
      if (shape(a, 'decodeWav')) { out.wav.files++; out.wav.samples += f.n * f.ch; cmp(a.channels, pcm, f.ch, out.wav, false); }
    } else {
      const info = mod.flacInfo(buf);
      if (!info || info.rate !== f.rate || info.channels !== f.ch || info.bits !== 16) out.bad.push([f.f, 'flacInfo', info]);
      const ab = await new OfflineAudioContext(f.ch, 1, f.rate).decodeAudioData(buf.slice(0));
      const raw = { rate: ab.sampleRate, channels: Array.from({ length: ab.numberOfChannels }, (_, c) => ab.getChannelData(c)) };
      if (shape(raw, 'decodeAudioData')) { out.flacRaw.files++; out.flacRaw.samples += f.n * f.ch; cmp(raw.channels, pcm, f.ch, out.flacRaw, true); }
    }
    // the viewer's own path (fetch, decode, the cache)
    const a = await S0.decode(f.f);
    if (shape(a, 'SoundSystem.decode')) { out.viewer.files++; out.viewer.samples += f.n * f.ch; cmp(a.channels, pcm, f.ch, out.viewer, false); }
  } catch (err) { out.bad.push([f.f, String(err)]); }
}
out.ok = !out.bad.length && out.wav.other === 0 && out.flacRaw.other === 0 && out.viewer.other === 0 && out.viewer.files === out.files;
out.summary = `${out.files} files, ${out.samples} samples; decodeWav: ${out.wav.files} files, ${out.wav.equal} equal, ${out.wav.other} not; decodeAudioData raw: ${out.flacRaw.files} files, ${out.flacRaw.exact} = s/32768, ${out.flacRaw.by32767} = s/32767, ${out.flacRaw.other} other; viewer: ${out.viewer.files} files, ${out.viewer.equal} equal, ${out.viewer.other} not; bad ${out.bad.length}`;
return JSON.stringify(out);
