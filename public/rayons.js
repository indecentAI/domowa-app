// @zone plan | Lumière du jour dans la pièce en volume (étape maquette, demandes du 30/12) : ce que le soleil éclaire par chaque vitre ou porte ouverte (sol, murs, meubles), ombre des meubles déduite, et la lueur douce au pied des fenêtres ; géométrie seule, sans dessin ni état (APP.rayons) ; soleil et boussole : soleil.js.
// Repère de volume.js. Une source : {v: vecteur vers le soleil, vitres: [quatre coins]}. Soleil connu (position de la maison réglée, pièce orientée) : une source, le vrai soleil ; sinon un jour simple, une source par mur, face à lui.
// Tout est en mètres dans la pièce, donc indépendant de l'angle de vue : calculé une fois, gardé tant que rien ne change, seulement projeté à chaque image.
(function () {
  "use strict";
  const V = APP.volume, DEHORS = V.DEHORS, RAD = Math.PI / 180, borne = (v, a, b) => Math.max(a, Math.min(b, v));
  const SIMPLE = { h: 32, force: 0.85 }; // jour simple : hauteur du soleil (degrés) et force

  /** Vecteur vers le soleil dans le repère de la pièce ; nord : direction (degrés, 0 = nord, 90 = est) à laquelle fait face le mur 0, vu de l'intérieur */
  function vecteur(s, nord) { const a = (s.az - nord) * RAD, c = Math.cos(s.h * RAD); return [c * Math.sin(a), -c * Math.cos(a), Math.sin(s.h * RAD)]; }

  // Polygones convexes du plan [[x, y]…], sens direct
  const aire = (l) => l.reduce((s, a, i) => { const b = l[(i + 1) % l.length]; return s + a[0] * b[1] - a[1] * b[0]; }, 0) / 2, direct = (l) => (aire(l) < 0 ? l.slice().reverse() : l);
  // Part d'un polygone à gauche (s = 1) ou à droite (s = -1) de la droite a-b, ou null
  function part(l, a, b, s) {
    const d = (q) => s * ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0])), r = [];
    l.forEach((p, i) => { const q = l[(i + 1) % l.length], u = d(p), w = d(q); if (u >= 0) r.push(p); if (u * w < 0) { const t = u / (u - w); r.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]); } });
    return r.length > 2 && Math.abs(aire(r)) > 1e-4 ? r : null;
  }
  function commun(l, k) { for (let i = 0; l && i < k.length; i++) l = part(l, k[i], k[(i + 1) % k.length], 1); return l; }
  function moins(l, k) { if (!commun(l, k)) return [l]; const r = []; for (let i = 0; l && i < k.length; i++) { const a = k[i], b = k[(i + 1) % k.length], h = part(l, a, b, -1); if (h) r.push(h); l = part(l, a, b, 1); } return r; }
  function enveloppe(p) {
    const c = (u, a, b) => (a[0] - u[0]) * (b[1] - u[1]) - (a[1] - u[1]) * (b[0] - u[0]), q = p.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const demi = (l) => { const t = []; l.forEach((x) => { while (t.length > 1 && c(t[t.length - 2], t[t.length - 1], x) <= 1e-9) t.pop(); t.push(x); }); t.pop(); return t; };
    return demi(q).concat(demi(q.reverse()));
  }

  /** Lumière du jour d'une pièce : P, ciel {soleil: {az, h} | null, nuages 0-1}, nord (degrés ou null), vitres [{t, m, x, l, h, store? 0-1 : part du haut cachée par un store, ouverte? (porte)} | {m, k : place déjà connue} (porte connectée ouverte)], boites [[x0, y0, z0, x1, y1, z1]] (meubles).
      -> {baies: [{pied, dehors, l, f}], touche(face, n) -> [{l: [polygone 3D], s}], sol(), mur(m) (de même, gardés), lueur(c, n) -> 0-0,34, force} ; null sans fenêtre */
  function creer(P, ciel, nord, ouvertures, boites) {
    const vrai = !!ciel.soleil && typeof nord === "number", h = ciel.soleil ? ciel.soleil.h : SIMPLE.h, clair = 1 - 0.85 * borne(((ciel.nuages || 0) - 0.3) / 0.6, 0, 1);
    const force = (vrai ? borne(h / 10, 0, 1) : SIMPLE.force * borne(h / 6, 0, 1)) * clair, doux = borne(h / 6, 0, 1), baies = [], sources = [];
    if (vrai) sources.push({ v: vecteur(ciel.soleil, nord), vitres: [] });
    (ouvertures || []).forEach((w) => {
      const vide = !!w.k || (w.t === "porte" && !!w.ouverte); // passage libre : ni montant ni vitre
      if (!vide && (w.t === "porte" || !APP.baies.type(w))) return;
      const k = w.k || APP.baies.place(P, w), n = vide ? 1 : Math.max(1, Math.round((k.b - k.a) / 0.7)), e = vide ? 0 : 0.05, z0 = Math.max(0.05, k.z0), z1 = k.z1 - (w.store || 0) * (k.z1 - k.z0), N = DEHORS[w.m], l = k.b - k.a, m = (k.a + k.b) / 2;
      if (z1 - z0 < 0.05) return;
      baies.push({ dehors: N, l, pied: V.surMur(P, w.m, m, 0), c: V.surMur(P, w.m, m, (z0 + z1) / 2), f: doux * (z1 - z0) / 2.1 });
      let s = sources[0];
      if (!vrai) { s = sources.filter((q) => q.m === w.m)[0]; if (!s) { const c = Math.cos(SIMPLE.h * RAD); s = { m: w.m, v: [N[0] * c, N[1] * c, Math.sin(SIMPLE.h * RAD)], vitres: [] }; sources.push(s); } }
      if (force > 0.03 && s.v[0] * N[0] + s.v[1] * N[1] > 0.03) for (let j = 0; j < n; j++) { const a = k.a + l * j / n + e, b = k.a + l * (j + 1) / n - e; s.vitres.push([[a, z0], [b, z0], [b, z1], [a, z1]].map((q) => V.surMur(P, w.m, q[0], q[1]))); }
    });
    if (!baies.length) return null;
    const actives = sources.filter((s) => s.vitres.length), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    // Une source sur une face plane convexe (l : ses coins, n : sa normale, horizontale ou verticale) : ses vitres projetées sur le plan de la face, coupées à la face, moins les boîtes qui sont entre les deux
    function eclaire(S, l, n) {
      const v = S.v, s = dot(v, n), o = l[0]; if (s < 0.03) return null;
      const U = n[2] ? [1, 0, 0] : [-n[1], n[0], 0], W = n[2] ? [0, 1, 0] : [0, 0, 1];
      const plan = (q) => { const r = [q[0] - o[0], q[1] - o[1], q[2] - o[2]], t = dot(r, n) / s; return [dot(r, U) - t * dot(v, U), dot(r, W) - t * dot(v, W)]; };
      const F = direct(l.map(plan)); let t = S.vitres.map((q) => commun(direct(q.map(plan)), F)).filter(Boolean); if (!t.length) return null;
      const droit = n[2] ? 2 : Math.abs(n[0]) > 0.99 ? 0 : Math.abs(n[1]) > 0.99 ? 1 : -1; // coin arrondi : l'ombre des autres boîtes y est négligée
      if (droit >= 0) (boites || []).forEach((b) => {
        const c = b.slice(); if (n[droit] > 0) c[droit] = Math.max(c[droit], o[droit] + 0.004); else c[droit + 3] = Math.min(c[droit + 3], o[droit] - 0.004);
        if (c[droit + 3] <= c[droit]) return;
        const p = []; for (const x of [c[0], c[3]]) for (const y of [c[1], c[4]]) for (const z of [c[2], c[5]]) p.push(plan([x, y, z]));
        const k = enveloppe(p); if (k.length > 2) t = [].concat(...t.map((q) => moins(q, k)));
      });
      return t.length ? { s, l: t.map((q) => q.map((p) => [0, 1, 2].map((i) => o[i] + U[i] * p[0] + W[i] * p[1]))) } : null;
    }
    const touche = (l, n) => actives.map((s) => eclaire(s, l, n)).filter(Boolean), garde = {}, une = (k, f) => garde[k] || (garde[k] = f());
    return {
      force, baies, touche,
      sol: () => une("sol", () => touche([[0, 0, 0], [P.l, 0, 0], [P.l, P.p, 0], [0, P.p, 0]], [0, 0, 1])),
      mur: (m) => une(m, () => { const n = V.longueur(P, m); return touche([V.surMur(P, m, 0, 0), V.surMur(P, m, n, 0), V.surMur(P, m, n, P.h), V.surMur(P, m, 0, P.h)], [-DEHORS[m][0], -DEHORS[m][1], 0]); }),
      lueur: (c, n) => Math.min(0.34, baies.reduce((t, w) => { const d = [w.c[0] - c[0], w.c[1] - c[1], w.c[2] - c[2]], D = Math.hypot(...d) || 0.1; return t + w.f * w.l * Math.max(0, dot(d, n) / D) * 0.42 / (1 + D * D / 3); }, 0))
    };
  }
  APP.rayons = { vecteur, creer, commun, direct, moins, enveloppe };
})();
// FIN
