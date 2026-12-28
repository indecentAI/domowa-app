// @zone plan | Plan des pieces (layout.json {piece: {appareil: {x, y, r?}}}, positions 0-100 %) : GET et POST /api/layout ; dimensions en metres (pieces-volume.json) : GET et POST /api/volumes ; expose lireLayout (ordre d'envoi des commandes groupees), nettoyer, CORPS_LAYOUT, dimensions, depuisRapport, VOLUME_BORNES, VOLUME_DEFAUT.
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { ID_RE } from '../core/modele.mjs';

// V2.4 etape piece-plan : tout le materiel d'une piece sur son plan. Cle : identifiant d'appareil (ID_RE : lampe, prise, appareil independant) ou d'equipement
// (EQ_RE, « adaptateur:idNatif » comme modules/equipements.mjs) ; r : 90 ecrit par une version precedente (rectangle pivote du plan a plat), garde tel quel. MAX_POSITIONS par piece ;
// corps de POST borne par CORPS_LAYOUT (pire cas : MAX_POSITIONS cles d'equipement de 201 caracteres, verifie par banc/unitaires/plan.test.mjs).
// Une version precedente lit x et y et ignore r (elle le perd seulement si elle reecrit la piece).
export const EQ_RE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
export const MAX_POSITIONS = 80;
export const CORPS_LAYOUT = 24 * 1024;
export function nettoyer(pos) {
  if (!pos || typeof pos !== 'object' || Array.isArray(pos)) throw new HttpError(400, 'Positions invalides.');
  const keys = Object.keys(pos);
  if (keys.length > MAX_POSITIONS) throw new HttpError(400, 'Trop de positions.');
  const clean = {};
  for (const k of keys) {
    const v = pos[k];
    if (!(ID_RE.test(k) || EQ_RE.test(k)) || k === '__proto__' || !v || typeof v.x !== 'number' || typeof v.y !== 'number' ||
        !(v.x >= 0 && v.x <= 100 && v.y >= 0 && v.y <= 100) || (v.r !== undefined && v.r !== 0 && v.r !== 90)) throw new HttpError(400, 'Position invalide.');
    clean[k] = { x: Math.round(v.x * 10) / 10, y: Math.round(v.y * 10) / 10 };
    if (v.r === 90) clean[k].r = 90;
  }
  return clean;
}

// V2.3 etape donnees-durables : layout.json illisible (vide, JSON invalide, autre chose qu'un objet) = plan sans position enregistree (lisible false, motif),
// jamais reecrit, POST refuse (409 ILLISIBLE) ; absent = plan vide.
const ILLISIBLE = 'Plan des pièces illisible sur le serveur (layout.json) : rien n\'a été enregistré.';
function lireFichier() {
  const r = lireStrict('layout.json');
  if (r.etat === 'absent') return { layout: {}, lisible: true };
  if (r.etat === 'ok' && r.valeur && typeof r.valeur === 'object' && !Array.isArray(r.valeur)) return { layout: r.valeur, lisible: true };
  if (r.etat === 'ok') signalerIllisible('layout.json');
  return { layout: {}, lisible: false };
}
export const lireLayout = () => lireFichier().layout;

// Etape piece-volume (demande du 28/12) : piece en volume. Dimensions en metres : l (longueur, axe x du plan), p (largeur, axe y), h (hauteur) ; les positions de layout.json restent
// des % de la longueur et de la largeur. donnees/pieces-volume.json {v: 1, pieces: {piece: {l, p, h}}} : fichier a part (une version precedente l'ignore et garde layout.json et
// plans.json) ; illisible : jamais reecrit, POST refuse (409) ; 50 pieces au plus ; cle inconnue d'une piece gardee a la reecriture (version suivante) ; entree retiree a la
// suppression de la piece (pieces-gestion.mjs). Piece sans dimensions : DEFAUT, ou la meme surface au rapport de plans.json (rapport largeur / hauteur d'une version precedente, lu seulement).
export const VOLUME_BORNES = { l: [1, 20], p: [1, 20], h: [1.8, 6] };
export const VOLUME_DEFAUT = { l: 5, p: 4, h: 2.5 };
const cm = (v) => Math.round(v * 100) / 100;
/** Dimensions lues d'une valeur quelconque : {l, p, h} au centimetre, null si l'une manque ou sort des bornes. */
export function dimensions(v) {
  if (!v || typeof v !== 'object') return null;
  const o = /** @type {Record<string, number>} */ ({});
  for (const [k, [min, max]] of Object.entries(VOLUME_BORNES)) { if (typeof v[k] !== 'number' || !(v[k] >= min && v[k] <= max)) return null; o[k] = cm(v[k]); }
  return { l: o.l, p: o.p, h: o.h };
}
/** Rapport largeur / hauteur d'une version precedente -> dimensions de meme surface que VOLUME_DEFAUT, dans les bornes. */
export function depuisRapport(ratio) {
  const [min, max] = VOLUME_BORNES.l, s = VOLUME_DEFAUT.l * VOLUME_DEFAUT.p, borne = (v) => cm(Math.min(max, Math.max(min, v)));
  return { l: borne(Math.sqrt(s * ratio)), p: borne(Math.sqrt(s / ratio)), h: VOLUME_DEFAUT.h };
}
const VOLUMES_ILLISIBLE = 'Dimensions des pièces illisibles sur le serveur (pieces-volume.json) : rien n\'a été enregistré.';
const objet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const cleOk = (k) => ID_RE.test(k) && k !== '__proto__';
function lireParPiece(fichier) { // {v: 1, pieces: {piece: objet}} : entrees brutes
  const r = lireStrict(fichier);
  if (r.etat === 'absent') return { pieces: {}, lisible: true };
  if (r.etat === 'ok' && objet(r.valeur) && r.valeur.v === 1 && objet(r.valeur.pieces)) {
    return { pieces: Object.fromEntries(Object.entries(r.valeur.pieces).filter(([k, e]) => cleOk(k) && objet(e))), lisible: true };
  }
  if (r.etat === 'ok') signalerIllisible(fichier);
  return { pieces: {}, lisible: false };
}
function volumes(brut) {
  const o = {}, anciens = lireParPiece('plans.json').pieces;
  for (const k of Object.keys(anciens)) { const r = anciens[k].ratio; if (typeof r === 'number' && r > 0 && r < 100) o[k] = depuisRapport(r); }
  for (const k of Object.keys(brut)) { const d = dimensions(brut[k]); if (d) o[k] = d; }
  return o;
}

export const routes = [
  ['GET', '/api/layout', async () => { const f = lireFichier(); return f.lisible ? { layout: f.layout } : { layout: {}, lisible: false, motif: ILLISIBLE }; }],
  ['POST', '/api/layout', async (c) => {
    const body = await c.corps();
    const room = body.room;
    if (typeof room !== 'string' || !ID_RE.test(room) || room === '__proto__') throw new HttpError(400, 'Pièce invalide.');
    const clean = nettoyer(body.positions), keys = Object.keys(clean);
    const f = lireFichier();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const layout = f.layout;
    if (keys.length) {
      if (!layout[room] && Object.keys(layout).length >= 50) throw new HttpError(400, 'Trop de pièces.');
      layout[room] = clean;
    } else delete layout[room];
    ecrireJson('layout.json', layout);
    return { layout };
  }, { droit: 'admin', corps: CORPS_LAYOUT }],
  ['GET', '/api/volumes', async () => { const f = lireParPiece('pieces-volume.json'), r = { volumes: volumes(f.pieces), defaut: VOLUME_DEFAUT, bornes: VOLUME_BORNES }; return f.lisible ? r : { ...r, lisible: false, motif: VOLUMES_ILLISIBLE }; }],
  // {room, l, p, h} (metres) : dimensions de la piece
  ['POST', '/api/volumes', async (c) => {
    const body = await c.corps(), room = body.room, d = dimensions(body);
    if (typeof room !== 'string' || !cleOk(room)) throw new HttpError(400, 'Pièce invalide.');
    if (!d) throw new HttpError(400, 'Dimensions invalides : longueur et largeur de 1 à 20 m, hauteur de 1,8 à 6 m.');
    const f = lireParPiece('pieces-volume.json');
    if (!f.lisible) throw new HttpError(409, VOLUMES_ILLISIBLE);
    if (!Object.hasOwn(f.pieces, room) && Object.keys(f.pieces).length >= 50) throw new HttpError(400, 'Trop de pièces.');
    f.pieces[room] = { ...f.pieces[room], ...d };
    ecrireJson('pieces-volume.json', { v: 1, pieces: f.pieces });
    return { volumes: volumes(f.pieces) };
  }, { droit: 'admin' }],
];
// FIN
