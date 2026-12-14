// @zone zigbee | Client MQTT 3.1.1 minimal (norme OASIS MQTT Version 3.1.1 : CONNECT / CONNACK, SUBSCRIBE / SUBACK, PUBLISH QoS 0 envoyé, QoS 0 et 1 reçus (PUBACK), PINGREQ,
// DISCONNECT) vers le courtier local seulement : 127.0.0.1, jamais une autre adresse (règle « Zigbee » de .claude/rules/ajout.md). Session propre, reprise après 2 s puis 30 s au plus ;
// paquet reçu de 4 Mo au plus (bridge/devices d'un grand réseau). Aucun identifiant (courtier local anonyme : Mosquitto 2 sans configuration n'écoute que la boucle locale).
import net from 'node:net';
import { EventEmitter } from 'node:events';

export const HOTE = '127.0.0.1';
export const MAX = 4 * 1024 * 1024;
const chaine = (s) => { const b = Buffer.from(String(s), 'utf8'); const l = Buffer.alloc(2); l.writeUInt16BE(b.length); return Buffer.concat([l, b]); };
// Longueur restante (encodage variable, 4 octets au plus)
export function longueur(n) {
  const o = [];
  do { let d = n % 128; n = Math.floor(n / 128); if (n > 0) d |= 0x80; o.push(d); } while (n > 0);
  return Buffer.from(o);
}
export const paquet = (type, corps) => Buffer.concat([Buffer.from([type]), longueur(corps.length), corps]);
export function connect(id, keepalive = 30) {
  const v = Buffer.concat([chaine('MQTT'), Buffer.from([4, 0x02]), Buffer.from([keepalive >> 8, keepalive & 255])]);
  return paquet(0x10, Buffer.concat([v, chaine(id)]));
}
export function subscribe(pid, sujets) {
  return paquet(0x82, Buffer.concat([Buffer.from([pid >> 8, pid & 255]), ...sujets.map((t) => Buffer.concat([chaine(t), Buffer.from([0])]))]));
}
export const publish = (sujet, charge, retain = false) => paquet(0x30 | (retain ? 1 : 0), Buffer.concat([chaine(sujet), Buffer.from(charge, 'utf8')]));
// Découpe d'un tampon en paquets -> {paquets: [{type, flags, corps}], reste}
export function decouper(buf) {
  const paquets = [];
  let i = 0;
  while (buf.length - i >= 2) {
    let mult = 1, n = 0, j = i + 1, d;
    do { if (j >= buf.length) return { paquets, reste: buf.subarray(i) }; d = buf[j++]; n += (d & 127) * mult; mult *= 128; if (mult > 128 ** 4) throw new Error('MQTT_LONGUEUR'); } while (d & 128);
    if (n > MAX) throw new Error('MQTT_TROP');
    if (buf.length - j < n) return { paquets, reste: buf.subarray(i) };
    paquets.push({ type: buf[i] >> 4, flags: buf[i] & 15, corps: buf.subarray(j, j + n) });
    i = j + n;
  }
  return { paquets, reste: buf.subarray(i) };
}
// PUBLISH reçu -> {sujet, charge (texte), qos, pid}
export function lirePublish(p) {
  const l = p.corps.readUInt16BE(0), sujet = p.corps.subarray(2, 2 + l).toString('utf8'), qos = (p.flags >> 1) & 3;
  let k = 2 + l, pid = null;
  if (qos > 0) { pid = p.corps.readUInt16BE(k); k += 2; }
  return { sujet, charge: p.corps.subarray(k).toString('utf8'), qos, pid, retain: (p.flags & 1) === 1 };
}

// Client : événements 'connecte', 'deconnecte' (code), 'message' (sujet, charge) ; sujets réabonnés à chaque connexion
export class Client extends EventEmitter {
  constructor({ port = 1883, id = 'domowa', sujets = [] } = {}) {
    super();
    this.port = port; this.id = id; this.sujets = sujets; this.s = null; this.connecte = false; this.arrete = true; this.echecs = 0; this.code = null;
  }
  demarrer() { if (!this.arrete) return; this.arrete = false; this.ouvrir(); }
  arreter() { this.arrete = true; clearTimeout(this.t); clearInterval(this.ping); if (this.s) { try { this.s.end(paquet(0xe0, Buffer.alloc(0))); } catch (e) { /* rien */ } this.s.destroy(); } this.s = null; this.connecte = false; }
  ouvrir() {
    if (this.arrete) return;
    let tampon = Buffer.alloc(0);
    const s = net.connect({ host: HOTE, port: this.port });
    this.s = s;
    s.setNoDelay(true);
    const fin = (code) => {
      if (this.s !== s) return;
      this.s = null; clearInterval(this.ping); s.destroy();
      const etait = this.connecte; this.connecte = false; this.code = code;
      if (etait || this.echecs === 0) this.emit('deconnecte', code);
      if (!this.arrete) { this.t = setTimeout(() => this.ouvrir(), Math.min(30000, 2000 * 2 ** Math.min(this.echecs++, 4))); this.t.unref(); }
    };
    s.on('connect', () => s.write(connect(this.id)));
    s.on('data', (c) => {
      tampon = Buffer.concat([tampon, c]);
      let r;
      try { r = decouper(tampon); } catch (e) { fin(e.message); return; }
      tampon = Buffer.from(r.reste);
      for (const p of r.paquets) {
        if (p.type === 2) { // CONNACK
          if (p.corps[1] !== 0) { fin('MQTT_REFUS_' + p.corps[1]); return; }
          this.connecte = true; this.echecs = 0; this.code = null;
          if (this.sujets.length) s.write(subscribe(1, this.sujets));
          this.ping = setInterval(() => { try { s.write(paquet(0xc0, Buffer.alloc(0))); } catch (e) { /* rien */ } }, 20000);
          this.ping.unref();
          this.emit('connecte');
        } else if (p.type === 3) {
          const m = lirePublish(p);
          if (m.qos === 1) s.write(paquet(0x40, Buffer.from([m.pid >> 8, m.pid & 255])));
          this.emit('message', m.sujet, m.charge, m.retain);
        }
      }
    });
    s.on('error', (e) => fin(e && e.code === 'ECONNREFUSED' ? 'MQTT_INJOIGNABLE' : 'MQTT_RESEAU'));
    s.on('close', () => fin('MQTT_FERME'));
  }
  publier(sujet, objet) {
    if (!this.connecte || !this.s) { const e = new Error('MQTT_HORS'); e.code = 'MQTT_HORS'; throw e; }
    this.s.write(publish(sujet, typeof objet === 'string' ? objet : JSON.stringify(objet)));
  }
}
// FIN
