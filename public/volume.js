// @zone plan | Pièce en volume (étape piece-volume, demande du 28/12) : géométrie et dessin SVG d'une pièce rectangulaire {l, p, h} en mètres, sans bibliothèque ni état (APP.volume) ; plan.js s'en sert pour la vue d'une pièce.
// Repère : x de 0 à l (longueur), y de 0 à p (largeur), z de 0 à h ; murs 0 (y = 0), 1 (x = l), 2 (y = p), 3 (x = 0). Vue [azimut, élévation] en degrés : projection parallèle
// (aucune déformation : une position à l'écran se retraduit exactement en mètres à une hauteur donnée) ; élévation 90 = vue de dessus. Seuls les murs du fond sont dessinés.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", RAD = Math.PI / 180;
  const VUE = [35, 30], ELEVATION = [15, 90]; // vue de départ ; bornes de l'élévation (jamais au ras du sol ni sous lui)
  const MARGES = { haut: 46, bas: 30, cote: 30 }; // px : nom au-dessus et valeur au-dessous d'une forme placée au bord
  const svg = (t, a, enfants) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); (enfants || []).forEach((e) => n.appendChild(e)); return n; };
  const borne = (v, a, b) => Math.max(a, Math.min(b, v)), f1 = (v) => v.toFixed(1);

  // Caméra : la pièce entière dans w x h px. p(x, y, z) -> [px, py] ; inv(px, py, z) -> [x, y] ; prof(x, y) : plus grand = plus près ; fond(mur) : mur dessiné
  function camera(P, vue, w, h) {
    const a = vue[0] * RAD, e = vue[1] * RAD, c = Math.cos(a), s = Math.sin(a), S = Math.sin(e), C = Math.cos(e);
    const brut = (x, y, z) => { const X = x - P.l / 2, Y = y - P.p / 2; return [X * c - Y * s, (X * s + Y * c) * S - z * C]; };
    const coins = []; for (const x of [0, P.l]) for (const y of [0, P.p]) for (const z of [0, P.h]) coins.push(brut(x, y, z));
    const X = coins.map((q) => q[0]), Y = coins.map((q) => q[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y);
    const k = Math.max(4, Math.min((w - 2 * MARGES.cote) / (x1 - x0), (h - MARGES.haut - MARGES.bas) / (y1 - y0)));
    const ox = w / 2 - k * (x0 + x1) / 2, oy = MARGES.haut + (h - MARGES.haut - MARGES.bas) / 2 - k * (y0 + y1) / 2;
    return {
      w, h, k, aplat: S,
      p: (x, y, z) => { const q = brut(x, y, z); return [ox + k * q[0], oy + k * q[1]]; },
      inv: (px, py, z) => { const u = (px - ox) / k, v = ((py - oy) / k + z * C) / S; return [u * c + v * s + P.l / 2, v * c - u * s + P.p / 2]; },
      prof: (x, y) => (x - P.l / 2) * s + (y - P.p / 2) * c,
      fond: (mur) => C > 0.01 && [-c, s, c, -s][mur] < -0.001
    };
  }
  const longueur = (P, mur) => (mur % 2 ? P.p : P.l);
  // Point d'un mur : t mètres le long du mur, hauteur z
  const surMur = (P, mur, t, z) => (mur === 0 ? [t, 0, z] : mur === 1 ? [P.l, t, z] : mur === 2 ? [t, P.p, z] : [0, t, z]);

  // Dessin : sol et quadrillage au mètre, murs du fond, lueur des lampes ON (o.halos [{x, y, z, couleur, force 0-1}]), pied de chaque appareil (o.fils [{id, x, y, z, bout [px, py], sel, couvert (point au sol non dessiné : sous un texte)}]),
  // longueur et largeur (o.cotes). Décor muet (aria-hidden) : les formes, elles, sont des boutons HTML posés par-dessus.
  let serie = 0;
  function dessin(P, cam, o) {
    const pts = (l) => l.map((q) => cam.p(q[0], q[1], q[2]).map(f1).join(",")).join(" "), trace = (q) => cam.p(q[0], q[1], q[2]).map(f1).join(" ");
    const sol = [[0, 0, 0], [P.l, 0, 0], [P.l, P.p, 0], [0, P.p, 0]], g = [], defs = [], id = "vo" + (serie++ % 1000);
    g.push(svg("polygon", { class: "vo-sol", points: pts(sol) }));
    let d = "", v;
    for (v = 1; v < P.l; v++) d += "M" + trace([v, 0, 0]) + "L" + trace([v, P.p, 0]);
    for (v = 1; v < P.p; v++) d += "M" + trace([0, v, 0]) + "L" + trace([P.l, v, 0]);
    g.push(svg("path", { class: "vo-grille", d }));
    for (let m = 0; m < 4; m++) if (cam.fond(m)) { const n = longueur(P, m); g.push(svg("polygon", { class: m % 2 ? "vo-mur vo-mur-b" : "vo-mur", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, P.h), surMur(P, m, 0, P.h)]) })); }
    if (o.halos && o.halos.length) {
      defs.push(svg("clipPath", { id: id + "s" }, [svg("polygon", { points: pts(sol) })]));
      g.push(svg("g", { "clip-path": "url(#" + id + "s)" }, o.halos.map((q, i) => {
        const c = cam.p(q.x, q.y, 0), r = (1.1 + 0.5 * q.z) * cam.k;
        defs.push(svg("radialGradient", { id: id + "h" + i }, [svg("stop", { offset: 0, style: "stop-color:" + q.couleur, "stop-opacity": f1(q.force * 5) / 10 }), svg("stop", { offset: 1, style: "stop-color:" + q.couleur, "stop-opacity": 0 })]));
        return svg("ellipse", { cx: f1(c[0]), cy: f1(c[1]), rx: f1(r), ry: f1(r * cam.aplat), fill: "url(#" + id + "h" + i + ")" });
      })));
    }
    (o.fils || []).forEach((q) => { const l = svg("g", { class: "vo-fil" + (q.sel ? " vo-sel" : ""), "data-fil": q.id }, [svg("line", {}), svg("ellipse", { rx: q.couvert ? 0 : 4.4, ry: f1(4.4 * cam.aplat) })]); tendre(l, cam, q); g.push(l); });
    if (o.cotes) {
      const c = cam.p(P.l / 2, P.p / 2, 0), devant = [0, 1, 2, 3].filter((m) => cam.prof(...surMur(P, m, longueur(P, m) / 2, 0)) >= 0).slice(0, 2);
      devant.forEach((m) => { const n = longueur(P, m), q = cam.p(...surMur(P, m, n / 2, 0)), r = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
        const t = svg("text", { class: "vo-cote", x: f1(q[0] + (q[0] - c[0]) / r * 24), y: f1(q[1] + (q[1] - c[1]) / r * 18 + 4), "text-anchor": "middle" }); t.textContent = String(n).replace(".", ",") + " m"; g.push(t); });
    }
    return svg("svg", { class: "vo-svg", width: cam.w, height: cam.h, viewBox: "0 0 " + cam.w + " " + cam.h, "aria-hidden": "true" }, [svg("defs", {}, defs)].concat(g));
  }
  // Pied d'un appareil : trait de sa forme (bout) à son point au sol
  function tendre(g, cam, q) {
    const a = cam.p(q.x, q.y, 0), b = q.bout || cam.p(q.x, q.y, q.z), l = g.firstChild, e = g.lastChild;
    l.setAttribute("x1", f1(a[0])); l.setAttribute("y1", f1(a[1])); l.setAttribute("x2", f1(b[0])); l.setAttribute("y2", f1(b[1]));
    e.setAttribute("cx", f1(a[0])); e.setAttribute("cy", f1(a[1]));
  }

  // Accroche et hauteur d'office d'un appareil d'après sa famille : [mur | sol, hauteur en m] ; hauteur négative : sous le plafond
  const ACCROCHES = { lampe: ["sol", -0.25], prise: ["mur", 0.35], chauffage: ["mur", 0.45], store: ["mur", 1.7], ouverture: ["mur", 2.05], serrure: ["mur", 1.1], enceinte: ["mur", 1], air: ["mur", 1.4], mouvement: ["mur", 2.2],
    camera: ["mur", 2.2], centrale: ["mur", 1.5], sirene: ["mur", 2.2], alarme: ["sol", -0.1], vanne: ["mur", 0.3], telecommande: ["sol", 0.75], purificateur: ["sol", 0.4], robot: ["sol", 0.1], repli: ["sol", 0.6] };
  function hauteur(P, famille) { const z = (ACCROCHES[famille] || ACCROCHES.repli)[1]; return z < 0 ? P.h + z : Math.min(P.h, z); }
  const BORD = 0.05; // m : centre d'un appareil posé contre un mur

  // Places d'office : pour chaque appareil {id, famille} sans place, le point de son accroche le plus loin de ceux déjà placés, vu par une caméra de référence (mêmes places sur tous les
  // écrans, quelle que soit la vue choisie). pris : [{x, y, z}] -> {id: {x, y, z}}
  function placer(P, liste, pris) {
    const cam = camera(P, VUE, 900, 700), vus = pris.map((q) => cam.p(q.x, q.y, q.z)), out = {};
    const pas = Math.max(0.25, (P.l + P.p) / 40);
    liste.forEach((a) => {
      const acc = ACCROCHES[a.famille] || ACCROCHES.repli, z = hauteur(P, a.famille), l = [];
      if (acc[0] === "mur") { for (const m of [0, 3]) { const n = longueur(P, m); for (let t = 0.3; t <= n - 0.29; t += pas) { const q = surMur(P, m, t, z); l.push([Math.max(BORD, q[0]), Math.max(BORD, q[1])]); } } }
      else for (let x = 0.5; x <= P.l - 0.49; x += pas) for (let y = 0.5; y <= P.p - 0.49; y += pas) l.push([x, y]);
      let mieux = [P.l / 2, P.p / 2], note = -1;
      l.forEach((c) => { const q = cam.p(c[0], c[1], z); let d = 420; vus.forEach((v) => { d = Math.min(d, Math.hypot((v[0] - q[0]) * 0.8, v[1] - q[1])); }); if (d > note + 0.5) { note = d; mieux = c; } });
      out[a.id] = { x: mieux[0], y: mieux[1], z }; vus.push(cam.p(mieux[0], mieux[1], z));
    });
    return out;
  }
  // Formes trop proches à l'écran (min px entre deux centres) : écartées l'une de l'autre, dans w x h ; leur pied, lui, reste à sa vraie place
  function ecarter(points, min, w, h) {
    const q = points.map((p) => p.slice()), m = 24;
    for (let tour = 0, bouge = true; bouge && tour < 80; tour++) {
      bouge = false;
      for (let i = 1; i < q.length; i++) for (let j = 0; j < i; j++) {
        let dx = q[i][0] - q[j][0], dy = q[i][1] - q[j][1], d = Math.hypot(dx, dy);
        if (d >= min) continue;
        if (d < 0.5) { dx = 1; dy = 0.3; d = Math.hypot(dx, dy); }
        const f = (min - d) / 2 + 0.3; bouge = true;
        q[i][0] += dx / d * f; q[i][1] += dy / d * f; q[j][0] -= dx / d * f; q[j][1] -= dy / d * f;
      }
      q.forEach((p) => { p[0] = borne(p[0], m, w - m); p[1] = borne(p[1], m, h - m); });
    }
    return q;
  }
  // Appareil gardé dans la pièce, collé au mur à moins de 25 cm (sauf libre)
  function caler(P, x, y, libre) { const c = (v, n) => { v = borne(v, BORD, n - BORD); return libre ? v : v < 0.25 ? BORD : n - v < 0.25 ? n - BORD : v; }; return [c(x, P.l), c(y, P.p)]; }
  const normer = (v) => (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [((v[0] % 360) + 360) % 360, borne(v[1], ELEVATION[0], ELEVATION[1])] : VUE.slice());

  APP.volume = { VUE, camera, dessin, tendre, placer, ecarter, caler, hauteur, normer };
})();
// FIN
