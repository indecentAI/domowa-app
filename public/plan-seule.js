// @zone plan | Pièce seule à l'écran (étape piece-seule, demande du 01/01) : pendant que la pièce en 3D tourne, la ligne du haut (retour, nom, Widgets, 3D | 2D | Liste, Tout sélectionner) et les ronds s'effacent, la pièce prend leur place ; toucher la pièce les rend (APP.planSeule). presentoir.js dit quand, plan.js redessine.
// Étape widgets-epures (demande du 01/01 : « un panneau de contrôle épuré de la pièce ») : le titre « Widgets », son « + », son crayon et la languette de la colonne suivent, les widgets montent à leur place ; toucher hors d'un widget les rend aussi, un widget reste une simple commande.
// Rien ne change de place sous le doigt : au toucher, les boutons reparaissent à leur place, par-dessus la pièce ; elle ne reprend sa taille qu'une fois le doigt levé et l'appui (click) traité.
(function () {
  "use strict";
  const ATTENTE = 350, DUREE = 300; // ms après le lever du doigt, si aucun click ne vient ; ms pour passer d'une taille à l'autre
  const tete = APP.$("plTete"), colonne = tete.parentNode, barre = colonne.querySelector(".selbar"), vue = colonne.parentNode, MENU = "cubic-bezier(.2,.8,.2,1)";
  let etat = "", gain = 0, plan = null, minuteur = null, appui = false; // etat : "" boutons à leur place ; "seule" : effacés ; "rendue" : revenus, par-dessus la pièce ; gain : px de hauteur laissés à la pièce ; appui : doigt posé, où que ce soit

  function passer(e) {
    etat = e; colonne.classList.toggle("pl-seule", !!e); colonne.classList.toggle("pl-rendue", e === "rendue");
    vue.classList.toggle("pv-epure", e === "seule" || e === "rendue" && !!colonne.querySelector(".pv-zone")); // portrait : les widgets ne descendent qu'une fois, avec la pièce
  }
  /** Fait f, puis mène les widgets de leur ancienne place à la nouvelle ; zone défilée : ils ne bougent pas */
  function suivre(f) {
    const z = vue.querySelector(".pv-zone:not(.hidden)"), g = z && z.querySelector(".pv-grille"), d = z && !colonne.contains(z) ? z : colonne;
    const y = () => (g ? g.getBoundingClientRect().top : plan.cadre.getBoundingClientRect().bottom), a = y();
    f(); if (d.scrollTop > 0) d.scrollTop += y() - a;
    const r = a - y(); if (!g || Math.abs(r) < 1) return;
    for (let x = g; x; x = x.nextElementSibling) x.animate([{ transform: "translateY(" + r + "px)" }, { transform: "none" }], { duration: DUREE, easing: MENU });
  }
  /** Change la place de la pièce, puis l'y mène depuis l'ancienne : même milieu, même échelle au départ (aucun dessin de plus pendant le passage) */
  function glisser(e) {
    const a = plan.repere();
    suivre(() => { passer(e); APP.render(); });
    const b = plan.repere(); if (!a || !b) return;
    const s = a.k / b.k, x = a.x - b.gauche - s * (b.x - b.gauche), v = a.y - b.haut - s * (b.y - b.haut);
    if (Math.abs(s - 1) < 0.001 && Math.hypot(x, v) < 1) return;
    colonne.classList.add("pl-glisse");
    plan.box.animate([{ transformOrigin: "0 0", transform: "translate(" + x + "px," + v + "px) scale(" + s + ")" }, { transformOrigin: "0 0", transform: "none" }], { duration: DUREE, easing: MENU }).finished.then(finir, finir);
  }
  const finir = () => { if (!plan.box.getAnimations().length) colonne.classList.remove("pl-glisse"); };
  function rendre() { minuteur = null; if (etat) glisser(""); }
  const clavier = () => [...vue.querySelectorAll(":focus-visible")].some((x) => x.closest(".selbar,.pl-tete,.pv-tete,.co-languette"));
  ["pointerdown", "pointerup", "pointercancel"].forEach((n) => document.addEventListener(n, (e) => { appui = e.type === "pointerdown"; }, true));
  // Touché hors de la pièce et de tout widget (place vide) : tout revient, la pièce tourne toujours
  vue.addEventListener("click", (e) => { if (etat === "seule" && !e.target.closest(".pl-cadre,.pv-bloc,button,a,input")) rendre(); });

  APP.planSeule = {
    /** plan.js : {box : #tiles ; cadre ; repere() : milieu du sol à l'écran {x, y}, px par mètre k, coin de box {gauche, haut}} */
    brancher: function (p) {
      plan = p;
      p.box.addEventListener("click", () => { if (etat === "rendue" && minuteur) { clearTimeout(minuteur); minuteur = setTimeout(rendre, 0); } }, true);
    },
    /** La pièce tourne et l'écran n'est plus touché : boutons effacés (sauf si le clavier est sur l'un d'eux, un doigt posé, ou les widgets en mode Ranger) */
    masquer: function () {
      if (etat || minuteur || appui || clavier() || vue.querySelector(".pv-org")) return;
      minuteur = setTimeout(() => { minuteur = null; gain = barre.offsetHeight + (parseFloat(getComputedStyle(barre).marginBottom) || 0); colonne.style.setProperty("--gain", gain + "px"); glisser("seule"); }, 0);
    },
    /** Pièce touchée ; doigt : encore posé */
    toucher: function (doigt) { clearTimeout(minuteur); minuteur = null; if (!etat) return; if (etat === "seule") suivre(() => passer("rendue")); if (!doigt) minuteur = setTimeout(rendre, ATTENTE); },
    /** Autre pièce, 2D, Liste, mode Organiser : boutons à leur place, sans passage */
    remettre: function () { clearTimeout(minuteur); minuteur = null; if (etat) passer(""); },
    /** Un rendu mesure la pièce : son passage s'arrête là */
    poser: function () { plan.box.getAnimations().forEach((a) => a.cancel()); },
    gain: () => (etat ? gain : 0)
  };
  APP.onRender(() => { if (etat && !minuteur && vue.querySelector(".pv-org")) minuteur = setTimeout(rendre, 0); }, 33); // appui long sur un widget : mode Ranger
})();
// FIN
