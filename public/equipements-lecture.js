// @zone equipements-vue | Lecture des équipements (APP.cartes, premier des fichiers de cartes) : textes des valeurs, qualité de l'air (seuils, mesure la moins bonne), famille et catégorie d'un équipement, état du logiciel. Fonctions pures, sans document
(function () {

  // ---------- textes ----------
  const nb = (v, d) => { const p = Math.pow(10, d === undefined ? 1 : d); return String(Math.round(v * p) / p).replace(".", ","); };
  // Nombre avec séparateur des milliers (espace fine insécable) : « 1 120 »
  const mille = (v, d) => { const s = nb(v, d), i = s.indexOf(","), e = i < 0 ? s : s.slice(0, i); return e.replace(/\B(?=(\d{3})+(?!\d))/g, " ") + (i < 0 ? "" : s.slice(i)); };
  const unite = (u) => (!u ? "" : u === "%" ? " %" : " " + u);
  const ALERTES = { fuite: ["Aucune fuite", "Fuite détectée"], fumee: ["Aucune fumée", "Fumée détectée"], monoxyde: ["Aucun CO", "CO détecté"], gaz: ["Aucun gaz", "Gaz détecté"] };
  // V2.2 ha-ouvrants : états lus (verrou, alarme, ouvrant), distincts des commandes proposées (options : Verrouiller, Désarmer, Ouvrir…)
  const ETATS = {
    verrou: { locked: "Verrouillée", unlocked: "Déverrouillée", locking: "Verrouillage…", unlocking: "Déverrouillage…", jammed: "Bloquée", open: "Ouverte", opening: "Ouverture…" },
    alarme: { disarmed: "Désarmée", armed_home: "Armée (présence)", armed_away: "Armée (absence)", armed_night: "Armée (nuit)", armed_vacation: "Armée (vacances)",
      armed_custom_bypass: "Armée (personnalisé)", pending: "En attente", arming: "Armement…", disarming: "Désarmement…", triggered: "Déclenchée" },
    ouverture: { open: "Ouverte", closed: "Fermée", opening: "Ouverture…", closing: "Fermeture…", stopped: "Arrêtée", up: "Monte", down: "Descend" },
    // V2.2 ha-media-robots : aspirateur, tondeuse ; lecteur
    robot: { cleaning: "Nettoie", mowing: "Tond", docked: "À la base", idle: "Arrêté", paused: "En pause", returning: "Retour à la base", error: "Erreur" },
    lecture: { playing: "Lecture", paused: "En pause", idle: "Inactif", buffering: "Chargement…", on: "ON", off: "OFF", standby: "Veille" },
  };
  function option(c, k) { const o = ((c && c.options) || []).filter((x) => x.code === k)[0]; return o ? o.libelle : String(k); }
  // ---------- qualité de l'air (cartes, section 3) ----------
  // Seuils : bon jusqu'au premier (compris), moyen jusqu'au second (compris), mauvais au-delà
  const SEUILS = { pm25: [35, 85], cov: [150, 250], co2: [1000, 1600] };
  const RANG_QUALITE = { bon: 0, moyen: 1, mauvais: 2 };
  function qualite(cap, v) {
    const s = SEUILS[cap];
    if (!s || typeof v !== "number" || !isFinite(v)) return null;
    return v <= s[0] ? "bon" : v <= s[1] ? "moyen" : "mauvais";
  }
  // Mesure la moins bonne parmi les capacités (un seul mot par équipement) : {mot, cap, valeur, c} ; à égalité, la première dans l'ordre pm25, cov, co2 ; aucune mesure : null
  function pire(capacites) {
    let r = null;
    ["pm25", "cov", "co2"].forEach((k) => {
      (capacites || []).filter((c) => c && c.cap === k).forEach((c) => {
        const q = qualite(k, c.valeur);
        if (q && (!r || RANG_QUALITE[q] > RANG_QUALITE[r.mot])) r = { mot: q, cap: k, valeur: c.valeur, c: c };
      });
    });
    return r;
  }
  const MOT = { bon: "Bon", moyen: "Moyen", mauvais: "Mauvais" };
  // Valeur lisible d'une capacité (type venu du serveur : référentiel ou nature d'une enveloppe)
  function texte(c) {
    if (!c) return "—";
    const v = c.valeur;
    if (v === null || v === undefined) return "—";
    if (typeof v === "boolean") {
      if (ALERTES[c.cap]) return ALERTES[c.cap][v ? 1 : 0];
      if (c.cap === "ouvert") return v ? "Ouverte" : "Fermée";
      if (c.cap === "presence") return v ? "Détecté" : "Non détecté"; // étape historique-presence : mêmes mots que l'historique
      if (c.cap === "probleme") return v ? "Oui" : "Non";
      return v ? "ON" : "OFF";
    }
    if (typeof v === "number") return c.cap === "cov" ? mille(v, 0) + " (" + qualite("cov", v) + ")" : mille(v, Math.abs(v) >= 100 ? 0 : 1) + unite(c.unite);
    if (c.type === "choix") return ETATS[c.cap] && ETATS[c.cap][v] ? ETATS[c.cap][v] : option(c, v);
    if (c.type === "plage" && typeof v === "object") return nb(v.bas) + " – " + nb(v.haut) + unite(c.unite);
    if (c.type === "couleur" && typeof v === "object") return "teinte " + Math.round(v.hue || 0) + "°";
    if (typeof v === "string" && c.options) return option(c, v); // étape finitions : dernier appui d'un bouton : libellé de son code
    return typeof v === "object" ? "—" : c.cap === "texte" ? String(v) : dateLisible(String(v));
  }
  // Étape finitions : date, heure ou date et heure ISO en français (« 20/12/2026 », « 07:00 », « 20/11/2026 à 10:00 ») ; tout autre texte tel quel
  function dateLisible(s) {
    const j = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s), h = /^(\d{2}:\d{2}):\d{2}$/.exec(s);
    if (j) return j[3] + "/" + j[2] + "/" + j[1];
    if (h) return h[1];
    return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?$/.test(s) && !isNaN(new Date(s).getTime()) ? date(s) + " à " + heure(s) : s;
  }
  const deux = (n) => ("0" + n).slice(-2);
  const date = (iso, court) => { const d = new Date(iso || ""); if (isNaN(d.getTime())) return "–"; const j = deux(d.getDate()) + "/" + deux(d.getMonth() + 1); return court ? j : j + "/" + d.getFullYear(); };
  const heure = (iso) => { const d = new Date(iso || ""); return isNaN(d.getTime()) ? "–" : deux(d.getHours()) + ":" + deux(d.getMinutes()); };
  const pluriel = (n, s) => n + " " + s + (n > 1 ? "s" : "");
  // « depuis… » (heure retenue par le serveur, étape evenements) : moins d'une minute « à l'instant », moins d'une heure « depuis N min », même jour « depuis 08:15 », sinon « depuis le JJ/MM »
  function depuis(iso, maintenant) {
    const d = new Date(iso || ""), n = typeof maintenant === "number" ? maintenant : Date.now();
    if (!iso || isNaN(d.getTime())) return "";
    const m = Math.floor((n - d.getTime()) / 60000);
    if (m < 1) return "à l'instant";
    if (m < 60) return "depuis " + m + " min";
    return new Date(n).toDateString() === d.toDateString() ? "depuis " + heure(iso) : "depuis le " + date(iso, true);
  }
  // V2.2 ha-depuis : dernier appui, dernière activation, dernier lancement (bouton, scène, script) : « 08:15 » le même jour, sinon « 24/11 à 08:15 » ; illisible : ""
  function quand(iso, maintenant) {
    const d = new Date(iso || ""), n = typeof maintenant === "number" ? maintenant : Date.now();
    if (!iso || isNaN(d.getTime())) return "";
    return new Date(n).toDateString() === d.toDateString() ? heure(iso) : date(iso, true) + " à " + heure(iso);
  }
  // Commandes sans valeur dont le hub donne l'heure (depuis : null, jamais ; absent, inconnue)
  const LANCEMENTS = ["scene", "action", "identifier"];
  // Libellé d'une heure d'action (bouton, scène, script) ; null : capacité sans heure à montrer
  const dernier = (c) => (!c || !c.depuis || !quand(c.depuis) ? null : c.cap === "scene" ? "Dernière activation" : c.script ? "Dernier lancement" : c.cap === "action" || c.cap === "identifier" ? "Dernier appui" : null);
  // Dernier passage (mouvement) : « vu à 08:15 », ou « vu le JJ/MM à 08:15 » un autre jour
  function vu(iso, maintenant) {
    const d = new Date(iso || ""), n = typeof maintenant === "number" ? maintenant : Date.now();
    if (!iso || isNaN(d.getTime())) return "";
    return new Date(n).toDateString() === d.toDateString() ? "vu à " + heure(iso) : "vu le " + date(iso, true) + " à " + heure(iso);
  }
  // ---------- lecture des capacités ----------
  const caps = (eq) => (eq && eq.capacites) || [];
  const de = (eq, k) => caps(eq).filter((c) => c.cap === k)[0] || null;
  const num = (c) => (c && typeof c.valeur === "number" ? c.valeur : null);
  // Famille d'un équipement : d'après ses capacités (règle « Vue Équipements ») ; hub : famille posée par l'adaptateur pour l'équipement de son hub
  // (V2.3 étape categories-vue : déplacée de equipements.js, fonction pure ; essais unitaires)
  function famille(eq) {
    if (eq.absent) return "absent";
    if (eq.famille === "hub") return "hub";
    const o = de(eq, "onoff");
    if (o && o.role === "eclairage") return "lampe";
    if (o && o.role === "prise") return "prise";
    // V2.2 ha-climat : chauffage (consigne de température, ou ON / OFF de rôle chauffage, absorbé ou non par le mode), avant purificateur et air
    if (de(eq, "consigne_temperature") || de(eq, "consigne_plage") || (o && o.role === "chauffage") || caps(eq).some((c) => (c.absorbees || []).some((x) => x.cap === "onoff" && x.role === "chauffage"))) return "chauffage";
    // Mode de commande : capacité propre aux boutons de commande (21/11 : un bouton genericSwitch réel déclare aussi isOpen par bouton, sans sens pour lui : jamais « Fermée »)
    // V2.2 ha-localisation : personne, traceur (zone)
    if (de(eq, "localisation")) return "presence";
    // V2.2 ha-ouvrants : serrure, centrale d'alarme, sirène, vanne (ouverture marquée vanne), avant le store
    if (de(eq, "verrou")) return "serrure";
    if (de(eq, "alarme")) return "centrale";
    if (de(eq, "sirene")) return "sirene";
    if ((de(eq, "ouverture") || {}).vanne || (de(eq, "position") || {}).vanne) return "vanne";
    // V2.2 ha-media-robots : aspirateur, tondeuse (avant purificateur : un aspirateur déclare aussi une vitesse prédéfinie)
    if (de(eq, "robot")) return "robot";
    if (de(eq, "mode_commande")) return "telecommande";
    if (de(eq, "position") || de(eq, "ouverture")) return "store";
    if (de(eq, "lecture")) return "enceinte";
    if (de(eq, "vitesse_predefinie")) return "purificateur";
    if (Object.keys(ALERTES).some((k) => de(eq, k))) return "alarme";
    if (de(eq, "ouvert")) return "ouverture";
    if (de(eq, "presence")) return "mouvement";
    if (["temperature", "humidite", "pm25", "co2", "cov"].some((k) => de(eq, k))) return "air";
    // Télécommande (corrigé le 21/11, une vraie télécommande tombait en repli) : batterie, aucune mesure, et rien d'écrivable hors identifier, mode de commande et groupe commandé
    // (les états lus seulement, ON / niveau / volume reçus des appareils commandés, ne comptent pas)
    if (de(eq, "batterie") && !caps(eq).some((c) => c.groupe === "mesures") && caps(eq).every((c) => !c.ecriture || ["identifier", "identifier_arret", "mode_commande", "groupe_onoff", "groupe_luminosite", "groupe_temperature", "lier"].indexOf(c.cap) >= 0)) return "telecommande";
    return "repli";
  }
  // Catégories (V2.3 étape categories-vue, décision du 30/11) : regroupement des familles, dans l'ordre d'affichage ; famille inconnue : « Autres » ; absent : aucune catégorie
  const CATEGORIES = [
    { cle: "eclairage", libelle: "Éclairage", familles: ["lampe"] },
    { cle: "prises", libelle: "Prises", familles: ["prise"] },
    { cle: "ouvrants", libelle: "Ouvrants", familles: ["store", "ouverture", "serrure", "vanne"] },
    { cle: "climat", libelle: "Climat", familles: ["chauffage", "air", "purificateur"] },
    { cle: "securite", libelle: "Sécurité", familles: ["alarme", "centrale", "sirene", "mouvement", "presence"] },
    { cle: "multimedia", libelle: "Multimédia", familles: ["enceinte"] },
    { cle: "robots", libelle: "Robots", familles: ["robot"] },
    { cle: "autres", libelle: "Autres", familles: ["telecommande", "hub", "repli"] },
  ];
  // Catégories personnalisées (V2.5 étape categories-perso) : categories_perso de GET /api/equipements ([{id, nom}], posées par equipements.js : poserPerso), après les intégrées ;
  // toutes() : intégrées puis personnalisées (filtres, « Tous », accueil, menu) ; libelleCategorie(cle) : nom affiché
  const PERSO_RE = /^perso-[0-9a-f]{8}$/;
  let PERSO = [];
  function poserPerso(l) {
    if (Array.isArray(l)) PERSO = l.filter((x) => x && PERSO_RE.test(x.id) && typeof x.nom === "string" && x.nom).map((x) => ({ cle: x.id, libelle: x.nom, familles: [], perso: true }));
  }
  const perso = () => PERSO.slice();
  const toutes = () => CATEGORIES.concat(PERSO);
  const libelleCategorie = (k) => (toutes().filter((x) => x.cle === k)[0] || {}).libelle || k;
  // Catégorie déduite des capacités (automatique) ; categorie(eq) : celle choisie (champ categorie de GET /api/equipements, V2.4 étape categories-choix), sinon l'automatique
  function categorieAuto(eq) {
    if (!eq || eq.absent) return null;
    const f = famille(eq);
    return (CATEGORIES.filter((k) => k.familles.indexOf(f) >= 0)[0] || CATEGORIES[CATEGORIES.length - 1]).cle;
  }
  function categorie(eq) {
    if (!eq || eq.absent) return null;
    return typeof eq.categorie === "string" && toutes().some((k) => k.cle === eq.categorie) ? eq.categorie : categorieAuto(eq);
  }
  // « Tous les appareils » (étape joignables-ordre, demande du 28/12) : joignables, puis injoignables, puis absents du hub ; chaque groupe par ordre alphabétique (français, sans casse ni accent)
  function trierTous(liste) {
    const rang = (e) => (e.absent ? 2 : e.joignable === false ? 1 : 0);
    return liste.slice().sort((a, b) => rang(a) - rang(b) || String(a.nom).localeCompare(String(b.nom), "fr", { sensitivity: "base" }) || String(a.id).localeCompare(String(b.id)));
  }
  // Nombre d'équipements présents par catégorie : [{cle, libelle, nombre}], catégories vides retirées, ordre de toutes() (intégrées puis personnalisées)
  function categories(liste) {
    const n = {}, nv = {};
    (liste || []).forEach((e) => { const k = categorie(e); if (k) { n[k] = (n[k] || 0) + 1; if (e.nouveau) nv[k] = (nv[k] || 0) + 1; } });
    return toutes().filter((k) => n[k.cle]).map((k) => ({ cle: k.cle, libelle: k.libelle, nombre: n[k.cle], nouveaux: nv[k.cle] || 0 })); // nouveaux : étape tuiles-regles (bulle jaune)
  }
  // Température mesurée d'un chauffage (étape radiateur-mesure) : première valeur connue, d'abord celle rattachée à la consigne ou à la plage (même élément), sinon celle d'un autre élément de l'appareil
  // (thermomètre à part : le thermostat peut déclarer sa mesure sans la donner) ; disponible d'abord ; aucune valeur : null. Même source pour l'accueil, la tuile et la fiche
  function mesureChauffage(eq) {
    const ks = [de(eq, "consigne_temperature"), de(eq, "consigne_plage")].filter(Boolean);
    const l = [].concat(...ks.map((k) => (k.absorbees || []).map((x) => Object.assign({ unite: k.unite }, x))), caps(eq)).filter((c) => c.cap === "temperature" && typeof c.valeur === "number" && isFinite(c.valeur));
    return l.filter((c) => c.disponible !== false)[0] || l[0] || null;
  }
  // Température de la pièce à montrer dans la fiche d'un chauffage sans mesure propre (celle de la carte de l'accueil), sinon null ; jamais un chauffe-eau (consigne au-delà de 40 °C)
  function pieceChauffage(eq) {
    const k = de(eq, "consigne_temperature") || de(eq, "consigne_plage");
    if (!eq.piece || eq.brouillon || famille(eq) !== "chauffage" || (k && k.max > 40) || mesureChauffage(eq)) return null;
    return temperaturePiece((APP.equipements && APP.equipements.liste()) || [], eq.piece.id);
  }
  // Température d'une pièce (étape accueil-etat, carte de l'accueil) : médiane des capteurs d'air de la pièce ; sans capteur, température mesurée par ses chauffages (consigne au plus 40 °C : jamais un
  // chauffe-eau) ; appareils joignables, même unité que le premier ; rien : null. {texte: « 21,3 », titre}
  function temperaturePiece(liste, piece) {
    const la = (liste || []).filter((e) => !e.absent && e.joignable !== false && e.piece && e.piece.id === piece);
    const lue = (c) => (c && c.cap === "temperature" && c.disponible !== false && typeof c.valeur === "number" && isFinite(c.valeur) && /^°/.test(c.unite || "") ? [c] : []);
    let l = [];
    la.filter((e) => ["air", "purificateur"].indexOf(famille(e)) >= 0).forEach((e) => { l = l.concat(lue(de(e, "temperature"))); });
    if (!l.length) la.filter((e) => famille(e) === "chauffage").forEach((e) => {
      const k = de(e, "consigne_temperature") || de(e, "consigne_plage");
      if (k && k.max > 40) return;
      l = l.concat(lue(mesureChauffage(e)));
    });
    const v = l.filter((c) => c.unite === l[0].unite).map((c) => c.valeur).sort((a, b) => a - b), n = v.length;
    if (!n) return null;
    const t = nb((v[(n - 1) >> 1] + v[n >> 1]) / 2);
    return { texte: t, unite: l[0].unite, titre: "Température : " + t + " " + l[0].unite + (n > 1 ? " (" + n + " capteurs)" : "") };
  }
  // Raison « air mauvais » (notification) : la mesure qui le fixe
  function raisonAir(eq) { const p = pire(caps(eq)); return p && p.mot === "mauvais" ? "Air mauvais : " + p.c.libelle + " " + texte(p.c) : null; }
  // Hub : état du logiciel (À jour, Mise à jour disponible, Installation N %) d'après logiciel (etat, etape, progression ; HA : maj, derniere)
  function logiciel(eq) {
    const l = de(eq, "logiciel");
    if (!l) return null;
    const p = typeof l.progression === "number" ? l.progression : null;
    if (typeof l.etape === "string" && /InProgress$/.test(l.etape) && l.etape !== "checkInProgress") return { etat: "installation", progression: p, l: l };
    if (l.etat === "updateAvailable" || l.maj === true) return { etat: "maj", l: l };
    return { etat: "ajour", l: l };
  }

  APP.cartes = {
    ALERTES, famille, CATEGORIES, categorie, categorieAuto, categories, trierTous, poserPerso, perso, toutes, libelleCategorie, temperaturePiece, mesureChauffage, pieceChauffage, SEUILS, MOT, nb, mille, unite, option, texte, date,
    heure, pluriel, depuis, vu, quand, dernier, LANCEMENTS, caps, de, num, qualite, pire, raisonAir, logiciel, ETATS,
    // employés par les autres fichiers de cartes
    deux,
  };
})();
// FIN
