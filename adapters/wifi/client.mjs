// @zone wifi | Client HTTP local des appareils Wi-Fi ouverts (règle « Wi-Fi local » de .claude/rules/ajout.md) : Tasmota, ESPHome, WLED. HTTP sur le port 80, adresses IPv4 privées
// seulement, aucune redirection suivie (3xx : WF_HTTPS), réponse de 256 Ko au plus, délai borné, un appel à la fois par adresse (petits microcontrôleurs : peu de connexions).
// Authentification (ESPHome, documentation « Web Server Component », auth: basic | digest) : Basic, ou Digest MD5 / SHA-256 (RFC 7616) sur défi ; Tasmota : paramètres user et
// password de l'adresse (documentation « Commands », with Web Requests), construits par tasmota.mjs. Identifiants jamais journalisés ; erreurs : codes WF_*, jamais e.message ni l'adresse.
import http from 'node:http';
import crypto from 'node:crypto';
import { privee } from '../../core/reseau.mjs';

export const MAX = 256 * 1024;
export const DELAI = 4000;
export const erreurCode = (code, extra) => Object.assign(new Error(code), { code }, extra || {});
const verifier = (adresse) => { if (!privee(adresse)) throw erreurCode('WF_ADRESSE'); };

// Défi WWW-Authenticate -> {schema: basic} | {schema: digest, realm, nonce, qop, algorithm, opaque} | null
export function lireDefi(h) {
  const t = typeof h === 'string' ? h.trim() : '';
  if (/^Basic\b/i.test(t)) { const m = /realm="([^"]{0,100})"/i.exec(t); return { schema: 'basic', realm: m ? m[1] : '' }; }
  if (!/^Digest\s/i.test(t)) return null;
  const o = {};
  const re = /([a-zA-Z]+)\s*=\s*(?:"([^"]*)"|([^,\s]+))/g;
  let m;
  while ((m = re.exec(t.slice(6)))) o[m[1].toLowerCase()] = m[2] !== undefined ? m[2] : m[3];
  if (!o.realm || !o.nonce || o.realm.length > 100 || o.nonce.length > 400) return null;
  const alg = String(o.algorithm || 'MD5').toUpperCase();
  if (alg !== 'MD5' && alg !== 'SHA-256') return null;
  const qop = o.qop ? (String(o.qop).split(',').map((x) => x.trim()).includes('auth') ? 'auth' : null) : '';
  if (qop === null) return null;
  return { schema: 'digest', realm: o.realm, nonce: o.nonce, qop, algorithm: alg, opaque: o.opaque || null };
}
const H = (alg, t) => crypto.createHash(alg === 'SHA-256' ? 'sha256' : 'md5').update(t).digest('hex');
// En-tête Authorization d'un défi Digest (RFC 7616 ; qop auth ou absent)
export function enteteDigest(defi, id, methode, uri, cnonce = crypto.randomBytes(8).toString('hex'), nc = '00000001') {
  const ha1 = H(defi.algorithm, id.utilisateur + ':' + defi.realm + ':' + id.mdp), ha2 = H(defi.algorithm, methode + ':' + uri);
  const rep = defi.qop ? H(defi.algorithm, [ha1, defi.nonce, nc, cnonce, 'auth', ha2].join(':')) : H(defi.algorithm, [ha1, defi.nonce, ha2].join(':'));
  const q = (v) => String(v).replace(/["\\]/g, '');
  return 'Digest username="' + q(id.utilisateur) + '", realm="' + q(defi.realm) + '", nonce="' + q(defi.nonce) + '", uri="' + q(uri) + '", algorithm=' + defi.algorithm + ', response="' + rep + '"'
    + (defi.qop ? ', qop=auth, nc=' + nc + ', cnonce="' + cnonce + '"' : '') + (defi.opaque ? ', opaque="' + q(defi.opaque) + '"' : '');
}
export const enteteBasic = (id) => 'Basic ' + Buffer.from(id.utilisateur + ':' + id.mdp, 'utf8').toString('base64');

function brut(adresse, methode, chemin, corps, entetes, delai) {
  return new Promise((resolve, reject) => {
    let fini = false;
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(minuteur); e ? reject(e) : resolve(v); };
    const texte = corps === null || corps === undefined ? null : JSON.stringify(corps);
    const h = { Accept: 'application/json', ...(texte !== null ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texte) } : (methode === 'POST' ? { 'Content-Length': 0 } : {})), ...entetes };
    const req = http.request({ host: adresse, port: 80, path: chemin, method: methode, agent: false, headers: h }, (res) => {
      const s = res.statusCode;
      if (s >= 300 && s < 400) { res.resume(); fin(erreurCode('WF_HTTPS', { statut: s })); req.destroy(); return; }
      const morceaux = []; let taille = 0;
      res.on('data', (c) => { taille += c.length; if (taille > MAX) { fin(erreurCode('WF_TROP')); req.destroy(); return; } morceaux.push(c); });
      res.on('end', () => {
        const t = Buffer.concat(morceaux).toString('utf8');
        let j;
        try { j = JSON.parse(t); } catch (e) { j = undefined; }
        fin(null, { statut: s, json: j, texte: t.slice(0, 2000), defi: s === 401 ? lireDefi(res.headers['www-authenticate']) : null });
      });
      res.on('error', () => fin(erreurCode('WF_RESEAU')));
    });
    const minuteur = setTimeout(() => { fin(erreurCode('WF_DELAI')); req.destroy(); }, delai);
    req.on('error', () => fin(erreurCode('WF_RESEAU')));
    req.end(texte === null ? undefined : texte);
  });
}

// Un appel à la fois par adresse
const files = new Map();
function enFile(adresse, fn) {
  const p = (files.get(adresse) || Promise.resolve()).catch(() => {}).then(fn);
  const q = p.catch(() => {});
  files.set(adresse, q);
  q.then(() => { if (files.get(adresse) === q) files.delete(adresse); });
  return p;
}
// Défi Digest gardé par adresse (mémoire) : évite un aller-retour 401 par appel
const defis = new Map();
let nc = 1;
// Requête -> {statut, json, texte} ; id : {utilisateur, mdp} ou null. 401 sans id : WF_MDP (rendre401 : réponse rendue telle quelle) ; refusé avec id : WF_MDP_FAUX.
export function requete(adresse, methode, chemin, { corps = null, id = null, delai = DELAI, rendre401 = false } = {}) {
  verifier(adresse);
  if (typeof chemin !== 'string' || !chemin.startsWith('/') || chemin.length > 1500) return Promise.reject(erreurCode('WF_HTTP'));
  return enFile(adresse, async () => {
    let d = id ? defis.get(adresse) : null;
    for (let essai = 0; essai < 2; essai++) {
      const ent = {};
      if (id && d) ent.Authorization = d.schema === 'basic' ? enteteBasic(id) : enteteDigest(d, id, methode, chemin, undefined, (nc++ % 0xffffff).toString(16).padStart(8, '0'));
      const r = await brut(adresse, methode, chemin, corps, ent, delai);
      if (r.statut !== 401 || (rendre401 && !id)) return r;
      if (!id) throw erreurCode('WF_MDP', { defi: r.defi });
      if (!r.defi) throw erreurCode('WF_MDP_FAUX');
      if (ent.Authorization && !(r.defi.schema === 'digest' && d && d.schema === 'digest' && d.nonce !== r.defi.nonce)) { defis.delete(adresse); throw erreurCode('WF_MDP_FAUX'); }
      d = r.defi; defis.set(adresse, d);
    }
    throw erreurCode('WF_MDP_FAUX');
  });
}
export const oublier = (adresse) => defis.delete(adresse);
export const json = async (adresse, methode, chemin, o) => {
  const r = await requete(adresse, methode, chemin, o);
  if (r.statut !== 200) throw erreurCode(r.statut === 404 ? 'WF_ABSENT' : 'WF_HTTP', { statut: r.statut });
  return r;
};

// Flux d'événements (text/event-stream, ESPHome /events) : rappel(type, données) pour chaque événement ; -> {fermer()} ; fin(erreur?) à la fermeture.
// Entêtes : id (Basic seulement : un flux ne rejoue pas un défi Digest ; Digest : signé d'après le dernier défi connu de l'adresse).
export function flux(adresse, chemin, { id = null, rappel, fin, delaiOuverture = DELAI } = {}) {
  verifier(adresse);
  let fermee = false, req = null;
  const finir = (e) => { if (fermee) return; fermee = true; try { if (req) req.destroy(); } catch (x) { /* rien */ } if (fin) fin(e || null); };
  const ent = { Accept: 'text/event-stream' };
  const d = id ? defis.get(adresse) : null;
  if (id) ent.Authorization = d && d.schema === 'digest' ? enteteDigest(d, id, 'GET', chemin, undefined, (nc++ % 0xffffff).toString(16).padStart(8, '0')) : enteteBasic(id);
  const t = setTimeout(() => finir(erreurCode('WF_DELAI')), delaiOuverture);
  req = http.request({ host: adresse, port: 80, path: chemin, method: 'GET', agent: false, headers: ent }, (res) => {
    clearTimeout(t);
    if (res.statusCode === 401) {
      const df = lireDefi(res.headers['www-authenticate']);
      if (df) defis.set(adresse, df);
      res.resume();
      // défi neuf (nonce changé, ou Digest demandé) : WF_DEFI, à rouvrir aussitôt ; sinon identifiants refusés
      finir(erreurCode(!id ? 'WF_MDP' : df && df.schema === 'digest' && (!d || d.schema !== 'digest' || d.nonce !== df.nonce) ? 'WF_DEFI' : 'WF_MDP_FAUX', { defi: df }));
      return;
    }
    if (res.statusCode >= 300 && res.statusCode < 400) { res.resume(); finir(erreurCode('WF_HTTPS')); return; }
    if (res.statusCode !== 200 || !/text\/event-stream/i.test(String(res.headers['content-type']))) { res.resume(); finir(erreurCode(res.statusCode === 404 ? 'WF_ABSENT' : 'WF_HTTP', { statut: res.statusCode })); return; }
    res.setEncoding('utf8');
    let tampon = '';
    res.on('data', (c) => {
      tampon += c;
      if (tampon.length > MAX) { finir(erreurCode('WF_TROP')); return; }
      let i;
      while ((i = tampon.search(/\r?\n\r?\n/)) >= 0) {
        const bloc = tampon.slice(0, i); tampon = tampon.slice(i).replace(/^\r?\n\r?\n/, '');
        let type = 'message'; const data = [];
        for (const l of bloc.split(/\r?\n/)) { if (l.startsWith('event:')) type = l.slice(6).trim(); else if (l.startsWith('data:')) data.push(l.slice(5).replace(/^ /, '')); }
        if (data.length && rappel) { try { rappel(type, data.join('\n')); } catch (e) { /* événement illisible */ } }
        if (fermee) return;
      }
    });
    res.on('end', () => finir(null));
    res.on('error', () => finir(erreurCode('WF_RESEAU')));
  });
  req.on('error', () => { clearTimeout(t); finir(erreurCode('WF_RESEAU')); });
  req.end();
  return { fermer: () => { clearTimeout(t); finir(null); } };
}
// FIN
