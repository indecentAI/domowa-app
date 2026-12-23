// @zone tuya | Registre des appareils Tuya ajoutés (règle « Tuya » de .claude/rules/ajout.md) : donnees/tuya.json {v: 1, appareils: [{rid, adresse, version: 3.3 | 3.4 | 3.5, nom, nomLampe?, canaux:
// [{n, genre, points}], usages: {n: usage}, ajoute_le}]} (sans secret ; 50 au plus ; absent = vide ; illisible : lecture vide, jamais réécrit, écritures refusées par 409). Secret :
// donnees/tuya-secrets/<rid>.json {id, cle} (identifiant Tuya et clé locale ; dossier 700, fichier 600, écriture atomique), lu par le serveur seul, effacé au retrait.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../../core/http.mjs';
import { DONNEES, lireStrict, ecrireJson, ecrireSecret, signalerIllisible } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';
import { RID_RE, USAGES, GENRES } from './modele.mjs';
import { VERSIONS } from './trames.mjs';

export const FICHIER = 'tuya.json';
export const MAX_APPAREILS = 50;
export const ILLISIBLE = 'Fichier tuya.json illisible : rien n\'a été enregistré.';
export const ID_RE = /^[A-Za-z0-9]{16,32}$/;
export const CLE_RE = /^[\x21-\x7e]{16}$/;
const SECRETS = 'tuya-secrets';
const texte = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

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
export function lire() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { appareils: [], lisible: true };
  const j = r.valeur;
  if (r.etat !== 'ok' || !j || typeof j !== 'object' || !Array.isArray(j.appareils)) { if (r.etat === 'ok') signalerIllisible(FICHIER); return { appareils: [], lisible: false }; }
  const vus = new Set(), appareils = [];
  for (const a of j.appareils.slice(0, MAX_APPAREILS)) { const v = valide(a); if (v && !vus.has(v.rid)) { vus.add(v.rid); appareils.push(v); } }
  return { appareils, lisible: true };
}
export function modifier(fn) {
  const r = lire();
  if (!r.lisible) throw new HttpError(409, ILLISIBLE);
  const propre = fn(r.appareils).map(valide).filter(Boolean).slice(0, MAX_APPAREILS);
  ecrireJson(FICHIER, { v: 1, appareils: propre }, 1);
}
const fichierSecret = (rid) => { if (!RID_RE.test(String(rid))) throw new HttpError(400, 'Appareil inconnu.'); return path.join(DONNEES, SECRETS, rid + '.json'); };
export function ecrireId(rid, { id, cle }) {
  if (!ID_RE.test(id) || !CLE_RE.test(cle)) throw new Error('identifiants invalides');
  fs.mkdirSync(path.join(DONNEES, SECRETS), { recursive: true, mode: 0o700 });
  ecrireSecret(fichierSecret(rid), JSON.stringify({ id, cle }));
}
export function lireId(rid) {
  try { const j = JSON.parse(fs.readFileSync(fichierSecret(rid), 'utf8')); return j && ID_RE.test(j.id) && CLE_RE.test(j.cle) ? { id: j.id, cle: j.cle } : null; } catch (e) { return null; }
}
export function effacerId(rid) { try { fs.unlinkSync(fichierSecret(rid)); } catch (e) { /* absent */ } }
// FIN
