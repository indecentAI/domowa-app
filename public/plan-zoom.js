// @zone plan | Zoom à deux doigts dans une pièce (étape zoom-piece, demande du 01/01), en 3D et en 2D : écarter deux doigts agrandit la pièce autour d'eux, les rapprocher la réduit ; agrandie, un doigt la déplace (APP.planZoom) ; plan.js dessine.
// Mêmes gestes et mêmes calculs que dans l'image d'une caméra (cameras-zoom.js, APP.camZoom, appelé au geste seulement). C'est la caméra de la pièce qui s'approche (cadrer), pas une image étirée : textes et cibles de 44 px gardent leur taille,
// des noms cachés ont la place de revenir, et un élément se pose aussi juste agrandi. Jamais enregistré : remis à la pièce entière en changeant de pièce ou d'affichage, et par le présentoir quand il repart (revenir).
(function () {
  "use strict";
  const ENTIERE = { s: 1, u: 0.5, v: 0.5 }, PLEIN = { x: 1, y: 1 }; // vue : agrandissement, point de la pièce entière (fractions de son dessin) au centre du cadre
  let z = ENTIERE, cle = "", plan = null, g = null, laisse = false, agit = false, depart = null, image = 0; // agit : la vue a changé (un simple appui reste un appui)
  const ids = new Set(), poses = new Map(); // doigts posés sur la pièce : identifiants tactiles ; pointeurs {pointerId: élément touché}

  /** Caméra de volume.js agrandie selon z ; elle porte en plus zoom {s, x, y} : point agrandi = s * point + [x, y] */
  function cadrer(cam, vue) {
    const s = vue.s, x = s > 1 ? cam.w * (0.5 - s * vue.u) : 0, y = s > 1 ? cam.h * (0.5 - s * vue.v) : 0, zoom = { s, x, y };
    if (s <= 1) return Object.assign({}, cam, { zoom });
    return Object.assign({}, cam, { zoom, k: cam.k * s, p: (a, b, c) => { const q = cam.p(a, b, c); return [x + s * q[0], y + s * q[1]]; }, inv: (px, py, c) => cam.inv((px - x) / s, (py - y) / s, c) });
  }
  /** Retour en douceur à la pièce entière, de depart : part 0 à 1 */
  function mi(de, part) {
    const r = (a) => a + (0.5 - a) * part;
    return part >= 1 ? ENTIERE : APP.camZoom.limiter({ s: Math.pow(de.s, 1 - part), u: r(de.u), v: r(de.v) }, PLEIN);
  }
  function montrer() { if (!image) image = requestAnimationFrame(() => { image = 0; plan.poser(); }); }

  const doigts = (e) => [...e.touches].filter((t) => ids.has(t.identifier)).slice(0, 2);
  function lire(ds) {
    const r = plan.box.getBoundingClientRect(), a = ds[0], b = ds[1] || a;
    return { m: { x: ((a.clientX + b.clientX) / 2 - r.left) / r.width, y: ((a.clientY + b.clientY) / 2 - r.top) / r.height }, d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) };
  }
  // Second doigt posé : ce que le premier avait commencé (élément glissé, orientation, appui long) s'arrête là, comme un geste interrompu
  function interrompre() { [...poses].forEach(([id, n]) => { poses.delete(id); n.dispatchEvent(new PointerEvent("pointercancel", { pointerId: id, bubbles: true })); }); }
  // Doigt posé ou levé : le geste repart de la vue présente (aucun saut). Un seul doigt sur la pièce entière : laissé à la page ; sur un élément à déplacer ou pour orienter : laissé à plan.js
  function debut(e) {
    const ds = doigts(e);
    if (!ds.length || (ds.length === 1 && (z.s <= 1 || laisse || !plan.seul())) || !plan.sert()) { g = null; if (agit) finir(); return; }
    depart = null; g = Object.assign({ n: ds.length, z }, lire(ds));
    if (ds.length < 2) return;
    if (e.cancelable) e.preventDefault(); // ni zoom ni défilement de la page
    agit = true; interrompre(); laisse = false; APP.dragging = true; plan.box.classList.add("pince");
  }
  function finir() {
    agit = APP.dragging = false; plan.box.classList.remove("pince");
    if (z.s < APP.camZoom.RETOUR) z = ENTIERE;
    plan.poser(); APP.render();
  }
  function bouger(e) {
    const ds = g ? doigts(e) : []; if (!g || ds.length !== g.n) return;
    if (e.cancelable) e.preventDefault();
    agit = APP.dragging = true;
    const l = lire(ds), C = APP.camZoom;
    z = C.geste(g.z, g.m, g.d, l.m, l.d, PLEIN);
    // Pièce chargée, plus grande que son cadre : ce que ses bords ne laissent pas glisser fait défiler le cadre
    const reste = (m0, m, u0, u) => m - 0.5 - z.s * (u0 + (m0 - 0.5) / g.z.s - u), c = plan.cadre, r = plan.box.getBoundingClientRect();
    c.scrollLeft -= Math.round(reste(g.m.x, l.m.x, g.z.u, z.u) * r.width); c.scrollTop -= Math.round(reste(g.m.y, l.m.y, g.z.v, z.v) * r.height);
    plan.change(); montrer();
  }

  APP.planZoom = {
    cadrer, mi,
    /** plan.js : {box, cadre, sert() : une pièce en volume est affichée ; seul() : un doigt peut déplacer la pièce agrandie ; change() : la vue n'est plus celle de départ ; poser() : la redessiner} */
    brancher: function (p) {
      plan = p; const b = p.box;
      b.addEventListener("pointerdown", (e) => { if (e.isPrimary) { poses.clear(); laisse = false; } if (e.pointerType !== "mouse") poses.set(e.pointerId, e.target); }, true);
      b.addEventListener("touchstart", (e) => { if (e.touches.length === e.changedTouches.length) ids.clear(); [...e.changedTouches].forEach((t) => ids.add(t.identifier)); debut(e); }, { passive: false });
      b.addEventListener("touchmove", bouger, { passive: false });
      ["touchend", "touchcancel"].forEach((n) => b.addEventListener(n, (e) => { [...e.changedTouches].forEach((t) => ids.delete(t.identifier)); if (g) debut(e); }));
    },
    /** Vue de la pièce affichée (c : pièce et affichage ; changés : pièce entière) */
    vue: function (c) { if (c !== cle) { cle = c; this.remettre(); } plan.box.classList.toggle("zoome", z.s > 1); return z; },
    remettre: function () { z = ENTIERE; depart = null; },
    /** Élément pris par le doigt : il bouge, pas la pièce */
    laisser: function () { laisse = true; },
    /** Un geste est en cours : la pièce n'est pas reconstruite sous les doigts */
    tenu: () => agit,
    /** Présentoir qui revient à la vue de départ : part 0 à 1 ; null : interrompu */
    revenir: function (part) { if (part === null) { depart = null; return; } if (!depart && z.s <= 1) return; depart = depart || z; z = mi(depart, part); if (part >= 1) depart = null; }
  };
})();
// FIN
