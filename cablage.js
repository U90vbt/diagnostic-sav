/* Assistant AV — schéma de câblage d'un projet : appareils, switch et liaisons.
   Le schéma se lit de gauche à droite : appareils branchés au seul réseau, switch, puis ce qui en dépend, câble après câble.
   Chargé à la demande par projets.js (onglet Câblage). */
(() => {
  'use strict';
  const A = window.DIAGSAV, { h } = A, NS = 'http://www.w3.org/2000/svg';
  const norm = s => String(s || '').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
  /* Nature d'un câble, d'après son nom ; le premier qui correspond l'emporte. */
  const TYPES = [['image', 'Image', /hdmi|hdbaset|display ?port|\bdp\b|sdi|vga|dvi/], ['usb', 'USB', /usb/], ['reseau', 'Réseau', /rj45|cat ?\d|ethernet|reseau|lan|dante|avb|fibre|sfp|vch|codec|poe|mtouch|switch/], ['audio', 'Audio', /audio|xlr|jack|haut-parleur|enceinte|\bhp\b|ligne|speakon/], ['autre', 'Autre', /./]];
  const typeDe = t => (TYPES.find(x => x[2].test(norm(t))) || TYPES[4])[0];
  const PAS = 32, LANE = 13;   // écart entre deux câbles sur un appareil, entre deux montées

  /** Nom court d'un câble, pour le schéma ; le nom complet reste au survol et dans le détail. */
  const court = t => t.replace(/ \((sans PoE|câble du kit|[^)]*salles)\)/, '').replace(/^Réseau (PoE)/, '$1').replace(/ direct$/, '').replace(/^Câble haut-parleur$/, 'Haut-parleur');
  /** Appareils et liens. rangee(nom) : ligne du matériel ; stats : occupation de chaque switch. */
  function graphe(p, rangee, stats, mural) {
    const N = new Map(), liens = [];
    const noeud = (nom, plus) => { const k = norm(nom); if (!N.has(k)) N.set(k, { k, nom: String(nom).trim(), r: rangee(nom), liens: [] }); return Object.assign(N.get(k), plus); };
    const relie = (a, b, x) => { if (a === b) return; const l = Object.assign({ a, b }, x); liens.push(l); a.liens.push(l); b.liens.push(l); };
    p.switchs.forEach((s, i) => { if (s.nom.trim()) noeud(s.nom, { sw: stats[i] || {} }); });
    const premier = p.switchs.find(s => s.nom.trim());
    for (const r of p.ports) {
      if (!r.materiel.trim() || /^(libre|reserve)/.test(norm(r.materiel))) continue;
      const s = r.sw.trim() || premier ? noeud(r.sw.trim() || premier.nom) : mural ? noeud('Prise réseau murale') : noeud('Switch à choisir', { absent: true });
      if (!s.sw && !mural) s.sw = {};
      relie(s, noeud(r.materiel), { type: 'reseau', texte: [r.port, /^(non|)$/i.test(r.poe.trim()) ? '' : /poe/i.test(r.poe) ? r.poe : 'PoE'].filter(Boolean).join(' · ') || 'Réseau', kind: 'ports', row: r });
    }
    for (const l of p.liaisons) if (l.de.trim() && l.vers.trim()) relie(noeud(l.de), noeud(l.vers), { type: typeDe(l.cable), texte: court(l.cable.trim()) || 'Câble à préciser', long: l.cable.trim(), kind: 'liaisons', row: l });
    return { noeuds: [...N.values()], liens };
  }
  /** Colonne de chaque appareil : distance au switch ; un appareil relié au seul switch passe à sa gauche. */
  function colonnes(noeuds) {
    const parcours = (dep, c0) => { const file = dep.slice(); dep.forEach(n => { n.c = c0; }); while (file.length) { const n = file.shift(); for (const l of n.liens) { const o = l.a === n ? l.b : l.a; if (o.c == null) { o.c = n.c + 1; file.push(o); } } } };
    const sws = noeuds.filter(n => n.sw);
    if (sws.length) parcours(sws, 1);
    else {   // sans switch : dans le sens du signal, si chaque câble avance d'une seule colonne
      noeuds.forEach(n => { n.c = 0; });
      const L = [...new Set(noeuds.flatMap(n => n.liens))];
      for (let t = 0; t < noeuds.length; t++) for (const l of L) l.b.c = Math.max(l.b.c, l.a.c + 1);
      for (const n of noeuds) if (!n.liens.some(l => l.b === n)) n.c = Math.min(...n.liens.map(l => l.b.c)) - 1;
      if (L.some(l => l.b.c - l.a.c !== 1)) noeuds.forEach(n => { n.c = null; });
    }
    for (const n of noeuds.slice().sort((a, b) => b.liens.length - a.liens.length)) if (n.c == null) parcours([n], sws.length ? 2 : 1);
    for (const n of noeuds) if (n.c === 2 && !n.sw && n.liens.every(l => (l.a === n ? l.b : l.a).sw)) n.c = 0;
    // sans rien d'autre à droite du switch, la moitié des appareils y passe
    const g = noeuds.filter(n => n.c === 0); if (g.length > 3 && !noeuds.some(n => n.c > 1)) g.slice(Math.ceil(g.length / 2)).forEach(n => { n.c = 2; });
    const C = []; for (const n of noeuds) (C[n.c] = C[n.c] || []).push(n);
    const cols = C.filter(Boolean); cols.forEach((l, i) => l.forEach(n => { n.c = i; }));
    // ordre : chacun en face de ce à quoi il est relié
    const rangs = () => cols.forEach(l => l.forEach((n, i) => { n.o = (i + .5) / l.length; })); rangs();
    for (let t = 0; t < 6; t++) { for (const l of t % 2 ? cols.slice().reverse() : cols) { l.forEach(n => { const v = n.liens.map(x => x.a === n ? x.b : x.a).filter(o => o.c !== n.c); n.w = v.length ? v.reduce((s, o) => s + o.o, 0) / v.length : n.o; }); l.sort((a, b) => a.w - b.w); } rangs(); }
    // puis on échange deux voisins chaque fois que cela évite des croisements
    const traits = noeuds.flatMap(n => n.liens.filter(l => l.a === n && Math.abs(l.a.c - l.b.c) === 1).map(l => l.a.c < l.b.c ? [l.a, l.b] : [l.b, l.a]));
    const croise = () => { const at = n => cols[n.c].indexOf(n); let t = 0; traits.forEach(([a, b], i) => { for (const [c, d] of traits.slice(i + 1)) if (a.c === c.c && (at(a) - at(c)) * (at(b) - at(d)) < 0) t++; }); return t; };
    for (let t = 0, n = croise(), mieux = true; mieux && n && t < 5; t++) { mieux = false; for (const l of cols) for (let i = 0; i + 1 < l.length; i++) { [l[i], l[i + 1]] = [l[i + 1], l[i]]; const m = croise(); if (m < n) { n = m; mieux = true; } else [l[i], l[i + 1]] = [l[i + 1], l[i]]; } }
    return cols;
  }

  /** Façade d'un switch : un carré par port, allumé s'il est pris, et la jauge du budget PoE. */
  function facade(s) {
    const n = Math.min(s.ports, 56);
    return h('span', { class: 'cb-f', 'aria-hidden': 'true' }, h('span', { class: 'cb-f__p', style: '--n:' + Math.min(12, Math.max(4, Math.ceil(n / Math.max(1, Math.ceil(n / 12))))) }, Array.from({ length: n }, (_, i) => h('i', { class: i < s.used ? 'is-pris' : null }))),
      s.budget && s.watts ? h('span', { class: 'cb-f__j' + (s.watts > s.budget ? ' is-trop' : '') }, h('i', { style: 'width:' + Math.min(100, Math.round(100 * s.watts / s.budget)) + '%' })) : null);
  }
  /** Téléphone : les mêmes câbles, l'un sous l'autre, en entier. */
  function parcours(liens, o) {
    const bout = n => h(n.r ? 'button' : 'span', { type: n.r ? 'button' : null, class: 'cb-v__n', onclick: n.r ? () => o.fiche(n) : null }, o.tuile(n), h('span', null, (n.r && n.r.qte > 1 && !n.sw ? n.r.qte + ' × ' : '') + n.nom));
    return h('ul', { class: 'cb-v' }, liens.slice().sort((a, b) => a.type.localeCompare(b.type)).map(l => h('li', { class: 'cb-v__l cb-l--' + l.type }, bout(l.a), h('button', { type: 'button', class: 'cb-v__c', 'aria-label': 'Modifier : ' + (l.long || l.texte), onclick: () => o.ouvrir(l.kind, l.row) }, l.long || l.texte), bout(l.b))));
  }
  /** o : { rangee, stats, tuile(noeud), detail(noeud), ouvrir(kind, row), fiche(noeud), seuls: [noms] } → élément, ou null s'il n'y a rien à relier. */
  function schema(p, o) {
    const { noeuds, liens } = graphe(p, o.rangee, o.stats, o.mural);
    if (!liens.length) return null;
    /* Appareils sans aucun lien entre eux : dessinés en ensembles séparés, l'un sous l'autre. */
    const vu = new Set(), blocs = [];
    for (const n of noeuds.slice().sort((a, b) => !!b.sw - !!a.sw || b.liens.length - a.liens.length)) {
      if (vu.has(n) || (!n.liens.length && !n.sw)) continue;
      const l = [n]; vu.add(n); for (const x of l) for (const z of x.liens) for (const y of [z.a, z.b]) if (!vu.has(y)) { vu.add(y); l.push(y); }
      blocs.push({ cols: colonnes(l), liens: liens.filter(z => l.includes(z.a)) });
    }
    const dessines = noeuds.filter(n => vu.has(n)), svg = document.createElementNS(NS, 'svg'), toile = h('div', { class: 'cb-toile' }, svg), cadre = h('div', { class: 'cb-cadre', tabindex: '0', role: 'group', 'aria-label': 'Schéma de câblage' }, toile);
    svg.setAttribute('aria-hidden', 'true');
    for (const n of dessines) {
      const c = o.capacite(n), txt = h('span', { class: 'cb-n__t' }, h('b', null, (n.r && n.r.qte > 1 && !n.sw ? n.r.qte + ' × ' : '') + n.nom), h('small', null, n.absent ? 'Il en faut un' : !n.liens.length ? 'Non relié' : o.detail(n)));
      n.el = h(n.r ? 'button' : 'div', { type: n.r ? 'button' : null, class: 'cb-n' + (n.sw ? ' cb-n--sw' : '') + (n.r && n.r.place ? ' is-place' : '') + (n.absent || !n.liens.length ? ' is-absent' : ''), onclick: n.r ? () => o.fiche(n) : null }, o.tuile(n), txt, n.sw && !n.absent && n.sw.ports ? facade(n.sw) : null, c ? h('span', { class: 'cb-n__c' }, c) : null);
      if (!n.sw) n.el.title = o.detail(n);
      toile.append(n.el);
    }
    for (const l of liens) {
      const p1 = cls => { const x = document.createElementNS(NS, 'path'); x.setAttribute('class', cls); svg.append(x); return x; };
      l.gaine = p1('cb-g'); l.path = p1('cb-l cb-l--' + l.type); l.zone = p1('cb-z'); l.flux = p1('cb-i'); l.flux.setAttribute('pathLength', '100'); l.prises = [0, 1].map(() => { const r = document.createElementNS(NS, 'rect'); r.setAttribute('class', 'cb-p cb-l--' + l.type); r.setAttribute('width', 8); r.setAttribute('height', 10); r.setAttribute('rx', 2); svg.append(r); return r; });
      l.trace = (d, a, b) => { for (const x of [l.gaine, l.path, l.zone, l.flux]) x.setAttribute('d', d); [a, b].forEach(([x, y], i) => { l.prises[i].setAttribute('x', x); l.prises[i].setAttribute('y', y - 5); }); };
      l.el = h('button', { type: 'button', class: 'cb-e', title: l.long || l.texte, 'aria-label': 'Modifier : ' + l.a.nom + ' vers ' + l.b.nom + ', ' + (l.long || l.texte), onclick: () => o.ouvrir(l.kind, l.row) }, h('span', null, l.texte));
      toile.append(l.el);
      const vif = on => { for (const x of [l.path, l.flux, l.el, l.a.el, l.b.el]) x.classList.toggle('is-vif', on); };
      for (const [e, v] of [['pointerenter', true], ['pointerleave', false], ['focus', true], ['blur', false]]) l.el.addEventListener(e, () => vif(v));
      l.zone.addEventListener('pointerenter', () => vif(true)); l.zone.addEventListener('pointerleave', () => vif(false)); l.zone.addEventListener('click', () => l.el.click());
    }
    function place() {
      const dispo = cadre.clientWidth - 48; if (dispo <= 0) return;
      // couloirs : montées des câbles, puis place pour leurs noms
      for (const B of blocs) B.couloir = B.cols.map((_, c) => { const l = B.liens.filter(x => Math.min(x.a.c, x.b.c) === c), entre = l.filter(x => x.a.c !== x.b.c), boucle = l.filter(x => x.a.c === x.b.c); return { entre, boucle, noms: boucle.length ? Math.max(...boucle.map(x => x.el.firstChild.offsetWidth)) + 4 : 0, w: l.length ? 34 + l.length * LANE + (boucle.length ? Math.max(...boucle.map(x => x.el.firstChild.offsetWidth)) + 4 : 0) + (entre.length ? Math.max(...entre.map(x => x.el.firstChild.offsetWidth + 16)) : 0) : c === B.cols.length - 1 ? 0 : 24 }; });
      const nw = Math.max(134, Math.min(230, ...blocs.map(B => Math.floor((dispo - B.couloir.reduce((s, x) => s + x.w, 0)) / B.cols.length))));
      toile.classList.toggle('is-serre', nw < 175);
      let large = 0, y0 = 0;
      for (const B of blocs) { const [l, h] = bloc(B, nw, y0); large = Math.max(large, l); y0 += h + 36; }
      const haut = y0 - 36, deborde = large > dispo + 1;
      toile.style.width = large + 'px'; toile.style.height = haut + 'px'; svg.setAttribute('width', large); svg.setAttribute('height', haut);
      cadre.classList.toggle('is-large', deborde); aide.hidden = !deborde;
    }
    /** Un ensemble d'appareils reliés, posé à la hauteur dy → [largeur, hauteur]. */
    function bloc({ cols, couloir }, nw, dy) {
      let x = 0; cols.forEach((l, c) => { l.x = x; x += nw + couloir[c].w; });
      const tous = cols.flat();
      for (const n of tous) {
        n.el.style.width = nw + 'px'; n.el.style.height = '';
        const autre = l => l.a === n ? l.b : l.a;
        n.G = n.liens.filter(l => autre(l).c < n.c); n.D = n.liens.filter(l => autre(l).c >= n.c);
        n.h = Math.max(n.el.offsetHeight, Math.max(n.G.length, n.D.length) * PAS + 10);
      }
      const H = cols.map(l => l.reduce((s, n) => s + n.h + 22, -22)), haut = Math.max(...H);
      cols.forEach((l, c) => { let y = dy + (haut - H[c]) / 2; for (const n of l) { n.y = y; y += n.h + 22; } });
      for (const n of tous) {
        n.el.style.height = n.h + 'px'; n.el.style.transform = `translate(${cols[n.c].x}px, ${n.y}px)`;
        for (const cote of ['G', 'D']) { const l = n[cote], y = z => { const q = z.a === n ? z.b : z.a; return q.y + q.h / 2; }; l.sort((a, b) => y(a) - y(b)); l.forEach((z, i) => { z[z.a === n ? 'ya' : 'yb'] = n.y + n.h / 2 + (i - (l.length - 1) / 2) * PAS; }); }
      }
      couloir.forEach(({ entre, boucle, noms }, c) => {
        const x0 = cols[c].x + nw, x1 = cols[c + 1] ? cols[c + 1].x : 0, sw = cols[c + 1] && cols[c + 1].some(n => n.sw) && !cols[c].some(n => n.sw);   // vers le switch : les noms restent près des appareils
        const bouts = l => l.a.c === c ? [l.ya, l.yb] : [l.yb, l.ya];
        // montées : celles qui descendent et celles qui montent se rangent sans se croiser
        const bas = entre.filter(l => bouts(l)[1] > bouts(l)[0]).sort((a, b) => bouts(b)[0] - bouts(a)[0]), up = entre.filter(l => bouts(l)[1] <= bouts(l)[0]).sort((a, b) => bouts(a)[0] - bouts(b)[0]), tri = bas.concat(up);
        // deux câbles à la même hauteur dans le couloir se confondraient : l'un des deux se décale
        for (const l of tri) for (const z of tri) if (l !== z && Math.abs(bouts(l)[1] - bouts(z)[0]) < 5 && Math.abs(bouts(l)[1] - bouts(l)[0]) > 5) l[l.a.c === c ? 'yb' : 'ya'] += 9;
        tri.forEach((l, i) => {
          const [y0, y1] = bouts(l), m = sw ? x1 - 22 - (tri.length - 1 - i) * LANE : x0 + 22 + boucle.length * LANE + noms + i * LANE, r = Math.min(12, Math.abs(y1 - y0) / 2), s = Math.sign(y1 - y0);
          l.trace(r < 1 ? `M${x0} ${y0}H${x1}` : `M${x0} ${y0}H${m - r}Q${m} ${y0} ${m} ${y0 + s * r}V${y1 - s * r}Q${m} ${y1} ${m + r} ${y1}H${x1}`, [x0, y0], [x1 - 8, y1]);
          const w = l.el.offsetWidth; l.el.style.transform = `translate(${sw ? x0 + 12 : x1 - w - 12}px, ${(sw ? y0 : y1) - l.el.offsetHeight + 1}px)`;
        });
        const poses = tri.map(l => (sw ? bouts(l)[0] : bouts(l)[1])), ecart = l => Math.abs(l.ya - l.yb);
        boucle.sort((a, b) => ecart(a) - ecart(b)).forEach((l, i) => {
          const m = x0 + 20 + i * LANE, [y0, y1] = [l.ya, l.yb].sort((a, b) => a - b);
          l.trace(`M${x0} ${y0}H${m - 6}Q${m} ${y0} ${m} ${y0 + 6}V${y1 - 6}Q${m} ${y1} ${m - 6} ${y1}H${x0}`, [x0, y0], [x0, y1]);
          // nom : sur la montée, à l'endroit le plus dégagé
          let best = (y0 + y1) / 2, loin = -1;
          for (let y = y0 + 12; y <= y1 - 12; y += 4) { const d = Math.min(40, ...poses.map(z => Math.abs(z - y))); if (d > loin || (d === loin && Math.abs(y - (y0 + y1) / 2) < Math.abs(best - (y0 + y1) / 2))) { loin = d; best = y; } }
          poses.push(best); l.el.classList.add('cb-e--boucle'); l.el.style.transform = `translate(${x0 + 14 + (boucle.length - 1) * LANE + 10}px, ${best - l.el.offsetHeight / 2}px)`;
        });
      });
      return [x, haut];
    }
    const vus = TYPES.filter(t => liens.some(l => l.type === t[0])), aide = h('span', { class: 'cb-aide', hidden: true }, 'Faites défiler vers la droite pour voir la suite.');
    new ResizeObserver(place).observe(cadre);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place);
    const cb = h('div', { class: 'cb' }, parcours(liens, o), cadre,
      h('div', { class: 'cb-pied' }, h('ul', { class: 'cb-cle' }, vus.map(t => h('li', { class: 'cb-cle--' + t[0] }, t[1]))), h('span', { class: 'cb-aide' }, matchMedia('(pointer: coarse)').matches ? 'Touchez un câble pour le modifier.' : 'Cliquez sur un câble pour le modifier.'), aide),
      o.seuls.length ? h('p', { class: 'cb-seuls' }, h('b', null, 'Pas encore reliés : '), o.seuls.join(', ')) : null);
    cb.place = place; cb.classList.add('is-neuf'); setTimeout(() => cb.classList.remove('is-neuf'), 2600);   // une impulsion à l'ouverture
    return cb;
  }
  /** Le même schéma pour le PDF (doc.figure) : boîtes, câbles et légende ; null s'il n'y a rien à relier. */
  function figure(p, o) {
    const el = schema(p, o); if (!el) return null;
    const boite = h('div', { class: 'cb-papier', 'aria-hidden': 'true' }, el); document.body.append(boite);
    try {
      el.place();
      const T = el.querySelector('.cb-toile'), R = T.getBoundingClientRect(), rel = n => { const b = n.getBoundingClientRect(); return { x: b.left - R.left, y: b.top - R.top, w: b.width, h: b.height }; };
      const coul = { image: '#33424c', reseau: '#1c71a5', audio: '#18754a', usb: '#95600a', autre: '#5b6871' }, coupe = (t, w, s) => { let x = t; while (x.length > 3 && x.length * s * .55 > w) x = x.slice(0, -1); return x === t ? t : x.trim() + '…'; };
      /** Nom sur deux lignes au plus. */
      const deux = (t, w) => { const mots = t.split(' '), l = ['']; for (const m of mots) { const s = (l[l.length - 1] + ' ' + m).trim(); if (s.length * 12 * .56 <= w || !l[l.length - 1] || l.length === 2) l[l.length - 1] = s; else l.push(m); } return l.map(x => coupe(x, w, 12)); };
      const nature = z => [...z.classList].find(k => /^cb-l--/.test(k)).slice(6);
      const paths = [...T.querySelectorAll('path.cb-l')].map(z => {
        const pts = []; let x = 0, y = 0;
        for (const c of z.getAttribute('d').match(/[MHVQ][^MHVQ]*/g)) { const v = c.slice(1).trim().split(/[ ,]+/).map(Number); if (c[0] === 'M') [x, y] = v; else if (c[0] === 'H') x = v[0]; else if (c[0] === 'V') y = v[0]; else { pts.push([v[0], v[1]]); [x, y] = [v[2], v[3]]; } pts.push([x, y]); }
        return { pts, color: coul[nature(z)] };
      });
      const boxes = [...T.querySelectorAll('.cb-n')].map(n => { const b = rel(n); return Object.assign(b, { lignes: deux(n.querySelector('b').textContent, b.w - 20), sub: n.querySelector('.cb-n__c') ? coupe(n.querySelector('.cb-n__c').textContent, b.w - 18, 10.5) : '' }); });
      const textes = [...T.querySelectorAll('.cb-e span')].map(n => Object.assign(rel(n), { text: n.textContent })), H = T.offsetHeight;
      return { W: Math.max(T.offsetWidth, 620), H: H + 44, zones: [], boxes, paths, textes, legend: [...new Set([...T.querySelectorAll('path.cb-l')].map(nature))].map((k, i) => ({ x: i * 110, y: H + 30, color: coul[k], label: TYPES.find(t => t[0] === k)[1] })) };
    } finally { boite.remove(); }
  }
  window.DIAGSAV_CABLAGE = { schema, figure, typeDe };
})();
