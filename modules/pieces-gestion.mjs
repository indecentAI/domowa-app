// @zone pieces | Modification et suppression des pieces (contrat gestionPieces : modifier, supprimer, contenu ; registre local : core/pieces-registre.mjs ;
// contrat « Pièces » de .claude/rules/pieces.md ; aucun nom de marque) : POST /api/pieces/:id/modifier {adapter, nom, icone?, ajouter?, locaux?} et
// POST /api/pieces/:id/supprimer {adapter, confirm: true, destination?}. Piece du hub : chaque ecriture est envoyee une seule fois, jamais renvoyee ni defaite ;
// sans reponse claire, relecture ; une operation a la fois (verrou commun avec la creation). Une piece du hub n'est supprimee que vide : ses appareils
// (tous, telecommandes comprises) sont d'abord ranges dans la destination (une piece du hub), puis relus ; s'il en reste, rien n'est supprime ; ensuite
// plan retire de layout.json, supprimee_le dans pieces-creees.json. Piece locale (loc-...) : registre seulement ; un appareil du hub ajoute la cree dans
// le hub (nom, icone), l'id local devient celui du hub dans le rangement. Appareils independants (locaux : liste complete voulue) : registre seulement,
// ceux d'une piece supprimee vont dans la destination, sinon redeviennent sans piece. V2.6 etape zones-ha (demandes du 23/12/2026), hub ou un appareil peut n'etre dans aucune piece (gestionPieces.autres :
// zones de Home Assistant) : destination facultative, POST /api/pieces/retirer {adapter, appareils} (« Autres »), piece locale au nom d'une piece du hub fusionnee avec elle ; suppression : automatisations
// de l'application et du hub qui visent la piece annoncees (409 avec utilisations) tant que la demande ne porte pas alerte: true.
import { HttpError, describe } from '../core/http.mjs';
import { oublierVue, deplacerVue } from './pieces-vues.mjs';
import { log, borne, lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { charger, gestionsPieces, invalider } from '../core/appareils.mjs';
import { nomValide, MAX_NOM, cle, iconesDe, piecesValides, lire, contenu, peut, majNotes, listeIds, doublon, verifierIndependants, creerAuService, CORPS_PIECES, noter, raison, avecVerrou, relirePieces, deplacer, appareilsOnOff } from './pieces-creation.mjs';
import { lireRegistre, majRegistre, estLocale, independants } from '../core/pieces-registre.mjs';
import { moteur } from './automatisations-moteur.mjs';
import { remplacerPiece as remplacerAccueil } from './accueil.mjs';
import { ID_RE } from '../core/modele.mjs';

const maintenant = () => new Date().toISOString();
const pluriel = (n, mot) => n + ' ' + mot + (n > 1 ? 's' : '');

async function cibleDe(b, quoi) {
  await charger();
  const x = gestionsPieces().find((y) => y.id === b.adapter);
  if (!x || !peut(x)[quoi]) throw new HttpError(404, quoi === 'modifier' ? 'Modification de pièce non gérée.' : 'Suppression de pièce non gérée.');
  return x;
}
// Appareils et leur piece : tous si l'adaptateur le declare (contenu), sinon ses appareils ON/OFF
async function appareils(x) {
  return (await contenu(x)) || appareilsOnOff(x);
}
// Rangement de ids dans la piece (deplacer de pieces-creation.mjs) : relecture par appareils() -> {deplaces, echecs, relus}
const ranger = (x, piece, ids, nomDe) => deplacer(x, piece, ids, nomDe, () => appareils(x));
// Appareils independants rangés dans la piece id : vers la destination, sinon sans piece -> leur nombre
function reloger(r, id, destination) {
  let n = 0;
  for (const a of Object.keys(r.rangement)) if (r.rangement[a] === id) { n++; if (destination) r.rangement[a] = destination.id; else delete r.rangement[a]; }
  return n;
}
// Plan de la piece retire (layout.json) ; fichier illisible jamais reecrit
function oublierPlan(id) {
  const r = lireStrict('layout.json'), j = r.valeur; // V2.3 etape donnees-durables : lecture stricte (illisible : journal une fois, jamais reecrit)
  if (r.etat === 'absent') return;
  if (r.etat !== 'ok' || !j || typeof j !== 'object' || Array.isArray(j)) { signalerIllisible('layout.json'); return; }
  if (!Object.prototype.hasOwnProperty.call(j, id)) return;
  delete j[id];
  ecrireJson('layout.json', j);
}
// Dimensions de la piece retirees : pieces-volume.json (etape piece-volume) et plans.json (rapport d'une version precedente) ; fichier illisible jamais reecrit
function oublierDimensions(id) {
  for (const fichier of ['pieces-volume.json', 'plans.json']) {
    const r = lireStrict(fichier), j = r.valeur;
    if (r.etat === 'absent') continue;
    if (r.etat !== 'ok' || !j || typeof j !== 'object' || !j.pieces || typeof j.pieces !== 'object') { signalerIllisible(fichier); continue; }
    if (!Object.prototype.hasOwnProperty.call(j.pieces, id)) continue;
    delete j.pieces[id];
    ecrireJson(fichier, j);
  }
}

// Rangement complet des appareils independants d'une piece (registre) : « locaux » = liste voulue ; les autres de la piece redeviennent sans piece,
// sauf ceux qui ne sont pas visibles en ce moment (vus : ids rendus par les adaptateurs ; V1.7 : adaptateur en panne ou appareils masques, ex. cloud
// SmartThings injoignable) : le client ne les a pas vus, leur rangement est garde.
export function rangementComplet(r, piece, locaux, vus) {
  for (const a of Object.keys(r.rangement)) if (r.rangement[a] === piece && !locaux.includes(a) && vus.has(a)) delete r.rangement[a];
  for (const a of locaux) r.rangement[a] = piece;
}
// Lecture fraiche du hub pour une piece locale (doublons, promotion) : {pieces, appareils} ; vide sans hub
async function lireHub(x, quoi) {
  if (!x) return { pieces: [], appareils: [] };
  try { return await lire(x); } catch (e) { const [s, m] = describe(e); throw new HttpError(s, m + ' Rien n\'a été ' + quoi + '.'); }
}

// Qualite 2026-11-28 : modifier et supprimer decoupees en etapes nommees (comportement inchange) ; fonctions pures exportees pour les essais
// (pieceDe, changeDe, aRangerDe, nomsRanges, destinationLocale, destinationHub, resteMessage : banc/unitaires/pieces.test.mjs).

// Demande de modification lue et validee avant toute lecture du hub : {x (adaptateur ou null pour une piece locale sans hub), locale, nom, icone, ids, locaux}
async function lireModification(id, b) {
  const locale = estLocale(id);
  await charger();
  const x = locale ? (gestionsPieces().find((y) => y.id === b.adapter) || gestionsPieces()[0] || null) : await cibleDe(b, 'modifier');
  const nom = nomValide(b.nom);
  if (!nom) throw new HttpError(400, 'Nom invalide : 1 à ' + MAX_NOM + ' caractères.');
  const icone = b.icone === undefined || b.icone === null ? null : b.icone;
  if (icone !== null && (x ? !iconesDe(x).includes(icone) : !/^[a-z]{1,20}$/.test(String(icone)))) throw new HttpError(400, 'Icône inconnue.');
  const ids = listeIds(b.ajouter, 'd\'appareils');
  const locaux = b.locaux === undefined ? null : listeIds(b.locaux, 'd\'appareils indépendants');
  if (locale && ids.length && !x) throw new HttpError(404, 'Aucun hub pour y créer la pièce.');
  return { x, locale, nom, icone, ids, locaux };
}
// Piece modifiee, telle que lue (locale : registre ; du hub : lecture fraiche) -> {id, name, icone} ; 404 si elle a disparu
export function pieceDe(id, locale, locales, piecesHub) {
  const loc = locale ? locales.find((q) => q.id === id) : null;
  const p = locale ? (loc && { id, name: loc.nom, icone: loc.icone }) : piecesHub.find((q) => q.id === id);
  if (!p) throw new HttpError(404, 'Pièce introuvable : la liste a changé, rouvrez la fenêtre.');
  return p;
}
// Nom ou icone changes (icone null : celle du service gardee)
export const changeDe = (p, nom, icone) => nom !== p.name || (icone !== null && icone !== p.icone);
// Appareils du hub a deplacer : ceux qui ne sont pas deja dans la piece
export const aRangerDe = (ids, parId, hubId) => ids.filter((i) => !(parId.get(i).room && parId.get(i).room.id === hubId));
// Independants ranges, avec leur nom (verifierIndependants) ou leur id
export const nomsRanges = (locaux, par) => (locaux || []).map((i) => ({ id: i, nom: (par.get(i) || {}).nom || i }));

// Piece locale sans appareil du hub ajoute : registre seulement
async function modifierLocale(c, d, v) {
  const { id, nom, icone, locaux } = d;
  majRegistre((r) => {
    const q = r.locales.find((y) => y.id === id);
    q.nom = nom; if (icone !== null) q.icone = icone;
    if (locaux) rangementComplet(r, id, locaux, v.vus);
  }, v.hubIds);
  log('pieces : pièce locale modifiée');
  return c.envoyer(200, { piece: { id, nom, adapter: null, locale: true }, modifiee: v.change, confirmee: true, deplaces: [], echecs: [], ranges: nomsRanges(locaux, v.par), time: maintenant() });
}
// Reglages de la piece locale et ceux que sa piece du hub avait deja (etape meubles-gardes) : ceux du hub gardes, completes par les siens (cles absentes ; place ou hauteur de chaque appareil)
export function reunir(ancien, nouveau) {
  const objet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!objet(ancien) || !objet(nouveau)) return objet(nouveau) ? nouveau : ancien;
  return { ...ancien, ...nouveau, ...(objet(ancien.appareils) && objet(nouveau.appareils) ? { appareils: { ...ancien.appareils, ...nouveau.appareils } } : {}) };
}
// Reglages d'une piece locale repris sous l'identifiant du hub : plan et dimensions, accueil, automatisations, raccourcis ; un echec est journalise, jamais leve
function reprendre(ancien, nouveau) {
  const cleDans = (fichier, objet) => {
    const r = lireStrict(fichier), o = r.etat === 'ok' ? objet(r.valeur) : null;
    if (!o || typeof o !== 'object' || Array.isArray(o) || !Object.hasOwn(o, ancien)) return;
    o[nouveau] = reunir(o[ancien], o[nouveau]);
    delete o[ancien];
    ecrireJson(fichier, r.valeur);
  };
  for (const [quoi, fn] of /** @type {[string, () => unknown][]} */ ([['plan', () => cleDans('layout.json', (j) => j)], ['dimensions', () => cleDans('pieces-volume.json', (j) => j && j.pieces)], ['rapport', () => cleDans('plans.json', (j) => j && j.pieces)],
    ['accueil', () => remplacerAccueil(ancien, nouveau)], ['automatisations', () => moteur().remplacerPiece(ancien, nouveau)], ['raccourcis', () => deplacerVue(ancien, nouveau)]])) {
    try { fn(); } catch (e) { log('pieces :', quoi, 'non repris sous l\'identifiant du hub', raison(e)); }
  }
}
// Piece du hub de meme nom que la piece locale (sans accents, majuscules ni espaces en trop) : elle la rejoint au lieu d'etre creee en double (gestionPieces.autres seulement) ; sinon null
export const memeNom = (x, nom, pieces) => (x && x.g.autres && pieces.find((p) => cle(p.name) === cle(nom))) || null;
// Piece locale qui recoit un appareil du hub : creee dans le hub (nom, icone) ou jointe a sa piece de meme nom, puis registre (id local -> id du hub) -> {hubId, confirmee}
async function promouvoir(d, p, v) {
  const { x, id, nom, icone } = d;
  const ic = icone !== null ? icone : (iconesDe(x).includes(p.icone) ? p.icone : iconesDe(x)[0]);
  const q = memeNom(x, nom, v.avant.pieces), r = q ? { id: q.id, confirmee: true } : await creerAuService(x, nom, ic, v.avant.pieces);
  const hubId = r.id;
  if (!q) noter({ id: hubId, adapter: x.id, nom, cree_le: maintenant() });
  try {
    majRegistre((rg) => {
      rg.locales = rg.locales.filter((y) => y.id !== id);
      for (const a of Object.keys(rg.rangement)) if (rg.rangement[a] === id && !d.siens.includes(a)) rg.rangement[a] = hubId; // siens : ranges par le hub lui-meme, juste apres
    }, v.hubIds.concat(hubId));
  } catch (e) { log('pieces : registre local non mis à jour après la création dans le hub', raison(e)); }
  reprendre(id, hubId);
  return { hubId, confirmee: r.confirmee };
}
// Nom et icone d'une piece du hub : une seule demande ; sans reponse claire, relecture -> confirmee (false : confirmee par relecture)
async function renommerAuHub(x, id, nom, icone) {
  let confirmee = true;
  try { await x.ecrire(() => x.g.modifier(id, { nom, icone })); } catch (e) {
    log('pieces : modification', x.id, 'sans réponse claire', raison(e));
    const apres = await relirePieces(x);
    if (!apres) throw new HttpError(504, 'Résultat inconnu : vérifiez la pièce avant de réessayer.');
    const q = apres.find((r) => r.id === id);
    if (!(q && q.name === nom && (icone === null || q.icone === icone))) { const [s, m] = describe(e); throw new HttpError(s, 'La pièce n\'a pas été modifiée. ' + m); }
    confirmee = false;
  }
  majNotes((l) => { const n = l.find((y) => y.id === id && y.adapter === x.id); if (!n) return false; n.nom = nom; }, 'renommage');
  return confirmee;
}

async function modifier(c) {
  const id = c.m[1], b = await c.corps();
  const d = { id, siens: [], ...(await lireModification(id, b)) };
  const { x, locale, nom, icone, ids, locaux } = d;
  return avecVerrou(async () => {
    // 1. Lecture fraiche : rien n'est ecrit si elle echoue
    const avant = await lireHub(x, 'modifié');
    const p = pieceDe(id, locale, lireRegistre().locales, avant.pieces);
    const jointe = locale && ids.length ? memeNom(x, nom, avant.pieces) : null, pris = nom === p.name || jointe ? null : doublon(nom, avant.pieces, id); // nom garde : un doublon ancien n'empeche rien
    if (pris) throw new HttpError(409, 'Une pièce « ' + pris.slice(0, 60) + ' » existe déjà.');
    const parId = new Map(avant.appareils.map((a) => [a.id, a]));
    if (ids.some((i) => !parId.has(i))) throw new HttpError(400, 'Appareil inconnu : la liste a changé, rouvrez la fenêtre.');
    const par = await verifierIndependants(locaux || [], id);
    const vus = locaux ? new Set((await independants()).appareils.map((a) => a.id)) : null; // appareils independants visibles a l'instant
    const v = { avant, par, vus, hubIds: x ? avant.pieces.map((q) => q.id) : null, change: changeDe(p, nom, icone) };

    if (locale && !ids.length) return modifierLocale(c, d, v);
    // 2. Piece locale creee dans le hub, ou nom et icone changes
    let hubId = id, confirmee = true;
    const promue = locale;
    // Appareils du hub encore dans cette piece locale (version precedente) : ils y vont aussi
    if (promue && x.g.autres) d.siens = avant.appareils.filter((a) => a.room && a.room.id === id).map((a) => a.id);
    if (promue) ({ hubId, confirmee } = await promouvoir(d, p, v));
    else if (v.change) confirmee = await renommerAuHub(x, id, nom, icone);
    // 3. Appareils du hub ajoutes : un seul deplacement, jamais renvoye ni defait
    const aRanger = aRangerDe([...new Set(ids.concat(d.siens))], parId, hubId);
    const r = aRanger.length ? await ranger(x, hubId, aRanger, (i) => parId.get(i).name) : { deplaces: [], echecs: [] };
    // 4. Appareils independants (registre)
    let ranges = [];
    if (locaux) {
      try { majRegistre((rg) => rangementComplet(rg, hubId, locaux, vus), v.hubIds.concat(hubId)); ranges = nomsRanges(locaux, par); }
      catch (e) { r.echecs.push(...locaux.map((i) => ({ id: i, nom: (par.get(i) || {}).nom || i, motif: describe(e)[1] }))); }
    }
    log('pieces : pièce modifiée', x.id + (promue ? ' (pièce locale créée dans le hub)' : v.change ? (confirmee ? '' : ' (confirmée par relecture)') : ' (nom et icône inchangés)') + ',', r.deplaces.length + '/' + aRanger.length, 'appareil(s) ajouté(s)');
    c.envoyer(r.echecs.length ? 207 : 200, { piece: { id: hubId, nom, adapter: x.id }, modifiee: v.change || promue, confirmee, promue, ancienId: promue ? id : undefined, deplaces: r.deplaces, echecs: r.echecs, ranges, time: maintenant() });
  });
}

// Destination d'une piece locale supprimee (sans lecture du hub) : piece locale -> {id, nom} ; autre : null (a chercher dans le hub)
export function destinationLocale(locales, dest) {
  const l = locales.find((q) => q.id === dest);
  return l ? { id: l.id, nom: l.nom } : null;
}
// Destination d'une piece du hub supprimee : piece du hub ou locale (locale seulement si aucun appareil du hub a ranger) ; exigee s'il y en a, sauf autres (« Autres » permis)
export function destinationHub(pieces, locales, dest, dedans, autres = false) {
  let destination = null;
  if (dest !== null) {
    const d = pieces.find((q) => q.id === dest), l = locales.find((q) => q.id === dest);
    if (!d && !l) throw new HttpError(400, 'Pièce de destination introuvable : la liste a changé, rouvrez la fenêtre.');
    if (!d && dedans.length) throw new HttpError(400, 'Les appareils du hub ne peuvent aller que dans une pièce du hub.');
    destination = d ? { id: d.id, nom: d.name } : { id: l.id, nom: l.nom };
  }
  if (dedans.length && !destination && !autres) {
    if (pieces.length < 2) throw new HttpError(409, 'Pièce non vide et aucune autre pièce où ranger ses appareils : créez-en une d\'abord.');
    throw new HttpError(400, 'Choisissez la pièce où ranger ses ' + pluriel(dedans.length, 'appareil') + '.');
  }
  return destination;
}
// Message d'une suppression abandonnee : restent = appareils encore dans la piece (null : relecture impossible)
export const resteMessage = (restent) => (restent === null ? 'Rien n\'a été supprimé : relecture impossible après le déplacement.'
  : 'Rien n\'a été supprimé : ' + pluriel(restent, 'appareil') + ' ' + (restent > 1 ? 'restent' : 'reste') + ' dans la pièce.');

// Piece locale : registre seulement ; ses appareils independants vont dans la destination, sinon redeviennent sans piece
async function supprimerLocale(c, x, id, dest, reg) {
  const p = reg.locales.find((q) => q.id === id);
  if (!p) throw new HttpError(404, 'Pièce introuvable : la liste a changé, rouvrez la fenêtre.');
  let destination = null, hubIds = null, siens = [];
  if (dest !== null) {
    destination = destinationLocale(reg.locales, dest);
    if (!destination) {
      if (!x) throw new HttpError(400, 'Pièce de destination introuvable : la liste a changé, rouvrez la fenêtre.'); // V2.3 : aucun hub qui gère les pièces
      const h = await lireHub(x, 'supprimé');
      hubIds = h.pieces.map((q) => q.id);
      const q = h.pieces.find((y) => y.id === dest);
      if (!q) throw new HttpError(400, 'Pièce de destination introuvable : la liste a changé, rouvrez la fenêtre.');
      destination = { id: q.id, nom: q.name };
      if (x.g.autres) siens = h.appareils.filter((a) => a.room && a.room.id === id); // ranges par le hub lui-meme
    }
  }
  let n = 0;
  majRegistre((r) => {
    for (const a of siens) delete r.rangement[a.id];
    r.locales = r.locales.filter((y) => y.id !== id);
    n = reloger(r, id, destination) + siens.length;
  }, hubIds);
  log('pieces : pièce locale supprimée,', n, 'appareil(s) indépendant(s)', destination ? 'rangé(s) ailleurs' : 'sans pièce');
  const r = siens.length ? await ranger(x, destination.id, siens.map((a) => a.id), (i) => siens.find((a) => a.id === i).name) : { deplaces: [], echecs: [] };
  return c.envoyer(r.echecs.length ? 207 : 200, { piece: { id, nom: p.nom, adapter: null, locale: true }, supprimee: true, confirmee: true, destination, deplaces: r.deplaces, echecs: r.echecs, independants: n, time: maintenant() });
}
// Lecture fraiche (pieces et tous les appareils) : rien n'est ecrit si elle echoue -> {pieces, tous}
async function lireAvantSuppression(x) {
  try {
    invalider();
    if (typeof x.g.lire === 'function') { const r = await lire(x); return { pieces: r.pieces, tous: r.appareils.filter((a) => a.chezHub === (a.room && a.room.id)).map((a) => ({ id: a.id, nom: a.name, piece: a.chezHub })) }; } // sans ceux d'une piece locale
    const [pieces, tous] = await Promise.all([borne(() => x.a.pieces(), 10000).then(piecesValides), appareils(x)]);
    return { pieces, tous };
  } catch (e) { const [s, m] = describe(e); throw new HttpError(s, m + ' Rien n\'a été supprimé.'); }
}
// Suppression faite : plan oublie, trace dans pieces-creees.json, appareils independants dans la destination (sinon sans piece) -> leur nombre
function apresSuppression(x, id, destination, pieces) {
  x.relu();
  oublierPlan(id); oublierDimensions(id);
  oublierVue(id); // V2.3 étape pieces-vues-donnees : raccourcis de la pièce retirés (pieces-vues.json ; illisible : jamais réécrit)
  majNotes((l) => { const n = l.find((y) => y.id === id && y.adapter === x.id); if (!n) return false; n.supprimee_le = maintenant(); }, 'suppression');
  let n = 0;
  try {
    majRegistre((r) => { n = reloger(r, id, destination); },
      pieces.map((q) => q.id).filter((q) => q !== id));
  } catch (e) { log('pieces : registre local non mis à jour après la suppression', raison(e)); }
  return n;
}

// Automatisations qui visent la piece, avant sa suppression (demande du 23/12/2026) : celles de l'application (action « piece ») et, pour une piece du hub, celles que le hub declare (gestionPieces.utilisations)
// -> {liste: [{genre: automatisation | script, nom, ou}], illisible : tout n'a pas pu etre lu}
async function utilisations(x, id, locale) {
  const m = moteur(), liste = m.visant(id).map((r) => ({ genre: 'automatisation', nom: r.nom, ou: 'Domowa' }));
  let illisible = m.public().lisible === false;
  if (!locale && typeof x.g.utilisations === 'function') {
    try {
      const u = await borne(() => x.g.utilisations(id), 15000);
      for (const a of u.liste) liste.push({ genre: a.genre === 'script' ? 'script' : 'automatisation', nom: String(a.nom).slice(0, 80), ou: x.g.nom });
      if (u.illisible) illisible = true;
    } catch (e) { illisible = true; log('pieces : automatisations du hub illisibles', raison(e)); }
  }
  return { liste, illisible };
}
// « Autres » : appareils retires de leur piece du hub (gestionPieces.autres)
async function retirer(c) {
  const b = await c.corps(), ids = listeIds(b.appareils, 'd\'appareils');
  if (!ids.length) throw new HttpError(400, 'Aucun appareil à ranger.');
  await charger();
  const x = gestionsPieces().find((y) => y.id === b.adapter);
  if (!x || !x.g.autres) throw new HttpError(404, 'Le hub ne permet pas de retirer un appareil de sa pièce.');
  return avecVerrou(async () => {
    const parId = new Map((await lireHub(x, 'rangé')).appareils.map((a) => [a.id, a]));
    if (ids.some((i) => !parId.has(i))) throw new HttpError(400, 'Appareil inconnu : la liste a changé, rouvrez la fenêtre.');
    const l = ids.filter((i) => parId.get(i).room), r = l.length ? await ranger(x, null, l, (i) => parId.get(i).name) : { deplaces: [], echecs: [] };
    log('pieces : sans pièce', x.id + ',', r.deplaces.length + '/' + l.length, 'appareil(s)');
    c.envoyer(r.echecs.length ? 207 : 200, { deplaces: r.deplaces, echecs: r.echecs, time: maintenant() });
  });
}

async function supprimer(c) {
  const id = c.m[1], b = await c.corps();
  if (b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
  const locale = estLocale(id);
  await charger();
  const x = locale ? (gestionsPieces()[0] || null) : await cibleDe(b, 'supprimer');
  const dest = b.destination === undefined || b.destination === null ? null : b.destination;
  if (dest !== null && (typeof dest !== 'string' || !ID_RE.test(dest) || dest === id)) throw new HttpError(400, 'Pièce de destination invalide.');
  return avecVerrou(async () => {
    const reg = lireRegistre();
    if (b.alerte !== true) {
      const u = await utilisations(x, id, locale);
      if (u.liste.length || u.illisible) return c.envoyer(409, { error: 'Des automatisations visent cette pièce : confirmez la suppression.', utilisations: u.liste, illisible: u.illisible });
    }
    if (locale) return supprimerLocale(c, x, id, dest, reg);
    // 1. Lecture fraiche
    const { pieces, tous } = await lireAvantSuppression(x);
    const p = pieces.find((q) => q.id === id);
    if (!p) throw new HttpError(404, 'Pièce introuvable : la liste a changé, rouvrez la fenêtre.');
    const piece = { id, nom: p.name, adapter: x.id };
    const dedans = tous.filter((d) => d.piece === id);
    const destination = destinationHub(pieces, reg.locales, dest, dedans, x.g.autres === true);
    // 2. Appareils ranges dans la destination (une seule demande), puis relus : la piece doit etre vide, sinon rien n'est supprime
    let deplaces = [], echecs = [];
    if (dedans.length && destination) {
      const r = await ranger(x, destination.id, dedans.map((d) => d.id), (i) => dedans.find((d) => d.id === i).nom);
      deplaces = r.deplaces; echecs = r.echecs;
      const restent = !r.relus ? null : x.g.autres ? r.echecs.length : r.relus.filter((d) => d.piece === id).length;
      if (restent !== 0) {
        log('pieces : suppression', x.id, 'abandonnée, pièce non vide après le déplacement');
        return c.envoyer(207, { piece, supprimee: false, confirmee: true, destination, deplaces, echecs, time: maintenant(), message: resteMessage(restent) });
      }
    }
    // 3. Suppression : une seule demande ; sans reponse claire, relecture
    let confirmee = true;
    try { await x.ecrire(() => x.g.supprimer(id)); } catch (e) {
      log('pieces : suppression', x.id, 'sans réponse claire', raison(e));
      const apres = await relirePieces(x);
      const [s, m] = describe(e);
      if (!apres) return c.envoyer(504, { error: 'Résultat inconnu : vérifiez la liste des pièces avant de réessayer.', piece, supprimee: null, destination, deplaces, echecs, time: maintenant() });
      if (apres.some((q) => q.id === id)) {
        if (!deplaces.length) throw new HttpError(s, 'La pièce n\'a pas été supprimée. ' + m);
        return c.envoyer(207, { piece, supprimee: false, confirmee: true, destination, deplaces, echecs, message: 'La pièce n\'a pas été supprimée (ses appareils ont été rangés). ' + m, time: maintenant() });
      }
      confirmee = false;
    }
    // 4. Suppression faite
    const n = apresSuppression(x, id, destination, pieces);
    log('pieces : pièce supprimée', x.id + (confirmee ? '' : ' (confirmée par relecture)') + ',', deplaces.length, 'appareil(s) rangé(s) avant,', n, 'indépendant(s)');
    c.envoyer(200, { piece, supprimee: true, confirmee, destination, deplaces, echecs, independants: n, time: maintenant() });
  });
}

export const routes = [
  ['POST', '/api/pieces/retirer', retirer, { droit: 'admin', corps: CORPS_PIECES }],
  ['POST', /^\/api\/pieces\/([A-Za-z0-9_-]{1,80})\/modifier$/, modifier, { droit: 'admin', corps: CORPS_PIECES }],
  ['POST', /^\/api\/pieces\/([A-Za-z0-9_-]{1,80})\/supprimer$/, supprimer, { droit: 'admin' }],
];
// FIN
