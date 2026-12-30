// @zone accueil | Accueil : rubriques Pieces / Scenario (cle actions) / Infos (V2.6) / Categories (4 au plus), une ligne de cartes chacune a defilement horizontal (fondu, fleches, position gardee) ; cartes de piece (boutons KINDS ampoule/prise via roomPower), etat et temperature de la piece (etape accueil-etat ; modifier une piece : appui long, accueil-org.js), carte « + » (APP.homePieces), carte Scenarios (favoris a icone et nom, tous : la carte s'elargit), cartes d'actions en plus (APP.homeActions(fabrique, cle), V1.5 : Animations, meme forme : APP.homeFavoris), categories (dont exterieures : APP.nav.vue) ; V1.9 revision 3 : ordre et mode « Organiser l'accueil » par APP.accueilOrg (accueil-org.js : trier, decorer, barre) ; crochet de vue APP.surVue (ordre 50).
(function () {
  var $ = APP.$, el = APP.el, last = "";

  // Vue d'accueil (dernier crochet de vue, juste avant la partie de base d'app.js, qui masque aussi #viewLights et #viewScenes)
  APP.surVue(function (name) {
    var h = $("viewHome");
    if (name === "home") {
      $("viewLights").className = "view hidden";
      $("viewScenes").className = "view hidden";
      h.className = "view";
      if (APP.accueilOrg) APP.accueilOrg.poser(); // V1.9 revision 3 : classes horg (mode Organiser) et hcam-masq (cameras masquees)
      majDefils();
      return;
    }
    // Étape barre-onglets : vue « cameras » (rubrique principale Caméras de la barre d'onglets) : l'accueil sans ses rubriques, la colonne des caméras seule en grille
    // (cameras.js : mêmes cartes, flux non coupé entre l'accueil et cette vue ; cameras.css : #viewHome.hcam-seules) ; caméras masquées de l'accueil : montrées ici quand même
    if (name === "cameras") {
      $("viewLights").className = "view hidden";
      $("viewScenes").className = "view hidden";
      h.className = "view hcam-seules";
      return;
    }
    h.className = "view hidden";
  }, 50);

  // Defilement horizontal des rubriques (V1.5) : chaque ligne .hline defile au doigt (defilement natif de Chrome, sans bibliotheque) ; fondu au bord (.fg, .fd)
  // et fleches de l'etiquette (.hfl) seulement s'il reste des cartes de ce cote ; position de chaque ligne gardee d'une reconstruction a l'autre (par titre).
  // Cartes de taille fixe (accueil.css) : plus de paliers ; ecran bas : cartes compactes (regle CSS). Recalcul au defilement, a chaque reconstruction, a l'affichage et au changement de taille.
  var lignes = [], positions = {};
  var CHEV_G = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 6l-6 6 6 6"/></svg>';
  var CHEV_D = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>';
  function majDefil(x) {
    var l = x.line, max = l.scrollWidth - l.clientWidth, g = l.scrollLeft > 2, d = l.scrollLeft < max - 2;
    l.className = "hline" + (g ? " fg" : "") + (d ? " fd" : "");
    x.row.classList.toggle("hdeborde", max > 2); // classe seule : horg-rmasq (rubrique masquee, V1.9 revision 3) est gardee
    x.prec.disabled = !g; x.suiv.disabled = !d;
  }
  function majDefils() { var i; for (i = 0; i < lignes.length; i++) majDefil(lignes[i]); }
  new ResizeObserver(function () { majDefils(); }).observe($("homeMain"));
  function fleche(sens, line) {
    var b = el("button", "hfl", "");
    b.innerHTML = sens < 0 ? CHEV_G : CHEV_D;
    b.setAttribute("aria-label", sens < 0 ? "Cartes précédentes" : "Cartes suivantes");
    b.onclick = function () { line.scrollBy({ left: sens * Math.max(160, Math.round(line.clientWidth * 0.8)), behavior: "smooth" }); };
    return b;
  }
  // Icône d'une catégorie (étape accueil-etat : ligne Catégories de l'accueil ; tel.js : onglet d'une catégorie), tracés de 24 px ; clé inconnue (vue propre, catégorie personnalisée) : « cat »
  APP.iconesCategories = {
    tous: '<rect x="4" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.6"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.6"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.6"/>',
    eclairage: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    prises: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    ouvrants: '<path d="M3 4h18M5 4v9h14V4M5 8.5h14M12 13v5"/><circle cx="12" cy="19.5" r="1.2"/>',
    climat: '<path d="M14 14.2V5a2 2 0 0 0-4 0v9.2a4 4 0 1 0 4 0z"/><path d="M12 9v8"/>',
    securite: '<path d="M12 3l7 3v5c0 4.5-2.9 8-7 10-4.1-2-7-5.5-7-10V6z"/>',
    multimedia: '<rect x="6" y="3" width="12" height="18" rx="2.5"/><circle cx="12" cy="14.5" r="3"/><path d="M12 7h.01"/>',
    robots: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="2.5"/><path d="M6 6.5h12"/>',
    cat: '<path d="M4 6h16M4 12h16M4 18h10"/>'
  };
  function nbApp(n) { return n === null ? null : (n ? n + (n > 1 ? " appareils" : " appareil") : "Aucun appareil"); }

  // sous : texte sous le nom (null : aucun)
  function card(label, sous, fn) {
    var w = el("div", "hwrap"), b = el("button", "hcard", "");
    b.appendChild(el("span", "hname", label));
    if (sous !== null) b.appendChild(el("span", "hcount", sous));
    b.title = label;
    b.onclick = fn;
    w.appendChild(b);
    return w;
  }
  function row(title, cards, emptyMsg, cle) {
    var s = el("div", "hrow"), line = el("div", "hline"), lab = el("div", "hlabel", title), fl = el("span", "hfleches", ""), x, i;
    if (cle) s.setAttribute("data-cle", cle); // V1.9 revision 3 : cle de la rubrique (pieces, actions, categories : accueil-org.js ; telephone : Catégories dans l'onglet Appareils, accueil.css)
    x = { titre: title, row: s, line: line, prec: fleche(-1, line), suiv: fleche(1, line) };
    fl.appendChild(x.prec); fl.appendChild(x.suiv);
    if (cle === "pieces") lab.appendChild(el("span", "hsous", "")); // « 2 pièces ON » (updatePower)
    lab.appendChild(fl);
    s.appendChild(lab);
    if (!cards.length) line.appendChild(el("div", "hempty", emptyMsg));
    for (i = 0; i < cards.length; i++) line.appendChild(cards[i]);
    line.addEventListener("scroll", function () { positions[title] = line.scrollLeft; majDefil(x); }, { passive: true });
    s.appendChild(line);
    lignes.push(x);
    return s;
  }
  var ICON_BULB = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/></svg>';
  var ICON_PLUG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/></svg>';
  var KINDS = [
    { kind: "light", cls: "hlamp", icon: ICON_BULB, nom: "lumières" },
    { kind: "outlet", cls: "hplug", icon: ICON_PLUG, nom: "prises" }
  ];
  var pw = {}, cp = {}; // par clé de pièce : ses boutons ON / OFF, sa carte (masquée comprise : aperçu de « Ajouter une carte »)
  function roomDevs(key, kind) {
    var o = [], i, d;
    // Lumières : lampes, et tout appareil qui a la forme d'un éclairage (guirlande sur une prise ou un interrupteur ; APP.eclairage de plan.js) ; il n'est alors plus compté parmi les prises
    for (i = 0; i < APP.devices.length; i++) { d = APP.devices[i]; if (d.room && d.room.id === key && d.reachable && APP.eclairage.device(d) === (kind === "light")) o.push(d); }
    if (kind === "light") APP.eclairage.autres(key).forEach(function (x) { if (x.eq.joignable !== false && APP.cartes.peut(x.c)) o.push({ id: x.eq.id, eq: x.eq, c: x.c, isOn: x.c.valeur === true }); });
    return o;
  }
  // Étape accueil-etat (demande du 30/12) : l'état utile sous le nom de la pièce, à la place du nombre d'appareils (gardé dans l'infobulle) : lampes ON et leur niveau moyen, sinon prises ON,
  // sinon « Tout est OFF » ; lampes et prises toutes injoignables : « Injoignable ». Température de la pièce en grand (APP.cartes.temperaturePiece), rien sans capteur.
  function texteEtat(key) {
    var L = roomDevs(key, "light"), P = roomDevs(key, "outlet"), on = L.filter(function (d) { return d.isOn; }), p = P.filter(function (d) { return d.isOn; }).length, niv;
    if (!L.length && !P.length) return "Injoignable";
    if (on.length) { niv = niveau(on); return (on.length > 1 ? on.length + " lumières ON" : "Lumière ON") + (niv === null ? "" : ", " + niv + " %"); }
    return p ? (p > 1 ? p + " prises ON" : "Prise ON") : "Tout est OFF";
  }
  // Niveau moyen (1 à 100) des lampes données ; aucune n'en a : null
  function niveau(on) {
    var l = on.filter(function (d) { return typeof d.level === "number"; }), s = 0, i;
    for (i = 0; i < l.length; i++) s += l[i].level;
    return l.length ? Math.round(s / l.length) : null;
  }
  function majEtat(c, key) {
    var t = APP.cartes && APP.cartes.temperaturePiece && APP.equipements && APP.equipements.liste ? APP.cartes.temperaturePiece(APP.equipements.liste() || [], key) : null, b = c.querySelector(".htemp"), m;
    if (pw[key]) c.querySelector(".hcount").textContent = texteEtat(key);
    c.classList.toggle("htempe", !!t);
    if (!t) { if (b) b.remove(); return; }
    m = /^(-?\d+)(,\d)?$/.exec(t.texte) || [0, t.texte, ""];
    if (!b) { b = el("span", "htemp", ""); c.appendChild(b); }
    if (b.title === t.titre && b.firstChild && b.textContent === m[1] + (m[2] || "") + "°") return;
    b.replaceChildren(document.createTextNode(m[1]), el("small", "", (m[2] || "") + "°"));
    b.title = t.titre; b.setAttribute("aria-label", t.titre);
  }
  function anyOn(L) { var i; for (i = 0; i < L.length; i++) if (L[i].isOn) return true; return false; }
  // Étape lumiere : carte éclairée depuis son bouton lumière, plus ou moins selon la moyenne des lampes ON (accueil.css)
  function eclairer(c, L) {
    var on = L ? L.filter(function (d) { return d.isOn; }) : [], n = niveau(on);
    c.classList.toggle("hlit", on.length > 0);
    if (on.length) c.style.setProperty("--lum", (0.55 + 0.45 * (n === null ? 100 : n) / 100).toFixed(2));
  }
  // Étape lumiere : à « Tout OFF », l'affichage des cartes suit pièce par pièce pendant 1,5 s (.hcascade d'accueil.css) ; la commande, elle, est partie d'un coup
  APP.homeCascade = function () {
    var box = $("homeMain"), l = box.querySelectorAll('.hrow[data-cle="pieces"] .hwrap'), i;
    for (i = 0; i < l.length; i++) l[i].style.setProperty("--i", Math.min(i, 7));
    box.classList.add("hcascade");
    setTimeout(function () { box.classList.remove("hcascade"); }, 1500);
  };
  function updatePower() {
    var k, j, L, on, kd, b, n = 0, so = document.querySelector('#homeMain .hrow[data-cle="pieces"] .hsous');
    for (k in cp) majEtat(cp[k], k);
    for (k in pw) if (k !== "none" && anyOn(roomDevs(k, "light").concat(roomDevs(k, "outlet")))) n++;
    if (so) so.textContent = n ? n + (n > 1 ? " pièces ON" : " pièce ON") : "";
    for (k in pw) if (pw.hasOwnProperty(k)) {
      for (j = 0; j < KINDS.length; j++) {
        kd = KINDS[j]; b = pw[k][kd.kind];
        L = roomDevs(k, kd.kind); on = anyOn(L);
        b.className = "hpow " + kd.cls + " " + (on ? "on" : "off");
        if (kd.kind === "light") eclairer(b.parentNode.parentNode.firstChild, on ? L : null);
        b.setAttribute("aria-pressed", on ? "true" : "false"); // V1.6 : état lu sans la couleur (plein = ON, contour = OFF)
        b.disabled = !L.length;
        b.setAttribute("aria-label", (on ? "Tout OFF : " : "Tout ON : ") + kd.nom + " de la pièce");
      }
    }
  }
  function roomPower(key, label, kd) {
    var L = roomDevs(key, kd.kind), want = !anyOn(L), msg = label + " (" + kd.nom + ") : " + (want ? "ON." : "OFF."), envois = [];
    var simples = APP.devices.filter(function (d) { return d.kind === kd.kind && d.room && d.room.id === key; }), prises = L.filter(function (d) { return d.kind === "outlet"; }).map(function (d) { return d.id; });
    // Commande de pièce du hub quand elle vise les bons appareils ; une guirlande sur une prise : commandée à part avec les lumières, jamais avec les prises
    if (simples.length && (kd.kind === "light" || !simples.some(APP.eclairage.device))) envois.push(["/api/rooms/" + encodeURIComponent(key) + "/power", { on: want, kind: kd.kind }]);
    else if (kd.kind === "outlet" && prises.length) envois.push(["/api/lights/apply", { ids: prises, settings: { on: want } }]);
    if (kd.kind === "light" && prises.length) envois.push(["/api/lights/apply", { ids: prises, settings: { on: want } }]);
    L.forEach(function (d) { if (d.eq) APP.cartes.ecrire(d.eq, d.c, want); }); // réponse et échec : equipements-widgets.js
    envois.forEach(function (e) {
      APP.api("POST", e[0], e[1], function (err, r) {
        if (err && !(r && r.failed)) { APP.banner(err, "err"); APP.refresh(); return; }
        APP.bilan(r, msg);
        APP.render();
      });
    });
    APP.render();
  }
  function mkBtn(key, label, kd) {
    var b = el("button", "hpow " + kd.cls + " off", "");
    b.innerHTML = kd.icon;
    b.onclick = function () { roomPower(key, label, kd); };
    return b;
  }
  // Carte de pièce : état et température (majEtat) ; modifier la pièce : appui long de la carte (étape accueil-etat : plus de crayon sur la carte ; .hmod : pièce modifiable, « Autres » ne l'est pas) ;
  // pièce sans lumière ni prise (x.onoff 0) : sans boutons de pièce. Étape accueil-appui-long : l'appui long de toute carte (pièce comprise) est géré par accueil-org.js
  // (fenêtre de la carte : Retirer, Ajouter une carte, Modifier la pièce, Organiser) ; un toucher qui a fait défiler n'ouvre pas la carte (pas de click après un défilement).
  function mkRoom(x) {
    // Étape ergonomie : pièce d'un hub en panne : gardée, grisée, sans bouton ni crayon ; toucher : le motif
    if (x.panne) {
      var wp = card(x.label, "Injoignable", function () { APP.banner(x.label + " : " + x.panne, "warn"); });
      wp.className = "hwrap hsans hpanne"; wp.firstChild.className = "hcard hroom"; wp.firstChild.title = x.label + " : " + x.panne;
      return wp;
    }
    var w = card(x.label, nbApp(x.count), function () { APP.mouvement.ouvrir(w, function () { APP.nav.list(x.key, null); }); }), bar, j, kd, c = w.firstChild;
    c.className = "hcard hroom";
    if (x.hub) c.querySelector(".hname").appendChild(el("small", "hdouble", x.hub)); // étape finitions : même nom dans deux hubs
    if (x.key === "none") return w;
    cp[x.key] = c;
    c.insertBefore(el("span", "hlum", ""), c.firstChild); // étape lumiere : lumière de la pièce, visible quand une lampe est ON (updatePower)
    c.title = x.label + (x.hub ? " (" + x.hub + ")" : "") + ", " + nbApp(x.count);
    if (!x.onoff && !APP.eclairage.autres(x.key).length) { w.className = "hwrap hsans hmod"; return w; }
    w.className = "hwrap hmod";
    bar = el("div", "hbtns", "");
    pw[x.key] = {};
    for (j = 0; j < KINDS.length; j++) { kd = KINDS[j]; pw[x.key][kd.kind] = mkBtn(x.key, x.label, kd); bar.appendChild(pw[x.key][kd.kind]); }
    w.appendChild(bar);
    return w;
  }
  var ICON_FAV = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"><polygon points="12 2.5 15.1 8.7 22 9.7 17 14.5 18.2 21.4 12 18.1 5.8 21.4 7 14.5 2 9.7 8.9 8.7"/></svg>';
  var sb = [];
  // Carte « Scénarios » (V1.5) : nom et nombre à gauche, un bouton-icône par favori à droite (tous : la carte s'élargit, la ligne défile) ;
  // toucher la carte ouvre l'onglet, toucher une icône applique le scénario (anneau blanc si actif).
  // V2.5 étape scenes-hub-fav : favoris des scènes du hub (APP.scenesHub de scenes.js : nom, pas de lights) à la suite, lancés par APP.lancerSceneHub (jamais « actifs »).
  function favs() {
    var o = [], i, s;
    for (i = 0; i < (APP.scenes || []).length; i++) { s = APP.scenes[i]; if (s && s.fav === true) o.push(s); }
    for (i = 0; i < (APP.scenesHub || []).length; i++) { s = APP.scenesHub[i]; if (s && s.fav === true) o.push(s); }
    return o;
  }
  function nomScene(s) { return s.lights ? s.name : s.nom; }
  function scnSig() {
    var f = favs(), o = [APP.scenes ? APP.scenes.length : "-", (APP.scenesHub || []).length], i;
    for (i = 0; i < f.length; i++) o.push(f[i].id + ":" + (f[i].icon || "") + ":" + nomScene(f[i]));
    return o.join("|");
  }
  // Un scénario est actif quand tous ses appareils joignables sont dans l'état enregistré (mêmes tolérances que la vérification des commandes).
  function sceneActive(s) {
    if (!s.lights) return false; // scène du hub
    var l = s.lights.map(function (x) { return { d: APP.find(APP.devices, x.id), st: APP.etatDeScene(x) }; }).filter(function (x) { return x.d && x.d.reachable; });
    return l.length > 0 && l.every(function (x) { return APP.lampes.conforme(x.d, x.st); });
  }
  function updateScn() {
    var i, on;
    for (i = 0; i < sb.length; i++) {
      on = sceneActive(sb[i].s);
      sb[i].b.className = "hpow hscn hfav " + (on ? "on" : "off");
      sb[i].b.setAttribute("aria-label", nomScene(sb[i].s) + (on ? " (actif)" : ""));
    }
  }
  // Carte à favoris (Scénarios ; V1.5 : Animations, APP.homeFavoris) : {nom, compte, ouvrir, vue? (ouvrir change de vue : la carte s'y ouvre, mouvement.js), favoris: [{icone (svg, sinon étoile), titre, clic}]} -> {w, carte, boutons}
  function carteFavoris(o) {
    var w = el("div", "hwrap"), b = el("button", "hcard hscen", ""), t = el("span", "htexte", ""), bt = [], bar, j, x, ic;
    t.appendChild(el("span", "hname", o.nom));
    t.appendChild(el("span", "hcount", o.compte || ""));
    b.appendChild(t);
    b.title = o.nom;
    b.onclick = o.vue ? function () { APP.mouvement.ouvrir(w, o.ouvrir); } : o.ouvrir;
    w.appendChild(b);
    if (!o.favoris.length) return { w: w, carte: b, boutons: bt };
    // Place réservée aux icônes dans la carte (--n : nombre de favoris), icônes posées par-dessus (un bouton ne peut pas en contenir un autre)
    b.appendChild(el("span", "hscnplace", ""));
    b.style.setProperty("--n", o.favoris.length);
    bar = el("div", "hscnb", "");
    for (j = 0; j < o.favoris.length; j++) {
      x = o.favoris[j];
      ic = el("button", "hpow hscn " + (o.noms ? "hfav " : "") + "off", "");
      ic.innerHTML = x.icone || ICON_FAV;
      if (o.noms) ic.appendChild(el("span", "", x.titre)); // étape accueil-etat : icône et nom (Scènes, Animations)
      ic.title = x.titre; ic.setAttribute("aria-label", x.titre);
      ic.onclick = x.clic;
      bar.appendChild(ic); bt.push(ic);
    }
    w.appendChild(bar);
    // Place réservée = largeur réelle des boutons à nom (refait par l'aperçu avant ajout, accueil-org.js)
    if (o.noms) { w.mesurer = function () { if (bar.offsetWidth) b.querySelector(".hscnplace").style.width = bar.offsetWidth + "px"; }; setTimeout(w.mesurer, 0); }
    return { w: w, carte: b, boutons: bt };
  }
  APP.homeFavoris = carteFavoris;
  function mkScenes() {
    var n = APP.scenes ? APP.scenes.length + (APP.scenesHub || []).length : null, f = favs(), fav = [], j, r;
    for (j = 0; j < f.length; j++) fav.push({ icone: f[j].icon && APP.sceneIcon(f[j].icon, 20), titre: nomScene(f[j]), clic: appliquer(f[j]) });
    r = carteFavoris({ nom: "Scènes", compte: n === null ? "" : n ? n + (n > 1 ? " scènes" : " scène") : "Aucune scène", ouvrir: APP.nav.scenes, vue: true, favoris: fav, noms: true });
    for (j = 0; j < f.length; j++) sb.push({ b: r.boutons[j], s: f[j] });
    return r.w;
  }
  function appliquer(s) { return function () { if (s.lights) APP.applyScene(s); else APP.lancerSceneHub(s); }; }
  function loadFavs() {
    APP.api("GET", "/api/scenarios", null, function (err, d) {
      if (err || !d || !d.scenarios) return;
      APP.scenes = d.scenarios; // signature de l'accueil (scnSig) : reconstruit seulement si les scénarios ont changé
      APP.renderHome();
    });
    if (APP.chargerScenesHub) APP.chargerScenesHub(); // V2.5 étape scenes-hub-fav : favoris des scènes du hub
  }
  // Étape accueil-etat : une catégorie tient sur une ligne : icône, nom, nombre, sans surface de carte (accueil.css, .hcat)
  function puce(x, fn) {
    var w = card(x.label, x.count === null || x.count === undefined ? "" : String(x.count), fn), b = w.firstChild, i = el("span", "hcati", "");
    b.className = "hcard hcat";
    i.innerHTML = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (APP.iconesCategories[x.key] || APP.iconesCategories.cat) + "</svg>";
    b.insertBefore(i, b.firstChild);
    b.setAttribute("aria-label", x.label + (x.count ? ", " + nbApp(x.count) : ""));
    return w;
  }
  // V2.4 étape categories-accueil : vue Équipements sur la catégorie ; étape tuiles-regles : bulle jaune si elle contient des appareils « Nouveau »
  function mkCat(x) {
    var w = puce(x, function () { APP.nav.cat(x.key); }), b;
    if (x.nouveaux) { b = el("span", "eq-nouv hnouv", ""); b.setAttribute("role", "img"); b.setAttribute("aria-label", "Contient des nouveaux"); w.firstChild.appendChild(b); }
    return w;
  }
  function mkExt(x) { return puce(x, function () { APP.nav.vue(x.key); }); }

  // Carte « + » au bout de la ligne des pièces (V1.4 ; fabrique de pieces.js : fn() -> élément .hwrap) ; APP.homeRafraichir : accueil reconstruit.
  var fabPieces = null;
  APP.homePieces = function (fab) { fabPieces = fab; last = ""; APP.renderHome(); };
  APP.homeRafraichir = function () { last = ""; APP.renderHome(); };
  // Cartes en plus (V1.5 : Animations ; fabrique : fn() -> element .hwrap ; V1.9 revision 3 : cle de la carte, gardee dans l'ordre enregistre de l'accueil) ;
  // V2.6 etape accueil-scenario : rub = rubrique de la carte : « actions » (ligne Scénario, apres « Scènes » : Animations, Automatisations, par defaut) ou « infos » (ligne Infos : Présence, Météo)
  var fabActions = [];
  APP.homeActions = function (fab, cle, rub) { fabActions.push({ fab: fab, cle: cle || "action-" + fabActions.length, rub: rub === "infos" ? "infos" : "actions" }); last = ""; APP.renderHome(); };
  // Element de rubrique (V1.9 revision 3) : {cle, nom, w} ; ordre de l'utilisateur et commandes du mode « Organiser » par APP.accueilOrg (accueil-org.js)
  function ranger(rub, items, vides) {
    var org = APP.accueilOrg, o = items, i, ws = [];
    if (org) { o = org.trier(rub, items, vides); if (org.actif()) org.decorer(rub, o); }
    for (i = 0; i < o.length; i++) { o[i].w.setAttribute("data-cle", o[i].cle); ws.push(o[i].w); }
    return ws;
  }

  // Étape ergonomie : première ouverture (aucun hub configuré) : une carte qui dit quoi faire, à la place des rubriques vides ; marques lues une fois (GET /api/hubs, aucune écrite ici)
  var marques = null;
  function carteHub() {
    var c = el("div", "hbienvenue"), adm = APP.admin(), r = el("div", "hbienvenue-b"), b;
    c.appendChild(el("div", "hbienvenue-t", "Connecter un hub"));
    c.appendChild(el("p", "hbienvenue-p", "Domowa affiche et commande les lampes, prises et appareils de votre hub." + (marques ? " Hubs acceptés : " + marques + "." : "")));
    if (!adm) { c.appendChild(el("p", "hbienvenue-p", "Demandez à un appareil Admin de connecter un hub.")); return c; }
    b = el("button", "b-main hbienvenue-go", "Connecter un hub"); b.onclick = function () { APP.hubs.ouvrir(true); }; r.appendChild(b);
    if (APP.ajout) { b = el("button", "b-small", "Appareil sans hub"); b.onclick = function () { APP.ajout.ouvrir(); }; r.appendChild(b); }
    if (APP.guide) { b = el("button", "b-small", "Aide"); b.onclick = function () { APP.guide.ouvrir("hubs"); }; r.appendChild(b); }
    c.appendChild(r);
    return c;
  }
  function lireMarques() {
    if (marques !== null) return;
    marques = "";
    APP.api("GET", "/api/hubs", null, function (err, d) {
      if (err || !d || !d.types) { marques = null; return; }
      marques = d.types.filter(function (t) { return !t.simule && t.champs; }).map(function (t) { return t.nom; }).join(", ");
      APP.homeRafraichir();
    });
  }

  APP.renderHome = function () {
    var box = $("homeMain");
    if (!box || (APP.view || "home") !== "home") return;
    var org = APP.accueilOrg, md = APP.nav.model(), sig = JSON.stringify(md) + "#" + scnSig() + "#" + (org ? org.sig() : "") + "#" + !!APP.sansHub + APP.admin() + "#" + md.rooms.map(function (r) { return APP.eclairage.autres(r.key).length ? r.key : ""; }).join(), rooms = [], vides = [], cats = [], act, inf = [], i;
    if (org && org.glisse()) { last = ""; return; } // V1.9 revision 3 : carte tenue au doigt (mode Organiser) : reconstruction faite au lever
    if (sig === last && box.firstChild) { updatePower(); updateScn(); return; }
    last = sig; pw = {}; cp = {}; sb = []; lignes = [];
    // Étape lumiere-murs (demande du 30/12) : pièce sans aucun appareil absente de l'accueil (elle reste dans l'écran Pièces) ; pièce d'un hub en panne gardée
    for (i = 0; i < md.rooms.length; i++) if (md.rooms[i].count || md.rooms[i].panne) rooms.push({ cle: md.rooms[i].key, nom: md.rooms[i].label, w: mkRoom(md.rooms[i]) }); else vides.push(md.rooms[i].key);
    rooms = ranger("pieces", rooms, vides);
    if (fabPieces) rooms.push(fabPieces()); // carte « + » : toujours au bout
    // V2.4 étape categories-accueil : « Tous les appareils » (cle tous, ancienne carte « Équipements »), puis les catégories d'équipements, puis les catégories à vue propre
    if (md.cats.length) cats.push({ cle: "tous", nom: "Tous les appareils", w: mkCat({ key: "tous", label: "Tous les appareils", count: md.total, nouveaux: md.nouveaux }) });
    for (i = 0; i < md.cats.length; i++) cats.push({ cle: md.cats[i].key, nom: md.cats[i].label, w: mkCat(md.cats[i]) });
    for (i = 0; i < md.ext.length; i++) cats.push({ cle: md.ext[i].key, nom: md.ext[i].label, w: mkExt(md.ext[i]) });
    cats = ranger("categories", cats);
    act = [{ cle: "scenarios", nom: "Scènes", w: mkScenes() }]; // étape barre-onglets : libellé « Scènes » (clé gardée)
    for (i = 0; i < fabActions.length; i++) (fabActions[i].rub === "infos" ? inf : act).push({ cle: fabActions[i].cle, nom: "", w: fabActions[i].fab() });
    for (i = 1; i < act.length; i++) act[i].nom = (act[i].w.querySelector(".hname") || {}).textContent || act[i].cle;
    for (i = 0; i < inf.length; i++) inf[i].nom = (inf[i].w.querySelector(".hname") || {}).textContent || inf[i].cle;
    act = ranger("actions", act);
    inf = ranger("infos", inf);
    box.replaceChildren();
    if (org && org.actif()) box.appendChild(org.barre());
    // V1.9 revision 3 : rubriques dans l'ordre choisi ; rubrique masquee absente hors du mode Organiser (dans le mode : grisee, « Masquée »)
    // V2.6 etape accueil-scenario : ligne Infos absente tant qu'elle n'a aucune carte (ni Présence ni Météo)
    var rangs = { pieces: ["Pièces", rooms, vides.length ? "Aucune pièce avec des appareils." : "Aucune pièce."], actions: ["Scénario", act, ""], infos: ["Infos", inf, ""], categories: ["Catégories", cats, "Aucun appareil."] };
    var seul = APP.sansHub && !(org && org.actif()) && !md.rooms.length && !md.cats.length && !md.ext.length; // rien d'autre à montrer : la carte remplace les rubriques vides
    if (APP.sansHub) { lireMarques(); box.appendChild(carteHub()); }
    var ordreR = org ? org.rubriques() : [{ cle: "pieces" }, { cle: "actions" }, { cle: "infos" }, { cle: "categories" }], n = 0, r, x;
    for (i = 0; i < ordreR.length; i++) {
      x = ordreR[i]; r = rangs[x.cle];
      if (!r || (x.masquee && !org.actif()) || (x.cle === "infos" && !inf.length) || (seul && x.cle !== "infos")) continue;
      var rw = row(r[0], r[1], r[2], x.cle);
      if (x.masquee) { rw.className += " horg-rmasq"; rw.firstChild.insertBefore(el("span", "horg-etat", "Masquée"), rw.firstChild.firstChild.nextSibling); }
      box.appendChild(rw);
      if (!(APP.tel && x.cle === "categories")) n++; // sur le telephone, Categories est dans l'onglet Appareils
    }
    if (!n && !APP.sansHub && org && !org.actif()) box.appendChild(org.vide());
    for (i = 0; i < lignes.length; i++) lignes[i].line.scrollLeft = positions[lignes[i].titre] || 0;
    updatePower();
    updateScn();
    majDefils();
    if (org) org.apercus(); // etape apercu-ajout : cartes de la fenetre « Ajouter une carte »
  };

  loadFavs();
  APP.surTirer(loadFavs, 50); // étape tirer-actualiser : scénarios favoris de l'accueil relus
  APP.view = "home";
  APP.showTab("home");
  APP.render();
})();
// FIN
