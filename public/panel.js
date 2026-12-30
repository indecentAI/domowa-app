// @zone lumieres | Panneau de reglage (colonne droite, prefixe q-) : selection, envoi aux lampes, affichage de l'etat, sections selon les capacites ; crochet de rendu APP.onRender (ordre 90 : apres tous les autres).
// V1.5 : les reglages eux-memes viennent du composant partage APP.reglages (reglages.js, aussi utilise par l'editeur d'animation) ; ici : selection, envoi aux lampes, affichage de l'etat.
// V2.1 : sections construites selon les capacites de la selection (union : luminosite si une lampe varie, blanc si une gere la temperature, couleur si une gere la couleur ; prises seules :
// ON/OFF ; aucune selection : panneau complet, inactif) ; reconstruit quand cette liste change (APP.panneauCaps(ids) la calcule), par le crochet de rendu 44 : avant la ligne
// de l'appareil (pieces-choix.js, 45, posee dans la carte du cadran) et l'etat (90) ; jamais pendant un geste ou un envoi differe.
// V2.4 etape piece-plan (demande du 04/12) : panneau cache sans selection ; il glisse de la droite (paysage) ou monte du bas (portrait) des qu'une forme du plan est choisie
// (classe q-ouvert de #viewLights, panneau.css) et ne montre que les parametres configurables de la selection : reglages communs des lampes et prises choisies (sans aucune :
// section absente), puis les commandes de chaque autre equipement choisi (APP.equipements.commandes : memes cartes et memes routes que sa configuration ; zone .q-equip,
// refaite seulement si ce qu'elle montre change, jamais pendant un geste). En-tete : nombre choisi et croix de 44 px (selection quittee) ; Retour et Echap de meme (APP.modesDessus).
(function () {
  var R = null, P = null, N = null, st = { n: 0, on: 0 };

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function ids() { return APP.selIds(); }
  function applyLevel() { APP.applyLights(ids(), { on: true, level: P.level }, "Luminosité réglée."); }
  function applyWhite() { APP.applyLights(ids(), { on: true, mode: "temperature", kelvin: P.kelvin }, "Blanc appliqué."); }
  function applyColor() { APP.applyLights(ids(), { on: true, mode: "color", hue: P.hue, sat: P.sat / 100 }, "Couleur appliquée."); }

  // Capacites exposees par des appareils (format client de /api/devices) : null = aucun appareil connu (toutes les sections)
  APP.panneauCaps = function (liste) {
    var c = [], i, d, lum = false, bl = false, co = false, n = 0, oo = false;
    var mq = function (d, cap) { return !!(APP.capMasquee && APP.capMasquee(d.id, cap)); }; // V2.5 étape capacites-masquees
    for (i = 0; i < liste.length; i++) {
      d = APP.find(APP.devices, liste[i]);
      if (!d) continue;
      n++;
      if (!mq(d, "onoff")) oo = true; // V2.5 : ON / OFF masqué (confirmé) pour tous les appareils choisis : section absente
      if (d.kind !== "light") continue;
      if (d.canDim !== false && !mq(d, "luminosite")) lum = true;
      if (d.canTemp && !mq(d, "temperature_couleur")) bl = true;
      if (d.canColor && !mq(d, "couleur")) co = true;
    }
    if (!n) return null;
    if (oo) c.push("onoff");
    if (lum) c.push("luminosite");
    if (bl) c.push("blanc");
    if (co) c.push("couleur");
    return c;
  };
  var cle = "-";
  var tete = null, titre = null, zoneEq = null, sigEq = "", geste = false, retard = null;
  function eqIds() { return APP.selEqIds ? APP.selEqIds() : []; }
  function nombre() { return ids().length + eqIds().length; }
  function fermer() { if (APP.selVider) APP.selVider(); else APP.sel = {}; APP.render(); }
  function cadre(right) {
    if (tete) return;
    tete = document.createElement("div"); tete.className = "q-tete";
    titre = document.createElement("div"); titre.className = "q-ttl";
    var x = APP.croix(fermer, "Fermer les réglages (sélection quittée)", "q-fermer");
    tete.appendChild(titre); tete.appendChild(x);
    zoneEq = document.createElement("div"); zoneEq.className = "q-equip";
    zoneEq.addEventListener("pointerdown", function () { geste = true; });
    document.addEventListener("pointerup", function () { geste = false; });
    document.addEventListener("pointercancel", function () { geste = false; });
    right.appendChild(tete); right.appendChild(zoneEq);
    (APP.modesDessus = APP.modesDessus || []).push({ actif: function () { return APP.view === "lights" && nombre() > 0; }, quitter: fermer });
  }
  // Commandes des equipements choisis (hors lampes et prises) : refaites si la selection ou leurs valeurs changent
  function equipements() {
    if (!zoneEq || !APP.selEquipements) return;
    // Une seule lampe ou prise choisie : bouton « Historique » (historique.js) sous ses réglages
    var l = APP.selEquipements(), une = ids().length === 1 && !l.length ? APP.equipements.liste().find(function (e) { return (e.elements || []).indexOf(ids()[0]) >= 0; }) : null, hb = une && APP.historique ? APP.historique.bouton(une) : null;
    var s = (hb ? une.id : "") + JSON.stringify(l.map(function (e) { return [e.id, e.joignable, e.capacites, e.piece, APP.cartes.pieceChauffage(e)]; })); // piece : V2.5 étape ha-pieces (pastille)
    if (s === sigEq) return;
    if (geste) { clearTimeout(retard); retard = setTimeout(equipements, 700); return; }
    sigEq = s; zoneEq.replaceChildren();
    if (hb) zoneEq.appendChild(hb);
    l.forEach(function (eq) {
      var c = APP.equipements.commandes(eq, equipements);
      if (!c) return;
      var b = document.createElement("section"); b.className = "q-eq";
      var h = document.createElement("div"); h.className = "q-eqnom"; h.textContent = eq.nom;
      // V2.5 étape ha-pieces (demande du 09/12/2026) : changer l'équipement de pièce depuis la vue d'une pièce (pastille « Ranger », équipement rangeable localement)
      var pe = APP.piecesChoix && APP.piecesChoix.pastilleEq ? APP.piecesChoix.pastilleEq(eq) : null;
      if (pe) { h.className = "q-eqnom q-eqnom-pp"; h.textContent = ""; h.appendChild(document.createTextNode(eq.nom)); h.appendChild(pe); }
      b.appendChild(h); b.appendChild(c); zoneEq.appendChild(b);
    });
  }
  function build(caps) {
    var right = document.querySelector(".right"), old, i;
    if (!right) return;
    cadre(right);
    old = right.querySelectorAll(".q-root");
    for (i = 0; i < old.length; i++) old[i].parentNode.removeChild(old[i]);
    if (R) APP.reglagesRetirer(R);
    cle = caps ? caps.join() : "";
    R = APP.reglages({
      caps: caps, onoff: true, differe: true, titre: false, actif: function () { return ids().length > 0; },
      niveau: applyLevel, blanc: applyWhite, couleur: applyColor,
      on: function (v) { APP.applyLights(ids(), { on: v }, v ? "ON." : "OFF."); }
    });
    P = R.P; N = R.N;
    N.lit = function () { return st.on > 0; };
    right.insertBefore(R.root, zoneEq);
  }

  function structure() {
    var caps = APP.panneauCaps(ids());
    if (R && (caps ? caps.join() : "") !== cle && !R.occupe()) build(caps);
  }
  function update() {
    if (!R) return;
    var vue = document.getElementById("viewLights"), tot = nombre();
    if (vue) vue.classList.toggle("q-ouvert", APP.view === "lights" && tot > 0);
    if (vue && !(APP.view === "lights" && tot > 0)) vue.classList.remove("q-plein"); // feuille refermée : reviendra à mi-hauteur
    titre.textContent = tot ? tot + " appareil" + (tot > 1 ? "s" : "") + " sélectionné" + (tot > 1 ? "s" : "") : "";
    equipements();
    var sel = ids(), n = sel.length, lights = [], onCnt = 0, lOn = 0, i, d, mixed = false;
    for (i = 0; i < n; i++) {
      d = APP.find(APP.devices, sel[i]);
      if (!d) continue;
      if (d.isOn === true) onCnt++;
      if (d.kind === "light") { lights.push(d); if (d.isOn === true) lOn++; }
    }
    var hasL = lights.length > 0;
    st.n = n; st.on = lOn;
    N.root.className = "q-root" + (n ? "" : " q-off");
    N.root.style.display = n ? "" : "none"; // aucune lampe ni prise choisie : réglages des lumières absents
    if (N.bOn) {
      N.bOn.className = "q-seg" + (n && onCnt === n ? " sel on" : "");
      N.bOff.className = "q-seg" + (n && onCnt === 0 ? " sel off" : "");
    }
    if (hasL && !R.occupe()) {
      d = lights[0];
      if (d.level !== null) P.level = clamp(Math.round(d.level), 1, 100);
      if (d.colorMode === "color") {
        P.mode = "color";
        if (d.hue !== null) P.hue = Math.round(d.hue) % 360;
        if (d.sat !== null) P.sat = Math.min(100, Math.round(d.sat * 100));
      } else if (d.colorMode === "temperature") P.mode = "temperature";
      if (d.temp !== null) P.kelvin = clamp(Math.round(d.temp), 1801, 6535);
    }
    for (i = 1; i < lights.length; i++) {
      if (lights[i].colorMode !== lights[0].colorMode || Math.abs((lights[i].level || 0) - (lights[0].level || 0)) > 3) mixed = true;
    }
    if (N.mixed) N.mixed.textContent = mixed ? "Valeurs différentes : réglages de la première lumière affichés." : "";
    R.peindre();
  }

  build(null);
  APP.onRender(structure, 44);
  APP.onRender(update, 90);
  update();
  // V2.4 étape plan-defilement (demande du 05/12) : en portrait, la feuille du bas (46 %) passe sur tout l'écran dès que l'on fait défiler son contenu vers le bas ;
  // elle revient à mi-hauteur quand on la tire vers le bas alors que son contenu est en haut (doigt ou molette) ; jamais en paysage (colonne de droite)
  // V2.5 (demande du 10/12) : un geste commencé sur une commande (curseur, champ, cadran, roue des couleurs) la règle et n'est jamais un glisser de la feuille
  // (ni retour à mi-hauteur ici, ni fermeture par tel.js, qui lit APP.surCommande) : le doigt qui dérive vers le bas en réglant ne ferme plus le tiroir
  APP.surCommande = function (t) { return !!(t && t.closest && t.closest("input, select, textarea, [role=slider], .q-svg, .eq-thermo-svg")); };
  (function () {
    var p = document.getElementById("panel"), vue = document.getElementById("viewLights"), y0 = null;
    if (!p || !vue) return;
    var portrait = function () { return window.matchMedia && window.matchMedia("(orientation: portrait)").matches; };
    var plein = function (v) { if (vue.classList.contains("q-plein") !== v) vue.classList.toggle("q-plein", v); };
    p.addEventListener("scroll", function () { if (portrait() && vue.classList.contains("q-ouvert") && p.scrollTop > 16) plein(true); }, { passive: true });
    p.addEventListener("touchstart", function (e) { y0 = p.scrollTop <= 0 && e.touches.length === 1 && !APP.surCommande(e.target) ? e.touches[0].clientY : null; }, { passive: true });
    p.addEventListener("touchmove", function (e) { if (y0 !== null && e.touches[0].clientY - y0 > 40 && p.scrollTop <= 0) { y0 = null; plein(false); } }, { passive: true });
    p.addEventListener("wheel", function (e) { if (portrait() && e.deltaY < 0 && p.scrollTop <= 0) plein(false); }, { passive: true });
    window.addEventListener("resize", function () { if (!portrait()) plein(false); });
  })();
})();
// FIN
