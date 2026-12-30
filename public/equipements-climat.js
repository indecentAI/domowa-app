// @zone equipements-vue | Carte « Chauffage » (APP.cartes) : cadran de consigne ou de plage, halo, modes et préréglages à confirmer (« Appliquer »)
(function () {
  const el = APP.el;
  const {
    de, nb, unite, option, caps, expose, brouillons, ecrire, diffuser, peut, rond, inactif, bloc, carte, rangee, onoffCap, grand, ligne, reglage, regle, mesureChauffage, pieceChauffage,
  } = APP.cartes;

  // ---------- chauffage (V2.2 ha-climat, cadran ha-thermostat ; décisions du 24/11) ----------
  // Cadran de température (même géométrie que le cadran de luminosité de reglages.js : arc de 270°, rayon 80, curseur rond, lueur floue) : arc bleu (froid) -> rouge (chaud),
  // échelle 0-40 °C (32-104 °F ; V2.4 étape thermostat-plage, demande du 09/12), jaune de 19 à 21 °C ; appareil dont les bornes déclarées sortent de cette échelle
  // (chauffe-eau) : ses propres bornes et le dégradé sur toute leur étendue ; consigne choisie dans les bornes déclarées (jamais au-delà : Home Assistant refuse), au pas déclaré (0,5 par défaut) ; rien envoyé au geste ni à − / + : « Appliquer » (V2.5 étape climat-appliquer) ;
  // refusée en mode OFF (en_off) ; repère de la température mesurée sur l'arc.
  // Halo (rouge : chauffe, bleu : refroidit) qui éclaire la carte et la tuile : activité de Home Assistant (hvac_action) si connue ; sinon déduite du mode et de l'écart
  // consigne - mesure (0,2 °C de tolérance) ; sans mesure : du mode seul (chauffe : rouge, clim : bleu, intensité fixe ; auto : rien) ; déduite : puce « Mode chauffe ».
  // Intensité : 0,25 à 1 selon l'écart (5 °C ou plus : 1) ; sans écart connu : 0,35.
  const ACTIVITE = { heating: "Chauffe", idle: "Au repos", off: "Arrêté", cooling: "Refroidit", drying: "Déshumidification", fan: "Ventilation", preheating: "Préchauffage", defrosting: "Dégivrage" };
  const absorbee = (c, k) => ((c && c.absorbees) || []).filter((x) => x.cap === k)[0] || null;
  const MODES_CHAUD = ["heat", "heat_cool", "auto"], MODES_FROID = ["cool", "heat_cool", "auto"];
  function chaud(eq) {
    const cs = de(eq, "consigne_temperature"), m = de(eq, "mode"), o = de(eq, "onoff"), a = de(eq, "activite");
    const mesure = mesureChauffage(eq);
    const ao = absorbee(m, "onoff"), off = !!(m && m.valeur === "off") || !!(o && o.valeur === false) || !!(ao && ao.valeur === false);
    const r = { cs, m, o: o && o.role === "chauffage" ? o : null, a, mesure, off, chauffe: false, refroidit: false, estime: false, intensite: 0, activite: null };
    if (off) { r.activite = "Arrêté"; return r; }
    const v = (c) => (c && typeof c.valeur === "number" ? c.valeur : null), ecart = v(cs) !== null && v(mesure) !== null ? v(cs) - v(mesure) : null;
    const force = ecart === null ? 0.35 : 0.25 + 0.75 * Math.min(Math.abs(ecart), 5) / 5;
    if (a && typeof a.valeur === "string" && a.valeur) {
      r.chauffe = a.valeur === "heating" || a.valeur === "preheating"; r.refroidit = a.valeur === "cooling";
      r.activite = ACTIVITE[a.valeur] || a.valeur;
    } else {
      // Sans activité : appareil de chauffage seul (modes sans heat ni cool, ex. chauffe-eau ; ou sans mode) : chauffe ; sinon d'après le mode
      const mv = m && m.valeur, opts = ((m && m.options) || []).map((x) => x.code);
      const chauffant = !mv || (opts.indexOf("heat") < 0 && opts.indexOf("cool") < 0), peutChaud = chauffant || MODES_CHAUD.indexOf(mv) >= 0, peutFroid = !chauffant && MODES_FROID.indexOf(mv) >= 0;
      if (ecart !== null) { r.chauffe = peutChaud && ecart > 0.2; r.refroidit = peutFroid && ecart < -0.2; }
      else { r.chauffe = chauffant || mv === "heat"; r.refroidit = mv === "cool"; }
      r.estime = true;
      r.activite = r.chauffe ? "Mode chauffe" : r.refroidit ? "Mode clim" : ecart !== null ? "Au repos" : null;
    }
    if (r.chauffe || r.refroidit) r.intensite = force;
    return r;
  }
  // Plage de consigne (climatiseur) : « 19–24 °C »
  const plage = (c) => (c && c.valeur && typeof c.valeur.bas === "number" && typeof c.valeur.haut === "number" ? nb(c.valeur.bas, 1) + "–" + nb(c.valeur.haut, 1) + unite(c.unite || "°C") : "—");
  const degres = (c) => (c && typeof c.valeur === "number" ? nb(c.valeur, 1) + unite(c.unite || "°C") : "—");
  // « mesuré 19,5 °C » (thermomètre de l'appareil), sinon « pièce 21,3 °C » (étape radiateur-mesure : celle de la carte de l'accueil), sinon rien
  function ditMesure(eq, h, c) {
    if (h.mesure) return "mesuré " + degres({ valeur: h.mesure.valeur, unite: h.mesure.unite || (c && c.unite) });
    const p = pieceChauffage(eq);
    return p ? "pièce " + p.texte + unite(p.unite) : "";
  }
  // Halo : variables CSS de la carte ou de la tuile (classe eq-halo ; .eq-halo::before de equipements.css)
  function halo(n, h, tuile) {
    const i = h && (h.chauffe || h.refroidit) ? h.intensite : 0;
    n.classList.toggle("eq-halo", i > 0);
    if (!i) return;
    n.style.setProperty("--hc", h.chauffe ? "255,72,48" : "64,150,255");
    n.style.setProperty("--ha", (0.08 + (tuile ? 0.3 : 0.32) * i).toFixed(2));
    n.style.setProperty("--hb", Math.round((tuile ? 8 : 10) + (tuile ? 16 : 14) * i) + "px"); // 24 px au plus : plafond des lueurs fonctionnelles (banc, LUMIERES)
    n.style.setProperty("--hs", (0.12 + 0.33 * i).toFixed(2));
  }
  // Échelle du cadran (pure, essais unitaires) : {bas, haut, min, max, propre} ; teinte(f, propre) bleu -> jaune (19-21 °C) -> rouge
  function echelle(c) {
    const f = !!(c && c.unite && /F/.test(c.unite)), bas = f ? 32 : 0, haut = f ? 104 : 40;
    const mi = c && typeof c.min === "number" ? c.min : bas, ma = c && typeof c.max === "number" ? c.max : haut;
    if (mi < bas || ma > haut || ma - mi < 1) return { bas: mi, haut: ma, min: mi, max: ma, propre: true };
    return { bas, haut, min: mi, max: ma, propre: false };
  }
  // Repères de l'échelle 0-40 °C (fractions : 16 °C bleu clair, 19-21 °C jaune, 24 °C orange, 28 °C et plus rouge) ; échelle propre : dégradé réparti sur toute l'étendue
  const STOPS = [[0, [61, 123, 255]], [0.4, [127, 196, 255]], [0.475, [255, 214, 120]], [0.525, [255, 214, 120]], [0.6, [255, 138, 76]], [0.7, [255, 64, 64]], [1, [255, 64, 64]]];
  const STOPS_PROPRE = [[0, [61, 123, 255]], [0.24, [127, 196, 255]], [5 / 12, [255, 214, 120]], [7 / 12, [255, 214, 120]], [0.8, [255, 138, 76]], [1, [255, 64, 64]]];
  function teinte(f, propre) {
    const S = propre ? STOPS_PROPRE : STOPS;
    f = Math.max(0, Math.min(1, f));
    for (let i = 1; i < S.length; i++) if (f <= S[i][0]) { const a = S[i - 1], b = S[i], t = (f - a[0]) / (b[0] - a[0] || 1); return "rgb(" + a[1].map((x, k) => Math.round(x + (b[1][k] - x) * t)).join(",") + ")"; }
    return "rgb(255,64,64)";
  }
  const SVGNS = "http://www.w3.org/2000/svg", RAYON = 80;
  function sv(tag, at) { const e = document.createElementNS(SVGNS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; }
  const point = (f) => { const a = (135 + 270 * f) * Math.PI / 180; return [100 + RAYON * Math.cos(a), 100 + RAYON * Math.sin(a)]; };
  const arcD = (f0, f1) => { const a = point(f0), b = point(f1); return "M" + a[0].toFixed(2) + " " + a[1].toFixed(2) + " A" + RAYON + " " + RAYON + " 0 0 1 " + b[0].toFixed(2) + " " + b[1].toFixed(2); };
  // ---------- réglages du climat à confirmer (V2.5 étape climat-appliquer, demande du 10/12) ----------
  // Consigne (cadran), plage (cadran à deux curseurs, climatiseur), mode et préréglage de la carte « Chauffage » : choisis sans rien envoyer (brouillons, gardés jusqu'à
  // l'envoi, « Annuler » ou le rechargement de la page) ; « Appliquer » (b-main, un par carte) envoie les changements un à la fois, dans l'ordre mode, préréglage, consigne
  // (une consigne suit le mode, comme le rejeu des scènes) ; mode choisi OFF : consigne non envoyée (refusée en mode OFF). Un envoi en échec arrête la suite, les
  // choix non envoyés sont oubliés : la carte revient à l'état lu (étape affichage-immediat). ON / OFF (⏻) : un appui, comme les lumières.
  const ORDRE_CLIMAT = { mode: 0, prereglage: 1, consigne_temperature: 2, consigne_plage: 2 };
  const cleCap = (eq, c) => eq.id + "|" + c.element + "|" + c.cap;
  const pareil = (a, b) => (a && b && typeof a === "object" && typeof b === "object" ? a.bas === b.bas && a.haut === b.haut : a === b);
  // Changements à envoyer (pure, essais unitaires) : [{c, valeur}] dans l'ordre d'envoi ; mode choisi off : consignes retirées
  function aEnvoyer(eq, liste, br) {
    const l = liste.filter((c) => c && br[cleCap(eq, c)] !== undefined && !pareil(br[cleCap(eq, c)], c.valeur)).map((c) => ({ c, valeur: br[cleCap(eq, c)] }));
    const off = l.some((x) => x.c.cap === "mode" && x.valeur === "off");
    return l.filter((x) => !(off && ORDRE_CLIMAT[x.c.cap] === 2)).sort((a, b) => (ORDRE_CLIMAT[a.c.cap] || 0) - (ORDRE_CLIMAT[b.c.cap] || 0));
  }
  // Plage montrée en cadran (pure) : plage écrivable, et pas de consigne simple écrivable (ou consigne sans valeur alors que la plage en a : Home Assistant en heat_cool)
  const avecPlage = (cs, pl) => !!(expose(pl) && (!expose(cs) || (typeof cs.valeur !== "number" && !!pl.valeur && typeof pl.valeur.bas === "number" && typeof pl.valeur.haut === "number")));
  const appliques = {}; // équipement dont les réglages partent : « Appliquer » en chargement, même si la carte est reconstruite entre deux envois
  function formClimat(eq) {
    const f = { liste: [], maj: () => {} };
    f.suivre = (c) => { if (f.liste.indexOf(c) < 0) f.liste.push(c); return cleCap(eq, c); };
    f.poser = (c, v) => { const k = cleCap(eq, c); if (pareil(v, c.valeur)) delete brouillons[k]; else brouillons[k] = v; f.maj(); };
    f.valeur = (c) => { const v = brouillons[cleCap(eq, c)]; return v !== undefined ? v : c.valeur; };
    return f;
  }
  function appliquer(eq, f) {
    const l = aEnvoyer(eq, f.liste, brouillons);
    if (!l.length || appliques[eq.id]) return;
    appliques[eq.id] = true; f.maj();
    const fin = () => { delete appliques[eq.id]; f.maj(); };
    const echec = () => { l.forEach((x) => delete brouillons[cleCap(eq, x.c)]); fin(); }; // étape affichage-immediat : retour à l'état d'origine
    const suite = (i) => {
      const x = l[i], k = cleCap(eq, x.c), der = i === l.length - 1;
      const parti = ecrire(eq, x.c, x.valeur, { ok: der ? (l.length > 1 ? "Réglages appliqués." : "Réglage appliqué.") : null, echec: echec,
        apres: () => { delete brouillons[k]; if (der) delete appliques[eq.id]; else suite(i + 1); } });
      if (!parti) fin();
    };
    suite(0);
  }
  // Étape ergonomie : choix non envoyés d'un équipement ; quitter sa configuration pose la question (APP.cartes.siApplique), jamais d'abandon en silence
  const formDe = (eq) => ({ liste: caps(eq).filter((c) => ORDRE_CLIMAT[c.cap] !== undefined && expose(c)), maj: () => {} });
  const enAttente = (eq) => (eq && !eq.brouillon && !appliques[eq.id] ? aEnvoyer(eq, formDe(eq).liste, brouillons) : []);
  function siApplique(eq, fn) {
    const l = enAttente(eq);
    if (!l.length) { fn(); return; }
    if (document.querySelector(".eq-question")) return; // déjà posée
    const dit = (x) => (x.valeur && typeof x.valeur === "object" ? plage({ ...x.c, valeur: x.valeur }) : typeof x.valeur === "number" ? degres({ ...x.c, valeur: x.valeur }) : option(x.c, x.valeur));
    const v = APP.confirmer({ titre: "Réglage non appliqué", texte: "« " + eq.nom + " » : " + l.map(dit).join(", ") + ". Rien n'a encore été envoyé à l'appareil.", ok: "Appliquer",
      non: { texte: "Ne pas appliquer", fn: () => { l.forEach((x) => delete brouillons[cleCap(eq, x.c)]); fn(); } } },
    () => { appliquer(eq, formDe(eq)); fn(); });
    v.classList.add("eq-question");
  }
  function boutonsClimat(eq, f) {
    const r = el("div", "eq-valider"), na = el("span", "eq-nonappl", "Non appliqué"), ann = el("button", "b-small", "Annuler"), app = el("button", "b-main eq-aller", "Appliquer");
    f.maj = () => {
      const n = aEnvoyer(eq, f.liste, brouillons).length, enCours = !!appliques[eq.id];
      ann.hidden = na.hidden = !n || enCours; r.classList.toggle("attente", !!n && !enCours); app.disabled = !n && !enCours;
      if (enCours) { app.setAttribute("aria-busy", "true"); app.innerHTML = '<span class="b-anneau" aria-hidden="true"></span><span>Chargement…</span>'; }
      else if (app.hasAttribute("aria-busy")) { app.removeAttribute("aria-busy"); app.textContent = "Appliquer"; }
    };
    ann.onclick = (e) => { if (e) e.stopPropagation(); f.liste.forEach((c) => delete brouillons[cleCap(eq, c)]); diffuser(eq, eq.id); };
    app.onclick = (e) => { if (e) e.stopPropagation(); appliquer(eq, f); };
    r.appendChild(na); r.appendChild(ann); r.appendChild(app); f.maj();
    return r;
  }
  // Plage (pure, essais unitaires) : curseur i (0 Mini, 1 Maxi) posé à x, sur la grille et dans les bornes, jamais au-delà de l'autre (écart d'un pas)
  function bornerPlage(vals, i, x, E, p, dec) {
    const g = (y) => Math.max(E.min, Math.min(E.max, +(E.min + Math.round((y - E.min) / p) * p).toFixed(dec)));
    const r = vals.slice(), ecart = E.max - E.min >= p ? p : 0;
    r[i] = i === 0 ? Math.min(g(x), +(r[1] - ecart).toFixed(dec)) : Math.max(g(x), +(r[0] + ecart).toFixed(dec));
    r[i] = Math.max(E.min, Math.min(E.max, r[i]));
    return r;
  }
  let numCadran = 0;
  const curseurs = {}; // plage : curseur choisi (0 Mini, 1 Maxi) par capacité, gardé quand la carte est reconstruite
  // Cadran : consigne (un curseur) ou plage (deux curseurs : Mini et Maxi ; − / + et le clavier règlent le curseur choisi, le doigt prend le plus proche) ; rien envoyé ici
  function cadran(eq, c, h, f) {
    const E = echelle(c), p = typeof c.pas === "number" && c.pas > 0 ? c.pas : 0.5, dec = Math.min(2, (String(p).split(".")[1] || "").length), N = 54;
    const deux = c.cap === "consigne_plage", k = f.suivre(c), fr = (x) => (x - E.bas) / (E.haut - E.bas), u0 = unite(c.unite || "°C");
    const lu = (x) => (deux ? (x && typeof x.bas === "number" && typeof x.haut === "number" ? [x.bas, x.haut] : null) : typeof x === "number" ? [x] : null);
    let vals = lu(brouillons[k]) || lu(c.valeur) || (deux ? [E.min, E.max] : [E.min]), sel = deux ? (curseurs[k] === 0 ? 0 : 1) : 0, glisse = false;
    const actif = peut(c) && !c.en_off, lib = deux ? "Plage" : "Consigne";
    const r = el("div", "eq-thermo" + (actif ? "" : " inactif")), rang = el("div", "eq-thermo-rang");
    const moins = rond("−", lib + " : moins"), plus = rond("+", lib + " : plus"), boite = el("div", "eq-thermo-cadran");
    const fid = "eqth" + (++numCadran), svg = sv("svg", { viewBox: "0 0 200 200", "class": "eq-thermo-svg", role: "slider", "aria-label": lib, tabindex: actif ? "0" : "-1" });
    const defs = sv("defs", {}), flt = sv("filter", { id: fid, filterUnits: "userSpaceOnUse", x: -30, y: -30, width: 260, height: 260 });
    // V2.5 étape halo-cadran (10/12) : zone du flou dans le repère du cadran (200 x 200 et 30 de marge), jamais relative à la boîte de l'arc rempli : un arc court (consigne basse) rognait le halo sur ses côtés
    flt.appendChild(sv("feGaussianBlur", { stdDeviation: "7" })); defs.appendChild(flt); svg.appendChild(defs);
    const piste = sv("g", { "class": "eq-thermo-piste" });
    for (let i = 0; i < N; i++) piste.appendChild(sv("path", { d: arcD(i / N, Math.min(1, (i + 1) / N + 0.004)), stroke: teinte((i + 0.5) / N, E.propre) }));
    svg.appendChild(piste);
    svg.appendChild(sv("circle", { cx: 100, cy: 100, r: 64, style: "fill:var(--cadran-centre);stroke:var(--cadran-bord)", "stroke-width": 1 }));
    const lueur = sv("g", { "class": "eq-thermo-lueur", filter: "url(#" + fid + ")" }), rempli = sv("g", { "class": "eq-thermo-rempli" });
    svg.appendChild(lueur); svg.appendChild(rempli);
    const mes = h.mesure && typeof h.mesure.valeur === "number" ? h.mesure.valeur : null;
    if (mes !== null) { const q = point(Math.max(0, Math.min(1, fr(mes)))); svg.appendChild(sv("circle", { cx: q[0].toFixed(1), cy: q[1].toFixed(1), r: 4, "class": "eq-thermo-mesure" })); }
    const pouces = vals.map(() => { const o = sv("circle", { r: 12, style: "fill:var(--ombre)", "fill-opacity": 0.55, filter: "url(#" + fid + ")" }), q = sv("circle", { r: 11, "class": "eq-thermo-pouce" }); svg.appendChild(o); svg.appendChild(q); return { o, q }; });
    boite.appendChild(svg);
    const centre = el("div", "eq-thermo-centre"), num = el("div", "eq-thermo-num" + (deux ? " plage" : ""), ""), u = el("div", "eq-thermo-u", u0.trim());
    centre.appendChild(num); centre.appendChild(u);
    const lue = ditMesure(eq, h, c);
    if (lue) centre.appendChild(el("div", "eq-thermo-mes", lue));
    boite.appendChild(centre);
    rang.appendChild(moins); rang.appendChild(boite); rang.appendChild(plus); r.appendChild(rang);
    // Plage : piste Mini / Maxi (curseur que − / + règlent ; valeurs affichées)
    const choix = deux ? [0, 1].map((i) => el("button", "eq-choix", "")) : [];
    if (deux) { const g = el("div", "eq-piste"); g.setAttribute("role", "group"); g.setAttribute("aria-label", "Curseur réglé"); choix.forEach((b) => g.appendChild(b)); r.appendChild(g); }
    const lumiere = (h.chauffe || h.refroidit) ? (h.chauffe ? "rgb(255,72,48)" : "rgb(64,150,255)") : null;
    const peindre = () => {
      const fs = vals.map((x) => Math.max(0, Math.min(1, fr(x)))), f0 = deux ? fs[0] : 0, f1 = deux ? fs[1] : fs[0], n = Math.max(1, Math.round((f1 - f0) * N));
      rempli.textContent = ""; lueur.textContent = "";
      for (let i = 0; i < n && f1 > f0; i++) {
        const a = f0 + i * (f1 - f0) / n, d = arcD(a, Math.min(f1, f0 + (i + 1) * (f1 - f0) / n + 0.004));
        rempli.appendChild(sv("path", { d, stroke: teinte(f0 + (i + 0.5) * (f1 - f0) / n, E.propre) }));
        if (lumiere && !glisse) lueur.appendChild(sv("path", { d, stroke: lumiere }));
      }
      lueur.style.opacity = lumiere ? (0.35 + 0.65 * h.intensite).toFixed(2) : "0";
      pouces.forEach((x, i) => {
        const q = point(fs[i]), rr = deux && i !== sel ? 8 : 11;
        x.q.setAttribute("cx", q[0].toFixed(1)); x.q.setAttribute("cy", q[1].toFixed(1)); x.q.setAttribute("r", rr); x.q.style.stroke = actif ? teinte(fs[i], E.propre) : "var(--lampe-off)";
        x.o.setAttribute("cx", q[0].toFixed(1)); x.o.setAttribute("cy", (q[1] + 2).toFixed(1)); x.o.setAttribute("r", rr + 1);
      });
      num.textContent = c.en_off ? "OFF" : deux ? nb(vals[0], dec) + "–" + nb(vals[1], dec) : nb(vals[0], dec);
      choix.forEach((b, i) => { b.textContent = (i ? "Maxi " : "Mini ") + nb(vals[i], dec) + u0; b.classList.toggle("sel", i === sel); b.setAttribute("aria-pressed", i === sel ? "true" : "false"); });
      svg.setAttribute("aria-valuenow", String(vals[sel])); svg.setAttribute("aria-valuetext", (deux ? (sel ? "Maxi " : "Mini ") : "") + nb(vals[sel], dec) + u0);
      const bas = deux && sel === 1 ? vals[0] + p : E.min, haut = deux && sel === 0 ? vals[1] - p : E.max;
      moins.disabled = !actif || vals[sel] <= bas; plus.disabled = !actif || vals[sel] >= haut;
    };
    const grille = (x) => Math.max(E.min, Math.min(E.max, +(E.min + Math.round((x - E.min) / p) * p).toFixed(dec)));
    const poser = (x) => { vals = deux ? bornerPlage(vals, sel, x, E, p, dec) : [grille(x)]; peindre(); };
    const garder = () => f.poser(c, deux ? { bas: vals[0], haut: vals[1] } : vals[0]);
    peindre();
    if (!actif) { inactif(moins); inactif(plus); choix.forEach(inactif); if (c.en_off) r.appendChild(el("div", "eq-note", (deux ? "Plage" : "Consigne") + " indisponible en mode OFF.")); return r; }
    choix.forEach((b, i) => { b.onclick = (e) => { if (e) e.stopPropagation(); sel = curseurs[k] = i; peindre(); }; });
    const pas = (d) => (e) => { if (e) e.stopPropagation(); poser(vals[sel] + d); garder(); };
    moins.onclick = pas(-p); plus.onclick = pas(p);
    const versValeur = (e) => {
      const b = svg.getBoundingClientRect(), dx = e.clientX - (b.left + b.width / 2), dy = e.clientY - (b.top + b.height / 2);
      let a = (Math.atan2(dy, dx) * 180 / Math.PI - 135 + 720) % 360;
      if (a > 270) a = a > 315 ? 0 : 270;
      return E.bas + (a / 270) * (E.haut - E.bas);
    };
    svg.onpointerdown = (e) => {
      e.stopPropagation(); glisse = true; APP.dragging = true;
      try { svg.setPointerCapture(e.pointerId); } catch (x) { /* capture refusée : glissé sans capture */ }
      const x0 = versValeur(e);
      if (deux) { sel = curseurs[k] = Math.abs(x0 - vals[0]) < Math.abs(x0 - vals[1]) || (x0 < vals[0]) ? 0 : 1; }
      poser(x0);
      svg.onpointermove = (ev) => poser(versValeur(ev));
      svg.onpointerup = svg.onpointercancel = () => { svg.onpointermove = svg.onpointerup = svg.onpointercancel = null; glisse = false; APP.dragging = false; peindre(); garder(); };
    };
    svg.onkeydown = (e) => { const d = e.key === "ArrowUp" || e.key === "ArrowRight" ? p : e.key === "ArrowDown" || e.key === "ArrowLeft" ? -p : 0; if (d) { e.preventDefault(); pas(d)(); } };
    return r;
  }
  // Pastilles de choix (mode, préréglage) : choix gardé (brouillon), envoyé par « Appliquer »
  function pastilles(eq, c, lib, f) {
    const r = bloc(lib), g = el("div", "eq-pres"), bs = []; g.setAttribute("role", "group"); g.setAttribute("aria-label", lib);
    f.suivre(c);
    const peindre = () => { const v = f.valeur(c); bs.forEach((b) => { const s = b.dataset.code === v; b.classList.toggle("sel", s); b.setAttribute("aria-pressed", s ? "true" : "false"); }); };
    (c.options || []).forEach((x) => {
      const b = el("button", "eq-pre", x.libelle); b.dataset.code = x.code; bs.push(b);
      if (!peut(c)) inactif(b); else b.onclick = (e) => { if (e) e.stopPropagation(); f.poser(c, x.code); peindre(); };
      g.appendChild(b);
    });
    peindre(); r.appendChild(g); return r;
  }
  function chauffage(eq, box) {
    const h = chaud(eq), c = carte("Chauffage", "eq-chauffe-carte"), f = formClimat(eq);
    halo(c, h, false);
    if (h.activite) { const t = c.firstChild; const pu = el("span", "eq-thermo-puce" + (h.chauffe ? " chaud" : h.refroidit ? " froid" : ""), h.activite); if (t) t.appendChild(pu); else c.appendChild(pu); }
    if (expose(h.o)) c.appendChild(rangee("ON / OFF", onoffCap(eq, h.o, "ON / OFF")));
    const pl = de(eq, "consigne_plage"), vuePl = avecPlage(h.cs, pl), mesure = ditMesure(eq, h, h.cs || pl);
    if (vuePl) c.appendChild(cadran(eq, pl, h, f));
    else if (h.cs) c.appendChild(expose(h.cs) ? cadran(eq, h.cs, h, f) : grand(h.off ? "OFF" : degres(h.cs), "", mesure));
    else c.appendChild(grand(h.off ? "OFF" : plage(pl), "", mesure));
    if (expose(h.m)) c.appendChild(pastilles(eq, h.m, "Mode", f)); else if (h.m && h.m.valeur) c.appendChild(ligne("Mode", option(h.m, h.m.valeur)));
    const pr = de(eq, "prereglage");
    if (expose(pr)) c.appendChild(pastilles(eq, pr, pr.libelle && pr.libelle !== "Préréglage" ? pr.libelle : "Préréglage", f)); else if (pr && pr.valeur) c.appendChild(ligne("Préréglage", option(pr, pr.valeur)));
    if (f.liste.some(peut)) c.appendChild(boutonsClimat(eq, f));
    box.appendChild(c);
    // Autres capacités principales (plage montrée en texte à côté d'une consigne, humidité, ventilation, oscillation, absence…) : repli par type
    const pris = [h.cs, h.m, h.o, h.a, pr, vuePl || !h.cs ? pl : null].filter(Boolean);
    const autres = caps(eq).filter((x) => pris.indexOf(x) < 0 && x.groupe !== "mesures" && x.groupe !== "informations" && x.widget !== "puce" && x.cap !== "maj_installer" && x.cap !== "onoff");
    if (autres.length) {
      const k = carte("Réglages");
      autres.forEach((x) => k.appendChild(reglage(eq, x)));
      if (autres.some((x) => x.ecriture && !regle(x))) k.appendChild(el("div", "eq-note", "Certains réglages n'ont pas encore de widget dans l'application."));
      box.appendChild(k);
    }
  }

  Object.assign(APP.cartes, {
    chaud, chauffage, degres, plage, ACTIVITE, halo, echelle, teinte, aEnvoyer, avecPlage, bornerPlage, siApplique,
  });
})();
// FIN
