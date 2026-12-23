// @zone equipements | Historique des 24 dernieres heures d'un capteur (etape historique-presence, contrat « Historique » de .claude/rules/equipements.md) : fonctions pures (capacites
// concernees, mise en forme des points) et memoire vive d'un adaptateur dont le hub ne garde pas d'historique (creerMemoire). Rien n'est ecrit sur le disque ni journalise (presence dans
// la maison) : la memoire repart de zero au redemarrage du serveur.
// Point : {t (ms), v (true | false | texte | null : inconnu), i? (etat au debut de la periode ou du suivi : pas un changement), a? (changement constate par une lecture : heure approchee)}.
export const DUREE_MS = 24 * 3600 * 1000;
export const MAX_POINTS = 2000; // par serie : les plus recents
const MAX_SERIES = 500, MAX_DEMANDES = 8, TEXTE_MAX = 64;

// Capacites dont la fiche montre l'historique : presence, et etats en texte (Clair / Sombre...) du meme capteur ; sans presence : aucune
export function demandes(capacites) {
  const l = (Array.isArray(capacites) ? capacites : []).filter((c) => c && typeof c.element === 'string');
  if (!l.some((c) => c.cap === 'presence')) return [];
  const texte = (c) => (c.cap === 'mesure' || c.nature === 'mesure') && (typeof c.valeur === 'string' || (Array.isArray(c.options) && c.options.length > 0));
  return l.filter((c) => c.cap === 'presence' || texte(c)).slice(0, MAX_DEMANDES)
    .map((c) => ({ element: c.element, cap: c.cap, genre: c.cap === 'presence' ? 'presence' : 'texte', ...(c.libelle ? { libelle: c.libelle } : {}) }));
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
// FIN
