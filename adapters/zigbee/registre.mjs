// @zone zigbee | Registre Zigbee (règle « Zigbee » de .claude/rules/ajout.md) : donnees/zigbee.json {v: 1, actif, appareils: [{rid, ieee, nom?, usages: {n: usage}, noms?: {n: nom}}]}
// (sans secret ; 200 appareils au plus ; absent = inactif et vide ; illisible : lecture vide et inactif, jamais réécrit, écritures refusées par 409, règle commune de CLAUDE.md « Données »).
// rid : identifiant local tiré à la première vue d'un appareil dans bridge/devices ; l'adresse IEEE reste dans ce fichier, jamais dans un identifiant rendu par l'API ni dans le journal.
import { texte } from '../../core/outils.mjs';
import { creerRegistre } from '../../core/registre-appareils.mjs';
import { RID_RE, USAGES } from './modele.mjs';

export const FICHIER = 'zigbee.json';
export const MAX_APPAREILS = 200;
const IEEE_RE = /^0x[0-9a-f]{16}$/;
const parN = (o, fn) => { const r = {}; if (o && typeof o === 'object') for (const k of Object.keys(o)) if (/^[0-9]{1,2}$/.test(k)) { const v = fn(o[k]); if (v) r[k] = v; } return r; };

export function valide(a) {
  if (!a || typeof a !== 'object' || !RID_RE.test(String(a.rid)) || !IEEE_RE.test(String(a.ieee))) return null;
  const usages = parN(a.usages, (u) => (USAGES.includes(u) ? u : null)), noms = parN(a.noms, (v) => texte(v, 40));
  return { rid: a.rid, ieee: a.ieee, ...(texte(a.nom, 60) ? { nom: texte(a.nom, 60) } : {}), usages, ...(Object.keys(noms).length ? { noms } : {}) };
}
export const { lire, modifier } = creerRegistre({ fichier: FICHIER, max: MAX_APPAREILS, valide, uniques: ['rid', 'ieee'], interrupteur: true });
// FIN
