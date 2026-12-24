// @zone automatisations | Moteur des automatisations (règle « Automatisations » de .claude/rules/automatisations.md) : fichier automatisations.json (strict), instantané commun de la maison
// (équipements, météo de la maison et des lieux cités, pannes, animations), évaluation de chaque règle active (evaluerRegle de automatisations-regles.mjs), exécution des actions par
// les fonctions existantes (file du service, priorité automatisation, droit Usage : jamais de commande réservée), délais, emballement, historique, bandeaux et notifications en mémoire.
// En mémoire seulement : valeurs suivies, minuteries, historique (100), bandeaux, notifications (20) ; redémarrage = aucune reprise, référence refixée sans déclenchement.
// Journal : nombres seulement (règles, déclenchements, échecs), jamais un nom d'appareil, une valeur ni une position.
import { HttpError } from '../core/http.mjs';
import { log, lireStrict, signalerIllisible, ecrireJson, nouvelId } from '../core/outils.mjs';
import { equipementsDe, ecouteActive, surChangement, pannesReelles, lister, ecrireCapacite, PRIORITE } from '../core/appareils.mjs';
import { estOnOff } from '../core/modele.mjs';
import { valider, evaluerRegle, emballee, LIMITES, feuilles, cleTransport } from './automatisations-regles.mjs';

export const FICHIER = 'automatisations.json';
// PAS : 10 s ; DOMOWA_AUTO_PAS (banc seulement, 1000 a 60000 ms) l'abrege pour les essais
const PAS_BANC = Number(process.env.DOMOWA_AUTO_PAS);
export const PAS = Number.isInteger(PAS_BANC) && PAS_BANC >= 1000 && PAS_BANC <= 60000 ? PAS_BANC : 10000, PREMIER = Math.min(5000, PAS),
  FILET = 60000, REGROUPER = 300, // etape auto-evenements : source qui pousse ses changements relue toutes les 60 s seulement (filet) ; evenements regroupes 300 ms
  HISTORIQUE = 100, BANDEAUX = 5, BANDEAU_MS = 24 * 3600000, NOTIFICATIONS = 20;
export const ILLISIBLE = 'Automatisations illisibles sur le serveur (automatisations.json) : rien n\'a été enregistré.';

// Fichier : {v: 1, actif, regles} ; absent = aucune règle, interrupteur général ON ; illisible = aucune règle active, jamais réécrit, écritures 409
export function lireFichier(lire = lireStrict) {
  const r = lire(FICHIER);
  if (r.etat === 'absent') return { actif: true, regles: [], lisible: true };
  const v = r.valeur;
  if (r.etat === 'ok' && v && typeof v === 'object' && !Array.isArray(v) && Array.isArray(v.regles)) {
    return { actif: v.actif !== false, regles: v.regles.filter((x) => x && typeof x === 'object' && typeof x.id === 'string'), lisible: true };
  }
  if (r.etat === 'ok') signalerIllisible(FICHIER);
  return { actif: false, regles: [], lisible: false };
}

// Actions réelles (remplacées dans les essais unitaires)
async function actionsReelles() {
  const [{ executer }, { toutOff }, { jouerEnregistree }, anim, donnees, { lancerSceneHub }] = await Promise.all([
    import('./lots.mjs'), import('./tout-off.mjs'), import('./scenarios.mjs'), import('./animations-moteur.mjs'), import('./animations-donnees.mjs'), import('./scenes-hub.mjs')]);
  const P = PRIORITE.automatisation;
  const echecs = (r) => (r && Array.isArray(r.failed) ? r.failed.map((f) => (f.name || f.id) + ' : ' + f.reason) : []);
  return {
    capacite: async (a) => { await ecrireCapacite(a.id, a.element, a.cap, a.valeur, false, {}, false, P); return []; },
    lumieres: async (a) => echecs(await executer(a.ids.map((id) => ({ id, st: a.set })), { priorite: P })),
    piece: async (a) => {
      const l = (await lister()).filter((d) => d.room && d.room.id === a.piece && estOnOff(d));
      if (!l.length) throw new HttpError(404, 'Pièce sans lampe ni prise.');
      return echecs(await executer(l.map((d) => ({ id: d.id, name: d.name, st: { on: a.on } })), { priorite: P }));
    },
    tout_off: async () => echecs((await toutOff('automatisation tout-off')).corps),
    scene: async (a) => echecs(await jouerEnregistree(a.id, P)),
    scene_hub: async (a) => { await lancerSceneHub(a.id, { priorite: P }); return []; },
    animation: async (a) => {
      if (!a.marche) { anim.arreter(a.id); return []; }
      const x = donnees.lireAnimations().liste.find((y) => y && y.id === a.id);
      if (!x) throw new HttpError(404, 'Animation introuvable.');
      await anim.lancer(x);
      return [];
    },
    animationsEnCours: () => anim.etat().enCours.length > 0,
  };
}
// Instantané réel : seulement les sources citées par une règle active ; une source qui pousse ses changements (ecouteActive) est relue à son signal (sales) et toutes
// les 60 s (filet : événement perdu) ; les autres (Shelly, Wi-Fi local…) à chaque pas. Météo seulement si une règle active la cite, lieux cités seulement.
const lectures = new Map(); // adaptateur -> {t, liste, panne}
async function instantaneReel(besoin, frais = false, sales = new Set(), horloge = Date.now) {
  const inst = { equipements: new Map(), meteo: null, lieux: {}, internet: null, pannes: null, animations: null, transports: {} };
  const pannes = [];
  for (const id of [...lectures.keys()]) if (!besoin.adaptateurs.includes(id)) lectures.delete(id);
  await Promise.all(besoin.adaptateurs.map(async (id) => {
    const l = lectures.get(id), t = horloge(), sale = sales.has(id);
    if (frais || sale || !l || t - l.t >= (ecouteActive(id) ? FILET : PAS) - 500) {
      try { const r = await equipementsDe(id, frais || sale); lectures.set(id, { t, liste: r.equipements, panne: r.panne }); } catch (e) { lectures.set(id, { t, liste: [], panne: { adapter: id } }); }
    }
    const x = lectures.get(id);
    for (const e of x.liste) inst.equipements.set(e.id, e);
    if (x.panne) pannes.push(x.panne);
  }));
  try { inst.pannes = pannesReelles().concat(pannes); } catch (e) { inst.pannes = pannes; }
  if (besoin.meteo) {
    const { meteo, meteoLieu } = await import('./meteo.mjs');
    try { const m = await meteo(); inst.meteo = m.meteo; inst.internet = m.internet; } catch (e) { /* inconnu */ }
    for (const id of besoin.lieux) { try { inst.lieux[id] = (await meteoLieu(id)).meteo; } catch (e) { inst.lieux[id] = null; } }
  }
  if (besoin.transports && besoin.transports.length) { // horaires théoriques gardés sur cet appareil : aucune requête réseau
    const { prochainDepart } = await import('./transports.mjs');
    for (const t of besoin.transports) { try { inst.transports[cleTransport(t)] = prochainDepart(t.suivi, t.ligne); } catch (e) { inst.transports[cleTransport(t)] = undefined; } }
  }
  return inst;
}
// Besoins des règles actives : météo, lieux, arrêts suivis (transports), adaptateurs et éléments cités (préfixe de l'identifiant d'équipement « <adaptateur>:… »)
export const besoinDe = (regles) => {
  const lieux = new Set(), adaptateurs = new Set(), elements = new Set(), transports = new Map(); let meteo = false;
  for (const r of regles) for (const c of feuilles(r.quand)) {
    if (['meteo', 'prevision', 'soleil'].includes(c.source) || (c.source === 'domowa' && c.quoi === 'meteo_panne')) { meteo = true; if (c.lieu) lieux.add(c.lieu); }
    if (c.source === 'equipement') { adaptateurs.add(c.id.slice(0, c.id.indexOf(':'))); elements.add(c.element); }
    if (c.source === 'transport') transports.set(cleTransport(c), { suivi: c.suivi, ligne: c.ligne });
  }
  return { meteo, lieux: [...lieux], adaptateurs: [...adaptateurs], elements: [...elements], transports: [...transports.values()] };
};

/** Moteur (dépendances remplaçables pour les essais) : lire, ecrire, instantane(besoin), actions, horloge, minuterie(fn, ms) -> annuler */
export function creerMoteur(d = {}) {
  const lire = d.lire || (() => lireFichier());
  const ecrire = d.ecrire || ((o) => ecrireJson(FICHIER, { v: 1, ...o }, 1));
  const horloge = d.horloge || Date.now;
  const instantane = d.instantane || instantaneReel;
  const minuterie = d.minuterie || ((fn, ms) => { const t = setTimeout(fn, ms); if (t.unref) t.unref(); return () => clearTimeout(t); });
  let actionsP = d.actions ? Promise.resolve(d.actions) : null;
  const actions = () => actionsP || (actionsP = actionsReelles());
  const mems = new Map(), runs = new Map(), suspendues = new Map(), recents = new Map(), erreurs = new Map();
  const historique = [], bandeaux = [], notifications = [];
  let boucle = null, enCours = false, encore = false, dernierInst = null, signature = '', besoin = { adaptateurs: [], elements: [] }, regroupe = null, arret = null;
  const sales = new Set();

  const noter = (h) => { historique.unshift({ le: new Date(horloge()).toISOString(), ...h }); historique.length = Math.min(historique.length, HISTORIQUE); };
  const regleValide = (r) => { try { return { ...valider(r), id: r.id }; } catch (e) { return null; } };
  const actives = (f) => (f.lisible && f.actif ? f.regles.filter((r) => r.actif !== false && !suspendues.has(r.id)).map(regleValide).filter(Boolean) : []);
  function bandeau(texte, regle) {
    bandeaux.unshift({ id: nouvelId(), texte, regle: regle || null, le: new Date(horloge()).toISOString() });
    bandeaux.length = Math.min(bandeaux.length, BANDEAUX);
  }
  function bandeauxActifs() {
    const t = horloge();
    for (let i = bandeaux.length - 1; i >= 0; i--) if (t - Date.parse(bandeaux[i].le) > BANDEAU_MS) bandeaux.splice(i, 1);
    return bandeaux.map((b) => ({ ...b }));
  }

  // Action « Notification » (étape notif-auto) : gardée 24 h (téléphone hors de la maison : reçue au retour), 20 au plus ; le même message de la même règle remplace le précédent
  function notifier(texte, regle, nom) {
    const i = notifications.findIndex((n) => n.regle === regle && n.texte === texte);
    if (i >= 0) notifications.splice(i, 1);
    notifications.push({ id: 'auto|' + nouvelId(), regle, nom, texte, le: horloge() });
    if (notifications.length > NOTIFICATIONS) notifications.shift();
  }
  // Forme de core/alertes.mjs, de la plus ancienne à la plus récente
  const notificationsActives = () => notifications.filter((n) => horloge() - n.le <= BANDEAU_MS).map(({ id, nom, texte, le }) => ({ id, type: 'automatisation', nom, texte, le }));

  // Une action -> liste d'échecs (texte) ; erreur levée = échec de l'action
  async function uneAction(a, run) {
    const A = await actions();
    if (a.type === 'delai') {
      await new Promise((ok) => { const annuler = minuterie(ok, a.s * 1000); run.annuler = () => { annuler(); ok(); }; });
      run.annuler = null;
      return [];
    }
    if (a.type === 'automatisation') { activer(a.id, a.actif, 'automatisation'); return []; }
    if (a.type === 'bandeau') { bandeau(a.texte, run.id); return []; }
    if (a.type === 'notification') { notifier(a.texte, run.id, run.nom); return []; }
    return (await A[a.type](a)) || [];
  }
  // Suite d'actions d'une règle (Alors, Sinon ou lancement à la main) ; une action en échec n'arrête pas la suite (comme Tuya)
  async function jouer(r, quoi) {
    const prec = runs.get(r.id);
    if (prec) {
      if (r.execution !== 'redemarrer') { noter({ regle: r.id, nom: r.nom, quoi, resultat: 'ignoree', echecs: ['actions encore en cours'] }); return; }
      prec.stop = true; if (prec.annuler) prec.annuler();
    }
    const run = { id: r.id, nom: r.nom, stop: false, annuler: null };
    runs.set(r.id, run);
    const echecs = [];
    const suite = quoi === 'sinon' ? r.sinon || [] : r.alors;
    try {
      for (let i = 0; i < suite.length && !run.stop; i++) {
        try { (await uneAction(suite[i], run)).forEach((m) => echecs.push(String(m).slice(0, 160))); }
        catch (e) { echecs.push('action ' + (i + 1) + ' : ' + (e instanceof HttpError ? e.message : e && e.code === 'FILE_OCCUPEE' ? 'commande non envoyée : file occupée' : 'commande non reçue')); }
      }
    } finally { if (runs.get(r.id) === run) runs.delete(r.id); }
    const resultat = run.stop ? 'interrompue' : !echecs.length ? 'ok' : echecs.length < suite.length ? 'partiel' : 'echec';
    noter({ regle: r.id, nom: r.nom, quoi, resultat, ...(echecs.length ? { echecs: echecs.slice(0, 10) } : {}) });
    log('automatisation : ' + quoi + ' (' + suite.length + ' action(s), ' + echecs.length + ' échec(s))');
  }

  // Une évaluation de toutes les règles actives sur un même instantané
  async function evaluer() {
    if (enCours) { encore = true; return; }
    enCours = true;
    try {
      const f = lire(), regles = actives(f);
      const sig = regles.map((r) => r.id + JSON.stringify(r.quand) + JSON.stringify(r.plages || r.plage || null)).join('|');
      if (sig !== signature) { // règle changée : sa mémoire est oubliée (nouvelle référence)
        const garder = new Map(regles.map((r) => [r.id, r.id + JSON.stringify(r.quand) + JSON.stringify(r.plages || r.plage || null)]));
        for (const id of [...mems.keys()]) if (!garder.has(id) || mems.get(id).sig !== garder.get(id)) mems.delete(id);
        signature = sig;
      }
      besoin = besoinDe(regles);
      if (!regles.length) { dernierInst = null; return; }
      const lus = new Set(sales); sales.clear();
      const inst = await instantane(besoin, false, lus, horloge);
      const A = await actions();
      try { inst.animations = A.animationsEnCours ? A.animationsEnCours() : inst.animations; } catch (e) { /* inconnu */ }
      dernierInst = inst;
      const t = horloge(), maintenant = new Date(t);
      for (const r of regles) {
        const sig1 = r.id + JSON.stringify(r.quand) + JSON.stringify(r.plages || r.plage || null);
        if (!mems.has(r.id)) mems.set(r.id, { sig: sig1 });
        const m = mems.get(r.id);
        let ev;
        try { ev = evaluerRegle(r, inst, m, t, maintenant); erreurs.delete(r.id); }
        catch (e) { erreurs.set(r.id, 'erreur d\'évaluation'); m.resultat = null; continue; }
        m.vue = ev;
        if (!ev.declencher) continue;
        if (ev.declencher === 'alors') {
          const em = emballee((recents.get(r.id) || []).concat(t), t);
          recents.set(r.id, em.liste);
          if (em.emballee) {
            suspendues.set(r.id, new Date(t).toISOString());
            bandeau('« ' + r.nom + ' » suspendue : plus de 10 déclenchements en 10 minutes.', r.id);
            noter({ regle: r.id, nom: r.nom, quoi: 'alors', resultat: 'suspendue' });
            log('automatisation suspendue (emballement)');
            continue;
          }
        }
        jouer(r, ev.declencher).catch(() => { /* noté */ });
      }
    } catch (e) {
      log('automatisations : évaluation impossible');
    } finally {
      enCours = false;
      if (encore) { encore = false; evaluer(); }
    }
  }
  // Changement poussé par une source citée (élément cité, ou élément inconnu) : évaluation dans les 300 ms, sur une lecture fraîche de cette source
  function surSignal(id, element) {
    if (!besoin.adaptateurs.includes(id) || (element && !besoin.elements.includes(element))) return;
    sales.add(id);
    if (!regroupe) regroupe = minuterie(() => { regroupe = null; evaluer(); }, REGROUPER);
  }
  function planifier(ms) { if (boucle) boucle(); boucle = minuterie(() => { boucle = null; evaluer().finally(() => planifier(PAS)); }, ms); }

  // Activer ou désactiver une règle (route, ou action d'une autre règle) ; réactiver lève la suspension
  function activer(id, actif, par = 'utilisateur') {
    const f = lire();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    const r = f.regles.find((x) => x.id === id);
    if (!r) throw new HttpError(404, 'Automatisation introuvable.');
    suspendues.delete(id); recents.delete(id);
    if (!actif) arreterRegle(id);
    if (r.actif !== actif) { r.actif = actif; ecrire({ actif: f.actif, regles: f.regles }); }
    if (par !== 'utilisateur') log('automatisation ' + (actif ? 'activée' : 'désactivée') + ' par une autre');
    return r;
  }
  function arreterRegle(id) { const run = runs.get(id); if (run) { run.stop = true; if (run.annuler) run.annuler(); } mems.delete(id); }

  // État rendu au client : règle + {resultat, conditions, en_cours, suspendue, erreur, dernier}
  function etat(r) {
    const m = mems.get(r.id), h = historique.find((x) => x.regle === r.id);
    return {
      ...r,
      etat: {
        resultat: m && m.vue ? m.vue.resultat : null, conditions: m && m.vue ? m.vue.conditions : [],
        en_cours: runs.has(r.id), ...(suspendues.has(r.id) ? { suspendue: suspendues.get(r.id) } : {}), ...(erreurs.has(r.id) ? { erreur: erreurs.get(r.id) } : {}),
        ...(h ? { dernier: { le: h.le, quoi: h.quoi, resultat: h.resultat } } : {}),
      },
    };
  }
  function public_() {
    const f = lire();
    return {
      actif: f.actif, regles: f.regles.map(etat), bandeaux: bandeauxActifs(), limites: { regles: LIMITES.regles, conditions: LIMITES.conditions, actions: LIMITES.actions },
      ...(f.lisible ? {} : { lisible: false, motif: ILLISIBLE }), time: new Date(horloge()).toISOString(),
    };
  }
  function modifiables() { const f = lire(); if (!f.lisible) throw new HttpError(409, ILLISIBLE); return f; }

  return {
    demarrer() { if (!boucle) planifier(PREMIER); if (!arret) arret = (d.surChangement || surChangement)(surSignal); },
    arreter() { if (boucle) boucle(); boucle = null; if (arret) arret(); arret = null; for (const id of [...runs.keys()]) arreterRegle(id); },
    signal: surSignal,
    evaluer, public: public_, historique: () => historique.map((h) => ({ ...h })),
    creer(b) {
      const f = modifiables();
      if (f.regles.length >= LIMITES.regles) throw new HttpError(400, 'Maximum ' + LIMITES.regles + ' automatisations.');
      const r = { id: nouvelId(), ...valider(b), cree_le: new Date(horloge()).toISOString() };
      f.regles.push(r); ecrire({ actif: f.actif, regles: f.regles });
      log('automatisation créée (' + f.regles.length + ' en tout)');
      return r;
    },
    modifier(id, b) {
      const f = modifiables(), i = f.regles.findIndex((x) => x.id === id);
      if (i < 0) throw new HttpError(404, 'Automatisation introuvable.');
      const r = { id, ...valider(b), cree_le: f.regles[i].cree_le, change_le: new Date(horloge()).toISOString() };
      arreterRegle(id); suspendues.delete(id); recents.delete(id);
      f.regles[i] = r; ecrire({ actif: f.actif, regles: f.regles });
      return r;
    },
    // V2.6 etape zones-ha : regles dont une action commande la piece -> [{id, nom}] ; piece locale devenue une piece du hub : actions reprises sous son nouvel identifiant
    visant(piece) { return lire().regles.filter((r) => [...r.alors, ...(r.sinon || [])].some((a) => a.type === 'piece' && a.piece === piece)).map((r) => ({ id: r.id, nom: r.nom })); },
    remplacerPiece(ancien, nouveau) {
      const f = modifiables();
      let n = 0;
      for (const r of f.regles) for (const a of [...r.alors, ...(r.sinon || [])]) if (a.type === 'piece' && a.piece === ancien) { a.piece = nouveau; n++; }
      if (n) ecrire({ actif: f.actif, regles: f.regles });
      return n;
    },
    supprimer(id) {
      const f = modifiables(), i = f.regles.findIndex((x) => x.id === id);
      if (i < 0) throw new HttpError(404, 'Automatisation introuvable.');
      arreterRegle(id); suspendues.delete(id); recents.delete(id);
      f.regles.splice(i, 1); ecrire({ actif: f.actif, regles: f.regles });
    },
    activer: (id, actif) => { modifiables(); return activer(id, actif); },
    general(actif) {
      const f = modifiables();
      if (!actif) for (const id of [...runs.keys()]) arreterRegle(id);
      if (f.actif !== actif) { ecrire({ actif, regles: f.regles }); log('automatisations : ' + (actif ? 'ON' : 'OFF')); }
    },
    // Lancement à la main (comme Tap-to-Run) : « Alors » sans les conditions ; attend la fin de la suite (délais compris : 5 h au plus)
    async lancer(id) {
      const f = lire(), b = f.regles.find((x) => x.id === id);
      if (!b) throw new HttpError(404, 'Automatisation introuvable.');
      const r = regleValide(b);
      if (!r) throw new HttpError(409, 'Automatisation invalide : modifiez-la.');
      jouer(r, 'manuel').catch(() => { /* noté */ });
      return { lancee: true };
    },
    // Test : évalue maintenant sur une lecture fraîche, condition par condition, sans agir ni toucher la mémoire de la règle
    async tester(id) {
      const f = lire(), b = f.regles.find((x) => x.id === id);
      if (!b) throw new HttpError(404, 'Automatisation introuvable.');
      const r = regleValide(b);
      if (!r) throw new HttpError(409, 'Automatisation invalide : modifiez-la.');
      const inst = await instantane(besoinDe([r]), true, new Set(), horloge); // lecture fraîche
      const t = horloge(), copie = JSON.parse(JSON.stringify(mems.get(id) || {}));
      const ev = evaluerRegle(r, inst, copie, t, new Date(t));
      return { resultat: ev.resultat, conditions: ev.conditions.map((x, i) => ({ etat: x, valeur: copie.conditions[i] ? copie.conditions[i].valeur : undefined })) };
    },
    fermerBandeau(id) { const i = bandeaux.findIndex((b) => b.id === id); if (i >= 0) bandeaux.splice(i, 1); return bandeauxActifs(); },
    notifications: notificationsActives,
    _etat: () => ({ mems, runs, suspendues, dernierInst }),
  };
}

let inst = null;
export const moteur = () => inst || (inst = creerMoteur());
// FIN
