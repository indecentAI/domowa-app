// @zone pieces | Pièces dans l'accueil, le menu et la vue d'une pièce (V1.4) : GET /api/pieces/liste relu avec chaque actualisation (crochet APP.surActualisation, ordre 10) ;
// pièces sans lumière ni prise (locales ou du hub) ajoutées à l'accueil et au menu, appareils indépendants comptés (APP.nav.piecesEnPlus, menu.js) ;
// vue d'une pièce : ses appareils indépendants sont sur le plan (plan.js, appui = leur vue habituelle, clé « vue » de l'adaptateur). APP.piecesListe, APP.piecesAutres.
(function () {
  let signature = "";
  APP.piecesListe = null;
  function lire() {
    APP.api("GET", "/api/pieces/liste", null, (err, d) => {
      if (err || !d || !Array.isArray(d.pieces)) return; // liste précédente gardée
      const autres = Array.isArray(d.autres) ? d.autres : [];
      const sig = JSON.stringify([d.pieces, autres]);
      if (sig === signature) return;
      signature = sig; APP.piecesListe = d.pieces; APP.piecesAutres = autres;
      APP.render();
    });
  }
  APP.surActualisation(lire, 10);
  APP.piecesAutres = [];
  APP.nav.piecesEnPlus(() => (APP.piecesListe || []).filter((p) => p.nom).map((p) => ({ key: p.id, label: p.nom, independants: p.independants.length }))
    .concat([{ key: "none", label: "Autres", independants: APP.piecesAutres.length }]));

  // V2.4 étape piece-plan : les appareils indépendants de la pièce sont des formes du plan (plan.js : appui = leur vue) ; plus de rubrique à part.
})();
// FIN
