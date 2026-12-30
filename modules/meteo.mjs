// @zone meteo | Météo (étape meteo-source, demande du 16/12 : « widget connecté qui transmet la météo », stations locales en plus de l'API externe ; règle « Météo » de .claude/rules/meteo.md).
// Deux sources : stations locales (équipements déjà servis par les hubs et protocoles, choisis par l'utilisateur : capteur extérieur, station météo ; capacités temperature, humidite,
// pression, lux du référentiel) et Internet (service Open-Meteo, meteo-internet.mjs, désactivé par défaut). Fusion : une mesure d'une station l'emporte (la première station qui a la
// valeur), le reste et les prévisions viennent d'Internet. meteo() est la lecture commune (widget, future automatisation) ; aucune commande, aucune écriture vers un service.
// Routes : GET /api/meteo (Usage : jamais de position), GET et POST /api/meteo/reglage (Admin : position arrondie, stations). donnees/meteo.json (600) :
// {v: 1, internet: {actif, lat, lon}, stations: [ids d'équipements], lieux?: [{id, nom, lat, lon}], change_le} ; absent = rien d'actif ; illisible : rien d'actif, jamais réécrit, 409.
// Lieux (étape meteo-lieux, demande du 17/12 : « plusieurs widgets météo, un par position / ville souhaitée ») : 24 au plus (étape meteo-villes : POST /api/meteo/lieu depuis un widget), Internet seul (sans stations), trouvés par nom
// (POST /api/meteo/villes, Admin) ; GET /api/meteo/lieu/:id (Usage : nom, jamais la position) ; une version précédente les perd si elle réécrit le fichier, sans autre perte.
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { lireStrict, ecrireSecret, log, DONNEES } from '../core/outils.mjs';
import { equipements } from '../core/appareils.mjs';
import crypto from 'node:crypto';
import { requete, chercher, nomRecherche, arrondi, latValide, lonValide, ATTRIBUTION, ATTRIBUTION_VILLES } from './meteo-internet.mjs';

export const FICHIER = 'meteo.json', MAX_STATIONS = 4, MAX_LIEUX = 24, NOM_LIEU = 40, FRAIS = 15 * 60000, REPRISE = 5 * 60000, ATTENTE_PREMIERE = 8000;
const MESURES = ['temperature', 'humidite', 'pression', 'lux'];
const ID_EQ = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
const ID_LIEU = /^l[a-z0-9]{3,11}$/;
const vide = () => ({ internet: { actif: false, lat: null, lon: null }, stations: [], lieux: [], favoris: [] });
// Étape meteo-favoris (demande du 18/12 : « villes enregistrées en favori (3 max) » sur la carte de l'accueil) : 'maison' ou identifiant d'un lieu réglé, dans l'ordre
const MAX_FAVORIS = 3;
const lireFavoris = (f, lieux) => [...new Set((Array.isArray(f) ? f : []).filter((x) => x === 'maison' || (typeof x === 'string' && lieux.some((l) => l.id === x))))].slice(0, MAX_FAVORIS);
export const nouvelId = () => 'l' + crypto.randomBytes(4).toString('hex');
const nomLieu = (x) => (typeof x === 'string' ? x.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim() : '');
// Lieux lus : invalides oubliés (jamais d'erreur), doublons écartés, 6 au plus
function lireLieux(l) {
  const vus = new Set(), r = [];
  for (const x of Array.isArray(l) ? l : []) {
    const nom = x && nomLieu(x.nom);
    if (!x || !ID_LIEU.test(x.id) || vus.has(x.id) || !nom || nom.length > NOM_LIEU || !latValide(x.lat) || !lonValide(x.lon)) continue;
    vus.add(x.id); r.push({ id: x.id, nom, lat: arrondi(x.lat), lon: arrondi(x.lon) });
  }
  return r.slice(0, MAX_LIEUX);
}

// Lecture stricte -> {internet, stations, lisible}
export function lireReglage() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { ...vide(), lisible: true };
  const v = r.valeur, i = v && v.internet;
  if (r.etat !== 'ok' || !v || v.v !== 1 || !i || typeof i !== 'object' || !Array.isArray(v.stations)) return { ...vide(), lisible: false };
  const lat = latValide(i.lat) ? arrondi(i.lat) : null, lon = lonValide(i.lon) ? arrondi(i.lon) : null;
  return { internet: { actif: i.actif === true && lat !== null && lon !== null, lat, lon }, stations: v.stations.filter((x) => typeof x === 'string' && ID_EQ.test(x)).slice(0, MAX_STATIONS), lieux: lireLieux(v.lieux), favoris: lireFavoris(v.favoris, lireLieux(v.lieux)), lisible: true };
}
// Corps de POST /api/meteo/reglage {internet?: {actif?, lat?, lon?}, stations?: [ids], lieux?: [{id?, nom, lat, lon}] (liste entière ; sans id : nouveau lieu)} -> réglage complet
// (ce qui n'est pas envoyé est gardé) ; 400 sinon. Pur (nouvel identifiant : id()).
export function valider(b, r, id = nouvelId) {
  if (!b || typeof b !== 'object' || (b.internet === undefined && b.stations === undefined && b.lieux === undefined && b.favoris === undefined)) throw new HttpError(400, 'Réglage attendu.');
  const n = { internet: { ...r.internet }, stations: r.stations.slice(), lieux: (r.lieux || []).map((x) => ({ ...x })), favoris: (r.favoris || []).slice() };
  if (b.internet !== undefined) {
    const i = b.internet;
    if (!i || typeof i !== 'object' || Object.keys(i).some((k) => !['actif', 'lat', 'lon'].includes(k))) throw new HttpError(400, 'Réglage attendu.');
    if (i.lat !== undefined) { if (i.lat !== null && !latValide(i.lat)) throw new HttpError(400, 'Latitude invalide : de -90 à 90.'); n.internet.lat = i.lat === null ? null : arrondi(i.lat); }
    if (i.lon !== undefined) { if (i.lon !== null && !lonValide(i.lon)) throw new HttpError(400, 'Longitude invalide : de -180 à 180.'); n.internet.lon = i.lon === null ? null : arrondi(i.lon); }
    if (i.actif !== undefined) { if (typeof i.actif !== 'boolean') throw new HttpError(400, 'Réglage attendu.'); n.internet.actif = i.actif; }
    if (n.internet.actif && (n.internet.lat === null || n.internet.lon === null)) throw new HttpError(400, 'Position attendue : latitude et longitude.');
  }
  if (b.stations !== undefined) {
    if (!Array.isArray(b.stations) || b.stations.some((x) => typeof x !== 'string' || !ID_EQ.test(x))) throw new HttpError(400, 'Stations invalides.');
    const s = [...new Set(b.stations)];
    if (s.length > MAX_STATIONS) throw new HttpError(400, MAX_STATIONS + ' stations au plus.');
    n.stations = s;
  }
  if (b.lieux !== undefined) {
    if (!Array.isArray(b.lieux)) throw new HttpError(400, 'Lieux invalides.');
    if (b.lieux.length > MAX_LIEUX) throw new HttpError(400, MAX_LIEUX + ' lieux au plus.');
    const vus = new Set();
    n.lieux = b.lieux.map((x) => {
      if (!x || typeof x !== 'object' || Object.keys(x).some((k) => !['id', 'nom', 'lat', 'lon'].includes(k))) throw new HttpError(400, 'Lieux invalides.');
      const nom = nomLieu(x.nom);
      if (!nom || nom.length > NOM_LIEU) throw new HttpError(400, 'Nom de lieu attendu (' + NOM_LIEU + ' caractères au plus).');
      if (!latValide(x.lat)) throw new HttpError(400, 'Latitude invalide : de -90 à 90.');
      if (!lonValide(x.lon)) throw new HttpError(400, 'Longitude invalide : de -180 à 180.');
      if (x.id !== undefined && (typeof x.id !== 'string' || !ID_LIEU.test(x.id) || vus.has(x.id))) throw new HttpError(400, 'Lieux invalides.');
      let i = x.id;
      if (i === undefined) do { i = id(); } while (vus.has(i));
      vus.add(i);
      return { id: i, nom, lat: arrondi(x.lat), lon: arrondi(x.lon) };
    });
  }
  // Favoris de l'accueil : 'maison' ou lieu réglé (après les lieux envoyés) ; un lieu retiré quitte les favoris
  if (b.favoris !== undefined) {
    if (!Array.isArray(b.favoris) || b.favoris.some((x) => x !== 'maison' && !(typeof x === 'string' && n.lieux.some((l) => l.id === x)))) throw new HttpError(400, 'Favoris invalides.');
    const f = [...new Set(b.favoris)];
    if (f.length > MAX_FAVORIS) throw new HttpError(400, MAX_FAVORIS + ' favoris au plus : retirez-en un.');
    n.favoris = f;
  } else n.favoris = n.favoris.filter((x) => x === 'maison' || n.lieux.some((l) => l.id === x));
  return n;
}
// Valeur numérique d'une mesure d'un équipement (première capacité de lecture qui en porte une ; °F converti en °C), ou null
export function mesure(e, cap) {
  for (const c of (e && Array.isArray(e.capacites) ? e.capacites : [])) {
    if (!c || c.cap !== cap || typeof c.valeur !== 'number' || !Number.isFinite(c.valeur)) continue;
    return cap === 'temperature' && /F/.test(String(c.unite || '')) ? Math.round((c.valeur - 32) * 50 / 9) / 10 : c.valeur;
  }
  return null;
}
const nomPiece = (e) => (e && e.piece && typeof e.piece === 'object' ? String(e.piece.name || e.piece.nom || '') : typeof (e && e.piece) === 'string' ? e.piece : '').slice(0, 60);
// Étape meteo-position (demande du 17/12 : « que l'application puisse récupérer la position ») : position d'un hub (équipement de famille hub qui porte la capacité
// privée coordonnees, texte « lat, lon (± n m) » de texteCoordonnees) -> {lat, lon} ou null ; lue sur le serveur seulement, jamais renvoyée telle quelle (arrondie, réglage Admin)
export function positionDe(e) {
  if (!e || e.famille !== 'hub' || !Array.isArray(e.capacites)) return null;
  for (const c of e.capacites) {
    const m = c && c.cap === 'coordonnees' && typeof c.valeur === 'string' ? /^\s*(-?\d{1,3}(?:\.\d+)?),\s*(-?\d{1,3}(?:\.\d+)?)/.exec(c.valeur) : null;
    if (m && latValide(Number(m[1])) && lonValide(Number(m[2]))) return { lat: Number(m[1]), lon: Number(m[2]) };
  }
  return null;
}
// Candidats : équipements qui mesurent au moins la température ou l'humidité
export const candidat = (e) => mesure(e, 'temperature') !== null || mesure(e, 'humidite') !== null || (Array.isArray(e && e.capacites) && e.capacites.some((c) => c && (c.cap === 'temperature' || c.cap === 'humidite')));
// Fusion pure : stations [{nom, joignable, mesures: {cap: valeur}}] (dans l'ordre choisi) puis Internet -> mesures {cap: {valeur, source, station?}}
export function fusionner(stations, net) {
  const actuel = {};
  const poser = (k, v, source, station) => { if (v !== null && v !== undefined && !actuel[k]) actuel[k] = { valeur: v, source, ...(station ? { station } : {}) }; };
  for (const s of stations) if (s.joignable !== false) for (const k of MESURES) poser(k, s.mesures && typeof s.mesures[k] === 'number' ? s.mesures[k] : null, 'station', String(s.nom || '').slice(0, 60));
  const a = (net && net.actuel) || {};
  for (const k of ['temperature', 'humidite', 'pression', 'ressentie', 'vent', 'rafales', 'direction', 'precipitation', 'nuages']) poser(k, a[k] === undefined ? null : a[k], 'internet');
  return actuel;
}

/** @param {{lire?: typeof lireReglage, ecrire?: (o: object) => void, equip?: () => Promise<object[]>, internet?: (lat: number, lon: number) => Promise<object>, horloge?: () => number}} [d] */
export function creerMeteo(d = {}) {
  const lire0 = d.lire || lireReglage, lire = () => { const r = lire0(); return { ...r, lieux: r.lieux || [], favoris: r.favoris || [] }; }, horloge = d.horloge || Date.now, net = d.internet || requete;
  const ecrire = d.ecrire || ((o) => ecrireSecret(path.join(DONNEES, FICHIER), JSON.stringify(o)));
  const equip = d.equip || (async () => (await equipements(false, true)).equipements);
  const chercherV = d.chercher || chercher;
  // Cache par position (lieu principal et lieux) ; les positions qui ne sont plus réglées sont oubliées
  const caches = new Map();
  function entree(lat, lon, r) {
    const garder = new Set([r.internet.lat + ',' + r.internet.lon, ...r.lieux.map((x) => x.lat + ',' + x.lon)]);
    for (const k of caches.keys()) if (!garder.has(k)) caches.delete(k);
    const cle = lat + ',' + lon;
    if (!caches.has(cle)) caches.set(cle, { cle, donnees: null, maj_le: 0, erreur: '', essai_le: 0, vol: null });
    return caches.get(cle);
  }
  function actualiser(c, lat, lon) {
    const t = horloge();
    if (c.vol) return c.vol;
    if ((c.donnees && t - c.maj_le < FRAIS) || (c.erreur && t - c.essai_le < REPRISE)) return Promise.resolve();
    c.essai_le = t;
    c.vol = Promise.resolve().then(() => net(lat, lon)).then((x) => {
      if (c.erreur) log('météo : service Internet rétabli');
      c.donnees = x; c.maj_le = horloge(); c.erreur = '';
    }, (e) => {
      const m = String((e && e.message) || 'service météo injoignable').slice(0, 80);
      if (m !== c.erreur) log('météo : ' + m); // jamais la position ni l'adresse
      c.erreur = m;
    }).finally(() => { c.vol = null; });
    return c.vol;
  }
  // Prévisions d'une position (Internet ON) -> {net0, internet} ; jamais de position dans la réponse
  async function internet(r, lat, lon) {
    if (!r.internet.actif) return { net0: null, internet: { actif: false, etat: 'off' } };
    const c = entree(lat, lon, r), p = actualiser(c, lat, lon);
    if (!c.donnees && c.vol) await Promise.race([p, new Promise((ok) => setTimeout(ok, ATTENTE_PREMIERE))]);
    const etat = c.donnees ? (c.erreur ? 'ancien' : 'ok') : c.erreur ? 'panne' : 'attente';
    return { net0: c.donnees, internet: { actif: true, etat, ...(c.maj_le ? { maj_le: new Date(c.maj_le).toISOString() } : {}), ...(c.erreur ? { motif: c.erreur } : {}), attribution: ATTRIBUTION } };
  }
  const prevision = (net0, actuel) => { const a = (net0 && net0.actuel) || {}; return { actuel, ciel: a.ciel || null, jour: a.jour === undefined ? null : a.jour, heures: net0 ? net0.heures : [], jours: net0 ? net0.jours : [], mesure_le: a.mesure_le || null }; };
  // Lecture commune (widget, automatisations) : jamais de position
  async function meteo() {
    const r = lire();
    const { net0, internet: inet } = await internet(r, r.internet.lat, r.internet.lon);
    let liste = [], panneEq = false;
    if (r.stations.length) { try { liste = await equip(); } catch (e) { panneEq = true; } }
    const stations = r.stations.map((id) => {
      const e = liste.find((x) => x && x.id === id);
      if (!e) return { id, nom: '', joignable: false, absente: true };
      const v = {}; for (const k of MESURES) { const x = mesure(e, k); if (x !== null) v[k] = x; }
      return { id, nom: String(e.nom || id).slice(0, 60), piece: nomPiece(e), joignable: e.joignable !== false, mesures: v };
    });
    return {
      meteo: prevision(net0, fusionner(stations, net0)),
      internet: inet,
      lieux: r.lieux.map((x) => ({ id: x.id, nom: x.nom })), // noms seulement, jamais la position
      favoris: r.favoris.map((f) => (f === 'maison' ? { id: null, nom: 'Maison' } : { id: f, nom: r.lieux.find((l) => l.id === f).nom })),
      stations: stations.map((s) => ({ id: s.id, nom: s.nom, piece: s.piece || '', joignable: s.joignable, ...(s.absente ? { absente: true } : {}) })),
      ...(panneEq ? { pannes: true } : {}),
      configure: r.internet.actif || r.stations.length > 0, lisible: r.lisible, time: new Date(horloge()).toISOString(),
    };
  }
  // Météo d'un lieu (Internet seul) ; lieu inconnu : 404
  async function meteoLieu(id) {
    const r = lire(), l = r.lieux.find((x) => x.id === id);
    if (!l) throw new HttpError(404, 'Lieu météo introuvable : choisissez-le de nouveau.');
    const { net0, internet: inet } = await internet(r, l.lat, l.lon);
    return { lieu: { id: l.id, nom: l.nom }, meteo: prevision(net0, fusionner([], net0)), internet: inet, stations: [], configure: r.internet.actif, lisible: r.lisible, time: new Date(horloge()).toISOString() };
  }
  // Étape meteo-villes : ville choisie dans un widget -> lieu (repris s'il existe déjà au même nom et à la même position arrondie, sinon ajouté) ; 400 au-delà de MAX_LIEUX
  async function ajouterLieu(b) {
    const r = lire();
    if (!r.lisible) throw new HttpError(409, 'Fichier meteo.json illisible : rien n\'a été enregistré.');
    if (!b || typeof b !== 'object' || Object.keys(b).some((k) => !['nom', 'lat', 'lon'].includes(k))) throw new HttpError(400, 'Lieux invalides.');
    const x = valider({ lieux: [{ nom: b.nom, lat: b.lat, lon: b.lon }] }, { ...r, lieux: [] }, () => { let i; do { i = (d.nouvelId || nouvelId)(); } while (r.lieux.some((y) => y.id === i)); return i; }).lieux[0];
    const deja = r.lieux.find((y) => y.nom === x.nom && y.lat === x.lat && y.lon === x.lon);
    if (deja) return { lieu: { id: deja.id, nom: deja.nom }, ajoute: false };
    if (r.lieux.length >= MAX_LIEUX) throw new HttpError(400, MAX_LIEUX + ' lieux au plus : retirez-en dans Plus › Météo.');
    ecrire({ v: 1, internet: r.internet, stations: r.stations, lieux: r.lieux.concat([x]), ...(r.favoris && r.favoris.length ? { favoris: r.favoris } : {}), change_le: new Date(horloge()).toISOString() });
    log('météo : ' + (r.lieux.length + 1) + ' lieu(x) depuis un widget'); // jamais le nom ni la position
    return { lieu: { id: x.id, nom: x.nom }, ajoute: true };
  }
  // Recherche de ville (Admin, action explicite) : seul le nom tapé part vers le service ; jamais journalisé
  async function villes(b) {
    const q = nomRecherche(b && b.q);
    if (!q) throw new HttpError(400, 'Tapez au moins 2 lettres du nom de la ville.');
    let l;
    try { l = await chercherV(q); } catch (e) { log('météo : recherche de ville impossible'); throw new HttpError(502, 'Recherche de ville impossible : service injoignable. Réessayez plus tard.'); }
    return { villes: l, attribution: ATTRIBUTION_VILLES };
  }
  // Réglage (Admin) : position arrondie, stations choisies, candidats
  async function reglage() {
    const r = lire();
    let liste = [];
    try { liste = await equip(); } catch (e) { /* hubs en panne : candidats vides, stations gardées */ }
    const candidats = liste.filter(candidat).map((e) => {
      const v = {}; for (const k of MESURES) { const x = mesure(e, k); if (x !== null) v[k] = x; }
      return { id: e.id, nom: String(e.nom || e.id).slice(0, 60), origine: String(e.origine || e.adapter || '').slice(0, 40), piece: nomPiece(e), joignable: e.joignable !== false, mesures: v };
    });
    const hubs = liste.filter((e) => positionDe(e)).map((e) => ({ id: e.id, nom: String(e.nom || e.origine || e.id).slice(0, 60) })); // jamais la position elle-même
    return { internet: { ...r.internet }, stations: r.stations, lieux: r.lieux, favoris: r.favoris, max_favoris: MAX_FAVORIS, candidats, hubs, max_stations: MAX_STATIONS, max_lieux: MAX_LIEUX, attribution: ATTRIBUTION, lisible: r.lisible, time: new Date(horloge()).toISOString() };
  }
  async function changer(b) {
    const r = lire();
    if (!r.lisible) throw new HttpError(409, 'Fichier meteo.json illisible : rien n\'a été enregistré.');
    // Position d'un hub (internet.hub : identifiant d'équipement) : lue ici, remplace lat et lon avant validation
    let b2 = b, depuisHub = false;
    if (b && typeof b === 'object' && b.internet && typeof b.internet === 'object' && b.internet.hub !== undefined) {
      const { hub, ...reste } = b.internet;
      if (typeof hub !== 'string' || !ID_EQ.test(hub) || reste.lat !== undefined || reste.lon !== undefined) throw new HttpError(400, 'Réglage attendu.');
      let liste = [];
      try { liste = await equip(); } catch (e) { /* hubs en panne */ }
      const pos = positionDe(liste.find((x) => x && x.id === hub));
      if (!pos) throw new HttpError(404, 'Position du hub introuvable : saisissez-la.');
      b2 = { ...b, internet: { ...reste, lat: pos.lat, lon: pos.lon } }; depuisHub = true;
    }
    const n = valider(b2, r, d.nouvelId || nouvelId);
    ecrire({ v: 1, internet: n.internet, stations: n.stations, ...(n.lieux.length ? { lieux: n.lieux } : {}), ...(n.favoris.length ? { favoris: n.favoris } : {}), change_le: new Date(horloge()).toISOString() });
    const quoi = [];
    if (n.internet.actif !== r.internet.actif) quoi.push('Internet ' + (n.internet.actif ? 'ON' : 'OFF'));
    if (n.internet.lat !== r.internet.lat || n.internet.lon !== r.internet.lon) quoi.push(depuisHub ? 'position reprise du hub' : 'position changée'); // jamais la position elle-même
    if (n.stations.join() !== r.stations.join()) quoi.push(n.stations.length + ' station(s)');
    if (JSON.stringify(n.lieux) !== JSON.stringify(r.lieux)) quoi.push(n.lieux.length + ' lieu(x)'); // jamais les noms ni les positions
    if (n.favoris.join() !== (r.favoris || []).join()) quoi.push(n.favoris.length + ' favori(s)');
    if (quoi.length) log('météo : ' + quoi.join(', ') + ' depuis l\'application');
    return reglage();
  }
  // Étape maquette : position de la maison et nuages (%), pour le calcul du soleil par modules/soleil.mjs ; jamais renvoyés tels quels. Internet ON : prévision gardée, demandée comme pour un widget
  // (une fois par quart d'heure au plus), sans l'attendre ; nuages de plus d'une heure : inconnus
  function ciel() {
    const r = lire(), { actif, lat, lon } = r.internet, position = lat === null || lon === null ? null : { lat, lon };
    if (!position || !actif) return { position, nuages: null };
    const c = entree(lat, lon, r); actualiser(c, lat, lon);
    const n = c.donnees && horloge() - c.maj_le < 4 * FRAIS ? (c.donnees.actuel || {}).nuages : null;
    return { position, nuages: typeof n === 'number' ? n : null };
  }
  return { meteo, meteoLieu, ciel, villes, ajouterLieu, reglage, changer, _cache: (lat, lon) => caches.get(lat + ',' + lon) || [...caches.values()][0] || null };
}

let inst = null;
const m = () => inst || (inst = creerMeteo());
// Lecture commune pour les autres modules (future automatisation : asservir le climat)
export const meteo = () => m().meteo();
export const meteoLieu = (id) => m().meteoLieu(id); // etape auto-moteur : conditions sur un lieu
export const ciel = () => m().ciel();
export const routes = [
  ['GET', '/api/meteo', async () => m().meteo(), { droit: 'usage' }],
  ['GET', /^\/api\/meteo\/lieu\/(l[a-z0-9]{3,11})$/, async (c) => m().meteoLieu(c.m[1]), { droit: 'usage' }],
  ['GET', '/api/meteo/reglage', async () => m().reglage(), { droit: 'admin' }],
  ['POST', '/api/meteo/villes', async (c) => m().villes(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/meteo/lieu', async (c) => m().ajouterLieu(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/meteo/reglage', async (c) => m().changer(await c.corps()), { droit: 'admin' }],
];
// FIN
