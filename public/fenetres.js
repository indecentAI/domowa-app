// @zone fenetres | Cadre unique des fenêtres (règle « Écrans et fenêtres » de .claude/rules/ui-client.md) : APP.cadre(o) -> {root, panel, head, titre, body, ics, fermer}
// (voile hb-scrim : toucher du fond, Retour d'Android et Échap ferment par o.fermer ; « × » en haut ; plein écran sur le smartphone, sauf o.petit) ; confirmation :
// APP.confirmer({titre, texte, ok, danger?, non?: {texte, fn}}, fn) : petite fenêtre centrée, jamais confirm(), prompt() ni alert() du navigateur.
// Bouton retour (étape bouton-retour, demande du 23/12) : flèche seule, UNE par écran, dans la tête, à gauche du titre, même effet que le Retour d'Android. Un sous-écran la demande en ajoutant
// APP.retour(fn) à son corps (repère invisible, rien à défaire : corps refait sans repère = plus de sous-écran) ; APP.fleche(fn) : la flèche elle-même, hors d'un cadre ; APP.croix(fn, nom?, cls?) : la croix de fermeture, même dessin.
(function () {
  const el = APP.el;
  const TRAIT = (d) => '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + d + '"/></svg>';
  const FLECHE = TRAIT("M19 12H5M11 18l-6-6 6-6"), CROIX = TRAIT("M5 5l14 14M19 5L5 19");
  function fleche(fn, cls) {
    const b = el("button", "hb-fleche" + (cls ? " " + cls : ""));
    b.type = "button"; b.innerHTML = FLECHE; b.title = "Retour"; b.setAttribute("aria-label", "Retour"); b.onclick = fn;
    return b;
  }
  function retour(fn, inactif) { const m = el("span", "hb-repere"); m.hidden = true; m.retour = fn; m.inactif = !!inactif; return m; }
  // Croix de fermeture (étape croix-fine) : même rond, même taille et même trait que la flèche
  function croix(fn, nom, cls) {
    const b = el("button", "hb-croix" + (cls ? " " + cls : ""));
    b.type = "button"; b.innerHTML = CROIX; b.title = nom || "Fermer"; b.setAttribute("aria-label", b.title); b.onclick = fn;
    return b;
  }
  APP.fleche = fleche; APP.retour = retour; APP.croix = croix; APP.CROIX = CROIX;
  // Changements non enregistrés : confirmation avant de quitter, sinon fn aussitôt
  function siModifie(modifie, fn) {
    if (modifie) confirmer({ titre: "Changements non enregistrés", texte: "Quitter sans enregistrer les changements ?", ok: "Quitter", danger: true }, fn); else fn();
  }
  APP.siModifie = siModifie;
  // Origine d'un écran : ouvert depuis une autre vue que son parent (deplace : vue d'avant dans la pile) ou depuis un autre écran (vers : {rouvrir, ori}, posé par APP.depuis)
  let suite = null, heritage = null;
  APP.depuis = function (rouvrir, ouvrir) {
    const e = document.querySelector(".hb-ecran");
    suite = { rouvrir, ori: (e && e.origine) || null };
    try { ouvrir(); } finally { suite = null; }
  };
  // o : {id?, titre, panneau? (classes du panneau), corps? (classes du corps), aide? (fn du « ? »), aideCls?, fermer (fn), fermerCls? (classe du « × »), petit? (petite fenêtre centrée),
  // large? (1000 px : sélecteur du lave-linge), tete? (zone à côté du titre, .hb-tete : pastille de pièce), voile? (classes du voile),
  // reperes? (étape fenetres-cadre : préfixe d'un ancien cadre, sc ou cj : classes de repère <p>-scrim, -panel, -head, -titre, -ics, -ic, -body, -tete posées en plus, SANS style :
  // le banc et les modules les cherchent encore ; tout le dessin est celui du cadre hb-),
  // ecran? (étape plus-ecrans : {nom, vue} : le même cadre rendu en ÉCRAN, à la place des vues, barre d'onglets visible ; ouvert depuis la vue o.ecran.vue (plus ou reglages, où l'on se
  // rend d'abord) ; flèche en haut au lieu du « × » (classe o.fermerCls gardée), même fermeture o.fermer (Retour d'Android, Échap, changement de vue), puis retour à l'écran d'où l'on
  // vient (revenir) ; un seul écran à la fois),
  // modifie? (fn : changements non enregistrés : « × », flèche, fond, Retour d'Android et onglet demandent confirmation ; o.fermer appelé par le module : jamais)}
  function cadre(o) {
    let origine = null;
    if (o.ecran) {
      origine = heritage || { deplace: false, vers: suite };
      heritage = null; suite = null;
      fermerEcrans();
      if (o.ecran.vue && APP.view !== o.ecran.vue && APP.nav && APP.nav.vue) { APP.nav.vue(o.ecran.vue); origine.deplace = true; }
    }
    const modifie = () => !!(o.modifie && o.modifie());
    const sortir = () => siModifie(modifie(), () => {
      o.fermer();
      if (!o.ecran || root.isConnected) return; // écran qui refuse (envoi en cours) : il reste
      if (origine.deplace && APP.vuePrecedente) APP.vuePrecedente();
      if (origine.vers) { heritage = origine.vers.ori; try { origine.vers.rouvrir(); } finally { heritage = null; } }
    });
    const R = (n) => o.reperes ? " " + o.reperes + "-" + n : "";
    const root = el("div", "hb-scrim" + R("scrim") + (o.ecran ? " hb-ecran" : "") + (o.petit ? " fc-voile" : "") + (o.voile ? " " + o.voile : ""));
    if (o.id) root.id = o.id;
    root.onclick = (e) => { if (e.target === root) sortir(); };
    root.modifie = modifie;
    const panel = el("div", "hb-panel" + R("panel") + (o.ecran ? " hb-ecran-p" : "") + (o.petit ? " fc-panel" : "") + (o.large ? " hb-panel-l" : "") + (o.panneau ? " " + o.panneau : ""));
    const head = el("div", "hb-head" + R("head")), ics = el("div", "hb-ics" + R("ics"));
    if (!o.ecran) { panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); }
    let fermer = null;
    const titre = el("div", "hb-titre" + R("titre"), o.titre);
    head.appendChild(titre);
    const tete = o.tete ? el("div", "hb-tete" + R("tete")) : null;
    if (tete) head.appendChild(tete);
    const ic = (t, nom, fn, cls) => { const b = el("button", "hb-ic" + R("ic") + (cls ? " " + cls : ""), t); b.title = nom; b.setAttribute("aria-label", nom); b.onclick = fn; ics.appendChild(b); return b; };
    if (o.aide) ic("?", "Aide", o.aide, o.aideCls);
    if (!o.ecran) { fermer = croix(sortir, "Fermer", "hb-ic" + R("ic") + (o.fermerCls ? " " + o.fermerCls : "")); ics.appendChild(fermer); }
    head.appendChild(ics);
    const body = el("div", "hb-body" + R("body") + (o.corps ? " " + o.corps : ""));
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel);
    // Une seule flèche : sous-écran (repère APP.retour dans le corps) : .hb-retour ; sinon écran : .hb-precedent (jamais de « × ») ; sinon fenêtre : aucune
    const fl = fleche(null), PREC = "hb-precedent" + (o.fermerCls ? " " + o.fermerCls : "");
    const majFleche = () => {
      const m = body.querySelector(".hb-repere");
      if (!m && !o.ecran) { fl.remove(); return; }
      fl.className = "hb-fleche " + (m ? "hb-retour" : PREC);
      fl.disabled = !!(m && m.inactif);
      fl.onclick = m ? () => m.retour() : sortir;
      if (fl.parentNode !== head) head.insertBefore(fl, head.firstChild);
    };
    majFleche();
    new MutationObserver(majFleche).observe(body, { childList: true, subtree: true });
    if (o.ecran) fermer = fl;
    if (o.ecran) {
      root.origine = origine;
      root.fermerEcran = () => o.fermer();
      const v = document.querySelector("body > .view"); // avant les vues : .hb-ecran ~ .view les masque (hubs.css), l'écran prend leur place
      document.body.insertBefore(root, v);
    } else document.body.appendChild(root);
    return { root, panel, head, titre, tete, body, ics, fermer, ic };
  }
  APP.cadre = cadre;
  // Écrans ouverts fermés (nouvel écran, changement de vue : crochet 4, avant les vues) ; un écran qui refuse (envoi en cours) reste
  function fermerEcrans() { document.querySelectorAll(".hb-ecran").forEach((r) => { if (r.fermerEcran) r.fermerEcran(); }); }
  APP.surVue(fermerEcrans, 4);
  // Onglet touché : l'écran ouvert se ferme (sans revenir d'où il venait), après confirmation s'il a des changements non enregistrés
  APP.quitterEcran = function (fn) {
    const e = document.querySelector(".hb-ecran");
    siModifie(!!(e && e.modifie && e.modifie()), () => { fermerEcrans(); fn(); });
  };

  // Petite fenêtre de confirmation : texte, puis Annuler (ou le second choix o.non ; « × » et Retour ne font alors rien) et le bouton d'action ; focus sur l'action (Annuler si danger), rendu à l'élément d'avant à la fermeture
  function confirmer(o, fn) {
    const avant = document.activeElement;
    let f = null;
    const fermer = () => { if (!f) return; f.root.remove(); f = null; if (avant && avant.focus && document.contains(avant)) avant.focus(); };
    f = cadre({ titre: o.titre, petit: true, fermer, fermerCls: "fc-fermer", corps: "fc-corps" });
    if (o.texte) f.body.appendChild(el("p", "fc-texte", o.texte));
    const pied = el("div", "fc-pied"), non = el("button", "b-small fc-non", o.non ? o.non.texte : "Annuler"), oui = el("button", (o.danger ? "b-warn" : "b-main") + " fc-oui", o.ok || "OK");
    non.onclick = () => { fermer(); if (o.non) o.non.fn(); };
    oui.onclick = () => { fermer(); fn(); };
    pied.appendChild(non); pied.appendChild(oui);
    f.body.appendChild(pied);
    (o.danger ? non : oui).focus();
    return f.root;
  }
  APP.confirmer = confirmer;
})();
// FIN
