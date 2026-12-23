// @zone scenarios | Onglet Scenarios : liste, appliquer, modifier (V2.4 : éditeur scenes-editeur.js), supprimer, icone (ICONS = SCENE_ICONS de modules/scenarios.mjs ; APP.sceneIcon, APP.pictos et
// APP.choisirIcone (fenetre d'icone) pour animations.js), favori ; scenes du hub (V2.1 : GET /api/scenes-hub, tuiles « hub », Lancer, Annuler ; V2.5 : icone et favori,
// APP.scenesHub et APP.lancerSceneHub pour l'accueil) ;
// V1.5 : un scenario n'a pas d'animation (l'animation porte tout, onglet Animations).
(function () {
  var $ = APP.$, el = APP.el;
  var motif = null; // V2.3 étape donnees-durables : motif de GET /api/scenarios quand le fichier est illisible (lisible false)

  APP.renderScenes = function () {
    var box = $("sceneList"); box.replaceChildren();
    var i;
    if (motif) box.appendChild(el("p", "", motif)); // V2.3 étape donnees-durables : scenarios.json illisible sur le serveur
    barreRetour(box);
    if (!APP.scenes.length && !APP.scenesHub.length && !motif) box.appendChild(el("p", "shub-vide", "Aucune scène enregistrée."));
    for (i = 0; i < APP.scenes.length; i++) box.appendChild(card(APP.scenes[i]));
    ligneExecution(box);
    for (i = 0; i < APP.scenesHub.length; i++) box.appendChild(carteHub(APP.scenesHub[i]));
  };

  APP.surTirer(function () { if (APP.view === "scenes") APP.loadScenes(); }, 20); // étape tirer-actualiser : scénarios et scènes du hub relus, vue ouverte
  APP.loadScenes = function () {
    APP.api("GET", "/api/scenarios", null, function (err, d) {
      if (err || !d) { APP.banner(err || "Réponse inattendue.", "err"); return; }
      APP.scenes = d.scenarios || [];
      retour = d.retour || null; // absent : aucun retour
      motif = d.lisible === false ? String(d.motif || "Scènes illisibles sur le serveur.") : null;
      APP.renderScenes();
    });
    chargerHub();
  };

  // V2.4 étape scenes-retour : état d'avant la dernière scène appliquée (gardé 10 min par le serveur, commun à tous les appareils) : ligne .sretour en tête de la liste,
  // « Revenir à l'état d'avant » (POST /api/scenarios/retour) ; retirée à l'échéance (minuterie locale) ou après usage
  var retour = null, minuterie = null;
  function barreRetour(box) {
    if (minuterie) { clearTimeout(minuterie); minuterie = null; }
    var fin = retour ? Date.parse(retour.expire) - Date.now() : 0;
    if (!retour || !(fin > 0)) { retour = null; return; }
    minuterie = setTimeout(function () { minuterie = null; retour = null; APP.renderScenes(); }, Math.min(fin, 600000) + 50);
    var d = new Date(retour.le), hh = ("0" + d.getHours()).slice(-2) + ":" + ("0" + d.getMinutes()).slice(-2);
    var r = el("div", "sretour"), b = el("button", "b-small sretour-b", "↶ Revenir à l'état d'avant");
    r.appendChild(el("span", "sretour-t", "« " + retour.nom + " » appliquée à " + hh + "."));
    b.onclick = function () { revenir(b); };
    r.appendChild(b);
    box.appendChild(r);
  }
  function revenir(b) {
    if (APP.busy) return;
    APP.setBusy(true); b.setAttribute("aria-busy", "true");
    APP.api("POST", "/api/scenarios/retour", {}, function (err, r) {
      APP.setBusy(false);
      if (r && r.devices) { APP.devices = r.devices; APP.render(); }
      if (err && !(r && r.failed)) { APP.banner(err, "err"); retour = null; APP.renderScenes(); return; }
      retour = null; APP.renderScenes();
      if (r && r.failed && r.failed.length) APP.banner("Non remis sur : " + r.failed.map(function (f) { return f.name + " (" + f.reason + ")"; }).join(", "), "warn");
      else APP.banner("Appareils remis comme avant la scène.", "ok");
    });
  }

  // V2.1 étape scenes-hub (cartes §17) : scènes du hub à côté des scénarios de Domo-wa, tuiles marquées « hub » ; Lancer (POST /api/scenes-hub/lancer) ;
  // pendant le délai d'annulation du hub (annulable, en s), « Annuler · N s » (POST /api/scenes-hub/annuler) ; V2.5 : renommer une scène renommable (crayon, Admin) ; rien d'autre ne se modifie sur le hub.
  // V2.5 étape scenes-hub-fav : icône (choisie comme pour une scène de Domowa ; icône du hub par défaut) et favori (étoile ; accueil, carte Scènes), notés par Domowa.
  // V2.6 étape scenes-dans-hub : APP.hubScenes {execution (false : aucune scène du hub montrée ni lancée depuis Domowa), creation (adaptateurs où l'éditeur peut créer une scène)} ;
  // APP.scenesHub ne porte que les scènes montrées (vide si execution false), APP.prendreScenesHub(réponse des routes /api/scenes-hub) les pose.
  APP.scenesHub = [];
  APP.hubScenes = { execution: true, creation: [], n: 0 };
  var annulables = {}, lancement = null, fondus = {};
  function rendre() { if (APP.scenes) APP.renderScenes(); if (APP.renderHome) APP.renderHome(); } // APP.scenes absent : scénarios pas encore lus (accueil)
  function prendreHub(d) {
    if (!d || !Array.isArray(d.scenes)) return;
    APP.hubScenes = { execution: d.execution !== false, creation: Array.isArray(d.creation) ? d.creation : [], n: d.scenes.length };
    APP.scenesHub = APP.hubScenes.execution ? d.scenes : [];
    rendre();
  }
  APP.prendreScenesHub = prendreHub;
  // Interrupteur « Scènes du hub » (appareil Admin) : avant les tuiles du hub ; absent sans hub qui a, ou peut avoir, des scènes
  function ligneExecution(box) {
    var h = APP.hubScenes, b, t, it;
    if (!(h.n || h.creation.length || !h.execution)) return;
    b = el("button", "shub-exec adm"); b.type = "button"; b.setAttribute("role", "switch"); b.setAttribute("aria-checked", h.execution ? "true" : "false");
    t = el("span", "se-seultxt");
    t.appendChild(el("span", "se-n", "Scènes du hub" + (h.n ? " (" + h.n + ")" : "")));
    t.appendChild(el("span", "se-v", h.execution ? "ON : affichées ici et lancées depuis Domowa." : "OFF : masquées et jamais lancées par Domowa, automatisations comprises. Le hub les garde."));
    it = el("span", "tl-inter" + (h.execution ? " on" : "")); it.setAttribute("aria-hidden", "true"); it.appendChild(el("span", "tl-bille"));
    b.appendChild(t); b.appendChild(it);
    b.onclick = function () {
      b.disabled = true;
      APP.api("POST", "/api/scenes-hub/execution", { actif: !h.execution }, function (err, d) {
        if (err) { b.disabled = false; APP.banner(err, "err"); return; }
        prendreHub(d);
      });
    };
    box.appendChild(b);
  }
  function chargerHub() {
    APP.api("GET", "/api/scenes-hub", null, function (err, d) {
      if (err || !d || !Array.isArray(d.scenes)) return; // serveur ancien ou hub en panne : scénarios seuls
      prendreHub(d);
    });
  }
  APP.chargerScenesHub = chargerHub;
  function prefHub(s, route, corps, undo) {
    rendre();
    APP.api("POST", "/api/scenes-hub/" + route, corps, function (err, d) {
      if (err) { undo(); rendre(); APP.banner(err, "err"); return; }
      prendreHub(d);
    });
  }
  function favHub(s) { var was = s.fav === true; s.fav = !was; prefHub(s, "favori", { id: s.id, fav: !was }, function () { if (was) s.fav = true; else delete s.fav; }); }
  function iconeHub(s) {
    choisirIcone("Icône de « " + s.nom + " »", s.icon, function (k) {
      var was = s.icon;
      if (k) s.icon = k; else delete s.icon;
      prefHub(s, "icone", { id: s.id, icon: k || null }, function () { if (was) s.icon = was; else delete s.icon; });
    });
  }
  function carteHub(s) {
    var c = el("div", "scard shub"), head = el("div", "shead"), ic = el("button", "sslot", "");
    c.setAttribute("data-scene", s.id);
    ic.innerHTML = (s.icon && iconSvg(s.icon)) || ICON_HUB;
    ic.title = "Choisir une icône"; ic.setAttribute("aria-label", "Choisir une icône");
    ic.onclick = function () { iconeHub(s); };
    head.appendChild(ic);
    var nm = el("div", "sname", s.nom); nm.title = s.nom; head.appendChild(nm);
    head.appendChild(el("span", "shub-puce", "hub"));
    // V2.5 étape scenes-ha-nom : crayon d'une scène renommable (Home Assistant), appareil Admin : petite fenêtre « Renommer la scène »
    if (s.renommable) {
      var ed = el("button", "sicon adm", "");
      ed.innerHTML = ICON_EDIT; ed.title = "Renommer"; ed.setAttribute("aria-label", "Renommer");
      ed.onclick = function () { renommerHub(s); };
      head.appendChild(ed);
    }
    var star = el("button", "sstar" + (s.fav ? " on" : ""), "");
    star.innerHTML = ICON_STAR;
    star.title = s.fav ? "Retirer des favoris" : "Ajouter aux favoris"; star.setAttribute("aria-label", star.title);
    star.setAttribute("aria-pressed", s.fav ? "true" : "false");
    star.onclick = function () { favHub(s); };
    head.appendChild(star);
    c.appendChild(head);
    c.appendChild(el("div", "tsub", s.annulable ? "Scène du hub · annulable " + s.annulable + " s" : "Scène du hub"));
    // V2.4 étape scenes-ha : scène qui déclare fondu (Home Assistant) : bouton « Fondu : … » (Aucun, 3, 10, 30 s ; gardé en mémoire de la page), envoyé avec Lancer
    if (s.fondu) {
      var fz = el("button", "sfondu", "Fondu : " + (fondus[s.id] ? fondus[s.id] + " s" : "Aucun"));
      fz.title = "Durée du fondu des lampes au lancement";
      fz.onclick = function () { var l = [0, 3, 10, 30], k = l.indexOf(fondus[s.id] || 0); fondus[s.id] = l[(k + 1) % l.length]; APP.renderScenes(); };
      c.appendChild(fz);
    }
    var row = el("div", "srow"), a = el("button", "sapply b-main", ""), fin = annulables[s.id] || 0, reste = Math.ceil((fin - Date.now()) / 1000);
    libelleLancer(a, lancement === s.id);
    a.onclick = function () { lancerHub(s, a); };
    row.appendChild(a);
    if (reste > 0) {
      var u = el("button", "sannuler", "Annuler · " + reste + " s");
      u.onclick = function () { annulerHub(s); };
      row.appendChild(u);
      var t = setInterval(function () { if (!document.body.contains(u)) { clearInterval(t); return; } var r = Math.ceil(((annulables[s.id] || 0) - Date.now()) / 1000); if (r > 0) u.textContent = "Annuler · " + r + " s"; else { clearInterval(t); delete annulables[s.id]; APP.renderScenes(); } }, 1000);
    }
    c.appendChild(row);
    return c;
  }
  function libelleLancer(b, charge) { libelleAction(b, charge, "Lancer"); }
  // b absent : lancée depuis un favori de l'accueil (APP.lancerSceneHub)
  function lancerHub(s, b) {
    if (lancement) return;
    lancement = s.id; if (b) libelleLancer(b, true);
    APP.api("POST", "/api/scenes-hub/lancer", s.fondu && fondus[s.id] ? { id: s.id, transition: fondus[s.id] } : { id: s.id }, function (err) {
      lancement = null;
      if (err) { APP.banner(err, "err"); rendre(); return; }
      if (s.annulable) annulables[s.id] = Date.now() + s.annulable * 1000;
      APP.banner("Scène « " + s.nom + " » lancée.", "ok");
      rendre(); APP.refresh();
    });
  }
  APP.lancerSceneHub = function (s) { lancerHub(s, null); };
  // V2.5 étape scenes-ha-nom : nom enregistré dans Home Assistant (POST /api/scenes-hub/renommer {id, nom}) ; « Nom d'origine » : nom null
  function renommerHub(s) {
    var envoi = false, f = null;
    var fermer = function () { if (envoi || !f) return; f.root.remove(); f = null; };
    f = APP.cadre({ titre: "Renommer la scène", petit: true, fermer: fermer, fermerCls: "fc-fermer", corps: "fc-corps" });
    var inp = el("input", "hb-in shub-nom");
    inp.type = "text"; inp.maxLength = 60; inp.value = s.nom; inp.setAttribute("aria-label", "Nom de la scène");
    f.body.appendChild(inp);
    f.body.appendChild(el("p", "hb-note", "Le nouveau nom est enregistré dans Home Assistant."));
    var err = el("p", "hb-err shub-err", ""); err.hidden = true; f.body.appendChild(err);
    var dire = function (t) { err.textContent = t; err.hidden = !t; };
    var pied = el("div", "fc-pied"), orig = el("button", "b-small shub-orig", "Nom d'origine"), non = el("button", "b-small fc-non", "Annuler"), oui = el("button", "b-main fc-oui", "Enregistrer");
    var envoyer = function (nom) {
      if (envoi) return;
      if (nom !== null && !nom.replace(/\s+/g, " ").trim()) { dire("Tapez un nom."); return; }
      envoi = true; oui.disabled = orig.disabled = non.disabled = true; dire("");
      APP.api("POST", "/api/scenes-hub/renommer", { id: s.id, nom: nom }, function (e) {
        envoi = false; oui.disabled = orig.disabled = non.disabled = false;
        if (e) { dire(APP.lieu(String(e))); return; }
        fermer(); APP.banner(nom === null ? "Nom d'origine rendu à la scène." : "Scène renommée.", "ok"); chargerHub();
      });
    };
    non.onclick = fermer;
    orig.onclick = function () { envoyer(null); };
    oui.onclick = function () { envoyer(inp.value); };
    inp.onkeydown = function (ev) { if (ev.key === "Enter") envoyer(inp.value); };
    pied.appendChild(orig); pied.appendChild(non); pied.appendChild(oui);
    f.body.appendChild(pied);
    inp.focus(); inp.select();
  }
  function annulerHub(s) {
    APP.api("POST", "/api/scenes-hub/annuler", { id: s.id }, function (err) {
      if (err) { APP.banner(err, "err"); return; }
      delete annulables[s.id];
      APP.banner("Scène « " + s.nom + " » annulée.", "ok");
      APP.renderScenes(); APP.refresh();
    });
  }

  var ICON_EDIT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  var ICON_TRASH = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/></svg>';

  function card(s) {
    var c = el("div", "scard"), dots = el("div", "dots"), head = el("div", "shead"), i, l, dot;
    var slot = el("button", "sslot" + (s.icon && iconSvg(s.icon) ? "" : " empty"), "");
    slot.innerHTML = (s.icon && iconSvg(s.icon)) ? iconSvg(s.icon) : ICON_PLUS;
    slot.title = "Choisir une icône"; slot.setAttribute("aria-label", "Choisir une icône");
    slot.onclick = function () { openPicker(s); };
    var nm = el("div", "sname", s.name);
    nm.title = s.name;
    var ed = el("button", "sicon", "");
    ed.innerHTML = ICON_EDIT;
    ed.title = "Modifier"; ed.setAttribute("aria-label", "Modifier"); // V2.4 étape scenes-editeur : fenêtre « Scène » (nom, fondu, appareils)
    ed.onclick = function () { APP.sceneEditeur.ouvrir(s); };
    var star = el("button", "sstar" + (s.fav ? " on" : ""), "");
    star.innerHTML = ICON_STAR;
    star.title = s.fav ? "Retirer des favoris" : "Ajouter aux favoris"; star.setAttribute("aria-label", star.title);
    star.setAttribute("aria-pressed", s.fav ? "true" : "false");
    star.onclick = function () { toggleFav(s); };
    head.appendChild(slot); head.appendChild(nm); head.appendChild(ed); head.appendChild(star); c.appendChild(head);
    for (i = 0; i < s.lights.length; i++) {
      l = s.lights[i];
      dot = el("div", "dot");
      dot.style.background = APP.colorOf(l.on, l.mode, l.hue, l.sat, l.kelvin);
      dot.title = l.name;
      dots.appendChild(dot);
    }
    c.appendChild(dots);
    c.appendChild(el("div", "tsub", resume(s)));
    var row = el("div", "srow");
    var a = el("button", "sapply b-main", "");
    libelleAppliquer(a, enCours === s.id);
    var d = el("button", "sdel adm", ""); // V2.3 étape droits : suppression réservée à un appareil Admin
    d.innerHTML = ICON_TRASH;
    d.title = "Supprimer"; d.setAttribute("aria-label", "Supprimer");
    a.onclick = function () { applyScene(s, a); };
    d.onclick = function () { deleteScene(s); };
    row.appendChild(a); row.appendChild(d);
    c.appendChild(row);
    return c;
  }

  // V2.4 étape scenes-modele : « 5 appareils · fondu 5 s » (lampes et prises de lights, plus équipements distincts des lignes equipements ; fondu : transition)
  function resume(s) {
    var n = (s.lights || []).length, vus = {}, i, t;
    for (i = 0; i < (s.equipements || []).length; i++) if (!vus[s.equipements[i].id]) { vus[s.equipements[i].id] = 1; n++; }
    t = n + " appareil" + (n > 1 ? "s" : "");
    return s.transition > 0 ? t + " · fondu " + s.transition + " s" : t;
  }

  var ICON_HUB = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="5" width="14" height="14" rx="7"/><path d="M12 9v6M9 12h6"/></svg>';
  var SVG0 = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round">';
  var ICONS = [
    { k: "sun", t: "Soleil", d: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>' },
    { k: "moon", t: "Lune", d: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>' },
    { k: "meal", t: "Repas", d: '<path d="M7 3v8M4 3v5a3 3 0 0 0 6 0V3M7 11v10"/><path d="M17 21V3c-2.5 1.5-4 4.5-4 8h4"/>' },
    { k: "tv", t: "Télévision", d: '<rect x="2" y="4" width="20" height="13" rx="2"/><path d="M8 21h8M12 17v4"/>' },
    { k: "film", t: "Film", d: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 8h4M3 12h4M3 16h4M17 8h4M17 12h4M17 16h4"/>' },
    { k: "book", t: "Lecture", d: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>' },
    { k: "music", t: "Musique", d: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>' },
    { k: "heart", t: "Cœur", d: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8l1 1.1L12 21l7.8-7.5 1-1.1a5.5 5.5 0 0 0 0-7.8z"/>' },
    { k: "sparkles", t: "Fête", d: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>' },
    { k: "bed", t: "Nuit", d: '<path d="M3 20V6M3 16h18v4M21 16v-3a3 3 0 0 0-3-3h-7v6"/><circle cx="7" cy="12" r="2"/>' },
    { k: "laptop", t: "Travail", d: '<rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M2 20h20"/>' },
    { k: "flame", t: "Ambiance", d: '<path d="M12 22c4 0 7-2.7 7-7 0-3-1.5-5-3-7-.5 2-1.8 3-3 3 0-3-1-6-4-9-1 4-4 6-4 11 0 5 3 9 7 9z"/>' },
    { k: "home", t: "Maison", d: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>' },
    { k: "door", t: "Sortie", d: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>' },
    { k: "bulb", t: "Lumière", d: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>' },
    { k: "leaf", t: "Nature", d: '<path d="M11 20A7 7 0 0 1 4 13c0-6 7-10 16-10 0 9-4 17-9 17z"/><path d="M4 21c2-6 6-9 10-11"/>' },
    { k: "coffee", t: "Café", d: '<path d="M17 8h1a4 4 0 0 1 0 8h-1"/><path d="M3 8h14v9a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4z"/><path d="M6 2v2M10 2v2M14 2v2"/>' },
    { k: "wine", t: "Soirée", d: '<path d="M8 2h8l1 7a5 5 0 0 1-10 0z"/><path d="M12 14v8M8 22h8"/>' },
    { k: "gift", t: "Cadeau", d: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7"/><path d="M7.5 8a2.5 2.5 0 0 1 0-5C11 3 12 8 12 8s1-5 4.5-5a2.5 2.5 0 0 1 0 5"/>' },
    { k: "gamepad", t: "Jeux", d: '<rect x="2" y="6" width="20" height="12" rx="4"/><path d="M6 12h4M8 10v4"/><circle cx="15" cy="13" r="1"/><circle cx="18" cy="11" r="1"/>' },
    { k: "sofa", t: "Détente", d: '<path d="M4 11V8a3 3 0 0 1 3-3h10a3 3 0 0 1 3 3v3"/><path d="M2 13a2 2 0 0 1 4 0v2h12v-2a2 2 0 0 1 4 0v5H2z"/><path d="M5 18v2M19 18v2"/>' },
    { k: "bath", t: "Bain", d: '<path d="M4 12h16v3a4 4 0 0 1-4 4H8a4 4 0 0 1-4-4z"/><path d="M6 12V6a2 2 0 0 1 4 0"/><path d="M6 19l-1 2M18 19l1 2"/>' },
    { k: "sunrise", t: "Lever", d: '<path d="M12 2v8"/><path d="M4.93 10.93l1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="M19.07 10.93l-1.41 1.41"/><path d="M22 22H2"/><path d="M8 6l4-4 4 4"/><path d="M16 18a4 4 0 0 0-8 0"/>' },
    { k: "sunset", t: "Coucher", d: '<path d="M12 10V2"/><path d="M4.93 10.93l1.41 1.41"/><path d="M2 18h2"/><path d="M20 18h2"/><path d="M19.07 10.93l-1.41 1.41"/><path d="M22 22H2"/><path d="M16 6l-4 4-4-4"/><path d="M16 18a4 4 0 0 0-8 0"/>' },
    { k: "phone", t: "Téléphone", d: '<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>' },
    { k: "power", t: "Éteindre", d: '<path d="M12 3v8"/><path d="M6.3 6.8a8 8 0 1 0 11.4 0"/>' },
    { k: "lock", t: "Absent", d: '<rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/>' },
    { k: "bell", t: "Alerte", d: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>' },
    { k: "clock", t: "Horloge", d: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>' },
    { k: "palette", t: "Couleurs", d: '<path d="M12 22a10 10 0 1 1 10-10c0 3-2 4-4 4h-2a2 2 0 0 0-1.5 3.3A2 2 0 0 1 12 22z"/><circle cx="7.5" cy="11" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16.5" cy="11" r="1"/>' },
    { k: "cloud", t: "Doux", d: '<path d="M17.5 19a4.5 4.5 0 1 0-1.4-8.8A6 6 0 0 0 4.6 12 3.5 3.5 0 0 0 6 19z"/>' },
    { k: "zap", t: "Énergie", d: '<path d="M13 2L3 14h8l-1 8 10-12h-8z"/>' },
    { k: "users", t: "Invités", d: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8"/>' },
    { k: "dumbbell", t: "Sport", d: '<path d="M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12"/>' },
    { k: "tree", t: "Jardin", d: '<path d="M12 22v-5"/><path d="M12 17c-4 0-6-2-6-5 0-2 1-3 2-4-1-1-1-2-1-3a5 5 0 0 1 10 0c0 1 0 2-1 3 1 1 2 2 2 4 0 3-2 5-6 5z"/>' },
    { k: "wind", t: "Air", d: '<path d="M17.7 7.7a2.5 2.5 0 1 1 1.8 4.3H2M9.6 4.6A2 2 0 1 1 11 8H2M12.6 19.4A2 2 0 1 0 14 16H2"/>' },
    { k: "camera", t: "Photo", d: '<path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z"/><circle cx="12" cy="13" r="4"/>' },
    { k: "chef", t: "Cuisine", d: '<path d="M6 13.9A4 4 0 0 1 7 6a5 5 0 0 1 10 0 4 4 0 0 1 1 7.9V21H6z"/><path d="M6 17h12"/>' },
    { k: "plug", t: "Prise", d: '<path d="M12 22v-5"/><path d="M9 8V2"/><path d="M15 8V2"/><path d="M18 8v5a4 4 0 0 1-4 4h-4a4 4 0 0 1-4-4V8Z"/>' }
  ];
  var ICON_STAR = '<svg width="24" height="24" viewBox="0 0 24 24" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><polygon points="12 2.5 15.1 8.7 22 9.7 17 14.5 18.2 21.4 12 18.1 5.8 21.4 7 14.5 2 9.7 8.9 8.7"/></svg>';
  var ICON_PLUS = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
  function iconSvg(k, size) {
    var i, n = size || 22;
    for (i = 0; i < ICONS.length; i++) if (ICONS[i].k === k) return SVG0.replace('width="22" height="22"', 'width="' + n + '" height="' + n + '"') + ICONS[i].d + "</svg>";
    return "";
  }
  APP.sceneIcon = iconSvg;
  APP.pictos = { modifier: ICON_EDIT, favori: ICON_STAR }; // pictogrammes communs (animations.js)
  APP.applyScene = function (s) { applyScene(s); };
  function saveField(s, field, value, undo) {
    APP.api("POST", "/api/scenarios/" + s.id + "/" + field, field === "icon" ? { icon: value } : { fav: value }, function (err, r) {
      if (err) { undo(); APP.renderScenes(); APP.banner(err, "err"); return; }
      if (r && r.scenarios) { APP.scenes = r.scenarios; APP.renderScenes(); }
    });
  }
  function toggleFav(s) {
    var was = s.fav === true;
    s.fav = !was;
    APP.renderScenes();
    saveField(s, "fav", !was, function () { s.fav = was; });
  }
  function setIcon(s, k) {
    var was = s.icon;
    if (k) s.icon = k; else delete s.icon;
    APP.renderScenes();
    saveField(s, "icon", k || null, function () { if (was) s.icon = was; else delete s.icon; });
  }
  // Fenêtre de choix d'icône, commune aux scénarios et aux animations (APP.choisirIcone(titre, actuelle, fini(k | null))) ; étape fenetres-cadre : cadre unique
  // APP.cadre (« × », Retour, Échap, toucher du fond la ferment ; plein écran sur le smartphone)
  function choisirIcone(titre, actuelle, fini) {
    var f = APP.cadre({ titre: titre, voile: "ipick", panneau: "ipanel", fermer: close }), wrap = f.root, grid = el("div", "igrid"), none = el("button", "inone", "Aucune icône"), i;
    function close() { if (wrap.parentNode) wrap.parentNode.removeChild(wrap); }
    function mk(ic) {
      var b = el("button", "iopt" + (actuelle === ic.k ? " sel" : ""), "");
      b.innerHTML = iconSvg(ic.k); b.title = ic.t; b.setAttribute("aria-label", ic.t);
      b.onclick = function () { close(); fini(ic.k); };
      return b;
    }
    for (i = 0; i < ICONS.length; i++) grid.appendChild(mk(ICONS[i]));
    f.body.appendChild(grid);
    none.onclick = function () { close(); fini(null); };
    f.body.appendChild(none);
  }
  APP.choisirIcone = choisirIcone;
  function openPicker(s) { choisirIcone("Icône de « " + s.name + " »", s.icon, function (k) { setIcon(s, k); }); }

  // Interface étape 1 : bouton « Appliquer » (coche .b-ico) et son état de chargement (aria-busy, anneau .b-anneau, « Chargement… » ; base.css .b-main)
  var ICON_OK = '<span class="b-ico" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg></span>';
  function libelleAction(b, charge, texte) {
    if (charge) { b.setAttribute("aria-busy", "true"); b.innerHTML = '<span class="b-anneau" aria-hidden="true"></span><span>Chargement…</span>'; }
    else { b.removeAttribute("aria-busy"); b.innerHTML = ICON_OK + "<span>" + texte + "</span>"; }
  }
  function libelleAppliquer(b, charge) { libelleAction(b, charge, "Appliquer"); }

  // scénario en cours d'envoi depuis son bouton : une liste reconstruite pendant l'envoi (lecture des scénarios) garde l'état de chargement
  var enCours = null;
  function applyScene(s, bouton) {
    if (APP.busy) return;
    APP.setBusy(true);
    if (bouton) { enCours = s.id; libelleAppliquer(bouton, true); }
    APP.api("POST", "/api/scenarios/" + s.id + "/apply", null, function (err, r) {
      APP.setBusy(false);
      if (bouton) { enCours = null; var b = document.querySelector("#sceneList .sapply[aria-busy]"); if (b) libelleAppliquer(b, false); }
      if (err && !(r && r.failed)) { APP.banner(err, "err"); APP.refresh(); return; }
      if (r && r.devices) APP.devices = r.devices;
      if (r && r.retour !== undefined) { retour = r.retour; APP.renderScenes(); } // V2.4 étape scenes-retour
      var items = [], i, l, st;
      for (i = 0; i < s.lights.length; i++) {
        l = s.lights[i]; st = { on: l.on };
        if (l.on) {
          if (l.level !== undefined) st.level = l.level;
          if (l.mode === "color") { st.mode = "color"; st.hue = l.hue; st.sat = l.sat; }
          else if (l.mode === "temperature") { st.mode = "temperature"; st.kelvin = l.kelvin; }
        }
        items.push({ id: l.id, name: l.name, st: st });
      }
      APP.report(r, items, "Scène « " + s.name + " » appliquée.");
      APP.render();
    });
  }

  function deleteScene(s) {
    APP.confirmer({ titre: "Supprimer la scène", texte: "Supprimer la scène « " + s.name + " » ?", ok: "Supprimer", danger: true }, function () {
      APP.api("POST", "/api/scenarios/" + s.id + "/delete", null, function (err, r) {
        if (err) { APP.banner(err, "err"); return; }
        APP.scenes = r.scenarios; APP.renderScenes();
      });
    });
  }

  // V2.4 étape scenes-editeur : « + Nouvelle scène » ouvre l'éditeur (scenes-editeur.js), appareils sélectionnés déjà choisis
  $("saveScene").onclick = function () { APP.sceneEditeur.ouvrir(null, APP.selIds()); };
})();
// FIN
