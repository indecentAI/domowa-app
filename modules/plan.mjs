// @zone plan | Plan des pieces (layout.json {piece: {appareil: {x, y, r?}}}, positions 0-100 %) : GET et POST /api/layout ; expose lireLayout (ordre d'envoi des commandes groupees), nettoyer, CORPS_LAYOUT.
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
];
// FIN
