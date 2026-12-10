// @zone equipements-vue | Vue Équipements (#viewEquip, préfixe eq-, V2.1 étape equipements-vue) : tuiles de taille fixe par famille (lampe, prise, store, capteurs, hub, télécommande, enceinte,
// purificateur, repli, absent ; famille déduite des capacités, jamais du modèle ni de la marque ; règle « Vue Équipements » de .claude/rules/equipements.md), action rapide directe (lampe, prise),
// notification (pastille rouge : mise à jour disponible, batterie sous 20 %, problème signalé, air mauvais, alarme), alarme (bordure rouge), enceinte qui joue (bordure ambre). Configuration
// (APP.composer(eq) ; panneau de droite, feuille sur téléphone) : lampe et prise = panneau des lumières (APP.reglages construit selon les capacités de l'équipement ; commandes par APP.applyLights,
// routes existantes de la vue Lumières) puis consommation et options, store = widget position (position visée locale, pas de 5 %, préréglages communs GET/POST /api/equipements/positions),
// autres familles : cartes de equipements-cartes.js (APP.cartes, même widget du hub que la fenêtre « Hubs ») ; repli : valeurs, « Mesures » en grille. Ligne d'informations : la batterie seulement.
// Étape ecriture-generique : autres commandes par APP.cartes.ecrire (POST /api/equipements/:id/capacite), équipement relu remplacé dans la liste ; non écrivable : inactif.
// Filtres Tous, par catégorie (V2.3 étape categories-vue : C.categorie, APP.equipements.ouvrirCategorie(cle)), Nouveaux, Absents ; Oublier (deux appuis), aide « ? ». GET /api/equipements toutes les 15 s, vue ouverte ; catégorie « Équipements », crochet APP.surVue (ordre 35).
(function () {
  const $ = APP.$, el = APP.el, VUE = "equip";
  let liste = [], pannes = [], existe = false, distant = APP.distant, vue = false, timer = null, rev = 0, filtre = "tous", selId = null, aide = false;
  let selOuvert = false, oubli = null, oubliT = null, R = null, enRetard = null;
  let positions = [0, 10, 50, 80, 100], positionsLues = false, supprimer = false, lpT = null, lpFait = false, geste = false;
  const vusEnvoyes = {}, cibles = {};
  const C = APP.cartes, ALERTES = C.ALERTES, nb = C.nb, texte = C.texte, option = C.option;
  const date = C.date, heure = C.heure;

  // ---------- lecture des capacités ----------
  const caps = C.caps, de = C.de, num = C.num;
  // Appareil du format client (/api/devices) qui porte le ON/OFF d'une lampe ou d'une prise : état frais après une commande
  const appareil = (eq) => { const o = de(eq, "onoff"); return o && APP.find ? APP.find(APP.devices || [], o.element) : null; };
  // Famille d'un équipement (d'après ses capacités) et sa catégorie : equipements-cartes.js (fonctions pures, étape categories-vue)
  const famille = C.famille, categorie = C.categorie;
  // Notification (règle générale) : mise à jour disponible, batterie sous 20 %, problème signalé par le hub, air mauvais ; raisons dites par la configuration (alarme : pastille aussi, raison à part)
  function raisons(eq) {
    if (eq.absent) return [];
    const r = [], l = de(eq, "logiciel"), b = num(de(eq, "batterie"));
    if (l && (l.etat === "updateAvailable" || l.maj === true)) r.push("Mise à jour disponible" + (typeof l.derniere === "string" && l.derniere ? " : " + l.derniere : ""));
    if (b !== null && b < 20) r.push("Batterie faible : " + nb(b, 0) + " %");
    caps(eq).filter((c) => c.cap === "probleme" && c.valeur === true).forEach((c) => r.push(c.libelle && c.libelle !== "Problème" ? c.libelle : "Problème signalé par le hub"));
    const a = C.raisonAir(eq);
    if (a) r.push(a);
    return r;
  }
  const alarme = (eq) => !eq.absent && caps(eq).some((c) => ALERTES[c.cap] && c.valeur === true);
  const joue = (eq) => { const c = de(eq, "lecture"); return !!(c && typeof c.valeur === "string" && /playing$/i.test(c.valeur)); };
  // Store : sens du mouvement (ouverture, activité, ou position visée déclarée différente de la position)
  function mouvement(eq) {
    const o = de(eq, "ouverture"), a = de(eq, "activite"), p = de(eq, "position"), v = [o && o.valeur, a && a.valeur].filter((x) => typeof x === "string").join(" ");
    if (/\b(up|opening)\b/.test(v)) return "monte";
    if (/\b(down|closing)\b/.test(v)) return "descend";
    if (p && typeof p.cible === "number" && typeof p.valeur === "number" && Math.abs(p.cible - p.valeur) >= 1) return p.cible < p.valeur ? "monte" : "descend";
    return null;
  }

  // ---------- icônes (traits, 22 px) ----------
  const S = (d) => '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + "</svg>";
  const ICONES = {
    lampe: S('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z"/>'),
    prise: S('<path d="M9 2v5M15 2v5M6 7h12v4a6 6 0 0 1-12 0zM12 17v5"/>'),
    store: S('<path d="M4 4h16M6 4v11h12V4M6 8h12M6 12h12M12 15v4"/><circle cx="12" cy="20" r="1"/>'),
    air: S('<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>'),
    ouverture: S('<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M4 21h16M14.5 12h.01"/>'),
    alarme: S('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'),
    mouvement: S('<circle cx="13" cy="4.5" r="1.8"/><path d="m9 21 2.5-6 2.5 2v4M7 12l3-4h4l2 3 2 1M10.5 8 9 14"/>'),
    hub: S('<rect x="5" y="5" width="14" height="14" rx="7"/><path d="M12 9v6M9 12h6"/>'),
    telecommande: S('<rect x="8" y="3" width="8" height="18" rx="3"/><path d="M12 7v3M12 14h.01M12 17h.01"/>'),
    enceinte: S('<rect x="6" y="3" width="12" height="18" rx="2.5"/><circle cx="12" cy="14" r="3.2"/><path d="M12 7h.01"/>'),
    presence: S('<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>'),
    chauffage: S('<path d="M5 5v14M19 5v14M9 7v10M12 7v10M15 7v10M5 9h14M5 15h14"/>'),
    purificateur: S('<rect x="6" y="3" width="12" height="18" rx="3"/><path d="M9 8h6M9 11h6M9 14h6"/>'),
    repli: S('<rect x="5" y="4" width="14" height="16" rx="3"/><path d="M9 9h6M9 13h6"/>'),
    // V2.2 ha-ouvrants
    serrure: S('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4M12 15v2"/>'),
    centrale: S('<path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6z"/><path d="M12 9v4M12 16h.01"/>'),
    sirene: S('<path d="M7 18v-6a5 5 0 0 1 10 0v6M5 18h14v3H5zM12 3v2M4.5 6.5 6 8M19.5 6.5 18 8"/>'),
    vanne: S('<path d="M4 15h16M4 19h16M12 15V9M8 6h8M12 6V4"/>'),
    robot: S('<circle cx="12" cy="13" r="8"/><circle cx="12" cy="13" r="3"/><path d="M8 7.5 6.5 5M16 7.5 17.5 5"/>'),
  };
  ICONES.absent = ICONES.repli;
  const POWER = S('<path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/>');
  const LECT = S('<path d="M8 5v14l11-7z"/>'), PAUSE = S('<path d="M8 5v14M16 5v14"/>');

  // ---------- commandes (lampe, prise : routes existantes de la vue Lumières) ----------
  // Après une commande : APP.devices est à jour (réponse de POST /api/lights/apply) ; la liste des équipements est relue sans cache une fois la commande finie
  function apres() { const t = setInterval(() => { if (APP.busy) return; clearInterval(t); if (vue) charger(true); }, 200); }
  function commander(ids, st, msg) { APP.applyLights(ids, st, msg); rendreGrille(); apres(); }
  function bascule(eq) {
    const d = appareil(eq);
    if (!d || d.reachable === false || APP.busy) return;
    commander([d.id], { on: d.isOn !== true }, d.isOn === true ? "OFF." : "ON.");
  }

  // ---------- tuile : trois lignes de taille fixe ----------
  function rond(cls, html, lib) { const b = el("button", "eq-rond" + (cls ? " " + cls : ""), ""); b.innerHTML = html; b.setAttribute("aria-label", lib); return b; }
  // Bouton d'une commande indisponible (lecture seule, injoignable) : état montré, inactif ; un appui ouvre la configuration
  // V2.3 étape pieces-vues-affichage : tuile construite hors de la vue (raccourcis d'une pièce, APP.equipements.tuile) : ouverture fournie par l'appelant, lue à la construction
  let ouvrirIci = null, neufOuvert = null;
  const ouvreur = () => ouvrirIci || ouvrir;
  function inactif(b, eq) { const f = ouvreur(); b.classList.add("eq-inactif"); b.setAttribute("aria-disabled", "true"); b.title = "Commande indisponible."; b.onclick = (e) => { if (e) e.stopPropagation(); f(eq); }; return b; }
  // Action rapide d'une capacité : envoi par APP.cartes.ecrire si elle est écrivable, sinon inactive
  // Commande non exposée par le hub : aucun bouton (un élément vide garde la place) ; exposée mais injoignable : inactive
  // V2.2 ha-ouvrants : valeur absente des options (sens non déclaré) : aucun bouton ; capacité sensible : confirm (le sens risqué passe par ouvrirSeul)
  function rapide(b, eq, c, valeur) { if (!C.expose(c) || valeur === null) return el("span", "eq-sansaction", ""); if (!C.peut(c)) return inactif(b, eq); b.onclick = (e) => { if (e) e.stopPropagation(); C.ecrire(eq, c, valeur, c.sensible ? { confirm: true } : undefined); }; return b; }
  // Batterie d'une tuile (étape tuiles-compactes, demande du 05/12) : petite pile remplie au niveau, chiffre discret à côté ; sous 20 % : orange (pastille de notification aussi)
  function pile(p, b) {
    if (b === null) return;
    const s = el("span", "eq-bat" + (b < 20 ? " faible" : "")), w = Math.round(Math.max(0, Math.min(100, b)) * 0.14);
    s.setAttribute("role", "img"); s.setAttribute("aria-label", (b < 20 ? "Batterie faible : " : "Batterie ") + nb(b, 0) + " %");
    s.innerHTML = '<svg viewBox="0 0 20 10" width="20" height="10" aria-hidden="true"><rect x=".5" y=".5" width="17" height="9" rx="2" fill="none" stroke="currentColor"/>'
      + '<rect x="18" y="3" width="1.5" height="4" rx=".5" fill="currentColor"/><rect x="2" y="2" width="' + w + '" height="6" rx="1" fill="currentColor"/></svg>';
    s.appendChild(el("span", "eq-batn", nb(b, 0) + " %"));
    p.appendChild(s);
  }
  // Tuile (étape tuiles-regles, demande du 05/12) : trois parties, hauteur selon le contenu (grille en maçonnerie, placer()) :
  // titre (icône et nom, jamais coupé : les colonnes suivent la plus large, placer()) ; actions sur leur propre ligne, centrées (aucune : pas de ligne,
  // tuile basse) ; pied : états et valeurs (« ON · 80 % », pile de batterie…), jamais coupés : retour à la ligne. « Nouveau » : bulle jaune .eq-nouv en haut à droite.
  function tuile(eq) {
    const f = famille(eq), hs = !eq.absent && eq.joignable === false, n = raisons(eq), al = alarme(eq), jo = joue(eq);
    const t = el("div", "eq-tuile eq-f-" + f + (eq.id === selId ? " sel" : "") + (eq.absent || hs ? " hs" : "") + (al ? " alarme" : "") + (jo ? " joue" : ""));
    t.setAttribute("data-id", eq.id); t.setAttribute("data-famille", f); t.setAttribute("data-categorie", categorie(eq) || "");
    // Appui ailleurs que sur l'action : ouvre la configuration (bouton couvrant la tuile, sous les actions)
    const o = el("button", "eq-ouvrir", ""), fo = ouvreur(); o.setAttribute("aria-label", eq.nom + " : configuration"); o.onclick = () => fo(eq);
    t.appendChild(o);
    const bulles = el("span", "eq-bulles", "");
    if (eq.nouveau) { const b = el("span", "eq-nouv", ""); b.setAttribute("role", "img"); b.setAttribute("aria-label", "Nouveau"); bulles.appendChild(b); }
    if (n.length || al) { const b = el("span", "eq-notif", ""); b.setAttribute("role", "img"); b.setAttribute("aria-label", "Notification : " + (al ? ["Alarme"] : []).concat(n).join(", ")); bulles.appendChild(b); }
    if (bulles.firstChild) t.appendChild(bulles);
    const l1 = el("div", "eq-l1"), ic = el("span", "eq-ic", "");
    const tn = el("span", "eq-tnom"); tn.appendChild(el("span", "eq-tnomt", eq.nom)); // texte dans sa propre boîte : défilement d'un titre coupé (placer())
    ic.innerHTML = dessin(eq, f); l1.appendChild(ic); l1.appendChild(tn);
    t.appendChild(l1);
    const act = el("div", "eq-act"), pied = el("div", "eq-prec");
    contenu(eq, f, hs, jo, act, pied, t);
    // « — » seul : rien à dire (sauf absent, injoignable)
    if (!eq.absent && !hs) [].forEach.call(pied.querySelectorAll(".eq-v2"), (v) => { if (v.textContent === "—") pied.removeChild(v); });
    if (eq.simule) pied.appendChild(el("span", "eq-puce eq-simu", "Simulé")); // V2.3 : source simulée
    if (act.firstChild) t.appendChild(act); else t.classList.add("eq-basse");
    t.appendChild(pied);
    return t;
  }
  // Actions (act) et pied (états) d'une tuile, par famille ; val : valeur principale (en tête du pied, couleur d'état) ; dit : précision
  // Bouton ⏻ et son état en toutes lettres à côté (demande du 05/12) : « ON » ou « OFF » ; le pied ne le répète pas
  function allume(act, b, on) {
    if (b.tagName !== "BUTTON") return false;
    act.appendChild(b); act.appendChild(el("span", "eq-etat" + (on ? " on" : ""), on ? "ON" : "OFF"));
    return true;
  }
  function contenu(eq, f, hs, jo, act, pied, t) {
    const val = (txt, cls) => { if (txt !== null && txt !== undefined && txt !== "") pied.appendChild(el("span", "eq-v2" + (cls ? " " + cls : ""), txt)); };
    const dit = (txt, cls) => { if (txt) pied.appendChild(el("span", cls || "", txt)); };
    if (eq.absent) { val("—"); dit("Absent depuis le " + date(eq.absent_depuis, true)); return; }
    if (hs) { val("—"); dit("Injoignable"); return; }
    if (f === "lampe" || f === "prise") {
      const d = appareil(eq), oc = de(eq, "onoff"), on = d ? d.isOn === true : oc && oc.valeur === true;
      const b = rond("eq-power" + (on ? " on" : ""), POWER, on ? "OFF" : "ON");
      if (d && d.reachable !== false) b.onclick = (e) => { e.stopPropagation(); bascule(eq); };
      else inactif(b, eq);
      allume(act, b, on);
      const lum = num(de(eq, "luminosite")), niveau = d && typeof d.level === "number" ? d.level : lum;
      if (on && f === "lampe" && niveau !== null && de(eq, "luminosite")) val(Math.round(niveau) + " %");
      if (f === "lampe" && on) {
        const k = de(eq, "temperature_couleur"), c = de(eq, "couleur");
        const mode = d && d.colorMode ? d.colorMode : k && num(k) !== null ? "temperature" : c ? "color" : null;
        const tein = (couleur, txt) => { const x = el("span", "eq-et"); pastille(x, couleur); x.appendChild(el("span", "", txt)); pied.appendChild(x); };
        if (mode === "color" && c) { const h = d && typeof d.hue === "number" ? d.hue : (c.valeur && c.valeur.hue) || 0, s = d && typeof d.sat === "number" ? d.sat : (c.valeur && c.valeur.sat) || 1; tein("hsl(" + Math.round(h) + "," + Math.round(s * 100) + "%,60%)", "Couleur"); }
        else if (mode === "temperature" && k) { const kv = d && typeof d.temp === "number" ? d.temp : num(k); if (kv !== null) tein(APP.colorOf ? APP.colorOf(true, "temperature", null, null, kv) : "#ffd9a8", Math.round(kv) + " K"); }
      }
      const pw = de(eq, "puissance");
      if (f === "prise" && on && pw && num(pw) !== null) dit(texte(pw));
      return;
    }
    if (f === "store") {
      const pos = num(de(eq, "position")), m = mouvement(eq), ov1 = de(eq, "ouverture");
      // ▲ ▼ directs (ouverture up / down) ; le sens en cours devient ■ (stopped)
      // V2.2 ha-ouvrants : code de l'option selon le hub (up / open, down / close, stopped / stop) ; ouvrant sensible (porte de garage, portail ; demande du 25/11) : un seul bouton,
      // ▼ (fermer, un appui) ou ■ pendant un mouvement ; l'ouverture passe par la configuration (deux appuis)
      const ov = de(eq, "ouverture"), sens = (x) => C.codeOuverture(ov, x), stopR = () => rapide(rond("eq-stop", "■", "Stop"), eq, ov, sens("stop"));
      const mettre = (b) => { if (b.tagName === "BUTTON") act.appendChild(b); };
      if (ov && ov.sensible) mettre(m ? stopR() : rapide(rond("", "▼", "Fermer"), eq, ov, sens("descend")));
      else {
        mettre(m === "monte" ? stopR() : rapide(rond("", "▲", "Monter"), eq, ov, sens("monte")));
        mettre(m === "descend" ? stopR() : rapide(rond("", "▼", "Descendre"), eq, ov, sens("descend")));
      }
      // V2.2 ha-ouvrants : sans position (porte de garage), l'état lu (Ouverte, Fermée…) ; position : barre sur toute la largeur du pied
      val(pos !== null ? nb(pos, 0) + " %" : ov1 && C.ETATS.ouverture[ov1.valeur] ? C.ETATS.ouverture[ov1.valeur] : "—");
      dit(m === "monte" ? "monte…" : m === "descend" ? "descend…" : "");
      if (pos !== null) { const barre = el("div", "eq-pbar"), r = el("i", ""); r.style.width = Math.max(0, Math.min(100, pos)) + "%"; barre.appendChild(r); pied.appendChild(barre); }
      pile(pied, num(de(eq, "batterie")));
      return;
    }
    if (f === "enceinte") {
      if (C.expose(de(eq, "lecture"))) { const b = C.lecturePause(eq, "eq-lect"); if (!C.peut(de(eq, "lecture"))) inactif(b, eq); act.appendChild(b); }
      // V2.2 ha-media-robots : lecteur OFF (Home Assistant) : « OFF »
      const on0 = de(eq, "onoff"), vol = de(eq, "volume");
      val(on0 && on0.valeur === false ? "OFF" : jo ? "Lecture" : "En pause", on0 && on0.valeur === false ? "eteint" : "");
      if (vol) {
        if (C.expose(vol)) {
          const r = document.createElement("input"); r.type = "range"; r.min = 0; r.max = 100; r.value = num(vol) || 0; r.className = "eq-rng";
          r.setAttribute("aria-label", "Volume");
          if (C.peut(vol)) { r.onchange = () => C.ecrire(eq, vol, +r.value); r.onclick = (e) => e.stopPropagation(); } else r.disabled = true;
          act.appendChild(r);
        }
        dit("Volume " + (num(vol) === null ? "—" : nb(num(vol), 0)) + " %");
      }
      return;
    }
    if (f === "purificateur") {
      const oc = de(eq, "onoff"), v = de(eq, "vitesse_predefinie"), on = oc ? oc.valeur === true : v && v.valeur && v.valeur !== "off";
      const rd = allume(act, rapide(rond("eq-power" + (on ? " on" : ""), POWER, on ? "OFF" : "ON"), eq, oc, !on), on);
      const n2 = de(eq, "niveau"), manuel = v && v.valeur === "on" && num(n2) !== null;
      if (!on && !rd) val("OFF", "eteint");
      else if (on) val(manuel ? "Vitesse " + nb(num(n2), 0) : v && v.valeur ? option(v, v.valeur) : "ON", on ? "" : "eteint");
      const pm = de(eq, "pm25"), filtre = caps(eq).some((x) => x.cap === "probleme" && x.valeur === true && /filtre/i.test(x.libelle || ""));
      if (filtre) dit("Filtre à changer", "orange");
      else if (pm && num(pm) !== null) { const x = el("span", "eq-et"), q = C.qualite("pm25", num(pm)); if (q) C.pastille(x, q); x.appendChild(el("span", "", "PM2,5 " + texte(pm))); pied.appendChild(x); }
      return;
    }
    if (f === "presence") {
      const z = de(eq, "localisation");
      val(z && z.valeur ? String(z.valeur) : "—", z && z.maison ? "vert" : "");
      pile(pied, num(de(eq, "batterie")));
      return;
    }
    if (f === "chauffage") {
      // ON / OFF sans option off dans les modes : rond ⏻ comme les lumières (un appui) ; sinon aucune action rapide (OFF en deux appuis dans la configuration)
      const h = C.chaud(eq);
      const rd = h.o ? allume(act, rapide(rond("eq-power" + (h.off ? "" : " on"), POWER, h.off ? "ON" : "OFF"), eq, h.o, h.off), !h.off) : false;
      if (!(h.off && rd)) val(h.off ? "OFF" : h.cs ? C.degres(h.cs) : C.plage(de(eq, "consigne_plage")), h.off ? "eteint" : "");
      // Halo rouge (chauffe) ou bleu (refroidit), intensité selon l'écart (V2.2 ha-thermostat)
      C.halo(t, h, true);
      const actif = h.chauffe || h.refroidit;
      if (actif) { const x = el("span", "eq-et"); C.pastille(x, h.chauffe ? "chauffe" : "froid"); x.appendChild(el("span", "", h.estime ? (h.chauffe ? "Mode chauffe" : "Mode clim") : h.chauffe ? "Chauffe" : "Refroidit")); pied.appendChild(x); }
      if (h.mesure && typeof h.mesure.valeur === "number") dit(C.degres(h.mesure) + " mesurés");
      return;
    }
    if (f === "hub") { const h = C.tuileHub(eq); val(h.v, h.cls || ""); dit(h.p); return; }
    if (f === "telecommande") { pile(pied, num(de(eq, "batterie"))); return; }
    if (f === "air") {
      const v = ["temperature", "humidite", "co2"].map((k) => de(eq, k)).filter((c) => c && num(c) !== null).slice(0, 2).map(texte);
      val(v.length ? v.join(" · ") : "—");
      // Pastille, mot de qualité et la mesure qui le fixe
      const q = C.pire(caps(eq));
      if (q) { const x = el("span", "eq-et"); C.pastille(x, q.mot); x.appendChild(el("span", "", C.MOT[q.mot] + " · " + q.c.libelle + " " + C.mille(q.valeur, 0))); pied.appendChild(x); }
      return;
    }
    // « depuis… » : heure retenue par le serveur à partir des événements du hub (étape evenements), sinon rien
    if (f === "ouverture") { const c = de(eq, "ouvert"); val(texte(c), c.valeur === true ? "orange" : ""); dit(C.depuis(c.depuis)); pile(pied, num(de(eq, "batterie"))); return; }
    if (f === "alarme") {
      const c = caps(eq).filter((x) => ALERTES[x.cap])[0];
      val(texte(c), c.valeur === true ? "rouge" : "");
      if (c.valeur === true) dit(C.depuis(c.depuis));
      pile(pied, num(de(eq, "batterie")));
      return;
    }
    // V2.2 ha-ouvrants : état seul sur la tuile (commandes sensibles : configuration, deux appuis pour le sens risqué)
    if (f === "serrure") { const c = de(eq, "verrou"); val(texte(c), c.valeur === "unlocked" || c.valeur === "open" || c.valeur === "jammed" ? "orange" : ""); pile(pied, num(de(eq, "batterie"))); return; }
    if (f === "centrale") { const c = de(eq, "alarme"); val(texte(c), c.valeur === "triggered" ? "rouge" : ""); dit(c.valeur && c.valeur !== "disarmed" && c.valeur !== "triggered" ? "Surveillance active" : ""); return; }
    if (f === "sirene") { const c = de(eq, "sirene"); val(c.valeur === true ? "ON" : c.valeur === false ? "OFF" : "—", c.valeur === true ? "rouge" : "eteint"); return; }
    if (f === "robot") { const c = de(eq, "robot"); val(texte(c), c.valeur === "error" ? "rouge" : ""); pile(pied, num(de(eq, "batterie"))); return; }
    if (f === "vanne") { const c = de(eq, "ouverture"), p = num(de(eq, "position")); val(c ? texte(c) : "—"); dit(p !== null ? nb(p, 0) + " %" : ""); return; }
    if (f === "mouvement") { const c = de(eq, "presence"); val(texte(c), c.valeur === true ? "bleu" : ""); dit(c.valeur === true ? "à l'instant" : C.vu(c.derniere)); pile(pied, num(de(eq, "batterie"))); return; }
    // Repli : première valeur, aucune action
    const c = caps(eq).filter((x) => !x.prive && x.valeur !== null && x.valeur !== undefined && x.groupe !== "informations")[0];
    // V2.2 ha-depuis : bouton, scène, script sans valeur : heure du dernier appui, de la dernière activation ou du dernier lancement
    const h = c ? null : caps(eq).filter((x) => C.dernier(x))[0];
    if (h) { val(C.quand(h.depuis)); dit(C.dernier(h)); return; }
    val(c ? texte(c) : "—");
    dit(c ? c.libelle : "");
  }
  function pastille(p, couleur) { const s = el("i", "eq-teinte"); s.style.background = couleur; p.appendChild(s); }

  // ---------- configuration ----------
  // Icône : celle choisie (pack Équipements, icones.js), sinon celle de la famille
  const dessin = (eq, f) => (eq.icone && APP.icones && APP.icones.svg(eq.icone, 22)) || ICONES[f] || ICONES.repli;
  function entete(eq, f) {
    const h = el("div", "pc-un eq-tete");
    // Bouton d'icône (44 px, petit crayon) : feuille « Icône » ; toucher une icône l'applique aussitôt (absent : icône seule)
    const ic = el(eq.absent || !APP.icones ? "span" : "button", eq.absent || !APP.icones ? "pc-type" : "pc-type eq-icbtn", "");
    ic.innerHTML = dessin(eq, f);
    if (!eq.absent && APP.icones) {
      ic.setAttribute("aria-label", "Changer l'icône de " + eq.nom);
      ic.appendChild(el("i", "eq-crayon", ""));
      ic.onclick = () => APP.icones.ouvrir({ titre: eq.nom, defaut: ICONES[f] || ICONES.repli, actuelle: eq.icone || null,
        choisir: (nom) => APP.icones.poser(eq.id, nom, (err) => { if (err) return; const x = liste.filter((y) => y.id === eq.id)[0]; if (x) { if (nom) x.icone = nom; else delete x.icone; } rendre(); }) });
    }
    h.appendChild(ic);
    h.appendChild(el("span", "pc-unnom", eq.nom));
    const d = appareil(eq);
    // Lampe et prise : pastille de pièce du panneau des lumières (fenêtre « Ranger ») ; autres : pièce en texte
    if (eq.nouveau || neufOuvert === eq.id) h.appendChild(el("span", "eq-puce eq-neuf", "Nouveau")); // étape tuiles-regles : vignette ici seulement (tuile : bulle jaune)
    if (eq.simule) h.appendChild(el("span", "eq-puce eq-simu", "Simulé")); // V2.3 : source simulée ; rangé comme un appareil indépendant (registre local)
    // V2.5 étape ha-pieces : tout équipement rangeable localement (Home Assistant, source simulée) : pastille « Ranger » (APP.piecesChoix.pastilleEq)
    const pe = APP.piecesChoix && f !== "lampe" && f !== "prise" ? APP.piecesChoix.pastilleEq(eq) : null;
    if (pe) h.appendChild(pe);
    else if ((f === "lampe" || f === "prise") && d && APP.piecesChoix) h.appendChild(APP.piecesChoix.pastille([d.id], eq.nom));
    else if (!eq.absent && f !== "hub") h.appendChild(el("span", "eq-pp", (eq.piece && eq.piece.name) || "Autres"));
    const q = el("button", "eq-aide", "?"); q.setAttribute("aria-label", "Aide"); q.onclick = () => { aide = true; rendreDetail(); };
    h.appendChild(q);
    return h;
  }
  function ligne(lib, val, cls) { const l = el("div", "eq-ligne" + (cls ? " " + cls : "")); l.appendChild(el("span", "eq-l", lib)); l.appendChild(el("b", "", val)); return l; }
  function mesures(eq) {
    const m = caps(eq).filter((c) => c.groupe === "mesures");
    if (!m.length) return null;
    const b = el("div", "eq-carte eq-mesures"), g = el("div", "eq-mes");
    b.appendChild(el("div", "eq-lbl", "Mesures"));
    m.forEach((c) => { const x = el("div", "eq-m" + (ALERTES[c.cap] && c.valeur === true ? " alerte" : "")); x.setAttribute("data-cap", c.cap); x.appendChild(el("span", "", c.libelle)); x.appendChild(el("b", "", texte(c))); g.appendChild(x); });
    b.appendChild(g);
    return b;
  }
  APP.composer = function (eq) {
    const f = famille(eq), box = el("div", "eq-config"), hs = !eq.absent && eq.joignable === false;
    box.setAttribute("data-famille", f);
    if (R) { APP.reglagesRetirer(R); R = null; }
    box.appendChild(entete(eq, f));
    raisons(eq).forEach((r) => box.appendChild(el("div", "eq-raison", r)));
    // V2.3 étape droits : appareil Usage, commandes sensibles ou de sécurité reçues en lecture seule (reservee, GET /api/equipements) : dites
    const rs = caps(eq).filter((c) => c.reservee && c.cap !== "coordonnees").map((c) => c.libelle).filter((l, i, t) => l && t.indexOf(l) === i);
    if (rs.length) box.appendChild(el("div", "eq-note eq-reserve", "Réservé à un appareil Admin : " + rs.join(", ").toLowerCase() + "."));
    if (alarme(eq)) box.appendChild(el("div", "eq-raison eq-alarme", caps(eq).filter((c) => ALERTES[c.cap] && c.valeur === true).map(texte).join(", ")));
    if (eq.absent) {
      const c = el("div", "eq-carte");
      c.appendChild(el("div", "eq-note", "Absent du hub depuis le " + date(eq.absent_depuis) + ". Il sera oublié 30 jours après ; son rangement dans les pièces est gardé."));
      const o = el("button", "b-small eq-bouton eq-oublier adm" + (oubli === eq.id ? " arme" : ""), oubli === eq.id ? "Toucher encore pour oublier" : "Oublier maintenant");
      o.onclick = () => oublier(eq.id);
      c.appendChild(o); box.appendChild(c);
      return box;
    }
    if (hs) box.appendChild(el("div", "eq-note", "Injoignable : dernières valeurs connues, aucune commande."));
    // Familles en lecture (et commandes inactives) : cartes communes ; injoignable : inertes
    const fin = el("div", "eq-cartes" + (hs ? " eq-hs" : ""));
    if (f === "lampe" || f === "prise") { configLumiere(eq, f, box, hs); const k = C.consommation(eq); if (k) fin.appendChild(k); }
    else if (f === "store") configStore(eq, box, hs);
    else if (f === "hub") C.hub(eq, fin, () => rendreDetail(), distant);
    else if (f === "chauffage") C.chauffage(eq, fin);
    else if (f === "presence") C.presence(eq, fin, () => rendreDetail());
    else if (f === "serrure") C.serrure(eq, fin);
    else if (f === "centrale") C.centrale(eq, fin);
    else if (f === "vanne") C.vanne(eq, fin);
    else if (f === "sirene") C.sirene(eq, fin, () => rendreDetail());
    else if (f === "robot") C.robot(eq, fin);
    else if (f === "purificateur") C.purificateur(eq, fin);
    else if (f === "enceinte") C.enceinte(eq, fin);
    else if (f === "air") C.air(eq, fin);
    else if (f === "ouverture") C.etat(eq, fin, de(eq, "ouvert"), "orange");
    else if (f === "alarme") C.etat(eq, fin, caps(eq).filter((x) => ALERTES[x.cap])[0], "rouge");
    else if (f === "mouvement") C.mouvement(eq, fin);
    else if (f === "telecommande") C.telecommande(eq, fin, { basculer: (d) => commander([d.id], { on: d.isOn !== true }, d.isOn === true ? "OFF." : "ON."), ouvrirElement: ouvrirElement, rendre: () => rendreDetail() });
    else configSimple(eq, f, fin);
    if (["lampe", "prise", "purificateur", "air", "ouverture", "alarme", "mouvement", "telecommande", "store", "serrure", "centrale", "vanne", "sirene", "robot"].indexOf(f) >= 0) { const o = C.options(eq); if (o) fin.appendChild(o); }
    if (f !== "hub" && f !== "repli") { const mi = C.majInstaller(eq); if (mi) fin.appendChild(mi); }
    if (hs) fin.setAttribute("inert", "");
    if (fin.childNodes.length) box.appendChild(fin);
    const i = C.infos(eq);
    if (i) box.appendChild(i);
    box.appendChild(carteCategorie(eq));
    return box;
  };
  // Catégorie de l'équipement (V2.4 étape categories-choix) : automatique (d'après ses capacités) ou choisie ; « Changer » (Admin) : Automatique, les 8 catégories et les catégories
  // personnalisées (V2.5 étape categories-perso), un appui enregistre (POST /api/equipements/categorie, commun à tous les appareils) ; Usage : texte seul.
  // « + Nouvelle catégorie » : nom saisi (30 caractères), créée et l'équipement y est rangé (POST /api/equipements/categories/creer) ; catégorie personnalisée choisie :
  // « Renommer » (même champ) et « Supprimer la catégorie » (deux appuis ; ses équipements repassent en automatique).
  let catOuverte = null, catEnvoi = false, catSaisie = null; // catSaisie : {id d'équipement, mode creer | renommer, cle?, v, f (focus à donner)}
  const NOM_CAT_MAX = 30, PERSO_MAX = 20;
  function carteCategorie(eq) {
    const c = C.carte("Catégorie", "eq-categorie"), nom = C.libelleCategorie;
    const auto = C.categorieAuto(eq), choisie = eq.categorie && eq.categorie !== auto && C.toutes().some((k) => k.cle === eq.categorie) ? eq.categorie : null;
    const r = el("div", "eq-rangee");
    r.appendChild(el("b", "eq-catnom", nom(C.categorie(eq)) + (choisie ? "" : " (automatique)")));
    if (APP.admin && APP.admin()) {
      const b = el("button", "eq-action eq-catchanger", catOuverte === eq.id ? "Fermer" : "Changer");
      b.onclick = () => { catOuverte = catOuverte === eq.id ? null : eq.id; catSaisie = null; rendreDetail(); };
      r.appendChild(b);
    }
    // V2.5 étape capacites-masquees : bouton « Capacités » sur la même ligne (fenêtre de capacites-masquees.js) ; nombre masqué dit dessous s'il y en a
    const mq = APP.masquees ? APP.masquees.bouton(eq) : null;
    if (mq) r.appendChild(mq);
    c.appendChild(r);
    const nm = APP.masquees ? APP.masquees.note(eq) : null;
    if (nm) c.appendChild(nm);
    if (catOuverte !== eq.id || !(APP.admin && APP.admin())) return c;
    const l = el("div", "eq-cats");
    const choix = (val, lib, sel, cls) => {
      const b = el("button", "eq-choix" + (cls ? " " + cls : "") + (sel ? " sel" : ""), lib);
      b.setAttribute("data-categorie", val || "auto");
      b.setAttribute("aria-pressed", sel ? "true" : "false");
      b.onclick = () => poserCategorie(eq, val);
      l.appendChild(b);
      return b;
    };
    choix(null, "Automatique : " + nom(auto), !choisie);
    C.CATEGORIES.forEach((k) => { if (k.cle !== auto) choix(k.cle, k.libelle, choisie === k.cle); });
    C.perso().forEach((k) => choix(k.cle, k.libelle, choisie === k.cle, "eq-perso"));
    if (C.perso().length < PERSO_MAX) {
      const n = el("button", "eq-choix eq-catnouv", "+ Nouvelle catégorie");
      n.setAttribute("data-categorie", "nouvelle");
      n.onclick = () => { catSaisie = { id: eq.id, mode: "creer", v: "", f: true }; rendreDetail(); };
      l.appendChild(n);
    }
    c.appendChild(l);
    if (catSaisie && catSaisie.id === eq.id) c.appendChild(saisieCategorie(eq));
    else if (choisie && /^perso-/.test(choisie)) {
      const g = el("div", "eq-rangee eq-catgerer");
      const re = el("button", "eq-action eq-catrenommer", "Renommer");
      re.onclick = () => { catSaisie = { id: eq.id, mode: "renommer", cle: choisie, v: nom(choisie), f: true }; rendreDetail(); };
      const su = C.deuxAppuis(el("button", "eq-action eq-catsuppr", "Supprimer la catégorie"), "cat|" + choisie, "Confirmer ?", () => supprimerCategorie(eq, choisie));
      g.appendChild(re); g.appendChild(su); c.appendChild(g);
    }
    return c;
  }
  // Champ du nom (création ou renommage) : gardé à la reconstruction (catSaisie.v), Entrée valide, « Annuler » referme
  function saisieCategorie(eq) {
    const s = catSaisie, g = el("div", "eq-rangee eq-catsaisie"), i = el("input", "eq-saisie");
    i.type = "text"; i.maxLength = NOM_CAT_MAX; i.value = s.v; i.placeholder = "Nom de la catégorie"; i.setAttribute("aria-label", "Nom de la catégorie"); i.autocomplete = "off";
    const ok = el("button", "eq-action eq-catvalider", s.mode === "creer" ? "Créer" : "Renommer"), an = el("button", "eq-action eq-catannuler", "Annuler");
    const peindre = () => { ok.disabled = !i.value.trim() || (s.mode === "renommer" && i.value.trim() === C.libelleCategorie(s.cle)); };
    const valider = () => { if (!ok.disabled) enregistrerNom(eq, s, i.value.trim()); };
    i.oninput = () => { s.v = i.value; peindre(); };
    i.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); valider(); } else if (e.key === "Escape") { catSaisie = null; rendreDetail(); } };
    ok.onclick = valider;
    an.onclick = () => { catSaisie = null; rendreDetail(); };
    g.appendChild(i); g.appendChild(ok); g.appendChild(an);
    peindre();
    if (s.f) { s.f = false; setTimeout(() => { if (document.body.contains(i)) i.focus(); }, 0); }
    return g;
  }
  // Après un changement : la vue suit l'équipement dans sa catégorie (filtre d'une autre catégorie), nombres de l'accueil, de l'écran Appareils et des pièces relus
  function suivre(eq) {
    const x = liste.filter((y) => y.id === eq.id)[0];
    if (x && estCat(filtre) && filtre !== "cat:" + categorie(x)) { filtre = "cat:" + categorie(x); montrerFiltre = true; }
    catOuverte = null; catSaisie = null; rendre();
    if (APP.render) APP.render();
  }
  function poserCategorie(eq, cle) {
    if (catEnvoi) return;
    catEnvoi = true;
    APP.api("POST", "/api/equipements/categorie", { id: eq.id, categorie: cle }, (err, d) => {
      catEnvoi = false;
      if (err) { APP.banner("Catégorie non enregistrée : " + err, "err"); return; }
      if (d) C.poserPerso(d.categories_perso);
      liste.forEach((y) => { if (y.id === eq.id) { if (cle) y.categorie = cle; else delete y.categorie; } });
      suivre(eq);
    });
  }
  function enregistrerNom(eq, s, nom) {
    if (catEnvoi) return;
    catEnvoi = true;
    const creer = s.mode === "creer";
    APP.api("POST", "/api/equipements/categories/" + (creer ? "creer" : "renommer"), creer ? { nom: nom, equipement: eq.id } : { id: s.cle, nom: nom }, (err, d) => {
      catEnvoi = false;
      if (err) { APP.banner((creer ? "Catégorie non créée : " : "Catégorie non renommée : ") + err, "err"); return; }
      if (d) C.poserPerso(d.categories_perso);
      if (creer && d && d.id) liste.forEach((y) => { if (y.id === eq.id) y.categorie = d.id; });
      APP.banner(creer ? "Catégorie « " + nom + " » créée." : "Catégorie renommée en « " + nom + " ».", "ok");
      suivre(eq);
    });
  }
  function supprimerCategorie(eq, cle) {
    if (catEnvoi) return;
    catEnvoi = true;
    const lib = C.libelleCategorie(cle);
    APP.api("POST", "/api/equipements/categories/supprimer", { id: cle }, (err, d) => {
      catEnvoi = false;
      if (err) { APP.banner("Catégorie non supprimée : " + err, "err"); return; }
      if (d) C.poserPerso(d.categories_perso);
      liste.forEach((y) => { if (y.categorie === cle) delete y.categorie; });
      APP.banner("Catégorie « " + lib + " » supprimée : ses appareils reprennent leur catégorie automatique.", "ok");
      suivre(eq);
    });
  }
  // Lampe et prise : panneau actuel des lumières (APP.reglages : sections construites selon les capacités de l'équipement), mêmes commandes et mêmes routes
  function configLumiere(eq, f, box, hs) { const x = lumiere(eq, f, hs, commander); R = x.R; box.appendChild(x.root); }
  // V2.4 étape piece-tuiles : même panneau pour une tuile de pièce (APP.equipements.lumiere) ; cmd(ids, réglage, message) envoie (APP.applyLights et ses suites)
  function lumiere(eq, f, hs, commander) {
    const d = appareil(eq), k = de(eq, "temperature_couleur");
    const liste = [de(eq, "onoff") && "onoff"].concat(f === "lampe" ? [de(eq, "luminosite") && "luminosite", k && "blanc", de(eq, "couleur") && "couleur"] : []).filter(Boolean); // V2.5 : ON / OFF masqué (confirmé) : non construit
    const id = d ? d.id : null, ok = !!(id && !hs && d.reachable !== false);
    const R = APP.reglages({
      caps: liste, onoff: true, differe: true, titre: false, actif: () => ok,
      kelvin: k && typeof k.min === "number" && typeof k.max === "number" ? [k.min, k.max] : null,
      niveau: (P) => commander([id], { on: true, level: P.level }, "Luminosité réglée."),
      blanc: (P) => commander([id], { on: true, mode: "temperature", kelvin: P.kelvin }, "Blanc appliqué."),
      couleur: (P) => commander([id], { on: true, mode: "color", hue: P.hue, sat: P.sat / 100 }, "Couleur appliquée."),
      on: (v) => { if (ok) commander([id], { on: v }, v ? "ON." : "OFF."); },
    });
    const P = R.P, N = R.N, on = d ? d.isOn === true : !!(de(eq, "onoff") && de(eq, "onoff").valeur);
    if (d) {
      if (typeof d.level === "number") P.level = Math.max(1, Math.min(100, Math.round(d.level)));
      if (liste.indexOf("blanc") >= 0 && liste.indexOf("couleur") >= 0) P.mode = d.colorMode === "color" ? "color" : "temperature";
      if (typeof d.hue === "number") P.hue = Math.round(d.hue) % 360;
      if (typeof d.sat === "number") P.sat = Math.min(100, Math.round(d.sat * 100));
      if (typeof d.temp === "number") P.kelvin = Math.round(d.temp);
    } else if (num(de(eq, "luminosite")) !== null) P.level = Math.max(1, Math.min(100, Math.round(num(de(eq, "luminosite")))));
    N.lit = () => on;
    if (N.bOn) { N.bOn.className = "q-seg" + (on ? " sel on" : ""); N.bOff.className = "q-seg" + (!on ? " sel off" : ""); }
    R.peindre();
    if (!ok) R.root.setAttribute("inert", "");
    const w = el("div", "eq-lumiere" + (ok ? "" : " eq-hs")); w.appendChild(R.root);
    return { R: R, root: w };
  }
  // Store : position visée choisie sans rien envoyer (curseur, ▲ ▼ au pas de 5 %, préréglages) ; ▶ « Aller à N % » l'envoie, ■ « Stop » arrête
  function configStore(eq, box, hs) {
    const pc = de(eq, "position"), pos = num(pc), m = mouvement(eq), c = el("div", "eq-carte eq-store");
    if (cibles[eq.id] === undefined) cibles[eq.id] = pc && typeof pc.cible === "number" ? pc.cible : pos === null ? 0 : Math.round(pos);
    const cible = () => cibles[eq.id];
    const h = el("div", "eq-pos");
    h.appendChild(el("span", "eq-lbl", "Position"));
    const v = el("span", "eq-posv", pos === null ? "—" : nb(pos, 0) + " %");
    v.appendChild(el("small", "", m ? " · " + m + " vers " + (pc && typeof pc.cible === "number" ? nb(pc.cible, 0) + " %" : "…") : " · immobile"));
    h.appendChild(v); c.appendChild(h);
    // Position non écrivable : position seule (ni position visée, ni Aller, ni préréglages) ; V2.2 ha-ouvrants : ouverture seule exposée (porte de garage) : ▲ ■ ▼ (▲ en deux appuis si sensible)
    const ov0 = de(eq, "ouverture");
    if (!C.expose(pc)) {
      if (C.expose(ov0)) {
        const r0 = el("div", "eq-posrow eq-sens"), ajout = (txt, sens, risque) => {
          const code = C.codeOuverture(ov0, sens); if (!code) return;
          const b = el("button", "b-small eq-bouton", txt);
          if (!C.peut(ov0)) inactif(b, eq);
          else if (risque && ov0.sensible) C.deuxAppuis(b, eq.id + "|ouvrir", "Confirmer ?", () => C.ecrire(eq, ov0, code, { confirm: true }));
          else b.onclick = () => C.ecrire(eq, ov0, code, ov0.sensible ? { confirm: true } : undefined);
          r0.appendChild(b);
        };
        ajout("▲ Ouvrir", "monte", true); ajout("■ Arrêt", "stop", false); ajout("▼ Fermer", "descend", false);
        if (r0.firstChild) c.appendChild(r0);
      }
      if (hs) c.setAttribute("inert", ""); box.appendChild(c); inclinaison(eq, box, hs); return;
    }
    const r = el("div", "eq-posrow"), haut = rond("", "▲", "Position visée : monter de 5 %"), bas = rond("", "▼", "Position visée : descendre de 5 %");
    const s = document.createElement("input"); s.type = "range"; s.min = 0; s.max = 100; s.step = 1; s.value = cible(); s.className = "eq-rng eq-cible"; s.setAttribute("aria-label", "Position visée");
    const stop = !!m && C.expose(de(eq, "ouverture")); // « Stop » seulement si l'arrêt est exposé
    const aller = el("button", "b-main eq-aller" + (stop ? " stop" : ""), "");
    const peindre = () => { s.value = cible(); aller.innerHTML = stop ? '<span>■</span>Stop' : "<span>▶</span>Aller à " + cible() + " %"; majPre(); };
    const poser = (x) => { cibles[eq.id] = Math.max(0, Math.min(100, Math.round(x))); allerT = 0; aller.classList.remove("arme"); peindre(); };
    haut.onclick = () => poser(Math.ceil(cible() / 5) * 5 - 5);
    bas.onclick = () => poser(Math.floor(cible() / 5) * 5 + 5);
    s.oninput = () => poser(+s.value);
    r.appendChild(haut); r.appendChild(s); r.appendChild(bas); c.appendChild(r);
    // ▶ « Aller à N % » (position visée : blindsTargetLevel, sens à vérifier sur un vrai store) ; ■ « Stop » (ouverture stopped)
    // V2.2 ha-ouvrants : code d'arrêt selon le hub ; position sensible (porte de garage) : « Aller à » en deux appuis, confirm
    const ov = de(eq, "ouverture"), arret = C.codeOuverture(ov, "stop");
    if (stop) { if (C.peut(ov) && arret) aller.onclick = () => C.ecrire(eq, ov, arret, ov.sensible ? { confirm: true } : undefined); else inactif(aller, eq); }
    else if (C.peut(pc) && pc.sensible) aller.onclick = (e) => { if (e) e.stopPropagation(); if (!allerArme()) return; C.ecrire(eq, pc, cible(), { confirm: true }); };
    else if (C.peut(pc)) aller.onclick = () => C.ecrire(eq, pc, cible()); else inactif(aller, eq);
    c.appendChild(aller);
    if (hs) c.setAttribute("inert", "");
    box.appendChild(c);
    // Préréglages communs à tous les stores (donnees/stores-positions.json) : appui = position visée, « + » = ajouter la position visée, appui long = supprimer
    const p = el("div", "eq-carte eq-prereg"), g = el("div", "eq-pres");
    p.appendChild(el("span", "eq-lbl", supprimer ? "Préréglages : toucher pour supprimer" : "Préréglages"));
    const boutons = [];
    function majPre() { boutons.forEach((x) => { x.b.className = "eq-pre" + (supprimer ? " suppr" : x.v === cible() ? " sel" : ""); }); if (plus) plus.disabled = positions.indexOf(cible()) >= 0 || positions.length >= 8; }
    let plus = null;
    positions.forEach((x) => {
      const b = el("button", "eq-pre", (supprimer ? "✕ " : "") + x + " %");
      b.setAttribute("aria-label", supprimer ? "Supprimer le préréglage " + x + " %" : "Préréglage " + x + " %");
      b.oncontextmenu = () => false;
      b.onpointerdown = () => { lpFait = false; if (supprimer) return; clearTimeout(lpT); lpT = setTimeout(() => { if (!APP.admin()) return; lpFait = true; modeSupprimer(true); }, 700); }; // V2.3 étape droits : préréglages communs, Admin seulement
      b.onpointerup = b.onpointercancel = b.onpointerleave = () => clearTimeout(lpT);
      b.onclick = () => { if (lpFait) { lpFait = false; return; } if (supprimer) retirerPosition(x); else poser(x); };
      boutons.push({ b, v: x }); g.appendChild(b);
    });
    if (supprimer) { const fin = el("button", "eq-pre eq-fini", "Terminé"); fin.onclick = () => modeSupprimer(false); g.appendChild(fin); }
    else { plus = el("button", "eq-pre eq-plus adm", "+"); plus.setAttribute("aria-label", "Ajouter la position visée aux préréglages"); plus.onclick = () => ajouterPosition(cible()); g.appendChild(plus); }
    p.appendChild(g);
    p.appendChild(el("div", "eq-note adm", "« + » ajoute la position visée ; appui long sur un préréglage pour le supprimer."));
    if (hs) p.setAttribute("inert", "");
    box.appendChild(p);
    inclinaison(eq, box, hs);
    peindre();
    // « Aller à » d'une position sensible : premier appui = « Confirmer ? » 5 s, second = envoi
    function allerArme() {
      if (allerT > Date.now()) { allerT = 0; return true; }
      allerT = Date.now() + 5000; aller.innerHTML = "<span>▶</span>Confirmer ?"; aller.classList.add("arme");
      setTimeout(() => { if (!(allerT > Date.now())) { aller.classList.remove("arme"); peindre(); } }, 5100);
      return false;
    }
  }
  let allerT = 0;
  // V2.2 ha-ouvrants : inclinaison des lamelles (en %), commande générique (− + puis « Appliquer ») ; lamelles ouvrir / fermer : lecture seule
  function inclinaison(eq, box, hs) {
    const k = de(eq, "inclinaison");
    if (!k) return;
    const c = el("div", "eq-carte"); c.appendChild(C.reglage(eq, k));
    if (hs) c.setAttribute("inert", "");
    box.appendChild(c);
  }
  // Mode suppression des préréglages : quitté par « Terminé », un autre équipement ou une autre vue
  function modeSupprimer(v) { supprimer = v; rendreDetail(); }
  function lirePositions() {
    APP.api("GET", "/api/equipements/positions", null, (err, d) => { if (!err && d && Array.isArray(d.positions)) { positions = d.positions; positionsLues = true; rendreDetail(); } });
  }
  function ajouterPosition(x) {
    APP.api("POST", "/api/equipements/positions", { position: x }, (err, d) => { if (err) { APP.banner(err, "warn"); return; } positions = d.positions; rendreDetail(); });
  }
  function retirerPosition(x) {
    APP.api("POST", "/api/equipements/positions/supprimer", { position: x }, (err, d) => { if (err) { APP.banner(err, "warn"); return; } positions = d.positions; if (!positions.length) supprimer = false; rendreDetail(); });
  }
  // Repli : valeurs, « Mesures » en grille
  // V2.2 ha-ecriture : commandes exposées construites par type (APP.cartes.reglage : ON / OFF, choix, nombre, texte, date, bouton) ; mise à jour : carte Logiciel
  function configSimple(eq, f, box) {
    const c = el("div", "eq-carte"), w = caps(eq).filter((x) => x.groupe !== "mesures" && x.groupe !== "informations" && x.widget !== "puce" && x.cap !== "maj_installer");
    w.forEach((x) => { c.appendChild(C.reglage(eq, x)); const d = C.dernier(x); if (d) c.appendChild(ligne(d, C.quand(x.depuis) + (x.en_cours ? " · en cours" : ""))); });
    if (w.some((x) => x.ecriture && !C.regle(x))) c.appendChild(el("div", "eq-note", "Certains réglages n'ont pas encore de widget dans l'application."));
    (eq.codes || []).forEach((k) => c.appendChild(C.boutonCode(eq, k, () => rendreDetail(), distant)));
    if (c.firstChild) box.appendChild(c);
    const mi = C.majInstaller(eq);
    if (mi) box.appendChild(mi);
    const m = mesures(eq);
    if (m) box.appendChild(m);
  }
  function oublier(id) {
    if (oubli !== id) { oubli = id; if (oubliT) clearTimeout(oubliT); oubliT = setTimeout(() => { oubli = null; rendreDetail(); }, 5000); rendreDetail(); return; }
    oubli = null;
    APP.api("POST", "/api/equipements/oublier", { id: id, confirm: true }, (err) => { if (err) APP.banner(err, "warn"); selId = null; charger(); });
  }

  // ---------- sélection et « Nouveau » ----------
  function ouvrir(eq) {
    if (selId !== eq.id) { supprimer = false; const k = C.codeAffiche(); if (k && k.id !== eq.id) C.effacerCode(); }
    if (selId !== eq.id) neufOuvert = null;
    selId = eq.id; aide = false; selOuvert = true; vu(eq); rendre();
  }
  // Lampe liée (télécommande) : sa configuration, si elle est un équipement de la liste
  function ouvrirElement(element) { const e = liste.filter((x) => !x.absent && (x.elements || []).indexOf(element) >= 0)[0]; if (e) ouvrir(e); }
  // « Nouveau » : retiré quand l'utilisateur ouvre l'équipement (une demande par équipement)
  function vu(eq) {
    if (!eq || !eq.nouveau || vusEnvoyes[eq.id]) return;
    // Retirée tout de suite : la réponse peut tarder (hub injoignable) et une relecture entre-temps ne la remet pas (charger)
    const id = eq.id;
    vusEnvoyes[id] = true; eq.nouveau = false; neufOuvert = id; // vignette « Nouveau » gardée tant qu'il reste sélectionné
    APP.api("POST", "/api/equipements/vus", { ids: [id] }, (err) => {
      if (!err) return;
      delete vusEnvoyes[id];
      liste.forEach((e) => { if (e.id === id) e.nouveau = true; });
      rendre(true);
    });
  }
  function toutVu() {
    const ids = liste.filter((e) => e.nouveau).map((e) => e.id);
    if (!ids.length) return;
    APP.api("POST", "/api/equipements/vus", { ids: ids.slice(0, 500) }, (err) => { if (err) APP.banner(err, "warn"); filtre = "tous"; charger(); });
  }

  // ---------- aide ----------
  const AIDE = [
    ["Tuiles", "Une tuile par appareil de votre hub : en haut le nom, jamais coupé (le nombre de colonnes suit le nom le plus long ; plus large que l'écran, il défile doucement) ; au milieu, sur leur ligne, les boutons d'action (lampe, prise : ⏻ suivi de son état, ON ou OFF ; store ▲ ▼ ; enceinte ⏯ et volume) ; en bas les états et valeurs (« ON · 80 % », pile de batterie et son niveau, « À jour » en vert…), sur deux lignes s'il le faut. Dans « Tous », les tuiles sont groupées par catégorie, colonne après colonne. Un appui ailleurs que sur un bouton ouvre la configuration. Capteurs, télécommandes et hub : pas de bouton, tuile basse."],
    ["Catégories", "En haut, une puce par catégorie avec son nombre d'appareils : Éclairage, Prises, Ouvrants (stores, portes et fenêtres, serrures, vannes), Climat (chauffage, capteurs d'air, purificateurs), Sécurité (alarmes, sirènes, mouvement, présence), Multimédia, Robots, Autres (télécommandes, hub, divers). Seules les catégories présentes s'affichent ; la ligne défile du doigt. « Tous » montre tout."],
    ["Pastille rouge", "Mise à jour disponible, batterie sous 20 %, problème signalé par le hub, filtre à changer, air mauvais ou alarme : la configuration dit pourquoi. Bordure rouge : alarme (fuite, fumée, CO). Bordure ambre : enceinte qui joue."],
    ["Qualité de l'air", "Mot précédé d'une pastille : vert « bon », blanc « moyen », orange « mauvais ». Seuils : PM2,5 35 et 85 µg/m³, COV 150 et 250, CO₂ 1 000 et 1 600 ppm. La tuile donne le mot de la mesure la moins bonne."],
    ["Configuration", "Lampe et prise : le panneau des lumières, avec seulement ce que l'appareil sait faire, puis la consommation (prise à mesure) et les options. Store : position visée (curseur, ▲ ▼ par 5 %, préréglages communs à tous les stores, gardés sur cet appareil ; « + » ajoute, appui long supprime). Autres appareils : seulement ce que le hub expose. En bas : la batterie."],
    ["Commandes", "Store (▲ ▼, « Aller à N % », Stop), enceinte (lecture, piste, volume, muet, aléatoire), purificateur (ON / OFF, mode, vitesse), options (au retour du courant, verrou enfant, voyant, Identifier), compteur d'une prise (deux appuis), capteur de mouvement (durée, programmation, début et fin), mode de commande d'un bouton, groupe d'une télécommande (ON / OFF, luminosité, blanc), lampes ajoutées à un mode, mise à jour du hub (deux appuis : le hub redémarre). Une commande à la fois par appareil, relue une seconde après ; grisée si le hub ne la permet pas. Par POST /api/equipements/<id>/capacite."],
    ["Home Assistant", "Commandés depuis cette vue (V2.2) : interrupteurs, entrées (ON / OFF, nombre, liste, texte, bouton), nombres, listes, textes, dates et heures, boutons (dont Identifier), scripts et mises à jour (les scènes : onglet Scènes, V2.5). Nombre : − et + choisissent sans rien envoyer, « Appliquer » envoie une fois. Texte, date, heure : saisissez puis « Envoyer ». Script et mise à jour : deux appuis (« Confirmer »). Texte masqué (mot de passe) : jamais affiché ni modifié ici. Chauffage : cadran de 0 à 40 °C, du bleu au rouge (jaune de 19 à 21 °C) ; la consigne reste dans les bornes que l'appareil déclare (souvent 7 à 30 °C), le curseur s'y arrête ; chauffe-eau : ses propres bornes ; glissez ou appuyez sur − et + : rien n'est envoyé tant que vous n'appuyez pas sur « Appliquer » ; climatiseur à plage : même cadran avec deux curseurs, « Mini » et « Maxi » (− et + règlent celui qui est choisi, le doigt prend le plus proche) ; impossible en mode OFF ; le point blanc marque la température mesurée. Halo rouge quand ça chauffe, bleu quand ça refroidit, plus lumineux quand l'écart avec la consigne est grand ; « Mode chauffe » ou « Mode clim » quand Home Assistant ne dit pas ce que fait l'appareil (déduit du mode et de l'écart). Mode et préréglage se choisissent aussi sans envoi ; « Appliquer » envoie tout ce qui a changé (mode, puis préréglage, puis consigne ; avec le mode OFF, la consigne n'est pas envoyée), « Annuler » rend les valeurs de l'appareil ; un radiateur sans mode OFF a un bouton ⏻ comme les lumières. Humidificateur, ventilateur : commandes par type. Personnes et traceurs : zone (« À la maison », « Absent », nom de zone) ; « Afficher la position » (deux appuis, effacée après 30 s, jamais enregistrée) puis « Ouvrir dans Cartes » passe la position à l'application de cartes de l'appareil. Les personnes apparaissent aussi dans la carte « Présence » de l'accueil. Jamais dans Tout OFF ni les pièces. Lecteur (comme une enceinte) : lecture, pause, piste, volume, muet, ON / OFF, source, mode sonore, répétition et aléatoire selon ce qu'il déclare. Télécommande de Home Assistant : ON / OFF et activité. Aspirateur, tondeuse : état et boutons (Démarrer, Pause, Arrêt, Retour à la base…, un appui), vitesse d'aspiration. Par POST /api/equipements/<id>/capacite, une action de Home Assistant par commande."],
    ["Volets, serrures, alarmes, vannes, sirènes", "Volet et store : comme un store (▲ ▼, « Aller à N % », Stop, préréglages) ; inclinaison des lamelles : − et + puis « Appliquer ». Porte de garage ou portail : la tuile ferme d'un appui (▼, ou ■ pendant un mouvement si l'arrêt existe) ; ouvrir se fait dans la configuration, en deux appuis (« Confirmer ? »), comme « Aller à ». Serrure, alarme, vanne, sirène : deux états comme un ON / OFF ; le sens risqué demande deux appuis (déverrouiller, désarmer, ouvrir la vanne, déclencher la sirène), l'autre un seul. Alarme à plusieurs modes : touchez le mode d'armement voulu. Code : tapé à chaque commande dans le champ masqué, envoyé une fois à Home Assistant (en clair sur le réseau local, comme le jeton), jamais enregistré ; effacé 30 secondes après la dernière frappe ou en changeant d'appareil. Sirène : ton, volume et durée (s'ils existent) partent avec le prochain ON. Ouvrir la porte depuis la serrure et déclencher l'alarme : non proposés. Jamais dans Tout OFF, les pièces, les scènes ni les animations."],
    ["Icône", "Touchez l'icône en haut de la configuration (petit crayon) : choisissez une icône du pack, ou « Icône par défaut ». Une lampe garde la même icône dans la vue Lumières."],
    ["Alarme", "Fuite, fumée, CO ou gaz : un bandeau rouge reste en haut de toutes les vues tant que l'alarme dure. Le toucher ouvre l'appareil ; la croix le ferme, il revient à l'alarme suivante."],
    ["Depuis…", "Ouverture, fuite : « depuis 12 min » ou « depuis 08:15 » ; mouvement : « vu à 08:15 ». Hub IKEA : ces heures viennent des événements du hub, retenues par le serveur ; elles sont perdues à son redémarrage (valeur affichée sans heure jusqu'au changement suivant). Home Assistant : heure du dernier changement tenue par Home Assistant (remise à l'heure de son redémarrage quand il redémarre) ; boutons, scènes et scripts : heure du dernier appui, de la dernière activation ou du dernier lancement."],
    ["Télécommande et capteur de mouvement", "Les lampes liées sont listées : ⏻ commande la lampe, › ouvre sa configuration. Télécommande à plusieurs modes : une carte par mode. Si les lampes d'un mode sont rangées dans un même groupe du hub : ON / OFF, luminosité et blanc du groupe. « Ajouter des lampes… » : cochez des lumières ou des prises, puis « Ajouter » (quelques secondes par lampe ; une lampe rangée dans un groupe du hub y reste). Retirer une lampe d'un mode : application IKEA."],
    ["Catégorie", "La carte « Catégorie » de la configuration dit dans quelle catégorie l'appareil est rangé : automatique (d'après ce qu'il sait faire) ou choisie. « Changer » (appareil Admin) : choisissez une autre catégorie, ou « Automatique ». « + Nouvelle catégorie » : tapez un nom (30 caractères au plus, 20 catégories au plus), « Créer » ; l'appareil y est rangé aussitôt et la catégorie apparaît dans l'accueil et l'écran Appareils dès qu'elle contient un appareil. Votre catégorie choisie : « Renommer » ou « Supprimer la catégorie » (deux appuis ; ses appareils reprennent leur catégorie automatique). Le choix vaut pour tous les appareils."],
    ["Capacités", "Bouton « Capacités » de la carte « Catégorie », en bas de la configuration (appareil Admin) : la liste de ce que l'appareil sait faire et mesurer, tout coché par défaut. Décochez une capacité puis « Enregistrer » : elle n'est plus affichée nulle part (tuile, configuration, widgets et raccourcis des pièces, panneau des lumières, scènes enregistrées ensuite) ; l'appareil est rangé comme s'il ne l'avait pas. ON / OFF d'une lampe ou d'une prise et alarmes (fuite, fumée, CO, gaz) : une confirmation dit d'abord le risque (plus de commande ON / OFF à l'écran ; alarme plus signalée, bandeau compris). Commun à tous les appareils (POST /api/equipements/masquer, donnees/capacites-masquees.json). « Tout cocher » rend tout."],
    ["Nouveau et absent", "Nouvel appareil : bulle jaune en haut à droite de sa tuile, et sur les catégories qui le contiennent ; rubrique « Nouveaux » de l'écran Appareils, filtre « Nouveaux » ici (« Tout marquer comme vu »). La bulle disparaît quand vous ouvrez l'appareil ; sa configuration affiche alors « Nouveau » tant qu'il reste sélectionné. Retiré du hub : grisé « Absent depuis … », dans la rubrique « Absents » de l'écran Appareils, oublié après 30 jours ou par « Oublier maintenant » (deux appuis) ; son rangement est gardé."],
    ["Hub", "Logiciel, soleil et heure, localisation (position sur demande : deux appuis, jamais enregistrée). Code d'appairage : « Afficher », puis un second appui, sur cet appareil seulement, effacé après 30 secondes. Les mêmes informations s'affichent dans la fenêtre « Hubs » (toucher l'état en haut de l'écran)."],
    ["En cas de panne", "Hub injoignable : signalé en tête de la vue. Appareil injoignable : grisé, dernières valeurs, aucune commande. Lecture GET /api/equipements toutes les 15 secondes, vue ouverte ; commandes des lampes et prises par POST /api/lights/apply."],
  ];
  function rendreAide(box) {
    const p = el("div", "eq-carte eq-aidebox");
    const t = el("div", "pc-un eq-tete"); t.appendChild(el("span", "pc-unnom", "Aide : Appareils"));
    const f = el("button", "eq-aide", "×"); f.setAttribute("aria-label", "Fermer l'aide"); f.onclick = () => { aide = false; rendreDetail(); };
    t.appendChild(f); p.appendChild(t);
    const c = el("div", "eq-aidecorps");
    AIDE.forEach((x) => { c.appendChild(el("div", "eq-lbl", x[0])); c.appendChild(el("p", "", APP.lieu(x[1]))); });
    p.appendChild(c);
    box.appendChild(p);
  }

  // ---------- vue ----------
  // Filtres (V2.3 étape categories-vue) : Tous, une puce par catégorie non vide (nombre en clair), puis Nouveaux et Absents ; une seule ligne qui défile en elle-même.
  // Catégorie choisie devenue vide : sa puce reste tant qu'elle est choisie (« Aucun équipement dans ce filtre. »)
  const estCat = (f) => f.indexOf("cat:") === 0;
  let defilFiltres = 0, montrerFiltre = false;
  function filtres(box) {
    const f = el("div", "eq-filtres fondu-x"), n = liste.filter((e) => e.nouveau).length, a = liste.filter((e) => e.absent).length;
    const bouton = (cle, lib, badge, nombre, neuf) => {
      const b = el("button", "eq-filtre" + (filtre === cle ? " on" : ""), lib);
      if (neuf) { const x = el("span", "eq-nouv eq-fnouv", ""); x.setAttribute("role", "img"); x.setAttribute("aria-label", "Contient des nouveaux"); b.appendChild(x); }
      b.setAttribute("data-filtre", cle);
      if (typeof nombre === "number") b.appendChild(el("span", "eq-nb", String(nombre)));
      if (badge) b.appendChild(el("i", "", String(badge)));
      b.onclick = () => { filtre = cle; rendre(); if (APP.render) APP.render(); }; // APP.render : onglet actif (catégorie épinglée, tel.js)
      f.appendChild(b);
      return b;
    };
    bouton("tous", "Tous", 0, liste.filter((e) => !e.absent).length, n > 0);
    const cats = C.categories(liste);
    if (estCat(filtre) && !cats.some((k) => "cat:" + k.cle === filtre)) {
      const k = C.toutes().filter((x) => "cat:" + x.cle === filtre)[0];
      if (k) cats.push({ cle: k.cle, libelle: k.libelle, nombre: 0 });
    }
    cats.forEach((k) => bouton("cat:" + k.cle, k.libelle, 0, k.nombre, k.nouveaux > 0));
    if (n || filtre === "nouveaux") bouton("nouveaux", "Nouveaux", n);
    if (a || filtre === "absents") bouton("absents", "Absents", a);
    if (filtre === "nouveaux" && n) { const t = el("button", "eq-filtre eq-toutvu", "Tout marquer comme vu"); t.onclick = toutVu; f.appendChild(t); }
    box.appendChild(f);
    f.scrollLeft = defilFiltres; // ligne reconstruite à chaque lecture : position gardée ; puce choisie amenée en vue à l'ouverture sur une catégorie
    const on = f.querySelector(".eq-filtre.on");
    if (montrerFiltre && on && on.scrollIntoView && f.scrollWidth > f.clientWidth) on.scrollIntoView({ block: "nearest", inline: "nearest" });
    montrerFiltre = false;
  }
  function visibles() {
    if (filtre === "nouveaux") return liste.filter((e) => e.nouveau);
    if (filtre === "absents") return liste.filter((e) => e.absent);
    if (estCat(filtre)) return liste.filter((e) => "cat:" + categorie(e) === filtre);
    // « Tous » : groupées par catégorie, dans l'ordre des catégories (ordre de la liste gardé dans chacune), absents à la fin
    const ordre = C.toutes().map((x) => x.cle), rang = (e) => { const k = ordre.indexOf(categorie(e)); return k < 0 ? ordre.length : k; };
    return liste.filter((e) => !e.absent).map((e, i) => [rang(e), i, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map((x) => x[2]).concat(liste.filter((e) => e.absent));
  }
  // Ouverture de la vue sur une catégorie (V2.3 étape categories-vue ; accueil et menu : étape suivante) : cle de CATEGORIES, « tous » ou rien = Tous
  function ouvrirCategorie(cle) {
    filtre = cle === "nouveaux" || cle === "absents" ? cle : cle && C.toutes().some((k) => k.cle === cle) ? "cat:" + cle : "tous"; // « tous » : Tous les appareils ; « nouveaux », « absents » : rubriques de l'écran Appareils (étape tuiles-regles)
    montrerFiltre = true; defilFiltres = 0;
    if (vue) { rendre(); if (APP.render) APP.render(); } else APP.nav.vue(VUE);
  }
  function squelette() {
    const box = $("viewEquip");
    if (box.querySelector("#eqGauche")) return;
    box.innerHTML = "";
    const g = el("div", "eq-gauche"); g.id = "eqGauche"; box.appendChild(g);
    const d = el("aside", "eq-detail"); d.id = "eqDetail"; box.appendChild(d);
    d.addEventListener("pointerdown", () => { geste = true; }, true);
  }
  const lever = () => { geste = false; };
  document.addEventListener("pointerup", lever, true);
  document.addEventListener("pointercancel", lever, true);
  function rendreGrille() {
    const box = $("viewEquip");
    if (!box || !vue) return;
    squelette();
    const g = $("eqGauche"), ancienne = g.querySelector(".eq-grille"), defil = ancienne ? ancienne.scrollTop : 0, fl = g.querySelector(".eq-filtres");
    if (fl) defilFiltres = fl.scrollLeft;
    g.innerHTML = "";
    filtres(g);
    pannes.forEach((p) => g.appendChild(el("div", "eq-panne", p.libelle + " : " + APP.lieu(p.motif))));
    const v = visibles(), grille = el("section", "eq-grille" + (filtre === "tous" ? " eq-parcol" : ""));
    if (!v.length) grille.appendChild(el("div", "eq-vide", existe ? (filtre === "tous" ? "Aucun appareil : connectez un hub (touchez l'état en haut de l'écran)." : "Aucun appareil dans ce filtre.") : "Lecture des appareils…"));
    v.forEach((e) => grille.appendChild(tuile(e)));
    g.appendChild(grille);
    placer(grille);
    grille.scrollTop = defil;
    if (window.ResizeObserver) { if (!suivi) suivi = new ResizeObserver(() => { const x = $("eqGauche") && $("eqGauche").querySelector(".eq-grille"); if (x && vue) placer(x); }); suivi.disconnect(); suivi.observe(grille); }
  }
  // Placement (étape tuiles-regles, demande du 05/12) : titre jamais coupé (sauf plus large que la grille) : largeur de colonne = titre le plus large
  // (mesuré à sa largeur naturelle, classe eq-mesure), 150 px au moins ; colonnes de même largeur qui se partagent la grille. Hauteur selon le contenu :
  // rangées de 2 px, chaque tuile couvre sa hauteur et l'écart (maçonnerie, grid-auto-flow dense : une tuile basse comble un trou)
  let suivi = null;
  function placer(grille) {
    const ts = [].slice.call(grille.querySelectorAll(".eq-tuile"));
    if (!ts.length || !grille.clientWidth) return;
    const cs = getComputedStyle(grille), ecart = parseFloat(cs.columnGap) || 0, utile = grille.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    grille.classList.add("eq-mesure");
    let w = 150;
    ts.forEach((t) => {
      const n = t.querySelector(".eq-tnom"), r = t.getBoundingClientRect(), q = n.getBoundingClientRect(), st = getComputedStyle(t);
      w = Math.max(w, Math.ceil(q.right - r.left + parseFloat(st.paddingRight) + parseFloat(st.borderRightWidth) + 1));
    });
    grille.classList.remove("eq-mesure");
    const nb = Math.max(1, Math.floor((utile + ecart) / (w + ecart)));
    grille.style.gridTemplateColumns = "repeat(" + nb + ", minmax(0, 1fr))";
    // Titre plus large que la grille, donc coupé (demande du 05/12) : défilement doux, aller puis retour (classe eq-defile ; --defil : largeur cachée, durée selon elle ;
    // mouvement seulement sans « réduire les animations », sinon points de suspension)
    ts.forEach((t) => { const n = t.querySelector(".eq-tnom"); n.classList.remove("eq-defile"); const d = n.scrollWidth - n.clientWidth;
      if (d > 1) { n.classList.add("eq-defile"); n.style.setProperty("--defil", d + "px"); n.style.setProperty("--duree", (3 + d / 25).toFixed(1) + "s"); } });
    const h = ts.map((t) => Math.max(1, Math.ceil((t.getBoundingClientRect().height + ecart) / 2)));
    if (!grille.classList.contains("eq-parcol") || nb < 2) { ts.forEach((t, i) => { t.style.gridColumn = ""; t.style.gridRowStart = ""; t.style.gridRowEnd = "span " + h[i]; }); return; }
    // « Tous » (demande du 05/12) : tuiles triées par catégorie (visibles()), colonne après colonne, de haut en bas ; découpage dans l'ordre qui rend
    // la plus haute colonne la plus basse possible (recherche de la capacité, remplissage glouton)
    const cols = (cap) => { let c = 0, y = 0; h.forEach((x) => { if (y && y + x > cap) { c++; y = 0; } y += x; }); return c + 1; };
    let bas = Math.max.apply(null, h), haut = h.reduce((a, x) => a + x, 0);
    while (bas < haut) { const m = Math.floor((bas + haut) / 2); if (cols(m) <= nb) haut = m; else bas = m + 1; }
    let c = 0, y = 0;
    ts.forEach((t, i) => { if (y && y + h[i] > bas) { c++; y = 0; } t.style.gridColumn = String(c + 1); t.style.gridRowStart = String(y + 1); t.style.gridRowEnd = "span " + h[i]; y += h[i]; });
  }
  // Configuration reconstruite ; relecture (auto) : jamais pendant un geste (doigt posé dans la configuration : curseur, appui long) ni un envoi différé des réglages (reprise ensuite)
  function rendreDetail(auto) {
    const box = $("viewEquip");
    if (!box || !vue) return;
    // V2.5 étape categories-perso : relecture pendant une saisie dans la configuration (nom de catégorie, texte) : reconstruction différée, le clavier reste ouvert
    const saisi = document.activeElement && document.activeElement.tagName === "INPUT" && document.activeElement.type !== "range" && $("eqDetail") && $("eqDetail").contains(document.activeElement);
    if ((auto === true && (geste || saisi)) || (R && R.occupe())) { clearTimeout(enRetard); enRetard = setTimeout(() => rendreDetail(true), 700); return; }
    squelette();
    const d = $("eqDetail"), defil = d.scrollTop;
    d.className = "eq-detail" + (selOuvert ? " ouvert" : "");
    if (R) { APP.reglagesRetirer(R); R = null; }
    d.innerHTML = "";
    if (aide) rendreAide(d);
    else {
      const eq = liste.filter((e) => e.id === selId)[0];
      if (eq) d.appendChild(APP.composer(eq));
    }
    // Étape retour-fenetres : « × » en haut de la feuille, au bout de la tête de la configuration (masqué hors feuille) ; l'aide garde son « × » (retour à la configuration)
    const tete = aide ? null : d.querySelector(".eq-tete");
    if (tete) { const fermer = el("button", "eq-fermer", "×"); fermer.title = "Fermer"; fermer.setAttribute("aria-label", "Fermer"); fermer.onclick = fermerFeuille; tete.appendChild(fermer); }
    d.scrollTop = defil;
  }
  // Configuration en feuille (V2.3 étape equipements-etroit) : smartphone, ou version tablette sous 820 px de large ; jamais d'équipement ouvert d'office
  function fermerFeuille() { selOuvert = false; aide = false; rendreDetail(); }
  // Étape retour-fenetres : feuille ouverte = mode d'écran (APP.modesDessus de navigation.js) : Retour d'Android et Échap ferment l'aide, puis la feuille
  const feuilleOuverte = () => !!(vue && selOuvert && $("viewEquip").classList.contains("eq-feuille"));
  (APP.modesDessus = APP.modesDessus || []).push({ actif: feuilleOuverte, quitter: () => { if (aide) { aide = false; rendreDetail(); } else fermerFeuille(); } });
  const etroit = window.matchMedia ? window.matchMedia("(max-width: 819.98px)") : null;
  const feuille = () => document.documentElement.classList.contains("tel") || !!(etroit && etroit.matches);
  if (etroit && etroit.addEventListener) etroit.addEventListener("change", () => { if (vue) rendre(); });
  function rendre(auto) {
    if (!vue) return;
    const v = visibles(), f = feuille();
    $("viewEquip").classList.toggle("eq-feuille", f);
    if (!v.some((e) => e.id === selId)) selId = f ? null : v.length ? v[0].id : null;
    rendreGrille(); rendreDetail(auto === true);
  }

  // ---------- lecture ----------
  // Bandeau d'alarme (alarmes.js) : ouvrir la configuration d'un équipement, dès qu'il est dans la liste (lecture fraîche demandée)
  let aMontrer = null;
  function montrer(id) {
    const e = liste.filter((x) => x.id === id && !x.absent)[0];
    if (e && vue) { aMontrer = null; ouvrir(e); return; }
    aMontrer = id; if (vue) charger(true);
  }
  function charger(frais) {
    const r = ++rev;
    APP.api("GET", "/api/equipements" + (frais ? "?frais=1" : ""), null, (err, d) => {
      if (r !== rev) return;
      if (err || !d || !Array.isArray(d.equipements)) {
        if (err !== "Route inconnue." && vue) { pannes = [{ libelle: "Appareils", motif: err || "réponse inattendue du serveur" }]; rendre(); }
        return;
      }
      luLe = Date.now();
      liste = d.equipements; liste.forEach((e) => { if (vusEnvoyes[e.id]) e.nouveau = false; }); pannes = d.pannes || []; distant = !!d.distant || APP.distant; existe = true;
      if (!d.lisible) pannes = pannes.concat([{ libelle: "Suivi des appareils", motif: "equipements.json illisible : « Nouveau » et « Absent » ne sont pas suivis." }]);
      C.poserPerso(d.categories_perso); // V2.5 étape categories-perso
      if (d.masques_lisible === false) pannes = pannes.concat([{ libelle: "Capacités masquées", motif: "capacites-masquees.json illisible : toutes les capacités sont affichées, rien n'y est enregistré." }]);
      if (d.perso_lisible === false) pannes = pannes.concat([{ libelle: "Catégories personnalisées", motif: "categories-perso.json illisible : rien n'y est enregistré." }]);
      const k = C.codeAffiche();
      if (k && !liste.some((e) => e.id === k.id)) C.effacerCode();
      rendre(true);
      const sc = JSON.stringify(C.categories(liste));
      if (sc !== sigCats) { sigCats = sc; if (!vue && APP.render) APP.render(); }
      if (aMontrer) { const e = liste.filter((x) => x.id === aMontrer && !x.absent)[0]; aMontrer = null; if (e) ouvrir(e); }
    });
  }
  function demarrer() { if (!timer) timer = setInterval(() => { if (!document.hidden && vue) charger(); }, 15000); }
  function arreter() { if (timer) { clearInterval(timer); timer = null; } }
  document.addEventListener("visibilitychange", () => { if (vue && !document.hidden) charger(); });
  APP.surVue((name) => {
    const propre = name === VUE;
    $("viewEquip").className = "view" + (propre ? "" : " hidden");
    if (vue && !propre) {
      C.effacerCode();
      if (R) { APP.reglagesRetirer(R); R = null; }
      $("viewEquip").innerHTML = ""; selOuvert = false; aide = false; supprimer = false;
    }
    vue = propre;
    if (propre) { if (!positionsLues) lirePositions(); rendre(); demarrer(); charger(); } else arreter();
  }, 35);
  // V2.4 étape categories-accueil : plus de catégorie « Équipements » ; la vue s'ouvre par les catégories d'équipements et « Tous les appareils » (APP.nav.cat de menu.js).
  // Hors de la vue : liste relue toutes les 60 s au plus (actualisation de l'accueil, 15 s), pour les nombres des catégories ; accueil et écran Appareils redessinés s'ils changent
  let luLe = 0, sigCats = "";
  APP.surActualisation(() => { if (!vue && !document.hidden && Date.now() - luLe > 60000) charger(); }, 55);
  // tuile(eq, ouvrirFn) (V2.3 étape pieces-vues-affichage) : même tuile que la grille, pour les raccourcis d'une pièce ; un appui hors des actions appelle ouvrirFn(eq)
  function tuileHors(eq, fn) { ouvrirIci = typeof fn === "function" ? fn : null; try { return tuile(eq); } finally { ouvrirIci = null; } }
  // V2.4 étape piece-plan (demandes du 04/12 : le panneau d'une pièce ne montre que les paramètres configurables de la sélection ; un équipement sans réglage
  // y montre ses données, mêmes cartes que sa configuration) : commandes(eq, rendre) -> élément, ou null (absent, hub, lampe et prise : réglages communs du panneau
  // des lumières, panel.js). Équipement réglable : ses seules commandes (cartes de sa famille, sans en-tête, raisons, mesures, options, informations ni catégorie) ;
  // famille en lecture (capteurs, ouvertures, télécommandes, présence, repli sans commande) : sa carte de données (ou ses mesures). rendre : après un choix local.
  const HORS = ["hub", "lampe", "prise", "absent"];
  const reglable = (x) => C.expose(x) && x.groupe !== "mesures" && x.groupe !== "informations" && x.widget !== "puce" && x.cap !== "maj_installer" && !x.secret && !x.prive;
  function configurable(eq) { return !!eq && !eq.absent && HORS.indexOf(famille(eq)) < 0; }
  function commandes(eq, rendreFn) {
    if (!configurable(eq)) return null;
    const f = famille(eq), hs = eq.joignable === false, box = el("div", "eq-config eq-commandes"), fin = el("div", "eq-cartes" + (hs ? " eq-hs" : "")), re = typeof rendreFn === "function" ? rendreFn : () => {};
    box.setAttribute("data-famille", f); box.setAttribute("data-id", eq.id);
    if (f === "store") configStore(eq, box, hs);
    else if (f === "chauffage") C.chauffage(eq, fin);
    else if (f === "serrure") C.serrure(eq, fin);
    else if (f === "centrale") C.centrale(eq, fin);
    else if (f === "vanne") C.vanne(eq, fin);
    else if (f === "sirene") C.sirene(eq, fin, re);
    else if (f === "robot") C.robot(eq, fin);
    else if (f === "purificateur") C.purificateur(eq, fin);
    else if (f === "enceinte") C.enceinte(eq, fin);
    else if (f === "presence") C.presence(eq, fin, re);
    else if (f === "air") C.air(eq, fin);
    else if (f === "ouverture") C.etat(eq, fin, de(eq, "ouvert"), "orange");
    else if (f === "alarme") C.etat(eq, fin, caps(eq).filter((x) => ALERTES[x.cap])[0], "rouge");
    else if (f === "mouvement") C.mouvement(eq, fin);
    else if (f === "telecommande") C.telecommande(eq, fin, { basculer: (d) => APP.applyLights([d.id], { on: d.isOn !== true }, d.isOn === true ? "OFF." : "ON."), ouvrirElement: () => {}, rendre: re });
    else {
      const c = el("div", "eq-carte"); caps(eq).filter(reglable).forEach((x) => c.appendChild(C.reglage(eq, x)));
      if (c.firstChild) fin.appendChild(c); else { const m = mesures(eq); if (m) fin.appendChild(m); }
    }
    if (hs) { fin.setAttribute("inert", ""); box.insertBefore(el("div", "eq-note", "Injoignable : dernières valeurs connues, aucune commande."), box.firstChild); }
    if (fin.childNodes.length) box.appendChild(fin);
    return box.childNodes.length ? box : null;
  }
  APP.equipements = { charger: charger, liste: () => liste, existe: () => existe, filtre: () => filtre, famille: famille, categorie: categorie, ouvrirCategorie: ouvrirCategorie, raisons: raisons, montrer: montrer, tuile: tuileHors,
    commandes: commandes, configurable: configurable, lumiere: (eq) => { const f = famille(eq); return (f === "lampe" || f === "prise") && !eq.absent ? lumiere(eq, f, eq.joignable === false, APP.applyLights) : null; }, aReglage: (eq) => configurable(eq) && caps(eq).some(reglable), dessin: (eq) => dessin(eq, famille(eq)) };
  // Écriture générique : équipement relu remplacé dans la liste (sans attendre la lecture suivante) ; échec : relecture
  C.surEquipement((e, id) => {
    if (!vue) return;
    if (!e) { charger(true); return; }
    const i = liste.findIndex((x) => x.id === id);
    if (i >= 0) liste[i] = Object.assign({}, e, { piece: liste[i].piece, nouveau: liste[i].nouveau });
    rendre();
  });
  charger();
})();
// FIN
