/* =========================================================================
   Assistant AV — pièces jointes des projets (chargé avec projets.js)
   Les fichiers restent sur l'appareil (IndexedDB) et partent dans la sauvegarde.
   Lit aussi les tableaux .xlsx et .csv, sans dépendance.
   ========================================================================= */
(function () {
  'use strict';

  const STORE = 'fichiers', MAX = 25 * 1024 * 1024;

  /* ---------- rangement ---------- */
  let opening = null;
  const ask = r => new Promise((ok, ko) => { r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error); });
  function base() {
    if (!opening) {
      opening = new Promise((ok, ko) => {
        const r = indexedDB.open('diagsav-fichiers', 1);
        r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' }).createIndex('projet', 'projet');
        r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
      });
      opening.catch(() => { opening = null; });
    }
    return opening;
  }
  async function write(run) {
    const t = (await base()).transaction(STORE, 'readwrite'), end = new Promise((ok, ko) => { t.oncomplete = () => ok(); t.onerror = t.onabort = () => ko(t.error || new Error('enregistrement refusé')); });
    run(t.objectStore(STORE));
    return end;
  }
  const list = async projet => (await ask((await base()).transaction(STORE).objectStore(STORE).index('projet').getAll(projet))).sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  const row = (projet, nom, blob, id) => ({ id: id || newId(), projet, nom, taille: blob.size, blob });

  /** Ajoute un fichier ; un fichier du même nom est remplacé. */
  async function add(projet, file) {
    if (file.size > MAX) throw new Error('25 Mo au maximum par fichier');
    const old = (await list(projet)).find(x => x.nom === file.name);
    await write(s => s.put(row(projet, file.name, file, old && old.id)));
  }
  const projets = async () => [...new Set((await ask((await base()).transaction(STORE).objectStore(STORE).getAll())).map(x => x.projet))];
  const remove = id => write(s => s.delete(id));
  async function clear(projet) { const l = await list(projet); if (l.length) await write(s => l.forEach(x => s.delete(x.id))); }
  async function copy(from, to) { const l = await list(from); if (l.length) await write(s => l.forEach(x => s.put(row(to, x.nom, x.blob)))); }

  /* ---------- sauvegarde ---------- */
  const dataUrl = blob => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(r.error); r.readAsDataURL(blob); });
  async function pack(projet) { const out = []; for (const x of await list(projet)) out.push({ nom: x.nom, data: String(await dataUrl(x.blob)).split(',')[1] || '' }); return out; }
  async function unpack(projet, files) {
    const lot = files.filter(f => f && typeof f.nom === 'string' && typeof f.data === 'string').map(f => row(projet, f.nom.slice(0, 200), new Blob([Uint8Array.from(atob(f.data), c => c.charCodeAt(0))])));
    await clear(projet);
    if (lot.length) await write(s => lot.forEach(x => s.put(x)));
  }

  /* ---------- ouverture ---------- */
  // Seuls ces types s'affichent dans le navigateur ; les autres se téléchargent.
  const VIEW = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', txt: 'text/plain;charset=utf-8' };
  const ext = nom => (nom.match(/\.([a-z0-9]+)$/i) || ['', ''])[1].toLowerCase();
  function open(x) {
    const type = VIEW[ext(x.nom)], url = URL.createObjectURL(new Blob([x.blob], { type: type || 'application/octet-stream' })), a = document.createElement('a');
    a.href = url; a.rel = 'noopener';
    if (type) a.target = '_blank'; else a.download = x.nom;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }

  /* ---------- tableaux ---------- */
  function csv(text) {
    const first = text.split('\n')[0], sep = ['\t', ';', ','].map(s => [first.split(s).length, s]).sort((a, b) => b[0] - a[0])[0][1];
    const rows = [[]]; let cell = '', quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += '"'; i++; } else quoted = false; }
      else if (c === '"' && !cell) quoted = true;
      else if (c === sep || c === '\n') { rows[rows.length - 1].push(cell); cell = ''; if (c === '\n') rows.push([]); }
      else if (c !== '\r') cell += c;
    }
    rows[rows.length - 1].push(cell);
    return rows;
  }
  async function unzip(buf, want) {
    const v = new DataView(buf), out = {};
    let e = buf.byteLength - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('classeur illisible');
    let at = v.getUint32(e + 16, true);
    for (let n = v.getUint16(e + 10, true); n > 0; n--) {
      const method = v.getUint16(at + 10, true), size = v.getUint32(at + 20, true), full = v.getUint32(at + 24, true), nameLen = v.getUint16(at + 28, true), local = v.getUint32(at + 42, true);
      const name = new TextDecoder().decode(new Uint8Array(buf, at + 46, nameLen));
      at += 46 + nameLen + v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
      if (!want.test(name)) continue;
      if (full > 60 * 1024 * 1024) throw new Error('classeur trop lourd');
      const from = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true), raw = new Blob([new Uint8Array(buf, from, size)]);
      out[name] = await (method ? new Response(raw.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text() : raw.text());
    }
    return out;
  }
  async function xlsx(buf) {
    const files = await unzip(buf, /^xl\/(sharedStrings|worksheets\/[^/]+)\.xml$/), xml = t => new DOMParser().parseFromString(t, 'application/xml');
    const all = (n, tag) => [...n.getElementsByTagNameNS('*', tag)], text = n => all(n, 't').filter(t => t.parentNode.localName !== 'rPh').map(t => t.textContent).join('');
    const shared = files['xl/sharedStrings.xml'] ? all(xml(files['xl/sharedStrings.xml']), 'si').map(text) : [];
    const num = k => Number((k.match(/(\d+)\.xml$/) || [0, 0])[1]);
    return Object.keys(files).filter(k => k.includes('worksheets/')).sort((a, b) => num(a) - num(b)).map(k => all(xml(files[k]), 'row').map(r => {
      const line = [];
      all(r, 'c').forEach((c, i) => {
        const ref = (c.getAttribute('r') || '').match(/^[A-Z]+/), col = ref ? [...ref[0]].reduce((n, l) => n * 26 + l.charCodeAt(0) - 64, 0) - 1 : i, v = all(c, 'v')[0], t = c.getAttribute('t');
        if (col < 200) line[col] = t === 's' ? shared[v ? v.textContent : -1] || '' : t === 'inlineStr' ? text(c) : v ? v.textContent : '';
      });
      return Array.from(line, x => x || '');
    }));
  }
  /** Feuilles d'un fichier .xlsx ou .csv : [ lignes [ cellules ] ]. null pour les autres fichiers. */
  async function sheets(file) {
    const x = ext(file.name);
    if (x === 'xlsx' || x === 'xlsm') return xlsx(await file.arrayBuffer());
    if (x !== 'csv' && x !== 'tsv') return null;
    const buf = await file.arrayBuffer(); let t;
    try { t = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { t = new TextDecoder('windows-1252').decode(buf); }
    return [csv(t.replace(/^﻿/, ''))];
  }

  window.DIAGSAV_FICHIERS = { list, projets, add, remove, clear, copy, pack, unpack, open, sheets, ext };
})();
