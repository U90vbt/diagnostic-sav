/* Tests du moteur des projets (exemples inventés) : node tools/test-projets.mjs */
import { readFileSync } from 'node:fs';
const module = { exports: {} };
new Function('module', readFileSync(new URL('../projets-engine.js', import.meta.url), 'utf8'))(module);
const E = module.exports;
E.options.prix = E.options.suivi = E.options.details = true;   // masqués sur le site, mais leur contrôle reste testé
let ko = 0, n = 0;
const ok = (label, cond, got) => { n++; if (!cond) { ko++; console.log('ÉCHEC · ' + label, got === undefined ? '' : JSON.stringify(got)); } };
const has = (p, re, niveau) => E.check(E.create(p), '2026-01-15').some(x => re.test(x.texte) && (!niveau || x.niveau === niveau));

for (const [t, v] of [['1 057,50 €', 1057.5], ['≈ 50 €', 50], ['14 300.44', 14300.44], ['1.234,5', 1234.5], ['', null], ['3 260', 3260]]) ok('num ' + t, E.num(t) === v, E.num(t));
for (const [t, v] of [['PoE', 15.4], ['PoE+', 30], ['PoE++', 60], ['PoE++ type 4', 90], ['Non', 0], ['45 W', 45], ['12,5', 12.5], ['Oui', null], ['', 0]]) ok('watts ' + t, E.watts(t) === v, E.watts(t));
ok('ports', E.expandPorts('P1 à P3, SFP 1').join() === 'P1,P2,P3,SFP1', E.expandPorts('P1 à P3, SFP 1'));

const mat = [{ nom: 'Caméra Alpha X1', qte: '1', prix: '100' }, { nom: 'Décodeur Beta 21', qte: '2', prix: '400', reperes: 'Décodeur gauche, Décodeur droit' }, { nom: 'Processeur Gamma', qte: '1' }];
ok('total par ligne', E.total(E.create({ materiel: mat })) === 500);
ok('total à l\'unité', E.total(E.create({ materiel: mat, prixMode: 'unite' })) === 900);
ok('écart de total', has({ materiel: mat, totalAnnonce: '450' }, /écart de 50,00/, 'erreur'));
ok('total juste', !has({ materiel: mat, totalAnnonce: '500,00 €' }, /Total annoncé/));
ok('prix absent', has({ materiel: mat }, /Sans prix.*Gamma/));
ok('câblé non listé, avec suggestion', has({ materiel: mat, liaisons: [{ de: 'Caméra Alpha X2', vers: 'Processeur Gamma' }] }, /Alpha X2 ».*pas dans la liste.*Alpha X1/, 'erreur'));
ok('repère reconnu', !has({ materiel: mat, liaisons: [{ de: 'Décodeur droit', vers: 'Processeur Gamma', cable: 'HDMI' }] }, /pas dans la liste/));
ok('nom court reconnu', !has({ materiel: mat, liaisons: [{ de: 'Caméra X1 (avant)', vers: 'Gamma', cable: 'USB' }] }, /pas dans la liste/));
ok('genre absent de la liste, référence identique', !has({ materiel: [{ nom: 'Beta SPA 60x4' }], liaisons: [{ de: 'Ampli SPA 60x4', vers: 'Ampli SPA 60x4' }] }, /pas dans la liste/));
ok('licence non câblée', E.parseTable('materiel', 'Lot\tMatériel\tQté\nVisio\tLicence Pro\t1').rows[0].cable === 'non');
ok('non relié', has({ materiel: mat, liaisons: [{ de: 'Décodeur droit', vers: 'Processeur Gamma' }] }, /Alpha X1.*relié à rien/));
ok('trop de repères', has({ materiel: [{ nom: 'Micro', qte: '1', reperes: 'A, B' }] }, /2 repères/, 'erreur'));
ok('port en double', has({ materiel: mat, ports: [{ port: 'P1 à P3', materiel: 'Gamma' }, { port: 'P2', materiel: 'Alpha X1' }] }, /Port P2.*deux fois/, 'erreur'));
ok('même port, deux switchs', !has({ materiel: mat, switchs: [{ nom: 'A' }, { nom: 'B' }], ports: [{ sw: 'A', port: 'P1', materiel: 'Gamma' }, { sw: 'B', port: 'P1', materiel: 'Alpha X1' }] }, /deux fois/));
ok('entrée en double', has({ materiel: mat, liaisons: [{ de: 'Caméra Alpha X1', vers: 'Processeur Gamma', portVers: 'IN 1' }, { de: 'Décodeur droit', vers: 'Processeur Gamma', portVers: 'IN 1' }] }, /IN 1 : deux liaisons/));
ok('USB générique ignoré', !has({ materiel: mat, liaisons: [{ de: 'Caméra Alpha X1', vers: 'Processeur Gamma', portVers: 'USB' }, { de: 'Décodeur droit', vers: 'Processeur Gamma', portVers: 'USB' }] }, /deux liaisons/));
const sw = (budget, poe, port = 'P1 à P4') => ({ switchs: [{ nom: 'S', ports: '8', budget }], ports: [{ port, materiel: 'Gamma', poe }], materiel: mat });
ok('PoE dépassé', has(sw('100', 'PoE+'), /120 W de PoE pour un budget de 100/, 'erreur'));
ok('PoE sans marge', has(sw('130', 'PoE+'), /moins de 20 %/, 'alerte'));
ok('PoE correct', !has(sw('240', 'PoE+'), /PoE/));
ok('trop de ports', has(sw('999', 'Non', 'P1 à P9'), /9 ports utilisés pour 8/, 'erreur'));
ok('exigence sans réponse', has({ besoins: [{ exigence: 'Voir la salle' }] }, /sans réponse/, 'alerte'));
ok('exigence validée d\'un clic', !has({ besoins: [{ exigence: 'Voir la salle', etat: 'valide' }] }, /sans réponse/) && E.parseTable('besoins', 'Exigence\tSolution\tÉtat\nVoir\t—\tValidé').rows[0].etat === 'valide' && E.parseTable('besoins', 'Exigence\tSolution\nVoir\t—').rows[0].solution === '');
ok('écarté encore présent', has({ materiel: mat, choix: [{ sujet: 'Processeur', retenu: 'Delta', ecarte: 'Gamma' }] }, /Gamma » est écarté.*matériel/, 'erreur'));
ok('réserve en retard', has({ reserves: [{ texte: 'Débit', avec: 'Client', echeance: '2026-01-10' }] }, /en retard/, 'erreur'));
ok('réserve close', !has({ reserves: [{ texte: 'Débit', echeance: '2026-01-10', etat: 'clos' }] }, /Débit|ouvert/));
ok('risque fort sans plan B', has({ risques: [{ risque: 'Panne', proba: '2', impact: '3', prevention: 'x' }] }, /sans plan B/, 'erreur'));

let t = E.parseTable('materiel', 'Catégorie\tMatériel\tQté\tPrix HT\tRemarques\nAudio\tMicro\t2\t446,00 €\tà confirmer\nTotal HT\t\t\t450,00 €\t');
ok('tableau tabulé', t.rows.length === 1 && t.rows[0].nom === 'Micro' && t.rows[0].qte === '2' && t.rows[0].etat === 'confirmer' && t.total === 450, t);
t = E.parseTable('liaisons', '| De | Port | Câble | Vers | Port |\n| --- | --- | --- | --- | --- |\n| PC | HDMI 1 | HDMI | Écran | IN 2 |');
ok('tableau Markdown, deux colonnes Port', t.rows.length === 1 && t.rows[0].portDe === 'HDMI 1' && t.rows[0].portVers === 'IN 2', t);
t = E.parseTable('liaisons', 'Lot\tDe (port)\tVers (port)\tCâble\nVidéo\tPC : HDMI OUT 1\tÉcran : HDMI 1\tHDMI');
ok('équipement : port', t.rows[0].de === 'PC' && t.rows[0].portDe === 'HDMI OUT 1' && t.rows[0].cable === 'HDMI', t);
t = E.parseTable('ports', 'Port\tÉquipement\tLot\tPoE\tEmplacement\nP1\tMicro\tAudio\tPoE+\tPlafond\nP2\tRéserve\t-\t-\t-');
ok('ports, réserve ignorée', t.rows.length === 1 && t.rows[0].lieu === 'Plafond' && t.rows[0].poe === 'PoE+', t);
t = E.parseTable('ports', 'Matériel\tPort ID\tDébit\tPoE\tRelié à\tPort ID\nSwitch\tP1\t1 Gb/s\tNon\tMac\tEthernet');
ok('ports, colonne « Relié à »', t.rows[0].port === 'P1' && t.rows[0].materiel === 'Mac', t);
t = E.parseTable('ports', 'Port\tÉquipement\nP1\tÉcran 98"');
ok('guillemet de taille conservé', t.rows[0].materiel === 'Écran 98"', t);
const regle = [{ materiels: ['Tap IP', 'Teams Rooms Windows'], texte: 'Incompatible.', source: 'S' }];
const compat = noms => E.check(E.create({ materiel: noms.map(nom => ({ nom })) }), '2026-01-15', regle).some(x => /Incompatible/.test(x.texte));
ok('incompatibilité trouvée', compat(['Logitech Tap IP 10"', 'PC Teams Rooms Windows']));
ok('pas de faux positif', !compat(['Logitech Tap (kit Cat5e)', 'PC Teams Rooms Windows']) && !compat(['Logitech Tap IP']));
const dos = (q, extra = []) => ({ niveau: 'Confort', besoin: [['Type ?', 'Réunion']], points: [['À vérifier', 'Métrer', '']], liaisons: [{ de: 'M A', vers: 'M B', type: 'HDMI', longueur: 5 }], nomenclature: [{ bloc: 'Visio', marque: 'M', modele: 'A', qte: q }, { bloc: 'Son', marque: 'M', modele: 'B', qte: 1 }, ...extra] });
let a1 = E.applyReco(E.create({ nom: 'N', brief: 'mot pour mot', materiel: [{ nom: 'M B', qte: '3', prix: '50' }, { nom: 'Perso' }] }), dos(1), '#/recommander?type=reunion', '2026-01-15');
ok('reco : lignes manuelles gardées, pas de doublon', a1.ajoutes === 1 && a1.gardes.join() === 'M B' && a1.projet.materiel.length === 3 && a1.projet.materiel[0].qte === '3' && a1.projet.brief === 'mot pour mot', a1);
a1.projet.materiel[2].prix = '99'; a1.projet.reserves[0].etat = 'clos';
let a2 = E.applyReco(a1.projet, dos(2), '#/recommander?type=conf', '2026-01-16').projet;
ok('reco relancée : quantité à jour, prix gardé, rien en double', a2.materiel.length === 3 && a2.materiel[2].qte === '2' && a2.materiel[2].prix === '99' && a2.liaisons.length === 1 && a2.choix.length === 1 && a2.reserves.length === 1 && a2.reco.endsWith('conf'), a2);
ok('adresse de reprise filtrée', E.create({ reco: 'javascript:alert(1)' }).reco === '');
const cat = [{ value: 'Q-SYS NC-20x60', sub: 'Caméra PTZ réseau' }, { value: 'Q-SYS Core 8 Flex', sub: 'Processeur audio' }, { value: 'Shure MXA920', sub: 'Micro plafond' }, { value: 'Epson EB', sub: 'Vidéoprojecteur laser' }, { value: 'Audinate AVIO-A-2OUT-EB', sub: 'Adaptateur Dante' }];
for (const [q, v, syn] of [['nc20', 'Q-SYS NC-20x60'], ['NC-20X60', 'Q-SYS NC-20x60'], ['qsys core', 'Q-SYS Core 8 Flex'], ['camera', 'Q-SYS NC-20x60'], ['micro shure', 'Shure MXA920'], ['shrue', 'Shure MXA920'], ['mxa', 'Shure MXA920'], ['avio 2out', 'Audinate AVIO-A-2OUT-EB'], ['projo', 'Epson EB', { projo: 'videoprojecteur' }]]) { const r = E.rank(cat, q, syn); ok('recherche ' + q, r[0] && r[0].value === v, r.map(x => x.value)); }
ok('recherche sans résultat', E.rank(cat, 'zzzz').length === 0 && E.rank(cat, '').length === 5);
E.options.prix = false;
ok('prix masqués : ni contrôle ni export', !has({ materiel: mat, totalAnnonce: '450' }, /prix|Total|€/));
const pr = E.create({ materiel: [{ nom: 'A 1' }, { nom: 'C' }], ports: [{ port: 'P1', materiel: 'A 1' }], liaisons: [{ de: 'A 1', vers: 'C' }] });
ok('suppression : branchements repérés', E.orphans(pr, pr.materiel[0]).ports.length === 1 && E.orphans(pr, pr.materiel[0]).liaisons.length === 1);
pr.materiel[0].nom = 'B 2';
ok('appareil remplacé : câblage suivi', E.rename(pr, pr.materiel[0], 'A 1', 'B 2') === 2 && pr.ports[0].materiel === 'B 2' && pr.liaisons[0].de === 'B 2' && E.rename(pr, pr.materiel[0], 'B 2', '') === 0);
const FI = { Visio: { famille: 'visio', reseau: '' }, Mur: { famille: 'ecran' }, Cam: { famille: 'camera-usb' }, Mic: { famille: 'micro-conference', reseau: 'PoE+' }, Sw: { famille: 'switch-reseau', sw: { ports: 8, budget: 60 } }, Sw2: { famille: 'switch-reseau', sw: { ports: 8, budget: 60 } }, Mur2: { famille: 'ecran' }, Visio2: { famille: 'visio', reseau: '' }, Flou: { famille: 'x', reseau: 'PoE à préciser' } };
const RG = [{ de: ['camera-usb'], vers: ['visio'], cable: 'USB' }, { de: ['visio'], vers: ['ecran'], cable: 'HDMI' }];
const ac = (noms, more = {}) => E.autoCable(E.create(Object.assign({ nom: 'N', materiel: noms.map(n => Array.isArray(n) ? { nom: n[0], qte: String(n[1]) } : { nom: n }) }, more)), r => FI[r.nom], RG);
let au = ac(['Visio', 'Mur', 'Cam', ['Mic', 3], 'Sw']);
ok('câblage préparé', au.switchs[0].nom === 'Sw' && au.switchs[0].budget === '60' && au.ports.map(r => r.port + r.materiel).join() === 'P1Visio,P2 à P4Mic' && au.liaisons.map(l => l.de + l.vers + l.cable).join() === 'CamVisioUSB,VisioMurHDMI', au);
ok('câblage préparé : PoE contrôlé', E.check(au).some(x => /90 W de PoE pour un budget de 60/.test(x.texte)));
ok('recalcul stable', JSON.stringify(E.autoCable(E.clean(JSON.parse(JSON.stringify(au))), r => FI[r.nom], RG).ports) === JSON.stringify(au.ports));
au.ports[1].port = 'P7'; au.ports[1].origine = ''; E.dismiss(au, 'liaisons', au.liaisons[0]); au = E.create(Object.assign({}, au, { materiel: [...au.materiel, { nom: 'Flou' }] }));
au = E.autoCable(au, r => FI[r.nom], RG);
ok('ligne modifiée gardée, supprimée oubliée, nouvelle ajoutée', au.ports.length === 3 && au.ports.some(r => r.port === 'P7' && r.materiel === 'Mic') && au.liaisons.length === 1 && au.ports.some(r => r.materiel === 'Flou' && r.port === 'P2'), au.ports);
ok('PoE inconnu signalé', E.check(au).some(x => /à préciser pour Flou/.test(x.texte)));
ok('sans switch : besoin annoncé', E.check(ac(['Visio', ['Mic', 2]])).some(x => /il en faut un de 3 ports au moins, avec 60 W/.test(x.texte)), E.check(ac(['Visio', ['Mic', 2]])));
ok('appareil déjà câblé sous un autre nom', E.autoCable(E.create({ materiel: [{ nom: 'Marque NC-20x60' }, { nom: 'Kit Q1', cable: 'non' }], ports: [{ port: 'P7', materiel: 'Caméra NC-20x60' }] }), () => ({ famille: 'x', reseau: 'PoE' }), RG).ports.length === 1);
ok('choix multiple : rien de deviné', ac(['Visio', 'Visio2', 'Mur', 'Mur2']).liaisons.length === 0);
ok('deuxième switch quand le premier est plein', (x => x.ports[1].sw === 'Sw2' && x.ports[1].port === 'P1 à P6')(ac(['Sw', 'Sw2', ['Mic', 6], ['Visio', 6]])));
const ms = E.applyReco(E.create({ nom: 'N' }), { niveau: 'X', besoin: [], points: [], nomenclature: [1, 2].map(i => ({ bloc: 'V', marque: 'M', modele: 'A', qte: 1, repere: 'M A · salle ' + i })).concat({ bloc: 'V', marque: 'M', modele: 'S', qte: 1, repere: 'M S' }), liaisons: [1, 2].map(i => ({ de: 'M A · salle ' + i, vers: 'M S', portVers: 'P' + i, type: 'RJ45' })) }, '', '').projet;
ok('plusieurs salles : une ligne, un repère par salle, câblage reconnu', ms.materiel.length === 2 && ms.materiel[0].qte === '2' && ms.materiel[0].reperes === 'M A · salle 1, M A · salle 2' && !E.check(ms).some(x => /câblage|repères|relié/.test(x.texte)), ms.materiel);
ms.materiel[0].nom = 'Z 9';
ok('plusieurs salles : appareil remplacé', E.rename(ms, ms.materiel[0], 'M A', 'Z 9') === 2 && ms.liaisons[1].de === 'Z 9 · salle 2' && ms.materiel[0].reperes.startsWith('Z 9 · salle 1') && E.orphans(ms, ms.materiel[0]).liaisons.length === 2, ms);
ok('type de port répété : pas d\'alerte', !has({ materiel: mat, liaisons: ['PoE+', '1G', 'VCH'].flatMap(portVers => [{ de: 'Caméra Alpha X1', vers: 'Processeur Gamma', portVers }, { de: 'Décodeur droit', vers: 'Processeur Gamma', portVers }]) }, /deux liaisons/));
const lm = E.create({ nom: 'N', liaisons: [{ de: 'M A', vers: 'M B', cable: 'Optique' }] });
ok('reco : liaison modifiée gardée sans doublon', (x => x.length === 1 && x[0].cable === 'Optique')(E.applyReco(lm, dos(1), '', '').projet.liaisons));
E.options.suivi = false;
ok('suivi masqué', !has({ reserves: [{ texte: 'Débit' }], risques: [{ risque: 'Panne', proba: '3', impact: '3' }], choix: [{ sujet: 'X' }] }, /Débit|Panne|trancher/) && E.applyReco(E.create({ nom: 'N' }), dos(1), '', '').projet.choix.length === 0);
let threw = false; try { E.clean({ a: 1 }); } catch { threw = true; } ok('fichier étranger refusé', threw);
{ const r = E.parseTable('besoins', 'Exigence\tSolution\tÉtat\nVoir\tÉcran\tÀ confirmer\nEntendre\tMicro\tOK');
  ok('états relus et titres reconnus', r.head === 3 && r.rows[0].etat === 'confirmer' && r.rows[1].etat === '' && E.parseTable('besoins', 'Voir\tÉcran').head === 0); }
{ // compatibilité des appareils, avec les vraies données du site
  const J = f => JSON.parse(readFileSync(new URL('../data/' + f, import.meta.url), 'utf8')), PR = J('decisions.json').products, PJ = J('projets.json'), C = PJ.compatibilite;
  const nom = id => PR[id].brand + ' ' + PR[id].model, marque = id => (PR[id] || {}).brand, by = new Map(Object.keys(PR).map(id => [nom(id), id]));
  const poe = { 'shure-mxa920': 'PoE', 'shure-mxa901': 'PoE', 'yealink-cm50': 'PoE+', 'panasonic-aw-ue20': 'PoE++', 'biamp-tesiraforte-x': '' };
  const info = r => { const id = by.get(r.nom), g = C.switchs[id]; return id ? { id, famille: PR[id].family, marque: PR[id].brand, reseau: id in poe ? poe[id] : null, sw: g ? { ports: g.rj45, poe: g.poe, budget: g.budget } : null } : null; };
  const mk = (l, origine = '') => { const p = E.create({ nom: 'N', materiel: l.map(([id, q]) => ({ nom: nom(id), qte: String(q), origine })) }); return E.autoCable(p, info, PJ.raccordements); };
  const fit = p => E.compat(p, info, C, nom, marque).list, txt = (l, sur) => fit(mk(l)).filter(x => !sur || x.sur === sur).map(x => x.texte + ' → ' + (x.fix ? x.fix.type + ' ' + (x.fix.nom || '') + ' ' + x.fix.qte : '')).join(' | ');
  const S = 'netgear-gsm4212px', M = 'shure-mxa920', X = 'biamp-tesiraforte-x';
  ok('tout va ensemble', txt([[S, 1], [M, 2], [X, 1], ['biamp-desono-ex', 3], ['powersoft-mezzo', 1]]) === '', txt([[S, 1], [M, 2], [X, 1], ['biamp-desono-ex', 3], ['powersoft-mezzo', 1]]));
  ok('ports PoE dépassés', /11 appareils PoE pour 8 ports PoE.*remplacer Netgear/.test(txt([[S, 1], [M, 11]], 'switch')), txt([[S, 1], [M, 11]], 'switch'));
  ok('puissance par port', /AW-UE20.*demande 60 W, un port en donne 30.*GSM4212UX/.test(txt([[S, 1], ['panasonic-aw-ue20', 1]], 'switch')), txt([[S, 1], ['panasonic-aw-ue20', 1]], 'switch'));
  ok('plusieurs switchs', /remplacer Netgear GSM4248\w+ 2/.test(txt([[S, 1], [M, 60]], 'switch')) && !txt([['netgear-gsm4248px', 2], [M, 60]], 'switch'), txt([[S, 1], [M, 60]], 'switch'));
  ok('budget PoE', /210 W de PoE pour un budget de 130 W/.test(txt([['yealink-rch80', 1], ['yealink-cm50', 7]], 'switch')), txt([['yealink-rch80', 1], ['yealink-cm50', 7]], 'switch'));
  ok('aucun switch', /il en faut un de 2 ports.*ajouter Netgear/.test(txt([[M, 2]], 'switch')), txt([[M, 2]], 'switch'));
  ok('Dante contre AVB', /réseau Dante, que Biamp Devio SCX ne reçoit pas.*remplacer Biamp/.test(txt([[M, 1], ['biamp-devio-scx', 1]], 'micros')), txt([[M, 1], ['biamp-devio-scx', 1]], 'micros'));
  ok('voies de micro dépassées', /10 micros pour 8 voies/.test(txt([['shure-p300', 1], [M, 10]], 'micros')), txt([['shure-p300', 1], [M, 10]], 'micros'));
  ok('modèle de DSP', /6 micros, prendre le modèle X 800/.test(txt([['biamp-parle-tcm-x', 6], [X, 1]], 'modele')));
  ok('sans fil : entrées et antennes', /6 micros sans fil pour 2 entrées.*TesiraFORTE 1/.test(txt([['shure-slxd', 6], [X, 1]], 'sans-fil')) && /2 distributeurs.*ajouter Shure UA844/.test(txt([['shure-slxd', 6]], 'antennes')), txt([['shure-slxd', 6], [X, 1]]));
  ok('enceintes sans ampli', /3 enceintes passives.*sans amplificateur.*ajouter Powersoft Mezzo/.test(txt([['biamp-desono-ex', 3]], 'amplis')));
  ok('trop d\'enceintes', /remplacer Powersoft Unica 2/.test(txt([['biamp-desono-ex', 12], ['powersoft-mezzo', 1]], 'amplis')));
  ok('Q-SYS sans Core', /processeur Q-SYS Core/.test(txt([['q-sys-spa-qf-60x4', 1]])));
  ok('25 micros : deux grands processeurs', /25 micros pour 8 voies.*remplacer Biamp TesiraFORTE X 2/.test(txt([['shure-p300', 1], ['shure-mxa310', 25]], 'micros')) && /quantite  2/.test(txt([['biamp-tesiraforte-x', 1], ['shure-mxa310', 25]], 'micros')), txt([['shure-p300', 1], ['shure-mxa310', 25]], 'micros'));
  const V = 'yealink-mvc-s50', EC = 'sharp-serie-me2';
  ok('Teams Rooms : 2 écrans', /2 écrans au maximum, il y en a 3/.test(txt([[V, 1], [EC, 3]], 'teams-ecrans')) && !txt([[V, 1], [EC, 2]], 'teams-ecrans') && !txt([[V, 1], [EC, 3], ['lindy-38434', 1]], 'teams-ecrans') && !txt([[EC, 3]], 'teams-ecrans'));
  ok('Teams Rooms : caméras', /console/.test(txt([[V, 1], ['vaddio-intellishot-m', 2]], 'teams-cameras')) && /4 au maximum/.test(txt([[V, 1], ['vaddio-intellishot-m', 5]], 'teams-cameras')) && !txt([[V, 1], ['yealink-uvc86', 1]], 'teams-cameras'));
  ok('Teams Rooms : pas deux systèmes', /double emploi.*remplacer Barco/.test(txt([[V, 1], ['barco-clickshare-hub-core', 1]], 'teams-doublon')) && !txt([['huddly-c1', 1], ['barco-clickshare-hub-core', 1]], 'teams-doublon'));
  { const n = (q, taille) => ({ bloc: 'Affichage', marque: 'Sharp/NEC', modele: 'Série ME2', qte: q, taille, repere: '' }), r = E.applyReco(E.create({ nom: 'N' }), { niveau: 'x', besoin: [], points: [], liaisons: [], nomenclature: [n(2, 75), n(1, 55)] }, '', '').projet.materiel;
    ok('tailles gardées dans le projet', r.length === 1 && r[0].qte === '3' && E.tailleDe(r[0]) === '2 × 75 et 1 × 55 pouces' && E.tailleDe({ qte: '4', taille: r[0].taille }) === '75 et 55 pouces', r); }
  { const li = l => mk(l.map(id => [id, 1])).liaisons.map(z => z.de + ' > ' + z.vers + ' : ' + z.cable), a = (n, l, ...att) => ok('câblage : ' + n, att.every(z => li(l).some(y => y.includes(z))) && li(l).length === att.length);
    a('ClickShare sur la visio', ['barco-clickshare-c-5-c-10-gen-2', 'yealink-mvc-s50', 'yealink-meetingdisplay'], 'C-5 / C-10 Gen 2 > Yealink MVC S50 : HDMI', 'MVC S50 > Yealink MeetingDisplay : HDMI');
    a('ClickShare sur l\'écran si la visio n\'a pas d\'entrée', ['barco-clickshare-c-5-c-10-gen-2', 'yealink-a40', 'yealink-meetingdisplay'], 'C-5 / C-10 Gen 2 > Yealink MeetingDisplay : HDMI', 'A40 > Yealink MeetingDisplay : HDMI');
    a('projecteur seul : ordinateur du présentateur', ['epson-eb-l890e'], 'Ordinateur du présentateur > Epson EB-L890E : HDMI');
    a('micros sans fil sur l\'ampli-mélangeur', ['shure-slxd', 'cloud-serie-mpa'], 'SLXD > Cloud Série MPA : Audio (XLR)', 'présentateur > Cloud Série MPA');
    a('micros sans fil sur le processeur d\'abord', ['shure-slxd', 'cloud-serie-mpa', 'biamp-tesiraforte-x'], 'SLXD > Biamp TesiraFORTE X : XLR', 'TesiraFORTE X > Cloud Série MPA', 'présentateur > Biamp TesiraFORTE X');
    a('régie : caméra, ordinateur, projecteur', ['panasonic-aw-ue20', 'pixelhue-s16', 'barco-g62-w9'], 'AW-UE20 > PixelHue S16 : SDI', 'présentateur > PixelHue S16', 'S16 > Barco G62-W9');
    a('barre USB : ordinateur du participant', ['neat-neat-bar-byod', 'yealink-meetingdisplay'], 'participant > Neat Neat Bar BYOD : USB', 'Bar BYOD > Yealink MeetingDisplay : HDMI');
    a('ClickShare CX : image et USB', ['barco-clickshare-cx-50-gen-2', 'yealink-mvc-s50', 'yealink-meetingdisplay'], 'CX-50 Gen 2 > Yealink MVC S50 : HDMI', 'CX-50 Gen 2 > Yealink MVC S50 : USB', 'MVC S50 > Yealink MeetingDisplay');
    a('captation : présentation et son enregistrés', ['arec-ls-410', 'epson-eb-l890e', 'biamp-tesiraforte-x'], 'présentateur > AREC LS-410 : HDMI', 'LS-410 > Epson EB-L890E : HDMI', 'TesiraFORTE X > AREC LS-410', 'présentateur > Biamp TesiraFORTE X');
    { const p = mk([['yealink-ap08', 1], ['yealink-mvc-s80', 1], ['yealink-rch80', 1]]); p.liaisons.push({ de: nom('yealink-mvc-s80'), vers: 'Écran', cable: 'HDMI', portDe: '', portVers: '', note: '', origine: '' }); E.autoCable(p, r => { const i = info(r); return i && { ...i, reseau: /ap08|mvc/.test(i.id) ? '' : i.reseau }; }, PJ.raccordements);
      ok('liaison ajoutée à la main : ports réseau et USB gardés', p.ports.length === 2 && p.liaisons.some(l => /AP08/.test(l.de) && l.cable === 'USB')); }
    ok('port au-delà du switch, port illisible, trop peu de ports', (q => /n'existe pas/.test(E.portErreur(q, { port: 'P12', materiel: 'x' })) && /non reconnu/.test(E.portErreur(q, { port: 'abc', materiel: 'x' })) && !E.portErreur(q, { port: 'P1 à P4', materiel: 'x' }))(E.create({ nom: 'N', switchs: [{ nom: 'S', ports: '8' }] })) && has({ materiel: [{ nom: 'Micro A', qte: '3' }], switchs: [{ nom: 'S', ports: '8' }], ports: [{ port: 'P5 à P6', materiel: 'Micro A', poe: 'PoE' }] }, /3 appareils pour 2 ports/));
    ok('ordinateur du présentateur : pas une erreur', !E.check(mk([['epson-eb-l890e', 1]])).some(z => /présentateur/.test(z.texte || z.message || JSON.stringify(z)))); }
  const go = p => E.adapt(p, info, C, nom, marque, () => E.autoCable(p, info, PJ.raccordements));
  let p = mk([[S, 1], [M, 2], ['shure-a900-r-gm', 2], [X, 1]], 'reco'); p.materiel[1].qte = '11'; p.materiel[1].origine = ''; E.autoCable(p, info, PJ.raccordements);
  const d = go(p);
  ok('adaptation des lignes proposées', d.length === 2 && C.switchs[by.get(p.materiel[0].nom)].poe === 24 && p.materiel[2].qte === '11' && p.switchs.length === 1 && p.switchs[0].nom === p.materiel[0].nom && !fit(p).some(x => x.niveau === 'erreur'), [d.map(x => x.texte), p.switchs]);
  { const q = l => { const x = mk(l); E.autoCable(x, info, PJ.raccordements); return x; }, sur = x => fit(x).map(y => y.sur), lie = (x, a, b) => x.liaisons.some(l => a.test(l.de) && b.test(l.vers));
    ok('deux systèmes de visio complets : signalés', sur(q([['yealink-mvc-s50', 1], ['neat-neat-bar-pro', 1]])).includes('deux-systemes') && !sur(q([['yealink-mcore-4', 2], ['yealink-meetingboard-pro-86', 2]])).includes('deux-systemes'));
    ok('micro Dante sans processeur : signalé', sur(q([['yealink-mvc-s50', 1], ['shure-mxa920', 1]])).includes('shure-mxa901') && !sur(q([['yealink-mvc-s50', 1], ['shure-mxa920', 1], ['shure-p300', 1]])).includes('shure-mxa901'));
    const b = q([['biamp-parle-vbc-2800', 1], ['shure-p300', 1], ['barco-clickshare-cx-20-cx-30-gen-2', 1]]), n = q([['biamp-parle-vbc-2800', 1], ['shure-p300', 1]]);
    ok('barre USB : le son va au ClickShare ou au portable, jamais à la barre', lie(b, /P300/, /ClickShare/) && !lie(b, /P300/, /VBC/) && lie(n, /participant/, /P300/) && !lie(n, /P300/, /VBC/)); }
  { const D = JSON.parse(readFileSync(new URL('../data/decisions.json', import.meta.url))).products, K = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url))).products, ph = id => ((K[id] || {}).facts || []).concat(...((K[id] || {}).extra || []).map(e => e.facts || []));
    const L = Object.entries(D).map(([id, x]) => { const g = C.switchs[id] || {}; return { id, marque: x.brand, modele: x.model, famille: x.family, sub: x.type, value: x.brand + ' ' + x.model, poe: g.poe || 0, budget: g.budget || 0, traits: E.traitsOf([...E.reseauAudio(id, C), x.type, ...ph(id)], x.family, PJ.filtres) }; });
    const s = t => E.solutions(t, L, { fonctions: PJ.fonctions, filtres: PJ.filtres, phrases: ph, gout: () => 0, marques: [], visio: false, ports: id => (C.switchs[id] || {}).rj45 || 0 }), un = t => s(t)[0] || {};
    ok('demande : écran 78 pouces → 86, avec l\'explication', un('ecran 78"').taille === 86 && /78 n'est pas/.test(un('ecran 78"').pourquoi.join()));
    ok('demande : taille exacte d\'abord, tactile respecté', un('écran tactile 75"').taille === 75 && un('2 écrans 55 pouces').qte === 2 && un('écran Samsung 65"').id === 'samsung-serie-qhc');
    ok('demande : ports PoE, lumens, sans fil', s('switch 24 ports PoE').every(x => C.switchs[x.id].poe >= 24) && /lumens/.test(un('vidéoprojecteur 8000 lumens').pourquoi.join()) && s('2 micros sans fil').every(x => D[x.id].family === 'micro-hf'));
    ok('phrase ordinaire : aucune proposition', !s('la salle doit rester sobre').length); }
  p = mk([[S, 1], [M, 11]]); ok('ligne choisie par la personne : prévenue, jamais changée', go(p).length === 0 && p.materiel[0].nom === nom(S) && fit(p).filter(x => x.sur === 'switch').length === 1);
  p = mk([[S, 1], [M, 2], [X, 1]]); ok('appareil sans PoE hors des ports PoE', p.ports.map(r => r.port).join() === 'P1 à P2,P9', p.ports.map(r => r.port));
  ok('contrôle : une seule alerte switch', E.check(mk([[S, 1], [M, 11]]), '2026-01-15', [], E.compat(mk([[S, 1], [M, 11]]), info, C, nom, marque)).filter(x => /port|PoE/.test(x.texte) && x.niveau === 'erreur').length === 1);
}
ok('import nettoyé', E.clean({ nom: 'X', id: '<b>', besoins: 'x', materiel: [null, { nom: { a: 1 }, qte: 2 }] }).materiel[0].qte === '2');
{
  const F = [{ label: 'PoE', motif: '\\bPoE' }, { label: 'Zoom', motif: '\\bZoom\\b(?! optique)' }, { label: 'Table', motif: 'table', familles: ['micro'] }];
  ok('caractéristiques', E.traitsOf(['Alimentation PoE', 'Zoom optique 12x', 'Non compatible Zoom', 'Sur table'], 'camera', F).join() === 'PoE', E.traitsOf(['Alimentation PoE', 'Zoom optique 12x', 'Non compatible Zoom', 'Sur table'], 'camera', F));
  const L = [['A', 'x', 'M1', ['PoE'], 8, 100], ['A', 'x', 'M2', ['PoE', 'Dante'], 24, 400], ['A', 'y', 'M1', [], 0, 0], ['B', 'z', 'M3', ['Dante'], 0, 0]].map(([groupe, famille, marque, traits, poe, budget]) => ({ groupe, famille, marque, traits, poe, budget }));
  const nb = (sel, sauf) => E.filter(L, sel, sauf).length;
  ok('filtres', [nb({}), nb({ groupe: 'A' }), nb({ famille: 'x' }), nb({ marques: ['M1', 'M3'] }), nb({ traits: ['PoE', 'Dante'] }), nb({ poe: 24 }), nb({ budget: 100 }), nb({ marques: [], traits: [] }), nb({ groupe: 'A', marques: ['M1'] }, 'marques')].join() === '4,3,2,3,1,1,2,4,3');
}
{
  const L = [['a', 'f', 'Micro de plafond', ['PoE']], ['b', 'f', 'Micro de table', ['PoE']], ['c', 'f', 'Micros plafond', ['PoE']], ['d', 'g', 'Micro de plafond', ['PoE']]].map(([id, famille, sub, traits]) => ({ id, famille, sub, traits, value: id }));
  ok('produits similaires', E.similar(L, L[0]).map(x => x.id).join() === 'c,b', E.similar(L, L[0]).map(x => x.id));
  ok('sans redite', E.sansRedite(['100 V / basse impédance', 'Versions Dante', '100 V et basse impédance', 'Versions Dante ; rack inclus']).join('|') === '100 V / basse impédance|Versions Dante ; rack inclus', E.sansRedite(['100 V / basse impédance', 'Versions Dante', '100 V et basse impédance', 'Versions Dante ; rack inclus']));
}
{
  const R = (nom, qte, roles, existant = false) => ({ nom, qte, roles, existant });
  const t = E.explain([R('Micro A', 2, ['micros']), R('DSP B', 1, ['dsp']), R('HP C', 4, ['enceintes']), R('Ampli D', 1, ['ampli']), R('Vidéo E', 1, ['projecteur'], true), R('Switch F', 1, ['switch'])], true);
  ok('explication', t === 'L\'image est projetée par Vidéo E.\nLes voix sont captées par 2 Micro A. Le son est réglé par DSP B. Il sort par les enceintes (4 HP C), alimentées par Ampli D.\nLes appareils en réseau sont reliés entre eux par Switch F, qui alimente aussi ceux en PoE.\nDéjà sur place et conservé : Vidéo E.', t);
  ok('explication vide', E.explain([]) === '');
  const p = E.create({ nom: 'N' }), suite = [E.suggest(p, 'a'), p.fonctionnement];
  E.suggest(p, 'b'); suite.push(p.fonctionnement); p.fonctionnement = 'à moi'; suite.push(E.suggest(p, 'c'), p.fonctionnement);
  ok('explication tenue à jour tant qu\'elle n\'est pas réécrite', suite.join() === 'true,a,b,false,à moi', suite);
  const f = [{ id: 'micros', familles: ['mic'], accessoires: ['kit'] }, { id: 'visio', familles: ['visio'], sauf: ['pc'] }, { id: 'ecran', familles: ['ecran'], aussi: ['board'] }];
  ok('fonctions', [E.rolesOf({ id: 'board', famille: 'visio' }, f).join('+'), E.rolesOf({ id: 'pc', famille: 'visio' }, f).join('+'), E.accessoire('kit', f)].join() === 'visio+ecran,,true');
  const c = E.comparaison([['Luminosité 500 cd/m²', '43 pouces', 'webOS'], ['Luminosité 500 cd/m²', '86 pouces, webOS']], [{ label: 'Taille', motif: 'pouces' }, { label: 'Lumière', motif: 'cd' }, { label: 'Système', motif: 'webOS' }]);
  ok('comparaison par critère', c.map(x => x.label + ':' + x.diff + ':' + x.cells.map(l => l.length)).join(' ') === 'Taille:true:1,1 Lumière:false:1,1 Système:true:1,1', c);
  const q = E.applyReco(E.create({ nom: 'N', materiel: [{ nom: 'Shure X', qte: '1', fourni: 'client' }] }), { niveau: 'Confort', besoin: [], points: [], liaisons: [], nomenclature: [{ marque: 'Shure', modele: 'X', qte: 1, bloc: 'Micros', type: 'Micro' }] }, '', '').projet;
  ok('même modèle en place et ajouté', q.materiel.map(r => r.nom + r.qte + r.fourni).join() === 'Shure X1client,Shure X1', q.materiel);
}
{
  const L = [['mxa', 'Shure', 'MXA920', 'Micro multicapsules plafond'], ['p300', 'Shure', 'P300', 'Processeur audio'], ['c1', 'Huddly', 'C1', 'Barre de visioconférence'], ['cx', 'Barco', 'ClickShare CX-20 / CX-30 Gen 2', 'Conférence sans fil'], ['m', 'Sharp', 'Série M', 'Écrans professionnels'], ['tf', 'Biamp', 'TesiraFORTE', 'Processeur'], ['tfx', 'Biamp', 'TesiraFORTE X', 'DSP']].map(([id, marque, modele, sub]) => ({ id, marque, modele, sub, mots: '', value: marque + ' ' + modele }));
  const R = t => E.reconnaitre(t, L).map(x => x.id + x.qte).join('+');
  for (const [t, v] of [['2 micros Shure MXA 920', 'mxa2'], ['mxa920', 'mxa1'], ['MXA920 x3 et un P300', 'mxa3+p3001'], ['Salle C1 au premier étage', ''], ['Huddly C1', 'c11'], ['ClickShare CX-20', 'cx1'], ['Barco ClickShare CX-30 Gen 2', 'cx1'], ['Pas de MXA920', ''], ['Compatible avec le TesiraFORTE', ''], ['deux TesiraFORTE X', 'tfx2'], ['TesiraFORTÉ', 'tf1'], ['Salle de 20 personnes avec MXA920', 'mxa1'], ['Voir la salle depuis la régie', ''], ['série M', '']]) ok('reconnaître « ' + t + ' »', R(t) === v, R(t));
  const F = [{ id: 'ecran', mots: '[ée]crans?' }, { id: 'micros', mots: 'micros?' }], T = t => { const x = E.typeDemande(t, F); return x ? x.id + x.qte : ''; };
  ok('type demandé', ['3 écrans 98 pouces', 'Un micro de table', 'Les participants voient l\'écran', 'Microsoft Teams'].map(T).join() === 'ecran3,micros1,,', ['3 écrans 98 pouces', 'Un micro de table', 'Les participants voient l\'écran', 'Microsoft Teams'].map(T));
}
{
  const C = { switchs: { s8: { rj45: 8, poe: 8, w: 30, budget: 120 }, s24: { rj45: 24, poe: 24, w: 30, budget: 600 } }, micros: { dante: [], avb: [] }, processeurs: { pa: { reseau: ['dante'], voies: 8, analogique: 8 }, pb: { reseau: ['dante'], voies: 8, analogique: 8 } }, sans_fil: { systemes: [], distributeur: [] }, enceintes_passives: [], amplis: [], ampli_propose: [], accessoires: [], exige: [{ si: ['ampli'], un_de: ['pb'], texte: 'a besoin de pb', source: 'fiche' }] };
  const info = r => ({ id: r.nom, sw: /^s\d/.test(r.nom), marque: 'M' }), nom = x => x, marque = () => 'M', cmp = p => E.compat(p, info, C, nom, marque).list;
  const p = E.create({ nom: 'N', materiel: [{ nom: 'cam', qte: '1' }, { nom: 's8', qte: '1' }, { nom: 's24', qte: '1' }], ports: [{ port: 'P1', materiel: 'cam', poe: 'PoE+', origine: 'auto' }] });
  const x = cmp(p).find(y => y.sur === 'switch-trop');
  ok('switch de trop signalé', x && x.fix.type === 'retirer' && x.fix.nom === 's24', x);
  if (x) E.applyFix(p, x.fix, info);
  ok('switch de trop retiré', p.materiel.map(r => r.nom).join() === 'cam,s8' && !cmp(p).some(y => y.sur === 'switch-trop'));
  const q = E.create({ nom: 'N', materiel: [{ nom: 's8', qte: '1', fourni: 'client' }, { nom: 's24', qte: '1', fourni: 'client' }], ports: [{ port: 'P1', materiel: 'cam', poe: 'PoE+' }] });
  ok('switchs en place laissés tranquilles', !cmp(q).some(y => y.sur === 'switch-trop'));
  const r = E.create({ nom: 'N', materiel: [{ nom: 'ampli', qte: '1' }, { nom: 'pa', qte: '1' }] }), v = id => E.verdict(r, 1, id, info, C, nom, marque, []);
  const e = cmp(r).find(y => y.sur === 'ampli');
  ok('processeur inadapté : à remplacer, pas à doubler', e && e.fix.type === 'remplacer' && e.fix.nom === 'pb', e);
  ok('verdict sur un remplaçant', v('pb').length === 0 && v('pa').length === 1, [v('pa'), v('pb')]);
}
{   // demandes du client : tournures, plusieurs demandes, mots non reconnus
  const D = JSON.parse(readFileSync(new URL('../data/projets.json', import.meta.url), 'utf8')), T = t => { const x = E.typeDemande(t, D.fonctions); return x ? x.id + x.qte : ''; };
  for (const [t, v] of [['je voudrais un écran 86 pouces', 'ecran1'], ['il nous faut 2 VP', 'projecteur2'], ['télé 75 pouces', 'ecran1'], ['TV 65', 'ecran1'], ['ecran78', 'ecran1'], ['écrant 98', 'ecran1'], ['haut-parleurs 100 V', 'enceintes1'], ['écran motorisé', ''], ['les participants voient l\'écran', ''], ['partage d\'écran', 'partage1']]) ok('demande « ' + t + ' »', T(t) === v, T(t));
  const C = t => E.compris(t, { fonctions: D.fonctions }).join('|');
  ok('mots qui comptent', ['visio Cisco', 'micro col de cygne', 'je voudrais un écran 86 pouces', 'haut-parleurs 100 V au plafond'].map(C).join(' ; ') === 'Cisco ; col de cygne ;  ; 100 V', ['visio Cisco', 'micro col de cygne', 'je voudrais un écran 86 pouces', 'haut-parleurs 100 V au plafond'].map(C));
  ok('non pris en compte', E.nonPris(['Cisco', '100 V'], 'Ampli 100 V').join() === 'Cisco');
  const p = E.create({ nom: 'N', besoins: [{ exigence: 'a', lien: 'x' }, { exigence: 'b', lien: 'y' }], materiel: [{ nom: 'M', lien: 'x y' }, { nom: 'L', lien: 'xy' }] });
  ok('un appareil pour deux demandes', E.lie(p.materiel[0], 'y') && E.demande(p, p.materiel[0]) && !E.demande(p, p.materiel[1]));
  const q = E.parseTable('besoins', 'Exigence\tQuantité\nÉcran 65 pouces\t3\n2 micros\t2\nCaméra\t1').rows.map(r => r.exigence).join('|');
  ok('quantités d\'un tableau joint', q === '3 × Écran 65 pouces|2 micros|Caméra', q);
}
console.log(`${n - ko}/${n} tests réussis`);
process.exit(ko ? 1 : 0);
