// @zone transports | Réseaux de transport par Internet (exception « Transports » de CLAUDE.md, règle « Transports » de .claude/rules/transports.md) : catalogue national du
// point d'accès transport.data.gouv.fr (GET /api/datasets, documentation : transport.data.gouv.fr/swaggerui, sans clé ni compte, Licence Ouverte) et téléchargement des horaires
// GTFS d'un réseau choisi depuis l'adresse que donne le catalogue (HTTPS seul, redirections HTTPS suivies, 5 au plus). Aucune donnée envoyée : ni position, ni arrêt, ni nom cherché
// (la recherche se fait dans le catalogue gardé sur cet appareil). GET seul, HTTPS strict (rejectUnauthorized par défaut), user-agent domowa, tailles et délais bornés.
import https from 'node:https';
import http from 'node:http';
import net from 'node:net';
import { Transform } from 'node:stream';
import { ecrireAtomiqueFlux } from '../core/outils.mjs';

export const HOTE = 'transport.data.gouv.fr', CHEMIN = '/api/datasets';
export const ATTRIBUTION = 'Données : point d\'accès national transport.data.gouv.fr (Licence Ouverte) et réseaux de transport';
export const TR_MAX = 16 * 1024 * 1024, TR_DELAI = 15000;
export const CATALOGUE_MAX = 64 * 1024 * 1024, CATALOGUE_DELAI = 120000, GTFS_MAX = 600 * 1024 * 1024, INACTIVITE = 60000, REDIRECTIONS = 5;
export const FORMATS_TR = ['gtfs-rt', 'siri', 'siri lite'];
const txt = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
export const ID_RESEAU = /^[A-Za-z0-9_-]{1,64}$/;
const date = (s) => (typeof s === 'string' && /^\d{4}-\d\d-\d\d/.test(s) ? s.slice(0, 19) : null);
// Adresse de ressource acceptée : HTTPS, nom d'hôte (jamais une adresse IP ni localhost), sans identifiants ; banc : origine du faux service seulement
export function adresseValide(u) {
  let x;
  try { x = new URL(u); } catch (e) { return false; }
  const e = essai();
  if (e && x.origin === e.origine) return true;
  if (x.protocol !== 'https:' || x.username || x.password || x.port && x.port !== '443') return false;
  const h = x.hostname.replace(/^\[|\]$/g, '');
  return !!h && !net.isIP(h) && h !== 'localhost' && !h.endsWith('.localhost') && !h.endsWith('.local') && h.includes('.');
}
// Réponse de /api/datasets (DatasetSummary[]) -> réseaux de transport en commun ayant des horaires GTFS disponibles :
// [{id, titre, editeur, zones: [noms], gtfs: {url, taille, maj}, tr: [{format, url}]}], triés par titre ; lève si ce n'est pas une liste
export function analyserCatalogue(j) {
  if (!Array.isArray(j)) throw new Error('réponse inattendue');
  const r = [], vus = new Set();
  for (const d of j) {
    if (!d || typeof d !== 'object' || d.type !== 'public-transit' || typeof d.id !== 'string' || !ID_RESEAU.test(d.id) || vus.has(d.id)) continue;
    const res = Array.isArray(d.resources) ? d.resources : [];
    const gtfs = res.filter((x) => x && String(x.format || '').toUpperCase() === 'GTFS' && x.is_available !== false && adresseValide(x.url))
      .sort((a, b) => String(date(b.updated) || '').localeCompare(String(date(a.updated) || '')))[0];
    if (!gtfs) continue;
    const tr = res.filter((x) => x && FORMATS_TR.includes(String(x.format || '').toLowerCase()) && adresseValide(x.url)).slice(0, 6).map((x) => ({ format: String(x.format).toLowerCase(), url: x.url }));
    const zones = (Array.isArray(d.covered_area) ? d.covered_area : []).map((z) => txt(z && z.nom, 60)).filter(Boolean).slice(0, 12);
    vus.add(d.id);
    r.push({ id: d.id, titre: txt(d.title, 120) || d.id, editeur: txt(d.publisher && d.publisher.name, 80), zones,
      gtfs: { url: gtfs.url, taille: Number.isFinite(gtfs.filesize) && gtfs.filesize > 0 ? gtfs.filesize : null, maj: date(gtfs.updated) }, tr });
  }
  return r.sort((a, b) => a.titre.localeCompare(b.titre, 'fr'));
}
// Banc seulement : DOMOWA_TRANSPORTS_ESSAI = http://127.0.0.1:<port> (faux service, boucle locale exclusivement ; toute autre valeur ignorée)
function essai() {
  const m = /^http:\/\/127\.0\.0\.1:(\d{2,5})$/.exec(process.env.DOMOWA_TRANSPORTS_ESSAI || '');
  return m ? { origine: m[0], port: Number(m[1]) } : null;
}
const ENTETES = { 'user-agent': 'domowa' };
// GET d'une adresse -> réponse 200 (redirections HTTPS suivies) ; erreurs courtes sans adresse (journal sûr)
function ouvrir(u, quoi, delai, n = 0, entetes = null) {
  return new Promise((res, rej) => {
    if (!adresseValide(u)) return rej(new Error(quoi + ' : adresse refusée'));
    const x = new URL(u), mod = x.protocol === 'http:' ? http : https;
    const req = mod.request(x, { method: 'GET', headers: { ...ENTETES, accept: '*/*', ...(entetes || {}) }, agent: false }, (r) => {
      if ([301, 302, 303, 307, 308].includes(r.statusCode) && r.headers.location) {
        r.resume(); clearTimeout(t);
        if (n >= REDIRECTIONS || entetes) return rej(new Error(quoi + (entetes ? ' : redirection refusée' : ' : trop de redirections'))); // jamais de clé renvoyée vers une autre adresse
        let suiv; try { suiv = new URL(r.headers.location, u).href; } catch (e) { return rej(new Error(quoi + ' : redirection illisible')); }
        return ouvrir(suiv, quoi, delai, n + 1).then(res, rej);
      }
      clearTimeout(t);
      if (r.statusCode !== 200) { r.resume(); return rej(new Error(quoi + ' : réponse ' + r.statusCode)); }
      res(r);
    });
    const t = setTimeout(() => { req.destroy(); rej(new Error(quoi + ' : délai dépassé')); }, delai);
    req.on('error', (e) => { clearTimeout(t); rej(new Error(e && /CERT|SSL|TLS/i.test(String(e.code || '')) ? quoi + ' : certificat refusé' : quoi + ' injoignable')); });
    req.end();
  });
}
export const adresseCatalogue = () => (essai() ? essai().origine : 'https://' + HOTE) + CHEMIN;
// Catalogue national -> réseaux (analyserCatalogue)
export async function catalogue(o = {}) {
  const r = await ouvrir(o.adresse || adresseCatalogue(), 'catalogue des réseaux', o.delai || CATALOGUE_DELAI);
  const max = o.max || CATALOGUE_MAX;
  return new Promise((res, rej) => {
    let n = 0, fini = false; const m = [];
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(t); e ? rej(e) : res(v); };
    const t = setTimeout(() => { r.destroy(); fin(new Error('catalogue des réseaux : délai dépassé')); }, o.delai || CATALOGUE_DELAI);
    r.on('data', (c) => { n += c.length; if (n > max) { r.destroy(); fin(new Error('catalogue des réseaux : réponse trop longue')); } else m.push(c); });
    r.on('end', () => { try { fin(null, analyserCatalogue(JSON.parse(Buffer.concat(m).toString('utf8')))); } catch (e) { fin(new Error('catalogue des réseaux : réponse illisible')); } });
    r.on('error', () => fin(new Error('catalogue des réseaux injoignable')));
  });
}
// Flux temps réel GTFS-RT d'un réseau (étape transports-temps-reel) : GET de l'adresse que donne le catalogue -> octets (protobuf) ; taille et délai bornés ; rien d'envoyé
export async function lireFlux(u, o = {}) {
  const delai = o.delai || TR_DELAI, max = o.max || TR_MAX;
  const r = await ouvrir(u, 'temps réel', delai);
  return new Promise((res, rej) => {
    let n = 0, fini = false; const m = [];
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(t); e ? rej(e) : res(v); };
    const t = setTimeout(() => { r.destroy(); fin(new Error('temps réel : délai dépassé')); }, delai);
    r.on('data', (c) => { n += c.length; if (n > max) { r.destroy(); fin(new Error('temps réel : réponse trop longue')); } else m.push(c); });
    r.on('end', () => fin(null, Buffer.concat(m)));
    r.on('error', () => fin(new Error('temps réel injoignable')));
  });
}
// Prochains passages d'Île-de-France Mobilités (étape transports-prim ; documentation fonctionnelle PRIM : GET https://prim.iledefrance-mobilites.fr/marketplace/stop-monitoring
// ?MonitoringRef=…, en-tête apikey, réponse SIRI Lite JSON) : hôte unique, sans redirection (la clé ne part jamais ailleurs) ; clé jamais dans l'adresse ni le journal
export const PRIM_HOTE = 'prim.iledefrance-mobilites.fr', PRIM_MAX = 4 * 1024 * 1024;
export const adressePrim = (ref) => (essai() ? essai().origine : 'https://' + PRIM_HOTE) + '/marketplace/stop-monitoring?MonitoringRef=' + encodeURIComponent(ref);
export const lirePrim = (ref, cle, o = {}) => jsonPrim(adressePrim(ref), cle, o);
// Messages d'information trafic d'une ligne (API « Messages Info Trafic » v2 de PRIM, Navitia line_reports : GET /marketplace/v2/navitia/line_reports/lines/<line:IDFM:Cxxxxx>/line_reports,
// même en-tête apikey ; réponse {disruptions, line_reports}, objet Disruption de la documentation Navitia)
export const adresseAlertesPrim = (ligne) => (essai() ? essai().origine : 'https://' + PRIM_HOTE) + '/marketplace/v2/navitia/line_reports/lines/' + encodeURIComponent(ligne) + '/line_reports?count=25';
export const lireAlertesPrim = (ligne, cle, o = {}) => jsonPrim(adresseAlertesPrim(ligne), cle, o);
async function jsonPrim(u, cle, o) {
  if (typeof cle !== 'string' || !cle) throw new Error('temps réel IDF : clé absente');
  const delai = o.delai || TR_DELAI;
  let r;
  try { r = await ouvrir(u, 'temps réel IDF', delai, 0, { apikey: cle, accept: 'application/json' }); }
  catch (e) { throw new Error(/réponse 40[13]/.test(e.message) ? 'temps réel IDF : clé refusée' : e.message); }
  return new Promise((res, rej) => {
    let n = 0, fini = false; const m = [];
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(t); e ? rej(e) : res(v); };
    const t = setTimeout(() => { r.destroy(); fin(new Error('temps réel IDF : délai dépassé')); }, delai);
    r.on('data', (c) => { n += c.length; if (n > PRIM_MAX) { r.destroy(); fin(new Error('temps réel IDF : réponse trop longue')); } else m.push(c); });
    r.on('end', () => { try { fin(null, JSON.parse(Buffer.concat(m).toString('utf8'))); } catch (e) { fin(new Error('temps réel IDF : réponse illisible')); } });
    r.on('error', () => fin(new Error('temps réel IDF injoignable')));
  });
}
// Télécharge les horaires d'un réseau dans fichier (écriture atomique) ; avance(octets) ; plafond de taille, délai d'inactivité ; -> octets écrits
export async function telecharger(u, fichier, o = {}) {
  const r = await ouvrir(u, 'horaires du réseau', o.inactivite || INACTIVITE);
  const max = o.max || GTFS_MAX, inactivite = o.inactivite || INACTIVITE, avance = o.avance || (() => {});
  let n = 0, t = null;
  const veille = (flux) => { clearTimeout(t); t = setTimeout(() => flux.destroy(new Error('horaires du réseau : délai dépassé')), inactivite); };
  const compte = new Transform({
    transform(c, _, cb) { n += c.length; veille(compte); if (n > max) return cb(new Error('horaires du réseau : fichier trop grand')); avance(n); cb(null, c); },
  });
  veille(compte);
  r.on('error', (e) => compte.destroy(e));
  try { await ecrireAtomiqueFlux(fichier, r.pipe(compte), 0o600); } catch (e) { throw new Error(/^horaires du réseau/.test(e.message) ? e.message : 'horaires du réseau : téléchargement interrompu'); } finally { clearTimeout(t); }
  return n;
}
// FIN
