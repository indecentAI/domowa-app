// @zone homeassistant | Adaptateur Home Assistant (V2.0) : lister (GET /api/states : lumieres et prises, modele.mjs, capacites projetees V2.1), relire (GET /api/states/<entite>), equipements (V2.1 : toutes les entites des domaines integres, registre WebSocket, registre.mjs), ecrire (V2.2 : ecriture generique, ecriture.mjs), appliquer (etape 3 : light.turn_on / turn_off, switch.turn_on / turn_off, une action par commande, jamais renvoyee) ; connexion dans connexion.mjs, contrat hub dans hub.mjs. Interface : core/appareils.mjs.
import { HttpError } from '../../core/http.mjs';
import { log, borne } from '../../core/outils.mjs';
import { lireRegistre as lirePieces } from '../../modules/pieces-registre.mjs';
import { obtenir, envoyer, erreur, erreurCode } from './connexion.mjs';
import { depuisEtats, versModele, versEquipements, retenue, entiteDe, actionLumiere, MAX_APPAREILS, scenesDepuisEtats, lancerScene, SCENE_ENTITE, nomScene } from './modele.mjs';
import { lireRegistre, renommerEntite } from './registre.mjs';
import { masquer } from './ecriture.mjs';
export { erreur };
export { ecrire } from './ecriture.mjs'; // V2.2 etape ha-ecriture : POST /api/equipements/:id/capacite (liste fermee, ecriture.mjs)
export { hub } from './hub.mjs';

let signale = false;
// V2.3 etape simu-remplace (demande du 30/11 : pieces compatibles Home Assistant) : Home Assistant n'a pas de gestion de pieces dans l'application (aucune ecriture
// de zone : API non documentee) ; ses lumieres et prises se rangent dans les pieces locales (donnees/pieces.json, rangement ci-dessous, comme la source simulee),
// room = piece locale du registre (absente : « Autres »). Commande de piece : un par un (pas de piece(), modules/pieces.mjs).
let dernier = { t: 0, l: [] };
const salle = () => { const r = lirePieces(), loc = new Map(r.locales.map((p) => [p.id, p.nom])); return (id) => { const p = r.rangement[id]; return p && loc.has(p) ? { id: p, name: loc.get(p) } : null; }; };
export async function lister() {
  const etats = await obtenir('/api/states', { delai: 8000 });
  if (!Array.isArray(etats)) throw erreurCode('HA_REPONSE');
  const l = depuisEtats(etats);
  if (l.length >= MAX_APPAREILS && !signale) { signale = true; log('homeassistant :', MAX_APPAREILS, 'appareils au plus, les suivants sont ignorés'); }
  dernier = { t: Date.now(), l };
  const s = salle();
  return l.map((d) => ({ ...d, room: s(d.id) }));
}
// Appareils rangeables (pieces-registre.mjs) : lumieres et prises de la derniere lecture (relue si plus vieille que 60 s, 6 s au plus ; echec : derniere connue)
export const rangement = {
  nom: 'Home Assistant',
  appareils: async () => {
    if (Date.now() - dernier.t > 60000) { try { await borne(() => lister(), 6000); } catch (e) { /* derniere liste connue */ } }
    return dernier.l.map((d) => ({ id: d.id, nom: d.name, genre: d.type === 'light' ? 'lumiere' : 'prise' }));
  },
};
// V2.1 : equipements de Home Assistant decrits en capacites (vue Equipements, GET /api/equipements). Unite de temperature : /api/config (facultatif).
// Registre facultatif : son echec (ou Node 20 sans WebSocket) donne une entite = un equipement, sans panne (journal une fois, code seulement). Rendu en memoire seulement (capacites privees comprises).
let regSignale = false;
export async function equipements() {
  const [e, c, r] = await Promise.allSettled([obtenir('/api/states', { delai: 8000 }), obtenir('/api/config', { delai: 4000 }), lireRegistre()]);
  if (e.status === 'rejected') throw e.reason;
  if (!Array.isArray(e.value)) throw erreurCode('HA_REPONSE');
  if (r.status === 'rejected') { if (!regSignale) { regSignale = true; log('homeassistant : registre illisible (' + String((r.reason && r.reason.code) || 'erreur') + '), une entite = un equipement'); } }
  else regSignale = false;
  const u = c.status === 'fulfilled' && c.value && c.value.unit_system && c.value.unit_system.temperature;
  // V2.2 : capacites sans action dans la liste fermee d'ecriture.mjs rendues en lecture seule (aucune commande construite qui serait refusee)
  return masquer(versEquipements(e.value, r.status === 'fulfilled' ? r.value : null, { uniteTemp: typeof u === 'string' && u ? u.slice(0, 8) : null }));
}
export async function relire(d) {
  const e = entiteDe(d.id);
  if (!e) throw new HttpError(404, 'Appareil inconnu.');
  const st = await obtenir('/api/states/' + e, { delai: 6000 });
  if (!retenue(st)) throw erreurCode('HA_REPONSE');
  const r = versModele(st);
  return r ? { ...r, room: salle()(r.id) } : r;
}
// Commande (V2.0 etape 3) : une action de Home Assistant, corps calcule par actionLumiere (modele.mjs : regles et documentation) ; rien a envoyer : rien.
export async function appliquer(n, st, o) {
  const a = actionLumiere(n, st, o); // o : {transition} (V2.4 etape scenes-modele)
  if (a) await envoyer(a.chemin, a.corps);
}
// V2.4 etape scenes-ha : scenes de Home Assistant dans l'onglet Scenes (contrat « Scènes du hub ») : liste d'apres GET /api/states, lancer = scene.turn_on (fondu possible) ;
// pas d'annuler (Home Assistant n'en a pas). V2.5 : plus dans la vue Appareils (versEquipements) ; renommer = nom du registre de Home Assistant (registre.mjs, renommerEntite :
// etape scenes-ha-nom, demande du 09/12/2026), le reste de la scene se modifie dans Home Assistant.
export const scenesHub = {
  lister: async () => { const e = await obtenir('/api/states', { delai: 8000 }); if (!Array.isArray(e)) throw erreurCode('HA_REPONSE'); return scenesDepuisEtats(e); },
  lancer: async (id, o) => { const a = lancerScene(id, o); await envoyer(a.chemin, a.corps); },
  renommer: async (id, nom) => { if (!SCENE_ENTITE.test(String(id))) throw new HttpError(404, 'Scène inconnue.'); await renommerEntite(id, nomScene(nom)); },
};
// FIN
