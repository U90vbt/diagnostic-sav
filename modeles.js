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
  /** Vignette : la même salle au trait, avec son écran et rien d'autre. */
  const vignette = (m, longueur, largeur) => plan(m, longueur, largeur, { ecran: { qte: 1 } }, { mini: true });
  /* ---------- maquette : la salle en volume, à l'échelle ---------- */
  const COS = Math.cos(Math.PI / 6), HAUT = 2.5;   // hauteur des murs dessinés, en mètres
  /** roles : { fonction → { qte, place, id } }.
      o : { vue: 'micros' | 'camera', couv: portées, mic: positions choisies, onMic(positions), onBilan }. L'écran est sur le mur du fond, à gauche. */
  function plan(m, longueur, largeur, roles = {}, o = {}) {
    const auPlafond = !!roles.micros && (roles.micros.unites || [roles.micros]).some(u => ((o.couv || {}).micros || {})[u.id]);
    const S = salle(m, longueur, largeur), L = longueur, W = largeur, cy = W / 2, C = o.couv || { micros: {}, cameras: {}, table: [] }, id = 'mp' + Math.random().toString(36).slice(2, 7);
    const k = 620 / ((L + W) * COS), ox = W * COS * k, oy = HAUT * k, conf = m.reponses && m.reponses.type === 'conf', pied = conf && !auPlafond;   // conférence : micros sans fil sur pied, sauf au plafond
    const P = (x, y, z = 0) => [ox + (x - y) * COS * k, oy + ((x + y) / 2 - z) * k], pts = l => l.map(p => P(...p).map(v => v.toFixed(1)).join(',')).join(' ');
    const face = (cls, l) => svg('polygon', { class: cls, points: pts(l) });
    /** Boîte : dessus, face vers la gauche, face vers la droite. */
    const boite = (x, y, z, dx, dy, dz) => [
      face('mq-g', [[x, y + dy, z], [x + dx, y + dy, z], [x + dx, y + dy, z + dz], [x, y + dy, z + dz]]),
      face('mq-g', [[x + dx, y, z], [x + dx, y + dy, z], [x + dx, y + dy, z + dz], [x + dx, y, z + dz]]),
      face('mq-h', [[x, y, z + dz], [x + dx, y, z + dz], [x + dx, y + dy, z + dz], [x, y + dy, z + dz]])];
    const ligne = (cls, ...l) => svg('polyline', { class: cls, points: pts(l) });
    /** Groupe à plat (sol, plafond) : on y dessine en mètres. */
    const aplat = (z, attrs, ...kids) => svg('g', Object.assign({ transform: `matrix(${COS * k} ${k / 2} ${-COS * k} ${k / 2} ${ox} ${oy - z * k})` }, attrs), ...kids);
    const disque = (cls, x, y, z, r) => aplat(z, {}, svg('circle', { class: cls, cx: x, cy: y, r }));
    /** Zone de clic invisible, assez grande pour un doigt. */
    const prise = (x, y, z, r = 26) => { const [cx, cy] = P(x, y, z); r = Math.min(r, Math.max(9, r / 26 * .5 * k)); return svg('circle', { class: 'mp-prise', cx, cy, r }); };
    const bulle = h('span', { class: 'mq-bulle', 'aria-hidden': 'true', hidden: true });
    /** Un appareil : son dessin, son nom au survol, sa fiche au clic. at : point où poser le nom. */
    const nomme = (n, r, at) => {
      const nom = r.nom || '';
      const jumeaux = on => { for (const x of cadre.querySelectorAll('.mq-app')) if (nom && x.dataset.nom === nom) x.classList.toggle('is-vif', on); };   // le vidéoprojecteur et son image s'allument ensemble
      n.dataset.nom = nom;
      const montre = () => { if (!nom) return; jumeaux(true); const [x, y] = at(); bulle.textContent = nom; bulle.hidden = false; const w = cadre.clientWidth, a = bulle.offsetWidth; bulle.style.left = Math.max(0, Math.min(w - a, (x + 12) / vw * w - a / 2)) + 'px'; bulle.style.top = (y + 8) / vh * 100 + '%'; }, cache = () => { bulle.hidden = true; jumeaux(false); };
      n.addEventListener('pointerenter', montre); n.addEventListener('pointerleave', cache); n.addEventListener('focus', montre); n.addEventListener('blur', cache);
      return n;
    };
    const app = (r, at, ...kids) => {
      const clic = !o.mini && r.ouvre, n = svg('g', Object.assign({ class: 'mq-app' + (r.place ? ' is-place' : '') + (o.vue === 'camera' && !o.mini && [roles.visio, roles.camera].some(q => q && (q === r || (q.unites || []).includes(r))) ? ' is-emet' : '') + (clic ? ' is-clic' : '') }, clic ? { tabindex: '0', role: 'button', 'aria-label': (r.nom || 'Appareil') + ', ouvrir la fiche' } : {}), ...kids);
      if (o.mini) return n;
      if (clic) { n.addEventListener('click', () => r.ouvre()); n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); r.ouvre(); } }); }
      return nomme(n, r, () => P(...at));
    };
    /** Appareils identiques regroupés : [appareil, combien, rang du premier]. */
    const lots = (r, max = 99) => { const l = []; (r.unites || Array.from({ length: r.qte }, () => r)).slice(0, max).forEach((u, i) => { const d = l[l.length - 1]; if (d && d[0] === u) d[1]++; else l.push([u, 1, i]); }); return l; };
    const g = [], haut = [];

    // sol, quadrillage au mètre, arêtes des murs
    g.push(face('mq-sol', [[0, 0, 0], [L, 0, 0], [L, W, 0], [0, W, 0]]));
    if (!o.mini) { let d = ''; for (let x = 1; x < L; x++) d += `M${x} 0V${W}`; for (let y = 1; y < W; y++) d += `M0 ${y}H${L}`; g.push(aplat(0, {}, svg('path', { class: 'mq-grille', d }))); }
    g.push(ligne('mq-arete', [0, W, 0], [0, W, HAUT], [0, 0, HAUT], [L, 0, HAUT], [L, 0, 0]), ligne('mq-arete', [0, 0, 0], [0, 0, HAUT]));

    // zones : champ de la caméra, ou portée des micros
    const unites = roles.micros && !pied ? (roles.micros.unites || []).map(u => ({ r: u, zone: C.micros[u.id] || null, table: (C.table || []).includes(u.id) })) : [], zone = (unites.find(u => u.zone) || {}).zone || null, barre = !roles.micros && !conf && roles.visio && (C.cameras[roles.visio.id] || {}).m;
    const src = o.vue === 'camera' && [roles.camera, roles.visio].map(r => r && (C.cameras[r.id] || {}).a).find(Boolean), mics = roles.micros && !pied ? roles.micros : null;
    const portee = (z, p, x, y) => !!z && (z.r ? Math.hypot(p.x - x, p.y - y) <= z.r : Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= z.c / 2);
    const lieux = S.places.map(p => ({ x: p.x / S.k, y: p.y / S.k, t: p.t / S.k, a: p.a }));
    /** Micros de table : répartis le long des tables. */
    const surTables = n => {
      const [x0, x1, y0, y1, e] = (S.u || [0, 0, 0, 0, 0]).map(v => v / S.k), rect = S.fond.map(([, a]) => [a.x, a.y, a.width, a.height].map(v => v / S.k));
      const traits = S.u ? [[[x0, y0 + e / 2], [x1 - e / 2, y0 + e / 2], [x1 - e / 2, y1 - e / 2], [x0, y1 - e / 2]]] : rect.map(([x, y, a, b]) => a > b ? [[x, y + b / 2], [x + a, y + b / 2]] : [[x + a / 2, y], [x + a / 2, y + b]]);
      const bouts = traits.flatMap(t => t.slice(1).map((q, i) => [t[i], q, Math.hypot(q[0] - t[i][0], q[1] - t[i][1])])), total = bouts.reduce((a, b) => a + b[2], 0);
      return Array.from({ length: n }, (_, i) => { let r = total * (i + .5) / n, b = bouts[0]; for (b of bouts) { if (r <= b[2]) break; r -= b[2]; } const f = Math.min(1, r / b[2]); return [(b[0][0] + (b[1][0] - b[0][0]) * f) / L, (b[0][1] + (b[1][1] - b[0][1]) * f) / W]; });
    };
    let pos = [];
    if (mics) {
      if (o.mic && o.mic.length === unites.length) pos = o.mic.map(x => x.slice());
      else {   // micros de table le long des tables, les autres répartis au plafond
        const t = unites.filter(u => u.table), h1 = unites.filter(u => !u.table), z = (h1.find(u => u.zone) || {}).zone;
        const a = t.length ? surTables(t.length) : [], b = h1.length ? repartir({ places: lieux, L, W }, h1.length, z ? (p, x, y) => portee(z, p, x, y) : () => false) : [];
        pos = unites.map(u => (u.table ? a : b).shift().slice());
      }
    }
    /** Hauteur sous un micro : le plateau de la table, ou le sol. */
    const aplomb = (x, y) => {
      const dans = (a, b, c, e) => x >= a && x <= a + c && y >= b && y <= b + e;
      if (S.u) { const [x0, x1, y0, y1, e] = S.u.map(v => v / S.k); return dans(x0, y0, x1 - x0, e) || dans(x0, y1 - e, x1 - x0, e) || dans(x1 - e, y0, e, y1 - y0) ? .75 : 0; }
      return S.fond.some(([, a]) => dans(...[a.x, a.y, a.width, a.height].map(v => v / S.k))) ? .75 : 0;
    };
    /** Objectif d'une caméra : un anneau et son centre. */
    const oeil = (x, y, z) => { const [cx, cy] = P(x, y, z), r = Math.max(3.6, .055 * k); return [svg('circle', { class: 'mq-oeil', cx, cy, r }), svg('circle', { class: 'mq-coeur', cx, cy, r: r * .4 })]; };
    const voyant = (x, y, z, r) => { const [cx, cy] = P(x, y, z); return svg('circle', { class: 'mq-coeur', cx, cy, r }); };
    const zones = [], sol = []; let dans = null;
    const degrade = a => svg('radialGradient', Object.assign({ id: id + 'd' }, a), svg('stop', { offset: 0, class: 'mq-d0' }), svg('stop', { offset: 1, class: 'mq-d1' })); let fondu = degrade({});
    if (src) {
      const a = src / 2 * Math.PI / 180, R = 2 * (L + W); fondu = degrade({ gradientUnits: 'userSpaceOnUse', cx: 0, cy, r: L });
      sol.push(svg('path', { class: 'mq-zone', fill: `url(#${id}d)`, d: `M0 ${cy}L${R * Math.cos(a)} ${cy - R * Math.sin(a)}V${cy + R * Math.sin(a)}Z` })); dans = p => Math.abs(Math.atan2(p.y - cy, p.x)) <= a;
    } else if (zone && o.vue !== 'camera') { pos.forEach((_, i) => zones.push(unites[i].zone ? svg(unites[i].zone.r ? 'circle' : 'rect', { id: id + 'z' + i, style: 'vector-effect:non-scaling-stroke' }) : null));
      // un seul contour autour de toute la surface couverte : l'intérieur des zones masque les traits qui s'y trouvent
      const uses = cls => zones.map((z, i) => z && svg('use', Object.assign({ href: '#' + id + 'z' + i }, cls))).filter(Boolean);
      sol.push(svg('defs', {}, ...zones.filter(Boolean)), svg('mask', { id: id + 'm', maskUnits: 'userSpaceOnUse', x: -40, y: -40, width: L + 80, height: W + 80 }, svg('rect', { x: -40, y: -40, width: L + 80, height: W + 80, fill: '#fff' }), ...uses({ fill: '#000' })), svg('g', { class: 'mq-nappe' }, ...uses({ fill: `url(#${id}d)` })), svg('g', { mask: `url(#${id}m)` }, ...uses({ class: 'mq-zone', fill: 'none' }))); dans = p => pos.some(([x, y], i) => portee(unites[i].zone, p, x * L, y * W)); }
    else if (barre && o.vue !== 'camera') { sol.push(svg('circle', { class: 'mq-zone', fill: `url(#${id}d)`, cx: 0, cy, r: barre })); dans = p => Math.hypot(p.x, p.y - cy) <= barre; }
    g.push(aplat(0, {}, svg('g', { 'clip-path': `url(#${id})` }, ...sol)));

    // image, système de visio, caméra : sur le mur du fond
    const image = roles.ecran || roles.projecteur, nEcr = roles.ecran ? Math.min(4, roles.ecran.qte) : 1, jeu = .12;
    const pouces = (image && image.pouces) || o.pouces || 0;   // 16/9 : largeur en mètres = pouces × 0,0221
    let le = Math.min(pouces ? pouces * .0221 : roles.ecran ? 1.9 : 3.1, (W * .86 - (nEcr - 1) * jeu) / nEcr, 3.3), he = le * 9 / 16; const zb = Math.max(.75, 1.5 - he / 2), larg = nEcr * le + (nEcr - 1) * jeu;
    if (image) {
      for (const [u, n, d] of roles.ecran ? lots(roles.ecran, nEcr) : [[image, 1, 0]]) g.push(app(u, [0, cy, zb + he], ...Array.from({ length: n }, (_, q) => { const i = d + q, y = cy - larg / 2 + i * (le + jeu); return face('mq-ecran', [[.04, y, zb], [.04, y + le, zb], [.04, y + le, zb + he], [.04, y, zb + he]]); })));
    }
    const zv = image ? zb - .2 : 1.2;
    if (roles.visio) lots(roles.visio, 3).forEach(([u], i) => { const z = zv - i * .22; g.push(app(u, [.1, cy, z + .1], prise(.05, cy, z, 20), ...boite(0, cy - .45, z, .1, .9, .11), ...oeil(.1, cy, z + .055), ...(i ? [] : Array.from({ length: Math.max(0, (u.cam || 0) - 1) }, (_, q) => { const yc = cy + (q % 2 ? 1 : -1) * (Math.max(.7, larg / 2) + .25 + Math.floor(q / 2) * .4), h1 = zb + he * .5; return [prise(.1, yc, h1, 18), ...boite(0, yc - .11, h1 - .11, .2, .22, .2), ...oeil(.2, yc, h1)]; }).flat()))); });
    if (roles.camera) {   // de part et d'autre de l'image, bien séparées
      const q = Math.min(4, roles.camera.qte), pas = Math.min(1.1, W * .8 / Math.max(1, q)), y0 = roles.visio && q === 1 ? cy - .85 : cy - (q - 1) * pas / 2;
      for (const [u, n, d] of lots(roles.camera, 4)) g.push(app(u, [.1, y0 + d * pas, zv + .2], ...Array.from({ length: n }, (_, i) => { const y = y0 + (d + i) * pas, z = roles.visio && q > 1 ? zv - .24 : zv; return [prise(.1, y, z + .1, 20), ...boite(0, y - .13, z, .24, .26, .22), ...oeil(.24, y, z + .11)]; }).flat()));
    }
    if (roles.enceintes) {
      const n = roles.enceintes.qte, r = roles.enceintes;
      if (n <= 2) { const e = Math.min(cy - .2, larg / 2 + .3), ys = Array.from({ length: n }, (_, i) => cy + (i ? -e : e)); g.push(app(r, [.1, ys[0], 1.95], ...ys.flatMap(y => [prise(.1, y, 1.7), ...boite(0, y - .11, 1.5, .18, .22, .42)]))); }
      else {
        const l = Math.max(1, Math.round(Math.sqrt(n * W / L))), c = Math.ceil(n / l), pt = []; for (let j = 0; j < l; j++) { const s = Math.min(c, n - j * c); for (let i = 0; i < s; i++) pt.push([L * (s > 1 ? .42 + .48 * i / (s - 1) : .6), W * (j + .5) / l]); }
        for (const [u, m1, d] of lots(r)) { const ici = pt.slice(d, d + m1); if (ici.length) haut.push(app(u, [...ici[0], HAUT + .1], ...ici.flatMap(([x, y]) => [prise(x, y, HAUT, 20), disque('mq-h', x, y, HAUT, .18), disque('mq-coeur', x, y, HAUT, .06)]))); }
      }
    }
    // switch, traitement du son et ampli : empilés dans le coin, chacun cliquable
    ['ampli', 'dsp', 'switch'].map(f => roles[f]).filter((r, i, l) => r && l.findIndex(x => x && x.id === r.id && x.nom === r.nom) === i).forEach((r, i) => { const z = .1 + i * .34, y = W - .85; g.push(app(r, [.35, y + .35, z + .24], ...boite(.08, y, z, .5, .7, .22), ...(r === roles.switch ? [.14, .28, .42, .56] : [.35]).map(d => voyant(.58, y + d, z + .11, r === roles.switch ? 1.7 : 3)))); });
    if (roles.micros && pied) { const n = Math.min(4, roles.micros.qte, Math.max(1, Math.floor(W * .28 / .5))), x = Math.min(1.3, L * .14), ys = Array.from({ length: n }, (_, i) => W * .72 + i * .5); g.push(app(roles.micros, [x, ys[0], 1.6], ...ys.flatMap(y => { const [cx, cy] = P(x, y, 1.45); return [prise(x, y, 1.3), disque('mq-h', x, y, 0, .16), ligne('', [x, y, 0], [x, y, 1.38]), svg('circle', { class: 'mq-h', cx, cy, r: Math.max(4, .09 * k) })]; }))); }

    // mobilier, du fond vers l'avant
    const sieges = [];
    const volume = forme => svg('g', { class: 'mq-table' }, aplat(.66, {}, forme()), aplat(.75, {}, forme()));
    const table = (x, y, dx, dy) => volume(() => svg('rect', { x, y, width: dx, height: dy, rx: m.plan === 'table' ? Math.min(dx, dy) * .3 : .06 }));
    /* Siège : une assise ronde et l'arc du dossier, tourné vers la table. */
    const chaise = (p, i) => {
      const r = p.t * .4, sens = { n: -90, s: 90, e: 0 }[p.a] || 0, arc = z => Array.from({ length: 11 }, (_, q) => { const a = (sens - 52 + q * 10.4) * Math.PI / 180; return [p.x + r * Math.cos(a), p.y + r * Math.sin(a), z]; });
      const assise = aplat(.44, { class: 'mq-assise' }, svg('circle', { cx: p.x, cy: p.y, r })), dossier = svg('g', { class: 'mq-dos' }, face('', [...arc(.6), ...arc(.84).reverse()]));
      const n = svg('g', { class: 'mq-place' }, ...(o.mini ? [assise] : p.a === 'n' ? [dossier, assise] : [assise, dossier]));
      sieges[i] = n; return n;
    };
    const rang = lieux.map((p, i) => [p, i]), pose = f => rang.filter(([p]) => f(p)).sort(([a], [b]) => a.x + a.y - b.x - b.y).forEach(([p, i]) => g.push(chaise(p, i)));
    if (S.u) {
      const [x0, x1, y0, y1, e] = S.u.map(v => v / S.k);
      pose(p => p.a === 'n');
      const c = .22, U = () => svg('path', { d: `M${x0} ${y0}H${x1 - c}Q${x1} ${y0} ${x1} ${y0 + c}V${y1 - c}Q${x1} ${y1} ${x1 - c} ${y1}H${x0}V${y1 - e}H${x1 - e}V${y0 + e}H${x0}Z` });
      g.push(volume(U));
      pose(p => p.a !== 'n');
    } else {
      const T = S.fond.map(([, a]) => [a.x, a.y, a.width, a.height].map(v => v / S.k));
      if (m.plan === 'table') { pose(p => p.a === 'n'); T.forEach(t => g.push(table(...t))); pose(p => p.a !== 'n'); }
      else { const xs = [...new Set(lieux.map(p => p.x))].sort((a, b) => a - b); xs.forEach((x, r) => { if (T[r]) g.push(table(...T[r])); pose(p => p.x === x); }); }
    }
    if (roles.projecteur) {
      const x = Math.min(L * .3, 2.4), z = HAUT - .3, r = roles.projecteur, y = cy;
      haut.push(face('mq-faisceau', [[x, y, z + .1], [.04, y - le / 2, zb + he], [.04, y - le / 2, zb], [.04, y + le / 2, zb], [.04, y + le / 2, zb + he]]), app(r, [x + .2, y, HAUT], prise(x + .2, y, z), ligne('mq-fil', [x + .2, y, z + .2], [x + .2, y, HAUT]), ...boite(x, y - .22, z, .44, .44, .16)));
    }
    // cotes, le long des deux bords avant
    const cote = (a, b, texte, rot) => { const [x, y] = P((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), s = Math.sign(rot); g.push(svg('text', { class: 'mq-cote', x: 0, y: 0, transform: `translate(${x - s * 13} ${y + 26}) rotate(${rot})` }, texte)); };
    if (!o.mini) cote([0, W], [L, W], fmt(L) + ' m', 30); if (!o.mini) cote([L, 0], [L, W], fmt(W) + ' m', -30);

    const vw = 620 + 24, vh = (HAUT + (L + W) / 2) * k + 22;
    if (o.mini) return svg('svg', { class: 'mq-vue mq-mini', viewBox: `-12 -8 ${vw} ${vh}`, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, ...g);
    const s = svg('svg', { class: 'mq-vue', viewBox: `-12 -8 ${vw} ${vh}`, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', role: 'group', 'aria-label': `Maquette de la salle, ${fmt(L)} sur ${fmt(W)} mètres` },
      svg('defs', {}, svg('clipPath', { id }, svg('rect', { x: 0, y: 0, width: L, height: W })), fondu), ...g, ...haut);
    const cadre = h('div', { class: 'mq-cadre', style: `--ratio:${(vw / vh).toFixed(4)}` }, s, bulle);
    const compte = () => {
      let bilan = null;
      if (dans) { const l = lieux.map(dans); sieges.forEach((n, i) => n.setAttribute('class', 'mq-place' + (l[i] ? '' : ' is-hors'))); bilan = { ok: l.filter(Boolean).length, total: l.length, vue: src ? 'camera' : 'micros', portee: src || new Set(unites.map(u => u.r.id)).size > 1 ? null : zone ? (zone.r ? zone.r + ' m autour de chaque micro' : zone.c + ' × ' + zone.c + ' m par micro') : barre + ' m depuis la barre' }; }
      if (o.onBilan) o.onBilan(bilan);
    };
    /* Micros déplaçables : à la souris, au doigt ou avec les flèches. */
    pos.forEach((p, i) => {
      const { r: mics, zone, table: surTable } = unites[i], zMic = surTable ? .77 : HAUT - .1, ouvre = mics.ouvre, n = svg('g', Object.assign({ class: 'mq-app mq-mic' + (mics.place ? ' is-place' : '') + (o.onMic ? '' : ' is-fixe') + (ouvre ? ' is-clic' : '') }, o.onMic || ouvre ? { tabindex: '0', role: 'button', 'aria-label': (mics.nom || 'Micro') + (pos.length > 1 ? ', ' + (i + 1) + ' sur ' + pos.length : '') + (ouvre ? ', ouvrir la fiche' : '') + (o.onMic ? ', ou déplacer avec les flèches' : '') } : {}));
      nomme(n, mics, () => P(p[0] * L, p[1] * W, zMic + .1));
      const pose = () => {
        const x = p[0] * L, y = p[1] * W, z = zones[i];
        n.replaceChildren(...(surTable ? [disque('mq-h', x, y, zMic, .12)] : [ligne('mq-fil', [x, y, aplomb(x, y)], [x, y, zMic]), disque('mq-coeur', x, y, aplomb(x, y), .07), ...boite(x - .3, y - .3, zMic, .6, .6, .05)]), prise(x, y, zMic));
        if (z) for (const [a, v] of Object.entries(zone.r ? { cx: x, cy: y, r: zone.r } : { x: x - zone.c / 2, y: y - zone.c / 2, width: zone.c, height: zone.c })) z.setAttribute(a, v);
      };
      const va = (x, y) => { p[0] = Math.round(Math.min(.98, Math.max(.02, x)) * 1000) / 1000; p[1] = Math.round(Math.min(.97, Math.max(.03, y)) * 1000) / 1000; pose(); compte(); bulle.hidden = true; };
      pose(); s.append(n);
      let glisse = false;
      if (ouvre) { n.addEventListener('click', () => { if (!glisse) ouvre(); }); n.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); ouvre(); } }); }
      if (!o.onMic) return;
      n.addEventListener('touchstart', e => e.preventDefault(), { passive: false });   // sinon la page défile et le micro s'arrête
      const sous = ev => { const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(s.getScreenCTM().inverse()), a = (q.x - ox) / (COS * k), b = 2 * ((q.y - oy) / k + zMic); return [(a + b) / 2 / L, (b - a) / 2 / W]; };
      n.addEventListener('pointerdown', e => {
        e.preventDefault(); n.setPointerCapture(e.pointerId); n.focus({ preventScroll: true }); glisse = false; const o0 = sous(e), dx = p[0] - o0[0], dy = p[1] - o0[1];
        const suit = ev => { if (!glisse && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return; glisse = true; bulle.hidden = true; const q = sous(ev); va(q[0] + dx, q[1] + dy); };
        const fin = ev => { n.removeEventListener('pointermove', suit); if (glisse) o.onMic(pos); else if (ouvre && ev.type === 'pointerup' && ev.pointerType === 'touch') ouvre(); };
        n.addEventListener('pointermove', suit); n.addEventListener('pointerup', fin, { once: true }); n.addEventListener('pointercancel', fin, { once: true });
      });
      n.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); va(p[0] + d[0] * .25 / L, p[1] + d[1] * .25 / W); o.onMic(pos); });
    });
    compte();
    return cadre;
  }
  /** La maquette en image JPEG, sur fond blanc : { octets, w, h }. */
  async function image(m, longueur, largeur, roles, o) {
    const cadre = plan(m, longueur, largeur, roles, o), boite = h('div', { class: 'mq-papier', 'aria-hidden': 'true' }, cadre); document.body.append(boite);
    try {
      await new Promise(r => setTimeout(r, 60));
      const s = cadre.querySelector('svg'), vb = s.viewBox.baseVal, copie = s.cloneNode(true), src = [...s.querySelectorAll('*')];
      [...copie.querySelectorAll('*')].forEach((n, i) => { const c = getComputedStyle(src[i]); for (const x of ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'opacity', 'stop-color', 'stop-opacity', 'font-size', 'text-anchor', 'vector-effect']) { const v = c.getPropertyValue(x); if (v) n.style.setProperty(x, v); } if (n.tagName === 'text') n.style.setProperty('font-family', 'Helvetica, Arial, sans-serif'); });
      copie.setAttribute('xmlns', NS); copie.setAttribute('width', vb.width * 2); copie.setAttribute('height', vb.height * 2);
      const im = new Image(); im.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(copie)); await im.decode();
      const c = document.createElement('canvas'); c.width = Math.round(vb.width * 2); c.height = Math.round(vb.height * 2);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
      return { octets: atob(c.toDataURL('image/jpeg', .9).split(',')[1]), w: c.width, h: c.height };
    } finally { boite.remove(); }
  }
  /** Appareils par fonction. unites : un élément par appareil, chacun avec son nom et sa fiche ; le reste décrit le dernier de la liste. */
  const rolesDuPlan = lignes => {
    const roles = {};
    for (const l of lignes) for (const f of l.roles) {
      const u = { place: l.place, id: l.id, nom: l.nom, ouvre: l.ouvre, pouces: l.pouces, cam: l.cam || 0 }, avant = roles[f] ? roles[f].unites : [];
      roles[f] = Object.assign({}, u, { unites: avant.concat(Array.from({ length: Math.min(60, Math.max(0, l.qte)) }, () => u)) }); roles[f].qte = roles[f].unites.length;
    }
    for (const f of Object.keys(roles)) if (!roles[f].qte) delete roles[f];
    return roles;
  };
  let vue = 'micros';   // zone affichée, gardée d'une salle à l'autre
  /** Plan complet : choix de la zone, dessin, places couvertes, légende. lignes : matériel de la salle ; mic : positions choisies ; onMic(positions ou null). */
  function schema(D, m, longueur, largeur, lignes, { mic = null, onMic, neuf = 'À installer', pouces = 0 } = {}) {
    const roles = rolesDuPlan(lignes), box = h('div', { class: 'mp-bloc' });
    const C = D.couverture, conf = m.reponses.type === 'conf', aCam = [roles.camera, roles.visio].some(r => r && (C.cameras[r.id] || {}).a), aMic = (!conf || (roles.micros && C.micros[roles.micros.id])) && ((roles.micros && C.micros[roles.micros.id]) || (!roles.micros && roles.visio && (C.cameras[roles.visio.id] || {}).m));
    const dessine = () => {
      const v = vue === 'camera' && aCam ? 'camera' : 'micros', dit = h('p', { class: 'mp-bilan', role: 'status' });
      const onBilan = b => {
        dit.className = 'mp-bilan' + (b && b.ok < b.total ? ' is-hors' : ''); dit.hidden = !b;
        if (!b) return;
        const reste = b.total - b.ok, verbe = b.vue === 'camera' ? 'dans le champ de la caméra' : 'à portée des micros';
const conseil = !reste ? '' : b.vue === 'camera' ? 'Reculer la table ou ajouter une caméra.' : roles.micros ? 'Déplacez les micros, ou ajoutez-en un.' : 'Ajouter des micros au plafond ou sur la table.';
        dit.replaceChildren(h('strong', null, b.ok + ' / ' + b.total), h('span', null, 'places ' + verbe, h('small', null, conseil || (b.portee ? 'Portée annoncée : ' + b.portee.replace('.', ',') : 'Champ annoncé par le constructeur'))));
      };
      const s = plan(m, longueur, largeur, roles, { vue: v, couv: C, pouces, mic, onBilan, onMic: onMic && (p => { mic = p; onMic(p); retour.hidden = false; }) });
      const retour = h('button', { type: 'button', class: 'mp-retour', hidden: !(mic && roles.micros && mic.length === roles.micros.qte), onclick: () => { mic = null; onMic(null); dessine(); } }, 'Replacer automatiquement');
      box.replaceChildren(...[
        aCam && aMic ? h('div', { class: 'mp-vues', role: 'group', 'aria-label': 'Zone affichée' }, [['micros', 'Micros'], ['camera', 'Caméra']].map(([x, t]) => h('button', { type: 'button', 'aria-pressed': String(x === v), onclick: () => { vue = x; dessine(); box.querySelector('[aria-pressed="true"]').focus(); } }, t))) : null,
        h('div', { class: 'mp-scene' }, s), dit,
        h('div', { class: 'mp-pied' }, h('p', { class: 'plan__key mod-key' }, lignes.some(l => l.place) ? h('span', { class: 'plan__old' }, 'Déjà en place') : null, h('span', { class: 'plan__new' }, neuf)), h('span', { class: 'mp-aide' }, 'Cliquez sur un appareil pour voir sa fiche' + (v === 'micros' && roles.micros && !conf && onMic ? ', glissez un micro pour le déplacer.' : '.')), v === 'micros' && roles.micros && !conf && onMic ? retour : null)
      ].filter(Boolean));
    };
    dessine(); return box;
  }
  /** Nombre réglable : − valeur +. */
  function reglage(id, label, { valeur, unite = '', pas = 1, borne, set }) {
    let v = valeur; const ecrit = x => String(x).replace('.', ',');
    const input = h('input', { class: 'mod-dim__n', type: 'text', inputmode: 'decimal', autocomplete: 'off', id, value: ecrit(v), onchange: () => go(input.value.replace(',', '.')), onkeydown: e => { const d = { ArrowUp: pas, ArrowDown: -pas }[e.key]; if (d) { e.preventDefault(); go(v + d); } } });
    const go = x => { if (String(x).trim() === '' || Number.isNaN(Number(x))) { input.value = ecrit(v); return; } v = borne(x); input.value = ecrit(v); set(v); }, nom = pas < 1 ? '50 cm' : String(pas);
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
      dessin.replaceChildren(schema(D, m, e.longueur, e.largeur, x.lignes.map(l => Object.assign({}, l, l.id ? { ouvre: () => P.fiche(l.id) } : {})), { mic: e.mic, pouces, onMic: p => { e.mic = p; } }));
      const ligne = l => h('li', { class: 'mod-item' + (l.place ? ' is-place' : '') }, l.tile, h('div', { class: 'mod-item__t' }, h('span', { class: 'mod-item__r' }, l.titre),
        l.id ? h('button', { type: 'button', class: 'pj-card__open mod-item__n', onclick: () => P.fiche(l.id) }, (l.qte > 1 ? l.qte + ' × ' : '') + l.nom) : h('span', { class: 'mod-item__n' }, l.nom),
        l.pourquoi ? h('span', { class: 'mod-item__w' }, l.pourquoi) : null, l.comprend ? h('span', { class: 'mod-item__w mod-item__cam' }, l.comprend) : null));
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
        h('div', { class: 'mod-go' }, h('button', { type: 'button', class: 'btn btn--primary', onclick: () => P.garderModele(x.projet, { genre: { formation: 'formation', conference: 'conference' }[m.id] || 'reunion', jauge: m.places, longueur: e.longueur, largeur: e.largeur, mic: e.mic, points: garde.filter(g => g.id !== 'image' && (!g.si_ajout || g.si_ajout.some(f => neufs.includes(f)))).map(g => g.verifier.replace('{pouces}', fmt(pouces))) }) }, 'Créer ce projet'), h('a', { class: 'btn', href: r.hash + '&modele=' + m.id + (e.deja.length ? '&deja=' + e.deja.join(',') : '') }, 'Régler en détail'))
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
