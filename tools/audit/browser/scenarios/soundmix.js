// The MP4 export's offline mix (SoundSystem.render) of a fixed stretch of a demo as hashes: the same camera path and
// the same cues give the same samples whenever the decoded sounds are the same - compare two runs (two exports of the
// sound files that must decode to the same samples: FLAC against the source PCM).
//   --args '{"demos":["a.dm_1"],"seconds":8}'
const out = { rows: [] };
const hex = async b => [...new Uint8Array(await crypto.subtle.digest('SHA-256', b))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 16);
for (const name of ARGS.demos) {
  const o = await openDemo(name), row = { name, ok: o.ok };
  out.rows.push(row);
  if (!o.ok) continue;
  await to3d();
  const R = cod4.replay, v = R.views['3d'];
  for (let i = 0; i < 100 && !(v.sound && v.sound.cues && v.fx); i++) await S(200);
  await S(3000);
  const snd = v.sound, rounds = R.d.rounds.filter(r => r.kind === 'round'), hashes = [];
  // two stretches: the middle round from its 12th second, the last round from its 5th; the listener stands where the
  // recorder is at the stretch's middle, looking along +x (fixed: the same in every run)
  for (const [r, at] of [[rounds[Math.floor(rounds.length / 2)], 12000], [rounds[rounds.length - 1], 5000]]) {
    const fps = 30, n = fps * (ARGS.seconds || 8), t0 = r.start + at, times = Array.from({ length: n }, (_, i) => t0 + i * 1000 / fps);
    const cl = R.d.meta.povClient, s = R.match.sampleAt(cl, t0 + n * 500 / fps) || { x: 0, y: 0, z: 0 };
    const L = { pos: [s.x, s.y, s.z + 60], right: [0, -1, 0] };
    const buf = await snd.render({ times, fps, speed: 1, path: times.map(() => L), fp: times.map(() => cl) });
    const cues = snd.cuesBetween(times[0] - 2500, times[n - 1]).length;
    let peak = 0, energy = 0;
    const ch = [0, 1].map(c => buf.getChannelData(c));
    for (const d of ch) for (let i = 0; i < d.length; i++) { const a = Math.abs(d[i]); if (a > peak) peak = a; energy += d[i] * d[i]; }
    // the same stretch again: what two renders of the same input differ by in this browser
    const again = await snd.render({ times, fps, speed: 1, path: times.map(() => L), fp: times.map(() => cl) });
    let repeat = 0;
    for (const c of [0, 1]) { const a = again.getChannelData(c), d = ch[c]; for (let i = 0; i < d.length; i++) { const x = Math.abs(d[i] - a[i]); if (x > repeat) repeat = x; } }
    hashes.push({ repeat, cues, frames: buf.length, rate: buf.sampleRate, peak: +peak.toFixed(6), rms: +Math.sqrt(energy / (2 * buf.length)).toFixed(6), left: await hex(ch[0].buffer.slice(ch[0].byteOffset, ch[0].byteOffset + ch[0].byteLength)), right: await hex(ch[1].buffer.slice(ch[1].byteOffset, ch[1].byteOffset + ch[1].byteLength)) });
  }
  row.mix = hashes;
  if (hashes.some(h => !h.cues || !h.peak)) row.ok = false;          // (a silent mix proves nothing)
}
out.ok = out.rows.every(r => r.ok);
out.summary = out.rows.map(r => r.name.slice(0, 22) + ': ' + (r.mix || []).map(h => `${h.cues} cues, peak ${h.peak}, rms ${h.rms}, ${h.left}/${h.right}, rendered twice: largest difference ${h.repeat}`).join(' | ')).join(' ; ');
return JSON.stringify(out);
