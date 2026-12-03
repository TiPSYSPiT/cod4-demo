// A first-person MP4 around one of the recorder's kills, with its HUD and sounds, from the export dialog.
await openDemo(ARGS.demos[0]); await to3d();
const R = cod4.replay, v = R.views['3d'], d = R.d, cl = R.match.followedAt(d.rounds[2].start + 5000);
const k = d.kills.filter(x => x.attacker === cl)[3] || d.kills[10];
v.setMode('fp'); R.focus = k.attacker; R.seek(k.t); await S(600);
const st = await exportCurrent();
return JSON.stringify({ ok: /^Saved /.test(st), summary: st });
