// @zone socle | Mouvement (étapes mouvement et lumiere-murs, règle « Mouvement » de .claude/rules/ui-style.md) : une carte de l'accueil s'ouvre en grand sur sa vue, puis s'y referme au retour (transition de vue du navigateur : images de la carte et de la vue fondues dans un même cadre qui s'agrandit ; base.css, ::view-transition). Sans prise en charge, ou animations réduites : vue changée aussitôt.
(() => {
  "use strict";
  const APP = window.APP, H = document.documentElement;
  let depuis = null, passage = null; // carte d'où la vue affichée a été ouverte {rub, cle, vue, room} ; transition en cours
  const anime = () => !!document.startViewTransition && !document.hidden && window.matchMedia("(prefers-reduced-motion: no-preference)").matches;
  const nommer = (e, nom) => { if (e) e.style.viewTransitionName = nom; };
  const vue = () => (document.querySelector(".hb-ecran") ? null : document.querySelector("body > .view:not(.hidden)"));
  const visible = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.right > 0 && r.left < window.innerWidth && r.bottom > 0 && r.top < window.innerHeight; };
  function carteDe(d) {
    const w = [...document.querySelectorAll('#viewHome .hrow[data-cle="' + CSS.escape(d.rub) + '"] .hwrap')].find((x) => x.getAttribute("data-cle") === d.cle);
    return w && visible(w) ? w : null;
  }
  // De l'élément a (carte ou vue) à celui que rend b() une fois la vue changée par aller() ; b() null : vue changée sans cette animation
  function passer(sens, a, aller, b) {
    if (passage) passage.skipTransition();
    let arrivee = null;
    nommer(a, "carte"); H.setAttribute("data-mv", sens);
    const t = passage = document.startViewTransition(() => {
      const v0 = vue();
      try { aller(); } finally { nommer(a, ""); }
      arrivee = vue() === v0 ? null : b();
      if (!arrivee) { t.skipTransition(); return; }
      // La vue qui arrive est déjà animée par la transition : son animation d'affichage (mv-vue) ne s'y ajoute pas, ni après ; rendue quand la vue est quittée
      const v = vue(); v.style.animation = "none"; posees.add(v);
      nommer(arrivee, "carte");
    });
    const fin = () => { nommer(arrivee, ""); if (passage === t) { passage = null; H.removeAttribute("data-mv"); } };
    t.ready.catch(() => {}); t.finished.then(fin, fin);
  }
  const posees = new Set();
  // Pendant la transition, le navigateur ne rend à la page aucun appui (l'écran n'est qu'une image) : l'appui la termine aussitôt et va au bouton qui est sous le doigt, comme si l'écran était déjà posé
  let appui = false;
  document.addEventListener("pointerdown", () => { appui = !!passage; if (passage) passage.skipTransition(); }, true);
  document.addEventListener("click", (e) => {
    if (!appui || !e.isTrusted) return;
    appui = false;
    const c = e.target === H && document.elementFromPoint(e.clientX, e.clientY);
    // Avec sa position : deux formes proches de la pièce se départagent d'après l'endroit touché
    if (c && c !== H) c.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, view: window, clientX: e.clientX, clientY: e.clientY }));
  }, true);
  APP.surVue(() => { posees.forEach((v) => { if (v.classList.contains("hidden")) { v.style.animation = ""; posees.delete(v); } }); }, 62);
  APP.mouvement = {
    /** Ouvre une vue depuis une carte de l'accueil (w : son enveloppe .hwrap) ; aller() change la vue */
    ouvrir(w, aller) {
      const r = w.closest(".hrow");
      depuis = null;
      const garder = () => { depuis = { rub: r ? r.getAttribute("data-cle") || "" : "", cle: w.getAttribute("data-cle"), vue: APP.view, room: APP.room }; };
      if (!anime()) { aller(); garder(); return; }
      passer("ouvre", w, aller, () => { garder(); return vue(); });
    },
    /** Quitte la vue affichée (flèche, onglet Accueil, Retour d'Android) ; aller() change la vue : si elle vient d'une carte et que l'accueil revient, elle s'y referme */
    fermer(aller) {
      const d = depuis, v = vue();
      if (!d || !v || APP.view !== d.vue || APP.room !== d.room || !anime()) { aller(); return; }
      passer("ferme", v, aller, () => (APP.view === "home" ? carteDe(d) : null));
    }
  };
})();
// FIN
