// @zone socle | Commandes des lampes et prises, affichage immédiat (crochet APP.surRequete 10 d'app.js ; règle « Commandes immédiates » de .claude/rules/ui-client.md) : un POST connu est montré dès l'appui et le reste jusqu'à ce que l'appareil rende l'état demandé ; sinon alerte et état réel.
// Règle : APP.prevoir(/regex de l'url/, function (m, corps) { return [{id, st}] ou null; }) ; /api/devices/:id/cmd {set} est prévue d'office. APP.recevoir(liste) : toute liste d'appareils lue du serveur y passe (jamais APP.devices = …).
// APP.bilan(réponse, msgOk) : bandeau vert si tout est déjà confirmé. APP.lampes {prevoir, conforme, etat} : pures (essais unitaires).
(function () {
  "use strict";
  // Abandon : refus du serveur ; état demandé absent LIMITE_MS après l'appui ; autre état rendu, le même depuis STABLE_MS (une lampe en plein fondu change encore)
  const LIMITE_MS = 10000, RELIRE_MS = 2000, STABLE_MS = 3000;
  const ecartTeinte = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };
  const borne = (v, a, b) => Math.min(typeof b === "number" ? b : v, Math.max(typeof a === "number" ? a : v, v));

  // Appareil tel qu'il sera affiché (copie marquée prevu: true)
  function prevoir(d, st) {
    const n = Object.assign({}, d, { prevu: true });
    if (st.on !== undefined) n.isOn = st.on;
    if (d.kind !== "light" || st.on === false) return n;
    if (st.level !== undefined && d.canDim) n.level = st.level;
    if (st.mode === "color" && d.canColor) { n.colorMode = "color"; n.hue = st.hue; n.sat = st.sat; }
    else if (st.mode === "temperature" && d.canTemp) { n.colorMode = "temperature"; n.temp = st.kelvin; }
    return n;
  }
  // L'appareil est-il dans l'état demandé ? Écarts d'arrondi du hub admis ; un réglage qu'il n'a pas ne compte pas ; OFF : le reste non plus
  function conforme(d, st) {
    if (st.on !== undefined && d.isOn !== st.on) return false;
    if (d.kind !== "light" || st.on === false) return true;
    if (st.level !== undefined && d.canDim && (typeof d.level !== "number" || Math.abs(d.level - st.level) > 3)) return false;
    if (st.mode === "color" && d.canColor) return d.colorMode === "color" && typeof d.hue === "number" && typeof d.sat === "number" && ecartTeinte(d.hue, st.hue) <= 4 && Math.abs(d.sat - st.sat) <= 0.06;
    if (st.mode === "temperature" && d.canTemp) return d.colorMode === "temperature" && typeof d.temp === "number" && Math.abs(d.temp - borne(st.kelvin, d.tempLo, d.tempHi)) <= 100;
    return true;
  }
  const empreinte = (d) => [d.isOn, d.level, d.colorMode, d.hue, d.sat, d.temp, d.reachable].join("|");
  // État réel en quelques mots, pour l'alerte (avant : état lu à l'appui ; st : état demandé)
  function etat(d, avant, st) {
    if (d.reachable === false) return "injoignable";
    const on = d.isOn === true, niveau = on && d.kind === "light" && typeof d.level === "number";
    const autre = on && st.mode && (st.level === undefined || !niveau || Math.abs(d.level - st.level) <= 3) ? ", autre couleur" : "";
    return (empreinte(d) === avant ? "toujours " : "état rendu : ") + (on ? "ON" + (niveau ? " à " + Math.round(d.level) + " %" : "") + autre : "OFF");
  }

  // Dernière commande de chaque appareil, tant qu'il ne l'a pas confirmée : {st, cmd, lu (dernier état lu), avant, limite, envoi (réponse attendue), vu, vuA}
  const attentes = {}, bilans = new WeakMap();
  let relecture = null, plusTard = null;
  function adopter(d, t, perdus) {
    const a = attentes[d.id];
    if (!a) return d;
    a.lu = d;
    if (a.envoi) return prevoir(d, a.st); // avant la réponse, une lecture peut dater d'avant la commande
    if (!conforme(d, a.st)) {
      const e = empreinte(d);
      if (e !== a.vu) { a.vu = e; a.vuA = t; }
      if (d.reachable !== false && t < a.limite && (e === a.avant || t - a.vuA < STABLE_MS)) return prevoir(d, a.st);
      perdus.push({ id: d.id, nom: d.name, motif: etat(d, a.avant, a.st) });
    } else a.cmd.ok++;
    delete attentes[d.id];
    return d;
  }
  // Étape commandes-tuile : APP.surEchec(fn(ids)) : appareils (ou équipements, equipements-prevision.js) qui n'ont pas suivi, pour le montrer sur leur tuile
  const surEchec = [];
  APP.surEchec = function (fn) { surEchec.push(fn); };
  APP.echec = function (ids) { surEchec.forEach((fn) => fn(ids)); };
  function avertir(l) { if (l.length) APP.echec(l.map((x) => x.id)); if (l.length) APP.banner("Non appliqué sur : " + l.map((x) => x.nom + " (" + x.motif + ")").join(", "), "warn"); }
  function poser(liste) {
    const perdus = [], t = Date.now();
    APP.devices = liste.map((d) => adopter(d, t, perdus));
    Object.keys(attentes).forEach((id) => { if (!attentes[id].envoi && !APP.find(liste, id)) delete attentes[id]; }); // appareil disparu de la liste
    if (!relecture && Object.keys(attentes).some((id) => !attentes[id].envoi)) relecture = setTimeout(relire, RELIRE_MS);
    return perdus;
  }
  APP.recevoir = function (liste) { avertir(poser(liste)); };
  const lus = () => APP.devices.map((d) => (attentes[d.id] ? attentes[d.id].lu : d));
  // Un appareil n'a pas confirmé : relu toutes les RELIRE_MS ; serveur muet : dernier état lu, abandonné à la limite
  function relire() {
    if (APP.dragging) { relecture = setTimeout(relire, RELIRE_MS); return; } // jamais de rendu pendant un glisser
    const rev = APP.rev;
    APP.api("GET", "/api/devices", null, (err, r) => {
      relecture = null;
      APP.recevoir(!err && r && r.devices && rev === APP.rev ? r.devices : lus());
      APP.render();
    });
  }

  function commencer(items) {
    const cmd = { refus: [], fondu: items.some((x) => x.fondu), n: 0, ok: 0 }, // n : appareils prévus, ok : confirmés
      limite = Date.now() + LIMITE_MS;
    APP.rev = (APP.rev || 0) + 1; // une lecture partie avant l'appui ne compte pas
    items.forEach((x) => {
      const d = APP.find(APP.devices, x.id), a = attentes[x.id];
      if (!d || d.reachable === false) return;
      const lu = a ? a.lu : d;
      cmd.n++;
      attentes[x.id] = { st: a && x.st.on !== false ? Object.assign({}, a.st, x.st) : x.st, cmd, lu, avant: empreinte(lu), limite, envoi: true };
    });
    APP.devices = lus().map((d) => (attentes[d.id] ? prevoir(d, attentes[d.id].st) : d));
    if (items.length) APP.render();
    return cmd;
  }
  const miennes = (cmd) => Object.keys(attentes).filter((id) => attentes[id].cmd === cmd); // sans celles qu'une commande plus récente a remplacées
  function repondre(cmd, err, r) {
    APP.rev++;
    if (err && !(r && (r.failed || r.devices))) { // rien n'est parti : état d'avant (l'appelant montre l'erreur)
      const l = miennes(cmd);
      APP.devices = APP.devices.map((d) => (l.indexOf(d.id) >= 0 ? attentes[d.id].lu : d));
      l.forEach((id) => { delete attentes[id]; });
      if (l.length) { APP.echec(l); APP.render(); }
      return;
    }
    // Relu 1 s après seulement par le serveur : un appareil lent a jusqu'à la limite ; tout autre motif est un refus
    ((r && r.failed) || []).forEach((f) => {
      const a = attentes[f.id], mienne = a && a.cmd === cmd;
      if (a && (!mienne || ((f.reason === "état non confirmé" || f.reason === "toujours ON") && !cmd.fondu))) return;
      if (mienne) delete attentes[f.id];
      cmd.refus.push({ id: f.id, nom: f.name, motif: f.reason });
    });
    miennes(cmd).forEach((id) => { if (cmd.fondu) { delete attentes[id]; cmd.ok++; } else attentes[id].envoi = false; }); // fondu : l'état réel, qui glisse vers la scène
    cmd.refus = cmd.refus.concat(poser((r && r.devices) || lus()));
    avertir(cmd.refus);
    if (r) bilans.set(r, cmd);
    clearTimeout(plusTard); plusTard = setTimeout(() => APP.refresh(), 2500); // le reste de l'écran (équipements d'une scène)
  }
  // Réponse d'une commande groupée : vert si tout est confirmé ; en attente, ou remplacé par un autre appui : rien (alerte seulement si l'appareil ne suit pas) ; sans règle APP.prevoir : échecs de la réponse
  APP.bilan = function (r, ok) {
    const cmd = r && bilans.get(r), refus = cmd ? cmd.refus : ((r && r.failed) || []).map((f) => ({ id: f.id, nom: f.name, motif: f.reason }));
    if (!cmd && refus.length) avertir(refus);
    if (!refus.length && (!cmd || cmd.ok === cmd.n)) APP.banner(ok, "ok");
  };

  const regles = [];
  APP.prevoir = function (re, fn) { regles.push([re, fn]); };
  function predire(url, corps) {
    for (const [re, fn] of regles) { const m = url.match(re); if (m) return fn(m, corps || {}); }
    return null;
  }
  APP.prevoir(/^\/api\/devices\/([A-Za-z0-9_-]+)\/cmd$/, (m, b) => (b.set && typeof b.set === "object" ? [{ id: m[1], st: b.set }] : null));
  APP.prevoir(/^\/api\/lights\/apply$/, (m, b) => (b.ids && b.settings ? b.ids.map((id) => ({ id, st: b.settings })) : null));
  APP.prevoir(/^\/api\/rooms\/([A-Za-z0-9_-]+)\/power$/, (m, b) => (typeof b.on !== "boolean" ? null
    : APP.devices.filter((d) => d.kind === (b.kind || "light") && d.room && d.room.id === m[1]).map((d) => ({ id: d.id, st: { on: b.on } }))));
  APP.prevoir(/^\/api\/actions\/all-off$/, () => APP.devices.filter((d) => d.isOn === true).map((d) => ({ id: d.id, st: { on: false } })));
  // État attendu d'une lampe d'une scène (ligne de lights : valeurs utiles seulement, aucune si OFF) ; commun à la prévision et à la scène active (home.js)
  APP.etatDeScene = function (l) {
    const st = { on: l.on };
    if (!l.on) return st;
    if (l.level !== undefined) st.level = l.level;
    if (l.mode === "color") { st.mode = "color"; st.hue = l.hue; st.sat = l.sat; }
    else if (l.mode === "temperature") { st.mode = "temperature"; st.kelvin = l.kelvin; }
    return st;
  };
  APP.prevoir(/^\/api\/scenarios\/([a-z0-9]{1,20})\/apply$/, (m) => {
    const s = APP.find(APP.scenes || [], m[1]);
    return s && s.lights ? s.lights.map((l) => ({ id: l.id, st: APP.etatDeScene(l), fondu: s.transition > 0 })) : null;
  });
  APP.surRequete((r) => {
    const items = r.methode === "POST" ? predire(r.url, r.corps) : null, cmd = items && commencer(items);
    return cmd ? (err, d) => repondre(cmd, err, d) : null;
  }, 10);
  APP.lampes = { prevoir, conforme, etat };
})();
// FIN
