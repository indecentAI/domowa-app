// @zone source-simulee | Fenêtre « Simulateur » (V2.3, préfixe si-, cadre hb- de hubs.css, simulateur.css) : un réglage OFF / ON par hub simulé (étape simu-dirigera : hub DIRIGERA simulé ; simu-ha :
// Home Assistant simulé ; désactivés par défaut) et le panneau de ses appareils (état et actions rendus par le serveur : bouton physique, capteurs, appui de télécommande, pile, joignable / hors ligne). GET /api/simulateur (relu
// toutes les 3 s, fenêtre ouverte), POST /api/simulateur {source, actif}, POST /api/simulateur/action {source, id, action}. Ouverte par #simuBtn du menu « ⋯ » et la ligne « Simulateur » de l'écran Plus (tel.js). APP.simulateur {ouvrir}.
(function () {
  "use strict";
  const el = APP.el, $ = APP.$;
  // Aide « ? » : rubriques du guide (étape guide-reglages, guide-textes.js, fenêtre « simulateur »)
  let d = null, root = null, body = null, aide = false, erreur = "", occupe = false, tic = null;

  function fermer() { if (!root) return; clearInterval(tic); tic = null; root.remove(); root = null; body = null; aide = false; erreur = ""; }
  function lire() { APP.api("GET", "/api/simulateur", null, (err, r) => { if (!root) return; if (err) erreur = err; else if (r) { d = r; erreur = ""; } rendre(); }); }
  // Après un changement : l'application relit ses appareils et, vue ouverte, ses équipements (sans cache)
  function apres() { APP.refresh(); const v = $("viewEquip"); if (APP.equipements && v && !v.classList.contains("hidden")) APP.equipements.charger(true); }
  function envoyer(url, corps) {
    occupe = true; erreur = ""; rendre();
    APP.api("POST", url, corps, (err, r) => { occupe = false; if (err) erreur = err; else if (r) d = r; rendre(); if (!err) apres(); });
  }
  function ouvrir() {
    if (root) return;
    ({ root, body } = APP.cadre({ id: "siFenetre", ecran: { nom: "Réglages", vue: "reglages" }, titre: "Simulateur", panneau: "si-panel", corps: "si-body", fermer, aide: () => { aide = !aide; rendre(); } })); // étape fenetres-cadre : cadre unique (APP.cadre de fenetres.js)
    d = null; rendre(); lire();
    tic = setInterval(() => { if (!document.hidden && !occupe && !aide) lire(); }, 3000);
  }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; b.disabled = occupe; return b; }
  // Carte d'un appareil du hub simulé : nom, type, état lisible (rendu par le serveur), actions et Hors ligne / En ligne
  function carte(src, e) {
    const x = e.etat || {}, c = el("div", "si-carte" + (e.joignable ? "" : " hs"));
    c.setAttribute("data-id", e.id);
    const t = el("div", "si-tete");
    t.appendChild(el("span", "si-nom", e.nom));
    t.appendChild(el("span", "si-type", e.type));
    t.appendChild(el("span", "si-etat" + (x.on ? " on" : "") + (x.alarme ? " alarme" : ""), e.joignable ? x.texte : "Hors ligne"));
    c.appendChild(t);
    const a = el("div", "si-actions");
    for (const k of e.actions || []) {
      const b = bouton("b-small si-act" + (k.code === "plus" || k.code === "moins" ? " si-pm" : ""), k.libelle, () => envoyer("/api/simulateur/action", { source: src, id: e.id, action: k.code }));
      if (!e.joignable) b.disabled = true;
      if (k.code === "moins" || k.code === "plus") b.setAttribute("aria-label", e.nom + (k.code === "plus" ? " : plus 0,5 °C" : " : moins 0,5 °C"));
      a.appendChild(b);
    }
    a.appendChild(bouton("b-small si-joi", e.joignable ? "Hors ligne" : "En ligne", () => envoyer("/api/simulateur/action", { source: src, id: e.id, action: "joignable" })));
    c.appendChild(a);
    return c;
  }
  function rendre() {
    if (!body) return;
    body.replaceChildren();
    if (aide) {
      APP.guide.aide(body, "simulateur", () => { aide = false; rendre(); }); // « ← Retour » en haut (gd-atete), comme les autres fenêtres
      return;
    }
    if (erreur) body.appendChild(el("div", "hb-err", erreur));
    if (!d) { body.appendChild(el("div", "hb-note", "Lecture…")); return; }
    if (!d.lisible) body.appendChild(el("div", "hb-err", "donnees/simulateur.json illisible : hubs simulés désactivés, réglage non modifiable (voir la sauvegarde)."));
    for (const src of d.sources || []) {
      const l = el("div", "si-ligne");
      l.setAttribute("data-source", src.id);
      l.appendChild(el("div", "si-lib", src.nom));
      const s = el("div", "q-segs si-segs");
      const seg = (on) => { const b = bouton("q-seg" + (src.actif === on ? " sel " + (on ? "on" : "off") : ""), on ? "ON" : "OFF", () => { if (src.actif !== on) envoyer("/api/simulateur", { source: src.id, actif: on }); }); b.setAttribute("aria-pressed", src.actif === on ? "true" : "false"); if (!d.lisible) b.disabled = true; return b; };
      s.appendChild(seg(false)); s.appendChild(seg(true));
      l.appendChild(s);
      body.appendChild(l);
      if (!src.actif) { body.appendChild(el("p", "hb-p si-note", "Désactivé. « ON » ajoute ce hub simulé et ses appareils, marqués « Simulé », à côté des vrais appareils. Ils se rangent dans les pièces et suivent Tout OFF.")); continue; }
      const g = el("div", "si-grille");
      for (const e of src.equipements || []) g.appendChild(carte(src.id, e));
      body.appendChild(g);
    }
  }
  const m = $("simuBtn"); if (m) m.onclick = ouvrir;
  APP.simulateur = { ouvrir: ouvrir };
})();
// FIN
