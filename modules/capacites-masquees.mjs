// @zone equipements | Capacites masquees (V2.5 etape capacites-masquees, demande du 10/12) : par equipement, capacites que l'application n'affiche jamais (vue Appareils, tuiles,
// configuration, widgets et raccourcis des pieces, panneau des lumieres, scenes, Presence, Hubs). Regle « Capacités masquées » de .claude/rules/equipements.md.
// donnees/capacites-masquees.json {v: 1, equipements: {id d'equipement: [{element, cap}]}} (fichier a part ; absent = tout affiche ; illisible : rien de masque a l'affichage, jamais
// reecrit, ecritures refusees 409 ; ignore par une version precedente, qui affiche tout ; 2000 equipements, 200 capacites chacun au plus ; dans sauvegarde.sh ; sans secret).
// Avertie (averti, demande du 10/12) : ON/OFF d'une lampe ou d'une prise (plus de commande ON / OFF a l'ecran ; Tout OFF, pieces et scenes agissent encore), alarmes (fuite, fumee,
// monoxyde, gaz : plus de bandeau ni de pastille) : masquables, apres une confirmation qui dit le risque (client).
// Routes : GET /api/equipements/masquees -> {elements: {element: [cap]}, lisible} (client : APP.capMasquee) ; POST /api/equipements/masquer {id, masquees: [{element, cap}]} (Admin).
// Pures (banc/unitaires/capacites-masquees.test.mjs) : analyserMasques, poserMasques, averti, masquer, parElement, estMasquee.
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';

export const FICHIER_MASQUES = 'capacites-masquees.json';
export const MAX_EQUIPEMENTS = 2000, MAX_PAR_EQUIPEMENT = 200;
// Corps de POST masquer : pire cas = 200 paires d'un element de 200 caracteres et d'une cap de 40 (verifie par l'essai unitaire)
export const CORPS_MASQUER = 64 * 1024;
const CLE_RE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/; // identifiant d'equipement (meme que modules/equipements.mjs)
const CAP_RE = /^[a-z0-9_]{1,40}$/;
const elementOk = (v) => typeof v === 'string' && v.length >= 1 && v.length <= 200 && !/[\u0000-\u001f\u007f]/.test(v);
const ALERTES = ['fuite', 'fumee', 'monoxyde', 'gaz'];
const ILLISIBLE = 'Capacités masquées illisibles sur le serveur (capacites-masquees.json) : rien n\'a été enregistré.';

// Capacite dont le masquage demande une confirmation avec avertissement : ON/OFF de role eclairage ou prise, alarme
export function averti(c) {
  return !!c && ((c.cap === 'onoff' && (c.role === 'eclairage' || c.role === 'prise')) || ALERTES.includes(c.cap));
}
// Liste propre d'un equipement : paires {element, cap} valides, sans doublon, 200 au plus ; null si la forme est fausse
function liste(l) {
  if (!Array.isArray(l)) return null;
  const r = [], vus = new Set();
  for (const x of l) {
    if (!x || typeof x !== 'object' || !elementOk(x.element) || typeof x.cap !== 'string' || !CAP_RE.test(x.cap)) return null;
    const k = x.element + '|' + x.cap;
    if (vus.has(k)) continue;
    vus.add(k); r.push({ element: x.element, cap: x.cap });
  }
  return r.length <= MAX_PAR_EQUIPEMENT ? r : null;
}
// Texte du fichier (null : absent) -> {masques: {id: [{element, cap}]}, lisible, absent} ; entree mal formee ignoree, fichier mal forme : illisible
export function analyserMasques(texte) {
  if (texte === null || texte === undefined) return { masques: {}, lisible: true, absent: true };
  let j;
  try { j = JSON.parse(texte); } catch (e) { return { masques: {}, lisible: false, absent: false }; }
  return depuisObjet(j);
}
function depuisObjet(j) {
  if (!j || typeof j !== 'object' || Array.isArray(j) || (j.equipements !== undefined && (!j.equipements || typeof j.equipements !== 'object' || Array.isArray(j.equipements)))) return { masques: {}, lisible: false, absent: false };
  const masques = {};
  for (const [k, v] of Object.entries(j.equipements || {})) {
    if (!CLE_RE.test(k) || Object.keys(masques).length >= MAX_EQUIPEMENTS) continue;
    const l = liste(v);
    if (l && l.length) masques[k] = l;
  }
  return { masques, lisible: true, absent: false };
}
// Liste d'un equipement remplacee (vide : entree retiree) ; rend une copie ; refus : HttpError 400 / 409
export function poserMasques(masques, id, l) {
  if (typeof id !== 'string' || !CLE_RE.test(id)) throw new HttpError(400, 'Appareil invalide.');
  const p = liste(l);
  if (!p) throw new HttpError(400, 'Liste de capacités invalide (' + MAX_PAR_EQUIPEMENT + ' au plus).');
  const n = { ...masques };
  if (!p.length) delete n[id];
  else { if (!n[id] && Object.keys(n).length >= MAX_EQUIPEMENTS) throw new HttpError(409, 'Trop d\'appareils avec des capacités masquées.'); n[id] = p; }
  return n;
}
const cle = (c) => String(c.element) + '|' + c.cap;
// Equipement affiche (copie) : capacites masquees retirees, annoncees dans masquees [{element, cap, libelle, rang, groupe}] pour la fenetre « Capacités »
export function masquer(e, l) {
  if (!e || !Array.isArray(e.capacites) || !Array.isArray(l) || !l.length) return e;
  const m = new Set(l.map(cle)), garde = [], masquees = [];
  for (const c of e.capacites) {
    if (c && m.has(cle(c))) masquees.push({ element: String(c.element), cap: c.cap, libelle: c.libelle || c.cap, rang: c.rang, groupe: c.groupe, ...(averti(c) ? { averti: true } : {}), ...(c.role ? { role: c.role } : {}) });
    else garde.push(c);
  }
  return masquees.length ? { ...e, capacites: garde, masquees } : e;
}
// Toute une liste d'equipements
export const masquerTous = (liste, masques) => (liste || []).map((e) => (e && masques[e.id] ? masquer(e, masques[e.id]) : e));
// {element: [cap]} de tous les equipements (client : panneau des lumieres, widgets, scenes)
export function parElement(masques) {
  const r = {};
  for (const l of Object.values(masques)) for (const x of l) { if (!r[x.element]) r[x.element] = []; if (!r[x.element].includes(x.cap)) r[x.element].push(x.cap); }
  return r;
}
export const estMasquee = (masques, id, element, cap) => (masques[id] || []).some((x) => x.element === String(element) && x.cap === cap);

// Lecture stricte (regle commune de CLAUDE.md, « Données ») : absent = rien ; illisible = rien de masque a l'affichage, ecritures refusees
export function lireMasques() {
  const r = lireStrict(FICHIER_MASQUES);
  if (r.etat === 'absent') return { masques: {}, lisible: true, absent: true };
  if (r.etat !== 'ok') return { masques: {}, lisible: false, absent: false };
  const a = depuisObjet(r.valeur);
  if (!a.lisible) signalerIllisible(FICHIER_MASQUES);
  return a;
}

export const routes = [
  ['GET', '/api/equipements/masquees', async () => {
    const f = lireMasques();
    return { elements: parElement(f.masques), lisible: f.lisible, time: new Date().toISOString() };
  }],
  // {id, masquees: [{element, cap}]} : liste complete des capacites masquees de l'equipement (vide : tout affiche) ; Admin (reglage commun a tous les appareils)
  ['POST', '/api/equipements/masquer', async (c) => {
    const b = await c.corps();
    if (!b || typeof b !== 'object') throw new HttpError(400, 'Liste de capacités invalide.');
    const f = lireMasques();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const n = poserMasques(f.masques, b.id, b.masquees);
    if (JSON.stringify(n) !== JSON.stringify(f.masques) || f.absent) ecrireJson(FICHIER_MASQUES, { v: 1, equipements: n }, 1);
    return { ok: true, masquees: n[b.id] || [], elements: parElement(n), time: new Date().toISOString() };
  }, { droit: 'admin', corps: CORPS_MASQUER }],
];
// FIN
