// @zone plan | Modèle 3D d'un appareil de la pièce en volume (étape formes-3d, demande du 29/12 : « permettre à l'utilisateur de changer le modèle 3D ») : type, modèle choisi (GET et POST /api/formes, Admin) ou d'office, état réel dessiné, fenêtre « Modèle 3D » (bibliothèque) ; élément de plan.js {id, type: d | e | i, d | eq | a} ; appelé par plan.js (APP.formesChoix).
(function () {
  "use strict";
  const el = APP.el, F = APP.formes;
  let table = {}, attente = {}, fen = null, motifVu = false; // table : {id: "type.modele"} ; attente : choix faits dont le serveur n'a pas encore répondu

  // Type du catalogue d'après la famille de l'appareil (famille : celle de plan.js)
  const INDEP = { lumiere: "lampe", prise: "prise", lave: "lave", camera: "camera" }, GENRES = { Audio: "enceinte", Interrupteur: "telecommande.murale", "Électroménager": "lave" };
  // Icône choisie (vue Équipements) -> modèle qui lui ressemble ; les autres icônes ne disent rien de la forme
  const ICONES = { porte: "ouverture.porte", fenetre: "ouverture.fenetre", baie: "ouverture.fenetre", garage: "store.garage", portail: "store.garage", volet: "store.volet", store: "store.enrouleur", ampoule: "lampe.suspension", plafonnier: "lampe.plafonnier",
    lampadaire: "lampe.lampadaire", lampe_bureau: "lampe.poser", applique: "lampe.applique", guirlande: "lampe.guirlande", spot: "lampe.rail", ruban: "lampe.ruban", prise: "prise.murale", tv: "enceinte.tv", enceinte: "enceinte.cylindre", purificateur: "purificateur.tour",
    ventilateur: "purificateur.pied", radiateur: "chauffage.radiateur", lave_linge: "lave.linge", thermometre: "air.ecran", goutte: "alarme.fuite", mouvement: "mouvement.angle", telecommande: "telecommande.allongee", bouton: "telecommande.bouton", cadenas: "serrure.verrou" };
  const CHAUFFE_EAU = ["electric", "gas", "heat_pump", "high_demand", "performance"]; // modes propres aux chauffe-eau de Home Assistant (domaine water_heater)
  const de = (eq, k) => (APP.cartes ? APP.cartes.de(eq, k) : null), val = (eq, k) => { const c = de(eq, k); return c ? c.valeur : undefined; };
  function type(x, famille) {
    if (x.type === "d") return x.d.kind === "light" ? "lampe" : "prise";
    if (x.type === "e") return F.OFFICE[famille] ? famille : "repli";
    return INDEP[famille] || GENRES[x.a.genre] || "repli";
  }
  // Modèle d'office : l'icône choisie, sinon ce que l'appareil déclare (télévision, fuite d'eau, ventilateur, climatiseur), sinon celui de son type
  function office(x, famille) {
    const I = APP.icones, ic = I ? (x.type === "e" ? I.equipement(x.id) : I.nomElement(x.id)) : null;
    if (ic && ICONES[ic]) return F.modele(ICONES[ic]);
    if (x.type === "e") {
      const eq = x.eq, m = de(eq, "mode");
      if ((de(eq, "lecture") || {}).classe === "tv" || (de(eq, "onoff") || {}).classe === "tv") return F.modele("enceinte.tv");
      if (famille === "alarme" && de(eq, "fuite") && !de(eq, "fumee")) return F.modele("alarme.fuite");
      if (famille === "purificateur" && de(eq, "oscillation")) return F.modele("purificateur.pied");
      if (famille === "chauffage" && m && (m.options || []).some((o) => CHAUFFE_EAU.indexOf(o.code) >= 0)) return F.modele("chauffage.ballon");
      if (famille === "chauffage" && m && (m.options || []).some((o) => o.code === "cool")) return F.modele("chauffage.split");
    }
    return F.modele(type(x, famille));
  }
  const choix = (id) => (Object.prototype.hasOwnProperty.call(attente, id) ? attente[id] : Object.prototype.hasOwnProperty.call(table, id) ? table[id] : null);
  /** Modèle d'un élément du plan : choisi (inconnu de cette version : celui d'office), sinon d'office */
  const modele = (x, famille) => (choix(x.id) && F.modele(choix(x.id))) || office(x, famille);

  // État réel dessiné (formes-modeles.js) ; une valeur absente n'est jamais inventée : voyant neutre, écran vide
  const OUVERTS = { open: 1, opening: 1, unlocked: 1, unlocking: 1, jammed: 1 }, FERMES = { closed: 1, closing: 1, locked: 1, locking: 1 }, REPOS = { off: 1, idle: 1, standby: 1, paused: 1, docked: 1, error: 1, disarmed: 1 };
  const etatDe = (v, oui, non) => (oui[v] ? { on: true } : non[v] ? { on: false } : { on: false, nul: true });
  // Position dessinée d'un store : celle demandée tant que l'appareil ne l'a pas atteinte (equipements-prevision.js), sinon la sienne ; le texte, lui, dit toujours la position réelle
  function visee(eq) {
    const p = de(eq, "position"), o = de(eq, "ouverture");
    if (p && p.prevu && typeof p.cible === "number") return p.cible;
    if (p && typeof p.valeur === "number" && o && o.prevu) return /^(opening|up)$/.test(o.valeur) ? 0 : /^(closing|down)$/.test(o.valeur) ? 100 : p.valeur;
    return p ? p.valeur : undefined;
  }
  const FAMILLES = {
    store: (eq) => { const p = visee(eq), v = val(eq, "ouverture"), r = etatDe(v, OUVERTS, FERMES); return typeof p === "number" ? { on: p < 100, pos: p / 100 } : r.nul ? { on: false, nul: true, pos: 0.5 } : { on: r.on, pos: r.on ? 0 : 1 }; },
    vanne: (eq) => { const v = val(eq, "ouverture"); return etatDe(v, OUVERTS, FERMES); },
    ouverture: (eq) => ({ on: val(eq, "ouvert") === true }), mouvement: (eq) => ({ on: val(eq, "presence") === true }), sirene: (eq) => ({ on: val(eq, "sirene") === true }),
    serrure: (eq) => etatDe(val(eq, "verrou"), OUVERTS, FERMES),
    centrale: (eq) => { const v = val(eq, "alarme"); return v ? { on: v !== "disarmed" } : { on: false, nul: true }; },
    alarme: (eq) => ({ on: Object.keys(APP.cartes.ALERTES).some((k) => val(eq, k) === true) }),
    enceinte: (eq) => { const v = val(eq, "lecture"); return { on: !!v && !REPOS[v] }; },
    robot: (eq) => ({ on: ["cleaning", "mowing", "returning"].indexOf(val(eq, "robot")) >= 0 }),
    telecommande: () => ({ on: false }),
    purificateur: (eq) => { const o = val(eq, "onoff"), v = val(eq, "vitesse_predefinie"); return { on: typeof o === "boolean" ? o : !!v && v !== "off" }; },
    chauffage: (eq) => { const h = APP.cartes.chaud(eq), n = (c) => (c && typeof c.valeur === "number" ? APP.cartes.nb(c.valeur, 1) : ""); return { on: h.chauffe || h.refroidit, froid: h.refroidit, cons: h.off ? "" : n(h.cs), t: n(h.mesure) }; }
  };
  const ampoule = (d) => (d.isOn !== true ? null : d.kind === "light" ? APP.colorOf(true, d.colorMode, d.hue, d.sat, d.temp) : APP.colorOf(true, "temperature", null, null, 2700));
  function etat(x, famille) {
    if (x.type === "d") {
      const d = x.d, on = d.isOn === true && d.reachable !== false, f = d.kind !== "light" || d.level === null || d.level === undefined ? 1 : d.level / 100;
      return { on, nul: d.reachable === false, hs: d.reachable === false, couleur: on ? ampoule(d) : null, force: 0.35 + 0.65 * f };
    }
    if (x.type === "i") {
      const l = famille === "lave" && APP.laveEtat ? APP.laveEtat(x.id) : null, m = l && typeof l.restantMin === "number" ? Math.max(0, Math.round(l.restantMin)) : null;
      return l ? { on: l.etat === "en_cours", nul: l.etat === "hors_ligne", hs: l.etat === "hors_ligne", reste: m === null ? "" : Math.floor(m / 60) + ":" + ("0" + m % 60).slice(-2) } : { on: false, nul: true };
    }
    const eq = x.eq, C = APP.cartes, hs = eq.joignable === false, nb = (k, d) => { const v = val(eq, k); return typeof v === "number" ? C.nb(v, d) : ""; }, q = C ? C.pire(eq.capacites) : null, h = nb("humidite", 0);
    const base = { t: nb("temperature", 1), h: h && h + " %", q: q ? q.mot : null, on: (eq.capacites || []).some((c) => c.cap === "onoff" && c.valeur === true) };
    if (hs) return { on: false, nul: true, hs: true };
    return Object.assign(base, C && FAMILLES[famille] ? FAMILLES[famille](eq) : null);
  }

  // Lumière qu'un élément donne à sa pièce (sol, murs, halo : volume.js) : lampe, ou tout appareil ON dont le modèle 3D est un éclairage (guirlande sur une prise, lampe derrière un interrupteur ; demande du 30/12) ;
  // couleur inconnue : blanc chaud. null : il n'éclaire pas
  function lumiere(x, m, e) {
    if (!e.on || !(m.type === "lampe" || (x.type === "d" && x.d.kind === "light"))) return null;
    return { couleur: e.couleur || APP.colorOf(true, "temperature", null, null, 2700), force: e.force || 1 };
  }

  function charger() {
    APP.api("GET", "/api/formes", null, (err, d) => {
      if (err || !d || !d.appareils) return; // modèles d'office
      table = d.appareils; APP.render();
      if (d.lisible === false && !motifVu) { motifVu = true; APP.banner(String(d.motif || "Modèles 3D illisibles sur le serveur."), "warn"); }
    });
  }
  // Choix montré aussitôt ; refusé par le serveur : le précédent revient
  function poser(id, forme) {
    attente[id] = forme;
    APP.api("POST", "/api/formes", { id, forme }, (err, d) => {
      if (attente[id] === forme) delete attente[id];
      if (err || !d || !d.appareils) APP.banner("Modèle 3D non enregistré : " + (err || "réponse illisible."), "err"); else table = d.appareils;
      APP.render();
    });
    APP.render();
  }

  // Fenêtre « Modèle 3D » : modèle d'office, les modèles de ce type d'appareil, puis toute la bibliothèque par rubrique ; un appui applique le modèle et ferme la fenêtre
  const VITRINE = { ouverture: {}, serrure: {}, mouvement: {}, alarme: {}, centrale: {}, sirene: {}, telecommande: {}, store: { on: true, pos: 0.35 } }; // état montré dans la bibliothèque : au repos pour la sécurité, ON ailleurs
  function fermer() { if (fen) { fen.root.remove(); fen = null; } }
  function ouvrir(x, famille, nom, rendre) {
    if (fen || !APP.admin()) return;
    fen = APP.cadre({ id: "foFenetre", panneau: "mb-panel fo-panel", titre: "Modèle 3D : " + nom, fermer: () => { fermer(); if (rendre) rendre(); } });
    if (APP.guide) fen.ics.insertBefore(APP.guide.point("piece-modele"), fen.ics.firstChild);
    const actuel = choix(x.id) && F.modele(choix(x.id)) ? choix(x.id) : null, mien = type(x, famille).split(".")[0];
    const bouton = (grille, m, texte, cle) => {
      const b = el("button", "mb-choix" + (actuel === cle ? " sel" : "")); b.type = "button"; b.setAttribute("data-forme", cle || "office"); b.setAttribute("aria-pressed", actuel === cle ? "true" : "false");
      const v = F.vignette(m, 80, 64, VITRINE[m.type] || { on: true }); b.appendChild(v); b.appendChild(el("span", "mb-nom", texte)); if (!cle) b.appendChild(el("span", "mb-dim", m.nom));
      b.onclick = () => { fermer(); if (actuel !== cle) poser(x.id, cle); if (rendre) rendre(); };
      grille.appendChild(b);
    };
    // Recherche (demande du 29/12), hors de la partie qui défile ; jamais de focus d'office (le clavier du smartphone couvrirait la bibliothèque)
    const cherche = el("search", "fo-cherche"), champ = el("input", "pv-filtre"), rien = el("p", "hb-note hidden", "");
    champ.type = "search"; champ.id = "foCherche"; champ.placeholder = "Chercher un modèle"; champ.setAttribute("aria-label", "Chercher un modèle"); champ.maxLength = 40; champ.autocomplete = "off"; champ.spellcheck = false; champ.setAttribute("autocapitalize", "none"); champ.setAttribute("enterkeyhint", "done");
    champ.onkeydown = (e) => { if (e.key === "Enter" && !e.isComposing) champ.blur(); }; // referme le clavier du smartphone
    champ.oninput = () => {
      const cles = F.chercher(champ.value);
      fen.body.querySelectorAll(".mb-grille").forEach((g) => {
        let n = 0; g.querySelectorAll(".mb-choix").forEach((b) => { const vu = !cles || cles.indexOf(b.getAttribute("data-forme")) >= 0; b.classList.toggle("hidden", !vu); if (vu) n++; });
        g.classList.toggle("hidden", !n); g.previousElementSibling.classList.toggle("hidden", !n);
      });
      rien.classList.toggle("hidden", !cles || cles.length > 0); rien.textContent = cles && !cles.length ? "Aucun modèle pour « " + champ.value.trim() + " »." : ""; fen.body.scrollTop = 0;
    };
    rien.setAttribute("role", "status"); cherche.appendChild(champ); fen.panel.insertBefore(cherche, fen.body); fen.body.classList.add("fo-liste"); fen.body.appendChild(rien);
    const rubrique = (titre) => { fen.body.appendChild(el("h3", "pl-titre fo-rub", titre)); return fen.body.appendChild(el("div", "mb-grille")); };
    const T = F.TYPES.filter((t) => t.cle === mien)[0], g = rubrique(T.nom);
    bouton(g, office(x, famille), "D'office", null);
    T.mod.forEach((m) => bouton(g, m, m.nom, T.cle + "." + m.cle));
    let cat = "", grille = null;
    F.TYPES.forEach((t) => { if (t === T) return; if (t.cat !== cat) { cat = t.cat; grille = rubrique(cat); } t.mod.forEach((m) => bouton(grille, m, m.nom, t.cle + "." + m.cle)); });
  }

  APP.formesChoix = { type, modele, etat, lumiere, charger, poser, ouvrir, fermer, office };
})();
// FIN
