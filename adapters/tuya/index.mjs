// @zone tuya | Adaptateur Tuya local (règle « Tuya » de .claude/rules/ajout.md) : ventilateurs, lampes et prises Tuya joints en direct sur le réseau local avec leur clé locale, jamais par le
// cloud Tuya. Ajout par adresse (contrat « Ajout d'appareils » : identifiant et clé saisis une fois, version du protocole trouvée par essais). Une liaison gardée par appareil lu
// (client.mjs) ; injoignable : appareil marqué injoignable, jamais une panne de la source. Le ventilateur reste « Autre appareil » (ni Tout OFF, ni pièces) ; sa lampe est une lumière.
import { HttpError } from '../../core/http.mjs';
import { log, borne, nouvelId } from '../../core/outils.mjs';
import { privee, ADRESSE_REFUSEE } from '../../core/reseau.mjs';
import { salle } from '../../modules/pieces-registre.mjs';
import { ouvrir, repond } from './client.mjs';
import { VERSIONS } from './trames.mjs';
import { canauxDe, points, versModele, versEquipements, ridDe, nomLampe, LAMPE, elementDe, elementId, nomCanal, usageDe, USAGES } from './modele.mjs';
import { lire, modifier, ecrireId, lireId, effacerId, ID_RE, CLE_RE, ILLISIBLE, MAX_APPAREILS } from './registre.mjs';

const LECTURE = 3000, REPRISE = 5000;
const liens = new Map(); // rid -> {l: liaison, vol, echec: date, vu, code}
const lienDe = (rid) => { let e = liens.get(rid); if (!e) liens.set(rid, e = {}); return e; };
const codeDe = (x) => String((x && x.code) || 'erreur');

// Liaison ouverte (une ouverture à la fois ; force : sans attendre la reprise qui suit un échec)
function liaison(a, force) {
  const e = lienDe(a.rid);
  if (e.l && e.l.ouvert) return Promise.resolve(e.l);
  if (e.vol) return e.vol;
  if (!force && e.echec && Date.now() - e.echec < REPRISE) return Promise.reject(Object.assign(new Error('TY_RESEAU'), { code: e.code || 'TY_RESEAU' }));
  if (e.l) e.vu = e.l.vu || e.vu;
  const s = lireId(a.rid);
  e.vol = (s ? ouvrir({ adresse: a.adresse, version: a.version, ...s }, LECTURE) : Promise.reject(Object.assign(new Error('TY_SECRET'), { code: 'TY_SECRET' })))
    .then((l) => { if (liens.get(a.rid) !== e) { l.fermer(); throw Object.assign(new Error('TY_RESEAU'), { code: 'TY_RESEAU' }); } e.l = l; e.echec = 0; e.code = null; return l; })
    .catch((x) => { const c = codeDe(x); if (e.code !== c) log('tuya : appareil', a.rid, 'injoignable (' + c + ')'); e.code = c; e.echec = Date.now(); throw x; })
    .finally(() => { e.vol = null; });
  return e.vol;
}
// Points lus, ou null (injoignable) ; frais : relus maintenant (sinon ceux que l'appareil a poussés)
async function lectureDe(a, frais) {
  try {
    const neuve = !(lienDe(a.rid).l || {}).ouvert, l = await liaison(a, frais);
    if (frais && !neuve) await l.lire(LECTURE);
    l.toucher();
    return l.dps;
  } catch (x) { return null; }
}
const vuDe = (rid) => { const e = liens.get(rid) || {}; return (e.l && e.l.vu) || e.vu || null; };
const appareil = (rid) => { const a = lire().appareils.find((x) => x.rid === rid); if (!a) throw new HttpError(404, 'Appareil inconnu.'); return a; };

export async function lister() {
  const l = lire().appareils, s = salle(), lu = await Promise.all(l.map((a) => lectureDe(a, false)));
  return l.flatMap((a, i) => a.canaux.map((c) => versModele(a, lu[i], c.n, s(elementId(a.rid, c.n)))).filter(Boolean));
}
export async function relire(d) {
  const e = elementDe(d && d.id), a = appareil(e && e.rid);
  return versModele(a, await lectureDe(a, true), e.n, salle()(d.id));
}
export async function equipements() {
  const l = lire().appareils, s = salle(), lu = await Promise.all(l.map((a) => lectureDe(a, false)));
  return l.flatMap((a, i) => versEquipements(a, lu[i], s, vuDe(a.rid)));
}
// Commande d'un canal : un envoi, jamais renvoyé
async function poser(element, set) {
  const e = elementDe(element), a = appareil(e && e.rid), c = a.canaux.find((x) => x.n === e.n);
  if (!c) throw new HttpError(404, 'Appareil inconnu.');
  const dps = points(c, set);
  if (!dps) throw new HttpError(400, 'Commande non prise en charge.');
  try { await (await liaison(a, true)).ecrire(dps, LECTURE); } catch (x) { const m = erreur(x); throw m ? new HttpError(...m) : x; }
}
export async function appliquer(d, set) { if (set && typeof set === 'object') await borne(() => poser(d.id, set), 7000); }
export async function ecrire(element, cap, v) {
  const set = cap === 'onoff' && typeof v === 'boolean' ? { on: v } : cap === 'luminosite' && Number.isFinite(v) ? { level: v } : cap === 'temperature_couleur' && Number.isFinite(v) ? { kelvin: v }
    : cap === 'vitesse' && Number.isInteger(v) ? { vitesse: v } : cap === 'sens' ? { sens: v } : null;
  if (!set) throw new HttpError(400, 'Commande non prise en charge.');
  await borne(() => poser(element, set), 7000);
}
export async function renommerEquipement(id, nom) {
  const rid = ridDe(id), cle = String(id).endsWith(LAMPE) ? 'nomLampe' : 'nom';
  if (nom === null) throw new HttpError(400, 'Pas de nom d\'origine pour cet appareil.');
  appareil(rid);
  modifier((l) => l.map((a) => (a.rid === rid ? { ...a, [cle]: nom } : a)));
}
export const rangement = {
  nom: 'Tuya',
  appareils: async () => lire().appareils.flatMap((a) => a.canaux.map((c) => ({ id: elementId(a.rid, c.n), nom: c.genre === 'ventilateur' ? a.nom : a.canaux.some((x) => x.genre === 'ventilateur') ? nomLampe(a) : a.canaux.length > 1 ? a.nom + ' · ' + nomCanal(c) : a.nom, genre: 'Tuya' }))),
};

// Contrat « Ajout d'appareils »
const connu = (adresse) => lire().appareils.some((a) => a.adresse === adresse);
function fermer(rid) { const e = liens.get(rid); liens.delete(rid); if (e && e.l) e.l.fermer(); }
const sortiesDe = (a) => a.canaux.filter((c) => c.genre !== 'ventilateur').map((c) => ({ element: elementId(a.rid, c.n), nom: a.canaux.length > 1 ? nomCanal(c) : a.nom, usage: usageDe(a, c) }));
export const ajout = {
  nom: 'Tuya',
  async identifier(adresse) {
    if (!(await repond(adresse, 1500))) return null;
    return {
      nom: 'Appareil Tuya', modele: 'Tuya', motDePasse: true, utilisateur: '', mdpGarde: true, connu: connu(adresse),
      saisie: { intro: 'Appareil Tuya trouvé. Il faut son identifiant et sa clé locale : voir l\'aide « ? ».', utilisateur: 'Identifiant de l\'appareil (Device ID)', motDePasse: 'Clé locale (16 caractères)' },
    };
  },
  // utilisateur = identifiant Tuya, motDePasse = clé locale : écrits par le serveur seul (tuya-secrets, 600), jamais renvoyés ni journalisés. Identifiant déjà connu : adresse et clé remplacées
  async ajouter({ adresse, motDePasse, utilisateur }) {
    if (!privee(adresse)) throw new HttpError(400, ADRESSE_REFUSEE);
    const reg = lire();
    if (!reg.lisible) throw new HttpError(409, ILLISIBLE);
    const id = String(utilisateur || '').trim(), cle = String(motDePasse || '').trim();
    if (!ID_RE.test(id)) throw new HttpError(400, 'Identifiant invalide : 16 à 32 lettres et chiffres attendus.');
    if (!CLE_RE.test(cle)) throw new HttpError(400, 'Clé locale invalide : 16 caractères attendus.');
    const ancien = reg.appareils.find((a) => (lireId(a.rid) || {}).id === id);
    if (reg.appareils.some((a) => a.adresse === adresse && a !== ancien)) throw new HttpError(409, 'Cet appareil est déjà ajouté.');
    if (!ancien && reg.appareils.length >= MAX_APPAREILS) throw new HttpError(409, MAX_APPAREILS + ' appareils Tuya au plus.');
    if (ancien) fermer(ancien.rid);
    let l = null, version = null, echec = null;
    for (const v of VERSIONS) {
      try { l = await ouvrir({ adresse, id, cle, version: v }, LECTURE); version = v; break; } catch (e) { echec = e; if (codeDe(e) !== 'TY_CLE') break; }
    }
    if (!l) { const m = erreur(echec); throw m ? new HttpError(...m) : echec; }
    try {
      const canaux = canauxDe(l.dps);
      if (!canaux.length) { log('tuya : appareil non pris en charge (points ' + Object.keys(l.dps).join(', ') + ')'); throw new HttpError(422, 'Appareil Tuya joint, mais ni ventilateur, ni lampe, ni prise reconnus.'); }
      const rid = ancien ? ancien.rid : nouvelId().replace(/[^a-z0-9]/g, '').slice(0, 20);
      const a = { usages: {}, nom: canaux.some((c) => c.genre === 'ventilateur') ? 'Ventilateur' : canaux[0].genre === 'lumiere' ? 'Lampe Tuya' : 'Prise Tuya', ajoute_le: new Date().toISOString(), ...(ancien || {}), rid, adresse, version, canaux };
      const avant = ancien && lireId(rid);
      ecrireId(rid, { id, cle });
      try { modifier((x) => x.filter((y) => y.rid !== rid).concat([a])); } catch (e) { if (avant) ecrireId(rid, avant); else effacerId(rid); throw e; }
      liens.set(rid, { l });
      log('tuya : appareil', ancien ? 'mis à jour' : 'ajouté', rid, '(protocole ' + version + ', ' + canaux.length + ' canal(aux))');
      return { equipement: 'tuya:' + rid, nom: a.nom, sorties: sortiesDe(a) };
    } catch (e) { l.fermer(); throw e; }
  },
  async usage(id, element, usage) {
    const rid = ridDe(id), e = elementDe(element), a = appareil(rid), c = e && e.rid === rid && a.canaux.find((x) => x.n === e.n);
    if (!c || !USAGES.includes(usage)) throw new HttpError(400, 'Usage invalide.');
    if (c.genre === 'ventilateur' && usage !== 'appareil') throw new HttpError(400, 'Un ventilateur reste « Autre appareil ».');
    modifier((l) => l.map((x) => (x.rid === rid ? { ...x, usages: { ...x.usages, [e.n]: usage } } : x)));
  },
  usages: (id) => { const rid = ridDe(id), a = lire().appareils.find((x) => x.rid === rid); return a ? a.canaux.map((c) => ({ element: elementId(rid, c.n), usage: usageDe(a, c) })) : null; },
  // Ventilateur et sa lampe : un seul appareil, retirés ensemble
  async retirer(id) {
    const rid = ridDe(id);
    appareil(rid);
    modifier((l) => l.filter((x) => x.rid !== rid));
    effacerId(rid); fermer(rid);
    log('tuya : appareil retiré', rid);
  },
};

const CLE = 'Clé locale ou identifiant refusé par l\'appareil. La clé change à chaque nouvel appairage dans l\'application.';
const MESSAGES = {
  TY_ADRESSE: [400, ADRESSE_REFUSEE],
  TY_RESEAU: [502, 'Appareil Tuya injoignable : vérifiez son adresse et qu\'il est sous tension.'],
  TY_DELAI: [504, 'L\'appareil Tuya ne répond pas (délai dépassé).'],
  TY_CLE: [422, CLE],
  TY_TRAME: [502, 'Réponse inattendue de l\'appareil Tuya.'],
  TY_REFUS: [502, 'Commande refusée par l\'appareil.'],
  TY_SECRET: [409, 'Clé locale absente du serveur : retirez l\'appareil, puis ajoutez-le de nouveau.'],
};
export function erreur(e) { const c = e && e.code; return typeof c === 'string' && Object.hasOwn(MESSAGES, c) ? MESSAGES[c] : null; }
// FIN
