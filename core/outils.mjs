// @zone socle | Utilitaires communs : DIR (racine du projet), DONNEES (donnees/, 700 ; V1.8 : dossier choisi par DOMOWA_DONNEES, choisirDonnees), log horodate, sleep, versionInstallee, withTimeout (10 s), borne (appel borne), lireJson (lecture seule), lireStrict et signalerIllisible (fichier reecrit : illisible jamais reecrit), ecrireAtomique (fsync), ecrireAtomiqueFlux (même schéma pour un flux : gros fichier téléchargé), ecrireJson, ecrireSecret (600), nouvelId.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';

export const DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// Dossier des donnees (V1.8) : variable d'environnement DOMOWA_DONNEES (chemin absolu : conteneur, service), sinon donnees/ a cote du code, comme avant.
// Un chemin relatif ou vide est ignore (un dossier de donnees ne depend jamais du dossier courant).
export function choisirDonnees(env, dir) {
  const v = env && typeof env.DOMOWA_DONNEES === 'string' ? env.DOMOWA_DONNEES.trim() : '';
  return v && path.isAbsolute(v) ? path.resolve(v) : path.join(dir, 'donnees');
}
export const DONNEES = choisirDonnees(process.env, DIR); // donnees et secrets : jamais servis ni empaquetes
export const log = (...a) => console.log(new Date().toISOString(), ...a);
// V2.4 etape serveur-journaux : journal detaille (niveau choisi dans le panneau Serveur, donnees/journal.json, modules/serveur-journaux.mjs) ; detail() n'ecrit qu'en niveau detaille
let detaille = false;
export const journalDetaille = (v) => { if (v !== undefined) detaille = v === true; return detaille; };
export const detail = (...a) => { if (detaille) log('[détail]', ...a); };
// Texte non vide, sans espaces aux bords, n caracteres au plus ; sinon null
export const texte = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Version installee (fichier VERSION, 20 caracteres au plus) ou null s'il manque ; lue au demarrage par les modules qui la donnent au client.
export function versionInstallee() {
  try { return fs.readFileSync(path.join(DIR, 'VERSION'), 'utf8').trim().slice(0, 20) || null; } catch { return null; }
}

export function withTimeout(p, ms = 10000) {
  let t;
  const timeout = new Promise((_, rej) => {
    t = setTimeout(() => rej(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), ms);
  });
  return Promise.race([p, timeout]).finally(() => clearTimeout(t));
}
// Appel borne d'une fonction (d'adaptateur le plus souvent) : une exception synchrone devient un rejet, ms au plus (puis ETIMEDOUT).
export const borne = (fn, ms) => withTimeout(Promise.resolve().then(fn), ms);

// Fichier de donnees a la racine : contenu JSON, ou defaut si absent ou illisible (la validation reste au module appelant).
// Seulement pour une lecture qui n'ecrit jamais ensuite : un module qui reecrit le fichier lit par lireStrict (V2.3 etape donnees-durables).
export function lireJson(nom, defaut) {
  try { return JSON.parse(fs.readFileSync(path.join(DONNEES, nom), 'utf8')); } catch (e) { return defaut; }
}
// Lecture stricte (V2.3 etape donnees-durables) -> {etat: 'absent' | 'ok' | 'illisible', valeur} : absent = ENOENT ; illisible = fichier vide, JSON invalide
// ou autre erreur de lecture (droits, dossier...) ; la validation de forme reste au module, qui appelle alors signalerIllisible. Regle commune :
// illisible = lecture vide pour l'affichage, jamais reecrit, ecritures refusees (409, message qui nomme le fichier) ; journal une fois par demarrage.
export function lireStrict(nom) {
  let t;
  try { t = fs.readFileSync(path.join(DONNEES, nom), 'utf8'); } catch (e) {
    if (e && e.code === 'ENOENT') return { etat: 'absent', valeur: undefined };
    signalerIllisible(nom); return { etat: 'illisible', valeur: undefined };
  }
  try { if (t.trim()) return { etat: 'ok', valeur: JSON.parse(t) }; } catch (e) { /* JSON invalide */ }
  signalerIllisible(nom);
  return { etat: 'illisible', valeur: undefined };
}
const signales = new Set();
export function signalerIllisible(nom) {
  if (signales.has(nom)) return;
  signales.add(nom);
  log('donnees :', nom, 'illisible : jamais reecrit, ecritures refusees (voir la sauvegarde)');
}
// Ecriture durable (V2.3 etape donnees-durables ; une seule pour tout le projet) : fichier temporaire (mode demande), fsync du fichier, renommage, fsync du
// dossier (une coupure juste apres ne laisse jamais un fichier vide ou tronque). Erreur de fsync du dossier EINVAL ou EISDIR (selon le systeme de fichiers)
// ignoree ; toute autre erreur remonte, temporaire retire. Format et emplacement inchanges.
export function ecrireAtomique(fichier, texte, mode) {
  const tmp = fichier + '.tmp';
  const fd = fs.openSync(tmp, 'w', mode === undefined ? 0o666 : mode);
  try {
    fs.writeFileSync(fd, texte);
    if (mode !== undefined) fs.fchmodSync(fd, mode); // mode garde meme si le temporaire existait deja
    fs.fsyncSync(fd);
  } catch (e) {
    try { fs.closeSync(fd); } catch (x) { /* deja ferme */ }
    try { fs.unlinkSync(tmp); } catch (x) { /* deja retire */ }
    throw e;
  }
  fs.closeSync(fd);
  fs.renameSync(tmp, fichier);
  syncDossier(path.dirname(fichier));
}
// Ecriture durable d'un flux (etape transports-source : horaires d'un reseau telecharges, plusieurs centaines de Mo) : meme schema que ecrireAtomique, sans tout
// garder en memoire : temporaire, fsync, renommage, fsync du dossier ; flux en erreur ou detruit (taille, delai : a l'appelant) : temporaire retire, rien remplace.
export async function ecrireAtomiqueFlux(fichier, flux, mode) {
  const tmp = fichier + '.tmp';
  const fd = fs.openSync(tmp, 'w', mode === undefined ? 0o666 : mode);
  let ferme = false;
  try {
    await pipeline(flux, fs.createWriteStream(null, { fd, autoClose: false }));
    if (mode !== undefined) fs.fchmodSync(fd, mode);
    fs.fsyncSync(fd);
    fs.closeSync(fd); ferme = true;
  } catch (e) {
    if (!ferme) { try { fs.closeSync(fd); } catch (x) { /* deja ferme */ } }
    try { fs.unlinkSync(tmp); } catch (x) { /* deja retire */ }
    throw e;
  }
  fs.renameSync(tmp, fichier);
  syncDossier(path.dirname(fichier));
}
// fsync d'un dossier apres un renommage (ecrireAtomique ; certificat installe par core/serveur.mjs) : EINVAL ou EISDIR ignores.
export function syncDossier(dossier) {
  let d = null;
  try { d = fs.openSync(dossier, 'r'); fs.fsyncSync(d); }
  catch (e) { if (!e || (e.code !== 'EINVAL' && e.code !== 'EISDIR')) throw e; }
  finally { if (d !== null) fs.closeSync(d); }
}
export function ecrireJson(nom, obj, indent) {
  fs.mkdirSync(DONNEES, { recursive: true, mode: 0o700 });
  ecrireAtomique(path.join(DONNEES, nom), JSON.stringify(obj, null, indent));
}
// Secret (jeton d'un hub, V2.2 revision 2 : commun aux adaptateurs) : ecrit par le serveur seul, 600, durable (ecrireAtomique) ;
// fichier : chemin absolu sous DONNEES. Jamais journalise ni renvoye par l'appelant.
export function ecrireSecret(fichier, texte) {
  fs.mkdirSync(DONNEES, { recursive: true, mode: 0o700 });
  ecrireAtomique(fichier, texte, 0o600);
}
// Identifiant (scenarios, animations, couleurs, pieces locales) : instant (base 36), compteur (2 caracteres : uniques jusqu'a 1296 dans la meme milliseconde ;
// le seul hasard de 4 caracteres se repetait parfois, vu au banc), hasard (4 caracteres) ; 14 caracteres [a-z0-9], sous la limite de 20 des routes.
let compteurId = 0;
export const nouvelId = () => Date.now().toString(36) + (compteurId++ % 1296).toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 6).padEnd(4, '0');
// FIN
