// @zone plan | Vue Lumieres, colonne gauche : puces de pieces, bulles (tile), piece en volume (volume.js : places de layout.json, vue orientee ou tournee, glisser en mode Organiser ; meubles, portes et fenetres : meubles.js, ouvertures.js, meubles-edition.js), selection (Tout selectionner, Aucune, compteur).
(function () {
  var $ = APP.$, el = APP.el, roomKey = APP.roomKey;
  function visible() {
    var o = [], i, d;
    for (i = 0; i < APP.devices.length; i++) { d = APP.devices[i]; if ((APP.room === "all" || roomKey(d) === APP.room) && (!APP.cat || d.kind === APP.cat)) o.push(d); }
    return o;
  }

  function renderRooms() {
    var box = $("rooms"); box.replaceChildren();
    // Pieces du modele de navigation (menu.js) : celles des appareils ON/OFF et, depuis la V1.4, celles sans lumiere ni prise (pieces-liste.js)
    var md = APP.nav ? APP.nav.model().rooms : [], rooms = [], hasNone = false, i, valid = { all: 1 };
    for (i = 0; i < md.length; i++) { valid[md[i].key] = 1; if (md[i].key === "none") hasNone = true; else rooms.push({ id: md[i].key, name: md[i].label }); }
    if (!valid[APP.room]) APP.room = "all";
    function chip(key, label) {
      var b = el("button", "chip" + (key === APP.room ? " sel" : ""), label);
      b.onclick = function () { APP.room = key; APP.render(); };
      box.appendChild(b);
    }
    chip("all", "Toutes");
    for (i = 0; i < rooms.length; i++) chip(rooms[i].id, rooms[i].name);
    if (hasNone) chip("none", "Autres");
  }

  // V2.4 étape piece-plan (demande du 04/12) : le plan est l'interface principale d'une pièce. Chaque matériel rangé dans la pièce y a sa forme : lampes et prises
  // (APP.devices, sélection APP.sel, réglages communs), autres équipements (GET /api/equipements, sélection APP.selEq : ceux qui ont un réglage), appareils indépendants
  // (GET /api/pieces/liste : caméra, lave-linge… ; appui = leur vue). Étape piece-volume (demande du 28/12) : le plan est la pièce en volume (volume.js), chaque forme une bulle.
  APP.selEq = {};
  var equip = [], equipLues = false, eqTimer = null, eqRev = 0;
  function lireEquip() {
    var r = ++eqRev;
    APP.api("GET", "/api/equipements", null, function (err, d) {
      if (r !== eqRev || err || !d || !Array.isArray(d.equipements)) return;
      equip = d.equipements.map(APP.prevues.adopter); equipLues = true; APP.render();
    });
  }
  function pieceAffichee() { return APP.view === "lights" && APP.room && APP.room !== "all" && !APP.cat; }
  // V2.4 étape piece-tuiles : liste des équipements (null avant la première lecture) et relecture, pour les tuiles de la pièce (pieces-tuiles.js)
  APP.planEquip = function () { return equipLues ? equip : null; };
  APP.planRelire = function () { lireEquip(); };
  // Pièce ouverte : équipements relus à l'entrée puis toutes les 15 s (page visible) ; quittée : plus de lecture
  // (et l'état d'un lave-linge rangé dans la pièce : étape formes-3d, son modèle 3D le montre)
  function relireLave() { if (APP.laveRelire && independantsDe(APP.room).some(function (a) { return cleGenre(a) === "lave"; })) APP.laveRelire(); }
  function suivre(ouverte) {
    APP.soleil.suivre(ouverte);
    if (ouverte) ecouter();
    if (ouverte && !eqTimer) { lireEquip(); relireLave(); eqTimer = setInterval(function () { if (!document.hidden && pieceAffichee()) { lireEquip(); relireLave(); } }, 15000); }
    if (!ouverte && eqTimer) { clearInterval(eqTimer); eqTimer = null; }
  }
  // Commande d'un équipement : état prévu puis relu remplacé (échec : relecture). Auditeur posé à la première pièce ouverte : APP.cartes est créé par des scripts chargés après celui-ci (au chargement, il ne l'était jamais)
  var ecoute = false;
  function ecouter() {
    if (ecoute || !APP.cartes) return;
    ecoute = true;
    APP.cartes.surEquipement(function (e, id) {
      if (!pieceAffichee()) return;
      if (!e) { lireEquip(); return; }
      for (var i = 0; i < equip.length; i++) if (equip[i].id === id) { equip[i] = Object.assign({}, e, { piece: equip[i].piece }); APP.render(); return; }
    });
  }
  function famille(eq) { return APP.cartes ? APP.cartes.famille(eq) : "repli"; }
  // Personne et traceur (famille presence, décision du 04/12) : toujours dans « Autres »
  function dansPiece(eq, piece) { return !eq.absent && (eq.piece && eq.piece.id && famille(eq) !== "presence" ? eq.piece.id === piece : piece === "none"); }
  // Équipements d'une pièce hors lampes et prises (déjà dans APP.devices) et hub ; aussi comptés sur les cartes de pièce (menu.js)
  function autresDe(piece, liste) {
    return (liste || []).filter(function (eq) { return dansPiece(eq, piece) && ["lampe", "prise", "hub"].indexOf(famille(eq)) < 0; });
  }
  APP.piecesAutresEquip = autresDe;
  // Appareils indépendants de la pièce (pieces-liste.js) qui ne sont pas déjà un équipement (simulés, rangés eux aussi localement)
  function independantsDe(piece) {
    var l = piece === "none" ? (APP.piecesAutres || []) : ((APP.piecesListe || []).filter(function (p) { return p.id === piece; })[0] || { independants: [] }).independants, vus = {};
    equip.forEach(function (e) { (e.elements || []).forEach(function (x) { vus[x] = 1; }); });
    APP.devices.forEach(function (d) { vus[d.id] = 1; });
    return (l || []).filter(function (a) { return !vus[a.id]; });
  }
  APP.selEqIds = function () {
    var o = [], k, e;
    for (k in APP.selEq) if (APP.selEq[k]) { e = equip.filter(function (x) { return x.id === k; })[0]; if (e && APP.equipements && APP.equipements.configurable(e)) o.push(k); }
    return o;
  };
  APP.selEquipements = function () { var ids = APP.selEqIds(); return equip.filter(function (e) { return ids.indexOf(e.id) >= 0; }); };
  APP.selVider = function () { APP.sel = {}; APP.selEq = {}; APP.telSel = false; };

  // Éléments du plan d'une pièce : {id, type: d | e | i, d | eq | a}
  function elements(room) {
    var o = [], v = visible(), i;
    for (i = 0; i < v.length; i++) o.push({ id: v[i].id, type: "d", d: v[i] });
    if (room === "all" || APP.cat) return o;
    if (equipLues) autresDe(room, equip).forEach(function (eq) { o.push({ id: eq.id, type: "e", eq: eq }); });
    independantsDe(room).forEach(function (a) { o.push({ id: a.id, type: "i", a: a }); });
    return o;
  }
  function cleGenre(a) { return APP.piecesChoix && APP.piecesChoix.cleGenre ? APP.piecesChoix.cleGenre(a.genre) : "appareil"; }
  function nomDe(x) { return x.type === "e" ? x.eq.nom : x.type === "i" ? x.a.nom : x.d.name; }
  // Valeur courte sous la forme : consigne d'un chauffage, position d'un store, sinon la première valeur lisible (rang)
  function etatEq(eq) {
    var C = APP.cartes, l = (eq.capacites || []).filter(function (c) { return c.groupe !== "informations" && c.type !== "aucune" && c.widget !== "puce" && !c.secret && !c.prive && c.valeur !== null && c.valeur !== undefined && typeof c.valeur !== "object"; });
    if (eq.joignable === false) return "Injoignable";
    return l.length && C ? C.texte(l[0]) : "";
  }

  function tile(x) {
    if (x.type === "e") return tileEq(x);
    if (x.type === "i") return tileInd(x.a);
    var d = x.d;
    var isLight = d.kind === "light";
    var on = d.isOn === true;
    var col = !on ? "var(--lampe-off)" : (isLight ? APP.colorOf(true, d.colorMode, d.hue, d.sat, d.temp) : APP.colorOf(true, "temperature", null, null, 2700));
    var lvl = (isLight && d.level !== null) ? d.level : 100;
    var w = el("div", "bub" + (on ? " on" : "") + (APP.sel[d.id] ? " sel" : "") + (d.reachable ? "" : " unreach"));
    w.setAttribute("data-id", d.id);
    w.appendChild(el("div", "bname", d.name));
    // V1.6 : la bulle est un vrai bouton (focus au clavier, nom et état lus : aria-label, aria-pressed = sélectionnée)
    var b = el("button", "bubble");
    b.type = "button";
    b.setAttribute("aria-label", d.name + " : " + (d.reachable ? (on ? "ON" : "OFF") : "injoignable"));
    b.setAttribute("aria-pressed", APP.sel[d.id] ? "true" : "false");
    if (!d.reachable) b.disabled = true;
    b.style.setProperty("--c", col);
    b.style.setProperty("--o", on ? (0.15 + 0.85 * lvl / 100).toFixed(2) : "0.22");
    b.style.setProperty("--g", on ? Math.round(22 * lvl / 100) + "px" : "0px");
    b.appendChild(el("div", "bfill"));
    b.appendChild(el("div", "bgloss"));
    // V1.4 : type dessiné dans la bulle (lumière, prise) ; vues à plat (Tous, catégories) : pièce sous la bulle (« Autres » par défaut)
    if (APP.piecesChoix) { var k = el("div", "bkind"); k.innerHTML = (APP.icones && APP.icones.element(d.id, 20)) || APP.piecesChoix.type(isLight ? "lumiere" : "prise"); b.appendChild(k); } // V2.1 : icône choisie dans la vue Équipements
    w.appendChild(b);
    if (APP.room === "all" || d.simule) w.appendChild(el("div", "bpiece", (d.simule ? "Simulé" + (APP.room === "all" ? " · " : "") : "") + (APP.room === "all" ? (d.room ? d.room.name : "Autres") : ""))); // V2.3 : appareil simulé marqué partout
    if (d.reachable) b.onclick = function () { APP.sel[d.id] = !APP.sel[d.id]; APP.render(); };
    return w;
  }
  // Équipement : bulle, sélectionnable ; le panneau montre ses commandes, ou ses données s'il n'a rien à régler (capteur)
  function tileEq(x) {
    var eq = x.eq, ok = APP.equipements && APP.equipements.configurable(eq), sel = ok && !!APP.selEq[eq.id], hs = eq.joignable === false;
    var on = (eq.capacites || []).some(function (c) { return c.cap === "onoff" && c.valeur === true; });
    var w = el("div", "bub beq" + (on ? " on" : "") + (sel ? " sel" : "") + (hs ? " unreach" : "") + (ok ? "" : " blecture"));
    w.setAttribute("data-id", eq.id); w.setAttribute("data-famille", famille(eq));
    w.appendChild(el("div", "bname", eq.nom));
    var b = el(ok ? "button" : "div", "bubble");
    var v = etatEq(eq);
    if (ok) { b.type = "button"; b.setAttribute("aria-pressed", sel ? "true" : "false"); b.onclick = function () { APP.selEq[eq.id] = !APP.selEq[eq.id]; APP.render(); }; }
    else b.setAttribute("role", "img");
    b.setAttribute("aria-label", eq.nom + (v ? " : " + v : ""));
    b.style.setProperty("--c", on ? APP.colorOf(true, "temperature", null, null, 2700) : "var(--lampe-off)");
    b.appendChild(el("div", "bfill"));
    b.appendChild(el("div", "bgloss"));
    var k = el("div", "bkind"); k.innerHTML = APP.equipements ? APP.equipements.dessin(eq) : ""; b.appendChild(k);
    w.appendChild(b);
    if (v) w.appendChild(el("div", "bpiece bval", v));
    return w;
  }
  // Appareil indépendant (caméra, lave-linge, famille SmartThings) : appui = sa vue habituelle
  function tileInd(a) {
    var w = el("div", "bub bind"), b = el("button", "bubble");
    w.setAttribute("data-id", a.id);
    w.appendChild(el("div", "bname", a.nom));
    b.type = "button";
    b.setAttribute("aria-label", a.nom + (a.vue ? " : ouvrir" : ""));
    b.appendChild(el("div", "bfill")); b.appendChild(el("div", "bgloss"));
    var k = el("div", "bkind"); if (APP.piecesChoix) k.innerHTML = APP.piecesChoix.type(cleGenre(a)); b.appendChild(k);
    if (a.vue) b.onclick = function () { if (a.vue === "home") APP.nav.home(); else APP.nav.vue(a.vue); };
    else b.disabled = true;
    w.appendChild(b);
    var l = cleGenre(a) === "lave" && APP.laveEtat ? APP.laveEtat(a.id) : null; // étape formes-3d : état connu d'un lave-linge, écrit aussi sous son modèle
    if (l) w.appendChild(el("div", "bpiece bval", typeof l.restantMin === "number" ? "Reste " + Math.floor(l.restantMin / 60) + ":" + ("0" + Math.round(l.restantMin) % 60).slice(-2) : l.libelle));
    return w;
  }

  APP.layout = {}; APP.volumes = {};
  APP.organize = false;
  var motifVu = false;

  // Disposition des pièces, relue à chaque actualisation (étape meubles-gardes) : aménagement fait depuis un autre écran, pièce locale devenue pièce du hub. Jamais pendant un geste ou un envoi ; réponse
  // ignorée si un envoi est parti depuis la demande (elle serait déjà vieille). Rendu seulement si quelque chose a changé.
  let enCours = 0, envois = 0;
  APP.envoyerPlan = function (chemin, corps, fn) { enCours++; envois++; APP.api("POST", chemin, corps, function (err, d) { enCours--; fn(err, d); }); };
  const trier = (k, v) => (v && typeof v === "object" && !Array.isArray(v) ? Object.keys(v).sort().reduce((o, c) => { o[c] = v[c]; return o; }, {}) : v);
  APP.memeValeur = (a, b) => JSON.stringify(a, trier) === JSON.stringify(b, trier);
  APP.relirePlan = loadLayout;
  function loadLayout() {
    if (enCours || APP.dragging) return;
    const n = envois, tard = () => enCours || envois !== n || APP.dragging;
    APP.api("GET", "/api/layout", null, function (err, d) {
      if (!err && d && d.layout && !tard() && !APP.memeValeur(d.layout, APP.layout)) { APP.layout = d.layout; APP.render(); }
    });
    // Étape piece-volume : dimensions de chaque pièce en mètres (pieces-volume.json), et celles d'office
    APP.api("GET", "/api/volumes", null, function (err, d) {
      if (!err && d && d.volumes && !tard()) {
        let change = [!APP.memeValeur(d.volumes, APP.volumes), ME.charger(d), PL.charger(d)].some(Boolean);
        if (d.nords && !APP.memeValeur(d.nords, APP.nords)) { APP.nords = d.nords; change = true; } // orientation (soleil.js)
        if (d.vitesses && !APP.memeValeur(d.vitesses, APP.vitesses)) { APP.vitesses = d.vitesses; change = true; } // vitesse de rotation (presentoir.js, vitesse.js)
        if (d.attentes) APP.attentes = d.attentes; // secondes avant de repartir
        APP.volumes = d.volumes; if (d.defaut) DEFAUT = d.defaut; if (d.bornes) BORNES = d.bornes; if (change) APP.render();
      }
      if (!err && d && d.lisible === false && !motifVu) { motifVu = true; APP.banner(String(d.motif || "Dimensions et meubles des pièces illisibles sur le serveur."), "warn"); } // V2.3 étape donnees-durables : une fois par chargement
    });
  }

  // ---------- pièce en volume (étape piece-volume, demande du 28/12) ----------
  const VOL = APP.volume, ME = APP.meublesEdition, PL = APP.placement, FO = APP.formes, FC = APP.formesChoix, PR = APP.presentoir, ZO = APP.planZoom, SE = APP.planSeule, ECART = 50; // px au moins entre deux formes hors du mode Organiser (cible de 44 px)
  let DEFAUT = { l: 5, p: 4, h: 2.5 }, BORNES = { l: [1, 20], p: [1, 20], h: [1.8, 6] };
  const dimsDe = (room) => (Object.prototype.hasOwnProperty.call(APP.volumes, room) ? APP.volumes[room] : DEFAUT);
  // Vue de chaque pièce [azimut, élévation], et 1 en plus si elle s'affiche en 2D (étape vue-2d, demande du 29/12 : pièce surchargée) ; propre à cet appareil (localStorage « vues-pieces »)
  let vues = {}, rotation = 0;
  try { vues = JSON.parse(localStorage.getItem("vues-pieces")) || {}; } catch (e) { vues = {}; }
  if (typeof vues !== "object" || Array.isArray(vues)) vues = {};
  const vueDe = (room) => VOL.normer(Object.prototype.hasOwnProperty.call(vues, room) ? vues[room] : null);
  const est2d = (room) => Object.prototype.hasOwnProperty.call(vues, room) && Array.isArray(vues[room]) && vues[room][2] === 1;
  // 3D : l'angle du présentoir (presentoir.js), jamais enregistré ; 2D, ou animations réduites : la vue gardée
  const vueCourante = (room) => (!est2d(room) && PR.vue(room)) || vueDe(room);
  const vueAffichee = (room) => (est2d(room) ? VOL.dessus(vueDe(room)) : vueCourante(room));
  function changerVue(room, v, ecrire) { if (est2d(room) || !PR.changer(room, v)) garderVue(room, v, ecrire); }
  function garderVue(room, v, ecrire, deux) {
    vues[room] = VOL.normer(v).concat((deux === undefined ? est2d(room) : deux) ? [1] : []);
    if (ecrire) try { localStorage.setItem("vues-pieces", JSON.stringify(vues)); } catch (e) { /* stockage indisponible : vue gardée jusqu'au rechargement */ }
  }
  // Éclairages d'une pièce hors des lampes du hub (étape lumiere-murs, demande du 30/12) : prise dont le modèle 3D (choisi, ou d'office d'après son icône) est un éclairage ; autres équipements de même (interrupteur d'une
  // guirlande) qui ont un ON / OFF commandable : {eq, c}. Employés par le bouton lumière de la carte de la pièce (home.js)
  APP.eclairage = {
    device: (d) => d.kind === "light" || modeleDe({ type: "d", id: d.id, d }).type === "lampe",
    autres: (piece) => (APP.equipements && APP.equipements.liste && APP.cartes ? autresDe(piece, APP.equipements.liste()) : []).filter((eq) => modeleDe({ type: "e", id: eq.id, eq }).type === "lampe")
      .map((eq) => ({ eq, c: APP.cartes.de(eq, "onoff") })).filter((x) => x.c && x.c.ecriture === true)
  };
  function familleVolume(x) {
    if (x.type === "d") return x.d.kind === "light" ? "lampe" : "prise";
    return x.type === "e" ? famille(x.eq) : cleGenre(x.a);
  }
  // Étape formes-3d (demande du 29/12) : chaque appareil a un modèle 3D (formes-choix.js), dessiné à la place de sa bulle dans la vue 3D ; la 2D garde les bulles
  const modeleDe = (x) => FC.modele(x, familleVolume(x));
  // Hauteur (m) d'un appareil en x, y : choisie (placements.js), sinon celle de son modèle, posé sur le meuble à support qu'il y a dessous
  function hauteurEn(P, room, id, m, x, y) { return PL.hauteur(P, room, id, FO.hauteur(P, m, x === undefined ? null : APP.mobilier.support(P, ME.de(room).meubles, x, y))); }
  // Places en mètres : celles de layout.json (% de la longueur et de la largeur), sinon une place d'office (jamais enregistrée tant qu'un Admin ne déplace rien)
  let officeCle = "", office = {};
  function places(room, liste) {
    const P = dimsDe(room), garde = APP.layout[room] || {}, out = {}, reste = [], M = {};
    liste.forEach((x) => {
      const m = M[x.id] = modeleDe(x), g = garde[x.id], z = hauteurEn(P, room, x.id, m);
      if (g) out[x.id] = { x: g.x * P.l / 100, y: g.y * P.p / 100, z }; else reste.push({ id: x.id, famille: m.type, z, mur: m.pose === "mur" || (m.pose !== "plafond" && VOL.mural(m.type)) });
    });
    const cle = JSON.stringify([P, reste, out]);
    if (cle !== officeCle) { officeCle = cle; office = VOL.placer(P, reste, Object.keys(out).map((k) => out[k])); }
    for (const k in office) out[k] = office[k];
    const r = {}; for (const k in out) if (M[k]) r[k] = { x: out[k].x, y: out[k].y, z: hauteurEn(P, room, k, M[k], out[k].x, out[k].y) };
    return r;
  }
  // Panneau de commande ouvert ou non, la pièce ne bouge pas : place mesurée panneau fermé, largeur calculée panneau ouvert (paysage : moins le panneau, sauf s'il glisse à la place des
  // widgets) ; trop d'appareils pour cette place : la pièce grandit et l'on fait défiler son cadre (#plCadre). Portrait : pas plus haute que large.
  function hauteurAuto(x) { const P = dimsDe(APP.room), q = places(APP.room, elements(APP.room).filter((e) => !PL.hors(APP.room, e.id)))[x.id]; return FO.hauteur(P, modeleDe(x), q ? APP.mobilier.support(P, ME.de(APP.room).meubles, q.x, q.y) : null); }
  let planL = 0, planH = 0, planV = 0, planG = 0, scene = null; // planV : largeur de la vue à cette mesure ; planG : hauteur prise aux boutons effacés
  function mesurer(n) {
    const portrait = window.matchMedia("(orientation: portrait)").matches, vue = $("viewLights"), cadre = $("plCadre");
    if (planL && !portrait && vue.classList.contains("q-ouvert")) planL += vue.clientWidth - planV; // panneau ouvert, rail réduit ou rendu (étape barre-laterale) : la pièce prend la largeur gagnée
    planV = vue.clientWidth;
    if (!portrait && vue.classList.contains("q-ouvert")) planH += SE.gain() - planG; // de même en hauteur, boutons de la pièce effacés ou rendus (plan-seule.js) ; portrait : sa largeur la limite
    planG = SE.gain();
    if (!vue.classList.contains("q-ouvert") || !planL) { const r = cadre.getBoundingClientRect(); if (r.width) { planL = r.width + (parseFloat(getComputedStyle(cadre).marginRight) || 0); planH = r.height + (portrait && HORS.offsetHeight ? HORS.offsetHeight + 10 : 0); } } // place prise par la carte « Hors de la pièce » : rendue (la pièce ne bouge pas)
    // Colonne réduite (colonnes.js) : toute la largeur à la pièce, moins le panneau dès qu'une sélection l'ouvre ; ouverte : elle a déjà sa place, ou la place est gardée à droite
    const regle = vue.classList.contains("pl-regle"), entiere = APP.colonnes.reduite(regle ? "organiser" : "piece") ? regle || ![APP.sel, APP.selEq].some((s) => Object.values(s || {}).some(Boolean)) : regle || vue.classList.contains("pv-cote");
    let w = portrait || entiere ? planL : planL - (APP.tel ? planL * 0.46 + 15 : 374), h = portrait ? Math.min(planH, w * 1.02) : planH;
    if (portrait) { cadre.style.height = Math.round(h) + "px"; cadre.style.flex = "none"; }
    const f = Math.sqrt(Math.max(1, n * ECART * ECART * 1.5 / (w * h * 0.5)));
    return { w: Math.round(w * f), h: Math.floor(h * f) };
  }
  function rendreVolume(box, v, org) {
    SE.poser();
    const t = mesurer(v.length), P = dimsDe(APP.room), pl = places(APP.room, v);
    box.style.width = t.w + "px"; box.style.height = t.h + "px";
    scene = { room: APP.room, P, org, w: t.w, h: t.h, cam: null, K: FO.reference(P, t.w, t.h), formes: v.map((x) => ({ x, id: x.id, el: tile(x), q: pl[x.id], m: modeleDe(x), e: FC.etat(x, familleVolume(x)) })) };
    Object.assign(scene, ME.de(APP.room)); FO.degrades(); VOL.degrades(); // meubles, ouvertures
    if (org) ME.prises(box, scene); // avant les formes : une forme se touche toujours avant un meuble
    const TEXTES = [".bname", ".bpiece"];
    scene.formes.forEach((f) => { TEXTES.forEach((c) => { const e = montres.has(f.id + c) ? null : f.el.querySelector(c); if (e) { e.style.visibility = "hidden"; e.style.opacity = 0; } }); if (org) attachDrag(f.el, f); box.appendChild(f.el); });
    // tailles des textes mesurées une fois : la vue tourne ensuite sans aucune mesure
    const zone = document.createRange();
    scene.formes.forEach((f) => { f.textes = TEXTES.map((c) => { const e = f.el.querySelector(c); if (!e) return null; zone.selectNodeContents(e); const r = zone.getBoundingClientRect(); return { e, w: r.width, h: r.height, nom: c === ".bname", cle: f.id + c }; }).filter(Boolean); });
    poser();
  }
  // Étape angle-libre (demande du 01/01 : « ils apparaissent puis disparaissent aussitôt ») : textes affichés au dernier dessin. Un rendu recrée les formes : un texte caché l'est dès sa création (avant toute mesure), sinon le fondu de la
  // pièce qui tourne (plan.css) le montrait entier puis l'effaçait, à chaque lecture
  const montres = new Set();
  const choisi = (id) => !!(APP.sel[id] || APP.selEq[id] || choisie === id);
  // Bouton T (étape textes, demande du 01/01) : noms et valeurs des appareils affichés (d'office) ou masqués dans toutes les pièces, sur cet appareil (localStorage « plan-textes ») ; masqués, ceux d'un appareil choisi restent
  let textes = true;
  try { textes = localStorage.getItem("plan-textes") !== "0"; } catch (e) { /* stockage indisponible : affichés */ }
  const dits = (f) => (textes || choisi(f.id) ? f.textes : []);
  function majTextes() { const b = $("plTextes"); b.classList.toggle("sel", textes); b.setAttribute("aria-pressed", textes ? "true" : "false"); b.title = textes ? "Masquer le texte des appareils" : "Afficher le texte des appareils"; }
  // Forme en 3D : son modèle, sauf en 2D, en vue presque de dessus (un appareil au mur n'y serait qu'un trait) et pour le modèle « Bulle » ; place (g), demi-taille à l'écran (t), bouton posé dessus (44 à 120 px)
  function situer(f) {
    const S = scene, cam = S.cam; f.f3 = !est2d(S.room) && cam.aplat < 0.96 && f.m.cle !== "bulle";
    f.el.classList.toggle("fo", f.f3); if (!f.f3) { f.t = [22, 22]; return cam.p(f.q.x, f.q.y, f.q.z); }
    f.g = FO.placer(S.P, cam, f.m, f.q, S.K, APP.mobilier.support(S.P, S.meubles, f.q.x, f.q.y)); f.t = FO.demi(cam, f.g.b).map((v) => Math.max(22, v + 2));
    ["--bl", "--bh"].forEach((k, i) => f.el.style.setProperty(k, Math.min(60, f.t[i]).toFixed(1) + "px")); f.el.style.setProperty("--dh", f.t[1].toFixed(1) + "px");
    return cam.p(f.g.c[0], f.g.c[1], f.g.c[2]);
  }
  // Son dessin, décalé de dx, dy px quand les formes sont écartées ; choisie : contour de sa boîte
  function dessiner3d(f) {
    f.n.setAttribute("class", "fo-app" + (f.g.voile ? " fo-voile" : "") + (f.e.hs ? " fo-hs" : "")); f.n.setAttribute("transform", "translate(" + f.d[0].toFixed(1) + " " + f.d[1].toFixed(1) + ")");
    const t = VOL.svg("g", {}); t.innerHTML = FO.dessin(scene.cam, f.m, f.g, f.e) + (choisi(f.id) ? '<polygon class="fo-contour" points="' + FO.contour(scene.cam, f.g.b) + '"/>' : ""); VOL.aligner(f.n, Array.from(t.children));
  }
  function noeud3d(f, i) {
    if (!f.n) { f.n = VOL.svg("g", { "data-forme": f.id }); f.n.garde = true; } f.n.id = "foa" + i; f.n.style.setProperty("--l", f.e.couleur ? "color-mix(in srgb," + f.e.couleur + " " + Math.round(100 * f.e.force) + "%,var(--fo-opale))" : "var(--fo-ambre)"); f.n.style.setProperty("--lf", f.e.force || 1);
    dessiner3d(f); return f.n;
  }
  // Étape lumiere : lampes qui viennent de passer ON (age) ou OFF (part : dernière lumière connue, qui s'éteint) depuis moins de --t-lumiere ; à l'ouverture d'une pièce, rien ne s'anime. La pièce est redessinée
  // plusieurs fois par commande (appui, réponse, relecture) : l'âge fait reprendre l'animation, jamais recommencer
  const DUREE_LUM = 650;
  let lumiere = null;
  function suivreLumiere(room, halos) {
    const t = performance.now(), neuve = !lumiere || lumiere.room !== room, av = neuve ? { on: new Map(), off: new Map() } : lumiere, on = new Map(), off = new Map(av.off);
    halos.forEach((h) => { const v = av.on.get(h.id), t0 = v ? v.t0 : neuve ? -Infinity : t; on.set(h.id, { t0, h: Object.assign({}, h) }); off.delete(h.id); if (t - t0 < DUREE_LUM) h.age = t - t0; });
    av.on.forEach((v, id) => { if (!on.has(id)) off.set(id, { t0: t, h: v.h }); });
    off.forEach((v, id) => { if (t - v.t0 < DUREE_LUM) halos.push(Object.assign({}, v.h, { age: t - v.t0, part: true })); else off.delete(id); });
    lumiere = { room, on, off };
  }
  // Pose la pièce et ses formes d'après la vue : modèles 3D ou bulles, puis noms et valeurs, cachés quand ils toucheraient une forme ou un texte déjà posé (jamais le nom d'une forme choisie), puis dessin
  function poser() {
    const S = scene, box = $("tiles"), cam = S.cam = ZO.cadrer(VOL.camera(S.P, vueAffichee(S.room), S.w, S.h, est2d(S.room) ? VOL.MARGES_2D : null), ZO.vue(S.room + (est2d(S.room) ? "|2d" : ""))), F = S.formes, rangs = F.map((f, i) => i);
    const vrais = F.map(situer); let pts = vrais;
    // Agrandie (plan-zoom.js) : formes écartées dans toute la pièce agrandie, pas seulement dans ce que le cadre en montre ; arrondi : déplacée sans changer de taille, le calcul gardé resservira
    const Z = cam.zoom, etendre = (f) => f(pts.map((p) => [Math.round((p[0] - Z.x) * 100) / 100, Math.round((p[1] - Z.y) * 100) / 100]), S.w * Z.s, S.h * Z.s).map((p) => [p[0] + Z.x, p[1] + Z.y]);
    // 3D : toujours à leur vraie place, elles ne glissent pas l'une par rapport à l'autre quand la pièce tourne (étape pieces-fixes) ; presque de dessus : bulles écartées dans la pièce, pas à l'écran.
    // 2D : écartées avec leurs textes, un trait mène à leur vraie place ; mode Organiser : chaque forme à sa vraie place, sauf deux formes l'une sur l'autre en 2D (même mur, deux hauteurs)
    if (S.org) { if (est2d(S.room)) pts = etendre((q, w, h) => VOL.ecarter(q, 44, w, h)); } else pts = est2d(S.room) ? etendre((q, w, h) => VOL.degager(q, F.map((f) => { const l = Math.max(22, ...dits(f).map((t) => t.w / 2)) + 3, t = (nom) => dits(f).filter((x) => x.nom === nom).reduce((s, x) => s + x.h + 1, 0); return [l, 25 + t(true), l, 24 + t(false)]; }), w, h)) : cam.aplat >= 0.96 ? VOL.ecarterDessus(S.P, cam, F.map((f) => f.q), ECART / S.K) : pts;
    const large = (f) => (f.f3 ? Math.round(f.t[0] * f.t[1] / 300) : 0);
    F.forEach((f, i) => { f.d = [pts[i][0] - vrais[i][0], pts[i][1] - vrais[i][1]]; });
    rangs.slice().sort((a, b) => large(F[b]) - large(F[a]) || cam.prof(F[a].q.x, F[a].q.y) - cam.prof(F[b].q.x, F[b].q.y)).forEach((i, n) => { const y = F[i].el.style; y.left = pts[i][0].toFixed(1) + "px"; y.top = pts[i][1].toFixed(1) + "px"; y.zIndex = n + 1 + (choisi(F[i].id) ? F.length : 0); }); // les petites sur les grandes, puis la plus proche devant, une forme choisie au-dessus de toutes
    const poses = [], touche = (a, b) => a[0] < b[2] && b[0] < a[2] && a[1] < b[3] && b[1] < a[3], rond = pts.map((p, i) => { const t = F[i].t; return [p[0] - t[0], p[1] - t[1], p[0] + t[0], p[1] + t[1]]; });
    const bas = pts.map((p, i) => p[1] + (F[i].f3 ? F[i].t[1] : 0)), ordre = rangs.sort((a, b) => choisi(F[b].id) - choisi(F[a].id));
    for (const nom of [true, false]) ordre.forEach((i) => F[i].textes.filter((t) => t.nom === nom).forEach((t) => {
      const p = pts[i], g = p[0] < 0 || p[0] > S.w ? p[0] - t.w / 2 : Math.max(2, Math.min(S.w - t.w - 2, p[0] - t.w / 2)), // hors du cadre (pièce agrandie) : avec sa forme
        y = nom ? p[1] - F[i].t[1] - 3 - t.h : p[1] + F[i].t[1] + 1, r = [g, y, g + t.w, y + t.h];
      const cache = !dits(F[i]).length || !(nom && choisi(F[i].id)) && (y < 0 || y + t.h > S.h || rond.some((k, j) => j !== i && touche(r, k)) || poses.some((k) => touche(r, k)));
      t.e.style.visibility = cache ? "hidden" : ""; t.e.style.opacity = cache ? 0 : ""; t.e.style.transform = "translateX(" + (g + t.w / 2 - p[0]).toFixed(1) + "px)";
      if (cache) montres.delete(t.cle); else montres.add(t.cle);
      if (!cache) { poses.push(r); if (!nom) bas[i] = y + t.h + 2; }
    }));
    const halos = F.map((f) => { const l = FC.lumiere(f.x, f.m, f.e); return l && { x: f.q.x, y: f.q.y, z: f.q.z, couleur: l.couleur, force: l.force, id: f.id }; }).filter(Boolean);
    suivreLumiere(S.room, halos);
    // trait du pied : de la forme, ou du bas de sa valeur affichée, jusqu'au sol ; un modèle 3D n'en a que s'il flotte, si on l'a écarté de sa place, ou en mode Organiser s'il n'est pas au sol
    const fils = F.filter((f) => !f.f3 || f.g.flotte || Math.hypot(f.d[0], f.d[1]) > 8 || (S.org && f.g.b[2] > 0.05)).map((f) => { const i = F.indexOf(f), a = cam.p(f.q.x, f.q.y, 0), b = pts[i], u = bas[i] > b[1] ? Math.min(1, (bas[i] - b[1]) / Math.max(1, a[1] - b[1])) : 0; return { id: f.id, x: f.q.x, y: f.q.y, z: f.q.z, bout: [b[0] + (a[0] - b[0]) * u, b[1] + (a[1] - b[1]) * u], sel: choisi(f.id), couvert: bas[i] > b[1] && a[1] > b[1] && a[1] < bas[i] + 2 }; });
    const autres = F.filter((f) => f.f3).map((f, i) => ({ b: f.g.b, noeud: noeud3d(f, i), id: "foa" + i }));
    // lumière du jour (étape maquette) : par les fenêtres, moins ce que cachent les stores posés devant, et par les portes connectées ouvertes (étape portes-lumiere : modèle de porte, ou capteur seul posé contre une porte dessinée) ; vue 3D seulement
    const vol = !est2d(S.room), baies = vol ? APP.soleil.ouvertes(S.P, S.ouvertures, F.filter((f) => f.m.type === "ouverture" && f.m.cle === "contact" && f.e.on).map((f) => f.q)) : S.ouvertures;
    const passages = F.filter((f) => vol && f.m.passage).map((f) => FO.passage(S.P, f.m, FO.placer(S.P, cam, f.m, f.q, S.K), f.e)).filter(Boolean), rais = vol ? APP.soleil.rais(S.room, S.P, baies, S.meubles, F.filter((f) => f.m.type === "store" && typeof f.e.pos === "number" && !f.e.nul).map((f) => ({ x: f.q.x, y: f.q.y, part: f.e.pos })), passages) : null;
    const meubles = APP.mobilier.dessiner(S.P, cam, S.meubles, S.org ? ME.choisi("m") : null, autres, halos, rais).concat(autres.filter((a) => a.couvert).map((a) => VOL.svg("use", { href: "#" + a.id, class: "fo-fantome" }))), murs = APP.baies.dessiner(S.P, cam, baies, S.org ? ME.choisi("o") : null);
    if (S.org) ME.placer(S);
    const vieux = box.querySelector(".vo-svg"), svg = VOL.dessin(S.P, cam, { dans: vieux, halos, murs, meubles, cotes: S.org, fils, sol: vol, rais, jour: vol && APP.soleil.jour(), emprises: vol ? APP.mobilier.emprises(S.P, S.meubles) : null });
    if (!vieux) box.prepend(svg);
  }
  // 3D : formes à leur vraie place, dont l'une peut couvrir l'autre : l'appui va, parmi celles qui sont sous le doigt, à celle dont le milieu est le plus proche ; chacune reste donc touchable
  $("tiles").addEventListener("click", function (e) {
    const S = scene, w = e.detail && S && !S.org && e.target.closest ? e.target.closest(".bub.fo") : null; if (!w) return;
    const sous = S.formes.filter((f) => f.f3).map((f) => { const b = f.el.querySelector(".bubble"), r = b && b.getBoundingClientRect(); return r && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom ? { b, el: f.el, d: Math.hypot(e.clientX - (r.left + r.right) / 2, e.clientY - (r.top + r.bottom) / 2) } : null; }).filter(Boolean).sort((a, b) => a.d - b.d);
    const ici = sous.filter((x) => x.el === w)[0]; // absent : appui au ras de son bord, à moins d'un pixel
    if (sous[0] && (!ici || sous[0].d < ici.d - 1)) { e.stopPropagation(); e.preventDefault(); sous[0].b.click(); }
  }, true);
  // Forme déplacée (doigt, clavier) : elle seule et son pied suivent
  function suivreForme(f) {
    const p = situer(f), g = $("tiles").querySelector('[data-fil="' + CSS.escape(f.id) + '"]');
    f.el.style.left = p[0].toFixed(1) + "px"; f.el.style.top = p[1].toFixed(1) + "px";
    if (f.f3) { f.d = [0, 0]; dessiner3d(f); }
    if (g) VOL.tendre(g, scene.cam, f.f3 ? { x: f.q.x, y: f.q.y, z: f.q.z, bout: p } : f.q);
  }
  // Point de l'écran -> place (m) à la hauteur de la forme, gardée dans la pièce ; collée au mur s'il est tout près (sauf au clavier : un pas de 10 px ne quitterait jamais le mur)
  // Modèle 3D : le point visé est son milieu ; un modèle qui se pose sur un meuble : d'abord le dessus des meubles
  function viser(f, px, py, libre) {
    const S = scene, demi = f.f3 ? f.g.c[2] - f.q.z : 0, sur = (x, y) => APP.mobilier.support(S.P, S.meubles, x, y), en = (z) => { const q = S.cam.inv(px, py, z + demi); return VOL.caler(S.P, q[0], q[1], libre); };
    let c = null;
    if (f.f3 && f.m.pose === "dessus" && !PL.choisie(S.room, f.id)) for (const z of new Set(S.meubles.map((o) => (APP.mobilier.type(o) || {}).support).filter(Boolean).sort((a, b) => b - a))) { const q = en(z); if (!c && sur(q[0], q[1]) === z) c = q; }
    c = c || en(hauteurEn(S.P, S.room, f.id, f.m));
    if (f.f3) c = FO.placer(S.P, S.cam, f.m, { x: c[0], y: c[1], z: f.q.z }, S.K, null).pied; // un grand modèle s'arrête au bord : sa place enregistrée aussi
    f.q = { x: c[0], y: c[1], z: hauteurEn(S.P, S.room, f.id, f.m, c[0], c[1]) };
  }

  function saveRoom(corps) {
    APP.envoyerPlan("/api/layout", corps, function (err) {
      if (err) { APP.banner("Positions non enregistrées : " + err, "err"); loadLayout(); }
    });
  }
  // Étape ergonomie : placer sans glisser : toucher une forme la choisit (choisie), toucher ensuite sa place sur le plan l'y pose ; au clavier, les flèches la déplacent de 10 px
  // (id gardé jusqu'à la sortie du mode, au changement de pièce ou à un second appui sur la même forme)
  var choisie = null, surForme = false;
  // Place de la forme id enregistrée, et places d'office des autres formes affichées, pour qu'elles ne bougent plus (étape meubles-gardes : le serveur ne garde celles-ci que pour un appareil sans place, et ne touche à rien d'autre)
  function enregistrerPlaces(id) {
    const S = scene, avant = APP.layout[S.room] || {}, positions = {}, office = {}, pc = (v, n) => Math.round(Math.max(0, Math.min(100, v / n * 100)) * 10) / 10;
    S.formes.slice().sort((a, b) => (b.id === id) - (a.id === id)).slice(0, 80).forEach((f) => { if (f.id === id || !avant[f.id]) (f.id === id ? positions : office)[f.id] = { x: pc(f.q.x, S.P.l), y: pc(f.q.y, S.P.p) }; });
    APP.layout[S.room] = Object.assign({}, office, avant, positions);
    saveRoom({ room: S.room, positions, office });
  }
  function auClavier(w, f) {
    var id = f.id, b = w.querySelector(".bubble") || w;
    b.tabIndex = 0; b.setAttribute("aria-pressed", choisie === id ? "true" : "false");
    b.onkeydown = function (e) {
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], p, n;
      if (e.key === "Enter" || e.key === " ") d = [0, 0];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      if (d[0] || d[1]) {
        choisie = id; p = scene.cam.p(f.q.x, f.q.y, f.f3 ? f.g.c[2] : f.q.z); // sa vraie place : un modèle plaqué au mur s'en détache après quelques appuis
        viser(f, p[0] + d[0] * 10, p[1] + d[1] * 10, true); enregistrerPlaces(id);
      } else choisie = choisie === id ? null : id;
      APP.render();
      n = $("tiles").querySelector('.bub[data-place="' + CSS.escape(id) + '"]'); // forme reconstruite : le focus y revient
      if (n) (n.querySelector(".bubble") || n).focus({ preventScroll: true });
    };
  }
  // Appareil et meuble (étape meubles) : un seul choisi à la fois ; appareil choisi, meuble touché : c'est la destination de l'appareil
  APP.planOublier = function () { choisie = null; };
  // Étape modeles-cuisine (demande du 29/12) : un seul endroit décide de ce que le doigt prend (plan-doigt.js) : glissé, l'élément choisi s'il est dessous, sinon le premier ; appui : le premier, encore un appui au même endroit : celui qu'il cache
  let dernier = null, pris = false; // dernier appui {x, y} ; élément pris par ce doigt : la pièce ne tourne pas
  $("tiles").addEventListener("pointerdown", function (e) {
    const S = scene; if (!e.isPrimary || (e.pointerType === "mouse" && e.button !== 0)) return;
    surForme = pris = false; if (!S || !S.org || !$("tiles").classList.contains("org")) return;
    const r = $("tiles").getBoundingClientRect(), D = APP.doigt, x = e.clientX, y = e.clientY, encore = !!dernier && Math.hypot(x - dernier.x, y - dernier.y) <= 24;
    const t = D.suite(D.ordre(D.formes(S, x - r.left, y - r.top), ME.sous(x, y)), choisie ? { s: "f", k: choisie } : ME.courant(), encore), q = t.glisse || (ME.pres(x, y) ? ME.courant() : null); // rien sous le doigt : l'élément choisi, s'il est tout près
    surForme = !t.ici; dernier = null;
    const appui = function () {
      if (t.ici) return; // destination de l'élément choisi : l'appui (click) l'y pose
      choisie = null; ME.oublier(); dernier = { x, y };
      if (t.appui) { if (t.appui.s === "f") choisie = t.appui.k; else ME.choisir(t.appui.s, t.appui.k); }
      APP.render();
    };
    if (q) { pris = true; ZO.laisser(); tenir(e); }
    if (q) { if (q.s === "f") saisir(S.formes.filter((f) => f.id === q.k)[0], e, appui); else ME.saisir(e, q.s, q.k, appui); }
  });
  // Étape deplacer (demande du 31/12) : élément pris, la page ne défile plus jusqu'au lever du doigt. touch-action ne suffit pas sur les dessins SVG : le navigateur prenait le geste pour un défilement et
  // l'annulait (pointercancel) après quelques pixels. Posé sur le point touché : même retiré de la page pendant le geste (porte redessinée), il reçoit seul les évènements tactiles
  function tenir(e) {
    if (e.pointerType === "mouse") return;
    const n = e.target, bloquer = (ev) => { if (ev.cancelable) ev.preventDefault(); };
    n.addEventListener("touchmove", bloquer, { passive: false });
    ["touchend", "touchcancel"].forEach((t) => { n.addEventListener(t, () => { n.removeEventListener("touchmove", bloquer); }, { once: true }); });
  }
  $("tiles").addEventListener("click", function (e) {
    if (surForme || vueBougee || ME.glisse() || !APP.organize || !scene || !$("tiles").classList.contains("org")) return;
    const r = $("tiles").getBoundingClientRect(), f = scene.formes.filter((x) => x.id === choisie)[0];
    if (!choisie) { if (ME.poserIci(e.clientX - r.left, e.clientY - r.top)) APP.render(); return; }
    const id = choisie; choisie = null;
    if (f) { viser(f, e.clientX - r.left, e.clientY - r.top); enregistrerPlaces(id); } else rentrer(id, e.clientX - r.left, e.clientY - r.top);
    APP.render();
  });
  // Appareil choisi (mode Organiser, Admin) : oublié s'il n'est plus dans la pièce ; un seul choisi à la fois, meuble ou appareil. Pas de consigne écrite (demande du 29/12) : la rubrique d'aide piece-plan dit comment faire
  function verifierChoix(org, v) { if (!org || !APP.admin() || !v.some((x) => x.id === choisie)) choisie = null; if (choisie) ME.oublier(); }

  function attachDrag(w, f) {
    const id = f.id;
    w.setAttribute("data-place", id);
    if (choisie === id) w.classList.add("choisie");
    auClavier(w, f);
  }
  // Forme prise par le doigt ; appui : à faire s'il se lève sans avoir bougé
  function saisir(f, e, appui) {
    const id = f.id, w = f.el, p = [parseFloat(w.style.left), parseFloat(w.style.top)], x0 = e.clientX, y0 = e.clientY; // d'où elle s'affiche : elle suit le doigt
    let moved = false;
    APP.dragging = true;
    w.classList.add("drag");
    try { w.setPointerCapture(e.pointerId); } catch (x) {}
    w.onpointermove = function (ev) {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      if (!moved && Math.abs(dx) < 6 && Math.abs(dy) < 6) return; // doigt posé : un appui, pas un glisser
      moved = true; viser(f, p[0] + dx, p[1] + dy); suivreForme(f); HORS.classList.toggle("pl-cible", dansHors(ev));
    };
    w.onpointerup = w.onpointercancel = function (ev) {
      w.onpointermove = null; w.onpointerup = null; w.onpointercancel = null;
      APP.dragging = false;
      HORS.classList.remove("pl-cible");
      if (moved && ev.type === "pointerup" && dansHors(ev)) sortir(id); // sa place dans la pièce est gardée
      else if (moved) { choisie = null; enregistrerPlaces(id); }
      else if (ev.type === "pointerup") { w.classList.remove("drag"); appui(); return; }
      APP.render();
    };
    e.preventDefault();
  }
  // Carte « Hors de la pièce » (demande du 29/12 : « des capteurs inutiles à placer dans la pièce (météo par exemple) ») : appareils de la pièce sans place dans le volume, avec leur valeur ; choisis
  // comme les autres. Mode Organiser : y glisser une forme, ou la toucher puis toucher la carte ; en ressortir de même. Paysage sans widgets : à droite de la pièce, là où glisse le panneau ; sinon sous elle.
  function dansHors(e) { const c = $("viewLights").classList.contains("pl-regle") ? $("plVolet") : HORS, r = c.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom; }
  function sortir(id) { PL.sortir(APP.room, id); choisie = null; }
  // De retour dans la pièce : au point visé, sinon à sa place d'avant ou d'office
  function rentrer(id, px, py) {
    const S = scene, x = elements(APP.room).filter((e) => e.id === id)[0]; if (!x || !S || S.room !== APP.room || !PL.hors(S.room, id)) return;
    PL.rentrer(S.room, id);
    if (px === undefined) return;
    const m = modeleDe(x), f = { id, x, m, q: { x: 0, y: 0, z: hauteurEn(S.P, S.room, id, m) } }; if (!est2d(S.room) && m.cle !== "bulle") { f.g = FO.placer(S.P, S.cam, m, f.q, S.K, null); f.f3 = true; }
    viser(f, px, py); S.formes.push(f); enregistrerPlaces(id);
  }
  // Paysage, mode Organiser (étape barre-piece, demande du 29/12) : réglages du plan et des objets et carte « Hors de la pièce » dans un volet à droite (#plVolet), à la place des widgets et du panneau de
  // commande (même largeur : la pièce ne change pas de taille) ; portrait : sous le titre « Plan ». Rien ne change de place pendant une saisie (clavier de l'écran). Rend vrai si le volet sert.
  function rangerVolet(org) {
    const vo = $("plVolet"), cmd = $("plCmd"), a = document.activeElement, la = vo.style.display !== "none", oui = org && !window.matchMedia("(orientation: portrait)").matches;
    if (oui !== la && !(org && cmd.contains(a) && a.tagName === "INPUT")) deplacer(oui);
    const sert = $("plVolet").style.display !== "none"; $("viewLights").classList.toggle("pl-regle", sert); // APP.showTab efface les classes de la vue
    return sert;
  }
  function deplacer(oui) {
    const vo = $("plVolet"), cmd = $("plCmd"); vo.style.display = oui ? "" : "none";
    if (oui) { $("plCarte").appendChild(cmd); $("plActions").prepend($("mbAjouter"), $("foModele")); }
    else { $("plTete").before(cmd); $("plVue").after($("mbAjouter"), $("foModele")); }
  }
  // Carte « Hors de la pièce » : dans le volet des réglages, au bas de la colonne de widgets, à droite de la pièce (paysage), ou sous la pièce (portrait)
  const HORS = $("plHors");
  function rendreHors(l, org, volet) {
    const c = HORS, w = !volet && $("viewLights").classList.contains("pv-cote"), cote = !volet && !w && !window.matchMedia("(orientation: portrait)").matches, voir = l.length > 0 || org, chez = volet ? $("plVolet") : w ? $("pvTuiles") : null;
    if (chez ? c.parentNode !== chez || c.nextSibling : c.previousElementSibling !== $("plCadre")) { if (chez) chez.appendChild(c); else $("plCadre").after(c); }
    c.replaceChildren(); c.style.display = voir ? "" : "none"; c.classList.toggle("pl-cote", cote); $("plCadre").parentNode.classList.toggle("pl-avec-hors", voir && cote);
    if (!voir) return;
    c.appendChild(el("h2", "pl-titre", "Hors de la pièce"));
    if (!l.length) c.appendChild(el("p", "pl-vider", "Glissez ici un appareil à ne pas placer dans la pièce (météo, qualité de l'air…)."));
    const g = el("div", "pl-horsl"); l.forEach((x) => { const w = tile(x); if (org) puceHors(w, x); g.appendChild(w); }); c.appendChild(g);
    c.classList.toggle("pl-edit", org);
  }
  // Appareil de la carte en mode Organiser : toucher = choisi, glisser dans la pièce = placé là
  function puceHors(w, x) {
    const b = w.querySelector(".bubble") || w;
    if (choisie === x.id) w.classList.add("choisie");
    b.tabIndex = 0; b.disabled = false; b.onclick = null; b.setAttribute("aria-pressed", choisie === x.id ? "true" : "false");
    b.onkeydown = function (e) { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); choisie = choisie === x.id ? null : x.id; APP.render(); };
    w.onpointerdown = function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const x0 = e.clientX, y0 = e.clientY; let bouge = false; APP.dragging = true;
      try { w.setPointerCapture(e.pointerId); } catch (z) { /* pointeur déjà levé */ }
      w.onpointermove = function (ev) { const dx = ev.clientX - x0, dy = ev.clientY - y0; if (!bouge && Math.abs(dx) < 6 && Math.abs(dy) < 6) return; bouge = true; w.classList.add("drag"); if (!HORS.classList.contains("pl-ouvre")) { $("plCarte").style.marginTop = -$("plVolet").scrollTop + "px"; HORS.classList.add("pl-ouvre"); } w.style.transform = "translate(" + dx + "px," + dy + "px)"; };
      w.onpointerup = w.onpointercancel = function (ev) {
        w.onpointermove = w.onpointerup = w.onpointercancel = null; APP.dragging = false; HORS.classList.remove("pl-ouvre"); $("plCarte").style.marginTop = "";
        const r = $("plCadre").getBoundingClientRect(), t = $("tiles").getBoundingClientRect();
        if (bouge) { choisie = null; if (ev.type === "pointerup" && !dansHors(ev) && ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) rentrer(x.id, ev.clientX - t.left, ev.clientY - t.top); }
        else if (ev.type === "pointerup") choisie = choisie === x.id ? null : x.id;
        APP.render();
      };
      e.preventDefault();
    };
  }
  HORS.addEventListener("click", function (e) { if (!APP.organize || !choisie || PL.hors(APP.room, choisie) || !$("tiles").classList.contains("org") || (e.target.closest && e.target.closest(".bub"))) return; sortir(choisie); APP.render(); });

  // Vue de la pièce en 3D (étape angle-libre, demande du 01/01) : un doigt glissé la tourne et l'incline à tout moment, sans bouton ; un appui choisit toujours une forme ; « Tourner » : un quart de tour, ou 5° par
  // flèche du clavier. Mode Organiser : glissé sur un élément, c'est lui qui bouge. Aucun rôle exigé (affichage seul).
  let vueBougee = false;
  function vueDirecte() { if (scene && scene.room === APP.room && $("tiles").classList.contains("vol")) poser(); }
  $("plTextes").onclick = function () { textes = !textes; try { localStorage.setItem("plan-textes", textes ? "1" : "0"); } catch (e) { /* stockage indisponible : gardé jusqu'au rechargement */ } majTextes(); vueDirecte(); };
  majTextes();
  $("plTourner").onclick = function () {
    if (rotation) return;
    const room = APP.room, v = vueCourante(room), t0 = performance.now(), duree = est2d(room) || window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 320;
    (function pas() {
      const u = duree ? Math.min(1, (performance.now() - t0) / duree) : 1, fini = u >= 1 || APP.room !== room;
      changerVue(room, [v[0] + 90 * (fini ? 1 : u * u * (3 - 2 * u)), v[1]], fini); vueDirecte();
      rotation = fini ? 0 : requestAnimationFrame(pas);
    })();
  };
  $("plTourner").onkeydown = function (e) {
    const d = { ArrowLeft: [5, 0], ArrowRight: [-5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[e.key], v = vueCourante(APP.room);
    if (!d || est2d(APP.room)) return;
    e.preventDefault(); changerVue(APP.room, [v[0] + d[0], v[1] + d[1]], true); vueDirecte();
  };
  (function () {
    const box = $("tiles"); let g = null, image = 0;
    box.addEventListener("pointerdown", function (e) {
      if (!e.isPrimary) return; // second doigt : zoom (plan-zoom.js)
      if (g) terminer(); // lever du doigt précédent jamais reçu
      vueBougee = false;
      if (pris || !box.classList.contains("vol") || est2d(APP.room) || (e.pointerType === "mouse" && e.button !== 0)) return;
      g = { id: e.pointerId, x: e.clientX, y: e.clientY, v: vueCourante(APP.room), room: APP.room, org: APP.organize };
    });
    box.addEventListener("pointermove", function (e) {
      if (!g || g.id !== e.pointerId) return;
      if (!vueBougee && g.org !== APP.organize) { g = null; return; } // appui long : mode Organiser ouvert sous ce doigt
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!vueBougee && Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (!vueBougee) { vueBougee = true; APP.dragging = true; try { box.setPointerCapture(e.pointerId); } catch (x) { /* pointeur déjà levé */ } }
      changerVue(g.room, [g.v[0] - dx * 0.4, g.v[1] + dy * 0.3], false);
      if (!image) image = requestAnimationFrame(function () { image = 0; vueDirecte(); });
    });
    function terminer() { if (vueBougee) { APP.dragging = false; changerVue(g.room, vueCourante(g.room), true); } g = null; }
    function fin(e) { if (g && g.id === e.pointerId) terminer(); }
    box.addEventListener("pointerup", fin); box.addEventListener("pointercancel", fin);
  })();

  APP.soleil.brancher(vueDirecte);
  $("plBoussole").onclick = function () { const S = scene; if (S && S.org) APP.soleil.ouvrir(S.room, S.P, S.ouvertures, S.meubles, VOL.dessus(vueDe(S.room))[0]); };
  $("plVitesse").onclick = function () { const S = scene; if (S && S.org) APP.vitesse.ouvrir(S.room, S.P, S.ouvertures, S.meubles, VOL.dessus(vueDe(S.room))[0]); };

  PR.brancher({
    montre: function () { return !!scene && scene.room === APP.room && !scene.org && !est2d(scene.room) && !rotation && !$("viewLights").classList.contains("hidden"); },
    dedans: function (e) { return $("tiles").contains(e); },
    poser: vueDirecte,
    tourne: function (oui) { $("tiles").classList.toggle("tourne", oui); },
    masquer: SE.masquer, toucher: SE.toucher
  });
  SE.brancher({ box: $("tiles"), cadre: $("plCadre"), repere: function () {
    const S = scene; if (!S || !S.cam) return null;
    const r = $("tiles").getBoundingClientRect(), c = S.cam.p(S.P.l / 2, S.P.p / 2, 0);
    return { x: r.left + c[0], y: r.top + c[1], k: S.cam.k, gauche: r.left, haut: r.top };
  } });
  // Zoom à deux doigts (plan-zoom.js, demande du 01/01) ; agrandie, un doigt la déplace en 2D, la tourne en 3D
  ZO.brancher({
    box: $("tiles"), cadre: $("plCadre"), poser: vueDirecte,
    sert: function () { return !!scene && scene.room === APP.room && $("tiles").classList.contains("vol"); },
    seul: function () { return est2d(APP.room); }
  });

  // Sélection quittée en changeant de pièce, de catégorie ou de vue (le panneau suit la sélection)
  var lieu = "";
  // V2.4 étape plan-defilement (demande du 05/12) : le plan est reconstruit à chaque rendu (appui sur une forme, relecture) : la position de défilement du cadre
  // (pièce agrandie) et de la colonne est relevée avant et rendue après, dans la même pièce ; changer de pièce, de catégorie ou de vue repart du haut
  var defile = { ici: "", cx: 0, cy: 0, col: 0 };
  let remis = null;
  function renderTiles() {
    var cadre = $("plCadre"), col = cadre.parentNode, ici0 = APP.view + "|" + APP.room + "|" + (APP.cat || "");
    var foyer = document.activeElement, prise = foyer && foyer.getAttribute("data-prise"), bulle = APP.organize && foyer && foyer.closest ? foyer.closest("#tiles .bub[data-place]") : null; // meuble ou forme au clavier : le focus revient à sa prise ou à sa forme, reconstruite (flèches, relecture)
    // Forme, meuble ou vue tenus au doigt : la pièce n'est jamais reconstruite sous le doigt (une lecture arrivée pendant le geste le faisait perdre) ; redessinée ensuite
    if ((APP.dragging || ZO.tenu()) && defile.ici === ici0) { clearTimeout(remis); remis = setTimeout(APP.render, 500); return; }
    var garde = defile.ici === ici0 ? { cx: cadre.scrollLeft, cy: cadre.scrollTop, col: col.scrollTop } : null;
    renderTiles0();
    defile.ici = ici0;
    if (prise) { foyer = $("tiles").querySelector('[data-prise="' + prise + '"]'); if (foyer) foyer.focus({ preventScroll: true }); }
    if (bulle) { foyer = $("tiles").querySelector('.bub[data-place="' + CSS.escape(bulle.getAttribute("data-place")) + '"]'); if (foyer) (foyer.querySelector(".bubble") || foyer).focus({ preventScroll: true }); }
    if (garde) { cadre.scrollLeft = garde.cx; cadre.scrollTop = garde.cy; col.scrollTop = garde.col; }
  }
  function renderTiles0() {
    var box = $("tiles"); box.replaceChildren(); box.style.height = ""; box.style.width = ""; $("plCadre").style.height = ""; $("plCadre").style.flex = ""; $("plCadre").classList.remove("pl-vol"); scene = null;
    var ici = APP.view + "|" + APP.room + "|" + (APP.cat || "");
    if (ici !== lieu) { if (lieu) APP.selVider(); lieu = ici; PR.ouvrir(); ZO.remettre(); SE.remettre(); }
    suivre(pieceAffichee());
    var flow = (APP.room === "all" || !!APP.cat), v = elements(APP.room), i, bb, org = APP.organize && !flow;
    // Étape piece-entete (demande du 10/12) : ligne du haut flèche de retour, « Widgets » (pieces-tuiles.js), affichage 3D | 2D | Liste (segments, tablette
    // comme smartphone) ; titre « Plan » (plan choisi) avec le crayon au bout de la ligne, pour le plan seulement ; commandes du plan sous ce titre (#plCmd) :
    // Tout sélectionner, Aucune, compteur ; en mode Organiser : dimensions et Réinitialiser à leur place. Liste : commandes de la sélection multiple seulement.
    // Étape piece-volume : « Autres » n'est pas une pièce : ses appareils en vrac (bulles à la suite), sans volume, ni titre, ni mode Organiser
    var piece = !flow, liste = flow ? !!APP.tel : !APP.telPlan, volume = piece && APP.room !== "none";
    const deux = volume && est2d(APP.room);
    if (liste || !volume) org = false;
    if (org || liste || !volume || deux || !PR.vue(APP.room)) SE.remettre();
    box.className = "tiles " + (volume ? "abs vol" + (deux ? " plat" : "") + (box.classList.contains("tourne") ? " tourne" : "") : "flow") + (org ? " org" : "");
    $("orgBtn").innerHTML = org ? ICON_OK : ICON_CRAYON;
    $("orgBtn").classList.toggle("sel", !!org);
    $("orgBtn").title = org ? "Terminer" : "Organiser le plan";
    $("orgBtn").setAttribute("aria-label", org ? "Terminer l'organisation du plan" : "Organiser le plan");
    $("orgBtn").setAttribute("aria-pressed", org ? "true" : "false");
    $("orgReset").style.display = org ? "" : "none"; $("plBoussole").style.display = $("plVitesse").style.display = org && volume && v.length ? "" : "none";
    const edit = !!org && APP.admin(), vise = edit && choisie ? v.filter((x) => x.id === choisie)[0] : null;
    if (choisie) ME.oublier();
    const volet = rangerVolet(edit && volume && v.length > 0), meuble = ME.barre(edit), surMeuble = !!meuble || !!vise; $("plSujet").textContent = vise ? nomDe(vise) : meuble || "Pièce"; // meuble ou appareil choisi : sa barre à la place des dimensions et de Réinitialiser
    PL.barre(vise ? { room: APP.room, id: vise.id, nom: nomDe(vise), P: dimsDe(APP.room), auto: hauteurAuto(vise), fixer: function () { if (!(APP.layout[APP.room] || {})[vise.id]) enregistrerPlaces(vise.id); }, sortir: function () { sortir(vise.id); APP.render(); }, rentrer: function () { rentrer(vise.id); APP.render(); } } : null);
    // Étape formes-3d : appareil choisi dans la vue 3D : « Modèle 3D » (bibliothèque, formes-choix.js) à la place de « + Ajouter »
    const forme = vise && volume && !deux && !PL.hors(APP.room, vise.id) ? vise : null; $("foModele").style.display = forme ? "" : "none"; if (forme) $("mbAjouter").style.display = "none"; if (!edit) FC.fermer();
    $("foModele").onclick = forme ? function () { FC.ouvrir(forme, familleVolume(forme), nomDe(forme), function () { if ($("foModele").offsetParent) $("foModele").focus({ preventScroll: true }); }); } : null;
    if (surMeuble) $("orgReset").style.display = "none";
    if (org && !dimsPiece) remplirDims(); // champs remplis à l'entrée du mode (jamais pendant la saisie)
    dimsPiece = org ? APP.room : null;
    $("plDims").style.display = org && !surMeuble ? "" : "none";
    // − et + communs (mesures.js) : grisés tant qu'un champ n'est pas touché ; hauteur d'un appareil, une position : flèches bas et haut
    APP.mesures.suivre(!edit ? "" : vise ? (PL.hors(APP.room, vise.id) ? "" : "a|" + vise.id) : APP.room + "|" + ME.choisi("m") + "|" + ME.choisi("o"), !!vise);
    $("plTete").style.display = volume && v.length && !liste ? "" : "none";
    // Étape piece-retour (demande du 06/12) : flèche de retour (écran précédent de la pile, comme le Retour d'Android, sinon l'accueil) ; la barre reste montrée
    // dans une pièce sans appareil, réduite à ce bouton et à « Widgets » (classe pl-vide)
    var bar = document.querySelector(".selbar");
    $("plRetour").style.display = flow ? "none" : "";
    bar.style.display = v.length || !flow ? "" : "none";
    bar.classList.toggle("pl-vide", !v.length);
    majBarre(flow, liste, org, v.length > 0);
    verifierChoix(org, v);
    const dehors = volume && !liste ? v.filter((x) => PL.hors(APP.room, x.id)) : [];
    rendreHors(dehors, edit && v.length > 0, volet);
    if (!v.length) {
      // Pièce sans aucun appareil : pas de plan vide
      if (!flow) box.className = "tiles flow";
      box.appendChild(el("p", "", flow ? "Aucun appareil à afficher." : "Aucun appareil dans cette pièce."));
      return;
    }
    if (liste) { box.className = "tiles tl-liste"; listeTel(box, flow ? visible() : v); return; }
    if (!volume) { for (i = 0; i < v.length; i++) box.appendChild(tile(v[i])); return; }
    $("plCadre").classList.add("pl-vol");
    rendreVolume(box, dehors.length ? v.filter((x) => dehors.indexOf(x) < 0) : v, edit);
    HORS.style.setProperty("--y", $("plCadre").offsetTop + "px");
    if (edit) for (i = 0; i < scene.formes.length; i++) { bb = scene.formes[i].el.querySelector(".bubble"); if (bb) { bb.onclick = null; bb.disabled = false; } }
  }

  // V1.6, smartphone (APP.tel) : liste des appareils par défaut (une ligne de 56 px : type, nom, état, interrupteur ON/OFF à droite) ; bouton Liste / Plan
  // dans une pièce (le plan à bulles et Organiser restent) ; toucher une ligne : cet appareil seul est sélectionné et la feuille de réglages s'ouvre
  // (APP.telFeuille, tel.js) ; appui long (0,6 s, annulé au-delà de 10 px de glissement) : mode sélection (cases, Tout sélectionner, Aucune, Régler, Terminer).
  APP.telPlan = true; APP.telSel = false; // V2.4 étape piece-plan : le plan d'abord ; étape piece-entete : affichage 3D | 2D | Liste d'une pièce, aussi sur la tablette
  var ICON_CRAYON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
  var ICON_OK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10"/></svg>';
  function etatTel(d) {
    if (!d.reachable) return "Injoignable";
    if (d.isOn !== true) return "OFF";
    return d.kind === "light" && d.level !== null && d.level !== undefined && !(APP.capMasquee && APP.capMasquee(d.id, "luminosite")) ? "ON · " + Math.round(d.level) + " %" : "ON";
  }
  function ligneTel(d) {
    var on = d.isOn === true, isLight = d.kind === "light", sel = !!APP.sel[d.id];
    var r = el("div", "tl-app" + (sel ? " sel" : "") + (on ? " on" : "") + (d.reachable ? "" : " unreach"));
    var b = el("button", "tl-corps", ""), t = null, long = false, x0 = 0, y0 = 0, k, txt, sw;
    b.type = "button";
    if (APP.telSel) { k = el("span", "tl-case" + (sel ? " sel" : ""), ""); if (sel) k.innerHTML = ICON_OK; b.appendChild(k); }
    k = el("span", "tl-type", ""); if (APP.piecesChoix) k.innerHTML = (APP.icones && APP.icones.element(d.id, 20)) || APP.piecesChoix.type(isLight ? "lumiere" : "prise"); b.appendChild(k);
    if (on && isLight) k.style.color = APP.colorOf(true, d.colorMode, d.hue, d.sat, d.temp);
    txt = el("span", "tl-txt", "");
    txt.appendChild(el("span", "tl-nom", d.name));
    txt.appendChild(el("span", "tl-etat", etatTel(d) + (d.simule ? " · Simulé" : "") + (APP.room === "all" ? " · " + (d.room ? d.room.name : "Autres") : "")));
    b.appendChild(txt);
    b.setAttribute("aria-label", d.name + " : " + etatTel(d) + (APP.telSel ? (sel ? ", sélectionné" : ", non sélectionné") : ", réglages"));
    if (APP.telSel) b.setAttribute("aria-pressed", sel ? "true" : "false");
    var stop = function () { clearTimeout(t); t = null; };
    b.addEventListener("pointerdown", function (e) { long = false; stop(); x0 = e.clientX; y0 = e.clientY; if (!d.reachable) return;
      t = setTimeout(function () { t = null; long = true; if (!APP.telSel) { APP.telSel = true; APP.sel = {}; } APP.sel[d.id] = true; APP.render(); }, 600); });
    b.addEventListener("pointermove", function (e) { if (t && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) stop(); });
    b.addEventListener("pointerup", stop); b.addEventListener("pointerleave", stop); b.addEventListener("pointercancel", stop);
    b.addEventListener("contextmenu", function (e) { e.preventDefault(); });
    b.onclick = function () {
      if (long) { long = false; return; }
      if (!d.reachable) { APP.banner(d.name + " : injoignable.", "warn"); return; }
      if (APP.telSel) { if (sel) delete APP.sel[d.id]; else APP.sel[d.id] = true; APP.render(); return; }
      APP.sel = {}; APP.sel[d.id] = true; APP.render();
      if (APP.telFeuille) APP.telFeuille.ouvrir();
    };
    r.appendChild(b);
    sw = el("button", "tl-inter" + (on ? " on" : ""), "");
    sw.type = "button";
    sw.innerHTML = '<span class="tl-bille"></span>';
    sw.setAttribute("aria-label", d.name + (on ? " : passer OFF" : " : passer ON"));
    sw.setAttribute("aria-pressed", on ? "true" : "false");
    sw.disabled = !d.reachable;
    sw.onclick = function () { APP.applyLights([d.id], { on: !on }, d.name + (on ? " : OFF." : " : ON.")); };
    r.appendChild(sw);
    return r;
  }
  // V2.4 étape plan-liste : dans une pièce, la liste montre aussi les autres équipements (même ligne : icône, nom, état ; ON / OFF à droite si l'équipement
  // l'expose en écriture, sans confirmation) et les appareils indépendants (appui : leur vue) ; toucher un équipement le sélectionne comme sa bulle du plan
  function ligneEq(eq) {
    var C = APP.cartes, ok = APP.equipements && APP.equipements.configurable(eq), sel = ok && !!APP.selEq[eq.id], hs = eq.joignable === false, v = etatEq(eq);
    var oc = (eq.capacites || []).filter(function (c) { return c.cap === "onoff" && C && C.peut(c) && !c.sensible; })[0], on = !!oc && oc.valeur === true;
    var r = el("div", "tl-app tl-eq" + (sel ? " sel" : "") + (on ? " on" : "") + (hs ? " unreach" : "")), b = el(ok ? "button" : "div", "tl-corps", ""), k, txt, sw;
    r.setAttribute("data-id", eq.id);
    if (ok && APP.telSel) { k = el("span", "tl-case" + (sel ? " sel" : ""), ""); if (sel) k.innerHTML = ICON_OK; b.appendChild(k); }
    k = el("span", "tl-type", ""); k.innerHTML = APP.equipements ? APP.equipements.dessin(eq) : ""; b.appendChild(k);
    txt = el("span", "tl-txt", "");
    txt.appendChild(el("span", "tl-nom", eq.nom));
    txt.appendChild(el("span", "tl-etat", (v || (ok ? "Réglages" : "")) + (eq.simule ? " · Simulé" : "")));
    b.appendChild(txt);
    if (ok) {
      b.type = "button"; b.setAttribute("aria-label", eq.nom + (v ? " : " + v : "") + (APP.telSel ? (sel ? ", sélectionné" : ", non sélectionné") : ", réglages"));
      if (APP.telSel) b.setAttribute("aria-pressed", sel ? "true" : "false");
      b.onclick = function () {
        if (APP.telSel) { if (sel) delete APP.selEq[eq.id]; else APP.selEq[eq.id] = true; APP.render(); return; }
        APP.sel = {}; APP.selEq = {}; APP.selEq[eq.id] = true; APP.render();
      };
    }
    r.appendChild(b);
    if (oc) {
      sw = el("button", "tl-inter" + (on ? " on" : ""), "");
      sw.type = "button"; sw.innerHTML = '<span class="tl-bille"></span>';
      sw.setAttribute("aria-label", eq.nom + (on ? " : passer OFF" : " : passer ON"));
      sw.setAttribute("aria-pressed", on ? "true" : "false");
      sw.disabled = hs || oc.disponible === false;
      sw.onclick = function () { C.ecrire(eq, oc, !on, { ok: eq.nom + (on ? " : OFF." : " : ON.") }); };
      r.appendChild(sw);
    }
    return r;
  }
  function ligneInd(a) {
    var r = el("div", "tl-app tl-ind"), b = el("button", "tl-corps", ""), k = el("span", "tl-type", ""), txt = el("span", "tl-txt", "");
    r.setAttribute("data-id", a.id);
    b.type = "button";
    if (APP.piecesChoix) k.innerHTML = APP.piecesChoix.type(cleGenre(a)); b.appendChild(k);
    txt.appendChild(el("span", "tl-nom", a.nom)); txt.appendChild(el("span", "tl-etat", a.vue ? "Ouvrir" : "")); b.appendChild(txt);
    b.setAttribute("aria-label", a.nom + (a.vue ? " : ouvrir" : ""));
    if (a.vue) b.onclick = function () { if (a.vue === "home") APP.nav.home(); else APP.nav.vue(a.vue); };
    else b.disabled = true;
    r.appendChild(b);
    return r;
  }
  function listeTel(box, v) {
    var i;
    for (i = 0; i < v.length; i++) box.appendChild(v[i].type === "e" ? ligneEq(v[i].eq) : v[i].type === "i" ? ligneInd(v[i].a) : ligneTel(v[i].d || v[i]));
  }
  // Commandes de la sélection : dans la ligne du haut hors d'une pièce, sous le titre « Plan » (#plCmd) dans une pièce ; liste : Tout sélectionner et Aucune
  // en mode sélection seulement (appui long), avec Terminer ; sinon l'astuce « Appui long : sélection multiple »
  var telFin = null;
  function majBarre(flow, liste, org, nb) {
    var bar = document.querySelector(".selbar"), cmd = $("plCmd"), ici = flow ? bar : cmd, i, k;
    if (!telFin) { telFin = el("button", "b-small tl-fin", "Terminer"); telFin.type = "button"; telFin.onclick = function () { APP.telSel = false; APP.render(); }; }
    if (!flow && !liste && $("selAll").parentNode !== bar) bar.appendChild($("selAll")); // plan d'une pièce : « Tout sélectionner » sur la ligne du haut ; la croix du panneau quitte la sélection
    k = flow || liste ? [$("selAll"), $("selNone"), $("selCount"), telFin] : [];
    bar.classList.toggle("pl-piece", !flow && !liste);
    for (i = 0; i < k.length; i++) if (k[i].parentNode !== ici) ici.appendChild(k[i]);
    $("plVue").style.display = flow || !nb ? "none" : "";
    // 3D | 2D | Liste (étape vue-2d) ; « Autres », sans volume : Plan | Liste
    const autres = APP.room === "none", deux = !autres && est2d(APP.room);
    $("plVuePlan").textContent = autres ? "Plan" : "3D"; $("plVue2d").style.display = autres ? "none" : "";
    [["plVuePlan", !liste && !deux], ["plVue2d", !liste && deux], ["plVueListe", liste]].forEach((s) => { $(s[0]).className = "q-seg" + (s[1] ? " sel off" : ""); $(s[0]).setAttribute("aria-pressed", s[1] ? "true" : "false"); });
    $("selAll").style.display = org || (!flow && !nb) || (liste && !APP.telSel) ? "none" : "";
    $("selNone").style.display = liste && !APP.telSel || (!flow && !liste) ? "none" : ""; $("selCount").style.display = !flow && !liste ? "none" : "";
    telFin.style.display = liste && APP.telSel ? "" : "none";
    bar.classList.toggle("tl-astuce", flow && liste && !APP.telSel && nb);
    cmd.classList.toggle("tl-astuce", !flow && liste && !APP.telSel);
    cmd.style.display = flow || !nb || (!liste && !org) ? "none" : "";
  }
  // Passer de 3D à 2D garde le mode Organiser et la sélection ; la liste les quitte
  function choisirVue(plan, deux) {
    const room = APP.room, autre = plan && room !== "none" && est2d(room) !== deux;
    if (APP.telPlan === plan && !autre) return;
    if (autre) garderVue(room, vueDe(room), true, deux);
    PR.ouvrir(); // 3D choisie : affichée de nouveau
    if (APP.telPlan !== plan) { APP.telPlan = plan; APP.telSel = false; APP.organize = false; }
    APP.banner("", ""); APP.render();
  }
  $("plVuePlan").onclick = function () { choisirVue(true, false); };
  $("plVue2d").onclick = function () { choisirVue(true, true); };
  $("plVueListe").onclick = function () { choisirVue(false); };

  // Dimensions de la pièce en mètres (longueur × largeur × hauteur), sous le titre du plan en mode Organiser : enregistrées dès qu'un champ est quitté ou validé (POST /api/volumes, Admin)
  var dimsPiece = null, dimsEnvoi = false, dimsEncore = false, CHAMPS = { l: "plLong", p: "plLarg", h: "plHaut" };
  const nb = VOL.nb, lireNb = VOL.lireNb;
  function remplirDims() { const P = dimsDe(APP.room); for (const k in CHAMPS) $(CHAMPS[k]).value = nb(P[k]); }
  function envoyerDims() {
    const room = APP.room, avant = dimsDe(room), d = {};
    let faux = "";
    for (const k in CHAMPS) { d[k] = lireNb($(CHAMPS[k]).value); if (d[k] === null || d[k] < BORNES[k][0] || d[k] > BORNES[k][1]) faux = faux || k; }
    if (dimsEnvoi) { dimsEncore = true; return; } // champs relus à la réponse : un second changement n'est jamais perdu
    if (faux) { remplirDims(); APP.banner({ l: "Longueur", p: "Largeur", h: "Hauteur" }[faux] + " de la pièce : de " + nb(BORNES[faux][0]) + " à " + nb(BORNES[faux][1]) + " m.", "warn"); return; }
    const change = Object.keys(d).filter((k) => d[k] !== avant[k]); if (!change.length) return;
    dimsEnvoi = true;
    APP.envoyerPlan("/api/volumes", change.reduce((o, k) => { o[k] = d[k]; return o; }, { room: room }), function (err, r) {
      const encore = dimsEncore && APP.room === room; dimsEnvoi = dimsEncore = false;
      if (err || !r || !r.volumes) { APP.banner("Dimensions non enregistrées : " + (err || "réponse illisible."), "err"); return; }
      APP.volumes = r.volumes; APP.render();
      if (encore) envoyerDims();
      else if (APP.room === room && !Object.keys(CHAMPS).some((k) => document.activeElement === $(CHAMPS[k]))) remplirDims();
    });
  }
  Object.keys(CHAMPS).forEach((k) => { $(CHAMPS[k]).onchange = envoyerDims; APP.mesures.champ(CHAMPS[k], () => BORNES[k]); });
  $("orgBtn").onclick = function () {
    APP.organize = !APP.organize; PR.touchee();
    if (APP.organize) APP.selVider(); // le panneau de commande laisse sa place aux réglages
    APP.banner("", "");
    APP.render();
  };
  // Étape appui-long (demande du 10/12) : appui long (0,6 s, annulé au-delà de 10 px) sur une zone vide du plan d'une pièce = mode Organiser (Admin), comme le crayon
  (function () {
    var box = $("tiles"), t = null, x0 = 0, y0 = 0, fait = false;
    function stop() { clearTimeout(t); t = null; }
    function vide(e) { return !APP.organize && APP.admin() && box.classList.contains("vol") && !box.classList.contains("org") && !(e.target.closest && e.target.closest(".bub")); }
    box.addEventListener("pointerdown", function (e) {
      fait = false; stop(); if (!vide(e) || (e.button && e.button !== 0)) return;
      x0 = e.clientX; y0 = e.clientY;
      t = setTimeout(function () { t = null; fait = true; if (!APP.organize) $("orgBtn").onclick(); }, 600);
    });
    box.addEventListener("pointermove", function (e) { if (t && (vueBougee || Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) stop(); });
    box.addEventListener("pointerup", stop); box.addEventListener("pointercancel", stop); box.addEventListener("pointerleave", stop);
    box.addEventListener("contextmenu", function (e) { if (fait || vide(e)) e.preventDefault(); });
    box.addEventListener("click", function (e) { if (fait) { fait = false; e.stopPropagation(); e.preventDefault(); } }, true);
  })();
  $("orgReset").onclick = function () {
    var piece = APP.room;
    APP.confirmer({ titre: "Disposition automatique", texte: "Remettre les appareils de cette pièce à leur place et à leur hauteur automatiques ?", ok: "Remettre" }, function () {
      delete APP.layout[piece];
      saveRoom({ room: piece, positions: {} }); PL.oublier(piece);
      APP.render();
    });
  };
  loadLayout(); FC.charger();
  APP.surActualisation(loadLayout, 53);

   function updatePanelState() {
    var n = APP.selIds().length + APP.selEqIds().length;
    $("selCount").textContent = n ? n + " sélectionné" + (n > 1 ? "s" : "") : "";
  }

  $("plRetour").onclick = function () { APP.mouvement.fermer(function () { if (!APP.vuePrecedente || !APP.vuePrecedente()) APP.nav.home(); }); };
  $("selAll").onclick = function () {
    var v = visible(), i;
    for (i = 0; i < v.length; i++) if (v[i].reachable) APP.sel[v[i].id] = true;
    if (pieceAffichee()) autresDe(APP.room, equip).forEach(function (eq) { if (APP.equipements && APP.equipements.aReglage(eq)) APP.selEq[eq.id] = true; }); // capteurs non compris
    APP.render();
  };
  $("selNone").onclick = function () { APP.selVider(); APP.render(); };

  APP.onRender(renderRooms, 10);
  APP.onRender(renderTiles, 30);
  APP.onRender(updatePanelState, 40);
})();
// FIN
