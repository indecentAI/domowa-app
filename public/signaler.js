// @zone signaler | Fenêtre « Signaler un problème » (étape signaler, préfixe sg-, cadre hb- de hubs.css, signaler.css) : bug (thème, précision, description) ou évolution (description, sujets facultatifs),
// aperçu du message, puis l'application mail de l'appareil ouverte par un lien mailto: vers ADRESSE (rien n'est envoyé par l'application ni par le serveur : l'utilisateur envoie lui-même), ou « Copier le texte ».
// Infos techniques facultatives (case cochée par défaut, montrées dans l'aperçu) : version du serveur (GET /api/clients), interface, navigateur, mode et rôle, types de hubs (GET /api/hubs : nom du type seulement),
// écran et thème ; jamais de nom d'appareil ou de pièce, d'identifiant, d'adresse, de jeton ni de localisation (règle « Signaler » de .claude/rules/signaler.md). Ouverte par la ligne « Signaler un problème »
// du sous-écran Réglages (tel.js), tout rôle. APP.signaler {ouvrir, construire, ADRESSE}.
(function () {
  "use strict";
  const el = APP.el;
  const ADRESSE = "domowa.support@gmail.com";
  const MAX = 1500;
  // Arbre des bugs : thème -> précisions (toujours « Autre » en dernier) ; « Autre » sans précision
  const SUJETS = ["Accueil", "Lumières et prises", "Pièces et plan", "Scénarios", "Animations", "Équipements", "Caméras", "Électroménager", "Hubs et connexion",
    "Téléphone et application Android", "Accès depuis un autre appareil", "Mises à jour", "Thèmes et affichage", "Mode démonstration"];
  const ARBRE = [
    ["Général", ["L'application ne s'ouvre pas ou reste blanche", "Lenteur", "« Hors ligne » alors que tout marche", "Mise à jour impossible"]],
    ["Affichage", ["Texte coupé ou illisible", "Bouton difficile à toucher", "Mauvaise disposition (paysage, portrait, téléphone)", "Couleurs ou thème"]],
    ["Fonctions", ["Accueil", "Lumières et prises", "Pièces et plan", "Scénarios", "Animations", "Équipements", "Caméras", "Électroménager", "Mode démonstration"]],
    ["Connexion", ["Hub DIRIGERA", "Home Assistant", "Compte SmartThings", "Accès depuis un autre appareil"]],
    ["Autre", null]
  ];
  const AIDE = [
    ["À quoi sert cette fenêtre ?", "À signaler un problème ou à proposer une amélioration. Elle prépare un message guidé, que vous envoyez vous-même depuis votre application mail, à l'adresse " + ADRESSE + "."],
    ["Qu'est-ce qui est envoyé ?", "Seulement ce que montre l'aperçu, et seulement quand vous appuyez sur Envoyer dans votre application mail. Domowa n'envoie rien lui-même."],
    ["Infos techniques", "La version, le type d'appareil (tablette, téléphone, application Android), le navigateur, le mode (local ou distant), les types de hubs, la taille de l'écran et le thème. Elles aident à reproduire le problème. Décochez la case pour ne pas les joindre. Jamais de nom d'appareil ou de pièce, d'adresse, de code ni de position."],
    ["L'application mail ne s'ouvre pas", "« Copier le texte » met le message complet (objet compris) dans le presse-papiers : collez-le dans un mail à " + ADRESSE + ", depuis n'importe quel appareil."],
    ["Réponse", "La réponse arrive à l'adresse mail qui a envoyé le message."]
  ];
  let root = null, body = null, aide = false;
  // f : {type: bug | evolution, theme, precision, texte, sujets: [], infos: bool, tech: [[libellé, valeur]] | null, etape, copie}
  let f = null;

  function fermer() { if (!root) return; document.body.removeChild(root); root = null; body = null; aide = false; f = null; }
  function ouvrir() {
    if (root) return;
    f = { type: null, theme: null, precision: null, texte: "", sujets: [], infos: true, tech: null, etape: "choix", copie: "" };
    root = el("div", "hb-scrim"); root.id = "sgFenetre";
    root.onclick = (e) => { if (e.target === root) fermer(); };
    const panel = el("div", "hb-panel sg-panel"), head = el("div", "hb-head"), ics = el("div", "hb-ics");
    const q = el("button", "hb-ic", "?"), x = el("button", "hb-ic", "×");
    head.appendChild(el("div", "hb-titre", "Signaler un problème"));
    q.title = "Aide"; q.setAttribute("aria-label", "Aide"); q.onclick = () => { aide = !aide; rendre(); };
    x.title = "Fermer"; x.setAttribute("aria-label", "Fermer"); x.onclick = fermer;
    ics.appendChild(q); ics.appendChild(x); head.appendChild(ics);
    body = el("div", "hb-body sg-body");
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel); document.body.appendChild(root);
    rendre();
    lireTech();
  }

  // Infos techniques : lues une fois à l'ouverture (1,5 s au plus par requête, sinon « inconnue ») ; types de hubs seulement (nom du type, jamais une adresse ni un nom donné par l'utilisateur)
  function lireUn(url, fn) {
    let fini = false;
    const t = setTimeout(() => { if (!fini) { fini = true; fn(null); } }, 1500);
    APP.api("GET", url, null, (err, d) => { if (fini) return; fini = true; clearTimeout(t); fn(err ? null : d); });
  }
  function lireTech() {
    let version, hubs, n = 2;
    const fin = () => { if (--n || !f) return; f.tech = tech(version, hubs); if (f.etape === "apercu") rendre(); };
    lireUn("/api/clients", (d) => { version = d && d.serveur && typeof d.serveur.version === "string" ? d.serveur.version : null; fin(); });
    lireUn("/api/hubs", (d) => { hubs = d && Array.isArray(d.types) ? d.types : null; fin(); });
  }
  const court = (s, n) => String(s == null ? "" : s).replace(/[\r\n\t]+/g, " ").slice(0, n);
  function tech(version, hubs) {
    const apk = APP.apk && APP.apk.present, ua = navigator.userAgent || "";
    const ch = /Chrome\/(\d+)/.exec(ua);
    let inter = apk ? "application Android" + (APP.apk.maj && APP.apk.maj.version ? " " + court(APP.apk.maj.version, 20) : "") : (APP.tel ? "téléphone" : "tablette") + " (navigateur)";
    if (apk) inter += APP.tel ? ", version téléphone" : ", version tablette";
    let lh = "inconnus";
    if (hubs) {
      const l = hubs.filter((t) => t && t.nb > 0).map((t) => court(t.nom || t.type, 40) + (t.simule ? " (simulé)" : "") + (t.panne ? " (en panne)" : ""));
      lh = l.length ? l.join(", ") : "aucun";
    }
    const o = window.innerWidth >= window.innerHeight ? "paysage" : "portrait";
    return [
      ["Version", version ? court(version, 20) : "inconnue"],
      ["Interface", inter],
      ["Navigateur", ch ? "Chrome " + ch[1] : "autre"],
      ["Mode", APP.distant ? "distant, rôle " + (APP.admin() ? "Admin" : "Usage") : "local"],
      ["Hubs", lh],
      ["Écran", window.innerWidth + "x" + window.innerHeight + " " + o + (APP.theme && APP.theme.nom ? ", thème " + court(APP.theme.nom(), 30) : "")]
    ];
  }

  // Message construit (aussi lu par le banc) : {objet, corps}
  function construire(x) {
    const v = (x.tech && x.tech[0][1] !== "inconnue") ? x.tech[0][1].split("-")[0] : "";
    const chemin = x.type === "bug" ? [x.theme].concat(x.precision ? [x.precision] : []).join(" › ") : (x.sujets.length ? x.sujets.join(", ") : "");
    const objet = "[Domowa" + (v ? " " + v : "") + "] " + (x.type === "bug" ? "Bug" : "Évolution") + (chemin ? " · " + chemin : "");
    const L = ["Type : " + (x.type === "bug" ? "Bug" : "Évolution")];
    if (x.type === "bug") { L.push("Thème : " + x.theme); if (x.precision) L.push("Précision : " + x.precision); }
    else L.push("Sujets : " + (x.sujets.length ? x.sujets.join(", ") : "aucun"));
    L.push("", "Description :", x.texte.trim());
    if (x.infos) {
      L.push("", "-- Infos techniques --");
      (x.tech || [["Infos", "lecture en cours"]]).forEach((t) => L.push(t[0] + " : " + t[1]));
    }
    return { objet: objet, corps: L.join("\n") };
  }

  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; return b; }
  function retour(fn) { return bouton("b-small hb-retour sg-retour", "← Retour", fn); }
  function chemin() {
    const t = f.type === "bug" ? "Bug" + (f.theme ? " · " + f.theme : "") + (f.precision ? " › " + f.precision : "") : "Évolution";
    return el("div", "sg-chemin", t);
  }
  function aller(e) { f.etape = e; f.copie = ""; rendre(); }
  function choix(liste, sel, fn, cls) {
    const g = el("div", "sg-grille" + (cls ? " " + cls : ""));
    liste.forEach((t) => {
      const b = bouton("sg-choix" + (sel(t) ? " sel" : ""), t, () => fn(t));
      b.setAttribute("aria-pressed", sel(t) ? "true" : "false");
      g.appendChild(b);
    });
    return g;
  }

  function rendre() {
    if (!body) return;
    body.replaceChildren();
    if (aide) {
      body.appendChild(retour(() => { aide = false; rendre(); }));
      for (const r of AIDE) { body.appendChild(el("div", "hb-sec", r[0])); body.appendChild(el("p", "hb-p", r[1])); }
      return;
    }
    const e = f.etape;
    if (e === "choix") {
      body.appendChild(el("p", "hb-p sg-intro", "Un message est préparé ici, puis vous l'envoyez depuis votre application mail. Aucun compte à créer."));
      const g = el("div", "sg-deux");
      const b1 = bouton("sg-gros", "", () => { f.type = "bug"; f.theme = null; f.precision = null; aller("theme"); });
      b1.appendChild(el("span", "sg-gtitre", "Signaler un bug")); b1.appendChild(el("span", "sg-gsous", "Quelque chose ne marche pas comme prévu"));
      const b2 = bouton("sg-gros", "", () => { f.type = "evolution"; aller("texte"); });
      b2.appendChild(el("span", "sg-gtitre", "Proposer une évolution")); b2.appendChild(el("span", "sg-gsous", "Une idée, une amélioration"));
      b1.id = "sgBug"; b2.id = "sgEvo";
      g.appendChild(b1); g.appendChild(b2); body.appendChild(g);
      return;
    }
    if (e === "theme") {
      body.appendChild(retour(() => aller("choix")));
      body.appendChild(el("div", "hb-sec", "Où se trouve le problème ?"));
      body.appendChild(choix(ARBRE.map((a) => a[0]), (t) => t === f.theme, (t) => {
        f.theme = t; f.precision = null;
        const a = ARBRE.find((x) => x[0] === t);
        aller(a[1] ? "precision" : "texte");
      }, "sg-themes"));
      return;
    }
    if (e === "precision") {
      body.appendChild(retour(() => aller("theme")));
      body.appendChild(chemin());
      body.appendChild(el("div", "hb-sec", "Plus précisément"));
      const a = ARBRE.find((x) => x[0] === f.theme);
      body.appendChild(choix(a[1].concat(["Autre"]), (t) => t === f.precision, (t) => { f.precision = t; aller("texte"); }));
      return;
    }
    if (e === "texte") {
      const bug = f.type === "bug";
      body.appendChild(retour(() => aller(bug ? (ARBRE.find((x) => x[0] === f.theme)[1] ? "precision" : "theme") : "choix")));
      body.appendChild(chemin());
      const lab = el("label", "hb-lab sg-lab", bug ? "Décrivez le problème" : "Décrivez votre idée");
      lab.setAttribute("for", "sgTexte");
      body.appendChild(lab);
      const t = document.createElement("textarea");
      t.id = "sgTexte"; t.className = "sg-texte"; t.maxLength = MAX; t.rows = 4; t.value = f.texte;
      t.placeholder = bug ? "Ce que j'ai fait, ce qui s'est passé, ce que j'attendais" : "Ce que vous aimeriez pouvoir faire, et pourquoi";
      const cpt = el("div", "sg-cpt", f.texte.length + " / " + MAX);
      const suite = bouton("b-main sg-suite", "Continuer", () => aller(bug ? "apercu" : "sujets"));
      suite.disabled = !f.texte.trim();
      t.oninput = () => { f.texte = t.value; cpt.textContent = t.value.length + " / " + MAX; suite.disabled = !t.value.trim(); };
      body.appendChild(t); body.appendChild(cpt);
      body.appendChild(suite);
      return;
    }
    if (e === "sujets") {
      body.appendChild(retour(() => aller("texte")));
      body.appendChild(chemin());
      body.appendChild(el("div", "hb-sec", "Sujets concernés (facultatif)"));
      body.appendChild(choix(SUJETS, (t) => f.sujets.indexOf(t) >= 0, (t) => {
        const i = f.sujets.indexOf(t);
        if (i >= 0) f.sujets.splice(i, 1); else f.sujets.push(t);
        f.sujets.sort((a, b) => SUJETS.indexOf(a) - SUJETS.indexOf(b));
        rendre();
      }, "sg-sujets"));
      body.appendChild(bouton("b-main sg-suite", "Continuer", () => aller("apercu")));
      return;
    }
    if (e === "apercu") {
      body.appendChild(retour(() => aller(f.type === "bug" ? "texte" : "sujets")));
      const m = construire(f);
      const ap = el("div", "sg-apercu");
      ap.appendChild(el("div", "sg-a-l", "À : " + ADRESSE));
      ap.appendChild(el("div", "sg-a-l sg-a-objet", "Objet : " + m.objet));
      ap.appendChild(el("pre", "sg-a-corps", m.corps));
      body.appendChild(ap);
      const lc = el("label", "sg-case");
      const c = document.createElement("input");
      c.type = "checkbox"; c.id = "sgInfos"; c.checked = f.infos;
      c.onchange = () => { f.infos = c.checked; rendre(); };
      lc.appendChild(c); lc.appendChild(el("span", "", "Joindre les infos techniques"));
      body.appendChild(lc);
      const r = el("div", "hb-rang sg-actions");
      const apk = APP.apk && APP.apk.present && !APP.apk.mail; // ancien APK (sans « mail ») : la WebView refuse le lien mailto: ; V2.3 révision 8 (apk-mail) : l'APK l'ouvre (Origine.mail)
      if (!apk) r.appendChild(bouton("b-main sg-mail", "Ouvrir l'application mail", () => envoyerMail(m)));
      r.appendChild(bouton((apk ? "b-main" : "b-small") + " sg-copier", "Copier le texte", () => copier(m)));
      body.appendChild(r);
      if (f.copie) body.appendChild(el("div", f.copie === "ko" ? "hb-err" : "hb-ok", f.copie === "ko" ? "Copie impossible : sélectionnez le texte de l'aperçu et copiez-le à la main." : "Texte copié. Collez-le dans un mail à " + ADRESSE + "."));
      else body.appendChild(el("div", "hb-note sg-note", apk ? "Copiez le texte, puis collez-le dans un mail à " + ADRESSE + "." : "Votre application mail s'ouvre avec ce message : il ne reste qu'à l'envoyer."));
      return;
    }
  }

  function envoyerMail(m) {
    const a = document.createElement("a");
    a.href = "mailto:" + ADRESSE + "?subject=" + encodeURIComponent(m.objet) + "&body=" + encodeURIComponent(m.corps.replace(/\n/g, "\r\n"));
    a.style.display = "none";
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
  }
  function copier(m) {
    const t = "À : " + ADRESSE + "\nObjet : " + m.objet + "\n\n" + m.corps;
    const fin = (ok) => { if (!f) return; f.copie = ok ? "ok" : "ko"; rendre(); };
    const secours = () => {
      const z = document.createElement("textarea");
      z.value = t; z.setAttribute("readonly", ""); z.style.position = "fixed"; z.style.opacity = "0";
      document.body.appendChild(z); z.select();
      let ok = false;
      try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(z); fin(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(() => fin(true), secours);
    else secours();
  }

  APP.signaler = { ouvrir: ouvrir, construire: construire, ADRESSE: ADRESSE, ARBRE: ARBRE, SUJETS: SUJETS };
})();
// FIN
