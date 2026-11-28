// @zone source-simulee | Fenêtre « Simulateur » (V2.3, préfixe si-, cadre hb- de hubs.css, simulateur.css) : source simulée OFF / ON (désactivée par défaut) et panneau des équipements fictifs
// (bouton physique de la lampe et de la prise, capteurs de porte, de mouvement et de fuite, thermomètre, joignable / hors ligne). GET /api/simulateur (relu toutes les 3 s, fenêtre ouverte),
// POST /api/simulateur {actif}, POST /api/simulateur/action {id, action}. Ouverte par #simuBtn du menu « ⋯ » et la ligne « Simulateur » de l'écran Plus (tel.js). APP.simulateur {ouvrir}.
(function () {
  "use strict";
  const el = APP.el, $ = APP.$;
  const AIDE = [
    ["À quoi sert le simulateur ?", "Il ajoute au vrai serveur quelques équipements fictifs, marqués « Simulé », affichés à côté des vrais appareils (vues Lumières et Équipements, sur cet appareil comme sur les appareils autorisés et dans l'application Android). Ils servent à essayer l'application sans toucher à la maison."],
    ["Activer, désactiver", "« ON » ajoute les équipements simulés (état de départ : lampe et prise OFF, porte fermée, aucune fuite). « OFF » les retire : la vue Équipements les montre « Absent » comme un appareil retiré du hub, puis les oublie après 30 jours ou par « Oublier ». Rien d'autre n'est effacé : leur pièce et un scénario qui cite la lampe simulée la retrouvent à la réactivation (désactivée, elle est signalée en échec)."],
    ["Pièces et Tout OFF", "Un équipement simulé se range dans une pièce comme un appareil indépendant (pastille de la pièce, fenêtre « Ranger ») : le rangement est gardé dans cet appareil (donnees/pieces.json), jamais envoyé au hub. Le ON/OFF d'une pièce et Tout OFF commandent aussi la lampe et la prise simulées. Ils ne masquent jamais « Hors ligne » quand le hub est injoignable. Aucun hub, aucun réseau : tout reste dans le serveur."],
    ["Le panneau", "« Bouton physique » : bascule la lampe ou la prise comme un appui sur l'appareil, sans passer par l'application (l'application le voit à sa lecture suivante). Porte, mouvement, fuite : changent l'état du capteur (une fuite déclenche le bandeau d'alarme). Thermomètre : − et + de 0,5 °C. « Hors ligne » : l'équipement devient injoignable (commandes refusées) ; « En ligne » le remet."],
    ["Redémarrage du serveur", "Le choix ON / OFF est gardé (donnees/simulateur.json). L'état des équipements simulés repart de l'état de départ."]
  ];
  let d = null, root = null, body = null, aide = false, erreur = "", occupe = false, tic = null;

  function fermer() { if (!root) return; clearInterval(tic); tic = null; document.body.removeChild(root); root = null; body = null; aide = false; erreur = ""; }
  function lire() { APP.api("GET", "/api/simulateur", null, (err, r) => { if (!root) return; if (err) erreur = err; else if (r) { d = r; erreur = ""; } rendre(); }); }
  // Après un changement : l'application relit ses appareils et, vue ouverte, ses équipements (sans cache)
  function apres() { APP.refresh(); const v = $("viewEquip"); if (APP.equipements && v && !v.classList.contains("hidden")) APP.equipements.charger(true); }
  function envoyer(url, corps) {
    occupe = true; erreur = ""; rendre();
    APP.api("POST", url, corps, (err, r) => { occupe = false; if (err) erreur = err; else if (r) d = r; rendre(); if (!err) apres(); });
  }
  function ouvrir() {
    if (root) return;
    root = el("div", "hb-scrim"); root.id = "siFenetre";
    root.onclick = (e) => { if (e.target === root) fermer(); };
    const panel = el("div", "hb-panel si-panel"), head = el("div", "hb-head"), ics = el("div", "hb-ics");
    const q = el("button", "hb-ic", "?"), x = el("button", "hb-ic", "×");
    head.appendChild(el("div", "hb-titre", "Simulateur"));
    q.title = "Aide"; q.setAttribute("aria-label", "Aide"); q.onclick = () => { aide = !aide; rendre(); };
    x.title = "Fermer"; x.setAttribute("aria-label", "Fermer"); x.onclick = fermer;
    ics.appendChild(q); ics.appendChild(x); head.appendChild(ics);
    body = el("div", "hb-body si-body");
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel); document.body.appendChild(root);
    d = null; rendre(); lire();
    tic = setInterval(() => { if (!document.hidden && !occupe && !aide) lire(); }, 3000);
  }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; b.disabled = occupe; return b; }
  const nombre = (v, n) => String(Math.round(v * Math.pow(10, n)) / Math.pow(10, n)).replace(".", ",");
  // État lisible et action principale d'un équipement fictif
  function decrire(e) {
    if (e.genre === "lampe") return { etat: e.on ? "ON · " + e.level + " % · " + e.kelvin + " K" : "OFF", on: e.on, actions: [["bouton", "Bouton physique"]] };
    if (e.genre === "prise") return { etat: e.on ? "ON" : "OFF", on: e.on, actions: [["bouton", "Bouton physique"]] };
    if (e.genre === "porte") return { etat: e.ouvert ? "Ouverte" : "Fermée", on: e.ouvert, actions: [["porte", e.ouvert ? "Fermer" : "Ouvrir"]] };
    if (e.genre === "mouvement") return { etat: e.presence ? "Présence" : "Calme", on: e.presence, actions: [["presence", e.presence ? "Fin de présence" : "Détecter"]] };
    if (e.genre === "fuite") return { etat: e.fuite ? "Fuite" : "Sèche", alarme: e.fuite, actions: [["fuite", e.fuite ? "Sécher" : "Fuite"]] };
    return { etat: nombre(e.temperature, 1) + " °C · " + e.humidite + " %", actions: [["moins", "−"], ["plus", "+"]] };
  }
  function carte(e) {
    const x = decrire(e), c = el("div", "si-carte" + (e.joignable ? "" : " hs"));
    c.setAttribute("data-id", e.id);
    const t = el("div", "si-tete");
    t.appendChild(el("span", "si-nom", e.nom));
    t.appendChild(el("span", "si-etat" + (x.on ? " on" : "") + (x.alarme ? " alarme" : ""), e.joignable ? x.etat : "Hors ligne"));
    c.appendChild(t);
    const a = el("div", "si-actions");
    for (const k of x.actions) {
      const b = bouton("b-small si-act" + (k[0] === "plus" || k[0] === "moins" ? " si-pm" : ""), k[1], () => envoyer("/api/simulateur/action", { id: e.id, action: k[0] }));
      if (!e.joignable) b.disabled = true;
      if (k[0] === "moins" || k[0] === "plus") b.setAttribute("aria-label", e.nom + (k[0] === "plus" ? " : plus 0,5 °C" : " : moins 0,5 °C"));
      a.appendChild(b);
    }
    a.appendChild(bouton("b-small si-joi", e.joignable ? "Hors ligne" : "En ligne", () => envoyer("/api/simulateur/action", { id: e.id, action: "joignable" })));
    c.appendChild(a);
    return c;
  }
  function rendre() {
    if (!body) return;
    body.replaceChildren();
    if (aide) {
      for (const r of AIDE) { body.appendChild(el("div", "hb-sec", r[0])); body.appendChild(el("p", "hb-p", APP.lieu ? APP.lieu(r[1]) : r[1])); }
      body.appendChild(bouton("b-light hb-retour", "Retour", () => { aide = false; rendre(); }));
      return;
    }
    if (erreur) body.appendChild(el("div", "hb-err", erreur));
    if (!d) { body.appendChild(el("div", "hb-note", "Lecture…")); return; }
    const l = el("div", "si-ligne");
    l.appendChild(el("div", "si-lib", "Source simulée"));
    const s = el("div", "q-segs si-segs");
    const seg = (on) => { const b = bouton("q-seg" + (d.actif === on ? " sel " + (on ? "on" : "off") : ""), on ? "ON" : "OFF", () => { if (d.actif !== on) envoyer("/api/simulateur", { actif: on }); }); b.setAttribute("aria-pressed", d.actif === on ? "true" : "false"); return b; };
    s.appendChild(seg(false)); s.appendChild(seg(true));
    if (!d.lisible) s.querySelectorAll("button").forEach((b) => { b.disabled = true; });
    l.appendChild(s);
    body.appendChild(l);
    if (!d.lisible) body.appendChild(el("div", "hb-err", "donnees/simulateur.json illisible : source désactivée, réglage non modifiable (voir la sauvegarde)."));
    if (!d.actif) { body.appendChild(el("p", "hb-p si-note", "Désactivée : aucun équipement simulé. « ON » ajoute une lampe, une prise, des capteurs de porte, de mouvement et de fuite et un thermomètre, marqués « Simulé », à côté des vrais appareils. Ils se rangent dans les pièces et suivent Tout OFF.")); return; }
    body.appendChild(el("div", "hb-sec", "Équipements simulés"));
    const g = el("div", "si-grille");
    for (const e of d.equipements || []) g.appendChild(carte(e));
    body.appendChild(g);
  }
  const m = $("simuBtn"); if (m) m.onclick = ouvrir;
  APP.simulateur = { ouvrir: ouvrir };
})();
// FIN
