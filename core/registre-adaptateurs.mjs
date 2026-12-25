// @zone appareils equipements | Registre des adaptateurs (adapters/<id>/manifest.json + module) : chargement, contrat Adaptateur, hub en retrait, en pause ou coupé, changements poussés, réglages des sources, état partagé (génération, caches des équipements, délai de lecture)
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR, log } from './outils.mjs';
import { ajouterTraducteur } from './http.mjs';
import { ID_RE } from './modele.mjs';

/**
 * Interface d'un adaptateur (module adapters/<id>/index.mjs ; qualite 2026-11-28 : contrat ecrit en JSDoc, l'en-tete de core/appareils.mjs reste la reference).
 * Appareil, equipement et descripteurs : formes du modele commun (core/modele.mjs, core/capacites.mjs).
 * @typedef {Record<string, any>} Appareil appareil du modele commun ({id, name, kind, room, caps, state, ...})
 * @typedef {{on?: boolean, level?: number, mode?: 'color' | 'temperature', hue?: number, sat?: number, kelvin?: number}} Reglage
 * @typedef {[string, string | RegExp, (c: any) => Promise<unknown>, object?]} Route meme format que les modules (core/routeur.mjs)
 * @typedef {object} Adaptateur
 * @property {() => Promise<Appareil[]>} lister obligatoire (borne ici, 10 s)
 * @property {(appareil: Appareil, set: Reglage, options?: {transition?: number}) => Promise<unknown>} appliquer obligatoire (borne par l'adaptateur ; options V2.4 : fondu en secondes, facultatif)
 * @property {(appareil: Appareil) => Promise<Appareil | null>} [relire]
 * @property {() => Promise<{id: string, name: string}[]>} [pieces]
 * @property {(roomId: string, type: string, set: Reglage) => Promise<unknown>} [piece] commande groupee native
 * @property {(appareil: Appareil, cible: Reglage, ms: number) => Promise<unknown>} [animer] une ecriture d'une seule valeur, fondu fait par l'appareil
 * @property {(appareil: Appareil, set: Reglage) => number} [ecritures] nombre d'ecritures d'un envoi (file du service)
 * @property {() => Promise<Record<string, any>[]>} [equipements] V2.1, contrat « Capacités »
 * @property {(element: string, cap: string, valeur: unknown, descripteur: object, options?: object) => Promise<unknown>} [ecrire] V2.1, ecriture generique
 * @property {{lister: () => Promise<any[]>, lancer: (id: string) => Promise<unknown>, annuler?: (id: string) => Promise<unknown>, creer?: (contenu: any) => Promise<{id: string | null, ignores: any[]}>, creable?: () => boolean}} [scenesHub] contrat « Scènes du hub »
 * @property {(idNatif: string, nom: string | null, equipement: Record<string, any>) => Promise<unknown>} [renommerEquipement] V2.5 etape equipement-nom : nom de l'appareil dans le hub (equipement marque renommable)
 * @property {(element: string, code: string) => Promise<unknown>} [changerType] etape type-hub : type d'un element dans le hub (contrat « Type sur le hub »)
 * @property {(e: any) => [number, string] | null} [erreur] traduction d'une erreur en [statut, message]
 * @property {Route[]} [routes] routes propres
 * @property {Record<string, any>} [hub] contrat « Hubs »
 * @property {{nom?: string, appareils: (...a: any[]) => any}} [rangement] rangement des appareils dans les pieces locales (core/pieces-registre.mjs) ; ranger : dans une piece du hub (modules/pieces-hub.mjs)
 * @property {unknown} [handle] ancien format des routes : plus lu, signale par le routeur
 * @property {{nom: string, icones: string[], creer: (p: {nom: string, icone: string}) => Promise<{id: string}>, deplacer: (pieceId: string, ids: string[]) => Promise<unknown>}} [gestionPieces] contrat « Pièces »
 */
/**
 * @typedef {{id: string, nom: string, module: string, types?: string[], zone?: string, actif?: boolean, libelle?: string, simule?: boolean, cadence?: number}} Manifeste
 * @typedef {{id: string, m: Manifeste, a: Adaptateur}} AdaptateurCharge
 */
/** @type {AdaptateurCharge[]} */
export const adaptateurs = []; // { id, m: manifeste, a: module }
let pret = null;
// base : dossier des adaptateurs (adapters/ du projet ; un autre dossier pour les essais unitaires). Charge une seule fois par processus.
export function charger(base = path.join(DIR, 'adapters')) {
  if (!pret) pret = (async () => {
    for (const n of (fs.existsSync(base) ? fs.readdirSync(base).sort() : [])) {
      const fm = path.join(base, n, 'manifest.json');
      if (!fs.existsSync(fm)) continue;
      let m;
      try { m = JSON.parse(fs.readFileSync(fm, 'utf8')); } catch (e) { m = null; }
      if (!m || typeof m !== 'object' || Array.isArray(m)) { log('adaptateur', n, ': manifest.json illisible'); continue; }
      if (m.actif === false) continue;
      const id = m.id || n;
      if (typeof id !== 'string' || !ID_RE.test(id)) { log('adaptateur', n, ': identifiant invalide, ignoré'); continue; }
      if (adaptateurs.some((x) => x.id === id)) { log('adaptateur', n, ': identifiant', id, 'déjà pris, ignoré'); continue; }
      let a;
      try { a = await import(pathToFileURL(path.join(base, n, m.module || 'index.mjs')).href); } catch (e) { log('adaptateur', n, ': chargement impossible', e.code || e.name || ''); continue; }
      // Contrat minimal (CLAUDE.md) : lister() et appliquer() ; sinon l'adaptateur serait en panne a chaque lecture ou commande
      const manque = ['lister', 'appliquer'].filter((f) => typeof a[f] !== 'function');
      if (manque.length) { log('adaptateur', n, ': contrat incomplet (' + manque.join(', ') + '), ignoré'); continue; }
      if (typeof a.erreur === 'function') ajouterTraducteur(a.erreur);
      adaptateurs.push({ id, m, a });
      if (typeof a.abonner === 'function') { try { a.abonner((element) => signalerChangement(id, element)); } catch (e) { log('adaptateur', n, ': abonnement aux changements impossible'); } }
    }
    log('adaptateurs :', adaptateurs.map((x) => x.id).join(', ') || 'aucun');
  })();
  return pret;
}
// Etape auto-evenements (regle « Automatisations ») : changements pousses par un adaptateur. Contrat facultatif : abonner(fn) (fn(element?) a chaque changement d'etat recu
// du hub ou du protocole : evenement DIRIGERA, message MQTT Zigbee, attribut Matter, state_changed de Home Assistant ; jamais de contenu ni de journal), ecoute() -> booleen
// (ecoute ouverte). signalerChangement : caches de l'adaptateur oublies (lecture suivante fraiche), puis auditeurs (moteur des automatisations) appeles avec (id, element?).
const auditeurs = new Set();
export function surChangement(fn) { auditeurs.add(fn); return () => auditeurs.delete(fn); }
export function signalerChangement(id, element) {
  const c = cachesEq.get(id); if (c) c.t = 0;
  invalider();
  for (const f of auditeurs) { try { f(id, typeof element === 'string' ? element : null); } catch (e) { /* un auditeur ne fait jamais tomber l'adaptateur */ } }
}
export const ecouteActive = (id) => { const x = adaptateurs.find((y) => y.id === id); try { return !!x && !retrait(x) && typeof x.a.ecoute === 'function' && x.a.ecoute() === true; } catch (e) { return false; } };
export const actifs = () => adaptateurs.map((x) => x.id); // pour le banc (essais d'interface et unitaires) : identifiants des adaptateurs charges

export const extensions = () => adaptateurs.map((x) => ({ id: x.id, routes: x.a.routes, handle: x.a.handle })); // handle : signale par le routeur (format abandonne)
// Hubs (contrat « Hubs » de .claude/rules/hubs.md) : adaptateurs qui exportent hub ; adressesHubs() : adresses declarees (repli reseau de core/reseau.mjs).
export const hubs = () => adaptateurs.filter((x) => x.a.hub && typeof x.a.hub === 'object').map((x) => ({ id: x.id, m: x.m, hub: x.a.hub }));
export function adressesHubs() {
  const r = [];
  for (const x of hubs()) { try { r.push(...(x.hub.adresses ? x.hub.adresses() : [])); } catch (e) { /* adaptateur fautif : ignore */ } }
  return r;
}
// Un hub a la fois (V2.0, contrat « Hubs » de .claude/rules/hubs.md) : un adaptateur de hub dit par hub.utilise() (synchrone, sans reseau) s'il porte un jeton (connecte ou en erreur).
// Un hub non utilise est « en retrait » (ni interroge par lister() et pieces(), ni panne, ni gestion des pieces) quand un autre hub est utilise ; si aucun ne l'est,
// seul le premier qui a une adresse (sinon le premier charge) reste interroge : il porte « Aucun hub configuré. » ou « Hub non connecté. », comme avant.
// hubBloque(id) : nom du hub utilise par un autre adaptateur (son appairage est alors refuse par modules/hubs.mjs), sinon null. Adaptateur sans utilise : jamais en retrait.
const avecUtilise = (x) => !!(x.a.hub && typeof x.a.hub === 'object' && typeof x.a.hub.utilise === 'function');
const sur = (f, defaut) => { try { return f(); } catch (e) { return defaut; } };
const utilise = (x) => avecUtilise(x) && sur(() => x.a.hub.utilise() === true, false);
export const hubUtilise = utilise;
// V2.3 etape simu-connecte : un hub simule (manifeste simule) n'est jamais en retrait ni ne bloque un vrai hub ; utilise, il met en retrait les vrais hubs non configures
// (sans vrai hub : ni « Aucun hub configuré. » ni « Hors ligne », comme un hub connecte), jamais un vrai hub utilise.
// Etape simu-remplace (decision du 30/11 : « le simulateur remplace le hub ») : une source simulee active met en retrait TOUS les vrais hubs, configures compris
// (pause(id) : vrai hub configure mis en pause ; ni lu, ni panne, ni « Hors ligne », ni pieces, equipements ou scenes ; jeton garde, rien d'efface) ;
// ils reprennent leur place des que plus aucune source simulee n'est active (remplace la coexistence du 27/11).
const simuleX = (x) => x.m.simule === true;
const simulActif = () => adaptateurs.some((y) => simuleX(y) && avecUtilise(y) && utilise(y));
export const pause = (id) => { const x = adaptateurs.find((y) => y.id === id); return !!x && avecUtilise(x) && !simuleX(x) && utilise(x) && (simulActif() || coupes.has(id)); };
// V2.4 etape serveur-sources : vrai hub coupe depuis le panneau Serveur › Sources (reglerSources) : en retrait comme une pause (ni lu, ni panne, ni « Hors ligne »,
// ni pieces, equipements ou scenes ; jeton garde, rien d'efface ; hubBloque inchange : toujours un hub a la fois) jusqu'a ce qu'il soit retabli.
const coupes = new Set();
export const coupe = (id) => { const x = adaptateurs.find((y) => y.id === id); return !!x && avecUtilise(x) && !simuleX(x) && coupes.has(id); };
export function retrait(x) {
  if (!avecUtilise(x) || simuleX(x)) return false;
  if (coupes.has(x.id)) return true;
  if (simulActif()) return true;
  if (utilise(x)) return false;
  const hs = adaptateurs.filter((y) => avecUtilise(y) && !simuleX(y));
  if (adaptateurs.some((y) => avecUtilise(y) && utilise(y))) return true;
  const garde = hs.find((y) => sur(() => (y.a.hub.adresses ? y.a.hub.adresses() : []).length > 0, false)) || hs[0];
  return garde !== x;
}
export const enRetrait = (id) => { const x = adaptateurs.find((y) => y.id === id); return !!x && retrait(x); };
export function hubBloque(id) {
  const x = adaptateurs.find((y) => y.id === id);
  if (x && simuleX(x)) return null;
  const autre = adaptateurs.find((y) => y.id !== id && !simuleX(y) && utilise(y));
  return autre ? String(autre.a.hub.nom || autre.id) : null;
}

// V2.4 etape serveur-sources : delai de lecture reglable (reglerSources, panneau Serveur › Sources ; 5 a 30 s, 10 par defaut)
export const DELAI_DEFAUT = 10000, DELAI_MIN = 5000, DELAI_MAX = 30000;
export let DELAI = DELAI_DEFAUT;
export let gen = 0;
export function invalider() { gen++; }
// Lecture en vol : partagee par les appels simultanes, oubliee des qu'elle aboutit ou echoue.
export function enVol(c, p) {
  c.vol = p;
  const fin = () => { if (c.vol === p) c.vol = null; };
  p.then(fin, fin);
  return p;
}
export function motif(x, e) {
  let r = null;
  try { r = x.a.erreur ? x.a.erreur(e) : null; } catch (e2) { r = null; }
  if (r && typeof r[1] === 'string') return r[1];
  return (e && e.code) === 'ETIMEDOUT' ? 'délai dépassé' : 'lecture impossible';
}
export const panne = (x, e) => ({ adapter: x.id, libelle: String(x.m.libelle || x.id), motif: motif(x, e) });

export function deX(d) {
  const x = adaptateurs.find((y) => y.id === d.adapter);
  if (!x) throw new Error('adaptateur absent : ' + d.adapter);
  return x;
}
export const cadencesChoisies = new Map();
// Reglages des sources (modules/serveur-sources.mjs, donnees/sources.json) : {coupes: [id], cadences: {id: n}, delai: ms} ; valeurs hors bornes ignorees
export function reglerSources(r = {}) {
  coupes.clear(); for (const id of Array.isArray(r.coupes) ? r.coupes : []) if (typeof id === 'string') coupes.add(id);
  cadencesChoisies.clear(); for (const [id, n] of Object.entries(r.cadences && typeof r.cadences === 'object' ? r.cadences : {})) if (Number.isInteger(n)) cadencesChoisies.set(id, n);
  DELAI = Number.isInteger(r.delai) && r.delai >= DELAI_MIN && r.delai <= DELAI_MAX ? r.delai : DELAI_DEFAUT;
  invalider(); cachesEq.forEach((c) => { c.t = 0; });
}
export const delaiLecture = () => DELAI;
// Adaptateurs dont les appareils (hors modele ON/OFF : lave-linge, cameras, familles...) se rangent localement dans les pieces (V1.4) :
// rangement = {nom (origine affichee), appareils() -> [{id, nom, genre}] (depuis son cache, jamais bloquant)}.
export const rangeables = () => adaptateurs.filter((x) => x.a.rangement && typeof x.a.rangement.appareils === 'function' && !retrait(x)).map((x) => ({ id: x.id, m: x.m, r: x.a.rangement })); // V2.3 etape simu-remplace : adaptateur en retrait (Home Assistant) jamais interroge
// Etape ajout-socle (contrat « Ajout d'appareils » de .claude/rules/ajout.md) : adaptateurs qui exportent ajout {nom, identifier, ajouter, retirer, rechercher?, usage?, usages?, parAdresse?, retrait?} (étape zigbee : parAdresse false = famille sans adresse, sans identifier ni ajouter, ajoutée par sa propre fenêtre ; retrait = libellé du bouton de retrait), hors retrait, dans l'ordre de chargement.
export const ajouts = () => adaptateurs.filter((x) => x.a.ajout && typeof x.a.ajout === 'object' && typeof x.a.ajout.retirer === 'function' && (x.a.ajout.parAdresse === false || (typeof x.a.ajout.identifier === 'function' && typeof x.a.ajout.ajouter === 'function')) && !retrait(x)).map((x) => ({ id: x.id, m: x.m, a: x.a.ajout }));
export const cachesEq = new Map();
// Identifiant d'un equipement ou d'une scene du hub : « <adaptateur>:<identifiant natif> ».
export const ID_ADAPTE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
// V2.3 : cache court d'un adaptateur oublie (source simulee : action du panneau vue aussitot par la lecture suivante)
export function invaliderEquipements(id) { const c = cachesEq.get(id); if (c) c.t = 0; }
// FIN
