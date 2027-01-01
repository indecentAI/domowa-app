// @zone source-simulee | Source simulée (V2.3, demande du 27/11 : équipements fictifs dans le vrai serveur, à côté des vrais appareils ; V2.3 étape simu-dirigera, demande du 29/11 : un hub
// simulé par marque, chacun avec un appareil de chaque type, décrits et commandés par le vrai code de l'adaptateur de la marque ; étape simu-ha : Home Assistant simulé, une entité par domaine). Chaque hub simulé est désactivé par défaut, activé d'un appui
// (fenêtre « Simulateur », donnees/simulateur.json v2, modele.mjs : sans secret ; absent = tout désactivé ; illisible : désactivé, jamais réécrit, 409). Désactivé : ses appareils et équipements
// disparaissent (« Absent » dans la vue Équipements, comme un appareil retiré du hub ; rien n'est effacé). État en mémoire (repart de l'état initial à l'activation et au redémarrage).
// Manifeste simule: true : le cœur marque appareils et équipements (simule) : jamais dans la commande native d'une pièce (commandés un par un : ON/OFF de pièce, Tout OFF), ni ne masquent
// « Hors ligne ». Hub simulé injoignable (panneau) : lister et equipements en 503 (panne « Simulé », équipements jamais « Absent »). Rangement local (rangement, pieces.json). Aucun réseau.
// Routes : GET /api/simulateur -> {lisible, sources: [{id, nom, actif, equipements: [{id, nom, type, joignable, etat: {texte, on?, alarme?}, actions: [{code, libelle}]}]}], time} ;
// POST /api/simulateur {source, actif} ; POST /api/simulateur/action {source, id, action} -> même réponse (Admin).
import { lireStrict, signalerIllisible, ecrireJson, log } from '../../core/outils.mjs';
import { HttpError } from '../../core/http.mjs';
import { creerMemoire, demandes as aSuivre } from '../../core/historique.mjs';
import { invalider, invaliderEquipements, pieces } from '../../core/appareils.mjs';
import { lireRegistre, estLocale } from '../../core/pieces-registre.mjs';
import { SOURCES, lireReglage, ecrireReglage } from './modele.mjs';
import { creerHub } from './dirigera.mjs';
import { creerHa } from './homeassistant.mjs';
import { passages as passagesFictifs, consommation } from './historique-ha.mjs';
import { creerScene } from '../homeassistant/scenes.mjs';
import { scenesDepuisEtats, lancerScene, SCENE_ENTITE, nomScene } from '../homeassistant/modele.mjs';

const FICHIER = 'simulateur.json';
const CREER = { dirigera: creerHub, homeassistant: creerHa };
// Source d'un identifiant d'appareil ou d'élément : simu-dg-… (DIRIGERA), ha-<domaine>-simu_… (Home Assistant, identifiants de l'adaptateur Home Assistant)
const MOTIF = { dirigera: /^simu-dg-/, homeassistant: /^ha-[a-z_]+-simu_/ };
const hubs = {}; // source -> hub simulé (créé à l'activation)
export function reglage() {
  const l = lireStrict(FICHIER);
  const r = lireReglage(l.etat === 'absent' ? null : l.etat === 'ok' ? l.valeur : false);
  if (!r.lisible) signalerIllisible(FICHIER);
  return r;
}
// Hubs actifs (créés au premier usage après un redémarrage : état de départ)
function actifs() {
  const r = reglage().sources, l = [];
  for (const s of SOURCES) {
    if (!r[s.id]) { delete hubs[s.id]; continue; }
    if (!hubs[s.id]) hubs[s.id] = CREER[s.id]();
    l.push([s.id, hubs[s.id]]);
  }
  return l;
}
const hubDe = (id) => { const s = Object.keys(MOTIF).find((k) => typeof id === 'string' && MOTIF[k].test(id)); return s && actifs().find((x) => x[0] === s); };
const absent = () => new HttpError(404, 'Appareil simulé absent (source désactivée).');

// Pièce d'un appareil simulé (V2.3, demande du 27/11 : rangement dans les pièces) : registre local (donnees/pieces.json, comme un appareil indépendant ; jamais le hub).
// Pièce locale : son nom du registre ; pièce du hub : nom lu par pieces() du cœur, relu après 30 s, noms connus gardés (hub injoignable ou en pause : dernier nom connu, sinon « Autres »).
let noms = { t: 0, m: new Map() };
async function salles(ids) {
  const r = lireRegistre(), loc = new Map(r.locales.map((p) => [p.id, p.nom]));
  if (ids.some((id) => r.rangement[id] && !estLocale(r.rangement[id])) && Date.now() - noms.t > 30000) {
    try { const l = await pieces(); noms = { t: Date.now(), m: new Map([...noms.m, ...l.filter((p) => p && typeof p.id === 'string').map((p) => [p.id, String(p.name || p.id)])]) }; } catch (e) { noms.t = Date.now(); } // noms gardés : hub en pause ou injoignable (étape simu-remplace)
  }
  return (id) => { const p = r.rangement[id], n = p && (loc.get(p) || noms.m.get(p)); return n ? { id: p, name: n } : null; };
}
export function erreur(e) { return e instanceof HttpError ? [e.status, e.message] : null; }
export async function lister() {
  const l = actifs(); if (!l.length) return [];
  const salle = await salles(l.flatMap(([, h]) => h.ids()));
  return (await Promise.all(l.map(([, h]) => h.lister(salle)))).flat();
}
// Appareils rangeables (pieces-registre.mjs) : source désactivée, aucun (leur rangement est gardé pour la réactivation)
// Hubs simulés (V2.3 étape simu-connecte, demande du 29/11 : « aucune différence avec le mode normal, sauf les éléments marqués simulés ») : contrat « Hubs » sans appairage.
// utilise() vrai dès qu'un hub simulé est actif : les vrais adaptateurs de hub passent en retrait, configurés compris (étape simu-remplace : « le simulateur remplace le hub », en pause) ;
// le cœur ne le compte jamais pour bloquer un vrai hub (hubBloque). etat() : un hub par source active, connecte ou erreur
// (hub simulé « Hors ligne » du panneau), equipement = équipement de famille hub (widget de la fenêtre « Hubs »). Ni recherche, ni appairage, ni déconnexion (fenêtre « Simulateur »).
const EQUIP_HUB = { dirigera: 'simulateur:simu-dg-hub' };
export const hub = {
  nom: 'Simulé', max: SOURCES.length, priorite: 99,
  utilise: () => { const r = reglage().sources; return SOURCES.some((s) => r[s.id]); },
  adresses: () => [],
  etat: async () => actifs().map(([id, h]) => ({ id: 'simulateur-' + id, nom: SOURCES.find((s) => s.id === id).nom, etat: h.joignable() ? 'connecte' : 'erreur', motif: h.joignable() ? null : 'Hub simulé injoignable (fenêtre « Simulateur »).', equipement: EQUIP_HUB[id] || null })),
};
export const rangement = { nom: 'Simulé', appareils: () => actifs().flatMap(([, h]) => h.rangeables()) };
export async function relire(d) { const x = hubDe(d.id); if (!x) throw absent(); return x[1].relire(d.id, await salles([d.id])); }
export async function appliquer(d, set, o) { const x = hubDe(d.id); if (!x) throw absent(); await x[1].appliquer(d, set || {}, o); }
// Écriture générique (contrat « Capacités ») : par le code d'écriture de la marque, sur le hub simulé
export async function ecrire(element, cap, valeur, descripteur, options) { const x = hubDe(element); if (!x) throw absent(); await x[1].ecrire(element, cap, valeur, descripteur, options); }
// Etape historique-presence : changements des capteurs de presence simules, en memoire vive (notes a chaque lecture et apres chaque action du panneau)
const passages = creerMemoire();
export async function equipements() {
  const l = (await Promise.all(actifs().map(([, h]) => h.equipements()))).flat();
  for (const e of l.filter((x) => !gardeHistorique(x.id))) for (const d of aSuivre(e.capacites)) {
    const cle = d.element + '|' + d.cap;
    if (d.genre === 'presence' && !passages.connue(cle)) for (const p of passagesFictifs(d.element, Date.now())) passages.noter(cle, p.v, { t: p.t }); // 24 heures fictives
    passages.noter(cle, e.capacites.find((c) => c.element === d.element && c.cap === d.cap).valeur);
  }
  return l;
}
export async function historique(l, debut, fin) { return l.map((d) => ({ element: d.element, cap: d.cap, source: 'memoire', ...passages.lire(d.element + '|' + d.cap, debut, fin) })); }
// Hub DIRIGERA simule : puissance et energie des 24 dernieres heures, fictives (memoire du coeur, core/equipements-hub.mjs)
export const amorce = (element, genre, valeur, maintenant) => (/^simu-dg-/.test(element) ? consommation(element, genre, valeur, maintenant) : []);
// Etape historique-simule (demande du 31/12) : le Home Assistant simule garde l'historique de tout, comme le vrai ; le hub DIRIGERA simule, 24 heures en memoire (historique ci-dessus)
export const gardeHistorique = (id) => !String(id).startsWith('simulateur:simu-dg-');
export async function serie(d, debut, fin, opts) { const x = hubDe(d.element); if (!x) throw absent(); return x[1].serie(d, debut, fin, opts); }
// V2.5 etape equipement-nom : renommer un equipement simule, par le code de la marque (DIRIGERA : renommerAvec ; Home Assistant : name_by_user du registre simule)
export async function renommerEquipement(idNatif, nom, e) { const x = hubDe(e && Array.isArray(e.elements) ? e.elements[0] : null); if (!x) throw absent(); await x[1].renommerEquipement(idNatif, nom, e); }
// V2.4 etape scenes-ha : scenes du Home Assistant simule, par le vrai code de l'adaptateur (scenesDepuisEtats, lancerScene de adapters/homeassistant/modele.mjs)
const haSimu = () => { const x = actifs().find(([id]) => id === 'homeassistant'); return x ? x[1] : null; };
export const scenesHub = {
  lister: async () => { const h = haSimu(); return h ? scenesDepuisEtats(h.etats()) : []; },
  lancer: async (id, o) => { const h = haSimu(); if (!h) throw absent(); const a = lancerScene(id, o); h.service(a.chemin, a.corps); },
  renommer: async (id, nom) => { const h = haSimu(); if (!h) throw absent(); if (!SCENE_ENTITE.test(String(id))) throw new HttpError(404, 'Scène inconnue.'); h.renommer(id, nomScene(nom)); }, // V2.5 etape scenes-ha-nom
  creable: () => !!haSimu(), // V2.6 etape scenes-dans-hub : Home Assistant simule seulement (pas de scenes dans le hub DIRIGERA simule)
  creer: async (contenu) => { const h = haSimu(); if (!h) throw absent(); return creerScene({ etats: async () => h.etats(), poster: async (chemin, corps) => h.creerScene(chemin, corps) }, contenu); },
};

function reponse() {
  const r = reglage(), a = new Map(actifs());
  return { lisible: r.lisible, sources: SOURCES.map((s) => ({ id: s.id, nom: s.nom, actif: !!r.sources[s.id], equipements: a.has(s.id) ? a.get(s.id).panneau() : [] })), time: new Date().toISOString() };
}
const source = (b) => { if (!b || !SOURCES.some((s) => s.id === b.source)) throw new HttpError(400, 'Source simulée inconnue.'); return b.source; };
export const routes = [
  ['GET', '/api/simulateur', async () => reponse()],
  ['POST', '/api/simulateur', async (c) => {
    const b = await c.corps(), s = source(b);
    if (typeof b.actif !== 'boolean') throw new HttpError(400, 'Réglage invalide.');
    const r = reglage();
    if (!r.lisible) throw new HttpError(409, 'donnees/simulateur.json illisible : rien n\'a été enregistré.');
    if (r.sources[s] !== b.actif) {
      ecrireJson(FICHIER, ecrireReglage({ ...r.sources, [s]: b.actif }, new Date().toISOString()));
      delete hubs[s]; // activation : état de départ
      log('source simulée', s, ':', b.actif ? 'activée' : 'désactivée');
      invalider(); invaliderEquipements('simulateur');
    }
    return reponse();
  }, { droit: 'admin' }],
  ['POST', '/api/simulateur/action', async (c) => {
    const b = await c.corps(), s = source(b);
    if (typeof b.id !== 'string' || typeof b.action !== 'string') throw new HttpError(400, 'Action invalide.');
    const h = actifs().find((x) => x[0] === s);
    if (!h) throw new HttpError(409, 'Source simulée désactivée.');
    h[1].agir(b.id, b.action);
    await equipements().catch(() => {}); // historique : changement note a l'heure de l'action
    invalider(); invaliderEquipements('simulateur');
    return reponse();
  }, { droit: 'admin' }],
];
// FIN
