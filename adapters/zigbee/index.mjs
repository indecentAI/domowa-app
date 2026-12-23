// @zone zigbee | Adaptateur Zigbee (règle « Zigbee » de .claude/rules/ajout.md) : Zigbee2MQTT et son courtier MQTT tournent sur cet appareil (127.0.0.1:1883, sujet de base
// zigbee2mqtt), le coordinateur Zigbee est un module réseau ; Domowa est un client MQTT local (mqtt.mjs), abonné à zigbee2mqtt/#. Documentation suivie : zigbee2mqtt.io « MQTT topics and
// messages » et « Exposes » : bridge/devices (liste retenue), bridge/state, bridge/info (permit_join_end), bridge/event (device_interview), <nom>/availability, <nom> (état JSON) ;
// écritures : <nom>/set {propriété: valeur}, <nom>/get (état relu à la connexion), bridge/request/permit_join {time}, bridge/request/device/remove {id}. Inactif (zigbee.json) : aucune
// connexion, aucun appareil, aucune panne. Actif : courtier injoignable ou pont hors ligne = panne de la source (bandeau). Tous les appareils du réseau Zigbee2MQTT sont servis (sauf
// coordinateur, désactivés, interview en cours) ; nom et usages locaux (zigbee.json) ; retrait = retrait du réseau Zigbee (deux appuis côté client). Contrat « Ajout d'appareils » :
// famille sans adresse (pas d'identifier ni d'ajouter : appairage par la fenêtre Zigbee, routes propres /api/zigbee).
import { HttpError } from '../../core/http.mjs';
import { log, borne, nouvelId } from '../../core/outils.mjs';
import { creerMemoire, demandes as aSuivre } from '../../core/historique.mjs';
import { salle } from '../../modules/pieces-registre.mjs';
import { Client } from './mqtt.mjs';
import { decrire, messageSet, versModele, versEquipement, elementDe, elementId, groupes, usageDe, USAGES } from './modele.mjs';
import { lire, modifier, MAX_APPAREILS } from './registre.mjs';

export const PORT = 1883;
export const BASE = 'zigbee2mqtt';
const NOUVEAUX_MS = 15 * 60000;
const maintenant = () => new Date().toISOString();

// État en mémoire (perdu au redémarrage : relu sur le courtier)
// Etape auto-evenements (contrat abonner du coeur) : rappel a chaque etat ou disponibilite publie par Zigbee2MQTT (rien du contenu)
let rappel = null;
export function abonner(fn) { rappel = typeof fn === 'function' ? fn : null; }
export const ecoute = () => !!(M.client && M.client.connecte);
const signaler = () => { if (rappel) rappel(); };
const M = { client: null, devices: null, etats: new Map(), dispo: new Map(), vus: new Map(), pont: null, finAppairage: null, nouveaux: new Map(), attentes: new Set() };
// Port du courtier : variable DOMOWA_MQTT_PORT (banc), sinon 1883
const port = () => { const p = Number(process.env.DOMOWA_MQTT_PORT); return Number.isInteger(p) && p >= 1024 && p <= 65535 ? p : PORT; };

function surMessage(sujet, charge) {
  if (!sujet.startsWith(BASE + '/')) return;
  const s = sujet.slice(BASE.length + 1);
  let j = null;
  try { j = JSON.parse(charge); } catch (e) { j = charge; }
  if (s === 'bridge/devices') { if (Array.isArray(j)) { M.devices = j; noter(j); relireEtats(j); } return; }
  if (s === 'bridge/state') { M.pont = (j && typeof j === 'object' ? j.state : j) === 'online'; return; }
  if (s === 'bridge/info') { if (j && typeof j === 'object') M.finAppairage = j.permit_join === true && Number.isFinite(j.permit_join_end) ? j.permit_join_end : null; return; }
  if (s === 'bridge/event') {
    const d = j && j.data;
    if (j && j.type === 'device_interview' && d && d.status === 'successful' && typeof d.ieee_address === 'string') { M.nouveaux.set(d.ieee_address, Date.now()); log('zigbee : nouvel appareil appairé'); }
    return;
  }
  if (s.startsWith('bridge/response/')) { for (const a of M.attentes) a(s.slice(16), j); return; }
  if (s.startsWith('bridge/')) return;
  if (s.endsWith('/availability')) { const v = j && typeof j === 'object' ? j.state : j; M.dispo.set(s.slice(0, -13), v === 'online' ? true : v === 'offline' ? false : null); signaler(); return; }
  if (j && typeof j === 'object' && !Array.isArray(j) && !/\/(set|get)$/.test(s)) { M.etats.set(s, { ...(M.etats.get(s) || {}), ...j }); M.vus.set(s, maintenant()); suivrePassages(s); signaler(); }
}
// Etape historique-presence (contrat « Historique ») : changements des capteurs de presence des 24 dernieres heures, en memoire vive seulement (Zigbee2MQTT n'en garde pas)
const passages = creerMemoire();
const DETECTE = (d) => !!(d.definition && Array.isArray(d.definition.exposes) && d.definition.exposes.some((x) => x && (x.name === 'occupancy' || x.name === 'presence')));
function suivrePassages(nom) {
  const dev = servis(M.devices).find((d) => d.friendly_name === nom);
  if (!dev || !DETECTE(dev)) return;
  const app = lire().appareils.find((a) => a.ieee === dev.ieee_address);
  if (!app) return;
  const { capacites } = decrire(app, dev, M.etats.get(nom), true);
  for (const d of aSuivre(capacites)) passages.noter(d.element + '|' + d.cap, capacites.find((c) => c.element === d.element && c.cap === d.cap).valeur);
}
export async function historique(l, debut, fin) {
  return l.map((d) => ({ element: d.element, cap: d.cap, source: 'memoire', ...passages.lire(d.element + '|' + d.cap, debut, fin) }));
}
// Appareils servis de bridge/devices (hors coordinateur, désactivés, interview en cours) ; rid tiré et noté à la première vue
const servis = (l) => (Array.isArray(l) ? l : []).filter((d) => d && d.type !== 'Coordinator' && d.disabled !== true && typeof d.ieee_address === 'string' && typeof d.friendly_name === 'string' && (d.interview_completed === true || d.interview_state === 'SUCCESSFUL'));
function noter(l) {
  const reg = lire();
  if (!reg.lisible) return;
  const connus = new Set(reg.appareils.map((a) => a.ieee));
  const nv = servis(l).map((d) => d.ieee_address).filter((x) => /^0x[0-9a-f]{16}$/.test(x) && !connus.has(x));
  if (!nv.length || reg.appareils.length >= MAX_APPAREILS) return;
  try {
    modifier((r) => ({ ...r, appareils: r.appareils.concat(nv.map((ieee) => ({ rid: nouvelId().replace(/[^a-z0-9]/g, '').slice(0, 20), ieee, usages: {} }))) }));
    log('zigbee :', nv.length, 'appareil(s) noté(s)');
  } catch (e) { log('zigbee : registre non écrit'); }
}
// État relu à la connexion (les états publiés ne sont pas retenus) : <nom>/get des propriétés lisibles à la demande (access bit 4) des groupes principaux
function relireEtats(l) {
  for (const d of servis(l)) {
    if (M.etats.has(d.friendly_name)) continue;
    const get = {};
    for (const g of groupes(d.definition).specs) for (const f of g.e.features || []) if (f && f.property && (f.access & 4) === 4 && ['state', 'brightness', 'color', 'color_temp', 'position', 'system_mode', 'occupied_heating_setpoint', 'current_heating_setpoint'].includes(f.name)) get[f.property] = '';
    if (Object.keys(get).length) try { M.client.publier(BASE + '/' + d.friendly_name + '/get', get); } catch (e) { return; }
  }
}
function demarrer() {
  if (M.client) return;
  M.client = new Client({ port: port(), id: 'domowa-' + process.pid, sujets: [BASE + '/#'] });
  M.client.on('message', surMessage);
  M.client.on('connecte', () => { log('zigbee : courtier MQTT local joint'); if (M.devices) relireEtats(M.devices); });
  M.client.on('deconnecte', (code) => log('zigbee : courtier MQTT local injoignable (' + code + ')'));
  M.client.demarrer();
}
function arreter() { if (M.client) M.client.arreter(); M.client = null; M.devices = null; M.pont = null; M.finAppairage = null; M.etats.clear(); M.dispo.clear(); M.nouveaux.clear(); passages.vider(); }
if (lire().actif) demarrer();

// -> {appareils: [{app, dev}]} ; actif et prêt seulement, sinon lève (panne) ou rend vide (inactif)
function etat() {
  const reg = lire();
  if (!reg.actif) return { inactif: true, liste: [] };
  demarrer();
  if (!M.client.connecte) throw Object.assign(new Error('zigbee'), { code: 'ZB_COURTIER' });
  if (M.pont === false) throw Object.assign(new Error('zigbee'), { code: 'ZB_PONT' });
  const par = new Map(reg.appareils.map((a) => [a.ieee, a]));
  return { liste: servis(M.devices).filter((d) => par.has(d.ieee_address)).map((dev) => ({ app: appDe(par.get(dev.ieee_address), dev), dev })) };
}
// Nom local, sinon nom Zigbee2MQTT s'il n'est pas l'adresse IEEE, sinon description du modèle
function appDe(a, dev) {
  const fn = /^0x[0-9a-f]{16}$/i.test(dev.friendly_name) ? null : dev.friendly_name.slice(0, 60);
  const def = dev.definition || {};
  return { ...a, nom: a.nom || fn || (typeof def.description === 'string' ? def.description.slice(0, 60) : null) || 'Appareil Zigbee' };
}
const joignable = (dev) => { const v = M.dispo.get(dev.friendly_name); return v === undefined ? null : v; };

export async function lister() {
  const { liste } = etat(), s = salle(), res = [];
  for (const { app, dev } of liste) for (const g of groupes(dev.definition).specs) {
    const d = versModele(app, dev, M.etats.get(dev.friendly_name) || null, joignable(dev), g.n, s(elementId(app.rid, g.n)));
    if (d) res.push(d);
  }
  return res;
}
const trouver = (id) => { const e = elementDe(id); const x = e && etat().liste.find((y) => y.app.rid === e.rid); if (!x) throw new HttpError(404, 'Appareil inconnu.'); return { ...x, n: e.n }; };
export async function relire(d) {
  const x = trouver(d && d.id);
  return versModele(x.app, x.dev, M.etats.get(x.dev.friendly_name) || null, joignable(x.dev), x.n, salle()(d.id));
}
export async function equipements() {
  const { liste } = etat(), s = salle();
  return liste.map(({ app, dev }) => { const g0 = groupes(dev.definition).specs[0]; return versEquipement(app, dev, M.etats.get(dev.friendly_name) || null, joignable(dev), s(elementId(app.rid, g0 ? g0.n : 0)), M.vus.get(dev.friendly_name) || null); });
}
function publierSet(dev, msg) {
  try { M.client.publier(BASE + '/' + dev.friendly_name + '/set', msg); } catch (e) { throw new HttpError(503, 'Zigbee2MQTT injoignable : commande non envoyée.'); }
}
// Réglage commun (set) -> un message /set (ON / OFF, luminosité, couleur ou blanc), jamais renvoyé
export async function appliquer(d, set) {
  if (!set || typeof set !== 'object') return;
  const x = trouver(d.id), plan = decrire(x.app, x.dev, M.etats.get(x.dev.friendly_name) || null, joignable(x.dev)).plan, n = x.n;
  const msg = {}, ajoute = (cap, v) => { const m = messageSet(plan.get(n + ':' + cap), v); if (m) Object.assign(msg, m); };
  if (typeof set.on === 'boolean') ajoute('onoff', set.on);
  if (set.on !== false) {
    if (Number.isFinite(set.level)) ajoute('luminosite', set.level);
    if (set.mode !== 'temperature' && Number.isFinite(set.hue) && Number.isFinite(set.sat)) ajoute('couleur', { hue: set.hue, sat: set.sat });
    if (set.mode !== 'color' && Number.isFinite(set.kelvin)) ajoute('temperature_couleur', set.kelvin);
  }
  if (Object.keys(msg).length) publierSet(x.dev, msg);
}
export async function ecrire(element, cap, valeur) {
  const x = trouver(element), plan = decrire(x.app, x.dev, M.etats.get(x.dev.friendly_name) || null, joignable(x.dev)).plan;
  const msg = messageSet(plan.get(x.n + ':' + cap), valeur);
  if (!msg) throw new HttpError(400, 'Commande non prise en charge.');
  publierSet(x.dev, msg);
}
export async function renommerEquipement(rid, nom) {
  if (!lire().appareils.some((a) => a.rid === rid)) throw new HttpError(404, 'Appareil inconnu.');
  modifier((r) => ({ ...r, appareils: r.appareils.map((a) => { if (a.rid !== rid) return a; const b = { ...a }; if (nom === null) delete b.nom; else b.nom = nom; return b; }) }));
}
export const rangement = {
  nom: 'Zigbee',
  appareils: async () => {
    let l; try { l = etat().liste; } catch (e) { return []; }
    return l.flatMap(({ app, dev }) => { const sp = groupes(dev.definition).specs; return (sp.length ? sp : [{ n: 0 }]).map((g) => ({ id: elementId(app.rid, g.n), nom: sp.length > 1 ? app.nom + ' · ' + ((app.noms && app.noms[g.n]) || g.ep || 'Sortie ' + (g.n + 1)) : app.nom, genre: 'Zigbee' })); });
  },
};

// Sorties ON / OFF (usage à choisir) d'un appareil
const sortiesDe = (app, dev) => groupes(dev.definition).specs.filter((g) => g.type === 'light' || g.type === 'switch').map((g, i, t) => ({ element: elementId(app.rid, g.n), nom: t.length > 1 ? (app.noms && app.noms[g.n]) || g.ep || 'Sortie ' + (g.n + 1) : app.nom, usage: usageDe(app, g) }));
// Attente d'une réponse bridge/response/<sujet> (8 s au plus)
function demander(sujet, corps, ms = 8000) {
  return new Promise((ok, ko) => {
    const t = setTimeout(() => { M.attentes.delete(a); ko(new HttpError(504, 'Zigbee2MQTT ne répond pas.')); }, ms);
    const a = (s, j) => { if (s !== sujet) return; clearTimeout(t); M.attentes.delete(a); ok(j && typeof j === 'object' ? j : {}); };
    M.attentes.add(a);
    try { M.client.publier(BASE + '/bridge/request/' + sujet, corps); } catch (e) { clearTimeout(t); M.attentes.delete(a); ko(new HttpError(503, 'Zigbee2MQTT injoignable.')); }
  });
}
export const ajout = {
  nom: 'Zigbee',
  parAdresse: false,
  retrait: 'Retirer du réseau Zigbee',
  async usage(rid, element, usage) {
    const e = elementDe(element);
    if (!e || e.rid !== rid || !USAGES.includes(usage)) throw new HttpError(400, 'Usage invalide.');
    const x = etat().liste.find((y) => y.app.rid === rid);
    if (!x || !sortiesDe(x.app, x.dev).some((s) => s.element === element)) throw new HttpError(404, 'Appareil inconnu.');
    modifier((r) => ({ ...r, appareils: r.appareils.map((a) => (a.rid === rid ? { ...a, usages: { ...a.usages, [e.n]: usage } } : a)) }));
  },
  usages: (rid) => { let l; try { l = etat().liste; } catch (e) { return null; } const x = l.find((y) => y.app.rid === rid); return x ? sortiesDe(x.app, x.dev).map((s) => ({ element: s.element, usage: s.usage })) : null; },
  // Retrait du réseau Zigbee (Zigbee2MQTT bridge/request/device/remove), puis du registre local
  async retirer(rid) {
    const x = etat().liste.find((y) => y.app.rid === rid);
    if (!x) throw new HttpError(404, 'Appareil inconnu.');
    const r = await demander('device/remove', { id: x.dev.friendly_name });
    if (r.status !== 'ok') throw new HttpError(422, 'Zigbee2MQTT n\'a pas retiré l\'appareil : il doit être sous tension et joignable.');
    modifier((g) => ({ ...g, appareils: g.appareils.filter((a) => a.rid !== rid) }));
    M.etats.delete(x.dev.friendly_name); M.nouveaux.delete(x.dev.ieee_address);
    log('zigbee : appareil retiré du réseau', rid);
  },
};

// -> état pour la fenêtre Zigbee : {actif, lisible, etat: inactif | connexion | injoignable | pont | pret, appareils, appairage_fin, nouveaux: [{equipement, nom, modele, sorties}], time}
function resume() {
  const reg = lire(), base = { actif: reg.actif, lisible: reg.lisible, time: maintenant() };
  if (!reg.actif) return { ...base, etat: 'inactif', appareils: 0, appairage_fin: null, nouveaux: [] };
  demarrer();
  const c = M.client;
  const e = c.connecte ? (M.pont === false ? 'pont' : M.devices ? 'pret' : 'connexion') : c.code ? 'injoignable' : 'connexion';
  let liste = [];
  try { liste = etat().liste; } catch (x) { liste = []; }
  const lim = Date.now() - NOUVEAUX_MS;
  for (const [k, t] of M.nouveaux) if (t < lim) M.nouveaux.delete(k);
  const nouveaux = liste.filter((x) => M.nouveaux.has(x.dev.ieee_address)).slice(0, 10).map(({ app, dev }) => ({
    equipement: 'zigbee:' + app.rid, nom: app.nom, modele: dev.definition && typeof dev.definition.vendor === 'string' ? (dev.definition.vendor + ' ' + (dev.definition.model || '')).trim().slice(0, 60) : 'Non reconnu par Zigbee2MQTT', sorties: sortiesDe(app, dev),
  }));
  const fin = M.finAppairage && M.finAppairage > Date.now() ? new Date(M.finAppairage).toISOString() : null;
  return { ...base, etat: e, appareils: liste.length, appairage_fin: fin, nouveaux };
}
export const routes = [
  // -> resume()
  ['GET', '/api/zigbee', async () => resume(), { droit: 'admin' }],
  // {actif: booléen} -> resume() ; Zigbee activé ou désactivé (connexion au courtier local ouverte ou fermée ; registre gardé)
  ['POST', '/api/zigbee/reglage', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Réglage invalide.');
    modifier((r) => ({ ...r, actif: b.actif }));
    if (b.actif) demarrer(); else arreter();
    log('zigbee :', b.actif ? 'activé' : 'désactivé');
    return resume();
  }, { droit: 'admin' }],
  // {secondes: 0-254} -> resume() ; appairage ouvert sur tout le réseau (0 : fermé), réponse de Zigbee2MQTT attendue
  ['POST', '/api/zigbee/appairer', async (c) => {
    const b = await c.corps();
    const s = b && b.secondes;
    if (!Number.isInteger(s) || s < 0 || s > 254) throw new HttpError(400, 'Durée invalide.');
    if (!lire().actif) throw new HttpError(409, 'Zigbee n\'est pas activé.');
    demarrer();
    if (!M.client.connecte) throw new HttpError(503, 'Zigbee2MQTT injoignable : vérifiez qu\'il tourne sur cet appareil.');
    const r = await borne(() => demander('permit_join', { time: s }), 9000);
    if (r.status !== 'ok') throw new HttpError(422, 'Zigbee2MQTT a refusé l\'appairage.');
    M.finAppairage = s ? Date.now() + s * 1000 : null;
    log('zigbee : appairage', s ? 'ouvert ' + s + ' s' : 'fermé');
    return resume();
  }, { droit: 'admin' }],
];

const MESSAGES = {
  ZB_COURTIER: [503, 'Zigbee2MQTT injoignable : courtier MQTT local arrêté.'],
  ZB_PONT: [503, 'Zigbee2MQTT hors ligne : vérifiez le coordinateur.'],
};
export function erreur(e) { const c = e && e.code; return typeof c === 'string' && Object.hasOwn(MESSAGES, c) ? MESSAGES[c] : null; }
// FIN
