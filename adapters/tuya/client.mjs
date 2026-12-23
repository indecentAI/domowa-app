// @zone tuya | Liaison TCP avec un appareil Tuya du réseau local (port 6668, IPv4 privées seules) : ouvrir({adresse, id, cle, version}) négocie la clé de session (3.4, 3.5), lit l'état, puis
// garde la liaison (battement toutes les 10 s, fermée après 60 s sans lecture ou 25 s sans réponse) ; états poussés par l'appareil ajoutés à dps. Une commande : un envoi, jamais renvoyé.
// Erreurs TY_* sans adresse, identifiant ni clé (traduites par index.mjs).
import net from 'node:net';
import crypto from 'node:crypto';
import { privee } from '../../core/reseau.mjs';
import { CMD, encoder, decouper, decoder, cleSession, sceau } from './trames.mjs';

export const PORT = 6668;
const BATTEMENT = 10000, SILENCE = 25000, REPOS = 60000;
const err = (code) => Object.assign(new Error(code), { code });
// Points demandés un à un aux appareils qui refusent la lecture générale (« data unvalid »)
const POINTS = ['1', '2', '3', '4', '5', '6', '18', '19', '20', '21', '22', '23', '60', '62', '63'];

// Port ouvert ? (identification sans clé)
export function repond(adresse, delai) {
  if (!privee(adresse)) return Promise.resolve(false);
  return new Promise((res) => {
    const s = net.connect({ host: adresse, port: PORT });
    const fin = (v) => { clearTimeout(t); s.destroy(); res(v); };
    const t = setTimeout(() => fin(false), delai);
    s.on('connect', () => fin(true)); s.on('error', () => fin(false));
  });
}

export function ouvrir({ adresse, id, cle, version }, delai) {
  if (!privee(adresse)) return Promise.reject(err('TY_ADRESSE'));
  const locale = Buffer.from(cle, 'latin1'), neuf = version !== '3.3';
  let session = locale, seq = 0, tampon = Buffer.alloc(0), attente = null, recu = Date.now(), usage = Date.now(), battement = null, file = Promise.resolve();
  const s = net.connect({ host: adresse, port: PORT });
  s.setNoDelay(true);
  const l = { ouvert: false, dps: {}, vu: null };
  const envoyer = (cmd, charge) => s.write(encoder(version, session, ++seq, cmd, Buffer.isBuffer(charge) ? charge : Buffer.from(JSON.stringify(charge))));
  function fermer(e) {
    l.ouvert = false; clearInterval(battement); s.destroy();
    if (attente) attente.non(e || err('TY_RESEAU'));
  }
  // Une demande à la fois : juge(trame) rend true quand la réponse est la bonne
  function attendre(juge, ms, envoi) {
    const p = file.then(() => new Promise((ok, non) => {
      const fin = (f) => (v) => { clearTimeout(t); attente = null; f(v); };
      const t = setTimeout(() => attente && attente.non(err('TY_DELAI')), ms);
      attente = { juge, ok: fin(ok), non: fin(non) };
      if (s.destroyed) { attente.non(err('TY_RESEAU')); return; }
      envoi();
    }));
    file = p.catch(() => {});
    return p;
  }
  function objet(charge) { try { const j = JSON.parse(charge.toString('utf8')); return j && typeof j === 'object' ? j : null; } catch (e) { return null; } }
  function noter(t) {
    const j = objet(t.charge), d = j && (j.dps || (j.data && j.data.dps));
    if (!d || typeof d !== 'object') return;
    for (const k of Object.keys(d)) if (/^\d{1,3}$/.test(k) && ['boolean', 'number', 'string'].includes(typeof d[k])) l.dps[k] = typeof d[k] === 'string' ? d[k].slice(0, 200) : d[k];
    l.vu = new Date().toISOString(); t.etat = d;
  }
  s.on('data', (d) => {
    recu = Date.now();
    try {
      const r = decouper(Buffer.concat([tampon, d])); tampon = r.reste;
      for (const x of r.trames) {
        const t = decoder(version, session, x);
        noter(t);
        if (attente && attente.juge(t)) attente.ok(t);
      }
    } catch (e) { fermer(e && /^TY_/.test(e.code) ? e : err('TY_TRAME')); }
  });
  s.on('error', () => fermer());
  s.on('close', () => fermer());

  // État complet ; appareil qui refuse la lecture générale : points demandés un à un (valeurs nulles), comme les deux bibliothèques lues
  async function lire(ms) {
    usage = Date.now();
    const t0 = String(Math.floor(Date.now() / 1000));
    const lu = (x) => x.cmd === (neuf ? CMD.LECTURE_34 : CMD.LECTURE) || (x.etat && Object.keys(x.etat).length > 2); // un changement poussé (un ou deux points) n'est pas la réponse
    let t = await attendre(lu, ms, () => envoyer(neuf ? CMD.LECTURE_34 : CMD.LECTURE, neuf ? {} : { gwId: id, devId: id, uid: id, t: t0 }));
    if (!t.etat && /unvalid|format error/.test(t.charge.toString('latin1')) && !neuf) {
      t = await attendre((x) => !!x.etat, ms, () => envoyer(CMD.COMMANDE_34, { devId: id, uid: id, t: t0, dps: Object.fromEntries(POINTS.map((k) => [k, null])) }));
    }
    if (!t.etat) throw err('TY_CLE');
    return l.dps;
  }
  l.lire = lire;
  l.toucher = () => { usage = Date.now(); };
  // Commande : {point: valeur} ; acceptée quand l'appareil accuse réception ou pousse la valeur écrite ; code de retour non nul : refusée
  l.ecrire = async (dps, ms) => {
    usage = Date.now();
    const t0 = Math.floor(Date.now() / 1000), cmd = neuf ? CMD.COMMANDE_34 : CMD.COMMANDE;
    const t = await attendre((x) => x.cmd === cmd || (x.cmd === CMD.ETAT && x.etat && Object.keys(dps).some((k) => x.etat[k] === dps[k])), ms, () => envoyer(cmd, neuf ? { protocol: 5, t: t0, data: { dps } } : { devId: id, uid: id, t: String(t0), dps }));
    if (t.retour) throw err('TY_REFUS');
  };
  l.fermer = () => fermer();

  const arret = Date.now() + delai, reste = () => Math.max(1, arret - Date.now());
  let joint = false;
  return (async () => {
    try {
      await attendre(() => false, reste(), () => s.once('connect', () => attente && attente.ok())).catch((e) => { throw e.code === 'TY_DELAI' ? err('TY_RESEAU') : e; });
      joint = true;
      if (neuf) {
        const a = crypto.randomBytes(16);
        const r = await attendre((t) => t.cmd === CMD.NEG_REPONSE, reste(), () => envoyer(CMD.NEG_DEBUT, a));
        if (r.charge.length < 48) throw err('TY_CLE');
        const c = r.charge.subarray(r.charge.length - 48), b = Buffer.from(c.subarray(0, 16));
        if (!crypto.timingSafeEqual(c.subarray(16), sceau(locale, a))) throw err('TY_CLE');
        envoyer(CMD.NEG_FIN, sceau(locale, b));
        session = cleSession(version, locale, a, b);
      }
      await lire(reste());
    } catch (e) {
      fermer(e);
      throw joint && ['TY_RESEAU', 'TY_DELAI', 'TY_TRAME'].includes(e.code) ? err('TY_CLE') : e; // liaison établie puis coupée ou muette : clé ou version refusée
    }
    l.ouvert = true;
    battement = setInterval(() => {
      if (Date.now() - recu > SILENCE || Date.now() - usage > REPOS) { fermer(); return; }
      envoyer(CMD.BATTEMENT, neuf ? Buffer.alloc(0) : { gwId: id, devId: id });
    }, BATTEMENT);
    battement.unref();
    return l;
  })();
}
// FIN
