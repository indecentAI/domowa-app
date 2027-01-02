// @zone transports accueil | Transports en commun (étape transports-widget, demande du 20/12 : « widget et interface » des prochains départs, « comme LEDoMATIC » ; règle « Transports »
// de .claude/rules/transports.md ; préfixe tp-, transports.css). Carte « Transports » de l'accueil, rubrique Infos (APP.homeActions, clé transports ; posée dès qu'un arrêt est suivi) :
// arrêt choisi et ses prochains départs (ligne, direction, minutes) sur une ligne qui défile ; un bouton par arrêt suivi (3 premiers) ; toucher : fenêtre « Transports » (#tpFenetre,
// tout rôle : chaque arrêt suivi et ses 8 prochains départs). Admin : « Régler » et ligne « Transports » de Plus › Gestion (écran) : réseaux (chercher dans le catalogue national,
// installer, mettre à jour, retirer), arrêts suivis (chercher, suivre, directions, retirer) ; « Autour de moi » (étape transports-proximite) : arrêts à moins de 2 km de cet appareil. GET /api/transports toutes les 30 s au plus (APP.surActualisation, ordre 59).
// Widgets « Transports » d'une pièce (demande du 01/01 : « un complet comme sur le menu d'accueil, un autre plus compact qui affiche uniquement les prochains départs de la destination choisie ») : APP.transports.widget(bloc), rendus par pieces-tuiles.js.
(function () {
  const el = APP.el;
  let d = null, sig = "", sigW = "", posee = false, lecture = false, encore = false, lu = 0;
  let f = null, mode = "detail", aide = false, reg = null, erreur = "", occupe = false, suivreT = null;
  let cherche = { q: "", res: null, cours: false, err: "" };
  const arrets = {}; // réseau -> {q, res, cours, err}
  const versQ = {}; // suivi -> {q, res, cours, err} : recherche de l'arrêt d'arrivée (itinéraire)
  // Étape transports-proximite (demande du 20/12 : « Autour de moi ») : position de cet appareil, envoyée seulement au serveur (jamais gardée ici)
  let autour = { cours: false, res: null, err: "", sans: [] };
  let retirerArme = null;
  let plan = null, planArme = -1; // plan de ligne ouvert (demande du 22/12) : {suivi, cle (route|direction), depart (index du départ choisi)} ; arrêt armé (arrivée, deux appuis)
  const CLE = "transports.accueil";
  const suivis = () => (d && Array.isArray(d.suivis) ? d.suivis : []);
  const minutes = (n) => (n <= 0 ? "maintenant" : n < 60 ? n + " min" : null);
  const quand = (x) => (x.supprime ? "supprimé" : minutes(x.dans) || x.heure);
  // Temps réel (étape transports-temps-reel) : retard, en avance, à l'heure, supprimé ; rien pour un horaire théorique
  const etatTr = (x) => (x.supprime ? ["Supprimé", "tp-rtsup"] : x.theorique || typeof x.retard !== "number" ? null : x.retard >= 1 ? ["+" + x.retard + " min", "tp-rtard"] : x.retard <= -1 ? [x.retard + " min", "tp-rtard"] : ["à l'heure", "tp-rtok"]);
  // Pastille de ligne : couleurs du réseau (hexadécimales vérifiées par le serveur), sinon pastille neutre
  // Couleur du texte : celle du réseau si elle se lit (contraste 4,5:1), sinon le noir ou le blanc, le plus lisible des deux
  const lum = (h) => [16, 8, 0].map((d) => ((parseInt(h, 16) >> d) & 255) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4))).reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
  const contraste = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const encre = (l) => (l.texte && contraste(l.texte, l.couleur) >= 4.5 ? l.texte : contraste("000000", l.couleur) >= contraste("FFFFFF", l.couleur) ? "000000" : "FFFFFF");
  function pastille(l) {
    const p = el("span", "tp-lg", (l && l.court) || "?");
    if (l && l.couleur) { p.style.background = "#" + l.couleur; p.style.borderColor = "#" + l.couleur; p.style.color = "#" + encre(l); }
    if (l && l.long) p.title = l.long;
    return p;
  }
  // Icône « temps réel reçu » (demande du 23/12 : « un petit icône type wifi en haut à droite de l'horaire temps réel lorsque celui-ci est bien reçu » ; dessin de la photo envoyée : point en bas à gauche et trois ondes en quart de cercle)
  const NS = "http://www.w3.org/2000/svg";
  function iconeTr() {
    const v = document.createElementNS(NS, "svg");
    v.setAttribute("viewBox", "0 0 12 12"); v.setAttribute("class", "tp-ico"); v.setAttribute("aria-hidden", "true");
    [["M2.2 9.8a.95.95 0 1 0 0-.01", "tp-o0"], ["M2 6.4a3.6 3.6 0 0 1 3.6 3.6", "tp-o1"], ["M2 3.6a6.4 6.4 0 0 1 6.4 6.4", "tp-o2"], ["M2 .8a9.2 9.2 0 0 1 9.2 9.2", "tp-o3"]].forEach((x) => {
      const p = document.createElementNS(NS, "path"); p.setAttribute("d", x[0]); p.setAttribute("class", x[1]); v.appendChild(p);
    });
    return v;
  }
  // Heure d'un départ : réelle avec l'icône si le temps réel la donne (le décalage est dans la colonne d'état, demande du 23/12 : « inutile de barrer l'horaire initial ») ; sinon l'heure prévue seule
  function heureDepart(x, cls) {
    const h = el("span", cls + (x.theorique || x.supprime ? "" : " tp-hrt"));
    const r = el("span", "tp-hr", x.heure);
    if (!x.theorique && !x.supprime) r.appendChild(iconeTr());
    h.appendChild(r);
    h.setAttribute("aria-label", x.theorique ? "Horaire prévu " + x.heure : x.supprime ? "Supprimé, prévu " + x.heure : "Temps réel " + x.heure + (x.prevue ? ", prévu " + x.prevue : ""));
    return h;
  }
  // Ligne d'un départ (fenêtre, widget complet) : pastille, direction ou arrivée, état du temps réel, minutes, heure
  function remplirDepart(li, x) {
    li.appendChild(pastille(x.ligne));
    li.appendChild(el("span", "tp-dir", x.arrivee ? "Arrivée " + x.arrivee + " (" + x.duree + " min)" + (x.direction ? " · " + x.direction : "") : x.direction || "—"));
    const e = etatTr(x);
    li.appendChild(el("span", "tp-rt" + (e ? " " + e[1] : ""), e ? e[0] : ""));
    li.appendChild(el("span", "tp-dm", x.supprime ? "" : minutes(x.dans) || ""));
    li.appendChild(heureDepart(x, "tp-h"));
  }
  function choixAccueil() {
    let c = null;
    try { c = localStorage.getItem(CLE); } catch (e) { /* stockage indisponible */ }
    const l = suivis(), x = l.filter((s) => s.id === c)[0] || l[0];
    return x || null;
  }
  function resume(s) {
    if (!s) return "Aucun arrêt suivi";
    if (s.etat === "en_cours") return s.nom + " · mise à jour…";
    if (s.etat !== "pret") return s.nom + " · horaires indisponibles";
    const x = s.departs.filter((y) => !y.supprime)[0];
    return s.nom + " · " + (s.alertes && s.alertes.length ? "perturbé · " : "") + (x ? ((x.ligne && x.ligne.court) || "") + " " + quand(x) : "aucun départ dans les 24 h");
  }
  // Carte de l'accueil (forme des cartes à favoris : nom, résumé de l'arrêt choisi, un bouton par arrêt suivi s'il y en a plusieurs)
  function fabrique() {
    const s = choixAccueil(), l = suivis().slice(0, 3);
    const r = APP.homeFavoris({ nom: "Transports", compte: resume(s), ouvrir: () => ouvrir(false), favoris: l.length > 1 ? l.map((y) => ({ titre: y.nom, clic: () => choisir(y.id) })) : [] });
    r.carte.classList.add("tp-carte");
    if (s && s.etat === "pret" && s.departs.length) {
      r.carte.classList.add("tp-avecd");
      const row = el("div", "tp-row fondu-x");
      row.setAttribute("aria-label", "Prochains départs de " + s.nom);
      s.departs.forEach((x) => {
        const c = el("span", "tp-d");
        c.appendChild(pastille(x.ligne));
        c.appendChild(el("span", "tp-dir", x.direction));
        const e = etatTr(x);
        const dm = el("span", "tp-dm" + (e && e[1] !== "tp-rtok" ? " " + e[1] : ""), quand(x));
        if (!x.theorique && !x.supprime) dm.appendChild(iconeTr());
        c.appendChild(dm);
        c.setAttribute("aria-label", ((x.ligne && x.ligne.court) || "") + " vers " + x.direction + " : " + quand(x));
        row.appendChild(c);
      });
      row.onclick = () => ouvrir(false);
      r.w.appendChild(row);
    }
    r.boutons.forEach((b, i) => {
      const on = s && l[i].id === s.id;
      b.classList.add("tp-hsuivi"); if (on) b.classList.add("sel");
      b.textContent = l[i].nom; b.setAttribute("aria-pressed", on ? "true" : "false");
    });
    r.w.mesurer = () => { if (!r.boutons.length) return; const bar = r.boutons[0].parentNode, pl = r.carte.querySelector(".hscnplace"); if (bar && pl && bar.offsetWidth) pl.style.width = bar.offsetWidth + "px"; }; // refait par l'aperçu avant ajout
    if (r.boutons.length) setTimeout(r.w.mesurer, 0);
    return r.w;
  }
  function choisir(id) {
    try { localStorage.setItem(CLE, id); } catch (e) { /* stockage indisponible : choix de la séance */ }
    if (APP.homeRafraichir) APP.homeRafraichir();
  }
  function charger(force) {
    if (lecture) { if (force) encore = true; return; }
    if (!force && Date.now() - lu < 30000) return;
    lecture = true;
    APP.api("GET", "/api/transports" + demandes(), null, (err, r) => {
      lecture = false;
      if (encore) { encore = false; setTimeout(() => charger(true), 0); }
      if (err || !r || !Array.isArray(r.suivis)) return; // serveur ancien ou panne : carte inchangée
      lu = Date.now(); d = r;
      signer();
      if (f && mode === "detail" && !aide) rendre();
      const s = JSON.stringify(r.suivis.map((x) => [x.id, x.nom, x.etat, x.departs.map((y) => [y.route, y.direction, quand(y)])]));
      if (s === sig) return;
      sig = s;
      if (!posee) { if (!r.suivis.length) return; posee = true; APP.homeActions(fabrique, "transports", "infos"); return; }
      if (APP.homeRafraichir) APP.homeRafraichir();
    });
  }

  // ---------- fenêtre « Transports » : détail (tout rôle) ou réglage (Admin, écran de Plus) ----------
  function fermer() {
    if (!f) return;
    f.root.remove(); f = null; aide = false; reg = null; erreur = ""; occupe = false; retirerArme = null;
    cherche = { q: "", res: null, cours: false, err: "" }; Object.keys(arrets).forEach((k) => delete arrets[k]); Object.keys(versQ).forEach((k) => delete versQ[k]); autour = { cours: false, res: null, err: "", sans: [] };
    clearTimeout(suivreT); suivreT = null;
  }
  function ouvrir(enReglage) {
    if (f) fermer();
    mode = enReglage ? "reglage" : "detail";
    f = APP.cadre({ id: "tpFenetre", titre: "Transports", panneau: "tp-panel", corps: "tp-body", fermer, aide: () => { aide = !aide; rendre(); },
      ...(enReglage ? { ecran: { nom: "Plus", vue: "plus" } } : {}) });
    if (mode === "reglage") lireReglage(); else charger(true);
    rendre();
  }
  function rendre() {
    if (!f) return;
    const b = f.body;
    b.replaceChildren();
    if (aide) { APP.guide.aide(b, "transports", () => { aide = false; rendre(); }); return; }
    if (mode === "reglage") { rendreReglage(b); return; }
    rendreDetail(b);
  }
  function rendreDetail(b) {
    if (!d) { b.appendChild(el("div", "hb-note", "Lecture…")); return; }
    if (!suivis().length) b.appendChild(el("div", "hb-note", "Aucun arrêt suivi." + (APP.admin && APP.admin() ? " Touchez « Régler » pour en choisir un." : "")));
    const sp = plan && suivis().find((s) => s.id === plan.suivi && s.etat === "pret" && s.plans && s.plans[plan.cle] && s.departs[plan.depart] && s.departs[plan.depart].plan === plan.cle);
    if (plan && !sp) plan = null;
    const g = el("div", "tp-arrets" + (sp ? " tp-avec-plan" : ""));
    (sp ? [sp] : suivis()).forEach((s) => {
      const c = el("section", "tp-arret");
      const t = el("div", "tp-at");
      t.appendChild(el("span", "tp-an", s.nom));
      const ar = el("span", "tp-ar", [s.arret && s.vers ? s.arret + " → " + s.vers : s.arret && s.arret !== s.nom ? s.arret : "", s.reseau].filter(Boolean).join(" · "));
      if (s.temps_reel === "ok" || s.temps_reel === "panne") ar.appendChild(el("span", s.temps_reel === "ok" ? "tp-trok" : "tp-trko", " · " + (s.temps_reel === "ok" ? "temps réel" : "temps réel indisponible")));
      t.appendChild(ar);
      c.appendChild(t);
      (s.etat === "pret" && !sp && s.alertes ? s.alertes : []).forEach((a) => {
        const z = el("div", "tp-alerte" + (a.effet === "interrompu" ? " tp-alinter" : ""));
        z.appendChild(el("b", "tp-alt", (a.lignes && a.lignes.length ? a.lignes.join(", ") + " · " : "") + a.titre));
        if (a.texte) z.appendChild(el("span", "tp-alx", a.texte));
        c.appendChild(z);
      });
      if (s.etat === "en_cours") c.appendChild(el("div", "hb-note", "Mise à jour des horaires…"));
      else if (s.etat !== "pret") c.appendChild(el("div", "hb-err", "Horaires indisponibles : mettez le réseau à jour dans le réglage."));
      else if (!s.departs.length) c.appendChild(el("div", "hb-note", "Aucun départ dans les 24 heures."));
      else {
        const l = el("ul", "tp-liste");
        s.departs.forEach((x, i) => {
          const li = el("li", "tp-li" + (sp && i === plan.depart ? " tp-lisel" : "") + (s.plans && s.plans[x.plan] ? " tp-liplan" : "") + (x.supprime ? " tp-supp" : ""));
          if (s.plans && s.plans[x.plan]) { // toucher un départ : plan de sa ligne dans son sens
            li.tabIndex = 0; li.setAttribute("role", "button"); li.setAttribute("aria-label", "Plan de la ligne " + ((x.ligne && x.ligne.court) || "") + " vers " + (x.direction || ""));
            const ouvrirPlan = () => { plan = { suivi: s.id, cle: x.plan, depart: i }; planArme = -1; rendre(); };
            li.onclick = ouvrirPlan; li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); ouvrirPlan(); } };
          }
          remplirDepart(li, x);
          l.appendChild(li);
        });
        c.appendChild(l);
      }
      g.appendChild(c);
    });
    if (sp) g.appendChild(cartePlan(sp));
    b.appendChild(g);
    const ici = b.querySelector(".tp-pa.tp-ici"), ul = b.querySelector(".tp-planl");
    if (ici && ul) ul.scrollTop = Math.max(0, ici.offsetTop - ul.offsetTop - 44 * 2); // s'ouvre sur l'arrêt suivi
    const pied = el("div", "tp-pied");
    pied.appendChild(el("span", "tp-attr", (suivis().some((s) => s.temps_reel === "ok") ? "Horaires théoriques, temps réel du réseau quand il est publié. " : "Horaires théoriques. ") + ((d && d.attribution) || "")));
    if (APP.admin && APP.admin()) { const x = el("button", "b-small tp-regler", "Régler"); x.onclick = () => ouvrir(true); pied.appendChild(x); }
    b.appendChild(pied);
  }

  // Plan de ligne (demande du 22/12) : arrêts de la course la plus complète, heures depuis le départ choisi ; en portrait, à la place des départs (flèche : départs)
  const plus = (hm, sec) => { const m = /^(\d\d):(\d\d)$/.exec(hm || ""); if (!m || typeof sec !== "number") return ""; const t = ((Number(m[1]) * 60 + Number(m[2]) + Math.round(sec / 60)) % 1440 + 1440) % 1440; return String(Math.floor(t / 60)).padStart(2, "0") + ":" + String(t % 60).padStart(2, "0"); };
  function cartePlan(s) {
    const p = s.plans[plan.cle], dep = s.departs[plan.depart], c = el("section", "tp-arret tp-plan");
    c.appendChild(APP.retour(() => { plan = null; rendre(); }));
    const t = el("div", "tp-at"), n = el("span", "tp-an");
    n.appendChild(pastille(dep.ligne)); n.appendChild(document.createTextNode(" " + (dep.direction || "")));
    t.appendChild(n);
    const der = p.arrets[p.arrets.length - 1], fin = der && typeof der[2] === "number" ? Math.round(der[2] / 60) : null;
    t.appendChild(el("span", "tp-ar", ["Départ " + dep.heure, p.arrets.length + " arrêts", fin !== null && fin > 0 ? fin + " min jusqu'au terminus" : ""].filter(Boolean).join(" · ")));
    c.appendChild(t);
    const vus = [], choix = el("div", "tp-puces tp-planchoix");
    s.departs.forEach((x, i) => {
      if (!s.plans[x.plan] || vus.indexOf(x.plan) >= 0) return;
      vus.push(x.plan);
      const b = el("button", "b-small tp-puce tp-pplan", ((x.ligne && x.ligne.court) || "?") + " → " + (x.direction || "?"));
      b.setAttribute("aria-pressed", x.plan === plan.cle ? "true" : "false");
      b.onclick = () => { plan = { suivi: s.id, cle: x.plan, depart: i }; planArme = -1; rendre(); };
      choix.appendChild(b);
    });
    if (vus.length > 1) c.appendChild(choix);
    const ul = el("ul", "tp-planl"), admin = APP.admin && APP.admin();
    p.arrets.forEach((a, i) => {
      const li = el("li", "tp-pa" + (i < p.ici ? " tp-passe" : "") + (i === p.ici ? " tp-ici" : "") + (i === p.arr ? " tp-parr" : ""));
      li.appendChild(el("span", "tp-pt"));
      li.appendChild(el("span", "tp-pn", a[1]));
      if (i === p.ici) li.appendChild(el("span", "tp-tag", "Votre arrêt"));
      else if (i === p.arr) li.appendChild(el("span", "tp-tag tp-tagv", "Arrivée"));
      else if (i === planArme) li.appendChild(el("span", "tp-tag tp-tagv", "Toucher encore : arrivée"));
      li.appendChild(el("span", "tp-ph", plus(dep.heure, a[2])));
      if (admin && i > p.ici && i !== p.arr) { // arrêt après le vôtre : arrivée de l'itinéraire, en deux appuis
        li.tabIndex = 0; li.setAttribute("role", "button"); li.classList.add("tp-pchoix");
        const choisir = () => {
          if (planArme !== i) { planArme = i; rendre(); return; }
          planArme = -1;
          APP.api("POST", "/api/transports/suivi", { id: s.id, vers: a[0] }, (err) => { if (err) APP.banner(String(err)); plan = null; charger(true); });
        };
        li.onclick = choisir; li.onkeydown = (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choisir(); } };
      }
      ul.appendChild(li);
    });
    c.appendChild(ul);
    if (admin) c.appendChild(el("div", "tp-attr", "Touchez un arrêt après le vôtre pour en faire l'arrivée."));
    return c;
  }
  // Réglage : relu pendant une opération longue (téléchargement, index, extraction) toutes les 1,5 s
  function lireReglage() {
    APP.api("GET", "/api/transports/reglage", null, (err, r) => {
      if (!f || mode !== "reglage") return;
      if (err) erreur = err; else if (r) { const fini = reg && reg.travail && !r.travail; reg = r; if (fini) { charger(true); } }
      rendre();
      clearTimeout(suivreT);
      if (reg && reg.travail) suivreT = setTimeout(lireReglage, 1500);
    });
  }
  const mo = (n) => (typeof n === "number" ? (n >= 1048576 ? Math.round(n / 104857.6) / 10 + " Mo" : Math.max(1, Math.round(n / 1024)) + " Ko").replace(".", ",") : "");
  const ETAPES = { attente: "En attente", telechargement: "Téléchargement des horaires", index: "Lecture des arrêts", preparation: "Préparation des horaires du réseau (une seule fois)", extraction: "Calcul des départs de l'arrêt" };
  function travail(t) {
    let x = ETAPES[t.etape] || "En cours";
    if (t.etape === "telechargement") x += " : " + mo(t.avance) + (t.total ? " sur " + mo(t.total) : "");
    else if ((t.etape === "extraction" || t.etape === "preparation") && t.avance) x += " : " + Math.round(t.avance / 1000).toLocaleString("fr-FR") + " k lignes lues";
    return x + "…";
  }
  function poster(chemin, corps, fin) {
    occupe = true; erreur = ""; rendre();
    APP.api("POST", chemin, corps, (err, r) => {
      occupe = false;
      if (!f) return;
      if (err) { erreur = err; rendre(); return; }
      if (fin) fin(r);
      lireReglage();
    });
  }
  function champ(cls, valeur, ph, oninput, onentree) {
    const i = el("input", "hb-in " + cls);
    i.type = "text"; i.autocomplete = "off"; i.spellcheck = false; i.value = valeur; i.placeholder = ph;
    i.oninput = () => oninput(i.value);
    i.onkeydown = (e) => { if (e.key === "Enter") onentree(); };
    return i;
  }
  function rendreReglage(b) {
    if (erreur) b.appendChild(APP.guide.echec(erreur, "hb-err", "transports"));
    if (!reg) { b.appendChild(el("div", "hb-note", "Lecture…")); return; }
    if (!reg.lisible) b.appendChild(APP.guide.echec("Fichier transports.json illisible : rien ne peut être enregistré (voir la sauvegarde).", "hb-err", "transports"));
    if (reg.travail) b.appendChild(el("div", "hb-note tp-travail", travail(reg.travail)));
    else if (reg.dernier && reg.dernier.resultat === "echec") b.appendChild(APP.guide.echec((reg.dernier.auto ? "Mise à jour automatique en échec : " : "Échec : ") + reg.dernier.motif, "hb-err", "transports"));
    const w = el("div", "tp-reg");
    // Colonne Réseaux
    const cr = el("div", "tp-col");
    cr.appendChild(el("div", "hb-sec", "Réseaux (" + reg.reseaux.length + " / " + reg.max_reseaux + ")"));
    if (reg.reseaux.length) {
      const v = reg.catalogue && reg.catalogue.maj_le ? new Date(reg.catalogue.maj_le) : null;
      const h = (n) => (n < 10 ? "0" : "") + n;
      cr.appendChild(el("div", "hb-note tp-verif", "Nouveaux horaires cherchés et installés d'office toutes les " + reg.verification_h + " h" +
        (v && !isNaN(v) ? " (vérifié le " + h(v.getDate()) + "/" + h(v.getMonth() + 1) + " à " + h(v.getHours()) + ":" + h(v.getMinutes()) + ")" : "") + "."));
    }
    reg.reseaux.forEach((r) => {
      const z = el("div", "tp-res");
      const t = el("div", "tp-rt");
      t.appendChild(el("span", "tp-rn", r.titre));
      t.appendChild(el("span", "tp-rs", r.pret ? r.arrets + " arrêts" + (r.gtfs_maj ? " · horaires du " + r.gtfs_maj.slice(8, 10) + "/" + r.gtfs_maj.slice(5, 7) + "/" + r.gtfs_maj.slice(0, 4) : "") : "Pas prêt"));
      z.appendChild(t);
      const maj = el("button", "b-small tp-maj", "Mettre à jour");
      maj.disabled = occupe || !!reg.travail;
      maj.onclick = () => poster("/api/transports/reseau", { id: r.id });
      const ret = el("button", "b-small tp-retirer" + (retirerArme === r.id ? " arme" : ""), retirerArme === r.id ? "Confirmer" : "Retirer");
      ret.disabled = occupe || !!(reg.travail && reg.travail.reseau === r.id);
      ret.onclick = () => {
        if (retirerArme !== r.id) { retirerArme = r.id; rendre(); setTimeout(() => { if (retirerArme === r.id) { retirerArme = null; rendre(); } }, 8000); return; }
        retirerArme = null; poster("/api/transports/reseau/retirer", { id: r.id, confirm: true });
      };
      const bt = el("div", "tp-rb"); bt.appendChild(maj); bt.appendChild(ret); z.appendChild(bt);
      cr.appendChild(z);
    });
    // Temps réel Île-de-France (étape transports-prim) : clé PRIM de l'utilisateur, champ masqué, envoyée une fois au serveur, jamais relue ni gardée ici
    if (reg.prim && reg.prim.idf) {
      const pr = reg.prim;
      // Aide de la section (demande du 23/12 : « Il manque une aide pour créer le compte… dans un ? au niveau du réseau IDF ») : rubrique transports-prim du guide
      const tete = el("div", "tp-primtete");
      tete.appendChild(el("div", "hb-sec", "Temps réel Île-de-France"));
      if (APP.guide) { const q = el("button", "b-small tp-primaide", "?"); q.setAttribute("aria-label", "Aide : obtenir une clé PRIM"); q.onclick = () => APP.guide.ouvrir("transports-prim"); tete.appendChild(q); }
      cr.appendChild(tete);
      if (pr.cle) {
        cr.appendChild(el("div", "hb-note tp-verif", "Clé PRIM enregistrée · " + pr.appels_jour + " / " + pr.max_jour + " requêtes aujourd'hui"));
        if (pr.etat === "cle_refusee") cr.appendChild(el("div", "hb-err", "Clé refusée par PRIM : collez une nouvelle clé."));
        else if (pr.etat === "quota") cr.appendChild(el("div", "hb-note", "Quota du jour atteint : horaires prévus jusqu'à minuit."));
      } else {
        // Clé simplifiée (demande du 23/12 : « Ok simplifie ») : lien direct vers PRIM et trois étapes ; la clé reste personnelle (aucune clé commune)
        const lieu = (t) => (APP.lieu ? APP.lieu(t) : t);
        cr.appendChild(el("div", "hb-note tp-verif", lieu("Horaires en direct et perturbations du RER, du métro et des bus : clé gratuite et personnelle, à créer une fois. Elle reste sur cet appareil.")));
        if (pr.page) {
          const a = el("a", "b-small tp-primlien", "Obtenir une clé");
          a.href = pr.page; a.target = "_blank"; a.rel = "noopener noreferrer";
          cr.appendChild(a);
        }
        ["1. Sur PRIM, onglet « Connexion » : créez votre compte gratuit.", "2. Dans votre compte, générez votre clé API.", "3. Copiez-la, revenez ici et collez-la ci-dessous."].forEach((t) => cr.appendChild(el("div", "hb-note tp-primet", t)));
      }
      if (!pr.cle || pr.etat === "cle_refusee") {
        const z = el("div", "tp-q");
        const i = el("input", "hb-in tp-prim");
        i.type = "password"; i.autocomplete = "off"; i.spellcheck = false; i.placeholder = "Clé API PRIM"; i.setAttribute("aria-label", "Clé API PRIM");
        const ok = el("button", "b-small tp-primok", "Enregistrer");
        ok.disabled = occupe;
        const envoyer = () => { const v = i.value.trim(); i.value = ""; if (v) poster("/api/transports/prim", { cle: v }); };
        ok.onclick = envoyer; i.onkeydown = (e) => { if (e.key === "Enter") envoyer(); };
        z.appendChild(i); z.appendChild(ok); cr.appendChild(z);
      }
      if (pr.cle) {
        const ret = el("button", "b-small tp-primret" + (retirerArme === "prim" ? " arme" : ""), retirerArme === "prim" ? "Confirmer" : "Retirer la clé");
        ret.disabled = occupe;
        ret.onclick = () => {
          if (retirerArme !== "prim") { retirerArme = "prim"; rendre(); setTimeout(() => { if (retirerArme === "prim") { retirerArme = null; rendre(); } }, 8000); return; }
          retirerArme = null; poster("/api/transports/prim/retirer", { confirm: true });
        };
        cr.appendChild(ret);
      }
    }
    // Recherche dans le catalogue national
    const q = el("div", "tp-q");
    q.appendChild(champ("tp-qin", cherche.q, "Ville, réseau ou région", (v) => { cherche.q = v; }, chercherReseaux));
    const go = el("button", "b-small tp-chercher", cherche.cours ? "Recherche…" : "Chercher");
    go.disabled = cherche.cours; go.onclick = chercherReseaux; q.appendChild(go);
    cr.appendChild(el("label", "hb-lab", "Ajouter un réseau"));
    cr.appendChild(q);
    if (cherche.err) cr.appendChild(el("div", "hb-err", cherche.err));
    if (cherche.res) {
      if (!cherche.res.length) cr.appendChild(el("div", "hb-note", "Aucun réseau trouvé : essayez le nom de la ville, de la métropole ou du réseau."));
      cherche.res.forEach((x) => {
        const z = el("div", "tp-res tp-trouve");
        const t = el("div", "tp-rt");
        t.appendChild(el("span", "tp-rn", x.titre));
        t.appendChild(el("span", "tp-rs", [x.zones.join(", "), x.taille ? mo(x.taille) : "", x.temps_reel ? "temps réel publié" : ""].filter(Boolean).join(" · ")));
        z.appendChild(t);
        const i = el("button", "b-small tp-installer", x.installe ? "Installé" : "Installer");
        i.disabled = x.installe || occupe || !!reg.travail || reg.reseaux.length >= reg.max_reseaux;
        i.onclick = () => poster("/api/transports/reseau", { id: x.id }, () => { x.installe = true; });
        z.appendChild(i);
        cr.appendChild(z);
      });
    }
    w.appendChild(cr);
    // Colonne Arrêts suivis
    const ca = el("div", "tp-col");
    ca.appendChild(el("div", "hb-sec", "Arrêts suivis (" + reg.suivis.length + " / " + reg.max_suivis + ")"));
    if (!reg.reseaux.length) ca.appendChild(el("div", "hb-note", "Ajoutez d'abord le réseau de votre ville."));
    reg.suivis.forEach((s) => ca.appendChild(suiviReglage(s)));
    if (reg.reseaux.some((r) => r.pret)) ca.appendChild(autourDeMoi());
    reg.reseaux.filter((r) => r.pret).forEach((r) => {
      const a = arrets[r.id] || (arrets[r.id] = { q: "", res: null, cours: false, err: "" });
      ca.appendChild(el("label", "hb-lab", "Suivre un arrêt" + (reg.reseaux.length > 1 ? " · " + r.titre : "")));
      const z = el("div", "tp-q");
      z.appendChild(champ("tp-ain", a.q, "Nom de l'arrêt ou de la gare", (v) => { a.q = v; suggerer(a, r.id); }, () => chercherArret(r.id)));
      const go2 = el("button", "b-small tp-chercher", a.cours ? "Recherche…" : "Chercher");
      go2.disabled = a.cours; go2.onclick = () => chercherArret(r.id); z.appendChild(go2);
      ca.appendChild(z);
      a.puce = (x) => {
        const p = el("button", "b-small tp-puce", x.nom);
        p.disabled = occupe || !!reg.travail || reg.suivis.length >= reg.max_suivis;
        p.onclick = () => poster("/api/transports/suivi", { reseau: r.id, arret: x.id }, () => { a.res = null; a.q = ""; });
        return p;
      };
      ca.appendChild(resultats(a));
    });
    w.appendChild(ca);
    b.appendChild(w);
    b.appendChild(el("div", "tp-attr", reg.attribution));
  }
  // « Autour de moi » : arrêts des réseaux installés à moins de 2 km de cet appareil, du plus proche au plus loin ; toucher = suivre
  function autourDeMoi() {
    const z = el("div", "tp-autour");
    const go = el("button", "b-small tp-autourb", autour.cours ? "Recherche de la position…" : "Autour de moi");
    go.disabled = autour.cours || !navigator.geolocation;
    go.onclick = localiser;
    z.appendChild(go);
    if (autour.err) z.appendChild(el("div", "hb-err", autour.err));
    if (autour.sans.length) z.appendChild(el("div", "hb-note", "Sans position des arrêts : mettez à jour " + autour.sans.join(", ") + "."));
    if (autour.res && !autour.res.length) z.appendChild(el("div", "hb-note", "Aucun arrêt à moins de 2 km dans les réseaux installés."));
    if (autour.res && autour.res.length) {
      const l = el("div", "tp-puces");
      const plusieurs = reg.reseaux.length > 1;
      autour.res.forEach((x) => {
        const deja = reg.suivis.some((s) => s.reseau === x.reseau && s.arret === x.id);
        const p = el("button", "b-small tp-puce tp-proche", x.nom + " · " + (x.distance >= 1000 ? String(Math.round(x.distance / 100) / 10).replace(".", ",") + " km" : x.distance + " m") + (plusieurs ? " · " + x.titre : ""));
        p.disabled = deja || occupe || !!reg.travail || reg.suivis.length >= reg.max_suivis;
        if (deja) p.title = "Déjà suivi";
        p.onclick = () => poster("/api/transports/suivi", { reseau: x.reseau, arret: x.id });
        l.appendChild(p);
      });
      z.appendChild(l);
    }
    return z;
  }
  // Position (navigateur, ou Android dans l'application : même essai que la météo, précision haute puis basse) ; arrondie à 1e-4° (11 m) avant l'envoi au serveur
  function localiser() {
    if (!navigator.geolocation) return;
    autour = { cours: true, res: null, err: "", sans: [] }; rendre();
    const refus = (e) => {
      const m = e && e.code === 1 ? "refusée" : e && e.code === 3 ? "délai dépassé" : "indisponible";
      autour = { cours: false, res: null, sans: [], err: APP.apk && APP.apk.present && !APP.apk.pos ? "Position indisponible dans cette version de l'application Android : mettez-la à jour, ou cherchez l'arrêt par son nom."
        : m === "refusée" ? "Position refusée : autorisez-la (navigateur ou réglages d'Android), ou cherchez l'arrêt par son nom." : "Position " + m + " : activez la localisation et réessayez, ou cherchez l'arrêt par son nom." };
      rendre();
    };
    const essai = (haute, reprise) => navigator.geolocation.getCurrentPosition((p) => {
      if (!f) return;
      const r = (x) => Math.round(x * 1e4) / 1e4;
      APP.api("POST", "/api/transports/autour", { lat: r(p.coords.latitude), lon: r(p.coords.longitude) }, (err, x) => {
        if (!f) return;
        autour = err ? { cours: false, res: null, err: String(err), sans: [] } : { cours: false, res: (x && x.arrets) || [], err: "", sans: (x && x.sans_position) || [] };
        rendre();
        const b = document.querySelector("#tpFenetre .tp-proche:not(:disabled), #tpFenetre .tp-autourb");
        if (b) b.focus();
      });
    }, (e) => { if (reprise && e && e.code !== 1) { essai(!haute, false); return; } refus(e); }, { enableHighAccuracy: haute, timeout: 30000, maximumAge: 120000 });
    essai(!!(APP.apk && APP.apk.present), true);
  }
  // Un arrêt suivi : nom, directions servies (toucher pour n'en garder que certaines ; aucune choisie = toutes), Retirer
  function suiviReglage(s) {
    const z = el("div", "tp-suivi");
    const t = el("div", "tp-rt");
    t.appendChild(el("span", "tp-rn", s.nom));
    t.appendChild(el("span", "tp-rs", s.pret ? (s.directions.length ? "Directions choisies : " + s.directions.length : "Toutes les directions") : "Horaires en préparation"));
    z.appendChild(t);
    const ret = el("button", "b-small tp-retirer", "Retirer");
    ret.disabled = occupe || !!(reg.travail && reg.travail.suivi === s.id);
    ret.onclick = () => poster("/api/transports/suivi/retirer", { id: s.id });
    z.appendChild(ret);
    z.appendChild(arrivee(s));
    if (s.choix && s.choix.length) {
      const l = el("div", "tp-puces tp-dirs");
      const dirs = [];
      s.choix.forEach((c) => c.directions.forEach((x) => { if (dirs.indexOf(x) < 0) dirs.push(x); }));
      dirs.sort((a, b) => a.localeCompare(b, "fr"));
      dirs.forEach((x) => {
        const on = s.directions.indexOf(x) >= 0;
        const lignes = s.choix.filter((c) => c.directions.indexOf(x) >= 0).map((c) => (c.ligne && c.ligne.court) || "").filter(Boolean).join(", ");
        const p = el("button", "b-small tp-puce tp-pdir" + (on ? " sel" : ""), (lignes ? lignes + " → " : "→ ") + x);
        p.setAttribute("aria-pressed", on ? "true" : "false");
        p.disabled = occupe;
        p.onclick = () => poster("/api/transports/suivi", { id: s.id, directions: on ? s.directions.filter((y) => y !== x) : s.directions.concat([x]) });
        l.appendChild(p);
      });
      z.appendChild(l);
    }
    return z;
  }
  // Itinéraire (demande du 21/12) : arrêt d'arrivée ; seuls les trains et bus qui y vont sans changer restent, toutes missions confondues, avec l'heure d'arrivée
  function arrivee(s) {
    const z = el("div", "tp-vers");
    if (s.vers) {
      z.appendChild(el("span", "tp-rs", "Arrivée : " + (s.vers_nom || s.vers)));
      const sans = el("button", "b-small tp-sansvers", "Sans arrivée");
      sans.disabled = occupe || !!reg.travail;
      sans.onclick = () => poster("/api/transports/suivi", { id: s.id, vers: null });
      z.appendChild(sans);
      return z;
    }
    const a = versQ[s.id];
    if (!a) {
      const o = el("button", "b-small tp-choixvers", "Choisir l'arrivée");
      o.disabled = occupe || !!reg.travail;
      o.onclick = () => { versQ[s.id] = { q: "", res: null, cours: false, err: "" }; rendre(); const i = document.querySelector("#tpFenetre .tp-vin"); if (i) i.focus(); };
      z.appendChild(o);
      return z;
    }
    const q = el("div", "tp-q");
    q.appendChild(champ("tp-vin", a.q, "Arrêt d'arrivée", (v) => { a.q = v; suggerer(a, s.reseau); }, () => chercherVers(s)));
    const go = el("button", "b-small tp-chercher", a.cours ? "Recherche…" : "Chercher");
    go.disabled = a.cours; go.onclick = () => chercherVers(s); q.appendChild(go);
    z.appendChild(q);
    a.sauf = s.arret;
    a.puce = (x) => {
      const p = el("button", "b-small tp-puce tp-pvers", x.nom);
      p.disabled = occupe || !!reg.travail;
      p.onclick = () => poster("/api/transports/suivi", { id: s.id, vers: x.id }, () => { delete versQ[s.id]; });
      return p;
    };
    z.appendChild(resultats(a));
    return z;
  }
  // Auto-complétion (demande du 22/12) : propositions pendant la frappe (2 lettres au moins, 250 ms après la dernière touche) ; seule la boîte des résultats
  // est refaite (le champ garde le focus et le clavier) ; une réponse dépassée par une frappe plus récente est ignorée
  let nResultats = 0;
  function resultats(a) {
    if (!a.k) a.k = "r" + (++nResultats);
    const b = el("div", "tp-res"); b.setAttribute("data-k", a.k);
    if (a.err) b.appendChild(el("div", "hb-err", a.err));
    if (a.res && !a.res.length) b.appendChild(el("div", "hb-note", "Aucun arrêt de ce nom dans ce réseau."));
    const l = a.res ? a.res.filter((x) => x.id !== a.sauf) : [];
    if (l.length) { const p = el("div", "tp-puces"); l.forEach((x) => p.appendChild(a.puce(x))); b.appendChild(p); }
    return b;
  }
  function suggerer(a, reseau) {
    clearTimeout(a.minuterie);
    const n = a.n = (a.n || 0) + 1, q = a.q.trim();
    const refaire = () => { const v = document.querySelector('#tpFenetre .tp-res[data-k="' + a.k + '"]'); if (v && a.puce) v.parentNode.replaceChild(resultats(a), v); };
    if (q.length < 2) { a.res = null; a.err = ""; refaire(); return; }
    a.minuterie = setTimeout(() => {
      APP.api("POST", "/api/transports/arrets", { reseau: reseau, q: q }, (err, r) => {
        if (!f || n !== a.n) return;
        if (err) { a.err = String(err); a.res = null; } else { a.err = ""; a.res = (r && r.arrets) || []; }
        refaire();
      });
    }, 250);
  }
  function chercherVers(s) {
    const a = versQ[s.id];
    if (!a) return;
    if (a.q.trim().length < 2) { a.err = "Tapez au moins 2 lettres du nom de l'arrêt."; rendre(); return; }
    a.cours = true; a.err = ""; rendre();
    APP.api("POST", "/api/transports/arrets", { reseau: s.reseau, q: a.q.trim() }, (err, r) => {
      a.cours = false;
      if (!f) return;
      if (err) { a.err = String(err); a.res = null; } else a.res = (r && r.arrets) || [];
      rendre();
      const z = document.querySelector("#tpFenetre .tp-pvers:not(:disabled), #tpFenetre .tp-vin");
      if (z) z.focus();
    });
  }
  function chercherReseaux() {
    const t = cherche.q.trim();
    if (t.length < 2) { cherche.err = "Tapez au moins 2 lettres : ville, réseau ou région."; rendre(); return; }
    cherche.cours = true; cherche.err = ""; rendre();
    APP.api("POST", "/api/transports/reseaux", { q: t }, (err, r) => {
      cherche.cours = false;
      if (!f) return;
      if (err) { cherche.err = String(err); cherche.res = null; } else cherche.res = (r && r.reseaux) || [];
      rendre();
      const z = document.querySelector("#tpFenetre .tp-installer:not(:disabled), #tpFenetre .tp-qin");
      if (z) z.focus();
    });
  }
  function chercherArret(id) {
    const a = arrets[id];
    if (!a) return;
    if (a.q.trim().length < 2) { a.err = "Tapez au moins 2 lettres du nom de l'arrêt."; rendre(); return; }
    a.cours = true; a.err = ""; rendre();
    APP.api("POST", "/api/transports/arrets", { reseau: id, q: a.q.trim() }, (err, r) => {
      a.cours = false;
      if (!f) return;
      if (err) { a.err = String(err); a.res = null; } else a.res = (r && r.arrets) || [];
      rendre();
      const z = document.querySelector("#tpFenetre .tp-puce:not(.tp-pdir):not(:disabled), #tpFenetre .tp-ain");
      if (z) z.focus();
    });
  }
  APP.surActualisation(() => charger(false), 59);
  APP.surTirer(() => charger(true), 59);
  // ---------- widgets « Transports » d'une pièce (genres transports-<format> de pieces-tuiles.js) ----------
  // complet : la carte de l'accueil en hauteur (résumé, un bouton par arrêt suivi, prochains départs) ; arrêt enregistré avec le widget (suivi, facultatif), remplacé sur un écran par son bouton (localStorage transports.widgets).
  // compact {suivi, direction?} : départs d'une destination (direction de l'arrêt, ou arrivée de l'itinéraire) ; ses départs sont demandés au serveur (?dest=) : les 8 de l'arrêt peuvent n'en contenir aucun.
  const FORMATS = { complet: "Complet", compact: "Compact" }, CLE_W = "transports.widgets", VOULUE = 120000;
  const voulues = {}; // « suivi~direction » -> dernier affichage (ms) : demandée tant qu'un widget la montre
  let choixW = {}, choixDir = null, dirLecture = false;
  try { choixW = JSON.parse(localStorage.getItem(CLE_W)) || {}; } catch (e) { /* stockage indisponible ou abîmé : premier arrêt */ }
  const span = (cls, t) => el("span", cls, t === undefined ? "" : t);
  function demandes() {
    const l = Object.keys(voulues).filter((k) => { if (Date.now() - voulues[k] < VOULUE) return true; delete voulues[k]; return false; });
    return l.length ? "?" + l.slice(0, 24).map((k) => "dest=" + encodeURIComponent(k)).join("&") : "";
  }
  function vouloir(b) {
    if (!b.suivi || !b.direction) return;
    const k = b.suivi + "~" + b.direction, neuve = !voulues[k] || Date.now() - voulues[k] >= VOULUE;
    voulues[k] = Date.now();
    if (neuve) setTimeout(() => charger(true), 0);
  }
  const suiviDe = (id) => suivis().filter((s) => s.id === id)[0] || null;
  // Choix fait sur cet écran : « suivi » ou « suivi~arrêt enregistré alors » ; il ne vaut plus quand l'arrêt enregistré avec le widget a changé
  const choixLocal = (b) => { const c = String((b.n && choixW[b.n]) || "").split("~"); return (c[1] || "") === (b.suivi || "") ? c[0] : ""; };
  const arretDuWidget = (b) => (b.format === "compact" ? suiviDe(b.suivi) : suiviDe(choixLocal(b)) || suiviDe(b.suivi) || suivis()[0] || null);
  // Boutons du complet : les trois premiers arrêts, celui enregistré avec le widget toujours compris
  const boutonsDe = (b) => { const l = suivis(), s = suiviDe(b.suivi); return !s || l.indexOf(s) < 3 ? l.slice(0, 3) : l.slice(0, 2).concat([s]); };
  // Départs à montrer, ou null tant qu'ils ne sont pas lus
  function departsDe(b, s) {
    if (!s || !b.direction) return s ? s.departs : null;
    const x = (s.destinations || []).filter((y) => y.direction === b.direction)[0];
    return x ? x.departs : null;
  }
  // Une seule destination montrée : ni direction à écrire sur chaque ligne, ni largeur pour elle
  const unique = (b) => { const s = suiviDe(b.suivi); return !!b.direction || !!(s && s.vers); };
  const perturbe = (s) => !!(s.alertes && s.alertes.length);
  function signature(b) {
    vouloir(b);
    const s = arretDuWidget(b), l = departsDe(b, s);
    return JSON.stringify([!!d, b.format === "compact" ? 0 : boutonsDe(b).map((x) => [x.id, x.nom]), s && [s.id, s.nom, s.arret, s.vers, s.etat, perturbe(s)], l && l.map((x) => [x.route, x.direction, x.arrivee, quand(x), x.heure, x.theorique, x.retard, x.supprime])]);
  }
  function signer() {
    const w = JSON.stringify(suivis().map((s) => [s.id, s.nom, s.etat, perturbe(s), s.departs, s.destinations]));
    if (w !== sigW) { sigW = w; if (APP.view === "lights") APP.render(); }
  }
  const motifVide = (s, l) => (!d ? "Lecture…" : !s ? "Arrêt retiré de la liste" : s.etat === "en_cours" ? "Mise à jour…" : s.etat !== "pret" ? "Horaires indisponibles" : !l ? "Lecture…" : !l.length ? "Aucun départ dans les 24 h" : "");
  // Destination et provenance du widget compact
  function titres(b) {
    const s = suiviDe(b.suivi), de = s ? s.arret || s.nom : "";
    if (!s) return [b.direction || "Transports", ""];
    return b.direction ? [b.direction, "depuis " + de] : s.vers ? [s.vers, "depuis " + de] : [de, "toutes les directions"];
  }
  const nomWidget = (b) => { if (b.format !== "compact") return "Transports · " + FORMATS[b.format]; const t = titres(b); return "Transports · " + t[0] + (t[1] ? " " + t[1] : "") + " · " + FORMATS.compact; };
  function widget(b) { return b.format === "compact" ? widgetCompact(b) : widgetComplet(b); }
  function widgetComplet(b) {
    const w = el("div", "tp-w tp-w-complet", ""), s = arretDuWidget(b), l = boutonsDe(b), dep = departsDe(b, s), vide = d && !suivis().length ? "Aucun arrêt suivi" : motifVide(s, dep);
    w.setAttribute("role", "group"); w.setAttribute("aria-label", "Transports");
    w.onclick = () => ouvrir(false);
    const t = el("button", "tp-wtete", ""); t.type = "button"; // son appui remonte au widget
    t.appendChild(span("tp-wnom", "Transports")); t.appendChild(span("tp-wsub", d ? resume(s) : "Lecture…"));
    w.appendChild(t);
    if (l.length > 1) {
      const z = el("div", "tp-wchoix", "");
      l.forEach((x) => {
        const on = !!s && x.id === s.id, k = el("button", "b-small tp-wsuivi" + (on ? " sel" : ""), x.nom);
        k.type = "button"; k.setAttribute("aria-pressed", on ? "true" : "false");
        k.onclick = (e) => { e.stopPropagation(); choisirWidget(b, x.id); };
        z.appendChild(k);
      });
      w.appendChild(z);
    }
    if (vide) { if (d && s) w.appendChild(el("div", "tp-wvide", vide)); return w; }
    const u = el("ul", "tp-wl", "");
    dep.forEach((x) => { const li = el("li", "tp-li tp-wli" + (x.supprime ? " tp-supp" : ""), ""); remplirDepart(li, x); u.appendChild(li); });
    w.appendChild(u);
    return w;
  }
  function widgetCompact(b) {
    const w = el("button", "tp-w tp-w-compact", ""), s = arretDuWidget(b), dep = departsDe(b, s), t = titres(b), vide = motifVide(s, dep), seule = unique(b);
    w.type = "button"; w.onclick = () => ouvrir(false);
    const h = span("tp-wtete"); h.appendChild(span("tp-wnom", t[0])); h.appendChild(span("tp-wsub", (s && perturbe(s) ? "perturbé · " : "") + t[1])); w.appendChild(h);
    w.setAttribute("aria-label", "Transports, " + t.filter(Boolean).join(" ") + " : " + (vide || dep.slice(0, 3).map((x) => ((x.ligne && x.ligne.court) || "") + (seule ? " " : " vers " + x.direction + " ") + quand(x)).join(", ")));
    if (vide) { w.appendChild(span("tp-wvide", vide)); return w; }
    const u = span("tp-wl");
    dep.forEach((x) => {
      const li = span("tp-wd" + (x.supprime ? " tp-supp" : ""));
      li.appendChild(pastille(x.ligne));
      if (!seule) li.appendChild(span("tp-dir", x.direction || "—"));
      li.appendChild(span("tp-dm" + (x.supprime ? " tp-rtsup" : ""), x.supprime ? "Supprimé" : minutes(x.dans) || ""));
      if (x.supprime || x.dans > 0) li.appendChild(heureDepart(x, "tp-h")); // « maintenant » se passe de l'heure
      u.appendChild(li);
    });
    w.appendChild(u);
    return w;
  }
  function choisirWidget(b, id) {
    if (!b.n) return;
    delete choixW[b.n]; choixW[b.n] = id + (b.suivi ? "~" + b.suivi : "");
    Object.keys(choixW).slice(0, -100).forEach((k) => delete choixW[k]); // widgets retirés depuis longtemps
    garderChoix();
    APP.render();
  }
  function garderChoix() { try { localStorage.setItem(CLE_W, JSON.stringify(choixW)); } catch (e) { /* stockage indisponible : choix de la séance */ } }
  function oublierChoix(n) { if (choixW[n]) { delete choixW[n]; garderChoix(); } }
  // Aperçu du widget compact (Admin) : destination proposée d'office pour un arrêt (celle de son prochain départ), directions servies lues dans le réglage
  function cible(id) {
    const s = suiviDe(id) || choixAccueil();
    if (!s) return {};
    const x = s.vers ? null : s.departs.filter((y) => y.direction && y.direction.length <= 120)[0];
    return Object.assign({ suivi: s.id }, x ? { direction: x.direction } : {});
  }
  function lireDirections() {
    if (dirLecture) return;
    dirLecture = true;
    APP.api("GET", "/api/transports/reglage", null, (err, r) => {
      dirLecture = false;
      if (err || !r || !Array.isArray(r.suivis)) { choixDir = choixDir || {}; APP.render(); return; }
      choixDir = {};
      r.suivis.forEach((s) => {
        const vus = {};
        (s.choix || []).forEach((x) => { if (!s.lignes.length || s.lignes.indexOf(x.route) >= 0) x.directions.forEach((y) => { if (y && y.length <= 120 && (!s.directions.length || s.directions.indexOf(y) >= 0)) vus[y] = true; }); });
        choixDir[s.id] = Object.keys(vus).sort((a, c) => a.localeCompare(c, "fr"));
      });
      APP.render();
    });
  }
  // -> [directions], ou null tant qu'elles ne sont pas lues
  const directions = (id) => (choixDir ? choixDir[id] || [] : null);
  APP.transports = { ouvrir: () => ouvrir(false), reglages: () => ouvrir(true), charger: () => charger(true), pastille, widget, FORMATS, signature, nomWidget, unique, cible, suivis, directions, lireDirections, affiche: (b) => (arretDuWidget(b) || {}).id, oublierChoix };
  charger(true);
})();
// FIN
