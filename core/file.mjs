// @zone socle | File d'ecritures commune (qualite 2026-11-12, socle de la proposition P2) : plafond d'ecritures par seconde (fenetre glissante d'1 s ; les ecritures d'un envoi sont reservees ensemble, chacune datee de son depart reel), un envoi a la fois par cible, ecart minimal entre deux envois a une meme cible, envoi en retard abandonne (jamais rattrape). Ne connait ni marque, ni type, ni animation : aujourd'hui utilisee par le seul moteur des animations.
// @ts-check (qualite 2026-11-28 : contrat verifie par tsc --checkJs, banc/LISEZMOI.md « Typage »)
// V2.3 etape file-commune : priorite? de l'entree (nombre, plus grand = d'abord ; absente = 0, ordre des instants prevus comme avant : une entree plus prioritaire passe
// devant, meme au plafond) ; ecart peut etre une fonction de l'entree (0 pour une commande manuelle). Une file par service : core/appareils.mjs (envoyer).
// jusquaReponse (file d'un service) : les ecritures d'un envoi comptent dans la fenetre jusqu'a sa reponse, datees de la reponse : le plafond tient aussi a l'arrivee au
// service (mesure du 28/11 : datees du depart, 16 ecritures arrivaient au hub en 1 s pour un plafond de 10, l'etablissement des connexions retardant les premieres).
// Entree de la file : objet libre portant due (instant prevu, ms) et limite (au-dela : abandon) ; cleDe(entree) donne sa cible (lampe), ecritures(entree) son nombre d'ecritures.
// envoyer(entree, marquer) part tout de suite (appel synchrone dans la pompe) et rend une promesse ; marquer(i) date le depart reel de l'ecriture n° i.
// La cible est liberee, et la pompe relancee, quand cette promesse se termine (reussite ou echec : l'erreur est a traiter par envoyer).

/**
 * Entree de la file : objet libre, la file ne lit que ces champs.
 * @typedef {object} EntreeFile
 * @property {number} due instant prevu (ms, horloge Date.now)
 * @property {number} limite au-dela : abandon, jamais envoyee
 * @property {number} [priorite] plus grand = d'abord (absente = 0)
 */
/**
 * @template {EntreeFile} E
 * @typedef {object} OptionsFile
 * @property {number | (() => number)} plafond ecritures par seconde au plus (fenetre glissante d'1 s) ; V2.4 etape serveur-sources : une fonction est relue a chaque envoi
 * @property {number | ((entree: E) => number)} ecart ecart minimal (ms) entre deux envois a une meme cible
 * @property {(entree: E) => string} cleDe cible de l'entree
 * @property {(entree: E) => number} ecritures nombre d'ecritures de l'envoi, reservees ensemble
 * @property {(entree: E, marquer: (i: number) => void) => (Promise<unknown> | unknown)} envoyer part tout de suite ; rend une promesse (ou une valeur)
 * @property {(entree: E) => void} [abandon] entree trop en retard, retiree sans envoi
 * @property {boolean} [jusquaReponse] ecritures comptees jusqu'a la reponse (file d'un service)
 */
/**
 * @template {EntreeFile} E
 * @typedef {object} File
 * @property {(entrees: E[]) => void} ajouter ajoute puis fait une passe de la pompe
 * @property {(pred: (entree: E) => boolean) => void} retirer retire sans envoyer ni compter abandonnees
 * @property {(pred: (entree: E) => boolean) => boolean} contient
 * @property {(cle: string) => boolean} occupe un envoi a cette cible est en cours
 * @property {(cle: string) => number} finDe instant de la derniere reponse a cette cible (0 : jamais)
 */

/**
 * @template {EntreeFile} E
 * @param {OptionsFile<E>} options
 * @returns {File<E>}
 */
export function creerFile({ plafond, ecart, cleDe, ecritures, envoyer, abandon = () => {}, jusquaReponse = false }) {
  /** @type {{t: number, vol: boolean}[]} */
  let fenetre = []; // ecritures de la derniere seconde (t : instant reel d'envoi, reserve a l'avance)
  /** @type {E[]} */
  let file = [];
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let pompeT;
  /** @type {Set<string>} */
  const vol = new Set();
  /** @type {Map<string, number>} */
  const dernier = new Map(), finEnvoi = new Map(); // cibles en cours d'envoi ; instant du dernier envoi et de sa reponse, par cible

  function pompe() {
    clearTimeout(pompeT); pompeT = undefined;
    const now = Date.now();
    fenetre = fenetre.filter((x) => x.vol || now - x.t < 1000);
    file = file.filter((c) => { if (c.limite >= now) return true; abandon(c); return false; });
    file.sort((a, b) => (b.priorite || 0) - (a.priorite || 0) || a.due - b.due); // V2.3 file-commune : priorite d'abord (absente = 0 : ordre des instants, comme avant)
    let attente = Infinity;
    for (const c of file.slice()) {
      if (c.due > now) { attente = Math.min(attente, c.due - now); continue; } // une entree plus prioritaire pas encore due ne bloque pas les autres
      const n = ecritures(c), k = cleDe(c);
      if (fenetre.length + n > (typeof plafond === 'function' ? plafond() : plafond)) { const libres = fenetre.filter((x) => !x.vol); if (libres.length) attente = Math.min(attente, Math.min(...libres.map((x) => x.t)) + 1000 - now); break; }
      if (vol.has(k)) continue; // la fin de l'envoi relance la pompe
      const d = dernier.get(k), e = typeof ecart === 'function' ? ecart(c) : ecart;
      if (d !== undefined && now - d < e) { attente = Math.min(attente, d + e - now); continue; }
      file.splice(file.indexOf(c), 1);
      partir(c, k, n, now);
    }
    if (file.length && attente < Infinity) pompeT = setTimeout(pompe, Math.max(10, attente + 1));
  }
  /** @param {E} c @param {string} k @param {number} n @param {number} now */
  function partir(c, k, n, now) {
    const places = Array.from({ length: n }, () => ({ t: now, vol: jusquaReponse }));
    vol.add(k); dernier.set(k, now); fenetre.push(...places);
    const marquer = (/** @type {number} */ i) => { if (places[i]) places[i].t = Date.now(); };
    let p;
    try { p = Promise.resolve(envoyer(c, marquer)); } catch (e) { p = Promise.reject(e); }
    const fin = () => { const t = Date.now(); if (jusquaReponse) for (const x of places) { x.vol = false; x.t = t; } vol.delete(k); finEnvoi.set(k, t); pompe(); };
    p.then(fin, fin);
  }

  return {
    // Ajoute une liste d'entrees, puis une seule passe de la pompe (meme appelee sans entree : elle recalcule son prochain reveil)
    ajouter(entrees) { for (const c of entrees) file.push(c); pompe(); },
    // Retire sans les envoyer (ni les compter abandonnees) les entrees choisies ; un envoi deja parti n'est pas touche
    retirer(pred) { file = file.filter((c) => !pred(c)); },
    contient: (pred) => file.some(pred),
    occupe: (k) => vol.has(k),
    // Instant de la derniere reponse d'un envoi a cette cible (0 : jamais)
    finDe: (k) => finEnvoi.get(k) || 0,
  };
}
// FIN
