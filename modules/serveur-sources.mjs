// @zone serveur | Sources du panneau « Serveur » (V2.4 etape serveur-sources, Admin) : GET /api/serveur/sources (vrais hubs : nom, configure, coupe, cadence choisie et maximale ; delai de lecture), POST /api/serveur/sources {id, coupe?, cadence?} | {delai} : donnees/sources.json, applique sans redemarrage par reglerSources de core/appareils.mjs (hub coupe : en pause, ni lu ni commande ; cadence entre CADENCE_MIN et celle du manifeste, jamais au-dessus ; delai de lecture 5 a 30 s). Regle « Serveur » de .claude/rules/serveur.md.
import { HttpError } from '../core/http.mjs';
import { lireStrict, ecrireJson, log } from '../core/outils.mjs';
import { hubs, reglerSources, cadenceDe, CADENCE_MIN, DELAI_DEFAUT, DELAI_MIN, DELAI_MAX } from '../core/appareils.mjs';

export const FICHIER = 'sources.json';
const vide = () => ({ coupes: [], cadences: {}, delai: DELAI_DEFAUT });
const sur = (f, d) => { try { return f(); } catch { return d; } };

// Lecture stricte : absent = defauts ; illisible ou mauvaise forme = defauts, jamais reecrit, ecritures refusees (409)
export function lireSources() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { ...vide(), lisible: true };
  const v = r.valeur;
  if (r.etat !== 'ok' || !v || typeof v !== 'object' || v.v !== 1 || !Array.isArray(v.coupes) || !v.cadences || typeof v.cadences !== 'object' || Array.isArray(v.cadences)) return { ...vide(), lisible: false };
  return { coupes: v.coupes.filter((x) => typeof x === 'string'), cadences: v.cadences, delai: Number.isInteger(v.delai) ? v.delai : DELAI_DEFAUT, lisible: true };
}

/** @param {{lire?: typeof lireSources, ecrire?: (nom: string, o: object) => void, sources?: () => {id: string, m: object, hub: object}[], regler?: typeof reglerSources, horloge?: () => number}} [d] */
export function creerSources(d = {}) {
  const lire = d.lire || lireSources, ecrire = d.ecrire || ecrireJson, regler = d.regler || reglerSources, horloge = d.horloge || Date.now;
  const sources = d.sources || (() => hubs().filter((x) => x.m.simule !== true && typeof x.hub.utilise === 'function'));
  function etat() {
    const r = lire();
    const l = sources().map((x) => {
      const max = cadenceDe(x.m), c = r.cadences[x.id];
      return { id: x.id, nom: String(x.hub.nom || x.id).slice(0, 60), configure: sur(() => x.hub.utilise() === true, false), coupe: r.coupes.includes(x.id), cadence: Number.isInteger(c) ? Math.max(Math.min(CADENCE_MIN, max), Math.min(c, max)) : max, cadence_min: Math.min(CADENCE_MIN, max), cadence_max: max };
    });
    return { sources: l, delai: Math.round(r.delai / 1000), delai_min: DELAI_MIN / 1000, delai_max: DELAI_MAX / 1000, delai_defaut: DELAI_DEFAUT / 1000, lisible: r.lisible, time: new Date(horloge()).toISOString() };
  }
  function changer(b) {
    if (!b || typeof b !== 'object' || (b.delai === undefined && typeof b.id !== 'string')) throw new HttpError(400, 'Réglage attendu.');
    const r = lire();
    if (!r.lisible) throw new HttpError(409, 'Fichier sources.json illisible : rien n\'a été enregistré.');
    const n = { coupes: r.coupes.slice(), cadences: { ...r.cadences }, delai: r.delai };
    let quoi;
    if (b.delai !== undefined) {
      if (!Number.isInteger(b.delai) || b.delai * 1000 < DELAI_MIN || b.delai * 1000 > DELAI_MAX) throw new HttpError(400, 'Délai de lecture : de ' + DELAI_MIN / 1000 + ' à ' + DELAI_MAX / 1000 + ' secondes.');
      n.delai = b.delai * 1000; quoi = 'délai de lecture ' + b.delai + ' s';
    } else {
      const x = sources().find((y) => y.id === b.id);
      if (!x) throw new HttpError(404, 'Source inconnue.');
      if (b.coupe !== undefined) {
        if (typeof b.coupe !== 'boolean') throw new HttpError(400, 'Réglage attendu.');
        n.coupes = n.coupes.filter((y) => y !== x.id); if (b.coupe) n.coupes.push(x.id);
        quoi = x.id + (b.coupe ? ' coupé' : ' rétabli');
      } else if (b.cadence !== undefined) {
        const max = cadenceDe(x.m), min = Math.min(CADENCE_MIN, max);
        if (!Number.isInteger(b.cadence) || b.cadence < min || b.cadence > max) throw new HttpError(400, 'Cadence : de ' + min + ' à ' + max + ' commandes par seconde.');
        if (b.cadence === max) delete n.cadences[x.id]; else n.cadences[x.id] = b.cadence;
        quoi = x.id + ' : cadence ' + b.cadence + ' par seconde';
      } else throw new HttpError(400, 'Réglage attendu.');
    }
    ecrire(FICHIER, { v: 1, coupes: n.coupes, cadences: n.cadences, delai: n.delai, change_le: new Date(horloge()).toISOString() });
    regler(n);
    log('sources : ' + quoi + ' depuis l\'application');
    return etat();
  }
  return { etat, changer };
}

reglerSources(lireSources()); // au chargement du module : coupures, cadences et delai appliques des le demarrage
let s = null;
const inst = () => s || (s = creerSources());
export const routes = [
  ['GET', '/api/serveur/sources', async () => inst().etat(), { droit: 'admin' }],
  ['POST', '/api/serveur/sources', async (c) => inst().changer(await c.corps()), { droit: 'admin' }],
];
// FIN
