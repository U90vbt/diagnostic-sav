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
  /** Places assises, table et proportions d'une salle, en pixels du dessin. */
  function salle(m, longueur, largeur) {
    const k = Math.min(600 / longueur, 330 / largeur), L = longueur * k, W = largeur * k, cx = L * .56, cy = W / 2, fond = [], places = [];
    const place = (x, y, w, h) => places.push({ x: x + w / 2, y: y + h / 2, w, h });
    if (m.plan === 'table') {
      const tl = Math.min(L * .58, Math.max(L * .34, m.places / 2 * 34)), tw = Math.min(W * .34, 84), par = Math.ceil(m.places / 2), s = Math.min(22, tl / par * .62);
      fond.push(['rect', { class: 'mp-table', x: cx - tl / 2, y: cy - tw / 2, width: tl, height: tw, rx: 12 }]);
      for (let i = 0; i < m.places; i++) { const c = i % 2 ? 1 : -1; place(cx - tl / 2 + tl * (Math.floor(i / 2) + .5) / par - s / 2, cy + c * (tw / 2 + 14) - 6, s, 12); }
    } else if (m.plan === 'u') {
      // tables en U, ouvertes vers l'écran ; les personnes sont à l'extérieur
      const x0 = L * .3, x1 = L * .82, h = W * .56, e = Math.min(34, W * .1), y0 = cy - h / 2, y1 = cy + h / 2, bout = Math.max(1, Math.round(m.places * h / (h + 2 * (x1 - x0)))), cote = m.places - bout, haut = Math.ceil(cote / 2);
      fond.push(['path', { class: 'mp-table', d: `M${x0} ${y0}H${x1}V${y1}H${x0}V${y1 - e}H${x1 - e}V${y0 + e}H${x0}Z` }]);
      const rang = (n, y) => { const s = Math.min(22, (x1 - x0) / Math.max(1, n) * .62); for (let i = 0; i < n; i++) place(x0 + (x1 - x0) * (i + .5) / n - s / 2, y, s, 12); };
      rang(haut, y0 - 20); rang(cote - haut, y1 + 8);
      const s = Math.min(22, h / bout * .62); for (let i = 0; i < bout; i++) place(x1 + 8, y0 + h * (i + .5) / bout - s / 2, 12, s);
    } else {
      const rangs = Math.max(2, Math.round(Math.sqrt(m.places * L / W / 1.7))), par = Math.ceil(m.places / rangs), x0 = L * .3, pas = (L * .94 - x0) / rangs, e = W * .8 / par, s = Math.min(e * .66, pas * .5, 20);
      for (let r = 0; r < rangs; r++) for (let i = 0; i < par; i++) if (r * par + i < m.places) place(x0 + pas * r, W * .1 + e * i + (e - s) / 2, s * .62, s);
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
  /** roles : { fonction → { qte, place, id } }. mini : vignette sans appareils ni cotes.
      o : { vue: 'micros' | 'camera', couv: portées, mic: positions choisies, onMic(positions) }. Le dessin porte « bilan » : places couvertes. */
  function plan(m, longueur, largeur, roles = {}, mini = false, o = {}) {
    const S = salle(m, longueur, largeur), { k, L, W, cy } = S, u = mini ? 1.7 : 1, g = [], dessus = [], C = o.couv || { micros: {}, cameras: {} };
    const cls = r => 'mp-app' + (r.place ? ' is-place' : '');
    const add = (tag, a) => { const n = svg(tag, a); g.push(n); return n; };
    const id = 'mp' + Math.random().toString(36).slice(2, 7);
    let bilan = null, dans = null;
    add('rect', { class: 'mp-mur', x: 0, y: 0, width: L, height: W, rx: 8 });
    // zones : caméra, ou micros
    const cam = !mini && o.vue === 'camera' && [roles.camera, roles.visio].filter(Boolean).map(r => C.cameras[r.id]).find(x => x && x.a), conf = m.reponses && m.reponses.type === 'conf';
    if (cam) {
      const a = cam.a / 2 * Math.PI / 180, R = L + W, x = 24;
      add('path', { class: 'mp-couvre', 'clip-path': `url(#${id})`, d: `M${x} ${cy}L${x + R * Math.cos(a)} ${cy - R * Math.sin(a)}A${R} ${R} 0 0 1 ${x + R * Math.cos(a)} ${cy + R * Math.sin(a)}Z` });
      dans = p => Math.abs(Math.atan2(p.y - cy, p.x - x)) <= a;
    }
    const mics = !mini && roles.micros && !conf ? roles.micros : null, zone = mics && C.micros[mics.id], barre = !mini && !mics && !conf && roles.visio && (C.cameras[roles.visio.id] || {}).m;
    const touche = (p, x, y) => zone.r ? Math.hypot(p.x - x, p.y - y) <= zone.r * k : Math.max(Math.abs(p.x - x), Math.abs(p.y - y)) <= zone.c * k / 2;
    const pos = mics ? (o.mic && o.mic.length === mics.qte ? o.mic : repartir(S, mics.qte, zone ? touche : () => false)).map(x => x.slice()) : [];
    const zones = [];
    if (o.vue !== 'camera') {
      if (zone) { pos.forEach(() => zones.push(add(zone.r ? 'circle' : 'rect', { class: 'mp-couvre', 'clip-path': `url(#${id})` }))); dans = p => pos.some(([x, y]) => touche(p, x * L, y * W)); }
      else if (barre) { add('circle', { class: 'mp-couvre', 'clip-path': `url(#${id})`, cx: 24, cy, r: barre * k }); dans = p => Math.hypot(p.x - 24, p.y - cy) <= barre * k; }
    }
    S.fond.forEach(([t, a]) => add(t, a));
    const sieges = S.places.map(p => add('rect', { class: 'mp-place', x: p.x - p.w / 2, y: p.y - p.h / 2, width: p.w, height: p.h, rx: 4 }));
    const image = roles.ecran || roles.projecteur;
    if (mini || image) { const c = mini ? 'mp-app' : cls(image), n = mini || !roles.ecran ? 1 : Math.min(4, roles.ecran.qte), h = W * .44, t = (h - (n - 1) * 10) / n; for (let i = 0; i < n; i++) add('path', { class: c + ' mp-ecran', d: `M${9 * u} ${cy - h / 2 + i * (t + 10)}v${t}`, 'stroke-width': 7 * u }); }
    if (!mini) {
      if (roles.projecteur) { const x = L * .19; add('path', { class: cls(roles.projecteur) + ' mp-faisceau', d: `M${x} ${cy}L14 ${cy - W * .22}M${x} ${cy}L14 ${cy + W * .22}` }); add('rect', { class: cls(roles.projecteur), x: x - 2, y: cy - 10, width: 26, height: 20, rx: 5 }); }
      if (roles.visio) add('rect', { class: cls(roles.visio), x: 19, y: cy - 26, width: 11, height: 52, rx: 5.5 });
      if (roles.micros && conf) { const n = roles.micros.qte, c = cls(roles.micros); for (let i = 0; i < n; i++) add('circle', { class: c, cx: L * .17, cy: cy + (i - (n - 1) / 2) * 30, r: 8 }); }
      if (roles.enceintes) { const n = roles.enceintes.qte, c = cls(roles.enceintes); for (let i = 0; i < n; i++) add('rect', { class: c, x: 18 + L * .72 * Math.floor(i / 2) / Math.max(1, Math.ceil(n / 2) - 1 || 1), y: i % 2 ? W - 30 : 10, width: 26, height: 20, rx: 5 }); }
      const baie = roles.switch || roles.dsp || roles.ampli;
      if (baie) { const x = L - 48, y = W - 46; add('rect', { class: cls(baie), x, y, width: 34, height: 34, rx: 5 }); add('path', { class: cls(baie), d: `M${x + 8} ${y + 11}h18M${x + 8} ${y + 17}h18M${x + 8} ${y + 23}h18` }); }
      const t = (x, y, text, rot) => g.push(svg('text', { class: 'mp-cote', x, y, transform: rot ? `rotate(90 ${x} ${y})` : null }, text));
      t(L / 2, W + 26, fmt(longueur) + ' m'); t(L + 16, W / 2, fmt(largeur) + ' m', true);
    }
    const s = svg('svg', { class: 'mp' + (mini ? ' mp--mini' : ''), viewBox: mini ? `-4 -4 ${L + 8} ${W + 8}` : `-3 -3 ${L + 34} ${W + 38}`, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' },
      mini ? null : svg('defs', {}, svg('clipPath', { id }, svg('rect', { x: 0, y: 0, width: L, height: W, rx: 8 }))), ...g);
    const compte = () => {
      if (dans) { const l = S.places.map(dans); sieges.forEach((n, i) => n.setAttribute('class', 'mp-place ' + (l[i] ? 'is-ok' : 'is-hors'))); bilan = { ok: l.filter(Boolean).length, total: l.length, vue: cam ? 'camera' : 'micros' }; }
      s.bilan = bilan; if (o.onBilan) o.onBilan(bilan);
    };
    /* Micros déplaçables : à la souris, au doigt ou avec les flèches. */
    pos.forEach((p, i) => {
      const n = svg('g', o.onMic ? { class: cls(mics) + ' mp-mic', tabindex: '0', role: 'button', 'aria-label': 'Micro ' + (i + 1) + ', à déplacer avec les flèches' } : { class: cls(mics) + ' mp-mic is-fixe' }, svg('rect', { x: -22, y: -22, width: 44, height: 44, class: 'mp-prise' }), svg('rect', { x: -11, y: -11, width: 22, height: 22, rx: 5 }));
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
    s.append(...dessus); compte();
    if (mini) s.setAttribute('aria-hidden', 'true');
    else { s.setAttribute('role', 'group'); s.setAttribute('aria-label', `Plan de la salle, ${fmt(longueur)} sur ${fmt(largeur)} mètres`); }
    return s;
  }
  let vue = 'micros';   // zone affichée, gardée d'une salle à l'autre
  /** Plan complet : choix de la zone, dessin, places couvertes, légende. lignes : matériel de la salle ; mic : positions choisies ; onMic(positions ou null). */
  function schema(D, m, longueur, largeur, lignes, { mic = null, onMic, neuf = 'À installer' } = {}) {
    const roles = {}, box = h('div', { class: 'mp-bloc' });
    for (const l of lignes) for (const f of l.roles) roles[f] = { qte: (roles[f] && !l.place ? roles[f].qte : 0) + l.qte, place: l.place, id: l.id || (roles[f] || {}).id };
    const C = D.couverture, conf = m.reponses.type === 'conf', aCam = [roles.camera, roles.visio].some(r => r && (C.cameras[r.id] || {}).a), aMic = !conf && ((roles.micros && C.micros[roles.micros.id]) || (!roles.micros && roles.visio && (C.cameras[roles.visio.id] || {}).m));
    const dessine = () => {
      const v = vue === 'camera' && aCam ? 'camera' : 'micros', dit = h('p', { class: 'mp-bilan', role: 'status' });
      const onBilan = b => {
        dit.className = 'mp-bilan' + (b && b.ok < b.total ? ' is-hors' : ''); dit.hidden = !b;
        if (!b) return;
        const reste = b.total - b.ok, verbe = b.vue === 'camera' ? 'dans le champ de la caméra' : 'à portée des micros';
        dit.textContent = (reste ? b.ok + ' places sur ' + b.total + ' ' + verbe + '. ' + (b.vue === 'camera' ? 'Reculer la table ou ajouter une caméra.' : roles.micros ? 'Déplacez les micros, ou ajoutez-en un.' : 'Ajouter des micros au plafond ou sur la table.') : 'Les ' + b.total + ' places sont ' + verbe + '.');
      };
      const s = plan(m, longueur, largeur, roles, false, { vue: v, couv: C, mic, onBilan, onMic: onMic && (p => { mic = p; onMic(p); retour.hidden = false; }) });
      const retour = h('button', { type: 'button', class: 'mp-retour', hidden: !(mic && roles.micros && mic.length === roles.micros.qte), onclick: () => { mic = null; onMic(null); dessine(); } }, 'Replacer automatiquement');
      box.replaceChildren(...[
        aCam && aMic ? h('div', { class: 'mp-vues', role: 'group', 'aria-label': 'Zone affichée' }, [['micros', 'Micros'], ['camera', 'Caméra']].map(([x, t]) => h('button', { type: 'button', 'aria-pressed': String(x === v), onclick: () => { vue = x; dessine(); box.querySelector('[aria-pressed="true"]').focus(); } }, t))) : null,
        s, dit,
        h('div', { class: 'mp-pied' }, h('p', { class: 'plan__key mod-key' }, lignes.some(l => l.place) ? h('span', { class: 'plan__old' }, 'Déjà en place') : null, h('span', { class: 'plan__new' }, neuf)), v === 'micros' && roles.micros && !conf && onMic ? [h('span', { class: 'mp-aide' }, 'Glissez un micro pour le déplacer.'), retour] : null)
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
  window.DIAGSAV_MODELES = { render, cartes, load, plan, schema, reglage, borne, fmt };
})();
