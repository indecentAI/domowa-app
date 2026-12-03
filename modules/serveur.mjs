// @zone serveur | Panneau « Serveur » (V2.4 etape serveur-etat, Admin) : GET /api/serveur/etat (version, demarre_le, memoire du serveur et de la machine, espace libre du dossier des donnees, mode local | distant sans adresse ni port, redemarrage possible et par quoi), POST /api/serveur/redemarrer {confirm: true} -> 202 (stop.sh puis start.sh detaches, ou arret que le service relance ; refus 409 : lance a la main, mise a jour, appairage de hub, operation sur les pieces ou redemarrage deja en cours). Regle « Serveur » de .claude/rules/serveur.md.
// @ts-check
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { HttpError } from '../core/http.mjs';
import { DIR, DONNEES, log, versionInstallee } from '../core/outils.mjs';
import { etat as etatEcoute } from '../core/serveur.mjs';
import { toutArreter } from './animations-moteur.mjs';
import { verrou } from './pieces-creation.mjs';
import { appairageEnCours } from './hubs.mjs';
import { majEnCours } from './maj.mjs';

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
 * @property {(quoi: 'service' | 'start') => void} [relancer] arret (service) ou stop.sh puis start.sh detaches
 * @property {(fn: () => void, ms: number) => unknown} [plusTard]
 * @property {() => {serveur: number, libre: number, totale: number}} [memoire] octets
 * @property {(dossier: string) => {libre: number, total: number} | null} [disque] octets
 * @property {() => string} [mode] local | distant
 */

// Operation du serveur qu'un redemarrage couperait : message du refus, sinon null
function occupeServeur() {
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
  const relancer = d.relancer || ((quoi) => {
    if (quoi === 'service') { process.kill(process.pid, 'SIGTERM'); return; } // le service (systemd, conteneur) relance, comme maj.sh
    // stop.sh (surveillant puis Node) et start.sh, detaches : ils survivent a l'arret de ce serveur ; sans onglet (DOMOWA_SANS_NAVIGATEUR), sauvegarde des donnees par start.sh
    spawn('bash', ['-c', 'sleep 1; bash ./stop.sh > /dev/null 2>&1; bash ./start.sh > /dev/null 2>&1'], { cwd: dir, detached: true, stdio: 'ignore', env: { ...process.env, DOMOWA_SANS_NAVIGATEUR: '1' } }).unref();
  });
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
  return { etat, redemarrer, par };
}

const serveur = creerServeur();
export const routes = [
  ['GET', '/api/serveur/etat', async () => serveur.etat(), { droit: 'admin' }],
  ['POST', '/api/serveur/redemarrer', async (c) => { c.envoyer(202, serveur.redemarrer(await c.corps())); }, { droit: 'admin' }],
];
// FIN
