// @zone plan | Meubles, portes et fenêtres d'une pièce en mode Organiser (étapes meubles et ouvertures) : « + Ajouter » (fenêtre des types), choisir, glisser, toucher sa nouvelle place, flèches, pivoter, taille, retirer ; POST /api/meubles et /api/ouvertures (Admin) ; géométrie et dessin : meubles.js, ouvertures.js ; appelé par plan.js (APP.meublesEdition).
(function () {
  "use strict";
  const $ = APP.$, el = APP.el, M = APP.mobilier, B = APP.baies, V = APP.volume, SEL = ".vo-prise,[data-meuble],[data-ouverture]";
  APP.meubles = {}; APP.ouvertures = {}; // {pièce: [meuble]}, {pièce: [ouverture]}
  let choisi = null, scene = null, fen = null, champs = "", salle = "", glisse = false; // choisi : {s (sorte), i (rang)}

  // Les deux sortes d'éléments, même édition : champ (APP[champ], scene[champ], corps du POST), tailles [clé, nom], place à l'écran (milieu), place visée depuis un décalage (vise) ou un point (en), pas au clavier
  const dec = (S, dx, dy) => { const a = S.cam.inv(0, 0, 0), b = S.cam.inv(dx, dy, 0); return [b[0] - a[0], b[1] - a[1]]; };
  const SORTES = {
    m: { champ: "meubles", attr: "data-meuble", max: 30, bornes: [0.2, 6], tailles: [["l", "Largeur"], ["p", "Profondeur"]], du: "du meuble", trop: "meubles", G: M,
      milieu: (S, o) => { const c = M.centre(S.P, o), a = M.appui(S.P, S.meubles, o); return S.cam.p(c[0], c[1], a.z + Math.min(M.type(o).h, S.P.h) / 2); },
      vise: (S, o, dx, dy, libre) => { const c = M.centre(S.P, o), d = dec(S, dx, dy); return M.viser(S.P, o, c[0] + d[0], c[1] + d[1], libre); },
      en: (S, o, px, py) => { const q = S.cam.inv(px, py, 0); return M.viser(S.P, o, q[0], q[1]); },
      pas: (S, o, d) => SORTES.m.vise(S, o, d[0] * 10, d[1] * 10, true),
      nouveau: (S, t) => M.nouveau(S.P, S.meubles, t) },
    o: { champ: "ouvertures", attr: "data-ouverture", max: 12, bornes: [0.3, 6], tailles: [["l", "Largeur"], ["h", "Hauteur"]], du: "de l'ouverture", trop: "portes et fenêtres", G: B,
      milieu: (S, o) => B.milieu(S.P, S.cam, o),
      vise: (S, o, dx, dy) => { const c = B.milieu(S.P, S.cam, o); return B.viser(S.P, S.cam, o, c[0] + dx, c[1] + dy); },
      en: (S, o, px, py) => B.viser(S.P, S.cam, o, px, py),
      pas: (S, o, d) => B.longer(S.P, o, (d[0] || d[1]) * 0.1),
      nouveau: (S, t) => B.nouveau(S.P, S.cam, S.ouvertures, t) }
  };
  const de = (s, room) => { const t = APP[SORTES[s].champ]; return Object.prototype.hasOwnProperty.call(t, room) ? t[room] : []; };
  const nom = (s, o) => (SORTES[s].G.type(o) || { nom: "Meuble" }).nom;
  const est = (s, i) => !!choisi && choisi.s === s && choisi.i === i;
  const ici = () => (scene && scene.org && scene.room === APP.room && choisi ? de(choisi.s, scene.room)[choisi.i] || null : null);

  // Chaque geste n'envoie que son élément, avant et après (étape meubles-gardes) : le serveur l'applique à la liste qu'il a, un écran en retard n'efface rien. Un envoi à la fois, dans l'ordre ;
  // le même élément changé plusieurs fois pendant un envoi (flèches) : un seul envoi ensuite. Refus : la suite de cette liste est abandonnée et la pièce relue.
  let envoi = false, suite = [];
  const signe = (o) => ["t", "m", "x", "y", "r", "l", "p", "h"].map((k) => (typeof o[k] === "number" ? Math.round(o[k] * 100) / 100 : o[k]) || 0).join();
  function enregistrer(s, room, rang, avant, apres) {
    const d = suite[suite.length - 1];
    if (d && avant && d.s === s && d.room === room && d.rang === rang && d.apres && signe(d.apres) === signe(avant)) { d.apres = apres; if (!d.avant && !apres) suite.pop(); } else suite.push({ s, room, rang, avant, apres });
    envoyer();
  }
  function envoyer() {
    if (envoi || !suite.length) return;
    const q = suite.shift(), c = SORTES[q.s].champ; envoi = true;
    APP.envoyerPlan("/api/" + c, { room: q.room, rang: q.rang, avant: q.avant, apres: q.apres }, function (err, r) {
      envoi = false;
      if (err) { APP.banner((q.s === "m" ? "Meuble non enregistré : " : "Porte ou fenêtre non enregistrée : ") + err, "err"); suite = suite.filter((x) => x.s !== q.s || x.room !== q.room); APP.relirePlan(); }
      else if (!suite.length && !g && r && r[c] && recevoir(q.s, r[c])) APP.render();
      envoyer();
    });
  }
  // Listes du serveur {pièce: [élément]} : vrai si elles diffèrent de celles de l'écran ; l'élément choisi le reste, même à un autre rang
  function recevoir(s, t) {
    const c = SORTES[s].champ, liste = (l) => (l || []).map(signe).join(";"), a = APP[c];
    if (Object.keys(Object.assign({}, a, t)).every((k) => liste(a[k]) === liste(t[k]))) return false;
    const o = choisi && choisi.s === s ? de(s, salle)[choisi.i] : null;
    APP[c] = t;
    if (o) { const i = de(s, salle).map(signe).indexOf(signe(o)); choisi = i < 0 ? null : { s, i }; }
    return true;
  }
  function remplacer(s, i, o) { // o null : retiré
    const c = SORTES[s].champ, l = scene[c].slice(), avant = l[i]; if (o) l[i] = o; else l.splice(i, 1);
    APP[c][scene.room] = scene[c] = l; enregistrer(s, scene.room, i, avant, o);
  }
  function choisir(s, i) { choisi = { s, i }; if (APP.planOublier) APP.planOublier(); }
  function basculer(s, i) { if (est(s, i)) choisi = null; else choisir(s, i); }

  // Prise d'un élément : rond transparent de 44 px à son milieu (petit meuble, clavier, lecteur d'écran) ; ses faces dessinées répondent aussi au doigt
  function prises(box, S) {
    scene = S; S.prises = {}; if (choisi && !S[SORTES[choisi.s].champ][choisi.i]) choisi = null;
    for (const s of ["o", "m"]) S[SORTES[s].champ].forEach((o, i) => {
      if (!SORTES[s].G.type(o)) return;
      const b = el("button", "vo-prise");
      b.type = "button"; b.setAttribute("data-prise", s + i); b.setAttribute("aria-label", nom(s, o) + " : flèches pour déplacer"); b.setAttribute("aria-pressed", est(s, i) ? "true" : "false");
      b.onkeydown = (e) => clavier(e, s, i);
      box.appendChild(b); S.prises[s + i] = b;
    });
  }
  function caler(S, s, i, o) { const b = S.prises[s + i]; if (!b) return; const p = SORTES[s].milieu(S, o); b.style.left = p[0].toFixed(1) + "px"; b.style.top = p[1].toFixed(1) + "px"; }
  function placer(S) { for (const s in SORTES) S[SORTES[s].champ].forEach((o, i) => caler(S, s, i, o)); }
  function clavier(e, s, i) {
    const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key], o = scene[SORTES[s].champ][i];
    if (d) { choisir(s, i); remplacer(s, i, Object.assign({}, o, SORTES[s].pas(scene, o, d))); } else if (e.key === "Enter" || e.key === " ") basculer(s, i); else return;
    e.preventDefault(); e.stopPropagation(); APP.render(); // focus gardé par renderTiles (plan.js)
  }

  // Éléments sous le doigt, faces dessinées de l'avant vers le fond, puis prises : [{s (sorte), k (rang)}] (ordre des appuis : plan-doigt.js)
  function sous(x, y) {
    const faces = [], ronds = [], ajouter = (l, s, k) => { if (!faces.concat(ronds).some((q) => q.s === s && q.k === k) && scene[SORTES[s].champ][k]) l.push({ s, k }); };
    const T = document.elementsFromPoint(x, y).filter((n) => n.closest);
    T.forEach((n) => { for (const s in SORTES) { const f = n.closest("[" + SORTES[s].attr + "]"); if (f) ajouter(faces, s, Number(f.getAttribute(SORTES[s].attr))); } });
    T.forEach((n) => { const p = n.closest(".vo-prise"), k = p && p.getAttribute("data-prise"); if (k) ajouter(ronds, k[0], Number(k.slice(1))); });
    return faces.concat(ronds);
  }
  // Doigt juste à côté de l'élément choisi (24 px autour de son dessin) : un petit meuble se glisse sans viser juste
  function pres(x, y) {
    if (!choisi || !scene) return false;
    const l = [...$("tiles").querySelectorAll("[" + SORTES[choisi.s].attr + '="' + choisi.i + '"]')].map((n) => n.getBoundingClientRect()).filter((r) => r.width || r.height);
    const min = (c) => Math.min(...l.map((r) => r[c])) - 24, max = (c) => Math.max(...l.map((r) => r[c])) + 24;
    return l.length > 0 && x >= min("left") && x <= max("right") && y >= min("top") && y <= max("bottom");
  }
  // Élément pris par le doigt (plan.js) ; appui : à faire si le doigt se lève sans avoir bougé
  let g = null;
  function saisir(e, s, i, appui) { const o = scene[SORTES[s].champ][i]; if (!g && o) g = { id: e.pointerId, x: e.clientX, y: e.clientY, s, i, o, n: null, S: scene, appui }; }
  (function () {
    const box = $("tiles");
    box.addEventListener("pointerdown", () => { glisse = false; }, true);
    // Glisser : meuble : projection parallèle, donc un simple décalage de son dessin ; porte ou fenêtre : les ouvertures redessinées ; pièce redessinée au lâcher
    box.addEventListener("pointermove", function (e) {
      if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x, dy = e.clientY - g.y;
      if (!g.n && Math.abs(dx) < 6 && Math.abs(dy) < 6) return;
      if (!g.n && g.S !== scene) { const o = scene && scene.org && scene.room === g.S.room ? scene[SORTES[g.s].champ][g.i] : null; if (!o || o.t !== g.o.t) { g = null; return; } g.S = scene; g.o = o; } // pièce relue entre l'appui et le premier déplacement : le geste continue dans la nouvelle
      const S = g.S;
      if (!g.n) { glisse = true; APP.dragging = true; try { box.setPointerCapture(e.pointerId); } catch (x) { /* pointeur déjà levé */ } }
      g.n = Object.assign({}, g.o, SORTES[g.s].vise(S, g.o, dx, dy, false));
      const l = S[SORTES[g.s].champ].slice(); l[g.i] = g.n;
      if (g.s === "o") { const v = box.querySelector(".vo-ouvertures"); if (v) v.replaceWith(B.dessiner(S.P, S.cam, l, est("o", g.i) ? g.i : null)); caler(S, "o", g.i, g.n); return; }
      const place = (m, liste) => { const c = M.centre(S.P, m); return S.cam.p(c[0], c[1], M.appui(S.P, liste, m).z); }, a = place(g.o, S.meubles), b = place(g.n, l), t = [b[0] - a[0], b[1] - a[1]].map((v) => v.toFixed(1));
      box.querySelectorAll('[data-meuble="' + g.i + '"]').forEach((x) => { x.setAttribute("transform", "translate(" + t.join(" ") + ")"); });
      if (S.prises["m" + g.i]) S.prises["m" + g.i].style.transform = "translate(" + t.join("px,") + "px)";
    });
    function fin(e) {
      if (!g || g.id !== e.pointerId) return;
      const q = g; g = null;
      if (q.n && e.type === "pointerup") q.n = Object.assign({}, q.o, SORTES[q.s].vise(q.S, q.o, e.clientX - q.x, e.clientY - q.y, false)); // dernier point, même si son déplacement n'a pas été annoncé
      if (q.n) { APP.dragging = false; if (scene === q.S) { if (!est(q.s, q.i)) choisi = null; remplacer(q.s, q.i, q.n); } APP.render(); }
      else if (e.type === "pointerup") q.appui();
    }
    box.addEventListener("pointerup", fin); box.addEventListener("pointercancel", fin);
    box.addEventListener("dragstart", (e) => { if (scene && scene.org) e.preventDefault(); }); // à la souris, un texte sélectionné faisait glisser ce texte : geste annulé (pointercancel)
  })();
  // Élément choisi puis pièce touchée : son milieu y vient (appelé par plan.js, qui reçoit l'appui) ; vrai si un élément a bougé
  function poserIci(px, py) {
    const o = ici(), c = choisi; if (!o) return false;
    choisi = null; remplacer(c.s, c.i, Object.assign({}, o, SORTES[c.s].en(scene, o, px, py)));
    return true;
  }

  // Barre de l'élément choisi, à la place des dimensions de la pièce : deux tailles (− + : mesures.js), Pivoter (meuble) et Retirer en icônes. Rend le nom de l'élément choisi, sinon "".
  function barre(org) {
    if (!org || salle !== APP.room) { choisi = null; scene = null; fermer(); }
    salle = APP.room;
    const o = org && choisi ? de(choisi.s, APP.room)[choisi.i] || null : null, cle = o ? APP.room + "|" + choisi.s + choisi.i : "";
    if (!o) choisi = null;
    $("mbAjouter").style.display = org ? "" : "none";
    $("mbBarre").style.display = $("mbGestes").style.display = o ? "" : "none";
    $("mbPivoter").style.display = o && choisi.s === "m" ? "" : "none";
    if (o && cle !== champs) remplir(o); // champs remplis au choix de l'élément, jamais pendant la saisie
    champs = cle;
    return o ? nom(choisi.s, o) : "";
  }
  const CHAMPS = ["mbLarg", "mbProf"];
  function remplir(o) { SORTES[choisi.s].tailles.forEach((t, k) => { const c = $(CHAMPS[k]); c.value = V.nb(o[t[0]]); c.nextElementSibling.textContent = t[1]; c.setAttribute("aria-label", nom(choisi.s, o) + " : " + t[1].toLowerCase() + ", en mètres"); }); $("mbPivoter").setAttribute("aria-label", nom(choisi.s, o) + " : pivoter d'un quart de tour"); $("mbRetirer").setAttribute("aria-label", nom(choisi.s, o) + " : retirer de la pièce"); }
  function taille() {
    const o = ici(); if (!o) return;
    const T = SORTES[choisi.s], n = {}; let faux = "";
    T.tailles.forEach((t, k) => { const v = V.lireNb($(CHAMPS[k]).value); n[t[0]] = v; if (v === null || v < T.bornes[0] || v > T.bornes[1]) faux = faux || t[1]; });
    if (faux) { remplir(o); APP.banner(faux + " " + T.du + " : de " + V.nb(T.bornes[0]) + " à " + V.nb(T.bornes[1]) + " m.", "warn"); return; }
    if (T.tailles.some((t) => n[t[0]] !== o[t[0]])) { remplacer(choisi.s, choisi.i, T.G.changer(scene.P, o, n)); APP.render(); }
  }
  $("mbLarg").onchange = $("mbProf").onchange = taille;
  CHAMPS.forEach((k) => APP.mesures.champ(k, () => SORTES[choisi ? choisi.s : "m"].bornes));
  $("mbPivoter").onclick = function () { const o = ici(); if (o && choisi.s === "m") { remplacer("m", choisi.i, M.changer(scene.P, o, { r: ((o.r || 0) + 90) % 360 })); APP.render(); } };
  $("mbRetirer").onclick = function () { if (ici()) { remplacer(choisi.s, choisi.i, null); choisi = null; APP.render(); $("mbAjouter").focus(); } };

  // Fenêtre « Ajouter à la pièce » : portes et fenêtres, puis meubles ; un appui pose l'élément, choisi
  function fermer() { if (fen) { fen.root.remove(); fen = null; } }
  $("mbAjouter").onclick = function () {
    if (fen || !scene || !APP.admin()) return;
    fen = APP.cadre({ id: "mbFenetre", panneau: "mb-panel", titre: "Ajouter à la pièce", fermer: fermer });
    if (APP.guide) fen.ics.insertBefore(APP.guide.point("piece-meubles"), fen.ics.firstChild);
    const grille = el("div", "mb-grille");
    for (const s of ["o", "m"]) {
      const S = SORTES[s], plein = scene[S.champ].length >= S.max;
      if (plein) fen.body.appendChild(el("p", "hb-note", S.max + " " + S.trop + " au plus par pièce : retirez-en pour en ajouter."));
      Object.keys(S.G.CATALOGUE).forEach((t) => {
        const T = S.G.CATALOGUE[t], b = el("button", "mb-choix"); b.type = "button"; b.disabled = plein; b.setAttribute("data-type", t);
        b.appendChild(S.G.vignette(t, 80, 60)); b.appendChild(el("span", "mb-nom", T.nom)); b.appendChild(el("span", "mb-dim", S.tailles.map((k) => V.nb(T[k[0]])).join(" × ") + " m"));
        b.onclick = function () {
          fermer(); if (!scene) return;
          const n = S.nouveau(scene, t), l = scene[S.champ].concat([n]);
          APP[S.champ][scene.room] = scene[S.champ] = l; enregistrer(s, scene.room, l.length - 1, null, n); choisir(s, l.length - 1); APP.render();
        };
        grille.appendChild(b);
      });
    }
    fen.body.appendChild(grille);
  };

  APP.meublesEdition = {
    SEL, prises, placer, barre, poserIci, sous, pres, saisir, choisir, courant: () => choisi && { s: choisi.s, k: choisi.i }, de: (room) => ({ meubles: de("m", room), ouvertures: de("o", room) }),
    charger: function (d) { // vrai si quelque chose a changé
      const change = [recevoir("m", d.meubles || {}), recevoir("o", d.ouvertures || {})].some(Boolean);
      if (d.meublesMax) SORTES.m.max = d.meublesMax; if (d.meubleBornes) SORTES.m.bornes = d.meubleBornes;
      if (d.ouverturesMax) SORTES.o.max = d.ouverturesMax; if (d.ouvertureBornes) SORTES.o.bornes = d.ouvertureBornes;
      return change;
    },
    choisi: (s) => (choisi && choisi.s === s ? choisi.i : null), oublier: function () { choisi = null; }, glisse: () => glisse
  };
})();
// FIN
