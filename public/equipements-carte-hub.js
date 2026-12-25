// @zone equipements-vue | Carte d'un hub (APP.cartes ; vue Équipements et fenêtre « Hubs ») : logiciel, soleil, localisation et code d'appairage sur demande ; présence d'une personne ou d'un traceur
(function () {
  const el = APP.el;
  const {
    oublierSaisie, de, logiciel, nb, heure, texte, caps, carte, grand, barre, expose, action, peut, deuxAppuis, ecrire, inactif, lier, ligne, options, saisieEnCours,
  } = APP.cartes;

  // ---------- hub (vue Équipements et fenêtre « Hubs ») ----------
  // Code d'appairage sur demande (deux appuis, écoute locale seulement ; effacé après 30 s, au changement de sélection, de vue ou à la fermeture de la fenêtre)
  let code = null, codeT = null, arme = null, armeT = null, redessiner = null;
  // V2.2 ha-localisation : position GPS (capacité privée coordonnees, hub et traceurs) affichée de même sur demande (deux appuis, 30 s, effacée avec le code)
  let pos = null, posT = null;
  function effacerCode() { const r = redessiner; code = null; pos = null; oublierSaisie(); if (codeT) { clearTimeout(codeT); codeT = null; } if (posT) { clearTimeout(posT); posT = null; } arme = null; if (armeT) { clearTimeout(armeT); armeT = null; } if (r) r(); }
  // Coordonnées « lat, lon (± m) » -> lien geo: (application de cartes de l'appareil : notre application ne contacte aucun service de cartes) ; illisible : null
  function lienGeo(t) {
    // Nombres repris tels qu'écrits (jamais réécrits par JavaScript, qui peut donner 1e-7) : forme stricte attendue par l'APK (logique/Origine.cartes)
    const m = /^\s*(-?\d{1,2}(?:\.\d{1,17})?),\s*(-?\d{1,3}(?:\.\d{1,17})?)(?![\d.])/.exec(String(t || ""));
    if (!m) return null;
    const la = +m[1], lo = +m[2];
    return la >= -90 && la <= 90 && lo >= -180 && lo <= 180 ? "geo:" + m[1] + "," + m[2] + "?q=" + m[1] + "," + m[2] : null;
  }
  function boutonPosition(eq, k, rendre) {
    const b = el("div", "eq-code"), cle = eq.id + "|" + k.element + "|" + k.cap;
    if (k.reservee) { b.appendChild(el("span", "eq-l", "Position")); b.appendChild(el("b", "", APP.REFUS)); return b; } // V2.3 étape droits : appareil Usage, jamais reçue
    if (pos && pos.cle === cle) {
      b.appendChild(el("span", "eq-l", "Position"));
      b.appendChild(el("b", "eq-codev", String(k.valeur)));
      const g = lienGeo(k.valeur);
      // Application Android (APK) : depuis la V2.2 (apk-geo), elle ouvre les liens geo: et l'annonce (APP.apk.geo) ; un ancien APK les refuse : pas de lien, dit
      if (g && (!(APP.apk && APP.apk.present) || APP.apk.geo)) { const a = el("a", "b-small eq-bouton eq-carte-lien", "Ouvrir dans Cartes"); a.href = g; a.rel = "noopener"; b.appendChild(a); }
      else if (g) b.appendChild(el("span", "eq-note", "« Ouvrir dans Cartes » : mettez à jour l'application Android, ou ouvrez Domowa dans un navigateur."));
      const x = el("button", "b-small eq-bouton eq-masquer", "Masquer"); x.onclick = effacerCode; b.appendChild(x);
      return b;
    }
    const a = arme === cle, btn = el("button", "b-small eq-bouton eq-position" + (a ? " arme" : ""), a ? "Toucher encore pour afficher" : "Afficher la position");
    btn.onclick = () => {
      redessiner = rendre;
      if (arme !== cle) { arme = cle; if (armeT) clearTimeout(armeT); armeT = setTimeout(() => { arme = null; rendre(); }, 5000); rendre(); return; }
      arme = null; if (armeT) { clearTimeout(armeT); armeT = null; }
      pos = { id: eq.id, cle };
      if (posT) clearTimeout(posT);
      posT = setTimeout(effacerCode, 30000); // jamais gardée
      rendre();
    };
    b.appendChild(btn);
    return b;
  }
  // Présence (personne, traceur : capacité localisation) : zone en grand, position sur demande
  function presence(eq, box, rendre) {
    const z = de(eq, "localisation"), c = carte("Présence");
    c.appendChild(grand(z && z.valeur ? String(z.valeur) : "—", z && z.maison ? "vert" : ""));
    const k = de(eq, "coordonnees");
    if (k) { c.appendChild(boutonPosition(eq, k, rendre)); c.appendChild(el("div", "eq-note", "Position à l'écran seulement, 30 secondes, jamais enregistrée. « Ouvrir dans Cartes » la passe à l'application de cartes de l'appareil.")); }
    box.appendChild(c);
  }
  function boutonCode(eq, k, rendre, distant) {
    const b = el("div", "eq-code");
    const ici = code && code.id === eq.id && code.element === k.element && code.cap === k.cap;
    if (distant) { b.appendChild(el("span", "eq-l", k.libelle)); b.appendChild(el("span", "eq-note", APP.lieu("Affichable sur cet appareil seulement (machine du serveur)."))); return b; }
    if (ici) {
      b.appendChild(el("span", "eq-l", k.libelle));
      b.appendChild(el("b", "eq-codev", code.valeur));
      const x = el("button", "b-small eq-bouton eq-masquer", "Masquer"); x.onclick = effacerCode; b.appendChild(x);
      return b;
    }
    const cle = eq.id + "|" + k.element + "|" + k.cap, a = arme === cle;
    const btn = el("button", "b-small eq-bouton eq-montrer" + (a ? " arme" : ""), a ? "Toucher encore pour afficher" : "Afficher : " + k.libelle);
    btn.onclick = () => {
      redessiner = rendre;
      if (arme !== cle) { arme = cle; if (armeT) clearTimeout(armeT); armeT = setTimeout(() => { arme = null; rendre(); }, 5000); rendre(); return; }
      arme = null; if (armeT) { clearTimeout(armeT); armeT = null; }
      APP.api("POST", "/api/equipements/code", { id: eq.id, element: k.element, cap: k.cap }, (err, d) => {
        if (err || !d || !d.code) { APP.banner(err || "Code indisponible.", "warn"); rendre(); return; }
        code = { id: eq.id, element: k.element, cap: k.cap, valeur: String(d.code.valeur) };
        if (codeT) clearTimeout(codeT);
        codeT = setTimeout(effacerCode, 30000); // jamais gardé
        rendre();
      });
    };
    b.appendChild(btn);
    return b;
  }
  // Configuration du hub (cartes, section 16) : logiciel, soleil et heure, localisation en texte (à l'écran seulement), code d'appairage, options
  function hub(eq, box, rendre, distant) {
    const lg = logiciel(eq);
    if (lg) {
      const c = carte("Logiciel");
      if (lg.etat === "installation") {
        c.appendChild(grand("Installation", "orange", lg.progression !== null ? nb(lg.progression, 0) + " %" : ""));
        c.appendChild(barre(lg.progression || 0));
        c.appendChild(el("div", "eq-note", "Installation en cours : ne pas débrancher le hub."));
      } else if (lg.etat === "maj") {
        c.appendChild(grand("Mise à jour", "orange", lg.l.derniere ? lg.l.derniere + " disponible" : "disponible"));
        // Installer : deux appuis (« Confirmer : le hub redémarre »), confirm envoyé (commande sensible)
        const k = de(eq, "maj_installer");
        if (expose(k)) {
          const b = action("Installer…");
          if (peut(k)) deuxAppuis(b, eq.id + "|maj", "Confirmer : le hub redémarre", () => ecrire(eq, k, undefined, { confirm: true, ok: "Installation demandée : le hub va redémarrer." })); else inactif(b);
          c.appendChild(b);
        }
      } else {
        c.appendChild(grand("À jour"));
        const k = de(eq, "maj_rechercher");
        if (expose(k)) c.appendChild(lier(action("Rechercher une mise à jour"), k, () => ecrire(eq, k, undefined, { ok: "Recherche demandée au hub." })));
      }
      if (lg.l.valeur) c.appendChild(ligne("Version installée", String(lg.l.valeur)));
      box.appendChild(c);
    }
    const sc = de(eq, "soleil_coucher"), sl = de(eq, "soleil_lever"), fz = de(eq, "fuseau");
    if (sc || sl || fz) {
      const c = carte("Soleil et heure");
      if (sc) c.appendChild(ligne("Prochain coucher", heure(sc.valeur)));
      if (sl) c.appendChild(ligne("Prochain lever", heure(sl.valeur)));
      if (fz) c.appendChild(ligne("Fuseau", texte(fz)));
      box.appendChild(c);
    }
    // Localisation : zone en texte ; coordonnées sur demande (V2.2 ha-localisation, décision du 24/11 : position affichable sur demande seulement)
    const loc = caps(eq).filter((x) => x.cap === "localisation" || x.cap === "coordonnees");
    if (loc.length) { const c = carte("Localisation"); loc.forEach((x) => c.appendChild(x.cap === "coordonnees" ? boutonPosition(eq, x, rendre) : ligne(x.libelle, texte(x)))); c.appendChild(el("div", "eq-note", "À l'écran seulement, jamais enregistrée.")); box.appendChild(c); }
    if ((eq.codes || []).length) { const c = carte("Code d'appairage"); eq.codes.forEach((k) => c.appendChild(boutonCode(eq, k, rendre, distant))); box.appendChild(c); }
    const o = options(eq);
    if (o) box.appendChild(o);
  }
  // Tuile du hub : « À jour » (vert ; tuile basse : en petit) ; « Mise à jour » (orange) ; « Installation » « 45 % »
  function tuileHub(eq) {
    const lg = logiciel(eq);
    if (!lg) return { v: "Hub", p: "" };
    if (lg.etat === "installation") return { v: "Installation", cls: "orange", p: lg.progression !== null ? nb(lg.progression, 0) + " %" : "" };
    if (lg.etat === "maj") return { v: "Mise à jour", cls: "orange", p: (lg.l.derniere ? lg.l.derniere + " " : "") + "disponible" };
    return { v: "À jour", cls: "vert", p: "" };
  }

  Object.assign(APP.cartes, {
    hub, tuileHub, boutonCode, effacerCode, presence, lienGeo, codeAffiche: () => code || pos || saisieEnCours(),
  });
})();
// FIN
