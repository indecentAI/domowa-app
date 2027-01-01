// @zone telephone | Barre d'onglets commune aux deux versions (V1.6 smartphone ; tablette depuis la V2.3 étape onglets-tablette, à la place du menu latéral et du menu « ⋯ ») : #onglets (portrait : en bas ; paysage : rail à gauche avec l'état des hubs #status en haut et Tout OFF en bas), écran « Appareils » (#viewAppareils : Tous les appareils et catégories), écran « Pièces » (étape barre-onglets : clé pieces, rendu dans #viewAppareils : liste des pièces), onglets personnalisables (V2.3 étape onglets : réglage propre à cet appareil, localStorage « onglets » ; étape barre-onglets : fenêtre « Barre d'onglets » de l'écran Plus, 4 emplacements (crayon, corbeille, « + ») et fenêtre de choix (rubriques principales Accueil, Appareils, Caméras, Pièces, Scénario (écran : Scènes, Animations), puis Scénario (Scènes, Animations), Pièces, Catégories) ; 4 onglets au plus puis Plus ; pièce ou catégorie épinglée ; APP.onglets {ouvrir, liste, affiches, normaliser}), écran « Plus » (#viewPlus : raccourcis sans titre (étape plus-raccourcis : rubriques principales absentes de la barre), Pièces, caméras, hubs, Réglages, Barre d'onglets, Organiser l'accueil, actualiser, plein écran, affichage) ; feuille de réglages (smartphone : poignée de #panel en portrait, panneau ouvert par la sélection : panel.js) ; crochet APP.surVue 5 (vues appareils, pieces et plus, onglet actif) ; crochet de rendu 25 (onglets refaits si leurs cibles changent, liste des catégories, titre).
(function () {
  const $ = APP.$, el = APP.el;
  const SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';
  const IC = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    appareils: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    scenes: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    animations: '<path d="M4 12c2-6 4-6 6 0s4 6 6 0 3-5 4-3"/>',
    automatisations: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    plus: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    equip: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    piece: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M3 21h18"/><circle cx="14.5" cy="12" r=".9"/>',
    light: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    outlet: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    cat: '<path d="M4 6h16M4 12h16M4 18h10"/>',
    cameras: '<rect x="3" y="6" width="13" height="12" rx="2"/><path d="M16 10l5-3v10l-5-3"/>', // étape barre-onglets : rubriques principales Caméras et Pièces
    pieces: '<path d="M3 10l9-7 9 7"/><path d="M5 9v12h14V9"/><path d="M12 21v-6M12 15h7"/>',
    reglages: '<path d="M18.9 10.6L21.4 10.8L21.4 13.2L18.9 13.4L17.8 15.9L19.5 17.8L17.8 19.5L15.9 17.8L13.4 18.9L13.2 21.4L10.8 21.4L10.6 18.9L8.1 17.8L6.2 19.5L4.5 17.8L6.2 15.9L5.1 13.4L2.6 13.2L2.6 10.8L5.1 10.6L6.2 8.1L4.5 6.2L6.2 4.5L8.1 6.2L10.6 5.1L10.8 2.6L13.2 2.6L13.4 5.1L15.9 6.2L17.8 4.5L19.5 6.2L17.8 8.1z"/><circle cx="12" cy="12" r="3"/>', // étape plus-reglages : roue crantée (8 dents), ligne « Réglages » en tête de l'écran Plus
    // Étape plus-icones (demande du 28/12) : lignes de Plus › Gestion (Caméras : IC.cameras, comme l'onglet)
    ajout: '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',
    hubs: '<rect x="3" y="14" width="18" height="6.5" rx="2"/><path d="M7 17.25h.01M10.5 17.25h.01M12 14v-3"/><path d="M9.2 8.4a4 4 0 0 1 5.6 0M6.4 5.6a8 8 0 0 1 11.2 0"/>',
    meteo: '<circle cx="8" cy="8" r="3"/><path d="M8 2v1.5M2 8h1.5M3.8 3.8l1 1M12.2 3.8l-1 1"/><path d="M9 20h9a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 8 13.5 3.3 3.3 0 0 0 9 20z"/>', // éclaircie de meteo.js
    transports: '<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 11h14M8.5 14h.01M15.5 14h.01M8 17l-2 4M16 17l2 4"/>'
  };
  // V2.3 étape onglets : onglets personnalisables, réglage propre à cet appareil (localStorage « onglets » : {v: 1, liste: [clés]}, comme Affichage et Thème ; aucune route ni fichier dans donnees/).
  // Clés : home, appareils, scenes, animations (onglets d'origine), cameras, pieces (étape barre-onglets : rubriques principales Caméras et Pièces), equip (Tous les appareils, vue Équipements),
  // cat:<clé> (catégorie de APP.nav : catégories d'équipements, V2.4 étape categories-accueil, ou catégories à vue propre), piece:<id> (pièce du hub ou locale, Autres).
  // « Plus » toujours en dernier et Tout OFF toujours là ; 4 emplacements au plus avant Plus (5 en tout : cibles de 44 px en portrait sur 390 px et dans le rail en 1024x600).
  // Étape barre-onglets : un emplacement vidé (corbeille) reste à sa place : null dans la liste (une version précédente l'ignore, comme une clé inconnue) ; null en fin de liste retiré.
  // Clé dont la cible manque (pièce supprimée ou hub injoignable, catégorie vide) : onglet absent, sans erreur, clé gardée dans le réglage (rien n'est réécrit) ; réglage illisible : ordre par défaut.
  // Rubriques principales absentes de la barre : raccourcis sans titre en tête de l'écran Plus (étape plus-raccourcis, manquants()).
  const ORIGINE = ["home", "appareils", "scenes", "animations"];
  const MAX = 4, LS = "onglets", ALIAS = { "cat:light": "cat:eclairage", "cat:outlet": "cat:prises" };
  const cleValide = (k) => typeof k === "string" && k.length <= 200 && (ORIGINE.indexOf(k) >= 0 || k === "equip" || k === "cameras" || k === "pieces" || k === "scenario" || /^(cat|piece):\S/.test(k));
  const sansFin = (l) => { while (l.length && l[l.length - 1] === null) l.pop(); return l; };
  function normaliser(o) { // -> liste de clés ou null (illisible : ordre par défaut)
    if (!o || typeof o !== "object" || o.v !== 1 || !Array.isArray(o.liste)) return null;
    const l = [];
    // V2.4 étape categories-accueil : anciennes catégories Lumières et Prises reprises sous Éclairage et Prises (réécrites au prochain changement)
    o.liste.forEach((k) => {
      if (l.length >= MAX) return;
      if (k === null) { l.push(null); return; } // étape barre-onglets : emplacement vide
      k = ALIAS[k] || k;
      if (cleValide(k) && l.indexOf(k) < 0) l.push(k);
    });
    return sansFin(l);
  }
  function lireReglage() {
    let t = null;
    try { t = window.localStorage.getItem(LS); } catch (e) { return ORIGINE.slice(); }
    if (t === null) return ORIGINE.slice();
    let o = null;
    try { o = JSON.parse(t); } catch (e) { o = null; }
    return normaliser(o) || ORIGINE.slice();
  }
  let reglage = lireReglage();
  const estPlus = (v) => v === "plus" || v === "reglages"; // étape retour-fenetres : sous-écran « Réglages » de l'écran Plus (même conteneur #viewPlus)
  function enregistrer(l) {
    reglage = sansFin(l.slice(0, MAX));
    const defaut = reglage.join("|") === ORIGINE.join("|");
    try { if (defaut) window.localStorage.removeItem(LS); else window.localStorage.setItem(LS, JSON.stringify({ v: 1, liste: reglage })); }
    catch (e) { APP.banner("Réglage des onglets non gardé : stockage de cet appareil indisponible.", "warn"); }
    construire(); majOnglets();
    if (estPlus(APP.view)) rendrePlus();
  }
  // Cibles possibles, d'après le modèle de navigation (menu.js) : {cle: {cle, nom, ic, groupe, aller}}
  // Étape barre-onglets (demande de l'utilisateur) : groupes dans l'ordre de la fenêtre de choix ; rubriques principales d'abord (Caméras : vue « cameras », colonne des caméras de l'accueil
  // seule, home.js et cameras.js ; Pièces : écran « pieces », liste des pièces ; Scénario : écran « scenario », Scènes (ancienne vue Scénarios) et Animations), puis le groupe « Scénario »
  // (ancien « Écrans » : Scènes, Animations), Pièces, Catégories
  const PRINC = "Rubriques principales", GROUPES = [PRINC, "Scénario", "Pièces", "Catégories"];
  const NOTE = { [PRINC]: "Rubrique principale", "Scénario": "Scénario", "Pièces": "Pièce", "Catégories": "Catégorie" };
  function candidats() {
    const c = {}, md = APP.nav.model();
    const pose = (cle, nom, ic, groupe, aller) => { c[cle] = { cle, nom, ic, groupe, aller }; };
    pose("home", "Accueil", IC.home, PRINC, () => APP.mouvement.fermer(() => APP.nav.home()));
    pose("appareils", "Appareils", IC.appareils, PRINC, () => APP.nav.vue("appareils"));
    pose("cameras", "Caméras", IC.cameras, PRINC, () => APP.nav.vue("cameras"));
    pose("pieces", "Pièces", IC.pieces, PRINC, () => APP.nav.vue("pieces"));
    pose("scenario", "Scénario", IC.scenes, PRINC, () => APP.nav.vue("scenario")); // correction de l'utilisateur : Scènes et Animations font partie de « Scénario »
    pose("scenes", "Scènes", IC.scenes, "Scénario", () => APP.nav.scenes());
    pose("animations", "Animations", IC.animations, "Scénario", () => APP.nav.vue("animations"));
    pose("automatisations", "Automatisations", IC.automatisations, "Scénario", () => APP.nav.vue("automatisations")); // étape auto-ecran
    // V2.4 étape categories-accueil : « equip » = Tous les appareils (vue Équipements, filtre Tous) ; catégories d'équipements ouvertes dans la vue Équipements
    pose("equip", "Tous", IC.equip, "Catégories", () => APP.nav.cat("tous"));
    md.ext.forEach((x) => pose("cat:" + x.key, x.label, IC.cat, "Catégories", () => APP.nav.vue(x.key)));
    md.cats.forEach((x) => pose("cat:" + x.key, x.label, APP.iconesCategories[x.key] || IC.cat, "Catégories", () => APP.nav.cat(x.key)));
    md.rooms.forEach((x) => pose("piece:" + x.key, x.label, IC.piece, "Pièces", () => APP.nav.list(x.key, null)));
    return c;
  }
  // Onglet actif d'après la vue : pièce ou catégorie épinglée d'abord ; sinon une pièce ouverte reste sous « Accueil », une vue à plat ou une catégorie sous « Appareils »
  function actif() {
    const v = APP.view || "home";
    if (v === "lights") {
      if (APP.room !== "all" && !APP.cat && boutons["piece:" + APP.room]) return "piece:" + APP.room;
      if (APP.room === "all" && APP.cat && boutons["cat:" + APP.cat]) return "cat:" + APP.cat;
      if (APP.room !== "all") return boutons.pieces && !boutons.home ? "pieces" : "home"; // étape barre-onglets : sous « Pièces » si Accueil n'est pas dans la barre
      return "appareils";
    }
    if (v === "equip") { // V2.4 étape categories-accueil : catégorie épinglée d'abord, puis Tous les appareils
      const f = APP.equipements && APP.equipements.filtre ? APP.equipements.filtre() : "tous";
      if (boutons[f]) return f;
      return f === "tous" && boutons.equip ? "equip" : "appareils";
    }
    if (boutons["cat:" + v]) return "cat:" + v;
    if (v === "reglages") return "plus";
    if ((v === "scenes" || v === "animations" || v === "automatisations") && !boutons[v] && boutons.scenario) return "scenario"; // sous « Scénario » quand la vue n'a pas son onglet
    if (v === "automatisations" && !boutons[v]) return "plus"; // étape auto-ecran : ouverte depuis le raccourci « Scénario » de l'écran Plus
    if (v === "home" || v === "scenes" || v === "animations" || v === "automatisations" || v === "plus" || v === "cameras" || v === "pieces" || v === "scenario") return v;
    return "appareils";
  }
  const nav = $("onglets"), boutons = {};
  function bouton(cle, nom, ic, aller) {
    const b = el("button", "onglet", "");
    b.innerHTML = SVG + ic + "</svg>";
    b.appendChild(el("span", "", nom));
    b.setAttribute("aria-label", nom);
    b.setAttribute("data-onglet", cle);
    b.onclick = () => APP.quitterEcran(() => { if (APP.fermerDessus) APP.fermerDessus(true); aller(); });
    return b;
  }
  const plusB = bouton("plus", "Plus", IC.plus, () => APP.nav.vue("plus"));
  plusB.id = "ongletPlus"; // point de mise à jour disponible (maj.js, .mj-point) : bouton jamais refait
  boutons.plus = plusB; nav.appendChild(plusB);
  let sig = null, affiches = [];
  // Onglets refaits seulement quand leur liste ou leurs noms changent (pièces lues, réglage changé) : Plus et Tout OFF ne bougent jamais
  function construire() {
    const c = candidats(), vis = reglage.filter((k) => k && c[k]).map((k) => c[k]);
    const s = vis.map((o) => o.cle + "\u0001" + o.nom).join("\u0002");
    affiches = vis.map((o) => o.cle);
    if (s === sig) return;
    sig = s;
    Object.keys(boutons).forEach((k) => { if (k !== "plus") { nav.removeChild(boutons[k]); delete boutons[k]; } });
    vis.forEach((o) => { const b = bouton(o.cle, o.nom, o.ic, o.aller); boutons[o.cle] = b; nav.insertBefore(b, plusB); });
  }
  construire();
  // Paysage : Tout OFF en bas du rail (l'en-tête est masqué) ; même action que le bouton de l'en-tête
  const off = el("button", "onglet tf-off b-warn", "");
  off.id = "alloffRail"; off.textContent = "Tout OFF";
  off.onclick = () => $("alloff").click();
  nav.appendChild(off);
  // Étape barre-laterale (demande du 01/01/2027) : en paysage, bouton en haut du rail qui masque ou affiche les onglets ; rail réduit (tel.css, classe rail-replie de <html>) à ce bouton et à l'état des hubs, dans la bande de l'encoche s'il y en a une, sinon 32 px ; Tout OFF et Plein écran reviennent avec les onglets (demande du 01/01/2027) ; réglage propre à cet appareil (localStorage « rail » : replie ; absent : onglets affichés) ; sans effet en portrait (bouton masqué)
  const LS_RAIL = "rail", racine = document.documentElement, replier = el("button", "tf-replier", "");
  replier.id = "railBtn"; replier.type = "button"; replier.setAttribute("aria-controls", "onglets");
  function poserRail(oui) {
    racine.classList.toggle("rail-replie", oui);
    replier.innerHTML = SVG + (oui ? '<path d="M9 5l7 7-7 7"/>' : '<path d="M15 5l-7 7 7 7"/>') + "</svg>";
    replier.setAttribute("aria-expanded", String(!oui));
    replier.title = oui ? "Afficher les onglets" : "Masquer les onglets"; replier.setAttribute("aria-label", "Onglets");
  }
  let replie = false;
  try { replie = localStorage.getItem(LS_RAIL) === "replie"; } catch (e) { /* stockage indisponible : onglets affichés */ }
  poserRail(replie);
  replier.onclick = () => {
    replie = !replie; poserRail(replie);
    try { if (replie) localStorage.setItem(LS_RAIL, "replie"); else localStorage.removeItem(LS_RAIL); } catch (e) { /* choix tenu jusqu'au rechargement */ }
    window.dispatchEvent(new Event("resize")); // largeur du contenu changée : mêmes calculs qu'à une rotation (aperçu de pièce, vignette des caméras, alarmes)
    APP.render(); // vue refaite aussitôt à sa nouvelle largeur : la pièce en 3D s'agrandit (mesurer de plan.js)
  };
  nav.insertBefore(replier, nav.firstChild);
  // Étape plein-ecran (demande du 19/12) : « Plein écran » hors de l'APK (déjà en plein écran), à côté de Tout OFF : en paysage, texte au-dessus de Tout OFF
  // dans le rail ; en portrait, icône seule à gauche de Tout OFF dans l'en-tête (même bouton déplacé, comme #status ; action : #fsBtn d'index.html)
  const FS_ON = '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/>', FS_OFF = '<path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/>';
  const fs = (APP.apk && APP.apk.present) ? null : el("button", "hbtn tf-fs", "");
  if (fs) {
    fs.id = "fsTel"; fs.type = "button";
    const peindreFs = () => {
      const on = !!(document.fullscreenElement || document.webkitFullscreenElement);
      fs.innerHTML = SVG + (on ? FS_OFF : FS_ON) + "</svg>";
      fs.setAttribute("aria-label", on ? "Quitter le plein écran" : "Plein écran"); fs.title = fs.getAttribute("aria-label");
    };
    fs.onclick = () => $("fsBtn").click();
    document.addEventListener("fullscreenchange", peindreFs); document.addEventListener("webkitfullscreenchange", peindreFs);
    peindreFs();
  }
  // V2.3 étape onglets-tablette : en paysage, l'en-tête est masqué ; l'état des hubs (#status : Connecté, Hors ligne ; appui : fenêtre Hubs) monte en haut du rail,
  // en portrait il revient dans l'en-tête, à sa place d'origine (même élément : texte, classe et appui de app.js et hubs.js gardés)
  const statut = $("status"), place = statut.nextSibling, mqPays = window.matchMedia("(orientation: landscape)");
  function placerStatut() {
    if (mqPays.matches) { if (statut.parentNode !== nav) nav.insertBefore(statut, replier.nextSibling); }
    else if (statut.parentNode === nav) place.parentNode.insertBefore(statut, place);
    if (fs) { if (mqPays.matches) nav.insertBefore(fs, off); else $("alloff").parentNode.insertBefore(fs, $("alloff")); } // étape plein-ecran
  }
  if (mqPays.addEventListener) mqPays.addEventListener("change", placerStatut); else mqPays.addListener(placerStatut);
  placerStatut();
  // Étape mouvement : écart entre l'onglet quitté et le nouveau (tel.css : le repère glisse) et sens d'arrivée de la vue (base.css, mv-vue), dans le sens de la barre
  let repere = null;
  function glisser(a) {
    const v = boutons[repere], n = boutons[a], h = document.documentElement.style;
    repere = a;
    const dx = v && n ? v.offsetLeft - n.offsetLeft : 0, dy = v && n ? v.offsetTop - n.offsetTop : 0;
    if (n) { n.style.setProperty("--tf-dx", dx + "px"); n.style.setProperty("--tf-dy", dy + "px"); }
    h.setProperty("--mv-x", -Math.sign(dx) * 18 + "px"); h.setProperty("--mv-y", (dy ? -Math.sign(dy) * 18 : dx ? 0 : 10) + "px");
  }
  function majOnglets(vue) {
    const a = actif();
    if (a !== repere || vue === true) glisser(a); // même onglet : la vue arrive d'en bas
    Object.keys(boutons).forEach((k) => { if (k === a) boutons[k].setAttribute("aria-current", "page"); else boutons[k].removeAttribute("aria-current"); });
  }

  // Écran « Appareils » : tous les appareils, puis les catégories (d'équipements et à vue propre : électroménager, familles SmartThings)
  // neuf (étape tuiles-regles) : bulle jaune après le nom, rubrique qui contient des appareils « Nouveau »
  const ligne = (texte, nb, fn, cls, neuf) => {
    const b = el("button", "tf-ligne" + (cls ? " " + cls : ""), ""), nom = el("span", "tf-nom", texte);
    if (neuf) { const x = el("span", "eq-nouv tf-nouv", ""); x.setAttribute("role", "img"); x.setAttribute("aria-label", "Contient des nouveaux"); nom.appendChild(x); }
    b.appendChild(nom);
    if (nb !== null && nb !== undefined) b.appendChild(el("span", "tf-nb", String(nb)));
    b.onclick = fn; return b;
  };
  // Étape plus-icones : ligne avec son icône avant le nom (écran Plus : Réglages, raccourcis, Gestion ; écran Pièces) ; ic : chemins de IC, ou dessin <svg> entier
  const avecIcone = (b, ic) => { b.classList.add("tf-avecic"); b.insertBefore(icone(ic), b.firstChild); return b; };
  // Règle « Ordre alphabétique » (.claude/rules/telephone.md) : tri du français, majuscules et accents ignorés (« Éclairage » à E, « À propos » à A)
  const nomLigne = (x) => x.querySelector(".tf-nom").textContent;
  const parNom = (L) => L.sort((a, b) => nomLigne(a).localeCompare(nomLigne(b), "fr", { sensitivity: "base" }));
  // Étape appareils-ordre (demande du 23/12) : deux exceptions, « Tous les appareils » en première ligne et « Autres » (clé autres) en dernière catégorie ; Absents et Nouveaux, puis les catégories (toutes ensemble), triés
  function rendreAppareils() {
    const box = $("viewAppareils"), md = APP.nav.model();
    box.replaceChildren();
    const l = el("div", "tf-liste");
    l.appendChild(ligne("Tous les appareils", md.total, () => APP.nav.cat("tous"), "", md.nouveaux > 0));
    // Étape tuiles-regles (demande du 05/12) : rubrique « Nouveaux », tant qu'il y a des appareils « Nouveau »
    const suivi = [], cats = [], fin = [];
    if (md.nouveaux) suivi.push(ligne("Nouveaux", md.nouveaux, () => APP.nav.cat("nouveaux"), "tf-nouveaux", true));
    if (md.absents) suivi.push(ligne("Absents", md.absents, () => APP.nav.cat("absents"), "tf-absents")); // tant qu'un appareil est absent du hub
    parNom(suivi).forEach((x) => l.appendChild(x));
    if (md.cats.length || md.ext.length) l.appendChild(el("div", "tf-sec", "Catégories"));
    md.cats.forEach((c) => (c.key === "autres" ? fin : cats).push(ligne(c.label, c.count, () => APP.nav.cat(c.key), "", c.nouveaux > 0)));
    md.ext.forEach((c) => cats.push(ligne(c.label, c.count, () => APP.nav.vue(c.key))));
    parNom(cats).concat(fin).forEach((x) => l.appendChild(x));
    // Étape ajout-socle : « + Ajouter un appareil » (Admin), écran de ajout.js, comme « + Nouvelle pièce » de l'écran Pièces
    if (APP.admin() && APP.ajout) { const n = ligne("+ Ajouter un appareil", null, () => APP.ajout.ouvrir(), "tf-piece-nouv tf-ajout adm"); n.id = "tfAjout"; l.appendChild(n); }
    box.appendChild(l);
  }
  // Étape barre-onglets : écran « Pièces » (rubrique principale, même conteneur #viewAppareils) : chaque pièce et son nombre d'appareils ; toucher : la pièce
  const estApp = (v) => v === "appareils" || v === "pieces" || v === "scenario";
  function rendrePieces() {
    const box = $("viewAppareils"), md = APP.nav.model();
    box.replaceChildren();
    const l = el("div", "tf-liste");
    l.appendChild(el("div", "tf-sec", "Pièces"));
    // Étape plus-ecrans (un seul écran « Pièces », plus de fenêtre « Pièces » à part) : crayon de chaque pièce (Admin, adm) -> fenêtre « Pièces » sur cette pièce (APP.homeEdite)
    // Étape pieces-ordre (demande du 23/12) : pièces par ordre alphabétique, « Autres » (clé none : appareils sans pièce) en dernier
    // Étape pieces-icones (demande du 29/12) : icône de chaque pièce, celle que change son crayon (perdue avec la fenêtre « Pièces » de l'écran Plus, étape plus-ecrans)
    const rang = (x) => (x.key === "none" ? 1 : 0);
    md.rooms.slice().sort((a, b) => rang(a) - rang(b) || a.label.localeCompare(b.label, "fr", { sensitivity: "base" })).forEach((x) => {
      const li = avecIcone(ligne(x.label + (x.hub ? " (" + x.hub + ")" : ""), x.panne ? "Injoignable" : x.count, () => (x.panne ? APP.banner(x.label + " : " + x.panne, "warn") : APP.nav.list(x.key, null)), "tf-piece" + (x.panne ? " tf-panne" : "")), APP.piecesChoix ? APP.piecesChoix.icone(x.key, 24) : IC.piece);
      if (x.key === "none" || !APP.homeEdite) { l.appendChild(li); return; }
      const r = el("div", "tf-prang"), ed = el("button", "tf-pmod adm", "");
      ed.innerHTML = CRAYON; ed.setAttribute("aria-label", "Modifier la pièce " + x.label); ed.title = "Modifier"; ed.setAttribute("data-piece", x.key);
      ed.onclick = () => APP.homeEdite(x.key);
      r.appendChild(li); r.appendChild(ed); l.appendChild(r);
    });
    if (!md.rooms.length) l.appendChild(el("div", "tf-aide", "Aucune pièce pour l'instant."));
    // Correction compte-pieces (demande du 07/12) : création d'une pièce depuis cet écran (Admin : adm, fenêtre « Nouvelle pièce » de pieces.js)
    if (APP.admin() && APP.pieces) { const n = ligne("+ Nouvelle pièce", null, () => APP.pieces.ouvrir(), "tf-piece-nouv adm"); n.id = "tfPieceNouvelle"; l.appendChild(n); }
    box.appendChild(l);
  }
  // Écran « Scénario » (rubrique principale, même conteneur) : Scènes et Animations
  function rendreScenario() {
    const box = $("viewAppareils"), l = el("div", "tf-liste");
    box.replaceChildren();
    l.appendChild(el("div", "tf-sec", "Scénario"));
    // Étape plus-reglages (demande du 21/12) : sous-menus par ordre alphabétique
    l.appendChild(ligne("Animations", null, () => APP.nav.vue("animations"), "tf-scenario"));
    l.appendChild(ligne("Automatisations", null, () => APP.nav.vue("automatisations"), "tf-scenario")); // étape auto-ecran
    l.appendChild(ligne("Scènes", null, () => APP.nav.scenes(), "tf-scenario"));
    box.appendChild(l);
  }

  // Écran « Plus » : gestion et réglages (contenu de l'ancien menu « ⋯ », plus les fenêtres de gestion ; seul accès des deux versions depuis la V2.3 étape onglets-tablette)
  // Étape retour-fenetres (demande de l'utilisateur) : réglages de l'application et du serveur regroupés dans le sous-écran « Réglages » (vue reglages, rendue dans
  // #viewPlus) : À propos (APK ; étape plus-reglages : ancien « Réglages de l'application »), Changer de serveur (APK, appareil Usage ; Admin : dans Serveur), Serveur (V2.4, Admin), Mises à jour, Appareils visibles (V2.5, Admin), Clients autorisés (étape plus-reglages : ancien « Appareils autorisés »), Compte SmartThings, Simulateur (Météo : Plus › Gestion depuis l'étape meteo-gestion), Guide (étape guide-socle), Signaler un problème ; « ← Plus » en haut (écran précédent, comme le Retour d'Android).
  // Étape plus-reglages (demande du 21/12) : lignes par ordre alphabétique (tri du français, majuscules et accents ignorés : « À propos » en tête)
  function lignesReglages(adm) {
    const L = [];
    if (APP.apk && APP.apk.present) L.push(ligne("À propos", null, () => APP.apk.reglages(), "tf-apk")); // V1.9 : APK seulement (réglages de l'application, caractéristiques en tête)
    // Étapes changer-serveur et changer-dans-serveur (demande du 30/12) : APK ; dans l'écran « Serveur » (serveur.js), ici seulement pour un appareil Usage, qui n'a pas cet écran
    if (APP.apk && APP.apk.present && !(adm && APP.serveur)) L.push(ligne("Changer de serveur", null, () => APP.apk.changer(false), "tf-changer"));
    if (adm && APP.serveur) L.push(ligne("Serveur", null, () => APP.serveur.ouvrir(), "tf-serveur")); // V2.4 étape serveur-etat : état, redémarrage, raccourcis (Admin)
    // V2.3 révision 3 (maj-unique) : « Mises à jour », serveur et application au même endroit ; appareil Usage : dans l'APK seulement (son application), serveur en lecture
    if (APP.maj && (adm || (APP.apk && APP.apk.present))) L.push(ligne("Mises à jour", APP.maj.dispo() ? "●" : null, () => APP.maj.ouvrir(), "tf-maj"));
    if (adm && APP.appareilsVisibles) L.push(ligne("Appareils visibles", null, () => APP.appareilsVisibles.ouvrir(), "tf-visibles")); // V2.5 étape appareils-visibles : appareils des hubs affichés (Admin)
    if (APP.clients) L.push(ligne("Clients autorisés", null, () => APP.clients.ouvrir()));
    if (adm && APP.stCompte) L.push(ligne("Compte SmartThings", null, () => APP.stCompte.ouvrir()));
    if (adm && APP.simulateur) L.push(ligne("Simulateur", null, () => APP.simulateur.ouvrir(), "tf-simu")); // V2.3 : source simulée
    if (APP.guide) L.push(ligne("Guide", null, () => APP.guide.ecran(), "tf-guide")); // étape guide-socle : guide de l'application, recherche, tout rôle
    if (APP.notifications && APP.apk.notif.capable) L.push(ligne("Notifications", null, () => APP.notifications.ouvrir(), "tf-notif")); // étape notifications : APK qui sait le faire, réglage propre à cet appareil, tout rôle
    if (APP.signaler) L.push(ligne("Signaler un problème", null, () => APP.signaler.ouvrir(), "tf-signaler")); // étape signaler : bug ou évolution par mail, tout rôle
    return parNom(L);
  }
  function rendreReglages(box) {
    const l = el("div", "tf-liste"), t = el("div", "tf-tete");
    t.appendChild(APP.fleche(() => { if (!APP.vuePrecedente || !APP.vuePrecedente()) APP.nav.vue("plus"); }, "tf-retour"));
    t.appendChild(el("div", "hb-titre", "Réglages"));
    l.appendChild(t);
    lignesReglages(APP.admin()).forEach((x) => l.appendChild(x));
    box.appendChild(l);
  }
  // Étape plus-raccourcis (demande de l'utilisateur) : rubriques principales sans onglet, dans l'ordre Accueil, Pièces, Appareils, Scénario, Caméras ; Scénario présent si son onglet
  // l'est ou si Scènes et Animations ont chacune le leur ; Caméras seulement quand elle est le seul accès aux caméras (Accueil absent de la barre ou caméras masquées de l'accueil)
  function manquants() {
    const a = (k) => affiches.indexOf(k) >= 0, vh = $("viewHome");
    const l = ["home", "pieces", "appareils"].filter((k) => !a(k));
    if (!a("scenario") && !(a("scenes") && a("animations") && a("automatisations"))) l.push("scenario"); // étape auto-ecran : Automatisations aussi sous « Scénario »
    if (!a("cameras") && (!a("home") || (vh && vh.classList.contains("hcam-masq")))) l.push("cameras");
    return l;
  }
  function rendrePlus() {
    const box = $("viewPlus");
    box.replaceChildren();
    if (APP.view === "reglages") { rendreReglages(box); return; }
    // Étape audit-fin (demande du 30/12) : deux colonnes sur tablette en paysage (.tf-deux) ; ailleurs, une seule liste dans le même ordre
    const deux = el("div", "tf-liste tf-deux"), g = el("div", "tf-col"), d = el("div", "tf-col"), adm = APP.admin(); let l = g; // V2.3 étape droits : appareil Usage, gestion et réglages communs masqués (Clients autorisés en lecture seule)
    // Étape plus-reglages (demande du 21/12) : « Réglages » (sous-écran) en première ligne, hors rubrique, avec son icône ; point de mise à jour repris de sa ligne « Mises à jour »
    const lr = lignesReglages(adm);
    if (lr.length || manquants().length) l.appendChild(el("div", "tf-sec tf-sec-deux", "Maison")); // titre des deux colonnes seulement
    if (lr.length) {
      const b = ligne("Réglages", lr.some((x) => x.classList.contains("tf-maj") && /●/.test(x.textContent)) ? "●" : null, () => APP.nav.vue("reglages"), "tf-reglages");
      l.appendChild(avecIcone(b, IC.reglages));
    }
    // Étape plus-raccourcis (demande de l'utilisateur) : en tête, sans titre, les rubriques principales absentes de la barre (manquants())
    const c = candidats();
    manquants().forEach((k) => l.appendChild(avecIcone(ligne(c[k].nom, null, c[k].aller, "tf-racc"), c[k].ic))); // icône de l'onglet
    if (adm) l.appendChild(el("div", "tf-sec", "Gestion"));
    // Étape plus-ecrans : plus de ligne « Pièces » ici (doublon) : un seul écran Pièces (onglet, ou raccourci en tête de cet écran), crayon de chaque pièce = fenêtre « Pièces »
    // Étape plus-ordre (demande du 18/12) : lignes de chaque rubrique (Gestion, Écran) par ordre alphabétique ; étape plus-icones (demande du 28/12) : une icône à chaque ligne de Gestion
    const gestion = (nom, ic, fn, cls) => l.appendChild(avecIcone(ligne(nom, null, fn, cls), ic));
    if (adm && APP.ajout) gestion("Ajouter un appareil", IC.ajout, () => APP.ajout.ouvrir(), "tf-ajout-plus"); // étape ajout-socle
    if (adm && APP.camerasOpen) gestion("Caméras", IC.cameras, () => APP.camerasOpen());
    if (adm && APP.hubs) gestion("Hubs", IC.hubs, () => APP.hubs.ouvrir());
    if (adm && APP.meteo) gestion("Météo", IC.meteo, () => APP.meteo.reglages(), "tf-meteo"); // étape meteo-gestion (demande du 18/12 : sortie de Réglages) : sources, villes et favoris (Admin)
    if (adm && APP.transports) gestion("Transports", IC.transports, () => APP.transports.reglages(), "tf-transports"); // étape transports-widget : réseaux et arrêts suivis (Admin)
    l = d;
    l.appendChild(el("div", "tf-sec", "Écran"));
    // Étape barre-etat (demande du 22/12) : heure, réseau et batterie d'Android en portrait ; APK qui sait le faire seulement, réglage propre à cet appareil, tout rôle
    if (APP.apk && APP.apk.barre && APP.apk.barre.capable) {
      const b = ligne("Barre d'état (portrait)", null, () => { APP.apk.barre.regler(!APP.apk.barre.affichee()); peindre(); }, "tf-barre"), it = el("span", "tl-inter", "");
      it.innerHTML = '<span class="tl-bille"></span>'; it.setAttribute("aria-hidden", "true"); b.appendChild(it);
      b.setAttribute("role", "switch"); b.setAttribute("aria-label", "Barre d'état d'Android en portrait");
      const peindre = () => { const on = APP.apk.barre.affichee(); it.classList.toggle("on", on); b.setAttribute("aria-checked", on ? "true" : "false"); };
      peindre(); l.appendChild(b);
    }
    l.appendChild(ligne("Barre d'onglets", null, ouvrirReglage, "tf-onglets")); // V2.3 étape onglets : réglage propre à cet appareil, tout rôle (étape barre-onglets : nom « Barre d'onglets »)
    if (adm && APP.accueilOrg) l.appendChild(ligne("Organiser l'accueil", null, () => APP.accueilOrg.ouvrir(), "tf-org")); // V1.9 révision 3
    // Étape plus-ordre : plus de ligne « Actualiser » (ni d'heure de la dernière lecture) : tirer la page vers le bas (tirer.js)
    // Étape plein-ecran : « Plein écran » quitte l'écran Plus pour un bouton à côté de Tout OFF (#fsTel)
    l.appendChild(el("div", "tf-sec", "Affichage"));
    const aff = el("div", "tf-aff");
    APP.affichage.boutons(aff, "tf-affb");
    l.appendChild(aff);
    l.appendChild(el("div", "tf-aide", "Automatique : smartphone si le plus petit côté de l'écran fait moins de 600 px. Le choix est pris en compte aussitôt (page rechargée) et gardé sur cet appareil."));
    if (APP.guide) { const b = el("button", "b-small gd-lien tf-affaide", "En savoir plus ›"); b.onclick = () => APP.guide.ouvrir("affichage"); l.appendChild(b); }
    l.appendChild(el("div", "tf-sec", "Thème")); // V2.2 étape 6 ; étape 10 : choix et personnalisation dans la fenêtre « Thèmes »
    l.appendChild(ligne("Thème", APP.theme.nom(), () => APP.themes.ouvrir(), "tf-theme"));
    deux.appendChild(g); deux.appendChild(d); box.appendChild(deux);
  }

  // Écran « Barre d'onglets » (étape barre-onglets, demande de l'utilisateur ; étape plus-ecrans : écran, flèche en tête ; APP.stCompte.fenetre, cadre unique APP.cadre,
  // repères sc- ; Retour et Échap le ferment) ; les MAX emplacements seulement, dans l'ordre de la barre : rempli (icône, nom, crayon = Modifier, corbeille = Retirer :
  // l'emplacement reste vide à sa place) ou vide (pointillés, « + » = Ajouter) ; Par défaut. Ajouter et Modifier ouvrent par-dessus la fenêtre de choix (ouvrirChoix) :
  // rubriques principales, puis Scénario, Pièces et Catégories (GROUPES) ; une cible déjà dans un autre emplacement y est grisée. Chaque changement s'applique aussitôt.
  let fen = null, choix = null;
  const SV = (d) => '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>";
  const CRAYON = SV('<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>');
  const CORBEILLE = SV('<path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/>');
  const AJOUT = SV('<path d="M12 5v14M5 12h14"/>');
  function icone(ic) { const s = el("span", "tf-slot-ic", ""); s.setAttribute("aria-hidden", "true"); s.innerHTML = /^<svg/.test(ic) ? ic : SVG + ic + "</svg>"; return s; }
  function petit(html, titre, cle, cls, fn) {
    const b = el("button", "tf-slot-b " + cls, "");
    b.innerHTML = html; b.setAttribute("aria-label", titre); b.setAttribute("data-cle", cle); b.onclick = fn;
    return b;
  }
  function poser(i, cle) { // emplacement i (0 à MAX-1) : cible cle, ou null (vidé)
    const l = reglage.slice();
    while (l.length < MAX) l.push(null);
    l[i] = cle;
    enregistrer(l);
  }
  function remplir() {
    if (!fen) return;
    const corps = fen.corps, haut = corps.scrollTop, ae = document.activeElement, fc = ae && corps.contains(ae) ? ae.getAttribute("data-cle") : null;
    const c = candidats(), g = el("div", "tf-slots");
    corps.innerHTML = "";
    corps.appendChild(el("p", "horg-aidel", MAX + " emplacements, puis « Plus », toujours en dernier ; Tout OFF reste toujours là. Crayon : changer l'onglet ; corbeille : le retirer ; « + » : en ajouter un. Une rubrique principale (Accueil, Pièces, Appareils, Scénario) sans onglet se retrouve en tête de l'écran Plus. Réglage propre à cet appareil."));
    for (let i = 0; i < MAX; i++) {
      const k = reglage[i] || null, n = i + 1;
      if (!k) {
        const v = el("button", "tf-slot tf-slot-vide", "");
        v.innerHTML = AJOUT; v.appendChild(el("span", "", "Ajouter"));
        v.setAttribute("aria-label", "Ajouter un onglet (emplacement " + n + ")"); v.setAttribute("data-cle", "a-" + i);
        v.onclick = () => ouvrirChoix(i);
        g.appendChild(v);
        continue;
      }
      const o = c[k], nom = o ? o.nom : (k.indexOf("piece:") === 0 ? "Pièce" : "Catégorie"), s = el("div", "tf-slot"), t = el("div", "tf-slot-nom");
      s.setAttribute("data-onglet", k);
      s.appendChild(icone(o ? o.ic : k.indexOf("piece:") === 0 ? IC.piece : IC.cat));
      t.appendChild(el("span", "", nom));
      t.appendChild(el("span", "horg-lnote", o ? NOTE[o.groupe] : "absente pour l'instant : pas d'onglet"));
      s.appendChild(t);
      s.appendChild(petit(CRAYON, "Modifier l'onglet " + n + " : " + nom, "m-" + i, "tf-slot-mod", () => ouvrirChoix(i)));
      s.appendChild(petit(CORBEILLE, "Retirer l'onglet " + n + " : " + nom, "r-" + i, "tf-slot-ret", () => { poser(i, null); remplir(); }));
      g.appendChild(s);
    }
    corps.appendChild(g);
    const d = el("button", "b-small tf-ong-defaut", "Par défaut");
    d.setAttribute("data-cle", "defaut");
    d.disabled = reglage.join("|") === ORIGINE.join("|");
    d.onclick = () => { enregistrer(ORIGINE.slice()); remplir(); };
    corps.appendChild(d);
    corps.scrollTop = haut;
    if (fc) { const e = corps.querySelector('[data-cle="' + (window.CSS && CSS.escape ? CSS.escape(fc) : fc) + '"]'); if (e && !e.disabled) e.focus(); }
  }
  // Fenêtre de choix d'un emplacement (par-dessus l'écran « Barre d'onglets ») ; fermée par le choix, « × », Retour ou Échap ; le focus revient sur l'emplacement
  function ouvrirChoix(i) {
    if (choix || !APP.stCompte || !APP.stCompte.fenetre) return;
    const k = reglage[i] || null, c = candidats();
    choix = APP.stCompte.fenetre(k ? "Modifier l'onglet " + (i + 1) : "Ajouter un onglet", () => {
      choix = null;
      const r = fen && (fen.corps.querySelector('[data-cle="m-' + i + '"]') || fen.corps.querySelector('[data-cle="a-' + i + '"]'));
      if (r) r.focus();
    });
    choix.corps.classList.add("tf-choix-fen");
    GROUPES.forEach((gr) => {
      const l = Object.keys(c).map((x) => c[x]).filter((o) => o.groupe === gr);
      if (!l.length) return;
      choix.corps.appendChild(el("div", "sc-sec", gr));
      const grille = el("div", "tf-choix");
      l.forEach((o) => {
        const j = reglage.indexOf(o.cle), b = el("button", "tf-choix-b" + (j === i ? " sel" : ""), "");
        b.appendChild(icone(o.ic));
        b.appendChild(el("span", "tf-nom", o.nom));
        if (j >= 0) b.appendChild(el("span", "tf-nb", j === i ? "actuel" : "onglet " + (j + 1)));
        b.disabled = j >= 0 && j !== i;
        b.setAttribute("data-cle", "c-" + o.cle);
        b.setAttribute("aria-label", o.nom + (j === i ? " (onglet actuel)" : j >= 0 ? " (déjà à l'onglet " + (j + 1) + ")" : ""));
        b.onclick = () => { const f = choix; if (j !== i) { poser(i, o.cle); remplir(); } f.fermer(); };
        grille.appendChild(b);
      });
      choix.corps.appendChild(grille);
    });
  }
  function ouvrirReglage() {
    if (fen || !APP.stCompte || !APP.stCompte.fenetre) return;
    fen = APP.stCompte.fenetre("Barre d'onglets", () => { fen = null; const r = document.querySelector("#viewPlus .tf-onglets"); if (r) r.focus(); }, false, { nom: "Plus", vue: "plus" }); // étape plus-ecrans : écran
    APP.guide.poser(fen.corps, "onglets");
    fen.corps.classList.add("horg-fen");
    remplir();
  }
  APP.onglets = { ouvrir: ouvrirReglage, liste: () => reglage.slice(), affiches: () => affiches.slice(), normaliser };

  // Feuille de réglages (V1.6, étape 4 ; V2.4 étape piece-plan) : le panneau des commandes (#panel, panel.js) suit la sélection (ouvert dès qu'une forme est choisie,
  // classe q-ouvert de #viewLights) ; en portrait, il monte du bas sous le plan, poignée en tête : un appui ou un glisser vers le bas la ferme en quittant la sélection
  // (Retour et Échap de même, APP.modesDessus de panel.js) ; un geste commencé sur une commande (APP.surCommande de panel.js) ne la ferme jamais ; en paysage, colonne de droite.
  const panel = $("panel"), poignee = el("button", "tf-poignee", "");
  function fermerFeuille() { if (APP.view === "lights" && APP.selVider && (APP.selIds().length || APP.selEqIds().length)) { APP.selVider(); APP.render(); } }
  function ouvrirFeuille() { /* ouverte par la sélection elle-même */ }
  if (APP.tel) { // smartphone seulement : la tablette n'a pas de poignée (croix de l'en-tête du panneau)
    poignee.setAttribute("aria-label", "Fermer les réglages"); poignee.type = "button";
    poignee.onclick = fermerFeuille;
    let y0 = null;
    panel.addEventListener("touchstart", (e) => { y0 = panel.scrollTop <= 0 && e.touches.length === 1 && !(APP.surCommande && APP.surCommande(e.target)) ? e.touches[0].clientY : null; }, { passive: true });
    panel.addEventListener("touchend", (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 80) fermerFeuille(); y0 = null; }, { passive: true });
    panel.insertBefore(poignee, panel.firstChild);
    APP.telFeuille = { ouvrir: ouvrirFeuille };
  }

  // Crochet de vue (ordre 5, avant les autres vues) : feuille fermée et sélection quittée d'abord, puis vues Appareils et Plus, onglet actif
  APP.surVue(function (name) {
    if (name !== "lights") APP.telSel = false;
    $("viewAppareils").className = "view tf-vue" + (estApp(name) ? "" : " hidden");
    if (name === "pieces") rendrePieces();
    if (name === "scenario") rendreScenario();
    $("viewPlus").className = "view tf-vue" + (estPlus(name) ? "" : " hidden");
    if (estPlus(name)) rendrePlus();
    majOnglets(true);
  }, 5);
  APP.onRender(function () {
    construire(); // pièces et catégories lues : onglets épinglés posés, ou retirés quand leur cible manque
    if (fen) remplir();
    if (APP.view === "appareils") { rendreAppareils(); $("where").textContent = "Appareils"; }
    else if (APP.view === "pieces") { rendrePieces(); $("where").textContent = "Pièces"; } // étape barre-onglets
    else if (APP.view === "scenario") { rendreScenario(); $("where").textContent = "Scénario"; }
    else if (APP.view === "cameras") $("where").textContent = "Caméras";
    else if (estPlus(APP.view)) { $("where").textContent = APP.view === "reglages" ? "Réglages" : "Plus"; }
    majOnglets();
  }, 25);
  APP.surRole(function () { if (estPlus(APP.view)) rendrePlus(); }, 25); // V2.3 étape droits : rôle lu ou changé, écran Plus refait
  majOnglets();
  // Étape plus-reglages : page ouverte sur « /#reglages » (retour depuis « À propos » de l'APK : flèche ou Retour d'Android) : sous-écran « Réglages »
  // par-dessus l'écran Plus (sa flèche y ramène) ; l'adresse perd aussitôt son « #reglages » (une page rechargée revient à l'accueil)
  if (location.hash === "#reglages") {
    try { history.replaceState(history.state, "", location.pathname + location.search); } catch (e) { /* adresse gardée : sans effet sur l'écran */ }
    const ouvrirReglages = () => { APP.nav.vue("plus"); APP.nav.vue("reglages"); };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ouvrirReglages); else setTimeout(ouvrirReglages, 0);
  }
})();
// FIN
