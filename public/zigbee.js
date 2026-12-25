// @zone ajout | Fenêtre Zigbee de l'écran « Ajouter un appareil » (étape zigbee ; règle « Zigbee » de .claude/rules/ajout.md ; Admin) : tuile « Zigbee » déclarée par APP.ajout.fenetre
// (famille sans adresse). État de Zigbee2MQTT (GET /api/zigbee toutes les 2 s fenêtre ouverte), « Activer Zigbee » / « Désactiver Zigbee » (POST /api/zigbee/reglage), « Appairer un appareil »
// (POST /api/zigbee/appairer, 254 s, compte à rebours, « Arrêter l'appairage »), nouveaux appareils appairés (15 min) -> « Nommer et ranger » (APP.ajout.ranger). Aide « ? » : rubriques
// « zigbee » du guide.
(function () {
  const el = APP.el;
  let Z = null; // {root, body, e (dernier état), occupe, erreur, aide, t, tic}
  function fermer() { if (!Z) return; clearInterval(Z.t); clearInterval(Z.tic); Z.root.remove(); Z = null; }
  function lire() {
    if (!Z || Z.occupe) return;
    APP.api("GET", "/api/zigbee", null, (err, d) => { if (!Z || Z.occupe) return; if (err) Z.erreur = String(err); else { Z.e = d; Z.erreur = ""; } rendre(); });
  }
  function poster(url, corps) {
    Z.occupe = true; Z.erreur = ""; rendre();
    APP.api("POST", url, corps, (err, d) => { if (!Z) return; Z.occupe = false; if (err) Z.erreur = String(err); else Z.e = d; rendre(); });
  }
  function ouvrir() {
    if (!APP.admin() || Z) return;
    const f = APP.cadre({ id: "ajZigbee", titre: "Zigbee", panneau: "aj-apanel", corps: "aj-abody", fermer: () => fermer(), aide: () => { if (Z) { Z.aide = !Z.aide; rendre(); } } });
    Z = { root: f.root, body: f.body, e: null, occupe: false, erreur: "", aide: false };
    Z.t = setInterval(lire, 2000);
    Z.tic = setInterval(() => { if (Z && Z.e && Z.e.appairage_fin && !Z.aide) rendre(); }, 1000);
    rendre(); lire();
  }
  const ETATS = {
    connexion: ["hb-note", "Connexion à Zigbee2MQTT…"],
    injoignable: ["hb-err", "Zigbee2MQTT injoignable : lancez Mosquitto et Zigbee2MQTT sur cet appareil (aide « ? »)."],
    pont: ["hb-err", "Zigbee2MQTT hors ligne : vérifiez le coordinateur Zigbee (sous tension, sur le réseau)."],
  };
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; b.disabled = !!Z.occupe; return b; }
  function rendre() {
    if (!Z) return;
    const b = Z.body, e = Z.e;
    b.replaceChildren();
    if (Z.aide) { APP.guide.aide(b, "zigbee", () => { Z.aide = false; rendre(); }); return; }
    if (!e) { b.appendChild(el("div", "hb-note", "Lecture…")); if (Z.erreur) b.appendChild(APP.guide.echec(Z.erreur, "hb-err", "zigbee")); return; }
    if (!e.actif) {
      b.appendChild(el("div", "hb-note", APP.lieu("Zigbee est désactivé. Il faut un coordinateur Zigbee réseau, et Zigbee2MQTT avec Mosquitto qui tournent sur cet appareil (aide « ? »).")));
      if (e.lisible === false) b.appendChild(APP.guide.echec("Réglage Zigbee illisible : rien ne peut être enregistré.", "hb-err", "zigbee"));
      if (Z.erreur) b.appendChild(APP.guide.echec(Z.erreur, "hb-err", "zigbee"));
      b.appendChild(bouton("b-main hb-large aj-z-activer", Z.occupe ? "Activation…" : "Activer Zigbee", () => poster("/api/zigbee/reglage", { actif: true })));
      return;
    }
    if (e.etat === "pret") b.appendChild(el("div", "hb-ok", "Zigbee2MQTT prêt : " + e.appareils + (e.appareils > 1 ? " appareils." : " appareil.")));
    else { const x = ETATS[e.etat] || ETATS.connexion; b.appendChild(x[0] === "hb-err" ? APP.guide.echec(APP.lieu(x[1]), x[0], "zigbee") : el("div", x[0], APP.lieu(x[1]))); }
    const fin = e.appairage_fin ? Date.parse(e.appairage_fin) : 0, reste = Math.max(0, Math.round((fin - Date.now()) / 1000));
    if (e.etat === "pret") {
      if (reste > 0) {
        b.appendChild(el("div", "hb-etape aj-z-ouvert", "Appairage ouvert : " + Math.floor(reste / 60) + " min " + String(reste % 60).padStart(2, "0") + " s"));
        b.appendChild(el("div", "hb-note", "Mettez l'appareil en mode appairage (souvent un appui long, ou plusieurs mises sous tension) : il apparaît ci-dessous."));
        b.appendChild(bouton("b-small aj-z-arreter", "Arrêter l'appairage", () => poster("/api/zigbee/appairer", { secondes: 0 })));
      } else b.appendChild(bouton("b-main hb-large aj-z-appairer", Z.occupe ? "Ouverture…" : "Appairer un appareil", () => poster("/api/zigbee/appairer", { secondes: 254 })));
    }
    if (e.nouveaux && e.nouveaux.length) {
      b.appendChild(el("div", "hb-sec", "Nouveaux appareils"));
      e.nouveaux.forEach((d) => {
        const r = el("div", "hb-trouve aj-trouve"), s = el("span", "aj-tx");
        s.appendChild(el("span", "aj-nom", d.nom || "Appareil Zigbee"));
        s.appendChild(el("span", "aj-sous", d.modele || ""));
        r.appendChild(s);
        const k = el("button", "b-main aj-ajouter aj-z-ranger", "Nommer et ranger"); k.onclick = () => { fermer(); APP.ajout.ranger(d); }; r.appendChild(k); // une fenêtre n'en ouvre jamais une autre : celle-ci se ferme
        b.appendChild(r);
      });
    }
    if (Z.erreur) b.appendChild(APP.guide.echec(Z.erreur, "hb-err", "zigbee"));
    b.appendChild(bouton("b-small aj-z-desactiver", "Désactiver Zigbee", () => poster("/api/zigbee/reglage", { actif: false })));
  }
  if (APP.ajout && APP.ajout.fenetre) APP.ajout.fenetre("zigbee", { titre: "Zigbee", sous: "Appairage par Zigbee2MQTT", ouvrir });
})();
// FIN
