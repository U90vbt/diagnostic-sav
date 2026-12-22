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
  /** roles : { fonction → { qte, place } }. mini : vignette sans appareils ni cotes. */
  function plan(m, longueur, largeur, roles = {}, mini = false) {
    const k = Math.min(600 / longueur, 330 / largeur), L = longueur * k, W = largeur * k, u = mini ? 1.7 : 1, g = [];
    const cls = r => 'mp-app' + (r.place ? ' is-place' : '');
    const add = (tag, a) => g.push(svg(tag, a));
    const cx = L * .56, cy = W / 2;
    add('rect', { class: 'mp-mur', x: 0, y: 0, width: L, height: W, rx: 8 });
    if (m.plan === 'table') {
      const tl = Math.min(L * .58, Math.max(L * .34, m.places / 2 * 34)), tw = Math.min(W * .34, 84), par = Math.ceil(m.places / 2), s = Math.min(22, tl / par * .62);
      add('rect', { class: 'mp-table', x: cx - tl / 2, y: cy - tw / 2, width: tl, height: tw, rx: 12 });
      for (let i = 0; i < par; i++) for (const c of [-1, 1]) add('rect', { class: 'mp-place', x: cx - tl / 2 + tl * (i + .5) / par - s / 2, y: cy + c * (tw / 2 + 14) - 6, width: s, height: 12, rx: 5 });
    } else {
      const rangs = Math.max(2, Math.round(Math.sqrt(m.places * L / W / 1.7))), par = Math.ceil(m.places / rangs), x0 = L * .3, pas = (L * .94 - x0) / rangs, e = W * .8 / par, s = Math.min(e * .66, pas * .5, 20);
      for (let r = 0; r < rangs; r++) for (let i = 0; i < par; i++) if (r * par + i < m.places) add('rect', { class: 'mp-place', x: x0 + pas * r, y: W * .1 + e * i + (e - s) / 2, width: s * .62, height: s, rx: 3 });
    }
    const image = roles.ecran || roles.projecteur;
    if (mini || image) { const c = mini ? 'mp-app' : cls(image); add('path', { class: c + ' mp-ecran', d: `M${9 * u} ${cy - W * .22}v${W * .44}`, 'stroke-width': 7 * u }); }
    if (!mini) {
      if (roles.projecteur) { const x = Math.min(L * .42, L - 40); add('path', { class: cls(roles.projecteur) + ' mp-faisceau', d: `M${x} ${cy}L14 ${cy - W * .22}M${x} ${cy}L14 ${cy + W * .22}` }); add('rect', { class: cls(roles.projecteur), x: x - 2, y: cy - 10, width: 26, height: 20, rx: 5 }); }
      if (roles.visio) add('rect', { class: cls(roles.visio), x: 19, y: cy - 26, width: 11, height: 52, rx: 5.5 });
      if (roles.micros) {
        const n = roles.micros.qte, c = cls(roles.micros);
        if (m.plan === 'rangs' && m.reponses.type === 'conf') for (let i = 0; i < n; i++) add('circle', { class: c, cx: L * .17, cy: cy + (i - (n - 1) / 2) * 30, r: 8 });
        else for (let i = 0; i < n; i++) { const x = L * .2 + L * .74 * (i + .5) / n; add('circle', { class: c + ' mp-zone', cx: x, cy, r: Math.min(W * .42, L * .36 / n + 24) }); add('rect', { class: c, x: x - 11, y: cy - 11, width: 22, height: 22, rx: 5 }); }
      }
      if (roles.enceintes) { const n = roles.enceintes.qte, c = cls(roles.enceintes); for (let i = 0; i < n; i++) add('rect', { class: c, x: 18 + L * .72 * Math.floor(i / 2) / Math.max(1, Math.ceil(n / 2) - 1 || 1), y: i % 2 ? W - 30 : 10, width: 26, height: 20, rx: 5 }); }
      const baie = roles.switch || roles.dsp || roles.ampli;
      if (baie) { const x = L - 48, y = W - 46; add('rect', { class: cls(baie), x, y, width: 34, height: 34, rx: 5 }); add('path', { class: cls(baie), d: `M${x + 8} ${y + 11}h18M${x + 8} ${y + 17}h18M${x + 8} ${y + 23}h18` }); }
      const t = (x, y, text, rot) => g.push(svg('text', { class: 'mp-cote', x, y, transform: rot ? `rotate(90 ${x} ${y})` : null }, text));
      t(L / 2, W + 26, fmt(longueur) + ' m'); t(L + 16, W / 2, fmt(largeur) + ' m', true);
    }
    const s = svg('svg', { class: 'mp' + (mini ? ' mp--mini' : ''), viewBox: mini ? `-4 -4 ${L + 8} ${W + 8}` : `-3 -3 ${L + 34} ${W + 38}`, fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, ...g);
    if (mini) s.setAttribute('aria-hidden', 'true');
    else { s.setAttribute('role', 'img'); s.setAttribute('aria-label', `Plan de la salle, ${fmt(longueur)} sur ${fmt(largeur)} mètres`); }
    return s;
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
    const champ = (cle, label) => {
      const input = h('input', { class: 'mod-dim__n', type: 'number', inputmode: 'decimal', min: '2', max: String(m.max), step: '0.1', id: 'mod-' + cle, value: String(e[cle]), onchange: () => set(input.value) });
      const set = v => { e[cle] = borne(v, m.max); input.value = String(e[cle]); maj(); };
      return h('div', { class: 'mod-dim' }, h('label', { for: 'mod-' + cle }, label), h('div', { class: 'mod-dim__box' },
        h('button', { type: 'button', 'aria-label': label + ' : 50 cm de moins', onclick: () => set(e[cle] - .5) }, '−'), input, h('span', { 'aria-hidden': 'true' }, 'm'), h('button', { type: 'button', 'aria-label': label + ' : 50 cm de plus', onclick: () => set(e[cle] + .5) }, '+')));
    };
    async function maj() {
      const n = ++tour;
      history.replaceState(null, '', adresse(m, e));
      const garde = choix.filter(x => e.deja.includes(x.id)), couvre = garde.flatMap(x => x.couvre), pouces = await A.diagonale(Object.assign({ longueur: e.longueur, largeur: e.largeur }, m.reponses));
      const r = await A.proposer(Object.assign({ longueur: e.longueur, largeur: e.largeur, type_affichage: pouces > (m.ecran_max || D.ecran_max) ? 'projecteur' : 'ecran' }, m.reponses), couvre);
      const x = await P.modele(r.dossier, r.hash, m.titre, garde);
      if (n !== tour) return;   // une saisie plus récente est en cours
      const roles = {};
      for (const l of x.lignes) for (const f of l.roles) roles[f] = { qte: (roles[f] && !l.place ? roles[f].qte : 0) + l.qte, place: l.place };
      dessin.replaceChildren(plan(m, e.longueur, e.largeur, roles), h('p', { class: 'plan__key mod-key' }, garde.length ? h('span', { class: 'plan__old' }, 'Déjà en place') : null, h('span', { class: 'plan__new' }, 'À installer')));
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
        h('div', { class: 'mod-go' }, h('button', { type: 'button', class: 'btn btn--primary', onclick: () => P.garderModele(x.projet) }, 'Créer ce projet'), h('a', { class: 'btn', href: r.hash + '&modele=' + m.id + (e.deja.length ? '&deja=' + e.deja.join(',') : '') }, 'Régler en détail'))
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
  window.DIAGSAV_MODELES = { render, cartes };
})();
