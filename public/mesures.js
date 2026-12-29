// @zone plan | Dimensions en mètres du mode Organiser (étape barre-piece, demande du 29/12) : champ choisi et son − + commun (#pmPas : pièce, meuble, porte ou fenêtre, hauteur d'un appareil), grisé tant qu'aucun champ n'est touché ; flèches bas et haut à la place de − + pour une position dans la pièce (étape fleches-hauteur) ; appelé par plan.js, meubles-edition.js, placements.js (APP.mesures).
(function () {
  "use strict";
  const $ = APP.$, V = APP.volume, champs = {}; // champs : {id: () => [min, max]} ; l'enregistrement reste au onchange du champ
  let actif = null, sujet = "", place = false;
  function maj() {
    for (const id in champs) $(id).classList.toggle("sel", id === actif);
    const b = actif ? champs[actif]() : null, v = actif ? V.lireNb($(actif).value) : null, nom = actif ? $(actif).getAttribute("aria-label").replace(/, en mètres$/, "") : place ? "Hauteur" : "Dimension";
    $("pmPas").classList.toggle("pl-pas-place", place); $("pmPas").classList.toggle("pl-pas-dim", !place);
    [["pmMoins", place ? " : descendre de 10 cm" : " : réduire de 10 cm", 0], ["pmPlus", place ? " : monter de 10 cm" : " : augmenter de 10 cm", 1]].forEach((k) => { const n = $(k[0]); n.disabled = !actif || (v !== null && (k[2] ? v >= b[1] : v <= b[0])); n.setAttribute("aria-label", nom + k[1]); });
  }
  function choisir(id) { actif = id && champs[id] ? id : null; maj(); }
  // Au multiple de 10 cm suivant (1,25 -> 1,3 ou 1,2), dans les bornes, puis enregistré comme une saisie
  const pas = (s) => () => {
    if (!actif) return;
    const c = $(actif), b = champs[actif](), v = V.lireNb(c.value); if (v === null) return;
    c.value = V.nb(Math.max(b[0], Math.min(b[1], (s > 0 ? Math.floor(v * 10 + 1e-6) + 1 : Math.ceil(v * 10 - 1e-6) - 1) / 10))); c.onchange(); maj();
  };
  $("pmMoins").onclick = pas(-1); $("pmPlus").onclick = pas(1);
  APP.mesures = {
    champ: function (id, bornes) { champs[id] = bornes; $(id).addEventListener("focus", () => choisir(id)); $(id).addEventListener("input", maj); },
    // À chaque rendu : ce qui est réglé (texte ; vide : rien, − + cachés) ; s'il change, plus de champ choisi ; position : flèches au lieu de − +
    suivre: function (quoi, position) { place = !!position; $("pmPas").style.display = quoi ? "" : "none"; if (quoi !== sujet) { sujet = quoi; actif = null; } maj(); }
  };
})();
// FIN
