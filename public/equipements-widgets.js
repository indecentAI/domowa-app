// @zone equipements-vue | Widgets des cartes (APP.cartes) : écriture d'une capacité (ecrire : une à la fois par équipement, auditeurs surEquipement), boutons, pistes, curseurs, deux appuis, options communes, réglage par défaut d'une capacité sans widget propre
(function () {
  const el = APP.el;
  const { de, caps, num, nb, texte, unite, deux } = APP.cartes;

  // ---------- écriture (étape ecriture-generique : POST /api/equipements/:id/capacite) ----------
  // Une commande à la fois par équipement (la suivante attend la réponse) ; réponse : équipement relu 1 s après, transmis aux auditeurs (vue Équipements, fenêtre « Hubs »). Jamais renvoyée.
  // Affichage immédiat (equipements-prevision.js) : auditeurs appelés dès l'envoi avec l'équipement prévu, puis avec l'état relu ; f(équipement | null (échec : relire), id, genre) :
  // genre « prevu » (avant la réponse), « relu » (relecture que personne n'a demandée : ne coupe ni geste ni saisie), absent (réponse)
  const auditeurs = [], occupes = {}, suivantes = {};
  const peut = (c) => !!(c && c.ecriture === true && c.disponible !== false);
  // Commande exposée par le hub (déclarée écrivable) : seule condition pour la construire (demande du 21/11 : une commande que le hub ne permet pas n'est pas affichée du tout ;
  // exposée mais appareil injoignable : construite, inactive)
  const expose = (c) => !!(c && c.ecriture === true);
  const diffuser = (e, id, genre) => auditeurs.forEach((f) => { try { f(e, id, genre); } catch (er) { /* auditeur isolé */ } });
  // V2.6 étape scenes-reglages (demande du 19/12 : « les mêmes panneaux de contrôle ») : équipement de brouillon d'une scène (eq.brouillon, éditeur de scène) : la valeur
  // va dans la scène, rien n'est envoyé à l'appareil
  function ecrire(eq, c, valeur, o) {
    o = o || {};
    if (!peut(c)) return false;
    if (eq && typeof eq.brouillon === "function") return eq.brouillon(c, valeur, o) !== false;
    // Commande en cours pour cet équipement (étape affichage-immediat : l'écran a déjà changé, l'utilisateur peut appuyer de nouveau) : la suivante est montrée puis envoyée dès la
    // réponse ; par capacité, seule la dernière est gardée
    const prevue = APP.prevues.commencer(eq, c, valeur, !!occupes[eq.id]), y = { eq, c, valeur, o, x: prevue && prevue.x };
    if (occupes[eq.id]) {
      const f = suivantes[eq.id] || [], i = f.findIndex((z) => z.c.element === c.element && z.c.cap === c.cap);
      if (i >= 0) { const z = f.splice(i, 1)[0]; if (z.o.echec) z.o.echec("Commande remplacée."); }
      suivantes[eq.id] = f.concat(y);
    } else envoyer(y);
    if (prevue) diffuser(prevue.eq, eq.id, "prevu");
    return true;
  }
  function envoyer(y) {
    const { eq, c, valeur, o, x } = y;
    occupes[eq.id] = true;
    APP.prevues.partir(x, eq.id);
    const corps = { element: c.element, cap: c.cap };
    if (valeur !== undefined && valeur !== null) corps.valeur = valeur;
    if (o.confirm) corps.confirm = true;
    // V2.2 ha-ouvrants : paramètres de la commande (code d'alarme ou de serrure, ton, volume, durée) ; jamais gardés après l'envoi
    if (o.options) corps.options = o.options;
    APP.api("POST", "/api/equipements/" + encodeURIComponent(eq.id) + "/capacite", corps, (err, d) => {
      delete occupes[eq.id];
      if (err) {
        APP.banner(err, "warn"); if (o.echec) o.echec(err);
        const avant = APP.prevues.echouer(x, eq.id);
        if (avant) diffuser(avant, eq.id, "prevu"); // état d'origine tout de suite, puis relecture
        diffuser(null, eq.id);
      } else {
        if (o.ok) APP.banner(o.ok, "ok");
        const lu = APP.prevues.repondre(x, eq.id, d && d.equipement, (e, id) => diffuser(e, id, "relu"));
        if (o.apres) o.apres(d && d.equipement);
        diffuser(lu ? APP.prevues.adopter(d.equipement) : lu, eq.id); // apres peut avoir envoyé la commande suivante (climat) : son état prévu est gardé
      }
      const f = suivantes[eq.id];
      if (f && !occupes[eq.id]) { const z = f.shift(); if (!f.length) delete suivantes[eq.id]; envoyer(z); }
    });
  }
  const surEquipement = (f) => { if (typeof f === "function") auditeurs.push(f); };
  // ---------- widgets (style des menus du panneau des lumières ; choix actif : fond gris clair seul) ----------
  // Commande exposée mais indisponible (appareil injoignable) : construite, inactive
  function inactif(b) { b.classList.add("eq-inactif"); b.setAttribute("aria-disabled", "true"); b.title = "Commande indisponible."; b.onclick = null; return b; }
  // Bouton relié à une capacité : actif seulement si elle est écrivable et disponible
  function lier(b, c, fn) { if (!peut(c)) return inactif(b); b.onclick = (e) => { if (e) e.stopPropagation(); fn(); }; return b; }
  // Deux appuis (remise à zéro, installation du hub) : le premier arme 5 s (texte changé), le second envoie
  const armes = {};
  function deuxAppuis(b, cle, arme, fn) {
    const lib = b.innerHTML, nom = b.getAttribute("aria-label"); // bouton à icône (▶ d'une tuile) : dessin et nom rendus ensuite
    const armer = () => { b.textContent = arme; b.classList.add("arme"); if (nom) b.setAttribute("aria-label", nom + ", " + arme); };
    const rendre = () => { b.innerHTML = lib; b.classList.remove("arme"); if (nom) b.setAttribute("aria-label", nom); };
    if (armes[cle] > Date.now()) armer();
    b.onclick = (e) => {
      if (e) e.stopPropagation();
      if (armes[cle] > Date.now()) { delete armes[cle]; rendre(); fn(); return; }
      armes[cle] = Date.now() + 5000; armer();
      setTimeout(() => { if (!(armes[cle] > Date.now())) rendre(); }, 5100);
    };
    return b;
  }
  function carte(titre, cls) { const c = el("div", "eq-carte" + (cls ? " " + cls : "")); if (titre) c.appendChild(el("div", "eq-lbl", titre)); return c; }
  function ligne(lib, val, cls) { const l = el("div", "eq-ligne" + (cls ? " " + cls : "")); l.appendChild(el("span", "eq-l", lib)); l.appendChild(el("b", "", val)); return l; }
  function grand(txt, cls, petit) { const g = el("div", "eq-grand" + (cls ? " " + cls : ""), txt); if (petit) g.appendChild(el("small", "", " " + petit)); return g; }
  // Piste de choix (une seule valeur active) : [code, libellé] ; choisir(code) : envoi (sans fonction : inactive)
  function piste(choix, actif, lib, choisir) {
    const p = el("div", "eq-piste"); p.setAttribute("role", "group"); if (lib) p.setAttribute("aria-label", lib);
    choix.forEach((x) => {
      const b = el("button", "eq-choix" + (x[0] === actif ? " sel" : ""), x[1]); b.setAttribute("aria-pressed", x[0] === actif ? "true" : "false");
      if (choisir) b.onclick = (e) => { if (e) e.stopPropagation(); if (x[0] !== actif) choisir(x[0]); }; else inactif(b);
      p.appendChild(b);
    });
    return p;
  }
  // Piste d'une capacité de type choix
  const pisteCap = (eq, c, choix, lib) => piste(choix, c.valeur, lib, peut(c) ? (k) => ecrire(eq, c, k) : null);
  // ON / OFF d'un appareil : piste q-segs existante (ON vert, OFF gris) ; changer(v) : envoi (sans fonction : inactive)
  function onoff(v, lib, changer) {
    const s = el("div", "q-segs eq-segs"); if (lib) s.setAttribute("aria-label", lib);
    [[true, "ON", " sel on"], [false, "OFF", " sel off"]].forEach((x) => {
      const b = el("button", "q-seg" + (v === x[0] ? x[2] : ""), x[1]);
      if (changer) b.onclick = (e) => { if (e) e.stopPropagation(); if (v !== x[0]) changer(x[0]); }; else inactif(b);
      s.appendChild(b);
    });
    return s;
  }
  const onoffCap = (eq, c, lib) => onoff(c.valeur, lib, peut(c) ? (v) => ecrire(eq, c, v) : null);
  // Étape widgets-reglages (demande du 17/12 : « Le texte ON/OFF devant les boutons ON/OFF est inutile : règle valable pour tous les titres répétés dans les boutons ») :
  // libellé dont chaque mot est déjà le texte d'un bouton de la commande (ON / OFF devant ON et OFF) : pas affiché, gardé en aria-label de la commande
  const motsDe = (t) => String(t || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[\s\/·,:]+/).filter(Boolean);
  function repete(lib, w) {
    const m = motsDe(lib), b = [...w.querySelectorAll("button")].map((x) => motsDe(x.textContent).join(" "));
    return m.length > 0 && m.every((x) => b.indexOf(x) >= 0);
  }
  function rangee(lib, w) {
    const r = el("div", "eq-rangee");
    if (repete(lib, w)) { r.classList.add("eq-seul"); if (!w.getAttribute("aria-label")) w.setAttribute("aria-label", lib); } else r.appendChild(el("span", "eq-l", lib));
    r.appendChild(w); return r;
  }
  // Bouton d'action pleine largeur (forme de « Luminosité inchangée »)
  function action(lib, cls) { return el("button", "eq-action" + (cls ? " " + cls : ""), lib); }
  function rond(html, lib, cls) { const b = el("button", "eq-rond" + (cls ? " " + cls : ""), ""); b.innerHTML = html; b.setAttribute("aria-label", lib); return b; }
  // − valeur + (réglage pas à pas) ; moins / plus : fonctions d'envoi (absentes : inactifs)
  function pas(val, lib, moins, plus) {
    const r = el("div", "eq-pas"), a = rond("−", lib + " : moins"), b = rond("+", lib + " : plus");
    if (moins) a.onclick = (e) => { if (e) e.stopPropagation(); moins(); }; else inactif(a);
    if (plus) b.onclick = (e) => { if (e) e.stopPropagation(); plus(); }; else inactif(b);
    r.appendChild(a); r.appendChild(el("b", "", val)); r.appendChild(b); return r;
  }
  // Curseur : changer(v) au lâcher (sans fonction : désactivé)
  function curseur(min, max, v, lib, cls, changer) {
    const s = document.createElement("input"); s.type = "range"; s.min = min; s.max = max; s.value = v === null ? min : v;
    s.className = "eq-rng" + (cls ? " " + cls : ""); s.setAttribute("aria-label", lib);
    if (changer) { s.onchange = () => changer(+s.value); s.onclick = (e) => e.stopPropagation(); } else s.disabled = true;
    return s;
  }
  function pastille(p, q) { const s = el("i", "eq-qa eq-qa-" + q); s.setAttribute("aria-hidden", "true"); p.appendChild(s); return s; }
  function barre(v, cls) { const b = el("div", "eq-pbar" + (cls ? " " + cls : "")), r = el("i", ""); r.style.width = Math.max(0, Math.min(100, v || 0)) + "%"; b.appendChild(r); return b; }
  // Identifier (cartes, section 5) : « Identifier (clignote 30 s) » ; pendant le clignotement « ■ Arrêter · 24 s » (choix actif), compte à rebours local
  const clignote = {};
  function identifier(eq) {
    const i = de(eq, "identifier"), st = caps(eq).filter((x) => x.cap === "identifier_arret" && i && x.element === i.element)[0];
    if (!expose(i)) return null;
    // Sans arrêt déclaré (Home Assistant : bouton identify, un appui) : bouton simple, sans compte à rebours
    if (!st) { const s = action("Identifier"); return lier(s, i, () => ecrire(eq, i, undefined, { ok: "Identification demandée." })); }
    const k = eq.id + "|" + i.element, b = action("");
    const peindre = () => {
      const r = Math.ceil(((clignote[k] || 0) - Date.now()) / 1000);
      if (r > 0) { b.textContent = "■ Arrêter · " + r + " s"; b.classList.add("sel"); } else { delete clignote[k]; b.textContent = "Identifier (clignote 30 s)"; b.classList.remove("sel"); }
      return r > 0;
    };
    peindre();
    const t = setInterval(() => { if (!document.body.contains(b)) { clearInterval(t); return; } peindre(); }, 1000);
    if (!peut(i)) return inactif(b);
    b.onclick = (e) => {
      if (e) e.stopPropagation();
      if (clignote[k] > Date.now()) { const fin = clignote[k]; if (st && ecrire(eq, st, undefined, { echec: () => { clignote[k] = fin; peindre(); } })) { delete clignote[k]; peindre(); } return; }
      if (ecrire(eq, i, undefined, { echec: () => { delete clignote[k]; peindre(); } })) { clignote[k] = Date.now() + 30000; peindre(); }
    };
    return b;
  }
  // Options communes (cartes, sections 5 à 9) : au retour du courant, verrou enfant, voyant, identifier
  const DEMARRAGE = [["startOn", "ON"], ["startPrevious", "Précédent"], ["startToggle", "Inverser"]];
  function options(eq) {
    const c = carte("Options"), d = de(eq, "demarrage"), v = de(eq, "verrou_enfant"), y = de(eq, "voyant"), i = identifier(eq);
    if (expose(d)) {
      c.appendChild(el("div", "eq-l", "Au retour du courant"));
      c.appendChild(pisteCap(eq, d, DEMARRAGE.filter((x) => (d.options || []).some((o) => o.code === x[0])), "Au retour du courant"));
      c.appendChild(el("div", "eq-note", "Inverser : l'interrupteur mural coupé puis remis passe la lampe ON ou OFF sans la sortir du réseau."));
    }
    if (expose(v)) c.appendChild(rangee("Verrou enfant", onoffCap(eq, v, "Verrou enfant")));
    if (expose(y)) c.appendChild(rangee("Voyant", onoffCap(eq, y, "Voyant")));
    if (i) c.appendChild(i);
    return c.childNodes.length > 1 ? c : null;
  }
  // Ligne d'informations : la batterie seulement (cartes, section 2 ; absente sur secteur)
  function infos(eq) {
    const b = num(de(eq, "batterie"));
    if (b === null) return null;
    const l = el("div", "eq-tech" + (b < 20 ? " faible" : ""));
    l.appendChild(el("span", "", b < 20 ? "Batterie faible : " + nb(b, 0) + " %" : "Batterie " + nb(b, 0) + " %"));
    return l;
  }
  // ---------- repli par type (V2.2 ha-ecriture ; conception §5) : commande d'une capacité sans widget propre, d'après son type ----------
  // Construit seulement si la capacité est exposée en écriture (sinon : sa valeur en texte). Booléen : ON / OFF ; choix : piste (3 au plus) ou pastilles ; nombre : − valeur + locaux
  // puis « Appliquer » (un seul envoi) ; texte, date, heure : champ puis « Envoyer » ; aucune valeur : bouton (sensible : deux appuis, confirm). Autres types : valeur en texte.
  // Brouillons (valeur choisie non envoyée) gardés par capacité jusqu'à l'envoi ou au rechargement de la page.
  const brouillons = {};
  const TYPES_REGLAGE = ["booleen", "choix", "nombre", "texte", "aucune"];
  const regle = (c) => !!(c && expose(c) && TYPES_REGLAGE.indexOf(c.type) >= 0);
  function bloc(lib) { const r = el("div", "eq-reglage"); r.appendChild(el("span", "eq-l", lib)); return r; }
  function reglage(eq, c) {
    const lib = c.libelle || c.cap;
    if (!regle(c)) return ligne(lib, texte(c));
    const k = eq.id + "|" + c.element + "|" + c.cap;
    if (c.type === "booleen") return rangee(lib, onoffCap(eq, c, lib));
    if (c.type === "choix") {
      const o = (c.options || []).map((x) => [x.code, x.libelle]), r = bloc(lib);
      if (o.length <= 3) { r.appendChild(pisteCap(eq, c, o, lib)); return r; }
      const g = el("div", "eq-pres"); g.setAttribute("role", "group"); g.setAttribute("aria-label", lib);
      o.forEach((x) => {
        const b = el("button", "eq-pre" + (x[0] === c.valeur ? " sel" : ""), x[1]); b.setAttribute("aria-pressed", x[0] === c.valeur ? "true" : "false");
        if (peut(c)) b.onclick = (e) => { if (e) e.stopPropagation(); if (x[0] !== c.valeur) ecrire(eq, c, x[0]); }; else inactif(b);
        g.appendChild(b);
      });
      r.appendChild(g); return r;
    }
    if (c.type === "nombre") return reglageNombre(eq, c, lib, k);
    if (c.type === "texte") return reglageTexte(eq, c, lib, k);
    const b = action(lib);
    if (!peut(c)) return inactif(b);
    if (c.sensible) return deuxAppuis(b, k, "Confirmer : " + lib, () => ecrire(eq, c, undefined, { confirm: true, ok: "Commande envoyée." }));
    return lier(b, c, () => ecrire(eq, c, undefined, { ok: "Commande envoyée." }));
  }
  function reglageNombre(eq, c, lib, k) {
    const p = typeof c.pas === "number" && c.pas > 0 ? c.pas : 1, mi = typeof c.min === "number" ? c.min : null, ma = typeof c.max === "number" ? c.max : null;
    const dec = Math.min(4, (String(p).split(".")[1] || "").length);
    const v0 = typeof c.valeur === "number" ? c.valeur : (mi !== null ? mi : 0);
    let v = typeof brouillons[k] === "number" ? brouillons[k] : v0;
    const r = bloc(lib), l = el("div", "eq-rangee"), val = el("b", "", ""), moins = rond("−", lib + " : moins"), plus = rond("+", lib + " : plus"), env = action("Appliquer");
    const pasD = el("div", "eq-pas"); pasD.appendChild(moins); pasD.appendChild(val); pasD.appendChild(plus);
    const envoyer = () => { if (v === v0) return; delete brouillons[k]; ecrire(eq, c, v, c.sensible ? { confirm: true } : undefined); };
    l.appendChild(pasD); l.appendChild(env); r.appendChild(l);
    // valeur sur la grille du pas (comptée depuis le minimum, comme le serveur), bornée
    const grille = (x) => { const b = mi !== null ? mi : 0; let y = +(b + Math.round((x - b) / p) * p).toFixed(dec); if (mi !== null) y = Math.max(mi, y); if (ma !== null) y = Math.min(ma, y); return y; };
    const peindre = () => {
      val.textContent = nb(v, dec) + unite(c.unite);
      moins.disabled = mi !== null && v <= mi; plus.disabled = ma !== null && v >= ma; env.disabled = v === v0;
    };
    if (!peut(c)) { inactif(moins); inactif(plus); inactif(env); peindre(); return r; }
    const changer = (d) => (e) => { if (e) e.stopPropagation(); v = grille(v + d); brouillons[k] = v; peindre(); };
    moins.onclick = changer(-p); plus.onclick = changer(p);
    // V2.2 ha-ouvrants : commande sensible (position d'une vanne, d'une porte de garage) : deux appuis, confirm
    if (c.sensible) deuxAppuis(env, k, "Confirmer ?", envoyer); else env.onclick = (e) => { if (e) e.stopPropagation(); envoyer(); };
    peindre(); return r;
  }
  // Texte et date / heure (widget date) : champ du navigateur (date, time, datetime-local), envoyé tel quel (le serveur vérifie le format)
  function valeurChamp(c) {
    const v = typeof c.valeur === "string" ? c.valeur : "";
    if (c.format === "time") return v.slice(0, 5);
    if (c.format === "datetime") { const d = new Date(v); return isNaN(d.getTime()) ? "" : d.getFullYear() + "-" + deux(d.getMonth() + 1) + "-" + deux(d.getDate()) + "T" + deux(d.getHours()) + ":" + deux(d.getMinutes()); }
    return v;
  }
  function reglageTexte(eq, c, lib, k) {
    const r = bloc(lib), l = el("div", "eq-rangee"), i = el("input", "eq-saisie"), env = action("Envoyer");
    i.type = c.format === "date" ? "date" : c.format === "time" ? "time" : c.format === "datetime" ? "datetime-local" : "text";
    i.setAttribute("aria-label", lib);
    if (typeof c.longueur_max === "number" && c.longueur_max > 0) i.maxLength = c.longueur_max;
    const v0 = valeurChamp(c);
    i.value = typeof brouillons[k] === "string" ? brouillons[k] : v0;
    const peindre = () => { env.disabled = i.value === v0 || (c.format && !i.value); };
    l.appendChild(i); l.appendChild(env); r.appendChild(l);
    if (!peut(c)) { i.disabled = true; inactif(env); return r; }
    i.oninput = () => { brouillons[k] = i.value; peindre(); };
    i.onclick = (e) => { if (e) e.stopPropagation(); };
    env.onclick = (e) => { if (e) e.stopPropagation(); if (env.disabled) return; const s = i.value; delete brouillons[k]; ecrire(eq, c, s); };
    peindre(); return r;
  }

  Object.assign(APP.cartes, {
    ecrire, surEquipement, peut, expose, lier, deuxAppuis, inactif, carte, ligne, grand, piste, onoff, onoffCap, pisteCap, action, pastille, barre, options, infos,
    reglage, regle, valeurChamp,
    // employés par les autres fichiers de cartes
    rond, curseur, identifier, rangee, pas, occupes, bloc, brouillons, diffuser,
  });
})();
// FIN
