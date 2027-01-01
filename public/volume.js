// @zone plan | Pièce en volume (étape piece-volume, demande du 28/12) : géométrie et dessin SVG d'une pièce rectangulaire {l, p, h} en mètres, sans bibliothèque ni état (APP.volume) ; plan.js s'en sert pour la vue d'une pièce ; lumière du jour : rayons.js.
// Repère : x de 0 à l (longueur), y de 0 à p (largeur), z de 0 à h ; murs 0 (y = 0), 1 (x = l), 2 (y = p), 3 (x = 0). Vue [azimut, élévation] en degrés : projection parallèle
// (aucune déformation : une position à l'écran se retraduit exactement en mètres à une hauteur donnée) ; élévation 90 = vue de dessus. Seuls les murs du fond sont dessinés.
(function () {
  "use strict";
  const NS = "http://www.w3.org/2000/svg", RAD = Math.PI / 180;
  const VUE = [35, 30], ELEVATION = [15, 90]; // vue de départ ; bornes de l'élévation (jamais au ras du sol ni sous lui)
  const MARGES = { haut: 46, bas: 30, cote: 30 }, MARGES_2D = { haut: 46, bas: 30, cote: 42 }; // px : nom au-dessus et valeur au-dessous d'une forme placée au bord
  const svg = (t, a, enfants) => { const n = document.createElementNS(NS, t); for (const k in a) n.setAttribute(k, a[k]); (enfants || []).forEach((e) => n.appendChild(e)); return n; };
  // Dessin repris sur place (étape maquette) : la pièce, redessinée à chaque image quand elle tourne, garde ses éléments et n'en change que ce qui bouge. aligner(p, l) : les enfants de p deviennent ceux de la liste l, faite de
  // descriptions {t, a, e} (balise, attributs, enfants ; a.texte : son texte) ou d'éléments. Un élément déjà dans p y reste ; un neuf est recopié sur l'ancien qui tient sa place (même balise), sauf s'il s'anime (animation-delay : il
  // reprend au bon moment). Un élément gardé d'un dessin à l'autre par son auteur (meubles, appareils) porte garde = true : jamais recopié
  const ANIME = /animation/, creer = (b) => { if (b.nodeType) return b; const n = svg(b.t, {}); poserAttributs(n, b.a); b.e.forEach((x) => n.appendChild(creer(x))); return n; };
  function poserAttributs(n, a) { const v = n.at || {}; for (const k in v) if (!(k in a)) n.removeAttribute(k); for (const k in a) if (v[k] !== a[k]) { if (k === "texte") n.textContent = a[k]; else n.setAttribute(k, a[k]); } n.at = a; }
  function retoucher(a, b) {
    if (!b.nodeType) { poserAttributs(a, b.a); aligner(a, b.e); return; }
    for (let i = a.attributes.length - 1; i >= 0; i--) if (!b.hasAttribute(a.attributes[i].name)) a.removeAttribute(a.attributes[i].name);
    for (let i = 0; i < b.attributes.length; i++) { const x = b.attributes[i]; if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value); }
    if (b.firstElementChild) aligner(a, Array.from(b.children)); else if (a.textContent !== b.textContent) a.textContent = b.textContent;
  }
  function aligner(p, l) {
    let a = p.firstElementChild;
    l.forEach((b) => {
      if (a === b) { a = a.nextElementSibling; return; }
      const v = !b.nodeType, libre = a && !a.garde && !b.garde, s = libre && a.nextElementSibling;
      if (libre && a.tagName === (v ? b.t : b.tagName) && !!a.at === v && !ANIME.test((v ? b.a.style : b.getAttribute("style")) || "")) { retoucher(a, b); a = s; return; }
      p.insertBefore(creer(b), a); if (libre) { a.remove(); a = s; }
    });
    while (a) { const s = a.nextElementSibling; a.remove(); a = s; }
  }
  const borne = (v, a, b) => Math.max(a, Math.min(b, v)), f1 = (v) => v.toFixed(1), lisse = (v) => { const u = borne(v, 0, 1); return u * u * (3 - 2 * u); };

  // Halo sous la pièce : rond, de rayon moyen halo(P) en mètres, assez grand pour porter toute son ombre et le même à tous les azimuts ; FONDU : la fin de son dégradé, invisible, peut seule sortir de la place
  const FONDU = 1.03;
  // Bord fondu de l'ombre : opacité de chaque aplat, du plus petit (plein) au plus grand ; superposés, ils montent de 0 à 1, et .vo-ombre règle la force de l'ensemble (des aplats tous très pâles verdissent l'ombre : arrondis des couleurs)
  const FONDU_OMBRE = Array.from({ length: 14 }, (_, i) => { const somme = (n) => (1 - Math.pow(0.89, n)) / (1 - Math.pow(0.89, 14)); return (1 - (1 - somme(14 - i)) / (1 - somme(13 - i))).toFixed(3); });
  const halo = (P) => [1.08 * (0.65 * P.l + 0.35 * P.p), 1.08 * (0.65 * P.p + 0.35 * P.l)];
  // Caméra : la pièce entière dans w x h px, à la même échelle et à la même place pour tous les azimuts : elle tourne sans grossir ni monter (étape presentoir) ; marges données (2D, vignettes) ou ajuste (places d'office : calcul d'origine, pour qu'elles ne changent jamais) : cadrée au plus juste de cette vue. p(x, y, z) -> [px, py] ; inv(px, py, z) -> [x, y] ; prof(x, y) : plus grand = plus près ; fond(mur) : mur dessiné ; leve : hauteur en mètres de la pièce au-dessus de son halo ; halo : ses demi-axes en mètres ; marges : celles de MARGES d'office, plus cette hauteur
  // Fondu des murs (étape murs-fondu, demande du 01/01) : un mur du fond apparaît, puis disparaît, sur les 25 derniers degrés avant d'être vu par la tranche, et sur les 11 derniers avant la vue de dessus ; entier à la vue de départ et à chaque quart de tour
  const FONDU_MUR = [Math.sin(25 * RAD), Math.sin(11 * RAD)];
  function camera(P, vue, w, h, marges, ajuste) {
    const a = vue[0] * RAD, e = vue[1] * RAD, c = Math.cos(a), s = Math.sin(a), S = Math.sin(e), C = Math.cos(e);
    const M = marges || { haut: MARGES.haut, bas: ajuste ? borne(h * 0.1, 30, 60) : borne(h * 0.08, 27, 48), cote: Math.max(MARGES.cote, w * 0.1) }, leve = marges ? 0 : borne(h * 0.1, 36, 64), l = leve * C; // px entre la pièce et son halo : à la verticale, puis à l'écran
    const brut = (x, y, z) => { const X = x - P.l / 2, Y = y - P.p / 2; return [X * c - Y * s, (X * s + Y * c) * S - z * C]; };
    const fixe = !marges && !ajuste, D = Math.hypot(P.l, P.p) / 2; // fixe : la plus grande étendue de tous les azimuts
    const X = fixe ? D : (P.l * Math.abs(c) + P.p * Math.abs(s)) / 2, bas = (fixe ? D : (P.l * Math.abs(s) + P.p * Math.abs(c)) / 2) * S, haut = bas + P.h * C; // demi-largeur, dessous et dessus de la pièce autour du centre de son sol
    const h2 = halo(P), H = fixe ? [(h2[0] + h2[1]) / 2, (h2[0] + h2[1]) / 2] : h2, hx = Math.hypot(H[0] * c, H[1] * s) / FONDU, hy = S * Math.hypot(H[0] * s, H[1] * c) / FONDU, mini = marges ? 0 : 0.9; // demi-largeur et demi-hauteur visibles du halo ; mini : la part que la pièce lui laisse
    const k = Math.max(4, Math.min((w / 2 - M.cote) / X, (h - M.haut - M.bas - l) / (haut + bas), (h - M.haut - l) / (haut + mini * hy)));
    const ox = w / 2, oy = Math.min(M.haut + (h - M.haut - M.bas) / 2 + k * (haut - bas) / 2, h - l - k * Math.max(bas + M.bas / k, mini * hy));
    const q = Math.min(1, w / 2 / (k * hx), Math.min(oy + l, h - oy - l) / (k * hy)); // halo réduit pour tenir dans la place, jamais la pièce
    return {
      w, h, k, aplat: S, leve: leve / k, halo: H.map((v) => v * q),
      p: (x, y, z) => { const q = brut(x, y, z); return [ox + k * q[0], oy + k * q[1]]; },
      inv: (px, py, z) => { const u = (px - ox) / k, v = ((py - oy) / k + z * C) / S; return [u * c + v * s + P.l / 2, v * c - u * s + P.p / 2]; },
      prof: (x, y) => (x - P.l / 2) * s + (y - P.p / 2) * c,
      vers: (nx, ny) => nx * s + ny * c, // une face de normale (nx, ny) est vue si > 0
      fond: (mur) => C > 0.01 && [-c, s, c, -s][mur] < -0.001,
      face: (mur) => C > 0.01 && [-c, s, c, -s][mur] > 0.001,
      part: (mur) => lisse(-[-c, s, c, -s][mur] / FONDU_MUR[0]) * lisse(C / FONDU_MUR[1]) // opacité d'un mur du fond, 0 à 1
    };
  }
  const longueur = (P, mur) => (mur % 2 ? P.p : P.l);
  // Point d'un mur : t mètres le long du mur, hauteur z
  const surMur = (P, mur, t, z) => (mur === 0 ? [t, 0, z] : mur === 1 ? [P.l, t, z] : mur === 2 ? [t, P.p, z] : [0, t, z]);

  // Contour du sol à la hauteur z : rectangle élargi de g m (réduit si négatif), coins arrondis au rayon r m
  function pourtour(P, g, r, z) {
    const l = [], a0 = Math.min(r - g, P.l / 2), b0 = Math.min(r - g, P.p / 2);
    [[P.l - a0, P.p - b0, 0], [a0, P.p - b0, 1], [a0, b0, 2], [P.l - a0, b0, 3]].forEach(([x, y, q]) => { for (let i = 0; i <= 6; i++) { const a = Math.PI / 2 * (q + i / 6); l.push([x + r * Math.cos(a), y + r * Math.sin(a), z]); } });
    return l;
  }
  // Éclairage des murs du fond par les lampes (étape lumiere) : par mur, une tache ronde autour du point du mur en face de chaque lampe ; plus la lampe en est loin, plus la tache est large et douce
  // (part 0-1), jamais nulle dans une pièce courante : une lampe posée contre le mur de devant, non dessiné, éclaire aussi ceux du fond (étape lumiere-murs) ; par mur, les 8 qui l'éclairent le plus (tablette lente)
  function eclairer(P, cam, lampes, fonds, pts) {
    const R0 = 1.1 * P.h;
    return fonds.map((mur) => {
      const n = longueur(P, mur), taches = lampes.map((q, i) => {
        const loin = Math.max(0, mur === 0 ? q.y : mur === 1 ? P.l - q.x : mur === 2 ? P.p - q.y : q.x);
        return { q, i, R: R0 + 0.35 * loin, part: 1 / (1 + (loin / R0) * (loin / R0)) };
      }).filter((t) => t.part >= 0.05).sort((a, b) => b.q.force * b.part - a.q.force * a.part).slice(0, 8).map(({ q, i, R, part }) => {
        const t = mur % 2 ? q.y : q.x, o0 = cam.p(...surMur(P, mur, t, q.z)), u = cam.p(...surMur(P, mur, t + R, q.z)), v = cam.p(...surMur(P, mur, t, q.z + R));
        return { i, part, matrice: "matrix(" + [u[0] - o0[0], u[1] - o0[1], v[0] - o0[0], v[1] - o0[1], o0[0], o0[1]].map((x) => x.toFixed(2)).join(" ") + ")" };
      });
      return { mur, taches, contour: pts([surMur(P, mur, 0, 0), surMur(P, mur, n, 0), surMur(P, mur, n, P.h), surMur(P, mur, 0, P.h)]) };
    }).filter((e) => e.taches.length);
  }

  // Dégradés communs, constants, posés une fois dans la page (comme FO.degrades) : la pièce, redessinée à chaque image quand elle tourne, n'en recrée aucun. Teinte de la maquette, du haut vers le bas (niveaux --p, plan.css) :
  // vog-n et vog-c (coussin, linge : plus clair) x t (dessus), 0 à 4 (de la face de côté à la face avant) ; vog-w0, w1 : murs. Ombres et lumière : carré ou rond de côté 1, étiré à sa place par une matrice
  const NIVEAUX = { t: [60, 53], 0: [29, 18], 1: [33, 22], 2: [37, 26], 3: [41, 30], 4: [45, 34] }, OMBRES = { sol: [[0, 0.5], [0.35, 0.2], [1, 0]], mur: [[0, 0.34], [0.4, 0.12], [1, 0]], angle: [[0, 0.38], [0.4, 0.13], [1, 0]] };
  function degrades() {
    if (document.getElementById("voDegrades")) return;
    const lin = (id, st, a) => '<linearGradient id="vog-' + id + '" x1="0" y1="0" ' + (a || 'x2="0" y2="1"') + ">" + st + "</linearGradient>", p = (o, n) => '<stop offset="' + o + '" class="vo-deg" style="--p:' + n + '%"/>', st = (cls, l) => l.map((q) => '<stop offset="' + q[0] + '" class="' + cls + '" stop-opacity="' + q[1] + '"/>').join("");
    let d = lin("w0", p(0, 21) + p(1, 13)) + lin("w1", p(0, 16) + p(1, 8));
    for (const k in NIVEAUX) for (const s of ["n", "c"]) d += lin(s + k, p(0, NIVEAUX[k][0] + (s === "c" ? 9 : 0)) + p(1, NIVEAUX[k][1] + (s === "c" ? 9 : 0)), k === "t" ? 'x2="1" y2="1"' : "");
    for (const k in OMBRES) d += lin("o" + k, st("vo-noir", OMBRES[k]));
    d += '<radialGradient id="vog-halo">' + st("vo-lueur", [[0, 1], [0.68, 1], [0.76, 0.82], [0.83, 0.52], [0.9, 0.2], [0.96, 0.03], [1, 0]]) + '</radialGradient><radialGradient id="vog-jour">' + st("vo-soleil", [[0, 1], [0.5, 0.4], [1, 0]]) + "</radialGradient>";
    const n = document.createElement("div"); n.id = "voDegrades"; n.setAttribute("aria-hidden", "true"); n.innerHTML = '<svg width="0" height="0"><defs>' + d + "</defs></svg>"; document.body.appendChild(n);
  }
  // Matrice qui porte (0, 0), (1, 0), (0, 1) sur les points o, u, v de l'écran
  const matrice = (o, u, w) => "matrix(" + [u[0] - o[0], u[1] - o[1], w[0] - o[0], w[1] - o[1], o[0], o[1]].map((x) => x.toFixed(2)).join(" ") + ")";
  const ENTIER = 0.995, EP = 0.13, PLINTHE = 0.09, DEHORS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // opacité dite entière ; murs en coupe : épaisseur, plinthe (m) ; normale vers l'extérieur

  // Dessin : sol et quadrillage au mètre, murs du fond épais, en coupe, avec plinthe et creux d'ombre (étape maquette), lumière des lampes ON (o.halos [{x, y, z, couleur, force 0-1, age?, part?}] : sol, murs, halo sous la pièce), pied de chaque appareil (o.fils [{id, x, y, z, bout [px, py], sel, couvert (point au sol non dessiné : sous un texte)}]),
  // portes et fenêtres (o.murs : élément SVG de ouvertures.js, sur les murs), meubles (o.meubles : éléments SVG de meubles.js, entre la lueur et les pieds), longueur et largeur (o.cotes), halo, ombre et tranche de la pièce en lévitation (o.sol : vue 3D),
  // o.dans : dessin déjà dans la page, repris sur place ; lumière du jour (o.rais : rayons.js, ou rien ; o.jour : ciel clair aux vitres), ombre au sol des meubles (o.emprises [{x, y, w, d}]). Décor muet (aria-hidden) : les formes, elles, sont des boutons HTML posés par-dessus.
  let serie = 0;
  function dessin(P, cam, o) {
    const svg = (t, a, e) => ({ t, a, e: e || [] }); // description, posée par aligner
    const pts = (l) => l.map((q) => cam.p(q[0], q[1], q[2]).map(f1).join(",")).join(" "), trace = (q) => cam.p(q[0], q[1], q[2]).map(f1).join(" ");
    const sol = [[0, 0, 0], [P.l, 0, 0], [P.l, P.p, 0], [0, P.p, 0]], g = [], defs = [], id = o.dans ? o.dans.id : "vo" + (serie++ % 1000);
    const fonds = [0, 1, 2, 3].filter((m) => cam.fond(m)), Z = cam.zoom ? cam.zoom.s : 1, ep = Math.min(0.12, 7 * Z / cam.k); // ep : tranche du sol ; Z : agrandissement (plan-zoom.js)
    const chemin = (l) => l.map((q) => "M" + pts(q).replace(/ /g, "L") + "Z").join(""), nuance = (ou, id2, a, b, c, force) => { const q = { d: "M0 0H1V1H0Z", fill: "url(#vog-" + id2 + ")", transform: matrice(cam.p(...a), cam.p(...b), cam.p(...c)) }; if (force < ENTIER) q.opacity = force.toFixed(2); ou.push(svg("path", q)); };
    // Pièce en lévitation (demandes des 29 et 30/12) : halo à cam.leve sous le sol, et l'ombre du sol projetée droit dessus : même rectangle, coins à peine arrondis, bord fondu sur 40 cm, donc elle tourne et s'aplatit avec la pièce. Un dégradé et des aplats superposés, sans flou (la pièce tourne sous le doigt sur une tablette ancienne)
    if (o.sol) {
      const H = cam.halo, z = -cam.leve;
      g.push(svg("circle", { class: "vo-halo", r: 1, fill: "url(#vog-halo)", transform: matrice(cam.p(P.l / 2, P.p / 2, z), cam.p(P.l / 2 + H[0], P.p / 2, z), cam.p(P.l / 2, P.p / 2 + H[1], z)) }));
      // Lampes ON : la lumière de la plus forte réchauffe le halo sous la pièce
      const f = (o.halos || []).slice().sort((a, b) => !!a.part - !!b.part || b.force - a.force)[0];
      if (f) {
        defs.push(svg("radialGradient", { id: id + "c" }, [[0, 1], [0.68, 1], [0.83, 0.52], [0.93, 0.12], [1, 0]].map((q) => svg("stop", { offset: q[0], style: "stop-color:" + f.couleur, "stop-opacity": q[1] }))));
        const seule = o.halos.filter((q) => !q.part).length === (f.part ? 0 : 1), a = { class: "vo-chaud", r: 1, fill: "url(#" + id + "c)", opacity: (0.5 * f.force).toFixed(2), transform: g[g.length - 1].a.transform };
        const froid = g[g.length - 1]; // le halo bleu s'efface devant le chaud (les deux superposés donnent du gris)
        if (!f.part) froid.a.class += " vo-tiede";
        if (seule && (f.age !== undefined || f.part)) {
          a.class += f.part ? " vo-part" : " vo-nait"; a.style = "animation-delay:-" + Math.round(f.age || 0) + "ms";
          froid.a.class += f.part ? " vo-refroidit" : " vo-tiedit"; froid.a.style = a.style;
        }
        g.push(svg("circle", a));
      }
      g.push(svg("g", { class: "vo-ombre" }, FONDU_OMBRE.map((a, i) => svg("polygon", { "fill-opacity": a, points: pts(pourtour(P, 0.032 * i - 0.24, 0.05 + 0.018 * i, z)) }))));
      for (const m of [0, 1, 2, 3]) if (cam.face(m)) { const n = longueur(P, m); g.push(svg("polygon", { class: "vo-tranche", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, -ep), surMur(P, m, 0, -ep)]) })); }
    }
    g.push(svg("polygon", { class: "vo-sol", points: pts(sol) }));
    let d = "", v;
    for (v = 1; v < P.l; v++) d += "M" + trace([v, 0, 0]) + "L" + trace([v, P.p, 0]);
    for (v = 1; v < P.p; v++) d += "M" + trace([0, v, 0]) + "L" + trace([P.l, v, 0]);
    g.push(svg("path", { class: "vo-grille", d }));
    // Un groupe par mur du fond, avec sa tranche, sa lumière et ses rayons : il s'efface d'un bloc (cam.part) ; ses portes et fenêtres font de même (ouvertures.js)
    const pans = {}; fonds.forEach((m) => {
      const n = longueur(P, m), a = cam.part(m), e = pans[m] = []; g.push(svg("g", a < ENTIER ? { class: "vo-cloison", opacity: a.toFixed(2) } : { class: "vo-cloison" }, e));
      e.push(svg("polygon", { class: m % 2 ? "vo-mur vo-mur-b" : "vo-mur", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, P.h), surMur(P, m, 0, P.h)]) }));
      if (!o.sol) return;
      coupe(P, cam, m, fonds, ep, (cls, l) => e.push(svg("polygon", { class: cls, points: pts(l) })));
      // creux d'ombre au pied du mur, au sol et sur lui, puis dans l'angle ; plinthe
      const s = (t, d) => { const q = surMur(P, m, t, 0); return [q[0] - DEHORS[m][0] * d, q[1] - DEHORS[m][1] * d, 0]; }, haut = Math.min(0.9, P.h), l = Math.min(0.8, n);
      nuance(e, "osol", s(0, 0), s(n, 0), s(0, Math.min(0.7, m % 2 ? P.l : P.p)), 1); nuance(e, "omur", surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, 0, haut), 1);
      fonds.forEach((k) => { if ((k + m) % 2 === 0) return; const c = k === 1 || k === 2 ? n : 0, d2 = c ? n - l : l; nuance(e, "oangle", surMur(P, m, c, 0), surMur(P, m, c, P.h), surMur(P, m, d2, 0), cam.part(k)); });
      e.push(svg("polygon", { class: "vo-plinthe", points: pts([surMur(P, m, 0, 0), surMur(P, m, n, 0), surMur(P, m, n, PLINTHE), surMur(P, m, 0, PLINTHE)]) }));
    });
    // Lumière (étape lumiere) : dégradé de chaque lampe ON, employé au sol, sur les murs du fond et sous la pièce ; une lampe qui vient de passer ON ou OFF (q.age, ms ; q.part : OFF) monte ou descend
    // en --t-lumiere (plan.css), reprise là où elle en était si la pièce est redessinée entre-temps
    const L = o.halos || [], anime = (q, a) => { if (q.age !== undefined || q.part) { a.class = (a.class ? a.class + " " : "") + (q.part ? "vo-part" : "vo-nait"); a.style = "animation-delay:-" + Math.round(q.age || 0) + "ms"; } return a; };
    L.forEach((q, i) => defs.push(svg("radialGradient", { id: id + "h" + i }, [[0, 1], [0.45, 0.42], [1, 0]].map((s) => svg("stop", { offset: s[0], style: "stop-color:" + q.couleur, "stop-opacity": (q.force * s[1] / 2).toFixed(2) })))));
    if (o.sol && fonds.length) eclairer(P, cam, L, fonds, pts).forEach((e) => { // les murs, sous leurs portes et fenêtres
      defs.push(svg("clipPath", { id: id + "m" + e.mur }, [svg("polygon", { points: e.contour })]));
      pans[e.mur].push(svg("g", { class: "vo-murlum", "clip-path": "url(#" + id + "m" + e.mur + ")" }, e.taches.map((t) => svg("circle", anime(L[t.i], { r: 1, fill: "url(#" + id + "h" + t.i + ")", opacity: t.part.toFixed(2), transform: t.matrice })))));
    });
    const R = o.sol && o.rais, sur = (ou, l, force) => l.forEach((t) => ou.push(svg("path", { class: "vo-rayon", d: chemin(t.l), "fill-opacity": (force * R.force).toFixed(2) })));
    if (R) fonds.forEach((m) => sur(pans[m], R.mur(m), 0.6));
    if (o.murs) g.push(o.murs);
    if (L.length) {
      defs.push(svg("clipPath", { id: id + "s" }, [svg("polygon", { points: pts(sol) })]));
      g.push(svg("g", { "clip-path": "url(#" + id + "s)" }, L.map((q, i) => {
        const c = cam.p(q.x, q.y, 0), r = (1.1 + 0.5 * q.z) * cam.k;
        return svg("ellipse", anime(q, { cx: f1(c[0]), cy: f1(c[1]), rx: f1(r), ry: f1(r * cam.aplat), fill: "url(#" + id + "h" + i + ")" }));
      })));
    }
    const M = o.meubles || [], tapis = (e) => (e.getAttribute("class") || "").indexOf("vo-tapis") >= 0;
    M.filter(tapis).forEach((e) => g.push(e));
    if (o.sol && o.emprises && o.emprises.length) CONTACT.forEach(([d, a]) => g.push(svg("path", { class: "vo-contact", "fill-opacity": a, d: chemin(o.emprises.map((e) => { const x0 = Math.max(0, e.x - d), y0 = Math.max(0, e.y - d), x1 = Math.min(P.l, e.x + e.w + d), y1 = Math.min(P.p, e.y + e.d + d); return [[x0, y0, 0], [x1, y0, 0], [x1, y1, 0], [x0, y1, 0]]; })) })));
    if (R) { // au sol, tapis compris : lueur douce au pied de chaque fenêtre, puis ce que le soleil éclaire par ses vitres
      defs.push(svg("clipPath", { id: id + "j" }, [svg("polygon", { points: pts(sol) })]));
      g.push(svg("g", { class: "vo-jourlum", "clip-path": "url(#" + id + "j)" }, R.baies.map((w) => { const [x, y] = w.pied, N = w.dehors, L2 = w.l / 2 + 0.7;
        return svg("circle", { r: 1, fill: "url(#vog-jour)", opacity: (0.42 * w.f).toFixed(2), transform: matrice(cam.p(x, y, 0), cam.p(x + (N[0] ? 0 : L2), y + (N[0] ? L2 : 0), 0), cam.p(x - N[0] * 1.7, y - N[1] * 1.7, 0)) }); })));
      sur(g, R.sol(), 0.82);
    }
    M.filter((e) => !tapis(e)).forEach((e) => g.push(e));
    (o.fils || []).forEach((q) => { const [t, e] = pied(cam, q); g.push(svg("g", { class: "vo-fil" + (q.sel ? " vo-sel" : ""), "data-fil": q.id }, [svg("line", t), svg("ellipse", Object.assign({ rx: q.couvert ? 0 : 4.4, ry: f1(4.4 * cam.aplat) }, e))])); });
    if (o.cotes) {
      const c = cam.p(P.l / 2, P.p / 2, 0), devant = [0, 1, 2, 3].filter((m) => cam.prof(...surMur(P, m, longueur(P, m) / 2, 0)) >= 0).slice(0, 2);
      devant.forEach((m) => { const n = longueur(P, m), q = cam.p(...surMur(P, m, n / 2, 0)), r = Math.hypot(q[0] - c[0], q[1] - c[1]) || 1;
        const m2 = String(n).replace(".", ",") + " m", d = 4 * m2.length; // moitié du texte : jamais rogné
        const t = svg("text", { class: "vo-cote", x: f1(Z > 1 ? q[0] + (q[0] - c[0]) / r * 24 : borne(q[0] + (q[0] - c[0]) / r * 24, d, cam.w - d)), y: f1(q[1] + (q[1] - c[1]) / r * 18 + 4), "text-anchor": "middle", texte: m2 }); g.push(t); });
    }
    const n = o.dans || document.createElementNS(NS, "svg");
    poserAttributs(n, { id, class: "vo-svg" + (o.jour ? " vo-jour" : ""), width: cam.w, height: cam.h, viewBox: "0 0 " + cam.w + " " + cam.h, "aria-hidden": "true" });
    aligner(n, [svg("defs", {}, defs)].concat(g)); return n;
  }
  const CONTACT = [[0.13, 0.06], [0.08, 0.1], [0.02, 0.2]]; // ombre des meubles au sol : aplats de plus en plus serrés [débord (m), opacité]
  // Épaisseur d'un mur du fond : son dessus coupé net, jusqu'à l'angle quand le mur voisin est dessiné (en suivant son fondu), et son bout là où il ne l'est pas
  function coupe(P, cam, m, fonds, ep, poser) {
    const n = longueur(P, m), avant = m < 2 ? (m + 3) % 4 : (m + 1) % 4, apres = (avant + 2) % 4, o = DEHORS[m], q = (t, d, z) => { const s = surMur(P, m, t, z); return [s[0] + o[0] * d, s[1] + o[1] * d, z]; }, coin = (k) => (fonds.includes(k) ? EP * cam.part(k) : 0);
    poser("vo-coupe", [q(0, 0, P.h), q(n, 0, P.h), q(n + coin(apres), EP, P.h), q(-coin(avant), EP, P.h)]);
    [[avant, 0], [apres, n]].forEach(([mur, t]) => { if (!fonds.includes(mur) && cam.vers(DEHORS[mur][0], DEHORS[mur][1]) > 0.01) poser("vo-about", [q(t, 0, -ep), q(t, EP, -ep), q(t, EP, P.h), q(t, 0, P.h)]); });
  }
  // Pied d'un appareil : trait de sa forme (bout) à son point au sol
  function pied(cam, q) { const a = cam.p(q.x, q.y, 0), b = q.bout || cam.p(q.x, q.y, q.z); return [{ x1: f1(a[0]), y1: f1(a[1]), x2: f1(b[0]), y2: f1(b[1]) }, { cx: f1(a[0]), cy: f1(a[1]) }]; }
  function tendre(g, cam, q) { const l = pied(cam, q); [g.firstChild, g.lastChild].forEach((n, i) => { for (const k in l[i]) { n.setAttribute(k, l[i][k]); if (n.at) n.at[k] = l[i][k]; } }); }

  // Accroche et hauteur d'office d'un appareil d'après sa famille : [mur | sol, hauteur en m] ; hauteur négative : sous le plafond
  const ACCROCHES = { lampe: ["sol", -0.25], prise: ["mur", 0.35], chauffage: ["mur", 0.45], store: ["mur", 1.7], ouverture: ["mur", 2.05], serrure: ["mur", 1.1], enceinte: ["mur", 1], air: ["mur", 1.4], mouvement: ["mur", 2.2],
    camera: ["mur", 2.2], centrale: ["mur", 1.5], sirene: ["mur", 2.2], alarme: ["sol", -0.1], vanne: ["mur", 0.3], telecommande: ["sol", 0.75], purificateur: ["sol", 0.4], robot: ["sol", 0.1], repli: ["sol", 0.6], lave: ["mur", 0] };
  const mural = (famille) => (ACCROCHES[famille] || ACCROCHES.repli)[0] === "mur";
  function hauteur(P, famille) { const z = (ACCROCHES[famille] || ACCROCHES.repli)[1]; return z < 0 ? P.h + z : Math.min(P.h, z); }
  const BORD = 0.05; // m : centre d'un appareil posé contre un mur

  // Places d'office : pour chaque appareil {id, famille, z?, mur? (contre un mur : sinon d'après sa famille)} sans place, le point de son accroche le plus loin de ceux déjà placés, vu par une caméra de référence (mêmes places sur tous les
  // écrans, quelle que soit la vue choisie). pris : [{x, y, z}] -> {id: {x, y, z}}
  function placer(P, liste, pris) {
    const cam = camera(P, VUE, 900, 700, null, true), vus = pris.map((q) => cam.p(q.x, q.y, q.z)), out = {};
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

  APP.volume = { ENTIER, DEHORS, degrades, aligner, nb, lireNb, svg, VUE, camera, longueur, surMur, pourtour, eclairer, dessin, tendre, placer, ecarter, ecarterDessus, degager, caler, hauteur, mural, normer, dessus, MARGES_2D };
})();
// FIN
