// @zone cameras | Fond d'attente du lecteur d'une caméra (étape cam-halos, demande du 23/12) : deux halos aux couleurs du thème (--accent et --local) qui se déplacent au hasard tant que la première image n'est pas là. Décor seul (aria-hidden) : l'état reste écrit dans l'en-tête de la carte.
// Mouvement : transform seul (Web Animations, sans flou ni calcul par image), d'un point tiré au hasard au suivant ; arrêté dès que l'image arrive ; LENTEUR fois plus lent si le système demande moins d'animations.
// Chargé avant cameras.js : APP.camAttente {creer() -> {el, montrer(oui)}, _ (calculs purs, essais unitaires)}.
(function () {
  "use strict";
  const X = 0.42, Y = 0.38, PAS = 0.3; // écart au centre permis et trajet le plus court (fractions du cadre)
  const DUREE = [1800, 3200], LENTEUR = 3; // ms par trajet
  const entre = (r, a, b) => a + r * (b - a);
  // Point suivant, à PAS au moins du point présent (hasard : fonction 0 à 1 ; point opposé après 8 tirages trop proches)
  function suivant(p, hasard) {
    for (let i = 0; i < 8; i++) {
      const q = { x: entre(hasard(), -X, X), y: entre(hasard(), -Y, Y), s: entre(hasard(), 1.1, 1.7) };
      if (Math.hypot(q.x - p.x, q.y - p.y) >= PAS) return q;
    }
    return { x: p.x > 0 ? -X : X, y: p.y > 0 ? -Y : Y, s: p.s };
  }
  const css = (p) => "translate(" + (p.x * 100).toFixed(2) + "%," + (p.y * 100).toFixed(2) + "%) scale(" + p.s.toFixed(3) + ")";

  function creer() {
    const el = APP.el("div", "cattente", "");
    el.setAttribute("aria-hidden", "true");
    let actif = false;
    const halos = [-1, 1].map((cote) => {
      const h = { el: APP.el("div", "chalo", ""), p: { x: cote * 0.25, y: cote * 0.12, s: 1.4 }, enCours: false };
      h.el.style.transform = css(h.p);
      el.appendChild(h.el);
      return h;
    });
    function avancer(h) {
      if (!actif || h.enCours) return;
      const k = matchMedia("(prefers-reduced-motion: reduce)").matches ? LENTEUR : 1;
      const de = css(h.p);
      h.p = suivant(h.p, Math.random);
      h.el.style.transform = css(h.p);
      h.enCours = true;
      h.el.animate([{ transform: de }, { transform: css(h.p) }], { duration: k * entre(Math.random(), DUREE[0], DUREE[1]), easing: "ease-in-out" })
        .onfinish = () => { h.enCours = false; avancer(h); };
    }
    return { el, montrer(oui) { actif = !!oui; el.classList.toggle("cvu", actif); halos.forEach(avancer); } };
  }
  APP.camAttente = { creer, _: { suivant, css, X, Y, PAS } };
})();
// FIN
