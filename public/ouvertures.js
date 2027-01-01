// @zone plan | Portes et fenêtres de la pièce en volume (étapes ouvertures et porte-fenetre, demandes des 28 et 29/12) : place le long d'un mur, dessin SVG et vignettes, sans état (APP.baies) ; édition : meubles-edition.js.
// Ouverture {t, m, x, l, h} : t porte | portefenetre | fenetre, m mur 0 à 3 (volume.js), x en % de la place LIBRE du mur (0 et 100 : dans un angle, elle y reste quand la pièce ou l'ouverture change),
// l largeur et h hauteur en mètres. Porte et porte-fenêtre : posées au sol ; fenêtre : haut à 2,15 m, donc jusqu'au sol dès 2,15 m de hauteur. Mur du premier plan (pas dessiné) : son seuil, au sol.
(function () {
  "use strict";
  const V = APP.volume, borne = (v, a, b) => Math.max(a, Math.min(b, v)), CENT = 100, HAUT = 2.15, MARGE = 0.05;
  const CATALOGUE = { porte: { nom: "Porte", l: 0.9, h: 2.05, sol: true }, portefenetre: { nom: "Porte-fenêtre", l: 1.4, h: 2.15, sol: true }, fenetre: { nom: "Fenêtre", l: 1.4, h: 1.25 } };
  const type = (o) => (Object.prototype.hasOwnProperty.call(CATALOGUE, o.t) ? CATALOGUE[o.t] : null);

  // Telle qu'elle tient dans le mur : a à b le long du mur, z0 à z1 en hauteur
  function place(P, o) {
    const n = V.longueur(P, o.m), l = Math.min(o.l, n), a = (n - l) * o.x / CENT, max = P.h - MARGE, h = Math.min(o.h, max), z1 = (type(o) || {}).sol ? h : Math.min(max, Math.max(HAUT, h));
    return { a, b: a + l, z0: z1 - h, z1 };
  }
  const pc = (P, o, c) => { const l = Math.min(o.l, V.longueur(P, o.m)), j = V.longueur(P, o.m) - l; return j < 0.01 ? 50 : Math.round(borne(c - l / 2, 0, j) / j * 1e4) / CENT; }; // milieu voulu (m) -> x
  const niveau = (P, cam, o) => { const k = place(P, o); return cam.fond(o.m) ? (k.z0 + k.z1) / 2 : 0; };
  const milieu = (P, cam, o) => { const k = place(P, o); return cam.p(...V.surMur(P, o.m, (k.a + k.b) / 2, niveau(P, cam, o))); };
  // Point de l'écran -> {m, x} : au plus près, sur le mur le plus proche
  function viser(P, cam, o, px, py) {
    let mieux = null, d0 = Infinity;
    for (let m = 0; m < 4; m++) {
      const q = Object.assign({}, o, { m }), n = V.longueur(P, m), z = niveau(P, cam, q), a = cam.p(...V.surMur(P, m, 0, z)), b = cam.p(...V.surMur(P, m, n, z)), dx = b[0] - a[0], dy = b[1] - a[1];
      const u = borne(((px - a[0]) * dx + (py - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1), d = Math.hypot(a[0] + u * dx - px, a[1] + u * dy - py);
      if (d < d0 - 0.01) { d0 = d; mieux = { m, x: pc(P, q, u * n) }; }
    }
    return mieux;
  }
  // Taille changée : le milieu ne bouge pas, dans un angle elle y reste
  function changer(P, o, quoi) { const k = place(P, o), n = Object.assign({}, o, quoi); return Object.assign(n, { x: o.x === 0 || o.x === CENT ? o.x : pc(P, n, (k.a + k.b) / 2) }); }
  // Clavier : d mètres le long des murs, dans le sens des murs 0, 1, 2, 3 ; au bout d'un mur, le mur suivant
  function longer(P, o, d) {
    const s = (o.m < 2 ? 1 : -1) * Math.sign(d), j = V.longueur(P, o.m) - Math.min(o.l, V.longueur(P, o.m));
    if (j < 0.01 || o.x === (s > 0 ? CENT : 0)) { const m = (o.m + (d > 0 ? 1 : 3)) % 4, q = Object.assign({}, o, { m }); return Object.assign(q, { x: (m < 2) === (d > 0) ? 0 : CENT }); }
    return Object.assign({}, o, { x: Math.round(borne(o.x + s * Math.abs(d) / j * CENT, 0, CENT) * CENT) / CENT });
  }
  // Nouvelle ouverture : au plus près du milieu d'un mur dessiné, sans en recouvrir une autre tant qu'il y a la place
  function nouveau(P, cam, liste, t) {
    const T = CATALOGUE[t], murs = (t === "porte" ? [3, 0, 1, 2] : [0, 3, 1, 2]).sort((a, b) => cam.fond(b) - cam.fond(a));
    for (const m of murs) {
      const n = V.longueur(P, m), o = { t, m, x: 50, l: Math.min(T.l, n), h: Math.min(T.h, P.h) }, pris = liste.filter((q) => type(q) && q.m === m).map((q) => place(P, q)), l = [n / 2];
      for (let c = o.l / 2; c <= n - o.l / 2 + 0.001; c += 0.25) l.push(c);
      const c = l.sort((a, b) => Math.abs(a - n / 2) - Math.abs(b - n / 2)).filter((v) => !pris.some((k) => v - o.l / 2 < k.b + 0.1 && k.a < v + o.l / 2 + 0.1))[0];
      if (c !== undefined) return Object.assign(o, { x: pc(P, o, c) });
    }
    return { t, m: murs[0], x: 50, l: Math.min(T.l, V.longueur(P, murs[0])), h: Math.min(T.h, P.h) };
  }

  /** Portes et fenêtres dessinées : un <g class="vo-ouverture" data-ouverture=rang> chacune ; choisi : rang de celle choisie (mode Organiser) */
  function dessiner(P, cam, liste, choisi) {
    const pt = (o, t, z) => cam.p(...V.surMur(P, o.m, t, z)), xy = (q) => q.map((v) => v.toFixed(1)).join(",");
    const g = liste.map((o, i) => {
      if (!type(o)) return null;
      const k = place(P, o), f = [], fen = o.t !== "porte", pf = o.t === "portefenetre", seuil = (a) => V.svg("path", Object.assign({ class: "vo-seuil" + (fen ? " vo-seuil-f" : ""), d: "M" + xy(pt(o, k.a, 0)) + "L" + xy(pt(o, k.b, 0)) }, a));
      if (cam.fond(o.m)) { // dans l'épaisseur du mur (étape maquette) : embrasure, appui, puis battant ou vitres au fond, coupés au bord de l'ouverture
        const N = V.DEHORS[o.m], R = APP.rayons, E = 0.1, c = 0.06, q3 = (t, z, d) => { const s = V.surMur(P, o.m, t, z); return cam.p(s[0] + N[0] * d, s[1] + N[1] * d, z); }, carre = (a, b, z0, z1, d) => [q3(a, z0, d), q3(b, z0, d), q3(b, z1, d), q3(a, z1, d)], bord = R.direct(carre(k.a, k.b, k.z0, k.z1, 0));
        const pose = (cls, l, a) => { const q = R.commun(R.direct(l), bord); if (q) f.push(V.svg("polygon", Object.assign({ class: cls, points: q.map(xy).join(" ") }, a))); };
        pose("vo-embrasure vo-n", bord); pose("vo-appui vo-n", [q3(k.a, k.z0, 0), q3(k.b, k.z0, 0), q3(k.b, k.z0, E), q3(k.a, k.z0, E)]);
        if (o.ouverte) pose("vo-vitre vo-n", carre(k.a, k.b, k.z0, k.z1, E)); // porte au capteur ouvert (soleil.js) : le dehors
        else if (!fen) { pose("vo-battant vo-n", carre(k.a, k.b, k.z0, k.z1, E)); if (k.b - k.a > 0.4 && k.z1 > 0.6) pose("vo-panneau", carre(k.a + 0.12, k.b - 0.12, 0.15, k.z1 - 0.14, E)); }
        const n = Math.max(1, Math.round((k.b - k.a) / 0.7)), l = (k.b - k.a) / n;
        for (let j = 0; fen && j < n; j++) {
          const a = k.a + l * j + (j ? c / 2 : c), b = k.a + l * (j + 1) - (j < n - 1 ? c / 2 : c), z0 = k.z0 + c, z1 = k.z1 - c, w = b - a, h = z1 - z0; if (w < 0.02 || h < 0.02) continue;
          pose("vo-vitre vo-n", carre(a, b, z0, z1, E)); pose("vo-reflet", [q3(a + w * 0.15, z1, E), q3(a + w * 0.45, z1, E), q3(a + w * 0.05, z0 + h * 0.35, E), q3(a, z0 + h * 0.35, E), q3(a, z0 + h * 0.6, E)]);
        }
        if ((!fen || pf) && !o.ouverte) { const c2 = pt(o, (pf && n > 1 ? k.a + (k.b - k.a) * Math.ceil(n / 2) / n : k.b) - Math.min(0.12, (k.b - k.a) / 4), Math.min(1, k.z1 / 2)); f.push(V.svg("circle", { class: "vo-poignee vo-n", cx: c2[0].toFixed(1), cy: c2[1].toFixed(1), r: 2.2 })); }
        const a = cam.part(o.m); if (a < V.ENTIER) f.splice(0, f.length, V.svg("g", { opacity: a.toFixed(2) }, f.slice()), seuil({ opacity: (1 - a).toFixed(2) })); // mur en fondu (étape murs-fondu) : son seuil le relaie
        if (i === choisi) f.push(V.svg("polygon", { class: "vo-cerne", points: bord.map(xy).join(" ") }));
      } else f.push(seuil());
      return V.svg("g", { class: "vo-ouverture" + (i === choisi ? " vo-choisi" : ""), "data-ouverture": i }, f);
    }).filter(Boolean);
    return V.svg("g", { class: "vo-ouvertures" }, g);
  }
  // Petit dessin d'un type, sur un bout de mur, pour la fenêtre « Ajouter à la pièce »
  function vignette(t, w, h) {
    const T = CATALOGUE[t], P = { l: T.l + 0.8, p: 0.2, h: 2.4 }, cam = V.camera(P, V.VUE, w, h, { haut: 4, bas: 4, cote: 4 });
    V.degrades(); const mur = V.svg("polygon", { class: "vo-mur", points: [[0, 0], [P.l, 0], [P.l, P.h], [0, P.h]].map((q) => cam.p(q[0], 0, q[1]).map((v) => v.toFixed(1)).join(",")).join(" ") });
    return V.svg("svg", { class: "vo-vignette", width: w, height: h, viewBox: "0 0 " + w + " " + h, "aria-hidden": "true" }, [mur, dessiner(P, cam, [{ t, m: 0, x: 50, l: T.l, h: T.h }], null)]);
  }
  APP.baies = { CATALOGUE, type, place, milieu, viser, changer, longer, nouveau, dessiner, vignette };
})();
// FIN
