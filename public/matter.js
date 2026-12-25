// @zone ajout | Fenêtre Matter de l'écran « Ajouter un appareil » (étape matter-socle ; règle « Matter » de .claude/rules/ajout.md ; Admin) : tuile « Matter » déclarée par APP.ajout.fenetre
// (famille sans adresse). Module absent : commande d'installation à copier (APP.guide.commande) et « Vérifier » ; « Activer Matter » / « Désactiver Matter » (POST /api/matter/reglage) ;
// code d'appairage (champ masqué, jamais gardé côté client : effacé après l'envoi) et « Appairer » (POST /api/matter/appairer, 2 min au plus) -> la fenêtre se ferme et ouvre
// « Nommer et ranger » (APP.ajout.ranger). État relu (GET /api/matter) toutes les 3 s fenêtre ouverte : fenêtre redessinée seulement si l'état a changé, le code tapé et le focus gardés. Aide « ? » : rubriques « matter » du guide.
(function () {
  const el = APP.el;
  let Z = null; // {root, body, e, occupe, erreur (action), lecture (erreur de lecture), aide, t}
  function fermer() { if (!Z) return; clearInterval(Z.t); Z.root.remove(); Z = null; }
  function lire(force) {
    if (!Z || Z.occupe) return;
    APP.api("GET", "/api/matter", null, (err, d) => {
      if (!Z || Z.occupe) return;
      const avant = JSON.stringify([Z.e, Z.lecture]);
      if (err) Z.lecture = String(err); else { Z.e = d; Z.lecture = ""; }
      if (force || JSON.stringify([Z.e, Z.lecture]) !== avant) rendre();
    });
  }
  function poster(url, corps, ok) {
    Z.occupe = true; Z.erreur = ""; rendre();
    APP.api("POST", url, corps, (err, d) => { if (!Z) return; Z.occupe = false; if (err) Z.erreur = String(err); else if (ok) { ok(d); return; } else Z.e = d; rendre(); });
  }
  function ouvrir() {
    if (!APP.admin() || Z) return;
    const f = APP.cadre({ id: "ajMatter", titre: "Matter", panneau: "aj-apanel", corps: "aj-abody", fermer: () => fermer(), aide: () => { if (Z) { Z.aide = !Z.aide; rendre(); } } });
    Z = { root: f.root, body: f.body, e: null, occupe: false, erreur: "", lecture: "", aide: false };
    Z.t = setInterval(() => lire(), 3000);
    rendre(); lire();
  }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; b.disabled = !!Z.occupe; return b; }
  function appairer(champ) {
    const code = champ.value.trim();
    champ.value = "";
    if (!code) { Z.erreur = "Tapez le code d'appairage."; rendre(); return; }
    poster("/api/matter/appairer", { code }, (d) => { fermer(); APP.ajout.ranger(d); }); // une fenêtre n'en ouvre jamais une autre : celle-ci se ferme
  }
  function rendre() {
    if (!Z) return;
    const b = Z.body, e = Z.e, avant = b.querySelector(".aj-m-code"), saisi = avant && avant.value, actif = !!avant && document.activeElement === avant;
    b.replaceChildren();
    if (Z.aide) { APP.guide.aide(b, "matter", () => { Z.aide = false; rendre(); }); return; }
    if (!e) { b.appendChild(el("div", "hb-note", "Lecture…")); if (Z.lecture) b.appendChild(APP.guide.echec(Z.lecture, "hb-err", "matter")); return; }
    const err = () => { [Z.erreur, Z.lecture].filter(Boolean).forEach((t) => b.appendChild(APP.guide.echec(t, "hb-err", "matter"))); };
    if (!e.installe) {
      b.appendChild(el("div", "hb-note", APP.lieu(e.version ? "Le module Matter de cet appareil n'est pas à la bonne version (" + e.version + " au lieu de " + e.attendue + ") : relancez la commande dans Termux." : "Le module Matter n'est pas installé sur cet appareil. Dans Termux, lancez une fois la commande ci-dessous (environ 160 Mo).")));
      b.appendChild(APP.guide.commande({ t: "Installer le module Matter", c: e.commande }));
      err();
      b.appendChild(bouton("b-main hb-large aj-m-verifier", Z.occupe ? "Vérification…" : "Vérifier", () => lire(true)));
      return;
    }
    if (!e.actif) {
      b.appendChild(el("div", "hb-note", "Matter est désactivé. Une fois activé, Domowa devient un contrôleur Matter de plus pour les appareils que vous lui partagez."));
      if (e.lisible === false) b.appendChild(APP.guide.echec("Réglage Matter illisible : rien ne peut être enregistré.", "hb-err", "matter"));
      err();
      b.appendChild(bouton("b-main hb-large aj-m-activer", Z.occupe ? "Activation…" : "Activer Matter", () => poster("/api/matter/reglage", { actif: true })));
      return;
    }
    if (e.etat === "pret") b.appendChild(el("div", "hb-ok", "Matter prêt : " + e.appareils + (e.appareils > 1 ? " appareils." : " appareil.")));
    else if (e.etat === "erreur") b.appendChild(APP.guide.echec(APP.lieu("Le contrôleur Matter n'a pas démarré : IPv6 manque peut-être sur le réseau ou sur cet appareil."), "hb-err", "matter"));
    else b.appendChild(el("div", "hb-note", "Démarrage du contrôleur Matter…"));
    if (e.etat === "pret") {
      b.appendChild(el("label", "hb-lab", "Code d'appairage"));
      const c = el("input", "hb-in aj-m-code"); c.type = "password"; c.autocomplete = "off"; c.setAttribute("aria-label", "Code d'appairage"); c.placeholder = "11 chiffres ou MT:…"; c.disabled = !!Z.occupe;
      c.onkeydown = (ev) => { if (ev.key === "Enter") appairer(c); };
      if (saisi) c.value = saisi;
      b.appendChild(c);
      if (actif && !c.disabled) c.focus();
      b.appendChild(el("div", "hb-note", Z.occupe ? "Appairage en cours : jusqu'à 2 minutes, gardez l'appareil sous tension." : "Code d'un appareil partagé depuis son application (« Partager » ou « Associer à une autre application »), ou 11 chiffres de sa notice."));
      b.appendChild(bouton("b-main hb-large aj-m-appairer", Z.occupe ? "Appairage…" : "Appairer", () => appairer(c)));
    }
    err();
    b.appendChild(bouton("b-small aj-m-desactiver", "Désactiver Matter", () => poster("/api/matter/reglage", { actif: false })));
  }
  if (APP.ajout && APP.ajout.fenetre) APP.ajout.fenetre("matter", { titre: "Matter", sous: "Appareils partagés par code", ouvrir });
})();
// FIN
