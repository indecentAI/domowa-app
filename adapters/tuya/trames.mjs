// @zone tuya | Protocole Tuya local, fonctions pures (règle « Tuya » de .claude/rules/ajout.md) : trames 55AA (3.3 : AES-ECB et CRC32 ; 3.4 : AES-ECB et HMAC-SHA256) et 6699
// (3.5 : AES-GCM), clé de session (3.4, 3.5). Tuya ne documente pas ce protocole : format lu dans le code de deux bibliothèques libres (tuyapi 7.7.2, tinytuya), réécrit sans dépendance.
import crypto from 'node:crypto';
import zlib from 'node:zlib';

export const CMD = Object.freeze({ NEG_DEBUT: 3, NEG_REPONSE: 4, NEG_FIN: 5, COMMANDE: 7, ETAT: 8, BATTEMENT: 9, LECTURE: 10, COMMANDE_34: 13, LECTURE_34: 16 });
export const VERSIONS = Object.freeze(['3.3', '3.4', '3.5']);
export const TRAME_MAX = 65536;
const SANS_ENTETE = new Set([CMD.NEG_DEBUT, CMD.NEG_REPONSE, CMD.NEG_FIN, CMD.BATTEMENT, CMD.LECTURE, CMD.LECTURE_34]);
const err = (code) => Object.assign(new Error(code), { code });

const crc32 = zlib.crc32 || ((b) => { let c = ~0; for (const o of b) { c ^= o; for (let i = 0; i < 8; i++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0); } return ~c >>> 0; }); // zlib.crc32 : Node 22.2 et plus
const hmac = (cle, d) => crypto.createHmac('sha256', cle).update(d).digest();
function ecb(cle, d, bourrage = true) { const c = crypto.createCipheriv('aes-128-ecb', cle, null); c.setAutoPadding(bourrage); return Buffer.concat([c.update(d), c.final()]); }
function deEcb(cle, d) { const c = crypto.createDecipheriv('aes-128-ecb', cle, null); return Buffer.concat([c.update(d), c.final()]); }
function entete(n, valeurs) { const b = Buffer.alloc(n); for (const [v, pos] of valeurs) b.writeUInt32BE(v, pos); return b; }

// charge : Buffer clair ; retour (essais seulement : trames d'un appareil) : code de retour placé devant la charge -> trame complète
export function encoder(version, cle, seq, cmd, charge, retour = null) {
  let d = SANS_ENTETE.has(cmd) || (retour !== null && !charge.length) ? charge : Buffer.concat([Buffer.from(version), Buffer.alloc(12), version === '3.3' ? Buffer.alloc(0) : charge]);
  const ret = retour === null ? Buffer.alloc(0) : entete(4, [[retour, 0]]);
  if (version === '3.5') {
    const iv = crypto.randomBytes(12), clair = Buffer.concat([ret, d]), h = entete(18, [[0x6699, 0], [seq, 6], [cmd, 10], [clair.length + 28, 14]]);
    const c = crypto.createCipheriv('aes-128-gcm', cle, iv); c.setAAD(h.subarray(4));
    return Buffer.concat([h, iv, c.update(clair), c.final(), c.getAuthTag(), entete(4, [[0x9966, 0]])]);
  }
  // 3.3 : l'en-tête de version reste en clair devant la charge chiffrée ; 3.4 : il est chiffré avec elle
  if (version === '3.4') d = ecb(cle, d);
  else if (d !== charge) d = Buffer.concat([d, ecb(cle, charge)]);
  else if (retour === null || charge.length) d = ecb(cle, charge);
  const fin = version === '3.4' ? 36 : 8;
  const t = Buffer.concat([entete(16, [[0x55aa, 0], [seq, 4], [cmd, 8], [ret.length + d.length + fin, 12]]), ret, d]);
  return Buffer.concat([t, version === '3.4' ? hmac(cle, t) : entete(4, [[crc32(t), 0]]), entete(4, [[0xaa55, 0]])]);
}

// Découpe le tampon reçu -> {trames: [Buffer], reste} ; préfixe inconnu ou longueur excessive : erreur TY_TRAME
export function decouper(tampon) {
  const trames = [];
  while (tampon.length >= 18) {
    const p = tampon.readUInt32BE(0), l = p === 0x55aa ? tampon.readUInt32BE(12) + 16 : p === 0x6699 ? tampon.readUInt32BE(14) + 22 : 0;
    if (l < 24 || l > TRAME_MAX) throw err('TY_TRAME');
    if (tampon.length < l) break;
    trames.push(tampon.subarray(0, l)); tampon = tampon.subarray(l);
  }
  return { trames, reste: tampon };
}

// Trame reçue d'un appareil -> {cmd, retour, charge: Buffer clair} ; sceau faux : TY_CLE
export function decoder(version, cle, t) {
  if (t.readUInt32BE(0) === 0x6699) {
    if (version !== '3.5' || t.length < 50) throw err('TY_CLE');
    let d;
    try {
      const c = crypto.createDecipheriv('aes-128-gcm', cle, t.subarray(18, 30), { authTagLength: 16 });
      c.setAAD(t.subarray(4, 18)); c.setAuthTag(t.subarray(t.length - 20, t.length - 4));
      d = Buffer.concat([c.update(t.subarray(30, t.length - 20)), c.final()]);
    } catch (e) { throw err('TY_CLE'); }
    const retour = d.length >= 4 && !(d.readUInt32BE(0) & 0xffffff00) ? d.readUInt32BE(0) : null;
    return { cmd: t.readUInt32BE(10), retour, charge: sansVersion(retour === null ? d : d.subarray(4), version) };
  }
  const fin = version === '3.4' ? 36 : 8, cmd = t.readUInt32BE(8), bout = t.length - fin;
  if (version === '3.5' || bout < 16) throw err('TY_CLE');
  const signe = t.subarray(0, bout);
  if (version === '3.4' ? !crypto.timingSafeEqual(hmac(cle, signe), t.subarray(bout, bout + 32)) : crc32(signe) !== t.readUInt32BE(bout)) throw err(version === '3.4' ? 'TY_CLE' : 'TY_TRAME');
  const retour = bout >= 20 && !(t.readUInt32BE(16) & 0xffffff00) ? t.readUInt32BE(16) : null;
  let d = t.subarray(retour === null ? 16 : 20, bout);
  if (version === '3.3') d = sansVersion(d, version);
  if (d.length && d.length % 16 === 0) { try { d = deEcb(cle, d); } catch (e) { throw err('TY_CLE'); } } // sinon : texte d'erreur en clair (« json obj data unvalid »)
  return { cmd, retour, charge: version === '3.4' ? sansVersion(d, version) : d };
}
const sansVersion = (d, version) => (d.length >= 15 && d.subarray(0, 3).toString('latin1') === version ? d.subarray(15) : d);

// Clé de session : a = notre nombre aléatoire, b = celui de l'appareil (16 octets chacun)
export function cleSession(version, cle, a, b) {
  const x = Buffer.from(a.map((o, i) => o ^ b[i]));
  if (version === '3.4') return ecb(cle, x, false);
  const c = crypto.createCipheriv('aes-128-gcm', cle, a.subarray(0, 12));
  return Buffer.concat([c.update(x), c.final()]);
}
export const sceau = hmac;
// FIN
