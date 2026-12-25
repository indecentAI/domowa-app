// @zone appareils equipements | File d'écritures par service d'adaptateur : priorités, cadence, FILE_OCCUPEE ; toute écriture passe par envoyer()
import { ajouterTraducteur } from './http.mjs';
import { creerFile } from './file.mjs';
import { cadencesChoisies } from './registre-adaptateurs.mjs';

// V2.3 etape file-commune (P2) : une file d'ecritures (creerFile de core/file.mjs) par service d'adaptateur ; toutes les ecritures y passent (appliquer, piece,
// animer, ecriture generique), une commande de piece ou une ecriture generique comptant pour une ecriture, un appliquer pour ecritures(d, set) de l'adaptateur
// s'il l'exporte (nombre de requetes envoyees au service, 1 a 4 ; DIRIGERA : une par valeur), sinon une. Plafond : cadence du manifeste (ecritures par seconde, 1 a 100 ;
// absente : CADENCE_DEFAUT). Priorite : Tout OFF, puis commandes manuelles (appareil, piece, lot, scenario, equipement), puis animations (qui gardent leur propre
// file : 4 par seconde, 0,5 s par lampe). Un envoi a la fois par cible, sans ecart minimal ; ecritures comptees jusqu'a la reponse (plafond tenu a l'arrivee). Entree pas envoyee a temps (DELAI_FILE ; animation : DELAI_ANIMATION) :
// jamais envoyee ensuite, rejet FILE_OCCUPEE (« Commande non envoyée : file occupée. ») ; aucune commande renvoyee.
export const PRIORITE = { toutOff: 3, manuel: 2, automatisation: 1.5, animation: 1 }; // etape auto-moteur : automatisations apres les commandes manuelles, avant les animations
export const CADENCE_DEFAUT = 10, DELAI_FILE = 10000, DELAI_ANIMATION = 1000;
const FILE_OCCUPEE = 'Commande non envoyée : file occupée.';
/** @typedef {import('./file.mjs').EntreeFile & {cle: string, n?: number, fn: () => unknown, ok: (v: unknown) => void, ko: (e: unknown) => void}} EntreeService */
/** @type {Map<string, import('./file.mjs').File<EntreeService>>} */
const files = new Map(); // id d'adaptateur -> file
export const cadenceDe = (m) => (m && Number.isInteger(m.cadence) && m.cadence >= 1 && m.cadence <= 100 ? m.cadence : CADENCE_DEFAUT);
// V2.4 etape serveur-sources : cadence choisie (reglerSources) toujours entre CADENCE_MIN (4 : un appliquer reserve jusqu'a 4 ecritures) et celle du manifeste, jamais au-dessus ;
// relue a chaque envoi (plafond fonction de creerFile)
export const CADENCE_MIN = 4;
export const cadenceEffective = (x) => { const max = cadenceDe(x.m), c = cadencesChoisies.get(x.id); return Number.isInteger(c) ? Math.max(Math.min(CADENCE_MIN, max), Math.min(c, max)) : max; };
ajouterTraducteur((e) => (e && e.code === 'FILE_OCCUPEE' ? [503, FILE_OCCUPEE] : null));
function fileDe(x) {
  let f = files.get(x.id);
  if (!f) {
    f = creerFile(/** @type {import('./file.mjs').OptionsFile<EntreeService>} */ ({
      plafond: () => cadenceEffective(x), ecart: 0, jusquaReponse: true, cleDe: (c) => c.cle, ecritures: (c) => c.n || 1,
      envoyer: (c) => { let p; try { p = Promise.resolve(c.fn()); } catch (e) { p = Promise.reject(e); } p.then(c.ok, c.ko); return p; },
      abandon: (c) => c.ko(Object.assign(new Error('file occupee'), { code: 'FILE_OCCUPEE' })),
    }));
    files.set(x.id, f);
  }
  return f;
}
// Ecriture fn() passee par la file du service x ; cle : cible ; rend le resultat de fn (ou son erreur, ou FILE_OCCUPEE). Mise en file synchrone : l'ordre des appels est garde.
// n : ecritures que fn envoie au service (reservees ensemble ; 1 par defaut).
export function envoyer(x, cle, priorite, fn, delai = DELAI_FILE, n = 1) {
  return new Promise((ok, ko) => { const now = Date.now(); fileDe(x).ajouter([{ cle, priorite, due: now, limite: now + delai, fn, ok, ko, n }]); });
}
export function nbEcritures(x, d, set) {
  if (typeof x.a.ecritures !== 'function') return 1;
  try { const n = x.a.ecritures(d, set); return Number.isInteger(n) && n >= 1 && n <= 4 ? n : 1; } catch (e) { return 1; }
}
// FIN
