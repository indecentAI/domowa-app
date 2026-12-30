// @zone equipements-vue | Cartes des ouvrants et de la sécurité (APP.cartes) : serrure, alarme, vanne, sirène, robot, code d'ouverture par hub, saisie du code (jamais gardée)
(function () {
  const el = APP.el;
  const { inactif, deuxAppuis, ecrire, carte, grand, expose, peut, action, lier, reglage, bloc, rangee, pas, de, texte, num, nb } = APP.cartes;

  // ---------- ouvrants et sécurité (V2.2 ha-ouvrants ; décision du 24/11 : basiques, « un peu comme des switch », piste ON / OFF q-segs) ----------
  // Serrure, alarme, vanne, sirène : piste de deux états (q-segs) ; le sens risqué (déverrouiller, désarmer, ouvrir une vanne, déclencher la sirène) en deux appuis
  // (« Confirmer ? », 5 s), l'autre en un appui ; toutes sensibles pour le serveur : confirm envoyé dans les deux cas. Jamais dans un groupe, une scène, une animation ni Tout OFF.
  // Code d'alarme ou de serrure (code_format déclaré) : champ masqué tapé à chaque fois, clavier chiffres ou texte (clavier_code) ; gardé en mémoire 30 s au plus après la
  // dernière frappe (reconstruction de la configuration), effacé à l'envoi, au changement de sélection ou de vue (effacerCode) ; jamais stocké, journalisé ni renvoyé.
  let saisie = null, saisieT = null, numCode = 0;
  function oublierSaisie() { saisie = null; if (saisieT) { clearTimeout(saisieT); saisieT = null; } }
  const saisieEnCours = () => (saisie ? { id: saisie.cle.split("|")[0] } : null);
  // Étape ergonomie : refus dit près du champ (gardé jusqu'à la frappe suivante) ; boutons qui exigent le code inactifs tant qu'il est vide (exiger)
  const refus = {};
  function champCode(eq, c) {
    const cle = eq.id + "|" + c.element, i = el("input", "eq-saisie eq-codesaisi");
    i.type = "password"; i.autocomplete = "off"; i.setAttribute("autocomplete", "off"); i.setAttribute("aria-label", "Code");
    i.setAttribute("inputmode", c.clavier_code === "chiffres" ? "numeric" : "text"); i.maxLength = 64; i.spellcheck = false;
    i.placeholder = "Code";
    if (saisie && saisie.cle === cle) i.value = saisie.v;
    const note = el("div", "eq-note eq-codenote"), exigeants = [];
    const maj = () => {
      const vide = !i.value;
      note.textContent = refus[cle] || (vide && exigeants.length ? "Tapez d'abord le code." : ""); note.classList.toggle("err", !!refus[cle]); note.hidden = !note.textContent;
      exigeants.forEach((b) => { b.disabled = vide; });
    };
    i.setAttribute("aria-describedby", note.id = "eqCode" + (++numCode));
    i.oninput = () => { delete refus[cle]; saisie = { cle, v: i.value }; if (saisieT) clearTimeout(saisieT); saisieT = setTimeout(() => { oublierSaisie(); i.value = ""; maj(); }, 30000); maj(); };
    i.onclick = (e) => { if (e) e.stopPropagation(); };
    const r = el("div", "eq-rangee"); r.appendChild(el("span", "eq-l", "Code")); r.appendChild(i);
    const z = el("div", "eq-codezone"); z.appendChild(r); z.appendChild(note);
    return { r: z, lire: () => i.value, vider: () => { i.value = ""; oublierSaisie(); maj(); },
      exiger: (l) => { l.forEach((b) => { if (!b.classList.contains("eq-inactif") && b.getAttribute("aria-pressed") !== "true") exigeants.push(b); }); maj(); },
      refuse: (err) => { if (/^Code refusé/.test(err)) refus[cle] = err; } };
  }
  // Piste de deux états : choix [[code, libellé, classe (on | off), risqué]] ; actif : code actif ; choisir(code) : envoi (sans fonction : inactive)
  function deuxEtats(cle, choix, actif, lib, choisir) {
    const s = el("div", "q-segs eq-segs eq-segs-l"); if (lib) s.setAttribute("aria-label", lib);
    choix.forEach((x) => {
      const b = el("button", "q-seg" + (x[0] === actif ? " sel " + x[2] : ""), x[1]); b.setAttribute("aria-pressed", x[0] === actif ? "true" : "false");
      if (!choisir) inactif(b);
      else if (x[3] && x[0] !== actif) deuxAppuis(b, cle + "|" + x[0], "Confirmer ?", () => choisir(x[0]));
      else b.onclick = (e) => { if (e) e.stopPropagation(); if (x[0] !== actif) choisir(x[0]); };
      s.appendChild(b);
    });
    return s;
  }
  const ETAT_VERROU = { locked: "lock", locking: "lock", unlocked: "unlock", unlocking: "unlock", open: "unlock", opening: "unlock" };
  // Code requis avant l'envoi (le serveur le vérifie aussi) : bandeau, rien envoyé
  function avecCode(eq, c, champ, requis, valeur, ok) {
    const v = champ ? champ.lire() : "";
    if (requis && !v) { APP.banner("Tapez le code.", "warn"); return; }
    const o = { confirm: true, ok, echec: champ ? champ.refuse : undefined };
    if (champ && v) o.options = { code: v };
    if (champ) champ.vider();
    ecrire(eq, c, valeur, o);
  }
  function serrure(eq, box) {
    const c = de(eq, "verrou"), k = carte("Serrure"), v = c && c.valeur;
    k.appendChild(grand(texte(c), v === "unlocked" || v === "open" ? "orange" : v === "jammed" ? "rouge" : v === "locked" ? "vert" : ""));
    if (expose(c)) {
      const champ = c.clavier_code ? champCode(eq, c) : null;
      if (champ) k.appendChild(champ.r);
      const s = deuxEtats(eq.id + "|verrou", [["lock", "Verrouillée", "on", false], ["unlock", "Déverrouillée", "off", true]], c.prevu ? null : ETAT_VERROU[v] || null, "Serrure",
        peut(c) ? (x) => avecCode(eq, c, champ, !!champ, x, x === "lock" ? "Verrouillage demandé." : "Déverrouillage demandé.") : null);
      k.appendChild(s);
      if (champ) champ.exiger([...s.children]);
      if (v === "jammed") k.appendChild(el("div", "eq-note", "La serrure signale un blocage : vérifiez la porte."));
    }
    box.appendChild(k);
  }
  function centrale(eq, box) {
    const c = de(eq, "alarme"), k = carte("Alarme"), v = c && typeof c.valeur === "string" ? c.valeur : null;
    const arme = !!v && v !== "disarmed" && v !== "disarming";
    k.appendChild(grand(texte(c), v === "triggered" ? "rouge" : arme && !c.prevu ? "vert" : ""));
    if (expose(c)) {
      const modes = (c.options || []).filter((x) => x.code !== "disarm"), champ = c.clavier_code ? champCode(eq, c) : null;
      const reqArme = !!champ && c.code_requis !== false;
      if (champ) k.appendChild(champ.r);
      const envoi = (x) => avecCode(eq, c, champ, x === "disarm" ? !!champ : reqArme, x, x === "disarm" ? "Désarmement demandé." : "Armement demandé.");
      const actif = v && !c.prevu ? (arme ? "arm" : "disarm") : null;
      if (modes.length < 2) {
        const s = deuxEtats(eq.id + "|alarme", [["disarm", "Désarmée", "off", true], ["arm", "Armée", "on", false]], actif, "Alarme", peut(c) ? (x) => { if (x === "disarm" || modes.length) envoi(x === "arm" ? modes[0].code : x); } : null);
        k.appendChild(s);
        if (champ) champ.exiger(reqArme ? [...s.children] : [s.children[0]]);
      } else {
        // Étape audit-suite : plusieurs modes d'armement : « Désarmer » (deux appuis) puis un bouton par mode (un appui), l'état lu en surbrillance ; jamais « Armée » sans mode
        const g = el("div", "eq-modes"); g.setAttribute("role", "group"); g.setAttribute("aria-label", "Alarme");
        const bouton = (x, lib, aria, sel, risque) => {
          const b = el("button", "eq-pre" + (sel ? " sel" : ""), lib);
          b.setAttribute("aria-pressed", sel ? "true" : "false"); if (aria) b.setAttribute("aria-label", aria);
          if (!peut(c)) inactif(b);
          else if (risque && !sel) deuxAppuis(b, eq.id + "|alarme|" + x, "Confirmer ?", () => envoi(x));
          else b.onclick = (e) => { if (e) e.stopPropagation(); if (!sel) envoi(x); };
          g.appendChild(b);
          return b;
        };
        const off = bouton("disarm", actif === "disarm" ? "Désarmée" : "Désarmer", "", actif === "disarm", true);
        off.classList.add("eq-desarmer");
        g.appendChild(el("span", "eq-l", "Armer"));
        const l = modes.map((x) => bouton(x.code, x.libelle.replace(/^Armer \((.*)\)$/, "$1").replace(/^./, (m) => m.toUpperCase()), x.libelle, !c.prevu && v === x.code.replace(/^arm_/, "armed_"), false));
        k.appendChild(g);
        if (champ) champ.exiger(reqArme ? [off].concat(l) : [off]);
      }
    }
    box.appendChild(k);
  }
  function vanne(eq, box) {
    const c = de(eq, "ouverture"), p = de(eq, "position"), k = carte("Vanne"), v = c && c.valeur;
    const ouverte = v === "open" || v === "opening", pos = num(p);
    k.appendChild(grand(texte(c), ouverte ? "bleu" : "", pos !== null ? nb(pos, 0) + " %" : ""));
    if (expose(c)) {
      const o = (c.options || []).map((x) => x.code), ch = [];
      if (o.indexOf("open") >= 0) ch.push(["open", "Ouverte", "on", true]);
      if (o.indexOf("close") >= 0) ch.push(["close", "Fermée", "off", false]);
      k.appendChild(deuxEtats(eq.id + "|vanne", ch, c.prevu ? null : v === "open" || v === "opening" ? "open" : v === "closed" || v === "closing" ? "close" : null, "Vanne",
        peut(c) ? (x) => ecrire(eq, c, x, { confirm: true, ok: x === "open" ? "Ouverture demandée." : "Fermeture demandée." }) : null));
      if (o.indexOf("stop") >= 0 && (v === "opening" || v === "closing")) { const b = action("■ Arrêt"); lier(b, c, () => ecrire(eq, c, "stop", { confirm: true })); k.appendChild(b); }
    }
    if (p && expose(p)) k.appendChild(reglage(eq, p));
    box.appendChild(k);
  }
  // Sirène : ON en deux appuis (déclencher), OFF en un ; ton, volume et durée seulement s'ils sont déclarés : choisis ici, envoyés avec le ON (sinon : ceux de l'appareil)
  const sons = {};
  function sirene(eq, box, rendre) {
    const c = de(eq, "sirene"), k = carte("Sirène"), cle = eq.id + "|" + (c ? c.element : "");
    const p = sons[cle] || (sons[cle] = { ton: null, volume: null, duree: null });
    k.appendChild(grand(c && c.valeur === true ? "ON" : c && c.valeur === false ? "OFF" : "—", c && c.valeur === true ? "rouge" : ""));
    if (!expose(c)) { box.appendChild(k); return; }
    const opts = () => { const o = {}; if (p.ton !== null) o.ton = p.ton; if (p.volume !== null) o.volume = p.volume; if (p.duree !== null) o.duree = p.duree; return Object.keys(o).length ? o : undefined; };
    k.appendChild(deuxEtats(cle, [[true, "ON", "on", true], [false, "OFF", "off", false]], typeof c.valeur === "boolean" ? c.valeur : null, "Sirène",
      peut(c) ? (x) => ecrire(eq, c, x, { confirm: true, options: x === true ? opts() : undefined, ok: x === true ? "Sirène déclenchée." : "Sirène arrêtée." }) : null));
    const re = () => { if (rendre) rendre(); };
    if (Array.isArray(c.tons) && c.tons.length) {
      const r = bloc("Ton"), g = el("div", "eq-pres"); g.setAttribute("role", "group"); g.setAttribute("aria-label", "Ton");
      [{ code: null, libelle: "Par défaut" }].concat(c.tons).forEach((x) => {
        const b = el("button", "eq-pre" + (p.ton === x.code ? " sel" : ""), x.libelle); b.setAttribute("aria-pressed", p.ton === x.code ? "true" : "false");
        b.onclick = (e) => { if (e) e.stopPropagation(); p.ton = x.code; re(); };
        g.appendChild(b);
      });
      r.appendChild(g); k.appendChild(r);
    }
    if (c.volume_reglable) k.appendChild(rangee("Volume", pas(p.volume === null ? "Par défaut" : p.volume + " %", "Volume",
      p.volume === 0 ? null : () => { p.volume = p.volume === null ? 50 : Math.max(0, p.volume - 10); re(); }, p.volume === 100 ? null : () => { p.volume = p.volume === null ? 50 : Math.min(100, p.volume + 10); re(); })));
    if (c.duree_reglable) k.appendChild(rangee("Durée", pas(p.duree === null ? "Par défaut" : p.duree + " s", "Durée",
      p.duree === 5 ? null : () => { p.duree = p.duree === null ? 30 : Math.max(5, p.duree - 5); re(); }, p.duree === 300 ? null : () => { p.duree = p.duree === null ? 30 : Math.min(300, p.duree + 5); re(); })));
    if (c.tons || c.volume_reglable || c.duree_reglable) k.appendChild(el("div", "eq-note", "Ton, volume et durée : envoyés avec le prochain ON."));
    box.appendChild(k);
  }
  // Robot (aspirateur, tondeuse ; V2.2 ha-media-robots) : état, commandes déclarées en boutons (un appui), vitesse d'aspiration par type ; rien de sensible
  const ORDRE_ROBOT = ["start", "start_mowing", "pause", "stop", "return_to_base", "dock", "clean_spot", "locate"];
  function robot(eq, box) {
    const c = de(eq, "robot"), k = carte("Robot"), v = c && c.valeur;
    k.appendChild(grand(texte(c), v === "error" ? "rouge" : v === "cleaning" || v === "mowing" ? "vert" : ""));
    if (expose(c)) {
      const g = el("div", "eq-pres"); g.setAttribute("role", "group"); g.setAttribute("aria-label", "Commandes du robot");
      (c.options || []).slice().sort((a, b) => ORDRE_ROBOT.indexOf(a.code) - ORDRE_ROBOT.indexOf(b.code)).forEach((x) => {
        const b = el("button", "eq-pre", x.libelle);
        lier(b, c, () => ecrire(eq, c, x.code, { ok: x.libelle + " : demandé." }));
        g.appendChild(b);
      });
      k.appendChild(g);
    }
    const vi = de(eq, "vitesse_predefinie");
    if (vi) k.appendChild(reglage(eq, vi));
    box.appendChild(k);
  }
  // Ouvrant (store, volet, porte de garage) : code de l'option qui correspond à un sens (DIRIGERA : up, down, stopped ; Home Assistant : open, close, stop) ; absente : null
  const SENS_OUVERTURE = { monte: ["up", "open"], descend: ["down", "close"], stop: ["stopped", "stop"] };
  function codeOuverture(c, sens) { const o = ((c && c.options) || []).map((x) => x.code); return (SENS_OUVERTURE[sens] || []).filter((x) => o.indexOf(x) >= 0)[0] || null; }

  Object.assign(APP.cartes, {
    serrure, centrale, vanne, sirene, codeOuverture, deuxEtats, robot,
    // employés par les autres fichiers de cartes
    oublierSaisie, saisieEnCours,
  });
})();
// FIN
