// @zone equipements | Historique des 24 dernieres heures d'un capteur (etape historique-presence, contrat « Historique » de .claude/rules/equipements.md) : fonctions pures (capacites
// concernees, mise en forme des points) et memoire vive d'un adaptateur dont le hub ne garde pas d'historique (creerMemoire). Rien n'est ecrit sur le disque ni journalise (presence dans
// la maison) : la memoire repart de zero au redemarrage du serveur.
// Point : {t (ms), v (true | false | texte | null : inconnu), i? (etat au debut de la periode ou du suivi : pas un changement), a? (changement constate par une lecture : heure approchee)}.
import { ENVELOPPES } from './capacites.mjs';

export const DUREE_MS = 24 * 3600 * 1000;
export const MAX_POINTS = 2000; // par serie : les plus recents
const MAX_SERIES = 500, MAX_DEMANDES = 8, TEXTE_MAX = 64;

// Consommation (etape historique-conso, demande du 24/12) : puissance et energie, y compris enveloppees (diagnostic de Home Assistant : nature)
const CONSO = ['puissance', 'energie'];
export const consoDe = (c) => (c && CONSO.includes(c.cap) ? c.cap : c && ENVELOPPES.includes(c.cap) && CONSO.includes(c.nature) ? c.nature : null);
export const estConso = (d) => CONSO.includes(d && d.genre);

// Capacites dont la fiche montre l'historique : presence et etats en texte (Clair / Sombre...) du meme capteur (sans presence : aucun texte), puissance et energie de tout equipement
export function demandes(capacites) {
  const l = (Array.isArray(capacites) ? capacites : []).filter((c) => c && typeof c.element === 'string');
  const conso = l.filter(consoDe).map((c) => ({ element: c.element, cap: c.cap, genre: consoDe(c), ...(c.libelle ? { libelle: c.libelle } : {}), ...(c.unite ? { unite: c.unite } : {}) }));
  if (!l.some((c) => c.cap === 'presence')) return conso.slice(0, MAX_DEMANDES);
  const texte = (c) => (c.cap === 'mesure' || c.nature === 'mesure') && (typeof c.valeur === 'string' || (Array.isArray(c.options) && c.options.length > 0));
  return l.filter((c) => c.cap === 'presence' || texte(c)).slice(0, MAX_DEMANDES)
    .map((c) => ({ element: c.element, cap: c.cap, genre: c.cap === 'presence' ? 'presence' : 'texte', ...(c.libelle ? { libelle: c.libelle } : {}) })).concat(conso).slice(0, MAX_DEMANDES);
}
export const valeur = (v) => (typeof v === 'boolean' ? v : typeof v === 'string' && v ? v.slice(0, TEXTE_MAX) : null);

// Points d'une periode : tries, sans repetition d'une meme valeur, l'etat en cours au debut ramene a debut (i) ; tronque : points les plus anciens ecartes (MAX_POINTS)
export function fenetre(points, debut, fin) {
  const l = points.filter((p) => p && Number.isFinite(p.t) && p.t <= fin).map((p) => ({ ...p, v: valeur(p.v) })).sort((x, y) => x.t - y.t);
  const r = [];
  let avant = null;
  for (const p of l) {
    if (p.t <= debut) { avant = { t: debut, v: p.v, i: true }; continue; }
    if (avant && !r.length) r.push(avant);
    if (r.length && r[r.length - 1].v === p.v) continue;
    r.push(p);
  }
  if (avant && !r.length) r.push(avant);
  if (r.length <= MAX_POINTS) return { points: r, tronque: false };
  const g = r.slice(-MAX_POINTS);
  g[0] = { ...g[0], i: true };
  return { points: g, tronque: true };
}

// Memoire vive d'un adaptateur : noter(cle, v, {constate}) a chaque etat recu ; lire(cle, debut, fin) -> {points, tronque}. Premiere valeur d'une cle : debut du suivi (i), jamais un changement.
export function creerMemoire(horloge = () => Date.now()) {
  const m = new Map();
  return {
    noter(cle, v, { constate = false } = {}) {
      const x = valeur(v);
      if (x === null) return;
      const t = horloge();
      let l = m.get(cle);
      if (!l) { if (m.size >= MAX_SERIES) m.delete(m.keys().next().value); l = []; m.set(cle, l); }
      const d = l[l.length - 1];
      if (d && d.v === x) return;
      l.push({ t, v: x, ...(d ? {} : { i: true }), ...(constate && d ? { a: true } : {}) });
      while (l.length > MAX_POINTS || (l.length > 1 && l[1].t <= t - DUREE_MS)) l.shift(); // l'etat en cours au debut des 24 h est garde
    },
    lire: (cle, debut, fin) => fenetre(m.get(cle) || [], debut, fin),
    vider: () => m.clear(),
    taille: () => m.size,
  };
}

// ---------- consommation : nombres. Point : {t, v (nombre | null : inconnu), m? (plus haute valeur du pas)} ; une valeur tient jusqu'au point suivant ----------
export const PAS_PUISSANCE = 5 * 60000, HEURE_MS = 3600000;
const MINUTE = 60000, TROU = 10 * MINUTE; // plus de 10 min sans lecture : inconnu, jamais prolonge
const nombre = (v) => typeof v === 'number' && Number.isFinite(v);
const arrondi = (v) => Math.round(v * 1000) / 1000;
const tries = (points, fin) => (Array.isArray(points) ? points : []).filter((p) => p && Number.isFinite(p.t) && p.t <= fin).sort((x, y) => x.t - y.t);

// Puissance : moyenne (ponderee par la duree) et pic de chaque pas de 5 min ; pas sans valeur connue : v et m null
export function moyennes(points, debut, fin, pas = PAS_PUISSANCE) {
  const n = Math.ceil((fin - debut) / pas), c = Array.from({ length: n }, () => ({ s: 0, d: 0, m: null })), l = tries(points, fin);
  l.forEach((p, i) => {
    if (!nombre(p.v)) return;
    const m = nombre(p.m) ? p.m : p.v, f = i + 1 < l.length ? l[i + 1].t : fin;
    for (let a = Math.max(p.t, debut); a < f;) {
      const k = Math.floor((a - debut) / pas), b = Math.min(f, debut + (k + 1) * pas), x = c[k];
      x.s += p.v * (b - a); x.d += b - a; x.m = x.m === null ? m : Math.max(x.m, m);
      a = b;
    }
  });
  return c.map((x, k) => ({ t: debut + k * pas, v: x.d ? arrondi(x.s / x.d) : null, m: x.d ? arrondi(x.m) : null }));
}
// Energie : consommation de chaque heure ronde, difference d'un compteur ; compteur revenu a moins de 90 % (regle total_increasing de Home Assistant) : remis a zero, sa nouvelle valeur
// compte ; petite baisse : bruit, ignoree. Premiere valeur connue : reference. -> {points: [{t, v}], total} ; heure sans aucune valeur connue : null
export function parHeure(points, debut, fin) {
  const h0 = Math.floor(debut / HEURE_MS) * HEURE_MS, n = Math.ceil((fin - h0) / HEURE_MS), c = Array(n).fill(null), l = tries(points, fin);
  let ref = null, total = null;
  l.forEach((p, i) => {
    if (!nombre(p.v)) return;
    const f = Math.max(p.t, debut), k = Math.min(n - 1, Math.floor((f - h0) / HEURE_MS));
    let d = 0;
    if (ref !== null && p.t > debut) d = p.v >= ref ? p.v - ref : p.v < ref * 0.9 ? Math.max(0, p.v) : 0;
    ref = ref === null || p.t <= debut || p.v >= ref || p.v < ref * 0.9 ? p.v : ref;
    if (i + 1 < l.length && l[i + 1].t <= debut) return;
    c[k] = (c[k] || 0) + d; total = (total || 0) + d;
    const b = i + 1 < l.length ? l[i + 1].t : fin; // compteur connu et stable : 0 pour les heures suivantes
    for (let j = k + 1; j < n && h0 + j * HEURE_MS < b; j++) c[j] = c[j] || 0;
  });
  return { points: c.map((v, k) => ({ t: h0 + k * HEURE_MS, v: v === null ? null : arrondi(v) })), total: total === null ? null : arrondi(total) };
}
// Memoire vive des nombres : une cellule par minute (moyenne, pic, derniere valeur), 24 h, MAX_SERIES series au plus. lire -> points des lectures, null dans un trou
export function creerMemoireNombres(horloge = () => Date.now()) {
  const m = new Map();
  return {
    noter(cle, v) {
      if (!nombre(v)) return;
      const t = horloge(), q = Math.floor(t / MINUTE) * MINUTE;
      let l = m.get(cle);
      if (!l) { if (m.size >= MAX_SERIES) m.delete(m.keys().next().value); l = []; m.set(cle, l); }
      const d = l[l.length - 1];
      if (d && d.q === q) { d.s += v; d.n++; d.m = Math.max(d.m, v); d.v = v; d.t = t; } else l.push({ q, p: t, t, s: v, n: 1, m: v, v });
      while (l.length > 1 && l[1].q <= t - DUREE_MS) l.shift();
    },
    lire(cle, genre, fin) {
      const r = [], l = (m.get(cle) || []).filter((x) => x.p <= fin && x.t > fin - DUREE_MS - TROU);
      l.forEach((x, i) => {
        r.push(genre === 'energie' ? { t: x.t, v: x.v } : { t: x.p, v: x.s / x.n, m: x.m });
        if ((i + 1 < l.length ? l[i + 1].p : fin) - x.t > TROU) r.push({ t: x.t + 1, v: null });
      });
      return r;
    },
    taille: () => m.size,
  };
}
// FIN
