// Every demo opens; 2D; 3D in each camera; playback moves the time; a seek lands in the round it asks for.
const out = { rows: [] };
for (const name of ARGS.demos) {
  const o = await openDemo(name), row = { name: name.slice(0, 22), ok: o.ok, ms: o.ms };
  out.rows.push(row);
  if (!o.ok) continue;
  const R = cod4.replay, rounds = R.d.rounds.filter(r => r.kind === 'round');
  document.querySelector('#view-toggle [data-view="2d"]').click(); await S(600);
  row.twoD = document.body.dataset.view === '2d';
  row.load3d = await to3d();
  const v = R.views['3d'];
  row.world = !!v.world;
  for (const m of ['orbit', 'free', 'follow', 'fp']) { v.setMode(m); await S(300); if (v.cams.mode !== m) row.ok = false; }
  const r = rounds[Math.floor(rounds.length / 2)], t = r.start + 15000;
  R.seek(t); await S(300);
  row.seek = C4.events.roundAt(R.d.rounds, R.pb.t) === R.d.rounds.indexOf(r);
  if (!R.pb.playing) R.pb.toggle();
  const t0 = R.pb.t; await S(1200);
  if (R.pb.playing) R.pb.toggle();
  row.played = R.pb.t > t0;
  if (!row.twoD || !row.world || !row.seek || !row.played) row.ok = false;
}
out.ok = out.rows.every(r => r.ok);
out.summary = out.rows.map(r => `${r.name} ${r.ok ? 'ok' : 'FAILED ' + JSON.stringify(r)} (3D ${r.load3d} ms)`).join('; ');
return JSON.stringify(out);
