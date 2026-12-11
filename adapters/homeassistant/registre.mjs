// @zone homeassistant | Registre de Home Assistant par l'API WebSocket (V2.1) : lecture des entites (config/entity_registry/list_for_display, documente), appareils (config/device_registry/list)
// et zones (config/area_registry/list) : ces deux-la absents de la page officielle, lus dans le code de HA (components/config/device_registry.py, area_registry.py, 19/11/2026 : listes sans
// droit d'administration ; champs : helpers/device_registry.py dict_repr, helpers/area_registry.py json_fragment). Documentation de l'API WebSocket (contributors.home-assistant.io,
// core/internals/websocket-api, lue le 19/11/2026) : /api/websocket, auth_required -> {type: 'auth', access_token} -> auth_ok | auth_invalid, puis commandes {id croissant, type} -> {id, type: 'result', success, result}.
// Toujours avec jeton (cible() de connexion.mjs : sans jeton, aucune connexion) ; auth est le premier message envoye. Une connexion a la fois (appels simultanes : meme reponse), delai court
// (6 s), message de 8 Mo au plus, ferme apres les trois reponses. V2.5 etape scenes-ha-nom : deux ecritures seulement, renommer une entite (config/entity_registry/update {entity_id, name},
// lu dans le code de HA components/config/entity_registry.py le 09/12/2026 : require_admin, entite absente du registre -> not_found, name null -> nom d'origine) : renommerEntite ; etape equipement-nom : renommer un appareil (config/device_registry/update) : renommerAppareil. Erreurs : codes HA_* sans message d'origine (jamais le jeton ni l'adresse). WebSocket global (Node 22) ; absent (Node 20) : null.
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
  enCours = (async () => {
    const t = cible();
    if (!privee(t.adresse) || !portValide(t.port)) throw erreurCode('HA_ADRESSE');
    return dialoguer('ws://' + t.adresse + ':' + t.port + '/api/websocket', t.jeton, opts);
  })().finally(() => { enCours = null; });
  return enCours;
}
// V2.5 etape scenes-ha-nom : renommer une entite du registre (nom : texte, ou null = nom d'origine). Refus : not_found -> HA_HORS_REGISTRE (entite sans identifiant unique,
// scene YAML sans id), unauthorized -> HA_ADMIN (jeton d'un utilisateur non administrateur), autre -> HA_REFUS. Jamais le jeton, l'adresse ni le message d'origine dans l'erreur.
export function renommerEntite(entite, nom, opts = {}) {
  if (typeof (opts.WS || globalThis.WebSocket) !== 'function') return Promise.reject(erreurCode('HA_WEBSOCKET'));
  const t = opts.url ? null : cible();
  if (t && (!privee(t.adresse) || !portValide(t.port))) return Promise.reject(erreurCode('HA_ADRESSE'));
  const url = opts.url || 'ws://' + t.adresse + ':' + t.port + '/api/websocket', jeton = opts.url ? opts.jeton : t.jeton;
  const code = (m) => { const k = m && m.error && m.error.code; return k === 'not_found' ? 'HA_HORS_REGISTRE' : k === 'unauthorized' ? 'HA_ADMIN' : 'HA_REFUS'; };
  return seance(url, jeton, [{ id: 1, cle: 'maj', msg: { type: 'config/entity_registry/update', entity_id: entite, name: nom } }], (c, m) => erreurCode(code(m)), opts).then((r) => r.maj);
}
// V2.5 etape equipement-nom : renommer un appareil du registre (config/device_registry/update {device_id, name_by_user} ; nom : texte, ou null = nom d'origine), lu dans le code de HA
// components/config/device_registry.py le 10/12/2026 : require_admin, device_id seul obligatoire, name_by_user texte ou null ; appareil absent -> not_found, appareil composite -> not_allowed.
// Billet developers.home-assistant.io/blog/2026/08/19/device-registry-websocket-api-changes : aussi pour un appareil enfant. Refus : not_found -> HA_APPAREIL_ABSENT, unauthorized -> HA_ADMIN, autre -> HA_REFUS.
export function renommerAppareil(appareil, nom, opts = {}) {
  if (typeof (opts.WS || globalThis.WebSocket) !== 'function') return Promise.reject(erreurCode('HA_WEBSOCKET'));
  const t = opts.url ? null : cible();
  if (t && (!privee(t.adresse) || !portValide(t.port))) return Promise.reject(erreurCode('HA_ADRESSE'));
  const url = opts.url || 'ws://' + t.adresse + ':' + t.port + '/api/websocket', jeton = opts.url ? opts.jeton : t.jeton;
  const code = (m) => { const k = m && m.error && m.error.code; return k === 'not_found' ? 'HA_APPAREIL_ABSENT' : k === 'unauthorized' ? 'HA_ADMIN' : 'HA_REFUS'; };
  return seance(url, jeton, [{ id: 1, cle: 'maj', msg: { type: 'config/device_registry/update', device_id: appareil, name_by_user: nom } }], (c, m) => erreurCode(code(m)), opts).then((r) => r.maj);
}
// FIN
