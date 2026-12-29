// @zone plan | Ce que le doigt touche dans la pièce en mode Organiser (étape modeles-cuisine, demande du 29/12 : « modifier la position ou la suppression de meubles / fenêtre / portes, je n'y arrive pas ») : sans état (APP.doigt) ; appelé par plan.js.
// Une pièce chargée d'appareils couvrait ses meubles, portes et fenêtres : chaque appareil a un bouton de 44 px au moins, bien plus grand que son dessin. Un meuble qui se voit se touche maintenant autour des dessins ;
// caché, il se choisit en touchant encore au même endroit ; choisi, il se glisse même à travers un appareil.
(function () {
  "use strict";
  const MARGE = 6; // px autour du dessin d'un appareil où il répond avant le meuble derrière lui
  // Point dans un polygone convexe élargi de MARGE
  function dans(l, x, y) {
    let s = 0; l.forEach((a, i) => { const b = l[(i + 1) % l.length]; s += a[0] * b[1] - b[0] * a[1]; });
    return l.every((a, i) => { const b = l[(i + 1) % l.length], n = Math.hypot(b[0] - a[0], b[1] - a[1]); return n < 1e-6 || ((b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0])) / n * (s < 0 ? -1 : 1) >= -MARGE; });
  }
  /** Appareils sous le point px, py de la pièce, du plus proche au plus loin de leur milieu : [{s: "f", k (id), sur (sur son dessin, pas seulement sur son bouton)}] */
  function formes(S, px, py) {
    return S.formes.map((f) => {
      const x = px - parseFloat(f.el.style.left), y = py - parseFloat(f.el.style.top), d = Math.hypot(x, y);
      const bouton = f.f3 ? Math.abs(x) <= Math.min(60, f.t[0]) && Math.abs(y) <= Math.min(60, f.t[1]) : d <= 29;
      return bouton ? { s: "f", k: f.id, d, sur: f.f3 ? dans(APP.formes.coque(S.cam, f.g.b), px, py) : d <= 21 } : null;
    }).filter(Boolean).sort((a, b) => a.d - b.d);
  }
  /** Tout ce qu'il y a sous le doigt, dans l'ordre des appuis : l'appareil dessiné là, les meubles, portes et fenêtres de l'avant vers le fond, puis les autres appareils. fonds : [{s: "m" | "o", k (rang)}] */
  function ordre(F, fonds) { const un = F.filter((q) => q.sur)[0]; return (un ? [un] : []).concat(fonds, F.filter((q) => q !== un)); }
  /** L : ordre() ; cur : élément choisi {s, k} ou null ; encore : appui au même endroit que le précédent.
   *  -> {glisse : ce que le doigt emmène (l'élément choisi s'il est dessous, sinon le premier), appui : ce qu'un simple appui choisit (null : plus rien), ici : le point touché est la destination de l'élément choisi} */
  function suite(L, cur, encore) {
    const i = cur ? L.findIndex((q) => q.s === cur.s && q.k === cur.k) : -1;
    if (cur && cur.s === "f" && i < 0) { const f = L.filter((q) => q.s === "f" && q.sur)[0] || null; return { glisse: L[0] || null, appui: f, ici: !f }; } // appareil choisi : un meuble touché est sa destination, comme le sol
    if (!L.length) return { glisse: null, appui: null, ici: true };
    return { glisse: L[i < 0 ? 0 : i], appui: i === 0 || (i > 0 && encore) ? L[i + 1] || null : L[0], ici: false };
  }
  APP.doigt = { formes, ordre, suite };
})();
// FIN
