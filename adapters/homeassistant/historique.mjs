// @zone homeassistant equipements | Historique de Home Assistant (contrat « Historique » de .claude/rules/historique.md) : serie(d, debut, fin, {n, etat}) d'une donnee d'un equipement.
// 1. Mesure ou compteur d'un capteur (sensor) : statistiques longues (registre.mjs, lireStatistiques), gardees sans limite par Home Assistant ; pas de 5 min, 1 heure ou 1 jour (pasPour).
// 2. Tout le reste, ou capteur sans statistiques : etats enregistres (10 jours par defaut), GET /api/history/period/<debut> (documentation REST et code de HA components/history/__init__.py, 2026.12.0, lus le
// 30/12/2026) : filter_entity_id, end_time ; minimal_response et no_attributes (changements d'etat seuls) ou significant_changes_only=0 (attributs : luminosite, consigne, position...).
// Lus par tranches, de la plus recente a la plus ancienne ; arret : debut atteint, assez d'evenements (n), plus rien d'enregistre, ou budget depasse (tronque). Chaque etat passe par decrire
// (modele.mjs) : meme valeur que dans la fiche. Rien n'est garde ni journalise.
import { obtenir, erreurCode } from './connexion.mjs';
import { entiteDe, decrire } from './modele.mjs';
import { lireStatistiques } from './registre.mjs';
import { compter, fenetre, pasPour, MAX_SERIE, JOUR_MS, HEURE_MS, PAS_PUISSANCE, DEBUT_TOUT } from '../../core/historique.mjs';

const ETAT_SEUL = ['sensor', 'binary_sensor', 'switch', 'input_boolean', 'number', 'input_number', 'select', 'input_select', 'lock', 'alarm_control_panel', 'siren', 'lawn_mower', 'person', 'device_tracker'];
const CAP_ETAT = ['onoff', 'ouverture', 'lecture', 'robot'];
const BUDGET_MS = 13000, MAX_ETATS = 60000, TRANCHE_MIN = HEURE_MS;
const domaine = (e) => e.split('.')[0];
// Valeur donnee par l'etat seul (sinon par un attribut) ; batterie d'un traceur : attribut
export const parEtat = (entite, cap) => (ETAT_SEUL.includes(domaine(entite)) && !(cap === 'batterie' && domaine(entite) === 'device_tracker')) || CAP_ETAT.includes(cap) || (cap === 'mode' && domaine(entite) === 'climate');
export const cheminHistorique = (entite, debut, fin, attributs) => '/api/history/period/' + new Date(debut).toISOString() + '?filter_entity_id=' + entite + '&end_time=' + encodeURIComponent(new Date(fin).toISOString()) + (attributs ? '&significant_changes_only=0' : '&minimal_response&no_attributes');
// Lecteur de valeur d'un etat passe : decrit comme l'etat actuel (attributs d'aujourd'hui quand la reponse n'en porte pas), garde par etat
export function lecteur(entite, d, etat, attributs) {
  const a0 = (etat && etat.attributes) || {}, vus = new Map();
  return (s) => {
    if (!s || typeof s.state !== 'string' || s.state === 'unavailable' || s.state === 'unknown') return null;
    if (!attributs && vus.has(s.state)) return vus.get(s.state);
    const l = decrire({ entity_id: entite, state: s.state, attributes: attributs ? s.attributes || {} : a0 }).capacites.filter((c) => c.cap === d.cap), c = (l.length > 1 && l.find((x) => x.libelle === d.libelle)) || l[0];
    const v = c && ['boolean', 'number', 'string'].includes(typeof c.valeur) ? c.valeur : null;
    if (!attributs && vus.size < 5000) vus.set(s.state, v);
    return v;
  };
}
// Etats d'une entite entre debut et fin -> {points: [{t, v, i?}], tronque}. lire(chemin) : GET ; assez(points) : arret anticipe
export async function detail(entite, d, debut, fin, { etat, assez, lire = (c) => obtenir(c, { delai: 8000 }), horloge = Date.now }) {
  const attributs = !parEtat(entite, d.cap), valeur = lecteur(entite, d, etat, attributs), limite = horloge() + BUDGET_MS;
  let points = [], b = fin, pas = attributs ? JOUR_MS : 3 * JOUR_MS, tronque = false;
  while (b > debut) {
    if (points.length > MAX_ETATS || (points.length && horloge() > limite)) { tronque = true; break; }
    const a = Math.max(debut, b - pas);
    let j;
    try { j = await lire(cheminHistorique(entite, a, b, attributs)); } catch (e) {
      const lourd = e && (e.code === 'HA_TROP' || e.code === 'HA_DELAI');
      if (lourd && pas > TRANCHE_MIN && horloge() < limite) { pas = Math.max(TRANCHE_MIN, pas / 4); continue; }
      if (!points.length) throw e;
      tronque = true; break;
    }
    if (!Array.isArray(j)) throw erreurCode('HA_REPONSE');
    const l = (Array.isArray(j[0]) ? j[0] : []).map((s) => ({ t: Date.parse(s && (attributs ? s.last_updated || s.last_changed : s.last_changed || s.last_updated)), v: valeur(s) })).filter((p) => Number.isFinite(p.t));
    if (!l.length) break;
    const premier = l[0].t; // etat en cours au debut de la tranche : ramene a a, il prolonge la tranche d'avant
    if (premier < a) l[0].t = a;
    points = l.concat(points);
    if (premier > a + 1000) break; // rien d'enregistre avant
    if (assez && assez(points.map((p, k) => (k ? p : { ...p, i: true })))) break;
    b = a; pas *= 2;
  }
  if (points.length) points[0] = { ...points[0], i: true };
  return { points, tronque };
}
// Lignes de statistiques -> points d'une mesure ou d'un compteur ; recentes : lignes de 5 min de l'heure en cours, pas encore dans les lignes horaires
export function pointsStatistiques(lignes, recentes, compteur) {
  const n = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null), r3 = (v) => (v === null ? null : Math.round(v * 1000) / 1000);
  const p = (x) => (compteur ? { t: x.start, v: n(x.change) } : { t: x.start, v: n(x.mean), b: n(x.min), m: n(x.max) });
  const l = lignes.filter((x) => x && Number.isFinite(x.start)).map(p), z = lignes.length ? lignes[lignes.length - 1].end : 0, h = new Map();
  for (const x of recentes.filter((y) => y && y.start >= z)) { const t = Math.floor(x.start / HEURE_MS) * HEURE_MS; h.set(t, (h.get(t) || []).concat(p(x))); }
  for (const [t, g] of h) {
    const c = g.filter((x) => x.v !== null);
    if (!c.length) continue;
    const s = c.reduce((q, x) => q + x.v, 0);
    l.push(compteur ? { t, v: s } : { t, v: s / c.length, b: Math.min(...c.map((x) => (x.b === null ? x.v : x.b))), m: Math.max(...c.map((x) => (x.m === null ? x.v : x.m))) });
  }
  return l.map((x) => (compteur ? { t: x.t, v: r3(x.v) } : { t: x.t, v: r3(x.v), b: r3(x.b), m: r3(x.m) }));
}
// Statistiques longues d'un capteur, ou null (aucune : capteur sans state_class, WebSocket absent ou refuse)
export async function statistiques(entite, debut, fin, lire = lireStatistiques) {
  const duree = fin - debut, pas = pasPour(duree), tout = debut <= DEBUT_TOUT, dem = [{ cle: 'l', debut, fin, periode: pas === JOUR_MS ? 'day' : 'hour' }];
  if (pas === PAS_PUISSANCE) dem.push({ cle: 'fines', debut, fin, periode: '5minute' });
  if (pas !== JOUR_MS) dem.push({ cle: 'recentes', debut: Math.max(debut, Math.floor(fin / HEURE_MS) * HEURE_MS - 2 * HEURE_MS), fin, periode: '5minute' });
  if (!tout) dem.push({ cle: 'avant', debut: debut - duree, fin: debut, periode: pas === JOUR_MS ? 'day' : 'hour' });
  let s;
  try { s = await lire(entite, dem); } catch (e) { return null; }
  if (!s.meta || !(s.l.length || (s.fines || []).length || (s.recentes || []).length)) return null;
  const compteur = s.meta.has_sum === true, unite = typeof s.meta.display_unit_of_measurement === 'string' ? s.meta.display_unit_of_measurement.slice(0, 16) : undefined;
  const base = { source: 'hub', genre: compteur ? 'compteur' : 'mesure', ...(unite ? { unite } : {}) };
  if (!compteur && s.fines && s.fines.length && (!s.l.length || s.fines[0].start <= s.l[0].start + HEURE_MS)) return { ...base, pas: PAS_PUISSANCE, points: pointsStatistiques(s.fines, [], false) };
  const points = pointsStatistiques(s.l, s.recentes || [], compteur), grand = pas === JOUR_MS ? JOUR_MS : HEURE_MS;
  if (!compteur) return { ...base, pas: grand, points };
  const somme = (l) => { const c = l.filter((x) => x.v !== null); return c.length ? Math.round(c.reduce((q, x) => q + x.v, 0) * 1000) / 1000 : null; };
  const av = pointsStatistiques(s.avant || [], [], true);
  return { ...base, pas: grand, points, total: somme(points), precedent: av.length && av[0].t <= debut - duree + 1.5 * grand ? somme(av) : null };
}
// lire, lireStat, horloge : lecteurs du Home Assistant simule (adapters/simulateur/historique-ha.mjs)
export async function serieAvec(d, debut, fin, { n = null, etat = null, lire, lireStat, horloge } = {}) {
  const entite = entiteDe(d.element);
  if (!entite) return { source: 'hub', points: [] };
  if ((d.genre === 'mesure' || d.genre === 'compteur') && domaine(entite) === 'sensor') { const s = await statistiques(entite, debut, fin, lireStat); if (s) return s; }
  const assez = n ? (p) => compter(fenetre(p, debut, fin, MAX_SERIE).points, d.genre) >= n : null;
  return { source: 'hub', ...(await detail(entite, d, debut, fin, { etat, assez, lire, horloge })) };
}
// FIN
