/* =========================================================================
   Assistant AV — moteur des dossiers de projet (site et tests, sans interface)
   - modèle d'un projet et nettoyage d'un fichier importé
   - lecture d'un tableau collé (Notion, Excel, Markdown)
   - contrôle de cohérence : totaux, matériel, ports, PoE, besoin, réserves
   - export Markdown (à coller dans Notion)
   Aucune donnée ne quitte l'appareil.
   ========================================================================= */
(() => {
  'use strict';

  /* ---------------- Modèle ---------------- */
  const SCHEMA = {
    besoins:   ['exigence', 'solution', 'etat'],
    choix:     ['sujet', 'retenu', 'ecarte', 'pourquoi', 'date', 'origine'],
    materiel:  ['lot', 'nom', 'reperes', 'qte', 'prix', 'fourni', 'cable', 'etat', 'remarque', 'origine'],
    switchs:   ['nom', 'ports', 'budget', 'origine'],
    ports:     ['sw', 'port', 'materiel', 'poe', 'usage', 'lieu', 'origine'],
    liaisons:  ['de', 'portDe', 'cable', 'vers', 'portVers', 'lot', 'note', 'origine'],
    reserves:  ['texte', 'avec', 'echeance', 'etat'],
    risques:   ['risque', 'proba', 'impact', 'prevention', 'planb']
  };
  const FIELDS = ['nom', 'client', 'echeance', 'brief', 'fonctionnement', 'prixMode', 'totalAnnonce', 'reco', 'ignore'];
  const str = v => v == null ? '' : typeof v === 'object' ? '' : String(v);

  function create(values = {}) {
    const p = { v: 1, id: values.id || Date.now().toString(36) + Math.random().toString(36).slice(2, 6), maj: values.maj || '', sauve: values.sauve || '' };
    for (const f of FIELDS) p[f] = str(values[f]);
    if (!/^#\/recommander\?[\w=&%.+-]*$/.test(p.reco)) p.reco = '';
    if (p.prixMode !== 'unite') p.prixMode = 'ligne';
    for (const [k, cols] of Object.entries(SCHEMA)) {
      p[k] = (Array.isArray(values[k]) ? values[k] : []).filter(r => r && typeof r === 'object')
        .map(r => Object.fromEntries(cols.map(c => [c, str(r[c])])));
    }
    return p;
  }
  /** Projet lu dans un fichier : seuls les champs connus sont repris, en texte. */
  function clean(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw) || typeof raw.nom !== 'string') throw new Error('ce fichier n\'est pas un projet');
    return create(Object.assign({}, raw, { id: /^[a-z0-9]{4,30}$/.test(raw.id) ? raw.id : undefined, maj: str(raw.maj), sauve: str(raw.sauve) }));
  }

  /* Prix et suivi (points à confirmer, risques, choix) masqués pour le moment : les valeurs déjà
     saisies sont conservées, mais ni affichées, ni contrôlées, ni exportées. true pour les réactiver. */
  const options = { prix: false, suivi: false, details: false };   // details : fourni par, état, à câbler, repères
  /** Le projet sans ses rubriques masquées, pour le contrôle et les exports. */
  const visible = p => options.suivi ? p : Object.assign({}, p, { choix: [], reserves: [], risques: [] });

  /* ---------------- Nombres ---------------- */
  /** « 1 057,50 € », « ≈ 50 € », « 14 300.44 » → nombre ; null si absent. */
  function num(text) {
    let t = str(text).replace(/[\s  ]/g, '');
    const m = t.match(/-?\d[\d.,]*/);
    if (!m) return null;
    t = m[0].replace(/[.,]$/, '');
    if (t.includes(',')) t = t.replace(/\./g, '').replace(',', '.');
    const n = Number(t);
    return isFinite(n) ? n : null;
  }
  const euro = n => n.toLocaleString('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).replace(/[  ]/g, ' ') + ' €';
  const qty = r => { const n = num(r.qte); return n == null ? 1 : n; };
  const unitPrice = (p, r) => { const n = num(r.prix); if (n == null) return null; return p.prixMode === 'unite' ? n : (qty(r) ? n / qty(r) : n); };
  const linePrice = (p, r) => { const n = num(r.prix); if (n == null) return null; return p.prixMode === 'unite' ? n * qty(r) : n; };
  const total = p => Math.round(p.materiel.reduce((s, r) => s + (linePrice(p, r) || 0), 0) * 100) / 100;

  /** Puissance réservée par port : nombre de watts, ou maximum de la norme. null = PoE sans valeur. */
  function watts(text) {
    const t = str(text).toLowerCase().replace(/\s/g, '');
    if (!t || /^(non|-|—|0w?)$/.test(t)) return 0;
    if (/préciser/.test(t)) return null;
    const w = t.match(/(\d+(?:[.,]\d+)?)w?$/);
    if (w && !/type|classe|802/.test(t)) return Number(w[1].replace(',', '.'));
    if (/type4|classe[78]/.test(t)) return 90;
    if (/poe\+\+|802\.3bt|type3|classe[56]/.test(t)) return 60;
    if (/poe\+|802\.3at|classe4/.test(t)) return 30;
    if (/poe|802\.3af/.test(t)) return 15.4;
    return null;
  }

  /* ---------------- Rapprochement des noms ---------------- */
  const norm = t => str(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[’'`]/g, ' ').replace(/[^a-z0-9+]+/g, ' ').trim();
  const SMALL = new Set(['de', 'du', 'des', 'la', 'le', 'les', 'l', 'd', 'un', 'une', 'et', 'a', 'en', 'vers', 'sur']);
  const PLACE = new Set(['gauche', 'droit', 'droite', 'avant', 'arriere', 'totem', 'mur', 'table', 'baie', 'plafond', 'zone', 'main', 'cravate']);
  const KIND = new Set(['camera', 'ampli', 'amplificateur', 'micro', 'micros', 'ecran', 'enceinte', 'enceintes', 'hp', 'switch', 'projecteur', 'videoprojecteur', 'processeur', 'recepteur', 'console']);
  const toks = t => norm(t).split(' ').filter(x => x && !SMALL.has(x));
  const within = (a, b) => a.length > 0 && a.every(x => b.includes(x));
  const reperes = r => str(r.reperes).split(/[,;\n]/).map(x => x.trim()).filter(Boolean);
  const FREE = /^(libres?|reserve|non cable|-|)$/;

  /** Lignes de matériel désignées par un nom de câblage. [] si aucune. */
  function resolve(p, name) {
    const n = norm(name);
    const exact = p.materiel.filter(r => norm(r.nom) === n || reperes(r).some(x => norm(x) === n));
    if (exact.length) return exact;
    const bare = str(name).replace(/\([^)]*\)/g, ' ');
    const bag = r => toks([r.nom, r.reperes].join(' '));
    const light = toks(bare.replace(/n\s?°\s*\d+(\s*(à|et|-)\s*\d+)?/gi, ' ').replace(/\d+\s*(["”″]|pouces)/gi, ' ')).filter(x => !PLACE.has(x));
    for (const t of [toks(bare), light]) {
      const hit = p.materiel.filter(r => within(t, bag(r)));
      if (hit.length) return hit;
    }
    // « Ampli SPA-Qf 60x4 » : le genre de l'appareil peut manquer dans la liste si la référence est identique
    const ref = light.filter(x => !KIND.has(x));
    return ref.length < light.length && ref.some(x => /\d/.test(x)) ? p.materiel.filter(r => within(ref, bag(r))) : [];
  }
  /** Matériel le plus ressemblant, pour proposer une correction. */
  function nearest(p, name) {
    const a = toks(name);
    let best = null, score = 0;
    for (const r of p.materiel) {
      const b = toks(r.nom.replace(/\([^)]*\)/g, ' '));
      const common = a.filter(x => b.includes(x) && x.length > 2).length;
      const s = common / Math.max(1, Math.min(a.length, b.length));
      if (s > score) { score = s; best = r; }
    }
    return score >= 0.5 ? best : null;
  }

  /** « P1 à P3 » → [P1, P2, P3] ; « P14, P16 » → [P14, P16]. */
  function expandPorts(text) {
    const out = [];
    for (const part of str(text).split(/[,;]|\bet\b/i)) {
      const t = part.trim();
      if (!t) continue;
      const m = t.match(/^(.*?)(\d+)\s*(?:à|a|-|–|>|→)\s*\D*?(\d+)$/i);
      if (m && +m[3] >= +m[2] && +m[3] - +m[2] < 100) for (let i = +m[2]; i <= +m[3]; i++) out.push((m[1].trim() + i).toUpperCase());
      else out.push(t.toUpperCase().replace(/\s+/g, ''));
    }
    return out;
  }
  const GENERIC_PORT = /^(usb( ?[23]( \d)?)?( ?[abc])?|hdmi|rj45|xlr|dp|ethernet|secteur|vch|codec|gpio|lan|poe\+*|\d+( \d)?g|sfp\+?|)$/;   // types de port, sans numéro : plusieurs liaisons possibles

  /* ---------------- Recherche du menu déroulant ---------------- */
  const squash = t => norm(t).replace(/ /g, '');
  /** Une faute de frappe au plus (lettre en trop, manquante, changée ou inversée). */
  function near1(a, b) {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; while (i < a.length && a[i] === b[i]) i++;
    const x = a.slice(i), y = b.slice(i);
    return x.slice(1) === y.slice(1) || x.slice(1) === y || x === y.slice(1) || (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2));
  }
  /** items : [{ value, sub, mots }] → les plus proches d'abord. Chaque mot tapé doit être trouvé. */
  function rank(items, query, synonyms = {}) {
    const ts = norm(query).split(' ').filter(t => t && !SMALL.has(t));
    if (!ts.length) return items.slice();
    const whole = squash(query), out = [];
    items.forEach((it, i) => {
      const name = norm(it.value), words = name.split(' '), tight = squash(it.value), other = norm([it.sub, it.mots].join(' ')), ow = other.split(' ');
      let score = tight === whole ? 100 : tight.startsWith(whole) ? 40 : tight.includes(whole) ? 25 : 0;
      for (const t of ts) {
        const s = synonyms[t] && norm(synonyms[t]);
        if (words.includes(t)) score += 12;
        else if (words.some(w => w.startsWith(t))) score += 9;
        else if (tight.includes(t)) score += 6;
        else if (ow.some(w => w.startsWith(t))) score += 4;
        else if (s && (name.includes(s) || other.includes(s))) score += 3;
        else if (t.length > 3 && [...words, ...ow].some(w => near1(t, w) || (w.length > t.length && near1(t, w.slice(0, t.length))))) score += 1;
        else if (!tight.includes(whole)) return;
      }
      out.push({ it, score, i });
    });
    return out.sort((a, b) => b.score - a.score || a.i - b.i).map(x => x.it);
  }

  /* ---------------- Budget par switch ---------------- */
  function switchStats(p) {
    const names = p.switchs.length ? p.switchs : (p.ports.length ? [{ nom: '', ports: '', budget: '' }] : []);
    return names.map((s, i) => {
      const rows = p.ports.filter(r => norm(r.sw) === norm(s.nom) || (!norm(r.sw) && i === 0)).filter(r => !FREE.test(norm(r.materiel)));
      let w = 0, used = 0; const unknown = [];
      for (const r of rows) {
        const n = Math.max(1, expandPorts(r.port).length), x = watts(r.poe);
        used += n;
        if (x == null) unknown.push(r); else w += x * n;
      }
      return { nom: s.nom || 'Switch', ports: num(s.ports), budget: num(s.budget), used, watts: Math.round(w * 10) / 10, unknown, sfp: rows.filter(r => /sfp/i.test(r.port)).reduce((t, r) => t + expandPorts(r.port).length, 0) };
    });
  }

  /* ---------------- Contrôle de cohérence ---------------- */
  /** → [{ niveau: 'erreur' | 'alerte' | 'info', onglet, texte }] */
  function check(p, today = new Date().toISOString().slice(0, 10), regles = []) {
    p = visible(p);
    const out = [];
    const add = (niveau, onglet, texte) => { if (!out.some(x => x.texte === texte)) out.push({ niveau, onglet, texte }); };
    const q = t => '« ' + t + ' »';
    const some = (list, max = 4) => list.slice(0, max).join(', ') + (list.length > max ? ' et ' + (list.length - max) + ' autre(s)' : '');

    // Incompatibilités connues (data/projets.json, avec leur source)
    for (const r of regles) if (r.materiels.every(m => p.materiel.some(x => within(toks(m), toks(x.nom))))) add('erreur', 'materiel', r.texte + (r.source ? ' Source : ' + r.source + '.' : ''));

    // Besoin
    if (!p.besoins.length) add('alerte', 'besoin', 'Aucune exigence saisie : le dossier ne peut pas être comparé au brief.');
    for (const b of p.besoins) {
      if (!b.exigence.trim()) continue;
      if (!b.solution.trim()) add('erreur', 'besoin', 'Exigence sans réponse : ' + q(b.exigence) + '.');
      else if (b.etat === 'confirmer') add('alerte', 'besoin', 'Réponse à confirmer : ' + q(b.exigence) + '.');
      else if (b.etat === 'ecart') add('info', 'besoin', 'Écart assumé, à annoncer au client : ' + q(b.exigence) + '.');
    }

    // Choix écartés encore présents
    for (const c of p.choix) {
      if (!c.retenu.trim() && c.sujet.trim()) add('alerte', 'choix', 'Choix à trancher : ' + q(c.sujet) + '.');
      for (const e of c.ecarte.split(/[,;\n]/).map(x => x.trim()).filter(x => norm(x).length > 2)) {
        const t = toks(e), where = [];
        if (p.materiel.some(r => within(t, toks(r.nom)))) where.push('le matériel');
        if ([...p.ports.map(r => r.materiel), ...p.liaisons.flatMap(l => [l.de, l.vers])].some(x => within(t, toks(x)))) where.push('le câblage');
        if (p.besoins.some(b => within(t, toks(b.solution)))) where.push('les réponses au besoin');
        if (where.length) add('erreur', 'choix', q(e) + ' est écarté, mais figure encore dans ' + where.join(' et ') + '.');
      }
    }

    // Matériel : total, prix, doublons, repères
    const sum = total(p), said = num(p.totalAnnonce);
    if (options.prix && said != null && Math.abs(said - sum) >= 0.01) add('erreur', 'materiel', 'Total annoncé ' + euro(said) + ', somme des lignes ' + euro(sum) + ' : écart de ' + euro(Math.abs(said - sum)) + '.');
    const priced = options.prix && p.materiel.some(r => num(r.prix) != null);
    if (priced) {
      const none = p.materiel.filter(r => r.nom.trim() && (r.fourni || 'nous') === 'nous' && num(r.prix) == null).map(r => r.nom);
      if (none.length) add('alerte', 'materiel', 'Sans prix, donc absent du total : ' + some(none) + '.');
    }
    const seen = new Map();
    for (const r of p.materiel) {
      const n = norm(r.nom);
      if (!n) continue;
      if (seen.has(n)) add('alerte', 'materiel', 'Matériel saisi deux fois : ' + q(r.nom) + '.');
      seen.set(n, r);
      const reps = reperes(r);
      if (options.details && reps.length > qty(r)) add('erreur', 'materiel', q(r.nom) + ' : ' + reps.length + ' repères pour une quantité de ' + qty(r) + '.');
      const ttc = r.remarque.match(/(\d[\d\s  .,]*)\s*€\s*TTC/i), u = unitPrice(p, r);
      if (options.prix && ttc && u != null) {
        const ht = num(ttc[1]) / 1.2;
        if (Math.abs(u - ht) > ht * 0.05) add('info', 'materiel', q(r.nom) + ' : ' + euro(u) + ' dans la liste, mais la remarque cite ' + euro(num(ttc[1])) + ' TTC, soit ' + euro(ht) + ' HT (TVA 20 %).');
      }
    }

    const doubt = p.materiel.filter(r => r.nom.trim() && r.etat === 'confirmer').map(r => r.nom);
    if (options.details && doubt.length) add('alerte', 'materiel', 'À confirmer : ' + some(doubt) + '.');

    // Câblage
    const ends = [...p.ports.map(r => r.materiel), ...p.liaisons.flatMap(l => [l.de, l.vers])].filter(x => !FREE.test(norm(x)));
    const wired = new Set();
    for (const e of ends) {
      const hit = resolve(p, e);
      hit.forEach(r => wired.add(r));
      if (!hit.length) {
        const near = nearest(p, e);
        if (near) wired.add(near);
        add('erreur', 'cablage', q(e) + ' figure au câblage, mais pas dans la liste du matériel' + (near ? ' (elle contient ' + q(near.nom) + ')' : '') + '.');
      }
    }
    for (const s of p.switchs) if (s.nom.trim()) resolve(p, s.nom).forEach(r => wired.add(r));
    if (ends.length) for (const r of p.materiel) {
      if (r.nom.trim() && r.cable !== 'non' && !wired.has(r)) add(options.details ? 'alerte' : 'info', 'cablage', q(r.nom) + ' est dans la liste, mais n\'est relié à rien.');
    }
    const portUse = new Map();
    for (const r of p.ports) for (const x of expandPorts(r.port)) {
      const k = norm(r.sw || (p.switchs[0] || {}).nom) + '|' + x;
      if (portUse.has(k)) add('erreur', 'cablage', 'Port ' + x + (r.sw ? ' de ' + q(r.sw) : ' du switch') + ' utilisé deux fois : ' + q(portUse.get(k)) + ' et ' + q(r.materiel) + '.');
      else portUse.set(k, r.materiel);
    }
    const endUse = new Map();
    for (const l of p.liaisons) {
      for (const [eq, port, other] of [[l.de, l.portDe, l.vers], [l.vers, l.portVers, l.de]]) {
        if (!norm(eq) || GENERIC_PORT.test(norm(port)) || FREE.test(norm(port))) continue;
        const k = norm(eq) + '|' + norm(port);
        if (endUse.has(k)) add('alerte', 'cablage', q(eq) + ', port ' + port + ' : deux liaisons (' + endUse.get(k) + ' et ' + other + ').');
        else endUse.set(k, other);
      }
      if (norm(l.de) && norm(l.vers) && FREE.test(norm(l.cable))) add('alerte', 'cablage', 'Câble non précisé entre ' + q(l.de) + ' et ' + q(l.vers) + '.');
    }

    // Switch et PoE
    for (const r of p.ports) if (norm(r.sw) && p.switchs.length && !p.switchs.some(s => norm(s.nom) === norm(r.sw))) add('erreur', 'cablage', 'Le port ' + r.port + ' est rattaché à ' + q(r.sw) + ', qui n\'est pas déclaré.');
    const w = s => s.watts.toLocaleString('fr-FR');
    for (const s of switchStats(p)) {
      if (s.unknown.length) add('alerte', 'cablage', s.nom + ' : puissance PoE à préciser pour ' + some(s.unknown.map(r => r.materiel)) + '.');
      if (s.ports != null && s.used > s.ports) add('erreur', 'cablage', s.nom + ' : ' + s.used + ' ports utilisés pour ' + s.ports + ' disponibles.');
      if (!p.switchs.length) { if (s.used) add('alerte', 'cablage', 'Aucun switch dans le projet : il en faut un de ' + s.used + (s.used > 1 ? ' ports' : ' port') + ' au moins' + (s.watts ? ', avec ' + w(s) + ' W de PoE' : '') + '.'); continue; }
      if (s.watts > 0 && s.budget == null) add('alerte', 'cablage', s.nom + ' : ' + w(s) + ' W de PoE à fournir, budget du switch non renseigné.');
      if (s.budget != null && s.watts > s.budget) add('erreur', 'cablage', s.nom + ' : ' + w(s) + ' W de PoE pour un budget de ' + s.budget + ' W.');
      else if (s.budget != null && s.watts > s.budget * 0.8) add('alerte', 'cablage', s.nom + ' : ' + w(s) + ' W de PoE sur ' + s.budget + ' W, moins de 20 % de marge.');
    }

    // Réserves, risques, dossier
    for (const r of p.reserves) {
      if (!r.texte.trim() || r.etat === 'clos') continue;
      if (r.echeance && r.echeance < today) add('erreur', 'reserves', 'Point en retard : ' + q(r.texte) + '.');
      else if (!r.avec) add('alerte', 'reserves', 'Personne à qui poser la question : ' + q(r.texte) + '.');
    }
    const open = p.reserves.filter(r => r.texte.trim() && r.etat !== 'clos').length;
    if (open) add('info', 'reserves', open + (open > 1 ? ' points encore ouverts.' : ' point encore ouvert.'));
    for (const r of p.risques) {
      const c = (num(r.proba) || 0) * (num(r.impact) || 0);
      if (r.risque.trim() && c >= 6 && !r.planb.trim()) add('erreur', 'reserves', 'Risque fort sans plan B : ' + q(r.risque) + '.');
      else if (r.risque.trim() && !r.prevention.trim()) add('alerte', 'reserves', 'Risque sans prévention : ' + q(r.risque) + '.');
    }
    if (p.echeance && p.echeance < today) add('alerte', 'besoin', 'La date de fin du projet est passée.');
    if (!p.fonctionnement.trim()) add('info', 'dossier', 'Le fonctionnement n\'est pas encore expliqué en phrases simples.');
    const order = { erreur: 0, alerte: 1, info: 2 };
    return out.sort((a, b) => order[a.niveau] - order[b.niveau]);
  }

  /* ---------------- Recommandation versée dans un projet ---------------- */
  const linkKey = l => [l.de, l.portDe, l.vers, l.portVers].map(norm).join('|');
  /** Noms sous lesquels une ligne apparaît au câblage : son nom et ses repères (« Modèle · salle 1 »). */
  const aliases = r => [r.nom, ...reperes(r)].filter(x => norm(x));
  /** Un appareil est remplacé : ses repères, ses ports et ses liaisons prennent le nouveau nom.
      Rien ne bouge si une autre ligne porte encore l'ancien nom. Renvoie le nombre de branchements mis à jour. */
  function rename(p, row, before, after) {
    if (!norm(before) || !norm(after) || norm(before) === norm(after) || p.materiel.some(r => r !== row && norm(r.nom) === norm(before))) return 0;
    const map = new Map([[norm(before), after]]);
    const reps = reperes(row).map(x => { const y = x.startsWith(before) ? after + x.slice(before.length) : x; map.set(norm(x), y); return y; });
    row.reperes = reps.join(', ');
    let n = 0;
    const move = (o, k) => { const y = map.get(norm(o[k])); if (y && y !== o[k]) { o[k] = y; if (o.origine === 'reco') o.origine = ''; n++; } };
    p.ports.forEach(r => move(r, 'materiel'));
    p.liaisons.forEach(l => { move(l, 'de'); move(l, 'vers'); });
    return n;
  }
  /** Ports et liaisons qui n'auraient plus d'appareil si cette ligne disparaissait. */
  function orphans(p, row) {
    const others = new Set(p.materiel.filter(r => r !== row).flatMap(aliases).map(norm));
    const mine = new Set(aliases(row).map(norm).filter(x => !others.has(x)));
    return { ports: p.ports.filter(r => mine.has(norm(r.materiel))), liaisons: p.liaisons.filter(l => mine.has(norm(l.de)) || mine.has(norm(l.vers))) };
  }

  /** Remplace ce que la recommandation précédente avait apporté ; garde les lignes saisies à la main,
      et les prix, repères ou remarques ajoutés aux lignes proposées. */
  function applyReco(p, d, hash, date) {
    const old = p.materiel.filter(r => r.origine === 'reco'), mine = p.materiel.filter(r => r.origine !== 'reco');
    const has = new Set(mine.map(r => norm(r.nom)));
    const added = [], kept = [];
    for (const n of d.nomenclature) {
      const nom = [n.marque, n.modele].filter(Boolean).join(' '), k = norm(nom), q = num(n.qte) || 1, rep = n.repere && norm(n.repere) !== k ? n.repere : '';
      if (has.has(k)) { if (!kept.includes(nom)) kept.push(nom); continue; }
      const twin = added.find(r => norm(r.nom) === k);
      if (twin) { twin.qte = String(qty(twin) + q); if (rep && !reperes(twin).includes(rep)) twin.reperes = [...reperes(twin), rep].join(', '); continue; }
      const prev = old.find(r => norm(r.nom) === k);
      added.push(prev ? Object.assign({}, prev, { qte: String(q), reperes: rep })
        : { lot: n.bloc.replace(/ · salle \d+$/i, ''), nom, reperes: rep, qte: String(q), etat: n.statut ? 'confirmer' : '', cable: n.type === 'Hors catalogue' || d.nomenclature.some(x => x.inclus === 'Inclus dans ' + nom) ? 'non' : '', remarque: [n.pourquoi, n.inclus, n.source].filter(Boolean).join(' · '), origine: 'reco' });
    }
    const choix = { sujet: 'Base matérielle proposée', retenu: 'Niveau ' + d.niveau, pourquoi: d.besoin.map(([q, a]) => q + ' ' + a).join(' ; '), date, origine: 'reco' };
    const points = d.points.filter(x => x[0] === 'Bloquant' || x[0] === 'À vérifier').map(x => ({ texte: x[1], avec: 'Interne' })).filter(x => !p.reserves.some(r => norm(r.texte) === norm(x.texte)));
    const links = d.liaisons.map(l => ({ de: l.de, portDe: l.portDe, vers: l.vers, portVers: l.portVers, cable: l.type, note: [l.longueur == null ? '' : l.longueur + ' m', l.note].filter(Boolean).join(' · '), origine: 'reco' }))
      .filter(l => !p.liaisons.some(x => x.origine !== 'reco' && linkKey(x) === linkKey(l)));
    const next = create(Object.assign({}, p, { reco: hash, materiel: [...mine, ...added], liaisons: [...p.liaisons.filter(l => l.origine !== 'reco'), ...links], choix: options.suivi ? [...p.choix.filter(c => c.origine !== 'reco'), choix] : p.choix, reserves: options.suivi ? [...p.reserves, ...points] : p.reserves }));
    return { projet: next, ajoutes: added.length, gardes: kept };
  }

  /* ---------------- Câblage préparé d'après le matériel ---------------- */
  const ignoreKey = (kind, r) => kind + '|' + (kind === 'liaisons' ? norm(r.de) + '|' + norm(r.vers) : norm(kind === 'ports' ? r.materiel : r.nom));
  const ignored = p => new Set(p.ignore.split('\n').filter(Boolean));
  /** Une proposition supprimée ne revient pas. */
  function dismiss(p, kind, r) { p.ignore = [...ignored(p).add(ignoreKey(kind, r))].join('\n'); }
  /** Recalcule les lignes proposées (origine « auto ») ; celles saisies, modifiées ou issues d'une recommandation restent.
      info(ligne) → { famille, marque, reseau: alimentation PoE ou null, sw: { ports, budget }, poeOut } ou null si inconnu. */
  function autoCable(p, info, regles = []) {
    const no = ignored(p), same = (a, b) => norm(a) === norm(b);
    for (const k of ['switchs', 'ports', 'liaisons']) p[k] = p[k].filter(r => r.origine !== 'auto');
    const rows = p.materiel.filter(r => norm(r.nom) && r.cable !== 'non').map(r => ({ r, i: info(r) || {}, noms: aliases(r) }));
    const isSw = x => !!x.i.sw;
    for (const x of rows.filter(isSw)) for (let n = 1; n <= Math.min(8, Math.max(1, qty(x.r))); n++) {
      const s = { nom: qty(x.r) > 1 ? x.r.nom + ' n°' + n : x.r.nom, ports: str(x.i.sw.ports), budget: str(x.i.sw.budget), origine: 'auto' };
      if (!no.has(ignoreKey('switchs', s)) && !p.switchs.some(y => same(y.nom, s.nom) || same(y.nom, x.r.nom))) p.switchs.push(s);
    }
    // noms déjà câblés à la main, même écrits autrement (« Caméra NC-20x60 » pour « Q-SYS NC-20x60 »)
    const handmade = new Set();
    for (const n of [...p.ports.map(r => r.materiel), ...p.liaisons.flatMap(l => [l.de, l.vers])]) if (!rows.some(x => x.noms.some(y => same(y, n)))) resolve(p, n).forEach(r => handmade.add(r));
    const linked = x => handmade.has(x.r) || p.liaisons.some(l => x.noms.some(n => same(n, l.de) || same(n, l.vers)));
    const direct = new Set();
    for (const g of regles) {
      const pick = list => rows.filter(x => list.includes(x.i.famille) && (!g.marque || x.i.marque === g.marque));
      if (g.sauf && pick(g.sauf).length) continue;
      const A = pick(g.de), B = pick(g.vers).filter(x => !g.poe_out || x.i.poeOut);
      if (!A.length || !B.length || (A.length > 1 && B.length > 1)) continue;     // plusieurs choix possibles : on ne devine pas
      for (const a of A) for (const b of B) {
        if (linked(a) && linked(b) && (handmade.has(a.r) || handmade.has(b.r) || p.liaisons.some(l => l.origine !== 'auto' && a.noms.concat(b.noms).some(n => same(n, l.de) || same(n, l.vers))))) continue;
        if (g.hors_reseau && a.i.reseau != null && b.i.reseau != null) continue;
        const l = { de: a.r.nom, portDe: '', cable: g.cable, vers: b.r.nom, portVers: '', lot: '', note: '', origine: 'auto' };
        if (no.has(ignoreKey('liaisons', l)) || p.liaisons.some(y => (same(y.de, l.de) && same(y.vers, l.vers)) || (same(y.de, l.vers) && same(y.vers, l.de)))) continue;
        p.liaisons.push(l);
        if (g.poe_out) direct.add(a);
      }
    }
    // ports : numéros libres, switch après switch
    const taken = p.switchs.map((s, i) => {
      const set = new Set(p.ports.filter(r => same(r.sw, s.nom) || (!norm(r.sw) && i === 0)).flatMap(r => expandPorts(r.port)));
      const busy = p.liaisons.filter(l => l.origine !== 'auto' && (same(l.de, s.nom) || same(l.vers, s.nom))).length;
      for (let n = 1; n <= busy; n++) set.add('P' + n);
      return set;
    });
    const label = list => { const c = list.every((n, i) => !i || n === list[i - 1] + 1); return list.length > 1 && c ? 'P' + list[0] + ' à P' + list[list.length - 1] : list.map(n => 'P' + n).join(', '); };
    for (const x of rows) {
      if (isSw(x) || x.i.reseau == null || direct.has(x) || handmade.has(x.r)) continue;
      const wired = n => p.ports.some(r => same(r.materiel, n)) || p.liaisons.some(l => l.origine !== 'auto' && (same(l.de, n) || same(l.vers, n)));
      const reps = reperes(x.r), names = reps.length ? reps : [x.r.nom], each = Math.max(1, Math.round(qty(x.r) / names.length));
      for (const nom of names) {
        if (wired(nom) || (reps.length && wired(x.r.nom))) continue;
        const row = { sw: '', port: '', materiel: nom, poe: x.i.reseau, usage: '', lieu: '', origine: 'auto' };
        if (no.has(ignoreKey('ports', row))) continue;
        const free = (set, max) => { const out = []; for (let n = 1; n <= max && out.length < each; n++) if (!set.has('P' + n)) out.push(n); return out.length === each ? out : null; };
        const sets = p.switchs.length ? p.switchs : [null];
        if (!p.switchs.length && !taken.length) taken.push(new Set());
        sets.some((s, i) => { const f = free(taken[i], s ? num(s.ports) || 999 : 999); if (!f) return false; f.forEach(n => taken[i].add('P' + n)); row.port = label(f); row.sw = p.switchs.length > 1 ? s.nom : ''; return true; });
        p.ports.push(row);
      }
    }
    return p;
  }

  /* ---------------- Tableau collé ---------------- */
  const HEAD = {
    besoins:  { exigence: /exigence|besoin|demande/, solution: /solution|reponse/, etat: /^(etat|statut)/ },
    choix:    { sujet: /sujet|question/, retenu: /retenu|choix/, ecarte: /ecarte/, pourquoi: /pourquoi|raison|justif/, date: /date/ },
    materiel: { lot: /^(lot|categorie|bloc)/, nom: /^(materiel|designation|modele|produit|equipement)/, reperes: /repere/, qte: /^(qte|quantite)/, prix: /prix|montant|^pu/, remarque: /remarque|note|role|commentaire/ },
    ports:    { port: /^(port|port id)$/, materiel: /relie a|^equipement|^appareil/, poe: /poe/, usage: /usage|lot|debit/, lieu: /emplacement|lieu/ },
    liaisons: { de: /^(de|depuis|source)/, cable: /cable|support/, vers: /^(vers|destination)/, lot: /^lot/, note: /note|remarque/ },
    reserves: { texte: /point|question|reserve/, avec: /avec|qui/, echeance: /date|echeance/ },
    risques:  { risque: /^risque/, proba: /proba/, impact: /impact/, prevention: /prevention/, planb: /plan b/ }
  };
  const ORDER = { besoins: ['exigence', 'solution'], choix: ['sujet', 'retenu', 'ecarte', 'pourquoi'], materiel: ['lot', 'nom', 'qte', 'prix', 'remarque'], ports: ['port', 'materiel', 'poe', 'usage', 'lieu'], liaisons: ['de', 'portDe', 'cable', 'vers', 'portVers'], reserves: ['texte', 'avec'], risques: ['risque', 'proba', 'impact', 'prevention', 'planb'] };

  function grid(text) {
    const lines = str(text).replace(/\r/g, '').split('\n').filter(l => l.trim());
    const pipes = lines.filter(l => /^\s*\|.*\|\s*$/.test(l));
    if (pipes.length) return pipes.map(l => l.trim().slice(1, -1).split(/(?<!\\)\|/).map(c => c.replace(/\\\|/g, '|').replace(/\*\*|<br\s*\/?>/g, ' ').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').replace(/\s+/g, ' ').trim())).filter(r => !r.every(c => /^:?-{2,}:?$/.test(c)));
    const sep = lines.some(l => l.includes('\t')) ? '\t' : ';';
    return lines.map(l => l.split(sep).map(c => c.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"').trim()));
  }

  /** Tableau collé → { rows, total } pour une rubrique. Les colonnes sont reconnues à leur titre. */
  function parseTable(kind, text) {
    const g = grid(text);
    if (!g.length) return { rows: [], total: null, head: 0 };
    const defs = HEAD[kind], heads = g[0].map(norm), cols = heads.map(() => null), used = new Set();
    for (const [f, re] of Object.entries(defs)) {
      const hits = heads.map((x, i) => i).filter(i => !cols[i] && re.test(heads[i]));
      if (hits.length) { cols[hits[0]] = f; used.add(f); }
    }
    // « De | Port | Câble | Vers | Port » : chaque colonne Port suit l'extrémité qui la précède
    if (kind === 'liaisons') { let end = null; heads.forEach((x, i) => { if (cols[i] === 'de' || cols[i] === 'vers') end = cols[i]; else if (!cols[i] && /port/.test(x) && end) cols[i] = end === 'de' ? 'portDe' : 'portVers'; }); }
    const hasHead = used.size >= 2 || (g[0].length <= 2 && used.size >= 1);
    if (!hasHead) ORDER[kind].forEach((f, i) => { cols[i] = f; });
    let sum = null; const rows = [];
    for (const line of g.slice(hasHead ? 1 : 0)) {
      const r = Object.fromEntries(SCHEMA[kind].map(c => [c, '']));
      line.forEach((c, i) => { if (cols[i]) r[cols[i]] = c; });
      if (kind === 'besoins') r.etat = /confirmer/.test(norm(r.etat)) ? 'confirmer' : /ecart/.test(norm(r.etat)) ? 'ecart' : '';
      if (kind === 'materiel' && /^total/.test(norm(line.find(c => c) || ''))) { const v = line.map(num).filter(n => n != null); if (v.length) sum = v[v.length - 1]; continue; }
      if (kind === 'materiel' && /confirmer|verifier|non reverifie/.test(norm(r.remarque))) r.etat = 'confirmer';
      if (kind === 'materiel' && [r.lot, r.nom].some(x => /^(licence|fixation|support|cablage)/.test(norm(x)))) r.cable = 'non';
      if (kind === 'liaisons') for (const [e, pt] of [['de', 'portDe'], ['vers', 'portVers']]) {  // « PC : HDMI OUT 1 »
        const m = r[e].match(/^(.+?)\s+:\s+(.+)$/) || r[e].match(/^(.+?)\s*:\s+(.+)$/);
        if (m && !r[pt]) { r[e] = m[1].trim(); r[pt] = m[2].trim(); }
      }
      if (kind === 'ports' && FREE.test(norm(r.materiel))) continue;
      if (Object.values(r).some(Boolean)) rows.push(r);
    }
    return { rows, total: sum, head: hasHead ? used.size : 0 };
  }

  /* ---------------- Markdown (Notion) ---------------- */
  const ETAT = { '': 'OK', confirmer: 'À confirmer', ecart: 'Écart assumé' };
  const FOURNI = { '': 'Nous', nous: 'Nous', client: 'Client (existant)', prestataire: 'Prestataire' };
  const cell = v => str(v).replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ') || '—';
  function markdown(p, describe = r => r.remarque) {
    p = visible(p);
    const t = (title, heads, rows) => rows.length ? '\n## ' + title + '\n\n| ' + heads.join(' | ') + ' |\n|' + heads.map(() => ' --- |').join('') + '\n' + rows.map(r => '| ' + r.map(cell).join(' | ') + ' |').join('\n') + '\n' : '';
    let s = '# ' + p.nom + '\n';
    if (p.brief.trim()) s += '\n## Besoin\n\n' + p.brief.trim() + '\n';
    s += t('Réponse au besoin', ['Exigence', 'Solution', 'État'], p.besoins.map(b => [b.exigence, b.solution, ETAT[b.etat] || 'OK']));
    if (p.fonctionnement.trim()) s += '\n## Fonctionnement\n\n' + p.fonctionnement.trim() + '\n';
    s += t('Choix et justification', ['Sujet', 'Retenu', 'Écarté', 'Pourquoi'], p.choix.map(c => [c.sujet, c.retenu, c.ecarte, c.pourquoi]));
    s += t('Liste du matériel', ['Lot', 'Matériel', 'Qté', ...(options.prix ? ['Prix HT (ligne)'] : []), ...(options.details ? ['Fourni par'] : []), 'Descriptif'], p.materiel.map(r => { const l = linePrice(p, r); return [r.lot, r.nom, qty(r), ...(options.prix ? [l == null ? '' : euro(l)] : []), ...(options.details ? [FOURNI[r.fourni] || 'Nous'] : []), describe(r)]; }));
    if (options.prix && p.materiel.some(r => num(r.prix) != null)) s += '\n**Total HT : ' + euro(total(p)) + '**\n';
    s += t('Ports du switch', ['Switch', 'Port', 'Équipement', 'PoE', 'Usage', 'Emplacement'], p.ports.map(r => [r.sw || (p.switchs[0] || {}).nom, r.port, r.materiel, r.poe, r.usage, r.lieu]));
    s += t('Liaisons directes', ['De', 'Port', 'Câble', 'Vers', 'Port'], p.liaisons.map(l => [l.de, l.portDe, l.cable, l.vers, l.portVers]));
    s += t('Points à confirmer', ['Point', 'Avec', 'Échéance'], p.reserves.filter(r => r.etat !== 'clos').map(r => [r.texte, r.avec, r.echeance]));
    s += t('Risques', ['Risque', 'Criticité', 'Prévention', 'Plan B'], p.risques.map(r => [r.risque, (num(r.proba) || 0) * (num(r.impact) || 0), r.prevention, r.planb]));
    return s;
  }

  const api = { options, visible, rank, SCHEMA, ETAT, FOURNI, create, clean, num, euro, qty, linePrice, total, watts, resolve, expandPorts, switchStats, check, applyReco, autoCable, dismiss, rename, orphans, parseTable, markdown };
  if (typeof window !== 'undefined') window.DIAGSAV_PROJETS_ENGINE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
