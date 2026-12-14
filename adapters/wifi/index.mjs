// @zone wifi | Adaptateur Wi-Fi local (règle « Wi-Fi local » de .claude/rules/ajout.md) : appareils Tasmota, ESPHome et WLED ajoutés depuis l'écran « Ajouter un appareil » (contrat
// « Ajout d'appareils » : export ajout ; recherche mDNS _wled._tcp et _esphomelib._tcp ; Tasmota : par adresse, mDNS éteint par défaut). Lecture : Tasmota Status 0 et WLED /json/state
// (un appel par appareil, partagé 1 s), ESPHome : flux /events gardé ouvert ; injoignable : appareil marqué injoignable, jamais une panne de la source. Commandes : ON / OFF de chaque
// canal, luminosité, couleur et blanc des lumières (appliquer, ecrire) ; usages et rangement comme les Shelly ; renommer = nom local.
import { HttpError } from '../../core/http.mjs';
import { log, borne, nouvelId } from '../../core/outils.mjs';
import { privee, rechercherMdns, ADRESSE_REFUSEE } from '../../core/reseau.mjs';
import { lireRegistre as lirePieces } from '../../modules/pieces-registre.mjs';
import { oublier } from './client.mjs';
import * as tasmota from './tasmota.mjs';
import * as esphome from './esphome.mjs';
import * as wled from './wled.mjs';
import { versModele, versEquipement, elementDe, elementId, estBouton, USAGES, RID_RE, PROTOCOLES, borner } from './modele.mjs';
import { lire, modifier, ecrireId, lireId, effacerId, MAX_APPAREILS } from './registre.mjs';

const LECTURE = 3000;
const P = { tasmota, esphome, wled };
const idDe = (a) => (a.mdp ? lireId(a.rid) : null);
// Lecture normalisée d'un appareil, ou null (injoignable)
const etats = new Map(); // rid -> {t, lecture, vol, vu, code}
function lectureDe(a, frais) {
  if (a.protocole === 'esphome') {
    const s = esphome.suivre(a, () => idDe(a));
    return Promise.resolve(s.ouvert ? esphome.lecture(s.etats, a.canaux, a.boutons || null) : null);
  }
  const e = etats.get(a.rid) || {};
  etats.set(a.rid, e);
  if (!frais && e.t && Date.now() - e.t < 1000) return Promise.resolve(e.lecture);
  if (e.vol) return e.vol;
  const lire1 = a.protocole === 'tasmota' ? tasmota.statut(a.adresse, idDe(a), LECTURE).then(tasmota.lecture) : wled.etat(a.adresse, LECTURE).then(wled.lecture);
  e.vol = lire1
    .then((l) => { e.lecture = l; e.vu = new Date().toISOString(); e.code = null; return l; })
    .catch((x) => { e.lecture = null; const c = String((x && x.code) || 'erreur'); if (e.code !== c) log('wifi : appareil', a.rid, 'injoignable (' + c + ')'); e.code = c; return null; })
    .finally(() => { e.t = Date.now(); e.vol = null; });
  return e.vol;
}
const vuDe = (a) => (a.protocole === 'esphome' ? (esphome.etatSuivi(a.rid) || {}).vu : (etats.get(a.rid) || {}).vu) || null;
const salle = () => { const r = lirePieces(), loc = new Map(r.locales.map((p) => [p.id, p.nom])); return (id) => { const p = r.rangement[id]; return p && loc.has(p) ? { id: p, name: loc.get(p) } : null; }; };
const canauxDe = (a, l) => (l ? l.canaux : a.canaux);

export async function lister() {
  const l = lire().appareils, s = salle(), res = [];
  const lu = await Promise.all(l.map((a) => lectureDe(a, false)));
  l.forEach((a, i) => { for (const c of canauxDe(a, lu[i])) { const d = versModele(a, lu[i], c.n, s(elementId(a.rid, c.n))); if (d) res.push(d); } });
  return res;
}
export async function relire(d) {
  const e = elementDe(d && d.id), a = e && lire().appareils.find((x) => x.rid === e.rid);
  if (!a) throw new HttpError(404, 'Appareil inconnu.');
  return versModele(a, await lectureDe(a, true), e.n, salle()(d.id));
}
export async function equipements() {
  const l = lire().appareils, s = salle();
  const lu = await Promise.all(l.map((a) => lectureDe(a, false)));
  return l.map((a, i) => versEquipement(a, lu[i], s(elementId(a.rid, (canauxDe(a, lu[i])[0] || { n: 0 }).n)), vuDe(a)));
}
// Commande d'un canal (une requête, jamais renvoyée)
async function poser(element, set) {
  const e = elementDe(element), a = e && lire().appareils.find((x) => x.rid === e.rid);
  if (!a) throw new HttpError(404, 'Appareil inconnu.');
  const canal = a.canaux.find((c) => c.n === e.n);
  if (!canal) throw new HttpError(404, 'Appareil inconnu.');
  const vu = a.protocole === 'esphome' ? null : (etats.get(a.rid) || {}).lecture;
  const c2 = { ...canal, ...((vu && vu.canaux.find((c) => c.n === e.n)) || {}) };
  await P[a.protocole].commander(a.adresse, c2, set, idDe(a), LECTURE);
  const x = etats.get(a.rid); if (x) x.t = 0;
}
// Appui sur un bouton ESPHome (étape infrarouge) : une requête, jamais renvoyée
async function presser(element) {
  const e = elementDe(element), a = e && lire().appareils.find((x) => x.rid === e.rid);
  if (!a || a.protocole !== 'esphome' || !estBouton(e.n)) throw new HttpError(a ? 400 : 404, a ? 'Commande non prise en charge.' : 'Appareil inconnu.');
  const l = await lectureDe(a, true);
  if (!l) throw new HttpError(...MESSAGES.WF_RESEAU);
  const b = l.boutons.find((x) => x.n === e.n);
  if (!b) throw new HttpError(404, 'Bouton absent de l\'appareil.');
  await esphome.presser(a.adresse, b, idDe(a), LECTURE);
}
export async function appliquer(d, set) { if (set && typeof set === 'object') await borne(() => poser(d.id, set), 6000); }
export async function ecrire(element, cap, valeur) {
  if (cap === 'action') return borne(() => presser(element), 6000);
  if (cap === 'onoff' && typeof valeur === 'boolean') return poser(element, { on: valeur });
  if (cap === 'luminosite' && Number.isFinite(valeur)) return poser(element, { level: borner(valeur, 1, 100) });
  if (cap === 'couleur' && valeur && Number.isFinite(valeur.hue) && Number.isFinite(valeur.sat)) return poser(element, { hue: valeur.hue, sat: valeur.sat, mode: 'color' });
  if (cap === 'temperature_couleur' && Number.isFinite(valeur)) return poser(element, { kelvin: valeur, mode: 'temperature' });
  throw new HttpError(400, 'Commande non prise en charge.');
}
export async function renommerEquipement(rid, nom) {
  if (nom === null) throw new HttpError(400, 'Pas de nom d\'origine pour cet appareil.');
  if (!lire().appareils.some((a) => a.rid === rid)) throw new HttpError(404, 'Appareil inconnu.');
  modifier((l) => l.map((a) => (a.rid === rid ? { ...a, nom } : a)));
}
export const rangement = {
  nom: 'Wi-Fi',
  appareils: async () => lire().appareils.flatMap((a) => a.canaux.map((c) => ({ id: elementId(a.rid, c.n), nom: a.canaux.length > 1 ? a.nom + ' · ' + ((a.noms && a.noms[c.n]) || c.nom || 'Sortie ' + (c.n + 1)) : a.nom, genre: PROTOCOLES[a.protocole] }))),
};

// Contrat « Ajout d'appareils »
async function identifier(adresse) {
  // WLED puis Tasmota (réponses sans ambiguïté), puis ESPHome (flux /events) ; 4,5 s au plus en tout
  for (const p of [wled, tasmota]) { const r = await p.identifier(adresse, 1500); if (r) return r; }
  return esphome.identifier(adresse, 2500);
}
const connu = (adresse) => lire().appareils.some((a) => a.adresse === adresse);
export const ajout = {
  nom: 'Tasmota, OpenBeken, ESPHome, WLED',
  async rechercher({ signal } = {}) {
    const [w, e] = await Promise.all([rechercherMdns('wled', { signal }).catch(() => []), rechercherMdns('esphomelib', { signal }).catch(() => [])]);
    return [...w.map((x) => ({ ...x, modele: 'WLED' })), ...e.map((x) => ({ ...x, modele: 'ESPHome' }))].map((x) => ({ adresse: x.adresse, nom: x.nom || x.modele, modele: x.modele, connu: connu(x.adresse) }));
  },
  async identifier(adresse) {
    let r;
    try { r = await identifier(adresse); } catch (e) { const m = erreur(e); throw m ? new HttpError(m[0], m[1]) : e; }
    if (!r) return null;
    return { nom: r.nom, modele: r.modele, motDePasse: r.motDePasse, ...(r.motDePasse ? { utilisateur: r.utilisateur, mdpGarde: true } : {}), connu: connu(adresse) };
  },
  // {adresse, motDePasse?, utilisateur?} -> {equipement, nom, sorties} ; identifiants : écrits par le serveur seul (wifi-secrets, 600), jamais renvoyés ni journalisés
  async ajouter({ adresse, motDePasse, utilisateur }) {
    if (!privee(adresse)) throw new HttpError(400, ADRESSE_REFUSEE);
    const reg = lire();
    if (!reg.lisible) throw new HttpError(409, 'Fichier wifi.json illisible : rien n\'a été enregistré.');
    if (reg.appareils.length >= MAX_APPAREILS) throw new HttpError(409, MAX_APPAREILS + ' appareils Wi-Fi au plus.');
    if (connu(adresse)) throw new HttpError(409, 'Cet appareil est déjà ajouté.');
    const mdp = typeof motDePasse === 'string' && motDePasse ? motDePasse : null;
    if (mdp && mdp.length > 200) throw new HttpError(400, 'Mot de passe trop long.');
    const user = typeof utilisateur === 'string' ? utilisateur.trim() : '';
    if (user.length > 64) throw new HttpError(400, 'Nom d\'utilisateur trop long.');
    let r;
    try { r = await identifier(adresse); } catch (e) { const m = erreur(e); throw m ? new HttpError(m[0], m[1]) : e; }
    if (!r) throw new HttpError(404, 'Aucun appareil reconnu à cette adresse.');
    if (r.motDePasse && !mdp) throw new HttpError(400, 'Cet appareil est protégé : saisissez son mot de passe.');
    const id = r.motDePasse ? { utilisateur: user || r.utilisateur || 'admin', mdp } : null;
    oublier(adresse);
    let lecture, nom = r.nom, ver = r.ver, modele = r.modele;
    try {
      if (r.protocole === 'tasmota') {
        const s = r._s || await tasmota.statut(adresse, id, LECTURE);
        lecture = tasmota.lecture(s);
        if (r.motDePasse) { const st = s.Status || {}; nom = [st.DeviceName, Array.isArray(st.FriendlyName) ? st.FriendlyName[0] : st.FriendlyName].find((v) => typeof v === 'string' && v.trim()) || nom; ver = (s.StatusFWR && typeof s.StatusFWR.Version === 'string' && s.StatusFWR.Version.slice(0, 40)) || ver; modele = tasmota.modeleDe(s); }
      } else if (r.protocole === 'wled') lecture = wled.lecture(await wled.etat(adresse, LECTURE));
      else {
        const s = r._s || await esphome.instantane(adresse, id, 3500);
        lecture = esphome.lecture(s.etats);
        if (s.titre) nom = s.titre;
        r._etats = s.etats;
      }
    } catch (e) { const m = erreur(e); throw m ? new HttpError(m[0], m[1]) : e; }
    const rid = nouvelId().replace(/[^a-z0-9]/g, '').slice(0, 20);
    if (!RID_RE.test(rid)) throw new Error('identifiant local invalide');
    const canaux = lecture.canaux.map((c) => ({ n: c.n, cle: c.cle, genre: c.genre, ...(c.nom ? { nom: c.nom } : {}) }));
    const boutons = (lecture.boutons || []).map((b) => ({ n: b.n, cle: b.cle, nom: b.nom }));
    nom = String(nom || PROTOCOLES[r.protocole]).trim().slice(0, 60);
    if (id) ecrireId(rid, id);
    try {
      modifier((l) => l.concat([{ rid, protocole: r.protocole, adresse, nom, modele, ver, canaux, ...(boutons.length ? { boutons } : {}), usages: {}, mdp: !!id, ajoute_le: new Date().toISOString() }]));
    } catch (e) { effacerId(rid); throw e; }
    if (r.protocole === 'esphome') esphome.amorcer({ rid, adresse }, r._etats || new Map(), () => lireId(rid));
    log('wifi : appareil ajouté', rid, '(' + r.protocole + ', ' + canaux.length + ' canal(aux))');
    const app = { canaux, usages: {} };
    return {
      equipement: 'wifi:' + rid, nom,
      sorties: canaux.map((c) => ({ element: elementId(rid, c.n), nom: c.nom || (canaux.length > 1 ? 'Sortie ' + (c.n + 1) : nom), usage: (app.usages[c.n]) || (c.genre === 'lumiere' ? 'eclairage' : 'appareil') })),
    };
  },
  async usage(rid, element, usage) {
    const e = elementDe(element);
    if (!e || e.rid !== rid || !USAGES.includes(usage)) throw new HttpError(400, 'Usage invalide.');
    if (!lire().appareils.some((a) => a.rid === rid && a.canaux.some((c) => c.n === e.n))) throw new HttpError(404, 'Appareil inconnu.');
    modifier((l) => l.map((a) => (a.rid === rid ? { ...a, usages: { ...a.usages, [e.n]: usage } } : a)));
  },
  usages: (rid) => { const a = lire().appareils.find((x) => x.rid === rid); return a ? a.canaux.map((c) => ({ element: elementId(rid, c.n), usage: (a.usages && a.usages[c.n]) || (c.genre === 'lumiere' ? 'eclairage' : 'appareil') })) : null; },
  async retirer(rid) {
    const a = lire().appareils.find((x) => x.rid === rid);
    if (!a) throw new HttpError(404, 'Appareil inconnu.');
    modifier((l) => l.filter((x) => x.rid !== rid));
    effacerId(rid); etats.delete(rid); esphome.arreter(rid); oublier(a.adresse);
    log('wifi : appareil retiré', rid);
  },
};

const MESSAGES = {
  WF_ADRESSE: [400, ADRESSE_REFUSEE],
  WF_RESEAU: [502, 'Appareil injoignable : vérifiez son adresse et qu\'il est sous tension.'],
  WF_DELAI: [504, 'L\'appareil ne répond pas (délai dépassé).'],
  WF_HTTPS: [422, 'Cet appareil impose HTTPS : pas encore pris en charge.'],
  WF_MDP: [400, 'Cet appareil est protégé : saisissez son mot de passe.'],
  WF_DEFI: [422, 'Identifiant ou mot de passe refusé par l\'appareil.'],
  WF_MDP_FAUX: [422, 'Identifiant ou mot de passe refusé par l\'appareil.'],
  WF_ABSENT: [404, 'Fonction absente de cet appareil.'],
  WF_TROP: [502, 'Réponse de l\'appareil trop longue.'],
  WF_HTTP: [502, 'Réponse inattendue de l\'appareil.'],
  WF_REFUS: [502, 'Commande refusée par l\'appareil.'],
};
export function erreur(e) { const c = e && e.code; return typeof c === 'string' && Object.hasOwn(MESSAGES, c) ? MESSAGES[c] : null; }
// FIN
