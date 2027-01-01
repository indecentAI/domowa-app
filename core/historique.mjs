// @zone equipements | Historique d'un equipement (contrat « Historique » de .claude/rules/historique.md) : fonctions pures (donnees suivies, periodes, evenements,
// mise en forme des points) et memoire vive de 24 heures d'un adaptateur dont le hub ne garde pas d'historique (creerMemoire). Rien n'est ecrit sur le disque ni journalise (presence dans
// la maison) : la memoire repart de zero au redemarrage du serveur.
// Point : {t (ms), v (true | false | texte | null : inconnu), i? (etat au debut de la periode ou du suivi : pas un changement), a? (changement constate par une lecture : heure approchee)}.
import { ENVELOPPES, definition, reservee, securite, secrete, groupe } from './capacites.mjs';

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
export function fenetre(points, debut, fin, max = MAX_POINTS) {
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
  if (r.length <= max) return { points: r, tronque: false };
  const g = r.slice(-max);
  g[0] = { ...g[0], i: true };
  return { points: g, tronque: true };
}

// ---------- ecran Historique (etapes historique-ecran, -mesures, -etats, demande du 30/12) ----------
// Donnee suivie : {cle, element, cap (capacite d'origine d'une enveloppe), genre, libelle, unite?, type, options?, valeur, technique?} ; genre : detection (oui / non : presence, ouverture, ON / OFF...),
// etat (choix ou texte), mesure (nombre), compteur (nombre qui s'accumule : energie). Jamais : action, texte libre, date, titre du media, couleur, identite, position GPS, secret.
export const JOUR_MS = DUREE_MS;
const HORS = new Set(['media', 'texte', 'date_heure', 'horaire', 'soleil_coucher', 'soleil_lever', 'appui', 'logiciel', 'fabricant', 'modele', 'serie', 'materiel', 'code_produit', 'fuseau', 'coordonnees', 'lier', 'consigne_plage', 'couleur']);
const effective = (c) => (ENVELOPPES.includes(c.cap) ? c.nature : c.cap);
const DATE_ISO = /^\d{4}-\d{2}-\d{2}/;
// Serrure, alarme, sirene, porte de garage, commande sensible, zone d'une personne : historique reserve a un appareil Admin
const reserveeHisto = (c, cap) => c.reservee === true || reservee({ ...c, cap }) || securite(c) || cap === 'localisation';
function genreDe(c, cap, type) {
  if (cap === 'energie') return 'compteur';
  if (type === 'booleen' || typeof c.valeur === 'boolean') return 'detection';
  if (typeof c.valeur === 'string') return DATE_ISO.test(c.valeur) ? null : 'etat';
  return type === 'nombre' && !(Array.isArray(c.options) && c.options.length) ? 'mesure' : 'etat';
}
// complet : source qui garde l'historique de tout (Home Assistant) ; sinon presence, etats en texte du meme capteur, puissance et energie seulement (demandes)
export function suivables(capacites, { admin = false, complet = false } = {}) {
  const l = (Array.isArray(capacites) ? capacites : []).flatMap((c) => (c ? [c, ...(Array.isArray(c.absorbees) ? c.absorbees : [])] : []))
    .filter((c) => c && typeof c.element === 'string' && typeof c.cap === 'string');
  const permis = complet ? null : demandes(l), r = [], vus = new Set();
  for (const c of l) {
    const cap = effective(c), d = definition(cap);
    if (!d || d.type === 'aucune' || HORS.has(cap) || c.secret || secrete(cap) || (!admin && reserveeHisto(c, cap))) continue;
    if (permis && !permis.some((x) => x.element === c.element && x.cap === c.cap)) continue;
    const genre = genreDe(c, cap, d.type);
    if (!genre) continue;
    const nom = String(c.libelle || d.libelle), grandeur = ['temperature', 'humidite'].includes(cap) && !nom.toLowerCase().includes(d.libelle.toLowerCase()); // deux capteurs du meme appareil : nommes par leur entite
    const libelle = (grandeur ? d.libelle + ' (' + nom + ')' : nom).slice(0, 80), technique = ENVELOPPES.includes(c.cap) || groupe(cap) === 'informations';
    let cle = c.element + '|' + cap;
    if (vus.has(cle)) cle += '|' + libelle;
    if (vus.has(cle)) continue;
    vus.add(cle);
    r.push({ cle, element: c.element, cap, ...(cap !== c.cap ? { enveloppe: c.cap } : {}), genre, libelle, ...(c.unite || d.unite ? { unite: c.unite || d.unite } : {}), type: d.type,
      ...(Array.isArray(c.options) && c.options.length ? { options: c.options } : {}), valeur: c.valeur === undefined ? null : c.valeur, ...(technique ? { technique: true } : {}) });
  }
  // premiere donnee = celle que l'ecran montre a l'ouverture : chauffage : temperature (capteur a part d'abord : statistiques longues) puis consigne ; donnees techniques a la fin
  const consigne = r.find((x) => x.cap === 'consigne_temperature'), rang = (x) => (x.technique ? 4 : !consigne ? 3 : x.cap === 'temperature' ? (x.element === consigne.element ? 1 : 0) : x.cap === 'consigne_temperature' ? 2 : 3);
  return r.sort((x, y) => rang(x) - rang(y));
}
// Periodes proposees (ms) ; tout : depuis le premier enregistrement ; derniers : les n derniers evenements (detection, etat)
export const PERIODES = Object.freeze({ '24h': JOUR_MS, '3j': 3 * JOUR_MS, '1s': 7 * JOUR_MS, '1m': 30 * JOUR_MS, '3m': 91 * JOUR_MS, '6m': 182 * JOUR_MS, '1a': 365 * JOUR_MS });
export const DEBUT_TOUT = Date.UTC(2000, 0, 1);
export const MAX_SERIE = 20000;
// Pas d'une serie de nombres : 5 min jusqu'a 2 jours, 1 heure jusqu'a 32 jours, 1 jour au-dela (le client regroupe par jour, semaine ou mois dans son heure locale)
export const pasPour = (duree) => (duree <= 2 * JOUR_MS + 60000 ? PAS_PUISSANCE : duree <= 32 * JOUR_MS ? HEURE_MS : JOUR_MS);
// Debuts d'evenement : detection : chaque passage a vrai ; etat : chaque changement vers une valeur connue ; l'etat en cours au debut (i) n'en est pas un
const debuts = (points, genre) => points.map((p, k) => k).filter((k) => !points[k].i && (genre === 'detection' ? points[k].v === true : points[k].v !== null));
export const compter = (points, genre) => debuts(points, genre).length;
// Les n derniers evenements d'une fenetre -> {points, debut, fin, complet} : debut = premier evenement garde, fin = retour a la normale du dernier (sinon maintenant) ; complet : n trouves
export function derniers(points, genre, n, maintenant) {
  const d = debuts(points, genre);
  if (!d.length) return { points, debut: points.length ? points[0].t : maintenant - JOUR_MS, fin: maintenant, complet: false };
  const k = d[Math.max(0, d.length - n)], z = d[d.length - 1], suite = genre === 'detection' ? points[z + 1] : null, fin = suite ? suite.t : maintenant;
  return { points: points.slice(k).filter((p) => p.t <= fin), debut: points[k].t, fin, complet: d.length >= n };
}
// Etats bruts d'un nombre -> serie par pas : mesure (v moyenne, b plus basse, m plus haute) ou compteur (difference) ; commence a la premiere valeur connue
export function parPas(points, debut, fin, genre) {
  const l = tries(points, fin), k = l.findIndex((p) => nombre(p.v));
  if (k < 0) return { points: [], pas: pasPour(fin - debut) };
  const pas = genre === 'compteur' ? HEURE_MS : pasPour(fin - debut), d = l[k].t <= debut ? debut : Math.floor(l[k].t / pas) * pas;
  if (genre !== 'compteur') return { points: moyennes(l, d, fin, pas), pas };
  const h = parHeure(l, d, fin);
  return { points: h.points, pas, total: h.total };
}

// Memoire vive d'un adaptateur : noter(cle, v, {constate}) a chaque etat recu ; lire(cle, debut, fin) -> {points, tronque}. Premiere valeur d'une cle : debut du suivi (i), jamais un changement.
export function creerMemoire(horloge = () => Date.now()) {
  const m = new Map();
  return {
    // t : heure du point (passe fictif d'une source simulee), sinon maintenant
    noter(cle, v, { constate = false, t = horloge() } = {}) {
      const x = valeur(v);
      if (x === null) return;
      let l = m.get(cle);
      if (!l) { if (m.size >= MAX_SERIES) m.delete(m.keys().next().value); l = []; m.set(cle, l); }
      const d = l[l.length - 1];
      if (d && d.v === x) return;
      l.push({ t, v: x, ...(d ? {} : { i: true }), ...(constate && d ? { a: true } : {}) });
      while (l.length > MAX_POINTS || (l.length > 1 && l[1].t <= t - DUREE_MS)) l.shift(); // l'etat en cours au debut des 24 h est garde
    },
    lire: (cle, debut, fin) => fenetre(m.get(cle) || [], debut, fin),
    vider: () => m.clear(),
    connue: (cle) => m.has(cle),
    taille: () => m.size,
  };
}

// ---------- consommation : nombres. Point : {t, v (nombre | null : inconnu), m? (plus haute valeur du pas)} ; une valeur tient jusqu'au point suivant ----------
export const PAS_PUISSANCE = 5 * 60000, HEURE_MS = 3600000;
const MINUTE = 60000, TROU = 10 * MINUTE; // plus de 10 min sans lecture : inconnu, jamais prolonge
const nombre = (v) => typeof v === 'number' && Number.isFinite(v);
const arrondi = (v) => Math.round(v * 1000) / 1000;
const tries = (points, fin) => (Array.isArray(points) ? points : []).filter((p) => p && Number.isFinite(p.t) && p.t <= fin).sort((x, y) => x.t - y.t);

// Mesure : moyenne (ponderee par la duree), plus basse (b) et plus haute (m) valeurs de chaque pas (5 min par defaut) ; pas sans valeur connue : null
export function moyennes(points, debut, fin, pas = PAS_PUISSANCE) {
  const n = Math.ceil((fin - debut) / pas), c = Array.from({ length: n }, () => ({ s: 0, d: 0, m: null, b: null })), l = tries(points, fin);
  l.forEach((p, i) => {
    if (!nombre(p.v)) return;
    const m = nombre(p.m) ? p.m : p.v, f = i + 1 < l.length ? l[i + 1].t : fin;
    for (let a = Math.max(p.t, debut); a < f;) {
      const k = Math.floor((a - debut) / pas), b = Math.min(f, debut + (k + 1) * pas), x = c[k];
      x.s += p.v * (b - a); x.d += b - a; x.m = x.m === null ? m : Math.max(x.m, m); x.b = x.b === null ? p.v : Math.min(x.b, p.v);
      a = b;
    }
  });
  return c.map((x, k) => ({ t: debut + k * pas, v: x.d ? arrondi(x.s / x.d) : null, b: x.d ? arrondi(x.b) : null, m: x.d ? arrondi(x.m) : null }));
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
    noter(cle, v, t = horloge()) {
      if (!nombre(v)) return;
      const q = Math.floor(t / MINUTE) * MINUTE;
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
    connue: (cle) => m.has(cle),
    taille: () => m.size,
  };
}
// FIN
