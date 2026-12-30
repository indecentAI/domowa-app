// @zone socle | Navigation commune aux deux versions (V1.6) : menu « ⋯ » de l'en-tête (masqué dans les deux versions depuis la V2.3 étape onglets-tablette : écran Plus de tel.js ; #plusBtn, #plusMenu : Actualiser, Plein écran, Affichage ; V1.9 dans l'APK : Plein écran masqué, « Réglages de l'application » #apkBtn, état du Retour signalé par APP.apk.retour), réglage « Thème » (V2.2 étape 6 : APP.theme {choisir, nom}, localStorage « theme », page rechargée ; V2.2 étape 10 : choisi dans la fenêtre « Thèmes », #themesBtn), réglage « Affichage » (APP.affichage : Automatique / Smartphone / Tablette, localStorage « affichage », page rechargée), fermeture de la fenêtre du dessus (APP.fermerDessus : touche Échap, bouton Retour d'Android ; V1.9 révision 3 : puis un mode d'écran, APP.modesDessus) et retour à l'écran précédent (pile des vues, crochet APP.surVue 60, history.pushState).
(function () {
  const $ = APP.$, el = APP.el;
  APP.tel = !!(window.APP_VERSION && window.APP_VERSION.tel);

  // Réglage « Affichage » : pris en compte au rechargement de la page (version.js le lit avant le premier affichage)
  const CHOIX = [["auto", "Automatique"], ["tel", "Smartphone"], ["tab", "Tablette"]];
  const VOILES = ".hb-scrim"; // voiles des fenetres (Retour et APK) ; étape fenetres-cadre : cadre unique APP.cadre (fenetres.js), seul à poser un voile
  const RETOURS = ".hb-retour"; // étape retour-fenetres : flèche du haut d'une fenêtre ou d'un écran ouvert sur un sous-écran (APP.retour de fenetres.js)
  const choix = () => (window.APP_VERSION && window.APP_VERSION.choix) || "auto";
  function regler(c) {
    if (c === choix()) return;
    try { if (c === "auto") window.localStorage.removeItem("affichage"); else window.localStorage.setItem("affichage", c); }
    catch (e) { APP.banner("Réglage non enregistré : stockage du navigateur indisponible.", "err"); return; }
    window.location.reload();
  }
  function boutons(box, cls) {
    box.replaceChildren();
    CHOIX.forEach(([c, nom]) => {
      const b = el("button", cls + (c === choix() ? " sel" : ""), nom);
      b.setAttribute("aria-pressed", c === choix() ? "true" : "false");
      b.onclick = () => regler(c);
      box.appendChild(b);
    });
  }
  APP.affichage = { boutons: boutons };

  // V2.2 étape 6 : réglage « Thème » (Automatique, puis les thèmes du registre APP_THEMES de version.js, dans son ordre) ; localStorage « theme », gardé sur cet appareil ;
  // pris en compte au rechargement comme « Affichage » (version.js pose data-theme avant le premier affichage) ; Automatique suit ensuite le système en direct (version.js).
  const choixTheme = () => (window.APP_THEME && window.APP_THEME.choix) || "sombre";
  function reglerTheme(c) {
    if (c === choixTheme()) return;
    try { if (c === (window.APP_THEMES || [])[0].id) window.localStorage.removeItem("theme"); else window.localStorage.setItem("theme", c); }
    catch (e) { APP.banner("Réglage non enregistré : stockage du navigateur indisponible.", "err"); return; }
    window.location.reload();
  }
  // V2.2 étape 10 : le choix se fait dans la fenêtre « Thèmes » (themes-edition.js), ouverte par « Thème » du menu « ⋯ » et de l'écran Plus
  const nomTheme = () => { const c = choixTheme(); if (c === "auto") return "Automatique"; const t = (window.APP_THEMES || []).find((x) => x.id === c); return t ? t.nom : ""; };
  APP.theme = { choisir: reglerTheme, nom: nomTheme };

  // Menu « ⋯ » de l'en-tête (tablette ; sur téléphone, son contenu est dans l'écran « Plus »)
  const btn = $("plusBtn"), menu = $("plusMenu");
  const ouvert = () => !menu.classList.contains("hidden");
  function menuPlus(o) {
    menu.classList.toggle("hidden", !o);
    btn.setAttribute("aria-expanded", o ? "true" : "false");
    if (o) { boutons($("affichage"), "paffb"); $("themesBtn").textContent = "Thème : " + nomTheme(); $("pmStamp").textContent = $("stamp").textContent || ""; } // V1.6 : heure de la dernière lecture (masquée de l'en-tête sur une tablette étroite)
  }
  btn.onclick = (e) => { e.stopPropagation(); menuPlus(!ouvert()); };
  // V1.9, dans l'APK : l'application est déjà en plein écran (« Plein écran » masqué) ; « Réglages de l'application » ouvre ceux de l'APK
  if (APP.apk && APP.apk.present) {
    $("fsBtn").classList.add("hidden");
    $("apkBtn").classList.remove("hidden");
    $("apkBtn").onclick = () => APP.apk.reglages();
  }
  $("themesBtn").onclick = () => APP.themes.ouvrir();
  menu.addEventListener("click", (e) => { if (e.target.closest(".pitem")) menuPlus(false); });
  document.addEventListener("click", (e) => { if (ouvert() && !menu.contains(e.target)) menuPlus(false); });

  // Fenêtre du dessus : le menu « ⋯ », puis la dernière fenêtre ouverte (voile .hb-scrim, fermée comme par un appui
  // sur le voile : une fenêtre qui refuse de se fermer, envoi en cours ou appairage, le refuse ici aussi), puis le menu latéral. Rend true si quelque chose était ouvert.
  const visible = (e) => e.getClientRects().length > 0 && !e.classList.contains("hidden");
  // V1.9 révision 3 : mode d'écran quitté de même, après les fenêtres et avant le menu latéral (« Organiser l'accueil ») : liste APP.modesDessus de
  // {actif(), quitter()}, remplie par les scripts chargés avant comme après celui-ci
  const modes = APP.modesDessus = APP.modesDessus || [];
  // onglet (vrai) : appel d'un onglet touché, qui change de vue juste après : un mode qui garde son brouillon (garde : éditeurs d'animation et d'automatisation) reste ouvert
  APP.fermerDessus = function (onglet) {
    if (ouvert()) { menuPlus(false); return true; }
    const L = [...document.querySelectorAll(VOILES)].filter(visible);
    // Étape retour-fenetres : une fenêtre ouverte sur un sous-écran (aide « ? », formulaire...) revient d'abord à l'écran précédent de la fenêtre, comme son
    // flèche du haut (RETOURS : premier visible du voile du dessus ; inactif pendant un envoi : rien) ; sinon elle se ferme
    if (L.length) {
      const v = L[L.length - 1], r = [...v.querySelectorAll(RETOURS)].find(visible);
      if (r) { if (!r.disabled) r.click(); } else if (v.onclick) v.onclick({ target: v });
      return true;
    }
    const m = modes.find((x) => x.actif() && !(onglet && x.garde));
    if (m) { m.quitter(); return true; }
    if ($("scrim").classList.contains("open")) { $("scrim").click(); return true; }
    return false;
  };
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && APP.fermerDessus()) e.preventDefault(); });

  // Retour d'Android : ferme la fenêtre du dessus, sinon revient à l'écran précédent ; sur le premier écran, laisse faire le navigateur.
  // Une entrée d'historique « garde » est remise après chaque retour traité. Pile de 30 vues au plus ; aucune donnée gardée hors de la page.
  const pile = [];
  let enRetour = false;
  const ici = () => ({ view: APP.view || "home", room: APP.room, cat: APP.cat || null });
  const meme = (a, b) => a.view === b.view && (a.view !== "lights" || (a.room === b.room && a.cat === b.cat));
  // Crochet de vue (ordre 60, après les vues ; APP.view est posé avant APP.showTab par APP.nav)
  APP.surVue(function () {
    if (enRetour) return;
    const e = ici();
    if (!pile.length || !meme(pile[pile.length - 1], e)) { pile.push(e); if (pile.length > 30) pile.shift(); }
  }, 60);
  function aller(e) {
    if (e.view === "home") APP.nav.home();
    else if (e.view === "lights") APP.nav.list(e.room, e.cat);
    else if (e.view === "scenes") APP.nav.scenes();
    else APP.nav.vue(e.view);
  }
  function garde() { try { window.history.pushState({ dw: 1 }, ""); } catch (e) {} }
  // Écran précédent de la pile (Retour d'Android ; étape retour-fenetres : aussi la flèche d'une pièce, de Réglages et d'un écran ouvert d'ailleurs, APP.vuePrecedente) ; false sans écran précédent
  function precedente() {
    if (pile.length < 2) return false;
    const avant = pile.pop(), cible = pile[pile.length - 1];
    enRetour = true;
    try { aller(cible); } finally { enRetour = false; }
    if (!meme(ici(), cible)) pile.push(avant); // départ refusé (brouillon d'animation gardé) : on reste
    return true;
  }
  APP.vuePrecedente = precedente;
  window.addEventListener("popstate", function () {
    if (APP.fermerDessus()) garde();
    else if (pile.length > 1) { garde(); APP.mouvement.fermer(precedente); }
  });
  pile.push(ici());
  try { window.history.replaceState({ dw: 0 }, ""); } catch (e) {}
  garde();
  // V1.9, dans l'APK : l'application est prévenue chaque fois que la page sait, ou ne sait plus, traiter le bouton Retour (fenêtre, menu ou écran
  // précédent) ; sinon le Retour revient à l'application (assistant, sortie). Recalculé à chaque changement de vue et de page (fenêtres ouvertes ou fermées).
  if (APP.apk && APP.apk.present) {
    const peut = () => ouvert() || [...document.querySelectorAll(VOILES)].some(visible) || modes.some((x) => x.actif()) || $("scrim").classList.contains("open") || pile.length > 1;
    let t = null;
    const signaler = () => { if (t) return; t = setTimeout(() => { t = null; APP.apk.retour(peut()); }, 100); };
    APP.surVue(signaler, 61);
    window.addEventListener("popstate", signaler);
    new MutationObserver(signaler).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
    signaler();
  }
})();
// FIN
