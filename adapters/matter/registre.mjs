// @zone matter | Registre Matter (règle « Matter » de .claude/rules/ajout.md) : donnees/matter.json {v: 1, actif, appareils: [{rid, nid, nom?, usages: {n: usage}, noms?: {n: nom},
// ajoute_le?}]} (sans secret : les clés de la structure Matter sont dans donnees/matter/, tenu par matter.js ; 100 appareils au plus ; absent = inactif et vide ; illisible : lecture vide
// et inactif, jamais réécrit, écritures refusées par 409, règle commune « Données »). rid : identifiant local tiré à l'appairage ; nid (numéro du nœud dans la structure de Domowa) reste
// dans ce fichier, jamais dans un identifiant rendu par l'API ni dans le journal.
import { texte } from '../../core/outils.mjs';
import { creerRegistre } from '../../core/registre-appareils.mjs';
import { RID_RE, USAGES } from './modele.mjs';

export const FICHIER = 'matter.json';
export const MAX_APPAREILS = 100;
const NID_RE = /^[0-9]{1,20}$/;
const parN = (o, fn) => { const r = {}; if (o && typeof o === 'object') for (const k of Object.keys(o)) if (/^[0-9]{1,5}$/.test(k)) { const v = fn(o[k]); if (v) r[k] = v; } return r; };

export function valide(a) {
  if (!a || typeof a !== 'object' || !RID_RE.test(String(a.rid)) || !NID_RE.test(String(a.nid))) return null;
  const usages = parN(a.usages, (u) => (USAGES.includes(u) ? u : null)), noms = parN(a.noms, (v) => texte(v, 40));
  return { rid: a.rid, nid: String(a.nid), ...(texte(a.nom, 60) ? { nom: texte(a.nom, 60) } : {}), usages, ...(Object.keys(noms).length ? { noms } : {}), ...(texte(a.ajoute_le, 40) ? { ajoute_le: texte(a.ajoute_le, 40) } : {}) };
}
export const { lire, modifier } = creerRegistre({ fichier: FICHIER, max: MAX_APPAREILS, valide, uniques: ['rid', 'nid'], interrupteur: true });
// FIN
