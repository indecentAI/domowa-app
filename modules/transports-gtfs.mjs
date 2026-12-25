// @zone transports | Horaires théoriques d'un réseau au format GTFS (étape transports-source, demande du 20/12 : « comme LEDoMATIC », paquets par ville ; règle « Transports » de
// .claude/rules/transports.md). Lecture d'une archive ZIP sans bibliothèque (répertoire central, ZIP64, méthodes 0 et 8 par zlib), fichiers CSV lus en flux (gros réseaux :
// stop_times de plusieurs centaines de Mo, jamais en mémoire), index des arrêts (stations), extraction des départs d'un arrêt (paquet de l'arrêt) et calcul pur des prochains
// départs (calendrier, exceptions, heures au-delà de 24:00, fuseau du réseau). Aucune requête réseau ici (transports-source.mjs).
import fs from 'node:fs';
import zlib from 'node:zlib';
import { StringDecoder } from 'node:string_decoder';
import { Readable } from 'node:stream';
import { retardDe, retardPrim } from './transports-tr.mjs';

export const ARRETS_MAX = 60000, DEPARTS_MAX = 400000, PROCHAINS = 8, HORIZON = 24 * 3600, REGROUPEMENT_M = 400, PLANS_MAX = 200, PLAN_ARRETS_MAX = 150; // REGROUPEMENT_M : arrêts de même nom regroupés à moins de 400 m

// ---------- ZIP (APPNOTE de PKWARE : en-tête local, répertoire central, fin de répertoire et ZIP64) ----------
function lire(fd, pos, n) { const b = Buffer.alloc(n); const lu = fs.readSync(fd, b, 0, n, pos); return lu === n ? b : b.subarray(0, lu); }
const u64 = (b, o) => { const v = b.readBigUInt64LE(o); if (v > BigInt(Number.MAX_SAFE_INTEGER)) throw new Error('archive trop grande'); return Number(v); };
// Répertoire de l'archive -> Map(nom de base en minuscules -> {nom, methode, taille, compresse, local}) ; lève si ce n'est pas une archive ZIP lisible
export function lireZip(fichier) {
  const fd = fs.openSync(fichier, 'r');
  try {
    const total = fs.fstatSync(fd).size, n = Math.min(total, 65557), fin = lire(fd, total - n, n);
    let e = -1;
    for (let i = fin.length - 22; i >= 0; i--) if (fin.readUInt32LE(i) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error('archive illisible');
    let nb = fin.readUInt16LE(e + 10), taille = fin.readUInt32LE(e + 12), debut = fin.readUInt32LE(e + 16);
    if (nb === 0xffff || taille === 0xffffffff || debut === 0xffffffff) {
      const loc = e - 20;
      if (loc < 0 || fin.readUInt32LE(loc) !== 0x07064b50) throw new Error('archive illisible');
      const z = lire(fd, u64(fin, loc + 8), 56);
      if (z.readUInt32LE(0) !== 0x06064b50) throw new Error('archive illisible');
      nb = u64(z, 32); taille = u64(z, 40); debut = u64(z, 48);
    }
    if (debut + taille > total || nb > 100000) throw new Error('archive illisible');
    const cd = lire(fd, debut, taille), m = new Map();
    let p = 0;
    for (let k = 0; k < nb; k++) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== 0x02014b50) throw new Error('archive illisible');
      const methode = cd.readUInt16LE(p + 10), ln = cd.readUInt16LE(p + 28), lx = cd.readUInt16LE(p + 30), lc = cd.readUInt16LE(p + 32);
      let compresse = cd.readUInt32LE(p + 20), tailleF = cd.readUInt32LE(p + 24), local = cd.readUInt32LE(p + 42);
      const nom = cd.toString('utf8', p + 46, p + 46 + ln);
      if (tailleF === 0xffffffff || compresse === 0xffffffff || local === 0xffffffff) {
        for (let x = p + 46 + ln; x + 4 <= p + 46 + ln + lx;) {
          const id = cd.readUInt16LE(x), l = cd.readUInt16LE(x + 2);
          if (id === 1) {
            let q = x + 4;
            if (tailleF === 0xffffffff) { tailleF = u64(cd, q); q += 8; }
            if (compresse === 0xffffffff) { compresse = u64(cd, q); q += 8; }
            if (local === 0xffffffff) { local = u64(cd, q); q += 8; }
          }
          x += 4 + l;
        }
      }
      const base = nom.split('/').pop().toLowerCase();
      if (base && !nom.endsWith('/') && !m.has(base)) m.set(base, { nom, methode, taille: tailleF, compresse, local });
      p += 46 + ln + lx + lc;
    }
    return m;
  } finally { fs.closeSync(fd); }
}
// Flux décompressé d'un fichier de l'archive (méthode 0 : tel quel ; 8 : deflate) ; plafond de taille décompressée (archive piégée)
export function fluxZip(fichier, entree, plafond = 4 * 1024 ** 3) {
  if (entree.methode !== 0 && entree.methode !== 8) throw new Error('compression non prise en charge');
  if (entree.taille > plafond) throw new Error('fichier trop grand');
  const fd = fs.openSync(fichier, 'r');
  let h;
  try { h = lire(fd, entree.local, 30); } finally { fs.closeSync(fd); }
  if (h.length < 30 || h.readUInt32LE(0) !== 0x04034b50) throw new Error('archive illisible');
  const debut = entree.local + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  const brut = entree.compresse > 0 ? fs.createReadStream(fichier, { start: debut, end: debut + entree.compresse - 1, highWaterMark: 1 << 20 }) : Readable.from([]);
  if (entree.methode === 0) return brut;
  const z = zlib.createInflateRaw({ chunkSize: 1 << 18 });
  let n = 0;
  z.on('data', (c) => { n += c.length; if (n > plafond) z.destroy(new Error('fichier trop grand')); });
  brut.on('error', (e) => z.destroy(e));
  return brut.pipe(z);
}

// ---------- CSV (RFC 4180 : guillemets, guillemets doublés, retour à la ligne dans un champ ; BOM retiré) ----------
export function champs(ligne) {
  if (ligne.indexOf('"') < 0) return ligne.split(',');
  const r = []; let c = '', q = false;
  for (let i = 0; i < ligne.length; i++) {
    const ch = ligne[i];
    if (q) { if (ch === '"') { if (ligne[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { r.push(c); c = ''; }
    else c += ch;
  }
  r.push(c);
  return r;
}
const guillemetsImpairs = (s) => { let n = 0; for (let i = s.indexOf('"'); i >= 0; i = s.indexOf('"', i + 1)) n++; return n % 2 === 1; };
// Lit un flux CSV ; fn(valeurs, colonnes) pour chaque ligne de données (colonnes : Map nom -> index) ; arret(): true pour cesser la lecture
export function lireCsv(flux, fn) {
  return new Promise((res, rej) => {
    const dec = new StringDecoder('utf8');
    let reste = '', attente = '', col = null, fini = false;
    const fin = (e) => { if (fini) return; fini = true; e ? rej(e) : res(); };
    const ligne = (l) => {
      if (l.endsWith('\r')) l = l.slice(0, -1);
      if (attente) { l = attente + '\n' + l; attente = ''; }
      if (guillemetsImpairs(l)) { attente = l; return; }
      if (col === null) {
        col = new Map(champs(l.replace(/^\uFEFF/, '')).map((x, i) => [x.trim().toLowerCase(), i]));
        return;
      }
      if (l === '') return;
      fn(champs(l), col);
    };
    flux.on('data', (b) => {
      if (fini) return;
      try {
        const t = reste + dec.write(b), parts = t.split('\n');
        reste = parts.pop();
        for (const l of parts) ligne(l);
      } catch (e) { flux.destroy(); fin(e); }
    });
    flux.on('end', () => { try { const t = reste + dec.end(); if (t) ligne(t); if (attente) fn(champs(attente), col || new Map()); fin(); } catch (e) { fin(e); } });
    flux.on('error', (e) => fin(e));
  });
}
export const v = (r, col, nom) => { const i = col.get(nom); return i === undefined ? '' : (r[i] || '').trim(); };

// Secondes depuis minuit du jour de service ("25:10:00" -> 90600) ; null si illisible
export function secondes(t) {
  const m = /^(\d{1,3}):([0-5]\d):([0-5]\d)$/.exec(t || '');
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}
export const nomPropre = (s, n) => String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
export const couleur = (s) => (/^[0-9a-fA-F]{6}$/.test(s || '') ? s.toUpperCase() : null);
export function exiger(zip, nom) { const e = zip.get(nom); if (!e) throw new Error('fichier ' + nom + ' absent du réseau'); return e; }

// Lignes (routes.txt) retenues par garde(id) -> {id: {court, long, type, couleur, texte}}
export async function lireLignes(fichier, zip, garde) {
  const lignes = {};
  await lireCsv(fluxZip(fichier, exiger(zip, 'routes.txt')), (r, col) => {
    const id = v(r, col, 'route_id');
    if (!garde(id)) return;
    lignes[id] = { court: nomPropre(v(r, col, 'route_short_name'), 12), long: nomPropre(v(r, col, 'route_long_name'), 80), type: Number(v(r, col, 'route_type')) || 0,
      couleur: couleur(v(r, col, 'route_color')), texte: couleur(v(r, col, 'route_text_color')) };
  });
  return lignes;
}
const JOURS_GTFS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
// Calendriers (calendar.txt et calendar_dates.txt, l'un des deux au moins) des services retenus par garde(id) -> {id: {jours: '1111100', debut, fin, plus: [dates], moins: [dates]}}
export async function lireCalendriers(fichier, zip, garde) {
  const services = {};
  const sv = (id) => services[id] || (services[id] = { jours: '0000000', debut: null, fin: null, plus: [], moins: [] });
  if (zip.has('calendar.txt')) {
    await lireCsv(fluxZip(fichier, zip.get('calendar.txt')), (r, col) => {
      const id = v(r, col, 'service_id');
      if (!garde(id)) return;
      const s = sv(id);
      s.jours = JOURS_GTFS.map((j) => (v(r, col, j) === '1' ? '1' : '0')).join('');
      s.debut = v(r, col, 'start_date') || null; s.fin = v(r, col, 'end_date') || null;
    });
  }
  if (zip.has('calendar_dates.txt')) {
    await lireCsv(fluxZip(fichier, zip.get('calendar_dates.txt')), (r, col) => {
      const id = v(r, col, 'service_id'), d = v(r, col, 'date'), e = v(r, col, 'exception_type');
      if (!garde(id) || !/^\d{8}$/.test(d)) return;
      (e === '1' ? sv(id).plus : e === '2' ? sv(id).moins : []).push(d);
    });
  }
  if (!zip.has('calendar.txt') && !zip.has('calendar_dates.txt')) throw new Error('calendrier absent du réseau');
  return services;
}

// Index d'un réseau installé : {tz, arrets: [{id, nom, lat?, lon?}] (stations, ou arrêts sans station ; position du réseau arrondie à 1e-5°, jamais envoyée hors de cet appareil), lignes: n} ; lève si stops.txt, routes.txt ou agency.txt manquent
export async function indexer(fichier) {
  const zip = lireZip(fichier);
  let tz = null;
  await lireCsv(fluxZip(fichier, exiger(zip, 'agency.txt')), (r, col) => { if (!tz) tz = v(r, col, 'agency_timezone') || null; });
  const arrets = [], vus = new Set();
  await lireCsv(fluxZip(fichier, exiger(zip, 'stops.txt')), (r, col) => {
    const id = v(r, col, 'stop_id'), type = v(r, col, 'location_type') || '0', parent = v(r, col, 'parent_station');
    if (!id || vus.has(id)) return;
    if (type === '1' || (type === '0' && !parent)) {
      vus.add(id);
      if (arrets.length >= ARRETS_MAX) return;
      const a = { id: id.slice(0, 120), nom: nomPropre(v(r, col, 'stop_name'), 80) || id.slice(0, 80) }, lat = Number(v(r, col, 'stop_lat')), lon = Number(v(r, col, 'stop_lon'));
      if (v(r, col, 'stop_lat') && v(r, col, 'stop_lon') && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat || lon)) { a.lat = Math.round(lat * 1e5) / 1e5; a.lon = Math.round(lon * 1e5) / 1e5; }
      arrets.push(a);
    }
  });
  let lignes = 0;
  await lireCsv(fluxZip(fichier, exiger(zip, 'routes.txt')), () => { lignes++; });
  arrets.sort((a, b) => a.nom.localeCompare(b.nom, 'fr'));
  return { tz, arrets, lignes };
}
// Texte de recherche : minuscules, sans accents ni ponctuation
export const plat = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function chercherArrets(arrets, q, max = 20) {
  const m = plat(q);
  if (m.length < 2) return [];
  const mots = m.split(' '), r = [];
  for (const a of arrets) { const p = plat(a.nom); if (mots.every((x) => p.includes(x))) { r.push(a); if (r.length >= max * 4) break; } }
  return r.sort((a, b) => (plat(a.nom).startsWith(m) ? 0 : 1) - (plat(b.nom).startsWith(m) ? 0 : 1)).slice(0, max);
}

// Regroupement (demande du 22/12 : « concaténer les arrêts qui portent le même nom sur la même ligne ») : arrêts de même nom (plat) à moins de rayon mètres
// l'un de l'autre (un quai par sens, sans station parente dans le GTFS) -> une seule entrée {id (premier membre), nom, lat?, lon? (moyenne), ids? (tous les membres, si
// plusieurs)}. La proximité tient lieu de « même ligne » : deux « Gare » de deux communes du réseau restent séparées. Fait à la lecture de l'index (index.json inchangé).
export function regrouper(arrets, rayon = REGROUPEMENT_M) {
  const parNom = new Map(), out = [];
  for (const a of arrets) {
    const k = plat(a.nom), l = parNom.get(k) || [];
    if (!parNom.has(k)) parNom.set(k, l);
    const pos = typeof a.lat === 'number';
    let g = l.find((x) => (pos ? x.pos && distance(x.lat0, x.lon0, a.lat, a.lon) <= rayon : !x.pos));
    if (!g) { g = { pos, lat0: a.lat, lon0: a.lon, membres: [] }; l.push(g); out.push(g); }
    g.membres.push(a);
  }
  return out.map((g) => {
    const m = g.membres, a = { id: m[0].id, nom: m[0].nom };
    if (g.pos) { a.lat = Math.round(m.reduce((s, x) => s + x.lat, 0) / m.length * 1e5) / 1e5; a.lon = Math.round(m.reduce((s, x) => s + x.lon, 0) / m.length * 1e5) / 1e5; }
    if (m.length > 1) a.ids = m.map((x) => x.id);
    return a;
  });
}

// Distance en mètres entre deux positions (haversine, rayon terrestre moyen)
export function distance(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * 6371000 * Math.asin(Math.min(1, Math.sqrt(a)));
}
// Arrêts (avec position) à moins de rayon mètres, du plus proche au plus loin -> [{id, nom, distance (m, arrondie à 10 m)}]
export function proches(arrets, lat, lon, rayon, max = 30) {
  const dl = rayon / 111000, r = [];
  for (const a of arrets) {
    if (typeof a.lat !== 'number' || Math.abs(a.lat - lat) > dl) continue;
    const m = distance(lat, lon, a.lat, a.lon);
    if (m <= rayon) r.push({ id: a.id, nom: a.nom, distance: Math.round(m / 10) * 10 });
  }
  return r.sort((x, y) => x.distance - y.distance).slice(0, max);
}
// Paquet d'un arrêt : départs de la station et de ses quais (pickup_type 1 et terminus exclus) avec leur ligne, direction et service.
// {v: 1, arret: {id, nom}, tz, lignes: {route_id: {court, long, type, couleur, texte}}, services: {service_id: {jours: 'lmmjvsd' en 0/1, debut, fin, plus: [], moins: []}},
//  directions: [texte], departs: [[secondes, route_id, service_id, index de direction, arrivée | null, index dans courses, stop_sequence | null]] triés,
//  courses: [trip_id] (temps réel), quais: [stop_id de l'arrêt et de ses quais]}
// versId (itinéraire, demande du 21/12 : « l'utilisateur saisit un itinéraire, l'application propose les lignes qui permettent d'y arriver ») : seules les courses
// qui passent ensuite par versId (station ou arrêt) sans changer, toutes missions confondues ; chaque départ porte alors l'heure d'arrivée (5e valeur)
// arretId et versId : un identifiant, ou la liste des membres d'un arrêt regroupé (regrouper ; le premier donne le nom)
export async function extraire(fichier, arretIds, avance = () => {}, versIds0 = null) {
  const zip = lireZip(fichier);
  const dep = [].concat(arretIds), arr = versIds0 ? [].concat(versIds0) : null, arretId = dep[0], versId = arr ? arr[0] : null;
  const ids = new Set(dep), noms = new Map(), parents = new Map(), versIds = arr ? new Set(arr) : null, depSet = new Set(dep), arrSet = new Set(arr || []);
  let nomArret = '', tz = null;
  await lireCsv(fluxZip(fichier, exiger(zip, 'agency.txt')), (r, col) => { if (!tz) tz = v(r, col, 'agency_timezone') || null; });
  await lireCsv(fluxZip(fichier, exiger(zip, 'stops.txt')), (r, col) => {
    const id = v(r, col, 'stop_id'), par = v(r, col, 'parent_station');
    noms.set(id, nomPropre(v(r, col, 'stop_name'), 80));
    if (par) parents.set(id, par);
    if (id === arretId) nomArret = noms.get(id);
    if (depSet.has(v(r, col, 'parent_station'))) ids.add(id);
    if (versIds && arrSet.has(v(r, col, 'parent_station'))) versIds.add(id);
  });
  if (!noms.has(arretId)) throw new Error('arrêt introuvable dans ce réseau');
  if (versIds && !noms.has(versId)) throw new Error('arrêt d\'arrivée introuvable dans ce réseau');
  if (versIds && [...versIds].some((x) => ids.has(x))) throw new Error('départ et arrivée dans la même station');
  const arrivees = new Map(); // itinéraire : trip_id -> [[secondes, rang]] à l'arrivée (ordre des lignes de stop_times indifférent)
  // stop_times : départs à l'arrêt, et pour ces courses, le rang le plus grand vu après (terminus de la course, nom de direction de repli)
  const passages = new Map(); // trip_id -> [[secondes, rang]]
  const suite = new Map(); // trip_id -> {rang, stop}
  let lignesLues = 0;
  const st = exiger(zip, 'stop_times.txt');
  await lireCsv(fluxZip(fichier, st), (r, col) => {
    if (++lignesLues % 200000 === 0) avance(lignesLues);
    const trip = v(r, col, 'trip_id'), stop = v(r, col, 'stop_id'), rang = Number(v(r, col, 'stop_sequence'));
    if (ids.has(stop)) {
      const s = secondes(v(r, col, 'departure_time')) ?? secondes(v(r, col, 'arrival_time'));
      if (s !== null && v(r, col, 'pickup_type') !== '1') {
        let l = passages.get(trip);
        if (!l) { l = []; passages.set(trip, l); }
        l.push([s, rang]);
      }
    }
    if (versIds && versIds.has(stop)) {
      const s = secondes(v(r, col, 'arrival_time')) ?? secondes(v(r, col, 'departure_time'));
      if (s !== null && v(r, col, 'drop_off_type') !== '1') { let l = arrivees.get(trip); if (!l) { l = []; arrivees.set(trip, l); } l.push([s, rang]); }
    }
    if (passages.has(trip)) { const x = suite.get(trip); if (!x || rang > x.rang) suite.set(trip, { rang, stop }); }
  });
  avance(lignesLues);
  const courses = new Map(); // trip_id -> {route, service, direction}
  await lireCsv(fluxZip(fichier, exiger(zip, 'trips.txt')), (r, col) => {
    const t = v(r, col, 'trip_id');
    if (!passages.has(t)) return;
    const fin = suite.get(t), tete = nomPropre(v(r, col, 'trip_headsign'), 60) || (fin ? noms.get(fin.stop) || '' : '');
    courses.set(t, { route: v(r, col, 'route_id'), service: v(r, col, 'service_id'), direction: tete });
  });
  const routesVues = new Set(), servicesVus = new Set(), dirs = [], dirIdx = new Map(), departs = [], tripsL = [], tripIdx = new Map();
  for (const [t, l] of passages) {
    const c = courses.get(t), fin = suite.get(t);
    if (!c) continue;
    for (const [s, rang] of l) {
      let arr = null;
      if (versIds) { // première arrivée après ce départ, sur la même course
        for (const [sa, ra] of arrivees.get(t) || []) if (ra > rang && sa >= s && (!arr || ra < arr[1])) arr = [sa, ra];
        if (!arr) continue;
      } else if (fin && rang >= fin.rang) continue; // terminus : arrivée, pas un départ
      let d = dirIdx.get(c.direction);
      if (d === undefined) { d = dirs.length; dirs.push(c.direction); dirIdx.set(c.direction, d); }
      let ci = tripIdx.get(t);
      if (ci === undefined) { ci = tripsL.length; tripsL.push(t); tripIdx.set(t, ci); }
      departs.push([s, c.route, c.service, d, arr ? arr[0] : null, ci, Number.isFinite(rang) ? rang : null]);
      routesVues.add(c.route); servicesVus.add(c.service);
      if (departs.length > DEPARTS_MAX) throw new Error('arrêt trop chargé : choisissez un quai ou une autre station');
    }
  }
  departs.sort((a, b) => a[0] - b[0]);
  const plans = await plansDe(fichier, zip, passages, courses, suite, dirIdx, ids, versIds, noms, parents);
  const lignes = await lireLignes(fichier, zip, (id) => routesVues.has(id));
  const services = await lireCalendriers(fichier, zip, (id) => servicesVus.has(id));
  return { v: 1, arret: { id: arretId, nom: nomArret || arretId, ...(dep.length > 1 ? { ids: dep } : {}) }, ...(versIds ? { vers: { id: versId, nom: noms.get(versId) || versId, ...(arr.length > 1 ? { ids: arr } : {}) } } : {}), tz, lignes, services, directions: dirs, departs, plans, courses: tripsL, quais: [...ids] };
}

// ---------- Prochains départs (pur) ----------
// Date et secondes depuis minuit de « maintenant » dans le fuseau du réseau (Intl) ; fuseau inconnu : heure locale de cet appareil
function horlogeLocale(maintenant, tz) {
  let p = null;
  if (tz) {
    try {
      const f = new Intl.DateTimeFormat('en-GB', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
      p = Object.fromEntries(f.formatToParts(maintenant).map((x) => [x.type, x.value]));
    } catch (e) { p = null; }
  }
  const d = maintenant, z = (n) => String(n).padStart(2, '0');
  if (!p) p = { year: String(d.getFullYear()), month: z(d.getMonth() + 1), day: z(d.getDate()), hour: z(d.getHours()), minute: z(d.getMinutes()), second: z(d.getSeconds()) };
  return { jour: p.year + p.month + p.day, s: Number(p.hour) * 3600 + Number(p.minute) * 60 + Number(p.second) };
}
// Jour (AAAAMMJJ) décalé de n jours ; jour de la semaine (0 = lundi)
function decaler(jour, n) {
  const d = new Date(Date.UTC(+jour.slice(0, 4), +jour.slice(4, 6) - 1, +jour.slice(6, 8) + n));
  return d.getUTCFullYear() + String(d.getUTCMonth() + 1).padStart(2, '0') + String(d.getUTCDate()).padStart(2, '0');
}
const semaine = (jour) => (new Date(Date.UTC(+jour.slice(0, 4), +jour.slice(4, 6) - 1, +jour.slice(6, 8))).getUTCDay() + 6) % 7;
export function actif(s, jour) {
  if (!s) return false;
  if (s.moins.includes(jour)) return false;
  if (s.plus.includes(jour)) return true;
  return s.jours[semaine(jour)] === '1' && (!s.debut || jour >= s.debut) && (!s.fin || jour <= s.fin);
}
function premier(departs, s) { let a = 0, b = departs.length; while (a < b) { const m = (a + b) >> 1; if (departs[m][0] < s) a = m + 1; else b = m; } return a; }
// Prochains départs du paquet après « maintenant » (horizon 24 h) ; filtre {lignes?: [route_id], directions?: [texte]} ;
// tr (temps réel, transports-tr.mjs : {courses} GTFS-RT ou {passages} PRIM) : retard, suppression ; départ prévu jusqu'à RETARD_MAX plus tôt gardé s'il part encore, ordre des heures réelles
// -> [{ligne, route, direction, heure 'HH:MM' (réelle), dans (min), theorique, prevue? 'HH:MM' (si différente), retard? (min), supprime?, arrivee?, duree?}]
export const RETARD_MAX = 3600;
export function prochains(paquet, maintenant, filtre = {}, n = PROCHAINS, tr = null) {
  const { jour, s } = horlogeLocale(maintenant, paquet.tz), r = [], unix = Math.floor(maintenant.getTime() / 1000);
  const fl = filtre.lignes && filtre.lignes.length ? new Set(filtre.lignes) : null, fd = filtre.directions && filtre.directions.length ? new Set(filtre.directions) : null;
  const avant = tr ? RETARD_MAX : 0, quais = new Set(paquet.quais || [paquet.arret.id]), pris = new Set();
  for (const dec of [-1, 0, 1]) { // service de la veille (heures après 24:00), du jour, du lendemain
    const j = decaler(jour, dec), base = dec * 86400, de = s - base - avant, a = s - base + HORIZON;
    for (let i = premier(paquet.departs, de); i < paquet.departs.length && paquet.departs[i][0] <= a; i++) {
      const [sec, route, service, d] = paquet.departs[i];
      if (fl && !fl.has(route)) continue;
      if (fd && !fd.has(paquet.directions[d])) continue;
      if (!actif(paquet.services[service], j)) continue;
      const x = paquet.departs[i], t = sec + base, trip = x[5] == null || !paquet.courses ? null : paquet.courses[x[5]];
      let rt = null;
      if (tr && tr.courses && trip) { const c = tr.courses.get(trip); if (c && (c.date ? c.date === j : t - s < 12 * 3600)) rt = retardDe(c, x[6] == null ? null : x[6], quais, unix + (t - s)); }
      else if (tr && tr.passages) rt = retardPrim(tr, route, unix + (t - s), pris); // PRIM (Île-de-France) : rapprochement par ligne et heure prévue
      const reel = rt && rt.retard !== undefined ? t + rt.retard : t;
      if (reel < s || (!rt && t < s)) continue;
      r.push({ t, reel, route, d, arr: x[4] == null ? null : x[4] + base, rt });
    }
  }
  r.sort((x, y) => x.reel - y.reel);
  const z = (k) => String(k).padStart(2, '0'), hhmm = (t) => { const m = ((t % 86400) + 86400) % 86400; return z(Math.floor(m / 3600)) + ':' + z(Math.floor((m % 3600) / 60)); };
  return r.slice(0, n).map((x) => {
    const heure = hhmm(x.reel), prevue = hhmm(x.t), retard = x.rt && x.rt.retard !== undefined ? Math.round(x.rt.retard / 60) : null;
    return { ligne: paquet.lignes[x.route] || { court: '', long: '', type: 0, couleur: null, texte: null }, route: x.route, direction: paquet.directions[x.d] || '', plan: x.route + '|' + x.d,
      heure, dans: Math.max(0, Math.floor((x.reel - s) / 60)), theorique: !x.rt,
      ...(x.rt && x.rt.supprime ? { supprime: true } : {}), ...(retard !== null ? { retard } : {}), ...(heure !== prevue ? { prevue } : {}),
      ...(x.arr === null ? {} : { arrivee: hhmm(x.arr + (x.rt && x.rt.retard !== undefined ? x.rt.retard : 0)), duree: Math.round((x.arr - x.t) / 60) }) };
  });
}
// Plan de ligne (demande du 22/12 : « une liste qui affiche le plan de la ligne sélectionnée, dans le sens sélectionné ») : pour chaque ligne et direction
// (clé « route|index de direction », comme le champ plan des départs), la course la plus complète (plus grand stop_sequence vu) relue dans stop_times :
// {arrets: [[id de l'arrêt (station parente si quai), nom, secondes depuis l'arrêt suivi]], ici (index de l'arrêt suivi), arr? (index de l'arrivée)}.
// Second passage sur stop_times (quelques secondes) ; PLANS_MAX plans, PLAN_ARRETS_MAX arrêts chacun.
async function plansDe(fichier, zip, passages, courses, suite, dirIdx, ids, versIds, noms, parents) {
  const choix = new Map(); // clé -> {trip, rang}
  for (const t of passages.keys()) {
    const c = courses.get(t), fin = suite.get(t);
    if (!c || !fin || !dirIdx.has(c.direction)) continue;
    const k = c.route + '|' + dirIdx.get(c.direction), x = choix.get(k);
    if (!x || fin.rang > x.rang) choix.set(k, { trip: t, rang: fin.rang });
  }
  const voulus = new Map(), lignes = new Map();
  for (const [k, x] of choix) { if (voulus.size >= PLANS_MAX) break; voulus.set(x.trip, k); lignes.set(x.trip, []); }
  if (!voulus.size) return {};
  await lireCsv(fluxZip(fichier, exiger(zip, 'stop_times.txt')), (r, col) => {
    const l = lignes.get(v(r, col, 'trip_id'));
    if (!l || l.length >= PLAN_ARRETS_MAX * 2) return;
    const sec = secondes(v(r, col, 'departure_time')) ?? secondes(v(r, col, 'arrival_time'));
    l.push([Number(v(r, col, 'stop_sequence')), v(r, col, 'stop_id'), sec]);
  });
  const plans = {};
  for (const [t, k] of voulus) {
    const l = lignes.get(t).sort((a, b) => a[0] - b[0]).slice(0, PLAN_ARRETS_MAX), ici = l.findIndex((x) => ids.has(x[1]));
    if (ici < 0) continue;
    const base = l[ici][2], plan = { arrets: l.map(([, stop, sec]) => { const h = parents.get(stop) || stop; return [h, noms.get(h) || noms.get(stop) || h, sec === null || base === null ? null : sec - base]; }), ici };
    if (versIds) { const a = l.findIndex((x, i) => i > ici && versIds.has(x[1])); if (a > 0) plan.arr = a; }
    plans[k] = plan;
  }
  return plans;
}
// Lignes et directions servies par le paquet (choix du filtre dans le réglage)
export function lignesDuPaquet(p) {
  const m = new Map();
  for (const [, route, , d] of p.departs) { let x = m.get(route); if (!x) { x = new Set(); m.set(route, x); } x.add(p.directions[d]); }
  return [...m].map(([route, ds]) => ({ route, ligne: p.lignes[route] || null, directions: [...ds].sort() })).sort((a, b) => String((a.ligne || {}).court).localeCompare(String((b.ligne || {}).court), 'fr', { numeric: true }));
}
// FIN
