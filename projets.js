/* =========================================================================
   Assistant AV — onglet « Projets » (chargé à la demande par app.js)
   Un dossier suit la méthode de travail : besoin, choix, matériel, câblage,
   réserves et risques, contrôle de cohérence, dossier à remettre.
   Les projets restent sur l'appareil (localStorage) et se sauvegardent en fichier.
   ========================================================================= */
(function () {
  'use strict';

  const A = window.DIAGSAV, E = window.DIAGSAV_PROJETS_ENGINE, F = window.DIAGSAV_FICHIERS;
  const { h, toast, navigate } = A;
  const KEY = 'diagsav.projets.v1';
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false));
  const today = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
  const fmtDate = iso => /^\d{4}-\d{2}-\d{2}/.test(iso || '') ? iso.slice(0, 10).split('-').reverse().join('/') : '';
  let regles = [];   // incompatibilités connues (data/projets.json)
  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);

  /* ---------- stockage ---------- */
  function all() {
    try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.map(x => { try { return E.clean(x); } catch { return null; } }).filter(Boolean) : []; } catch {
      // contenu illisible : gardé de côté, jamais écrasé
      try { const brut = localStorage.getItem(KEY); if (brut) { localStorage.setItem(KEY + '.illisible', brut); localStorage.removeItem(KEY); toast('Projets enregistrés illisibles : ils ont été mis de côté'); } } catch { /* stockage indisponible */ }
      return [];
    }
  }
  function write(list) {
    try { localStorage.setItem(KEY, JSON.stringify(list)); return true; }
    catch { toast('Enregistrement impossible : téléchargez une sauvegarde'); return false; }
  }
  function save(p, touch = true) {
    if (touch) p.maj = new Date().toISOString();
    const list = all().filter(x => x.id !== p.id);
    return write([p, ...list]);
  }
  const href = (p, tab) => '#/projets/' + p.id + (tab ? '/' + tab : '');
  const slug = t => A.normalize(t).replace(/[ .]+/g, '-') || 'projet';

  /* ---------- contrôle ---------- */
  function counts(p) {
    const list = E.check(p, today(), regles, fit(p)).concat(vigilance(p).map(t => ({ niveau: 'alerte', onglet: 'materiel', texte: t, point: true }))).concat(ecranCourt(p), deuxImages(p), ecartDemande(p)).concat(usagesManquants(p).map(u => ({ niveau: 'alerte', onglet: 'materiel', texte: '« ' + u.label + ' » est demandé, mais aucun appareil ne le permet.' })));
    return { list, e: list.filter(x => x.niveau === 'erreur').length, a: list.filter(x => x.niveau === 'alerte').length, vide: !p.materiel.length };
  }
  function status(c) {
    if (c.e) return { cls: 'bad', text: plural(c.e, 'point à corriger', 'points à corriger') + (c.a ? ', ' + c.a + ' à vérifier' : '') };
    if (c.a) return { cls: 'warn', text: plural(c.a, 'point à vérifier', 'points à vérifier') };
    return c.vide ? { cls: 'vide', text: '' } : { cls: 'ok', text: 'Dossier cohérent' };
  }

  /* ---------- liste des projets ---------- */
  /** Étapes d'un projet : [identifiant, nom, faite]. */
  function etapes(p, s) {
    const l = [['besoin', 'Besoin', !!p.brief.trim() || p.besoins.length > 0 || !!p.reco || !!p.piece], ['materiel', 'Matériel', p.materiel.some(r => !E.existant(r))], ['cablage', 'Câblage', p.ports.length + p.liaisons.length > 0 && !counts(p).list.some(x => x.onglet === 'cablage' && x.niveau === 'erreur')], ['dossier', 'Dossier', s.cls === 'ok' && p.materiel.length > 0]];
    return l;
  }
  function card(p) {
    const s = status(counts(p)), l = etapes(p, s), n = p.materiel.reduce((t, r) => t + (r.inclus ? 0 : E.qty(r)), 0);
    const fait = l.filter(x => x[2]).length, suite = l.find(x => !x[2]);
    return h('li', { class: 'pj-pitem' }, h('a', { class: 'pj-pcard', href: href(p, suite ? suite[0] : 'dossier') },
      h('h3', { class: 'pj-pcard__name' }, p.nom || 'Sans nom'),
      h('p', { class: 'pj-pcard__meta' }, [p.client, n ? plural(n, 'appareil', 'appareils') : '', p.echeance ? 'fin le ' + fmtDate(p.echeance) : ''].filter(Boolean).join(', ') || 'Pas encore de matériel'),
      h('p', { class: 'pj-pcard__now' }, h('strong', null, fait === l.length ? 'Prêt à remettre' : fait + ' étape' + (fait > 1 ? 's' : '') + ' sur ' + l.length), suite ? h('span', null, 'Prochaine : ' + suite[1]) : null),
      h('span', { class: 'pj-pcard__steps', 'aria-hidden': 'true' }, l.map((x, k) => h('span', { class: x[2] ? 'is-done' : x === suite ? 'is-now' : null }, h('i', null, x[2] ? '✓' : String(k + 1)), h('b', null, x[1])))),
      s.text ? h('p', { class: 'pj-state pj-state--' + s.cls }, s.text) : null));
  }
  /** Efface les pièces jointes des projets qui n'existent plus. ids : seulement ceux-là. */
  async function menage(ids) {
    try { const l = all(), la = new Set(l.map(x => x.id)); if (localStorage.getItem(KEY + '.illisible') || JSON.parse(localStorage.getItem(KEY) || '[]').length !== l.length) return;   // un projet illisible a peut-être encore ses fichiers
      for (const id of ids || await F.projets()) if (!la.has(id)) await F.clear(id); } catch (err) { console.warn('[Assistant AV] pièces jointes :', err); }
  }
  /** Suppression, avec quelques secondes pour revenir en arrière ; les pièces jointes ne partent qu'ensuite. */
  function effacer(ids, apres) {
    const partis = all().filter(x => ids.includes(x.id));
    if (!write(all().filter(x => !ids.includes(x.id)))) return;
    barre(partis.length === 1 ? 'Projet « ' + short(partis[0].nom || 'Sans nom', 40) + ' » supprimé' : plural(partis.length, 'projet supprimé', 'projets supprimés'), '', () => { write([...partis, ...all().filter(x => !ids.includes(x.id))]); apres(); }, () => menage(ids));
  }
  /** Un seul bouton pour un, plusieurs ou tous les projets : on coche, on supprime. Promesse : true si des projets sont partis. */
  function supprimerProjets() {
    return new Promise(done => {
      const list = all().sort((a, b) => b.maj.localeCompare(a.maj)), d = dialog('pj-confirm pj-effacer', 'Supprimer des projets'); let ok = false;
      const no = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => d.close() }, 'Annuler');
      const box = (label, sub, checked) => { const input = h('input', { type: 'checkbox', checked, onchange: e => change(e.target) }); return { input, el: h('label', { class: 'pj-effacer__l' }, input, h('span', null, h('span', { class: 'pj-effacer__n' }, label), sub ? h('span', { class: 'pj-effacer__s' }, sub) : null)) }; };
      const rows = list.map(p => { const n = p.materiel.reduce((t, r) => t + (r.inclus ? 0 : E.qty(r)), 0); return box(p.nom || 'Sans nom', [p.client, n ? plural(n, 'appareil', 'appareils') : 'Pas encore de matériel'].filter(Boolean).join(', '), list.length === 1); });
      const tous = list.length > 1 ? box('Tous les projets', '', false) : null;
      const pris = () => list.filter((p, i) => rows[i].input.checked).map(p => p.id);
      const go = h('button', { type: 'button', class: 'btn btn--danger', onclick: () => { const ids = pris(); ok = true; d.close(); effacer(ids, () => dispatchEvent(new HashChangeEvent('hashchange'))); } });
      const change = x => {
        if (tous && x === tous.input) rows.forEach(y => { y.input.checked = x.checked; });
        const k = pris().length; go.disabled = !k; go.textContent = k > 1 ? 'Supprimer ' + k + ' projets' : 'Supprimer';
        if (tous) { tous.input.checked = k === list.length; tous.input.indeterminate = k > 0 && k < list.length; }
      };
      fill(d, h('div', { class: 'pj-confirm__in' }, h('h2', { class: 'pj-confirm__title' }, 'Supprimer des projets'), h('p', { class: 'pj-confirm__text' }, 'Cochez ceux à supprimer de cet appareil.'),
        h('div', { class: 'pj-effacer__list', role: 'group', 'aria-label': 'Projets à supprimer' }, tous ? tous.el : null, rows.map(x => x.el)), h('div', { class: 'pj-confirm__foot' }, no, go)));
      change(null); d.addEventListener('close', () => done(ok)); d.showModal(); (tous || rows[0]).input.focus();
    });
  }
  /** Création d'un projet : nom, salle nouvelle ou déjà équipée. Le même formulaire sert à l'accueil et dans la liste. */
  function nouveau() {
    const name = h('input', { class: 'pj-create__name', id: 'pj-new', autocomplete: 'off', required: true, placeholder: 'Nom du projet' });
    return h('form', { class: 'pj-create', onsubmit: e => {
      e.preventDefault();
      const p = E.create({ nom: name.value.trim(), salle: new FormData(e.target).get('salle') });
      if (p.nom && save(p)) navigate(href(p, 'besoin'));
    } },
      h('label', { class: 'visually-hidden', for: 'pj-new' }, 'Nom du projet'),
      h('fieldset', { class: 'pj-salle' }, h('legend', { class: 'visually-hidden' }, 'La salle est-elle déjà équipée ?'), [['', 'Nouvelle salle'], ['existante', 'Salle déjà équipée']].map(([v, l]) => h('label', { class: 'pj-salle__item' },
        h('input', { type: 'radio', name: 'salle', value: v, checked: !v }), h('span', { class: 'pj-salle__card' }, l)))),
      h('div', { class: 'pj-create__row' }, name, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Créer')));
  }

  async function pageList(root) {
    A.renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Projets' }]);
    const list = all();
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', id: 'pj-file', tabindex: '-1', 'aria-label': 'Ouvrir une sauvegarde', onchange: e => importFile(e.target) });
    fill(root,
      h('h1', { class: 'pj-title pj-title--list', tabindex: '-1' }, 'Projets'),
      nouveau(),
      list.length ? [h('div', { class: 'pj-list__head' }, h('h2', { class: 'pp-h2' }, plural(list.length, 'projet', 'projets')), h('button', { type: 'button', class: 'btn btn--small', onclick: async () => { if (await supprimerProjets()) pageList(root); } }, 'Supprimer des projets')),
        h('ul', { class: 'pj-cardlist' }, list.map(card))] : null,
      h('p', { class: 'pp-note pj-foot' }, 'Projets enregistrés dans ce navigateur uniquement. ',
        h('button', { type: 'button', class: 'footer__link', onclick: () => file.click() }, 'Ouvrir une sauvegarde'), file));
  }

  async function importFile(input) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    try {
      const raw = JSON.parse(await f.text()), p = E.clean(raw);
      const old = all().find(x => x.id === p.id);
      if (old && !await askUser('« ' + old.nom + ' » existe déjà sur cet appareil. La sauvegarde prendra sa place.', 'Remplacer', { title: 'Remplacer ce projet ?', danger: true })) return;
      if (!save(p, false)) return;
      let ok = true;
      if (Array.isArray(raw.fichiers)) try { await F.unpack(p.id, raw.fichiers); } catch { ok = false; }
      toast(ok ? 'Projet ouvert' : 'Projet ouvert, sans ses pièces jointes'); navigate(href(p));
    } catch (err) { toast('Fichier illisible : ' + err.message); }
  }

  /* ---------- menu de recherche ---------- */
  let sources = {};      // listes proposées : produits du catalogue, matériel du projet…
  let synonyms = {};
  /** Champ libre avec propositions filtrées à chaque frappe (souris, doigt ou clavier). */
  function combo(id, f, value, onText, onPick) {
    const listId = id + '-l';
    const list = h('ul', { class: 'pj-combo__list', id: listId, role: 'listbox', 'aria-label': 'Propositions', hidden: true });
    const input = h('input', { class: 'pp-input', id, type: 'text', role: 'combobox', autocomplete: 'off', spellcheck: 'false', 'aria-autocomplete': 'list', 'aria-expanded': 'false', 'aria-controls': listId, placeholder: f.placeholder || null, value });
    let shown = [], active = -1;
    const isOpen = () => !list.hidden;
    const close = () => { list.hidden = true; active = -1; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); };
    const mark = i => {
      active = i;
      list.querySelectorAll('[role=option]').forEach((el, k) => el.setAttribute('aria-selected', k === i ? 'true' : 'false'));
      const el = i >= 0 ? document.getElementById(listId + '-' + i) : null;
      if (el) { input.setAttribute('aria-activedescendant', el.id); el.scrollIntoView({ block: 'nearest' }); } else input.removeAttribute('aria-activedescendant');
    };
    const pick = i => { const it = shown[i]; if (!it) return; input.value = it.value; close(); onPick(it); };
    const open = all => {
      const q = all ? '' : input.value.trim();
      shown = f.items ? f.items(q) : E.rank(sources[f.list] || [], q, synonyms);
      if (q) shown = shown.slice(0, 40);
      list.classList.toggle('is-none', !shown.length);
      if (!shown.length) {
        if (!f.vide) { close(); return; }
        fill(list, h('li', { class: 'pj-combo__none', role: 'presentation' }, f.vide(q))); list.hidden = false; input.setAttribute('aria-expanded', 'true'); active = -1; return;
      }
      let group = null;
      fill(list, shown.map((it, i) => {
        const head = !q && it.groupe && it.groupe !== group ? h('li', { class: 'pj-combo__group', role: 'presentation' }, group = it.groupe) : null;
        return [head, h('li', { id: listId + '-' + i, role: 'option', class: 'pj-combo__opt', 'aria-selected': 'false', onclick: () => pick(i) }, h('span', null, it.value), it.sub ? h('span', { class: 'pj-combo__sub' }, it.sub) : null)];
      }));
      list.hidden = false; list.scrollTop = 0; input.setAttribute('aria-expanded', 'true');
      mark(q ? 0 : -1);
    };
    input.addEventListener('input', () => { onText(input.value); open(); });
    input.addEventListener('click', () => { if (!isOpen()) open(true); });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', e => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!isOpen()) { open(true); return; } const n = shown.length; if (n) mark(e.key === 'ArrowDown' ? (active + 1) % n : (active <= 0 ? n : active) - 1); }
      else if (e.key === 'Enter' && isOpen()) { e.preventDefault(); if (active >= 0) pick(active); else close(); }
      else if (e.key === 'Escape' && isOpen()) { e.preventDefault(); e.stopPropagation(); close(); }
    });
    list.addEventListener('mousedown', e => e.preventDefault());   // garde le champ actif pendant le choix
    const arrow = h('button', { type: 'button', class: 'pj-combo__arrow', tabindex: '-1', 'aria-label': 'Afficher la liste', onmousedown: e => e.preventDefault(), onclick: () => { if (isOpen()) close(); else { input.focus(); open(true); } } }, '▾');
    return h('div', { class: 'pj-combo' }, input, arrow, list);
  }

  /** Recherche d'un produit du catalogue : quelques lettres suffisent. pres : produits dont on propose les voisins avant toute frappe.
      L'élément rendu a une propriété value (identifiant choisi). */
  function chercheur({ id, label = 'Produit', placeholder = 'Marque, modèle ou type', value = '', garder = () => true, pres = [], vider = true, onPick = () => {} }) {
    const all = catalogue().list.filter(x => garder(x.id)), by = x => all.find(y => y.id === x), now = by(value);
    const items = q => {
      if (q) return E.rank(all, q, synonyms);
      const seen = new Set(pres), out = [];
      for (const x of pres.map(y => catalogue().list.find(z => z.id === y)).filter(Boolean)) for (const y of E.similar(all, x).slice(0, 8)) if (!seen.has(y.id)) { seen.add(y.id); out.push(Object.assign({}, y, { groupe: 'Proches de ' + x.value })); }
      return out;
    };
    const set = x => { box.value = x ? x.id : ''; input.value = x ? x.value : ''; clear.hidden = !x || !vider; onPick(box.value); };
    const box = combo(id, { placeholder, items, vide: q => q ? 'Aucun produit pour « ' + q + ' ».' : 'Tapez une marque, un modèle ou un type : « Shure », « 98 pouces », « switch PoE ».' }, now ? now.value : '', () => {}, set);
    const input = box.querySelector('input'), clear = h('button', { type: 'button', class: 'pj-close pj-combo__clear', 'aria-label': 'Enlever ce produit', hidden: !now || !vider, onclick: () => set(null) }, '✕');
    input.setAttribute('aria-label', label); box.classList.add('pj-combo--find');
    input.addEventListener('focus', () => input.select());
    input.addEventListener('blur', () => { const x = by(box.value); input.value = x ? x.value : ''; });   // un texte sans choix ne compte pas
    box.append(clear); box.value = now ? now.id : '';
    return box;
  }
  /** Ajouter un ou plusieurs produits à un projet existant ou nouveau. */
  async function ajouterA(id) {
    await (ready = ready || loadBook());
    const nom = nameOf(id), d = dialog('pj-sheet pj-to', 'Ajouter ' + nom + ' à un projet'), name = h('input', { class: 'pp-input', id: 'pj-to-new', autocomplete: 'off', required: true, placeholder: 'Nom du nouveau projet' });
    const put = p => {
      const row = p.materiel.find(r => plain(r.nom) === plain(nom) && !E.existant(r));
      if (row) { row.qte = String(E.qty(row) + 1); row.origine = ''; } else p.materiel.push(E.create({ materiel: [{ nom, qte: '1' }] }).materiel[0]);
      settle(p);
      if (!save(p)) return;
      d.close(); toast(nom + (row ? ' : ' + row.qte + ' dans « ' : ' ajouté à « ') + p.nom + ' »');
    };
    const list = all().sort((a, b) => b.maj.localeCompare(a.maj));
    fill(d, h('div', { class: 'pj-sheet__in' }, h('header', { class: 'pj-sheet__head' }, h('div', null, h('h2', { class: 'pj-sheet__title' }, 'Ajouter à un projet'), h('p', { class: 'pj-to__what' }, nom)), closer(d)),
      list.length ? h('ul', { class: 'pj-near__list' }, list.map(p => {
        const row = p.materiel.find(r => plain(r.nom) === plain(nom));
        return h('li', null, h('button', { type: 'button', class: 'pj-near__item', onclick: () => put(p) }, h('span', { class: 'pj-near__id' }, h('span', { class: 'pj-near__name' }, p.nom || 'Sans nom'), h('span', { class: 'pj-near__type' }, row ? 'En contient déjà ' + E.qty(row) : plural(p.materiel.reduce((t, r) => t + E.qty(r), 0), 'appareil', 'appareils'))), h('span', { class: 'pj-near__go', 'aria-hidden': 'true' }, 'Ajouter')));
      })) : null,
      h('form', { class: 'pj-to__new', onsubmit: e => { e.preventDefault(); const p = E.create({ nom: name.value.trim() }); if (p.nom) put(p); } }, h('label', { class: 'pj-sheet__h', for: 'pj-to-new' }, list.length ? 'Ou dans un nouveau projet' : 'Dans un nouveau projet'), h('div', { class: 'pj-to__row' }, name, h('button', { type: 'submit', class: 'btn' + (list.length ? '' : ' btn--primary') }, 'Créer et ajouter')))));
    d.showModal();
  }

  /* ---------- champs ---------- */
  let uid = 0;
  function field(obj, f, onChange) {
    const id = 'pj-f' + (++uid);
    const err = f.erreur ? h('p', { class: 'pj-field__err', role: 'alert' }) : null, voir = () => { if (err) err.textContent = f.erreur(obj) || ''; };
    const set = e => { obj[f.key] = e.target.value; onChange(); voir(); };
    let input;
    if (f.options) input = h('select', { class: 'pp-select', id, onchange: set }, f.options.map(([v, l]) => h('option', { value: v, selected: v === (obj[f.key] || f.options[0][0]) }, l)));
    else if (f.long) { input = h('textarea', { class: 'pp-input pj-area', id, rows: f.rows || 3, oninput: set }); input.value = obj[f.key] || ''; }
    else if (f.list) input = combo(id, f, obj[f.key] || '', v => { obj[f.key] = v; onChange(); }, it => { obj[f.key] = it.value; onChange(); });
    else input = h('input', { class: 'pp-input', id, type: f.type || 'text', inputmode: f.num ? 'decimal' : null, autocomplete: 'off', value: obj[f.key] || '', oninput: set });
    voir();
    return h('div', { class: 'pj-field' + (f.long || f.wide ? ' pj-field--wide' : '') },
      h('label', { class: 'pp-field', for: id }, f.label), input, err, f.help ? h('p', { class: 'pp-note' }, f.help) : null);
  }

  /** Champs essentiels, puis « Plus de détails » pour les autres (champ more). */
  function form(obj, fields, onChange) {
    const draw = list => h('div', { class: 'pj-fields' }, list.map(f => field(obj, f, onChange)));
    const more = fields.filter(f => f.more);
    const n = more.filter(f => obj[f.key] && !(f.options && obj[f.key] === f.options[0][0])).length;
    return [draw(fields.filter(f => !f.more)), more.length ? h('details', { class: 'pj-more' }, h('summary', null, 'Plus de détails' + (n ? ' (' + n + ')' : '')), draw(more)) : null];
  }

  const CABLING = ['switchs', 'ports', 'liaisons'];
  /** Liste de fiches repliables : une ligne lisible, le formulaire à l'ouverture. */
  function rows(ctx, key, cfg) {
    const box = h('div', { class: 'pj-rows' });
    const remove = r => {
      const at = ctx.p[key].indexOf(r), ignore = ctx.p.ignore;
      ctx.p[key].splice(at, 1);
      if (CABLING.includes(key)) E.dismiss(ctx.p, key, r);
      ctx.changed(); draw();
      removed(ctx, 'Ligne supprimée' + (cfg.title(r) ? ' : ' + short(cfg.title(r), 60) : ''), c => { putBack(c.p[key], r, at); c.p.ignore = ignore; c.changed(); c.redraw(); });
    };
    const draw = (openIndex = -1) => {
      const list = ctx.p[key];
      fill(box, list.length ? list.map((r, i) => {
        const title = h('span', { class: 'pj-row__title' }), sub = h('span', { class: 'pj-row__sub' }), meta = h('span', { class: 'pj-row__meta' });
        const head = () => { title.textContent = cfg.title(r) || 'À compléter'; sub.textContent = cfg.sub ? cfg.sub(r) : ''; meta.textContent = cfg.meta ? cfg.meta(r) : ''; };
        head();
        const body = h('div', { class: 'pj-row__body' });
        const build = () => { if (!body.firstChild) fill(body,
          form(r, cfg.fields, () => { if (r.origine) r.origine = ''; head(); ctx.changed(); }),   // modifiée : la ligne est à vous
          h('div', { class: 'pp-actions' },
            h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { list.splice(i + 1, 0, Object.assign({}, r)); ctx.changed(); draw(i + 1); } }, 'Dupliquer'),
            h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => remove(r) }, 'Supprimer'))); };
        const d = h('details', { class: 'pj-row', dataset: { ligne: key + ':' + i }, open: i === openIndex, ontoggle: e => { if (e.target === d && d.open) build(); } }, h('summary', null, h('span', { class: 'pj-row__main' }, title, sub), meta, h('span', { class: 'pj-row__edit' }, 'Modifier')), body);
        if (i === openIndex) build();
        return d;
      }) : h('p', { class: 'pp-note pj-empty' }, cfg.empty));
      if (openIndex >= 0) { const el = box.children[openIndex] && box.children[openIndex].querySelector('input, textarea, select'); if (el) el.focus(); }
    };
    draw();
    const add = h('button', { type: 'button', class: 'btn btn--small', onclick: () => { if (cfg.onAdd) { cfg.onAdd(); return; } ctx.p[key].push(Object.fromEntries(E.SCHEMA[key].map(c => [c, '']))); ctx.changed(); draw(ctx.p[key].length - 1); } }, cfg.add);
    return h('div', null, box, h('div', { class: 'pp-actions pj-tools' }, add), cfg.paste && !CABLING.includes(key) ? paste(ctx, key, cfg) : null);
  }

  /** Cellules d'un tableau HTML du presse-papiers (Notion, Excel, page web) → texte tabulé. */
  function htmlTable(html) {
    const t = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
    return t ? [...t.rows].map(r => [...r.cells].map(c => c.textContent.replace(/\s+/g, ' ').trim()).join('\t')).join('\n') : '';
  }
  function paste(ctx, key, cfg) {
    const id = 'pj-paste-' + key;
    const ta = h('textarea', { class: 'pp-input pj-area', id, rows: 5, onpaste: e => {
      const t = htmlTable(e.clipboardData ? e.clipboardData.getData('text/html') : '');
      if (t) { e.preventDefault(); ta.value = t; }
    } });
    const run = async replace => {
      const r = E.parseTable(key, ta.value);
      if (!r.rows.length) { toast('Aucune ligne reconnue dans ce tableau'); return; }
      if (replace && ctx.p[key].length && !await askUser('Les ' + ctx.p[key].length + ' lignes actuelles seront remplacées.', 'Remplacer', { title: 'Remplacer la liste ?', danger: true })) return;
      ctx.p[key] = replace ? r.rows : ctx.p[key].concat(r.rows);
      if (r.total != null) ctx.p.totalAnnonce = String(r.total).replace('.', ',');
      if (key === 'materiel') E.autoCable(ctx.p, info, regCable);
      ctx.changed(); toast(plural(r.rows.length, 'ligne ajoutée', 'lignes ajoutées')); ctx.redraw();
    };
    return h('details', { class: 'pj-paste' }, h('summary', null, 'Coller un tableau depuis Notion ou Excel'),
      h('label', { class: 'pp-field', for: id }, 'Colonnes reconnues : ' + cfg.paste), ta,
      h('div', { class: 'pp-actions' },
        h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => run(false) }, 'Ajouter ces lignes'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => run(true) }, 'Remplacer la liste')));
  }
  const block = (title, lead, ...kids) => h('section', { class: 'pp-section pj-block' }, h('h2', { class: 'pp-h2' }, title), lead ? h('p', { class: 'pp-p' }, lead) : null, ...kids);

  /* ---------- catalogue : icône, descriptif, réseau ---------- */
  const GROUPS = ['Affichage', 'Visio et collaboration', 'Vidéo et captation', 'Audio', 'Réseau et connectique'];
  const { tile, FAMILY_ICON, ICONE } = A;   // icônes communes, dans app.js
  const plain = t => A.normalize(t).replace(/[ .]/g, '') + (/\+\s*$/.test(t) ? '+' : '');   // « SLX-D+ » n'est pas « SLXD »
  const bare = t => A.normalize(t).replace(/\b(de|du|des|la|le|les|a|en)\b/g, '').replace(/[ .]/g, '');   // « Micro de plafond » = « Micro plafond »
  let book = null, facts = {}, net = { poe: new Map(), sw: new Map(), out: new Set() }, regCable = [], sansCable = [], regFit = null, filtres = [], fonctions = [], criteres = [];
  /** Catalogue prêt à chercher : [{ id, value, sub, mots, famille, groupe }] et accès par nom. */
  function catalogue() {
    if (book) return book;
    const { products: P, families: F } = A.data();
    const list = [...P.entries()].map(([id, p]) => { const f = F.get(p.family) || {}, e = facts[id] || {}, g = ((regFit || {}).switchs || {})[id] || {}; return { marque: p.brand, modele: p.model, poe: g.poe || 0, budget: g.budget || 0, traits: E.traitsOf([...E.reseauAudio(id, regFit), p.type, ...(e.facts || []), ...(e.extra || []).flatMap(x => x.facts || [])], p.family, filtres), id, p, value: A.productLabel(p), sub: p.type, mots: [f.label, p.ref].join(' '), famille: p.family, groupe: GROUPS.includes(f.group) ? f.group : 'Autres' }; })
      .sort((a, b) => a.value.localeCompare(b.value, 'fr'));
    return (book = { list, by: new Map(list.map(x => [plain(x.value), x])) });
  }
  const find = row => catalogue().by.get(plain(row.nom));
  // matériel en place sans référence : rangé selon sa fonction
  const groupOf = row => { const x = find(row), f = !x && fonctions.find(y => y.id === row.fonction), F = f && A.data().families.get(f.familles[0]); return x ? x.groupe : (F && F.group) || 'Autres'; };
  const iconOf = row => { const x = find(row); return x ? FAMILY_ICON[x.famille] : ICONE[row.fonction] || 'box'; };
  const describe = row => { const x = find(row); return [E.tailleDe(row), x ? x.sub : row.remarque].filter(Boolean).join(' · '); };
  const describePdf = (row, dit = '') => [describe(row), find(row) && !/cam[ée]ra/i.test(dit) && cameraDe(find(row).id)].filter(Boolean).join('. ');
  /** Données du catalogue, du réseau et des raccordements (une seule fois). */
  let conn = {};
  /** Ports de l'appareil ; pour un switch, sa capacité est déjà donnée. */
  const blocPorts = x => { const l = x && !capacite(x.id) && A.portsListe(conn, x.id); return l ? h('section', null, h('h3', { class: 'pj-sheet__h' }, 'Ports'), l) : null; };
  let camComprises = {};   // caméra livrée avec un système de visio (data/projets.json)
  const cameraDe = id => { const c = camComprises[id]; return c ? (c.n > 1 ? 'Caméras comprises : ' : 'Caméra comprise : ') + c.texte : ''; };
  const gouts = new Map();   // produit → niveaux où les règles de proposition le retiennent (data/reco.json)
  let formes = null;   // data/modeles.json, pour lire la salle d'un projet
  async function loadBook() {
    const get = async f => { try { return await A.loadJson('data/' + f + '.json'); } catch (err) { console.error('[Assistant AV]', err); return {}; } };
    try { await A.loadCatalogue(); } catch (err) { console.error('[Assistant AV]', err); }   // produits associés
    const [cat, con, out, pj] = await Promise.all(['catalogue', 'connectique', 'outils', 'projets'].map(get));
    synonyms = cat.synonyms || {}; facts = cat.products || {}; regles = pj.incompatibilites || []; regCable = pj.raccordements || []; sansCable = pj.sans_cable || []; regFit = pj.compatibilite || null; camComprises = pj.cameras_comprises || {}; filtres = pj.filtres || []; fonctions = pj.fonctions || []; criteres = pj.criteres || [];
    { const r = await get('reco'); for (const m of r.modules || []) for (const g of m.regles || []) for (const it of g.items || []) { const s = gouts.get(it.produit) || new Set(); (g.niveaux || ['essentiel', 'confort', 'premium']).forEach(n => s.add(n)); gouts.set(it.produit, s); } }
    conn = con; { const m = await get('modeles'); formes = m.modeles ? m : null; }
    menage();
    const POE = { poe: 'PoE', 'poe+': 'PoE+', 'poe++3': 'PoE++', 'poe++4': 'PoE++ type 4' };
    const poe = new Map(), sw = new Map(), outs = new Set(), R = pj.reseau || {};
    for (const x of catalogue().list) {
      const c = (con.produits || {})[x.id], txt = ((facts[x.id] || {}).facts || []).concat(...((facts[x.id] || {}).extra || []).map(e => e.facts || [])).join(' | ');
      const ports = c ? Object.fromEntries(c.ports.map(y => [y.type, y.nombre])) : {};
      if (x.famille === 'switch-reseau') {
        const o = ((out.poe || {}).switchs || []).find(y => y.product === x.id) || {}, t = txt.match(/(\d+) ports/), b = txt.match(/(\d+) W(?! par| PoE)/g);
        const g = ((regFit || {}).switchs || {})[x.id];
        if (g) { sw.set(x.id, { ports: g.rj45, poe: g.poe, budget: g.budget }); continue; }
        sw.set(x.id, { ports: c ? (ports.poe_out || 0) + (ports.rj45 || 0) + (ports.sfp || 0) : o.ports || (t ? +t[1] : ''), budget: o.budget || (c && c.poe_budget) || (b ? Math.max(...b.map(y => parseInt(y, 10))) : '') });
        continue;
      }
      if (ports.poe_out) outs.add(x.id);
      const extra = (R.produits || {})[x.id], norme = ((out.poe || {}).appareils || []).find(y => y.product === x.id);
      if (extra !== undefined) poe.set(x.id, extra);
      else if (norme) poe.set(x.id, POE[norme.norme] || '');
      else if (c) { if (ports.rj45 && !c.reseau_facultatif) poe.set(x.id, POE[c.poe] || ''); }
      else if ((R.familles || []).includes(x.famille)) poe.set(x.id, '');
    }
    net = { poe, sw, out: outs };
  }
  function info(row) {
    const x = find(row);
    return x ? { id: x.id, famille: x.famille, marque: x.p.brand, reseau: net.poe.has(x.id) ? net.poe.get(x.id) : null, sw: net.sw.get(x.id) || null, poeOut: net.out.has(x.id), sansCable: sansCable.includes(x.id) }
      : row.fonction ? { id: '', famille: ((fonctions.find(f => f.id === row.fonction) || {}).familles || [])[0], marque: '', reseau: null, sw: null, poeOut: false, generique: true } : null;
  }

  /* ---------- à quoi sert chaque appareil ---------- */
  const rolesDe = id => { const p = A.data().products.get(id); return p ? E.rolesOf({ id, famille: p.family }, fonctions) : []; };
  const vue = r => { const x = find(r); return { nom: r.nom, qte: E.qty(r), existant: E.existant(r), demande: false, id: x ? x.id : '', marque: x ? x.marque : '', roles: x ? rolesDe(x.id) : r.fonction ? [r.fonction] : [], accessoire: !!x && E.accessoire(x.id, fonctions) }; };
  /** Matériel déjà dans la salle, avec ses fonctions. */
  const existants = p => p.materiel.filter(r => E.existant(r) && r.nom.trim()).map(vue);
  /** Déjà sur place, ou demandé par le client : ce que « Trouver le matériel » n'a plus à proposer. */
  const prevus = p => existants(p).concat(p.materiel.filter(r => !E.existant(r) && r.nom.trim() && E.demande(p, r)).map(r => Object.assign(vue(r), { demande: true })));
  /** Équipements cochés dans une installation classique, comme s'ils étaient déjà dans un projet. */
  const enPlaceModele = l => l.map(g => ({ nom: g.nom, qte: 1, existant: true, demande: false, id: '', marque: '', roles: g.couvre, accessoire: false }));
  const expliquer = p => E.explain(p.materiel.filter(r => r.nom.trim()).map(vue), p.ports.some(r => E.watts(r.poe)) && p.materiel.some(r => { const x = find(r); return x && capacite(x.id); }));
  /* ---------- les appareils vont-ils ensemble ? ---------- */
  const nameOf = id => { const x = A.data().products.get(id); return x ? A.productLabel(x) : id; }, brandOf = id => (A.data().products.get(id) || {}).brand;
  const recable = p => E.autoCable(p, info, regCable);
  const fit = p => E.compat(p, info, regFit, nameOf, brandOf);
  const adapted = new Map();   // ce que le site vient d'adapter, par projet (le temps de la visite)
  /** Recalcule le câblage, puis adapte les lignes proposées par le site et jamais modifiées. */
  function settle(p) {
    recable(p);
    const done = E.adapt(p, info, regFit, nameOf, brandOf, () => recable(p)), old = (adapted.get(p.id) || []).filter(x => p.materiel.some(r => r.nom === x.nom) && !done.some(y => y.avant.nom === x.nom));
    adapted.set(p.id, [...old, ...done.map(({ avant, nom, qte, texte }) => ({ avant, nom, qte, texte }))]);
    return done;
  }
  /** « 10 ports dont 8 PoE, budget PoE 240 W » pour un switch du catalogue ; court : « 8 PoE, 240 W ». */
  function capacite(id, short) {
    const g = ((regFit || {}).switchs || {})[id];
    if (!g) return '';
    const W = n => n.toLocaleString('fr-FR') + ' W';
    return short ? g.poe + ' PoE, ' + W(g.budget) : (g.poe === g.rj45 ? g.poe + ' ports PoE' : g.rj45 + ' ports dont ' + g.poe + ' PoE') + ', budget PoE ' + W(g.budget);
  }
  /** Ce qu'il reste sur un switch du projet : « 5 ports libres, 195 W disponibles ». */
  function reste(p, row) {
    const n = plain(row.nom), l = E.switchStats(p).filter(s => s.ports != null && (plain(s.nom) === n || plain(s.nom).startsWith(n)));
    if (!l.length) return '';
    const sum = k => l.reduce((t, s) => t + (s[k] || 0), 0), ports = sum('ports') - sum('used'), sur = sum('direct') > 0, w = Math.round(sum('budget') - sum('watts')), vague = l.reduce((t, s) => t + s.unknown.length, 0);
    return (ports < 0 ? plural(-ports, 'port manquant', 'ports manquants') : plural(ports, 'port libre', 'ports libres')) + (sur ? '' : ', ' + (w < 0 ? (-w).toLocaleString('fr-FR') + ' W manquants' : w.toLocaleString('fr-FR') + ' W disponibles')) + (vague ? ' (' + plural(vague, 'consommation à préciser', 'consommations à préciser') + ')' : '');
  }
  /** Remplacer la ligne par ce produit : raisons de ne pas le faire, vide si tout va ensemble. */
  function verdicts(ctx, row) {
    const memo = new Map(), i = ctx.p.materiel.indexOf(row), x = find(row), mine = x ? rolesDe(x.id) : [], acc = x && E.accessoire(x.id, fonctions);
    return id => {
      if (!memo.has(id)) {
        const r = rolesDe(id), role = x && (acc !== E.accessoire(id, fonctions) || (mine.length ? !mine.some(y => r.includes(y)) : r.length > 0));
        const sens = t => { const a = /encodeur/i.test(t), b = /d[ée]codeur/i.test(t); return a === b ? '' : a ? 'encodeur' : 'décodeur'; }, s1 = x ? sens(x.p.type) : '', s2 = sens((A.data().products.get(id) || {}).type || '');
        memo.set(id, s1 && s2 && s1 !== s2 ? ['C\'est un ' + s2 + ', il faut un ' + s1 + '.'] : role ? ['Ne remplit pas la même fonction que ' + row.nom + '.'] : E.verdict(ctx.p, i, id, info, regFit, nameOf, brandOf, regCable));
      }
      return memo.get(id);
    };
  }
  /** Rend une proposition cohérente avant de la montrer : switch, processeur ou ampli trop justes sont remplacés tout de suite.
      libre(ligne) : la ligne n'a pas été choisie par la personne ; rep : réponses, pour respecter une marque demandée. → [{ de, nom, qte }] */
  function corriger(p, rep = {}, libre = () => true) {
    const done = [], impose = { switch: !!rep.marque_switch, micros: !!rep.marque_dsp || ['yealink', 'biamp', 'qsc'].includes(rep.ecosysteme), amplis: !!rep.marque_ampli };
    const id = nom => (find({ nom }) || {}).id;
    for (let k = 0; k < 8; k++) {
      const x = fit(p).list.find(y => y.fix && y.sur in impose && ['remplacer', 'quantite'].includes(y.fix.type) && y.fix.row.origine === 'reco' && libre(y.fix.row) && (y.fix.type === 'quantite' || !impose[y.sur] || brandOf(id(y.fix.nom)) === brandOf(id(y.fix.row.nom))));
      if (!x) break;
      const row = x.fix.row, avant = row.nom, q = E.qty(row);
      E.applyFix(p, x.fix, info); recable(p);
      if (row.nom === avant && E.qty(row) === q) break;
      const old = done.find(y => y.row === row);
      if (old) Object.assign(old, { nom: row.nom, qte: E.qty(row) }); else done.push({ row, de: avant, nom: row.nom, qte: E.qty(row) });
    }
    return done.map(({ de, nom, qte }) => ({ de, nom, qte, id: id(nom) }));
  }
  /** Configuration proposée, vue comme un projet : reste de chaque switch et points qui ne vont pas. */
  async function simule(d, base = null, reglages = null) {
    await (ready = ready || loadBook());
    const p = E.applyReco(E.create({ nom: 'Simulation', materiel: base ? base.materiel.filter(r => E.existant(r) || E.demande(base, r)) : [] }), d, '').projet;
    recable(p);
    const corrige = reglages ? corriger(p, reglages.rep, r => !reglages.choisis.includes(r.nom)) : [];
    const points = fit(p).list.filter(x => ['erreur', 'alerte'].includes(x.niveau) && !['sans-fil', 'antennes'].includes(x.sur)), court = points.some(x => x.sur === 'switch' && x.niveau === 'erreur');
    return { corrige, reste: id => { const row = p.materiel.find(r => r.nom === nameOf(id)); if (court && row) return 'Insuffisant pour cette configuration'; return row ? reste(p, row) : ''; },
      points: points.map(x => ({ niveau: x.niveau, sur: x.sur, message: x.texte + (x.fix && x.fix.auto && x.fix.row.origine === 'reco' ? ' Le site l\'adaptera à l\'ajout au projet.' : '') })) };
  }
  /** Installation classique (modeles.js) : projet prêt, lignes à montrer, points à vérifier. garde : matériel déjà présent, sans référence. */
  const enPlaceDe = g => ({ nom: g.nom, qte: '1', fourni: 'client', fonction: g.fonction });
  async function modele(d, hash, nom, garde) {
    await (ready = ready || loadBook());
    const base = E.create({ nom, salle: garde.length ? 'existante' : '', materiel: garde.map(enPlaceDe) });
    const projet = E.applyReco(base, d, hash, today()).projet;
    recable(projet); corriger(projet, params(hash.split('?')[1] || '')); recable(projet); noterPoints(projet, d);
    const ordre = fonctions.map(f => f.id), why = r => (d.nomenclature.find(n => plain([n.marque, n.modele].join(' ')) === plain(r.nom)) || {}).pourquoi || '';
    const lignes = projet.materiel.map(r => { const v = vue(r), f = fonctions.find(x => v.roles.includes(x.id)); return { nom: r.nom, qte: v.qte, id: v.id, cam: (camComprises[v.id] || {}).n || 0, comprend: cameraDe(v.id), roles: v.roles, place: v.existant, titre: f ? f.label : 'Accessoire', pourquoi: v.existant ? '' : why(r), tile: tile(f ? ICONE[f.id] : iconOf(r)) }; })
      .sort((a, b) => ordre.indexOf(a.roles[0]) - ordre.indexOf(b.roles[0]));
    return { projet, lignes, points: fit(projet).list.filter(x => ['erreur', 'alerte'].includes(x.niveau)).map(x => ({ message: x.texte })) };
  }
  /** Écran sans taille choisie : la diagonale conseillée pour la salle est notée sur la ligne. */
  async function tailleMini(p, rep) {
    { const x = params(p.piece), n = x.genre && Number(rep.longueur || rep.superficie_salle) ? Math.ceil(await A.diagonale(rep)) : 0; if (n) p.piece = p.piece.replace(/&diag=\d+/, '') + '&diag=' + n; }
    const l = p.materiel.filter(r => !E.existant(r) && !E.tailleDe(r).includes('×') && (!r.taille || /^min /.test(r.taille)) && vue(r).roles.includes('ecran'));
    const d = l.length && Number(rep.longueur || rep.superficie_salle) ? Math.ceil(await A.diagonale(rep)) : 0;
    if (d) l.forEach(r => { r.taille = 'min ' + d; });
  }
  async function garderModele(p, s) { p.piece = pieceTexte(s, true); p.demande = signature(p); p.points = [p.points, ...(s.points || [])].filter(Boolean).join('\n'); await tailleMini(p, params(p.reco.split('?')[1] || '')); if (save(p)) { toast('Projet créé'); navigate(href(p, 'materiel')); } }
  /** « Trouver le matériel » : la forme choisie ouvre la page Besoin, du projet en cours ou d'un nouveau. */
  function partir(genre, lien) {
    const p = lien || E.create({ nom: 'Nouvelle salle' });
    p.piece = 'genre=' + genre;
    if (save(p)) navigate(href(p, 'besoin'));
  }
  const change = x => x.avant.nom !== x.nom ? x.avant.nom + ' remplacé par ' + (Number(x.qte) > 1 ? x.qte + ' × ' : '') + x.nom : x.nom + ' : quantité passée de ' + (x.avant.qte || 1) + ' à ' + x.qte;
  const fixLabel = f => f.type === 'remplacer' ? 'Remplacer par ' + (f.qte > 1 ? f.qte + ' × ' : '') + f.nom : f.type === 'ajouter' ? 'Ajouter ' + (f.qte > 1 ? f.qte + ' × ' : '') + f.nom : f.type === 'retirer' ? 'Retirer ' + f.nom : 'Passer à ' + f.qte;
  /** Encadré en haut du matériel : ce qui a été adapté, ce qui ne va plus. */
  function fitPanel(ctx) {
    const done = adapted.get(ctx.p.id) || [], list = fit(ctx.p).list;
    if (!done.length && !list.length) return null;
    const forget = x => adapted.set(ctx.p.id, done.filter(y => y !== x));
    const line = (cls, icon, text, ...tools) => h('li', { class: 'pj-fit__row pj-fit__row--' + cls }, h('span', { class: 'pj-fit__icon', 'aria-hidden': 'true' }, icon), h('div', { class: 'pj-fit__text' }, text), h('div', { class: 'pj-fit__tools' }, tools));
    return h('section', { class: 'pj-fit', 'aria-label': 'Compatibilité du matériel' }, h('ul', { class: 'pj-fit__list' },
      done.map(x => line('ok', '✓', [h('strong', null, change(x)), h('span', null, x.texte)],
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => {
          const row = ctx.p.materiel.find(y => y.nom === x.nom); forget(x);
          if (row) { E.applyFix(ctx.p, { type: 'remplacer', row, nom: x.avant.nom, qte: Number(x.avant.qte) || 1 }, info); row.origine = ''; }
          ctx.gear();
        } }, 'Annuler'),
        h('button', { type: 'button', class: 'pj-close pj-ask__del', 'aria-label': 'Masquer ce message', onclick: () => { forget(x); ctx.redraw(); } }, '✕'))),
      list.map(x => line(x.niveau, x.niveau === 'info' ? 'i' : '!', h('span', null, x.texte),
        x.fix ? h('button', { type: 'button', class: 'btn btn--small', onclick: () => { if (x.fix.type === 'retirer') { drop(ctx, x.fix.row); return; } E.applyFix(ctx.p, x.fix, info); (x.fix.row || ctx.p.materiel[ctx.p.materiel.length - 1]).origine = 'reco'; ctx.gear();   /* proposition du site acceptée : elle suivra les prochains changements */ toast('Matériel mis à jour'); } }, fixLabel(x.fix)) : null,
        x.fix && x.fix.sinon ? h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => drop(ctx, x.fix.sinon.row) }, 'Retirer ' + x.fix.sinon.nom) : null))));
  }

  let enAttente = 0;
  /* Le même projet modifié dans un autre onglet : la page se recharge sur la dernière version. */
  window.addEventListener('storage', e => {
    if (e.key !== KEY || !location.hash.startsWith('#/projets')) return;
    const p = live && location.hash.startsWith('#/projets/' + live.p.id) ? live.p : null, neuf = p && all().find(x => x.id === p.id);
    if (p && neuf && neuf.maj === p.maj) return;
    const relire = () => { if (p && neuf) toast('Projet mis à jour depuis un autre onglet'); dispatchEvent(new HashChangeEvent('hashchange')); };
    const occupe = () => document.querySelector('dialog[open]') || (document.activeElement && /^(TEXTAREA|INPUT)$/.test(document.activeElement.tagName) && String(document.activeElement.value).trim());
    if (!occupe()) { relire(); return; }
    if (enAttente) return; enAttente = setInterval(() => { if (occupe()) return; clearInterval(enAttente); enAttente = 0; relire(); }, 600);
  });

  /* ---------- quantité, retrait, remplacement ---------- */
  function stepper(row, done, remove) {
    const n = h('span', { class: 'pj-step__n', 'aria-live': 'polite' }, String(E.qty(row)));
    const set = d => { const q = E.qty(row) + d; if (q < 1) { remove(); return; } row.qte = String(q); if (row.origine) row.origine = ''; n.textContent = String(q); done(); };
    return h('div', { class: 'pj-step', role: 'group', 'aria-label': 'Quantité de ' + row.nom },
      h('button', { type: 'button', 'aria-label': 'Un de moins', onclick: () => set(-1) }, '−'), n, h('button', { type: 'button', 'aria-label': 'Un de plus', onclick: () => set(1) }, '+'));
  }
  /* Retirer est immédiat ; une barre permet de revenir en arrière pendant quelques secondes. */
  let live = null, undoBar = null, undoTimer = 0, undoFin = null;
  const hideUndo = () => { clearTimeout(undoTimer); if (undoBar) undoBar.remove(); undoBar = null; const f = undoFin; undoFin = null; if (f) f(); };
  window.addEventListener('hashchange', () => { if (undoBar && undoBar.dataset.id && !location.hash.startsWith('#/projets/' + undoBar.dataset.id)) hideUndo(); });
  /** back(ctx) remet ce qui a été retiré, dans la page du projet affichée à ce moment-là. */
  function removed(ctx, text, back) {
    const id = ctx.p.id;
    barre(text, id, async () => { if (!live || live.p.id !== id) return; await back(live); if (live.onBack) live.onBack(); });
  }
  /** Barre « Annuler », 8 secondes. id : projet dont les pages la gardent ; vide : la page des projets et l'accueil. */
  function barre(text, id, back, fin = null) {
    hideUndo(); undoFin = fin;
    const arm = () => { clearTimeout(undoTimer); undoTimer = setTimeout(hideUndo, 8000); };
    undoBar = h('div', { class: 'pj-undo', role: 'status', 'data-id': id, onmouseenter: () => clearTimeout(undoTimer), onmouseleave: arm }, h('span', { class: 'pj-undo__text' }, text),
      h('button', { type: 'button', class: 'pj-undo__btn', onclick: () => { undoFin = null; hideUndo(); back(); } }, 'Annuler'));
    document.getElementById('toast').hidden = true;
    (document.querySelector('dialog[open]') || document.body).append(undoBar);   // au-dessus d'une fenêtre ouverte
    arm();
  }
  const putBack = (list, x, at) => { if (!list.includes(x)) list.splice(Math.min(at, list.length), 0, x); };
  function drop(ctx, row) {
    const p = ctx.p, o = E.orphans(p, row), mine = [...o.ports, ...o.liaisons].filter(x => x.origine !== 'auto').length;
    const at = p.materiel.indexOf(row), ports = o.ports.map(x => [x, p.ports.indexOf(x)]), links = o.liaisons.map(x => [x, p.liaisons.indexOf(x)]);
    p.ports = p.ports.filter(x => !o.ports.includes(x)); p.liaisons = p.liaisons.filter(x => !o.liaisons.includes(x));
    p.materiel = p.materiel.filter(x => x !== row);
    const asked = p.besoins.filter(b => E.lie(row, b.lien) && !p.materiel.some(x => E.lie(x, b.lien)) && b.etat === 'valide' && !b.solution.trim());
    asked.forEach(b => { b.etat = ''; });
    ctx.gear();
    removed(ctx, (row.nom || 'Appareil') + ' retiré' + (mine ? ', avec ' + plural(mine, 'branchement', 'branchements') : ''), c => {
      putBack(c.p.materiel, row, at);
      asked.forEach(b => { b.etat = 'valide'; });
      ports.forEach(([x, i]) => putBack(c.p.ports, x, i)); links.forEach(([x, i]) => putBack(c.p.liaisons, x, i));
      c.gear();
    });
  }
  function swap(ctx, row, name) {
    const before = row.nom;
    E.applyFix(ctx.p, { type: '' , row }, info);   // rend la fiche du nouvel appareil disponible
    row.nom = name; row.remarque = ''; row.etat = ''; row.origine = '';
    const n = E.rename(ctx.p, row, before, name);
    ctx.gear(); toast(n ? 'Appareil remplacé, câblage mis à jour' : 'Appareil remplacé');
  }

  /* ---------- fenêtres ---------- */
  function dialog(cls, label) {
    const d = h('dialog', { class: 'pj-dialog ' + cls, 'aria-label': label });
    d.addEventListener('click', e => { if (e.target === d) d.close(); });
    d.addEventListener('keydown', e => e.stopPropagation());
    const leave = () => d.close();
    window.addEventListener('hashchange', leave);
    d.addEventListener('close', () => { window.removeEventListener('hashchange', leave); if (undoBar && d.contains(undoBar)) document.body.append(undoBar); d.remove(); });
    document.body.append(d);
    return d;
  }
  /** Question posée dans le site. Promesse : true si la personne confirme. */
  function askUser(text, yes, { danger = false, title = '' } = {}) {
    return new Promise(done => {
      const d = dialog('pj-confirm', title || text); let ok = false;
      const no = h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => d.close() }, 'Annuler');
      const go = h('button', { type: 'button', class: 'btn ' + (danger ? 'btn--danger' : 'btn--primary'), onclick: () => { ok = true; d.close(); } }, yes);
      fill(d, h('div', { class: 'pj-confirm__in' }, title ? h('h2', { class: 'pj-confirm__title' }, title) : null, h('p', { class: 'pj-confirm__text' }, text), h('div', { class: 'pj-confirm__foot' }, no, go)));
      d.addEventListener('close', () => done(ok));
      d.showModal(); (danger ? no : go).focus();
    });
  }
  const closer = d => h('button', { type: 'button', class: 'pj-close', 'aria-label': 'Fermer', onclick: () => d.close() }, '✕');

  /* ---------- besoin : le brief à gauche, une carte par exigence ---------- */
  const PENCIL = '<path d="M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4"/>', MARK = {
    '': '<path d="m6 12.500 4 4 8-9"/>', confirmer: '<path d="M12 7v5l3 2"/><circle cx="12" cy="12" r="8"/>', ecart: '<path d="M6 12h12"/>', vide: '' };
  const glyph = (cls, d) => { const t = h('span', { class: cls, 'aria-hidden': 'true' }); t.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; return t; };
  /** Zone de texte sans cadre, qui grandit avec son contenu (le double caché donne la hauteur). */
  function grow(cls, attrs, value, onText) {
    const ta = h('textarea', Object.assign({ rows: 1 }, attrs)), box = h('div', { class: 'pj-grow ' + cls }, ta);
    const sync = () => { box.dataset.v = ta.value; };
    ta.value = value || ''; sync();
    ta.addEventListener('input', () => { sync(); if (onText) onText(ta.value); });
    return { box, ta, set(v) { ta.value = v; sync(); } };
  }
  const enter = run => e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); run(); } };

  /** Les meilleures réponses du catalogue à une demande, celles qui vont avec le projet d'abord ; trois au plus. */
  function reponses(ctx, b) {
    const p = ctx.p, la = p.materiel.filter(r => r.nom.trim()), roles = new Set(la.flatMap(r => vue(r).roles)), niveau = params(p.piece).n || params(p.reco.split('?')[1] || '').n || 'essentiel';
    const l = E.solutions(b.exigence, catalogue().list, { fonctions, filtres, marques: [...new Set(la.map(r => (find(r) || {}).marque).filter(Boolean))], visio: roles.has('visio'), ports: id => (net.sw.get(id) || {}).ports || 0, parPort: id => ((regFit.switchs || {})[id] || {}).w || 0, canaux: (regFit.sans_fil || {}).canaux,
      phrases: id => ((facts[id] || {}).facts || []).concat(...((facts[id] || {}).extra || []).map(e => e.facts || [])), gout: id => { const g = gouts.get(id); return (g ? g.has(niveau) ? 3 : 1.5 : 0) + (la.some(r => (find(r) || {}).id === id) ? 4 : 0); } });
    const erreurs = q => { E.autoCable(q, info, regCable); return new Set(E.compat(q, info, regFit, nameOf, brandOf).list.filter(x => x.niveau === 'erreur' && x.sur !== 'switch').map(x => x.sur)); }, avant = erreurs(JSON.parse(JSON.stringify(p))), out = [], garde = [];
    for (const x of l.slice(0, 14)) {
      const q = JSON.parse(JSON.stringify(p)), ancien = aRemplacer(q, x.id); if (ancien) q.materiel.splice(q.materiel.indexOf(ancien), 1);
      if (!q.materiel.some(r => plain(r.nom) === plain(nameOf(x.id)))) q.materiel.push(E.create({ materiel: [{ nom: nameOf(x.id), qte: String(x.qte) }] }).materiel[0]);
      ([...erreurs(q)].some(e => !avant.has(e)) ? garde : out).push(x); if (out.length === 3) break;
    }
    return out.length ? out : garde.slice(0, 1).map(x => Object.assign({}, x, { manque: x.manque.concat('ne va pas avec le reste du projet') }));
  }
  /** Appareil proposé par le site pour la même fonction, que la demande du client vient remplacer. Écran et vidéoprojecteur montrent la même image. */
  const VUES = ['ecran', 'projecteur'], visuel = l => l.some(y => VUES.includes(y));
  const aRemplacer = (p, id) => { const mes = rolesDe(id), l = p.materiel.filter(r => { const v = vue(r).roles; return r.origine === 'reco' && !E.existant(r) && !r.lien && ((visuel(mes) && visuel(v)) || (v.some(y => mes.includes(y)) && (find(r) || {}).famille === (A.data().products.get(id) || {}).family)); }); return l.length === 1 && plain(l[0].nom) !== plain(nameOf(id)) ? l[0] : null; };
  const autreDemande = (p, r, b) => p.besoins.some(z => z !== b && E.lie(r, z.lien));
  const neufDe = (p, nom) => p.materiel.find(r => plain(r.nom) === plain(nom) && !E.existant(r));
  /** Retient une réponse : l'appareil rejoint le matériel, relié à la demande. « Annuler » ne défait que cela. */
  function retenir(ctx, b, x) {
    const p = ctx.p, nom = nameOf(x.id), etat = b.etat, lien = b.lien;
    b.lien = b.lien || Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    let row = neufDe(p, nom), texte = nom + ' retenu, déjà dans le matériel', avant = row && Object.assign({}, row), taille = x.taille ? x.qte + ' × ' + x.taille : '';
    const ancien = row ? null : aRemplacer(p, x.id);
    if (row && autreDemande(p, row, b)) {   // déjà pris par une autre demande : on en ajoute
      row.qte = String(E.qty(row) + x.qte); taille = [/×/.test(row.taille) ? row.taille : '', taille].filter(Boolean).join(', '); row.lien += ' ' + b.lien; texte = nom + ' : ' + row.qte + ' au total';
    } else {
      if (ancien) { avant = Object.assign({}, ancien); texte = nom + ' remplace ' + ancien.nom; E.applyFix(p, { type: 'remplacer', row: ancien, nom, qte: x.qte }, info); row = ancien; row.taille = ''; }
      else if (!row) { row = E.create({ materiel: [{ nom, qte: String(x.qte) }] }).materiel[0]; p.materiel.push(row); texte = nom + ' ajouté au matériel'; }
      if (E.qty(row) < x.qte) row.qte = String(x.qte);
      row.lien = b.lien; if (taille) taille = E.qty(row) + ' × ' + x.taille;
    }
    const pourquoi = (x.pourquoi || []).find(t => /juste au-dessus/.test(t));
    row.origine = ''; row.raison = pourquoi ? nom + '|' + pourquoi + '.' : ''; if (taille) row.taille = taille;
    if (!b.solution.trim()) b.etat = 'valide';
    settle(p); ctx.changed(); ctx.redraw();
    removed(ctx, texte, c => {
      const z = c.p.besoins.find(y => y.lien === b.lien), l = c.p.materiel.find(y => y === row) || c.p.materiel.find(y => plain(y.nom) === plain(nom) && E.lie(y, b.lien));
      if (z) { z.etat = etat; z.lien = lien; }
      if (l && avant) { if (plain(avant.nom) !== plain(l.nom)) E.applyFix(c.p, { type: 'remplacer', row: l, nom: avant.nom, qte: Number(avant.qte) || 1 }, info); Object.assign(l, avant); }
      else if (l) { const o = E.orphans(c.p, l); c.p.ports = c.p.ports.filter(y => !o.ports.includes(y)); c.p.liaisons = c.p.liaisons.filter(y => !o.liaisons.includes(y)); c.p.materiel = c.p.materiel.filter(y => y !== l); }
      settle(c.p); c.changed(); c.redraw();
    });
  }
  /** Ce que dit une demande, pour savoir si sa réponse tient encore quand on la réécrit. */
  const sens = t => { const y = E.typeDemande(t, fonctions); return JSON.stringify([E.reconnaitre(t, catalogue().list).map(x => [x.id, x.qte]), y, y && E.precisions(t, y.id, filtres)]); };
  /** Demande réécrite : ses appareils ne lui répondent plus. Ils restent, à remplacer. Renvoie ces lignes. */
  function delier(p, b) {
    const l = p.materiel.filter(r => E.lie(r, b.lien));
    for (const r of l) { r.lien = r.lien.split(' ').filter(x => x !== b.lien).join(' '); if (!r.lien && !E.existant(r)) r.origine = 'reco'; }
    b.etat = b.solution.trim() ? 'confirmer' : '';
    return l.filter(r => !r.lien && !E.existant(r));
  }
  /** Produits nommés dans une exigence : ajoutés au matériel et reliés à elle. Renvoie les noms ajoutés. */
  function demander(ctx, b, anciens = []) {
    const added = [], found = E.reconnaitre(b.exigence, catalogue().list);
    for (const x of found) {
      const nom = nameOf(x.id), same = ctx.p.materiel.filter(r => plain(r.nom) === plain(nom));
      b.lien = b.lien || Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
      const here = same.filter(E.existant).reduce((t, r) => t + E.qty(r), 0), mine = same.find(r => !E.existant(r));
      if (here >= x.qte) { same.find(E.existant).lien = b.lien; continue; }
      if (mine) { if (!E.demande(ctx.p, mine)) mine.lien = b.lien; else if (!E.lie(mine, b.lien)) { mine.lien += ' ' + b.lien; mine.qte = String(E.qty(mine) + x.qte - here); added.push(nom); continue; } if (E.qty(mine) < x.qte - here) { mine.qte = String(x.qte - here); added.push(nom); } mine.origine = ''; continue; }
      const mes = rolesDe(x.id), vieux = anciens.find(r => ctx.p.materiel.includes(r) && vue(r).roles.some(y => mes.includes(y)));
      if (vieux) { E.applyFix(ctx.p, { type: 'remplacer', row: vieux, nom, qte: x.qte - here || 1 }, info); Object.assign(vieux, { lien: b.lien, origine: '', raison: '', taille: '' }); }
      else ctx.p.materiel.push(E.create({ materiel: [{ nom, qte: String(x.qte - here), lien: b.lien }] }).materiel[0]);
      added.push(nom);
    }
    if (found.length && !b.solution.trim()) b.etat = 'valide';
    if (added.length) settle(ctx.p);
    return added;
  }
  const annonce = l => { if (l.length) toast(l.length > 1 ? l.length + ' appareils ajoutés au matériel' : l[0] + ' ajouté au matériel'); };
  function needs(ctx) {
    const list = h('ul', { class: 'pj-asks' }), tally = h('div', { class: 'pj-tally' });
    const count = () => {
      const n = ctx.p.besoins.length, k = ctx.p.besoins.filter(E.answered).length;
      fill(tally, n ? [h('span', null, k + ' sur ' + n + (n > 1 ? ' traitées' : ' traitée')), h('span', { class: 'pp-meter', 'aria-hidden': 'true' }, h('span', { class: 'pp-meter__bar', style: 'width:' + Math.round(k / n * 100) + '%' }))] : null);
      list.hidden = !n;
    };
    const card = b => {
      const li = h('li', { class: 'pj-ask' }), mark = h('button', { type: 'button', class: 'pj-ask__mark', onclick: () => {   // valide, ou revient en arrière
        const done = li.dataset.s === 'ok', text = !!b.solution.trim();
        b.etat = done ? (text ? 'confirmer' : '') : (text ? '' : 'valide');
        show(); count(); ctx.changed();
      } }), state = h('span', { class: 'pj-ask__state' }), gear = h('div', { class: 'pj-ask__gear' });
      /* Exigence qui est un matériel : reliée à sa ligne, ou à choisir dans le catalogue. */
      const link = () => {
        const rows = b.lien ? ctx.p.materiel.filter(r => E.lie(r, b.lien)) : [], miss = E.reconnaitre(b.exigence, catalogue().list).filter(x => !rows.some(r => plain(r.nom) === plain(nameOf(x.id))) && !ctx.p.materiel.some(r => plain(r.nom) === plain(nameOf(x.id))));
        const type = rows.length || miss.length ? null : E.typeDemande(b.exigence, fonctions), f = type && fonctions.find(x => x.id === type.id);
        const veut = rows.length || miss.length || type || b.etat || b.solution.trim() ? [] : filtres.filter(y => new RegExp(y.motif, 'i').test(b.exigence)).map(y => y.label), par = veut.length ? ctx.p.materiel.find(r => { const y = find(r); return y && veut.every(t => y.traits.includes(t)); }) : null;
        li.classList.toggle('is-gear', !!(rows.length || miss.length || type || par)); gear.hidden = !(rows.length || miss.length || type || par);
        fill(gear, rows.map(r => h('button', { type: 'button', class: 'pj-asked', title: 'Voir l\'appareil', onclick: () => sheet(ctx, r) }, tile(iconOf(r)), h('span', null, (E.existant(r) ? 'Déjà sur place : ' : 'Dans le matériel : ') + (E.qty(r) > 1 ? E.qty(r) + ' ' : '') + r.nom))),
          miss.length ? h('button', { type: 'button', class: 'btn btn--small', onclick: () => { annonce(demander(ctx, b)); show(); count(); ctx.changed(); } }, 'Ajouter ' + (miss.length > 1 ? 'ces ' + miss.length + ' appareils' : nameOf(miss[0].id)) + ' au matériel') : null,
          par ? h('button', { type: 'button', class: 'btn btn--small', onclick: () => { b.lien = b.lien || Date.now().toString(36) + Math.random().toString(36).slice(2, 6); par.lien = [par.lien, b.lien].filter(Boolean).join(' '); b.etat = 'valide'; show(); count(); ctx.changed(); } }, 'Déjà permis par ' + par.nom + ' : valider') : null,
          type ? proposition(type, f) : null);
      };
      /** Demande qui désigne un type d'appareil : la meilleure réponse, deux autres, et tout le catalogue. */
      const proposition = (type, f) => {
        const [x, ...autres] = b.etat === 'valide' || b.solution.trim() ? [] : reponses(ctx, b), tout = h('button', { type: 'button', class: 'pj-filters__more', onclick: () => picker(ctx, { pour: b, qte: type.qte, famille: f.familles[0] }) }, x ? 'Tout voir' : 'Choisir : ' + f.label.toLowerCase());
        if (!x) return b.etat === 'valide' || b.solution.trim() ? null : h('div', { class: 'pj-prop__a' }, h('span', null, 'Aucun appareil du catalogue ne répond à toute cette demande.'), tout);
        const n = nameOf(x.id), t = y => nameOf(y.id) + (y.taille ? ', ' + y.taille + ' pouces' : ''), deja = ctx.p.materiel.some(r => plain(r.nom) === plain(n) && !E.existant(r)), ancien = aRemplacer(ctx.p, x.id), dit = [...x.pourquoi.filter(y => y !== x.taille + ' pouces'), ...x.manque.map(m => 'À vérifier : ' + m)], hors = x.ignore && x.ignore.length ? h('p', { class: 'pj-prop__non' }, 'Non pris en compte : ' + x.ignore.join(', ')) : null;
        return h('div', { class: 'pj-prop' }, h('div', { class: 'pj-prop__un' }, tile(FAMILY_ICON[A.data().products.get(x.id).family]), h('div', null, h('p', { class: 'pj-prop__h' }, 'Le site propose'), h('button', { type: 'button', class: 'pj-prop__n', onclick: () => fiche(x.id, '') }, (x.qte > 1 ? x.qte + ' × ' : '') + t(x)), dit.length ? h('ul', { class: 'pj-prop__w' }, dit.map(y => h('li', null, y))) : null, hors)),
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => retenir(ctx, b, x) }, deja ? 'Retenir, déjà dans le matériel' : ancien ? 'Remplacer ' + ancien.nom : 'Ajouter au matériel'),
          h('details', { class: 'pj-prop__plus' }, h('summary', null, 'Autres choix'), h('div', { class: 'pj-prop__a' }, autres.map(y => h('button', { type: 'button', class: 'pj-prop__o', title: y.pourquoi.join(', ') || null, onclick: () => retenir(ctx, b, y) }, t(y))), tout)));
      };
      const show = () => {
        if (b.solution.trim() && b.etat === 'valide') b.etat = '';   // la réponse écrite prend le relais
        const text = !!b.solution.trim(), s = text ? b.etat || '' : b.etat === 'valide' ? '' : 'vide', had = state.querySelector('select');
        li.dataset.s = s || 'ok'; fill(mark, glyph('pj-ask__dot', s === 'vide' ? MARK[''] : MARK[s]));
        mark.setAttribute('aria-pressed', String(!s)); mark.setAttribute('aria-label', 'Exigence validée'); mark.title = s ? 'Valider' : 'Annuler la validation';
        if (!text) fill(state, h('span', { class: 'pj-pill' }, s ? 'Sans réponse' : 'Validé'));
        else if (had) had.value = s;
        else fill(state, h('select', { class: 'pj-pill', 'aria-label': 'État de la réponse', onchange: e => { b.etat = e.target.value; show(); ctx.changed(); } },
          [['', 'Validé'], ['confirmer', 'À confirmer'], ['ecart', 'Écart assumé']].map(([v, l]) => h('option', { value: v, selected: v === s }, l))));
        link();
      };
      const reply = grow('pj-ask__a', { 'aria-label': 'Solution proposée', placeholder: 'Votre réponse' }, b.solution, v => { b.solution = v; show(); count(); ctx.changed(); });
      const ask = grow('pj-ask__q', { 'aria-label': 'Exigence', placeholder: 'Exigence', onkeydown: enter(() => reply.ta.focus()) }, b.exigence, v => { b.exigence = v; ctx.changed(); });
      let before = b.exigence;
      ask.ta.addEventListener('focus', () => { before = b.exigence; });
      ask.ta.addEventListener('blur', () => { if (b.exigence === before) return; const change = b.lien && sens(before) !== sens(b.exigence), vieux = change ? delier(ctx.p, b) : []; before = b.exigence; const l = demander(ctx, b, vieux); annonce(l); if (change && !l.length) toast('Demande modifiée : sa réponse est à revoir'); show(); count(); ctx.changed(); });
      const del = h('button', { type: 'button', class: 'pj-close pj-ask__del', 'aria-label': 'Supprimer l\'exigence', onclick: () => {
        const at = ctx.p.besoins.indexOf(b);
        ctx.p.besoins.splice(at, 1); li.remove(); count(); ctx.changed(); next.ta.focus({ preventScroll: true });
        if ((b.exigence + b.solution).trim()) removed(ctx, 'Exigence supprimée' + (b.exigence ? ' : ' + short(b.exigence, 60) : ''), c => { putBack(c.p.besoins, b, at); c.changed(); c.redraw(); });
      } }, '✕');
      show();
      li.append(mark, h('div', { class: 'pj-ask__text' }, ask.box, gear, reply.box), state, del);
      return li;
    };
    const push = lot => { ctx.p.besoins.push(...lot); annonce(lot.flatMap(b => demander(ctx, b))); list.append(...lot.map(card)); count(); ctx.changed(); };
    const blank = o => Object.assign(Object.fromEntries(E.SCHEMA.besoins.map(c => [c, ''])), o);
    /** « écran 65" et caméra » : une demande par appareil, si chaque morceau en désigne un. */
    const morceaux = t => { const l = t.split(/\s*(?:[;,+]|\bet\b)\s*/i).filter(Boolean); return l.length > 1 && l.every(x => E.typeDemande(x, fonctions) || E.reconnaitre(x, catalogue().list).length) ? l : [t]; };
    const add = () => { const t = next.ta.value.trim(); if (t) { push(morceaux(t).map(x => blank({ exigence: x }))); next.set(''); } next.ta.focus(); };
    const next = grow('pj-add__text', { id: 'pj-ask-new', 'aria-label': 'Nouvelle exigence', 'aria-describedby': 'pj-ask-help', placeholder: 'Ajouter une demande', onkeydown: enter(() => add()), onpaste: e => {
      const c = e.clipboardData, table = c ? htmlTable(c.getData('text/html')) : '', text = table || (c ? c.getData('text/plain') : '');
      const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      if (lines.length < 2 && !table) return;
      e.preventDefault();
      const lot = table || /\t|^\s*\|.*\|\s*$/m.test(text) ? E.parseTable('besoins', text).rows : lines.map(l => blank({ exigence: l.replace(/^([-•*–]|\d+[.)])\s+/, '') }));
      if (lot.length) { toast(plural(lot.length, 'exigence ajoutée', 'exigences ajoutées')); push(lot.map(blank)); } else toast('Aucune ligne reconnue');
    } });
    list.append(...ctx.p.besoins.map(card)); count();
    return partie('Demandes précises du client', 'Par exemple : compatible Teams, ou un modèle précis.', tally, list,
      h('div', { class: 'pj-add' }, next.box, h('button', { type: 'button', class: 'btn btn--small', onclick: add }, 'Ajouter')),
      h('p', { class: 'visually-hidden', id: 'pj-ask-help' }, 'Entrée pour ajouter.'));
  }

  /* ---------- pièces jointes ---------- */
  const CLIP = '<path d="m20 11.500-8.200 8.200a5 5 0 0 1-7.100-7.100l8.500-8.500a3.400 3.400 0 0 1 4.800 4.800l-8.400 8.400a1.700 1.700 0 0 1-2.400-2.400l7.700-7.700"/>', PAGE = '<path d="M6 3h8l4 4v14H6zM14 3v4h4"/>';
  const weight = n => n < 1024 * 1024 ? Math.max(1, Math.round(n / 1024)) + ' Ko' : (n / 1048576).toLocaleString('fr-FR', { maximumFractionDigits: 1 }) + ' Mo';
  /** Lignes d'un tableau joint, si ses titres de colonnes sont reconnus ; sans celles déjà présentes. */
  function readSheets(p, key, sheets) {
    const id = key === 'besoins' ? 'exigence' : 'nom', tag = r => plain(r[id]) + '|' + plain(r.lot || '');
    const found = sheets.map(rows => rows.slice(0, 12).map((_, i) => E.parseTable(key, rows.slice(i).map(l => l.map(c => c.replace(/\s+/g, ' ')).join('\t')).join('\n'))).reduce((a, b) => b.head > a.head ? b : a, { head: 0, rows: [] }));
    const best = Math.max(0, ...found.map(f => f.head)), seen = new Set(p[key].map(tag));
    return best ? found.filter(f => f.head === best).flatMap(f => f.rows).filter(r => r[id].trim() && !seen.has(tag(r)) && seen.add(tag(r))) : [];
  }
  function attach(ctx, key) {
    const box = h('ul', { class: 'pj-files__list' });
    const draw = async () => {
      let l = []; try { l = await F.list(ctx.p.id); } catch { /* stockage indisponible : signalé à l'ajout */ }
      box.hidden = !l.length;
      fill(box, l.map(x => h('li', { class: 'pj-file' }, h('button', { type: 'button', class: 'pj-file__open', onclick: () => F.open(x) }, glyph('pj-file__icon', PAGE), h('span', { class: 'pj-file__name' }, x.nom), h('span', { class: 'pj-file__size' }, weight(x.taille))),
        h('button', { type: 'button', class: 'pj-close pj-ask__del', 'aria-label': 'Retirer ' + x.nom, onclick: async () => {
          await F.remove(x.id); draw();
          removed(ctx, x.nom + ' retiré', async c => { try { await F.add(c.p.id, new File([x.blob], x.nom)); } catch { toast('Ce fichier n\'a pas pu être remis'); } c.redraw(); });
        } }, '✕'))));
    };
    const take = async files => {
      let n = 0, rows = [];
      for (const f of files) {
        try { await F.add(ctx.p.id, f); n++; } catch (err) { toast(f.name + ' : ' + ((err && err.message) || 'fichier refusé')); continue; }
        try { const s = await F.sheets(f); if (s) { const add = readSheets(ctx.p, key, s); ctx.p[key].push(...add); rows.push(...add); if (key === 'besoins') add.forEach(b => demander(ctx, b)); } } catch { /* joint, mais pas lisible comme tableau */ }
      }
      if (!box.isConnected) { if (live && live.p.id === ctx.p.id) live.redraw(); return; }   // on a changé d'onglet entre-temps
      if (n) toast(plural(n, 'fichier joint', 'fichiers joints') + (rows.length ? ', ' + (key === 'besoins' ? plural(rows.length, 'exigence ajoutée', 'exigences ajoutées') : plural(rows.length, 'matériel ajouté', 'matériels ajoutés')) : ''));
      if (!rows.length) draw(); else if (key === 'materiel') ctx.gear(); else { ctx.changed(); ctx.redraw(); }
    };
    const input = h('input', { type: 'file', multiple: true, class: 'visually-hidden', tabindex: '-1', 'aria-hidden': 'true', onchange: e => { const l = [...e.target.files]; e.target.value = ''; take(l); } });
    draw();
    return h('div', { class: 'pj-files' }, box, h('button', { type: 'button', class: 'btn btn--small pj-files__add', onclick: () => input.click() }, glyph('pj-file__icon', CLIP), 'Joindre un fichier'), input,
      h('p', { class: 'pp-note' }, key === 'besoins' ? 'Un tableau Excel ou CSV ajoute aussi ses demandes.' : 'Un tableau Excel ou CSV ajoute aussi son matériel.'));
  }

  /** Nom, client et date : modifiables depuis le crayon du titre. */
  function infos(ctx) {
    const avant = [ctx.p.nom, ctx.p.client, ctx.p.echeance], d = dialog('pj-sheet', 'Infos du projet'), on = () => { ctx.changed(); ctx.title(); };
    fill(d, h('div', { class: 'pj-sheet__in' }, h('header', { class: 'pj-sheet__head' }, h('h2', { class: 'pj-sheet__title' }, 'Infos du projet'), closer(d)),
      [{ key: 'nom', label: 'Nom du projet' }, { key: 'client', label: 'Client ou lieu' }, { key: 'echeance', label: 'Fin du projet', type: 'date' }].map(f => field(ctx.p, f, on))),
      h('footer', { class: 'pj-sheet__foot' }, h('button', { type: 'button', class: 'btn btn--primary', onclick: () => d.close() }, 'Terminé')));
    d.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); d.close(); } });
    d.addEventListener('cancel', () => { [ctx.p.nom, ctx.p.client, ctx.p.echeance] = avant; on(); });
    d.showModal(); const n = d.querySelector('input'); n.focus(); n.select();
  }

  /** Descriptif d'un appareil du projet. */
  /** Caractéristiques d'un produit, sans redite ni répétition du type. */
  const lignes = x => { const f = facts[x.id] || {}; return E.sansRedite((f.facts || []).concat((f.extra || []).flatMap(e => e.facts || []))).filter(t => bare(t) !== bare(x.sub) && !(capacite(x.id) && /^Budget PoE [\d\s]+W$/.test(t))); };
  const origine = x => ['Source : ' + A.productSourceLabel(x.p) + (x.p.status === 'draft' ? ', à valider' : '') + '. ', x.p.url ? h('a', { href: x.p.url, target: '_blank', rel: 'noopener' }, 'Fiche constructeur') : null];
  /** Liste des produits proches ; open(y) lance la comparaison. */
  const proches = (list, open) => list.length ? h('section', { class: 'pj-near' }, h('h3', { class: 'pj-sheet__h' }, 'Comparer avec un produit similaire'),
    h('ul', { class: 'pj-near__list' }, list.slice(0, 4).map(y => h('li', null, h('button', { type: 'button', class: 'pj-near__item', 'aria-label': 'Comparer avec ' + y.value, onclick: () => open(y) },
      h('span', { class: 'pj-near__id' }, h('span', { class: 'pj-near__name' }, y.value), h('span', { class: 'pj-near__type' }, capacite(y.id) || y.sub)), h('span', { class: 'pj-near__go', 'aria-hidden': 'true' }, 'Comparer')))))) : null;
  /** Deux produits côte à côte dans la fenêtre d. choose : { verbe, faire(y) } ; back : retour à la fiche. */
  function comparer(d, x, list, y, choose, back) {
    d.classList.add('is-compare');
    const go = z => comparer(d, x, list, z, choose, back), two = [x, y];
    const row = (title, cell) => [h('tr', { class: 'pj-vs__t' }, h('th', { colspan: '2', scope: 'colgroup' }, title)), h('tr', null, two.map(z => h('td', null, cell(z))))];
    const rows = E.comparaison(two.map(lignes), criteres).sort((a, b) => b.diff - a.diff);
    fill(d, h('div', { class: 'pj-sheet__in' },
      h('header', { class: 'pj-sheet__head' }, h('button', { type: 'button', class: 'btn btn--small', onclick: () => { d.classList.remove('is-compare'); back(); } }, '← Retour à la fiche'), closer(d)),
      h('label', { class: 'pj-vs__pick' }, h('span', null, 'Comparer ' + x.value + ' avec'), h('select', { onchange: e => go(list.find(z => z.id === e.target.value)) }, list.map(z => h('option', { value: z.id, selected: z.id === y.id ? true : null }, z.value)))),
      h('table', { class: 'pj-vs' }, h('caption', { class: 'visually-hidden' }, 'Comparaison de ' + x.value + ' et ' + y.value),
        h('thead', null, h('tr', null, two.map((z, i) => h('th', { scope: 'col' }, h('span', { class: 'pj-vs__who' }, i ? 'Similaire' : choose && choose.actuel || 'Produit choisi'), h('span', { class: 'pj-vs__name' }, z.value), h('span', { class: 'pj-vs__type' }, z.sub))))),
        h('tbody', null, two.some(z => capacite(z.id)) ? row('Ports et PoE', z => capacite(z.id) || 'Non précisé') : null,
          rows.map(r => [h('tr', { class: 'pj-vs__t' + (r.diff ? ' is-diff' : '') }, h('th', { colspan: '2', scope: 'colgroup' }, r.label, r.diff ? null : h('span', { class: 'cmp-same' }, 'identique'))),
            h('tr', { class: r.diff ? 'is-diff' : 'is-same' }, r.cells.map(l => h('td', null, l.length ? h('ul', { class: 'pj-vs__facts' }, l.map(x => h('li', { class: r.diff && !x.commun ? 'cmp-diff' : null }, x.t))) : h('span', { class: 'muted' }, 'Non précisé'))))]),
          h('tr', { class: 'pj-vs__srcs' }, two.map(z => h('td', null, h('span', { class: 'pj-vs__src' }, origine(z)))))))),
      h('footer', { class: 'pj-sheet__foot' }, choose ? h('button', { type: 'button', class: 'btn btn--primary', onclick: () => { d.close(); choose.faire(y); } }, choose.verbe + ' ' + y.value) : null,
        h('button', { type: 'button', class: 'btn' + (choose ? ' btn--ghost' : ' btn--primary'), onclick: () => d.close() }, choose && choose.garder ? 'Garder ' + x.value : 'Fermer')));
    d.querySelector('.pj-sheet__in').scrollTop = 0;
    d.querySelector('.pj-vs__pick select').focus({ preventScroll: true });
  }
  /** Fiche d'un produit du catalogue, dans une fenêtre, sans changer de page. choose : { verbe, faire(id), garder, parmi, ajouter } */
  async function fiche(id, note, choose = null) {
    await (ready = ready || loadBook());
    const x = catalogue().list.find(y => y.id === id);
    if (!x) return;
    const d = dialog('pj-sheet', x.value), list = lignes(x), near = E.similar(catalogue().list, x).filter(y => !choose || !choose.parmi || choose.parmi.includes(y.id));
    const show = () => fill(d, h('div', { class: 'pj-sheet__in' },
      h('header', { class: 'pj-sheet__head' }, tile(FAMILY_ICON[x.famille]), closer(d)),
      h('h2', { class: 'pj-sheet__title' }, x.value), h('p', { class: 'pj-sheet__type' }, x.sub),
      note ? h('section', null, h('h3', { class: 'pj-sheet__h' }, 'Pourquoi ce choix'), h('p', { class: 'pj-sheet__why' }, note)) : null,
      h('section', null, h('h3', { class: 'pj-sheet__h' }, 'Caractéristiques'), list.length || capacite(id) ? h('ul', { class: 'pj-facts' }, (capacite(id) ? [capacite(id)] : []).concat(cameraDe(id) || [], list).map(t => h('li', null, t))) : h('p', { class: 'muted' }, 'Aucune caractéristique saisie pour ce produit.')),
      blocPorts(x),
      proches(near, y => comparer(d, x, near, y, choose, show)),
      h('p', { class: 'pp-note' }, origine(x))),
      h('footer', { class: 'pj-sheet__foot' }, choose && choose.ajouter ? h('button', { type: 'button', class: 'btn btn--primary', onclick: () => { d.close(); choose.faire(x); } }, choose.ajouter) : null,
        h('button', { type: 'button', class: 'btn' + (choose && choose.ajouter ? ' btn--ghost' : ' btn--primary'), onclick: () => d.close() }, 'Fermer')));
    show(); d.showModal();
  }
  function sheet(ctx, row) {
    const x = find(row), d = dialog('pj-sheet', row.nom || 'Appareil');
    const list = x ? lignes(x) : [], voisins = x ? E.similar(catalogue().list, x).slice(0, 24) : [], non = x ? verdicts(ctx, row) : null, near = voisins.filter(y => !non(y.id).length), cap = x && capacite(x.id);
    const names = [row.nom, ...row.reperes.split(/[,;]/).map(y => y.trim())].filter(Boolean), me = n => names.some(y => plain(y) === plain(n));
    const wires = [...ctx.p.ports.filter(r => me(r.materiel)).map(r => [((ctx.p.switchs.find(y => y.nom === r.sw) || ctx.p.switchs[0] || {}).nom || 'Réseau') + (r.port ? ', ' + r.port : ''), r.poe]),
      ...ctx.p.liaisons.filter(l => me(l.de) || me(l.vers)).map(l => [me(l.de) ? l.vers : l.de, l.cable])];
    const free = x ? null : [
      field(row, { key: 'nom', label: 'Nom' }, () => { row.origine = ''; ctx.gear(); }),
      field(row, { key: 'remarque', label: 'Descriptif', long: true, rows: 4 }, () => { row.origine = ''; ctx.gear(); })];
    if (free) { let before = row.nom; free[0].addEventListener('focusin', () => { before = row.nom; }); free[0].addEventListener('focusout', () => { if (E.rename(ctx.p, row, before, row.nom)) ctx.gear(); before = row.nom; }); }
    const choose = { verbe: 'Remplacer par', actuel: 'Dans le projet', garder: true, faire: y => swap(ctx, row, y.value) };
    const show = () => fill(d, h('div', { class: 'pj-sheet__in' },
      h('header', { class: 'pj-sheet__head' }, tile(iconOf(row)), closer(d)),
      x ? [h('h2', { class: 'pj-sheet__title' }, row.nom), h('p', { class: 'pj-sheet__type' }, x.sub)] : h('h2', { class: 'pj-sheet__title' }, 'Appareil hors catalogue'),
      free,
      E.demande(ctx.p, row) ? h('p', { class: 'pj-here pj-here--ask' }, 'Demandé par le client : « ' + short(ctx.p.besoins.filter(b => E.lie(row, b.lien)).map(b => b.exigence).join(' » et « '), 120) + ' »') : null,
      E.raisonDe(row) ? h('p', { class: 'pj-sheet__why' }, h('b', null, 'Pourquoi ce choix : '), E.raisonDe(row)) : null,
      list.length || cap ? h('ul', { class: 'pj-facts' }, (cap ? [cap] : []).concat(x && cameraDe(x.id) || [], list).map(t => h('li', null, t))) : null,
      blocPorts(x),
      wires.length ? h('section', null, h('h3', { class: 'pj-sheet__h' }, 'Branché à'), h('ul', { class: 'pj-wires' }, wires.map(([a, b]) => h('li', null, h('span', null, a), b ? h('span', { class: 'muted' }, b) : null)))) : null,
      h('label', { class: 'pj-check' }, h('input', { type: 'checkbox', checked: E.existant(row), onchange: e => { row.fourni = e.target.checked ? 'client' : ''; row.origine = ''; ctx.gear(); } }), h('span', null, 'Déjà sur place, conservé')),
      proches(near, y => comparer(d, x, near, y, choose, show)),
      voisins.length > near.length ? h('p', { class: 'pp-note' }, near.length ? plural(voisins.length - near.length, 'modèle proche écarté : il ne va pas', 'modèles proches écartés : ils ne vont pas') + ' avec le reste du projet.' : 'Aucun modèle proche ne va avec le reste du projet.') : null,
      x ? h('p', { class: 'pp-note' }, 'Source : ' + A.productSourceLabel(x.p) + (x.p.status === 'draft' ? ', à valider' : '') + '. ', x.p.url ? h('a', { href: x.p.url, target: '_blank', rel: 'noopener' }, 'Fiche constructeur') : h('a', { href: '#/produits/' + encodeURIComponent(x.id) }, 'Fiche complète')) : null),
      h('footer', { class: 'pj-sheet__foot' }, stepper(row, () => ctx.gear(), () => { d.close(); drop(ctx, row); }),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => { d.close(); const f = fonctions.find(y => y.id === row.fonction); picker(ctx, { replace: row, famille: !x && f ? f.familles[0] : '' }); } }, 'Remplacer'),
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { d.close(); drop(ctx, row); } }, 'Retirer')));
    show(); d.showModal();
  }

  /** Choix dans le catalogue : recherche, filtres, cartes. replace : ligne à remplacer. */
  function picker(ctx, { replace = null, famille = '', existant = false, pour = null, qte = 1 } = {}) {
    const titre = replace ? 'Remplacer ' + replace.nom : existant ? 'Matériel déjà sur place' : 'Choisir du matériel', d = dialog('pj-picker', titre);
    const base = replace ? find(replace) : null, all = catalogue().list, PAGE = 24, F = A.data().families;
    const none = () => ({ groupe: '', famille: '', marques: [], traits: [], poe: 0, budget: 0 });
    const non = replace ? verdicts(ctx, replace) : () => [];
    let sel = Object.assign(none(), base ? { groupe: base.groupe, famille: base.famille } : famille ? { groupe: (F.get(famille) || {}).group || '', famille } : {}), shown = PAGE, brands = false, hits = [], last = [];
    const input = h('input', { class: 'pj-picker__search', type: 'search', placeholder: 'Marque, modèle ou type d\'appareil', 'aria-label': 'Rechercher un appareil', autocomplete: 'off', spellcheck: 'false', enterkeyhint: 'search' });
    const chips = h('div', { class: 'pj-chips', role: 'group', 'aria-label': 'Familles' }), grid = h('ul', { class: 'pj-cards' }), foot = h('footer', { class: 'pj-picker__foot' });
    const side = h('aside', { class: 'pj-filters', 'aria-label': 'Filtres' }), bar = h('div', { class: 'pj-active' }), count = h('p', { class: 'pj-active__n', 'aria-live': 'polite' });
    const body = h('div', { class: 'pj-picker__body' }, bar, grid);
    const inProject = v => ctx.p.materiel.find(r => plain(r.nom) === plain(v) && E.existant(r) === existant), deja = v => existant ? null : ctx.p.materiel.find(r => plain(r.nom) === plain(v) && E.existant(r));
    const famLabel = k => (F.get(k) || {}).label || k;
    if (pour && !pour.lien) pour.lien = Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const put = (name, lot) => {
      if (replace) { d.close(); swap(ctx, replace, name); return; }
      { const it = pour && all.find(y => y.value === name); if (it) { d.close(); retenir(ctx, pour, { id: it.id, qte, taille: 0 }); return; } }
      ctx.p.materiel.push(E.create({ materiel: [{ nom: name, qte: String(qte), lot, fourni: existant ? 'client' : '', lien: pour ? pour.lien : '' }] }).materiel[0]);
      if (pour && !pour.solution.trim()) pour.etat = 'valide';
      ctx.gear(); draw(false);
      const c = [...grid.querySelectorAll('.pj-card')].find(y => y.dataset.nom === name), plus = c && c.querySelectorAll('.pj-step button');
      if (plus && plus.length) plus[plus.length - 1].focus({ preventScroll: true });
    };
    ctx.onGear = done => { last = done; };
    ctx.onBack = () => draw(false);
    /** Dernier changement, ou premier point qui ne va pas, sans quitter la fenêtre. */
    const notice = () => {
      if (last.length) return h('span', { class: 'pj-picker__note pj-picker__note--ok' }, 'Adapté : ' + change(last[0]) + '.');
      const l = fit(ctx.p).list.filter(x => x.niveau !== 'info');
      return l.length ? h('span', { class: 'pj-picker__note' }, l[0].texte + (l.length > 1 ? ' (' + (l.length - 1) + ' autre' + (l.length > 2 ? 's' : '') + ')' : '')) : null;
    };
    const panel = on => { d.classList.toggle('is-filtering', on); side.scrollTop = 0; footer(); draw(false); };
    const footer = () => {
      const n = ctx.p.materiel.filter(r => E.existant(r) === existant).reduce((t, r) => t + E.qty(r), 0);
      if (d.classList.contains('is-filtering')) { fill(foot, h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => clear() }, 'Effacer'), h('button', { type: 'button', class: 'btn btn--primary', onclick: () => panel(false) }, hits.length ? 'Voir ' + plural(hits.length, 'appareil', 'appareils') : 'Aucun appareil')); return; }
      fill(foot, h('div', { class: 'pj-picker__state', 'aria-live': 'polite' }, h('span', null, replace ? 'Le câblage suivra le nouvel appareil.' : existant ? plural(n, 'appareil déjà sur place', 'appareils déjà sur place') : plural(n, 'appareil dans le projet', 'appareils dans le projet')), replace || existant ? null : notice()), h('button', { type: 'button', class: 'btn' + (replace ? '' : ' btn--primary'), onclick: () => d.close() }, replace ? 'Annuler' : 'Terminer'));
    };
    const cardOf = x => {
      const row = inProject(x.value), f = (facts[x.id] || {}).facts || [], cap = capacite(x.id), bad = non(x.id);
      return h('li', { class: 'pj-card' + (row && !replace ? ' is-in' : ''), 'data-nom': x.value, 'data-non': bad.length ? '1' : null },
        h('div', { class: 'pj-card__top' }, tile(FAMILY_ICON[x.famille]), h('div', { class: 'pj-card__id' }, h('h3', { class: 'pj-card__name' }, h('button', { type: 'button', class: 'pj-card__open', onclick: () => fiche(x.id, '', { verbe: replace ? 'Choisir' : 'Ajouter', ajouter: inProject(x.value) ? '' : replace ? 'Choisir' : 'Ajouter au projet', faire: y => { if (inProject(y.value)) toast(y.value + ' est déjà dans le projet'); else put(y.value, y.groupe); } }) }, x.value)), h('p', { class: 'pj-card__type' }, x.sub), deja(x.value) ? h('p', { class: 'pj-here' }, 'Déjà sur place : ' + E.qty(deja(x.value))) : null)),
        bad.length ? h('p', { class: 'pj-card__non' }, h('strong', null, 'Non compatible'), bad[0]) : h('ul', { class: 'pj-card__facts' }, (cap ? [cap] : []).concat(f.filter(t => bare(t) !== bare(x.sub) && !(cap && /^Budget PoE [\d\s]+W$/.test(t)))).slice(0, 3).map(t => h('li', null, t))),
        h('div', { class: 'pj-card__act' }, row && !replace && !pour ? stepper(row, () => { ctx.gear(); footer(); }, () => { drop(ctx, row); draw(false); })
          : h('button', { type: 'button', class: 'btn btn--small' + (bad.length ? ' btn--ghost' : ''), 'aria-label': (replace ? 'Choisir ' : 'Ajouter ') + x.value + (bad.length ? ' quand même' : ''), disabled: replace && plain(replace.nom) === plain(x.value), onclick: () => put(x.value, x.groupe) }, bad.length ? 'Choisir quand même' : replace || pour ? 'Choisir' : 'Ajouter')));
    };
    const set = patch => { Object.assign(sel, patch); if (sel.famille !== 'switch-reseau') sel.poe = sel.budget = 0; shown = PAGE; draw(); };
    const clear = () => { sel = none(); shown = PAGE; draw(); };
    const toggle = (k, v) => set({ [k]: sel[k].includes(v) ? sel[k].filter(x => x !== v) : [...sel[k], v] });
    /** Suite de la liste, ajoutée en arrivant en bas. */
    const end = h('li', { class: 'pj-cards__end', 'aria-hidden': 'true' });
    const more = () => { if (shown >= hits.length) return; const next = hits.slice(shown, shown + PAGE); shown += PAGE; next.forEach(x => grid.insertBefore(cardOf(x), end)); };
    const eye = 'IntersectionObserver' in window ? new IntersectionObserver(l => { if (l.some(x => x.isIntersecting)) { more(); eye.unobserve(end); eye.observe(end); } }, { root: body, rootMargin: '600px' }) : null;
    if (!eye) body.addEventListener('scroll', () => { if (body.scrollTop + body.clientHeight > body.scrollHeight - 600) more(); });
    d.addEventListener('close', () => { ctx.onGear = ctx.onBack = null; if (eye) eye.disconnect(); });

    function drawSide(pool) {
      const n = (k, test) => E.filter(pool, sel, k).filter(test).length;
      const line = (key, on, label, total, click, cls = '') => h('button', { type: 'button', class: 'pj-filter ' + cls, 'data-k': key, 'aria-pressed': String(on), onclick: click }, h('span', { class: 'pj-filter__l' }, label), h('span', { class: 'pj-filter__n' }, String(total)));
      const block = (title, rows, cls = '') => rows.length ? h('section', { class: 'pj-filters__b ' + cls }, h('h3', { class: 'pj-filters__h' }, title), rows) : null;
      const open = E.filter(pool, Object.assign({}, sel, { groupe: '', famille: '' }));
      const types = [line('g|', !sel.groupe, 'Tout', open.length, () => set({ groupe: '', famille: '' })), ...GROUPS.flatMap(g => [
        line('g|' + g, sel.groupe === g && !sel.famille, g, open.filter(x => x.groupe === g).length, () => set({ groupe: g, famille: '' })),
        ...(sel.groupe === g ? famsOf(g).map(k => line('f|' + k, sel.famille === k, famLabel(k), open.filter(x => x.famille === k).length, () => set({ famille: sel.famille === k ? '' : k }), 'pj-filter--sub')) : [])])];
      const traits = filtres.map(f => [f.label, n('', x => x.traits.includes(f.label))]).filter(([t, c]) => sel.traits.includes(t) || (c && c < hits.length));
      const free = E.filter(pool, sel, 'marques'), by = new Map();
      free.forEach(x => by.set(x.marque, (by.get(x.marque) || 0) + 1));
      sel.marques.forEach(m => { if (!by.has(m)) by.set(m, 0); });
      const marques = [...by].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'fr')), few = brands ? marques.slice().sort((a, b) => a[0].localeCompare(b[0], 'fr')) : marques.filter((m, i) => i < 7 || sel.marques.includes(m[0]));
      const steps = (k, list, unit) => list.map(v => [v, n(k, x => x[k] >= v)]).filter(([v, c]) => c || sel[k] === v).map(([v, c]) => line(k + '|' + v, sel[k] === v, v + unit, c, () => set({ [k]: sel[k] === v ? 0 : v }), 'pj-filter--check'));
      const sw = sel.famille === 'switch-reseau';
      const focus = side.contains(document.activeElement) ? document.activeElement.dataset.k : null, y = side.scrollTop;
      fill(side, block('Type d\'appareil', types, 'pj-filters__b--types'),
        sw ? block('Ports PoE', steps('poe', [8, 24, 48], ' ports ou plus')) : null, sw ? block('Budget PoE', steps('budget', [200, 400, 700], ' W ou plus')) : null,
        block('Caractéristiques', traits.map(([t, c]) => line('t|' + t, sel.traits.includes(t), t, c, () => toggle('traits', t), 'pj-filter--check'))),
        marques.length > 1 || sel.marques.length ? block('Marque', [...few.map(([m, c]) => line('m|' + m, sel.marques.includes(m), m, c, () => toggle('marques', m), 'pj-filter--check')),
          marques.length > few.length || brands ? h('button', { type: 'button', class: 'pj-filters__more', 'data-k': 'plus', onclick: () => { brands = !brands; drawSide(pool); } }, brands ? 'Réduire' : 'Toutes les marques (' + marques.length + ')') : null]) : null);
      side.scrollTop = y;
      const back = focus && [...side.querySelectorAll('[data-k]')].find(x => x.dataset.k === focus); if (back) back.focus({ preventScroll: true });
    }
    const famsOf = g => [...new Set(all.filter(x => x.groupe === g).map(x => x.famille))].sort((a, b) => famLabel(a).localeCompare(famLabel(b), 'fr'));
    function draw(top = true) {
      const q = input.value.trim(), pool = E.rank(all, q, synonyms);
      hits = E.filter(pool, sel);
      if (base && !q) { const pres = E.similar(all, base), rang = x => { const i = pres.indexOf(x); return i < 0 ? 1e4 : i; }; hits = hits.slice().sort((a, b) => rang(a) - rang(b)); }   // les plus proches de l'appareil actuel d'abord
      if (replace) { const ok = hits.filter(x => !non(x.id).length); hits = ok.concat(hits.filter(x => non(x.id).length)).filter(x => !base || x.id !== base.id); }   // les remplaçants qui vont avec le projet d'abord
      const chip = (on, label, click, cls = '') => h('button', { type: 'button', class: 'pj-chip ' + cls, 'aria-pressed': String(on), onclick: click }, label);
      const extra = [...sel.marques.map(m => [m, () => toggle('marques', m)]), ...sel.traits.map(t => [t, () => toggle('traits', t)]),
        ...(sel.poe ? [[sel.poe + ' ports PoE ou plus', () => set({ poe: 0 })]] : []), ...(sel.budget ? [[sel.budget + ' W PoE ou plus', () => set({ budget: 0 })]] : [])];
      const x1 = chips.firstElementChild ? chips.firstElementChild.scrollLeft : 0;
      fill(chips, h('div', { class: 'pj-chips__row' }, h('button', { type: 'button', class: 'pj-chip pj-chip--filters', 'aria-expanded': String(d.classList.contains('is-filtering')), onclick: () => panel(!d.classList.contains('is-filtering')) }, 'Filtres' + (extra.length ? ' (' + extra.length + ')' : '')),
        [['', 'Tout'], ...GROUPS.map(g => [g, g])].map(([g, l]) => chip(sel.groupe === g, l, () => set({ groupe: g, famille: '' })))),
        sel.groupe ? h('div', { class: 'pj-chips__row' }, famsOf(sel.groupe).map(k => chip(sel.famille === k, famLabel(k), () => set({ famille: sel.famille === k ? '' : k }), 'pj-chip--sub'))) : null);
      chips.firstElementChild.scrollLeft = x1;
      drawSide(pool);
      const label = sel.famille ? [[famLabel(sel.famille), () => set({ famille: '' })]] : sel.groupe ? [[sel.groupe, () => set({ groupe: '' })]] : [], tags = label.concat(extra);
      count.textContent = hits.length ? plural(hits.length, 'appareil', 'appareils') : 'Aucun appareil';
      if (bar.firstChild !== count) bar.append(count);
      while (count.nextSibling) count.nextSibling.remove();
      bar.append(...tags.map(([l, off]) => h('button', { type: 'button', class: 'pj-tag', 'aria-label': 'Enlever le filtre ' + l, onclick: off }, l, h('span', { 'aria-hidden': 'true' }, '✕'))), ...(tags.length > 1 ? [h('button', { type: 'button', class: 'pj-filters__more', onclick: clear }, 'Tout effacer')] : []));
      const exact = q && pool.some(x => plain(x.value) === plain(q)), away = pool.length - hits.length;
      fill(grid, hits.slice(0, shown).map(cardOf), end,
        tags.length && away && (q || !hits.length) ? h('li', { class: 'pj-cards__more' }, h('button', { type: 'button', class: 'btn', onclick: clear }, q ? 'Voir ' + plural(away, 'autre résultat', 'autres résultats') + ' hors de ces filtres' : 'Effacer les filtres')) : null,
        q && !exact ? h('li', { class: 'pj-cards__more' }, h('p', null, pool.length ? 'Vous ne le trouvez pas ?' : 'Cet appareil n\'est pas au catalogue.'), h('button', { type: 'button', class: 'btn', onclick: () => { put(q, ''); } }, (replace ? 'Utiliser « ' : 'Ajouter « ') + q + ' » quand même')) : null);
      if (eye) { eye.unobserve(end); eye.observe(end); }
      footer();
      if (top) body.scrollTop = 0;
    }
    input.addEventListener('input', () => { shown = PAGE; d.classList.remove('is-filtering'); draw(); });
    fill(d, h('header', { class: 'pj-picker__head' }, h('div', { class: 'pj-picker__title' }, h('h2', null, titre), closer(d)), input, chips), h('div', { class: 'pj-picker__main' }, side, body), foot);
    d.addEventListener('close', () => ctx.redraw());
    draw(); const avant = document.activeElement; d.addEventListener('close', () => { const l = avant && avant.isConnected ? avant : [...document.querySelectorAll('#page-root button')].find(b => avant && b.textContent === avant.textContent); if (l) l.focus({ preventScroll: true }); }); d.showModal(); if (!window.matchMedia('(pointer: coarse)').matches) input.focus();
  }
  /** Partie de la page Besoin : titre, aide d'une ligne, outils à droite, contenu. */
  const partie = (titre, aide, outils, ...kids) => h('section', { class: 'pj-partie' }, h('div', { class: 'pj-partie__head' }, h('div', null, h('h2', { class: 'mod-h' }, titre), aide ? h('p', { class: 'pj-partie__aide' }, aide) : null), outils || null), ...kids);

  /* ---------- la salle : type, dimensions, matériel en place, et ce qu'il faut installer ---------- */
  const GENRES = [['reunion', 'Autour d\'une table', 'salle-moyenne'], ['u', 'En U', 'salle-moyenne'], ['formation', 'Formation', 'formation'], ['conference', 'Conférence', 'conference'], ['autre', 'Stand, salles divisibles', '']];
  const params = t => Object.fromEntries(new URLSearchParams(t));
  /** Salle du projet : réglée ici, sinon déduite des réponses déjà données, sinon une salle de réunion courante. */
  function pieceDe(p, D) {
    const x = params(p.piece), r = params(p.reco.split('?')[1] || ''), m2 = Number(r.superficie_salle);
    const s = x.genre ? x : r.type ? { genre: { conf: 'conference', reunion: 'reunion' }[r.type] || 'autre', jauge: r.jauge, longueur: r.longueur || (m2 ? Math.sqrt(m2 * 1.5) : ''), largeur: r.largeur || (m2 ? Math.sqrt(m2 / 1.5) : '') } : { genre: 'reunion' };
    const g = GENRES.find(y => y[0] === s.genre) || GENRES[0], m = D.modeles.find(y => y.id === (g[2] || 'salle-moyenne')), dix = v => Math.round(v * 10) / 10;
    return { genre: g[0], jauge: Math.round(Number(s.jauge)) || m.places, longueur: dix(Number(s.longueur)) || m.longueur, largeur: dix(Number(s.largeur)) || m.largeur, auto: s.auto === '1', diag: Number(s.diag) || 0, hf: Number(s.hf || r.nb_hf) || 0, veut: s.veut != null ? s.veut.split('.').filter(y => USAGES.some(u => u.id === y)) : usagesDefaut(g[0]), visio: ['salle', 'byod', 'deux'].includes(s.visio) ? s.visio : (r.visio || m.reponses.visio || 'salle'), gamme: [s.n, r.n].find(y => GAMMES.some(z => z[0] === y)) || 'essentiel', mic: /^[\d.]+_[\d.]+(-[\d.]+_[\d.]+)*$/.test(s.mic || '') ? s.mic.split('-').map(y => y.split('_').map(Number)) : null };
  }
  const pieceTexte = (s, auto) => ['genre=' + s.genre, 'jauge=' + s.jauge, 'longueur=' + s.longueur, 'largeur=' + s.largeur].concat(s.veut ? ['veut=' + s.veut.join('.'), 'visio=' + s.visio, 'n=' + s.gamme] : [], auto ? 'auto=1' : [], s.mic ? 'mic=' + s.mic.map(x => x.join('_')).join('-') : [], s.diag ? 'diag=' + s.diag : [], s.hf ? 'hf=' + s.hf : []).join('&');
  /** Ce que la salle doit permettre : fonctions concernées, et formes de salle où la question se pose. */
  const USAGES = [
    { id: 'image', label: 'Voir une image', aide: 'Écran ou vidéoprojecteur', roles: ['ecran', 'projecteur'] },
    { id: 'visio', label: 'Réunion à distance', aide: 'Avec des participants en visio', roles: ['visio', 'camera'], sauf: 'conference' },
    { id: 'micros', label: 'Capter les voix', aide: 'Micros de salle', roles: ['micros', 'dsp'] },
    { id: 'son', label: 'Diffuser le son', aide: 'Enceintes dans la salle', roles: ['enceintes', 'ampli'] },
    { id: 'partage', label: 'Partager sans fil', aide: 'Son écran, depuis un portable', roles: ['partage'], sauf: 'conference' },
    { id: 'capt', label: 'Filmer', aide: 'Captation ou retransmission', roles: ['regie'], seul: 'conference' }
  ];
  const usagesDe = g => USAGES.filter(u => u.sauf !== g && (!u.seul || u.seul === g)), usagesDefaut = g => g === 'conference' ? ['image', 'micros', 'son'] : ['image', 'visio', 'micros'];
  const COUVRE = { image: ['ecran', 'projecteur', 'controleur'], visio: ['visio', 'camera', 'partage'], micros: ['micros', 'visio'], son: ['enceintes', 'visio'], partage: ['partage', 'visio'], capt: ['regie', 'camera'] };
  /** Usages cochés dans le besoin qu'aucun appareil du projet ne couvre (une fois du matériel proposé). */
  function usagesManquants(p) {
    const s = params(p.piece); if (!s.veut || !p.reco || !p.materiel.length) return [];
    const la = new Set(p.materiel.filter(r => r.nom.trim()).flatMap(r => vue(r).roles)); if (!la.size) return [];
    return s.veut.split('.').map(id => USAGES.find(u => u.id === id)).filter(u => u && !COUVRE[u.id].some(x => la.has(x)));
  }
  const signature = p => { if (!formes) return ''; const s = pieceDe(p, formes); return JSON.stringify([s.genre, s.jauge, s.longueur, s.largeur, s.veut.slice().sort(), s.veut.includes('visio') ? s.visio : '', s.gamme, s.hf, p.materiel.filter(E.existant).map(r => r.nom).sort()]); };
  const besoinChange = p => { const s = signature(p); return !!(s && p.demande && p.materiel.some(r => r.origine === 'reco') && s !== p.demande); };
  /** Alertes de la proposition, gardées dans le projet jusqu'à ce qu'on les coche. Celles sur un appareil absent sont laissées de côté. */
  const vigilance = p => p.points.split('\n').filter(Boolean).filter(t => !/^Vidéoprojecteur : prévoir/.test(t) || p.materiel.some(r => !E.existant(r) && vue(r).roles.includes('projecteur'))).filter(t => !catalogue().list.some(x => /\d/.test(x.p.model) && plain(x.p.model).length > 3 && plain(t).includes(plain(x.p.model)) && !p.materiel.some(r => plain(r.nom).includes(plain(x.p.model)))));
  function noterPoints(p, d) {
    const l = d.points.filter(x => /Bloquant|vérifier/.test(x[0]) && (!/PoE/.test(x[1]) || p.liaisons.some(l => l.origine === 'reco'))).map(x => x[1].replace(/\n/g, ' ')), roles = new Set(p.materiel.filter(r => !E.existant(r)).flatMap(r => vue(r).roles)), pouces = Number(params(p.piece).diag);
    if (roles.has('projecteur')) l.push('Vidéoprojecteur : prévoir la toile et le support' + (pouces > 150 ? ', vérifier la hauteur sous plafond (image de ' + (pouces * .0254 * .49).toFixed(1).replace('.', ',') + ' m de haut)' : '') + ', et un prolongateur HDMI au-delà de 5 m de câble.');
    p.points = [...new Set(l)].join('\n');
  }
  /** Écran gardé : assez grand pour lire du fond de la salle ? */
  function ecranCourt(p) {
    const min = Number(params(p.piece).diag); if (!min) return [];
    const projete = p.materiel.some(r => vue(r).roles.includes('projecteur'));
    return p.materiel.filter(r => vue(r).roles.includes('ecran') && (E.existant(r) || (!projete && /× \d/.test(r.taille)))).map(r => [r, Number((String(r.taille || '').match(/× (\d+)/) || [])[1])]).filter(([, t]) => !t || t < min)
      .map(([r, t]) => ({ niveau: 'alerte', onglet: 'besoin', garder: !!t, texte: r.nom + ' : ' + (t ? t + ' pouces, il en faudrait ' : 'il faudrait ') + min + (t ? '' : ' pouces') + ' au moins pour lire depuis le fond de la salle.' + (t ? '' : ' Indiquez sa taille dans le besoin.') })).filter(x => !p.accepte.split('\n').includes(x.texte));
  }
  const accepte = (p, x) => p.accepte.split('\n').includes(x.texte);
  /** Écran et vidéoprojecteur neufs dans la même salle : rarement voulu. */
  function deuxImages(p) {
    if (/genre=(conference|autre)/.test(p.piece)) return [];
    const l = r => p.materiel.filter(x => !E.existant(x) && x.nom.trim() && vue(x).roles.includes(r)), e = l('ecran')[0], v = l('projecteur')[0]; if (!e || !v) return [];
    const trop = E.demande(p, e) && !E.demande(p, v) ? v : E.demande(p, v) && !E.demande(p, e) ? e : null;
    return [{ niveau: 'alerte', onglet: 'materiel', garder: true, texte: e.nom + ' et ' + v.nom + ' : un écran et un vidéoprojecteur dans la même salle.' + (trop ? ' Le client a demandé ' + (trop === v ? 'l\'écran.' : 'le vidéoprojecteur.') : ' Un seul suffit le plus souvent.'), retirer: trop ? [trop] : [e, v] }].filter(x => !accepte(p, x));
  }
  /** Nombre de personnes et dimensions écrits dans la demande du client. */
  function lus(texte) {
    const t = texte.replace(/(\d),(\d)/g, '$1.$2'), d = t.match(/(\d+(?:\.\d+)?)\s*(?:m|mètres?)?\s*(?:x|×|sur|par)\s*(\d+(?:\.\d+)?)(?!\s*(?:pouces|"|cm|\d))/i), n = t.match(/(\d+)\s*(?:personnes?|places?|participants?|pers\b)/i);
    const L = d ? Math.max(+d[1], +d[2]) : 0, l = d ? Math.min(+d[1], +d[2]) : 0;
    return { L: l >= 2 && L <= 40 ? L : 0, l: l >= 2 && L <= 40 ? l : 0, n: n && +n[1] >= 2 && +n[1] <= 500 ? +n[1] : 0 };
  }
  /** La demande du client et le besoin saisi ne disent plus la même chose : le PDF se contredirait. */
  function ecartDemande(p) {
    const x = params(p.piece), t = lus(p.brief), fr = v => Number(v).toLocaleString('fr-FR'); if (!x.jauge) return [];
    const l = [t.n && t.n !== +x.jauge ? t.n + ' personnes (' + x.jauge + ' dans le besoin)' : '', t.L && (t.L !== +x.longueur || t.l !== +x.largeur) ? fr(t.L) + ' × ' + fr(t.l) + ' m (' + fr(x.longueur) + ' × ' + fr(x.largeur) + ' m dans le besoin)' : ''].filter(Boolean);
    return l.length ? [{ niveau: 'alerte', onglet: 'besoin', garder: true, texte: 'La demande du client dit ' + l.join(' et ') + '.' }].filter(x => !accepte(p, x)) : [];
  }
  /** La salle et ses usages, en phrases, pour le dossier. */
  function salleTexte(p) {
    const s = params(p.piece), g = GENRES.find(x => x[0] === s.genre); if (!g || !g[2] || !s.jauge) return [];
    const m = v => Number(v).toLocaleString('fr-FR'), u = (s.veut || '').split('.').map(id => (USAGES.find(x => x.id === id) || {}).label).filter(Boolean);
    return ['Salle : ' + g[1].charAt(0).toLowerCase() + g[1].slice(1) + ', ' + s.jauge + ' personnes, ' + m(s.longueur) + ' × ' + m(s.largeur) + ' m.', u.length ? 'Usages : ' + u.join(', ').toLowerCase() + '.' : ''].filter(Boolean);
  }
  const GAMMES = [['essentiel', 'Essentiel', 'L\'indispensable'], ['confort', 'Confort', 'Plus de qualité et de marge'], ['premium', 'Premium', 'Haut de gamme, évolutif']];
  const VISIOS = [['salle', 'L\'équipement de la salle'], ['byod', 'Le portable d\'un participant']];  // les deux cochés = 'deux'
  /** Modèle de salle qui correspond au besoin (data/modeles.json). */
  const modeleDe = (D, s) => { const t = D.modeles.filter(y => y.plan === 'table'), g = GENRES.find(y => y[0] === s.genre); return s.genre === 'reunion' || s.genre === 'u' ? t.find(y => y.places >= s.jauge) || t[t.length - 1] : D.modeles.find(y => y.id === g[2]) || t[2]; };
  const formeDe = (D, s) => { const m = modeleDe(D, s); return { plan: s.genre === 'u' ? 'u' : m.plan, places: s.jauge, reponses: m.reponses }; };
  /** Lignes du matériel, avec leurs fonctions, pour le plan. */
  const lignesPlan = (l, ctx) => l.filter(r => r.nom.trim() && E.qty(r) >= 1).map(r => { const v = vue(r); return { nom: r.nom, qte: v.qte, id: v.id, cam: (camComprises[v.id] || {}).n || 0, roles: v.roles, place: v.existant, pouces: Number((String(r.taille || '').match(/× (\d+)|^min (\d+)/) || []).slice(1).find(Boolean)) || 0, ouvre: ctx && (() => sheet(ctx, r)) }; });

  /* ---------- page Besoin : des questions, pas de matériel ---------- */
  function salle(ctx) {
    const p = ctx.p, reglages = h('div', { class: 'pj-questions' }), bref = h('section', { class: 'mod-res pj-bref', 'aria-label': 'Le besoin en bref' });
    (async () => {
      const M = await A.loadModeles(), D = await M.load(), s = pieceDe(p, D), base = g => D.modeles.find(y => y.id === (GENRES.find(z => z[0] === g)[2]));
      const dims = h('div', { class: 'mod-dims' }), deja = h('div'), usages = h('div'), choisi = () => p.materiel.some(r => !E.existant(r) && r.nom.trim() && !E.demande(p, r));
      const signe = () => JSON.stringify([p.materiel.map(r => [r.nom, r.qte, r.fourni, r.fonction]), p.besoins.length, !!p.brief.trim()]);
      let vu = '';
      const regle = () => {
        p.piece = pieceTexte(s, s.auto); ctx.changed(); resume();
        // la taille d'écran conseillée suit les dimensions
        if (s.genre !== 'autre') A.diagonale({ type: modeleDe(D, s).reponses.type, jauge: s.jauge, longueur: s.longueur, largeur: s.largeur }).then(d => { d = Math.ceil(d); if (d && d !== s.diag) { s.diag = d; p.piece = pieceTexte(s, s.auto); ctx.changed(); } }).catch(() => {});
      };
      const $id = x => document.getElementById(x);
      /** Dimensions courantes pour ce nombre de personnes. */
      const taille = () => { const m = modeleDe(D, s), k = Math.sqrt(Math.max(1, s.jauge / m.places)); return { longueur: M.borne(m.longueur * k, 40), largeur: M.borne(m.largeur * k, 40) }; };
      const mesures = () => fill(dims, s.genre === 'autre' ? null : [
        M.reglage('pj-jauge', 'Personnes', { valeur: s.jauge, borne: v => Math.min(500, Math.max(2, Math.round(Number(v) || 0))), set: v => { const suit = ['longueur', 'largeur'].every(k => s[k] === taille()[k]); s.jauge = v; if (suit) { Object.assign(s, taille()); mesures(); $id('pj-jauge').focus(); } regle(); } }),
        ...[['longueur', 'Longueur'], ['largeur', 'Largeur']].map(([k, l]) => M.reglage('pj-' + k, l, { valeur: s[k], unite: 'm', pas: .5, borne: v => M.borne(v, 40), set: v => { s[k] = v; regle(); } }))]);
      const genre = v => {
        const a = base(s.genre), b = base(v), avant = s.genre;
        if (b && (!a || ['longueur', 'largeur'].every(k => s[k] === a[k]) && s.jauge === a.places)) Object.assign(s, { jauge: b.places, longueur: b.longueur, largeur: b.largeur });
        if (String(s.veut) === String(usagesDefaut(avant))) s.veut = usagesDefaut(v); else s.veut = s.veut.filter(x => usagesDe(v).some(u => u.id === x));
        s.genre = v; mesures(); demandes(); regle();
      };
      const demandes = () => fill(usages, s.genre === 'autre' ? null : [
        h('fieldset', { class: 'pj-usages' }, h('legend', { class: 'mod-h' }, 'Ce que la salle doit permettre'), usagesDe(s.genre).map(u => h('label', null,
          h('input', { type: 'checkbox', name: 'pj-usage', value: u.id, checked: s.veut.includes(u.id), onchange: ev => { s.veut = usagesDe(s.genre).map(y => y.id).filter(y => y === u.id ? ev.target.checked : s.veut.includes(y)); if (['visio', 'micros'].includes(u.id)) demandes(); regle(); if (['visio', 'micros'].includes(u.id)) usages.querySelector('[value="' + u.id + '"]').focus(); } }),
          h('span', null, h('b', null, u.label), h('small', null, u.aide))))),
        s.veut.includes('visio') ? h('fieldset', { class: 'mod-deja pj-visio' }, h('legend', null, 'La réunion est lancée par (un choix ou les deux)'), VISIOS.map(([v, l]) => h('label', { class: 'mod-tick' }, h('input', { type: 'checkbox', name: 'pj-visio', value: v, checked: s.visio === v || s.visio === 'deux', onchange: ev => {
          const l = [...ev.target.closest('fieldset').querySelectorAll('input:checked')].map(y => y.value);
          if (!l.length) { ev.target.checked = true; toast('Gardez au moins un choix'); return; }
          s.visio = l.length > 1 ? 'deux' : l[0]; regle();
        } }), h('span', null, l)))) : null,
        s.genre === 'conference' && s.veut.includes('micros') ? h('div', { class: 'pj-hf' }, M.reglage('pj-hf', 'Micros sans fil', { valeur: s.hf || 2, borne: v => Math.min(32, Math.max(1, Math.round(Number(v) || 0))), set: v => { s.hf = v; regle(); } })) : null,
        h('fieldset', { class: 'reco-choix pj-gamme' }, h('legend', { class: 'mod-h' }, 'Niveau attendu'), GAMMES.map(([v, l, t]) => h('label', null, h('input', { type: 'radio', name: 'pj-gamme', value: v, checked: v === s.gamme, onchange: () => { s.gamme = v; regle(); } }), h('span', null, h('b', null, l), h('small', null, t)))))]);
      /* Matériel en place : une case par fonction ; la référence exacte se choisit dans le catalogue. */
      const enPlace = f => p.materiel.filter(r => E.existant(r) && vue(r).roles.includes(f));
      for (const c of D.presents) { const l = enPlace(c.fonction); if (l.length > 1 && l.some(r => find(r))) p.materiel = p.materiel.filter(r => !(r.nom === c.nom && !find(r) && l.includes(r))); }
      const coche = (c, on) => {
        if (on) p.materiel.push(E.create({ materiel: [{ nom: c.nom, qte: '1', fourni: 'client', fonction: c.fonction }] }).materiel[0]);
        else { const l = enPlace(c.fonction), at = l.map(r => p.materiel.indexOf(r)); p.materiel = p.materiel.filter(r => !l.includes(r)); if (l.some(r => find(r))) removed(ctx, l.map(r => r.nom).join(', ') + ' retiré', z => { l.forEach((r, i) => putBack(z.p.materiel, r, at[i])); z.gear(); }); }
        settle(p); ctx.changed(); resume();
      };
      const cases = () => fill(deja, p.salle !== 'existante' && !p.materiel.some(E.existant)
        ? h('button', { type: 'button', class: 'btn btn--small', onclick: () => { p.salle = 'existante'; ctx.changed(); cases(); deja.querySelector('input').focus(); } }, 'La salle a déjà du matériel')
        : h('fieldset', { class: 'mod-deja pj-room__deja' }, h('legend', { class: 'mod-h' }, 'Déjà dans la salle'), D.presents.map(c => h('label', { class: 'mod-tick' }, h('input', { type: 'checkbox', checked: enPlace(c.fonction).length > 0, onchange: ev => coche(c, ev.target.checked) }), h('span', null, c.label))),
          enPlace('ecran').length ? h('label', { class: 'pj-pouces' }, 'Taille de l\'écran', h('input', { class: 'pp-input', type: 'number', inputmode: 'numeric', min: '20', max: '200', value: (String(enPlace('ecran')[0].taille || '').match(/× (\d+)/) || [])[1] || '', onchange: ev => { const n = Math.round(Number(ev.target.value)); enPlace('ecran')[0].taille = n >= 20 && n <= 200 ? '1 × ' + n : ''; ctx.changed(); } }), 'pouces') : null,
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => picker(ctx, { existant: true }) }, 'Choisir les références exactes')));

      /** Du besoin aux réponses attendues par les règles (data/reco.json) ; sans : fonctions dont personne n'a besoin. */
      async function proposer(bouton) {
        bouton.disabled = true;
        const m = modeleDe(D, s), rep = params(p.reco.split('?')[1] || ''), garde = !s.auto && rep.type === m.reponses.type ? rep : {};   // réponses données en détail : gardées
        for (const k of ['projet', 'n', 'q', 'modele', 'deja', 'sans', 'superficie_salle', 'longueur', 'largeur', 'jauge', 'visio', 'sono', 'partage_sf', 'captation']) delete garde[k];
        const a = Object.assign({ longueur: s.longueur, largeur: s.largeur }, m.reponses, garde, { jauge: s.jauge }), conf = m.reponses.type === 'conf';
        if (conf) { a.captation = s.veut.includes('capt') ? 'oui' : 'non'; if (a.captation === 'oui') a.reseau = 'oui'; if (s.hf && a.micro_conf === 'sans_fil') a.nb_hf = s.hf; }
        else {
          if (s.veut.includes('visio')) { a.visio = s.visio; if (s.visio !== 'salle' && a.ecosysteme === 'yealink') a.ecosysteme = 'libre'; }
          if (s.veut.includes('son')) a.sono = 'oui';
          if (s.veut.includes('partage')) a.partage_sf = 'oui';
        }
        const pouces = await A.diagonale(a);
        if (!garde.type_affichage) a.type_affichage = pouces > (m.ecran_max || D.ecran_max) ? 'projecteur' : 'ecran';
        const sans = usagesDe(s.genre).filter(u => !s.veut.includes(u.id)).flatMap(u => u.roles).filter(x => !(x === 'partage' && s.veut.includes('visio') && s.visio !== 'salle'));
        const ro = new Set(p.materiel.filter(x => x.origine !== 'reco' && x.nom.trim()).flatMap(x => vue(x).roles)), la = new Set(p.materiel.filter(E.existant).flatMap(x => vue(x).roles));
        if (visuel([...ro])) VUES.forEach(x => ro.add(x));   // un écran demandé remplace le vidéoprojecteur, et l'inverse
        else { const dit = p.besoins.map(b => (E.typeDemande(b.exigence, fonctions) || {}).id), v = VUES.filter(x => dit.includes(x)); if (v.length === 1) a.type_affichage = v[0]; }
        const r = await A.proposer(a, [...ro, ...sans, ...D.presents.filter(c => la.has(c.fonction)).flatMap(c => c.couvre)], s.gamme);
        await fromReco(r.dossier, r.hash + (sans.length ? '&sans=' + sans.join('.') : ''), p, pieceTexte(s, !p.reco || s.auto));
        bouton.disabled = false;
      }
      /** À droite : la salle telle qu'elle est, et le besoin en quelques lignes. */
      function resume() {
        vu = signe();
        const autre = s.genre === 'autre', la = [...new Set(p.materiel.filter(r => E.existant(r) && r.nom.trim()).map(r => r.nom))], n = p.besoins.length, g = GENRES.find(x => x[0] === s.genre)[1];
        const ligne = (t, v, vide) => [h('dt', null, t), h('dd', { class: vide ? 'is-vide' : null }, v)];
        const go = h('button', { type: 'button', class: 'btn btn--primary', disabled: !s.veut.length, onclick: () => proposer(go).catch(err => { console.error('[Assistant AV] proposition :', err); go.disabled = false; toast('La proposition n\'a pas pu être préparée'); }) }, choisi() ? 'Mettre à jour le matériel' : 'Proposer le matériel');
        fill(bref, h('div', { class: 'pj-bref__head' }, h('h2', { class: 'mod-h' }, 'Le besoin en bref'), h('div', { class: 'mod-go' }, autre ? /[?&]type=(stand|salles)/.test(p.reco) ? h('a', { class: 'btn btn--primary', href: recoLink(p) }, 'Revoir les réponses') : [['stand', 'Stand d\'exposition'], ['salles', 'Plusieurs salles']].map(([t, l]) => h('a', { class: 'btn btn--primary', href: '#/recommander?projet=' + p.id + '&type=' + t }, l)) : go, choisi() ? h('a', { class: 'btn', href: href(p, 'materiel') }, 'Voir le matériel') : null)),
          autre ? null : h('div', { class: 'mp-scene' }, M.plan(formeDe(D, s), s.longueur, s.largeur, M.rolesDuPlan(lignesPlan(p.materiel.filter(E.existant), ctx)))),
          h('dl', { class: 'pj-bref__l' },
            autre ? ligne('Salle', g) : ligne('Salle', g + ', ' + s.jauge + ' personnes'),
            autre ? null : ligne('Usages', s.veut.length ? usagesDe(s.genre).filter(u => s.veut.includes(u.id)).map(u => u.label.toLowerCase()).join(', ') : 'Cochez au moins un usage', !s.veut.length),
            la.length ? ligne('On garde', la.join(', ')) : null,
            ligne('Demandes', n ? plural(n, 'demande précise', 'demandes précises') : 'Aucune pour l\'instant', !n)));
      }
      mesures(); cases(); demandes();
      fill(reglages,
        h('fieldset', { class: 'pj-genres' }, h('legend', { class: 'mod-h' }, 'La salle'), GENRES.map(([v, l, b]) => h('label', null, h('input', { type: 'radio', name: 'pj-genre', value: v, checked: v === s.genre, onchange: () => genre(v) }),
          h('span', null, h('i', { 'aria-hidden': 'true' }, b ? M.vignette({ plan: v === 'u' ? 'u' : base(v).plan, places: { reunion: 8, u: 11, formation: 18, conference: 32 }[v], reponses: base(v).reponses }, 6, 4.4) : '…'), l)))),
        dims, deja, usages);
      ctx.onChange = () => { if (signe() !== vu) { cases(); resume(); } };   // une exigence a changé
      resume();
    })().catch(err => { console.error('[Assistant AV] salle :', err); fill(bref, h('div', { class: 'mod-go' }, h('a', { class: 'btn btn--primary', href: recoLink(p) }, 'Trouver le matériel'))); });
    return [reglages, bref];
  }
  /** Onglet Matériel : le plan de la salle avec les appareils choisis. */
  function planMateriel(ctx) {
    const p = ctx.p, box = h('aside', { class: 'pj-vueplan', 'aria-label': 'Plan de la salle' });
    if (!p.piece && !p.reco) return null;
    (async () => {
      const M = await A.loadModeles(), D = await M.load(), s = pieceDe(p, D);
      if (s.genre === 'autre') { box.remove(); return; }
      box.append(M.schema(D, formeDe(D, s), s.longueur, s.largeur, lignesPlan(p.materiel, ctx), { neuf: 'À installer', pouces: s.diag, mic: s.mic, onMic: v => { s.mic = v; p.piece = pieceTexte(s, s.auto || !p.reco); ctx.changed(); } }));
    })().catch(err => { console.error('[Assistant AV] plan :', err); box.remove(); });
    return box;
  }
  function needSwitch(ctx) {
    const s = E.switchStats(ctx.p)[0] || { used: 0, watts: 0 };
    return h('section', { class: 'pj-need' }, tile('network'), h('div', null, h('strong', null, 'Il faut un switch'), h('p', null, plural(s.used, 'port', 'ports') + ' au moins' + (s.watts ? ', ' + s.watts.toLocaleString('fr-FR') + ' W de PoE' : '') + (s.unknown && s.unknown.length ? ', plus les appareils dont le PoE reste à préciser' : '') + '.')),
      h('button', { type: 'button', class: 'btn btn--primary', onclick: () => picker(ctx, { famille: 'switch-reseau' }) }, 'Choisir un switch'));
  }

  /* ---------- onglets d'un projet ---------- */
  const TABS = [['besoin', 'Besoin'], ['materiel', 'Matériel'], ['cablage', 'Câblage'], ...(E.options.suivi ? [['suivi', 'Suivi']] : []), ['dossier', 'Dossier']];
  const ALIAS = { choix: 'suivi', reserves: 'suivi' };   // anciennes rubriques, regroupées dans Suivi
  const short = (t, n = 110) => A.truncate(t, n);

  /** Ce que le schéma de câblage doit savoir de chaque appareil. */
  function optionsSchema(ctx, ouvrir = null) {
    const p = ctx.p, trouve = nom => { const r = E.resolve(p, nom)[0]; return r ? { row: r, qte: (r.reperes || '').trim() ? 1 : E.qty(r), place: E.existant(r) } : null; };
    const noms = [...p.ports.map(r => r.materiel), ...p.liaisons.flatMap(l => [l.de, l.vers]), ...p.switchs.map(x => x.nom)].filter(x => x.trim()), relies = new Set(noms.flatMap(n => E.resolve(p, n)));
    return {
      rangee: trouve, stats: E.switchStats(p), mural: E.priseMurale(p), ouvrir,
      tuile: n => tile(n.r ? iconOf(n.r.row) : E.externe(n.nom) ? 'screen' : 'network'),
      detail: n => n.r ? (find(n.r.row) || {}).sub || (fonctions.find(f => f.id === n.r.row.fonction) || {}).label || '' : E.externe(n.nom) ? 'Apporté par l\'utilisateur' : 'Absent du matériel',
      capacite: n => { if (!n.sw || n.absent || n.sw.used == null) return ''; const u = n.sw.used; return u + (n.sw.ports ? ' / ' + n.sw.ports : '') + ' ports' + (n.sw.budget && n.sw.watts ? ', ' + n.sw.watts.toLocaleString('fr-FR') + ' / ' + n.sw.budget + ' W' : ''); },
      fiche: n => sheet(ctx, n.r.row),
      seuls: p.materiel.filter(r => r.nom.trim() && r.cable !== 'non' && !relies.has(r) && !(info(r) || {}).sansCable).map(r => r.nom)
    };
  }

  const VIEWS = {
    besoin: ctx => {
      const brief = grow('pj-brief__text', { id: 'pj-brief', rows: 3, placeholder: 'Collez ici la demande du client.' }, ctx.p.brief, v => { ctx.p.brief = v; ctx.changed(); lire(); });
      /* Dimensions et personnes lues dans la demande : proposées, jamais imposées. */
      const lu = h('div', { class: 'pj-lu' });
      function lire() {
        const p = ctx.p, x = params(p.piece), t = lus(p.brief), fr = v => v.toLocaleString('fr-FR'), l = [];
        if (t.L && (+x.longueur !== t.L || +x.largeur !== t.l)) l.push([fr(t.L) + ' × ' + fr(t.l) + ' m', s => { s.longueur = t.L; s.largeur = t.l; }]);
        if (t.n && +x.jauge !== t.n) l.push([t.n + ' personnes', s => { s.jauge = t.n; }]);
        const phrases = p.brief.split(/[;\n]|,(?!\d)|\.(?!\d)/).map(y => y.trim()).filter(Boolean), deja = y => /d[ée]j[àa]|existant|en place|conserv|on garde|r[ée]utilis/i.test(y), g = x.genre || 'reunion', veut = new Set(x.veut != null ? x.veut.split('.').filter(Boolean) : usagesDefaut(g));
        const DIT = { visio: /\bvisio|\bteams\b|\bzoom\b(?! ?(optique|\d))|google meet|webex|à distance/i, partage: /partage[^,.;]*sans[ -]?fil|sans[ -]?fil[^,.;]*partage|clickshare|airplay|miracast/i, son: /sonoris|diffus[^,.;]* son|enceintes?|haut-?parleurs?/i, micros: /micros?\b/i, capt: /\bfilmer|captation|enregistr|retransm/i };
        const autres = phrases.filter(y => !deja(y)).join(' , ');
        for (const u of usagesDe(g)) if (DIT[u.id] && DIT[u.id].test(autres) && !veut.has(u.id)) l.push([u.label, s => { veut.add(u.id); s.veut = [...veut].join('.'); }]);
        const presents = (formes || { presents: [] }).presents, mots = { image: /[ée]cran|t[ée]l[ée]/i, projecteur: /projecteur/i, visio: /visio|barre/i, micros: /micro/i, son: /enceinte|ampli|haut-?parleur/i, switch: /switch|commutateur/i };
        for (const y of phrases.filter(deja)) for (const c of presents) if (mots[c.id] && mots[c.id].test(y) && !(c.id === 'image' && /projecteur/i.test(y)) && !p.materiel.some(r => E.existant(r) && vue(r).roles.includes(c.fonction))) l.push(['Déjà là : ' + c.label.toLowerCase(), () => { p.salle = 'existante'; p.materiel.push(E.create({ materiel: [enPlaceDe(c)] }).materiel[0]); }]);
        for (const y of phrases.filter(z => !deja(z))) { const ty = E.typeDemande(y, fonctions), nomme = E.reconnaitre(y, catalogue().list).length; if ((nomme || (ty && !['visio', 'partage'].includes(ty.id))) && !p.besoins.some(b => plain(b.exigence) === plain(y))) l.push(['Demande : ' + short(y, 60), () => { const b = Object.fromEntries(E.SCHEMA.besoins.map(c => [c, ''])); b.exigence = y; p.besoins.push(b); demander(ctx, b); }]); }
        if (!l.length) { fill(lu); return; }
        const cases = l.map(([label, faire]) => ({ faire, box: h('input', { type: 'checkbox', checked: true }), label }));
        fill(lu, h('p', { class: 'pj-lu__t' }, 'Lu dans la demande'), h('div', { class: 'pj-lu__l' }, cases.map(c => h('label', { class: 'mod-tick' }, c.box, h('span', null, c.label)))),
          h('button', { type: 'button', class: 'btn btn--small', onclick: () => {
            const s = Object.assign({ genre: 'reunion' }, params(p.piece)); cases.filter(c => c.box.checked).forEach(c => c.faire(s));
            p.piece = Object.entries(s).filter(([k]) => k !== 'mic' && k !== 'diag').map(([k, v]) => k + '=' + v).join('&'); settle(p); ctx.changed(); ctx.redraw();
          } }, 'Reprendre dans le besoin'));
      }
      lire();
      const [questions, bref] = salle(ctx);
      return h('div', { class: 'mod pj-room' }, h('div', { class: 'mod-in' },
        partie(h('label', { for: 'pj-brief' }, 'La demande du client'), 'Le brief, mot pour mot, ou un document joint.', null, brief.box, lu, attach(ctx, 'besoins')), questions, needs(ctx)), bref);
    },

    choix: ctx => [block('Choix', '',
      rows(ctx, 'choix', { add: 'Ajouter un choix', empty: 'Aucun choix noté.', paste: 'Sujet, Retenu, Écarté, Pourquoi', title: r => r.sujet, sub: r => r.retenu ? 'Retenu : ' + r.retenu + (r.ecarte ? ' · écarté : ' + r.ecarte : '') : 'À trancher', meta: r => fmtDate(r.date),
        fields: [{ key: 'sujet', label: 'Sujet', wide: true }, { key: 'retenu', label: 'Retenu' }, { more: true, key: 'ecarte', label: 'Écarté', help: 'Séparez les produits par des virgules.' }, { key: 'pourquoi', label: 'Pourquoi', long: true }, { more: true, key: 'date', label: 'Date de la décision', type: 'date' }] })),],

    materiel: ctx => {
      const list = ctx.p.materiel;
      const reco = label => h('a', { class: 'btn', href: recoLink(ctx.p) }, label);
      const add = h('button', { type: 'button', class: 'btn' + (list.length ? '' : ' btn--primary'), onclick: () => picker(ctx) }, list.length ? 'Ajouter un appareil' : 'Choisir du matériel');
      const suite = h('a', { class: 'btn btn--primary', href: href(ctx.p, 'cablage') }, 'Voir le câblage');
      const bring = attach(ctx, 'materiel');
      if (!list.length) return [h('section', { class: 'pj-start' }, tile('network'),
        h('h2', { class: 'pj-start__title' }, 'Composez votre installation'),
        h('p', { class: 'pj-start__text' }, 'Choisissez dans le catalogue, ou partez de votre besoin. Le câblage se prépare tout seul.'),
        h('div', { class: 'pj-start__actions' }, add, h('a', { class: 'btn', href: href(ctx.p, 'besoin') }, 'Partir du besoin'))), bring];
      // un switch montre ses ports et son budget PoE, et ce qu'il en reste
      const sub = row => { const x = find(row), c = x && capacite(x.id); return c ? [c, h('br'), reste(ctx.p, row)] : describe(row) || (fonctions.find(f => f.id === row.fonction) || {}).label || 'Hors catalogue'; };
      const groups = new Map();
      for (const row of list) { if (ctx.vue && (ctx.vue === 'place') !== E.existant(row) && list.some(E.existant)) continue; const g = groupOf(row); if (!groups.has(g)) groups.set(g, []); groups.get(g).push(row); }
      const n = list.reduce((t, x) => t + (x.inclus ? 0 : E.qty(x)), 0), here = list.filter(E.existant).reduce((t, x) => t + E.qty(x), 0);
      if (!here || here === n) ctx.vue = '';
      const tri = [['', 'Tout', n], ['neuf', 'À installer', n - here], ['place', 'Déjà sur place', here]];
      return [besoinChange(ctx.p) ? h('section', { class: 'pj-need' }, h('div', null, h('strong', null, 'Le besoin a changé'), h('p', null, 'Ce matériel a été proposé avant votre modification.')), h('a', { class: 'btn', href: href(ctx.p, 'besoin') }, 'Mettre à jour')) : null, fitPanel(ctx), h('div', { class: 'pj-bar' }, here && here < n ? h('div', { class: 'pj-tri', role: 'group', 'aria-label': 'Afficher' }, tri.map(([k, l, q]) => h('button', { type: 'button', class: 'pj-tri__b' + (k === 'place' ? ' pj-tri__b--place' : ''), 'aria-pressed': String((ctx.vue || '') === k), onclick: e => { ctx.vue = k; ctx.redraw(); const b = document.querySelector('.pj-tri [aria-pressed="true"]'); if (b) b.focus({ preventScroll: true }); } }, l, h('span', null, String(q)))))
        : h('p', { class: 'pj-bar__count' }, plural(n, 'appareil', 'appareils') + (here ? ', déjà sur place' : '')), h('div', { class: 'pj-bar__actions' }, reco(ctx.p.reco ? 'Revoir la proposition' : 'Partir du besoin'), add, suite)),
        h('div', { class: 'pj-avecplan' }, h('div', { class: 'pj-groups' }, GROUPS.concat('Autres').filter(g => groups.has(g)).map(g => h('section', { class: 'pj-group' }, h('h2', { class: 'pj-group__title' }, g),
          h('ul', { class: 'pj-gear' }, groups.get(g).map(row => h('li', { class: 'pj-item' + (E.existant(row) ? ' is-place' : '') },
            h('button', { type: 'button', class: 'pj-item__open', onclick: () => sheet(ctx, row) }, tile(iconOf(row)),
              h('span', { class: 'pj-item__main' }, h('span', { class: 'pj-item__name' }, row.nom || 'Sans nom', E.existant(row) ? h('span', { class: 'pj-place' }, 'Déjà sur place') : null), h('span', { class: 'pj-item__type' }, sub(row)), find(row) && cameraDe(find(row).id) ? h('span', { class: 'pj-item__cam' }, tile('camera').firstChild, cameraDe(find(row).id)) : null, row.inclus ? h('span', { class: 'pj-here' }, row.inclus) : null, E.demande(ctx.p, row) ? h('span', { class: 'pj-here pj-here--ask' }, 'Demandé par le client') : null)),
            stepper(row, () => ctx.gear(), () => drop(ctx, row)),
            h('button', { type: 'button', class: 'pj-close pj-ask__del pj-item__del', title: 'Retirer', 'aria-label': 'Retirer ' + (row.nom || 'cet appareil'), onclick: () => drop(ctx, row) }, '✕'))))))), planMateriel(ctx)), bring];
    },

    cablage: ctx => {
      const tag = r => r.origine === 'auto' ? 'proposé' : '';
      const stats = h('div', { class: 'pj-stats', 'aria-live': 'polite' });
      const compteurs = () => fill(stats, E.switchStats(ctx.p).filter(s => s.used).map(s => {
        const pct = s.budget ? Math.round(s.watts / s.budget * 100) : 0;
        return h('div', { class: 'pj-stat' }, h('p', null, s.nom + ' : ' + plural(s.used, 'port', 'ports') + (s.ports ? ' sur ' + s.ports : '') + ', ' + s.watts.toLocaleString('fr-FR') + ' W de PoE' + (s.budget ? ' sur ' + s.budget + ' W (' + pct + ' %)' : '')),
          s.budget ? h('div', { class: 'pp-meter', role: 'img', 'aria-label': pct + ' % du budget PoE' }, h('span', { class: 'pp-meter__bar' + (pct > 100 ? ' is-over' : pct > 80 ? ' is-warn' : ''), style: 'width:' + Math.min(100, pct) + '%' })) : null);
      }));
      const dessin = h('div', { class: 'cb-boite' }), listes = h('details', { class: 'pfold cb-listes', open: !!ctx.listes, ontoggle: e => { if (e.target === listes) ctx.listes = listes.open; } });
      /* Le schéma d'abord ; un câble cliqué se modifie juste dessous, sans perdre le dessin de vue. */
      const CHAMPS = {
        ports: [{ key: 'materiel', label: 'Équipement', list: 'pj-names' }, { key: 'port', label: 'Port', help: 'Un port ou une série : P1 à P3.', erreur: r => E.portErreur(ctx.p, r) }, { key: 'poe', label: 'PoE par port', list: 'pj-poe' }, { more: true, key: 'sw', label: 'Switch (si plusieurs)', list: 'pj-switchs' }, { more: true, key: 'usage', label: 'Usage' }, { more: true, key: 'lieu', label: 'Emplacement' }],
        liaisons: [{ key: 'de', label: 'De', list: 'pj-names' }, { key: 'vers', label: 'Vers', list: 'pj-names' }, { key: 'cable', label: 'Câble' }, { more: true, key: 'portDe', label: 'Port de départ' }, { more: true, key: 'portVers', label: 'Port d\'arrivée' }, { more: true, key: 'note', label: 'Remarque' }]
      };
      const edition = h('section', { class: 'cb-edit', hidden: true, 'aria-label': 'Modifier ce câble' }); let suivre = null;
      const ouvrir = (kind, row) => {
        const titre = () => kind === 'ports' ? 'Réseau : ' + row.materiel : (row.cable || 'Câble') + ' : ' + row.de + ' → ' + row.vers, nom = h('h2', { class: 'mod-h' }, titre());
        const fermer = () => { edition.hidden = true; edition.replaceChildren(); suivre = null; };
        suivre = () => { if (!ctx.p[kind].includes(row)) fermer(); else nom.textContent = titre(); };
        fill(edition, h('div', { class: 'cb-edit__head' }, nom, h('button', { type: 'button', class: 'pj-close', 'aria-label': 'Fermer', onclick: fermer }, '✕')),
          form(row, CHAMPS[kind].filter(f => !f.more), () => { if (row.origine) row.origine = ''; ctx.changed(); remplir(); }),
          h('div', { class: 'pp-actions' }, h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => {
            const at = ctx.p[kind].indexOf(row), ignore = ctx.p.ignore; if (at < 0) return;
            ctx.p[kind].splice(at, 1); E.dismiss(ctx.p, kind, row); ctx.changed(); ctx.redraw();
            removed(ctx, 'Câble retiré', c => { putBack(c.p[kind], row, at); c.p.ignore = ignore; c.changed(); c.redraw(); });
          } }, 'Retirer ce câble')));
        edition.hidden = false; edition.scrollIntoView({ block: 'nearest' }); edition.querySelector('input').focus({ preventScroll: true });
      };
      const dessiner = () => A.loadCablage().then(K => {
        const el = K.schema(ctx.p, optionsSchema(ctx, ouvrir));
        fill(dessin, el);
        listes.classList.toggle('is-seul', !el); if (!el) listes.open = true;
      }).catch(err => { console.error('[Assistant AV] schéma de câblage :', err); listes.classList.add('is-seul'); listes.open = true; });
      ctx.onChange = () => { compteurs(); dessiner(); if (suivre) suivre(); };
      ctx.onChange();
      const manque = ctx.p.materiel.length && !ctx.p.switchs.length && ctx.p.ports.length && !E.priseMurale(ctx.p);
      const blocs = () => [
        manque ? null : block('Switch', '', rows(ctx, 'switchs', { add: 'Ajouter un switch', onAdd: () => picker(ctx, { famille: 'switch-reseau' }), empty: 'Aucun switch dans le matériel.', title: r => r.nom, sub: tag, meta: r => [r.ports && r.ports + ' ports', r.budget && r.budget + ' W'].filter(Boolean).join(', '),
          fields: [{ key: 'nom', label: 'Nom', list: 'pj-names' }, { key: 'ports', label: 'Nombre de ports', num: true }, { key: 'budget', label: 'Budget PoE (W)', num: true }] }), stats),
        block('Ports', '', rows(ctx, 'ports', { add: 'Ajouter un port', empty: 'Aucun appareil à brancher au réseau.', title: r => r.materiel, sub: r => [r.sw, r.usage, r.lieu, tag(r)].filter(Boolean).join(' · '), meta: r => [r.port || 'Port à choisir', r.poe].filter(Boolean).join('\n'),
          fields: CHAMPS.ports })),
        block('Liaisons directes', '', rows(ctx, 'liaisons', { add: 'Ajouter une liaison', empty: 'Aucune liaison connue entre ces appareils.', title: r => r.de || r.vers ? (r.de || '?') + ' → ' + (r.vers || '?') : '', sub: r => [[r.portDe, r.portVers].filter(Boolean).join(' → '), r.note, tag(r)].filter(Boolean).join(' · '), meta: r => r.cable,
          fields: CHAMPS.liaisons })),
        ctx.p.ignore ? h('p', { class: 'pj-hint' }, 'Des propositions ont été supprimées. ', h('button', { type: 'button', class: 'footer__link', onclick: () => { ctx.p.ignore = ''; ctx.gear(); } }, 'Les proposer à nouveau')) : null];
      const corps = h('div', { class: 'pfold__body' }), remplir = () => fill(corps, blocs());
      remplir(); fill(listes, h('summary', { class: 'pfold__head' }, h('span', { class: 'pfold__title' }, 'Détail des branchements')), corps);
      return [ctx.p.materiel.length ? null : h('p', { class: 'pj-hint' }, 'Ajoutez du matériel : le switch, les ports et les liaisons connues se rempliront ici. ', h('a', { href: href(ctx.p, 'materiel') }, 'Choisir du matériel')),
        manque ? needSwitch(ctx) : null, h('div', { class: 'cb-page' }, dessin, edition, listes), ctx.p.materiel.length ? h('div', { class: 'pp-actions' }, h('a', { class: 'btn btn--primary', href: href(ctx.p, 'dossier') }, 'Voir le dossier')) : null];
    },

    reserves: ctx => [
      block('Points à confirmer', '', rows(ctx, 'reserves', { add: 'Ajouter un point', empty: 'Aucun point ouvert.', paste: 'Point, Avec', title: r => r.texte, sub: r => [r.avec, fmtDate(r.echeance)].filter(Boolean).join(' · '), meta: r => r.etat === 'clos' ? 'Réglé' : 'Ouvert',
        fields: [{ key: 'texte', label: 'Point à confirmer', long: true, rows: 2 }, { key: 'avec', label: 'Avec', list: 'pj-avec' }, { more: true, key: 'echeance', label: 'Réponse attendue le', type: 'date' }, { key: 'etat', label: 'État', options: [['', 'Ouvert'], ['clos', 'Réglé']] }] })),
      block('Risques et plans B', '', rows(ctx, 'risques', { add: 'Ajouter un risque', empty: 'Aucun risque noté.', paste: 'Risque, Proba, Impact, Prévention, Plan B', title: r => r.risque, sub: r => r.planb ? 'Plan B : ' + short(r.planb) : 'Sans plan B', meta: r => { const c = (E.num(r.proba) || 0) * (E.num(r.impact) || 0); return c ? c + ' sur 9' : ''; },
        fields: [{ key: 'risque', label: 'Risque', wide: true }, { more: true, key: 'proba', label: 'Probabilité', options: [['', '—'], ['1', '1, faible'], ['2', '2, moyenne'], ['3', '3, forte']] }, { more: true, key: 'impact', label: 'Impact', options: [['', '—'], ['1', '1, faible'], ['2', '2, moyen'], ['3', '3, fort']] }, { more: true, key: 'prevention', label: 'Prévention', long: true, rows: 2 }, { key: 'planb', label: 'Plan B', long: true, rows: 2 }] }))],

    suivi: ctx => [...VIEWS.reserves(ctx), ...VIEWS.choix(ctx)],

    controle: ctx => {
      const { list } = counts(ctx.p);
      const group = (niveau, title) => { const l = list.filter(x => x.niveau === niveau); return l.length ? block(title + ' (' + l.length + ')', '', h('ul', { class: 'pj-checks pj-checks--' + niveau }, l.map(x => h('li', null, h('span', null, x.texte), x.point ? h('button', { type: 'button', class: 'btn btn--small', onclick: () => { ctx.p.points = ctx.p.points.split('\n').filter(t => t !== x.texte).join('\n'); ctx.changed(); ctx.redraw(); } }, 'C\'est vérifié') : h('a', { href: href(ctx.p, ALIAS[x.onglet] || x.onglet), onclick: () => viser(x.texte) }, niveau === 'info' ? 'Voir' : 'Corriger'), (x.retirer || []).map(r => h('button', { type: 'button', class: 'btn btn--small', onclick: () => drop(ctx, r) }, 'Retirer ' + r.nom)), x.garder ? h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { ctx.p.accepte = [ctx.p.accepte, x.texte].filter(Boolean).join('\n'); ctx.changed(); ctx.redraw(); } }, 'Garder quand même') : null)))) : null; };
      return list.length ? [group('erreur', 'À corriger'), group('alerte', 'À vérifier'), group('info', 'À savoir')] : ctx.p.materiel.length ? [h('section', { class: 'pj-bon' }, h('span', { class: 'pj-bon__c', 'aria-hidden': 'true' }, '✓'), h('div', null, h('h2', { class: 'pp-h2' }, 'Dossier cohérent'), h('ul', null, ['Le besoin est couvert par le matériel', 'Les appareils vont ensemble', 'Le câblage tient sur le switch'].map(t => h('li', null, t))), h('a', { class: 'btn btn--primary', href: href(ctx.p, 'dossier') }, 'Voir le dossier')))] : [block(ctx.p.materiel.length ? 'Dossier cohérent' : 'Rien à contrôler pour l\'instant', !ctx.p.materiel.length ? 'Ajoutez du matériel : les points à vérifier apparaîtront ici.' : 'Aucun écart trouvé entre le besoin, le matériel et le câblage.')];
    },

    dossier: ctx => [
      block('Remettre le dossier', '', h('ul', { class: 'pj-livres' },
        out('Pour le client', 'Salle, besoin, fonctionnement et matériel.', 'PDF client', () => exportPdf(ctx.p, true), true, apercuSalle(ctx)),
        out('Pour l\'installateur', 'Dossier complet, avec le câblage.', 'PDF complet', () => exportPdf(ctx.p, false), false, APERCU_CABLAGE()))),
      explication(ctx),
      block('Sauvegarde', ctx.p.sauve ? 'Dernière sauvegarde le ' + fmtDate(ctx.p.sauve) + '.' : 'Ce projet n\'existe que dans ce navigateur.', h('div', { class: 'pp-actions' },
        h('button', { type: 'button', class: 'btn', onclick: async () => {
          let fichiers = null; try { fichiers = await F.pack(ctx.p.id); } catch { toast('Les pièces jointes n\'ont pas pu être ajoutées à la sauvegarde'); }
          ctx.p.sauve = today(); save(ctx.p, false);
          A.downloadFile(slug(ctx.p.nom) + '.json', JSON.stringify(fichiers && fichiers.length ? Object.assign({}, ctx.p, { fichiers }) : ctx.p, null, 2), 'application/json'); ctx.redraw();
        } }, 'Télécharger la sauvegarde'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: async () => { const c = E.create(Object.assign({}, ctx.p, { id: null, nom: ctx.p.nom + ' (copie)', sauve: '' })); if (save(c)) { let ok = true; try { await F.copy(ctx.p.id, c.id); } catch { ok = false; } toast(ok ? 'Copie créée' : 'Copie créée, sans les pièces jointes'); navigate(href(c)); } } }, 'Dupliquer'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { const id = ctx.p.id; navigate('#/projets'); setTimeout(() => { effacer([id], () => navigate('#/projets/' + id + '/dossier')); dispatchEvent(new HashChangeEvent('hashchange')); }, 0); } }, 'Supprimer le projet')))]
  };
  /** Le fonctionnement : proposé d'après le matériel, puis libre. */
  function explication(ctx) {
    const p = ctx.p, texte = expliquer(p);
    if (E.suggest(p, texte)) save(p, false);
    const note = h('p', { class: 'pp-note pj-explain' });
    const show = () => {
      const auto = p.fonctionnement && p.fonctionnement === p.explique;
      fill(note, !texte ? 'Ajoutez du matériel : une explication sera proposée ici.' : auto ? 'Proposé d\'après votre matériel. Modifiez-le librement.' : [p.explique !== texte ? h('span', { class: 'pj-explain__alerte' }, 'Le matériel a changé depuis : relisez ce texte. ') : null, h('button', { type: 'button', class: 'pj-filters__more', onclick: () => { p.explique = p.fonctionnement; E.suggest(p, texte); ctx.changed(); ctx.redraw(); } }, 'Reprendre l\'explication proposée')]);
    };
    show();
    const text = grow('pj-brief__text', { id: 'pj-explain', rows: 4, 'aria-label': 'Le fonctionnement, en phrases simples' }, p.fonctionnement, v => { p.fonctionnement = v; show(); ctx.changed(); });
    return block('Le fonctionnement, en phrases simples', '', h('div', null, text.box, note));
  }
  /** « Corriger » mène droit au champ concerné, une fois la page ouverte. */
  function viser(texte) {
    const b = /^Demande sans réponse/.test(texte) ? '.pj-asks' : /faudrait/.test(texte) ? '.pj-room__deja' : /^La demande du client dit/.test(texte) ? '.pj-brief' : '';
    if (b) setTimeout(() => { let n = document.querySelector(b); if (!n) return; if (b === '.pj-asks') { const q = [...n.querySelectorAll('.pj-ask')].find(y => { const t = y.querySelector('textarea'); return t && t.value.trim() && texte.includes(t.value.trim()); }); if (q) n = q; } n.scrollIntoView({ block: 'center' }); const f = n.querySelector('textarea, input[type=number]'); if (f) f.focus({ preventScroll: true }); }, 700);
  }
  /** Un document à remettre : sa page en miniature, son contenu, son bouton. */
  const out = (title, text, label, run, fort, dessin) => h('li', { class: 'pj-livre' }, h('div', { class: 'pj-page', 'aria-hidden': 'true' }, h('b', null, title.replace('Pour ', '')), dessin, h('i'), h('i'), h('i')),
    h('div', { class: 'pj-livre__t' }, h('h3', null, title), h('p', { class: 'pp-note' }, text), h('button', { type: 'button', class: 'btn' + (fort ? ' btn--primary' : ''), onclick: run }, label)));
  const APERCU_CABLAGE = () => { const s = h('span', { class: 'pj-page__d' }); s.innerHTML = '<svg viewBox="0 0 120 80" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M32 20h14v14h10M32 60h14V46h10M76 34h12V20h8M76 46h12v14h8"/><g fill="#fff"><rect x="6" y="11" width="26" height="18" rx="3"/><rect x="6" y="51" width="26" height="18" rx="3"/><rect x="54" y="26" width="22" height="28" rx="3"/><rect x="92" y="11" width="22" height="18" rx="3"/><rect x="92" y="51" width="22" height="18" rx="3"/></g></svg>'; return s; };
  function apercuSalle(ctx) {
    const s = h('span', { class: 'pj-page__d mq-papier-mini' });
    A.loadModeles().then(async M => { const D = await M.load(), x = pieceDe(ctx.p, D); s.append(x.genre === 'autre' ? APERCU_CABLAGE().firstChild : M.vignette(formeDe(D, x), x.longueur, x.largeur)); }).catch(err => console.warn('[Assistant AV] aperçu :', err));
    return s;
  }

  /* ---------- exports ---------- */
  function download(name, blob) {
    const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Fichier « ' + name + ' » téléchargé');
  }
  /** Plan de la salle en image, sur fond blanc, pour le PDF. */
  async function planImage(p) {
    const M = await A.loadModeles(), D = await M.load(), s = pieceDe(p, D);
    return s.genre === 'autre' ? null : M.image(formeDe(D, s), s.longueur, s.largeur, M.rolesDuPlan(lignesPlan(p.materiel)), { mic: s.mic, couv: D.couverture, pouces: s.diag });
  }
  async function exportPdf(p, client) {
    p = E.visible(p);
    const controle = counts(p), image = Number(params(p.piece).diag) || 0;
    const e = controle.e + p.besoins.filter(b => b.exigence.trim() && !E.answered(b)).length;
    if (client && e && !await askUser(plural(e, 'point reste', 'points restent') + ' à régler dans ce dossier. La liste s\'ouvre sous le nom du projet.', 'Créer quand même', { title: 'Créer le PDF client ?' })) return;
    let PDF;
    try { PDF = await A.loadScript('pdf.js', 'DIAGSAV_PDF'); } catch (err) { toast('Export indisponible : ' + err.message); return; }
    const date = fmtDate(today());
    const doc = PDF.create({ title: p.nom, footer: p.nom + ' — ' + date });
    /** Tableau sans ses colonnes vides ; la place gagnée est répartie. */
    const tableau = (cols, rows) => { const k = cols.map((_, i) => rows.some(r => String(r[i] == null ? '' : r[i]).trim())), s = cols.reduce((a, c, i) => a + (k[i] ? c[1] : 0), 0); doc.table(cols.filter((_, i) => k[i]).map(([label, w]) => ({ label, w: w / s })), rows.map(r => r.filter((_, i) => k[i]))); };
    const t = (title, cols, rows) => { if (!rows.length) return; doc.heading(title, { keep: 60 }); tableau(cols, rows); };
    const paras = text => text.trim().split(/\n+/).forEach(x => doc.text(x, { after: 4 }));
    doc.marque(); doc.text(p.nom, { size: 22, bold: true, after: 3 });
    doc.text([p.client, (client ? 'Présentation' : 'Dossier technique') + ' du ' + date, p.echeance ? 'fin du projet le ' + fmtDate(p.echeance) : ''].filter(Boolean).join(' · '), { size: 11, color: '#555555', after: 6 });
    { const s = salleTexte(p); if (p.brief.trim() || s.length) { doc.heading('Le besoin'); if (p.brief.trim()) paras(p.brief); s.forEach(x => doc.text(x, { after: 4 }));
      if (s.length) try { const im = await planImage(p); if (im) doc.image(im, 320); } catch (err) { console.error('[Assistant AV] plan absent du PDF', err); } } }
    t('Réponse au besoin', [['Demande', .34], ['Solution', .5], ['État', .16]], p.besoins.map(b => [b.exigence, b.solution || (b.lien ? p.materiel.filter(r => E.lie(r, b.lien)).map(r => (E.qty(r) > 1 ? E.qty(r) + ' × ' : '') + r.nom + (E.tailleDe(r) ? ', ' + E.tailleDe(r) : '')).join(' ; ') : '') || '—', client && !E.answered(b) ? 'À définir ensemble' : E.stateOf(b)]));
    if (p.fonctionnement.trim()) { doc.heading('Le fonctionnement'); paras(p.fonctionnement); }
    t('Les choix et leur justification', client ? [['Sujet', .24], ['Retenu', .28], ['Pourquoi', .48]] : [['Sujet', .18], ['Retenu', .22], ['Écarté', .2], ['Pourquoi', .4]], p.choix.map(c => client ? [c.sujet, c.retenu, c.pourquoi] : [c.sujet, c.retenu, c.ecarte, c.pourquoi]));
    if (client || !E.options.details) for (const [titre, keep] of p.materiel.some(E.existant) ? [['Le matériel à ajouter', false], ['Le matériel déjà sur place', true]] : [[client ? 'Le matériel' : 'Liste du matériel', false]])
      t(titre, [['Matériel', .38], ['Descriptif', .54], ['Qté', .08]], p.materiel.filter(r => E.existant(r) === keep).map(r => [r.nom, (E.demande(p, r) ? 'Demandé. ' : '') + (client && E.raisonDe(r) ? E.raisonDe(r).replace(/\.?$/, '. ') : '') + (describePdf(r, client ? E.raisonDe(r) : '') || (fonctions.find(f => f.id === r.fonction) || {}).label || '') + (image && !keep && vue(r).roles.includes('projecteur') ? '. Toile à prévoir : image de ' + image + ' pouces au moins' : '') + (r.inclus ? '. ' + r.inclus + ' : ne pas commander à part' : ''), r.inclus ? '(' + E.qty(r) + ')' : E.qty(r)]));
    if (client) { /* le câblage ne concerne que l'installateur */ }
    else {
      try { const f = (await A.loadCablage()).figure(p, optionsSchema({ p })); if (f) { doc.heading('Schéma de câblage', { keep: 160 }); doc.figure(f); } } catch (err) { console.error('[Assistant AV] schéma absent du PDF', err); }
      if (E.options.details) t('Liste du matériel', E.options.prix ? [['Lot', .11], ['Matériel', .33], ['Qté', .06], ['Prix HT', .12], ['Fourni par', .12], ['Remarque', .26]] : [['Lot', .12], ['Matériel', .38], ['Qté', .07], ['Fourni par', .13], ['Remarque', .3]], p.materiel.map(r => { const l = E.linePrice(p, r); return [r.lot, r.nom + (r.reperes ? ' [' + r.reperes + ']' : ''), E.qty(r), ...(E.options.prix ? [l == null ? '—' : E.euro(l)] : []), E.FOURNI[r.fourni] || 'Nous', r.remarque]; }));
      if (E.options.prix && p.materiel.some(r => E.num(r.prix) != null)) doc.text('Total HT : ' + E.euro(E.total(p)), { bold: true });
      for (const s of E.switchStats(p)) if (s.used) { doc.heading('Ports : ' + s.nom, { keep: 60 }); doc.text(s.used + (s.used > 1 ? ' ports utilisés' : ' port utilisé') + (s.ports ? ' sur ' + s.ports : '') + (s.watts || s.budget ? ', ' + s.watts.toLocaleString('fr-FR') + ' W de PoE' : '') + (s.budget ? ' sur ' + s.budget + ' W' : ''), { size: 9.5, color: '#555555', after: 4 });
        const first = !p.switchs.length || p.switchs[0].nom === s.nom;
        tableau([['Port', .13], ['Équipement', .37], ['PoE', .12], ['Usage', .19], ['Emplacement', .19]], p.ports.filter(r => r.sw ? A.normalize(r.sw) === A.normalize(s.nom) : first).map(r => [r.port, r.materiel, r.poe, r.usage, r.lieu])); }
      t('Liaisons directes', [['De', .22], ['Port', .1], ['Câble', .14], ['Vers', .22], ['Port', .1], ['Remarque', .22]], p.liaisons.map(l => [l.de, l.portDe, l.cable, l.vers, l.portVers, l.note]));
    }
    if (!client) { const l = controle.list.filter(x => x.niveau !== 'info'); if (l.length) { doc.heading('À vérifier avant de commander', { keep: 60 }); l.forEach(x => doc.text('• ' + x.texte, { size: 10, after: 4 })); } }
    const open = p.reserves.filter(r => r.texte.trim() && r.etat !== 'clos' && (!client || /client|dsi/i.test(r.avec)));
    t(client ? 'À confirmer avec vous' : 'Points à confirmer', [['Point', .68], ['Avec', .16], ['Pour le', .16]], open.map(r => [r.texte, r.avec, fmtDate(r.echeance)]));
    if (!client) t('Risques et plans B', [['Risque', .28], ['Criticité', .1], ['Prévention', .31], ['Plan B', .31]], p.risques.map(r => [r.risque, (E.num(r.proba) || 0) * (E.num(r.impact) || 0) || '—', r.prevention, r.planb]));
    download(slug(p.nom) + (client ? '-client' : '-dossier') + '.pdf', doc.toBlob());
  }

  /* ---------- un projet ---------- */
  const onglets = new Map(), onglet = id => onglets.get(id) || 'materiel';   // dernier onglet ouvert, pour le retour
  function pageProject(root, id, tab) {
    const p = all().find(x => x.id === id);
    if (!p) { toast('Ce projet n\'est pas sur cet appareil'); navigate('#/projets', { replace: true }); return; }
    tab = ALIAS[tab] || tab;
    if (!VIEWS[tab] || (tab === 'suivi' && !E.options.suivi)) tab = 'besoin';
    const title = h('h1', { class: 'pj-title', tabindex: '-1' });
    const badge = h('a', { href: href(p, 'controle') }), who = h('span', { class: 'pj-who' });
    const body = h('div');
    const crumbs = () => A.renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Projets', href: '#/projets' }, { label: p.nom || 'Sans nom' }]);
    const ctx = {
      p, onChange: null, onGear: null, onBack: null,
      title() { title.textContent = p.nom || 'Sans nom'; who.textContent = [p.client, p.echeance && 'fin le ' + fmtDate(p.echeance)].filter(Boolean).join(', '); crumbs(); },
      refresh() {
        const s = status(counts(p));
        badge.className = 'pj-state pj-state--' + s.cls; badge.textContent = s.text; badge.hidden = !s.text;
        const opts = values => [...new Set(values.filter(Boolean))].map(value => ({ value }));
        sources = {
          'pj-names': opts(p.materiel.flatMap(r => r.reperes ? r.reperes.split(/[,;]/).map(x => x.trim()) : [r.nom])),
          'pj-switchs': opts(p.switchs.map(x => x.nom)), 'pj-poe': opts(['Non', 'PoE', 'PoE+', 'PoE++', 'PoE++ type 4']),
          'pj-avec': opts(['Client', 'DSI', 'Prestataire', 'Fabricant', 'Interne'])
        };
      },
      changed() { if (!all().some(x => x.id === p.id)) { toast('Ce projet a été supprimé dans un autre onglet'); navigate('#/projets'); return; } save(p); ctx.refresh(); if (ctx.onChange) ctx.onChange(); },
      /** Le matériel a changé : le câblage proposé est recalculé. */
      gear() {
        const bad = () => fit(p).list.filter(x => x.niveau !== 'info').map(x => x.sur), before = ctx.bad || [], done = settle(p);
        ctx.bad = bad(); ctx.changed();
        if (ctx.onGear) ctx.onGear(done);
        if (document.querySelector('.pj-picker[open]')) return;
        ctx.redraw();
        if (done.length) toast('Adapté : ' + change(done[0])); else if (ctx.bad.some(x => !before.includes(x))) toast('Ce matériel ne va plus ensemble : voir en haut de la page');
      },
      redraw() { ctx.onChange = null; fill(body, VIEWS[tab](ctx)); }
    };
    E.autoCable(p, info, regCable); if (tab === 'cablage') save(p, false);   // les alertes ont besoin du câblage à jour, quel que soit l'onglet
    const edit = h('button', { type: 'button', class: 'pj-close pj-name__edit', 'aria-label': 'Modifier le nom, le client et la date', onclick: () => infos(ctx) }, glyph('', PENCIL));
    live = ctx; onglets.set(p.id, tab);
    ctx.bad = fit(p).list.filter(x => x.niveau !== 'info').map(x => x.sur);
    ctx.title(); ctx.refresh();
    fill(root, h('header', { class: 'pj-head' }, h('div', { class: 'pj-name' }, title, edit), h('p', { class: 'pj-meta' }, badge, who)),
      h('nav', { class: 'filters filters--text pp-tabs pj-tabs', 'aria-label': 'Rubriques du projet' }, TABS.map(([t, l]) => h('a', { class: 'ftext', href: href(p, t), 'aria-current': t === tab ? 'true' : null }, l))),
      body);
    ctx.redraw();
    window.scrollTo(0, 0);
  }

  /** Lien vers les questions, rattachées au projet ; reprend les réponses déjà données. */
  function recoLink(p) {
    const qs = (p.reco.split('?')[1] || '').split('&').filter(x => x && !x.startsWith('projet='));
    return '#/recommander?' + ['projet=' + p.id, ...qs].join('&');
  }
  /** Verse une recommandation (dossier construit par app.js) dans le projet, ou dans un nouveau. */
  async function fromReco(d, hash, lien, piece = '', depart = null) {
    const base = lien ? all().find(x => x.id === lien.id) : depart ? E.create({ nom: depart.nom, salle: depart.garde.length ? 'existante' : '', materiel: depart.garde.map(enPlaceDe) }) : E.create({ nom: 'Nouveau projet' });
    if (!base) { toast('Ce projet n\'est plus sur cet appareil'); return; }
    const avantTout = JSON.stringify(base), ancien = base.materiel.filter(r => r.origine === 'reco').map(r => [r.nom, vue(r).roles]);
    const r = E.applyReco(base, d, hash, today());
    // réponses données en détail : la forme de la salle est gardée, ses mesures suivent
    const avant = params(base.piece || (depart ? 'genre=' + ({ formation: 'formation', conference: 'conference' }[depart.id] || 'reunion') : '')), rep = params(hash.split('?')[1] || '');
const type = { reunion: 'reunion', u: 'reunion', formation: 'reunion', conference: 'conf' }[avant.genre];
    r.projet.piece = piece || (type && type === rep.type && rep.longueur ? pieceTexte(Object.assign({ genre: avant.genre, jauge: rep.jauge, longueur: rep.longueur, largeur: rep.largeur }, avant.veut != null ? { veut: avant.veut.split('.').filter(Boolean), visio: rep.visio || avant.visio, gamme: rep.n } : {})) : '');
    adapted.delete(r.projet.id); if (piece) {
      recable(r.projet); corriger(r.projet, rep);
      const sw = fit(r.projet).list.find(x => x.sur === 'switch' && x.fix && x.fix.type === 'ajouter');   // appareils gardés qui ont besoin d'un switch
      if (sw) { E.applyFix(r.projet, sw.fix, info); recable(r.projet); corriger(r.projet, rep); }
    }   // ce qui était montré dans la page Besoin
    await tailleMini(r.projet, rep);
    noterPoints(r.projet, d);
    settle(r.projet); r.projet.demande = signature(r.projet);
    if (!save(r.projet)) return;
    if (ancien.length) {
      const neuf = r.projet.materiel.filter(x => x.origine === 'reco').map(x => [x.nom, vue(x).roles]), parti = ancien.filter(a => !neuf.some(b => b[0] === a[0])), venu = neuf.filter(b => !ancien.some(a => a[0] === b[0])), l = [], vus = ['ecran', 'projecteur'];
      for (const a of parti) { const k = venu.findIndex(b => b[1].some(y => a[1].includes(y) || (vus.includes(y) && a[1].some(z => vus.includes(z))))); l.push(k < 0 ? a[0] + ' retiré' : a[0] + ' remplacé par ' + venu.splice(k, 1)[0][0]); }
      venu.forEach(b => l.push(b[0] + ' ajouté'));
      if (l.length) barre(l.slice(0, 2).join(', ') + (l.length > 2 ? ' et ' + plural(l.length - 2, 'autre changement', 'autres changements') : ''), r.projet.id, () => { if (!live || live.p.id !== r.projet.id) return; const a = JSON.parse(avantTout); for (const k of ['materiel', 'switchs', 'ports', 'liaisons', 'reco', 'points', 'demande', 'ignore']) live.p[k] = a[k]; live.changed(); live.redraw(); });
      else toast('La proposition reste la même');
    } else toast(plural(r.ajoutes, 'matériel proposé', 'matériels proposés') + (r.gardes.length ? ', ' + plural(r.gardes.length, 'déjà présent', 'déjà présents') : ''));
    navigate(href(r.projet, lien ? 'materiel' : 'besoin'));
  }

  let ready = null;
  async function render(route, root) {
    await (ready = ready || loadBook());
    const [id, tab] = route.sub || [];
    if (id) pageProject(root, id, tab); else await pageList(root);
  }
  /** Derniers projets, pour l'accueil. */
  const recent = async n => { await (ready = ready || loadBook()); return all().sort((a, b) => b.maj.localeCompare(a.maj)).slice(0, n).map(card); };
  const get = id => all().find(x => x.id === id) || null;

  window.DIAGSAV_PROJETS = { render, recent, onglet, get, fromReco, fiche, simule, capacite, prevus, enPlaceModele, rolesDe, chercheur, ajouterA, nouveau, modele, garderModele, partir, formes: GENRES.filter(g => g[2]).map(g => [g[0], g[1]]), supprimerProjets, pret: () => (ready = ready || loadBook()) };
})();
