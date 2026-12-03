// @zone telephone | Barre d'onglets commune aux deux versions (V1.6 smartphone ; tablette depuis la V2.3 étape onglets-tablette, à la place du menu latéral et du menu « ⋯ ») : #onglets (portrait : en bas ; paysage : rail à gauche avec l'état des hubs #status en haut et Tout OFF en bas), écran « Appareils » (#viewAppareils : Tous les appareils et catégories), onglets personnalisables (V2.3 étape onglets : réglage propre à cet appareil, localStorage « onglets », fenêtre « Onglets » de l'écran Plus ; 4 onglets au plus puis Plus ; pièce ou catégorie épinglée ; APP.onglets {ouvrir, liste, affiches, normaliser}), écran « Plus » (#viewPlus : Raccourcis (onglets d'origine retirés), Pièces, Nouvelle pièce, caméras, hubs, compte SmartThings, Mise à jour, Appareils autorisés, Réglages de l'application (APK), Onglets, Organiser l'accueil, actualiser, plein écran, affichage) ; feuille de réglages (smartphone seulement : APP.telFeuille : #panel monté du bas en portrait, voile .tf-voile) ; crochet APP.surVue 5 (vues appareils et plus, onglet actif) ; crochet de rendu 25 (onglets refaits si leurs cibles changent, liste des catégories, titre).
(function () {
  const $ = APP.$, el = APP.el;
  const SVG = '<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">';
  const IC = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M10 20v-6h4v6"/>',
    appareils: '<rect x="3" y="3" width="7" height="7" rx="2"/><rect x="14" y="3" width="7" height="7" rx="2"/><rect x="3" y="14" width="7" height="7" rx="2"/><rect x="14" y="14" width="7" height="7" rx="2"/>',
    scenes: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
    animations: '<path d="M4 12c2-6 4-6 6 0s4 6 6 0 3-5 4-3"/>',
    plus: '<circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/>',
    equip: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    piece: '<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17"/><path d="M3 21h18"/><circle cx="14.5" cy="12" r=".9"/>',
    light: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
    outlet: '<path d="M9 3v5M15 3v5"/><path d="M6 8h12v3a6 6 0 0 1-12 0z"/><path d="M12 17v4"/>',
    cat: '<path d="M4 6h16M4 12h16M4 18h10"/>'
  };
  // V2.3 étape onglets : onglets personnalisables, réglage propre à cet appareil (localStorage « onglets » : {v: 1, liste: [clés]}, comme Affichage et Thème ; aucune route ni fichier dans donnees/).
  // Clés : home, appareils, scenes, animations (onglets d'origine), equip (Tous les appareils, vue Équipements), cat:<clé> (catégorie de APP.nav : catégories d'équipements, V2.4 étape categories-accueil, ou catégories à vue propre), piece:<id> (pièce du hub ou locale, Autres).
  // « Plus » toujours en dernier et Tout OFF toujours là ; 4 onglets au plus avant Plus (5 en tout : cibles de 44 px en portrait sur 390 px et dans le rail en 1024x600).
  // Clé dont la cible manque (pièce supprimée ou hub injoignable, catégorie vide) : onglet absent, sans erreur, clé gardée dans le réglage (rien n'est réécrit) ; réglage illisible : ordre par défaut.
  // Onglets d'origine retirés : rubrique « Raccourcis » en tête de l'écran Plus.
  const ORIGINE = ["home", "appareils", "scenes", "animations"], NOMS = { home: "Accueil", appareils: "Appareils", scenes: "Scénarios", animations: "Animations" };
  const MAX = 4, LS = "onglets", ALIAS = { "cat:light": "cat:eclairage", "cat:outlet": "cat:prises" };
  const cleValide = (k) => typeof k === "string" && k.length <= 200 && (ORIGINE.indexOf(k) >= 0 || k === "equip" || /^(cat|piece):\S/.test(k));
  function normaliser(o) { // -> liste de clés ou null (illisible : ordre par défaut)
    if (!o || typeof o !== "object" || o.v !== 1 || !Array.isArray(o.liste)) return null;
    const l = [];
    // V2.4 étape categories-accueil : anciennes catégories Lumières et Prises reprises sous Éclairage et Prises (réécrites au prochain changement)
    o.liste.forEach((k) => { k = ALIAS[k] || k; if (cleValide(k) && l.indexOf(k) < 0 && l.length < MAX) l.push(k); });
    return l;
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
    reglage = l.slice(0, MAX);
    const defaut = reglage.join("|") === ORIGINE.join("|");
    try { if (defaut) window.localStorage.removeItem(LS); else window.localStorage.setItem(LS, JSON.stringify({ v: 1, liste: reglage })); }
    catch (e) { APP.banner("Réglage des onglets non gardé : stockage de cet appareil indisponible.", "warn"); }
    construire(); majOnglets();
    if (estPlus(APP.view)) rendrePlus();
  }
  // Cibles possibles, d'après le modèle de navigation (menu.js) : {cle: {cle, nom, ic, groupe, aller}}
  function candidats() {
    const c = {}, md = APP.nav.model();
    const pose = (cle, nom, ic, groupe, aller) => { c[cle] = { cle, nom, ic, groupe, aller }; };
    pose("home", "Accueil", IC.home, "Écrans", () => APP.nav.home());
    pose("appareils", "Appareils", IC.appareils, "Écrans", () => APP.nav.vue("appareils"));
    pose("scenes", "Scénarios", IC.scenes, "Écrans", () => APP.nav.scenes());
    pose("animations", "Animations", IC.animations, "Écrans", () => APP.nav.vue("animations"));
    // V2.4 étape categories-accueil : « equip » = Tous les appareils (vue Équipements, filtre Tous) ; catégories d'équipements ouvertes dans la vue Équipements
    pose("equip", "Tous", IC.equip, "Écrans", () => APP.nav.cat("tous"));
    md.ext.forEach((x) => pose("cat:" + x.key, x.label, IC.cat, "Catégories", () => APP.nav.vue(x.key)));
    md.cats.forEach((x) => pose("cat:" + x.key, x.label, IC[{ eclairage: "light", prises: "outlet" }[x.key]] || IC.cat, "Catégories", () => APP.nav.cat(x.key)));
    md.rooms.forEach((x) => pose("piece:" + x.key, x.label, IC.piece, "Pièces", () => APP.nav.list(x.key, null)));
    return c;
  }
  // Onglet actif d'après la vue : pièce ou catégorie épinglée d'abord ; sinon une pièce ouverte reste sous « Accueil », une vue à plat ou une catégorie sous « Appareils »
  function actif() {
    const v = APP.view || "home";
    if (v === "lights") {
      if (APP.room !== "all" && !APP.cat && boutons["piece:" + APP.room]) return "piece:" + APP.room;
      if (APP.room === "all" && APP.cat && boutons["cat:" + APP.cat]) return "cat:" + APP.cat;
      return APP.room !== "all" ? "home" : "appareils";
    }
    if (v === "equip") { // V2.4 étape categories-accueil : catégorie épinglée d'abord, puis Tous les appareils
      const f = APP.equipements && APP.equipements.filtre ? APP.equipements.filtre() : "tous";
      if (boutons[f]) return f;
      return f === "tous" && boutons.equip ? "equip" : "appareils";
    }
    if (boutons["cat:" + v]) return "cat:" + v;
    if (v === "reglages") return "plus";
    if (v === "home" || v === "scenes" || v === "animations" || v === "plus") return v;
    return "appareils";
  }
  const nav = $("onglets"), boutons = {};
  function bouton(cle, nom, ic, aller) {
    const b = el("button", "onglet", "");
    b.innerHTML = SVG + ic + "</svg>";
    b.appendChild(el("span", "", nom));
    b.setAttribute("aria-label", nom);
    b.setAttribute("data-onglet", cle);
    b.onclick = () => { if (APP.fermerDessus) APP.fermerDessus(); aller(); };
    return b;
  }
  const plusB = bouton("plus", "Plus", IC.plus, () => APP.nav.vue("plus"));
  plusB.id = "ongletPlus"; // point de mise à jour disponible (maj.js, .mj-point) : bouton jamais refait
  boutons.plus = plusB; nav.appendChild(plusB);
  let sig = null, affiches = [];
  // Onglets refaits seulement quand leur liste ou leurs noms changent (pièces lues, réglage changé) : Plus et Tout OFF ne bougent jamais
  function construire() {
    const c = candidats(), vis = reglage.filter((k) => c[k]).map((k) => c[k]);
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
  // V2.3 étape onglets-tablette : en paysage, l'en-tête est masqué ; l'état des hubs (#status : Connecté, Hors ligne ; appui : fenêtre Hubs) monte en haut du rail,
  // en portrait il revient dans l'en-tête, à sa place d'origine (même élément : texte, classe et appui de app.js et hubs.js gardés)
  const statut = $("status"), place = statut.nextSibling, mqPays = window.matchMedia("(orientation: landscape)");
  function placerStatut() {
    if (mqPays.matches) { if (statut.parentNode !== nav) nav.insertBefore(statut, nav.firstChild); }
    else if (statut.parentNode === nav) place.parentNode.insertBefore(statut, place);
  }
  if (mqPays.addEventListener) mqPays.addEventListener("change", placerStatut); else mqPays.addListener(placerStatut);
  placerStatut();
  function majOnglets() {
    const a = actif();
    Object.keys(boutons).forEach((k) => { if (k === a) boutons[k].setAttribute("aria-current", "page"); else boutons[k].removeAttribute("aria-current"); });
  }

  // Écran « Appareils » : tous les appareils, puis les catégories (lumières, prises, puis catégories à vue propre : électroménager, familles SmartThings)
  const ligne = (texte, nb, fn, cls) => {
    const b = el("button", "tf-ligne" + (cls ? " " + cls : ""), "");
    b.appendChild(el("span", "tf-nom", texte));
    if (nb !== null && nb !== undefined) b.appendChild(el("span", "tf-nb", String(nb)));
    b.onclick = fn; return b;
  };
  function rendreAppareils() {
    const box = $("viewAppareils"), md = APP.nav.model();
    box.replaceChildren();
    const l = el("div", "tf-liste");
    l.appendChild(ligne("Tous les appareils", md.total, () => APP.nav.cat("tous")));
    if (md.cats.length || md.ext.length) l.appendChild(el("div", "tf-sec", "Catégories"));
    md.cats.forEach((c) => l.appendChild(ligne(c.label, c.count, () => APP.nav.cat(c.key))));
    md.ext.forEach((c) => l.appendChild(ligne(c.label, c.count, () => APP.nav.vue(c.key))));
    box.appendChild(l);
  }

  // Écran « Plus » : gestion et réglages (contenu de l'ancien menu « ⋯ », plus les fenêtres de gestion ; seul accès des deux versions depuis la V2.3 étape onglets-tablette)
  // Étape retour-fenetres (demande de l'utilisateur) : réglages de l'application et du serveur regroupés dans le sous-écran « Réglages » (vue reglages, rendue dans
  // #viewPlus) : Réglages de l'application (APK), Serveur (V2.4, Admin), Mises à jour, Appareils autorisés, Compte SmartThings, Simulateur ; « ← Plus » en haut (écran précédent, comme le Retour d'Android)
  function lignesReglages(adm) {
    const L = [];
    if (APP.apk && APP.apk.present) L.push(ligne("Réglages de l'application", null, () => APP.apk.reglages(), "tf-apk")); // V1.9 : APK seulement
    if (adm && APP.serveur) L.push(ligne("Serveur", null, () => APP.serveur.ouvrir(), "tf-serveur")); // V2.4 étape serveur-etat : état, redémarrage, raccourcis (Admin)
    // V2.3 révision 3 (maj-unique) : « Mises à jour », serveur et application au même endroit ; appareil Usage : dans l'APK seulement (son application), serveur en lecture
    if (APP.maj && (adm || (APP.apk && APP.apk.present))) L.push(ligne("Mises à jour", APP.maj.dispo() ? "●" : null, () => APP.maj.ouvrir(), "tf-maj"));
    if (APP.clients) L.push(ligne("Appareils autorisés", null, () => APP.clients.ouvrir()));
    if (adm && APP.stCompte) L.push(ligne("Compte SmartThings", null, () => APP.stCompte.ouvrir()));
    if (adm && APP.simulateur) L.push(ligne("Simulateur", null, () => APP.simulateur.ouvrir(), "tf-simu")); // V2.3 : source simulée
    if (APP.signaler) L.push(ligne("Signaler un problème", null, () => APP.signaler.ouvrir(), "tf-signaler")); // étape signaler : bug ou évolution par mail, tout rôle
    return L;
  }
  function rendreReglages(box) {
    const l = el("div", "tf-liste"), r = el("button", "b-small tf-retour", "← Plus");
    r.setAttribute("aria-label", "Retour à l'écran Plus");
    r.onclick = () => { if (!APP.vuePrecedente || !APP.vuePrecedente()) APP.nav.vue("plus"); };
    l.appendChild(r);
    l.appendChild(el("div", "tf-sec", "Réglages"));
    lignesReglages(APP.admin()).forEach((x) => l.appendChild(x));
    box.appendChild(l);
  }
  function rendrePlus() {
    const box = $("viewPlus");
    box.replaceChildren();
    if (APP.view === "reglages") { rendreReglages(box); return; }
    const l = el("div", "tf-liste");
    // V2.3 étape onglets : onglets d'origine retirés de la barre, en tête (réglage « Onglets »)
    const retires = ORIGINE.filter((k) => affiches.indexOf(k) < 0);
    if (retires.length) {
      l.appendChild(el("div", "tf-sec", "Raccourcis"));
      const c = candidats();
      retires.forEach((k) => l.appendChild(ligne(NOMS[k], null, c[k].aller, "tf-racc")));
    }
    l.appendChild(el("div", "tf-sec", "Gestion"));
    const adm = APP.admin(); // V2.3 étape droits : appareil Usage, gestion et réglages communs masqués (Appareils autorisés en lecture seule)
    if (adm && APP.piecesGestion) l.appendChild(ligne("Pièces", null, () => APP.piecesGestion.ouvrir()));
    if (adm && APP.pieces) l.appendChild(ligne("Nouvelle pièce", null, () => APP.pieces.ouvrir()));
    if (adm && APP.camerasOpen) l.appendChild(ligne("Caméras", null, () => APP.camerasOpen()));
    if (adm && APP.hubs) l.appendChild(ligne("Hubs", null, () => APP.hubs.ouvrir()));
    // Étape retour-fenetres : « Réglages » (sous-écran) ; point de mise à jour repris de sa ligne « Mises à jour »
    const lr = lignesReglages(adm);
    if (lr.length) l.appendChild(ligne("Réglages", lr.some((x) => x.classList.contains("tf-maj") && /●/.test(x.textContent)) ? "●" : null, () => APP.nav.vue("reglages"), "tf-reglages"));
    l.appendChild(el("div", "tf-sec", "Écran"));
    l.appendChild(ligne("Onglets", null, ouvrirReglage, "tf-onglets")); // V2.3 étape onglets : réglage propre à cet appareil, tout rôle
    if (adm && APP.accueilOrg) l.appendChild(ligne("Organiser l'accueil", null, () => APP.accueilOrg.ouvrir(), "tf-org")); // V1.9 révision 3
    const a = ligne("Actualiser", null, () => APP.refresh());
    const st = el("span", "tf-nb", $("stamp").textContent || ""); st.id = "tfStamp"; a.appendChild(st);
    l.appendChild(a);
    if (!(APP.apk && APP.apk.present)) l.appendChild(ligne("Plein écran", null, () => $("fsBtn").click())); // V1.9 : l'APK est déjà en plein écran
    l.appendChild(el("div", "tf-sec", "Affichage"));
    const aff = el("div", "tf-aff");
    APP.affichage.boutons(aff, "tf-affb");
    l.appendChild(aff);
    l.appendChild(el("div", "tf-aide", "Automatique : smartphone si le plus petit côté de l'écran fait moins de 600 px. Le choix est pris en compte aussitôt (page rechargée) et gardé sur cet appareil."));
    l.appendChild(el("div", "tf-sec", "Thème")); // V2.2 étape 6 ; étape 10 : choix et personnalisation dans la fenêtre « Thèmes »
    l.appendChild(ligne("Thème", APP.theme.nom(), () => APP.themes.ouvrir(), "tf-theme"));
    box.appendChild(l);
  }

  // Fenêtre « Onglets » (V2.3 étape onglets ; cadre sc- de APP.stCompte.fenetre, voile sc-scrim : Retour et Échap la ferment ; lignes de « Affichage de l'accueil ») :
  // onglets de la barre (▲ ▼, Retirer), puis chaque cible possible par groupe (Ajouter, 4 au plus), Par défaut ; chaque changement s'applique aussitôt
  let fen = null;
  const SV = (d) => '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + d + "</svg>";
  const HAUT = SV('<path d="M6 15l6-6 6 6"/>'), BAS = SV('<path d="M6 9l6 6 6-6"/>');
  function petit(html, titre, cle, fn) {
    const b = el("button", "horg-b", "");
    b.innerHTML = html; b.setAttribute("aria-label", titre); b.setAttribute("data-cle", cle); b.onclick = fn;
    return b;
  }
  function bascule(texte, titre, cle, off, fn) {
    const b = el("button", "horg-bascule" + (off ? " horg-off" : ""), "");
    b.appendChild(el("span", "", texte)); b.setAttribute("aria-label", titre); b.setAttribute("data-cle", cle); b.onclick = fn;
    return b;
  }
  function ligneF(nom, note, btns) {
    const x = el("div", "horg-ligne"), t = el("div", "horg-lnom");
    t.appendChild(el("span", "", nom));
    if (note) t.appendChild(el("span", "horg-lnote", note));
    x.appendChild(t);
    btns.forEach((b) => x.appendChild(b));
    return x;
  }
  function deplacer(i, sens) {
    const l = reglage.slice(), j = i + sens;
    if (j < 0 || j >= l.length) return;
    const t = l[i]; l[i] = l[j]; l[j] = t;
    enregistrer(l); remplir();
  }
  function remplir() {
    if (!fen) return;
    const corps = fen.corps, haut = corps.scrollTop, ae = document.activeElement, fc = ae && corps.contains(ae) ? ae.getAttribute("data-cle") : null;
    const c = candidats(), plein = reglage.length >= MAX;
    corps.innerHTML = "";
    corps.appendChild(el("p", "horg-aidel", "Jusqu'à " + MAX + " onglets, puis « Plus », toujours en dernier ; Tout OFF reste toujours là. Un onglet d'origine retiré se retrouve dans l'onglet Plus, rubrique Raccourcis. Réglage propre à cet appareil."));
    corps.appendChild(el("div", "sc-sec", "Dans la barre (" + reglage.length + " sur " + MAX + ")"));
    reglage.forEach((k, i) => {
      const o = c[k], nom = o ? o.nom : (k.indexOf("piece:") === 0 ? "Pièce" : "Catégorie");
      const h = petit(HAUT, "Monter " + nom, "h-" + k, () => deplacer(i, -1)), bs = petit(BAS, "Descendre " + nom, "b-" + k, () => deplacer(i, 1));
      h.disabled = i === 0; bs.disabled = i === reglage.length - 1;
      corps.appendChild(ligneF(nom, o ? (o.groupe === "Écrans" ? "" : o.groupe.replace(/s$/, "")) : "absente pour l'instant : pas d'onglet", [h, bs,
        bascule("Retirer", "Retirer " + nom + " de la barre", "r-" + k, false, () => { enregistrer(reglage.filter((x) => x !== k)); remplir(); })]));
    });
    corps.appendChild(ligneF("Plus", "toujours en dernier", []));
    if (plein) corps.appendChild(el("p", "horg-lnote tf-ong-plein", MAX + " onglets au plus : en retirer un pour en ajouter un autre."));
    ["Écrans", "Pièces", "Catégories"].forEach((g) => {
      const l = Object.keys(c).map((k) => c[k]).filter((o) => o.groupe === g && reglage.indexOf(o.cle) < 0);
      if (!l.length) return;
      corps.appendChild(el("div", "sc-sec", g));
      l.forEach((o) => {
        const b = bascule("Ajouter", "Ajouter " + o.nom + " à la barre", "a-" + o.cle, true, () => { enregistrer(reglage.concat([o.cle])); remplir(); });
        b.disabled = plein;
        corps.appendChild(ligneF(o.nom, "", [b]));
      });
    });
    const d = el("button", "b-light tf-ong-defaut", "Par défaut");
    d.setAttribute("data-cle", "defaut");
    d.disabled = reglage.join("|") === ORIGINE.join("|");
    d.onclick = () => { enregistrer(ORIGINE.slice()); remplir(); };
    corps.appendChild(d);
    corps.scrollTop = haut;
    if (fc) { const e = corps.querySelector('[data-cle="' + (window.CSS && CSS.escape ? CSS.escape(fc) : fc) + '"]'); if (e && !e.disabled) e.focus(); }
  }
  function ouvrirReglage() {
    if (fen || !APP.stCompte || !APP.stCompte.fenetre) return;
    fen = APP.stCompte.fenetre("Onglets", () => { fen = null; const r = document.querySelector("#viewPlus .tf-onglets"); if (r) r.focus(); });
    fen.corps.classList.add("horg-fen");
    remplir();
  }
  APP.onglets = { ouvrir: ouvrirReglage, liste: () => reglage.slice(), affiches: () => affiches.slice(), normaliser };

  // Feuille de réglages (V1.6, étape 4) : en portrait, le panneau des commandes (#panel, panel.js) monte du bas sur un voile .tf-voile (fermée par le voile,
  // la poignée, un glisser vers le bas, Retour ou Échap : APP.fermerDessus) ; en paysage, il reste en colonne de droite (rien à ouvrir).
  const panel = $("panel"), voile = el("div", "tf-voile hidden"), poignee = el("button", "tf-poignee", "");
  const paysage = () => window.matchMedia("(orientation: landscape)").matches;
  function fermerFeuille() { panel.classList.remove("tf-ouverte"); voile.classList.add("hidden"); }
  function ouvrirFeuille() { if (paysage()) return; panel.classList.add("tf-ouverte"); voile.classList.remove("hidden"); panel.scrollTop = 0; }
  voile.onclick = (e) => { if (e.target === voile) fermerFeuille(); };
  if (APP.tel) { // smartphone seulement : sur la tablette, le panneau reste une colonne (portrait compris)
    document.body.appendChild(voile);
    poignee.setAttribute("aria-label", "Fermer les réglages"); poignee.type = "button";
    poignee.onclick = fermerFeuille;
    let y0 = null;
    panel.addEventListener("touchstart", (e) => { y0 = panel.scrollTop <= 0 ? e.touches[0].clientY : null; }, { passive: true });
    panel.addEventListener("touchend", (e) => { if (y0 !== null && e.changedTouches[0].clientY - y0 > 80) fermerFeuille(); y0 = null; }, { passive: true });
    panel.insertBefore(poignee, panel.firstChild);
    APP.telFeuille = { ouvrir: ouvrirFeuille };
  }

  // Crochet de vue (ordre 5, avant les autres vues) : feuille fermée et sélection quittée d'abord, puis vues Appareils et Plus, onglet actif
  APP.surVue(function (name) {
    fermerFeuille();
    if (name !== "lights") APP.telSel = false;
    $("viewAppareils").className = "view tf-vue" + (name === "appareils" ? "" : " hidden");
    $("viewPlus").className = "view tf-vue" + (estPlus(name) ? "" : " hidden");
    if (estPlus(name)) rendrePlus();
    majOnglets();
  }, 5);
  APP.onRender(function () {
    construire(); // pièces et catégories lues : onglets épinglés posés, ou retirés quand leur cible manque
    if (fen) remplir();
    if (APP.view === "appareils") { rendreAppareils(); $("where").textContent = "Appareils"; }
    else if (estPlus(APP.view)) { $("where").textContent = APP.view === "reglages" ? "Réglages" : "Plus"; const s = $("tfStamp"); if (s) s.textContent = $("stamp").textContent || ""; }
    majOnglets();
  }, 25);
  APP.surRole(function () { if (estPlus(APP.view)) rendrePlus(); }, 25); // V2.3 étape droits : rôle lu ou changé, écran Plus refait
  majOnglets();
})();
// FIN
