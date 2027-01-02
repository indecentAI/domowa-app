// @zone pieces | Tuiles d'une pièce (V2.4 étape piece-tuiles, demande du 05/12 ; préfixe pv-, pieces.css ; contrat « Vue des pièces » de .claude/rules/pieces.md) : panneau #pvTuiles
// de la vue d'une pièce, à droite du plan en paysage (même largeur que le panneau de commande, qui glisse à sa place quand une forme est choisie : le plan ne bouge pas),
// sous le plan en portrait (dans la colonne qui défile). L'utilisateur y met les tuiles qu'il veut, de tout équipement, rangé dans la pièce ou non : sa tuile de la vue
// Équipements (APP.equipements.tuile : actions rapides, appui = sa configuration) ou son panneau de commande (APP.equipements.commandes, ou APP.equipements.lumiere pour une lampe
// ou une prise : mêmes cartes et mêmes routes que le panneau du plan) ; une capacité seule (raccourci de la V2.3) reste affichée. Données : GET /api/pieces-vues (à chaque
// actualisation, crochet 12), équipements lus par plan.js (APP.planEquip). Étape piece-entete (demande du 10/12) : bouton « Widgets » de la ligne du haut (#pvBouton, Admin)
// -> fenêtre #pvFenetre (widgets affichés, Retirer ; puis tous les équipements, par pièce, celle-ci d'abord ; « Raccourci » ou « Panneau ») ; titre « Widgets » (s'il y en a)
// avec « + » (même fenêtre) et son propre crayon (mode Ranger, à part du mode Organiser du plan) : Taille, croix de chaque widget, glisser ; chaque
// changement = un POST /api/pieces-vues {piece, blocs} (liste complète). Zone refaite seulement si ce qu'elle montre change, jamais pendant un geste ni un réglage en cours.
// Grille à la manière de l'accueil d'Android (étape piece-widgets) : chaque widget a sa place et sa taille en cases (TAILLES par genre), déplacé et redimensionné
// Étape apercu-ajout : une puce de la fenêtre ouvre l'aperçu du widget (rendreApercu), « Ajouter à la pièce » l'y pose.
// en mode Organiser (glisser, poignée, « Taille », flèches du clavier). Genres de bloc (GENRES) : tuile, panneau, capacite ; transports-complet, transports-compact (transports.js) ; étape meteo-widget : meteo-complet, meteo-compact, meteo-tres-compact (bloc {widget: 'meteo', format}, rendu par APP.meteo.widget de meteo.js).
(function () {
  const el = APP.el, $ = APP.$;
  let vues = {}, lues = false, lisible = true, motif = "", max = 24, envoi = false, choisi = null, fen = null, liste = null, filtre = "", aideOuverte = false;
  let signature = "", geste = false, retard = null, instances = [], cote = null, ranger = false, rangerPiece = null;

  function lire() {
    APP.api("GET", "/api/pieces-vues", null, (err, d) => {
      if (err || !d || !d.pieces || typeof d.pieces !== "object") return; // tuiles précédentes gardées
      vues = d.pieces; lues = true; lisible = d.lisible !== false; motif = d.motif || ""; if (typeof d.max === "number") max = d.max;
      APP.render(); rendreFen();
    });
  }
  APP.surActualisation(lire, 12);

  const pieceAffichee = () => APP.view === "lights" && APP.room && APP.room !== "all" && !APP.cat;
  const equip = () => (APP.planEquip && APP.planEquip()) || null;
  let choisiVu = null; // dernier widget choisi montré (rendre)
  const org = () => pieceAffichee() && ranger && APP.admin(); // mode Ranger des widgets (crayon du titre « Widgets »), jamais avec le mode Organiser du plan
  const C = () => APP.cartes;
  const E = () => APP.equipements;
  const appareil = (id) => (APP.find ? APP.find(APP.devices || [], id) : null);
  const cle = (b) => (b.widget ? (b.n ? "w|n|" + b.n : "w|" + b.widget + "|" + b.format + "|" + (b.lieu || "")) : b.id + "|" + (b.element || "") + "|" + (b.cap || "") + (b.panneau ? "|p" : ""));
  const listeDe = (piece) => ((vues[piece] && vues[piece].blocs) || []).slice();
  const genreDe = (b) => (b.widget ? b.widget + "-" + b.format : b.panneau ? "panneau" : b.cap ? "capacite" : "tuile");
  // Étape meteo-widget : widget sans équipement (météo) : nom montré (fenêtre, voile, croix)
  // étape meteo-lieux : nom du lieu (b.lieu) entre les deux
  const nomLieu = (id) => { const l = id && APP.meteo && APP.meteo.lieux ? APP.meteo.lieux().filter((x) => x.id === id)[0] : null; return l ? l.nom : id ? "lieu retiré" : ""; };
  // Module qui rend un widget sans appareil (absent : fichier non chargé)
  const moduleDe = (b) => (b.widget === "transports" ? APP.transports : APP.meteo);
  const DESSIN_TRANSPORTS = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8.5 14h.01M15.5 14h.01M8 17l-2 4M16 17l2 4"/></svg>';
  const dessinWidget = (b) => (b.widget === "transports" ? DESSIN_TRANSPORTS : APP.meteo ? APP.meteo.icone(null, null, 22) : "");
  const nomWidget = (b) => b.widget === "transports" ? (APP.transports ? APP.transports.nomWidget(b) : "Transports") : "Météo · " + (b.choix ? "ville à choisir · " : b.lieu ? nomLieu(b.lieu) + " · " : "") + ((APP.meteo && APP.meteo.FORMATS[b.format]) || b.format);
  // Ville d'un widget « Météo », choisie dans le widget en attente ou dans la fenêtre ouverte en le touchant (Admin) : lieu, ou rien pour « Maison » ; le bloc perd choix et
  // garde sa place. La fenêtre garde cette fonction pendant plusieurs choix : b suit le bloc enregistré ; un widget d'avant, sans n, en reçoit un (sa clé contenait sa ville).
  let villeEnAttente = null; // choix fait pendant un envoi : le dernier part ensuite
  function choixVille(b) {
    const piece = APP.room;
    return function choisir(lieu, nom) {
      if (!APP.admin()) return;
      if (envoi) { villeEnAttente = () => choisir(lieu, nom); return; }
      const l = placee(piece), y = l.filter((v) => cle(v) === cle(b))[0];
      if (!y || (!y.choix && (y.lieu || null) === (lieu || null))) return;
      const z = Object.assign({}, y, { n: y.n || nouvelN() }); delete z.choix; delete z.lieu; if (lieu) z.lieu = lieu;
      envoyer(piece, l.map((v) => (v === y ? z : v)), () => { if (choisi === cle(y)) choisi = cle(z); b = z; APP.banner("Météo : " + (lieu ? nom || nomLieu(lieu) : "Maison") + ".", "ok"); });
    };
  }
  const nouvelN = () => "w" + Math.random().toString(36).slice(2, 8) + Date.now().toString(36).slice(-3);
  const famille = (eq) => (C() ? C().famille(eq) : "repli");
  const aPanneau = (eq) => !!eq && !eq.absent && (["lampe", "prise"].indexOf(famille(eq)) >= 0 || (E() && E().configurable(eq)));
  // Paysage : à droite du plan ; portrait (ou 820 px de large au plus) : sous le plan (même règle que la colonne de #viewLights, base.css)
  const dessous = () => !!(window.matchMedia && window.matchMedia("(max-width:820px),(orientation:portrait)").matches);
  function montrer(eq) { APP.nav.vue("equip"); if (E() && E().montrer) E().montrer(eq.id); }

  // Bloc -> {b, eq, c?} (affichable) ou {b, absent: true} (équipement ou capacité introuvable) ; V2.5 étape capacites-masquees : capacité masquée -> {b, masque: true}, jamais montré
  function resoudre(b) {
    if (b.widget) return moduleDe(b) ? { b: b, widget: true } : { b: b, absent: true }; // étape meteo-widget
    if (APP.appareilMasque && APP.appareilMasque(b.id)) return { b: b, masque: true }; // V2.5 étape appareils-visibles : appareil masqué, jamais montré (widget gardé)
    const eq = (equip() || []).filter((e) => e.id === b.id && !e.absent)[0];
    if (!eq) return { b: b, absent: true };
    if (!b.cap) return { b: b, eq: eq };
    if ((eq.masquees || []).some((m) => m.cap === b.cap && m.element === b.element) || (APP.capMasquee && APP.capMasquee(b.element, b.cap))) return { b: b, masque: true };
    const c = (eq.capacites || []).filter((x) => x.cap === b.cap && x.element === b.element)[0];
    return c && !c.secret && !c.prive ? { b: b, eq: eq, c: c } : { b: b, absent: true };
  }

  // ---------- genres de bloc ----------
  // Capacité seule (raccourci de la V2.3) : libellé, valeur, ON / OFF d'un appui si booléenne et écrivable ; sinon appui = configuration
  function etatOnOff(c) {
    const d = c.cap === "onoff" ? appareil(c.element) : null;
    return d ? { on: d.isOn === true, joignable: d.reachable !== false, lampe: true } : { on: c.valeur === true, joignable: c.disponible !== false, lampe: false };
  }
  const rapide = (c) => c.type === "booleen" && c.ecriture === true && !c.sensible;
  function blocCap(eq, c) {
    const lib = c.cap === "onoff" ? eq.nom : (c.libelle || c.cap) + " · " + eq.nom, hs = eq.joignable === false;
    const t = el("div", "pv-cap" + (hs ? " hs" : ""));
    t.appendChild(el("div", "pv-lib", lib));
    const l2 = el("div", "pv-l2");
    if (rapide(c)) {
      const s = etatOnOff(c);
      l2.appendChild(el("span", "pv-val" + (s.on ? "" : " eteint"), hs ? "—" : s.on ? "ON" : "OFF"));
      const b = el("button", "pv-onoff" + (s.on ? " on" : ""), s.on ? "OFF" : "ON");
      b.type = "button"; b.setAttribute("aria-label", lib + (s.on ? " : passer OFF" : " : passer ON"));
      if (hs || !s.joignable || (!C().peut(c) && !s.lampe)) { b.disabled = true; b.title = "Commande indisponible."; }
      else if (s.lampe) b.onclick = () => APP.applyLights([c.element], { on: !s.on }, eq.nom + (s.on ? " : OFF." : " : ON."));
      else b.onclick = () => C().ecrire(eq, c, !s.on);
      l2.appendChild(b);
    } else {
      l2.appendChild(el("span", "pv-val", hs ? "—" : C().texte(c)));
      if (c.ecriture === true) {
        const o = el("button", "pv-ouvrir", ""); o.type = "button"; o.setAttribute("aria-label", lib + " : configuration"); o.onclick = () => montrer(eq);
        t.appendChild(o); l2.appendChild(el("span", "pv-suite", "›"));
      }
    }
    t.appendChild(l2);
    return t;
  }
  // En-tête d'un panneau : icône, nom, pièce de l'équipement si ce n'est pas celle-ci ; appui = sa configuration (vue Appareils)
  function tetePanneau(eq) {
    const h = el("button", "pv-ptete"), ic = el("span", "pv-pic", "");
    h.type = "button"; h.setAttribute("aria-label", eq.nom + " : configuration"); h.onclick = () => montrer(eq);
    ic.innerHTML = E() && E().dessin ? E().dessin(eq) : ""; h.appendChild(ic);
    h.appendChild(el("span", "pv-pnom", eq.nom));
    const p = eq.piece && eq.piece.id;
    if (p && p !== APP.room && eq.piece.name) h.appendChild(el("span", "pv-ppiece", eq.piece.name));
    h.appendChild(el("span", "pv-suite", "›"));
    return h;
  }
  function blocPanneau(eq, compact) {
    const s = el("section", "pv-panneau");
    s.appendChild(tetePanneau(eq));
    if (compact) { s.appendChild(el("div", "pv-pnote", "Panneau de commande")); return s; }
    const lu = E() && E().lumiere ? E().lumiere(eq) : null;
    if (lu) { instances.push(lu.R); s.appendChild(lu.root); return s; }
    const c = E() && E().commandes ? E().commandes(eq, () => { signature = ""; rendre(); }) : null;
    s.appendChild(c || el("div", "pv-pnote", eq.joignable === false ? "Injoignable." : "Rien à régler."));
    return s;
  }
  const GENRES = {
    tuile: { libelle: "Raccourci", rendre: (x) => (E() && E().tuile ? E().tuile(x.eq, montrer) : el("div", "", x.eq.nom)) },
    panneau: { libelle: "Panneau", rendre: (x, compact) => blocPanneau(x.eq, compact) },
    capacite: { libelle: "Valeur", rendre: (x) => blocCap(x.eq, x.c) },
    // Étape meteo-widget (demande du 17/12) : trois formats du widget « Météo » (meteo.js)
    "meteo-complet": { libelle: "Météo complet", rendre: (x) => APP.meteo.widget("complet", x.b.lieu, { choix: !!x.b.choix, choisir: choixVille(x.b) }) },
    "meteo-compact": { libelle: "Météo compact", rendre: (x) => APP.meteo.widget("compact", x.b.lieu, { choix: !!x.b.choix, choisir: choixVille(x.b) }) },
    "meteo-compact-heures": { libelle: "Météo compact heures", rendre: (x) => APP.meteo.widget("compact-heures", x.b.lieu, { choix: !!x.b.choix, choisir: choixVille(x.b) }) },
    "meteo-tres-compact": { libelle: "Météo très compact", rendre: (x) => APP.meteo.widget("tres-compact", x.b.lieu, { choix: !!x.b.choix, choisir: choixVille(x.b) }) },
    // Widgets « Transports » (demande du 01/01 ; transports.js)
    "transports-complet": { libelle: "Transports complet", rendre: (x) => APP.transports.widget(x.b) },
    "transports-compact": { libelle: "Transports compact", rendre: (x) => APP.transports.widget(x.b) },
  };
  function bloc(x, compact) {
    const g = genreDe(x.b), k = el("div", "pv-bloc pv-" + g);
    k.setAttribute("data-id", x.b.id || ""); k.setAttribute("data-genre", g); k.setAttribute("data-cle", cle(x.b));
    if (x.absent) {
      const t = el("div", "pv-cap pv-absent");
      t.appendChild(el("div", "pv-lib", x.b.cap ? x.b.cap : GENRES[g] ? GENRES[g].libelle : "Widget"));
      const l2 = el("div", "pv-l2"); l2.appendChild(el("span", "pv-val eteint", "Absent du hub")); t.appendChild(l2);
      k.appendChild(t);
    } else k.appendChild(GENRES[g].rendre(x, compact));
    return k;
  }

  // ---------- grille (V2.4 étape piece-widgets, demande du 05/12 : « interface de widget équivalente à l'accueil d'Android ; une grille avec une taille max
  // en largeur, deux widgets accolés s'ils tiennent ») : COLS colonnes (largeur de la zone), rangs de RANG px ; chaque widget couvre l × h cases à sa place (x, y) ;
  // taille par genre entre min et max (TAILLES) ; sans place enregistrée (ou en chevauchement) : première place libre, ligne après ligne, à sa taille par défaut
  const COLS = 4, RANGS = 60, RANG = 72, ECART = 8, ESSENTIEL = 8; // ESSENTIEL : hauteur au plus d'un panneau ajouté (8 rangs, 632 px : un écran de smartphone en portrait)
  const TAILLES = {
    tuile: { min: [2, 1], max: [4, 3], defaut: () => [2, 2] },
    capacite: { min: [2, 1], max: [4, 2], defaut: () => [2, 1] },
    panneau: { min: [4, 2], max: [4, 12], defaut: (eq) => [4, hauteurPanneau(eq)] },
    "meteo-complet": { min: [4, 4], max: [4, 6], defaut: () => [4, 4] },
    "meteo-compact": { min: [3, 2], max: [4, 3], defaut: () => [4, 2] },
    "meteo-compact-heures": { min: [3, 2], max: [4, 3], defaut: () => [4, 2] },
    "meteo-tres-compact": { min: [2, 1], max: [4, 1], defaut: () => [2, 1] },
    "transports-complet": { min: [4, 3], max: [4, 6], defaut: () => [4, 4] },
    "transports-compact": { min: [2, 2], max: [4, 4], defaut: (eq, b) => [!b.suivi || (APP.transports && APP.transports.unique(b)) ? 2 : 4, 2] }, // toutes les directions : leur nom prend la largeur
  };
  // Hauteur par défaut d'un panneau (rangs), selon ce qu'il montre ; son contenu défile dans le widget s'il dépasse
  function hauteurPanneau(eq) {
    if (!eq) return 4;
    const f = famille(eq), caps = (eq.capacites || []).map((c) => c.cap);
    if (f === "lampe") return caps.indexOf("couleur") >= 0 || caps.indexOf("temperature_couleur") >= 0 ? 7 : caps.indexOf("luminosite") >= 0 ? 4 : 2;
    if (f === "prise") return 2;
    if (["store", "chauffage", "robot", "centrale"].indexOf(f) >= 0) return 5;
    return 3;
  }
  const borne = (v, a, b) => Math.max(a, Math.min(b, v));
  // Étape widgets-hauteur (demande du 17/12, audit S1) : hauteur d'un panneau tirée de son contenu, mesuré hors écran à la largeur de la grille
  // (6 px de marge : un contenu qui suit la hauteur de sa case) (zone cachée : montrée invisible le temps de la mesure, sans dessin) ; à l'ajout et par « Ajuster » du mode Ranger ; table de hauteurPanneau en secours
  function largeurGrille() {
    const z = zone(), cache = z.classList.contains("hidden");
    if (cache) { z.style.visibility = "hidden"; z.classList.remove("hidden"); }
    const s = getComputedStyle(z), w = z.clientWidth - (parseFloat(s.paddingLeft) || 0) - (parseFloat(s.paddingRight) || 0) - 10;
    if (cache) { z.classList.add("hidden"); z.style.visibility = ""; }
    return w;
  }
  function rangsPanneau(eq) {
    const w = eq ? largeurGrille() : 0;
    if (!(w > 100)) return null;
    const n0 = instances.length, m = el("div", "pv-grille"), k = el("div", "pv-bloc pv-panneau"), s = blocPanneau(eq, false);
    m.style.cssText = "position:absolute;left:-10000px;top:0;visibility:hidden;width:" + (w + 10) + "px;grid-auto-rows:auto";
    s.style.overflow = "visible"; k.style.gridColumn = "1 / span " + COLS;
    k.appendChild(s); m.appendChild(k); document.body.appendChild(m);
    const h = k.getBoundingClientRect().height; // bloc entier (il porte aussi la classe pv-panneau : bord et marges comptés deux fois)
    document.body.removeChild(m);
    instances.splice(n0).forEach((R) => { if (APP.reglagesRetirer) APP.reglagesRetirer(R); });
    return h > 0 ? borne(Math.ceil((h + ECART + 6) / (RANG + ECART)), TAILLES.panneau.min[1], ESSENTIEL) : null;
  }
  function tailleDe(b, eq) {
    const t = TAILLES[genreDe(b)], d = t.defaut(eq, b);
    return [borne(d[0], t.min[0], t.max[0]), borne(d[1], t.min[1], t.max[1])];
  }
  // Taille dans les bornes du genre (place enregistrée par une autre taille de grille : ramenée dans les bornes)
  function borner(b, p) {
    const t = TAILLES[genreDe(b)], l = borne(p.l, t.min[0], Math.min(t.max[0], COLS));
    return { x: borne(p.x, 0, COLS - l), y: borne(p.y, 0, RANGS - 1), l: l, h: borne(p.h, t.min[1], t.max[1]) };
  }
  const chevauche = (a, b) => a.x < b.x + b.l && b.x < a.x + a.l && a.y < b.y + b.h && b.y < a.y + a.h;
  const libre = (p, prises) => p.x >= 0 && p.y >= 0 && p.x + p.l <= COLS && p.y + p.h <= RANGS && !prises.some((q) => chevauche(p, q));
  function premiereLibre(l, h, prises) {
    for (let y = 0; y + h <= RANGS; y++) for (let x = 0; x + l <= COLS; x++) { const p = { x: x, y: y, l: l, h: h }; if (libre(p, prises)) return p; }
    return null;
  }
  // Places de toute la liste : enregistrées d'abord (dans l'ordre, sans chevauchement), puis les autres d'office
  function places(liste, eqDe) {
    const r = {}, prises = [], reste = [];
    liste.forEach((b) => {
      if (typeof b.x === "number") { const p = borner(b, b); if (libre(p, prises)) { r[cle(b)] = p; prises.push(p); return; } }
      reste.push(b);
    });
    reste.forEach((b) => {
      const t = tailleDe(b, eqDe(b)), p = premiereLibre(t[0], t[1], prises) || { x: 0, y: RANGS - t[1], l: t[0], h: t[1] };
      r[cle(b)] = p; prises.push(p);
    });
    return r;
  }
  const eqDe = (b) => (equip() || []).filter((e) => e.id === b.id)[0] || null;
  const avecPlace = (b, p) => Object.assign({}, b, { x: p.x, y: p.y, l: p.l, h: p.h });
  // Liste complète, chaque widget avec sa place (celles posées d'office deviennent enregistrées)
  function placee(piece, change) {
    const l = listeDe(piece), P = places(l, eqDe);
    return l.map((b) => avecPlace(b, (change && change[cle(b)]) || P[cle(b)]));
  }

  // ---------- envoi, mode Organiser ----------
  function envoyer(piece, blocs, ok) {
    if (envoi || !APP.admin()) return;
    envoi = true; signature = ""; APP.render(); rendreFen();
    APP.api("POST", "/api/pieces-vues", { piece: piece, blocs: blocs }, (err, d) => {
      envoi = false; signature = "";
      const suite = villeEnAttente; villeEnAttente = null;
      if (suite) setTimeout(suite, 0);
      if (err) { APP.banner("Widgets non enregistrés : " + err, "err", { texte: "Que faire ?", fn: () => APP.guide.ouvrir("widgets-echec") }); lire(); APP.render(); rendreFen(); return; }
      if (d && d.pieces) vues = d.pieces;
      if (ok) ok();
      APP.render(); rendreFen();
    });
  }
  function poser(c, p) { const o = {}; o[c] = p; envoyer(APP.room, placee(APP.room, o)); }
  // Étape widget-croix (demande du 10/12) : croix en haut à droite de chaque widget en mode Ranger (plus de bouton « Retirer » dans la barre)
  function retirer(c) { envoyer(APP.room, placee(APP.room).filter((b) => cle(b) !== c), () => { if (choisi === c) choisi = null; }); }
  // Tailles possibles du widget choisi (largeur puis hauteur croissantes) qui tiennent à sa place sans chevaucher ; « Taille » passe à la suivante
  function taillesLibres(c) {
    const l = listeDe(APP.room), P = places(l, eqDe), b = l.filter((x) => cle(x) === c)[0];
    if (!b) return [];
    const t = TAILLES[genreDe(b)], p = P[c], autres = Object.keys(P).filter((k) => k !== c).map((k) => P[k]), r = [];
    for (let w = t.min[0]; w <= Math.min(t.max[0], COLS); w++) for (let h = t.min[1]; h <= t.max[1]; h++) {
      const q = { x: Math.min(p.x, COLS - w), y: p.y, l: w, h: h };
      if (libre(q, autres)) r.push(q);
    }
    return r.map((q) => ({ q: q, cour: q.l === p.l && q.h === p.h }));
  }
  function ajuster() {
    const l = listeDe(APP.room), P = places(l, eqDe), b = l.filter((x) => cle(x) === choisi)[0], p = b && P[choisi], eq = b && eqDe(b);
    const n = p && eq && !eq.absent ? rangsPanneau(eq) : null;
    if (!n) { APP.banner("Hauteur du contenu introuvable : panneau laissé tel quel.", "warn"); return; }
    if (n === p.h) { APP.banner(eq.nom + " : déjà à la hauteur de son contenu (" + fois(p.l, n) + ").", "ok"); return; }
    const q = { x: p.x, y: p.y, l: p.l, h: n };
    if (!libre(q, Object.keys(P).filter((k) => k !== choisi).map((k) => P[k]))) { APP.banner("Pas assez de place sous ce panneau pour " + fois(p.l, n) + " : déplacez-le ou libérez la place.", "warn"); return; }
    poser(choisi, q);
  }
  function tailleSuivante() {
    const l = taillesLibres(choisi), i = l.findIndex((x) => x.cour);
    if (l.length < 2) return;
    poser(choisi, l[(i + 1) % l.length].q);
  }
  // Geste du mode Organiser sur un widget (voile : déplacer ; poignée : redimensionner) : au-delà de 8 px, le widget suit le doigt case par case
  // (rouge s'il chevauche un autre widget) ; lâché sur une place libre : un envoi ; sinon il revient ; appui seul sur le voile : choix
  let tenue = null;
  function tenir(e, k, c, mode) {
    if (tenue || e.button > 0 || envoi || !lisible) return;
    e.preventDefault(); e.stopPropagation();
    const g = k.parentNode, P = places(listeDe(APP.room), eqDe), r = g.getBoundingClientRect();
    tenue = { k: k, c: c, mode: mode, id: e.pointerId, x0: e.clientX, y0: e.clientY, bouge: false, p0: P[c], p: P[c],
      autres: Object.keys(P).filter((x) => x !== c).map((x) => P[x]), cw: (r.width + ECART) / COLS, ch: RANG + ECART,
      t: TAILLES[k.getAttribute("data-genre")] };
    try { e.target.setPointerCapture(e.pointerId); } catch (x) { /* capture indisponible */ }
    document.addEventListener("pointermove", bouge);
    document.addEventListener("pointerup", lache);
    document.addEventListener("pointercancel", lache);
  }
  function montrerPlace(k, p, ok) {
    k.style.gridColumn = (p.x + 1) + " / span " + p.l; k.style.gridRow = (p.y + 1) + " / span " + p.h;
    k.classList.toggle("pv-refus", !ok);
  }
  function bouge(e) {
    const t = tenue;
    if (!t || e.pointerId !== t.id) return;
    if (!t.bouge && Math.abs(e.clientX - t.x0) + Math.abs(e.clientY - t.y0) < 8) return;
    if (!t.bouge) { t.bouge = true; t.k.classList.add("pv-tenu"); }
    const dx = Math.round((e.clientX - t.x0) / t.cw), dy = Math.round((e.clientY - t.y0) / t.ch), p0 = t.p0;
    t.p = t.mode === "taille"
      ? { x: p0.x, y: p0.y, l: borne(p0.l + dx, t.t.min[0], Math.min(t.t.max[0], COLS - p0.x)), h: borne(p0.h + dy, t.t.min[1], t.t.max[1]) }
      : { x: borne(p0.x + dx, 0, COLS - p0.l), y: borne(p0.y + dy, 0, RANGS - p0.h), l: p0.l, h: p0.h };
    montrerPlace(t.k, t.p, libre(t.p, t.autres));
  }
  function lache(e) {
    const t = tenue;
    if (!t || e.pointerId !== t.id) return;
    document.removeEventListener("pointermove", bouge);
    document.removeEventListener("pointerup", lache);
    document.removeEventListener("pointercancel", lache);
    tenue = null; t.k.classList.remove("pv-tenu");
    if (!t.bouge) { if (t.mode !== "taille") choisi = choisi === t.c ? null : t.c; signature = ""; APP.render(); return; }
    choisi = t.c;
    const meme = ["x", "y", "l", "h"].every((k) => t.p[k] === t.p0[k]);
    if (meme || !libre(t.p, t.autres)) { if (!meme) APP.banner("Pas assez de place ici : le widget revient à sa place.", "warn"); signature = ""; APP.render(); return; }
    poser(t.c, t.p);
  }
  // Clavier (voile d'un widget choisi) : flèches = une case dans ce sens, si elle est libre
  function clavier(e, c) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
    if (!d || c !== choisi || envoi) return;
    e.preventDefault();
    const P = places(listeDe(APP.room), eqDe), p = P[c], q = { x: p.x + d[0], y: p.y + d[1], l: p.l, h: p.h };
    if (libre(q, Object.keys(P).filter((k) => k !== c).map((k) => P[k]))) poser(c, q);
  }
  function bouton(cls, txt, lib, fn) { const b = el("button", cls, txt); b.type = "button"; if (lib) b.setAttribute("aria-label", lib); b.onclick = fn; return b; }
  const fois = (l, h) => l + " × " + h;
  // Barre du mode : nombre, taille du widget choisi (appui : taille suivante qui tient)
  function barre(nb) {
    const b = el("div", "pv-barre"), off = envoi || !lisible, P = choisi ? places(listeDe(APP.room), eqDe)[choisi] : null;
    const n = el("span", "pv-nb", nb + "/" + max); n.setAttribute("aria-label", "Widgets : " + nb + " sur " + max); b.appendChild(n);
    const ta = bouton("b-small pv-taille", P ? fois(P.l, P.h) : "Taille", P ? "Taille " + fois(P.l, P.h) + " : passer à la suivante" : "Taille du widget choisi", tailleSuivante);
    ta.disabled = off || !P || taillesLibres(choisi).length < 2; b.appendChild(ta);
    // Panneau choisi : « Ajuster » = hauteur de son contenu, s'il y a la place sous lui
    if (P && /\|p$/.test(choisi)) {
      const aj = bouton("b-small pv-ajuster", "Ajuster", "Ajuster la hauteur du panneau à son contenu", ajuster);
      aj.disabled = off; b.appendChild(aj);
    }
    return b;
  }
  // Widget « Météo » ou « Transports » choisi : sa ville, son arrêt ou sa destination (étape widgets-lieu, demande du 02/01) ; sur le widget, car la barre peut être hors de l'écran
  function boutonLieu(w) {
    const meteo = w.widget === "meteo", txt = meteo ? "Ville" : w.format === "compact" ? "Destination" : "Arrêt";
    const li = bouton("pv-lieu", txt, txt + " du widget : changer", (e) => { e.stopPropagation(); if (meteo) APP.meteo.choisirVille(choixVille(w)); else modifierTransports(w); });
    li.disabled = envoi || !lisible;
    return li;
  }
  // Arrêt ou destination d'un widget « Transports » posé : l'aperçu de la fenêtre « Widgets », qui enregistre au lieu d'ajouter (modif : clé du widget)
  function modifierTransports(w) {
    const T = APP.transports;
    if (envoi) return;
    if (!T.suivis().length) { APP.banner("Aucun arrêt suivi : choisissez-en un dans Plus › Transports.", "warn"); return; }
    const compact = w.format === "compact", b = { widget: w.widget, format: w.format, suivi: compact ? w.suivi : T.affiche(w) };
    if (compact && w.direction) b.direction = w.direction;
    ouvrirFen();
    if (!fen) return;
    if (compact) T.lireDirections();
    const o = { b, txt: T.FORMATS[w.format], nom: "Transports", piece: APP.room, modif: cle(w) }, p = placeModif(o);
    o.t = [p.l, p.h]; ouvrirApercu(o);
  }
  // Place du widget modifié : la sienne ; élargie pour « Toutes » (direction écrite sur chaque ligne) si la place est libre ; null : retiré entre-temps
  function placeModif(o) {
    const l = listeDe(o.piece), P = places(l, eqDe), y = l.filter((x) => cle(x) === o.modif)[0], p = y && P[o.modif], U = APP.transports.unique;
    if (!p || o.b.format !== "compact" || U(o.b) || !U(y)) return p || null;
    const q = { x: 0, y: p.y, l: COLS, h: p.h };
    return libre(q, Object.keys(P).filter((k) => k !== o.modif).map((k) => P[k])) ? q : p;
  }
  // Petite grille qui montre une taille (choix d'un widget, comme le sélecteur de widgets d'Android)
  function glyphe(l, h) {
    const s = el("span", "pv-glyphe", ""), W = 4, c = 5, g = 1.5;
    let svg = '<svg viewBox="0 0 ' + (COLS * c + (COLS - 1) * g) + ' ' + (Math.max(h, 2) * c + (Math.max(h, 2) - 1) * g) + '" aria-hidden="true">';
    for (let y = 0; y < Math.max(h, 2); y++) for (let x = 0; x < W; x++) svg += '<rect x="' + x * (c + g) + '" y="' + y * (c + g) + '" width="' + c + '" height="' + c + '" rx="1" class="' + (x < l && y < h ? "pv-g1" : "pv-g0") + '"/>';
    s.innerHTML = svg + "</svg>";
    return s;
  }

  // ---------- fenêtre « Ajouter une tuile » ----------
  function fermerFen() { if (fen) { document.body.removeChild(fen.root); fen = null; liste = null; aideOuverte = false; oublierApercu(); } }
  function ouvrirFen() {
    if (fen || !pieceAffichee() || !APP.admin()) return;
    filtre = "";
    fen = APP.pieces.cadre({ id: "pvFenetre", panneau: "pv-panel", titre: "Widgets", fermer: fermerFen, fermerCls: "pv-fermer", corps: "pv-corps", aide: ouvrirAide });
    fen.piece = APP.room;
    fen.note = el("p", "hb-note", "");
    fen.pris = el("div", "pv-pris");
    const f = el("input", "pv-filtre");
    f.type = "search"; f.placeholder = "Ajouter : chercher un appareil"; f.setAttribute("aria-label", "Chercher un appareil à ajouter"); f.autocomplete = "off";
    f.oninput = () => { filtre = f.value; rendreFen(); };
    liste = el("div", "pv-liste");
    fen.filtre = f;
    fen.body.appendChild(fen.pris); fen.body.appendChild(fen.note); fen.body.appendChild(f); fen.body.appendChild(liste);
    if (APP.planRelire) APP.planRelire();
    rendreFen();
  }
  const sansAccent = (s) => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  function pieceCle(eq) { return eq.piece && eq.piece.id && famille(eq) !== "presence" ? eq.piece.id : "none"; }
  function rendreFen() {
    if (!fen || !liste) return;
    if (ap) { rendreApercu(); return; }
    const piece = fen.piece, l = listeDe(piece), pris = {}, plein = l.length >= max, eqs = equip();
    l.forEach((b) => { pris[cle(b)] = true; });
    fen.note.textContent = !lisible ? (motif || "Widgets illisibles sur le serveur : rien ne peut être modifié.")
      : plein ? max + " widgets au plus : retirez-en un pour en ajouter un autre."
      : "Ajoutez la météo, les transports, le raccourci d'un appareil (ses actions rapides) ou son panneau de commande, de cette pièce ou d'une autre.";
    const defil = fen.body.scrollTop;
    // Widgets affichés (étape piece-entete) : nom, genre, taille, Retirer
    fen.pris.replaceChildren(el("div", "hb-sec pv-gpris", "Dans cette pièce · " + l.length + "/" + max));
    if (!l.length) fen.pris.appendChild(el("p", "hb-note", "Aucun widget pour l'instant."));
    const P = places(l, eqDe);
    l.forEach((b) => {
      if (APP.appareilMasque && APP.appareilMasque(b.id)) return; // V2.5 étape appareils-visibles : widget d'un appareil masqué gardé, jamais montré
      const w = !!b.widget, e = w ? null : eqDe(b), ok = w || (e && !e.absent), p = P[cle(b)], r = el("div", "pv-eqligne pv-affiche"), ic = el("span", "pv-pic", "");
      const nom = w ? nomWidget(b) : ok ? e.nom : "Absent du hub";
      r.setAttribute("data-cle", cle(b));
      ic.innerHTML = w ? dessinWidget(b) : ok && E() && E().dessin ? E().dessin(e) : ""; r.appendChild(ic);
      r.appendChild(el("span", "pv-eqnom", nom));
      r.appendChild(el("span", "pv-dim", (w ? "Widget" : (GENRES[genreDe(b)] || { libelle: "Widget" }).libelle) + " · " + fois(p.l, p.h)));
      const re = bouton("b-small pv-oter", "Retirer", (ok ? nom : "Widget absent du hub") + " : retirer de la pièce", () => {
        envoyer(piece, placee(piece).filter((x) => cle(x) !== cle(b)), () => APP.banner((ok ? nom : "Widget") + " : retiré de la pièce.", "ok"));
      });
      re.disabled = envoi || !lisible; r.appendChild(re);
      fen.pris.appendChild(r);
    });
    liste.replaceChildren();
    // Étape meteo-widget : widgets sans appareil (météo : trois formats), avant les appareils ; masqués par une recherche qui ne les nomme pas.
    // Étape meteo-villes (demande du 17/12) : une seule ligne, puces toujours disponibles (autant de widgets qu'on veut) ; ville choisie dans l'aperçu (étape apercu-ajout)
    const fq = sansAccent(filtre).trim();
    if (APP.meteo && (!fq || "meteo".indexOf(fq) >= 0 || fq.indexOf("meteo") >= 0 || "ville".indexOf(fq) >= 0)) {
      liste.appendChild(el("div", "hb-sec pv-gwidget", "Météo"));
      const r = el("div", "pv-eqligne pv-wchoix pv-meteo"), ic = el("span", "pv-pic", ""), aj = el("div", "pv-ajouts");
      ic.innerHTML = APP.meteo.icone(null, null, 22); r.appendChild(ic);
      r.appendChild(el("span", "pv-eqnom", "Météo (ville au choix)")); r.appendChild(aj);
      Object.keys(APP.meteo.FORMATS).forEach((f) => puce(aj, { widget: "meteo", format: f }, APP.meteo.FORMATS[f], "Météo", null, piece, {}, plein));
      liste.appendChild(r);
    }
    if (APP.transports && (!fq || ["transports", "bus", "train", "metro", "tram", "arret", "depart"].some((m) => m.indexOf(fq) >= 0 || fq.indexOf(m) >= 0))) {
      liste.appendChild(el("div", "hb-sec pv-gwidget", "Transports"));
      const r = el("div", "pv-eqligne pv-wchoix pv-transports"), ic = el("span", "pv-pic", ""), aj = el("div", "pv-ajouts"), suivi = APP.transports.suivis().length > 0;
      ic.innerHTML = DESSIN_TRANSPORTS; r.appendChild(ic);
      r.appendChild(el("span", "pv-eqnom", suivi ? "Prochains départs" : "Aucun arrêt suivi : choisissez-en un dans Plus › Transports."));
      if (suivi) { r.appendChild(aj); Object.keys(APP.transports.FORMATS).forEach((f) => puce(aj, { widget: "transports", format: f }, APP.transports.FORMATS[f], "Transports", null, piece, {}, plein)); }
      liste.appendChild(r);
    }
    if (!eqs) { liste.appendChild(el("p", "hb-note", "Lecture des appareils…")); return; }
    const q = sansAccent(filtre).trim();
    const choix = eqs.filter((e) => !e.absent && famille(e) !== "hub" && (!q || sansAccent(e.nom).indexOf(q) >= 0 || sansAccent(e.piece && e.piece.name).indexOf(q) >= 0));
    // Groupes par pièce : celle-ci d'abord, puis les autres par nom, « Autres » en dernier
    const groupes = {};
    choix.forEach((e) => { const k = pieceCle(e); (groupes[k] = groupes[k] || { nom: k === "none" ? "Autres" : (e.piece && e.piece.name) || "Pièce", l: [] }).l.push(e); });
    const ordre = Object.keys(groupes).sort((a, b) => (a === piece ? -1 : b === piece ? 1 : a === "none" ? 1 : b === "none" ? -1 : groupes[a].nom.localeCompare(groupes[b].nom, "fr")));
    if (!ordre.length) liste.appendChild(el("p", "hb-note", q ? "Aucun appareil ne correspond." : "Aucun appareil."));
    ordre.forEach((k) => {
      const g = groupes[k];
      liste.appendChild(el("div", "hb-sec pv-gpiece", k === piece ? g.nom + " (cette pièce)" : g.nom));
      g.l.sort((a, b) => String(a.nom).localeCompare(String(b.nom), "fr")).forEach((e) => {
        // Étape widgets-portrait (demande du 17/12) : « + Raccourci » et « + Panneau » ensemble (.pv-ajouts), sous le nom quand la fenêtre est étroite (pieces.css)
        const r = el("div", "pv-eqligne pv-eqchoix"), ic = el("span", "pv-pic", ""), aj = el("div", "pv-ajouts");
        r.setAttribute("data-id", e.id);
        ic.innerHTML = E() && E().dessin ? E().dessin(e) : ""; r.appendChild(ic);
        r.appendChild(el("span", "pv-eqnom", e.nom)); r.appendChild(aj);
        // Choix : genre et taille par défaut (petite grille et « l × h », comme le sélecteur de widgets d'Android) ; appui = aperçu, puis ajout
        const ajout = (b, txt) => puce(aj, b, txt, e.nom, e, piece, pris, plein);
        ajout({ id: e.id }, "Raccourci");
        if (aPanneau(e)) ajout({ id: e.id, panneau: true }, "Panneau");
        liste.appendChild(r);
      });
    });
    fen.body.scrollTop = defil;
  }
  // Puce d'un choix (« + Raccourci », « + Panneau », format de météo) : petite grille, « l × h » ; appui = aperçu du widget (étape apercu-ajout), l'ajout se décide là
  function puce(aj, b, txt, nom, eq, piece, pris, plein) {
    const t = tailleDe(b, eq), deja = !!pris[cle(b)], k = el("button", "pv-puce" + (deja ? " pris" : ""), "");
    k.appendChild(el("span", "pv-ptxt", (deja ? "✓ " : "+ ") + txt));
    k.appendChild(glyphe(t[0], t[1])); k.appendChild(el("span", "pv-dim", fois(t[0], t[1])));
    k.type = "button"; k.setAttribute("aria-label", nom + " : " + txt.toLowerCase() + ", " + t[0] + " cases sur " + t[1] + (deja ? " (déjà dans la pièce)" : " : aperçu avant ajout"));
    k.setAttribute("data-genre", genreDe(b)); k.setAttribute("data-taille", t[0] + "x" + t[1]);
    k.disabled = envoi || plein || deja || !lisible;
    k.onclick = () => {
      if (b.panneau) { const n = rangsPanneau(eq); if (n) t[1] = n; }
      if (b.widget === "transports" && b.format === "compact") { // destination proposée d'office, changée dans l'aperçu
        const c = Object.assign({}, b, APP.transports.cible());
        APP.transports.lireDirections(); ouvrirApercu({ b: c, t: tailleDe(c, null), txt, nom, piece }); return;
      }
      ouvrirApercu({ b, t, txt, nom, piece });
    };
    aj.appendChild(k);
  }

  // ---------- aperçu avant ajout (étape apercu-ajout, demande du 22/12 : « une prévisualisation fidèle […] avant de décider de l'ajouter ») ----------
  // Sous-écran de la fenêtre « Widgets » (flèche .hb-retour : liste) : le widget lui-même (bloc, mêmes données, même largeur de grille, même taille), inerte, tenu à jour
  // comme dans la pièce ; réduit (transform) s'il dépasse la place, taille dite. Météo : ville choisie ici (Maison, lieux réglés, « Autre ville » : choisie dans le widget posé).
  let ap = null, apSig = "", apInst = [];
  function oublierApercu() { ap = null; apSig = ""; apInst.forEach((R) => { if (APP.reglagesRetirer) APP.reglagesRetirer(R); }); apInst = []; }
  function ouvrirApercu(o) {
    if (!fen || envoi) return;
    o.defil = fen.body.scrollTop; ap = o; apSig = "";
    fen.body.scrollTop = 0; rendreApercu();
    const a = fen.body.querySelector(".pv-apajout"); if (a) a.focus();
  }
  function fermerApercu() {
    const o = ap;
    if (!o) return;
    if (o.modif) { fermerFen(); return; } // ouvert depuis le mode Ranger : y revenir
    oublierApercu();
    if (!fen) return;
    fen.body.replaceChildren(fen.pris, fen.note, fen.filtre, liste); rendreFen();
    fen.body.scrollTop = o.defil;
    const p = [...liste.querySelectorAll('.pv-puce[data-genre="' + genreDe(o.b) + '"]')].filter((x) => o.b.widget || x.closest(".pv-eqligne").getAttribute("data-id") === o.b.id)[0];
    if (p && !p.disabled) p.focus({ preventScroll: true });
  }
  function ajouterApercu() {
    const o = ap, t = o.t, l0 = placee(o.piece), p = premiereLibre(t[0], t[1], l0);
    if (!p) { APP.banner("Plus de place pour ce widget : retirez-en un.", "warn"); return; }
    const b = o.b.widget ? Object.assign({}, o.b, { n: nouvelN() }) : o.b; // étape meteo-villes : identifiant propre, autant de widgets qu'on veut
    envoyer(o.piece, l0.concat([avecPlace(b, p)]), () => {
      if (ap === o) fermerApercu();
      APP.banner(o.nom + " : " + o.txt.toLowerCase() + " ajouté (" + fois(t[0], t[1]) + ")" + (b.choix ? " : choisissez sa ville dans le widget." : "."), "ok");
    });
  }
  function enregistrerApercu() {
    const o = ap, p = placeModif(o), l = placee(o.piece), y = l.filter((x) => cle(x) === o.modif)[0];
    if (!y || !p) { fermerFen(); APP.banner("Ce widget n'est plus dans la pièce.", "warn"); return; }
    const z = Object.assign({}, y, { n: y.n || nouvelN() }); delete z.suivi; delete z.direction;
    z.suivi = o.b.suivi; if (o.b.direction) z.direction = o.b.direction;
    envoyer(o.piece, l.map((x) => (x === y ? avecPlace(z, p) : x)), () => {
      APP.transports.oublierChoix(z.n); // l'arrêt enregistré l'emporte sur celui choisi sur cet écran
      if (choisi === o.modif) choisi = cle(z);
      if (ap === o) fermerFen();
      APP.banner(APP.transports.nomWidget(z) + " : enregistré.", "ok");
    });
  }
  // Villes proposées sous l'aperçu d'un widget « Météo »
  function villesApercu() {
    const z = el("div", "pv-apvilles"), b = ap.b;
    z.setAttribute("role", "group"); z.setAttribute("aria-label", "Ville du widget");
    const v = (id, txt, change) => {
      const on = id === "autre" ? !!b.choix : !b.choix && (b.lieu || "maison") === id;
      const k = bouton("b-small pv-apville" + (on ? " sel" : ""), txt, null, () => { ap.b = Object.assign({ widget: b.widget, format: b.format }, change); rendreApercu(); });
      k.setAttribute("aria-pressed", on ? "true" : "false"); k.setAttribute("data-ap", "v-" + id); z.appendChild(k);
    };
    v("maison", "Maison", {});
    APP.meteo.lieux().forEach((x) => v(x.id, x.nom, { lieu: x.id }));
    v("autre", "Autre ville", { choix: true });
    return z;
  }
  // Arrêt suivi, puis destination (compact), du widget « Transports » (sous l'aperçu, comme les villes)
  function destinationsApercu() {
    const z = el("div", "pv-apdest"), b = ap.b, T = APP.transports, s = T.suivis().filter((x) => x.id === b.suivi)[0], l = T.directions(b.suivi);
    const groupe = (titre) => { const g = el("div", "pv-apvilles"); g.setAttribute("role", "group"); g.setAttribute("aria-label", titre); z.appendChild(el("div", "hb-sec", titre)); z.appendChild(g); return g; };
    const choix = (g, id, txt, on, change) => {
      const k = bouton("b-small pv-apville" + (on ? " sel" : ""), txt, null, () => { ap.b = Object.assign({ widget: b.widget, format: b.format }, change); const p = ap.modif && placeModif(ap); ap.t = p ? [p.l, p.h] : tailleDe(ap.b, null); rendreApercu(); });
      k.setAttribute("aria-pressed", on ? "true" : "false"); k.setAttribute("data-ap", id); g.appendChild(k);
    };
    const ga = groupe("Arrêt suivi");
    T.suivis().forEach((x) => choix(ga, "a-" + x.id, x.nom, x.id === b.suivi, b.format === "compact" ? T.cible(x.id) : { suivi: x.id }));
    if (b.format !== "compact" || !s || s.vers) return z; // itinéraire : sa destination est son arrivée
    const gd = groupe("Destination");
    if (!l) { gd.appendChild(el("span", "hb-note", "Lecture…")); return z; }
    l.forEach((x, i) => choix(gd, "d-" + i, x, x === b.direction, { suivi: b.suivi, direction: x }));
    if (l.length !== 1) choix(gd, "d-toutes", "Toutes", !b.direction, { suivi: b.suivi });
    return z;
  }
  function rendreApercu() {
    if (!fen || !ap || aideOuverte) return;
    const o = ap, r = resoudre(o.b), x = r.masque ? { b: o.b, absent: true } : r, l = listeDe(o.piece), plein = !o.modif && l.length >= max;
    const deja = !o.b.widget && l.some((b) => cle(b) === cle(o.b)), meteo = o.b.widget === "meteo" && !!APP.meteo, dest = o.b.widget === "transports" && (o.b.format === "compact" || !!o.modif) && !!APP.transports;
    const s = JSON.stringify([sig([x]), o.b, envoi, plein, deja, lisible, meteo && APP.meteo.lieux(), dest && [APP.transports.suivis().map((y) => [y.id, y.nom, y.vers]), APP.transports.directions(o.b.suivi)]]);
    if (s === apSig) return;
    apSig = s;
    const act = document.activeElement, foc = act && fen.body.contains(act) ? act.getAttribute("data-ap") : null, haut = fen.body.scrollTop;
    const c = el("div", "pv-ap"), inf = el("div", "pv-apinfo"), vue = el("div", "pv-apvue"), g = el("div", "pv-grille");
    const re = APP.retour(fermerApercu);
    inf.appendChild(el("div", "pv-apnom", o.nom));
    inf.appendChild(el("div", "pv-dim", o.txt + " · " + fois(o.t[0], o.t[1])));
    if (meteo) inf.appendChild(villesApercu());
    if (dest) inf.appendChild(destinationsApercu());
    const note = el("p", "hb-note", x.absent ? "Cet appareil n'est plus disponible." : deja ? "Déjà dans la pièce." : plein ? max + " widgets au plus : retirez-en un pour en ajouter un autre." : "Aperçu avec les valeurs actuelles, sans commande.");
    inf.appendChild(note);
    const a = o.modif ? bouton("b-main pv-apajout", envoi ? "Enregistrement…" : "Enregistrer", null, enregistrerApercu) : bouton("b-main pv-apajout", envoi ? "Ajout…" : "Ajouter à la pièce", null, ajouterApercu);
    a.disabled = envoi || plein || deja || !lisible || !!x.absent; a.setAttribute("data-ap", "ajout"); inf.appendChild(a);
    // Le widget, inerte (ni appui, ni focus) ; réglages de lampe à part de ceux de la zone (instances), retirés avec l'aperçu
    const anciens = apInst, n0 = instances.length, k = bloc(x, false);
    apInst = instances.splice(n0);
    montrerPlace(k, { x: 0, y: 0, l: o.t[0], h: o.t[1] }, true); k.setAttribute("data-taille", o.t[0] + "x" + o.t[1]);
    vue.setAttribute("inert", ""); g.appendChild(k); vue.appendChild(g);
    c.appendChild(inf); c.appendChild(vue);
    fen.body.replaceChildren(re, c);
    anciens.forEach((R) => { if (APP.reglagesRetirer) APP.reglagesRetirer(R); });
    fen.body.scrollTop = 0; // places mesurées sans défilement
    // Taille réelle, réduite seulement si elle dépasse : en largeur, et en hauteur quand l'écran est en paysage (rien à faire défiler)
    const w = largeurGrille() + 10;
    g.style.width = w + "px";
    k.querySelectorAll(":scope > .pv-panneau").forEach(essentiel);
    const h = g.offsetHeight, pan = fen.body.closest(".hb-panel").getBoundingClientRect(), dispo = innerHeight * (APP.tel ? 1 : 0.92) - (vue.getBoundingClientRect().top - pan.top) - 20;
    const z = Math.max(0.4, Math.min(1, vue.clientWidth / w, innerWidth > innerHeight ? dispo / h : 1));
    if (z < 1) { g.style.transform = "scale(" + z + ")"; note.textContent += x.absent ? "" : " Réduit à " + Math.min(99, Math.round(z * 100)) + "\u00a0%."; }
    vue.style.height = Math.ceil(h * z) + "px";
    fen.body.scrollTop = haut;
    if (foc) { const e = fen.body.querySelector('[data-ap="' + foc + '"]'); if (e && !e.disabled) e.focus({ preventScroll: true }); }
  }
  // Aide « ? » (routes et étapes réelles)
  // Étape fenetres-cadre (une fenêtre n'en ouvre jamais une autre) : l'aide « ? » est un sous-écran de la fenêtre (flèche .hb-retour : retour à la liste)
  function fermerAide() {
    if (!aideOuverte) return;
    aideOuverte = false;
    if (fen && ap) { apSig = ""; rendreApercu(); return; }
    if (fen) { fen.body.replaceChildren(fen.pris, fen.note, fen.filtre, liste); rendreFen(); }
  }
  function ouvrirAide() {
    if (aideOuverte || !fen) return;
    aideOuverte = true;
    fen.body.replaceChildren(APP.pieces.aide("widgets", fermerAide)); // rubriques du guide (étape guide-maison)
    fen.body.scrollTop = 0;
  }
  (APP.modesDessus = APP.modesDessus || []).push({ actif: () => !!fen, quitter: () => { fermerAide(); fermerFen(); } });
  APP.surVue(() => { fermerFen(); fermerAide(); choisi = null; ranger = false; }, 54);

  // Crayon du titre « Widgets » : mode Ranger (quitte le mode Organiser du plan)
  const ICON_CRAYON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  const ICON_OK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
  const ICON_PLUS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  function basculer() {
    ranger = !org();
    if (ranger) { APP.organize = false; APP.banner("Widgets : touchez-en un pour le choisir, faites-le glisser ou tirez sa poignée ; la croix d'un widget l'enlève. La coche ✓ du titre « Widgets » termine.", "ok"); }
    else APP.banner("", "");
    choisi = null; signature = ""; APP.render();
  }

  // ---------- rendu ----------
  // Ce qui est montré : signature (zone refaite seulement si elle change : focus et réglages en cours gardés)
  function sig(l) {
    return JSON.stringify(l.map((x) => {
      if (x.absent) return [cle(x.b), 0];
      if (x.widget) return [cle(x.b), x.b.lieu, x.b.choix, moduleDe(x.b) ? moduleDe(x.b).signature(x.b) : ""];
      const d = (x.eq.elements || []).map(appareil).filter(Boolean).map((a) => [a.isOn, a.level, a.reachable, a.hue, a.sat, a.temp, a.colorMode]);
      return [cle(x.b), x.eq.nom, x.eq.joignable, x.eq.capacites, x.eq.piece, d, APP.cartes.pieceChauffage(x.eq)];
    }));
  }
  function retirerInstances() { instances.forEach((R) => { if (APP.reglagesRetirer) APP.reglagesRetirer(R); }); instances = []; }
  const occupe = () => geste || instances.some((R) => R.occupe && R.occupe());
  function zone() {
    let z = $("pvTuiles");
    if (!z) {
      z = el("section", "pv-zone hidden"); z.id = "pvTuiles"; z.setAttribute("aria-label", "Widgets de la pièce");
      z.addEventListener("pointerdown", () => { geste = true; });
      // Étape appui-long (demande du 10/12) : appui long (0,6 s, annulé au-delà de 10 px) sur un widget = mode Ranger, ce widget choisi (Admin) ;
      // le clic qui suit le lâcher est absorbé (aucune commande du widget ne part)
      let t = null, x0 = 0, y0 = 0, fait = false;
      const stop = () => { clearTimeout(t); t = null; };
      z.addEventListener("pointerdown", (e) => {
        fait = false; stop();
        const k = e.target.closest && e.target.closest(".pv-bloc");
        if (!k || org() || !APP.admin() || !lisible || !pieceAffichee() || (e.button && e.button !== 0)) return;
        x0 = e.clientX; y0 = e.clientY;
        t = setTimeout(() => {
          t = null; fait = true; geste = false;
          ranger = true; APP.organize = false; choisi = k.getAttribute("data-cle"); signature = "";
          const lieu = /^(meteo|transports)-/.test(k.getAttribute("data-genre") || ""); // étape widgets-lieu
          APP.banner("Widgets : faites glisser le widget choisi ou tirez sa poignée" + (lieu ? ", ou changez son lieu par le bouton posé dessus" : "") + " ; la croix d'un widget l'enlève. La coche ✓ du titre « Widgets » termine.", "ok");
          APP.render();
        }, 600);
      });
      z.addEventListener("pointermove", (e) => { if (t && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) stop(); });
      z.addEventListener("pointerup", stop); z.addEventListener("pointercancel", stop);
      z.addEventListener("contextmenu", (e) => { if (fait || (APP.admin() && e.target.closest && e.target.closest(".pv-bloc"))) e.preventDefault(); });
      z.addEventListener("click", (e) => { if (fait) { fait = false; e.stopPropagation(); e.preventDefault(); } }, true);
      document.addEventListener("pointerup", () => { geste = false; });
      document.addEventListener("pointercancel", () => { geste = false; });
    }
    return z;
  }
  // Paysage : entre la colonne du plan et le panneau de commande ; portrait : dans la colonne, sous le plan
  function placer(z, sous) {
    const v = $("viewLights"), right = v.querySelector(".right"), avant = $("stTous");
    if (sous) { if (z.parentNode !== avant.parentNode || z.nextSibling !== avant) avant.parentNode.insertBefore(z, avant); }
    else if (z.parentNode !== v || z.nextSibling !== right) v.insertBefore(z, right);
  }
  // Fait défiler la seule colonne (scrollIntoView déplacerait aussi les conteneurs masqués, sur smartphone) ; 12 px pour la poignée
  function montrerEntier(k, c) {
    const r = k.getBoundingClientRect(), q = c.getBoundingClientRect(), bas = r.bottom + 12 - q.bottom, haut = q.top - (r.top - 12);
    if (haut > 0) c.scrollTop -= haut; else if (bas > 0) c.scrollTop += Math.min(bas, -haut);
  }
  function rendre() {
    const v = $("viewLights");
    if (!v) return;
    rendreApercu(); // aperçu ouvert : mêmes valeurs que la pièce, à chaque lecture
    const z = zone(), sous = dessous(), ouverte = pieceAffichee() && lues, admin = APP.admin();
    if (APP.organize || !pieceAffichee() || rangerPiece !== APP.room) ranger = false; // le mode Organiser du plan quitte celui des widgets ; changer de pièce aussi
    rangerPiece = APP.room;
    const o = org();
    placer(z, sous);
    cote = sous;
    if (!o) choisi = null;
    const L = ouverte ? listeDe(APP.room) : [], eqs = equip(), x = eqs ? L.map(resoudre).filter((y) => !y.masque) : [], vus = x.filter((y) => !y.absent);
    // Bouton « Widgets » de la ligne du haut (Admin, dans une pièce ; classe adm)
    const bw = $("pvBouton");
    if (bw) bw.style.display = pieceAffichee() && !APP.organize ? "" : "none"; // mode Organiser : sa place va à « + Ajouter »
    // Zone montrée seulement s'il y a des widgets (Admin : même absents, pour les retirer) ; sinon le bouton « Widgets » suffit
    const montre = ouverte && (admin ? x.length > 0 || (!eqs && L.length > 0) : vus.length > 0);
    v.classList.toggle("pv-cote", montre && !sous);
    v.querySelector(".left").classList.toggle("pv-sous", montre && sous);
    const s = [APP.room, montre, sous, o, choisi, envoi, lisible, admin, max, !!eqs].join("|") + "|" + JSON.stringify(L) + "|" + sig(o ? x : vus);
    if (s === signature) { if (!o) z.querySelectorAll(".pv-bloc.pv-panneau > .pv-panneau").forEach(essentiel); return; } // un panneau qui a grandi sur place (lampe : Blanc -> Couleur) est réduit de nouveau
    if (occupe()) { clearTimeout(retard); retard = setTimeout(() => APP.render(), 700); return; }
    signature = s;
    const defil = z.scrollTop, montrerChoisi = o && choisi && choisi !== choisiVu;
    choisiVu = choisi;
    retirerInstances(); z.replaceChildren();
    z.className = "pv-zone" + (montre ? "" : " hidden") + (o ? " pv-org" : "") + (sous ? " pv-dessous" : "");
    if (!montre) return;
    // Titre « Widgets » : « + » (fenêtre Widgets) et crayon au bout de la ligne (mode Ranger ; coche pour terminer) ; commandes du mode sous le titre
    const t = el("div", "pv-tete");
    t.appendChild(el("div", "pv-titre", "Widgets"));
    if (admin) {
      if (!o && lisible) { const pl = bouton("pl-crayon pv-plus", "", "Ajouter un widget à la pièce", ouvrirFen); pl.innerHTML = ICON_PLUS; pl.title = "Ajouter un widget"; pl.disabled = envoi || L.length >= max; t.appendChild(pl); }
      if (o) t.appendChild(APP.guide.point("widgets-ranger", "pl-crayon")); // aide du mode Ranger (étape guide-clair)
      const cr = bouton("pl-crayon pv-crayon" + (o ? " sel" : ""), "", o ? "Terminer le rangement des widgets" : "Ranger les widgets", basculer);
      cr.innerHTML = o ? ICON_OK : ICON_CRAYON; cr.title = o ? "Terminer" : "Ranger les widgets"; cr.setAttribute("aria-pressed", o ? "true" : "false");
      t.appendChild(cr);
    }
    z.appendChild(t);
    if (o) z.appendChild(barre(L.length));
    if (!lisible) z.appendChild(el("div", "pv-motif", motif || "Widgets illisibles sur le serveur : rien ne peut être modifié."));
    const g = el("div", "pv-grille"), P = places(L, eqDe);
    let bas = 0;
    (o ? x : vus).forEach((y) => {
      const k = bloc(y, o), c = cle(y.b), p = P[c];
      montrerPlace(k, p, true); k.setAttribute("data-taille", p.l + "x" + p.h); k.setAttribute("data-place", p.x + "," + p.y);
      bas = Math.max(bas, p.y + p.h);
      if (o) {
        if (c === choisi) k.classList.add("pv-choisi");
        // Voile : widget inerte, appui = choix, glisser = déplacer case par case ; flèches du clavier sur le widget choisi
        const vo = el("button", "pv-voile", "");
        vo.type = "button";
        vo.setAttribute("aria-label", (y.widget ? nomWidget(y.b) : y.eq ? y.eq.nom + " · " + GENRES[genreDe(y.b)].libelle : "Absent du hub") + " " + fois(p.l, p.h) + (c === choisi ? " : choisi (flèches : déplacer)" : " : choisir"));
        vo.setAttribute("aria-pressed", c === choisi ? "true" : "false");
        vo.addEventListener("pointerdown", (e) => tenir(e, k, c, "place"));
        vo.onkeydown = (e) => clavier(e, c);
        vo.onclick = (e) => { if (e.detail === 0) { choisi = choisi === c ? null : c; signature = ""; APP.render(); } }; // clavier : Entrée ou Espace
        k.appendChild(vo);
        // Croix (coin haut droit) : retire ce widget, enregistré tout de suite
        const cx = bouton("pv-croix", "", "Retirer " + (y.widget ? nomWidget(y.b) : y.eq ? y.eq.nom : "le widget absent du hub"), (e) => { e.stopPropagation(); retirer(c); });
        cx.innerHTML = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>';
        cx.title = "Retirer"; cx.disabled = envoi || !lisible;
        k.appendChild(cx);
        // Poignée du widget choisi (coin bas droit) : glisser = redimensionner, entre les tailles de son genre
        if (c === choisi) {
          const po = el("button", "pv-poignee", "");
          po.type = "button"; po.setAttribute("aria-label", "Redimensionner " + (y.widget ? nomWidget(y.b) : y.eq ? y.eq.nom : "le widget") + " (glisser)");
          po.addEventListener("pointerdown", (e) => tenir(e, k, c, "taille"));
          k.appendChild(po);
          if (y.widget && moduleDe(y.b)) k.appendChild(boutonLieu(y.b));
        }
      }
      g.appendChild(k);
    });
    // Mode Organiser : cases libres dessinées (la grille, deux rangs de plus en bas pour y poser un widget)
    if (o) {
      const pris = Object.keys(P).map((c) => P[c]), n = Math.min(RANGS, Math.max(bas + 2, 4));
      for (let yy = 0; yy < n; yy++) for (let xx = 0; xx < COLS; xx++) {
        if (pris.some((q) => chevauche({ x: xx, y: yy, l: 1, h: 1 }, q))) continue;
        const ca = el("div", "pv-case", ""); ca.style.gridColumn = String(xx + 1); ca.style.gridRow = String(yy + 1); g.insertBefore(ca, g.firstChild);
      }
    }
    if (!eqs) g.appendChild(el("div", "pv-vide", "Lecture des appareils…"));
    z.appendChild(g);
    z.scrollTop = defil; // la zone refaite reste où elle était ; un widget qui vient d'être choisi est montré en entier, bouton du lieu compris
    if (montrerChoisi) { const k = g.querySelector(".pv-choisi"); if (k) montrerEntier(k, sous ? v.querySelector(".left") : z); }
    if (!o) g.querySelectorAll(".pv-bloc.pv-panneau > .pv-panneau").forEach(essentiel);
  }
  // Étape widgets-essentiel (demande du 17/12, audit S3 : « on doit pouvoir les afficher sans avoir à scroller dedans ») : un panneau plus haut que sa case
  // cache ses dernières cartes, puis ses dernières lignes, jusqu'à tenir, puis remontre dans l'ordre ce qui tient encore ; titre et commande principale de la première carte
  // toujours montrés ; une autre carte réduite à son titre est cachée entière ;
  // « Tous les réglages › » (.pv-tout, une fois) ouvre sa configuration. Rien n'est caché d'un panneau qui tient ; repris à chaque rendu. Hauteur d'un nouveau panneau bornée à ESSENTIEL rangs.
  function essentiel(sec) {
    if (sec.scrollHeight <= sec.clientHeight + 1) return;
    const k = sec.parentNode, eq = eqDe({ id: k.getAttribute("data-id") });
    if (!eq) return;
    if (!sec.querySelector(".pv-tout")) sec.appendChild(bouton("pv-tout", "Tous les réglages ›", eq.nom + " : tous les réglages", () => montrer(eq)));
    const cartes = [...sec.querySelectorAll(".q-card, .eq-carte")].filter((c) => !c.parentNode.closest(".q-card, .eq-carte")), trop = () => sec.scrollHeight > sec.clientHeight + 1;
    const lignes = []; // lignes des cartes, sauf les deux premières de la première (titre et commande principale : toujours montrées)
    cartes.forEach((c, i) => [...c.children].forEach((x, j) => { if (i || j > 1) lignes.push(x); }));
    const essayer = (x) => { x.classList.remove("pv-cache"); if (trop()) x.classList.add("pv-cache"); };
    // Cartes entières depuis la dernière (jamais la première), puis lignes depuis la dernière ; ensuite, dans l'ordre, ce qui tient encore est remontré
    for (let i = cartes.length - 1; i > 0 && trop(); i--) cartes[i].classList.add("pv-cache");
    for (let i = lignes.length - 1; i >= 0 && trop(); i--) lignes[i].classList.add("pv-cache");
    cartes.slice(1).filter((c) => c.classList.contains("pv-cache")).forEach(essayer);
    lignes.filter((x) => x.classList.contains("pv-cache")).forEach(essayer);
    cartes.slice(1).forEach((c) => { if (c.children.length > 1 && [...c.children].filter((x) => !x.classList.contains("pv-cache")).length <= 1) c.classList.add("pv-cache"); });
  }
  APP.onRender(rendre, 29); // avant le plan (30) : la largeur du plan tient compte de la zone (plan.js, mesurer)
  // Changement d'orientation : zone replacée (côté ou dessous)
  window.addEventListener("resize", () => { if (ap) { apSig = ""; rendreApercu(); } if (pieceAffichee() && cote !== dessous()) APP.render(); });
  if ($("pvBouton")) $("pvBouton").onclick = ouvrirFen;
})();
// FIN
