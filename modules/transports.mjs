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
import { catalogue as lireCatalogueDistant, telecharger, lireFlux, lirePrim, lireAlertesPrim, ATTRIBUTION, ID_RESEAU } from './transports-source.mjs';
import { analyserFlux, fusionner, alertesDe, analyserPrim, refPrim, analyserAlertesPrim, ALERTES_MAX } from './transports-tr.mjs';
import { indexer, extraire, chercherArrets, prochains, lignesDuPaquet, plat, proches, regrouper, PROCHAINS } from './transports-gtfs.mjs';
import { preparer as preparerHoraires, prepare, extraireCompact, NON_RANGE, FICHIERS as COMPACT } from './transports-horaires.mjs';

export const RAYON_MAX = 2000, PROCHES_MAX = 30;
export const FICHIER = 'transports.json', MAX_RESEAUX = 4, MAX_SUIVIS = 12, NOM_MAX = 40, CATALOGUE_FRAIS = 12 * 3600000, MAJ_TOUR = 30 * 60000, MAJ_PREMIER = 2 * 60000, CATALOGUE_REPRISE = 60000, RESULTATS = 20;
const ID_SUIVI = /^s[a-f0-9]{8}$/;
// Quotas officiels PRIM par clé (page « Temps réel » de PRIM, lue le 23/12) : prochains passages d'un arrêt 1 000 000 par jour, messages info trafic 20 000 ;
// plafonds de cet appareil bien en dessous (PRIM_JOUR par API, demande du 23/12 : « Ok simplifie »)
export const PRIM_FRAIS = 30000, PRIM_ALERTES_FRAIS = 2 * 60000, PRIM_LIGNES = 3, PRIM_JOUR = { passages: 20000, alertes: 5000 }, PRIM_PAGE = 'https://prim.iledefrance-mobilites.fr/fr', PRIM_CLE = 'prim-cle.txt', CLE_RE = /^[\x21-\x7e]{8,200}$/;
export const TR_FRAIS = 30000, TR_VALIDE = 5 * 60000, TR_REPRISE = 2 * 60000, TR_FLUX_MAX = 6;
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
  const source = { catalogue: d.catalogue || lireCatalogueDistant, telecharger: d.telecharger || telecharger, lireFlux: d.lireFlux || lireFlux, lirePrim: d.lirePrim || lirePrim, lireAlertesPrim: d.lireAlertesPrim || lireAlertesPrim };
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
      try { await fn(travail); dernier = { type: t.type, reseau: t.reseau, suivi: t.suivi || null, ...(t.auto ? { auto: true } : {}), resultat: 'ok', le: maintenant().toISOString() }; if (t.auto) echecsMaj.delete(t.reseau); }
      catch (e) { if (t.auto) echecsMaj.set(t.reseau, t.maj); dernier = { type: t.type, reseau: t.reseau, suivi: t.suivi || null, ...(t.auto ? { auto: true } : {}), resultat: 'echec', motif: String(e && e.message || 'échec').slice(0, 160), le: maintenant().toISOString() }; log('transports :', t.type, 'en échec :', dernier.motif); }
      finally { travail = null; }
    })();
    if (d.attendre) d.attendre(p);
    return enCours();
  }
  // Horaires compacts (étape transports-compact) : préparés une fois par réseau (installation, mise à jour, ou première extraction d'un réseau installé avant),
  // puis chaque arrêt lu en moins d'une seconde ; réseau aux horaires non rangés par course : lecture complète de l'archive, comme avant
  const nonRanges = new Set();
  async function preparerReseau(t, id) {
    const dr = dossierReseau(id);
    t.etape = 'preparation'; t.avance = 0; t.total = null;
    try { await preparerHoraires(path.join(dr, 'gtfs.zip'), dr, (n) => { t.avance = n; }); nonRanges.delete(id); }
    catch (e) {
      for (const f of COMPACT) fs.rmSync(path.join(dr, f), { force: true }); // jamais d'horaires d'une version précédente de l'archive
      nonRanges.add(id); // échec de préparation : jamais bloquant, lecture complète de l'archive (relancée à la prochaine installation ou au redémarrage)
      log('transports : horaires compacts non préparés (' + (e && e.message === NON_RANGE ? NON_RANGE : 'échec') + '), lecture complète');
    }
  }
  async function extraireSuivi(t, s) {
    t.suivi = s.id;
    const dr = dossierReseau(s.reseau);
    if (!prepare(dr) && !nonRanges.has(s.reseau)) await preparerReseau(t, s.reseau);
    t.etape = 'extraction'; t.avance = 0;
    const dep = membres(s.reseau, s.arret), arr = s.vers ? membres(s.reseau, s.vers) : null;
    const p = prepare(dr) ? extraireCompact(dr, dep, arr) : await extraire(path.join(dr, 'gtfs.zip'), dep, (n) => { t.avance = n; }, arr);
    ecrireFichier(path.join(dossierReseau(s.reseau), 'arret-' + s.id + '.json'), p);
    paquets.set(s.reseau + '/' + s.id, p);
  }
  // Catalogue gardé sur cet appareil (12 h : rythme de la vérification automatique des horaires) ; relu à la demande, une fois par minute au plus après un échec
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
  const perime = (s, p) => !p.plans || !p.courses || (p.arret.ids ? p.arret.ids.length : 1) !== nb(s.reseau, s.arret) || (!!s.vers && (p.vers && p.vers.ids ? p.vers.ids.length : 1) !== nb(s.reseau, s.vers));
  const tentes = new Set(); // une tentative par suivi et par démarrage (un échec ne relance pas l'extraction à chaque lecture)
  function regrouperAncien() {
    if (travail) return;
    const s = lire().suivis.find((x) => { if (tentes.has(x.id)) return false; const p = lirePaquet(x); return p && lireIndex(x.reseau) && perime(x, p); });
    if (s) tentes.add(s.id);
    if (s) lancer({ type: 'extraire', reseau: s.reseau, suivi: s.id }, (t) => extraireSuivi(t, s));
  }
  // Temps réel GTFS-RT (étape transports-temps-reel, demande du 23/12) : flux gtfs-rt que le catalogue donne pour le réseau (TR_FLUX_MAX), lus seulement quand les départs
  // sont demandés (GET /api/transports : écran, carte de l'accueil) et pas plus d'une fois par TR_FRAIS ; données gardées TR_VALIDE, au-delà horaires théoriques ;
  // échec : nouvel essai après TR_REPRISE ; réseau sans flux publié : catalogue revu après CATALOGUE_FRAIS. Jamais pour les automatisations seules (cache seulement).
  const trCache = new Map();
  async function rafraichirTr(id) {
    const e = trCache.get(id) || {}; trCache.set(id, e);
    if (e.enCours) return e.enCours;
    e.enCours = (async () => {
      const ancien = e.etat;
      try {
        const cat = await lireCatalogue(false), x = cat.reseaux.find((y) => y.id === id);
        const urls = x ? x.tr.filter((t) => t.format === 'gtfs-rt').map((t) => t.url).slice(0, TR_FLUX_MAX) : [];
        if (!urls.length) { e.etat = 'sans'; e.essai = maintenant().getTime(); e.donnees = null; return; }
        const lus = await Promise.allSettled(urls.map((u) => source.lireFlux(u).then(analyserFlux)));
        const ok = lus.filter((r) => r.status === 'fulfilled').map((r) => r.value);
        e.essai = maintenant().getTime();
        if (!ok.length) { e.etat = 'panne'; const r0 = lus.find((r) => r.status === 'rejected'); e.motif = String(r0 && r0.reason && r0.reason.message || 'échec').slice(0, 80); }
        else { e.etat = 'ok'; e.donnees = fusionner(ok); e.le = e.essai; }
      } catch (err) { e.etat = 'panne'; e.motif = String(err && err.message || 'échec').slice(0, 80); e.essai = maintenant().getTime(); }
      finally { e.enCours = null; if (e.etat !== ancien && (e.etat === 'panne' || ancien === 'panne')) log('transports : temps réel', e.etat === 'panne' ? 'indisponible (' + e.motif + ')' : 'rétabli'); }
    })();
    return e.enCours;
  }
  // -> {etat: ok | panne | sans | attente, donnees | null} ; relancer : lecture en fond si le délai est passé (jamais d'attente pour la réponse)
  function trDe(id, relancer) {
    const e = trCache.get(id), t = maintenant().getTime();
    if (relancer && (!e || (!e.enCours && t - (e.essai || 0) >= (e.etat === 'sans' ? CATALOGUE_FRAIS : e.etat === 'panne' ? TR_REPRISE : TR_FRAIS)))) {
      const p = rafraichirTr(id).catch(() => {}); if (d.attendreTr) d.attendreTr(p);
    }
    const x = trCache.get(id);
    const donnees = x && x.donnees && t - x.le < TR_VALIDE ? x.donnees : null;
    return { etat: !x || !x.etat ? 'attente' : x.etat === 'sans' ? 'sans' : donnees ? 'ok' : x.etat === 'ok' ? 'attente' : 'panne', donnees };
  }
  // Temps réel Île-de-France (étape transports-prim, choix du 23/12 : « Temps réel IDF (PRIM) d'abord ») : prochains passages PRIM de l'arrêt suivi (réseau aux arrêts IDFM:…),
  // avec la clé de l'utilisateur (donnees/prim-cle.txt, 600 : exception de saisie, jamais renvoyée ni journalisée) ; quota PRIM par défaut 1 000 requêtes par jour :
  // PRIM_FRAIS par suivi, PRIM_JOUR.passages au plus par jour (jour de cet appareil), seulement quand les départs sont demandés ; rapprochement par ligne et heure prévue (retardPrim).
  const fichierCle = path.join(racine, PRIM_CLE);
  const lireCle = () => { try { const x = fs.readFileSync(fichierCle, 'utf8').trim(); return CLE_RE.test(x) ? x : null; } catch (e) { return null; } };
  const primCache = new Map();
  const quotas = { passages: { jour: '', n: 0 }, alertes: { jour: '', n: 0 } }; // un quota par API PRIM (prochains passages, messages info trafic)
  const compter = (k) => { const q = quotas[k], j = maintenant().toISOString().slice(0, 10); if (q.jour !== j) { q.jour = j; q.n = 0; } if (q.n >= PRIM_JOUR[k]) return false; q.n++; return true; };
  const aujourdhui = (k) => (quotas[k].jour === maintenant().toISOString().slice(0, 10) ? quotas[k].n : 0);
  // Cadence adaptée au quota (affichage permanent de la carte de l'accueil compris) : PRIM_JOUR requêtes réparties sur 24 h entre les arrêts IDF suivis, ou les lignes
  const suivisIdf = () => Math.max(1, lire().suivis.filter((x) => idf(lirePaquet(x))).length);
  const fraisPassages = () => Math.max(PRIM_FRAIS, Math.ceil(86400000 * suivisIdf() / PRIM_JOUR.passages));
  const idf = (p) => !!(p && Array.isArray(p.quais) && p.quais.some((q) => /^IDFM:/.test(q)));
  const refDe = (p) => refPrim(p.arret.id, (p.quais || []).length > 1);
  async function rafraichirPrim(s, p) {
    const e = primCache.get(s.id) || {}; primCache.set(s.id, e);
    if (e.enCours) return e.enCours;
    e.enCours = (async () => {
      const ancien = e.etat, cle = lireCle(), ref = refDe(p);
      try {
        if (!cle) { e.etat = 'sans_cle'; return; }
        if (!ref) { e.etat = 'sans'; return; }
        if (!compter('passages')) { e.etat = 'quota'; return; }
        e.donnees = analyserPrim(await source.lirePrim(ref, cle)); e.etat = 'ok'; e.le = maintenant().getTime();
      } catch (err) { e.etat = /clé refusée/.test(err && err.message) ? 'cle_refusee' : 'panne'; e.motif = String(err && err.message || 'échec').slice(0, 80); }
      finally { e.essai = maintenant().getTime(); e.enCours = null; if (e.etat !== ancien && ['panne', 'cle_refusee', 'quota'].includes(e.etat)) log('transports : temps réel IDF', e.etat === 'quota' ? 'quota du jour atteint' : 'indisponible (' + e.motif + ')'); }
    })();
    return e.enCours;
  }
  function primDe(s, p, relancer) {
    const e = primCache.get(s.id), t = maintenant().getTime();
    if (relancer && (!e || (!e.enCours && t - (e.essai || 0) >= (e.etat === 'ok' ? fraisPassages() : e.etat === 'quota' ? PRIM_ALERTES_FRAIS : TR_REPRISE)))) { const x = rafraichirPrim(s, p).catch(() => {}); if (d.attendreTr) d.attendreTr(x); }
    if (relancer) alertesIdf(p, s, true);
    const x = primCache.get(s.id);
    const donnees = x && x.donnees && t - x.le < TR_VALIDE ? x.donnees : null;
    return { etat: donnees ? 'ok' : !x || !x.etat || x.etat === 'ok' ? 'attente' : x.etat === 'sans' ? 'sans' : x.etat === 'sans_cle' ? 'sans' : 'panne', donnees, cle_refusee: !!(x && x.etat === 'cle_refusee'), alertes: alertesIdf(p, s, false) };
  }
  // Alertes PRIM (demande du 23/12 : « Ajoute les alertes PRIM ») : messages info trafic des lignes affichables du suivi (PRIM_LIGNES au plus), par ligne, partagés entre suivis,
  // relus toutes les PRIM_ALERTES_FRAIS (ou plus, selon le quota) ; gardés 3 fois ce délai au plus
  const alertesCache = new Map();
  const lignesIdf = (p, s) => (s.lignes && s.lignes.length ? s.lignes : Object.keys(p.lignes)).filter((r) => /^IDFM:C\d{5}$/.test(r)).slice(0, PRIM_LIGNES);
  function alertesIdf(p, s, relancer) {
    const t = maintenant().getTime(), r = [];
    const nLignes = Math.max(1, new Set(lire().suivis.flatMap((x) => { const q = lirePaquet(x); return q && idf(q) ? lignesIdf(q, x) : []; })).size);
    const frais = Math.max(PRIM_ALERTES_FRAIS, Math.ceil(86400000 * nLignes / PRIM_JOUR.alertes));
    for (const route of lignesIdf(p, s)) {
      let e = alertesCache.get(route);
      if (!e) { e = {}; alertesCache.set(route, e); }
      if (relancer && !e.enCours && t - (e.essai || 0) >= (e.etat === 'ok' || e.etat === 'quota' ? frais : TR_REPRISE)) {
        e.enCours = (async () => {
          const cle = lireCle();
          try {
            if (!cle) return;
            if (!compter('alertes')) { e.etat = 'quota'; return; }
            e.liste = analyserAlertesPrim(await source.lireAlertesPrim('line:' + route, cle), (p.lignes[route] && p.lignes[route].court) || '');
            e.etat = 'ok'; e.le = maintenant().getTime();
          } catch (err) { e.etat = 'panne'; }
          finally { e.essai = maintenant().getTime(); e.enCours = null; }
        })();
        if (d.attendreTr) d.attendreTr(e.enCours);
      }
      if (e.liste && t - e.le < 3 * frais) r.push(...e.liste);
    }
    const vus = new Set();
    return r.filter((a) => { const k = a.titre + '|' + a.texte; if (vus.has(k)) return false; vus.add(k); return true; }).slice(0, ALERTES_MAX);
  }
  const tempsReelDe = (s, p, relancer) => (idf(p) && lireCle() ? primDe(s, p, relancer) : trDe(s.reseau, relancer));
  function enregistrerCle(b) {
    const cle = b && typeof b.cle === 'string' ? b.cle.trim() : '';
    if (!CLE_RE.test(cle)) throw new HttpError(400, 'Clé PRIM invalide : collez la clé API de votre compte PRIM.');
    ecrireSecret(fichierCle, cle);
    primCache.clear(); alertesCache.clear();
    log('transports : clé PRIM enregistrée');
    return { prim: etatPrim() };
  }
  function retirerCle(b) {
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation manquante.');
    fs.rmSync(fichierCle, { force: true }); primCache.clear(); alertesCache.clear();
    log('transports : clé PRIM retirée');
    return { prim: etatPrim() };
  }
  function etatPrim() {
    const c = lire(), refusee = [...primCache.values()].some((e) => e.etat === 'cle_refusee');
    return { cle: !!lireCle(), idf: c.suivis.some((s) => idf(lirePaquet(s))) || c.reseaux.some((r) => { const x = lireIndex(r.id); return !!(x && x.arrets.length && /^IDFM:/.test(x.arrets[0].id)); }),
      etat: refusee ? 'cle_refusee' : aujourdhui('passages') >= PRIM_JOUR.passages ? 'quota' : null, appels_jour: aujourdhui('passages'), alertes_jour: aujourdhui('alertes'), max_jour: PRIM_JOUR.passages, page: PRIM_PAGE };
  }
  // demandes : destinations des widgets compacts affichés ([{suivi, direction}], demandesDe) -> suivi.destinations [{direction, departs}] (filtre de lignes du suivi gardé, sa direction remplace les autres)
  function transports(demandes = []) {
    regrouperAncien();
    const c = lire(), m = maintenant();
    const suivis = c.suivis.map((s) => {
      const r = c.reseaux.find((x) => x.id === s.reseau), p = lirePaquet(s);
      const base = { id: s.id, nom: s.nom, reseau: r ? r.titre : '', arret: p ? p.arret.nom : null, vers: p && p.vers ? p.vers.nom : null };
      if (travail && (travail.suivi === s.id || (travail.type === 'installer' && travail.reseau === s.reseau))) return { ...base, etat: 'en_cours', departs: [] };
      if (!p) return { ...base, etat: dernier && dernier.suivi === s.id && dernier.resultat === 'echec' ? 'panne' : 'absent', departs: [] };
      const tr = tempsReelDe(s, p, true);
      const departs = prochains(p, m, s, PROCHAINS, tr.donnees), plans = {}; // plans des seules lignes et directions affichées (demande du 22/12)
      for (const x of departs) if (p.plans && p.plans[x.plan]) plans[x.plan] = p.plans[x.plan];
      const routes = new Set((s.lignes && s.lignes.length ? s.lignes : Object.keys(p.lignes)));
      const alertes = tr.alertes ? tr.alertes : tr.donnees && tr.donnees.alertes ? alertesDe(tr.donnees, m, routes, new Set(p.quais || [p.arret.id]), new Set(), p.lignes) : [];
      const destinations = demandes.filter((x) => x.suivi === s.id).map((x) => ({ direction: x.direction, departs: prochains(p, m, { lignes: s.lignes, directions: [x.direction] }, PROCHAINS, tr.donnees).map(({ plan, ...y }) => y) }));
      return { ...base, etat: 'pret', departs, ...(destinations.length ? { destinations } : {}), plans, temps_reel: tr.etat, alertes, ...(tr.cle_refusee ? { cle_refusee: true } : {}) };
    });
    return { suivis, attribution: ATTRIBUTION, lisible: c.lisible, time: m.toISOString() };
  }
  // Condition d'automatisation : minutes jusqu'au prochain départ d'un arrêt suivi (filtre du suivi ; ligne : remplace son filtre de lignes) ; undefined si inconnu
  function prochainDepart(id, ligne) {
    const s = lire().suivis.find((x) => x.id === id);
    if (!s || (travail && (travail.suivi === s.id || (travail.type === 'installer' && travail.reseau === s.reseau)))) return undefined;
    const p = lirePaquet(s);
    if (!p) return undefined;
    const x = prochains(p, maintenant(), ligne ? { lignes: [ligne], directions: s.directions } : s, 3, tempsReelDe(s, p, false).donnees).find((y) => !y.supprime);
    return x ? x.dans : undefined;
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
      catalogue: catalogue ? { maj_le: catalogue.maj_le, nombre: catalogue.reseaux.length } : null, verification_h: CATALOGUE_FRAIS / 3600000,
      travail: enCours(), dernier, prim: etatPrim(), max_reseaux: MAX_RESEAUX, max_suivis: MAX_SUIVIS, attribution: ATTRIBUTION, lisible: c.lisible,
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
  async function installer(b, auto = false) {
    const id = b && b.id;
    if (typeof id !== 'string' || !ID_RESEAU.test(id)) throw new HttpError(400, 'Réseau invalide.');
    const c = lire();
    if (!c.lisible) throw new HttpError(409, ILLISIBLE);
    if (!c.reseaux.some((r) => r.id === id) && c.reseaux.length >= MAX_RESEAUX) throw new HttpError(400, MAX_RESEAUX + ' réseaux au plus : retirez-en un.');
    const cat = await lireCatalogue(false), x = cat.reseaux.find((r) => r.id === id);
    if (!x) throw new HttpError(404, 'Réseau introuvable : relancez la recherche.');
    return { travail: lancer({ type: 'installer', reseau: id, ...(auto ? { auto: true, maj: x.gtfs.maj } : {}) }, async (t) => {
      const dr = dossierReseau(id); preparer(dr);
      t.etape = 'telechargement'; t.total = x.gtfs.taille;
      await source.telecharger(x.gtfs.url, path.join(dr, 'gtfs.zip'), { avance: (n) => { t.avance = n; } });
      t.etape = 'index'; t.avance = 0; t.total = null;
      const ix = await indexer(path.join(dr, 'gtfs.zip'));
      if (!ix.arrets.length) throw new Error('aucun arrêt dans ce réseau');
      ecrireFichier(path.join(dr, 'index.json'), ix); index.delete(id); garder(id, ix);
      await preparerReseau(t, id);
      const c2 = lire(), r = { id, titre: x.titre, maj_le: maintenant().toISOString(), gtfs_maj: x.gtfs.maj };
      ecrire({ ...c2, reseaux: c2.reseaux.some((y) => y.id === id) ? c2.reseaux.map((y) => (y.id === id ? r : y)) : [...c2.reseaux, r] });
      log('transports : réseau installé,', ix.arrets.length, 'arrêts');
      for (const s of c2.suivis.filter((y) => y.reseau === id)) { paquets.delete(id + '/' + s.id); await extraireSuivi(t, s); }
    }) };
  }
  // Mise à jour automatique (demande du 23/12 : « une vérification et une installation des mises à jour des réseaux téléchargés doit se faire automatiquement,
  // toutes les 12 h par exemple ») : catalogue relu quand il a 12 h (CATALOGUE_FRAIS) ; réseau installé dont la date des horaires publiée a changé : réinstallé comme
  // par « Mettre à jour » (un à la fois, jamais pendant une autre opération) ; échec : pas de nouvel essai pour cette même version avant le prochain démarrage.
  const echecsMaj = new Map();
  async function verifierMaj() {
    const c = lire();
    if (travail || !c.lisible || !c.reseaux.length) return null;
    let cat;
    try { cat = await lireCatalogue(false); } catch { return null; }
    for (const r of c.reseaux) {
      const x = cat.reseaux.find((y) => y.id === r.id);
      if (!x || !x.gtfs.maj || x.gtfs.maj === r.gtfs_maj || echecsMaj.get(r.id) === x.gtfs.maj) continue;
      log('transports : nouveaux horaires publiés, mise à jour automatique');
      try { await installer({ id: r.id }, true); return r.id; } catch { return null; }
    }
    return null;
  }
  let minuteries = null;
  function demarrerMaj() {
    if (minuteries) return;
    const a = setTimeout(verifierMaj, MAJ_PREMIER), b = setInterval(verifierMaj, MAJ_TOUR);
    if (a.unref) a.unref(); if (b.unref) b.unref();
    minuteries = [a, b];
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
  // Cache effaçable (étape vider-cache) : catalogue, et archive d'un réseau seulement si ses horaires compacts sont complets (jamais relue ensuite ; retéléchargée à la mise à jour)
  function fichiersCache() {
    return { occupe: !!travail, archives: lire().reseaux.map((r) => dossierReseau(r.id)).filter(prepare).map((dr) => path.join(dr, 'gtfs.zip')), catalogue: [path.join(dossier, 'catalogue.json')] };
  }
  const oublierCatalogue = () => { catalogue = null; };
  return { fichiersCache, oublierCatalogue, transports, rafraichirTr, enregistrerCle, retirerCle, prochainDepart, pourConditions, reglage, chercherReseaux, installer, verifierMaj, demarrerMaj, retirer, arrets, autour, suivi, retirerSuivi, enCours };
}

let inst = null;
const m = () => { if (!inst) { inst = creerTransports(); inst.demarrerMaj(); } return inst; };
const depart = setTimeout(() => m(), MAJ_PREMIER); if (depart.unref) depart.unref(); // vérification automatique même si rien n'affiche les transports
export const transports = () => m().transports();
// GET /api/transports?dest=<suivi>~<direction> (répété, DEMANDES_MAX au plus, doublons et formes invalides ignorés) -> [{suivi, direction}]
export const DEMANDES_MAX = 24;
export function demandesDe(url) {
  const l = [...new Set(new URL(String(url), 'http://x').searchParams.getAll('dest'))].map((x) => ({ suivi: x.slice(0, 9), sep: x[9], direction: x.slice(10) }));
  return l.filter((x) => ID_SUIVI.test(x.suivi) && x.sep === '~' && x.direction.length >= 1 && x.direction.length <= 120).slice(0, DEMANDES_MAX).map(({ suivi, direction }) => ({ suivi, direction }));
}
export const prochainDepart = (id, ligne) => m().prochainDepart(id, ligne);
export const suivisPourConditions = () => m().pourConditions();
export const fichiersCache = () => m().fichiersCache();
export const oublierCatalogue = () => m().oublierCatalogue();
export const routes = [
  ['GET', '/api/transports', async (c) => m().transports(demandesDe(c.req.url)), { droit: 'usage' }],
  ['GET', '/api/transports/reglage', async () => m().reglage(), { droit: 'admin' }],
  ['POST', '/api/transports/reseaux', async (c) => m().chercherReseaux(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/reseau', async (c) => m().installer(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/reseau/retirer', async (c) => m().retirer(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/arrets', async (c) => m().arrets(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/autour', async (c) => m().autour(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/suivi', async (c) => m().suivi(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/suivi/retirer', async (c) => m().retirerSuivi(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/prim', async (c) => m().enregistrerCle(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/transports/prim/retirer', async (c) => m().retirerCle(await c.corps()), { droit: 'admin' }],
];
// FIN
