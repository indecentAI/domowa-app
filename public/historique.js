// @zone equipements-vue | Écran « Historique » d'un équipement (demande du 30/12 ; règle « Historique » de .claude/rules/historique.md) : donnée choisie, période (5 derniers, 24 h à 1 an, tout, ou dates),
// quatre valeurs clés, graphique (frise, barres par jour, courbe avec minimum et maximum) et liste des événements. Une seule période commande le tout. APP.historique.bouton(eq) : bouton de la fiche.
// Lecture : GET /api/equipements/:id/historique (données) puis /historique/serie (une série, à la demande) ; réponses gardées une minute, le temps de l'écran seulement.
(function () {
  "use strict";
  const APP = window.APP, C = APP.cartes;
  const FRAIS_MS = 60000, LIGNES = 30, MIN = 60000, HEURE = 3600000, JOUR = 86400000;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };
  const deux = (n) => ("0" + n).slice(-2);
  // États en anglais que des capteurs publient tels quels (états en texte)
  const MOTS = { light: "Clair", dark: "Sombre" };
  const dit = (v) => (v === null ? "Inconnu" : v === true ? "Détecté" : v === false ? "Non détecté" : MOTS[String(v).toLowerCase()] || String(v));

  // ---------- fonctions pures (essais unitaires) ----------
  function age(ms) {
    const m = Math.floor(ms / MIN), h = Math.floor(m / 60), j = Math.floor(h / 24);
    if (m < 1) return "à l'instant";
    return "il y a " + (m < 60 ? m + " min" : h < 24 ? h + " h" + (h < 6 && m % 60 ? " " + deux(m % 60) : "") : j + " jour" + (j > 1 ? "s" : ""));
  }
  // Durée : « 45 s », « 11 min », « 2 h 05 », « 3 j 4 h »
  function duree(ms) {
    const s = Math.round(ms / 1000), m = Math.round(s / 60), h = Math.floor(m / 60), j = Math.floor(h / 24);
    if (s < 60) return s + " s";
    if (m < 60) return m + " min";
    if (h < 48) return h + " h" + (m % 60 ? " " + deux(m % 60) : "");
    return j + " j" + (h % 24 ? " " + (h % 24) + " h" : "");
  }
  // Couleur d'une valeur : elle suit la valeur, jamais son rang (oui, non ; textes : clair, sombre, puis ordre alphabétique ; au-delà : autre)
  function teintes(points) {
    const r = {}, mots = [];
    points.forEach((p) => { if (typeof p.v === "string" && mots.indexOf(p.v) < 0) mots.push(p.v); });
    let n = 1;
    const connus = (v) => ({ light: "clair", dark: "sombre" })[v.toLowerCase()];
    const pris = mots.some(connus);
    mots.sort().forEach((v) => { r[v] = connus(v) || (v === "off" ? "off" : pris ? (n++ === 1 ? "t3" : "autre") : ["clair", "sombre", "t3"][n++ - 1] || "autre"); });
    return (v) => (v === null ? "vide" : v === true ? "on" : v === false ? "off" : r[v] || "autre");
  }
  // Segments de la frise, en % de la période ; avant le premier point connu : vide
  function segments(points, debut, fin) {
    const l = [], t = (x) => Math.max(0, Math.min(100, (x - debut) * 100 / (fin - debut)));
    points.forEach((p, i) => {
      const a = t(p.t), b = i + 1 < points.length ? t(points[i + 1].t) : 100;
      if (p.v !== null && b >= a) l.push({ v: p.v, x: a, l: b - a });
    });
    return l;
  }
  // Passages à vrai -> [{debut, fin (null : en cours), avant (commencé avant la période), a (heure approchée)}], du plus ancien au plus récent ; un état inconnu termine le passage
  function passages(points) {
    const l = [];
    points.forEach((p, i) => { if (p.v === true) { const s = points[i + 1]; l.push({ debut: p.t, fin: s ? s.t : null, avant: !!p.i, a: !!p.a }); } });
    return l;
  }
  // États successifs connus -> [{v, debut, fin, avant, a}]
  const etapes = (points) => points.map((p, i) => ({ v: p.v, debut: p.t, fin: i + 1 < points.length ? points[i + 1].t : null, avant: !!p.i, a: !!p.a })).filter((x) => x.v !== null);

  // Début d'un groupe (heure locale) et groupe suivant : heure, jour, semaine (lundi), mois
  function debutGroupe(t, u) {
    const d = new Date(t);
    if (u === "heure") { d.setMinutes(0, 0, 0); return d.getTime(); }
    d.setHours(0, 0, 0, 0);
    if (u === "semaine") d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    if (u === "mois") d.setDate(1);
    return d.getTime();
  }
  function suivant(t, u) {
    const d = new Date(t);
    if (u === "heure") return t + HEURE;
    if (u === "mois") d.setMonth(d.getMonth() + 1); else d.setDate(d.getDate() + (u === "semaine" ? 7 : 1));
    return d.getTime();
  }
  function groupes(debut, fin, u) {
    const l = [];
    for (let t = debutGroupe(debut, u); t < fin && l.length < 5000;) { const s = suivant(t, u); l.push({ t: t, f: s, v: null }); t = s; }
    return l;
  }
  // Barres : groupe d'après la durée ; mesures : courbe au pas reçu, puis par jour, puis par semaine
  const parBarres = (ms) => (ms <= 2 * JOUR + MIN ? "heure" : ms <= 92 * JOUR ? "jour" : ms <= 200 * JOUR ? "semaine" : "mois");
  const parCourbe = (ms) => (ms <= 14 * JOUR ? null : ms <= 400 * JOUR ? "jour" : "semaine");
  // Points par pas -> groupes : compteur : somme ; mesure : moyenne, plus basse, plus haute. Groupe sans donnée : null, jamais zéro
  function regrouper(points, pas, debut, fin, u, compteur) {
    const g = groupes(debut, fin, u);
    let k = 0;
    points.forEach((p) => {
      if (p.v === null) return;
      const milieu = pas > HEURE ? p.t + pas / 2 : p.t; // jour de Home Assistant : rangé d'après son milieu (fuseau, heure d'été)
      while (k < g.length && g[k].f <= milieu) k++;
      const x = g[k];
      if (!x || milieu < x.t) return;
      if (compteur) { x.v = (x.v || 0) + p.v; return; }
      x.n = (x.n || 0) + 1; x.s = (x.s || 0) + p.v;
      const b = p.b === null || p.b === undefined ? p.v : p.b, m = p.m === null || p.m === undefined ? p.v : p.m;
      x.b = x.n === 1 ? b : Math.min(x.b, b); x.m = x.n === 1 ? m : Math.max(x.m, m);
      x.v = x.s / x.n;
    });
    return g;
  }
  // Points au pas reçu, trous comblés (null)
  function grille(points, pas) {
    if (!points.length) return [];
    const t0 = points[0].t, n = Math.round((points[points.length - 1].t - t0) / pas) + 1, l = [];
    for (let i = 0; i < Math.min(n, 5000); i++) l.push({ t: t0 + i * pas, f: t0 + (i + 1) * pas, v: null });
    points.forEach((p) => { const x = l[Math.round((p.t - t0) / pas)]; if (x && p.v !== null) { x.v = p.v; x.b = p.b === undefined ? null : p.b; x.m = p.m === undefined ? null : p.m; } });
    return l;
  }
  // Passages à vrai par groupe : nombre de débuts et temps passé
  function compterPar(l, debut, fin, u) {
    const g = groupes(debut, fin, u).map((x) => ({ t: x.t, f: x.f, n: 0, d: 0 }));
    l.forEach((p) => {
      const f = p.fin === null ? fin : p.fin;
      g.forEach((x) => { if (!p.avant && p.debut >= x.t && p.debut < x.f) x.n++; x.d += Math.max(0, Math.min(f, x.f) - Math.max(p.debut, x.t)); });
    });
    return g;
  }
  // Échelles rondes : barres (depuis zéro ; entier : graduations entières) et courbe (bornes et graduations)
  function echelle(max, entier) {
    if (!(max > 0)) return entier ? 2 : 1;
    if (entier && max <= 10) return Math.ceil(max / 2) * 2;
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    return (entier ? [1, 2, 4, 6, 8, 10] : [1, 2, 2.5, 5, 10]).map((k) => k * p).filter((x) => x >= max * 0.999)[0];
  }
  function bornes(lo, hi) {
    if (lo >= 0 && lo < hi * 0.4) lo = 0;
    const brut = (hi - lo) / 4 || Math.max(Math.abs(hi) * 0.05, 0.5), p = Math.pow(10, Math.floor(Math.log10(brut))), pas = [1, 2, 2.5, 5, 10].map((k) => k * p).filter((x) => x >= brut * 0.999)[0];
    const a = Math.floor(lo / pas + 1e-9) * pas, l = [];
    let b = Math.ceil(hi / pas - 1e-9) * pas;
    if (b <= a) b = a + pas;
    for (let v = a; v <= b + pas / 2; v += pas) l.push(Math.round(v * 1e6) / 1e6);
    return l;
  }
  const court = (d) => d.getDate() + " " + d.toLocaleDateString("fr-FR", { month: "short" });
  const mois = (d) => (d.getMonth() ? d.toLocaleDateString("fr-FR", { month: "short" }) : String(d.getFullYear()));
  // Graduations de l'axe du temps (heure locale), n au plus : [{x (%), txt, fort}]
  function graduations(debut, fin, n) {
    const T = fin - debut, min = [5, 15, 30, 60, 120, 240, 360, 720].filter((m) => T / (m * MIN) <= n)[0], l = [];
    const poser = (d, txt, fort) => { const x = (d.getTime() - debut) * 100 / T; if (x >= 3 && x <= 97) l.push({ x: x, txt: txt, fort: !!fort }); };
    const d = new Date(debut);
    if (min) {
      d.setHours(0, 0, 0, 0);
      while (d.getTime() < fin) { const h = d.getHours(), m = d.getMinutes(); if (d.getTime() > debut) poser(d, h || m ? h + ":" + deux(m) : court(d), !h && !m); d.setMinutes(m + min); }
      return l;
    }
    const jours = [1, 2, 7, 14].filter((j) => T / (j * JOUR) <= n)[0];
    if (jours) { d.setHours(0, 0, 0, 0); for (d.setDate(d.getDate() + 1); d.getTime() < fin; d.setDate(d.getDate() + jours)) poser(d, court(d)); return l; }
    const k = [1, 2, 3, 6, 12, 24, 60].filter((m) => T / (m * 30.4 * JOUR) <= n)[0] || 120;
    d.setHours(0, 0, 0, 0); d.setDate(1);
    for (d.setMonth(d.getMonth() + 1); d.getTime() < fin; d.setMonth(d.getMonth() + 1)) if ((d.getFullYear() * 12 + d.getMonth()) % k === 0) poser(d, mois(d), !d.getMonth());
    return l;
  }
  // Tracé d'une courbe de n pas dans un repère n × 100 : moyenne (ligne) et bande du minimum au maximum ; un trou coupe les deux
  function trace(points, lo, hi) {
    const y = (v) => Math.round((100 - (v - lo) / (hi - lo) * 100) * 100) / 100;
    let ligne = "", bande = "", bas = [];
    const fermer = () => { if (bas.length) bande += bas.reverse().join("") + "Z"; bas = []; };
    points.forEach((p, i) => {
      if (p.v === null) { fermer(); return; }
      const x = i + 0.5, seul = !(points[i - 1] && points[i - 1].v !== null) && !(points[i + 1] && points[i + 1].v !== null);
      ligne += (bas.length ? "L" : "M") + x + " " + y(p.v) + (seul ? "h0.01" : "");
      const b = p.b === null || p.b === undefined ? p.v : p.b, m = p.m === null || p.m === undefined ? p.v : p.m;
      bande += (bas.length ? "L" : "M") + x + " " + y(m); bas.push("L" + x + " " + y(b));
    });
    fermer();
    return { ligne: ligne, bande: bande };
  }
  const memeJour = (a, b) => a.toDateString() === b.toDateString();
  function ditJour(t, maintenant) {
    const d = new Date(t), n = new Date(maintenant), h = new Date(maintenant);
    h.setDate(h.getDate() - 1);
    return memeJour(d, n) ? "Aujourd'hui" : memeJour(d, h) ? "Hier" : court(d) + (d.getFullYear() !== n.getFullYear() ? " " + d.getFullYear() : "");
  }
  const ditDate = (t) => { const d = new Date(t); return court(d) + (d.getFullYear() !== new Date().getFullYear() ? " " + d.getFullYear() : ""); };
  const heure = (t) => { const d = new Date(t); return deux(d.getHours()) + ":" + deux(d.getMinutes()); };
  const nbre = (v, u) => (v === null || v === undefined ? "—" : C.mille(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 3) + (u ? C.unite(u) : ""));
  function moyenne(points) { const l = points.filter((p) => p.v !== null); return l.length ? l.reduce((a, p) => a + p.v, 0) / l.length : null; }
  // Mots d'une donnée oui / non : [un, plusieurs, dernier, « 5 derniers », temps, féminin]
  const ALERTES = ["fuite", "fumee", "monoxyde", "gaz", "probleme"];
  function mots(d) {
    if (d.cap === "presence") return { un: "mouvement", s: "mouvements", dernier: "Dernier mouvement", derniers: "derniers", temps: "Temps détecté" };
    if (d.cap === "ouvert") return { un: "ouverture", s: "ouvertures", dernier: "Dernière ouverture", derniers: "dernières", temps: "Temps ouvert" };
    if (ALERTES.indexOf(d.cap) >= 0) return { un: "alerte", s: "alertes", dernier: "Dernière alerte", derniers: "dernières", temps: "Temps en alerte" };
    return { un: "passage ON", s: "passages ON", dernier: "Dernier passage ON", derniers: "derniers", temps: "Temps ON", duree: true };
  }
  // Champ datetime-local (heure locale, à la minute) <-> ms
  const versChamp = (t) => { const d = new Date(t); return d.getFullYear() + "-" + deux(d.getMonth() + 1) + "-" + deux(d.getDate()) + "T" + deux(d.getHours()) + ":" + deux(d.getMinutes()); };
  const deChamp = (v) => { const t = v ? new Date(v).getTime() : NaN; return isNaN(t) ? null : t; };

  // ---------- écran ----------
  const PERIODES = [["24h", "24 h"], ["3j", "3 j"], ["1s", "1 sem."], ["1m", "1 mois"], ["3m", "3 mois"], ["6m", "6 mois"], ["1a", "1 an"], ["tout", "Tout"]];
  const NOMS = { "24h": "24 dernières heures", "3j": "3 derniers jours", "1s": "7 derniers jours", "1m": "30 derniers jours", "3m": "3 derniers mois", "6m": "6 derniers mois", "1a": "12 derniers mois", tout: "depuis le début", dates: "période choisie" };
  const MEMOIRE = "Suivi des 24 dernières heures tenu en mémoire par le serveur : il repart de zéro à chaque redémarrage.";
  const evenements = (d) => d.genre === "detection" || d.genre === "etat";
  const tel = () => document.documentElement.classList.contains("tel");
  let E = null; // écran ouvert : {f, eq, donnees, complet, d, periode, n, de, a, r (réponse), err, vol, garde (clé -> {le, r}), lignes, minuteur}

  function valeurDite(d, v) {
    if (v === null || v === undefined) return "Inconnu";
    if (typeof v === "string" && MOTS[v.toLowerCase()]) return MOTS[v.toLowerCase()];
    if (d.cap === "activite" && C.ACTIVITE && C.ACTIVITE[v]) return C.ACTIVITE[v];
    return typeof v === "number" ? nbre(v, d.unite) : C.texte({ cap: d.cap, type: d.type, options: d.options, unite: d.unite, valeur: v });
  }
  function fermer() { if (!E) return; E.f.root.remove(); E = null; }
  function ouvrir(eq) {
    fermer();
    const f = APP.cadre({ id: "hiEcran", ecran: { nom: eq.nom }, titre: eq.nom, tete: true, panneau: "hi-panel", corps: "hi-body", fermer: fermer, aide: () => APP.guide.ouvrir("eq-historique") });
    f.titre.appendChild(el("small", "hi-sous", "Historique"));
    E = { f: f, eq: eq, donnees: null, garde: {}, n: 5, lignes: LIGNES };
    const e = E;
    dessiner();
    APP.api("GET", "/api/equipements/" + encodeURIComponent(eq.id) + "/historique", null, (err, d) => {
      if (E !== e) return;
      if (err || !d || !Array.isArray(d.donnees)) { e.err = err || "réponse inattendue du serveur"; dessiner(); return; }
      e.donnees = d.donnees; e.complet = d.complet === true;
      if (d.donnees.length) choisir(d.donnees[0]); else dessiner();
    });
  }
  const defaut = (d) => (evenements(d) ? "derniers" : E.complet ? "1m" : "24h");
  function choisir(d) {
    const possible = E.periode && (E.periode !== "derniers" || evenements(d)) && !(E.d && E.periode === defaut(E.d));
    E.d = d; E.n = 5;
    if (!possible) E.periode = defaut(d);
    lire();
  }
  const adresse = () => "/api/equipements/" + encodeURIComponent(E.eq.id) + "/historique/serie?donnee=" + encodeURIComponent(E.d.cle) + (E.periode === "dates" ? "&de=" + E.de + "&a=" + E.a : "&periode=" + E.periode + (E.periode === "derniers" ? "&n=" + E.n : ""));
  function lire(forcer) {
    const e = E, u = adresse(), g = e.garde[u];
    e.lignes = LIGNES; e.err = null; e.vol = null;
    if (g && !forcer && Date.now() - g.le < FRAIS_MS) { e.r = g.r; dessiner(); return; }
    e.vol = u; dessiner();
    APP.api("GET", u, null, (err, r) => {
      if (E !== e || e.vol !== u) return; // une autre donnée ou une autre période a été choisie
      e.vol = null;
      if (err || !r || !Array.isArray(r.points)) { e.r = null; e.err = err || "réponse inattendue du serveur"; } else { e.r = r; e.garde[u] = { le: Date.now(), r: r }; }
      dessiner();
    });
  }
  function puces(nom, l, actif, fn, cls) {
    const w = el("div", "hi-puces " + cls); w.setAttribute("role", "group"); w.setAttribute("aria-label", nom);
    l.forEach((x) => {
      const b = el("button", "eq-filtre" + (x[0] === actif ? " on" : ""), x[1]); b.type = "button"; b.setAttribute("aria-pressed", x[0] === actif ? "true" : "false");
      b.dataset.cle = x[0]; b.onclick = () => fn(x[0]); w.appendChild(b);
    });
    return w;
  }
  // Rangée de puces refaite : même défilement, puce choisie visible, focus gardé
  function remplacer(hote, w) {
    const a = hote.querySelector(".hi-puces"), foyer = a && a.contains(document.activeElement) ? document.activeElement.dataset.cle : null, x = a ? a.scrollLeft : 0;
    if (a) a.replaceWith(w); else hote.appendChild(w);
    w.scrollLeft = x;
    const on = w.querySelector(".on");
    if (on && (on.offsetLeft < w.scrollLeft || on.offsetLeft + on.offsetWidth > w.scrollLeft + w.clientWidth)) w.scrollLeft = on.offsetLeft - 8;
    if (foyer) { const b = [...w.children].filter((y) => y.dataset.cle === foyer)[0]; if (b) b.focus({ preventScroll: true }); }
  }
  function dessiner() {
    const b = E.f.body;
    if (!E.zones) {
      E.zones = { donnees: tel() ? el("div", "hi-rang") : E.f.tete, periodes: el("div", "hi-rang"), corps: el("div", "hi-corps") };
      if (tel()) b.appendChild(E.zones.donnees);
      b.appendChild(E.zones.periodes); b.appendChild(E.zones.corps);
    }
    const c = E.zones.corps;
    if (!E.donnees) { c.textContent = ""; c.appendChild(note(E.err ? "Historique indisponible : " + E.err : "Lecture de l'historique…")); return; }
    if (!E.donnees.length) { c.textContent = ""; c.appendChild(note("Aucune donnée à suivre pour cet appareil.")); return; }
    if (E.donnees.length > 1) remplacer(E.zones.donnees, puces("Donnée", E.donnees.map((d) => [d.cle, d.libelle]), E.d.cle, (k) => choisir(E.donnees.filter((d) => d.cle === k)[0]), "hi-donnees"));
    const l = PERIODES.filter((p) => E.complet || p[0] === "24h" || p[0] === "tout"), ev = evenements(E.d);
    remplacer(E.zones.periodes, puces("Période", (ev ? [["derniers", "5 " + (E.d.genre === "etat" ? "derniers" : mots(E.d).derniers)]] : []).concat(l), E.periode, (p) => { E.periode = p; E.n = 5; lire(E.r && E.r.periode === p); }, "hi-periodes"));
    c.className = "hi-corps" + (E.vol ? " hi-lit" : "");
    c.setAttribute("aria-busy", E.vol ? "true" : "false");
    if (E.vol && E.r && E.r.cle === E.d.cle) return; // nouvelle période : l'affichage d'avant reste, estompé, jusqu'à la réponse
    c.textContent = "";
    if (E.vol) { c.appendChild(note("Lecture de l'historique…")); return; }
    if (E.err) {
      const k = note("Historique indisponible : " + E.err), r = el("button", "b-small", "Réessayer");
      r.type = "button"; r.onclick = () => lire(true); k.appendChild(r); c.appendChild(k); return;
    }
    tableau(c, E.r);
  }
  function note(txt) { const k = el("div", "hi-carte hi-note"); k.appendChild(el("p", "", txt)); return k; }
  function cles(l) {
    const w = el("dl", "hi-cles");
    l.forEach((x) => { const k = el("div", "hi-cle"); k.appendChild(el("dt", "", x[0])); const v = el("dd", "", x[1]); if (x[2]) { v.appendChild(document.createTextNode(" ")); v.appendChild(el("small", "", x[2])); } k.appendChild(v); w.appendChild(k); });
    return w;
  }
  const quand = (t, r) => (r.fin - r.debut <= 2 * JOUR + MIN ? "à " + heure(t) : "le " + ditDate(t));
  // Du / Au : bornes de la période affichée ; les changer passe en « période choisie »
  function dates(r) {
    const w = el("div", "hi-dates"), champs = [], err = el("p", "hi-erreur"); err.hidden = true; err.setAttribute("role", "alert");
    [["Du", r.debut], ["Au", r.fin]].forEach((x) => {
      const l = el("label", "hi-date"), i = el("input");
      l.appendChild(el("span", "", x[0])); i.type = "datetime-local"; i.value = versChamp(x[1]); i.max = versChamp(Date.now()); l.appendChild(i); w.appendChild(l); champs.push(i);
    });
    const change = () => {
      const de = deChamp(champs[0].value), a = deChamp(champs[1].value);
      if (de === null || a === null) return;
      err.hidden = de < a; err.textContent = "Le début doit précéder la fin.";
      if (de >= a) return;
      E.periode = "dates"; E.de = de; E.a = a + (a % MIN ? 0 : MIN - 1); lire(); // la minute de fin est comprise
    };
    champs.forEach((i) => { i.onchange = change; });
    w.appendChild(err);
    return w;
  }
  function tableau(c, r) {
    const d = Object.assign({}, E.d, { genre: r.genre, unite: r.unite || E.d.unite }), ev = evenements(d), connu = r.points.some((p) => p.v !== null);
    const k = el("section", "hi-carte hi-graphique"), t = el("h3", "hi-titre"), g = el("div", "hi-dessin");
    const principal = el("div", "hi-principal" + (ev ? " hi-double" : ""));
    if (ev) k.appendChild(t); else { const h = el("div", "hi-haut"); h.appendChild(t); h.appendChild(dates(r)); k.appendChild(h); }
    k.appendChild(g); principal.appendChild(k);
    if (!connu) { t.textContent = d.libelle; g.className += " hi-vide-txt"; g.appendChild(el("p", "", r.source === "memoire" ? "Le suivi commence : le graphique se remplira au fil des lectures." : "Aucune donnée enregistrée sur cette période.")); }
    if (d.genre === "detection") detection(c, r, d, t, g, connu);
    else if (d.genre === "etat") etat(c, r, d, t, g, connu);
    else if (d.genre === "compteur") compteur(c, r, d, t, g, connu);
    else mesure(c, r, d, t, g, connu);
    c.appendChild(principal);
    if (ev) principal.appendChild(liste(r, d));
    const pied = [r.depuis && connu ? "Données depuis le " + new Date(r.depuis).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }) + "." : "",
      E.eq.simule ? "Données fictives, calculées par le simulateur sur " + (r.source === "memoire" ? "24 heures." : "12 mois.") : r.source === "memoire" ? MEMOIRE : E.complet && (ev || !r.pas) && r.depuis ? "Home Assistant efface ce détail après 10 jours par défaut." : "",
      r.tronque ? "Trop de changements : les plus anciens ne sont pas montrés." : ""].filter(Boolean).join(" ");
    c.appendChild(el("p", "hi-pied", pied));
  }
  // ---------- valeurs clés et graphique, par genre ----------
  function detection(c, r, d, t, g, connu) {
    const m = mots(d), l = passages(r.points), comptes = l.filter((x) => !x.avant), z = l[l.length - 1], fin = r.fin, T = l.reduce((s, x) => s + (x.fin === null ? fin : x.fin) - x.debut, 0);
    const long = l.reduce((a, x) => { const y = (x.fin === null ? fin : x.fin) - x.debut; return !a || y > a.d ? { d: y, t: x.debut } : a; }, null), n = comptes.length;
    c.appendChild(cles([[m.dernier, z ? heure(z.debut) : "—", z ? (z.fin === null ? "en cours" : ditJour(z.debut, Date.now()).toLowerCase()) : "aucun sur la période"],
      [m.s.charAt(0).toUpperCase() + m.s.slice(1), connu ? String(n) : "—", connu ? "en " + duree(fin - Math.max(r.debut, r.depuis || 0)) : ""], [m.temps, connu ? duree(T) : "—", ""], ["Le plus long", long ? duree(long.d) : "—", long ? quand(long.t, r) : ""]]));
    if (!connu) return;
    if (r.periode === "derniers" || fin - r.debut <= 3 * JOUR + MIN) {
      t.textContent = r.periode === "derniers" ? (n > 1 ? "Les " + n + " " + m.derniers + " " + m.s : m.dernier) : m.s.charAt(0).toUpperCase() + m.s.slice(1) + ", " + NOMS[r.periode];
      g.appendChild(frise(r, d)); return;
    }
    const u = parBarres(fin - r.debut), b = compterPar(l, Math.max(r.debut, r.depuis || 0), fin, u);
    t.textContent = (m.duree ? "Temps ON" : m.s.charAt(0).toUpperCase() + m.s.slice(1)) + " par " + u;
    g.appendChild(graphique(b.map((x) => ({ t: x.t, f: x.f, v: m.duree ? x.d / HEURE : x.n })), { barres: true, u: u, entier: !m.duree, unite: m.duree ? "h" : "", cls: "hi-chaud",
      dit: (x) => ditGroupe(x, u) + " : " + (m.duree ? duree(x.v * HEURE) : x.v + " " + (x.v > 1 ? m.s : m.un)) }));
  }
  function etat(c, r, d, t, g, connu) {
    const l = etapes(r.points), z = l[l.length - 1], n = l.filter((x) => !x.avant).length, par = {}, fin = r.fin;
    let total = 0;
    l.forEach((x) => { const y = (x.fin === null ? fin : x.fin) - x.debut; par[x.v] = (par[x.v] || 0) + y; total += y; });
    const f = Object.keys(par).sort((a, b) => par[b] - par[a])[0];
    c.appendChild(cles([["État à la fin", z ? valeurDite(d, z.v) : "—", ""], ["Changements", connu ? String(n) : "—", connu ? "en " + duree(fin - Math.max(r.debut, r.depuis || 0)) : ""],
      ["Le plus présent", f ? valeurDite(d, f) : "—", f && total ? Math.round(par[f] * 100 / total) + " % du temps" : ""], ["Dernier changement", z && !z.avant ? heure(z.debut) : "—", z && !z.avant ? ditJour(z.debut, Date.now()).toLowerCase() : "aucun sur la période"]]));
    if (!connu) return;
    t.textContent = r.periode === "derniers" ? (n > 1 ? "Les " + n + " derniers changements" : "Dernier changement") : d.libelle + ", " + NOMS[r.periode];
    g.appendChild(frise(r, d));
  }
  function mesure(c, r, d, t, g, connu) {
    const l = r.points.filter((p) => p.v !== null), bas = (p) => (p.b === null || p.b === undefined ? p.v : p.b), haut = (p) => (p.m === null || p.m === undefined ? p.v : p.m);
    const lo = l.reduce((a, p) => (!a || bas(p) < bas(a) ? p : a), null), hi = l.reduce((a, p) => (!a || haut(p) > haut(a) ? p : a), null), v = typeof d.valeur === "number" ? d.valeur : null;
    c.appendChild(cles([["Actuelle", nbre(v, d.unite), ""], ["Moyenne", nbre(moyenne(l), d.unite), ""], ["Minimum", lo ? nbre(bas(lo), d.unite) : "—", lo ? quand(lo.t, r) : ""], ["Maximum", hi ? nbre(haut(hi), d.unite) : "—", hi ? quand(hi.t, r) : ""]]));
    if (!connu) return;
    const u = parCourbe(r.fin - r.debut), p = u ? regrouper(r.points, r.pas, Math.max(r.debut, r.depuis || 0), r.fin, u, false) : grille(r.points, r.pas);
    t.textContent = d.libelle + (u ? " par " + u : ", " + NOMS[r.periode]);
    g.appendChild(graphique(p, { u: u, unite: d.unite, dit: (x) => (u ? ditGroupe(x, u) : (r.fin - r.debut > JOUR + MIN ? ditJour(x.t, Date.now()) + " " : "") + heure(x.t)) + " : " + (x.v === null ? "aucune donnée" : nbre(x.v, d.unite) + (haut(x) > bas(x) ? " (" + nbre(bas(x)) + " à " + nbre(haut(x), d.unite) + ")" : "")) }));
    if (p.some((x) => x.v !== null && haut(x) > bas(x))) g.appendChild(el("p", "hi-legende", "Trait : moyenne. Bande : du minimum au maximum."));
  }
  function compteur(c, r, d, t, g, connu) {
    const u = parBarres(r.fin - r.debut), b = regrouper(r.points, r.pas, Math.max(r.debut, r.depuis || 0), r.fin, u, true), heures = u === "heure", parQuoi = heures ? "heure" : "jour";
    const T = (r.fin - Math.max(r.debut, r.depuis || 0)) / (heures ? HEURE : JOUR), jours = heures || u === "jour" ? b : regrouper(r.points, r.pas, Math.max(r.debut, r.depuis || 0), r.fin, "jour", true);
    const fort = jours.reduce((a, x) => (x.v !== null && (!a || x.v > a.v) ? x : a), null), ecart = r.precedent > 0 && r.total !== null ? Math.round((r.total / r.precedent - 1) * 100) : null;
    c.appendChild(cles([["Total", nbre(r.total, d.unite), ""], ["Moyenne par " + parQuoi, r.total === null ? "—" : nbre(r.total / Math.max(1, T), d.unite), ""],
      [heures ? "Heure la plus forte" : "Jour le plus fort", fort ? nbre(fort.v, d.unite) : "—", fort && fort.v > 0 ? quand(fort.t, r) : ""],
      ["Période précédente", nbre(r.precedent, d.unite), ecart === null ? "" : ecart === 0 ? "inchangé" : (ecart > 0 ? "+" : "−") + Math.abs(ecart) + " % depuis"]]));
    if (!connu) return;
    t.textContent = d.libelle + " par " + u;
    g.appendChild(graphique(b, { barres: true, u: u, unite: d.unite, dit: (x) => ditGroupe(x, u) + " : " + (x.v === null ? "aucune donnée" : nbre(x.v, d.unite)) }));
  }
  function ditGroupe(x, u) {
    const d = new Date(x.t);
    return u === "heure" ? ditJour(x.t, Date.now()) + " " + heure(x.t) + " à " + heure(x.f) : u === "mois" ? d.toLocaleDateString("fr-FR", { month: "long", year: "numeric" }) : u === "semaine" ? "Semaine du " + ditDate(x.t) : d.toLocaleDateString("fr-FR", { weekday: "short", day: "numeric", month: "long" });
  }
  function axe(l) {
    const a = el("div", "hi-axe"); a.setAttribute("aria-hidden", "true");
    l.forEach((g) => { const x = el("span", g.fort ? "hi-fort" : "", g.txt); x.style.left = g.x + "%"; a.appendChild(x); });
    return a;
  }
  const places = () => (tel() ? 4 : 8);
  function frise(r, d) {
    const w = el("div", "hi-frise"), b = el("div", "hi-barre"), teinte = teintes(r.points), n = passages(r.points).length, fin = Math.max(r.fin, r.debut + MIN);
    b.setAttribute("role", "img");
    b.setAttribute("aria-label", d.genre === "detection" ? n + " " + (n > 1 ? mots(d).s : mots(d).un) + ", détail dans la liste" : "Suite des états, détail dans la liste");
    segments(r.points, r.debut, fin).forEach((g) => {
      const txt = d.genre === "etat" ? valeurDite(d, g.v) : "", x = el("i", "hi-seg hi-" + teinte(g.v), txt && g.l >= txt.length * (tel() ? 3 : 1.8) + 2 ? txt : "");
      x.style.left = g.x + "%"; x.style.width = g.l + "%";
      b.appendChild(x);
    });
    w.appendChild(b); w.appendChild(axe(graduations(r.debut, fin, tel() ? 4 : 6)));
    return w;
  }
  const SVG = "http://www.w3.org/2000/svg";
  const sv = (t, a) => { const n = document.createElementNS(SVG, t); Object.keys(a).forEach((k) => n.setAttribute(k, a[k])); return n; };
  // Graphique : barres (depuis zéro) ou courbe ; lecture d'un pas au doigt ou au clavier par un curseur natif (input range) transparent posé sur le tracé : aria-valuetext dit le pas
  function graphique(points, o) {
    const w = el("div", "hi-conso"), n = points.length, vals = points.filter((p) => p.v !== null);
    const max = echelle(Math.max.apply(null, vals.map((p) => p.v)), o.entier);
    const gr = o.barres ? [0, max / 2, max] : bornes(Math.min.apply(null, vals.map((p) => (typeof p.b === "number" ? p.b : p.v))), Math.max.apply(null, vals.map((p) => (typeof p.m === "number" ? p.m : p.v))));
    const lo = gr[0], hi = gr[gr.length - 1], pct = (v) => 100 - (v - lo) / (hi - lo) * 100;
    const y = el("div", "hi-y"); y.setAttribute("aria-hidden", "true");
    // toutes les graduations dans la même colonne : la plus large (invisible) donne la largeur
    y.appendChild(el("b", "", gr.map((v) => nbre(v)).sort((a, b) => b.length - a.length)[0]));
    gr.forEach((v) => { const s = el("span", "", nbre(v)); s.style.top = pct(v) + "%"; y.appendChild(s); });
    const z = el("div", "hi-zone"), g = sv("svg", { viewBox: "0 0 " + n + " 100", preserveAspectRatio: "none", "aria-hidden": "true" });
    gr.forEach((v) => g.appendChild(sv("line", { class: "hi-grille", x1: 0, x2: n, y1: pct(v), y2: pct(v) })));
    if (o.barres) points.forEach((p, i) => { if (p.v > 0) { const h = Math.max(1, p.v / max * 100); g.appendChild(sv("rect", { class: "hi-colonne" + (o.cls ? " " + o.cls : ""), x: i + 0.18, y: 100 - h, width: 0.64, height: h })); } });
    else { const t = trace(points, lo, hi); g.appendChild(sv("path", { class: "hi-aire", d: t.bande })); g.appendChild(sv("path", { class: "hi-trait", d: t.ligne })); }
    z.appendChild(g);
    const trait = el("i", "hi-curseur"), lu = el("p", "hi-lu"), r = el("input", "hi-range");
    r.type = "range"; r.min = 0; r.max = n - 1; r.step = 1; r.value = n - 1;
    r.setAttribute("aria-label", "Lecture du graphique");
    const poser = (i) => {
      trait.hidden = i === null;
      if (i !== null) trait.style.left = (i + 0.5) * 100 / n + "%";
      lu.textContent = i === null ? "Touchez le graphique pour lire une valeur." : o.dit(points[i]);
      r.setAttribute("aria-valuetext", o.dit(points[i === null ? n - 1 : i]));
    };
    poser(null);
    const lire = () => poser(Number(r.value));
    r.oninput = lire;
    r.onclick = lire; // appui sur le pas déjà choisi par défaut : aucun « input »
    z.appendChild(trait); z.appendChild(r);
    w.appendChild(y); w.appendChild(z);
    if (o.barres && o.u !== "heure") {
      const k = Math.ceil(n / places()), l = [];
      points.forEach((p, i) => { if (i % k === 0) { const d = new Date(p.t); l.push({ x: (i + 0.5) * 100 / n, txt: o.u === "mois" ? mois(d) : court(d), fort: false }); } });
      w.appendChild(axe(l));
    } else w.appendChild(axe(graduations(points[0].t, points[n - 1].f, places())));
    const b = el("div", "hi-trace"); b.appendChild(lu); b.appendChild(w);
    return b;
  }
  // ---------- liste des événements ----------
  function liste(r, d) {
    const k = el("section", "hi-carte hi-liste"), ul = el("ul", "hi-lignes"), bool = d.genre === "detection", teinte = teintes(r.points), n = Date.now();
    k.appendChild(dates(r));
    ul.setAttribute("role", "list");
    const l = (bool ? passages(r.points) : etapes(r.points)).reverse();
    l.slice(0, E.lignes).forEach((x) => {
      const li = el("li", "hi-ligne"), p = el("i", "hi-pt hi-" + (bool ? "on" : teinte(x.v))), fin = x.fin === null ? Math.min(n, r.fin) : x.fin, h = el("time", "hi-quand", (x.avant ? "avant " : x.a ? "vers " : "") + ditJour(x.debut, n) + " " + heure(x.debut));
      p.setAttribute("aria-hidden", "true"); h.dateTime = new Date(x.debut).toISOString();
      li.appendChild(p);
      if (!bool) li.appendChild(el("b", "hi-v", valeurDite(d, x.v)));
      li.appendChild(h);
      li.appendChild(el("span", "hi-duree", (x.fin === null && r.fin >= n - 2 * MIN ? "en cours, " : x.avant ? "plus de " : "") + duree(fin - x.debut)));
      ul.appendChild(li);
    });
    if (!l.length) ul.appendChild(el("li", "hi-rien", bool ? "Aucun" + (/^(ouverture|alerte)$/.test(mots(d).un) ? "e " : " ") + mots(d).un + " sur cette période." : "Aucun changement sur cette période."));
    k.appendChild(ul);
    const plus = (txt, fn) => { const b = el("button", "b-small hi-plus", txt); b.type = "button"; b.onclick = fn; k.appendChild(b); };
    if (r.periode === "derniers" && r.complet) plus("5 plus " + (mots(d).derniers === "dernières" && bool ? "anciennes" : "anciens"), () => { E.n = Math.min(200, E.n + 5); lire(); });
    else if (l.length > E.lignes) plus("Afficher plus (" + (l.length - E.lignes) + ")", () => { E.lignes += LIGNES; const v = k.querySelector(".hi-lignes").scrollTop, s = liste(r, d); k.replaceWith(s); s.querySelector(".hi-lignes").scrollTop = v; });
    return k;
  }
  // Bouton de la fiche : seulement si le serveur annonce une donnée suivie (eq.historique)
  function bouton(eq) {
    if (!eq || eq.absent || eq.historique !== true) return null;
    const b = el("button", "eq-action hi-ouvrir", "Historique");
    b.type = "button"; b.setAttribute("aria-label", "Historique de " + eq.nom);
    b.onclick = () => ouvrir(eq);
    return b;
  }
  APP.historique = { bouton, ouvrir, age, duree, segments, passages, etapes, graduations, groupes, regrouper, grille, compterPar, teintes, ditJour, dit, echelle, bornes, trace, versChamp, deChamp, parBarres, parCourbe };
})();
// FIN
