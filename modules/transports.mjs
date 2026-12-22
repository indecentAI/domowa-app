// @zone transports | Transports en commun (étape transports-source, demande du 20/12 : « horaires des prochains transports en commun, paramétrés par l'utilisateur », « comme
// LEDoMATIC » ; règle « Transports » de .claude/rules/transports.md). Réseau choisi dans le catalogue national (transports-source.mjs), ses horaires GTFS téléchargés sur cet appareil
// (paquet du réseau), arrêts suivis choisis par l'utilisateur (station, lignes et directions), prochains départs calculés ici (transports-gtfs.mjs). transports() = lecture commune
// (future carte, widgets, automatisations). Une opération longue à la fois (téléchargement, index, extraction), suivie par GET /api/transports/reglage.
// donnees/transports.json (600) : {v: 1, reseaux: [{id, titre, maj_le, gtfs_maj}], suivis: [{id, reseau, arret, nom, lignes, directions}], change_le} ; absent = rien ; strict.
// donnees/transports/ (700) : catalogue.json, <réseau>/gtfs.zip, index.json, arret-<suivi>.json (fichiers 600, recréables : jamais dans sauvegarde.sh).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { HttpError } from '../core/http.mjs';
import { lireStrict, ecrireSecret, ecrireAtomique, log, DONNEES } from '../core/outils.mjs';
import { catalogue as lireCatalogueDistant, telecharger, ATTRIBUTION, ID_RESEAU } from './transports-source.mjs';
import { indexer, extraire, chercherArrets, prochains, lignesDuPaquet, plat, proches, regrouper } from './transports-gtfs.mjs';

export const RAYON_MAX = 2000, PROCHES_MAX = 30;
export const FICHIER = 'transports.json', MAX_RESEAUX = 4, MAX_SUIVIS = 12, NOM_MAX = 40, CATALOGUE_FRAIS = 24 * 3600000, CATALOGUE_REPRISE = 60000, RESULTATS = 20;
export const ID_SUIVI = /^s[a-f0-9]{8}$/;
const ID_ARRET = /^[\x21-\x7e]{1,120}$/;
const OCCUPE = 'Une opération sur les transports est en cours : réessayez quand elle sera finie.';
const ILLISIBLE = 'Fichier transports.json illisible : rien n\'a été enregistré.';
const nom = (s) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, NOM_MAX) : '');
const listeTextes = (l, n, max) => [...new Set((Array.isArray(l) ? l : []).filter((x) => typeof x === 'string' && x.length > 0 && x.length <= max))].slice(0, n);
const vide = () => ({ reseaux: [], suivis: [] });
// Fichier lu -> configuration ; entrées invalides oubliées (jamais d'erreur)
export function lireConfig(x) {
  const c = vide();
  if (!x || typeof x !== 'object') return c;
  for (const r of Array.isArray(x.reseaux) ? x.reseaux : []) {
    if (r && ID_RESEAU.test(r.id || '') && !c.reseaux.some((y) => y.id === r.id) && c.reseaux.length < MAX_RESEAUX) c.reseaux.push({ id: r.id, titre: String(r.titre || r.id).slice(0, 120), maj_le: r.maj_le || null, gtfs_maj: r.gtfs_maj || null });
  }
  for (const s of Array.isArray(x.suivis) ? x.suivis : []) {
    if (!s || !ID_SUIVI.test(s.id || '') || !ID_ARRET.test(s.arret || '') || !c.reseaux.some((r) => r.id === s.reseau) || c.suivis.some((y) => y.id === s.id) || c.suivis.length >= MAX_SUIVIS) continue;
    c.suivis.push({ id: s.id, reseau: s.reseau, arret: s.arret, ...(ID_ARRET.test(s.vers || '') && s.vers !== s.arret ? { vers: s.vers } : {}), nom: nom(s.nom) || s.arret, lignes: listeTextes(s.lignes, 40, 120), directions: listeTextes(s.directions, 40, 60) });
  }
  return c;
}

export function creerTransports(d = {}) {
  const racine = DONNEES, dossier = path.join(racine, 'transports'), fichier = path.join(racine, FICHIER);
  const maintenant = d.maintenant || (() => new Date());
  const source = { catalogue: d.catalogue || lireCatalogueDistant, telecharger: d.telecharger || telecharger };
  let travail = null, dernier = null, catalogue = null, echecCatalogue = 0;
  const paquets = new Map(), index = new Map();
  const dossierReseau = (id) => path.join(dossier, id);
  const preparer = (p) => fs.mkdirSync(p, { recursive: true, mode: 0o700 });
  const ecrireFichier = (f, o) => { preparer(path.dirname(f)); ecrireAtomique(f, JSON.stringify(o), 0o600); };
  const lireFichier = (f) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { return null; } };
  function lire() {
    const r = lireStrict(FICHIER);
    if (r.etat === 'illisible') return { ...vide(), lisible: false };
    return { ...lireConfig(r.valeur), lisible: true };
  }
  function ecrire(c) {
    if (!lire().lisible) throw new HttpError(409, ILLISIBLE);
    ecrireSecret(fichier, JSON.stringify({ v: 1, reseaux: c.reseaux, suivis: c.suivis, change_le: maintenant().toISOString() }, null, 1));
  }
  // Index en mémoire : arrêts regroupés (regrouper, demande du 22/12) ; membre : tout identifiant d'arrêt (membre d'un groupe compris) -> son entrée
  const garder = (id, x) => { const arrets = regrouper(x.arrets), membre = new Map(); for (const a of arrets) for (const i of a.ids || [a.id]) membre.set(i, a); index.set(id, { ...x, arrets, membre }); };
  const lireIndex = (id) => { if (!index.has(id)) { const x = lireFichier(path.join(dossierReseau(id), 'index.json')); if (x && Array.isArray(x.arrets)) garder(id, x); else return null; } return index.get(id); };
  const arretDe = (reseau, id) => { const ix = lireIndex(reseau); return (ix && ix.membre.get(id)) || null; };
  const membres = (reseau, id) => { const a = arretDe(reseau, id); return a && a.ids ? [id, ...a.ids.filter((x) => x !== id)] : id; };
  const lirePaquet = (s) => {
    const k = s.reseau + '/' + s.id;
    if (!paquets.has(k)) { const x = lireFichier(path.join(dossierReseau(s.reseau), 'arret-' + s.id + '.json')); if (x && x.v === 1 && Array.isArray(x.departs)) paquets.set(k, x); else return null; }
    const x = paquets.get(k);
    return ((x.vers && x.vers.id) || null) === (s.vers || null) ? x : null; // paquet d'un autre itinéraire (extraction en échec) : absent
  };
  const enCours = () => (travail ? { type: travail.type, reseau: travail.reseau, suivi: travail.suivi || null, etape: travail.etape, avance: travail.avance, total: travail.total || null, debut: travail.debut } : null);
  // Lance une opération longue (une à la fois) ; erreurs gardées dans dernier (motif court, jamais d'adresse ni de nom d'arrêt au journal)
  function lancer(t, fn) {
    if (travail) throw new HttpError(409, OCCUPE);
    travail = { ...t, etape: 'attente', avance: 0, debut: maintenant().toISOString() };
    const p = (async () => {
      try { await fn(travail); dernier = { type: t.type, reseau: t.reseau, suivi: t.suivi || null, resultat: 'ok', le: maintenant().toISOString() }; }
      catch (e) { dernier = { type: t.type, reseau: t.reseau, suivi: t.suivi || null, resultat: 'echec', motif: String(e && e.message || 'échec').slice(0, 160), le: maintenant().toISOString() }; log('transports :', t.type, 'en échec :', dernier.motif); }
      finally { travail = null; }
    })();
    if (d.attendre) d.attendre(p);
    return enCours();
  }
  async function extraireSuivi(t, s) {
    t.etape = 'extraction'; t.suivi = s.id; t.avance = 0;
    const p = await extraire(path.join(dossierReseau(s.reseau), 'gtfs.zip'), membres(s.reseau, s.arret), (n) => { t.avance = n; }, s.vers ? membres(s.reseau, s.vers) : null);
    ecrireFichier(path.join(dossierReseau(s.reseau), 'arret-' + s.id + '.json'), p);
    paquets.set(s.reseau + '/' + s.id, p);
  }
  // Catalogue gardé sur cet appareil (24 h) ; relu à la demande, une fois par minute au plus après un échec
  async function lireCatalogue(frais) {
    if (!catalogue) { const x = lireFichier(path.join(dossier, 'catalogue.json')); if (x && Array.isArray(x.reseaux)) catalogue = x; }
    const age = catalogue ? maintenant() - new Date(catalogue.maj_le) : Infinity;
    if (catalogue && age < (frais ? CATALOGUE_REPRISE : CATALOGUE_FRAIS)) return catalogue;
    if (maintenant() - echecCatalogue < CATALOGUE_REPRISE) { if (catalogue) return catalogue; throw new HttpError(502, 'Catalogue des réseaux injoignable : réessayez dans une minute.'); }
    try {
      const reseaux = await source.catalogue();
      catalogue = { v: 1, maj_le: maintenant().toISOString(), reseaux };
      ecrireFichier(path.join(dossier, 'catalogue.json'), catalogue);
      log('transports : catalogue relu,', reseaux.length, 'réseaux');
      return catalogue;
    } catch (e) {
      echecCatalogue = +maintenant();
      if (e instanceof HttpError) throw e;
      log('transports :', String(e && e.message || 'catalogue injoignable'));
      if (catalogue) return catalogue;
      throw new HttpError(502, 'Catalogue des réseaux injoignable : vérifiez la connexion à Internet.');
    }
  }

  // Lecture commune (Usage) : prochains départs de chaque arrêt suivi
  // Paquet d'avant le regroupement ou le plan de ligne (22/12) : sans plans, ou membres différents de ceux de l'arrêt regroupé -> réextrait d'office, un suivi à la fois (migration sans perte)
  const nb = (reseau, id) => { const a = arretDe(reseau, id); return a && a.ids ? a.ids.length : 1; };
  const perime = (s, p) => !p.plans || (p.arret.ids ? p.arret.ids.length : 1) !== nb(s.reseau, s.arret) || (!!s.vers && (p.vers && p.vers.ids ? p.vers.ids.length : 1) !== nb(s.reseau, s.vers));
  const tentes = new Set(); // une tentative par suivi et par démarrage (un échec ne relance pas l'extraction à chaque lecture)
  function regrouperAncien() {
    if (travail) return;
    const s = lire().suivis.find((x) => { if (tentes.has(x.id)) return false; const p = lirePaquet(x); return p && lireIndex(x.reseau) && perime(x, p); });
    if (s) tentes.add(s.id);
    if (s) lancer({ type: 'extraire', reseau: s.reseau, suivi: s.id }, (t) => extraireSuivi(t, s));
  }
  function transports() {
    regrouperAncien();
    const c = lire(), m = maintenant();
    const suivis = c.suivis.map((s) => {
      const r = c.reseaux.find((x) => x.id === s.reseau), p = lirePaquet(s);
      const base = { id: s.id, nom: s.nom, reseau: r ? r.titre : '', arret: p ? p.arret.nom : null, vers: p && p.vers ? p.vers.nom : null };
      if (travail && (travail.suivi === s.id || (travail.type === 'installer' && travail.reseau === s.reseau))) return { ...base, etat: 'en_cours', departs: [] };
      if (!p) return { ...base, etat: dernier && dernier.suivi === s.id && dernier.resultat === 'echec' ? 'panne' : 'absent', departs: [] };
      const departs = prochains(p, m, s), plans = {}; // plans des seules lignes et directions affichées (demande du 22/12)
      for (const x of departs) if (p.plans && p.plans[x.plan]) plans[x.plan] = p.plans[x.plan];
      return { ...base, etat: 'pret', departs, plans };
    });
    return { suivis, attribution: ATTRIBUTION, lisible: c.lisible, time: m.toISOString() };
  }
  // Condition d'automatisation : minutes jusqu'au prochain départ d'un arrêt suivi (filtre du suivi ; ligne : remplace son filtre de lignes) ; undefined si inconnu
  function prochainDepart(id, ligne) {
    const s = lire().suivis.find((x) => x.id === id);
    if (!s || (travail && (travail.suivi === s.id || (travail.type === 'installer' && travail.reseau === s.reseau)))) return undefined;
    const p = lirePaquet(s);
    if (!p) return undefined;
    const d = prochains(p, maintenant(), ligne ? { lignes: [ligne], directions: s.directions } : s, 1)[0];
    return d ? d.dans : undefined;
  }
  // Arrêts suivis pour l'éditeur de conditions (catalogue des automatisations) : nom, arrêt, lignes servies
  function pourConditions() {
    return lire().suivis.map((s) => {
      const p = lirePaquet(s);
      return { id: s.id, nom: s.nom, arret: p ? p.arret.nom : null, lignes: p ? lignesDuPaquet(p).filter((l) => !s.lignes || !s.lignes.length || s.lignes.includes(l.route)).map((l) => ({ route: l.route, court: (l.ligne && l.ligne.court) || '' })) : [] };
    });
  }
  function reglage() {
    regrouperAncien();
    const c = lire();
    return {
      reseaux: c.reseaux.map((r) => { const x = lireIndex(r.id); return { ...r, arrets: x ? x.arrets.length : 0, pret: !!x }; }),
      suivis: c.suivis.map((s) => { const p = lirePaquet(s), v = s.vers ? arretDe(s.reseau, s.vers) : null;
        return { ...s, ...(s.vers ? { vers_nom: v ? v.nom : s.vers } : {}), pret: !!p, choix: p ? lignesDuPaquet(p) : [] }; }),
      catalogue: catalogue ? { maj_le: catalogue.maj_le, nombre: catalogue.reseaux.length } : null,
      travail: enCours(), dernier, max_reseaux: MAX_RESEAUX, max_suivis: MAX_SUIVIS, attribution: ATTRIBUTION, lisible: c.lisible,
    };
  }
  async function chercherReseaux(b) {
    const q = plat(b && b.q);
    if (q.length < 2 || q.length > 60) throw new HttpError(400, 'Tapez au moins 2 caractères : ville, réseau ou région.');
    const cat = await lireCatalogue(!!(b && b.frais)), mots = q.split(' '), c = lire(), r = [];
    for (const x of cat.reseaux) {
      const t = plat([x.titre, x.editeur, ...x.zones].join(' '));
      if (mots.every((w) => t.includes(w))) r.push(x);
      if (r.length >= RESULTATS) break;
    }
    return { reseaux: r.map((x) => ({ id: x.id, titre: x.titre, editeur: x.editeur, zones: x.zones.slice(0, 5), taille: x.gtfs.taille, maj: x.gtfs.maj, temps_reel: x.tr.length > 0, installe: c.reseaux.some((y) => y.id === x.id) })),
      catalogue: { maj_le: cat.maj_le, nombre: cat.reseaux.length }, attribution: ATTRIBUTION };
  }
  // Installe (ou met à jour) un réseau : téléchargement, index des arrêts, puis extraction de ses arrêts suivis
  async function installer(b) {
    const id = b && b.id;
    if (typeof id !== 'string' || !ID_RESEAU.test(id)) throw new HttpError(400, 'Réseau invalide.');
    const c = lire();
    if (!c.lisible) throw new HttpError(409, ILLISIBLE);
    if (!c.reseaux.some((r) => r.id === id) && c.reseaux.length >= MAX_RESEAUX) throw new HttpError(400, MAX_RESEAUX + ' réseaux au plus : retirez-en un.');
    const cat = await lireCatalogue(false), x = cat.reseaux.find((r) => r.id === id);
    if (!x) throw new HttpError(404, 'Réseau introuvable : relancez la recherche.');
    return { travail: lancer({ type: 'installer', reseau: id }, async (t) => {
      const dr = dossierReseau(id); preparer(dr);
      t.etape = 'telechargement'; t.total = x.gtfs.taille;
      await source.telecharger(x.gtfs.url, path.join(dr, 'gtfs.zip'), { avance: (n) => { t.avance = n; } });
      t.etape = 'index'; t.avance = 0; t.total = null;
      const ix = await indexer(path.join(dr, 'gtfs.zip'));
      if (!ix.arrets.length) throw new Error('aucun arrêt dans ce réseau');
      ecrireFichier(path.join(dr, 'index.json'), ix); index.delete(id); garder(id, ix);
      const c2 = lire(), r = { id, titre: x.titre, maj_le: maintenant().toISOString(), gtfs_maj: x.gtfs.maj };
      ecrire({ ...c2, reseaux: c2.reseaux.some((y) => y.id === id) ? c2.reseaux.map((y) => (y.id === id ? r : y)) : [...c2.reseaux, r] });
      log('transports : réseau installé,', ix.arrets.length, 'arrêts');
      for (const s of c2.suivis.filter((y) => y.reseau === id)) { paquets.delete(id + '/' + s.id); await extraireSuivi(t, s); }
    }) };
  }
  function retirer(b) {
    const id = b && b.id, c = lire();
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation manquante.');
    if (!c.reseaux.some((r) => r.id === id)) throw new HttpError(404, 'Réseau introuvable.');
    if (travail && travail.reseau === id) throw new HttpError(409, OCCUPE);
    ecrire({ reseaux: c.reseaux.filter((r) => r.id !== id), suivis: c.suivis.filter((s) => s.reseau !== id) });
    fs.rmSync(dossierReseau(id), { recursive: true, force: true }); index.delete(id);
    for (const k of [...paquets.keys()]) if (k.startsWith(id + '/')) paquets.delete(k);
    return reglage();
  }
  function arrets(b) {
    const c = lire(), id = b && b.reseau;
    if (!c.reseaux.some((r) => r.id === id)) throw new HttpError(404, 'Réseau introuvable.');
    const ix = lireIndex(id);
    if (!ix) throw new HttpError(409, 'Réseau en cours d\'installation : réessayez quand il sera prêt.');
    if (plat(b.q).length < 2) throw new HttpError(400, 'Tapez au moins 2 caractères du nom de l\'arrêt.');
    return { arrets: chercherArrets(ix.arrets, String(b.q).slice(0, 60), RESULTATS).map((a) => ({ id: a.id, nom: a.nom })) };
  }
  // Étape transports-proximite (demande du 20/12 : « Autour de moi », stations à moins de 2 km) : position de l'appareil {lat, lon, rayon?} reçue du navigateur, comparée aux
  // arrêts des réseaux installés sur cet appareil ; jamais gardée, journalisée, renvoyée ni envoyée vers Internet -> {arrets: [{reseau, titre, id, nom, distance}], rayon, sans_position}
  function autour(b) {
    const lat = b && b.lat, lon = b && b.lon, rayon = b && b.rayon !== undefined ? b.rayon : RAYON_MAX;
    if (typeof lat !== 'number' || typeof lon !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new HttpError(400, 'Position invalide.');
    if (typeof rayon !== 'number' || !(rayon >= 100 && rayon <= RAYON_MAX)) throw new HttpError(400, 'Rayon invalide : de 100 à ' + RAYON_MAX + ' m.');
    const c = lire(), r = [], sans = [];
    for (const x of c.reseaux) {
      const ix = lireIndex(x.id);
      if (!ix) continue;
      if (!ix.arrets.some((a) => typeof a.lat === 'number')) { sans.push(x.titre); continue; }
      for (const a of proches(ix.arrets, lat, lon, rayon, PROCHES_MAX)) r.push({ reseau: x.id, titre: x.titre, ...a });
    }
    return { arrets: r.sort((a, b2) => a.distance - b2.distance).slice(0, PROCHES_MAX), rayon, sans_position: sans };
  }
  // Ajoute un arrêt suivi {reseau, arret, nom?} (extraction lancée) ou change un suivi {id, nom?, lignes?, directions?}
  function suivi(b) {
    if (!b || typeof b !== 'object') throw new HttpError(400, 'Demande invalide.');
    const c = lire();
    if (!c.lisible) throw new HttpError(409, ILLISIBLE);
    if (b.id !== undefined) {
      const s = c.suivis.find((x) => x.id === b.id);
      if (!s) throw new HttpError(404, 'Arrêt suivi introuvable.');
      const n = { ...s, nom: b.nom !== undefined ? nom(b.nom) || s.nom : s.nom, lignes: b.lignes !== undefined ? listeTextes(b.lignes, 40, 120) : s.lignes, directions: b.directions !== undefined ? listeTextes(b.directions, 40, 60) : s.directions };
      if (b.vers === undefined || (b.vers || undefined) === s.vers) {
        ecrire({ ...c, suivis: c.suivis.map((x) => (x.id === s.id ? n : x)) });
        return { suivi: n };
      }
      // Itinéraire changé (arrivée choisie ou retirée) : filtres remis à zéro, arrêt extrait de nouveau
      delete n.vers;
      if (b.vers !== null) n.vers = arretVers(b.vers, s.reseau, s.arret).id;
      n.lignes = []; n.directions = [];
      if (travail) throw new HttpError(409, OCCUPE);
      ecrire({ ...c, suivis: c.suivis.map((x) => (x.id === s.id ? n : x)) });
      paquets.delete(s.reseau + '/' + s.id);
      return { suivi: n, travail: lancer({ type: 'extraire', reseau: n.reseau, suivi: n.id }, (t) => extraireSuivi(t, n)) };
    }
    if (!c.reseaux.some((r) => r.id === b.reseau)) throw new HttpError(404, 'Réseau introuvable.');
    if (typeof b.arret !== 'string' || !ID_ARRET.test(b.arret)) throw new HttpError(400, 'Arrêt invalide.');
    const a = arretDe(b.reseau, b.arret);
    if (!a) throw new HttpError(404, 'Arrêt introuvable dans ce réseau.');
    if (c.suivis.length >= MAX_SUIVIS) throw new HttpError(400, MAX_SUIVIS + ' arrêts suivis au plus : retirez-en un.');
    const v = b.vers === undefined || b.vers === null ? null : arretVers(b.vers, b.reseau, b.arret);
    if (travail) throw new HttpError(409, OCCUPE);
    const s = { id: 's' + crypto.randomBytes(4).toString('hex'), reseau: b.reseau, arret: b.arret, ...(v ? { vers: v.id } : {}), nom: nom(b.nom) || (v ? a.nom + ' → ' + v.nom : a.nom).slice(0, NOM_MAX), lignes: [], directions: [] };
    ecrire({ ...c, suivis: [...c.suivis, s] });
    return { suivi: s, travail: lancer({ type: 'extraire', reseau: s.reseau, suivi: s.id }, (t) => extraireSuivi(t, s)) };
  }
  // Arrivée d'un itinéraire : arrêt du même réseau, autre que le départ
  function arretVers(id, reseau, depart) {
    if (typeof id !== 'string' || !ID_ARRET.test(id) || id === depart) throw new HttpError(400, 'Arrêt d\'arrivée invalide.');
    const x = arretDe(reseau, id);
    if (!x) throw new HttpError(404, 'Arrêt d\'arrivée introuvable dans ce réseau.');
    if (x === arretDe(reseau, depart)) throw new HttpError(400, 'Arrêt d\'arrivée invalide.'); // même arrêt regroupé que le départ
    return x;
  }
  function retirerSuivi(b) {
    const c = lire(), s = c.suivis.find((x) => x.id === (b && b.id));
    if (!s) throw new HttpError(404, 'Arrêt suivi introuvable.');
    if (travail && travail.suivi === s.id) throw new HttpError(409, OCCUPE);
    ecrire({ ...c, suivis: c.suivis.filter((x) => x.id !== s.id) });
    fs.rmSync(path.join(dossierReseau(s.reseau), 'arret-' + s.id + '.json'), { force: true }); paquets.delete(s.reseau + '/' + s.id);
    return reglage();
  }
  return { transports, prochainDepart, pourConditions, reglage, chercherReseaux, installer, retirer, arrets, autour, suivi, retirerSuivi, enCours };
}

let inst = null;
const m = () => inst || (inst = creerTransports());
export const transports = () => m().transports();
export const prochainDepart = (id, ligne) => m().prochainDepart(id, ligne);
export const suivisPourConditions = () => m().pourConditions();
export const routes = [
  ['GET', '/api/transports', async () => m().transports(), { droit: 'usage' }],
  ['GET', '/api/transports/reglage', async () => m().reglage(), { droit: 'admin' }],
  ['POST', '/api/transports/reseaux', async (c) => m().chercherReseaux(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/reseau', async (c) => m().installer(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/reseau/retirer', async (c) => m().retirer(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/arrets', async (c) => m().arrets(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/autour', async (c) => m().autour(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/suivi', async (c) => m().suivi(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/suivi/retirer', async (c) => m().retirerSuivi(await c.corps()), { droit: 'admin' }],
];
// FIN
