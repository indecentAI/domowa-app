// @zone ajout | Écran « Ajouter un appareil » (étape ajout-socle ; contrat « Ajout d'appareils » de .claude/rules/ajout.md ; Admin) : ouvert par « + Ajouter un appareil » de l'écran Appareils
// et par Plus › Gestion (tel.js). Écran (cadre APP.cadre, o.ecran, parent Appareils) en deux colonnes en paysage, empilées en portrait : « Trouvés sur le réseau » (POST /api/ajout/recherche à
// l'ouverture, « Ajouter » ou « Déjà ajouté ») et « Ajouter par type » (tuiles livrées seulement : Par adresse, Caméra). Fenêtre d'assistant (#ajAssistant, une seule, étapes internes) :
// adresse -> identification -> mot de passe si l'appareil est protégé (champ masqué, envoyé une fois, jamais gardé côté client après l'envoi ; étape wifi-local : nom d'utilisateur .aj-util si l'appareil en demande un) -> ajout -> « Nommer et ranger » (nom, usage
// de chaque sortie : Lampe, Prise, Autre appareil). Configuration d'un appareil ajouté (vue Appareils, APP.ajout.config) : usage des sorties et « Retirer de Domowa » (deux appuis).
// Étape shelly-https : message « chaîne de confiance Shelly » -> sous-étape « confiance » (texte collé, POST /api/shelly/confiance), puis identification reprise.
// Étape zigbee : familles sans adresse (parAdresse false) : tuile déclarée par leur fichier (APP.ajout.fenetre), « Nommer et ranger » ouvert par APP.ajout.ranger ; libellé de retrait de la famille.
// Aide « ? » : rubriques « ajout » du guide (APP.guide.aide). APP.ajout {ouvrir, config, familles, fenetre, ranger}.
(function () {
  const el = APP.el;
  let root = null, body = null, aide = false, res = null, cherche = false, erreur = "";
  let familles = null; // GET /api/ajout : [{famille, nom, recherche, parAdresse, retrait?}] (Admin)
  const fenetres = {}; // étape zigbee : famille sans adresse -> {titre, sous, ouvrir} (APP.ajout.fenetre, fichier de la famille)
  const estAjoute = (eq) => !!(familles && eq && familles.some((f) => f.famille === eq.adapter));

  function lireFamilles(fn) {
    if (!APP.admin()) return;
    APP.api("GET", "/api/ajout", null, (err, d) => { if (!err && d && Array.isArray(d.familles)) { familles = d.familles; if (fn) fn(); } });
  }
  function rechercher() {
    if (cherche) return;
    cherche = true; erreur = ""; rendre();
    APP.api("POST", "/api/ajout/recherche", {}, (err, d) => {
      cherche = false;
      if (err) erreur = String(err); else res = (d && d.resultats) || [];
      rendre();
    });
  }
  function fermer() { if (!root) return; root.remove(); root = null; body = null; aide = false; erreur = ""; }
  function ouvrir() {
    if (!APP.admin()) return;
    if (root) return;
    ({ root, body } = APP.cadre({ id: "ajFenetre", ecran: { nom: "Appareils", vue: "appareils" }, titre: "Ajouter un appareil", panneau: "aj-panel", corps: "aj-body", fermer, aide: () => { aide = !aide; rendre(); } }));
    res = null;
    lireFamilles(rendre);
    rendre();
    rechercher();
  }
  const sec = (t) => el("div", "hb-sec", t);
  function ligneTrouve(d) {
    const r = el("div", "hb-trouve aj-trouve");
    const s = el("span", "aj-tx");
    s.appendChild(el("span", "aj-nom", d.nom || "Appareil"));
    s.appendChild(el("span", "aj-sous", [d.modele, d.adresse].filter(Boolean).join(" · ")));
    r.appendChild(s);
    if (d.connu) r.appendChild(el("span", "aj-deja", "Déjà ajouté"));
    else { const b = el("button", "b-main aj-ajouter", "Ajouter"); b.onclick = () => assistant({ adresse: d.adresse, auto: true }); r.appendChild(b); }
    return r;
  }
  function tuile(titre, sous, fn, cls) {
    const b = el("button", "aj-tuile" + (cls ? " " + cls : ""));
    b.appendChild(el("span", "aj-ttitre", titre));
    b.appendChild(el("span", "aj-tsous", sous));
    b.onclick = fn;
    return b;
  }
  function rendre() {
    if (!body) return;
    body.replaceChildren();
    if (aide) { APP.guide.aide(body, "ajout", () => { aide = false; rendre(); }); return; }
    const g = el("div", "aj-grille"), L = el("div", "aj-col"), R = el("div", "aj-col");
    L.appendChild(sec("Trouvés sur le réseau"));
    if (res && res.length) res.forEach((d) => L.appendChild(ligneTrouve(d)));
    if (cherche) L.appendChild(el("div", "hb-note", "Recherche sur le réseau…"));
    else if (res && !res.length) L.appendChild(el("div", "hb-note", "Rien de nouveau trouvé sur le réseau."));
    if (erreur) L.appendChild(APP.guide.echec(erreur, "hb-err", "ajout"));
    if (!cherche) { const b = el("button", "b-small aj-relancer", "Rechercher à nouveau"); b.onclick = rechercher; L.appendChild(b); }
    L.appendChild(el("div", "hb-note", "Seuls les appareils déjà sur le Wi-Fi de la maison peuvent apparaître ici."));
    R.appendChild(sec("Ajouter par type"));
    const t = el("div", "aj-tuiles");
    const parAdr = (familles || []).filter((f) => f.parAdresse !== false);
    if (parAdr.length) t.appendChild(tuile("Par adresse", parAdr.map((f) => f.nom).join(", ") + " : adresse IP", () => assistant({}), "aj-t-adresse"));
    (familles || []).forEach((f) => { const w = fenetres[f.famille]; if (f.parAdresse === false && w) t.appendChild(tuile(w.titre, w.sous, w.ouvrir, "aj-t-" + f.famille)); });
    if (APP.camerasOpen) t.appendChild(tuile("Caméra", "Recherche ONVIF", () => APP.depuis(ouvrir, () => APP.camerasOpen()), "aj-t-camera"));
    R.appendChild(t);
    g.appendChild(L); g.appendChild(R);
    body.appendChild(g);
  }

  // ---------- assistant (fenêtre) ----------
  let A = null; // {root, body, etape: adresse|mdp|ranger, adresse, id, mdp, occupe, erreur, ajoute, nom, usages}
  function fermerA() { if (!A) return; A.root.remove(); A = null; }
  function assistant(o) {
    fermerA();
    const f = APP.cadre({ id: "ajAssistant", titre: "Ajouter par adresse", panneau: "aj-apanel", corps: "aj-abody", fermer: () => { if (!A || !A.occupe) fermerA(); }, aide: aideA });
    A = { root: f.root, body: f.body, titre: f.titre, etape: "adresse", adresse: o.adresse || "", id: null, occupe: false, erreur: "", aide: false };
    if (o.ajoute) { // étape zigbee : appareil déjà ajouté par sa famille (appairage), directement à « Nommer et ranger »
      const d = o.ajoute;
      A.etape = "ranger"; A.ajoute = d; A.id = { nom: d.nom }; A.nom = d.nom || "";
      A.usages = {}; (d.sorties || []).forEach((s) => { A.usages[s.element] = s.usage || "appareil"; });
    }
    rendreA();
    if (o.auto && o.adresse) identifier();
  }
  function poster(url, corps, fn) {
    A.occupe = true; A.erreur = ""; rendreA();
    APP.api("POST", url, corps, (err, d) => { if (!A) return; A.occupe = false; if (err) { A.erreur = String(err); rendreA(); return; } fn(d); });
  }
  function identifier() {
    const adr = A.adresse.trim();
    if (!/^\d{1,3}(\.\d{1,3}){3}$/.test(adr)) { A.erreur = "Adresse IP attendue, par exemple 192.168.1.20."; rendreA(); return; }
    A.adresse = adr;
    poster("/api/ajout/identifier", { adresse: adr }, (d) => {
      A.id = d;
      if (d.connu) { A.erreur = "Cet appareil est déjà ajouté."; rendreA(); return; }
      if (d.motDePasse) { A.etape = "mdp"; rendreA(); return; }
      ajouter(null);
    });
  }
  // Aide « ? » de l'assistant (étape guide-clair) : rubrique de l'étape en cours ou de la marque reconnue ; adresse seule : aide courte « ajout »
  const RUBRIQUES = { ranger: "ajout-usage", confiance: "ajout-https", shelly: "ajout-shelly", wifi: "ajout-wifi", tuya: "ajout-tuya" };
  function aideA() {
    if (!A) return;
    const id = RUBRIQUES[A.etape] || RUBRIQUES[A.id && A.id.famille];
    if (id && !A.aide) { APP.guide.ouvrir(id); return; }
    A.aide = !A.aide; rendreA();
  }
  function ajouter(mdp, util) {
    poster("/api/ajout/ajouter", { famille: A.id.famille, adresse: A.adresse, ...(mdp ? { motDePasse: mdp } : {}), ...(typeof util === "string" ? { utilisateur: util } : {}) }, (d) => {
      A.ajoute = d; A.etape = "ranger";
      A.nom = d.nom || (A.id && A.id.nom) || "";
      A.usages = {}; (d.sorties || []).forEach((s) => { A.usages[s.element] = s.usage || "appareil"; });
      rafraichir();
      rendreA();
    });
  }
  function rafraichir() {
    if (APP.equipements && APP.equipements.charger) APP.equipements.charger(true);
    if (APP.refresh) APP.refresh();
    if (root && !cherche) rechercher();
  }
  const USAGES = [["eclairage", "Lampe"], ["prise", "Prise"], ["appareil", "Autre appareil"]];
  function choixUsage(val, fn) {
    const r = el("div", "aj-usages");
    USAGES.forEach(([k, lib]) => {
      const b = el("button", "aj-usage" + (val === k ? " sel" : ""), lib);
      b.setAttribute("aria-pressed", val === k ? "true" : "false");
      b.setAttribute("data-usage", k);
      b.onclick = () => fn(k);
      r.appendChild(b);
    });
    return r;
  }
  // Pièce (étape audit-suite) : « Autres » par défaut, ou la pièce déjà donnée à l'appareil ; liste lue une fois à l'ouverture de l'étape, champ rempli sur place (la saisie du nom n'est
  // pas interrompue). Un appareil sans élément rangeable (mesures seules d'un Shelly) : pas de champ
  function choixPiece() {
    const l = el("label", "hb-lab aj-piece", "Pièce"), s = el("select", "hb-in");
    const remplir = () => {
      const p = A && A.pieces; s.replaceChildren();
      [{ id: "", nom: "Autres (par défaut)" }].concat((p && p.liste) || []).forEach((x) => { const o = el("option", "", x.nom); o.value = x.id; s.appendChild(o); });
      s.value = (A && A.piece) || ""; s.disabled = !p || A.occupe; l.hidden = !!p && !p.ids.length;
    };
    s.onchange = () => { A.piece = s.value || null; };
    l.appendChild(s); remplir();
    if (!A.pieces && !A.lecture) {
      const moi = A, id = A.ajoute.equipement; A.lecture = true;
      APP.api("GET", "/api/equipements?frais=1", null, (e1, eq) => APP.api("GET", "/api/pieces", null, (e2, d) => {
        if (A !== moi) return;
        const e = ((!e1 && eq && eq.equipements) || []).find((x) => x.id === id), els = (e && e.elements) || (A.ajoute.sorties || []).map((x) => x.element);
        const ind = ((!e2 && d && d.independants) || []).filter((x) => els.indexOf(x.id) >= 0);
        A.pieces = { liste: piecesDe(d), ids: ind.map((x) => x.id) };
        A.piece = A.pieceInitiale = (ind[0] && ind[0].piece && ind[0].piece.id) || null;
        if (A.remplir) A.remplir();
      }));
    }
    A.remplir = remplir;
    return l;
  }
  function piecesDe(d) {
    const c = d && d.cibles && d.cibles[0];
    return ((c && !c.panne && c.pieces) || []).concat((d && d.locales) || []).map((p) => ({ id: p.id, nom: p.nom })).sort((a, b) => a.nom.localeCompare(b.nom, "fr"));
  }
  // Rangement (contrat « Pièces ») : /modifier attend la liste entière des indépendants de la pièce, relue juste avant ; « Autres » : retiré de sa pièce d'origine
  function rangerPiece(fn) {
    const ids = A.pieces.ids, cible = A.piece || A.pieceInitiale, entre = !!A.piece;
    APP.api("GET", "/api/pieces", null, (err, d) => {
      if (err) { fn(err); return; }
      const c = d.cibles && d.cibles[0], p = piecesDe(d).find((x) => x.id === cible);
      if (!p) { fn("Pièce introuvable : la liste a changé."); return; }
      const la = d.independants.filter((x) => x.piece && x.piece.id === cible && ids.indexOf(x.id) < 0).map((x) => x.id);
      APP.api("POST", "/api/pieces/" + encodeURIComponent(cible) + "/modifier", { adapter: c ? c.adapter : undefined, nom: p.nom, locaux: entre ? la.concat(ids) : la }, fn);
    });
  }
  function terminer() {
    const d = A.ajoute, nom = A.nom.trim();
    const suite = [];
    if (nom && nom !== A.nomInitial) suite.push((fn) => APP.api("POST", "/api/equipements/" + encodeURIComponent(d.equipement) + "/nom", { nom }, fn));
    (d.sorties || []).forEach((s) => { if (A.usages[s.element] !== (s.usage || "appareil")) suite.push((fn) => APP.api("POST", "/api/ajout/usage", { equipement: d.equipement, element: s.element, usage: A.usages[s.element] }, fn)); });
    const range = A.pieces && A.pieces.ids.length && A.piece !== A.pieceInitiale, ou = range && A.piece ? (A.pieces.liste.find((x) => x.id === A.piece) || {}).nom : "";
    if (range) suite.push(rangerPiece);
    A.occupe = true; A.erreur = ""; rendreA();
    const pas = (i) => {
      if (!A) return;
      if (i >= suite.length) { A.occupe = false; fermerA(); rafraichir(); APP.banner(ou ? "Appareil ajouté et rangé dans « " + ou + " »." : "Appareil ajouté.", "ok"); return; }
      suite[i]((err) => { if (!A) return; if (err) { A.occupe = false; A.erreur = String(err); rendreA(); return; } pas(i + 1); });
    };
    pas(0);
  }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; if (A.occupe) { b.disabled = true; if (/b-main/.test(cls)) b.setAttribute("aria-busy", "true"); } return b; }
  function champ(lib, type, val, fn, o) {
    const l = el("label", "hb-lab", lib), i = el("input", "hb-in");
    i.type = type; i.value = val; i.autocomplete = "off"; if (o && o.mode) i.inputMode = o.mode; if (o && o.ph) i.placeholder = o.ph;
    i.oninput = () => fn(i.value);
    i.onkeydown = (e) => { if (e.key === "Enter" && o && o.entree) { e.preventDefault(); o.entree(); } };
    l.appendChild(i);
    return { l, i };
  }
  function rendreA() {
    if (!A) return;
    const b = A.body;
    b.replaceChildren();
    if (A.aide) { APP.guide.aide(b, "ajout", () => { A.aide = false; rendreA(); }); return; }
    A.titre.textContent = A.etape === "ranger" ? "Nommer et ranger" : "Ajouter par adresse";
    if (A.etape === "adresse") {
      b.appendChild(el("div", "hb-note", "L'appareil doit déjà être sur le Wi-Fi de la maison. Son adresse IP se lit dans l'application du fabricant ou dans votre box."));
      const c = champ("Adresse IP de l'appareil", "text", A.adresse, (v) => { A.adresse = v; }, { mode: "decimal", ph: "192.168.1.20", entree: identifier });
      b.appendChild(c.l);
      if (A.erreur) b.appendChild(APP.guide.echec(A.erreur, "hb-err", "ajout"));
      if (/chaîne de confiance Shelly/.test(A.erreur) && !A.occupe) b.appendChild(bouton("b-small aj-confiance", "Ajouter la chaîne de confiance Shelly", () => { A.etape = "confiance"; A.erreur = ""; rendreA(); }));
      b.appendChild(bouton("b-main hb-large aj-suivant", A.occupe ? "Recherche…" : "Continuer", identifier));
      if (!A.occupe) setTimeout(() => { if (c.i.isConnected && !A.adresse) c.i.focus(); }, 0);
    } else if (A.etape === "confiance") { // étape shelly-https : certificats publics des autorités Shelly (GET /api/shelly/confiance, POST {pem}), puis l'adresse est reprise
      b.appendChild(el("div", "hb-note", "Ce Shelly impose HTTPS avec un certificat de l'autorité Shelly. Collez sa chaîne de confiance (blocs BEGIN CERTIFICATE fournis par Shelly) : elle sert à vérifier chaque Shelly en HTTPS. Jamais une clé privée."));
      const l = el("label", "hb-lab", "Chaîne de confiance Shelly"), t = el("textarea", "hb-in aj-pem");
      t.rows = 5; t.spellcheck = false; t.autocomplete = "off"; t.value = A.pem || ""; t.oninput = () => { A.pem = t.value; };
      l.appendChild(t); b.appendChild(l);
      if (A.erreur) b.appendChild(APP.guide.echec(A.erreur, "hb-err", "ajout"));
      b.appendChild(bouton("b-main hb-large aj-suivant", A.occupe ? "Enregistrement…" : "Enregistrer et continuer", () => {
        if (!(A.pem || "").trim()) { A.erreur = "Collez la chaîne de confiance."; rendreA(); return; }
        poster("/api/shelly/confiance", { pem: A.pem }, () => { A.pem = ""; A.etape = "adresse"; identifier(); });
      }));
      b.appendChild(APP.retour(() => { A.etape = "adresse"; A.erreur = ""; rendreA(); }, A.occupe));
    } else if (A.etape === "mdp") {
      b.appendChild(el("div", "hb-etape", (A.id.saisie && A.id.saisie.intro) || (A.id.nom || "Appareil") + " est protégé par un mot de passe."));
      let mdp = "";
      const sai = A.id.saisie || {}; // étape tuya : libellés de la famille (identifiant et clé locale)
      const avecUtil = typeof A.id.utilisateur === "string";
      if (avecUtil && A.util === undefined) A.util = A.id.utilisateur;
      const envoyer = () => { if (mdp && (!avecUtil || A.util.trim())) { const m = mdp; mdp = ""; ajouter(m, avecUtil ? A.util.trim() : undefined); } };
      if (avecUtil) { const u = champ(sai.utilisateur || "Nom d'utilisateur", "text", A.util, (v) => { A.util = v; }, { entree: envoyer }); u.i.maxLength = 64; u.i.classList.add("aj-util"); b.appendChild(u.l); }
      const c = champ(sai.motDePasse || "Mot de passe de l'appareil", "password", "", (v) => { mdp = v; }, { entree: envoyer });
      b.appendChild(c.l);
      b.appendChild(el("div", "hb-note", A.id.mdpGarde ? APP.lieu("Envoyé une fois ; gardé sur cet appareil dans un fichier protégé (l'appareil le demande à chaque commande), jamais renvoyé.") : "Envoyé une fois au serveur ; seul un code dérivé est gardé, jamais le mot de passe."));
      if (A.erreur) b.appendChild(APP.guide.echec(A.erreur, "hb-err", "ajout"));
      b.appendChild(bouton("b-main hb-large aj-suivant", A.occupe ? "Ajout…" : "Ajouter", envoyer));
      b.appendChild(APP.retour(() => { A.etape = "adresse"; A.erreur = ""; rendreA(); }, A.occupe));
      setTimeout(() => { if (c.i.isConnected && !(avecUtil && !A.util)) c.i.focus(); }, 0);
    } else {
      const d = A.ajoute, n = (d.sorties || []).length;
      b.appendChild(el("div", "hb-ok", (A.ajoute.nom || A.id.nom || "Appareil") + " ajouté" + (n ? " : " + n + (n > 1 ? " sorties ON / OFF." : " sortie ON / OFF.") : " (mesures seulement).")));
      if (A.nomInitial === undefined) A.nomInitial = A.nom;
      const c = champ("Nom", "text", A.nom, (v) => { A.nom = v; }, {});
      c.i.maxLength = 60;
      const np = el("div", "aj-nomp"); np.appendChild(c.l); np.appendChild(choixPiece()); b.appendChild(np); // côte à côte en paysage : tout tient à 1024x600
      (d.sorties || []).forEach((s) => {
        b.appendChild(el("div", "hb-lab", n > 1 ? "Usage : " + (s.nom || s.element) : "Usage"));
        b.appendChild(choixUsage(A.usages[s.element], (k) => { A.usages[s.element] = k; rendreA(); }));
      });
      if (n) b.appendChild(el("div", "hb-note", "Lampe et Prise vont dans Tout OFF et les pièces ; Autre appareil n'est jamais coupé par Tout OFF."));
      if (A.erreur) b.appendChild(APP.guide.echec(A.erreur, "hb-err", "ajout"));
      b.appendChild(bouton("b-main hb-large aj-terminer", A.occupe ? "Enregistrement…" : "Terminer", terminer));
    }
  }

  // ---------- configuration d'un appareil ajouté (vue Appareils) ----------
  let armeRetrait = null, armeT = 0;
  function config(eq) {
    if (!APP.admin() || !estAjoute(eq)) return null;
    const c = APP.cartes && APP.cartes.carte ? APP.cartes.carte("Appareil ajouté", "aj-config") : el("div", "aj-config");
    const sorties = (eq.capacites || []).filter((k) => k.cap === "onoff" && k.role).sort((x, y) => String(x.element).localeCompare(String(y.element)));
    sorties.forEach((k) => {
      c.appendChild(el("div", "hb-lab", sorties.length > 1 ? "Usage : " + (k.libelle || k.element) : "Usage"));
      c.appendChild(choixUsage(k.role, (u) => {
        if (u === k.role) return;
        APP.api("POST", "/api/ajout/usage", { equipement: eq.id, element: k.element, usage: u }, (err) => {
          if (err) APP.banner(String(err), "err"); else { APP.banner("Usage enregistré.", "ok"); rafraichir(); }
        });
      }));
    });
    const fam = familles.find((f) => f.famille === eq.adapter), lib = (fam && fam.retrait) || "Retirer de Domowa", confirmer = "Confirmer : " + lib.charAt(0).toLowerCase() + lib.slice(1);
    const r = el("button", "b-small aj-retirer" + (armeRetrait === eq.id ? " arme" : ""), armeRetrait === eq.id ? confirmer : lib);
    r.onclick = () => {
      if (armeRetrait !== eq.id) { armeRetrait = eq.id; clearTimeout(armeT); armeT = setTimeout(() => { armeRetrait = null; if (APP.equipements && APP.equipements.charger) APP.equipements.charger(); }, 8000); r.textContent = confirmer; r.classList.add("arme"); return; }
      armeRetrait = null; clearTimeout(armeT); r.disabled = true;
      APP.api("POST", "/api/ajout/retirer", { equipement: eq.id, confirm: true }, (err) => {
        if (err) { r.disabled = false; APP.banner(String(err), "err"); return; }
        APP.banner(fam && fam.retrait ? "Appareil retiré." : "Appareil retiré de Domowa.", "ok"); rafraichir();
      });
    };
    c.appendChild(r);
    return c;
  }
  // APP.ajout.fenetre(famille, {titre, sous, ouvrir}) : tuile d'une famille sans adresse ; APP.ajout.ranger({equipement, nom, sorties}) : « Nommer et ranger » d'un appareil déjà ajouté
  APP.ajout = { ouvrir, config, familles: () => familles, fenetre: (f, w) => { fenetres[f] = w; rendre(); }, ranger: (d) => assistant({ ajoute: d }) };
  if (APP.surRole) APP.surRole(() => lireFamilles()); // rôle connu (ou changé) : familles relues pour la configuration
  setTimeout(() => lireFamilles(() => { if (APP.equipements && APP.equipements.charger) APP.equipements.charger(); }), 1500);
})();
// FIN
