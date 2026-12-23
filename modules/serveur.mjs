// @zone serveur | Panneau « Serveur » (V2.4 etape serveur-etat, Admin) : GET /api/serveur/etat (version, demarre_le, memoire du serveur et de la machine, espace libre du dossier des donnees, mode local | distant sans adresse ni port, redemarrage possible et par quoi), POST /api/serveur/redemarrer {confirm: true} -> 202 (stop.sh puis start.sh detaches, ou arret que le service relance ; refus 409 : lance a la main, mise a jour, appairage de hub, operation sur les pieces ou redemarrage deja en cours). V2.4 etape serveur-sauvegardes : GET /api/serveur/sauvegardes (liste, derniere restauration), POST /api/serveur/sauvegardes (sauvegarde.sh), GET /api/serveur/sauvegardes/<nom> (telechargement), POST /api/serveur/sauvegardes/restaurer {nom, confirm} -> 202 (archive controlee, sauvegarde « avant-restauration », redemarrage avec restauration serveur arrete). V2.4 etape serveur-reinitialiser : POST /api/serveur/reinitialiser {confirm, texte} -> 202 (reglages d'usine : reglages et connexions aux hubs effaces, SmartThings et appareils autorises gardes, sauvegarde « avant-reinitialisation »). Regle « Serveur » de .claude/rules/serveur.md.
// @ts-check
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFile } from 'node:child_process';
import { HttpError } from '../core/http.mjs';
import { DIR, DONNEES, log, versionInstallee } from '../core/outils.mjs';
import { etat as etatEcoute } from '../core/serveur.mjs';
import { toutArreter } from './animations-moteur.mjs';
import { verrou } from './pieces-creation.mjs';
import { appairageEnCours } from './hubs.mjs';
import { majEnCours } from './maj.mjs';
import { lister as listerSauv, chemin as cheminSauv, controler as controlerSauv, restaurer as restaurerSauv, reinitialiser as reinitialiserSauv, resteAEffacer, COPIE, LISTE, MANUELLE, MAX_AUTO, MAX_MANUELLES, normEtiquette, etiquetteParDefaut, jourLocal, noterEtiquette, supprimer as supprimerSauv } from '../scripts/sauvegardes.mjs';

/**
 * Dependances remplacables (essais : banc/unitaires/serveur.test.mjs) ; absentes : celles du serveur.
 * @typedef {object} DependancesServeur
 * @property {string} [dir] dossier de l'application (server.pid, stop.sh, start.sh)
 * @property {string} [donnees] dossier des donnees (espace libre)
 * @property {Record<string, string | undefined>} [env] environnement (DOMOWA_SERVICE)
 * @property {number} [pid]
 * @property {() => number} [horloge]
 * @property {number} [debut] demarrage du serveur (ms)
 * @property {() => string | null} [occupe] operation en cours : message du refus, sinon null
 * @property {(motif: string) => unknown} [arreterAnimations]
 * @property {(...parts: string[]) => void} [journal]
 * @property {(quoi: 'service' | 'start', operation?: string) => void} [relancer] arret (service) ou stop.sh puis start.sh detaches ; operation entre les deux : nom de l'archive a remettre, ou USINE (reglages d'usine)
 * @property {(motif?: string) => Promise<string | null>} [sauvegarder] bash sauvegarde.sh [motif] : nom de l'archive faite, ou null (rien a sauvegarder, echec)
 * @property {(fn: () => void, ms: number) => unknown} [plusTard]
 * @property {() => {serveur: number, libre: number, totale: number}} [memoire] octets
 * @property {(dossier: string) => {libre: number, total: number} | null} [disque] octets
 * @property {() => string} [mode] local | distant
 */

export const USINE = 'usine'; // operation « reglages d'usine » de relancer (jamais un nom d'archive : NOM_RE)
export const MOT_USINE = 'REINITIALISER'; // texte a taper (accents et casse ignores)
const sansAccent = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toUpperCase();
// Operation du serveur qu'un redemarrage couperait : message du refus, sinon null
export function occupeServeur() {
  if (majEnCours()) return 'Une mise à jour est en cours : elle redémarre le serveur elle-même.';
  if (appairageEnCours()) return 'Un appairage de hub est en cours : réessayer ensuite.';
  if (verrou.pris) return 'Une opération sur les pièces est en cours : réessayer ensuite.';
  return null;
}
const memoireMachine = () => ({ serveur: process.memoryUsage().rss, libre: os.freemem(), totale: os.totalmem() });
function disqueDe(dossier) {
  try { const s = fs.statfsSync(dossier); return { libre: s.bavail * s.bsize, total: s.blocks * s.bsize }; } catch { return null; }
}

/** @param {DependancesServeur} [d] */
export function creerServeur(d = {}) {
  const dir = d.dir || DIR, donnees = d.donnees || DONNEES, env = d.env || process.env, pid = d.pid || process.pid, horloge = d.horloge || Date.now;
  const debut = d.debut || horloge(), occupe = d.occupe || occupeServeur, arreterAnimations = d.arreterAnimations || toutArreter, journal = d.journal || log;
  const plusTard = d.plusTard || ((fn, ms) => setTimeout(fn, ms));
  const memoire = d.memoire || memoireMachine, disque = d.disque || disqueDe, mode = d.mode || (() => etatEcoute().mode);
  const relancer = d.relancer || ((quoi, restauration) => {
    if (quoi === 'service') { // le service (systemd, conteneur) relance, comme maj.sh ; restauration ou reglages d'usine faits ici, juste avant l'arret (rien ne s'ecrit entre les deux)
      if (restauration === USINE) journal('sauvegardes : réglages d\'usine remis (' + reinitialiserSauv({ donnees }).retires.length + ' fichier(s) retiré(s), SmartThings et appareils autorisés gardés)');
      else if (restauration) journal(resultatRestauration(restauration, restaurerSauv(restauration, { dir, fichier: path.join(dir, 'sauvegardes', COPIE) })));
      process.kill(process.pid, 'SIGTERM'); return;
    }
    // stop.sh (surveillant puis Node) et start.sh, detaches : ils survivent a l'arret de ce serveur ; sans onglet (DOMOWA_SANS_NAVIGATEUR), sauvegarde des donnees par start.sh ;
    // restauration (V2.4 etape serveur-sauvegardes) entre les deux, serveur arrete : node scripts/sauvegardes.mjs restaurer <nom> (journal dans server.log)
    const entre = restauration === USINE ? ' node scripts/sauvegardes.mjs reinitialiser >> server.log 2>&1;' : restauration ? ' node scripts/sauvegardes.mjs restaurer "$1" >> server.log 2>&1;' : '';
    spawn('bash', ['-c', 'sleep 1; bash ./stop.sh > /dev/null 2>&1;' + entre + ' bash ./start.sh > /dev/null 2>&1', 'redemarrer', restauration || ''], { cwd: dir, detached: true, stdio: 'ignore', env: { ...process.env, DOMOWA_SANS_NAVIGATEUR: '1' } }).unref();
  });
  const sauvegarder = d.sauvegarder || ((motif) => new Promise((resolve) => {
    execFile('bash', ['sauvegarde.sh', ...(motif ? [motif] : [])], { cwd: dir, timeout: 30000, maxBuffer: 64 * 1024 }, (e, out) => {
      const m = /Sauvegarde : sauvegardes\/(\S+\.tgz)/.exec(String(out || ''));
      resolve(e || !m ? null : m[1]);
    });
  }));
  let enCours = false;

  // Par quoi le serveur peut etre relance : service (DOMOWA_SERVICE), start (server.pid de start.sh, surveillant ou non), sinon null (lance a la main : node server.mjs)
  function par() {
    if (env.DOMOWA_SERVICE) return 'service';
    try { if (fs.readFileSync(path.join(dir, 'server.pid'), 'utf8').trim() === String(pid)) return 'start'; } catch { /* pas de server.pid */ }
    return null;
  }
  const nombre = (n) => (Number.isFinite(n) && n >= 0 ? Math.round(n) : null);
  function etat() {
    const m = memoire(), q = disque(donnees), p = par();
    return {
      version: versionInstallee(), node: process.version, demarre_le: new Date(debut).toISOString(), depuis_s: Math.max(0, Math.round((horloge() - debut) / 1000)),
      memoire: { serveur: nombre(m.serveur), libre: nombre(m.libre), totale: nombre(m.totale) },
      disque: q ? { libre: nombre(q.libre), total: nombre(q.total) } : null,
      mode: mode() === 'distant' ? 'distant' : 'local',
      redemarrage: { possible: !!p && !enCours, par: p, en_cours: enCours, motif: enCours ? 'Redémarrage en cours.' : p ? null : 'Serveur lancé à la main (node server.mjs) : le relancer en terminal.' },
      time: new Date(horloge()).toISOString(),
    };
  }
  function redemarrer(b) {
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    if (enCours) throw new HttpError(409, 'Redémarrage déjà en cours.');
    const p = par();
    if (!p) throw new HttpError(409, 'Serveur lancé à la main (node server.mjs) : redémarrage impossible depuis l\'application, le relancer en terminal.');
    const motif = occupe();
    if (motif) throw new HttpError(409, motif);
    enCours = true;
    arreterAnimations('redémarrage du serveur');
    journal('serveur : redémarrage demandé depuis l\'application (' + (p === 'service' ? 'relance par le service' : 'stop.sh puis start.sh') + ')');
    plusTard(() => relancer(p), 400); // la reponse part d'abord
    return { ok: true, ...etat() };
  }
  // Sauvegardes (V2.4 etape serveur-sauvegardes) : sauvegardes/ de sauvegarde.sh (10 dernieres automatiques ; manuelles gardees), jamais un secret (liste fermee LISTE de scripts/sauvegardes.mjs)
  let sauvEnCours = false;
  function resultatRestauration(nom, r) { return r.ok ? 'sauvegardes : restauration de ' + nom + ' faite (' + r.ecrits.length + ' fichier(s) remis, ' + r.retires.length + ' retiré(s))' : 'sauvegardes : restauration refusée : ' + r.motif; }
  function derniere() {
    try {
      const r = JSON.parse(fs.readFileSync(path.join(dir, 'sauvegardes', 'restauration-resultat.json'), 'utf8'));
      return r && typeof r === 'object' ? { quoi: r.quoi === 'reinitialisation' ? 'reinitialisation' : 'restauration', nom: typeof r.nom === 'string' ? r.nom : null, ok: r.ok === true, motif: typeof r.motif === 'string' ? r.motif.slice(0, 200) : null, le: typeof r.le === 'string' ? r.le : null } : null;
    } catch { return null; }
  }
  // V2.4 etape sauvegardes-noms : sauvegarde manuelle (motif MANUELLE, nom choisi, jamais retiree par la rotation, MAX_MANUELLES au plus), suppression a la main
  const sauvegardes = () => {
    const l = listerSauv(dir);
    return { sauvegardes: l, max: MAX_AUTO, max_auto: MAX_AUTO, max_manuelles: MAX_MANUELLES, etiquette_defaut: etiquetteParDefaut(l, jourLocal(new Date(horloge()))), derniere_restauration: derniere(), redemarrage: etat().redemarrage, time: new Date(horloge()).toISOString() };
  };
  async function sauvegarderMaintenant(b) {
    if (sauvEnCours || enCours) throw new HttpError(409, 'Une sauvegarde ou un redémarrage est déjà en cours.');
    const avant = listerSauv(dir);
    if (avant.filter((x) => x.manuelle).length >= MAX_MANUELLES) throw new HttpError(409, MAX_MANUELLES + ' sauvegardes manuelles au plus : en supprimer une d\'abord.');
    const etiquette = normEtiquette(b && b.etiquette) || etiquetteParDefaut(avant, jourLocal(new Date(horloge())));
    sauvEnCours = true;
    try {
      const nom = await sauvegarder(MANUELLE);
      if (!nom) throw new HttpError(409, 'Rien à sauvegarder : aucun réglage enregistré pour l\'instant.');
      try { noterEtiquette(nom, etiquette, dir); } catch { journal('sauvegardes : nom de la sauvegarde non enregistré'); }
      journal('sauvegardes : sauvegarde manuelle faite depuis l\'application');
      return { ok: true, nom, ...sauvegardes() };
    } finally { sauvEnCours = false; }
  }
  function supprimer(b) {
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    const f = cheminSauv(b.nom, dir);
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Sauvegarde introuvable.');
    if (enCours || sauvEnCours) throw new HttpError(409, 'Une sauvegarde ou un redémarrage est déjà en cours.');
    if (!supprimerSauv(b.nom, dir)) throw new HttpError(404, 'Sauvegarde introuvable.');
    journal('sauvegardes : ' + b.nom + ' supprimée depuis l\'application');
    return { ok: true, ...sauvegardes() };
  }
  // Restauration : archive controlee d'abord (rien n'est fait si elle est refusee), copie mise a l'abri de la rotation, sauvegarde « avant-restauration » de l'etat actuel,
  // puis redemarrage avec la restauration entre l'arret et le demarrage. Memes refus que le redemarrage.
  async function restaurer(b) {
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    const f = cheminSauv(b.nom, dir);
    if (!f || !fs.existsSync(f)) throw new HttpError(404, 'Sauvegarde introuvable.');
    if (enCours || sauvEnCours) throw new HttpError(409, 'Une sauvegarde ou un redémarrage est déjà en cours.');
    const p = par();
    if (!p) throw new HttpError(409, 'Serveur lancé à la main (node server.mjs) : restauration impossible depuis l\'application, le relancer par ./start.sh.');
    const motif = occupe();
    if (motif) throw new HttpError(409, motif);
    const c = controlerSauv(f);
    if (!c.ok) throw new HttpError(409, c.motif + ' Rien n\'a été changé.');
    sauvEnCours = true;
    try {
      fs.copyFileSync(f, path.join(dir, 'sauvegardes', COPIE));
      const avant = await sauvegarder('avant-restauration');
      const present = LISTE.some((n) => fs.existsSync(path.join(donnees, n)));
      if (!avant && present) { try { fs.unlinkSync(path.join(dir, 'sauvegardes', COPIE)); } catch { /* deja retiree */ } throw new HttpError(409, 'Sauvegarde de l\'état actuel impossible : restauration annulée, rien n\'a été changé.'); }
      enCours = true;
    } finally { sauvEnCours = false; }
    arreterAnimations('restauration d\'une sauvegarde');
    journal('sauvegardes : restauration de ' + b.nom + ' demandée depuis l\'application (' + (p === 'service' ? 'relance par le service' : 'stop.sh, restauration, start.sh') + ')');
    plusTard(() => relancer(p, b.nom), 400);
    return { ok: true, ...sauvegardes() };
  }
  // Reglages d'usine (V2.4 etape serveur-reinitialiser) : texte tape (MOT_USINE), memes refus que la restauration, rien a effacer : 409 ; sauvegarde « avant-reinitialisation »
  // obligatoire, puis redemarrage avec la reinitialisation entre l'arret et le demarrage (GARDES, CONNEXIONS de scripts/sauvegardes.mjs : connexions aux hubs effacees, SmartThings et appareils autorises gardes).
  async function reinitialiser(b) {
    if (!b || b.confirm !== true || sansAccent(b.texte) !== MOT_USINE) throw new HttpError(400, 'Confirmation requise : taper RÉINITIALISER.');
    if (enCours || sauvEnCours) throw new HttpError(409, 'Une sauvegarde ou un redémarrage est déjà en cours.');
    const p = par();
    if (!p) throw new HttpError(409, 'Serveur lancé à la main (node server.mjs) : réinitialisation impossible depuis l\'application, le relancer par ./start.sh.');
    const motif = occupe();
    if (motif) throw new HttpError(409, motif);
    if (!resteAEffacer(donnees)) throw new HttpError(409, 'Rien à effacer : les réglages sont déjà ceux d\'usine.');
    sauvEnCours = true;
    try {
      const avant = await sauvegarder('avant-reinitialisation');
      if (!avant) throw new HttpError(409, 'Sauvegarde de l\'état actuel impossible : réinitialisation annulée, rien n\'a été changé.');
      enCours = true;
    } finally { sauvEnCours = false; }
    arreterAnimations('réglages d\'usine');
    journal('sauvegardes : réglages d\'usine demandés depuis l\'application (' + (p === 'service' ? 'relance par le service' : 'stop.sh, réinitialisation, start.sh') + ')');
    plusTard(() => relancer(p, USINE), 400);
    return { ok: true, ...sauvegardes() };
  }
  return { etat, redemarrer, par, sauvegardes, sauvegarderMaintenant, supprimer, restaurer, reinitialiser };
}

const serveur = creerServeur();
export const routes = [
  ['GET', '/api/serveur/etat', async () => serveur.etat(), { droit: 'admin' }],
  ['POST', '/api/serveur/redemarrer', async (c) => { c.envoyer(202, serveur.redemarrer(await c.corps())); }, { droit: 'admin' }],
  // V2.4 etape serveur-sauvegardes
  ['GET', '/api/serveur/sauvegardes', async () => serveur.sauvegardes(), { droit: 'admin' }],
  ['POST', '/api/serveur/sauvegardes', async (c) => serveur.sauvegarderMaintenant(await c.corps()), { droit: 'admin' }],
  // V2.4 etape sauvegardes-noms : {nom, confirm: true}
  ['POST', '/api/serveur/sauvegardes/supprimer', async (c) => serveur.supprimer(await c.corps()), { droit: 'admin' }],
  ['POST', '/api/serveur/sauvegardes/restaurer', async (c) => { c.envoyer(202, await serveur.restaurer(await c.corps())); }, { droit: 'admin' }],
  // V2.4 etape serveur-reinitialiser : {confirm: true, texte: 'RÉINITIALISER'} -> 202
  ['POST', '/api/serveur/reinitialiser', async (c) => { c.envoyer(202, await serveur.reinitialiser(await c.corps())); }, { droit: 'admin' }],
  // Telechargement d'une archive (navigateur : lien « Télécharger ») ; nom controle (NOM_RE), jamais un autre fichier
  ['GET', /^\/api\/serveur\/sauvegardes\/(donnees-[0-9a-z-]{15,46}\.tgz)$/, async (c) => {
    const f = cheminSauv(c.m[1]);
    let st = null;
    try { st = f ? fs.statSync(f) : null; } catch { /* absente */ }
    if (!f || !st || !st.isFile()) throw new HttpError(404, 'Sauvegarde introuvable.');
    c.res.writeHead(200, { 'Content-Type': 'application/gzip', 'Content-Length': String(st.size), 'Content-Disposition': 'attachment; filename="domowa-' + c.m[1] + '"', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    fs.createReadStream(f).pipe(c.res);
  }, { droit: 'admin' }],
];
// FIN
