// @zone equipements-vue | Appareils visibles (V2.5 étape appareils-visibles, demande du 10/12 ; règle « Appareils visibles » de .claude/rules/equipements.md ; préfixe av-) : écran
// « Appareils visibles » de Réglages (Admin) : tous les appareils des hubs (GET /api/equipements?tous=1 : equipements + invisibles), par catégorie, catégories et appareils par ordre
// alphabétique, une case par appareil, cochée = visible (coché par défaut, sauf un appareil sans capacité : sans_capacite). Enregistrer = POST /api/appareils/visibles {masques, affiches : sans capacité mais cochés} (listes complètes). Un appareil décoché n'est plus
// affiché ni commandé nulle part (le serveur le retire de toutes ses listes) ; rien n'est changé dans les hubs. Hub et éléments système (écran Hubs) : jamais dans la liste.
// Détecteur d'alarme (fuite, fumée, CO, gaz) : décoché après une confirmation (APP.confirmer). Ailleurs : APP.appareilMasque(id) (widgets, raccourcis, scènes enregistrées), d'après
// GET /api/appareils/masques lu à chaque actualisation (crochet 52). APP.appareilsVisibles {ouvrir}.
(function () {
  const el = APP.el;
  let masques = new Set(), f = null;

  function lire() {
    APP.api("GET", "/api/appareils/masques", null, (err, d) => {
      if (err || !d || !Array.isArray(d.equipements) || !Array.isArray(d.elements)) return; // précédents gardés
      const n = new Set(d.equipements.concat(d.elements)), avant = [...masques].sort().join("|");
      masques = n;
      if ([...n].sort().join("|") !== avant) APP.render();
    });
  }
  APP.surActualisation(lire, 52);
  // Appareil (équipement) ou élément (lampe, prise…) masqué
  APP.appareilMasque = (id) => masques.has(String(id));

  const ALARMES = ["fuite", "fumee", "monoxyde", "gaz"];
  const alarme = (e) => (e.capacites || []).some((c) => ALARMES.indexOf(c.cap) >= 0);
  // Aide « ? » : rubriques du guide (étape guide-reglages, guide-textes.js, fenêtre « visibles »)

  function ouvrir() {
    if (f) return;
    let aide = false, d = null, erreur = null, envoi = false;
    const coche = {};
    const fermer = () => { if (envoi || !f) return; f.root.remove(); f = null; };
    f = APP.cadre({ id: "avFenetre", ecran: { nom: "Réglages", vue: "reglages" }, titre: "Appareils visibles", corps: "av-corps", fermer, aide: () => { aide = !aide; rendre(); } });
    const pied = el("div", "fc-pied av-pied"), tout = el("button", "b-small av-tout", "Tout cocher"), ok = el("button", "b-main av-ok", "Enregistrer");
    pied.appendChild(tout); pied.appendChild(ok);
    f.panel.appendChild(pied);
    const liste = () => (d ? d.equipements.concat(d.invisibles || []) : []);
    const compter = () => { const l = liste(), n = l.filter((e) => coche[e.id]).length; ok.textContent = "Enregistrer (" + n + " sur " + l.length + ")"; };
    const nomCat = (k) => (k ? APP.cartes.libelleCategorie(k) : "Absents du hub");
    function groupes() {
      const g = {};
      liste().forEach((e) => { const k = APP.cartes.categorie(e) || ""; (g[k] = g[k] || []).push(e); });
      // Ordre alphabétique ; « Autres » (catégorie de repli) puis « Absents du hub » à la fin
      const rang = (k) => (k === "" ? 2 : k === "autres" ? 1 : 0);
      const cles = Object.keys(g).sort((a, b) => rang(a) - rang(b) || nomCat(a).localeCompare(nomCat(b), "fr"));
      return cles.map((k) => ({ k: k, l: g[k].sort((a, b) => String(a.nom).localeCompare(String(b.nom), "fr") || a.id.localeCompare(b.id)) }));
    }
    function rendre() {
      if (!f) return;
      const y = f.body.scrollTop;
      f.body.replaceChildren();
      pied.hidden = aide || !d;
      if (aide) {
        APP.guide.aide(f.body, "visibles", () => { aide = false; rendre(); });
        return;
      }
      if (!d) { f.body.appendChild(el("div", erreur ? "hb-err" : "hb-note", erreur || "Lecture des appareils…")); return; }
      f.body.appendChild(el("div", "av-entete", "Appareils connectés, visibles dans l'application :"));
      if (!d.equipements.length && !(d.invisibles || []).length) f.body.appendChild(el("div", "hb-note", "Aucun appareil : connectez un hub (Plus › Hubs)."));
      if (d.visibles_lisible === false) f.body.appendChild(el("div", "hb-err", "Choix illisible sur le serveur (appareils-masques.json) : tout est affiché, rien ne peut être enregistré."));
      groupes().forEach((g) => {
        const n = g.l.filter((e) => coche[e.id]).length;
        f.body.appendChild(el("div", "av-groupe", nomCat(g.k) + " · " + n + "/" + g.l.length));
        const grille = el("div", "av-liste");
        g.l.forEach((e) => {
          const lab = el("label", "av-case"), cb = el("input");
          cb.type = "checkbox"; cb.checked = !!coche[e.id];
          cb.setAttribute("data-id", e.id);
          cb.onchange = () => {
            if (!cb.checked && alarme(e)) {
              cb.checked = true;
              APP.confirmer({ titre: "Masquer « " + e.nom + " » ?", texte: "Cet appareil détecte une fuite, de la fumée, du CO ou du gaz. Masqué, son alarme ne sera plus signalée dans l'application : ni bandeau rouge, ni pastille. Gardez une autre alerte (sirène du détecteur, notification du hub).", ok: "Masquer", danger: true },
                () => { coche[e.id] = false; rendre(); });
              return;
            }
            coche[e.id] = cb.checked; rendre();
          };
          const t = el("span", "av-lib", e.nom || "(sans nom)");
          const p = [e.piece && e.piece.id ? e.piece.name : null, e.origine || null].filter(Boolean).join(" · ");
          t.appendChild(el("small", "", e.non_lu ? "Hub injoignable" : e.absent ? "Absent du hub" : (e.sans_capacite ? "Rien à commander ni à mesurer · " : "") + (p || "Sans pièce")));
          lab.appendChild(cb); lab.appendChild(t);
          grille.appendChild(lab);
        });
        f.body.appendChild(grille);
      });
      f.body.scrollTop = y;
      compter();
      ok.disabled = tout.disabled = envoi || d.visibles_lisible === false;
    }
    function charger() {
      APP.api("GET", "/api/equipements?tous=1", null, (err, r) => {
        if (!f) return;
        if (err || !r || !Array.isArray(r.equipements)) { erreur = err || "Lecture impossible."; rendre(); return; }
        if (APP.cartes.poserPerso) APP.cartes.poserPerso(r.categories_perso);
        const fam = (e) => e.absent || APP.cartes.famille(e) !== "hub";
        d = { equipements: r.equipements.filter(fam), invisibles: (r.invisibles || []).filter(fam), visibles_lisible: r.visibles_lisible };
        d.equipements.forEach((e) => { coche[e.id] = true; });
        d.invisibles.forEach((e) => { coche[e.id] = false; });
        rendre();
      });
    }
    tout.onclick = () => { liste().forEach((e) => { coche[e.id] = true; }); rendre(); };
    ok.onclick = () => {
      if (envoi || !d) return;
      const m = liste().filter((e) => !coche[e.id]).map((e) => e.id), affiches = liste().filter((e) => coche[e.id] && e.sans_capacite).map((e) => e.id);
      envoi = true; ok.setAttribute("aria-busy", "true"); ok.disabled = tout.disabled = true;
      APP.api("POST", "/api/appareils/visibles", { masques: m, affiches: affiches }, (err) => {
        envoi = false; ok.removeAttribute("aria-busy");
        if (err) { ok.disabled = tout.disabled = false; APP.banner(err, "warn"); return; }
        APP.banner(m.length ? (m.length > 1 ? m.length + " appareils masqués." : "1 appareil masqué.") : "Tous les appareils sont visibles.", "ok");
        APP.refresh(); // toutes les vues relues : le serveur retire les appareils masqués
        d = null; rendre(); charger();
      });
    };
    rendre();
    charger();
  }
  APP.appareilsVisibles = { ouvrir: ouvrir, ouvert: () => !!f };
})();
// FIN
