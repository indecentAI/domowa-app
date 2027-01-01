// @zone cameras | Zoom à deux doigts dans l'image d'une caméra (étape cam-zoom) : écarter ou rapprocher deux doigts agrandit (jusqu'à MAX fois) ou réduit autour des doigts ; image agrandie : un doigt la déplace. Aucun bouton. Affichage seul (transform de la balise video) : le flux et la caméra ne changent pas.
// Vue gardée en fractions de l'image {s: agrandissement, u, v: point de l'image au centre du cadre} : juste après une rotation, le plein écran ou un changement de qualité.
// Chargé avant cameras.js : APP.camZoom {attacher(vue, video, actif) -> {remettre, poser}, MAX, RETOUR, limiter, geste (employés aussi par le zoom d'une pièce, plan-zoom.js), _ (calculs purs, essais unitaires)}.
(function () {
  "use strict";
  const MAX = 5, RETOUR = 1.05; // agrandissement le plus fort ; en dessous de RETOUR au relâchement : image entière
  const borner = (x, a, b) => Math.min(b, Math.max(a, x));
  // Part du cadre occupée par l'image entière (object-fit: contain : bandes noires si les proportions diffèrent)
  function part(l, h, vl, vh) {
    if (!(l > 0 && h > 0 && vl > 0 && vh > 0)) return { x: 1, y: 1 };
    const k = Math.min(l / vl, h / vh);
    return { x: vl * k / l, y: vh * k / h };
  }
  // Vue permise : jamais de bande noire de plus que l'image entière (image plus petite que le cadre : centrée)
  function limiter(z, p) {
    const s = borner(z.s, 1, MAX);
    const axe = (u, i) => { const d = 0.5 / (s * i); return d >= 0.5 ? 0.5 : borner(u, d, 1 - d); };
    return { s, u: axe(z.u, p.x), v: axe(z.v, p.y) };
  }
  // Geste : z0, m0, d0 = vue, milieu des doigts (fractions du cadre) et écart (px) au départ ; m, d = maintenant. Le point de l'image sous les doigts y reste.
  function geste(z0, m0, d0, m, d, p) {
    const s = d0 > 0 && d > 0 ? borner(z0.s * d / d0, 1, MAX) : z0.s;
    return limiter({ s,
      u: z0.u + (m0.x - 0.5) / (z0.s * p.x) - (m.x - 0.5) / (s * p.x),
      v: z0.v + (m0.y - 0.5) / (z0.s * p.y) - (m.y - 0.5) / (s * p.y) }, p);
  }
  // Transformation CSS (origine en haut à gauche ; pourcentages du cadre)
  function css(z, p) {
    if (z.s <= 1) return "";
    const t = (u, i) => ((0.5 - z.s * ((1 - i) / 2 + i * u)) * 100).toFixed(3) + "%";
    return "translate(" + t(z.u, p.x) + "," + t(z.v, p.y) + ") scale(" + z.s.toFixed(4) + ")";
  }

  // actif() faux (arrêt, vignette, image dans l'image) : image entière et gestes laissés à la page ; la vue choisie revient quand actif() redevient vrai.
  function attacher(vue, video, actif) {
    const ENTIERE = { s: 1, u: 0.5, v: 0.5 };
    let z = ENTIERE, g = null; // g : départ du geste en cours {n, z, m, d}
    const cadre = () => part(vue.clientWidth, vue.clientHeight, video.videoWidth, video.videoHeight);
    function poser() {
      const p = cadre(), oui = actif() && z.s > 1;
      video.style.transform = oui ? css(limiter(z, p), p) : "";
      vue.classList.toggle("czoom", oui);
    }
    // Doigts posés sur l'image (ni sur SD/HD ni sur les flèches d'orientation)
    const doigts = (e) => [...e.touches].filter((t) => vue.contains(t.target) && !t.target.closest("button,.cpadbox")).slice(0, 2);
    function lire(ds) {
      const r = vue.getBoundingClientRect(), a = ds[0], b = ds[1] || a;
      return { m: { x: ((a.clientX + b.clientX) / 2 - r.left) / r.width, y: ((a.clientY + b.clientY) / 2 - r.top) / r.height }, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
    }
    // Doigt posé ou levé : le geste repart de la vue présente (aucun saut) ; un doigt sur l'image entière : laissé à la page (défilement, tirer pour actualiser)
    function debut(e) {
      const ds = doigts(e);
      if (!actif() || !ds.length || (ds.length === 1 && z.s <= 1)) { g = null; return; }
      z = limiter(z, cadre());
      g = Object.assign({ n: ds.length, z }, lire(ds));
      if (ds.length === 2 && e.cancelable) e.preventDefault(); // ni zoom ni défilement de la page
    }
    vue.addEventListener("touchstart", debut, { passive: false });
    vue.addEventListener("touchmove", (e) => {
      if (!g) return;
      const ds = doigts(e);
      if (ds.length !== g.n || !actif()) return;
      if (e.cancelable) e.preventDefault();
      const l = lire(ds);
      z = geste(g.z, g.m, g.d, l.m, l.d, cadre());
      poser();
    }, { passive: false });
    function fin(e) {
      if (!g) return;
      if (!doigts(e).length && z.s < RETOUR) { z = ENTIERE; poser(); }
      debut(e);
    }
    vue.addEventListener("touchend", fin);
    vue.addEventListener("touchcancel", fin);
    video.addEventListener("resize", poser); // proportions du flux connues ou changées
    new ResizeObserver(poser).observe(vue); // rotation, plein écran, colonne
    return { poser, remettre() { z = ENTIERE; g = null; poser(); } };
  }
  APP.camZoom = { attacher, MAX, RETOUR, limiter, geste, _: { part, limiter, geste, css } };
})();
// FIN
