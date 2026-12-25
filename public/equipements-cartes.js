// @zone equipements-vue | Cartes de la vue Équipements par famille (APP.cartes, dernier des fichiers de cartes : après equipements-lecture, -widgets, -securite, -climat, -carte-hub ; avant equipements.js) : consommation d'une prise, purificateur, enceinte, capteur d'air, ouverture et alarmes, mouvement, télécommande et lampes liées, mise à jour d'un appareil
// Règles communes aux fichiers de cartes (décisions : claude/cartes-v2.1.md du projet) : une carte est construite selon les capacités exposées, jamais construite puis cachée.
// 21/11 (commandes-exposees) : une commande que le hub ne déclare pas écrivable n'est pas construite (une valeur d'état utile reste affichée en texte : mode, vitesse, durée,
// programmation) ; exposée mais appareil injoignable : construite, inactive. Deux appuis : remise à zéro, installation. Aucun accès au document au chargement (essais unitaires dans node:vm).
(function () {
  const el = APP.el;
  const {
    de, texte, date, mille, num, nb, qualite, MOT, caps, pluriel, pire, depuis, deux, vu, carte, grand, expose, action, peut, deuxAppuis, ecrire, inactif, onoffCap,
    pisteCap, ligne, rond, curseur, pastille, barre, lier, identifier, reglage, rangee, piste, pas, occupes, surEquipement,
  } = APP.cartes;

  // ---------- configurations par famille ----------
  // Prise à mesure : consommation (cartes, section 7) ; remise à zéro en deux appuis
  function consommation(eq) {
    const p = de(eq, "puissance"), e = de(eq, "energie"), r = de(eq, "remise_energie"), a = de(eq, "courant"), t = de(eq, "tension");
    if (!p && !e && !r && !a && !t) return null;
    const c = carte("Consommation");
    if (p) c.appendChild(grand(texte(p)));
    const g = el("div", "eq-mes");
    const m = (lib, val) => { const x = el("div", "eq-m"); x.appendChild(el("span", "", lib)); x.appendChild(el("b", "", val)); g.appendChild(x); };
    if (r && typeof r.mesure === "number") m(r.depuis ? "Depuis le " + date(r.depuis) : "Depuis la remise à zéro", mille(r.mesure, 2) + " kWh");
    if (e) m("Énergie totale", texte(e));
    if (a) m(a.libelle, texte(a));
    if (t) m(t.libelle, texte(t));
    if (g.childNodes.length) c.appendChild(g);
    if (expose(r)) {
      const b = action("Remettre le compteur à zéro");
      if (peut(r)) deuxAppuis(b, eq.id + "|remise", "Toucher encore pour remettre à zéro", () => ecrire(eq, r, undefined, { ok: "Compteur remis à zéro." })); else inactif(b);
      c.appendChild(b);
    }
    return c;
  }
  const MODES_PURIF = [["auto", "Auto"], ["low", "Bas"], ["medium", "Moyen"], ["high", "Haut"]];
  function purificateur(eq, box) {
    const o = de(eq, "onoff"), v = de(eq, "vitesse_predefinie"), n = de(eq, "niveau"), pm = de(eq, "pm25"), f = de(eq, "filtre");
    const c = carte("");
    if (expose(o)) c.appendChild(onoffCap(eq, o, "ON / OFF"));
    if (expose(v)) {
      c.appendChild(el("div", "eq-l", "Mode"));
      c.appendChild(pisteCap(eq, v, MODES_PURIF.filter((x) => (v.options || []).some((y) => y.code === x[0])), "Mode"));
    } else if (v) c.appendChild(ligne("Mode", texte(v)));
    if (n) {
      const auto = v && v.valeur === "auto", max = typeof n.max === "number" ? n.max : null, min = typeof n.min === "number" ? n.min : 0, x = num(n);
      const r = el("div", "eq-rangee eq-vitesse" + (auto ? " eq-gris" : ""));
      r.appendChild(el("span", "eq-l", "Vitesse manuelle"));
      r.appendChild(el("b", "", (x === null ? "—" : nb(x, 0)) + (max !== null ? " / " + max : "")));
      c.appendChild(r);
      // Toucher la vitesse en Auto passe en manuel (la commande de vitesse suffit, d'après la bibliothèque : setMotorState) ; non exposée : valeur seule
      if (expose(n)) {
      const envoyer = peut(n) ? (val) => ecrire(eq, n, Math.max(min, Math.min(max === null ? val : max, Math.round(val)))) : null;
      const l = el("div", "eq-posrow" + (auto ? " eq-gris" : ""));
      const a = rond("−", "Vitesse : moins"), b = rond("+", "Vitesse : plus");
      if (envoyer) { a.onclick = () => envoyer((x === null ? min : x) - 1); b.onclick = () => envoyer((x === null ? min : x) + 1); } else { inactif(a); inactif(b); }
      l.appendChild(a); l.appendChild(curseur(min, max === null ? 100 : max, x, "Vitesse manuelle", "", envoyer)); l.appendChild(b);
      c.appendChild(l);
      if (auto) c.appendChild(el("div", "eq-note", "En Auto : toucher la vitesse passe en manuel."));
      }
    }
    if (c.childNodes.length) box.appendChild(c);
    if (pm) {
      const a = carte("Air"), q = qualite("pm25", num(pm)), g = grand(texte(pm));
      if (q) { const w = el("div", "eq-qual"); pastille(w, q); w.appendChild(g); w.appendChild(el("span", "eq-mot", MOT[q])); a.appendChild(w); } else a.appendChild(g);
      box.appendChild(a);
    }
    if (f) {
      const k = carte("Filtre"), vie = num(f), u = typeof f.utilise === "number" ? f.utilise : null, alerte = caps(eq).some((x) => x.cap === "probleme" && x.valeur === true && /filtre/i.test(x.libelle || ""));
      if (vie && u !== null) {
        k.appendChild(barre(100 * u / vie, alerte ? "usure alerte" : "usure"));
        k.appendChild(ligne("Jours restants", String(Math.max(0, Math.round((vie - u) / 1440)))));
      }
      if (u !== null) k.appendChild(ligne("Utilisé depuis", pluriel(Math.round(u / 1440), "jour")));
      if (vie !== null) k.appendChild(ligne("Durée de vie", pluriel(Math.round(vie / 1440), "jour")));
      if (alerte) k.appendChild(el("div", "eq-raison", "Filtre à changer"));
      box.appendChild(k);
    }
  }
  const LECT = '<svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5v14l11-7z"/></svg>';
  const PAUSE = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M8 5v14M16 5v14"/></svg>';
  const joue = (eq) => { const l = de(eq, "lecture"); return !!(l && typeof l.valeur === "string" && /playing$/i.test(l.valeur)); };
  // Lecture / pause (tuile et configuration) : code de l'option selon le hub (DIRIGERA playbackPlaying, playbackPaused… ; Home Assistant play, pause… : V2.2 ha-media-robots)
  const SENS_LECTURE = { play: ["playbackPlaying", "play"], pause: ["playbackPaused", "pause"], previous: ["playbackPrevious", "previous"], next: ["playbackNext", "next"] };
  function codeLecture(c, k) { const o = ((c && c.options) || []).map((x) => x.code); return (SENS_LECTURE[k] || []).filter((x) => o.indexOf(x) >= 0)[0] || null; }
  function lecturePause(eq, cls) {
    const l = de(eq, "lecture"), jo = joue(eq), k = codeLecture(l, jo ? "pause" : "play"), b = rond(jo ? PAUSE : LECT, jo ? "Pause" : "Lecture", cls + (jo ? " on" : ""));
    return k ? lier(b, l, () => ecrire(eq, l, k)) : inactif(b);
  }
  // Répétition : valeurs de repeat non documentées par la bibliothèque, jamais écrivable : non affichée (commande non exposée)
  function enceinte(eq, box) {
    const l = de(eq, "lecture"), m = de(eq, "media"), vol = de(eq, "volume"), mu = de(eq, "muet");
    const c = carte("En cours");
    c.appendChild(el("div", "eq-media", m && m.valeur ? m.valeur : "Rien en cours"));
    if (expose(l)) {
      const r = el("div", "eq-lecteur");
      const pr = codeLecture(l, "previous"), su = codeLecture(l, "next");
      r.appendChild(pr ? lier(rond("⏮", "Précédent"), l, () => ecrire(eq, l, pr)) : inactif(rond("⏮", "Précédent")));
      r.appendChild(lecturePause(eq, "eq-grandrond eq-lect"));
      r.appendChild(su ? lier(rond("⏭", "Suivant"), l, () => ecrire(eq, l, su)) : inactif(rond("⏭", "Suivant")));
      c.appendChild(r);
    }
    if (vol) {
      const muet = !!(mu && mu.valeur === true), r = el("div", "eq-posrow" + (muet ? " eq-gris" : ""));
      if (expose(mu)) r.appendChild(lier(rond(muet ? "🔇" : "🔈", muet ? "Muet : remettre le son" : "Muet", muet ? "sel" : ""), mu, () => ecrire(eq, mu, !muet)));
      if (expose(vol)) r.appendChild(curseur(0, 100, num(vol), "Volume", "", peut(vol) ? (v) => ecrire(eq, vol, v) : null)); else r.appendChild(el("span", "eq-l", "Volume"));
      r.appendChild(el("span", "eq-volv", muet ? "muet" : (num(vol) === null ? "—" : nb(num(vol), 0)) + " %"));
      c.appendChild(r);
    }
    box.appendChild(c);
    const o = carte("Options"), al = de(eq, "aleatoire"), i = identifier(eq);
    // V2.2 ha-media-robots : ON / OFF, source, mode sonore, répétition (lecteurs de Home Assistant) : commandes par type, seulement si exposées
    // libellés propres à la carte (une source de Home Assistant porte le nom de l'entité)
    const LIB = { onoff: "ON / OFF", source: "Source", repetition: "Répétition" };
    ["onoff", "source", "mode", "repetition"].forEach((k) => { const x = de(eq, k); if (expose(x)) o.appendChild(reglage(eq, LIB[k] ? Object.assign({}, x, { libelle: LIB[k] }) : x)); });
    if (expose(al)) o.appendChild(rangee("Lecture aléatoire", onoffCap(eq, al, "Lecture aléatoire")));
    if (i) o.appendChild(i);
    if (o.childNodes.length > 1) box.appendChild(o);
  }
  // Capteur d'air (cartes, section 11) : qualité (mot en grand, chaque mesure avec sa pastille, min / max), température et humidité
  function air(eq, box) {
    const q = ["pm25", "cov", "co2"].map((k) => de(eq, k)).filter((c) => c && num(c) !== null), p = pire(caps(eq));
    if (q.length && p) {
      const c = carte("Qualité de l'air"), w = el("div", "eq-qual");
      pastille(w, p.mot); w.appendChild(grand(MOT[p.mot])); c.appendChild(w);
      q.forEach((m) => {
        const r = el("div", "eq-qligne"); r.setAttribute("data-cap", m.cap);
        pastille(r, qualite(m.cap, num(m))); r.appendChild(el("span", "eq-l", m.libelle)); r.appendChild(el("b", "", m.cap === "cov" ? mille(num(m), 0) : texte(m)));
        c.appendChild(r);
        if (typeof m.mini === "number" || typeof m.maxi === "number") c.appendChild(el("div", "eq-note eq-minmax", "mesuré : min " + (typeof m.mini === "number" ? mille(m.mini, 0) : "—") + " · max " + (typeof m.maxi === "number" ? mille(m.maxi, 0) : "—")));
      });
      box.appendChild(c);
    }
    const th = ["temperature", "humidite"].map((k) => de(eq, k)).filter(Boolean);
    if (th.length) {
      const c = carte("Température et humidité"), g = el("div", "eq-mes");
      th.forEach((m) => { const x = el("div", "eq-m"); x.setAttribute("data-cap", m.cap); x.appendChild(el("span", "", m.libelle)); x.appendChild(el("b", "", texte(m))); g.appendChild(x); });
      c.appendChild(g); box.appendChild(c);
    }
  }
  // Ouverture, fuite et autres alarmes : état (mot en grand, « depuis… » quand le serveur le sait : étape evenements)
  function etat(eq, box, c, cls) {
    const k = carte("État");
    k.appendChild(grand(texte(c), c.valeur === true ? cls : "", depuis(c.depuis)));
    box.appendChild(k);
  }
  // Mouvement (cartes, section 14) : état, réglages du capteur (sensorConfig : durée par minute, programmation, début et fin), appareils commandés (lecture)
  const SOLEIL = { sunset: "Coucher du soleil", sunrise: "Lever du soleil" };
  // Condition d'horaire -> texte envoyé (« 22:00 », « sunset-30 ») ; horaire complet : « debut|fin »
  const versTexte = (c) => (!c ? "" : SOLEIL[c.time] ? c.time + (c.offset ? (c.offset > 0 ? "+" : "") + c.offset : "") : c.time);
  const decaler = (hhmm, m) => { const p = String(hhmm).split(":"), t = ((+p[0] * 60 + +p[1] + m) % 1440 + 1440) % 1440; return deux(Math.floor(t / 60)) + ":" + deux(t % 60); };
  function condition(eq, ho, lib, cle, soleilDefaut, heureDefaut) {
    const c = ho[cle], soleil = !!(c && SOLEIL[c.time]), w = el("div", "eq-cond");
    const envoyer = peut(ho.c) ? (n) => { const x = { debut: ho.debut, fin: ho.fin }; x[cle] = n; if (x.debut && x.fin) ecrire(eq, ho.c, versTexte(x.debut) + "|" + versTexte(x.fin)); } : null;
    w.appendChild(rangee(lib, piste([["heure", "Heure"], ["soleil", "Soleil"]], c ? (soleil ? "soleil" : "heure") : null, lib,
      envoyer ? (k) => envoyer(k === "soleil" ? { time: soleilDefaut, offset: 0 } : { time: heureDefaut }) : null)));
    if (c) {
      const o = c.offset || 0;
      const bouger = (m) => (soleil ? { time: c.time, offset: Math.max(-180, Math.min(180, o + m)) } : { time: decaler(c.time, m) });
      w.appendChild(pas(soleil ? SOLEIL[c.time] + (o ? (o < 0 ? " − " : " + ") + Math.abs(o) + " min" : "") : c.time, lib,
        envoyer ? () => envoyer(bouger(-15)) : null, envoyer ? () => envoyer(bouger(15)) : null));
    }
    return w;
  }
  function mouvement(eq, box) {
    const pr = de(eq, "presence"), lx = de(eq, "lux"), k = carte("État");
    const g = grand(texte(pr), pr.valeur === true ? "orange" : "", (pr.valeur === true ? "" : vu(pr.derniere)) || " "); // ancienneté posée par l'historique
    k.appendChild(g);
    if (lx) k.appendChild(ligne(lx.libelle, texte(lx)));
    box.appendChild(k);
    if (APP.historique) APP.historique.monter(eq, box, g.querySelector("small")); // étape historique-presence : frise et activité des 24 dernières heures
    const du = de(eq, "duree_allumage"), pg = de(eq, "programmation"), ho = de(eq, "horaire");
    if (du || pg) {
      const r = carte("Réglages du capteur");
      if (du && !expose(du)) r.appendChild(ligne("Lumières ON pendant", num(du) === null ? "—" : Math.round(num(du) / 60) + " min"));
      else if (du) {
        const m = num(du) === null ? null : Math.round(num(du) / 60), env = peut(du) ? (x) => ecrire(eq, du, Math.max(1, x) * 60) : null;
        r.appendChild(rangee("Lumières ON pendant", pas(m === null ? "—" : m + " min", "Lumières ON pendant", env && m !== null && m > 1 ? () => env(m - 1) : null, env && m !== null ? () => env(m + 1) : null)));
      }
      if (expose(pg)) r.appendChild(rangee("Programmation horaire", onoffCap(eq, pg, "Programmation horaire")));
      else if (pg) r.appendChild(ligne("Programmation horaire", texte(pg)));
      if (pg && pg.valeur === true && ho && !expose(ho)) r.appendChild(ligne("Horaire", [ho.debut, ho.fin].map((x) => (!x ? "—" : SOLEIL[x.time] ? SOLEIL[x.time] + (x.offset ? (x.offset < 0 ? " − " : " + ") + Math.abs(x.offset) + " min" : "") : x.time)).join(" → ")));
      else if (pg && pg.valeur === true && ho) {
        const h = { c: ho, debut: ho.debut, fin: ho.fin };
        r.appendChild(condition(eq, h, "Début", "debut", "sunset", "22:00"));
        r.appendChild(condition(eq, h, "Fin", "fin", "sunrise", "07:00"));
      }
      box.appendChild(r);
    }
    lies(eq, box, "Appareils commandés", null);
  }
  // Lampes liées (remoteLinks, liens faits dans l'application IKEA, lecture) : ⏻ par lampe (routes de la vue Lumières) et › vers sa configuration ; element : seulement celles de ce mode
  function lies(eq, box, titre, ctx, element) {
    const l = (eq.lies || []).filter((x) => !element || (x.par || []).indexOf(element) >= 0);
    if (!l.length) return null;
    const c = titre === null ? box : carte(titre);
    l.forEach((x) => {
      const r = el("div", "eq-lie"), d = APP.find ? APP.find(APP.devices || [], x.element) : null;
      r.appendChild(el("span", "eq-l", x.nom));
      if (ctx && d) {
        const b = rond('<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 3v8M6.3 6.8a8 8 0 1 0 11.4 0"/></svg>', x.nom + " : " + (d.isOn ? "OFF" : "ON"), "eq-power" + (d.isOn ? " on" : ""));
        if (d.reachable !== false) b.onclick = () => ctx.basculer(d); else inactif(b);
        r.appendChild(b);
      }
      if (ctx && ctx.ouvrirElement) { const g = rond("›", x.nom + " : configuration", "eq-suite"); g.onclick = () => ctx.ouvrirElement(x.element); r.appendChild(g); }
      c.appendChild(r);
    });
    if (c !== box) box.appendChild(c);
    return c;
  }
  // « Ajouter des lampes… » (V2.1 étape telecommande-lampes) : liste des lumières et prises du hub non commandées par ce mode (options de lier), cases à cocher ; « Ajouter » envoie
  // une commande par lampe, l'une après l'autre (confirm : modifie la configuration du hub). Retrait : application IKEA (aucune commande du hub). État gardé ici pendant les relectures.
  const choixLier = {};
  function ajouter(eq, c, box, rendre) {
    const k = eq.id + "|" + c.element, st = choixLier[k];
    if (!st) {
      const b = action((c.options || []).length ? "Ajouter des lampes…" : "Toutes les lampes sont déjà commandées");
      if (!(c.options || []).length) inactif(b); else lier(b, c, () => { choixLier[k] = { choisis: [], envoi: null }; rendre(); });
      box.appendChild(b);
      return;
    }
    const liste = el("div", "eq-lierliste"); liste.setAttribute("role", "group"); liste.setAttribute("aria-label", "Lampes à ajouter");
    (c.options || []).forEach((o) => {
      const pris = st.choisis.indexOf(o.code) >= 0, b = el("button", "eq-liercase" + (pris ? " sel" : ""), o.libelle);
      b.setAttribute("aria-pressed", pris ? "true" : "false");
      if (st.envoi) inactif(b); else b.onclick = (e) => { if (e) e.stopPropagation(); if (pris) st.choisis.splice(st.choisis.indexOf(o.code), 1); else st.choisis.push(o.code); rendre(); };
      liste.appendChild(b);
    });
    box.appendChild(liste);
    box.appendChild(el("div", "eq-note", st.envoi ? "Ajout " + st.envoi.n + " / " + st.envoi.total + "… (quelques secondes par lampe)" : "Une lampe rangée dans un groupe du hub y reste. Pour retirer une lampe d'un mode : application IKEA."));
    const r = el("div", "eq-lierbtns"), ok = action(st.choisis.length ? "Ajouter (" + st.choisis.length + ")" : "Ajouter"), non = action("Annuler");
    if (st.envoi || !st.choisis.length || !peut(c)) inactif(ok); else ok.onclick = (e) => {
      if (e) e.stopPropagation();
      const ids = st.choisis.slice(), total = ids.length;
      let n = 0, cur = eq;
      const suivant = () => {
        if (!ids.length) { delete choixLier[k]; APP.banner(APP.cartes.pluriel(total, "lampe") + (total > 1 ? " ajoutées." : " ajoutée."), "ok"); rendre(); return; }
        const id = ids.shift(); n++;
        st.envoi = { n: n, total: total }; rendre();
        const lc = caps(cur).filter((x) => x.cap === "lier" && x.element === c.element)[0] || c;
        ecrire(cur, lc, id, { confirm: true, apres: (e2) => { if (e2) cur = e2; st.choisis.splice(st.choisis.indexOf(id), 1); suivant(); } });
        if (!occupes[cur.id]) { st.envoi = null; rendre(); } // refus immédiat (commande déjà en cours)
      };
      suivant();
    };
    if (st.envoi) inactif(non); else non.onclick = (e) => { if (e) e.stopPropagation(); delete choixLier[k]; rendre(); };
    r.appendChild(ok); r.appendChild(non);
    box.appendChild(r);
  }
  // Échec d'un ajout : choix gardé, envoi arrêté (l'équipement est relu par la vue)
  surEquipement((e, id) => { if (e === null) Object.keys(choixLier).forEach((k) => { if (k.indexOf(id + "|") === 0 && choixLier[k].envoi) choixLier[k].envoi = null; }); });
  // Télécommande (cartes, section 15 ; V2.1 étape telecommande-lampes) : une carte par mode (élément de la télécommande : « Mode N » s'il y en a plusieurs) : mode de commande (piste si
  // exposé, sinon texte), groupe commandé (groupe du hub commun aux lampes du mode : ON / OFF, luminosité, blanc, chacun s'il est exposé), lampes du mode, « Ajouter des lampes… » (lier exposé).
  const MODE_CAPS = ["mode_commande", "groupe_onoff", "groupe_luminosite", "groupe_temperature", "lier"];
  function telecommande(eq, box, ctx) {
    const els = [];
    (eq.elements || []).forEach((e) => { if (caps(eq).some((c) => c.element === e && MODE_CAPS.indexOf(c.cap) >= 0) || (eq.lies || []).some((x) => (x.par || []).indexOf(e) >= 0)) els.push(e); });
    const rendre = ctx && ctx.rendre ? ctx.rendre : () => {};
    els.forEach((e, i) => {
      const c = carte(els.length > 1 ? "Mode " + (i + 1) : "Lampes commandées");
      const a = (k) => caps(eq).filter((x) => x.cap === k && x.element === e)[0] || null;
      const m = a("mode_commande"), go = a("groupe_onoff"), gl = a("groupe_luminosite"), gt = a("groupe_temperature"), li = a("lier");
      if (expose(m)) c.appendChild(pisteCap(eq, m, (m.options || []).map((o) => [o.code, o.libelle]), "Mode de commande"));
      else if (m && m.valeur !== null && m.valeur !== undefined) c.appendChild(ligne("Commande", texte(m)));
      if (expose(go) || expose(gl) || expose(gt)) {
        const nom = go && go.libelle ? go.libelle : "Groupe commandé";
        c.appendChild(el("div", "eq-sous", nom));
        if (expose(go)) c.appendChild(onoffCap(eq, go, "Groupe : ON / OFF"));
        if (expose(gl)) c.appendChild(rangee("Luminosité · " + (num(gl) === null ? "—" : nb(num(gl), 0) + " %"), curseur(gl.min || 1, gl.max || 100, num(gl), "Luminosité du groupe", "", peut(gl) ? (v) => ecrire(eq, gl, v) : null)));
        if (expose(gt)) c.appendChild(rangee("Blanc · " + (num(gt) === null ? "—" : mille(num(gt), 0) + " K"), curseur(gt.min, gt.max, num(gt), "Blanc du groupe", "", peut(gt) ? (v) => ecrire(eq, gt, v) : null)));
      }
      lies(eq, c, null, ctx, e);
      if (expose(li)) ajouter(eq, li, c, rendre);
      box.appendChild(c);
    });
  }
  // Mise à jour d'un équipement (hors hub, qui a sa carte Logiciel) : « Installer… » en deux appuis, confirm (commande sensible)
  function majInstaller(eq) {
    const k = de(eq, "maj_installer");
    if (!expose(k)) return null;
    // V2.5 étape ha-systeme : version portée par l'élément de la mise à jour (Home Assistant : entité update), pas la version du registre des appareils (même capacité logiciel)
    const c = carte("Logiciel"), l = caps(eq).filter((x) => x.cap === "logiciel" && x.element === k.element)[0] || de(eq, "logiciel");
    c.appendChild(grand("Mise à jour", "orange", l && l.derniere ? l.derniere + " disponible" : "disponible"));
    const b = action("Installer…");
    if (peut(k)) deuxAppuis(b, eq.id + "|maj|" + k.element, "Confirmer l'installation", () => ecrire(eq, k, undefined, { confirm: true, ok: "Installation demandée." })); else inactif(b);
    c.appendChild(b);
    if (l && l.valeur) c.appendChild(ligne("Version installée", String(l.valeur)));
    return c;
  }

  Object.assign(APP.cartes, {
    lecturePause, joue, consommation, purificateur, enceinte, air, etat, mouvement, telecommande, lies, codeLecture, majInstaller,
  });
})();
// FIN
