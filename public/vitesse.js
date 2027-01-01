// @zone plan | Vitesse de rotation d'une pièce en 3D (étape vitesse, demande du 01/01) : fenêtre du mode Organiser (Admin), de 0 à 10 tours par minute, avec un petit plateau qui tourne à la vitesse choisie ; presentoir.js fait tourner la vraie pièce.
// APP.vitesses {pièce: tours par minute} : pieces-volume.json, lu et relu avec les dimensions (plan.js) ; pièce absente : vitesse d'office.
(function () {
  "use strict";
  const el = APP.el, MAX = 10, PAS = 0.1, OFFICE = APP.presentoir.VITESSE / 6;
  const reglee = (room) => Object.prototype.hasOwnProperty.call(APP.vitesses, room);
  const calme = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fen = null; // {room, cadre, curseur, dit, office, tour (animation), envoi}

  const dire = (v) => (v > 0 ? String(v).replace(".", ",") + (v < 2 ? " tour" : " tours") + " par minute" : "Immobile");
  function montrer(v) {
    const f = fen, n = Math.round(v * 10) / 10;
    f.curseur.value = n; f.curseur.setAttribute("aria-valuetext", dire(n)); f.dit.textContent = dire(n);
    if (f.tour) { if (n > 0) { f.tour.playbackRate = n; f.tour.play(); } else f.tour.pause(); }
  }
  const relire = () => { montrer(reglee(fen.room) ? APP.vitesses[fen.room] : OFFICE); fen.office.style.visibility = reglee(fen.room) ? "" : "hidden"; };
  function enregistrer(room, v) {
    APP.envoyerPlan("/api/volumes", { room: room, vitesse: v }, function (err, d) {
      const ici = fen && fen.room === room && !fen.envoi;
      if (err || !d || !d.vitesses) { APP.banner("Vitesse non enregistrée : " + (err || "réponse illisible."), "err"); APP.relirePlan(); if (ici) relire(); return; }
      APP.vitesses = d.vitesses; if (ici) relire();
    });
  }
  // Au lever du doigt ; les flèches du clavier en envoient plusieurs de suite : la dernière seule part
  function regler(v) { const r = fen.room; clearTimeout(fen.envoi); fen.envoi = setTimeout(function () { if (fen) fen.envoi = null; enregistrer(r, v); }, 350); }
  function fermer() { if (fen) { fen.cadre.root.remove(); fen = null; } }
  /** Fenêtre « Vitesse de rotation » : angle (azimut de la vue 2D, degrés), départ du plateau */
  function ouvrir(room, P, ouvertures, meubles, angle) {
    if (fen || !APP.admin()) return;
    const c = APP.cadre({ id: "vrFenetre", panneau: "vr-panel", titre: "Vitesse de rotation", fermer: fermer }), plateau = el("div", "vr-plateau"), ligne = el("div", "vr-reglage"), s = el("input", "q-rng"), pied = el("div", "so-pied"), dit = el("p", "so-dit"), office = el("button", "b-small", "D'office");
    if (APP.guide) c.ics.insertBefore(APP.guide.point("piece-vitesse"), c.ics.firstChild);
    plateau.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><circle class="so-fond" cx="100" cy="100" r="97"/><g class="vr-tour"><g transform="translate(100 100) rotate(' + Math.round(angle) + ')">' + APP.soleil.dessus(P, ouvertures, meubles, 80) + "</g></g></svg>";
    s.type = "range"; s.min = 0; s.max = MAX; s.step = PAS; s.setAttribute("aria-label", "Vitesse de rotation, en tours par minute");
    s.oninput = function () { montrer(+s.value); }; s.onchange = function () { regler(+s.value); };
    office.type = "button"; office.onclick = function () { regler(null); montrer(OFFICE); s.focus(); };
    ligne.appendChild(el("span", "", "0")); ligne.appendChild(s); ligne.appendChild(el("span", "", String(MAX)));
    pied.appendChild(dit); pied.appendChild(office);
    c.body.appendChild(plateau); c.body.appendChild(ligne); c.body.appendChild(pied);
    c.body.appendChild(el("p", "hb-note", calme() ? "Les animations sont réduites sur cet appareil : la pièce n'y tourne pas." : "Une vitesse élevée peut être saccadée sur une tablette ancienne."));
    fen = { room, cadre: c, curseur: s, dit, office, envoi: null, tour: calme() ? null : plateau.querySelector(".vr-tour").animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 60000, iterations: Infinity }) };
    relire();
  }
  APP.vitesse = { ouvrir };
})();
// FIN
