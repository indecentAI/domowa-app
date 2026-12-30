// @zone homeassistant | Adaptateur Home Assistant (V2.0) : lister (GET /api/states : lumieres et prises, modele.mjs, capacites projetees V2.1), relire (GET /api/states/<entite>), equipements (V2.1 : toutes les entites des domaines integres, registre WebSocket, registre.mjs), ecrire (V2.2 : ecriture generique, ecriture.mjs), appliquer (etape 3 : light.turn_on / turn_off, switch.turn_on / turn_off, une action par commande, jamais renvoyee) ; connexion dans connexion.mjs, contrat hub dans hub.mjs. Interface : core/appareils.mjs.
import { HttpError } from '../../core/http.mjs';
import { log, borne } from '../../core/outils.mjs';
import { salle } from '../../core/pieces-registre.mjs';
import { obtenir, envoyer, configurer, erreur, erreurCode } from './connexion.mjs';
import { creerScene } from './scenes.mjs';
import { depuisEtats, versModele, versEquipements, retenue, entiteDe, actionLumiere, MAX_APPAREILS, scenesDepuisEtats, lancerScene, SCENE_ENTITE, nomScene, zonesDe, rangeablesDe, piecesParElement, zonablesDe, viseZone, ICONES_ZONE } from './modele.mjs';
import { lireRegistre, renommerEntite, renommerAppareil, changerZone, creerZone, modifierZone, supprimerZone, lireConfigs, lireEntite, changerClasse } from './registre.mjs';
import { changerTypeAvec, creerEnveloppe, enveloppesDe } from './types.mjs';
import { masquer } from './ecriture.mjs';
import { suivre as suivreChangements } from './evenements.mjs';
import { cible } from './connexion.mjs';
export { abonner, ecoute } from './evenements.mjs'; // etape auto-evenements : state_changed pousse vers le coeur (automatisations)
export { erreur };
export { ecrire } from './ecriture.mjs'; // V2.2 etape ha-ecriture : POST /api/equipements/:id/capacite (liste fermee, ecriture.mjs)
export { hub } from './hub.mjs';
import { serieAvec } from './historique.mjs';

let signale = false;
// Pieces : zones de Home Assistant (V2.5 etape ha-pieces), gerees comme celles d'un hub depuis la V2.6 etape zones-ha (gestionPieces ci-dessous, demande du 23/12/2026) : creees, renommees, supprimees,
// appareils (tous, pas seulement lumieres et prises) ranges dedans. Un appareil range a la main dans une piece locale par une version precedente (donnees/pieces.json) y reste, sa piece locale l'emporte. room = piece locale, sinon zone, sinon « Autres ». Commande de piece : un par un (pas de piece(), modules/pieces.mjs).
// Derniere lecture des equipements (zones, piece de chaque element, rangeables) : relue si plus vieille que 60 s (en arriere-plan ; la premiere fois attendue, 6 s au plus) ; echec : derniere connue.
// Contrat « Historique » : etat actuel de l'entite (attributs) pris dans la derniere lecture des equipements
export const serie = (d, debut, fin, opts) => { const e = entiteDe(d.element); return serieAvec(d, debut, fin, { ...opts, etat: vue.etats.find((x) => x && x.entity_id === e) || null }); };
let vue = { t: 0, registre: false, l: [], etats: [], zones: [], parElement: new Map(), zonables: new Set(), enveloppes: new Set(), vol: null };
let ecritures = 0; // ecritures de zone faites : une lecture commencee avant n'est pas gardee
function relireVue() {
  if (!vue.vol) vue.vol = equipements().catch(() => { vue.t = Date.now(); }).finally(() => { vue.vol = null; });
  return vue.vol;
}
async function vueFraiche() {
  if (!vue.t) await borne(() => relireVue(), 6000).catch(() => {});
  else if (Date.now() - vue.t > 60000) relireVue();
  return vue;
}
export async function lister() {
  const [etats, v] = await Promise.all([obtenir('/api/states', { delai: 8000 }), vueFraiche()]);
  if (!Array.isArray(etats)) throw erreurCode('HA_REPONSE');
  const l = depuisEtats(etats.filter((x) => !x || !v.enveloppes.has(x.entity_id))); // etape type-hub : prise affichee en tant que lumiere (ou autre) : jamais les deux
  if (l.length >= MAX_APPAREILS && !signale) { signale = true; log('homeassistant :', MAX_APPAREILS, 'appareils au plus, les suivants sont ignorés'); }
  const s = salle();
  return l.map((d) => ({ ...d, room: s(d.id) || v.parElement.get(d.id) || null }));
}
// Zones de Home Assistant = pieces ; registre illisible : celles de la derniere lecture reussie, sinon aucune.
export async function pieces() { return (await vueFraiche()).zones; }
// Appareils que Home Assistant ne peut pas ranger dans une zone (entite sans identifiant unique) et appareils mobiles (fixes : toujours dans « Autres ») : ranges sur cet appareil seulement
// (pieces-registre.mjs) ; tous les autres sont a gestionPieces.
export const rangement = {
  nom: 'Home Assistant',
  appareils: async () => { const v = await vueFraiche(); return rangeablesDe(v.l, v.etats).filter((d) => d.fixe || !v.zonables.has(d.id)); },
};
// Lecture commencee apres la derniere ecriture ; registre exige (sans lui, zones et appareils seraient faux)
async function relireZones() {
  for (let i = 0; i < 3; i++) {
    const avant = ecritures;
    await equipements();
    if (avant === ecritures) break;
  }
  if (!vue.registre) throw new HttpError(502, 'Registre de Home Assistant illisible.');
  return vue;
}
let lectureZones = null;
const zonesFraiches = () => lectureZones || (lectureZones = relireZones().finally(() => { lectureZones = null; }));
const geres = (v) => rangeablesDe(v.l, v.etats).filter((d) => !d.fixe && v.zonables.has(d.id));
const ecrit = async (p) => { try { return await p; } finally { ecritures++; lectureZones = null; } };
const iconeDe = (k) => { if (k === null || k === undefined) return null; if (!Object.hasOwn(ICONES_ZONE, k)) throw new HttpError(400, 'Icône inconnue.'); return ICONES_ZONE[k]; };
const MAX_CONFIGS = 500;
// V2.6 etape zones-ha (contrat « Pièces » de .claude/rules/pieces.md) : zones creees, renommees, supprimees et remplies depuis l'application. autres : un appareil peut n'etre dans aucune zone, et une zone
// se supprime sans etre videe (Home Assistant retire la zone de ses appareils, aucun n'est supprime). unParUn : une demande par appareil. Droits d'administration du jeton exiges par Home Assistant.
export const gestionPieces = {
  nom: 'Home Assistant',
  icones: Object.keys(ICONES_ZONE),
  autres: true, unParUn: true,
  lire: async () => { const v = await zonesFraiches(); return { pieces: v.zones, appareils: geres(v).map((d) => ({ id: d.id, nom: d.nom, genre: d.genre, piece: d.zone || null })) }; },
  connus: async () => geres(await vueFraiche()).map((d) => d.id),
  contenu: async () => (await gestionPieces.lire()).appareils.map((d) => ({ id: d.id, nom: d.nom, piece: d.piece ? d.piece.id : null })),
  async creer({ nom, icone }) {
    const r = await ecrit(creerZone(nom, iconeDe(icone)));
    if (!r || typeof r.area_id !== 'string') throw erreurCode('HA_REPONSE');
    return { id: r.area_id };
  },
  async deplacer(pieceId, ids) { // pieceId null : sans zone
    for (const id of ids) {
      const e = vue.l.find((x) => !x.systeme && Array.isArray(x.elements) && x.elements[0] === id);
      if (!e || !vue.zonables.has(id)) throw new HttpError(404, 'Appareil inconnu.');
      if (pieceId === null && e.zoneHeritee) throw new HttpError(409, 'Ce canal suit la pièce de son module : rangez-le dans une autre pièce.'); // sans zone, Home Assistant lui rend celle du module
      await ecrit(changerZone(e.idNatif.includes('.') ? { entite: e.idNatif } : { appareil: e.idNatif }, pieceId));
    }
  },
  modifier: (pieceId, { nom, icone }) => ecrit(modifierZone(pieceId, { nom, icone: iconeDe(icone) })),
  supprimer: (pieceId) => ecrit(supprimerZone(pieceId)),
  // Automatisations et scripts de Home Assistant qui visent la zone -> {liste: [{genre, nom}], illisible (une configuration au moins n'a pas pu etre lue)}
  async utilisations(pieceId) {
    const v = await zonesFraiches(), zone = v.zones.find((z) => z.id === pieceId);
    if (!zone) return { liste: [], illisible: false };
    const tous = v.etats.filter((s) => s && /^(automation|script)\.[a-z0-9_]+$/.test(s.entity_id) && !(s.attributes && s.attributes.restored === true)), l = tous.slice(0, MAX_CONFIGS);
    const r = await lireConfigs(l.map((s) => s.entity_id));
    const nom = (s) => String((s.attributes && s.attributes.friendly_name) || s.entity_id).slice(0, 80);
    return { illisible: tous.length > l.length || r.some((x) => !x.config),
      liste: l.filter((s, i) => r[i].config && viseZone(r[i].config, zone)).map((s) => ({ genre: s.entity_id.startsWith('script.') ? 'script' : 'automatisation', nom: nom(s) })) };
  },
};
// V2.1 : equipements de Home Assistant decrits en capacites (vue Equipements, GET /api/equipements). Unite de temperature : /api/config (facultatif).
// Registre facultatif : son echec (ou Node 20 sans WebSocket) donne une entite = un equipement, sans panne (journal une fois, code seulement). Rendu en memoire seulement (capacites privees comprises).
let regSignale = false;
export async function equipements() {
  const avant = ecritures;
  const [e, c, r] = await Promise.allSettled([obtenir('/api/states', { delai: 8000 }), obtenir('/api/config', { delai: 4000 }), lireRegistre()]);
  if (e.status === 'rejected') { if (e.reason && ['HA_NON_CONFIGURE', 'HA_DECONNECTE', 'HA_JETON_ABSENT'].includes(e.reason.code)) suivreChangements(null); throw e.reason; }
  try { suivreChangements(cible()); } catch (x) { suivreChangements(null); } // etape auto-evenements : ecoute ouverte ou tenue a jour apres une lecture reussie
  if (!Array.isArray(e.value)) throw erreurCode('HA_REPONSE');
  if (r.status === 'rejected') { if (!regSignale) { regSignale = true; log('homeassistant : registre illisible (' + String((r.reason && r.reason.code) || 'erreur') + '), une entite = un equipement'); } }
  else regSignale = false;
  const u = c.status === 'fulfilled' && c.value && c.value.unit_system && c.value.unit_system.temperature;
  // V2.2 : capacites sans action dans la liste fermee d'ecriture.mjs rendues en lecture seule (aucune commande construite qui serait refusee)
  const reg = r.status === 'fulfilled' ? r.value : null;
  const l = masquer(versEquipements(e.value, reg, { uniteTemp: typeof u === 'string' && u ? u.slice(0, 8) : null }));
  // V2.5 etape ha-pieces : vue gardee pour lister, pieces et rangement (registre illisible : zones et pieces de la derniere lecture reussie gardees)
  if (avant !== ecritures) return l;
  vue = { ...vue, t: Date.now(), l, etats: e.value, registre: !!reg && Array.isArray(reg.appareils) && Array.isArray(reg.zones), ...(reg ? { zones: zonesDe(reg), parElement: piecesParElement(l), zonables: zonablesDe(l, reg), enveloppes: enveloppesDe(reg.entites && reg.entites.entities) } : {}) };
  return l;
}
// V2.5 etape equipement-nom (contrat « Renommer un équipement ») : nom de l'appareil du registre (name_by_user ; null = nom d'origine), jamais celui d'une entite ;
// equipement sans appareil (une entite seule) : jamais renommable (versEquipements). Equipements relus ensuite par le coeur.
export async function renommerEquipement(idNatif, nom, e) {
  if (!e || e.renommable !== true || typeof idNatif !== 'string' || idNatif.includes('.')) throw new HttpError(409, 'Cet appareil se renomme dans Home Assistant.');
  await renommerAppareil(idNatif, nom);
}
// Etape type-hub (contrat « Type sur le hub ») : type d'un element dans Home Assistant (types.mjs) ; droits d'administration du jeton exiges
export async function changerType(element, code) {
  const e = entiteDe(element);
  if (!e) throw new HttpError(404, 'Appareil inconnu.');
  await ecrit(changerTypeAvec({
    entree: (x) => lireEntite(x),
    classe: (x, classe) => changerClasse(x, classe),
    creer: (x, cible, inverse) => creerEnveloppe(configurer, x, cible, inverse, () => erreurCode('HA_REFUS')),
    retirer: (id) => configurer('DELETE', '/api/config/config_entries/entry/' + id, null),
  }, e, code));
}
export async function relire(d) {
  const e = entiteDe(d.id);
  if (!e) throw new HttpError(404, 'Appareil inconnu.');
  const st = await obtenir('/api/states/' + e, { delai: 6000 });
  if (!retenue(st)) throw erreurCode('HA_REPONSE');
  const r = versModele(st);
  return r ? { ...r, room: salle()(r.id) || vue.parElement.get(r.id) || null } : r;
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
  // V2.6 etape scenes-dans-hub : scene creee dans Home Assistant (scenes.mjs) ; jeton accepte en lecture mais refuse ici = utilisateur non administrateur
  creer: (contenu) => creerScene({
    etats: async () => { const e = await obtenir('/api/states', { delai: 8000 }); if (!Array.isArray(e)) throw erreurCode('HA_REPONSE'); return e; },
    poster: async (chemin, corps) => {
      try { await envoyer(chemin, corps); }
      catch (e) { if (e && e.code === 'HA_JETON') throw erreurCode('HA_ADMIN'); if (e && e.code === 'HA_REFUS' && e.statut === 404) throw erreurCode('HA_SCENES'); throw e; }
    },
  }, contenu),
};
// FIN
