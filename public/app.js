// @zone socle | Objet global APP : $, el, api (XHR ; crochets APP.surRequete), bandeau, statut, setBusy, distant et lieu (V1.8 : page servie par l'ecoute reseau, « cet appareil » -> « le serveur »), colorOf, find, lights, selIds, roomKey, refresh (15 s, bandeau des pannes partielles ; crochets APP.surActualisation), actualiserTout (geste « tirer vers le bas » ; crochets APP.surTirer), render (crochets APP.onRender), showTab (crochets APP.surVue), demarrage.
var APP = window.APP = {
  devices: [], room: "all", sel: {}, busy: false, dragging: false,
  connErr: false, scenes: []
};
(function () {
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function pad(n) { return n < 10 ? "0" + n : "" + n; }
  function now() { var d = new Date(); return pad(d.getHours()) + ":" + pad(d.getMinutes()) + ":" + pad(d.getSeconds()); }
  APP.$ = $; APP.el = el;
  // V1.8, mode distant : la page vient de l'ecoute reseau du serveur (HTTPS ; l'ecoute locale est en HTTP). La machine qui porte les donnees
  // se nomme alors « le serveur » et non « cet appareil » : APP.lieu(texte) adapte un texte ecrit pour le mode local.
  APP.distant = !!(window.location && window.location.protocol === "https:");
  APP.lieu = function (t) {
    if (!APP.distant || typeof t !== "string") return t;
    return t.replace(/\bde cet appareil\b/g, "du serveur").replace(/\bDe cet appareil\b/g, "Du serveur").replace(/\bcet appareil\b/g, "le serveur").replace(/\bCet appareil\b/g, "Le serveur");
  };

  // Champs « Chercher » (Tous les appareils, choix des appareils d'une scène) : tous les mots tapés sont dans le texte, sans accents ni casse ; rien de tapé : vrai
  var sansAccent = function (s) { return String(s || "").toLowerCase().replace(/œ/g, "oe").normalize("NFD").replace(/[\u0300-\u036f]/g, ""); };
  APP.correspond = function (texte, cherche) { var t = sansAccent(texte); return sansAccent(cherche).split(/\s+/).every(function (m) { return t.indexOf(m) >= 0; }); };

  // V2.3 étape droits : rôle de cet appareil (« admin » | « usage »). Écoute locale : toujours admin. Écoute réseau : lu dans GET /api/status (repli : GET /api/clients,
  // moi.role, quand le serveur n'a pas encore de hub), relu à chaque actualisation et après un refus ; null tant qu'il n'est pas connu (rien de réservé n'est montré).
  // Classe « role-usage » sur <html> : tout élément de classe « adm » est masqué (base.css) ; APP.admin() pour les tests d'affichage ; crochet APP.surRole(fn(role), ordre).
  APP.REFUS = "Réservé à un appareil Admin.";
  APP.role = APP.distant ? null : "admin";
  function classeRole(usage) { var h = document.documentElement; if (h && h.classList) h.classList.toggle("role-usage", usage); }
  classeRole(APP.distant); // écoute réseau : réservé masqué tant que le rôle n'est pas lu
  APP.admin = function () { return APP.role === "admin"; };
  function poserRole(r) {
    var n = r === "admin" || r === "usage" ? r : null;
    classeRole(n !== "admin");
    if (n === APP.role) return;
    APP.role = n;
    roles.lancer(n);
    if (APP.render) APP.render();
  }
  APP.lireRole = function () {
    if (!APP.distant) return;
    APP.api("GET", "/api/status", null, function (err, d) {
      if (!err && d && d.role) { poserRole(d.role); return; }
      APP.api("GET", "/api/clients", null, function (e2, c) { if (!e2 && c && c.moi) poserRole(c.moi.role); });
    });
  };
  // Requete au serveur : les crochets APP.surRequete(fn({methode, url, corps}), ordre) d'abord (prevision.js 10 : mise a jour immediate) ; chacun peut rendre une
  // fonction (err, d) appelee a la reponse, avant cb, dans le meme ordre ; crochet isole (qualite 2026-11-28 : remplace la derniere enveloppe, celle de prevision.js).
  var requetes = crochets("APP.surRequete");
  APP.surRequete = requetes.ajouter;
  APP.api = function (method, url, body, cb) {
    var suites = requetes.lancer({ methode: method, url: url, corps: body });
    xhr(method, url, body, function (err, d) { suites(err, d); cb(err, d); });
  };
  var PERDU = "Serveur injoignable. Est-il démarré, et cet appareil sur le même réseau ?"; // mode distant : aucune réponse du serveur
  function xhr(method, url, body, cb) {
    var x = new XMLHttpRequest();
    x.open(method, url, true);
    x.timeout = method === "GET" ? 20000 : 60000;
    x.setRequestHeader("X-Requested-With", "tablette");
    if (body) x.setRequestHeader("Content-Type", "application/json");
    x.onload = function () {
      var d = null;
      try { d = JSON.parse(x.responseText); } catch (e) {}
      if (x.status === 401 && APP.distant) { if (!APP.renvoi) { APP.renvoi = true; window.location.replace("/appairage.html?retire=1"); } return; } // V1.8 : appareil non autorise ou revoque
      if (x.status === 403 && d && d.error === APP.REFUS) { APP.banner(APP.REFUS, "warn"); APP.lireRole(); cb(APP.REFUS, null); return; } // V2.3 etape droits : refus du serveur, texte fixe, rôle relu
      if ((x.status >= 200 && x.status < 300) || x.status === 207) cb(null, d);
      else cb((d && d.error) || ("Erreur " + x.status), d);
    };
    x.onerror = function () { cb(APP.distant ? PERDU : "Serveur local injoignable. Termux est-il lancé ?", null); };
    x.ontimeout = function () { cb("Délai dépassé.", null); };
    x.send(body ? JSON.stringify(body) : null);
  }

  var bannerTimer = null, bannerHide = null;
  APP.bannerMsg = "";
  function bannerClose() {
    var b = $("banner");
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
    if (bannerHide) { clearTimeout(bannerHide); bannerHide = null; }
    APP.bannerMsg = "";
    b.classList.remove("show");
    bannerHide = setTimeout(function () { bannerHide = null; b.className = "banner hidden"; b.textContent = ""; }, 280);
  }
  // V2.5 révision 7 (apk-obsolete) : action facultative {texte, fn, duree} : bouton-lien sous le message (fn puis fermeture) ; ailleurs, un appui ferme le bandeau
  APP.banner = function (msg, kind, action) {
    var b = $("banner"), vis, a;
    if (!msg) { if (!b.classList.contains("hidden")) bannerClose(); return; }
    if (bannerTimer) { clearTimeout(bannerTimer); bannerTimer = null; }
    if (bannerHide) { clearTimeout(bannerHide); bannerHide = null; }
    vis = b.classList.contains("show");
    b.onclick = bannerClose;
    b.textContent = msg; b.className = "banner " + kind + (vis ? " show" : "");
    if (action && action.texte && typeof action.fn === "function") {
      a = document.createElement("button"); a.type = "button"; a.className = "banner-lien"; a.textContent = action.texte;
      a.onclick = function (e) { e.stopPropagation(); bannerClose(); action.fn(); };
      b.appendChild(a);
    }
    if (!vis) { void b.offsetWidth; b.classList.add("show"); }
    APP.bannerMsg = msg;
    bannerTimer = setTimeout(bannerClose, action && action.duree > 0 ? action.duree : kind === "ok" ? 4000 : 8000);
  };
  // Plein écran d'une carte (caméra) : seul cet élément est visible, le bandeau s'y installe puis revient dans la page à la sortie.
  function bannerPlace() {
    var b = $("banner"), f = document.fullscreenElement || document.webkitFullscreenElement;
    var t = (f && f !== document.documentElement && f !== document.body) ? f : document.body;
    if (b.parentNode !== t) t.appendChild(b);
  }
  document.addEventListener("fullscreenchange", bannerPlace);
  document.addEventListener("webkitfullscreenchange", bannerPlace);
  // ok : vrai (vert), faux (rouge) ou "warn" (orange : un hub sur plusieurs en panne, étape ergonomie)
  var setStatus = function (ok, msg) { var s = $("status"); s.textContent = msg; s.className = "status " + (ok === "warn" ? "warn" : ok ? "ok" : "bad"); };
  // Hubs en panne (hubs {total, panne} de GET /api/devices) : « 1 hub sur 2 » ; seul hub en panne alors qu'une autre source répond : « Hub injoignable »
  function statutHubs(h) {
    if (!h || !h.panne) return setStatus(true, "Connecté"); // V2.0 : sans le type de hub (DIRIGERA ou Home Assistant)
    if (h.total > 1 && h.panne < h.total) return setStatus("warn", (h.total - h.panne) + " hub" + (h.total - h.panne > 1 ? "s" : "") + " sur " + h.total);
    setStatus("warn", h.total > 1 ? "Hubs injoignables" : "Hub injoignable");
  }
  APP.sansHub = false; // aucun hub configuré : l'accueil propose d'en connecter un (home.js), sans bandeau d'erreur répété
  APP.piecesPanne = []; // pièces d'un hub en panne [{id, name, motif}] (menu.js)
  APP.setBusy = function (b) { APP.rev = (APP.rev || 0) + 1; APP.busy = b; document.body.className = b ? "busy" : ""; };

  function kelvinColor(k) {
    var t = (k - 1801) / (6535 - 1801), r, g, b, u;
    if (t < 0) t = 0; if (t > 1) t = 1;
    if (t < 0.5) { u = t / 0.5; r = 255; g = Math.round(147 + 108 * u); b = Math.round(41 + 214 * u); }
    else { u = (t - 0.5) / 0.5; r = Math.round(255 - 65 * u); g = Math.round(255 - 40 * u); b = 255; }
    return "rgb(" + r + "," + g + "," + b + ")";
  }
  APP.colorOf = function (on, mode, hue, sat, kelvin) {
    if (!on) return "var(--pastille-off)"; // thème : couleur d'un appareil OFF (variable de :root)
    if (mode === "color" && hue !== null && hue !== undefined) {
      var s = Math.min(1, sat || 0);
      return "hsl(" + Math.round(hue) + ",100%," + Math.round((1 - s / 2) * 100) + "%)";
    }
    if (kelvin !== null && kelvin !== undefined) return kelvinColor(kelvin);
    return "#ffe9a8";
  };

  APP.find = function (list, id) {
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  };
  APP.lights = function () {
    var o = [], i;
    for (i = 0; i < APP.devices.length; i++) if (APP.devices[i].kind === "light" || APP.devices[i].kind === "outlet") o.push(APP.devices[i]);
    return o;
  };
  APP.selIds = function () {
    var o = [], L = APP.lights(), i;
    for (i = 0; i < L.length; i++) if (APP.sel[L[i].id] && L[i].reachable) o.push(L[i].id);
    return o;
  };

  APP.roomKey = function (d) { return d.room ? d.room.id : "none"; };

 // Pannes partielles (GET /api/devices -> pannes [{adapter, libelle, motif}]) : bandeau a chaque changement, retire au retablissement.
  APP.pannesMsg = "";
  function montrerPannes(p) {
    var parts = [], i, msg;
    for (i = 0; p && i < p.length; i++) parts.push(p[i].libelle + " indisponible : " + p[i].motif);
    msg = parts.join(" ; ");
    if (msg === APP.pannesMsg) return;
    if (!msg && APP.pannesMsg && APP.bannerMsg === APP.pannesMsg) APP.banner("", "");
    APP.pannesMsg = msg;
    if (msg) APP.banner(msg, "warn");
  }

  // Crochets ordonnes (qualite 2026-11-11) : chaque fichier ajoute sa partie avec un ordre explicite ; execution par ordre croissant
  // (a ordre egal : ordre d'ajout). L'ordre ne depend plus de celui des scripts dans index.html (il remplace les enveloppes de fonctions).
  // Qualite 2026-11-13 : chaque crochet est isole (une exception dans l'un n'empeche plus les suivants ni la partie de base de APP.showTab) ;
  // l'erreur va dans la console du navigateur, une fois par crochet (nom du crochet et ordre).
  function crochets(nom) {
    var liste = [];
    function signaler(c, e) {
      if (c.signale) return;
      c.signale = true;
      if (typeof console !== "undefined" && console.error) console.error("Crochet " + nom + " (ordre " + c.o + ") en échec :", e);
    }
    return {
      ajouter: function (fn, ordre) {
        liste.push({ fn: fn, o: ordre || 50, i: liste.length, signale: false });
        liste.sort(function (a, b) { return a.o - b.o || a.i - b.i; });
      },
      // Rend la fonction qui appelle, dans le meme ordre et isolees de meme, les suites rendues par les crochets (APP.surRequete ; ignoree ailleurs).
      lancer: function (arg) {
        var suites = [];
        for (var i = 0; i < liste.length; i++) {
          try { var r = liste[i].fn(arg); if (typeof r === "function") suites.push({ fn: r, c: liste[i] }); } catch (e) { signaler(liste[i], e); }
        }
        return function (a, b) {
          for (var j = 0; j < suites.length; j++) { try { suites[j].fn(a, b); } catch (e) { signaler(suites[j].c, e); } }
        };
      }
    };
  }

  // Actualisation : appareils ON/OFF (GET /api/devices), puis les crochets APP.surActualisation(fn, ordre), toujours appeles, meme si la lecture
  // des appareils est sautee (glisser, commande en cours) : pieces-liste.js 10 (GET /api/pieces/liste), animations.js 20 (GET /api/animations).
  var roles = crochets("APP.surRole"); // V2.3 étape droits : rôle connu ou changé (menu « ⋯ », écran Plus du téléphone, vues ouvertes)
  APP.surRole = roles.ajouter;
  var actualisations = crochets("APP.surActualisation");
  APP.surActualisation = actualisations.ajouter;
  function lireAppareils() {
    if (APP.dragging || APP.busy) return;
    var rev0 = APP.rev;
    APP.api("GET", "/api/devices", null, function (err, d) {
      if (APP.busy || rev0 !== APP.rev) return;
      if (err || !d || !d.devices) {
        var neuf = /^Aucun hub configuré/.test(err || "");
        APP.connErr = true; setStatus(false, neuf ? "Aucun hub" : "Hors ligne");
        if (neuf !== APP.sansHub) { APP.sansHub = neuf; APP.render(); }
        // Étape changer-serveur : serveur perdu, dans l'APK : recherche sur le Wi-Fi depuis le bandeau (le serveur enregistré est gardé)
        if (!neuf) APP.banner(err || "Réponse inattendue du serveur.", "err", err === PERDU && APP.apk && APP.apk.present ? { texte: "Rechercher le serveur", fn: function () { APP.apk.changer(true); } } : null);
        return;
      }
      APP.sansHub = false;
      APP.piecesPanne = Array.isArray(d.piecesPanne) ? d.piecesPanne : [];
      APP.recevoir(d.devices); // prevision.js : les commandes pas encore confirmées restent affichées
      // V2.3 étape simu-hors-ligne : vrai hub injoignable, appareils simulés présents : « Hors ligne » et bandeau gardés, simulés affichés
      if (d.horsLigne) {
        APP.connErr = true; setStatus(false, "Hors ligne");
        APP.banner(d.horsLigne, "err");
        $("stamp").textContent = "Actualisé à " + now();
        APP.render();
        return;
      }
      statutHubs(d.hubs);
      if (APP.connErr) { APP.banner("", ""); APP.connErr = false; APP.pannesMsg = ""; }
      montrerPannes(d.pannes);
      $("stamp").textContent = "Actualisé à " + now();
      APP.render();
    });
  }
  APP.refresh = function () { lireAppareils(); actualisations.lancer(); APP.lireRole(); };
  // Étape tirer-actualiser : actualisation complète demandée par le geste « tirer vers le bas » (tirer.js) : APP.refresh, puis les crochets
  // APP.surTirer(fn, ordre) des données lues à part (vue Appareils, caméras, météo, scénarios), lecture fraîche, jamais à chaque actualisation de 15 s.
  var tirages = crochets("APP.surTirer");
  APP.surTirer = tirages.ajouter;
  APP.actualiserTout = function () { APP.refresh(); tirages.lancer(); };

  // Rendu : chaque fichier ajoute sa partie avec APP.onRender(fn, ordre), executee par ordre croissant
  // (pieces 10, menu 20, bulles 30, carte SmartThings 35, appareils independants de la piece 36, selection 40, piece de la selection 45, panneau des lumieres 90).
  var rendus = crochets("APP.onRender");
  APP.onRender = rendus.ajouter;
  APP.render = function () { rendus.lancer(); };

  // Changement de vue : les crochets APP.surVue(fn(name), ordre) d'abord (animations.js 10, st-familles.js 20, electromenager.js 30, cameras.js 40,
  // home.js 50), puis la partie de base (#viewLights, #viewScenes ; scenarios relus a l'ouverture de leur vue).
  var vues = crochets("APP.surVue");
  APP.surVue = vues.ajouter;
  APP.showTab = function (name) {
    vues.lancer(name);
    $("viewLights").className = "view" + (name === "lights" ? "" : " hidden");
    $("viewScenes").className = "view" + (name === "scenes" ? "" : " hidden");
    if (name === "scenes" && APP.loadScenes) APP.loadScenes();
    enHaut();
  };
  // Etape haut-de-page (demande du 22/12) : toute vue ouverte (onglet, menu, Retour) arrive en haut de page : la vue affichee et ses zones qui defilent
  // en elles-memes reviennent a 0 (une vue cachee gardait sa position, ex. ecran Plus)
  function enHaut() {
    var vs = document.querySelectorAll("body > .view:not(.hidden)");
    for (var i = 0; i < vs.length; i++) {
      vs[i].scrollTop = 0;
      var l = vs[i].querySelectorAll("*");
      for (var j = 0; j < l.length; j++) if (l[j].scrollTop) l[j].scrollTop = 0;
    }
  }

  $("refresh").onclick = function () { APP.refresh(); };

  // Demarrage une fois tous les scripts charges (index.html) : rendu, actualisation toutes les 15 s et au retour sur la page.
  function demarrer() {
    APP.render();
    setInterval(function () { if (!document.hidden) APP.refresh(); }, 15000);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) APP.refresh(); });
    APP.refresh();
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", demarrer); else demarrer();
})();
// FIN
