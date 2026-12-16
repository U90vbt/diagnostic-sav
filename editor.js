/* =========================================================================
   DIAG·SAV — Éditeur des procédures
   Chargé à la demande par app.js (onglet « Éditeur »). 100 % local :
   - lit le decisions.json / catalogue.json publiés ou un fichier choisi sur l'ordinateur ;
   - enregistre un brouillon sur l'appareil (localStorage) ;
   - exporte des fichiers à publier via l'interface web de GitHub.
   Aucun appel réseau sortant, aucun jeton, aucune écriture dans le dépôt.
   ========================================================================= */
(() => {
  'use strict';

  const A = window.DIAGSAV;
  if (!A) { console.error('[DIAG·SAV] editor.js doit être chargé par app.js'); return; }
  const { h, toast, truncate, normalize } = A;

  const DRAFT_KEY = 'diagsav.editor.draft.v1';
  const SEV_LABEL = { low: 'Faible', moderate: 'Modéré', high: 'Élevé' };

  // Écrans spécialisés (déclarés plus bas) et vue arborescente.
  const screens = {};
  let treeView = null;

  const E = {
    ready: false,
    dec: null, cat: null,          // données en cours d'édition
    base: null,                    // { dec, cat } : fichiers publiés au moment de l'ouverture
    savedAt: null,
    conflict: false,               // le fichier publié a changé depuis le brouillon
    root: null, route: null,
    pendingDelete: null,           // suppression en attente de confirmation (clé)
    localImages: {}                // src → { url, blob, name } : images ajoutées dans cette session (pas encore publiées)
  };

  /* ---------------------------------------------------------------------
     Utilitaires
     --------------------------------------------------------------------- */
  const clone = o => JSON.parse(JSON.stringify(o));
  const fmt = o => JSON.stringify(o, null, 2);
  const today = () => new Date().toISOString().slice(0, 10);

  function slug(text) {
    return normalize(text).replace(/\./g, ' ').trim().replace(/\s+/g, '-').slice(0, 40).replace(/-+$/, '') || 'element';
  }

  function hashStr(str) {
    let x = 5381;
    for (let i = 0; i < str.length; i++) x = ((x << 5) + x + str.charCodeAt(i)) | 0;
    return (x >>> 0).toString(36);
  }
  const stamp = dec => hashStr(fmt(dec));

  /** Identifiant libre : base, base-2, base-3… */
  function uniqueId(base, taken) {
    let id = base, n = 2;
    while (taken(id)) id = base + '-' + n++;
    return id;
  }

  function nodeLabel(id) {
    const n = E.dec.nodes[id];
    if (!n) return '⚠ étape introuvable (' + id + ')';
    return n.type === 'result'
      ? 'Résultat · ' + truncate(n.title || '(sans titre)', 70)
      : 'Question · ' + truncate(n.text || '(sans texte)', 70);
  }

  function symptomById(id) { return (E.dec.symptoms || []).find(s => s.id === id); }

  /** Étapes atteignables depuis un symptôme (ordre de parcours). */
  function reachable(startId) {
    const out = [], seen = new Set(), stack = [startId];
    while (stack.length) {
      const id = stack.shift();
      if (!id || seen.has(id) || !E.dec.nodes[id]) continue;
      seen.add(id); out.push(id);
      for (const o of E.dec.nodes[id].options || []) if (o.next) stack.push(o.next);
    }
    return out;
  }

  /** Chemin le plus court du départ d'un symptôme jusqu'à une étape (pour « Tester à partir d'ici »). */
  function pathTo(sym, target) {
    const queue = [[sym.start]], seen = new Set([sym.start]);
    while (queue.length) {
      const path = queue.shift(), last = path[path.length - 1];
      if (last === target) return path;
      for (const o of (E.dec.nodes[last] && E.dec.nodes[last].options) || []) {
        if (o.next && E.dec.nodes[o.next] && !seen.has(o.next)) { seen.add(o.next); queue.push([...path, o.next]); }
      }
    }
    return null;
  }
  const diagHref = (symId, path) => '#/d/' + [symId, ...path].map(encodeURIComponent).join('/');

  /** Symptôme « propriétaire » de chaque étape (le premier qui l'atteint). */
  function ownerMap() {
    const map = new Map();
    for (const s of E.dec.symptoms || []) for (const id of reachable(s.start)) if (!map.has(id)) map.set(id, s);
    return map;
  }

  /* ---------------------------------------------------------------------
     Brouillon (localStorage, sur cet appareil uniquement)
     --------------------------------------------------------------------- */
  function readDraft() {
    try {
      const d = JSON.parse(localStorage.getItem(DRAFT_KEY) || 'null');
      return d && d.dec && d.cat ? d : null;
    } catch { return null; }
  }
  let saveTimer = null;
  function saveDraftSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        E.savedAt = Date.now();
        localStorage.setItem(DRAFT_KEY, JSON.stringify({ v: 2, savedAt: E.savedAt, baseStamp: stamp(E.base.dec), recoStamp: stamp(E.base.reco), newsStamp: stamp(E.base.news), dec: E.dec, cat: E.cat, reco: E.reco, news: E.news, conn: E.conn }));
      } catch (err) {
        toast('Brouillon non enregistré : stockage du navigateur indisponible ou plein');
      }
      updateChrome();
    }, 400);
  }
  function clearDraft() {
    try { localStorage.removeItem(DRAFT_KEY); } catch { /* ignoré */ }
  }

  /** À appeler après toute modification. rerender = reconstruire l'écran (ajout / suppression). */
  function changed(rerender) {
    saveDraftSoon();
    if (rerender) render(E.route, E.root);
    else updateChrome();
  }

  /* ---------------------------------------------------------------------
     Différences avec les fichiers publiés
     --------------------------------------------------------------------- */
  function diffCollection(before, after) {
    const b = before || {}, a = after || {};
    const res = { added: [], removed: [], modified: [] };
    for (const k of Object.keys(a)) {
      if (!(k in b)) res.added.push(k);
      else if (fmt(a[k]) !== fmt(b[k])) res.modified.push(k);
    }
    for (const k of Object.keys(b)) if (!(k in a)) res.removed.push(k);
    return res;
  }
  const byId = list => Object.fromEntries((list || []).map(x => [x.id, x]));

  function computeDiff() {
    const d = {
      symptoms: diffCollection(byId(E.base.dec.symptoms), byId(E.dec.symptoms)),
      nodes: diffCollection(E.base.dec.nodes, E.dec.nodes),
      products: diffCollection(E.base.dec.products, E.dec.products),
      families: diffCollection(E.base.dec.families, E.dec.families),
      facts: diffCollection(E.base.cat.products, E.cat.products),
      reco: diffCollection(recoFlat(E.base.reco), recoFlat(E.reco)),
      news: diffCollection(byId(E.base.news.items), byId(E.news.items)),
      conn: diffCollection(E.base.conn.produits || {}, E.conn.produits || {})
    };
    const metaChanged = fmt(E.base.dec.meta) !== fmt(E.dec.meta) || fmt(E.base.dec.categories) !== fmt(E.dec.categories);
    d.total = ['symptoms', 'nodes', 'products', 'families', 'facts', 'reco', 'news', 'conn']
      .reduce((n, k) => n + d[k].added.length + d[k].removed.length + d[k].modified.length, 0) + (metaChanged ? 1 : 0);
    d.decChanged = fmt(E.base.dec) !== fmt(E.dec);
    d.catChanged = fmt(E.base.cat) !== fmt(E.cat);
    d.recoChanged = fmt(E.base.reco) !== fmt(E.reco);
    d.newsChanged = fmt(E.base.news) !== fmt(E.news);
    d.connChanged = fmt(E.base.conn) !== fmt(E.conn);
    if (d.newsChanged && !(d.news.added.length + d.news.removed.length + d.news.modified.length)) d.total++;
    return d;
  }

  /* ---------------------------------------------------------------------
     Validation (decisions.json via app.js + contrôles du catalogue)
     --------------------------------------------------------------------- */
  function issues() {
    const list = A.validateDetailed(E.dec);
    const has = pid => !!(E.dec.products || {})[pid];
    for (const msg of A.validateReco(E.reco, has)) list.push({ msg, ref: { kind: 'reco', id: '' } });
    for (const msg of A.validateNews(E.news, has)) list.push({ msg, ref: { kind: 'news', id: '' } });
    for (const [pid, entry] of Object.entries(E.cat.products || {})) {
      const pr = (E.dec.products || {})[pid];
      if (!pr) list.push({ msg: 'Le catalogue contient des caractéristiques pour un produit qui n\'existe plus (« ' + pid + ' »).', ref: null });
      else if (!(entry.facts || []).filter(f => String(f).trim()).length) list.push({ msg: 'Le produit « ' + pr.brand + ' ' + pr.model + ' » n\'a aucune caractéristique.', ref: { kind: 'product', id: pid } });
    }
    return list;
  }

  function refHref(ref) {
    if (!ref) return null;
    if (ref.kind === 'symptom') return '#/editeur/symptome/' + encodeURIComponent(ref.id);
    if (ref.kind === 'node') return '#/editeur/etape/' + encodeURIComponent(ref.id);
    if (ref.kind === 'product') return '#/editeur/produit/' + encodeURIComponent(ref.id);
    if (ref.kind === 'family') return '#/editeur/famille/' + encodeURIComponent(ref.id);
    if (ref.kind === 'reco') return '#/editeur/reco';
    if (ref.kind === 'news') return '#/editeur/veille';
    return null;
  }

  /* ---------------------------------------------------------------------
     Petits composants de formulaire
     --------------------------------------------------------------------- */
  let fieldSeq = 0;
  function field(label, control, hint) {
    const id = control.id || ('f' + (++fieldSeq));
    control.id = id;
    return h('div', { class: 'ed-field' },
      h('label', { class: 'ed-label', for: id }, label),
      control,
      hint ? h('p', { class: 'ed-hint' }, hint) : null);
  }

  function textInput(value, onInput, opts = {}) {
    const el = h(opts.multiline ? 'textarea' : 'input', {
      class: 'ed-input' + (opts.multiline ? ' ed-input--area' : ''),
      type: opts.multiline ? null : (opts.type || 'text'),
      rows: opts.multiline ? String(opts.rows || 3) : null,
      placeholder: opts.placeholder || null,
      readonly: opts.readonly || null,
      inputmode: opts.inputmode || null
    });
    el.value = value == null ? '' : value;
    el.addEventListener('input', () => onInput(el.value));
    return el;
  }

  /** Case à cocher avec libellé (et aide facultative). */
  function checkField(label, checked, onChange, hint) {
    const id = 'f' + (++fieldSeq);
    return h('div', { class: 'ed-field ed-field--check' },
      h('label', { class: 'ed-check', for: id },
        h('input', { type: 'checkbox', id, checked: checked ? true : null, onchange: ev => onChange(ev.target.checked) }), ' ' + label),
      hint ? h('p', { class: 'ed-hint' }, hint) : null);
  }
  function selectInput(options, value, onChange, opts = {}) {
    const el = h('select', { class: 'ed-input ed-select' });
    const addOpt = (parent, o) => {
      const opt = h('option', { value: o.value }, o.label);
      if (o.value === value) opt.selected = true;
      parent.append(opt);
    };
    if (opts.placeholder) addOpt(el, { value: '', label: opts.placeholder });
    for (const o of options) {
      if (o.group) {
        const g = h('optgroup', { label: o.group });
        o.options.forEach(x => addOpt(g, x));
        el.append(g);
      } else addOpt(el, o);
    }
    if (value && ![...el.options].some(o => o.value === value)) {
      addOpt(el, { value, label: '⚠ ' + value + ' (introuvable)' });
      el.value = value;
    }
    el.addEventListener('change', () => onChange(el.value));
    return el;
  }

  /** Liste de textes éditable (actions, mots-clés, caractéristiques). */
  function listEditor(items, onChange, opts = {}) {
    const wrap = h('div', { class: 'ed-list' });
    const draw = () => {
      wrap.replaceChildren(...items.map((val, i) => h('div', { class: 'ed-list__row' },
        h('span', { class: 'ed-list__n', 'aria-hidden': 'true' }, String(i + 1)),
        textInput(val, v => { items[i] = v; onChange(items, false); }, { multiline: !!opts.multiline, rows: 2, placeholder: opts.placeholder }),
        h('div', { class: 'ed-list__tools' },
          h('button', { type: 'button', class: 'ed-icon', title: 'Monter', 'aria-label': 'Monter l\'élément ' + (i + 1), disabled: i === 0 || null,
            onclick: () => { [items[i - 1], items[i]] = [items[i], items[i - 1]]; onChange(items, false); draw(); } }, '↑'),
          h('button', { type: 'button', class: 'ed-icon', title: 'Descendre', 'aria-label': 'Descendre l\'élément ' + (i + 1), disabled: i === items.length - 1 || null,
            onclick: () => { [items[i + 1], items[i]] = [items[i], items[i + 1]]; onChange(items, false); draw(); } }, '↓'),
          h('button', { type: 'button', class: 'ed-icon ed-icon--danger', title: 'Supprimer', 'aria-label': 'Supprimer l\'élément ' + (i + 1),
            onclick: () => { items.splice(i, 1); onChange(items, false); draw(); } }, '✕')
        ))),
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { items.push(''); onChange(items, false); draw(); const last = wrap.querySelectorAll('.ed-input'); last[last.length - 1] && last[last.length - 1].focus(); } },
          '+ ' + (opts.addLabel || 'Ajouter')));
    };
    draw();
    return wrap;
  }

  /** Bouton de suppression en deux temps (pas de boîte de dialogue bloquante). */
  function deleteButton(key, label, onConfirm) {
    const armed = E.pendingDelete === key;
    return h('button', {
      type: 'button', class: 'btn btn--small ' + (armed ? 'btn--danger' : 'btn--ghost'),
      onclick: () => {
        if (E.pendingDelete === key) { E.pendingDelete = null; onConfirm(); }
        else { E.pendingDelete = key; render(E.route, E.root); }
      }
    }, armed ? 'Confirmer la suppression' : label);
  }

  /* ---------------------------------------------------------------------
     Cadre de l'éditeur
     --------------------------------------------------------------------- */
  function chrome(active, content) {
    const iss = issues();
    const diff = computeDiff();
    const tab = (id, href, label, badge) => h('a', { class: 'ed-tab', href, 'aria-current': active === id ? 'page' : null },
      label, badge != null ? h('span', { class: 'ed-tab__badge' + (id === 'verif' && badge ? ' is-warn' : '') }, String(badge)) : null);
    return h('div', { class: 'ed' },
      h('header', { class: 'ed-head' },
        h('div', null,
          h('p', { class: 'eyebrow' }, 'Procédures v' + ((E.dec.meta && E.dec.meta.version) || '?')),
          h('h1', { class: 'ed-title' }, 'Éditeur des procédures')),
        h('div', { class: 'ed-head__actions' },
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => A.startPreview(E.dec, E.cat, '#/', { reco: E.reco, news: E.news, conn: E.conn }) }, 'Tester mes modifications'),
          h('a', { class: 'btn btn--light', href: '#/editeur/export' }, 'Exporter'))),
      h('p', { class: 'ed-status', id: 'ed-status' }, statusText(diff, iss)),
      E.conflict ? h('p', { class: 'ed-alert' },
        'Le fichier publié a changé depuis votre brouillon. Vos modifications sont conservées, mais vérifiez qu\'elles n\'écrasent pas le travail d\'un collègue. ',
        h('a', { href: '#/editeur/export' }, 'Voir les options')) : null,
      h('nav', { class: 'ed-tabs', 'aria-label': 'Sections de l\'éditeur' },
        tab('symptoms', '#/editeur', 'Symptômes', (E.dec.symptoms || []).length),
        tab('products', '#/editeur/produits', 'Produits', Object.keys(E.dec.products || {}).length),
        tab('reco', '#/editeur/reco', 'Avant-vente', (E.reco.modules || []).length),
        tab('news', '#/editeur/veille', 'Veille', E.news.items.length),
        tab('verif', '#/editeur/verif', 'Vérification', iss.length),
        tab('export', '#/editeur/export', 'Exporter', diff.total || null)),
      h('div', { class: 'ed-body' }, content));
  }

  function statusText(diff, iss) {
    const parts = [];
    parts.push(diff.total ? diff.total + ' modification' + (diff.total > 1 ? 's' : '') + ' non publiée' + (diff.total > 1 ? 's' : '') : 'Aucune modification');
    parts.push(iss.length ? iss.length + ' point' + (iss.length > 1 ? 's' : '') + ' à corriger' : 'aucune anomalie');
    if (E.savedAt) parts.push('brouillon enregistré à ' + new Date(E.savedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }));
    return parts.join(' · ');
  }

  function updateChrome() {
    const el = document.getElementById('ed-status');
    if (!el) return;
    const iss = issues(), diff = computeDiff();
    el.textContent = statusText(diff, iss);
    const badges = E.root.querySelectorAll('.ed-tab__badge');
    const tabBadge = href => { const t = E.root.querySelector('.ed-tab[href="' + href + '"] .ed-tab__badge'); return t; };
    const bv = tabBadge('#/editeur/verif'), be = tabBadge('#/editeur/export');
    if (bv) { bv.textContent = String(iss.length); bv.classList.toggle('is-warn', iss.length > 0); }
    if (be) { be.textContent = diff.total ? String(diff.total) : ''; }
  }

  /* ---------------------------------------------------------------------
     Écran : liste des symptômes
     --------------------------------------------------------------------- */
  function screenSymptoms() {
    const cats = E.dec.categories || [];
    const iss = issues();
    const owner = ownerMap();
    const issuesFor = s => iss.filter(x => x.ref && ((x.ref.kind === 'symptom' && x.ref.id === s.id) || (x.ref.kind === 'node' && owner.get(x.ref.id) === s))).length;

    let newTitle = '', newCat = cats[0] ? cats[0].id : '';
    const create = () => {
      const title = newTitle.trim();
      if (!title) { toast('Donnez un titre au symptôme'); return; }
      const id = uniqueId(slug(title), x => !!symptomById(x));
      const startId = uniqueId(id + '-q1', x => !!E.dec.nodes[x]);
      E.dec.nodes[startId] = { type: 'question', text: 'Première question', options: [{ label: 'Oui', next: '' }, { label: 'Non', next: '' }] };
      E.dec.symptoms.push({ id, title, category: newCat, summary: '', keywords: [], start: startId });
      changed(false);
      A.navigate('#/editeur/symptome/' + encodeURIComponent(id));
    };

    const titleIn = textInput('', v => { newTitle = v; }, { placeholder: 'ex. Pas de signal sur le retour scène' });
    titleIn.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); create(); } });

    return h('div', null,
      h('section', { class: 'ed-card ed-new' },
        h('h2', { class: 'ed-h2' }, 'Nouveau symptôme'),
        h('div', { class: 'ed-row' },
          field('Titre', titleIn),
          field('Catégorie', selectInput(cats.map(c => ({ value: c.id, label: c.label })), newCat, v => { newCat = v; }))),
        h('button', { type: 'button', class: 'btn btn--light', onclick: create }, 'Créer le symptôme')),
      h('ul', { class: 'ed-items' }, (E.dec.symptoms || []).map(s => {
        const cat = cats.find(c => c.id === s.category);
        const n = issuesFor(s);
        return h('li', null, h('a', { class: 'ed-item', href: '#/editeur/symptome/' + encodeURIComponent(s.id) },
          h('span', { class: 'ed-item__main' },
            h('span', { class: 'ed-item__title' }, s.title || '(sans titre)'),
            h('span', { class: 'ed-item__sub' }, (cat ? cat.label : 'Sans catégorie') + ' · ' + reachable(s.start).length + ' étapes')),
          n ? h('span', { class: 'ed-pill is-warn' }, n + ' à corriger') : h('span', { class: 'ed-pill' }, 'OK')));
      })));
  }

  /* ---------------------------------------------------------------------
     Écran : un symptôme
     --------------------------------------------------------------------- */
  function screenSymptom(id) {
    const s = symptomById(id);
    if (!s) return notFound('Ce symptôme n\'existe pas (ou plus).', '#/editeur');
    const cats = E.dec.categories || [];
    const questions = Object.entries(E.dec.nodes).filter(([, n]) => n.type === 'question');
    const owner = ownerMap();

    return h('div', null,
      h('p', null, h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur' }, '← Tous les symptômes')),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, s.title || '(sans titre)'),
        field('Titre affiché', textInput(s.title, v => { s.title = v; changed(false); })),
        h('div', { class: 'ed-row' },
          field('Catégorie', selectInput(cats.map(c => ({ value: c.id, label: c.label })), s.category, v => { s.category = v; changed(false); })),
          field('Identifiant', textInput(s.id, () => {}, { readonly: true }), 'Fixé à la création (il figure dans les liens partagés).')),
        field('Résumé', textInput(s.summary, v => { s.summary = v; changed(false); }, { multiline: true, rows: 2 }), 'Une phrase affichée sur la carte d\'accueil.'),
        field('Mots-clés de recherche', textInput((s.keywords || []).join(', '), v => {
          s.keywords = v.split(',').map(x => x.trim()).filter(Boolean); changed(false);
        }, { multiline: true, rows: 2 }), 'Séparés par des virgules : les mots que les techniciens tapent vraiment (« pas de son », « muet »…).'),
        h('label', { class: 'ed-check' }, h('input', { type: 'checkbox', checked: !!s.frequent, onchange: (e) => { if (e.target.checked) s.frequent = true; else delete s.frequent; changed(false); } }),
          ' Symptôme fréquent : lien direct sous les champs de recherche'),
        field('Question de départ', selectInput(
          groupNodes(questions.map(([qid]) => qid), owner),
          s.start, v => { s.start = v; changed(true); }, { placeholder: '— choisir —' })),
        h('div', { class: 'ed-actions' },
          h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/etape/' + encodeURIComponent(s.start) }, 'Modifier la question de départ'),
          s.start && E.dec.nodes[s.start] ? h('button', { type: 'button', class: 'btn btn--small btn--ghost',
            onclick: () => A.startPreview(E.dec, E.cat, diagHref(s.id, [s.start]), { reco: E.reco, news: E.news, conn: E.conn }) }, 'Tester ce symptôme') : null,
          deleteButton('sym:' + s.id, 'Supprimer ce symptôme', () => {
            E.dec.symptoms = E.dec.symptoms.filter(x => x !== s);
            changed(false);
            A.navigate('#/editeur');
          }))),
      typeof treeView === 'function' ? treeView(s) : null);
  }

  /** Options de liste déroulante d'étapes, regroupées par symptôme. */
  function groupNodes(ids, owner) {
    const groups = new Map();
    for (const id of ids) {
      const s = owner.get(id);
      const key = s ? s.title : 'Étapes non rattachées';
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push({ value: id, label: nodeLabel(id) });
    }
    return [...groups.entries()].map(([group, options]) => ({ group, options }));
  }

  function notFound(msg, back) {
    return h('div', { class: 'empty' }, msg, ' ', h('a', { href: back }, 'Retour'));
  }

  /* ---------------------------------------------------------------------
     Écran : vérification
     --------------------------------------------------------------------- */
  function screenVerif() {
    const list = issues();
    if (!list.length) return h('section', { class: 'ed-card' }, h('p', { class: 'ed-ok' }, '✓ Aucune anomalie : les fichiers peuvent être exportés.'));
    return h('section', { class: 'ed-card' },
      h('h2', { class: 'ed-h2' }, list.length + ' point' + (list.length > 1 ? 's' : '') + ' à corriger'),
      h('p', { class: 'ed-hint' }, 'Le site fonctionne malgré ces anomalies, mais les techniciens risquent de tomber sur une impasse.'),
      h('ul', { class: 'ed-issues' }, list.map(x => h('li', null,
        h('span', null, x.msg),
        refHref(x.ref) ? h('a', { class: 'btn btn--small btn--ghost', href: refHref(x.ref) }, 'Corriger') : null))));
  }

  /* ---------------------------------------------------------------------
     Écran : export / import
     --------------------------------------------------------------------- */
  function download(name, text) {
    const blob = new Blob([text], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('✓ Copié dans le presse-papiers'); }
    catch { toast('Copie impossible : utilisez le téléchargement'); }
  }

  function exportedDecisions(version) {
    const d = computeDiff();
    if (!d.decChanged && !d.catChanged) return fmt(E.dec);
    const out = clone(E.dec);
    out.meta = out.meta || {};
    out.meta.version = version || out.meta.version;
    out.meta.updated = today();
    return fmt(out);
  }
  function exportedSimple(obj, flag) {
    if (!computeDiff()[flag]) return fmt(obj);
    const out = clone(obj);
    out.meta = out.meta || {};
    out.meta.updated = today();
    return fmt(out);
  }

  function exportedCatalogue() {
    const d = computeDiff();
    if (!d.catChanged) return fmt(E.cat);
    const out = clone(E.cat);
    out.meta = out.meta || {};
    out.meta.updated = today();
    return fmt(out);
  }

  function bumpVersion(v) {
    const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(v || '');
    return m ? m[1] + '.' + m[2] + '.' + (Number(m[3]) + 1) : (v || '1.0.0');
  }

  function importFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result);
      let data;
      try { data = JSON.parse(text); }
      catch (err) {
        toast('Fichier illisible : erreur de syntaxe' + A.jsonErrorPosition(text, err));
        return;
      }
      if (Array.isArray(data.symptoms) && data.nodes) {
        E.dec = data; toast('✓ ' + file.name + ' chargé comme procédures (decisions.json)');
      } else if (Array.isArray(data.questions) && Array.isArray(data.modules)) {
        E.reco = data; toast('✓ ' + file.name + ' chargé comme recommandations (reco.json)');
      } else if (data.produits && data.types_port) {
        E.conn = data; toast('✓ ' + file.name + ' chargé comme connectique (connectique.json)');
      } else if (Array.isArray(data.items) && data.categories) {
        E.news = data; toast('✓ ' + file.name + ' chargé comme veille (news.json)');
      } else if (data.products && !data.nodes) {
        E.cat = data; toast('✓ ' + file.name + ' chargé comme catalogue (catalogue.json)');
      } else {
        toast('Ce fichier ne ressemble ni à decisions.json ni à catalogue.json');
        return;
      }
      changed(true);
    };
    reader.readAsText(file, 'utf-8');
  }

  /** Images citées par le brouillon mais absentes des fichiers publiés : à déposer dans img/. */
  function newImagesCard() {
    const before = new Set();
    for (const n of Object.values(E.base.dec.nodes || {})) for (const img of n.images || []) before.add(img.src);
    const added = [];
    for (const n of Object.values(E.dec.nodes || {})) for (const img of n.images || []) if (img.src && !before.has(img.src)) added.push(img.src);
    if (!added.length) return null;
    return h('section', { class: 'ed-card' },
      h('h2', { class: 'ed-h2' }, 'Images à déposer (' + added.length + ')'),
      h('p', { class: 'ed-hint' }, 'Sur GitHub, ouvrez le dossier img/ puis « Add file → Upload files ». Déposez-y ces fichiers avant ou en même temps que decisions.json.'),
      h('ul', { class: 'ed-refs' }, added.map(src => {
        const local = E.localImages[src];
        return h('li', null, src.replace(/^img\//, ''), ' ',
          local ? h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => saveFile(local.name, local.blob) }, 'Télécharger à nouveau')
                : h('span', { class: 'ed-hint' }, '(fichier ajouté lors d\'une session précédente)'));
      })));
  }

  function screenExport() {
    const d = computeDiff();
    const iss = issues();
    let version = d.decChanged || d.catChanged ? bumpVersion(E.base.dec.meta && E.base.dec.meta.version) : ((E.dec.meta && E.dec.meta.version) || '');

    const line = (label, c) => {
      const n = c.added.length + c.removed.length + c.modified.length;
      if (!n) return null;
      const bits = [];
      if (c.added.length) bits.push(c.added.length + ' ajouté' + (c.added.length > 1 ? 's' : ''));
      if (c.modified.length) bits.push(c.modified.length + ' modifié' + (c.modified.length > 1 ? 's' : ''));
      if (c.removed.length) bits.push(c.removed.length + ' supprimé' + (c.removed.length > 1 ? 's' : ''));
      return h('li', null, h('strong', null, label + ' : '), bits.join(', '));
    };
    const fileInput = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', id: 'ed-import' });
    fileInput.addEventListener('change', () => { if (fileInput.files[0]) importFile(fileInput.files[0]); fileInput.value = ''; });

    return h('div', { class: 'ed-grid' },
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, 'Modifications à publier'),
        d.total ? h('ul', { class: 'ed-summary' },
          line('Symptômes', d.symptoms), line('Questions et résultats', d.nodes), line('Produits', d.products),
          line('Familles', d.families), line('Caractéristiques (catalogue)', d.facts),
          line('Recommandations (reco.json)', d.reco), line('Veille (news.json)', d.news), line('Connectique (connectique.json)', d.conn))
          : h('p', { class: 'ed-hint' }, 'Aucune modification par rapport aux fichiers publiés.'),
        iss.length ? h('p', { class: 'ed-alert' }, iss.length + ' point' + (iss.length > 1 ? 's' : '') + ' à corriger avant publication. ', h('a', { href: '#/editeur/verif' }, 'Voir la vérification')) : null,
        d.decChanged || d.catChanged ? field('Numéro de version', textInput(version, v => { version = v; }), 'Affiché en haut à droite du site (« Procédures v… ») pour vérifier que les tablettes sont à jour.') : null,
        h('div', { class: 'ed-actions' },
          h('button', { type: 'button', class: 'btn btn--light', onclick: () => download('decisions.json', exportedDecisions(version)) }, 'Télécharger decisions.json'),
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => download('catalogue.json', exportedCatalogue()) }, 'Télécharger catalogue.json'),
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => download('reco.json', exportedSimple(E.reco, 'recoChanged')) }, 'Télécharger reco.json'),
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => download('news.json', exportedSimple(E.news, 'newsChanged')) }, 'Télécharger news.json'),
          h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => download('connectique.json', exportedSimple(E.conn, 'connChanged')) }, 'Télécharger connectique.json'),
          h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => copy(exportedDecisions(version)) }, 'Copier decisions.json'))),
      newImagesCard(),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, 'Publier sur le site'),
        h('ol', { class: 'ed-steps' },
          h('li', null, 'Téléchargez le ou les fichiers modifiés ci-contre (decisions.json, catalogue.json, reco.json, news.json).'),
          h('li', null, 'Sur GitHub, ouvrez le dossier ', h('code', null, 'data'), ' du dépôt.'),
          h('li', null, 'Cliquez sur ', h('strong', null, 'Add file → Upload files'), ' et déposez le fichier : il remplace l\'ancien.'),
          h('li', null, 'Décrivez la modification (ex. « Ajout du symptôme intercom ») puis ', h('strong', null, 'Commit changes'), '.'),
          h('li', null, 'Le site est à jour en 1 à 2 minutes. Vérifiez la version affichée en haut à droite.')),
        h('p', { class: 'ed-hint' }, 'Les fichiers doivent garder exactement leur nom : decisions.json et catalogue.json.')),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, 'Brouillon et fichiers'),
        h('p', { class: 'ed-hint' }, 'Le brouillon est enregistré automatiquement sur cet appareil uniquement. Il n\'est envoyé nulle part.'),
        h('div', { class: 'ed-actions' },
          fileInput,
          h('label', { class: 'btn btn--small btn--ghost', for: 'ed-import' }, 'Importer un fichier JSON…'),
          deleteButton('reset', 'Abandonner le brouillon', () => {
            clearDraft();
            E.dec = clone(E.base.dec); E.cat = clone(E.base.cat); E.reco = clone(E.base.reco); E.news = clone(E.base.news); E.conn = clone(E.base.conn); E.savedAt = null; E.conflict = false;
            toast('Brouillon abandonné : retour aux fichiers publiés');
            render(E.route, E.root);
          }))));
  }

  /* ---------------------------------------------------------------------
     Étapes : création, références
     --------------------------------------------------------------------- */
  function idPrefix(id) {
    const m = /^(.*?)-(?:q\d+|r\d+|r-.+)$/.exec(id || '');
    if (m) return m[1];
    const owner = ownerMap().get(id);
    return owner ? owner.id : 'etape';
  }

  function createNode(type, fromId) {
    const prefix = idPrefix(fromId);
    const nums = Object.keys(E.dec.nodes)
      .map(k => new RegExp('^' + prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '-' + (type === 'question' ? 'q' : 'r') + '(\\d+)$').exec(k))
      .filter(Boolean).map(m => Number(m[1]));
    const next = (nums.length ? Math.max(...nums) : 0) + 1;
    const id = uniqueId(prefix + '-' + (type === 'question' ? 'q' : 'r') + next, k => !!E.dec.nodes[k]);
    E.dec.nodes[id] = type === 'question'
      ? { type: 'question', text: 'Nouvelle question', options: [{ label: 'Oui', next: '' }, { label: 'Non', next: '' }] }
      : { type: 'result', severity: 'low', title: 'Nouveau résultat', actions: [''] };
    return id;
  }

  /** Qui mène à cette étape ? (réponses de questions, départs de symptômes) */
  function incoming(id) {
    const refs = [];
    for (const s of E.dec.symptoms) if (s.start === id) refs.push({ href: '#/editeur/symptome/' + encodeURIComponent(s.id), label: 'Départ du symptôme « ' + s.title + ' »' });
    for (const [nid, n] of Object.entries(E.dec.nodes)) {
      for (const o of n.options || []) if (o.next === id) refs.push({ href: '#/editeur/etape/' + encodeURIComponent(nid), label: 'Réponse « ' + (o.label || '?') + ' » de ' + nodeLabel(nid).toLowerCase() });
    }
    return refs;
  }

  function nodeIssues(id) {
    return issues().filter(x => x.ref && x.ref.kind === 'node' && x.ref.id === id);
  }

  /** Choix de produits : pastilles + liste déroulante groupée par marque. */
  function pickProducts(list, redraw) {
    const products = E.dec.products || {};
    const byBrand = new Map();
    for (const [pid, pr] of Object.entries(products)) {
      if (!byBrand.has(pr.brand)) byBrand.set(pr.brand, []);
      byBrand.get(pr.brand).push({ value: pid, label: pr.brand + ' ' + pr.model });
    }
    const groups = [...byBrand.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr')).map(([group, options]) => ({ group, options }));
    return h('div', { class: 'ed-chips' },
      list.map((pid, i) => h('span', { class: 'chip chip--ghost' },
        products[pid] ? products[pid].brand + ' ' + products[pid].model : '⚠ ' + pid,
        h('button', { type: 'button', class: 'ed-chip-x', 'aria-label': 'Retirer ' + pid, onclick: () => { list.splice(i, 1); redraw(); changed(false); } }, '✕'))),
      selectInput(groups, '', v => { if (v && !list.includes(v)) { list.push(v); redraw(); changed(false); } }, { placeholder: '+ Ajouter un produit…' }));
  }

  /* ---------------------------------------------------------------------
     Images (photos, schémas) : compression dans le navigateur, sans build
     --------------------------------------------------------------------- */
  const IMG_MAX = 1280, IMG_TARGET = 150 * 1024;

  function canvasBlob(canvas, type, q) {
    return new Promise(res => canvas.toBlob(res, type, q));
  }

  /** Redimensionne (1280 px max) et compresse en WebP (JPEG si le navigateur ne sait pas) sous 150 Ko. */
  async function compressImage(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error('image illisible')); i.src = url; });
      const longest = Math.max(img.naturalWidth, img.naturalHeight);
      let side = Math.min(IMG_MAX, longest), type = 'image/webp', blob = null, w = 0, hgt = 0;
      // 1. on baisse la qualité ; 2. si ça ne suffit pas, on réduit la taille (640 px minimum)
      while (true) {
        const scale = side / longest;
        w = Math.round(img.naturalWidth * scale); hgt = Math.round(img.naturalHeight * scale);
        const canvas = document.createElement('canvas');
        canvas.width = w; canvas.height = hgt;
        canvas.getContext('2d').drawImage(img, 0, 0, w, hgt);
        for (const q of [0.82, 0.74, 0.66, 0.58, 0.5]) {
          blob = await canvasBlob(canvas, type, q);
          if (!blob || blob.type !== type) { type = 'image/jpeg'; blob = await canvasBlob(canvas, type, q); }
          if (blob && blob.size <= IMG_TARGET) break;
        }
        if ((blob && blob.size <= IMG_TARGET) || side <= 640) break;
        side = Math.max(640, Math.round(side * 0.8));
      }
      return { blob, width: w, height: hgt, ext: type === 'image/webp' ? 'webp' : 'jpg' };
    } finally { URL.revokeObjectURL(url); }
  }

  function saveFile(name, blob) {
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  function imagesEditor(nodeId, n) {
    const box = h('div', { class: 'ed-images' });
    const input = h('input', { type: 'file', accept: 'image/*', class: 'visually-hidden', id: 'ed-img-' + nodeId.replace(/[^\w-]/g, '') });
    input.addEventListener('change', async () => {
      const file = input.files[0];
      input.value = '';
      if (!file) return;
      const list = n.images || [];
      const base = 'img/' + slug(nodeId) + '-' + (list.length + 1);
      try {
        let entry, blob, name;
        if (/svg/i.test(file.type) || /\.svg$/i.test(file.name)) {
          name = slug(nodeId) + '-' + (list.length + 1) + '.svg';
          blob = file;
          entry = { src: 'img/' + name, alt: '' };
        } else {
          const out = await compressImage(file);
          name = slug(nodeId) + '-' + (list.length + 1) + '.' + out.ext;
          blob = out.blob;
          entry = { src: 'img/' + name, alt: '', width: out.width, height: out.height };
        }
        void base;
        E.localImages[entry.src] = { url: URL.createObjectURL(blob), blob, name };
        n.images = [...list, entry];
        saveFile(name, blob);
        changed(true);   // réaffiche l'écran : la description manquante apparaît dans « à corriger »
        toast('✓ ' + name + ' (' + Math.round(blob.size / 1024) + ' Ko) téléchargée : déposez-la dans le dossier img/ sur GitHub');
      } catch (err) {
        toast('Image non ajoutée : ' + err.message);
      }
    });
    const draw = () => {
      const list = n.images || [];
      box.replaceChildren(...list.map((img, i) => {
        const local = E.localImages[img.src];
        const thumb = h('img', { class: 'ed-thumb', alt: '', src: local ? local.url : img.src, loading: 'lazy' });
        thumb.addEventListener('error', () => thumb.replaceWith(h('span', { class: 'ed-thumb ed-thumb--missing' }, 'non publiée')), { once: true });
        const move = d => { const arr = n.images; [arr[i + d], arr[i]] = [arr[i], arr[i + d]]; changed(false); draw(); };
        return h('div', { class: 'ed-option ed-image' },
          thumb,
          h('div', { class: 'ed-sub' },
            field('Description (obligatoire)', textInput(img.alt, v => { img.alt = v; changed(false); }, { placeholder: 'Ce que montre l\'image, pour qui ne peut pas la voir' })),
            field('Légende (facultatif)', textInput(img.caption, v => { if (v.trim()) img.caption = v; else delete img.caption; changed(false); })),
            h('p', { class: 'ed-hint' }, 'Fichier : ' + img.src + (local ? ' — à déposer dans img/ sur GitHub' : ''))),
          h('div', { class: 'ed-list__tools' },
            h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Monter l\'image', disabled: i === 0 || null, onclick: () => move(-1) }, '↑'),
            h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Descendre l\'image', disabled: i === list.length - 1 || null, onclick: () => move(1) }, '↓'),
            h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Retirer l\'image', onclick: () => {
              n.images.splice(i, 1); if (!n.images.length) delete n.images; changed(false); draw();
            } }, '✕')));
      }),
      input,
      h('label', { class: 'btn btn--small btn--ghost', for: input.id }, '+ Ajouter une photo ou un schéma'),
      h('p', { class: 'ed-hint' }, 'Photos : réduites à 1280 px et compressées (moins de 150 Ko) dans le navigateur, puis téléchargées. Déposez le fichier dans le dossier img/ du dépôt GitHub. Utilisez vos propres photos ou schémas, jamais celles du catalogue.'));
    };
    draw();
    return box;
  }

  /* ---------------------------------------------------------------------
     Écran : une question ou un résultat
     --------------------------------------------------------------------- */
  function screenNode(id) {
    const n = E.dec.nodes[id];
    if (!n) return notFound('Cette étape n\'existe pas (ou plus).', '#/editeur');
    const owner = ownerMap().get(id);
    const allIds = Object.keys(E.dec.nodes);
    const own = nodeIssues(id);
    const refs = incoming(id);

    const head = h('section', { class: 'ed-card' },
      h('div', { class: 'ed-actions' },
        h('span', { class: 'ed-pill' + (n.type === 'result' ? '' : ' is-q') }, n.type === 'result' ? 'Résultat' : 'Question'),
        h('span', { class: 'ed-hint' }, 'Identifiant : ' + id)),
      own.length ? h('ul', { class: 'ed-issues' }, own.map(x => h('li', { class: 'is-warn' }, x.msg))) : null,
      n.type === 'question' ? questionForm(id, n, allIds) : resultForm(id, n),
      field('Statut', selectInput([{ value: '', label: 'Validée' }, { value: 'draft', label: 'À valider (badge affiché aux techniciens)' }],
        n.status || '', v => { if (v) n.status = v; else delete n.status; changed(false); })),
      h('div', { class: 'ed-actions' },
        (() => {
          const path = owner && pathTo(owner, id);
          return path ? h('button', { type: 'button', class: 'btn btn--small btn--ghost',
            title: 'Ouvre le diagnostic sur cette étape, avec vos modifications',
            onclick: () => A.startPreview(E.dec, E.cat, diagHref(owner.id, path), { reco: E.reco, news: E.news, conn: E.conn }) }, 'Tester à partir d\'ici') : null;
        })(),
        deleteButton('node:' + id, 'Supprimer cette étape', () => {
          for (const m of Object.values(E.dec.nodes)) for (const o of m.options || []) if (o.next === id) o.next = '';
          for (const s of E.dec.symptoms) if (s.start === id) s.start = '';
          delete E.dec.nodes[id];
          changed(false);
          A.navigate(owner ? '#/editeur/symptome/' + encodeURIComponent(owner.id) : '#/editeur');
        })));

    return h('div', null,
      h('p', { class: 'ed-actions' },
        owner ? h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/symptome/' + encodeURIComponent(owner.id) }, '← ' + owner.title)
              : h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur' }, '← Symptômes')),
      head,
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h3' }, 'Mène à cette étape'),
        refs.length ? h('ul', { class: 'ed-refs' }, refs.map(r => h('li', null, h('a', { href: r.href }, r.label))))
                    : h('p', { class: 'ed-hint' }, 'Rien ne mène ici : cette étape n\'est jamais proposée aux techniciens.')));
  }

  function questionForm(id, n, allIds) {
    if (!Array.isArray(n.options)) n.options = [];
    const owner = ownerMap();
    const box = h('div', { class: 'ed-options' });

    const drawOptions = () => {
      box.replaceChildren(...n.options.map((o, i) => {
        const mode = 'symptom' in o ? 'symptom' : 'next';   // '' = symptôme pas encore choisi
        const target = mode === 'symptom'
          ? selectInput(E.dec.symptoms.map(s => ({ value: s.id, label: s.title })), o.symptom, v => { o.symptom = v; changed(false); }, { placeholder: '— choisir un symptôme —' })
          : selectInput(groupNodes(allIds.filter(x => x !== id), owner), o.next || '', v => { o.next = v; changed(false); drawOptions(); }, { placeholder: '— choisir l\'étape suivante —' });
        const open = mode === 'next' && o.next && E.dec.nodes[o.next]
          ? h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/etape/' + encodeURIComponent(o.next) }, 'Ouvrir →')
          : mode === 'symptom' && o.symptom ? h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/symptome/' + encodeURIComponent(o.symptom) }, 'Ouvrir →') : null;
        return h('div', { class: 'ed-option' },
          h('div', { class: 'ed-option__head' },
            h('span', { class: 'ed-option__key' }, String(i + 1)),
            textInput(o.label, v => { o.label = v; changed(false); }, { placeholder: 'Libellé de la réponse (ex. « Oui, la LED est allumée »)' }),
            h('div', { class: 'ed-list__tools' },
              h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Monter la réponse ' + (i + 1), disabled: i === 0 || null,
                onclick: () => { [n.options[i - 1], n.options[i]] = [n.options[i], n.options[i - 1]]; changed(false); drawOptions(); } }, '↑'),
              h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Descendre la réponse ' + (i + 1), disabled: i === n.options.length - 1 || null,
                onclick: () => { [n.options[i + 1], n.options[i]] = [n.options[i], n.options[i + 1]]; changed(false); drawOptions(); } }, '↓'),
              h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer la réponse ' + (i + 1),
                onclick: () => { n.options.splice(i, 1); changed(false); drawOptions(); } }, '✕'))),
          h('div', { class: 'ed-row' },
            field('Mène vers', selectInput([{ value: 'next', label: 'Une étape de cet arbre' }, { value: 'symptom', label: 'Le diagnostic d\'un autre symptôme' }], mode, v => {
              if (v === 'symptom') { delete o.next; o.symptom = ''; } else { delete o.symptom; o.next = ''; }
              changed(false); drawOptions();
            })),
            field(mode === 'symptom' ? 'Symptôme' : 'Étape suivante', target)),
          h('div', { class: 'ed-actions' },
            open,
            mode === 'next' ? h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { o.next = createNode('question', id); changed(false); A.navigate('#/editeur/etape/' + encodeURIComponent(o.next)); } }, '+ Créer une question') : null,
            mode === 'next' ? h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { o.next = createNode('result', id); changed(false); A.navigate('#/editeur/etape/' + encodeURIComponent(o.next)); } }, '+ Créer un résultat') : null));
      }),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { n.options.push({ label: '', next: '' }); changed(false); drawOptions(); } }, '+ Ajouter une réponse'));
    };
    drawOptions();

    return h('div', { class: 'ed-sub' },
      field('Question posée au technicien', textInput(n.text, v => { n.text = v; changed(false); }, { multiline: true, rows: 2 })),
      field('Aide (facultatif)', textInput(n.help, v => { if (v.trim()) n.help = v; else delete n.help; changed(false); }, { multiline: true, rows: 2 }), 'Précision affichée sous la question : où regarder, comment tester.'),
      h('h3', { class: 'ed-h3' }, 'Photos et schémas'),
      imagesEditor(id, n),
      h('h3', { class: 'ed-h3' }, 'Réponses possibles'),
      h('p', { class: 'ed-hint' }, 'Chaque réponse mène à une autre question, à un résultat, ou au diagnostic d\'un autre symptôme. 9 réponses au maximum.'),
      box);
  }

  function resultForm(id, n) {
    if (!Array.isArray(n.actions)) n.actions = [];
    const products = E.dec.products || {};
    const brandBox = h('div', { class: 'ed-brands' });

    const productPicker = (list, redraw) => {
      const byBrand = new Map();
      for (const [pid, pr] of Object.entries(products)) {
        if (!byBrand.has(pr.brand)) byBrand.set(pr.brand, []);
        byBrand.get(pr.brand).push({ value: pid, label: pr.brand + ' ' + pr.model });
      }
      const groups = [...byBrand.entries()].sort((a, b) => a[0].localeCompare(b[0], 'fr')).map(([group, options]) => ({ group, options }));
      return h('div', { class: 'ed-chips' },
        list.map((pid, i) => h('span', { class: 'chip chip--ghost' },
          products[pid] ? products[pid].brand + ' ' + products[pid].model : '⚠ ' + pid,
          h('button', { type: 'button', class: 'ed-chip-x', 'aria-label': 'Retirer ' + pid, onclick: () => { list.splice(i, 1); changed(false); redraw(); } }, '✕'))),
        selectInput(groups, '', v => { if (v && !list.includes(v)) { list.push(v); changed(false); redraw(); } }, { placeholder: '+ Ajouter un produit…' }));
    };

    const drawBrands = () => {
      brandBox.replaceChildren(...(n.brandSteps || []).map((b, i) => {
        if (!b.products) b.products = [];   // champs manquants seulement (fichier saisi à la main)
        if (!b.actions) b.actions = [];
        return h('div', { class: 'ed-option' },
          h('div', { class: 'ed-row' },
            field('Marque ou matériel', textInput(b.brand, v => { b.brand = v; changed(false); }, { placeholder: 'ex. Novastar' })),
            field('Statut', selectInput([{ value: 'draft', label: 'À valider' }, { value: 'validated', label: 'Validées' }], b.status || 'validated', v => { b.status = v; changed(false); }))),
          field('Produits concernés', productPicker(b.products, drawBrands)),
          field('Étapes spécifiques', listEditor(b.actions, () => changed(false), { multiline: true, addLabel: 'Ajouter une étape' })),
          h('div', { class: 'ed-actions' },
            h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { n.brandSteps.splice(i, 1); if (!n.brandSteps.length) delete n.brandSteps; changed(false); drawBrands(); } }, 'Retirer ce bloc')));
      }),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { n.brandSteps = n.brandSteps || []; n.brandSteps.push({ brand: '', products: [], status: 'draft', actions: [''] }); changed(false); drawBrands(); } }, '+ Ajouter des étapes pour une marque'));
    };
    drawBrands();

    const related = new Set(n.related || []);
    const relatedBox = h('div', { class: 'ed-checks' }, E.dec.symptoms.map(s => {
      const cb = h('input', { type: 'checkbox' });
      cb.checked = related.has(s.id);
      cb.addEventListener('change', () => {
        if (cb.checked) related.add(s.id); else related.delete(s.id);
        if (related.size) n.related = E.dec.symptoms.map(x => x.id).filter(x => related.has(x)); else delete n.related;
        changed(false);
      });
      return h('label', { class: 'ed-check' }, cb, ' ', s.title);
    }));

    const opt = (key, label, hint) => field(label, textInput(n[key], v => { if (v.trim()) n[key] = v; else delete n[key]; changed(false); }, { multiline: true, rows: 2 }), hint);

    return h('div', { class: 'ed-sub' },
      field('Titre du résultat', textInput(n.title, v => { n.title = v; changed(false); })),
      field('Gravité', selectInput(['low', 'moderate', 'high'].map(k => ({ value: k, label: SEV_LABEL[k] })), n.severity, v => { n.severity = v; changed(false); })),
      opt('summary', 'Résumé (facultatif)', 'Une phrase qui explique la cause probable.'),
      h('h3', { class: 'ed-h3' }, 'Photos et schémas'),
      imagesEditor(id, n),
      h('h3', { class: 'ed-h3' }, 'Actions recommandées'),
      listEditor(n.actions, () => changed(false), { multiline: true, addLabel: 'Ajouter une action', placeholder: 'Une action concrète, dans l\'ordre' }),
      opt('warning', 'Mise en garde (facultatif)', 'Affichée en rouge : risque électrique, matériel à ne pas réarmer…'),
      opt('escalate', 'Escalade (facultatif)', 'À qui transmettre si l\'action ne suffit pas (un rôle, jamais un nom ou un numéro).'),
      h('details', { class: 'ed-details' }, h('summary', null, 'Diagnostics liés (' + related.size + ')'), relatedBox),
      h('h3', { class: 'ed-h3' }, 'Étapes selon le matériel'),
      h('p', { class: 'ed-hint' }, 'Bloc repliable « Selon le matériel » : étapes propres à une marque. Laissez « À valider » tant qu\'un technicien ne les a pas relues avec la notice.'),
      brandBox);
  }

  /* ---------------------------------------------------------------------
     Vue arborescente d'un symptôme
     --------------------------------------------------------------------- */
  function buildTree(s) {
    const seen = new Set();
    const iss = issues();
    const bad = new Set(iss.filter(x => x.ref && x.ref.kind === 'node').map(x => x.ref.id));
    const link = id => h('a', { class: 'ed-tree__node' + (bad.has(id) ? ' is-bad' : ''), href: '#/editeur/etape/' + encodeURIComponent(id) },
      h('span', { class: 'ed-pill' + (E.dec.nodes[id].type === 'result' ? ' is-sev-' + E.dec.nodes[id].severity : ' is-q') },
        E.dec.nodes[id].type === 'result' ? SEV_LABEL[E.dec.nodes[id].severity] || '?' : 'Q'),
      ' ', E.dec.nodes[id].type === 'result' ? (E.dec.nodes[id].title || '(sans titre)') : (E.dec.nodes[id].text || '(sans texte)'),
      E.dec.nodes[id].status === 'draft' ? h('span', { class: 'ed-pill is-warn' }, 'À valider') : null);

    const branch = (id, depth) => {
      if (!id) return h('span', { class: 'ed-tree__err' }, 'aucune étape choisie');
      if (!E.dec.nodes[id]) return h('span', { class: 'ed-tree__err' }, 'étape introuvable (' + id + ')');
      if (seen.has(id)) return h('span', { class: 'ed-tree__again' }, '↺ ', h('a', { href: '#/editeur/etape/' + encodeURIComponent(id) }, nodeLabel(id)), ' (déjà affichée plus haut)');
      seen.add(id);
      const n = E.dec.nodes[id];
      if (n.type !== 'question' || depth > 40) return link(id);
      return h('div', null, link(id),
        h('ul', { class: 'ed-tree__opts' }, (n.options || []).map(o => h('li', null,
          h('span', { class: 'ed-tree__ans' }, '« ' + (o.label || '?') + ' »'), ' → ',
          o.symptom
            ? (symptomById(o.symptom) ? h('a', { href: '#/editeur/symptome/' + encodeURIComponent(o.symptom) }, '↪ diagnostic « ' + symptomById(o.symptom).title + ' »')
                                      : h('span', { class: 'ed-tree__err' }, 'symptôme introuvable (' + o.symptom + ')'))
            : branch(o.next, depth + 1)))));
    };

    return h('section', { class: 'ed-card' },
      h('h2', { class: 'ed-h3' }, 'Arbre de décision'),
      h('p', { class: 'ed-hint' }, 'Cliquez sur une étape pour la modifier. En rouge : à corriger.'),
      h('div', { class: 'ed-tree' }, s.start ? branch(s.start, 0) : h('span', { class: 'ed-tree__err' }, 'aucune question de départ')));
  }

  screens.node = screenNode;
  treeView = buildTree;
  /* ---------------------------------------------------------------------
     Produits et familles
     --------------------------------------------------------------------- */
  let productFilter = '';

  function screenProducts() {
    E.dec.products = E.dec.products || {};
    E.dec.families = E.dec.families || {};
    const fams = Object.entries(E.dec.families);
    const iss = issues();
    const bad = new Set(iss.filter(x => x.ref && x.ref.kind === 'product').map(x => x.ref.id));
    const listBox = h('ul', { class: 'ed-items' });

    const drawList = () => {
      const q = normalize(productFilter);
      const all = Object.entries(E.dec.products)
        .filter(([pid, pr]) => !q || normalize([pr.brand, pr.model, pr.ref, pr.type, pid].join(' ')).includes(q))
        .sort((a, b) => (a[1].brand + a[1].model).localeCompare(b[1].brand + b[1].model, 'fr'));
      listBox.replaceChildren(...all.slice(0, 80).map(([pid, pr]) => {
        const fam = E.dec.families[pr.family];
        const nf = ((E.cat.products[pid] || {}).facts || []).length;
        return h('li', null, h('a', { class: 'ed-item', href: '#/editeur/produit/' + encodeURIComponent(pid) },
          h('span', { class: 'ed-item__main' },
            h('span', { class: 'ed-item__title' }, pr.brand + ' ' + pr.model),
            h('span', { class: 'ed-item__sub' }, [pr.type, fam ? fam.label : 'famille inconnue', pr.page ? 'p. ' + pr.page : null, nf + ' caractéristique' + (nf > 1 ? 's' : '')].filter(Boolean).join(' · '))),
          bad.has(pid) ? h('span', { class: 'ed-pill is-warn' }, 'à corriger') : null));
      }), all.length > 80 ? h('li', { class: 'ed-hint' }, (all.length - 80) + ' autres produits : affinez la recherche.') : '');
      if (!all.length) listBox.replaceChildren(h('li', { class: 'ed-hint' }, 'Aucun produit ne correspond.'));
    };
    drawList();

    let nb = '', nm = '', nfam = fams[0] ? fams[0][0] : '';
    const create = () => {
      if (!nb.trim() || !nm.trim()) { toast('Indiquez la marque et le modèle'); return; }
      const id = uniqueId(slug(nb.split('/')[0] + ' ' + nm), k => !!E.dec.products[k]);
      const firstSource = Object.keys(E.dec.sources || {})[0];
      E.dec.products[id] = { brand: nb.trim(), model: nm.trim(), type: '', family: nfam };
      if (firstSource) E.dec.products[id].source = firstSource;
      changed(false);
      A.navigate('#/editeur/produit/' + encodeURIComponent(id));
    };
    const filterIn = textInput(productFilter, v => { productFilter = v; drawList(); }, { placeholder: 'Rechercher : marque, modèle, référence…', type: 'search' });

    return h('div', null,
      h('section', { class: 'ed-card ed-new' },
        h('h2', { class: 'ed-h2' }, 'Nouveau produit'),
        h('div', { class: 'ed-row' },
          field('Marque', textInput('', v => { nb = v; }, { placeholder: 'ex. Shure' })),
          field('Modèle', textInput('', v => { nm = v; }, { placeholder: 'ex. ULX-D' })),
          field('Famille', selectInput(fams.map(([fid, f]) => ({ value: fid, label: f.label })), nfam, v => { nfam = v; }))),
        h('button', { type: 'button', class: 'btn btn--light', onclick: create }, 'Créer le produit')),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, 'Produits (' + Object.keys(E.dec.products).length + ')'),
        field('Filtrer', filterIn),
        listBox),
      screenFamilies());
  }

  function screenFamilies() {
    const fams = E.dec.families;
    let newLabel = '';
    const symptomChips = (f, redraw) => {
      f.symptoms = f.symptoms || [];
      return h('div', { class: 'ed-chips' },
        f.symptoms.map((sid, i) => h('span', { class: 'chip chip--ghost' + (i === 0 ? ' is-main' : '') },
          (i === 0 ? '★ ' : '') + (symptomById(sid) ? symptomById(sid).title : '⚠ ' + sid),
          i > 0 ? h('button', { type: 'button', class: 'ed-chip-x', title: 'Mettre en premier (symptôme principal)', 'aria-label': 'Mettre en premier',
            onclick: () => { f.symptoms.unshift(f.symptoms.splice(i, 1)[0]); changed(false); redraw(); } }, '↑') : null,
          h('button', { type: 'button', class: 'ed-chip-x', 'aria-label': 'Retirer', onclick: () => { f.symptoms.splice(i, 1); changed(false); redraw(); } }, '✕'))),
        selectInput(E.dec.symptoms.filter(sy => !f.symptoms.includes(sy.id)).map(sy => ({ value: sy.id, label: sy.title })), '',
          v => { if (v) { f.symptoms.push(v); changed(false); redraw(); } }, { placeholder: '+ Relier un symptôme…' }));
    };
    const box = h('div', { class: 'ed-options' });
    const draw = () => {
      box.replaceChildren(...Object.entries(fams).map(([fid, f]) => {
        const holder = h('div');
        const redraw = () => holder.replaceChildren(symptomChips(f, redraw));
        redraw();
        const used = Object.values(E.dec.products).filter(p => p.family === fid).length;
        return h('div', { class: 'ed-option', id: 'famille-' + fid },
          h('div', { class: 'ed-row' },
            field('Nom de la famille', textInput(f.label, v => { f.label = v; changed(false); })),
            field('Rayon du catalogue', (() => {
              const groups = [...new Set(Object.values(fams).map(x => x.group).filter(Boolean))];
              const input = textInput(f.group || '', v => { if (v.trim()) f.group = v.trim(); else delete f.group; changed(false); }, { placeholder: 'ex. Audio' });
              const field0 = input.tagName === 'INPUT' ? input : input.querySelector('input');
              if (field0) { field0.setAttribute('list', 'ed-groups-' + fid); }
              return h('div', null, input, h('datalist', { id: 'ed-groups-' + fid }, groups.map(g => h('option', { value: g }))));
            })(), 'Regroupe les familles dans « Parcourir le catalogue » du catalogue produit.'),
            h('p', { class: 'ed-hint' }, used + ' produit' + (used > 1 ? 's' : '') + ' · identifiant ' + fid)),
          field('Symptômes concernés', holder, 'Le premier (★) est le symptôme principal : il sort en tête quand on cherche un produit de cette famille.'),
          used ? null : h('div', { class: 'ed-actions' }, deleteButton('fam:' + fid, 'Supprimer cette famille (aucun produit)', () => { delete fams[fid]; changed(true); })));
      }));
    };
    draw();
    return h('section', { class: 'ed-card' },
      h('h2', { class: 'ed-h2' }, 'Familles de produits'),
      h('p', { class: 'ed-hint' }, 'Une famille regroupe des produits qui tombent en panne de la même façon. Elle indique une seule fois les symptômes concernés.'),
      box,
      h('div', { class: 'ed-row' },
        field('Nouvelle famille', textInput('', v => { newLabel = v; }, { placeholder: 'ex. Consoles de mixage' })),
        h('div', { class: 'ed-actions ed-actions--end' }, h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => {
          if (!newLabel.trim()) { toast('Donnez un nom à la famille'); return; }
          const id = uniqueId(slug(newLabel), k => !!fams[k]);
          fams[id] = { label: newLabel.trim(), symptoms: [] };
          changed(true);
        } }, 'Créer la famille'))));
  }

  function screenProduct(pid) {
    const pr = (E.dec.products || {})[pid];
    if (!pr) return notFound('Ce produit n\'existe pas (ou plus).', '#/editeur/produits');
    const fams = Object.entries(E.dec.families || {});
    const sources = Object.entries(E.dec.sources || {});
    const entry = E.cat.products[pid] || { facts: [] };
    if (!Array.isArray(entry.facts)) entry.facts = [];
    const own = issues().filter(x => x.ref && x.ref.kind === 'product' && x.ref.id === pid);
    const setOpt = (key, v, num) => {
      const val = num ? (v.trim() === '' ? null : Number(v)) : v.trim();
      if (val === null || val === '' || (num && Number.isNaN(val))) delete pr[key]; else pr[key] = num ? val : v;
      changed(false);
    };
    const usedIn = Object.entries(E.dec.nodes).filter(([, n]) => (n.brandSteps || []).some(b => (b.products || []).includes(pid)) || (n.products || []).includes(pid));

    return h('div', null,
      h('p', null, h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/produits' }, '← Tous les produits')),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, pr.brand + ' ' + pr.model),
        own.length ? h('ul', { class: 'ed-issues' }, own.map(x => h('li', { class: 'is-warn' }, x.msg))) : null,
        h('div', { class: 'ed-row' },
          field('Marque', textInput(pr.brand, v => { pr.brand = v; changed(false); })),
          field('Modèle', textInput(pr.model, v => { pr.model = v; changed(false); }))),
        h('div', { class: 'ed-row' },
          field('Type', textInput(pr.type, v => { pr.type = v; changed(false); }, { placeholder: 'ex. Contrôleur LED 4K' })),
          field('Famille', selectInput(fams.map(([fid, f]) => ({ value: fid, label: f.label })), pr.family, v => { pr.family = v; changed(false); }))),
        h('div', { class: 'ed-row' },
          field('Référence (facultatif)', textInput(pr.ref, v => setOpt('ref', v))),
          field('Page du catalogue', textInput(pr.page, v => setOpt('page', v, true), { type: 'number', inputmode: 'numeric' })),
          field('Source', selectInput(sources.map(([sid, src]) => ({ value: sid, label: src.title + (src.edition ? ' — ' + src.edition : '') })), pr.source || '',
            v => { if (v) pr.source = v; else delete pr.source; changed(false); }, { placeholder: '— aucune —' }))),
        field('Statut', selectInput([{ value: '', label: 'Validé' }, { value: 'draft', label: 'À valider (badge affiché)' }], pr.status || '',
          v => { if (v) pr.status = v; else delete pr.status; changed(false); }),
          '« À valider » : fiche issue d\'une source qui n\'est pas une notice constructeur.'),
        field('Fiche constructeur (lien, facultatif)', textInput(pr.url, v => setOpt('url', v), { placeholder: 'https://…' }), 'Obligatoire quand la source est une page web (sans numéro de page) ; la fiche reste alors « À valider ».'),
        field('Identifiant', textInput(pid, () => {}, { readonly: true }), 'Fixé à la création (il figure dans les liens du Catalogue produit).')),
      connCard(pid),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h3' }, 'Caractéristiques (Catalogue produit)'),
        h('p', { class: 'ed-hint' }, 'Courtes et factuelles, reformulées : « Luminosité 8000 lumens », « 48 ports PoE+ ». Pas de texte commercial ni de prix. Enregistrées dans catalogue.json.'),
        listEditor(entry.facts, () => { E.cat.products[pid] = entry; changed(false); }, { addLabel: 'Ajouter une caractéristique', placeholder: 'ex. Budget PoE 960 W' })),
      (entry.extra || []).map((ex, i) => {
        const src = (E.dec.sources || {})[ex.source];
        return h('section', { class: 'ed-card' },
          h('h2', { class: 'ed-h3' }, 'Complément : ' + (src ? src.title + (src.edition ? ' — ' + src.edition : '') : ex.source) + (ex.page ? ', p. ' + ex.page : '')),
          h('p', { class: 'ed-hint' }, 'Caractéristiques tirées d\'une autre source, affichées à part. Une fois vérifiées sur la notice constructeur, intégrez-les aux caractéristiques validées.'),
          field('Statut', selectInput([{ value: '', label: 'Validé' }, { value: 'draft', label: 'À valider (badge affiché)' }], ex.status || '',
            v => { if (v) ex.status = v; else delete ex.status; changed(false); })),
          listEditor(ex.facts, () => { changed(false); }, { addLabel: 'Ajouter une caractéristique', placeholder: 'ex. Charge USB-C 100 W' }),
          h('div', { class: 'ed-actions' },
            h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => {
              entry.facts.push(...(ex.facts || []).filter(f => String(f).trim()));
              entry.extra.splice(i, 1);
              if (!entry.extra.length) delete entry.extra;
              E.cat.products[pid] = entry;
              changed(true);
              toast('Caractéristiques intégrées');
            } }, 'Intégrer aux caractéristiques validées')));
      }),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h3' }, 'Utilisé dans les procédures'),
        usedIn.length ? h('ul', { class: 'ed-refs' }, usedIn.map(([nid]) => h('li', null, h('a', { href: '#/editeur/etape/' + encodeURIComponent(nid) }, nodeLabel(nid)))))
                      : h('p', { class: 'ed-hint' }, 'Aucune étape spécifique ne cite ce produit. Il apparaît quand même dans « Matériel couvert » des symptômes de sa famille.'),
        h('div', { class: 'ed-actions' }, deleteButton('prod:' + pid, 'Supprimer ce produit', () => {
          delete E.dec.products[pid];
          delete E.cat.products[pid];
          for (const n of Object.values(E.dec.nodes)) {
            if (n.products) n.products = n.products.filter(x => x !== pid);
            for (const b of n.brandSteps || []) b.products = (b.products || []).filter(x => x !== pid);
          }
          changed(false);
          toast('Produit supprimé (et retiré des étapes qui le citaient)');
          A.navigate('#/editeur/produits');
        }))));
  }

  /** Connectique d'un produit (connectique.json) : ports, PoE, source. */
  function connCard(pid) {
    const has = !!E.conn.produits[pid];
    const box = h('section', { class: 'ed-card' });
    const draw = () => {
      const c = E.conn.produits[pid];
      const types = Object.entries(E.conn.types_port || {}).map(([value, label]) => ({ value, label }));
      const normes = [{ value: '', label: 'Pas alimenté en PoE / inconnu' }, { value: 'poe', label: 'PoE (802.3af)' }, { value: 'poe+', label: 'PoE+ (802.3at)' }, { value: 'poe++3', label: 'PoE++ type 3' }, { value: 'poe++4', label: 'PoE++ type 4' }];
      const sources = Object.entries(E.dec.sources || {}).map(([sid, src]) => ({ value: sid, label: src.title + (src.edition ? ' — ' + src.edition : '') }));
      if (!c) {
        box.replaceChildren(h('h2', { class: 'ed-h3' }, 'Connectique (synoptique, ports, PoE)'),
          h('p', { class: 'ed-hint' }, 'Aucune connectique saisie. Elle sert au contrôle des ports et au budget PoE de l\'avant-vente.'),
          h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { E.conn.produits[pid] = { ports: [], source: (E.dec.products[pid] || {}).source || '' }; changed(false); draw(); } }, '+ Saisir la connectique'));
        return;
      }
      c.ports = c.ports || [];
      box.replaceChildren(
        h('h2', { class: 'ed-h3' }, 'Connectique (synoptique, ports, PoE)'),
        h('p', { class: 'ed-hint' }, 'Uniquement des données lues dans un document : indiquez la source et la page (ou le lien de la fiche web, la saisie restant « À valider »).'),
        ...c.ports.map((pt, i) => h('div', { class: 'ed-row' },
          field('Type de port ' + (i + 1), selectInput(types, pt.type || '', v => { pt.type = v; changed(false); }, { placeholder: '— type —' })),
          field('Nombre', textInput(pt.nombre, v => { const n = parseInt(v, 10); if (n > 0) pt.nombre = n; changed(false); }, { type: 'number', inputmode: 'numeric' })),
          h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer le port ' + (i + 1), onclick: () => { c.ports.splice(i, 1); changed(false); draw(); } }, '✕')))),
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { c.ports.push({ type: '', nombre: 1 }); changed(false); draw(); } }, '+ Port'),
        h('div', { class: 'ed-row' },
          field('Alimenté en PoE', selectInput(normes, c.poe || '', v => { if (v) c.poe = v; else delete c.poe; changed(false); })),
          field('Budget PoE fourni (W, switchs)', textInput(c.poe_budget, v => { const n = Number(String(v).replace(',', '.')); if (String(v).trim() && n > 0) c.poe_budget = n; else delete c.poe_budget; changed(false); }, { type: 'number', inputmode: 'decimal' }))),
        h('div', { class: 'ed-row' },
          field('Source', selectInput(sources, c.source || '', v => { c.source = v; changed(false); }, { placeholder: '— source —' })),
          field('Page', textInput(c.page, v => { const n = parseInt(v, 10); if (n > 0) c.page = n; else delete c.page; changed(false); }, { type: 'number', inputmode: 'numeric' })),
          field('Lien (source web)', textInput(c.url, v => { if (v.trim()) c.url = v.trim(); else delete c.url; changed(false); }, { placeholder: 'https://…' }))),
        field('Statut', selectInput([{ value: '', label: 'Validé' }, { value: 'draft', label: 'À valider' }], c.status || '', v => { if (v) c.status = v; else delete c.status; changed(false); })),
        h('div', { class: 'ed-actions' }, deleteButton('conn:' + pid, 'Supprimer la connectique', () => { delete E.conn.produits[pid]; changed(false); draw(); })));
    };
    draw();
    void has;
    return box;
  }

  screens.products = screenProducts;
  screens.product = screenProduct;

  /* ---------------------------------------------------------------------
     Veille (news.json)
     --------------------------------------------------------------------- */
  const IMPACTS = [{ value: 'faible', label: 'Faible' }, { value: 'moyen', label: 'Moyen' }, { value: 'eleve', label: 'Élevé' }];

  function screenNewsList() {
    const cats = E.news.categories || [];
    let nt = '', nc = cats[0] ? cats[0].id : '';
    const items = [...E.news.items].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    return h('div', null,
      h('section', { class: 'ed-card ed-new' },
        h('h2', { class: 'ed-h2' }, 'Nouvelle actualité'),
        h('div', { class: 'ed-row' },
          field('Titre', textInput('', v => { nt = v; }, { placeholder: 'ex. Fin de commercialisation du modèle X' })),
          field('Catégorie', selectInput(cats.map(c => ({ value: c.id, label: c.label })), nc, v => { nc = v; }))),
        h('button', { type: 'button', class: 'btn btn--light', onclick: () => {
          if (!nt.trim()) { toast('Donnez un titre à l\'actualité'); return; }
          const id = uniqueId(slug(nt), k => E.news.items.some(x => x.id === k));
          E.news.items.unshift({ id, category: nc, title: nt.trim(), date: today(), impact: 'faible', summary: '', source: { name: '' } });
          changed(false);
          A.navigate('#/editeur/actu/' + encodeURIComponent(id));
        } }, 'Créer l\'actualité')),
      h('ul', { class: 'ed-items' }, items.map(it => h('li', null, h('a', { class: 'ed-item', href: '#/editeur/actu/' + encodeURIComponent(it.id) },
        h('span', { class: 'ed-item__main' },
          h('span', { class: 'ed-item__title' }, it.title || '(sans titre)'),
          h('span', { class: 'ed-item__sub' }, [((cats.find(c => c.id === it.category) || {}).label || it.category), it.date, 'impact ' + it.impact].join(' · '))),
        /\[EXEMPLE/.test(it.title || '') ? h('span', { class: 'ed-pill is-warn' }, 'exemple') : null)))));
  }

  function screenNewsItem(id) {
    const it = E.news.items.find(x => x.id === id);
    if (!it) return notFound('Cette actualité n\'existe pas (ou plus).', '#/editeur/veille');
    const cats = E.news.categories || [];
    if (!it.source || typeof it.source !== 'object') it.source = { name: '' };
    const prods = h('div');
    const list = it.products || [];
    const redraw = () => {
      if (list.length) it.products = list; else delete it.products;
      prods.replaceChildren(pickProducts(list, redraw));
    };
    prods.replaceChildren(pickProducts(list, redraw));
    const opt = (key, label, hint, rows = 2) => field(label, textInput(it[key], v => { if (v.trim()) it[key] = v; else delete it[key]; changed(false); }, { multiline: true, rows }), hint);
    return h('div', null,
      h('p', null, h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/veille' }, '← Toute la veille')),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, it.title || '(sans titre)'),
        field('Titre', textInput(it.title, v => { it.title = v; changed(false); })),
        h('div', { class: 'ed-row' },
          field('Catégorie', selectInput(cats.map(c => ({ value: c.id, label: c.label })), it.category, v => { it.category = v; changed(false); })),
          field('Date', textInput(it.date, v => { it.date = v; changed(false); }, { type: 'date' })),
          field('Impact SAV', selectInput(IMPACTS, it.impact, v => { it.impact = v; changed(false); }))),
        opt('summary', 'Résumé', 'Deux ou trois phrases : ce qui change.', 3),
        opt('action', 'À faire (facultatif)', 'L\'action attendue côté SAV : mise à jour, stock, information des équipes…'),
        field('Matériel concerné (facultatif)', prods),
        h('div', { class: 'ed-row' },
          field('Source', textInput(it.source.name, v => { it.source.name = v; changed(false); }, { placeholder: 'ex. Notes de version du constructeur' })),
          field('Lien de la source', textInput(it.source.url, v => { if (v.trim()) it.source.url = v.trim(); else delete it.source.url; changed(false); }, { type: 'url', placeholder: 'https://…' }))),
        h('div', { class: 'ed-actions' }, deleteButton('news:' + it.id, 'Supprimer cette actualité', () => {
          E.news.items = E.news.items.filter(x => x !== it); changed(false); A.navigate('#/editeur/veille');
        }))));
  }

  /* ---------------------------------------------------------------------
     Recommandations (reco.json, schéma 2) : questions, repères, calculs,
     blocs de produits à règles, contrôles. Formules : voir reco-engine.js.
     --------------------------------------------------------------------- */
  const R = () => window.DIAGSAV_RECO;
  /** Vue « à plat » de reco.json pour le résumé des modifications. */
  function recoFlat(r) {
    const o = { 'réglages': { meta: r.meta, niveaux: r.niveaux } };
    for (const q of r.questions || []) o['question ' + q.id] = q;
    for (const [k, p] of Object.entries(r.parametres || {})) o['repère ' + k] = p;
    for (const c of r.calculs || []) o['calcul ' + c.id] = c;
    for (const m of r.modules || []) o['bloc ' + m.id] = m;
    (r.controles || []).forEach((c, i) => { o['contrôle ' + (i + 1)] = c; });
    if (r.zones || r.types_liaison) o['zones et types de liaison'] = { zones: r.zones, types: r.types_liaison };
    (r.liaisons || []).forEach((l, i) => { o['liaison ' + (i + 1)] = l; });
    return o;
  }
  const RID = /^[a-z][a-z0-9_]*$/;
  const idSlug = t => slug(t || '').replace(/-/g, '_').replace(/^[^a-z]+/, '') || 'x';
  function exprInput(value, onInput, placeholder) {
    const err = h('p', { class: 'ed-hint ed-expr__err', role: 'status' });
    const check = v => {
      if (!String(v).trim() || !R()) { err.textContent = ''; return; }
      try { R().parse(v); err.textContent = ''; } catch (e) { err.textContent = '⚠ ' + e.message; }
    };
    const el = textInput(value, v => { check(v); onInput(v); }, { placeholder });
    el.classList.add('ed-input--code');
    check(value == null ? '' : value);
    return h('div', { class: 'ed-expr' }, el, err);
  }
  const setOpt = (obj, key, v, num) => {
    const t = String(v).trim();
    if (!t) delete obj[key];
    else if (num && isFinite(Number(t.replace(',', '.')))) obj[key] = Number(t.replace(',', '.'));
    else obj[key] = num ? t : v;
  };
  const statusSelect = (obj) => selectInput([{ value: '', label: 'Validé' }, { value: 'draft', label: 'À valider (badge affiché)' }],
    obj.status || '', v => { if (v) obj.status = v; else delete obj.status; changed(false); });
  const SYNTAX_HELP = 'Formules : nombres (2.5), textes entre guillemets ("conf"), réponses (jauge), calculs déjà définis, repères (p.micro_zone_m2), + - * / ( ), == != < <= > >=, et, ou, non, dans ["a", "b"], arrondi_sup(x), arrondi_inf(x), arrondi(x), min(a, b), max(a, b). Le mot niveau vaut essentiel, confort ou premium.';

  function testButton(label) {
    return h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => A.startPreview(E.dec, E.cat, '#/recommander', { reco: E.reco, news: E.news, conn: E.conn }) }, label || 'Tester le parcours');
  }

  function screenReco() {
    const r = E.reco;
    r.meta = r.meta || {}; r.questions = r.questions || []; r.parametres = r.parametres || {};
    r.calculs = r.calculs || []; r.modules = r.modules || []; r.controles = r.controles || []; r.niveaux = r.niveaux || [];
    const move = (list, i, d) => { const j = i + d; if (j < 0 || j >= list.length) return; [list[i], list[j]] = [list[j], list[i]]; changed(true); };
    const orderTools = (list, i, name) => h('div', { class: 'ed-list__tools' },
      h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Monter ' + name, disabled: i === 0 || null, onclick: () => move(list, i, -1) }, '↑'),
      h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Descendre ' + name, disabled: i === list.length - 1 || null, onclick: () => move(list, i, 1) }, '↓'));

    // niveaux
    const niveaux = h('div', { class: 'ed-options' }, r.niveaux.map(n => h('div', { class: 'ed-row' },
      field('Niveau « ' + n.id + ' »', textInput(n.label, v => { n.label = v; changed(false); })),
      field('Description', textInput(n.description, v => { setOpt(n, 'description', v); changed(false); })))));

    // repères
    const params = h('div', { class: 'ed-options' }, Object.entries(r.parametres).map(([k, p]) => h('div', { class: 'ed-option' },
      h('div', { class: 'ed-option__head' }, h('code', null, 'p.' + k),
        h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer le repère ' + k,
          onclick: () => { delete r.parametres[k]; changed(true); } }, '✕'))),
      h('div', { class: 'ed-row' },
        field('Libellé', textInput(p.label, v => { p.label = v; changed(false); })),
        field('Valeur', textInput(p.valeur, v => { const n = Number(String(v).replace(',', '.')); if (String(v).trim() && isFinite(n)) p.valeur = n; changed(false); }, { type: 'number', inputmode: 'decimal' })),
        field('Unité', textInput(p.unite, v => { setOpt(p, 'unite', v); changed(false); }))),
      h('div', { class: 'ed-row' },
        field('Source (document et page)', textInput(p.source, v => { setOpt(p, 'source', v); changed(false); })),
        field('Statut', statusSelect(p))))),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => {
        const name = (prompt('Identifiant du nouveau repère (minuscules et _) :', 'nouveau_repere') || '').trim();
        if (!name) return;
        if (!RID.test(name) || r.parametres[name]) { toast('Identifiant invalide ou déjà utilisé'); return; }
        r.parametres[name] = { label: '', valeur: 0, unite: '', source: '', status: 'draft' }; changed(true);
      } }, '+ Ajouter un repère'));

    // calculs
    const calculs = h('div', { class: 'ed-options' }, r.calculs.map((c, i) => h('div', { class: 'ed-option' },
      h('div', { class: 'ed-option__head' }, h('span', { class: 'ed-option__key' }, String(i + 1)), h('code', null, c.id),
        orderTools(r.calculs, i, 'le calcul ' + c.id),
        h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer le calcul ' + c.id,
          onclick: () => { r.calculs.splice(i, 1); changed(true); } }, '✕'))),
      h('div', { class: 'ed-row' },
        field('Libellé', textInput(c.label, v => { c.label = v; changed(false); })),
        field('Unité', textInput(c.unite, v => { setOpt(c, 'unite', v); changed(false); })),
        field('Décimales', textInput(c.decimales, v => { setOpt(c, 'decimales', v, true); changed(false); }, { type: 'number', inputmode: 'numeric' }))),
      field('Formule', exprInput(c.formule, v => { c.formule = v; changed(false); }, 'ex. longueur * largeur')),
      field('Uniquement si (facultatif)', exprInput(c.si, v => { setOpt(c, 'si', v); changed(false); }, 'ex. type == "conf"')),
      checkField('Calcul fait pour chaque salle', !!c.par_salle, v => { if (v) c.par_salle = true; else delete c.par_salle; changed(false); }),
      h('div', { class: 'ed-row' },
        field('Source ou repère', textInput(c.source, v => { setOpt(c, 'source', v); changed(false); })),
        field('Statut', statusSelect(c))))),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => {
        const name = (prompt('Identifiant du nouveau calcul (minuscules et _) :', 'nouveau_calcul') || '').trim();
        if (!name) return;
        if (!RID.test(name) || r.calculs.some(c => c.id === name) || r.questions.some(q => q.id === name)) { toast('Identifiant invalide ou déjà utilisé'); return; }
        r.calculs.push({ id: name, label: '', formule: '', unite: '', status: 'draft' }); changed(true);
      } }, '+ Ajouter un calcul'));

    // contrôles
    const KTYPES = { poe: 'Budget PoE (connectique, outils.json)', ports: 'Ports disponibles (connectique)', unicite: 'Un seul élément d\'un rôle', reseau: 'Audio / vidéo sur IP sans réseau dédié', longueur: 'Longueur de liaison (outils.json)', regle: 'Règle libre' };
    const ctrls = h('div', { class: 'ed-options' }, r.controles.map((c, i) => {
      const nbQ = r.questions.filter(q => q.type === 'nombre').map(q => ({ value: q.id, label: q.label || q.id }));
      const chQ = r.questions.filter(q => q.type === 'choix').map(q => ({ value: q.id, label: q.label || q.id }));
      let fields = [];
      if (c.type === 'regle') fields = [
        field('Condition', exprInput(c.si, v => { c.si = v; changed(false); }, 'ex. nb_hf > p.hf_par_bande')),
        field('Message (valeurs entre accolades : {nb_hf})', textInput(c.message, v => { c.message = v; changed(false); }, { multiline: true, rows: 2 })),
        h('div', { class: 'ed-row' },
          field('Gravité', selectInput([{ value: 'erreur', label: 'Bloquant' }, { value: 'alerte', label: 'À vérifier' }, { value: 'info', label: 'Info' }], c.niveau || 'alerte', v => { c.niveau = v; changed(false); })),
          field('Source (facultatif)', textInput(c.source, v => { setOpt(c, 'source', v); changed(false); })))];
      else if (c.type === 'reseau') fields = [h('div', { class: 'ed-row' },
        field('Question « réseau dédié »', selectInput(chQ, c.question || '', v => { c.question = v; changed(false); }, { placeholder: '— choisir —' })),
        field('Réponses sans réseau (séparées par des virgules)', textInput((c.sans || []).join(', '), v => { c.sans = v.split(',').map(x => x.trim()).filter(Boolean); changed(false); }))),
        field('Mots cherchés dans les caractéristiques (séparés par |)', textInput(c.motif, v => { setOpt(c, 'motif', v); changed(false); }))];
      else if (c.type === 'longueur') fields = [h('div', { class: 'ed-row' },
        field('Question « distance »', selectInput(nbQ, c.question || '', v => { c.question = v; changed(false); }, { placeholder: '— choisir —' })),
        field('Liaison (identifiant dans outils.json)', textInput(c.liaison, v => { c.liaison = v; changed(false); })),
        field('Libellé', textInput(c.libelle, v => { setOpt(c, 'libelle', v); changed(false); })))];
      else if (c.type === 'unicite') fields = [h('div', { class: 'ed-row' },
        field('Rôle', textInput(c.role, v => { c.role = v.trim(); changed(false); }, { placeholder: 'ex. tablette_maitre' })),
        field('Uniquement si', exprInput(c.si, v => { setOpt(c, 'si', v); changed(false); }, 'ex. cloison == "oui"'))),
        field('Message si ce n\'est pas exactement un', textInput(c.message, v => { c.message = v; changed(false); })),
        field('Message si tout va bien (facultatif)', textInput(c.ok, v => { setOpt(c, 'ok', v); changed(false); }))];
      else if (c.type === 'ports') fields = [h('p', { class: 'ed-hint' }, 'Compte les liaisons arrivant sur chaque équipement (type de port du type de liaison) et les compare au nombre de ports de sa connectique.')];
      else fields = [h('p', { class: 'ed-hint' }, 'Avec la connectique : puissance des appareils raccordés en PoE à chaque switch, comparée à son budget. Sinon : table PoE de la page Outils.')];
      return h('div', { class: 'ed-option' },
        h('div', { class: 'ed-option__head' }, h('span', { class: 'ed-option__key' }, String(i + 1)), h('strong', null, KTYPES[c.type] || c.type),
          h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer le contrôle ' + (i + 1),
            onclick: () => { r.controles.splice(i, 1); changed(true); } }, '✕'))),
        ...fields);
    }),
      h('div', { class: 'ed-actions' }, Object.entries(KTYPES).map(([t, l]) => h('button', { type: 'button', class: 'btn btn--small btn--ghost',
        onclick: () => { r.controles.push(t === 'unicite' ? { type: t, role: '', message: '' } : t === 'regle' ? { type: t, si: '', niveau: 'alerte', message: '' } : t === 'reseau' ? { type: t, question: '', sans: ['non'] } : t === 'longueur' ? { type: t, question: '', liaison: 'ethernet' } : { type: t }); changed(true); } }, '+ ' + l))));

    return h('div', null,
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, 'Recommandation avant-vente'),
        h('p', { class: 'ed-hint' }, 'La page pose les questions dans l\'ordre, fait les calculs, puis compose chaque niveau bloc par bloc : dans un bloc, la première règle vraie s\'applique (ou toutes, si le bloc est réglé ainsi). Les contrôles s\'affichent en alertes.'),
        h('div', { class: 'ed-row' },
          field('Titre de la page', textInput(r.meta.title, v => { r.meta.title = v; changed(false); })),
          field('Avertissement', textInput(r.meta.disclaimer, v => { setOpt(r.meta, 'disclaimer', v); changed(false); }))),
        h('div', { class: 'ed-actions' }, testButton())),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h3' }, 'Questions (' + r.questions.length + ')'),
        h('ol', { class: 'ed-reco-list' }, r.questions.map((q, i) => h('li', null,
          h('a', { href: '#/editeur/reco-question/' + encodeURIComponent(q.id) }, h('span', { class: 'ed-pill is-q' }, q.type === 'nombre' ? 'Nombre' : 'Choix'), ' ', q.label || q.texte || q.id),
          q.si ? h('span', { class: 'ed-hint' }, ' si ' + q.si) : null,
          orderTools(r.questions, i, 'la question ' + (q.label || q.id))))),
        h('div', { class: 'ed-actions' },
          h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { const id = uniqueId('question_1', k => r.questions.some(q => q.id === k)); r.questions.push({ id, label: '', type: 'choix', texte: 'Nouvelle question', options: [{ id: 'oui', label: 'Oui' }, { id: 'non', label: 'Non' }] }); changed(false); A.navigate('#/editeur/reco-question/' + id); } }, '+ Question à choix'),
          h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { const id = uniqueId('nombre_1', k => r.questions.some(q => q.id === k)); r.questions.push({ id, label: '', type: 'nombre', texte: 'Nouvelle question', unite: '', min: 0 }); changed(false); A.navigate('#/editeur/reco-question/' + id); } }, '+ Question chiffrée'))),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h3' }, 'Blocs de produits (' + r.modules.length + ')'),
        h('ol', { class: 'ed-reco-list' }, r.modules.map((m, i) => h('li', null,
          h('a', { href: '#/editeur/reco-bloc/' + encodeURIComponent(m.id) }, m.titre || m.id),
          h('span', { class: 'ed-hint' }, ' · ' + (m.regles || []).length + ' règle(s)'),
          orderTools(r.modules, i, 'le bloc ' + (m.titre || m.id))))),
        h('div', { class: 'ed-actions' }, h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { const id = uniqueId('bloc_1', k => r.modules.some(m => m.id === k)); r.modules.push({ id, titre: 'Nouveau bloc', regles: [{ si: '', items: [{ produit: '', qte: 1, pourquoi: '' }] }] }); changed(false); A.navigate('#/editeur/reco-bloc/' + id); } }, '+ Bloc'))),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Niveaux comparés'), niveaux),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Repères de dimensionnement'),
        h('p', { class: 'ed-hint' }, 'Valeurs utilisées dans les formules sous la forme p.identifiant. Indiquez la source (document et page) ; sans notice constructeur, laissez « À valider ».'), params),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Calculs'), h('p', { class: 'ed-hint' }, SYNTAX_HELP), calculs),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Contrôles de cohérence'), ctrls),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Liaisons et synoptique (' + (r.liaisons || []).length + ')'),
        h('p', { class: 'ed-hint' }, (r.zones || []).length + ' zone(s), ' + Object.keys(r.types_liaison || {}).length + ' type(s) de liaison.'),
        h('div', { class: 'ed-actions' }, h('a', { class: 'btn btn--small', href: '#/editeur/reco-liaisons' }, 'Modifier les liaisons, zones et types'))),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Projets à plusieurs salles'),
        h('p', { class: 'ed-hint' }, 'Les questions, calculs, blocs et liaisons marqués « par salle » sont répétés pour chaque salle.'),
        h('div', { class: 'ed-row' },
          field('Nombre de salles (formule)', exprInput((r.meta.salles || {}).nombre, v => { r.meta.salles = r.meta.salles || {}; setOpt(r.meta.salles, 'nombre', v); changed(false); }, 'ex. nb_salles')),
          field('Seulement si', exprInput((r.meta.salles || {}).si, v => { r.meta.salles = r.meta.salles || {}; setOpt(r.meta.salles, 'si', v); changed(false); }, 'ex. type == "salles"')),
          field('Maximum', textInput((r.meta.salles || {}).max, v => { r.meta.salles = r.meta.salles || {}; const n = parseInt(v, 10); if (n > 0) r.meta.salles.max = n; else delete r.meta.salles.max; changed(false); }, { type: 'number', inputmode: 'numeric' })))),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Marque imposée'),
        field('Question qui limite les remplacements à une marque', selectInput(r.questions.filter(q => q.type === 'choix').map(q => ({ value: q.id, label: q.label || q.id })), (r.meta && r.meta.question_marque) || '', v => { setOpt(r.meta, 'question_marque', v); changed(false); }, { placeholder: '— aucune —' }),
          'Renseignez la marque sur les réponses de cette question (écran de la question).')));
  }

  function screenRecoQuestion(id) {
    const r = E.reco;
    const q = (r.questions || []).find(x => x.id === id);
    if (!q) return notFound('Cette question n\'existe pas (ou plus).', '#/editeur/reco');
    const box = h('div', { class: 'ed-options' });
    let body;
    if (q.type === 'choix') {
      q.options = q.options || [];
      const draw = () => box.replaceChildren(...q.options.map((o, i) => h('div', { class: 'ed-row' },
        field('Réponse ' + (i + 1), textInput(o.label, v => { o.label = v; changed(false); })),
        field('Identifiant (utilisé dans les formules)', textInput(o.id, v => { o.id = v.trim(); changed(false); }), 'Changer l\'identifiant oblige à mettre à jour les formules qui l\'utilisent.'),
        (r.meta && r.meta.question_marque === q.id) ? field('Marque imposée (facultatif)', textInput(o.marque, v => { setOpt(o, 'marque', v.trim()); changed(false); }, { placeholder: 'ex. Yealink' })) : null,
        h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer la réponse ' + (i + 1), onclick: () => { q.options.splice(i, 1); changed(false); draw(); } }, '✕')))),
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { q.options.push({ id: uniqueId('reponse_1', k => q.options.some(o => o.id === k)), label: '' }); changed(false); draw(); } }, '+ Ajouter une réponse'));
      draw();
      body = [h('h3', { class: 'ed-h3' }, 'Réponses'), box];
    } else {
      body = [h('div', { class: 'ed-row' },
        field('Unité', textInput(q.unite, v => { setOpt(q, 'unite', v); changed(false); })),
        field('Minimum', textInput(q.min, v => { setOpt(q, 'min', v, true); changed(false); }, { type: 'number', inputmode: 'decimal' })),
        field('Maximum', textInput(q.max, v => { setOpt(q, 'max', v, true); changed(false); }, { type: 'number', inputmode: 'decimal' })),
        field('Valeur proposée', textInput(q.defaut, v => { setOpt(q, 'defaut', v, true); changed(false); }, { type: 'number', inputmode: 'decimal' })),
        field('Ou formule (facultatif)', exprInput(q.propose, v => { setOpt(q, 'propose', v); changed(false); }, 'ex. arrondi_sup(jauge / 100)')))];
    }
    const users = [];
    const uses = src => { try { return src != null && src !== '' && R().refs(R().parse(src)).includes(id); } catch { return false; } };
    for (const x of r.questions) if (uses(x.si)) users.push('Question « ' + (x.label || x.id) + ' »');
    for (const c of r.calculs) if (uses(c.si) || uses(c.formule)) users.push('Calcul « ' + (c.label || c.id) + ' »');
    for (const m of r.modules) if ((m.regles || []).some(g => uses(g.si) || (g.items || []).some(it => uses(it.qte)))) users.push('Bloc « ' + (m.titre || m.id) + ' »');
    for (const [i, c] of r.controles.entries()) if (uses(c.si) || c.question === id) users.push('Contrôle ' + (i + 1));
    return h('div', null,
      h('p', null, h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/reco' }, '← Recommandation avant-vente')),
      h('section', { class: 'ed-card' },
        h('div', { class: 'ed-actions' }, h('span', { class: 'ed-pill is-q' }, q.type === 'nombre' ? 'Question chiffrée' : 'Question à choix'), h('span', { class: 'ed-hint' }, 'Identifiant : ' + id)),
        h('div', { class: 'ed-row' },
          field('Intitulé court (récapitulatif et devis)', textInput(q.label, v => { q.label = v; changed(false); }, { placeholder: 'ex. Jauge' })),
          field('Question posée', textInput(q.texte, v => { q.texte = v; changed(false); }))),
        field('Aide (facultatif)', textInput(q.aide, v => { setOpt(q, 'aide', v); changed(false); }, { multiline: true, rows: 2 })),
        field('Poser seulement si (facultatif)', exprInput(q.si, v => { setOpt(q, 'si', v); changed(false); }, 'ex. type == "conf"'), SYNTAX_HELP),
        checkField('Question posée pour chaque salle (« par salle »)', !!q.par_salle, v => { if (v) q.par_salle = true; else delete q.par_salle; changed(false); },
          'Dépliée en ' + q.id + '_1, ' + q.id + '_2… selon le nombre de salles ; dans un bloc par salle, « ' + q.id + ' » désigne la réponse de la salle en cours. {salle} dans le texte devient le numéro.'),
        ...body,
        h('div', { class: 'ed-actions' }, testButton('Tester'), deleteButton('recoq:' + id, 'Supprimer cette question', () => {
          r.questions = r.questions.filter(x => x !== q); changed(false); A.navigate('#/editeur/reco');
        }))),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Utilisée par'),
        users.length ? h('ul', { class: 'ed-refs' }, users.map(u => h('li', null, u))) : h('p', { class: 'ed-hint' }, 'Aucune formule n\'utilise cette réponse.')));
  }

  /** Options d'une ligne : hors catalogue, repère et zone pour le synoptique. */
  function itemExtras(it, products) {
    const zones = (E.reco.zones || []).map(z => ({ value: z.id, label: z.label || z.id }));
    const open = !!(it.libelle || it.repere || it.zone || it.inclus);
    return h('details', { class: 'ed-reco-extra', open: open || null },
      h('summary', null, 'Hors catalogue, synoptique' + (it.repere ? ' · repère ' + it.repere : '')),
      h('div', { class: 'ed-row' },
        field('Libellé hors catalogue (si aucun produit choisi)', textInput(it.libelle, v => { setOpt(it, 'libelle', v); changed(false); }, { placeholder: 'ex. Capteur de cloison' })),
        field('Inclus dans (produit du catalogue)', selectInput(products, it.inclus || '', v => { setOpt(it, 'inclus', v); changed(false); }, { placeholder: '— non —' }))),
      h('div', { class: 'ed-row' },
        field('Repère (pour les liaisons)', textInput(it.repere, v => { setOpt(it, 'repere', v.trim()); changed(false); }, { placeholder: 'ex. s1_ecran' })),
        field('Zone du synoptique', selectInput(zones, it.zone || '', v => { setOpt(it, 'zone', v); changed(false); }, { placeholder: '— aucune —' })),
        field('Rôle (contrôles)', textInput(it.role, v => { setOpt(it, 'role', v.trim()); changed(false); }, { placeholder: 'ex. tablette_maitre' }))),
      h('div', { class: 'ed-row' },
        field('Fiche constructeur (lien)', textInput(it.source, v => { setOpt(it, 'source', v.trim()); changed(false); }, { placeholder: 'https://…' })),
        field('Statut', statusSelect(it))));
  }

  /** Liaisons entre repères : alimente le synoptique et le contrôle des longueurs. */
  function screenRecoLiaisons() {
    const r = E.reco;
    r.liaisons = r.liaisons || []; r.types_liaison = r.types_liaison || {}; r.zones = r.zones || [];
    const reps = new Map();
    for (const m of r.modules || []) for (const g of m.regles || []) for (const it of g.items || []) if (it.repere && !reps.has(it.repere)) {
      const pr = it.produit && E.dec.products && E.dec.products[it.produit];
      reps.set(it.repere, it.repere + ' · ' + (pr ? pr.brand + ' ' + pr.model : (it.libelle || '?')));
    }
    const repOpts = [...reps].map(([value, label]) => ({ value, label }));
    const typeOpts = Object.entries(r.types_liaison).map(([value, t]) => ({ value, label: t.label || value }));
    const box = h('div', { class: 'ed-options' });
    const draw = () => box.replaceChildren(...r.liaisons.map((l, i) => h('div', { class: 'ed-option' },
      h('div', { class: 'ed-option__head' }, h('span', { class: 'ed-option__key' }, String(i + 1)), h('strong', null, (l.de || '?') + ' → ' + (l.vers || '?')),
        h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer la liaison ' + (i + 1), onclick: () => { r.liaisons.splice(i, 1); changed(false); draw(); } }, '✕'))),
      h('div', { class: 'ed-row' },
        field('De', selectInput(repOpts, l.de || '', v => { l.de = v; changed(false); }, { placeholder: '— repère —' })),
        field('Port', textInput(l.port_de, v => { setOpt(l, 'port_de', v); changed(false); }, { placeholder: 'ex. HDMI' })),
        field('Vers', selectInput(repOpts, l.vers || '', v => { l.vers = v; changed(false); }, { placeholder: '— repère —' })),
        field('Port', textInput(l.port_vers, v => { setOpt(l, 'port_vers', v); changed(false); }, { placeholder: 'ex. HDMI in' }))),
      h('div', { class: 'ed-row' },
        field('Type de liaison', selectInput(typeOpts, l.type || '', v => { l.type = v; changed(false); }, { placeholder: '— type —' })),
        field('Longueur en m (nombre ou formule)', exprInput(l.longueur, v => { const t = String(v).trim(); l.longueur = /^\d+(\.\d+)?$/.test(t) ? Number(t) : t; changed(false); }, 'ex. distance_baie')),
        field('Uniquement si (facultatif)', exprInput(l.si, v => { setOpt(l, 'si', v); changed(false); }, 'ex. distance_baie > 5'))),
      field('Remarque (facultatif)', textInput(l.note, v => { setOpt(l, 'note', v); changed(false); })),
      checkField('Liaison répétée pour chaque salle', !!l.par_salle, v => { if (v) l.par_salle = true; else delete l.par_salle; changed(false); }))),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { r.liaisons.push({ de: '', port_de: '', vers: '', port_vers: '', type: '', longueur: '' }); changed(false); draw(); } }, '+ Liaison'));
    draw();
    const zoneBox = h('div', { class: 'ed-options' });
    const drawZones = () => zoneBox.replaceChildren(...r.zones.map((z, i) => h('div', { class: 'ed-row' },
      field('Zone ' + (i + 1) + ' (colonne du synoptique)', textInput(z.label, v => { z.label = v; changed(false); })),
      field('Identifiant', textInput(z.id, v => { z.id = v.trim(); changed(false); }), 'Utilisé par les lignes des blocs.'),
      checkField('Une colonne par salle', !!z.par_salle, v => { if (v) z.par_salle = true; else delete z.par_salle; changed(false); }),
      h('div', { class: 'ed-list__tools' },
        h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Monter la zone ' + (i + 1), disabled: i === 0 || null, onclick: () => { [r.zones[i - 1], r.zones[i]] = [r.zones[i], r.zones[i - 1]]; changed(false); drawZones(); } }, '↑'),
        h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer la zone ' + (i + 1), onclick: () => { r.zones.splice(i, 1); changed(false); drawZones(); } }, '✕')))),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { r.zones.push({ id: uniqueId('zone_1', k => r.zones.some(z => z.id === k)), label: 'Nouvelle zone' }); changed(false); drawZones(); } }, '+ Zone'));
    drawZones();
    const COLORS = ['Gris', 'Bleu', 'Orange', 'Vert', 'Violet', 'Jaune', 'Rose', 'Turquoise'].map((label, value) => ({ value: String(value), label }));
    const typeBox = h('div', { class: 'ed-options' });
    const drawTypes = () => typeBox.replaceChildren(...Object.entries(r.types_liaison).map(([k, t]) => h('div', { class: 'ed-row' },
      field('Type « ' + k + ' »', textInput(t.label, v => { t.label = v; changed(false); })),
      field('Longueur maximale : liaison de outils.json', textInput(t.liaison, v => { setOpt(t, 'liaison', v.trim()); changed(false); }, { placeholder: 'ex. ethernet, hdmi, usb2, hdbaset' })),
      field('Couleur', selectInput(COLORS, String(t.couleur || 0), v => { t.couleur = Number(v); changed(false); })),
      field('Type de port compté', textInput(t.port, v => { setOpt(t, 'port', v.trim()); changed(false); }, { placeholder: 'ex. vch, poe_out' })),
      checkField('Alimente en PoE', !!t.poe, v => { if (v) t.poe = true; else delete t.poe; changed(false); }),
      h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer le type ' + k, onclick: () => { delete r.types_liaison[k]; changed(false); drawTypes(); } }, '✕')))),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => {
        const name = (prompt('Identifiant du nouveau type (minuscules et _) :', 'nouveau_type') || '').trim();
        if (!name) return;
        if (!RID.test(name) || r.types_liaison[name]) { toast('Identifiant invalide ou déjà utilisé'); return; }
        r.types_liaison[name] = { label: '', couleur: 0 }; changed(false); drawTypes();
      } }, '+ Type'));
    drawTypes();
    return h('div', null,
      h('p', null, h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/reco' }, '← Recommandation avant-vente')),
      h('section', { class: 'ed-card' },
        h('h2', { class: 'ed-h2' }, 'Liaisons et synoptique'),
        h('p', { class: 'ed-hint' }, 'Une liaison relie deux repères (champ « Repère » d\'une ligne de bloc). Elle n\'apparaît que si ses deux extrémités sont dans la configuration calculée. Les liaisons entre deux zones sont dessinées ; celles d\'une même zone sont listées dans le tableau.'),
        box, h('div', { class: 'ed-actions' }, testButton())),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Zones (colonnes du synoptique, de gauche à droite)'), zoneBox),
      h('section', { class: 'ed-card' }, h('h2', { class: 'ed-h3' }, 'Types de liaison'),
        h('p', { class: 'ed-hint' }, 'La longueur maximale vient de la table « Longueurs de liaison » de l\'outil (outils.json) ; un type sans liaison n\'est pas contrôlé.'), typeBox));
  }

  function screenRecoBloc(id) {
    const r = E.reco;
    const m = (r.modules || []).find(x => x.id === id);
    if (!m) return notFound('Ce bloc n\'existe pas (ou plus).', '#/editeur/reco');
    m.regles = m.regles || [];
    const products = Object.entries(E.dec.products || {}).sort((a, b) => (a[1].brand + a[1].model).localeCompare(b[1].brand + b[1].model, 'fr'))
      .map(([pid, pr]) => ({ value: pid, label: pr.brand + ' ' + pr.model }));
    const lv = r.niveaux || [];
    const box = h('div', { class: 'ed-options' });
    const draw = () => box.replaceChildren(...m.regles.map((g, i) => {
      g.items = g.items || [];
      const levelBoxes = h('div', { class: 'ed-checks' }, lv.map(n => {
        const cb = h('input', { type: 'checkbox', checked: (!g.niveaux || !g.niveaux.length || g.niveaux.includes(n.id)) ? true : null,
          onchange: () => {
            const cur = new Set((g.niveaux && g.niveaux.length) ? g.niveaux : lv.map(x => x.id));
            if (cb.checked) cur.add(n.id); else cur.delete(n.id);
            const arr = lv.map(x => x.id).filter(x => cur.has(x));
            if (arr.length === lv.length) delete g.niveaux; else g.niveaux = arr;
            changed(false);
          } });
        return h('label', { class: 'ed-check' }, cb, ' ' + n.label);
      }));
      return h('div', { class: 'ed-option' },
        h('div', { class: 'ed-option__head' }, h('span', { class: 'ed-option__key' }, String(i + 1)), h('strong', null, 'Règle ' + (i + 1)),
          h('div', { class: 'ed-list__tools' },
            h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Monter la règle ' + (i + 1), disabled: i === 0 || null, onclick: () => { [m.regles[i - 1], m.regles[i]] = [m.regles[i], m.regles[i - 1]]; changed(false); draw(); } }, '↑'),
            h('button', { type: 'button', class: 'ed-icon', 'aria-label': 'Descendre la règle ' + (i + 1), disabled: i === m.regles.length - 1 || null, onclick: () => { [m.regles[i + 1], m.regles[i]] = [m.regles[i], m.regles[i + 1]]; changed(false); draw(); } }, '↓'),
            h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Supprimer la règle ' + (i + 1), onclick: () => { m.regles.splice(i, 1); changed(false); draw(); } }, '✕'))),
        field('Si (vide = toujours)', exprInput(g.si, v => { setOpt(g, 'si', v); changed(false); }, 'ex. type == "conf" et jauge > 100')),
        h('div', { class: 'ed-field' }, h('span', { class: 'ed-label' }, 'Niveaux concernés'), levelBoxes),
        ...g.items.map((it, k) => h('div', { class: 'ed-row ed-reco-item' },
          field('Produit', selectInput(products, it.produit || '', v => { it.produit = v; changed(false); }, { placeholder: '— choisir —' })),
          field('Quantité (nombre ou formule)', exprInput(it.qte, v => { const t = String(v).trim(); it.qte = /^\d+$/.test(t) ? Number(t) : t; changed(false); }, 'ex. 2 ou nb_hf')),
          field('Pourquoi (valeurs entre accolades)', textInput(it.pourquoi, v => { setOpt(it, 'pourquoi', v); changed(false); })),
          h('div', { class: 'ed-list__tools' }, h('button', { type: 'button', class: 'ed-icon ed-icon--danger', 'aria-label': 'Retirer le produit ' + (k + 1) + ' de la règle ' + (i + 1), onclick: () => { g.items.splice(k, 1); changed(false); draw(); } }, '✕')),
          itemExtras(it, products))),
        h('div', { class: 'ed-actions' }, h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { g.items.push({ produit: '', qte: 1, pourquoi: '' }); changed(false); draw(); } }, '+ Produit')),
        field('Remarque affichée (facultatif)', textInput(g.note, v => { setOpt(g, 'note', v); changed(false); })));
    }),
      h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { m.regles.push({ si: '', items: [{ produit: '', qte: 1, pourquoi: '' }] }); changed(false); draw(); } }, '+ Règle'));
    draw();
    return h('div', null,
      h('p', null, h('a', { class: 'btn btn--small btn--ghost', href: '#/editeur/reco' }, '← Recommandation avant-vente')),
      h('section', { class: 'ed-card' },
        h('div', { class: 'ed-actions' }, h('span', { class: 'ed-pill' }, 'Bloc'), h('span', { class: 'ed-hint' }, 'Identifiant : ' + id)),
        h('div', { class: 'ed-row' },
          field('Titre du bloc', textInput(m.titre, v => { m.titre = v; changed(false); })),
          field('Règles appliquées', selectInput([{ value: '', label: 'La première règle vraie' }, { value: 'toutes', label: 'Toutes les règles vraies' }], m.mode || '', v => { setOpt(m, 'mode', v); changed(false); }))),
        checkField('Bloc répété pour chaque salle', !!m.par_salle, v => { if (v) m.par_salle = true; else delete m.par_salle; changed(false); }, 'Les repères et zones peuvent contenir {salle} (numéro de la salle) et {maitre} (salle maître).'),
        checkField('Respecter la marque de préférence', !!m.filtre_marque, v => { if (v) m.filtre_marque = true; else delete m.filtre_marque; changed(false); }, 'Un produit d\'une autre marque est remplacé par son équivalent de la marque choisie (même famille), s\'il existe.'),
        h('p', { class: 'ed-hint' }, SYNTAX_HELP),
        box,
        h('div', { class: 'ed-actions' }, testButton('Tester'), deleteButton('recob:' + id, 'Supprimer ce bloc', () => {
          r.modules = r.modules.filter(x => x !== m); changed(false); A.navigate('#/editeur/reco');
        }))));
  }

  /* ---------------------------------------------------------------------
     Initialisation et routage interne
     --------------------------------------------------------------------- */
  async function init() {
    const pubDec = clone(A.published());
    let pubCat;
    try { pubCat = await A.loadPublishedCatalogue(); }
    catch (err) { console.warn('[DIAG·SAV] Éditeur : catalogue indisponible', err); pubCat = { meta: {}, synonyms: {}, products: {} }; }
    let pubReco, pubNews;
    try { pubReco = await A.loadPublishedJson('data/reco.json'); } catch (err) { console.warn('[DIAG·SAV] Éditeur : reco.json indisponible', err); pubReco = { meta: { schema: 2 }, niveaux: [], questions: [], parametres: {}, calculs: [], modules: [], controles: [] }; }
    try { pubNews = await A.loadPublishedJson('data/news.json'); } catch (err) { console.warn('[DIAG·SAV] Éditeur : news.json indisponible', err); pubNews = { meta: {}, categories: [], impacts: {}, items: [] }; }
    let pubConn;
    try { pubConn = await A.loadPublishedJson('data/connectique.json'); } catch (err) { console.warn('[DIAG·SAV] Éditeur : connectique.json indisponible', err); pubConn = { meta: {}, types_port: {}, produits: {} }; }
    E.base = { dec: pubDec, cat: pubCat, reco: pubReco, news: pubNews, conn: pubConn };
    const draft = readDraft();
    if (draft) {
      E.dec = draft.dec; E.cat = draft.cat; E.savedAt = draft.savedAt;
      E.reco = (draft.reco && draft.reco.meta && draft.reco.meta.schema === 2) ? draft.reco : clone(pubReco); E.news = draft.news || clone(pubNews);
      E.conn = draft.conn || clone(pubConn);
      E.conflict = draft.baseStamp !== stamp(pubDec)
        || (draft.reco && draft.recoStamp && draft.recoStamp !== stamp(pubReco))
        || (draft.news && draft.newsStamp && draft.newsStamp !== stamp(pubNews));
    } else {
      E.dec = clone(pubDec); E.cat = clone(pubCat); E.reco = clone(pubReco); E.news = clone(pubNews); E.conn = clone(pubConn);
    }
    E.conn.produits = E.conn.produits || {}; E.conn.types_port = E.conn.types_port || {};
    E.news.items = E.news.items || [];
    E.dec.nodes = E.dec.nodes || {};
    E.dec.symptoms = E.dec.symptoms || [];
    E.ready = true;
  }


  async function render(route, root) {
    E.route = route; E.root = root;
    if (!E.ready) {
      root.replaceChildren(h('p', { class: 'pstatus' }, 'Préparation de l\'éditeur…'));
      await init();
    }
    const [section, id] = (route.sub || []).map(x => { try { return decodeURIComponent(x); } catch { return x; } });
    let active = 'symptoms', content;
    if (!section) content = screenSymptoms();
    else if (section === 'symptome') content = screenSymptom(id);
    else if (section === 'etape' && screens.node) content = screens.node(id);
    else if (section === 'produits' && screens.products) { active = 'products'; content = screens.products(); }
    else if (section === 'produit' && screens.product) { active = 'products'; content = screens.product(id); }
    else if (section === 'famille' && screens.products) { active = 'products'; content = screens.products(); }
    else if (section === 'reco') { active = 'reco'; content = screenReco(); }
    else if (section === 'reco-question') { active = 'reco'; content = screenRecoQuestion(id); }
    else if (section === 'reco-bloc') { active = 'reco'; content = screenRecoBloc(id); }
    else if (section === 'reco-liaisons') { active = 'reco'; content = screenRecoLiaisons(); }
    else if (section === 'veille') { active = 'news'; content = screenNewsList(); }
    else if (section === 'actu') { active = 'news'; content = screenNewsItem(id); }
    else if (section === 'verif') { active = 'verif'; content = screenVerif(); }
    else if (section === 'export') { active = 'export'; content = screenExport(); }
    else content = notFound('Cette page de l\'éditeur n\'existe pas.', '#/editeur');
    root.replaceChildren(chrome(active, content));
    if (section === 'famille') {
      const el = document.getElementById('famille-' + id);
      if (el) { el.scrollIntoView({ block: 'start' }); el.classList.add('is-target'); }
    }
  }

  window.DIAGSAV_EDITOR = { render };
})();
