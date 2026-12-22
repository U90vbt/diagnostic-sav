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

  /* ---------- plan vu de dessus, à l'échelle : l'écran à gauche ---------- */
  function svg(tag, attrs, ...kids) {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs || {})) if (v != null) n.setAttribute(k, v);
    n.append(...kids.filter(x => x != null)); return n;
  }
  /** Tables et places assises d'une salle, à l'échelle (k : pixels par mètre). a : côté du dossier de la chaise. */
  function salle(m, longueur, largeur) {
    const k = Math.min(600 / longueur, 330 / largeur), L = longueur * k, W = largeur * k, cx = L * .56, cy = W / 2, fond = [], places = [];
    const place = (x, y, t, a) => places.push({ x, y, t, a }), table = (x, y, w, h) => fond.push(['rect', { class: 'mp-table', x, y, width: w, height: h, rx: Math.min(8, w / 4, h / 4) }]);
    const chaise = pas => Math.min(.56 * k, pas * .74), jour = .1 * k;
    if (m.plan === 'table') {
      const par = Math.ceil(m.places / 2), tl = Math.min(L * .6, Math.max(L * .34, par * .75 * k)), tw = Math.min(W * .34, 1.3 * k), t = chaise(tl / par);
      table(cx - tl / 2, cy - tw / 2, tl, tw);
      for (let i = 0; i < m.places; i++) { const c = i % 2 ? 1 : -1; place(cx - tl / 2 + tl * (Math.floor(i / 2) + .5) / par, cy + c * (tw / 2 + jour + t / 2), t, c < 0 ? 'n' : 's'); }
    } else if (m.plan === 'u') {
      // tables en U, ouvertes vers l'écran ; les personnes sont à l'extérieur
      const x0 = L * .32, x1 = L * .82, h = W * .52, e = Math.min(.7 * k, W * .13), y0 = cy - h / 2, y1 = cy + h / 2, bout = Math.max(1, Math.round(m.places * h / (h + 2 * (x1 - x0)))), cote = m.places - bout, haut = Math.ceil(cote / 2);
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
    return { k, L, W, cx, cy, fond, places };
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
  /** Appareils vus de dessus, centrés sur 0,0. */
  const DESSIN = {
    micro: [['rect', { x: -15, y: -15, width: 30, height: 30, rx: 6, class: 'mp-corps' }], ['rect', { x: -4, y: -9, width: 8, height: 12, rx: 4, class: 'mp-trait' }], ['path', { d: 'M-7.500 -1v1a7.500 7.500 0 0 0 15 0v-1M0 7.500v3', class: 'mp-trait' }]],
    camera: [['rect', { x: -9, y: -11, width: 18, height: 22, rx: 5, class: 'mp-corps' }], ['circle', { cx: 4, cy: 0, r: 4.500, class: 'mp-trait' }]],
    projecteur: [['rect', { x: -17, y: -14, width: 34, height: 28, rx: 6, class: 'mp-corps' }], ['circle', { cx: -9, cy: 0, r: 5, class: 'mp-trait' }], ['path', { d: 'M4 -5h7M4 0h7M4 5h7', class: 'mp-trait' }]],
    enceinte: [['rect', { x: -14, y: -10, width: 28, height: 20, rx: 5, class: 'mp-corps' }], ['circle', { cx: -4, cy: 0, r: 5, class: 'mp-trait' }], ['circle', { cx: 7, cy: 0, r: 2.500, class: 'mp-trait' }]],
    baie: [['rect', { x: -18, y: -18, width: 36, height: 36, rx: 6, class: 'mp-corps' }], ['path', { d: 'M-10 -8h13M-10 0h13M-10 8h13M9 -8h1M9 0h1M9 8h1', class: 'mp-trait' }]]
  };
  /** roles : { fonction → { qte, place, id } }. mini : vignette sans appareils ni cotes.
      o : { vue: 'micros' | 'camera', couv: portées, mic: positions choisies, onMic(positions) }. Le dessin porte « bilan » : places couvertes. */
  function plan(m, longueur, largeur, roles = {}, mini = false, o = {}) {
    const S = salle(m, longueur, largeur), { k, L, W, cy } = S, g = [], noms = [], dessus = [], C = o.couv || { micros: {}, cameras: {} };
    const de = r => r && r.place ? ' is-place' : '', id = 'mp' + Math.random().toString(36).slice(2, 7);
    const add = (tag, a) => { const n = svg(tag, a); g.push(n); return n; };
    const objet = (nom, x, y, r) => g.push(svg('g', { class: 'mp-app' + de(r), transform: `translate(${x} ${y})` }, ...DESSIN[nom].map(([t, a]) => svg(t, a))));
    const nom = (x, y, texte, r, ancre = 'start') => noms.push(svg('text', { class: 'mp-nom' + de(r), x, y, 'text-anchor': ancre }, texte));
    let bilan = null, dans = null;
    add('rect', { class: 'mp-sol', x: 0, y: 0, width: L, height: W });
    if (!mini) { let d = ''; for (let x = 1; x < longueur; x++) d += `M${x * k} 0V${W}`; for (let y = 1; y < largeur; y++) d += `M0 ${y * k}H${L}`; add('path', { class: 'mp-grille', d }); }
    const image = roles.ecran || roles.projecteur, nEcr = roles.ecran ? Math.min(4, roles.ecran.qte) : 1, hEcr = mini ? W * .5 : Math.min(W * .8, roles.ecran ? nEcr * 2 * k : W * .5);
    // zones : champ de la caméra, ou portée des micros, avec un arc tous les 2 m
    const conf = m.reponses && m.reponses.type === 'conf', xv = 26, yc = roles.visio ? cy - Math.min(.55 * k, 34) - 20 : cy;
    const src = !mini && o.vue === 'camera' && [[roles.camera, yc], [roles.visio, cy]].map(([r, y]) => r && (C.cameras[r.id] || {}).a ? { a: C.cameras[r.id].a, y } : null).find(Boolean);
    const arcs = (y, max, a) => { for (let r = 2; r <= max && r * k < L + W; r += 2) { const R = r * k; add('path', { class: 'mp-arc', 'clip-path': `url(#${id})`, d: `M${xv + R * Math.cos(a)} ${y - R * Math.sin(a)}A${R} ${R} 0 0 1 ${xv + R * Math.cos(a)} ${y + R * Math.sin(a)}` }); } };
    const degrade = (x, y, r) => svg('radialGradient', { id: id + 'd', gradientUnits: 'userSpaceOnUse', cx: x, cy: y, r }, svg('stop', { offset: 0, class: 'mp-d0' }), svg('stop', { offset: 1, class: 'mp-d1' }));
    let fondu = svg('radialGradient', { id: id + 'd' }, svg('stop', { offset: 0, class: 'mp-d0' }), svg('stop', { offset: 1, class: 'mp-d1' }));
    if (src) {
      const a = src.a / 2 * Math.PI / 180, R = L + W;
      fondu = degrade(xv, src.y, L);
      add('path', { class: 'mp-couvre', fill: `url(#${id}d)`, 'clip-path': `url(#${id})`, d: `M${xv} ${src.y}L${xv + R * Math.cos(a)} ${src.y - R * Math.sin(a)}A${R} ${R} 0 0 1 ${xv + R * Math.cos(a)} ${src.y + R * Math.sin(a)}Z` });
      arcs(src.y, 99, a);
      dans = p => Math.abs(Math.atan2(p.y - src.y, p.x - xv)) <= a;
    }
    const mics = !mini && roles.micros && !conf ? roles.micros : null, zone = mics && C.micros[mics.id], barre = !mini && !mics && !conf && roles.visio && (C.cameras[roles.visio.id] || {}).m;
    const touche = (p, x, y) => zone.r ? Math.hypot(p.x - x, p.y - y) <= zone.r * k : Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= zone.c * k / 2;
    const pos = mics ? (o.mic && o.mic.length === mics.qte ? o.mic : repartir(S, mics.qte, zone ? touche : () => false)).map(x => x.slice()) : [];
    const zones = [];
    if (o.vue !== 'camera') {
      if (zone) { pos.forEach(() => zones.push(add(zone.r ? 'circle' : 'rect', { class: 'mp-couvre', fill: `url(#${id}d)`, 'clip-path': `url(#${id})` }))); dans = p => pos.some(([x, y]) => touche(p, x * L, y * W)); }
      else if (barre) { fondu = degrade(xv, cy, barre * k); add('circle', { class: 'mp-couvre', fill: `url(#${id}d)`, 'clip-path': `url(#${id})`, cx: xv, cy, r: barre * k }); arcs(cy, barre - .1, Math.PI / 2); dans = p => Math.hypot(p.x - xv, p.y - cy) <= barre * k; }
    }
    if (!mini && roles.projecteur) { const x = L * .24; add('path', { class: 'mp-faisceau' + de(roles.projecteur), d: `M${x - 17} ${cy - 5}L12 ${cy - hEcr / 2}V${cy + hEcr / 2}L${x - 17} ${cy + 5}Z` }); }
    S.fond.forEach(([t, a]) => add(t, a));
    const tour = { n: 0, e: 90, s: 180, w: 270 };
    const sieges = S.places.map(p => { const t = p.t, n = svg('g', { class: 'mp-place', transform: `translate(${p.x} ${p.y}) rotate(${tour[p.a]})` }, svg('rect', { class: 'mp-assise', x: -t * .42, y: -t * .3, width: t * .84, height: t * .74, rx: t * .2 }), mini ? null : svg('path', { class: 'mp-dossier', 'stroke-width': Math.max(2.5, t * .15), d: `M${-t * .4} ${-t * .16}V${-t * .22}Q${-t * .4} ${-t * .44} ${-t * .18} ${-t * .44}H${t * .18}Q${t * .4} ${-t * .44} ${t * .4} ${-t * .22}V${-t * .16}` })); g.push(n); return n; });
    add('rect', { class: 'mp-mur', x: 0, y: 0, width: L, height: W, rx: 3 });
    if (mini || image) { const t = (hEcr - (nEcr - 1) * 8) / nEcr; for (let i = 0; i < nEcr; i++) add('rect', { class: 'mp-ecran' + de(image), x: mini ? 6 : 5, y: cy - hEcr / 2 + i * (t + 8), width: mini ? 16 : 9, height: t, rx: mini ? 4 : 3 }); }
    if (!mini) {
      if (image) nom(20, cy - hEcr / 2 + 2, roles.ecran ? (nEcr > 1 ? nEcr + ' écrans' : 'Écran') : 'Image', image);
      if (roles.projecteur) { objet('projecteur', L * .24, cy, roles.projecteur); nom(L * .24, cy + 31, 'Projecteur', roles.projecteur, 'middle'); }
      if (roles.visio) { const b = Math.min(.9 * k, 56); g.push(svg('g', { class: 'mp-app' + de(roles.visio), transform: `translate(${xv} ${cy})` }, svg('rect', { class: 'mp-corps', x: -7, y: -b / 2, width: 14, height: b, rx: 7 }), svg('circle', { class: 'mp-trait', cx: 0, cy: 0, r: 3.2 }))); nom(xv - 7, cy + b / 2 + 17, 'Visio', roles.visio); }
      if (roles.camera) { const n = Math.min(4, roles.camera.qte); for (let i = 0; i < n; i++) objet('camera', xv, yc - i * 26, roles.camera); nom(xv + 15, yc + 5, n > 1 ? n + ' caméras' : 'Caméra', roles.camera); }
if (roles.micros && conf) { const n = roles.micros.qte, y = Math.min(W - 94, cy + hEcr / 2 + 24); for (let i = 0; i < n; i++) objet('micro', 32 + i * 38, y, roles.micros); nom(17, y + 31, n > 1 ? 'Micros sans fil' : 'Micro sans fil', roles.micros); }
      if (roles.enceintes) { const n = roles.enceintes.qte; for (let i = 0; i < n; i++) objet('enceinte', 34 + L * .72 * Math.floor(i / 2) / Math.max(1, Math.ceil(n / 2) - 1 || 1), i % 2 ? W - 19 : 19, roles.enceintes); nom(54, 24, n > 1 ? 'Enceintes' : 'Enceinte', roles.enceintes); }
      const baie = roles.switch || roles.dsp || roles.ampli;
      if (baie) { const x = roles.enceintes ? 88 : 27; objet('baie', x, W - 27, baie); nom(x + 25, W - 21, roles.switch && !roles.dsp && !roles.ampli ? 'Switch' : 'Baie', baie); }
      // cotes
      const y = W + 20, x = L + 20;
      add('path', { class: 'mp-trait-cote', d: `M0 ${y}H${L}M0 ${y - 6}v12M${L} ${y - 6}v12M${x} 0V${W}M${x - 6} 0h12M${x - 6} ${W}h12` });
      const t = (px, py, text, rot) => g.push(svg('text', { class: 'mp-cote', x: px, y: py, transform: rot ? `rotate(90 ${px} ${py})` : null }, text));
      t(L / 2, y + 5, fmt(longueur) + ' m'); t(x - 5, W / 2, fmt(largeur) + ' m', true);
    }
    const vw = mini ? L + 12 : L + 42, vh = mini ? W + 12 : W + 42;
    const s = svg('svg', { class: 'mp' + (mini ? ' mp--mini' : ''), viewBox: `-6 -6 ${vw} ${vh}`, preserveAspectRatio: mini ? null : 'xMinYMid meet', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      mini ? null : svg('defs', {}, svg('clipPath', { id }, svg('rect', { x: 0, y: 0, width: L, height: W, rx: 3 })), fondu), ...g);
    if (!mini) s.style.setProperty('--u', String(Math.max(vw / 560, vh / 460)));   // textes à taille constante, quelle que soit l'échelle du plan
    const compte = () => {
      if (dans) { const l = S.places.map(dans); sieges.forEach((n, i) => n.setAttribute('class', 'mp-place ' + (l[i] ? 'is-ok' : 'is-hors'))); bilan = { ok: l.filter(Boolean).length, total: l.length, vue: src ? 'camera' : 'micros', portee: src ? null : zone ? (zone.r ? zone.r + ' m autour de chaque micro' : zone.c + ' × ' + zone.c + ' m par micro') : barre + ' m depuis la barre' }; }
      s.bilan = bilan; if (o.onBilan) o.onBilan(bilan);
    };
    /* Micros déplaçables : à la souris, au doigt ou avec les flèches. */
    pos.forEach((p, i) => {
      const n = svg('g', Object.assign({ class: 'mp-app mp-mic' + de(mics) + (o.onMic ? '' : ' is-fixe') }, o.onMic ? { tabindex: '0', role: 'button', 'aria-label': 'Micro ' + (i + 1) + ', à déplacer avec les flèches' } : {}),
        svg('rect', { x: -24, y: -24, width: 48, height: 48, class: 'mp-prise' }), ...DESSIN.micro.map(([t, a]) => svg(t, a)), svg('text', { class: 'mp-nom' + de(mics), x: 0, y: 31, 'text-anchor': 'middle' }, pos.length > 1 ? 'Micro ' + (i + 1) : 'Micro'));
      const pose = () => { const x = p[0] * L, y = p[1] * W, z = zones[i]; n.setAttribute('transform', `translate(${x} ${y})`); if (z) for (const [a, v] of Object.entries(zone.r ? { cx: x, cy: y, r: zone.r * k } : { x: x - zone.c * k / 2, y: y - zone.c * k / 2, width: zone.c * k, height: zone.c * k, rx: 6 })) z.setAttribute(a, v); };
      const va = (x, y) => { p[0] = Math.round(Math.min(.98, Math.max(.02, x)) * 1000) / 1000; p[1] = Math.round(Math.min(.97, Math.max(.03, y)) * 1000) / 1000; pose(); compte(); };
      pose(); dessus.push(n);
      if (!o.onMic) return;
      n.addEventListener('pointerdown', e => {
        e.preventDefault(); n.setPointerCapture(e.pointerId); n.focus({ preventScroll: true }); let bouge = false;
        const suit = ev => { bouge = true; const q = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(s.getScreenCTM().inverse()); va(q.x / L, q.y / W); };
        const fin = () => { n.removeEventListener('pointermove', suit); if (bouge) o.onMic(pos); };
        n.addEventListener('pointermove', suit); n.addEventListener('pointerup', fin, { once: true }); n.addEventListener('pointercancel', fin, { once: true });
      });
      n.addEventListener('keydown', e => { const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]; if (!d) return; e.preventDefault(); va(p[0] + d[0] * .25 / longueur, p[1] + d[1] * .25 / largeur); o.onMic(pos); });
    });
    s.append(...noms, ...dessus); compte();
    if (mini) s.setAttribute('aria-hidden', 'true');
    else { s.setAttribute('role', 'group'); s.setAttribute('aria-label', `Plan de la salle, ${fmt(longueur)} sur ${fmt(largeur)} mètres`); }
    return s;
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
      const s = plan(m, longueur, largeur, roles, false, { vue: v, couv: C, mic, onBilan, onMic: onMic && (p => { mic = p; onMic(p); retour.hidden = false; }) });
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
    const go = x => { v = borne(x); input.value = String(v); set(v); }, nom = pas < 1 ? '50 cm' : String(pas);
    return h('div', { class: 'mod-dim' }, h('label', { for: id }, label), h('div', { class: 'mod-dim__box' },
      h('button', { type: 'button', 'aria-label': label + ' : ' + nom + ' de moins', onclick: () => go(v - pas) }, '−'), input, unite ? h('span', { 'aria-hidden': 'true' }, unite) : null, h('button', { type: 'button', 'aria-label': label + ' : ' + nom + ' de plus', onclick: () => go(v + pas) }, '+')));
  }

  const carte = m => h('li', null, h('a', { class: 'mod-card', href: adresse(m) }, h('span', { class: 'mod-card__plan' }, plan(m, m.longueur, m.largeur, {}, true)),
    h('h3', { class: 'mod-card__t' }, m.titre), h('p', { class: 'mod-card__n' }, m.personnes + ', ' + fmt(m.longueur) + '\u00a0×\u00a0' + fmt(m.largeur) + '\u00a0m'), h('p', { class: 'mod-card__d' }, m.texte)));
  /** Accueil : une ligne de plans, sans texte d'explication. */
  const cartes = async () => (await load()).modeles.map(m => h('li', null, h('a', { class: 'mod-mini', href: adresse(m) }, h('span', { class: 'mod-mini__plan' }, plan(m, m.longueur, m.largeur, {}, true)), h('span', null, h('b', null, m.titre), h('small', null, m.personnes)))));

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
  window.DIAGSAV_MODELES = { render, cartes, load, plan, schema, rolesDuPlan, reglage, borne, fmt };
})();
