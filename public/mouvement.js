// @zone socle | Mouvement (étape mouvement, règle « Mouvement » de .claude/rules/ui-style.md) : la carte d'une pièce s'ouvre en grand sur sa vue, puis s'y referme au retour à l'accueil (.mv-vol de base.css, sans effet sur les commandes) ; durées et animations : CSS seulement.
(() => {
  "use strict";
  const APP = window.APP;
  // Voile de la couleur d'une carte, posé sur la vue affichée et animé entre la carte (rectangle c) et la vue entière ; retiré à la fin (ou après 1 s : animations réduites, page cachée)
  function vol(c, ferme) {
    const vue = document.querySelector("body > .view:not(.hidden)");
    if (!vue) return;
    const v = vue.getBoundingClientRect();
    if (!v.width || !v.height || !c.width) return;
    const e = document.createElement("div"), fin = () => { clearTimeout(t); e.remove(); }, t = setTimeout(fin, 1000);
    e.className = "mv-vol" + (ferme ? " mv-ferme" : "");
    e.setAttribute("aria-hidden", "true");
    e.style.cssText = "left:" + v.left + "px;top:" + v.top + "px;width:" + v.width + "px;height:" + v.height + "px";
    e.style.setProperty("--mv-carte", "translate(" + (c.left - v.left) + "px," + (c.top - v.top) + "px) scale(" + c.width / v.width + "," + c.height / v.height + ")");
    e.onanimationend = fin;
    document.body.appendChild(e);
  }
  let depart = null, avant = "home", piece = null;
  APP.mouvement = {
    // Avant d'ouvrir une vue depuis une carte de l'accueil (w : son enveloppe)
    carte(w) { depart = w.getBoundingClientRect(); }
  };
  // Après le changement de vue (les vues ne sont posées qu'à la fin de APP.showTab) : sens d'arrivée neutre sauf entre deux onglets (tel.js), carte ouverte ou refermée
  APP.surVue((nom) => {
    const c = depart, de = avant, p = piece;
    depart = null; avant = nom; piece = nom === "lights" ? APP.room : null;
    Promise.resolve().then(() => {
      if (nom === "lights" && c) { vol(c, false); return; }
      if (nom !== "home" || de !== "lights" || !p || p === "all") return;
      const w = [...document.querySelectorAll('.hrow[data-cle="pieces"] .hwrap')].find((x) => x.getAttribute("data-cle") === p), r = w && w.getBoundingClientRect();
      if (r && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight) vol(r, true);
    });
  }, 62);
})();
// FIN
