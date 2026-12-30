// @zone socle distant | Controle d'entree de chaque requete (V1.8 ; extrait de server.mjs en qualite 2026-11-12, dependances injectees pour les essais) : Host de l'ecoute, ecoute reseau sans jeton valide (page d'appairage seule, avec themes.css et version.js (V2.2 etape 8) : une page demandee -> 302 vers appairage.html, le reste 401), /api/* -> routeur, fichiers statiques (chemin borne au dossier public), erreur -> statut et message (jamais e.message d'une erreur non HttpError), journal sans cookie (identifiant du client seulement) ; diagnostic de l'ecoute reseau (premiere connexion, echecs TLS : code seul, une ligne par code et par minute au plus).
// @ts-check (qualite 2026-11-28 : contrat verifie par tsc --checkJs, banc/LISEZMOI.md « Typage »)
import fs from 'node:fs';
import path from 'node:path';
import { HttpError, send, describe } from './http.mjs';

/** @typedef {import('node:http').IncomingMessage & {distant?: boolean, client?: Client | null, role?: Role | null}} Requete requete annotee par le portier */
/** @typedef {import('node:http').ServerResponse} Reponse */
/** @typedef {'admin' | 'usage'} Role */
/** @typedef {{id: string, nom: string, role?: string}} Client appareil autorise (core/acces.mjs) */
/**
 * Dependances du portier (injectees pour les essais).
 * @typedef {object} DependancesPortier
 * @property {(req: Requete) => boolean} hoteValide en-tete Host attendu pour cette ecoute
 * @property {(enTeteCookie: string | undefined) => Client | null} authentifier
 * @property {(req: Requete, res: Reponse, chemin: string) => Promise<unknown>} api routes /api/
 * @property {(req: Requete, res: Reponse, url: URL) => unknown} statique fichiers de public/
 * @property {(...parts: unknown[]) => void} journal
 */

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'application/javascript; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

// Fichiers statiques du dossier donne (GET et HEAD) : chemin decode puis normalise, refuse s'il sort du dossier.
/** @param {string} dossier @returns {(req: Requete, res: Reponse, url: URL) => unknown} */
export function statique(dossier) {
  return (req, res, url) => {
    let rel;
    try { rel = decodeURIComponent(url.pathname); } catch { throw new HttpError(400, 'URL invalide.'); }
    if (rel === '/') rel = '/index.html';
    const file = path.normalize(path.join(dossier, rel));
    if (!file.startsWith(dossier + path.sep)) throw new HttpError(403, 'Accès refusé.');
    if (!fs.existsSync(file) || !fs.statSync(file).isFile()) throw new HttpError(404, 'Page introuvable.');
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  };
}

// V1.8, ecoute reseau : sans jeton valide, seuls la page d'appairage, ses deux fichiers, themes.css et version.js (V2.2 etape 8 : variables et theme, aucune donnee) et POST /api/appairage repondent.
const LIBRES = new Set(['/appairage.html', '/appairage.js', '/appairage.css', '/themes.css', '/version.js']); // V2.2 étape 8 : variables et thème de l'appareil (aucune donnée)
/** @type {(req: Requete, p: string) => boolean} */
export const libre = (req, p) => ((req.method === 'GET' || req.method === 'HEAD') && LIBRES.has(p)) || (req.method === 'POST' && p === '/api/appairage');

// d = {hoteValide(req), authentifier(enTeteCookie) -> {id, nom, role} | null, api(req, res, chemin), statique(req, res, url), journal(...)} ; erreurs traduites par describe (core/http.mjs).
// Rend traiter(distant) -> gestionnaire de requete de l'ecoute (distant : ecoute reseau). Pose req.distant, req.client ({id, nom, role} | null) et req.role (V2.3 etape droits :
// 'admin' par l'ecoute locale, toujours ; par l'ecoute reseau, le role du client ('admin' | 'usage'), null sans jeton valide ; controle par route : core/routeur.mjs).
/**
 * @param {DependancesPortier} d
 * @returns {(distant: boolean) => (req: Requete, res: Reponse) => Promise<unknown>}
 */
export function portier(d) {
  return (distant) => async (req, res) => {
    req.distant = distant; req.client = null; req.role = distant ? null : 'admin';
    try {
      if (!d.hoteValide(req)) throw new HttpError(403, 'Hôte non autorisé.');
      const url = new URL(req.url, 'http://local');
      if (distant) {
        req.client = d.authentifier(req.headers.cookie);
        req.role = req.client ? (req.client.role === 'admin' ? 'admin' : 'usage') : null;
        if (!req.client && !libre(req, url.pathname)) {
          if ((req.method === 'GET' || req.method === 'HEAD') && (url.pathname === '/' || url.pathname.endsWith('.html'))) { const retire = /(?:^|;)\s*domowa=/.test(String(req.headers.cookie || '')); res.writeHead(302, { Location: '/appairage.html' + (retire ? '?retire=1' : ''), 'Cache-Control': 'no-store' }); return res.end(); }
          throw new HttpError(401, 'Appareil non autorisé.');
        }
      }
      if (url.pathname.startsWith('/api/')) await d.api(req, res, url.pathname);
      else if (req.method === 'GET' || req.method === 'HEAD') d.statique(req, res, url);
      else throw new HttpError(405, 'Méthode non autorisée.');
    } catch (e) {
      const [status, message] = describe(e);
      if (distant) d.journal(req.method, String(req.url).split('?')[0], status, e.code || e.name || '', 'client=' + (req.client ? req.client.id : '-'));
      else d.journal(req.method, req.url, status, e.code || e.name || '');
      if (!res.headersSent) send(res, status, { error: message });
      else res.end();
    }
  };
}

// Diagnostic de l'ecoute reseau (jamais d'adresse) : premiere connexion recue apres le demarrage, et negociations TLS en echec (code seul, nettoye et borne ;
// une ligne par code et par minute au plus, avec le nombre d'echecs depuis la ligne precedente ; plus de 20 codes suivis : oubli). Un navigateur qui affiche
// l'avertissement de certificat produit un echec « certificat inconnu » : c'est normal.
/**
 * @param {{journal: (ligne: string) => void, maintenant?: () => number}} d
 * @returns {{connexion: () => void, echecTls: (e: any) => void}}
 */
export function diagnosticReseau({ journal, maintenant = Date.now }) {
  let premiere = true; const echecs = new Map();
  return {
    connexion() { if (premiere) { premiere = false; journal('mode distant : première connexion reçue par l\'écoute réseau'); } },
    echecTls(e) {
      const code = String((e && (e.code || e.reason)) || 'inconnu').replace(/[^A-Za-z0-9_ -]/g, '').slice(0, 60), t = maintenant(), x = echecs.get(code) || { n: 0, le: 0 };
      x.n++;
      if (t - x.le >= 60000) { journal('mode distant : négociation TLS en échec (' + code + ')' + (x.n > 1 ? ' x' + x.n : '')); x.le = t; x.n = 0; }
      echecs.set(code, x);
      if (echecs.size > 20) echecs.clear();
    },
  };
}
// FIN
