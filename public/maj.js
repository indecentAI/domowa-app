// @zone distribution | Fenêtre « Mises à jour » (V1.8, préfixe mj-, cadre hb- de hubs.css ; V2.3 révision 3 (maj-unique) : serveur et application côte à côte). Serveur : version installée, version disponible et nouveautés (GET /api/maj), « Mettre à jour » et « Revenir à … » en deux appuis (Admin), attente du redémarrage du serveur puis rechargement de la page. Application : APK (APP.apk.maj : version installée, disponible, « Télécharger »), ancien APK (vers ses réglages) ou navigateur (servie par le serveur). « Vérifier maintenant » pour les deux. V2.5 révision 7 (apk-obsolete) : bandeau « Application Android obsolète » au démarrage de l'APK. Point vert sur l'onglet « Plus » quand l'un a une version disponible. APP.maj {ouvrir, etat, dispo}.
(function () {
  "use strict";
  const el = APP.el, $ = APP.$;
  // Aide « ? » et « Que faire ? » : rubriques du guide (étape guide-socle, guide-textes.js, fenêtre « maj »)
  let d = null, root = null, body = null, vue = "main", erreur = "", occupe = false, arme = "", armeT = null, attente = null, relectures = 0;

  const heure = (iso) => { const t = new Date(iso); return isNaN(t) ? "" : t.toLocaleDateString("fr-FR") + " " + t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
  const dispo = () => !!(d && d.etat === "disponible" && d.disponible);
  const APK_ESSAI = /Domowa-APK\/\S*-essai/.test(navigator.userAgent || ""); // étape essais-serveur : application « Domowa essai » (versionNameSuffix -essai)
  // V2.3 révision 3 (maj-unique) : application Android (apk.js est chargé après ce fichier : lu à l'usage)
  const M = () => (APP.apk && APP.apk.maj && APP.apk.maj.present ? APP.apk.maj : null);
  let abonne = false;
  function abonner() { const A = M(); if (A && !abonne) { abonne = true; A.surEtat(() => { point(); rendre(); }); } return A; }
  const appDispo = () => { const A = M(); return !!(A && A.capable && A.etat() && A.etat().disponible); };
  const unDispo = () => (dispo() && APP.admin()) || appDispo(); // serveur : appareil Admin seulement ; application : tout rôle
  function point() {
    const o = unDispo();
    const b = $("ongletPlus"), m = $("majBtn");
    if (b) b.classList.toggle("mj-point", o); // V2.3 étape droits : serveur pour un appareil Admin seulement ; étape onglets-tablette : sur l'onglet « Plus » (tel.js), les deux versions ; V2.3 révision 3 : ou application
    if (m) m.classList.toggle("mj-dispo", o);
    document.documentElement.classList.toggle("mj-a-jour", !o);
  }
  function lire(cb) {
    APP.api("GET", "/api/maj", null, (err, r) => {
      if (!err && r) { d = r; point(); if (r.verification && relectures < 5) { relectures++; setTimeout(() => lire(), 6000); } if (root && !attente && ha() && r.etat === "en_cours") attendre("appliquer", r.dernier ? r.dernier.le : ""); }
      if (cb) cb(err);
      rendre();
    });
  }
  function desarmer() { arme = ""; clearTimeout(armeT); }
  function fermer() { if (!root) return; desarmer(); root.remove(); root = null; body = null; vue = "main"; erreur = ""; }
  function ouvrir() {
    if (root) return;
    ({ root, body } = APP.cadre({ id: "mjFenetre", ecran: { nom: "Réglages", vue: "reglages" }, titre: "Mises à jour", panneau: "mj-panel", corps: "mj-body", fermer, aide: () => { vue = vue === "aide" ? "main" : "aide"; rendre(); } })); // étape fenetres-cadre : cadre unique (APP.cadre de fenetres.js)
    rendre(); relectures = 0; lire();
    const A = abonner(); if (A) A.verifier(false); // au plus une lecture par 24 h (application), sinon le dernier résultat
  }
  function ligne(lib, val, cls) { const l = el("div", "hb-ligne"); l.appendChild(el("span", "hb-lib", lib)); l.appendChild(el("span", "hb-val" + (cls ? " " + cls : ""), val)); return l; }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; b.disabled = occupe; return b; }
  function deuxAppuis(cle, cls, texte, confirmer, fn) {
    return bouton(cls + (arme === cle ? " mj-arme" : ""), arme === cle ? confirmer : texte, () => {
      if (arme !== cle) { arme = cle; clearTimeout(armeT); armeT = setTimeout(() => { arme = ""; rendre(); }, 8000); rendre(); return; }
      desarmer(); fn();
    });
  }
  // V1.9 révision 2 : chaque échec affiché a sa rubrique d'aide (« Que faire ? » : rubrique du guide, étape guide-socle) ; messages du serveur : modules/maj.mjs (motifs, refus, dernier résultat)
  const RUBRIQUES = [
    [/Dépôt injoignable/, "maj-depot"],
    [/[Ss]ignature/, "maj-signature"],
    [/modifiés à la main/, "maj-modifies"],
    [/ne prolonge pas/, "maj-suite"],
    [/Home Assistant|pas un clone|ne se met pas à jour depuis l'application/, "maj-ailleurs"],
    [/déjà en cours|appairage de hub|opération sur les pièces/, "maj-occupe"],
    [/plus celle affichée|Aucune version disponible/, "maj-change"],
    [/n'a pas passé le contrôle|Aucune version précédente/, "maj"],
    [/a échoué|Lancement impossible|Confirmation requise/, "maj-echec"],
    [/Versions d'essai|Choix requis \(actif\)|maj.sh a refusé/, "maj-essai"], // étape essais-serveur
  ];
  function rubrique(texte) { const r = RUBRIQUES.find((x) => x[0].test(texte || "")); return r ? r[1] : ""; }
  function echec(box, texte, cls) {
    const e = el("div", (cls || "hb-err") + " mj-echec"); e.appendChild(el("span", "mj-echtxt", texte));
    const r = rubrique(texte);
    if (r) { const b = el("button", "b-small mj-quefaire", "Que faire ?"); b.onclick = () => APP.guide.ouvrir(r); e.appendChild(b); }
    box.appendChild(e);
  }
  function resultat(box) {
    const r = d && d.dernier;
    if (!r) return;
    if (r.resultat === "ok") box.appendChild(el("div", "hb-ok", "Dernière opération réussie" + (r.vers ? " : " + r.vers : "") + (r.le ? " (" + heure(r.le) + ")" : "") + "."));
    else if (r.resultat === "retour_auto") {
      // V2.3 : l'étape en échec (maj.sh), sinon le contrôle comme avant
      const quoi = r.etape === "mise_en_place" ? "n'a pas pu être mise en place" : r.etape === "dependances" ? "n'a pas pu installer ses dépendances" : "n'a pas passé le contrôle";
      echec(box, "La version " + (r.vers || "proposée") + " " + quoi + " : la version " + (r.de || "précédente") + " a été remise automatiquement. Rien n'est perdu.");
    }
    else echec(box, r.message || "La dernière mise à jour a échoué. Rien n'a été changé.");
  }
  function rendre() {
    if (!root) return;
    body.innerHTML = "";
    if (vue === "aide") { APP.guide.aide(body, "maj", () => { vue = "main"; rendre(); }); return; }
    if (attente) {
      body.appendChild(el("div", "hb-sec", attente.quoi === "retour" ? "Retour à la version précédente" : "Mise à jour en cours"));
      body.appendChild(el("div", "hb-p mj-attente", attente.perdu ? (APP.distant ? "Le serveur ne répond pas. Le relancer sur sa machine, puis recharger la page." : "Le serveur ne répond pas. Le relancer (raccourci Maison, ou ./start.sh), puis recharger la page.") : ha() ? "Home Assistant sauvegarde Domowa, puis prépare la nouvelle version : quelques minutes. Domowa reste utilisable, puis la page se recharge seule." : "Le serveur redémarre… La page se rechargera seule (moins d'une minute)."));
      if (!attente.perdu) body.appendChild(el("div", "mj-barre"));
      return;
    }
    const A = M(), duo = el("div", "mj-duo");
    duo.appendChild(colServeur()); duo.appendChild(colApp());
    body.appendChild(duo);
    const pied = el("div", "mj-pied");
    const v = bouton("b-small hb-large", occupe || (A && A.etat() && A.etat().attente) ? "Vérification…" : "Vérifier maintenant", verifier);
    if (!peutVerifierServeur() && !(A && A.capable)) v.disabled = true;
    pied.appendChild(v);
    body.appendChild(pied);
  }
  const peutVerifierServeur = () => !!(d && d.ici && APP.admin()); // ici : le serveur se met à jour depuis Domowa (dépôt public, ou Home Assistant : étape maj-ha)
  function colonne(titre) { const c = el("div", "mj-col"); c.appendChild(el("div", "hb-sec mj-titre", titre)); return c; }
  function colServeur() {
    const col = colonne("Serveur");
    if (!d) { col.appendChild(el("div", "hb-note", erreur || "Lecture…")); return col; }
    const c = el("div", "hb-bloc");
    c.appendChild(ligne("Version installée", d.installee ? d.installee.nom : "?"));
    if (d.ici) {
      c.appendChild(ligne("Version disponible", dispo() ? d.disponible.nom : (d.etat === "a_jour" ? "Aucune : à jour" : (d.verification ? "Vérification…" : "Inconnue")), dispo() ? "ok" : ""));
      if (d.verifie_le) c.appendChild(ligne("Dernière vérification", heure(d.verifie_le)));
    }
    col.appendChild(c);
    if (d.motif) echec(col, d.motif, d.etat === "disponible" || !d.ici ? "hb-note" : "hb-note mj-motif");
    if (erreur) echec(col, erreur);
    resultat(col);
    if (!d.ici) return col;
    if (!APP.admin()) { if (dispo()) col.appendChild(el("div", "hb-note", "Mise à jour du serveur : depuis un appareil Admin.")); return col; }
    if (dispo() && d.disponible.notes && d.disponible.notes.length) {
      col.appendChild(el("div", "hb-sec", "Nouveautés"));
      const n = el("div", "mj-notes");
      d.disponible.notes.forEach((t, i) => n.appendChild(el("div", i === 0 ? "mj-note mj-tete" : "mj-note", t)));
      col.appendChild(n);
    }
    const act = el("div", "mj-actions");
    if (dispo() && !d.motif) act.appendChild(deuxAppuis("maj", "b-main hb-large", "Mettre à jour", "Confirmer la mise à jour vers " + d.disponible.nom, () => envoyer("appliquer", { confirm: true, cle: d.disponible.cle })));
    // étape essais-serveur : versions d'essai (étiquettes -essai<k>), proposées dans Domowa essai ou déjà ON ; aucun redémarrage
    if (d.canal === "public" && (d.essai || APK_ESSAI)) act.appendChild(bouton("b-small hb-large mj-essai", "Versions d'essai : " + (d.essai ? "ON" : "OFF"), () => basculerEssai(!d.essai)));
    if (d.retour) act.appendChild(deuxAppuis("retour", "b-small hb-large mj-retour", "Revenir à " + d.retour.nom, "Confirmer le retour à " + d.retour.nom, () => envoyer("retour", { confirm: true })));
    if (act.childNodes.length) col.appendChild(act);
    return col;
  }
  // V2.3 révision 3 (maj-unique) : application de cet appareil (APK, ancien APK, navigateur)
  function colApp() {
    const A = M(), col = colonne("Application");
    const c = el("div", "hb-bloc");
    col.appendChild(c);
    if (!A) {
      c.appendChild(ligne("Version", d && d.installee ? d.installee.nom : "?"));
      col.appendChild(el("div", "hb-note", "Dans ce navigateur, l'application vient du serveur : elle se met à jour avec lui."));
      return col;
    }
    const e = A.etat();
    c.appendChild(ligne("Version installée", (e && e.installee) || A.version || "?"));
    if (!A.capable) {
      col.appendChild(el("div", "hb-note", "Cette version de l'application vérifie ses mises à jour dans ses propres réglages (À propos)."));
      const act = el("div", "mj-actions");
      act.appendChild(bouton("b-small hb-large mj-apk-reglages", "À propos", () => APP.apk.reglages()));
      col.appendChild(act);
      return col;
    }
    const lib = !e || e.attente ? "Vérification…" : e.disponible ? e.disponible : e.etat === "a_jour" ? "Aucune : à jour" : e.etat === "aucune" ? "Aucune version publiée" : "Inconnue";
    c.appendChild(ligne("Version disponible", lib, e && e.disponible && !e.attente ? "ok" : ""));
    if (e && e.le) c.appendChild(ligne("Dernière vérification", heure(new Date(e.le).toISOString())));
    if (e && e.etat === "injoignable" && !e.attente) echec(col, "Dépôt injoignable : il faut Internet pour vérifier.", "hb-note");
    if (e && e.disponible) {
      const act = el("div", "mj-actions");
      act.appendChild(bouton("b-main hb-large mj-telecharger", "Télécharger " + e.disponible, () => { A.telecharger(); APP.banner("Ouvrez le fichier .apk téléchargé, puis « Mettre à jour ».", "ok"); }));
      col.appendChild(act);
      col.appendChild(el("div", "hb-note", "Ouvrez ensuite le fichier .apk, puis « Mettre à jour » : les réglages de l'application sont gardés."));
    }
    return col;
  }
  function verifier() {
    const A = M(); if (A && A.capable) A.verifier(true);
    if (!peutVerifierServeur()) { rendre(); return; }
    occupe = true; erreur = ""; rendre();
    APP.api("POST", "/api/maj/verifier", {}, (err, r) => { occupe = false; if (err) erreur = err; else if (r) { d = r; point(); if (r.verification) { relectures = 0; setTimeout(() => lire(), 6000); } } rendre(); });
  }
  function basculerEssai(actif) {
    occupe = true; erreur = ""; rendre();
    APP.api("POST", "/api/maj/essai", { actif: actif }, (err, r) => { occupe = false; if (err) erreur = err; else if (r) d = r; point(); rendre(); });
  }
  function envoyer(quoi, corps) {
    occupe = true; erreur = ""; rendre();
    const avant = d && d.dernier ? d.dernier.le : "";
    APP.api("POST", "/api/maj/" + quoi, corps, (err, r) => {
      occupe = false;
      if (err) { erreur = err; lire(); return; }
      if (r) d = r;
      attendre(quoi, avant);
    });
  }
  // Le serveur s'arrête puis revient : GET /api/maj toutes les 2 s, 150 s au plus (Home Assistant, qui construit d'abord la version : 30 min) ; opération finie : page rechargée (nouveau code du client)
  const ha = () => !!(d && d.gere_par === "home_assistant");
  function attendre(quoi, avant) {
    attente = { quoi: quoi, debut: Date.now(), perdu: false };
    rendre();
    const tour = () => {
      if (!attente) return;
      if (Date.now() - attente.debut > (ha() ? 1800000 : 150000)) { attente.perdu = true; rendre(); return; }
      APP.api("GET", "/api/maj", null, (err, r) => {
        if (!attente) return;
        if (!err && r && r.etat !== "en_cours") {
          d = r; point();
          const fini = r.dernier && r.dernier.le !== avant;
          if (fini && r.dernier.resultat === "ok") {
            try { sessionStorage.setItem("majFaite", r.dernier.vers || r.installee.nom); } catch (e) { /* sans stockage : pas de bandeau */ }
            location.reload(); return;
          }
          if (fini || Date.now() - attente.debut > 8000) { attente = null; rendre(); return; } // échec ou retour automatique : compte rendu dans la fenêtre
        }
        setTimeout(tour, 2000);
      });
    };
    setTimeout(tour, 2000);
  }

  APP.maj = { ouvrir: ouvrir, etat: () => d, dispo: unDispo, rubrique: rubrique, rubriques: () => APP.guide.ids() }; // rubrique, rubriques : essais (chaque échec a sa rubrique du guide ; ids après APP.guide.charger)
  const m = $("majBtn"); if (m) m.onclick = ouvrir;
  try { const f = sessionStorage.getItem("majFaite"); if (f) { sessionStorage.removeItem("majFaite"); setTimeout(() => APP.banner("Mise à jour faite : " + f + ".", "ok"), 1500); } } catch (e) { /* rien */ }
  // Étape notifications : page ouverte sur « /#maj » par l'appui sur la notification de l'application ; l'adresse perd aussitôt son « #maj »
  if (location.hash === "#maj") {
    try { history.replaceState(history.state, "", location.pathname + location.search); } catch (e) { /* adresse gardée */ }
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ouvrir); else setTimeout(ouvrir, 0);
  }
  APP.surRole(() => point(), 50); // V2.3 étape droits : rôle lu ou changé
  // V2.5 révision 7 (apk-obsolete) : à chaque démarrage de l'APK (chargement de la page), une fois, bandeau « Application Android obsolète » avec « Cliquer pour télécharger »
  // quand l'application connaît une version plus récente ; serveur plus récent que l'application et dernière vérification de plus d'une heure : une vérification demandée
  // (une par 30 s au plus côté application) ; ancien APK (sans « maj ») : toujours obsolète, le lien ouvre ses réglages (son bouton « Télécharger »)
  let avertie = false, forcee = false;
  function avertir() {
    const A = M();
    if (avertie || !A || !A.present) return;
    const action = (fn) => ({ texte: "Cliquer pour télécharger", fn, duree: 20000 });
    if (!A.capable) { avertie = true; APP.banner("Application Android obsolète" + (A.version ? " (" + A.version + ")" : "") + " : mettez-la à jour depuis ses réglages.", "warn", action(() => APP.apk.reglages())); return; }
    const e = A.etat();
    if (!e || e.attente) return;
    if (e.disponible) {
      avertie = true;
      APP.banner("Application Android obsolète" + (e.installee ? " (" + e.installee + ")" : "") + " : " + e.disponible + " disponible.", "warn", action(() => { A.telecharger(); APP.banner("Ouvrez le fichier .apk téléchargé, puis « Mettre à jour ».", "ok"); }));
      return;
    }
    const s = d && d.installee && Number.isInteger(d.installee.revision) ? A.rangDe(d.installee.version + "-" + d.installee.revision) : 0;
    if (!forcee && s && e.rang && s > e.rang && !(e.le && Date.now() - e.le < 3600000)) { forcee = true; A.verifier(true); }
  }
  setTimeout(() => { lire(() => avertir()); const A = abonner(); if (A) { A.surEtat(avertir); A.verifier(false); } else avertir(); }, 4000); // première lecture après le chargement de la page (application : au plus une par 24 h)
  setInterval(() => { relectures = 0; lire(); }, 6 * 3600 * 1000);
})();
// FIN
