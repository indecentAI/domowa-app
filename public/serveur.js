// @zone serveur | Fenêtre « Serveur » (V2.4 étape serveur-etat, préfixe sv-, cadre hb- de hubs.css, serveur.css ; Admin seulement : ligne .tf-serveur du sous-écran Plus › Réglages, tel.js) :
// état (GET /api/serveur/etat : version, durée de marche, mode, mémoire, espace libre ; GET /api/hubs : hubs configurés, simulés, en panne ; jamais d'adresse ni de port), « Redémarrer le serveur »
// en deux appuis (8 s ; POST /api/serveur/redemarrer, attente : GET /api/serveur/etat toutes les 2 s jusqu'à un nouveau demarre_le, 90 s au plus), raccourcis vers les fenêtres existantes
// (Mises à jour, Appareils autorisés, Simulateur, Compte SmartThings ; celle-ci se ferme d'abord). Aide « ? » (AIDE). APP.serveur {ouvrir}.
// V2.4 étape serveur-sauvegardes : vue « Sauvegardes » (bouton de la colonne Actions) : GET /api/serveur/sauvegardes (10 dernières, dernière restauration), « Sauvegarder maintenant »
// (POST /api/serveur/sauvegardes), « Télécharger » (lien vers GET /api/serveur/sauvegardes/<nom> ; navigateur seulement : l'application Android ne télécharge pas), « Restaurer » en deux appuis
// (POST /api/serveur/sauvegardes/restaurer : sauvegarde « avant restauration » faite par le serveur, redémarrage suivi comme ci-dessus, puis page rechargée et bandeau « Sauvegarde restaurée. »).
// V2.4 étape sauvegardes-noms : nom de la sauvegarde manuelle (champ prérempli « Manuelle - N », croix qui l'efface), nom affiché par ligne (date et heure dessous), corbeille en deux appuis
// (POST /api/serveur/sauvegardes/supprimer).
// V2.4 étape serveur-journaux : bouton « Journaux » -> vue : GET /api/serveur/journaux (lignes déjà masquées par le serveur), interrupteur commun .tl-inter « Journal détaillé »
// (POST /api/serveur/journaux/niveau), « Actualiser », « Copier » (navigator.clipboard, repli execCommand), liste qui défile dans son cadre, en bas d'office.
// V2.4 étape serveur-sources : bouton « Sources » -> vue : vrais hubs (GET /api/serveur/sources : configuré, coupé, cadence et bornes ; délai de lecture), interrupteur commun
// .tl-inter (ON = lu et commandé), cadence et délai en - / + (POST /api/serveur/sources), appliqués sans redémarrage.
// V2.4 étape serveur-demarrage : bouton « Démarrage » -> vue : démarrage avec l'appareil (GET et POST /api/serveur/demarrage : script Termux:Boot, Termux seulement), écran gardé allumé
// (réglage de cet appareil, localStorage domowaEcran ; navigator.wakeLock, repris au retour au premier plan ; absent, WebView de l'APK : interrupteur grisé et note).
// V2.4 étape serveur-reinitialiser : bouton « Réglages d'usine » (à la place d'« Actualiser » : état relu toutes les 15 s) -> vue : effacé / gardé, RÉINITIALISER à taper, POST /api/serveur/reinitialiser, même suivi. Règle « Serveur » de .claude/rules/serveur.md.
(function () {
  "use strict";
  const el = APP.el;
  const AIDE = [
    ["À quoi sert cette fenêtre ?", "À voir l'état du serveur et à le gérer. Elle est réservée aux appareils Admin."],
    ["État", "Version installée, temps écoulé depuis le dernier démarrage, mode (local : cet appareil seulement ; distant : aussi les appareils autorisés), mémoire utilisée par le serveur, mémoire et espace libres de cet appareil, état de chaque hub."],
    ["Redémarrer le serveur", "Arrête puis relance le serveur (une sauvegarde des réglages est faite au passage). Les animations en cours s'arrêtent. Comptez une quinzaine de secondes ; la fenêtre suit le redémarrage. Impossible pendant une mise à jour, un appairage de hub ou une opération sur les pièces."],
    ["« Serveur lancé à la main »", "Le serveur a été lancé par node server.mjs dans un terminal : seul ce terminal peut le relancer. Arrêtez-le, puis lancez ./start.sh."],
    ["Le serveur ne revient pas", "Relancez-le sur sa machine (raccourci Maison ou ./start.sh), puis rechargez la page."],
    ["Sauvegardes", "Les réglages de l'application (scènes, animations, pièces, plan, accueil, thèmes, caméras sans leurs mots de passe…) sont sauvegardés d'office (« Auto - redémarrage serveur », « Auto - mise à jour », « Auto - restauration », « Auto - réinitialisation usine ») et à la demande. Les 10 dernières automatiques sont gardées sur cet appareil, les plus anciennes s'effacent seules ; les manuelles restent jusqu'à leur suppression (50 au plus). Jamais les jetons ni les mots de passe : un hub ou un compte n'a pas à être reconnecté après une restauration."],
    ["Sauvegarder maintenant", "Nom proposé : « Manuelle - 1 », « Manuelle - 2 »… dans la journée ; il se remplace en tapant, la croix l'efface d'un appui. La date et l'heure restent affichées sous le nom."],
    ["Supprimer une sauvegarde", "Corbeille, puis « Supprimer » dans les 8 secondes pour confirmer. Le fichier est effacé de cet appareil, sans retour possible."],
    ["Restaurer une sauvegarde", "Remet les réglages tels qu'ils étaient à cette date, puis redémarre le serveur. Avant, l'état actuel est sauvegardé (« avant restauration ») : pour annuler, restaurez celle-ci. Les réglages créés après la date choisie disparaissent."],
    ["Télécharger une sauvegarde", "Depuis un navigateur seulement (l'application Android ne télécharge pas de fichier) : le fichier .tgz se range dans les téléchargements, pour le garder ailleurs."],
    ["Réglages d'usine", "Efface les réglages de l'application (scènes, animations, pièces locales et rangements, plan, couleurs, accueil, thèmes, caméras, catégories et icônes choisies, raccourcis des pièces, simulateur) et les connexions aux hubs DIRIGERA et Home Assistant, avec les mots de passe des caméras. Gardés : le compte SmartThings et son interrupteur, les appareils autorisés et le mode du serveur, les pièces du hub. Avant, l'état actuel est sauvegardé (« avant réinitialisation ») : la restaurer dans Sauvegardes remet les réglages ; les connexions, jamais sauvegardées, sont à refaire (appairage du hub, mots de passe des caméras). Les réglages propres à chaque appareil (thème choisi, onglets, affichage) ne changent pas."],
    ["Journaux", "Les dernières lignes du journal du serveur (300 au plus), pour comprendre un problème ou me les copier. Adresses, liens, identifiants d'appareil, jetons, codes et positions y sont masqués avant l'affichage. « Copier » les met dans le presse-papiers. Journal détaillé : ajoute une ligne par demande reçue (chemin sans identifiant, réponse, durée) ; à laisser sur OFF hors diagnostic, le journal tourne plus vite (1 Mo, puis l'ancien est gardé une fois)."],
    ["Sources", "Les hubs que le serveur lit et commande. Couper un hub (interrupteur sur OFF) le met en pause : ni lu ni commandé, ses appareils disparaissent de l'application, sa connexion est gardée ; le remettre sur ON le reprend aussitôt. Cadence : nombre de commandes envoyées par seconde au plus, à baisser si le hub sature (lampes qui répondent en retard pendant une animation) ; jamais au-dessus de ce que le hub supporte. Délai de lecture : temps laissé à chaque hub pour répondre avant d'être signalé en panne (10 s d'office ; plus long pour un hub lent ou un Wi-Fi faible). Tout s'applique sans redémarrage ; les réglages d'usine remettent les valeurs d'office."],
    ["Démarrage", "Démarrer avec l'appareil : le serveur se lance seul quand la tablette (ou le smartphone) redémarre, sans ouvrir d'onglet. Il faut Termux:Boot, de F-Droid comme Termux, ouvert une fois après son installation ; c'est le même réglage que celui de l'application Android. Garder l'écran allumé : réglage propre à l'appareil qui affiche la page, tant que Domowa est au premier plan ; non pris en charge par l'application Android (régler alors la mise en veille dans les paramètres d'Android, Affichage)."],
    ["Autres réglages", "Raccourcis vers les fenêtres Mises à jour, Appareils autorisés, Simulateur et Compte SmartThings, aussi présentes dans Réglages."]
  ];
  let dm = null, dmErreur = "", dmOk = "";
  let jr = null, jrErreur = "", jrOk = "", so = null, soErreur = "", soOk = "";
  let root = null, body = null, aide = false, d = null, hubs = null, erreur = "", arme = false, armeT = 0, attente = null;
  let vue = "main", sv = null, svErreur = "", svOk = "", occupe = false; // vue Sauvegardes ; arme : true (redémarrage) ou nom de l'archive (restauration)

  let suiviT = 0, usineTexte = "";
  const MOT = "RÉINITIALISER", norme = (t) => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase(); // même règle que le serveur
  function fermer() { if (!root) return; clearInterval(suiviT); usineTexte = ""; clearTimeout(armeT); arme = false; document.body.removeChild(root); root = null; body = null; aide = false; erreur = ""; vue = "main"; svErreur = ""; svOk = ""; jr = null; jrErreur = ""; jrOk = ""; so = null; soErreur = ""; soOk = ""; dm = null; dmErreur = ""; dmOk = ""; }
  function armer(cle) { arme = cle; clearTimeout(armeT); armeT = setTimeout(() => { arme = false; rendre(); }, 8000); rendre(); }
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
    // État relu toutes les 15 s, vue principale seulement (jamais pendant une saisie)
    suiviT = setInterval(() => { if (root && vue === "main" && !aide && !attente) lire(); }, 15000);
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
    const b = bouton("hb-deco sv-redemarrer" + (arme === true ? " arme" : ""), arme === true ? "Confirmer le redémarrage" : "Redémarrer le serveur", () => {
      if (arme !== true) { armer(true); return; }
      clearTimeout(armeT); arme = false; redemarrer();
    });
    b.disabled = !possible;
    c.appendChild(b);
    c.appendChild(el("div", "hb-note sv-note", r && r.motif ? r.motif : "Les animations en cours s'arrêtent ; une sauvegarde des réglages est faite au passage."));
    if (erreur && d) c.appendChild(el("div", "hb-err", erreur));
    const rang = el("div", "sv-liens sv-rang");
    rang.appendChild(bouton("b-small sv-lien sv-ouvsauv", "Sauvegardes", () => { vue = "sauv"; arme = false; svErreur = ""; svOk = ""; rendre(); lireSauv(); }));
    rang.appendChild(bouton("b-small sv-lien sv-ouvusine", "Réglages d'usine", () => { vue = "usine"; arme = false; usineTexte = ""; svErreur = ""; rendre(); }));
    rang.appendChild(bouton("b-small sv-lien sv-ouvjourn", "Journaux", () => { vue = "journ"; arme = false; jrErreur = ""; jrOk = ""; rendre(); lireJourn(); }));
    rang.appendChild(bouton("b-small sv-lien sv-ouvsources", "Sources", () => { vue = "sources"; arme = false; soErreur = ""; soOk = ""; rendre(); lireSources(); }));
    rang.appendChild(bouton("b-small sv-lien sv-ouvdem", "Démarrage", () => { vue = "dem"; arme = false; dmErreur = ""; dmOk = ""; rendre(); lireDem(); }));
    c.appendChild(rang);
    c.appendChild(el("div", "hb-sec", "Autres réglages"));
    const g = el("div", "sv-liens");
    const lien = (texte, fn) => g.appendChild(bouton("b-small sv-lien", texte, () => { fermer(); fn(); }));
    if (APP.maj) lien("Mises à jour", () => APP.maj.ouvrir());
    if (APP.clients) lien("Appareils autorisés", () => APP.clients.ouvrir());
    if (APP.simulateur) lien("Simulateur", () => APP.simulateur.ouvrir());
    if (APP.stCompte) lien("Compte SmartThings", () => APP.stCompte.ouvrir());
    c.appendChild(g);
    return c;
  }

  // Redémarrage : la réponse part avant l'arrêt ; nouveau demarre_le = serveur revenu
  function redemarrer() {
    const avant = d && d.demarre_le;
    APP.api("POST", "/api/serveur/redemarrer", { confirm: true }, (err) => {
      if (err) { erreur = (err && err.message) || String(err); lire(); return; }
      attente = { quoi: "redemarrage", debut: Date.now(), avant: avant, perdu: false };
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
          if (attente.quoi === "restauration" || attente.quoi === "usine") { // réglages remis : page rechargée (accueil, thèmes, pièces relus), bandeau après le rechargement
            try { sessionStorage.setItem("svRestaure", attente.quoi); } catch (e) { /* stockage refusé : pas de bandeau */ }
            location.reload(); return;
          }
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
      const rest = attente.quoi === "restauration" || attente.quoi === "usine";
      body.appendChild(el("div", "hb-sec", attente.quoi === "usine" ? "Retour aux réglages d'usine" : rest ? "Restauration de la sauvegarde" : "Redémarrage du serveur"));
      body.appendChild(el("div", "hb-p sv-attente", attente.perdu ? APP.lieu("Le serveur ne répond pas. Le relancer sur sa machine (raccourci Maison, ou ./start.sh), puis recharger la page.") : rest ? "Le serveur s'arrête, remet les réglages, puis redémarre… La page se rechargera seule." : "Le serveur redémarre… La fenêtre se met à jour dès qu'il répond."));
      if (!attente.perdu) body.appendChild(el("div", "mj-barre"));
      return;
    }
    if (vue === "sauv") { rendreSauv(); return; }
    if (vue === "usine") { rendreUsine(); return; }
    if (vue === "journ") { rendreJourn(); return; }
    if (vue === "sources") { rendreSources(); return; }
    if (vue === "dem") { rendreDem(); return; }
    const duo = el("div", "sv-duo");
    duo.appendChild(colEtat()); duo.appendChild(colActions());
    body.appendChild(duo);
  }

  // Vue « Sauvegardes »
  function lireSauv() {
    APP.api("GET", "/api/serveur/sauvegardes", null, (err, r) => { if (!err && r && Array.isArray(r.sauvegardes)) { sv = r; svErreur = ""; } else svErreur = String(err || "Lecture impossible."); rendre(); });
  }
  function quand(iso) { const t = new Date(iso); return isNaN(t) ? "date inconnue" : t.toLocaleDateString("fr-FR") + " à " + t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); }
  // V2.4 étape sauvegardes-noms : nom de la sauvegarde manuelle (svNom ; null : nom par défaut du serveur, « Manuelle - N »), corbeille en deux appuis
  let svNom = null;
  const CORBEILLE = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 7h16"/><path d="M9 7V4h6v3"/><path d="M6 7l1 13h10l1-13"/><path d="M10 11v6M14 11v6"/></svg>';
  function sauvegarder() {
    occupe = true; svErreur = ""; svOk = ""; rendre();
    APP.api("POST", "/api/serveur/sauvegardes", { etiquette: svNom === null ? "" : svNom }, (err, r) => {
      occupe = false;
      if (err) svErreur = String(err); else { sv = r; svNom = null; svOk = "Sauvegarde faite."; }
      rendre();
    });
  }
  function supprimer(nom) {
    occupe = true; svErreur = ""; svOk = ""; rendre();
    APP.api("POST", "/api/serveur/sauvegardes/supprimer", { nom: nom, confirm: true }, (err, r) => {
      occupe = false;
      if (err) { svErreur = String(err); lireSauv(); return; }
      sv = r; svOk = "Sauvegarde supprimée."; rendre();
    });
  }
  function restaurer(nom) {
    occupe = true; svErreur = ""; svOk = ""; rendre();
    const avant = d && d.demarre_le;
    APP.api("POST", "/api/serveur/sauvegardes/restaurer", { nom: nom, confirm: true }, (err) => {
      occupe = false;
      if (err) { svErreur = String(err); lireSauv(); return; }
      attente = { quoi: "restauration", debut: Date.now(), avant: avant, perdu: false };
      rendre(); suivre();
    });
  }
  function rendreSauv() {
    body.appendChild(bouton("b-small hb-retour", "← Retour", () => { vue = "main"; arme = false; rendre(); }));
    body.appendChild(el("div", "hb-note sv-snote", APP.lieu("Réglages seulement, jamais les jetons ni les mots de passe. Les 10 dernières automatiques sont gardées sur cet appareil ; les manuelles, jusqu'à leur suppression.")));
    const tete = el("div", "sv-stete"), zone = el("div", "sv-nomz"), inp = el("input", "hb-in sv-nom"), x = el("button", "sv-efface", "×");
    const defaut = (sv && sv.etiquette_defaut) || "Manuelle";
    inp.id = "svNom"; inp.maxLength = 40; inp.autocomplete = "off"; inp.placeholder = defaut; inp.value = svNom === null ? defaut : svNom;
    inp.setAttribute("aria-label", "Nom de la sauvegarde");
    inp.oninput = () => { svNom = inp.value; };
    inp.onkeydown = (e) => { if (e.key === "Enter" && !occupe) sauvegarder(); };
    x.type = "button"; x.title = "Effacer le nom"; x.setAttribute("aria-label", "Effacer le nom");
    x.onclick = () => { svNom = ""; inp.value = ""; inp.focus(); };
    zone.appendChild(inp); zone.appendChild(x); tete.appendChild(zone);
    const go = bouton("b-main sv-sauver", occupe ? "Sauvegarde…" : "Sauvegarder maintenant", sauvegarder);
    go.disabled = occupe; tete.appendChild(go);
    body.appendChild(tete);
    if (svOk) body.appendChild(el("div", "hb-ok sv-msg", svOk));
    if (svErreur) body.appendChild(el("div", "hb-err sv-msg", svErreur));
    const der = sv && sv.derniere_restauration;
    if (der && !svOk && !svErreur) body.appendChild(el("div", (der.ok ? "hb-ok" : "hb-err") + " sv-msg", der.ok ? (der.quoi === "reinitialisation" ? "Derniers réglages d'usine remis" : "Dernière restauration réussie") + (der.le ? " (" + quand(der.le) + ")" : "") + "." : "Dernière restauration refusée : " + (der.motif || "motif inconnu") + " Rien n'a été changé."));
    if (!sv) { body.appendChild(el("div", "hb-p", svErreur ? "" : "Lecture…")); return; }
    const r = sv.redemarrage, possible = !!(r && r.possible);
    if (!possible && r && r.motif) body.appendChild(el("div", "hb-note", "Restauration impossible : " + r.motif));
    const apk = APP.apk && APP.apk.present;
    const l = el("div", "sv-liste");
    if (!sv.sauvegardes.length) l.appendChild(el("div", "hb-p sv-vide", "Aucune sauvegarde pour l'instant."));
    sv.sauvegardes.forEach((x) => {
      const li = el("div", "sv-sauv"), info = el("div", "sv-sinfo");
      info.appendChild(el("div", "sv-sdate", x.etiquette || "Sauvegarde"));
      info.appendChild(el("div", "sv-sdet", quand(x.le) + " · " + Math.max(1, Math.round(x.taille / 1024)) + " Ko"));
      li.appendChild(info);
      if (!apk) { const a = el("a", "b-small sv-telecharger", "Télécharger"); a.href = "/api/serveur/sauvegardes/" + encodeURIComponent(x.nom); a.setAttribute("download", "domowa-" + x.nom); li.appendChild(a); }
      const arm = arme === x.nom;
      const b = bouton("hb-deco sv-restaurer" + (arm ? " arme" : ""), arm ? "Confirmer" : "Restaurer", () => { if (!arm) { armer(x.nom); return; } clearTimeout(armeT); arme = false; restaurer(x.nom); });
      b.disabled = !possible || occupe;
      if (arm) b.setAttribute("aria-label", "Confirmer la restauration du " + quand(x.le));
      li.appendChild(b);
      const armS = arme === "suppr:" + x.nom, c = el("button", "hb-deco sv-suppr" + (armS ? " arme" : ""));
      if (armS) c.textContent = "Supprimer"; else c.innerHTML = CORBEILLE;
      c.title = armS ? "Confirmer la suppression" : "Supprimer";
      c.setAttribute("aria-label", (armS ? "Confirmer la suppression de " : "Supprimer ") + (x.etiquette || "la sauvegarde") + " du " + quand(x.le));
      c.onclick = () => { if (!armS) { armer("suppr:" + x.nom); return; } clearTimeout(armeT); arme = false; supprimer(x.nom); };
      c.disabled = occupe;
      li.appendChild(c);
      l.appendChild(li);
    });
    body.appendChild(l);
    if (apk && sv.sauvegardes.length) body.appendChild(el("div", "hb-note", "Télécharger : depuis un navigateur (l'application Android ne télécharge pas de fichier)."));
  }

  // Vue « Réglages d'usine » (V2.4 étape serveur-reinitialiser) : ce qui est effacé et gardé, texte à taper (RÉINITIALISER, accents et casse ignorés), bouton actif seulement
  // quand le texte est juste ; la saisie ne refait pas la vue (focus gardé)
  function reinitialiser() {
    occupe = true; svErreur = ""; rendre();
    const avant = d && d.demarre_le;
    APP.api("POST", "/api/serveur/reinitialiser", { confirm: true, texte: usineTexte }, (err) => {
      occupe = false;
      if (err) { svErreur = String(err); rendre(); return; }
      attente = { quoi: "usine", debut: Date.now(), avant: avant, perdu: false };
      rendre(); suivre();
    });
  }
  function rendreUsine() {
    body.appendChild(bouton("b-small hb-retour", "← Retour", () => { vue = "main"; rendre(); }));
    body.appendChild(el("div", "hb-sec", "Revenir aux réglages d'usine"));
    const g = el("div", "sv-usine");
    const b1 = el("div", "hb-bloc sv-ubloc"); b1.appendChild(el("div", "sv-utitre", "Effacé"));
    b1.appendChild(el("div", "hb-p sv-up", "Scènes, animations, pièces locales et rangements, plan, couleurs, accueil, thèmes, caméras, catégories et icônes choisies, raccourcis des pièces, simulateur. Connexions aux hubs DIRIGERA et Home Assistant, mots de passe des caméras."));
    const b2 = el("div", "hb-bloc sv-ubloc"); b2.appendChild(el("div", "sv-utitre", "Gardé"));
    b2.appendChild(el("div", "hb-p sv-up", "Compte SmartThings et son interrupteur, appareils autorisés et mode du serveur, pièces et appareils rangés dans le hub."));
    g.appendChild(b1); g.appendChild(b2); body.appendChild(g);
    body.appendChild(el("div", "hb-note", "Avant, l'état actuel est sauvegardé (« avant réinitialisation ») : la restaurer dans Sauvegardes remet les réglages, mais pas les connexions (jamais sauvegardées) : hubs à réappairer, mots de passe des caméras à retaper. Le serveur redémarre, puis la page se recharge."));
    const possible = !!(d && d.redemarrage && d.redemarrage.possible);
    if (!possible && d && d.redemarrage && d.redemarrage.motif) body.appendChild(el("div", "hb-note", "Réinitialisation impossible : " + d.redemarrage.motif));
    const lab = el("label", "hb-lab", "Pour confirmer, tapez " + MOT);
    const rang = el("div", "sv-urang"), inp = el("input", "hb-in sv-umot");
    inp.id = "svUsineMot"; lab.htmlFor = "svUsineMot";
    inp.autocomplete = "off"; inp.spellcheck = false; inp.setAttribute("autocapitalize", "characters"); inp.value = usineTexte;
    const go = bouton("hb-deco sv-reinitialiser", occupe ? "Réinitialisation…" : "Réinitialiser", reinitialiser);
    const maj = () => { go.disabled = occupe || !possible || norme(usineTexte) !== norme(MOT); };
    inp.oninput = () => { usineTexte = inp.value; maj(); };
    inp.onkeydown = (e) => { if (e.key === "Enter" && !go.disabled) reinitialiser(); };
    maj();
    rang.appendChild(inp); rang.appendChild(go);
    body.appendChild(lab); body.appendChild(rang);
    if (svErreur) body.appendChild(el("div", "hb-err sv-msg", svErreur));
  }

  // Vue « Journaux » (lignes masquées par le serveur, jamais retouchées ici)
  function lireJourn() {
    APP.api("GET", "/api/serveur/journaux", null, (err, r) => { if (!err && r && Array.isArray(r.lignes)) { jr = r; jrErreur = ""; } else jrErreur = String(err || "Lecture impossible."); rendre(); });
  }
  function copier(t) {
    const repli = () => {
      const z = el("textarea", "sv-copie"); z.value = t; document.body.appendChild(z); z.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(z); jrOk = ok ? "Journal copié." : ""; jrErreur = ok ? "" : "Copie impossible : sélectionnez le texte à la main."; rendre();
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(() => { jrOk = "Journal copié."; jrErreur = ""; rendre(); }, repli);
    else repli();
  }
  function rendreJourn() {
    body.appendChild(bouton("b-small hb-retour", "← Retour", () => { vue = "main"; rendre(); }));
    const tete = el("div", "sv-stete sv-jtete");
    const on = !!(jr && jr.niveau === "detaille");
    const nv = el("div", "sv-jniv"), txt = el("div", "sv-jtxt");
    txt.appendChild(el("div", "sv-jnom", "Journal détaillé"));
    txt.appendChild(el("div", "hb-note", on ? "ON : une ligne par demande reçue." : "OFF : événements seulement."));
    const b = el("button", "tl-inter sv-jinter" + (on ? " on" : ""), ""); // interrupteur commun (plan.css)
    b.innerHTML = '<span class="tl-bille"></span>';
    b.setAttribute("role", "switch"); b.setAttribute("aria-checked", on ? "true" : "false"); b.setAttribute("aria-label", "Journal détaillé : " + (on ? "ON" : "OFF"));
    b.disabled = !jr || occupe || jr.lisible === false;
    b.onclick = () => {
      occupe = true; rendre();
      APP.api("POST", "/api/serveur/journaux/niveau", { niveau: on ? "normal" : "detaille" }, (err, r) => {
        occupe = false;
        if (err) jrErreur = String(err); else { jr = r; jrErreur = ""; jrOk = on ? "Journal détaillé OFF." : "Journal détaillé ON."; }
        rendre();
      });
    };
    nv.appendChild(txt); nv.appendChild(b);
    tete.appendChild(nv);
    const act = el("div", "sv-jact");
    act.appendChild(bouton("b-small sv-jlire", "Actualiser", () => { jrOk = ""; lireJourn(); }));
    const cp = bouton("b-small sv-jcopier", "Copier", () => copier((jr ? jr.lignes : []).join("\n")));
    cp.disabled = !jr || !jr.lignes.length;
    act.appendChild(cp);
    tete.appendChild(act);
    body.appendChild(tete);
    if (jr && jr.lisible === false) body.appendChild(el("div", "hb-note", "Réglage du journal illisible (donnees/journal.json) : niveau normal, rien n'est réécrit."));
    if (jrErreur) body.appendChild(el("div", "hb-err sv-msg", jrErreur));
    else if (jrOk) body.appendChild(el("div", "hb-ok sv-msg", jrOk));
    const l = el("div", "sv-journal");
    l.setAttribute("tabindex", "0"); l.setAttribute("aria-label", "Journal du serveur");
    if (!jr) l.appendChild(el("div", "hb-p", jrErreur ? "" : "Lecture…"));
    else if (!jr.lignes.length) l.appendChild(el("div", "hb-p", "Journal vide."));
    else l.textContent = jr.lignes.join("\n");
    body.appendChild(l);
    body.appendChild(el("div", "hb-note", "Adresses, liens, identifiants, jetons, codes et positions sont masqués par le serveur."));
    l.scrollTop = l.scrollHeight;
  }

  // Vue « Sources » (vrais hubs seulement ; SmartThings et simulateur gardent leur fenêtre)
  function lireSources() {
    APP.api("GET", "/api/serveur/sources", null, (err, r) => { if (!err && r && Array.isArray(r.sources)) { so = r; soErreur = ""; } else soErreur = String(err || "Lecture impossible."); rendre(); });
  }
  function regler(corps, ok) {
    occupe = true; soOk = ""; rendre();
    APP.api("POST", "/api/serveur/sources", corps, (err, r) => {
      occupe = false;
      if (err) soErreur = String(err); else { so = r; soErreur = ""; soOk = ok; }
      rendre();
    });
  }
  function pas(cls, libelle, valeur, min, max, fn) {
    const r = el("div", "sv-pas " + cls);
    const m = bouton("b-small sv-moins", "−", () => fn(valeur - 1)), p = bouton("b-small sv-plus", "+", () => fn(valeur + 1));
    m.setAttribute("aria-label", libelle + " : moins"); p.setAttribute("aria-label", libelle + " : plus");
    m.disabled = occupe || valeur <= min; p.disabled = occupe || valeur >= max;
    r.appendChild(m); r.appendChild(el("span", "sv-pval", String(valeur))); r.appendChild(p);
    return r;
  }
  function rendreSources() {
    body.appendChild(bouton("b-small hb-retour", "← Retour", () => { vue = "main"; rendre(); }));
    body.appendChild(el("div", "hb-sec", "Sources"));
    if (!so) { body.appendChild(el("div", "hb-p", soErreur || "Lecture…")); return; }
    if (so.lisible === false) body.appendChild(el("div", "hb-note", "Réglage des sources illisible (donnees/sources.json) : valeurs d'office, rien n'est réécrit."));
    const l = el("div", "sv-sources");
    if (!so.sources.length) l.appendChild(el("div", "hb-p", "Aucun hub sur ce serveur."));
    so.sources.forEach((x) => {
      const on = !x.coupe, b = el("div", "hb-bloc sv-source");
      const t = el("div", "sv-stete sv-shaut"), txt = el("div", "sv-jtxt");
      txt.appendChild(el("div", "sv-jnom", x.nom));
      txt.appendChild(el("div", "hb-note", x.coupe ? "Coupé : ni lu ni commandé, connexion gardée." : x.configure ? "ON : lu et commandé." : "ON : aucun hub de ce type connecté."));
      const sw = el("button", "tl-inter sv-sinter" + (on ? " on" : ""), ""); // interrupteur commun (plan.css)
      sw.innerHTML = '<span class="tl-bille"></span>';
      sw.setAttribute("role", "switch"); sw.setAttribute("aria-checked", on ? "true" : "false"); sw.setAttribute("aria-label", x.nom + " : " + (on ? "ON" : "OFF"));
      sw.disabled = occupe || so.lisible === false;
      sw.onclick = () => regler({ id: x.id, coupe: on }, x.nom + (on ? " coupé." : " rétabli."));
      t.appendChild(txt); t.appendChild(sw); b.appendChild(t);
      const c = el("div", "sv-cad");
      c.appendChild(el("div", "sv-clib", "Cadence : commandes par seconde (" + x.cadence_max + " au plus)"));
      const pc = pas("sv-pcad", "Cadence de " + x.nom, x.cadence, x.cadence_min, x.cadence_max, (v) => regler({ id: x.id, cadence: v }, "Cadence : " + v + " par seconde."));
      if (so.lisible === false) pc.querySelectorAll("button").forEach((y) => { y.disabled = true; });
      c.appendChild(pc); b.appendChild(c);
      l.appendChild(b);
    });
    const dl = el("div", "hb-bloc sv-source sv-cad");
    dl.appendChild(el("div", "sv-clib", "Délai de lecture de chaque hub, en secondes (" + so.delai_defaut + " d'office)"));
    const pd = pas("sv-pdelai", "Délai de lecture", so.delai, so.delai_min, so.delai_max, (v) => regler({ delai: v }, "Délai de lecture : " + v + " s."));
    if (so.lisible === false) pd.querySelectorAll("button").forEach((y) => { y.disabled = true; });
    dl.appendChild(pd);
    l.appendChild(dl);
    body.appendChild(l);
    if (soErreur) body.appendChild(el("div", "hb-err sv-msg", soErreur));
    else if (soOk) body.appendChild(el("div", "hb-ok sv-msg", soOk));
    body.appendChild(el("div", "hb-note", "Appliqué sans redémarrage. Compte SmartThings et Simulateur ont leur propre interrupteur (Autres réglages)."));
  }

  // Écran gardé allumé (réglage de cet appareil) : verrou repris à chaque retour au premier plan (le navigateur le rend quand la page est cachée)
  const ECRAN = "domowaEcran", wl = !!(navigator.wakeLock && navigator.wakeLock.request);
  let verrou = null;
  const ecranVoulu = () => { try { return localStorage.getItem(ECRAN) === "1"; } catch (e) { return false; } };
  function garderEcran() {
    if (!wl || !ecranVoulu() || verrou || document.visibilityState !== "visible") return;
    navigator.wakeLock.request("screen").then((v) => { verrou = v; v.addEventListener("release", () => { verrou = null; }); }, () => { verrou = null; });
  }
  function lacherEcran() { if (verrou) { const v = verrou; verrou = null; v.release().catch(() => {}); } }
  document.addEventListener("visibilitychange", garderEcran);
  garderEcran();

  // Vue « Démarrage »
  function lireDem() {
    APP.api("GET", "/api/serveur/demarrage", null, (err, r) => { if (!err && r && typeof r.termux === "boolean") { dm = r; dmErreur = ""; } else dmErreur = String(err || "Lecture impossible."); rendre(); });
  }
  function inter(cls, on, nom, dis, fn) {
    const b = el("button", "tl-inter " + cls + (on ? " on" : ""), ""); // interrupteur commun (plan.css)
    b.innerHTML = '<span class="tl-bille"></span>';
    b.setAttribute("role", "switch"); b.setAttribute("aria-checked", on ? "true" : "false"); b.setAttribute("aria-label", nom + " : " + (on ? "ON" : "OFF"));
    b.disabled = dis; b.onclick = fn;
    return b;
  }
  function blocInter(titre, note, b) {
    const k = el("div", "hb-bloc sv-source"), t = el("div", "sv-stete sv-shaut"), x = el("div", "sv-jtxt");
    x.appendChild(el("div", "sv-jnom", titre)); x.appendChild(el("div", "hb-note", note));
    t.appendChild(x); t.appendChild(b); k.appendChild(t);
    return k;
  }
  function rendreDem() {
    body.appendChild(bouton("b-small hb-retour", "← Retour", () => { vue = "main"; rendre(); }));
    body.appendChild(el("div", "hb-sec", "Démarrage"));
    const l = el("div", "sv-sources");
    const on = !!(dm && dm.actif);
    l.appendChild(blocInter(APP.lieu("Démarrer avec cet appareil"), !dm ? (dmErreur ? "" : "Lecture…") : dm.motif ? APP.lieu(dm.motif) : on ? "ON : le serveur se lance au démarrage (Termux:Boot, de F-Droid, ouvert une fois)." : "OFF : à lancer soi-même après un redémarrage (raccourci Maison).",
      inter("sv-dinter", on, "Démarrer avec l'appareil", !dm || !!dm.motif || occupe, () => {
        occupe = true; dmOk = ""; rendre();
        APP.api("POST", "/api/serveur/demarrage", { actif: !on }, (err, r) => {
          occupe = false;
          if (err) dmErreur = String(err); else { dm = r; dmErreur = ""; dmOk = on ? "Démarrage automatique OFF." : "Démarrage automatique ON."; }
          rendre();
        });
      })));
    const ec = ecranVoulu() && wl;
    l.appendChild(blocInter("Garder l'écran de cet appareil allumé", !wl ? "Non pris en charge ici (application Android) : régler la mise en veille dans les paramètres d'Android, Affichage." : ec ? "ON : l'écran reste allumé tant que Domowa est au premier plan." : "OFF : l'écran se met en veille comme d'habitude.",
      inter("sv-einter", ec, "Garder l'écran allumé", !wl, () => {
        try { localStorage.setItem(ECRAN, ec ? "0" : "1"); } catch (e) { /* stockage refusé */ }
        if (ec) lacherEcran(); else garderEcran();
        dmOk = ec ? "Écran : veille normale." : "Écran gardé allumé."; dmErreur = ""; rendre();
      })));
    body.appendChild(l);
    if (dmErreur) body.appendChild(el("div", "hb-err sv-msg", dmErreur));
    else if (dmOk) body.appendChild(el("div", "hb-ok sv-msg", dmOk));
  }

  // Après une restauration ou les réglages d'usine : page rechargée, bandeau
  try { const q = sessionStorage.getItem("svRestaure"); if (q) { sessionStorage.removeItem("svRestaure"); setTimeout(() => APP.banner(q === "usine" ? "Réglages d'usine remis." : "Sauvegarde restaurée.", "ok"), 0); } } catch (e) { /* stockage refusé */ }

  APP.serveur = { ouvrir: ouvrir };
})();
// FIN
