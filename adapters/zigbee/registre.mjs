// @zone zigbee | Registre Zigbee (règle « Zigbee » de .claude/rules/ajout.md) : donnees/zigbee.json {v: 1, actif, appareils: [{rid, ieee, nom?, usages: {n: usage}, noms?: {n: nom}}]}
// (sans secret ; 200 appareils au plus ; absent = inactif et vide ; illisible : lecture vide et inactif, jamais réécrit, écritures refusées par 409, règle commune de CLAUDE.md « Données »).
// rid : identifiant local tiré à la première vue d'un appareil dans bridge/devices ; l'adresse IEEE reste dans ce fichier, jamais dans un identifiant rendu par l'API ni dans le journal.
import { HttpError } from '../../core/http.mjs';
import { lireStrict, ecrireJson, signalerIllisible } from '../../core/outils.mjs';
import { RID_RE, USAGES } from './modele.mjs';

export const FICHIER = 'zigbee.json';
export const MAX_APPAREILS = 200;
const IEEE_RE = /^0x[0-9a-f]{16}$/;
const texte = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const parN = (o, fn) => { const r = {}; if (o && typeof o === 'object') for (const k of Object.keys(o)) if (/^[0-9]{1,2}$/.test(k)) { const v = fn(o[k]); if (v) r[k] = v; } return r; };

export function valide(a) {
  if (!a || typeof a !== 'object' || !RID_RE.test(String(a.rid)) || !IEEE_RE.test(String(a.ieee))) return null;
  const usages = parN(a.usages, (u) => (USAGES.includes(u) ? u : null)), noms = parN(a.noms, (v) => texte(v, 40));
  return { rid: a.rid, ieee: a.ieee, ...(texte(a.nom, 60) ? { nom: texte(a.nom, 60) } : {}), usages, ...(Object.keys(noms).length ? { noms } : {}) };
}
export function lire() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { actif: false, appareils: [], lisible: true };
  const j = r.valeur;
  if (r.etat !== 'ok' || !j || typeof j !== 'object' || !Array.isArray(j.appareils)) { if (r.etat === 'ok') signalerIllisible(FICHIER); return { actif: false, appareils: [], lisible: false }; }
  const vus = new Set(), appareils = [];
  for (const a of j.appareils.slice(0, MAX_APPAREILS)) { const v = valide(a); if (v && !vus.has(v.rid) && !vus.has(v.ieee)) { vus.add(v.rid); vus.add(v.ieee); appareils.push(v); } }
  return { actif: j.actif === true, appareils, lisible: true };
}
// fn({actif, appareils}) -> {actif, appareils}
export function modifier(fn) {
  const r = lire();
  if (!r.lisible) throw new HttpError(409, 'Fichier zigbee.json illisible : rien n\'a été enregistré.');
  const n = fn({ actif: r.actif, appareils: r.appareils.map((a) => ({ ...a })) });
  const propre = n.appareils.map(valide).filter(Boolean).slice(0, MAX_APPAREILS);
  ecrireJson(FICHIER, { v: 1, actif: n.actif === true, appareils: propre }, 1);
  return { actif: n.actif === true, appareils: propre };
}
// FIN
