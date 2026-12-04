// @zone serveur | Demarrage automatique du panneau « Serveur » (V2.4 etape serveur-demarrage, Admin) : GET /api/serveur/demarrage (Termux ou non, script Termux:Boot present), POST /api/serveur/demarrage {actif} : ecrit ou retire ~/.termux/boot/domowa.sh, le meme script que distribution/installer.sh (etape demarrage-auto) et l'application Android (start.sh sans navigateur) ; dans Termux seulement ; un fichier qui n'est pas celui de Domowa n'est jamais retire ni remplace. Regle « Serveur » de .claude/rules/serveur.md.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { DIR, ecrireAtomique, log } from '../core/outils.mjs';

export const MARQUE = '# Domowa : demarrage du serveur au demarrage de l appareil (Termux:Boot), sans navigateur';
// Contenu identique a celui de distribution/installer.sh (f_demarrage_auto), verifie par banc/unitaires/serveur-demarrage.test.mjs
export const script = (dir) => '#!/data/data/com.termux/files/usr/bin/bash\n' + MARQUE + '\nDOMOWA_SANS_NAVIGATEUR=1 bash "' + dir + '/start.sh"\n';
export const estTermux = (env) => !!(env && (env.TERMUX_VERSION || String(env.PREFIX || '').includes('/com.termux/')));

/** @param {{env?: NodeJS.ProcessEnv, dir?: string, horloge?: () => number}} [d] */
export function creerDemarrage(d = {}) {
  const env = d.env || process.env, dir = d.dir || DIR, horloge = d.horloge || Date.now;
  const fichier = () => path.join(env.HOME || '', '.termux', 'boot', 'domowa.sh');
  function lire() { try { return fs.readFileSync(fichier(), 'utf8'); } catch { return null; } }
  function etat() {
    const termux = estTermux(env) && !!env.HOME, t = termux ? lire() : null;
    const autre = t !== null && !t.includes(MARQUE);
    return {
      termux, actif: t !== null && !autre, autre,
      motif: !termux ? 'Démarrage automatique : seulement quand le serveur tourne dans Termux (Android).' : autre ? 'Un autre script domowa.sh est en place dans ~/.termux/boot : il n\'est pas modifié.' : null,
      time: new Date(horloge()).toISOString(),
    };
  }
  function changer(b) {
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Réglage attendu.');
    const e = etat();
    if (!e.termux || e.autre) throw new HttpError(409, e.motif);
    const f = fichier();
    if (b.actif) {
      fs.mkdirSync(path.dirname(f), { recursive: true, mode: 0o700 });
      ecrireAtomique(f, script(dir), 0o700);
    } else if (e.actif) fs.unlinkSync(f);
    log('demarrage automatique : ' + (b.actif ? 'actif' : 'inactif') + ' (choisi dans l\'application)');
    return etat();
  }
  return { etat, changer };
}

const dm = creerDemarrage();
export const routes = [
  ['GET', '/api/serveur/demarrage', async () => dm.etat(), { droit: 'admin' }],
  ['POST', '/api/serveur/demarrage', async (c) => dm.changer(await c.corps()), { droit: 'admin' }],
];
// FIN
