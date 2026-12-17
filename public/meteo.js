// @zone meteo accueil | Météo (étape meteo-source ; règle « Météo » de .claude/rules/meteo.md ; préfixe me-, meteo.css). Carte « Météo » de l'accueil (APP.homeActions, clé
// « meteo » : rangée et masquable par « Organiser » ; ajoutée dès qu'une source est réglée) : température, humidité, icône du ciel ; toucher : fenêtre « Météo » (#meFenetre,
// tout rôle) : mesures avec leur source (station ou Internet), 12 prochaines heures, 3 jours, mention Open-Meteo. Admin : « Régler » et ligne « Météo » de Plus › Réglages
// (écran) : Internet ON / OFF et position (arrondie à 0,01° par le serveur), stations locales (4 au plus, dans l'ordre de priorité). GET /api/meteo toutes les 60 s au plus
// (APP.surActualisation, ordre 58) ; GET et POST /api/meteo/reglage. Position jamais affichée hors du réglage, jamais gardée côté client.
(function () {
  const el = APP.el;
  let d = null, sig = "", posee = false, lecture = false, lu = 0;
  let f = null, mode = "detail", aide = false, reg = null, brouillon = null, erreur = "", occupe = false;
  // Nombre à la française (1 décimale au plus)
  const nf = (v, dec) => { if (typeof v !== "number" || !isFinite(v)) return "–"; const p = Math.pow(10, dec === undefined ? 1 : dec); return String(Math.round(v * p) / p).replace(".", ","); };
  const DIRS = ["N", "NE", "E", "SE", "S", "SO", "O", "NO"];
  const dir = (deg) => (typeof deg === "number" ? DIRS[Math.round(((deg % 360) + 360) % 360 / 45) % 8] : "");
  // Icônes du ciel (trait, currentColor) : groupe rendu par le serveur ; nuit : lune pour soleil
  const P = {
    soleil: '<circle cx="12" cy="12" r="4.5"/><path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M4.9 19.1l1.8-1.8M17.3 6.7l1.8-1.8"/>',
    lune: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
    nuage: '<path d="M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 10.5 3.8 3.8 0 0 0 7 18z"/>',
    eclaircie: '<circle cx="8" cy="8" r="3"/><path d="M8 2v1.5M2 8h1.5M3.8 3.8l1 1M12.2 3.8l-1 1"/><path d="M9 20h9a3.5 3.5 0 0 0 .4-7A5.5 5.5 0 0 0 8 13.5 3.3 3.3 0 0 0 9 20z"/>',
    brouillard: '<path d="M4 9h16M3 13h18M5 17h14"/>',
    pluie: '<path d="M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 7.5 3.8 3.8 0 0 0 7 15z"/><path d="M8 18l-1 3M12 18l-1 3M16 18l-1 3"/>',
    neige: '<path d="M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 7.5 3.8 3.8 0 0 0 7 15z"/><path d="M8 19h.01M12 20h.01M16 19h.01M10 22h.01M14 22h.01"/>',
    orage: '<path d="M7 15h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 7.5 3.8 3.8 0 0 0 7 15z"/><path d="M12.5 15l-2 3.5h3L11.5 22"/>',
    thermo: '<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>',
  };
  function icone(ciel, jour, t) {
    let k = ciel && ciel.icone && P[ciel.icone] ? ciel.icone : "thermo";
    if (k === "soleil" && jour === false) k = "lune";
    const s = t || 22;
    return '<svg width="' + s + '" height="' + s + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + P[k] + "</svg>";
  }
  const val = (k) => (d && d.meteo && d.meteo.actuel && d.meteo.actuel[k] ? d.meteo.actuel[k].valeur : null);
  function resume() {
    const t = val("temperature"), h = val("humidite"), l = [];
    if (t !== null) l.push(nf(t) + " °C");
    if (h !== null) l.push(nf(h, 0) + " %");
    if (!l.length) return d && d.internet && d.internet.etat === "attente" ? "Lecture…" : "Aucune mesure";
    return l.join(" · ");
  }
  // Carte de l'accueil (forme des cartes à favoris : nom, résumé, une icône)
  function fabrique() {
    const m = d && d.meteo, ciel = m && m.ciel;
    const r = APP.homeFavoris({ nom: "Météo", compte: resume(), ouvrir: () => ouvrir(), favoris: [{ icone: icone(ciel, m && m.jour), titre: ciel ? ciel.libelle : "Météo", clic: () => ouvrir() }] });
    r.carte.classList.add("me-carte"); r.boutons[0].classList.add("me-ciel");
    return r.w;
  }
  function charger(force) {
    if (lecture || (!force && Date.now() - lu < 60000)) return;
    lecture = true;
    APP.api("GET", "/api/meteo", null, (err, r) => {
      lecture = false;
      if (err || !r || !r.meteo) return; // serveur ancien ou panne : carte inchangée
      lu = Date.now();
      d = r;
      if (f && mode === "detail" && !aide) rendre();
      const s = JSON.stringify([r.configure, r.meteo.actuel.temperature, r.meteo.actuel.humidite, r.meteo.ciel, r.meteo.jour]);
      if (s === sig) return;
      sig = s;
      if (!posee) { if (!r.configure) return; posee = true; APP.homeActions(fabrique, "meteo"); return; }
      if (APP.homeRafraichir) APP.homeRafraichir();
    });
  }

  // Fenêtre « Météo » : détail (tout rôle) ou réglage (Admin)
  function fermer() { if (!f) return; f.root.remove(); f = null; aide = false; reg = null; brouillon = null; erreur = ""; occupe = false; }
  function ouvrir(enReglage) {
    if (f) fermer();
    mode = enReglage ? "reglage" : "detail";
    f = APP.cadre({ id: "meFenetre", titre: "Météo", panneau: "me-panel", corps: "me-body", fermer, aide: () => { aide = !aide; rendre(); },
      ...(enReglage ? { ecran: { nom: "Réglages", vue: "reglages" } } : {}) });
    if (mode === "reglage") lireReglage(); else charger(true);
    rendre();
  }
  function lireReglage() {
    APP.api("GET", "/api/meteo/reglage", null, (err, r) => {
      if (!f) return;
      if (err) erreur = err; else if (r) { reg = r; brouillon = { actif: r.internet.actif, lat: r.internet.lat === null ? "" : nf(r.internet.lat, 2), lon: r.internet.lon === null ? "" : nf(r.internet.lon, 2), stations: r.stations.slice() }; erreur = ""; }
      rendre();
    });
  }
  function rendre() {
    if (!f) return;
    const b = f.body;
    b.replaceChildren();
    if (aide) { APP.guide.aide(b, "meteo", () => { aide = false; rendre(); }); return; }
    if (mode === "reglage") { rendreReglage(b); return; }
    rendreDetail(b);
  }
  const SOURCES = { temperature: "Température", humidite: "Humidité", ressentie: "Ressentie", vent: "Vent", rafales: "Rafales", pression: "Pression", precipitation: "Pluie", lux: "Luminosité" };
  const UNITES = { temperature: " °C", humidite: " %", ressentie: " °C", vent: " km/h", rafales: " km/h", pression: " hPa", precipitation: " mm", lux: " lx" };
  const heure = (t) => String(t).slice(11, 13) + " h";
  const JOURS = ["Dim.", "Lun.", "Mar.", "Mer.", "Jeu.", "Ven.", "Sam."];
  const jourDe = (s, i) => (i === 0 ? "Aujourd'hui" : i === 1 ? "Demain" : JOURS[new Date(s + "T12:00:00").getDay()]);
  function rendreDetail(b) {
    if (!d) { b.appendChild(el("div", "hb-note", "Lecture…")); return; }
    if (!d.lisible) b.appendChild(el("div", "hb-err", "Fichier meteo.json illisible : météo désactivée, réglage non modifiable (voir la sauvegarde)."));
    const m = d.meteo, a = m.actuel || {};
    if (!d.configure) b.appendChild(el("p", "hb-p", "Aucune source réglée." + (APP.admin() ? " Touchez « Régler » : stations de la maison, Internet, ou les deux." : " Un appareil Admin peut la régler.")));
    // En-tête : icône, température, ciel
    const tete = el("div", "me-tete"), ic = el("span", "me-icone", "");
    ic.innerHTML = icone(m.ciel, m.jour, 44);
    tete.appendChild(ic);
    const tt = el("div", "me-tt");
    tt.appendChild(el("div", "me-temp", a.temperature ? nf(a.temperature.valeur) + " °C" : "–"));
    tt.appendChild(el("div", "me-ciel-l", m.ciel ? m.ciel.libelle : a.temperature ? "Mesure de la maison" : ""));
    tete.appendChild(tt);
    if (APP.admin()) { const r = el("button", "b-small me-regler", "Régler"); r.onclick = () => { mode = "reglage"; aide = false; lireReglage(); rendre(); }; tete.appendChild(r); }
    b.appendChild(tete);
    // Mesures et leur source
    const g = el("div", "me-mesures");
    Object.keys(SOURCES).forEach((k) => {
      if (!a[k] || k === "temperature") return;
      const l = el("div", "me-mes");
      l.setAttribute("data-mesure", k);
      l.appendChild(el("span", "me-lib", SOURCES[k]));
      l.appendChild(el("span", "me-val", nf(a[k].valeur, k === "humidite" || k === "pression" || k === "lux" ? 0 : 1) + UNITES[k] + (k === "vent" && a.direction ? " " + dir(a.direction.valeur) : "")));
      l.appendChild(el("span", "me-src" + (a[k].source === "station" ? " st" : ""), a[k].source === "station" ? a[k].station || "Station" : "Internet"));
      g.appendChild(l);
    });
    if (a.temperature) { const l = el("div", "me-mes"); l.setAttribute("data-mesure", "temperature"); l.appendChild(el("span", "me-lib", "Température")); l.appendChild(el("span", "me-val", nf(a.temperature.valeur) + " °C")); l.appendChild(el("span", "me-src" + (a.temperature.source === "station" ? " st" : ""), a.temperature.source === "station" ? a.temperature.station || "Station" : "Internet")); g.insertBefore(l, g.firstChild); }
    if (g.childNodes.length) b.appendChild(g);
    // Prévisions (Internet)
    if (m.heures && m.heures.length) {
      b.appendChild(el("div", "hb-sec", "Prochaines heures"));
      const h = el("div", "me-heures");
      m.heures.forEach((x) => {
        const c = el("div", "me-h"), i = el("span", "me-hi", "");
        i.innerHTML = icone(x.ciel, null, 22);
        c.appendChild(el("span", "me-hh", heure(x.t))); c.appendChild(i);
        c.appendChild(el("span", "me-ht", nf(x.temperature, 0) + "°"));
        c.appendChild(el("span", "me-hp", x.pluie_prob ? nf(x.pluie_prob, 0) + " %" : ""));
        h.appendChild(c);
      });
      b.appendChild(h);
    }
    if (m.jours && m.jours.length) {
      const j = el("div", "me-jours");
      m.jours.forEach((x, n) => {
        const c = el("div", "me-j"), i = el("span", "me-hi", "");
        i.innerHTML = icone(x.ciel, null, 28);
        c.appendChild(el("span", "me-jn", jourDe(x.date, n))); c.appendChild(i);
        c.appendChild(el("span", "me-jt", nf(x.min, 0) + "° / " + nf(x.max, 0) + "°"));
        c.appendChild(el("span", "me-hp", x.ciel ? x.ciel.libelle : ""));
        j.appendChild(c);
      });
      b.appendChild(j);
    }
    // État des sources
    const etat = [];
    const net = d.internet || {};
    if (net.actif) etat.push(net.etat === "panne" ? "Internet : " + (net.motif || "injoignable") : net.etat === "ancien" ? "Internet : dernières données (" + (net.motif || "injoignable") + ")" : net.etat === "attente" ? "Internet : lecture en cours" : "");
    (d.stations || []).forEach((s) => { if (s.absente) etat.push("Station introuvable (retirée ou masquée)"); else if (!s.joignable) etat.push(s.nom + " : injoignable"); });
    etat.filter(Boolean).forEach((t) => b.appendChild(el("div", "hb-note me-etat", t)));
    if (net.attribution) b.appendChild(el("div", "hb-note me-attr", net.attribution));
  }
  // Réglage (Admin)
  const lireNb = (s) => { const t = String(s).trim().replace(",", "."); return t === "" ? null : /^-?\d{1,3}(\.\d+)?$/.test(t) ? Number(t) : NaN; };
  function rendreReglage(b) {
    if (erreur) b.appendChild(el("div", "hb-err", erreur));
    if (!reg || !brouillon) { b.appendChild(el("div", "hb-note", "Lecture…")); return; }
    if (!reg.lisible) b.appendChild(el("div", "hb-err", "Fichier meteo.json illisible : rien ne peut être enregistré (voir la sauvegarde)."));
    const w = el("div", "me-reg");
    // Colonne Internet
    const ci = el("div", "me-col");
    ci.appendChild(el("div", "hb-sec", "Internet (Open-Meteo)"));
    const s = el("div", "q-segs me-segs");
    [false, true].forEach((on) => {
      const x = el("button", "q-seg" + (brouillon.actif === on ? " sel " + (on ? "on" : "off") : ""), on ? "ON" : "OFF");
      x.setAttribute("aria-pressed", brouillon.actif === on ? "true" : "false");
      x.onclick = () => { brouillon.actif = on; rendre(); };
      s.appendChild(x);
    });
    ci.appendChild(s);
    const champ = (k, lib) => {
      const z = el("label", "me-champ"), i = el("input", "hb-in me-in");
      z.appendChild(el("span", "hb-lab", lib));
      i.type = "text"; i.inputMode = "decimal"; i.autocomplete = "off"; i.spellcheck = false; i.value = brouillon[k]; i.id = k === "lat" ? "meLat" : "meLon";
      i.placeholder = k === "lat" ? "ex. 45,76" : "ex. 4,84";
      i.oninput = () => { brouillon[k] = i.value; };
      z.appendChild(i); return z;
    };
    const pos = el("div", "me-pos");
    pos.appendChild(champ("lat", "Latitude")); pos.appendChild(champ("lon", "Longitude"));
    ci.appendChild(pos);
    ci.appendChild(el("p", "hb-note", "Seule la position, arrondie à 1 km environ, part vers Open-Meteo, toutes les 15 minutes au plus. Prévisions : Internet seulement."));
    w.appendChild(ci);
    // Colonne stations
    const cs = el("div", "me-col");
    cs.appendChild(el("div", "hb-sec", "Stations de la maison (" + brouillon.stations.length + " / " + reg.max_stations + ")"));
    const l = el("div", "me-stations");
    if (!reg.candidats.length) l.appendChild(el("p", "hb-note", "Aucun appareil ne mesure la température ou l'humidité. Ajoutez un capteur extérieur, puis revenez ici."));
    // Stations choisies d'abord (ordre de priorité), puis les autres
    const ordre = brouillon.stations.map((id) => reg.candidats.find((c) => c.id === id) || { id, nom: "Station introuvable", origine: "", piece: "", mesures: {}, absente: true })
      .concat(reg.candidats.filter((c) => brouillon.stations.indexOf(c.id) < 0));
    ordre.forEach((c) => {
      const n = brouillon.stations.indexOf(c.id), x = el("button", "me-st" + (n >= 0 ? " sel" : ""), "");
      x.setAttribute("aria-pressed", n >= 0 ? "true" : "false"); x.setAttribute("data-id", c.id);
      x.appendChild(el("span", "me-stn", n >= 0 ? String(n + 1) : ""));
      const t = el("span", "me-stt", "");
      t.appendChild(el("span", "me-stnom", c.nom));
      const v = [];
      if (c.mesures && typeof c.mesures.temperature === "number") v.push(nf(c.mesures.temperature) + " °C");
      if (c.mesures && typeof c.mesures.humidite === "number") v.push(nf(c.mesures.humidite, 0) + " %");
      t.appendChild(el("span", "me-stinfo", [c.origine, c.piece].filter(Boolean).concat(v).join(" · ") || (c.absente ? "Retirée ou masquée" : "")));
      x.appendChild(t);
      x.disabled = n < 0 && brouillon.stations.length >= reg.max_stations;
      x.onclick = () => { if (n >= 0) brouillon.stations.splice(n, 1); else brouillon.stations.push(c.id); rendre(); };
      l.appendChild(x);
    });
    cs.appendChild(l);
    cs.appendChild(el("p", "hb-note", "Une mesure de la station n° 1 l'emporte, puis n° 2… ; Internet complète le reste."));
    w.appendChild(cs);
    b.appendChild(w);
    const pied = el("div", "me-pied");
    const ret = el("button", "b-small me-detail", "Voir la météo");
    ret.onclick = () => { mode = "detail"; erreur = ""; charger(true); rendre(); };
    const ok = el("button", "b-main me-ok", occupe ? "Enregistrement…" : "Enregistrer");
    ok.disabled = occupe || !reg.lisible;
    ok.onclick = enregistrer;
    pied.appendChild(ret); pied.appendChild(ok);
    b.appendChild(pied);
  }
  function enregistrer() {
    const lat = lireNb(brouillon.lat), lon = lireNb(brouillon.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon) || (lat === null) !== (lon === null)) { erreur = "Position invalide : deux nombres, par exemple 45,76 et 4,84."; rendre(); return; }
    if (brouillon.actif && lat === null) { erreur = "Position attendue : latitude et longitude."; rendre(); return; }
    occupe = true; erreur = ""; rendre();
    APP.api("POST", "/api/meteo/reglage", { internet: { lat, lon, actif: brouillon.actif }, stations: brouillon.stations }, (err, r) => {
      occupe = false;
      if (!f) return;
      if (err) { erreur = err; rendre(); return; }
      reg = r; mode = "detail"; d = null; rendre(); charger(true);
    });
  }
  APP.surActualisation(() => charger(false), 58);
  APP.meteo = { ouvrir: () => ouvrir(false), reglages: () => ouvrir(true), charger: () => charger(true), icone };
  charger(true);
})();
// FIN
