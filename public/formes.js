// @zone plan | Appareils en 3D dans la pièce en volume (étape formes-3d, demandes du 29/12) : crayon (volumes et faces dessinés en SVG par la caméra de volume.js), place d'un modèle dans la pièce (mur, sol, plafond, meuble), dessin, contour, vignette, dégradés ; sans état (APP.formes) ; catalogue : formes-modeles.js ; choix et état réel : formes-choix.js.
// Modèle : {type, cle, nom, pose (mur | sol | dessus | plafond), l, p, h (cm), dessin(d, e), zc?, z?, bas?} ; son repère, en cm : x à droite, y vers la pièce (dos en y = 0 pour un modèle de mur, centre au sol pour les autres), z vers le haut ;
// zc : hauteur de son milieu quand son repère part de ce milieu ; z ou bas : hauteur d'office de son milieu ou de son bas, en m (sans elles : celle de son type, ACCROCHES de volume.js). passage(e) -> [largeur, hauteur] (cm, depuis le bas) laissées libres par une porte dans cet état : la lumière du jour y entre.
(function () {
  "use strict";
  const V = APP.volume, f1 = (v) => v.toFixed(2), PI = Math.PI, borne = (v, a, b) => Math.max(a, Math.min(b, v));
  const tourner = (x, y, r) => { for (let k = 0; k < (r || 0) / 90; k++) [x, y] = [-y, x]; return [x, y]; };
  const rond = (x, y, r, n) => Array.from({ length: n || 36 }, (_, i) => [x + r * Math.cos(2 * PI * i / (n || 36)), y + r * Math.sin(2 * PI * i / (n || 36))]);
  function rr(x0, y0, x1, y1, r) { // rectangle à coins ronds
    const o = [];
    [[x1 - r, y1 - r], [x0 + r, y1 - r], [x0 + r, y0 + r], [x1 - r, y0 + r]].forEach(([x, y], q) => { for (let i = 0; i <= 6; i++) { const a = PI / 2 * (q + i / 6); o.push([x + r * Math.cos(a), y + r * Math.sin(a)]); } });
    return o;
  }
  function enveloppe(p) { // enveloppe convexe (Andrew)
    p = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const c = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]), demi = (l) => { const h = []; l.forEach((q) => { while (h.length > 1 && c(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop(); h.push(q); }); h.pop(); return h; };
    return demi(p).concat(demi(p.slice().reverse()));
  }
  const points = (l) => l.map((q) => f1(q[0]) + "," + f1(q[1])).join(" "), poly = (cls, l) => '<polygon class="fo-' + cls + '" points="' + points(l) + '"/>';
  const matiere = (m, g) => '<g class="fo-' + m + '">' + g + "</g>"; // --m : couleur de la matière (formes.css)

  // Vu de dos (étape pieces-fixes, demande du 29/12 : un appareil reste fixe dans la pièce quand la vue tourne) : les volumes, dessinés du fond vers l'avant pour une vue de face, sont rendus par fin() dans leur ordre
  // vu de derrière (APP.mobilier.ordonner, en cm) ; un dessin à plat de la face avant ne se voit plus, dos(g) dessine celui de l'arrière.
  // Crayon : cam (volume.js) ; o : {x, y, z (m), r (quart de tour), s (échelle), pose (posé sur quelque chose : ombre)}
  let serie = 0;
  function crayon(cam, o) {
    const s = o.s / 100, k = cam.k * s, S = cam.aplat;
    const pt = (x, y, z) => { const q = tourner(x * s, y * s, o.r); return cam.p(o.x + q[0], o.y + q[1], o.z + z * s); }, vers = (x, y) => { const q = tourner(x, y, o.r); return cam.vers(q[0], q[1]); };
    const verso = vers(0, 1) < -1e-6, fonds = [], pieces = [], INF = 1e3;
    const piece = (b, t) => { if (!verso) return t; if (b) pieces.push({ b, t }); else fonds.push(t); return ""; }; // b : boîte [x0, y0, z0, x1, y1, z1] ; sans boîte (ombre, lueur) : dessous
    const boite = (l, q) => { const o2 = []; for (const f of [Math.min, Math.max]) for (const i of [0, 1, 2]) o2.push(f(...l.map((v) => v[i])) + (f === Math.min ? -1 : 1) * (q || 0)); return o2; };
    const P3 = (l) => l.map((q) => pt(q[0], q[1], q[2])), rayon = (r) => f1(r * k), ellipse = (cls, q, r, a) => '<ellipse class="' + cls + '"' + (a || "") + ' cx="' + f1(q[0]) + '" cy="' + f1(q[1]) + '" rx="' + rayon(r) + '" ry="' + rayon(r * S) + '"/>';
    const plat = (o2, a, b, g) => '<g transform="matrix(' + [a[0] - o2[0], a[1] - o2[1], b[0] - o2[0], b[1] - o2[1], o2[0], o2[1]].map((v) => v.toFixed(5)).join(" ") + ')">' + g + "</g>";
    const degrade = (forme, u) => { const id = "fol" + (serie = (serie + 1) % 1e6); return ["<" + forme + 'Gradient id="' + id + '"' + u + '<stop offset="0" class="fo-st" stop-opacity="', '"/><stop offset="1" class="fo-st" stop-opacity="0"/></' + forme + "Gradient>", ' fill="url(#' + id + ')"/>']; };
    const face = (y, g) => plat(pt(0, y, 0), pt(1, y, 0), pt(0, y, -1), g); // dessin à plat (cm) sur la face avant : x à droite, y vers le bas
    return {
      pt, k, verso,
      face: (y, g, deux) => (!verso ? face(y, g) : deux ? piece([-INF, y, -INF, INF, y, INF], face(y, g)) : ""), // deux : se voit des deux côtés
      dos: (g) => (verso ? piece([-INF, -0.05, -INF, INF, -0.05, INF], '<g class="fo-dos">' + face(-0.05, g) + "</g>") : ""),
      fin: (t) => fonds.join("") + (pieces.length ? APP.mobilier.ordonner(pieces, vers(1, 0) >= 0 ? 1 : -1, -1).map((q) => q.t).join("") : "") + t,
      box: (x, y, z, l, p, h, m) => { const X = vers(1, 0) >= 0 ? x + l : x, Y = vers(0, 1) >= 0 ? y + p : y;
        return piece([x, y, z, x + l, y + p, z + h], matiere(m, poly("f1", P3([[x, Y, z], [x + l, Y, z], [x + l, Y, z + h], [x, Y, z + h]])) + poly("f2", P3([[X, y, z], [X, y + p, z], [X, y + p, z + h], [X, y, z + h]])) + poly("f0", P3([[x, y, z + h], [x + l, y, z + h], [x + l, y + p, z + h], [x, y + p, z + h]])))); },
      // volume de profil convexe : bloc (profil x, z ; de y0 à y1, face avant vue), dalle (profil x, y ; de z0 à z1, dessus vu), tube (profil y, z ; de x0 à x1)
      bloc: (l, y0, y1, m) => piece(boite(l.map((q) => [q[0], y0, q[1]]).concat(l.map((q) => [q[0], y1, q[1]]))), matiere(m, poly("fc", enveloppe(P3(l.map((q) => [q[0], y0, q[1]])).concat(P3(l.map((q) => [q[0], y1, q[1]]))))) + poly("f1", P3(l.map((q) => [q[0], verso ? y0 : y1, q[1]]))))),
      dalle: (l, z0, z1, m) => piece(boite(l.map((q) => [q[0], q[1], z0]).concat(l.map((q) => [q[0], q[1], z1]))), matiere(m, poly("fc", enveloppe(P3(l.map((q) => [q[0], q[1], z0])).concat(P3(l.map((q) => [q[0], q[1], z1]))))) + poly("f0", P3(l.map((q) => [q[0], q[1], z1]))))),
      tube: (l, x0, x1, m) => piece(boite(l.map((q) => [x0, q[0], q[1]]).concat(l.map((q) => [x1, q[0], q[1]]))), matiere(m, poly("fc", enveloppe(P3(l.map((q) => [x0, q[0], q[1]])).concat(P3(l.map((q) => [x1, q[0], q[1]]))))) + poly("f2", P3(l.map((q) => [vers(1, 0) >= 0 ? x1 : x0, q[0], q[1]]))))),
      // volume de révolution, axe vertical : [[z, rayon], …] du bas vers le haut
      tour: (x, y, l, m) => {
        let g = ""; const F = m === "lumiere" ? "" : ' fill="url(#fog-' + m + ')"', cls = m === "lumiere" ? "fo-f0" : "fo-ft";
        for (let i = 1; i < l.length; i++) {
          const b = pt(x, y, l[i - 1][0]), h = pt(x, y, l[i][0]), rb = l[i - 1][1] * k, rh = l[i][1] * k, D = (b[1] - h[1]) / (S || 1e-3);
          if (Math.abs(rh - rb) >= D) { g += rb > rh ? ellipse(cls, b, l[i - 1][1], F) : ellipse(cls, h, l[i][1], F); continue; }
          const n = (rh - rb) / D, c = Math.sqrt(1 - n * n), T = (q, r, g2) => f1(q[0] + g2 * r * c) + " " + f1(q[1] + r * n * S), arc = (r) => "A" + f1(r) + " " + f1(r * S) + " 0 ";
          g += '<path class="' + cls + '"' + F + ' d="M' + T(h, rh, 1) + "L" + T(b, rb, 1) + arc(rb) + (n < 0 ? 1 : 0) + " 1 " + T(b, rb, -1) + "L" + T(h, rh, -1) + arc(rh) + (n > 0 ? 1 : 0) + " 1 " + T(h, rh, 1) + 'Z"/>';
        }
        const e = l[l.length - 1], R = Math.max(...l.map((q) => q[1]));
        return piece([x - R, y - R, l[0][0], x + R, y + R, e[0]], matiere(m, g + ellipse("fo-f0", pt(x, y, e[0]), e[1])));
      },
      boule: (x, y, z, r, m) => { const q = pt(x, y, z); return piece(boite([[x, y, z]], r), matiere(m, '<circle class="' + (m === "lumiere" ? "fo-f0" : 'fo-ft" fill="url(#fob-' + m + ")") + '" cx="' + f1(q[0]) + '" cy="' + f1(q[1]) + '" r="' + rayon(r) + '"/>')); },
      ligne: (l, w, m) => piece(boite(l), matiere(m, '<polyline class="fo-li" points="' + points(P3(l)) + '" stroke-width="' + f1(Math.max(1, w * k)) + '"/>')),
      plan: (l, cls) => piece(boite(l), poly(cls, P3(l))),
      // lueur ronde (halo) ou montante (lueur, sur la face avant) : couleur de la lampe, ou d'une matière (m)
      halo: (x, y, z, r, a, m) => { const q = pt(x, y, z), d = degrade("radial", ">"); return piece(null, '<g class="fo-lueur' + (m ? " fo-" + m : "") + '">' + d[0] + (a || 0.55) + d[1] + '<circle cx="' + f1(q[0]) + '" cy="' + f1(q[1]) + '" r="' + rayon(r) + '"' + d[2] + "</g>"); },
      lueur: (y, x0, y0, l, h) => { const d = degrade("linear", ' x1="0" y1="1" x2="0" y2="0">'); return piece(null, '<g class="fo-lueur">' + d[0] + 0.75 + d[1] + face(y, '<rect x="' + x0 + '" y="' + y0 + '" width="' + l + '" height="' + h + '"' + d[2]) + "</g>"); },
      ombre: (x, y, r) => (o.pose ? piece(null, ellipse("fo-ombre", pt(x, y, 0), r)) : ""),
      dessus: (z, g) => piece([-INF, -INF, z, INF, INF, z], plat(pt(0, 0, z), pt(1, 0, z), pt(0, 1, z), g))
    };
  }
  // Dégradés des volumes ronds, un par matière, et l'écran d'une télévision : posés une fois dans la page
  const MATIERES = ["blanc", "gris", "noir", "metal", "bois", "tissu", "cuivre", "rouge", "rouge2", "ambre", "vert", "accent", "opale", "chaud"];
  function degrades() {
    if (document.getElementById("foDegrades")) return;
    const st = (o, n) => '<stop offset="' + o + '" class="fo-n' + n + '"/>', n = document.createElement("div"); n.id = "foDegrades"; n.setAttribute("aria-hidden", "true");
    n.innerHTML = '<svg width="0" height="0"><defs>' + MATIERES.map((m) => '<linearGradient id="fog-' + m + '" class="fo-' + m + '">' + st(0, 74) + st(0.32, 100) + st(1, 52) + '</linearGradient><radialGradient id="fob-' + m + '" class="fo-' + m + '" cx=".36" cy=".3" r=".75">' + st(0, 100) + st(0.45, 90) + st(1, 46) + "</radialGradient>").join("") +
      '<linearGradient id="fog-tv" x1="0" y1="0" x2="1" y2="1"><stop offset="0" class="fo-te1"/><stop offset=".6" class="fo-te2"/><stop offset="1" class="fo-te3"/></linearGradient></defs></svg>';
    document.body.appendChild(n);
  }

  // Petit appareil agrandi (6 fois au plus) pour rester visible : K px par mètre d'une vue de référence, la même quand la pièce tourne
  const VISIBLE = 34, PRES = 0.35; // px ; m : dos contre un mur aussi près (ou collé à lui, pour un grand appareil)
  const reference = (P, w, h) => V.camera(P, [45, 30], w, h).k;
  const echelle = (m, K) => Math.min(6, Math.max(1, VISIBLE * 100 / (Math.max(m.l, m.h) * K)));
  const auMilieu = (m) => m.pose === "mur" || m.pose === "plafond"; // sa hauteur est celle de son milieu ; sinon, de son bas
  /** Hauteur d'office (m) d'un modèle : la même sur tous les écrans. appui : dessus du meuble sous lui, ou null */
  function hauteur(P, m, appui) {
    const demi = m.h / 200, cm = (v) => Math.round(v * 100) / 100;
    if (m.pose === "plafond") return cm(Math.max(0, P.h - demi));
    if (m.pose === "sol") return 0;
    if (m.pose === "dessus" && appui) return appui;
    if (m.bas !== undefined) return cm(borne(m.bas + demi, 0, Math.max(demi, P.h - demi)));
    return Math.min(P.h, m.z === undefined ? V.hauteur(P, m.type) : m.z);
  }
  /** Place d'un modèle en q {x, y, z (m)} : {o (repère du crayon), b (boîte [x0, y0, z0, x1, y1, z1]), c (milieu), pied [x, y] (q sans ce qui sortirait du mur ou de la pièce), voile (grand, sur un mur du premier plan : translucide, seule chose qui dépende de la vue), tablette, flotte, tige (m jusqu'au plafond)} */
  function placer(P, cam, m, q, K, appui) {
    const s = echelle(m, K), L = m.l * s / 100, D = m.p * s / 100, H = m.h * s / 100, mural = m.pose === "mur";
    const d = [q.y, P.l - q.x, P.p - q.y, q.x]; let n = 0; for (let i = 1; i < 4; i++) if (d[i] < d[n] - 1e-6) n = i;
    const contre = m.pose !== "plafond" && d[n] <= Math.max(PRES, m.p / 200 + 0.03);
    const r = n * 90, f = tourner(0, 1, r), devant = contre && cam.vers(f[0], f[1]) < -1e-6, travers = r % 180 !== 0, lx = travers ? D : L, ly = travers ? L : D;
    let x = borne(q.x, Math.min(P.l, lx) / 2, P.l - Math.min(P.l, lx) / 2), y = borne(q.y, Math.min(P.p, ly) / 2, P.p - Math.min(P.p, ly) / 2);
    const pied = !contre ? [x, y] : travers ? [q.x, y] : [x, q.y];
    if (contre) { if (n === 0) y = ly / 2; else if (n === 2) y = P.p - ly / 2; else if (n === 1) x = P.l - lx / 2; else x = lx / 2; }
    const bas = borne(auMilieu(m) ? q.z - H / 2 : q.z, 0, Math.max(0, P.h - H)), haut = m.pose === "plafond" && q.z + m.h / 200 >= P.h - 0.02 ? Math.max(0, P.h - H) : bas;
    const tenu = haut < 0.02 || (!!appui && Math.abs(haut - appui) < 0.02), tablette = m.pose === "dessus" && contre && !tenu; // en hauteur contre un mur : posé sur une tablette
    const o = { x, y, z: haut + (m.zc || 0) * s / 100, r, s, pose: m.pose !== "mur" && (tenu || tablette) };
    const b = [x - lx / 2, y - ly / 2, haut, x + lx / 2, y + ly / 2, haut + H];
    if (mural) { o.x = x - f[0] * D / 2; o.y = y - f[1] * D / 2; } // son repère part de son dos
    return { o, b, pied, c: [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, haut + H / 2], voile: devant && mural && L > 0.7, tablette, flotte: m.pose !== "plafond" && !o.pose && !(contre && mural), tige: m.pose === "plafond" ? Math.max(0, P.h - haut - H) : 0 };
  }
  /** Passage d'une porte connectée ouverte, contre un mur : {m, k: {a, b, z0, z1}} comme une ouverture placée (ouvertures.js), sinon null ; g : sa place (placer) */
  function passage(P, m, g, e) {
    const v = m.passage && !e.nul && !g.flotte ? m.passage(e) : null; if (!v || v[1] < 1) return null;
    const mur = g.o.r / 90, t = mur % 2 ? g.c[1] : g.c[0], l = v[0] * g.o.s / 200;
    return { m: mur, k: { a: Math.max(0, t - l), b: Math.min(V.longueur(P, mur), t + l), z0: g.b[2], z1: Math.min(P.h, g.b[2] + v[1] * g.o.s / 100) } };
  }
  const coins = (b) => { const l = []; for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) l.push([x, y, z]); return l; };
  /** Demi-largeur et demi-hauteur à l'écran (px) de sa boîte */
  function demi(cam, b) { const c = coins(b).map((q) => cam.p(q[0], q[1], q[2])), X = c.map((q) => q[0]), Y = c.map((q) => q[1]); return [(Math.max(...X) - Math.min(...X)) / 2, (Math.max(...Y) - Math.min(...Y)) / 2]; }
  const coque = (cam, b) => enveloppe(coins(b).map((q) => cam.p(q[0], q[1], q[2]))), contour = (cam, b) => points(coque(cam, b));
  /** Dessin (texte SVG) d'un modèle m à sa place g (placer), dans l'état e */
  function dessin(cam, m, g, e) {
    const d = crayon(cam, g.o), t = g.tige > 0.02 ? d.ligne([[0, 0, m.h - 1], [0, 0, m.h + g.tige * 100 / g.o.s]], 0.8, "gris") : "", l = Math.max(m.l, 14);
    return d.fin(t + (g.tablette ? d.box(-l * 0.6, -m.p / 2, -1.4, l * 1.2, m.p, 1.4, "socle") : "") + m.dessin(d, e));
  }
  /** Petit dessin d'un modèle, sur un pan de mur, un bout de sol ou sous le plafond : élément SVG de w x h */
  function vignette(m, w, h, e) {
    const mur = m.pose === "mur", q = 1.12, P = { l: m.l * q / 100, p: Math.max(m.p * (mur ? 1.02 : q), m.l * 0.12) / 100, h: m.h * (mur ? 1.16 : 1.04) / 100 }, cam = V.camera(P, V.VUE, w, h, { haut: 6, bas: 6, cote: 6 });
    const p = (l) => points(l.map((x) => cam.p(x[0], x[1], x[2]))), o = { x: P.l / 2, y: mur ? 0 : P.p / 2, z: mur ? (m.zc !== undefined ? m.zc / 100 * 1.12 : m.h * 0.07 / 100) : 0, r: 0, s: 1, pose: true };
    const fond = mur ? [[0, 0, 0], [P.l, 0, 0], [P.l, 0, P.h], [0, 0, P.h]] : m.pose === "plafond" ? null : [[0, 0, 0], [P.l, 0, 0], [P.l, P.p, 0], [0, P.p, 0]], n = V.svg("svg", { class: "vo-vignette", width: w, height: h, viewBox: "0 0 " + w + " " + h, "aria-hidden": "true" });
    degrades(); V.degrades(); n.innerHTML = (fond ? '<polygon class="' + (mur ? "vo-mur" : "vo-sol") + '" points="' + p(fond) + '"/>' : "") + m.dessin(crayon(cam, o), e);
    return n;
  }
  APP.formes = { rond, rr, reference, hauteur, placer, passage, demi, coque, contour, dessin, vignette, degrades, auMilieu, echelle, PRES };
})();
// FIN
