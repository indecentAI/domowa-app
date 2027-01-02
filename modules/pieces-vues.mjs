// @zone pieces | Vue personnalisée des pièces (V2.3 étape pieces-vues-donnees ; V2.4 étape piece-tuiles : tuiles de la pièce) : donnees/pieces-vues.json {v: 1, pieces: {pieceId: {blocs: [{id, element?, cap?, panneau?, x?, y?, l?, h?} | {widget: 'meteo' | 'transports', format, x?, y?, l?, h?}]}}} (tuiles de la vue d'une pièce, de tout équipement, de la pièce ou non : sa tuile, son panneau de commande (panneau: true) ou une capacité seule ; commun à tous les appareils ; sans secret) ; GET /api/pieces-vues (Usage), POST /api/pieces-vues {piece, blocs} (Admin ; blocs vides = entrée retirée) ; oublierVue (pièce supprimée) et deplacerVue (pièce locale créée dans le hub) pour modules/pieces-gestion.mjs ; analyser et valider purs (essais banc/unitaires/pieces-vues.test.mjs).
import { HttpError } from '../core/http.mjs';
import { log, lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { ID_RE } from '../core/modele.mjs';
import { secrete, privee } from '../core/capacites.mjs';

const FICHIER = 'pieces-vues.json';
// Plafond : V2.4 étape piece-tuiles (demande du 05/12 : « toutes les tuiles à sa guise », panneau des tuiles qui défile) 24 tuiles par pièce (8 en V2.3 : une version
// précédente lit les 8 premières) ; pièces gardées
export const MAX_BLOCS = 24, MAX_PIECES = 100;
// V2.4 étape piece-widgets (demande du 05/12 : « interface de widget équivalente à l'accueil d'Android ») : place d'un widget sur une grille de COLONNES colonnes,
// en cases : x (colonne, 0..COLONNES-1), y (rang, 0..RANGS-1), l (largeur), h (hauteur, 1..HAUT_MAX) ; les quatre ensemble ou aucun (absents : placé d'office par le client)
export const COLONNES = 4, RANGS = 60, HAUT_MAX = 12;
// Corps d'un POST : pire cas (MAX_BLOCS blocs aux champs les plus longs) sous cette taille, vérifié par l'essai unitaire
export const CORPS_VUES = 16384;
// Identifiant d'équipement : même forme que CLE_RE de modules/equipements.mjs (vérifié par l'essai unitaire) ; élément et capacité : mêmes bornes que POST /api/equipements/:id/capacite
export const EQ_RE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
const CAP_RE = /^[a-z_]{1,40}$/;
const elementValide = (s) => typeof s === 'string' && s.length >= 1 && s.length <= 200 && !/[\u0000-\u001f\u007f]/.test(s);
export const DIRECTION_MAX = 120;
const directionValide = (s) => elementValide(s) && s.length <= DIRECTION_MAX;
const pieceValide = (p) => typeof p === 'string' && ID_RE.test(p) && p !== '__proto__';
const objet = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
export const vide = () => ({ v: 1, pieces: {} });
export const ILLISIBLE = 'Widgets des pièces illisibles sur le serveur (pieces-vues.json) : rien n\'a été enregistré.';

// Bloc -> {id} (tuile de l'équipement), {id, panneau: true} (son panneau de commande), {id, element, cap} (capacité seule) ou null ; capacité secrète (code d'appairage)
// ou privée (localisation, GPS) : jamais en tuile (règle « Données sensibles ») ; panneau avec une capacité : invalide. Bloc d'un autre genre (widget à venir : horloge…) : null ici.
// Étape meteo-widget (demande du 17/12 : « 3 différents : 1 complet, 1 compact, et 1 très compact ») : widget sans équipement {widget: 'meteo', format} (WIDGETS ;
// lu par meteo() de modules/meteo.mjs, rien de plus côté serveur) ; ignoré (perdu s'il réécrit le fichier) par une version précédente.
export const WIDGETS = Object.freeze({ meteo: Object.freeze(['complet', 'compact', 'compact-heures', 'tres-compact']), transports: Object.freeze(['complet', 'compact']) });
function bloc(b) {
  if (objet(b) && b.widget !== undefined) {
    const f = Object.prototype.hasOwnProperty.call(WIDGETS, b.widget) ? WIDGETS[b.widget] : null;
    // lieu? (étape meteo-lieux) : identifiant d'un lieu météo (ID_LIEU de modules/meteo.mjs), absent = lieu principal ; lieu supprimé : le client l'affiche « introuvable »
    const lieu = b.lieu === undefined ? null : b.widget === 'meteo' && typeof b.lieu === 'string' && /^l[a-z0-9]{3,11}$/.test(b.lieu) ? b.lieu : false;
    // Étape meteo-villes (demande du 17/12 : « inutile d'avoir de limite dans le nombre de widgets de même type » ; « le widget attend, dès son initialisation, la ville
    // qu'il doit afficher ») : n? = identifiant propre du widget (/^w[a-z0-9]{3,11}$/, tiré par le client) : plusieurs widgets du même format et du même lieu ;
    // choix: true = ville à choisir (jamais avec lieu) ; ni lieu ni choix = lieu principal (widgets d'avant)
    const n = b.n === undefined ? null : typeof b.n === 'string' && /^w[a-z0-9]{3,11}$/.test(b.n) ? b.n : false;
    const choix = b.choix === undefined ? null : b.choix === true && b.widget === 'meteo' && !lieu ? true : false;
    // Widgets « Transports » (demande du 01/01) : compact = arrêt suivi (suivi, ID_SUIVI de modules/transports.mjs) et sa direction (absente : toutes, ou l'arrivée de l'itinéraire) ; complet : suivi
    // facultatif (arrêt montré d'office, chaque écran peut en choisir un autre), jamais de direction ; suivi retiré depuis : le client le dit
    const transports = b.widget === 'transports', compact = transports && b.format === 'compact';
    const suivi = b.suivi === undefined ? (compact ? false : null) : transports && typeof b.suivi === 'string' && /^s[0-9a-f]{8}$/.test(b.suivi) ? b.suivi : false;
    const direction = b.direction === undefined ? null : compact && directionValide(b.direction) ? b.direction : false;
    return f && f.includes(b.format) && lieu !== false && n !== false && choix !== false && suivi !== false && direction !== false && b.id === undefined && b.cap === undefined && b.element === undefined && b.panneau === undefined
      ? { widget: b.widget, format: b.format, ...(n ? { n } : {}), ...(lieu ? { lieu } : {}), ...(choix ? { choix } : {}), ...(suivi ? { suivi } : {}), ...(direction ? { direction } : {}) } : null;
  }
  if (!objet(b) || typeof b.id !== 'string' || !EQ_RE.test(b.id)) return null;
  const aCap = b.cap !== undefined && b.cap !== null, aEl = b.element !== undefined && b.element !== null, aPan = b.panneau !== undefined && b.panneau !== null && b.panneau !== false;
  if (aPan) return b.panneau === true && !aCap && !aEl ? { id: b.id, panneau: true } : null;
  if (!aCap && !aEl) return { id: b.id };
  if (!aCap || !aEl || typeof b.cap !== 'string' || !CAP_RE.test(b.cap) || !elementValide(b.element)) return null;
  if (secrete(b.cap) || privee(b.cap)) return null;
  return { id: b.id, element: b.element, cap: b.cap };
}
const entier = (v, min, max) => Number.isInteger(v) && v >= min && v <= max;
// Place {x, y, l, h} valide ou null (les quatre ensemble, dans la grille)
function place(b) {
  if (!entier(b.x, 0, COLONNES - 1) || !entier(b.y, 0, RANGS - 1) || !entier(b.l, 1, COLONNES) || !entier(b.h, 1, HAUT_MAX) || b.x + b.l > COLONNES) return null;
  return { x: b.x, y: b.y, l: b.l, h: b.h };
}
const PLACE = ['x', 'y', 'l', 'h'];
const aPlace = (b) => PLACE.some((k) => b[k] !== undefined && b[k] !== null);
// Bloc avec sa place (lecture tolérante : place invalide oubliée, le bloc gardé ; validation stricte : refus dans valider)
function blocPlace(b) {
  const r = bloc(b);
  if (!r || !aPlace(b)) return r;
  const p = place(b);
  return p ? Object.assign(r, p) : r;
}
const cleBloc = (b) => (b.widget ? (b.n ? '\u0003' + b.n : '\u0002' + b.widget + '\u0001' + b.format + '\u0001' + (b.lieu || '')) : b.id + '\u0001' + (b.element || '') + '\u0001' + (b.cap || '') + (b.panneau ? '\u0001p' : ''));
// Liste de blocs lue avec tolérance : invalides et doublons ignorés, MAX_BLOCS au plus
function blocs(l) {
  const r = [], vu = new Set();
  for (const x of Array.isArray(l) ? l : []) {
    const b = blocPlace(x);
    if (!b || vu.has(cleBloc(b))) continue;
    vu.add(cleBloc(b)); r.push(b);
    if (r.length >= MAX_BLOCS) break;
  }
  return r;
}
// Contenu du fichier (valeur JSON déjà lue, ou undefined s'il est absent) -> {vues, lisible} : absent = vide ; autre chose qu'un objet = illisible ;
// pièces invalides, entrées sans bloc utilisable ignorées, MAX_PIECES au plus
export function analyser(j) {
  if (j === undefined) return { vues: vide(), lisible: true };
  if (!objet(j)) return { vues: vide(), lisible: false };
  const r = vide(), p = objet(j.pieces) ? j.pieces : {};
  for (const id of Object.keys(p)) {
    if (!pieceValide(id) || !objet(p[id])) continue;
    const l = blocs(p[id].blocs);
    if (!l.length) continue;
    r.pieces[id] = { blocs: l };
    if (Object.keys(r.pieces).length >= MAX_PIECES) break;
  }
  return { vues: r, lisible: true };
}
// Corps d'un POST /api/pieces-vues {piece, blocs} : validation stricte (400) ; rend {piece, blocs}
export function valider(corps) {
  if (!objet(corps)) throw new HttpError(400, 'Vue invalide.');
  for (const k of Object.keys(corps)) if (k !== 'piece' && k !== 'blocs') throw new HttpError(400, 'Réglage inconnu.');
  if (!pieceValide(corps.piece)) throw new HttpError(400, 'Pièce invalide.');
  if (!Array.isArray(corps.blocs)) throw new HttpError(400, 'Widgets invalides.');
  if (corps.blocs.length > MAX_BLOCS) throw new HttpError(400, MAX_BLOCS + ' widgets au plus par pièce.');
  const vu = new Set(), l = [];
  for (const x of corps.blocs) {
    if (objet(x)) for (const k of Object.keys(x)) if (!['id', 'element', 'cap', 'panneau', 'widget', 'format', 'lieu', 'n', 'choix', 'suivi', 'direction'].concat(PLACE).includes(k)) throw new HttpError(400, 'Widget invalide.');
    if (objet(x) && typeof x.cap === 'string' && (secrete(x.cap) || privee(x.cap))) throw new HttpError(400, 'Cette capacité ne peut pas devenir un widget (donnée sensible).');
    const b = bloc(x);
    if (!b) throw new HttpError(400, 'Widget invalide.');
    if (aPlace(x)) { const p = place(x); if (!p) throw new HttpError(400, 'Place de widget invalide.'); Object.assign(b, p); }
    if (vu.has(cleBloc(b))) throw new HttpError(400, 'Widget en double.');
    vu.add(cleBloc(b)); l.push(b);
  }
  return { piece: corps.piece, blocs: l };
}

function lire() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'illisible') return { vues: vide(), lisible: false };
  const a = analyser(r.etat === 'ok' ? r.valeur : undefined);
  if (!a.lisible) signalerIllisible(FICHIER);
  return a;
}
const reponse = (x) => x.lisible
  ? { pieces: x.vues.pieces, lisible: true, max: MAX_BLOCS, time: new Date().toISOString() }
  : { pieces: {}, lisible: false, motif: ILLISIBLE, max: MAX_BLOCS, time: new Date().toISOString() };

// Pièce supprimée (pieces-gestion.mjs) : son entrée retirée ; pièce locale créée dans le hub : entrée reprise sous son nouvel identifiant.
// Fichier absent ou sans entrée : rien d'écrit ; illisible : jamais réécrit (journal une fois) ; erreur d'écriture journalisée, jamais levée (l'opération sur le hub est faite)
function changer(fn, quoi) {
  try {
    const x = lire();
    if (!x.lisible) return;
    if (fn(x.vues.pieces)) ecrireJson(FICHIER, x.vues);
  } catch (e) { log('pieces : vue de la pièce non mise à jour après', quoi); }
}
export function oublierVue(id) {
  changer((p) => { if (!Object.prototype.hasOwnProperty.call(p, id)) return false; delete p[id]; return true; }, 'la suppression');
}
export function deplacerVue(ancien, nouveau) {
  if (!pieceValide(nouveau) || ancien === nouveau) return;
  changer((p) => {
    if (!Object.prototype.hasOwnProperty.call(p, ancien)) return false;
    if (!p[nouveau]) p[nouveau] = p[ancien];
    delete p[ancien]; return true;
  }, 'la création dans le hub');
}

export const routes = [
  ['GET', '/api/pieces-vues', async () => reponse(lire())],
  ['POST', '/api/pieces-vues', async (c) => {
    const e = valider(await c.corps());
    const x = lire();
    if (!x.lisible) throw new HttpError(409, ILLISIBLE);
    const p = x.vues.pieces;
    if (e.blocs.length) {
      if (!p[e.piece] && Object.keys(p).length >= MAX_PIECES) throw new HttpError(409, MAX_PIECES + ' pièces personnalisées au plus.');
      p[e.piece] = { blocs: e.blocs };
    } else delete p[e.piece];
    ecrireJson(FICHIER, x.vues);
    return reponse(x);
  }, { droit: 'admin', corps: CORPS_VUES }],
];
// FIN
