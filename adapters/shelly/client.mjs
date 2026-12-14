// @zone shelly | Client RPC des Shelly Gen2+ (règle « Shelly » de .claude/rules/ajout.md ; documentation officielle shelly-api-docs.shelly.cloud/gen2 : canaux RPC, POST /rpc avec la trame complète
// {id, method, params} et réponse {id, src, result | error} ; GET /shelly = Shelly.GetDeviceInfo, jamais protégé ; authentification Digest SHA-256 : utilisateur admin, royaume = identifiant
// de l'appareil, ha1 = SHA256(admin:royaume:mot de passe) gardé à la place du mot de passe, ha2 = SHA256(POST:/rpc) en HTTP, réponse = SHA256(ha1:nonce:nc:cnonce:auth:ha2),
// nonce réutilisable avec nc croissant, 401 stale=true -> nouveau nonce). HTTP local sur le port 80, adresses IPv4 privées seulement, aucune redirection suivie (3xx : HTTPS imposé par
// les firmwares 2.0 de l'UE), réponse de 256 Ko au plus. Erreurs : codes SH_* (traduits par erreur() de index.mjs), jamais e.message ni l'adresse dans un journal.
// Étape shelly-https (documentation officielle « Setting up HTTPS on your Shelly device » et « Shelly and EU RED », lues le 14/12) : firmware 2.0+ de l'UE : port 80 redirigé (3xx vers
// https://) -> HTTPS sur le port 443, TLS 1.2 au moins, certificat émis par l'autorité privée Shelly ; vérifié contre la seule chaîne de confiance Shelly collée par l'utilisateur
// (donnees/shelly-confiance.json, règle « Shelly »), rejectUnauthorized: true, nom d'hôte non contrôlé (appareil joint par IP, comme le hub DIRIGERA), jamais d'épinglage ni d'exception.
// Sans chaîne : SH_HTTPS ; certificat refusé : SH_TLS. Le mode HTTPS d'une adresse est appris à la redirection (mémoire) ; Digest inchangé (ha2 = SHA256(POST:/rpc)).
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import { privee } from '../../core/reseau.mjs';
import { lireStrict, ecrireJson, signalerIllisible } from '../../core/outils.mjs';

export const MAX = 256 * 1024;
export const DELAI = 4000;
export const erreurCode = (code, extra) => Object.assign(new Error(code), { code }, extra || {});
const sha = (t) => crypto.createHash('sha256').update(t).digest('hex');
// ha1 (documentation « Authentication ») : jamais le mot de passe lui-même sur disque
export const ha1De = (royaume, mdp) => sha('admin:' + royaume + ':' + mdp);
// Défi WWW-Authenticate : Digest qop="auth", realm="…", nonce="…", algorithm=SHA-256[, stale=true] -> {realm, nonce, qop, algorithm, stale} | null
export function lireDefi(h) {
  const t = typeof h === 'string' ? h.trim() : '';
  if (!/^Digest\s/i.test(t)) return null;
  const o = {};
  const re = /([a-zA-Z]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g;
  let m;
  while ((m = re.exec(t.slice(6)))) o[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  if (!o.realm || !o.nonce || o.realm.length > 100 || o.nonce.length > 400) return null;
  if (o.algorithm && o.algorithm.toUpperCase() !== 'SHA-256') return null;
  return { realm: o.realm, nonce: o.nonce, qop: o.qop || 'auth', algorithm: 'SHA-256', stale: String(o.stale).toLowerCase() === 'true' };
}
export const reponseDigest = (ha1, nonce, nc, cnonce, methode, uri) => sha([ha1, nonce, nc, cnonce, 'auth', sha(methode + ':' + uri)].join(':'));
// En-tête Authorization (RFC 7616, forme envoyée par curl --anyauth que montre la documentation)
export function enteteDigest(defi, ha1, n, cnonce, uri = '/rpc') {
  const nc = n.toString(16).padStart(8, '0');
  const r = reponseDigest(ha1, defi.nonce, nc, cnonce, 'POST', uri);
  return 'Digest username="admin", realm="' + defi.realm + '", nonce="' + defi.nonce + '", uri="' + uri + '", algorithm=SHA-256, response="' + r + '", qop=auth, nc=' + nc + ', cnonce="' + cnonce + '"';
}

// Nonce gardé par adresse (mémoire seulement) : {defi, n}
const nonces = new Map();
let compteur = 1;

// Chaîne de confiance Shelly : donnees/shelly-confiance.json {v: 1, pem, ajoute_le} (certificats publics seulement, sans secret ; absent = aucune ; illisible : aucune, jamais réécrit, 409)
export const CONFIANCE = 'shelly-confiance.json';
const PEM_RE = /-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+?-----END CERTIFICATE-----/g;
// Texte collé -> {pem, certificats: [{sujet, expire}]} ; lève SH_CONFIANCE_* (clé privée, rien de lisible, autre chose qu'une autorité, expiré, plus de 8)
export function validerConfiance(texte) {
  const t = typeof texte === 'string' ? texte : '';
  if (/PRIVATE\s+KEY/.test(t)) throw erreurCode('SH_CONFIANCE_CLE'); // motif sans le texte littéral (contrôle de publication : aucune clé privée dans le dépôt)
  const blocs = t.match(PEM_RE) || [];
  if (!blocs.length || blocs.length > 8) throw erreurCode('SH_CONFIANCE_PEM');
  const certificats = blocs.map((b) => {
    let c;
    try { c = new crypto.X509Certificate(b); } catch (e) { throw erreurCode('SH_CONFIANCE_PEM'); }
    if (!c.ca) throw erreurCode('SH_CONFIANCE_CA');
    if (Date.parse(c.validTo) <= Date.now()) throw erreurCode('SH_CONFIANCE_EXPIRE');
    const cn = /(?:^|\n)CN=([^\n]*)/.exec(c.subject);
    return { sujet: (cn ? cn[1] : c.subject).slice(0, 80), expire: new Date(Date.parse(c.validTo)).toISOString() };
  });
  return { pem: blocs.map((b) => b.replace(/\r/g, '')).join('\n') + '\n', certificats };
}
// -> {pem, certificats, lisible} (relue à chaque usage : petit fichier)
export function lireConfiance() {
  const r = lireStrict(CONFIANCE);
  if (r.etat === 'absent') return { pem: null, certificats: [], lisible: true };
  try {
    if (r.etat === 'ok' && r.valeur && r.valeur.v === 1 && r.valeur.pem === null) return { pem: null, certificats: [], lisible: true }; // chaîne effacée
    if (r.etat !== 'ok' || !r.valeur || typeof r.valeur.pem !== 'string') throw new Error('forme');
    const v = validerConfiance(r.valeur.pem);
    return { pem: v.pem, certificats: v.certificats, lisible: true };
  } catch (e) {
    if (r.etat === 'ok') signalerIllisible(CONFIANCE);
    return { pem: null, certificats: [], lisible: false };
  }
}
// pem null : chaîne effacée
export function ecrireConfiance(pem) {
  if (!lireConfiance().lisible) throw erreurCode('SH_CONFIANCE_ILLISIBLE');
  const v = pem === null ? null : validerConfiance(pem);
  ecrireJson(CONFIANCE, { v: 1, pem: v ? v.pem : null, ajoute_le: new Date().toISOString() }, 1);
  return lireConfiance();
}
const securises = new Set(); // adresses passées en HTTPS (redirection vue)
const TLS = new Set(['UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'UNABLE_TO_GET_ISSUER_CERT', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'SELF_SIGNED_CERT_IN_CHAIN', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED', 'CERT_NOT_YET_VALID', 'CERT_SIGNATURE_FAILURE', 'CERT_UNTRUSTED', 'CERT_REJECTED', 'ERR_TLS_CERT_ALTNAME_INVALID']);
function requete(adresse, methode, chemin, corps, entetes, delai) {
  if (!securises.has(adresse)) return requete1(adresse, methode, chemin, corps, entetes, delai, false).catch((e) => {
    if (e.code !== 'SH_HTTPS' || !e.versHttps) throw e;
    securises.add(adresse);
    return requete1(adresse, methode, chemin, corps, entetes, delai, true);
  });
  return requete1(adresse, methode, chemin, corps, entetes, delai, true);
}
function requete1(adresse, methode, chemin, corps, entetes, delai, sur) {
  return new Promise((resolve, reject) => {
    const ca = sur ? lireConfiance().pem : null;
    if (sur && !ca) { reject(erreurCode('SH_HTTPS')); return; }
    let fini = false;
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(minuteur); e ? reject(e) : resolve(v); };
    const texte = corps === null ? null : JSON.stringify(corps);
    const h = { Accept: 'application/json', ...(texte !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texte) } : {}), ...entetes };
    const o = { host: adresse, port: sur ? 443 : 80, path: chemin, method: methode, agent: false, headers: h };
    if (sur) Object.assign(o, { ca, rejectUnauthorized: true, minVersion: 'TLSv1.2', checkServerIdentity: () => undefined }); // chaîne Shelly seule ; nom d'hôte non contrôlé (IP)
    const req = (sur ? https : http).request(o, (res) => {
      const s = res.statusCode;
      if (s >= 300 && s < 400) { res.resume(); fin(erreurCode('SH_HTTPS', { statut: s, versHttps: !sur && /^https:\/\//i.test(String(res.headers.location || '')) && !!lireConfiance().pem })); req.destroy(); return; }
      const morceaux = []; let taille = 0;
      res.on('data', (c) => { taille += c.length; if (taille > MAX) { fin(erreurCode('SH_TROP')); req.destroy(); return; } morceaux.push(c); });
      res.on('end', () => {
        if (s === 401) { fin(null, { statut: 401, defi: lireDefi(res.headers['www-authenticate']) }); return; }
        let j = null;
        try { j = JSON.parse(Buffer.concat(morceaux).toString('utf8')); } catch (e) { j = undefined; }
        fin(null, { statut: s, json: j });
      });
      res.on('error', () => fin(erreurCode('SH_RESEAU')));
    });
    const minuteur = setTimeout(() => { fin(erreurCode('SH_DELAI')); req.destroy(); }, delai);
    req.on('error', (e) => fin(erreurCode(sur && e && (TLS.has(e.code) || /^ERR_SSL|^ERR_TLS/.test(String(e.code))) ? 'SH_TLS' : 'SH_RESEAU')));
    req.end(texte === null ? undefined : texte);
  });
}
const verifier = (adresse) => { if (!privee(adresse)) throw erreurCode('SH_ADRESSE'); };

// GET /shelly (Shelly.GetDeviceInfo, jamais protégé) -> {id, model, gen, ver, app, auth_en, ...}
export async function info(adresse, { delai = DELAI } = {}) {
  verifier(adresse);
  const r = await requete(adresse, 'GET', '/shelly', null, {}, delai);
  if (r.statut !== 200 || !r.json || typeof r.json !== 'object') throw erreurCode('SH_PAS_SHELLY', { statut: r.statut });
  return r.json;
}

// Appel RPC (POST /rpc, trame complète) -> result ; ha1 : null si l'appareil n'a pas de mot de passe. 401 sans ha1 : SH_MDP ; 401 avec ha1 : le nonce du défi est repris (nc à 1),
// réponse signée refusée deux fois : SH_MDP_FAUX. Un appel à la fois par adresse (nc toujours croissant à l'arrivée, comme l'exige l'appareil).
const files = new Map();
export function rpc(adresse, methode, params, o = {}) {
  const avant = files.get(adresse) || Promise.resolve();
  const p = avant.catch(() => {}).then(() => rpcSeul(adresse, methode, params, o));
  const q = p.catch(() => {});
  files.set(adresse, q);
  q.then(() => { if (files.get(adresse) === q) files.delete(adresse); });
  return p;
}
async function rpcSeul(adresse, methode, params, { ha1 = null, delai = DELAI } = {}) {
  verifier(adresse);
  const trame = { id: compteur++ % 100000, method: methode, ...(params ? { params } : {}) };
  let refus = 0;
  for (let essai = 0; essai < 4; essai++) {
    const g = nonces.get(adresse);
    const ent = {};
    if (ha1 && g) { g.n++; ent.Authorization = enteteDigest(g.defi, ha1, g.n, crypto.randomBytes(8).toString('hex')); }
    const r = await requete(adresse, 'POST', '/rpc', trame, ent, delai);
    if (r.statut === 401) {
      if (!ha1) throw erreurCode('SH_MDP');
      if (!r.defi) throw erreurCode('SH_MDP_FAUX');
      nonces.set(adresse, { defi: r.defi, n: 0 }); // nonce neuf (premier appel, périmé, ou nonce oublié après un redémarrage)
      if (ent.Authorization && ++refus >= 2) throw erreurCode('SH_MDP_FAUX'); // réponse signée refusée deux fois, nonce neuf compris : mot de passe faux
      continue;
    }
    if (r.statut !== 200 || !r.json || typeof r.json !== 'object') throw erreurCode('SH_HTTP', { statut: r.statut });
    if (r.json.error) throw erreurCode('SH_REFUS', { rpc: Number(r.json.error.code) || 0 });
    return r.json.result;
  }
  throw erreurCode('SH_MDP_FAUX');
}
export const oublierNonce = (adresse) => { nonces.delete(adresse); securises.delete(adresse); };
// FIN
