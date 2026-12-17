// @zone homeassistant | Écoute des changements d'état de Home Assistant (étape auto-evenements, règle « Automatisations ») : API WebSocket documentée
// (contributors.home-assistant.io/core/internals/websocket-api, lue le 17/12/2026) : /api/websocket, auth_required -> {type: 'auth', access_token} -> auth_ok, puis
// {id: 1, type: 'subscribe_events', event_type: 'state_changed'} -> {id: 1, type: 'result', success} puis {id: 1, type: 'event', event: {data: {entity_id, old_state, new_state}}}.
// Lecture seule : aucune commande. Seul entity_id est lu, transmis au cœur (rappel du contrat abonner) ; rien du contenu n'est gardé ni journalisé, jamais le jeton ni l'adresse.
// Ouverte après une lecture réussie (suivre, comme DIRIGERA) ; adresse, port ou jeton changé : fermée puis rouverte ; plus de configuration : fermée. Coupure : reprise après 10 s,
// puis 30 s, puis 60 s au plus. Message de plus de 1 Mo ignoré. Sans WebSocket global (Node 20) : pas d'écoute (le moteur relit alors toutes les 10 s).
import crypto from 'node:crypto';
import { log } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';
import { portValide } from './connexion.mjs';

const MAX = 1024 * 1024, REPRISES = [10000, 30000, 60000];
const E = { ws: null, cle: null, cible: null, ouverte: false, echecs: 0, minuteur: null, rappel: null, WS: () => globalThis.WebSocket };
export function abonner(fn) { E.rappel = typeof fn === 'function' ? fn : null; }
export const ecoute = () => E.ouverte;
const cleDe = (t) => t.adresse + ':' + t.port + ':' + crypto.createHash('sha256').update(String(t.jeton)).digest('hex').slice(0, 16);

function fermer() {
  clearTimeout(E.minuteur); E.minuteur = null;
  const ws = E.ws; E.ws = null;
  if (ws) { ws.onclose = null; ws.onerror = null; ws.onmessage = null; try { ws.close(); } catch (e) { /* déjà fermée */ } }
  if (E.ouverte) log('homeassistant : écoute des changements fermée');
  E.ouverte = false;
}
function reprendre() {
  if (!E.cible || E.minuteur) return;
  const d = REPRISES[Math.min(E.echecs, REPRISES.length - 1)];
  E.echecs++;
  E.minuteur = setTimeout(() => { E.minuteur = null; ouvrir(); }, d);
  if (E.minuteur.unref) E.minuteur.unref();
}
function ouvrir() {
  const t = E.cible, WS = E.WS();
  if (!t || typeof WS !== 'function' || E.ws) return;
  let ws, auth = false;
  try { ws = new WS('ws://' + t.adresse + ':' + t.port + '/api/websocket'); } catch (e) { reprendre(); return; }
  E.ws = ws;
  const perdu = () => { if (E.ws !== ws) return; E.ws = null; if (E.ouverte) log('homeassistant : écoute des changements coupée'); E.ouverte = false; reprendre(); };
  ws.onerror = perdu;
  ws.onclose = perdu;
  ws.onmessage = (ev) => {
    const txt = typeof ev.data === 'string' ? ev.data : null;
    if (txt === null || txt.length > MAX) return;
    let m;
    try { m = JSON.parse(txt); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;
    if (!auth) {
      if (m.type === 'auth_required') { ws.send(JSON.stringify({ type: 'auth', access_token: t.jeton })); return; }
      if (m.type === 'auth_ok') { auth = true; ws.send(JSON.stringify({ id: 1, type: 'subscribe_events', event_type: 'state_changed' })); return; }
      perdu(); return; // auth_invalid : reprise plus tard (le jeton peut être remplacé)
    }
    if (m.id === 1 && m.type === 'result') { if (m.success === true) { E.ouverte = true; E.echecs = 0; log('homeassistant : écoute des changements ouverte'); } else perdu(); return; }
    if (m.id === 1 && m.type === 'event') {
      const id = m.event && m.event.data && m.event.data.entity_id;
      if (E.rappel) { try { E.rappel(typeof id === 'string' && id.length <= 255 ? id : undefined); } catch (e) { /* jamais vers le WebSocket */ } }
    }
  };
}
// Après chaque lecture : t = cible() de connexion.mjs (ou null : plus de Home Assistant configuré)
export function suivre(t) {
  if (!t || !privee(t.adresse) || !portValide(t.port) || typeof t.jeton !== 'string' || !t.jeton) { E.cible = null; E.cle = null; E.echecs = 0; fermer(); return; }
  const cle = cleDe(t);
  if (cle === E.cle && (E.ws || E.minuteur)) return;
  if (cle !== E.cle) { fermer(); E.echecs = 0; }
  E.cle = cle; E.cible = t;
  ouvrir();
}
export const arreter = () => suivre(null);
// Essais unitaires seulement
export const _essai = { etat: () => ({ ouverte: E.ouverte, ws: !!E.ws, echecs: E.echecs, minuteur: !!E.minuteur }), WS: (f) => { E.WS = () => f; } };
// FIN
