// @zone telephone | Tiroir de la colonne de droite (demande du 01/01/2027) : en paysage, languette plate qui réduit ou rouvre la colonne des caméras (accueil), des widgets ou des réglages (pièce) et la configuration (Appareils) ; la vue principale prend la place. APP.colonnes {reduite(cle), languette(cle, o)}
(function () {
  "use strict";
  // Choix propre à cet appareil, comme le rail : localStorage « colonnes » (clés réduites séparées par une espace ; absent : tout est ouvert), classes col-<cle> de <html> (colonnes.css)
  const LS = "colonnes", CLES = ["accueil", "piece", "organiser", "appareils"], racine = document.documentElement, $ = APP.$;
  const NOMS = { accueil: "Caméras", piece: "Widgets et appareils hors de la pièce", organiser: "Réglages de la pièce", appareils: "Réglages de l'appareil" };
  const paysage = window.matchMedia("(orientation: landscape)"), large = window.matchMedia("(orientation: landscape) and (min-width: 821px)");
  let reduites = [];
  try { reduites = (localStorage.getItem(LS) || "").split(" ").filter((c) => CLES.indexOf(c) >= 0); } catch (e) { /* stockage indisponible : colonnes ouvertes */ }
  // Accueil et Appareils n'ont deux colonnes que sur la tablette, en paysage (mêmes conditions que colonnes.css)
  const possible = (cle) => (cle === "piece" || cle === "organiser" ? paysage.matches : large.matches && racine.classList.contains("tab"));
  const reduite = (cle) => reduites.indexOf(cle) >= 0 && possible(cle);
  const poser = () => CLES.forEach((c) => racine.classList.toggle("col-" + c, reduites.indexOf(c) >= 0));
  const languettes = [];
  function peindre() {
    languettes.forEach((l) => {
      const c = l.cle(), ferme = reduite(c) && !(l.o.ouverte && l.o.ouverte());
      l.b.classList.toggle("co-ferme", ferme); l.b.setAttribute("aria-expanded", String(!ferme)); l.b.setAttribute("aria-label", NOMS[c]);
      l.b.title = ferme ? "Afficher la colonne" : "Réduire la colonne";
    });
  }
  function choisir(cle) {
    const i = reduites.indexOf(cle);
    if (i < 0) reduites.push(cle); else reduites.splice(i, 1);
    try { if (reduites.length) localStorage.setItem(LS, reduites.join(" ")); else localStorage.removeItem(LS); } catch (e) { /* choix tenu jusqu'au rechargement */ }
    poser();
    window.dispatchEvent(new CustomEvent("colonne", { detail: cle })); // caméras (image en cours en vignette) et Appareils (configuration)
    window.dispatchEvent(new Event("resize"));
    APP.render(); peindre();
  }
  // cle : clé ou fonction qui la rend ; o {ouverte() : colonne réduite rouverte pour un appareil, fermer(suite) : la referme, puis suite}
  function languette(cle, o) {
    const b = APP.el("button", "co-languette"), l = { b, cle: typeof cle === "function" ? cle : () => cle, o: o || {} };
    b.type = "button";
    b.innerHTML = '<span><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></span>';
    b.onclick = () => {
      const c = l.cle(), ouverte = !!(l.o.ouverte && l.o.ouverte());
      if (ouverte) l.o.fermer(() => { if (!reduite(c)) choisir(c); }); else choisir(c);
    };
    languettes.push(l); peindre();
    return b;
  }
  poser();
  APP.colonnes = { reduite, languette, peindre };
  $("homeCams").before(languette("accueil"));
  const piece = languette(() => ($("viewLights").classList.contains("pl-regle") ? "organiser" : "piece"));
  $("viewLights").appendChild(piece);
  APP.onRender(peindre, 95); // après le plan (30), qui entre en mode Organiser ou en sort
  paysage.addEventListener("change", peindre); large.addEventListener("change", peindre);
})();
// FIN
