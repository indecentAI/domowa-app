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

  // Halo sous la pièce : demi-axes en mètres d'un ovale qui la dépasse de tous les côtés, plus rond qu'elle
  const halo = (P) => [0.82 * (0.65 * P.l + 0.35 * P.p), 0.82 * (0.65 * P.p + 0.35 * P.l)];
  // Caméra : la pièce entière dans w x h px. p(x, y, z) -> [px, py] ; inv(px, py, z) -> [x, y] ; prof(x, y) : plus grand = plus près ; fond(mur) : mur dessiné ; leve : hauteur en mètres de la pièce au-dessus de son halo ; halo : ses demi-axes en mètres ; marges : celles de MARGES d'office, plus cette hauteur
  function camera(P, vue, w, h, marges) {
    const a = vue[0] * RAD, e = vue[1] * RAD, c = Math.cos(a), s = Math.sin(a), S = Math.sin(e), C = Math.cos(e);
    const M = marges || MARGES, leve = marges ? 0 : borne(h * 0.09, 34, 58), l = leve * C; // px entre la pièce et son halo : à la verticale, puis à l'écran
    const brut = (x, y, z) => { const X = x - P.l / 2, Y = y - P.p / 2; return [X * c - Y * s, (X * s + Y * c) * S - z * C]; };
    const X = (P.l * Math.abs(c) + P.p * Math.abs(s)) / 2, bas = (P.l * Math.abs(s) + P.p * Math.abs(c)) / 2 * S, haut = bas + P.h * C; // demi-largeur, dessous et dessus de la pièce autour du centre de son sol
    const k = Math.max(4, Math.min((w / 2 - M.cote) / X, (h - M.haut - M.bas - l) / (haut + bas)));
    const ox = w / 2, oy = Math.min(M.haut + (h - M.haut - M.bas) / 2 + k * (haut - bas) / 2, h - M.bas - l - k * bas), H = halo(P);
    const q = Math.min(1, w / 2 / (k * Math.hypot(H[0] * c, H[1] * s)), Math.min(oy + l, h - oy - l) / (k * S * Math.hypot(H[0] * s, H[1] * c))); // halo réduit pour tenir dans la place, jamais la pièce
    return {
      w, h, k, aplat: S, leve: leve / k, halo: H.map((v) => v * q),
      p: (x, y, z) => { const q = brut(x, y, z); return [ox + k * q[0], oy + k * q[1]]; },
      inv: (px, py, z) => { const u = (px - ox) / k, v = ((py - oy) / k + z * C) / S; return [u * c + v * s + P.l / 2, v * c - u * s + P.p / 2]; },
      prof: (x, y) => (x - P.l / 2) * s + (y - P.p / 2) * c,
      vers: (nx, ny) => nx * s + ny * c, // une face de normale (nx, ny) est vue si > 0
      fond: (mur) => C > 0.01 && [-c, s, c, -s][mur] < -0.001,
      face: (mur) => C > 0.01 && [-c, s, c, -s][mur] > 0.001
    };
  }
  const longueur = (P, mur) => (mur % 2 ? P.p : P.l);
  // Point d'un mur : t mètres le long du mur, hauteur z
  const surMur = (P, mur, t, z) => (mur === 0 ? [t, 0, z] : mur === 1 ? [P.l, t, z] : mur === 2 ? [t, P.p, z] : [0, t, z]);

  // Contour de la pièce à la hauteur z : rectangle réduit de r m, puis élargi de e m (coins ronds), décalé de dx, dy m
  function pourtour(P, r, e, dx, dy, z) {
    const l = [], a0 = Math.min(r, P.l / 2), b0 = Math.min(r, P.p / 2);
    [[P.l - a0, P.p - b0, 0], [a0, P.p - b0, 1], [a0, b0, 2], [P.l - a0, b0, 3]].forEach(([x, y, q]) => { for (let i = 0; i <= 6; i++) { const a = Math.PI / 2 * (q + i / 6); l.push([x + dx + e * Math.cos(a), y + dy + e * Math.sin(a), z]); } });
    return l;
  }
  // Éclairage des murs du fond par les lampes (étape lumiere) : par mur, une tache ronde de rayon R autour du point du mur en face de chaque lampe, d'autant plus faible que la lampe en est loin (part 0-1) ;
  // les 8 lampes les plus fortes seulement (tablette lente)
  function eclairer(P, cam, lampes, fonds, pts) {
    const R = 1.1 * P.h, fortes = lampes.map((q, i) => ({ q, i })).sort((a, b) => b.q.force - a.q.force).slice(0, 8);
    return fonds.map((mur) => {
      const n = longueur(P, mur), taches = [];
      fortes.forEach(({ q, i }) => {
        const loin = mur === 0 ? q.y : mur === 1 ? P.l - q.x : mur === 2 ? P.p - q.y : q.x, part = Math.max(0, 1 - loin / (1.6 * R)), t = mur % 2 ? q.y : q.x;
        if (part < 0.05) return;
        const o0 = cam.p(...surMur(P, mur, t, q.z)), u = cam.p(...surMur(P, mur, t + R, q.z)), v = cam.p(...surMur(P, mur, t, q.z + R));
        taches.push({ i, part, matrice: "matrix(" + [u[0] - o0[0], u[1] - o0[1], v[0] - o0[0], v[1] - o0[1], o0[0], o0[1]].map((x) => x.toFixed(2)).join(" ") + ")" });
      });
      return { mur, taches, contour: pts([surMur(P, mur, 0, 0), surMur(P, mur, n, 0), surMur(P, mur, n, P.h), surMur(P, mur, 0, P.h)]) };
    }).filter((e) => e.taches.length);
  }

  // Dessin : sol et quadrillage au mètre, murs du fond, lumière des lampes ON (o.halos [{x, y, z, couleur, force 0-1, age?, part?}] : sol, murs, halo sous la pièce), pied de chaque appareil (o.fils [{id, x, y, z, bout [px, py], sel, couvert (point au sol non dessiné : sous un texte)}]),
  // portes et fenêtres (o.murs : élément SVG de ouvertures.js, sur les murs), meubles (o.meubles : éléments SVG de meubles.js, entre la lueur et les pieds), longueur et largeur (o.cotes), halo, ombre et tranche de la pièce en lévitation (o.sol). Décor muet (aria-hidden) : les formes, elles, sont des boutons HTML posés par-dessus.
  let serie = 0;
  function dessin(P, cam, o) {
    const pts = (l) => l.map((q) => cam.p(q[0], q[1], q[2]).map(f1).join(",")).join(" "), trace = (q) => cam.p(q[0], q[1], q[2]).map(f1).join(" ");
    const sol = [[0, 0, 0], [P.l, 0, 0], [P.l, P.p, 0], [0, P.p, 0]], g = [], defs = [], id = "vo" + (serie++ % 1000);
    const fonds = [0, 1, 2, 3].filter((m) => cam.fond(m));
    // Pièce en lévitation (demandes du 29/12) : halo et ombre à cam.leve sous le sol, l'ombre en mètres dans le repère de la pièce : elle tourne et s'aplatit avec elle, toujours du même côté. Un dégradé et des aplats superposés, sans flou (la pièce tourne sous le doigt sur une tablette ancienne)
    if (o.sol) {
      const H = cam.halo, z = -cam.leve, o0 = cam.p(P.l / 2, P.p / 2, z), ox = cam.p(P.l / 2 + H[0], P.p / 2, z), oy = cam.p(P.l / 2, P.p / 2 + H[1], z), R = Math.min(P.l, P.p) * 0.3;
      defs.push(svg("radialGradient", { id: id + "g" }, [[0, 1], [0.55, 1], [0.66, 0.78], [0.76, 0.46], [0.86, 0.18], [0.94, 0.04], [1, 0]].map((q) => svg("stop", { class: "vo-lueur", offset: q[0], "stop-opacity": q[1] }))));
      g.push(svg("circle", { class: "vo-halo", r: 1, fill: "url(#" + id + "g)", transform: "matrix(" + [ox[0] - o0[0], ox[1] - o0[1], oy[0] - o0[0], oy[1] - o0[1], o0[0], o0[1]].map((v) => v.toFixed(2)).join(" ") + ")" }));
      // Lampes ON : la lumière de la plus forte réchauffe le halo sous la pièce
      const f = (o.halos || []).slice().sort((a, b) => !!a.part - !!b.part || b.force - a.force)[0];
      if (f) {
        defs.push(svg("radialGradient", { id: id + "c" }, [[0, 1], [0.55, 1], [0.76, 0.46], [1, 0]].map((q) => svg("stop", { offset: q[0], style: "stop-color:" + f.couleur, "stop-opacity": q[1] }))));
        const seule = o.halos.filter((q) => !q.part).length === (f.part ? 0 : 1), a = { class: "vo-chaud", r: 1, fill: "url(#" + id + "c)", opacity: (0.5 * f.force).toFixed(2), transform: g[g.length - 1].getAttribute("transform") };
        const froid = g[g.length - 1]; // le halo bleu s'efface devant le chaud (les deux superposés donnent du gris)
        if (!f.part) froid.classList.add("vo-tiede");
        if (seule && (f.age !== undefined || f.part)) {
          a.class += f.part ? " vo-part" : " vo-nait"; a.style = "animation-delay:-" + Math.round(f.age || 0) + "ms";
          froid.classList.add(f.part ? "vo-refroidit" : "vo-tiedit"); froid.setAttribute("style", a.style);
        }
        g.push(svg("circle", a));
      }
      g.push(svg("g", { class: "vo-ombre" }, Array.from({ length: 20 }, (_, i) => svg("polygon", { points: pts(pourtour(P, R, R * 0.05 * i, 0.016 * R * i, 0.011 * R * i, z)) }))));
      const ep = Math.min(0.12, 7 / cam.k); // tranche du sol
      for (const m of [0, 1, 2, 3]) if (cam.face(m)) { const n = longueur(P, m); g.push(svg("polygon", { class: "vo-tranche", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, -ep), surMur(P, m, 0, -ep)]) })); }
    }
    g.push(svg("polygon", { class: "vo-sol", points: pts(sol) }));
    let d = "", v;
    for (v = 1; v < P.l; v++) d += "M" + trace([v, 0, 0]) + "L" + trace([v, P.p, 0]);
    for (v = 1; v < P.p; v++) d += "M" + trace([0, v, 0]) + "L" + trace([P.l, v, 0]);
    g.push(svg("path", { class: "vo-grille", d }));
    for (const m of fonds) { const n = longueur(P, m); g.push(svg("polygon", { class: m % 2 ? "vo-mur vo-mur-b" : "vo-mur", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, P.h), surMur(P, m, 0, P.h)]) })); }
    // Lumière (étape lumiere) : dégradé de chaque lampe ON, employé au sol, sur les murs du fond et sous la pièce ; une lampe qui vient de passer ON ou OFF (q.age, ms ; q.part : OFF) monte ou descend
    // en --t-lumiere (plan.css), reprise là où elle en était si la pièce est redessinée entre-temps
    const L = o.halos || [], anime = (q, a) => { if (q.age !== undefined || q.part) { a.class = (a.class ? a.class + " " : "") + (q.part ? "vo-part" : "vo-nait"); a.style = "animation-delay:-" + Math.round(q.age || 0) + "ms"; } return a; };
    L.forEach((q, i) => defs.push(svg("radialGradient", { id: id + "h" + i }, [[0, 1], [0.45, 0.42], [1, 0]].map((s) => svg("stop", { offset: s[0], style: "stop-color:" + q.couleur, "stop-opacity": (q.force * s[1] / 2).toFixed(2) })))));
    if (o.sol && fonds.length) eclairer(P, cam, L, fonds, pts).forEach((e) => { // les murs, sous leurs portes et fenêtres
      defs.push(svg("clipPath", { id: id + "m" + e.mur }, [svg("polygon", { points: e.contour })]));
      g.push(svg("g", { class: "vo-murlum", "clip-path": "url(#" + id + "m" + e.mur + ")" }, e.taches.map((t) => svg("circle", anime(L[t.i], { r: 1, fill: "url(#" + id + "h" + t.i + ")", opacity: t.part.toFixed(2), transform: t.matrice })))));
    });
    if (o.murs) g.push(o.murs);
    if (L.length) {
      defs.push(svg("clipPath", { id: id + "s" }, [svg("polygon", { points: pts(sol) })]));
      g.push(svg("g", { "clip-path": "url(#" + id + "s)" }, L.map((q, i) => {
        const c = cam.p(q.x, q.y, 0), r = (1.1 + 0.5 * q.z) * cam.k;
        return svg("ellipse", anime(q, { cx: f1(c[0]), cy: f1(c[1]), rx: f1(r), ry: f1(r * cam.aplat), fill: "url(#" + id + "h" + i + ")" }));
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

  APP.volume = { nb, lireNb, svg, VUE, camera, longueur, surMur, pourtour, eclairer, dessin, tendre, placer, ecarter, ecarterDessus, degager, caler, hauteur, mural, normer, dessus, MARGES_2D };
})();
// FIN
