// @zone equipements | Appareils visibles (V2.5 etape appareils-visibles, demande du 10/12 ; regle « Appareils visibles » de .claude/rules/equipements.md) : appareils decoches dans
// Reglages > « Appareils visibles » (Admin) : retires de toute l'application (le coeur les retire de lister() et equipements() : core/appareils.mjs poserSourceMasques), rien change dans les hubs.
// donnees/appareils-masques.json {v: 1, equipements: {id d'equipement: {nom, elements: [ids], masque_le}}} (absent = tout visible ; illisible : tout visible, jamais reecrit,
// ecritures refusees 409 ; ignore par une version precedente, qui montre tout ; 500 appareils au plus ; dans sauvegarde.sh ; sans secret). elements : ceux de l'appareil a l'enregistrement
// (masque meme hub injoignable ou cache vide) ; s'y ajoutent ses elements actuels. Hub (famille hub) et elements systeme (fenetre Hubs) : jamais masquables.
// Routes : GET /api/appareils/masques -> {equipements, elements, lisible} (client : APP.appareilMasque) ; POST /api/appareils/visibles {masques: [ids]} (liste complete, Admin).
// Liste de la fenetre : GET /api/equipements?tous=1 (Admin) -> champ invisibles (modules/equipements.mjs). Pures (banc/unitaires/appareils-visibles.test.mjs) : analyser, poser.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { DONNEES, lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { equipements, poserSourceMasques, masques, elementsDe, invalider } from '../core/appareils.mjs';

export const FICHIER = 'appareils-masques.json';
export const MAX_MASQUES = 500, MAX_ELEMENTS = 50;
// Corps de POST visibles : pire cas = 500 identifiants de 201 caracteres (verifie par l'essai unitaire)
export const CORPS_VISIBLES = 128 * 1024;
const CLE_RE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/; // identifiant d'equipement (meme que modules/equipements.mjs)
const ELEMENT_RE = /^[A-Za-z0-9_.:-]{1,201}$/;
const ILLISIBLE = 'Appareils visibles illisibles sur le serveur (appareils-masques.json) : rien n\'a été enregistré.';
const nomDe = (v) => String(v || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 80) || '(sans nom)';
// Appareil jamais masquable : hub (famille posee par l'adaptateur) et elements systeme (a part, fenetre Hubs)
export const masquable = (e) => !!e && e.systeme !== true && e.famille !== 'hub';

function entree(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const elements = Array.isArray(v.elements) ? [...new Set(v.elements.filter((x) => typeof x === 'string' && ELEMENT_RE.test(x)))].slice(0, MAX_ELEMENTS) : [];
  return { nom: nomDe(v.nom), elements, ...(typeof v.masque_le === 'string' && v.masque_le.length <= 40 ? { masque_le: v.masque_le } : {}) };
}
// Objet du fichier -> {masques: {id: {nom, elements, masque_le?}}, lisible} ; entree mal formee ignoree, fichier mal forme : illisible (rien de masque)
export function analyser(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || (j.equipements !== undefined && (!j.equipements || typeof j.equipements !== 'object' || Array.isArray(j.equipements)))) return { masques: {}, lisible: false };
  const r = {};
  for (const [k, v] of Object.entries(j.equipements || {})) {
    if (!CLE_RE.test(k) || Object.keys(r).length >= MAX_MASQUES) continue;
    const e = entree(v);
    if (e) r[k] = e;
  }
  return { masques: r, lisible: true };
}
// Nouvelle liste complete : ids (a masquer) ; connus Map(id -> equipement actuel, masques compris). Appareil connu : nom et elements actuels ; inconnu mais deja masque (hub injoignable) :
// entree gardee ; inconnu et pas masque : ignore. masque_le garde s'il l'etait deja. Refus : HttpError 400. Rend une copie.
export function poser(avant, ids, connus, maintenant) {
  if (!Array.isArray(ids) || ids.length > MAX_MASQUES || !ids.every((i) => typeof i === 'string' && CLE_RE.test(i))) throw new HttpError(400, 'Liste d\'appareils invalide (' + MAX_MASQUES + ' au plus).');
  const r = {};
  for (const id of new Set(ids)) {
    const e = connus.get(id);
    if (e && !masquable(e)) throw new HttpError(400, 'Le hub et les éléments système ne peuvent pas être masqués.');
    if (e) r[id] = { nom: nomDe(e.nom), elements: elementsDe(e).filter((x) => ELEMENT_RE.test(x)).slice(0, MAX_ELEMENTS), masque_le: (avant[id] && avant[id].masque_le) || maintenant };
    else if (avant[id]) r[id] = { ...avant[id] };
  }
  return r;
}

// Lecture stricte, gardee tant que le fichier ne change pas (date et taille) : le coeur la consulte a chaque lecture des appareils
let memo = { cle: null, f: { masques: {}, lisible: true, absent: true } };
export function lire() {
  let st = null;
  try { st = fs.statSync(path.join(DONNEES, FICHIER)); } catch (e) { st = null; }
  const cle = st ? st.mtimeMs + ':' + st.size : 'absent';
  if (cle === memo.cle) return memo.f;
  const r = lireStrict(FICHIER);
  let f;
  if (r.etat === 'absent') f = { masques: {}, lisible: true, absent: true };
  else if (r.etat !== 'ok') f = { masques: {}, lisible: false, absent: false };
  else { f = { ...analyser(r.valeur), absent: false }; if (!f.lisible) signalerIllisible(FICHIER); }
  memo = { cle, f };
  return f;
}
function source() {
  const m = lire().masques, ids = Object.keys(m);
  if (!ids.length) return null;
  return { equipements: new Set(ids), elements: new Set(ids.flatMap((k) => m[k].elements)) };
}
poserSourceMasques(source);

export const routes = [
  // Ids masques (equipements) et leurs elements (lampes, prises...) : widgets, raccourcis et scenes enregistrees du client (APP.appareilMasque)
  ['GET', '/api/appareils/masques', async () => {
    const f = lire(), m = masques();
    return { equipements: m ? [...m.equipements] : [], elements: m ? [...m.elements] : [], lisible: f.lisible, time: new Date().toISOString() };
  }],
  // {masques: [ids d'equipements]} : liste complete des appareils masques (vide : tout visible) ; Admin (reglage commun a tous les appareils)
  ['POST', '/api/appareils/visibles', async (c) => {
    const b = await c.corps();
    if (!b || typeof b !== 'object') throw new HttpError(400, 'Liste d\'appareils invalide.');
    const f = lire();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const r = await equipements(false, true);
    const n = poser(f.masques, b.masques, new Map(r.equipements.map((e) => [e.id, e])), new Date().toISOString());
    if (JSON.stringify(n) !== JSON.stringify(f.masques) || f.absent) { ecrireJson(FICHIER, { v: 1, equipements: n }, 1); memo.cle = null; }
    invalider(); // liste des appareils relue aussitot (cache d'une seconde)
    return { ok: true, masques: Object.keys(n), time: new Date().toISOString() };
  }, { droit: 'admin', corps: CORPS_VISIBLES }],
];
// FIN
