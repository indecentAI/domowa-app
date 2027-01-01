// @zone plan | Présentoir (étape presentoir, demande du 30/12) : une pièce affichée en 3D tourne lentement sur elle-même, s'arrête au premier appui, repart 10 s après le dernier, en revenant d'abord en douceur à la vue de départ si l'angle a été changé (APP.presentoir) ; plan.js dessine, ce fichier ne tient que l'angle et la cadence. Vitesse réglable par pièce (vitesse.js, demande du 01/01) ; à 0, aucun dessin : la pièce ne bouge que pour revenir à la vue de départ.
// Cet angle n'est jamais enregistré. Rien ne tourne avec les animations réduites d'Android (prefers-reduced-motion : la vue gardée par pièce sert alors, comme en 2D), page cachée, fenêtre ouverte, mode Organiser.
(function () {
  "use strict";
  const VUE = APP.volume.VUE, normer = APP.volume.normer;
  const VITESSE = 5, ELAN = 1500, ATTENTE = 10000; // degrés par seconde d'office (un tour en 72 s) ; ms pour prendre sa vitesse ; ms sans appui avant de repartir
  const IMAGE = 33, PART = 0.75, SAUT = 250; // ms entre deux dessins au moins ; part du temps du processeur qu'ils prennent au plus (tablette ancienne : une dizaine par seconde) ; ms : avance d'un dessin au plus, même après un blocage

  // État : v (vue montrée), change (angle changé par l'utilisateur), retour (en cours : {de, d, u, duree}), elan 0-1
  const neuf = (room) => ({ room, v: VUE.slice(), change: false, retour: null, elan: 0 });
  /** Vitesse d'une pièce en degrés par seconde ; APP.vitesses {pièce: tours par minute}, 1 tour par minute = 6 degrés par seconde */
  const vitesse = (room) => (Object.prototype.hasOwnProperty.call(APP.vitesses, room) ? APP.vitesses[room] * 6 : VITESSE);
  /** Avance de dt ms, à v degrés par seconde : retour en douceur à la vue de départ, par le plus court côté, si l'angle a été changé ; sinon rotation */
  function avancer(e, dt, v) {
    if (e.change) {
      if (!e.retour) { const d = [((VUE[0] - e.v[0]) % 360 + 540) % 360 - 180, VUE[1] - e.v[1]]; e.retour = { de: e.v, d, u: 0, duree: 900 + 12 * Math.max(Math.abs(d[0]), 2 * Math.abs(d[1])) }; }
      const r = e.retour; r.u = Math.min(1, r.u + dt / r.duree);
      const s = r.s = r.u * r.u * (3 - 2 * r.u); e.v = normer([r.de[0] + r.d[0] * s, r.de[1] + r.d[1] * s]);
      if (r.u >= 1) { e.v = VUE.slice(); e.change = false; e.retour = null; }
      return e;
    }
    e.elan = Math.min(1, e.elan + dt / ELAN);
    e.v = normer([e.v[0] + (v === undefined ? VITESSE : v) * e.elan * dt / 1000, e.v[1]]);
    return e;
  }

  APP.vitesses = {};
  const calme = window.matchMedia("(prefers-reduced-motion: reduce)"), maintenant = () => performance.now();
  let etat = null, plan = null, fige = false, touche = -Infinity, attente = ATTENTE, minuteur = null, image = 0, avant = 0, cout = 0;
  const sert = () => !fige && !calme.matches;
  const libre = () => sert() && !!etat && !!plan && plan.montre() && !document.hidden && (etat.change || vitesse(etat.room) > 0) && !APP.dragging && !document.querySelector(".hb-scrim");
  // Durée réelle d'un dessin, mise en page et peinture comprises : le message arrive après elles
  const mesure = new MessageChannel(); let debut = 0;
  mesure.port1.onmessage = function () { const d = maintenant() - debut; cout = cout ? cout * 0.8 + d * 0.2 : d; };
  function arreter() {
    if (image) cancelAnimationFrame(image); image = 0; clearTimeout(minuteur); minuteur = null;
    if (etat) { etat.elan = 0; etat.retour = null; }
    if (plan) { plan.tourne(false); plan.revenir(null); }
  }
  // Repart dès que rien ne l'en empêche ; appelé à chaque rendu, donc toutes les 15 s au moins
  function armer() {
    if (image) return;
    clearTimeout(minuteur); minuteur = null; if (!libre()) return;
    const reste = touche + attente - maintenant(), ouvre = document.documentElement.hasAttribute("data-mv"); // carte de l'accueil en train de s'ouvrir
    if (reste > 0 || ouvre) { minuteur = setTimeout(armer, Math.max(reste, 100)); return; }
    avant = 0; image = requestAnimationFrame(pas);
  }
  function pas(t) {
    image = 0; if (!libre()) { arreter(); return; }
    image = requestAnimationFrame(pas);
    if (!avant) { avant = t; return; }
    if (t - avant < Math.max(IMAGE, cout / PART) - 4) return; // 4 ms : l'image de l'écran la plus proche
    const revient = etat.change; avancer(etat, Math.min(SAUT, t - avant), vitesse(etat.room)); avant = t;
    debut = maintenant(); plan.tourne(true); if (revient) plan.revenir(etat.retour ? etat.retour.s : 1); plan.poser(); mesure.port2.postMessage(0);
  }
  // Tout appui sur l'écran de la pièce (appareil, mur, réglage, panneau, champ, molette) l'arrête ; un doigt qui glisse repousse la reprise
  function toucher(e) {
    if (e.type === "pointermove" && !e.buttons) return; // souris qui passe
    touche = maintenant(); if (image) arreter(); if (!minuteur) armer();
  }
  ["pointerdown", "pointermove", "pointerup", "pointercancel", "touchmove", "touchend", "keydown", "input", "wheel"].forEach((n) => document.addEventListener(n, toucher, { capture: true, passive: true }));
  document.addEventListener("visibilitychange", armer);
  calme.addEventListener("change", () => { arreter(); if (plan) plan.poser(); armer(); });

  APP.presentoir = {
    VITESSE, ATTENTE, neuf, avancer,
    /** plan.js : {montre() : une pièce est affichée en 3D, hors du mode Organiser ; poser() : la redessiner ; tourne(oui) ; revenir(part) : retour à la vue de départ, 0 à 1, null : interrompu (le zoom, plan-zoom.js, revient avec l'angle)} */
    brancher: function (p) { plan = p; APP.onRender(armer, 32); },
    /** La pièce vient d'être affichée : elle part de la vue de départ, sans attendre */
    ouvrir: function () { arreter(); etat = null; touche = -Infinity; },
    /** Vue [azimut, élévation] d'une pièce en 3D, ou null (rien ne tourne : la vue gardée sert) */
    vue: function (room) { if (!sert()) return null; if (!etat || etat.room !== room) { this.ouvrir(); etat = neuf(room); } return etat.v; },
    /** Angle changé par l'utilisateur ; rend false si la vue gardée sert */
    changer: function (room, v) { if (!this.vue(room)) return false; etat.v = normer(v); etat.change = true; etat.retour = null; return true; },
    /** Essais : figer(true) : rien ne tourne ; attendre(ms) : sans appui avant de repartir */
    figer: function (oui) { arreter(); fige = oui; }, attendre: function (ms) { attente = ms; armer(); }
  };
})();
// FIN
