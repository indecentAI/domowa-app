// @zone scenarios | Éditeur de scène (V2.4 étape scenes-editeur ; règle « Scènes » de .claude/rules/scenes.md ; préfixe se-) : fenêtre « Scène » (cadre sc- de APP.stCompte.fenetre) : nom, fondu,
// appareils (ON/OFF seul, retirer), « + Ajouter des appareils » (sous-écran par pièce, GET /api/scenarios/candidats), Enregistrer (POST /api/scenarios ou /api/scenarios/:id/modifier) ;
// « Régler en direct » (comme le mode Live Edit de Home Assistant) : instantané (POST /api/scenarios/instantane), scène appliquée, fenêtre fermée et barre .se-barre sur toutes les vues :
// réglages faits avec les commandes habituelles ; Enregistrer = état actuel de tous les appareils de la scène capturé ; Annuler = instantané rejoué (POST /api/scenarios/jouer).
// V2.6 étape scenes-reglages (demandes du 19/12) : « Régler » = sous-écran avec les MÊMES commandes que l'appareil (lampe et prise : panneau des lumières APP.reglages ;
// équipement : APP.equipements.commandes sur un équipement de brouillon, eq.brouillon de APP.cartes.ecrire), valeurs gardées dans la scène sans toucher à l'appareil ;
// envoyées dans valeurs de l'enregistrement (jamais à la fin d'un réglage en direct, qui capture l'état réel).
// V2.6 étape scenes-selection (demande du 23/12 : « sélectionner les équipements à régler, et un seul bouton Régler ») : cases sur les lignes, « Régler (N) » ; écran commun :
// un panneau des lumières pour toutes les lampes et prises choisies (sections réunies, APP.panneauCaps), une seule série de cartes pour des équipements identiques (même famille,
// mêmes capacités : signature), les cartes de chacun sinon ; « ON/OFF seul » en tête de l'écran, pour toute la sélection. Seuls les appareils touchés reçoivent des valeurs.
// V2.6 étape scenes-dans-hub (demande du 23/12 : « créer des scènes dans le hub plutôt que simplement des scènes locales ») : nouvelle scène, appareil Admin, hub qui le permet
// (APP.hubScenes.creation) : « Enregistrer dans » Domowa | Le hub ; hub : appareils du hub seulement, sans fondu, POST /api/scenes-hub/creer ; ensuite, elle se modifie dans l'application du hub.
// APP.sceneEditeur {ouvrir(scene | null, ids sélectionnés), direct()}.
(function () {
  const el = APP.el;
  const FONDUS = [0, 1, 3, 5, 10, 30, 60];
  let B = null, F = null, vue = "main", cands = null, envoi = false, direct = null, barre = null, RG = null, lampeR = null, eqs = null, eqsEnCours = false, choisis = {}, sansNom = false, chercheS = "";

  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.type = "button"; b.onclick = fn; return b; }
  // V2.5 étape capacites-masquees : valeur d'une capacité masquée jamais montrée (APP.capMasquee, capacites-masquees.js)
  const mq = (el, cap) => !!(APP.capMasquee && APP.capMasquee(el, cap));
  function texteLumiere(l) {
    if (!l.on) return "OFF";
    if (l.seul) return "ON";
    return "ON" + (l.level && !mq(l.id, "luminosite") ? " · " + l.level + " %" : "") + (l.mode === "color" && !mq(l.id, "couleur") ? " · couleur" : l.mode === "temperature" && l.kelvin && !mq(l.id, "temperature_couleur") ? " · " + l.kelvin + " K" : "");
  }
  // Appareils d'une scène enregistrée : lampes et prises (lights), puis équipements (lignes regroupées par appareil, dans l'ordre)
  function depuisScene(s) {
    const a = (s.lights || []).map((l) => ({ id: l.id, genre: "lumiere", nom: l.name, seul: !!l.seul, texte: texteLumiere(l), l: l }));
    (s.equipements || []).forEach((x) => {
      let e = a.find((y) => y.id === x.id);
      if (!e) { e = { id: x.id, genre: "equipement", nom: x.nom || x.id, seul: false, lignes: [] }; a.push(e); }
      e.lignes.push(x); if (x.seul) e.seul = true;
    });
    // V2.5 étape appareils-visibles : appareil masqué absent de l'éditeur (le serveur garde ses lignes dans la scène)
    for (let i = a.length - 1; i >= 0; i--) if (APP.appareilMasque && APP.appareilMasque(a[i].id)) a.splice(i, 1);
    a.forEach((e) => { if (e.lignes) e.texte = e.lignes.filter((x) => !mq(x.element, x.cap)).map((x) => (x.libelle && x.cap !== "onoff" ? x.libelle + " " : "") + (x.texte || "")).join(" · "); });
    return a;
  }
  function piece(id) { const c = cands && cands.find((x) => x.id === id); return c ? c.piece : ""; }
  // Valeur lisible d'une ligne choisie à la main (comme texteScene de core/appareils.mjs)
  function texteValeur(k, v) {
    const su = k.unite ? " " + k.unite : "";
    if (typeof v === "boolean") return v ? "ON" : "OFF";
    if (v && typeof v === "object" && "bas" in v) return v.bas + "–" + v.haut + su;
    if (v && typeof v === "object") return "Couleur";
    const o = (k.options || []).find((x) => x.code === v);
    return o ? o.libelle : String(v) + (typeof v === "number" ? su : "");
  }
  function texteManuel(a, c) {
    if (a.genre === "lumiere") return texteLumiere(Object.assign({ id: a.id, seul: a.seul }, a.m));
    return a.m.filter((x) => !a.seul || estSeul(c, x)).map((x) => { const k = capDe(c, x); return (k.libelle && x.cap !== "onoff" ? k.libelle + " " : "") + texteValeur(k, x.valeur); }).join(" · ");
  }
  const capDe = (c, x) => (c.caps || []).find((k) => k.element === x.element && k.cap === x.cap) || { cap: x.cap };
  // ON/OFF seul d'un équipement : ses ON/OFF, sinon son mode (seulement de modules/scenarios.mjs)
  function estSeul(c, x) { const on = (c.caps || []).some((k) => k.cap === "onoff"); return on ? x.cap === "onoff" : x.cap === "mode"; }

  // Changements non enregistrés : la scène (nom, fondu, appareils, valeurs), et le réglage en cours d'un appareil
  const photo = () => JSON.stringify([B.name, !!B.hub, B.transition, B.appareils.map((a) => [a.id, a.seul, a.m || null])]);
  const regleModifie = () => vue === "reglage" && !!RG && (RG.seulTouche || Object.keys(RG.touche).length > 0);

  APP.sceneEditeur = {
    direct: () => !!direct,
    ouvrir: function (s, ids) {
      if (direct) { APP.banner("Terminez d'abord le réglage en direct (barre en bas de l'écran).", "warn"); return; }
      B = s ? { id: s.id, name: s.name, transition: s.transition || 0, appareils: depuisScene(s) } : { id: null, hub: false, name: "", transition: 0, appareils: [] };
      (ids || []).forEach((id) => { const d = APP.find(APP.devices || [], id); if (d && !B.appareils.some((x) => x.id === id)) B.appareils.push({ id: id, genre: "lumiere", nom: d.name, seul: false, texte: "État actuel" }); });
      vue = "main"; envoi = false; sansNom = false; chercheS = "";
      eqs = null; choisis = {};
      F = APP.stCompte.fenetre(s ? "Scène « " + s.name + " »" : "Nouvelle scène", () => { F = null; retirerLampe(); });
      F.corps.parentNode.classList.add("se-panel");
      APP.guide.poser(F.corps, s ? "scene-reglages" : "scene-creer");
      const avant = photo();
      F.modifie = () => !envoi && (photo() !== avant || regleModifie());
      rendre();
      APP.api("GET", "/api/scenarios/candidats", null, (err, d) => {
        if (err || !d || !Array.isArray(d.appareils)) { cands = cands || []; if (F && vue === "ajout") rendre(); return; }
        cands = d.appareils; if (F) rendre();
      });
    },
  };

  function rendre() {
    if (!F) return;
    const c = F.corps;
    c.replaceChildren();
    if (vue === "ajout") return rendreAjout(c);
    if (vue === "reglage") return rendreReglage(c);
    const nom = el("input", "se-nom"); nom.type = "text"; nom.maxLength = 40; nom.value = B.name; nom.placeholder = "Nom de la scène"; nom.setAttribute("aria-label", "Nom de la scène");
    const faux = el("div", "se-nomerr", "Donnez un nom à la scène."); faux.id = "seNomErr"; faux.setAttribute("role", "alert");
    const dire = () => { faux.classList.toggle("hidden", !sansNom); if (sansNom) { nom.setAttribute("aria-invalid", "true"); nom.setAttribute("aria-describedby", "seNomErr"); } else { nom.removeAttribute("aria-invalid"); nom.removeAttribute("aria-describedby"); } };
    nom.oninput = () => { B.name = nom.value; if (sansNom && B.name.trim()) { sansNom = false; dire(); } };
    c.appendChild(el("div", "se-lbl", "Nom")); c.appendChild(nom); c.appendChild(faux); dire();
    if (!B.id && APP.admin() && APP.hubScenes && APP.hubScenes.creation.length) {
      c.appendChild(el("div", "se-lbl", "Enregistrer dans"));
      const ou = el("div", "se-fondus se-ou");
      [[false, "Domowa"], [true, "Le hub"]].forEach((x) => { const b = bouton("se-fondu" + (B.hub === x[0] ? " sel" : ""), x[1], () => { B.hub = x[0]; rendre(); }); b.setAttribute("aria-pressed", B.hub === x[0] ? "true" : "false"); ou.appendChild(b); });
      c.appendChild(ou);
      if (B.hub) c.appendChild(el("div", "se-note se-hubnote", "La scène est créée dans le hub et marche sans Domowa. Appareils du hub seulement, sans fondu enregistré. Pour la modifier ou la supprimer ensuite : application du hub."));
    }
    if (!B.hub) c.appendChild(el("div", "se-lbl", "Fondu des lampes"));
    const fr = el("div", "se-fondus"), liste = FONDUS.indexOf(B.transition) < 0 ? FONDUS.concat([B.transition]).sort((x, y) => x - y) : FONDUS;
    liste.forEach((t) => { const b = bouton("se-fondu" + (B.transition === t ? " sel" : ""), t ? t + " s" : "Aucun", () => { B.transition = t; rendre(); }); b.setAttribute("aria-pressed", B.transition === t ? "true" : "false"); fr.appendChild(b); });
    if (!B.hub) c.appendChild(fr);
    c.appendChild(el("div", "se-lbl", "Appareils (" + B.appareils.length + ")"));
    const box = el("div", "se-apps");
    if (!B.appareils.length) box.appendChild(el("div", "se-note", "Aucun appareil : ajoutez-en."));
    // V2.6 étape scenes-selection : case de sélection (toute la ligne), puis « Régler (N) » pour les appareils choisis
    B.appareils.forEach((a) => {
      const r = el("label", "se-app se-choix"), t = el("div", "se-txt"), cb = el("input");
      r.setAttribute("data-id", a.id);
      cb.type = "checkbox"; cb.checked = !!choisis[a.id]; cb.setAttribute("aria-label", "Choisir " + a.nom);
      cb.onchange = () => { if (cb.checked) choisis[a.id] = true; else delete choisis[a.id]; majSel(); };
      r.appendChild(cb);
      if (a.l) { const p = el("span", "se-pt"); p.style.background = APP.colorOf(a.l.on, a.l.mode, a.l.hue, a.l.sat, a.l.kelvin); r.appendChild(p); }
      t.appendChild(el("div", "se-n", a.nom)); t.appendChild(el("div", "se-v", (piece(a.id) ? piece(a.id) + " · " : "") + (a.seul ? "ON/OFF seul · " : "") + (a.texte || "État actuel")));
      r.appendChild(t);
      const x = bouton("se-ret", "×", (e) => { e.preventDefault(); delete choisis[a.id]; B.appareils = B.appareils.filter((y) => y !== a); rendre(); });
      x.setAttribute("aria-label", "Retirer " + a.nom); r.appendChild(x);
      box.appendChild(r);
    });
    c.appendChild(box);
    const sb = el("div", "se-selbar"), tout = bouton("b-small se-tout", "", () => {
      const t2 = !B.appareils.every((a) => choisis[a.id]);
      choisis = {}; if (t2) B.appareils.forEach((a) => { choisis[a.id] = true; });
      rendre();
    });
    const rg = bouton("b-main se-regl", "", () => { const l = B.appareils.filter((a) => choisis[a.id]); if (l.length) ouvrirReglage(l); });
    function majSel() {
      const n = B.appareils.filter((a) => choisis[a.id]).length;
      tout.textContent = n && n === B.appareils.length ? "Aucun" : "Tout choisir";
      rg.textContent = n ? "Régler (" + n + ")" : "Régler";
      rg.disabled = !n;
    }
    if (B.appareils.length) { sb.appendChild(tout); sb.appendChild(rg); c.appendChild(sb); majSel(); }
    c.appendChild(bouton("se-ajout", "+ Ajouter des appareils", () => { vue = "ajout"; chercheS = ""; rendre(); }));
    c.appendChild(el("div", "se-note", "Cochez des appareils puis « Régler » : leurs valeurs pour la scène se choisissent avec leurs commandes habituelles, sans les changer maintenant (appareils identiques : une seule commande pour tous). Un appareil sans réglage garde son état actuel à l'enregistrement. « Régler en direct » applique la scène et ferme cette fenêtre : réglez les appareils avec les commandes habituelles, puis « Enregistrer » dans la barre en bas."));
    const pied = el("div", "se-pied");
    pied.appendChild(bouton("b-small se-direct", "Régler en direct", reglerDirect));
    const ok = bouton("b-main se-ok", envoi ? "Enregistrement…" : "Enregistrer", () => enregistrer(false));
    if (envoi) ok.setAttribute("aria-busy", "true");
    pied.appendChild(ok);
    c.appendChild(pied);
  }

  // Étape audit-fin (demande du 30/12) : enregistrement sans nom, dit aussi sous le champ, qui prend le focus
  function demanderNom() {
    sansNom = true; rendre();
    const n = F && F.corps.querySelector(".se-nom"); if (n) { n.focus({ preventScroll: true }); n.scrollIntoView({ block: "center" }); }
    APP.banner("Donnez un nom à la scène.", "warn");
  }

  function rendreAjout(c) {
    c.appendChild(APP.retour(() => { vue = "main"; rendre(); }));
    if (!cands) { c.appendChild(el("div", "se-note", "Chargement des appareils…")); return; }
    if (!cands.length) { c.appendChild(el("div", "se-note", "Aucun appareil disponible (hub injoignable ?).")); return; }
    const pieces = [];
    cands.forEach((x) => { if (pieces.indexOf(x.piece) < 0) pieces.push(x.piece); });
    pieces.sort((a, b) => (a === "Autres") - (b === "Autres") || a.localeCompare(b, "fr"));
    // Étape audit-fin : champ « Chercher » de « Tous les appareils » (nom ou pièce) ; les lignes sont masquées, jamais recréées (cases, focus et clavier gardés)
    const champ = el("input", "se-nom se-cherche"), rien = el("div", "se-note hidden", "Aucun appareil ne correspond."), lignes = [], titres = {};
    champ.type = "search"; champ.placeholder = "Chercher"; champ.autocomplete = "off"; champ.spellcheck = false; champ.value = chercheS; champ.setAttribute("aria-label", "Chercher un appareil"); champ.setAttribute("enterkeyhint", "search");
    const filtrer = () => {
      const vus = {}; chercheS = champ.value;
      lignes.forEach((l) => { const v = APP.correspond(l.x.nom + " " + l.x.piece, chercheS); l.lab.classList.toggle("hidden", !v); if (v) vus[l.x.piece] = true; });
      pieces.forEach((p) => titres[p].classList.toggle("hidden", !vus[p]));
      rien.classList.toggle("hidden", Object.keys(vus).length > 0);
    };
    champ.oninput = filtrer; champ.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); champ.blur(); } };
    c.appendChild(champ); c.appendChild(rien);
    pieces.forEach((p) => {
      titres[p] = el("div", "se-piece", p); c.appendChild(titres[p]);
      cands.filter((x) => x.piece === p).forEach((x) => {
        const lab = el("label", "se-cand"), cb = el("input");
        cb.type = "checkbox"; cb.checked = B.appareils.some((a) => a.id === x.id);
        cb.onchange = () => {
          if (cb.checked) { if (!B.appareils.some((a) => a.id === x.id)) B.appareils.push({ id: x.id, genre: x.genre, nom: x.nom, seul: false, texte: "État actuel" }); }
          else B.appareils = B.appareils.filter((a) => a.id !== x.id);
        };
        lab.appendChild(cb); lab.appendChild(el("span", "", x.nom));
        c.appendChild(lab); lignes.push({ x: x, lab: lab });
      });
    });
    filtrer();
    const pied = el("div", "se-pied");
    pied.appendChild(bouton("b-main se-fin", "Terminé", () => { vue = "main"; rendre(); }));
    c.appendChild(pied);
  }

  // Sous-écran « Régler » (appareils choisis) : brouillons par appareil (gardés à « Terminé » pour les seuls appareils touchés, perdus par la flèche, après confirmation si un réglage a été touché)
  function ouvrirReglage(liste) {
    const tous = liste.every((a) => a.seul);
    RG = { sel: liste, br: {}, touche: {}, seul: tous, seulTouche: false };
    vue = "reglage"; rendre();
  }
  function depart(a, c) {
    if (a.genre === "lumiere") {
      const e = a.m || (a.l && a.texte !== "État actuel" ? a.l : null) || c.reglable.etat || { on: true };
      const o = { on: !!e.on };
      ["level", "mode", "hue", "sat", "kelvin"].forEach((k) => { if (e[k] !== undefined) o[k] = e[k]; });
      return o;
    }
    const k0 = (k) => (k.type === "booleen" ? false : k.type === "choix" ? ((k.options || [])[0] || {}).code : k.type === "plage" ? { bas: k.min !== null ? k.min : 18, haut: k.max !== null ? k.max : 24 } : k.type === "couleur" ? { hue: 0, sat: 1 } : k.min !== null ? k.min : 0);
    return (c.caps || []).map((k) => {
      const m = a.m && a.m.find((x) => x.element === k.element && x.cap === k.cap), l = a.lignes && a.texte !== "État actuel" && a.lignes.find((x) => x.element === k.element && x.cap === k.cap);
      const v = m ? m.valeur : l ? l.valeur : k.valeur !== null && k.valeur !== undefined ? k.valeur : k0(k);
      return { element: k.element, cap: k.cap, valeur: v && typeof v === "object" ? Object.assign({}, v) : v };
    });
  }
  const seulDe = (a) => (RG.seulTouche ? RG.seul : a.seul);
  // Signature d'un équipement : famille et capacités gardées (dans l'ordre), avec leurs bornes et options ; même signature = mêmes cartes, une seule série pour tous
  function signature(cd, reel) {
    return JSON.stringify([APP.equipements.famille(reel), (cd.caps || []).map((k) => [k.cap, k.type, k.min, k.max, k.pas, (k.options || []).map((o) => o.code)])]);
  }
  // Équipement de brouillon d'un groupe : le premier équipement réel (GET /api/equipements), valeurs de son brouillon, joignable ; une écriture (eq.brouillon, APP.cartes.ecrire)
  // va dans le brouillon de chaque membre, à la même capacité (même rang dans ses capacités gardées) ; capacité qu'une scène ne garde pas, ou hors ON/OFF seul : refusée, bandeau
  function eqBrouillon(groupe) {
    const g0 = groupe[0], reel = g0.reel, e = JSON.parse(JSON.stringify(reel)), b0 = RG.br[g0.a.id];
    e.id = reel.id + "#scene"; e.joignable = true; e.absent = false;
    if (groupe.length > 1) e.nom = groupe.map((g) => g.a.nom).join(", ");
    e.capacites = (e.capacites || []).map((k) => {
      const x = b0.find((y) => y.element === String(k.element) && y.cap === k.cap);
      return Object.assign(k, { disponible: true }, x ? { valeur: x.valeur } : {});
    });
    e.brouillon = (c, valeur, o) => { // o.apres : suite d'une carte qui envoie plusieurs réglages l'un après l'autre (« Appliquer » du chauffage)
      const i = (g0.cd.caps || []).findIndex((k) => k.element === String(c.element) && k.cap === c.cap);
      if (i < 0) { APP.banner("« " + (c.libelle || c.cap) + " » n'est pas gardé dans une scène.", "warn"); return false; }
      if (groupe.some((g) => seulDe(g.a) && !estSeul(g.cd, g.cd.caps[i]))) { APP.banner("« ON/OFF seul » : seul ON/OFF est gardé.", "warn"); return false; }
      groupe.forEach((g) => {
        const k = g.cd.caps[i], x = k && RG.br[g.a.id].find((y) => y.element === k.element && y.cap === k.cap);
        if (!x) return;
        x.valeur = valeur && typeof valeur === "object" ? Object.assign({}, valeur) : valeur;
        RG.touche[g.a.id] = true;
      });
      if (o && o.apres) o.apres();
      rendre();
      return true;
    };
    return e;
  }
  // Lampes et prises choisies : le panneau des lumières (APP.reglages, sections réunies d'après APP.panneauCaps), chaque réglage posé dans le brouillon de toutes
  function lampesBrouillon(lampes) {
    const ids = lampes.map((l) => l.a.id), caps = APP.panneauCaps(ids) || ["onoff"], seul = lampes.every((l) => seulDe(l.a));
    const liste = seul ? caps.filter((k) => k === "onoff") : caps;
    const lo = Math.min.apply(null, lampes.map((l) => l.cd.reglable.tempLo)), hi = Math.max.apply(null, lampes.map((l) => l.cd.reglable.tempHi));
    const tous = (f) => { lampes.forEach((l) => { f(RG.br[l.a.id], l.cd.reglable); RG.touche[l.a.id] = true; }); peindreOn(); };
    const R = APP.reglages({
      caps: liste, onoff: true, differe: false, titre: false, actif: () => true, kelvin: [lo, hi],
      niveau: (P) => tous((m) => { m.on = true; m.level = P.level; }),
      blanc: (P) => tous((m) => { m.on = true; m.mode = "temperature"; m.kelvin = P.kelvin; }),
      couleur: (P) => tous((m) => { m.on = true; m.mode = "color"; m.hue = P.hue; m.sat = P.sat / 100; }),
      // ON d'une lampe sans valeurs (OFF au départ) : celles que montre le panneau, ce qui se voit est ce qui est gardé
      on: (v) => tous((m, r) => {
        m.on = v;
        if (!v) return;
        if (m.level === undefined && r.canDim) m.level = P.level;
        if (!m.mode && P.mode === "color" && r.canColor) { m.mode = "color"; m.hue = P.hue; m.sat = P.sat / 100; }
        else if (!m.mode && r.canTemp) { m.mode = "temperature"; m.kelvin = Math.max(r.tempLo, Math.min(r.tempHi, P.kelvin)); }
      }),
    });
    const P = R.P, N = R.N, m0 = RG.br[ids[0]];
    if (typeof m0.level === "number") P.level = Math.max(1, Math.min(100, Math.round(m0.level)));
    if (liste.indexOf("blanc") >= 0 && liste.indexOf("couleur") >= 0) P.mode = m0.mode === "color" ? "color" : "temperature";
    if (typeof m0.hue === "number") P.hue = Math.round(m0.hue) % 360;
    if (typeof m0.sat === "number") P.sat = Math.min(100, Math.round(m0.sat * 100));
    if (typeof m0.kelvin === "number") P.kelvin = Math.round(m0.kelvin);
    const on = () => ids.filter((id) => RG.br[id].on === true).length;
    N.lit = () => on() > 0;
    function peindreOn() { if (N.bOn) { const n = on(); N.bOn.className = "q-seg" + (n === ids.length ? " sel on" : ""); N.bOff.className = "q-seg" + (!n ? " sel off" : ""); } R.peindre(); }
    peindreOn();
    lampeR = R;
    const w = el("div", "eq-lumiere se-lampe"); w.appendChild(R.root);
    return w;
  }
  function retirerLampe() { if (lampeR && APP.reglagesRetirer) APP.reglagesRetirer(lampeR); lampeR = null; }
  function rendreReglage(c) {
    const sel = RG.sel;
    retirerLampe();
    c.appendChild(APP.retour(() => APP.siModifie(regleModifie(), () => { vue = "main"; RG = null; rendre(); })));
    c.appendChild(el("div", "se-rtitre", sel.length > 1 ? sel.length + " appareils" : sel[0].nom));
    if (!cands) { c.appendChild(el("div", "se-note", "Chargement des appareils…")); return; }
    const items = sel.map((a) => ({ a: a, cd: cands.find((x) => x.id === a.id) }));
    if (items.some((x) => x.cd && x.cd.genre === "equipement") && !eqs) { c.appendChild(el("div", "se-note", "Chargement des appareils…")); chargerEqs(); return; }
    items.forEach((x) => { if (x.cd && x.cd.genre === "equipement") x.reel = eqs.find((e) => e.id === x.a.id); });
    const ok = items.filter((x) => x.cd && (x.cd.genre === "lumiere" || ((x.cd.caps || []).length && x.reel))), hors = items.filter((x) => ok.indexOf(x) < 0);
    ok.forEach((x) => { if (!RG.br[x.a.id]) RG.br[x.a.id] = depart(x.a, x.cd); });
    // ON/OFF seul (toute la sélection ; demande du 23/12 : interrupteur vert en tête) : garder seulement ON ou OFF, sans luminosité, couleur ni réglage ;
    // sélection mélangée et rien touché : interrupteur OFF, chacun garde le sien jusqu'à un appui
    const actif = RG.seul && (RG.seulTouche || sel.every((a) => a.seul)), seul = el("button", "se-seulbox"), it = el("span", "tl-inter" + (actif ? " on" : ""));
    seul.type = "button"; seul.setAttribute("role", "switch"); seul.setAttribute("aria-checked", actif ? "true" : "false");
    const tx = el("span", "se-seultxt");
    tx.appendChild(el("span", "se-n", "ON/OFF seul"));
    tx.appendChild(el("span", "se-v", actif ? "La scène allume ou éteint, sans toucher aux autres réglages." : "La scène impose aussi les valeurs choisies ci-dessous."));
    it.setAttribute("aria-hidden", "true"); it.appendChild(el("span", "tl-bille"));
    seul.appendChild(tx); seul.appendChild(it);
    seul.onclick = () => { RG.seul = !actif; RG.seulTouche = true; rendre(); };
    c.appendChild(seul);
    const lampes = ok.filter((x) => x.cd.genre === "lumiere");
    if (lampes.length) {
      if (lampes.length > 1 || ok.length > 1) c.appendChild(el("div", "se-lbl", lampes.map((l) => l.a.nom).join(", ")));
      c.appendChild(lampesBrouillon(lampes));
    }
    const groupes = [], parSig = {};
    ok.filter((x) => x.cd.genre === "equipement").forEach((x) => { const k = signature(x.cd, x.reel); if (!parSig[k]) { parSig[k] = []; groupes.push(parSig[k]); } parSig[k].push(x); });
    groupes.forEach((g) => {
      if (ok.length > 1) c.appendChild(el("div", "se-lbl", g.map((x) => x.a.nom).join(", ")));
      // ON/OFF seul (demande du 23/12 : « il ne sert à rien d'afficher les réglages des autres capacités ») : seulement la commande gardée (ON/OFF, sinon le mode), widget commun
      let box;
      if (g.every((x) => seulDe(x.a))) {
        const e = eqBrouillon(g), ks = (e.capacites || []).filter((k) => (g[0].cd.caps || []).some((y) => y.element === String(k.element) && y.cap === k.cap && estSeul(g[0].cd, y)));
        box = ks.length ? el("div", "eq-carte") : null;
        ks.forEach((k) => box.appendChild(APP.cartes.reglage(e, k)));
      } else box = APP.equipements && APP.equipements.commandes(eqBrouillon(g), rendre);
      c.appendChild(box || el("div", "se-note", g.every((x) => seulDe(x.a)) ? "Ni ON/OFF ni mode : rien n'est gardé pour cet appareil en « ON/OFF seul »." : "Aucune commande à régler pour cet appareil."));
    });
    if (hors.length) c.appendChild(el("div", "se-note", (hors.length > 1 ? "Injoignables" : "Injoignable") + " : " + hors.map((x) => x.a.nom).join(", ") + ". Réglage impossible pour l'instant : la scène garde leurs valeurs."));
    c.appendChild(el("div", "se-note", "Mêmes commandes que les appareils : les valeurs sont gardées dans la scène et appliquées quand elle est lancée. Les appareils ne changent pas maintenant."));
    const pied = el("div", "se-pied");
    pied.appendChild(bouton("b-main se-fin", "Terminé", () => {
      sel.forEach((a) => {
        const cd = cands.find((x) => x.id === a.id);
        if (RG.seulTouche) a.seul = RG.seul;
        if (RG.touche[a.id] && RG.br[a.id]) { a.m = RG.br[a.id]; if (a.genre === "lumiere") a.l = Object.assign({ id: a.id }, a.m); }
        a.texte = a.m && cd ? texteManuel(a, cd) : RG.seulTouche ? "État actuel" : a.texte;
      });
      RG = null; retirerLampe();
      vue = "main"; rendre();
    }));
    c.appendChild(pied);
  }
  // Équipements réels (leurs commandes et leur famille), lus à l'ouverture du premier « Régler » d'un équipement
  function chargerEqs() {
    if (eqsEnCours) return;
    eqsEnCours = true;
    APP.api("GET", "/api/equipements", null, (err, d) => {
      eqsEnCours = false;
      eqs = !err && d && Array.isArray(d.equipements) ? d.equipements : [];
      if (F && vue === "reglage") rendre();
    });
  }

  // Appareils qui ne sont pas sur le hub (scène à créer dans le hub) ; inconnus des candidats : laissés au serveur
  const horsHub = () => (B.hub ? B.appareils.filter((a) => { const c = cands && cands.find((x) => x.id === a.id); return c && c.source && APP.hubScenes.creation.indexOf(c.source) < 0; }) : []);
  function charge(sansValeurs) {
    const g = (k) => B.appareils.filter((a) => a.genre === k).map((a) => a.id);
    const p = { name: B.name.trim(), ids: g("lumiere"), equipements: g("equipement"), transition: B.transition, seul: B.appareils.filter((a) => a.seul).map((a) => a.id) };
    const m = B.appareils.filter((a) => a.m);
    if (!sansValeurs && m.length) p.valeurs = {
      lights: m.filter((a) => a.genre === "lumiere").map((a) => Object.assign({ id: a.id }, a.m)),
      equipements: m.filter((a) => a.genre === "equipement").reduce((t, a) => t.concat(a.m.map((x) => ({ id: a.id, element: x.element, cap: x.cap, valeur: x.valeur }))), []),
    };
    return p;
  }
  // tout : capture de l'état actuel de tous les appareils (fin d'un réglage en direct) ; sinon seulement des ajoutés et des « ON/OFF seul » changés (serveur)
  function enregistrer(tout, fini) {
    const p = charge(tout); // fin d'un réglage en direct : l'état réel, jamais les valeurs choisies avant
    if (!p.name) { demanderNom(); return; }
    if (!p.ids.length && !p.equipements.length) { APP.banner("Ajoutez au moins un appareil.", "warn"); return; }
    const hors = horsHub();
    if (hors.length) { APP.banner("Pas sur le hub, à retirer (ou enregistrez dans Domowa) : " + hors.map((a) => a.nom).join(", ") + ".", "warn"); return; }
    if (envoi) return;
    envoi = true; rendre();
    if (B.hub) { creerDansHub(p, fini); return; }
    if (B.id) p.capturer = tout ? true : [];
    APP.api("POST", B.id ? "/api/scenarios/" + B.id + "/modifier" : "/api/scenarios", p, (err, r) => {
      envoi = false;
      if (err || !r) { APP.banner(err || "Réponse inattendue.", "err"); rendre(); if (fini) fini(false); return; }
      APP.scenes = r.scenarios; APP.renderScenes();
      APP.banner("Scène « " + p.name + " » enregistrée.", "ok");
      if (F) F.fermer();
      if (fini) fini(true);
    });
  }

  function creerDansHub(p, fini) {
    delete p.transition;
    APP.api("POST", "/api/scenes-hub/creer", p, (err, r) => {
      envoi = false;
      if (err || !r) { APP.banner(err || "Réponse inattendue.", "err"); rendre(); if (fini) fini(false); return; }
      APP.prendreScenesHub(r);
      const sans = (r.ignores || []).map((x) => x.nom + (x.libelle ? " · " + x.libelle : "")), nom = "Scène « " + p.name + " »";
      if (!r.cree || !r.cree.id) APP.banner(nom + " envoyée au hub, mais il ne la montre pas encore. Si elle n'apparaît pas : Guide, « Scène créée dans le hub ».", "warn");
      else if (sans.length) APP.banner(nom + " créée dans le hub, sans : " + sans.join(", ") + " (le hub ne sait pas les garder).", "warn");
      else APP.banner(nom + " créée dans le hub." + (r.execution === false ? " Les scènes du hub sont masquées ici." : ""), "ok");
      if (F) F.fermer();
      if (fini) fini(true);
    });
  }

  // Réglage en direct : instantané d'abord (pour Annuler), puis la scène enregistrée appliquée (nouvelle scène : rien), puis la barre
  function reglerDirect() {
    const p = charge(true);
    if (!p.name) { demanderNom(); return; }
    if (!p.ids.length && !p.equipements.length) { APP.banner("Ajoutez au moins un appareil.", "warn"); return; }
    if (envoi) return;
    envoi = true; rendre();
    APP.api("POST", "/api/scenarios/instantane", { ids: p.ids, equipements: p.equipements }, (err, snap) => {
      envoi = false;
      if (err || !snap) { APP.banner(err || "Réponse inattendue.", "err"); rendre(); return; }
      direct = { snap: snap };
      if (F) F.fermer();
      montrerBarre();
      if (!B.id) return;
      APP.api("POST", "/api/scenarios/" + B.id + "/apply", null, (e2, r) => {
        if (e2 && !(r && r.failed)) APP.banner(e2, "err");
        APP.render(); // refus : bandeau de prevision.js
      });
    });
  }
  function montrerBarre() {
    if (barre) barre.remove();
    barre = el("div", "se-barre");
    barre.setAttribute("role", "region"); barre.setAttribute("aria-label", "Réglage en direct de la scène");
    barre.appendChild(el("div", "se-btxt", "« " + B.name.trim() + " » : réglez les appareils, puis Enregistrer."));
    barre.appendChild(bouton("b-small se-bann", "Annuler", annulerDirect));
    barre.appendChild(bouton("b-main se-benr", "Enregistrer", () => {
      if (envoi) return;
      enregistrer(true, (ok) => { if (ok) finDirect(); });
    }));
    document.body.appendChild(barre);
  }
  function finDirect() { direct = null; if (barre) { barre.remove(); barre = null; } }
  function annulerDirect() {
    if (envoi || !direct) return;
    envoi = true;
    APP.api("POST", "/api/scenarios/jouer", direct.snap, (err, r) => {
      envoi = false;
      if (r && r.devices) { APP.recevoir(r.devices); APP.render(); }
      if (err && !(r && r.failed)) { APP.banner(err, "err"); return; } // la barre reste : réessayer
      finDirect();
      APP.bilan(r, "Appareils remis comme avant.");
    });
  }
})();
// FIN
