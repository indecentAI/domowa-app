// @zone equipements-vue | Affichage immédiat des commandes d'équipement (règle « Affichage immédiat » de .claude/rules/equipements.md) : la valeur demandée est posée sur une copie de l'équipement dès l'appui, avant la
// réponse ; elle y reste jusqu'à ce que l'appareil la rende. Sinon (rien après LIMITE_MS, ou un autre état qui dure) : alerte et état lu. Mouvement, serrure, alarme : état de passage (« Ouverture… »,
// « Verrouillage… »), jamais l'état final avant l'appareil. Chargé avant equipements-widgets.js (APP.cartes.ecrire).
(function () {
  // Attente depuis l'envoi : relectures sans cache, puis abandon. Course d'un ouvrant, robot, moteur d'une serrure : plus longs que les autres ; un store qui bouge n'est jamais abandonné avant COURSE_MS.
  // Autre état rendu : abandon s'il dure STABLE_MS (un appareil peut passer par un état intermédiaire)
  const RELIRE_MS = 2000, LIMITE_MS = 10000, COURSE_MS = 120000, LIMITES = { ouverture: 45000, position: 45000, robot: 30000, verrou: 20000 }, STABLES = { ouverture: 10000, position: 10000 }, STABLE_MS = 3000;
  // Code envoyé -> état de passage montré (codes de DIRIGERA, Home Assistant, Zigbee) ; code absent : aucun état deviné (Suivant, Localiser…)
  const PASSAGES = {
    verrou: { lock: "locking", locked: "locking", unlock: "unlocking", unlocked: "unlocking", open: "opening" },
    ouverture: { open: "opening", close: "closing", stop: "open", up: "up", down: "down", stopped: "stopped" },
    lecture: { play: "playing", pause: "paused", stop: "idle", playbackPlaying: "playbackPlaying", playbackPaused: "playbackPaused" },
    robot: { start: "cleaning", start_mowing: "mowing", pause: "paused", stop: "idle", return_to_base: "returning", dock: "returning" },
  };
  // Code envoyé -> états rendus qui le confirment ; aussi un état de passage de l'appareil lui-même (EN_COURS)
  const PLAY = /playing|buffering/i, PAUSE = /paus|idle|standby|off/i;
  const ARRIVEES = {
    verrou: { lock: /^locked$/, locked: /^locked$/, unlock: /^(unlocked|open)$/, unlocked: /^(unlocked|open)$/, open: /^(open|unlocked)$/ },
    lecture: { play: PLAY, pause: PAUSE, stop: PAUSE, playbackPlaying: PLAY, playbackPaused: PAUSE },
    robot: { start: /^cleaning$/, start_mowing: /^mowing$/, pause: /^(paused|idle)$/, stop: /^(idle|paused|docked)$/, return_to_base: /^(returning|docked)$/, dock: /^(returning|docked)$/ },
  };
  const EN_COURS = { verrou: /^(locking|unlocking|opening)$/, ouverture: /^(opening|closing|up|down)$/ };
  const OUVRIR = /^(open|up)$/, FERMER = /^(close|down)$/;
  const passage = (cap, v) => (cap === "alarme" ? (v === "disarm" ? "disarming" : /^arm_/.test(v) ? "arming" : null) : (PASSAGES[cap] || {})[v] || null);
  const condition = (t) => { const m = /^(sunset|sunrise)([+-]\d+)?$/.exec(t); return m ? { time: m[1], offset: +(m[2] || 0) } : { time: t }; };
  const empreinte = (c) => (c ? JSON.stringify([c.valeur, c.cible, c.debut, c.fin, c.mesure]) : null);
  const trouver = (eq, x) => ((eq && eq.capacites) || []).filter((c) => c.element === x.element && c.cap === x.cap)[0] || null;

  // Équipement tel qu'il sera affiché (copie, jamais l'original), ou null si la commande n'a pas d'état à montrer (pure, essais unitaires)
  function prevoir(eq, x, v) {
    const c = trouver(eq, x);
    if (!c) return null;
    const n = Object.assign({}, c, { prevu: true }), autres = {};
    if (c.cap === "remise_energie") n.mesure = 0;
    else if (c.type === "aucune" || c.cap === "lier" || v === undefined || v === null) return null;
    else if (c.cap === "position") n.cible = v; // la position reste celle de l'appareil ; seule la position visée change
    else if (c.cap === "horaire") { const p = String(v).split("|"); n.valeur = v; n.debut = condition(p[0]); n.fin = condition(p[1] || ""); }
    else if (PASSAGES[c.cap] || c.cap === "alarme") {
      n.valeur = passage(c.cap, v);
      if (!n.valeur) return null;
      if (c.cap === "ouverture" && (v === "stop" || v === "stopped")) autres.position = (k) => (typeof k.cible === "number" ? { cible: k.valeur } : null);
    } else n.valeur = v;
    if (c.cap === "mode") autres.consigne_temperature = autres.consigne_plage = () => ({ en_off: v === "off" });
    if (empreinte(n) === empreinte(c)) return null;
    return Object.assign({}, eq, { capacites: eq.capacites.map((k) => (k === c ? n : k.element === c.element && autres[k.cap] ? Object.assign({}, k, autres[k.cap](k)) : k)) });
  }

  // État rendu face à la commande x {element, cap, v, avant, retour} : "ok" (l'état demandé), "cours" (l'appareil y va), "autre" (changé, mais autrement), "rien" (pas bougé) (pure, essais unitaires)
  function juger(eq, x) {
    const c = trouver(eq, x);
    if (!c) return "ok"; // capacité disparue : plus rien à comparer
    const bouge = empreinte(c) !== x.avant, v = c.valeur, sinon = bouge ? "autre" : "rien";
    if (x.cap === "position" || x.cap === "ouverture") {
      const p = trouver(eq, { element: x.element, cap: "position" }), o = trouver(eq, { element: x.element, cap: "ouverture" }), etat = o ? o.valeur : null, mouvement = EN_COURS.ouverture.test(etat);
      const ouvrir = OUVRIR.test(x.v), fermer = FERMER.test(x.v);
      if (x.cap === "ouverture" && !ouvrir && !fermer) return mouvement ? "cours" : "ok"; // Stop
      const cible = x.cap === "position" ? x.v : ouvrir === !!c.vanne ? 100 : 0; // 0 % = store remonté ; vanne : 100 % = ouverte
      if (p && typeof p.valeur === "number") { if (Math.abs(p.valeur - cible) <= 3) return "ok"; } else if (x.cap === "ouverture" && etat === (ouvrir ? "open" : "closed")) return "ok";
      return mouvement ? "cours" : sinon;
    }
    if (x.cap === "alarme") return (x.v === "disarm" ? /^disarm/ : /^(arming|pending|armed_)/).test(v) ? "ok" : sinon; // délai de sortie : l'appareil l'affiche lui-même
    if (ARRIVEES[x.cap]) { const a = ARRIVEES[x.cap][x.v]; return !a || a.test(v) ? "ok" : EN_COURS[x.cap] && EN_COURS[x.cap].test(v) ? "cours" : sinon; }
    if (x.retour && !bouge) return "ok";
    if (c.type === "booleen" || c.type === "choix") return v === x.v ? "ok" : sinon;
    if (c.type === "nombre" && typeof x.v === "number" && typeof v === "number") // arrondi au pas de l'appareil admis
      return v === x.v || (bouge && Math.abs(v - x.v) <= Math.max(c.pas || 0, c.unite === "%" ? 4 : c.unite === "K" ? 100 : 0)) ? "ok" : sinon;
    return bouge ? "ok" : "rien"; // texte, couleur, plage, date, horaire : l'appareil les rend souvent sous une autre écriture
  }

  // Commandes en attente par équipement : {lu (dernier état lu), l: [{element, cap, v, avant, envoi, depuis, vu, vuA}], t (relecture)}
  const attentes = {};
  function affiche(id) { const a = attentes[id]; return a.l.reduce((e, x) => prevoir(e, x, x.v) || e, a.lu); }
  function retirer(id, x) { const a = attentes[id]; if (!a) return; a.l = a.l.filter((y) => y !== x); if (!a.l.length) { clearTimeout(a.t); delete attentes[id]; } }
  // À l'appui -> {eq (à afficher), x} ou null (rien à prévoir) ; attend : commande gardée jusqu'à la réponse de la précédente, partir() quand elle est envoyée
  function commencer(eq, c, v, attend) {
    const a = attentes[eq.id], lu = a ? a.lu : eq, change = !!prevoir(lu, c, v);
    // Remplace une commande encore à l'écran : même capacité, ou l'autre commande d'un store (« Stop » après « Aller à N % »)
    const store = (k) => k === "position" || k === "ouverture";
    const reste = a ? a.l.filter((y) => y.element !== c.element || !(y.cap === c.cap || (store(y.cap) && store(c.cap)))) : [];
    if (!change && (!a || reste.length === a.l.length)) return null;
    // retour : revient à l'état déjà lu (OFF juste après un ON non confirmé) : aucun changement à attendre
    const x = { element: c.element, cap: c.cap, v, avant: empreinte(trouver(lu, c)), envoi: true, depuis: Date.now(), retour: !change, attend: !!attend };
    if (a) a.l = reste.concat(x); else attentes[eq.id] = { lu, l: [x], t: null };
    return { eq: affiche(eq.id), x };
  }
  // Commande gardée enfin envoyée : comparée à l'état lu depuis (la précédente a pu le changer)
  function partir(x, id) {
    const a = attentes[id];
    if (!x || !a) return;
    x.attend = false; x.depuis = Date.now(); x.avant = empreinte(trouver(a.lu, x)); x.retour = !prevoir(a.lu, x, x.v);
  }
  // Équipement lu -> équipement à afficher : commandes confirmées ou abandonnées retirées, les autres gardées à l'écran
  function adopter(e) {
    const a = e && attentes[e.id], t = Date.now();
    if (!a) return e;
    a.lu = e;
    a.l.slice().forEach((x) => {
      if (x.envoi || x.attend) return; // avant la réponse, une lecture peut dater d'avant la commande
      const j = juger(e, x), c = trouver(e, x), n = empreinte(c), age = t - x.depuis;
      if (n !== x.vu) { x.vu = n; x.vuA = t; }
      if (j === "ok") { retirer(e.id, x); return; }
      if (e.joignable !== false && (j === "cours" ? age < COURSE_MS : age < (LIMITES[x.cap] || LIMITE_MS) && (j === "rien" || t - x.vuA < (STABLES[x.cap] || STABLE_MS)))) return;
      retirer(e.id, x);
      if (j === "cours") return;
      const p = x.cap === "ouverture" ? trouver(e, { element: x.element, cap: "position" }) : null, C = APP.cartes, valeur = C && C.texte && c.type !== "aucune" ? C.texte(p && typeof p.valeur === "number" ? p : c) : "";
      if (APP.echec) APP.echec([e.id]); // étape commandes-tuile : « Non appliqué » sur la tuile
      APP.banner(e.nom + " : commande non appliquée" + (e.joignable === false ? " (injoignable)." : valeur && valeur !== "—" ? " (" + (j === "rien" ? "toujours " : "état rendu : ") + valeur + ")." : "."), "warn");
    });
    return attentes[e.id] ? affiche(e.id) : e;
  }
  // Réponse reçue, équipement relu par le serveur : confirmé, ou relu encore jusqu'à la limite ; diffuser(eq, id) redessine
  function repondre(x, id, e, diffuser) {
    if (!x) return e;
    if (!e) { retirer(id, x); return e; }
    x.envoi = false;
    const r = adopter(e);
    if (attentes[id] && attentes[id].l.some((y) => !y.envoi)) relire(id, diffuser);
    return r;
  }
  function relire(id, diffuser) {
    const a = attentes[id];
    clearTimeout(a.t);
    a.t = setTimeout(() => {
      APP.api("GET", "/api/equipements?frais=1", null, (err, d) => {
        if (attentes[id] !== a) return; // confirmée entre-temps par une autre lecture
        const lu = !err && d && Array.isArray(d.equipements) ? d.equipements.concat(d.systeme || []).filter((y) => y.id === id)[0] : null;
        const e = adopter(lu || a.lu);
        diffuser(e, id);
        if (attentes[id] === a && a.l.some((x) => !x.envoi)) relire(id, diffuser);
      });
    }, a.l.some((x) => Date.now() - x.depuis < LIMITE_MS) ? RELIRE_MS : 2 * RELIRE_MS);
  }
  // Commande en échec -> équipement à afficher (dernier état lu)
  function echouer(x, id) { const a = attentes[id]; if (!x || !a) return null; retirer(id, x); return attentes[id] ? affiche(id) : a.lu; }

  APP.prevues = { prevoir, juger, commencer, partir, adopter, repondre, echouer };
})();
// FIN
