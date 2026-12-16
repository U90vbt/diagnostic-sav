/* =========================================================================
   Assistant AV — onglet « Projets » (chargé à la demande par app.js)
   Un dossier suit la méthode de travail : besoin, choix, matériel, câblage,
   réserves et risques, contrôle de cohérence, dossier à remettre.
   Les projets restent sur l'appareil (localStorage) et se sauvegardent en fichier.
   ========================================================================= */
(function () {
  'use strict';

  const A = window.DIAGSAV, E = window.DIAGSAV_PROJETS_ENGINE;
  const { h, toast, navigate } = A;
  const KEY = 'diagsav.projets.v1';
  const fill = (el, ...kids) => el.replaceChildren(...kids.flat(Infinity).filter(k => k != null && k !== false));
  const today = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return d.getFullYear() + '-' + z(d.getMonth() + 1) + '-' + z(d.getDate()); };
  const fmtDate = iso => /^\d{4}-\d{2}-\d{2}/.test(iso || '') ? iso.slice(0, 10).split('-').reverse().join('/') : '';
  let regles = [];   // incompatibilités connues (data/projets.json)
  const plural = (n, one, many) => n + ' ' + (n > 1 ? many : one);

  /* ---------- stockage ---------- */
  function all() {
    try { const v = JSON.parse(localStorage.getItem(KEY) || '[]'); return Array.isArray(v) ? v.map(x => { try { return E.clean(x); } catch { return null; } }).filter(Boolean) : []; } catch { return []; }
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
    const list = E.check(p, today(), regles);
    return { list, e: list.filter(x => x.niveau === 'erreur').length, a: list.filter(x => x.niveau === 'alerte').length };
  }
  function status(c) {
    if (c.e) return { cls: 'bad', text: plural(c.e, 'point à corriger', 'points à corriger') + (c.a ? ', ' + c.a + ' à vérifier' : '') };
    if (c.a) return { cls: 'warn', text: plural(c.a, 'point à vérifier', 'points à vérifier') };
    return { cls: 'ok', text: 'Dossier cohérent' };
  }

  /* ---------- liste des projets ---------- */
  function card(p) {
    const s = status(counts(p));
    return h('li', null, h('a', { class: 'pp-card pp-card--link', href: href(p) },
      h('h3', { class: 'pp-card__title' }, p.nom || 'Sans nom'),
      h('p', { class: 'pp-card__text' }, [p.client, p.echeance ? 'fin le ' + fmtDate(p.echeance) : ''].filter(Boolean).join(' · ') || plural(p.materiel.length, 'matériel', 'matériels')),
      h('p', { class: 'pj-state pj-state--' + s.cls }, s.text)));
  }

  async function pageList(root) {
    A.renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Projets' }]);
    let T = { trames: [{ id: 'vierge', label: 'Projet vierge', texte: '', questions: [] }] };
    try { T = await A.loadJson('data/projets.json'); } catch (err) { console.error('[Assistant AV]', err); }
    const list = all();
    const name = h('input', { class: 'pp-input', id: 'pj-new', autocomplete: 'off', required: true });
    const trame = h('select', { class: 'pp-select', id: 'pj-trame' }, T.trames.map(t => h('option', { value: t.id }, t.label)));
    const file = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', id: 'pj-file', onchange: e => importFile(e.target) });
    fill(root,
      h('div', { class: 'phead pp-head' },
        h('p', { class: 'eyebrow' }, 'Projets'),
        h('h1', { class: 'phead__title', tabindex: '-1' }, 'Du brief au dossier'),
        h('p', { class: 'phead__lead' }, 'Besoin, choix, matériel, câblage, réserves : tout au même endroit, et contrôlé.')),
      list.length ? h('section', { class: 'pp-section' }, h('h2', { class: 'pp-h2' }, 'En cours'), h('ul', { class: 'pp-grid pp-grid--3' }, list.map(card))) : null,
      h('section', { class: 'pp-section' }, h('h2', { class: 'pp-h2' }, 'Nouveau projet'),
        h('form', { class: 'pp-form', onsubmit: e => {
          e.preventDefault();
          const t = T.trames.find(x => x.id === trame.value) || T.trames[0];
          const p = E.create({ nom: name.value.trim(), reserves: t.questions.map(q => ({ texte: q.texte, avec: q.avec })) });
          if (save(p)) navigate(href(p, 'besoin'));
        } },
          h('label', { class: 'pp-field', for: 'pj-new' }, 'Nom du projet'), name,
          h('label', { class: 'pp-field', for: 'pj-trame' }, 'Questions à poser au départ'), trame,
          h('div', { class: 'pp-actions' },
            h('button', { type: 'submit', class: 'btn btn--primary' }, 'Créer le projet'),
            h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => file.click() }, 'Ouvrir une sauvegarde'), file))),
      h('p', { class: 'pp-note pj-foot' }, 'Les projets sont enregistrés dans ce navigateur et ne sont jamais envoyés. Vider les données du navigateur les efface : téléchargez une sauvegarde depuis l\'onglet Dossier.'));
  }

  async function importFile(input) {
    const f = input.files && input.files[0];
    input.value = '';
    if (!f) return;
    try {
      const p = E.clean(JSON.parse(await f.text()));
      const old = all().find(x => x.id === p.id);
      if (old && !window.confirm('« ' + old.nom + ' » existe déjà sur cet appareil. Le remplacer par la sauvegarde ?')) return;
      if (save(p, false)) { toast('Projet ouvert'); navigate(href(p)); }
    } catch (err) { toast('Fichier illisible : ' + err.message); }
  }

  /* ---------- champs ---------- */
  let uid = 0;
  function field(obj, f, onChange) {
    const id = 'pj-f' + (++uid);
    const set = e => { obj[f.key] = e.target.value; onChange(); };
    let input;
    if (f.options) input = h('select', { class: 'pp-select', id, onchange: set }, f.options.map(([v, l]) => h('option', { value: v, selected: v === (obj[f.key] || f.options[0][0]) }, l)));
    else if (f.long) { input = h('textarea', { class: 'pp-input pj-area', id, rows: f.rows || 3, oninput: set }); input.value = obj[f.key] || ''; }
    else input = h('input', { class: 'pp-input', id, type: f.type || 'text', inputmode: f.num ? 'decimal' : null, list: f.list || null, autocomplete: 'off', value: obj[f.key] || '', oninput: set });
    return h('div', { class: 'pj-field' + (f.long || f.wide ? ' pj-field--wide' : '') },
      h('label', { class: 'pp-field', for: id }, f.label), input, f.help ? h('p', { class: 'pp-note' }, f.help) : null);
  }

  /** Liste de fiches repliables : une ligne lisible, le formulaire à l'ouverture. */
  function rows(ctx, key, cfg) {
    const box = h('div', { class: 'pj-rows' });
    const draw = (openIndex = -1) => {
      const list = ctx.p[key];
      fill(box, list.length ? list.map((r, i) => {
        const title = h('span', { class: 'pj-row__title' }), sub = h('span', { class: 'pj-row__sub' }), meta = h('span', { class: 'pj-row__meta' });
        const head = () => { title.textContent = cfg.title(r) || 'À compléter'; sub.textContent = cfg.sub ? cfg.sub(r) : ''; meta.textContent = cfg.meta ? cfg.meta(r) : ''; };
        head();
        const body = h('div', { class: 'pj-row__body' });
        const build = () => { if (!body.firstChild) fill(body,
          h('div', { class: 'pj-fields' }, cfg.fields.map(f => field(r, f, () => { head(); ctx.changed(); }))),
          h('div', { class: 'pp-actions' },
            h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { list.splice(i + 1, 0, Object.assign({}, r)); ctx.changed(); draw(i + 1); } }, 'Dupliquer'),
            h('button', { type: 'button', class: 'btn btn--small btn--ghost', onclick: () => { if (window.confirm('Supprimer « ' + (cfg.title(r) || 'cette ligne') + ' » ?')) { list.splice(i, 1); ctx.changed(); draw(); } } }, 'Supprimer'))); };
        const d = h('details', { class: 'pj-row', open: i === openIndex, ontoggle: e => { if (e.target === d && d.open) build(); } }, h('summary', null, h('span', { class: 'pj-row__main' }, title, sub), meta), body);
        if (i === openIndex) build();
        return d;
      }) : h('p', { class: 'pp-note pj-empty' }, cfg.empty));
      if (openIndex >= 0) { const el = box.children[openIndex] && box.children[openIndex].querySelector('input, textarea, select'); if (el) el.focus(); }
    };
    draw();
    const add = h('button', { type: 'button', class: 'btn btn--small', onclick: () => { ctx.p[key].push(Object.fromEntries(E.SCHEMA[key].map(c => [c, '']))); ctx.changed(); draw(ctx.p[key].length - 1); } }, cfg.add);
    return h('div', null, box, h('div', { class: 'pp-actions pj-tools' }, add), cfg.paste ? paste(ctx, key, cfg) : null);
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
    const run = replace => {
      const r = E.parseTable(key, ta.value);
      if (!r.rows.length) { toast('Aucune ligne reconnue dans ce tableau'); return; }
      if (replace && ctx.p[key].length && !window.confirm('Remplacer les ' + ctx.p[key].length + ' lignes actuelles ?')) return;
      ctx.p[key] = replace ? r.rows : ctx.p[key].concat(r.rows);
      if (r.total != null) ctx.p.totalAnnonce = String(r.total).replace('.', ',');
      ctx.changed(); toast(plural(r.rows.length, 'ligne ajoutée', 'lignes ajoutées')); ctx.redraw();
    };
    return h('details', { class: 'pj-paste' }, h('summary', null, 'Coller un tableau depuis Notion ou Excel'),
      h('label', { class: 'pp-field', for: id }, 'Colonnes reconnues : ' + cfg.paste), ta,
      h('div', { class: 'pp-actions' },
        h('button', { type: 'button', class: 'btn btn--small btn--primary', onclick: () => run(false) }, 'Ajouter ces lignes'),
        h('button', { type: 'button', class: 'btn btn--small', onclick: () => run(true) }, 'Remplacer la liste')));
  }
  const block = (title, lead, ...kids) => h('section', { class: 'pp-section pj-block' }, h('h2', { class: 'pp-h2' }, title), lead ? h('p', { class: 'pp-p' }, lead) : null, ...kids);

  /* ---------- onglets d'un projet ---------- */
  const TABS = [['besoin', 'Besoin'], ['choix', 'Choix'], ['materiel', 'Matériel'], ['cablage', 'Câblage'], ['reserves', 'Réserves'], ['controle', 'Contrôle'], ['dossier', 'Dossier']];
  const short = (t, n = 110) => A.truncate(t, n);

  const VIEWS = {
    besoin: ctx => [
      block('Le projet', '', h('div', { class: 'pj-fields' },
        field(ctx.p, { key: 'nom', label: 'Nom du projet' }, () => { ctx.changed(); ctx.title(); }),
        field(ctx.p, { key: 'client', label: 'Client ou lieu' }, ctx.changed),
        field(ctx.p, { key: 'echeance', label: 'Fin du projet', type: 'date' }, ctx.changed),
        field(ctx.p, { key: 'brief', label: 'Brief du client, mot pour mot', long: true, rows: 7 }, ctx.changed))),
      block('Exigences et réponses', 'Une ligne par demande du brief, sans rien ajouter. Une exigence sans réponse est signalée au contrôle.',
        rows(ctx, 'besoins', { add: 'Ajouter une exigence', empty: 'Aucune exigence pour l\'instant.', paste: 'Exigence, Solution', title: r => r.exigence, sub: r => short(r.solution || 'Sans réponse'), meta: r => r.etat ? E.ETAT[r.etat] : '',
          fields: [{ key: 'exigence', label: 'Exigence', wide: true }, { key: 'solution', label: 'Solution proposée', long: true }, { key: 'etat', label: 'État', options: [['', 'OK'], ['confirmer', 'À confirmer'], ['ecart', 'Écart assumé']] }] }))],

    choix: ctx => [block('Choix et versions écartées', 'Ce qui est retenu, ce qui ne l\'est pas, et pourquoi. Un produit écarté qui traîne encore dans le dossier est signalé au contrôle.',
      rows(ctx, 'choix', { add: 'Ajouter un choix', empty: 'Aucun choix noté.', paste: 'Sujet, Retenu, Écarté, Pourquoi', title: r => r.sujet, sub: r => r.retenu ? 'Retenu : ' + r.retenu + (r.ecarte ? ' · écarté : ' + r.ecarte : '') : 'À trancher', meta: r => fmtDate(r.date),
        fields: [{ key: 'sujet', label: 'Sujet', wide: true }, { key: 'retenu', label: 'Retenu' }, { key: 'ecarte', label: 'Écarté', help: 'Séparez les produits par des virgules.' }, { key: 'pourquoi', label: 'Pourquoi', long: true }, { key: 'date', label: 'Date de la décision', type: 'date' }] })),
      h('p', { class: 'pp-actions' }, h('a', { class: 'btn btn--ghost', href: '#/comparer' }, 'Comparer deux produits'))],

    materiel: ctx => {
      const sum = h('p', { class: 'pj-total', 'aria-live': 'polite' });
      ctx.onChange = () => { sum.textContent = 'Total HT : ' + E.euro(E.total(ctx.p)); };
      ctx.onChange();
      const seen = ctx.p.reco || ctx.p.materiel.some(r => r.origine === 'reco');
      return [h('section', { class: 'pj-find' }, h('div', null, h('strong', null, seen ? 'Matériel proposé selon vos réponses' : 'Pas encore de matériel en tête ?'),
        h('p', { class: 'pp-note' }, seen ? 'Changez une réponse ou un niveau : vos lignes et vos prix sont gardés.' : 'Quelques questions sur la salle ou l\'événement, et la liste se remplit avec ses liaisons.')),
        h('a', { class: 'btn' + (ctx.p.materiel.length ? '' : ' btn--primary'), href: recoLink(ctx.p) }, seen ? 'Revoir la proposition' : 'Trouver le matériel')),
      block('Liste du matériel', 'Notez aussi ce que fournissent le client et les prestataires : le contrôle s\'en sert pour vérifier le câblage.',
        rows(ctx, 'materiel', { add: 'Ajouter un matériel', empty: 'Aucun matériel pour l\'instant.', paste: 'Lot ou Catégorie, Matériel, Qté, Prix, Remarque. La ligne Total est lue aussi.', title: r => r.nom,
          sub: r => [r.lot, r.fourni && r.fourni !== 'nous' ? 'fourni par : ' + E.FOURNI[r.fourni] : '', r.etat ? 'à confirmer' : '', r.origine === 'reco' ? 'proposé' : ''].filter(Boolean).join(' · '),
          meta: r => { const l = E.linePrice(ctx.p, r); return E.qty(r) + ' ×' + (l == null ? '' : '  ' + E.euro(l)); },
          fields: [{ key: 'nom', label: 'Matériel', list: 'pj-products', wide: true }, { key: 'lot', label: 'Lot' }, { key: 'qte', label: 'Quantité', num: true }, { key: 'prix', label: 'Prix HT', num: true },
            { key: 'reperes', label: 'Repères sur le plan', help: 'Un nom par exemplaire, séparés par des virgules.' },
            { key: 'fourni', label: 'Fourni par', options: [['nous', 'Nous'], ['client', 'Client (existant)'], ['prestataire', 'Prestataire']] },
            { key: 'cable', label: 'À câbler', options: [['', 'Oui'], ['non', 'Non (licence, support…)']] },
            { key: 'etat', label: 'État', options: [['', 'OK'], ['confirmer', 'À confirmer']] }, { key: 'remarque', label: 'Remarque', long: true, rows: 2 }] }), sum,
        h('div', { class: 'pj-fields' },
          field(ctx.p, { key: 'prixMode', label: 'Les prix saisis sont', options: [['ligne', 'Le total de la ligne'], ['unite', 'À l\'unité']] }, () => { ctx.changed(); ctx.redraw(); }),
          field(ctx.p, { key: 'totalAnnonce', label: 'Total annoncé ailleurs (devis, Notion)', num: true, help: 'Facultatif : il est comparé à la somme des lignes.' }, ctx.changed)))];
    },

    cablage: ctx => {
      const stats = h('div', { class: 'pj-stats', 'aria-live': 'polite' });
      ctx.onChange = () => fill(stats, E.switchStats(ctx.p).filter(s => s.used).map(s => {
        const pct = s.budget ? Math.round(s.watts / s.budget * 100) : 0;
        return h('div', { class: 'pj-stat' }, h('p', null, s.nom + ' : ' + plural(s.used, 'port', 'ports') + (s.ports ? ' sur ' + s.ports : '') + ', ' + s.watts.toLocaleString('fr-FR') + ' W de PoE' + (s.budget ? ' sur ' + s.budget + ' W (' + pct + ' %)' : '')),
          s.budget ? h('div', { class: 'pp-meter', role: 'img', 'aria-label': pct + ' % du budget PoE' }, h('span', { class: 'pp-meter__bar' + (pct > 100 ? ' is-over' : pct > 80 ? ' is-warn' : ''), style: 'width:' + Math.min(100, pct) + '%' })) : null);
      }));
      ctx.onChange();
      return [
        block('Switch', '', rows(ctx, 'switchs', { add: 'Ajouter un switch', empty: 'Aucun switch déclaré.', title: r => r.nom, meta: r => [r.ports && r.ports + ' ports', r.budget && r.budget + ' W'].filter(Boolean).join(', '),
          fields: [{ key: 'nom', label: 'Nom', list: 'pj-names' }, { key: 'ports', label: 'Nombre de ports', num: true, help: 'SFP compris si vous les listez.' }, { key: 'budget', label: 'Budget PoE (W)', num: true }] }), stats),
        block('Ports', '', rows(ctx, 'ports', { add: 'Ajouter un port', empty: 'Aucun port affecté.', paste: 'Port, Équipement ou Relié à, PoE, Emplacement', title: r => [r.port, r.materiel].filter(Boolean).join('  '), sub: r => [r.sw, r.usage, r.lieu].filter(Boolean).join(' · '), meta: r => r.poe,
          fields: [{ key: 'port', label: 'Port', help: 'Un port ou une série : P1 à P3.' }, { key: 'materiel', label: 'Équipement', list: 'pj-names' }, { key: 'poe', label: 'PoE par port', list: 'pj-poe', help: 'Norme ou watts. Une norme compte pour son maximum.' }, { key: 'sw', label: 'Switch (si plusieurs)', list: 'pj-switchs' }, { key: 'usage', label: 'Usage' }, { key: 'lieu', label: 'Emplacement' }] })),
        block('Liaisons directes', 'Tout ce qui ne passe pas par le switch : HDMI, USB, XLR, haut-parleurs.', rows(ctx, 'liaisons', { add: 'Ajouter une liaison', empty: 'Aucune liaison directe.', paste: 'De, Port, Câble, Vers, Port', title: r => r.de || r.vers ? (r.de || '?') + ' → ' + (r.vers || '?') : '', sub: r => [r.portDe, r.portVers].filter(Boolean).join(' → '), meta: r => r.cable,
          fields: [{ key: 'de', label: 'De', list: 'pj-names' }, { key: 'portDe', label: 'Port de départ' }, { key: 'vers', label: 'Vers', list: 'pj-names' }, { key: 'portVers', label: 'Port d\'arrivée' }, { key: 'cable', label: 'Câble' }, { key: 'note', label: 'Remarque' }] })),
        h('p', { class: 'pp-actions' }, h('a', { class: 'btn btn--ghost', href: '#/outils/longueurs' }, 'Vérifier une longueur de câble'), h('a', { class: 'btn btn--ghost', href: '#/outils/video' }, 'Calculer un débit vidéo'))];
    },

    reserves: ctx => [
      block('Points à confirmer', 'Ce qui bloque ou reste flou, et la personne qui a la réponse.', rows(ctx, 'reserves', { add: 'Ajouter un point', empty: 'Aucun point ouvert.', paste: 'Point, Avec', title: r => r.texte, sub: r => [r.avec, fmtDate(r.echeance)].filter(Boolean).join(' · '), meta: r => r.etat === 'clos' ? 'Réglé' : 'Ouvert',
        fields: [{ key: 'texte', label: 'Point à confirmer', long: true, rows: 2 }, { key: 'avec', label: 'Avec', list: 'pj-avec' }, { key: 'echeance', label: 'Réponse attendue le', type: 'date' }, { key: 'etat', label: 'État', options: [['', 'Ouvert'], ['clos', 'Réglé']] }] })),
      block('Risques et plans B', '', rows(ctx, 'risques', { add: 'Ajouter un risque', empty: 'Aucun risque noté.', paste: 'Risque, Proba, Impact, Prévention, Plan B', title: r => r.risque, sub: r => r.planb ? 'Plan B : ' + short(r.planb) : 'Sans plan B', meta: r => { const c = (E.num(r.proba) || 0) * (E.num(r.impact) || 0); return c ? c + ' sur 9' : ''; },
        fields: [{ key: 'risque', label: 'Risque', wide: true }, { key: 'proba', label: 'Probabilité', options: [['', '—'], ['1', '1, faible'], ['2', '2, moyenne'], ['3', '3, forte']] }, { key: 'impact', label: 'Impact', options: [['', '—'], ['1', '1, faible'], ['2', '2, moyen'], ['3', '3, fort']] }, { key: 'prevention', label: 'Prévention', long: true, rows: 2 }, { key: 'planb', label: 'Plan B', long: true, rows: 2 }] }))],

    controle: ctx => {
      const { list } = counts(ctx.p);
      const group = (niveau, title) => { const l = list.filter(x => x.niveau === niveau); return l.length ? block(title + ' (' + l.length + ')', '', h('ul', { class: 'pj-checks pj-checks--' + niveau }, l.map(x => h('li', null, h('span', null, x.texte), h('a', { href: href(ctx.p, x.onglet) }, 'Ouvrir ' + TABS.find(t => t[0] === x.onglet)[1]))))) : null; };
      return list.length ? [group('erreur', 'À corriger'), group('alerte', 'À vérifier'), group('info', 'À savoir')] : [block('Dossier cohérent', 'Aucun écart trouvé entre le besoin, le matériel et le câblage.')];
    },

    dossier: ctx => [
      block('Le fonctionnement, en phrases simples', 'Cinq ou six phrases que le client comprend sans vous.', field(ctx.p, { key: 'fonctionnement', label: 'Explication', long: true, rows: 9 }, ctx.changed)),
      block('Remettre le dossier', '', h('ul', { class: 'pj-out' },
        out('Pour le client', 'Besoin, réponses, fonctionnement, matériel sans prix et questions à lui poser.', 'PDF client', () => exportPdf(ctx.p, true)),
        out('Pour l\'installateur', 'Dossier complet, avec câblage, réserves, risques et prix.', 'PDF complet', () => exportPdf(ctx.p, false)),
        out('Pour Excel', 'Une feuille par rubrique.', 'Tableur .xlsx', () => exportXlsx(ctx.p)),
        out('Pour Notion', 'Copie tout le dossier : collez-le dans une page.', 'Copier', () => A.copyText(E.markdown(ctx.p), 'Dossier copié')))),
      block('Sauvegarde', ctx.p.sauve ? 'Dernière sauvegarde le ' + fmtDate(ctx.p.sauve) + '.' : 'Ce projet n\'existe que dans ce navigateur.', h('div', { class: 'pp-actions' },
        h('button', { type: 'button', class: 'btn btn--primary', onclick: () => { ctx.p.sauve = today(); save(ctx.p, false); A.downloadFile(slug(ctx.p.nom) + '.json', JSON.stringify(ctx.p, null, 2), 'application/json'); ctx.redraw(); } }, 'Télécharger la sauvegarde'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { const c = E.create(Object.assign({}, ctx.p, { id: null, nom: ctx.p.nom + ' (copie)', sauve: '' })); if (save(c)) { toast('Copie créée'); navigate(href(c)); } } }, 'Dupliquer en nouvelle version'),
        h('button', { type: 'button', class: 'btn btn--ghost', onclick: () => { if (window.confirm('Supprimer « ' + ctx.p.nom + ' » de cet appareil ? Sans sauvegarde, il sera perdu.')) { write(all().filter(x => x.id !== ctx.p.id)); toast('Projet supprimé'); navigate('#/projets'); } } }, 'Supprimer le projet')))]
  };
  const out = (title, text, label, run) => h('li', null, h('div', null, h('strong', null, title), h('p', { class: 'pp-note' }, text)), h('button', { type: 'button', class: 'btn btn--small', onclick: run }, label));

  /* ---------- exports ---------- */
  function download(name, blob) {
    const url = URL.createObjectURL(blob), a = h('a', { href: url, download: name });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Fichier « ' + name + ' » téléchargé');
  }
  async function exportPdf(p, client) {
    const { e } = counts(p);
    if (client && e && !window.confirm(plural(e, 'point reste', 'points restent') + ' à corriger dans ce dossier (rubrique Contrôle). Créer quand même le PDF client ?')) return;
    let PDF;
    try { PDF = await A.loadScript('pdf.js', 'DIAGSAV_PDF'); } catch (err) { toast('Export indisponible : ' + err.message); return; }
    const date = fmtDate(today());
    const doc = PDF.create({ title: p.nom, footer: p.nom + ' — ' + date });
    const t = (title, cols, rows) => { if (!rows.length) return; doc.heading(title, { keep: 60 }); doc.table(cols.map(([label, w]) => ({ label, w })), rows); };
    const paras = text => text.trim().split(/\n+/).forEach(x => doc.text(x, { after: 4 }));
    doc.text(p.nom, { size: 20, bold: true, after: 2 });
    doc.text([p.client, (client ? 'Présentation' : 'Dossier technique') + ' du ' + date, p.echeance ? 'fin du projet le ' + fmtDate(p.echeance) : ''].filter(Boolean).join(' · '), { size: 11, color: '#555555', after: 6 });
    if (p.brief.trim()) { doc.heading('Le besoin'); paras(p.brief); }
    t('Réponse au besoin', [['Exigence', .34], ['Solution', .5], ['État', .16]], p.besoins.map(b => [b.exigence, b.solution || '—', b.solution ? E.ETAT[b.etat] || 'OK' : 'Sans réponse']));
    if (p.fonctionnement.trim()) { doc.heading('Le fonctionnement'); paras(p.fonctionnement); }
    t('Les choix et leur justification', client ? [['Sujet', .24], ['Retenu', .28], ['Pourquoi', .48]] : [['Sujet', .18], ['Retenu', .22], ['Écarté', .2], ['Pourquoi', .4]], p.choix.map(c => client ? [c.sujet, c.retenu, c.pourquoi] : [c.sujet, c.retenu, c.ecarte, c.pourquoi]));
    if (client) t('Le matériel', [['Lot', .2], ['Matériel', .56], ['Qté', .08], ['Fourni par', .16]], p.materiel.map(r => [r.lot, r.nom, E.qty(r), E.FOURNI[r.fourni] || 'Nous']));
    else {
      t('Liste du matériel', [['Lot', .11], ['Matériel', .33], ['Qté', .06], ['Prix HT', .12], ['Fourni par', .12], ['Remarque', .26]], p.materiel.map(r => { const l = E.linePrice(p, r); return [r.lot, r.nom + (r.reperes ? ' [' + r.reperes + ']' : ''), E.qty(r), l == null ? '—' : E.euro(l), E.FOURNI[r.fourni] || 'Nous', r.remarque]; }));
      if (p.materiel.some(r => E.num(r.prix) != null)) doc.text('Total HT : ' + E.euro(E.total(p)), { bold: true });
      for (const s of E.switchStats(p)) if (s.used) { doc.heading('Ports : ' + s.nom, { keep: 60 }); doc.text(s.used + ' ports utilisés' + (s.ports ? ' sur ' + s.ports : '') + ', ' + s.watts.toLocaleString('fr-FR') + ' W de PoE' + (s.budget ? ' sur ' + s.budget + ' W' : ''), { size: 9.5, color: '#555555', after: 4 });
        const first = !p.switchs.length || p.switchs[0].nom === s.nom;
        doc.table([{ label: 'Port', w: .13 }, { label: 'Équipement', w: .37 }, { label: 'PoE', w: .12 }, { label: 'Usage', w: .19 }, { label: 'Emplacement', w: .19 }], p.ports.filter(r => r.sw ? A.normalize(r.sw) === A.normalize(s.nom) : first).map(r => [r.port, r.materiel, r.poe, r.usage, r.lieu])); }
      t('Liaisons directes', [['De', .25], ['Port', .14], ['Câble', .19], ['Vers', .26], ['Port', .16]], p.liaisons.map(l => [l.de, l.portDe, l.cable, l.vers, l.portVers]));
    }
    const open = p.reserves.filter(r => r.texte.trim() && r.etat !== 'clos' && (!client || /client|dsi/i.test(r.avec)));
    t(client ? 'À confirmer avec vous' : 'Points à confirmer', [['Point', .68], ['Avec', .16], ['Pour le', .16]], open.map(r => [r.texte, r.avec, fmtDate(r.echeance)]));
    if (!client) t('Risques et plans B', [['Risque', .28], ['Criticité', .1], ['Prévention', .31], ['Plan B', .31]], p.risques.map(r => [r.risque, (E.num(r.proba) || 0) * (E.num(r.impact) || 0) || '—', r.prevention, r.planb]));
    download(slug(p.nom) + (client ? '-client' : '-dossier') + '.pdf', doc.toBlob());
  }
  async function exportXlsx(p) {
    let X;
    try { X = await A.loadScript('reco-export.js', 'DIAGSAV_RECO_EXPORT'); } catch (err) { toast('Export indisponible : ' + err.message); return; }
    const sheets = [
      { name: 'Besoin', widths: [44, 70, 16], rows: [['Exigence', 'Solution', 'État'], ...p.besoins.map(b => [b.exigence, b.solution, E.ETAT[b.etat] || 'OK'])] },
      { name: 'Choix', widths: [30, 34, 34, 60, 12], rows: [['Sujet', 'Retenu', 'Écarté', 'Pourquoi', 'Date'], ...p.choix.map(c => [c.sujet, c.retenu, c.ecarte, c.pourquoi, fmtDate(c.date)])] },
      { name: 'Matériel', widths: [16, 46, 30, 7, 14, 18, 60], rows: [['Lot', 'Matériel', 'Repères', 'Qté', 'Prix HT (ligne)', 'Fourni par', 'Remarque'], ...p.materiel.map(r => [r.lot, r.nom, r.reperes, E.qty(r), E.linePrice(p, r), E.FOURNI[r.fourni] || 'Nous', r.remarque]), ['', 'Total HT', '', '', E.total(p), '', '']] },
      { name: 'Ports', widths: [24, 12, 40, 12, 24, 24], rows: [['Switch', 'Port', 'Équipement', 'PoE', 'Usage', 'Emplacement'], ...p.ports.map(r => [r.sw || (p.switchs[0] || {}).nom, r.port, r.materiel, r.poe, r.usage, r.lieu])] },
      { name: 'Liaisons', widths: [34, 20, 26, 34, 20, 30], rows: [['De', 'Port', 'Câble', 'Vers', 'Port', 'Remarque'], ...p.liaisons.map(l => [l.de, l.portDe, l.cable, l.vers, l.portVers, l.note])] },
      { name: 'Points à confirmer', widths: [80, 18, 14, 10], rows: [['Point', 'Avec', 'Pour le', 'État'], ...p.reserves.map(r => [r.texte, r.avec, fmtDate(r.echeance), r.etat === 'clos' ? 'Réglé' : 'Ouvert'])] },
      { name: 'Risques', widths: [44, 8, 8, 60, 60], rows: [['Risque', 'Proba.', 'Impact', 'Prévention', 'Plan B'], ...p.risques.map(r => [r.risque, E.num(r.proba), E.num(r.impact), r.prevention, r.planb])] }
    ];
    download(slug(p.nom) + '.xlsx', X.workbook(sheets));
  }

  /* ---------- un projet ---------- */
  function pageProject(root, id, tab) {
    const p = all().find(x => x.id === id);
    if (!p) { toast('Ce projet n\'est pas sur cet appareil'); navigate('#/projets', { replace: true }); return; }
    if (!VIEWS[tab]) tab = 'besoin';
    const title = h('h1', { class: 'pj-title', tabindex: '-1' });
    const badge = h('a', { href: href(p, 'controle') });
    const lists = h('div', { hidden: true });
    const body = h('div');
    const crumbs = () => A.renderCrumbs([{ label: 'Accueil', href: '#/' }, { label: 'Projets', href: '#/projets' }, { label: p.nom || 'Sans nom' }]);
    const ctx = {
      p, onChange: null,
      title() { title.textContent = p.nom || 'Sans nom'; crumbs(); },
      refresh() {
        const s = status(counts(p));
        badge.className = 'pj-state pj-state--' + s.cls; badge.textContent = s.text;
        const opts = (idl, values) => h('datalist', { id: idl }, [...new Set(values.filter(Boolean))].map(v => h('option', { value: v })));
        fill(lists,
          opts('pj-names', p.materiel.flatMap(r => r.reperes ? r.reperes.split(/[,;]/).map(x => x.trim()) : [r.nom])),
          opts('pj-switchs', p.switchs.map(s2 => s2.nom)), opts('pj-poe', ['Non', 'PoE', 'PoE+', 'PoE++', 'PoE++ type 4']),
          opts('pj-avec', ['Client', 'DSI', 'Prestataire', 'Fabricant', 'Interne']),
          opts('pj-products', [...A.data().products.values()].map(A.productLabel)));
      },
      changed() { save(p); ctx.refresh(); if (ctx.onChange) ctx.onChange(); },
      redraw() { ctx.onChange = null; fill(body, VIEWS[tab](ctx)); }
    };
    ctx.title(); ctx.refresh();
    fill(root, h('header', { class: 'pj-head' }, title, badge),
      h('nav', { class: 'filters filters--text pp-tabs pj-tabs', 'aria-label': 'Rubriques du projet' }, TABS.map(([t, l]) => h('a', { class: 'ftext', href: href(p, t), 'aria-current': t === tab ? 'true' : null }, l))),
      body, lists);
    ctx.redraw();
    window.scrollTo(0, 0);
  }

  /** Lien vers les questions, rattachées au projet ; reprend les réponses déjà données. */
  function recoLink(p) {
    const qs = (p.reco.split('?')[1] || '').split('&').filter(x => x && !x.startsWith('projet='));
    return '#/recommander?' + ['projet=' + p.id, ...qs].join('&');
  }
  /** Verse une recommandation (dossier construit par app.js) dans le projet, ou dans un nouveau. */
  function fromReco(d, hash, lien) {
    const base = lien ? all().find(x => x.id === lien.id) : E.create({ nom: 'Nouveau projet' });
    if (!base) { toast('Ce projet n\'est plus sur cet appareil'); return; }
    if (base.materiel.some(r => r.origine === 'reco') && !window.confirm('Remplacer le matériel et les liaisons proposés la dernière fois ? Vos lignes saisies à la main et vos prix sont gardés.')) return;
    const r = E.applyReco(base, d, hash, today());
    if (!save(r.projet)) return;
    toast(plural(r.ajoutes, 'matériel proposé', 'matériels proposés') + (r.gardes.length ? ', ' + plural(r.gardes.length, 'déjà présent', 'déjà présents') : ''));
    navigate(href(r.projet, lien ? 'materiel' : 'besoin'));
  }

  async function loadRules() {
    try { regles = (await A.loadJson('data/projets.json')).incompatibilites || []; } catch (err) { console.error('[Assistant AV]', err); }
  }
  async function render(route, root) {
    await loadRules();
    const [id, tab] = route.sub || [];
    if (id) pageProject(root, id, tab); else await pageList(root);
  }
  /** Derniers projets, pour l'accueil. */
  const recent = async n => { await loadRules(); return all().sort((a, b) => b.maj.localeCompare(a.maj)).slice(0, n).map(card); };
  const get = id => all().find(x => x.id === id) || null;

  window.DIAGSAV_PROJETS = { render, recent, get, fromReco };
})();
