// @zone scenarios | Éditeur de scène (V2.4 étape scenes-editeur ; règle « Scènes » de .claude/rules/scenes.md ; préfixe se-) : fenêtre « Scène » (cadre sc- de APP.stCompte.fenetre) : nom, fondu,
// appareils (ON/OFF seul, retirer), « + Ajouter des appareils » (sous-écran par pièce, GET /api/scenarios/candidats), Enregistrer (POST /api/scenarios ou /api/scenarios/:id/modifier) ;
// « Régler en direct » (comme le mode Live Edit de Home Assistant) : instantané (POST /api/scenarios/instantane), scène appliquée, fenêtre fermée et barre .se-barre sur toutes les vues :
// réglages faits avec les commandes habituelles ; Enregistrer = état actuel de tous les appareils de la scène capturé ; Annuler = instantané rejoué (POST /api/scenarios/jouer).
// APP.sceneEditeur {ouvrir(scene | null, ids sélectionnés), direct()}.
(function () {
  const el = APP.el;
  const FONDUS = [0, 1, 3, 5, 10, 30, 60];
  let B = null, F = null, vue = "main", cands = null, envoi = false, direct = null, barre = null;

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

  APP.sceneEditeur = {
    direct: () => !!direct,
    ouvrir: function (s, ids) {
      if (direct) { APP.banner("Terminez d'abord le réglage en direct (barre en bas de l'écran).", "warn"); return; }
      B = s ? { id: s.id, name: s.name, transition: s.transition || 0, appareils: depuisScene(s) } : { id: null, name: "", transition: 0, appareils: [] };
      (ids || []).forEach((id) => { const d = APP.find(APP.devices || [], id); if (d && !B.appareils.some((x) => x.id === id)) B.appareils.push({ id: id, genre: "lumiere", nom: d.name, seul: false, texte: "État actuel" }); });
      vue = "main"; envoi = false;
      F = APP.stCompte.fenetre(s ? "Scène « " + s.name + " »" : "Nouvelle scène", () => { F = null; });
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
      const s = bouton("se-seul" + (a.seul ? " sel" : ""), "ON/OFF seul", () => { a.seul = !a.seul; a.texte = "État actuel"; rendre(); });
      s.setAttribute("aria-pressed", a.seul ? "true" : "false"); s.title = "Garder seulement ON ou OFF, sans les réglages";
      r.appendChild(s);
      const x = bouton("se-ret", "×", () => { B.appareils = B.appareils.filter((y) => y !== a); rendre(); });
      x.setAttribute("aria-label", "Retirer " + a.nom); r.appendChild(x);
      box.appendChild(r);
    });
    c.appendChild(box);
    c.appendChild(bouton("se-ajout", "+ Ajouter des appareils", () => { vue = "ajout"; rendre(); }));
    c.appendChild(el("div", "se-note", "Un appareil ajouté ou passé en « ON/OFF seul » garde son état actuel à l'enregistrement. « Régler en direct » applique la scène et ferme cette fenêtre : réglez les appareils avec les commandes habituelles, puis « Enregistrer » dans la barre en bas."));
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

  function charge() {
    const g = (k) => B.appareils.filter((a) => a.genre === k).map((a) => a.id);
    return { name: B.name.trim(), ids: g("lumiere"), equipements: g("equipement"), transition: B.transition, seul: B.appareils.filter((a) => a.seul).map((a) => a.id) };
  }
  // tout : capture de l'état actuel de tous les appareils (fin d'un réglage en direct) ; sinon seulement des ajoutés et des « ON/OFF seul » changés (serveur)
  function enregistrer(tout, fini) {
    const p = charge();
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
    const p = charge();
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
