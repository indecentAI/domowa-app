// @zone plan | Pièce seule à l'écran (étape piece-seule, demande du 01/01) : pendant que la pièce en 3D tourne, la ligne du haut (retour, nom, Widgets, 3D | 2D | Liste, Tout sélectionner) et les ronds s'effacent, la pièce prend leur place ; toucher la pièce les rend (APP.planSeule). presentoir.js dit quand, plan.js redessine.
// Rien ne change de place sous le doigt : au toucher, les boutons reparaissent à leur place, par-dessus la pièce ; elle ne reprend sa taille qu'une fois le doigt levé et l'appui (click) traité.
(function () {
  "use strict";
  const ATTENTE = 350, DUREE = 300; // ms après le lever du doigt, si aucun click ne vient ; ms pour passer d'une taille à l'autre
  const tete = APP.$("plTete"), colonne = tete.parentNode, barre = colonne.querySelector(".selbar");
  let etat = "", gain = 0, plan = null, minuteur = null; // etat : "" boutons à leur place ; "seule" : effacés ; "rendue" : revenus, par-dessus la pièce ; gain : px de hauteur laissés à la pièce

  function passer(e) {
    etat = e; colonne.classList.toggle("pl-seule", !!e); colonne.classList.toggle("pl-rendue", e === "rendue");
  }
  /** Change la place de la pièce, puis l'y mène depuis l'ancienne : même milieu, même échelle au départ (aucun dessin de plus pendant le passage) */
  function glisser(e) {
    const a = plan.repere(), bas = () => plan.cadre.getBoundingClientRect().bottom, y = bas();
    passer(e); APP.render();
    if (colonne.scrollTop > 0) colonne.scrollTop += bas() - y; // portrait, widgets regardés : ils ne bougent pas
    const b = plan.repere(); if (!a || !b) return;
    const s = a.k / b.k, x = a.x - b.gauche - s * (b.x - b.gauche), v = a.y - b.haut - s * (b.y - b.haut);
    if (Math.abs(s - 1) < 0.001 && Math.hypot(x, v) < 1) return;
    colonne.classList.add("pl-glisse");
    plan.box.animate([{ transformOrigin: "0 0", transform: "translate(" + x + "px," + v + "px) scale(" + s + ")" }, { transformOrigin: "0 0", transform: "none" }], { duration: DUREE, easing: "cubic-bezier(.2,.8,.2,1)" }).finished.then(finir, finir);
  }
  const finir = () => { if (!plan.box.getAnimations().length) colonne.classList.remove("pl-glisse"); };
  function rendre() { minuteur = null; if (etat) glisser(""); }

  APP.planSeule = {
    /** plan.js : {box : #tiles ; cadre ; repere() : milieu du sol à l'écran {x, y}, px par mètre k, coin de box {gauche, haut}} */
    brancher: function (p) {
      plan = p;
      p.box.addEventListener("click", () => { if (etat === "rendue" && minuteur) { clearTimeout(minuteur); minuteur = setTimeout(rendre, 0); } }, true);
    },
    /** La pièce tourne et l'écran n'est plus touché : boutons effacés (sauf si le clavier est sur l'un d'eux) */
    masquer: function () {
      if (etat || minuteur || barre.querySelector(":focus-visible") || tete.querySelector(":focus-visible")) return;
      minuteur = setTimeout(() => { minuteur = null; gain = barre.offsetHeight + (parseFloat(getComputedStyle(barre).marginBottom) || 0); colonne.style.setProperty("--gain", gain + "px"); glisser("seule"); }, 0);
    },
    /** Pièce touchée ; doigt : encore posé */
    toucher: function (doigt) { clearTimeout(minuteur); minuteur = null; if (!etat) return; passer("rendue"); if (!doigt) minuteur = setTimeout(rendre, ATTENTE); },
    /** Autre pièce, 2D, Liste, mode Organiser : boutons à leur place, sans passage */
    remettre: function () { clearTimeout(minuteur); minuteur = null; if (etat) passer(""); },
    /** Un rendu mesure la pièce : son passage s'arrête là */
    poser: function () { plan.box.getAnimations().forEach((a) => a.cancel()); },
    gain: () => (etat ? gain : 0)
  };
})();
// FIN
