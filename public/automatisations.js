// @zone automatisations | Onglet Automatisations (étape auto-ecran, #viewAuto, préfixe au- ; règle « Automatisations » de .claude/rules/automatisations.md) : liste des règles
// (état, lancer, tester, ON / OFF, modifier, supprimer ; interrupteur général), éditeur dans la vue (Nom, Si : conditions en groupes ET / OU imbriqués, Pendant : créneaux ; Alors, Sinon, options),
// fenêtre d'une condition ou d'une action (catalogue GET /api/automatisations/sources, lu à l'ouverture de l'éditeur). Réglages réservés à un appareil Admin (classe adm,
// contrôle sur le serveur). Lecture GET /api/automatisations à chaque actualisation (APP.surActualisation), toutes les 5 s tant que l'onglet est ouvert. Entrée du menu : APP.nav.action. Carte « Automatisations » de la ligne Scénario de l'accueil (V2.6 étape accueil-scenario, APP.homeActions).
(function () {
  const $ = APP.$, el = APP.el, VUE = "automatisations";
  let etat = { actif: true, regles: [], bandeaux: [], limites: null }, cat = null, ouverte = false, mode = "liste", brouillon = null, editId = null, modifie = false, envoi = false, pollT = null;

  // --- Libellés
  const MESURES = { temperature: ["Température", "°C"], humidite: ["Humidité", "%"], pression: ["Pression", "hPa"], lux: ["Luminosité", "lx"], ressentie: ["Température ressentie", "°C"],
    vent: ["Vent", "km/h"], rafales: ["Rafales", "km/h"], direction: ["Direction du vent", "°"], precipitation: ["Pluie", "mm"], nuages: ["Nuages", "%"] };
  const CIELS = { soleil: "Ensoleillé", eclaircie: "Éclaircies", nuage: "Nuageux", brouillard: "Brouillard", pluie: "Pluie", neige: "Neige", orage: "Orage" };
  const PREVS = { temperature_max: ["Température maximale", "°C"], temperature_min: ["Température minimale", "°C"], pluie_prob: ["Risque de pluie", "%"] };
  const DOMOWA = { source_panne: "Une source est en panne", meteo_panne: "La météo Internet est en panne", animation_en_cours: "Une animation tourne" };
  const OPS = { "<": "inférieur à", ">": "supérieur à", "<=": "au plus", ">=": "au moins", "=": "égal à", "!=": "différent de", entre: "entre", change: "change", parmi: "parmi", contient: "contient" };
  const JOURS = ["L", "M", "M", "J", "V", "S", "D"], JOURS_LONGS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
  const DEPUIS = [[0, "Aussitôt"], [60, "1 min"], [300, "5 min"], [600, "10 min"], [900, "15 min"], [1800, "30 min"], [3600, "1 h"], [7200, "2 h"], [21600, "6 h"]];
  const REPOS = [[10, "10 s"], [60, "1 min"], [300, "5 min"], [900, "15 min"], [3600, "1 h"], [21600, "6 h"], [86400, "24 h"]];
  const nb = (v) => String(Math.round(v * 100) / 100).replace(".", ",");
  const duree = (s) => (s < 60 ? s + " s" : s < 3600 ? Math.round(s / 60) + " min" : Math.floor(s / 3600) + " h" + (s % 3600 ? " " + Math.round((s % 3600) / 60) + " min" : ""));
  const plur = (n, m) => n + " " + m + (n > 1 ? "s" : "");
  const appareil = (id) => (cat && cat.appareils.find((a) => a.id === id)) || null;
  const nomAppareil = (id) => { const a = appareil(id); return a ? a.nom : "(appareil absent)"; };
  const champDe = (c, liste) => { const a = appareil(c.id); return a ? a[liste].find((k) => k.element === c.element && k.cap === c.cap) || null : null; };
  const lieuNom = (id) => { if (!id) return "maison"; const l = cat && cat.lieux.find((x) => x.id === id); return l ? l.nom : "lieu"; };
  const nomDans = (l, id) => { const x = (l || []).find((y) => y.id === id); return x ? x.nom : "(absent)"; };
  function valeurTexte(v, k) {
    if (typeof v === "boolean") return v ? "ON" : "OFF";
    if (k && Array.isArray(k.options)) { const o = k.options.find((x) => x.code === v); if (o) return o.libelle; }
    if (typeof v === "number") return nb(v) + (k && k.unite ? " " + k.unite : "");
    return String(v);
  }
  function comparaison(c, k, unite) {
    if (c.op === "change") return "change";
    if (c.op === "entre") return "entre " + nb(c.valeur[0]) + " et " + nb(c.valeur[1]) + (unite ? " " + unite : "");
    if (c.op === "parmi") return "parmi " + c.valeur.map((v) => (CIELS[v] || valeurTexte(v, k))).join(", ");
    const v = typeof c.valeur === "number" ? nb(c.valeur) + (unite ? " " + unite : "") : CIELS[c.valeur] || valeurTexte(c.valeur, k);
    return (c.op === "=" && typeof c.valeur === "boolean" ? "" : OPS[c.op] + " ") + v + (c.retour !== undefined ? " (retour à " + nb(c.retour) + ")" : "");
  }
  const suiviDe = (id) => ((cat && cat.transports) || []).find((x) => x.id === id) || null;
  function libCondition(c) {
    let t = "";
    if (c.source === "equipement") {
      const k = champDe(c, "conditions");
      t = nomAppareil(c.id) + " · " + (k ? k.libelle : c.cap) + (c.partie ? " (" + (c.partie === "bas" ? "bas" : "haut") + ")" : "") + " ";
      t += c.op === "disponible" ? (c.valeur ? "joignable" : "injoignable") : comparaison(c, k, k && k.unite);
    } else if (c.source === "meteo") {
      if (c.mesure === "ciel") t = "Ciel (" + lieuNom(c.lieu) + ") " + comparaison(c);
      else if (c.mesure === "jour") t = c.valeur ? "Il fait jour (" + lieuNom(c.lieu) + ")" : "Il fait nuit (" + lieuNom(c.lieu) + ")";
      else t = MESURES[c.mesure][0] + " (" + lieuNom(c.lieu) + ") " + comparaison(c, null, MESURES[c.mesure][1]);
    } else if (c.source === "prevision") {
      t = PREVS[c.mesure][0] + (c.jour === undefined ? " des " + plur(c.heures, "prochaine heure").replace("prochaine heures", "prochaines heures") : c.jour ? " de demain" : " du jour") + " (" + lieuNom(c.lieu) + ") " + comparaison(c, null, PREVS[c.mesure][1]);
    } else if (c.source === "transport") {
      const s = suiviDe(c.suivi), l = s && c.ligne ? s.lignes.find((x) => x.route === c.ligne) : null;
      t = "Prochain départ (" + (s ? s.nom : "arrêt retiré") + (c.ligne ? ", ligne " + ((l && l.court) || c.ligne) : "") + ") " + comparaison(c, null, "min");
    } else if (c.source === "heure") t = "À " + c.a;
    else if (c.source === "soleil") {
      if (c.etat) t = c.etat === "jour" ? "Entre le lever et le coucher du soleil" : "Entre le coucher et le lever du soleil";
      else t = (c.evenement === "lever" ? "Lever" : "Coucher") + " du soleil" + (c.decalage ? (c.decalage > 0 ? " + " : " − ") + Math.abs(c.decalage) + " min" : "");
      if (c.lieu) t += " (" + lieuNom(c.lieu) + ")";
    } else if (c.source === "domowa") t = DOMOWA[c.quoi] + (c.valeur ? "" : " : non");
    return t + (c.depuis ? " depuis " + duree(c.depuis) : "");
  }
  function libAction(a) {
    switch (a.type) {
      case "capacite": { const k = champDe(a, "commandes"); return nomAppareil(a.id) + " · " + (k ? k.libelle : a.cap) + " : " + valeurTexte(a.valeur, k); }
      case "lumieres": return plur(a.ids.length, "lumière") + " : " + (a.set.on === false ? "OFF" : "ON" + (a.set.level ? " " + a.set.level + " %" : ""));
      case "piece": return "Pièce " + nomDans(cat && cat.pieces, a.piece) + " : " + (a.on ? "ON" : "OFF");
      case "tout_off": return "Tout OFF";
      case "scene": return "Scène « " + nomDans(cat && cat.scenes, a.id) + " »";
      case "scene_hub": return "Scène du hub « " + nomDans(cat && cat.scenes_hub, a.id) + " »";
      case "animation": return (a.marche ? "Lancer" : "Arrêter") + " l'animation « " + nomDans(cat && cat.animations, a.id) + " »";
      case "delai": return "Attendre " + duree(a.s);
      case "automatisation": return (a.actif ? "Activer" : "Désactiver") + " « " + nomDans(cat && cat.regles, a.id) + " »";
      case "bandeau": return "Bandeau : « " + a.texte + " »";
      case "notification": return "Notification : « " + a.texte + " »";
    }
    return a.type;
  }

  // --- Lecture
  function majEtat(d) {
    if (!d) return;
    ["actif", "regles", "bandeaux", "limites", "lisible", "motif"].forEach((k) => { if (d[k] !== undefined) etat[k] = d[k]; });
    if (d.lisible === undefined) delete etat.lisible;
    if (ouverte && mode === "liste") rendre();
    if (APP.autoBandeaux) APP.autoBandeaux(etat.bandeaux);
    const s = compte() + "|" + etat.regles.map((r) => (r.actif === false ? "0" : remplie(r) ? "2" : "1") + r.nom).join("|");
    if (s !== sigCarte) { sigCarte = s; if (APP.homeRafraichir) APP.homeRafraichir(); }
  }
  // Carte « Automatisations » de l'accueil (V2.6 étape accueil-scenario : ligne Scénario, après Scènes et Animations ; APP.homeActions, clé automatisations) :
  // nombre d'automatisations (ON), ou « OFF » si l'interrupteur général est coupé ; toucher : onglet Automatisations ; aucun favori ;
  // demande du 18/12 : noms des automatisations en texte simple séparés par « · » (.au-hn ; vert : Actif, conditions remplies ; atténué : OFF), une ligne .au-hrow qui défile en largeur
  // Actif = conditions remplies maintenant (règle ON, interrupteur général ON, ni suspendue ni invalide)
  const remplie = (r) => r.actif !== false && etat.actif !== false && !!r.etat && r.etat.resultat === true && !r.etat.suspendue && !r.etat.erreur;
  let sigCarte = "";
  function compte() {
    const n = etat.regles.length, on = etat.regles.filter((r) => r.actif !== false).length;
    if (!n) return "Aucune automatisation";
    if (etat.actif === false) return "OFF";
    return n + (n > 1 ? " automatisations" : " automatisation") + (on < n ? " · " + on + " ON" : "");
  }
  APP.homeActions(() => {
    const r = APP.homeFavoris({ nom: "Automatisations", compte: compte(), ouvrir: () => APP.nav.vue(VUE), vue: true, favoris: [] });
    r.carte.classList.add("au-hcarte");
    if (etat.regles.length) {
      r.carte.classList.add("au-avecn");
      const l = el("div", "au-hrow fondu-x");
      l.setAttribute("aria-label", "Automatisations");
      etat.regles.forEach((x) => { const c = el("span", "au-hn" + (x.actif === false ? " off" : remplie(x) ? " on" : ""), x.nom); c.title = x.nom + (x.actif === false ? " : OFF" : remplie(x) ? " : Actif" : ""); l.appendChild(c); });
      l.onclick = () => r.carte.click();
      r.w.appendChild(l);
    }
    return r.w;
  }, VUE);
  function charger(cb) { APP.api("GET", "/api/automatisations", null, (err, d) => { if (!err) majEtat(d); if (cb) cb(err); }); }
  function chargerCatalogue(cb) { APP.api("GET", "/api/automatisations/sources", null, (err, d) => { if (!err && d) cat = d; if (cb) cb(err); }); }
  APP.surActualisation(charger, 25);
  function planifier() {
    if (ouverte && !pollT) pollT = setInterval(() => { if (!document.hidden && mode === "liste") charger(); }, 5000);
    if (!ouverte && pollT) { clearInterval(pollT); pollT = null; }
  }
  function poster(url, corps, okMsg, cb) {
    if (envoi) return;
    envoi = true;
    APP.api("POST", url, corps || {}, (err, d) => {
      envoi = false;
      if (err) { APP.banner(err, "err"); if (cb) cb(err); return; }
      majEtat(d);
      if (okMsg) APP.banner(okMsg, "ok");
      if (cb) cb(null, d);
    });
  }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; return b; }
  function inter(on, titre, fn) {
    const b = el("button", "tl-inter au-inter" + (on ? " on" : ""), "");
    b.innerHTML = '<span class="tl-bille"></span>';
    b.setAttribute("role", "switch"); b.setAttribute("aria-checked", on ? "true" : "false"); b.setAttribute("aria-label", titre + " : " + (on ? "ON" : "OFF"));
    b.onclick = fn; return b;
  }
  function segs(liste, actuel, fn, cls) {
    const w = el("div", "q-segs au-segs" + (cls ? " " + cls : ""));
    liste.forEach(([v, t]) => { const b = bouton("q-seg" + (v === actuel ? " sel off" : ""), t, () => fn(v)); b.setAttribute("aria-pressed", v === actuel ? "true" : "false"); w.appendChild(b); });
    return w;
  }
  function fenetre(titre) {
    let root = null;
    const fermer = () => { if (root && root.parentNode) root.parentNode.removeChild(root); };
    const c = APP.cadre({ titre, voile: "au-fen", panneau: "au-panneau", fermer });
    root = c.root;
    return { body: c.body, fermer };
  }
  function aide() { const f = fenetre("Aide : automatisations"); APP.guide.aide(f.body, "automatisations"); }

  // --- Liste
  function etatTexte(r) {
    const e = r.etat || {};
    if (r.actif === false) return ["OFF", "off"];
    if (e.suspendue) return ["Suspendue", "susp"];
    if (e.erreur) return ["Invalide", "susp"];
    if (e.en_cours) return ["En cours", "cours"];
    if (e.resultat === true) return ["Conditions remplies", "vrai"];
    if (e.resultat === false) return ["En attente", "faux"];
    if (!etat.actif) return ["En pause", "inconnu"];
    return [e.conditions && e.conditions.length ? "Données manquantes" : "Première lecture…", "inconnu"];
  }
  function carte(r) {
    const c = el("div", "scard au-carte" + (r.actif === false ? " au-off" : "")), head = el("div", "shead");
    const nm = el("div", "sname", r.nom); nm.title = r.nom; head.appendChild(nm);
    if (remplie(r)) head.appendChild(el("span", "au-actif", "Actif")); // demande du 18/12 : texte vert quand les conditions sont remplies (remplace la pastille « Conditions remplies »)
    head.appendChild(el("div", "adm au-sw")).appendChild(inter(r.actif !== false, r.nom, () => poster("/api/automatisations/" + r.id + "/actif", { actif: r.actif === false }, null)));
    c.appendChild(head);
    const [t, k] = etatTexte(r);
    if (k !== "vrai") c.appendChild(el("div", "au-etat " + k, t));
    c.appendChild(el("div", "au-ligne", "Si " + phrase(r.quand)));
    const cr = r.plages || (r.plage ? [r.plage] : []);
    if (cr.length) c.appendChild(el("div", "au-ligne", "Pendant : " + cr.map(libCreneau).join(" ; ")));
    c.appendChild(el("div", "au-ligne", "Alors : " + r.alors.map(libAction).join(", puis ")));
    if (r.sinon && r.sinon.length) c.appendChild(el("div", "au-ligne", "Sinon : " + r.sinon.map(libAction).join(", puis ")));
    const d = r.etat && r.etat.dernier;
    if (d) c.appendChild(el("div", "tsub", "Dernière fois : " + new Date(d.le).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) + " · " + ({ ok: "réussie", partiel: "en partie", echec: "échec", ignoree: "ignorée", interrompue: "interrompue", suspendue: "suspendue" }[d.resultat] || d.resultat)));
    const row = el("div", "srow");
    row.appendChild(bouton("sapply b-main", "Lancer", () => poster("/api/automatisations/" + r.id + "/lancer", {}, "« " + r.nom + " » lancée.")));
    row.appendChild(bouton("b-small au-test", "Tester", () => tester(r)));
    row.appendChild(bouton("b-small adm au-modif", "Modifier", () => ouvrirEditeur(r)));
    const del = bouton("sdel adm", "", () => APP.confirmer({ titre: "Supprimer l'automatisation", texte: "Supprimer « " + r.nom + " » ?", ok: "Supprimer", danger: true },
      () => poster("/api/automatisations/" + r.id + "/supprimer", {}, "Automatisation supprimée.")));
    del.innerHTML = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
    del.title = "Supprimer"; del.setAttribute("aria-label", "Supprimer");
    row.appendChild(del);
    c.appendChild(row);
    return c;
  }
  function tester(r) {
    APP.api("POST", "/api/automatisations/" + r.id + "/tester", {}, (err, d) => {
      if (err) { APP.banner(err, "err"); return; }
      const f = fenetre("Test : " + r.nom);
      f.body.appendChild(el("p", "hb-note", d.resultat === true ? "Les conditions sont remplies maintenant." : d.resultat === false ? "Les conditions ne sont pas remplies maintenant." : "Une donnée manque : la règle ne se déclencherait pas."));
      feuilles(r.quand).forEach((c, i) => {
        const x = d.conditions[i] || {}, l = el("div", "hb-ligne au-tligne");
        l.appendChild(el("span", "hb-lib", libCondition(c)));
        l.appendChild(el("span", "hb-val " + (x.etat === true ? "ok" : x.etat === false ? "ko" : ""), (x.etat === true ? "oui" : x.etat === false ? "non" : "inconnue") + (x.valeur !== undefined && x.valeur !== null ? " (" + (CIELS[x.valeur] || valeurTexte(x.valeur)) + ")" : "")));
        f.body.appendChild(l);
      });
      const cr = r.plages || (r.plage ? [r.plage] : []);
      if (cr.length) f.body.appendChild(el("p", "hb-note", "Pendant : " + cr.map(libCreneau).join(" ; ") + "."));
    });
  }
  function historique() {
    APP.api("GET", "/api/automatisations/historique", null, (err, d) => {
      if (err) { APP.banner(err, "err"); return; }
      const f = fenetre("Historique des automatisations"); APP.guide.poser(f.body, "auto-securite");
      if (!d.historique.length) f.body.appendChild(el("p", "hb-note", "Rien depuis le dernier démarrage du serveur."));
      d.historique.forEach((h) => {
        const l = el("div", "au-hist");
        l.appendChild(el("div", "au-hnom", new Date(h.le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" }) + " · " + h.nom));
        l.appendChild(el("div", "hb-note", ({ alors: "Alors", sinon: "Sinon", manuel: "Lancée à la main" }[h.quoi] || h.quoi) + " · " + ({ ok: "réussie", partiel: "en partie", echec: "échec", ignoree: "ignorée (encore en cours)", interrompue: "interrompue", suspendue: "suspendue : trop de déclenchements" }[h.resultat] || h.resultat) + (h.echecs ? " · " + h.echecs.join(" ; ") : "")));
        f.body.appendChild(l);
      });
    });
  }
  function rendre() {
    const v = $("viewAuto");
    if (mode === "editeur") return;
    v.replaceChildren();
    const barre = el("div", "au-barre");
    // Barre (demande du 18/12 : portrait rangé) : interrupteur général et lieu dans un même bloc ; en portrait (CSS) ce bloc d'abord, puis Nouvelle, puis Modèle Climat, Historique et ?
    barre.appendChild(bouton("b-main adm au-nouv", "+ Nouvelle automatisation", () => ouvrirEditeur(null)));
    barre.appendChild(bouton("b-small adm au-climat", "Modèle Climat", modeleClimat));
    barre.appendChild(bouton("b-small au-histo", "Historique", historique));
    const g = el("div", "au-general"), gt = el("div", "au-gtxt");
    gt.appendChild(el("span", "au-glib", "Automatisations"));
    gt.appendChild(el("span", "au-lieu", APP.lieu("Tournent sur cet appareil.")));
    g.appendChild(gt);
    g.appendChild(el("div", "adm au-gsw")).appendChild(inter(etat.actif !== false, "Toutes les automatisations", () => poster("/api/automatisations/general", { actif: etat.actif === false }, etat.actif === false ? "Automatisations ON." : "Automatisations OFF : rien ne se déclenche.")));
    barre.appendChild(g);
    const q = bouton("hb-ic au-aide", "?", aide); q.setAttribute("aria-label", "Aide"); barre.appendChild(q);
    v.appendChild(barre);
    if (etat.lisible === false) v.appendChild(el("div", "hb-err", etat.motif));
    if (etat.actif === false) v.appendChild(el("div", "hb-err au-pause", "Automatisations OFF : aucune ne se déclenche."));
    const liste = el("div", "au-liste");
    if (!etat.regles.length) liste.appendChild(el("p", "au-vide", "Aucune automatisation. Créez-en une : quand une condition devient vraie (capteur, météo, heure, soleil), Domowa agit."));
    etat.regles.forEach((r) => liste.appendChild(carte(r)));
    v.appendChild(liste);
  }

  // --- Si : groupes ET / OU (demande du 18/12 : « Si (A ou B) et (C ou (D et E)) ») ; 3 niveaux, 10 conditions en tout ; ET / OU d'un groupe : pastille entre deux éléments
  const PROF = 3, MAXC = 10;
  const feuilles = (q) => q.conditions.reduce((l, x) => l.concat(x && x.groupe ? feuilles(x.groupe) : [x]), []);
  const lien = (q) => (q.mode === "tous" ? " et " : " ou ");
  function phrase(q) {
    const t = q.conditions.map((x) => (x && x.groupe ? (x.groupe.conditions.length > 1 ? "(" + phrase(x.groupe) + ")" : phrase(x.groupe)) : libCondition(x))).join(lien(q));
    return t;
  }
  // Groupe vide retiré, groupe d'un seul élément remplacé par cet élément (à l'enregistrement et après un retrait)
  function normaliser(q) {
    const l = [];
    q.conditions.forEach((x) => {
      if (!(x && x.groupe)) { l.push(x); return; }
      const n = normaliser(x.groupe);
      if (!n.conditions.length) return;
      if (n.conditions.length === 1) l.push(n.conditions[0]); else l.push({ groupe: n });
    });
    return { mode: q.mode, conditions: l };
  }
  function groupe(box, q, niveau) {
    const n = feuilles(brouillon.quand).length;
    q.conditions.forEach((x, i) => {
      if (i) {
        const op = bouton("au-op" + (q.mode === "tous" ? " et" : " ou"), q.mode === "tous" ? "ET" : "OU", () => { q.mode = q.mode === "tous" ? "un" : "tous"; change(); });
        op.setAttribute("aria-label", (q.mode === "tous" ? "ET" : "OU") + " : passer à " + (q.mode === "tous" ? "OU" : "ET"));
        box.appendChild(op);
      }
      if (x && x.groupe) {
        const gb = el("div", "au-groupe au-n" + (niveau + 1));
        groupe(gb, x.groupe, niveau + 1);
        box.appendChild(gb);
      } else box.appendChild(ligne(libCondition(x), () => fenetreCondition(x, (c) => { q.conditions[i] = c; change(); }), () => { q.conditions.splice(i, 1); brouillon.quand = normaliser(brouillon.quand); change(); }));
    });
    if (n >= MAXC) return;
    const aj = el("div", "au-ajouts");
    aj.appendChild(bouton("b-small au-ajout", "+ Condition", () => fenetreCondition(null, (c) => { q.conditions.push(c); change(); })));
    if (niveau < PROF && q.conditions.length) aj.appendChild(bouton("b-small au-ajout au-ajg", "+ Groupe", () => fenetreCondition(null, (c) => { q.conditions.push({ groupe: { mode: q.mode === "tous" ? "un" : "tous", conditions: [c] } }); change(); })));
    box.appendChild(aj);
  }

  // --- Éditeur (dans la vue)
  function ouvrirEditeur(r, modele) {
    brouillon = modele ? modele : r ? structuredClone({ nom: r.nom, actif: r.actif !== false, quand: r.quand, plages: r.plages || (r.plage ? [r.plage] : []), alors: r.alors, sinon: r.sinon || [], repos: r.repos, execution: r.execution })
      : { nom: "Nouvelle automatisation", actif: true, quand: { mode: "tous", conditions: [] }, alors: [], sinon: [], repos: 60, execution: "unique" };
    if (!Array.isArray(brouillon.plages)) brouillon.plages = brouillon.plage ? [brouillon.plage] : [];
    delete brouillon.plage;
    editId = r ? r.id : null; modifie = !r || !!modele; mode = "editeur";
    if (APP.view !== VUE) APP.nav.vue(VUE);
    chargerCatalogue(() => construireEditeur());
    construireEditeur();
  }
  function quitter() {
    const fin = () => { mode = "liste"; brouillon = null; rendre(); };
    APP.siModifie(modifie, fin);
  }
  (APP.modesDessus = APP.modesDessus || []).push({ actif: () => APP.view === VUE && mode === "editeur" && !!brouillon, quitter, garde: true }); // Retour d'Android et Échap : comme la flèche
  const change = () => { modifie = true; construireEditeur(); };
  function enregistrer() {
    const b = structuredClone(brouillon);
    b.quand = normaliser(b.quand);
    if (!b.sinon.length) delete b.sinon;
    b.plages = b.plages.filter((p) => p.jours || p.de); delete b.plage;
    if (!b.plages.length) delete b.plages;
    poster(editId ? "/api/automatisations/" + editId + "/modifier" : "/api/automatisations", { automatisation: b }, editId ? "Automatisation enregistrée." : "Automatisation créée.", (err) => {
      if (err) return;
      modifie = false; mode = "liste"; brouillon = null; rendre();
    });
  }
  function ligne(texte, modif, suppr, monter) {
    const l = el("div", "au-item");
    const t = bouton("au-itxt", texte, modif); t.setAttribute("aria-label", "Modifier : " + texte); l.appendChild(t);
    if (monter) { const m = bouton("hb-ic au-monter", "↑", monter); m.setAttribute("aria-label", "Monter"); l.appendChild(m); }
    const x = bouton("hb-ic au-retirer", "×", suppr); x.setAttribute("aria-label", "Retirer"); l.appendChild(x);
    return l;
  }
  function blocActions(titre, cle, note) {
    const b = el("div", "au-bloc");
    b.appendChild(el("div", "hb-sec", titre));
    if (note) b.appendChild(el("div", "hb-note", note));
    brouillon[cle].forEach((a, i, l) => b.appendChild(ligne(libAction(a), () => fenetreAction(a, (n) => { l[i] = n; change(); }),
      () => { l.splice(i, 1); change(); }, i ? () => { l.splice(i - 1, 0, l.splice(i, 1)[0]); change(); } : null)));
    if (brouillon[cle].length < 20) b.appendChild(bouton("b-small au-ajout", "+ Action", () => fenetreAction(null, (n) => { brouillon[cle].push(n); change(); })));
    return b;
  }
  function construireEditeur() {
    if (mode !== "editeur" || !brouillon) return;
    const v = $("viewAuto"), garde = v.querySelector(".au-col") ? [...v.querySelectorAll(".au-col")].map((x) => x.scrollTop) : null;
    v.replaceChildren();
    const tete = el("div", "au-tete");
    tete.appendChild(APP.fleche(quitter, "au-retour"));
    const nom = el("input", "hb-in au-nom"); nom.value = brouillon.nom; nom.maxLength = 40; nom.setAttribute("aria-label", "Nom");
    nom.oninput = () => { brouillon.nom = nom.value; modifie = true; };
    tete.appendChild(nom);
    const ok = bouton("b-main au-enreg", "Enregistrer", enregistrer);
    ok.disabled = !feuilles(brouillon.quand).length || !brouillon.alors.length;
    tete.appendChild(ok);
    tete.appendChild(APP.guide.point("auto-conditions", "hb-ic au-aide"));
    v.appendChild(tete);
    if (!cat) v.appendChild(el("div", "hb-note", "Lecture des appareils…"));
    const cols = el("div", "au-cols");
    // Colonne Si : groupes ET / OU imbriqués (demande du 18/12)
    // Chaque section dans son bloc .au-bloc (en portrait : une carte par section, demande du 18/12)
    const g = el("div", "au-col"), si = el("div", "au-bloc au-si");
    si.appendChild(el("div", "hb-sec", "Si"));
    groupe(si, brouillon.quand, 1);
    g.appendChild(si);
    // Pendant : liste de créneaux (étape auto-creneaux, demande du 18/12) ; active dès qu'un créneau est ouvert ; aucun : tout le temps
    const pe = el("div", "au-bloc au-pendant");
    pe.appendChild(el("div", "hb-sec", "Pendant"));
    const lp = brouillon.plages;
    if (!lp.length) pe.appendChild(el("div", "hb-note", "Tout le temps. Ajoutez des créneaux pour limiter la règle à certains jours ou certaines heures."));
    lp.forEach((p, i) => pe.appendChild(ligne(libCreneau(p), () => fenetreCreneau(p, (n) => { lp[i] = n; change(); }), () => { lp.splice(i, 1); change(); })));
    if (lp.length < 7) pe.appendChild(bouton("b-small au-ajout au-ajc", "+ Créneau", () => fenetreCreneau(null, (n) => { lp.push(n); change(); })));
    g.appendChild(pe);
    cols.appendChild(g);
    // Colonne Alors / Sinon / options
    const d = el("div", "au-col");
    d.appendChild(blocActions("Alors", "alors"));
    d.appendChild(blocActions("Sinon", "sinon", "Quand les conditions ne sont plus remplies." + (brouillon.sinon.length ? "" : " Facultatif : par exemple OFF quand il refait chaud.")));
    const o = el("div", "au-bloc au-opts");
    o.appendChild(el("div", "hb-sec", "Options"));
    const rl = el("label", "hb-lab", "Pas de nouveau déclenchement avant");
    const rs = el("select", "hb-in au-repos"); REPOS.forEach(([s, t]) => { const x = el("option", "", t); x.value = s; if (s === brouillon.repos) x.selected = true; rs.appendChild(x); });
    if (!REPOS.some(([s]) => s === brouillon.repos)) { const x = el("option", "", duree(brouillon.repos)); x.value = brouillon.repos; x.selected = true; rs.appendChild(x); }
    rs.onchange = () => { brouillon.repos = Number(rs.value); modifie = true; };
    rl.appendChild(rs); o.appendChild(rl);
    o.appendChild(el("div", "hb-lab", "Si elle se redéclenche pendant ses actions"));
    o.appendChild(segs([["unique", "Ignorer"], ["redemarrer", "Recommencer"]], brouillon.execution, (m) => { brouillon.execution = m; change(); }, "au-segs-l"));
    d.appendChild(o);
    cols.appendChild(d);
    v.appendChild(cols);
    if (garde) [...v.querySelectorAll(".au-col")].forEach((x, i) => { x.scrollTop = garde[i] || 0; });
  }

  // --- Champs des fenêtres
  function champSelect(lab, options, actuel, fn) {
    const l = el("label", "hb-lab", lab), s = el("select", "hb-in");
    options.forEach(([v, t]) => { const o = el("option", "", t); o.value = String(v); if (String(v) === String(actuel)) o.selected = true; s.appendChild(o); });
    s.onchange = () => fn(s.value);
    l.appendChild(s); return l;
  }
  function champNombre(lab, actuel, fn, o = {}) {
    const l = el("label", "hb-lab", lab), i = el("input", "hb-in"); i.type = "number"; i.inputMode = "decimal"; i.step = o.pas || "any";
    if (o.min !== undefined) i.min = o.min; if (o.max !== undefined) i.max = o.max;
    if (actuel !== undefined && actuel !== null) i.value = actuel;
    i.oninput = () => fn(i.value === "" ? undefined : Number(i.value));
    l.appendChild(i); return l;
  }
  function champTexte(lab, actuel, fn, max) { const l = el("label", "hb-lab", lab), i = el("input", "hb-in"); i.value = actuel || ""; i.maxLength = max || 64; i.oninput = () => fn(i.value); l.appendChild(i); return l; }
  const ON_OFF = [["true", "ON"], ["false", "OFF"]];
  function optionsAppareils(liste) {
    const r = [["", "Choisir…"]];
    (cat ? cat.appareils : []).filter((a) => a[liste].length).forEach((a) => r.push([a.id, (a.piece ? a.piece + " · " : "") + a.nom]));
    return r;
  }
  // Comparaison selon le type ; c modifié en place
  function champsComparaison(f, c, type, k, unite, sansChange) {
    let ops = type === "booleen" ? ["=", "change"] : type === "choix" ? ["=", "!=", "parmi", "change"] : type === "texte" ? ["=", "!=", "contient", "change"] : ["<", ">", "entre", "=", "change"];
    if (sansChange) ops = ops.filter((o) => o !== "change");
    if (!ops.includes(c.op)) c.op = ops[0];
    f.appendChild(champSelect("Comparaison", ops.map((o) => [o, o === "=" && type === "booleen" ? "est" : OPS[o]]), c.op, (v) => { c.op = v; delete c.valeur; delete c.retour; f.refaire(); }));
    if (c.op === "change") { delete c.valeur; return; }
    if (type === "booleen") { if (typeof c.valeur !== "boolean") c.valeur = true; f.appendChild(champSelect("Valeur", ON_OFF, String(c.valeur), (v) => { c.valeur = v === "true"; })); return; }
    if (type === "choix") {
      const opts = (k && k.options) || [];
      if (c.op === "parmi") {
        if (!Array.isArray(c.valeur)) c.valeur = [];
        const w = el("div", "au-choix");
        opts.forEach((o) => { const on = c.valeur.includes(o.code); const b = bouton("au-jour" + (on ? " on" : ""), o.libelle, () => { c.valeur = on ? c.valeur.filter((x) => x !== o.code) : c.valeur.concat(o.code); f.refaire(); }); b.setAttribute("aria-pressed", on ? "true" : "false"); w.appendChild(b); });
        f.appendChild(w); return;
      }
      if (typeof c.valeur !== "string" && opts[0]) c.valeur = opts[0].code;
      f.appendChild(champSelect("Valeur", opts.map((o) => [o.code, o.libelle]), c.valeur, (v) => { c.valeur = v; })); return;
    }
    if (type === "texte") { f.appendChild(champTexte("Texte", c.valeur, (v) => { c.valeur = v; })); return; }
    const u = unite ? " (" + unite + ")" : "";
    if (c.op === "entre") {
      if (!Array.isArray(c.valeur)) c.valeur = [undefined, undefined];
      const duo = el("div", "hb-duo au-duo");
      duo.appendChild(champNombre("De" + u, c.valeur[0], (v) => { c.valeur[0] = v; }));
      duo.appendChild(champNombre("À" + u, c.valeur[1], (v) => { c.valeur[1] = v; }));
      f.appendChild(duo); return;
    }
    const duo = el("div", "hb-duo au-duo");
    duo.appendChild(champNombre("Seuil" + u, c.valeur, (v) => { c.valeur = v; }));
    if (c.op === "<" || c.op === ">") duo.appendChild(champNombre("Retour", c.retour, (v) => { if (v === undefined) delete c.retour; else c.retour = v; }));
    f.appendChild(duo);
    if (c.op === "<" || c.op === ">") f.appendChild(el("div", "hb-note", c.op === "<" ? "Retour : la condition reste remplie tant que la valeur ne remonte pas jusque-là (évite les bascules ON / OFF)." : "Retour : la condition reste remplie tant que la valeur ne redescend pas jusque-là."));
  }
  function champDepuis(f, c) {
    if (c.op === "change") { delete c.depuis; return; }
    f.appendChild(champSelect("Depuis au moins", DEPUIS.map(([s, t]) => [s, t]), c.depuis || 0, (v) => { if (Number(v)) c.depuis = Number(v); else delete c.depuis; }));
  }
  function champLieu(f, c) {
    const l = [["", "Maison"]].concat((cat ? cat.lieux : []).map((x) => [x.id, x.nom]));
    if (l.length > 1) f.appendChild(champSelect("Lieu", l, c.lieu || "", (v) => { if (v) c.lieu = v; else delete c.lieu; f.refaire(); }));
  }
  // Fenêtre commune : forme reconstruite à chaque choix (f.refaire), bouton Valider
  const AIDES = { "Action": "auto-actions", "Nouvelle action": "auto-actions", "Modèle Climat": "auto-climat" };
  function formulaire(titre, initial, construire, valider, fini) {
    const w = fenetre(titre), x = structuredClone(initial);
    const zone = el("div", "au-form");
    const f = { appendChild: (n) => zone.appendChild(n), refaire: () => { zone.replaceChildren(); construire(f, x); } };
    w.body.appendChild(zone);
    f.refaire();
    const pied = el("div", "au-fpied");
    pied.appendChild(bouton("b-small", "Annuler", w.fermer));
    pied.appendChild(bouton("b-main", "Valider", () => { const r = valider(x); if (typeof r === "string") { APP.banner(r, "err"); return; } w.fermer(); fini(r); }));
    w.body.appendChild(pied);
    APP.guide.poser(w.body, AIDES[titre] || "auto-conditions"); // aide « ? » : la rubrique de ce formulaire
  }
  const nombreOk = (v) => typeof v === "number" && isFinite(v);
  function verifierComparaison(c) {
    if (c.op === "change" || typeof c.valeur === "boolean" || typeof c.valeur === "string") return c.valeur === "" ? "Valeur à saisir." : null;
    if (c.op === "parmi") return c.valeur && c.valeur.length ? null : "Choisissez au moins une valeur.";
    if (c.op === "entre") return nombreOk(c.valeur[0]) && nombreOk(c.valeur[1]) && c.valeur[0] <= c.valeur[1] ? null : "Plage de valeurs à saisir.";
    if (!nombreOk(c.valeur)) return "Seuil à saisir.";
    if (c.retour !== undefined && (!nombreOk(c.retour) || (c.op === "<" ? c.retour <= c.valeur : c.retour >= c.valeur))) return c.op === "<" ? "Le retour doit être au-dessus du seuil." : "Le retour doit être au-dessous du seuil.";
    return null;
  }

  // Créneau {jours?, de?, a?} : « L M M J V · 06:30 à 08:00 » ; fenêtre : jours en bulles sur une ligne, case « Toute la journée », dessous « de … à … » sur une ligne
  function libCreneau(p) {
    const j = p.jours ? p.jours.map((x) => JOURS[x - 1]).join(" ") : "Tous les jours";
    return j + " · " + (p.de ? p.de + " à " + p.a : "toute la journée");
  }
  function fenetreCreneau(p0, fini) {
    formulaire(p0 ? "Créneau" : "Nouveau créneau", p0 || { jours: [1, 2, 3, 4, 5], de: "08:00", a: "22:00" }, (f, p) => {
      f.appendChild(el("div", "hb-lab", "Jours"));
      const jours = el("div", "au-jours");
      JOURS.forEach((j, i) => {
        const on = !p.jours || p.jours.includes(i + 1);
        const b = bouton("au-jour" + (on ? " on" : ""), j, () => {
          let l = p.jours ? p.jours.slice() : [1, 2, 3, 4, 5, 6, 7];
          l = on ? l.filter((x) => x !== i + 1) : l.concat(i + 1).sort();
          if (!l.length) return;
          if (l.length === 7) delete p.jours; else p.jours = l;
          f.refaire();
        });
        b.setAttribute("aria-pressed", on ? "true" : "false"); b.setAttribute("aria-label", JOURS_LONGS[i]);
        jours.appendChild(b);
      });
      f.appendChild(jours);
      const tl = el("label", "au-case"), cb = el("input", "");
      cb.type = "checkbox"; cb.checked = !p.de;
      cb.onchange = () => { if (cb.checked) { delete p.de; delete p.a; } else { p.de = "08:00"; p.a = "22:00"; } f.refaire(); };
      tl.appendChild(cb); tl.appendChild(el("span", "", "Toute la journée"));
      f.appendChild(tl);
      if (p.de) {
        const h = el("div", "au-heures");
        ["de", "a"].forEach((k) => {
          h.appendChild(el("span", "au-hlab", k === "de" ? "de" : "à"));
          const i = el("input", "hb-in au-heure"); i.type = "time"; i.value = p[k]; i.setAttribute("aria-label", k === "de" ? "Début" : "Fin");
          i.onchange = () => { if (/^\d\d:\d\d$/.test(i.value)) p[k] = i.value; };
          h.appendChild(i);
        });
        f.appendChild(h);
        f.appendChild(el("div", "hb-note", "Un créneau peut passer minuit : 22:00 à 06:00."));
      }
    }, (p) => {
      if (p.de && p.de === p.a) return "Début et fin identiques.";
      if (!p.jours && !p.de) return "Choisissez des jours ou des horaires.";
      return p;
    }, fini);
  }
  // --- Fenêtre d'une condition
  const SOURCES = [["equipement", "Appareil ou capteur"], ["meteo", "Météo"], ["prevision", "Prévision"], ["transport", "Transports"], ["heure", "Heure"], ["soleil", "Soleil"], ["domowa", "Domowa"]];
  function fenetreCondition(c0, fini) {
    formulaire(c0 ? "Condition" : "Nouvelle condition", c0 || { source: "equipement" }, (f, c) => {
      f.appendChild(segs(SOURCES.slice(0, 3), c.source, (s) => { for (const k of Object.keys(c)) delete c[k]; c.source = s; f.refaire(); }, "au-segs-l"));
      f.appendChild(segs(SOURCES.slice(3), c.source, (s) => { for (const k of Object.keys(c)) delete c[k]; c.source = s; if (s === "heure") c.a = "07:00"; if (s === "soleil") { c.evenement = "coucher"; c.decalage = 0; } if (s === "domowa") { c.quoi = "source_panne"; c.valeur = true; } if (s === "transport") c.mesure = "prochain"; f.refaire(); }, "au-segs-l"));
      if (c.source === "equipement") {
        f.appendChild(champSelect("Appareil", optionsAppareils("conditions"), c.id || "", (v) => { c.id = v; delete c.element; delete c.cap; delete c.op; delete c.valeur; f.refaire(); }));
        const a = appareil(c.id);
        if (!a) return;
        const cle = (k) => k.element + "|" + k.cap;
        f.appendChild(champSelect("Donnée", [["", "Choisir…"]].concat(a.conditions.map((k) => [cle(k), k.libelle + (k.valeur !== undefined ? " (" + valeurTexte(k.valeur, k) + ")" : "")])), c.cap ? c.element + "|" + c.cap : "", (v) => {
          const k = a.conditions.find((x) => cle(x) === v); if (!k) return; c.element = k.element; c.cap = k.cap; delete c.op; delete c.valeur; delete c.partie; if (k.type === "plage") c.partie = "bas"; f.refaire();
        }));
        const k = a.conditions.find((x) => x.element === c.element && x.cap === c.cap);
        if (!k) return;
        if (k.type === "plage") f.appendChild(segs([["bas", "Bas de la plage"], ["haut", "Haut de la plage"]], c.partie, (v) => { c.partie = v; f.refaire(); }, "au-segs-l"));
        champsComparaison(f, c, k.type === "plage" ? "nombre" : k.type === "nombre" && typeof c.valeur === "string" ? "texte" : k.type, k, k.unite); // état en texte enregistré, valeur inconnue en ce moment
        champDepuis(f, c);
      } else if (c.source === "meteo") {
        champLieu(f, c);
        const ms = Object.keys(MESURES).filter((m) => !(m === "lux" && c.lieu)).map((m) => [m, MESURES[m][0]]).concat([["ciel", "Ciel"], ["jour", "Jour ou nuit"]]);
        if (!c.mesure) c.mesure = "temperature";
        f.appendChild(champSelect("Mesure", ms, c.mesure, (v) => { c.mesure = v; delete c.op; delete c.valeur; delete c.retour; f.refaire(); }));
        if (c.mesure === "jour") { c.op = "="; if (typeof c.valeur !== "boolean") c.valeur = true; f.appendChild(segs([[true, "Il fait jour"], [false, "Il fait nuit"]], c.valeur, (v) => { c.valeur = v; f.refaire(); }, "au-segs-l")); }
        else if (c.mesure === "ciel") champsComparaison(f, c, "choix", { options: Object.keys(CIELS).map((x) => ({ code: x, libelle: CIELS[x] })) });
        else champsComparaison(f, c, "nombre", null, MESURES[c.mesure][1]);
        champDepuis(f, c);
        f.appendChild(el("div", "hb-note", c.lieu ? "Données d'Internet (Open-Meteo) : elles manquent si la météo Internet est OFF." : "Stations de la maison d'abord, puis Internet."));
      } else if (c.source === "prevision") {
        champLieu(f, c);
        if (!c.mesure) c.mesure = "temperature_max";
        f.appendChild(champSelect("Prévision", Object.keys(PREVS).map((m) => [m, PREVS[m][0]]), c.mesure, (v) => { c.mesure = v; f.refaire(); }));
        if (c.heures === undefined && c.jour === undefined) c.heures = 3;
        const hz = [["h1", "Prochaine heure"], ["h3", "3 prochaines heures"], ["h6", "6 prochaines heures"], ["h12", "12 prochaines heures"], ["j0", "Aujourd'hui"], ["j1", "Demain"]];
        f.appendChild(champSelect("Horizon", hz, c.jour !== undefined ? "j" + c.jour : "h" + c.heures, (v) => { delete c.heures; delete c.jour; if (v[0] === "j") c.jour = Number(v.slice(1)); else c.heures = Number(v.slice(1)); }));
        c.op = c.op === "change" ? "<" : c.op;
        const sauve = c.op; champsComparaison(f, c, "nombre", null, PREVS[c.mesure][1]); if (sauve === "change") c.op = "<";
      } else if (c.source === "transport") {
        const ss = (cat && cat.transports) || [];
        c.mesure = "prochain";
        if (!ss.length) { f.appendChild(el("div", "hb-note", "Aucun arrêt suivi : ajoutez-en un dans Plus › Transports.")); return; }
        f.appendChild(champSelect("Arrêt suivi", [["", "Choisir…"]].concat(ss.map((x) => [x.id, x.nom + (x.arret && x.arret !== x.nom ? " (" + x.arret + ")" : "")])), c.suivi || "", (v) => { if (v) c.suivi = v; else delete c.suivi; delete c.ligne; f.refaire(); }));
        const s = suiviDe(c.suivi);
        if (!s) return;
        if (s.lignes.length > 1) f.appendChild(champSelect("Ligne", [["", "Toutes les lignes suivies"]].concat(s.lignes.map((l) => [l.route, l.court || l.route])), c.ligne || "", (v) => { if (v) c.ligne = v; else delete c.ligne; }));
        champsComparaison(f, c, "nombre", null, "min", true);
        champDepuis(f, c);
        f.appendChild(el("div", "hb-note", "Minutes avant le prochain départ (horaires théoriques). Sans départ prévu, la condition n'est pas remplie."));
      } else if (c.source === "heure") {
        const l = el("label", "hb-lab", "À"), i = el("input", "hb-in"); i.type = "time"; i.value = c.a || "07:00"; i.onchange = () => { c.a = i.value; }; l.appendChild(i); f.appendChild(l);
        f.appendChild(el("div", "hb-note", "Instant précis : pour une période, utilisez « Pendant ». Jours choisis dans « Pendant »."));
      } else if (c.source === "soleil") {
        champLieu(f, c);
        const v0 = c.etat ? "e" + c.etat : c.evenement || "coucher";
        f.appendChild(segs([["lever", "Lever"], ["coucher", "Coucher"], ["ejour", "Il fait jour"], ["enuit", "Il fait nuit"]], v0, (v) => { delete c.etat; delete c.evenement; delete c.decalage; if (v[0] === "e") c.etat = v.slice(1); else { c.evenement = v; c.decalage = 0; } f.refaire(); }, "au-segs-l"));
        if (c.evenement) f.appendChild(champNombre("Décalage (min, négatif = avant)", c.decalage, (v) => { c.decalage = v === undefined ? 0 : Math.round(v); }, { min: -180, max: 180, pas: 1 }));
        f.appendChild(el("div", "hb-note", "Heures du lever et du coucher données par la météo Internet."));
      } else if (c.source === "domowa") {
        f.appendChild(champSelect("État", Object.keys(DOMOWA).map((k) => [k, DOMOWA[k]]), c.quoi, (v) => { c.quoi = v; }));
        f.appendChild(champSelect("Valeur", [["true", "Oui"], ["false", "Non"]], String(c.valeur), (v) => { c.valeur = v === "true"; }));
      }
    }, (c) => {
      if (c.source === "equipement" && (!c.id || !c.cap)) return "Choisissez un appareil et une donnée.";
      if (c.source === "transport" && !suiviDe(c.suivi)) return "Choisissez un arrêt suivi.";
      if (["equipement", "meteo", "prevision", "transport"].includes(c.source) && !(c.source === "meteo" && c.mesure === "jour")) { const e = verifierComparaison(c); if (e) return e; }
      if (c.source === "soleil" && c.evenement && !(Number.isInteger(c.decalage) && Math.abs(c.decalage) <= 180)) return "Décalage de -180 à 180 min.";
      return c;
    }, fini);
  }

  // --- Fenêtre d'une action
  const TYPES = [["capacite", "Appareil"], ["lumieres", "Lumières"], ["piece", "Pièce"], ["scene", "Scène"], ["scene_hub", "Scène du hub"], ["animation", "Animation"], ["delai", "Attendre"], ["automatisation", "Automatisation"], ["bandeau", "Bandeau dans Domowa"], ["notification", "Notification sur le téléphone"], ["tout_off", "Tout OFF"]];
  function fenetreAction(a0, fini) {
    formulaire(a0 ? "Action" : "Nouvelle action", a0 || { type: "capacite" }, (f, a) => {
      f.appendChild(champSelect("Type", TYPES, a.type, (v) => { for (const k of Object.keys(a)) delete a[k]; a.type = v; f.refaire(); }));
      if (a.type === "capacite") {
        f.appendChild(champSelect("Appareil", optionsAppareils("commandes"), a.id || "", (v) => { a.id = v; delete a.element; delete a.cap; delete a.valeur; f.refaire(); }));
        const ap = appareil(a.id); if (!ap) return;
        const cle = (k) => k.element + "|" + k.cap;
        f.appendChild(champSelect("Commande", [["", "Choisir…"]].concat(ap.commandes.map((k) => [cle(k), k.libelle])), a.cap ? a.element + "|" + a.cap : "", (v) => {
          const k = ap.commandes.find((x) => cle(x) === v); if (!k) return; a.element = k.element; a.cap = k.cap; delete a.valeur; f.refaire();
        }));
        const k = ap.commandes.find((x) => x.element === a.element && x.cap === a.cap); if (!k) return;
        if (k.type === "booleen") { if (typeof a.valeur !== "boolean") a.valeur = true; f.appendChild(segs([[true, "ON"], [false, "OFF"]], a.valeur, (v) => { a.valeur = v; f.refaire(); }, "au-segs-l")); }
        else if (k.type === "choix") { if (a.valeur === undefined && k.options && k.options[0]) a.valeur = k.options[0].code; f.appendChild(champSelect("Valeur", (k.options || []).map((o) => [o.code, o.libelle]), a.valeur, (v) => { a.valeur = v; })); }
        else f.appendChild(champNombre("Valeur" + (k.unite ? " (" + k.unite + ")" : "") + (k.min !== undefined && k.max !== undefined ? " : " + nb(k.min) + " à " + nb(k.max) : ""), a.valeur, (v) => { a.valeur = v; }, { min: k.min, max: k.max, pas: k.pas }));
      } else if (a.type === "lumieres") {
        if (!a.ids) a.ids = []; if (!a.set) a.set = { on: true };
        f.appendChild(segs([[true, "ON"], [false, "OFF"]], a.set.on !== false, (v) => { a.set = v ? { on: true } : { on: false }; f.refaire(); }, "au-segs-l"));
        if (a.set.on !== false) f.appendChild(champNombre("Luminosité (%, facultatif)", a.set.level, (v) => { if (v === undefined) delete a.set.level; else a.set.level = Math.round(v); }, { min: 1, max: 100, pas: 1 }));
        const w = el("div", "au-choix");
        (cat ? cat.lumieres : []).forEach((l) => { const on = a.ids.includes(l.id); const b = bouton("au-jour au-lum" + (on ? " on" : ""), l.nom, () => { a.ids = on ? a.ids.filter((x) => x !== l.id) : a.ids.concat(l.id).slice(0, 30); f.refaire(); }); b.setAttribute("aria-pressed", on ? "true" : "false"); b.title = l.piece; w.appendChild(b); });
        f.appendChild(el("div", "hb-lab", "Lumières et prises (" + a.ids.length + ")")); f.appendChild(w);
      } else if (a.type === "piece") {
        f.appendChild(champSelect("Pièce", [["", "Choisir…"]].concat((cat ? cat.pieces : []).map((p) => [p.id, p.nom])), a.piece || "", (v) => { a.piece = v; }));
        if (typeof a.on !== "boolean") a.on = false;
        f.appendChild(segs([[true, "ON"], [false, "OFF"]], a.on, (v) => { a.on = v; f.refaire(); }, "au-segs-l"));
      } else if (["scene", "scene_hub", "animation", "automatisation"].includes(a.type)) {
        const l = (cat ? cat[{ scene: "scenes", scene_hub: "scenes_hub", animation: "animations", automatisation: "regles" }[a.type]] : []).filter((x) => x.id !== editId);
        f.appendChild(champSelect({ scene: "Scène", scene_hub: "Scène du hub", animation: "Animation", automatisation: "Automatisation" }[a.type], [["", "Choisir…"]].concat(l.map((x) => [x.id, x.nom])), a.id || "", (v) => { a.id = v; }));
        if (a.type === "animation") { if (typeof a.marche !== "boolean") a.marche = true; f.appendChild(segs([[true, "Lancer"], [false, "Arrêter"]], a.marche, (v) => { a.marche = v; f.refaire(); }, "au-segs-l")); }
        if (a.type === "automatisation") { if (typeof a.actif !== "boolean") a.actif = false; f.appendChild(segs([[true, "ON"], [false, "OFF"]], a.actif, (v) => { a.actif = v; f.refaire(); }, "au-segs-l")); }
      } else if (a.type === "delai") {
        if (!a.s) a.s = 60;
        const duo = el("div", "hb-duo au-duo");
        duo.appendChild(champNombre("Minutes", Math.floor(a.s / 60), (v) => { a.s = Math.round((v || 0) * 60) + (a.s % 60); }, { min: 0, max: 300, pas: 1 }));
        duo.appendChild(champNombre("Secondes", a.s % 60, (v) => { a.s = Math.floor(a.s / 60) * 60 + Math.round(v || 0); }, { min: 0, max: 59, pas: 1 }));
        f.appendChild(duo);
        f.appendChild(el("div", "hb-note", "5 h au plus. Un délai en cours est perdu si le serveur redémarre."));
      } else if (a.type === "bandeau") f.appendChild(champTexte("Message", a.texte, (v) => { a.texte = v; }, 120));
      else if (a.type === "notification") { // étape notif-auto
        f.appendChild(champTexte("Message", a.texte, (v) => { a.texte = v; }, 120));
        f.appendChild(el("div", "hb-note", "Reçue par chaque téléphone ou tablette Android où Plus › Réglages › « Notifications » est ON, sur le Wi-Fi de la maison. Hors de la maison : au retour, dans les 24 h."));
      } else if (a.type === "tout_off") f.appendChild(el("div", "hb-note", "Toutes les lampes et prises passent OFF."));
    }, (a) => {
      if (a.type === "capacite" && (!a.id || !a.cap || a.valeur === undefined)) return "Choisissez un appareil, une commande et une valeur.";
      if (a.type === "lumieres" && !a.ids.length) return "Choisissez au moins une lumière.";
      if (["piece", "scene", "scene_hub", "animation", "automatisation"].includes(a.type) && !(a.piece || a.id)) return "Faites un choix.";
      if (a.type === "delai" && !(a.s >= 1 && a.s <= 18000)) return "Délai de 1 s à 5 h.";
      if ((a.type === "bandeau" || a.type === "notification") && !(a.texte && a.texte.trim())) return "Message à saisir.";
      return a;
    }, fini);
  }

  // --- Bandeaux des automatisations (étape auto-bandeaux) : action « Bandeau » et règle suspendue, montrés sur tous les écrans (3 au plus, les plus récents),
  // en haut, jusqu'à leur fermeture d'un appui (POST /api/automatisations/bandeaux/fermer, Usage : fermé pour tous les appareils) ou 24 h (serveur).
  const fermes = {};
  APP.autoBandeaux = (liste) => {
    let box = $("auBandeaux");
    const l = (liste || []).filter((x) => !fermes[x.id]).slice(0, 3);
    if (!l.length) { if (box) box.remove(); return; }
    if (!box) { box = el("div", "au-bandeaux"); box.id = "auBandeaux"; box.setAttribute("role", "status"); document.body.appendChild(box); }
    const cle = l.map((x) => x.id).join(",");
    if (box.dataset.cle === cle) return; // inchangés : rien n'est refait (le focus reste sur un bandeau)
    box.dataset.cle = cle;
    box.replaceChildren();
    l.forEach((x) => {
      const b = bouton("au-band", "", () => {
        fermes[x.id] = true; APP.autoBandeaux(etat.bandeaux);
        APP.api("POST", "/api/automatisations/bandeaux/fermer", { id: x.id }, (err, d) => { if (!err && d && d.bandeaux) etat.bandeaux = d.bandeaux; });
      });
      b.appendChild(el("span", "au-btxt", x.texte));
      b.appendChild(el("span", "au-bheure", new Date(x.le).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })));
      b.setAttribute("aria-label", x.texte + " : fermer");
      box.appendChild(b);
    });
  };

  // --- Modèle « Climat » (étape auto-climat) : chauffage asservi à la température intérieure, à la météo et à une fenêtre ; produit un brouillon ouvert dans l'éditeur
  // (rien n'est enregistré avant Enregistrer). Chauffage à consigne : Confort quand il faut chauffer, Éco sinon ; chauffage ON / OFF (prise, radiateur) : ON, sinon OFF.
  function commandeClimat(a) { return a && (a.commandes.find((k) => k.cap === "consigne_temperature") || a.commandes.find((k) => k.cap === "onoff" && (k.role === "chauffage" || k.role === "prise"))); } // jamais une lampe
  function modeleClimat() {
    chargerCatalogue(() => {
      if (!cat) { APP.banner("Lecture des appareils impossible.", "err"); return; }
      const chauffages = (cat.appareils || []).filter((a) => commandeClimat(a)), temp = (a) => a.conditions.find((k) => k.cap === "temperature"), ouv = (a) => a.conditions.find((k) => k.cap === "ouvert");
      const liste = (l) => [["", "Aucun"]].concat(l.map((a) => [a.id, (a.piece ? a.piece + " · " : "") + a.nom]));
      formulaire("Modèle Climat", { confort: 20, eco: 17, retour: 0.5, exterieur: 15 }, (f, m) => {
        f.appendChild(el("div", "hb-note", "Chauffe quand il fait froid dedans et dehors, fenêtre fermée ; sinon, revient à l'éco ou OFF. Vous relisez la règle avant de l'enregistrer."));
        f.appendChild(champSelect("Chauffage", [["", "Choisir…"]].concat(chauffages.map((a) => [a.id, (a.piece ? a.piece + " · " : "") + a.nom])), m.chauffage || "", (v) => { m.chauffage = v; f.refaire(); }));
        const k = commandeClimat(appareil(m.chauffage));
        const capteurs = (cat.appareils || []).filter((a) => a.id !== m.chauffage && temp(a));
        f.appendChild(champSelect("Capteur de température" + (k && k.cap === "onoff" ? "" : " (facultatif)"), liste(capteurs), m.capteur || "", (v) => { m.capteur = v; f.refaire(); }));
        const duo = el("div", "hb-duo au-duo");
        duo.appendChild(champNombre("Confort (°C)", m.confort, (v) => { m.confort = v; }));
        if (k && k.cap === "consigne_temperature") duo.appendChild(champNombre("Éco (°C)", m.eco, (v) => { m.eco = v; }));
        else duo.appendChild(champNombre("Écart (°C)", m.retour, (v) => { m.retour = v; }));
        f.appendChild(duo);
        f.appendChild(champNombre("Ne pas chauffer au-dessus de (°C dehors)", m.exterieur, (v) => { m.exterieur = v; }));
        f.appendChild(el("div", "hb-note", "Température extérieure : stations de la maison, sinon météo Internet. Laissez vide pour ne pas en tenir compte."));
        f.appendChild(champSelect("Fenêtre ou porte (facultatif)", liste((cat.appareils || []).filter((a) => a.id !== m.chauffage && ouv(a))), m.fenetre || "", (v) => { m.fenetre = v; }));
      }, (m) => {
        const a = appareil(m.chauffage), k = commandeClimat(a);
        if (!k) return "Chauffage à choisir.";
        if (!nombreOk(m.confort)) return "Température de confort à saisir.";
        const cs = [];
        const c = appareil(m.capteur), kt = c && temp(c);
        if (k.cap === "onoff" && !kt) return "Capteur de température à choisir.";
        if (kt) cs.push({ source: "equipement", id: c.id, element: kt.element, cap: "temperature", op: "<", valeur: m.confort, retour: m.confort + (nombreOk(m.retour) && m.retour > 0 ? m.retour : 0.5) });
        if (nombreOk(m.exterieur)) cs.push({ source: "meteo", mesure: "temperature", op: "<", valeur: m.exterieur, retour: m.exterieur + 1 });
        const w = appareil(m.fenetre), kw = w && ouv(w);
        if (kw) cs.push({ source: "equipement", id: w.id, element: kw.element, cap: "ouvert", op: "=", valeur: false });
        if (!cs.length) return "Au moins un capteur ou la température extérieure.";
        const cmd = (v) => ({ type: "capacite", id: a.id, element: k.element, cap: k.cap, valeur: v });
        if (k.cap === "consigne_temperature" && !nombreOk(m.eco)) return "Température éco à saisir.";
        return { nom: ("Climat " + a.nom).slice(0, 40), actif: true, quand: { mode: "tous", conditions: cs },
          alors: [cmd(k.cap === "onoff" ? true : m.confort)], sinon: [cmd(k.cap === "onoff" ? false : m.eco)], repos: 300, execution: "unique" };
      }, (b) => ouvrirEditeur(null, b));
    });
  }

  // --- Navigation
  APP.surVue((name) => {
    $("viewAuto").className = "view" + (name === VUE ? "" : " hidden");
    const etait = ouverte;
    ouverte = name === VUE;
    if (ouverte) { if (mode === "editeur" && brouillon) construireEditeur(); else { mode = "liste"; rendre(); } if (!etait) { charger(); chargerCatalogue(() => { if (ouverte && mode === "liste") rendre(); }); } }
    planifier();
  }, 12);
  APP.nav.action({ key: VUE, label: "Automatisations" });
  charger();
})();
// FIN
