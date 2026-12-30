// @zone socle | Menu lateral et navigation : navModel (pieces, dont celles sans appareil ON/OFF, categories, categories exterieures), APP.nav {model, home, list, scenes, vue, categorie, action, piecesEnPlus, outilsPieces}, rendu du menu (puis APP.renderHome), boutons Menu, Accueil, Tout OFF.
(function () {
  var $ = APP.$, el = APP.el, roomKey = APP.roomKey;
  function openMenu() { $("menu").className = "menu open"; $("scrim").className = "scrim open"; }
  function closeMenu() { $("menu").className = "menu"; $("scrim").className = "scrim"; }

  var KIND_NAMES = { light: "Éclairage", outlet: "Prises" };
  var KIND_CAT = { light: "eclairage", outlet: "prises" }; // V2.4 étape categories-accueil : clé de la catégorie d'équipements correspondante
  var KIND_ORDER = ["light", "outlet"];
  // Categories exterieures (vue pleine page propre, ex. electromenager.js) : APP.nav.categorie({key, label, count}) ; count() -> undefined (masquee),
  // null (affichee sans nombre) ou nombre. Ouverture : APP.nav.vue(key) -> APP.view = key et APP.showTab(key) (le fichier de la vue y ajoute son crochet : APP.surVue(fn, ordre) d'app.js).
  var externes = [];
  function extCats() {
    var o = [], i, n;
    for (i = 0; i < externes.length; i++) { n = externes[i].count(); if (n !== undefined) o.push({ key: externes[i].key, label: externes[i].label, count: n }); }
    return o;
  }

  // Pièces connues hors des appareils ON/OFF (V1.4, pieces-liste.js) : APP.nav.piecesEnPlus(fn) ; fn() -> [{key, label, independants}] :
  // pièces sans lumière ni prise ajoutées (triées par nom), appareils indépendants ajoutés au compteur (ids? : leurs identifiants, ceux déjà comptés écartés). Outils du volet Pièces : APP.nav.outilsPieces(fabrique).
  var enPlus = null, outils = null;
  // Actions a vue propre (V1.5 : Animations, animations.js) : APP.nav.action({key, label}) -> entree sous « Scénarios » ; ouverture par APP.nav.vue(key).
  var actions = [];
  // Étape finitions (demande du 30/12) : pièces de même nom dans deux hubs : chacune reçoit le nom de son hub (hub, montré en petit à côté du nom), lu sur ses équipements ; aucun équipement lu : rien
  function nommerDoubles(rooms, eqs) {
    var par = {}, cle, i;
    for (i = 0; i < rooms.length; i++) if (rooms[i].key !== "none") { cle = String(rooms[i].label).trim().toLowerCase(); (par[cle] = par[cle] || []).push(rooms[i]); }
    Object.keys(par).forEach(function (k) {
      if (par[k].length < 2) return;
      par[k].forEach(function (r) { var e = (eqs || []).filter(function (x) { return x.piece && x.piece.id === r.key && x.origine; })[0]; if (e) r.hub = e.origine; });
    });
  }
  function nomEntier(x) { return x.label + (x.hub ? " (" + x.hub + ")" : ""); }
  function navModel() {
    var rooms = [], seen = {}, rc = {}, kc = {}, hasNone = false, cats = [], order, i, d, k, key, extra, ajout = [];
    for (i = 0; i < APP.devices.length; i++) {
      d = APP.devices[i];
      k = roomKey(d);
      rc[k] = (rc[k] || 0) + 1;
      kc[d.kind] = (kc[d.kind] || 0) + 1;
      if (d.room) {
        if (!seen[d.room.id]) { seen[d.room.id] = 1; rooms.push({ key: d.room.id, label: d.room.name, count: 0 }); }
      } else hasNone = true;
    }
    for (i = 0; i < rooms.length; i++) { rooms[i].count = rc[rooms[i].key]; rooms[i].onoff = rc[rooms[i].key]; }
    extra = enPlus ? enPlus() || [] : [];
    var eqs = APP.equipements && APP.equipements.existe && APP.equipements.existe() ? APP.equipements.liste() : null, autresEq = APP.piecesAutresEquip;
    // Correction compte-pieces (demande du 07/12) : un appareil compté une seule fois par pièce. Appareil indépendant déjà lampe ou prise (APP.devices : Home Assistant,
    // source simulée, rangés localement) ou élément d'un équipement (compté par autresEq) : pas recompté (même règle que le plan, independantsDe de plan.js)
    var dejaVu = {};
    for (i = 0; i < APP.devices.length; i++) dejaVu[APP.devices[i].id] = 1;
    if (eqs) for (i = 0; i < eqs.length; i++) for (k = 0; k < (eqs[i].elements || []).length; k++) dejaVu[eqs[i].elements[k]] = 1;
    function nbInd(x) {
      if (!Array.isArray(x.ids)) return x.independants || 0;
      var n = 0, j; for (j = 0; j < x.ids.length; j++) if (!dejaVu[x.ids[j]]) n++;
      return n;
    }
    var autresInd = 0;
    for (i = 0; i < extra.length; i++) {
      if (extra[i] && extra[i].key === "none") { autresInd = nbInd(extra[i]); continue; }
      if (!extra[i] || !extra[i].key || !extra[i].label) continue;
      if (seen[extra[i].key]) { for (k = 0; k < rooms.length; k++) if (rooms[k].key === extra[i].key) rooms[k].count += nbInd(extra[i]); }
      else { seen[extra[i].key] = 1; ajout.push({ key: extra[i].key, label: extra[i].label, count: nbInd(extra[i]), onoff: 0 }); }
    }
    ajout.sort(function (a, b) { return a.label.localeCompare(b.label); });
    rooms = rooms.concat(ajout);
    // Étape ergonomie : pièces d'un hub en panne gardées (grisées sur l'accueil, avec le motif) au lieu de disparaître
    (APP.piecesPanne || []).forEach(function (p) {
      if (seen[p.id]) return;
      seen[p.id] = 1; rooms.push({ key: p.id, label: p.name, count: 0, onoff: 0, panne: p.motif || "Hub injoignable." });
    });
    // V2.4 étape pieces-appareils : autres équipements rangés dans chaque pièce comptés (plan.js : APP.piecesAutresEquip, hors lampes, prises et hub)
    if (eqs && autresEq) for (i = 0; i < rooms.length; i++) rooms[i].count += autresEq(rooms[i].key, eqs).length;
    var noneEq = eqs && autresEq ? autresEq("none", eqs).length : 0;
    // « Autres » (V1.4) : pièce par défaut, en dernier : appareils ON/OFF sans pièce et appareils indépendants non rangés (pieces-liste.js : clé none)
    if (hasNone || autresInd || noneEq) rooms.push({ key: "none", label: "Autres", count: (rc.none || 0) + autresInd + noneEq, onoff: rc.none || 0 });
    nommerDoubles(rooms, eqs);
    // V2.4 étape categories-accueil : catégories d'équipements (equipements-lecture.js : APP.cartes.categories), ouvertes dans la vue Équipements (APP.nav.cat) ;
    // liste des équipements pas encore lue (ou route absente) : catégories tirées des lampes et prises seulement (eclairage, prises)
    var total, nouveaux = 0, absents = 0; // absents : équipements « Absent du hub » (rubrique « Absents ») ; nouveaux : équipements « Nouveau » (étape tuiles-regles : rubrique « Nouveaux », bulles jaunes)
    if (eqs && APP.cartes) {
      var cs = APP.cartes.categories(eqs);
      for (i = 0; i < cs.length; i++) cats.push({ key: cs[i].cle, label: cs[i].libelle, count: cs[i].nombre, nouveaux: cs[i].nouveaux || 0 });
      total = 0; for (i = 0; i < eqs.length; i++) if (!eqs[i].absent) { total++; if (eqs[i].nouveau) nouveaux++; } else absents++;
    } else {
      order = KIND_ORDER.slice();
      for (key in kc) if (kc.hasOwnProperty(key) && order.indexOf(key) < 0) order.push(key);
      for (i = 0; i < order.length; i++) if (kc[order[i]]) cats.push({ key: KIND_CAT[order[i]] || order[i], label: KIND_NAMES[order[i]] || order[i], count: kc[order[i]] });
      total = APP.devices.length;
    }
    // Total « Tous les appareils » : équipements présents (sinon appareils ON/OFF) + nombre de chaque categorie exterieure (ex. appareils SmartThings).
    var ext = extCats();
    for (i = 0; i < ext.length; i++) if (typeof ext[i].count === "number") total += ext[i].count;
    return { total: total, rooms: rooms, cats: cats, ext: ext, nouveaux: nouveaux, absents: absents };
  }

  function leave() { if (APP.organize) APP.banner("", ""); APP.organize = false; }
  function goHome() { leave(); APP.room = "all"; APP.cat = null; APP.view = "home"; APP.showTab("home"); APP.render(); }
  function goList(room, cat) { leave(); APP.room = room; APP.cat = cat; APP.view = "lights"; APP.showTab("lights"); APP.render(); }
  function goScenes() { leave(); APP.view = "scenes"; APP.showTab("scenes"); APP.render(); }
  function goView(key) { leave(); APP.view = key; APP.showTab(key); APP.render(); }
  // V2.4 étape categories-accueil : catégorie d'équipements (clé de APP.cartes.toutes() : intégrées et personnalisées, V2.5, « tous » = Tous les appareils) ouverte dans la vue Équipements
  function goCat(key) { leave(); if (APP.equipements && APP.equipements.ouvrirCategorie) APP.equipements.ouvrirCategorie(key); else goList("all", null); }
  APP.nav = { model: navModel, home: goHome, list: goList, scenes: goScenes, vue: goView, cat: goCat, categorie: function (c) { externes.push(c); },
    piecesEnPlus: function (fn) { enPlus = fn; }, outilsPieces: function (fab) { outils = fab; }, action: function (a) { actions.push(a); } };

  function renderMenu() {
    var m = $("menu");
    if (!m) return;
    m.replaceChildren();
    var md = navModel(), view = APP.view || "home", lists = (view === "lights"), here = "Accueil", i;
    function item(text, count, active, fn) {
      var b = el("button", "mitem" + (active ? " sel" : ""), "");
      b.appendChild(el("span", "", text));
      if (count !== null) b.appendChild(el("span", "mcount", String(count)));
      b.onclick = function () { closeMenu(); fn(); };
      m.appendChild(b);
      if (active) here = text;
    }
    function section(t) { m.appendChild(el("div", "mlabel", t)); }
    function roomItem(x) { item(nomEntier(x), x.panne ? "Injoignable" : x.count, lists && !APP.cat && APP.room === x.key, function () { goList(x.key, null); }); }
    function catItem(x) { item(x.label, x.count, false, function () { goCat(x.key); }); }
    function extItem(x) { item(x.label, x.count, view === x.key, function () { goView(x.key); }); }

    item("Accueil", null, view === "home", goHome);
    item("Tous les appareils", md.total, false, function () { goCat("tous"); });
    if (md.rooms.length || outils) section("Pièces");
    for (i = 0; i < md.rooms.length; i++) roomItem(md.rooms[i]);
    if (outils) m.appendChild(outils(closeMenu));
    section("Actions");
    item("Scènes", null, view === "scenes", goScenes);
    for (i = 0; i < actions.length; i++) (function (a) { item(a.label, null, view === a.key, function () { goView(a.key); }); })(actions[i]);
    if (md.cats.length || md.ext.length) section("Catégories");
    for (i = 0; i < md.cats.length; i++) catItem(md.cats[i]);
    for (i = 0; i < md.ext.length; i++) extItem(md.ext[i]);
    // V2.4 étape vocabulaire : vue Équipements (#viewEquip) titrée « Tous les appareils » ou du nom de la catégorie choisie
    if (view === "equip" && APP.equipements && APP.equipements.filtre) {
      var f = APP.equipements.filtre(), k = APP.cartes && f.indexOf("cat:") === 0 ? APP.cartes.toutes().filter(function (c) { return "cat:" + c.cle === f; })[0] : null;
      here = k ? k.libelle : f === "nouveaux" ? "Nouveaux appareils" : f === "absents" ? "Appareils absents" : "Tous les appareils";
    }
    if ($("where")) $("where").textContent = here;
    if ($("plNom")) $("plNom").textContent = $("plNom").title = lists && !APP.cat && APP.room !== "all" ? here : ""; // étape finitions : paysage, en-tête masqué : nom de la pièce dans sa ligne du haut
    if (APP.renderHome) APP.renderHome();
  }

  $("menuBtn").onclick = openMenu;
  $("scrim").onclick = closeMenu;
  $("homeBtn").onclick = function () { closeMenu(); goHome(); };

  $("alloff").onclick = function () {
    var n = 0, i;
    for (i = 0; i < APP.devices.length; i++) if (APP.devices[i].isOn === true) n++;
    if (!n) { APP.banner("Tout est déjà OFF.", "ok"); return; }
    APP.confirmer({ titre: "Tout OFF", texte: "Passer en OFF tous les appareils ON (" + n + ") ? Lumières et prises comprises.", ok: "Tout OFF" }, toutOff);
  };
  function toutOff() {
    if (APP.homeCascade) APP.homeCascade(); // étape lumiere : cartes de pièce éteintes l'une après l'autre
    APP.api("POST", "/api/actions/all-off", { confirm: true }, function (err, r) {
      if (err && !(r && r.failed)) APP.banner(err, "err"); else APP.bilan(r, "Tout est OFF.");
      APP.render();
    });
  }

  APP.onRender(renderMenu, 20);
})();
// FIN
