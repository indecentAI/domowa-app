// @zone tuya | Registre des appareils Tuya ajoutés (règle « Tuya » de .claude/rules/ajout.md) : donnees/tuya.json {v: 1, appareils: [{rid, adresse, version: 3.3 | 3.4 | 3.5, nom, nomLampe?, canaux:
// [{n, genre, points}], usages: {n: usage}, ajoute_le}]} (sans secret ; 50 au plus ; absent = vide ; illisible : lecture vide, jamais réécrit, écritures refusées par 409). Secret :
// donnees/tuya-secrets/<rid>.json {id, cle} (identifiant Tuya et clé locale ; dossier 700, fichier 600, écriture atomique), lu par le serveur seul, effacé au retrait.
import { texte } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';
import { creerRegistre, creerSecrets, messageIllisible } from '../../core/registre-appareils.mjs';
import { RID_RE, USAGES, GENRES } from './modele.mjs';
import { VERSIONS } from './trames.mjs';

export const FICHIER = 'tuya.json';
export const MAX_APPAREILS = 50;
export const ILLISIBLE = messageIllisible(FICHIER);
export const ID_RE = /^[A-Za-z0-9]{16,32}$/;
export const CLE_RE = /^[\x21-\x7e]{16}$/;

export function valide(a) {
  if (!a || typeof a !== 'object' || !RID_RE.test(String(a.rid)) || !privee(a.adresse) || !VERSIONS.includes(a.version) || !texte(a.nom, 60)) return null;
  const canaux = [], usages = {};
  for (const c of Array.isArray(a.canaux) ? a.canaux : []) {
    if (!c || !Number.isInteger(c.n) || c.n < 0 || c.n > 7 || canaux.some((x) => x.n === c.n) || !GENRES.includes(c.genre) || !Array.isArray(c.points)) continue;
    const points = c.points.filter((p) => Number.isInteger(p) && p > 0 && p < 256);
    if (!points.length) continue;
    canaux.push({ n: c.n, genre: c.genre, points });
    if (a.usages && USAGES.includes(a.usages[c.n])) usages[c.n] = a.usages[c.n];
  }
  if (!canaux.length) return null;
  return { rid: a.rid, adresse: a.adresse, version: a.version, nom: texte(a.nom, 60), ...(texte(a.nomLampe, 60) ? { nomLampe: texte(a.nomLampe, 60) } : {}), canaux, usages, ajoute_le: texte(a.ajoute_le, 40) };
}
const registre = creerRegistre({ fichier: FICHIER, max: MAX_APPAREILS, valide });
export const lire = registre.lire;
export function modifier(fn) { registre.modifier(fn); }
const secrets = creerSecrets({ dossier: 'tuya-secrets', extension: '.json', rid: RID_RE });
export function ecrireId(rid, { id, cle }) {
  if (!ID_RE.test(id) || !CLE_RE.test(cle)) throw new Error('identifiants invalides');
  secrets.ecrire(rid, JSON.stringify({ id, cle }));
}
export const lireId = (rid) => secrets.lire(rid, (t) => { const j = JSON.parse(t); return j && ID_RE.test(j.id) && CLE_RE.test(j.cle) ? { id: j.id, cle: j.cle } : null; });
export const effacerId = secrets.effacer;
// FIN
