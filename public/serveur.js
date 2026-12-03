// @zone serveur | Fenêtre « Serveur » (V2.4 étape serveur-etat, préfixe sv-, cadre hb- de hubs.css, serveur.css ; Admin seulement : ligne .tf-serveur du sous-écran Plus › Réglages, tel.js) :
// état (GET /api/serveur/etat : version, durée de marche, mode, mémoire, espace libre ; GET /api/hubs : hubs configurés, simulés, en panne ; jamais d'adresse ni de port), « Redémarrer le serveur »
// en deux appuis (8 s ; POST /api/serveur/redemarrer, attente : GET /api/serveur/etat toutes les 2 s jusqu'à un nouveau demarre_le, 90 s au plus), raccourcis vers les fenêtres existantes
// (Mises à jour, Appareils autorisés, Simulateur, Compte SmartThings ; celle-ci se ferme d'abord). Aide « ? » (AIDE). APP.serveur {ouvrir}. Règle « Serveur » de .claude/rules/serveur.md.
(function () {
  "use strict";
  const el = APP.el;
  const AIDE = [
    ["À quoi sert cette fenêtre ?", "À voir l'état du serveur et à le gérer. Elle est réservée aux appareils Admin."],
    ["État", "Version installée, temps écoulé depuis le dernier démarrage, mode (local : cet appareil seulement ; distant : aussi les appareils autorisés), mémoire utilisée par le serveur, mémoire et espace libres de cet appareil, état de chaque hub."],
    ["Redémarrer le serveur", "Arrête puis relance le serveur (une sauvegarde des réglages est faite au passage). Les animations en cours s'arrêtent. Comptez une quinzaine de secondes ; la fenêtre suit le redémarrage. Impossible pendant une mise à jour, un appairage de hub ou une opération sur les pièces."],
    ["« Serveur lancé à la main »", "Le serveur a été lancé par node server.mjs dans un terminal : seul ce terminal peut le relancer. Arrêtez-le, puis lancez ./start.sh."],
    ["Le serveur ne revient pas", "Relancez-le sur sa machine (raccourci Maison ou ./start.sh), puis rechargez la page."],
    ["Autres réglages", "Raccourcis vers les fenêtres Mises à jour, Appareils autorisés, Simulateur et Compte SmartThings, aussi présentes dans Réglages."]
  ];
  let root = null, body = null, aide = false, d = null, hubs = null, erreur = "", arme = false, armeT = 0, attente = null;

  function fermer() { if (!root) return; clearTimeout(armeT); arme = false; document.body.removeChild(root); root = null; body = null; aide = false; erreur = ""; }
  function ouvrir() {
    if (root) return;
    root = el("div", "hb-scrim"); root.id = "svFenetre";
    root.onclick = (e) => { if (e.target === root) fermer(); };
    const panel = el("div", "hb-panel sv-panel"), head = el("div", "hb-head"), ics = el("div", "hb-ics");
    const q = el("button", "hb-ic", "?"), x = el("button", "hb-ic", "×");
    head.appendChild(el("div", "hb-titre", "Serveur"));
    q.title = "Aide"; q.setAttribute("aria-label", "Aide"); q.onclick = () => { aide = !aide; rendre(); };
    x.title = "Fermer"; x.setAttribute("aria-label", "Fermer"); x.onclick = fermer;
    ics.appendChild(q); ics.appendChild(x); head.appendChild(ics);
    body = el("div", "hb-body sv-body");
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel); document.body.appendChild(root);
    rendre(); lire();
  }
  function lire(cb) {
    let n = 2;
    const fin = () => { if (--n) return; rendre(); if (cb) cb(); };
    APP.api("GET", "/api/serveur/etat", null, (err, r) => { if (!err && r) { d = r; erreur = ""; } else if (!attente) erreur = (err && err.message) || String(err || "Lecture impossible."); fin(); });
    APP.api("GET", "/api/hubs", null, (err, r) => { if (!err && r && Array.isArray(r.types)) hubs = r.types; fin(); });
  }

  // Tailles et durées en français (virgule décimale)
  const virg = (n, k) => n.toFixed(k).replace(".", ",");
  function taille(o) {
    if (typeof o !== "number") return "inconnue";
    if (o >= 1e9) return virg(o / 1e9, o >= 1e11 ? 0 : 1) + " Go";
    return Math.round(o / 1e6) + " Mo";
  }
  function duree(s) {
    if (typeof s !== "number") return "inconnue";
    const j = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    if (j) return j + " j " + h + " h";
    if (h) return h + " h " + (m < 10 ? "0" : "") + m + " min";
    return m ? m + " min" : "moins d'une minute";
  }
  function ligne(lib, val, cls) { const l = el("div", "hb-ligne sv-ligne"); l.appendChild(el("span", "hb-lib", lib)); l.appendChild(el("span", "hb-val" + (cls ? " " + cls : ""), val)); return l; }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; return b; }

  function colEtat() {
    const c = el("div", "sv-col");
    c.appendChild(el("div", "hb-sec", "État"));
    const b = el("div", "hb-bloc");
    if (!d) { b.appendChild(el("div", "hb-p", erreur || "Lecture…")); c.appendChild(b); return c; }
    b.appendChild(ligne("Version", d.version || "inconnue"));
    b.appendChild(ligne("En marche depuis", duree(d.depuis_s)));
    b.appendChild(ligne("Mode", d.mode === "distant" ? "Distant" : "Local"));
    b.appendChild(ligne("Mémoire du serveur", taille(d.memoire && d.memoire.serveur)));
    const m = d.memoire || {};
    b.appendChild(ligne(APP.lieu("Mémoire libre de cet appareil"), taille(m.libre) + (typeof m.totale === "number" ? " sur " + taille(m.totale) : "")));
    const q = d.disque;
    b.appendChild(ligne("Espace libre", q ? taille(q.libre) + " sur " + taille(q.total) : "inconnu"));
    c.appendChild(b);
    c.appendChild(el("div", "hb-sec", "Hubs"));
    const h = el("div", "hb-bloc"), l = (hubs || []).filter((t) => t && t.nb > 0);
    if (!hubs) h.appendChild(ligne("Hubs", "inconnus"));
    else if (!l.length) h.appendChild(ligne("Hubs", "aucun configuré"));
    l.forEach((t) => h.appendChild(ligne(String(t.nom || t.type).slice(0, 40), t.panne ? "En panne" : t.simule ? "Simulé" : "Connecté", t.panne ? "ko" : "ok")));
    c.appendChild(h);
    return c;
  }
  function colActions() {
    const c = el("div", "sv-col");
    c.appendChild(el("div", "hb-sec", "Actions"));
    const r = d && d.redemarrage, possible = !!(r && r.possible);
    const b = bouton("hb-deco sv-redemarrer" + (arme ? " arme" : ""), arme ? "Confirmer le redémarrage" : "Redémarrer le serveur", () => {
      if (!arme) { arme = true; clearTimeout(armeT); armeT = setTimeout(() => { arme = false; rendre(); }, 8000); rendre(); return; }
      clearTimeout(armeT); arme = false; redemarrer();
    });
    b.disabled = !possible;
    c.appendChild(b);
    c.appendChild(el("div", "hb-note sv-note", r && r.motif ? r.motif : "Les animations en cours s'arrêtent ; une sauvegarde des réglages est faite au passage."));
    if (erreur && d) c.appendChild(el("div", "hb-err", erreur));
    c.appendChild(el("div", "hb-sec", "Autres réglages"));
    const g = el("div", "sv-liens");
    const lien = (texte, fn) => g.appendChild(bouton("b-small sv-lien", texte, () => { fermer(); fn(); }));
    if (APP.maj) lien("Mises à jour", () => APP.maj.ouvrir());
    if (APP.clients) lien("Appareils autorisés", () => APP.clients.ouvrir());
    if (APP.simulateur) lien("Simulateur", () => APP.simulateur.ouvrir());
    if (APP.stCompte) lien("Compte SmartThings", () => APP.stCompte.ouvrir());
    c.appendChild(g);
    c.appendChild(bouton("b-small hb-large sv-actualiser", "Actualiser", () => lire()));
    return c;
  }

  // Redémarrage : la réponse part avant l'arrêt ; nouveau demarre_le = serveur revenu
  function redemarrer() {
    const avant = d && d.demarre_le;
    APP.api("POST", "/api/serveur/redemarrer", { confirm: true }, (err) => {
      if (err) { erreur = (err && err.message) || String(err); lire(); return; }
      attente = { debut: Date.now(), avant: avant, perdu: false };
      rendre(); suivre();
    });
  }
  function suivre() {
    if (!attente) return;
    if (Date.now() - attente.debut > 90000) { attente.perdu = true; rendre(); return; }
    setTimeout(() => {
      if (!attente) return;
      APP.api("GET", "/api/serveur/etat", null, (err, r) => {
        if (!attente) return;
        if (!err && r && r.demarre_le && r.demarre_le !== attente.avant) {
          attente = null; d = r; erreur = "";
          APP.banner("Serveur redémarré.", "ok");
          if (APP.refresh) APP.refresh();
          lire(); return;
        }
        suivre();
      });
    }, 2000);
  }

  function rendre() {
    if (!root) return;
    body.replaceChildren();
    if (aide) {
      body.appendChild(bouton("b-small hb-retour", "← Retour", () => { aide = false; rendre(); }));
      AIDE.forEach((a) => { body.appendChild(el("div", "hb-sec", a[0])); body.appendChild(el("div", "hb-p", APP.lieu(a[1]))); });
      return;
    }
    if (attente) {
      body.appendChild(el("div", "hb-sec", "Redémarrage du serveur"));
      body.appendChild(el("div", "hb-p sv-attente", attente.perdu ? APP.lieu("Le serveur ne répond pas. Le relancer sur sa machine (raccourci Maison, ou ./start.sh), puis recharger la page.") : "Le serveur redémarre… La fenêtre se met à jour dès qu'il répond."));
      if (!attente.perdu) body.appendChild(el("div", "mj-barre"));
      return;
    }
    const duo = el("div", "sv-duo");
    duo.appendChild(colEtat()); duo.appendChild(colActions());
    body.appendChild(duo);
  }

  APP.serveur = { ouvrir: ouvrir };
})();
// FIN
