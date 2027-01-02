// @zone socle | Appui gardé après un geste rapide (étape appui-perdu, V3.2) : un doigt levé en plein élan d'un réglage au doigt (anneau de luminosité, tuile glissée, pièce en 3D…) laissait Chrome lancer un défilement invisible, même sous touch-action: none ; l'appui suivant, dans la demi-seconde, ne servait qu'à l'arrêter : aucun click, un OFF ignoré. Tant que le doigt glisse, la page ne défile donc plus (touchmove annulé). APP.tenir(e, horizontal)
(function () {
  "use strict";
  const tenus = new WeakMap(); // point touché -> {libre : geste pas encore parti de côté, laissé à la page}
  /** Geste gardé par l'application sous ce point, d'après le CSS : "none" tout, "pan-y" l'horizontal seulement (le vertical défile), "" rien */
  function regle(n) {
    let r = "";
    for (let e = n; e && e.nodeType === 1; e = e.parentElement) { const t = getComputedStyle(e).touchAction; if (t === "none") return t; if (t === "pan-y") r = t; }
    return r;
  }
  /** Doigt posé (pointerdown) : la page ne défile plus jusqu'à son lever ; horizontal : seulement si le geste part de côté. Posé sur le point touché : même retiré de la page pendant le geste, il reçoit seul les évènements tactiles */
  APP.tenir = function (e, horizontal) {
    const n = e.target, x = e.clientX, y = e.clientY; if (e.pointerType === "mouse") return;
    const deja = tenus.get(n); if (deja) { if (!horizontal) deja.libre = false; return; }
    const o = { libre: !!horizontal };
    const bloquer = (ev) => {
      if (o.libre) { const t = ev.targetTouches[0], dx = Math.abs(t.clientX - x), dy = Math.abs(t.clientY - y); if (Math.max(dx, dy) < 6) return; if (dy >= dx) { lacher(); return; } o.libre = false; }
      if (ev.cancelable) ev.preventDefault();
    };
    const lever = (ev) => { if (!ev.targetTouches.length) lacher(); };
    function lacher() { tenus.delete(n); n.removeEventListener("touchmove", bloquer); ["touchend", "touchcancel"].forEach((t) => n.removeEventListener(t, lever)); }
    tenus.set(n, o); n.addEventListener("touchmove", bloquer, { passive: false }); ["touchend", "touchcancel"].forEach((t) => n.addEventListener(t, lever));
  };
  // Curseur du navigateur (input range) : il tient déjà son geste, et l'annuler le fausserait
  document.addEventListener("pointerdown", (e) => { if (e.pointerType === "mouse" || !e.target.closest || e.target.closest("input,select,textarea")) return; const r = regle(e.target); if (r) APP.tenir(e, r === "pan-y"); }, true);
})();
// FIN
