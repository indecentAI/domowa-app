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
      const geres = Array.isArray(d.geres) ? d.geres : []; // V2.6 étape zones-ha : appareils que le hub range lui-même (pastille « Ranger » d'un équipement)
      const sig = JSON.stringify([d.pieces, autres, geres]);
      if (sig === signature) return;
      signature = sig; APP.piecesListe = d.pieces; APP.piecesAutres = autres; APP.piecesGeres = geres;
      APP.render();
    });
  }
  APP.surActualisation(lire, 10);
  APP.piecesAutres = []; APP.piecesGeres = [];
  // ids : identifiants des appareils indépendants, pour que menu.js ne recompte pas ceux qui sont déjà une lampe, une prise ou un équipement (correction compte-pieces)
  const ids = (l) => (l || []).map((a) => a.id);
  APP.nav.piecesEnPlus(() => (APP.piecesListe || []).filter((p) => p.nom).map((p) => ({ key: p.id, label: p.nom, independants: p.independants.length, ids: ids(p.independants) }))
    .concat([{ key: "none", label: "Autres", independants: APP.piecesAutres.length, ids: ids(APP.piecesAutres) }]));

  // V2.4 étape piece-plan : les appareils indépendants de la pièce sont des formes du plan (plan.js : appui = leur vue) ; plus de rubrique à part.
})();
// FIN
