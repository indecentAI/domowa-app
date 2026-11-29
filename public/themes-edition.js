// @zone themes | Fenêtre « Thèmes » (V2.2 étape 10, préfixe th-, cadre hb- de hubs.css) : choix du thème de cet appareil (Automatique, thèmes du registre APP_THEMES, page rechargée) ; éditeur : palette du thème (10 couleurs, CLES de modules/themes.mjs), chaque couleur choisie parmi celles du thème ou librement (input color) ; V2.3 étape themes-police : police du thème (APP_THEME.POLICES, Outfit par défaut), aperçu en direct sur toute la page, contrastes vérifiés (4,5:1 : texte et texte atténué sur le fond et les cartes ; enregistrement refusé en dessous) ; V2.3 révision 5 : onglets Couleurs / Police (tablist, flèches), contraste en défaut marqué sur la couleur en cause, pied fixe (contrastes, Rétablir / Supprimer, Annuler, Enregistrer), colonnes empilées sous 820 px de large ; Sombre d'origine verrouillé (« Copier »), thèmes du registre modifiables (« Rétablir », deux appuis), thèmes créés (« Nouveau thème » à partir d'un thème, nom, « Supprimer », deux appuis). Serveur : GET /api/themes, POST /api/themes, POST /api/themes/supprimer ; copie locale par APP_THEME.recharger (version.js), relue au premier chargement et à l'ouverture. APP.themes {ouvrir, synchroniser, contraste, palette}.
(function () {
  "use strict";
  const el = APP.el, TH = window.APP_THEME, CLES = TH.CLES;
  const NOMS = { fond: "Fond", carte: "Cartes", texte: "Texte", attenue: "Texte atténué", accent: "Accent", succes: "ON, succès", alerte: "Alerte", danger: "Danger, Tout OFF", chaud: "Chaud", local: "Pièces locales" };
  const LUES = { fond: "--bg", carte: "--card", texte: "--text", attenue: "--muted" }; // variable lue pour chaque couleur (les autres : --<clé>)
  const POL = TH.POLICES, famille = (id) => (POL.find((p) => p.id === id) || POL[0]).famille + ",sans-serif", nomPolice = (id) => (POL.find((p) => p.id === id) || POL[0]).nom;
  const AIDE = "Choisissez le thème de cet appareil ; « Modifier » ouvre deux onglets, Couleurs et Police, qui changent le thème pour tous les appareils (« Annuler » abandonne). Le thème Sombre d'origine ne se modifie pas : « Copier » en fait un nouveau thème. Texte et texte atténué doivent rester lisibles sur le fond et sur les cartes (contraste 4,5:1 au moins). Les couleurs des lampes restent leurs vraies couleurs.";
  let root = null, panel = null, body = null, pied = null, vue = "liste", ed = null, erreur = "", info = "", occupe = false, arme = "", armeT = null, maxi = 20;

  // Couleurs lues dans la page (variables résolues par une sonde) : rgb(), rgba() ou color(srgb r g b) -> #rrggbb
  const hex2 = (n) => ("0" + Math.max(0, Math.min(255, Math.round(n))).toString(16)).slice(-2);
  function enHex(c) {
    let m = /color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(c);
    if (m) return "#" + hex2(m[1] * 255) + hex2(m[2] * 255) + hex2(m[3] * 255);
    m = /rgba?\((\d+), (\d+), (\d+)/.exec(c);
    return m ? "#" + hex2(+m[1]) + hex2(+m[2]) + hex2(+m[3]) : "#000000";
  }
  function lirePalette() {
    const s = el("span", ""); s.style.cssText = "position:absolute;visibility:hidden"; document.body.appendChild(s);
    const p = {};
    CLES.forEach((k) => { s.style.color = "var(" + (LUES[k] || "--" + k) + ")"; p[k] = enHex(getComputedStyle(s).color); });
    document.body.removeChild(s);
    return p;
  }
  // Palette d'un thème : posé un instant (sans ses couleurs pour l'origine), lu, puis le thème de l'appareil reposé
  function palette(th, origine) {
    TH.poser({ attr: th.attr, couleurs: origine ? {} : th.couleurs, couleur: th.couleur });
    const p = lirePalette();
    TH.appliquer();
    return p;
  }
  // Contraste WCAG entre deux #rrggbb
  function lum(h) { return [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4))).reduce((a, c, i) => a + c * [0.2126, 0.7152, 0.0722][i], 0); }
  function contraste(a, b) { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); }
  const PAIRES = [["texte", "fond", "Texte sur le fond", 4.5], ["texte", "carte", "Texte sur les cartes", 4.5], ["attenue", "fond", "Texte atténué sur le fond", 4.5], ["attenue", "carte", "Texte atténué sur les cartes", 4.5], ["accent", "carte", "Accent sur les cartes", 3]];

  // Copie locale relue du serveur (premier chargement, ouverture de la fenêtre, après chaque enregistrement)
  function synchroniser(cb) {
    APP.api("GET", "/api/themes", null, (err, r) => {
      if (!err && r && Array.isArray(r.themes)) { maxi = r.max || maxi; if (TH.recharger(r.themes) && root && vue === "liste") rendre(); }
      if (cb) cb(err, r);
    });
  }
  let lu = false;
  APP.surActualisation(() => { if (!lu) { lu = true; synchroniser(); } }, 58);

  function desarmer() { arme = ""; clearTimeout(armeT); }
  function armer(cle) { arme = cle; clearTimeout(armeT); armeT = setTimeout(() => { arme = ""; rendre(); }, 8000); }
  function fermer() {
    if (!root || occupe) return;
    desarmer(); document.body.removeChild(root); root = null; panel = null; body = null; pied = null; vue = "liste"; ed = null; erreur = ""; info = "";
    TH.appliquer(); // aperçu abandonné
  }
  function ouvrir() {
    if (root) return;
    root = el("div", "hb-scrim"); root.id = "thFenetre";
    root.onclick = (e) => { if (e.target === root) { if (vue !== "liste") versListe(); else fermer(); } };
    panel = el("div", "hb-panel th-panel"); const head = el("div", "hb-head"), ics = el("div", "hb-ics"), x = el("button", "hb-ic", "×");
    head.appendChild(el("div", "hb-titre", "Thèmes"));
    x.title = "Fermer"; x.setAttribute("aria-label", "Fermer"); x.onclick = fermer;
    ics.appendChild(x); head.appendChild(ics);
    body = el("div", "hb-body th-body");
    panel.appendChild(head); panel.appendChild(body); root.appendChild(panel); document.body.appendChild(root);
    vue = "liste"; rendre(); synchroniser();
  }
  function versListe() { desarmer(); ed = null; vue = "liste"; erreur = ""; TH.appliquer(); rendre(); }
  const bouton = (cls, texte, fn) => { const b = el("button", cls, texte); b.type = "button"; b.onclick = fn; b.disabled = occupe; return b; };
  function pastilles(c) { const p = el("span", "th-pals"); ["fond", "carte", "texte", "accent"].forEach((k) => { const s = el("span", "th-pal"); s.style.background = c[k]; p.appendChild(s); }); return p; }

  // Vue « liste » : choix de cet appareil, Modifier / Copier, Nouveau thème
  function vueListe(box) {
    const choix = TH.choix;
    box.appendChild(el("div", "th-aide", AIDE));
    box.appendChild(el("div", "hb-sec", "Thème de cet appareil"));
    const l = el("div", "th-liste");
    const auto = el("div", "th-ligne" + (choix === "auto" ? " sel" : ""));
    const ba = bouton("th-choix", "", () => APP.theme.choisir("auto"));
    ba.setAttribute("aria-pressed", choix === "auto" ? "true" : "false");
    ba.appendChild(el("span", "th-nom", "Automatique"));
    ba.appendChild(el("span", "th-tag", "suit Android (10 et suivants) ; Android 7 : Sombre"));
    auto.appendChild(ba); l.appendChild(auto);
    (window.APP_THEMES || []).forEach((t) => {
      const li = el("div", "th-ligne" + (choix === t.id ? " sel" : ""));
      const b = bouton("th-choix", "", () => APP.theme.choisir(t.id));
      b.setAttribute("aria-pressed", choix === t.id ? "true" : "false");
      b.appendChild(pastilles(palette(t)));
      const nm = el("span", "th-nom", t.nom); nm.style.fontFamily = famille(t.police); b.appendChild(nm);
      b.appendChild(el("span", "th-tag", t.verrou ? "d'origine, verrouillé" : t.modifie ? "modifié" : t.perso ? "créé" : ""));
      li.appendChild(b);
      li.appendChild(bouton("b-small th-act adm", t.verrou ? "Copier" : "Modifier", () => editer(t, !!t.verrou)));
      l.appendChild(li);
    });
    box.appendChild(l);
    const nb = (window.APP_THEMES || []).filter((t) => t.perso || t.modifie).length;
    const n = bouton("b-main th-nouveau adm", "Nouveau thème", () => { desarmer(); vue = "base"; erreur = ""; rendre(); });
    if (nb >= maxi) { n.disabled = true; box.appendChild(el("div", "th-aide", maxi + " thèmes personnalisés au plus : supprimez-en un pour en créer un autre.")); }
    box.appendChild(n);
  }
  // Vue « base » : thème de départ d'un nouveau thème
  function vueBase(box) {
    box.appendChild(bouton("b-small hb-retour", "← Retour", versListe));
    box.appendChild(el("div", "hb-sec", "Nouveau thème à partir de"));
    const l = el("div", "th-liste");
    (window.APP_THEMES || []).forEach((t) => {
      const b = bouton("th-choix th-base", "", () => editer(t, true));
      b.appendChild(pastilles(palette(t))); b.appendChild(el("span", "th-nom", t.nom));
      l.appendChild(b);
    });
    box.appendChild(l);
  }

  // Éditeur. Nouveau (copie) : base = base du thème copié (thème du registre), couleurs de départ = palette du thème copié, nom « <nom> (copie) ».
  function editer(t, copie) {
    desarmer(); erreur = ""; info = "";
    const base = t.perso ? t.base : t.id;
    const bt = (window.APP_THEMES || []).find((x) => x.id === base);
    const origine = palette(bt, true), depart = palette(t);
    let nom = t.nom;
    if (copie) { const noms = (window.APP_THEMES || []).map((x) => x.nom); nom = t.nom + " (copie)"; for (let i = 2; noms.includes(nom) && i < 50; i++) nom = t.nom + " (copie " + i + ")"; nom = nom.slice(0, 30); }
    ed = { id: copie ? null : t.id, base, perso: copie || !!t.perso, attr: copie ? (base === "sombre" ? "sombre-copie" : base) : t.attr, nom, origine, couleurs: Object.assign({}, depart), police: t.police || POL[0].id, choisie: "fond", onglet: "couleurs", modele: t };
    vue = "edition"; apercu(); rendre();
  }
  // Couleurs envoyées : seulement celles qui diffèrent de la base d'origine
  function differences() { const c = {}; CLES.forEach((k) => { if (ed.couleurs[k] !== ed.origine[k]) c[k] = ed.couleurs[k]; }); return c; }
  function apercu() { TH.poser({ attr: ed.attr, couleurs: differences(), couleur: ed.couleurs.fond, police: ed.police }); }
  function controles() { return PAIRES.map(([a, b, lib, min]) => { const r = contraste(ed.couleurs[a], ed.couleurs[b]); return { lib, r, min, ok: r >= min, bloque: min >= 4.5 }; }); }

  function enregistrer() {
    const ko = controles().filter((c) => !c.ok && c.bloque);
    if (ko.length) return;
    if (ed.perso && !String(ed.nom || "").trim()) { erreur = "Donnez un nom au thème."; rendre(); return; }
    const theme = { base: ed.base, couleurs: differences() };
    if (ed.police !== POL[0].id) theme.police = ed.police; // Outfit : jamais écrite
    if (ed.perso) { theme.nom = String(ed.nom).trim(); if (ed.id) theme.id = ed.id; } else theme.id = ed.id;
    occupe = true; erreur = ""; rendre();
    APP.api("POST", "/api/themes", { theme }, (err, r) => {
      occupe = false;
      if (err || !r) { erreur = err || "Réponse inattendue du serveur."; rendre(); return; }
      TH.recharger(r.themes);
      info = "« " + (theme.nom || ed.modele.nom) + " » enregistré" + (TH.id === r.id ? "." : " : touchez-le pour l'utiliser sur cet appareil.");
      versListe();
    });
  }
  function supprimer() {
    occupe = true; erreur = ""; rendre();
    APP.api("POST", "/api/themes/supprimer", { id: ed.id, confirm: true }, (err, r) => {
      occupe = false;
      if (err || !r) { erreur = err || "Réponse inattendue du serveur."; rendre(); return; }
      info = ed.perso ? "« " + ed.nom + " » supprimé." : "« " + ed.modele.nom + " » rétabli.";
      TH.recharger(r.themes); versListe();
    });
  }

  // Éditeur (V2.3 révision 5, ergonomie) : en-tête (Retour, titre, onglets Couleurs / Police), nom d'un thème créé, panneau de l'onglet ;
  // pied fixe hors du défilement (construirePied : contrastes, Rétablir / Supprimer, Annuler, Enregistrer). Paysage : deux colonnes ; sous 820 px de large : empilé.
  function choisirOnglet(o, focus) {
    if (ed.onglet === o) return;
    ed.onglet = o; rendre();
    if (focus) { const t = document.getElementById("thOng-" + o); if (t) t.focus(); }
  }
  function onglet(o, lib) {
    const sel = ed.onglet === o, b = bouton("th-ong" + (o === "police" ? " th-pol" : ""), "", () => choisirOnglet(o));
    b.id = "thOng-" + o; b.setAttribute("role", "tab"); b.setAttribute("aria-selected", sel ? "true" : "false"); b.tabIndex = sel ? 0 : -1;
    if (o === "police") { const aa = el("span", "th-aa", "Aa"); aa.style.fontFamily = famille(ed.police); aa.setAttribute("aria-hidden", "true"); b.appendChild(aa); }
    b.appendChild(el("span", "th-lib", lib));
    return b;
  }
  function vueEdition(box) {
    const tete = el("div", "th-tete");
    tete.appendChild(bouton("b-small hb-retour", "← Retour", versListe));
    tete.appendChild(el("div", "th-titre", ed.perso ? (ed.id ? "Thème créé" : "Nouveau thème") : "Modifier « " + ed.modele.nom + " »"));
    const ongs = el("div", "th-ongs");
    ongs.setAttribute("role", "tablist"); ongs.setAttribute("aria-label", "Réglages du thème");
    ongs.appendChild(onglet("couleurs", "Couleurs")); ongs.appendChild(onglet("police", "Police · " + nomPolice(ed.police)));
    ongs.onkeydown = (e) => { // flèches : onglet suivant (sélection qui suit le focus)
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight" && e.key !== "Home" && e.key !== "End") return;
      e.preventDefault(); choisirOnglet(ed.onglet === "police" ? "couleurs" : "police", true);
    };
    tete.appendChild(ongs); box.appendChild(tete);
    if (ed.perso) {
      const n = el("input", "th-saisie"); n.type = "text"; n.maxLength = 30; n.value = ed.nom; n.id = "thNom";
      n.setAttribute("aria-label", "Nom du thème"); n.placeholder = "Nom du thème";
      n.oninput = () => { ed.nom = n.value; };
      box.appendChild(n);
    }
    const pan = el("div", "th-panneau");
    pan.setAttribute("role", "tabpanel"); pan.setAttribute("aria-labelledby", "thOng-" + ed.onglet);
    if (ed.onglet === "police") vuePolice(pan); else vueCouleurs(pan);
    box.appendChild(pan);
  }
  // Onglet Couleurs : grille des 10 couleurs (contraste insuffisant marqué sur la couleur en cause), couleur choisie à droite (dessous sur un écran étroit)
  function vueCouleurs(pan) {
    const cols = el("div", "th-cols"), g = el("div", "th-col"), d = el("div", "th-col"), grille = el("div", "th-grille");
    CLES.forEach((k) => {
      const b = bouton("th-coul" + (ed.choisie === k ? " sel" : ""), "", () => { ed.choisie = k; rendre(); });
      b.setAttribute("aria-pressed", ed.choisie === k ? "true" : "false");
      const s = el("span", "th-pas"); s.style.background = ed.couleurs[k]; b.appendChild(s);
      b.appendChild(el("span", "th-lib", NOMS[k]));
      const m = el("span", "th-cko"); m.id = "thK-" + k; b.appendChild(m);
      grille.appendChild(b);
    });
    g.appendChild(grille);
    vueCouleur(d);
    cols.appendChild(g); cols.appendChild(d); pan.appendChild(cols);
  }
  // Couleur choisie : celles du thème (palette en cours, et la valeur d'origine), ou une autre
  function vueCouleur(d) {
    const k = ed.choisie, v = ed.couleurs[k];
    d.appendChild(el("div", "th-titre th-titre-c", NOMS[k] + " · " + v));
    const props = [];
    CLES.forEach((x) => { if (!props.includes(ed.couleurs[x])) props.push(ed.couleurs[x]); });
    if (!props.includes(ed.origine[k])) props.push(ed.origine[k]);
    const pal = el("div", "th-props");
    props.forEach((c) => {
      const b = bouton("th-prop" + (c === v ? " sel" : ""), "", () => { ed.couleurs[k] = c; apercu(); rendre(); });
      b.style.background = c; b.title = c + (c === ed.origine[k] ? " (d'origine)" : ""); b.setAttribute("aria-label", c + (c === ed.origine[k] ? " (d'origine)" : ""));
      pal.appendChild(b);
    });
    d.appendChild(el("div", "th-sous", "Couleurs du thème"));
    d.appendChild(pal);
    const autre = el("label", "th-autre"), inp = el("input", "");
    inp.type = "color"; inp.value = v; inp.id = "thAutre";
    inp.oninput = () => { ed.couleurs[k] = inp.value.toLowerCase(); apercu(); majContrastes(); };
    inp.onchange = () => rendre();
    autre.appendChild(inp); autre.appendChild(el("span", "", "Autre couleur…"));
    d.appendChild(autre);
  }
  // Onglet Police (V2.3 étape themes-police) : une police par case, nom en entier écrit dans sa police, exemple dessous ; aperçu en direct sur toute la page
  function vuePolice(pan) {
    pan.appendChild(el("div", "th-sous", "Toute la page change en direct ; la police est gardée avec le thème, pour tous les appareils."));
    const l = el("div", "th-polices");
    POL.forEach((p, i) => {
      const b = bouton("th-police" + (p.id === ed.police ? " sel" : ""), "", () => { ed.police = p.id; apercu(); rendre(); });
      b.setAttribute("aria-pressed", p.id === ed.police ? "true" : "false");
      b.style.fontFamily = famille(p.id);
      b.appendChild(el("span", "th-pnom", p.nom));
      b.appendChild(el("span", "th-pex", i === 0 ? "par défaut" : "Salon ON · 21,5 °C"));
      l.appendChild(b);
    });
    pan.appendChild(l);
  }
  function construirePied() {
    const p = el("div", "th-pied"), cb = el("div", "th-contr"), act = el("div", "th-acts");
    cb.id = "thContr"; cb.setAttribute("aria-live", "polite"); p.appendChild(cb);
    if (ed.id && (ed.perso || ed.modele.modifie)) {
      const cle = "sup", lib = ed.perso ? "Supprimer" : "Rétablir l'origine";
      act.appendChild(bouton("th-sup" + (arme === cle ? " arme" : ""), arme === cle ? (ed.perso ? "Supprimer « " + ed.nom + " » ?" : "Rétablir ?") : lib, () => { if (arme === cle) { desarmer(); supprimer(); } else { armer(cle); rendre(); } }));
    }
    act.appendChild(bouton("b-small th-annuler", "Annuler", versListe));
    const ok = bouton("b-main th-ok", "Enregistrer", enregistrer); ok.id = "thOk";
    if (occupe) { ok.setAttribute("aria-busy", "true"); ok.textContent = "Chargement…"; }
    act.appendChild(ok); p.appendChild(act);
    return p;
  }
  // Contrastes : dans le pied, une ligne si tout est lisible, sinon chaque paire en défaut ; sur la grille, le pire écart marqué sur la couleur du texte en cause
  function majContrastes() {
    const cb = document.getElementById("thContr"), ok = document.getElementById("thOk");
    if (!cb) return;
    cb.replaceChildren();
    const c = controles(), ko = c.filter((x) => !x.ok), ratio = (r) => r.toFixed(1).replace(".", ",") + ":1";
    if (!ko.length) cb.appendChild(el("div", "th-cok", "Contrastes : tout est lisible ✓"));
    ko.forEach((x) => { const l = el("div", "th-cligne" + (x.bloque ? " ko" : " av")); l.appendChild(el("span", "", x.lib)); l.appendChild(el("span", "th-ratio", ratio(x.r) + " ✗")); cb.appendChild(l); });
    const bloque = c.some((x) => !x.ok && x.bloque);
    if (bloque) cb.appendChild(el("div", "th-cmsg", "Contraste insuffisant (4,5:1 au moins) : texte difficile à lire, enregistrement impossible."));
    if (ok && !occupe) ok.disabled = bloque;
    CLES.forEach((k) => {
      const m = document.getElementById("thK-" + k);
      if (!m) return;
      const pire = PAIRES.map(([a], i) => (a === k && !c[i].ok ? c[i] : null)).filter(Boolean).sort((x, y) => x.r - y.r)[0];
      m.className = "th-cko" + (pire ? (pire.bloque ? " ko" : " av") : "");
      m.textContent = pire ? "✗ " + ratio(pire.r) : "";
      if (pire) m.title = pire.lib; else m.removeAttribute("title");
    });
  }

  function rendre() {
    if (!body) return;
    body.replaceChildren();
    if (info && vue === "liste") body.appendChild(el("div", "hb-ok th-info", info));
    if (vue === "liste") vueListe(body); else if (vue === "base") vueBase(body); else vueEdition(body);
    if (erreur) body.appendChild(el("div", "hb-err", erreur));
    if (pied && pied.parentNode) pied.parentNode.removeChild(pied);
    pied = null;
    if (vue === "edition") { pied = construirePied(); panel.appendChild(pied); majContrastes(); }
  }
  APP.themes = { ouvrir, synchroniser, contraste, palette: lirePalette };
})();
// FIN
