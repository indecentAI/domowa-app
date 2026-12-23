// @zone fenetres | Cadre unique des fenêtres (règle « Écrans et fenêtres » de .claude/rules/ui-client.md) : APP.cadre(o) -> {root, panel, head, titre, body, ics, fermer}
// (voile hb-scrim : toucher du fond, Retour d'Android et Échap ferment par o.fermer ; « × » en haut ; plein écran sur le smartphone, sauf o.petit) ; confirmation :
// APP.confirmer({titre, texte, ok, danger?}, fn) : petite fenêtre centrée, jamais confirm(), prompt() ni alert() du navigateur.
(function () {
  const el = APP.el;
  // o : {id?, titre, panneau? (classes du panneau), corps? (classes du corps), aide? (fn du « ? »), aideCls?, fermer (fn), fermerCls? (classe du « × »), petit? (petite fenêtre centrée),
  // large? (1000 px : sélecteur du lave-linge), tete? (zone à côté du titre, .hb-tete : pastille de pièce), voile? (classes du voile),
  // reperes? (étape fenetres-cadre : préfixe d'un ancien cadre, sc ou cj : classes de repère <p>-scrim, -panel, -head, -titre, -ics, -ic, -body, -tete posées en plus, SANS style :
  // le banc et les modules les cherchent encore ; tout le dessin est celui du cadre hb-),
  // ecran? (étape plus-ecrans : {nom, vue} : le même cadre rendu en ÉCRAN, à la place des vues, barre d'onglets visible ; ouvert depuis la vue o.ecran.vue (plus ou reglages, où l'on se
  // rend d'abord) ; « ← nom » en haut au lieu du « × » (classe o.fermerCls gardée), même fermeture o.fermer (Retour d'Android, Échap, changement de vue) ; un seul écran à la fois)}
  function cadre(o) {
    if (o.ecran) {
      fermerEcrans();
      if (o.ecran.vue && APP.view !== o.ecran.vue && APP.nav && APP.nav.vue) APP.nav.vue(o.ecran.vue);
    }
    const R = (n) => o.reperes ? " " + o.reperes + "-" + n : "";
    const root = el("div", "hb-scrim" + R("scrim") + (o.ecran ? " hb-ecran" : "") + (o.petit ? " fc-voile" : "") + (o.voile ? " " + o.voile : ""));
    if (o.id) root.id = o.id;
    root.onclick = (e) => { if (e.target === root) o.fermer(); };
    const panel = el("div", "hb-panel" + R("panel") + (o.ecran ? " hb-ecran-p" : "") + (o.petit ? " fc-panel" : "") + (o.large ? " hb-panel-l" : "") + (o.panneau ? " " + o.panneau : ""));
    const head = el("div", "hb-head" + R("head")), ics = el("div", "hb-ics" + R("ics"));
    if (!o.ecran) { panel.setAttribute("role", "dialog"); panel.setAttribute("aria-modal", "true"); }
    let fermer = null;
    if (o.ecran) { // écran : « ← <parent> » en tête, jamais de « × »
      fermer = el("button", "b-small hb-precedent" + (o.fermerCls ? " " + o.fermerCls : ""), "← " + o.ecran.nom);
      fermer.setAttribute("aria-label", "Retour à " + o.ecran.nom); fermer.onclick = () => o.fermer();
      head.appendChild(fermer);
    }
    const titre = el("div", "hb-titre" + R("titre"), o.titre);
    head.appendChild(titre);
    const tete = o.tete ? el("div", "hb-tete" + R("tete")) : null;
    if (tete) head.appendChild(tete);
    const ic = (t, nom, fn, cls) => { const b = el("button", "hb-ic" + R("ic") + (cls ? " " + cls : ""), t); b.title = nom; b.setAttribute("aria-label", nom); b.onclick = fn; ics.appendChild(b); return b; };
    if (o.aide) ic("?", "Aide", o.aide, o.aideCls);
    if (!o.ecran) fermer = ic("×", "Fermer", () => o.fermer(), o.fermerCls);
    head.appendChild(ics);
    const body = el("div", "hb-body" + R("body") + (o.corps ? " " + o.corps : ""));
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel);
    if (o.ecran) {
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

  // Petite fenêtre de confirmation : texte, puis Annuler et le bouton d'action ; focus sur l'action (Annuler si danger), rendu à l'élément d'avant à la fermeture
  function confirmer(o, fn) {
    const avant = document.activeElement;
    let f = null;
    const fermer = () => { if (!f) return; f.root.remove(); f = null; if (avant && avant.focus && document.contains(avant)) avant.focus(); };
    f = cadre({ titre: o.titre, petit: true, fermer, fermerCls: "fc-fermer", corps: "fc-corps" });
    if (o.texte) f.body.appendChild(el("p", "fc-texte", o.texte));
    const pied = el("div", "fc-pied"), non = el("button", "b-small fc-non", "Annuler"), oui = el("button", (o.danger ? "b-warn" : "b-main") + " fc-oui", o.ok || "OK");
    non.onclick = fermer;
    oui.onclick = () => { fermer(); fn(); };
    pied.appendChild(non); pied.appendChild(oui);
    f.body.appendChild(pied);
    (o.danger ? non : oui).focus();
    return f.root;
  }
  APP.confirmer = confirmer;
})();
// FIN
