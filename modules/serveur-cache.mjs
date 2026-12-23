// @zone serveur | Cache du panneau « Serveur » (V2.6 etape vider-cache, demande du 23/12, Admin) : GET /api/serveur/cache (taille de ce qui est temporaire), POST /api/serveur/cache/vider {confirm: true} (liste fermee : archives d'horaires deja preparees et catalogue des reseaux, journal du serveur, traces techniques des mises a jour, ecritures inachevees ; en-tete Clear-Site-Data : cache du navigateur). Jamais un reglage, un secret ni une sauvegarde : regle « Serveur » de .claude/rules/serveur.md.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { DIR, DONNEES, log } from '../core/outils.mjs';
import { COPIE } from '../scripts/sauvegardes.mjs';
import { occupeServeur } from './serveur.mjs';
import { fichiersCache, oublierCatalogue } from './transports.mjs';

export const TRACES = ['maj-check.txt', 'maj-dernier.txt', 'maj-fetch.txt', 'maj-npm.txt', 'installation-check.txt']; // sorties de maj.sh et installer.sh, dans sauvegardes/
export const AGE_INACHEVE = 10 * 60000; // un temporaire plus recent peut etre en cours d'ecriture : laisse
const taille = (f) => { try { const s = fs.lstatSync(f); return s.isFile() ? s.size : null; } catch { return null; } };
// Temporaires (.tmp) laisses par une ecriture coupee ; liens symboliques jamais suivis
function inacheves(dossier, avant, r = []) {
  let l = [];
  try { l = fs.readdirSync(dossier, { withFileTypes: true }); } catch { return r; }
  for (const x of l) {
    const f = path.join(dossier, x.name);
    if (x.isDirectory()) inacheves(f, avant, r);
    else if (x.isFile() && x.name.endsWith('.tmp') && ancien(f, avant)) r.push(f);
  }
  return r;
}
function ancien(f, avant) { try { return fs.lstatSync(f).mtimeMs < avant; } catch { return false; } }

/** @param {{dir?: string, donnees?: string, horloge?: () => number, occupe?: () => string | null, transports?: () => {occupe: boolean, archives: string[], catalogue: string[]}, oublier?: () => void, journal?: (...x: unknown[]) => void}} [d] */
export function creerCache(d = {}) {
  const dir = d.dir || DIR, donnees = d.donnees || DONNEES, horloge = d.horloge || Date.now, journal = d.journal || log;
  const occupe = d.occupe || occupeServeur, transports = d.transports || fichiersCache, oublier = d.oublier || oublierCatalogue;
  const sauv = path.join(dir, 'sauvegardes');
  function groupes() {
    const t = transports(), avant = horloge() - AGE_INACHEVE, copie = path.join(sauv, COPIE);
    return {
      archives: t.archives, catalogue: t.catalogue, journal: [path.join(dir, 'server.log'), path.join(dir, 'server.log.old')],
      traces: [...TRACES.map((n) => path.join(sauv, n)), ...(ancien(copie, avant) ? [copie] : []), ...inacheves(donnees, avant)],
    };
  }
  function cache() {
    const elements = Object.entries(groupes()).map(([id, l]) => ({ id, octets: l.reduce((s, f) => s + (taille(f) || 0), 0) }));
    return { elements, total: elements.reduce((s, x) => s + x.octets, 0), time: new Date(horloge()).toISOString() };
  }
  function vider(b) {
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    const motif = occupe() || (transports().occupe ? 'Une opération sur les transports est déjà en cours : réessayer ensuite.' : null);
    if (motif) throw new HttpError(409, motif);
    let libere = 0, echecs = 0;
    const vivant = path.join(dir, 'server.log');
    for (const f of Object.values(groupes()).flat()) {
      const n = taille(f);
      if (n === null) continue;
      // server.log : vide sur place, start.sh et le serveur le gardent ouvert en ajout
      try { if (f === vivant) fs.truncateSync(f, 0); else fs.unlinkSync(f); libere += n; } catch { echecs++; }
    }
    oublier();
    journal('cache : vidé depuis l\'application (' + Math.round(libere / 1e6) + ' Mo' + (echecs ? ', ' + echecs + ' fichier(s) non retiré(s)' : '') + ')');
    return { ok: true, libere, echecs, ...cache() };
  }
  return { cache, vider };
}

const inst = creerCache();
export const routes = [
  ['GET', '/api/serveur/cache', async () => inst.cache(), { droit: 'admin' }],
  ['POST', '/api/serveur/cache/vider', async (c) => {
    const r = inst.vider(await c.corps());
    c.res.setHeader('Clear-Site-Data', '"cache"'); // cache HTTP de ce navigateur ; jamais "cookies" ni "storage" (jeton d'appareil, reglages d'affichage)
    return r;
  }, { droit: 'admin' }],
];
// FIN
