// @zone shelly equipements | Shelly, fonctions pures (sans réseau ni fichier) : description en capacités d'un Shelly Gen2+ d'après Shelly.GetStatus (composants switch:N de la
// documentation officielle « Switch » : output, apower W, aenergy.total Wh, voltage V, current A, temperature.tC °C), équipement de la vue Appareils (versEquipement) et lampes et prises
// de la vue Lumières (versModele, caps/state par projeter de core/modele.mjs). Rôle de onoff choisi par l'utilisateur à l'ajout (usage : eclairage | prise | appareil ; défaut appareil :
// jamais dans Tout OFF ni /api/devices tant qu'il ne l'a pas dit). Rien n'est jeté : tout autre composant va dans inconnues (sys, wifi, eth, cloud, mqtt, ws, ble... privés : adresses,
// réseau Wi-Fi). Identifiants : équipement « shelly:<rid> », élément « shelly-<rid>-<n> » (rid : identifiant local tiré à l'ajout, jamais celui de l'appareil, qui contient son adresse MAC).
import { projeter } from '../../core/modele.mjs';
import { copieInconnue as copie } from '../../core/capacites.mjs';

export const USAGES = Object.freeze(['eclairage', 'prise', 'appareil']);
export const RID_RE = /^[a-z0-9]{6,20}$/;
export const SORTIES_MAX = 8;
export const elementId = (rid, n) => 'shelly-' + rid + '-' + n;
const ELEMENT = /^shelly-([a-z0-9]{6,20})-([0-7])$/;
export function elementDe(id) { const m = ELEMENT.exec(String(id)); return m ? { rid: m[1], n: Number(m[2]) } : null; }
const SYSTEME = ['sys', 'wifi', 'eth', 'cloud', 'mqtt', 'ws', 'ble', 'bthome', 'knx', 'matter', 'modbus', 'zigbee'];
const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const arrondi = (v, d) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);

// Sorties (composants switch:N) d'un état Shelly.GetStatus, triées, 8 au plus
export function sorties(status) {
  const l = [];
  for (const k of Object.keys(status && typeof status === 'object' ? status : {})) { const m = /^switch:([0-7])$/.exec(k); if (m) l.push(Number(m[1])); }
  return l.sort((a, b) => a - b).slice(0, SORTIES_MAX);
}
// Nom d'une sortie (configuration switch:N.name), sinon « Sortie n+1 » quand l'appareil en a plusieurs
const nomSortie = (app, n) => (app.noms && typeof app.noms[n] === 'string' && app.noms[n]) || 'Sortie ' + (n + 1);
export const usageDe = (app, n) => { const u = app.usages && app.usages[n]; return USAGES.includes(u) ? u : 'appareil'; };

// app : enregistrement du registre {rid, nom, modele, ver, sorties: [n], usages: {n: usage}, noms?} ; status : Shelly.GetStatus ou null (injoignable)
export function decrire(app, status) {
  const joignable = !!(status && typeof status === 'object');
  const ns = joignable ? sorties(status) : (Array.isArray(app.sorties) ? app.sorties : []);
  const plusieurs = ns.length > 1, capacites = [], inconnues = [];
  ns.forEach((n, i) => {
    const element = elementId(app.rid, n), sw = joignable && status['switch:' + n] && typeof status['switch:' + n] === 'object' ? status['switch:' + n] : {};
    const lib = plusieurs ? { libelle: nomSortie(app, n) } : {};
    const aj = (cap, valeur, o = {}) => capacites.push({ cap, element, lecture: true, ecriture: false, disponible: joignable, valeur, ...lib, ...o });
    aj('onoff', typeof sw.output === 'boolean' ? sw.output : null, { ecriture: true, role: usageDe(app, n) });
    if (nb(sw.apower) !== null) aj('puissance', arrondi(sw.apower, 1));
    if (sw.aenergy && nb(sw.aenergy.total) !== null) aj('energie', arrondi(sw.aenergy.total / 1000, 3));
    if (nb(sw.voltage) !== null) aj('tension', arrondi(sw.voltage, 1));
    if (nb(sw.current) !== null) aj('courant', arrondi(sw.current, 3));
    // température interne du relais (documentation « Switch » : temperature.tC) : diagnostic, jamais une mesure d'ambiance (sinon l'appareil passerait en « Climat »)
    if (sw.temperature && nb(sw.temperature.tC) !== null) aj('diagnostic', arrondi(sw.temperature.tC, 1), { nature: 'temperature', categorie: 'diagnostic', unite: '°C', libelle: (plusieurs ? nomSortie(app, n) + ' : ' : '') + 'Température interne' });
    if (i === 0) {
      capacites.push({ cap: 'fabricant', element, lecture: true, ecriture: false, disponible: true, valeur: 'Shelly' });
      if (typeof app.modele === 'string' && app.modele) capacites.push({ cap: 'modele', element, lecture: true, ecriture: false, disponible: true, valeur: app.modele.slice(0, 60) });
      if (typeof app.ver === 'string' && app.ver) capacites.push({ cap: 'logiciel', element, lecture: true, ecriture: false, disponible: true, valeur: app.ver.slice(0, 40) });
    }
  });
  if (joignable) {
    const premier = ns.length ? elementId(app.rid, ns[0]) : undefined;
    for (const k of Object.keys(status).sort()) {
      const m = /^switch:([0-7])$/.exec(k);
      const element = m && ns.includes(Number(m[1])) ? elementId(app.rid, Number(m[1])) : premier;
      const base = k.split(':')[0];
      inconnues.push({ cle: k, valeur: copie(status[k]), ...(element ? { element } : {}), ...(SYSTEME.includes(base) ? { prive: true } : {}) });
    }
  }
  return { capacites, inconnues };
}

// Lampes et prises (lister, relire) : une sortie d'usage eclairage ou prise ; room : pièce locale (rangement) ou null
export function versModele(app, status, n, room = null) {
  const u = usageDe(app, n);
  if (u === 'appareil') return null;
  const element = elementId(app.rid, n);
  const { capacites } = decrire(app, status);
  const caps = capacites.filter((c) => c.element === element && ['onoff'].includes(c.cap));
  if (!caps.length) return null;
  const nom = (Array.isArray(app.sorties) && app.sorties.length > 1 ? app.nom + ' · ' + nomSortie(app, n) : app.nom).slice(0, 60);
  return projeter({ id: element, type: u === 'eclairage' ? 'light' : 'outlet', name: nom, room, reachable: !!status, capacites: caps, inconnues: [], modeCouleur: null });
}

// Équipement de la vue Appareils (contrat « Capacités ») ; piece : pièce locale de la première sortie, ou null
export function versEquipement(app, status, piece = null, vu = null) {
  const { capacites, inconnues } = decrire(app, status);
  const ns = status ? sorties(status) : (Array.isArray(app.sorties) ? app.sorties : []);
  return {
    id: 'shelly:' + app.rid, hub: 'shelly', idNatif: app.rid, nom: app.nom, type: 'shelly', piece, joignable: !!status, vu_le: vu,
    elements: ns.map((n) => elementId(app.rid, n)), capacites, inconnues, renommable: true,
  };
}
// FIN
