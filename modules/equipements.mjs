// @zone equipements | Vue Equipements (V2.1 etape equipements-vue) : GET /api/equipements (equipements composes de tous les hubs, pannes a part, Nouveau, absents du hub, piece),
// POST /api/equipements/vus, POST /api/equipements/oublier, POST /api/equipements/code (code d'appairage sur demande : ecoute locale seulement, une capacite a la fois, jamais journalise) ;
// cycle de vie dans donnees/equipements.json {v: 1, connus: {cle: {vu_le, nom, absent_depuis?}}} (sans secret ni donnee privee ; analyser, suivre : purs, essais banc/unitaires/equipements.test.mjs).
// Preréglages de position communs a tous les stores : GET /api/equipements/positions, POST /api/equipements/positions {position}, POST /api/equipements/positions/supprimer {position}
// (donnees/stores-positions.json {v: 1, positions} ; analyserPositions, ajouterPosition, retirerPosition : purs).
// Icones (V2.1 etape icones) : GET /api/equipements/icones -> {equipements, elements, pack, lisible}, POST /api/equipements/icone {id, icone|null} (donnees/icones.json).
// Categories (V2.4 etape categories-choix) : champ categorie de GET /api/equipements, POST /api/equipements/categorie {id, categorie|null} (Admin ; donnees/categories.json).
// V2.5 etape categories-perso : categories_perso [{id, nom}] de GET /api/equipements, categorie = cle integree ou id perso ; POST /api/equipements/categories/creer {nom, equipement?},
// /renommer {id, nom}, /supprimer {id} (Admin ; donnees/categories-perso.json).
// Alarmes (V2.1 etape alarmes) : GET /api/equipements/alarmes -> {alarmes: [{id, nom, piece, cap, depuis}]}. Presence (V2.2 ha-localisation) : GET /api/equipements/presence ->
// {presence: [{id, nom, zone, maison}]} (personnes, zone seulement). V2.5 etape capacites-masquees : capacites masquees retirees (modules/capacites-masquees.mjs).
// V2.5 etape appareils-visibles : appareils masques retires (core/appareils.mjs) ; GET /api/equipements?tous=1 (Admin) : invisibles [equipement] a part (fenetre « Appareils visibles »).
// Ecriture generique (V2.1 etape ecriture-generique) : POST /api/equipements/:id/capacite {element, cap, valeur?, confirm?, options?} -> {ok, equipement} (core/appareils.mjs ecrireCapacite).
// Contrats « Capacités » et « Données sensibles » de .claude/rules/equipements.md. Lampes et prises de la vue Lumières : leurs routes (inchangées).
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { DONNEES, ecrireJson } from '../core/outils.mjs';
import { equipements, codeAppairage, ecrireCapacite, masques, renommerEquipement, changerTypeEquipement, surChangement } from '../core/appareils.mjs';
import { declarerAlertes, signalerAlertes } from '../core/alertes.mjs';
import { lireRegistre } from '../core/pieces-registre.mjs';
import { roleDemande } from '../core/routeur.mjs';
import { donneesDe } from './historique.mjs';
import { reservee, sansCapacite } from '../core/capacites.mjs';
import { lireMasques, masquerTous } from './capacites-masquees.mjs';
import { lire as lireVisibles } from './appareils-visibles.mjs';

const FICHIER = 'equipements.json';
export const MAX_CONNUS = 2000;
const OUBLI_MS = 30 * 24 * 3600 * 1000; // absent du hub depuis 30 jours : oublie
const CLE_RE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
const date = (v) => (typeof v === 'string' && !isNaN(Date.parse(v)) ? v : null);
const nom = (v) => (typeof v === 'string' ? v.slice(0, 60) : '');

// Lecture tolerante (texte, ou null si absent) -> {connus, lisible, absent}. Illisible (JSON invalide, autre chose qu'un objet, connus qui n'est pas un objet) : lisible false
// (jamais reecrit, ecritures refusees) ; entrees invalides ignorees ; champs inconnus d'une entree ignores (une version suivante peut en ajouter).
export function analyser(texte) {
  if (texte === null || texte === undefined) return { connus: {}, lisible: true, absent: true };
  let j;
  try { j = JSON.parse(texte); } catch (e) { return { connus: {}, lisible: false, absent: false }; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || (j.connus !== undefined && (!j.connus || typeof j.connus !== 'object' || Array.isArray(j.connus)))) return { connus: {}, lisible: false, absent: false };
  const connus = {};
  for (const [k, v] of Object.entries(j.connus || {})) {
    if (!CLE_RE.test(k) || !v || typeof v !== 'object' || Object.keys(connus).length >= MAX_CONNUS) continue;
    const e = { vu_le: date(v.vu_le), nom: nom(v.nom) };
    if (date(v.absent_depuis)) e.absent_depuis = v.absent_depuis;
    connus[k] = e;
  }
  return { connus, lisible: true, absent: false };
}

// Suivi pur : connus (copie modifiee), liste rendue par les hubs [{id, nom}], repondu (adaptateurs qui ont repondu), maintenant (ms), init (fichier absent : tout ce qui est vu
// est connu d'office, rien n'est « Nouveau » a la premiere lecture apres la mise a jour). Rend {connus, change, nouveaux: Set, absents: [{id, nom, absent_depuis}]}.
// Absent : cle connue d'un adaptateur qui a repondu, absente de sa liste (un hub en panne ou en retrait ne rend jamais ses equipements absents) ; revenu : absent_depuis retire ;
// absent depuis plus de OUBLI_MS : oublie. Nom suivi (carte d'un absent). Plafond MAX_CONNUS : au-dela, un nouvel equipement reste « Nouveau » sans etre note.
export function suivre(connus0, liste, repondu, maintenant, init) {
  const connus = {};
  for (const [k, v] of Object.entries(connus0 || {})) connus[k] = { ...v };
  const iso = new Date(maintenant).toISOString(), ids = new Set(), nouveaux = new Set();
  let change = false;
  for (const e of liste) {
    ids.add(e.id);
    const c = connus[e.id];
    if (!c) {
      if (init && Object.keys(connus).length < MAX_CONNUS) { connus[e.id] = { vu_le: iso, nom: nom(e.nom) }; change = true; } else nouveaux.add(e.id);
      continue;
    }
    if (c.absent_depuis) { delete c.absent_depuis; change = true; }
    if (nom(e.nom) && c.nom !== nom(e.nom)) { c.nom = nom(e.nom); change = true; }
  }
  const absents = [];
  for (const [k, c] of Object.entries(connus)) {
    if (ids.has(k) || !repondu.includes(k.split(':')[0])) { if (!ids.has(k) && c.absent_depuis) absents.push({ id: k, nom: c.nom, absent_depuis: c.absent_depuis }); continue; }
    if (!c.absent_depuis) { c.absent_depuis = iso; change = true; }
    if (maintenant - Date.parse(c.absent_depuis) > OUBLI_MS) { delete connus[k]; change = true; continue; }
    absents.push({ id: k, nom: c.nom, absent_depuis: c.absent_depuis });
  }
  return { connus, change, nouveaux, absents };
}

// Preréglages de position des stores (communs a tous, comme les couleurs personnalisees) : entiers 0-100, uniques, tries, MAX_POSITIONS au plus ; absent = DEFAUT_POSITIONS
// (rien n'est ecrit avant un changement) ; illisible (JSON invalide, positions qui n'est pas une liste) : lisible false, jamais reecrit, ecritures refusees ; valeurs invalides ignorees.
const FICHIER_POSITIONS = 'stores-positions.json';
export const MAX_POSITIONS = 8;
const DEFAUT_POSITIONS = Object.freeze([0, 10, 50, 80, 100]);
const position = (v) => Number.isInteger(v) && v >= 0 && v <= 100;
const ranger = (l) => [...new Set(l.filter(position))].sort((a, b) => a - b).slice(0, MAX_POSITIONS);
export function analyserPositions(texte) {
  if (texte === null || texte === undefined) return { positions: [...DEFAUT_POSITIONS], lisible: true, absent: true };
  let j;
  try { j = JSON.parse(texte); } catch (e) { return { positions: [...DEFAUT_POSITIONS], lisible: false, absent: false }; }
  if (!j || typeof j !== 'object' || !Array.isArray(j.positions)) return { positions: [...DEFAUT_POSITIONS], lisible: false, absent: false };
  return { positions: ranger(j.positions), lisible: true, absent: false };
}
export function ajouterPosition(l, x) {
  if (!position(x)) throw new HttpError(400, 'Position invalide (0 à 100 %).');
  if (l.includes(x)) return ranger(l);
  if (l.length >= MAX_POSITIONS) throw new HttpError(409, 'Déjà ' + MAX_POSITIONS + ' préréglages : supprimez-en un d\'abord.');
  return ranger(l.concat([x]));
}
export function retirerPosition(l, x) {
  if (!position(x)) throw new HttpError(400, 'Position invalide (0 à 100 %).');
  return ranger(l.filter((v) => v !== x));
}
// Lecture d'un fichier de donnees/ : texte (null s'il est absent) passe a l'analyseur ; autre erreur : vide() (illisible, jamais reecrit).
function lireDonnee(fichier, analyseur, vide) {
  let t = null;
  try { t = fs.readFileSync(path.join(DONNEES, fichier), 'utf8'); } catch (e) { if (e.code !== 'ENOENT') return { ...vide(), lisible: false, absent: false }; }
  return analyseur(t);
}
const lirePositions = () => lireDonnee(FICHIER_POSITIONS, analyserPositions, () => ({ positions: [...DEFAUT_POSITIONS] }));
const ILLISIBLE_POS = 'Préréglages des stores illisibles sur le serveur (stores-positions.json) : rien n\'a été enregistré.';
function changerPositions(fn) {
  const f = lirePositions();
  if (!f.lisible) throw new HttpError(409, ILLISIBLE_POS);
  const positions = fn(f.positions);
  if (positions.join() !== f.positions.join() || f.absent) ecrireJson(FICHIER_POSITIONS, { v: 1, positions }, 1);
  return { positions, lisible: true, time: new Date().toISOString() };
}

// Icones choisies (V2.1 etape icones ; cartes §4) : donnees/icones.json {v: 1, equipements: {id d'equipement: nom}} (fichier a part : une version precedente qui reecrit
// equipements.json ne les efface pas ; absent = icones par defaut ; illisible : jamais reecrit, ecritures refusees ; ignore par une version precedente ; 2000 au plus ; dans sauvegarde.sh).
// Nouvelle icone d'equipement : ICONES_EQUIPEMENTS ici ET PACK de public/icones.js (meme liste, meme ordre).
const FICHIER_ICONES = 'icones.json';
export const ICONES_EQUIPEMENTS = Object.freeze([
  'porte', 'fenetre', 'garage', 'portail', 'volet', 'store', 'baie', 'boite_lettres',
  'ampoule', 'plafonnier', 'lampadaire', 'lampe_bureau', 'applique', 'guirlande', 'spot', 'ruban',
  'prise', 'tv', 'enceinte', 'purificateur', 'ventilateur', 'radiateur', 'lave_linge', 'cafetiere',
  'capteur', 'thermometre', 'goutte', 'mouvement', 'telecommande', 'bouton', 'hub', 'cadenas',
]);
export function analyserIcones(texte) {
  if (texte === null || texte === undefined) return { icones: {}, lisible: true, absent: true };
  let j;
  try { j = JSON.parse(texte); } catch (e) { return { icones: {}, lisible: false, absent: false }; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || (j.equipements !== undefined && (!j.equipements || typeof j.equipements !== 'object' || Array.isArray(j.equipements)))) return { icones: {}, lisible: false, absent: false };
  const icones = {};
  for (const [k, v] of Object.entries(j.equipements || {})) if (CLE_RE.test(k) && ICONES_EQUIPEMENTS.includes(v) && Object.keys(icones).length < MAX_CONNUS) icones[k] = v;
  return { icones, lisible: true, absent: false };
}
// Icone posee (nom du pack) ou retiree (null : icone par defaut) ; rend une copie ; refus : HttpError 400
export function poserIcone(icones, id, nomIcone) {
  if (typeof id !== 'string' || !CLE_RE.test(id)) throw new HttpError(400, 'Appareil invalide.');
  if (nomIcone !== null && !ICONES_EQUIPEMENTS.includes(nomIcone)) throw new HttpError(400, 'Icône inconnue.');
  const n = { ...icones };
  if (nomIcone === null) delete n[id]; else { if (!n[id] && Object.keys(n).length >= MAX_CONNUS) throw new HttpError(409, 'Trop d\'icônes enregistrées.'); n[id] = nomIcone; }
  return n;
}
const lireIcones = () => lireDonnee(FICHIER_ICONES, analyserIcones, () => ({ icones: {} }));
// Categories choisies (V2.4 etape categories-choix, decision du 30/11) : donnees/categories.json {v: 1, equipements: {id d'equipement: cle}} (meme forme et memes regles
// que icones.json : fichier a part, absent = categories automatiques, illisible : jamais reecrit, ecritures refusees ; 2000 au plus ; dans sauvegarde.sh ; sans secret).
// Cles : CATEGORIES_EQUIPEMENTS ici ET CATEGORIES de public/equipements-lecture.js (meme liste) ; une cle retiree d'une version suivante est ignoree a la lecture.
const FICHIER_CATEGORIES = 'categories.json';
export const CATEGORIES_EQUIPEMENTS = Object.freeze(['eclairage', 'prises', 'ouvrants', 'climat', 'securite', 'multimedia', 'robots', 'autres']);
export function analyserCategories(texte) {
  const a = analyserChoix(texte, CATEGORIES_EQUIPEMENTS);
  return { categories: a.choix, lisible: a.lisible, absent: a.absent };
}
// Categorie posee (cle) ou retiree (null : categorie automatique) ; rend une copie ; refus : HttpError 400
export function poserCategorie(categories, id, cle) {
  if (typeof id !== 'string' || !CLE_RE.test(id)) throw new HttpError(400, 'Appareil invalide.');
  if (cle !== null && !CATEGORIES_EQUIPEMENTS.includes(cle)) throw new HttpError(400, 'Catégorie inconnue.');
  const n = { ...categories };
  if (cle === null) delete n[id]; else { if (!n[id] && Object.keys(n).length >= MAX_CONNUS) throw new HttpError(409, 'Trop de catégories enregistrées.'); n[id] = cle; }
  return n;
}
// Lecture commune d'un fichier {v: 1, equipements: {id: valeur d'une liste fermee}} (categories.json)
function analyserChoix(texte, permis) {
  if (texte === null || texte === undefined) return { choix: {}, lisible: true, absent: true };
  let j;
  try { j = JSON.parse(texte); } catch (e) { return { choix: {}, lisible: false, absent: false }; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || (j.equipements !== undefined && (!j.equipements || typeof j.equipements !== 'object' || Array.isArray(j.equipements)))) return { choix: {}, lisible: false, absent: false };
  const choix = {};
  for (const [k, v] of Object.entries(j.equipements || {})) if (CLE_RE.test(k) && permis.includes(v) && Object.keys(choix).length < MAX_CONNUS) choix[k] = v;
  return { choix, lisible: true, absent: false };
}
const lireCategories = () => lireDonnee(FICHIER_CATEGORIES, analyserCategories, () => ({ categories: {} }));
// Categories personnalisees (V2.5 etape categories-perso, demande du 09/12 : categories propres a Domowa, aucune synchro avec les etiquettes de Home Assistant) :
// donnees/categories-perso.json {v: 1, categories: [{id: perso-<8 hex>, nom, cree_le}], equipements: {id d'equipement: id de categorie perso}} (fichier a part : une version
// precedente l'ignore et ne le reecrit jamais ; absent = aucune ; illisible : jamais reecrit, ecritures refusees ; 20 categories, noms de 30 caracteres, uniques sans
// la casse et distincts des 8 categories integrees ; dans sauvegarde.sh ; sans secret). Un equipement range ici n'a plus d'entree dans categories.json (la categorie perso prime).
const FICHIER_PERSO = 'categories-perso.json';
export const MAX_PERSO = 20, NOM_PERSO_MAX = 30;
const PERSO_RE = /^perso-[0-9a-f]{8}$/;
// Libelles des categories integrees (memes que CATEGORIES de public/equipements-lecture.js, verifie par l'essai unitaire) : un nom perso ne les reprend pas
export const LIBELLES_CATEGORIES = Object.freeze(['Éclairage', 'Prises', 'Ouvrants', 'Climat', 'Sécurité', 'Multimédia', 'Robots', 'Autres']);
// Nom d'une categorie : texte sans caractere de controle, espaces resserres, 1 a 30 caracteres ; sinon null
export function nomPerso(v) {
  if (typeof v !== 'string') return null;
  const n = v.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim();
  return n && [...n].length <= NOM_PERSO_MAX ? n : null;
}
const videPerso = () => ({ categories: [], equipements: {} });
export function analyserPerso(texte) {
  if (texte === null || texte === undefined) return { ...videPerso(), lisible: true, absent: true };
  let j;
  try { j = JSON.parse(texte); } catch (e) { return { ...videPerso(), lisible: false, absent: false }; }
  if (!j || typeof j !== 'object' || Array.isArray(j) || (j.categories !== undefined && !Array.isArray(j.categories))
    || (j.equipements !== undefined && (!j.equipements || typeof j.equipements !== 'object' || Array.isArray(j.equipements)))) return { ...videPerso(), lisible: false, absent: false };
  const categories = [], vus = new Set();
  for (const c of j.categories || []) {
    const n = c && nomPerso(c.nom);
    if (!c || typeof c !== 'object' || !PERSO_RE.test(c.id) || !n || vus.has(c.id) || categories.length >= MAX_PERSO) continue;
    vus.add(c.id); categories.push({ id: c.id, nom: n, cree_le: date(c.cree_le) || '' });
  }
  const equipements = {};
  for (const [k, v] of Object.entries(j.equipements || {})) if (CLE_RE.test(k) && vus.has(v) && Object.keys(equipements).length < MAX_CONNUS) equipements[k] = v;
  return { categories, equipements, lisible: true, absent: false };
}
const memeNom = (a, b) => a.toLocaleLowerCase('fr') === b.toLocaleLowerCase('fr');
function nomLibre(categories, nom, sauf) {
  const n = nomPerso(nom);
  if (!n) throw new HttpError(400, 'Nom invalide (1 à ' + NOM_PERSO_MAX + ' caractères).');
  if (LIBELLES_CATEGORIES.some((l) => memeNom(l, n)) || categories.some((c) => c.id !== sauf && memeNom(c.nom, n))) throw new HttpError(409, 'Une catégorie porte déjà ce nom.');
  return n;
}
// Fonctions pures (rendent une copie ; refus : HttpError) : creer (id et date fournis), renommer, supprimer (ses equipements repassent en automatique), ranger (null : retire)
export function creerPerso(etat, nom, id, le) {
  if (etat.categories.length >= MAX_PERSO) throw new HttpError(409, MAX_PERSO + ' catégories personnalisées au plus.');
  const n = nomLibre(etat.categories, nom, null);
  return { categories: etat.categories.concat([{ id, nom: n, cree_le: le }]), equipements: { ...etat.equipements } };
}
function trouverPerso(etat, id) {
  if (typeof id !== 'string' || !etat.categories.some((c) => c.id === id)) throw new HttpError(404, 'Catégorie introuvable.');
}
export function renommerPerso(etat, id, nom) {
  trouverPerso(etat, id);
  const n = nomLibre(etat.categories, nom, id);
  return { categories: etat.categories.map((c) => (c.id === id ? { ...c, nom: n } : c)), equipements: { ...etat.equipements } };
}
export function supprimerPerso(etat, id) {
  trouverPerso(etat, id);
  const equipements = {};
  for (const [k, v] of Object.entries(etat.equipements)) if (v !== id) equipements[k] = v;
  return { categories: etat.categories.filter((c) => c.id !== id), equipements };
}
export function rangerPerso(etat, eq, id) {
  if (typeof eq !== 'string' || !CLE_RE.test(eq)) throw new HttpError(400, 'Appareil invalide.');
  if (id !== null) trouverPerso(etat, id);
  const equipements = { ...etat.equipements };
  if (id === null) delete equipements[eq]; else { if (!equipements[eq] && Object.keys(equipements).length >= MAX_CONNUS) throw new HttpError(409, 'Trop de catégories enregistrées.'); equipements[eq] = id; }
  return { categories: etat.categories, equipements };
}
const lirePerso = () => lireDonnee(FICHIER_PERSO, analyserPerso, videPerso);
const ILLISIBLE_PERSO = 'Catégories personnalisées illisibles sur le serveur (categories-perso.json) : rien n\'a été enregistré.';
const ILLISIBLE_CAT = 'Catégories illisibles sur le serveur (categories.json) : rien n\'a été enregistré.';
const ecrirePerso = (e) => ecrireJson(FICHIER_PERSO, { v: 1, categories: e.categories, equipements: e.equipements }, 1);
const persoPublic = (e) => e.categories.map((c) => ({ id: c.id, nom: c.nom }));
function changerPerso(fn) {
  const f = lirePerso();
  if (!f.lisible) throw new HttpError(409, ILLISIBLE_PERSO);
  const n = fn(f);
  ecrirePerso(n);
  return n;
}

const lire = () => lireDonnee(FICHIER, analyser, () => ({ connus: {} }));
// Piece affichee de chaque equipement (pieceDe : rangement local, pieces locales, pieces du hub vues dans la liste).
export function avecPieces(liste) {
  const reg = lireRegistre(), piecesHub = new Map();
  for (const e of liste) if (e.piece && e.piece.id) piecesHub.set(e.piece.id, String(e.piece.name || e.piece.id));
  return liste.map((e) => ({ ...e, piece: pieceDe(e, reg.rangement, reg.locales, piecesHub) }));
}
const ecrire = (connus) => ecrireJson(FICHIER, { v: 1, connus }, 1);
const ILLISIBLE = 'Suivi des appareils illisible sur le serveur (equipements.json) : rien n\'a été enregistré.';

// Piece d'un equipement : rangement local d'un de ses elements (pieces.json : piece locale, ou piece d'un hub connue par un equipement), sinon celle du hub, sinon « Autres ».
export function pieceDe(e, rangement, locales, piecesHub) {
  for (const el of e.elements || []) {
    const p = rangement[el];
    if (!p) continue;
    const l = locales.find((x) => x.id === p);
    if (l) return { id: l.id, name: l.nom };
    if (piecesHub.has(p)) return { id: p, name: piecesHub.get(p) };
  }
  return e.piece && e.piece.id ? { id: e.piece.id, name: String(e.piece.name || e.piece.id) } : { id: null, name: 'Autres' };
}

const pour = (s) => typeof s === 'string' && s.length <= 200;
// Alarmes en cours (V2.1 etape alarmes ; cartes §3) : capacites d'alerte (fuite, fumee, monoxyde, gaz) vraies d'un equipement present -> [{id, nom, piece, cap, depuis}]
// (depuis : heure retenue par le serveur, ou null) ; plus recente d'abord, sans heure ensuite (ordre du nom) ; 20 au plus. Pur (banc/unitaires/equipements.test.mjs).
const ALERTES = ['fuite', 'fumee', 'monoxyde', 'gaz'];
export function alarmes(liste) {
  const r = [];
  for (const e of liste || []) {
    if (!e || e.absent || !Array.isArray(e.capacites)) continue;
    for (const c of e.capacites) if (c && ALERTES.includes(c.cap) && c.valeur === true) r.push({ id: e.id, nom: nom(e.nom), piece: e.piece && e.piece.name ? nom(e.piece.name) : null, cap: c.cap, depuis: date(c.depuis) });
  }
  return r.sort((a, b) => (b.depuis || '').localeCompare(a.depuis || '') || a.nom.localeCompare(b.nom, 'fr') || a.cap.localeCompare(b.cap)).slice(0, 20);
}
// Presence (V2.2 ha-localisation ; carte « Présence » de l'accueil, public/presence.js) : personnes (capacite localisation marquee personne) d'un equipement present -> [{id, nom, zone, maison}]
// (zone : texte de la capacite, « À la maison », « Absent » ou nom de zone ; jamais de coordonnees) ; ordre du nom ; 12 au plus. Pur (banc/unitaires/equipements.test.mjs).
export function presence(liste) {
  const r = [];
  for (const e of liste || []) {
    if (!e || e.absent || !Array.isArray(e.capacites)) continue;
    const c = e.capacites.find((x) => x && x.cap === 'localisation' && x.personne === true);
    if (c) r.push({ id: e.id, nom: nom(e.nom), zone: typeof c.valeur === 'string' && c.valeur.length <= 200 ? c.valeur : null, maison: c.maison === true });
  }
  return r.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id)).slice(0, 12);
}
// V2.3 etape droits : equipement vu par un appareil Usage (copie ; pur, banc/unitaires/droits.test.mjs) : coordonnees GPS sans valeur ; commande sensible ou de securite
// (reservee de core/capacites.mjs) rendue en lecture seule (ecriture false) ; les deux marquees reservee (mention « Réservé à un appareil Admin » de la vue) ; absorbees de meme.
export function vuUsage(e) {
  const k = (c) => {
    if (!c || typeof c !== 'object') return c;
    let o = c;
    if (c.cap === 'coordonnees') o = { ...o, valeur: null, reservee: true };
    else if (c.ecriture && reservee(c)) o = { ...o, ecriture: false, reservee: true };
    return Array.isArray(o.absorbees) ? { ...o, absorbees: o.absorbees.map(k) } : o;
  };
  return Array.isArray(e && e.capacites) ? { ...e, capacites: e.capacites.map(k) } : e;
}
// V2.5 etape ha-systeme : elements systeme (systeme === true) a part, sans « Nouveau » ; ordre garde. Pur (banc/unitaires/equipements.test.mjs).
export function aPart(tous) {
  const liste = [], systeme = [];
  for (const e of tous || []) if (e && e.systeme === true) systeme.push({ ...e, nouveau: false }); else liste.push(e);
  return { liste, systeme };
}
const alarmesDe = (r) => alarmes(avecPieces(masquerTous(r.equipements, lireMasques().masques)));
// Notifications (core/alertes.mjs) : alarmes en cours, relues toutes les 15 s et dès qu'un hub annonce un changement ; hub muet : ses alarmes déjà connues sont gardées
// (une panne ne retire jamais la notification d'une fuite). Pur (banc/unitaires/alertes.test.mjs) : precedentes, actuelles : [alarme], repondu : [ids d'adaptateurs].
export const alarmesTenues = (precedentes, actuelles, repondu) => actuelles.concat(precedentes.filter((a) => !repondu.includes(a.id.split(':')[0])));
let connues = [];
declarerAlertes('alarmes', { lire: async () => {
  const r = await equipements(false);
  connues = alarmesTenues(connues, alarmesDe(r), r.repondu);
  return { alertes: connues.map((a) => ({ id: 'alarme|' + a.id + '|' + a.cap + '|' + (a.depuis || ''), type: a.cap, nom: a.nom, piece: a.piece, le: a.depuis ? Date.parse(a.depuis) : null })) };
} });
surChangement(() => signalerAlertes('alarmes'));
export const routes = [
  // ?frais=1 : sans le cache court (bouton Actualiser de la vue)
  ['GET', '/api/equipements', async (c) => {
    const frais = /[?&]frais=1(&|$)/.test(String(c.req.url || ''));
    // V2.5 etape appareils-visibles : lecture de tous (suivi : un appareil masque n'est jamais « Absent du hub »), masques retires ensuite ; ?tous=1 (Admin) : rendus a part dans invisibles
    const r = await equipements(frais, true), mv = masques(), cache = (e) => !!mv && mv.equipements.has(e.id);
    const f = lire();
    const s = suivre(f.connus, r.equipements, r.repondu, Date.now(), f.absent);
    let lisible = f.lisible;
    if (f.lisible && s.change && (!f.absent || r.repondu.length)) { try { ecrire(s.connus); } catch (e) { lisible = false; } }
    const ic = lireIcones().icones, ca = lireCategories().categories, pe = lirePerso(), cat = (id) => pe.equipements[id] || ca[id];
    // V2.5 etape ha-systeme : elements systeme d'un hub (equipement systeme: true, ex. modules complementaires de Home Assistant) a part, dans systeme (fenetre Hubs) : jamais dans
    // equipements (vue Equipements, accueil, pieces, categories) ; suivis comme les autres (suivre : jamais « Absent du hub » parce qu'ils sont a part)
    // V2.5 etape capacites-masquees : capacites decochees retirees (masquees annoncees a part pour la fenetre « Capacités »)
    const mq = lireMasques();
    const sans = new Set(r.equipements.filter(sansCapacite).map((e) => e.id)); // etape appareils-enfants : masque par defaut (dit dans la fenetre « Appareils visibles »), avant les capacites decochees
    const tous = masquerTous(avecPieces(r.equipements), mq.masques).map((e) => ({ ...e, nouveau: f.lisible && s.nouveaux.has(e.id), ...(ic[e.id] ? { icone: ic[e.id] } : {}), ...(cat(e.id) ? { categorie: cat(e.id) } : {}) }));
    const { liste: tousVisibles, systeme } = aPart(tous);
    const abs = (a) => ({ id: a.id, adapter: a.id.split(':')[0], nom: a.nom || '(sans nom)', absent: true, absent_depuis: a.absent_depuis, joignable: false, piece: { id: null, name: 'Autres' },
      elements: [], capacites: [], codes: [], inconnues: 0, nouveau: false });
    const liste = tousVisibles.filter((e) => !cache(e)), invisibles = tousVisibles.filter(cache);
    for (const a of s.absents) (cache(a) ? invisibles : liste).push(abs(a));
    // V2.3 etape droits : appareil Usage, position GPS retiree et commandes sensibles ou de securite en lecture (vuUsage)
    const admin = roleDemande(c.req) === 'admin';
    const plus = {};
    if (admin && /[?&]tous=1(&|$)/.test(String(c.req.url || ''))) {
      // Masque mais ni lu ni absent (hub injoignable) : nom du fichier, sans capacite
      const vus = new Set(invisibles.map((e) => e.id)), f = lireVisibles();
      for (const id of Object.keys(f.masques)) if (!vus.has(id)) invisibles.push({ ...abs({ id, nom: (f.masques[id] || {}).nom }), absent_depuis: null, non_lu: true });
      for (const l of [liste, invisibles]) l.forEach((e) => { if (sans.has(e.id)) e.sans_capacite = true; });
      plus.invisibles = invisibles;
      plus.visibles_lisible = f.lisible;
    }
    for (const l of [liste, systeme]) l.forEach((e) => { if (!e.absent && donneesDe(e, admin).length) e.historique = true; }); // bouton « Historique »
    return { equipements: admin ? liste : liste.map(vuUsage), systeme: admin ? systeme : systeme.map(vuUsage), pannes: r.pannes, lisible, categories_perso: persoPublic(pe), perso_lisible: pe.lisible, masques_lisible: mq.lisible, distant: !!c.req.distant, ...plus, time: new Date().toISOString() };
  }],
  // Alarmes en cours (bandeau de toutes les vues, public/alarmes.js) : liste courte, depuis le cache court des equipements
  ['GET', '/api/equipements/alarmes', async () => {
    return { alarmes: alarmesDe(await equipements(false)), time: new Date().toISOString() };
  }],
  // Presence (V2.2 ha-localisation) : carte « Présence » de l'accueil, depuis le cache court des equipements ; zone seulement, jamais de coordonnees
  ['GET', '/api/equipements/presence', async () => {
    const r = await equipements(false);
    return { presence: presence(masquerTous(r.equipements, lireMasques().masques)), time: new Date().toISOString() };
  }],
  // Icones (etape icones) : par equipement et par element (une lampe : la meme icone dans les vues Lumieres et Equipements)
  ['GET', '/api/equipements/icones', async () => {
    const f = lireIcones(), elements = {};
    if (Object.keys(f.icones).length) {
      const r = await equipements(false);
      for (const e of r.equipements) if (f.icones[e.id]) for (const x of e.elements || []) if (typeof x === 'string') elements[x] = f.icones[e.id];
    }
    return { equipements: f.icones, elements, pack: ICONES_EQUIPEMENTS, lisible: f.lisible, time: new Date().toISOString() };
  }],
  // {id, icone: nom du pack | null (icone par defaut)}
  ['POST', '/api/equipements/icone', async (c) => {
    const b = await c.corps();
    if (!b || (b.icone !== null && typeof b.icone !== 'string')) throw new HttpError(400, 'Icône invalide.');
    const f = lireIcones();
    if (!f.lisible) throw new HttpError(409, 'Icônes illisibles sur le serveur (icones.json) : rien n\'a été enregistré.');
    const n = poserIcone(f.icones, b.id, b.icone);
    ecrireJson(FICHIER_ICONES, { v: 1, equipements: n }, 1);
    return { ok: true, equipements: n, time: new Date().toISOString() };
  }, { droit: 'usage' }],
  // V2.4 etape categories-choix : {id, categorie: cle de CATEGORIES_EQUIPEMENTS | id perso (V2.5) | null (categorie automatique)} ; Admin (rangement commun a tous les appareils).
  // Categorie perso : ecrite dans categories-perso.json, puis l'entree de categories.json retiree ; integree ou automatique : l'inverse. Fichier illisible a ecrire : 409, rien ecrit.
  ['POST', '/api/equipements/categorie', async (c) => {
    const b = await c.corps();
    if (!b || (b.categorie !== null && typeof b.categorie !== 'string')) throw new HttpError(400, 'Catégorie invalide.');
    const f = lireCategories(), p = lirePerso(), perso = typeof b.categorie === 'string' && PERSO_RE.test(b.categorie);
    if (perso) {
      if (!p.lisible) throw new HttpError(409, ILLISIBLE_PERSO);
      const np = rangerPerso(p, b.id, b.categorie);
      if (f.categories[b.id] && !f.lisible) throw new HttpError(409, ILLISIBLE_CAT);
      ecrirePerso(np);
      if (f.categories[b.id]) { const n = { ...f.categories }; delete n[b.id]; ecrireJson(FICHIER_CATEGORIES, { v: 1, equipements: n }, 1); }
      return { ok: true, categories_perso: persoPublic(np), time: new Date().toISOString() };
    }
    if (!f.lisible) throw new HttpError(409, ILLISIBLE_CAT);
    const n = poserCategorie(f.categories, b.id, b.categorie);
    ecrireJson(FICHIER_CATEGORIES, { v: 1, equipements: n }, 1);
    if (p.lisible && p.equipements[b.id]) ecrirePerso(rangerPerso(p, b.id, null));
    return { ok: true, equipements: n, categories_perso: persoPublic(p), time: new Date().toISOString() };
  }, { droit: 'admin' }],
  // V2.5 etape categories-perso : {nom, equipement?} -> {ok, id, categories_perso} ; equipement : y est range aussitot (comme POST categorie)
  ['POST', '/api/equipements/categories/creer', async (c) => {
    const b = await c.corps();
    if (!b) throw new HttpError(400, 'Catégorie invalide.');
    if (b.equipement !== undefined && (typeof b.equipement !== 'string' || !CLE_RE.test(b.equipement))) throw new HttpError(400, 'Appareil invalide.');
    const f = b.equipement ? lireCategories() : null;
    if (f && f.categories[b.equipement] && !f.lisible) throw new HttpError(409, ILLISIBLE_CAT);
    const id = 'perso-' + crypto.randomBytes(4).toString('hex');
    const n = changerPerso((p) => { const x = creerPerso(p, b.nom, id, new Date().toISOString()); return b.equipement ? rangerPerso(x, b.equipement, id) : x; });
    if (f && f.categories[b.equipement]) { const k = { ...f.categories }; delete k[b.equipement]; ecrireJson(FICHIER_CATEGORIES, { v: 1, equipements: k }, 1); }
    return { ok: true, id, categories_perso: persoPublic(n), time: new Date().toISOString() };
  }, { droit: 'admin' }],
  ['POST', '/api/equipements/categories/renommer', async (c) => {
    const b = await c.corps();
    if (!b) throw new HttpError(400, 'Catégorie invalide.');
    const n = changerPerso((p) => renommerPerso(p, b.id, b.nom));
    return { ok: true, categories_perso: persoPublic(n), time: new Date().toISOString() };
  }, { droit: 'admin' }],
  // {id} : ses equipements repassent en categorie automatique
  ['POST', '/api/equipements/categories/supprimer', async (c) => {
    const b = await c.corps();
    if (!b) throw new HttpError(400, 'Catégorie invalide.');
    const n = changerPerso((p) => supprimerPerso(p, b.id));
    return { ok: true, categories_perso: persoPublic(n), time: new Date().toISOString() };
  }, { droit: 'admin' }],
  // {ids: [identifiants d'equipements vus]} : « Nouveau » retire (equipements actuellement rendus par un hub seulement)
  ['POST', '/api/equipements/vus', async (c) => {
    const b = await c.corps();
    if (!b || !Array.isArray(b.ids) || !b.ids.length || b.ids.length > 500 || !b.ids.every((i) => typeof i === 'string' && CLE_RE.test(i))) throw new HttpError(400, 'Liste d\'appareils invalide.');
    const f = lire();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const r = await equipements(false), par = new Map(r.equipements.map((e) => [e.id, e]));
    let n = 0;
    for (const i of b.ids) {
      const e = par.get(i);
      if (!e || f.connus[i] || Object.keys(f.connus).length >= MAX_CONNUS) continue;
      f.connus[i] = { vu_le: new Date().toISOString(), nom: nom(e.nom) }; n++;
    }
    if (n) ecrire(f.connus);
    return { ok: true, vus: n, time: new Date().toISOString() };
  }, { droit: 'usage', corps: 128 * 1024 }], // V2.3 etape droits (choix du 28/11) : « Nouveau » retire aussi par un appareil Usage
  // {id, confirm: true} : equipement absent du hub oublie (son rangement dans pieces.json est garde)
  ['POST', '/api/equipements/oublier', async (c) => {
    const b = await c.corps();
    if (!b || b.confirm !== true || typeof b.id !== 'string' || !CLE_RE.test(b.id)) throw new HttpError(400, 'Confirmation requise.');
    const f = lire();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const e = f.connus[b.id];
    if (!e || !e.absent_depuis) throw new HttpError(409, 'Appareil présent sur le hub : il ne peut pas être oublié.');
    delete f.connus[b.id];
    ecrire(f.connus);
    return { ok: true, time: new Date().toISOString() };
  }, { droit: 'admin' }],
  ['GET', '/api/equipements/positions', async () => { const f = lirePositions(); return { positions: f.positions, lisible: f.lisible, time: new Date().toISOString() }; }],
  ['POST', '/api/equipements/positions', async (c) => { const b = await c.corps(); return changerPositions((l) => ajouterPosition(l, b && b.position)); }, { droit: 'admin' }],
  ['POST', '/api/equipements/positions/supprimer', async (c) => { const b = await c.corps(); return changerPositions((l) => retirerPosition(l, b && b.position)); }, { droit: 'admin' }],
  // {element, cap, valeur?, confirm?, options?} (options, V2.2 ha-ouvrants : code d'alarme ou de serrure, ton, volume, duree ; jamais gardees ni journalisees) : une capacite ecrivable de l'equipement (validee par son descripteur ; une commande a la fois par equipement ; relu 1 s apres)
  ['POST', /^\/api\/equipements\/([^/]{1,220})\/capacite$/, async (c) => {
    let id;
    try { id = decodeURIComponent(c.m[1]); } catch (e) { throw new HttpError(400, 'Appareil invalide.'); }
    const b = await c.corps();
    if (!CLE_RE.test(id) || !b || !pour(b.element) || !b.element || !pour(b.cap) || !/^[a-z_]{1,40}$/.test(b.cap)) throw new HttpError(400, 'Commande invalide.');
    const e = await ecrireCapacite(id, b.element, b.cap, b.valeur === undefined ? null : b.valeur, b.confirm === true, b.options, roleDemande(c.req) === 'admin'); // V2.3 etape droits : sensible ou securite reservee a un appareil Admin (403 avant tout envoi)
    return { ok: true, equipement: e, time: new Date().toISOString() };
  }, { droit: 'usage' }],
  // V2.5 etape equipement-nom : {nom: texte 1-60 | null (nom d'origine)} : nom de l'appareil dans son hub (renommerEquipement de core/appareils.mjs) ; Admin (change le hub, comme renommer une scene du hub)
  ['POST', /^\/api\/equipements\/([^/]{1,220})\/nom$/, async (c) => {
    let id;
    try { id = decodeURIComponent(c.m[1]); } catch (e) { throw new HttpError(400, 'Appareil invalide.'); }
    const b = await c.corps();
    if (!CLE_RE.test(id) || !b || !('nom' in b)) throw new HttpError(400, 'Nom invalide.');
    const e = await renommerEquipement(id, b.nom);
    return { ok: true, equipement: e, time: new Date().toISOString() };
  }, { droit: 'admin' }],
  // Etape type-hub : {element, type (code d'un choix de typeHub), confirm: true} : type de l'appareil dans son hub (changerTypeEquipement de core/appareils.mjs) ; Admin
  ['POST', /^\/api\/equipements\/([^/]{1,220})\/type$/, async (c) => {
    let id;
    try { id = decodeURIComponent(c.m[1]); } catch (e) { throw new HttpError(400, 'Appareil invalide.'); }
    const b = await c.corps();
    if (!CLE_RE.test(id) || !b || !pour(b.element) || !b.element || typeof b.type !== 'string' || !/^[a-z_]{1,40}$/.test(b.type)) throw new HttpError(400, 'Type invalide.');
    if (b.confirm !== true) throw new HttpError(409, 'Confirmation requise.');
    const e = await changerTypeEquipement(id, b.element, b.type);
    return { ok: true, equipement: e, time: new Date().toISOString() };
  }, { droit: 'admin' }],
  // {id, element, cap} : code d'appairage (capacite secrete) d'un element, sur demande ; ecoute locale seulement (contrat « Mode distant » : req.distant pose par server.mjs) ;
  // une capacite a la fois ; jamais journalise ni garde (reponse no-store de core/http.mjs) ; refuse en mode distant meme pour un appareil autorise.
  ['POST', '/api/equipements/code', async (c) => {
    if (c.req.distant) throw new HttpError(403, 'Le code d\'appairage s\'affiche sur la machine du serveur seulement.');
    const b = await c.corps();
    if (!b || !pour(b.id) || !CLE_RE.test(b.id) || !pour(b.element) || !b.element || !pour(b.cap) || !b.cap) throw new HttpError(400, 'Demande invalide.');
    const k = await codeAppairage(b.id, b.element, b.cap);
    if (!k) throw new HttpError(404, 'Aucun code d\'appairage pour cet élément.');
    return { code: { libelle: k.libelle, valeur: k.valeur }, time: new Date().toISOString() };
  }, { droit: 'admin' }],
];
// FIN
