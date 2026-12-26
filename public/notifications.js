// @zone apk | Fenêtre « Notifications » (étape notifications, préfixe nt-, notifications.css) : alertes reçues par cet appareil même écran éteint, application Android seulement (APP.apk.notif, capacité « notif »)
// Réglages tenus par l'application (rien sur le serveur) : interrupteur général, un par alerte, essai, exclusion de l'économie de batterie. Contrat : règle « Notifications » de android/CLAUDE.md.
(function () {
  "use strict";
  const el = APP.el, N = APP.apk.notif;
  if (!N.capable) return;
  const URGENTES = [["pleurs", "Pleurs de bébé"], ["coupure", "Surveillance bébé interrompue"], ["fuite", "Fuite d'eau"], ["fumee", "Fumée"], ["monoxyde", "Monoxyde de carbone"], ["gaz", "Gaz"]];
  const LIENS = { arret: "", connexion: "Connexion au serveur…", relie: "Reliée au serveur : les alertes arriveront sur cet appareil.", perdu: "Serveur hors de portée : aucune alerte ne peut arriver.",
    refuse: "Cet appareil n'est plus autorisé par le serveur.", ancien: "Le serveur doit être mis à jour pour envoyer des alertes." };
  let root = null, body = null, demande = false; // demande : activation demandée, réponse attendue

  function fermer() { if (!root) return; root.remove(); root = null; body = null; demande = false; }
  function ouvrir() {
    if (root) return;
    ({ root, body } = APP.cadre({ id: "ntFenetre", ecran: { nom: "Réglages", vue: "reglages" }, titre: "Notifications", panneau: "nt-panel", corps: "nt-body", fermer, aide: () => APP.guide.ouvrir("notifications") }));
    rendre(); N.demander("etat");
  }
  function inter(cle, nom, on, fn, inactif) {
    const b = el("button", "nt-ligne"), i = el("span", "tl-inter" + (on ? " on" : ""));
    b.type = "button"; b.disabled = !!inactif; b.setAttribute("data-cle", cle);
    b.setAttribute("role", "switch"); b.setAttribute("aria-checked", on ? "true" : "false");
    i.setAttribute("aria-hidden", "true"); i.appendChild(el("span", "tl-bille"));
    b.appendChild(el("span", "nt-nom", nom)); b.appendChild(i); b.onclick = () => fn(!on);
    return b;
  }
  function avis(texte, bouton, quoi) {
    const d = el("div", "nt-avis"), b = el("button", "b-small", bouton);
    b.onclick = () => N.demander(quoi); d.appendChild(el("div", "nt-avis-t", texte)); d.appendChild(b);
    return d;
  }
  function rendre() {
    if (!root) return;
    const ae = document.activeElement, cle = ae && body.contains(ae) ? ae.getAttribute("data-cle") : null, haut = body.scrollTop;
    body.replaceChildren();
    const e = N.etat();
    if (!e) { body.appendChild(el("div", "nt-etat", "Lecture des réglages de l'application…")); return; }
    const regler = (type) => (on) => N.demander("type", { type, on });
    body.appendChild(inter("actif", "Recevoir les alertes sur cet appareil", e.actif, (on) => { demande = on; N.demander("actif", { on }); }));
    const t = el("div", "nt-etat" + (e.actif && e.lien !== "relie" && e.lien !== "connexion" ? " nt-alerte" : ""), e.actif ? LIENS[e.lien] : "Même écran éteint, sur le Wi-Fi de la maison.");
    t.setAttribute("role", "status"); body.appendChild(t);
    if ((e.actif || demande) && !e.permise) body.appendChild(avis("Android bloque les notifications de Domowa.", "Autoriser", "android"));
    else if (e.actif && e.urgentCoupe) body.appendChild(avis("Les alertes urgentes sont coupées dans Android.", "Réglages", "android"));
    if (e.actif && !e.batterie) body.appendChild(avis("Android peut couper les alertes écran éteint.", "Autoriser en arrière-plan", "batterie"));
    if (e.actif && !e.serveur) body.appendChild(avis("Android peut arrêter le serveur écran éteint. Termux › Batterie : « Non restreinte ».", "Ouvrir Termux", "termux"));
    body.appendChild(el("div", "nt-sec", "Urgentes : sonnent comme une alarme, sans s'arrêter"));
    const g = el("div", "nt-grille");
    URGENTES.forEach((x) => g.appendChild(inter(x[0], x[1], e.coupes.indexOf(x[0]) < 0, regler(x[0]), !e.actif)));
    body.appendChild(g);
    const h = el("div", "nt-grille"), autre = (type, nom) => h.appendChild(inter(type, nom, e.coupes.indexOf(type) < 0, regler(type), !e.actif));
    if (N.auto) autre("automatisation", "Messages des automatisations"); // étape notif-auto
    if (APP.admin()) autre("maj", "Mise à jour de Domowa (sans son)");
    if (h.firstChild) { body.appendChild(el("div", "nt-sec", "Autres : une seule fois")); body.appendChild(h); }
    if (!N.auto) body.appendChild(el("div", "nt-etat", "Messages des automatisations : mettez à jour l'application."));
    const p = el("div", "nt-actions"), es = el("button", "b-small", "Essayer une alerte"), an = el("button", "b-small", "Réglages d'Android");
    es.setAttribute("data-cle", "essai"); es.disabled = !e.actif; es.onclick = () => N.demander("essai");
    an.setAttribute("data-cle", "android"); an.onclick = () => N.demander("android");
    p.appendChild(es); p.appendChild(an); body.appendChild(p);
    body.scrollTop = haut;
    if (cle) { const r = body.querySelector('[data-cle="' + cle + '"]'); if (r) r.focus({ preventScroll: true }); }
  }
  N.surEtat((e) => { if (e.actif) demande = false; rendre(); });
  APP.surRole(() => rendre(), 50);
  APP.notifications = { ouvrir };
})();
// FIN
