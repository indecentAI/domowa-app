// @zone plan | Pièce en volume (étape piece-volume, demande du 28/12) : géométrie et dessin SVG d'une pièce rectangulaire {l, p, h} en mètres, sans bibliothèque ni état (APP.volume) ; plan.js s'en sert pour la vue d'une pièce.
// Repère : x de 0 à l (longueur), y de 0 à p (largeur), z de 0 à h ; murs 0 (y = 0), 1 (x = l), 2 (y = p), 3 (x = 0). Vue [azimut, élévation] en degrés : projection parallèle
// (aucune déformation : une position à l'écran se retraduit exactement en mètres à une hauteur donnée) ; élévation 90 = vue de dessus. Seuls les murs du fond sont dessinés.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", RAD = Math.PI / 180;
  const VUE = [35, 30], ELEVATION = [15, 90]; // vue de départ ; bornes de l'élévation (jamais au ras du sol ni sous lui)
  const MARGES = { haut: 46, bas: 30, cote: 30 }, MARGES_2D = { haut: 46, bas: 30, cote: 42 }; // px : nom au-dessus et valeur au-dessous d'une forme placée au bord
  const svg = (t, a, enfants) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); (enfants || []).forEach((e) => n.appendChild(e)); return n; };
  const borne = (v, a, b) => Math.max(a, Math.min(b, v)), f1 = (v) => v.toFixed(1);

  // Caméra : la pièce entière dans w x h px. p(x, y, z) -> [px, py] ; inv(px, py, z) -> [x, y] ; prof(x, y) : plus grand = plus près ; fond(mur) : mur dessiné ; marges : celles de MARGES d'office
  function camera(P, vue, w, h, marges) {
    const M = marges || MARGES;
    const a = vue[0] * RAD, e = vue[1] * RAD, c = Math.cos(a), s = Math.sin(a), S = Math.sin(e), C = Math.cos(e);
    const brut = (x, y, z) => { const X = x - P.l / 2, Y = y - P.p / 2; return [X * c - Y * s, (X * s + Y * c) * S - z * C]; };
    const coins = []; for (const x of [0, P.l]) for (const y of [0, P.p]) for (const z of [0, P.h]) coins.push(brut(x, y, z));
    const X = coins.map((q) => q[0]), Y = coins.map((q) => q[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y);
    const k = Math.max(4, Math.min((w - 2 * M.cote) / (x1 - x0), (h - M.haut - M.bas) / (y1 - y0)));
    const ox = w / 2 - k * (x0 + x1) / 2, oy = M.haut + (h - M.haut - M.bas) / 2 - k * (y0 + y1) / 2;
    return {
      w, h, k, aplat: S,
      p: (x, y, z) => { const q = brut(x, y, z); return [ox + k * q[0], oy + k * q[1]]; },
      inv: (px, py, z) => { const u = (px - ox) / k, v = ((py - oy) / k + z * C) / S; return [u * c + v * s + P.l / 2, v * c - u * s + P.p / 2]; },
      prof: (x, y) => (x - P.l / 2) * s + (y - P.p / 2) * c,
      vers: (nx, ny) => nx * s + ny * c, // une face de normale (nx, ny) est vue si > 0
      fond: (mur) => C > 0.01 && [-c, s, c, -s][mur] < -0.001
    };
  }
  const longueur = (P, mur) => (mur % 2 ? P.p : P.l);
  // Point d'un mur : t mètres le long du mur, hauteur z
  const surMur = (P, mur, t, z) => (mur === 0 ? [t, 0, z] : mur === 1 ? [P.l, t, z] : mur === 2 ? [t, P.p, z] : [0, t, z]);

  // Dessin : sol et quadrillage au mètre, murs du fond, lueur des lampes ON (o.halos [{x, y, z, couleur, force 0-1}]), pied de chaque appareil (o.fils [{id, x, y, z, bout [px, py], sel, couvert (point au sol non dessiné : sous un texte)}]),
  // portes et fenêtres (o.murs : élément SVG de ouvertures.js, sur les murs), meubles (o.meubles : éléments SVG de meubles.js, entre la lueur et les pieds), longueur et largeur (o.cotes). Décor muet (aria-hidden) : les formes, elles, sont des boutons HTML posés par-dessus.
  let serie = 0;
  function dessin(P, cam, o) {
    const pts = (l) => l.map((q) => cam.p(q[0], q[1], q[2]).map(f1).join(",")).join(" "), trace = (q) => cam.p(q[0], q[1], q[2]).map(f1).join(" ");
    const sol = [[0, 0, 0], [P.l, 0, 0], [P.l, P.p, 0], [0, P.p, 0]], g = [], defs = [], id = "vo" + (serie++ % 1000);
    // Repères du haut et du bas (demande du 29/12) : ombre légère sous le sol, halo léger au-dessus des murs du fond ; traits superposés, sans flou (la pièce tourne sous le doigt sur une tablette ancienne) ; rien en vue de dessus
    const debout = cam.aplat < 0.96, fonds = [0, 1, 2, 3].filter((m) => cam.fond(m)), couches = (cls, a, l) => svg("g", { class: cls }, l.map((w) => svg(a.points ? "polygon" : "path", Object.assign({ "stroke-width": w }, a))));
    if (debout) g.push(couches("vo-ombre", { points: pts(sol), transform: "translate(0 " + f1(9 * (1 - cam.aplat) + 3) + ")" }, [3, 6, 9, 12, 15, 18, 21, 24, 27, 30]));
    const haut = fonds.map((m) => "M" + trace(surMur(P, m, 0, P.h)) + "L" + trace(surMur(P, m, longueur(P, m), P.h))).join("");
    if (debout) g.push(couches("vo-halo", { d: haut }, [4, 8, 12, 16, 20, 24, 28, 32, 36, 40, 44, 48]));
    g.push(svg("polygon", { class: "vo-sol", points: pts(sol) }));
    let d = "", v;
    for (v = 1; v < P.l; v++) d += "M" + trace([v, 0, 0]) + "L" + trace([v, P.p, 0]);
    for (v = 1; v < P.p; v++) d += "M" + trace([0, v, 0]) + "L" + trace([P.l, v, 0]);
    g.push(svg("path", { class: "vo-grille", d }));
    for (const m of fonds) { const n = longueur(P, m); g.push(svg("polygon", { class: m % 2 ? "vo-mur vo-mur-b" : "vo-mur", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, P.h), surMur(P, m, 0, P.h)]) })); }
    if (debout) { // murs éclairés en haut, dans l'ombre en bas : dégradé vertical, le même à tous les angles (hauteur d'un mur à l'écran : H px)
      const H = cam.p(0, 0, 0)[1] - cam.p(0, 0, P.h)[1];
      fonds.forEach((m) => { const n = longueur(P, m), a = cam.p(...surMur(P, m, 0, P.h)), b = cam.p(...surMur(P, m, n, P.h)), k = id + "m" + m;
        // axe : perpendiculaire au faîte incliné, pour que les bandes suivent le mur
        const dx = b[0] - a[0], dy = b[1] - a[1], q = dx * H / (dx * dx + dy * dy || 1);
        defs.push(svg("linearGradient", { id: k, gradientUnits: "userSpaceOnUse", x1: f1(a[0]), y1: f1(a[1]), x2: f1(a[0] - dy * q), y2: f1(a[1] + dx * q) }, [["vo-g-haut", 0, 0.15], ["vo-g-haut", 0.4, 0], ["vo-g-bas", 0.55, 0], ["vo-g-bas", 1, 0.38]].map((s) => svg("stop", { class: s[0], offset: s[1], "stop-opacity": s[2] }))));
        g.push(svg("polygon", { fill: "url(#" + k + ")", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, P.h), surMur(P, m, 0, P.h)]) })); });
      g.push(svg("path", { class: "vo-faite", d: haut }));
    }
    if (o.murs) g.push(o.murs);
    if (o.halos && o.halos.length) {
      defs.push(svg("clipPath", { id: id + "s" }, [svg("polygon", { points: pts(sol) })]));
      g.push(svg("g", { "clip-path": "url(#" + id + "s)" }, o.halos.map((q, i) => {
        const c = cam.p(q.x, q.y, 0), r = (1.1 + 0.5 * q.z) * cam.k;
        defs.push(svg("radialGradient", { id: id + "h" + i }, [svg("stop", { offset: 0, style: "stop-color:" + q.couleur, "stop-opacity": f1(q.force * 5) / 10 }), svg("stop", { offset: 1, style: "stop-color:" + q.couleur, "stop-opacity": 0 })]));
        return svg("ellipse", { cx: f1(c[0]), cy: f1(c[1]), rx: f1(r), ry: f1(r * cam.aplat), fill: "url(#" + id + "h" + i + ")" });
      })));
    }
    (o.meubles || []).forEach((e) => g.push(e));
    (o.fils || []).forEach((q) => { const l = svg("g", { class: "vo-fil" + (q.sel ? " vo-sel" : ""), "data-fil": q.id }, [svg("line", {}), svg("ellipse", { rx: q.couvert ? 0 : 4.4, ry: f1(4.4 * cam.aplat) })]); tendre(l, cam, q); g.push(l); });
    if (o.cotes) {
      const c = cam.p(P.l / 2, P.p / 2, 0), devant = [0, 1, 2, 3].filter((m) => cam.prof(...surMur(P, m, longueur(P, m) / 2, 0)) >= 0).slice(0, 2);
      devant.forEach((m) => { const n = longueur(P, m), q = cam.p(...surMur(P, m, n / 2, 0)), r = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
        const m2 = String(n).replace(".", ",") + " m", d = 4 * m2.length; // moitié du texte : jamais rogné
        const t = svg("text", { class: "vo-cote", x: f1(borne(q[0] + (q[0] - c[0]) / r * 24, d, cam.w - d)), y: f1(q[1] + (q[1] - c[1]) / r * 18 + 4), "text-anchor": "middle" }); t.textContent = m2; g.push(t); });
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
    camera: ["mur", 2.2], centrale: ["mur", 1.5], sirene: ["mur", 2.2], alarme: ["sol", -0.1], vanne: ["mur", 0.3], telecommande: ["sol", 0.75], purificateur: ["sol", 0.4], robot: ["sol", 0.1], repli: ["sol", 0.6], lave: ["mur", 0] };
  const mural = (famille) => (ACCROCHES[famille] || ACCROCHES.repli)[0] === "mur";
  function hauteur(P, famille) { const z = (ACCROCHES[famille] || ACCROCHES.repli)[1]; return z < 0 ? P.h + z : Math.min(P.h, z); }
  const BORD = 0.05; // m : centre d'un appareil posé contre un mur

  // Places d'office : pour chaque appareil {id, famille, z?, mur? (contre un mur : sinon d'après sa famille)} sans place, le point de son accroche le plus loin de ceux déjà placés, vu par une caméra de référence (mêmes places sur tous les
  // écrans, quelle que soit la vue choisie). pris : [{x, y, z}] -> {id: {x, y, z}}
  function placer(P, liste, pris) {
    const cam = camera(P, VUE, 900, 700), vus = pris.map((q) => cam.p(q.x, q.y, q.z)), out = {};
    const pas = Math.max(0.25, (P.l + P.p) / 40);
    liste.forEach((a) => {
      const z = a.z === undefined ? hauteur(P, a.famille) : a.z, l = [];
      if (a.mur === undefined ? mural(a.famille) : a.mur) { for (const m of [0, 3]) { const n = longueur(P, m); for (let t = 0.3; t <= n - 0.29; t += pas) { const q = surMur(P, m, t, z); l.push([Math.max(BORD, q[0]), Math.max(BORD, q[1])]); } } }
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
  // Vue 3D presque de dessus : places q [{x, y, z (m)}] à moins de min mètres écartées une fois pour toutes dans la pièce (vue de dessus de référence), puis rendues à l'écran : elles tournent avec elle, sans glisser
  function ecarterDessus(P, cam, q, min) {
    const ref = camera(P, [0, 90], cam.w, cam.h), l = ecarter(q.map((c) => ref.p(c.x, c.y, 0)), min * ref.k, cam.w, cam.h);
    return l.map((c, i) => { const v = ref.inv(c[0], c[1], 0); return cam.p(v[0], v[1], q[i].z); });
  }
  // Vue 2D (étape vue-2d) : formes dégagées avec leurs textes. boites : [gauche, haut, droite, bas] px pris autour de chaque point ; une forme que rien ne touche reste à sa place, les autres vont
  // l'une après l'autre à la place libre la plus proche de la leur, dans w x h (plus de place : la forme seule, sans ses textes) ; de plusieurs ordres, celui qui déplace le moins.
  // Place libre la plus proche : toujours au bord d'une forme déjà posée (ou sur place) : seuls ces bords sont essayés, du plus près au plus loin. Dernier résultat gardé (rendu sans changement).
  let degage = { cle: "", q: [] };
  function degager(points, boites, w, h) {
    const cle = JSON.stringify([points, boites, w, h]); if (degage.cle === cle) return degage.q.map((p) => p.slice());
    const touche = (x, y, a, q, b) => x - a[0] < q[0] + b[2] && q[0] - b[0] < x + a[2] && y - a[1] < q[1] + b[3] && q[1] - b[1] < y + a[3];
    const base = points.map((p, i) => { const a = boites[i]; return [borne(p[0], a[0], Math.max(a[0], w - a[2])), borne(p[1], a[1], Math.max(a[1], h - a[3]))]; });
    const rangs = base.map((p, i) => i), seul = base.map((p, i) => base.every((o, j) => j === i || !touche(p[0], p[1], boites[i], o, boites[j]))), SEULE = [25, 25, 25, 25], E = 0.01;
    function proche(p, a, pris, simple) {
      const X = [p[0]], Y = [p[1]], pres = (c) => (u, v) => Math.abs(u - c) - Math.abs(v - c); let mieux = null, d = Infinity;
      pris.forEach((o) => { const b = simple ? SEULE : o[1]; X.push(o[0][0] - b[0] - a[2] - E, o[0][0] + b[2] + a[0] + E); Y.push(o[0][1] - b[1] - a[3] - E, o[0][1] + b[3] + a[1] + E); });
      const xs = X.filter((x) => x >= a[0] && x <= w - a[2]).sort(pres(p[0])), ys = Y.filter((y) => y >= a[1] && y <= h - a[3]).sort(pres(p[1]));
      for (const x of xs) { const dx = (x - p[0]) * (x - p[0]); if (dx >= d) break;
        for (const y of ys) { const c = dx + (y - p[1]) * (y - p[1]); if (c >= d) break; if (!pris.some((o) => touche(x, y, a, o[0], simple ? SEULE : o[1]))) { mieux = [x, y]; d = c; break; } } }
      return mieux && { q: mieux, d };
    }
    function essai(ordre) {
      const q = base.slice(), pris = rangs.filter((i) => seul[i]).map((i) => [q[i], boites[i]]); let cout = 0;
      ordre.forEach((i) => { if (seul[i]) return;
        let a = boites[i], r = proche(base[i], a, pris); if (!r) { a = SEULE; r = proche(base[i], a, pris, true); cout += w * h; }
        if (r) { q[i] = r.q; cout += r.d; } pris.push([q[i], a]); });
      return { q, cout };
    }
    let mieux = essai(rangs);
    if (mieux.cout && points.length <= 24) for (const k of [0, 1]) for (const s of [1, -1]) { const e = essai(rangs.slice().sort((a, b) => s * (base[a][k] - base[b][k]) || a - b)); if (e.cout < mieux.cout) mieux = e; }
    degage = { cle, q: mieux.q };
    return mieux.q.map((p) => p.slice());
  }
  // Appareil gardé dans la pièce, collé au mur à moins de 25 cm (sauf libre)
  function caler(P, x, y, libre) { const c = (v, n) => { v = borne(v, BORD, n - BORD); return libre ? v : v < 0.25 ? BORD : n - v < 0.25 ? n - BORD : v; }; return [c(x, P.l), c(y, P.p)]; }
  const normer = (v) => (Array.isArray(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]) ? [((v[0] % 360) + 360) % 360, borne(v[1], ELEVATION[0], ELEVATION[1])] : VUE.slice());

  const dessus = (v) => [(Math.round(v[0] / 90) * 90) % 360, 90]; // vue 2D : de dessus, murs droits à l'écran (quart de tour le plus proche)

  const nb = (x) => String(Math.round(x * 100) / 100).replace(".", ",");
  const lireNb = (t) => { const v = Number(String(t).trim().replace(",", ".")); return String(t).trim() && isFinite(v) ? v : null; }; // virgule admise ; vide ou illisible : null

  APP.volume = { nb, lireNb, svg, VUE, camera, longueur, surMur, dessin, tendre, placer, ecarter, ecarterDessus, degager, caler, hauteur, mural, normer, dessus, MARGES_2D };
})();
// FIN
