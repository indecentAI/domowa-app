// @zone socle | Tirer pour actualiser (étape tirer-actualiser) : sur toute vue (.view visible), un doigt qui tire la page vers le bas alors que tout ce qu'il touche est en haut de son défilement montre un rond (.tirer) qui descend avec lui ; relâché au-delà du seuil : APP.actualiserTout() (app.js : APP.refresh et crochets APP.surTirer), rond qui tourne 0,6 s au moins. Jamais dans une fenêtre ou un écran ouvert (voile .hb-scrim), un mode d'écran (APP.modesDessus : sélection, Organiser...), le panneau des lumières, un curseur, un cadran ou un élément à touch-action none ; jamais pendant une commande (APP.busy) ni un glisser (APP.dragging).
(function () {
  "use strict";
  const SEUIL = 64, MAX = 96, AMORCE = 12; // px de geste (après amortissement), px de descente du rond, px avant de prendre le geste
  const rond = document.createElement("div");
  rond.className = "tirer";
  rond.setAttribute("aria-hidden", "true");
  rond.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24"><path d="M20 12a8 8 0 1 1-2.34-5.66M20 4v5h-5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  document.body.appendChild(rond);

  let x0 = 0, y0 = 0, suivi = false, pris = false, d = 0, enCours = false;
  const visible = (e) => e.getClientRects().length > 0 && !e.classList.contains("hidden");
  // Le geste peut-il commencer ici ? Vue visible, rien au-dessus, rien qui garde le geste pour lui, tout défilement en haut.
  function permis(t) {
    if (enCours || APP.busy || APP.dragging || !t || !t.closest) return false;
    const vue = t.closest(".view");
    if (!vue || !visible(vue) || t.closest("#panel, input, select, textarea, [role=slider]")) return false;
    if (APP.surCommande && APP.surCommande(t)) return false;
    if ([...document.querySelectorAll(".hb-scrim")].some(visible)) return false;
    if ((APP.modesDessus || []).some((m) => { try { return m.actif(); } catch (e) { return false; } })) return false;
    for (let e = t; e && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e);
      if (s.touchAction === "none") return false;
      if (e.scrollTop > 0 && /auto|scroll/.test(s.overflowY)) return false;
    }
    return true;
  }
  function poser(px, anime) {
    rond.classList.toggle("tirer-anime", !!anime);
    rond.classList.toggle("tirer-pret", px >= SEUIL);
    const y = Math.min(px, MAX);
    rond.style.transform = "translate(-50%," + y + "px) rotate(" + Math.round(px * 3) + "deg)";
    rond.style.opacity = px > 0 ? String(Math.min(1, px / SEUIL)) : "";
  }
  function ranger() { suivi = pris = false; d = 0; poser(0, true); }

  document.addEventListener("touchstart", (e) => {
    suivi = pris = false;
    if (e.touches.length !== 1 || !permis(e.target)) return;
    x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; suivi = true;
    const r = e.target.closest(".view").getBoundingClientRect(); rond.style.left = Math.round(r.left + r.width / 2) + "px"; rond.style.top = Math.round(r.top - 52) + "px"; // sous le haut de la vue, centré sur elle (rail des onglets de la tablette, en-tête du téléphone)
  }, { passive: true });
  document.addEventListener("touchmove", (e) => {
    if (!suivi) return;
    if (e.touches.length !== 1) { ranger(); return; }
    const dx = e.touches[0].clientX - x0, dy = e.touches[0].clientY - y0;
    if (!pris) {
      if (dy < -4 || (Math.abs(dx) > AMORCE && Math.abs(dx) > dy)) { suivi = false; return; } // défilement vers le haut ou geste horizontal : laissé à la page
      if (dy < AMORCE) return;
      pris = true; y0 += AMORCE;
    }
    if (e.cancelable) e.preventDefault(); // pas de lueur de bord ni de défilement pendant le geste
    d = Math.max(0, (e.touches[0].clientY - y0) * 0.5);
    poser(d, false);
  }, { passive: false });
  document.addEventListener("touchend", () => {
    if (!suivi) return;
    const declenche = pris && d >= SEUIL;
    suivi = pris = false;
    if (!declenche) { ranger(); return; }
    enCours = true;
    rond.classList.add("tirer-tourne");
    poser(SEUIL, true);
    APP.actualiserTout();
    setTimeout(() => { rond.classList.remove("tirer-tourne"); enCours = false; ranger(); }, 600);
  }, { passive: true });
  document.addEventListener("touchcancel", () => { if (suivi) ranger(); }, { passive: true });
})();
// FIN
