// @zone source-simulee | Source simulée (V2.3), fonctions pures : réglage par hub simulé (donnees/simulateur.json). V2.3 étape simu-dirigera : les six équipements fictifs de la première version
// sont remplacés par des hubs simulés (dirigera.mjs : hub DIRIGERA simulé ; étape simu-ha : homeassistant.mjs) ; format v2 {v: 2, actif, sources: {dirigera, homeassistant}, change_le} ; actif (vrai si une source l'est) gardé pour une version
// précédente, qui relit v1 {actif} (réversible) ; v1 lu comme {dirigera: actif}, réécrit en v2 au premier changement seulement. Aucun réseau, aucun fichier.
export const SOURCES = [{ id: 'dirigera', nom: 'Hub DIRIGERA simulé' }, { id: 'homeassistant', nom: 'Home Assistant simulé' }];
const vide = () => Object.fromEntries(SOURCES.map((s) => [s.id, false]));
// Contenu du fichier (null : absent) -> {sources: {id: booléen}, lisible}
export function lireReglage(j) {
  if (j === null) return { sources: vide(), lisible: true };
  if (!j || typeof j !== 'object' || Array.isArray(j) || typeof j.actif !== 'boolean') return { sources: vide(), lisible: false };
  const s = vide();
  if (j.v === 2) {
    if (!j.sources || typeof j.sources !== 'object' || Array.isArray(j.sources)) return { sources: vide(), lisible: false };
    for (const k of Object.keys(s)) if (typeof j.sources[k] === 'boolean') s[k] = j.sources[k];
  } else s.dirigera = j.actif;
  return { sources: s, lisible: true };
}
// Réglage changé -> contenu à écrire
export function ecrireReglage(sources, maintenant) {
  const s = vide();
  for (const k of Object.keys(s)) s[k] = sources[k] === true;
  return { v: 2, actif: Object.values(s).some(Boolean), sources: s, change_le: maintenant };
}
// FIN
