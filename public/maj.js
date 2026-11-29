// @zone distribution | Fenêtre « Mises à jour » (V1.8, préfixe mj-, cadre hb- de hubs.css ; V2.3 révision 3 (maj-unique) : serveur et application côte à côte). Serveur : version installée, version disponible et nouveautés (GET /api/maj), « Mettre à jour » et « Revenir à … » en deux appuis (Admin), attente du redémarrage du serveur puis rechargement de la page. Application : APK (APP.apk.maj : version installée, disponible, « Télécharger »), ancien APK (vers ses réglages) ou navigateur (servie par le serveur). « Vérifier maintenant » pour les deux. Point vert sur l'onglet « Plus » quand l'un a une version disponible. APP.maj {ouvrir, etat, dispo}.
(function () {
  "use strict";
  const el = APP.el, $ = APP.$;
  const AIDE = [
    ["À quoi sert cette fenêtre ?", "Elle réunit les deux mises à jour : à gauche le serveur, à droite l'application de cet appareil. Pour chacun : la version installée et, s'il y en a une, la version plus récente publiée. Rien ne s'installe tout seul : c'est vous qui lancez la mise à jour."],
    ["Serveur ou application ?", "Le serveur fait tourner Domowa et garde les données (pièces, scénarios, réglages) : sa mise à jour vaut pour tous les appareils. L'application est ce qui l'affiche : l'application Android se met à jour sur chaque appareil, à part. Dans un navigateur, l'application vient du serveur et se met à jour avec lui."],
    ["D'où vient la nouvelle version ?", "Du dépôt public de l'application, sur GitHub. Seule cette lecture sort de la maison : aucune donnée, aucun mot de passe n'est envoyé. Chaque version publiée est signée ; une version dont la signature est fausse est refusée."],
    ["Que se passe-t-il pendant la mise à jour ?", "Les animations en cours sont arrêtées, les données sont sauvegardées, la nouvelle version est installée puis contrôlée, et le serveur redémarre (moins d'une minute). La page se recharge seule. Les réglages, pièces, scénarios et comptes ne sont pas touchés."],
    ["Et si la nouvelle version ne marche pas ?", "Si le contrôle échoue, la version précédente est remise automatiquement. Vous pouvez aussi revenir vous-même en arrière avec « Revenir à … »."],
    ["La vérification dit « Dépôt injoignable »", "Il faut Internet pour lire le dépôt. L'application continue de fonctionner sans mise à jour."],
    ["Signature refusée", "La version publiée n'a pas une signature valide pour la clé de la version installée : elle n'est peut-être pas authentique, elle est refusée et rien n'est changé. Attendez une nouvelle publication ; ne l'installez pas par un autre moyen."],
    ["Fichiers modifiés à la main", "Un fichier du serveur a été modifié sur cette machine (ancien correctif tapé à la main, par exemple) : la mise à jour depuis l'application est refusée pour ne rien écraser. En terminal, sur la machine du serveur : ./maj.sh (il montre les fichiers et propose de les remettre), ou ./maj.sh retour."],
    ["Version publiée qui ne suit pas", "La dernière version publiée ne prolonge pas la version installée (installation faite depuis un autre dépôt, ou version d'essai plus récente) : rien n'est proposé. En terminal : ./maj.sh etat donne le détail."],
    ["Installation mise à jour ailleurs", "Cette installation n'est pas un clone du dépôt (paquet copié à la main) ou elle est gérée par Home Assistant : elle se met à jour par ce moyen-là, pas depuis cette fenêtre."],
    ["Une opération est en cours", "Une mise à jour, un appairage de hub ou une opération sur les pièces est déjà en cours : attendez qu'elle se termine (une minute au plus), puis réessayez."],
    ["La version proposée a changé", "Une nouvelle version a été publiée pendant que la fenêtre était ouverte : « Vérifier maintenant », relisez les nouveautés, puis recommencez."],
    ["La mise à jour a échoué", "Rien n'a été changé. Le détail est dans sauvegardes/maj-dernier.txt sur la machine du serveur. Causes fréquentes : Internet coupé pendant le téléchargement, place insuffisante. Réessayez ; en terminal : ./maj.sh."],
    ["En terminal", "Les mêmes opérations existent en terminal : ./maj.sh, ./maj.sh etat, ./maj.sh retour."],
    ["Mettre à jour l'application Android", "« Télécharger » ouvre la page de la version dans le navigateur. Ouvrez le fichier .apk, puis « Mettre à jour » : Android vérifie qu'il vient du même auteur, et les réglages de l'application (serveur enregistré) sont gardés. L'application vérifie au plus une fois par jour (« Vérifier maintenant » : tout de suite) ; seule la page des versions publiées sur github.com est lue, rien n'est envoyé. Revenir en arrière : désinstaller, puis installer le fichier .apk de la version précédente ; il faut alors refaire « Se connecter à un serveur »."],
    ["Ancienne application Android", "Une application Android plus ancienne ne se met pas à jour depuis cette fenêtre : « Réglages de l'application » ouvre ses réglages, rubrique À propos (« Vérifier les mises à jour », puis « Télécharger »). Une fois à jour, elle apparaît ici."],
    ["Appareil Usage", "Seul un appareil Admin met à jour le serveur : la colonne Serveur est en lecture seule. L'application de cet appareil se met à jour quel que soit son rôle."]
  ];
  let d = null, root = null, body = null, vue = "main", erreur = "", occupe = false, arme = "", armeT = null, attente = null, relectures = 0;

  const heure = (iso) => { const t = new Date(iso); return isNaN(t) ? "" : t.toLocaleDateString("fr-FR") + " " + t.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }); };
  const dispo = () => !!(d && d.etat === "disponible" && d.disponible);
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
      if (!err && r) { d = r; point(); if (r.verification && relectures < 5) { relectures++; setTimeout(() => lire(), 6000); } }
      if (cb) cb(err);
      rendre();
    });
  }
  function desarmer() { arme = ""; clearTimeout(armeT); }
  function fermer() { if (!root) return; desarmer(); document.body.removeChild(root); root = null; body = null; vue = "main"; erreur = ""; }
  function ouvrir() {
    if (root) return;
    root = el("div", "hb-scrim"); root.id = "mjFenetre";
    root.onclick = (e) => { if (e.target === root) fermer(); };
    const panel = el("div", "hb-panel mj-panel"), head = el("div", "hb-head"), ics = el("div", "hb-ics");
    const q = el("button", "hb-ic", "?"), x = el("button", "hb-ic", "×");
    head.appendChild(el("div", "hb-titre", "Mises à jour"));
    q.title = "Aide"; q.setAttribute("aria-label", "Aide"); q.onclick = () => { vue = vue === "aide" ? "main" : "aide"; rendre(); };
    x.title = "Fermer"; x.setAttribute("aria-label", "Fermer"); x.onclick = fermer;
    ics.appendChild(q); ics.appendChild(x); head.appendChild(ics);
    body = el("div", "hb-body mj-body");
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel); document.body.appendChild(root);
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
  // V1.9 révision 2 : chaque échec affiché a sa rubrique d'aide (« Que faire ? ») ; messages du serveur : modules/maj.mjs (motifs, refus, dernier résultat)
  let cible = "";
  const RUBRIQUES = [
    [/Dépôt injoignable/, "La vérification dit « Dépôt injoignable »"],
    [/[Ss]ignature/, "Signature refusée"],
    [/modifiés à la main/, "Fichiers modifiés à la main"],
    [/ne prolonge pas/, "Version publiée qui ne suit pas"],
    [/Home Assistant|pas un clone|ne se met pas à jour depuis l'application/, "Installation mise à jour ailleurs"],
    [/déjà en cours|appairage de hub|opération sur les pièces/, "Une opération est en cours"],
    [/plus celle affichée|Aucune version disponible/, "La version proposée a changé"],
    [/n'a pas passé le contrôle|Aucune version précédente/, "Et si la nouvelle version ne marche pas ?"],
    [/a échoué|Lancement impossible|Confirmation requise/, "La mise à jour a échoué"]
  ];
  function rubrique(texte) { const r = RUBRIQUES.find((x) => x[0].test(texte || "")); return r ? r[1] : ""; }
  function echec(box, texte, cls) {
    const e = el("div", (cls || "hb-err") + " mj-echec"); e.appendChild(el("span", "mj-echtxt", texte));
    const r = rubrique(texte);
    if (r) { const b = el("button", "b-small mj-quefaire", "Que faire ?"); b.onclick = () => { cible = r; vue = "aide"; rendre(); }; e.appendChild(b); }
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
    if (vue === "aide") {
      body.appendChild(bouton("b-small hb-retour", "← Retour", () => { vue = "main"; rendre(); }));
      AIDE.forEach((a) => { body.appendChild(el("div", "hb-sec" + (a[0] === cible ? " mj-cible" : ""), a[0])); body.appendChild(el("div", "hb-p" + (a[0] === cible ? " mj-cible" : ""), a[1])); });
      const c = body.querySelector(".hb-sec.mj-cible"); if (c && c.scrollIntoView) c.scrollIntoView({ block: "start" });
      cible = "";
      return;
    }
    if (attente) {
      body.appendChild(el("div", "hb-sec", attente.quoi === "retour" ? "Retour à la version précédente" : "Mise à jour en cours"));
      body.appendChild(el("div", "hb-p mj-attente", attente.perdu ? (APP.distant ? "Le serveur ne répond pas. Le relancer sur sa machine, puis recharger la page." : "Le serveur ne répond pas. Le relancer (raccourci Maison, ou ./start.sh), puis recharger la page.") : "Le serveur redémarre… La page se rechargera seule (moins d'une minute)."));
      if (!attente.perdu) body.appendChild(el("div", "mj-barre"));
      return;
    }
    const A = M(), duo = el("div", "mj-duo");
    duo.appendChild(colServeur()); duo.appendChild(colApp());
    body.appendChild(duo);
    const pied = el("div", "mj-pied");
    const v = bouton("b-light hb-large", occupe || (A && A.etat() && A.etat().attente) ? "Vérification…" : "Vérifier maintenant", verifier);
    if (!peutVerifierServeur() && !(A && A.capable)) v.disabled = true;
    pied.appendChild(v);
    body.appendChild(pied);
  }
  const peutVerifierServeur = () => !!(d && d.gere_par === "application" && APP.admin());
  function colonne(titre) { const c = el("div", "mj-col"); c.appendChild(el("div", "hb-sec mj-titre", titre)); return c; }
  function colServeur() {
    const col = colonne("Serveur");
    if (!d) { col.appendChild(el("div", "hb-note", erreur || "Lecture…")); return col; }
    const c = el("div", "hb-bloc");
    c.appendChild(ligne("Version installée", d.installee ? d.installee.nom : "?"));
    if (d.gere_par === "application") {
      c.appendChild(ligne("Version disponible", dispo() ? d.disponible.nom : (d.etat === "a_jour" ? "Aucune : à jour" : (d.verification ? "Vérification…" : "Inconnue")), dispo() ? "ok" : ""));
      if (d.verifie_le) c.appendChild(ligne("Dernière vérification", heure(d.verifie_le)));
    }
    col.appendChild(c);
    if (d.motif) echec(col, d.motif, d.etat === "disponible" || d.gere_par !== "application" ? "hb-note" : "hb-note mj-motif");
    if (erreur) echec(col, erreur);
    resultat(col);
    if (d.gere_par !== "application") return col;
    if (!APP.admin()) { if (dispo()) col.appendChild(el("div", "hb-note", "Mise à jour du serveur : depuis un appareil Admin.")); return col; }
    if (dispo() && d.disponible.notes && d.disponible.notes.length) {
      col.appendChild(el("div", "hb-sec", "Nouveautés"));
      const n = el("div", "mj-notes");
      d.disponible.notes.forEach((t, i) => n.appendChild(el("div", i === 0 ? "mj-note mj-tete" : "mj-note", t)));
      col.appendChild(n);
    }
    const act = el("div", "mj-actions");
    if (dispo() && !d.motif) act.appendChild(deuxAppuis("maj", "b-main hb-large", "Mettre à jour", "Confirmer la mise à jour vers " + d.disponible.nom, () => envoyer("appliquer", { confirm: true, cle: d.disponible.cle })));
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
      act.appendChild(bouton("b-light hb-large mj-apk-reglages", "Réglages de l'application", () => APP.apk.reglages()));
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
    APP.api("POST", "/api/maj/verifier", {}, (err, r) => { occupe = false; if (err) erreur = err; else if (r) { d = r; point(); } rendre(); });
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
  // Le serveur s'arrête puis revient : GET /api/maj toutes les 2 s, 150 s au plus ; opération finie : page rechargée (nouveau code du client)
  function attendre(quoi, avant) {
    attente = { quoi: quoi, debut: Date.now(), perdu: false };
    rendre();
    const tour = () => {
      if (!attente) return;
      if (Date.now() - attente.debut > 150000) { attente.perdu = true; rendre(); return; }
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

  APP.maj = { ouvrir: ouvrir, etat: () => d, dispo: unDispo, rubrique: rubrique, rubriques: () => AIDE.map((a) => a[0]) }; // rubrique, rubriques : essais (chaque échec a sa rubrique)
  const m = $("majBtn"); if (m) m.onclick = ouvrir;
  try { const f = sessionStorage.getItem("majFaite"); if (f) { sessionStorage.removeItem("majFaite"); setTimeout(() => APP.banner("Mise à jour faite : " + f + ".", "ok"), 1500); } } catch (e) { /* rien */ }
  APP.surRole(() => point(), 50); // V2.3 étape droits : rôle lu ou changé
  setTimeout(() => { lire(); const A = abonner(); if (A) A.verifier(false); }, 4000); // première lecture après le chargement de la page (application : au plus une par 24 h)
  setInterval(() => { relectures = 0; lire(); }, 6 * 3600 * 1000);
})();
// FIN
