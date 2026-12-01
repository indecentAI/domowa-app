// @zone pieces | Raccourcis de la vue d'une pièce (V2.3 étape pieces-vues-affichage, préfixe pv-, pieces.css ; contrat « Vue des pièces » de .claude/rules/pieces.md) : zone #piecesVue
// de la vue Lumières quand APP.room est une pièce (tablette : sous le plan ; téléphone : en tête de la liste de la pièce), blocs de taille fixe, MAX_BLOCS (8) au plus.
// Lecture : GET /api/pieces-vues (à chaque actualisation, crochet APP.surActualisation ordre 12) et GET /api/equipements (vue d'une pièce ouverte : à l'entrée, puis toutes les 15 s).
// Bloc équipement : tuile de la vue Équipements (APP.equipements.tuile : icône, nom, valeur, action rapide) ; bloc capacité : libellé, valeur, ON / OFF si la capacité est
// booléenne, écrivable et non sensible (lampe ou prise : APP.applyLights ; autre : APP.cartes.ecrire) ; écrivable autrement ou sensible : appui = configuration de l'équipement
// (vue Équipements, APP.equipements.montrer) ; lecture seule : affichage seul. Équipement ou capacité absents : bloc non affiché. Aucune route nouvelle vers un service.
// Mode « Organiser la pièce » (V2.3 étape pieces-vues-organiser, Admin : bouton .adm de la ligne de titre, aussi pour une pièce encore sans raccourci) : blocs inertes (voile .pv-voile),
// un appui choisit un bloc, glisser le déplace ; barre : ‹ et › (avant, après), Retirer, + Ajouter (fenêtre #pvFenetre : équipements de la pièce, l'équipement entier ou une de ses
// capacités, sans secret, privé, action ponctuelle ni information technique ; MAX_BLOCS au plus), aide « ? », Terminer ; chaque changement : un POST /api/pieces-vues {piece, blocs}
// (liste complète, blocs d'équipements absents gardés et montrés « Absent du hub » pour pouvoir les retirer) ; 403 et 409 signalés, vues relues. Quitté par Terminer, Retour, Échap
// (APP.modesDessus) ou un changement de vue ou de pièce.
// V2.4 étape pieces-appareils : zone #piecesApp, tous les autres équipements rangés dans la pièce, groupés par catégorie (rendreApp, APP.piecesAutresEquip).
(function () {
  const el = APP.el;
  let vues = {}, lues = false, lisible = true, motif = "", max = 8, equip = [], equipLues = false, timer = null, rev = 0, signature = "";
  let org = null, choisi = null, envoi = false, tenue = null, fen = null, aideOuverte = false; // org : pièce organisée

  function lireVues() {
    APP.api("GET", "/api/pieces-vues", null, (err, d) => {
      if (err || !d || !d.pieces || typeof d.pieces !== "object") return; // vues précédentes gardées (route absente d'un serveur ancien : aucune zone)
      vues = d.pieces; lues = true; lisible = d.lisible !== false; motif = d.motif || ""; if (typeof d.max === "number") max = d.max; APP.render(); rendreFen();
    });
  }
  function lireEquip() {
    const r = ++rev;
    APP.api("GET", "/api/equipements", null, (err, d) => {
      if (r !== rev || err || !d || !Array.isArray(d.equipements)) return;
      equip = d.equipements; equipLues = true; APP.render(); rendreFen();
    });
  }
  APP.surActualisation(lireVues, 12);

  const pieceAffichee = () => APP.view === "lights" && APP.room && APP.room !== "all" && !APP.cat;
  // Vue d'une pièce ouverte : équipements relus à l'entrée puis toutes les 15 s (page visible) ; quittée : plus de lecture
  function suivre(ouverte) {
    if (ouverte && !timer) { lireEquip(); timer = setInterval(() => { if (!document.hidden && pieceAffichee()) lireEquip(); }, 15000); }
    if (!ouverte && timer) { clearInterval(timer); timer = null; }
  }

  const C = () => APP.cartes;
  const appareil = (id) => (APP.find ? APP.find(APP.devices || [], id) : null);
  function montrer(eq) { APP.nav.vue("equip"); if (APP.equipements && APP.equipements.montrer) APP.equipements.montrer(eq.id); }
  // Blocs affichables de la pièce : équipement présent (non absent), capacité présente
  function blocs(piece) {
    const v = vues[piece], out = [];
    if (!v || !Array.isArray(v.blocs)) return out;
    v.blocs.forEach((b) => {
      const eq = equip.filter((e) => e.id === b.id && !e.absent)[0];
      if (!eq) return;
      if (!b.cap) { out.push({ eq: eq }); return; }
      const c = (eq.capacites || []).filter((x) => x.cap === b.cap && x.element === b.element)[0];
      if (c && !c.secret && !c.prive) out.push({ eq: eq, c: c });
    });
    return out.slice(0, 8);
  }
  // État ON / OFF d'une capacité : lampe ou prise lue dans APP.devices (frais après une commande), sinon la valeur de l'équipement
  function etatOnOff(c) {
    const d = c.cap === "onoff" ? appareil(c.element) : null;
    return d ? { on: d.isOn === true, joignable: d.reachable !== false, lampe: true } : { on: c.valeur === true, joignable: c.disponible !== false, lampe: false };
  }
  const rapide = (c) => c.type === "booleen" && c.ecriture === true && !c.sensible;
  function blocCap(eq, c) {
    const lib = c.cap === "onoff" ? eq.nom : (c.libelle || c.cap) + " · " + eq.nom;
    const hs = eq.joignable === false;
    const t = el("div", "pv-bloc pv-cap" + (hs ? " hs" : ""));
    t.setAttribute("data-id", eq.id); t.setAttribute("data-cap", c.cap);
    t.appendChild(el("div", "pv-lib", lib));
    const l2 = el("div", "pv-l2");
    if (rapide(c)) {
      const s = etatOnOff(c);
      l2.appendChild(el("span", "pv-val" + (s.on ? "" : " eteint"), hs ? "—" : s.on ? "ON" : "OFF"));
      const b = el("button", "pv-onoff" + (s.on ? " on" : ""), s.on ? "OFF" : "ON");
      b.type = "button";
      b.setAttribute("aria-label", lib + (s.on ? " : passer OFF" : " : passer ON"));
      if (hs || !s.joignable || !C().peut(c) && !s.lampe) { b.disabled = true; b.title = "Commande indisponible."; }
      else if (s.lampe) b.onclick = () => APP.applyLights([c.element], { on: !s.on }, eq.nom + (s.on ? " : OFF." : " : ON."));
      else b.onclick = () => C().ecrire(eq, c, !s.on);
      l2.appendChild(b);
    } else {
      l2.appendChild(el("span", "pv-val", hs ? "—" : C().texte(c)));
      // Écrivable autrement (nombre, choix…) ou sensible : la configuration de l'équipement ; lecture seule : rien
      if (c.ecriture === true) {
        const o = el("button", "pv-ouvrir", "");
        o.type = "button";
        o.setAttribute("aria-label", lib + " : configuration");
        o.onclick = () => montrer(eq);
        t.appendChild(o);
        l2.appendChild(el("span", "pv-suite", "›"));
      }
    }
    t.appendChild(l2);
    return t;
  }
  function blocEq(eq) {
    const t = APP.equipements && APP.equipements.tuile ? APP.equipements.tuile(eq, montrer) : el("div", "", eq.nom);
    const w = el("div", "pv-bloc pv-eq");
    w.setAttribute("data-id", eq.id);
    w.appendChild(t);
    return w;
  }
  // Signature de ce qui est affiché : la zone n'est reconstruite que si elle change (focus gardé entre deux rendus)
  function sig(l) {
    return JSON.stringify(l.map((x) => {
      const d = (x.eq.elements || []).map(appareil).filter(Boolean).map((a) => [a.isOn, a.level, a.reachable, a.hue, a.sat, a.temp, a.colorMode]);
      return [x.eq.id, x.c ? x.c.cap + x.c.element : "", x.eq.joignable, x.eq.capacites, d];
    }));
  }
  // ---------- mode « Organiser la pièce » ----------
  const cle = (b) => b.id + "|" + (b.element || "") + "|" + (b.cap || "");
  const listeDe = (piece) => ((vues[piece] && vues[piece].blocs) || []).slice();
  // Bloc d'un équipement absent (mode Organiser seulement) : à retirer
  function blocAbsent(b) {
    const t = el("div", "pv-bloc pv-cap pv-absent");
    t.setAttribute("data-id", b.id); if (b.cap) t.setAttribute("data-cap", b.cap);
    t.appendChild(el("div", "pv-lib", b.cap ? b.cap : "Appareil"));
    const l2 = el("div", "pv-l2"); l2.appendChild(el("span", "pv-val eteint", "Absent du hub")); t.appendChild(l2);
    return t;
  }
  // Envoi de la liste complète d'une pièce ; succès : vues remplacées par la réponse ; échec : message, vues relues
  function envoyer(piece, blocs, ok) {
    if (envoi || !APP.admin()) return;
    envoi = true; APP.render();
    APP.api("POST", "/api/pieces-vues", { piece: piece, blocs: blocs }, (err, d) => {
      envoi = false;
      if (err) { APP.banner("Raccourcis non enregistrés : " + err, "err"); lireVues(); APP.render(); rendreFen(); return; }
      if (d && d.pieces) vues = d.pieces;
      if (ok) ok();
      APP.render(); rendreFen();
    });
  }
  function deplacer(sens) {
    const l = listeDe(org), i = l.findIndex((b) => cle(b) === choisi), k = i + sens;
    if (i < 0 || k < 0 || k >= l.length) return;
    const x = l[i]; l[i] = l[k]; l[k] = x;
    envoyer(org, l);
  }
  function retirer() {
    const l = listeDe(org).filter((b) => cle(b) !== choisi);
    envoyer(org, l, () => { choisi = null; });
  }
  function entrer() { if (!APP.admin()) return; org = APP.room; choisi = null; APP.render(); }
  function quitter() { org = null; choisi = null; fermerFen(); fermerAide(); APP.render(); }
  (APP.modesDessus = APP.modesDessus || []).push({ actif: () => !!org, quitter: quitter });
  APP.surVue(() => { if (org) quitter(); }, 54);
  // Glisser (souris ou doigt) : au-delà de 8 px, le bloc tenu prend la place de celui sous le doigt ; lâché : un envoi si l'ordre a changé ; appui sans glisser : bloc choisi
  function tenir(e, k, c) {
    if (tenue || e.button > 0 || envoi || !lisible) return;
    e.preventDefault();
    const g = k.parentNode;
    tenue = { k, g, c, id: e.pointerId, x0: e.clientX, y0: e.clientY, bouge: false, avant: [...g.children].map((x) => x.getAttribute("data-cle")).join() };
    try { e.target.setPointerCapture(e.pointerId); } catch (x) { /* capture indisponible */ }
    document.addEventListener("pointermove", bouge);
    document.addEventListener("pointerup", lache);
    document.addEventListener("pointercancel", lache);
  }
  function bouge(e) {
    const t = tenue;
    if (!t || e.pointerId !== t.id) return;
    if (!t.bouge && Math.abs(e.clientX - t.x0) + Math.abs(e.clientY - t.y0) < 8) return;
    if (!t.bouge) { t.bouge = true; t.k.classList.add("pv-tenu"); }
    const sous = document.elementFromPoint(e.clientX, e.clientY), cible = sous && sous.closest(".pv-bloc");
    if (!cible || cible === t.k || cible.parentNode !== t.g) return;
    const L = [...t.g.children];
    t.g.insertBefore(t.k, L.indexOf(cible) > L.indexOf(t.k) ? cible.nextSibling : cible);
  }
  function lache(e) {
    const t = tenue;
    if (!t || e.pointerId !== t.id) return;
    document.removeEventListener("pointermove", bouge);
    document.removeEventListener("pointerup", lache);
    document.removeEventListener("pointercancel", lache);
    tenue = null; t.k.classList.remove("pv-tenu");
    if (!t.bouge) { choisi = choisi === t.c ? null : t.c; signature = ""; APP.render(); return; }
    const ordre = [...t.g.children].map((x) => x.getAttribute("data-cle"));
    choisi = t.c;
    if (ordre.join() === t.avant) { signature = ""; APP.render(); return; }
    const par = {}; listeDe(org).forEach((b) => { par[cle(b)] = b; });
    envoyer(org, ordre.map((x) => par[x]).filter(Boolean));
  }
  function bouton(cls, txt, lib, fn) { const b = el("button", cls, txt); b.type = "button"; if (lib) b.setAttribute("aria-label", lib); b.onclick = fn; return b; }
  // Barre du mode : ‹ › Retirer (bloc choisi), + Ajouter (moins de max blocs), ?, Terminer
  function barre(nb) {
    const b = el("div", "pv-barre"), i = listeDe(org).findIndex((x) => cle(x) === choisi), off = envoi || !lisible;
    const n = el("div", "pv-titre pv-titre-org", nb + "/" + max); n.setAttribute("aria-label", "Raccourcis : " + nb + " sur " + max); b.appendChild(n);
    const av = bouton("b-small pv-avant", "‹", "Placer avant", () => deplacer(-1)); av.disabled = off || i <= 0; b.appendChild(av);
    const ap = bouton("b-small pv-apres", "›", "Placer après", () => deplacer(1)); ap.disabled = off || i < 0 || i >= nb - 1; b.appendChild(ap);
    const re = bouton("b-small pv-retirer", "Retirer", null, retirer); re.disabled = off || i < 0; b.appendChild(re);
    const aj = bouton("b-small pv-ajouter", "+ Ajouter", null, ouvrirFen); aj.disabled = off || nb >= max; b.appendChild(aj);
    b.appendChild(bouton("b-small pv-aide", "?", "Aide", ouvrirAide));
    b.appendChild(bouton("b-small b-main pv-fin", "Terminer", null, quitter));
    return b;
  }

  // ---------- fenêtre « Ajouter un raccourci » ----------
  const montrable = (c) => c && !c.secret && !c.prive && c.type !== "aucune" && c.groupe !== "informations" && c.lecture !== false;
  const deLaPiece = (piece) => equip.filter((e) => !e.absent && (piece === "none" ? !(e.piece && e.piece.id) : e.piece && e.piece.id === piece));
  function fermerFen() { if (fen) { document.body.removeChild(fen.root); fen = null; } }
  function ouvrirFen() {
    if (fen || !org || !APP.admin()) return;
    fen = APP.pieces.cadre({ id: "pvFenetre", panneau: "pv-panel", titre: "Ajouter un raccourci", fermer: fermerFen, fermerCls: "pv-fermer", corps: "pv-corps" });
    lireEquip(); rendreFen();
  }
  function rendreFen() {
    if (!fen) return;
    const l = listeDe(org), pris = {}, plein = l.length >= max;
    l.forEach((b) => { pris[cle(b)] = true; });
    const body = fen.body, defil = body.scrollTop;
    body.replaceChildren();
    body.appendChild(el("p", "hb-note", plein ? max + " raccourcis au plus : retirez-en un pour en ajouter un autre." : "Touchez l'appareil entier (sa tuile) ou une seule de ses valeurs. " + l.length + "/" + max + "."));
    const eqs = deLaPiece(org);
    if (!equipLues) body.appendChild(el("p", "hb-note", "Lecture des appareils…"));
    else if (!eqs.length) body.appendChild(el("p", "hb-note", "Aucun appareil dans cette pièce."));
    eqs.forEach((e) => {
      const r = el("div", "pv-eqligne");
      r.appendChild(el("div", "pv-eqnom", e.nom));
      const ch = el("div", "pv-choix");
      const ajout = (b, lib, txt) => { const k = el("button", "pv-puce" + (pris[cle(b)] ? " pris" : ""), txt); k.type = "button"; k.setAttribute("aria-label", e.nom + " : " + lib);
        k.disabled = envoi || plein || !!pris[cle(b)] || !lisible; k.onclick = () => envoyer(org, listeDe(org).concat([b])); ch.appendChild(k); };
      ajout({ id: e.id }, "appareil entier", "Appareil entier");
      (e.capacites || []).filter(montrable).forEach((c) => ajout({ id: e.id, element: c.element, cap: c.cap }, c.libelle || c.cap, c.libelle || c.cap));
      r.appendChild(ch); body.appendChild(r);
    });
    body.scrollTop = defil;
  }
  // Aide « ? » du mode (routes et étapes réelles)
  const AIDE = () => [
    { titre: "Raccourcis de la pièce", lignes: [
      "Jusqu'à " + max + " raccourcis par pièce, sous le plan (tablette) ou en tête de la liste (smartphone) : un appareil entier (sa tuile, avec ses actions rapides) ou une seule de ses valeurs.",
      "Une valeur ON / OFF se commande d'un appui ; une valeur réglable autrement ou sensible (serrure, porte de garage) ouvre la configuration de l'appareil dans la vue Appareils ; une valeur en lecture seule est seulement affichée.",
      "Les raccourcis sont communs à tous les appareils ; seul un appareil Admin peut les organiser." ] },
    { titre: "Organiser", lignes: [
      "Touchez un raccourci pour le choisir, puis ‹ ou › pour le placer avant ou après, ou Retirer. Vous pouvez aussi le faire glisser à sa place.",
      "« + Ajouter » : appareils de la pièce ; touchez « Appareil entier » ou une de ses valeurs. Les codes d'appairage et les positions GPS ne peuvent jamais devenir des raccourcis.",
      "Chaque changement est enregistré tout de suite sur " + APP.lieu("cet appareil") + ". Un appareil retiré du hub reste dans la liste, marqué « Absent du hub », pour que vous puissiez le retirer.",
      "Terminer, Retour ou Échap quittent le mode." ] },
    { titre: "Si ça ne marche pas", lignes: [
      "« Réservé à un appareil Admin » : cet appareil est en Usage (fenêtre « Appareils autorisés » du serveur).",
      "« pieces-vues.json illisible » : le fichier des raccourcis est abîmé ; rien n'est modifié tant qu'il n'est pas restauré (sauvegarde.sh)." ] },
  ];
  function fermerAide() { if (aideOuverte) { const r = document.getElementById("pvAide"); if (r) document.body.removeChild(r); aideOuverte = false; } }
  function ouvrirAide() {
    if (aideOuverte) return;
    aideOuverte = true;
    const f = APP.pieces.cadre({ id: "pvAide", panneau: "pv-panel", titre: "Raccourcis de la pièce", fermer: fermerAide, fermerCls: "pv-fermer" });
    f.body.appendChild(APP.pieces.aide(AIDE(), fermerAide));
  }

  // ---------- rendu ----------
  function rendre() {
    const tiles = document.getElementById("tiles");
    if (!tiles) return;
    let box = document.getElementById("piecesVue");
    if (!box) { box = el("section", "pv-zone hidden"); box.id = "piecesVue"; box.setAttribute("aria-label", "Raccourcis de la pièce"); }
    // Tablette : sous le plan ; téléphone : en tête de la liste de la pièce
    const avant = APP.tel ? tiles : tiles.nextSibling;
    if (box.parentNode !== tiles.parentNode || (APP.tel ? box.nextSibling !== tiles : box.previousSibling !== tiles)) tiles.parentNode.insertBefore(box, avant);
    const ouverte = pieceAffichee();
    suivre(ouverte);
    if (org && (!ouverte || APP.room !== org || !APP.admin())) { org = null; choisi = null; fermerFen(); fermerAide(); }
    const l = ouverte && lues && equipLues ? blocs(APP.room) : [];
    const admin = ouverte && lues && APP.admin();
    tiles.parentNode.classList.toggle("pv-avec", l.length > 0 || !!org);
    const s = APP.room + "|" + [org, choisi, envoi, lisible, admin, max].join() + "|" + (org ? JSON.stringify(listeDe(org)) : "") + "|" + sig(l);
    if (s === signature) return;
    signature = s; box.replaceChildren();
    box.className = "pv-zone" + (l.length || org || admin ? "" : " hidden") + (org ? " pv-org" : "");
    if (!l.length && !org && !admin) return;
    if (org) {
      const L = listeDe(org);
      box.appendChild(barre(L.length));
      if (!lisible) box.appendChild(el("div", "pv-motif", motif || "Raccourcis illisibles sur le serveur : rien ne peut être modifié."));
      const g = el("div", "pv-grille");
      L.forEach((b) => {
        const x = blocs(org).filter((y) => cle({ id: y.eq.id, element: y.c && y.c.element, cap: y.c && y.c.cap }) === cle(b))[0];
        const k = x ? (x.c ? blocCap(x.eq, x.c) : blocEq(x.eq)) : blocAbsent(b), c = cle(b);
        k.setAttribute("data-cle", c);
        if (c === choisi) k.classList.add("pv-choisi");
        // Voile : bloc inerte, appui = choix, glisser = déplacer
        const v = el("button", "pv-voile", "");
        v.type = "button";
        v.setAttribute("aria-label", (x ? x.eq.nom + (x.c ? " · " + (x.c.libelle || x.c.cap) : "") : "Absent du hub") + (c === choisi ? " : choisi" : " : choisir"));
        v.setAttribute("aria-pressed", c === choisi ? "true" : "false");
        v.addEventListener("pointerdown", (e) => tenir(e, k, c));
        v.onclick = (e) => { if (e.detail === 0) { choisi = choisi === c ? null : c; signature = ""; APP.render(); } }; // clavier : Entrée ou Espace
        k.appendChild(v);
        g.appendChild(k);
      });
      if (!L.length) g.appendChild(el("div", "pv-vide", "Aucun raccourci : « + Ajouter »."));
      box.appendChild(g);
      return;
    }
    const t = el("div", "pv-tete");
    t.appendChild(el("div", "pv-titre", "Raccourcis"));
    if (admin) t.appendChild(bouton("b-small adm pv-organiser", l.length ? "Organiser" : "+ Raccourcis", "Organiser les raccourcis de la pièce", entrer));
    box.appendChild(t);
    if (!l.length) return;
    const g = el("div", "pv-grille");
    l.forEach((x) => g.appendChild(x.c ? blocCap(x.eq, x.c) : blocEq(x.eq)));
    box.appendChild(g);
  }
  APP.onRender(rendre, 33);
  // ---------- appareils de la pièce (V2.4 étape pieces-appareils, demande du 30/11) ----------
  // Zone #piecesApp : tous les équipements présents rangés dans la pièce (piece de GET /api/equipements ; « Autres » : sans pièce), hors lampes et prises (déjà sur le plan
  // ou dans la liste), hub et équipements déjà en raccourci entier ; groupés par catégorie (APP.cartes.CATEGORIES), même bloc que les raccourcis (tuile de la vue Équipements ;
  // appui = configuration). Tablette : une ligne qui défile en largeur, sous les raccourcis ; téléphone : après la liste de la pièce, en grille.
  const dansPiece = (eq, piece) => !eq.absent && (eq.piece && eq.piece.id ? eq.piece.id === piece : piece === "none");
  function autresDe(piece, liste) {
    const c = C();
    if (!c || !c.famille) return [];
    return (liste || []).filter((eq) => dansPiece(eq, piece) && ["lampe", "prise", "hub"].indexOf(c.famille(eq)) < 0);
  }
  APP.piecesAutresEquip = autresDe; // nombre des cartes de pièce (menu.js)
  let sigApp = "";
  function rendreApp() {
    const tiles = document.getElementById("tiles");
    if (!tiles) return;
    let box = document.getElementById("piecesApp");
    if (!box) { box = el("section", "pa-zone hidden"); box.id = "piecesApp"; box.setAttribute("aria-label", "Autres appareils de la pièce"); }
    const ref = APP.tel ? tiles : document.getElementById("piecesVue") || tiles;
    if (box.parentNode !== ref.parentNode || box.previousSibling !== ref) ref.parentNode.insertBefore(box, ref.nextSibling);
    const ouverte = pieceAffichee() && equipLues && !org;
    const dejaLa = {};
    if (ouverte) blocs(APP.room).forEach((x) => { if (!x.c) dejaLa[x.eq.id] = true; });
    const l = ouverte ? autresDe(APP.room, equip).filter((eq) => !dejaLa[eq.id]) : [];
    tiles.parentNode.classList.toggle("pa-avec", l.length > 0);
    const s = APP.room + "|" + sig(l.map((eq) => ({ eq: eq })));
    if (s === sigApp) return;
    sigApp = s; box.replaceChildren();
    box.className = "pa-zone" + (l.length ? "" : " hidden");
    if (!l.length) return;
    const t = el("div", "pv-tete");
    t.appendChild(el("div", "pv-titre", "Dans la pièce"));
    box.appendChild(t);
    const ligne = el("div", "pa-ligne");
    C().CATEGORIES.forEach((k) => {
      const g = l.filter((eq) => C().categorie(eq) === k.cle);
      if (!g.length) return;
      const gr = el("div", "pa-groupe");
      gr.setAttribute("data-categorie", k.cle);
      gr.appendChild(el("div", "pa-cat", k.libelle));
      const r = el("div", "pa-blocs");
      g.forEach((eq) => r.appendChild(blocEq(eq)));
      gr.appendChild(r);
      ligne.appendChild(gr);
    });
    box.appendChild(ligne);
  }
  APP.onRender(rendreApp, 34);
  // Commande d'une capacité (APP.cartes.ecrire) : équipement relu remplacé dans la liste ; échec : relecture
  if (APP.cartes && APP.cartes.surEquipement) APP.cartes.surEquipement((e, id) => {
    if (!pieceAffichee()) return;
    if (!e) { lireEquip(); return; }
    const i = equip.findIndex((x) => x.id === id);
    if (i >= 0) { equip[i] = Object.assign({}, e, { piece: equip[i].piece, nouveau: equip[i].nouveau }); APP.render(); }
  });
  APP.piecesVues = { relire: () => { lireVues(); if (pieceAffichee()) lireEquip(); }, organiser: entrer, quitter: quitter, actif: () => !!org };
})();
// FIN
