// @zone shelly | Registre des Shelly ajoutés (règle « Shelly » de .claude/rules/ajout.md) : donnees/shelly.json {v: 1, appareils: [{rid, adresse, appareil, nom, modele, gen, ver, sorties, usages,
// noms?, mdp, ajoute_le}]} (sans secret ; 50 au plus ; absent = vide ; illisible : lecture vide, jamais réécrit, écritures refusées par 409, règle commune de CLAUDE.md « Données ») ;
// secret : donnees/shelly-secrets/<rid>.txt = ha1 (SHA-256 hexadécimal, jamais le mot de passe ; dossier 700, fichier 600, écriture atomique), lu par le serveur seul.
import { texte } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';
import { creerRegistre, creerSecrets } from '../../core/registre-appareils.mjs';
import { RID_RE, USAGES, SORTIES_MAX } from './modele.mjs';

export const FICHIER = 'shelly.json';
export const MAX_APPAREILS = 50;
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
export const { lire, modifier } = creerRegistre({ fichier: FICHIER, max: MAX_APPAREILS, valide });
const secrets = creerSecrets({ dossier: 'shelly-secrets', extension: '.txt', rid: RID_RE });
// Secret ha1 d'un appareil (64 caractères hexadécimaux)
const HA1_RE = /^[0-9a-f]{64}$/;
export function ecrireHa1(rid, ha1) {
  if (!HA1_RE.test(String(ha1))) throw new Error('ha1 invalide');
  secrets.ecrire(rid, ha1);
}
export const lireHa1 = (rid) => secrets.lire(rid, (t) => (HA1_RE.test(t.trim()) ? t.trim() : null));
export const effacerHa1 = secrets.effacer;
// FIN
