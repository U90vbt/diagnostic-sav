/* =========================================================================
   Assistant AV — moteur des dossiers de projet (site et tests, sans interface)
   - modèle d'un projet et nettoyage d'un fichier importé
   - lecture d'un tableau collé (Notion, Excel, Markdown)
   - contrôle de cohérence : totaux, matériel, ports, PoE, besoin, réserves
   Aucune donnée ne quitte l'appareil.
   ========================================================================= */
(() => {
  'use strict';

  /* ---------------- Modèle ---------------- */
  const SCHEMA = {
    besoins:   ['exigence', 'solution', 'etat', 'lien'],   // lien : repris par le matériel que cette exigence demande
    choix:     ['sujet', 'retenu', 'ecarte', 'pourquoi', 'date', 'origine'],
    materiel:  ['lot', 'nom', 'reperes', 'qte', 'prix', 'fourni', 'cable', 'etat', 'remarque', 'fonction', 'lien', 'origine', 'taille', 'raison', 'inclus'],   // taille : « 2 × 75, 1 × 55 » (pouces)
    switchs:   ['nom', 'ports', 'budget', 'origine'],
    ports:     ['sw', 'port', 'materiel', 'poe', 'usage', 'lieu', 'origine'],
    liaisons:  ['de', 'portDe', 'cable', 'vers', 'portVers', 'lot', 'note', 'origine'],
    reserves:  ['texte', 'avec', 'echeance', 'etat'],
    risques:   ['risque', 'proba', 'impact', 'prevention', 'planb']
  };
  const FIELDS = ['nom', 'client', 'echeance', 'brief', 'fonctionnement', 'prixMode', 'totalAnnonce', 'reco', 'ignore', 'salle', 'explique', 'piece', 'points', 'accepte', 'demande'];   // piece : type, personnes et dimensions de la salle ; accepte : alertes gardées en connaissance de cause ; demande : pièce telle qu'à la dernière proposition
  //   // salle : « existante » ou vide ; explique : dernière explication proposée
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
  const RESEAU = /rj45|cat ?\d|ethernet|reseau|dante|avb|\blan\b|fibre|sfp|vch|codec|mtouch|gpio/;   // câble qui relie déjà l'appareil au reste de l'installation
  const EXTERNE = /^((ordinateur|portable) d(u|'un) (presentateur|participant)|reseau du client)$/;   // apporté par l'utilisateur : jamais dans la liste du matériel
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
  /** Ports qu'une liaison directe occupe sur ce switch : un par appareil de l'autre côté. */
  function surSwitch(p, l, nom) {
    const a = norm(l.de) === norm(nom), b = norm(l.vers) === norm(nom); if (a === b) return 0;
    const autre = a ? l.vers : l.de, r = resolve(p, autre)[0], lignes = p.liaisons.filter(y => (norm(y.de) === norm(nom) && norm(y.vers) === norm(autre)) || (norm(y.vers) === norm(nom) && norm(y.de) === norm(autre))).length;   // plusieurs lignes pour un même repère : une par appareil
    return r && !p.switchs.some(s => norm(s.nom) === norm(autre)) ? Math.max(1, Math.round(qty(r) / (reperes(r).length || 1) / lignes)) : 1;
  }
  /** Sans switch, un seul appareil réseau sans PoE : la prise murale suffit. */
  const priseMurale = p => { const l = p.ports.filter(r => !FREE.test(norm(r.materiel))); return !p.switchs.length && l.length === 1 && watts(l[0].poe) === 0 && expandPorts(l[0].port).length <= 1; };
  /** Ce qui ne va pas dans la saisie d'un port, ou '' : écriture, numéro trop grand, port déjà pris. */
  function portErreur(p, r) {
    if (!norm(r.port) || !p.switchs.length) return '';
    const s = p.switchs.find(x => norm(x.nom) === norm(r.sw)) || p.switchs[0], max = num(s.ports), l = expandPorts(r.port);
    const mauvais = l.filter(x => !/\d/.test(x) && !GENERIC_PORT.test(norm(x)));
    if (mauvais.length) return 'Port « ' + mauvais[0].toLowerCase() + ' » non reconnu : écrivez P3, ou P1 à P4.';
    const trop = l.filter(x => /^P?\d+$/.test(x) && max && (+x.replace(/\D/g, '') > max || +x.replace(/\D/g, '') < 1));
    if (trop.length) return s.nom + ' a ' + max + ' ports : ' + trop[0] + ' n\'existe pas.';
    const pris = p.ports.find(y => y !== r && (norm(y.sw) || norm(p.switchs[0].nom)) === norm(s.nom) && expandPorts(y.port).some(x => l.includes(x)));
    return pris ? 'Déjà utilisé par ' + pris.materiel + '.' : '';
  }
  function switchStats(p) {
    const names = p.switchs.length ? p.switchs : (p.ports.length ? [{ nom: '', ports: '', budget: '' }] : []);
    const mural = priseMurale(p);
    return names.map((s, i) => {
      const rows = p.ports.filter(r => norm(r.sw) === norm(s.nom) || (!norm(r.sw) && i === 0)).filter(r => !FREE.test(norm(r.materiel)));
      let w = 0, used = 0; const unknown = [];
      for (const r of rows) {
        const n = Math.max(1, expandPorts(r.port).length), x = watts(r.poe);
        used += n;
        if (x == null) unknown.push(r); else w += x * n;
      }
      const direct = p.liaisons.reduce((t, l) => t + (norm(s.nom) ? surSwitch(p, l, s.nom) : 0), 0); used += direct;   // liaisons saisies ou issues d'une proposition
      return { direct, nom: s.nom || (mural ? 'Prise réseau murale' : 'Switch'), ports: num(s.ports), budget: num(s.budget), used, watts: Math.round(w * 10) / 10, unknown, sfp: rows.filter(r => /sfp/i.test(r.port)).reduce((t, r) => t + expandPorts(r.port).length, 0) };
    });
  }

  /** Une exigence est traitée si elle a une réponse écrite, ou si on l'a validée d'un clic. */
  const answered = b => !!b.solution.trim() || b.etat === 'valide';

  /* ---------------- Contrôle de cohérence ---------------- */
  /** → [{ niveau: 'erreur' | 'alerte' | 'info', onglet, texte }] */
  function check(p, today = new Date().toISOString().slice(0, 10), regles = [], compat = null) {
    p = visible(p);
    const out = [];
    const add = (niveau, onglet, texte) => { if (!out.some(x => x.texte === texte)) out.push({ niveau, onglet, texte }); };
    const q = t => '« ' + t + ' »';
    const some = (list, max = 4) => list.slice(0, max).join(', ') + (list.length > max ? ' et ' + (list.length - max) + ' autre(s)' : '');

    // Appareils entre eux : switch, micros, amplis (fonction compat)
    if (compat) for (const x of compat.list) add(x.niveau, 'materiel', x.texte);
    const bySwitch = !compat || !compat.switchs;

    // Incompatibilités connues (data/projets.json, avec leur source)
    for (const r of regles) if (r.materiels.every(m => p.materiel.some(x => within(toks(m), toks(x.nom))))) add('erreur', 'materiel', r.texte + (r.source ? ' Source : ' + r.source + '.' : ''));

    // Besoin
    if (!p.besoins.length && p.brief.trim()) add('info', 'besoin', 'Aucune demande précise relevée dans le brief.');
    for (const b of p.besoins) {
      if (!b.exigence.trim()) continue;
      if (!answered(b)) add('alerte', 'besoin', 'Demande sans réponse : ' + q(b.exigence) + '.');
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
    const ends = [...p.ports.map(r => r.materiel), ...p.liaisons.flatMap(l => [l.de, l.vers])].filter(x => !FREE.test(norm(x)) && !EXTERNE.test(norm(x)));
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
      if (r.nom.trim() && r.cable !== 'non' && !wired.has(r)) add(options.details || !existant(r) ? 'alerte' : 'info', 'cablage', q(r.nom) + ' est dans la liste, mais n\'est relié à rien.');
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
    for (const r of p.ports) { const m = portErreur(p, r); if (m && !/^Déjà/.test(m)) add('erreur', 'cablage', q(r.materiel) + ' : ' + m); }
    // autant de ports que d'appareils
    for (const x of p.materiel) {
      const l = p.ports.filter(r => norm(r.materiel) === norm(x.nom) && norm(r.port)), n = l.reduce((t, r) => t + expandPorts(r.port).length, 0);
      if (l.length && !reperes(x).length && qty(x) > n) add('erreur', 'cablage', q(x.nom) + ' : ' + qty(x) + ' appareils pour ' + n + (n > 1 ? ' ports' : ' port') + '.');
    }
    const w = s => s.watts.toLocaleString('fr-FR'), mural = priseMurale(p);
    for (const s of switchStats(p)) {
      if (s.unknown.length) add('alerte', 'cablage', s.nom + ' : puissance PoE à préciser pour ' + some(s.unknown.map(r => r.materiel)) + '.');
      if (bySwitch && s.ports != null && s.used > s.ports) add('erreur', 'cablage', s.nom + ' : ' + s.used + ' ports utilisés pour ' + s.ports + ' disponibles.');
      if (!p.switchs.length) { if (bySwitch && s.used && !mural) add('alerte', 'cablage', 'Aucun switch dans le projet : il en faut un de ' + s.used + (s.used > 1 ? ' ports' : ' port') + ' au moins' + (s.watts ? ', avec ' + w(s) + ' W de PoE' : '') + '.'); continue; }
      if (s.watts > 0 && s.budget == null) add('alerte', 'cablage', s.nom + ' : ' + w(s) + ' W de PoE à fournir, budget du switch non renseigné.');
      if (s.budget != null && s.watts > s.budget) { if (bySwitch) add('erreur', 'cablage', s.nom + ' : ' + w(s) + ' W de PoE pour un budget de ' + s.budget + ' W.'); }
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
    const order = { erreur: 0, alerte: 1, info: 2 };
    return out.sort((a, b) => order[a.niveau] - order[b.niveau]);
  }

  /* ---------------- Recommandation versée dans un projet ---------------- */
  const linkKey = l => [l.de, l.portDe, l.vers, l.portVers].map(norm).join('|');
  /** Noms sous lesquels une ligne apparaît au câblage : son nom et ses repères (« Modèle · salle 1 »). */
  const aliases = r => [r.nom, ...reperes(r)].filter(x => norm(x));
  /** Un appareil est remplacé : ses repères, ses ports et ses liaisons prennent le nouveau nom.
      Rien ne bouge si une autre ligne porte encore l'ancien nom. Renvoie le nombre de branchements mis à jour. */
  let ficheDe = null;   // fiche d'une ligne du matériel (info), pour reprendre le PoE du nouvel appareil
  function rename(p, row, before, after) {
    if (!norm(before) || !norm(after) || norm(before) === norm(after) || p.materiel.some(r => r !== row && norm(r.nom) === norm(before))) return 0;
    const map = new Map([[norm(before), after]]);
    const reps = reperes(row).map(x => { const y = x.startsWith(before) ? after + x.slice(before.length) : x; map.set(norm(x), y); return y; });
    row.reperes = reps.join(', ');
    let n = 0;
    const move = (o, k) => { const y = map.get(norm(o[k])); if (y && y !== o[k]) { o[k] = y; if (o.origine === 'reco') o.origine = ''; n++; } };
    p.ports.forEach(r => { const k = norm(r.materiel); move(r, 'materiel'); if (norm(r.materiel) !== k && r.origine !== 'auto') { const x = ficheDe && ficheDe(row); if (x && x.reseau != null) r.poe = x.reseau; } });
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
    const has = new Set(mine.filter(r => !existant(r)).map(r => norm(r.nom)));   // ce qui est déjà sur place a été déduit avant
    const added = [], kept = [];
    for (const n of d.nomenclature) {
      const nom = [n.marque, n.modele].filter(Boolean).join(' '), k = norm(nom), q = num(n.qte) || 1, rep = n.repere && norm(n.repere) !== k ? n.repere : '';
      if (has.has(k)) { if (!kept.includes(nom)) kept.push(nom); continue; }
      const twin = added.find(r => norm(r.nom) === k);
      if (twin) { twin.qte = String(qty(twin) + q); if (n.taille) twin.taille = [twin.taille, q + ' × ' + n.taille].filter(Boolean).join(', '); if (rep && !reperes(twin).includes(rep)) twin.reperes = [...reperes(twin), rep].join(', '); continue; }
      const prev = old.find(r => norm(r.nom) === k);
      added.push(prev ? Object.assign({}, prev, { qte: String(q), reperes: rep, taille: n.taille ? q + ' × ' + n.taille : '', raison: n.pourquoi ? nom + '|' + n.pourquoi : '', inclus: n.inclus || '' })
        : { lot: n.bloc.replace(/ · salle \d+$/i, ''), nom, reperes: rep, qte: String(q), etat: n.statut ? 'confirmer' : '', cable: n.type === 'Hors catalogue' || d.nomenclature.some(x => x.inclus === 'Inclus dans ' + nom) ? 'non' : '', remarque: [n.pourquoi, n.inclus, n.source].filter(Boolean).join(' · '), origine: 'reco', taille: n.taille ? q + ' × ' + n.taille : '', raison: n.pourquoi ? nom + '|' + n.pourquoi : '', inclus: n.inclus || '' });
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
  /** « 2 × 75 et 1 × 55 pouces » ; sans le détail si la quantité a été changée depuis. */
  function tailleDe(r) {
    if (/(?<![\/\d])\d{2,3}"\s*$/.test(r.nom)) return '';   // « MeetingBoard Pro 65" »
    const min = String(r.taille || '').match(/^min (\d+)$/); if (min) return min[1] + ' pouces au moins';
    const l = [...String(r.taille || '').matchAll(/(\d+) × (\d+)/g)].map(m => [Number(m[1]), m[2]]);
    if (!l.length) return '';
    const juste = l.length > 1 && l.reduce((t, x) => t + x[0], 0) === qty(r);
    return l.map(x => (juste ? x[0] + ' × ' : '') + x[1]).join(' et ') + ' pouces';
  }
  /** Pourquoi cet appareil a été proposé ; vide si l'appareil a changé depuis. */
  const raisonDe = r => { const [n, ...t] = String(r.raison || '').split('|'); return norm(n) === norm(r.nom) ? t.join('|') : ''; };
  /** Une proposition supprimée ne revient pas. */
  function dismiss(p, kind, r) { p.ignore = [...ignored(p).add(ignoreKey(kind, r))].join('\n'); }
  /** Recalcule les lignes proposées (origine « auto ») ; celles saisies, modifiées ou issues d'une recommandation restent.
      info(ligne) → { famille, marque, reseau: alimentation PoE ou null, sw: { ports, budget }, poeOut } ou null si inconnu. */
  function autoCable(p, info, regles = []) {
    const no = ignored(p), same = (a, b) => norm(a) === norm(b);
    for (const k of ['switchs', 'ports', 'liaisons']) p[k] = p[k].filter(r => r.origine !== 'auto');
    const rows = p.materiel.filter(r => norm(r.nom) && r.cable !== 'non').map(r => ({ r, i: info(r) || {}, noms: aliases(r) })).map(x => !x.i.sw && existant(x.r) && x.r.fonction === 'switch' ? Object.assign(x, { i: Object.assign({}, x.i, { sw: { ports: '', budget: '' } }) }) : x).filter(x => !x.i.sansCable);
    const isSw = x => !!x.i.sw;
    for (const x of rows.filter(isSw)) for (let n = 1; n <= Math.min(8, Math.max(1, qty(x.r))); n++) {
      const s = { nom: qty(x.r) > 1 ? x.r.nom + ' n°' + n : x.r.nom, ports: str(x.i.sw.ports), budget: str(x.i.sw.budget), origine: 'auto' };
      if (!no.has(ignoreKey('switchs', s)) && !p.switchs.some(y => same(y.nom, s.nom) || same(y.nom, x.r.nom))) p.switchs.push(s);
    }
    // noms déjà câblés à la main, même écrits autrement (« Caméra NC-20x60 » pour « Q-SYS NC-20x60 »)
    const handmade = new Set();
    for (const n of [...p.ports.map(r => r.materiel), ...p.liaisons.flatMap(l => [l.de, l.vers])]) if (!rows.some(x => x.noms.some(y => same(y, n)))) resolve(p, n).forEach(r => handmade.add(r));
    const main = x => handmade.has(x.r) || p.liaisons.some(l => l.origine !== 'auto' && x.noms.some(n => same(n, l.de) || same(n, l.vers)));
    const direct = new Set();
    for (const g of regles) {
      const pick = (list, ids) => rows.filter(x => list.includes(x.i.famille) && (!g.marque || x.i.marque === g.marque) && (!ids || ids.includes(x.i.id)));
      if ((g.si_familles && !rows.some(x => g.si_familles.includes(x.i.famille))) || (g.sauf && pick(g.sauf).length) || (g.sauf_produits && rows.some(x => g.sauf_produits.includes(x.i.id))) || (g.sauf_familles && rows.some(x => g.sauf_familles.includes(x.i.famille))) || (g.si_produits && !rows.some(x => g.si_produits.includes(x.i.id)))) continue;
      let B = pick(g.vers, g.produits_vers).filter(x => (!g.poe_out || x.i.poeOut) && !(g.sauf_vers || []).includes(x.i.id));
      if (g.un_seul && B.length > 1) B = [B.find(x => x.i.famille === g.vers[0]) || B[0]];   // une seule sortie : un seul appareil
      if (g.externe) {   // source apportée par l'utilisateur, si rien d'autre n'arrive déjà sur l'appareil
        for (const b of B) {
          const l = { de: g.externe, portDe: '', cable: g.cable, vers: b.r.nom, portVers: '', lot: '', note: g.note || '', origine: 'auto' };
          if (!no.has(ignoreKey('liaisons', l)) && !p.liaisons.some(y => b.noms.some(n => same(n, y.vers)) && (same(y.de, g.externe) || g.sauf))) p.liaisons.push(l);
        }
        continue;
      }
      const A = pick(g.de, g.produits_de).filter(x => !(g.sauf_de || []).includes(x.i.id));
      if (!A.length || !B.length || (A.length > 1 && B.length > 1)) continue;     // plusieurs choix possibles : on ne devine pas
      for (const a of A) for (const b of B) {
        if (main(a) && main(b)) continue;   // les deux déjà câblés à la main : on n'ajoute rien
        if (g.hors_reseau && a.i.reseau != null && b.i.reseau != null) continue;
        const l = { de: a.r.nom, portDe: '', cable: g.cable, vers: b.r.nom, portVers: '', lot: '', note: g.note || '', origine: 'auto' };
        if (no.has(ignoreKey('liaisons', l)) || p.liaisons.some(y => (y.origine !== 'auto' || same(y.cable, l.cable)) && ((same(y.de, l.de) && same(y.vers, l.vers)) || (same(y.de, l.vers) && same(y.vers, l.de))))) continue;
        p.liaisons.push(l);
        if (g.poe_out) direct.add(a);
      }
    }
    // ports : numéros libres, switch après switch
    const taken = p.switchs.map((s, i) => {
      const set = new Set(p.ports.filter(r => same(r.sw, s.nom) || (!norm(r.sw) && i === 0)).flatMap(r => expandPorts(r.port)));
      const busy = p.liaisons.filter(l => l.origine !== 'auto').reduce((t, l) => t + surSwitch(p, l, s.nom), 0);
      for (let n = 1; n <= busy; n++) set.add('P' + n);
      return set;
    });
    const label = list => { const c = list.every((n, i) => !i || n === list[i - 1] + 1); return list.length > 1 && c ? 'P' + list[0] + ' à P' + list[list.length - 1] : list.map(n => 'P' + n).join(', '); };
    for (const x of rows) {
      if (isSw(x) || x.i.reseau == null || direct.has(x) || handmade.has(x.r)) continue;
      // relié au réseau à la main : un port saisi, ou un câble réseau vers un autre appareil
      const wired = n => p.ports.some(r => r.origine !== 'auto' && same(r.materiel, n)) || p.liaisons.some(l => l.origine !== 'auto' && (same(l.de, n) || same(l.vers, n)) && (RESEAU.test(norm(l.cable)) || rows.some(z => isSw(z) && z.noms.some(y => same(y, l.de) || same(y, l.vers)))));
      const reps = reperes(x.r), names = reps.length ? reps : [x.r.nom], each = Math.max(1, Math.round(qty(x.r) / names.length));
      for (const nom of names) {
        if (wired(nom) || (reps.length && wired(x.r.nom))) continue;
        const row = { sw: '', port: '', materiel: nom, poe: x.i.reseau, usage: existant(x.r) ? 'Déjà sur place' : '', lieu: '', origine: 'auto' };
        if (no.has(ignoreKey('ports', row))) continue;
        // un appareil PoE va sur un port PoE ; les autres laissent ces ports libres quand c'est possible
        const need = watts(x.i.reseau) !== 0;
        const span = (set, from, to) => { const out = []; for (let n = from; n <= to && out.length < each; n++) if (!set.has('P' + n)) out.push(n); return out.length === each ? out : null; };
        const free = (set, s) => {
          const max = s ? num(s.ports) || 999 : 999, y = s && rows.find(z => isSw(z) && (same(z.r.nom, s.nom) || norm(s.nom).startsWith(norm(z.r.nom) + ' n'))), poe = y && y.i.sw.poe;
          if (!poe || poe >= max) return span(set, 1, max);
          return need ? span(set, 1, poe) : span(set, poe + 1, max) || span(set, 1, max);
        };
        const sets = p.switchs.length ? p.switchs : [null];
        if (!p.switchs.length && !taken.length) taken.push(new Set());
        sets.some((s, i) => { const f = free(taken[i], s); if (!f) return false; f.forEach(n => taken[i].add('P' + n)); row.port = label(f); row.sw = p.switchs.length > 1 ? s.nom : ''; return true; });
        p.ports.push(row);
      }
    }
    return p;
  }

  /* ---------------- Les appareils vont-ils ensemble ? ---------------- */
  /** Compare ce que les appareils demandent à ce que les autres fournissent (C : data/projets.json, « compatibilite »).
      info(ligne).id : identifiant au catalogue ; nom(id) : nom affiché ; infoId(id) : { marque }.
      → { switchs, list: [{ niveau, texte, sur, fix }] } ; fix : { type: 'remplacer' | 'quantite' | 'ajouter', row, nom, qte, auto }. */
  function compat(p, info, C, nom, marque) {
    const list = [];
    if (!C || !C.switchs) return { switchs: false, list };
    const rows = p.materiel.filter(r => norm(r.nom)).map(r => ({ r, i: info(r) || {}, q: qty(r) })), q = t => '« ' + t + ' »';
    const of = ids => rows.filter(x => x.i.id && ids.includes(x.i.id)), sum = l => l.reduce((t, x) => t + x.q, 0), many = (n, a, b) => n + ' ' + (n > 1 ? b : a);
    const names = l => [...new Set(l.map(x => x.r.nom))].join(', ');
    const add = (niveau, sur, texte, fix) => list.push({ niveau, sur, texte, fix: fix || null });
    const swapTo = (x, id, auto = true, n) => ({ type: 'remplacer', row: x.r, nom: nom(id), qte: n || x.q, auto });
    const best = (ids, brand, size) => ids.sort((a, b) => (marque(b) === brand) - (marque(a) === brand) || size(a) - size(b))[0];

    // Qui lance la réunion : système de la salle, portable, ou les deux
    if (C.modes) {
      const veut = (String(p.piece + '&' + p.reco).match(/[?&]visio=(\w+)/) || [])[1], M = C.modes, vis = rows.filter(x => x.i.famille === 'visio' && x.i.id && !M.accessoires.includes(x.i.id)), pont = rows.some(x => M.pont.includes(x.i.id));
      if (vis.length && (veut === 'salle' || veut === 'deux') && vis.every(x => M.portable.includes(x.i.id))) add('alerte', 'visio-mode', vis[0].r.nom + ' marche avec un ordinateur : ce n\'est pas un système de salle autonome.');
      if (vis.length && (veut === 'byod' || veut === 'deux') && vis.every(x => M.fixe.includes(x.i.id)) && !pont) add('alerte', 'visio-mode', 'Depuis un portable, la caméra et les micros de la salle ne seront pas disponibles : prévoir un ClickShare CX ou une prise Yealink VCH51 Pro.');
    }
    // Une seule sortie image pour plusieurs écrans
    if (C.sortie_unique && !rows.some(x => x.i.famille === 'visio' || x.i.famille === 'commutateur-video' || x.i.famille === 'av-ip')) for (const x of of(C.sortie_unique)) {
      const n = rows.filter(y => ['ecran', 'ecran-interactif', 'videoprojecteur', 'led-tout-en-un'].includes(y.i.famille)).reduce((t, y) => t + y.q, 0);
      if (n > x.q && !rows.some(y => y.i.famille === 'lecteur-media')) add('alerte', 'sortie', x.r.nom + ' n\'a qu\'une sortie image pour ' + n + ' écrans : prévoir un distributeur HDMI.');
    }
    // Switch : ports, ports PoE, watts par port, budget
    const sw = rows.filter(x => x.i.sw), hand = p.switchs.some(s => norm(s.nom) && !sw.some(x => norm(s.nom) === norm(x.r.nom) || norm(s.nom).startsWith(norm(x.r.nom) + ' n')));
    const known = !hand && sw.every(x => C.switchs[x.i.id]) && !rows.some(x => !x.i.id && x.r.fonction === 'switch');   // switch saisi sans référence : capacités inconnues
    if (known) {
      const d = { n: 0, poe: 0, w: 0, max: 0, top: '' };
      for (const r of p.ports) {
        if (FREE.test(norm(r.materiel))) continue;
        const x = rows.find(y => aliases(y.r).some(a => norm(a) === norm(r.materiel))), reps = x ? reperes(x.r).length || 1 : 1;
        const n = expandPorts(r.port).length || (r.origine === 'auto' && x ? Math.max(1, Math.round(x.q / reps)) : 1), w = watts(r.poe);
        d.n += n; if (w !== 0) d.poe += n;
        if (w) { d.w += w * n; if (w > d.max) { d.max = w; d.top = r.materiel; } }
      }
      d.w = Math.round(d.w * 10) / 10;
      const W = n => n.toLocaleString('fr-FR') + ' W';
      const fits = (c, k = 1) => c.rj45 * k >= d.n && c.poe * k >= d.poe && c.w >= Math.min(d.max, 90) && c.budget * k * 0.8 >= d.w;
      const pick = brand => best(Object.keys(C.switchs).filter(id => !C.switchs[id].option && fits(C.switchs[id])), brand, id => C.switchs[id].poe * 1e4 + C.switchs[id].budget);
      if (d.n === 1 && !d.poe && !sw.length) add('info', 'switch', 'Un seul appareil au réseau, sans PoE : une prise réseau murale suffit.');
      else if (d.n && !sw.length) {
        const id = pick(rows.some(x => x.i.marque === 'Yealink') ? 'Yealink' : 'Netgear');   // marques de switch du catalogue
        if (!p.materiel.some(r => existant(r) && r.fonction === 'switch')) add('alerte', 'switch', 'Aucun switch dans le projet : il en faut un de ' + many(d.n, 'port', 'ports') + ' au moins' + (d.w ? ', avec ' + W(d.w) + ' de PoE' : '') + '.', id && { type: 'ajouter', nom: nom(id), qte: 1 });
      } else if (d.n) {
        const cap = k => sw.reduce((t, x) => t + C.switchs[x.i.id][k] * x.q, 0), top = Math.max(...sw.map(x => C.switchs[x.i.id].w)), why = [];
        if (d.n > cap('rj45')) why.push(d.n + ' appareils à brancher pour ' + cap('rj45') + ' ports');
        if (d.poe > cap('poe')) why.push(d.poe + ' appareils PoE pour ' + cap('poe') + ' ports PoE');
        if (d.w > cap('budget')) why.push(W(d.w) + ' de PoE pour un budget de ' + W(cap('budget')));
        if (d.max > top) why.push(q(d.top) + ' demande ' + W(d.max) + ', un port en donne ' + top + ' au plus');
        if (why.length) {
          const garde = sw.some(x => existant(x.r)), k = { n: Math.max(1, d.n - cap('rj45')), poe: Math.max(0, d.poe - cap('poe')), w: Math.max(0, d.w - cap('budget')) };
          const plus = garde && best(Object.keys(C.switchs).filter(id => { const c = C.switchs[id]; return !c.option && c.rj45 > k.n && c.poe >= k.poe && c.w >= Math.min(d.max, 90) && c.budget * 0.8 >= k.w; }), sw[0].i.marque, id => C.switchs[id].poe * 1e4 + C.switchs[id].budget);
          let id = !garde && sw.length === 1 ? pick(sw[0].i.marque) : null, nb = 1;
          // aucun ne suffit seul : le même en plusieurs exemplaires, avec deux ports par liaison entre switchs
          while (!garde && sw.length === 1 && !id && nb < 4) { nb++; id = best(Object.keys(C.switchs).filter(y => !C.switchs[y].option && fits(C.switchs[y], nb) && C.switchs[y].rj45 * nb >= d.n + 2 * (nb - 1)), sw[0].i.marque, y => C.switchs[y].poe * 1e4 + C.switchs[y].budget); }
          if (garde) add('erreur', 'switch', names(sw) + (sw.length > 1 ? ' ne suffisent plus : ' : ' ne suffit plus : ') + why.join(' ; ') + '.', plus && { type: 'ajouter', nom: nom(plus), qte: 1 });
          else add('erreur', 'switch', names(sw) + (sw.length > 1 ? ' ne suffisent plus : ' : ' ne suffit plus : ') + why.join(' ; ') + '.', id && swapTo(sw[0], id, true, nb));
        } else if (sum(sw) > 1) {
          // un switch de trop : les autres portent déjà tout, avec 20 % de marge PoE. Un switch repéré ou câblé à la main est voulu.
          const libre = x => !existant(x.r) && !reperes(x.r).length && !p.ports.some(r => r.origine !== 'auto' && norm(r.sw).startsWith(norm(x.r.nom)));
          const sans = x => { const l = sw.map(y => [C.switchs[y.i.id], y.q - (y === x ? 1 : 0)]).filter(y => y[1] > 0), t = k => l.reduce((n, y) => n + y[0][k] * y[1], 0); return l.length && t('rj45') >= d.n && t('poe') >= d.poe && t('budget') * 0.8 >= d.w && Math.max(...l.map(y => y[0].w)) >= Math.min(d.max, 90); };
          const trop = sw.filter(x => libre(x) && sans(x)).sort((a, b) => C.switchs[b.i.id].poe * 1e4 + C.switchs[b.i.id].budget - C.switchs[a.i.id].poe * 1e4 - C.switchs[a.i.id].budget)[0];
          if (trop) {
            const autre = sw.length === 2 && sw.find(x => x !== trop && libre(x) && sans(x)), reste = names(sw.filter(x => x !== trop || x.q > 1));
            add('alerte', 'switch-trop', 'Un switch de trop : ' + reste + ' suffit pour ' + many(d.n, 'port utilisé', 'ports utilisés') + (d.w ? ' et ' + W(d.w) + ' de PoE' : '') + '. ' + trop.r.nom + ' ne sert que si vous voulez un réseau séparé.', trop.q > 1 ? { type: 'quantite', row: trop.r, qte: trop.q - 1 } : { type: 'retirer', row: trop.r, nom: trop.r.nom, sinon: autre ? { row: autre.r, nom: autre.r.nom } : null });
          }
        }
      }
    }

    // Micros et processeurs audio
    const dsp = of(Object.keys(C.processeurs)), P = x => C.processeurs[x.i.id], hf = of(C.sans_fil.systemes), canaux = x => (C.sans_fil.canaux || {})[x.i.id] || 1, nHf = hf.reduce((t, x) => t + canaux(x) * x.q, 0), nRec = sum(hf);   // nHf : micros possibles ; nRec : récepteurs
    const mics = { dante: of(C.micros.dante), avb: of(C.micros.avb) }, kinds = Object.keys(mics).filter(k => mics[k].length), LABEL = { dante: 'Dante', avb: 'AVB' }, total = kinds.reduce((t, k) => t + sum(mics[k]), 0);
    const better = (x, voies, ana) => best(Object.keys(C.processeurs).filter(id => { const c = C.processeurs[id]; return id !== x.i.id && kinds.every(k => c.reseau.includes(k)) && (c.voies || 0) >= voies && (c.analogique || 0) >= ana; }), x.i.marque, id => (C.processeurs[id].voies || 0));
    // aucun processeur ne suffit seul : deux du même au plus, sinon le plus grand, en plusieurs exemplaires
    const plusieurs = (x, voies) => {
      const n = Math.ceil(voies / P(x).voies), grand = Object.keys(C.processeurs).filter(id => kinds.every(k => C.processeurs[id].reseau.includes(k))).sort((a, b) => (C.processeurs[b].voies || 0) - (C.processeurs[a].voies || 0))[0];
      return n <= 2 || !grand || C.processeurs[grand].voies <= P(x).voies ? { type: 'quantite', row: x.r, qte: n } : swapTo(x, grand, false, Math.ceil(voies / C.processeurs[grand].voies));
    };
    let deaf = false;
    for (const k of kinds) if (dsp.length && !dsp.some(x => P(x).reseau.includes(k))) {
      deaf = true;
      const id = dsp.length === 1 ? better(dsp[0], total, 0) : null;
      add('erreur', 'micros', names(mics[k]) + ' : son sur réseau ' + LABEL[k] + ', que ' + names(dsp) + (dsp.length > 1 ? ' ne reçoivent' : ' ne reçoit') + ' pas.', id && swapTo(dsp[0], id));
    }
    if (total && dsp.length && !deaf) {
      const use = dsp.filter(x => P(x).voies && kinds.some(k => P(x).reseau.includes(k))), cap = use.reduce((t, x) => t + P(x).voies * x.q, 0);
      if (use.length && total > cap) {
        const id = use.length === 1 ? better(use[0], total, 0) : null, one = use.length === 1 && use[0];
        add(mics.avb.length ? 'erreur' : 'alerte', 'micros', many(total, 'micro', 'micros') + ' pour ' + cap + ' voies de traitement (' + names(use) + '). Source : ' + P(use[0]).source + '.', id ? swapTo(one, id, !!mics.avb.length) : one && plusieurs(one, total));
      } else if (mics.avb.length && use.length === 1 && use[0].q === 1 && P(use[0]).modeles) {
        const m = P(use[0]).modeles.find(y => y[0] >= total);
        if (m) add('info', 'modele', use[0].r.nom + ' : ' + many(total, 'micro', 'micros') + ', prendre le modèle ' + m[1] + ' ou plus. Source : ' + P(use[0]).source + '.');
      }
    }
    const ana = dsp.filter(x => P(x).analogique != null), capA = ana.reduce((t, x) => t + P(x).analogique * x.q, 0);
    const numerique = C.sans_fil.dante || {}, passe = hf.length > 0 && hf.every(x => numerique[x.i.id]) && dsp.some(x => P(x).reseau.includes('dante'));   // récepteurs vendus aussi en Dante
    if (nHf > capA && passe) add('info', 'sans-fil', names(hf) + ' : commander la version Dante (' + [...new Set(hf.map(x => numerique[x.i.id]))].join(', ') + '), car ' + names(dsp) + ' n\'a que ' + many(capA, 'entrée analogique', 'entrées analogiques') + '. Source : fiche du récepteur.');
    else if (nHf && ana.length === dsp.length && ana.length && nHf > capA) {
      const id = dsp.length === 1 ? better(dsp[0], total, nHf) : null;
      add('alerte', 'sans-fil', nHf + ' micros sans fil pour ' + many(capA, 'entrée analogique', 'entrées analogiques') + ' (' + names(dsp) + '). Prendre des récepteurs en version Dante, ou un processeur avec plus d\'entrées. Source : ' + P(dsp[0]).source + '.', id && swapTo(dsp[0], id, false));
    }
    { const mel = of(Object.keys(C.sans_fil.entrees || {})), n = mel.reduce((t, x) => t + C.sans_fil.entrees[x.i.id] * x.q, 0);
      if (nHf > n && mel.length && !dsp.length) { const id = Object.keys(C.processeurs).filter(k => (C.processeurs[k].analogique || 0) >= nHf).sort((a, b) => C.processeurs[a].analogique - C.processeurs[b].analogique)[0]; add('erreur', 'melangeur', nHf + ' micros sans fil pour ' + many(n, 'entrée micro', 'entrées micro') + ' (' + names(mel) + '). Il faut un processeur audio avant l\'ampli. Source : ' + C.sans_fil.source_entrees + '.', id && { type: 'ajouter', nom: nom(id), qte: 1 }); } }
    if (nRec > C.sans_fil.par) {
      const want = Math.ceil(nRec / C.sans_fil.par), has = of([C.sans_fil.distributeur]);
      if (sum(has) < want) add('alerte', 'antennes', many(nRec, 'récepteur', 'récepteurs') + ' de micros sans fil : il faut ' + many(want, 'distributeur d\'antennes', 'distributeurs d\'antennes') + ' (' + C.sans_fil.par + ' récepteurs chacun). Source : ' + C.sans_fil.source + '.',
        has.length === 1 ? { type: 'quantite', row: has[0].r, qte: want, auto: true } : has.length ? null : { type: 'ajouter', nom: nom(C.sans_fil.distributeur), qte: want });
    }

    // Enceintes passives et amplis
    const hp = of(C.enceintes_passives), nHp = sum(hp), amp = of(Object.keys(C.amplis)), [small, big] = C.ampli_propose;
    if (nHp && !amp.length && !rows.some(x => !x.i.id && /ampli/.test(norm(x.r.nom + ' ' + x.r.remarque)))) add('erreur', 'amplis', many(nHp, 'enceinte passive', 'enceintes passives') + ' (' + names(hp) + ') sans amplificateur.', nHp <= C.amplis[small] ? { type: 'ajouter', nom: nom(small), qte: 1 } : { type: 'ajouter', nom: nom(big), qte: Math.ceil(nHp / C.amplis[big]) });
    else if (nHp && amp.length && amp.every(x => C.amplis[x.i.id]) && nHp > amp.reduce((t, x) => t + C.amplis[x.i.id] * x.q, 0)) {
      const n = Math.ceil(nHp / C.amplis[big]);
      add('alerte', 'amplis', nHp + ' enceintes pour ' + names(amp) + ' : compter un ampli pour ' + C.amplis[big] + ' enceintes (repère du site, à vérifier selon la puissance).', amp.length > 1 ? null : amp[0].i.id === big ? { type: 'quantite', row: amp[0].r, qte: n, auto: true } : swapTo(amp[0], big, true, n));
    }

    // Teams Rooms : nombre d'écrans et de caméras admis par Microsoft
    const T = C.teams_rooms, mtr = T ? of(T.systemes) : [];
    if (mtr.length) {
      const fam = l => rows.filter(x => l.includes(x.i.famille)), vus = sum(fam(['ecran', 'ecran-interactif', 'led-tout-en-un', 'videoprojecteur'])), max = T.ecrans * sum(mtr);
      const partage = fam(['commutateur-video', 'av-ip']).length || rows.some(x => !x.i.id && /distribut|splitter|matrice/.test(norm(x.r.nom + ' ' + x.r.remarque)));
      if (vus > max && !partage) add('erreur', 'teams-ecrans', names(mtr) + ' : Teams Rooms affiche sur ' + max + ' écrans au maximum, il y en a ' + vus + '. Les autres peuvent seulement recopier une image, avec un distributeur HDMI à ajouter. Source : ' + T.source_ecrans + '.');
      const hub = of(T.doublons)[0];
      if (hub) add('erreur', 'teams-doublon', hub.r.nom + ' est déjà un système Teams Rooms complet : il fait double emploi avec ' + names(mtr) + '. Source : ' + T.source_doublons + '.', swapTo(hub, T.partage));
      const res = of(T.cameras_reseau || []), cam = fam(['camera-usb', 'camera-ptz']).filter(x => !T.cameras_du_systeme.includes(x.i.id) && !res.includes(x)), nCam = sum(cam);
      if (res.length) { const pont = of(T.ponts_video); add(pont.length ? 'info' : 'erreur', 'camera-reseau', names(res) + ' : l\'image arrive par le réseau, puis ' + (pont.length ? names(pont) + ' la présente' : 'un Core 8 Flex ou un NV-32-H doit la présenter') + ' en USB au mini-PC. Source : Q-SYS, « NC Series Conference Integration ».', pont.length ? null : { type: 'ajouter', nom: nom(T.ponts_video[1]), qte: 1 }); }
      if (nCam > T.cameras * sum(mtr)) add('erreur', 'teams-cameras', nCam + ' caméras : Teams Rooms en accepte ' + T.cameras + ' au maximum. Source : ' + T.source_cameras + '.');
      else if (nCam) add('alerte', 'teams-cameras', names(cam) + ' avec ' + names(mtr) + ' : chaque caméra se branche en USB sur le mini-PC. Teams ne montre pas en même temps une caméra à cadrage intelligent multi-flux et d\'autres caméras : prévoir de choisir l\'image sur la console. Source : ' + T.source_cameras + '.');
    }

    // un seul système de visio par salle ; avec un MCore 4, les écrans interactifs servent d'affichage
    if (T) {
      const seuls = rows.filter(x => (T.autonomes || []).concat(T.systemes).includes(x.i.id)), ids = [...new Set(seuls.map(x => x.i.id))];
      if (ids.length > 1 && !ids.includes('yealink-mcore-4')) { const trop = seuls.filter(x => !existant(x.r)).pop(); add('erreur', 'deux-systemes', names(seuls) + ' : chacun est un système de visio complet. Un seul suffit dans la salle.', trop && { type: 'retirer', row: trop.r, nom: trop.r.nom }); }
    }
    if (T) {
      const muet = of(T.sans_son || []);
      if (muet.length && !rows.some(x => ['enceinte', 'enceinte-ip'].includes(x.i.famille) || (existant(x.r) && x.r.fonction === 'enceintes'))) add('alerte', 'sans-son', names(muet) + ' : aucun haut-parleur dans sa fiche. Prévoir des enceintes pour entendre les participants à distance.', { type: 'ajouter', nom: nom(T.son_propose), qte: 2 });
    }
    for (const x of of(C.par_paire || [])) add('info', 'paire-' + x.i.id, x.r.nom + ' se vend par paire : ' + many(x.q, 'enceinte', 'enceintes') + ', soit ' + many(Math.ceil(x.q / 2), 'paire', 'paires') + ' à commander.');
    for (const [id, t] of Object.entries(C.a_preciser || {})) for (const x of of([id])) if (!existant(x.r)) add('alerte', 'preciser-' + id, x.r.nom + ' : ' + t);
    for (const g of C.switchs_conseilles || []) {
      const l = of(g.si), sw = rows.filter(x => x.i.sw && x.i.id), autre = sw.filter(x => !g.switchs.includes(x.i.id));
      if (l.length && sw.length && autre.length === sw.length) add('alerte', 'switch-conseille', names(autre) + ' : ' + names(l) + ' ' + g.texte + ' Source : ' + g.source + '.');
    }
    for (const a of C.accessoires) {
      const x = of([a.produit])[0], n = sum(of(a.pour));
      if (x && n && x.q !== n) add('alerte', a.produit, x.r.nom + ' : ' + x.q + ' pour ' + many(n, 'appareil', 'appareils') + ' (' + names(of(a.pour)) + ').', { type: 'quantite', row: x.r, qte: n, auto: true });
    }
    for (const g of C.exige) {
      const l = of(g.si);
      if (!l.length || of(g.un_de).length || deaf) continue;
      // un autre processeur audio est déjà choisi : on le remplace au lieu d'en ajouter un second
      const autre = dsp.filter(x => !g.un_de.includes(x.i.id) && !existant(x.r)), choix = g.un_de.filter(id => C.processeurs[id] && (C.processeurs[id].analogique || 0) >= nHf && (C.processeurs[id].voies || 0) >= total && kinds.every(k => C.processeurs[id].reseau.includes(k)));
      const un = autre.length === 1 && dsp.length === 1 && g.un_de.some(id => C.processeurs[id]) ? choix[0] || g.un_de[0] : null;
      add('erreur', g.si[0], names(l) + ' ' + g.texte + (un ? ', que ' + autre[0].r.nom + ' ne remplace pas' : '') + '. Source : ' + g.source + '.', un ? swapTo(autre[0], un, false) : { type: 'ajouter', nom: nom(g.un_de[0]), qte: 1 });
    }
    return { switchs: known, list };
  }
  /** Ce qui n'irait plus si la ligne n° i devenait le produit « id » : textes des points nouveaux. Vide : le remplaçant va avec le reste. */
  function verdict(p, i, id, info, C, nom, marque, regles) {
    const vus = q => { const m = new Map(); for (const x of compat(q, info, C, nom, marque).list) if (x.niveau !== 'info' && x.sur !== 'switch-trop') m.set(x.sur, x); return m; };
    const copie = () => JSON.parse(JSON.stringify(p)), a = copie(), b = copie(), row = b.materiel[i], avant = row.nom;
    row.nom = nom(id); row.origine = ''; rename(b, row, avant, row.nom);
    autoCable(a, info, regles); autoCable(b, info, regles);
    const old = vus(a), now = vus(b);
    return [...now].filter(([k, x]) => !old.has(k) || (x.niveau === 'erreur' && (old.get(k).niveau !== 'erreur' || (old.get(k).fix || {}).row === a.materiel[i]))).map(([, x]) => x.texte);
  }
  /** Applique une correction proposée par compat. */
  function applyFix(p, fix, info) {
    ficheDe = info;
    if (fix.type === 'ajouter') { p.materiel.push(create({ materiel: [{ nom: fix.nom, qte: String(fix.qte || 1) }] }).materiel[0]); return; }
    if (fix.type === 'retirer') { p.materiel = p.materiel.filter(x => x !== fix.row); return; }
    const r = fix.row, before = r.nom;
    if (fix.qte) r.qte = String(fix.qte);
    if (fix.type !== 'remplacer') return;
    r.nom = fix.nom; r.remarque = ''; r.etat = '';
    rename(p, r, before, fix.nom);
    const c = (info(r) || {}).sw;
    for (const s of p.switchs) if (norm(s.nom) === norm(before)) { s.nom = fix.nom; if (c) { s.ports = str(c.ports); s.budget = str(c.budget); } }
    for (const x of p.ports) if (norm(x.sw) === norm(before)) x.sw = fix.nom;
  }
  /** Adapte seulement les lignes proposées par le site et jamais modifiées (origine « reco »). Renvoie ce qui a changé. */
  function adapt(p, info, C, nom, marque, recable) {
    const done = [];
    for (let k = 0; k < 6; k++) {
      const x = compat(p, info, C, nom, marque).list.find(y => y.fix && y.fix.auto && y.fix.row.origine === 'reco');
      if (!x) break;
      const row = x.fix.row, avant = { nom: row.nom, qte: row.qte };
      applyFix(p, x.fix, info); recable();
      if (row.nom === avant.nom && row.qte === avant.qte) break;
      const same = done.find(y => y.row === row);
      if (same) { same.texte = x.texte; same.nom = row.nom; same.qte = row.qte; } else done.push({ row, avant, nom: row.nom, qte: row.qte, texte: x.texte });
    }
    return done;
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
    const quant = kind === 'besoins' && hasHead ? heads.findIndex((x, i) => !cols[i] && /^(qte|quantite|nombre|nb)/.test(x)) : -1;
    let sum = null; const rows = [];
    for (const line of g.slice(hasHead ? 1 : 0)) {
      const r = Object.fromEntries(SCHEMA[kind].map(c => [c, '']));
      line.forEach((c, i) => { if (cols[i]) r[cols[i]] = c; });
      if (quant >= 0 && norm(r.exigence) && num(line[quant]) > 1 && !/^\d/.test(r.exigence.trim())) r.exigence = num(line[quant]) + ' × ' + r.exigence;
      if (kind === 'besoins' && !norm(r.solution)) r.solution = '';   // « — » n'est pas une réponse
      if (kind === 'besoins') r.etat = /confirmer/.test(norm(r.etat)) ? 'confirmer' : /ecart/.test(norm(r.etat)) ? 'ecart' : /^valide/.test(norm(r.etat)) && !norm(r.solution) ? 'valide' : '';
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

  const ETAT = { '': 'OK', confirmer: 'À confirmer', ecart: 'Écart assumé', valide: 'Validé' };
  const stateOf = b => answered(b) ? ETAT[b.etat] || 'OK' : 'Sans réponse';
  const FOURNI = { '': 'Nous', nous: 'Nous', client: 'Client (existant)', prestataire: 'Prestataire' };

  /* ---------------- À quoi sert chaque appareil ---------------- */
  /** Matériel déjà dans la salle, conservé. */
  const existant = r => r.fourni === 'client';
  /** Fonctions d'un produit { id, famille } d'après data/projets.json › fonctions. Un accessoire suit la fonction sans la remplir. */
  const rolesOf = (x, fonctions) => fonctions.filter(f => (f.aussi || []).includes(x.id) || (f.familles.includes(x.famille) && !(f.sauf || []).includes(x.id))).map(f => f.id);
  const accessoire = (id, fonctions) => fonctions.some(f => (f.accessoires || []).includes(id));

  /** Explication simple du fonctionnement. rows : [{ nom, qte, roles, existant, accessoire }] ; poe : le switch alimente des appareils. */
  function explain(rows, poe = false) {
    const list = l => l.length > 1 ? l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1] : l[0] || '';
    const PLACE = { 'Écran en place': 'l\'écran déjà en place', 'Vidéoprojecteur en place': 'le vidéoprojecteur déjà en place', 'Système de visio en place': 'le système de visio déjà en place', 'Micros en place': 'les micros déjà en place', 'Enceintes et ampli en place': 'les enceintes déjà en place', 'Switch en place': 'le switch déjà en place' };
    const group = l => { const m = new Map(); l.forEach(x => { const n = PLACE[x.nom] || x.nom; m.set(n, (m.get(n) || 0) + x.qte); }); return [...m].map(([nom, q]) => (q > 1 ? q + ' ' : '') + nom); };
    const of = id => rows.filter(x => x.roles.includes(id) && !x.accessoire), T = id => list(group(of(id))), n = id => of(id).reduce((t, x) => t + x.qte, 0);
    const has = id => n(id) > 0, out = [], para = (...l) => { const t = l.filter(Boolean).join(' '); if (t) out.push(t); };
    para(has('projecteur') ? 'L\'image est projetée par ' + T('projecteur') + (has('ecran') ? ', et reprise sur ' + T('ecran') : '') + '.' : has('ecran') ? 'L\'image s\'affiche sur ' + T('ecran') + '.' : '',
      has('partage') ? 'Pour montrer l\'écran de son ordinateur, on passe par ' + T('partage') + '.' : '');
    para(has('visio') ? 'Les réunions à distance se font avec ' + T('visio') + '.' : '', has('camera') ? 'La salle est filmée par ' + T('camera') + '.' : '',
      has('regie') ? 'Les images vont vers ' + T('regie') + ' pour la captation.' : '');
    para(has('micros') ? 'Les voix sont captées par ' + T('micros') + '.' : '', has('dsp') ? 'Le son est réglé par ' + T('dsp') + '.' : '',
      has('enceintes') ? (n('enceintes') > 1 ? 'Il sort par les enceintes (' + T('enceintes') + ')' : 'Il sort par l\'enceinte ' + T('enceintes')).replace(/^Il/, has('dsp') ? 'Il' : 'Le son') + (has('ampli') ? ', alimentée' + (n('enceintes') > 1 ? 's' : '') + ' par ' + T('ampli') : '') + '.' : '');
    para(has('switch') ? 'Les appareils en réseau sont reliés entre eux par ' + T('switch') + (poe ? ', qui alimente aussi ceux en PoE' : '') + '.' : '');
    para(has('reservation') ? 'Les réservations de la salle se voient sur ' + T('reservation') + '.' : '');
    const garde = rows.filter(x => x.existant && !PLACE[x.nom]);
    if (out.length) para(garde.length ? 'Déjà sur place et conservé : ' + list(group(garde)) + '.' : '');
    return out.join('\n');
  }
  /** Explication proposée, tenue à jour tant que personne ne l'a réécrite. Renvoie true si le texte a changé. */
  function suggest(p, texte) {
    if (p.fonctionnement !== p.explique) return false;
    if (p.fonctionnement === texte) return false;
    p.fonctionnement = p.explique = texte;
    return true;
  }

  /* ---------------- Filtres du catalogue ---------------- */
  /** items : [{ groupe, famille, marque, traits: [], poe, budget }] ; sel : { groupe, famille, marques: [], traits: [], poe, budget }. sauf : critère ignoré. */
  function filter(items, sel, sauf = '') {
    const on = k => k !== sauf && sel[k] && sel[k].length !== 0;
    return items.filter(x => (!on('groupe') || x.groupe === sel.groupe) && (!on('famille') || x.famille === sel.famille) && (!on('marques') || sel.marques.includes(x.marque))
      && (!on('traits') || sel.traits.every(t => x.traits.includes(t))) && (!on('poe') || x.poe >= sel.poe) && (!on('budget') || x.budget >= sel.budget));
  }
  /** Caractéristiques citées dans une liste de phrases. Une phrase qui commence par « Non » ne compte pas. */
  const traitsOf = (textes, famille, filtres) => {
    const dits = textes.filter(t => !/^Non\b/.test(t));
    return filtres.filter(f => { if (f.familles && !f.familles.includes(famille)) return false; const re = new RegExp(f.motif); return dits.some(t => re.test(t)); }).map(f => f.label);
  };

  /** Produits nommés dans un texte (« 2 micros Shure MXA 920 ») → [{ id, qte, dit }] ; dit : la quantité était écrite.
      Le modèle seul suffit s'il est reconnaissable (chiffres, ou nom long) ; sinon il faut aussi la marque. */
  const NOMBRES = { un: 1, une: 1, deux: 2, trois: 3, quatre: 4, cinq: 5, six: 6, sept: 7, huit: 8, dix: 10 };
  function reconnaitre(texte, items) {
    const mots = norm(texte).split(' ').filter(Boolean), formes = new Map(), nombre = w => /^\d{1,2}$/.test(w || '') ? Number(w) : NOMBRES[w] || 0;
    const ajoute = (f, x) => { const k = squash(f); if (k && !formes.has(k)) formes.set(k, x); };
    for (const x of items) {
      ajoute(x.value, x);
      for (const m of [x.modele, ...x.modele.split(' / ')]) {
        const k = squash(m);
        ajoute(x.marque + ' ' + m, x);
        if (k.length >= 4 && /\d/.test(k) && /[a-z]/.test(k) || k.length >= 8) ajoute(m, x);
      }
    }
    const out = [];
    for (let i = 0; i < mots.length; i++) {
      let hit = null, j = Math.min(mots.length, i + 8);
      for (; j > i && !hit; j--) hit = formes.get(mots.slice(i, j).join(''));
      if (!hit) continue;
      if (mots.slice(Math.max(0, i - 4), i).some(w => /^(pas|sans|eviter|hors|remplacer|remplace|enlever|compatibles?)$/.test(w))) { i = j; continue; }   // cité, pas demandé
      const fin = j + 1, entre = new Set(norm([hit.marque, hit.sub, hit.mots].join(' ')).split(' ').flatMap(w => [w, w + 's', w.replace(/s$/, '')]));
      let q = 0;
      for (let k = i - 1; k >= Math.max(0, i - 4); k--) { q = nombre(mots[k]); if (q || !(mots[k] === 'x' || SMALL.has(mots[k]) || entre.has(mots[k]))) break; }
      if (!q) { const a = (mots[fin] || '').match(/^x(\d{1,2})$/); q = a ? Number(a[1]) : mots[fin] === 'x' ? nombre(mots[fin + 1]) : 0; }
      const deja = out.find(y => y.id === hit.id);
      if (!deja) out.push({ id: hit.id, qte: q || 1, dit: q > 0 });
      i = fin - 1;
    }
    return out;
  }
  /** Type de matériel demandé sans modèle (« je voudrais 3 écrans 98 pouces ») → { id, qte } ou null. Seuls des mots de liaison peuvent précéder le type. */
  const AVANT = new Set(('je j nous on il elle ils le la les l client me vous leur faut faudrait faudra voudrais voudrait voudrions voulons veut veulent veux souhaite souhaitons souhaiterait souhaitent souhaiterais aimerait aimerais besoin a avons ai de d du des un une prevoir fournir installer ajouter mettre remplacer avec pour et aussi egalement si possible grand grande grands gros petit petite petits beau nouveau nouvel nouveaux nouvelle bon x serait est ce c qu que voulez idealement plutot').split(' '));
  function typeDemande(texte, fonctions) {
    let mieux = null; const t = String(texte || '').trim().replace(/([a-zé]{4,})(\d{2,3})(?!\w)/gi, '$1 $2');
    for (const f of fonctions) {
      const m = f.mots && t.match(new RegExp("(?<![\\wéèêàç])(?:" + f.mots + ")(?![a-zéèêàç])", 'i')); if (!m || (mieux && mieux.i <= m.index)) continue;
      const mots = norm(t.slice(0, m.index)).split(' ').filter(Boolean); if (!mots.every(w => AVANT.has(w) || /^\d{1,2}x?$/.test(w) || NOMBRES[w])) continue;
      const n = mots.filter(w => /^\d{1,2}x?$/.test(w) || (NOMBRES[w] && NOMBRES[w] > 1)).pop();
      mieux = { i: m.index, id: f.id, qte: n ? parseInt(n, 10) || NOMBRES[n] : 1, mot: m[0] };
    }
    return mieux && { id: mieux.id, qte: mieux.qte };
  }
  /** Mots d'une demande qui portent du sens et que rien n'a encore expliqué : « col de cygne », « 100 V », « Cisco ». */
  const VIDES = new Set([...AVANT, ...'salle reunion salles compatible compatibles type modele marque pouces pouce ports port lumens lumen zoom optique ptz poe tactile interactif mural murale murales murals sans fil hf main cravate serre tete table plafond suspendu dante avb teams zoom microsoft 4k uhd hdmi usb sdi ndi hdbaset byod led ou au aux en sur dans par qui se pas trop assez bien svp merci minimum moins maximum environ reseau audio video projection ecran ecrans image'.split(' ')]);
  function compris(texte, o) {
    const t = String(texte || '').replace(/[\u00a0\u202f]/g, ' '), unites = [...t.matchAll(/(\d[\d ]*(?:[.,]\d+)?)\s*(volts?|v|nits|cd|ohms?|hz|canaux|voies)\b/gi)].map(m => m[1].replace(/ /g, '') + ' ' + m[2]);
    let reste = t.replace(/\d[\d ]*(?:[.,]\d+)?\s*(?:"|''|”|″|[a-zé²%/]+)?/gi, ' ');
    for (const f of o.fonctions) if (f.mots) reste = reste.replace(new RegExp("(?<![\\wéèêàç])(?:" + f.mots + ")(?![a-zéèêàç])", 'gi'), ' ');
    const groupes = []; let g = [];
    for (const w of reste.split(/[^\wéèêëàâçîïôûù'-]+/)) { const k = norm(w); if (k && !VIDES.has(k) && !k.split(' ').every(y => VIDES.has(y) || y.length < 3)) g.push(w); else if (/^(de|du|d)$/.test(k) && g.length) g.push(w); else if (g.length) { groupes.push(g); g = []; } }
    if (g.length) groupes.push(g);
    return unites.concat(groupes.map(x => { while (x.length && AVANT.has(norm(x[x.length - 1]))) x.pop(); return x.join(' '); }).filter(Boolean));
  }
  /** Ce que la réponse retenue ne couvre pas, parmi ces mots. */
  const nonPris = (mots, tout) => { const n = ' ' + norm(tout) + ' '; return mots.filter(m => !norm(m).split(' ').filter(w => w.length > 2 || /\d/.test(w)).every(w => n.includes(w.replace(/s$/, '')))); };
  /** Ce qu'une demande précise : taille, ports, puissance, zoom, caractéristiques, mots qui orientent le choix. */
  const TAILLES = [32, 43, 50, 55, 65, 75, 86, 98];   // tailles d'écran courantes, en pouces
  function precisions(texte, type, filtres) {
    const t = texte.replace(/[\u00a0\u202f]/g, ' ').replace(/([a-zé]{4,})(\d{2,3})(?!\w)/gi, '$1 $2'), n = (re, k = 1) => { const m = t.match(re); return m ? Number(m[k].replace(/ /g, '')) : 0; };
    const d = { tactile: /tactile|interactif/i.test(t), mur: /murale?s?\b|en saillie/i.test(t), hf: /sans[ -]fil|\bHF\b|cravate|serre-t[êe]te|micros? main/i.test(t), special: /\bLED\b|vitrine|ultra-?large|21:9|58:9|mur (d'images|vid[ée]o)|e-?paper/i.test(t) };
    if (type === 'ecran') d.pouces = n(/(\d{2,3})\s*(?:"|''|”|″|pouces?|p\b)/i) || n(/\b(3[2-9]|[4-9]\d|10\d|11\d)\b(?!\s*(?:hz|cd|nits|cm|m\b|k\b|ports))/i);
    { const m = t.match(/(\d{2,3})\s*W\b(?=[^.;]*par port)|poe\s*\+\+[^\d]*(\d{2})?\s*W?/i); d.parPort = m ? Number(m[1] || m[2]) || 60 : 0; }
    d.suivi = /suivi|suit |autotracking|tracking|qui parle/i.test(t);
    if (type === 'switch') { d.ports = n(/(\d{1,2})\s*ports?/i); d.poe = /poe/i.test(t); d.watts = d.parPort ? 0 : n(/(\d{2,4})\s*W\b/); }
    if (type === 'projecteur') d.lumens = n(/(\d[\d ]{2,6})\s*(?:lumens?|lm)\b/i);
    if (type === 'camera') d.zoom = n(/(\d{1,2})\s*x\b/i);
    if (d.pouces > 105) d.special = true;   // au-delà, il n'y a que du LED ou une projection
    d.mots = [/\bptz\b/i, /\bbarre/i, /col de cygne/i].filter(re => re.test(t));
    d.traits = filtres.filter(f => !['Sans fil', 'PoE'].includes(f.label) && !(f.label === 'Tactile') && new RegExp(f.motif, 'i').test(t)).map(f => f.label);
    return d;
  }
  /** Tailles d'écran citées dans une fiche ; « 43" à 98" » donne les tailles courantes de cet intervalle. */
  function taillesDe(phrases) {
    const s = new Set();
    for (const t of phrases) {
      for (const m of t.matchAll(/(\d{2,3})"?(?: \([^)]*\))?\s*(?:à|–|-)\s*(\d{2,3})"/g)) TAILLES.filter(x => x >= m[1] && x <= m[2]).forEach(x => s.add(x));
      for (const m of t.matchAll(/(?<![\d,.])(\d{2,3})"/g)) if (m[1] >= 24) s.add(Number(m[1]));
    }
    return [...s].sort((a, b) => a - b);
  }
  /** Appareils qui répondent à une demande, le meilleur d'abord : [{ id, qte, taille, pourquoi: [...], manque: [...] }].
      o : { fonctions, filtres, phrases(id), gout(id) : préférence des règles de proposition, marques : celles déjà dans le projet, visio : un système de visio est déjà là }. */
  function solutions(texte, items, o) {
    const type = typeDemande(texte, o.fonctions); if (!type) return [];
    const f = o.fonctions.find(x => x.id === type.id), d = precisions(texte, type.id, o.filtres), libres = compris(texte, o), dit = ' ' + norm(texte) + ' ', cite = [...new Set(items.map(x => x.marque))].filter(m => dit.includes(' ' + norm(m) + ' ')), out = [];
    for (const x of items) {
      if (!rolesOf({ id: x.id, famille: x.famille }, o.fonctions).includes(type.id) || accessoire(x.id, o.fonctions)) continue;
      const ph = o.phrases(x.id).concat(x.sub || ''), tout = ph.join(' | '), pourquoi = [], manque = [], max = re => Math.max(0, ...[...tout.matchAll(re)].map(m => Number(m[1].replace(/[ \u00a0\u202f]/g, '')))); let s = o.gout(x.id), taille = 0;
      if (d.mots.some(re => !re.test(tout))) continue;
      if (cite.length) { if (!cite.includes(x.marque)) continue; } else if (o.marques.includes(x.marque)) s += 2;
      if (type.id === 'ecran') {
        const inter = /interactif|tactile/i.test(tout) || (f.aussi || []).includes(x.id), special = /led-/.test(x.famille) || /ultra-large|mur vid[ée]o|vitrine|\d:9 /i.test(x.sub);
        if (inter !== d.tactile || (special && !d.special) || (o.visio && (f.aussi || []).includes(x.id))) continue;
        if (d.special && special) s += 4;
        if (d.tactile) pourquoi.push('Tactile');
        if (d.pouces) {
          const l = taillesDe(ph), sup = l.find(v => v >= d.pouces), inf = l.filter(v => v < d.pouces).pop();
          if (!l.length) manque.push('taille à vérifier sur la fiche'); else if (!sup) { taille = inf; s -= 14 - inf / 20; manque.push(inf + ' pouces au maximum'); } else { taille = sup; s += sup === d.pouces ? 12 : 8 - Math.min(7, (sup - d.pouces) / 4); pourquoi.push(sup === d.pouces ? sup + ' pouces' : 'Existe en ' + sup + ' pouces, la taille juste au-dessus' + (TAILLES.includes(d.pouces) ? '' : ' : ' + d.pouces + ' n\'est pas une taille courante')); }
        }
      }
      if (type.id === 'micros') { if ((x.famille === 'micro-hf') !== d.hf) continue; if (d.hf) pourquoi.push('Sans fil'); }
      if (type.id === 'enceintes' && d.mur) { if (/plafond|encastr/i.test(tout) && !/mural/i.test(tout)) continue; if (/mural/i.test(tout)) s += 4; if (/ext[ée]rieure?s?\b/i.test(x.sub)) s -= 3; pourquoi.push('Murale'); }
      if (type.id === 'switch') {
        const total = (o.ports ? o.ports(x.id) : 0) || x.poe || 0, a = d.poe ? x.poe || 0 : total;
        if (d.ports) { if (a < d.ports) continue; s += 5 - Math.min(5, (a - d.ports) / 6); pourquoi.push(a + ' ports' + (d.poe ? ' PoE' : '')); } else if (d.poe && !x.poe) continue;
        if (d.watts) { if ((x.budget || 0) < d.watts) continue; }
        if (d.parPort) { const w = (o.parPort ? o.parPort(x.id) : 0) || 0; if (w < d.parPort) continue; pourquoi.push(w + ' W par port'); }
        if (x.budget && (d.poe || d.watts)) pourquoi.push(x.budget + ' W de PoE');
      }
      if (type.id === 'projecteur' && d.lumens) { const v = max(/(\d[\d \u00a0\u202f]*)\s*(?:lumens|lm)\b/gi); if (v && v < d.lumens) continue; if (v) { s += 5 - Math.min(4, (v - d.lumens) / 2000); pourquoi.push(v.toLocaleString('fr-FR') + ' lumens'); } else manque.push('luminosité à vérifier'); }
      if (type.id === 'enceintes' && /^(ampli|hub)/i.test(x.sub)) continue;
      if (type.id === 'camera' && d.suivi) { if (/suivi/i.test(tout)) { s += 5; pourquoi.push('Suivi automatique'); } else manque.push('suivi : pas indiqué dans la fiche'); }
      if (type.id === 'camera' && d.zoom) { const v = max(/zoom(?: optique)? (\d+)\s*x/gi); if (v && v < d.zoom) continue; if (v) { s += 4 - Math.min(3, (v - d.zoom) / 4); pourquoi.push('Zoom optique ' + v + 'x'); } else manque.push('zoom à vérifier'); }
      for (const t of d.traits) if (x.traits.includes(t)) { s += 3; pourquoi.push(t); } else { s -= 4; manque.push(t + ' : pas indiqué dans la fiche'); }
      const plus = [tout, x.marque, x.modele, x.value].join(' '), ignore = nonPris(libres, plus), can = (o.canaux || {})[x.id] || 1;
      for (const m of libres) if (!ignore.includes(m)) { s += 4; if (!cite.some(c => norm(c) === norm(m))) pourquoi.push(m.charAt(0).toUpperCase() + m.slice(1)); }
      if (can > 1 && type.qte > 1) pourquoi.push(can + ' micros par récepteur');
      if (d.parPort && !d.ports) s -= ((o.ports ? o.ports(x.id) : 0) || 0) / 5;   // à besoin égal, le plus petit switch
      out.push({ id: x.id, qte: Math.ceil(type.qte / can), taille, pourquoi: [...new Set(pourquoi)], manque, ignore, s: s - manque.length });
    }
    out.sort((a, b) => b.s - a.s);
    return out.filter(x => x.manque.length <= (out[0] || x).manque.length && x.ignore.length <= (out[0] || x).ignore.length);   // pas d'autre choix moins bon sur ce qui est demandé
  }
  /** Ligne demandée par une exigence encore présente. */
  /** L'appareil répond-il à la demande qui porte ce lien ? Une ligne peut en porter plusieurs, séparés par une espace. */
  const lie = (r, lien) => !!lien && String(r.lien || '').split(' ').includes(lien);
  const demande = (p, r) => !!r.lien && p.besoins.some(b => lie(r, b.lien));

  /** Réseau audio connu par les données de compatibilité, même si la fiche ne le cite pas : phrases à ajouter pour les filtres. */
  function reseauAudio(id, C) {
    const m = (C || {}).micros || {}, p = ((C || {}).processeurs || {})[id];
    return ['dante', 'avb'].filter(k => (m[k] || []).includes(id) || (p && (p.reseau || []).includes(k))).map(k => k === 'avb' ? 'AVB' : 'Dante');
  }
  /** Produits les plus proches : même famille, type et caractéristiques en commun, nombre de ports PoE voisin pour un switch. */
  function similar(items, x) {
    const words = y => norm(y.sub).split(' ').filter(w => w.length > 2 && !SMALL.has(w)).map(w => w.replace(/s$/, ''));
    const both = (a, b) => { const u = new Set([...a, ...b]).size; return u ? [...new Set(a)].filter(w => b.includes(w)).length / u : 0; };
    const gap = (a, b) => a && b ? 1 - Math.abs(a - b) / Math.max(a, b) : 0;
    const mine = words(x);
    return items.filter(y => y.id !== x.id && y.famille === x.famille)
      .map(y => [y, 2 * both(mine, words(y)) + both(x.traits, y.traits) + 2 * gap(x.poe, y.poe) + gap(x.budget, y.budget)])
      .sort((a, b) => b[1] - a[1] || a[0].value.localeCompare(b[0].value, 'fr')).map(y => y[0]);
  }
  /** Phrases sans redite : une phrase dont tous les mots sont déjà dans une autre est retirée. */
  function sansRedite(textes) {
    const sets = textes.map(t => new Set(norm(t).split(' ').filter(w => w && !SMALL.has(w))));
    const dans = (a, b) => [...a].every(w => b.has(w));
    return textes.filter((t, i) => sets[i].size && !sets.some((s, j) => j !== i && dans(sets[i], s) && (s.size > sets[i].size || j < i)));
  }

  /** Caractéristiques rangées par critère, pour comparer. produits : [[phrases], …] → [{ label, diff, cells: [[{ t, commun }]] }].
      Une phrase va dans son premier critère ; elle est reprise dans un autre seulement si, sans elle, la case serait vide à tort. */
  function comparaison(produits, criteres) {
    const tests = criteres.map(c => [c.label, new RegExp(c.motif)]), cle = t => [...new Set(norm(t).split(' ').filter(w => w && !SMALL.has(w)))].sort().join(' ');
    const premier = produits.map(l => l.map(t => (tests.find(([, re]) => re.test(t)) || ['Autres'])[0]));
    return [...tests.map(x => x[0]), 'Autres'].map(label => {
      if (!premier.some(l => l.includes(label))) return null;
      const re = (tests.find(x => x[0] === label) || [])[1];
      const brut = produits.map((l, i) => { const a = l.filter((t, j) => premier[i][j] === label); return a.length || !re ? a : l.filter(t => re.test(t)); });
      const cles = brut.map(l => l.map(cle)), commun = k => cles.every(l => l.includes(k));
      return { label, diff: produits.length > 1 && cles.some(l => l.some(k => !commun(k))), cells: brut.map((l, i) => l.map((t, j) => ({ t, commun: produits.length > 1 && commun(cles[i][j]) }))) };
    }).filter(Boolean);
  }

  const api = { lie, nonPris, compris, options, solutions, precisions, taillesDe, raisonDe, priseMurale, portErreur, externe: x => EXTERNE.test(norm(x)), reconnaitre, typeDemande, demande, reseauAudio, comparaison, existant, rolesOf, accessoire, explain, suggest, similar, sansRedite, filter, traitsOf, visible, rank, SCHEMA, ETAT, answered, stateOf, FOURNI, create, clean, num, euro, qty, linePrice, total, watts, resolve, expandPorts, switchStats, check, tailleDe, applyReco, autoCable, compat, verdict, applyFix, adapt, dismiss, rename, orphans, parseTable };
  if (typeof window !== 'undefined') window.DIAGSAV_PROJETS_ENGINE = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
