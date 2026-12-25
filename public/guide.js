// @zone guide | Guide de l'application (étape guide-socle ; règle « Guide » de .claude/rules/guide.md) : textes de guide-textes.js, chargés au premier usage (APP.guide.charger) ;
// écran « Guide » de Plus › Réglages (APP.guide.ecran, cadre APP.cadre en écran, parent Réglages) ; fenêtre du guide au-dessus de l'écran ou de la fenêtre en cours
// (APP.guide.ouvrir(id?) : « En savoir plus » d'une aide, « Que faire ? » d'une erreur ; Retour d'Android et Échap le ferment) ;
// aide « ? » courte commune des écrans (APP.guide.aide(body, fenetre, retour) : textes courts des rubriques essentielles, titres des autres, « Ouvrir le guide ») ;
// bouton « ? » d'un écran à un seul sujet (APP.guide.point(id, cls) : ouvre la rubrique précise au-dessus de l'écran, rien n'y est perdu) ;
// recherche hors ligne (APP.guide.moteur : normaliser, indexer, chercher : score par champ pondéré (titre 6, mots clés 4, court 2, texte 1), occurrences saturées, rareté du mot, début de mot, synonymes ; résultats
// classés, score non affiché). Rien n'est lu au chargement du fichier (essais unitaires dans node:vm). APP.guide {charger, ecran, ouvrir, point, poser, aide, echec, rubriqueDe, copier, commande ({t, c} -> bloc de commande à copier, champ commandes d'une rubrique), ids, rubrique, variable, moteur} ; echec(texte, cls, fenetre, regles?) : message d'échec et « Que faire ? » (étape guide-depannage).
(function () {
  "use strict";
  const el = APP.el;

  // --- Moteur de recherche (fonctions pures) ---
  const VIDES = new Set(("le la les un une des de du et ou au aux en dans sur pour par avec sans ce cet cette ces qui que quoi est sont se sa son ses " +
    "vos votre mon ma mes il elle ils elles ne pas je tu nous vous comment quand pourquoi ca faut quel quelle quels quelles y").split(" "));
  const sansAccent = (s) => String(s == null ? "" : s).toLowerCase().replace(/œ/g, "oe").replace(/æ/g, "ae").normalize("NFD").replace(/[̀-ͯ]/g, "");
  const racine = (m) => (m.length > 3 && /[sx]$/.test(m) && !/ss$/.test(m) ? m.slice(0, -1) : m); // pluriels simples
  function normaliser(s) {
    return sansAccent(s).split(/[^a-z0-9]+/).filter((m) => m && !VIDES.has(m) && (m.length > 1 || /\d/.test(m))).map(racine);
  }
  const POIDS = { titre: 6, mots: 4, court: 2, texte: 1 }; // titre devant les mots clés : à égalité, la rubrique qui porte le mot dans son titre l'emporte
  const corps = (r) => (r.etapes || []).concat(r.savoir || []).join(" "); // étapes et « À savoir »
  // Index : un document par rubrique, ses champs normalisés ; df : nombre de rubriques qui contiennent chaque mot
  function indexer(rubriques, synonymes) {
    const syn = {};
    for (const k of Object.keys(synonymes || {})) syn[racine(sansAccent(k))] = (synonymes[k] || []).map((a) => racine(sansAccent(a)));
    const docs = rubriques.map((r) => ({ r, champs: [[normaliser(r.titre), POIDS.titre], [normaliser((r.mots || []).join(" ")), POIDS.mots],
      [normaliser(r.court), POIDS.court], [normaliser(corps(r)), POIDS.texte]] }));
    const df = {};
    for (const d of docs) for (const t of new Set([].concat(...d.champs.map((c) => c[0])))) df[t] = (df[t] || 0) + 1;
    return { docs, df, syn };
  }
  // Nombre de fautes entre deux mots (lettre ajoutée, oubliée, remplacée, ou deux lettres voisines inversées)
  function ecart(a, b) {
    let av = [], p = b.split("").map((_, j) => j + 1); p.unshift(0);
    for (let i = 1; i <= a.length; i++) {
      const l = [i];
      for (let j = 1; j <= b.length; j++) {
        l[j] = Math.min(p[j] + 1, l[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) l[j] = Math.min(l[j], av[j - 2] + 1);
      }
      av = p; p = l;
    }
    return p[b.length];
  }
  // Mot absent du guide : mots du guide les plus proches, même première lettre (1 faute dès 5 lettres, 2 dès 8)
  function proches(I, t) {
    const max = t.length >= 8 ? 2 : t.length >= 5 ? 1 : 0;
    if (!max || /\d/.test(t)) return [];
    const L = Object.keys(I.df).concat(Object.keys(I.syn)).filter((k) => k[0] === t[0] && Math.abs(k.length - t.length) <= max)
      .map((k) => [k, ecart(t, k)]).filter((x) => x[1] <= max);
    const mieux = Math.min(...L.map((x) => x[1]));
    return [...new Set(L.filter((x) => x[1] === mieux).map((x) => x[0]))];
  }
  // Termes cherchés : chacun avec ses variantes [mot, poids] (synonymes à 0,7 ; mot mal tapé : mots proches à 0,6)
  function variantes(I, q) {
    const connus = Object.keys(I.df), avec = (t, p) => [[t, p]].concat((I.syn[t] || []).map((a) => [a, 0.7 * p]));
    return [...new Set(normaliser(q))].map((t) => {
      if (I.syn[t] || connus.some((k) => (t.length >= 3 ? k.startsWith(t) : k === t))) return avec(t, 1);
      return [[t, 1]].concat(...proches(I, t).map((k) => avec(k, 0.6)));
    });
  }
  // Score : pour chaque terme, somme sur les champs de poids × x / (x + 1) × rareté (x = occurrences exactes + 0,5 × débuts de mot, mots de 3 lettres ou plus) ;
  // tous les termes trouvés : × 1,5 ; plus la part du titre que la recherche couvre (× 1 à 1,5). Résultats : {r, score, occ}, score décroissant, puis ordre du guide.
  function chercher(I, q) {
    const T = variantes(I, q);
    if (!T.length) return [];
    const N = I.docs.length, rare = (a) => Math.log(1 + N / (1 + (I.df[a] || 0)));
    const res = [];
    I.docs.forEach((d, rang) => {
      let s = 0, trouves = 0, occ = 0;
      for (const alts of T) {
        let st = 0;
        for (const [a, p] of alts) for (const [toks, w] of d.champs) {
          let e = 0, pre = 0;
          for (const k of toks) { if (k === a) e++; else if (a.length >= 3 && k.startsWith(a)) pre++; }
          const x = e + 0.5 * pre;
          if (x) { st += p * w * (x / (x + 1)) * rare(a); occ += e + pre; }
        }
        if (st) trouves++;
        s += st;
      }
      const titre = d.champs[0][0], part = titre.filter((k) => T.some((alts) => alts.some((x) => x[0] === k))).length / (titre.length || 1);
      if (s > 0) res.push({ r: d.r, score: (T.length > 1 && trouves === T.length ? s * 1.5 : s) * (1 + part / 2), occ, rang });
    });
    return res.sort((a, b) => b.score - a.score || a.rang - b.rang).map((x) => ({ r: x.r, score: x.score, occ: x.occ }));
  }
  // Copie dans le presse-papiers (navigator.clipboard, repli execCommand) ; fn(ok)
  function copier(t, fn) {
    const repli = () => {
      const z = document.createElement("textarea"); z.value = t; z.setAttribute("readonly", ""); z.style.position = "fixed"; z.style.opacity = "0"; document.body.appendChild(z); z.select();
      let ok = false; try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
      document.body.removeChild(z); fn(ok);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(() => fn(true), repli); else repli();
  }
  // Bloc de commande {t: légende, c: commande} : texte à sélectionner et « Copier »
  function commande(k) {
    const b = document.createElement("div"); b.className = "gd-cmd";
    if (k.t) { const t = document.createElement("div"); t.className = "gd-cmd-t"; t.textContent = k.t; b.appendChild(t); }
    const c = document.createElement("code"); c.className = "gd-cmd-c"; c.textContent = k.c; b.appendChild(c);
    const x = document.createElement("button"); x.className = "b-small gd-copier"; x.type = "button"; x.textContent = "Copier";
    x.onclick = () => copier(k.c, (ok) => { x.textContent = ok ? "Copié" : "Sélectionnez le texte"; setTimeout(() => { x.textContent = "Copier"; }, 2500); });
    b.appendChild(x);
    return b;
  }
  // Rubrique d'un message d'échec (étape guide-depannage) : rubrique de l'écran dont un texte `erreurs` figure dans le message, le plus long l'emporte ; "" sinon
  function trouver(R, texte, fenetre) {
    let id = "", n = 0;
    for (const x of R) if ((x.fenetres || []).indexOf(fenetre) >= 0) for (const e of x.erreurs || []) if (e.length > n && String(texte).indexOf(e) >= 0) { id = x.id; n = e.length; }
    return id;
  }
  // Morceaux d'un texte, mots cherchés marqués : [[texte, marqué]]
  function marquer(I, texte, q) {
    const T = [].concat(...variantes(I, q)).map((x) => x[0]);
    return String(texte).split(/([\p{L}\p{N}]+)/u).filter((x) => x !== "").map((m) => {
      const n = racine(sansAccent(m));
      return [m, /[\p{L}\p{N}]/u.test(m) && T.some((a) => n === a || (a.length >= 3 && n.startsWith(a)))];
    });
  }

  // --- Données ---
  let D = null, I = null, attente = null;
  const vars = {};
  const remplir = (s) => String(s || "").replace(/\{(\w+)\}/g, (x, k) => (k in vars ? vars[k] : x));
  function visible(r) {
    const h = typeof document !== "undefined" ? document.documentElement.classList : null;
    switch (r.si) {
      case "admin": return !APP.admin || APP.admin();
      case "distant": return !!APP.distant;
      case "local": return !APP.distant;
      case "tel": return !!h && h.contains("tel");
      case "tab": return !h || !h.contains("tel");
      case "apk": return !!(APP.apk && APP.apk.present);
      default: return true;
    }
  }
  // Aide propre à chaque type de hub (contrat « Hubs » : sections {id, titre, court, etapes?, savoir?, voir?, mots?, essentiel?, depannage?, securite?} de GET /api/hubs, aucune marque
  // ici) : rubriques hub-<type>-<id> du chapitre Hubs (ou Dépannage, Vie privée et sécurité), citées par le « ? » de l'écran Hubs ; textes passés par APP.lieu (« cet appareil » -> « le serveur » depuis un autre appareil)
  let extras = [], hubsLus = false;
  function depuisHubs(d) {
    const L = [];
    for (const t of (d && d.types) || []) for (const s of t.aide || []) {
      if (!s.id || !s.titre || !s.court) continue;
      L.push({ id: "hub-" + t.type + "-" + s.id, chap: s.depannage ? "depannage" : s.securite ? "securite" : "hubs", titre: s.titre, court: s.court, etapes: s.etapes, savoir: s.savoir,
        voir: s.voir, fenetres: s.securite ? [] : ["hubs"], essentiel: !!s.essentiel, mots: [t.nom].concat(s.mots || []), erreurs: s.erreurs || [], lieu: true });
    }
    return L;
  }
  function pret(T) {
    const lieu = (r, x) => (r.lieu && APP.lieu ? APP.lieu(x) : x);
    const lignes = (r, l) => (l || []).map((x) => lieu(r, remplir(x)));
    const R = (T.rubriques || []).concat(extras).map((r) => ({ ...r, titre: remplir(r.titre), court: lieu(r, remplir(r.court)), etapes: lignes(r, r.etapes), savoir: lignes(r, r.savoir) }));
    D = { chapitres: T.chapitres || [], rubriques: R, par: {}, redir: T.redirections || {} };
    for (const r of R) D.par[r.id] = r;
    I = indexer(R, T.synonymes);
  }
  // Textes chargés une fois (script guide-textes.js inséré au premier usage), puis l'aide des hubs (GET /api/hubs, une fois réussie) ; fn() appelée quand tout est prêt
  // (aussi rendu en promesse ; sans serveur, le guide reste servi sans l'aide des hubs)
  function charger(fn) {
    return new Promise((ok) => {
      const fin = () => { if (fn) fn(); ok(); };
      if (!D && APP.GUIDE_TEXTES) pret(APP.GUIDE_TEXTES);
      if (D && (hubsLus || !APP.api)) { fin(); return; }
      const lancer = !attente;
      if (lancer) attente = [];
      attente.push(fin);
      if (!lancer) return;
      const finir = () => { const L = attente; attente = null; L.forEach((f) => f()); };
      const hubs = () => {
        if (!D || !APP.api) { finir(); return; }
        APP.api("GET", "/api/hubs", null, (e, d) => { if (!e && d) { hubsLus = true; extras = depuisHubs(d); pret(APP.GUIDE_TEXTES); } finir(); });
      };
      if (D) { hubs(); return; }
      const s = document.createElement("script");
      s.src = "guide-textes.js";
      s.onload = () => { if (APP.GUIDE_TEXTES) pret(APP.GUIDE_TEXTES); hubs(); };
      s.onerror = () => { s.remove(); finir(); }; // D reste vide : « Guide indisponible », nouvel essai au prochain usage
      document.head.appendChild(s);
    });
  }
  const trouverId = (id) => (D && (D.par[id] ? id : D.redir[id])) || id; // ancien identifiant : rubrique qui le remplace
  const rubriques = () => (D ? D.rubriques.filter(visible) : []);
  const chapitres = () => (D ? D.chapitres.filter((c) => rubriques().some((r) => r.chap === c.id)) : []);
  const nomChap = (id) => { const c = D && D.chapitres.find((x) => x.id === id); return c ? c.titre : ""; };

  // --- Fenêtre ou écran du guide ---
  const SECOURS = ["debuter", "eq-panne", "signaler"];
  let G = null; // {root, body, ecran, q, chap, rub, avant, champ, zone}
  const tel = () => document.documentElement.classList.contains("tel");
  // Étape guide-portrait : en portrait (tablette ou smartphone) et sur le smartphone, chapitres en accordéon : le contenu s'ouvre sous le bouton du chapitre ; tablette en paysage inchangée
  const mqPortrait = typeof matchMedia === "function" ? matchMedia("(orientation: portrait)") : null; // absent hors navigateur (essais unitaires)
  const accordeon = () => tel() || !!(mqPortrait && mqPortrait.matches);
  if (mqPortrait && mqPortrait.addEventListener) mqPortrait.addEventListener("change", () => { if (G && G.zone && D) rendreZone(false); });
  // Fermé : le focus revient au bouton qui l'a ouvert (« ? », « Que faire ? ») ; jamais à un champ (le clavier du téléphone s'ouvrirait)
  function fermer() { if (!G) return; const o = G.origine; G.root.remove(); G = null; if (o && o.tagName === "BUTTON" && document.contains(o)) o.focus({ preventScroll: true }); }
  function etat() { return { q: G.q, chap: G.chap, rub: G.rub }; }
  // Pas de flèche de sous-écran (étape guide-portrait, demande du 14/12/2026) : les chapitres restent à portée, le chapitre ouvert se referme d'un appui ; Retour d'Android et Échap ferment le guide
  function aller(e) { G.avant = null; Object.assign(G, { q: "", chap: null, rub: null }, e); G.champ.value = G.q; rendreZone(true); }
  function bouton(cls, texte, fn) { const b = el("button", cls, texte); b.onclick = fn; return b; }
  function morceaux(box, texte) {
    if (!G.q) { box.textContent = texte; return; }
    for (const [m, k] of marquer(I, texte, G.q)) box.appendChild(k ? el("mark", "gd-mark", m) : document.createTextNode(m));
  }
  // Entrée de liste : titre, chapitre (résultats), texte court ; mots cherchés marqués
  function entree(r, avecChap) {
    const b = bouton("b-small gd-ent", "", () => aller({ rub: r.id, chap: r.chap }));
    b.setAttribute("data-id", r.id);
    const t = el("span", "gd-et"); morceaux(t, r.titre); b.appendChild(t);
    if (avecChap) b.appendChild(el("span", "gd-ec", nomChap(r.chap)));
    const c = el("span", "gd-ex"); morceaux(c, r.court); b.appendChild(c);
    return b;
  }
  // Recherche sans résultat : une issue utile (parcourir les chapitres, rubriques de premier recours, signaler)
  function sansResultat(art) {
    art.appendChild(el("p", "hb-p", "Essayez un mot plus simple, par exemple « lampe », « pièce » ou « code »."));
    art.appendChild(el("div", "hb-sec", "Ces rubriques peuvent aider"));
    const l = el("div", "gd-liens");
    l.appendChild(bouton("b-small gd-lien gd-tous", "Voir tous les chapitres", () => aller({})));
    for (const id of SECOURS) { const r = D.par[id]; if (r && visible(r)) { const b = bouton("b-small gd-lien", r.titre, () => aller({ rub: id, chap: r.chap })); b.setAttribute("data-id", id); l.appendChild(b); } }
    art.appendChild(l);
  }
  function rendreZone(haut) {
    const z = G.zone;
    z.replaceChildren();
    if (!D) { z.appendChild(el("p", "hb-p", "Guide indisponible : le serveur ne répond pas. Réessayez dans un instant.")); return; }
    const acc = accordeon();
    const accueil = !G.q && !G.rub && !G.chap;
    if (accueil && !acc) G.chap = (chapitres()[0] || {}).id || null;
    const cols = el("div", "gd-cols" + (accueil ? " gd-accueil" : "") + (acc ? " gd-acc" + (G.q ? " gd-rech" : "") : ""));
    G.body.classList.toggle("gd-accb", acc);
    const nav = el("nav", "gd-nav"); nav.setAttribute("aria-label", "Chapitres");
    let ouvert = null;
    for (const c of chapitres()) {
      const actif = !G.q && G.chap === c.id;
      // accordéon : toucher le chapitre ouvert le referme
      const b = bouton("b-small gd-chap" + (actif ? " gd-actif" : ""), c.titre, () => aller(acc && actif ? {} : { chap: c.id }));
      if (actif) { b.setAttribute("aria-current", "true"); ouvert = b; }
      if (acc) { b.setAttribute("aria-expanded", actif ? "true" : "false"); b.appendChild(el("span", "gd-chev")); }
      nav.appendChild(b);
    }
    const art = el("div", "gd-art");
    if (G.q) {
      const L = chercher(I, G.q).filter((x) => visible(x.r));
      art.appendChild(el("div", "hb-sec gd-nb", L.length ? L.length + (L.length > 1 ? " rubriques" : " rubrique") : "Aucune rubrique"));
      if (!L.length) sansResultat(art);
      for (const x of L) art.appendChild(entree(x.r, true));
    } else if (G.rub && D.par[G.rub]) {
      const r = D.par[G.rub];
      if (!acc) art.appendChild(el("div", "hb-sec", nomChap(r.chap)));
      art.appendChild(el("h3", "gd-titre", r.titre));
      art.appendChild(el("p", "hb-p gd-court", r.court));
      if (r.etapes.length) { const l = el("ol", "gd-etapes"); for (const p of r.etapes) l.appendChild(el("li", "", p)); art.appendChild(l); }
      for (const k of r.commandes || []) art.appendChild(commande(k)); // demande du 16/12 : installation complète dans le guide, commandes à copier
      if (r.savoir.length) {
        art.appendChild(el("div", "hb-sec", "À savoir"));
        const l = el("ul", "gd-savoir"); for (const p of r.savoir) l.appendChild(el("li", "", p)); art.appendChild(l);
      }
      const voir = (r.voir || []).map((id) => D.par[id]).filter((v) => v && visible(v));
      if (voir.length) {
        art.appendChild(el("div", "hb-sec", "Voir aussi"));
        const l = el("div", "gd-liens");
        for (const v of voir) l.appendChild(bouton("b-small gd-lien", v.titre, () => aller({ rub: v.id, chap: v.chap })));
        art.appendChild(l);
      }
    } else if (G.chap) {
      if (!acc) art.appendChild(el("div", "hb-sec", nomChap(G.chap)));
      for (const r of rubriques().filter((x) => x.chap === G.chap)) art.appendChild(entree(r, false));
    }
    if (acc && ouvert) { ouvert.after(art); cols.appendChild(nav); } // accordéon : contenu sous le bouton du chapitre ouvert
    else { cols.appendChild(nav); if (!acc || G.q) cols.appendChild(art); }
    z.appendChild(cols);
    if (haut) {
      G.body.scrollTop = 0; art.scrollTop = 0;
      if (acc && ouvert) G.body.scrollTop = Math.max(0, ouvert.getBoundingClientRect().top - G.body.getBoundingClientRect().top - 8); // accordéon : chapitre ouvert en haut
    }
  }
  function construire(ecran, id) {
    fermer();
    const origine = document.activeElement;
    const f = APP.cadre({ id: "gdFenetre", titre: "Guide", panneau: "gd-panel", corps: "gd-body", large: !ecran, fermer,
      ...(ecran ? { ecran: { nom: "Réglages", vue: "reglages" } } : {}) });
    G = { root: f.root, body: f.body, ecran, origine, q: "", chap: null, rub: null, avant: null };
    const champ = el("input", "hb-in gd-q");
    champ.type = "search"; champ.placeholder = "Rechercher dans le guide"; champ.setAttribute("aria-label", "Rechercher dans le guide");
    champ.autocomplete = "off"; champ.spellcheck = false;
    champ.oninput = () => {
      const q = champ.value.trim();
      if (q && !G.q) G.avant = etat(); // champ vidé : page d'avant la recherche
      if (!q && G.q && G.avant) { Object.assign(G, G.avant, { q: "" }); G.avant = null; }
      else G.q = q;
      rendreZone(true);
    };
    G.champ = champ; G.zone = el("div", "gd-zone");
    f.body.appendChild(champ); f.body.appendChild(G.zone);
    G.zone.appendChild(el("p", "hb-p", "Chargement…"));
    charger(() => {
      if (!G || G.root !== f.root) return;
      const r = id && D && D.par[trouverId(id)];
      if (r && visible(r)) { G.rub = r.id; G.chap = r.chap; }
      rendreZone(true);
    });
  }
  // Écran « Guide » (Plus › Réglages) ; fenêtre du guide, sur une rubrique ou non (un guide déjà ouvert y va)
  function ecran() { construire(true, null); }
  function ouvrir(id) {
    if (G && id) { charger(() => { const r = D && D.par[trouverId(id)]; if (G && r) aller({ rub: r.id, chap: r.chap }); }); return; }
    if (G && !id) return;
    construire(false, id);
  }
  APP.surVue(() => { if (G && !G.ecran) fermer(); }, 3); // changement de vue : la fenêtre du guide se ferme (l'écran : fermerEcrans de fenetres.js, ordre 4)

  // Bouton « ? » qui ouvre une rubrique précise, au-dessus de l'écran : rien n'y est perdu (écran à un seul sujet) ; id : identifiant, ou fonction qui le rend
  function point(id, cls) {
    const b = bouton(cls || "hb-ic", "?", () => ouvrir(typeof id === "function" ? id() : id));
    b.classList.add("gd-point"); b.type = "button"; b.title = "Aide"; b.setAttribute("aria-label", "Aide");
    if (typeof id === "string") b.setAttribute("data-aide", id);
    return b;
  }

  // Même bouton, posé en tête d'une fenêtre qui n'a pas d'aide à elle : e, un élément de la fenêtre
  function poser(e, id) {
    const p = e && e.closest(".hb-panel"), ics = p && p.querySelector(".hb-ics");
    if (ics && !ics.querySelector('[aria-label="Aide"]')) ics.insertBefore(point(id), ics.firstChild);
  }

  // --- Aide « ? » courte d'un écran à plusieurs sujets ---
  function aide(body, fenetre, retour) {
    if (retour) body.appendChild(APP.retour(retour)); // sous-écran : flèche de la tête ; fenêtre d'aide (sans retour) : « × »
    const tete = el("div", "gd-atete");
    tete.appendChild(bouton("b-small gd-ouvrir", "Ouvrir le guide", () => ouvrir()));
    body.appendChild(tete);
    const z = el("div", "gd-aide");
    z.appendChild(el("p", "hb-p", "Chargement…"));
    body.appendChild(z);
    charger(() => Promise.resolve().then(() => { // après la tâche en cours : un écran peut attacher body après l'appel (hubs.js, rendreAide)
      if (!z.isConnected) return;
      z.replaceChildren();
      if (!D) { z.appendChild(el("p", "hb-p", "Aide indisponible : le serveur ne répond pas. Réessayez dans un instant.")); return; }
      const L = rubriques().filter((r) => (r.fenetres || []).indexOf(fenetre) >= 0);
      for (const r of L.filter((x) => x.essentiel)) {
        const b = bouton("b-small gd-carte", "", () => ouvrir(r.id));
        b.setAttribute("data-id", r.id);
        const t = el("span", "gd-ct"); // titre et « En savoir plus » sur une ligne : l'aide tient sans défilement en 1024x600
        t.appendChild(el("span", "gd-et", r.titre)); t.appendChild(el("span", "gd-plus", "En savoir plus ›"));
        b.appendChild(t);
        b.appendChild(el("span", "gd-ex", r.court));
        z.appendChild(b);
      }
      // Puis les titres : autres questions, et à part les problèmes (chapitre Dépannage)
      const depan = (x) => x.chap === "depannage";
      for (const [titre, autres] of [["Autres questions", L.filter((x) => !x.essentiel && !depan(x))], ["En cas de problème", L.filter((x) => !x.essentiel && depan(x))]]) {
        if (!autres.length) continue;
        z.appendChild(el("div", "hb-sec", titre));
        const l = el("div", "gd-liens");
        for (const r of autres) { const b = bouton("b-small gd-lien", r.titre, () => ouvrir(r.id)); b.setAttribute("data-id", r.id); l.appendChild(b); }
        z.appendChild(l);
      }
    }));
  }

  // Étape guide-depannage : rubrique d'un échec affiché par un écran : d'abord la table de l'écran ([expression, id]), sinon la rubrique de cet écran
  // dont un des textes `erreurs` figure dans le message (le plus long l'emporte ; rubriques des hubs comprises : section `erreurs` de l'adaptateur)
  function rubriqueDe(texte, fenetre, regles) {
    const t = String(texte || "");
    const r = (regles || []).find((x) => x[0].test(t));
    if (r) return r[1];
    return trouver(rubriques(), t, fenetre);
  }
  // Message d'échec (div de classe cls) suivi de « Que faire ? » (.gd-quefaire) quand une rubrique y répond ; le guide est chargé au besoin
  function echec(texte, cls, fenetre, regles) {
    const e = el("div", (cls || "hb-err") + " gd-echec");
    e.appendChild(el("span", "gd-echtxt", texte));
    charger(() => {
      const id = D ? rubriqueDe(texte, fenetre, regles) : "";
      if (id && !e.querySelector(".gd-quefaire")) e.appendChild(bouton("b-small gd-quefaire", "Que faire ?", () => ouvrir(id)));
    });
    return e;
  }

  APP.guide = {
    charger, ecran, ouvrir, point, poser, aide, echec, rubriqueDe, copier, commande,
    ids: () => (D ? D.rubriques.map((r) => r.id) : []),
    rubrique: (id) => (D && D.par[trouverId(id)]) || null,
    variable: (k, v) => { vars[k] = v; if (D && APP.GUIDE_TEXTES) pret(APP.GUIDE_TEXTES); },
    ouvert: () => !!G,
    moteur: { normaliser, indexer, chercher, marquer, trouver }
  };
})();
// FIN
