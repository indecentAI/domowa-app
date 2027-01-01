// @zone plan | Lumière du jour des pièces en 3D (étape maquette, demandes du 30/12) : soleil lu sur le serveur (modules/soleil.mjs) tant qu'une pièce est ouverte, lumière qui entre par les fenêtres et les portes connectées ouvertes (rayons.js), et boussole : orientation de chaque pièce (mode Organiser, Admin).
// APP.nords {pièce: direction, en degrés, à laquelle fait face le mur 0 vu de l'intérieur} : pieces-volume.json, lu et relu avec les dimensions (plan.js).
(function () {
  "use strict";
  const $ = APP.$, el = APP.el, V = APP.volume, PAS = 60000;
  let ciel = null, timer = null, change = null, garde = { cle: "", rais: null };
  APP.nords = {};
  const nordDe = (room) => (Object.prototype.hasOwnProperty.call(APP.nords, room) ? APP.nords[room] : null);

  function lire() {
    APP.api("GET", "/api/soleil", null, function (err, d) {
      if (err || !d || typeof d.jour !== "boolean") return; // gardé : le ciel d'il y a une minute
      const n = { jour: d.jour, soleil: d.soleil || null, nuages: d.nuages || 0 };
      if (JSON.stringify(n) === JSON.stringify(ciel)) return;
      ciel = n; if (change) change(); if (fen) cadran();
    });
  }
  // Une pièce est ouverte (oui) : soleil lu, puis relu chaque minute, page visible
  function suivre(oui) {
    if (oui && !timer) { lire(); timer = setInterval(function () { if (!document.hidden) lire(); }, PAS); }
    if (!oui && timer) { clearInterval(timer); timer = null; }
  }
  // Appareil s {x, y (m)} posé contre une ouverture, à marge (m) près de ses bords
  function contre(P, o, s, marge) {
    const k = APP.baies.place(P, o), N = V.DEHORS[o.m], t = o.m % 2 ? s.y : s.x, loin = N[0] ? (N[0] > 0 ? P.l - s.x : s.x) : N[1] > 0 ? P.p - s.y : s.y;
    return loin < 0.4 && t > k.a - marge && t < k.b + marge;
  }
  // Part cachée par un store posé contre une fenêtre : stores [{x, y (m), part: 0-1}]
  const part = (P, o, stores) => Math.round(stores.reduce((p, s) => (contre(P, o, s, 0.1) ? Math.max(p, s.part) : p), 0) * 20) / 20;
  /** Ouvertures de la pièce, chaque porte marquée ouverte si un capteur ouvert est posé contre elle : capteurs [{x, y (m)}] */
  const ouvertes = (P, ouvertures, capteurs) => (capteurs.length ? ouvertures.map((o) => (o.t === "porte" && capteurs.some((s) => contre(P, o, s, 0.3)) ? Object.assign({}, o, { ouverte: true }) : o)) : ouvertures);
  /** Lumière du jour d'une pièce ouverte -> objet de rayons.js, ou null (nuit, sans fenêtre ni porte ouverte, soleil pas encore lu) ; passages : portes connectées ouvertes (APP.formes.passage) ; gardée tant que le ciel, la pièce, ses meubles, ses stores et ses portes ne changent pas */
  function rais(room, P, ouvertures, meubles, stores, passages) {
    if (!ciel || !ciel.jour) return null;
    const nord = nordDe(room), l = ouvertures.filter((o) => (o.t !== "porte" || o.ouverte) && APP.baies.type(o)).map((o) => Object.assign({}, o, { store: part(P, o, stores) })).concat(passages || []), cle = JSON.stringify([P, ciel, nord, l, meubles]);
    if (garde.cle !== cle) garde = { cle, rais: l.length ? APP.rayons.creer(P, ciel, nord, l, APP.mobilier.boites(P, meubles)) : null };
    return garde.rais;
  }

  // ---------- boussole ----------
  // Le plan reste droit, tel que la vue 2D le montre ; la rose des vents tourne autour de lui, au doigt ou aux flèches. Enregistré au lever du doigt
  const VENTS = ["nord", "nord-est", "est", "sud-est", "sud", "sud-ouest", "ouest", "nord-ouest"], tour = (v) => ((Math.round(v) % 360) + 360) % 360;
  let fen = null; // {room, P, meubles, ouvertures, angle (de la vue 2D), nord, boite, dit, retirer, envoi}
  const haut = () => tour((fen.nord || 0) - fen.angle); // direction du haut du plan
  // Plan d'une pièce vu de dessus (fenêtres Boussole et Vitesse), en SVG, centré sur 0,0 et inscrit dans un cercle de ce rayon
  function dessus(P, ouvertures, meubles, rayon) {
    const k = 2 * rayon / Math.hypot(P.l, P.p), x = (v) => ((v - P.l / 2) * k).toFixed(1), y = (v) => ((v - P.p / 2) * k).toFixed(1), t = (v) => (v * k).toFixed(1);
    return '<rect class="so-piece" x="' + x(0) + '" y="' + y(0) + '" width="' + t(P.l) + '" height="' + t(P.p) + '"/>' +
      APP.mobilier.emprises(P, meubles).map((e) => '<rect class="so-meuble" x="' + x(e.x) + '" y="' + y(e.y) + '" width="' + t(e.w) + '" height="' + t(e.d) + '"/>').join("") +
      ouvertures.map((o) => { if (!APP.baies.type(o)) return ""; const q = APP.baies.place(P, o), a = V.surMur(P, o.m, q.a, 0), b = V.surMur(P, o.m, q.b, 0); return '<path class="' + (o.t === "porte" ? "so-porte" : "so-fenetre") + '" d="M' + x(a[0]) + " " + y(a[1]) + "L" + x(b[0]) + " " + y(b[1]) + '"/>'; }).join("");
  }
  function cadran() {
    const f = fen, h = haut(), pt = (a, r) => [100 + r * Math.sin(a * Math.PI / 180), 100 - r * Math.cos(a * Math.PI / 180)].map((v) => v.toFixed(1));
    let t = ""; for (let a = 0; a < 360; a += 15) if (a % 90) t += "M" + pt(a - h, 90).join(" ") + "L" + pt(a - h, a % 45 ? 86 : 82).join(" ");
    const s = ciel && ciel.jour && ciel.soleil, fl = [pt(-h, 74), pt(-h - 7, 63), pt(-h + 7, 63)];
    f.boite.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><circle class="so-fond" cx="100" cy="100" r="97"/><path class="so-marques" d="' + t + '"/>' + [["N", 0], ["E", 90], ["S", 180], ["O", 270]].map((q) => { const c = pt(q[1] - h, 85); return '<text class="so-lettre' + (q[1] ? "" : " so-n") + '" x="' + c[0] + '" y="' + c[1] + '">' + q[0] + "</text>"; }).join("") +
      '<path class="so-fleche" d="M' + fl.map((q) => q.join(" ")).join("L") + 'Z"/><g transform="translate(100 100) rotate(' + f.angle + ')">' + dessus(f.P, f.ouvertures, f.meubles, 33) + "</g>" + (s ? '<circle class="so-soleil" cx="' + pt(s.az - h, 52)[0] + '" cy="' + pt(s.az - h, 52)[1] + '" r="6"/>' : "") + "</svg>";
    const vers = VENTS[Math.round(h / 45) % 8];
    f.boite.setAttribute("aria-valuenow", h); f.boite.setAttribute("aria-valuetext", "Haut du plan : " + vers);
    f.dit.textContent = f.nord === null ? "Pas encore réglée" : "Haut du plan : " + vers + " (" + h + "°)";
    f.retirer.style.visibility = f.nord === null ? "hidden" : "";
    f.note.textContent = ciel && !ciel.soleil ? "Le soleil n'est pas suivi : la position de la maison n'est pas réglée (Plus › Météo)." : s ? "Le point jaune montre le soleil en ce moment." : "";
  }
  function enregistrer(room, nord) {
    APP.envoyerPlan("/api/volumes", { room: room, nord: nord }, function (err, d) {
      if (err || !d || !d.nords) { APP.banner("Orientation non enregistrée : " + (err || "réponse illisible."), "err"); APP.relirePlan(); return; }
      APP.nords = d.nords; if (change) change();
    });
  }
  function regler(v, ecrire) {
    fen.nord = v; if (v === null) delete APP.nords[fen.room]; else APP.nords[fen.room] = v;
    cadran(); if (change) change(); clearTimeout(fen.envoi); fen.envoi = null;
    if (ecrire) { const r = fen.room; fen.envoi = setTimeout(function () { if (fen) fen.envoi = null; enregistrer(r, v); }, 350); }
  }
  function fermer() { if (fen) { fen.cadre.root.remove(); fen = null; } }
  /** Fenêtre « Boussole » : vue (azimut de la vue 2D, degrés) */
  function ouvrir(room, P, ouvertures, meubles, angle) {
    if (fen || !APP.admin()) return;
    const c = APP.cadre({ id: "soFenetre", panneau: "so-panel", titre: "Boussole", fermer: fermer }), b = el("div", "so-cadran"), r = el("button", "b-small", "Retirer"), note = el("p", "hb-note"), pied = el("div", "so-pied"), dit = el("p", "so-dit");
    if (APP.guide) c.ics.insertBefore(APP.guide.point("piece-boussole"), c.ics.firstChild);
    fen = { room, P, ouvertures, meubles, angle: tour(angle), nord: nordDe(room), cadre: c, boite: b, dit, note, retirer: r, envoi: null };
    b.setAttribute("role", "slider"); b.tabIndex = 0; b.setAttribute("aria-label", "Orientation de la pièce"); b.setAttribute("aria-valuemin", "0"); b.setAttribute("aria-valuemax", "359");
    r.type = "button"; r.onclick = function () { regler(null, true); b.focus(); };
    let g = null; const vise = (e) => { const q = b.getBoundingClientRect(); return Math.atan2(e.clientX - q.left - q.width / 2, -(e.clientY - q.top - q.height / 2)) * 180 / Math.PI; };
    b.onpointerdown = function (e) { if (g || (e.pointerType === "mouse" && e.button !== 0)) return; g = { id: e.pointerId, a: vise(e), n: fen.nord || 0, avant: fen.nord, bouge: false }; try { b.setPointerCapture(e.pointerId); } catch (x) { /* pointeur déjà levé */ } };
    b.onpointermove = function (e) { if (!g || e.pointerId !== g.id) return; const d = vise(e) - g.a; if (!g.bouge && Math.abs(d) < 2) return; g.bouge = true; regler(tour(g.n - d)); };
    b.onpointerup = b.onpointercancel = function (e) { if (!g || e.pointerId !== g.id) return; const q = g; g = null; if (q.bouge) { if (e.type === "pointerup") regler(fen.nord, true); else regler(q.avant); } };
    b.onkeydown = function (e) { const d = { ArrowLeft: -5, ArrowDown: -5, ArrowRight: 5, ArrowUp: 5 }[e.key]; if (!d) return; e.preventDefault(); regler(tour((fen.nord || 0) + d), true); };
    c.body.appendChild(el("p", "so-aide", "Tournez le cadran jusqu'à ce que N soit du côté du nord de votre pièce."));
    c.body.appendChild(b); pied.appendChild(dit); pied.appendChild(r); c.body.appendChild(pied); c.body.appendChild(note); cadran();
  }
  APP.soleil = { suivre, rais, part, ouvertes, dessus, jour: () => !!ciel && ciel.jour, ouvrir, brancher: function (fn) { change = fn; } };
})();
// FIN
