// @zone distant | Appareils autorises a joindre l'ecoute reseau (V1.8, mode distant) : code d'appairage (8 chiffres, usage unique, 5 min, en memoire ; 5 erreurs : code annule et 5 min d'attente), jeton par appareil (32 octets aleatoires, cookie « domowa »), donnees/clients.json (600 : [{id, nom, cree_le, vu_le, empreinte, role?}], empreinte = SHA-256 du jeton, jamais le jeton ; 10 au plus ; illisible : jamais reecrit, aucun acces reseau), revocation.
// @ts-check (qualite 2026-11-28 : contrat verifie par tsc --checkJs, banc/LISEZMOI.md « Typage »)
// V2.3 etape droits : role de chaque appareil autorise (admin | usage ; champ absent = admin : appareils autorises avant cette etape, rien ne change pour eux ; autre valeur = usage) ;
// le code d'appairage porte le role choisi (usage par defaut), l'appareil qui le consomme le recoit (champ ecrit) ; changerRole(id, role) ; une version precedente ignore le champ.
// creerAcces({maintenant, lire, ecrire, journal}) : dependances remplacables (essais unitaires : banc/unitaires/acces.test.mjs) ; acces = instance du serveur.
// Jamais dans le journal, une reponse (hors POST /api/appairage/code pour le code, affiche a l'ecran) ni une URL : le code, le jeton, le cookie, l'empreinte du jeton.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DONNEES, log, ecrireAtomique } from './outils.mjs';
import { HttpError } from './http.mjs';

/** @typedef {'admin' | 'usage'} Role */
/** @typedef {{id: string, nom: string, empreinte: string, cree_le?: string, vu_le?: string, role?: string}} EntreeClient ligne de clients.json (jamais le jeton) */
/** @typedef {{id: string, nom: string, role: Role}} Client appareil reconnu (sans secret) */
/**
 * Dependances remplacables (essais) ; absentes : horloge, clients.json, journal du serveur.
 * @typedef {object} OptionsAcces
 * @property {() => number} [maintenant]
 * @property {() => EntreeClient[] | null} [lire] absent : [] ; illisible : null
 * @property {(liste: EntreeClient[]) => void} [ecrire]
 * @property {(...parts: string[]) => void} [journal]
 */
/**
 * @typedef {object} Acces
 * @property {(enTeteCookie: string | undefined) => Client | null} authentifier
 * @property {(role?: string | null) => {code: string, expire: string, duree: number, role: Role}} demanderCode
 * @property {() => {expire: string, role: Role} | null} codeEnCours
 * @property {(saisi: unknown, nom: unknown) => {jeton: string, client: Client}} appairer
 * @property {(id: string) => void} revoquer
 * @property {(id: string, role: string) => void} changerRole
 * @property {(courant?: string | null) => {id: string, nom: string, cree_le: string | null, vu_le: string | null, courant: boolean, role: Role}[]} lister
 * @property {() => boolean} lisible
 * @property {() => number} nombre
 */

export const COOKIE = 'domowa';
export const MAX_CLIENTS = 10, DUREE_CODE = 5 * 60000, ERREURS_MAX = 5, BLOCAGE = 5 * 60000, NOM_MAX = 30, DUREE_COOKIE = 365 * 86400;
const VU_PAS = 3600000; // vu_le n'est reecrit qu'une fois par heure au plus
const JETON_RE = /^[A-Za-z0-9_-]{43}$/, ID_RE = /^[a-z0-9]{8}$/, EMPREINTE_RE = /^[0-9a-f]{64}$/;
export const ROLES = ['admin', 'usage'];
// Role d'un appareil de clients.json : absent = admin (migration sans ecriture), 'usage' ou toute autre valeur = usage (une valeur inconnue ne donne jamais tous les droits)
/** @type {(c: EntreeClient | null | undefined) => Role} */
export const roleDe = (c) => (!c || c.role === undefined || c.role === 'admin' ? 'admin' : 'usage');
const FICHIER = () => path.join(DONNEES, 'clients.json');
const empreinteDe = (jeton) => crypto.createHash('sha256').update(jeton).digest('hex');
const egal = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

// Fichier absent : [] ; illisible ou mal forme : null (aucun client reconnu, aucune ecriture).
function lireFichier() {
  if (!fs.existsSync(FICHIER())) return [];
  try {
    const j = JSON.parse(fs.readFileSync(FICHIER(), 'utf8'));
    if (!Array.isArray(j) || !j.every((c) => c && ID_RE.test(c.id) && EMPREINTE_RE.test(c.empreinte) && typeof c.nom === 'string')) return null;
    return j;
  } catch (e) { return null; }
}
function ecrireFichier(liste) {
  fs.mkdirSync(DONNEES, { recursive: true, mode: 0o700 });
  ecrireAtomique(FICHIER(), JSON.stringify(liste, null, 1), 0o600);
}
// Nom donne a l'appareil : espaces reduits, sans caractere de controle, 1 a 30 caracteres ; null sinon.
/** @param {unknown} n @returns {string | null} */
export function nomValide(n) {
  if (typeof n !== 'string') return null;
  const t = n.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return t.length >= 1 && t.length <= NOM_MAX ? t : null;
}
// Valeur du cookie « domowa » dans l'en-tete Cookie ; null si absente ou mal formee.
/** @param {string | undefined | null} enTete @returns {string | null} */
export function jetonDe(enTete) {
  for (const p of String(enTete || '').split(';')) {
    const i = p.indexOf('=');
    if (i > 0 && p.slice(0, i).trim() === COOKIE) { const v = p.slice(i + 1).trim(); return JETON_RE.test(v) ? v : null; }
  }
  return null;
}
/** @type {(jeton: string) => string} */
export const cookie = (jeton) => COOKIE + '=' + jeton + '; Max-Age=' + DUREE_COOKIE + '; Path=/; HttpOnly; Secure; SameSite=Strict';
export const cookieEfface = () => COOKIE + '=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Strict';

/** @param {OptionsAcces} [o] @returns {Acces} */
export function creerAcces(o = {}) {
  const maintenant = o.maintenant || (() => Date.now());
  const lire = o.lire || lireFichier, ecrire = o.ecrire || ecrireFichier, journal = o.journal || log;
  const iso = () => new Date(maintenant()).toISOString();
  /** @type {EntreeClient[] | null | undefined} */
  let liste;            // undefined : pas encore lu ; null : fichier illisible ; sinon la liste (le serveur est le seul a ecrire)
  /** @type {{valeur: string, expire: number, erreurs: number, role: Role} | null} */
  let code = null;      // {valeur, expire (ms), erreurs, role}
  let bloque = 0;       // instant (ms) jusqu'auquel appairage et nouveaux codes sont refuses
  const clients = () => { if (liste === undefined) { liste = lire(); if (liste === null) journal('acces : clients.json illisible, aucun appareil autorisé (fichier laissé tel quel)'); } return liste; };
  const exiger = () => { const l = clients(); if (l === null) throw new HttpError(500, 'Liste des appareils autorisés illisible (donnees/clients.json) : la corriger ou la retirer, serveur arrêté.'); return l; };
  const attente = () => { const r = bloque - maintenant(); if (r > 0) throw new HttpError(429, 'Trop de codes refusés. Réessayer dans ' + Math.ceil(r / 60000) + ' min.'); };

  // Client du jeton porte par l'en-tete Cookie, ou null. vu_le note au plus une fois par heure (ecriture en echec : sans effet sur l'acces).
  function authentifier(enTete) {
    const j = jetonDe(enTete), l = clients();
    if (!j || !l) return null;
    const e = empreinteDe(j);
    const c = l.find((x) => egal(x.empreinte, e));
    if (!c) return null;
    const t = maintenant();
    if (!(t - new Date(c.vu_le || 0).getTime() < VU_PAS)) { c.vu_le = iso(); try { ecrire(l); } catch (x) { /* disque : l'acces reste valable */ } }
    return { id: c.id, nom: c.nom, role: roleDe(c) };
  }
  // Nouveau code (remplace le precedent), pour un appareil du role donne (usage par defaut). 400 role inconnu, 429 pendant l'attente, 409 a 10 appareils.
  function demanderCode(role) {
    const r = role === undefined || role === null ? 'usage' : role;
    if (!ROLES.includes(r)) throw new HttpError(400, 'Rôle inconnu (admin ou usage).');
    attente();
    if (exiger().length >= MAX_CLIENTS) throw new HttpError(409, MAX_CLIENTS + ' appareils sont déjà autorisés : en révoquer un d\'abord.');
    code = { valeur: String(crypto.randomInt(0, 100000000)).padStart(8, '0'), expire: maintenant() + DUREE_CODE, erreurs: 0, role: r };
    journal('appairage : code demandé (' + r + ')');
    return { code: code.valeur, expire: new Date(code.expire).toISOString(), duree: DUREE_CODE / 1000, role: r };
  }
  // Code en cours (sans sa valeur) : {expire} | null
  function codeEnCours() { if (code && code.expire <= maintenant()) code = null; return code ? { expire: new Date(code.expire).toISOString(), role: code.role } : null; }
  // Appairage : rend {jeton (pour le cookie, jamais garde), client: {id, nom, role}} (role du code). Le code est consomme des qu'il est reconnu.
  function appairer(saisi, nom) {
    attente();
    const n = nomValide(nom);
    if (typeof saisi !== 'string' || !/^\d{8}$/.test(saisi)) throw new HttpError(400, 'Code à 8 chiffres requis.');
    if (!n) throw new HttpError(400, 'Nom de l\'appareil requis (1 à ' + NOM_MAX + ' caractères).');
    if (!codeEnCours()) throw new HttpError(403, 'Aucun code en cours : en demander un nouveau (fenêtre « Appareils autorisés »).');
    if (!egal(saisi, code.valeur)) {
      code.erreurs++;
      const reste = ERREURS_MAX - code.erreurs;
      journal('appairage : code refusé (' + code.erreurs + '/' + ERREURS_MAX + ')');
      if (reste <= 0) { code = null; bloque = maintenant() + BLOCAGE; throw new HttpError(429, 'Code refusé ' + ERREURS_MAX + ' fois : il est annulé. Demander un nouveau code dans ' + (BLOCAGE / 60000) + ' min.'); }
      throw new HttpError(403, 'Code refusé (' + reste + ' essai' + (reste > 1 ? 's' : '') + ' restant' + (reste > 1 ? 's' : '') + ').');
    }
    const role = code.role || 'usage';
    code = null;
    const l = exiger();
    if (l.length >= MAX_CLIENTS) throw new HttpError(409, MAX_CLIENTS + ' appareils sont déjà autorisés : en révoquer un d\'abord.');
    const jeton = crypto.randomBytes(32).toString('base64url');
    let id; do { id = crypto.randomBytes(6).toString('hex').slice(0, 8); } while (l.some((c) => c.id === id));
    const c = { id, nom: n, cree_le: iso(), vu_le: iso(), empreinte: empreinteDe(jeton), role };
    const suite = l.concat([c]);
    try { ecrire(suite); } catch (e) { throw new HttpError(500, 'Appareil non enregistré (écriture impossible). Demander un nouveau code.'); }
    liste = suite;
    journal('appairage : client ' + id + ' autorisé (' + role + ')');
    return { jeton, client: { id, nom: n, role } };
  }
  function revoquer(id) {
    const l = exiger();
    if (!l.some((c) => c.id === id)) throw new HttpError(404, 'Appareil inconnu.');
    const suite = l.filter((c) => c.id !== id);
    try { ecrire(suite); } catch (e) { throw new HttpError(500, 'Révocation non enregistrée (écriture impossible).'); }
    liste = suite;
    journal('acces : client ' + id + ' révoqué');
  }
  // V2.3 etape droits : role d'un appareil (effet a la requete suivante, sans reconnexion). Fichier illisible : 409, rien n'est ecrit ; meme role : sans ecriture.
  function changerRole(id, role) {
    if (!ROLES.includes(role)) throw new HttpError(400, 'Rôle inconnu (admin ou usage).');
    const l = clients();
    if (l === null) throw new HttpError(409, 'Liste des appareils autorisés illisible (donnees/clients.json) : rôle non changé.');
    const c = l.find((x) => x.id === id);
    if (!c) throw new HttpError(404, 'Appareil inconnu.');
    if (roleDe(c) === role) return; // meme role (absent = admin) : rien a ecrire
    const suite = l.map((x) => (x.id === id ? { ...x, role } : x));
    try { ecrire(suite); } catch (e) { throw new HttpError(500, 'Rôle non enregistré (écriture impossible).'); }
    liste = suite;
    journal('rôle changé (' + id + ') : ' + role);
  }
  // Liste sans secret ; courant : identifiant du client qui demande (null depuis l'ecoute locale)
  const lister = (courant) => (clients() || []).map((c) => ({ id: c.id, nom: c.nom, cree_le: c.cree_le || null, vu_le: c.vu_le || null, courant: c.id === courant, role: roleDe(c) }));
  return { authentifier, demanderCode, codeEnCours, appairer, revoquer, changerRole, lister, lisible: () => clients() !== null, nombre: () => (clients() || []).length };
}
export const acces = creerAcces();
// FIN
