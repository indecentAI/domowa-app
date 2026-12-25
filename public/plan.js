// @zone plan | Vue Lumieres, colonne gauche : puces de pieces, bulles (tile), plan par piece (layout, glisser en mode Organiser), selection (Tout selectionner, Aucune, compteur).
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
  // (GET /api/pieces/liste : caméra, lave-linge… ; appui = leur vue). Types « plats » (PLATS : chauffage, multimédia, store) : rectangle 1x2 aux coins à peine arrondis,
  // pivotable d'un quart de tour en mode Organiser (r: 90 dans layout.json). Rien d'autre dans la vue Pièce (ni raccourcis ni « Dans la pièce »).
  var PLATS = ["chauffage", "store"]; // familles d'équipement plates (liste validée le 04/12) ; lecteur : seulement une télé déclarée (classe tv)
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
  function suivre(ouverte) {
    if (ouverte && !eqTimer) { lireEquip(); eqTimer = setInterval(function () { if (!document.hidden && pieceAffichee()) lireEquip(); }, 15000); }
    if (!ouverte && eqTimer) { clearInterval(eqTimer); eqTimer = null; }
  }
  if (APP.cartes) APP.cartes.surEquipement(function (e, id) { // commande d'un équipement : relu remplacé (échec : relecture)
    if (!pieceAffichee()) return;
    if (!e) { lireEquip(); return; }
    for (var i = 0; i < equip.length; i++) if (equip[i].id === id) { equip[i] = Object.assign({}, e, { piece: equip[i].piece }); APP.render(); return; }
  });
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
  function plat(x) {
    if (x.type !== "e") return false;
    var f = famille(x.eq);
    return PLATS.indexOf(f) >= 0 || (f === "enceinte" && (x.eq.capacites || []).some(function (c) { return c.classe === "tv"; }));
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
    if (x.type === "i") return tileInd(x.a, plat(x));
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
  // Équipement : bulle (ou rectangle), sélectionnable ; le panneau montre ses commandes, ou ses données s'il n'a rien à régler (capteur)
  function tileEq(x) {
    var eq = x.eq, ok = APP.equipements && APP.equipements.configurable(eq), sel = ok && !!APP.selEq[eq.id], hs = eq.joignable === false;
    var on = (eq.capacites || []).some(function (c) { return c.cap === "onoff" && c.valeur === true; });
    var w = el("div", "bub beq" + (plat(x) ? " brect" : "") + (on ? " on" : "") + (sel ? " sel" : "") + (hs ? " unreach" : "") + (ok ? "" : " blecture"));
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
    if (plat(x)) { var f = el("div", "bforme"); f.appendChild(b); w.appendChild(f); } // rectangle : forme et bouton pivoter (mode Organiser) dans un cadre commun
    else w.appendChild(b);
    if (v) w.appendChild(el("div", "bpiece bval", v));
    return w;
  }
  // Appareil indépendant (caméra, lave-linge, famille SmartThings) : appui = sa vue habituelle
  function tileInd(a, rect) {
    var w = el("div", "bub bind" + (rect ? " brect" : "")), b = el("button", "bubble");
    w.setAttribute("data-id", a.id);
    w.appendChild(el("div", "bname", a.nom));
    b.type = "button";
    b.setAttribute("aria-label", a.nom + (a.vue ? " : ouvrir" : ""));
    b.appendChild(el("div", "bfill")); b.appendChild(el("div", "bgloss"));
    var k = el("div", "bkind"); if (APP.piecesChoix) k.innerHTML = APP.piecesChoix.type(cleGenre(a)); b.appendChild(k);
    if (a.vue) b.onclick = function () { if (a.vue === "home") APP.nav.home(); else APP.nav.vue(a.vue); };
    else b.disabled = true;
    if (rect) { var f = el("div", "bforme"); f.appendChild(b); w.appendChild(f); } else w.appendChild(b);
    return w;
  }

  APP.layout = {}; APP.plans = {};
  APP.organize = false;
  var motifVu = false;

  function loadLayout() {
    APP.api("GET", "/api/layout", null, function (err, d) {
      if (!err && d && d.layout) { APP.layout = d.layout; APP.render(); }
    });
    // V2.4 étape plan-dimensions : ratio largeur / hauteur de chaque pièce (plans.json), posé dans la fenêtre « Pièces » (pieces-gestion.js)
    APP.api("GET", "/api/plans", null, function (err, d) {
      if (!err && d && d.plans) { APP.plans = d.plans; APP.render(); }
      if (!err && d && d.lisible === false && !motifVu) { motifVu = true; APP.banner(String(d.motif || "Plan des pièces illisible sur le serveur."), "warn"); } // V2.3 étape donnees-durables : une fois par chargement
    });
  }
  // Place par défaut (aucune position enregistrée) : grille automatique ; V2.4 étape piece-plan :
  // un nouvel appareil de la pièce prend la première case libre (aucune forme enregistrée à moins de 9 % en largeur et 12 % en hauteur), les positions enregistrées
  // (mode Organiser) ne sont jamais déplacées.
  // Mesures du plan prises panneau fermé (le panneau qui s'ouvre ne déplace pas la grille automatique ; en portrait, le plan garde sa hauteur et la colonne défile)
  // Grille automatique calculée pour le plan panneau ouvert (largeur fermée moins le panneau : rien ne bouge quand il s'ouvre) : colonnes de 100 px au moins,
  // rangs de 105 px (nom, forme, valeur) ; trop d'appareils pour la hauteur : le plan s'allonge et la colonne défile. Portrait : hauteur gardée, panneau ouvert compris.
  var planL = 0, planH = 0, haut = 0, nCols = 5, largeur = 0;
  function ratioPiece(room) { var e = APP.plans && Object.prototype.hasOwnProperty.call(APP.plans, room) ? APP.plans[room] : null; return e && typeof e.ratio === "number" && e.ratio > 0 ? e.ratio : 0; }
  function mesurer(box, n) {
    var portrait = window.matchMedia && window.matchMedia("(orientation: portrait)").matches, ouvert = $("viewLights").classList.contains("q-ouvert"), r;
    var cadre = $("plCadre"), ratio = ratioPiece(APP.room);
    cadre.classList.toggle("pl-ratio", !!ratio);
    if (!ouvert || !planL) { r = (ratio ? cadre : box).getBoundingClientRect(); if (r.width) { planL = r.width; planH = r.height; } }
    // V2.4 étape piece-tuiles : tuiles à droite du plan (classe pv-cote) : le panneau de commande glisse à leur place, de même largeur : le plan ne change pas
    var utile = portrait || $("viewLights").classList.contains("pv-cote") ? planL : planL - (APP.tel ? planL * 0.46 : 374);
    if (ratio && utile > 0 && planH > 0) {
      // V2.4 étape plan-dimensions : pièce aux dimensions choisies : le plus grand rectangle de ce rapport dans la place (largeur panneau ouvert en paysage :
      // l'ouverture du panneau ne le change pas), calé à gauche, jamais tourné ; trop petit pour une case de 100 x 105 px par appareil : agrandi en gardant
      // le rapport, et l'on fait défiler le plan dans son cadre (#plCadre, deux sens) ; la colonne ne défile pas pour lui
      var fw = utile, fh = planH, k = 1, w, h, c, rg;
      if (fw / fh > ratio) fw = fh * ratio; else fh = fw / ratio;
      do { w = Math.round(fw * k); h = Math.round(fh * k); c = Math.max(1, Math.floor(w / 100)); rg = Math.max(1, Math.floor((h - 10) / 105)); k *= 1.1; } while (c * rg < n && k < 60);
      nCols = c; haut = h; largeur = w;
      box.style.width = w + "px"; box.style.height = h + "px"; box.style.minHeight = "0";
      if (portrait) { cadre.style.height = planH + "px"; cadre.style.flexShrink = "0"; }
      return;
    }
    largeur = planL;
    nCols = Math.max(2, Math.min(8, Math.floor(utile / 100)));
    haut = Math.max(planH, Math.ceil(n / nCols) * 105 + 10);
    if (portrait) { box.style.height = haut + "px"; box.style.flexShrink = "0"; }
    else if (haut > planH) box.style.minHeight = haut + "px";
  }
  // Case n de la grille automatique, au centre de la case
  function autoPos(i) {
    var rang = haut ? 10500 / haut : 24;
    return { x: Math.round(1000 * (i % nCols + 0.5) / nCols) / 10, y: Math.min(95, Math.round(10 * rang * (Math.floor(i / nCols) + 0.5)) / 10) };
  }
  function posList(room, liste) {
    var out = {}, saved = APP.layout[room] || {}, pris = [], cell = 0, i, id, p;
    liste = liste || elements(room);
    for (i = 0; i < liste.length; i++) { id = liste[i].id; if (saved[id]) { out[id] = { x: saved[id].x, y: saved[id].y }; if (saved[id].r) out[id].r = saved[id].r; pris.push(out[id]); } }
    var dx = largeur ? 80 * 100 / largeur : 9, dy = haut ? 80 * 100 / haut : 12; // moins de 80 px d'une forme enregistrée : case prise
    function libre(q) { for (var j = 0; j < pris.length; j++) if (Math.abs(pris[j].x - q.x) < dx && Math.abs(pris[j].y - q.y) < dy) return false; return true; }
    for (i = 0; i < liste.length; i++) {
      id = liste[i].id;
      if (out[id]) continue;
      do { p = autoPos(cell++); } while (!libre(p) && cell < 200);
      out[id] = p; pris.push(p);
    }
    return out;
  }
  function saveRoom(room, pos) {
    APP.api("POST", "/api/layout", { room: room, positions: pos }, function (err) {
      if (err) APP.banner("Positions non enregistrées : " + err, "err");
    });
  }
  function pivoter(room, id) {
    var pos = posList(room);
    if (pos[id].r) delete pos[id].r; else pos[id].r = 90;
    APP.layout[room] = pos;
    saveRoom(room, pos);
    APP.render();
  }

  // Étape ergonomie : placer sans glisser : toucher une forme la choisit (choisie), toucher ensuite sa place sur le plan l'y pose ; au clavier, les flèches la déplacent de 10 px
  // (id gardé jusqu'à la sortie du mode, au changement de pièce ou à un second appui sur la même forme)
  var choisie = null, surForme = false;
  function placer(room, id, x, y) {
    var pos = posList(room), r = (pos[id] || {}).r;
    pos[id] = { x: Math.round(Math.max(7, Math.min(93, x)) * 10) / 10, y: Math.round(Math.max(10, Math.min(90, y)) * 10) / 10 };
    if (r) pos[id].r = r;
    APP.layout[room] = pos;
    saveRoom(room, pos);
  }
  function auClavier(w, id) {
    var b = w.querySelector(".bubble") || w;
    b.tabIndex = 0; b.setAttribute("aria-pressed", choisie === id ? "true" : "false");
    b.onkeydown = function (e) {
      var d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], r, p, f;
      if (e.key === "Enter" || e.key === " ") d = [0, 0];
      if (!d) return;
      e.preventDefault(); e.stopPropagation();
      if (d[0] || d[1]) {
        choisie = id; r = $("tiles").getBoundingClientRect(); p = posList(APP.room)[id];
        placer(APP.room, id, p.x + d[0] * 1000 / r.width, p.y + d[1] * 1000 / r.height);
      } else choisie = choisie === id ? null : id;
      APP.render();
      f = $("tiles").querySelector('.bub[data-place="' + CSS.escape(id) + '"]'); // forme reconstruite : le focus y revient
      if (f) (f.querySelector(".bubble") || f).focus({ preventScroll: true });
    };
  }
  $("tiles").addEventListener("pointerdown", function (e) { surForme = !!(e.target.closest && e.target.closest(".bub")); });
  $("tiles").addEventListener("click", function (e) {
    if (!choisie || surForme || !APP.organize || !$("tiles").classList.contains("org")) return;
    var r = $("tiles").getBoundingClientRect(), id = choisie;
    choisie = null;
    placer(APP.room, id, (e.clientX - r.left) / r.width * 100, (e.clientY - r.top) / r.height * 100);
    APP.render();
  });
  function aidePlan(org, v) {
    var a = $("plAide"), x = null, i;
    if (!org || !APP.admin()) choisie = null;
    for (i = 0; choisie && i < v.length; i++) if (v[i].id === choisie) x = v[i];
    if (!x) choisie = null;
    a.style.display = org ? "" : "none";
    var t = x ? "« " + nomDe(x) + " » : touchez sa nouvelle place sur le plan." : "Glissez une forme, ou touchez-la puis touchez sa nouvelle place. ✓ : terminer.";
    if (org && a.textContent !== t) a.textContent = t;
  }

  function attachDrag(w, id) {
    w.setAttribute("data-place", id);
    if (choisie === id) w.classList.add("choisie");
    auClavier(w, id);
    w.onpointerdown = function (e) {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      if (e.target && e.target.closest && e.target.closest(".brot")) return; // bouton pivoter
      var room = APP.room, r = $("tiles").getBoundingClientRect(), moved = false, nx = 0, ny = 0, x0 = e.clientX, y0 = e.clientY;
      APP.dragging = true;
      w.className += " drag";
      try { w.setPointerCapture(e.pointerId); } catch (x) {}
      w.onpointermove = function (ev) {
        if (!moved && Math.abs(ev.clientX - x0) < 6 && Math.abs(ev.clientY - y0) < 6) return; // doigt posé : un appui, pas un glisser
        var G = 10, px = Math.round((ev.clientX - r.left) / G) * G, py = Math.round((ev.clientY - r.top) / G) * G;
        nx = Math.max(7, Math.min(93, px / r.width * 100));
        ny = Math.max(10, Math.min(90, py / r.height * 100));
        w.style.left = nx + "%"; w.style.top = ny + "%"; moved = true;
      };
      w.onpointerup = w.onpointercancel = function (ev) {
        w.onpointermove = null; w.onpointerup = null; w.onpointercancel = null;
        APP.dragging = false;
        if (moved) {
          choisie = null; placer(room, id, nx, ny);
        } else if (ev && ev.type === "pointerup") choisie = choisie === id ? null : id;
        APP.render();
      };
      if (e.preventDefault) e.preventDefault();
    };
  }
  var ICON_PIVOT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>';

  // Sélection quittée en changeant de pièce, de catégorie ou de vue (le panneau suit la sélection)
  var lieu = "";
  // V2.4 étape plan-defilement (demande du 05/12) : le plan est reconstruit à chaque rendu (appui sur une forme, relecture) : la position de défilement du cadre
  // (pièce à dimensions) et de la colonne est relevée avant et rendue après, dans la même pièce ; changer de pièce, de catégorie ou de vue repart du haut
  var defile = { ici: "", cx: 0, cy: 0, col: 0 };
  function renderTiles() {
    var cadre = $("plCadre"), col = cadre.parentNode, ici0 = APP.view + "|" + APP.room + "|" + (APP.cat || "");
    var garde = defile.ici === ici0 ? { cx: cadre.scrollLeft, cy: cadre.scrollTop, col: col.scrollTop } : null;
    renderTiles0();
    defile.ici = ici0;
    if (garde) { cadre.scrollLeft = garde.cx; cadre.scrollTop = garde.cy; col.scrollTop = garde.col; }
  }
  function renderTiles0() {
    var box = $("tiles"); box.replaceChildren(); box.style.height = ""; box.style.minHeight = ""; box.style.flexShrink = ""; box.style.width = ""; box.style.flex = ""; $("plCadre").style.height = ""; $("plCadre").style.flexShrink = ""; $("plCadre").classList.remove("pl-ratio");
    var ici = APP.view + "|" + APP.room + "|" + (APP.cat || "");
    if (ici !== lieu) { if (lieu) APP.selVider(); lieu = ici; }
    suivre(pieceAffichee());
    var flow = (APP.room === "all" || !!APP.cat), v = elements(APP.room), i, w, bb, pos, p, org = APP.organize && !flow;
    // Étape piece-entete (demande du 10/12) : ligne du haut flèche de retour, « Widgets » (pieces-tuiles.js), affichage Plan | Liste (deux segments, tablette
    // comme smartphone) ; titre « Plan » (plan choisi) avec le crayon au bout de la ligne, pour le plan seulement ; commandes du plan sous ce titre (#plCmd) :
    // Tout sélectionner, Aucune, compteur ; en mode Organiser : dimensions et Réinitialiser à leur place. Liste : commandes de la sélection multiple seulement.
    var piece = !flow, liste = flow ? !!APP.tel : !APP.telPlan;
    if (liste || !piece) org = false;
    box.className = "tiles " + (flow ? "flow" : "abs") + (org ? " org" : "");
    $("orgBtn").innerHTML = org ? ICON_OK : ICON_CRAYON;
    $("orgBtn").classList.toggle("sel", !!org);
    $("orgBtn").title = org ? "Terminer" : "Organiser le plan";
    $("orgBtn").setAttribute("aria-label", org ? "Terminer l'organisation du plan" : "Organiser le plan");
    $("orgBtn").setAttribute("aria-pressed", org ? "true" : "false");
    $("orgReset").style.display = org ? "" : "none";
    if (boutonAide) boutonAide.style.display = org ? "" : "none";
    if (org && !dimsPiece) remplirDims(); // champs remplis à l'entrée du mode (jamais pendant la saisie)
    dimsPiece = org ? APP.room : null;
    $("plDims").style.display = org ? "" : "none";
    $("plDimLibre").style.display = ratioPiece(APP.room) ? "" : "none";
    $("plTete").style.display = piece && v.length && !liste ? "" : "none";
    $("plTete").classList.toggle("pl-org", !!org);
    // Étape piece-retour (demande du 06/12) : flèche de retour (écran précédent de la pile, comme le Retour d'Android, sinon l'accueil) ; la barre reste montrée
    // dans une pièce sans appareil, réduite à ce bouton et à « Widgets » (classe pl-vide)
    var bar = document.querySelector(".selbar");
    $("plRetour").style.display = flow ? "none" : "";
    bar.style.display = v.length || !flow ? "" : "none";
    bar.classList.toggle("pl-vide", !v.length);
    majBarre(flow, liste, org, v.length > 0);
    aidePlan(org, v);
    if (!v.length) {
      // Pièce sans aucun appareil : pas de plan vide
      if (!flow) box.className = "tiles flow";
      box.appendChild(el("p", "", flow ? "Aucun appareil à afficher." : "Aucun appareil dans cette pièce."));
      return;
    }
    if (liste) { box.className = "tiles tl-liste"; listeTel(box, flow ? visible() : v); return; }
    if (!flow) mesurer(box, v.length);
    pos = flow ? null : posList(APP.room, v);
    for (i = 0; i < v.length; i++) {
      w = tile(v[i]);
      if (!flow) {
        p = pos[v[i].id]; w.style.left = p.x + "%"; w.style.top = p.y + "%";
        if (p.r && plat(v[i])) w.classList.add("brot90");
      }
      if (org && APP.admin()) {
        bb = w.querySelector(".bubble"); if (bb) { bb.onclick = null; bb.disabled = false; }
        if (plat(v[i])) {
          var rb = el("button", "brot", ""), id = v[i].id;
          rb.type = "button"; rb.innerHTML = ICON_PIVOT; rb.title = "Pivoter";
          rb.setAttribute("aria-label", "Pivoter " + nomDe(v[i]));
          rb.onclick = (function (k) { return function (e) { e.stopPropagation(); pivoter(APP.room, k); }; })(id);
          w.querySelector(".bforme").appendChild(rb);
        }
        attachDrag(w, v[i].id);
      }
      box.appendChild(w);
    }
  }

  // V1.6, smartphone (APP.tel) : liste des appareils par défaut (une ligne de 56 px : type, nom, état, interrupteur ON/OFF à droite) ; bouton Liste / Plan
  // dans une pièce (le plan à bulles et Organiser restent) ; toucher une ligne : cet appareil seul est sélectionné et la feuille de réglages s'ouvre
  // (APP.telFeuille, tel.js) ; appui long (0,6 s, annulé au-delà de 10 px de glissement) : mode sélection (cases, Tout sélectionner, Aucune, Régler, Terminer).
  APP.telPlan = true; APP.telSel = false; // V2.4 étape piece-plan : le plan d'abord ; étape piece-entete : affichage Plan | Liste d'une pièce, aussi sur la tablette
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
    k = [$("selAll"), $("selNone"), $("selCount"), telFin];
    for (i = 0; i < k.length; i++) if (k[i].parentNode !== ici) ici.appendChild(k[i]);
    $("plVue").style.display = flow || !nb ? "none" : "";
    $("plVuePlan").className = "q-seg" + (liste ? "" : " sel off"); $("plVuePlan").setAttribute("aria-pressed", liste ? "false" : "true");
    $("plVueListe").className = "q-seg" + (liste ? " sel off" : ""); $("plVueListe").setAttribute("aria-pressed", liste ? "true" : "false");
    $("selAll").style.display = $("selNone").style.display = org || (liste && !APP.telSel) ? "none" : "";
    $("selCount").style.display = org ? "none" : "";
    telFin.style.display = liste && APP.telSel ? "" : "none";
    bar.classList.toggle("tl-astuce", flow && liste && !APP.telSel && nb);
    cmd.classList.toggle("tl-astuce", !flow && liste && !APP.telSel);
    cmd.style.display = flow || !nb ? "none" : "";
  }
  function choisirVue(plan) { if (APP.telPlan === plan) return; APP.telPlan = plan; APP.telSel = false; APP.organize = false; APP.banner("", ""); APP.render(); }
  $("plVuePlan").onclick = function () { choisirVue(true); };
  $("plVueListe").onclick = function () { choisirVue(false); };

  // V2.4 étape plan-dimensions : dimensions de la pièce dans le titre du plan, en mode Organiser : deux valeurs sans unité (largeur × hauteur), seul leur
  // rapport est gardé par le serveur (POST /api/plans, Admin ; 55 × 11 revient en 5 × 1) ; « Libre » : plan sur toute la place
  var dimsPiece = null, dimsEnvoi = false;
  function nb(x) { return String(Math.round(x * 100) / 100).replace(".", ","); }
  function lireNb(t) { var v = Number(String(t).trim().replace(",", ".")); return String(t).trim() && isFinite(v) && v > 0 ? v : null; }
  function remplirDims() { var r = ratioPiece(APP.room); $("plLarg").value = r ? (r >= 1 ? nb(r) : "1") : ""; $("plHaut").value = r ? (r >= 1 ? "1" : nb(1 / r)) : ""; }
  function envoyerDims(libre) {
    var room = APP.room, l = lireNb($("plLarg").value), h = lireNb($("plHaut").value);
    if (dimsEnvoi) return;
    if (!libre && (l === null || h === null)) { APP.banner("Dimensions : deux nombres plus grands que 0 (largeur × hauteur, dans l'unité de votre choix).", "warn"); return; }
    dimsEnvoi = true;
    APP.api("POST", "/api/plans", { room: room, largeur: libre ? null : l, hauteur: libre ? null : h }, function (err, d) {
      dimsEnvoi = false;
      if (err || !d || !d.plans) { APP.banner("Dimensions non enregistrées : " + (err || "réponse illisible."), "err"); return; }
      APP.plans = d.plans; planL = 0;
      if (APP.room === room) remplirDims();
      APP.banner((libre ? "Plan sur toute la place." : "Plan au rapport " + $("plLarg").value + " × " + $("plHaut").value + (Math.abs(d.ratio - l / h) > 0.01 ? " (le plus allongé possible)." : ".")) + " Formes mal placées : « Réinitialiser ».", "ok");
      APP.render();
    });
  }
  $("plDimOk").onclick = function () { envoyerDims(false); };
  $("plDimLibre").onclick = function () { envoyerDims(true); };
  $("plLarg").onkeydown = $("plHaut").onkeydown = function (e) { if (e.key === "Enter") envoyerDims(false); };
  $("orgBtn").onclick = function () {
    APP.organize = !APP.organize;
    APP.banner("", ""); // consigne : ligne #plAide (aidePlan), jamais un bandeau par-dessus le plan
    APP.render();
  };
  // Étape appui-long (demande du 10/12) : appui long (0,6 s, annulé au-delà de 10 px) sur une zone vide du plan d'une pièce = mode Organiser (Admin), comme le crayon
  (function () {
    var box = $("tiles"), t = null, x0 = 0, y0 = 0, fait = false;
    function stop() { clearTimeout(t); t = null; }
    function vide(e) { return !APP.organize && APP.admin() && box.classList.contains("abs") && !box.classList.contains("org") && !(e.target.closest && e.target.closest(".bub")); }
    box.addEventListener("pointerdown", function (e) {
      fait = false; stop(); if (!vide(e) || (e.button && e.button !== 0)) return;
      x0 = e.clientX; y0 = e.clientY;
      t = setTimeout(function () { t = null; fait = true; if (!APP.organize) $("orgBtn").onclick(); }, 600);
    });
    box.addEventListener("pointermove", function (e) { if (t && (Math.abs(e.clientX - x0) > 10 || Math.abs(e.clientY - y0) > 10)) stop(); });
    box.addEventListener("pointerup", stop); box.addEventListener("pointercancel", stop); box.addEventListener("pointerleave", stop);
    box.addEventListener("contextmenu", function (e) { if (fait || vide(e)) e.preventDefault(); });
    box.addEventListener("click", function (e) { if (fait) { fait = false; e.stopPropagation(); e.preventDefault(); } }, true);
  })();
  // Mode Organiser : aide « ? » du plan (étape guide-clair)
  var boutonAide = APP.guide ? APP.guide.point("piece-plan", "hb-ic adm") : null;
  if (boutonAide) { boutonAide.style.display = "none"; $("plCmd").appendChild(boutonAide); }
  $("orgReset").onclick = function () {
    var piece = APP.room;
    APP.confirmer({ titre: "Disposition automatique", texte: "Remettre les bulles de cette pièce en disposition automatique ?", ok: "Remettre" }, function () {
      delete APP.layout[piece];
      saveRoom(piece, {});
      APP.render();
    });
  };
  loadLayout();

   function updatePanelState() {
    var n = APP.selIds().length + APP.selEqIds().length;
    $("selCount").textContent = n ? n + " sélectionné" + (n > 1 ? "s" : "") : "";
  }

  $("plRetour").onclick = function () { if (!APP.vuePrecedente || !APP.vuePrecedente()) APP.nav.home(); };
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
