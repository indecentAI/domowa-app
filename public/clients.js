// @zone distant | Fenêtre « Clients autorisés » (V1.8, préfixe ca-, cadre hb- de hubs.css) : mode du serveur (local ou distant), adresse à ouvrir depuis un autre appareil, empreinte du certificat, « Autoriser un appareil » (code à 8 chiffres et compte à rebours : POST /api/appairage/code), appareils autorisés (GET /api/clients), « Révoquer » en deux appuis (POST /api/clients/:id/revoquer), aide « ? ». V1.9 révision 2 : sur la machine du serveur (serveur.modifiable), vue « mode » : ouvrir aux autres appareils, changer d'adresse, revenir au mode local (POST /api/serveur/mode, deux appuis). V2.3 étape droits : rôle de chaque appareil (Admin, Usage), « Changer le rôle » en deux appuis (POST /api/clients/:id/role), rôle choisi avant « Autoriser un appareil » (Usage proposé d'office) ; appareil Usage : liste en lecture seule. APP.clients {ouvrir}.
(function () {
  "use strict";
  const el = APP.el, $ = APP.$;
  // Aide « ? » et « Que faire ? » : rubriques du guide (étape guide-reglages, guide-textes.js, fenêtre « clients »)
  let d = null, root = null, body = null, vue = "main", erreur = "", info = "", occupe = false, arme = "", armeT = null, code = null, tic = null, sonde = null, nb0 = 0;
  let roleNouveau = "usage"; // V2.3 étape droits : rôle du prochain appareil autorisé (Usage proposé d'office)
  let saisie = null, armeCible = ""; // vue « mode » : {adresse, port} saisis (le temps de la fenêtre) ; adresse:port de la confirmation en attente

  const date = (iso) => { const t = new Date(iso); return !iso || isNaN(t) ? "jamais" : t.toLocaleDateString("fr-FR") + " " + t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
  const empreinte = (e) => { const p = String(e || "").split(":"), r = []; for (let i = 0; i < p.length; i += 8) r.push(p.slice(i, i + 8).join(":")); return r; }; // 4 groupes de 8 octets (2 par ligne sur la tablette, 1 sur le téléphone)
  function stop() { clearInterval(tic); clearInterval(sonde); tic = null; sonde = null; }
  function desarmer() { arme = ""; clearTimeout(armeT); }
  function fermer() { if (!root) return; if (occupe && vue === "mode") return; stop(); desarmer(); root.remove(); root = null; body = null; vue = "main"; erreur = ""; info = ""; code = null; saisie = null; }
  function lire(cb) {
    APP.api("GET", "/api/clients", null, (err, r) => { if (err) erreur = err; else if (r) d = r; if (cb) cb(err, r); rendre(); });
  }
  function ouvrir() {
    if (root) return;
    ({ root, body } = APP.cadre({ id: "caFenetre", ecran: { nom: "Réglages", vue: "reglages" }, titre: "Clients autorisés", panneau: "ca-panel", corps: "ca-body", fermer, aide: () => { if (vue === "mode") { APP.guide.ouvrir("clients-ouvrir"); return; } if (vue === "roles") { APP.guide.ouvrir("clients-roles"); return; } vue = vue === "aide" ? "main" : "aide"; rendre(); } })); // étape fenetres-cadre : cadre unique (APP.cadre de fenetres.js)
    d = null; rendre(); lire();
  }
  // V1.9 révision 2 : chaque échec affiché a sa rubrique d'aide (« Que faire ? » : rubrique du guide, étape guide-reglages) ; messages du serveur : modules/appairage.mjs, core/acces.mjs, core/serveur.mjs
  const RUBRIQUES = [
    [/pas celle de cette machine|port (choisi )?(est )?déjà pris|Ce port est déjà pris|certificat|accès réseau|Accès réseau/i, "clients-acces"],
    [/Code refusé|codes refusés|a expiré|n'est plus valable/, "clients-code"],
    [/appareils sont déjà autorisés|Appareil inconnu/, "clients-revoquer"],
    [/illisible/, "clients-illisible"],
    [/Rôle inconnu|Réservé à un appareil Admin/, "clients-roles"],
    [/écriture impossible|non enregistrée/, "clients-ecriture"],
    [/Mode local : aucun autre appareil/, "clients-ouvrir"],
    [/Adresse refusée|Port refusé|déjà ouvert à cette adresse|déjà réservé à cette machine|autre appareil|déjà en cours|pas prêt|Mode inconnu|Confirmation requise|machine du serveur|Rien n'a été changé/, "clients-reglage"]
  ];
  function rubrique(texte) { const r = RUBRIQUES.find((x) => x[0].test(texte || "")); return r ? r[1] : ""; }
  function echec(box, texte) {
    const e = el("div", "hb-err ca-echec"); e.appendChild(el("span", "ca-echtxt", texte));
    const r = rubrique(texte);
    if (r) { const b = el("button", "b-small ca-quefaire", "Que faire ?"); b.onclick = () => APP.guide.ouvrir(r); e.appendChild(b); }
    box.appendChild(e);
  }
  function ligne(lib, val, cls) { const l = el("div", "hb-ligne"); l.appendChild(el("span", "hb-lib", lib)); l.appendChild(el("span", "hb-val" + (cls ? " " + cls : ""), val)); return l; }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; b.disabled = occupe; return b; }

  // Code affiché : compte à rebours chaque seconde, liste relue toutes les 3 s (un appareil de plus : autorisé, retour à la liste)
  function demander() {
    occupe = true; erreur = ""; info = ""; rendre();
    APP.api("POST", "/api/appairage/code", { role: roleNouveau }, (err, r) => {
      occupe = false;
      if (err || !r || !r.code) { erreur = err || "Réponse inattendue du serveur."; rendre(); return; }
      code = { valeur: r.code, fin: Date.now() + (r.duree || 300) * 1000, role: r.role === "admin" ? "admin" : "usage" }; nb0 = d ? d.clients.length : 0;
      stop();
      tic = setInterval(() => { if (code && Date.now() >= code.fin) { finCode("Le code a expiré : en demander un nouveau.", true); return; } majCompte(); }, 1000);
      sonde = setInterval(() => APP.api("GET", "/api/clients", null, (e2, r2) => {
        if (e2 || !r2 || !code) return;
        d = r2;
        if (r2.clients.length > nb0) { const n = r2.clients[r2.clients.length - 1]; finCode("« " + n.nom + " » est autorisé."); }
        else if (!r2.code) finCode("Le code n'est plus valable (expiré, ou refusé 5 fois) : en demander un nouveau.", true);
      }), 3000);
      rendre();
    });
  }
  function finCode(msg, ko) { stop(); code = null; if (ko) { erreur = msg; info = ""; } else { info = msg; erreur = ""; } rendre(); }
  function majCompte() {
    const c = $("caCompte"); if (!c || !code) return;
    const s = Math.max(0, Math.ceil((code.fin - Date.now()) / 1000));
    c.textContent = "Valable encore " + Math.floor(s / 60) + " min " + (s % 60 < 10 ? "0" : "") + (s % 60) + " s";
  }
  function revoquer(c) {
    occupe = true; erreur = ""; info = ""; rendre();
    APP.api("POST", "/api/clients/" + c.id + "/revoquer", { confirm: true }, (err, r) => {
      occupe = false;
      if (err) erreur = err; else { if (r) d = r; info = "« " + c.nom + " » n'est plus autorisé."; if (c.courant) { window.location.replace("/appairage.html?retire=1"); return; } }
      rendre();
    });
  }
  // V2.3 étape droits : rôle d'un appareil, effet immédiat (sans reconnexion) ; cet appareil passé en Usage : rôle relu, menus refaits
  function changerRole(c, role) {
    occupe = true; erreur = ""; info = ""; rendre();
    APP.api("POST", "/api/clients/" + c.id + "/role", { role: role, confirm: true }, (err, r) => {
      occupe = false;
      if (err) erreur = err; else { if (r) d = r; info = "« " + c.nom + " » est maintenant " + (role === "admin" ? "Admin" : "Usage") + "."; if (c.courant) APP.lireRole(); }
      rendre();
    });
  }
  const nomRole = (r) => (r === "admin" ? "Admin" : "Usage");
  // V2.5 : synthèse des rôles (répartition des routes : banc/droits-routes.mjs ; règle des deux rôles de CLAUDE.md « Installations »)
  const ROLES = [
    ["Usage et Admin : l'usage de la maison", [
      "Lumières et prises : ON / OFF, luminosité, couleur ; pièces et Tout OFF.",
      "Commandes courantes des appareils : volets et stores, chauffage, ventilateurs, purificateurs, enceintes et lecteurs, aspirateurs, lave-linge.",
      "Scènes : créer, modifier, renommer, lancer, « Revenir à l'état d'avant » ; lancer les scènes du hub, leur icône et leur favori.",
      "Animations : créer, modifier, lancer, favoris ; ajouter une couleur.",
      "Caméras : voir le direct et les orienter.",
      "Icône d'un appareil."]],
    ["Admin seulement : sécurité", [
      "Serrure (déverrouiller), alarme (désarmer), sirène, vanne, porte de garage et portail.",
      "Lancer un script, installer la mise à jour d'un appareil, afficher le code d'appairage d'un appareil.",
      "Position GPS des personnes et traceurs : jamais envoyée à un appareil Usage."]],
    ["Admin seulement : réglages communs", [
      "Pièces : créer, renommer, supprimer, ranger ; plan, dimensions et widgets d'une pièce.",
      "Organisation de l'accueil, thèmes partagés, catégorie d'un appareil, appareils visibles, préréglages des stores.",
      "Hubs : rechercher, connecter, déconnecter ; compte SmartThings ; renommer une scène de Home Assistant ; changer le type d'un appareil sur le hub.",
      "Caméras : ajouter, rechercher, renommer, supprimer."]],
    ["Admin seulement : suppressions", [
      "Supprimer une scène, une animation, une couleur ou une caméra."]],
    ["Admin seulement : serveur et accès", [
      "Clients autorisés : créer un code, changer un rôle, retirer un appareil, changer le mode du serveur.",
      "Mises à jour du serveur ; panneau Serveur (état, redémarrage, sauvegardes et restauration, réglages d'usine, journaux, sources, démarrage) ; simulateur."]],
    ["Bon à savoir", [
      "Le serveur vérifie le rôle à chaque demande : un appareil Usage qui essaie reçoit « Réservé à un appareil Admin. ».",
      "Le rôle se change à tout moment dans cet écran (« Changer le rôle »), sans reconnexion.",
      "La machine du serveur est toujours Admin : on ne se retrouve jamais sans Admin."]],
  ];
  function vueRoles() {
    body.appendChild(APP.retour(() => { vue = "main"; rendre(); }, occupe));
    body.appendChild(el("div", "hb-p", "Usage convient à un appareil de la famille ou d'un invité ; Admin à l'appareil de celui qui installe et règle la maison."));
    ROLES.forEach((r) => {
      body.appendChild(el("div", "hb-sec", r[0]));
      const ul = el("ul", "ca-roles-liste");
      r[1].forEach((t) => ul.appendChild(el("li", "", t)));
      body.appendChild(ul);
    });
  }
  // Choix du rôle avant « Autoriser un appareil » : deux boutons de 44 px, Usage proposé d'office
  function choixRole(box) {
    // V2.5 (demande du 09/12/2026) : « ? » à côté du choix : synthèse des différences entre Usage et Admin (vue « roles »)
    const lab = el("div", "ca-lab-ligne");
    lab.appendChild(el("div", "hb-lab", "Rôle du nouvel appareil"));
    const q = bouton("hb-ic ca-roles-aide", "?", () => { vue = "roles"; rendre(); });
    q.title = "Différences entre Usage et Admin"; q.setAttribute("aria-label", q.title);
    lab.appendChild(q);
    box.appendChild(lab);
    const r = el("div", "ca-roles");
    ["usage", "admin"].forEach((k) => { const b = bouton("ca-rch" + (roleNouveau === k ? " sel" : ""), nomRole(k), () => { roleNouveau = k; rendre(); }); b.setAttribute("aria-pressed", roleNouveau === k ? "true" : "false"); r.appendChild(b); });
    box.appendChild(r);
    box.appendChild(el("div", "hb-note", roleNouveau === "admin" ? "Admin : tous les droits, réglages et mise à jour compris." : "Usage : l'usage courant de la maison, sans les réglages ni les commandes sensibles (serrure, alarme, porte de garage…)."));
  }
  // V1.9 révision 2 : changement de mode sur la machine du serveur (écoute locale), sans redémarrage ; rien n'est changé si l'accès ne s'ouvre pas.
  function versMode() { desarmer(); erreur = ""; info = ""; vue = "mode"; saisie = null; rendre(); }
  function changerMode(corps, cle) {
    occupe = true; erreur = ""; info = ""; rendre();
    APP.api("POST", "/api/serveur/mode", Object.assign({ confirm: true }, corps), (err, r) => {
      occupe = false;
      if (err || !r) { erreur = err || "Réponse inattendue du serveur."; rendre(); return; }
      d = r; vue = "main"; saisie = null; stop(); code = null;
      if (corps.mode === "local") { info = "Le serveur est de nouveau réservé à cette machine."; rendre(); return; }
      info = "Le serveur est ouvert aux appareils du Wi-Fi de la maison : autorisez chacun avec un code.";
      rendre();
      if (r.serveur.ecoute && r.lisible && !r.clients.length) demander(); // premier code d'office
    });
  }
  function vueMode(box) {
    const s = d.serveur, dist = s.mode === "distant";
    if (!saisie) saisie = { adresse: dist ? (s.url || "").replace(/^https:\/\//, "").replace(/:\d+$/, "") : ((s.adresses || [])[0] || ""), port: String(s.port || 8443) };
    box.appendChild(APP.retour(() => { desarmer(); vue = "main"; erreur = ""; saisie = null; rendre(); }, occupe));
    const cols = el("div", "ca-cols"), g = el("div", "ca-col"), dr = el("div", "ca-col");
    g.appendChild(el("div", "hb-sec", dist ? "Changer l'adresse" : "Ouvrir aux autres appareils"));
    const f = el("div", "hb-bloc");
    (s.adresses || []).forEach((a) => {
      const t = bouton("hb-trouve" + (saisie.adresse === a ? " sel" : ""), "", () => { saisie.adresse = a; desarmer(); rendre(); });
      t.appendChild(el("span", "hb-tadr", a)); t.appendChild(el("span", "hb-tnom", "cette machine"));
      f.appendChild(t);
    });
    f.appendChild(el("label", "hb-lab", "Adresse de cette machine sur le Wi-Fi"));
    const ia = el("input", "hb-in"); ia.id = "caAdr"; ia.type = "text"; ia.setAttribute("inputmode", "decimal"); ia.placeholder = "ex. 192.168.1.20";
    const ip = el("input", "hb-in ca-port"); ip.id = "caPort"; ip.type = "text"; ip.setAttribute("inputmode", "numeric"); ip.placeholder = "8443";
    [ia, ip].forEach((i) => { i.setAttribute("autocomplete", "off"); i.setAttribute("autocapitalize", "off"); i.setAttribute("autocorrect", "off"); i.spellcheck = false; i.disabled = occupe; });
    ia.value = saisie.adresse; ip.value = saisie.port;
    ia.oninput = () => { saisie.adresse = ia.value.trim(); majBouton(); };
    ip.oninput = () => { saisie.port = ip.value.trim(); majBouton(); };
    f.appendChild(ia);
    f.appendChild(el("label", "hb-lab", "Port (8443 par défaut)")); f.appendChild(ip);
    g.appendChild(f);
    const b = bouton("b-main hb-large", "", () => {
      if (occupe) return;
      if (arme !== "ouvrir") { arme = "ouvrir"; armeCible = saisie.adresse + ":" + saisie.port; clearTimeout(armeT); armeT = setTimeout(() => { arme = ""; rendre(); }, 8000); rendre(); return; }
      desarmer(); changerMode({ mode: "distant", adresse: saisie.adresse, port: Number(saisie.port) });
    });
    b.id = "caOuvrir";
    // Bouton suivi pendant la saisie (sans reconstruire les champs) : actif seulement si l'adresse et le port ont la bonne forme ; une saisie désarme.
    function majBouton() {
      if (arme === "ouvrir" && armeCible !== saisie.adresse + ":" + saisie.port) desarmer();
      const valide = /^(\d{1,3}\.){3}\d{1,3}$/.test(saisie.adresse) && /^\d{4,5}$/.test(saisie.port);
      b.classList.toggle("ca-arme", arme === "ouvrir");
      if (occupe) { b.disabled = false; b.setAttribute("aria-busy", "true"); b.innerHTML = '<span class="b-anneau" aria-hidden="true"></span><span>Chargement…</span>'; return; }
      b.removeAttribute("aria-busy");
      b.textContent = arme === "ouvrir" ? "Confirmer : " + saisie.adresse + " · port " + saisie.port : (dist ? "Changer d'adresse" : "Ouvrir aux autres appareils");
      b.disabled = !valide;
    }
    majBouton();
    g.appendChild(b);
    if (erreur) echec(g, erreur);
    dr.appendChild(el("div", "hb-sec", "Bon à savoir"));
    dr.appendChild(el("div", "hb-p", "Les appareils du Wi-Fi de la maison pourront ouvrir l'application, en connexion chiffrée, une fois autorisés par un code. Rien n'est ouvert vers Internet."));
    dr.appendChild(el("div", "hb-note", (s.adresses && s.adresses.length ? "" : "Cette machine ne donne pas son adresse : lisez-la dans Paramètres > Wi-Fi > réseau connecté > Adresse IP. ") + "Réservez cette adresse pour cette machine dans la box : si elle change, l'accès se ferme."));
    if (dist) {
      dr.appendChild(el("div", "hb-sec", "Réserver à cette machine"));
      dr.appendChild(el("div", "hb-note", "Les autres appareils ne pourront plus se connecter ; ils restent dans la liste."));
      dr.appendChild(bouton("hb-deco" + (arme === "local" ? " arme" : ""), arme === "local" ? "Confirmer le retour au mode local" : "Revenir au mode local", () => {
        if (arme !== "local") { arme = "local"; clearTimeout(armeT); armeT = setTimeout(() => { arme = ""; rendre(); }, 8000); rendre(); return; }
        desarmer(); changerMode({ mode: "local" });
      }));
    }
    cols.appendChild(g); cols.appendChild(dr); box.appendChild(cols);
  }
  function serveur(box) {
    const s = d.serveur, b = el("div", "hb-bloc");
    const lm = ligne("Mode", s.mode === "distant" ? "Distant" : "Local", s.mode === "distant" && s.ecoute ? "ok" : "");
    if (s.modifiable && s.mode === "distant") { lm.classList.add("ca-lmode"); lm.appendChild(bouton("b-small ca-chg", "Changer…", versMode)); }
    b.appendChild(lm);
    if (s.mode === "distant") {
      const a = el("div", "ca-emp");
      a.appendChild(el("div", "hb-lib", "Adresse à ouvrir depuis un autre appareil")); a.appendChild(el("div", "ca-url", s.url || "?"));
      b.appendChild(a);
      if (s.empreinte) {
        const l = el("div", "ca-emp"), e = empreinte(s.empreinte);
        l.appendChild(el("div", "hb-lib", "Empreinte du certificat (SHA-256)"));
        const h = el("div", "ca-hexs"); e.forEach((g) => h.appendChild(el("span", "ca-hex", g))); l.appendChild(h);
        b.appendChild(l);
      }
    }
    box.appendChild(b);
    if (s.mode !== "distant") {
      box.appendChild(el("div", "hb-note", "Seule la machine du serveur ouvre l'application : rien n'est ouvert sur le réseau."));
      if (s.modifiable) box.appendChild(bouton("b-main hb-large", "Ouvrir aux autres appareils…", versMode));
    }
    else if (!s.ecoute) echec(box, (s.motif || "L'accès réseau n'est pas ouvert.") + (s.modifiable ? " Si l'adresse de cette machine a changé : « Changer… »." : " Le mode se règle sur la machine du serveur."));
    else if (!d.lisible) echec(box, "La liste des appareils autorisés est illisible (donnees/clients.json) : aucun appareil ne peut se connecter.");
  }
  function vueCode(box) {
    const s = el("div", "hb-session ca-code");
    s.appendChild(el("div", "hb-etape", "Code pour un appareil " + nomRole(code.role)));
    const v = el("div", "hb-compte ca-chiffres", code.valeur.slice(0, 4) + " " + code.valeur.slice(4)); v.id = "caCode";
    s.appendChild(v);
    const c = el("div", "hb-note", ""); c.id = "caCompte"; s.appendChild(c);
    box.appendChild(s);
    box.appendChild(el("div", "hb-p", "Sur l'autre appareil, ouvrir " + (d.serveur.url || "l'adresse du serveur") + " dans Chrome, vérifier l'empreinte du certificat, puis taper ce code. Il ne sert qu'une fois."));
    box.appendChild(bouton("b-small hb-large", "Terminer", () => finCode("")));
  }
  function liste(box) {
    const admin = !d.moi || d.moi.role === "admin"; // V2.3 étape droits : appareil Usage, liste en lecture seule
    box.appendChild(el("div", "hb-sec", "Clients autorisés (" + d.clients.length + " sur " + d.max + ")"));
    const l = el("div", "ca-liste");
    if (!d.clients.length) l.appendChild(el("div", "hb-note", d.serveur.mode === "distant" ? "Aucun appareil autorisé pour l'instant." : "Aucun."));
    d.clients.forEach((c) => {
      const r = el("div", "ca-client"), t = el("div", "ca-txt");
      const n = el("div", "ca-nom"), cle = "r-" + c.id;
      n.appendChild(el("span", "ca-nomt", c.nom));
      n.appendChild(el("span", "ca-role" + (c.role === "admin" ? " admin" : ""), nomRole(c.role)));
      if (c.courant) n.appendChild(el("span", "ca-ici", "cet appareil"));
      t.appendChild(n);
      const cr = "o-" + c.id, vers = c.role === "admin" ? "usage" : "admin";
      t.appendChild(arme === cle && c.courant ? el("div", "ca-vu ca-avert", "Cet appareil devra être autorisé de nouveau avec un code.")
        : arme === cr && c.courant && vers === "usage" ? el("div", "ca-vu ca-avert", "Cet appareil n'aura plus accès aux réglages. L'Admin reste possible depuis la machine du serveur.")
        : el("div", "ca-vu", "Dernière visite : " + date(c.vu_le)));
      r.appendChild(t);
      if (!admin) { l.appendChild(r); return; }
      r.appendChild(bouton("b-small ca-chrole" + (arme === cr ? " arme" : ""), arme === cr ? "Confirmer : " + nomRole(vers) : "Changer le rôle", () => {
        if (arme !== cr) { arme = cr; clearTimeout(armeT); armeT = setTimeout(() => { arme = ""; rendre(); }, 8000); rendre(); return; }
        desarmer(); changerRole(c, vers);
      }));
      r.appendChild(bouton("b-danger ca-rev" + (arme === cle ? " arme" : ""), arme === cle ? "Confirmer" : "Révoquer", () => {
        if (arme !== cle) { arme = cle; clearTimeout(armeT); armeT = setTimeout(() => { arme = ""; rendre(); }, 8000); rendre(); return; }
        desarmer(); revoquer(c);
      }));
      l.appendChild(r);
    });
    box.appendChild(l);
    if (!admin) box.appendChild(el("div", "hb-note ca-lecture", "Les réglages sont réservés aux appareils Admin."));
  }
  function rendre() {
    if (!root) return;
    const haut = body.querySelector(".ca-liste"), y = haut ? haut.scrollTop : 0;
    body.innerHTML = "";
    if (vue === "aide") {
      APP.guide.aide(body, "clients", () => { vue = "main"; rendre(); });
      return;
    }
    if (vue === "roles") { vueRoles(); return; }
    if (!d) { body.appendChild(el("div", erreur ? "hb-err" : "hb-note", erreur || "Lecture…")); return; }
    if (vue === "mode" && d.serveur.modifiable) { vueMode(body); return; }
    const cols = el("div", "ca-cols"), g = el("div", "ca-col"), dr = el("div", "ca-col ca-droite");
    serveur(g);
    if (d.serveur.mode === "distant" && d.serveur.ecoute && d.lisible && (!d.moi || d.moi.role === "admin")) {
      if (code) vueCode(g);
      else { choixRole(g); g.appendChild(bouton("b-main hb-large", occupe ? "Un instant…" : "Autoriser un appareil", demander)); }
    }
    if (info) g.appendChild(el("div", "hb-ok", info));
    if (erreur) echec(g, erreur);
    liste(dr);
    cols.appendChild(g); cols.appendChild(dr); body.appendChild(cols);
    const l2 = body.querySelector(".ca-liste"); if (l2) l2.scrollTop = y;
    majCompte();
  }

  APP.clients = { ouvrir: ouvrir, rubrique: rubrique, rubriques: () => APP.guide.ids() }; // rubrique, rubriques : essais (chaque échec a sa rubrique du guide ; ids après APP.guide.charger)
  const m = $("clientsBtn"); if (m) m.onclick = ouvrir;
})();
// FIN
