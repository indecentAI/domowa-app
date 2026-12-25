// @zone equipements-vue | Affichage immédiat des commandes d'équipement (V3.0 révision 2 étape affichage-immediat, demande du 23/12 ; règle « Affichage immédiat » de .claude/rules/equipements.md) : la valeur
// demandée est posée sur une copie de l'équipement dès l'appui, avant la réponse ; elle y reste jusqu'à ce qu'une lecture montre un changement, sinon l'état lu revient (échec, ou rien après
// CONFIRMER_MS). Mouvement, serrure, alarme : état de passage (« Ouverture… », « Verrouillage… »), jamais l'état final avant l'appareil. Chargé avant equipements-widgets.js (APP.cartes.ecrire).
(function () {
  // Attente de confirmation après une réponse où rien n'a changé (appareil lent) : relectures sans cache, puis abandon
  const RELIRE_MS = 2000, CONFIRMER_MS = 6000;
  // Code envoyé -> état de passage montré (codes de DIRIGERA, Home Assistant, Zigbee) ; code absent : aucun état deviné (Suivant, Localiser…)
  const PASSAGES = {
    verrou: { lock: "locking", locked: "locking", unlock: "unlocking", unlocked: "unlocking", open: "opening" },
    ouverture: { open: "opening", close: "closing", stop: "open", up: "up", down: "down", stopped: "stopped" },
    lecture: { play: "playing", pause: "paused", stop: "idle", playbackPlaying: "playbackPlaying", playbackPaused: "playbackPaused" },
    robot: { start: "cleaning", start_mowing: "mowing", pause: "paused", stop: "idle", return_to_base: "returning", dock: "returning" },
  };
  // Leur état ne dit pas toujours qu'une commande a été reçue (store déjà en butée) : abandon sans bandeau
  const SANS_AVIS = ["ouverture", "position", "robot"];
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

  // Commandes en attente par équipement : {lu (dernier état lu), l: [{element, cap, v, avant, envoi, limite}], t (relecture)}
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
    const x = { element: c.element, cap: c.cap, v, avant: empreinte(trouver(lu, c)), envoi: true, limite: 0, retour: !change, attend: !!attend };
    if (a) a.l = reste.concat(x); else attentes[eq.id] = { lu, l: [x], t: null };
    return { eq: affiche(eq.id), x };
  }
  // Commande gardée enfin envoyée : comparée à l'état lu depuis (la précédente a pu le changer)
  function partir(x, id) {
    const a = attentes[id];
    if (!x || !a) return;
    x.attend = false; x.avant = empreinte(trouver(a.lu, x)); x.retour = !prevoir(a.lu, x, x.v);
  }
  // Équipement lu -> équipement à afficher : commandes confirmées (état changé), disparues ou expirées retirées, les autres gardées à l'écran
  function adopter(e) {
    const a = e && attentes[e.id];
    if (!a) return e;
    a.lu = e;
    a.l.slice().forEach((x) => {
      if (x.attend) return;
      const c = trouver(e, x), change = !c || empreinte(c) !== x.avant, perdu = !x.envoi && Date.now() >= x.limite;
      if (!change && !perdu) return;
      retirer(e.id, x);
      if (!change && !x.retour && SANS_AVIS.indexOf(x.cap) < 0) APP.banner(e.nom + " : commande non confirmée par l'appareil.", "warn");
    });
    return attentes[e.id] ? affiche(e.id) : e;
  }
  // Réponse reçue, équipement relu par le serveur : confirmé, ou relu encore jusqu'à CONFIRMER_MS ; diffuser(eq, id) redessine
  function repondre(x, id, e, diffuser) {
    if (!x) return e;
    if (!e) { retirer(id, x); return e; }
    x.envoi = false; x.limite = x.retour ? 0 : Date.now() + CONFIRMER_MS;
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
    }, RELIRE_MS);
  }
  // Commande en échec -> équipement à afficher (dernier état lu)
  function echouer(x, id) { const a = attentes[id]; if (!x || !a) return null; retirer(id, x); return attentes[id] ? affiche(id) : a.lu; }

  APP.prevues = { prevoir, commencer, partir, adopter, repondre, echouer };
})();
// FIN
