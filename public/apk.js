// @zone apk | Lien avec l'application Android (V1.9) : sans effet hors de l'APK (APP.apk.present faux, aucun écouteur). Dans l'APK (User-Agent « Domowa-APK/ », APP_VERSION.apk de version.js) : reçoit le canal du pont (message « domowa-pont » portant un MessagePort, envoyé par l'application après chaque chargement ; le dernier reçu est adopté, comme dans l'assistant) et expose APP.apk {present, geo, mail (V2.3 révision 8 (apk-mail) : « mail » dans le User-Agent, liens mailto: vers l'adresse de support), reglages(), retour(peut), video(etat)} (geo, V2.2 apk-geo : l'APK ouvre les liens geo:, « (geo) » dans le User-Agent). Requêtes {id, op, args} sur la liste fermée de l'application (reglages {version, theme} : ouvrir les réglages de l'application, avec la version du serveur lue dans GET /api/clients (serveur.version ; 1,5 s au plus, sinon null) et, V2.3 étape theme-apk, la palette du thème affiché (null pour le Sombre d'origine) ; retour {peut} : la page sait traiter le bouton Retour ; video {joue, l, h} (étape apk-pip) : une caméra est en direct, dimensions de son image, envoyé quand cela change, de nouveau sur un canal neuf) ; une requête sans canal attend le canal, le dernier état de retour seul est gardé. Messages reçus de l'application : {evt: "bandeau"} (après le chemin A), texte fixe écrit ici ; {evt: "pip", actif} (étape apk-pip : image dans l'image, booléen strict -> APP.camPip) ; V2.3 révision 3 (maj-unique) : APP.apk.maj {capable (« maj » annoncé dans le User-Agent), version (version installée, d'après le User-Agent), rang et rangDe(v) (V2.5 révision 7 : rang comparable d'une version vX.Y-N, 0 sinon), etat() (rang compris), verifier(demandee), telecharger(), surEtat(fn)} : requêtes majApk {demandee} et telechargerApk, réponse par {evt: "majApk", etat, etiquette, le, verifiee, installee} (champs revérifiés, noms de version écrits ici). Étape barre-etat : APP.apk.barre {capable (« barre » dans le User-Agent), affichee(), regler(on)} : réglage de cet appareil (localStorage « barre-etat » : « non » ; absent = affichée), requête barreEtat {affichee, clair} (clair : fond du thème, icônes foncées) ; réponse {evt: "barreEtat", haut} -> variable --barre-etat (px). Aucune adresse, aucun secret.
(function () {
  "use strict";
  const present = !!(window.APP_VERSION && window.APP_VERSION.apk);
  // V2.2 apk-geo : l'APK qui ouvre les liens geo: (application de cartes) l'annonce par « (geo) » après sa version dans le User-Agent ; un ancien APK, non
  const geo = present && /Domowa-APK\/\S+ \([^)]*\bgeo\b[^)]*\)/.test(navigator.userAgent || "");
  // V2.3 révision 3 (maj-unique) : « maj », l'APK se met à jour depuis la fenêtre « Mises à jour » (un ancien APK : depuis ses réglages seulement)
  const capable = present && /Domowa-APK\/\S+ \([^)]*\bmaj\b[^)]*\)/.test(navigator.userAgent || "");
  // V2.3 révision 8 (apk-mail) : « mail », l'APK ouvre l'application mail pour un lien mailto: vers l'adresse de support (fenêtre « Signaler un problème ») ; un ancien APK, non
  const mail = present && /Domowa-APK\/\S+ \([^)]*\bmail\b[^)]*\)/.test(navigator.userAgent || "");
  // Étape apk-position : « pos », l'APK transmet la position de l'appareil (permission demandée à Android au premier appui) ; un ancien APK la refuse toujours
  const pos = present && /Domowa-APK\/\S+ \([^)]*\bpos\b[^)]*\)/.test(navigator.userAgent || "");
  // Étape barre-etat : « barre », l'APK montre la barre d'état d'Android en portrait
  const barreOk = present && /Domowa-APK\/\S+ \([^)]*\bbarre\b[^)]*\)/.test(navigator.userAgent || "");
  // Étape notifications : « notif », l'APK reçoit les alertes en arrière-plan (fenêtre « Notifications », notifications.js)
  const notifOk = present && /Domowa-APK\/\S+ \([^)]*\bnotif\b[^)]*\)/.test(navigator.userAgent || "");
  const notifAuto = notifOk && /Domowa-APK\/\S+ \([^)]*\bauto\b[^)]*\)/.test(navigator.userAgent || ""); // étape notif-auto : « auto », l'APK montre aussi les notifications des automatisations
  const changerOk = present && /Domowa-APK\/\S+ \([^)]*\bchanger\b[^)]*\)/.test(navigator.userAgent || ""); // étape changer-serveur : « changer », l'APK ouvre « Changer de serveur » ou la recherche à la demande de la page
  // Nom d'une étiquette vX.Y-N (« 2.3 », « 2.3 révision 2 »), comme Version.nom de l'APK ; version du User-Agent : « 2.3-2 » (nomApk) ou un nom d'essai
  const ETIQ = /^v([0-9]{1,2})\.([0-9]{1,2})-([0-9]{1,2})$/;
  // Noms affichés comme ceux du serveur (« V2.3 », « V2.3 révision 2 »)
  const nomEtiquette = (e) => { const m = ETIQ.exec(e || ""); return m ? "V" + m[1] + "." + m[2] + (Number(m[3]) > 1 ? " révision " + Number(m[3]) : "") : null; };
  // V2.5 révision 7 (apk-obsolete) : rang comparable d'une version (10000 x majeur + 100 x mineur + révision, comme le versionCode de l'APK) ; « vX.Y-N » ou « X.Y-N », sinon 0 (version d'essai : jamais comparée)
  const rang = (v) => { const m = /^v?([0-9]{1,2})\.([0-9]{1,2})-([0-9]{1,2})$/.exec(v || ""); return m ? 10000 * Number(m[1]) + 100 * Number(m[2]) + Number(m[3]) : 0; };
  const rangUA = (() => { const m = /Domowa-APK\/(\S+)/.exec(navigator.userAgent || ""); return m ? rang(m[1]) : 0; })();
  const versionUA = (() => {
    const m = /Domowa-APK\/(\S+)/.exec(navigator.userAgent || ""), v = m ? m[1] : "";
    const r = /^([0-9]{1,2})\.([0-9]{1,2})(?:-([0-9]{1,2}))?$/.exec(v);
    if (r) return "V" + r[1] + "." + r[2] + (r[3] && Number(r[3]) > 1 ? " révision " + Number(r[3]) : "");
    return /^[0-9][0-9A-Za-z.-]{0,24}$/.test(v) ? v : null;
  })();
  const majVide = { present: false, capable: false, version: null, rang: 0, rangDe: rang, etat() { return null; }, verifier() {}, telecharger() {}, surEtat() {} };
  if (!present) { APP.apk = { present: false, geo: false, mail: false, pos: false, maj: majVide, barre: { capable: false, affichee() { return false; }, regler() {} }, notif: { capable: false, etat: () => null, demander() {}, surEtat() {} }, reglages() {}, changer() {}, retour() {}, video() {} }; return; }
  let majEtat = null, majAttente = false, majT = null; const majFns = [];
  const ETATS = ["a_jour", "disponible", "aucune", "injoignable"];
  function majRecu(r) {
    const et = typeof r.etiquette === "string" && ETIQ.test(r.etiquette) ? r.etiquette : null;
    const etat = ETATS.indexOf(r.etat) >= 0 ? r.etat : null;
    majEtat = {
      etat: (etat === "a_jour" || etat === "disponible") && !et ? null : etat,
      disponible: etat === "disponible" && et ? nomEtiquette(et) : null,
      le: Number.isFinite(r.le) && r.le > 0 ? r.le : null,
      verifiee: r.verifiee === true,
      installee: (typeof r.installee === "string" && nomEtiquette(r.installee)) || versionUA,
      rang: (typeof r.installee === "string" && rang(r.installee)) || rangUA // V2.5 révision 7 : version installée, comparable à celle du serveur
    };
    majAttente = false; clearTimeout(majT);
    majFns.forEach((f) => { try { f(majEtat); } catch (x) { console.error(x); } });
  }
  // Étape notifications : état des notifications de cet appareil, tel que l'application le tient (null avant sa première réponse) ; valeurs hors forme : ignorées
  let notifEtat = null; const notifFns = [];
  const LIENS = ["arret", "connexion", "relie", "perdu", "refuse", "ancien"];
  function notifRecu(r) {
    notifEtat = { actif: r.actif === true, permise: r.permise === true, urgentCoupe: r.urgentCoupe === true, batterie: r.batterie === true,
      serveur: r.serveur !== false, // étape ecoute-verrouille : false = serveur sur cet appareil, Termux soumis à l'économie de batterie (application plus ancienne : inconnu, rien signalé)
      lien: LIENS.indexOf(r.lien) >= 0 ? r.lien : "arret", coupes: Array.isArray(r.coupes) ? r.coupes.filter((x) => typeof x === "string") : [] };
    notifFns.forEach((f) => { try { f(notifEtat); } catch (x) { console.error(x); } });
  }
  const notif = {
    capable: notifOk,
    auto: notifAuto,
    etat: () => notifEtat,
    // quoi : etat | actif {on} | type {type, on} | essai | android (réglages d'Android) | batterie (exclusion de l'économie de batterie) | termux (réglages d'Android de Termux)
    demander(quoi, args) { if (notifOk) envoyer("notif", Object.assign({ quoi }, args || {})); },
    surEtat(fn) { if (typeof fn === "function") notifFns.push(fn); }
  };
  let port = null, n = 0, attente = [], dernier = null, video = null; // video : dernier état annoncé ({joue, l, h}) ; null tant qu'aucune caméra n'a joué
  function envoyer(op, args) {
    const m = JSON.stringify({ id: "w" + (++n), op, args: args || {} });
    if (port) { try { port.postMessage(m); return; } catch (e) { port = null; } }
    attente.push(m); if (attente.length > 10) attente.shift();
  }
  // Étape barre-etat : réglage de cet appareil, affichée par défaut ; fond clair d'après theme-color (tenu par version.js, aperçu de l'éditeur de thèmes compris)
  let barreOn = true, barreClair = null;
  try { barreOn = window.localStorage.getItem("barre-etat") !== "non"; } catch (e) { /* sans stockage : affichée */ }
  const metaFond = document.querySelector('meta[name="theme-color"]');
  function fondClair() {
    const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec((metaFond && metaFond.content) || "");
    return !!m && 0.299 * parseInt(m[1], 16) + 0.587 * parseInt(m[2], 16) + 0.114 * parseInt(m[3], 16) > 140;
  }
  function annoncerBarre() { barreClair = fondClair(); envoyer("barreEtat", { affichee: barreOn, clair: barreClair }); }
  if (barreOk && metaFond) new MutationObserver(() => { if (port && fondClair() !== barreClair) annoncerBarre(); }).observe(metaFond, { attributes: true, attributeFilter: ["content"] });
  const barre = {
    capable: barreOk,
    affichee: () => barreOn,
    regler(on) {
      if (!barreOk) return;
      barreOn = on === true;
      try { if (barreOn) window.localStorage.removeItem("barre-etat"); else window.localStorage.setItem("barre-etat", "non"); } catch (e) { /* gardé jusqu'au prochain chargement */ }
      if (port) annoncerBarre(); // sans canal : annoncé à son arrivée
    }
  };
  window.addEventListener("message", function (e) {
    if (e.data !== "domowa-pont" || !e.ports || !e.ports[0]) return;
    port = e.ports[0];
    port.onmessage = function (m) {
      // Seul message attendu : {evt: "bandeau"}, une fois après le chemin A ; le texte est écrit ici, jamais repris du message
      let r = null;
      try { r = JSON.parse(m.data); } catch (x) { return; }
      if (r && r.evt === "bandeau") APP.banner("Réglages de l'application : onglet Plus › Réglages › À propos", "ok"); // V2.3 étape onglets-tablette : onglet Plus dans les deux versions
      else if (r && r.evt === "pip" && APP.camPip) APP.camPip(r.actif === true); // image dans l'image : rien d'autre n'est repris du message
      else if (r && r.evt === "barreEtat" && barreOk) { // étape barre-etat : hauteur en px, 0 quand la barre est masquée (paysage, réglage OFF)
        if (Number.isInteger(r.haut) && r.haut >= 0 && r.haut <= 120) document.documentElement.style.setProperty("--barre-etat", r.haut + "px");
      }
      else if (r && r.evt === "notif" && notifOk) notifRecu(r);
      else if (r && r.evt === "ouvrir" && r.ecran === "maj" && APP.maj) APP.maj.ouvrir(); // appui sur la notification « Mise à jour disponible »
      else if (r && r.evt === "majApk" && capable) majRecu(r); // V2.3 révision 3 (maj-unique) : état de la mise à jour de l'APK
    };
    const L = attente.splice(0);
    L.forEach((m) => { try { port.postMessage(m); } catch (x) { /* canal fermé : le prochain le remplacera */ } });
    if (dernier !== null) envoyer("retour", { peut: dernier }); // nouveau canal (page rechargée) : l'application reprend l'état courant
    if (video !== null) envoyer("video", video);
    if (barreOk) annoncerBarre();
  });
  // V2.3 étape theme-apk : palette du thème affiché, pour que les réglages de l'application le suivent : « schéma:fond,carte,texte,attenue,accent,succes,alerte,danger »
  // (couleurs résolues de la page, Logique Theme de l'APK) ; null pour le Sombre d'origine (l'application garde ses couleurs)
  function theme() {
    const T = window.APP_THEME, th = (window.APP_THEMES || []).find((x) => T && x.id === T.id);
    if (!th || !APP.themes || (th.verrou && !th.modifie)) return null;
    const p = APP.themes.palette(), c = ["fond", "carte", "texte", "attenue", "accent", "succes", "alerte", "danger"].map((k) => String(p[k] || "").slice(1));
    return c.every((x) => /^[0-9a-f]{6}$/.test(x)) ? (th.schema === "light" ? "light" : "dark") + ":" + c.join(",") : null;
  }
  const notifier = () => majFns.forEach((f) => { try { f(majEtat); } catch (x) { console.error(x); } });
  const maj = {
    present: true, capable, version: versionUA, rang: rangUA, rangDe: rang,
    etat: () => (majAttente ? Object.assign({}, majEtat || {}, { attente: true }) : majEtat),
    // demandee : bouton « Vérifier maintenant » (une par 30 s côté application) ; sinon une par 24 h au plus, dernier résultat en dessous ; 40 s sans réponse : fin de l'attente
    verifier(demandee) {
      if (!capable) return;
      // « Vérification… » seulement pour une vérification demandée (l'automatique rend d'ordinaire le dernier résultat aussitôt)
      if (demandee === true || !majEtat) { majAttente = true; clearTimeout(majT); majT = setTimeout(() => { majAttente = false; notifier(); }, 40000); }
      envoyer("majApk", { demandee: demandee === true }); notifier();
    },
    telecharger() { if (capable) envoyer("telechargerApk", {}); },
    surEtat(fn) { if (typeof fn === "function") majFns.push(fn); }
  };
  APP.apk = {
    present: true,
    geo,
    mail,
    pos,
    maj,
    barre,
    notif,
    reglages() {
      // Version du serveur pour les réglages de l'application (1,5 s au plus : sinon sans version)
      let fait = false;
      const fin = (v) => { if (fait) return; fait = true; envoyer("reglages", { version: typeof v === "string" ? v : null, theme: theme() }); };
      setTimeout(() => fin(null), 1500);
      // GET /api/clients et non /api/status, qui répond 409 tant qu'aucun hub n'est configuré (serveur neuf)
      APP.api("GET", "/api/clients", null, (err, d) => fin(!err && d && d.serveur ? d.serveur.version : null));
    },
    // Étape changer-serveur : écran « Changer de serveur » de l'application, ou la recherche sur le Wi-Fi d'emblée (recherche === true : serveur perdu) ; rien n'est oublié ; ancien APK : « À propos », qui porte « Changer de serveur »
    changer(recherche) { if (changerOk) envoyer("changer", { recherche: recherche === true, theme: theme() }); else APP.apk.reglages(); },
    retour(peut) { peut = !!peut; if (peut === dernier) return; dernier = peut; envoyer("retour", { peut }); },
    video(e) {
      const v = { joue: !!(e && e.joue), l: null, h: null };
      if (v.joue && Number.isInteger(e.l) && Number.isInteger(e.h) && e.l > 0 && e.h > 0) { v.l = e.l; v.h = e.h; }
      if (video === null ? !v.joue : JSON.stringify(v) === JSON.stringify(video)) return;
      video = v; envoyer("video", v);
    }
  };
})();
// FIN
