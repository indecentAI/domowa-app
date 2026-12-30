// @zone homeassistant | Registre de Home Assistant par l'API WebSocket (V2.1) : lecture des entites (config/entity_registry/list_for_display, documente), appareils (config/device_registry/list)
// et zones (config/area_registry/list) : ces deux-la absents de la page officielle, lus dans le code de HA (components/config/device_registry.py, area_registry.py, 19/11/2026 : listes sans
// droit d'administration ; champs : helpers/device_registry.py dict_repr, helpers/area_registry.py json_fragment). Documentation de l'API WebSocket (contributors.home-assistant.io,
// core/internals/websocket-api, lue le 19/11/2026) : /api/websocket, auth_required -> {type: 'auth', access_token} -> auth_ok | auth_invalid, puis commandes {id croissant, type} -> {id, type: 'result', success, result}.
// Toujours avec jeton (cible() de connexion.mjs : sans jeton, aucune connexion) ; auth est le premier message envoye. Une connexion a la fois (appels simultanes : meme reponse), delai court
// (6 s), message de 8 Mo au plus, ferme apres les trois reponses. Ecritures (ecrireRegistre, liste fermee) : V2.5 etape scenes-ha-nom, renommer une entite (config/entity_registry/update {entity_id, name},
// lu dans le code de HA components/config/entity_registry.py le 09/12/2026 : require_admin, entite absente du registre -> not_found, name null -> nom d'origine) : renommerEntite ; etape equipement-nom : renommer un appareil (config/device_registry/update) : renommerAppareil ; V2.6 etape ranger-hub : zone d'un appareil ou d'une entite : changerZone ; etape zones-ha : creer, modifier et supprimer une zone. Erreurs : codes HA_* sans message d'origine (jamais le jeton ni l'adresse). WebSocket global (Node 22) ; absent (Node 20) : null.
import { cible, portValide, erreurCode } from './connexion.mjs';
import { privee } from '../../core/reseau.mjs';

const COMMANDES = Object.freeze({ 1: ['entites', 'config/entity_registry/list_for_display'], 2: ['appareils', 'config/device_registry/list'], 3: ['zones', 'config/area_registry/list'] });
const MAX = 8 * 1024 * 1024; // en caracteres (taille du texte recu), environ 8 Mo

// Export garde pour les essais unitaires (point d'essai du WebSocket, banc/unitaires/homeassistant.test.mjs).
// Dialogue avec un serveur WebSocket de Home Assistant (url ws://adresse:port/api/websocket) -> {entites, appareils, zones} (null pour une commande refusee ; entites refusees : HA_REFUS).
export function dialoguer(url, jeton, opts = {}) {
  return seance(url, jeton, Object.entries(COMMANDES).map(([id, [cle, type]]) => ({ id: Number(id), cle, msg: { type } })), (c, m) => (c.cle === 'entites' ? erreurCode('HA_REFUS') : null), opts);
}
// Seance WebSocket : auth, puis les commandes [{id, cle, msg}] ; -> {cle: result} ; refus d'une commande : refus(c, m) -> erreur (rejet) ou null (resultat null)
function seance(url, jeton, commandes, refus, { delai = 6000, WS = globalThis.WebSocket } = {}) {
  return new Promise((resolve, reject) => {
    if (typeof jeton !== 'string' || !jeton) { reject(erreurCode('HA_JETON_ABSENT')); return; }
    if (typeof WS !== 'function') { reject(erreurCode('HA_WEBSOCKET')); return; }
    let ws = null, fini = false, auth = false;
    const res = {}, parId = new Map(commandes.map((c) => [c.id, c]));
    const fin = (e, v) => {
      if (fini) return; fini = true; clearTimeout(minuteur);
      try { if (ws) ws.close(); } catch (x) { /* deja fermee */ }
      if (e) reject(e); else resolve(v);
    };
    const minuteur = setTimeout(() => fin(erreurCode('HA_DELAI')), delai);
    try { ws = new WS(url); } catch (e) { fin(erreurCode('HA_RESEAU')); return; }
    ws.onerror = () => fin(erreurCode('HA_RESEAU'));
    ws.onclose = () => fin(erreurCode('HA_RESEAU'));
    ws.onmessage = (ev) => {
      const t = typeof ev.data === 'string' ? ev.data : null;
      if (t === null) { fin(erreurCode('HA_REPONSE')); return; }
      if (t.length > MAX) { fin(erreurCode('HA_TROP')); return; }
      let m;
      try { m = JSON.parse(t); } catch (e) { fin(erreurCode('HA_REPONSE')); return; }
      if (!m || typeof m !== 'object') { fin(erreurCode('HA_REPONSE')); return; }
      if (!auth) {
        if (m.type === 'auth_required') { ws.send(JSON.stringify({ type: 'auth', access_token: jeton })); return; }
        if (m.type === 'auth_ok') { auth = true; for (const c of commandes) ws.send(JSON.stringify({ id: c.id, ...c.msg })); return; }
        fin(erreurCode(m.type === 'auth_invalid' ? 'HA_JETON' : 'HA_REPONSE')); return;
      }
      const c = m.type === 'result' && parId.get(m.id);
      if (!c) return;
      if (m.success !== true) { const e = refus(c, m); if (e) { fin(e); return; } }
      res[c.cle] = m.success === true ? m.result : null;
      if (Object.keys(res).length === commandes.length) fin(null, res);
    };
  });
}

// Registre du Home Assistant configure ; null sans WebSocket global (Node 20 : repli sans registre). Erreur (code HA_*) sinon : l'appelant se replie sans registre.
let enCours = null;
export function lireRegistre(opts = {}) {
  if (typeof (opts.WS || globalThis.WebSocket) !== 'function') return Promise.resolve(null);
  if (enCours) return enCours;
  const p = (async () => {
    const t = cible();
    if (!privee(t.adresse) || !portValide(t.port)) throw erreurCode('HA_ADRESSE');
    return dialoguer('ws://' + t.adresse + ':' + t.port + '/api/websocket', t.jeton, opts);
  })().finally(() => { if (enCours === p) enCours = null; });
  enCours = p;
  return p;
}
// Adresse et jeton d'une seance (opts.url et opts.jeton : essais unitaires)
function adresse(opts) {
  if (typeof (opts.WS || globalThis.WebSocket) !== 'function') throw erreurCode('HA_WEBSOCKET');
  if (opts.url) return { url: opts.url, jeton: opts.jeton };
  const t = cible();
  if (!privee(t.adresse) || !portValide(t.port)) throw erreurCode('HA_ADRESSE');
  return { url: 'ws://' + t.adresse + ':' + t.port + '/api/websocket', jeton: t.jeton };
}
// Une ecriture du registre : une seance, un message, jamais renvoye. codes : code d'erreur de Home Assistant -> code HA_* (unauthorized : HA_ADMIN, jeton d'un utilisateur non administrateur ;
// autre : HA_REFUS). Jamais le jeton, l'adresse ni le message d'origine dans l'erreur.
async function ecrireRegistre(msg, codes, opts) {
  const { url, jeton } = adresse(opts);
  const code = (m) => { const k = m && m.error && m.error.code; return k === 'unauthorized' ? 'HA_ADMIN' : typeof k === 'string' && Object.hasOwn(codes, k) ? codes[k] : 'HA_REFUS'; };
  return seance(url, jeton, [{ id: 1, cle: 'maj', msg }], (c, m) => erreurCode(code(m)), opts).then((r) => r.maj).finally(() => { enCours = null; }); // une lecture partie avant l'ecriture n'est plus partagee
}
// V2.5 etape scenes-ha-nom : renommer une entite du registre (nom : texte, ou null = nom d'origine). not_found -> HA_HORS_REGISTRE (entite sans identifiant unique, scene YAML sans id).
export function renommerEntite(entite, nom, opts = {}) {
  return ecrireRegistre({ type: 'config/entity_registry/update', entity_id: entite, name: nom }, { not_found: 'HA_HORS_REGISTRE' }, opts);
}
// V2.5 etape equipement-nom : renommer un appareil du registre (config/device_registry/update {device_id, name_by_user} ; nom : texte, ou null = nom d'origine), lu dans le code de HA
// components/config/device_registry.py le 10/12/2026 : require_admin, device_id seul obligatoire, name_by_user texte ou null ; appareil absent -> not_found, appareil composite -> not_allowed.
// Billet developers.home-assistant.io/blog/2026/08/19/device-registry-websocket-api-changes : aussi pour un appareil enfant.
export function renommerAppareil(appareil, nom, opts = {}) {
  return ecrireRegistre({ type: 'config/device_registry/update', device_id: appareil, name_by_user: nom }, { not_found: 'HA_APPAREIL_ABSENT' }, opts);
}
// Etape type-hub (types.mjs) : entree complete d'une entite (config/entity_registry/get_entries {entity_ids} -> {entite: entree | null}, lecture) et sa classe (config/entity_registry/update
// {entity_id, device_class} : texte ou null = classe d'origine ; require_admin), lu dans le code de HA components/config/entity_registry.py le 24/12/2026.
export async function lireEntite(entite, opts = {}) {
  const r = await ecrireRegistre({ type: 'config/entity_registry/get_entries', entity_ids: [entite] }, {}, opts);
  return (r && typeof r === 'object' && Object.hasOwn(r, entite) && r[entite]) || null;
}
export function changerClasse(entite, classe, opts = {}) {
  return ecrireRegistre({ type: 'config/entity_registry/update', entity_id: entite, device_class: classe }, { not_found: 'HA_ENTITE' }, opts);
}
// V2.6 etapes ranger-hub et zones-ha (demandes du 23/12/2026) : zone d'un appareil (config/device_registry/update {device_id, area_id}) ou d'une entite sans appareil (config/entity_registry/update
// {entity_id, area_id}), lu dans le code de HA components/config/device_registry.py et entity_registry.py le 23/12/2026 : require_admin, area_id texte ou null (null : sans zone) ; appareil composite ->
// not_allowed, zone inconnue d'un appareil -> invalid_info, entite sans identifiant unique -> not_found. Les zones propres donnees a la main a une entite d'un appareil ne sont pas touchees (comme
// la page de l'appareil dans Home Assistant).
export function changerZone({ appareil, entite }, zone, opts = {}) {
  return appareil ? ecrireRegistre({ type: 'config/device_registry/update', device_id: appareil, area_id: zone }, { not_found: 'HA_APPAREIL_ABSENT', not_allowed: 'HA_ZONE', invalid_info: 'HA_ZONE' }, opts)
    : ecrireRegistre({ type: 'config/entity_registry/update', entity_id: entite, area_id: zone }, { not_found: 'HA_ZONE_ENTITE' }, opts);
}
// V2.6 etape zones-ha : zones elles-memes, lu dans le code de HA components/config/area_registry.py et helpers/area_registry.py le 23/12/2026 (absentes de la page officielle) : require_admin ;
// create {name, icon} -> la zone (area_id tire du nom, jamais change par un renommage), nom deja pris -> invalid_info ; update {area_id, name?, icon?} ; delete {area_id} : Home Assistant retire
// lui-meme la zone de ses appareils et entites (aucun appareil supprime), zone absente -> invalid_info.
export const creerZone = (nom, icone, opts = {}) => ecrireRegistre({ type: 'config/area_registry/create', name: nom, ...(icone ? { icon: icone } : {}) }, { invalid_info: 'HA_ZONE_NOM' }, opts);
export const modifierZone = (zone, { nom, icone }, opts = {}) => ecrireRegistre({ type: 'config/area_registry/update', area_id: zone, name: nom, ...(icone ? { icon: icone } : {}) }, { invalid_info: 'HA_ZONE_NOM' }, opts);
export const supprimerZone = (zone, opts = {}) => ecrireRegistre({ type: 'config/area_registry/delete', area_id: zone }, { invalid_info: 'HA_ZONE_ABSENTE' }, opts);
// Configuration des automatisations et des scripts (automation/config et script/config {entity_id} -> {config}, code de HA components/automation/__init__.py et script/__init__.py lu le 23/12/2026 :
// require_admin, lecture seule) : une seance pour toutes ; -> [{entite, config (null : refusee ou illisible)}] ; jamais gardee ni journalisee.
export async function lireConfigs(entites, opts = {}) {
  if (!entites.length) return [];
  const { url, jeton } = adresse(opts);
  const r = await seance(url, jeton, entites.map((e, i) => ({ id: i + 1, cle: e, msg: { type: e.split('.')[0] + '/config', entity_id: e } })), () => null, { delai: 10000, ...opts });
  return entites.map((e) => ({ entite: e, config: (r[e] && r[e].config) || null }));
}
// Statistiques longues d'un capteur (ecran Historique), lu dans le code de HA components/recorder/websocket_api.py (2026.12.0) le 30/12/2026 : recorder/get_statistics_metadata {statistic_ids} et
// recorder/statistics_during_period {start_time, end_time, statistic_ids, period, types} : lectures, sans droit d'administration. demandes : [{cle, debut, fin, periode: 5minute | hour | day}] (ms)
// -> {meta: objet | null, <cle>: [{start, end, mean, min, max, change}]} ; commande refusee : serie vide.
export async function lireStatistiques(entite, demandes, opts = {}) {
  const { url, jeton } = adresse(opts), iso = (t) => new Date(t).toISOString();
  const r = await seance(url, jeton, [{ id: 1, cle: 'meta', msg: { type: 'recorder/get_statistics_metadata', statistic_ids: [entite] } },
    ...demandes.map((d, i) => ({ id: i + 2, cle: d.cle, msg: { type: 'recorder/statistics_during_period', start_time: iso(d.debut), end_time: iso(d.fin), statistic_ids: [entite], period: d.periode, types: ['mean', 'min', 'max', 'change'] } }))], () => null, { delai: 8000, ...opts });
  const meta = (Array.isArray(r.meta) ? r.meta : []).find((m) => m && m.statistic_id === entite) || null, s = { meta };
  for (const d of demandes) s[d.cle] = r[d.cle] && typeof r[d.cle] === 'object' && Object.hasOwn(r[d.cle], entite) && Array.isArray(r[d.cle][entite]) ? r[d.cle][entite] : [];
  return s;
}
// FIN
