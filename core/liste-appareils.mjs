// @zone appareils equipements | Appareils ON/OFF et pièces de tous les adaptateurs : lecture (cache 1 s, pannes isolées), appareils masqués, commande, relecture, animation, commande de pièce
import { borne, log } from './outils.mjs';
import { estOnOff, estReel } from './modele.mjs';
import { sansCapacite } from './capacites.mjs';
import { gen, DELAI, enVol, panne, charger, adaptateurs, retrait, cachesEq, deX, hubUtilise, invalider, invaliderEquipements } from './registre-adaptateurs.mjs';
import { PRIORITE, envoyer, DELAI_FILE, nbEcritures, DELAI_ANIMATION } from './file-service.mjs';

// Cache par adaptateur : une seule lecture en vol par generation ; toute commande change de generation (la lecture suivante est fraiche).
// Isolation des pannes : chaque adaptateur a DELAI ms au plus ; lister() rend la liste des adaptateurs qui ont repondu, pannes() dit lesquels manquent
// [{adapter, libelle, motif}] (motif = traduction de l'adaptateur, jamais e.message). S'il ne reste alors aucun appareil ON/OFF reel
// (ex. hub injoignable, tous en echec) : « Hors ligne » (listerEtat, horsLigne), erreur levee par lister() seulement sans aucun simule ON/OFF. lister(id) : un seul adaptateur (erreur s'il echoue).
// Appareil rendu par un adaptateur : caps et state toujours des objets (un adaptateur qui les omet ne fait pas tomber les routes communes).
const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
// V2.3 : manifeste simule: true (source simulée) -> appareils marqués simule (jamais dans une commande native de pièce, ne masquent pas « Hors ligne » : estReel de core/modele.mjs) ; sinon le champ est retiré.
const normaliser = (l, x) => l.filter((d) => d && typeof d === 'object').map((d) => { const r = { ...d, caps: objet(d.caps), state: objet(d.state), adapter: x.id }; if (x.m.simule === true) r.simule = true; else delete r.simule; return r; });
const caches = new Map();
const enPanne = new Map(); // id -> { adapter, libelle, motif }
function listerUn(x) {
  const c = caches.get(x.id) || {};
  caches.set(x.id, c);
  if (c.liste && c.gen === gen && Date.now() - c.t < 1000) return Promise.resolve(c.liste);
  if (c.vol && c.volGen === gen) return c.vol;
  const g = gen;
  const p = borne(() => x.a.lister(), DELAI)
    .then((l) => { const r = normaliser(l, x); if (g === gen) { c.liste = r; c.gen = g; c.t = Date.now(); } return r; });
  c.volGen = g;
  return enVol(c, p);
}
function noter(x, e) {
  if (!e) { if (enPanne.delete(x.id)) log('adaptateur', x.id, ': rétabli'); return; }
  const p = panne(x, e);
  const avant = enPanne.get(x.id);
  if (!avant || avant.motif !== p.motif) log('adaptateur', x.id, ': en panne', e.code || e.name || '');
  enPanne.set(x.id, p);
}
export const pannes = () => [...enPanne.values()].map((p) => ({ ...p }));
// Etape ergonomie : pieces d'un hub en panne, telles qu'a sa derniere lecture reussie (memoire seulement, perdues au redemarrage du serveur) : l'accueil les garde, grisees.
const piecesVues = new Map(); // id de l'adaptateur -> Map(id de piece -> nom)
function noterPieces(id, l) { piecesVues.set(id, new Map(l.filter((d) => d.adapter === id && d.room && d.room.id).map((d) => [d.room.id, d.room.name]))); }
export const piecesEnPanne = () => [...enPanne.values()].flatMap((p) => [...(piecesVues.get(p.adapter) || new Map())].map(([id, name]) => ({ id, name, adapter: p.adapter, motif: p.motif })));
// Hubs employes (jeton present, hors retrait, simules compris) et combien sont en panne : etat de l'en-tete (« 1 hub sur 2 »)
export function etatHubs() {
  const l = adaptateurs.filter((x) => !retrait(x) && hubUtilise(x));
  return { total: l.length, panne: l.filter((x) => enPanne.has(x.id)).length };
}
// Identifiants uniques entre adaptateurs (CLAUDE.md) : un appareil sans identifiant (texte non vide) ou dont l'identifiant est deja rendu
// (par un adaptateur charge avant, ou deux fois par le meme) est retire de la liste, journal une fois par cas. Sans cela, il serait
// affiche deux fois et ses commandes iraient au premier appareil de meme identifiant (trouver()).
const signales = new Set();
function signaler(cle, ...msg) { if (!signales.has(cle) && signales.size < 1000) { signales.add(cle); log(...msg); } }
export function uniques(l) {
  const vus = new Map(), out = [];
  for (const d of l) {
    if (typeof d.id !== 'string' || !d.id) { signaler('sansid ' + d.adapter, 'adaptateur', d.adapter, ': appareil sans identifiant ignoré'); continue; }
    const p = vus.get(d.id);
    if (p !== undefined) { signaler('doublon ' + d.adapter + ' ' + d.id, 'adaptateur', d.adapter, ': identifiant', d.id, 'déjà rendu par', p + ', appareil ignoré'); continue; }
    vus.set(d.id, d.adapter);
    out.push(d);
  }
  return out;
}
// V2.3 etape simu-hors-ligne : listerEtat(adapter) -> {liste, horsLigne} ; horsLigne = erreur d'un adaptateur quand aucun appareil ON/OFF reel ne repond
// (« Hors ligne »), null sinon ; les appareils simules restent dans liste. lister() ne leve cette erreur que s'il ne reste aucun appareil ON/OFF du tout
// (simules compris) : un simule ne masque jamais « Hors ligne » (horsLigne, /api/status), mais reste commandable.
export async function listerEtat(adapter) {
  await charger();
  for (const x of adaptateurs) if (retrait(x)) noter(x, null); // hub en retrait : plus une panne
  const choisis = adaptateurs.filter((x) => (!adapter || x.id === adapter) && !retrait(x));
  const res = await Promise.allSettled(choisis.map(listerUn));
  const liste = [];
  let err = null;
  res.forEach((r, i) => {
    const e = r.status === 'rejected' ? (r.reason || new Error('lecture impossible')) : null;
    const x = choisis[i];
    noter(x, e);
    if (e) { if (!err) err = e; } else liste.push(...r.value);
  });
  const l = sansMasques(uniques(liste));
  res.forEach((r, i) => { if (r.status === 'fulfilled') noterPieces(choisis[i].id, l); });
  return { liste: l, horsLigne: err && !l.some((d) => estOnOff(d) && estReel(d)) ? err : null };
}
// V2.5 etape appareils-visibles (regle « Appareils visibles » de .claude/rules/equipements.md) : appareils masques, retires de lister(), listerEtat() et equipements() (donc de
// /api/devices, Tout OFF, pieces, scenes, animations, vue Appareils...) ; rien n'est change dans les hubs. Source posee par modules/appareils-visibles.mjs (fichier lu la-bas, jamais ici) :
// () -> {equipements: Set d'ids d'equipements, elements: Set d'ids d'elements notes a l'enregistrement} | null ; s'y ajoutent les elements actuels des equipements masques (cache des equipements).
// Etape appareils-enfants : equipement sans capacite utilisable (sansCapacite de core/capacites.mjs) masque par defaut, sauf s'il est dans affiches (Set, choix explicite) ; auto : Set de ces ids.
// Une piece qui contient un appareil masque n'est jamais commandee par la commande native du hub (pieceMasquee : pieceNative faux, Tout OFF un par un) : l'appareil masque n'est pas touche.
let sourceMasques = () => null;
export function poserSourceMasques(fn) { sourceMasques = typeof fn === 'function' ? fn : () => null; }
export const elementsDe = (e) => [...new Set([...(Array.isArray(e && e.elements) ? e.elements : []), ...(Array.isArray(e && e.capacites) ? e.capacites.map((c) => c && c.element) : [])]
  .filter((x) => (typeof x === 'string' && x) || typeof x === 'number').map(String))];
// Appareil jamais masquable : hub (famille posee par l'adaptateur) et elements systeme (a part, fenetre Hubs)
export const masquable = (e) => !!e && e.systeme !== true && e.famille !== 'hub';
const vides = new WeakMap(); // equipement lu -> sansCapacite (masques() est consulte a chaque lecture)
const vide = (e) => { if (!vides.has(e)) vides.set(e, sansCapacite(e)); return vides.get(e); };
export function masques() {
  let m = null;
  try { m = sourceMasques(); } catch (e) { m = null; }
  const choisis = m && m.equipements instanceof Set ? m.equipements : new Set(), affiches = m && m.affiches instanceof Set ? m.affiches : new Set();
  const equipements = new Set(choisis), elements = new Set(m && m.elements instanceof Set ? m.elements : []), auto = new Set();
  for (const c of cachesEq.values()) for (const e of c.liste || []) {
    if (!choisis.has(e.id)) {
      if (affiches.has(e.id) || !masquable(e) || !vide(e)) continue;
      auto.add(e.id); equipements.add(e.id);
    }
    elementsDe(e).forEach((x) => elements.add(x));
  }
  return equipements.size ? { equipements, elements, auto } : null;
}
export const estMasque = (id) => { const m = masques(); return !!m && (m.elements.has(String(id)) || m.equipements.has(String(id))); };
const piecesMasquees = new Map(); // adaptateur -> Set « piece|type » des pieces qui contiennent un appareil masque (derniere lecture)
function sansMasques(l) {
  const m = masques(), vus = new Map();
  const r = m ? l.filter((d) => {
    if (!m.elements.has(d.id)) return true;
    if (d.room && d.room.id) { if (!vus.has(d.adapter)) vus.set(d.adapter, new Set()); vus.get(d.adapter).add(d.room.id + '|' + d.type); }
    return false;
  }) : l;
  for (const a of new Set(l.map((d) => d.adapter))) piecesMasquees.set(a, vus.get(a) || new Set());
  return r;
}
export const pieceMasquee = (d) => !!(d && d.room && d.room.id && (piecesMasquees.get(d.adapter) || new Set()).has(d.room.id + '|' + d.type));
export async function lister(adapter) {
  const r = await listerEtat(adapter);
  if (r.horsLigne && !r.liste.some(estOnOff)) throw r.horsLigne;
  return r.liste;
}
// Pannes des adaptateurs reels (manifeste sans simule) : Tout OFF les signale en echec quand le vrai hub est hors ligne.
export const pannesReelles = () => pannes().filter((p) => { const x = adaptateurs.find((y) => y.id === p.adapter); return !(x && x.m.simule === true); });
export async function trouver(id, adapter) { return (await lister(adapter)).find((d) => d.id === id) || null; }
const de = (d) => deX(d).a;
// options (V2.4 etape scenes-modele, facultatif) : {transition: secondes entieres > 0} = fondu fait par la lampe (luminosite, couleur ; ON/OFF selon le hub), transmis tel quel a l'adaptateur.
export async function appliquer(d, set, priorite = PRIORITE.manuel, options) {
  const x = deX(d);
  invalider();
  await envoyer(x, d.id, priorite, () => { invalider(); return options ? x.a.appliquer(d, set, options) : x.a.appliquer(d, set); }, DELAI_FILE, nbEcritures(x, d, set));
}
export async function relire(d) {
  const a = de(d);
  invalider();
  if (a.relire) return { ...(await a.relire(d)), adapter: d.adapter };
  return trouver(d.id);
}
// Animations (V1.5) : l'adaptateur de cet appareil sait-il animer ? animer : une commande avec fondu (contrat ci-dessus) ; adaptateur sans animer : erreur.
export function peutAnimer(d) { const x = adaptateurs.find((y) => y.id === (d && d.adapter)); return !!(x && typeof x.a.animer === 'function'); }
export async function animer(d, cible, ms) {
  const a = de(d);
  if (typeof a.animer !== 'function') throw Object.assign(new Error('animation non gérée'), { appareil: true, motif: 'non animable' });
  const sortes = ['on', 'level', 'hue', 'kelvin'].filter((k) => cible && cible[k] !== undefined);
  if (sortes.length !== 1) throw new Error('animer : une seule valeur par écriture');
  invalider();
  await envoyer(deX(d), d.id, PRIORITE.animation, () => a.animer(d, cible, ms), DELAI_ANIMATION);
}
// Commande groupee native d'une piece (d0 = un appareil de la piece) ; leve une erreur si l'adaptateur ne sait pas faire.
// V2.3 etape simu-remplace : appareil reel dont l'adaptateur a une commande de piece native (sinon : commande un par un, Home Assistant ; modules/pieces.mjs)
// V2.5 etape appareils-visibles : piece qui contient un appareil masque du meme type : jamais native (l'appareil masque n'est pas touche)
export const pieceNative = (d) => { const x = adaptateurs.find((y) => y.id === (d && d.adapter)); return !!(x && typeof x.a.piece === 'function') && estReel(d) && !pieceMasquee(d); };
export async function piece(d0, type, set, priorite = PRIORITE.manuel) {
  const x = deX(d0), a = x.a;
  if (!a.piece) throw new Error('commande de pièce non gérée');
  invalider();
  await envoyer(x, 'piece:' + d0.room.id, priorite, () => { invalider(); return a.piece(d0.room.id, type, set); });
}
// Adaptateurs qui savent creer une piece (gestionPieces avec creer et deplacer, et pieces() pour relire).
export const gestionsPieces = () => adaptateurs.filter((x) => x.a.gestionPieces && typeof x.a.gestionPieces.creer === 'function' && typeof x.a.gestionPieces.deplacer === 'function' && typeof x.a.pieces === 'function' && !retrait(x))
  .map((x) => ({ id: x.id, m: x.m, g: x.a.gestionPieces, a: x.a,
    // V2.6 etape zones-ha : ecriture sur les pieces par la file du service (jamais renvoyee) ; relu() : equipements relus au prochain affichage (cache court oublie)
    ecrire: (fn) => envoyer(x, 'pieces', PRIORITE.manuel, () => borne(fn, DELAI_FILE)), relu: () => { invalider(); invaliderEquipements(x.id); } }));
// Pieces de tous les adaptateurs : DELAI ms au plus chacun, comme lister() ; un adaptateur en echec est ignore (journal), l'erreur n'est levee
// que si tous echouent.
export async function pieces() {
  await charger();
  const avec = adaptateurs.filter((x) => typeof x.a.pieces === 'function' && !retrait(x));
  const res = await Promise.allSettled(avec.map((x) => borne(() => x.a.pieces(), DELAI)));
  const liste = [];
  res.forEach((r, i) => {
    if (r.status === 'fulfilled') liste.push(...(Array.isArray(r.value) ? r.value : []));
    else log('adaptateur', avec[i].id, ': pièces illisibles', (r.reason && (r.reason.code || r.reason.name)) || '');
  });
  if (avec.length && res.every((r) => r.status === 'rejected')) throw res[0].reason || new Error('lecture impossible');
  return liste;
}
// FIN
