// @zone equipements-vue | Historique d'un capteur de présence, puissance et énergie de tout équipement (étape historique-conso, demande du 24/12) (étape historique-presence, demande du 23/12 : « le même niveau d'information » que Home Assistant ; règle « Historique » de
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

  // Consommation (étape historique-conso) : graduation haute « ronde » (1, 2, 2,5, 5 × 10^n), résumé et texte d'un pas ; nombres à la française, unité de la source
  function echelle(max) {
    if (!(max > 0)) return 1;
    const p = Math.pow(10, Math.floor(Math.log10(max)));
    return [1, 2, 2.5, 5, 10].map((k) => k * p).filter((x) => x >= max * 0.999)[0];
  }
  const nbre = (v, u) => C.mille(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : Math.abs(v) >= 1 ? 2 : 3) + (u ? " " + u : "");
  const heure = (t) => { const d = new Date(t); return d.getHours() + ":" + deux(d.getMinutes()); };
  function pic(s) {
    let r = null;
    s.points.forEach((p) => { const v = s.genre === "energie" ? p.v : p.m; if (v !== null && (!r || v > r.v)) r = { v: v, t: Date.parse(p.t) }; });
    return r;
  }
  function moyenne(s) { const l = s.points.filter((p) => p.v !== null); return l.length ? l.reduce((a, p) => a + p.v, 0) / l.length : null; }
  function ditPas(s, i) {
    const p = s.points[i], t = Date.parse(p.t), quand = heure(t) + " à " + heure(t + s.pas) + " : ";
    if (p.v === null) return quand + "inconnu";
    return quand + nbre(p.v, s.unite) + (s.genre === "puissance" && p.m > p.v * 1.05 ? " (pic " + nbre(p.m, s.unite) + ")" : "");
  }
  // Tracé en marches d'une série de n pas dans un repère n × 100 ; un trou (inconnu) coupe la ligne -> {ligne, aire}
  function trace(points, max) {
    let ligne = "", aire = "", ouvert = -1;
    const y = (v) => Math.round((100 - Math.max(0, Math.min(1, v / max)) * 100) * 100) / 100;
    points.forEach((p, i) => {
      if (p.v === null) { if (ouvert >= 0) aire += "V100H" + ouvert + "Z"; ouvert = -1; return; }
      const debutT = ouvert < 0;
      if (debutT) { ouvert = i; aire += "M" + i + " 100"; }
      ligne += (debutT ? "M" + i + " " + y(p.v) : "V" + y(p.v)) + "H" + (i + 1);
      aire += "V" + y(p.v) + "H" + (i + 1);
    });
    if (ouvert >= 0) aire += "V100H" + ouvert + "Z";
    return { ligne: ligne, aire: aire };
  }

  // ---------- dessin ----------
  const MEMOIRE = "Suivi tenu en mémoire par le serveur, jamais enregistré : il repart de zéro à chaque redémarrage.";
  let curseur = {}, foyer = null; // consommation : heure lue par série, série dont le curseur a le focus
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
    // « Afficher moins » (demande du 24/12) : retour aux premières lignes, la carte ramenée à l'écran
    if (l.length > PREMIERS) {
      const r = el("div", "hi-boutons");
      if (l.length > n) {
        const b = el("button", "eq-action hi-plus", "Afficher plus (" + (l.length - n) + ")");
        b.onclick = () => { plus[cle] = n + PAS; refaire(); };
        r.appendChild(b);
      }
      if (n > PREMIERS) {
        const m = el("button", "eq-action hi-moins", "Afficher moins");
        m.onclick = () => { delete plus[cle]; const k = refaire(cle); if (k) k.scrollIntoView({ block: "nearest" }); };
        r.appendChild(m);
      }
      w.appendChild(r);
    }
    return w;
  }
  const SVG = "http://www.w3.org/2000/svg";
  const sv = (t, a) => { const n = document.createElementNS(SVG, t); Object.keys(a).forEach((k) => n.setAttribute(k, a[k])); return n; };
  // Graphique d'une consommation : courbe en marches (puissance, 5 min) ou barres (énergie, une par heure) ; lecture d'un pas au doigt ou au clavier par un curseur natif
  // (input range) transparent posé sur le tracé : aria-valuetext dit le pas
  function graphique(s, cle) {
    const w = el("div", "hi-conso"), n = s.points.length, energie = s.genre === "energie", debut = Date.parse(s.points[0].t), fin = debut + n * s.pas;
    const max = echelle(Math.max.apply(null, s.points.map((p) => p.v || 0)));
    const y = el("div", "hi-y"); y.setAttribute("aria-hidden", "true");
    [max, max / 2, 0].forEach((v) => y.appendChild(el("span", "", nbre(v))));
    const z = el("div", "hi-zone"), g = sv("svg", { viewBox: "0 0 " + n + " 100", preserveAspectRatio: "none", "aria-hidden": "true" });
    [0, 50, 100].forEach((v) => g.appendChild(sv("line", { class: "hi-grille", x1: 0, x2: n, y1: v, y2: v })));
    if (energie) s.points.forEach((p, i) => { if (p.v > 0) { const h = Math.max(1, p.v / max * 100); g.appendChild(sv("rect", { class: "hi-colonne", x: i + 0.1, y: 100 - h, width: 0.8, height: h })); } });
    else { const t = trace(s.points, max); g.appendChild(sv("path", { class: "hi-aire", d: t.aire })); g.appendChild(sv("path", { class: "hi-trait", d: t.ligne })); }
    z.appendChild(g);
    const trait = el("i", "hi-curseur"), lu = el("div", "hi-lu"), r = el("input", "hi-range");
    r.type = "range"; r.min = 0; r.max = n - 1; r.step = 1;
    r.setAttribute("aria-label", (s.libelle || "Consommation") + ", lecture dans le temps");
    const poser = (i) => {
      trait.hidden = i === null;
      if (i !== null) { trait.style.left = (i + 0.5) * 100 / n + "%"; r.value = i; }
      lu.textContent = i === null ? "Touchez le graphique pour lire une heure." : ditPas(s, i);
      r.setAttribute("aria-valuetext", ditPas(s, i === null ? n - 1 : i));
    };
    r.value = n - 1;
    const i0 = curseur[cle] ? Math.floor((curseur[cle] - debut) / s.pas) : -1;
    poser(i0 >= 0 && i0 < n ? i0 : null);
    const lire = () => { const i = Number(r.value); curseur[cle] = debut + (i + 0.5) * s.pas; poser(i); };
    r.oninput = lire;
    r.onclick = lire; // appui sur le pas déjà choisi par défaut : aucun « input »
    r.onfocus = () => { foyer = cle; };
    r.onblur = () => { if (r.isConnected) foyer = null; };
    if (foyer === cle) requestAnimationFrame(() => { if (r.isConnected && document.activeElement === document.body) r.focus({ preventScroll: true }); });
    z.appendChild(trait); z.appendChild(r);
    w.appendChild(y); w.appendChild(z);
    const a = el("div", "hi-axe"); a.setAttribute("aria-hidden", "true");
    graduations(debut, fin).forEach((q) => { const x = el("span", q.jour ? "hi-minuit" : "", q.txt); x.style.left = q.x + "%"; a.appendChild(x); });
    w.appendChild(a);
    const b = el("div", ""); b.appendChild(w); b.appendChild(lu);
    return b;
  }
  function carteConso(s, c0, cle) {
    const energie = s.genre === "energie", k = C.carte(s.libelle && !/^(puissance|énergie)$/i.test(s.libelle) ? s.libelle + " · 24 heures" : (energie ? "Énergie" : "Puissance") + " · 24 heures");
    k.className += " hi-carte";
    if (!s.points.some((p) => p.v !== null)) {
      k.appendChild(el("div", "eq-note", s.source === "hub" ? "Le hub n'a pas d'historique pour cette mesure." : "Le suivi commence : la courbe se remplira au fil des lectures."));
    } else {
      const p = pic(s), m = moyenne(s);
      if (energie) k.appendChild(C.grand(nbre(s.total, s.unite), "", "sur 24 h"));
      else k.appendChild(C.grand(c0 && typeof c0.valeur === "number" ? nbre(c0.valeur, s.unite) : "—", "", "en ce moment"));
      k.appendChild(el("div", "eq-note hi-resume", energie ? (p && p.v > 0 ? "Heure la plus forte : " + ditPas(s, s.points.findIndex((x) => Date.parse(x.t) === p.t)) : "Aucune consommation sur la période.")
        : "Moyenne " + nbre(m, s.unite) + " · pic " + nbre(p.v, s.unite) + " vers " + heure(p.t)));
      k.appendChild(graphique(s, cle));
    }
    if (s.source === "memoire") k.appendChild(el("div", "eq-note", MEMOIRE));
    return k;
  }
  // Capacité actuelle d'une série (valeur la plus fraîche de l'équipement)
  const actuelle = (eq, s) => C.caps(eq).filter((c) => c.element === s.element && c.cap === s.cap)[0] || null;
  function depuisQuand(s, maintenant) {
    const l = changements(s.points), p0 = s.points[0];
    if (l.length) return age(maintenant - Date.parse(l[0].t));
    return p0 && maintenant - Date.parse(p0.t) >= JOUR - 60000 ? "depuis plus de 24 h" : "";
  }
  function dessiner(eq, box, etat) {
    const refaire = (cle) => { dessiner(eq, box, etat); return [...box.children].filter((x) => x.dataset.serie === cle)[0]; };
    box.textContent = "";
    const g = garde && garde.id === eq.id ? garde : null;
    if (!g || (!g.d && !g.err)) { const c = C.carte("Historique"); c.appendChild(el("div", "eq-note", "Lecture de l'historique…")); box.appendChild(c); return; }
    if (!g.d) { const c = C.carte("Historique"); c.appendChild(el("div", "eq-note", "Historique indisponible : " + g.err)); box.appendChild(c); return; }
    const debut = Date.parse(g.d.debut), fin = Date.parse(g.d.fin), maintenant = fin + (Date.now() - g.le);
    g.d.series.forEach((s, i) => {
      const c0 = actuelle(eq, s), cle = eq.id + "|" + s.element + "|" + s.cap, presence = s.genre === "presence";
      if (s.genre === "puissance" || s.genre === "energie") { box.appendChild(carteConso(s, c0, cle)); return; }
      const quand = depuisQuand(s, maintenant), premiere = presence && !g.d.series.slice(0, i).some((x) => x.genre === "presence");
      const k = C.carte(premiere ? "Historique" : s.libelle || "Historique");
      k.className += " hi-carte"; k.dataset.serie = cle;
      if (premiere) { if (etat && quand) etat.textContent = " " + quand; }
      else { const t = C.grand(c0 && c0.valeur !== null && c0.valeur !== undefined ? dit(c0.valeur) : "—", "", quand); k.appendChild(t); }
      if (!s.points.length) k.appendChild(el("div", "eq-note", s.source === "hub" ? "Le hub n'enregistre pas l'historique de ce capteur." : "Le suivi commence : les prochains changements s'afficheront ici."));
      else {
        k.appendChild(frise(s, debut, fin));
        k.appendChild(el("div", "eq-lbl", "Activité"));
        k.appendChild(activite(s, cle, maintenant, refaire));
      }
      if (s.source === "memoire") k.appendChild(el("div", "eq-note", MEMOIRE));
      if (s.tronque) k.appendChild(el("div", "eq-note", "Trop de changements : les plus anciens ne sont pas montrés."));
      box.appendChild(k);
    });
  }
  // Équipement qui mesure une puissance ou une énergie (diagnostic de Home Assistant compris) : cartes de consommation dans sa configuration
  const conso = (eq) => C.caps(eq).some((c) => [c.cap, c.nature].some((x) => x === "puissance" || x === "energie"));
  // Pose les cartes dans la configuration ; etat : ancienneté à côté de l'état du capteur (carte « État »)
  function monter(eq, parent, etat) {
    if (typeof eq.brouillon === "function" || eq.absent) return;
    const box = el("div", "hi-box");
    parent.appendChild(box);
    const sig = C.caps(eq).filter((c) => c.cap === "presence" || c.cap === "mesure" || c.nature === "mesure").map((c) => [c.element, c.cap, c.valeur, c.derniere]).join("|");
    if (!garde || garde.id !== eq.id) { garde = { id: eq.id }; plus = {}; curseur = {}; foyer = null; }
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
  APP.historique = { monter: monter, age: age, segments: segments, graduations: graduations, changements: changements, teintes: teintes, titreJour: titreJour, dit: dit, echelle: echelle, trace: trace, ditPas: ditPas, pic: pic, conso: conso };
})();
// FIN
