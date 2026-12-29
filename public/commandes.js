// @zone socle | Réglage de lampes et prises : APP.applyLights(ids, st, msgOk, fin) (POST /api/lights/apply ; montré dès l'appui et vérifié par prevision.js ; fin() à la réponse). Un nouvel appui n'attend pas la réponse du précédent.
(function () {
  APP.applyLights = function (ids, st, okMsg, fin) {
    if (st.level !== undefined || st.mode !== undefined) ids = ids.filter(function (id) { var d = APP.find(APP.devices, id); return d && d.kind === "light"; });
    if (!ids.length) { APP.banner("Sélectionne d’abord au moins une lumière.", "warn"); return; }
    APP.api("POST", "/api/lights/apply", { ids: ids, settings: st }, function (err, r) {
      if (err && !(r && r.failed)) { APP.banner(err, "err"); APP.refresh(); }
      else { APP.bilan(r, okMsg); APP.render(); }
      if (fin) fin();
    });
  };
})();
// FIN
