// @zone equipements | Équipements de tous les adaptateurs : lecture (cache 5 s, sans secret), écriture générique, renommage, type sur le hub, historique, code d'appairage
import { borne, sleep } from './outils.mjs';
import { HttpError } from './http.mjs';
import { estConso, creerMemoireNombres, consoDe, DUREE_MS } from './historique.mjs';
import { definition, ENVELOPPES, groupe, secrete, composer, sansSecret, reservee, valider, sensible } from './capacites.mjs';
import { adaptateurs, retrait, cachesEq, DELAI, ID_ADAPTE, enVol, charger, panne, invalider } from './registre-adaptateurs.mjs';
import { PRIORITE, envoyer } from './file-service.mjs';
import { masques, estMasque } from './liste-appareils.mjs';

// Equipements (V2.1, contrat « Capacités », vue Equipements) : chaque adaptateur qui exporte equipements() et n'est pas en retrait, DELAI ms au plus, isolation des pannes
// comme lister() mais pannes rendues a part (jamais d'erreur levee : une liste vide et les pannes). Cache court par adaptateur (CACHE_EQUIP : un appel Home Assistant = /api/states
// + WebSocket), une seule lecture en vol ; la liste brute (codes d'appairage et donnees privees compris) reste en memoire seulement, jamais journalisee.
// Rendu : equipement {id, adapter, origine (nom du hub affiche), hub, idNatif, nom, type, piece, joignable, vu_le, elements, capacites (composees : absorbees puis triees, presentees), codes: [{element, cap, libelle}]
// (capacites secretes : jamais leur valeur), inconnues (nombre)}. Les donnees privees (localisation, coordonnees) restent pour l'ecran seulement.
export const CACHE_EQUIP = 5000;
// Adaptateur d'equipements (hors retrait) proprietaire d'un identifiant d'equipement, ou undefined.
export const proprietaire = (id) => adaptateurs.find((y) => typeof y.a.equipements === 'function' && !retrait(y) && String(id).startsWith(y.id + ':'));
export function equipUn(x, frais) {
  const c = cachesEq.get(x.id) || {};
  cachesEq.set(x.id, c);
  if (!frais && c.liste && Date.now() - c.t < CACHE_EQUIP) return Promise.resolve(c.liste);
  if (c.vol) return c.vol;
  const origine = String((x.a.hub && typeof x.a.hub.nom === 'string' && x.a.hub.nom) || x.m.libelle || x.id).slice(0, 40); // nom affiche (puce de la tuile)
  const p = borne(() => x.a.equipements(), DELAI).then((l) => {
    const r = (Array.isArray(l) ? l : []).filter((e) => e && typeof e === 'object' && typeof e.id === 'string' && ID_ADAPTE.test(e.id) && e.id.startsWith(x.id + ':')).map((e) => ({ ...e, adapter: x.id, origine: origine, ...(x.m.simule === true ? { simule: true } : {}) })).map((e) => typeHub(x, renommable(x, e)));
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
// Etape type-hub (contrat « Type sur le hub » de .claude/rules/equipements.md) : typeHub {choix: [{element, nom, type, options: [{code, libelle, avis}]}]} garde seulement si l'adaptateur exporte
// changerType ; {motif} : type qui ne se change pas, dit dans la carte « Catégorie » ; autre forme : retire.
function typeHub(x, e) {
  const { typeHub: t, ...reste } = e;
  if (!t || typeof t !== 'object') return reste;
  if (Array.isArray(t.choix) && t.choix.length && typeof x.a.changerType === 'function') return { ...reste, typeHub: { choix: t.choix } };
  return typeof t.motif === 'string' && t.motif ? { ...reste, typeHub: { motif: t.motif.slice(0, 200) } } : reste;
}
// Nom d'equipement saisi : texte sans caractere de controle, espaces repliees, 1 a 60 caracteres ; null = nom d'origine. Pur (banc/unitaires/equipement-nom.test.mjs).
const NOM_MAX = 60;
export function nomEquipement(n) {
  if (n === null) return null;
  if (typeof n !== 'string' || /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(n)) throw new HttpError(400, 'Nom invalide.');
  const t = n.replace(/\s+/g, ' ').trim();
  if (!t || [...t].length > NOM_MAX) throw new HttpError(400, 'Nom invalide : 1 à ' + NOM_MAX + ' caractères.');
  return t;
}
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
export async function equipementsDe(id, frais) {
  await charger();
  const x = adaptateurs.find((y) => y.id === id && typeof y.a.equipements === 'function' && !retrait(y));
  if (!x) return { equipements: [], panne: null };
  try {
    const l = await equipUn(x, frais), m = masques();
    return { equipements: l.filter((e) => !(m && m.equipements.has(e.id))).map(composerEquipement), panne: null };
  } catch (e) { return { equipements: [], panne: panne(x, e) }; }
}
// Contrat « Historique » (.claude/rules/historique.md) : un adaptateur exporte, au choix, serie(donnee, debut, fin, {n}) (hub qui garde l'historique de tout : Home Assistant) ou
// historique(demandes, debut, fin) (presence et etats en texte, 24 h) ; puissance et energie d'une source sans serie : memoire du coeur. Lecture seule, jamais journalisee.
// gardeHistorique(id d'equipement) facultatif : un adaptateur qui porte plusieurs hubs dit lesquels gardent tout (source simulee) ; absent : tous ceux d'un adaptateur a serie
const gardeTout = (x, id) => typeof x.a.serie === 'function' && (typeof x.a.gardeHistorique !== 'function' || (id !== undefined && x.a.gardeHistorique(id) === true));
export function sourceHistorique(id) { const x = proprietaire(id); return x ? (gardeTout(x, id) ? 'hub' : 'memoire') : null; }
const DELAI_SERIE = 17000; // plusieurs lectures du hub ; sous les 20 s du client
// d : donnee de suivables (core/historique.mjs) -> {source, points, genre?, unite?, pas?, total?, precedent?, tronque?} ; pas present : serie deja par pas
export async function serieDe(id, d, debut, fin, opts = {}) {
  await charger();
  const x = proprietaire(id), vide = { source: 'memoire', points: [] };
  if (!x) return vide;
  try {
    if (gardeTout(x, id)) return (await borne(() => x.a.serie(d, debut, fin, opts), DELAI_SERIE)) || vide;
    const cap = d.enveloppe || d.cap;
    if (estConso({ genre: d.cap })) return { source: 'memoire', points: conso.lire(cleConso(x, { element: d.element, cap, genre: d.cap }), d.cap, fin) };
    const l = typeof x.a.historique === 'function' ? await borne(() => x.a.historique([{ element: d.element, cap, genre: d.cap === 'presence' ? 'presence' : 'texte' }], Math.max(debut, fin - DUREE_MS), fin), DELAI) : [];
    return (Array.isArray(l) ? l : []).find((s) => s && s.element === d.element && s.cap === cap && Array.isArray(s.points)) || vide;
  } catch (e) { throw new HttpError(502, panne(x, e).motif); }
}
// Etape historique-conso (demande du 24/12) : puissance et energie notees a chaque lecture des equipements, en memoire vive seulement, pour les sources qui n'en gardent pas l'historique
// (adaptateur sans serie). entretenirConso (appelee chaque minute par modules/historique.mjs) relit une source qui mesure une consommation si personne ne l'a lue depuis 55 s ;
// source sans mesure : relue toutes les 30 min ; en echec : apres 5 min. Jamais une ecriture, jamais de journal.
const conso = creerMemoireNombres(), suiteConso = new Map(); // id d'adaptateur -> heure de la prochaine lecture
const cleConso = (x, d) => x.id + '|' + d.element + '|' + d.cap + '|' + d.genre;
function noterConso(x, l) {
  if (gardeTout(x)) return;
  let n = 0;
  for (const e of l) for (const c of Array.isArray(e.capacites) && !gardeTout(x, e.id) ? e.capacites : []) {
    const genre = consoDe(c);
    if (!genre || typeof c.element !== 'string') continue;
    n++;
    if (e.joignable === false || c.disponible === false) continue;
    const cle = cleConso(x, { element: c.element, cap: c.cap, genre });
    // amorce(element, genre, valeur, maintenant) facultatif -> [{t, v}] : 24 heures fictives d'une source simulee, a la premiere lecture
    if (typeof x.a.amorce === 'function' && !conso.connue(cle)) for (const p of x.a.amorce(c.element, genre, c.valeur, Date.now())) conso.noter(cle, p.v, p.t);
    conso.noter(cle, c.valeur);
  }
  suiteConso.set(x.id, Date.now() + (n ? 55000 : 30 * 60000));
}
export async function entretenirConso() {
  await charger();
  const l = adaptateurs.filter((x) => typeof x.a.equipements === 'function' && !gardeTout(x) && !retrait(x) && Date.now() >= (suiteConso.get(x.id) || 0));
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
// Ecriture generique (V2.1 etape ecriture-generique ; contrat « Capacités ») : une capacite d'un equipement, validee par son descripteur (valider : ecriture declaree,
// bornes, pas, options), commande sensible : confirm exige ; une commande a la fois par equipement (409 sinon) ; l'adaptateur traduit (ecrire(element, cap, valeur, descripteur) :
// sa liste fermee) ; relu 1 s apres (sans cache), jamais renvoye. -> equipement compose relu, ou null s'il a disparu. Adaptateur sans ecrire : 501.
// V2.2 ha-ouvrants : parametres d'une commande (options : code d'alarme ou de serrure, ton, volume, duree d'une sirene), objet plat de 4 cles au plus, valeurs texte (64 caracteres
// imprimables au plus), nombre fini ou booleen ; transmis tels quels a l'adaptateur (ecrire(element, cap, valeur, descripteur, options) : sa liste fermee les verifie) ; jamais gardes,
// journalises ni renvoyes (le code d'alarme est tape a chaque fois).
const enCours = new Set();
export const RELECTURE_MS = 1000;
// Une commande a la fois par equipement : 409 si une autre attend encore sa reponse (relecture comprise)
async function uneALaFois(id, fn) {
  if (enCours.has(id)) throw new HttpError(409, 'Une commande est déjà en cours : attendez sa réponse.');
  enCours.add(id);
  try { return await fn(); } finally { enCours.delete(id); }
}
// Equipement relu RELECTURE_MS apres une commande, sans cache ; null s'il a disparu
async function relu(x, id) {
  await sleep(RELECTURE_MS);
  const apres = (await equipUn(x, true)).find((y) => y.id === id);
  return apres ? composerEquipement(apres) : null;
}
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
  return uneALaFois(id, async () => {
    await envoyer(x, id, priorite, () => borne(() => x.a.ecrire(element, cap, v, c, o), DELAI)); // V2.3 file-commune : file du service
    return relu(x, id);
  });
}
// V2.5 etape equipement-nom : renommer un equipement dans son hub (renommerEquipement(idNatif, nom, equipement brut) de l'adaptateur ; nom valide par nomEquipement, null = nom d'origine,
// seulement si l'equipement en a un) ; equipement masque ou absent 404, adaptateur sans renommage 501, equipement non renommable 409 ; meme nom : rien n'est envoye. Par la file du service
// (priorite manuelle), une commande a la fois par equipement (uneALaFois) ; listes invalidees (vue Lumieres comprise) puis equipement relu 1 s apres -> equipement compose, ou null.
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
  return uneALaFois(id, async () => {
    await envoyer(x, id, PRIORITE.manuel, () => borne(() => x.a.renommerEquipement(e.idNatif, n, e), DELAI));
    invalider();
    return relu(x, id);
  });
}
// Etape type-hub : type d'un element dans son hub, parmi les choix annonces par l'equipement (relus) ; memes refus et meme file que renommerEquipement ; meme type : rien n'est envoye ; echec : listes
// invalidees aussi (une partie a pu etre faite) -> equipement relu, ou null.
export async function changerTypeEquipement(id, element, code) {
  await charger();
  const x = proprietaire(id), mq = masques();
  if (!x || (mq && mq.equipements.has(id) && !mq.auto.has(id))) throw new HttpError(404, 'Appareil inconnu.');
  if (typeof x.a.changerType !== 'function') throw new HttpError(501, 'Ce hub ne permet pas de changer le type de ses appareils.');
  return uneALaFois(id, async () => {
    const e = (await equipUn(x, true)).find((y) => y.id === id);
    if (!e) throw new HttpError(404, 'Appareil inconnu.');
    const c = ((e.typeHub && e.typeHub.choix) || []).find((y) => y.element === element);
    if (!c) throw new HttpError(409, (e.typeHub && e.typeHub.motif) || 'Le type de cet appareil ne se change pas.');
    if (!c.options.some((o) => o.code === code)) throw new HttpError(400, 'Type inconnu.');
    if (c.type === code) return composerEquipement(e);
    try { await envoyer(x, id, PRIORITE.manuel, () => borne(() => x.a.changerType(element, code), DELAI)); } finally { invalider(); }
    return relu(x, id);
  });
}
// FIN
