// @zone transports | Horaires compacts d'un réseau (étape transports-compact, demande du 23/12 : « accélérer l'accès aux données : un index optimisé, un format plus efficace en gardant uniquement l'essentiel »).
// preparer : une seule lecture de stop_times.txt à l'installation du réseau ; les courses sont rangées par parcours (ligne, direction, suite d'arrêts avec leurs interdictions
// de montée et de descente), leurs horaires à la minute dans horaires.bin (Uint16 petit-boutiste, une ligne par course, 0xFFFF = heure inconnue), le reste dans horaires.json
// (arrêts, lignes, directions, parcours) et services.json (calendriers). extraireCompact rend le même paquet que extraire de transports-gtfs.mjs (départs, itinéraire, plans)
// en ne lisant que les parcours qui passent par l'arrêt : moins d'une seconde au lieu d'une relecture complète. Horaires à la minute (secondes ignorées) ; l'arrivée d'un
// itinéraire est l'heure de passage (départ, sinon arrivée) à l'arrêt d'arrivée. stop_times non rangé par course : refusé (NON_RANGE), l'appelant garde la lecture complète.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { ecrireAtomique, ecrireAtomiqueFlux } from '../core/outils.mjs';
import { lireZip, fluxZip, lireCsv, v, secondes, nomPropre, couleur, exiger, DEPARTS_MAX, PLANS_MAX, PLAN_ARRETS_MAX } from './transports-gtfs.mjs';

export const NON_RANGE = 'horaires non rangés par course';
const INCONNU = 0xffff;
export const FICHIERS = ['horaires.json', 'services.json', 'horaires.bin', 'courses.txt'];
export const prepare = (dir) => FICHIERS.every((f) => fs.existsSync(path.join(dir, f)));

// Préparation : écrit horaires.json, services.json, horaires.bin dans dir (écritures durables ; horaires.json en dernier : jamais de format à moitié écrit) ; avance(lignes lues)
export async function preparer(fichier, dir, avance = () => {}) {
  const zip = lireZip(fichier);
  let tz = null;
  await lireCsv(fluxZip(fichier, exiger(zip, 'agency.txt')), (r, col) => { if (!tz) tz = v(r, col, 'agency_timezone') || null; });
  // Arrêts : identifiant, nom, station parente
  const stopIdx = new Map(), ids = [], noms = [], parentsId = [];
  await lireCsv(fluxZip(fichier, exiger(zip, 'stops.txt')), (r, col) => {
    const id = v(r, col, 'stop_id');
    if (!id || stopIdx.has(id)) return;
    stopIdx.set(id, ids.length); ids.push(id); noms.push(nomPropre(v(r, col, 'stop_name'), 80)); parentsId.push(v(r, col, 'parent_station'));
  });
  const parents = parentsId.map((p) => (p && stopIdx.has(p) ? stopIdx.get(p) : -1));
  // Lignes
  const lignes = {};
  await lireCsv(fluxZip(fichier, exiger(zip, 'routes.txt')), (r, col) => {
    const id = v(r, col, 'route_id');
    if (!id) return;
    lignes[id] = { court: nomPropre(v(r, col, 'route_short_name'), 12), long: nomPropre(v(r, col, 'route_long_name'), 80), type: Number(v(r, col, 'route_type')) || 0,
      couleur: couleur(v(r, col, 'route_color')), texte: couleur(v(r, col, 'route_text_color')) };
  });
  // Courses : tableaux parallèles (ligne, service, girouette), dictionnaires pour les textes
  const dico = () => { const m = new Map(), l = []; return { l, i: (s) => { let k = m.get(s); if (k === undefined) { k = l.length; l.push(s); m.set(s, k); } return k; } }; };
  const routes = dico(), svc = dico(), tetes = dico(), dirs = dico();
  const tripIdx = new Map(), tRoute = [], tSvc = [], tTete = [], tIds = [];
  await lireCsv(fluxZip(fichier, exiger(zip, 'trips.txt')), (r, col) => {
    const t = v(r, col, 'trip_id');
    if (!t || tripIdx.has(t)) return;
    tripIdx.set(t, tRoute.length); tIds.push(t); tRoute.push(routes.i(v(r, col, 'route_id'))); tSvc.push(svc.i(v(r, col, 'service_id'))); tTete.push(tetes.i(nomPropre(v(r, col, 'trip_headsign'), 60)));
  });
  // Calendriers (tous les services : le paquet n'en garde que ceux de l'arrêt)
  const services = {};
  const sv = (id) => services[id] || (services[id] = { jours: '0000000', debut: null, fin: null, plus: [], moins: [] });
  if (zip.has('calendar.txt')) {
    await lireCsv(fluxZip(fichier, zip.get('calendar.txt')), (r, col) => {
      const s = sv(v(r, col, 'service_id'));
      s.jours = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((j) => (v(r, col, j) === '1' ? '1' : '0')).join('');
      s.debut = v(r, col, 'start_date') || null; s.fin = v(r, col, 'end_date') || null;
    });
  }
  if (zip.has('calendar_dates.txt')) {
    await lireCsv(fluxZip(fichier, zip.get('calendar_dates.txt')), (r, col) => {
      const d = v(r, col, 'date'), e = v(r, col, 'exception_type');
      if (!/^\d{8}$/.test(d)) return;
      (e === '1' ? sv(v(r, col, 'service_id')).plus : e === '2' ? sv(v(r, col, 'service_id')).moins : []).push(d);
    });
  }
  if (!zip.has('calendar.txt') && !zip.has('calendar_dates.txt')) throw new Error('calendrier absent du réseau');
  // stop_times : une course à la fois (lignes rangées par course, comme le produisent les réseaux) ; parcours = ligne + direction + codes (arrêt × 4 + montée interdite + 2 × descente interdite)
  let temps = new Uint16Array(1 << 20), nTemps = 0;
  const pousser = (x) => { if (nTemps === temps.length) { const t2 = new Uint16Array(temps.length * 2); t2.set(temps); temps = t2; } temps[nTemps++] = x; };
  const parcours = [], parCle = new Map(), finie = new Uint8Array(tRoute.length);
  let cour = -1, rangs = [];
  const vider = () => {
    if (cour < 0 || !rangs.length) { rangs = []; return; }
    finie[cour] = 1;
    rangs.sort((a, b) => a[0] - b[0]);
    const codes = rangs.map((x) => x[1] * 4 + x[3] + x[4] * 2), der = rangs[rangs.length - 1][1];
    const dir = dirs.i(tetes.l[tTete[cour]] || noms[der] || '');
    const seqs = rangs.map((x) => (Number.isFinite(x[0]) ? x[0] : null));
    const cle = tRoute[cour] + '|' + dir + '|' + codes.join(',') + '|' + seqs.join(',');
    let p = parCle.get(cle);
    if (p === undefined) { p = parcours.length; parcours.push({ r: tRoute[cour], h: dir, c: codes, q: seqs, o: [], sv: [], t: [] }); parCle.set(cle, p); }
    parcours[p].o.push(nTemps); parcours[p].sv.push(tSvc[cour]); parcours[p].t.push(cour);
    for (const x of rangs) pousser(x[2] === null ? INCONNU : Math.min(INCONNU - 1, Math.floor(x[2] / 60)));
    rangs = [];
  };
  let lues = 0;
  await lireCsv(fluxZip(fichier, exiger(zip, 'stop_times.txt')), (r, col) => {
    if (++lues % 200000 === 0) avance(lues);
    const t = tripIdx.get(v(r, col, 'trip_id')), s = stopIdx.get(v(r, col, 'stop_id'));
    if (t === undefined || s === undefined) return;
    if (t !== cour) { vider(); if (finie[t]) throw new Error(NON_RANGE); cour = t; }
    const sec = secondes(v(r, col, 'departure_time')) ?? secondes(v(r, col, 'arrival_time'));
    rangs.push([Number(v(r, col, 'stop_sequence')), s, sec, v(r, col, 'pickup_type') === '1' ? 1 : 0, v(r, col, 'drop_off_type') === '1' ? 1 : 0]);
  });
  vider();
  avance(lues);
  // horaires.bin : parcours à la suite, courses dans l'ordre de lecture ; écritures durables de core/outils.mjs, horaires.json en dernier (il dit que le format est complet)
  // courses.txt (temps réel) : identifiants des courses de chaque parcours, un par ligne, dans l'ordre de horaires.bin
  const meta = [];
  let pos = 0, cpos = 0;
  function* blocs() {
    for (const p of parcours) {
      const n = p.c.length, b = Buffer.alloc(p.o.length * n * 2);
      p.o.forEach((o, k) => { for (let i = 0; i < n; i++) b.writeUInt16LE(temps[o + i], (k * n + i) * 2); });
      const clen = Buffer.byteLength(p.t.map((t) => tIds[t].replace(/[\r\n]/g, ' ') + '\n').join(''));
      meta.push([p.r, p.h, pos, p.o.length, p.c, p.sv, p.q, cpos, clen]);
      pos += b.length; cpos += clen;
      if (b.length) yield b;
    }
  }
  function* idsCourses() { for (const p of parcours) { const t = p.t.map((x) => tIds[x].replace(/[\r\n]/g, ' ') + '\n').join(''); if (t) yield Buffer.from(t); } }
  await ecrireAtomiqueFlux(path.join(dir, 'horaires.bin'), Readable.from(blocs()), 0o600);
  await ecrireAtomiqueFlux(path.join(dir, 'courses.txt'), Readable.from(idsCourses()), 0o600);
  ecrireAtomique(path.join(dir, 'services.json'), JSON.stringify(services), 0o600);
  ecrireAtomique(path.join(dir, 'horaires.json'), JSON.stringify({ v: 2, tz, arrets: { ids, noms, parents }, lignes, routes: routes.l, services: svc.l, dirs: dirs.l, parcours: meta }), 0o600);
  return { parcours: parcours.length, courses: parcours.reduce((s, p) => s + p.o.length, 0), octets: pos };
}

// Lecture du format (gardé en mémoire par dossier, relu si horaires.json change) : index arrêt -> parcours calculé au chargement
const caches = new Map();
function charger(dir) {
  const f = path.join(dir, 'horaires.json'), st = fs.statSync(f), k = st.mtimeMs + ':' + st.size, c = caches.get(dir);
  if (c && c.k === k) return c;
  const m = JSON.parse(fs.readFileSync(f, 'utf8'));
  if (!m || m.v !== 2 || !Array.isArray(m.parcours)) throw new Error('horaires préparés illisibles');
  const parArret = new Map(), idx = new Map(m.arrets.ids.map((id, i) => [id, i])), enfants = new Map();
  m.parcours.forEach((p, n) => { for (const code of new Set(p[4].map((x) => Math.floor(x / 4)))) { let l = parArret.get(code); if (!l) { l = []; parArret.set(code, l); } l.push(n); } });
  m.arrets.parents.forEach((p, i) => { if (p >= 0) { let l = enfants.get(p); if (!l) { l = []; enfants.set(p, l); } l.push(i); } });
  const x = { k, m, parArret, idx, enfants };
  caches.set(dir, x);
  return x;
}

// Même paquet que extraire(fichier, arretIds, avance, versIds) de transports-gtfs.mjs
export function extraireCompact(dir, arretIds, versIds0 = null) {
  const { m, parArret, idx, enfants } = charger(dir);
  const dep = [].concat(arretIds), arr = versIds0 ? [].concat(versIds0) : null;
  const ens = (l) => { const s = new Set(); for (const id of l) { const i = idx.get(id); if (i === undefined) continue; s.add(i); for (const e of enfants.get(i) || []) s.add(e); } return s; };
  if (!idx.has(dep[0])) throw new Error('arrêt introuvable dans ce réseau');
  if (arr && !idx.has(arr[0])) throw new Error('arrêt d\'arrivée introuvable dans ce réseau');
  const D = ens(dep), V = arr ? ens(arr) : null;
  if (V && [...V].some((x) => D.has(x))) throw new Error('départ et arrivée dans la même station');
  const cand = new Set();
  for (const s of D) for (const p of parArret.get(s) || []) cand.add(p);
  const fd = fs.openSync(path.join(dir, 'horaires.bin'), 'r'), fc = fs.openSync(path.join(dir, 'courses.txt'), 'r');
  const dirs = [], dirIdx = new Map(), departs = [], routesVues = new Set(), servicesVus = new Set(), choix = new Map(), tripsL = [];
  try {
    for (const n of [...cand].sort((a, b) => a - b)) {
      const [r, h, o, nb, codes, sv, seqs, cpos, clen] = m.parcours[n], len = codes.length, route = m.routes[r], texte = m.dirs[h];
      const iD = [], iV = [];
      codes.forEach((c, i) => { const s = Math.floor(c / 4); if (D.has(s) && !(c & 1)) iD.push(i); if (V && V.has(s) && !(c & 2)) iV.push(i); });
      if (!iD.length) continue;
      const b = Buffer.alloc(nb * len * 2);
      fs.readSync(fd, b, 0, b.length, o);
      const cb = Buffer.alloc(clen); fs.readSync(fc, cb, 0, clen, cpos);
      const ids = cb.toString('utf8').split('\n'), base0 = tripsL.length;
      for (let k = 0; k < nb; k++) tripsL.push(ids[k] || '');
      let d = dirIdx.get(texte), produit = false;
      for (let k = 0; k < nb; k++) {
        const base = k * len, service = m.services[sv[k]];
        for (const i of iD) {
          const t = b.readUInt16LE((base + i) * 2);
          if (t === INCONNU) continue;
          let a = null;
          if (V) { for (const j of iV) { if (j <= i) continue; const ta = b.readUInt16LE((base + j) * 2); if (ta !== INCONNU && ta >= t) { a = ta; break; } } if (a === null) continue; }
          else if (i === len - 1) continue; // terminus : arrivée, pas un départ
          if (d === undefined) { d = dirs.length; dirs.push(texte); dirIdx.set(texte, d); }
          departs.push([t * 60, route, service, d, a === null ? null : a * 60, base0 + k, seqs[i] === undefined ? null : seqs[i]]);
          routesVues.add(route); servicesVus.add(service); produit = true;
          if (departs.length > DEPARTS_MAX) throw new Error('arrêt trop chargé : choisissez un quai ou une autre station');
        }
      }
      if (produit) { const ck = route + '|' + d, x = choix.get(ck); if (!x || len > x.len) choix.set(ck, { n, len, b }); }
    }
  } finally { fs.closeSync(fd); fs.closeSync(fc); }
  departs.sort((a, b) => a[0] - b[0]);
  // courses : seulement celles des départs gardés (indices renumérotés)
  const garde = new Map(), courses = [];
  for (const x of departs) { let i = garde.get(x[5]); if (i === undefined) { i = courses.length; courses.push(tripsL[x[5]]); garde.set(x[5], i); } x[5] = i; }
  // Plans : le parcours le plus long de chaque ligne et direction, horaires de sa première course
  const plans = {};
  for (const [ck, x] of [...choix].slice(0, PLANS_MAX)) {
    const codes = m.parcours[x.n][4].slice(0, PLAN_ARRETS_MAX), ici = codes.findIndex((c) => D.has(Math.floor(c / 4)));
    if (ici < 0) continue;
    const tps = codes.map((c, i) => { const t = x.b.readUInt16LE(i * 2); return t === INCONNU ? null : t; });
    const plan = { arrets: codes.map((c, i) => { const s = Math.floor(c / 4), p = m.arrets.parents[s], hId = p >= 0 ? p : s; return [m.arrets.ids[hId], m.arrets.noms[hId] || m.arrets.noms[s] || m.arrets.ids[hId], tps[i] === null || tps[ici] === null ? null : (tps[i] - tps[ici]) * 60]; }), ici };
    if (V) { const a = codes.findIndex((c, i) => i > ici && V.has(Math.floor(c / 4))); if (a > 0) plan.arr = a; }
    plans[ck] = plan;
  }
  const lignes = {};
  for (const id of routesVues) if (m.lignes[id]) lignes[id] = m.lignes[id];
  const tous = JSON.parse(fs.readFileSync(path.join(dir, 'services.json'), 'utf8')), services = {};
  for (const id of servicesVus) services[id] = tous[id] || { jours: '0000000', debut: null, fin: null, plus: [], moins: [] };
  const nom = (id) => m.arrets.noms[idx.get(id)] || id;
  return { v: 1, arret: { id: dep[0], nom: nom(dep[0]), ...(dep.length > 1 ? { ids: dep } : {}) }, ...(arr ? { vers: { id: arr[0], nom: nom(arr[0]), ...(arr.length > 1 ? { ids: arr } : {}) } } : {}),
    tz: m.tz, lignes, services, directions: dirs, departs, plans, courses, quais: [...D].map((i) => m.arrets.ids[i]) };
}
// FIN
