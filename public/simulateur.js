// @zone source-simulee | Fenêtre « Simulateur » (V2.3, préfixe si-, cadre hb- de hubs.css, simulateur.css) : un réglage OFF / ON par hub simulé (étape simu-dirigera : hub DIRIGERA simulé ; simu-ha :
// Home Assistant simulé ; désactivés par défaut) et le panneau de ses appareils (état et actions rendus par le serveur : bouton physique, capteurs, appui de télécommande, pile, joignable / hors ligne). GET /api/simulateur (relu
// toutes les 3 s, fenêtre ouverte), POST /api/simulateur {source, actif}, POST /api/simulateur/action {source, id, action}. Ouverte par #simuBtn du menu « ⋯ » et la ligne « Simulateur » de l'écran Plus (tel.js). APP.simulateur {ouvrir}.
(function () {
  "use strict";
  const el = APP.el, $ = APP.$;
  const AIDE = [
    ["À quoi sert le simulateur ?", "Il ajoute au vrai serveur des hubs simulés, avec leurs équipements marqués « Simulé », affichés à côté des vrais appareils (vues Lumières et Équipements, sur cet appareil comme sur les appareils autorisés et dans l'application Android). Ils servent à essayer l'application sans toucher à la maison."],
    ["Hub DIRIGERA simulé", "Le hub lui-même et un appareil de chaque type qu'on peut connecter à un hub DIRIGERA : lampes (couleur, blanc, simple), prises (dont une à mesure), store, purificateur, enceinte, capteurs (air, porte, mouvement avec luminosité, présence, fuite), télécommandes (lampes, bouton à deux modes, raccourci, son, store) et répéteur. Ils sont décrits et commandés par le même code que le vrai hub : ce qui marche ici marche avec le vrai."],
    ["Home Assistant simulé", "Home Assistant lui-même et une entité de chaque domaine que l'application sait lire : lumières (couleur, blanc, variateur, simple), prise, climats (radiateur avec ses capteurs, climatiseur), chauffe-eau, déshumidificateur, ventilateur, volet, porte de garage, vanne, serrure (code 1357), alarme (code 2468), sirène, télé, télécommande, aspirateur, tondeuse, réglages (nombre, choix, texte, date, heure), boutons, scène, script, entrées, capteurs, détecteurs, qualité de l'air, événement, mise à jour, traceur et personne. Les commandes passent par le même code que pour un vrai Home Assistant et sont refusées comme lui le ferait (valeur hors bornes, code faux)."],
    ["Activer, désactiver", "Chaque hub simulé s'active à part. « ON » l'ajoute dans son état de départ (lampes OFF, portes fermées, aucune fuite). « OFF » le retire : la vue Équipements montre ses équipements « Absent » comme des appareils retirés du hub, puis les oublie après 30 jours ou par « Oublier ». Rien d'autre n'est effacé : leur pièce et un scénario qui cite une lampe simulée la retrouvent à la réactivation (désactivée, elle est signalée en échec)."],
    ["Pièces et Tout OFF", "Un équipement simulé se range dans une pièce comme un appareil indépendant (pastille de la pièce, fenêtre « Ranger ») : le rangement est gardé dans cet appareil (donnees/pieces.json), jamais envoyé au vrai hub. Le ON/OFF d'une pièce et Tout OFF commandent aussi les lampes et prises simulées. Chaque hub simulé actif apparaît dans la fenêtre « Hubs » comme un hub connecté, marqué « Simulé » ; sans vrai hub configuré, l'état en haut de l'écran est « Connecté ». Quand le vrai hub est injoignable, « Hors ligne » et son bandeau restent affichés, mais les appareils simulés restent visibles et commandables ; Tout OFF les passe OFF et signale le vrai hub en échec. Aucun réseau : tout reste dans le serveur."],
    ["Le panneau", "Chaque carte est un appareil du hub simulé. « Bouton physique » : bascule l'appareil comme un appui sur lui, sans passer par l'application (l'application le voit à sa lecture suivante). « Appui » d'une télécommande : commande ses appareils liés. Porte, mouvement, présence, fuite, air : changent la mesure (une fuite déclenche le bandeau d'alarme ; un mouvement allume sa lampe liée). « Pile faible » : batterie à 15 % (notification). « Hors ligne » : l'appareil devient injoignable ; sur la carte du hub, tout le hub simulé (panne « Simulé » : les appareils simulés disparaissent des vues jusqu'au retour « En ligne », sans être marqués « Absent »). Hub : « Annoncer une mise à jour » ; l'installation se lance depuis la vue Équipements et dure 20 s. Le store avance de 10 % par seconde."],
    ["Redémarrage du serveur", "Le choix ON / OFF de chaque hub simulé est gardé (donnees/simulateur.json). L'état de ses appareils repart de l'état de départ."]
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
      body.appendChild(bouton("b-small hb-retour", "← Retour", () => { aide = false; rendre(); })); // étape retour-fenetres : retour en haut, comme les autres fenêtres
      for (const r of AIDE) { body.appendChild(el("div", "hb-sec", r[0])); body.appendChild(el("p", "hb-p", APP.lieu ? APP.lieu(r[1]) : r[1])); }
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
