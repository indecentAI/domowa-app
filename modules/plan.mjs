// @zone plan | Plan des pieces (layout.json {piece: {appareil: {x, y, r?}}}, positions 0-100 %) : GET et POST /api/layout ; dimensions (plans.json, ratio) : GET et POST /api/plans ; expose lireLayout (ordre d'envoi des commandes groupees), nettoyer, CORPS_LAYOUT, ratioDe, RATIO_MIN, RATIO_MAX.
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { ID_RE } from '../core/modele.mjs';

// V2.4 etape piece-plan : tout le materiel d'une piece sur son plan. Cle : identifiant d'appareil (ID_RE : lampe, prise, appareil independant) ou d'equipement
// (EQ_RE, « adaptateur:idNatif » comme modules/equipements.mjs) ; r : 90 pour une forme rectangulaire pivotee (absent = 0). MAX_POSITIONS par piece ;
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

// V2.4 etape plan-dimensions (demande du 04/12) : dimensions d'une piece = deux valeurs sans unite (largeur : gauche-droite du plan, hauteur : haut-bas), seul leur
// rapport est garde (largeur / hauteur, 2 decimales, borne a RATIO_MIN..RATIO_MAX : une piece de 55 x 11 est enregistree 5). donnees/plans.json
// {v: 1, pieces: {piece: {ratio}}} : fichier a part (une version precedente qui reecrit layout.json ne le perd pas, et l'ignore) ; absent = plan sans ratio
// (toute la place) ; illisible : jamais reecrit, POST refuse (409) ; 50 pieces au plus ; entree retiree a la suppression de la piece (pieces-gestion.mjs).
export const RATIO_MIN = 1 / 6, RATIO_MAX = 6;
export function ratioDe(l, h) {
  if (typeof l !== 'number' || typeof h !== 'number' || !Number.isFinite(l) || !Number.isFinite(h) || l <= 0 || h <= 0 || l > 1e6 || h > 1e6) throw new HttpError(400, 'Dimensions invalides : deux nombres plus grands que 0.');
  return Math.round(Math.min(RATIO_MAX, Math.max(RATIO_MIN, l / h)) * 100) / 100;
}
const PLANS_ILLISIBLE = 'Dimensions des pièces illisibles sur le serveur (plans.json) : rien n\'a été enregistré.';
export function lirePlans() {
  const r = lireStrict('plans.json');
  if (r.etat === 'absent') return { pieces: {}, lisible: true };
  const v = r.valeur;
  if (r.etat === 'ok' && v && typeof v === 'object' && !Array.isArray(v) && v.v === 1 && v.pieces && typeof v.pieces === 'object' && !Array.isArray(v.pieces)) {
    const pieces = {};
    for (const k of Object.keys(v.pieces)) { const e = v.pieces[k]; if (ID_RE.test(k) && k !== '__proto__' && e && typeof e.ratio === 'number' && e.ratio >= RATIO_MIN - 1e-9 && e.ratio <= RATIO_MAX) pieces[k] = { ratio: e.ratio }; }
    return { pieces, lisible: true };
  }
  if (r.etat === 'ok') signalerIllisible('plans.json');
  return { pieces: {}, lisible: false };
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
  ['GET', '/api/plans', async () => { const f = lirePlans(); return f.lisible ? { plans: f.pieces } : { plans: {}, lisible: false, motif: PLANS_ILLISIBLE }; }],
  // {room, largeur, hauteur} : ratio enregistre ; {room, largeur: null} : dimensions retirees (plan sur toute la place)
  ['POST', '/api/plans', async (c) => {
    const body = await c.corps(), room = body.room;
    if (typeof room !== 'string' || !ID_RE.test(room) || room === '__proto__') throw new HttpError(400, 'Pièce invalide.');
    const retirer = body.largeur === null, ratio = retirer ? null : ratioDe(body.largeur, body.hauteur);
    const f = lirePlans();
    if (!f.lisible) throw new HttpError(409, PLANS_ILLISIBLE);
    if (retirer) delete f.pieces[room];
    else {
      if (!f.pieces[room] && Object.keys(f.pieces).length >= 50) throw new HttpError(400, 'Trop de pièces.');
      f.pieces[room] = { ratio };
    }
    ecrireJson('plans.json', { v: 1, pieces: f.pieces });
    return { plans: f.pieces, ratio };
  }, { droit: 'admin' }],
];
// FIN
