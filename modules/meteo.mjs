// @zone meteo | Météo (étape meteo-source, demande du 16/12 : « widget connecté qui transmet la météo », stations locales en plus de l'API externe ; règle « Météo » de .claude/rules/meteo.md).
// Deux sources : stations locales (équipements déjà servis par les hubs et protocoles, choisis par l'utilisateur : capteur extérieur, station météo ; capacités temperature, humidite,
// pression, lux du référentiel) et Internet (service Open-Meteo, meteo-internet.mjs, désactivé par défaut). Fusion : une mesure d'une station l'emporte (la première station qui a la
// valeur), le reste et les prévisions viennent d'Internet. meteo() est la lecture commune (widget, future automatisation) ; aucune commande, aucune écriture vers un service.
// Routes : GET /api/meteo (Usage : jamais de position), GET et POST /api/meteo/reglage (Admin : position arrondie, stations). donnees/meteo.json (600) :
// {v: 1, internet: {actif, lat, lon}, stations: [ids d'équipements], change_le} ; absent = rien d'actif ; illisible : rien d'actif, jamais réécrit, 409.
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { lireStrict, ecrireSecret, log, DONNEES } from '../core/outils.mjs';
import { equipements } from '../core/appareils.mjs';
import { requete, arrondi, latValide, lonValide, ATTRIBUTION } from './meteo-internet.mjs';

export const FICHIER = 'meteo.json', MAX_STATIONS = 4, FRAIS = 15 * 60000, REPRISE = 5 * 60000, ATTENTE_PREMIERE = 8000;
export const MESURES = ['temperature', 'humidite', 'pression', 'lux'];
const ID_EQ = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
const vide = () => ({ internet: { actif: false, lat: null, lon: null }, stations: [] });

// Lecture stricte -> {internet, stations, lisible}
export function lireReglage() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { ...vide(), lisible: true };
  const v = r.valeur, i = v && v.internet;
  if (r.etat !== 'ok' || !v || v.v !== 1 || !i || typeof i !== 'object' || !Array.isArray(v.stations)) return { ...vide(), lisible: false };
  const lat = latValide(i.lat) ? arrondi(i.lat) : null, lon = lonValide(i.lon) ? arrondi(i.lon) : null;
  return { internet: { actif: i.actif === true && lat !== null && lon !== null, lat, lon }, stations: v.stations.filter((x) => typeof x === 'string' && ID_EQ.test(x)).slice(0, MAX_STATIONS), lisible: true };
}
// Corps de POST /api/meteo/reglage {internet?: {actif?, lat?, lon?}, stations?: [ids]} -> réglage complet (ce qui n'est pas envoyé est gardé) ; 400 sinon. Pur.
export function valider(b, r) {
  if (!b || typeof b !== 'object' || (b.internet === undefined && b.stations === undefined)) throw new HttpError(400, 'Réglage attendu.');
  const n = { internet: { ...r.internet }, stations: r.stations.slice() };
  if (b.internet !== undefined) {
    const i = b.internet;
    if (!i || typeof i !== 'object') throw new HttpError(400, 'Réglage attendu.');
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
  const lire = d.lire || lireReglage, horloge = d.horloge || Date.now, net = d.internet || requete;
  const ecrire = d.ecrire || ((o) => ecrireSecret(path.join(DONNEES, FICHIER), JSON.stringify(o)));
  const equip = d.equip || (async () => (await equipements(false, true)).equipements);
  let cache = { cle: '', donnees: null, maj_le: 0, erreur: '', essai_le: 0, vol: null };
  function actualiser(r) {
    const cle = r.internet.lat + ',' + r.internet.lon;
    if (cache.cle !== cle) cache = { cle, donnees: null, maj_le: 0, erreur: '', essai_le: 0, vol: null };
    const t = horloge(), c = cache;
    if (c.vol) return c.vol;
    if ((c.donnees && t - c.maj_le < FRAIS) || (c.erreur && t - c.essai_le < REPRISE)) return Promise.resolve();
    c.essai_le = t;
    c.vol = Promise.resolve().then(() => net(r.internet.lat, r.internet.lon)).then((x) => {
      if (c.erreur) log('météo : service Internet rétabli');
      c.donnees = x; c.maj_le = horloge(); c.erreur = '';
    }, (e) => {
      const m = String((e && e.message) || 'service météo injoignable').slice(0, 80);
      if (m !== c.erreur) log('météo : ' + m); // jamais la position ni l'adresse
      c.erreur = m;
    }).finally(() => { c.vol = null; });
    return c.vol;
  }
  // Lecture commune (widget, automatisations) : jamais de position
  async function meteo() {
    const r = lire();
    let net0 = null, etat = 'off';
    if (r.internet.actif) {
      const p = actualiser(r);
      if (!cache.donnees && cache.vol) await Promise.race([p, new Promise((ok) => setTimeout(ok, ATTENTE_PREMIERE))]);
      net0 = cache.donnees;
      etat = cache.donnees ? (cache.erreur ? 'ancien' : 'ok') : cache.erreur ? 'panne' : 'attente';
    }
    let liste = [], panneEq = false;
    if (r.stations.length) { try { liste = await equip(); } catch (e) { panneEq = true; } }
    const stations = r.stations.map((id) => {
      const e = liste.find((x) => x && x.id === id);
      if (!e) return { id, nom: '', joignable: false, absente: true };
      const v = {}; for (const k of MESURES) { const x = mesure(e, k); if (x !== null) v[k] = x; }
      return { id, nom: String(e.nom || id).slice(0, 60), piece: nomPiece(e), joignable: e.joignable !== false, mesures: v };
    });
    const actuel = fusionner(stations, net0);
    const a = (net0 && net0.actuel) || {};
    return {
      meteo: { actuel, ciel: a.ciel || null, jour: a.jour === undefined ? null : a.jour, heures: net0 ? net0.heures : [], jours: net0 ? net0.jours : [], mesure_le: a.mesure_le || null },
      internet: { actif: r.internet.actif, etat, ...(cache.maj_le && r.internet.actif ? { maj_le: new Date(cache.maj_le).toISOString() } : {}), ...(r.internet.actif && cache.erreur ? { motif: cache.erreur } : {}), ...(r.internet.actif ? { attribution: ATTRIBUTION } : {}) },
      stations: stations.map((s) => ({ id: s.id, nom: s.nom, piece: s.piece || '', joignable: s.joignable, ...(s.absente ? { absente: true } : {}) })),
      ...(panneEq ? { pannes: true } : {}),
      configure: r.internet.actif || r.stations.length > 0, lisible: r.lisible, time: new Date(horloge()).toISOString(),
    };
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
    return { internet: { ...r.internet }, stations: r.stations, candidats, max_stations: MAX_STATIONS, attribution: ATTRIBUTION, lisible: r.lisible, time: new Date(horloge()).toISOString() };
  }
  async function changer(b) {
    const r = lire();
    if (!r.lisible) throw new HttpError(409, 'Fichier meteo.json illisible : rien n\'a été enregistré.');
    const n = valider(b, r);
    ecrire({ v: 1, internet: n.internet, stations: n.stations, change_le: new Date(horloge()).toISOString() });
    const quoi = [];
    if (n.internet.actif !== r.internet.actif) quoi.push('Internet ' + (n.internet.actif ? 'ON' : 'OFF'));
    if (n.internet.lat !== r.internet.lat || n.internet.lon !== r.internet.lon) quoi.push('position changée'); // jamais la position elle-même
    if (n.stations.join() !== r.stations.join()) quoi.push(n.stations.length + ' station(s)');
    if (quoi.length) log('météo : ' + quoi.join(', ') + ' depuis l\'application');
    return reglage();
  }
  return { meteo, reglage, changer, _cache: () => cache };
}

let inst = null;
const m = () => inst || (inst = creerMeteo());
// Lecture commune pour les autres modules (future automatisation : asservir le climat)
export const meteo = () => m().meteo();
export const routes = [
  ['GET', '/api/meteo', async () => m().meteo(), { droit: 'usage' }],
  ['GET', '/api/meteo/reglage', async () => m().reglage(), { droit: 'admin' }],
  ['POST', '/api/meteo/reglage', async (c) => m().changer(await c.corps()), { droit: 'admin' }],
];
// FIN
