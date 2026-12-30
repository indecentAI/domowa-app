// @zone equipements | Historique d'un equipement (contrat « Historique » de .claude/rules/historique.md, demande du 30/12) : lecture a la demande, rien n'est ecrit ni journalise.
// GET /api/equipements/:id/historique (Usage) -> {id, complet (hub qui garde tout, au-dela de 24 h), donnees: [{cle, genre: detection | etat | mesure | compteur, libelle, cap, type, unite?, options?, valeur, technique?}], time} : donnees suivies.
// GET /api/equipements/:id/historique/serie?donnee=<cle>&periode=derniers|24h|3j|1s|1m|3m|6m|1a|tout (n=5 a 200 pour derniers) ou &de=<ms>&a=<ms> -> {id, cle, genre, unite?, periode, debut, fin, depuis
// (premiere donnee connue, si elle est apres le debut), source: hub | memoire, tronque, points, pas?, total?, precedent?} ; heures en ms. detection, etat : points {t, v, i?, a?} ; mesure : {t, v
// moyenne, b, m} ; compteur : {t, v}, total et precedent (total de la periode d'avant, si elle est entiere) ; v null : inconnu. Capacite masquee ou reservee (Usage) : jamais rendue.
import { HttpError } from '../core/http.mjs';
import { roleDemande } from '../core/routeur.mjs';
import { equipements, serieDe, sourceHistorique, entretenirConso } from '../core/appareils.mjs';
import { suivables, fenetre, derniers, parPas, PERIODES, DEBUT_TOUT, MAX_SERIE, DUREE_MS } from '../core/historique.mjs';
import { lireMasques, masquerTous } from './capacites-masquees.mjs';

const N_MAX = 200;
// Pur : parametres de la requete -> {periode, debut, fin, n} ; HttpError 400 sinon
export function periodeDe(q, genre, maintenant) {
  if (q.has('de') || q.has('a')) {
    const de = Number(q.get('de')), a = Math.min(Number(q.get('a')), maintenant);
    if (!q.get('de') || !q.get('a') || !Number.isInteger(de) || !Number.isInteger(a) || de < DEBUT_TOUT || de >= a) throw new HttpError(400, 'Période invalide.');
    return { periode: 'dates', debut: de, fin: a, n: null };
  }
  const p = q.get('periode') || '24h', evenements = genre === 'detection' || genre === 'etat';
  if (p === 'derniers' && evenements) {
    const n = Number(q.get('n') || 5);
    if (!Number.isInteger(n) || n < 1 || n > N_MAX) throw new HttpError(400, 'Nombre invalide.');
    return { periode: p, debut: DEBUT_TOUT, fin: maintenant, n };
  }
  if (p === 'tout') return { periode: p, debut: DEBUT_TOUT, fin: maintenant, n: null };
  if (!Object.hasOwn(PERIODES, p)) throw new HttpError(400, 'Période invalide.');
  return { periode: p, debut: maintenant - PERIODES[p], fin: maintenant, n: null };
}
// Pur : serie de l'adaptateur (points bruts, ou deja par pas) -> reponse
export function presenter(d, s, p) {
  const r = { cle: d.cle, genre: s.genre || d.genre, ...(s.unite || d.unite ? { unite: s.unite || d.unite } : {}), periode: p.periode, debut: p.debut, fin: p.fin, depuis: null, source: s.source === 'hub' ? 'hub' : 'memoire', tronque: s.tronque === true };
  if (r.genre === 'mesure' || r.genre === 'compteur') {
    const x = s.pas ? s : parPas(s.points, p.debut, p.fin, r.genre), connu = x.points.find((y) => y.v !== null);
    Object.assign(r, { pas: x.pas, points: x.points });
    if (r.genre === 'compteur') Object.assign(r, { total: x.total === undefined ? null : x.total, precedent: typeof x.precedent === 'number' ? x.precedent : null });
    if (connu && connu.t > p.debut + x.pas) r.depuis = connu.t;
    if (p.periode === 'tout') r.debut = connu ? connu.t : p.fin - DUREE_MS;
    return r;
  }
  const f = fenetre(s.points, p.debut, p.fin, MAX_SERIE), p0 = f.points[0];
  Object.assign(r, { points: f.points, tronque: r.tronque || f.tronque });
  if (p0 && p0.t > p.debut + 1000) r.depuis = p0.t;
  if (p.n) {
    const x = derniers(f.points, r.genre, p.n, p.fin);
    Object.assign(r, { points: x.points, debut: x.debut, fin: x.fin, depuis: x.complet ? null : r.depuis, complet: x.complet, tronque: r.tronque && !x.complet });
  } else if (p.periode === 'tout') r.debut = p0 ? p0.t : p.fin - DUREE_MS;
  return r;
}
// Etape historique-conso : lecture chaque minute des sources qui mesurent une consommation sans en garder l'historique (memoire du coeur) ; ne retient pas l'arret du serveur
const minuteur = setInterval(() => { entretenirConso().catch(() => {}); }, 60000);
minuteur.unref();

// Donnees suivies d'un equipement deja masque (capacites decochees retirees)
export const donneesDe = (e, admin) => { const source = sourceHistorique(e.id); return source ? suivables(e.capacites, { admin, complet: source === 'hub' }) : []; };
async function lire(c) {
  let id;
  try { id = decodeURIComponent(c.m[1]); } catch (e) { throw new HttpError(400, 'Appareil invalide.'); }
  const r = await equipements(false), e = masquerTous(r.equipements, lireMasques().masques).find((x) => x.id === id);
  if (!e) throw new HttpError(404, 'Appareil inconnu.');
  return { id, complet: sourceHistorique(id) === 'hub', donnees: donneesDe(e, roleDemande(c.req) === 'admin') };
}
export const routes = [
  ['GET', /^\/api\/equipements\/([^/]{1,220})\/historique$/, async (c) => {
    const { id, complet, donnees } = await lire(c);
    return { id, complet, donnees: donnees.map(({ element, enveloppe, ...d }) => d), time: new Date().toISOString() };
  }],
  ['GET', /^\/api\/equipements\/([^/]{1,220})\/historique\/serie$/, async (c) => {
    const { id, donnees } = await lire(c), q = new URL(String(c.req.url), 'http://x').searchParams, d = donnees.find((x) => x.cle === q.get('donnee'));
    if (!d) throw new HttpError(404, 'Donnée inconnue.');
    const p = periodeDe(q, d.genre, Date.now());
    return { id, ...presenter(d, await serieDe(id, d, p.debut, p.fin, { n: p.n }), p), time: new Date().toISOString() };
  }],
];
// FIN
