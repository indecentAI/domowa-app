// @zone equipements-vue | Capacités masquées (V2.5 étape capacites-masquees, demande du 10/12 ; règle « Capacités masquées » de .claude/rules/equipements.md) : par appareil,
// fenêtre « Capacités » (bouton de la carte « Catégorie » de sa configuration, Admin) qui liste ses capacités, toutes cochées par défaut ; une capacité décochée n'est affichée nulle part
// (le serveur la retire de GET /api/equipements : vue Appareils, tuiles, configuration, widgets des pièces, Hubs, Présence ; capture des scènes). Ailleurs (panneau des lumières,
// raccourcis d'une pièce, scènes déjà enregistrées) : APP.capMasquee(element, cap), d'après GET /api/equipements/masquees lu à chaque actualisation (crochet 51).
// Avertie (demande du 10/12) : ON / OFF d'une lampe ou d'une prise, alarmes (fuite, fumée, CO, gaz) : décochées seulement après une confirmation (APP.confirmer) qui dit le risque. Enregistrer = POST /api/equipements/masquer {id, masquees} (liste complète).
(function () {
  const el = APP.el;
  let parElement = {}, f = null;

  function lire() {
    APP.api("GET", "/api/equipements/masquees", null, (err, d) => {
      if (err || !d || !d.elements || typeof d.elements !== "object") return; // précédentes gardées
      const avant = JSON.stringify(parElement);
      parElement = d.elements;
      if (JSON.stringify(parElement) !== avant) APP.render();
    });
  }
  APP.surActualisation(lire, 51);
  APP.capMasquee = (element, cap) => { const l = parElement[String(element)]; return !!l && l.indexOf(cap) >= 0; };

  // Même règle que averti de modules/capacites-masquees.mjs
  const ALERTES = ["fuite", "fumee", "monoxyde", "gaz"];
  const averti = (c) => (c.cap === "onoff" && (c.role === "eclairage" || c.role === "prise")) || ALERTES.indexOf(c.cap) >= 0;
  // Avertissement : ce que l'on perd en masquant
  function avertissement(eq, c) {
    if (ALERTES.indexOf(c.cap) >= 0) return "Masquer « " + c.libelle + " » de " + eq.nom + " ? Une alarme de cet appareil ne sera plus signalée : ni bandeau rouge, ni pastille, ni valeur à l'écran. "
      + "Une fuite, de la fumée, du CO ou du gaz pourrait passer inaperçue dans l'application. Gardez une autre alerte (sirène du détecteur, notification du hub).";
    return "Masquer « " + c.libelle + " » de " + eq.nom + " ? Ses boutons ON / OFF disparaîtront de la tuile, de la configuration, du panneau des lumières et des widgets : "
      + "vous ne pourrez plus le commander en ON / OFF depuis l'application. Tout OFF, les commandes de pièce et les scènes continueront d'agir sur lui.";
  }
  const GROUPES = [["principal", "Commandes et réglages"], ["mesures", "Mesures"], ["informations", "Informations"]];
  const cle = (c) => c.element + "|" + c.cap;

  // Toutes les capacités de l'équipement (affichées et masquées), dans l'ordre du référentiel ; libellé en double : « (2) », « (3) »…
  function toutes(eq) {
    const l = (eq.capacites || []).map((c) => ({ element: String(c.element), cap: c.cap, libelle: c.libelle || c.cap, rang: c.rang, groupe: c.groupe, averti: averti(c),
      avec: (c.absorbees || []).map((a) => a.libelle || a.cap) }))
      .concat((eq.masquees || []).map((c) => ({ element: c.element, cap: c.cap, libelle: c.libelle || c.cap, rang: c.rang, groupe: c.groupe, averti: c.averti === true, avec: [], masquee: true })));
    l.sort((a, b) => (a.rang || 9999) - (b.rang || 9999) || a.libelle.localeCompare(b.libelle, "fr") || a.element.localeCompare(b.element));
    const n = {};
    l.forEach((c) => { n[c.libelle] = (n[c.libelle] || 0) + 1; c.n = n[c.libelle]; });
    l.forEach((c) => { if (n[c.libelle] > 1) c.libelle += " (" + c.n + ")"; });
    return l;
  }
  // Carte « Catégorie » de la configuration (equipements.js) : bouton « Capacités » (Admin) sur sa ligne, qui ouvre la fenêtre ; nombre masqué dit dessous s'il y en a
  function bouton(eq) {
    if (!(APP.admin && APP.admin()) || !toutes(eq).length) return null;
    const b = el("button", "eq-action eq-mqouvrir", "Capacités");
    b.setAttribute("aria-label", "Capacités affichées de " + eq.nom);
    b.onclick = () => ouvrir(eq);
    return b;
  }
  function note(eq) {
    const t = toutes(eq), m = t.filter((c) => c.masquee).length;
    return m ? el("div", "eq-note eq-mqnote", (m > 1 ? m + " capacités masquées" : "1 capacité masquée") + " sur " + t.length + ".") : null;
  }

  function ouvrir(eq, apres) {
    if (f) return;
    const liste = toutes(eq), coche = {};
    liste.forEach((c) => { coche[cle(c)] = !c.masquee; });
    let envoi = false;
    const fermer = () => { if (envoi || !f) return; f.root.remove(); f = null; };
    f = APP.cadre({ id: "mqFenetre", titre: "Capacités", panneau: "mq-panel", corps: "mq-corps", fermer, fermerCls: "mq-fermer", aide: () => APP.guide.ouvrir("eq-capacites") });
    f.body.appendChild(el("p", "mq-texte", eq.nom + " : une capacité décochée n'est plus affichée nulle part (vue Appareils, widgets et raccourcis des pièces, panneau des lumières, scènes). Réglage commun à tous les appareils."));
    const pied = el("div", "fc-pied mq-pied"), tout = el("button", "b-small mq-tout", "Tout cocher"), ok = el("button", "b-main mq-ok", "Enregistrer");
    const compter = () => { const n = liste.filter((c) => coche[cle(c)]).length; ok.textContent = "Enregistrer (" + n + " sur " + liste.length + ")"; };
    GROUPES.forEach((g) => {
      const l = liste.filter((c) => (c.groupe || "principal") === g[0]);
      if (!l.length) return;
      f.body.appendChild(el("div", "mq-groupe", g[1]));
      const grille = el("div", "mq-liste");
      l.forEach((c) => {
        const lab = el("label", "mq-case" + (c.averti ? " mq-averti" : "")), cb = el("input");
        cb.type = "checkbox"; cb.checked = coche[cle(c)];
        cb.setAttribute("data-cap", c.cap); cb.setAttribute("data-element", c.element);
        // Capacité avertie : décochée seulement après confirmation (fenêtre au-dessus) ; Annuler la recoche
        cb.onchange = () => {
          if (!cb.checked && c.averti) {
            cb.checked = true;
            APP.confirmer({ titre: "Masquer « " + c.libelle + " » ?", texte: avertissement(eq, c), ok: "Masquer", danger: true }, () => { cb.checked = false; coche[cle(c)] = false; compter(); });
            return;
          }
          coche[cle(c)] = cb.checked; compter();
        };
        const t = el("span", "mq-lib", c.libelle);
        if (c.averti) t.appendChild(el("small", "", ALERTES.indexOf(c.cap) >= 0 ? "Alarme : confirmation demandée" : "ON / OFF : confirmation demandée"));
        else if (c.avec.length) t.appendChild(el("small", "", "Avec : " + c.avec.join(", ")));
        lab.appendChild(cb); lab.appendChild(t);
        grille.appendChild(lab);
      });
      f.body.appendChild(grille);
    });
    tout.onclick = () => { liste.forEach((c) => { coche[cle(c)] = true; }); f.body.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }); compter(); };
    ok.onclick = () => {
      if (envoi) return;
      const masquees = liste.filter((c) => !coche[cle(c)]).map((c) => ({ element: c.element, cap: c.cap }));
      envoi = true; ok.setAttribute("aria-busy", "true"); ok.disabled = true; tout.disabled = true;
      APP.api("POST", "/api/equipements/masquer", { id: eq.id, masquees: masquees }, (err, d) => {
        envoi = false;
        if (err) { ok.removeAttribute("aria-busy"); ok.disabled = false; tout.disabled = false; APP.banner(err, "warn"); return; }
        if (d && d.elements && typeof d.elements === "object") parElement = d.elements;
        fermer();
        APP.banner(masquees.length ? masquees.length + (masquees.length > 1 ? " capacités masquées." : " capacité masquée.") : "Toutes les capacités sont affichées.", "ok");
        if (APP.equipements && APP.equipements.charger) APP.equipements.charger(); // liste relue : le serveur retire les capacités masquées
        if (APP.planRelire) APP.planRelire();
        if (apres) apres();
        APP.render();
      });
    };
    pied.appendChild(tout); pied.appendChild(ok);
    f.panel.appendChild(pied);
    compter();
    ok.focus();
  }
  APP.masquees = { bouton: bouton, note: note, ouvrir: ouvrir, toutes: toutes, lire: lire, ouverte: () => !!f };
})();
// FIN
