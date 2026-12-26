// @zone cameras | Surveillance bébé (demande du 22/12 ; règle « Surveillance bébé » de .claude/rules/cameras.md ; préfixe bb-, bebe.css) : ligne ON / OFF sous chaque caméra (cameras.js), et alerte visuelle et sonore sur tout appareil où Domowa est ouvert : pleurs entendus, surveillance interrompue (caméra, flux, analyse), ou serveur injoignable depuis 30 s alors qu'une surveillance était en cours. L'analyse se fait sur le serveur (adapters/cameras/surveillance.mjs) ; ici, seulement l'affichage et le son. Chargé avant cameras.js. Expose APP.bebe {ligne(id, nom), charger}.
(function () {
  const el = APP.el, PERDU_MS = 30000, PAS_MS = 5000, REPOS_PAS = 6, SONNE_MS = 3000; // aucune surveillance : relecture toutes les 30 s
  let etat = { cameras: [], alertes: [] }, lecture = false, luLe = Date.now(), pasLe = luLe, repriseLe = 0, tour = 0, perduVu = false, lignes = [], boite = null, cleAffichee = "", retourA = null, sonnerie = null, ctx = null, attente = {};

  // ---------- son (Web Audio : aucun fichier) ; le navigateur l'autorise après un premier appui dans la page ----------
  function audio() {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!ctx && A) { try { ctx = new A(); ctx.onstatechange = () => { peindre(); rendre(); }; } catch (e) { ctx = null; } }
    return ctx;
  }
  const bloque = () => !ctx || ctx.state !== "running";
  function debloquer() { const c = audio(); if (c && c.state !== "running") c.resume().catch(() => {}); }
  document.addEventListener("pointerup", debloquer, true);
  document.addEventListener("keydown", debloquer, true);
  function note(t, f, d) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = "triangle"; o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.9, t + 0.03); g.gain.setValueAtTime(0.9, t + d - 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + d);
  }
  function sonner(type) {
    if (!audio() || bloque()) { debloquer(); return; }
    const t = ctx.currentTime + 0.02;
    if (type === "pleurs") [880, 1175, 880, 1175].forEach((f, i) => note(t + i * 0.28, f, 0.25));
    else [440, 440].forEach((f, i) => note(t + i * 0.5, f, 0.35));
    if (navigator.vibrate) navigator.vibrate(type === "pleurs" ? [300, 100, 300] : [200]);
  }

  // ---------- alertes ----------
  const heure = (t) => new Date(t).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
  function visibles() {
    const l = etat.alertes.map((a) => ({ id: a.id, type: a.type, titre: a.type === "pleurs" ? "Pleurs entendus : " + a.nom : "Surveillance bébé interrompue : " + a.nom, detail: a.type === "pleurs" ? "À " + heure(a.le) : (a.motif ? APP.lieu(a.motif) + " " : "") + "Depuis " + heure(a.le) + ". Nouvel essai en cours." }));
    if (perdu() && !perduVu) l.unshift({ id: "serveur", type: "coupure", titre: "Surveillance bébé interrompue", detail: "Serveur injoignable depuis " + heure(luLe) + ". Nouvel essai en cours." });
    return l.sort((a, b) => (a.type === "pleurs" ? 0 : 1) - (b.type === "pleurs" ? 0 : 1));
  }
  const perdu = () => etat.cameras.length > 0 && Date.now() - Math.max(luLe, repriseLe) > PERDU_MS;
  // Page figée par Android (application en arrière-plan) : le temps figé n'est pas une perte du serveur, les 30 s repartent du réveil. Page cachée : le navigateur espace ses minuteries jusqu'à 1 min, ce n'est pas un gel. Une alerte affichée n'est jamais coupée.
  function reveil() {
    const t = Date.now(), trou = t - pasLe;
    pasLe = t;
    if (trou > (document.hidden ? 90000 : 3 * PAS_MS) && !cleAffichee) repriseLe = t;
  }
  function vu(a) {
    if (a.id === "serveur") { perduVu = true; rendre(); return; }
    etat.alertes = etat.alertes.filter((x) => x.id !== a.id); rendre();
    APP.api("POST", "/api/cameras/surveillance/vu", { id: a.id }, (err, d) => { if (err) { APP.banner(err, "err"); charger(); } else adopter(d); });
  }
  function rendre() {
    const l = visibles(), cle = l.map((a) => a.id + a.detail).join("|") + (l.length && bloque() ? "!" : "");
    if (l.length && !sonnerie) { sonner(l[0].type); sonnerie = setInterval(() => { const v = visibles(); if (v.length) sonner(v[0].type); }, SONNE_MS); }
    if (!l.length && sonnerie) { clearInterval(sonnerie); sonnerie = null; }
    if (cle === cleAffichee) return;
    const ici = boite.contains(document.activeElement);
    if (!cleAffichee) retourA = document.activeElement;
    cleAffichee = cle;
    boite.replaceChildren();
    l.forEach((a) => {
      const d = el("div", "bb-alerte bb-" + a.type), t = el("div", "bb-texte"), b = el("button", "b-main bb-ok", "OK");
      t.appendChild(el("div", "bb-titre", a.titre)); t.appendChild(el("div", "bb-detail", a.detail));
      if (bloque()) t.appendChild(el("div", "bb-detail", "Son bloqué par le navigateur : touchez l'écran."));
      b.setAttribute("aria-label", "OK : " + a.titre); b.onclick = () => vu(a);
      d.appendChild(t); d.appendChild(b); boite.appendChild(d);
    });
    placer(l.length > 0);
    if (l.length) { if (ici) boite.querySelector("button").focus(); }
    else if (ici && retourA && retourA.isConnected) retourA.focus();
  }

  // Couche du dessus (popover), rouverte à chaque changement pour repasser devant ; dans l'élément en plein écran s'il y en a un (Chromium rend inerte tout ce qui est en dehors : visible, mais « OK » sans effet)
  function placer(ouvrir) {
    const f = document.fullscreenElement, t = f && f !== document.documentElement ? f : document.body;
    if (boite.matches(":popover-open")) boite.hidePopover();
    if (boite.parentNode !== t) t.appendChild(boite);
    if (ouvrir) boite.showPopover();
  }
  document.addEventListener("fullscreenchange", () => placer(cleAffichee !== ""));

  // ---------- ligne d'une caméra ----------
  // Application Android (étape ecoute-verrouille) : une surveillance ON alors que ce téléphone ne sonnerait pas verrouillé est dite sous la caméra ; l'appui ouvre « Notifications ».
  let suivi = false;
  function verrou() {
    const N = APP.apk && APP.apk.notif;
    if (!N || !N.capable) return "";
    if (!suivi) { suivi = true; N.surEtat(peindre); N.demander("etat"); }
    const e = N.etat();
    if (!e) return "";
    if (!e.actif || !e.permise || e.urgentCoupe || e.coupes.indexOf("pleurs") >= 0) return "Verrouillé, cet appareil ne sonnera pas : activer";
    return e.batterie && e.serveur ? "" : "Verrouillé, cet appareil peut manquer une alerte : régler";
  }
  const TEXTES = { demarrage: "Démarrage…", ecoute: "À l'écoute", pleurs: "Pleurs entendus", interrompue: "Interrompue" };
  function peindre() {
    lignes = lignes.filter((l) => l.neuve || l.root.isConnected);
    lignes.forEach((l) => {
      const s = etat.cameras.find((x) => x.id === l.id), on = l.id in attente ? attente[l.id] : !!s;
      let t = s ? TEXTES[s.etat] || "" : on ? "Démarrage…" : "";
      if (s && s.etat === "ecoute" && s.muet) t = "Silence total depuis 5 min : micro de la caméra coupé ?";
      else if (s && s.etat === "ecoute" && s.lent) t = APP.lieu("À l'écoute, analyse ralentie : cet appareil est chargé");
      else if (s && s.motif) t += " : " + APP.lieu(s.motif);
      if (perdu()) t = "Serveur injoignable";
      l.inter.classList.toggle("on", on); l.inter.setAttribute("aria-checked", on ? "true" : "false");
      l.txt.textContent = t; l.txt.className = "bb-etat" + (s ? " bb-e-" + (perdu() || s.muet ? "interrompue" : s.etat) : "");
      l.essai.classList.toggle("hidden", !on);
      const v = on ? verrou() : "";
      l.verrou.textContent = v; l.verrou.classList.toggle("hidden", !v);
      l.essai.textContent = on && bloque() ? "Activer le son ici" : "Tester le son";
    });
  }
  function ligne(id, nom) {
    const l = { id: id, neuve: true, root: el("div", "bb-ligne"), txt: el("div", "bb-etat"), inter: el("button", "tl-inter bb-inter", ""), essai: el("button", "bb-essai hidden", "Tester le son"), verrou: el("button", "bb-verrou hidden", "") }, g = el("div", "bb-gauche");
    l.inter.innerHTML = '<span class="tl-bille"></span>';
    l.inter.setAttribute("role", "switch"); l.inter.setAttribute("aria-label", "Surveillance bébé : " + nom);
    l.inter.onclick = () => {
      if (id in attente) return;
      const on = !etat.cameras.some((x) => x.id === id);
      attente[id] = on; debloquer(); peindre();
      APP.api("POST", "/api/cameras/" + encodeURIComponent(id) + "/surveillance", { actif: on }, (err, d) => { delete attente[id]; if (err) { APP.banner(err, "err"); peindre(); } else adopter(d); });
    };
    l.essai.setAttribute("aria-label", "Tester le son de l'alerte sur cet appareil");
    l.essai.onclick = () => { const c = audio(); if (!c) { APP.banner("Son indisponible dans ce navigateur.", "err"); return; } c.resume().then(() => { sonner("pleurs"); peindre(); }, () => {}); };
    g.appendChild(el("div", "bb-nom", "Surveillance bébé")); g.appendChild(l.txt); g.appendChild(l.essai);
    l.verrou.onclick = () => APP.notifications.ouvrir();
    l.root.appendChild(g); if (APP.guide) l.root.appendChild(APP.guide.point("bebe", "hb-ic bb-aide")); l.root.appendChild(l.inter); l.root.appendChild(l.verrou);
    lignes.push(l); peindre(); setTimeout(() => { l.neuve = false; }, 1000);
    return l.root;
  }

  // ---------- lecture ----------
  function adopter(d) {
    if (!d || !Array.isArray(d.cameras) || !Array.isArray(d.alertes)) return;
    etat = d; luLe = Date.now(); perduVu = false;
    peindre(); rendre();
  }
  function charger() {
    if (lecture) return;
    lecture = true;
    const rev = Object.keys(attente).length;
    APP.api("GET", "/api/cameras/surveillance", null, (err, d) => { reveil(); lecture = false; if (err || rev || Object.keys(attente).length) { peindre(); rendre(); } else adopter(d); });
  }
  boite = el("div", "bb-alertes"); boite.id = "bbAlertes"; boite.setAttribute("popover", "manual"); boite.setAttribute("role", "region"); boite.setAttribute("aria-label", "Alertes de la surveillance bébé"); boite.setAttribute("aria-live", "assertive");
  document.body.appendChild(boite);
  setInterval(() => { reveil(); tour++; if (etat.cameras.length || tour % REPOS_PAS === 0) charger(); if (etat.cameras.length) { peindre(); rendre(); } }, PAS_MS);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) { reveil(); charger(); } });
  charger();
  APP.bebe = { ligne: ligne, charger: charger };
})();
// FIN
