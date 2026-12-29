// @zone plan | Placement d'un appareil dans la pièce en volume (étape placer, demandes des 28 et 29/12) : sa hauteur choisie, ou hors de la pièce ; {pièce: {id: {z?, hors?}}} de GET /api/volumes, POST /api/plan-appareils (Admin), barre #haBarre de l'appareil choisi en mode Organiser ; appelé par plan.js (APP.placement).
(function () {
  "use strict";
  const $ = APP.$, V = APP.volume, PAS = 0.1;
  let table = {}, attente = {}, envoi = false, courant = null, champs = "";
  const de = (room) => (Object.prototype.hasOwnProperty.call(table, room) ? table[room] : {});
  const lu = (room, id) => (Object.prototype.hasOwnProperty.call(de(room), id) ? de(room)[id] : {});

  // Changements {id: {z?, hors?} | null (tout d'office)}, un envoi à la fois : ceux faits pendant un envoi partent ensemble après lui
  function changer(room, t) {
    const l = Object.assign({}, de(room));
    for (const id in t) if (t[id]) l[id] = t[id]; else delete l[id];
    table[room] = l; attente[room] = Object.assign(attente[room] || {}, t); envoyer();
  }
  function envoyer() {
    const room = Object.keys(attente)[0]; if (envoi || !room) return;
    const t = attente[room]; delete attente[room]; envoi = true;
    APP.api("POST", "/api/plan-appareils", { room: room, appareils: t }, function (err) {
      envoi = false; if (err) APP.banner("Placement non enregistré : " + err, "err");
      envoyer();
    });
  }
  const avec = (room, id, quoi) => { const n = Object.assign({}, lu(room, id), quoi); for (const k in n) if (n[k] === undefined) delete n[k]; return { [id]: Object.keys(n).length ? n : null }; };

  // Hauteur (m) d'un appareil : la sienne, sinon auto, celle de son modèle 3D (formes.js) : de son milieu au mur et au plafond, de son bas sur le sol ou un meuble
  const choisie = (room, id) => lu(room, id).z !== undefined, hauteur = (P, room, id, auto) => { const z = lu(room, id).z; return z === undefined ? auto : Math.min(P.h, z); };

  // Barre de l'appareil choisi, à la place des dimensions de la pièce : − hauteur +, Auto, Sortir ; appareil de la carte « Hors de la pièce » : Remettre. c : {room, id, nom, P, auto (hauteur d'office), fixer(), sortir(), rentrer()} ou null
  function barre(c) {
    const hors = !!c && lu(c.room, c.id).hors === true, z = c ? hauteur(c.P, c.room, c.id, c.auto) : 0, cle = c ? c.room + "|" + c.id + "|" + z : "";
    courant = c;
    $("haBarre").style.display = c ? "" : "none";
    ["haMoins", "haHaut", "haM", "haPlus"].forEach((k) => { $(k).style.display = hors ? "none" : ""; });
    $("haAuto").style.display = c && !hors && lu(c.room, c.id).z !== undefined ? "" : "none";
    if (!c) { champs = ""; return; }
    $("haSortir").textContent = hors ? "Remettre" : "Sortir";
    $("haSortir").setAttribute("aria-label", c.nom + (hors ? " : remettre dans la pièce" : " : mettre hors de la pièce"));
    $("haHaut").setAttribute("aria-label", c.nom + " : hauteur, en mètres");
    if (cle !== champs) { champs = cle; $("haHaut").value = V.nb(z); } // champ rempli au choix de l'appareil et à chaque changement, jamais pendant la saisie
  }
  function fixer(z) { const c = courant; if (!c) return; c.fixer(); changer(c.room, avec(c.room, c.id, { z })); APP.render(); }
  const pas = (s) => () => { const c = courant; if (c) fixer(Math.max(0, Math.min(c.P.h, Math.round((hauteur(c.P, c.room, c.id, c.auto) + s * PAS) * 10) / 10))); };
  $("haMoins").onclick = pas(-1); $("haPlus").onclick = pas(1);
  $("haHaut").onchange = function () {
    const c = courant, z = V.lireNb(this.value); if (!c) return;
    if (z === null || z < 0 || z > c.P.h) { this.value = V.nb(hauteur(c.P, c.room, c.id, c.auto)); APP.banner("Hauteur de l'appareil : de 0 à " + V.nb(c.P.h) + " m.", "warn"); return; }
    fixer(z);
  };
  $("haAuto").onclick = function () { fixer(undefined); };
  $("haSortir").onclick = function () { const c = courant; if (!c) return; if (lu(c.room, c.id).hors) c.rentrer(); else c.sortir(); };

  APP.placement = {
    charger: function (d) { table = d.appareils || {}; for (const room in attente) { const t = attente[room]; attente[room] = {}; changer(room, t); } },
    hors: (room, id) => lu(room, id).hors === true, hauteur, choisie, barre,
    sortir: (room, id) => changer(room, avec(room, id, { hors: true })), rentrer: (room, id) => changer(room, avec(room, id, { hors: undefined })),
    // Réinitialiser : hauteurs d'office ; les appareils hors de la pièce y restent
    oublier: function (room) { const t = {}; for (const id in de(room)) if (de(room)[id].z !== undefined) Object.assign(t, avec(room, id, { z: undefined })); if (Object.keys(t).length) changer(room, t); }
  };
})();
// FIN
