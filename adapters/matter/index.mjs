// @zone matter | Adaptateur Matter (règle « Matter » de .claude/rules/ajout.md ; décision du 16/12 : module optionnel, matter.js installé à part par l'utilisateur) : contrôleur Matter
// de Domowa (pilote.mjs, sa propre structure, stockage donnees/matter/ en 700), appareils sur le réseau IP seulement (Wi-Fi, Ethernet, ou Thread par un routeur de bordure, ex.
// DIRIGERA) ; appairage par code (11 ou 21 chiffres, ou QR « MT:… »), y compris un appareil partagé depuis une autre application (second contrôleur). Inactif (matter.json) ou
// matter.js absent : aucun appareil ni panne ; actif mais absent : panne de la source « Matter ». Lampes et prises (On/Off, niveau, couleur, blanc) ; contrat « Ajout d'appareils » :
// famille sans adresse (fenêtre Matter, routes propres /api/matter). Le code d'appairage n'est jamais gardé, renvoyé ni journalisé.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../../core/http.mjs';
import { log, borne, nouvelId, DONNEES } from '../../core/outils.mjs';
import { lireRegistre as lirePieces } from '../../modules/pieces-registre.mjs';
import * as pilote from './pilote.mjs';
import { commandes, sorties, nomNoeud, nomSortie, usageDe, versModele, versEquipement, elementDe, elementId, USAGES, RID_RE } from './modele.mjs';
import { lire, modifier, MAX_APPAREILS } from './registre.mjs';

const maintenant = () => new Date().toISOString();
// État en mémoire : contrôleur ouvert (ou en cours d'ouverture), dernière erreur d'ouverture
const M = { p: null, ouverture: null, erreur: null, vus: new Map() };
// Etape auto-evenements (contrat abonner du coeur) : rappel a chaque attribut ou etat change d'un noeud (attributeChanged, stateChanged de matter.js ; rien du contenu)
let rappel = null;
export function abonner(fn) { rappel = typeof fn === 'function' ? fn : null; }
export const ecoute = () => !!M.p;
export const stockage = () => path.join(DONNEES, 'matter');
function demarrer() {
  if (M.p || M.ouverture || !lire().actif || !pilote.installation().installe) return;
  const d = stockage();
  fs.mkdirSync(d, { recursive: true, mode: 0o700 }); fs.chmodSync(d, 0o700);
  M.erreur = null;
  M.ouverture = pilote.ouvrir(d, () => { for (const a of lire().appareils) M.vus.set(a.nid, maintenant()); if (rappel) rappel(); })
    .then((p) => { M.p = p; log('matter : contrôleur démarré'); })
    .catch((e) => { M.erreur = (e && e.code) || 'MT_OUVERTURE'; log('matter : contrôleur non démarré (' + ((e && (e.code || e.name)) || 'erreur') + ')'); })
    .finally(() => { M.ouverture = null; });
}
async function arreter() { const p = M.p; M.p = null; if (p) await p.fermer().catch(() => {}); }
if (lire().actif) demarrer();

const lever = (code) => { throw Object.assign(new Error('matter'), { code }); };
// -> {liste: [{app, noeud}]} ; inactif : vide ; actif sans matter.js ou contrôleur pas prêt : lève (panne de la source)
function etat() {
  const reg = lire();
  if (!reg.actif) return { inactif: true, liste: [] };
  if (!pilote.installation().installe) lever('MT_ABSENT');
  demarrer();
  if (!M.p) lever(M.erreur ? 'MT_OUVERTURE' : 'MT_DEMARRAGE');
  const par = new Map(reg.appareils.map((a) => [a.nid, a]));
  return { liste: M.p.noeuds().filter((x) => par.has(x.nid)).map((noeud) => { const a = par.get(noeud.nid); return { app: { ...a, nom: nomNoeud(a, noeud) }, noeud }; }) };
}
const salle = () => { const r = lirePieces(), loc = new Map(r.locales.map((p) => [p.id, p.nom])); return (id) => { const p = r.rangement[id]; return p && loc.has(p) ? { id: p, name: loc.get(p) } : null; }; };
const premierN = (noeud) => { const s = sorties(noeud); return s.length ? s[0].n : 1; };

export async function lister() {
  const { liste } = etat(), s = salle(), res = [];
  for (const { app, noeud } of liste) for (const p of sorties(noeud)) { const d = versModele(app, noeud, p.n, s(elementId(app.rid, p.n))); if (d) res.push(d); }
  return res;
}
const trouver = (id) => { const e = elementDe(id); const x = e && etat().liste.find((y) => y.app.rid === e.rid); if (!x) throw new HttpError(404, 'Appareil inconnu.'); return { ...x, n: e.n }; };
export async function relire(d) { const x = trouver(d && d.id); return versModele(x.app, x.noeud, x.n, salle()(d.id)); }
export async function equipements() {
  const { liste } = etat(), s = salle();
  return liste.map(({ app, noeud }) => versEquipement(app, noeud, s(elementId(app.rid, premierN(noeud))), M.vus.get(app.nid) || null));
}
async function envoyer(x, liste) {
  if (!liste.length) throw new HttpError(400, 'Commande non prise en charge.');
  if (x.noeud.joignable !== true) lever('MT_INJOIGNABLE');
  for (const [cluster, commande, args] of liste) await M.p.commander(x.app.nid, x.n, cluster, commande, args);
}
// Réglage commun (set) -> commandes Matter dans l'ordre : OFF seul, sinon niveau (allume), ON, couleur ou blanc ; jamais renvoyées
export async function appliquer(d, set) {
  if (!set || typeof set !== 'object') return;
  const x = trouver(d.id), p = sorties(x.noeud).find((y) => y.n === x.n);
  if (!p) throw new HttpError(404, 'Appareil inconnu.');
  let l = [];
  if (set.on === false) l = commandes(p, 'onoff', false);
  else {
    const niv = Number.isFinite(set.level) ? commandes(p, 'luminosite', set.level) : [];
    l = niv.length ? niv : set.on === true ? commandes(p, 'onoff', true) : [];
    if (set.mode !== 'temperature' && Number.isFinite(set.hue) && Number.isFinite(set.sat)) l = l.concat(commandes(p, 'couleur', { hue: set.hue, sat: set.sat }));
    if (set.mode !== 'color' && Number.isFinite(set.kelvin)) l = l.concat(commandes(p, 'temperature_couleur', set.kelvin));
  }
  if (l.length) await borne(() => envoyer(x, l), 10000);
}
export async function ecrire(element, cap, valeur) {
  const x = trouver(element), p = sorties(x.noeud).find((y) => y.n === x.n);
  await borne(() => envoyer(x, commandes(p, cap, valeur)), 10000);
}
export async function renommerEquipement(rid, nom) {
  if (!lire().appareils.some((a) => a.rid === rid)) throw new HttpError(404, 'Appareil inconnu.');
  modifier((r) => ({ ...r, appareils: r.appareils.map((a) => { if (a.rid !== rid) return a; const b = { ...a }; if (nom === null) delete b.nom; else b.nom = nom; return b; }) }));
}
export const rangement = {
  nom: 'Matter',
  appareils: async () => {
    let l; try { l = etat().liste; } catch (e) { return []; }
    return l.flatMap(({ app, noeud }) => { const so = sorties(noeud); return so.map((p) => ({ id: elementId(app.rid, p.n), nom: so.length > 1 ? app.nom + ' · ' + nomSortie(app, p, true) : app.nom, genre: 'Matter' })); });
  },
};

const sortiesDe = (app, noeud) => { const so = sorties(noeud); return so.map((p) => ({ element: elementId(app.rid, p.n), nom: nomSortie(app, p, so.length > 1), usage: usageDe(app, p) })); };
export const ajout = {
  nom: 'Matter',
  parAdresse: false,
  retrait: 'Retirer de Matter',
  async usage(rid, element, usage) {
    const e = elementDe(element);
    if (!e || e.rid !== rid || !USAGES.includes(usage)) throw new HttpError(400, 'Usage invalide.');
    const x = etat().liste.find((y) => y.app.rid === rid);
    if (!x || !sortiesDe(x.app, x.noeud).some((s) => s.element === element)) throw new HttpError(404, 'Appareil inconnu.');
    modifier((r) => ({ ...r, appareils: r.appareils.map((a) => (a.rid === rid ? { ...a, usages: { ...a.usages, [e.n]: usage } } : a)) }));
  },
  usages: (rid) => { let l; try { l = etat().liste; } catch (e) { return null; } const x = l.find((y) => y.app.rid === rid); return x ? sortiesDe(x.app, x.noeud).map((s) => ({ element: s.element, usage: s.usage })) : null; },
  // Retrait de la structure Matter de Domowa (les autres contrôleurs de l'appareil le gardent), puis du registre
  async retirer(rid) {
    const a = lire().appareils.find((y) => y.rid === rid);
    if (!a) throw new HttpError(404, 'Appareil inconnu.');
    etat();
    await borne(() => M.p.retirer(a.nid), 30000);
    modifier((g) => ({ ...g, appareils: g.appareils.filter((y) => y.rid !== rid) }));
    M.vus.delete(a.nid);
    log('matter : appareil retiré', rid);
  },
};

// Attend le contrôleur (ouverture en cours), 30 s au plus
async function pret() {
  demarrer();
  if (M.ouverture) await borne(() => M.ouverture, 30000).catch(() => {});
  if (!M.p) lever(M.erreur ? 'MT_OUVERTURE' : 'MT_DEMARRAGE');
}
// -> état pour la fenêtre Matter
function resume() {
  const reg = lire(), inst = pilote.installation();
  const base = { actif: reg.actif, lisible: reg.lisible, installe: inst.installe, version: inst.version, attendue: inst.attendue, commande: pilote.COMMANDE, time: maintenant() };
  let e = !inst.installe ? 'absent' : !reg.actif ? 'inactif' : M.p ? 'pret' : M.erreur ? 'erreur' : 'demarrage';
  if (inst.installe && reg.actif) demarrer();
  let n = 0;
  try { n = etat().liste.length; } catch (x) { n = 0; }
  if (e === 'demarrage' && M.p) e = 'pret';
  return { ...base, etat: e, appareils: n };
}
export const routes = [
  // -> resume()
  ['GET', '/api/matter', async () => resume(), { droit: 'admin' }],
  // {actif: booléen} -> resume() ; contrôleur ouvert ou fermé (registre et structure gardés)
  ['POST', '/api/matter/reglage', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Réglage invalide.');
    if (b.actif && !pilote.installation().installe) lever('MT_ABSENT');
    modifier((r) => ({ ...r, actif: b.actif }));
    if (b.actif) demarrer(); else await arreter();
    log('matter :', b.actif ? 'activé' : 'désactivé');
    return resume();
  }, { droit: 'admin' }],
  // {code} -> {equipement, nom, sorties} ; appairage par code (jamais gardé ni journalisé), 120 s au plus
  ['POST', '/api/matter/appairer', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.code !== 'string' || b.code.length > 200) throw new HttpError(400, 'Code d\'appairage manquant.');
    if (!lire().actif) throw new HttpError(409, 'Matter n\'est pas activé.');
    if (lire().appareils.length >= MAX_APPAREILS) throw new HttpError(409, 'Nombre maximal d\'appareils Matter atteint.');
    await pret();
    let nid;
    try { nid = await borne(() => M.p.appairer(b.code), 120000); } catch (e) {
      if (e && (e.code === 'MT_CODE' || e.status)) throw e;
      log('matter : appairage refusé (' + ((e && (e.code || e.name)) || 'erreur') + ')');
      lever('MT_APPAIRAGE');
    }
    let app = lire().appareils.find((a) => a.nid === nid);
    if (!app) {
      const rid = nouvelId().replace(/[^a-z0-9]/g, '').slice(0, 20);
      if (!RID_RE.test(rid)) throw new Error('identifiant local invalide');
      modifier((r) => ({ ...r, appareils: r.appareils.concat([{ rid, nid, usages: {}, ajoute_le: maintenant() }]) }));
      app = lire().appareils.find((a) => a.nid === nid);
      log('matter : appareil ajouté', rid);
    }
    // structure lue dans les secondes qui suivent (souscription) : 10 s au plus
    let noeud = null;
    for (let i = 0; i < 20; i++) { noeud = M.p.noeuds().find((x) => x.nid === nid) || null; if (noeud && noeud.points.length) break; await new Promise((r) => setTimeout(r, 500)); }
    const a2 = { ...app, nom: nomNoeud(app, noeud) };
    return { equipement: 'matter:' + app.rid, nom: a2.nom, sorties: noeud ? sortiesDe(a2, noeud) : [] };
  }, { droit: 'admin' }],
];

const MESSAGES = {
  MT_ABSENT: [503, 'matter.js n\'est pas installé sur cet appareil.'],
  MT_DEMARRAGE: [503, 'Matter démarre : réessayez dans quelques secondes.'],
  MT_OUVERTURE: [503, 'Le contrôleur Matter n\'a pas démarré (IPv6 et réseau local requis).'],
  MT_CODE: [400, 'Code d\'appairage invalide : 11 ou 21 chiffres, ou code QR « MT:… ».'],
  MT_APPAIRAGE: [422, 'Appairage impossible : appareil introuvable ou code refusé. Rouvrez son mode appairage et réessayez.'],
  MT_INJOIGNABLE: [503, 'Appareil Matter injoignable.'],
  MT_ABSENT_POINT: [404, 'Appareil inconnu.'],
  MT_COMMANDE: [400, 'Commande non prise en charge.'],
};
export function erreur(e) { const c = e && e.code; return typeof c === 'string' && Object.hasOwn(MESSAGES, c) ? MESSAGES[c] : null; }
// FIN
