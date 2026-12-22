/* =========================================================================
   DIAG·SAV — logique de l'assistant de diagnostic
   JavaScript vanilla, aucune dépendance, aucun appel réseau externe.

   Routage par hash (compatible GitHub Pages, partage de lien, bouton retour) :
     #/                               → accueil
     #/d/<symptome>/<n1>/<n2>/…       → diagnostic : liste des nœuds parcourus
   ========================================================================= */
(() => {
  'use strict';

  /* Chemin du fichier de procédures, résolu par rapport à app.js (et non à l'adresse
     de la page) : fonctionne même si l'URL est appelée sans « / » final
     (ex. …/diagnostic-sav au lieu de …/diagnostic-sav/). */
  const SCRIPT_URL = (document.currentScript && document.currentScript.src) || document.baseURI;
  const DATA_PATH = 'data/decisions.json';
  const DATA_URL = new URL(DATA_PATH, SCRIPT_URL).href;
  const RECENTS_KEY = 'diagsav.recents.v1';
  const RECENTS_MAX = 6;

  const SEVERITY_ORDER = ['low', 'moderate', 'high'];
  const SEVERITY_FALLBACK = {
    low: { label: 'Faible' },
    moderate: { label: 'Modéré' },
    high: { label: 'Élevé' }
  };

  /* Icônes de catégories (constantes internes, jamais issues du JSON) */
  const ICONS = {
    power:     '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>',
    audio:     '<path d="M4 9v6h4l5 4V5L8 9H4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a7.5 7.5 0 0 1 0 11"/>',
    video:     '<rect x="3" y="5" width="18" height="12" rx="1.5"/><path d="M8 21h8M12 17v4"/>',
    network:   '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
    thermal:   '<path d="M14 14.8V5a2 2 0 1 0-4 0v9.8a4 4 0 1 0 4 0z"/><path d="M12 9v7"/>',
    stability: '<path d="M3 12h4l2-6 4 12 2-6h6"/>',
    usb:       '<path d="M12 3v14"/><path d="m9 6 3-3 3 3"/><path d="M12 13 7 10V8M12 15l5-3v-2"/><circle cx="12" cy="19" r="2"/><rect x="5.5" y="6" width="3" height="2"/><circle cx="17" cy="9" r="1.2"/>',
    mic:       '<rect x="9" y="2" width="6" height="12" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4M8 22h8"/>',
    headset:   '<path d="M4 14v-2a8 8 0 0 1 16 0v2"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/><path d="M19 20c0 1.5-2 2-5 2"/>',
    ledwall:   '<rect x="3" y="4" width="18" height="13" rx="1"/><path d="M9 4v13M15 4v13M3 10.5h18M8 21h8M12 17v4"/>',
    switcher:  '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="7" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><path d="M16 10h3M16 14h3"/>',
    chip:      '<rect x="6" y="6" width="12" height="12" rx="1.5"/><rect x="9.5" y="9.5" width="5" height="5"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    default:   '<circle cx="12" cy="12" r="8"/><path d="M12 8v5M12 16h.01"/>'
  };

  const STOP_WORDS = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'un', 'une', 'et', 'ou', 'a', 'en', 'ne', 's', 'j', 'y', 'il', 'est', 'mon', 'ma', 'mes', 'sur', 'au', 'aux']);

  /* ---------------------------------------------------------------------
     État
     --------------------------------------------------------------------- */
  const state = {
    data: null,
    symptoms: new Map(),     // id → symptôme
    categories: new Map(),   // id → catégorie
    nodes: {},               // id → nœud
    products: new Map(),     // id → fiche produit
    families: new Map(),     // id → famille de produits
    sources: {},             // id → document de référence
    productsBySymptom: new Map(), // id symptôme → [id produit]
    searchHints: new Map(),  // id symptôme → id produit trouvé par la dernière recherche
    focusProduct: null,      // produit choisi depuis la recherche
    severities: SEVERITY_FALLBACK,
    depthMemo: new Map(),
    searchIndex: [],
    query: '',
    filter: 'all',
    lastRenderedHash: null,
    navStack: []             // hashes visités dans cette session (pour un retour cohérent avec le navigateur)
  };

  /* ---------------------------------------------------------------------
     Utilitaires DOM
     --------------------------------------------------------------------- */
  const $ = (sel, root = document) => root.querySelector(sel);

  function h(tag, props, ...children) {
    const node = document.createElement(tag);
    if (props) {
      for (const [key, value] of Object.entries(props)) {
        if (value == null || value === false) continue;
        if (key === 'class') node.className = value;
        else if (key === 'dataset') Object.assign(node.dataset, value);
        else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2), value);
        else if (value === true) node.setAttribute(key, '');
        else node.setAttribute(key, value);
      }
    }
    for (const child of children.flat(Infinity)) {
      if (child == null || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function icon(name) {
    const span = document.createElement('span');
    span.setAttribute('aria-hidden', 'true');
    span.style.display = 'inline-flex';
    // ICONS est une constante interne : innerHTML sans risque ici.
    span.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
      (ICONS[name] || ICONS.default) + '</svg>';
    return span;
  }

  function truncate(text, max) {
    const t = String(text || '');
    return t.length > max ? t.slice(0, max - 1).trimEnd() + '…' : t;
  }

  function normalize(text) {
    return String(text || '')
      .toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[’'`]/g, ' ')
      .replace(/[^a-z0-9.]+/g, ' ')
      .trim();
  }

  function tokenize(text) {
    return normalize(text).split(/\s+/).filter(t => t && !STOP_WORDS.has(t));
  }

  let toastTimer = null;
  function toast(message) {
    const el = $('#toast');
    el.textContent = message;
    el.hidden = false;
    el.style.animation = 'none';
    void el.offsetWidth; // relance l'animation
    el.style.animation = '';
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  function severityInfo(key) {
    return state.severities[key] || SEVERITY_FALLBACK[key] || { label: key };
  }

  function categoryOf(symptom) {
    return state.categories.get(symptom && symptom.category) || { id: 'autre', label: 'Autre', icon: 'default' };
  }

  /* ---------------------------------------------------------------------
     Stockage local (diagnostics récents) — reste sur l'appareil
     --------------------------------------------------------------------- */
  const store = {
    read() {
      try {
        const raw = localStorage.getItem(RECENTS_KEY);
        const list = raw ? JSON.parse(raw) : [];
        return Array.isArray(list) ? list : [];
      } catch { return []; }
    },
    write(list) {
      try { localStorage.setItem(RECENTS_KEY, JSON.stringify(list)); } catch { /* stockage indisponible : ignoré */ }
    },
    clear() {
      try { localStorage.removeItem(RECENTS_KEY); } catch { /* ignoré */ }
    }
  };

  /* Notes du technicien : une note par symptôme et par jour, sur cet appareil.
     Les notes de plus de 30 jours sont supprimées automatiquement. */
  const NOTES_KEY = 'diagsav.notes.v1';
  const NOTES_MAX_AGE = 30 * 24 * 3600 * 1000;
  const localDate = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const notes = {
    all() {
      try { const o = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}'); return o && typeof o === 'object' ? o : {}; }
      catch { return {}; }
    },
    key: symptomId => localDate() + '|' + symptomId,
    get(symptomId) { const e = this.all()[this.key(symptomId)]; return e ? e.text : ''; },
    set(symptomId, text) {
      const all = this.all();
      const now = Date.now();
      for (const k of Object.keys(all)) if (!all[k] || now - all[k].updated > NOTES_MAX_AGE) delete all[k];
      if (text.trim()) all[this.key(symptomId)] = { text, updated: now };
      else delete all[this.key(symptomId)];
      try { localStorage.setItem(NOTES_KEY, JSON.stringify(all)); return true; } catch { return false; }
    }
  };

  function recordRecent(entry) {
    const list = store.read().filter(e => e && e.hash !== entry.hash);
    list.unshift(entry);
    store.write(list.slice(0, RECENTS_MAX));
  }

  /* ---------------------------------------------------------------------
     Chargement & validation des données
     --------------------------------------------------------------------- */
  /** Affiche l'écran d'erreur : un message clair + le détail technique (adresse, statut HTTP). */
  function showLoadError(message, detail, hint) {
    $('#error-message').textContent = message;
    $('#error-detail').textContent = detail || '';
    $('#error-detail').hidden = !detail;
    $('#error-hint').textContent = hint || '';
    $('#error-hint').hidden = !hint;
    showView('error');
  }

  /** Numéro de ligne / colonne d'une erreur JSON, à partir de la position donnée par le navigateur. */
  function jsonErrorPosition(text, err) {
    const lc = /line (\d+) column (\d+)/i.exec(err.message);   // Chrome, Firefox
    if (lc) return ' (ligne ' + lc[1] + ', colonne ' + lc[2] + ')';
    const m = /position (\d+)/i.exec(err.message);
    if (!m) return '';
    const pos = Number(m[1]);
    const before = text.slice(0, pos);
    const line = before.split('\n').length;
    const col = pos - before.lastIndexOf('\n');
    return ' (ligne ' + line + ', colonne ' + col + ')';
  }

  async function loadData() {
    showView('loading');
    const fileHint = location.protocol === 'file:'
      ? 'La page est ouverte depuis un fichier local (file://) : les navigateurs y bloquent la lecture du JSON. Lancez un petit serveur local (voir README) ou utilisez l\'adresse GitHub Pages.'
      : '';

    // 1. Téléchargement
    let res;
    try {
      res = await fetch(DATA_URL, { cache: 'no-cache' });
    } catch (err) {
      console.error('[DIAG·SAV] Requête impossible :', DATA_URL, err);
      return showLoadError(
        'Le fichier de procédures n\'a pas pu être téléchargé.',
        'Adresse : ' + DATA_URL + '\nErreur réseau : ' + (err && err.message || err),
        fileHint || (!navigator.onLine
          ? 'L\'appareil est hors ligne et les procédures ne sont pas encore en cache : ouvrez le site une fois avec du réseau.'
          : 'Vérifiez la connexion, puis réessayez.'));
    }
    if (!res.ok) {
      console.error('[DIAG·SAV] Réponse HTTP', res.status, DATA_URL);
      return showLoadError(
        'Le fichier de procédures n\'a pas pu être chargé (HTTP ' + res.status + (res.statusText ? ' ' + res.statusText : '') + ').',
        'Adresse : ' + DATA_URL + '\nStatut HTTP : ' + res.status + (res.statusText ? ' ' + res.statusText : ''),
        res.status === 404
          ? 'Le fichier est introuvable à cette adresse : vérifiez qu\'il est bien publié dans le dossier data/ du dépôt, ou attendez la fin du déploiement GitHub Pages (1 à 2 minutes).'
          : 'Le serveur a refusé ou n\'a pas pu servir le fichier. Réessayez dans un instant.');
    }

    // 2. Lecture du JSON
    let text, data;
    try {
      text = await res.text();
      data = JSON.parse(text);
    } catch (err) {
      console.error('[DIAG·SAV] JSON invalide :', err);
      return showLoadError(
        'Le fichier data/decisions.json contient une erreur de syntaxe' + (text ? jsonErrorPosition(text, err) : '') + '.',
        'Adresse : ' + DATA_URL + '\nStatut HTTP : ' + res.status + '\nDétail : ' + err.message,
        'Cause fréquente : virgule en trop ou manquante, guillemet oublié. Vérifiez le fichier avec VS Code ou un validateur JSON.');
    }

    // 3. Traitement des données
    try {
      state.published = JSON.parse(text);   // copie intacte du fichier publié (éditeur, sortie du mode test)
      ingest(data);
    } catch (err) {
      console.error('[DIAG·SAV] Données inexploitables :', err);
      return showLoadError(
        'Le fichier de procédures a bien été chargé, mais son contenu ne peut pas être exploité.',
        'Adresse : ' + DATA_URL + '\nStatut HTTP : ' + res.status + '\nDétail : ' + err.message,
        'Une section obligatoire est peut-être absente ou mal formée (symptoms, nodes). Comparez avec le format décrit dans le README.');
    }
    onRoute();
  }

  /**
   * Migration du schéma : les fichiers sans meta.schemaVersion sont en version 1.
   * v1 → v2 : ajout facultatif de sources, families, products et brandSteps.
   * v2 → v3 : images facultatives sur les étapes.
   * v3 → v4 : suppression du mode salon (section checklists retirée si présente).
   * Rien n'est perdu ni renommé : on complète simplement les sections manquantes.
   */
  const SCHEMA_VERSION = 4;
  function migrate(data) {
    data.meta = data.meta || {};
    const from = Number(data.meta.schemaVersion) || 1;
    if (from > SCHEMA_VERSION) {
      console.warn('[DIAG·SAV] decisions.json utilise un schéma plus récent (v' + from + ') que cette version de l\'application (v' + SCHEMA_VERSION + ').');
    }
    if (from < 2) {
      data.sources = data.sources || {};
      data.families = data.families || {};
      data.products = data.products || {};
    }
    if (from < 4) delete data.checklists;
    data.meta.schemaVersion = Math.max(from, SCHEMA_VERSION);
    return data;
  }

  function productLabel(prod) {
    return prod.brand + ' ' + prod.model;
  }

  function sourceLabel(sourceId, page) {
    const src = state.sources[sourceId];
    const name = src ? src.title + (src.edition ? ' ' + src.edition.toLowerCase() : '') : '';
    return [name, page ? 'p. ' + page : ''].filter(Boolean).join(', ');
  }
  function productSourceLabel(prod) { return sourceLabel(prod.source, prod.page) + (prod.url && !prod.page ? ' (fiche web)' : ''); }
  /** Petite mention « À valider » pour un produit ou une caractéristique tirés d'une source non constructeur. */
  const draftMark = (title) => h('span', { class: 'badge badge--draft', title: title || 'Donnée issue d\'un guide distributeur : à vérifier sur la notice constructeur.' }, 'À valider');
  const factItem = (f, cls) => h('li', { class: cls || null }, f.text,
    f.draft ? [' ', h('span', { class: 'fact__src' }, '(' + f.src + ')'), ' ', draftMark()] : null);

  function ingest(data) {
    data = migrate(data);
    state.data = data;
    state.nodes = data.nodes || {};
    state.severities = Object.assign({}, SEVERITY_FALLBACK, data.severities || {});
    state.symptoms = new Map((data.symptoms || []).map(s => [s.id, s]));
    state.categories = new Map((data.categories || []).map(c => [c.id, c]));
    state.depthMemo.clear();

    state.sources = data.sources || {};
    state.families = new Map(Object.entries(data.families || {}));
    state.products = new Map(Object.entries(data.products || {}));
    state.productsBySymptom = new Map();
    for (const [pid, prod] of state.products) {
      const fam = state.families.get(prod.family);
      for (const sid of (fam && fam.symptoms) || []) {
        if (!state.productsBySymptom.has(sid)) state.productsBySymptom.set(sid, []);
        state.productsBySymptom.get(sid).push(pid);
      }
    }

    state.searchIndex = (data.symptoms || []).map((s, order) => ({
      symptom: s,
      order,
      title: normalize(s.title),
      keywords: (s.keywords || []).map(normalize),
      summary: normalize(s.summary),
      category: normalize(categoryOf(s).label),
      words: [...new Set(normalize([s.title, ...(s.keywords || []), s.summary].join(' ')).split(' ').filter(w => w.length >= 3))],
      products: (state.productsBySymptom.get(s.id) || []).map(pid => {
        const pr = state.products.get(pid);
        return { id: pid, text: normalize([pr.brand, pr.model, pr.ref].filter(Boolean).join(' ')) };
      })
    }));

    const meta = data.meta || {};
    $('#data-version').textContent = 'v' + (meta.version || '?');
    if (meta.disclaimer) $('#footer-disclaimer').textContent = meta.disclaimer;

    const warnings = validate(data);
    const warnEl = $('#data-warnings');
    if (warnings.length) {
      console.warn('[DIAG·SAV] Anomalies dans decisions.json :\n- ' + warnings.join('\n- '));
      warnEl.hidden = false;
      warnEl.textContent = '⚠ ' + warnings.length + ' anomalie(s) dans les données (voir console)';
      warnEl.title = warnings.slice(0, 10).join('\n');
    } else {
      warnEl.hidden = true;
    }

    renderFilters();
  }

  /**
   * Contrôle de cohérence des données, avec des messages en français courant.
   * Renvoie [{ msg, ref: { kind: 'symptom' | 'node' | 'product' | 'family', id } }].
   * Utilisé par le pied de page (diagnostic) et par l'éditeur (liens « Corriger »).
   */
  function validateDetailed(data) {
    const w = [];
    const add = (msg, kind, id) => w.push({ msg: msg.replace(/\bde le\b/g, 'du').replace(/\bDe le\b/g, 'Du'), ref: kind ? { kind, id } : null });
    const nodes = data.nodes || {};
    const symptoms = Array.isArray(data.symptoms) ? data.symptoms : [];
    const symptomIds = new Set();
    const catIds = new Set((data.categories || []).map(c => c.id));
    const products = data.products || {};
    const families = data.families || {};
    const sources = data.sources || {};
    const STATUSES = ['draft', 'validated'];
    const q = t => '« ' + truncate(t || '?', 70) + ' »';
    const nodeName = id => {
      const n = nodes[id];
      if (!n) return '« ' + id + ' »';
      return n.type === 'result' ? 'le résultat ' + q(n.title) : 'la question ' + q(n.text);
    };

    for (const s of symptoms) {
      if (!s.id) { add('Un symptôme n\'a pas d\'identifiant (' + q(s.title) + ').'); continue; }
      if (symptomIds.has(s.id)) add('Deux symptômes portent le même identifiant « ' + s.id + ' ».', 'symptom', s.id);
      symptomIds.add(s.id);
      if (!s.title) add('Le symptôme « ' + s.id + ' » n\'a pas de titre.', 'symptom', s.id);
      if (!s.start) add('Le symptôme ' + q(s.title || s.id) + ' n\'a pas de question de départ.', 'symptom', s.id);
      else if (!nodes[s.start]) add('Le symptôme ' + q(s.title || s.id) + ' commence par une étape qui n\'existe pas (« ' + s.start + ' »).', 'symptom', s.id);
      if (s.category && !catIds.has(s.category)) add('Le symptôme ' + q(s.title || s.id) + ' utilise une catégorie inconnue (« ' + s.category + ' »).', 'symptom', s.id);
    }

    for (const [id, n] of Object.entries(nodes)) {
      if (n.type === 'question') {
        if (!n.text) add('Une question n\'a pas de texte (« ' + id + ' »).', 'node', id);
        if (!Array.isArray(n.options) || n.options.length === 0) add(cap(nodeName(id)) + ' n\'a aucune réponse possible.', 'node', id);
        if (n.options && n.options.length > 9) add(cap(nodeName(id)) + ' a plus de 9 réponses (les raccourcis clavier s\'arrêtent à 9).', 'node', id);
        for (const o of n.options || []) {
          const lbl = q(o.label || '(sans libellé)');
          if (!o.label) add(cap(nodeName(id)) + ' a une réponse sans libellé.', 'node', id);
          if (o.next && !nodes[o.next]) add('La réponse ' + lbl + ' de ' + nodeName(id) + ' mène vers une étape qui n\'existe plus (« ' + o.next + ' »).', 'node', id);
          if (o.symptom && !symptoms.some(s => s.id === o.symptom)) add('La réponse ' + lbl + ' de ' + nodeName(id) + ' renvoie vers un symptôme inconnu (« ' + o.symptom + ' »).', 'node', id);
          if (!o.next && !o.symptom) add('La réponse ' + lbl + ' de ' + nodeName(id) + ' ne mène nulle part : choisissez l\'étape suivante.', 'node', id);
        }
      } else if (n.type === 'result') {
        if (!n.title) add('Un résultat n\'a pas de titre (« ' + id + ' »).', 'node', id);
        if (!SEVERITY_ORDER.includes(n.severity)) add(cap(nodeName(id)) + ' a une gravité invalide (« ' + n.severity + ' ») : choisissez Faible, Modéré ou Élevé.', 'node', id);
        if (!Array.isArray(n.actions) || !n.actions.filter(a => String(a).trim()).length) add(cap(nodeName(id)) + ' ne contient aucune action.', 'node', id);
        for (const r of n.related || []) {
          if (!symptomIds.has(r) && !symptoms.some(s => s.id === r)) add(cap(nodeName(id)) + ' propose un diagnostic lié inconnu (« ' + r + ' »).', 'node', id);
        }
      } else {
        add('L\'étape « ' + id + ' » a un type inconnu (« ' + n.type + ' ») : attendu question ou result.', 'node', id);
      }
      (n.images || []).forEach((img, i) => {
        const where = 'L\'image n° ' + (i + 1) + ' de ' + nodeName(id);
        if (!img || !img.src) add(where + ' n\'a pas de fichier.', 'node', id);
        else if (!isLocalImage(img.src)) add(where + ' doit être un fichier du dossier img/ du site (« ' + img.src + ' ») : aucune image externe.', 'node', id);
        if (!img || !String(img.alt || '').trim()) add(where + ' n\'a pas de description (texte alternatif, utile si l\'image ne s\'affiche pas).', 'node', id);
      });
      if (n.status && !STATUSES.includes(n.status)) add(cap(nodeName(id)) + ' a un statut invalide (« ' + n.status + ' ») : attendu draft ou validated.', 'node', id);
      for (const pid of n.products || []) {
        if (!products[pid]) add(cap(nodeName(id)) + ' cite un produit inconnu (« ' + pid + ' »).', 'node', id);
      }
      (n.brandSteps || []).forEach((b, i) => {
        const where = 'Les étapes « ' + (b.brand || 'marque n° ' + (i + 1)) + ' » de ' + nodeName(id);
        if (!b.brand) add(where + ' n\'indiquent pas de marque.', 'node', id);
        if (!Array.isArray(b.actions) || !b.actions.filter(a => String(a).trim()).length) add(where + ' ne contiennent aucune action.', 'node', id);
        if (b.status && !STATUSES.includes(b.status)) add(where + ' ont un statut invalide (« ' + b.status + ' »).', 'node', id);
        for (const pid of b.products || []) if (!products[pid]) add(where + ' citent un produit inconnu (« ' + pid + ' »).', 'node', id);
      });
    }

    for (const [fid, f] of Object.entries(families)) {
      if (!f.label) add('La famille « ' + fid + ' » n\'a pas de nom.', 'family', fid);
      for (const sid of f.symptoms || []) {
        if (!symptomIds.has(sid)) add('La famille ' + q(f.label || fid) + ' est reliée à un symptôme inconnu (« ' + sid + ' »).', 'family', fid);
      }
    }
    for (const [pid, pr] of Object.entries(products)) {
      const name = q([pr.brand, pr.model].filter(Boolean).join(' ') || pid);
      if (!pr.brand || !pr.model) add('Le produit ' + name + ' n\'a pas de marque ou de modèle.', 'product', pid);
      if (!families[pr.family]) add('Le produit ' + name + ' appartient à une famille inconnue (« ' + pr.family + ' »).', 'product', pid);
      if (pr.source && !sources[pr.source]) add('Le produit ' + name + ' cite une source inconnue (« ' + pr.source + ' »).', 'product', pid);
      if (pr.page != null && !(Number.isInteger(pr.page) && pr.page > 0)) add('La page du produit ' + name + ' doit être un nombre entier (actuellement « ' + pr.page + ' »).', 'product', pid);
    }

    // Étapes jamais atteintes
    const reached = new Set();
    const walk = (id) => {
      if (!id || reached.has(id) || !nodes[id]) return;
      reached.add(id);
      for (const o of nodes[id].options || []) walk(o.next);
    };
    for (const s of symptoms) walk(s.start);
    for (const id of Object.keys(nodes)) {
      if (!reached.has(id)) add(cap(nodeName(id)) + ' n\'est atteinte depuis aucun symptôme.', 'node', id);
    }
    return w;
  }

  /** Seules les images du dossier img/ du site sont autorisées (aucun appel externe). */
  function isLocalImage(src) {
    return /^img\/[\w\-./]+\.(webp|jpe?g|png|svg|gif)$/i.test(String(src || '')) && !String(src).includes('..');
  }

  function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }

  /** Version texte (pied de page, console). */
  function validate(data) {
    return validateDetailed(data).map(x => x.msg);
  }

  /* ---------------------------------------------------------------------
     Arbre : navigation
     --------------------------------------------------------------------- */
  function targetOf(option) {
    if (option.next) return option.next;
    if (option.symptom) {
      const s = state.symptoms.get(option.symptom);
      return s ? s.start : null;
    }
    return null;
  }

  /** Option (et son index) du nœud `fromId` menant à `toId`. */
  function optionLinking(fromId, toId) {
    const node = state.nodes[fromId];
    if (!node || node.type !== 'question') return null;
    const idx = (node.options || []).findIndex(o => targetOf(o) === toId);
    return idx >= 0 ? { option: node.options[idx], index: idx } : null;
  }

  /** Nombre maximal d'étapes restantes jusqu'à un résultat (protégé contre les cycles). */
  function maxRemaining(id, visiting = new Set()) {
    if (state.depthMemo.has(id)) return state.depthMemo.get(id);
    const node = state.nodes[id];
    if (!node || node.type !== 'question' || visiting.has(id)) return 0;
    visiting.add(id);
    let best = 0;
    for (const o of node.options || []) {
      const t = targetOf(o);
      if (t) best = Math.max(best, maxRemaining(t, visiting));
    }
    visiting.delete(id);
    const value = 1 + best;
    state.depthMemo.set(id, value);
    return value;
  }

  /** Nettoie un chemin issu de l'URL : chaque étape doit découler de la précédente. */
  function sanitizePath(symptom, rawPath) {
    const path = [symptom.start];
    for (let i = 1; i < rawPath.length; i++) {
      const prev = path[path.length - 1];
      if (state.nodes[prev] && state.nodes[prev].type === 'result') break;
      if (!optionLinking(prev, rawPath[i])) break;
      path.push(rawPath[i]);
    }
    return path;
  }

  function diagHash(symptomId, path) {
    return '#/d/' + [symptomId, ...path].map(encodeURIComponent).join('/');
  }

  function parseHash() {
    const raw = (location.hash || '').replace(/^#\/?/, '');
    const parts = raw.split('/').filter(Boolean).map(p => {
      try { return decodeURIComponent(p); } catch { return p; }
    });
    if (parts[0] === 'd' && parts[1]) {
      return { view: 'diag', symptomId: parts[1], path: parts.slice(2) };
    }
    const param = k => { const m = (raw.split('?')[1] || '').match(new RegExp('(?:^|&)' + k + '=([^&]*)')); try { return m ? decodeURIComponent(m[1].replace(/\+/g, ' ')) : ''; } catch { return m[1]; } };
    if (parts[0] && parts[0].split('?')[0] === 'diagnostic') return { view: 'home', q: param('q') };
    if (parts[0] && parts[0].split('?')[0] === 'veille') {
      return { view: 'news', filter: param('f') || 'all', q: param('q') };
    }
    if (parts[0] === 'journal') return { view: 'journal' };
    if (EXTRA_PAGES.includes(parts[0] && parts[0].split('?')[0])) {
      const qs = raw.split('?')[1] || '';
      const params = {};
      for (const kv of qs.split('&').filter(Boolean)) {
        const [k, v = ''] = kv.split('=');
        try { params[k] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch { params[k] = v; }
      }
      return { view: 'page', page: parts[0].split('?')[0], sub: parts.slice(1).map(x => x.split('?')[0]), params };
    }
    if (parts[0] && parts[0].split('?')[0] === 'recommander') {
      return { view: 'reco', params: recoParams(raw.split('?')[1] || '') };
    }
    if (parts[0] === 'editeur') {
      return { view: 'editor', sub: parts.slice(1) };
    }
    if (parts[0] && parts[0].split('?')[0] === 'produits') {
      const qs = raw.split('?')[1] || '';
      const param = (k) => {
        const m = qs.match(new RegExp('(?:^|&)' + k + '=([^&]*)'));
        if (!m) return '';
        try { return decodeURIComponent(m[1].replace(/\+/g, ' ')); } catch { return m[1]; }
      };
      const id = parts[1] ? parts[1].split('?')[0] : null;
      return { view: 'products', productId: id, query: param('q'), group: param('rayon'), brand: param('marque'), type: param('type'), traits: param('c').split(',').filter(Boolean), min: Number(param('min')) || 0 };
    }
    return { view: 'hub' };
  }

  function navigate(hash, { replace = false } = {}) {
    if (replace) {
      history.replaceState(null, '', hash);
      onRoute();
    } else if (location.hash === hash) {
      onRoute();
    } else {
      location.hash = hash;
    }
  }

  /* ---------------------------------------------------------------------
     Routage
     --------------------------------------------------------------------- */
  function trackNav() {
    const hash = location.hash || '#/';
    const st = state.navStack;
    if (st[st.length - 1] === hash) return;
    if (st[st.length - 2] === hash) st.pop();
    else st.push(hash);
  }

  /** Revient à `hash` : via l'historique du navigateur si c'est l'entrée précédente. */
  function navigateBack(hash) {
    const st = state.navStack;
    if (st.length >= 2 && st[st.length - 2] === hash) history.back();
    else navigate(hash);
  }

  /** Pages secondaires (portfolio, outils, formation…) : pages.js, chargé à la demande. */
  const EXTRA_PAGES = ['projets', 'modeles', 'projet', 'visite', 'outils', 'formation', 'comparer', 'demos'];
  const loadPages = () => loadScript('pages.js', 'DIAGSAV_PAGES'), loadModeles = () => loadScript('modeles.js', 'DIAGSAV_MODELES'), loadCablage = () => loadScript('cablage.js', 'DIAGSAV_CABLAGE');
  /** Onglet Projets : moteur (contrôles) puis interface. */
  const loadProjets = () => loadScript('projets-engine.js', 'DIAGSAV_PROJETS_ENGINE').then(() => loadScript('fichiers.js', 'DIAGSAV_FICHIERS')).then(() => loadScript('projets.js', 'DIAGSAV_PROJETS'));

  /* Une page ouverte par un lien commence en haut ; le retour arrière garde sa position. */
  let versHaut = false, pageVue = '';
  document.addEventListener('click', e => { if (e.target.closest && e.target.closest('a[href^="#/"]')) versHaut = true; }, true);
  function onRoute() {
    onRouteInner();
    const page = location.hash.split('?')[0];
    if (versHaut && page !== pageVue) window.scrollTo(0, 0);
    versHaut = false; pageVue = page;
    // visite guidée en cours : la barre de guidage suit la navigation
    let tour = null;
    try { tour = sessionStorage.getItem('diagsav.tour'); } catch { /* stockage indisponible */ }
    if (tour || window.DIAGSAV_PAGES) loadPages().then(P => P.updateTour && P.updateTour()).catch(() => {});
  }

  function renderPage(route) {
    showView('page');
    const root = $('#page-root');
    (route.page === 'projets' ? loadProjets() : route.page === 'modeles' ? loadModeles() : loadPages())
      .then(P => P.render(route, root))
      .catch(err => {
        console.error('[DIAG·SAV] page « ' + route.page + ' » :', err);
        root.replaceChildren(h('div', { class: 'panel' }, h('h1', null, 'Page indisponible'),
          h('p', null, 'Le module n\'a pas pu être chargé. ', h('code', null, err.message)),
          h('a', { class: 'btn btn--ghost', href: '#/' }, '← Accueil')));
      });
  }

  function onRouteInner() {
    if (!state.data) return;
    const route = parseHash();

    setActiveTab({ hub: 'home', home: 'outils', diag: 'outils', journal: 'outils', editor: 'outils', reco: 'projets', news: 'news', products: 'produits' }[route.view] || ({ projets: 'projets', modeles: 'projets', outils: 'outils', comparer: 'outils', formation: 'outils', demos: 'outils' }[route.page] || null));
    if (route.view === 'hub') {
      trackNav();
      renderHub();
      return;
    }
    if (route.view === 'news') {
      trackNav();
      renderNews(route);
      return;
    }
    if (route.view === 'page') {
      trackNav();
      renderPage(route);
      return;
    }
    if (route.view === 'journal') {
      trackNav();
      renderJournalPage();
      return;
    }
    if (route.view === 'reco') {
      trackNav();
      renderReco(route);
      return;
    }
    if (route.view === 'editor') {
      trackNav();
      renderEditor(route);
      return;
    }
    if (route.view === 'products') {
      trackNav();
      renderProducts(route);
      return;
    }
    if (route.view === 'diag') {
      const symptom = state.symptoms.get(route.symptomId);
      if (!symptom || !state.nodes[symptom.start]) {
        toast('Symptôme introuvable');
        navigate('#/diagnostic', { replace: true });
        return;
      }
      const path = sanitizePath(symptom, route.path.length ? route.path : [symptom.start]);
      const canonical = diagHash(symptom.id, path);
      if (canonical !== location.hash) {
        history.replaceState(null, '', canonical);
      }
      trackNav();
      renderDiag(symptom, path);
    } else {
      trackNav();
      if (route.q) { state.query = route.q; state.filter = 'all'; }
      renderHome();
    }
  }

  function setActiveTab(tab) {
    for (const a of document.querySelectorAll('.nav__link')) {
      if (a.dataset.tab === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    }
  }

  /* ---------------------------------------------------------------------
     Thème d'affichage : Sombre (défaut), Clair à fort contraste, ou Système.
     Choix mémorisé sur l'appareil ; appliqué dès le <head> (index.html).
     --------------------------------------------------------------------- */
  const THEME_KEY = 'diagsav.theme';
  const themeChoice = () => { try { return localStorage.getItem(THEME_KEY) || 'dark'; } catch { return 'dark'; } };
  const systemLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  function applyTheme() {
    const choice = themeChoice();
    const effective = choice === 'system' ? (systemLight && systemLight.matches ? 'light' : 'dark') : choice;
    document.documentElement.setAttribute('data-theme', effective === 'light' ? 'light' : 'dark');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', effective === 'light' ? '#ffffff' : '#0c1114');
    for (const b of document.querySelectorAll('[data-theme-choice]')) b.setAttribute('aria-pressed', String(b.dataset.themeChoice === choice));
  }
  function initTheme() {
    for (const b of document.querySelectorAll('[data-theme-choice]')) {
      b.addEventListener('click', () => {
        try { localStorage.setItem(THEME_KEY, b.dataset.themeChoice); } catch { /* stockage indisponible : choix pour cette page seulement */ }
        applyTheme();
        toast('Thème : ' + b.textContent.toLowerCase());
      });
    }
    if (systemLight) {
      const onChange = () => { if (themeChoice() === 'system') applyTheme(); };
      if (systemLight.addEventListener) systemLight.addEventListener('change', onChange); else systemLight.addListener(onChange);
    }
    applyTheme();
  }

  /* ---------------------------------------------------------------------
     Animations : fondu entre les pages (View Transitions) et apparition
     des cartes. Rien si le système demande de réduire les animations.
     --------------------------------------------------------------------- */
  const motionOk = () => !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const canTransition = () => typeof document.startViewTransition === 'function' && motionOk();
  if (canTransition()) document.documentElement.classList.add('has-vt');

  /** Clé de « page » : on n'anime pas une saisie de recherche ni une étape de diagnostic (déjà animée). */
  function pageKey() {
    const r = parseHash();
    if (r.view === 'products') return 'products:' + (r.productId || '');
    if (r.view === 'reco') return 'reco:' + JSON.stringify(r.params || {});
    if (r.view === 'editor') return 'editor:' + (r.sub || []).join('/');
    if (r.view === 'page') return 'page:' + r.page + '/' + (r.sub || []).join('/');
    return r.view;
  }

  function routeWithTransition() {
    const key = pageKey();
    const changed = key !== state.pageKey;
    state.pageKey = key;
    if (!changed || !state.data || !canTransition()) { onRoute(); return; }
    try {
      if (state.vt) { try { state.vt.skipTransition(); } catch { /* déjà terminée */ } }
      const vt = document.startViewTransition(() => { onRoute(); });
      state.vt = vt;
      // une navigation rapide interrompt la transition précédente : ce n'est pas une erreur
      for (const pr of [vt.ready, vt.finished, vt.updateCallbackDone]) if (pr) pr.catch(() => {});
      vt.finished.then(() => { if (state.vt === vt) state.vt = null; }, () => {});
    } catch { onRoute(); }
  }

  const RISE = '.hcard, .card, .news, .crow, .option, .presults > li';
  /** Fait apparaître en cascade les cartes de la vue qu'on vient d'ouvrir. */
  function riseIn(view) {
    if (!motionOk() || !view) return;
    requestAnimationFrame(() => {
      const items = [...view.querySelectorAll(RISE)].slice(0, 14);
      items.forEach((el, i) => {
        el.style.setProperty('--i', String(i));
        el.classList.remove('rise');
        void el.offsetWidth;            // relance l'animation
        el.classList.add('rise');
        el.addEventListener('animationend', () => el.classList.remove('rise'), { once: true });
      });
    });
  }

  function showView(name) {
    const entering = name !== state.currentView;
    state.currentView = name;
    if (entering) riseIn($('#view-' + name));
    for (const v of ['loading', 'error', 'hub', 'home', 'diag', 'products', 'editor', 'reco', 'news', 'journal', 'page']) {
      const el = $('#view-' + v);
      if (el) el.hidden = v !== name;
    }
    document.body.classList.toggle('is-home', name === 'hub');
  }

  /* ---------------------------------------------------------------------
     Fil d'Ariane
     --------------------------------------------------------------------- */
  function renderCrumbs(items) {
    const ol = $('#crumbs');
    ol.replaceChildren();
    items.forEach((item, i) => {
      const last = i === items.length - 1;
      const li = h('li', { class: 'crumbs__item', 'aria-current': last ? 'page' : null });
      if (last) {
        li.append(h('span', { class: 'crumbs__current', title: item.title || item.label }, item.label));
      } else if (item.href) {
        li.append(h('a', { class: 'crumbs__link', href: item.href, title: item.title || item.label }, item.label));
      }
      ol.append(li);
    });
    // garde l'élément courant visible sur mobile
    ol.scrollLeft = ol.scrollWidth;
  }

  /* ---------------------------------------------------------------------
     Accueil
     --------------------------------------------------------------------- */
  function search(query, filter) {
    const tokens = tokenize(query);
    const phrase = normalize(query);
    const results = [];
    state.searchHints = new Map();

    for (const entry of state.searchIndex) {
      if (filter !== 'all' && entry.symptom.category !== filter) continue;
      if (!tokens.length) { results.push({ entry, score: 0 }); continue; }

      let score = 0;
      let allMatch = true;
      for (const t of tokens) {
        let s = 0;
        if (entry.title.includes(t)) s += 3;
        if (entry.keywords.some(k => k.includes(t))) s += 2;
        if (entry.summary.includes(t)) s += 1;
        if (entry.category.includes(t)) s += 1;
        if (entry.products.some(pr => pr.text.includes(t))) s += 2;
        if (!s && t.length >= 4 && entry.words.some(w => closeEnough(t, w))) s += 1;   // faute de frappe
        if (!s) { allMatch = false; break; }
        score += s;
      }
      if (!allMatch) continue;
      if (phrase.length > 2 && (entry.title.includes(phrase) || entry.keywords.some(k => k.includes(phrase)))) score += 6;
      // produit le plus pertinent pour ce symptôme (tous les mots trouvés dans sa fiche)
      const hit = entry.products.find(pr => tokens.every(t => pr.text.includes(t)));
      if (hit) {
        state.searchHints.set(entry.symptom.id, hit.id);
        // le premier symptôme listé dans la famille du produit est considéré comme le principal
        const fam = state.families.get(state.products.get(hit.id).family);
        const rank = fam ? (fam.symptoms || []).indexOf(entry.symptom.id) : -1;
        score += 4 + (rank === 0 ? 4 : rank > 0 ? Math.max(0, 3 - rank) : 0);
      }
      results.push({ entry, score });
    }
    results.sort((a, b) => b.score - a.score || a.entry.order - b.entry.order);
    return results.map(r => r.entry.symptom);
  }

  /** Vrai si a et b ne diffèrent que d'une faute (deux pour les mots longs) : lettre en trop, en moins, remplacée ou inversée. */
  function closeEnough(a, b) {
    const max = a.length >= 7 ? 2 : 1;
    if (Math.abs(a.length - b.length) > max) return false;
    // le début d'un mot plus long compte aussi (« alimenta » → « alimentation »)
    if (b.length > a.length) b = b.slice(0, a.length + max);
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      for (let j = 1; j <= b.length; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + cost);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
      }
    }
    let best = Infinity;
    for (let j = Math.max(0, a.length - max); j <= b.length; j++) best = Math.min(best, d[a.length][j]);
    return best <= max;
  }

  function renderFilters() {
    const wrap = $('#filters');
    wrap.replaceChildren();
    const make = (id, label) => h('button', {
      type: 'button',
      class: 'ftext',
      'aria-pressed': String(state.filter === id),
      dataset: { filter: id },
      onclick: () => { state.filter = id; renderHome(); }
    }, label, h('span', { class: 'ftext__n', dataset: { countFor: id } }));

    wrap.append(make('all', 'Tous'));
    for (const c of state.categories.values()) wrap.append(make(c.id, c.label));
  }

  function updateFilterCounts() {
    const base = search(state.query, 'all');
    for (const btn of document.querySelectorAll('#filters .ftext')) {
      const id = btn.dataset.filter;
      btn.setAttribute('aria-pressed', String(state.filter === id));
      const n = id === 'all' ? base.length : base.filter(s => s.category === id).length;
      const counter = btn.querySelector('.ftext__n');
      if (counter) counter.textContent = n;
      btn.hidden = id !== 'all' && n === 0 && state.filter !== id;
    }
  }

  function renderGrid() {
    const list = search(state.query, state.filter);
    const grid = $('#symptom-grid');
    grid.replaceChildren(...list.map((s, i) => symptomCard(s, i)));
    $('#empty-state').hidden = list.length > 0;
    $('#result-count').textContent = list.length + ' / ' + state.symptoms.size;
    updateFilterCounts();
  }

  function symptomCard(s, index = 0) {
    const cat = categoryOf(s);
    const hintId = state.searchHints.get(s.id);
    const hint = hintId && state.products.get(hintId);
    return h('li', null,
      h('a', {
        class: 'card card--ligne', href: diagHash(s.id, [s.start]),
        onclick: () => { state.focusProduct = hintId || null; }
      },
        h('span', { class: 'card__ico', 'aria-hidden': 'true' }, icon(cat.icon)),
        h('h3', { class: 'card__title' }, s.title),
        s.summary ? h('p', { class: 'card__summary' }, s.summary) : null,
        hint ? h('p', { class: 'card__gear' }, h('strong', null, productLabel(hint)), ' · ' + productSourceLabel(hint))
             : null
      )
    );
  }

  function renderRecents() {
    const list = store.read();
    const section = $('#recents');
    const ul = $('#recents-list');
    section.hidden = list.length === 0;
    ul.replaceChildren(...list.map(e => {
      const sev = SEVERITY_ORDER.includes(e.severity) ? e.severity : 'low';
      return h('li', null,
        h('a', { class: 'recent', href: e.hash },
          h('span', { class: 'badge badge--' + sev }, severityInfo(sev).label),
          h('span', null,
            h('span', { class: 'recent__title' }, e.resultTitle || '—'),
            h('span', { class: 'recent__sub' }, e.symptomTitle || '')
          ),
          h('span', { class: 'recent__time' }, formatTime(e.ts))
        )
      );
    }));
  }

  function formatTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const today = new Date();
    const sameDay = d.toDateString() === today.toDateString();
    return sameDay
      ? d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('fr-FR', { day: '2-digit', month: '2-digit' });
  }

  function renderHome() {
    showView('home');
    state.focusProduct = null;
    renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Outils', href: '#/outils' }, { label: 'Diagnostic' }]);
    const input = $('#search-input');
    if (input.value !== state.query) input.value = state.query;
    renderGrid();
    renderRecents();
    renderQuickLinks();
    state.lastRenderedHash = null;
    setActiveTab('outils');
  }

  /* ---------------------------------------------------------------------
     Accueil (hub) : recherche globale + cartes de sections
     --------------------------------------------------------------------- */
  function renderHub() {
    showView('hub');
    renderCrumbs([{ label: 'Accueil' }]);
    state.lastRenderedHash = null;
    loadProjets().then(async P => { const list = await P.recent(3);
      $('#hub-new').replaceChildren(P.nouveau()); planSalle();
      $('#hub-projects').hidden = !list.length; $('#hub-projects-list').replaceChildren(...list); }).catch(err => console.error('[DIAG·SAV] projets :', err));
    renderRefs();
    loadModeles().then(M => M.cartes()).then(l => { $('#hub-models-list').replaceChildren(...l); $('#hub-models').hidden = false; }).catch(err => console.error('[DIAG·SAV] modèles :', err));
  }

  /** Le plan suit le choix « nouvelle salle » ou « déjà équipée », et se redessine. */
  function planSalle() {
    const plan = $('#hub-plan'), play = v => { plan.dataset.salle = v || 'nouvelle'; plan.classList.remove('is-on'); void plan.getBoundingClientRect(); plan.classList.add('is-on'); };
    const form = $('#hub-new form');
    form.addEventListener('change', e => { if (e.target.name === 'salle') play(e.target.value); });
    play(new FormData(form).get('salle'));
  }
  $('#hub-projects-del').addEventListener('click', async () => { if (await window.DIAGSAV_PROJETS.supprimerProjets()) { await renderHub(); $('#hub-title').focus({ preventScroll: true }); } });
  /** Taille du catalogue : produits et marques. */
  function renderRefs() {
    const box = $('#hub-refs'), all = [...state.products.values()], n = all.length;
    box.hidden = !n; if (!n) return;
    box.replaceChildren(h('h2', { class: 'refs__h', id: 'hub-refs-title' }, h('span', null, h('strong', null, String(n)), ' produits '), h('span', null, h('strong', null, String(new Set(all.map(p => p.brand)).size)), ' marques')), h('nav', { class: 'refs__t', 'aria-label': 'Types de produits' }, [['ecran', 'Écrans'], ['projecteur', 'Vidéoprojecteurs'], ['visio', 'Visioconférence'], ['camera', 'Caméras'], ['micros', 'Micros'], ['enceintes', 'Enceintes'], ['switch', 'Réseau']].map(([id, l]) => h('a', { href: '#/produits?type=' + id, title: l, 'aria-label': l }, tile(ICONE[id])))), h('a', { class: 'btn', href: '#/produits' }, 'Ouvrir le catalogue'));
  }

  const newsSearch = (items, q) => { const toks = tokenize(q); return toks.length ? items.filter(it => { const t = normalize([it.title, it.summary, it.action].join(' ')); return toks.every(k => t.includes(k)); }) : items; };
  let gTimer = null, gSeq = 0;
  async function runGlobalSearch(query) {
    const box = $('#gsearch-results');
    const q = query.trim();
    const seq = ++gSeq;
    if (!q) { box.replaceChildren(); box.hidden = true; return; }
    const groups = [];
    // symptômes (déjà en mémoire)
    const sym = search(q, 'all');
    if (sym.length) groups.push({ title: 'Diagnostic', n: sym.length, href: '#/diagnostic?q=' + encodeURIComponent(q), items: sym.slice(0, 3).map(s => ({ href: diagHash(s.id, [s.start]), label: s.title, sub: categoryOf(s).label, pid: state.searchHints.get(s.id) })) });
    // produits (catalogue chargé à la demande)
    try {
      await loadCatalogue();
      const pr = productSearch(q);
      if (pr.results.length && !pr.partial) groups.push({ title: 'Produits', n: pr.results.length, href: '#/produits?q=' + encodeURIComponent(q), items: pr.results.slice(0, 3).map(r => ({ href: '#/produits/' + encodeURIComponent(r.entry.id), label: productLabel(r.entry.pr), sub: r.entry.pr.type + ' · ' + productSourceLabel(r.entry.pr) })) });
    } catch { /* catalogue indisponible : on ignore */ }
    // veille
    try {
      const news = state.preview && state.previewNews ? state.previewNews : await loadJson('data/news.json');
      const hits = newsSearch(news.items || [], q);
      if (hits.length) groups.push({ title: 'Veille', n: hits.length, href: '#/veille?q=' + encodeURIComponent(q), items: hits.slice(0, 3).map(it => ({ href: '#/veille?q=' + encodeURIComponent(it.title), label: it.title, sub: fmtDate(it.date) })) });
    } catch { /* veille indisponible : on ignore */ }
    if (seq !== gSeq) return;   // une recherche plus récente est en cours
    const all = groups.flatMap(g => g.items);
    state.gFirst = all[0] ? all[0].href : null;
    box.hidden = false;
    if (!groups.length) {
      box.replaceChildren(h('p', { class: 'gresults__none' }, 'Aucun résultat pour « ' + q + ' ».'));
      return;
    }
    box.replaceChildren(...groups.map(g => h('section', { class: 'gresults__group' },
      h('h2', { class: 'gresults__head' }, h('a', { class: 'gresults__cat', href: g.href }, h('span', { class: 'gresults__title' }, g.title), h('span', { class: 'gresults__all' }, g.n > 1 ? 'Voir les ' + g.n : 'Voir', h('span', { 'aria-hidden': 'true' }, ' →')))),
      h('ul', { class: 'gresults__list' }, g.items.map(it => h('li', null,
        h('a', { class: 'gresults__item', href: it.href, onclick: () => { state.focusProduct = it.pid || null; } },
          h('span', { class: 'gresults__label' }, it.label),
          it.sub ? h('span', { class: 'gresults__sub' }, it.sub) : null)))))));
  }

  /* ---------------------------------------------------------------------
     Diagnostic
     --------------------------------------------------------------------- */
  function renderDiag(rootSymptom, path) {
    showView('diag');

    // le produit mis en avant ne vaut que pour les symptômes de sa famille
    if (state.focusProduct) {
      const fp = state.products.get(state.focusProduct);
      const fam = fp && state.families.get(fp.family);
      if (!fam || !(fam.symptoms || []).includes(rootSymptom.id)) state.focusProduct = null;
    }

    const currentId = path[path.length - 1];
    const current = state.nodes[currentId];
    const isResult = current.type === 'result';
    const hashNow = diagHash(rootSymptom.id, path);
    const isNewStep = state.lastRenderedHash !== hashNow;
    state.lastRenderedHash = hashNow;

    // Reconstitution du parcours : réponses données et éventuelles bascules de symptôme
    const steps = [];
    let active = rootSymptom;
    for (let i = 0; i < path.length - 1; i++) {
      const link = optionLinking(path[i], path[i + 1]);
      const jump = link && link.option.symptom ? state.symptoms.get(link.option.symptom) : null;
      steps.push({ index: i, node: state.nodes[path[i]], option: link && link.option, jump, symptomBefore: active });
      if (jump) active = jump;
    }

    // En-tête
    const cat = categoryOf(active);
    $('#diag-category').textContent = cat.label +
      (active !== rootSymptom ? ' · depuis « ' + rootSymptom.title + ' »' : '');
    $('#diag-symptom').textContent = active.title;
    renderGear(active);

    // Fil d'Ariane
    const crumbs = [{ label: 'Accueil', href: '#/' }, { label: 'Outils', href: '#/outils' }, { label: 'Diagnostic', href: '#/diagnostic' }];
    path.forEach((id, i) => {
      const node = state.nodes[id];
      const prevStep = steps[i - 1];
      let label;
      if (i === 0) label = rootSymptom.title;
      else if (prevStep && prevStep.jump) label = prevStep.jump.title;
      else if (node.type === 'result') label = 'Résultat';
      else label = 'Étape ' + (i + 1);
      crumbs.push({
        label: truncate(label, 32),
        title: node.type === 'result' ? node.title : node.text,
        href: diagHash(rootSymptom.id, path.slice(0, i + 1))
      });
    });
    renderCrumbs(crumbs);

    renderProgress(path, current);
    renderJournal(rootSymptom, path, steps, current);
    renderNotes(rootSymptom);

    // Scène
    const stage = $('#diag-stage');
    stage.replaceChildren(isResult
      ? renderResult(current, rootSymptom, active, steps)
      : renderQuestion(current, rootSymptom, path));
    if (isNewStep) {
      stage.classList.remove('is-entering');
      void stage.offsetWidth;
      stage.classList.add('is-entering');
      const heading = stage.querySelector('[data-focus]');
      if (heading) heading.focus({ preventScroll: true });
      if (window.scrollY > 120) window.scrollTo({ top: 0, behavior: 'smooth' });
    }

    $('#btn-back').disabled = false;

    if (isResult && !state.preview) {
      recordRecent({
        hash: hashNow,
        symptomTitle: rootSymptom.title + (active !== rootSymptom ? ' → ' + active.title : ''),
        resultTitle: current.title,
        severity: current.severity,
        ts: Date.now()
      });
    }
  }

  /** Liste « Matériel couvert » du symptôme actif, regroupée par marque. */
  function renderGear(symptom) {
    const ids = state.productsBySymptom.get(symptom.id) || [];
    const box = $('#gear');
    const focus = state.focusProduct && state.products.get(state.focusProduct);
    const chip = $('#focus-product');
    chip.hidden = !focus;
    if (focus) chip.replaceChildren('Matériel : ', h('strong', null, productLabel(focus)), ' · ' + productSourceLabel(focus));

    box.hidden = ids.length === 0;
    if (!ids.length) return;
    $('#gear-count').textContent = String(ids.length);
    const byBrand = new Map();
    for (const pid of ids) {
      const pr = state.products.get(pid);
      if (!byBrand.has(pr.brand)) byBrand.set(pr.brand, []);
      byBrand.get(pr.brand).push({ pid, pr });
    }
    const brands = [...byBrand.keys()].sort((a, b) => a.localeCompare(b, 'fr'));
    $('#gear-list').replaceChildren(...brands.map(brand => h('li', { class: 'gear__brand' },
      h('span', { class: 'gear__name' }, brand),
      h('ul', { class: 'gear__models' }, byBrand.get(brand).map(({ pid, pr }) =>
        h('li', null, h('a', { class: 'gear__model' + (pid === state.focusProduct ? ' is-focus' : ''), href: '#/produits/' + encodeURIComponent(pid),
          title: pr.type + (pr.ref ? ' · réf. ' + pr.ref : '') + ' — voir la fiche' },
          pr.model, h('span', { class: 'gear__page' }, pr.page ? ' p. ' + pr.page : '')))
      ))
    )));
  }

  function renderProgress(path, current) {
    const done = path.length - 1;
    const remaining = current.type === 'result' ? 0 : maxRemaining(path[path.length - 1]) - 1;
    const total = path.length + remaining;
    const track = $('#progress-track');
    const segs = [];
    for (let i = 0; i < total; i++) {
      let cls = 'progress__seg';
      if (i < done) cls += ' is-done';
      else if (i === done) cls += current.type === 'result' ? ' is-result-' + current.severity : ' is-current';
      segs.push(h('span', { class: cls }));
    }
    track.replaceChildren(...segs);

    const pct = Math.round((path.length / total) * 100);
    const bar = $('#progress');
    bar.setAttribute('aria-valuenow', String(pct));
    bar.setAttribute('aria-valuetext', current.type === 'result'
      ? 'Diagnostic terminé'
      : 'Étape ' + path.length + ' sur ' + total + ' au plus');

    $('#progress-step').textContent = current.type === 'result'
      ? 'Résultat · ' + done + ' réponse' + (done > 1 ? 's' : '')
      : 'Étape ' + path.length + '/' + total;
    $('#progress-remaining').textContent = current.type === 'result'
      ? ''
      : remaining === 0 ? 'Dernière question' : 'au plus ' + remaining + ' restante' + (remaining > 1 ? 's' : '');
  }

  function renderNotes(rootSymptom) {
    const input = $('#notes-input');
    if (state.notesSymptom !== rootSymptom.id || document.activeElement !== input) {
      input.value = notes.get(rootSymptom.id);
    }
    state.notesSymptom = rootSymptom.id;
    $('#notes-state').textContent = input.value.trim() ? 'enregistrées' : '';
  }

  function renderJournal(rootSymptom, path, steps, current) {
    const list = $('#journal-list');
    const items = steps.map(step => h('li', null,
      h('button', {
        type: 'button',
        class: 'jentry' + (step.jump ? ' jentry--jump' : ''),
        title: 'Revenir à cette question',
        onclick: () => navigate(diagHash(rootSymptom.id, path.slice(0, step.index + 1)))
      },
        h('span', { class: 'jentry__q' }, (step.index + 1) + '. ' + step.node.text),
        h('span', { class: 'jentry__a' }, step.option ? step.option.label : '?'),
        step.jump ? h('span', { class: 'jentry__q' }, '↪ Bascule vers « ' + step.jump.title + ' »') : null
      )
    ));
    if (current.type === 'result') {
      items.push(h('li', null,
        h('div', { class: 'jentry jentry--result', style: '--sev-color: var(--sev-' + current.severity + ')' },
          h('span', { class: 'jentry__q' }, 'Résultat · gravité ' + severityInfo(current.severity).label.toLowerCase()),
          h('span', { class: 'jentry__a' }, current.title)
        )
      ));
    }
    list.replaceChildren(...items);
    $('#journal-empty').hidden = items.length > 0;
    $('#journal').hidden = !items.length;   // rien à relire à la première question
    $('#journal-count').textContent = String(steps.length).padStart(2, '0');
    list.scrollTop = list.scrollHeight;
  }

  function renderQuestion(node, rootSymptom, path) {
    const options = (node.options || []).map((opt, i) => {
      const jumpTarget = opt.symptom ? state.symptoms.get(opt.symptom) : null;
      return h('li', null,
        h('button', {
          type: 'button',
          class: 'option',
          dataset: { index: String(i) },
          onclick: () => choose(rootSymptom, path, i)
        },
          h('span', { class: 'option__key', 'aria-hidden': 'true' }, String(i + 1)),
          h('span', null,
            opt.label,
            jumpTarget ? h('span', { class: 'option__jump' }, '↪ Diagnostic « ' + jumpTarget.title + ' »') : null
          ),
          h('span', { class: 'option__arrow', 'aria-hidden': 'true' }, '→')
        )
      );
    });

    return h('article', { class: 'panel question' },
      h('header', { class: 'panel__head' },
        h('span', { class: 'panel__tag' }, 'Q' + String(path.length).padStart(2, '0')),
        h('span', null, 'Question')
      ),
      h('div', { class: 'panel__body' },
        h('h2', { class: 'question__text', tabindex: '-1', 'data-focus': true }, node.text),
        draftBadge(node.status),
        node.help ? h('p', { class: 'question__help' }, node.help) : null,
        renderImages(node),
        productChips(node.products),
        h('ul', { class: 'options', role: 'list' }, options)
      )
    );
  }

  /** Photos / schémas d'une étape : chargement différé, agrandissement au toucher. */
  function renderImages(node) {
    const list = (node.images || []).filter(img => img && isLocalImage(img.src));
    if (!list.length) return null;
    return h('div', { class: 'figs' + (list.length > 1 ? ' figs--multi' : '') }, list.map(img => {
      const url = new URL(img.src, SCRIPT_URL).href;
      const pic = h('img', { src: url, alt: img.alt || '', loading: 'lazy', decoding: 'async',
        width: img.width ? String(img.width) : null, height: img.height ? String(img.height) : null });
      const fig = h('figure', { class: 'fig' },
        h('button', { type: 'button', class: 'fig__btn', 'aria-label': 'Agrandir : ' + (img.alt || 'image'), onclick: () => openLightbox(url, img) }, pic),
        img.caption ? h('figcaption', { class: 'fig__cap' }, img.caption) : null);
      pic.addEventListener('error', () => {
        fig.replaceChildren(h('div', { class: 'fig__missing' },
          h('strong', null, 'Image indisponible'), ' — ' + (img.alt || img.src),
          h('span', { class: 'fig__path' }, img.src + (navigator.onLine ? ' (pas encore publiée ?)' : ' (hors ligne, jamais consultée)'))));
      }, { once: true });
      return fig;
    }));
  }

  let lightboxReturn = null;
  function openLightbox(url, img) {
    const box = $('#lightbox');
    lightboxReturn = document.activeElement;
    $('#lightbox-img').src = url;
    $('#lightbox-img').alt = img.alt || '';
    $('#lightbox-cap').textContent = img.caption || img.alt || '';
    box.hidden = false;
    document.body.classList.add('has-lightbox');
    $('#lightbox-close').focus();
  }
  function closeLightbox() {
    const box = $('#lightbox');
    if (box.hidden) return false;
    box.hidden = true;
    document.body.classList.remove('has-lightbox');
    $('#lightbox-img').removeAttribute('src');
    if (lightboxReturn && lightboxReturn.focus) lightboxReturn.focus();
    return true;
  }

  /** Télécharge d'avance tout ce qui sert hors ligne (le service worker le met en cache). */
  async function prepareOffline() {
    if (!('serviceWorker' in navigator) || !navigator.serviceWorker.controller) {
      toast('Mode hors ligne pas encore actif : rechargez la page une fois, puis réessayez');
      return;
    }
    const urls = new Set(['data/decisions.json', 'data/catalogue.json', 'pdf.js', 'editor.js']);
    for (const n of Object.values(state.nodes)) for (const img of n.images || []) if (img && isLocalImage(img.src)) urls.add(img.src);
    let ok = 0, fail = 0;
    toast('Préparation du hors-ligne…');
    await Promise.all([...urls].map(u => fetch(new URL(u, SCRIPT_URL).href).then(r => { if (r.ok) ok++; else fail++; }).catch(() => { fail++; })));
    toast(fail ? '⚠ ' + ok + ' éléments prêts, ' + fail + ' indisponibles' : '✓ ' + ok + ' éléments prêts pour le hors-ligne');
  }

  function draftBadge(status) {
    return status === 'draft'
      ? h('span', { class: 'badge badge--draft', title: 'Procédure rédigée sans notice constructeur : à faire relire par un technicien.' }, 'À valider')
      : null;
  }

  function productChips(ids) {
    const list = (ids || []).filter(pid => state.products.has(pid)).map(pid => Object.assign({ id: pid }, state.products.get(pid)));
    if (!list.length) return null;
    return h('p', { class: 'node-products' }, 'Matériel : ',
      list.map((pr, i) => [i ? ', ' : '', h('a', { class: 'node-products__link', href: '#/produits/' + encodeURIComponent(pr.id), title: productSourceLabel(pr) + ' — voir la fiche' }, productLabel(pr))]));
  }

  function renderBrandSteps(node) {
    const list = node.brandSteps || [];
    if (!list.length) return null;
    const focus = state.focusProduct && state.products.get(state.focusProduct);
    return [
      h('h3', { class: 'block-title' }, 'Selon le matériel'),
      h('div', { class: 'brandsteps' }, list.map(b => {
        const prods = (b.products || []).map(pid => state.products.get(pid)).filter(Boolean);
        const isFocus = focus && ((b.products || []).includes(state.focusProduct) || b.brand.includes(focus.brand));
        return h('details', { class: 'brandstep', open: isFocus || list.length === 1 },
          h('summary', { class: 'brandstep__head' },
            h('span', { class: 'brandstep__brand' }, b.brand),
            draftBadge(b.status),
            prods.length ? h('span', { class: 'brandstep__models' }, prods.map(p => p.model).join(', ')) : null
          ),
          h('ul', { class: 'brandstep__actions' }, (b.actions || []).map(a => h('li', null, a))),
          prods.length ? h('p', { class: 'brandstep__src' }, 'Fiches : ', (b.products || []).filter(pid => state.products.has(pid)).map((pid, i) => {
            const p = state.products.get(pid);
            return [i ? ' · ' : '', h('a', { href: '#/produits/' + encodeURIComponent(pid) }, productLabel(p) + (p.page ? ' (p. ' + p.page + ')' : ''))];
          })) : null
        );
      }))
    ];
  }

  function renderResult(node, rootSymptom, active, steps) {
    const sev = SEVERITY_ORDER.includes(node.severity) ? node.severity : 'moderate';
    const info = severityInfo(sev);

    const actions = (node.actions || []).map((text, i) => {
      const id = 'act-' + i;
      const input = h('input', { type: 'checkbox', id });
      const li = h('li', null,
        h('label', { class: 'action', for: id }, input, h('span', { class: 'action__box', 'aria-hidden': 'true' }), h('span', { class: 'action__text' }, text))
      );
      input.addEventListener('change', () => li.firstChild.classList.toggle('is-done', input.checked));
      return li;
    });

    const related = (node.related || [])
      .map(id => state.symptoms.get(id))
      .filter(Boolean)
      .map(s => h('a', { class: 'chip', href: diagHash(s.id, [s.start]) }, icon(categoryOf(s).icon), s.title));

    return h('article', { class: 'panel result result--' + sev },
      h('header', { class: 'panel__head' },
        h('span', { class: 'panel__tag' }, 'Résultat'),
        h('span', null, 'Recommandation')
      ),
      h('div', { class: 'panel__body' },
        h('div', { class: 'result__head' },
          h('span', { class: 'badge badge--' + sev }, 'Gravité · ' + info.label),
          draftBadge(node.status)
        ),
        h('h2', { class: 'result__title', tabindex: '-1', 'data-focus': true }, node.title),
        node.summary ? h('p', { class: 'result__summary' }, node.summary) : null,
        renderImages(node),
        info.description ? h('p', { class: 'result__sevdesc' }, info.description) : null,

        productChips(node.products),
        h('h3', { class: 'block-title' }, 'Actions recommandées'),
        h('ol', { class: 'actions' }, actions),

        renderBrandSteps(node),

        node.warning ? h('p', { class: 'callout callout--warn' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }, '⚠'), h('span', null, h('strong', null, 'Attention : '), node.warning)) : null,
        node.escalate ? h('p', { class: 'callout callout--escalate' }, h('span', { class: 'callout__icon', 'aria-hidden': 'true' }, '⇪'), h('span', null, h('strong', null, 'Escalade : '), node.escalate)) : null,

        related.length ? h('h3', { class: 'block-title' }, 'Diagnostics liés') : null,
        related.length ? h('div', { class: 'related' }, related) : null,

        renderOutcome(node, rootSymptom, active),

        h('div', { class: 'result__footer' },
          h('button', { type: 'button', class: 'btn btn--success', onclick: () => copyReport(node, rootSymptom, active, steps) }, 'Copier le rapport'),
          h('button', { type: 'button', class: 'btn', onclick: () => exportPdf(node, rootSymptom, active, steps) }, 'Télécharger le PDF'),
          h('button', { type: 'button', class: 'btn', onclick: () => window.print() }, 'Imprimer'),
          h('a', { class: 'btn btn--primary', href: '#/diagnostic' }, 'Nouveau diagnostic')
        )
      )
    );
  }

  /* ---------------------------------------------------------------------
     Journal des diagnostics : sur cet appareil uniquement, rien n'est envoyé.
     Le technicien indique « Résolu » ou « Pas résolu » ; le responsable SAV
     regroupe les fichiers exportés pour repérer les procédures qui échouent.
     --------------------------------------------------------------------- */
  const LOG_KEY = 'diagsav.journal.v1';
  const LOG_MAX = 500;
  const LOG_MAX_AGE = 180 * 24 * 3600 * 1000;
  const journal = {
    all() {
      try {
        const list = JSON.parse(localStorage.getItem(LOG_KEY) || '[]');
        const limit = Date.now() - LOG_MAX_AGE;
        return Array.isArray(list) ? list.filter(e => e && e.ts > limit) : [];
      } catch { return []; }
    },
    save(list) {
      try { localStorage.setItem(LOG_KEY, JSON.stringify(list.slice(-LOG_MAX))); return true; } catch { return false; }
    },
    /** Une seule entrée par diagnostic (même chemin, moins de 2 h) : un nouveau clic la corrige. */
    record(entry) {
      const list = this.all();
      const prev = list.findIndex(e => e.hash === entry.hash && entry.ts - e.ts < 2 * 3600 * 1000);
      if (prev >= 0) list.splice(prev, 1);
      list.push(entry);
      return this.save(list);
    },
    find(hash) {
      const now = Date.now();
      return this.all().reverse().find(e => e.hash === hash && now - e.ts < 2 * 3600 * 1000) || null;
    },
    clear() { try { localStorage.removeItem(LOG_KEY); } catch { /* ignoré */ } }
  };

  function renderOutcome(node, rootSymptom, active) {
    if (state.preview) return null;
    const hash = location.hash;
    const box = h('section', { class: 'outcome', 'aria-labelledby': 'outcome-title' });
    const draw = () => {
      const entry = journal.find(hash);
      const pick = (outcome) => {
        const ok = journal.record({
          ts: Date.now(), hash, outcome,
          symptom: rootSymptom.id, symptomTitle: rootSymptom.title,
          active: active.id !== rootSymptom.id ? active.id : undefined,
          result: parseHash().path.slice(-1)[0], resultTitle: node.title, severity: node.severity,
          product: state.focusProduct || undefined,
          version: (state.data.meta && state.data.meta.version) || ''
        });
        if (!ok) toast('Journal non enregistré : stockage indisponible sur cet appareil');
        draw();
        $('#outcome-live').textContent = outcome === 'resolu' ? 'Noté : problème résolu.' : 'Noté : problème non résolu.';
      };
      const btn = (outcome, label, cls) => h('button', {
        type: 'button', class: 'btn outcome__btn ' + cls, 'aria-pressed': String(!!entry && entry.outcome === outcome), onclick: () => pick(outcome)
      }, label);
      const unresolved = entry && entry.outcome === 'non-resolu';
      box.replaceChildren(...[
        h('h3', { class: 'block-title', id: 'outcome-title' }, 'Le problème est-il résolu ?'),
        h('div', { class: 'outcome__btns' }, btn('resolu', 'Résolu', 'outcome__btn--ok'), btn('non-resolu', 'Pas résolu', 'outcome__btn--ko')),
        unresolved ? h('div', { class: 'outcome__next' },
          h('p', null, h('strong', null, 'Suite : '), node.escalate || 'Escalader au support de niveau 2 avec le rapport (bouton « Copier le rapport » ci-dessous).'),
          (node.related || []).length ? h('p', { class: 'muted' }, 'Essayez aussi un diagnostic lié ci-dessus.') : null) : null,
        h('p', { class: 'outcome__note muted' }, 'Noté dans ', h('a', { href: '#/journal' }, 'votre journal'), ', sur cet appareil uniquement.'),
        h('p', { class: 'visually-hidden', id: 'outcome-live', 'aria-live': 'polite' })
      ].filter(Boolean));
    };
    draw();
    return box;
  }

  function renderJournalPage() {
    showView('journal');
    renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Outils', href: '#/outils' }, { label: 'Diagnostic', href: '#/diagnostic' }, { label: 'Mon journal' }]);
    const box = $('#journal-root');
    const list = journal.all().reverse();
    const ok = list.filter(e => e.outcome === 'resolu').length;
    // procédures qui échouent le plus
    const bySym = new Map();
    for (const e of list) {
      const k = e.symptomTitle || e.symptom;
      const s = bySym.get(k) || { total: 0, ko: 0 };
      s.total++; if (e.outcome !== 'resolu') s.ko++;
      bySym.set(k, s);
    }
    const worst = [...bySym.entries()].filter(([, s]) => s.ko).sort((a, b) => b[1].ko - a[1].ko).slice(0, 5);
    const fmt = ts => new Date(ts).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });

    box.replaceChildren(...[
      h('div', { class: 'phead' },
        h('p', { class: 'eyebrow' }, 'Sur cet appareil'),
        h('h1', { class: 'phead__title' }, 'Mon journal'),
        h('p', { class: 'phead__lead' }, 'Les diagnostics que vous avez marqués « Résolu » ou « Pas résolu ». Rien n\'est envoyé : exportez le fichier et transmettez-le à votre responsable SAV si besoin. Conservé ' + Math.round(LOG_MAX_AGE / 86400000) + ' jours.')),
      list.length ? h('dl', { class: 'jstats' },
        h('div', null, h('dt', null, 'Diagnostics'), h('dd', null, String(list.length))),
        h('div', null, h('dt', null, 'Résolus'), h('dd', null, Math.round(ok / list.length * 100) + ' %')),
        h('div', null, h('dt', null, 'Non résolus'), h('dd', null, String(list.length - ok)))) : null,
      worst.length ? h('section', { class: 'pdetail__block' },
        h('h2', { class: 'block-title' }, 'Procédures les plus souvent sans solution'),
        h('ul', { class: 'plinks' }, worst.map(([k, s]) => h('li', null, k, h('span', { class: 'muted' }, ' · ' + s.ko + ' sur ' + s.total))))) : null,
      list.length ? h('div', { class: 'result__footer' },
        h('button', { type: 'button', class: 'btn btn--primary', onclick: () => downloadFile('journal-diagnostics-' + localDate() + '.csv', journalCsv(list), 'text/csv;charset=utf-8') }, 'Exporter (tableur CSV)'),
        h('button', { type: 'button', class: 'btn', onclick: () => downloadFile('journal-diagnostics-' + localDate() + '.json', JSON.stringify(list, null, 2), 'application/json') }, 'Exporter (JSON)'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => {
          if (!confirmClear()) return;
          journal.clear(); toast('Journal effacé'); renderJournalPage();
        } }, 'Effacer le journal')) : null,
      list.length
        ? h('ol', { class: 'jlist' }, list.map(e => h('li', { class: 'jitem' },
            h('span', { class: 'jitem__badge ' + (e.outcome === 'resolu' ? 'is-ok' : 'is-ko') }, e.outcome === 'resolu' ? 'Résolu' : 'Pas résolu'),
            h('a', { class: 'jitem__title', href: e.hash }, e.symptomTitle + ' → ' + e.resultTitle),
            h('span', { class: 'jitem__meta muted' }, fmt(e.ts) + (e.product && state.products.get(e.product) ? ' · ' + productLabel(state.products.get(e.product)) : '') + (e.version ? ' · procédures v' + e.version : '')))))
        : h('div', { class: 'empty' }, 'Aucun diagnostic noté pour l\'instant. À la fin d\'un diagnostic, indiquez « Résolu » ou « Pas résolu ».', h('br'), h('a', { href: '#/diagnostic' }, 'Commencer un diagnostic →'))
    ].filter(Boolean));
  }

  /* Effacement en deux clics (pas de boîte de dialogue bloquante) */
  let clearArmed = 0;
  function confirmClear() {
    if (Date.now() - clearArmed < 4000) { clearArmed = 0; return true; }
    clearArmed = Date.now();
    toast('Cliquez à nouveau pour effacer définitivement le journal');
    return false;
  }

  function journalCsv(list) {
    const cols = [['Date', e => { const d = new Date(e.ts); const z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes()); }], ['Résultat', e => e.outcome === 'resolu' ? 'Résolu' : 'Pas résolu'],
      ['Symptôme', e => e.symptomTitle], ['Recommandation', e => e.resultTitle], ['Gravité', e => severityInfo(e.severity).label || e.severity],
      ['Produit', e => (e.product && state.products.get(e.product)) ? productLabel(state.products.get(e.product)) : ''],
      ['Procédures', e => e.version], ['Lien', e => location.origin + location.pathname + e.hash]];
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    // BOM + point-virgule : ouverture directe dans Excel en français
    return '\ufeff' + [cols.map(c => q(c[0])).join(';'), ...list.map(e => cols.map(c => q(c[1](e))).join(';'))].join('\r\n');
  }

  function downloadFile(name, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Fichier « ' + name + ' » téléchargé');
  }

  function choose(rootSymptom, path, index) {
    const node = state.nodes[path[path.length - 1]];
    if (!node || node.type !== 'question') return;
    const option = node.options[index];
    if (!option) return;
    const next = targetOf(option);
    if (!next || !state.nodes[next]) {
      toast('Étape suivante introuvable dans les données');
      return;
    }
    navigate(diagHash(rootSymptom.id, [...path, next]));
  }

  function goBack() {
    const route = parseHash();
    if (route.view !== 'diag') return;
    const symptom = state.symptoms.get(route.symptomId);
    if (!symptom) return navigate('#/diagnostic');
    const path = sanitizePath(symptom, route.path);
    navigateBack(path.length > 1 ? diagHash(symptom.id, path.slice(0, -1)) : '#/diagnostic');
  }

  function restart() {
    const route = parseHash();
    const symptom = route.view === 'diag' && state.symptoms.get(route.symptomId);
    if (symptom) navigate(diagHash(symptom.id, [symptom.start]));
  }

  /* ---------------------------------------------------------------------
     Catalogue produit
     --------------------------------------------------------------------- */
  const CATALOGUE_URL = new URL('data/catalogue.json', SCRIPT_URL).href;
  let cataloguePromise = null;

  /** Charge data/catalogue.json une seule fois ; l'erreur précise (statut HTTP) est conservée. */
  function loadCatalogue() {
    if (!cataloguePromise) {
      cataloguePromise = (async () => {
        let res;
        try { res = await fetch(CATALOGUE_URL, { cache: 'no-cache' }); }
        catch (err) { throw new Error('Téléchargement impossible (' + (err && err.message || err) + ') — adresse : ' + CATALOGUE_URL); }
        if (!res.ok) throw new Error('HTTP ' + res.status + (res.statusText ? ' ' + res.statusText : '') + ' — adresse : ' + CATALOGUE_URL);
        let cat;
        try { cat = await res.json(); }
        catch (err) { throw new Error('Erreur de syntaxe dans data/catalogue.json : ' + err.message); }
        buildCatalogueIndex(cat);
        return cat;
      })();
      cataloguePromise.catch(() => { cataloguePromise = null; }); // nouvelle tentative possible
    }
    return cataloguePromise;
  }

  /* ----- Moteur de recherche produit (100 % local) ----- */
  const P_STOP = new Set([...STOP_WORDS, 'quel', 'quels', 'quelle', 'quelles', 'produit', 'produits', 'avec', 'pour',
    'qui', 'que', 'quoi', 'sont', 'existe', 'avez', 'a', 'un', 'une', 'des', 'les', 'catalogue', 'modele', 'modeles',
    'compatible', 'supporte', 'gere', 'faut', 'cherche', 'besoin', 'je', 'me', 'on', 'il', 'plus', 'moins', 'minimum', 'au']);
  const UNITS = { lumen: 'lumens', nit: 'cd/m² / nits', port: 'ports', w: 'W', canal: 'canaux', canaux: 'canaux', m: 'm', pouce: 'pouces' };
  // Unités comparées en « au moins » (luminosité, ports…) ; les tailles d'écran sont comparées à l'identique.
  const EXACT_UNITS = new Set(['pouce']);

  /** Normalise un texte pour l'index : minuscules, sans accents, milliers recollés, synonymes, singulier. */
  function pNormalize(text, syn) {
    let t = String(text || '')
      .replace(/(\d)[\s\u00a0\u202f](?=\d{3}\b)/g, '$1')             // 8 000 → 8000
      .replace(/(\d),(\d)/g, '$1.$2')                                   // 1,5 → 1.5
      .replace(/(\d)\s*(?:"|”|''|’’|pouces?\b)/gi, '$1 pouce ')          // 98" → 98 pouce
      .replace(/(\d)\s*V\b/g, '$1v');                                   // 100 V → 100v
    t = ' ' + normalize(t).replace(/\bcd m2?\b/g, 'nit') + ' ';
    for (const [k, v] of syn.phrases) t = t.split(' ' + k + ' ').join(' ' + v + ' ');
    const singular = w => (w.length > 3 && /[a-z][sx]$/.test(w) && !/(ss|us|is)$/.test(w)) ? w.slice(0, -1) : w;
    return t.trim().split(/\s+/).filter(Boolean)
      .flatMap(w => (syn.words.get(w) || syn.words.get(singular(w)) || w).split(' '))   // un synonyme peut valoir plusieurs mots
      .map(singular);
  }

  /** Valeurs numériques avec unité : « 5200 à 8200 lumens » → [5200 lumen, 8200 lumen]. */
  function extractNumbers(tokens) {
    const out = [];
    let pending = [];
    for (const t of tokens) {
      if (/^\d+(\.\d+)?$/.test(t)) { pending.push(Number(t)); continue; }
      if (UNITS[t] && pending.length) { for (const v of pending) out.push({ v, unit: t === 'canaux' ? 'canal' : t }); }
      if (!['a', 'et', 'ou', 'de', 'jusqu', 'x'].includes(t)) pending = [];
    }
    return out;
  }

  function buildCatalogueIndex(cat) {
    const syn = { words: new Map(), phrases: [] };
    for (const [k, v] of Object.entries(cat.synonyms || {})) {
      const nk = normalize(k), nv = normalize(v);
      if (!nk) continue;
      if (nk.includes(' ')) syn.phrases.push([nk, nv]); else syn.words.set(nk, nv);
    }
    syn.phrases.sort((a, b) => b[0].length - a[0].length);
    state.pSyn = syn;

    state.pIndex = [];
    for (const [id, entry] of Object.entries(cat.products || {})) {
      const pr = state.products.get(id);
      if (!pr) { console.warn('[DIAG·SAV] catalogue.json : produit inconnu dans decisions.json (' + id + ')'); continue; }
      const fam = state.families.get(pr.family);
      const facts = (entry.facts || []).map(text => {
        const tokens = pNormalize(text, syn);
        return { text, tokens, nums: extractNumbers(tokens) };
      });
      // compléments tirés d'une autre source (champ facultatif « extra »), signalés « à valider »
      for (const ex of entry.extra || []) {
        const src = sourceLabel(ex.source, ex.page);
        for (const text of ex.facts || []) {
          const tokens = pNormalize(text, syn);
          facts.push({ text, tokens, nums: extractNumbers(tokens), draft: ex.status === 'draft', src });
        }
      }
      state.pIndex.push({
        id, pr, facts,
        fields: [
          { w: 6, tokens: pNormalize(pr.brand, syn) },
          { w: 6, tokens: pNormalize(pr.model, syn) },
          { w: 6, tokens: pNormalize(pr.ref, syn) },
          { w: 4, tokens: pNormalize(pr.type, syn) },
          { w: 3, tokens: pNormalize(fam ? fam.label : '', syn) }
        ]
      });
    }
    state.catalogue = cat;
  }

  const tokenHit = (tokens, q) => tokens.some(t => t === q || (q.length >= 3 && t.startsWith(q)));

  /**
   * Recherche : renvoie { results, partial }.
   * results : [{ entry, score, matchedFacts:Set<index> }] ; partial = aucun produit ne couvre tous les critères.
   */
  /** Une lettre de trop, manquante, changée ou inversée. */
  function presque(a, b) {
    if (Math.abs(a.length - b.length) > 1 || a[0] !== b[0]) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    const x = a.slice(i), y = b.slice(i);
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
  }
  /** Recherche ; sans résultat complet, on essaie « mxa 920 » → « mxa920 », puis les mots presque justes (« netgaer »). */
  function productSearch(query) {
    const mots = pNormalize(query, state.pSyn).filter(t => !P_STOP.has(t)), bon = r => r.results.length && !r.partial, r0 = searchTokens(mots);
    if (bon(r0) || !mots.length) return r0;
    const colle = []; for (const t of mots) { const d = colle[colle.length - 1]; if (d && /\d/.test(d + t) && !UNITS[t] && !(/^\d/.test(d)) ) colle[colle.length - 1] = d + t; else colle.push(t); }
    if (colle.length < mots.length) { const r = searchTokens(colle); if (bon(r)) return r; }
    const voc = state.pVoc = state.pVoc || new Set(state.pIndex.flatMap(e => e.fields.flatMap(f => [...f.tokens])).filter(t => t.length > 3));
    const corrige = mots.map(t => t.length < 5 || /\d/.test(t) || voc.has(t) ? t : [...voc].find(v => presque(t, v)) || t);
    if (corrige.some((t, i) => t !== mots[i])) { const r = searchTokens(corrige); if (r.results.length) return r; }
    return r0;
  }
  function searchTokens(raw) {
    // contraintes numériques « 48 port », « 8000 lumen »
    const constraints = [];
    const words = [];
    for (let i = 0; i < raw.length; i++) {
      if (/^\d+(\.\d+)?$/.test(raw[i]) && UNITS[raw[i + 1]]) {
        constraints.push({ v: Number(raw[i]), unit: raw[i + 1] === 'canaux' ? 'canal' : raw[i + 1] });
        i++;
      } else words.push(raw[i]);
    }
    const total = words.length + constraints.length;
    if (!total) return { results: [], partial: false, criteria: 0 };

    const scored = [];
    for (const entry of state.pIndex) {
      let score = 0, hits = 0;
      const matchedFacts = new Set();
      words.forEach((q, qi) => {
        let best = 0;
        for (const f of entry.fields) if (f.w > best && tokenHit(f.tokens, q)) best = f.w;
        // le premier mot désigne souvent le type de produit cherché (« micro Dante PoE »)
        if (qi === 0 && (tokenHit(entry.fields[3].tokens, q) || tokenHit(entry.fields[4].tokens, q))) best += 3;
        entry.facts.forEach((f, i) => { if (tokenHit(f.tokens, q)) { matchedFacts.add(i); if (best < 2) best = 2; } });
        if (best) { score += best; hits++; }
      });
      for (const c of constraints) {
        let ok = false;
        entry.facts.forEach((f, i) => {
          const fits = n => n.unit === c.unit && (EXACT_UNITS.has(c.unit) ? Math.abs(n.v - c.v) < 0.5 : n.v >= c.v * 0.98);
          if (f.nums.some(fits)) { ok = true; matchedFacts.add(i); }
        });
        if (ok) { score += 5; hits++; }
      }
      if (hits) scored.push({ entry, score, hits, matchedFacts });
    }
    const full = scored.filter(r => r.hits === total);
    const sorter = (a, b) => b.score - a.score || a.entry.pr.brand.localeCompare(b.entry.pr.brand, 'fr');
    if (full.length) return { results: full.sort(sorter), partial: false, criteria: total };
    // correspondance partielle seulement si au moins 2 critères sont remplis (évite « sys » → « système »)
    const half = scored.filter(r => total > 2 && r.hits >= Math.max(2, Math.ceil(total / 2))).sort((a, b) => b.hits - a.hits || sorter(a, b));
    return { results: half, partial: half.length > 0, criteria: total };
  }

  function productCard(r) {
    const { pr, facts, id } = r.entry;
    const fam = state.families.get(pr.family);
    return h('li', null,
      h('article', { class: 'pcard' },
        h('header', { class: 'pcard__head' }, tile(FAMILY_ICON[pr.family]), h('div', null,
          h('h3', { class: 'pcard__title' }, h('a', { href: '#/produits/' + encodeURIComponent(id) }, productLabel(pr))),
          h('p', { class: 'pcard__type' }, pr.type || (fam ? fam.label : '')))
        ),
        h('ul', { class: 'pcard__facts' }, facts.map((f, i) => [f, r.matchedFacts.has(i)]).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([f, lit]) => h('li', { class: lit ? 'is-match' : null }, f.text))),
        facts.length > 4 || pr.status === 'draft' ? h('p', { class: 'pcard__src' }, [facts.length > 4 ? (facts.length - 4) + ' de plus dans la fiche' : '', pr.status === 'draft' ? 'à valider' : ''].filter(Boolean).join(', ')) : null
      )
    );
  }

  /* ---------------------------------------------------------------------
     Catalogue : parcours par rayon, marque et famille (quand la recherche est vide)
     --------------------------------------------------------------------- */
  function catalogueHash(b, q = '') {
    const p = [], add = (k, v) => { if (v) p.push(k + '=' + encodeURIComponent(v)); };
    add('q', q); add('rayon', b.group); add('marque', b.brand); add('type', b.type); add('c', (b.traits || []).join(',')); add('min', b.min);
    return '#/produits' + (p.length ? '?' + p.join('&') : '');
  }

  /* Caractéristiques à cocher : type d'appareil, fonctions citées dans les fiches, seuil chiffré (data/projets.json). */
  async function loadFacets() {
    if (state.pFacets) return;
    const [E, pj] = await Promise.all([loadScript('projets-engine.js', 'DIAGSAV_PROJETS_ENGINE'), loadJson('data/projets.json')]);
    const sw = (pj.compatibilite || {}).switchs || {};
    for (const e of state.pIndex) {
      e.roles = E.rolesOf({ id: e.id, famille: e.pr.family }, pj.fonctions || []);
      e.traits = E.traitsOf([...E.reseauAudio(e.id, pj.compatibilite), e.pr.type, ...e.facts.map(f => f.text)], e.pr.family, pj.filtres || []);
      e.poe = (sw[e.id] || {}).poe || 0;
    }
    state.pFacets = { types: pj.fonctions || [], traits: pj.filtres || [] };
  }
  const facetOn = b => !!(b && (b.type || (b.traits || []).length || b.min));
  /** Seuil du type choisi : { unite, valeurs, label } ou rien. */
  const facetStep = b => ((state.pFacets.types.find(t => t.id === b.type) || {}).seuils) || null;
  const reaches = (e, step, v) => step.unite === 'port_poe' ? e.poe >= v : e.facts.some(f => f.nums.some(n => n.unit === step.unite && n.v >= v));
  function facetFilter(list, b) {
    const step = facetStep(b);
    return list.filter(e => (!b.type || e.roles.includes(b.type)) && (b.traits || []).every(t => e.traits.includes(t)) && (!b.min || !step || reaches(e, step, b.min)));
  }
  function renderFacets() {
    const box = $('#pfacets'), F = state.pFacets, b = state.pBrowse;
    if (!F || !box) return;
    const q = $('#psearch-input').value.trim();
    let base = state.pIndex;
    if (q) { const s = productSearch(q); base = s.partial ? [] : s.results.map(r => r.entry); }
    const hits = facetFilter(base, b), step = facetStep(b);
    const go = next => { const n = Object.assign({ type: '', traits: [], min: 0 }, b, { group: '', brand: '' }, next); navigate(catalogueHash(n, q), { replace: true }); };
    const chip = (key, label, n, on, next, dessin) => h('button', { type: 'button', class: 'pfacet' + (dessin ? ' pfacet--type' : ''), 'aria-pressed': String(on), dataset: { focusKey: key }, onclick: () => { state.pFacetKey = key; go(next); } }, dessin ? tile(dessin) : null, dessin ? h('span', { class: 'pfacet__l' }, label) : label, n == null ? null : h('span', { class: 'pfacet__n' }, String(n)));
    const row = (label, list) => list.length ? h('div', { class: 'pfacets__row', role: 'group', 'aria-label': label }, list) : null;
    const types = F.types.map(t => [t, facetFilter(base, Object.assign({}, b, { type: t.id, min: 0 })).length]).filter(([t, n]) => n || b.type === t.id)
      .map(([t, n]) => chip('t:' + t.id, t.label, n, b.type === t.id, { type: b.type === t.id ? '' : t.id, min: 0 }, ICONE[t.id] || 'box'));
    const steps = step ? step.valeurs.map(v => [v, facetFilter(base, Object.assign({}, b, { min: v })).length]).filter(([v, n]) => n || b.min === v)
      .map(([v, n]) => chip('m:' + v, step.label.replace('{v}', v.toLocaleString('fr-FR')), n, b.min === v, { min: b.min === v ? 0 : v })) : [];
    const traits = F.traits.filter(f => facetOn(b) || q || !f.familles).map(f => [f.label, hits.filter(e => e.traits.includes(f.label)).length]).filter(([t, n]) => b.traits.includes(t) || (n && n < hits.length))
      .map(([t, n]) => chip('c:' + t, t, n, b.traits.includes(t), { traits: b.traits.includes(t) ? b.traits.filter(x => x !== t) : [...b.traits, t] }));
    const pos = [...box.querySelectorAll('.pfacets__row')].map(x => x.scrollLeft);
    const plus = [...steps, ...traits], choisis = b.traits.length + (b.min ? 1 : 0);
    const detail = plus.length ? h('details', { class: 'pfacets__plus', open: state.pPlus || choisis > 0, ontoggle: e => { state.pPlus = e.target.open; } }, h('summary', null, 'Caractéristiques' + (choisis ? ' (' + choisis + ')' : '')), row('Caractéristiques', plus)) : null, types1 = row('Type d\'appareil', types);
    if (types1) types1.classList.add('pfacets__row--types');
    box.replaceChildren(...[types1, detail,
      facetOn(b) ? h('button', { type: 'button', class: 'pfacets__clear', onclick: () => go({ type: '', traits: [], min: 0 }) }, 'Tout effacer') : null].filter(Boolean));
    box.querySelectorAll('.pfacets__row').forEach((x, i) => { x.scrollLeft = pos[i] || 0; });
    const back = state.pFacetKey && [...box.querySelectorAll('[data-focus-key]')].find(x => x.dataset.focusKey === state.pFacetKey);
    state.pFacetKey = null;
    if (back) { back.focus({ preventScroll: true }); back.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
  }

  function renderCatalogue(box) {
    const b = state.pBrowse || { group: '', brand: '' };
    const groupOf = (pr) => { const f = state.families.get(pr.family); return (f && f.group) || 'Autres'; };
    const all = state.pIndex.map(e => e.pr && { id: e.id, pr: e.pr, facts: e.facts }).filter(Boolean);
    state.pOuvert = state.pOuvert || new Set();   // familles dépliées, gardées au retour d'une fiche
    const groups = [...new Set([...state.families.values()].map(f => f.group || 'Autres'))]
      .filter(g => all.some(x => groupOf(x.pr) === g));
    const inGroup = all.filter(x => !b.group || groupOf(x.pr) === b.group);
    const brands = [...new Set(inGroup.map(x => x.pr.brand))].sort((x, y) => x.localeCompare(y, 'fr'));
    const brand = brands.includes(b.brand) ? b.brand : '';
    const list = inGroup.filter(x => !brand || x.pr.brand === brand);
    const go = (next) => navigate(catalogueHash(next), { replace: true });

    const filters = h('div', { class: 'filters filters--text catalog__groups', role: 'group', 'aria-label': 'Rayons du catalogue' },
      [['', 'Tout'], ...groups.map(g => [g, g])].map(([id, label]) => h('button', {
        type: 'button', class: 'ftext', 'aria-pressed': String(b.group === id),
        dataset: { focusKey: 'g:' + id },
        onclick: () => { state.pFocusKey = 'g:' + id; go({ group: id, brand: '' }); }
      }, label, h('span', { class: 'ftext__n' }, String(all.filter(x => !id || groupOf(x.pr) === id).length)))));

    const sel = h('select', { id: 'catalog-brand', class: 'catalog__select', dataset: { focusKey: 'brand' }, onchange: (e) => { state.pFocusKey = 'brand'; go({ group: b.group, brand: e.target.value }); } },
      h('option', { value: '' }, 'Toutes les marques (' + brands.length + ')'),
      brands.map(br => h('option', { value: br, selected: br === brand },
        br + ' (' + inGroup.filter(x => x.pr.brand === br).length + ')')));

    // regroupement par famille, dans l'ordre des familles de decisions.json
    const famOrder = [...state.families.keys()];
    const byFam = new Map();
    for (const x of list) {
      if (!byFam.has(x.pr.family)) byFam.set(x.pr.family, []);
      byFam.get(x.pr.family).push(x);
    }
    const fams = [...byFam.keys()].sort((x, y) => famOrder.indexOf(x) - famOrder.indexOf(y));
    const row = (x) => h('li', null,
      h('a', { class: 'crow', href: '#/produits/' + encodeURIComponent(x.id) },
        h('span', { class: 'crow__name' }, h('span', { class: 'crow__brand' }, x.pr.brand), ' ', x.pr.model, x.pr.status === 'draft' ? [' ', draftMark()] : null),
        h('span', { class: 'crow__type' }, x.pr.type),
        h('span', { class: 'crow__page' }, x.pr.page ? 'p. ' + x.pr.page : '')));
    const sections = fams.map(fid => {
      const f = state.families.get(fid);
      const items = byFam.get(fid).sort((x, y) => (x.pr.brand + x.pr.model).localeCompare(y.pr.brand + y.pr.model, 'fr'));
      const marques = [...new Set(items.map(x => x.pr.brand))], ul = h('ul', { class: 'catalog__list' }), remplir = () => { if (!ul.firstChild) ul.append(...items.map(row)); };
      const ouvert = state.pOuvert.has(fid) || fams.length === 1 || list.length <= 12;
      const d = h('details', { class: 'catalog__fam', open: ouvert, ontoggle: () => { if (d.open) { remplir(); state.pOuvert.add(fid); } else state.pOuvert.delete(fid); } },
        h('summary', { class: 'catalog__famtitle' }, h('span', { class: 'catalog__famn' }, f ? f.label : fid), h('span', { class: 'catalog__marques' }, marques.slice(0, 4).join(', ') + (marques.length > 4 ? '…' : '')), h('span', { class: 'catalog__n' }, String(items.length))), ul);
      if (ouvert) remplir();
      return [groupOf(items[0].pr), d];
    });
    const rayons = b.group ? sections.map(x => x[1]) : groups.map(g => { const l = sections.filter(x => x[0] === g).map(x => x[1]); return l.length ? h('section', { class: 'catalog__rayon' }, h('h2', { class: 'catalog__rayont' }, g), h('div', null, l)) : null; }).filter(Boolean);

    box.replaceChildren(
      h('div', { class: 'catalog' },
        h('div', { class: 'catalog__bar' },
          h('h2', { class: 'catalog__title' }, 'Parcourir le catalogue'),
          h('label', { class: 'visually-hidden', for: 'catalog-brand' }, 'Filtrer par marque'), sel),
        filters,
        h('p', { class: 'catalog__count', 'aria-live': 'polite' },
          list.length + ' produit' + (list.length > 1 ? 's' : '') + (b.group ? ' · ' + b.group : '') + (brand ? ' · ' + brand : '') +
          ' · ' + fams.length + ' famille' + (fams.length > 1 ? 's' : '')),
        ...rayons));
    // le focus clavier reste sur le filtre utilisé
    if (state.pFocusKey) {
      const el = box.querySelector('[data-focus-key="' + state.pFocusKey + '"]');
      state.pFocusKey = null;
      if (el) el.focus({ preventScroll: true });
    }
  }

  const P_PAGE = 20;
  function renderProductResults(query, limit = P_PAGE) {
    const box = $('#products-results');
    const statusEl = $('#products-status');
    const q = query.trim();
    const b = state.pBrowse || {}, on = facetOn(b) && !!state.pFacets;
    renderFacets();
    if (!q && !on) {
      statusEl.replaceChildren();
      renderCatalogue(box);
      return;
    }
    let { results, partial } = q ? productSearch(q) : { results: [], partial: false };
    if (on) {   // caractéristiques cochées : elles s'ajoutent à la recherche, et les phrases concernées ressortent
      const motifs = state.pFacets.traits.filter(f => b.traits.includes(f.label)).map(f => new RegExp(f.motif)), step = facetStep(b);
      const lit = e => { const set = new Set(); e.facts.forEach((f, i) => { if (motifs.some(m => m.test(f.text)) || (b.min && step && f.nums.some(n => n.unit === step.unite && n.v >= b.min))) set.add(i); }); return set; };
      const found = q ? (partial ? [] : results) : state.pIndex.map(entry => ({ entry, matchedFacts: new Set() })).sort((x, y) => productLabel(x.entry.pr).localeCompare(productLabel(y.entry.pr), 'fr')), ok = new Set(facetFilter(found.map(r => r.entry), b));
      results = found.filter(r => ok.has(r.entry)).map(r => Object.assign({}, r, { matchedFacts: new Set([...r.matchedFacts, ...lit(r.entry)]) })); partial = false;
    }
    const said = [q ? '« ' + q + ' »' : '', ...(on ? [(state.pFacets.types.find(t => t.id === b.type) || {}).label, b.min && facetStep(b) ? facetStep(b).label.replace('{v}', b.min.toLocaleString('fr-FR')) : '', ...b.traits] : [])].filter(Boolean).join(', ');
    if (!results.length) {
      statusEl.replaceChildren(h('p', { class: 'pstatus__none' },
        'Aucun produit du catalogue pour ' + said + '. ',
        on ? 'Enlevez une caractéristique.' : 'Essayez avec moins de mots, une marque ou une référence.'));
      box.replaceChildren();
      return;
    }
    statusEl.replaceChildren(h('p', { class: partial ? 'pstatus__partial' : null },
      partial
        ? 'Aucun produit ne remplit tous les critères. ' + results.length + ' produit' + (results.length > 1 ? 's' : '') + ' en remplissent une partie :'
        : results.length + ' produit' + (results.length > 1 ? 's' : '') + ' : ' + said));
    const list = h('ul', { class: 'presults' }, results.slice(0, limit).map(productCard));
    const more = results.length > limit
      ? h('button', { type: 'button', class: 'btn btn--ghost presults__more', onclick: () => renderProductResults(query, limit + P_PAGE) },
          'Afficher ' + Math.min(P_PAGE, results.length - limit) + ' de plus (' + (results.length - limit) + ' restants)')
      : null;
    box.replaceChildren(list, more || '');
  }

  async function renderProducts(route) {
    showView('products');
    const crumbs = [{ label: 'Accueil', href: '#/' }, { label: 'Catalogue', href: '#/produits' }];
    renderCrumbs(crumbs);
    const statusEl = $('#products-status');
    statusEl.textContent = 'Chargement du catalogue…';
    try {
      await loadCatalogue();
      await loadFacets().catch(err => console.error('[DIAG·SAV] caractéristiques :', err));
    } catch (err) {
      console.error('[DIAG·SAV] Catalogue :', err);
      statusEl.replaceChildren(h('p', { class: 'pstatus__error' }, 'Le catalogue produit n\'a pas pu être chargé. ', h('code', null, err.message)));
      return;
    }
    const input = $('#psearch-input');
    if (route.productId) {
      renderProductDetail(route.productId);
      return;
    }
    $('#view-products').classList.remove('is-detail');
    if (route.query !== undefined && input.value !== route.query) input.value = route.query;
    state.lastPQuery = input.value;
    state.pBrowse = { group: route.group || '', brand: route.brand || '', type: route.type || '', traits: route.traits || [], min: route.min || 0 };
    $('#product-detail').replaceChildren();
    renderProductResults(input.value);
  }

  /** Chemin le plus court (en suivant « next ») du départ d'un symptôme jusqu'à un nœud. */
  function findPath(symptom, targetId) {
    const queue = [[symptom.start]];
    const seen = new Set([symptom.start]);
    while (queue.length) {
      const path = queue.shift();
      const last = path[path.length - 1];
      if (last === targetId) return path;
      for (const o of (state.nodes[last] && state.nodes[last].options) || []) {
        if (o.next && !seen.has(o.next)) { seen.add(o.next); queue.push([...path, o.next]); }
      }
    }
    return null;
  }

  /** Résultats d'arbre ayant des étapes spécifiques pour ce produit (ou sa marque). */
  function brandStepLinks(pid, pr, symptomIds) {
    const links = [];
    for (const [nid, n] of Object.entries(state.nodes)) {
      const b = (n.brandSteps || []).find(x => (x.products || []).includes(pid));
      if (!b) continue;
      for (const sid of [...symptomIds, ...state.symptoms.keys()]) {
        const sym = state.symptoms.get(sid);
        const path = sym && findPath(sym, nid);
        if (path) { links.push({ sym, node: n, path, status: b.status }); break; }
      }
    }
    return links;
  }

  function renderProductDetail(pid) {
    const pr = state.products.get(pid);
    const box = $('#product-detail');
    box.dataset.pid = pid;
    $('#products-results').replaceChildren();
    $('#view-products').classList.add('is-detail');
    const back = h('a', { class: 'btn btn--small btn--ghost', href: catalogueHash(state.pBrowse || {}, state.lastPQuery || '') },
      '← ' + (state.lastPQuery ? 'Résultats pour « ' + state.lastPQuery + ' »' : facetOn(state.pBrowse) ? 'Résultats' : 'Catalogue'));
    if (!pr) {
      $('#products-status').textContent = '';
      box.replaceChildren(h('div', { class: 'empty' }, 'Ce produit n\'existe pas dans le catalogue. ', back));
      return;
    }
    renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Catalogue', href: '#/produits' }, { label: productLabel(pr) }]);
    $('#products-status').textContent = '';
    const fam = state.families.get(pr.family);
    const entry = state.catalogue.products[pid];
    const symptomIds = ((fam && fam.symptoms) || []).filter(id => state.symptoms.has(id));
    const steps = brandStepLinks(pid, pr, symptomIds);

    const diagCard = (sid, i) => {
      const sym = state.symptoms.get(sid);
      const cat = categoryOf(sym);
      return h('li', null, h('a', {
        class: 'card card--compact', href: diagHash(sym.id, [sym.start]),
        onclick: () => { state.focusProduct = pid; }
      },
        h('span', { class: 'card__top' }, h('span', { class: 'card__cat' }, icon(cat.icon), cat.label),
          i === 0 ? h('span', { class: 'badge badge--low' }, 'Symptôme principal') : null),
        h('h3', { class: 'card__title' }, sym.title),
        h('span', { class: 'card__go', 'aria-hidden': 'true' }, 'Démarrer le diagnostic →')));
    };

    box.replaceChildren(h('article', { class: 'pdetail' },
      h('header', { class: 'pdetail__head' }, tile(FAMILY_ICON[pr.family]), h('div', null,
        h('h1', { class: 'pdetail__title', tabindex: '-1', 'data-focus': true }, productLabel(pr)), h('p', { class: 'pdetail__type' }, pr.type || (fam ? fam.label : ''))),
        h('div', { class: 'pdetail__acts' }, h('a', { class: 'btn btn--small btn--ghost', href: '#/comparer?ids=' + encodeURIComponent(pid) }, 'Comparer avec…'),
        h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => loadProjets().then(P => P.ajouterA(pid)) }, 'Ajouter à un projet'))),
      h('div', { class: 'pdetail__col' }, h('div', { class: 'pdetail__infos' },
        pr.status === 'draft' ? h('p', { class: 'pdetail__draft' }, draftMark(), pr.url && !pr.page ? ' Fiche créée à partir de la page web du constructeur, sans notice : caractéristiques à vérifier sur la notice.' : ' Fiche créée à partir d\'un guide distributeur : caractéristiques à vérifier sur la notice constructeur.') : null,
        pr.verifie ? h('p', { class: 'pdetail__ok' }, '✓ Vérifié sur la ', h('a', { href: pr.verifie.url, rel: 'noopener', target: '_blank' }, 'fiche du constructeur'), ' le ' + fmtDate(pr.verifie.date) + '.') : null,
        h('dl', { class: 'pdetail__meta' },
          h('dt', null, 'Famille'), h('dd', null, fam ? fam.label : '—'),
          pr.ref ? [h('dt', null, 'Référence'), h('dd', null, pr.ref)] : null,
          h('dt', null, 'Source'), h('dd', null, productSourceLabel(pr) || '—',
            pr.url ? [' · ', h('a', { href: pr.url, rel: 'noopener', target: '_blank' }, 'Fiche constructeur')] : null))
      ),
      h('section', { class: 'panel pdetail__block' },
        h('div', { class: 'panel__body' },
          h('h3', { class: 'block-title' }, 'Caractéristiques'),
          entry && entry.facts && entry.facts.length
            ? h('ul', { class: 'pcard__facts' }, entry.facts.map(f => h('li', null, f)))
            : h('p', { class: 'muted' }, 'Aucune caractéristique saisie pour ce produit.'),
          ((entry && entry.extra) || []).map(ex => [
            h('h4', { class: 'pdetail__extra' }, h('span', null, 'Complément — ', ex.url ? h('a', { href: ex.url, rel: 'noopener', target: '_blank' }, sourceLabel(ex.source)) : sourceLabel(ex.source, ex.page)), ex.status === 'draft' ? [' ', draftMark()] : null),
            h('ul', { class: 'pcard__facts' }, (ex.facts || []).map(f => h('li', null, f)))])))),
      h('div', { id: 'pdetail-with' }),
      h('details', { class: 'pfold' },
        h('summary', { class: 'pfold__head' }, h('h3', { class: 'pfold__title' }, 'Diagnostic'), h('span', { class: 'pfold__count' }, symptomIds.length ? symptomIds.length + (symptomIds.length > 1 ? ' symptômes' : ' symptôme') : '')),
        h('div', { class: 'pfold__body' },
          symptomIds.length
            ? h('ul', { class: 'grid' }, symptomIds.map(diagCard))
            : h('p', { class: 'muted' }, 'Aucun arbre de décision n\'est encore rattaché à cette famille.'),
          steps.length ? h('section', { class: 'pdetail__block' },
            h('h4', { class: 'block-title' }, 'Étapes spécifiques à ce produit'),
            h('ul', { class: 'pdetail__steps' }, steps.map(st => h('li', null,
              h('a', { href: diagHash(st.sym.id, st.path), onclick: () => { state.focusProduct = pid; } },
                st.node.title, h('span', { class: 'muted' }, ' — ' + st.sym.title)),
              st.status === 'draft' ? [' ', h('span', { class: 'badge badge--draft' }, 'À valider')] : null)))) : null,
          h('div', { id: 'pdetail-links' })))
    ));
    const heading = box.querySelector('[data-focus]');
    if (heading) heading.focus({ preventScroll: true });
    window.scrollTo({ top: 0 });
    renderProductLinks(pid);
  }

  /** Produits qui vont avec celui-ci : [{ id, note }]. Rien n'est deviné : liens des fiches (catalogue.json › associes),
      matériel proposé dans la même règle (reco.json) et règles de compatibilité (projets.json). Les produits équivalents n'en font pas partie. */
  function associatedProducts(pid, reco, compat) {
    const out = new Map(), fam = id => (state.products.get(id) || {}).family, screen = f => /^(ecran|led)/.test(f || ''), me = state.products.get(pid);
    const add = (id, note, rank) => { if (id !== pid && state.products.has(id) && (!out.has(id) || out.get(id).rank > rank)) out.set(id, { id, note, rank }); };
    for (const a of state.catalogue.associes || []) {
      const inside = a.lien === 'compris';
      if (a.produit === pid) a.avec.forEach(id => add(id, inside ? 'Compris dans le système' : 'Compatible', inside ? 0 : 2));
      else if (a.avec.includes(pid)) add(a.produit, inside ? 'Système qui le contient' : 'Compatible', inside ? 1 : 2);
    }
    for (const r of ((reco && reco.modules) || []).flatMap(m => m.regles || [])) {
      (r.items || []).forEach(i => {   // « inclus » : vaut aussi quand le système est proposé par une autre règle
        if (i.inclus === pid && i.produit) add(i.produit, 'Compris dans le système', 0);
        else if (i.produit === pid && i.inclus) add(i.inclus, 'Système qui le contient', 1);
      });
      const mine = (r.items || []).filter(i => i.produit === pid);
      if (!mine.length) continue;
      for (const i of r.items) {
        if (i.produit && fam(i.produit) !== me.family && !(screen(me.family) && screen(fam(i.produit)))) add(i.produit, 'Proposé ensemble', 4);
      }
    }
    if (compat) {
      // a va avec b, dans les deux sens ; même marque d'abord
      const pair = (as, bs, note, rank) => {
        const other = as.includes(pid) ? bs : bs.includes(pid) ? as : [];
        other.forEach(id => add(id, note, rank + ((state.products.get(id) || {}).brand === me.brand ? 0 : .5)));
      };
      (compat.exige || []).forEach(x => pair(x.si, x.un_de, x.si.includes(pid) ? (x.un_de.length > 1 ? 'Nécessaire, un au choix' : 'Nécessaire') : 'Compatible', x.si.includes(pid) ? 1 : 2));
      (compat.accessoires || []).forEach(x => pair([x.produit], x.pour, 'Accessoire', 2));
      if (compat.sans_fil) pair(compat.sans_fil.systemes, [compat.sans_fil.distributeur], 'Antennes, au-delà de ' + compat.sans_fil.par + ' micros', 2);
      pair(compat.enceintes_passives || [], compat.ampli_propose || [], compat.ampli_propose && compat.ampli_propose.includes(pid) ? 'Enceinte passive' : 'Amplificateur', 3);
      for (const [net, ids] of Object.entries(compat.micros || {})) {
        const dsp = Object.entries(compat.processeurs || {}).filter(([, p]) => p.reseau.includes(net)).map(([id]) => id);
        pair(ids, dsp, ids.includes(pid) ? 'Processeur audio' : 'Micro', 3);
      }
    }
    return [...out.values()].sort((a, b) => a.rank - b.rank).slice(0, 12);
  }

  /** Ports d'un produit, d'après connectique.json : une pastille par type, alimentation PoE comprise. */
  const POE_NOM = { poe: 'PoE', 'poe+': 'PoE+', 'poe++3': 'PoE++', 'poe++4': 'PoE++ type 4' };
  function portsListe(conn, pid) {
    const c = ((conn || {}).produits || {})[pid];
    if (!c || !(c.ports || []).length) return null;
    return h('ul', { class: 'ports' }, c.ports.map(p => h('li', { class: 'ports__i' }, (conn.types_port || {})[p.type] || p.type, p.nombre > 1 ? h('strong', null, ' × ' + p.nombre) : null)),
      c.poe ? h('li', { class: 'ports__i' }, 'Alimenté en ' + (POE_NOM[c.poe] || 'PoE')) : null, c.poe_budget ? h('li', { class: 'ports__i' }, 'Budget PoE ' + c.poe_budget.toLocaleString('fr-FR') + ' W') : null);
  }
  /** Suite de la fiche : produits associés, et firmware connu (dans le volet Diagnostic). Fichiers facultatifs. */
  async function renderProductLinks(pid) {
    const [reco, projets, conn, fwData] = await Promise.all([
      loadJson('data/reco.json').catch(() => null),
      loadJson('data/projets.json').catch(() => null),
      loadJson('data/connectique.json').catch(() => null),
      loadJson('data/firmware.json').catch(() => null)]);
    const fw = fwData && fwData.produits ? fwData.produits[pid] : null;
    const slot = $('#pdetail-links'), near = $('#pdetail-with');
    if (!slot || $('#product-detail').dataset.pid !== pid) return;
    const list = associatedProducts(pid, reco, projets && projets.compatibilite);
    const ports = portsListe(conn, pid), c = ports && conn.produits[pid];
    near.replaceChildren(...(ports ? [h('section', { class: 'pdetail__block' }, h('h3', { class: 'pfold__title pwith__title' }, 'Ports'), ports,
      h('p', { class: 'pcard__src' }, 'Source : ' + sourceLabel(c.source, c.page), c.url ? [' · ', h('a', { href: c.url, rel: 'noopener', target: '_blank' }, 'Document')] : null))] : []), ...(list.length ? [h('section', { class: 'pdetail__block' },
      h('h3', { class: 'pfold__title pwith__title' }, 'Produits associés'),
      h('ul', { class: 'pwith' }, list.map(x => h('li', null, h('a', { class: 'pwith__item', href: '#/produits/' + encodeURIComponent(x.id) },
        h('span', { class: 'pwith__name' }, productLabel(state.products.get(x.id))), h('span', { class: 'pwith__note' }, x.note))))))] : []));
    slot.replaceChildren(...(fw ? [h('section', { class: 'pdetail__block' },
      h('h4', { class: 'block-title' }, 'Firmware'),
      h('p', { class: 'pfw' }, 'Dernière version connue : ', h('strong', null, fw.version),
        fw.date ? ' (publiée le ' + fmtDate(fw.date) + ')' : ''),
      h('p', { class: 'muted pfw__meta' }, 'Vérifiée le ' + fmtDate(fw.verifie) + ' · ',
        fw.source && fw.source.url ? h('a', { href: fw.source.url, target: '_blank', rel: 'noopener' }, fw.source.name || 'source') : (fw.source && fw.source.name) || '',
        fw.note ? ' · ' + fw.note : ''),
      h('p', { class: 'muted pfw__meta' }, 'Comparez avec la version installée (interface web ou console de gestion du fabricant) avant de conclure à une panne.'))] : []));
  }

  let pTimer = null;
  function onProductInput() {
    clearTimeout(pTimer);
    pTimer = setTimeout(() => {
      const q = $('#psearch-input').value;
      history.replaceState(null, '', catalogueHash(facetOn(state.pBrowse) ? state.pBrowse : {}, q.trim()));
      if ($('#view-products').classList.contains('is-detail')) onRoute();   // on quitte la fiche pour les résultats
      else if (state.pIndex) { state.lastPQuery = q; renderProductResults(q); }
    }, 120);
  }

  /* ---------------------------------------------------------------------
     Éditeur (editor.js, chargé seulement à la demande) et mode test
     --------------------------------------------------------------------- */
  /** Charge un script du site une seule fois (editor.js, pdf.js) et renvoie l'objet global qu'il définit. */
  const scriptPromises = {};
  function loadScript(file, globalName) {
    if (window[globalName]) return Promise.resolve(window[globalName]);
    if (!scriptPromises[file]) {
      scriptPromises[file] = new Promise((resolve, reject) => {
        const sc = document.createElement('script');
        sc.src = new URL(file + '?v=' + APP_VERSION, SCRIPT_URL).href;
        sc.onload = () => window[globalName] ? resolve(window[globalName]) : reject(new Error(file + ' chargé mais inactif'));
        sc.onerror = () => reject(new Error(file + ' introuvable (' + sc.src + ')'));
        document.head.append(sc);
      });
      scriptPromises[file].catch(() => { delete scriptPromises[file]; });
    }
    return scriptPromises[file];
  }
  const loadEditor = () => loadScript('editor.js', 'DIAGSAV_EDITOR');

  async function renderEditor(route) {
    if (state.preview) stopPreview(false);
    showView('editor');
    renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Outils', href: '#/outils' }, { label: 'Diagnostic', href: '#/diagnostic' }, { label: 'Éditeur des procédures', href: '#/editeur' }]);
    const root = $('#editor-root');
    try {
      const ed = await loadEditor();
      ed.render(route, root);
    } catch (err) {
      console.error('[DIAG·SAV] Éditeur :', err);
      root.replaceChildren(h('p', { class: 'pstatus__error' }, 'L\'éditeur n\'a pas pu être chargé. ', h('code', null, err.message)));
    }
  }

  /** Mode test : l'application tourne sur les données de l'éditeur, sans rien publier. */
  function startPreview(decisions, catalogue, hash, extra = {}) {
    state.preview = true;
    state.previewReco = extra.reco ? JSON.parse(JSON.stringify(extra.reco)) : null;
    state.previewNews = extra.news ? JSON.parse(JSON.stringify(extra.news)) : null;
    state.previewConn = extra.conn ? JSON.parse(JSON.stringify(extra.conn)) : null;
    state.recoChecked = null; state.newsChecked = null;
    ingest(JSON.parse(JSON.stringify(decisions)));
    if (catalogue) {
      buildCatalogueIndex(JSON.parse(JSON.stringify(catalogue)));
      cataloguePromise = Promise.resolve(state.catalogue);
    }
    $('#preview-banner').hidden = false;
    document.body.classList.add('is-preview');
    navigate(hash || '#/');
  }

  function stopPreview(goBack = true) {
    if (!state.preview) return;
    state.preview = false;
    ingest(JSON.parse(JSON.stringify(state.published)));
    state.pIndex = null; state.catalogue = null; cataloguePromise = null;
    state.previewReco = null; state.previewNews = null; state.previewConn = null; state.recoChecked = null; state.newsChecked = null;
    $('#preview-banner').hidden = true;
    document.body.classList.remove('is-preview');
    if (goBack) navigate('#/editeur');
  }

  /* Interface exposée à editor.js (même origine, aucun appel externe). */
  const SVG = {   // dessins internes, jamais issus des données
    screen: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M8 20h8M12 16v4"/>',
    projector: '<rect x="3" y="8" width="18" height="9" rx="2"/><circle cx="15.5" cy="12.5" r="2.6"/><path d="M6 12.5h4M6 17v2M18 17v2M15.5 5V3M10.5 6 9 4.5M20.5 6 22 4.5"/>',
    ledwall: '<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M9 5v14M15 5v14M3 12h18"/>',
    camera: '<rect x="3" y="7" width="12" height="10" rx="2"/><path d="m15 11 6-3v8l-6-3"/><circle cx="9" cy="12" r="2"/>',
    room: '<rect x="3" y="6" width="18" height="6" rx="3"/><circle cx="12" cy="9" r="1.4"/><path d="M6 9h2M16 9h2M7 17h10M9 20h6"/>',
    touch: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M11 17h2"/>',
    share: '<rect x="3" y="11" width="18" height="9" rx="1.5"/><path d="M12 8V3M9 5.5 12 3l3 2.5"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M9 21h6"/>',
    speaker: '<rect x="6" y="3" width="12" height="18" rx="2"/><circle cx="12" cy="14" r="3.400"/><circle cx="12" cy="7" r="1.200"/>',
    rack: '<rect x="3" y="5" width="18" height="6" rx="1.5"/><rect x="3" y="13" width="18" height="6" rx="1.5"/><path d="M7 8h.01M10 8h.01M7 16h.01M10 16h.01M15 8h3M15 16h3"/>',
    network: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
    light: '<path d="M8 3h8l2 8H6zM9 11v3h6v-3M7 18l-2 3M12 17v4M17 18l2 3"/>',
    plug: '<path d="M9 3v5M15 3v5M6 8h12v3a6 6 0 0 1-12 0zM12 17v4"/>',
    balance: '<path d="M12 4v16M8 20h8M4 7h16M4 7l-2.5 6h5zM20 7l-2.5 6h5z"/>',
    stetho: '<path d="M3 12h4l2.5-6 4 12 2.5-6h5"/>',
    book: '<path d="M12 6v14M12 6c-2-1.5-5-2-9-2v14c4 0 7 .5 9 2 2-1.5 5-2 9-2V4c-4 0-7 .5-9 2z"/>',
    list: '<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    ruler: '<rect x="2" y="8" width="20" height="8" rx="1.5"/><path d="M6 8v3M10 8v4M14 8v3M18 8v4"/>',
    film: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3z"/>',
    box: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9"/>'
  };
  const FAMILY_ICON = { ecran: 'screen', 'ecran-interactif': 'screen', 'affichage-epaper': 'screen', 'led-caisson': 'ledwall', 'led-tout-en-un': 'ledwall', 'led-controleur': 'rack', videoprojecteur: 'projector', 'processeur-mur': 'rack', 'lecteur-media': 'box',
    'presentation-sans-fil': 'share', visio: 'room', 'camera-usb': 'camera', 'camera-ptz': 'camera', 'gestion-salle': 'touch', 'pilotage-salle': 'touch', 'regie-captation': 'rack', 'av-ip': 'rack', 'commutateur-video': 'rack', 'logiciel-regie': 'box', 'interface-lumiere': 'light',
    dsp: 'rack', ampli: 'rack', enceinte: 'speaker', 'enceinte-ip': 'speaker', 'micro-conference': 'mic', 'micro-hf': 'mic', 'diffusion-audio': 'speaker', 'interface-audio-reseau': 'plug', 'switch-reseau': 'network', connectique: 'plug' };
  const ICONE = { ecran: 'screen', projecteur: 'projector', visio: 'room', camera: 'camera', micros: 'mic', dsp: 'rack', ampli: 'rack', enceintes: 'speaker', partage: 'share', regie: 'camera', switch: 'network', reservation: 'touch', controleur: 'ledwall', distribution: 'network' };
  function tile(name) { const t = h('span', { class: 'pj-tile', 'aria-hidden': 'true' }); t.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">' + (SVG[name] || SVG.box) + '</svg>'; return t; }
  window.DIAGSAV = {
    tile, FAMILY_ICON, ICONE, h, icon, normalize, truncate, toast, jsonErrorPosition, validateDetailed, severityInfo, SEVERITY_ORDER, isLocalImage,
    published: () => state.published,
    loadPublishedJson: path => loadJson(path).then(o => JSON.parse(JSON.stringify(o))),
    validateReco, validateNews,
    loadPublishedCatalogue: async () => {
      const res = await fetch(CATALOGUE_URL, { cache: 'no-cache' });
      if (!res.ok) throw new Error('HTTP ' + res.status + ' — ' + CATALOGUE_URL);
      return res.json();
    },
    startPreview, stopPreview, navigate,
    // pour pages.js
    loadJson, loadCatalogue, renderCrumbs, sourceLabel, diagHash, associatedProducts, portsListe, loadProjets: () => loadProjets(), loadModeles: () => loadModeles(), loadCablage: () => loadCablage(), proposer, diagonale, productLabel, productSourceLabel, copyText, downloadFile, loadScript,
    data: () => ({ products: state.products, families: state.families, symptoms: state.symptoms, nodes: state.nodes, productsBySymptom: state.productsBySymptom, categories: state.categories }),
    reducedMotion: () => !motionOk()
  };

  /* ---------------------------------------------------------------------
     Données JSON secondaires (reco.json, news.json) : chargées à la demande,
     erreurs détaillées (adresse, statut HTTP, ligne de l'erreur de syntaxe).
     --------------------------------------------------------------------- */
  const jsonPromises = {};
  function loadJson(path) {
    if (!jsonPromises[path]) {
      const url = new URL(path, SCRIPT_URL).href;
      jsonPromises[path] = (async () => {
        let res;
        try { res = await fetch(url, { cache: 'no-cache' }); }
        catch (err) { throw new Error('Téléchargement impossible (' + (err && err.message || err) + ') — ' + url); }
        if (!res.ok) throw new Error('HTTP ' + res.status + (res.statusText ? ' ' + res.statusText : '') + ' — ' + url);
        const text = await res.text();
        try { return JSON.parse(text); }
        catch (err) { throw new Error('Erreur de syntaxe dans ' + path + jsonErrorPosition(text, err) + ' : ' + err.message); }
      })();
      jsonPromises[path].catch(() => { delete jsonPromises[path]; });
    }
    return jsonPromises[path];
  }

  function loadError(box, what, err) {
    console.error('[DIAG·SAV] ' + what + ' :', err);
    box.replaceChildren(h('div', { class: 'pstatus' }, h('p', { class: 'pstatus__error' }, what + ' n\'a pas pu être chargé. ', h('code', null, err.message))));
  }

  /** Liens directs vers les symptômes fréquents (champ « frequent » de decisions.json). */
  function renderQuickLinks() {
    const all = [...state.symptoms.values()];
    let list = all.filter(s => s.frequent);
    if (!list.length) list = all.slice(0, 4);
    for (const box of [$('#search-hint')]) {
      if (!box) continue;
      box.replaceChildren(h('span', { class: 'quick__label' }, 'Fréquents :'),
        ...list.map(s => h('a', { class: 'slink', href: diagHash(s.id, [s.start]) }, s.title)));
    }
  }

  /* ---------------------------------------------------------------------
     Recommander (avant-vente) : questions chiffrées → configuration composée
     par blocs (reco.json, schéma 2), calculs, contrôles, trois niveaux.
     Le moteur (formules, contrôles, vérification) est dans reco-engine.js.
     --------------------------------------------------------------------- */
  const RE = () => window.DIAGSAV_RECO;
  /** Contrôle de reco.json, messages en français. */
  function validateReco(data, hasProduct = pid => state.products.has(pid)) {
    if (!RE()) return ['Le moteur de recommandation (reco-engine.js) n\'est pas chargé.'];
    return RE().validate(data, hasProduct);
  }

  /** #/recommander?type=conf&jauge=300 … (+ q=<question à modifier>, n=<niveau affiché>). */
  function recoParams(raw) {
    const out = {};
    for (const kv of String(raw || '').split('&').filter(Boolean)) {
      const [k, v = ''] = kv.split('=');
      try { out[decodeURIComponent(k)] = decodeURIComponent(v.replace(/\+/g, ' ')); } catch { out[k] = v; }
    }
    return out;
  }
  let recoProjet = '';   // projet auquel la recommandation est destinée (paramètre « projet » de l'adresse)
  let recoSans = '';   // fonctions hors du besoin, « visio.camera » : proposées décochées
  let recoModele = null;   // installation classique d'où l'on vient (« Régler en détail ») : { id, deja }
  function recoHash(answers, extra = {}) {
    const all = Object.assign(recoProjet ? { projet: recoProjet } : {}, recoModele ? { modele: recoModele.id, deja: recoModele.deja } : {}, recoSans ? { sans: recoSans } : {}, answers, extra);
    const qs = Object.entries(all).filter(([, v]) => v !== undefined && v !== null && v !== '')
      .map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
    return '#/recommander' + (qs ? '?' + qs : '');
  }
  /** Question à deux choix cumulables (réponse « deux ») : les deux choix seuls, sinon null. */
  const recoCumul = q => { const o = q.options || []; return o.length === 3 && o.some(x => x.id === 'deux') ? o.filter(x => x.id !== 'deux') : null; };
  /** Réponse lisible pour le récapitulatif et le devis. */
  function recoAnswerLabel(q, v) {
    if (q.type === 'nombre') return RE().fmtNum(v) + (q.unite ? ' ' + q.unite : '');
    if (q.type === 'liste') return String(v).split('-').map(x => Number(x) ? x : 'selon la salle').join(', ') + (q.unite && /[1-9]\d*$/.test(v) ? ' ' + q.unite : '');
    if (recoCumul(q) && v === 'deux') return recoCumul(q).map((o, i) => i ? o.label.charAt(0).toLowerCase() + o.label.slice(1) : o.label).join(' et ');
    const o = (q.options || []).find(x => x.id === v);
    return o ? o.label : String(v);
  }
  /** Produits de la même famille (pour remplacer une ligne). */
  function recoAlternatives(pid, brand) {
    const pr = pid && state.products.get(pid);
    if (!pr || !pr.family) return [];
    const okBrand = p => !brand || String(p.brand).toLowerCase() === String(brand).toLowerCase();
    const typeKey = t => String(t || '').toLowerCase().split(/[ ,(·]/)[0];
    return [...state.products.entries()].filter(([id, p]) => id !== pid && p.family === pr.family && okBrand(p))
      .map(([id, p]) => [id, p, typeKey(p.type) === typeKey(pr.type)])
      .sort((a, b) => (b[2] - a[2]) || productLabel(a[1]).localeCompare(productLabel(b[1]), 'fr'));
  }
  const recoKeep = new Set();   // appareils recochés alors que la salle a déjà l'équivalent
  /** Ligne décochée : à la main, ou parce que la salle a déjà l'équivalent. */
  const recoOff = (key, it) => it.couvert ? !recoKeep.has(key) : recoSkip.has(key);
  const recoSet = (key, it, on) => { const s = it.couvert ? recoKeep : recoSkip; if (on === !!it.couvert) s.add(key); else s.delete(key); };
  const recoSkip = new Set();   // appareils décochés (le temps de la session)
  const recoSkipKey = (answers, n, m, it) => [recoProjet, JSON.stringify(answers), n.id, m.titre, it.key || it.libelle || it.product].join('|');
  const recoQty = {};     // réponses → { niveau|bloc:règle:ligne → quantité choisie } (le temps de la session)
  let recoFocus = '';
  const recoSwaps = {};   // niveau|bloc:règle:ligne → produit choisi (le temps de la session)

  /* ---------------------------------------------------------------------
     Synoptique de câblage généré à partir des liaisons de reco.json :
     une colonne par zone, une boîte par équipement, les liaisons entre
     zones tracées en équerre (lignes derrière les boîtes), les liaisons
     internes à une zone listées dans le tableau.
     --------------------------------------------------------------------- */
  const SYN_COLORS = ['#878a94', '#56a7d5', '#e0823d', '#2fb57a', '#9a7fe0', '#d4a72c', '#d75c8a', '#4fb3b3'];
  const xmlEsc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const cut = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
  function recoItemName(it) {
    const pr = it.product && state.products.get(it.product);
    const name = pr ? productLabel(pr) : (it.libelle || it.product || '?');
    return it.salle && !/salle/i.test(name) ? name + ' · salle ' + it.salle : name;
  }
  function recoItemShort(it) {
    const pr = it.product && state.products.get(it.product);
    return pr ? pr.model : (it.libelle || it.product || '?').replace(/^Yealink /, '');
  }
  function recoItemSub(it) {
    const pr = it.product && state.products.get(it.product);
    const incl = it.inclus ? state.products.get(it.inclus) : null;
    if (it.inclus) return 'inclus · ' + (incl ? incl.model : it.inclus);
    return (it.qty > 1 ? it.qty + ' × ' : '') + (pr ? pr.type : 'hors catalogue');
  }
  function buildSynoptic(data, r) {
    const zones = (r.zones || data.zones || []).filter(z => r.modules.some(m => m.items.some(it => it.zone === z.id)));
    if (!zones.length || !r.liaisons.length) return null;
    const BW = 184, BH = 44, STEP = 56, COLW = 216, GUT = 88, M = 16, TOP = 24, HEAD = 36, ZGAP = 20;
    // colonnes : salles impaires à gauche, zones communes au centre, salles paires à droite (chaque salle touche la baie) ;
    // sans salles, une colonne par zone
    const hasRooms = zones.some(z => z.salle);
    const columns = hasRooms
      ? [zones.filter(z => z.salle && z.salle % 2 === 1), zones.filter(z => !z.salle), zones.filter(z => z.salle && z.salle % 2 === 0)].filter(c => c.length)
      : zones.map(z => [z]);
    const boxes = [];
    const byKey = new Map();
    const zoneRects = [];
    let maxBottom = 0;
    columns.forEach((colZones, ci) => {
      let y0 = TOP;
      for (const z of colZones) {
        let row = 0;
        for (const m of r.modules) for (const it of m.items) {
          if (it.zone !== z.id) continue;
          const b = { it, ci, x: M + ci * (COLW + GUT) + (COLW - BW) / 2, y: y0 + HEAD + row * STEP, deg: 0 };
          boxes.push(b); byKey.set(it, b); row++;
        }
        const zh = HEAD + row * STEP + 4;
        zoneRects.push({ z, x: M + ci * (COLW + GUT), y: y0, h: zh });
        y0 += zh + ZGAP;
      }
      maxBottom = Math.max(maxBottom, y0 - ZGAP);
    });
    const zoneH = maxBottom - TOP;
    const cross = r.liaisons.filter(l => byKey.has(l.de) && byKey.has(l.vers) && byKey.get(l.de).ci !== byKey.get(l.vers).ci);
    const internal = r.liaisons.length - cross.length;
    for (const l of cross) { byKey.get(l.de).deg++; byKey.get(l.vers).deg++; }
    // routage : une voie par « moyeu » (l'extrémité la plus reliée) dans la gouttière voisine de l'autre extrémité
    const gutters = new Map();
    const routes = cross.map(l => {
      let hub = byKey.get(l.vers), leaf = byKey.get(l.de);
      if (leaf.deg > hub.deg || (leaf.deg === hub.deg && leaf.y < hub.y && false)) [hub, leaf] = [leaf, hub];
      const right = hub.ci > leaf.ci;
      const g = right ? leaf.ci : leaf.ci - 1;    // gouttière à droite de la colonne g
      if (!gutters.has(g)) gutters.set(g, []);
      const lanes = gutters.get(g);
      if (!lanes.includes(hub)) lanes.push(hub);
      return { l, hub, leaf, right, g };
    });
    for (const lanes of gutters.values()) lanes.sort((a, b) => a.y - b.y);
    const laneX = (g, hub, right) => {
      const lanes = gutters.get(g); const n = lanes.length; const i = lanes.indexOf(hub);
      const gx0 = M + g * (COLW + GUT) + COLW, sp = Math.min(12, (GUT - 24) / Math.max(1, n - 1));
      // la voie la plus proche du moyeu pour le moyeu le plus haut côté leaf : ordre simple, centré
      const start = gx0 + GUT / 2 - sp * (n - 1) / 2;
      return Math.round(right ? start + sp * (n - 1 - i) : start + sp * i);
    };
    const W = M * 2 + columns.length * COLW + (columns.length - 1) * GUT;
    const types = data.types_liaison || {};
    const usedTypes = [...new Set(cross.map(l => l.type))];
    const legendY = TOP + zoneH + 28;
    const H = legendY + Math.ceil(usedTypes.length / 3) * 22 + (internal ? 22 : 0) + 12;
    const color = l => SYN_COLORS[(types[l.type] && types[l.type].couleur) || 0] || SYN_COLORS[0];
    const P = [];
    const model = { W, H, zones: [], paths: [], boxes: [], legend: [], note: null };
    P.push('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" font-family="Inter, system-ui, sans-serif" font-size="13" role="img" aria-label="Synoptique de câblage">');
    P.push('<rect width="' + W + '" height="' + H + '" fill="var(--surface, #151518)"/>');
    for (const zr of zoneRects) {
      P.push('<rect x="' + zr.x + '" y="' + zr.y + '" width="' + COLW + '" height="' + zr.h + '" rx="8" fill="var(--surface-2, #1b1b1f)" stroke="var(--line-strong, #3a3b40)"/>');
      model.zones.push({ x: zr.x, y: zr.y, w: COLW, h: zr.h, label: cut(zr.z.label, 26) });
      P.push('<text x="' + (zr.x + 16) + '" y="' + (zr.y + 23) + '" font-weight="600" fill="var(--text, #ebedf3)">' + xmlEsc(cut(zr.z.label, 26)) + '</text>');
    }
    for (const { l, hub, leaf, right, g } of routes) {
      const lx = laneX(g, hub, right);
      const ly = leaf.y + BH / 2 + (leaf.y === hub.y ? 0 : 6), hy = hub.y + BH / 2 - (leaf.y === hub.y ? 0 : 6);   // décalés : une sortie ne se confond pas avec l'arrivée d'un autre moyeu
      const lxEdge = right ? leaf.x + BW : leaf.x, hxEdge = right ? hub.x : hub.x + BW;
      const d = 'M' + lxEdge + ' ' + ly + 'H' + lx + 'V' + hy + 'H' + hxEdge;
      model.paths.push({ pts: [[lxEdge, ly], [lx, ly], [lx, hy], [hxEdge, hy]], color: color(l), dashed: !!l.over });
      P.push('<path d="' + d + '" fill="none" stroke="' + color(l) + '" stroke-width="2"' + (l.over ? ' stroke-dasharray="6 4"' : '') + '><title>' + xmlEsc(recoItemName(l.de) + ' → ' + recoItemName(l.vers) + ' · ' + l.typeLabel + (l.longueur !== undefined ? ' · ' + RE().fmtNum(l.longueur, 0) + ' m' : '')) + '</title></path>');
    }
    for (const b of boxes) {
      model.boxes.push({ x: b.x, y: b.y, w: BW, h: BH, title: cut(recoItemShort(b.it), 23), sub: cut(recoItemSub(b.it), 27) });
      P.push('<g><rect x="' + b.x + '" y="' + b.y + '" width="' + BW + '" height="' + BH + '" rx="8" fill="var(--surface, #151518)" stroke="var(--line-strong, #3a3b40)" stroke-width="1.25"/>');
      P.push('<text x="' + (b.x + 12) + '" y="' + (b.y + 18) + '" font-weight="600" fill="var(--text, #ebedf3)">' + xmlEsc(cut(recoItemShort(b.it), 23)) + '</text>');
      P.push('<text x="' + (b.x + 12) + '" y="' + (b.y + 34) + '" font-size="11.5" fill="var(--muted, #878a94)">' + xmlEsc(cut(recoItemSub(b.it), 27)) + '</text></g>');
    }
    usedTypes.forEach((t, i) => {
      const x = M + (i % 3) * 230, y = legendY + Math.floor(i / 3) * 22;
      P.push('<line x1="' + x + '" y1="' + (y - 4) + '" x2="' + (x + 24) + '" y2="' + (y - 4) + '" stroke="' + color({ type: t }) + '" stroke-width="2"/>');
      model.legend.push({ x, y, color: color({ type: t }), label: cut((types[t] && types[t].label) || t, 30) });
      P.push('<text x="' + (x + 32) + '" y="' + y + '" font-size="11.5" fill="var(--text-2, #b4b7c0)">' + xmlEsc(cut((types[t] && types[t].label) || t, 30)) + '</text>');
    });
    if (internal) model.note = { x: M, y: legendY + Math.ceil(usedTypes.length / 3) * 22, text: internal + ' liaison' + (internal > 1 ? 's' : '') + ' à l’intérieur d’une zone : voir la liste des liaisons. Trait pointillé : longueur dépassée.' };
    if (internal) P.push('<text x="' + M + '" y="' + (legendY + Math.ceil(usedTypes.length / 3) * 22) + '" font-size="11.5" fill="var(--muted, #878a94)">' + internal + ' liaison' + (internal > 1 ? 's' : '') + ' à l’intérieur d’une zone : voir le tableau. Trait pointillé : longueur dépassée.</text>');
    P.push('</svg>');
    return { svg: P.join(''), width: W, model };
  }

  async function renderReco(route) {
    showView('reco');
    const box = $('#reco-root');
    let data, outils = {};
    try {
      if (!RE()) await loadScript('reco-engine.js', 'DIAGSAV_RECO');
      data = await loadJson('data/reco.json');
    } catch (err) { renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Trouver le matériel' }]); return loadError(box, 'Le fichier des recommandations (data/reco.json)', err); }
    if (state.preview && state.previewReco) data = state.previewReco;
    try { outils = await loadJson('data/outils.json'); } catch (err) { console.warn('[DIAG·SAV] outils.json indisponible : contrôles PoE et longueurs ignorés', err); }
    let connectique = null;
    try { connectique = await loadJson('data/connectique.json'); } catch (err) { console.warn('[DIAG·SAV] connectique.json indisponible : contrôle des ports ignoré', err); }
    if (state.preview && state.previewConn) connectique = state.previewConn;
    let cat = null;
    try { cat = await loadCatalogue(); } catch (err) { console.warn('[DIAG·SAV] catalogue indisponible : contrôle réseau limité', err); }
    if (state.recoChecked !== data) {
      state.recoChecked = data;
      state.recoIssues = validateReco(data);
      if (state.recoIssues.length) console.warn('[DIAG·SAV] Anomalies dans reco.json :\n- ' + state.recoIssues.join('\n- '));
    }
    const E = RE();
    if (!(data.questions || []).length) {
      renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Trouver le matériel' }]);
      box.replaceChildren(h('div', { class: 'empty' }, 'Aucune recommandation n\'est encore configurée (data/reco.json).'));
      return;
    }
    const params = Object.assign({}, route.params || {});
    const parent = (data.questions || []).find(q => (q.avec || []).includes(params.q) && q.id in params);
    if (parent) params.q = parent.id;   // réponse complémentaire : se modifie dans l'étape qui la porte
    let projets = null;
    try { projets = await loadProjets(); } catch (err) { console.error('[DIAG·SAV] projets :', err); }
    const lien = projets && params.projet ? projets.get(params.projet) : null;
    recoProjet = lien ? lien.id : '';
    let salle = null;
    if (params.modele && !lien) try { salle = (await loadJson('data/modeles.json')).modeles.find(m => m.id === params.modele) || null; } catch (err) { console.warn('[DIAG·SAV] modeles.json indisponible', err); }
    recoSans = lien && /^[a-z]+(\.[a-z]+)*$/.test(params.sans || '') ? params.sans : '';
    recoModele = salle ? { id: salle.id, deja: params.deja || '', nom: salle.titre, garde: ((await loadJson('data/modeles.json')).presents || []).filter(x => salle.presents.includes(x.id) && (params.deja || '').split(',').includes(x.id)) } : null;
    // réponses : seulement celles des questions visibles, dans l'ordre
    const raw = E.cleanAnswers(data, params);
    const answers = {};
    for (const q of E.questions(data)) {
      // lien ou projet enregistré avant l'ajout de cette étape (la suite est déjà répondue) : réponse neutre
      if (!(q.id in raw) && q.passe && E.questions(data).slice(E.questions(data).indexOf(q) + 1).some(x => !x.optionnelle && x.id in raw)) raw[q.id] = q.passe;
      if (!(q.id in raw)) continue;
      if (!E.test(q.si, { values: answers, params: data.parametres || {} })) continue;
      answers[q.id] = raw[q.id];
    }
    const visible = E.visibleQuestions(data, answers, params.q);
    const pending = visible.filter(q => !(q.id in answers));
    const asked = visible.find(q => q.id === params.q), editing = asked && asked.id in answers ? asked : null;
    const current = asked || pending[0] || null;
    const answered = visible.filter(q => q.id in answers);
    const niveaux = data.niveaux || [];
    const nivSel = niveaux.some(n => n.id === params.n) ? params.n : ((niveaux[1] || niveaux[0] || {}).id);
    const canonical = recoHash(answers, asked ? { q: asked.id } : (current ? {} : { n: params.n && nivSel === params.n ? nivSel : undefined }));
    if (location.hash !== canonical) history.replaceState(null, '', canonical);

    renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Projets', href: '#/projets' }, ...(lien ? [{ label: lien.nom, href: '#/projets/' + lien.id + '/materiel' }] : []), { label: 'Trouver le matériel', href: recoHash({}, { modele: '', deja: '' }) },
      ...(current ? [{ label: current.label || 'Question' }] : [{ label: 'Configuration' }])]);

    // retour à la salle, avec ses dimensions actuelles
    const retour = cls => h('a', { class: cls, href: '#/modeles/' + salle.id + '?' + ['longueur', 'largeur'].filter(k => k in answers).map(k => k + '=' + answers[k]).concat(recoModele.deja ? 'deja=' + recoModele.deja : []).join('&') }, '← Revenir à « ' + salle.titre + ' »');
    // une question complétée par une autre (« avec ») se retire en même temps qu'elle
    const recule = a => { const l = Object.entries(a), last = l.pop(), chef = (data.questions || []).find(q => (q.avec || []).includes(last[0]) && q.id in a); return Object.fromEntries(l.filter(([k]) => !chef || (k !== chef.id && !chef.avec.includes(k)))); };
    const recap = answered.length ? h('ol', { class: 'reco-recap' }, answered.map(q => h('li', null,
      h('a', { href: recoHash(answers, { q: q.id }), title: 'Modifier cette réponse', 'aria-current': editing === q ? 'step' : null },
        h('span', { class: 'reco-recap__q' }, q.label || q.texte), h('span', { class: 'reco-recap__a' }, recoAnswerLabel(q, answers[q.id])))))) : null;

    let stage;
    const depart = current && current.id === 'type' && !state.preview && projets;
    if (depart) stage = recoDepart(current, projets, lien, answers);
    else if (current) stage = recoQuestion(data, current, answers, visible, !!editing, lien ? projets.prevus(lien) : []);
    else stage = await recoResult(data, answers, { outils, cat, connectique, niveaux, nivSel, projets, lien });

    box.replaceChildren(...[
      lien ? h('a', { class: 'btn reco-back', href: '#/projets/' + lien.id + '/' + projets.onglet(lien.id) }, '← Revenir au projet') : salle ? retour('btn reco-back') : null,
      h('div', { class: 'phead' },
        h('h1', { class: 'phead__title' }, 'Trouver le matériel')),
      state.recoIssues.length ? h('p', { class: 'reco-warn' }, '⚠ ' + state.recoIssues.length + ' anomalie(s) dans data/reco.json (détail dans la console).') : null,
      h('div', { class: current ? 'reco' : 'reco reco--result' },
        h('div', { class: 'reco__main' }, stage,
          h('div', { class: 'diag__controls' },
            salle && !current ? retour('btn btn--ghost') : answered.length && !editing ? h('a', { class: 'btn btn--ghost', href: recoHash(recule(answers)) }, '← Étape précédente') : null,
            editing ? h('a', { class: 'btn btn--ghost', href: recoHash(answers) }, '← Annuler la modification') : null,
            answered.length ? h('a', { class: 'btn btn--ghost', href: recoHash({}, { modele: '', deja: '' }) }, '↺ Recommencer') : null)),
        recap ? h('aside', { class: 'reco__aside' }, h('h2', { class: 'reco-aside__title' }, 'Vos réponses'), recap) : null)
    ].filter(Boolean));
    // après un changement de niveau, le choix garde la position et le clavier
    const step = recoFocus && [...box.querySelectorAll('[data-step]')].find(x => x.dataset.step === recoFocus);
    recoFocus = '';
    const heading = step || (recoPick && box.querySelector('.' + recoPick + ' [aria-current]')) || box.querySelector('[data-focus]');
    recoPick = '';
    if (heading) heading.focus({ preventScroll: true });
  }

  /** Départ : une seule salle se règle sur la page Besoin d'un projet ; le reste passe par les questions. */
  function recoDepart(q, projets, lien, answers) {
    const carte = (label, dessin, go) => h('li', null, h('button', { type: 'button', class: 'reco-forme', onclick: go }, h('i', { 'aria-hidden': 'true' }, dessin), h('span', null, label)));
    const formes = projets.formes.map(([g, l]) => { const c = carte(l, null, () => projets.partir(g, lien)); loadModeles().then(async M => { c.querySelector('i').append(await M.forme(g)); }).catch(err => console.warn('[DIAG·SAV] modèles :', err)); return c; });
    return h('section', { class: 'reco-depart' },
      h('h2', { class: 'mod-h', tabindex: '-1', 'data-focus': true }, 'Une salle'), h('p', { class: 'pj-partie__aide' }, 'Vous réglez ses dimensions et ses usages, puis le matériel est proposé.'), h('ul', { class: 'reco-formes' }, formes),
      h('h2', { class: 'mod-h' }, 'Autre installation'), h('ul', { class: 'reco-formes reco-formes--texte' }, q.options.filter(o => !['conf', 'reunion'].includes(o.id)).map(o => h('li', null, h('a', { class: 'btn', href: recoHash({ type: o.id }), 'aria-current': answers.type === o.id ? 'true' : null }, o.label)))));
  }
  let recoPick = '';
  function recoQuestion(data, q, answers, visible, editing, place = []) {
    const others = Object.fromEntries(Object.entries(answers).filter(([k]) => k !== q.id));
    const env = { values: answers, params: data.parametres || {} }, plusTard = id => (data.questions || []).find(x => x.id === id), chefs = visible.filter(x => !visible.some(y => (y.avec || []).includes(x.id))), avec = (q.avec || []).map(plusTard).filter(Boolean);
    const ok = (x, v) => RE().test(x.si, { values: Object.assign({}, answers, { [q.id]: v }), params: env.params });
    const go = (v, plus = {}) => navigate(recoHash(editing ? Object.assign({}, answers, { [q.id]: v }, plus) : Object.assign(others, { [q.id]: v }, plus)));
    const idx = chefs.indexOf(q) + 1;
    /* Précisions facultatives de la même étape : pastilles pour un nombre, listes pour les marques. */
    const choixDe = (x, vide, l) => h('fieldset', { class: 'reco-avec', dataset: { q: x.id } }, h('legend', null, x.texte),
      (vide ? [['', vide], ...l] : l).map(([v, label]) => h('label', null, h('input', { type: 'radio', name: 'avec-' + x.id, value: v, checked: v === String(answers[x.id] == null ? (vide ? '' : l[0][0]) : answers[x.id]) }), h('span', null, label))));
    const nombres = avec.filter(x => x.type === 'nombre'), liste = avec.find(x => x.type === 'liste'), marques = avec.filter(x => x.type === 'choix');
    const groupes = avec.length ? h('div', { class: 'reco-plus' },
      nombres.map(x => choixDe(x, x.id === 'taille_ecran' ? 'Selon la salle' : q.id === 'camera' ? '' : 'Selon le niveau', [...new Set([...x.choix, answers[x.id]])].filter(Boolean).sort((a, b) => a - b).map(v => [String(v), RE().fmtNum(v) + (x.unite ? ' ' + x.unite : '')]).concat(liste && liste.pour === x.id ? [['liste', 'Une taille par écran']] : []))),
      liste ? h('div', { class: 'reco-liste', dataset: { q: liste.id }, role: 'group', 'aria-label': liste.texte }) : null,
      marques.length ? h('fieldset', { class: 'reco-marques' }, h('legend', null, 'Une marque par type de produit'), marques.map(x => h('label', { dataset: { q: x.id } }, h('span', null, x.label),
        h('select', { name: 'avec-' + x.id }, h('option', { value: '' }, 'Sans préférence'), x.options.map(o => h('option', { value: o.id, selected: answers[x.id] === o.id }, o.label)))))) : null) : null;
    /* Une taille par écran : une liste déroulante par appareil, selon le nombre saisi. */
    const lignes = liste ? String(answers[liste.id] || '').split('-') : [];
    const etaler = v => {
      const box = groupes.querySelector('.reco-liste'), radio = groupes.querySelector('input[value="liste"]'), base = avec.find(x => x.id === liste.pour), n = ok(liste, v) ? Math.min(20, Math.floor(v)) : 0;
      if (radio.checked && !n) groupes.querySelector('[name="' + radio.name + '"][value=""]').checked = true;
      radio.parentElement.hidden = !n; box.hidden = !radio.checked;
      if (box.children.length !== n) box.replaceChildren(...Array.from({ length: n }, (_, i) => h('label', null, h('span', null, 'Écran ' + (i + 1)),
        h('select', { onchange: ev => { lignes[i] = ev.target.value; } }, h('option', { value: '0' }, 'Selon la salle'), [...new Set([...base.choix, Number(lignes[i]) || 0])].filter(Boolean).sort((a, b) => a - b).map(t => h('option', { value: String(t), selected: Number(lignes[i]) === t ? true : null }, t + ' ' + base.unite))))));
    };
    if (liste) {
      if (answers[liste.id]) groupes.querySelector('input[value="liste"]').checked = true;
      groupes.addEventListener('change', ev => {
        if (ev.target.type !== 'radio') return;
        // on part de la taille commune déjà choisie, puis on change écran par écran
        if (ev.target.value === 'liste') { const box = groupes.querySelector('.reco-liste'); box.replaceChildren(); etaler(Number(body.querySelector('#reco-num').value)); }
        else { lignes.length = 0; for (let i = 0; i < 20; i++) lignes.push(ev.target.value || '0'); groupes.querySelector('.reco-liste').hidden = true; }
      });
    }
    const montrer = v => { avec.forEach(x => { if (x !== liste) groupes.querySelector('[data-q="' + x.id + '"]').hidden = !ok(x, v); }); if (liste) etaler(v); };
    const lire = v => {
      const r = lireAvec(v);
      if (!liste) return r;
      const l = groupes.querySelector('input[value="liste"]').checked && ok(liste, v) ? [...groupes.querySelectorAll('.reco-liste select')].map(x => x.value) : [];
      const meme = l.length && l.every(x => x === l[0]);   // toutes pareilles : une seule réponse suffit
      return Object.assign(r, { [liste.pour]: l.length ? (meme && Number(l[0])) || undefined : r[liste.pour], [liste.id]: l.length && !meme ? l.join('-') : undefined });
    };
    const lireAvec = v => Object.fromEntries(avec.filter(x => x !== liste).map(x => { const el = groupes.querySelector('[name="avec-' + x.id + '"]' + (x.type === 'nombre' ? ':checked' : '')), t = ok(x, v) && el ? el.value : ''; return [x.id, t === '' ? undefined : x.type === 'nombre' ? Number(t) : t]; }));
    let body;
    const cumul = recoCumul(q);
    if (cumul) {
      const pris = answers[q.id], err = h('p', { class: 'reco-num__err', role: 'alert' });
      body = h('form', { class: 'reco-num', onsubmit: ev => { ev.preventDefault(); const l = [...body.querySelectorAll('input:checked')].map(x => x.value); if (!l.length) { err.textContent = 'Cochez au moins un choix.'; return; } go(l.length > 1 ? 'deux' : l[0]); } },
        h('fieldset', { class: 'mod-deja pj-visio' }, h('legend', null, 'Un choix ou les deux'), cumul.map((o, i) => h('label', { class: 'mod-tick' }, h('input', { type: 'checkbox', name: 'reco-cumul', value: o.id, checked: pris ? pris === o.id || pris === 'deux' : !i }), h('span', null, o.label)))),
        err, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Valider →'));
    } else if (avec.length && q.type === 'choix') {
      const opts = q.options.filter(o => RE().test(o.si, env)), sug = place.length || !RE().suggest ? null : RE().suggest(data, q, answers);
      const cur = answers[q.id] || opts[0].id;
      body = h('form', { class: 'reco-num', onsubmit: ev => { ev.preventDefault(); const c = body.querySelector('input[name="reco-choix"]:checked'), v = c ? c.value : opts[0].id; go(v, lire(v)); } },
        opts.length > 1 ? h('fieldset', { class: 'reco-choix' + (opts.some(o => o.detail) ? '' : ' reco-choix--court') }, h('legend', { class: 'visually-hidden' }, q.texte), opts.map(o => h('label', null,
          h('input', { type: 'radio', name: 'reco-choix', value: o.id, checked: o.id === cur, onchange: () => montrer(o.id) }),
          h('span', null, h('b', null, o.label), o.detail ? h('small', null, o.detail) : null, sug && sug.option === o.id ? h('small', null, 'Conseillé') : null)))) : null,
        groupes, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Valider →'));
      montrer(cur);
    } else if (q.type === 'nombre') {
      const val = q.id in answers ? answers[q.id] : RE().proposal(data, q, answers);
      const input = h('input', { class: 'reco-num__input', type: 'number', inputmode: 'decimal', id: 'reco-num', step: 'any',
        min: q.min != null ? String(q.min) : null, max: q.max != null ? String(q.max) : null, value: String(val), required: true, oninput: () => { if (liste && Number(input.value) >= 1) montrer(Number(input.value)); } });
      const err = h('p', { class: 'reco-num__err', role: 'alert' });
      if (avec.length) montrer(Number(val) || 1);
      body = h('form', { class: 'reco-num', novalidate: true, onsubmit: ev => {
        ev.preventDefault();
        const n = Number(String(input.value).replace(',', '.'));
        if (input.value === '' || !isFinite(n)) { err.textContent = 'Indiquez un nombre.'; input.focus(); return; }
        if (q.min != null && n < q.min) { err.textContent = 'Minimum : ' + RE().fmtNum(q.min) + (q.unite ? ' ' + q.unite : '') + '.'; input.focus(); return; }
        if (q.max != null && n > q.max) { err.textContent = 'Maximum : ' + RE().fmtNum(q.max) + (q.unite ? ' ' + q.unite : '') + '.'; input.focus(); return; }
        go(n, lire(n));
      } },
        h('label', { class: 'visually-hidden', for: 'reco-num' }, q.texte),
        h('div', { class: 'reco-num__row' }, input, q.unite ? h('span', { class: 'reco-num__unit' }, q.unite) : null,
          avec.length ? null : h('button', { type: 'submit', class: 'btn btn--primary' }, 'Valider →')),
        err,
        avec.length ? [groupes, h('button', { type: 'submit', class: 'btn btn--primary' }, 'Valider →')] : null);
    } else {
      let sug = RE().suggest ? RE().suggest(data, q, answers) : null;
      // salle déjà équipée : la marque en place passe d'abord
      const own = (q.options || []).map(o => [o, place.filter(x => o.marque && x.marque === o.marque)]).filter(x => x[1].length).sort((a, b) => b[1].length - a[1].length)[0];
      if (own) sug = { option: own[0].id, label: own[0].label, raison: (own[1].every(x => x.demande) ? 'Le client demande ' : 'La salle a déjà ') + own[1].map(x => x.nom).join(', ') + '.' };
      body = h('ul', { class: 'options', role: 'list' }, (q.options || []).map((o, i) => h('li', null,
        h('button', { type: 'button', class: 'option', dataset: { index: String(i) }, 'aria-pressed': answers[q.id] === o.id ? 'true' : null, onclick: () => go(o.id) },
          h('span', { class: 'option__key', 'aria-hidden': 'true' }, String(i + 1)),
          h('span', null, o.label, sug && sug.option === o.id ? h('span', { class: 'option__badge' }, 'Suggéré') : null),
          h('span', { class: 'option__arrow', 'aria-hidden': 'true' }, '→')))));
      if (sug) body = h('div', null,
        h('div', { class: 'reco-sugg', role: 'note' },
          h('p', { class: 'reco-sugg__title' }, 'Suggestion : ', h('strong', null, sug.label)),
          h('p', { class: 'reco-sugg__why' }, sug.raison)),
        body);
    }
    return h('article', { class: 'panel question' },
      h('header', { class: 'panel__head' }, h('span', { class: 'panel__tag' }, 'Étape ' + idx + '/' + chefs.length), h('span', null, q.label || 'Question')),
      h('div', { class: 'panel__body' },
        h('h2', { class: 'question__text', tabindex: '-1', 'data-focus': true }, q.texte),
        q.ou ? h('div', { class: 'reco-ou', role: 'group', 'aria-label': 'Manière d\'indiquer la taille' },
          [['longueur', 'Longueur et largeur'], ['superficie_salle', 'Superficie']].map(([id, label]) => {
            const on = (q.id === 'superficie_salle') === (id === 'superficie_salle'), rest = Object.fromEntries(Object.entries(answers).filter(([k]) => !['longueur', 'largeur', 'superficie_salle'].includes(k)));
            return h('a', { class: 'reco-ou__item', href: on ? location.hash : recoHash(rest, { q: id }), 'aria-current': on ? 'true' : null }, label);
          })) : null,
        q.aide ? h('p', { class: 'question__help' }, RE().fill(q.aide, { values: answers, params: data.parametres || {} })) : null,
        body));
  }

  const ALERT_UI = { erreur: ['high', '!', 'Bloquant'], alerte: ['moderate', '!', 'À vérifier'], info: ['low', 'i', 'Info'], ok: ['ok', '✓', 'OK'] };

  async function recoResult(data, answers, { outils, cat, connectique, niveaux, nivSel, projets, lien }) {
    const E = RE();
    const sig = JSON.stringify(answers), quantites = recoQty[sig] || (recoQty[sig] = {});
    const ctx = { products: state.products, catalogue: cat, outils, connectique, swaps: recoSwaps, quantites };
    const configs = niveaux.map(n => ({ n, r: E.compute(data, answers, n.id, ctx) }));
    /* Salle déjà équipée : ce qui est en place est déduit, ou décoche l'équivalent proposé. court : fonctions en place qui ne suffisent pas. */
    const place = !projets ? [] : lien ? projets.prevus(lien) : recoModele ? projets.enPlaceModele(recoModele.garde) : [];
    const hors = recoSans && projets ? recoSans.split('.') : [];
    const deduire = ({ n, r }, court = new Set()) => {
      for (const m of r.modules) for (const it of m.items) {
        if (it.inclus || !it.product) continue;
        const roles = projets.rolesDe(it.product);
        if (hors.length && roles.length && roles.every(x => hors.includes(x))) { it.voulu = it.voulu || it.qty; it.couvert = true; it.deja = 'Pas dans le besoin'; continue; }
        const voir = ['ecran', 'projecteur'], here = place.filter(x => !x.accessoire && x.roles.some(y => roles.includes(y) || ((x.existant || x.demande) && voir.includes(y) && roles.some(z => voir.includes(z)))));   // un écran gardé remplace aussi le vidéoprojecteur proposé
        it.voulu = it.voulu || it.qty; it.couvert = false; it.deja = '';
        if (!here.length) continue;
        const asked = here.filter(x => x.demande);
        if (asked.length && !roles.some(x => court.has(x))) { it.couvert = true; it.deja = 'Demandé par le client : ' + asked.map(x => (x.qte > 1 ? x.qte + ' ' : '') + x.nom).join(', '); continue; }
        const same = here.find(x => x.id === it.product), noms = [...new Set(here.map(x => (x.qte > 1 ? x.qte + ' ' : '') + x.nom))].join(', ');
        if (same && same.qte < it.voulu) {
          it.deja = same.qte + ' déjà sur place, ' + it.voulu + ' conseillés';
          if (!((n.id + '|' + it.key) in quantites)) it.qty = it.voulu - same.qte;
        } else if (roles.some(x => court.has(x))) it.deja = 'En plus de ' + noms + ', insuffisant seul';
        else { it.couvert = true; it.deja = 'Déjà sur place : ' + noms; }
      }
    };
    if (place.length || hors.length) configs.forEach(c => deduire(c));
    /* Une proposition doit marcher telle quelle : ce qui est trop juste est remplacé avant l'affichage. Les choix faits à la main sont gardés. */
    const rendreCoherent = async c => {
      if (!projets || (c.r.liaisons || []).length) return;
      const l = c.r.modules.flatMap(m => m.items).filter(it => it.product && !it.inclus), main = it => (c.n.id + '|' + it.key) in recoSwaps || (c.n.id + '|' + it.key) in quantites;
      const { corrige } = await projets.simule(recoDossier(data, answers, c), lien, { rep: answers, choisis: l.filter(main).map(recoItemName) });
      for (const x of corrige) {
        const it = l.find(y => recoItemName(y) === x.de && !main(y));
        if (it && x.id) { it.product = it.original = x.id; it.qty = x.qte; it.why = ''; }
      }
    };
    try { for (const c of configs) await rendreCoherent(c); } catch (err) { console.warn('[DIAG·SAV] mise en cohérence :', err); }
    const calc = (configs[0] || { r: { calculs: [] } }).r.calculs;
    const params = data.parametres || {};
    const rerender = () => onRoute();

    const calcBlock = calc.length ? h('details', { class: 'reco-calc reco-calc--fold' },
      h('summary', null, 'Voir les calculs'),
      h('dl', { class: 'reco-calc__list' }, calc.map(c => h('div', { class: 'reco-calc__row' },
        h('dt', null, c.label, c.status === 'draft' ? h('span', { class: 'badge badge--draft', title: 'Repère à valider' }, 'À valider') : null),
        h('dd', null, h('strong', null, E.fmtNum(c.value, c.decimales) + (c.unite ? ' ' + c.unite : '')),
          c.source ? h('span', { class: 'reco-calc__src' }, c.source) : null)))),
      h('details', { class: 'reco-params' },
        h('summary', null, 'Repères utilisés (' + Object.keys(params).length + ')'),
        h('ul', null, Object.entries(params).map(([id, p]) => h('li', null,
          h('strong', null, (p.label || id) + ' : ' + E.fmtNum(p.valeur, 2) + (p.unite ? ' ' + p.unite : '')),
          p.status === 'draft' ? h('span', { class: 'badge badge--draft' }, 'À valider') : null,
          p.source ? h('span', { class: 'reco-calc__src' }, p.source) : null))))) : null;

    const brand = E.brandOf(data, answers);
    let simu = null;
    /* Choix des appareils à garder : case par ligne, décompte et ajout au projet */
    const kept = ({ n, r }) => r.modules.reduce((t, m) => t + m.items.filter(it => !it.inclus && !recoOff(recoSkipKey(answers, n, m, it), it)).length, 0);
    const addButton = cfg => {
      const b = h('button', { type: 'button', class: 'btn btn--primary', onclick: () => projets.fromReco(recoDossier(data, answers, cfg), recoHash(answers, { n: cfg.n.id }), lien, '', recoModele) });
      const upd = () => { const c = kept(cfg); b.textContent = (lien ? 'Ajouter au projet' : 'Créer un projet') + ' (' + c + ')'; b.disabled = !projets || !c; };
      upd();
      return b;
    };
    const withCheck = (n, m, it) => {
      it.skip = recoSkipKey(answers, n, m, it);
      const li = itemRow(n, it);
      if (it.inclus) return li;
      const key = it.skip, name = recoItemName(it);
      const box = h('input', { type: 'checkbox', checked: !recoOff(key, it), 'aria-label': 'Garder ' + name, onchange: () => { recoSet(key, it, box.checked); recoFocus = 'garder|' + key; rerender(); }, 'data-step': 'garder|' + key });
      li.classList.toggle('is-off', recoOff(key, it));
      li.querySelector('.reco-item__qty').replaceChildren(h('label', { class: 'reco-item__pick' }, box));
      const id = n.id + '|' + it.key, set = (d, sign) => {
        const v = it.qty + d;
        if (v < 1) { recoSet(key, it, false); recoFocus = 'garder|' + key; rerender(); return; }
        quantites[id] = v; recoSet(key, it, true); recoFocus = id + '|' + sign; rerender();
      };
      const step = (d, sign, label) => h('button', { type: 'button', 'data-step': id + '|' + sign, 'aria-label': label, onclick: () => set(d, sign) }, sign);
      li.querySelector('.reco-item__main').after(h('div', { class: 'pj-step', role: 'group', 'aria-label': 'Quantité de ' + name }, step(-1, '−', 'Un de moins'), h('span', { class: 'pj-step__n' }, String(it.qty)), step(1, '+', 'Un de plus')));
      return li;
    };
    /* Une ligne par appareil : nom, quantité, remplacement. Un clic sur le nom ouvre ses caractéristiques, sans quitter la page. */
    const itemRow = (n, it) => {
      const pr = it.product && state.products.get(it.product), swapKey = n.id + '|' + it.key;
      const change = id => { delete quantites[swapKey]; if (id === it.original) delete recoSwaps[swapKey]; else recoSwaps[swapKey] = id; rerender(); };
      const name = pr ? (projets ? h('button', { type: 'button', class: 'reco-item__name reco-item__open', onclick: () => projets.fiche(it.product, it.why, it.original ? { verbe: 'Remplacer par', actuel: 'Proposé', garder: true, parmi: [it.original, ...recoAlternatives(it.original, brand).map(a => a[0])], faire: y => change(y.id) } : null) }, productLabel(pr)) : h('span', { class: 'reco-item__name' }, productLabel(pr)))
        : h('span', { class: 'reco-item__name' + (it.product ? ' is-bad' : '') }, it.product ? '⚠ Produit inconnu : ' + it.product : it.libelle);
      const incl = it.inclus && state.products.get(it.inclus);
      const line = (cls, note, tool) => h('li', { class: 'reco-item' + cls }, h('span', { class: 'reco-item__qty' }, ''),
        h('div', { class: 'reco-item__main' }, name, note && note.length ? h('span', { class: 'reco-item__type' }, note) : null), tool || null);
      if (it.inclus) return line(' is-included', 'Inclus dans ' + (incl ? productLabel(incl) : it.inclus));
      if (!it.original) return line('', 'Hors catalogue');
      const alts = recoAlternatives(it.original, brand), first = productLabel(state.products.get(it.original) || { brand: '', model: it.original });
      const tool = alts.length ? h('span', { class: 'reco-swap' }, h('span', { 'aria-hidden': 'true' }, 'Remplacer ▾'), h('select', { 'aria-label': 'Remplacer ' + (pr ? productLabel(pr) : it.product) + ' par un produit de la même famille',
        onchange: ev => change(ev.target.value) },
        h('option', { value: it.original, selected: it.product === it.original ? true : null }, 'Proposé : ' + first),
        [['Même type', alts.filter(a => a[2])], ['Même famille', alts.filter(a => !a[2])]].filter(g => g[1].length).map(([lbl, list]) =>
          h('optgroup', { label: lbl }, list.map(([id, p]) => h('option', { value: id, selected: id === it.product ? true : null }, productLabel(p) + (projets && projets.capacite(id, true) ? ' (' + projets.capacite(id, true) + ')' : ''))))))) : null;
      const cap = projets && projets.capacite(it.product), left = cap && simu && !recoOff(it.skip, it) ? simu.reste(it.product) : '';
      return line('', [it.taille ? it.taille + ' pouces' : '', it.deja || '', it.product !== it.original ? 'Remplace ' + first : '', it.couvert && recoOff(it.skip, it) ? '' : cap, left].filter(Boolean).flatMap((t, i) => i ? [h('br'), t] : [t]), tool);
    };

    const alertList = list => h('ul', { class: 'reco-alerts' }, list.map(a => {
      const [sev, icon, word] = ALERT_UI[a.niveau] || ALERT_UI.info;
      return h('li', { class: 'reco-alert reco-alert--' + sev },
        h('span', { class: 'reco-alert__icon', 'aria-hidden': 'true' }, icon),
        h('span', null, h('span', { class: 'visually-hidden' }, word + ' : '), a.message, a.source ? h('span', { class: 'reco-calc__src' }, 'Source : ' + a.source) : null));
    }));
    /* Un seul niveau affiché : le choix se fait en haut */
    const pick = (where, cls, n, ...kids) => h('a', { class: cls, href: recoHash(answers, { n: n.id }), 'aria-current': n.id === nivSel ? 'true' : null, onclick: () => { recoPick = where; } }, ...kids);
    const size = r => r.modules.reduce((t, m) => t + m.items.reduce((u, it) => u + (it.inclus || it.couvert ? 0 : it.qty), 0), 0);
    const choice = h('nav', { class: 'reco-choice', 'aria-label': 'Niveau de la configuration' }, configs.map(({ n, r }) => pick('reco-choice', 'reco-choice__item', n,
      h('span', { class: 'reco-choice__name' }, n.label), n.description ? h('span', { class: 'reco-choice__desc' }, n.description) : null, h('span', { class: 'reco-choice__count' }, size(r) + ' équipements'))));
    const level = ({ n, r }) => h('section', { class: 'reco-level', 'data-level': n.id, 'aria-label': n.label }, r.modules.map(m => h('div', { class: 'reco-module' },
      h('h3', { class: 'reco-module__title' }, m.titre),
      m.items.length ? h('ul', { class: 'reco-items' }, m.items.map(it => withCheck(n, m, it))) : null,
      m.notes.map(t => h('p', { class: 'reco-module__note' }, t)))));
    const sel = configs.find(c => c.n.id === nivSel) || configs[0];
    const syn = sel ? recoWiring(data, sel) : null;
    // sans câblage détaillé (salles divisibles), on simule le projet : ports et PoE restants, appareils qui ne vont pas ensemble
    if (projets && sel && !(sel.r.liaisons || []).length) try {
      simu = await projets.simule(recoDossier(data, answers, sel), lien);
      const role = { switch: 'switch', micros: 'dsp', amplis: 'ampli' }, court = new Set(simu.points.filter(x => x.niveau === 'erreur').map(x => role[x.sur]).filter(x => x && place.some(y => y.roles.includes(x))));
      if (court.size) { deduire(sel, court); await rendreCoherent(sel); simu = await projets.simule(recoDossier(data, answers, sel), lien); }
    } catch (err) { console.warn('[DIAG·SAV] simulation :', err); }
    if (simu) {
      const points = simu.points;   // les ports et le PoE sont ceux du projet simulé
      sel.r.alerts = points.concat(sel.r.alerts.filter(a => !/PoE/.test(a.message) || /micros de table/.test(a.message)));
    }
    const checks = sel ? sel.r.alerts.filter(a => a.niveau !== 'ok').concat(sel.r.alerts.filter(a => a.niveau === 'ok')) : [];
    const swapped = Object.keys(recoSwaps).length;

    return h('article', { class: 'panel reco-result' },
      h('div', { class: 'panel__body' },
        h('h2', { class: 'result__title', tabindex: '-1', 'data-focus': true }, 'Configuration proposée'),
        h('p', { class: 'result__summary' }, place.length ? 'Ce qui est déjà en place ou demandé est décoché ou déduit. Ajustez, puis ajoutez le reste au projet.' : 'Ajustez les quantités, décochez ce qui ne vous sert pas, puis ajoutez le reste au projet.'),
        choice, sel ? level(sel) : null,
        checks.length ? h('section', { class: 'reco-common' }, h('h3', { class: 'block-title' }, 'Points à vérifier'), alertList(checks)) : null,
        syn, calcBlock,
        h('div', { class: 'result__footer' },
          swapped ? h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { for (const k of Object.keys(recoSwaps)) delete recoSwaps[k]; rerender(); } }, 'Annuler les remplacements (' + swapped + ')') : null),
        h('div', { class: 'reco-bar' },
          lien ? h('a', { class: 'btn reco-bar__back', href: '#/projets/' + lien.id + '/materiel' }, 'Revenir au projet') : h('span'), addButton(sel))));
  }

  /** Synoptique + tableau des liaisons du niveau choisi. */
  function recoWiring(data, { n, r }) {
    if (!r.liaisons || !r.liaisons.length) return null;
    const E = RE();
    const syn = buildSynoptic(data, r);
    const pic = h('div', { class: 'reco-syn__pic' });
    if (syn) { pic.innerHTML = syn.svg; pic.style.setProperty('--syn-w', syn.width + 'px'); }
    const fmtL = l => l.longueur === undefined ? '—' : E.fmtNum(l.longueur, 0) + ' m';
    const end = (it, port) => h('span', null, h('strong', null, recoItemName(it)), port ? h('span', { class: 'muted' }, ' · ' + port) : null);
    const over = r.liaisons.filter(l => l.over).length;
    return h('section', { class: 'reco-syn', 'aria-labelledby': 'reco-syn-t' },
      h('div', { class: 'reco-syn__head' },
        h('h3', { class: 'block-title', id: 'reco-syn-t' }, 'Synoptique et liaisons · ' + n.label)),
      h('p', { class: 'reco-syn__lead' }, r.liaisons.length + ' liaisons' + (over ? ', dont ' + over + ' trop longue' + (over > 1 ? 's' : '') + ' pour leur type' : ', toutes dans les longueurs admises') + '. Longueurs estimées à partir de vos réponses, à métrer sur place.'),
      syn ? h('div', { class: 'reco-syn__scroll' }, pic) : null,
      h('div', { class: 'reco-syn__actions' },
        syn ? h('button', { type: 'button', class: 'btn btn--small', onclick: () => downloadFile('synoptique-' + n.id + '.svg', syn.svg, 'image/svg+xml') }, 'Télécharger le synoptique (SVG)') : null,
        h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => downloadFile('liaisons-' + n.id + '.csv', recoLinksCsv(r), 'text/csv;charset=utf-8') }, 'Liste des liaisons (CSV)')),
      recoRack(r),
      h('div', { class: 'reco-syn__table' },
        h('table', { class: 'reco-links' },
          h('thead', null, h('tr', null, ['De', 'Vers', 'Liaison', 'Longueur', 'Contrôle'].map(t => h('th', { scope: 'col' }, t)))),
          h('tbody', null, r.liaisons.map(l => h('tr', { class: l.over ? 'is-over' : null },
            h('td', null, end(l.de, l.portDe)), h('td', null, end(l.vers, l.portVers)),
            h('td', null, l.typeLabel, l.note ? h('span', { class: 'reco-links__note' }, l.note) : null),
            h('td', { class: 'num' }, fmtL(l)),
            h('td', null, l.max === undefined ? '—' : (l.over ? '⚠ max ' + E.fmtNum(l.max, 0) + ' m' : '✓ ≤ ' + E.fmtNum(l.max, 0) + ' m'))))))));
  }
  /** Dossier complet d'un niveau : nomenclature, dimensionnement, baie, liaisons, synoptique, points à valider. */
  /** Matériel d'une installation classique (modeles.js) : règles de reco.json, niveau Essentiel, sans les fonctions déjà en place. */
  async function proposer(answers, couvre, niveau) {
    if (!RE()) await loadScript('reco-engine.js', 'DIAGSAV_RECO');
    const charge = path => loadJson(path).catch(() => null), E = RE();
    const [data, projets, cat, outils, connectique] = await Promise.all([loadJson('data/reco.json'), loadProjets(), loadCatalogue().catch(() => null), charge('data/outils.json'), charge('data/connectique.json')]);
    await projets.pret();
    const a = E.cleanAnswers(data, answers), n = data.niveaux.find(x => x.id === niveau) || data.niveaux[0], r = E.compute(data, a, n.id, { products: state.products, catalogue: cat, outils: outils || {}, connectique });
    const items = r.modules.flatMap(m => m.items), roles = it => it.product ? projets.rolesDe(it.product) : [];
    for (const it of items) it.couvert = roles(it).some(x => couvre.includes(x));
    // le switch proposé ne sert qu'aux micros et à leur processeur
    if (!items.some(it => !it.couvert && roles(it).some(x => x === 'micros' || x === 'dsp'))) for (const it of items) if (roles(it).includes('switch')) it.couvert = true;
    recoProjet = ''; recoModele = null; recoSans = '';
    return { dossier: recoDossier(data, a, { n, r, tout: true }), hash: recoHash(a, { n: n.id }) };
  }
  /** Diagonale nécessaire pour ces dimensions, en pouces. */
  async function diagonale(answers) {
    if (!RE()) await loadScript('reco-engine.js', 'DIAGSAV_RECO');
    const data = await loadJson('data/reco.json');
    return RE().compute(data, Object.assign({ type_affichage: 'ecran' }, answers), data.niveaux[0].id, { products: state.products }).values.diagonale_pouces || 0;
  }
  function recoDossier(data, answers, { n, r, tout = false }) {
    const E = RE();
    const besoin = E.visibleQuestions(data, answers).filter(q => q.id in answers).map(q => [q.label || q.texte, recoAnswerLabel(q, answers[q.id])]);
    const nomenclature = [];
    const garde = new Set(), ote = new Set();
    for (const m of r.modules) for (const it of m.items) {
      if (tout ? it.couvert : recoOff(recoSkipKey(answers, n, m, it), it)) { ote.add(recoItemName(it)); continue; }
      garde.add(recoItemName(it));
      const pr = it.product && state.products.get(it.product);
      const incl = it.inclus && state.products.get(it.inclus);
      nomenclature.push({ repere: recoItemName(it), bloc: m.titre, qte: it.inclus ? 0 : it.qty, marque: pr ? pr.brand : '', modele: pr ? pr.model : (it.libelle || ''), ref: pr && pr.ref ? pr.ref : '',
        type: pr ? pr.type : (it.inclus ? '' : 'Hors catalogue'), source: pr ? productSourceLabel(pr) : (it.source || ''),
        statut: (pr && pr.status === 'draft') || it.status === 'draft' ? 'À valider' : '', inclus: it.inclus ? 'Inclus dans ' + (incl ? productLabel(incl) : it.inclus) : '', pourquoi: it.why || '', taille: it.taille || '' });
      }
    const fixed = (r.zones || []).filter(z => !z.salle).map(z => z.id);
    const baie = r.modules.flatMap(m => m.items).filter(it => fixed.includes(it.zone)).map(it => [recoItemName(it), it.qty, it.inclus ? 'inclus' : '']);
    const absent = it => ote.has(recoItemName(it)) && !garde.has(recoItemName(it));
    const liaisons = (r.liaisons || []).filter(l => !absent(l.de) && !absent(l.vers)).map(l => ({ de: recoItemName(l.de), portDe: l.portDe, vers: recoItemName(l.vers), portVers: l.portVers, type: l.typeLabel,
      longueur: l.longueur === undefined ? null : Math.round(l.longueur), max: l.max === undefined ? null : l.max, controle: l.max === undefined ? '' : (l.over ? 'Trop long' : 'OK'), note: l.note || '' }));
    const SEV = { erreur: 'Bloquant', alerte: 'À vérifier', info: 'Info', ok: 'OK' };
    const points = r.alerts.map(a => [SEV[a.niveau] || a.niveau, a.message, a.source || '']);
    for (const m of r.modules) for (const t of m.notes) points.push(['Remarque', m.titre + ' : ' + t, '']);
    const syn = buildSynoptic(data, r);
    return { titre: (data.meta && data.meta.title) || 'Recommandation avant-vente', niveau: n.label, date: new Date().toLocaleDateString('fr-FR'),
      avertissement: (data.meta && data.meta.disclaimer) || '', besoin, calculs: r.calculs.map(c => [c.label, E.fmtNum(c.value, c.decimales) + (c.unite ? ' ' + c.unite : ''), c.status === 'draft' ? 'À valider' : '', c.source || '']),
      nomenclature, baie, liaisons, points, synoptique: syn ? syn.model : null };
  }
  /** Contenu de la baie : équipements des zones communes (hors salles). */
  function recoRack(r) {
    const fixed = (r.zones || []).filter(z => !z.salle);
    const rows = [];
    for (const z of fixed) for (const m of r.modules) for (const it of m.items) if (it.zone === z.id) rows.push({ z, it });
    const extra = r.modules.flatMap(m => m.items).filter(it => !it.zone && !it.original && /baie/i.test(it.libelle || ''));
    if (!rows.length) return null;
    return h('div', { class: 'reco-rack' },
      h('h4', { class: 'reco-module__title' }, 'Contenu de la baie (' + rows.reduce((s, x) => s + x.it.qty, 0) + ' équipements)'),
      h('ul', { class: 'reco-rack__list' }, rows.map(({ it }) => h('li', null,
        h('span', { class: 'reco-rack__qty' }, it.qty + ' ×'), ' ', recoItemName(it),
        it.inclus ? h('span', { class: 'muted' }, ' · inclus') : null)),
        extra.map(it => h('li', { class: 'muted' }, it.libelle))),
      h('p', { class: 'reco-syn__lead' }, 'Hauteur en baie (U) non indiquée dans les catalogues : à relever sur les notices.'));
  }
  function recoLinksCsv(r) {
    const q = v => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    const rows = [['De', 'Port', 'Vers', 'Port', 'Liaison', 'Longueur (m)', 'Maximum (m)', 'Remarque']];
    for (const l of r.liaisons) rows.push([recoItemName(l.de), l.portDe, recoItemName(l.vers), l.portVers, l.typeLabel, l.longueur === undefined ? '' : Math.round(l.longueur), l.max === undefined ? '' : l.max, l.note]);
    return '\ufeff' + rows.map(x => x.map(q).join(';')).join('\r\n');
  }

  /* ---------------------------------------------------------------------
     Veille technologique (news.json) : cartes filtrables
     --------------------------------------------------------------------- */
  const IMPACT_SEV = { faible: 'low', moyen: 'moderate', eleve: 'high' };

  function validateNews(data, hasProduct = pid => state.products.has(pid)) {
    const w = [];
    if (!data || !Array.isArray(data.items)) return ['news.json : la liste « items » est absente.'];
    const cats = new Set((data.categories || []).map(c => c.id));
    const ids = new Set();
    data.items.forEach((it, i) => {
      const name = '« ' + truncate(it.title || it.id || 'n° ' + (i + 1), 60) + ' »';
      if (!it.id) w.push('L\'actualité ' + name + ' n\'a pas d\'identifiant.');
      else if (ids.has(it.id)) w.push('Deux actualités portent l\'identifiant « ' + it.id + ' ».');
      ids.add(it.id);
      if (!it.title) w.push('Une actualité n\'a pas de titre (« ' + it.id + ' »).');
      if (!cats.has(it.category)) w.push('L\'actualité ' + name + ' a une catégorie inconnue (« ' + it.category + ' ») : attendu ' + [...cats].join(', ') + '.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(it.date || '') || isNaN(Date.parse(it.date))) w.push('L\'actualité ' + name + ' a une date invalide (« ' + it.date + ' ») : format AAAA-MM-JJ.');
      if (!IMPACT_SEV[it.impact]) w.push('L\'actualité ' + name + ' a un impact SAV invalide (« ' + it.impact + ' ») : faible, moyen ou eleve.');
      if (!it.source || !it.source.name) w.push('L\'actualité ' + name + ' n\'indique pas sa source.');
      else if (it.source.url && !/^https:\/\//.test(it.source.url)) w.push('Le lien de la source de ' + name + ' doit commencer par https://.');
      for (const pid of it.products || []) if (!hasProduct(pid)) w.push('L\'actualité ' + name + ' cite un produit inconnu du catalogue (« ' + pid + ' »).');
    });
    return w;
  }

  const fmtDate = iso => { const d = new Date(iso + 'T12:00:00'); return isNaN(d) ? iso : d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }); };

  async function renderNews(route) {
    showView('news');
    renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Veille' }]);
    const box = $('#news-root');
    let data;
    try { data = await loadJson('data/news.json'); }
    catch (err) { return loadError(box, 'Le fichier de veille (data/news.json)', err); }
    if (state.preview && state.previewNews) data = state.previewNews;
    if (state.newsChecked !== data) {
      state.newsChecked = data;
      state.newsIssues = validateNews(data);
      if (state.newsIssues.length) console.warn('[DIAG·SAV] Anomalies dans news.json :\n- ' + state.newsIssues.join('\n- '));
    }
    const cats = data.categories || [];
    const items = [...(data.items || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
    const filter = cats.some(c => c.id === route.filter) ? route.filter : 'all';
    const found = route.q ? newsSearch(items, route.q) : items, shown = filter === 'all' ? found : found.filter(it => it.category === filter), keep = route.q ? 'q=' + encodeURIComponent(route.q) : '';
    const impacts = data.impacts || {};
    const catLabel = id => (cats.find(c => c.id === id) || {}).label || id;

    const filters = h('nav', { class: 'filters filters--text', 'aria-label': 'Filtrer la veille' },
      [{ id: 'all', label: 'Tout' }, ...cats].map(c => {
        const n = c.id === 'all' ? found.length : found.filter(it => it.category === c.id).length, qs = [c.id === 'all' ? '' : 'f=' + encodeURIComponent(c.id), keep].filter(Boolean).join('&');
        return h('a', { class: 'ftext', href: '#/veille' + (qs ? '?' + qs : ''), 'aria-current': c.id === filter ? 'true' : null },
          c.label, h('span', { class: 'ftext__n' }, String(n)));
      }));

    const card = it => {
      const sev = IMPACT_SEV[it.impact] || 'low';
      const imp = impacts[it.impact] || {};
      const prods = (it.products || []).map(pid => [pid, state.products.get(pid)]);
      return h('li', null, h('details', { class: 'news', open: shown.length === 1 },
        h('summary', { class: 'news__tete' },
          h('span', { class: 'news__titre' }, h('span', { class: 'news__title' }, it.title), it.action ? h('span', { class: 'news__faire' }, it.court || it.action) : null),
          h('span', { class: 'news__cote' }, it.impact === 'eleve' ? h('span', { class: 'badge badge--' + sev, title: imp.description || null }, 'Impact ' + String(imp.label || it.impact).toLowerCase()) : null, h('span', { class: 'news__meta' }, catLabel(it.category) + ', ', h('time', { datetime: it.date }, fmtDate(it.date))))),
        h('div', { class: 'news__corps' },
          it.action ? h('p', { class: 'news__action' }, h('strong', null, 'À faire : '), it.action) : null,
          it.summary ? h('p', { class: 'news__summary' }, it.summary) : null,
          prods.length ? h('p', { class: 'news__products' }, 'Matériel : ', prods.map(([pid, pr], i) => [i ? ', ' : '',
            pr ? h('a', { href: '#/produits/' + encodeURIComponent(pid) }, productLabel(pr)) : h('span', { class: 'is-bad' }, '⚠ ' + pid)])) : null,
          it.source ? h('p', { class: 'news__source' }, 'Source : ',
            it.source.url && /^https:\/\//.test(it.source.url)
              ? h('a', { href: it.source.url, target: '_blank', rel: 'noopener noreferrer' }, it.source.name || it.source.url, h('span', { class: 'visually-hidden' }, ' (ouvre un nouvel onglet)'))
              : it.source.name) : null)));
    };

    box.replaceChildren(...[
      h('div', { class: 'phead' }, h('h1', { class: 'phead__title' }, (data.meta && data.meta.title) || 'Veille'), h('p', { class: 'news-maj' }, 'Mise à jour ' + fmtDate((data.meta && data.meta.updated) || ''))),
      state.newsIssues.length ? h('p', { class: 'reco-warn' }, '⚠ ' + state.newsIssues.length + ' anomalie(s) dans data/news.json (détail dans la console).') : null,
      filters,
      h('p', { class: 'visually-hidden', 'aria-live': 'polite' }, shown.length + ' actualité' + (shown.length > 1 ? 's' : '') + ' affichée' + (shown.length > 1 ? 's' : '')),
      route.q ? h('p', { class: 'news-q' }, h('a', { class: 'pj-tag', href: '#/veille' + (filter === 'all' ? '' : '?f=' + encodeURIComponent(filter)), 'aria-label': 'Enlever la recherche ' + route.q }, '« ' + truncate(route.q, 60) + ' »', h('span', { 'aria-hidden': 'true' }, '✕'))) : null,
      shown.length ? (() => { const u = shown.filter(x => x.impact === 'eleve'), r = shown.filter(x => x.impact !== 'eleve'); return u.length && r.length ? [h('h2', { class: 'news-h' }, 'À traiter en priorité'), h('ul', { class: 'news-list' }, u.map(card)), h('h2', { class: 'news-h' }, 'Le reste'), h('ul', { class: 'news-list' }, r.map(card))] : h('ul', { class: 'news-list' }, shown.map(card)); })() : h('p', { class: 'empty' }, route.q ? 'Aucune actualité pour cette recherche.' : 'Aucune actualité dans cette catégorie.'),
      (data.meta && data.meta.note) ? h('p', { class: 'muted news-note' }, data.meta.note) : null
    ].flat().filter(Boolean));
  }

  async function copyText(text, okMsg) {
    try {
      if (navigator.clipboard && window.isSecureContext) await navigator.clipboard.writeText(text);
      else {
        const ta = h('textarea', { style: 'position:fixed;opacity:0;left:-9999px', readonly: true });
        ta.value = text; document.body.append(ta); ta.select();
        const ok = document.execCommand('copy'); ta.remove();
        if (!ok) throw new Error('execCommand');
      }
      toast(okMsg);
    } catch { toast('Copie impossible sur ce navigateur'); }
  }

  /* ---------------------------------------------------------------------
     Rapport texte (à coller dans un ticket)
     --------------------------------------------------------------------- */
  function buildReport(node, rootSymptom, active, steps) {
    const now = new Date();
    const lines = [];
    lines.push('=== DIAGNOSTIC SAV N1 ===');
    lines.push('Date      : ' + now.toLocaleString('fr-FR'));
    lines.push('Procédure : v' + ((state.data.meta && state.data.meta.version) || '?'));
    lines.push('Symptôme  : ' + rootSymptom.title + (active !== rootSymptom ? ' → ' + active.title : ''));
    const focus = state.focusProduct && state.products.get(state.focusProduct);
    if (focus) lines.push('Matériel  : ' + productLabel(focus) + (focus.ref ? ' (réf. ' + focus.ref + ')' : '') + ' — ' + productSourceLabel(focus));
    lines.push('');
    lines.push('Parcours :');
    steps.forEach((s, i) => {
      lines.push('  ' + (i + 1) + '. ' + s.node.text);
      lines.push('     → ' + (s.option ? s.option.label : '?'));
    });
    lines.push('');
    lines.push('Résultat  : ' + node.title + ' [GRAVITÉ ' + severityInfo(node.severity).label.toUpperCase() + ']');
    if (node.summary) lines.push('            ' + node.summary);
    lines.push('');
    lines.push('Actions :');
    const checks = document.querySelectorAll('#diag-stage .action input');
    (node.actions || []).forEach((a, i) => {
      const done = checks[i] && checks[i].checked;
      lines.push('  [' + (done ? 'x' : ' ') + '] ' + a);
    });
    for (const b of node.brandSteps || []) {
      if (focus && !((b.products || []).includes(state.focusProduct) || b.brand.includes(focus.brand))) continue;
      lines.push('', 'Selon le matériel — ' + b.brand + (b.status === 'draft' ? ' (procédure à valider)' : '') + ' :');
      (b.actions || []).forEach(a => lines.push('  - ' + a));
    }
    if (node.warning) lines.push('', 'Attention : ' + node.warning);
    const noteText = notes.get(rootSymptom.id).trim();
    if (noteText) { lines.push('', 'Notes du technicien :'); noteText.split('\n').forEach(l => lines.push('  ' + l)); }
    if (node.escalate) lines.push('Escalade  : ' + node.escalate);
    lines.push('', 'Lien : ' + location.href);
    return lines.join('\n');
  }

  /* ---------------------------------------------------------------------
     Rapport PDF (pdf.js, généré dans le navigateur, hors ligne)
     --------------------------------------------------------------------- */
  const SEV_COLOR = { low: '#4f7a26', moderate: '#b8741a', high: '#c23b33' };

  async function exportPdf(node, rootSymptom, active, steps) {
    let PDF;
    try { PDF = await loadScript('pdf.js', 'DIAGSAV_PDF'); }
    catch (err) { toast('Export PDF indisponible : ' + err.message); return; }

    const now = new Date();
    const meta = state.data.meta || {};
    const focus = state.focusProduct && state.products.get(state.focusProduct);
    const sev = SEVERITY_ORDER.includes(node.severity) ? node.severity : 'moderate';
    const checks = document.querySelectorAll('#diag-stage .action input');
    const doc = PDF.create({ title: 'Diagnostic SAV — ' + node.title, footer: 'Assistant AV — rapport de diagnostic du ' + now.toLocaleDateString('fr-FR') });

    doc.text('Rapport de diagnostic', { size: 20, bold: true, after: 4 });
    doc.text(rootSymptom.title + (active !== rootSymptom ? ' → ' + active.title : ''), { size: 12, color: '#555555', after: 8 });
    doc.row('Date', now.toLocaleString('fr-FR'));
    doc.row('Procédures', 'v' + (meta.version || '?') + (meta.updated ? ' du ' + meta.updated : ''));
    if (focus) doc.row('Matériel', productLabel(focus) + (focus.ref ? ' — réf. ' + focus.ref : '') + ' (' + productSourceLabel(focus) + ')');
    if (state.preview) doc.row('Attention', 'rapport établi en mode test (procédures non publiées)', { color: '#b8741a' });

    doc.heading('Résultat');
    doc.band('Gravité ' + severityInfo(sev).label + '  —  ' + node.title, SEV_COLOR[sev]);
    if (node.summary) doc.text(node.summary, { after: 2 });
    if (severityInfo(sev).description) doc.text(severityInfo(sev).description, { size: 9.5, color: '#666666' });

    doc.heading('Actions recommandées');
    (node.actions || []).forEach((a, i) => {
      const done = checks[i] && checks[i].checked;
      doc.item(done ? '[x]' : '[  ]', (i + 1) + '. ' + a, { markerBold: true, markerColor: done ? '#4f7a26' : '#999999', color: done ? '#555555' : '#111111' });
    });
    if (node.warning) { doc.space(4); doc.text('Attention : ' + node.warning, { bold: true, color: '#c23b33' }); }
    if (node.escalate) { doc.space(4); doc.text('Escalade : ' + node.escalate, { color: '#1f5f86' }); }

    const brands = (node.brandSteps || []).filter(b => !focus || (b.products || []).includes(state.focusProduct) || b.brand.includes(focus.brand));
    if (brands.length) {
      doc.heading('Selon le matériel');
      for (const b of brands) {
        doc.text(b.brand + (b.status === 'draft' ? ' (procédure à valider)' : ''), { bold: true, after: 2 });
        (b.actions || []).forEach(a => doc.item('•', a));
        const prods = (b.products || []).map(pid => state.products.get(pid)).filter(Boolean);
        if (prods.length) doc.text('Références : ' + prods.map(p => productLabel(p) + (p.page ? ' (p. ' + p.page + ')' : '')).join(', '), { size: 8.5, color: '#777777', after: 6 });
      }
    }

    doc.heading('Parcours');
    steps.forEach((st, i) => {
      doc.item((i + 1) + '.', st.node.text, { markerBold: true, after: 0 });
      doc.text('→ ' + (st.option ? st.option.label : '?') + (st.jump ? '  (bascule vers « ' + st.jump.title + ' »)' : ''), { indent: 18, bold: true, color: '#333333', after: 4 });
    });

    const noteText = notes.get(rootSymptom.id).trim();
    if (noteText) {
      doc.heading('Notes du technicien');
      doc.text(noteText);
    }

    doc.rule();
    doc.text('Lien vers ce diagnostic : ' + location.href, { size: 8, color: '#777777' });
    doc.text((meta.disclaimer || ''), { size: 8, color: '#777777' });

    const pad = n => String(n).padStart(2, '0');
    const name = 'rapport-diagnostic-' + localDate(now) + '-' + pad(now.getHours()) + pad(now.getMinutes()) + '.pdf';
    const url = URL.createObjectURL(doc.toBlob());
    const a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast('✓ ' + name);
  }

  async function copyReport(node, rootSymptom, active, steps) {
    const text = buildReport(node, rootSymptom, active, steps);
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = h('textarea', { style: 'position:fixed;opacity:0;left:-9999px', readonly: true });
        ta.value = text;
        document.body.append(ta);
        ta.select();
        const ok = document.execCommand('copy');
        ta.remove();
        if (!ok) throw new Error('execCommand');
      }
      toast('✓ Rapport copié dans le presse-papiers');
    } catch {
      toast('Copie impossible sur ce navigateur');
    }
  }

  /* ---------------------------------------------------------------------
     Événements
     --------------------------------------------------------------------- */
  function bindEvents() {
    window.addEventListener('hashchange', routeWithTransition);
    initTheme();

    const input = $('#search-input');
    input.addEventListener('input', () => { state.query = input.value; renderGrid(); });
    $('#search-form').addEventListener('submit', (e) => {
      e.preventDefault();
      // Entrée : ouvre directement le premier résultat
      const first = search(state.query, state.filter)[0];
      if (first && state.query.trim()) {
        state.focusProduct = state.searchHints.get(first.id) || null;
        navigate(diagHash(first.id, [first.start]));
      }
    });


    // reflet qui suit le pointeur sur les cartes
    $('#symptom-grid').addEventListener('pointermove', (e) => {
      const card = e.target.closest('.card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });

    $('#psearch-input').addEventListener('input', onProductInput);
    $('#psearch-form').addEventListener('submit', (e) => { e.preventDefault(); onProductInput(); $('#psearch-input').blur(); });

    $('#btn-exit-preview').addEventListener('click', () => stopPreview(true));
    $('#gsearch-input').addEventListener('input', () => {
      clearTimeout(gTimer);
      gTimer = setTimeout(() => runGlobalSearch($('#gsearch-input').value), 150);
    });
    $('#gsearch-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      await runGlobalSearch($('#gsearch-input').value);
      if (state.gFirst) { $('#gsearch-input').value = ''; $('#gsearch-input').blur(); navigate(state.gFirst); $('#gsearch-results').hidden = true; }
    });
    // menu et recherche du haut de page
    const menu = open => { $('#menu').hidden = !open; $('#btn-menu').setAttribute('aria-expanded', String(open)); };
    const searchBox = open => {
      $('#topsearch').classList.toggle('is-open', open); $('#btn-search').setAttribute('aria-expanded', String(open));
      if (open) { menu(false); $('#gsearch-input').focus(); $('#gsearch-input').select(); if ($('#gsearch-input').value.trim()) $('#gsearch-results').hidden = false; } else $('#gsearch-results').hidden = true;
    };
    state.openSearch = () => searchBox(true);
    $('#btn-menu').addEventListener('click', () => { const open = $('#menu').hidden; menu(open); if (open) { searchBox(false); ($('#menu [aria-current]') || $('#menu a')).focus(); } });
    $('#btn-search').addEventListener('click', () => searchBox(true));
    $('#gsearch-input').addEventListener('focus', () => { menu(false); if ($('#gsearch-input').value.trim()) $('#gsearch-results').hidden = false; });
    $('#menu').addEventListener('click', e => { if (e.target.closest('a')) menu(false); });
    $('#gsearch-results').addEventListener('click', e => { if (e.target.closest('a')) { $('#gsearch-input').value = ''; searchBox(false); } });
    window.addEventListener('hashchange', () => { menu(false); searchBox(false); });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('.menu')) menu(false); if (!e.target.closest('#topsearch, #btn-search')) searchBox(false); });
    document.querySelector('.nav').addEventListener('keydown', e => {
      const inMenu = !$('#menu').hidden && e.target.closest('.menu'), inSearch = e.target.closest('#topsearch');
      if (e.key === 'Escape' && (inMenu || inSearch)) {
        e.preventDefault(); e.stopPropagation();
        if (inMenu) { menu(false); $('#btn-menu').focus(); } else { $('#gsearch-input').value = ''; searchBox(false); $('#gsearch-input').blur(); }
      } else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (inMenu || inSearch)) {
        e.preventDefault(); e.stopPropagation();
        const list = inMenu ? [...document.querySelectorAll('#menu a')] : [$('#gsearch-input'), ...document.querySelectorAll('#gsearch-results a')];
        const next = list[(list.indexOf(e.target) + (e.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length];
        if (next) next.focus();
      }
    });
    document.querySelector('.menu').addEventListener('focusout', e => { if (e.relatedTarget && !e.relatedTarget.closest('.menu')) menu(false); });
    $('#btn-update').addEventListener('click', () => applyUpdate());
    $('#lightbox-close').addEventListener('click', closeLightbox);
    $('#lightbox').addEventListener('click', (e) => { if (e.target.id === 'lightbox') closeLightbox(); });
    $('#btn-prepare-offline').addEventListener('click', prepareOffline);

    let notesTimer = null;
    $('#notes-input').addEventListener('input', () => {
      clearTimeout(notesTimer);
      $('#notes-state').textContent = '…';
      notesTimer = setTimeout(() => {
        if (!state.notesSymptom) return;
        const ok = notes.set(state.notesSymptom, $('#notes-input').value);
        $('#notes-state').textContent = ok ? ($('#notes-input').value.trim() ? 'enregistrées' : '') : 'non enregistrées';
      }, 400);
    });
    $('#btn-clear-notes').addEventListener('click', () => {
      if (!state.notesSymptom) return;
      $('#notes-input').value = '';
      notes.set(state.notesSymptom, '');
      $('#notes-state').textContent = '';
      toast('Notes effacées');
    });

    $('#btn-back').addEventListener('click', goBack);
    $('#btn-restart').addEventListener('click', restart);
    $('#btn-retry').addEventListener('click', loadData);
    $('#btn-clear-recents').addEventListener('click', () => {
      store.clear();
      renderRecents();
      toast('Historique local effacé');
    });

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && closeLightbox()) { e.preventDefault(); return; }
      if (!$('#lightbox').hidden) return;
      const route = parseHash();
      // Ctrl+K / Cmd+K : recherche, depuis n'importe quelle page (sauf l'éditeur)
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'k') {
        if (route.view === 'editor') return;
        e.preventDefault();
        const target = route.view === 'home' ? '#search-input' : route.view === 'products' ? '#psearch-input' : '#gsearch-input';
        if (target === '#gsearch-input') { state.openSearch(); return; }
        const el = $(target); if (el) { el.focus(); el.select(); }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      const typing = t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);

      // Flèches : parcourir les résultats, cartes et réponses de la page
      if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && t.tagName !== 'TEXTAREA' && t.tagName !== 'SELECT') {
        const sel = {
          hub: '.hcard',
          home: '#search-hint .slink, #symptom-grid .card',
          diag: '#diag-stage .option, #diag-stage .outcome__btn',
          reco: '#reco-root .option:not([disabled])',
          products: '#products-results a.pcard__title, #products-results .pcard a',
          news: '#news-root .ftext, #news-root .ncard a'
        }[route.view];
        if (sel) {
          const items = [...document.querySelectorAll(sel)].filter(el => el.offsetParent !== null);
          const i = items.indexOf(t);
          const searchInput = { home: '#search-input', products: '#psearch-input' }[route.view];
          let next = null;
          if (i === -1) { if (e.key === 'ArrowDown' && (!typing || t.matches(searchInput || 'x'))) next = items[0]; }
          else if (e.key === 'ArrowDown') next = items[i + 1] || null;
          else next = items[i - 1] || (searchInput ? $(searchInput) : null);
          if (next) { e.preventDefault(); next.focus(); next.scrollIntoView({ block: 'nearest' }); return; }
        }
      }

      if (typing) {
        if (e.key === 'Escape' && t.id === 'search-input') {
          if (t.value) { t.value = ''; state.query = ''; renderGrid(); } else t.blur();
        }
        return;
      }

      if (route.view === 'home') {
        if (e.key === '/') { e.preventDefault(); input.focus(); input.select(); }
        return;
      }
      if (route.view === 'editor') return;
      if (route.view === 'hub') {
        if (e.key === '/') { e.preventDefault(); state.openSearch(); }
        return;
      }
      if (route.view === 'reco') {
        if (e.key === 'Escape') { e.preventDefault(); navigate('#/'); return; }
        if (e.key === 'Backspace') {
          const back = [...document.querySelectorAll('#reco-root .diag__controls a')].find(a => /précédente|Annuler/.test(a.textContent));
          if (back) { e.preventDefault(); back.click(); }
          return;
        }
        if (/^[1-9]$/.test(e.key)) {
          const btn = document.querySelector('#reco-root .option[data-index="' + (Number(e.key) - 1) + '"]');
          if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
        }
        return;
      }
      if (route.view === 'products') {
        if (e.key === '/') { e.preventDefault(); $('#psearch-input').focus(); $('#psearch-input').select(); }
        return;
      }

      if (route.view === 'diag') {
        if (e.key === 'Escape') { e.preventDefault(); navigate('#/diagnostic'); return; }
        if (e.key === 'Backspace') { e.preventDefault(); goBack(); return; }
        if (/^[1-9]$/.test(e.key)) {
          const btn = document.querySelector('#diag-stage .option[data-index="' + (Number(e.key) - 1) + '"]');
          if (btn) { e.preventDefault(); btn.click(); }
        }
      }
    });

    const updateNet = () => { $('#net-state').hidden = navigator.onLine; };   // signalé seulement hors ligne
    window.addEventListener('online', updateNet);
    window.addEventListener('offline', updateNet);
    updateNet();
  }

  /* ---------------------------------------------------------------------
     Mode hors ligne (service worker, uniquement en http/https)
     --------------------------------------------------------------------- */
  let waiting = null;
  /** Passe à la version déjà téléchargée, puis recharge. */
  function applyUpdate() {
    if (!waiting || waiting.state === 'activated' || waiting.state === 'redundant') { location.reload(); return; }   // déjà active : un autre onglet l'a appliquée
    setTimeout(async () => {   // l'ancienne version ne laisse pas la place : on la retire et on repart du site en ligne
      if (waiting.state === 'installed') { if (!navigator.onLine) { $('#update-bar').hidden = false; return; } try { const reg = await navigator.serviceWorker.getRegistration(); if (reg) await reg.unregister(); } catch { /* rechargement simple */ } }
      location.reload();
    }, 3000);
    navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true });
    waiting.postMessage('activer');
  }
  function registerServiceWorker() {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').then(reg => {
        // nouvelle version déjà prête à l'ouverture : appliquée tout de suite ; trouvée pendant l'utilisation : proposée
        const ready = (sw, now) => {
          if (!sw || !navigator.serviceWorker.controller) return;
          waiting = sw;
          let once = false; if (now) try { once = !sessionStorage.getItem('diagsav.auto'); sessionStorage.setItem('diagsav.auto', '1'); } catch { /* ignoré */ }
          if (once) applyUpdate(); else $('#update-bar').hidden = false;
        };
        ready(reg.waiting, true);
        reg.addEventListener('updatefound', () => { const sw = reg.installing; if (sw) sw.addEventListener('statechange', () => { if (sw.state === 'installed') ready(sw, false); }); });
        let last = Date.now();
        document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - last > 10 * 60000) { last = Date.now(); reg.update().catch(() => {}); } });
      }).catch(err => console.warn('[DIAG·SAV] Service worker non enregistré :', err));
    });
  }

  /* ---------------------------------------------------------------------
     Démarrage
     --------------------------------------------------------------------- */
  window.DIAGSAV_STARTED = true;

  /* index.html et app.js doivent être de la même version. Sinon index.html reprend les bons fichiers (DIAGSAV_HEAL). */
  const APP_VERSION = '1.49.0';
  window.DIAGSAV_VERSION = APP_VERSION;
  { const v = document.getElementById('site-version'); if (v) v.textContent = 'Version ' + APP_VERSION; }
  const pageVersion = (document.querySelector('meta[name="diagsav-version"]') || {}).content;
  if (pageVersion !== APP_VERSION) {
    console.warn('[DIAG·SAV] Versions différentes : page ' + pageVersion + ', script ' + APP_VERSION);
    if (!window.DIAGSAV_HEAL) {   // ancienne page : un seul rechargement
      let retried = true;
      try { retried = sessionStorage.getItem('diagsav.reload') === APP_VERSION; sessionStorage.setItem('diagsav.reload', APP_VERSION); } catch { /* ignoré */ }
      if (!retried) setTimeout(() => location.reload(), 1200);
    }
    return;
  }
  try { sessionStorage.removeItem('diagsav.reload'); } catch { /* ignoré */ }
  try { localStorage.removeItem('diagsav.salon.v1'); } catch { /* ignoré : ancien mode salon */ }

  bindEvents();
  registerServiceWorker();
  loadData();
})();
