// @zone hubs | Routes generiques des hubs (contrat « Hubs » de .claude/rules/hubs.md ; aucun nom de marque) : GET /api/hubs (types declares par les adaptateurs, hubs et leur etat, champs en liste blanche, sans secret), POST /api/hubs/:id/deconnexion {confirm: true},
// POST /api/hubs/recherche {type?} (reseau local, adresses privees ; sans type : tous les types libres, V2.0), POST /api/hubs/identifier {adresse} (V2.0 : type du hub a cette adresse), appairage guide : POST /api/hubs/appairage {type, champs}, GET /api/hubs/appairage, POST /api/hubs/appairage/annuler.
// Les champs saisis (dont les secrets, type secret) ne sont jamais renvoyes, gardes ni journalises ; le jeton obtenu reste dans l'adaptateur.
import { HttpError, describe } from '../core/http.mjs';
import { log, borne, texte } from '../core/outils.mjs';
import { hubs, invalider, hubBloque, pause, coupe } from '../core/appareils.mjs';
import { privee, ADRESSE_REFUSEE } from '../core/reseau.mjs';

const ETATS = ['connecte', 'deconnecte', 'erreur'];
// V2.3 etape simu-remplace : vrai hub configure mis en pause par une source simulee active (core/appareils.mjs, pause) : etat « pause », motif fixe, ni Reconnecter ni widget.
const PAUSE = 'En pause : le simulateur le remplace ; il reprend dès que le simulateur est arrêté (Plus › Simulateur).';
const COUPE = 'Coupé : ni lu ni commandé ; le rétablir dans Plus › Réglages › Serveur › Sources.'; // V2.4 etape serveur-sources
const ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
// Proprietaire d'un identifiant de hub : l'adaptateur dont « <id>- » est le plus long prefixe (identifiants uniques par construction).
const proprietaire = (id) => hubs().filter((x) => id.startsWith(x.id + '-')).sort((a, b) => b.id.length - a.id.length)[0] || null;

async function lireUn(x) {
  try {
    const l = await borne(() => x.hub.etat(), 6000);
    const r = (Array.isArray(l) ? l : []).filter((h) => h && ID.test(String(h.id)) && (proprietaire(h.id) || {}).id === x.id);
    // V2.3 etape simu-connecte : hub d'un adaptateur simule (manifeste) marque simule, avec l'equipement de son widget (equipement « <adaptateur>:… »)
    const enPause = pause(x.id), sim = x.m.simule === true, eq = (h) => (sim && typeof h.equipement === 'string' && h.equipement.startsWith(x.id + ':') ? texte(h.equipement, 200) : null);
    return { hubs: r.map((h) => ({ id: h.id, type: x.id, nom: texte(h.nom, 60) || texte(x.hub.nom, 60) || x.id, adresse: texte(h.adresse, 64), ...(enPause ? { etat: 'pause', motif: coupe(x.id) ? COUPE : PAUSE } : { etat: ETATS.includes(h.etat) ? h.etat : 'erreur', motif: texte(h.motif, 120) }), ...(sim ? { simule: true, equipement: eq(h) } : {}) })), panne: null };
  } catch (e) {
    return { hubs: [], panne: (e && e.code) === 'ETIMEDOUT' ? 'Délai dépassé.' : 'Lecture impossible.' };
  }
}
const TYPES_CHAMP = ['adresse', 'texte', 'secret'];
function champsDe(x) {
  const a = x.hub.appairage;
  if (!a || typeof a.appairer !== 'function' || typeof a.verifier !== 'function' || !Array.isArray(a.champs)) return null;
  return a.champs.filter((c) => c && /^[a-z_]{1,30}$/.test(c.cle) && TYPES_CHAMP.includes(c.type)).map((c) => ({ cle: c.cle, libelle: texte(c.libelle, 60) || c.cle, type: c.type, court: c.court === true }));
}
// Aide propre au type (rubriques du guide ; contrat « Hubs ») : [{id, titre, court, etapes?, savoir?, voir?, mots?, essentiel?, depannage?, securite?, erreurs?}] ; 10 sections ; id : fixe (rubrique hub-<type>-<id>),
// jamais une position ; court 300 caracteres, 7 etapes et 8 lignes « A savoir » de 400, 4 renvois, 20 mots de recherche ; erreurs : 10 extraits de messages de 80 caracteres (« Que faire ? » de l'ecran Hubs).
function aideDe(x) {
  const a = Array.isArray(x.hub.aide) ? x.hub.aide : [];
  const liste = (l, n, max) => (Array.isArray(l) ? l.slice(0, n).map((e) => texte(e, max)).filter(Boolean) : []);
  return a.slice(0, 10).filter((s) => s && /^[a-z0-9-]{1,30}$/.test(s.id) && texte(s.titre, 80) && texte(s.court, 300)).map((s) => {
    const o = { id: s.id, titre: texte(s.titre, 80), court: texte(s.court, 300) };
    for (const [cle, n, max] of [['etapes', 7, 400], ['savoir', 8, 400], ['voir', 4, 40], ['mots', 20, 40], ['erreurs', 10, 80]]) { const l = liste(s[cle], n, max); if (l.length) o[cle] = l; }
    for (const cle of ['essentiel', 'depannage', 'securite']) if (s[cle] === true) o[cle] = true;
    return o;
  });
}
const typeDe = (t) => hubs().find((x) => x.id === t) || null;
// V2.0 : ordre des types = priorite declaree par l'adaptateur (hub.priorite, petit d'abord, 9 par defaut), puis ordre de chargement ; types libres = non bloques.
const prio = (x) => (Number.isInteger(x.hub.priorite) ? x.hub.priorite : 9);
const ordonnes = () => hubs().map((x, i) => [x, i]).sort((a, b) => prio(a[0]) - prio(b[0]) || a[1] - b[1]).map((a) => a[0]);
const libres = () => ordonnes().filter((x) => champsDe(x) && !hubBloque(x.id));
// V2.0, un hub a la fois : appairage d'un type refuse tant qu'un hub d'un autre type porte un jeton (core/appareils.mjs, hubBloque) ; texte affiche par la fenetre.
const BLOQUE = 'Un seul hub à la fois : déconnectez d\'abord le hub actuel.'; // V2.0 : sans nommer le type de hub
const bloqueDe = (x) => (hubBloque(x.id) ? BLOQUE : null);
async function etatHubs() {
  const xs = ordonnes();
  const lus = await Promise.all(xs.map(lireUn));
  return {
    types: xs.map((x, i) => ({ ...(x.m.simule === true ? { simule: true } : {}), type: x.id, nom: texte(x.hub.nom, 60) || x.id, max: Number.isInteger(x.hub.max) && x.hub.max > 0 ? x.hub.max : 1, nb: lus[i].hubs.length, panne: lus[i].panne, recherche: typeof x.hub.rechercher === 'function', champs: champsDe(x), aide: aideDe(x), bloque: bloqueDe(x) })),
    hubs: lus.flatMap((l) => l.hubs),
    time: new Date().toISOString(),
  };
}

// Recherche sur le reseau local : une a la fois, 10 s au plus ; adresses IPv4 privees seulement (filtre repete ici, quel que soit l'adaptateur).
let enRecherche = false;
// Sans type (V2.0, connexion transparente) : tous les types libres qui cherchent, en parallele ; resultats marques de leur type, dans l'ordre de priorite
// (le premier est propose d'office par la fenetre) ; une adresse vue par deux types : gardee pour le plus prioritaire. Erreur d'un type : ses resultats manquent.
async function rechercher(c) {
  const body = await c.corps();
  const tous = body.type === undefined || body.type === null;
  const xs = tous ? libres().filter((x) => typeof x.hub.rechercher === 'function') : [typeDe(body.type)].filter((x) => x && typeof x.hub.rechercher === 'function');
  if (!xs.length) throw new HttpError(404, tous ? 'Aucune recherche possible.' : 'Type de hub inconnu ou sans recherche.');
  if (enRecherche) throw new HttpError(409, 'Une recherche est déjà en cours.');
  enRecherche = true;
  const ctrl = new AbortController();
  let ls;
  try {
    ls = await Promise.all(xs.map((x) => borne(() => x.hub.rechercher({ signal: ctrl.signal }), 10000).then((l) => l, (e) => { if (e instanceof HttpError && !tous) throw e; return []; })));
  } finally { ctrl.abort(); enRecherche = false; }
  const vus = new Set(), resultats = [];
  xs.forEach((x, i) => {
    let connues = [];
    try { connues = x.hub.adresses ? x.hub.adresses() : []; } catch (e) { connues = []; }
    for (const r of Array.isArray(ls[i]) ? ls[i] : []) {
      if (resultats.length >= 20) break;
      if (!r || !privee(r.adresse) || vus.has(r.adresse)) continue;
      vus.add(r.adresse);
      resultats.push({ adresse: r.adresse, nom: texte(r.nom, 60), connu: connues.includes(r.adresse), type: x.id });
    }
  });
  return { type: tous ? null : xs[0].id, resultats, time: new Date().toISOString() };
}

// V2.0 : type du hub a une adresse tapee a la main. Les types libres qui savent se reconnaitre (hub.identifier(adresse, {signal}) -> vrai, sans jeton
// ni ecriture) sont sondes en parallele, 6 s au plus ; le plus prioritaire qui repond vrai l'emporte ; sinon 404 (etape ergonomie : jamais un type suppose ; la fenetre propose
// alors de choisir la marque, ex. port change ou type sans sonde).
let enIdentification = false;
async function identifier(c) {
  const body = await c.corps();
  const a = typeof body.adresse === 'string' ? body.adresse.trim() : '';
  if (!privee(a)) throw new HttpError(400, ADRESSE_REFUSEE);
  if (enIdentification) throw new HttpError(409, 'Une vérification est déjà en cours.');
  const xs = libres();
  if (!xs.length) throw new HttpError(409, BLOQUE);
  enIdentification = true;
  const ctrl = new AbortController();
  let rep;
  try {
    rep = await Promise.all(xs.map((x) => (typeof x.hub.identifier === 'function' ? borne(() => x.hub.identifier(a, { signal: ctrl.signal }), 6000).then((v) => v === true, () => false) : false)));
  } finally { ctrl.abort(); enIdentification = false; }
  const x = xs[rep.indexOf(true)];
  if (!x) throw new HttpError(404, 'Aucun hub reconnu : rien ne répond à cette adresse. Vérifiez-la (la box l\'affiche parmi les appareils connectés).');
  return { type: x.id, time: new Date().toISOString() };
}

// Appairage guide : une seule session a la fois (garde apres la fin pour l'affichage) ; etapes {texte, delai? (s, compte a rebours)} fournies par
// l'adaptateur ; 120 s au plus. Message d'echec : HttpError de l'adaptateur ou traduction (describe), jamais e.message.
let session = null;
export const appairageEnCours = () => !!(session && session.etat === 'en_cours'); // V1.8 : modules/maj.mjs refuse une mise a jour pendant un appairage
const vue = (s) => (s ? { id: s.id, type: s.type, etat: s.etat, etape: s.etape, message: s.message, hub: s.hub, debut: s.debut } : null);
function finir(s, etat, message) {
  if (s.etat !== 'en_cours') return false;
  clearTimeout(s.minuteur);
  s.etat = etat; s.etape = null; s.message = message;
  return true;
}
async function appairer(c) {
  const body = await c.corps();
  const x = typeDe(body.type), def = x && champsDe(x);
  if (!def) throw new HttpError(404, 'Type de hub inconnu ou sans appairage.');
  if (session && session.etat === 'en_cours') throw new HttpError(409, 'Un appairage est déjà en cours.');
  const bloque = bloqueDe(x);
  if (bloque) throw new HttpError(409, bloque);
  const brut = body.champs && typeof body.champs === 'object' ? body.champs : {}, champs = {};
  for (const d of def) if (typeof brut[d.cle] === 'string') champs[d.cle] = brut[d.cle].slice(0, 512);
  const params = x.hub.appairage.verifier(champs); // HttpError 400 si refuse
  const ctrl = new AbortController();
  const s = { id: Date.now().toString(36), type: x.id, etat: 'en_cours', etape: null, message: null, hub: null, debut: new Date().toISOString(), ctrl };
  session = s;
  s.minuteur = setTimeout(() => { if (finir(s, 'echec', 'Délai dépassé.')) ctrl.abort(); }, 120000);
  const etape = (e) => {
    if (session !== s || s.etat !== 'en_cours' || !e) return;
    const d = Number(e.delai);
    s.etape = { texte: texte(e.texte, 200) || '…', delai: d > 0 ? Math.round(d) : null, fin: d > 0 ? new Date(Date.now() + d * 1000).toISOString() : null };
  };
  log('hubs : appairage commence', x.id);
  const reponse = { session: vue(s), time: new Date().toISOString() };
  Promise.resolve().then(() => x.hub.appairage.appairer(params, { etape, signal: ctrl.signal })).then((r) => {
    if (!r) { finir(s, 'echec', 'Appairage interrompu.'); return; }
    if (!finir(s, 'reussi', 'Hub connecté.')) return;
    s.hub = ID.test(String(r.id)) ? r.id : null;
    invalider();
    log('hubs : appairage reussi', x.id);
  }, (e) => {
    if (finir(s, 'echec', describe(e)[1])) log('hubs : appairage en echec', x.id, (e && (e.code || e.name)) || '');
  });
  return reponse;
}

export const routes = [
  ['POST', '/api/hubs/recherche', rechercher, { droit: 'admin' }],
  ['POST', '/api/hubs/identifier', identifier, { droit: 'admin' }],
  ['POST', '/api/hubs/appairage', appairer, { droit: 'admin' }],
  ['GET', '/api/hubs/appairage', async () => ({ session: vue(session), time: new Date().toISOString() })],
  ['POST', '/api/hubs/appairage/annuler', async () => {
    if (session && finir(session, 'annule', 'Appairage annulé.')) { session.ctrl.abort(); log('hubs : appairage annule', session.type); }
    return { session: vue(session), time: new Date().toISOString() };
  }, { droit: 'admin' }],
  ['GET', '/api/hubs', etatHubs],
  ['POST', /^\/api\/hubs\/([a-z0-9][a-z0-9-]{0,39})\/deconnexion$/, async (c) => {
    const body = await c.corps();
    if (body.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    const x = proprietaire(c.m[1]);
    if (!x || typeof x.hub.deconnecter !== 'function') throw new HttpError(404, 'Hub inconnu.');
    await x.hub.deconnecter(c.m[1]);
    invalider();
    log('hubs : deconnexion', c.m[1]);
    return etatHubs();
  }, { droit: 'admin' }],
];
// FIN
