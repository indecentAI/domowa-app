// @zone equipements-vue | Historique d'un capteur de présence (étape historique-presence, demande du 23/12 : « le même niveau d'information » que Home Assistant ; règle « Historique » de
// .claude/rules/equipements.md) : dans la configuration (famille mouvement), une carte par série : état et ancienneté, frise des 24 dernières heures, activité par jour à la seconde.
// Lecture : GET /api/equipements/:id/historique à l'ouverture, quand la valeur change, sinon au plus une fois par minute ; dernière réponse gardée en mémoire pour l'appareil ouvert seulement.
(function () {
  "use strict";
  const APP = window.APP, C = APP.cartes;
  const FRAIS_MS = 60000, PREMIERS = 8, PAS = 30, JOUR = 86400000;
  const el = (t, c, x) => { const n = document.createElement(t); if (c) n.className = c; if (x !== undefined) n.textContent = x; return n; };
  const deux = (n) => ("0" + n).slice(-2);
  // États en anglais que des capteurs publient tels quels (états en texte)
  const MOTS = { light: "Clair", dark: "Sombre" };
  const dit = (v) => (v === null ? "Inconnu" : v === true ? "Détecté" : v === false ? "Non détecté" : MOTS[String(v).toLowerCase()] || String(v));

  // ---------- fonctions pures (essais unitaires) ----------
  function age(ms) {
    const m = Math.floor(ms / 60000), h = Math.floor(m / 60);
    if (m < 1) return "à l'instant";
    return "il y a " + (m < 60 ? m + " min" : h + " h" + (h < 6 && m % 60 ? " " + deux(m % 60) : ""));
  }
  // Couleur d'une valeur : elle suit la valeur, jamais son rang (présence : on, off ; textes : clair, sombre, puis ordre alphabétique ; au-delà : autre)
  function teintes(points) {
    const r = {}, mots = [];
    points.forEach((p) => { if (typeof p.v === "string" && mots.indexOf(p.v) < 0) mots.push(p.v); });
    let n = 1;
    const connus = (v) => ({ light: "clair", dark: "sombre" })[v.toLowerCase()];
    const pris = mots.some(connus);
    mots.sort().forEach((v) => { r[v] = connus(v) || (pris ? (n++ === 1 ? "t3" : "autre") : ["clair", "sombre", "t3"][n++ - 1] || "autre"); });
    return (v) => (v === null ? "vide" : v === true ? "on" : v === false ? "off" : r[v] || "autre");
  }
  // Segments de la frise, en % de la période ; avant le premier point connu : vide
  function segments(points, debut, fin) {
    const l = [], t = (x) => Math.max(0, Math.min(100, (x - debut) * 100 / (fin - debut)));
    points.forEach((p, i) => {
      const a = t(Date.parse(p.t)), b = i + 1 < points.length ? t(Date.parse(points[i + 1].t)) : 100;
      if (p.v !== null) l.push({ v: p.v, x: a, l: b - a });
    });
    return l;
  }
  // Graduations rondes toutes les 4 heures (heure locale) ; minuit : date
  function graduations(debut, fin) {
    const l = [], d = new Date(debut);
    d.setMinutes(0, 0, 0);
    for (d.setHours(d.getHours() + 1); d.getTime() < fin; d.setHours(d.getHours() + 1)) {
      if (d.getHours() % 4) continue;
      const x = (d.getTime() - debut) * 100 / (fin - debut);
      if (x >= 4 && x <= 96) l.push({ x: x, txt: d.getHours() ? d.getHours() + ":00" : d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }), jour: !d.getHours() });
    }
    return l;
  }
  // Changements, du plus récent au plus ancien ; l'état au début de la période ou du suivi n'en est pas un
  const changements = (points) => points.filter((p) => !p.i).reverse();
  function titreJour(d, maintenant) {
    const t = d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" }), hier = new Date(maintenant);
    hier.setDate(hier.getDate() - 1);
    return (d.toDateString() === new Date(maintenant).toDateString() ? "Aujourd'hui · " : d.toDateString() === hier.toDateString() ? "Hier · " : "") + t;
  }

  // ---------- dessin ----------
  let garde = null, plus = {}; // garde : {id, sig, le, d | err} ; plus : lignes montrées par série
  function frise(s, debut, fin) {
    const w = el("div", "hi-frise"), b = el("div", "hi-barre"), teinte = teintes(s.points), chg = changements(s.points).length;
    b.setAttribute("role", "img");
    b.setAttribute("aria-label", "24 dernières heures : " + (chg ? chg + " changement" + (chg > 1 ? "s" : "") : "aucun changement") + ". Heures dans la liste « Activité ».");
    segments(s.points, debut, fin).forEach((g) => {
      const x = el("i", "hi-seg hi-" + teinte(g.v), g.l >= dit(g.v).length * 2 + 1 ? dit(g.v) : "");
      x.style.left = g.x + "%"; x.style.width = g.l + "%";
      b.appendChild(x);
    });
    w.appendChild(b);
    const a = el("div", "hi-axe"); a.setAttribute("aria-hidden", "true");
    graduations(debut, fin).forEach((g) => { const x = el("span", g.jour ? "hi-minuit" : "", g.txt); x.style.left = g.x + "%"; a.appendChild(x); });
    w.appendChild(a);
    return w;
  }
  function activite(s, cle, maintenant, refaire) {
    const w = el("div", "hi-activite"), l = changements(s.points), n = plus[cle] || PREMIERS, teinte = teintes(s.points);
    let jour = null, ul = null;
    if (!l.length) w.appendChild(el("div", "eq-note", "Aucun changement sur cette période."));
    l.slice(0, n).forEach((p) => {
      const d = new Date(p.t);
      if (d.toDateString() !== jour) { jour = d.toDateString(); w.appendChild(el("div", "hi-jour", titreJour(d, maintenant))); ul = el("ul", "hi-liste"); ul.setAttribute("role", "list"); w.appendChild(ul); }
      const li = el("li", "hi-ligne"), pt = el("i", "hi-pt hi-" + teinte(p.v)); pt.setAttribute("aria-hidden", "true");
      const h = el("time", "hi-h", (p.a ? "vers " : "") + deux(d.getHours()) + ":" + deux(d.getMinutes()) + (p.a ? "" : ":" + deux(d.getSeconds())));
      h.dateTime = p.t;
      li.appendChild(pt); li.appendChild(el("span", "hi-v", dit(p.v))); li.appendChild(h); ul.appendChild(li);
    });
    if (l.length > n) {
      const b = el("button", "eq-action hi-plus", "Afficher plus (" + (l.length - n) + ")");
      b.onclick = () => { plus[cle] = n + PAS; refaire(); };
      w.appendChild(b);
    }
    return w;
  }
  // Capacité actuelle d'une série (valeur la plus fraîche de l'équipement)
  const actuelle = (eq, s) => C.caps(eq).filter((c) => c.element === s.element && c.cap === s.cap)[0] || null;
  function depuisQuand(s, maintenant) {
    const l = changements(s.points), p0 = s.points[0];
    if (l.length) return age(maintenant - Date.parse(l[0].t));
    return p0 && maintenant - Date.parse(p0.t) >= JOUR - 60000 ? "depuis plus de 24 h" : "";
  }
  function dessiner(eq, box, etat) {
    const refaire = () => dessiner(eq, box, etat);
    box.textContent = "";
    const g = garde && garde.id === eq.id ? garde : null;
    if (!g || (!g.d && !g.err)) { const c = C.carte("Historique"); c.appendChild(el("div", "eq-note", "Lecture de l'historique…")); box.appendChild(c); return; }
    if (!g.d) { const c = C.carte("Historique"); c.appendChild(el("div", "eq-note", "Historique indisponible : " + g.err)); box.appendChild(c); return; }
    const debut = Date.parse(g.d.debut), fin = Date.parse(g.d.fin), maintenant = fin + (Date.now() - g.le);
    g.d.series.forEach((s, i) => {
      const c0 = actuelle(eq, s), cle = eq.id + "|" + s.element + "|" + s.cap, presence = s.genre === "presence";
      const quand = depuisQuand(s, maintenant), premiere = presence && !g.d.series.slice(0, i).some((x) => x.genre === "presence");
      const k = C.carte(premiere ? "Historique" : s.libelle || "Historique");
      k.className += " hi-carte";
      if (premiere) { if (etat && quand) etat.textContent = " " + quand; }
      else { const t = C.grand(c0 && c0.valeur !== null && c0.valeur !== undefined ? dit(c0.valeur) : "—", "", quand); k.appendChild(t); }
      if (!s.points.length) k.appendChild(el("div", "eq-note", s.source === "hub" ? "Le hub n'enregistre pas l'historique de ce capteur." : "Le suivi commence : les prochains changements s'afficheront ici."));
      else {
        k.appendChild(frise(s, debut, fin));
        k.appendChild(el("div", "eq-lbl", "Activité"));
        k.appendChild(activite(s, cle, maintenant, refaire));
      }
      if (s.source === "memoire") k.appendChild(el("div", "eq-note", "Suivi tenu en mémoire par le serveur, jamais enregistré : il repart de zéro à chaque redémarrage."));
      if (s.tronque) k.appendChild(el("div", "eq-note", "Trop de changements : les plus anciens ne sont pas montrés."));
      box.appendChild(k);
    });
  }
  // Pose les cartes dans la configuration ; etat : ancienneté à côté de l'état du capteur (carte « État »)
  function monter(eq, parent, etat) {
    if (typeof eq.brouillon === "function" || eq.absent) return;
    const box = el("div", "hi-box");
    parent.appendChild(box);
    const sig = C.caps(eq).filter((c) => c.cap === "presence" || c.cap === "mesure" || c.nature === "mesure").map((c) => [c.element, c.cap, c.valeur, c.derniere]).join("|");
    if (!garde || garde.id !== eq.id) { garde = { id: eq.id }; plus = {}; }
    dessiner(eq, box, etat);
    const g = garde;
    if (g.vol || (g.sig === sig && g.le && Date.now() - g.le < FRAIS_MS)) { g.voir = () => dessiner(eq, box, etat); return; }
    g.vol = true; g.sig = sig;
    g.voir = () => dessiner(eq, box, etat);
    APP.api("GET", "/api/equipements/" + encodeURIComponent(eq.id) + "/historique", null, (err, d) => {
      g.vol = false; g.le = Date.now();
      if (!err && d && Array.isArray(d.series)) { g.d = d; g.err = null; } else g.err = err || "réponse inattendue du serveur";
      if (g === garde && g.voir) g.voir();
    });
  }
  APP.historique = { monter: monter, age: age, segments: segments, graduations: graduations, changements: changements, teintes: teintes, titreJour: titreJour, dit: dit };
})();
// FIN
