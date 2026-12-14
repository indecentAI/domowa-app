// @zone shelly | Registre des Shelly ajoutés (règle « Shelly » de .claude/rules/ajout.md) : donnees/shelly.json {v: 1, appareils: [{rid, adresse, appareil, nom, modele, gen, ver, sorties, usages,
// noms?, mdp, ajoute_le}]} (sans secret ; 50 au plus ; absent = vide ; illisible : lecture vide, jamais réécrit, écritures refusées par 409, règle commune de CLAUDE.md « Données ») ;
// secret : donnees/shelly-secrets/<rid>.txt = ha1 (SHA-256 hexadécimal, jamais le mot de passe ; dossier 700, fichier 600, écriture atomique), lu par le serveur seul.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../../core/http.mjs';
import { DONNEES, lireStrict, ecrireJson, ecrireSecret, signalerIllisible } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';
import { RID_RE, USAGES, SORTIES_MAX } from './modele.mjs';

export const FICHIER = 'shelly.json';
export const MAX_APPAREILS = 50;
const SECRETS = 'shelly-secrets';
const texte = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const APPAREIL_RE = /^[A-Za-z0-9_-]{1,100}$/;

// Enregistrement valide (copie) ou null
export function valide(a) {
  if (!a || typeof a !== 'object' || !RID_RE.test(String(a.rid)) || !privee(a.adresse) || !APPAREIL_RE.test(String(a.appareil)) || !texte(a.nom, 60)) return null;
  const sorties = Array.isArray(a.sorties) ? [...new Set(a.sorties.filter((n) => Number.isInteger(n) && n >= 0 && n < SORTIES_MAX))].sort((x, y) => x - y) : [];
  const usages = {}, noms = {};
  for (const n of sorties) {
    if (a.usages && USAGES.includes(a.usages[n])) usages[n] = a.usages[n];
    if (a.noms && texte(a.noms[n], 40)) noms[n] = texte(a.noms[n], 40);
  }
  return {
    rid: a.rid, adresse: a.adresse, appareil: a.appareil, nom: texte(a.nom, 60), modele: texte(a.modele, 60), gen: Number.isInteger(a.gen) ? a.gen : null, ver: texte(a.ver, 40),
    sorties, usages, ...(Object.keys(noms).length ? { noms } : {}), mdp: a.mdp === true, ajoute_le: texte(a.ajoute_le, 40),
  };
}
// -> {appareils, lisible}
export function lire() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { appareils: [], lisible: true };
  const j = r.valeur;
  if (r.etat !== 'ok' || !j || typeof j !== 'object' || !Array.isArray(j.appareils)) { if (r.etat === 'ok') signalerIllisible(FICHIER); return { appareils: [], lisible: false }; }
  const vus = new Set(), appareils = [];
  for (const a of j.appareils.slice(0, MAX_APPAREILS)) { const v = valide(a); if (v && !vus.has(v.rid)) { vus.add(v.rid); appareils.push(v); } }
  return { appareils, lisible: true };
}
// Modification : fn(liste) -> nouvelle liste ; fichier illisible : 409, rien d'écrit
export function modifier(fn) {
  const r = lire();
  if (!r.lisible) throw new HttpError(409, 'Fichier shelly.json illisible : rien n\'a été enregistré.');
  const l = fn(r.appareils.map((a) => ({ ...a })));
  const propre = l.map(valide).filter(Boolean).slice(0, MAX_APPAREILS);
  ecrireJson(FICHIER, { v: 1, appareils: propre }, 1);
  return propre;
}
// Secret ha1 d'un appareil (64 caractères hexadécimaux) : écrit par le serveur seul ; lu ou effacé par lui seul
const fichierSecret = (rid) => { if (!RID_RE.test(String(rid))) throw new HttpError(400, 'Appareil inconnu.'); return path.join(DONNEES, SECRETS, rid + '.txt'); };
export function ecrireHa1(rid, ha1) {
  if (!/^[0-9a-f]{64}$/.test(String(ha1))) throw new Error('ha1 invalide');
  fs.mkdirSync(path.join(DONNEES, SECRETS), { recursive: true, mode: 0o700 });
  ecrireSecret(fichierSecret(rid), ha1);
}
export function lireHa1(rid) {
  try { const t = fs.readFileSync(fichierSecret(rid), 'utf8').trim(); return /^[0-9a-f]{64}$/.test(t) ? t : null; } catch (e) { return null; }
}
export function effacerHa1(rid) { try { fs.unlinkSync(fichierSecret(rid)); } catch (e) { /* absent */ } }
// FIN
