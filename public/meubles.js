// @zone plan | Meubles de la pièce en volume (étapes meubles, chevets et commandes-immediates (poêle, cheminée), demandes du 29/12) : catalogue, place, ordre de dessin et dessin SVG, sans état (APP.mobilier) ; édition : meubles-edition.js.
// Meuble {t, x, y, r?, l, p} : t type, l largeur et p profondeur en mètres, r 0 | 90 | 180 | 270 (dos contre le mur r / 90), x et y en % de la place LIBRE de la pièce (0 = contre le mur 3 ou 0,
// 100 = contre le mur 1 ou 2) : un meuble reste dans la pièce, et contre son mur, quelles que soient les dimensions de la pièce ou les siennes.
(function () {
  "use strict";
  const V = APP.volume, borne = (v, a, b) => Math.max(a, Math.min(b, v)), CENT = 100;
  // Maquette d'une seule teinte (étape maquette) : matière « linge » ou « coussin » : plus claire ; « tapis », « verre » ; les autres : la teinte courante. Boîtes d'un meuble : [x, y, z, dx, dy, dz, matière, façade?, dessus?, rayon?] dans son repère (centre au sol, dos vers y négatif) ; façade : [u0, z0, u1, z1, classe] sur la face avant ; dessus : [x0, y0, x1, y1, classe] ; rayon des coins (m), sinon d'office (ROND)
  const pieds = (l, p, h, e, r) => [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => [i ? l / 2 - r - e : -l / 2 + r, j ? p / 2 - r - e : -p / 2 + r, 0, e, e, h, "bois"]);
  const portes = (l, z0, z1) => { const n = Math.max(2, Math.round(l / 0.6)), o = []; for (let i = 0; i < n; i++) o.push([-l / 2 + l * i / n + 0.02, z0, -l / 2 + l * (i + 1) / n - 0.02, z1, "vo-porte"]); return o; };
  const casiers = (x0, x1, z0, z1, cols, rangs, cls) => { const o = [], w = (x1 - x0) / cols, h = (z1 - z0) / rangs; for (let i = 0; i < cols; i++) for (let j = 0; j < rangs; j++) o.push([x0 + w * i + 0.02, z0 + h * j + 0.015, x0 + w * (i + 1) - 0.02, z0 + h * (j + 1) - 0.015, cls]); return o; };
  const creux = (x, y, l, p, m, cls) => { const g = Math.min(m, l / 6, p / 6); return [[x + g, y + g, x + l - g, y + p - g, cls]]; }; // bord de m mètres autour d'un dessus
  const buches = (l, z) => [[-0.5, 0, 0], [0.5 - 0.62, 0, 0], [-0.31, 1, 0]].map((q) => [l * q[0], z + q[1] * 0.08, l * (q[0] + 0.62), z + (q[1] + 1) * 0.08, "vo-buche"]);
  function siege(l, p) { // sur pieds, coussins d'assise et de dossier
    const a = Math.min(0.16, l / 5), d = Math.min(0.2, p / 4), n = Math.max(1, Math.round((l - 2 * a) / 0.85)), c = (l - 2 * a) / n, o = pieds(l, p, 0.12, 0.04, 0.08);
    o.push([-l / 2, -p / 2, 0.12, l, p, 0.2, "tissu", null, null, 0.07], [-l / 2, -p / 2, 0.32, l, d, 0.42, "tissu", null, null, 0.08]);
    [-l / 2, l / 2 - a].forEach((x) => o.push([x, -p / 2 + d, 0.32, a, p - d, 0.24, "tissu", null, null, 0.07]));
    for (let i = 0; i < n; i++) { const x = -l / 2 + a + c * i, e = Math.min(0.12, (p - d) / 3); o.push([x + 0.01, -p / 2 + d + e, 0.32, c - 0.02, p - d - e, 0.13, "coussin", null, null, 0.07], [x + 0.02, -p / 2 + d, 0.42, c - 0.04, e + 0.02, 0.3, "coussin", null, null, 0.06]); }
    return o;
  }
  const ROND = (dx, dy, dz, mat) => (mat === "linge" ? 0.04 : mat !== "verre" && dz < 0.09 && dx > 0.3 && dy > 0.3 ? 0.07 : 0); // linge, sanitaires ; plateaux de table
  // support : hauteur du dessus, où une TV se pose
  const CATALOGUE = {
    lit: { nom: "Lit", l: 1.6, p: 2, h: 1, boites: (l, p) => {
      const n = l >= 1.2 ? 2 : 1, c = l / n, o = [[-l / 2, -p / 2, 0, l, 0.08, 1, "bois"], [-l / 2, -p / 2 + 0.08, 0.08, l, p - 0.08, 0.2, "bois"], [-l / 2, -p / 2 + 0.08, 0.28, l, p - 0.08, 0.2, "linge"], [-l / 2, -p / 2 + 0.08 + p * 0.3, 0.48, l, p * 0.7 - 0.08, 0.06, "tissu"]];
      for (let i = 0; i < n; i++) o.push([-l / 2 + c * (i + 0.1), -p / 2 + 0.1, 0.48, c * 0.8, p * 0.18, 0.1, "linge"]);
      return o; } },
    tv: { nom: "TV", l: 1.2, p: 0.25, h: 0.8, boites: (l, p, mural) => {
      const e = [-l / 2, mural ? -p / 2 : -0.03, mural ? 0 : 0.08, l, 0.06, l * 0.57, "bois", [[-l / 2 + 0.02, 0.02, l / 2 - 0.02, l * 0.57 - 0.02, "vo-ecran"]]];
      return mural ? [e] : [[-Math.min(0.25, l / 3), -p / 2, 0, Math.min(0.5, l / 1.5), p, 0.02, "bois"], [-0.04, -0.03, 0.02, 0.08, 0.06, 0.06, "bois"], e]; } },
    meuble: { nom: "Meuble bas", l: 1.6, p: 0.4, h: 0.5, support: 0.5, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.5, "bois", portes(l, 0.05, 0.46)]] },
    armoire: { nom: "Armoire", l: 1.2, p: 0.6, h: 2, boites: (l, p, mural, haut) => { const h = Math.min(2, haut - 0.02); return [[-l / 2, -p / 2, 0, l, p, h, "bois", portes(l, 0.06, h - 0.04)]]; } },
    tapis: { nom: "Tapis", l: 2, p: 1.4, h: 0.01, plat: true, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.01, "tapis", null, creux(-l / 2, -p / 2, l, p, 0.12, "vo-lisere")]] },
    table: { nom: "Table", l: 1.4, p: 0.8, h: 0.75, support: 0.75, boites: (l, p) => pieds(l, p, 0.7, 0.06, 0.04).concat([[-l / 2, -p / 2, 0.7, l, p, 0.05, "bois"]]) },
    chaise: { nom: "Chaise", l: 0.45, p: 0.45, h: 0.9, boites: (l, p) => pieds(l, p, 0.42, 0.04, 0).concat([[-l / 2, -p / 2, 0.42, l, p, 0.05, "bois"], [-l / 2, -p / 2, 0.47, l, 0.05, 0.43, "bois"]]) },
    basse: { nom: "Table basse", l: 1, p: 0.6, h: 0.38, support: 0.38, boites: (l, p) => pieds(l, p, 0.33, 0.05, 0.03).concat([[-l / 2, -p / 2, 0.33, l, p, 0.05, "bois"]]) },
    canape: { nom: "Canapé", l: 2, p: 0.9, h: 0.8, boites: siege },
    fauteuil: { nom: "Fauteuil", l: 0.85, p: 0.85, h: 0.8, boites: siege },
    chevet: { nom: "Chevet", l: 0.45, p: 0.4, h: 0.5, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.5, "bois", casiers(-l / 2, l / 2, 0.06, 0.48, 1, 2, "vo-porte")]] },
    commode: { nom: "Commode", l: 1, p: 0.45, h: 0.8, support: 0.8, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.8, "bois", casiers(-l / 2, l / 2, 0.06, 0.78, l >= 0.8 ? 2 : 1, 3, "vo-porte")]] },
    bureau: { nom: "Bureau", l: 1.2, p: 0.6, h: 0.75, support: 0.75, boites: (l, p) => {
      const c = Math.min(0.4, l / 3), e = 0.05;
      return [[-l / 2, -p / 2, 0, e, e, 0.7, "bois"], [-l / 2, p / 2 - e, 0, e, e, 0.7, "bois"], [l / 2 - c, -p / 2, 0, c, p, 0.7, "bois", casiers(l / 2 - c, l / 2, 0.05, 0.69, 1, 3, "vo-porte")], [-l / 2, -p / 2, 0.7, l, p, 0.05, "bois"]]; } },
    biblio: { nom: "Bibliothèque", l: 0.8, p: 0.3, h: 1.8, boites: (l, p, mural, haut) => { const h = Math.min(1.8, haut - 0.02); return [[-l / 2, -p / 2, 0, l, p, h, "bois", casiers(-l / 2, l / 2, 0.05, h - 0.02, Math.max(1, Math.round(l / 0.8)), 5, "vo-creux")]]; } },
    poele: { nom: "Poêle", l: 0.6, p: 0.5, h: 1.7, boites: (l, p, mural, haut) => { // foyer éteint : décor, sans ON / OFF
      const b = l / 2 - 0.05, c = Math.min(0.07, l / 5);
      return [[-l * 0.44, -p * 0.44, 0, l * 0.88, p * 0.88, 0.08, "fonte"], [-l / 2, -p / 2, 0.08, l, p, 0.8, "fonte", [[-b, 0.34, b, 0.82, "vo-foyer"]].concat(buches(b * 1.5, 0.37), [[-b, 0.14, b, 0.28, "vo-porte"]])], [-c, -p / 4 - c, 0.88, 2 * c, 2 * c, Math.min(1.7, haut - 0.02) - 0.88, "fonte"]]; } },
    cheminee: { nom: "Cheminée", l: 1.4, p: 0.5, h: 1.15, support: 1.15, boites: (l, p) => {
      const b = l * 0.27;
      return [[-l / 2, -p / 2, 0, l, p, 0.07, "linge"], [-l * 0.43, -p / 2, 0.07, l * 0.86, p * 0.7, 1, "linge", [[-b - 0.06, 0.07, b + 0.06, 0.82, "vo-porte"], [-b, 0.07, b, 0.76, "vo-foyer"]].concat(buches(b * 1.5, 0.1))], [-l * 0.48, -p / 2, 1.07, l * 0.96, p * 0.84, 0.08, "bois"]]; } },
    cuisine: { nom: "Plan de travail", l: 1.8, p: 0.6, h: 0.9, support: 0.9, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.86, "bois", portes(l, 0.1, 0.83)], [-l / 2, -p / 2, 0.86, l, p, 0.04, "linge"]] },
    frigo: { nom: "Réfrigérateur", l: 0.6, p: 0.65, h: 1.8, boites: (l, p, mural, haut) => { const h = Math.min(1.8, haut - 0.02); return [[-l / 2, -p / 2, 0, l, p, h, "linge", [[-l / 2 + 0.02, 0.04, l / 2 - 0.02, h * 0.36, "vo-porte"], [-l / 2 + 0.02, h * 0.38, l / 2 - 0.02, h - 0.02, "vo-porte"]]]]; } },
    baignoire: { nom: "Baignoire", l: 1.7, p: 0.75, h: 0.55, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.55, "linge", null, creux(-l / 2, -p / 2, l, p, 0.08, "vo-creux")]] },
    douche: { nom: "Douche", l: 0.9, p: 0.9, h: 2, boites: (l, p, mural, haut) => { const h = Math.min(2, haut - 0.02); return [[-l / 2, -p / 2, 0, l, p, 0.06, "linge", null, creux(-l / 2, -p / 2, l, p, 0.08, "vo-creux")], [-0.04, -p / 2, 0.06, 0.08, 0.06, h - 0.06, "linge"], [-l / 5, -p / 2 + 0.06, h - 0.1, l / 2.5, p / 2.5, 0.06, "linge"], [l / 2 - 0.03, -p / 2, 0.06, 0.03, p, h - 0.06, "verre"]]; } },
    lavabo: { nom: "Lavabo", l: 0.6, p: 0.45, h: 0.85, boites: (l, p) => [[-l / 2, -p / 2, 0, l, p, 0.7, "bois", portes(l, 0.08, 0.67)], [-l / 2, -p / 2, 0.7, l, p, 0.15, "linge", null, creux(-l / 2, -p / 2, l, p, 0.07, "vo-creux")]] },
    wc: { nom: "WC", l: 0.38, p: 0.65, h: 0.8, boites: (l, p) => { const r = Math.min(0.2, p / 3); return [[-l / 2, -p / 2, 0, l, r, 0.8, "linge"], [-l / 2, -p / 2 + r, 0, l, p - r, 0.42, "linge", null, creux(-l / 2, -p / 2 + r, l, p - r, 0.06, "vo-creux")]]; } }
  };
  const type = (m) => (Object.prototype.hasOwnProperty.call(CATALOGUE, m.t) ? CATALOGUE[m.t] : null); // type d'une version suivante : gardé, pas dessiné

  // Emprise au sol {x, y (coin), w, d} et taille {l, p} du meuble tel qu'il tient dans la pièce (plus grand qu'elle : réduit à l'écran, taille enregistrée gardée)
  function emprise(P, m) {
    const c = (m.r || 0) % 180 !== 0, w = Math.min(c ? m.p : m.l, P.l), d = Math.min(c ? m.l : m.p, P.p);
    return { x: (P.l - w) * m.x / CENT, y: (P.p - d) * m.y / CENT, w, d, l: c ? d : w, p: c ? w : d };
  }
  const centre = (P, m) => { const e = emprise(P, m); return [e.x + e.w / 2, e.y + e.d / 2]; };
  // Centre voulu (m) -> {x, y} en % de la place libre ; collé au mur à moins de 20 cm, sauf libre (clavier : un petit pas ne quitterait jamais le mur)
  function viser(P, m, cx, cy, libre) {
    const e = emprise(P, m), f = (c, t, n) => { const j = n - t; if (j < 0.01) return 50; let v = borne(c - t / 2, 0, j); if (!libre) v = v < 0.2 ? 0 : j - v < 0.2 ? j : v; return Math.round(v / j * 1e4) / CENT; };
    return { x: f(cx, e.w, P.l), y: f(cy, e.d, P.p) };
  }
  // Taille ou quart de tour changé : le centre ne bouge pas, un meuble contre un mur y reste
  function changer(P, m, quoi) {
    const c = centre(P, m), n = Object.assign({}, m, quoi), v = viser(P, n, c[0], c[1], true), garde = (k) => m[k] === 0 || m[k] === CENT;
    return Object.assign(n, { x: garde("x") ? m.x : v.x, y: garde("y") ? m.y : v.y });
  }
  // Dessus du plus haut meuble à support sous un point, en m, ou null : une TV ou un appareil (formes.js) s'y pose
  function support(P, liste, x, y) {
    const s = liste.filter((o) => { const t = type(o), e = t && t.support && emprise(P, o); return e && x > e.x && x < e.x + e.w && y > e.y && y < e.y + e.d; }).map((o) => type(o).support);
    return s.length ? Math.max(...s) : null;
  }
  // TV : posée sur le meuble bas ou la table sous son centre, accrochée à 0,9 m si son dos touche un mur, sinon au sol
  function appui(P, liste, m) {
    if (m.t !== "tv") return { z: 0, mural: false };
    const c = centre(P, m), s = support(P, liste, c[0], c[1]);
    if (s !== null) return { z: s, mural: false };
    const dos = [m.y === 0, m.x === CENT, m.y === CENT, m.x === 0][(m.r || 0) / 90];
    return dos ? { z: borne(P.h - emprise(P, m).l * 0.57 - 0.1, 0, 0.9), mural: true } : { z: 0, mural: false };
  }
  const tourner = (x, y, r) => { for (let k = 0; k < (r || 0) / 90; k++) [x, y] = [-y, x]; return [x, y]; };
  const chevauche = (a, b) => a.x < b.x + b.w - 0.01 && b.x < a.x + a.w - 0.01 && a.y < b.y + b.d - 0.01 && b.y < a.y + a.d - 0.01;
  // Nouveau meuble : la place libre la plus proche du centre (tapis : parmi les tapis) ; TV : sur le premier meuble bas qui n'en porte pas ; chevet : à côté de la tête d'un lit, d'un côté puis de l'autre ; taille ramenée à celle de la pièce
  function nouveau(P, liste, t) {
    const T = CATALOGUE[t], m = { t, x: 50, y: 50, r: 0, l: Math.min(T.l, P.l), p: Math.min(T.p, P.p) }, connus = liste.filter(type);
    if (t === "tv") {
      const tvs = connus.filter((o) => o.t === "tv").map((o) => emprise(P, o)), b = connus.filter((o) => o.t === "meuble" && !tvs.some((e) => chevauche(e, emprise(P, o))))[0];
      if (b) { m.r = b.r || 0; const c = centre(P, b); return Object.assign(m, viser(P, m, c[0], c[1], true)); }
    }
    const pris = connus.filter((o) => !!type(o).plat === !!T.plat).map((o) => emprise(P, o)), e = emprise(P, m), l = [];
    if (t === "chevet") for (const b of connus.filter((o) => o.t === "lit")) for (const k of [-1, 1]) {
      const n = Object.assign({}, m, { r: b.r || 0 }), c = centre(P, b), z = emprise(P, b), f = emprise(P, n), d = tourner(k * (z.l + f.l + 0.04) / 2, (f.p - z.p) / 2, n.r), q = { x: c[0] + d[0] - f.w / 2, y: c[1] + d[1] - f.d / 2, w: f.w, d: f.d };
      if (q.x > -0.001 && q.y > -0.001 && q.x + q.w < P.l + 0.001 && q.y + q.d < P.p + 0.001 && !pris.some((o) => chevauche(q, o))) return Object.assign(n, viser(P, n, c[0] + d[0], c[1] + d[1], true));
    }
    for (let x = e.w / 2; x <= P.l - e.w / 2 + 0.001; x += 0.25) for (let y = e.d / 2; y <= P.p - e.d / 2 + 0.001; y += 0.25) l.push([x, y]);
    l.push([P.l / 2, P.p / 2]);
    const c = l.sort((a, b) => Math.hypot(a[0] - P.l / 2, a[1] - P.p / 2) - Math.hypot(b[0] - P.l / 2, b[1] - P.p / 2)).filter((q) => !pris.some((o) => chevauche({ x: q[0] - e.w / 2 - 0.1, y: q[1] - e.d / 2 - 0.1, w: e.w + 0.2, d: e.d + 0.2 }, o)))[0];
    return c ? Object.assign(m, viser(P, m, c[0], c[1], true)) : m;
  }

  // Toutes les boîtes des meubles, dans le repère de la pièce : {i (rang du meuble), b: [x0, y0, z0, x1, y1, z1], mat, rond: rayon des coins, plaques: [{n: [nx, ny] | null (dessus), pts, cls}]}
  function parties(P, liste) {
    const o = [];
    liste.forEach((m, i) => {
      const t = type(m); if (!t) return;
      const e = emprise(P, m), a = appui(P, liste, m), cx = e.x + e.w / 2, cy = e.y + e.d / 2, tour = (x, y) => tourner(x, y, m.r), pt = (x, y, z) => { const r = tour(x, y); return [cx + r[0], cy + r[1], a.z + z]; };
      t.boites(e.l, e.p, a.mural, P.h).forEach(([x, y, z, dx, dy, dz, mat, facade, dessus, rond]) => {
        const u = pt(x, y, z), v = pt(x + dx, y + dy, z + dz), plaques = (facade || []).map((f) => ({ n: tour(0, 1), cls: f[4], pts: [[f[0], f[1]], [f[2], f[1]], [f[2], f[3]], [f[0], f[3]]].map((s) => pt(s[0], y + dy, z + s[1])) }));
        (dessus || []).forEach((f) => plaques.push({ n: null, cls: f[4], pts: [[f[0], f[1]], [f[2], f[1]], [f[2], f[3]], [f[0], f[3]]].map((s) => pt(s[0], s[1], z + dz)) }));
        o.push({ i, mat, rond: mat === "tapis" ? 0 : rond || ROND(dx, dy, dz, mat), plaques, b: [Math.min(u[0], v[0]), Math.min(u[1], v[1]), u[2], Math.max(u[0], v[0]), Math.max(u[1], v[1]), v[2]] });
      });
    });
    return o;
  }
  // Du fond vers l'avant, pour une vue tournée vers sx, sy (signes) : une boîte séparée d'une autre selon un axe est devant ou derrière elle ; des avis contraires : elles ne se cachent pas ; imbriquées : la plus proche en dernier
  function ordonner(l, sx, sy) {
    const E = 0.015, prof = (b) => (b[0] + b[3]) * sx + (b[1] + b[4]) * sy + (b[2] + b[5]) * 0.5;
    const avant = (a, b) => { // -1 : a se dessine avant b
      let m = 0, p = 0; const dit = (s) => { if (s < 0) m = 1; else p = 1; };
      [sx, sy, 1].forEach((s, k) => { if (a[k + 3] <= b[k] + E) dit(-s); else if (b[k + 3] <= a[k] + E) dit(s); });
      return m === p ? 0 : m ? -1 : 1;
    };
    const tri = l.slice().sort((a, b) => prof(a.b) - prof(b.b)), derriere = tri.map(() => []), vus = [], sortie = [];
    for (let i = 0; i < tri.length; i++) for (let j = 0; j < i; j++) { const s = avant(tri[j].b, tri[i].b); if (s < 0) derriere[i].push(j); else if (s > 0) derriere[j].push(i); }
    const poser = (i) => { if (vus[i]) return; vus[i] = true; derriere[i].forEach(poser); sortie.push(tri[i]); };
    tri.forEach((x, i) => poser(i));
    return sortie;
  }
  // Faces d'une boîte : [{n: normale [x, y, z], pts, c: centre, cls, d: dégradé de volume.js}], dessus en dernier ; coins arrondis : pans verticaux, nuancés de la face avant au côté
  const PANS = 2; // par coin
  function faces(k) {
    const [x0, y0, z0, x1, y1, z1] = k.b, s = k.mat === "linge" || k.mat === "coussin" ? "c" : "n", z = (z0 + z1) / 2, r = Math.min(k.rond, (x1 - x0) / 2.01, (y1 - y0) / 2.01), l = [], tour = [];
    if (r > 0.02) [[x1 - r, y1 - r], [x0 + r, y1 - r], [x0 + r, y0 + r], [x1 - r, y0 + r]].forEach(([a, b], q) => { for (let i = 0; i <= PANS; i++) { const t = Math.PI / 2 * (q + i / PANS); tour.push([a + r * Math.cos(t), b + r * Math.sin(t)]); } });
    else tour.push([x1, y0], [x1, y1], [x0, y1], [x0, y0]);
    if (z1 - z0 > 0.015) tour.forEach((a, i) => {
      const b = tour[(i + 1) % tour.length], dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy); if (L < 1e-4) return;
      const n = [dy / L, -dx / L, 0], o = Math.round(4 * n[1] * n[1]);
      l.push({ n, pts: [[a[0], a[1], z0], [b[0], b[1], z0], [b[0], b[1], z1], [a[0], a[1], z1]], c: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, z], cls: r > 0.02 ? "vo-pan" : o ? "vo-f1" : "vo-f2", d: s + o });
    });
    l.push({ n: [0, 0, 1], pts: tour.map((a) => [a[0], a[1], z1]), c: [(x0 + x1) / 2, (y0 + y1) / 2, z1], cls: "vo-f0", d: s + "t" });
    return l;
  }
  // Lumière des lampes ON reçue par une face : plus forte de près et de face ; la maquette s'éclaircit dans sa teinte (seuls les appareils ont une couleur)
  function eclat(lampes, f) {
    let s = 0; lampes.forEach((h) => { const d = [h.x - f.c[0], h.y - f.c[1], h.z - f.c[2]], D2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2], k = Math.max(0, (d[0] * f.n[0] + d[1] * f.n[1] + d[2] * f.n[2]) / (Math.sqrt(D2) || 0.1)); s += h.force * (0.25 + 0.75 * k) / (1 + D2 / 2.2); });
    return Math.min(0.3, s * 0.5);
  }
  // Tout ce qui ne dépend pas de l'angle de vue est gardé (boîtes, faces, lumière de chaque face, ordre par quart de tour) : la pièce tourne sans rien recalculer que des projections
  let memoire = { cle: "", l: [], ordre: {} };
  /** Meubles dessinés : un <g class="vo-meuble" data-meuble=rang> par boîte, du fond vers l'avant ; choisi : rang du meuble choisi (mode Organiser) ; autres (étape formes-3d) : appareils en 3D
      [{b (boîte), noeud (élément SVG)}] dessinés à leur rang parmi les meubles ; couvert : posé sur ceux dont un meuble cache le milieu ; halos : lampes ON (volume.js) ; rais : lumière du jour (rayons.js) */
  function dessiner(P, cam, liste, choisi, autres, halos, rais) {
    const sx = cam.vers(1, 0) >= 0 ? 1 : -1, sy = cam.vers(0, 1) >= 0 ? 1 : -1, A = autres || [], cle = JSON.stringify([P, liste, A.map((a) => a.b)]), lampes = (halos || []).filter((h) => !h.part), lum = JSON.stringify(lampes.map((h) => [h.x, h.y, h.z, h.force]));
    if (memoire.cle !== cle) memoire = { cle, l: parties(P, liste).concat(A.map((a, i) => ({ autre: i, b: a.b }))), ordre: {} };
    const q4 = sx + "," + sy, ordre = memoire.ordre[q4] || (memoire.ordre[q4] = ordonner(memoire.l, sx, sy));
    const pts = (l) => l.map((q) => { const e = cam.p(q[0], q[1], q[2]); return e[0].toFixed(1) + "," + e[1].toFixed(1); }).join(" ");
    const passes = [], cadre = (b) => { const X = [], Y = []; for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) { const q = cam.p(x, y, z); X.push(q[0]); Y.push(q[1]); } return [Math.min(...X), Math.min(...Y), Math.max(...X), Math.max(...Y)]; };
    // Lumière d'une boîte : ses faces d'une même force (par pas de 10 %) en un seul tracé ; un pied n'en a pas : trop fin pour que cela se voie
    let voiles = {}, k = null, n = 0;
    const voile = (cls, o, p) => { const q = Math.round(o * 10), c = cls + " " + q / 10; if (q) voiles[c] = (voiles[c] || "") + "M" + p + "Z"; };
    // Élément suivant de la boîte k : celui du dessin précédent, dont seuls les attributs changés sont écrits
    function trait(balise, a) {
      let e = k.traits[n]; if (!e || e.balise !== balise) { const x = { balise, a: {}, n: V.svg(balise, {}) }; if (e) e.n.replaceWith(x.n); else k.g.appendChild(x.n); k.traits[n] = e = x; }
      for (const c of ["class", "fill", "stroke", "fill-opacity", "points", "d"]) if (e.a[c] !== a[c]) { if (a[c] === undefined) e.n.removeAttribute(c); else e.n.setAttribute(c, a[c]); }
      e.a = a; n++;
    }
    function face(f, simple) {
      const p = pts(f.pts), u = "url(#vog-" + f.d + ")"; trait("polygon", { class: f.cls + (simple ? " vo-n" : ""), fill: simple ? undefined : u, stroke: !simple && f.cls === "vo-pan" ? u : undefined, points: p });
      if (simple || k.fin) return;
      if (f.lum !== lum) { f.lum = lum; f.eclat = eclat(lampes, f); }
      voile("vo-eclat", f.eclat, p);
      if (!rais) return;
      if (f.rais !== rais) { f.rais = rais; f.lueur = rais.lueur(f.c, f.n); f.jour = rais.touche(f.pts, f.n); }
      voile("vo-rayon", f.lueur, p);
      f.jour.forEach((j) => j.l.forEach((l) => voile("vo-rayon", (0.42 + 0.45 * j.s) * rais.force, pts(l))));
    }
    return ordre.map((q0) => {
      k = q0; n = 0; voiles = {};
      if (k.autre !== undefined) { const a = A[k.autre], c = cadre(k.b); a.couvert = false; passes.push([a, (c[0] + c[2]) / 2, (c[1] + c[3]) / 2]); return a.noeud; }
      if (passes.length) { const c = cadre(k.b); passes.forEach((q) => { if (q[1] > c[0] && q[1] < c[2] && q[2] > c[1] && q[2] < c[3]) q[0].couvert = true; }); }
      const [x0, y0, z0, x1, y1, z1] = k.b, simple = k.mat === "tapis"; if (!k.faces) { k.faces = faces(k); k.fin = Math.max(x1 - x0, y1 - y0) < 0.1; k.traits = []; k.g = V.svg("g", { "data-meuble": k.i }); k.g.garde = true; }
      k.faces.forEach((f) => { if (f.n[2] || cam.vers(f.n[0], f.n[1]) > 0.01) face(f, simple); });
      k.plaques.forEach((q) => { if (!q.n || cam.vers(q.n[0], q.n[1]) > 0.01) trait("polygon", { class: q.cls + (TRAIT[q.cls] ? "" : " vo-n"), points: pts(q.pts) }); });
      if (k.i === choisi) trait("polygon", { class: "vo-cerne", points: APP.rayons.enveloppe([].concat(...[z0, z1].map((z) => [[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]])).map((q) => cam.p(q[0], q[1], q[2]))).map((q) => q[0].toFixed(1) + "," + q[1].toFixed(1)).join(" ") });
      for (const c in voiles) { const [cls, o] = c.split(" "); trait("path", { class: cls, "fill-opacity": o, d: voiles[c] }); }
      k.traits.splice(n).forEach((e) => e.n.remove());
      const c = z1 > 1.2 && cam.aplat < 0.99 && k.mat !== "verre" && cam.prof((x0 + x1) / 2, (y0 + y1) / 2) > 0; // haut et au premier plan : translucide, la pièce se voit derrière (sauf vue de dessus)
      const cls = "vo-meuble vo-" + k.mat + (c ? " vo-devant" : "") + (k.i === choisi ? " vo-choisi" : ""); if (k.cls !== cls) k.g.setAttribute("class", k.cls = cls);
      if (k.g.hasAttribute("transform")) k.g.removeAttribute("transform"); // glissement fini (meubles-edition.js)
      return k.g;
    });
  }
  const TRAIT = { "vo-porte": 1, "vo-lisere": 1 }; // plaques sans remplissage
  // Boîtes qui font de l'ombre au soleil, et emprises qui en font au sol (ni tapis, ni TV accrochée ou posée)
  const boites = (P, liste) => parties(P, liste).filter((k) => k.mat !== "tapis" && k.mat !== "verre").map((k) => k.b);
  const emprises = (P, liste) => liste.filter((m) => type(m) && !type(m).plat && m.t !== "tv").map((m) => emprise(P, m));
  // Petit dessin d'un type, pour la fenêtre « Ajouter un meuble »
  function vignette(t, w, h) {
    const T = CATALOGUE[t], P = { l: T.l, p: T.p, h: T.h }, cam = V.camera(P, V.VUE, w, h, { haut: 4, bas: 4, cote: 4 }), garde = memoire;
    V.degrades(); const l = dessiner(Object.assign({}, P, { h: 2.5 }), cam, [{ t, x: 50, y: 50, r: 0, l: T.l, p: T.p }], null); memoire = garde;
    return V.svg("svg", { class: "vo-vignette", width: w, height: h, viewBox: "0 0 " + w + " " + h, "aria-hidden": "true" }, l);
  }
  APP.mobilier = { CATALOGUE, type, emprise, centre, viser, changer, support, appui, nouveau, parties, faces, ordonner, boites, emprises, dessiner, vignette };
})();
// FIN
