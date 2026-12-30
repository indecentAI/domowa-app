// @zone distribution | Mise a jour depuis l'application (V1.8) : GET /api/maj (version installee, version disponible, dernier resultat), POST /api/maj/verifier, /api/maj/appliquer, /api/maj/retour. Tout passe par maj.sh (info, application sans question, retour) : meme controle, meme retour automatique qu'en terminal.
// @ts-check (qualite 2026-11-28 : contrat verifie par tsc --checkJs, banc/LISEZMOI.md « Typage »)
// Reseau : seule la lecture du depot de distribution par git (maj.sh info ; exception ecrite dans CLAUDE.md) ; au plus une par minute a la demande, et une par 24 h a la
// lecture de GET /api/maj, ou tant qu'une application Android attend les notifications (etape notifications). Rien n'est applique sans POST /appliquer confirme. gere_par : application (clone Git avec maj.sh),
// home_assistant (DOMOWA_GERE_PAR : Home Assistant met l'image a jour, a la demande de Domowa : modules/maj-homeassistant.mjs, etape maj-ha), aucun (dossier qui n'est pas un clone).
import fs from 'node:fs';
import path from 'node:path';
import { execFile, spawn } from 'node:child_process';
import { HttpError } from '../core/http.mjs';
import { DIR, log } from '../core/outils.mjs';
import { declarerAlertes, signalerAlertes } from '../core/alertes.mjs';
import { toutArreter } from './animations-moteur.mjs';
import { verrou } from './pieces-creation.mjs';
import { appairageEnCours } from './hubs.mjs';
import { creerMajHA } from './maj-homeassistant.mjs';

/** @typedef {{on: (evenement: string, fn: (...a: any[]) => void) => unknown, unref?: () => void}} Processus */
/**
 * Dependances remplacables (essais : banc/unitaires/maj.test.mjs) ; absentes : celles du serveur.
 * @typedef {object} DependancesMaj
 * @property {string} [dir] dossier de l'application
 * @property {Record<string, string | undefined>} [env] environnement (DOMOWA_GERE_PAR, DOMOWA_ETIQUETTE)
 * @property {() => number} [horloge]
 * @property {(...parts: string[]) => void} [journal]
 * @property {() => string | null} [occupe] operation du serveur en cours : message du refus, sinon null
 * @property {(motif: string) => unknown} [arreterAnimations]
 * @property {(args: string[], plus: Record<string, string>, ms: number) => Promise<string | null>} [executer] bash, sortie ou null en echec
 * @property {(args: string[], plus: Record<string, string>, fd: number | 'ignore') => Processus} [detacher] maj.sh detache
 * @property {any} [ha] mise a jour par Home Assistant (creerMajHA)
 */
/**
 * Etat rendu par GET /api/maj (champs principaux ; d'autres peuvent s'ajouter).
 * @typedef {{installee: any, disponible: any, etat: string, motif: string | null, gere_par: string, canal: any, retour: any, dernier: any, verifie_le: string | null, verification: boolean, time: string, [cle: string]: any}} EtatMaj
 */
/**
 * @typedef {object} Maj
 * @property {() => Promise<EtatMaj>} etat
 * @property {() => boolean} enCours mise a jour lancee depuis l'application, pas encore finie
 * @property {() => Promise<EtatMaj>} verifier lecture du depot au plus une fois par minute
 * @property {(b: any) => Promise<EtatMaj>} appliquer {confirm: true, cle}
 * @property {(b: any) => Promise<EtatMaj>} retour {confirm: true}
 * @property {(b: any) => Promise<EtatMaj>} essai {actif: boolean} : canal d'essai
 */

const JOUR = 24 * 3600 * 1000, MINUTE = 60 * 1000, DUREE_MAX = 5 * MINUTE;
const ETIQUETTE = /^v(\d+\.\d+)-(\d+)(?:-essai(\d+))?$/; // etape essais-serveur : -essai<k> (version d'essai, lue seulement apres « maj.sh essai on »)
const ETAPES = ['mise_en_place', 'dependances', 'controle']; // V2.3 : etape en echec d'un retour automatique (maj.sh, maj-resultat.json)

// gere_par d'un dossier : application (clone Git avec maj.sh), home_assistant (DOMOWA_GERE_PAR), aucun (V2.3 : aussi un clone du banc, banc/ present : git pull)
export const estBanc = (dir = DIR) => fs.existsSync(path.join(dir, 'banc'));
export const gerePar = (dir = DIR, env = process.env) => (env.DOMOWA_GERE_PAR === 'home_assistant' ? 'home_assistant'
  : (fs.existsSync(path.join(dir, '.git')) && fs.existsSync(path.join(dir, 'maj.sh')) && !estBanc(dir) ? 'application' : 'aucun'));

// Nom d'une version écrit par maj.sh en ASCII (« V2.3 revision 3 ») -> « V2.3 révision 3 », comme lireEtiquette (V2.3 révision 4)
export const lisible = (t) => String(t).replace(/ revision (\d+)/g, ' révision $1');
// « v1.8-2 » -> {version: '1.8', revision: 2, nom: 'V1.8 révision 2'} ; « v2.6-7-essai2 » -> {..., essai: 2, nom: 'V2.6 révision 7 essai 2'} ; autre : null
export function lireEtiquette(e) {
  const m = ETIQUETTE.exec(String(e || ''));
  if (!m) return null;
  const revision = Number(m[2]);
  const o = { version: m[1], revision, nom: 'V' + m[1] + (revision > 1 ? ' révision ' + revision : '') };
  if (m[3]) { o.essai = Number(m[3]); o.nom += ' essai ' + o.essai; }
  return o;
}
// Sortie de « maj.sh info » : lignes cle=valeur (cles en minuscules ; le reste est ignore)
export function lireInfo(txt) {
  const o = {};
  for (const l of String(txt || '').split('\n')) { const m = /^([a-z_]{1,20})=(.*)$/.exec(l); if (m) o[m[1]] = m[2].trim(); }
  return o;
}
// Nouveautes : premiere section « ## » d'HISTORIQUE.md (12 lignes de 300 caracteres au plus)
export function lireNotes(txt) {
  const out = []; let dans = false;
  for (const l of String(txt || '').split('\n')) {
    if (l.startsWith('## ')) { if (dans) break; dans = true; out.push(l.slice(3).trim()); continue; }
    if (dans && l.startsWith('- ')) out.push(l.slice(2).trim());
  }
  return out.slice(0, 12).map((l) => (l.length > 300 ? l.slice(0, 297) + '…' : l));
}

// Operation sur les pieces ou appairage de hub en cours : message du refus, sinon null
function occupeServeur() {
  if (appairageEnCours()) return 'Un appairage de hub est en cours : réessayer ensuite.';
  if (verrou.pris) return 'Une opération sur les pièces est en cours : réessayer ensuite.';
  return null;
}

// Jeton donne par le Superviseur au conteneur (config.yaml : homeassistant_api) : garde en memoire ici, retire de l'environnement (jamais transmis a ffmpeg, bash...)
function jetonHA(env) {
  const j = env.DOMOWA_GERE_PAR === 'home_assistant' ? env.SUPERVISOR_TOKEN : '';
  delete env.SUPERVISOR_TOKEN; delete env.HASSIO_TOKEN;
  return j || '';
}

// Qualite 2026-11-13 : etat, limites de lecture et refus regroupes dans creerMaj (dependances remplacables : dossier, environnement, horloge,
// lancement de maj.sh, processus detache, serveur occupe, arret des animations, journal), essayes sans reseau ni maj.sh (banc/unitaires/maj.test.mjs).
// executer(args, env, ms) -> sortie (texte) ou null en echec ; detacher(args, env, fd) -> processus (evenements error et exit, unref).
/** @param {DependancesMaj} [d] @returns {Maj} */
export function creerMaj(d = {}) {
  const dir = d.dir || DIR, env = d.env || process.env, horloge = d.horloge || Date.now;
  const journal = d.journal || log, occupe = d.occupe || occupeServeur, arreterAnimations = d.arreterAnimations || toutArreter;
  const executer = d.executer || ((args, plus, ms) => new Promise((resolve) => {
    execFile('bash', args, { cwd: dir, env: { ...process.env, ...plus }, timeout: ms, maxBuffer: 256 * 1024 }, (e, out) => resolve(e ? null : String(out)));
  }));
  const detacher = d.detacher || ((args, plus, fd) => spawn('bash', args, { cwd: dir, detached: true, stdio: ['ignore', fd, fd], env: { ...process.env, ...plus } }));
  const SAUV = path.join(dir, 'sauvegardes'), RESULTAT = path.join(SAUV, 'maj-resultat.json'), SORTIE = path.join(SAUV, 'maj-dernier.txt');
  const maintenant = () => new Date(horloge()).toISOString();
  const par = () => gerePar(dir, env);
  const ha = d.ha || creerMajHA({ sauv: SAUV, installee: () => String(env.DOMOWA_ETIQUETTE || ''), jeton: jetonHA(env), socket: par() === 'home_assistant' ? env.SUPERVISOR_SOCKET : '', horloge, journal });
  const git = (args) => executer(['-c', 'git "$@"', 'git', ...args], { GIT_PAGER: 'cat', GIT_TERMINAL_PROMPT: '0' }, 10000);

  let reseau = null;      // derniere lecture du depot : {le (ms), info}
  let lecture = null;     // lecture en cours (promesse)
  let operation = null;   // {quoi: appliquer|retour, debut (ms)}
  let echec = null;       // derniere operation finie sans redemarrage : {message, le}
  let derniereDemande = null; // derniere verification demandee (ms) : une par minute au plus
  const enCours = () => (operation && horloge() - operation.debut < DUREE_MAX) || ha.enCours();

  function lireReseau() {
    if (!lecture) {
      lecture = executer(['maj.sh', 'info'], {}, 45000).then((out) => {
        reseau = { le: horloge(), info: out === null ? { joignable: 'non' } : lireInfo(out) };
        return reseau;
      }).finally(() => { lecture = null; });
    }
    return lecture;
  }

  function dernier() {
    try {
      const r = JSON.parse(fs.readFileSync(RESULTAT, 'utf8'));
      if (r && typeof r === 'object' && ['ok', 'retour_auto', 'echec'].includes(r.resultat)) {
        const d = { de: lisible(String(r.de || '').slice(0, 120)), vers: lisible(String(r.vers || '').slice(0, 120)), resultat: r.resultat, le: String(r.le || '').slice(0, 30) };
        if (ETAPES.includes(r.etape)) d.etape = r.etape; // V2.3 : etape du retour automatique (maj.sh)
        return d;
      }
    } catch { /* absent ou illisible : aucun resultat */ }
    return null;
  }

  async function etat() {
    const gere = par();
    const base = { installee: null, disponible: null, etat: 'inconnu', motif: null, gere_par: gere, canal: null, essai: false, ici: gere === 'application', retour: null, dernier: null, verifie_le: null, verification: false, time: maintenant() };
    let version = '';
    try { version = fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(); } catch { /* sans VERSION */ }
    base.installee = { version, revision: null, nom: 'V' + version };
    if (gere !== 'application') {
      if (gere === 'home_assistant') base.installee = lireEtiquette(env.DOMOWA_ETIQUETTE) || base.installee; // etiquette de l'image (domo-wa/Dockerfile)
      if (gere === 'home_assistant' && ha.possible()) { await ha.etat(base, { lireEtiquette, lireNotes }); base.dernier = base.dernier || dernier(); return base; }
      base.motif = gere === 'home_assistant' ? 'Cette installation se met à jour dans Home Assistant.'
        : estBanc(dir) ? 'Clone du banc : utilisez git pull.' : 'Cette installation n\'est pas un clone du dépôt : mise à jour à la main.';
      return base;
    }
    const local = lireInfo(await executer(['maj.sh', 'info'], { INFO_SANS_RESEAU: '1' }, 10000));
    base.canal = local.canal === 'public' ? 'public' : 'prive';
    base.essai = base.canal === 'public' && local.essai === 'oui';
    const e = lireEtiquette(local.installee);
    if (e) base.installee = e; else if (local.commit) base.installee.nom += ' (étape ' + local.commit.slice(0, 7) + ')';
    if (local.retour) base.retour = { nom: lisible((local.retour_nom || local.retour.slice(0, 7)).slice(0, 120)) };
    base.dernier = dernier();
    if (echec) base.dernier = { de: '', vers: '', resultat: 'echec', message: echec.message, le: echec.le };
    if (enCours()) { base.etat = 'en_cours'; return base; }
    operation = null;
    if (!reseau || horloge() - reseau.le > JOUR) { lireReseau(); base.verification = true; }
    if (!reseau) return base;
    if (reseau.info.commit && reseau.info.commit !== local.commit) { reseau = null; lireReseau(); base.verification = true; return base; } // lu pour une autre version installee
    const i = reseau.info;
    base.verifie_le = new Date(reseau.le).toISOString();
    if (i.joignable !== 'oui') { base.motif = 'Dépôt injoignable (Internet ?).'; return base; }
    if (!i.disponible) {
      if (i.motif === 'suite') { base.motif = 'La version publiée ne prolonge pas la version installée.'; return base; }
      base.etat = 'a_jour'; return base;
    }
    if (i.signature === 'ko') { base.motif = 'Signature de la version publiée invalide : version refusée.'; return base; }
    const dispo = lireEtiquette(i.disponible);
    let notes = [];
    if (dispo) notes = lireNotes(await git(['show', i.disponible + ':HISTORIQUE.md']));
    else notes = String(await git(['log', '--reverse', '--format=%s', 'HEAD..' + i.cible]) || '').split('\n').filter(Boolean).slice(0, 12).map((l) => l.slice(0, 300));
    base.disponible = dispo ? { ...dispo, cle: i.disponible, notes } : { version, revision: null, nom: i.disponible + ' étape(s) du dépôt de travail', cle: i.cible, notes };
    base.etat = 'disponible';
    if (local.propre === 'non') base.motif = 'Des fichiers ont été modifiés à la main : mise à jour impossible (./maj.sh en terminal).';
    return base;
  }

  const parHA = () => par() === 'home_assistant' && ha.possible();
  function libre(application) {
    if (par() !== 'application' && (application || !parHA())) throw new HttpError(409, 'Cette installation ne se met pas à jour depuis l\'application.');
    if (enCours()) throw new HttpError(409, 'Une mise à jour est déjà en cours.');
    const motif = occupe();
    if (motif) throw new HttpError(409, motif);
  }

  // maj.sh detache : il arrete ce serveur, applique, controle, redemarre (retour automatique si echec) ; sortie dans sauvegardes/maj-dernier.txt
  function demarrer(quoi, args, plus) {
    fs.mkdirSync(SAUV, { recursive: true, mode: 0o700 });
    arreterAnimations('mise à jour');
    echec = null;
    const fd = fs.openSync(SORTIE, 'w', 0o600);
    const p = detacher(['maj.sh', ...args], { MAJ_OUI: '1', MAJ_DEPUIS_APPLICATION: '1', MAJ_PID: String(process.pid), ...plus }, fd);
    fs.closeSync(fd);
    const op = { quoi, debut: horloge() };
    operation = op;
    journal('mise à jour :', quoi, 'lancée');
    p.on('error', () => { if (operation === op) operation = null; echec = { message: 'Lancement impossible (bash absent ?).', le: maintenant() }; });
    p.on('exit', (code) => { // encore en vie ici : maj.sh n'a pas redemarre le serveur (refus avant tout changement, ou rien a faire)
      if (operation === op) operation = null;
      reseau = null;
      let msg = '';
      try { msg = (fs.readFileSync(SORTIE, 'utf8').split('\n').find((l) => l.startsWith('ECHEC : ')) || '').slice(8, 308); } catch { /* sans sortie */ }
      const r = dernier(); // retour automatique : maj.sh a ecrit son resultat (plus precis que le seul code de sortie)
      const ecrit = r && Date.parse(r.le) >= op.debut - 1000;
      if (code !== 0 && !ecrit) echec = { message: msg || 'La mise à jour a échoué (sauvegardes/maj-dernier.txt).', le: maintenant() };
      journal('mise à jour :', quoi, code === 0 ? 'terminée' : 'en échec');
    });
    if (p.unref) p.unref();
  }

  return {
    etat,
    enCours: () => !!enCours(), // etape serveur-etat : lu par modules/serveur.mjs (pas de redemarrage pendant une mise a jour)
    // POST /api/maj/verifier : lecture du depot au plus une fois par minute
    async verifier() {
      if (par() === 'application' && (derniereDemande === null || horloge() - derniereDemande >= MINUTE)) { derniereDemande = horloge(); await lireReseau(); }
      if (parHA() && !enCours() && (derniereDemande === null || horloge() - derniereDemande >= MINUTE)) { derniereDemande = horloge(); await ha.verifier(); }
      return etat();
    },
    // POST /api/maj/appliquer {confirm: true, cle} : version relue, puis maj.sh detache (MAJ_CIBLE) ; rend l'etat (en_cours)
    async appliquer(b) {
      if (!b || b.confirm !== true || typeof b.cle !== 'string' || !/^[A-Za-z0-9.-]{1,64}$/.test(b.cle)) throw new HttpError(400, 'Confirmation requise.');
      libre();
      if (parHA()) {
        const motif = await ha.installer(b.cle, String(env.DOMOWA_ETIQUETTE || ''));
        if (motif) throw new HttpError(409, motif);
        return etat();
      }
      await lireReseau();
      const e = await etat();
      if (e.etat !== 'disponible' || !e.disponible) throw new HttpError(409, e.motif || 'Aucune version disponible.');
      if (e.disponible.cle !== b.cle) throw new HttpError(409, 'La version disponible n\'est plus celle affichée : relire.');
      if (e.motif) throw new HttpError(409, e.motif);
      demarrer('appliquer', [], { MAJ_CIBLE: b.cle });
      return etat();
    },
    // POST /api/maj/essai {actif} (etape essais-serveur) : maj.sh essai on|off (installation publique), puis depot relu
    async essai(b) {
      if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Choix requis (actif).');
      libre(true);
      const e = await etat();
      if (e.canal !== 'public') throw new HttpError(409, 'Versions d\'essai : installation publique seulement.');
      if (await executer(['maj.sh', 'essai', b.actif ? 'on' : 'off'], {}, 10000) === null) throw new HttpError(500, 'Réglage impossible : maj.sh a refusé.');
      reseau = null; derniereDemande = horloge();
      await lireReseau();
      return etat();
    },
    // POST /api/maj/retour {confirm: true}
    async retour(b) {
      if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
      libre(true);
      const e = await etat();
      if (!e.retour) throw new HttpError(409, 'Aucune version précédente enregistrée.');
      demarrer('retour', ['retour'], {});
      return etat();
    },
  };
}

const maj = creerMaj();
export const majEnCours = () => maj.enCours();
// Notifications (core/alertes.mjs) : version disponible, pour les appareils Admin ; état relu chaque heure tant qu'un appareil attend, dépôt lu une fois par 24 h au plus (etat)
export const alerteMaj = (e) => (e && e.etat === 'disponible' && e.disponible ? [{ id: 'maj|' + (e.disponible.cle || e.disponible.nom), type: 'maj', nom: e.disponible.nom }] : []);
declarerAlertes('maj', { pas: 3600 * 1000, admin: true, lire: async () => {
  const e = await maj.etat();
  if (e.verification) setTimeout(() => signalerAlertes('maj'), MINUTE).unref();
  return { alertes: alerteMaj(e) };
} });
export const routes = [
  ['GET', '/api/maj', async () => maj.etat()],
  ['POST', '/api/maj/verifier', async () => maj.verifier(), { droit: 'admin' }],
  ['POST', '/api/maj/appliquer', async (c) => { c.envoyer(202, await maj.appliquer(await c.corps())); }, { droit: 'admin' }],
  ['POST', '/api/maj/essai', async (c) => maj.essai(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/maj/retour', async (c) => { c.envoyer(202, await maj.retour(await c.corps())); }, { droit: 'admin' }],
];
// FIN
