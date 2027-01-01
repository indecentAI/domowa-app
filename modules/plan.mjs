// @zone plan | Plan des pieces (layout.json {piece: {appareil: {x, y, r?}}}, positions 0-100 %) : GET et POST /api/layout ; dimensions en metres, meubles, portes et fenetres (pieces-volume.json) : GET et POST /api/volumes (dimensions ; orientation nord, etape maquette), POST /api/meubles et /api/ouvertures ; hauteur choisie d'un appareil ou appareil hors de la piece : POST /api/plan-appareils ; expose lireLayout (ordre d'envoi des commandes groupees), nettoyer, CORPS_LAYOUT, dimensions, depuisRapport, VOLUME_BORNES, VOLUME_DEFAUT, lireMeuble, MEUBLES_MAX, MEUBLE_BORNES, lireOuverture, OUVERTURES_MAX, OUVERTURE_BORNES, nettoyerPlacements, HAUTEUR_BORNES.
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
// Etape meubles-gardes (perte signalee le 30/12) : un ecran n'envoie que ce qu'il change, applique a ce que le serveur a : un ecran ouvert avant l'amenagement fait depuis un autre, ou qui n'a pas pu lire
// la piece, n'efface plus rien. Places : positions (deplacees par l'utilisateur) ecrites ; office (places automatiques affichees, fixees au premier deplacement) seulement si l'appareil n'en a pas ;
// les autres gardees (au-dela de MAX_POSITIONS, les plus anciennes absentes de la demande partent), ainsi que le r d'une version precedente.
export function placer(avant, positions, office) {
  const o = { ...office, ...avant };
  for (const [k, p] of Object.entries(positions)) o[k] = avant[k] && avant[k].r && !p.r ? { ...p, r: avant[k].r } : p;
  for (const k of Object.keys(avant)) if (Object.keys(o).length > MAX_POSITIONS && !Object.hasOwn(positions, k) && !Object.hasOwn(office, k)) delete o[k];
  return o;
}

// Etape piece-volume (demande du 28/12) : piece en volume. Dimensions en metres : l (longueur, axe x du plan), p (largeur, axe y), h (hauteur) ; les positions de layout.json restent
// des % de la longueur et de la largeur. donnees/pieces-volume.json {v: 1, pieces: {piece: {l, p, h}}} : fichier a part (une version precedente l'ignore et garde layout.json et
// plans.json) ; illisible : jamais reecrit, POST refuse (409) ; 50 pieces au plus ; cle inconnue d'une piece gardee a la reecriture (version suivante) ; entree retiree a la
// suppression de la piece (pieces-gestion.mjs). Piece sans dimensions : DEFAUT, ou la meme surface au rapport de plans.json (rapport largeur / hauteur d'une version precedente, lu seulement).
export const VOLUME_BORNES = { l: [1, 20], p: [1, 20], h: [1.8, 6] };
export const VOLUME_DEFAUT = { l: 5, p: 4, h: 2.5 };
const cm = (v) => Math.round(v * 100) / 100;
const objet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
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
// Etape meubles (demande du 29/12) : meubles d'une piece, dans la meme entree {l?, p?, h?, meubles: [{t, x, y, r?, l, p}]} (une version precedente la garde telle quelle) : t : type du catalogue de
// public/meubles.js (forme verifiee seulement : un type d'une version suivante est garde) ; x, y : 0-100 % de la place libre (0 et 100 : contre un mur) ; r : 90 | 180 | 270 (absent = 0) ;
// l, p : largeur et profondeur en metres. 30 par piece.
export const MEUBLES_MAX = 30;
export const MEUBLE_BORNES = [0.2, 6];
const entre = (n, [min, max]) => typeof n === 'number' && n >= min && n <= max, PC = [0, 100];
const genre = (v) => objet(v) && typeof v.t === 'string' && /^[a-z]{2,20}$/.test(v.t);
/** Meuble lu d'une valeur quelconque, au centieme ; null s'il est invalide. */
export function lireMeuble(v) {
  if (!genre(v) || !entre(v.x, PC) || !entre(v.y, PC) || !entre(v.l, MEUBLE_BORNES) || !entre(v.p, MEUBLE_BORNES) || ![undefined, 0, 90, 180, 270].includes(v.r)) return null;
  return { t: v.t, x: cm(v.x), y: cm(v.y), ...(v.r ? { r: v.r } : {}), l: cm(v.l), p: cm(v.p) };
}
// Etape ouvertures (demande du 28/12) : portes et fenetres, meme entree, cle ouvertures: [{t, m, x, l, h}] : m : mur 0 a 3 (public/volume.js) ; x : 0-100 % de la place libre du mur ; l, h : largeur
// et hauteur en metres ; 12 par piece.
export const OUVERTURES_MAX = 12;
export const OUVERTURE_BORNES = [0.3, 6];
/** Porte ou fenetre lue d'une valeur quelconque, au centieme ; null si elle est invalide. */
export function lireOuverture(v) {
  if (!genre(v) || ![0, 1, 2, 3].includes(v.m) || !entre(v.x, PC) || !entre(v.l, OUVERTURE_BORNES) || !entre(v.h, OUVERTURE_BORNES)) return null;
  return { t: v.t, m: v.m, x: cm(v.x), l: cm(v.l), h: cm(v.h) };
}
// Etape placer (demandes des 28 et 29/12) : placement d'un appareil, meme entree, cle appareils: {id: {z?, hors?}} (id : comme layout.json) : z : hauteur choisie en metres (absente : celle de son type) ;
// hors: true : hors de la piece (carte a cote du volume ; sa position de layout.json est gardee). MAX_POSITIONS par piece. A part de layout.json, qu'une version precedente reecrit sans les cles inconnues.
export const HAUTEUR_BORNES = [0, 6];
function placement(v) { // null : invalide ; {} : tout d'office
  if (!objet(v) || (v.z !== undefined && !entre(v.z, HAUTEUR_BORNES)) || (v.hors !== undefined && typeof v.hors !== 'boolean')) return null;
  return { ...(v.z !== undefined ? { z: cm(v.z) } : {}), ...(v.hors ? { hors: true } : {}) };
}
const idOk = (k) => (ID_RE.test(k) || EQ_RE.test(k)) && k !== '__proto__';
/** Changements {id: {z?, hors?} | null} d'un POST, verifies ; rien a garder : null. */
export function nettoyerPlacements(t) {
  if (!objet(t) || Object.keys(t).length > MAX_POSITIONS) throw new HttpError(400, 'Placements invalides.');
  return Object.fromEntries(Object.entries(t).map(([k, v]) => {
    const p = v === null ? {} : placement(v);
    if (!p || !idOk(k)) throw new HttpError(400, 'Placement invalide.');
    return [k, Object.keys(p).length ? p : null];
  }));
}
const VOLUMES_ILLISIBLE = 'Dimensions et meubles des pièces illisibles sur le serveur (pieces-volume.json) : rien n\'a été enregistré.';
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
// Orientation d'une piece (etape maquette) : direction (degres entiers, 0 = nord, 90 = est) a laquelle fait face le mur 0, vu de l'interieur ; absente : pas reglee
const nordOk = (v) => Number.isInteger(v) && v >= 0 && v < 360;
const nords = (brut) => Object.fromEntries(Object.entries(brut).filter(([, e]) => nordOk(e.nord)).map(([k, e]) => [k, e.nord]));
// Vitesse du presentoir d'une piece (etape vitesse) : tours par minute, au dixieme, 0 = immobile ; absente : celle d'office (public/presentoir.js)
const VITESSE_MAX = 10, vitesseOk = (v) => typeof v === 'number' && v >= 0 && v <= VITESSE_MAX;
const vitesses = (brut) => Object.fromEntries(Object.entries(brut).filter(([, e]) => vitesseOk(e.vitesse)).map(([k, e]) => [k, e.vitesse]));
// Attente du presentoir (etape rotation-touche) : secondes sans toucher la piece avant qu'elle reparte ; absente : celle d'office
const ATTENTE = [1, 30], attenteOk = (v) => Number.isInteger(v) && v >= ATTENTE[0] && v <= ATTENTE[1];
const attentes = (brut) => Object.fromEntries(Object.entries(brut).filter(([, e]) => attenteOk(e.attente)).map(([k, e]) => [k, e.attente]));
// Listes d'une piece : cle de son entree -> {lire (un element, null si invalide), max, messages}
const LISTES = {
  meubles: { lire: lireMeuble, max: MEUBLES_MAX, faux: 'Meuble invalide.', trop: 'Trop de meubles : ' + MEUBLES_MAX + ' au plus par pièce.', change: 'ce meuble a été changé depuis un autre écran. La pièce est relue.' },
  ouvertures: { lire: lireOuverture, max: OUVERTURES_MAX, faux: 'Porte ou fenêtre invalide.', trop: 'Trop de portes et fenêtres : ' + OUVERTURES_MAX + ' au plus par pièce.', change: 'cette porte ou fenêtre a été changée depuis un autre écran. La pièce est relue.' }
};
const PAGE_ANCIENNE = 'page ouverte avant la mise à jour : rechargez-la. Rien n\'a été enregistré.';
function listesDe(brut, cle) { // {piece: [element]} : elements invalides ignores
  const o = {}, L = LISTES[cle];
  for (const k of Object.keys(brut)) { const l = Array.isArray(brut[k][cle]) ? brut[k][cle].map(L.lire).filter(Boolean).slice(0, L.max) : []; if (l.length) o[k] = l; }
  return o;
}
function placementsDe(brut) { // {piece: {id: {z?, hors?}}} : entrees invalides ignorees
  const o = {};
  for (const k of Object.keys(brut)) {
    const t = objet(brut[k].appareils) ? Object.fromEntries(Object.entries(brut[k].appareils).map(([id, v]) => [id, idOk(id) && placement(v)]).filter(([, p]) => p && Object.keys(p).length)) : {};
    if (Object.keys(t).length) o[k] = t;
  }
  return o;
}
// Entree d'une piece reecrite : sans rien, retiree
function garder(pieces, room, entree) { if (Object.keys(entree).length) pieces[room] = entree; else delete pieces[room]; ecrireJson('pieces-volume.json', { v: 1, pieces }); }
// POST {room, avant, apres, rang?} : un seul element de la liste, applique a celle du serveur (etape meubles-gardes) : avant null : ajoute ; apres null : retire ; sinon remplace. avant : l'element tel que
// l'ecran l'avait, retrouve par ses valeurs (rang : le plus proche s'il y en a plusieurs) ; introuvable : 409 (change ailleurs), ou deja retire. Dimensions, autres elements et cles inconnues gardes.
// Liste entiere (page d'une version precedente restee ouverte) : 409, elle effacerait ce que cette page n'a pas lu.
const posterElement = (cle) => async (c) => {
  const body = await c.corps(), room = body.room, L = LISTES[cle];
  if (typeof room !== 'string' || !cleOk(room)) throw new HttpError(400, 'Pièce invalide.');
  if (Array.isArray(body[cle])) throw new HttpError(409, PAGE_ANCIENNE);
  const [avant, apres] = [body.avant, body.apres].map((v) => { if (v === null || v === undefined) return null; const o = L.lire(v); if (!o) throw new HttpError(400, L.faux); return o; });
  if (!avant && !apres) throw new HttpError(400, L.faux);
  const f = lireParPiece('pieces-volume.json');
  if (!f.lisible) throw new HttpError(409, VOLUMES_ILLISIBLE);
  const { [cle]: lue, ...reste } = f.pieces[room] || {}, liste = Array.isArray(lue) ? lue.slice() : [];
  if (avant) {
    const cherche = JSON.stringify(avant), vise = Number.isInteger(body.rang) ? body.rang : 0;
    const i = liste.map((v, k) => (JSON.stringify(L.lire(v)) === cherche ? k : -1)).filter((k) => k >= 0).sort((a, b) => Math.abs(a - vise) - Math.abs(b - vise))[0];
    if (i === undefined) { if (apres) throw new HttpError(409, L.change); return { [cle]: listesDe(f.pieces, cle) }; }
    if (apres) liste[i] = apres; else liste.splice(i, 1);
  } else {
    if (liste.length >= L.max) throw new HttpError(400, L.trop);
    if (!Object.hasOwn(f.pieces, room) && Object.keys(f.pieces).length >= 50) throw new HttpError(400, 'Trop de pièces.');
    liste.push(apres);
  }
  garder(f.pieces, room, liste.length ? { ...reste, [cle]: liste } : reste);
  return { [cle]: listesDe(f.pieces, cle) };
};

export const routes = [
  ['GET', '/api/layout', async () => { const f = lireFichier(); return f.lisible ? { layout: f.layout } : { layout: {}, lisible: false, motif: ILLISIBLE }; }],
  // {room, positions: {id: {x, y}}, office?: {id: {x, y}}} : placer ; positions vides sans office : la piece revient a la disposition automatique
  ['POST', '/api/layout', async (c) => {
    const body = await c.corps();
    const room = body.room;
    if (typeof room !== 'string' || !ID_RE.test(room) || room === '__proto__') throw new HttpError(400, 'Pièce invalide.');
    const clean = nettoyer(body.positions), office = body.office === undefined ? null : nettoyer(body.office);
    const f = lireFichier();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const layout = f.layout;
    if (Object.keys(clean).length || office) {
      if (!layout[room] && Object.keys(layout).length >= 50) throw new HttpError(400, 'Trop de pièces.');
      layout[room] = placer(objet(layout[room]) ? layout[room] : {}, clean, office || {});
    } else delete layout[room];
    ecrireJson('layout.json', layout);
    return { layout };
  }, { droit: 'admin', corps: CORPS_LAYOUT }],
  ['GET', '/api/volumes', async () => { const f = lireParPiece('pieces-volume.json'), r = { volumes: volumes(f.pieces), defaut: VOLUME_DEFAUT, bornes: VOLUME_BORNES, meubles: listesDe(f.pieces, 'meubles'), meublesMax: MEUBLES_MAX, meubleBornes: MEUBLE_BORNES, ouvertures: listesDe(f.pieces, 'ouvertures'), ouverturesMax: OUVERTURES_MAX, ouvertureBornes: OUVERTURE_BORNES, appareils: placementsDe(f.pieces), nords: nords(f.pieces), vitesses: vitesses(f.pieces), attentes: attentes(f.pieces) }; return f.lisible ? r : { ...r, lisible: false, motif: VOLUMES_ILLISIBLE }; }],
  // {room, l?, p?, h?} (metres) : dimensions changees de la piece, les autres gardees ; {room, nord} : son orientation seule, {room, vitesse} ou {room, attente} : sa vitesse de rotation, ou les secondes avant qu'elle reparte, seules (null : retiree)
  ['POST', '/api/volumes', async (c) => {
    const body = await c.corps(), room = body.room;
    if (typeof room !== 'string' || !cleOk(room)) throw new HttpError(400, 'Pièce invalide.');
    if (body.nord !== undefined && body.nord !== null && !nordOk(body.nord)) throw new HttpError(400, 'Orientation invalide : de 0 à 359 degrés.');
    if (body.vitesse !== undefined && body.vitesse !== null && !vitesseOk(body.vitesse)) throw new HttpError(400, 'Vitesse invalide : de 0 à 10 tours par minute.');
    if (body.attente !== undefined && body.attente !== null && !attenteOk(body.attente)) throw new HttpError(400, 'Attente invalide : de 1 à 30 secondes.');
    const f = lireParPiece('pieces-volume.json'), lues = volumes(f.pieces), n = Object.fromEntries(['l', 'p', 'h'].filter((k) => body[k] !== undefined).map((k) => [k, body[k]]));
    const d = Object.keys(n).length ? dimensions({ ...(Object.hasOwn(lues, room) ? lues[room] : VOLUME_DEFAUT), ...n }) : null;
    if (!d && (Object.keys(n).length || ['nord', 'vitesse', 'attente'].every((k) => body[k] === undefined))) throw new HttpError(400, 'Dimensions invalides : longueur et largeur de 1 à 20 m, hauteur de 1,8 à 6 m.');
    if (!f.lisible) throw new HttpError(409, VOLUMES_ILLISIBLE);
    if (!Object.hasOwn(f.pieces, room) && Object.keys(f.pieces).length >= 50) throw new HttpError(400, 'Trop de pièces.');
    const e = { ...f.pieces[room], ...d };
    if (body.nord !== undefined) e.nord = body.nord;
    if (body.vitesse !== undefined) e.vitesse = body.vitesse === null ? null : Math.round(body.vitesse * 10) / 10;
    if (body.attente !== undefined) e.attente = body.attente;
    for (const k of ['nord', 'vitesse', 'attente']) if (e[k] === null) delete e[k];
    garder(f.pieces, room, e);
    return { volumes: volumes(f.pieces), nords: nords(f.pieces), vitesses: vitesses(f.pieces), attentes: attentes(f.pieces) };
  }, { droit: 'admin' }],
  ['POST', '/api/meubles', posterElement('meubles'), { droit: 'admin' }],
  ['POST', '/api/ouvertures', posterElement('ouvertures'), { droit: 'admin' }],
  // {room, appareils: {id: {z?, hors?} | null}} : ces appareils seulement, chacun remplace
  ['POST', '/api/plan-appareils', async (c) => {
    const body = await c.corps(), room = body.room;
    if (typeof room !== 'string' || !cleOk(room)) throw new HttpError(400, 'Pièce invalide.');
    const t = nettoyerPlacements(body.appareils), f = lireParPiece('pieces-volume.json');
    if (!f.lisible) throw new HttpError(409, VOLUMES_ILLISIBLE);
    const { appareils: avant, ...reste } = f.pieces[room] || {}, l = { ...(objet(avant) ? avant : {}) };
    for (const [k, p] of Object.entries(t)) if (p) l[k] = p; else delete l[k];
    if (Object.keys(l).length > MAX_POSITIONS) throw new HttpError(400, 'Trop d\'appareils placés dans cette pièce.');
    if (Object.keys(l).length && !Object.hasOwn(f.pieces, room) && Object.keys(f.pieces).length >= 50) throw new HttpError(400, 'Trop de pièces.');
    if (Object.keys(l).length || avant) garder(f.pieces, room, Object.keys(l).length ? { ...reste, appareils: l } : reste);
    return { appareils: placementsDe(f.pieces) };
  }, { droit: 'admin', corps: CORPS_LAYOUT }],
];
// FIN
