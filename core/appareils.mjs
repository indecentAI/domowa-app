// @zone appareils equipements | Registre des adaptateurs (adapters/<id>/manifest.json + module) : liste commune des appareils (cache 1 s, invalide a chaque commande, 10 s max par adaptateur, liste partielle + pannes(), caps et state toujours des objets, identifiants uniques entre adaptateurs), pieces (meme isolation), appliquer, relire, commande de piece ; equipements (V2.1 : cache 5 s, pannes a part, capacites composees, sans secret) et code d'appairage sur demande. Ne connait aucune marque.
// Un adaptateur exporte : lister() -> [appareil] ; appliquer(appareil, set) ; facultatifs : relire(appareil), pieces() -> [{id, name}],
// piece(roomId, type, set) (commande groupee native), equipements() -> [equipement] (V2.1, contrat « Capacités » de .claude/rules/equipements.md), erreur(e) -> [statut, message] | null, routes (routes propres, chargees par le routeur ; l'ancien handle n'est plus lu, journal),
// animer(appareil, cible, ms) (V1.5, animations : une ecriture d'une seule valeur, {on} | {level} | {hue, sat 0-1} | {kelvin}, avec fondu de ms fait par l'appareil ; erreur avec appareil: true
// et motif si le refus ne concerne que cet appareil), hub (contrat « Hubs » de .claude/rules/hubs.md : routes generiques de modules/hubs.mjs), gestionPieces (creation de pieces, contrat « Pièces » de .claude/rules/pieces.md :
// {nom, icones: [cles generiques], creer({nom, icone}) -> {id}, deplacer(pieceId, ids)} ; exige pieces() ; routes de modules/pieces-creation.mjs).
// Delais : lister, pieces, equipements, scenesHub et ecrire sont bornes ici (borne, 10 s) ; appliquer, relire, piece et animer non : l'adaptateur borne lui-meme ses commandes.
// Manifeste : { id, nom, module, types (informatif : jamais lu), zone?, actif?, libelle? (nom affiche dans le bandeau de panne, sinon id), cadence? (V2.3 file-commune : ecritures par seconde de la file du service, 1 a 100, defaut 10) }. Refuse au chargement (journal) :
// manifeste illisible, identifiant invalide (ID_RE) ou deja pris, module illisible, lister ou appliquer absent ; erreur ignore s'il n'est pas une fonction.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { DIR, log, borne, sleep } from './outils.mjs';
import { ajouterTraducteur, HttpError, describe } from './http.mjs';
import { estOnOff, estReel, ID_RE } from './modele.mjs';
import { creerFile } from './file.mjs';
import { consoDe, estConso, creerMemoireNombres } from './historique.mjs';
import { composer, sansSecret, secrete, definition, groupe, sansCapacite, ENVELOPPES, valider, sensible, reservee, pourScene, phaseScene } from './capacites.mjs';

/**
 * Interface d'un adaptateur (module adapters/<id>/index.mjs ; qualite 2026-11-28 : contrat ecrit en JSDoc, l'en-tete ci-dessus reste la reference).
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
 * @property {(e: any) => [number, string] | null} [erreur] traduction d'une erreur en [statut, message]
 * @property {Route[]} [routes] routes propres
 * @property {Record<string, any>} [hub] contrat « Hubs »
 * @property {{nom?: string, appareils: (...a: any[]) => any}} [rangement] rangement des appareils dans les pieces locales (modules/pieces-registre.mjs) ; ranger : dans une piece du hub (modules/pieces-hub.mjs)
 * @property {unknown} [handle] ancien format des routes : plus lu, signale par le routeur
 * @property {{nom: string, icones: string[], creer: (p: {nom: string, icone: string}) => Promise<{id: string}>, deplacer: (pieceId: string, ids: string[]) => Promise<unknown>}} [gestionPieces] contrat « Pièces »
 */
/**
 * @typedef {{id: string, nom: string, module: string, types?: string[], zone?: string, actif?: boolean, libelle?: string, simule?: boolean, cadence?: number}} Manifeste
 * @typedef {{id: string, m: Manifeste, a: Adaptateur}} AdaptateurCharge
 */
/** @type {AdaptateurCharge[]} */
const adaptateurs = []; // { id, m: manifeste, a: module }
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
function retrait(x) {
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

// Cache par adaptateur : une seule lecture en vol par generation ; toute commande change de generation (la lecture suivante est fraiche).
// Isolation des pannes : chaque adaptateur a DELAI ms au plus ; lister() rend la liste des adaptateurs qui ont repondu, pannes() dit lesquels manquent
// [{adapter, libelle, motif}] (motif = traduction de l'adaptateur, jamais e.message). S'il ne reste alors aucun appareil ON/OFF reel
// (ex. hub injoignable, tous en echec) : « Hors ligne » (listerEtat, horsLigne), erreur levee par lister() seulement sans aucun simule ON/OFF. lister(id) : un seul adaptateur (erreur s'il echoue).
// V2.4 etape serveur-sources : delai de lecture reglable (reglerSources, panneau Serveur › Sources ; 5 a 30 s, 10 par defaut)
export const DELAI_DEFAUT = 10000, DELAI_MIN = 5000, DELAI_MAX = 30000;
let DELAI = DELAI_DEFAUT;
let gen = 0;
// Appareil rendu par un adaptateur : caps et state toujours des objets (un adaptateur qui les omet ne fait pas tomber les routes communes).
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// V2.3 : manifeste simule: true (source simulée) -> appareils marqués simule (jamais dans une commande native de pièce, ne masquent pas « Hors ligne » : estReel de core/modele.mjs) ; sinon le champ est retiré.
const normaliser = (l, x) => l.filter((d) => d && typeof d === 'object').map((d) => { const r = { ...d, caps: objet(d.caps), state: objet(d.state), adapter: x.id }; if (x.m.simule === true) r.simule = true; else delete r.simule; return r; });
const caches = new Map();
const enPanne = new Map(); // id -> { adapter, libelle, motif }
export function invalider() { gen++; }
function listerUn(x) {
  const c = caches.get(x.id) || {};
  caches.set(x.id, c);
  if (c.liste && c.gen === gen && Date.now() - c.t < 1000) return Promise.resolve(c.liste);
  if (c.vol && c.volGen === gen) return c.vol;
  const g = gen;
  const p = borne(() => x.a.lister(), DELAI)
    .then((l) => { const r = normaliser(l, x); if (g === gen) { c.liste = r; c.gen = g; c.t = Date.now(); } return r; });
  c.volGen = g;
  return enVol(c, p);
}
// Lecture en vol : partagee par les appels simultanes, oubliee des qu'elle aboutit ou echoue.
function enVol(c, p) {
  c.vol = p;
  const fin = () => { if (c.vol === p) c.vol = null; };
  p.then(fin, fin);
  return p;
}
function motif(x, e) {
  let r = null;
  try { r = x.a.erreur ? x.a.erreur(e) : null; } catch (e2) { r = null; }
  if (r && typeof r[1] === 'string') return r[1];
  return (e && e.code) === 'ETIMEDOUT' ? 'délai dépassé' : 'lecture impossible';
}
const panne = (x, e) => ({ adapter: x.id, libelle: String(x.m.libelle || x.id), motif: motif(x, e) });
function noter(x, e) {
  if (!e) { if (enPanne.delete(x.id)) log('adaptateur', x.id, ': rétabli'); return; }
  const p = panne(x, e);
  const avant = enPanne.get(x.id);
  if (!avant || avant.motif !== p.motif) log('adaptateur', x.id, ': en panne', e.code || e.name || '');
  enPanne.set(x.id, p);
}
export const pannes = () => [...enPanne.values()].map((p) => ({ ...p }));
// Identifiants uniques entre adaptateurs (CLAUDE.md) : un appareil sans identifiant (texte non vide) ou dont l'identifiant est deja rendu
// (par un adaptateur charge avant, ou deux fois par le meme) est retire de la liste, journal une fois par cas. Sans cela, il serait
// affiche deux fois et ses commandes iraient au premier appareil de meme identifiant (trouver()).
const signales = new Set();
function signaler(cle, ...msg) { if (!signales.has(cle) && signales.size < 1000) { signales.add(cle); log(...msg); } }
export function uniques(l) {
  const vus = new Map(), out = [];
  for (const d of l) {
    if (typeof d.id !== 'string' || !d.id) { signaler('sansid ' + d.adapter, 'adaptateur', d.adapter, ': appareil sans identifiant ignoré'); continue; }
    const p = vus.get(d.id);
    if (p !== undefined) { signaler('doublon ' + d.adapter + ' ' + d.id, 'adaptateur', d.adapter, ': identifiant', d.id, 'déjà rendu par', p + ', appareil ignoré'); continue; }
    vus.set(d.id, d.adapter);
    out.push(d);
  }
  return out;
}
// V2.3 etape simu-hors-ligne : listerEtat(adapter) -> {liste, horsLigne} ; horsLigne = erreur d'un adaptateur quand aucun appareil ON/OFF reel ne repond
// (« Hors ligne »), null sinon ; les appareils simules restent dans liste. lister() ne leve cette erreur que s'il ne reste aucun appareil ON/OFF du tout
// (simules compris) : un simule ne masque jamais « Hors ligne » (horsLigne, /api/status), mais reste commandable.
export async function listerEtat(adapter) {
  await charger();
  for (const x of adaptateurs) if (retrait(x)) noter(x, null); // hub en retrait : plus une panne
  const choisis = adaptateurs.filter((x) => (!adapter || x.id === adapter) && !retrait(x));
  const res = await Promise.allSettled(choisis.map(listerUn));
  const liste = [];
  let err = null;
  res.forEach((r, i) => {
    const e = r.status === 'rejected' ? (r.reason || new Error('lecture impossible')) : null;
    const x = choisis[i];
    noter(x, e);
    if (e) { if (!err) err = e; } else liste.push(...r.value);
  });
  const l = sansMasques(uniques(liste));
  return { liste: l, horsLigne: err && !l.some((d) => estOnOff(d) && estReel(d)) ? err : null };
}
// V2.5 etape appareils-visibles (regle « Appareils visibles » de .claude/rules/equipements.md) : appareils masques, retires de lister(), listerEtat() et equipements() (donc de
// /api/devices, Tout OFF, pieces, scenes, animations, vue Appareils...) ; rien n'est change dans les hubs. Source posee par modules/appareils-visibles.mjs (fichier lu la-bas, jamais ici) :
// () -> {equipements: Set d'ids d'equipements, elements: Set d'ids d'elements notes a l'enregistrement} | null ; s'y ajoutent les elements actuels des equipements masques (cache des equipements).
// Etape appareils-enfants : equipement sans capacite utilisable (sansCapacite de core/capacites.mjs) masque par defaut, sauf s'il est dans affiches (Set, choix explicite) ; auto : Set de ces ids.
// Une piece qui contient un appareil masque n'est jamais commandee par la commande native du hub (pieceMasquee : pieceNative faux, Tout OFF un par un) : l'appareil masque n'est pas touche.
let sourceMasques = () => null;
export function poserSourceMasques(fn) { sourceMasques = typeof fn === 'function' ? fn : () => null; }
export const elementsDe = (e) => [...new Set([...(Array.isArray(e && e.elements) ? e.elements : []), ...(Array.isArray(e && e.capacites) ? e.capacites.map((c) => c && c.element) : [])]
  .filter((x) => (typeof x === 'string' && x) || typeof x === 'number').map(String))];
// Appareil jamais masquable : hub (famille posee par l'adaptateur) et elements systeme (a part, fenetre Hubs)
export const masquable = (e) => !!e && e.systeme !== true && e.famille !== 'hub';
const vides = new WeakMap(); // equipement lu -> sansCapacite (masques() est consulte a chaque lecture)
const vide = (e) => { if (!vides.has(e)) vides.set(e, sansCapacite(e)); return vides.get(e); };
export function masques() {
  let m = null;
  try { m = sourceMasques(); } catch (e) { m = null; }
  const choisis = m && m.equipements instanceof Set ? m.equipements : new Set(), affiches = m && m.affiches instanceof Set ? m.affiches : new Set();
  const equipements = new Set(choisis), elements = new Set(m && m.elements instanceof Set ? m.elements : []), auto = new Set();
  for (const c of cachesEq.values()) for (const e of c.liste || []) {
    if (!choisis.has(e.id)) {
      if (affiches.has(e.id) || !masquable(e) || !vide(e)) continue;
      auto.add(e.id); equipements.add(e.id);
    }
    elementsDe(e).forEach((x) => elements.add(x));
  }
  return equipements.size ? { equipements, elements, auto } : null;
}
export const estMasque = (id) => { const m = masques(); return !!m && (m.elements.has(String(id)) || m.equipements.has(String(id))); };
const piecesMasquees = new Map(); // adaptateur -> Set « piece|type » des pieces qui contiennent un appareil masque (derniere lecture)
export function sansMasques(l) {
  const m = masques(), vus = new Map();
  const r = m ? l.filter((d) => {
    if (!m.elements.has(d.id)) return true;
    if (d.room && d.room.id) { if (!vus.has(d.adapter)) vus.set(d.adapter, new Set()); vus.get(d.adapter).add(d.room.id + '|' + d.type); }
    return false;
  }) : l;
  for (const a of new Set(l.map((d) => d.adapter))) piecesMasquees.set(a, vus.get(a) || new Set());
  return r;
}
export const pieceMasquee = (d) => !!(d && d.room && d.room.id && (piecesMasquees.get(d.adapter) || new Set()).has(d.room.id + '|' + d.type));
export async function lister(adapter) {
  const r = await listerEtat(adapter);
  if (r.horsLigne && !r.liste.some(estOnOff)) throw r.horsLigne;
  return r.liste;
}
// Pannes des adaptateurs reels (manifeste sans simule) : Tout OFF les signale en echec quand le vrai hub est hors ligne.
export const pannesReelles = () => pannes().filter((p) => { const x = adaptateurs.find((y) => y.id === p.adapter); return !(x && x.m.simule === true); });
export async function trouver(id, adapter) { return (await lister(adapter)).find((d) => d.id === id) || null; }

function deX(d) {
  const x = adaptateurs.find((y) => y.id === d.adapter);
  if (!x) throw new Error('adaptateur absent : ' + d.adapter);
  return x;
}
const de = (d) => deX(d).a;
// V2.3 etape file-commune (P2) : une file d'ecritures (creerFile de core/file.mjs) par service d'adaptateur ; toutes les ecritures y passent (appliquer, piece,
// animer, ecriture generique), une commande de piece ou une ecriture generique comptant pour une ecriture, un appliquer pour ecritures(d, set) de l'adaptateur
// s'il l'exporte (nombre de requetes envoyees au service, 1 a 4 ; DIRIGERA : une par valeur), sinon une. Plafond : cadence du manifeste (ecritures par seconde, 1 a 100 ;
// absente : CADENCE_DEFAUT). Priorite : Tout OFF, puis commandes manuelles (appareil, piece, lot, scenario, equipement), puis animations (qui gardent leur propre
// file : 4 par seconde, 0,5 s par lampe). Un envoi a la fois par cible, sans ecart minimal ; ecritures comptees jusqu'a la reponse (plafond tenu a l'arrivee). Entree pas envoyee a temps (DELAI_FILE ; animation : DELAI_ANIMATION) :
// jamais envoyee ensuite, rejet FILE_OCCUPEE (« Commande non envoyée : file occupée. ») ; aucune commande renvoyee.
export const PRIORITE = { toutOff: 3, manuel: 2, automatisation: 1.5, animation: 1 }; // etape auto-moteur : automatisations apres les commandes manuelles, avant les animations
const CADENCE_DEFAUT = 10, DELAI_FILE = 10000, DELAI_ANIMATION = 1000;
export const FILE_OCCUPEE = 'Commande non envoyée : file occupée.';
/** @typedef {import('./file.mjs').EntreeFile & {cle: string, n?: number, fn: () => unknown, ok: (v: unknown) => void, ko: (e: unknown) => void}} EntreeService */
/** @type {Map<string, import('./file.mjs').File<EntreeService>>} */
const files = new Map(); // id d'adaptateur -> file
export const cadenceDe = (m) => (m && Number.isInteger(m.cadence) && m.cadence >= 1 && m.cadence <= 100 ? m.cadence : CADENCE_DEFAUT);
// V2.4 etape serveur-sources : cadence choisie (reglerSources) toujours entre CADENCE_MIN (4 : un appliquer reserve jusqu'a 4 ecritures) et celle du manifeste, jamais au-dessus ;
// relue a chaque envoi (plafond fonction de creerFile)
export const CADENCE_MIN = 4;
const cadencesChoisies = new Map();
export const cadenceEffective = (x) => { const max = cadenceDe(x.m), c = cadencesChoisies.get(x.id); return Number.isInteger(c) ? Math.max(Math.min(CADENCE_MIN, max), Math.min(c, max)) : max; };
// Reglages des sources (modules/serveur-sources.mjs, donnees/sources.json) : {coupes: [id], cadences: {id: n}, delai: ms} ; valeurs hors bornes ignorees
export function reglerSources(r = {}) {
  coupes.clear(); for (const id of Array.isArray(r.coupes) ? r.coupes : []) if (typeof id === 'string') coupes.add(id);
  cadencesChoisies.clear(); for (const [id, n] of Object.entries(r.cadences && typeof r.cadences === 'object' ? r.cadences : {})) if (Number.isInteger(n)) cadencesChoisies.set(id, n);
  DELAI = Number.isInteger(r.delai) && r.delai >= DELAI_MIN && r.delai <= DELAI_MAX ? r.delai : DELAI_DEFAUT;
  invalider(); cachesEq.forEach((c) => { c.t = 0; });
}
export const delaiLecture = () => DELAI;
ajouterTraducteur((e) => (e && e.code === 'FILE_OCCUPEE' ? [503, FILE_OCCUPEE] : null));
function fileDe(x) {
  let f = files.get(x.id);
  if (!f) {
    f = creerFile(/** @type {import('./file.mjs').OptionsFile<EntreeService>} */ ({
      plafond: () => cadenceEffective(x), ecart: 0, jusquaReponse: true, cleDe: (c) => c.cle, ecritures: (c) => c.n || 1,
      envoyer: (c) => { let p; try { p = Promise.resolve(c.fn()); } catch (e) { p = Promise.reject(e); } p.then(c.ok, c.ko); return p; },
      abandon: (c) => c.ko(Object.assign(new Error('file occupee'), { code: 'FILE_OCCUPEE' })),
    }));
    files.set(x.id, f);
  }
  return f;
}
// Ecriture fn() passee par la file du service x ; cle : cible ; rend le resultat de fn (ou son erreur, ou FILE_OCCUPEE). Mise en file synchrone : l'ordre des appels est garde.
// n : ecritures que fn envoie au service (reservees ensemble ; 1 par defaut).
export function envoyer(x, cle, priorite, fn, delai = DELAI_FILE, n = 1) {
  return new Promise((ok, ko) => { const now = Date.now(); fileDe(x).ajouter([{ cle, priorite, due: now, limite: now + delai, fn, ok, ko, n }]); });
}
function nbEcritures(x, d, set) {
  if (typeof x.a.ecritures !== 'function') return 1;
  try { const n = x.a.ecritures(d, set); return Number.isInteger(n) && n >= 1 && n <= 4 ? n : 1; } catch (e) { return 1; }
}
// options (V2.4 etape scenes-modele, facultatif) : {transition: secondes entieres > 0} = fondu fait par la lampe (luminosite, couleur ; ON/OFF selon le hub), transmis tel quel a l'adaptateur.
export async function appliquer(d, set, priorite = PRIORITE.manuel, options) {
  const x = deX(d);
  invalider();
  await envoyer(x, d.id, priorite, () => { invalider(); return options ? x.a.appliquer(d, set, options) : x.a.appliquer(d, set); }, DELAI_FILE, nbEcritures(x, d, set));
}
export async function relire(d) {
  const a = de(d);
  invalider();
  if (a.relire) return { ...(await a.relire(d)), adapter: d.adapter };
  return trouver(d.id);
}
// Animations (V1.5) : l'adaptateur de cet appareil sait-il animer ? animer : une commande avec fondu (contrat ci-dessus) ; adaptateur sans animer : erreur.
export function peutAnimer(d) { const x = adaptateurs.find((y) => y.id === (d && d.adapter)); return !!(x && typeof x.a.animer === 'function'); }
export async function animer(d, cible, ms) {
  const a = de(d);
  if (typeof a.animer !== 'function') throw Object.assign(new Error('animation non gérée'), { appareil: true, motif: 'non animable' });
  const sortes = ['on', 'level', 'hue', 'kelvin'].filter((k) => cible && cible[k] !== undefined);
  if (sortes.length !== 1) throw new Error('animer : une seule valeur par écriture');
  invalider();
  await envoyer(deX(d), d.id, PRIORITE.animation, () => a.animer(d, cible, ms), DELAI_ANIMATION);
}
// Commande groupee native d'une piece (d0 = un appareil de la piece) ; leve une erreur si l'adaptateur ne sait pas faire.
// V2.3 etape simu-remplace : appareil reel dont l'adaptateur a une commande de piece native (sinon : commande un par un, Home Assistant ; modules/pieces.mjs)
// V2.5 etape appareils-visibles : piece qui contient un appareil masque du meme type : jamais native (l'appareil masque n'est pas touche)
export const pieceNative = (d) => { const x = adaptateurs.find((y) => y.id === (d && d.adapter)); return !!(x && typeof x.a.piece === 'function') && estReel(d) && !pieceMasquee(d); };
export async function piece(d0, type, set, priorite = PRIORITE.manuel) {
  const x = deX(d0), a = x.a;
  if (!a.piece) throw new Error('commande de pièce non gérée');
  invalider();
  await envoyer(x, 'piece:' + d0.room.id, priorite, () => { invalider(); return a.piece(d0.room.id, type, set); });
}
// Adaptateurs qui savent creer une piece (gestionPieces avec creer et deplacer, et pieces() pour relire).
export const gestionsPieces = () => adaptateurs.filter((x) => x.a.gestionPieces && typeof x.a.gestionPieces.creer === 'function' && typeof x.a.gestionPieces.deplacer === 'function' && typeof x.a.pieces === 'function' && !retrait(x))
  .map((x) => ({ id: x.id, m: x.m, g: x.a.gestionPieces, a: x.a,
    // V2.6 etape zones-ha : ecriture sur les pieces par la file du service (jamais renvoyee) ; relu() : equipements relus au prochain affichage (cache court oublie)
    ecrire: (fn) => envoyer(x, 'pieces', PRIORITE.manuel, () => borne(fn, DELAI_FILE)), relu: () => { invalider(); invaliderEquipements(x.id); } }));
// Adaptateurs dont les appareils (hors modele ON/OFF : lave-linge, cameras, familles...) se rangent localement dans les pieces (V1.4) :
// rangement = {nom (origine affichee), appareils() -> [{id, nom, genre}] (depuis son cache, jamais bloquant)}.
export const rangeables = () => adaptateurs.filter((x) => x.a.rangement && typeof x.a.rangement.appareils === 'function' && !retrait(x)).map((x) => ({ id: x.id, m: x.m, r: x.a.rangement })); // V2.3 etape simu-remplace : adaptateur en retrait (Home Assistant) jamais interroge
// Etape ajout-socle (contrat « Ajout d'appareils » de .claude/rules/ajout.md) : adaptateurs qui exportent ajout {nom, identifier, ajouter, retirer, rechercher?, usage?, usages?, parAdresse?, retrait?} (étape zigbee : parAdresse false = famille sans adresse, sans identifier ni ajouter, ajoutée par sa propre fenêtre ; retrait = libellé du bouton de retrait), hors retrait, dans l'ordre de chargement.
export const ajouts = () => adaptateurs.filter((x) => x.a.ajout && typeof x.a.ajout === 'object' && typeof x.a.ajout.retirer === 'function' && (x.a.ajout.parAdresse === false || (typeof x.a.ajout.identifier === 'function' && typeof x.a.ajout.ajouter === 'function')) && !retrait(x)).map((x) => ({ id: x.id, m: x.m, a: x.a.ajout }));
// Pieces de tous les adaptateurs : DELAI ms au plus chacun, comme lister() ; un adaptateur en echec est ignore (journal), l'erreur n'est levee
// que si tous echouent.
export async function pieces() {
  await charger();
  const avec = adaptateurs.filter((x) => typeof x.a.pieces === 'function' && !retrait(x));
  const res = await Promise.allSettled(avec.map((x) => borne(() => x.a.pieces(), DELAI)));
  const liste = [];
  res.forEach((r, i) => {
    if (r.status === 'fulfilled') liste.push(...(Array.isArray(r.value) ? r.value : []));
    else log('adaptateur', avec[i].id, ': pièces illisibles', (r.reason && (r.reason.code || r.reason.name)) || '');
  });
  if (avec.length && res.every((r) => r.status === 'rejected')) throw res[0].reason || new Error('lecture impossible');
  return liste;
}
// Equipements (V2.1, contrat « Capacités », vue Equipements) : chaque adaptateur qui exporte equipements() et n'est pas en retrait, DELAI ms au plus, isolation des pannes
// comme lister() mais pannes rendues a part (jamais d'erreur levee : une liste vide et les pannes). Cache court par adaptateur (CACHE_EQUIP : un appel Home Assistant = /api/states
// + WebSocket), une seule lecture en vol ; la liste brute (codes d'appairage et donnees privees compris) reste en memoire seulement, jamais journalisee.
// Rendu : equipement {id, adapter, origine (nom du hub affiche), hub, idNatif, nom, type, piece, joignable, vu_le, elements, capacites (composees : absorbees puis triees, presentees), codes: [{element, cap, libelle}]
// (capacites secretes : jamais leur valeur), inconnues (nombre)}. Les donnees privees (localisation, coordonnees) restent pour l'ecran seulement.
export const CACHE_EQUIP = 5000;
const cachesEq = new Map();
// Identifiant d'un equipement ou d'une scene du hub : « <adaptateur>:<identifiant natif> ».
const ID_ADAPTE = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
// Adaptateur d'equipements (hors retrait) proprietaire d'un identifiant d'equipement, ou undefined.
const proprietaire = (id) => adaptateurs.find((y) => typeof y.a.equipements === 'function' && !retrait(y) && String(id).startsWith(y.id + ':'));
function equipUn(x, frais) {
  const c = cachesEq.get(x.id) || {};
  cachesEq.set(x.id, c);
  if (!frais && c.liste && Date.now() - c.t < CACHE_EQUIP) return Promise.resolve(c.liste);
  if (c.vol) return c.vol;
  const origine = String((x.a.hub && typeof x.a.hub.nom === 'string' && x.a.hub.nom) || x.m.libelle || x.id).slice(0, 40); // nom affiche (puce de la tuile)
  const p = borne(() => x.a.equipements(), DELAI).then((l) => {
    const r = (Array.isArray(l) ? l : []).filter((e) => e && typeof e === 'object' && typeof e.id === 'string' && ID_ADAPTE.test(e.id) && e.id.startsWith(x.id + ':')).map((e) => ({ ...e, adapter: x.id, origine: origine, ...(x.m.simule === true ? { simule: true } : {}) })).map((e) => renommable(x, e));
    c.liste = r; c.t = Date.now(); noterConso(x, r); return r;
  });
  return enVol(c, p);
}
// V2.5 etape equipement-nom (contrat « Renommer un équipement » de .claude/rules/equipements.md) : renommable garde seulement si l'adaptateur exporte renommerEquipement ;
// nomOrigine (texte, 60 au plus) seulement pour un equipement renommable (nom d'origine du hub, rendu par un nom null).
function renommable(x, e) {
  const { renommable: r, nomOrigine: o, ...reste } = e;
  if (r !== true || typeof x.a.renommerEquipement !== 'function') return reste;
  return { ...reste, renommable: true, ...(typeof o === 'string' && o.trim() ? { nomOrigine: o.trim().slice(0, 60) } : {}) };
}
// Nom d'equipement saisi : texte sans caractere de controle, espaces repliees, 1 a 60 caracteres ; null = nom d'origine. Pur (banc/unitaires/equipement-nom.test.mjs).
export const NOM_MAX = 60;
export function nomEquipement(n) {
  if (n === null) return null;
  if (typeof n !== 'string' || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(n)) throw new HttpError(400, 'Nom invalide.');
  const t = n.replace(/\s+/g, ' ').trim();
  if (!t || [...t].length > NOM_MAX) throw new HttpError(400, 'Nom invalide : 1 à ' + NOM_MAX + ' caractères.');
  return t;
}
// V2.3 : cache court d'un adaptateur oublie (source simulee : action du panneau vue aussitot par la lecture suivante)
export function invaliderEquipements(id) { const c = cachesEq.get(id); if (c) c.t = 0; }
// Capacite presentee au client : rang, widget, type et groupe du referentiel (enveloppe : type et widget de sa nature), libelle et unite par defaut ; absorbees de meme.
function presenter(c) {
  const d = definition(c.cap) || {}, n = ENVELOPPES.includes(c.cap) ? definition(c.nature) || {} : null;
  const o = { ...c, rang: d.rang, widget: d.widget, type: (n || d).type, groupe: groupe(c.cap), libelle: c.libelle || (n && n.libelle) || d.libelle || c.cap };
  if (o.unite === undefined && ((n || d).unite !== undefined)) o.unite = (n || d).unite;
  if (Array.isArray(c.absorbees)) o.absorbees = c.absorbees.map(presenter);
  delete o.secret;
  return o;
}
// Equipement rendu (sans secret) : les capacites secretes ne laissent que {element, cap, libelle} dans codes.
function composerEquipement(e) {
  const caps = Array.isArray(e.capacites) ? e.capacites.filter((c) => c && typeof c === 'object' && typeof c.cap === 'string') : [];
  const codes = caps.filter((c) => c.secret || secrete(c.cap)).filter((c) => typeof c.valeur === 'string' && c.valeur)
    .map((c) => ({ element: String(c.element), cap: c.cap, libelle: c.libelle || (definition(c.cap) || {}).libelle || c.cap }));
  const { capacites, inconnues, ...reste } = e;
  return { ...reste, capacites: composer(sansSecret(caps)).map(presenter), codes, inconnues: Array.isArray(inconnues) ? inconnues.length : 0 };
}
// -> {equipements, pannes: [{adapter, libelle, motif}], repondu: [ids des adaptateurs qui ont repondu]} ; frais : sans le cache court (actualisation demandee).
// V2.5 etape appareils-visibles : equipements masques retires, sauf tous (suivi « Nouveau » et « Absent du hub », fenetre « Appareils visibles »).
export async function equipements(frais, tous = false) {
  await charger();
  const choisis = adaptateurs.filter((x) => typeof x.a.equipements === 'function' && !retrait(x));
  const res = await Promise.allSettled(choisis.map((x) => equipUn(x, frais)));
  const liste = [], pannesEq = [], repondu = [];
  res.forEach((r, i) => {
    const x = choisis[i];
    if (r.status === 'fulfilled') { liste.push(...r.value); repondu.push(x.id); return; }
    pannesEq.push(panne(x, r.reason));
  });
  const vus = new Set();
  const m = tous ? null : masques();
  const equip = liste.filter((e) => !vus.has(e.id) && vus.add(e.id) && !(m && m.equipements.has(e.id))).map(composerEquipement);
  return { equipements: equip, pannes: pannesEq, repondu };
}
// Etape auto-evenements : equipements d'un seul adaptateur (moteur des automatisations : lecture par source, au rythme de son ecoute) -> {equipements, panne: null | {adapter, libelle, motif}} ;
// adaptateur absent, en retrait ou sans equipements : liste vide ; equipements masques retires comme dans equipements().
export const sourcesEquipements = () => adaptateurs.filter((x) => typeof x.a.equipements === 'function' && !retrait(x)).map((x) => x.id);
export async function equipementsDe(id, frais) {
  await charger();
  const x = adaptateurs.find((y) => y.id === id && typeof y.a.equipements === 'function' && !retrait(y));
  if (!x) return { equipements: [], panne: null };
  try {
    const l = await equipUn(x, frais), m = masques();
    return { equipements: l.filter((e) => !(m && m.equipements.has(e.id))).map(composerEquipement), panne: null };
  } catch (e) { return { equipements: [], panne: panne(x, e) }; }
}
// Etape historique-presence (contrat « Historique » de .claude/rules/equipements.md) : contrat facultatif d'un adaptateur : historique(demandes, debut, fin) -> [{element, cap, source: hub | memoire,
// points, tronque?}] (ms ; demandes et points de core/historique.mjs) ; adaptateur sans historique : liste vide. Lecture seule, jamais journalisee.
export async function historiqueDe(id, demandes, debut, fin) {
  await charger();
  const x = proprietaire(id);
  if (!x) return [];
  const nombres = x.a.historiqueNombres === true ? [] : demandes.filter(estConso), autres = demandes.filter((d) => !nombres.includes(d));
  const l = autres.length && typeof x.a.historique === 'function' ? await borne(() => x.a.historique(autres, debut, fin), DELAI) : [];
  return (Array.isArray(l) ? l : []).concat(nombres.map((d) => ({ element: d.element, cap: d.cap, source: 'memoire', points: conso.lire(cleConso(x, d), d.genre, fin) })));
}
// Etape historique-conso (demande du 24/12) : puissance et energie notees a chaque lecture des equipements, en memoire vive seulement, pour les sources qui n'en gardent pas l'historique
// (historiqueNombres absent). entretenirConso (appelee chaque minute par modules/historique.mjs) relit une source qui mesure une consommation si personne ne l'a lue depuis 55 s ;
// source sans mesure : relue toutes les 30 min ; en echec : apres 5 min. Jamais une ecriture, jamais de journal.
const conso = creerMemoireNombres(), suiteConso = new Map(); // id d'adaptateur -> heure de la prochaine lecture
const cleConso = (x, d) => x.id + '|' + d.element + '|' + d.cap + '|' + d.genre;
function noterConso(x, l) {
  if (x.a.historiqueNombres === true) return;
  let n = 0;
  for (const e of l) for (const c of Array.isArray(e.capacites) ? e.capacites : []) {
    const genre = consoDe(c);
    if (!genre || typeof c.element !== 'string') continue;
    n++;
    if (e.joignable !== false && c.disponible !== false) conso.noter(cleConso(x, { element: c.element, cap: c.cap, genre }), c.valeur);
  }
  suiteConso.set(x.id, Date.now() + (n ? 55000 : 30 * 60000));
}
export async function entretenirConso() {
  await charger();
  const l = adaptateurs.filter((x) => typeof x.a.equipements === 'function' && x.a.historiqueNombres !== true && !retrait(x) && Date.now() >= (suiteConso.get(x.id) || 0));
  await Promise.all(l.map((x) => equipUn(x, false).catch(() => { suiteConso.set(x.id, Date.now() + 5 * 60000); })));
}
// Code d'appairage d'un element d'un equipement (route sur demande, ecoute locale seulement) : valeur de la capacite secrete, depuis le cache (ou une lecture) ; null s'il n'y en a pas.
// Jamais journalise ni garde ailleurs que dans le cache de l'adaptateur.
export async function codeAppairage(id, element, cap) {
  await charger();
  const x = proprietaire(id);
  if (!x) return null;
  const e = (await equipUn(x, false)).find((y) => y.id === id);
  const c = e && Array.isArray(e.capacites) ? e.capacites.find((k) => k && (k.secret || secrete(k.cap)) && k.element === element && k.cap === cap) : null;
  return c && typeof c.valeur === 'string' && c.valeur ? { cap: c.cap, element: c.element, libelle: c.libelle || (definition(c.cap) || {}).libelle, valeur: c.valeur } : null;
}
// Scenes du hub (V2.1 etape scenes-hub ; contrat « Scènes du hub ») : adaptateurs qui exportent scenesHub {lister, lancer(id), annuler(id)}, hors retrait.
// scenesHub() -> {scenes: [{id: '<adaptateur>:<id>', adapter, nom, annulable (s), lance_le, fondu? (V2.4 : lancer accepte {transition}), renommable? (V2.5 : renommer(id, nom) exporte)}], pannes} (jamais d'erreur levee) ; actionScene(id, 'lancer' | 'annuler' | 'renommer') : 404 inconnue, borne 10 s.
export async function scenesHub() {
  await charger();
  const choisis = adaptateurs.filter((x) => x.a.scenesHub && typeof x.a.scenesHub.lister === 'function' && !retrait(x));
  const res = await Promise.allSettled(choisis.map((x) => borne(() => x.a.scenesHub.lister(), DELAI)));
  const scenes = [], pannesS = [];
  res.forEach((r, i) => {
    const x = choisis[i];
    if (r.status === 'rejected') { pannesS.push(panne(x, r.reason)); return; }
    for (const s of Array.isArray(r.value) ? r.value : []) {
      const id = s && typeof s.id === 'string' ? x.id + ':' + s.id : '';
      if (!ID_ADAPTE.test(id) || typeof s.nom !== 'string') continue;
      scenes.push({ id, adapter: x.id, nom: s.nom.slice(0, 60), annulable: Number.isFinite(s.annulable) ? Math.max(0, Math.min(600, s.annulable)) : 0, lance_le: typeof s.lance_le === 'string' ? s.lance_le : null, ...(s.fondu === true ? { fondu: true } : {}), ...(typeof x.a.scenesHub.renommer === 'function' ? { renommable: true } : {}) });
    }
  });
  scenes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id));
  return { scenes, pannes: pannesS };
}
// V2.4 etape scenes-ha : options {transition} transmises a lancer(id, options) (scene qui declare fondu) ; lancer et annuler passent par la file du service (priorite manuelle).
export async function actionScene(id, action, options = {}) {
  await charger();
  if (typeof id !== 'string' || !ID_ADAPTE.test(id) || !['lancer', 'annuler', 'renommer'].includes(action)) throw new HttpError(400, 'Scène invalide.');
  const x = adaptateurs.find((y) => y.a.scenesHub && !retrait(y) && id.startsWith(y.id + ':'));
  if (!x || typeof x.a.scenesHub[action] !== 'function') throw new HttpError(404, 'Scène inconnue.');
  const natif = id.slice(x.id.length + 1);
  const l = await borne(() => x.a.scenesHub.lister(), DELAI);
  if (!(Array.isArray(l) ? l : []).some((s) => s && s.id === natif)) throw new HttpError(404, 'Scène inconnue.');
  // V2.5 etape scenes-ha-nom : renommer(natif, nom) (nom : texte ou null, valide par l'adaptateur), par la file du service comme lancer
  if (action === 'renommer') { await envoyer(x, id, PRIORITE.manuel, () => borne(() => x.a.scenesHub.renommer(natif, options.nom === undefined ? '' : options.nom), DELAI)); return; }
  const o = action === 'lancer' && Number.isInteger(options.transition) && options.transition > 0 ? { transition: options.transition } : undefined;
  await envoyer(x, id, options.priorite || PRIORITE.manuel, () => borne(() => (o ? x.a.scenesHub[action](natif, o) : x.a.scenesHub[action](natif)), DELAI)); // priorite : automatisations
}
// V2.6 etape scenes-dans-hub : creer une scene dans le hub (scenesHub.creer(contenu) -> {id | null, ignores: [{nom, libelle}]} ; creable?() synchrone). creationScenes() -> identifiants des
// adaptateurs qui le permettent (hub utilise, hors retrait) ; creerSceneHub({nom, lights, equipements}) (format de scenarios.json) : tous les appareils doivent etre au meme hub
// (400 qui nomme les autres), un seul envoi par la file du service, 20 s au plus -> {id: '<adaptateur>:<id>' | null, ignores}.
const createurs = () => adaptateurs.filter((x) => x.a.scenesHub && typeof x.a.scenesHub.creer === 'function' && !retrait(x) && (typeof x.a.scenesHub.creable !== 'function' || x.a.scenesHub.creable())
  && !(x.a.hub && typeof x.a.hub.utilise === 'function' && !x.a.hub.utilise()));
export async function creationScenes() { await charger(); return createurs().map((x) => x.id); }
export async function creerSceneHub({ nom, lights = [], equipements: lignes = [] }) {
  await charger();
  const par = new Map(lights.length ? (await lister()).map((d) => [d.id, d.adapter]) : []);
  const app = lights.map((l) => ({ nom: l.name, x: par.get(l.id) })).concat(lignes.map((l) => ({ nom: l.nom, x: (proprietaire(l.id) || {}).id })));
  const possibles = createurs().filter((x) => app.some((a) => a.x === x.id)), x = possibles[0];
  if (!x) throw new HttpError(409, createurs().length ? 'Aucun de ces appareils n\'est sur le hub.' : 'Le hub ne permet pas de créer une scène.');
  const hors = [...new Set(app.filter((a) => a.x !== x.id).map((a) => a.nom))];
  if (hors.length) throw new HttpError(400, 'Une scène du hub ne garde que les appareils du hub. À retirer : ' + hors.join(', ') + '.');
  const r = await envoyer(x, 'scene-creation', PRIORITE.manuel, () => borne(() => x.a.scenesHub.creer({ nom, lights, equipements: lignes }), 20000));
  const id = r && typeof r.id === 'string' && ID_ADAPTE.test(x.id + ':' + r.id) ? x.id + ':' + r.id : null;
  return { id, ignores: r && Array.isArray(r.ignores) ? r.ignores : [] };
}
// Ecriture generique (V2.1 etape ecriture-generique ; contrat « Capacités ») : une capacite d'un equipement, validee par son descripteur (valider : ecriture declaree,
// bornes, pas, options), commande sensible : confirm exige ; une commande a la fois par equipement (409 sinon) ; l'adaptateur traduit (ecrire(element, cap, valeur, descripteur) :
// sa liste fermee) ; relu 1 s apres (sans cache), jamais renvoye. -> equipement compose relu, ou null s'il a disparu. Adaptateur sans ecrire : 501.
// V2.2 ha-ouvrants : parametres d'une commande (options : code d'alarme ou de serrure, ton, volume, duree d'une sirene), objet plat de 4 cles au plus, valeurs texte (64 caracteres
// imprimables au plus), nombre fini ou booleen ; transmis tels quels a l'adaptateur (ecrire(element, cap, valeur, descripteur, options) : sa liste fermee les verifie) ; jamais gardes,
// journalises ni renvoyes (le code d'alarme est tape a chaque fois).
const enCours = new Set();
const RELECTURE_MS = 1000;
const OPTION_CLE = /^[a-z_]{1,20}$/, OPTION_TEXTE = /^[\x20-\x7e\u00a0-\uffff]{1,64}$/;
export function optionsCommande(o) {
  if (o === undefined || o === null) return {};
  if (typeof o !== 'object' || Array.isArray(o) || Object.getPrototypeOf(o) !== Object.prototype) throw new HttpError(400, 'Paramètres de commande invalides.');
  const k = Object.keys(o);
  if (k.length > 4) throw new HttpError(400, 'Paramètres de commande invalides.');
  const r = {};
  for (const c of k) {
    const v = o[c];
    if (!OPTION_CLE.test(c) || !((typeof v === 'string' && OPTION_TEXTE.test(v)) || (typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean')) throw new HttpError(400, 'Paramètres de commande invalides.');
    r[c] = v;
  }
  return r;
}
// V2.3 etape droits : admin false (appareil Usage) -> commande sensible ou de securite (reservee de core/capacites.mjs) refusee en 403, avant tout envoi au hub ; absent = admin.
export async function ecrireCapacite(id, element, cap, valeur, confirm, options, admin = true, priorite = PRIORITE.manuel) { // priorite : etape auto-moteur (automatisations)
  const o = optionsCommande(options);
  await charger();
  const x = proprietaire(id);
  if (!x || estMasque(id)) throw new HttpError(404, 'Appareil inconnu.'); // V2.5 etape appareils-visibles : appareil masque, pas commande depuis l'application
  if (typeof x.a.ecrire !== 'function') throw new HttpError(501, 'Commandes pas encore disponibles pour ce hub.');
  const e = (await equipUn(x, false)).find((y) => y.id === id);
  if (!e) throw new HttpError(404, 'Appareil inconnu.');
  const c = (Array.isArray(e.capacites) ? e.capacites : []).find((k) => k && k.element === element && k.cap === cap && !(k.secret || secrete(k.cap)));
  if (!c) throw new HttpError(404, 'Commande inconnue.');
  if (admin === false && reservee(c)) throw new HttpError(403, 'Réservé à un appareil Admin.');
  const v = valider(c, valeur);
  if (sensible(c) && confirm !== true) throw new HttpError(409, 'Confirmation requise.');
  if (enCours.has(id)) throw new HttpError(409, 'Une commande est déjà en cours : attendez sa réponse.');
  enCours.add(id);
  try {
    await envoyer(x, id, priorite, () => borne(() => x.a.ecrire(element, cap, v, c, o), DELAI)); // V2.3 file-commune : file du service
    await sleep(RELECTURE_MS);
    const apres = (await equipUn(x, true)).find((y) => y.id === id);
    return apres ? composerEquipement(apres) : null;
  } finally { enCours.delete(id); }
}
// V2.5 etape equipement-nom : renommer un equipement dans son hub (renommerEquipement(idNatif, nom, equipement brut) de l'adaptateur ; nom valide par nomEquipement, null = nom d'origine,
// seulement si l'equipement en a un) ; equipement masque ou absent 404, adaptateur sans renommage 501, equipement non renommable 409 ; meme nom : rien n'est envoye. Par la file du service
// (priorite manuelle), une commande a la fois par equipement (comme ecrireCapacite) ; listes invalidees (vue Lumieres comprise) puis equipement relu 1 s apres -> equipement compose, ou null.
export async function renommerEquipement(id, nom) {
  const n = nomEquipement(nom);
  await charger();
  const x = proprietaire(id);
  const mq = masques(); // masque par defaut seulement (sans capacite) : renommable, un appareil tout juste ajoute n'est pas encore decrit
  if (!x || (mq && mq.equipements.has(id) && !mq.auto.has(id))) throw new HttpError(404, 'Appareil inconnu.');
  if (typeof x.a.renommerEquipement !== 'function') throw new HttpError(501, 'Ce hub ne permet pas de renommer ses appareils depuis Domowa.');
  // absent du cache : relu une fois (appareil tout juste ajouté par sa famille, ex. appairage Matter ou Zigbee, étape matter-socle)
  const e = (await equipUn(x, false)).find((y) => y.id === id) || (await equipUn(x, true)).find((y) => y.id === id);
  if (!e) throw new HttpError(404, 'Appareil inconnu.');
  if (e.renommable !== true) throw new HttpError(409, 'Cet appareil se renomme dans l\'application de son hub.');
  if (n === null && !e.nomOrigine) throw new HttpError(400, 'Pas de nom d\'origine pour cet appareil.');
  if (n !== null && n === e.nom) return composerEquipement(e);
  if (enCours.has(id)) throw new HttpError(409, 'Une commande est déjà en cours : attendez sa réponse.');
  enCours.add(id);
  try {
    await envoyer(x, id, PRIORITE.manuel, () => borne(() => x.a.renommerEquipement(e.idNatif, n, e), DELAI));
    invalider();
    await sleep(RELECTURE_MS);
    const apres = (await equipUn(x, true)).find((y) => y.id === id);
    return apres ? composerEquipement(apres) : null;
  } finally { enCours.delete(id); }
}
// Scenes (V2.4 etape scenes-modele ; regle « Scènes » de .claude/rules/scenes.md) : lignes d'equipements {id, element, cap, valeur, nom, libelle}, sans marque.
// capturerScene(ids, exclus) : etat actuel (lecture fraiche) des capacites pourScene de chaque equipement, une ligne par element et capacite (la premiere : celle qu'ecrit
// ecrireCapacite), elements de exclus ignores (lampes et prises : lights de la scene), valeur validee comme une ecriture ; -> {lignes, absents}.
export const MAX_LIGNES_SCENE = 100;
// Valeur lisible d'une ligne (editeur de scene ; V2.4 etape scenes-editeur) : ON / OFF, libelle de l'option, nombre et unite, plage, « Couleur » ; 40 caracteres au plus
export function texteScene(c, v) {
  const u = c.unite || (definition(c.cap) || {}).unite || '', su = u ? ' ' + u : '';
  let t;
  if (typeof v === 'boolean') t = v ? 'ON' : 'OFF';
  else if (v && typeof v === 'object' && 'bas' in v) t = v.bas + '–' + v.haut + su;
  else if (v && typeof v === 'object') t = 'Couleur';
  else { const o = Array.isArray(c.options) ? c.options.find((x) => x && x.code === v) : null; t = o && o.libelle ? String(o.libelle) : String(v) + (typeof v === 'number' ? su : ''); }
  return t.slice(0, 40);
}
export async function capturerScene(ids, exclus = new Set()) {
  const { equipements: eq } = await equipements(true);
  const lignes = [], absents = [];
  for (const id of ids) {
    const e = eq.find((y) => y.id === id);
    if (!e) { absents.push(id); continue; }
    const vus = new Set();
    for (const c of e.capacites) { // composees : une capacite absorbee (mesure, ON/OFF tenu par un mode qui a « off ») n'est pas gardee
      const k = c.element + '|' + c.cap;
      if (vus.has(k)) continue;
      vus.add(k);
      if (exclus.has(String(c.element)) || !pourScene(c)) continue;
      let v;
      try { v = valider(c, c.valeur); } catch (err) { continue; }
      lignes.push({ id, element: String(c.element), cap: c.cap, valeur: v, nom: String(e.nom || id).slice(0, 60), libelle: String(c.libelle || '').slice(0, 40), texte: texteScene(c, v) });
    }
  }
  return { lignes, absents };
}
const pareil = (a, b) => (a !== null && typeof a === 'object' ? JSON.stringify(a) === JSON.stringify(b) : a === b);
// jouerScene(lignes) : par equipement (en parallele ; la file du service fait la cadence), phases 1xx, 3xx puis 2xx (equipement relu avant les 2xx si une commande est partie) ;
// chaque ligne revalidee contre le descripteur actuel (pourScene, valider) ; deja a la valeur : rien envoye ; envoyee une fois par la file (priorite manuelle), jamais renvoyee ;
// verification seule 1 s apres (booleen et choix). -> {failed: [{id, name, reason}], requested}. Jamais d'erreur levee.
export async function jouerScene(lignes, priorite = PRIORITE.manuel) { // priorite : etape auto-moteur (scene jouee par une automatisation)
  await charger();
  const failed = [], parEq = new Map(), envoyees = [];
  const echec = (l, reason) => failed.push({ id: l.id, name: l.nom + (l.libelle ? ' · ' + l.libelle : ''), reason });
  for (const l of lignes) { if (!parEq.has(l.id)) parEq.set(l.id, []); const ls = parEq.get(l.id); if (!ls.some((m) => m.element === l.element && m.cap === l.cap)) ls.push(l); }
  const motif = (err) => (err instanceof HttpError ? err.message : err && err.code === 'FILE_OCCUPEE' ? 'commande non envoyée : file occupée' : 'commande non reçue');
  const trouve = (e, l) => (Array.isArray(e.capacites) ? e.capacites : []).find((k) => k && k.element === l.element && k.cap === l.cap && !(k.secret || secrete(k.cap)));
  const mq = masques(); // V2.5 etape appareils-visibles : equipement masque saute (ni commande, ni echec), ses lignes gardees dans la scene
  await Promise.all([...parEq].map(async ([id, ls]) => {
    if (mq && mq.equipements.has(id)) return;
    const x = proprietaire(id);
    if (!x || typeof x.a.ecrire !== 'function') { ls.forEach((l) => echec(l, 'appareil introuvable')); return; }
    let e;
    try { e = (await equipUn(x, true)).find((y) => y.id === id); } catch (err) { ls.forEach((l) => echec(l, 'hub injoignable')); return; }
    if (!e) { ls.forEach((l) => echec(l, 'appareil introuvable')); return; }
    let parti = false;
    for (const p of [0, 1, 2]) {
      const phase = ls.filter((l) => phaseScene(l.cap) === p);
      if (!phase.length) continue;
      if (p === 2 && parti) { try { e = (await equipUn(x, true)).find((y) => y.id === id) || e; } catch (err) { /* lecture manquee : descripteurs d'avant */ } }
      for (const l of phase) {
        const c = trouve(e, l);
        if (!c || !pourScene(c)) { echec(l, 'commande inconnue'); continue; }
        let v;
        try { v = valider(c, l.valeur); } catch (err) { echec(l, motif(err)); continue; }
        if (pareil(c.valeur, v)) continue;
        try { await envoyer(x, id, priorite, () => borne(() => x.a.ecrire(l.element, l.cap, v, c, {}), DELAI)); parti = true; envoyees.push({ x, l, v }); }
        catch (err) { echec(l, motif(err)); }
      }
    }
  }));
  const aVerifier = envoyees.filter((s) => ['booleen', 'choix'].includes((definition(s.l.cap) || {}).type));
  if (aVerifier.length) {
    await sleep(RELECTURE_MS);
    const relus = new Map();
    for (const s of aVerifier) {
      if (!relus.has(s.x.id)) relus.set(s.x.id, equipUn(s.x, true).catch(() => null));
      const l2 = await relus.get(s.x.id);
      const e = l2 && l2.find((y) => y.id === s.l.id), c = e && trouve(e, s.l);
      if (c && !pareil(c.valeur, s.v)) echec(s.l, 'état non confirmé');
    }
  }
  return { failed, requested: [...parEq].reduce((n, [id, ls]) => n + (mq && mq.equipements.has(id) ? 0 : ls.length), 0) };
}
// FIN
