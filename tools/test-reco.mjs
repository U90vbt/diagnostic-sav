/* Dimensionnement des micros : type, taille de la salle, nombre de personnes. */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
const E = createRequire(import.meta.url)('../reco-engine.js');
const data = JSON.parse(readFileSync(new URL('../data/reco.json', import.meta.url), 'utf8'));
let ok = 0, ko = 0;
const eq = (nom, a, b) => { if (JSON.stringify(a) === JSON.stringify(b)) ok++; else { ko++; console.error('ÉCHEC', nom, '\n  obtenu ', JSON.stringify(a), '\n  attendu', JSON.stringify(b)); } };
const items = (rep, niveau) => E.compute(data, rep, niveau, {}).modules.flatMap(m => m.items).map(i => [i.product, i.qty]);
const mics = (rep, n) => items(rep, n).filter(([p]) => /mxa|slxd|parle|a900|cm50|cm20/.test(p || ''));
const conf = (micro, o = {}) => ({ type: 'conf', jauge: 20, longueur: 15, largeur: 10, micro_conf: micro, captation: 'non', regie: 'non', reseau: 'oui', ...(micro === 'sans_fil' ? { nb_hf: 2 } : {}), ...o });
const reu = (micro, marque, o = {}) => ({ type: 'reunion', jauge: 20, longueur: 10, largeur: 4, ecosysteme: marque, type_micro: micro, visio: 'salle', ...o });

eq('plafond 6 m', mics(conf('plafond'), 'essentiel'), [['shure-mxa901', 6]]);
eq('plafond 9 m', mics(conf('plafond'), 'confort'), [['shure-mxa920', 2]]);
eq('plafond premium', mics(conf('plafond'), 'premium'), [['shure-mxa925', 2]]);
eq('salle longue et étroite', mics(conf('plafond', { longueur: 20, largeur: 4 }), 'confort'), [['shure-mxa920', 3]]);
eq('suspendu, un kit par micro', mics(conf('suspendu'), 'confort'), [['shure-mxa920', 2], ['shure-a900-r-gm', 2]]);
const swap = (rep, n, de, vers) => { const cle = E.compute(data, rep, n, {}).modules.flatMap(m => m.items).find(i => i.product === de).key; return E.compute(data, rep, n, { swaps: { [n + '|' + cle]: vers } }).modules.flatMap(m => m.items).filter(i => i.product === vers).map(i => i.qty); };
eq('remplacer par un micro qui couvre moins', swap(conf('plafond'), 'confort', 'shure-mxa920', 'shure-mxa901'), [6]);
eq('remplacer par un micro de table', swap(conf('plafond'), 'confort', 'shure-mxa920', 'shure-mxa310'), [5]);
const sup = (m2, t = 'plafond') => { const { longueur, largeur, ...o } = conf(t); return { ...o, superficie_salle: m2 }; };
eq('superficie : mêmes micros que 15 x 10 m', [items(sup(150), 'confort'), items(sup(150), 'essentiel')], [items(conf('plafond'), 'confort'), items(conf('plafond'), 'essentiel')]);
eq('superficie : dimensions estimées', E.compute(data, sup(150), 'confort', {}).calculs.slice(0, 2).map(c => c.value), [15, 10]);
eq('superficie à la place de longueur et largeur', [E.visibleQuestions(data, { type: 'conf', jauge: 20 }), E.visibleQuestions(data, { type: 'conf', jauge: 20, superficie_salle: 150 })].map(l => l.map(x => x.id).filter(x => /longueur|largeur|superficie/.test(x))), [['longueur', 'largeur'], ['superficie_salle']]);
eq('table', mics(conf('table'), 'confort'), [['shure-mxa310', 5]]);
eq('sans fil', mics(conf('sans_fil'), 'essentiel'), [['shure-slxd', 2]]);
for (const n of ['essentiel', 'confort', 'premium']) for (const t of ['plafond', 'suspendu', 'table']) {
  const l = items(conf(t), n).map(x => x[0]);
  eq('switch PoE ' + t + ' ' + n, l.some(p => /^netgear/.test(p)), true);
  eq('pas d\'ampli-mélangeur sans Dante ' + t + ' ' + n, l.includes('cloud-serie-mpa'), false);
  eq('ampli ' + t + ' ' + n, l.some(p => /^powersoft/.test(p)), true);
}
eq('plus de 7 micros : switch 24 ports', items(conf('table', { jauge: 40 }), 'confort').some(x => x[0] === 'netgear-gsm4328'), true);
const q = E.questions(data).find(x => x.id === 'nb_hf');
eq('sans fil proposé', [20, 100, 300].map(jauge => E.proposal(data, q, { jauge })), [2, 2, 4]);
eq('nombre demandé seulement pour le sans-fil', ['sans_fil', 'plafond', 'suspendu', 'table'].map(m => E.visibleQuestions(data, { type: 'conf', micro_conf: m }).some(x => x.id === 'nb_hf')), [true, false, false, false]);
const ant = (nb_hf, n) => items(conf('sans_fil', { jauge: 200, nb_hf }), n).filter(([p]) => /slxd|ua8/.test(p || '')).map(x => x.join(' ')).join(', ');
for (const [nb, n, v] of [[4, 'essentiel', 'shure-slxd 4'], [6, 'essentiel', 'shure-slxd 6, shure-ua844-swb 2'], [8, 'confort', 'shure-slxd-plus 2'], [20, 'confort', 'shure-slxd-plus 5, shure-ua844-swb 2'], [8, 'premium', 'shure-slxd-plus 2, shure-ua844-swb 1, shure-ua874 2'], [20, 'premium', 'shure-slxd-plus 5, shure-ua844-swb 2, shure-ua874 4']]) eq('antennes, ' + nb + ' micros, ' + n, ant(nb, n), v);
eq('distance demandée seulement avec une régie', ['non', 'oui'].map(regie => E.visibleQuestions(data, { type: 'conf', regie }).some(x => x.id === 'distance_regie')), [false, true]);
eq('réunion', mics(reu('plafond', 'libre'), 'confort'), [['shure-mxa920', 1]]);
eq('réunion Biamp plafond', mics(reu('plafond', 'biamp'), 'confort').filter(x => /tcm|ttm|mxa/.test(x[0])), [['biamp-parle-tcm-x', 2]]);
eq('réunion Biamp table', mics(reu('table', 'biamp'), 'premium').filter(x => /tcm|ttm|mxa/.test(x[0])), [['biamp-parle-ttm-x', 5]]);
for (const n of ['essentiel', 'confort', 'premium']) for (const m of ['libre', 'yealink', 'neat', 'biamp']) for (const t of ['plafond', 'suspendu', 'table']) for (const visio of ['byod', 'salle', 'deux']) {
  const l = mics(reu(t, m, { visio }), n).filter(x => !/vbc|a900/.test(x[0]));
  eq('un seul modèle de micro : ' + [n, m, t, visio], l.length === 1 && l[0][1] > 0, true);
  eq('un seul DSP : ' + [n, m, t, visio], items(reu(t, m, { visio }), n).filter(x => /p300|ap08|devio/.test(x[0])).length <= 1, true);
}
for (const jauge of [6, 20]) for (const m of ['libre', 'neat', 'biamp', 'huddly', 'aver']) for (const n of ['essentiel', 'confort', 'premium']) {
  const get = visio => items(reu('plafond', m, { visio, jauge }), n).map(x => x[0]).sort(), share = /clickshare|vch51/;
  eq('les deux, même système que la salle dédiée : ' + [jauge, m, n], get('deux').filter(x => !share.test(x)), get('salle').filter(x => !share.test(x)));
  eq('les deux, un accès pour le portable : ' + [jauge, m, n], get('deux').filter(x => share.test(x)), [m === 'libre' && n === 'premium' ? 'yealink-vch51-pro' : 'barco-clickshare-cx-50-gen-2']);
}
for (const type of ['conf', 'reunion']) for (const n of ['essentiel', 'confort', 'premium']) {
  const has = (type_affichage, o = {}) => { const l = items({ ...(type === 'conf' ? conf('table') : reu('table', 'libre')), type_affichage, nb_ecrans: 3, ...o }, n), q = re => l.filter(x => re.test(x[0])).reduce((t, x) => t + x[1], 0); return [q(/^(epson|barco-g)/) > 0, q(/philips|sharp|iiyama|meetingdisplay/)]; };
  eq('affichage ' + type + ' ' + n, [has('ecran'), has('projecteur'), has('deux')], [[false, 3], [true, 0], [true, 3]]);
}
const products = new Map(Object.entries(JSON.parse(readFileSync(new URL('../data/decisions.json', import.meta.url), 'utf8')).products));
const avec = (rep, n) => E.compute(data, E.cleanAnswers(data, rep), n, { products }), refs = (rep, n = 'essentiel') => avec(rep, n).modules.flatMap(m => m.items).map(x => x.product);
eq('marques par type', ['q-sys-core-8-flex', 'bose-designmax-dm5c', 'powersoft-mezzo'].every(x => refs(reu('plafond', 'libre', { marque_dsp: 'qsc', marque_enceintes: 'bose' })).includes(x)), true);
eq('micros Biamp : processeur Biamp', refs(reu('plafond', 'libre', { marque_micros: 'biamp' })).filter(x => /parle|tesira|p300/.test(x)), ['biamp-parle-tcm-x', 'biamp-tesiraforte-x']);
eq('suspendu Biamp sans kit Shure', refs(reu('suspendu', 'libre', { marque_micros: 'biamp' })).filter(x => /parle|a900/.test(x)), ['biamp-parle-tcm-1']);
eq('marque sans modèle adapté : signalée', avec(reu('plafond', 'libre', { type_affichage: 'ecran', nb_ecrans: 1, taille_ecran: 98, marque_ecran: 'samsung' }), 'essentiel').alerts.some(x => /pas de modèle Samsung/.test(x.message)), true);
for (const [t, p] of [[55, 'philips-serie-4050q'], [86, 'philips-serie-4050q'], [98, 'iiyama-le9864uhs-b1ag']]) eq('taille choisie ' + t, items(reu('table', 'libre', { type_affichage: 'ecran', nb_ecrans: 2, taille_ecran: t }), 'essentiel')[0], [p, 2]);
eq('caméras', items(reu('table', 'libre', { camera: 'ptz', nb_cameras: 3 }), 'essentiel').filter(x => /ptz/.test(x[0])), [['aver-ptz211', 3]]);
eq('caméra du système', items(reu('table', 'libre', { camera: 'systeme', nb_cameras: 3 }), 'essentiel').filter(x => /ptz|lindy|iq/.test(x[0])), []);
eq('captation : nombre par défaut ou choisi', [undefined, 4].map(nb_cameras => items(conf('table', { captation: 'oui', ...(nb_cameras ? { nb_cameras } : {}) }), 'confort').find(x => /ue50/.test(x[0]))[1]), [2, 4]);
const ecrans = (l, o = {}) => reu('table', 'libre', { type_affichage: 'ecran', nb_ecrans: 3, tailles_ecrans: l, ...o }), vus = (rep, n) => avec(rep, n).modules.filter(m => /^(affichage|ecrans)$/.test(m.id)).flatMap(m => m.items).map(x => [x.product, x.qty, x.taille]);
eq('une taille par écran', vus(ecrans('75-55-75'), 'confort'), [['sharp-serie-me2', 2, 75], ['sharp-serie-me2', 1, 55]]);
eq('98 pouces à part', vus(ecrans('98-55-55'), 'essentiel'), [['iiyama-le9864uhs-b1ag', 1, 98], ['philips-serie-4050q', 2, 55]]);
eq('un écran selon la salle', vus(ecrans('75-75-0'), 'confort').map(x => x[1]), [2, 1]);
eq('un seul bloc, clés distinctes', (m => [m.length, new Set(m[0].items.map(x => x.key)).size])(avec(ecrans('75-55-75'), 'confort').modules.filter(m => m.id === 'affichage')), [1, 2]);
eq('plus d\'écrans que de tailles : complété', vus(ecrans('75-55', { nb_ecrans: 4 }), 'confort').reduce((t, x) => t + x[1], 0), 4);
eq('liste illisible ignorée', ['75-x', '75-999', '75'].map(t => 'tailles_ecrans' in E.cleanAnswers(data, ecrans(t))), [false, false, false]);
eq('conférence, projecteur et écrans : un seul projecteur', (l => [l.filter(x => /epson|barco-g/.test(x[0])).length, l.filter(x => /philips|sharp/.test(x[0])).length])(items(conf('table', { type_affichage: 'deux', nb_ecrans: 2, tailles_ecrans: '55-75' }), 'confort')), [1, 2]);
eq('le plus petit écran est contrôlé', avec(ecrans('86-43-86', { longueur: 5 }), 'confort').alerts.some(x => /Écran de 43 pouces/.test(x.message)), true);
for (const o of [{}, { marque_visio: 'yealink' }, { ecosysteme: 'yealink' }]) eq('plus de 16 personnes : pas de MVC S50 ' + JSON.stringify(o), ['essentiel', 'confort', 'premium'].map(n => refs(reu('plafond', o.ecosysteme || 'libre', { jauge: 40, ...o }), n).includes('yealink-mvc-s50')), [false, false, false]);
eq('12 personnes : MVC S50', refs(reu('plafond', 'libre', { jauge: 12 })).includes('yealink-mvc-s50'), true);
eq('un seul système Teams Rooms', ['libre', 'neat', 'aver', 'biamp', 'huddly'].map(m => ['confort', 'premium'].some(n => (l => l.some(x => /-mvc-/.test(x)) && l.includes('barco-clickshare-hub-core'))(refs(reu('table', m, { jauge: 12 }), n)))), [false, false, false, false, false]);
console.log(ok + '/' + (ok + ko) + ' tests réussis');
process.exit(ko ? 1 : 0);
