// @zone shelly | Adaptateur Shelly (Gen2+, HTTP local ; règle « Shelly » de .claude/rules/ajout.md) : appareils ajoutés depuis l'écran « Ajouter un appareil » (contrat « Ajout d'appareils » :
// export ajout), lus par Shelly.GetStatus (un appel par appareil, partagé 1 s entre lister et equipements ; injoignable : appareil marqué injoignable, jamais une panne de la source),
// commandés par Switch.Set {id, on} (appliquer, ecrire : seule capacité écrivable, onoff) ; lampes et prises selon l'usage choisi ; rangement dans les pièces locales (contrat « Pièces ») ;
// renommer = nom local (registre). Interface : core/appareils.mjs. Étape shelly-https : Shelly en HTTPS (firmware 2.0+ de l'UE), vérifié par la chaîne de confiance Shelly collée
// par l'utilisateur (routes /api/shelly/confiance, client.mjs).
import { HttpError } from '../../core/http.mjs';
import { log, borne, nouvelId } from '../../core/outils.mjs';
import { privee, rechercherMdns, ADRESSE_REFUSEE } from '../../core/reseau.mjs';
import { lireRegistre as lirePieces } from '../../modules/pieces-registre.mjs';
import { info, rpc, ha1De, oublierNonce, lireConfiance, ecrireConfiance } from './client.mjs';
import { versModele, versEquipement, elementDe, elementId, sorties, USAGES, RID_RE } from './modele.mjs';
import { lire, modifier, ecrireHa1, lireHa1, effacerHa1, MAX_APPAREILS } from './registre.mjs';

const LECTURE = 3000;
// États lus (mémoire) : rid -> {t, status | null, vol, vu}
const etats = new Map();
function etatDe(a, frais) {
  const e = etats.get(a.rid) || {};
  etats.set(a.rid, e);
  if (!frais && e.t && Date.now() - e.t < 1000) return Promise.resolve(e.status);
  if (e.vol) return e.vol;
  e.vol = rpc(a.adresse, 'Shelly.GetStatus', null, { ha1: a.mdp ? lireHa1(a.rid) : null, delai: LECTURE })
    .then((s) => { e.status = s && typeof s === 'object' ? s : null; if (e.status) e.vu = new Date().toISOString(); return e.status; })
    .catch((x) => { e.status = null; if (e.code !== (x && x.code)) log('shelly : appareil', a.rid, 'injoignable (' + String((x && x.code) || 'erreur') + ')'); e.code = x && x.code; return null; })
    .finally(() => { e.t = Date.now(); e.vol = null; });
  return e.vol;
}
const salle = () => { const r = lirePieces(), loc = new Map(r.locales.map((p) => [p.id, p.nom])); return (id) => { const p = r.rangement[id]; return p && loc.has(p) ? { id: p, name: loc.get(p) } : null; }; };

export async function lister() {
  const l = lire().appareils, s = salle(), res = [];
  const st = await Promise.all(l.map((a) => etatDe(a, false)));
  l.forEach((a, i) => {
    for (const n of (st[i] ? sorties(st[i]) : a.sorties)) { const d = versModele(a, st[i], n, s(elementId(a.rid, n))); if (d) res.push(d); }
  });
  return res;
}
export async function relire(d) {
  const e = elementDe(d && d.id), a = e && lire().appareils.find((x) => x.rid === e.rid);
  if (!a) throw new HttpError(404, 'Appareil inconnu.');
  const st = await etatDe(a, true);
  return versModele(a, st, e.n, salle()(d.id));
}
export async function equipements() {
  const l = lire().appareils, s = salle();
  const st = await Promise.all(l.map((a) => etatDe(a, false)));
  return l.map((a, i) => versEquipement(a, st[i], s(elementId(a.rid, (st[i] ? sorties(st[i]) : a.sorties)[0] || 0)), (etats.get(a.rid) || {}).vu || null));
}
// Commande : Switch.Set {id, on} (documentation « Switch ») ; une écriture, jamais renvoyée
async function poser(element, on) {
  const e = elementDe(element), a = e && lire().appareils.find((x) => x.rid === e.rid);
  if (!a) throw new HttpError(404, 'Appareil inconnu.');
  await rpc(a.adresse, 'Switch.Set', { id: e.n, on: on === true }, { ha1: a.mdp ? lireHa1(a.rid) : null, delai: LECTURE });
  const x = etats.get(a.rid); if (x) x.t = 0;
}
export async function appliquer(d, set) { if (set && typeof set.on === 'boolean') await borne(() => poser(d.id, set.on), 6000); }
export async function ecrire(element, cap, valeur) {
  if (cap !== 'onoff') throw new HttpError(400, 'Commande non prise en charge.');
  await poser(element, valeur);
}
export async function renommerEquipement(rid, nom) {
  if (nom === null) throw new HttpError(400, 'Pas de nom d\'origine pour cet appareil.');
  if (!lire().appareils.some((a) => a.rid === rid)) throw new HttpError(404, 'Appareil inconnu.');
  modifier((l) => l.map((a) => (a.rid === rid ? { ...a, nom } : a)));
}
// Rangement dans les pièces locales (contrat « Pièces ») : une sortie = un appareil rangeable
export const rangement = {
  nom: 'Shelly',
  appareils: async () => lire().appareils.flatMap((a) => a.sorties.map((n) => ({ id: elementId(a.rid, n), nom: a.sorties.length > 1 ? a.nom + ' · Sortie ' + (n + 1) : a.nom, genre: 'Shelly' }))),
};

// Contrat « Ajout d'appareils » (modules/ajout.mjs)
async function identifier(adresse) {
  let i;
  try { i = await info(adresse, { delai: 3000 }); } catch (e) { if (e && (e.code === 'SH_PAS_SHELLY' || e.code === 'SH_RESEAU' || e.code === 'SH_DELAI')) return null; const m = erreur(e); throw m ? new HttpError(m[0], m[1]) : e; }
  if (!i || typeof i.id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(i.id)) return null;
  if (!Number.isInteger(i.gen) || i.gen < 2) throw new HttpError(422, 'Shelly de première génération : pas pris en charge.');
  const r = lire().appareils;
  return { nom: (typeof i.name === 'string' && i.name.trim() ? i.name.trim() : String(i.app || i.model || 'Shelly')).slice(0, 60), modele: String(i.model || i.app || '').slice(0, 60), motDePasse: i.auth_en === true, connu: r.some((a) => a.appareil === i.id || a.adresse === adresse), _info: i };
}
export const ajout = {
  nom: 'Shelly',
  async rechercher({ signal } = {}) {
    const l = await rechercherMdns('shelly', { signal });
    const r = lire().appareils;
    return l.map((x) => ({ adresse: x.adresse, nom: x.nom || 'Shelly', modele: 'Shelly', connu: r.some((a) => a.adresse === x.adresse) }));
  },
  async identifier(adresse) { const r = await identifier(adresse); if (!r) return null; const { _info, ...v } = r; return v; },
  // {adresse, motDePasse?} -> {equipement, sorties: [{element, nom, usage}]} ; mot de passe : jamais gardé (ha1 seulement), journalisé ni renvoyé
  async ajouter({ adresse, motDePasse }) {
    if (!privee(adresse)) throw new HttpError(400, ADRESSE_REFUSEE);
    const reg = lire();
    if (!reg.lisible) throw new HttpError(409, 'Fichier shelly.json illisible : rien n\'a été enregistré.');
    if (reg.appareils.length >= MAX_APPAREILS) throw new HttpError(409, MAX_APPAREILS + ' Shelly au plus.');
    const id = await identifier(adresse);
    if (!id) throw new HttpError(404, 'Aucun Shelly ne répond à cette adresse.');
    if (id.connu) throw new HttpError(409, 'Ce Shelly est déjà ajouté.');
    const i = id._info;
    const mdp = typeof motDePasse === 'string' && motDePasse ? motDePasse : null;
    if (i.auth_en === true && !mdp) throw new HttpError(400, 'Ce Shelly est protégé : saisissez son mot de passe.');
    if (mdp && mdp.length > 200) throw new HttpError(400, 'Mot de passe trop long.');
    const ha1 = i.auth_en === true ? ha1De(i.id, mdp) : null;
    oublierNonce(adresse);
    const [status, cfg] = await Promise.all([rpc(adresse, 'Shelly.GetStatus', null, { ha1 }), rpc(adresse, 'Shelly.GetConfig', null, { ha1 }).catch(() => null)]);
    const ns = sorties(status);
    if (!ns.length) throw new HttpError(422, 'Ce Shelly n\'a pas de sortie ON / OFF : pas encore pris en charge.');
    const noms = {};
    for (const n of ns) { const c = cfg && cfg['switch:' + n]; if (c && typeof c.name === 'string' && c.name.trim()) noms[n] = c.name.trim().slice(0, 40); }
    const nomApp = (cfg && cfg.sys && cfg.sys.device && typeof cfg.sys.device.name === 'string' && cfg.sys.device.name.trim()) || id.nom;
    const rid = nouvelId().replace(/[^a-z0-9]/g, '').slice(0, 20);
    if (!RID_RE.test(rid)) throw new Error('identifiant local invalide');
    if (ha1) ecrireHa1(rid, ha1);
    try {
      modifier((l) => l.concat([{ rid, adresse, appareil: i.id, nom: String(nomApp).slice(0, 60), modele: id.modele, gen: i.gen, ver: typeof i.ver === 'string' ? i.ver : null, sorties: ns, usages: {}, noms, mdp: !!ha1, ajoute_le: new Date().toISOString() }]));
    } catch (e) { effacerHa1(rid); throw e; }
    log('shelly : appareil ajouté', rid, '(' + ns.length + ' sortie(s))');
    return { equipement: 'shelly:' + rid, nom: String(nomApp).slice(0, 60), sorties: ns.map((n) => ({ element: elementId(rid, n), nom: noms[n] || (ns.length > 1 ? 'Sortie ' + (n + 1) : String(nomApp).slice(0, 60)), usage: 'appareil' })) };
  },
  // Usage d'une sortie (rôle de onoff) : eclairage | prise | appareil
  async usage(rid, element, usage) {
    const e = elementDe(element);
    if (!e || e.rid !== rid || !USAGES.includes(usage)) throw new HttpError(400, 'Usage invalide.');
    if (!lire().appareils.some((a) => a.rid === rid && a.sorties.includes(e.n))) throw new HttpError(404, 'Appareil inconnu.');
    modifier((l) => l.map((a) => (a.rid === rid ? { ...a, usages: { ...a.usages, [e.n]: usage } } : a)));
  },
  usages: (rid) => { const a = lire().appareils.find((x) => x.rid === rid); return a ? a.sorties.map((n) => ({ element: elementId(rid, n), usage: (a.usages && a.usages[n]) || 'appareil' })) : null; },
  async retirer(rid) {
    if (!lire().appareils.some((a) => a.rid === rid)) throw new HttpError(404, 'Appareil inconnu.');
    modifier((l) => l.filter((a) => a.rid !== rid));
    effacerHa1(rid); etats.delete(rid);
    log('shelly : appareil retiré', rid);
  },
};

const MESSAGES = {
  SH_ADRESSE: [400, ADRESSE_REFUSEE],
  SH_RESEAU: [502, 'Shelly injoignable : vérifiez son adresse et qu\'il est sous tension.'],
  SH_DELAI: [504, 'Le Shelly ne répond pas (délai dépassé).'],
  SH_HTTPS: [422, 'Ce Shelly impose HTTPS : ajoutez d\'abord la chaîne de confiance Shelly.'],
  SH_TLS: [502, 'Certificat du Shelly refusé : il n\'est pas signé par la chaîne de confiance Shelly enregistrée.'],
  SH_CONFIANCE_CLE: [400, 'Clé privée refusée : collez seulement les certificats de la chaîne de confiance.'],
  SH_CONFIANCE_PEM: [400, 'Aucun certificat lisible (de 1 à 8 blocs BEGIN CERTIFICATE attendus).'],
  SH_CONFIANCE_CA: [400, 'Ce certificat n\'est pas une autorité de certification : collez la chaîne de confiance Shelly.'],
  SH_CONFIANCE_EXPIRE: [400, 'Certificat expiré : collez la chaîne de confiance Shelly à jour.'],
  SH_CONFIANCE_ILLISIBLE: [409, 'Fichier shelly-confiance.json illisible : rien n\'a été enregistré.'],
  SH_MDP: [400, 'Ce Shelly est protégé : saisissez son mot de passe.'],
  SH_MDP_FAUX: [422, 'Mot de passe du Shelly refusé.'],
  SH_PAS_SHELLY: [404, 'Aucun Shelly ne répond à cette adresse.'],
  SH_TROP: [502, 'Réponse du Shelly trop longue.'],
  SH_HTTP: [502, 'Réponse inattendue du Shelly.'],
  SH_REFUS: [502, 'Commande refusée par le Shelly.'],
};
const traduire = (e) => { const m = erreur(e); return m ? new HttpError(m[0], m[1]) : e; };
const etatConfiance = () => { const c = lireConfiance(); return { presente: !!c.pem, lisible: c.lisible, certificats: c.certificats, time: new Date().toISOString() }; };
// Routes propres (Admin) : chaîne de confiance Shelly (certificats publics des autorités Shelly, jamais une clé), 16 Ko au plus
export const routes = [
  // -> {presente, lisible, certificats: [{sujet, expire}], time}
  ['GET', '/api/shelly/confiance', async () => etatConfiance(), { droit: 'admin' }],
  // {pem} (texte PEM collé) ou {effacer: true} -> même forme que GET
  ['POST', '/api/shelly/confiance', async (c) => {
    const b = await c.corps();
    if (b && b.effacer === true) { try { ecrireConfiance(null); } catch (e) { throw traduire(e); } log('shelly : chaîne de confiance effacée'); return etatConfiance(); }
    if (!b || typeof b.pem !== 'string' || b.pem.length > 16000) throw new HttpError(400, 'Chaîne de confiance attendue (16 Ko au plus).');
    try { ecrireConfiance(b.pem); } catch (e) { throw traduire(e); }
    log('shelly : chaîne de confiance enregistrée');
    return etatConfiance();
  }, { droit: 'admin', corps: 20000 }],
];
export function erreur(e) { const c = e && e.code; return typeof c === 'string' && Object.hasOwn(MESSAGES, c) ? MESSAGES[c] : null; }
// FIN
