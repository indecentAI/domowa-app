// @zone pieces | Vue personnalisée des pièces (V2.3 étape pieces-vues-donnees) : donnees/pieces-vues.json {v: 1, pieces: {pieceId: {blocs: [{id, element?, cap?}]}}} (raccourcis de la vue d'une pièce : un équipement entier, ou une capacité seule ; commun à tous les appareils ; sans secret) ; GET /api/pieces-vues (Usage), POST /api/pieces-vues {piece, blocs} (Admin ; blocs vides = entrée retirée) ; oublierVue (pièce supprimée) et deplacerVue (pièce locale créée dans le hub) pour modules/pieces-gestion.mjs ; analyser et valider purs (essais banc/unitaires/pieces-vues.test.mjs).
import { HttpError } from '../core/http.mjs';
import { log, lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { ID_RE } from '../core/modele.mjs';
import { secrete, privee } from '../core/capacites.mjs';

const FICHIER = 'pieces-vues.json';
// Plafond (décision D2 du 28/11 : blocs de taille fixe, la vue d'une pièce tient sans défilement en 1280x800 et 1024x600) ; pièces gardées
export const MAX_BLOCS = 8, MAX_PIECES = 100;
// Corps d'un POST : pire cas (MAX_BLOCS blocs aux champs les plus longs) sous cette taille, vérifié par l'essai unitaire
export const CORPS_VUES = 8192;
// Identifiant d'équipement : même forme que CLE_RE de modules/equipements.mjs (vérifié par l'essai unitaire) ; élément et capacité : mêmes bornes que POST /api/equipements/:id/capacite
export const EQ_RE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
const CAP_RE = /^[a-z_]{1,40}$/;
const elementValide = (s) => typeof s === 'string' && s.length >= 1 && s.length <= 200 && !/[\u0000-\u001f\u007f]/.test(s);
const pieceValide = (p) => typeof p === 'string' && ID_RE.test(p) && p !== '__proto__';
const objet = (x) => !!x && typeof x === 'object' && !Array.isArray(x);
export const vide = () => ({ v: 1, pieces: {} });
export const ILLISIBLE = 'Vues des pièces illisibles sur le serveur (pieces-vues.json) : rien n\'a été enregistré.';

// Bloc -> {id, element?, cap?} ou null ; capacité secrète (code d'appairage) ou privée (localisation, GPS) : jamais en raccourci (règle « Données sensibles »)
function bloc(b) {
  if (!objet(b) || typeof b.id !== 'string' || !EQ_RE.test(b.id)) return null;
  const aCap = b.cap !== undefined && b.cap !== null, aEl = b.element !== undefined && b.element !== null;
  if (!aCap && !aEl) return { id: b.id };
  if (!aCap || !aEl || typeof b.cap !== 'string' || !CAP_RE.test(b.cap) || !elementValide(b.element)) return null;
  if (secrete(b.cap) || privee(b.cap)) return null;
  return { id: b.id, element: b.element, cap: b.cap };
}
const cleBloc = (b) => b.id + '\u0001' + (b.element || '') + '\u0001' + (b.cap || '');
// Liste de blocs lue avec tolérance : invalides et doublons ignorés, MAX_BLOCS au plus
function blocs(l) {
  const r = [], vu = new Set();
  for (const x of Array.isArray(l) ? l : []) {
    const b = bloc(x);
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
  if (!Array.isArray(corps.blocs)) throw new HttpError(400, 'Raccourcis invalides.');
  if (corps.blocs.length > MAX_BLOCS) throw new HttpError(400, MAX_BLOCS + ' raccourcis au plus par pièce.');
  const vu = new Set(), l = [];
  for (const x of corps.blocs) {
    if (objet(x)) for (const k of Object.keys(x)) if (!['id', 'element', 'cap'].includes(k)) throw new HttpError(400, 'Raccourci invalide.');
    if (objet(x) && typeof x.cap === 'string' && (secrete(x.cap) || privee(x.cap))) throw new HttpError(400, 'Cette capacité ne peut pas devenir un raccourci (donnée sensible).');
    const b = bloc(x);
    if (!b) throw new HttpError(400, 'Raccourci invalide.');
    if (vu.has(cleBloc(b))) throw new HttpError(400, 'Raccourci en double.');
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
