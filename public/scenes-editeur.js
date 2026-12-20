// @zone scenarios | Éditeur de scène (V2.4 étape scenes-editeur ; règle « Scènes » de .claude/rules/scenes.md ; préfixe se-) : fenêtre « Scène » (cadre sc- de APP.stCompte.fenetre) : nom, fondu,
// appareils (ON/OFF seul, retirer), « + Ajouter des appareils » (sous-écran par pièce, GET /api/scenarios/candidats), Enregistrer (POST /api/scenarios ou /api/scenarios/:id/modifier) ;
// « Régler en direct » (comme le mode Live Edit de Home Assistant) : instantané (POST /api/scenarios/instantane), scène appliquée, fenêtre fermée et barre .se-barre sur toutes les vues :
// réglages faits avec les commandes habituelles ; Enregistrer = état actuel de tous les appareils de la scène capturé ; Annuler = instantané rejoué (POST /api/scenarios/jouer).
// V2.6 étape scenes-reglages (demandes du 19/12) : « Régler » sur chaque appareil = sous-écran avec les MÊMES commandes que l'appareil (lampe et prise : panneau des lumières
// APP.reglages ; équipement : APP.equipements.commandes sur un équipement de brouillon, eq.brouillon de APP.cartes.ecrire), valeurs gardées dans la scène sans toucher à l'appareil ;
// envoyées dans valeurs de l'enregistrement (jamais à la fin d'un réglage en direct, qui capture l'état réel).
// APP.sceneEditeur {ouvrir(scene | null, ids sélectionnés), direct()}.
(function () {
  const el = APP.el;
  const FONDUS = [0, 1, 3, 5, 10, 30, 60];
  let B = null, F = null, vue = "main", cands = null, envoi = false, direct = null, barre = null, cur = null, brouillon = null, lampeR = null, eqs = null, eqsEnCours = false;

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

  APP.sceneEditeur = {
    direct: () => !!direct,
    ouvrir: function (s, ids) {
      if (direct) { APP.banner("Terminez d'abord le réglage en direct (barre en bas de l'écran).", "warn"); return; }
      B = s ? { id: s.id, name: s.name, transition: s.transition || 0, appareils: depuisScene(s) } : { id: null, name: "", transition: 0, appareils: [] };
      (ids || []).forEach((id) => { const d = APP.find(APP.devices || [], id); if (d && !B.appareils.some((x) => x.id === id)) B.appareils.push({ id: id, genre: "lumiere", nom: d.name, seul: false, texte: "État actuel" }); });
      vue = "main"; envoi = false;
      eqs = null;
      F = APP.stCompte.fenetre(s ? "Scène « " + s.name + " »" : "Nouvelle scène", () => { F = null; retirerLampe(); });
      F.corps.parentNode.classList.add("se-panel");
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
    nom.oninput = () => { B.name = nom.value; };
    c.appendChild(el("div", "se-lbl", "Nom")); c.appendChild(nom);
    c.appendChild(el("div", "se-lbl", "Fondu des lampes"));
    const fr = el("div", "se-fondus"), liste = FONDUS.indexOf(B.transition) < 0 ? FONDUS.concat([B.transition]).sort((x, y) => x - y) : FONDUS;
    liste.forEach((t) => { const b = bouton("se-fondu" + (B.transition === t ? " sel" : ""), t ? t + " s" : "Aucun", () => { B.transition = t; rendre(); }); b.setAttribute("aria-pressed", B.transition === t ? "true" : "false"); fr.appendChild(b); });
    c.appendChild(fr);
    c.appendChild(el("div", "se-lbl", "Appareils (" + B.appareils.length + ")"));
    const box = el("div", "se-apps");
    if (!B.appareils.length) box.appendChild(el("div", "se-note", "Aucun appareil : ajoutez-en."));
    B.appareils.forEach((a) => {
      const r = el("div", "se-app"), t = el("div", "se-txt");
      r.setAttribute("data-id", a.id);
      if (a.l) { const p = el("span", "se-pt"); p.style.background = APP.colorOf(a.l.on, a.l.mode, a.l.hue, a.l.sat, a.l.kelvin); r.appendChild(p); }
      t.appendChild(el("div", "se-n", a.nom)); t.appendChild(el("div", "se-v", (piece(a.id) ? piece(a.id) + " · " : "") + (a.texte || "État actuel")));
      r.appendChild(t);
      const rg = bouton("se-seul se-regl", "Régler", () => ouvrirReglage(a));
      rg.setAttribute("aria-label", "Régler " + a.nom + " pour la scène"); r.appendChild(rg);
      const s = bouton("se-seul" + (a.seul ? " sel" : ""), "ON/OFF seul", () => {
        a.seul = !a.seul;
        const c = cands && cands.find((x) => x.id === a.id);
        a.texte = a.m && c ? texteManuel(a, c) : "État actuel";
        rendre();
      });
      s.setAttribute("aria-pressed", a.seul ? "true" : "false"); s.title = "Garder seulement ON ou OFF, sans les réglages";
      r.appendChild(s);
      const x = bouton("se-ret", "×", () => { B.appareils = B.appareils.filter((y) => y !== a); rendre(); });
      x.setAttribute("aria-label", "Retirer " + a.nom); r.appendChild(x);
      box.appendChild(r);
    });
    c.appendChild(box);
    c.appendChild(bouton("se-ajout", "+ Ajouter des appareils", () => { vue = "ajout"; rendre(); }));
    c.appendChild(el("div", "se-note", "« Régler » choisit les valeurs d'un appareil pour la scène, sans le changer maintenant. Un appareil ajouté sans réglage garde son état actuel à l'enregistrement. « Régler en direct » applique la scène et ferme cette fenêtre : réglez les appareils avec les commandes habituelles, puis « Enregistrer » dans la barre en bas."));
    const pied = el("div", "se-pied");
    pied.appendChild(bouton("b-small se-direct", "Régler en direct", reglerDirect));
    const ok = bouton("b-main se-ok", envoi ? "Enregistrement…" : "Enregistrer", () => enregistrer(false));
    if (envoi) ok.setAttribute("aria-busy", "true");
    pied.appendChild(ok);
    c.appendChild(pied);
  }

  function rendreAjout(c) {
    c.appendChild(bouton("b-small hb-retour sc-retour", "← Retour", () => { vue = "main"; rendre(); }));
    if (!cands) { c.appendChild(el("div", "se-note", "Chargement des appareils…")); return; }
    if (!cands.length) { c.appendChild(el("div", "se-note", "Aucun appareil disponible (hub injoignable ?).")); return; }
    const pieces = [];
    cands.forEach((x) => { if (pieces.indexOf(x.piece) < 0) pieces.push(x.piece); });
    pieces.sort((a, b) => (a === "Autres") - (b === "Autres") || a.localeCompare(b, "fr"));
    pieces.forEach((p) => {
      c.appendChild(el("div", "se-piece", p));
      cands.filter((x) => x.piece === p).forEach((x) => {
        const lab = el("label", "se-cand"), cb = el("input");
        cb.type = "checkbox"; cb.checked = B.appareils.some((a) => a.id === x.id);
        cb.onchange = () => {
          if (cb.checked) { if (!B.appareils.some((a) => a.id === x.id)) B.appareils.push({ id: x.id, genre: x.genre, nom: x.nom, seul: false, texte: "État actuel" }); }
          else B.appareils = B.appareils.filter((a) => a.id !== x.id);
        };
        lab.appendChild(cb); lab.appendChild(el("span", "", x.nom));
        c.appendChild(lab);
      });
    });
    const pied = el("div", "se-pied");
    pied.appendChild(bouton("b-main se-fin", "Terminé", () => { vue = "main"; rendre(); }));
    c.appendChild(pied);
  }

  // Sous-écran « Régler » : brouillon des valeurs (gardées à « Terminé », perdues à « ← Retour »)
  function ouvrirReglage(a) { cur = a; brouillon = null; vue = "reglage"; rendre(); }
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
  // Équipement de brouillon : l'équipement réel (GET /api/equipements), valeurs de la scène à la place des siennes, joignable ; ses commandes écrivent dans le brouillon (eq.brouillon,
  // APP.cartes.ecrire) ; capacité qu'une scène ne garde pas, ou hors ON/OFF seul : refusée, bandeau
  function eqBrouillon(a, cd, reel) {
    const e = JSON.parse(JSON.stringify(reel));
    e.id = reel.id + "#scene"; e.joignable = true; e.absent = false;
    e.capacites = (e.capacites || []).map((k) => {
      const x = brouillon.find((y) => y.element === String(k.element) && y.cap === k.cap);
      return Object.assign(k, { disponible: true }, x ? { valeur: x.valeur } : {});
    });
    e.brouillon = (c, valeur, o) => { // o.apres : suite d'une carte qui envoie plusieurs réglages l'un après l'autre (« Appliquer » du chauffage)
      const x = brouillon.find((y) => y.element === String(c.element) && y.cap === c.cap);
      if (!x) { APP.banner("« " + (c.libelle || c.cap) + " » n'est pas gardé dans une scène.", "warn"); return false; }
      if (a.seul && !estSeul(cd, x)) { APP.banner("« ON/OFF seul » : seul ON/OFF est gardé pour " + a.nom + ".", "warn"); return false; }
      x.valeur = valeur && typeof valeur === "object" ? Object.assign({}, valeur) : valeur;
      if (o && o.apres) o.apres();
      rendre();
      return true;
    };
    return e;
  }
  // Lampe et prise : le panneau des lumières (APP.reglages, sections d'après APP.panneauCaps), réglages gardés dans le brouillon
  function lampeBrouillon(a, cd) {
    const m = brouillon, caps = APP.panneauCaps([a.id]) || ["onoff"], R0 = cd.reglable;
    const liste = a.seul ? caps.filter((k) => k === "onoff") : caps;
    const R = APP.reglages({
      caps: liste, onoff: true, differe: false, titre: false, actif: () => true, kelvin: [R0.tempLo, R0.tempHi],
      niveau: (P) => { m.on = true; m.level = P.level; peindreOn(); },
      blanc: (P) => { m.on = true; m.mode = "temperature"; m.kelvin = P.kelvin; peindreOn(); },
      couleur: (P) => { m.on = true; m.mode = "color"; m.hue = P.hue; m.sat = P.sat / 100; peindreOn(); },
      on: (v) => { m.on = v; peindreOn(); },
    });
    const P = R.P, N = R.N;
    if (typeof m.level === "number") P.level = Math.max(1, Math.min(100, Math.round(m.level)));
    if (liste.indexOf("blanc") >= 0 && liste.indexOf("couleur") >= 0) P.mode = m.mode === "color" ? "color" : "temperature";
    if (typeof m.hue === "number") P.hue = Math.round(m.hue) % 360;
    if (typeof m.sat === "number") P.sat = Math.min(100, Math.round(m.sat * 100));
    if (typeof m.kelvin === "number") P.kelvin = Math.round(m.kelvin);
    N.lit = () => m.on === true;
    function peindreOn() { if (N.bOn) { N.bOn.className = "q-seg" + (m.on ? " sel on" : ""); N.bOff.className = "q-seg" + (!m.on ? " sel off" : ""); } R.peindre(); }
    peindreOn();
    lampeR = R;
    const w = el("div", "eq-lumiere se-lampe"); w.appendChild(R.root);
    return w;
  }
  function retirerLampe() { if (lampeR && APP.reglagesRetirer) APP.reglagesRetirer(lampeR); lampeR = null; }
  function rendreReglage(c) {
    const a = cur, cd = cands && cands.find((x) => x.id === a.id);
    retirerLampe();
    c.appendChild(bouton("b-small hb-retour sc-retour", "← Retour", () => { vue = "main"; brouillon = null; retirerLampe(); rendre(); }));
    c.appendChild(el("div", "se-rtitre", a.nom));
    const injoignable = () => c.appendChild(el("div", "se-note", "Appareil injoignable : réglage impossible pour l'instant. La scène garde ses valeurs."));
    if (!cands) { c.appendChild(el("div", "se-note", "Chargement des appareils…")); return; }
    if (!cd || (cd.genre === "equipement" && !(cd.caps || []).length)) return injoignable();
    if (!brouillon) brouillon = depart(a, cd);
    if (a.genre === "lumiere") c.appendChild(lampeBrouillon(a, cd));
    else {
      if (!eqs) { c.appendChild(el("div", "se-note", "Chargement des appareils…")); chargerEqs(); return; }
      const reel = eqs.find((x) => x.id === a.id), box = reel && APP.equipements && APP.equipements.commandes(eqBrouillon(a, cd, reel), rendre);
      if (!reel) return injoignable();
      if (box) c.appendChild(box); else c.appendChild(el("div", "se-note", "Aucune commande à régler pour cet appareil."));
    }
    c.appendChild(el("div", "se-note", "Mêmes commandes que l'appareil : les valeurs sont gardées dans la scène et appliquées quand elle est lancée. L'appareil ne change pas maintenant."));
    const pied = el("div", "se-pied");
    pied.appendChild(bouton("b-main se-fin", "Terminé", () => {
      a.m = brouillon; brouillon = null; retirerLampe();
      if (a.genre === "lumiere") a.l = Object.assign({ id: a.id }, a.m);
      a.texte = texteManuel(a, cd);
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
    if (!p.name) { APP.banner("Donnez un nom à la scène.", "warn"); return; }
    if (!p.ids.length && !p.equipements.length) { APP.banner("Ajoutez au moins un appareil.", "warn"); return; }
    if (envoi) return;
    envoi = true; rendre();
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

  // Réglage en direct : instantané d'abord (pour Annuler), puis la scène enregistrée appliquée (nouvelle scène : rien), puis la barre
  function reglerDirect() {
    const p = charge(true);
    if (!p.name) { APP.banner("Donnez un nom à la scène.", "warn"); return; }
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
        if (r && r.devices) { APP.devices = r.devices; APP.render(); }
        if (e2 && !(r && r.failed)) APP.banner(e2, "err");
        else if (r && r.failed && r.failed.length) APP.banner("Non appliqué sur : " + r.failed.map((f) => f.name + " (" + f.reason + ")").join(", "), "warn");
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
      if (r && r.devices) { APP.devices = r.devices; APP.render(); }
      if (err && !(r && r.failed)) { APP.banner(err, "err"); return; } // la barre reste : réessayer
      finDirect();
      if (r && r.failed && r.failed.length) APP.banner("Non remis sur : " + r.failed.map((f) => f.name + " (" + f.reason + ")").join(", "), "warn");
      else APP.banner("Appareils remis comme avant.", "ok");
    });
  }
})();
// FIN
