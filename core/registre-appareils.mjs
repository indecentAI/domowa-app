// @zone ajout | Registre d'appareils ajoutés, commun aux adaptateurs qui en tiennent un (shelly, wifi, tuya, zigbee, matter) : lecture stricte, écriture, secrets par appareil.
// Contrat « Ajout d'appareils » de .claude/rules/ajout.md et règle commune « Données » de CLAUDE.md : fichier absent = vide ; illisible = lecture vide, jamais réécrit, écritures refusées par 409.
// Le format d'un appareil reste dans l'adaptateur (valide(a) -> copie propre, ou null).
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from './http.mjs';
import { DONNEES, lireStrict, ecrireJson, ecrireSecret, signalerIllisible } from './outils.mjs';

export const messageIllisible = (fichier) => 'Fichier ' + fichier + ' illisible : rien n\'a été enregistré.';

/**
 * Fichier donnees/<fichier> : {v: 1, actif?, appareils: [...]}.
 * @param {{fichier: string, max: number, valide: (a: any) => any, uniques?: string[], interrupteur?: boolean}} o
 *   uniques : champs dont une valeur déjà vue fait écarter l'appareil ; interrupteur : le registre porte aussi actif (true seulement s'il est écrit true).
 * @returns {{lire: () => any, modifier: (fn: (r: any) => any) => any}}
 *   Sans interrupteur : lire() -> {appareils, lisible}, modifier(fn(liste) -> liste) -> liste enregistrée.
 *   Avec : lire() -> {actif, appareils, lisible}, modifier(fn({actif, appareils}) -> pareil) -> {actif, appareils} enregistrés.
 */
export function creerRegistre({ fichier, max, valide, uniques = ['rid'], interrupteur = false }) {
  const etat = (actif, appareils, lisible) => (interrupteur ? { actif, appareils, lisible } : { appareils, lisible });
  function lire() {
    const r = lireStrict(fichier);
    if (r.etat === 'absent') return etat(false, [], true);
    const j = r.valeur;
    if (r.etat !== 'ok' || !j || typeof j !== 'object' || !Array.isArray(j.appareils)) { if (r.etat === 'ok') signalerIllisible(fichier); return etat(false, [], false); }
    const vus = new Set(), appareils = [];
    for (const brut of j.appareils.slice(0, max)) {
      const a = valide(brut);
      if (!a || uniques.some((c) => vus.has(c + ' ' + a[c]))) continue;
      uniques.forEach((c) => vus.add(c + ' ' + a[c]));
      appareils.push(a);
    }
    return etat(j.actif === true, appareils, true);
  }
  function modifier(fn) {
    const r = lire();
    if (!r.lisible) throw new HttpError(409, messageIllisible(fichier));
    const copies = r.appareils.map((a) => ({ ...a }));
    const n = interrupteur ? fn({ actif: r.actif, appareils: copies }) : { appareils: fn(copies) };
    const appareils = n.appareils.map(valide).filter(Boolean).slice(0, max), actif = n.actif === true;
    ecrireJson(fichier, interrupteur ? { v: 1, actif, appareils } : { v: 1, appareils }, 1);
    return interrupteur ? { actif, appareils } : appareils;
  }
  return { lire, modifier };
}

/**
 * Secret d'un appareil : donnees/<dossier>/<rid><extension> (dossier 700, fichier 600, écriture atomique) ; lu par le serveur seul, jamais journalisé.
 * @param {{dossier: string, extension: string, rid: RegExp}} o
 */
export function creerSecrets({ dossier, extension, rid: RID_RE }) {
  const racine = path.join(DONNEES, dossier);
  const fichier = (rid) => { if (!RID_RE.test(String(rid))) throw new HttpError(400, 'Appareil inconnu.'); return path.join(racine, rid + extension); };
  return {
    ecrire(rid, contenu) { fs.mkdirSync(racine, { recursive: true, mode: 0o700 }); ecrireSecret(fichier(rid), contenu); },
    // interpreter(texte) -> valeur ; absent, illisible ou refusé : null
    lire(rid, interpreter) { try { return interpreter(fs.readFileSync(fichier(rid), 'utf8')); } catch (e) { return null; } },
    effacer(rid) { try { fs.unlinkSync(fichier(rid)); } catch (e) { /* absent */ } },
  };
}
// FIN
