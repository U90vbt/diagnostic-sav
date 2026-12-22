/* Assistant AV — partir d'un modèle : installations classiques (data/modeles.json).
   Deux choses à régler, les dimensions et le matériel déjà présent ; le matériel vient des règles de data/reco.json.
   Chargé à la demande par app.js (#/modeles et l'accueil). */
(() => {
  'use strict';
  const A = window.DIAGSAV, { h } = A, NS = 'http://www.w3.org/2000/svg';
  const fmt = n => n.toLocaleString('fr-FR', { maximumFractionDigits: 1 });
  const borne = (v, max) => Math.min(max, Math.max(2, Math.round((Number(v) || 0) * 10) / 10));
  const load = () => A.loadJson('data/modeles.json');
  const adresse = (m, e) => '#/modeles/' + m.id + (e ? '?' + ['longueur=' + e.longueur, 'largeur=' + e.largeur].concat(e.deja.length ? 'deja=' + e.deja.join(',') : []).join('&') : '');

  /* ---------- disposition de la salle, à l'échelle : l'écran à gauche ---------- */
  function svg(tag, attrs, ...kids) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, v);
    n.append(...kids.filter(x => x != null)); return n;
  }
  /** Tables et places assises d'une salle, à l'échelle (k : pixels par mètre). a : côté du dossier de la chaise. */
  function salle(m, longueur, largeur) {
    const k = Math.min(600 / longueur, 330 / largeur), L = longueur * k, W = largeur * k, cx = L * .56, cy = W / 2, fond = [], places = []; let u = null;
    const place = (x, y, t, a) => places.push({ x, y, t, a }), table = (x, y, w, h) => fond.push(['rect', { class: 'mp-table', x, y, width: w, height: h, rx: Math.min(8, w / 4, h / 4) }]);
    const chaise = pas => Math.min(.56 * k, pas * .74), jour = .1 * k;
    if (m.plan === 'table') {
      const par = Math.ceil(m.places / 2), tl = Math.min(L * .6, Math.max(L * .34, par * .75 * k)), tw = Math.min(W * .34, 1.3 * k), t = chaise(tl / par);
      table(cx - tl / 2, cy - tw / 2, tl, tw);
      for (let i = 0; i < m.places; i++) { const c = i % 2 ? 1 : -1; place(cx - tl / 2 + tl * (Math.floor(i / 2) + .5) / par, cy + c * (tw / 2 + jour + t / 2), t, c < 0 ? 'n' : 's'); }
    } else if (m.plan === 'u') {
      // tables en U, ouvertes vers l'écran ; les personnes sont à l'extérieur
      const x0 = L * .32, x1 = L * .82, h = W * .52, e = Math.min(.7 * k, W * .13), y0 = cy - h / 2, y1 = cy + h / 2, bout = Math.max(1, Math.round(m.places * h / (h + 2 * (x1 - x0)))), cote = m.places - bout, haut = Math.ceil(cote / 2);
      u = [x0, x1, y0, y1, e];
      fond.push(['path', { class: 'mp-table', 'stroke-linejoin': 'round', d: `M${x0} ${y0}H${x1}V${y1}H${x0}V${y1 - e}H${x1 - e}V${y0 + e}H${x0}Z` }]);
      const rang = (n, a) => { const t = chaise((x1 - x0) / Math.max(1, n)); for (let i = 0; i < n; i++) place(x0 + (x1 - x0) * (i + .5) / n, a === 'n' ? y0 - jour - t / 2 : y1 + jour + t / 2, t, a); };
      rang(haut, 'n'); rang(cote - haut, 's');
      const t = chaise(h / bout); for (let i = 0; i < bout; i++) place(x1 + jour + t / 2, y0 + h * (i + .5) / bout, t, 'e');
    } else {
      // rangées face à l'écran ; en formation, une table devant chaque rangée
      const conf = m.reponses && m.reponses.type === 'conf', rangs = Math.max(2, Math.round(Math.sqrt(m.places * L / W / 1.7))), par = Math.ceil(m.places / rangs), x0 = L * .3, pas = (L * .94 - x0) / rangs, e = W * .84 / par, t = Math.min(chaise(e), pas * (conf ? .6 : .46)), d = Math.min(.5 * k, pas * .34);
      for (let r = 0; r < rangs; r++) {
        const n = Math.min(par, m.places - r * par), x = x0 + pas * r, y = cy - par * e / 2;
        if (n > 0 && !conf) table(x, y + e * .06, d, n * e - e * .12);
        for (let i = 0; i < n; i++) place(x + (conf ? 0 : d + jour * .6) + t / 2, y + e * (i + .5), t, 'e');
      }
    }
    return { k, L, W, cx, cy, fond, places, u };
  }
  /** Micros répartis au-dessus des personnes : parmi quelques grilles, celle qui en couvre le plus. */
  function repartir(S, n, dans) {
    const xs = S.places.map(p => p.x), ys = S.places.map(p => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    let best = null;
    for (let r = 1; r <= Math.min(4, n); r++) {
      const l = [], c = Math.ceil(n / r);
      for (let j = 0; j < r; j++) { const q = Math.min(c, n - j * c); for (let i = 0; i < q; i++) l.push([(x0 + (x1 - x0) * (i + .5) / q) / S.L, (y0 + (y1 - y0) * (j + .5) / r) / S.W]); }
      if (l.length < n) continue;
      const ok = S.places.filter(p => l.some(m => dans(p, m[0] * S.L, m[1] * S.W))).length;
      if (!best || ok > best.ok) best = { ok, l };
    }
    return best.l;
  }
  /** Vignette : la salle vue de dessus, sans appareils. */
  function vignette(m, longueur, largeur) {
    const { L, W, cy, fond, places } = salle(m, longueur, largeur), tour = { n: 0, e: 90, s: 180, w: 270 };
    return svg('svg', { class: 'mp mp--mini', viewBox: `-6 -6 ${L + 12} ${W + 12}`, fill: 'none', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
      svg('rect', { class: 'mp-sol', x: 0, y: 0, width: L, height: W }), ...fond.map(([t, a]) => svg(t, a)),
      ...places.map(p => svg('rect', { class: 'mp-assise', x: -p.t * .42, y: -p.t * .3, width: p.t * .84, height: p.t * .74, rx: p.t * .2, transform: `translate(${p.x} ${p.y}) rotate(${tour[p.a]})` })),
      svg('rect', { class: 'mp-mur', x: 0, y: 0, width: L, height: W, rx: 3 }), svg('rect', { class: 'mp-ecran', x: 6, y: cy - W * .25, width: 16, height: W * .5, rx: 4 }));
  }
  /* ---------- maquette : la salle en volume, à l'échelle ---------- */
  const COS = Math.cos(Math.PI / 6), HAUT = 2.5;   // hauteur des murs dessinés, en mètres
  /** roles : { fonction → { qte, place, id } }.
      o : { vue: 'micros' | 'camera', couv: portées, mic: positions choisies, onMic(positions), onBilan }. L'écran est sur le mur du fond, à gauche. */
  function plan(m, longueur, largeur, roles = {}, o = {}) {
    const S = salle(m, longueur, largeur), L = longueur, W = largeur, cy = W / 2, C = o.couv || { micros: {}, cameras: {}, table: [] }, id = 'mp' + Math.random().toString(36).slice(2, 7);
    const k = 620 / ((L + W) * COS), ox = W * COS * k, oy = HAUT * k, conf = m.reponses && m.reponses.type === 'conf';
    const P = (x, y, z = 0) => [ox + (x - y) * COS * k, oy + ((x + y) / 2 - z) * k], pts = l => l.map(p => P(...p).map(v => v.toFixed(1)).join(',')).join(' ');
    const face = (cls, l) => svg('polygon', { class: cls, points: pts(l) });
    /** Boîte : dessus, face vers la gauche, face vers la droite. */
    const boite = (cls, x, y, z, dx, dy, dz) => svg('g', { class: 'mq ' + cls },
      face('mq-g', [[x, y + dy, z], [x + dx, y + dy, z], [x + dx, y + dy, z + dz], [x, y + dy, z + dz]]),
      face('mq-d', [[x + dx, y, z], [x + dx, y + dy, z], [x + dx, y + dy, z + dz], [x + dx, y, z + dz]]),
      face('mq-h', [[x, y, z + dz], [x + dx, y, z + dz], [x + dx, y + dy, z + dz], [x, y + dy, z + dz]]));
    const ligne = (cls, ...l) => svg('polyline', { class: cls, points: pts(l) });
    /** Groupe à plat (sol, plafond) : on y dessine en mètres. */
    const aplat = (z, attrs, ...kids) => svg('g', Object.assign({ transform: `matrix(${COS * k} ${k / 2} ${-COS * k} ${k / 2} ${ox} ${oy - z * k})` }, attrs), ...kids);
    const de = r => r && r.place ? ' is-place' : '', etiquettes = [], dit = (texte, r, x, y, z, bas) => { const e = { texte, place: r && r.place, p: P(x, y, z), bas }; etiquettes.push(e); return e; };
    const g = [], haut = [];

    // murs, sol, quadrillage au mètre
    g.push(face('mq-mur mq-mur--g', [[0, 0, 0], [0, W, 0], [0, W, HAUT], [0, 0, HAUT]]), face('mq-mur mq-mur--d', [[0, 0, 0], [L, 0, 0], [L, 0, HAUT], [0, 0, HAUT]]), boite('mq-dalle', 0, 0, -.12, L, W, .12));
    let d = ''; for (let x = 1; x < L; x++) d += `M${x} 0V${W}`; for (let y = 1; y < W; y++) d += `M0 ${y}H${L}`;
    g.push(aplat(0, {}, svg('path', { class: 'mq-grille', d })));

    // zones : champ de la caméra, ou portée des micros
    const zone = roles.micros && !conf ? C.micros[roles.micros.id] : null, barre = !roles.micros && !conf && roles.visio && (C.cameras[roles.visio.id] || {}).m;
    const src = o.vue === 'camera' && [roles.camera, roles.visio].map(r => r && (C.cameras[r.id] || {}).a).find(Boolean), mics = roles.micros && !conf ? roles.micros : null;
    const surTable = mics && (C.table || []).includes(mics.id), zMic = surTable ? .77 : HAUT - .1, touche = (p, x, y) => zone.r ? Math.hypot(p.x - x, p.y - y) <= zone.r : Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= zone.c / 2;
    const lieux = S.places.map(p => ({ x: p.x / S.k, y: p.y / S.k, t: p.t / S.k, a: p.a }));
    /** Micros de table : répartis le long des tables. */
    const surTables = n => {
      const [x0, x1, y0, y1, e] = (S.u || [0, 0, 0, 0, 0]).map(v => v / S.k), rect = S.fond.map(([, a]) => [a.x, a.y, a.width, a.height].map(v => v / S.k));
      const traits = S.u ? [[[x0, y0 + e / 2], [x1 - e / 2, y0 + e / 2], [x1 - e / 2, y1 - e / 2], [x0, y1 - e / 2]]] : rect.map(([x, y, a, b]) => a > b ? [[x, y + b / 2], [x + a, y + b / 2]] : [[x + a / 2, y], [x + a / 2, y + b]]);
      const bouts = traits.flatMap(t => t.slice(1).map((q, i) => [t[i], q, Math.hypot(q[0] - t[i][0], q[1] - t[i][1])])), total = bouts.reduce((a, b) => a + b[2], 0);
      return Array.from({ length: n }, (_, i) => { let r = total * (i + .5) / n, b = bouts[0]; for (b of bouts) { if (r <= b[2]) break; r -= b[2]; } const f = Math.min(1, r / b[2]); return [(b[0][0] + (b[1][0] - b[0][0]) * f) / L, (b[0][1] + (b[1][1] - b[0][1]) * f) / W]; });
    };
    const pos = mics ? (o.mic && o.mic.length === mics.qte ? o.mic : surTable ? surTables(mics.qte) : repartir({ places: lieux, L, W }, mics.qte, zone ? touche : () => false)).map(x => x.slice()) : [];
    const zones = [], sol = []; let dans = null;
    const degrade = a => svg('radialGradient', Object.assign({ id: id + 'd' }, a), svg('stop', { offset: 0, class: 'mq-d0' }), svg('stop', { offset: 1, class: 'mq-d1' })); let fondu = degrade({});
    if (src) {
      const a = src / 2 * Math.PI / 180, R = 2 * (L + W); fondu = degrade({ gradientUnits: 'userSpaceOnUse', cx: 0, cy, r: L });
      sol.push(svg('path', { class: 'mq-zone', fill: `url(#${id}d)`, d: `M0 ${cy}L${R * Math.cos(a)} ${cy - R * Math.sin(a)}V${cy + R * Math.sin(a)}Z` })); dans = p => Math.abs(Math.atan2(p.y - cy, p.x)) <= a;
    } else if (zone && o.vue !== 'camera') { pos.forEach(() => zones.push(svg(zone.r ? 'circle' : 'rect', { class: 'mq-zone', fill: `url(#${id}d)` }))); sol.push(...zones); dans = p => pos.some(([x, y]) => touche(p, x * L, y * W)); }
    else if (barre && o.vue !== 'camera') { sol.push(svg('circle', { class: 'mq-zone', fill: `url(#${id}d)`, cx: 0, cy, r: barre })); dans = p => Math.hypot(p.x, p.y - cy) <= barre; }
    g.push(aplat(0, {}, svg('g', { 'clip-path': `url(#${id})` }, ...sol)));

    // image, système de visio, caméra : sur le mur du fond
    const image = roles.ecran || roles.projecteur, nEcr = roles.ecran ? Math.min(4, roles.ecran.qte) : 1, jeu = .12;
    let le = roles.ecran ? Math.min(1.9, (W * .86 - (nEcr - 1) * jeu) / nEcr) : Math.min(W * .6, 3.1), he = le * 9 / 16; const zb = Math.max(.75, 1.5 - he / 2), larg = nEcr * le + (nEcr - 1) * jeu;
    if (image) {
      for (let i = 0; i < nEcr; i++) { const y = cy - larg / 2 + i * (le + jeu); g.push(face((roles.ecran ? 'mq-ecran' : 'mq-toile') + de(image), [[.04, y, zb], [.04, y + le, zb], [.04, y + le, zb + he], [.04, y, zb + he]])); if (roles.ecran) g.push(face('mq-reflet', [[.04, y + le * .55, zb + he], [.04, y + le, zb + he], [.04, y + le, zb + he * .35]])); }
      dit(roles.ecran ? (nEcr > 1 ? nEcr + ' écrans' : 'Écran') : 'Image', image, 0, cy, zb + he);
    }
    const zv = image ? zb - .2 : 1.2;
    if (roles.visio) { g.push(boite('mq-app' + de(roles.visio), 0, cy - .45, zv, .1, .9, .11), svg('circle', { class: 'mq-oeil', cx: P(.1, cy, zv + .055)[0], cy: P(.1, cy, zv + .055)[1], r: Math.max(1.6, .035 * k) })); dit('Visio', roles.visio, .1, cy, zv, true); }
    if (roles.camera) { const n = Math.min(4, roles.camera.qte), y0 = cy - (roles.visio ? .75 : 0) - (n - 1) * .15; for (let i = 0; i < n; i++) g.push(boite('mq-app' + de(roles.camera), 0, y0 + i * .3 - .09, zv, .18, .18, .18)); dit(n > 1 ? n + ' caméras' : 'Caméra', roles.camera, .1, y0, roles.visio ? zv + .2 : zv, !roles.visio); }
    if (roles.enceintes) {
      const n = roles.enceintes.qte, r = roles.enceintes;
      if (n <= 2) { const e = Math.min(cy - .2, larg / 2 + .3); for (let i = 0; i < n; i++) g.push(boite('mq-app' + de(r), 0, cy + (i ? -e : e) - .11, 1.5, .18, .22, .42)); dit(n > 1 ? 'Enceintes' : 'Enceinte', r, .1, cy + e, 1.92); }
      else { const l = Math.max(1, Math.round(Math.sqrt(n * W / L))), c = Math.ceil(n / l); let q = 0; for (let j = 0; j < l; j++) { const s = Math.min(c, n - q); for (let i = 0; i < s; i++, q++) haut.push(aplat(HAUT, { class: 'mq-hp' + de(r) }, svg('circle', { cx: L * (i + .5) / s, cy: W * (j + .5) / l, r: .13 }))); } dit(n + ' enceintes', r, L * (c - .5) / c, W * .5 / l, HAUT); }
    }
    const baie = roles.switch || roles.dsp || roles.ampli;
    if (baie) { const seul = roles.switch && !roles.dsp && !roles.ampli, hb = seul ? .45 : .95, y = W - .62; g.push(boite('mq-baie' + de(baie), .06, y, 0, .5, .52, hb)); for (let z = .12; z < hb - .05; z += .16) g.push(ligne('mq-led' + de(baie), [.56, y + .1, z], [.56, y + .42, z])); dit(seul ? 'Switch' : 'Baie', baie, .56, y + .52, 0, true); }
    if (roles.micros && conf) { const n = Math.min(4, roles.micros.qte), x = Math.min(1.3, L * .14); for (let i = 0; i < n; i++) { const y = W * .16 + i * .5, [px, py] = P(x, y, 1.45); g.push(ligne('mq-pied', [x, y, 0], [x, y, 1.4]), svg('circle', { class: 'mq-tete' + de(roles.micros), cx: px, cy: py, r: Math.max(3, .08 * k) })); } dit(n > 1 ? 'Micros sans fil' : 'Micro sans fil', roles.micros, x, W * .16, 1.55); }

    // mobilier, du fond vers l'avant
    const sieges = [], table = (x, y, dx, dy) => { const n = svg('g', {}); for (const [a, b] of [[x + .12, y + dy - .1], [x + dx - .1, y + dy - .1], [x + dx - .1, y + .1]]) n.append(ligne('mq-pied', [a, b, 0], [a, b, .7])); n.append(boite('mq-table', x, y, .7, dx, dy, .05)); return n; };
    const chaise = (p, i) => {
      const t = p.t * .86, x = p.x - t / 2, y = p.y - t / 2, e = Math.max(.05, t * .13), dos = p.a === 'n' ? [x, y, t, e] : p.a === 's' ? [x, y + t - e, t, e] : [x + t - e, y, e, t];
      const D = boite('mq-dos', dos[0], dos[1], .46, dos[2], dos[3], .42), A = boite('mq-assise', x, y, .4, t, t, .07), n = svg('g', { class: 'mq-place' }, aplat(0, { class: 'mq-ombre' }, svg('circle', { cx: p.x, cy: p.y, r: t * .52 })), ligne('mq-pied', [p.x, p.y, 0], [p.x, p.y, .4]), ...(p.a === 'n' ? [D, A] : [A, D]));
      sieges[i] = n; return n;
    };
    const rang = lieux.map((p, i) => [p, i]), pose = f => rang.filter(([p]) => f(p)).sort(([a], [b]) => a.x + a.y - b.x - b.y).forEach(([p, i]) => g.push(chaise(p, i)));
    if (S.u) {
      const [x0, x1, y0, y1, e] = S.u.map(v => v / S.k), z = .75, b = .7;
      pose(p => p.a === 'n');
      for (const [x, y] of [[x0 + .1, y0 + e - .08], [x0 + .1, y1 - .08], [x1 - .1, y1 - .08], [x1 - .1, y0 + .1]]) g.push(ligne('mq-pied', [x, y, 0], [x, y, b]));
      g.push(svg('g', { class: 'mq mq-table' }, face('mq-g', [[x0, y0 + e, b], [x1 - e, y0 + e, b], [x1 - e, y0 + e, z], [x0, y0 + e, z]]), face('mq-g', [[x0, y1, b], [x1, y1, b], [x1, y1, z], [x0, y1, z]]), face('mq-d', [[x1, y0, b], [x1, y1, b], [x1, y1, z], [x1, y0, z]]), face('mq-h', [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z], [x0, y1 - e, z], [x1 - e, y1 - e, z], [x1 - e, y0 + e, z], [x0, y0 + e, z]])));
      pose(p => p.a !== 'n');
    } else {
      const T = S.fond.map(([, a]) => [a.x, a.y, a.width, a.height].map(v => v / S.k));
      if (m.plan === 'table') { pose(p => p.a === 'n'); T.forEach(t => g.push(table(...t))); pose(p => p.a !== 'n'); }
      else { const xs = [...new Set(lieux.map(p => p.x))].sort((a, b) => a - b); xs.forEach((x, r) => { if (T[r]) g.push(table(...T[r])); pose(p => p.x === x); }); }
    }
    if (roles.projecteur) {
      const x = Math.min(L * .55, 3.4), z = HAUT - .3, r = roles.projecteur, y = cy;
      haut.push(face('mq-faisceau' + de(r), [[x, y, z + .1], [.04, y - le / 2, zb + he], [.04, y - le / 2, zb], [.04, y + le / 2, zb], [.04, y + le / 2, zb + he]]), ligne('mq-pied', [x + .2, y, z + .2], [x + .2, y, HAUT]), boite('mq-app' + de(r), x, y - .2, z, .4, .4, .16)); dit('Projecteur', r, x + .2, y, HAUT);
    }
    // cotes, le long des deux bords avant
    const cote = (a, b, texte, rot) => { const [x, y] = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), s = Math.sign(rot); g.push(svg('text', { class: 'mq-cote', x: 0, y: 0, transform: `translate(${x - s * 13} ${y + 26}) rotate(${rot})` }, texte)); };
    cote([0, W], [L, W], fmt(L) + ' m', 30); cote([L, 0], [L, W], fmt(W) + ' m', -30);

    const vw = 620 + 24, vh = (HAUT + (L + W) / 2 + .12) * k + 18;
    const s = svg('svg', { class: 'mp mq-vue', viewBox: `-12 -8 ${vw} ${vh}`, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', role: 'group', 'aria-label': `Maquette de la salle, ${fmt(L)} sur ${fmt(W)} mètres` },
      svg('defs', {}, svg('clipPath', { id }, svg('rect', { x: 0, y: 0, width: L, height: W })), fondu, svg('linearGradient', { id: 'mq-lum', x1: 0, y1: 0, x2: 1, y2: 1 }, svg('stop', { offset: 0, class: 'mq-l0' }), svg('stop', { offset: 1, class: 'mq-l1' }))), ...g, ...haut);
    const cadre = h('div', { class: 'mq-cadre', style: `--ratio:${(vw / vh).toFixed(4)}` }, s);
    const compte = () => {
      let bilan = null;
      if (dans) { const l = lieux.map(dans); sieges.forEach((n, i) => n.setAttribute('class', 'mq-place' + (l[i] ? '' : ' is-hors'))); bilan = { ok: l.filter(Boolean).length, total: l.length, vue: src ? 'camera' : 'micros', portee: src ? null : zone ? (zone.r ? zone.r + ' m autour de chaque micro' : zone.c + ' × ' + zone.c + ' m par micro') : barre + ' m depuis la barre' }; }
      if (o.onBilan) o.onBilan(bilan);
    };
    /* Micros déplaçables : à la souris, au doigt ou avec les flèches. */
    pos.forEach((p, i) => {
      const n = svg('g', Object.assign({ class: 'mq-mic' + de(mics) + (o.onMic ? '' : ' is-fixe') }, o.onMic ? { tabindex: '0', role: 'button', 'aria-label': 'Micro ' + (i + 1) + ', à déplacer avec les flèches' } : {}));
      const nomme = i < pos.length - 1 ? null : dit(i ? pos.length + ' micros' : 'Micro', mics, 0, 0, 0, i > 0);
      const pose = () => {
        const x = p[0] * L, y = p[1] * W, z = zones[i], [px, py] = P(x, y, zMic);
        n.replaceChildren(...[surTable ? null : ligne('mq-fil', [x, y, 0], [x, y, zMic]), surTable ? null : aplat(0, {}, svg('circle', { class: 'mq-point', cx: x, cy: y, r: .09 })), surTable ? aplat(zMic, {}, svg('circle', { class: 'mq-disque', cx: x, cy: y, r: .11 })) : boite('mq-app' + de(mics), x - .3, y - .3, zMic, .6, .6, .05), svg('circle', { class: 'mp-prise', cx: px, cy: py, r: 26 })].filter(Boolean));
        if (z) for (const [a, v] of Object.entries(zone.r ? { cx: x, cy: y, r: zone.r } : { x: x - zone.c / 2, y: y - zone.c / 2, width: zone.c, height: zone.c })) z.setAttribute(a, v);
        if (nomme) nomme.p = nomme.bas ? P(x + .3, y + .3, zMic) : P(x, y, zMic + .05);
      };
      const va = (x, y) => { p[0] = Math.round(Math.min(.98, Math.max(.02, x)) * 1000) / 1000; p[1] = Math.round(Math.min(.97, Math.max(.03, y)) * 1000) / 1000; pose(); compte(); range(); };
      pose(); s.append(n);
      if (!o.onMic) return;
      const sous = ev => { const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(s.getScreenCTM().inverse()), a = (q.x - ox) / (COS * k), b = 2 * ((q.y - oy) / k + zMic); return [(a + b) / 2 / L, (b - a) / 2 / W]; };
      n.addEventListener('pointerdown', e => {
        e.preventDefault(); n.setPointerCapture(e.pointerId); n.focus({ preventScroll: true }); let bouge = false; const o0 = sous(e), dx = p[0] - o0[0], dy = p[1] - o0[1];
        const suit = ev => { bouge = true; const q = sous(ev); va(q[0] + dx, q[1] + dy); };
        const fin = () => { n.removeEventListener('pointermove', suit); if (bouge) o.onMic(pos); };
        n.addEventListener('pointermove', suit); n.addEventListener('pointerup', fin, { once: true }); n.addEventListener('pointercancel', fin, { once: true });
      });
      n.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); va(p[0] + d[0] * .25 / L, p[1] + d[1] * .25 / W); o.onMic(pos); });
    });
    // étiquettes : du texte de la page, à taille constante, écartées si elles se touchent
    for (const e of etiquettes) cadre.append(e.n = h('span', { class: 'mq-nom' + (e.place ? ' is-place' : ''), 'aria-hidden': 'true' }, e.texte));
    function range() {
      const w = cadre.clientWidth, z = w / vw, mis = []; if (!w) return;
      for (const e of etiquettes) {
        const a = e.n.offsetWidth, b = e.n.offsetHeight, x = Math.min(w - a, Math.max(0, (e.p[0] + 12) * z - a / 2)), y0 = (e.p[1] + 8) * z + (e.bas ? 8 : -b - 8); let y = y0;
        for (let i = 1; i < 14 && mis.some(r => x < r[0] + r[2] + 3 && x + a + 3 > r[0] && y < r[1] + r[3] + 3 && y + b + 3 > r[1]); i++) y = y0 + (i % 2 ? -1 : 1) * Math.ceil(i / 2) * 9;
        mis.push([x, y, a, b]); e.n.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      }
    }
    new ResizeObserver(range).observe(cadre); compte();
    return cadre;
  }
  /** La maquette en image JPEG, sur fond blanc : { octets, w, h }. */
  async function image(m, longueur, largeur, roles, o) {
    const cadre = plan(m, longueur, largeur, roles, o), boite = h('div', { class: 'mq-papier', 'aria-hidden': 'true' }, cadre); document.body.append(boite);
    try {
      await new Promise(r => setTimeout(r, 60));
      const s = cadre.querySelector('svg'), vb = s.viewBox.baseVal, k = vb.width / cadre.clientWidth, copie = s.cloneNode(true), src = [...s.querySelectorAll('*')];
      [...copie.querySelectorAll('*')].forEach((n, i) => { const c = getComputedStyle(src[i]); for (const x of ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'opacity', 'stop-color', 'stop-opacity', 'font-size', 'text-anchor', 'vector-effect']) { const v = c.getPropertyValue(x); if (v) n.style.setProperty(x, v); } if (n.tagName === 'text') n.style.setProperty('font-family', 'Helvetica, Arial, sans-serif'); });
      for (const e of cadre.querySelectorAll('.mq-nom')) {
        const t = new DOMMatrix(getComputedStyle(e).transform), x = vb.x + t.e * k, y = vb.y + t.f * k, w = e.offsetWidth * k, hh = e.offsetHeight * k;
        copie.append(svg('rect', { x, y, width: w, height: hh, rx: 5, fill: '#fff', stroke: '#c3ced5' }), svg('text', { x: x + w / 2, y: y + hh * .7, 'text-anchor': 'middle', 'font-size': 13 * k, 'font-family': 'Helvetica, Arial, sans-serif', fill: '#111' }, e.textContent));
      }
      copie.setAttribute('xmlns', NS); copie.setAttribute('width', vb.width * 2); copie.setAttribute('height', vb.height * 2);
      const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copie)); await im.decode();
      const c = document.createElement('canvas'); c.width = Math.round(vb.width * 2); c.height = Math.round(vb.height * 2);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      return { octets: atob(c.toDataURL('image/jpeg', .9).split(',')[1]), w: c.width, h: c.height };
    } finally { boite.remove(); }
  }
  const rolesDuPlan = lignes => { const roles = {}; for (const l of lignes) for (const f of l.roles) roles[f] = { qte: (roles[f] && !l.place ? roles[f].qte : 0) + l.qte, place: l.place, id: l.id || (roles[f] || {}).id }; return roles; };
  let vue = 'micros';   // zone affichée, gardée d'une salle à l'autre
  /** Plan complet : choix de la zone, dessin, places couvertes, légende. lignes : matériel de la salle ; mic : positions choisies ; onMic(positions ou null). */
  function schema(D, m, longueur, largeur, lignes, { mic = null, onMic, neuf = 'À installer' } = {}) {
    const roles = rolesDuPlan(lignes), box = h('div', { class: 'mp-bloc' });
    const C = D.couverture, conf = m.reponses.type === 'conf', aCam = [roles.camera, roles.visio].some(r => r && (C.cameras[r.id] || {}).a), aMic = !conf && ((roles.micros && C.micros[roles.micros.id]) || (!roles.micros && roles.visio && (C.cameras[roles.visio.id] || {}).m));
    const dessine = () => {
      const v = vue === 'camera' && aCam ? 'camera' : 'micros', dit = h('p', { class: 'mp-bilan', role: 'status' });
      const onBilan = b => {
        dit.className = 'mp-bilan' + (b && b.ok < b.total ? ' is-hors' : ''); dit.hidden = !b;
        if (!b) return;
        const reste = b.total - b.ok, verbe = b.vue === 'camera' ? 'dans le champ de la caméra' : 'à portée des micros';
const conseil = !reste ? '' : b.vue === 'camera' ? 'Reculer la table ou ajouter une caméra.' : roles.micros ? 'Déplacez les micros, ou ajoutez-en un.' : 'Ajouter des micros au plafond ou sur la table.';
        dit.replaceChildren(h('strong', null, b.ok + ' / ' + b.total), h('span', null, 'places ' + verbe, h('small', null, conseil || (b.portee ? 'Portée annoncée : ' + b.portee.replace('.', ',') : 'Champ annoncé par le constructeur'))));
      };
      const s = plan(m, longueur, largeur, roles, { vue: v, couv: C, mic, onBilan, onMic: onMic && (p => { mic = p; onMic(p); retour.hidden = false; }) });
      const retour = h('button', { type: 'button', class: 'mp-retour', hidden: !(mic && roles.micros && mic.length === roles.micros.qte), onclick: () => { mic = null; onMic(null); dessine(); } }, 'Replacer automatiquement');
      box.replaceChildren(...[
        aCam && aMic ? h('div', { class: 'mp-vues', role: 'group', 'aria-label': 'Zone affichée' }, [['micros', 'Micros'], ['camera', 'Caméra']].map(([x, t]) => h('button', { type: 'button', 'aria-pressed': String(x === v), onclick: () => { vue = x; dessine(); box.querySelector('[aria-pressed="true"]').focus(); } }, t))) : null,
        s, dit,
        h('div', { class: 'mp-pied' }, h('p', { class: 'plan__key mod-key' }, lignes.some(l => l.place) ? h('span', { class: 'plan__old' }, 'Déjà en place') : null, h('span', { class: 'plan__new' }, neuf), h('span', { class: 'mp-carreau' }, '1 carreau = 1 m')), v === 'micros' && roles.micros && !conf && onMic ? [h('span', { class: 'mp-aide' }, 'Glissez un micro pour le déplacer.'), retour] : null)
      ].filter(Boolean));
    };
    dessine(); return box;
  }
  /** Nombre réglable : − valeur +. */
  function reglage(id, label, { valeur, unite = '', pas = 1, borne, set }) {
    let v = valeur;
    const input = h('input', { class: 'mod-dim__n', type: 'number', inputmode: 'decimal', step: 'any', id, value: String(v), onchange: () => go(input.value) });
    const go = x => { if (String(x).trim() === '') { input.value = String(v); return; } v = borne(x); input.value = String(v); set(v); }, nom = pas < 1 ? '50 cm' : String(pas);
    return h('div', { class: 'mod-dim' }, h('label', { for: id }, label), h('div', { class: 'mod-dim__box' },
      h('button', { type: 'button', 'aria-label': label + ' : ' + nom + ' de moins', onclick: () => go(v - pas) }, '−'), input, unite ? h('span', { 'aria-hidden': 'true' }, unite) : null, h('button', { type: 'button', 'aria-label': label + ' : ' + nom + ' de plus', onclick: () => go(v + pas) }, '+')));
  }

  /** Vignette d'une forme de salle : reunion, u, formation ou conference. */
  const forme = async g => { const D = await load(), m = D.modeles.find(y => y.id === ({ formation: 'formation', conference: 'conference' }[g] || 'salle-moyenne')); return vignette({ plan: g === 'u' ? 'u' : m.plan, places: { reunion: 8, u: 11, formation: 18, conference: 32 }[g], reponses: m.reponses }, 6, 4.4); };
  const carte = m => h('li', null, h('a', { class: 'mod-card', href: adresse(m) }, h('span', { class: 'mod-card__plan' }, vignette(m, m.longueur, m.largeur)),
    h('h3', { class: 'mod-card__t' }, m.titre), h('p', { class: 'mod-card__n' }, m.personnes + ', ' + fmt(m.longueur) + '\u00a0×\u00a0' + fmt(m.largeur) + '\u00a0m'), h('p', { class: 'mod-card__d' }, m.texte)));
  /** Accueil : une ligne de plans, sans texte d'explication. */
  const cartes = async () => (await load()).modeles.map(m => h('li', null, h('a', { class: 'mod-mini', href: adresse(m) }, h('span', { class: 'mod-mini__plan' }, vignette(m, m.longueur, m.largeur)), h('span', null, h('b', null, m.titre), h('small', null, m.personnes)))));

  /* ---------- pages ---------- */
  async function render(route, root) {
    const D = await load(), P = await A.loadProjets();
    const id = (route.sub || [])[0], m = D.modeles.find(x => x.id === id), fil = [{ label: 'Accueil', href: '#/' }];
    if (!m) {
      A.renderCrumbs(fil.concat({ label: 'Installations classiques' }));
      root.replaceChildren(h('h1', { class: 'pj-title pj-title--list', tabindex: '-1' }, 'Installations classiques'), h('p', { class: 'mod-lead' }, 'Choisissez la salle la plus proche. Vous réglez ensuite ses dimensions et ce qui est déjà en place.'),
        h('ul', { class: 'mod-list' }, D.modeles.map(carte)), h('p', { class: 'pp-note' }, 'Tailles de salle : ', D.meta.sources.map((s, i) => [i ? ' ; ' : '', h('a', { href: s.url, target: '_blank', rel: 'noopener' }, s.titre)]), '. Formation et conférence : repères de départ, à ajuster.'));
      root.querySelector('h1').focus({ preventScroll: true }); return;
    }
    A.renderCrumbs(fil.concat({ label: 'Installations classiques', href: '#/modeles' }, { label: m.titre }));
    const q = route.params || {}, choix = m.presents.map(x => D.presents.find(y => y.id === x));
    const e = { longueur: borne(q.longueur || m.longueur, m.max), largeur: borne(q.largeur || m.largeur, m.max), deja: (q.deja || '').split(',').filter(x => m.presents.includes(x)) };
    const dessin = h('div', { class: 'mod-plan' }), sortie = h('div', { class: 'mod-out' });
    let tour = 0;
    const champ = (cle, label) => reglage('mod-' + cle, label, { valeur: e[cle], unite: 'm', pas: .5, borne: v => borne(v, m.max), set: v => { e[cle] = v; maj(); } });
    async function maj() {
      const n = ++tour;
      history.replaceState(null, '', adresse(m, e));
      const garde = choix.filter(x => e.deja.includes(x.id)), couvre = garde.flatMap(x => x.couvre), pouces = await A.diagonale(Object.assign({ longueur: e.longueur, largeur: e.largeur }, m.reponses));
      const r = await A.proposer(Object.assign({ longueur: e.longueur, largeur: e.largeur, type_affichage: pouces > (m.ecran_max || D.ecran_max) ? 'projecteur' : 'ecran' }, m.reponses), couvre);
      const x = await P.modele(r.dossier, r.hash, m.titre, garde);
      if (n !== tour) return;   // une saisie plus récente est en cours
      dessin.replaceChildren(schema(D, m, e.longueur, e.largeur, x.lignes, { mic: e.mic, onMic: p => { e.mic = p; } }));
      const ligne = l => h('li', { class: 'mod-item' + (l.place ? ' is-place' : '') }, l.tile, h('div', { class: 'mod-item__t' }, h('span', { class: 'mod-item__r' }, l.titre),
        l.id ? h('button', { type: 'button', class: 'pj-card__open mod-item__n', onclick: () => P.fiche(l.id) }, (l.qte > 1 ? l.qte + ' × ' : '') + l.nom) : h('span', { class: 'mod-item__n' }, l.nom),
        l.pourquoi ? h('span', { class: 'mod-item__w' }, l.pourquoi) : null));
      const neuf = x.lignes.filter(l => !l.place), ancien = x.lignes.filter(l => l.place), neufs = neuf.flatMap(l => l.roles);
      const notes = garde.filter(g => !g.si_ajout || g.si_ajout.some(f => neufs.includes(f))).map(g => g.verifier.replace('{pouces}', fmt(pouces))).concat(x.points.map(p => p.message));
      const proche = D.modeles.filter(y => y.plan === m.plan).map(y => [y, Math.abs(Math.log(y.longueur * y.largeur / (e.longueur * e.largeur)))]).sort((a, b) => a[1] - b[1])[0];
      const ecart = Math.abs(Math.log(m.longueur * m.largeur / (e.longueur * e.largeur)));
      sortie.replaceChildren(...[
        h('h2', { class: 'mod-h' }, neuf.length ? 'À installer' : 'Rien à ajouter'),
        neuf.length ? h('ul', { class: 'mod-items' }, neuf.map(ligne)) : h('p', { class: 'mod-lead' }, 'La salle a déjà tout ce que ce modèle prévoit.'),
        neufs.some(f => f === 'ecran' || f === 'projecteur') ? h('p', { class: 'mod-note' }, (neufs.includes('ecran') ? 'Écran' : 'Image') + ' de ' + fmt(pouces) + ' pouces au moins pour lire depuis le fond de la salle.') : null,
        ancien.length ? [h('h2', { class: 'mod-h' }, 'Vous gardez'), h('ul', { class: 'mod-items' }, ancien.map(ligne))] : null,
        notes.length ? [h('h2', { class: 'mod-h' }, 'À vérifier'), h('ul', { class: 'mod-verif' }, [...new Set(notes)].map(t => h('li', null, t)))] : null,
        proche[0] !== m && ecart - proche[1] > .25 ? h('p', { class: 'mod-note' }, 'Pour cette taille, le modèle ', h('a', { href: adresse(proche[0], Object.assign({}, e, { deja: e.deja.filter(y => proche[0].presents.includes(y)) })) }, proche[0].titre), ' convient mieux.') : null,
        h('div', { class: 'mod-go' }, h('button', { type: 'button', class: 'btn btn--primary', onclick: () => P.garderModele(x.projet, { genre: { formation: 'formation', conference: 'conference' }[m.id] || 'reunion', jauge: m.places, longueur: e.longueur, largeur: e.largeur, mic: e.mic }) }, 'Créer ce projet'), h('a', { class: 'btn', href: r.hash + '&modele=' + m.id + (e.deja.length ? '&deja=' + e.deja.join(',') : '') }, 'Régler en détail'))
      ].flat().filter(Boolean));
    }
    root.replaceChildren(
      h('h1', { class: 'pj-title pj-title--list', tabindex: '-1' }, m.titre), h('p', { class: 'mod-lead' }, m.personnes + '. ' + m.texte),
      h('div', { class: 'mod' },
        h('div', { class: 'mod-in' },
          h('h2', { class: 'mod-h' }, 'Dimensions'), h('div', { class: 'mod-dims' }, champ('longueur', 'Longueur'), champ('largeur', 'Largeur')),
          h('fieldset', { class: 'mod-deja' }, h('legend', { class: 'mod-h' }, 'Déjà dans la salle'), choix.map(c => h('label', { class: 'mod-tick' }, h('input', { type: 'checkbox', checked: e.deja.includes(c.id), onchange: ev => { e.deja = m.presents.filter(y => y === c.id ? ev.target.checked : e.deja.includes(y)); maj(); } }), h('span', null, c.label)))),
          dessin),
        h('section', { class: 'mod-res', 'aria-live': 'polite' }, sortie)));
    root.querySelector('h1').focus({ preventScroll: true });
    await maj();
  }
  window.DIAGSAV_MODELES = { render, cartes, load, plan, image, vignette, forme, schema, rolesDuPlan, reglage, borne, fmt };
})();
