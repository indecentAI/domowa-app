// @zone cameras | Surveillance bébé (demande du 22/12) : écoute en permanence le son des caméras choisies (sortie PCM du flux partagé, diffusion.mjs), y cherche un pleur (pleurs-fil.mjs, rien ne sort de l'appareil) et tient les alertes que le client affiche et fait sonner. Une surveillance qui n'entend plus rien (caméra, flux ou analyse en panne) devient elle-même une alerte. Règle « Surveillance bébé » de .claude/rules/cameras.md. creerSurveillance(dépendances remplaçables) : essais banc/unitaires/surveillance.test.mjs.
import { Worker } from 'node:worker_threads';
import { HttpError } from '../../core/http.mjs';
import { FENETRE, FREQ } from './pleurs-modele.mjs';

export const FICHIER = 'surveillance-bebe.json';
export const ILLISIBLE = 'Fichier surveillance-bebe.json illisible sur le serveur : rien n\'a été enregistré.';
export const MAX_SURVEILLEES = 2;
export const SEUIL = 0.3; // score d'une fenêtre de 0,975 s à partir duquel elle compte comme un pleur
export const FENETRES = 2, SUR_MS = 8000; // pleur annoncé : 2 fenêtres en 8 s
const BRUIT_MIN = 0.001; // niveau (0 à 1) sous lequel une fenêtre n'est pas analysée (silence)
export const COUPURE_MS = 30000; // aucun son analysé depuis 30 s : alerte « interrompue »
export const REPOS_MS = 120000; // pleur toujours présent 2 min après « OK » : nouvelle alerte
const PLEURE_MS = 20000; // état « Pleurs » affiché jusqu'à 20 s après la dernière détection
const MUET_MS = 300000; // silence numérique absolu depuis 5 min : micro sans doute coupé (signalé, sans alerte)
const BLOQUE_MS = 20000, PAS_MS = 5000, REPRISE_MAX_MS = 30000;
const MOTIFS = { flux: 'Aucun son reçu de la caméra.', son: 'Cette caméra n\'envoie pas de son.', analyse: 'L\'analyse du son ne répond pas.', secret: 'Identifiants de la caméra absents.', camera: 'Caméra introuvable dans la liste des caméras.' };

// Analyse dans un fil séparé : analyser(son) -> Promise<{score, ms}> ; un fil en panne est relancé à la demande suivante.
export function creerAnalyseur(journal) {
  let fil = null, n = 0, panneLe = -Infinity;
  const attentes = new Map();
  const perdre = (f) => { if (fil !== f) return; fil = null; panneLe = Date.now(); for (const a of attentes.values()) a.reject(new Error('analyse arrêtée')); attentes.clear(); };
  function ouvrir() {
    const f = new Worker(new URL('./pleurs-fil.mjs', import.meta.url));
    fil = f;
    f.on('message', (m) => {
      if (m.pret) { journal('surveillance bébé : analyse prête' + (m.simd ? '' : ' (calcul lent : SIMD absent)')); return; }
      const a = attentes.get(m.n); attentes.delete(m.n);
      if (a) { if (m.erreur) a.reject(new Error('analyse en échec')); else a.resolve(m); }
    });
    f.on('error', (e) => { journal('surveillance bébé : analyse en panne', String((e && e.code) || (e && e.name))); perdre(f); });
    f.on('exit', () => perdre(f));
    f.unref();
  }
  return {
    analyser(son) {
      if (!fil && Date.now() - panneLe < 10000) return Promise.reject(new Error('analyse en panne')); // relance espacée de 10 s
      if (!fil) ouvrir();
      return new Promise((resolve, reject) => { const k = ++n; attentes.set(k, { resolve, reject }); fil.postMessage({ n: k, son }, [son.buffer]); });
    },
    fermer() { const f = fil; if (f) { perdre(f); panneLe = -Infinity; f.terminate(); } },
  };
}

// lire() -> {ids: [], lisible} ; ecrire(ids) ; camera(id) -> {id, nom, cam, sec} | null ; diffusions.surveiller(cam, sec, fn) / relacher(id) ; analyseur ; horloge() ; minuterie(fn, ms)
export function creerSurveillance({ lire, ecrire, camera, diffusions, analyseur, journal, horloge = Date.now, minuterie = (fn, ms) => setInterval(fn, ms).unref() }) {
  const suivies = new Map(); // id caméra -> suivi
  const alertes = []; // {id, camera, type: pleurs|coupure, le, motif?}
  let boucle = null, numero = 0;

  const alerteDe = (id, type) => alertes.find((a) => a.camera === id && a.type === type);
  const retirer = (id, type) => { for (let i = alertes.length - 1; i >= 0; i--) if (alertes[i].camera === id && (!type || alertes[i].type === type)) alertes.splice(i, 1); };
  function alerter(s, type, motif) {
    const a = alerteDe(s.id, type);
    if (a) { a.motif = motif; return; }
    alertes.push({ id: horloge().toString(36) + '-' + (++numero), camera: s.id, type, le: horloge(), motif });
    journal('surveillance bébé', s.id, type === 'pleurs' ? ': pleurs entendus' : ': interrompue (' + motif + ')');
  }

  function vivante(s, t) { // une fenêtre de son est arrivée jusqu'au bout (analysée, ou silence)
    s.vuLe = t; s.motif = null;
    if (s.coupee) { s.coupee = false; journal('surveillance bébé', s.id, ': reprise'); }
    s.coupureVue = false;
    retirer(s.id, 'coupure');
  }
  function noter(s, score, t) {
    if (score < SEUIL) return;
    s.pics = s.pics.filter((x) => t - x < SUR_MS); s.pics.push(t);
    if (s.pics.length < FENETRES) return;
    s.pleureLe = t;
    if (!alerteDe(s.id, 'pleurs') && t >= s.reposJusque) alerter(s, 'pleurs', null);
  }
  function fenetre(s, son) {
    let e = 0, max = 0;
    for (const x of son) { e += x * x; if (x > max) max = x; else if (-x > max) max = -x; }
    const t = horloge(), niveau = Math.sqrt(e / son.length);
    s.niveau = niveau;
    if (max > 0.0001 || !s.bruitLe) s.bruitLe = t;
    if (niveau < BRUIT_MIN) { if (!s.occupe) vivante(s, t); return; }
    if (s.occupe) { // machine trop lente : la fenêtre suivante sera analysée (jamais de file qui s'allonge) ; analyse bloquée depuis 20 s : fil relancé
      s.sautees++; s.motif = MOTIFS.analyse;
      if (t - s.occupeLe > BLOQUE_MS) analyseur.fermer();
      return;
    }
    s.occupe = true; s.occupeLe = t;
    analyseur.analyser(son).then((r) => { s.occupe = false; if (suivies.get(s.id) !== s) return; s.analysees++; vivante(s, horloge()); noter(s, r.score, t); },
      () => { s.occupe = false; s.motif = MOTIFS.analyse; });
  }
  function recevoir(s, d) { // PCM 16 bits, 16 kHz, mono ; un échantillon peut être coupé entre deux morceaux
    let b = s.reste ? Buffer.concat([s.reste, d]) : d;
    s.reste = b.length % 2 ? b.subarray(b.length - 1) : null;
    for (let i = 0; i + 1 < b.length; i += 2) {
      s.son[s.n++] = b.readInt16LE(i) / 32768;
      if (s.n === FENETRE) { const w = s.son; s.son = new Float32Array(FENETRE); s.n = 0; fenetre(s, w); }
    }
  }

  async function brancher(s) {
    if (s.branchement || horloge() < s.essaiLe) return;
    const c = camera(s.id);
    if (!c || !c.sec) { s.motif = c ? MOTIFS.secret : MOTIFS.camera; return; }
    s.branchement = true;
    s.attente = Math.min(s.attente ? s.attente * 2 : PAS_MS, REPRISE_MAX_MS);
    s.essaiLe = horloge() + s.attente;
    s.n = 0; s.reste = null;
    try {
      await diffusions.surveiller(c.cam, c.sec, (d, fin) => {
        if (suivies.get(s.id) !== s) return;
        if (fin) { s.motif = fin === 'sans son' ? MOTIFS.son : MOTIFS.flux; return; }
        s.attente = 0;
        recevoir(s, d);
      });
    } catch (e) { s.motif = MOTIFS.flux; }
    s.branchement = false;
    if (!suivies.has(s.id)) diffusions.relacher(s.id); // désactivée pendant le branchement
  }
  function pas() {
    for (const s of [...suivies.values()]) {
      if (!camera(s.id)) { const f = lire(); if (f.lisible && !f.ids.includes(s.id)) { oublier(s.id); continue; } } // réinitialisation ; liste des caméras illisible : alerte, jamais un arrêt en silence
      if (!diffusions.ecoutee(s.id)) brancher(s);
      if (horloge() - s.vuLe > COUPURE_MS) {
        s.coupee = true;
        if (!s.coupureVue) alerter(s, 'coupure', s.motif || MOTIFS.flux);
      }
    }
  }
  function suivre(id) {
    if (suivies.has(id)) return;
    const t = horloge();
    const s = { id, depuis: t, vuLe: t, son: new Float32Array(FENETRE), n: 0, reste: null, occupe: false, occupeLe: 0, analysees: 0, sautees: 0, niveau: 0, bruitLe: 0, pics: [], pleureLe: 0, reposJusque: 0, coupee: false, coupureVue: false, motif: null, branchement: false, attente: 0, essaiLe: 0 };
    suivies.set(id, s);
    if (!boucle) boucle = minuterie(pas, PAS_MS);
    brancher(s);
  }
  function oublier(id) {
    if (!suivies.delete(id)) return;
    retirer(id);
    diffusions.relacher(id);
    if (!suivies.size) { clearInterval(boucle); boucle = null; analyseur.fermer(); }
  }
  function etatDe(s) {
    const t = horloge(), c = camera(s.id);
    const etat = s.coupee ? 'interrompue' : t - s.pleureLe < PLEURE_MS && s.pleureLe ? 'pleurs' : s.vuLe > s.depuis ? 'ecoute' : 'demarrage';
    const o = { id: s.id, nom: c ? c.nom : s.id, etat, motif: s.coupee ? s.motif || MOTIFS.flux : null, depuis: s.depuis };
    if (etat === 'ecoute' && s.bruitLe && t - s.bruitLe > MUET_MS) o.muet = true;
    if (s.analysees + s.sautees >= 20 && s.sautees > s.analysees) o.lent = true;
    return o;
  }

  return {
    // Au démarrage du serveur : reprend les surveillances enregistrées (une panne ou un redémarrage ne les coupe pas en silence).
    demarrer() { const f = lire(); for (const id of f.ids.slice(0, MAX_SURVEILLEES)) suivre(id); },
    regler(id, actif) {
      const f = lire();
      if (!f.lisible) throw new HttpError(409, ILLISIBLE);
      const ids = f.ids.filter((x) => x !== id && camera(x));
      if (actif) {
        if (ids.length >= MAX_SURVEILLEES) throw new HttpError(409, MAX_SURVEILLEES + ' caméras surveillées au plus.');
        ids.push(id);
      }
      ecrire(ids);
      if (actif) suivre(id); else oublier(id);
      journal('surveillance bébé', id, actif ? 'ON' : 'OFF');
    },
    oublier(id) { // caméra supprimée
      const f = lire();
      if (f.lisible && f.ids.includes(id)) ecrire(f.ids.filter((x) => x !== id));
      oublier(id);
    },
    vu(ida) { // « OK » : pour tous les appareils
      const a = alertes.find((x) => x.id === ida), s = a && suivies.get(a.camera);
      if (!a) return;
      retirer(a.camera, a.type);
      if (s && a.type === 'pleurs') s.reposJusque = horloge() + REPOS_MS;
      if (s && a.type === 'coupure') s.coupureVue = true;
    },
    etat() {
      const f = lire();
      const r = { cameras: [...suivies.values()].map(etatDe), alertes: alertes.map((a) => { const c = camera(a.camera); return { id: a.id, camera: a.camera, nom: c ? c.nom : a.camera, type: a.type, le: a.le, motif: a.motif }; }) };
      return f.lisible ? r : Object.assign(r, { lisible: false, motif: ILLISIBLE });
    },
    pas,
  };
}
// FIN
