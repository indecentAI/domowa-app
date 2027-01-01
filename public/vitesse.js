// @zone plan | Rotation d'une pièce en 3D (étapes vitesse et rotation-touche, demandes du 01/01) : fenêtre du mode Organiser (Admin) : vitesse, de 0 à 10 tours par minute, avec un petit plateau qui tourne à la vitesse choisie, et secondes sans toucher la pièce avant qu'elle reparte ; presentoir.js fait tourner la vraie pièce.
// APP.vitesses {pièce: tours par minute} et APP.attentes {pièce: secondes} : pieces-volume.json, lus et relus avec les dimensions (plan.js) ; pièce absente : réglage d'office.
(function () {
  "use strict";
  const el = APP.el, PR = APP.presentoir;
  // Clé de POST /api/volumes -> son réglage ; liste : clé de la réponse et de APP
  const REGLAGES = {
    vitesse: { liste: "vitesses", nom: "Vitesse", aria: "Vitesse de rotation, en tours par minute", min: 0, max: 10, pas: 0.1, office: PR.VITESSE / 6, dire: (v) => (v > 0 ? String(v).replace(".", ",") + (v < 2 ? " tour" : " tours") + " par minute" : "Immobile") },
    attente: { liste: "attentes", nom: "Attente", aria: "Secondes sans toucher la pièce avant qu'elle reparte", min: 1, max: 30, pas: 1, office: PR.ATTENTE / 1000, dire: (v) => "Repart après " + v + " s sans la toucher" }
  };
  const reglee = (k, room) => Object.prototype.hasOwnProperty.call(APP[REGLAGES[k].liste], room);
  const calme = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let fen = null; // {room, cadre, tour (animation), et par clé de REGLAGES : {curseur, dit, office, envoi}}

  function montrer(k, v) {
    const f = fen[k], n = Math.round(v * 10) / 10, t = REGLAGES[k].dire(n);
    f.curseur.value = n; f.curseur.setAttribute("aria-valuetext", t); f.dit.textContent = t;
    if (k === "vitesse" && fen.tour) { if (n > 0) { fen.tour.playbackRate = n; fen.tour.play(); } else fen.tour.pause(); }
  }
  const relire = (k) => { const r = reglee(k, fen.room); montrer(k, r ? APP[REGLAGES[k].liste][fen.room] : REGLAGES[k].office); fen[k].office.style.visibility = r ? "" : "hidden"; };
  function enregistrer(k, room, v) {
    const l = REGLAGES[k].liste;
    APP.envoyerPlan("/api/volumes", { room: room, [k]: v }, function (err, d) {
      const ici = fen && fen.room === room && !fen[k].envoi;
      if (err || !d || !d[l]) { APP.banner(REGLAGES[k].nom + " non enregistrée : " + (err || "réponse illisible."), "err"); APP.relirePlan(); if (ici) relire(k); return; }
      APP[l] = d[l]; if (ici) relire(k);
    });
  }
  // Au lever du doigt ; les flèches du clavier en envoient plusieurs de suite : la dernière seule part
  function regler(k, v) { const r = fen.room, f = fen[k]; clearTimeout(f.envoi); f.envoi = setTimeout(function () { f.envoi = null; enregistrer(k, r, v); }, 350); }
  function fermer() { if (fen) { fen.cadre.root.remove(); fen = null; } }
  function ligne(k, body) {
    const R = REGLAGES[k], l = el("div", "vr-reglage"), s = el("input", "q-rng"), pied = el("div", "so-pied"), dit = el("p", "so-dit"), office = el("button", "b-small", "D'office");
    s.type = "range"; s.min = R.min; s.max = R.max; s.step = R.pas; s.setAttribute("aria-label", R.aria);
    s.oninput = function () { montrer(k, +s.value); }; s.onchange = function () { regler(k, +s.value); };
    office.type = "button"; office.setAttribute("aria-label", "D'office : " + R.dire(Math.round(R.office * 10) / 10)); office.onclick = function () { regler(k, null); montrer(k, R.office); s.focus(); };
    l.appendChild(el("span", "", String(R.min))); l.appendChild(s); l.appendChild(el("span", "", String(R.max)));
    pied.appendChild(dit); pied.appendChild(office); body.appendChild(pied); body.appendChild(l);
    return { curseur: s, dit, office, envoi: null };
  }
  /** Fenêtre « Animation de la pièce » : angle (azimut de la vue 2D, degrés), départ du plateau */
  function ouvrir(room, P, ouvertures, meubles, angle) {
    if (fen || !APP.admin()) return;
    const c = APP.cadre({ id: "vrFenetre", panneau: "vr-panel", titre: "Animation de la pièce", fermer: fermer }), plateau = el("div", "vr-plateau");
    if (APP.guide) c.ics.insertBefore(APP.guide.point("piece-vitesse"), c.ics.firstChild);
    plateau.innerHTML = '<svg viewBox="0 0 200 200" aria-hidden="true"><circle class="so-fond" cx="100" cy="100" r="97"/><g class="vr-tour"><g transform="translate(100 100) rotate(' + Math.round(angle) + ')">' + APP.soleil.dessus(P, ouvertures, meubles, 80) + "</g></g></svg>";
    c.body.appendChild(plateau);
    fen = { room, cadre: c, vitesse: ligne("vitesse", c.body), attente: ligne("attente", c.body), tour: calme() ? null : plateau.querySelector(".vr-tour").animate([{ transform: "rotate(0deg)" }, { transform: "rotate(360deg)" }], { duration: 60000, iterations: Infinity }) };
    c.body.appendChild(el("p", "hb-note", calme() ? "Les animations sont réduites sur cet appareil : la pièce n'y tourne pas." : "Une vitesse élevée peut être saccadée sur une tablette ancienne."));
    relire("vitesse"); relire("attente");
  }
  APP.vitesse = { ouvrir };
})();
// FIN
