/* Tab "Hits": the aim offset (crosshair vs the enemy's head / chest at each hit and near miss, a polar chart) and the hit
 * distribution (every hit on the game's player model, front and back, and the hit groups) - DemoData.hits (analysis/hits.js),
 * filtered by shooter, team, weapon and round. Drawn on two canvases when the tab opens (HiDPI); the figure image
 * (assets/hits/figure.png, made from the game's model: tools/hits/make_hitfigure.py) loads then. */
(function (C4) {
  'use strict';
  const { el, clear } = C4.ui;
  const RINGS = [2, 5, 10], EDGE = 15;          // degrees: the chart's rings and its edge (shots beyond: on the edge, faint)
  let figureImg = null;                         // the figure image, loaded once
  const loadFigure = () => figureImg || (figureImg = new Promise((ok, no) => {
    const im = new Image();
    im.onload = () => ok(im);
    im.onerror = () => no(new Error('assets/hits/figure.png not loaded'));
    im.src = C4.hitFigure.figure.image;
  }));
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const median = a => { const v = a.slice().sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; };
  const pct = (n, of) => (of ? (n / of * 100).toFixed(1) + '%' : '–');
  /** a canvas at CSS size w x h, drawn at the device's pixel ratio -> {cv, g, w, h} */
  function canvas(w, h) {
    const cv = el('canvas', { class: 'hits-canvas' }), k = Math.min(3, window.devicePixelRatio || 1);
    cv.width = Math.round(w * k); cv.height = Math.round(h * k);
    cv.style.width = w + 'px'; cv.style.height = h + 'px';
    const g = cv.getContext('2d');
    g.scale(k, k);
    return { cv, g, w, h };
  }

  function render(root, app) {
    const d = app.data, H = d.hits, F = C4.hitFigure;
    clear(root);
    if (!H || !F || (!H.hits.length && !H.misses.length)) {
      root.append(el('div', { class: 'banner banner-note' }, el('strong', null, 'n/a: '),
        'no bullet hits on players in this demo. A demo carries the server\'s hit events of the shots the recorder\'s view received; ' +
        (H ? 'this one has none in the counted time (match rounds while live).' : 'this demo was read without them.')));
      return;
    }
    // ---- the filters: shooter, team, weapon, round
    const f = { shooter: '', team: '', weapon: '', round: '', target: 'head', misses: true };
    const sel = (label, opts, key) => el('label', { class: 'sel hits-sel' }, el('small', null, label),
      el('select', { onchange: e => { f[key] = e.target.value; update(); } }, opts));
    const players = el('select', { onchange: e => { f.shooter = e.target.value; update(); } }, el('option', { value: '' }, 'All players'));
    for (const t of d.teams.map(x => x.key).concat('spectator')) {
      const ps = d.players.filter(p => p.team === t && (H.hits.some(h => h.shooter === p.client) || H.misses.some(m => m.shooter === p.client)));
      if (!ps.length) continue;
      const og = el('optgroup', { label: app.teamName(t) });
      for (const p of ps) og.append(el('option', { value: String(p.client) }, p.cleanName));
      players.append(og);
    }
    const teamKeys = [...new Set(H.hits.concat(H.misses).map(h => h.team).filter(t => t === 'A' || t === 'B'))];
    const weapons = [...new Set(H.hits.concat(H.misses).map(h => h.weapon).filter(Boolean))].sort();
    const matchRounds = d.rounds.map((r, i) => [r, i]).filter(([r]) => r.kind === 'round');
    const targetSeg = C4.ui.segmented([['head', 'Head', 'the angle to the head (the head box of the stance\'s aiming pose)'], ['chest', 'Chest', 'the angle to the upper chest (the collarbone boxes)']],
      v => { targetSeg.value = v; f.target = v; update(); });
    targetSeg.value = 'head';
    const missBox = el('input', { type: 'checkbox', checked: true, onchange: e => { f.misses = e.target.checked; update(); } });
    const bar = el('div', { class: 'toolbar hits-bar' },
      el('label', { class: 'sel hits-sel' }, el('small', null, 'Player'), players),
      teamKeys.length > 1 ? sel('Team', [el('option', { value: '' }, 'Both teams'), ...teamKeys.map(k => el('option', { value: k }, app.teamName(k)))], 'team') : null,
      sel('Weapon', [el('option', { value: '' }, 'All weapons'), ...weapons.map(w => el('option', { value: w }, C4.weapons.label(w)))], 'weapon'),
      matchRounds.length ? sel('Round', [el('option', { value: '' }, 'Whole match'), ...matchRounds.map(([r, i], k) => el('option', { value: String(i) }, 'Round ' + (k + 1)))], 'round') : null,
      el('label', { class: 'sw hits-sw', title: 'shots that hit nobody with an enemy within ' + 6 + '° of the crosshair: faint dots (≈ - no line-of-sight test)' },
        el('span', { class: 'sw-l' }, 'Near misses ≈'), Object.assign(missBox, { className: 'tog' })),
      el('span', { class: 'spacer' }),
      el('span', { class: 'muted hits-src' }, H.exact ? 'CODTV: every hit with its exact hit location'
        : H.exactHits ? 'CODTV: ' + H.exactHits + ' hits with their exact location, ' + (H.hits.length - H.exactHits) + ' from the server\'s hit events (≈) - its record missed them'
          : 'the server\'s hit events in this demo (the shots the recorder\'s view received)'));

    // ---- the two cards
    const aimStats = el('div', { class: 'hits-stats' }), aimBox = el('div', { class: 'hits-chart' });
    const figBox = el('div', { class: 'hits-figure' }), table = el('table', { class: 'hits-groups' }), groupNote = el('p', { class: 'note hits-gnote' });
    const legend = (miss) => el('div', { class: 'hits-legend' },
      el('span', null, el('i', { class: 'dot hit' }), 'hit'), el('span', null, el('i', { class: 'dot head' }), 'head hit'),
      el('span', null, el('i', { class: 'dot kill' }), 'kill shot'), el('span', null, el('i', { class: 'dot miss' }), miss));
    root.append(bar,
      el('div', { class: 'hits-cards' },
        el('section', { class: 'hits-card' },
          el('div', { class: 'hits-head' }, el('h4', null, 'Aim offset — crosshair vs enemy'), targetSeg),
          el('p', { class: 'note' }, 'At each hit: the angle between the shooter\'s view and the victim\'s ' +
            'head or chest; near misses: the enemy nearest the crosshair. The view is known to ~0.1°, the hits scatter about 1° (the weapon\'s spread, 20 Hz view angles, lag): offsets under ~1° are within the data\'s accuracy.'),
          el('div', { class: 'hits-aim' }, aimBox, aimStats), legend('near miss ≈')),
        el('section', { class: 'hits-card' },
          el('div', { class: 'hits-head' }, el('h4', null, 'Hit distribution')),
          el('p', { class: 'note' }, 'Where the bullets hit, on the game\'s model (' + F.model.body + '), front and back: each hit on the engine\'s hit box it ' +
            (H.exact ? 'hit (CODTV: exact hit location).' : (H.exactHits ? 'hit (CODTV: exact) or ' : '') + 'went through - the ray from the shooter through the impact, the victim placed where the server traced him (lag), the highest priority box as the game decides.')),
          el('div', { class: 'hits-dist' }, figBox, el('div', null, table, groupNote)), legend('near miss ≈ (where the crosshair passed)'))));

    // ---- drawing
    const colors = () => ({ hit: css('--hit-blue') || '#4a8cff', head: css('--hit-yellow') || '#f5b72a', kill: css('--hit-red') || '#ff5a4a', grid: 'rgba(255,255,255,.1)', label: css('--dim') || '#84848c' });
    const dotColor = (h, C) => (h.lethal ? C.kill : h.head ? C.head : C.hit);
    function drawAim(hits, misses) {
      const C = colors(), size = 420, R = 196, cx = size / 2, cy = size / 2, per = R / EDGE;
      const { cv, g } = canvas(size, size);
      g.strokeStyle = C.grid; g.lineWidth = 1;
      for (const r of RINGS.concat(EDGE)) { g.beginPath(); g.arc(cx, cy, r * per, 0, Math.PI * 2); g.stroke(); }
      g.beginPath(); g.moveTo(cx - R, cy); g.lineTo(cx + R, cy); g.moveTo(cx, cy - R); g.lineTo(cx, cy + R); g.stroke();
      g.fillStyle = C.label; g.font = '500 10px "JetBrains Mono", monospace';
      for (const r of RINGS) g.fillText(r + '°', cx + r * per + 3, cy - 4);
      const key = f.target === 'head' ? 'aimHead' : 'aimChest';
      const dot = (o, col, faint) => {
        let dx = o[0], dy = o[1]; const r = Math.hypot(dx, dy), out = r > EDGE;
        if (out) { dx *= EDGE / r; dy *= EDGE / r; }
        g.globalAlpha = faint ? 0.3 : out ? 0.45 : 0.95;
        g.fillStyle = col;
        g.beginPath(); g.arc(cx + dx * per, cy - dy * per, faint ? 1.6 : 2.8, 0, Math.PI * 2); g.fill();
      };
      if (f.misses) for (const m of misses) if (m[key]) dot(m[key], C.hit, true);
      for (const h of hits) if (h[key]) dot(h[key], dotColor(h, C), false);
      g.globalAlpha = 1;
      clear(aimBox).append(cv);
      const rh = hits.filter(h => h[key]).map(h => Math.hypot(...h[key])), rm = misses.filter(m => m[key]).map(m => Math.hypot(...m[key]));
      const mh = median(rh), mm = median(rm);
      clear(aimStats).append(
        el('div', null, el('small', null, 'target'), el('b', null, f.target)),
        el('div', null, el('small', null, 'hits'), el('b', null, String(rh.length))),
        el('div', null, el('small', null, 'median offset'), el('b', null, mh == null ? '–' : mh.toFixed(1) + '°')),
        el('div', null, el('small', null, 'within 2°'), el('b', null, rh.length ? Math.round(rh.filter(r => r <= 2).length / rh.length * 100) + '%' : '–')),
        f.misses ? el('div', { class: 'faint' }, el('small', null, 'near misses ≈'), el('b', null, rm.length + (mm == null ? '' : ' · ' + mm.toFixed(1) + '°'))) : null);
    }
    // the figure: the image (front | back, 10 px per unit) at half size; a hit on its bone's box in the bind pose
    const boxOfBone = new Map();
    for (const a of F.figure.boxes) if (!boxOfBone.has(a[0])) boxOfBone.set(a[0], a);
    const FG = F.figure, K = 0.38, VW = FG.viewWidth * K, VH = FG.viewHeight * K, S = FG.pxPerUnit * K;
    const project = (P, back) => [(back ? VW : 0) + VW / 2 + (back ? -P[1] : P[1]) * S, VH - (P[2] + FG.feet) * S];
    // a hit's place in its box (h.uvw: -1..1 inside, beyond outside - the victim's place is known to a few units) mapped into the
    // box smoothly (tanh): the centre as it is, the edges and beyond compressed - never on the edge itself
    const into = u => 0.92 * Math.tanh(0.9 * u);
    function hitPoint(h) {
      const a = boxOfBone.get(h.bone);
      if (!a) return null;
      const R = a.slice(1, 10), p = a.slice(10, 13), mins = a.slice(13, 16), maxs = a.slice(16, 19);
      const q = [0, 1, 2].map(k => (mins[k] + maxs[k]) / 2 + into(h.uvw[k]) * (maxs[k] - mins[k]) / 2);
      // (the point on the box's face towards the viewer: its depth does not show)
      const P = [0, 1, 2].map(k => p[k] + R[3 * k] * q[0] + R[3 * k + 1] * q[1] + R[3 * k + 2] * q[2]);
      return project(P, h.back);
    }
    async function drawFigure(hits, misses) {
      const C = colors();
      const { cv, g } = canvas(2 * VW, VH + 16);
      try { g.drawImage(await loadFigure(), 0, 0, 2 * VW, VH); } catch (err) { g.fillStyle = C.label; g.fillText(err.message, 10, 20); }
      g.fillStyle = C.label; g.font = '500 10px "JetBrains Mono", monospace'; g.textAlign = 'center';
      g.fillText('FRONT', VW / 2, VH + 12); g.fillText('BACK', VW * 1.5, VH + 12);
      if (f.misses) {
        // (a crouched enemy's heights scaled to the standing figure by the two poses' head heights; a prone one is not drawn:
        // a lying body does not map onto the standing figure)
        const up = { stand: 1, crouch: C4.hits.target('stand').head[2] / C4.hits.target('crouch').head[2] };
        g.globalAlpha = 0.3; g.fillStyle = C.hit;
        for (const m of misses) {
          if (!up[m.stance] || Math.abs(m.side) > FG.halfWidth || m.up < -FG.feet || m.up * up[m.stance] > FG.top) continue;
          const [x, y] = project([0, m.side, m.up * up[m.stance]], m.back);
          g.beginPath(); g.arc(x, y, 1.5, 0, Math.PI * 2); g.fill();
        }
      }
      g.globalAlpha = 0.95;
      for (const h of hits) {
        const xy = hitPoint(h);
        if (!xy) continue;
        g.fillStyle = dotColor(h, C);
        g.beginPath(); g.arc(xy[0], xy[1], 2.8, 0, Math.PI * 2); g.fill();
        if (h.lethal && h.head) { g.strokeStyle = C.head; g.lineWidth = 1.2; g.stroke(); }
      }
      g.globalAlpha = 1;
      clear(figBox).append(cv);
    }
    function drawTable(hits) {
      const n = hits.length, counts = Object.fromEntries(H.groups.map(k => [k, 0]));
      for (const h of hits) if (h.group in counts) counts[h.group]++;
      const rows = H.groups.filter(k => k !== 'GUN' || counts.GUN);
      // (≈: a group with hits whose location is derived - HEAD never: the head flag and the CODTV location are exact)
      const derived = new Set(hits.filter(h => !h.exact).map(h => h.group));
      const mark = k => (k !== 'HEAD' && derived.has(k) ? el('i', { class: 'approx', title: 'derived from the impact point (≈): the CODTV demo\'s exact locations confirm 76 % of them' }, '≈') : null);
      clear(table).append(...rows.map(k => el('tr', null, el('td', { class: 'g' }, k, mark(k)), el('td', { class: 'n' }, String(counts[k])), el('td', { class: 'p' }, pct(counts[k], n)))),
        el('tr', { class: 'total' }, el('td', { class: 'g' }, 'TOTAL'), el('td', { class: 'n' }, String(n)), el('td', null, '')));
      groupNote.textContent = H.exact || (H.exactHits && !derived.size)
        ? 'Exact hit locations (CODTV). HEAD = head and helmet (the game\'s headshot), NECK apart, CHEST = upper torso (the collarbone boxes), STOMACH = lower torso, ARMS with the hands, LEGS with the feet.'
        : 'HEAD is exact (the server\'s head flag); the other groups ≈ - checked against exact CODTV locations: 76 % right (chest and neck mix most). NECK apart, CHEST = upper torso (the collarbone boxes), STOMACH = lower torso, ARMS with the hands, LEGS with the feet. Only the hits the recorder\'s view received.';
    }
    function update() {
      const pass = h => (!f.shooter || h.shooter === Number(f.shooter)) && (!f.team || h.team === f.team) && (!f.weapon || h.weapon === f.weapon) && (f.round === '' || h.round === Number(f.round));
      const hits = H.hits.filter(pass), misses = H.misses.filter(pass);
      drawAim(hits, misses);
      drawFigure(hits, misses);
      drawTable(hits);
    }
    update();
  }

  C4.tabs.hits = { render };
})(window.C4);
