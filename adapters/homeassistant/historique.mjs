// @zone homeassistant equipements | Historique de Home Assistant (etape historique-presence, contrat « Historique » de .claude/rules/equipements.md) : GET /api/history/period/<debut> (documentation REST,
// contributors.home-assistant.io/core/internals/rest-api, lue le 23/12/2026) : filter_entity_id (obligatoire, entites separees par des virgules), end_time (encode), minimal_response (state et
// last_changed seulement entre le premier et le dernier etat), no_attributes. Reponse : une liste d'etats par entite ; le premier etat porte entity_id. Une seule requete par lecture de la
// fiche ; rien n'est garde. Entite exclue de l'enregistreur de Home Assistant : aucune liste, serie sans point.
import { obtenir, erreurCode } from './connexion.mjs';
import { entiteDe } from './modele.mjs';
import { estConso } from '../../core/historique.mjs';

const LUES = /^(binary_sensor|sensor)\./;
const inconnu = (s) => typeof s !== 'string' || s === 'unknown' || s === 'unavailable' || s === '';
export const cheminHistorique = (entites, debut, fin) => '/api/history/period/' + new Date(debut).toISOString() + '?filter_entity_id=' + entites.join(',') + '&end_time=' + encodeURIComponent(new Date(fin).toISOString()) + '&minimal_response&no_attributes';
// Pur : reponse -> Map entite -> [{t, v}] (binary_sensor : booleen ; sensor : texte ; indisponible ou inconnu : null)
export function pointsDe(reponse) {
  const r = new Map();
  for (const l of Array.isArray(reponse) ? reponse : []) {
    const e = Array.isArray(l) && l[0] && l[0].entity_id;
    if (typeof e !== 'string' || !LUES.test(e)) continue;
    const bin = e.startsWith('binary_sensor.');
    r.set(e, l.filter((x) => x && typeof x === 'object').map((x) => ({ t: Date.parse(x.last_changed || x.last_updated), v: inconnu(x.state) ? null : bin ? (x.state === 'on' ? true : x.state === 'off' ? false : null) : x.state })).filter((p) => Number.isFinite(p.t)));
  }
  return r;
}
// Puissance et energie (etape historique-conso) : etats de l'entite en nombres, dans l'unite de l'entite ; le coeur n'en tient donc pas de memoire
export const historiqueNombres = true;
export const enNombres = (points) => points.map((p) => ({ t: p.t, v: typeof p.v === 'string' && p.v.trim() !== '' && Number.isFinite(Number(p.v)) ? Number(p.v) : null }));
export async function historique(demandes, debut, fin) {
  const l = demandes.map((d) => ({ ...d, entite: entiteDe(d.element) })).filter((d) => d.entite && LUES.test(d.entite));
  if (!l.length) return [];
  const j = await obtenir(cheminHistorique([...new Set(l.map((d) => d.entite))], debut, fin), { delai: 8000 });
  if (!Array.isArray(j)) throw erreurCode('HA_REPONSE');
  const p = pointsDe(j);
  return l.map((d) => ({ element: d.element, cap: d.cap, source: 'hub', points: estConso(d) ? enNombres(p.get(d.entite) || []) : p.get(d.entite) || [] }));
}
// FIN
