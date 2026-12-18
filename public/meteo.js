// @zone meteo accueil | Météo (étape meteo-source ; règle « Météo » de .claude/rules/meteo.md ; préfixe me-, meteo.css). Carte « Météo » de l'accueil (APP.homeActions, clé
// « meteo » : rangée et masquable par « Organiser » ; ajoutée dès qu'une source est réglée) : température, humidité, icône du ciel ; toucher : fenêtre « Météo » (#meFenetre,
// tout rôle) : mesures avec leur source (station ou Internet), 12 prochaines heures, 3 jours, mention Open-Meteo. Admin : « Régler » et ligne « Météo » de Plus › Réglages
// (écran) : Internet ON / OFF et position (arrondie à 0,01° par le serveur), stations locales (4 au plus, dans l'ordre de priorité). GET /api/meteo toutes les 60 s au plus
// (APP.surActualisation, ordre 58) ; GET et POST /api/meteo/reglage. Position jamais affichée hors du réglage, jamais gardée côté client.
// Étape meteo-widget : APP.meteo.widget(format) (complet, compact, tres-compact) pour les widgets d'une pièce (pieces-tuiles.js), APP.meteo.signature() (refait quand les données changent).
(function () {
  const el = APP.el;
  let d = null, sig = "", sigW = "", posee = false, lecture = false, lu = 0;
  let geoEtat = "", f = null, mode = "detail", aide = false, reg = null, brouillon = null, erreur = "", occupe = false;
  // Étape meteo-lieux (demande du 17/12 : un widget par position / ville) : lieux nommés, Internet seul ; données par lieu (GET /api/meteo/lieu/:id), lieu affiché par la fenêtre
  const dl = {};
  let vue = null, cherche = { q: "", res: null, cours: false, err: "" };
  const cur = () => (vue ? dl[vue] && dl[vue].d : d);
  const lieux = () => (d && Array.isArray(d.lieux) ? d.lieux : []);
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
      Object.keys(dl).forEach((id) => chargerLieu(id));
      signer();
      if (f && mode === "detail" && !aide) rendre();
      const s = JSON.stringify([r.configure, r.meteo.actuel.temperature, r.meteo.actuel.humidite, r.meteo.ciel, r.meteo.jour]);
      if (s === sig) return;
      sig = s;
      if (!posee) { if (!r.configure) return; posee = true; APP.homeActions(fabrique, "meteo"); return; }
      if (APP.homeRafraichir) APP.homeRafraichir();
    });
  }

  // Widgets « Météo » d'une pièce (pieces-tuiles.js) redessinés quand une donnée affichée change
  function signer() {
    const sw = JSON.stringify([d && d.configure, d && d.meteo, d && d.internet && d.internet.etat, lieux(), Object.keys(dl).map((k) => [k, dl[k].d && dl[k].d.meteo, dl[k].d && dl[k].d.internet && dl[k].d.internet.etat, dl[k].absent])]);
    if (sw !== sigW) { sigW = sw; if (APP.view === "lights") APP.render(); }
  }
  function chargerLieu(id) {
    const x = dl[id] || (dl[id] = { d: null, lecture: false, absent: false });
    if (x.lecture) return;
    x.lecture = true;
    APP.api("GET", "/api/meteo/lieu/" + encodeURIComponent(id), null, (err, r) => {
      x.lecture = false;
      if (err) { if (/introuvable/i.test(String(err))) { x.absent = true; x.d = null; } signer(); return; }
      if (!r || !r.meteo) return;
      x.d = r; x.absent = false;
      signer();
      if (f && mode === "detail" && !aide && vue === id) rendre();
    });
  }
  // Fenêtre « Météo » : détail (tout rôle) ou réglage (Admin)
  function fermer() { if (!f) return; f.root.remove(); f = null; aide = false; reg = null; brouillon = null; erreur = ""; occupe = false; vue = null; cherche = { q: "", res: null, cours: false, err: "" }; }
  function ouvrir(enReglage, lieu) {
    if (f) fermer();
    mode = enReglage ? "reglage" : "detail";
    vue = !enReglage && lieu ? lieu : null;
    if (vue) chargerLieu(vue);
    f = APP.cadre({ id: "meFenetre", titre: "Météo", panneau: "me-panel", corps: "me-body", fermer, aide: () => { aide = !aide; rendre(); },
      ...(enReglage ? { ecran: { nom: "Réglages", vue: "reglages" } } : {}) });
    if (mode === "reglage") lireReglage(); else charger(true);
    rendre();
  }
  function lireReglage() {
    APP.api("GET", "/api/meteo/reglage", null, (err, r) => {
      if (!f) return;
      if (err) erreur = err; else if (r) { reg = r; brouillon = { hub: null, actif: r.internet.actif, lat: r.internet.lat === null ? "" : nf(r.internet.lat, 2), lon: r.internet.lon === null ? "" : nf(r.internet.lon, 2), stations: r.stations.slice(), lieux: (r.lieux || []).map((x) => ({ id: x.id, nom: x.nom, lat: x.lat, lon: x.lon })) }; erreur = ""; }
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
    // Choix du lieu (lieu principal, puis les lieux nommés)
    if (lieux().length) {
      const s = el("div", "q-segs me-lieux");
      [{ id: null, nom: "Maison" }].concat(lieux()).forEach((x) => {
        const on = vue === x.id, y = el("button", "q-seg" + (on ? " sel off" : ""), x.nom);
        y.setAttribute("aria-pressed", on ? "true" : "false"); y.setAttribute("data-lieu", x.id || "");
        y.onclick = () => { vue = x.id; if (vue) chargerLieu(vue); else charger(true); rendre(); };
        s.appendChild(y);
      });
      b.appendChild(s);
    }
    if (vue && dl[vue] && dl[vue].absent) { b.appendChild(el("div", "hb-err", "Lieu météo introuvable : il a été retiré du réglage.")); return; }
    const d = cur();
    if (!d) { b.appendChild(el("div", "hb-note", "Lecture…")); return; }
    if (!d.lisible) b.appendChild(el("div", "hb-err", "Fichier meteo.json illisible : météo désactivée, réglage non modifiable (voir la sauvegarde)."));
    const m = d.meteo, a = m.actuel || {};
    if (!d.configure) b.appendChild(el("p", "hb-p", d.lieu ? "Internet OFF : ce lieu n'a pas de prévisions." + (APP.admin() ? " Touchez « Régler »." : "") : "Aucune source réglée." + (APP.admin() ? " Touchez « Régler » : stations de la maison, Internet, ou les deux." : " Un appareil Admin peut la régler.")));
    // En-tête : icône, température, ciel
    const tete = el("div", "me-tete"), ic = el("span", "me-icone", "");
    ic.innerHTML = icone(m.ciel, m.jour, 44);
    tete.appendChild(ic);
    const tt = el("div", "me-tt");
    tt.appendChild(el("div", "me-temp", a.temperature ? nf(a.temperature.valeur) + " °C" : "–"));
    tt.appendChild(el("div", "me-ciel-l", m.ciel ? m.ciel.libelle : a.temperature ? "Mesure de la maison" : ""));
    tete.appendChild(tt);
    if (APP.admin()) { const r = el("button", "b-small me-regler", "Régler"); r.onclick = () => { mode = "reglage"; aide = false; vue = null; lireReglage(); rendre(); }; tete.appendChild(r); }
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
      i.oninput = () => { brouillon[k] = i.value; if (brouillon.hub) { brouillon.hub = null; rendre(); } };
      z.appendChild(i); return z;
    };
    const pos = el("div", "me-pos");
    pos.appendChild(champ("lat", "Latitude")); pos.appendChild(champ("lon", "Longitude"));
    ci.appendChild(pos);
    // Étape meteo-position (demande du 17/12) : position de cet appareil (géolocalisation du navigateur, arrondie ici à 0,01° avant d'être montrée) ou d'un hub
    // (lue par le serveur à l'enregistrement, jamais envoyée au navigateur avant) ; rien ne part avant « Enregistrer »
    const pb = el("div", "me-posb");
    const geo = el("button", "b-small me-geo", geoEtat === "cours" ? "Recherche…" : "Position de cet appareil");
    geo.disabled = geoEtat === "cours" || !navigator.geolocation;
    geo.onclick = localiser; pb.appendChild(geo);
    (reg.hubs || []).forEach((h) => {
      const x = el("button", "b-small me-hub" + (brouillon.hub === h.id ? " sel" : ""), "Position du hub " + h.nom);
      x.setAttribute("aria-pressed", brouillon.hub === h.id ? "true" : "false");
      x.onclick = () => { brouillon.hub = brouillon.hub === h.id ? null : h.id; if (brouillon.hub) { brouillon.lat = ""; brouillon.lon = ""; } erreur = ""; rendre(); };
      pb.appendChild(x);
    });
    ci.appendChild(pb);
    if (brouillon.hub) ci.appendChild(el("p", "hb-note me-geonote", "Position du hub : lue par le serveur à l'enregistrement."));
    else if (geoEtat === "refus") ci.appendChild(el("p", "hb-note me-geonote", APP.apk && APP.apk.present ? (APP.apk.pos ? "Position refusée ou indisponible : autorisez la position de Domowa dans les réglages d'Android et activez la localisation, ou saisissez-la." : "Position indisponible dans cette version de l'application Android : mettez-la à jour, saisissez la position, ou prenez celle du hub.") : "Position refusée ou indisponible : autorisez-la dans le navigateur, ou saisissez-la."));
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
    rendreLieux(cs); // étape meteo-lieux : sous les stations (place libre en 1024 × 600)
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
  // Autres lieux (étape meteo-lieux) : un par ville, trouvée par son nom (seul le nom tapé part vers Open-Meteo, à l'appui sur « Chercher ») ; enregistrés avec le reste
  function rendreLieux(ci) {
    const max = reg.max_lieux || 6, l = brouillon.lieux;
    ci.appendChild(el("div", "hb-sec me-lsec", "Autres lieux (" + l.length + " / " + max + ")"));
    if (l.length) {
      const z = el("div", "me-lchips");
      l.forEach((x, i) => {
        const c = el("button", "b-small me-lieu", x.nom);
        c.setAttribute("aria-label", "Retirer " + x.nom);
        c.onclick = () => { l.splice(i, 1); rendre(); };
        z.appendChild(c);
      });
      ci.appendChild(z);
    }
    const fo = el("form", "me-lform"), q = el("input", "hb-in me-in me-lq"), go = el("button", "b-small me-lgo", cherche.cours ? "Recherche…" : "Chercher");
    q.type = "search"; q.id = "meVille"; q.autocomplete = "off"; q.spellcheck = false; q.placeholder = "Ville à ajouter"; q.value = cherche.q; q.maxLength = 60;
    q.setAttribute("aria-label", "Ville à ajouter");
    q.oninput = () => { cherche.q = q.value; };
    go.type = "submit"; go.disabled = cherche.cours || l.length >= max;
    fo.onsubmit = (e) => { e.preventDefault(); chercher(); };
    fo.appendChild(q); fo.appendChild(go); ci.appendChild(fo);
    if (cherche.err) ci.appendChild(el("p", "hb-note me-lerr", cherche.err));
    if (cherche.res) {
      const z = el("div", "me-lres");
      if (!cherche.res.length) z.appendChild(el("p", "hb-note", "Aucune ville trouvée."));
      cherche.res.forEach((v) => {
        const c = el("button", "b-small me-lajout", "");
        c.appendChild(el("span", "me-lnom", "+ " + v.nom));
        if (v.detail) c.appendChild(el("span", "me-ldet", v.detail));
        c.disabled = l.length >= max;
        c.onclick = () => { l.push({ nom: v.nom, lat: v.lat, lon: v.lon }); cherche = { q: "", res: null, cours: false, err: "" }; rendre(); };
        z.appendChild(c);
      });
      ci.appendChild(z);
      if (cherche.attr) ci.appendChild(el("p", "hb-note me-attr", cherche.attr));
    }
  }
  function chercher() {
    const t = cherche.q.trim();
    if (t.length < 2) { cherche.err = "Tapez au moins 2 lettres du nom de la ville."; rendre(); return; }
    cherche.cours = true; cherche.err = ""; rendre();
    APP.api("POST", "/api/meteo/villes", { q: t }, (err, r) => {
      cherche.cours = false;
      if (!f) return;
      if (err) { cherche.err = String(err); cherche.res = null; } else { cherche.res = (r && r.villes) || []; cherche.attr = r && r.attribution; }
      rendre();
      const z = document.querySelector("#meFenetre .me-lajout, #meFenetre .me-lq");
      if (z) z.focus();
    });
  }
  const corpsLieux = () => brouillon.lieux.map((x) => (x.id ? { id: x.id, nom: x.nom, lat: x.lat, lon: x.lon } : { nom: x.nom, lat: x.lat, lon: x.lon }));
  // Géolocalisation (navigateur ; écoute locale 127.0.0.1 ou HTTPS : contexte sûr) : précision réduite, arrondie à 0,01° avant tout affichage
  function localiser() {
    if (!navigator.geolocation) return;
    geoEtat = "cours"; rendre();
    navigator.geolocation.getCurrentPosition((p) => {
      geoEtat = "";
      if (!f || !brouillon) return;
      brouillon.lat = nf(Math.round(p.coords.latitude * 100) / 100, 2); brouillon.lon = nf(Math.round(p.coords.longitude * 100) / 100, 2); brouillon.hub = null; erreur = "";
      rendre();
    }, () => { geoEtat = "refus"; rendre(); }, { enableHighAccuracy: false, timeout: 15000, maximumAge: 600000 });
  }
  function enregistrer() {
    if (brouillon.hub) {
      occupe = true; erreur = ""; rendre();
      APP.api("POST", "/api/meteo/reglage", { internet: { hub: brouillon.hub, actif: brouillon.actif }, stations: brouillon.stations, lieux: corpsLieux() }, (err, r) => {
        occupe = false;
        if (!f) return;
        if (err) { erreur = err; rendre(); return; }
        reg = r; mode = "detail"; d = null; rendre(); charger(true);
      });
      return;
    }
    const lat = lireNb(brouillon.lat), lon = lireNb(brouillon.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon) || (lat === null) !== (lon === null)) { erreur = "Position invalide : deux nombres, par exemple 45,76 et 4,84."; rendre(); return; }
    if (brouillon.actif && lat === null) { erreur = "Position attendue : latitude et longitude."; rendre(); return; }
    occupe = true; erreur = ""; rendre();
    APP.api("POST", "/api/meteo/reglage", { internet: { lat, lon, actif: brouillon.actif }, stations: brouillon.stations, lieux: corpsLieux() }, (err, r) => {
      occupe = false;
      if (!f) return;
      if (err) { erreur = err; rendre(); return; }
      reg = r; mode = "detail"; d = null; rendre(); charger(true);
    });
  }
  // ---------- widgets « Météo » d'une pièce (étape meteo-widget, demande du 17/12 : complet, compact, très compact) ----------
  // Rendus par pieces-tuiles.js (genres meteo-<format>, tailles en cases : complet 4 × 4, compact 4 × 2, très compact 2 × 1) ; appui = fenêtre « Météo ».
  const FORMATS = { complet: "Complet", compact: "Compact", "tres-compact": "Très compact" };
  const span = (cls, t) => el("span", cls, t === undefined ? "" : t);
  function ic(ciel, jour, t) { const x = span("me-wi"); x.innerHTML = icone(ciel, jour, t); return x; }
  // lieu (étape meteo-lieux) : identifiant d'un lieu nommé, absent = lieu principal ; nom du lieu en tête
  const nomLieu = (lieu) => { const x = lieux().filter((y) => y.id === lieu)[0]; return x ? x.nom : ""; };
  // Étape meteo-villes : widget qui attend sa ville (o.choix) : « Maison » ou « Choisir une ville » (Admin) ; o.choisir(lieu | null) enregistre le choix dans la pièce
  function attente(format, o) {
    const adm = APP.admin(), tc = format === "tres-compact";
    const b = el(tc ? "button" : "div", "me-w me-w-" + format + " me-wattente", "");
    if (tc) { b.type = "button"; b.setAttribute("aria-label", "Météo : ville à choisir"); b.onclick = () => { if (adm) choisirVille(o.choisir); else APP.banner("Ville à choisir depuis un appareil Admin.", "warn"); }; }
    else b.setAttribute("role", "group");
    b.appendChild(ic(null, null, tc ? 24 : 28));
    const tx = span("me-wtx"); b.appendChild(tx);
    tx.appendChild(span("me-wt me-wq", tc ? "Ville ?" : "Quelle ville ?"));
    if (!tc && !adm) tx.appendChild(span("me-wsub", "À choisir depuis un appareil Admin."));
    if (!tc && adm) {
      const z = span("me-wchoix");
      const m = el("button", "b-small me-wmaison", "Maison"); m.type = "button"; m.onclick = () => o.choisir(null);
      const v = el("button", "b-small me-wville", "Choisir une ville"); v.type = "button"; v.onclick = () => choisirVille(o.choisir);
      z.appendChild(m); z.appendChild(v); b.appendChild(z);
    }
    return b;
  }
  // Fenêtre « Ville du widget » (#meChoix, Admin) : Maison, lieux déjà réglés, recherche d'une ville (POST /api/meteo/villes, puis /api/meteo/lieu) ; ouverte depuis la grille seulement
  let ch = null;
  function choisirVille(cb) {
    if (ch) ch.f.root.remove();
    const f2 = APP.cadre({ id: "meChoix", titre: "Ville du widget", panneau: "me-panel me-cpanel", corps: "me-body", fermer: () => { if (ch) ch.f.root.remove(); ch = null; }, aide: () => { ch.aide = !ch.aide; rendreChoix(); } });
    ch = { f: f2, cb, q: "", res: null, cours: false, err: "", attr: "", aide: false };
    rendreChoix();
  }
  function finChoix(id, nom) { const c = ch; if (!c) return; c.f.root.remove(); ch = null; c.cb(id, nom); }
  function rendreChoix() {
    if (!ch) return;
    const b = ch.f.body;
    b.replaceChildren();
    if (ch.aide) { APP.guide.aide(b, "meteo", () => { ch.aide = false; rendreChoix(); }); return; }
    const on = !!(d && d.internet && d.internet.actif);
    if (!on) b.appendChild(el("p", "hb-note me-coff", "Internet OFF : seule « Maison » est possible. Activez Internet dans Plus › Réglages › Météo pour une autre ville."));
    const z = el("div", "me-lchips me-clieux");
    const m = el("button", "b-small me-cmaison", "Maison"); m.onclick = () => finChoix(null); z.appendChild(m);
    lieux().forEach((x) => { const y = el("button", "b-small me-clieu", x.nom); y.setAttribute("data-lieu", x.id); y.disabled = !on; y.onclick = () => finChoix(x.id, x.nom); z.appendChild(y); });
    b.appendChild(z);
    const fo = el("form", "me-lform"), q = el("input", "hb-in me-in me-cq"), go = el("button", "b-small me-cgo", ch.cours ? "Recherche…" : "Chercher");
    q.type = "search"; q.id = "meChoixQ"; q.autocomplete = "off"; q.spellcheck = false; q.placeholder = "Autre ville"; q.maxLength = 60; q.value = ch.q; q.disabled = !on;
    q.setAttribute("aria-label", "Autre ville"); q.oninput = () => { ch.q = q.value; };
    go.type = "submit"; go.disabled = !on || ch.cours;
    fo.onsubmit = (e) => {
      e.preventDefault();
      const t = ch.q.trim();
      if (t.length < 2) { ch.err = "Tapez au moins 2 lettres du nom de la ville."; rendreChoix(); return; }
      ch.cours = true; ch.err = ""; rendreChoix();
      APP.api("POST", "/api/meteo/villes", { q: t }, (err, r) => {
        if (!ch) return;
        ch.cours = false;
        if (err) { ch.err = String(err); ch.res = null; } else { ch.res = (r && r.villes) || []; ch.attr = (r && r.attribution) || ""; }
        rendreChoix();
      });
    };
    fo.appendChild(q); fo.appendChild(go); b.appendChild(fo);
    if (ch.err) b.appendChild(el("p", "hb-note me-lerr", ch.err));
    if (ch.res) {
      const r = el("div", "me-lres");
      if (!ch.res.length) r.appendChild(el("p", "hb-note", "Aucune ville trouvée."));
      ch.res.forEach((v) => {
        const c = el("button", "b-small me-lajout me-cajout", "");
        c.appendChild(el("span", "me-lnom", v.nom)); if (v.detail) c.appendChild(el("span", "me-ldet", v.detail));
        c.disabled = ch.cours;
        c.onclick = () => {
          ch.cours = true; rendreChoix();
          APP.api("POST", "/api/meteo/lieu", { nom: v.nom, lat: v.lat, lon: v.lon }, (err, x) => {
            if (!ch) return;
            ch.cours = false;
            if (err || !x || !x.lieu) { ch.err = String(err || "Lieu non enregistré."); rendreChoix(); return; }
            charger(true); finChoix(x.lieu.id, x.lieu.nom);
          });
        };
        r.appendChild(c);
      });
      b.appendChild(r);
      if (ch.attr) b.appendChild(el("p", "hb-note me-attr", ch.attr));
    }
  }
  function widget(format, lieu, o) {
    if (o && o.choix && o.choisir) return attente(format, o);
    const x = lieu ? dl[lieu] : null;
    if (lieu && !x) chargerLieu(lieu);
    const d = lieu ? x && x.d : APP_D(), nom = lieu ? (d && d.lieu && d.lieu.nom) || nomLieu(lieu) : "";
    const b = el("button", "me-w me-w-" + format, ""), m = d && d.meteo, a = (m && m.actuel) || {};
    b.type = "button"; b.onclick = () => ouvrir(false, lieu);
    if (lieu) b.setAttribute("data-lieu", lieu);
    const t = a.temperature ? nf(a.temperature.valeur) + " °C" : "–";
    b.setAttribute("aria-label", "Météo" + (nom ? " " + nom : "") + " : " + (d && d.configure ? t + (m.ciel ? ", " + m.ciel.libelle : "") : lieu && x && x.absent ? "lieu introuvable" : "aucune source réglée"));
    if (!d || !d.configure) {
      b.appendChild(ic(null, null, format === "tres-compact" ? 24 : 28));
      b.appendChild(span("me-wvide", lieu && x && x.absent ? "Lieu météo introuvable" : !d ? "Lecture…" : lieu ? (nom || "Météo") + " : Internet OFF" : format === "tres-compact" ? "Météo" : "Météo : aucune source réglée"));
      return b;
    }
    const ligne = (cls) => { const l = span(cls); b.appendChild(l); return l; };
    if (format === "tres-compact") {
      b.appendChild(ic(m.ciel, m.jour, 28));
      const tx = ligne("me-wtx");
      tx.appendChild(span("me-wt", t));
      tx.appendChild(span("me-wsub", nom || (a.humidite ? nf(a.humidite.valeur, 0) + " %" : m.ciel ? m.ciel.libelle : "")));
      return b;
    }
    // Tête : icône, température, ciel et une ligne de mesures
    const h = ligne("me-wtete");
    h.appendChild(ic(m.ciel, m.jour, format === "complet" ? 40 : 34));
    const tx = span("me-wtx"); h.appendChild(tx);
    tx.appendChild(span("me-wt", t));
    const sous = [nom, m.ciel ? m.ciel.libelle : "", a.humidite ? nf(a.humidite.valeur, 0) + " %" : "", format === "compact" && a.vent ? nf(a.vent.valeur, 0) + " km/h " + (a.direction ? dir(a.direction.valeur) : "") : ""].filter(Boolean);
    tx.appendChild(span("me-wsub", sous.join(" · ")));
    if (format === "complet") {
      const g = ligne("me-wmes");
      [["ressentie", "Ressentie"], ["vent", "Vent"], ["precipitation", "Pluie"], ["pression", "Pression"]].forEach((k) => {
        if (!a[k[0]]) return;
        const c = span("me-wm");
        c.appendChild(span("me-wml", k[1]));
        c.appendChild(span("me-wmv", nf(a[k[0]].valeur, k[0] === "pression" ? 0 : 1) + UNITES[k[0]] + (k[0] === "vent" && a.direction ? " " + dir(a.direction.valeur) : "")));
        g.appendChild(c);
      });
      if (m.heures && m.heures.length) {
        const hh = ligne("me-wheures");
        m.heures.slice(0, 6).forEach((x) => { const c = span("me-wh"); c.appendChild(span("me-wml", heure(x.t))); c.appendChild(ic(x.ciel, null, 20)); c.appendChild(span("me-wmv", nf(x.temperature, 0) + "°")); hh.appendChild(c); });
      }
    }
    if (m.jours && m.jours.length) {
      const jj = ligne("me-wjours");
      m.jours.forEach((x, n) => { const c = span("me-wj"); c.appendChild(span("me-wml", jourDe(x.date, n))); c.appendChild(ic(x.ciel, null, 20)); c.appendChild(span("me-wmv", nf(x.min, 0) + "° / " + nf(x.max, 0) + "°")); jj.appendChild(c); });
    }
    if (format === "complet") {
      const src = a.temperature && a.temperature.source === "station" ? (a.temperature.station || "Station") : d.internet && d.internet.actif ? "Internet" : "";
      if (src) ligne("me-wsrc").textContent = "Température : " + src;
    }
    return b;
  }
  APP.surActualisation(() => charger(false), 58);
  function APP_D() { return d; }
  APP.meteo = { choisirVille, ouvrir: (lieu) => ouvrir(false, lieu), reglages: () => ouvrir(true), charger: () => charger(true), icone, widget, FORMATS, lieux, signature: () => sigW };
  charger(true);
})();
// FIN
