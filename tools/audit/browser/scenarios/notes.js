// First-person reload sounds: the view animations' notes as cues, only for the player in first person, the event's own sound
// only for the others.
await openDemo(ARGS.demos[0]); await to3d();
const v = cod4.replay.views['3d'], out = { problems: [] }, bad = s => out.problems.push(s);
for (let i = 0; i < 200 && !(v.sound && v.sound.cues && v.sound.cues.some(c => c.note)); i++) await S(100);
const Sd = v.sound, C = Sd ? Sd.cues : [], N = C.filter(c => c.note), off = C.filter(c => c.othersOnly);
if (!N.length) bad('no note cues');
if (!off.length) bad('no muted event sounds');
if (!C.every((c, i) => !i || C[i - 1].t <= c.t)) bad('cues out of order');
const n = N[0], e = off[0];
if (n && (!Sd.resolve(n, null, n.cl) || Sd.resolve(n, null, n.cl + 1))) bad('a note is not first person only');
if (e && (Sd.resolve(e, null, e.cl) || !Sd.resolve(e, null, e.cl + 1))) bad('an event sound is not for the others only');
if (n && Sd.resolve(n, null, n.cl)[0].is3d) bad('a note is 3D');
out.notes = N.length; out.muted = off.length;
out.ok = !out.problems.length;
out.summary = `${N.length} notes, ${off.length} event sounds for the others only` + (out.problems.length ? ': ' + out.problems.join('; ') : '');
return JSON.stringify(out);
