// @zone tuya equipements | Tuya local, fonctions pures : points de données (dps) d'un appareil -> canaux (ventilateur, lampe, prises), capacités (contrat « Capacités »), équipement de la vue
// Appareils, lampes et prises de la vue Lumières, commande -> points à écrire. Points reconnus (correspondances lues dans la base libre make-all/tuya-local, create_fan_light.yaml) :
// ventilateur 60 ON / OFF, 62 vitesse 1 à 6, 63 sens forward | reverse ; lampe 20 ON / OFF, 21 mode, 22 luminosité 10-1000, 23 blanc 0-1000 (2700-6500 K) ; prises 1 à 6 ON / OFF, mesures
// 18 mA, 19 dixièmes de W, 20 dixièmes de V. Le reste : informations en lecture. Identifiants : équipement « tuya:<rid> » (lampe d'un ventilateur : équipement à part « tuya:<rid>-lampe », sinon la vue Appareils en ferait une simple lampe), élément « tuya-<rid>-<n> » (n : 0-5 prises, 6 lampe, 7 ventilateur).
import { projeter } from '../../core/modele.mjs';
import { copieInconnue as copie } from '../../core/capacites.mjs';

export const USAGES = Object.freeze(['eclairage', 'prise', 'appareil']);
export const GENRES = Object.freeze(['relais', 'lumiere', 'ventilateur']);
export const RID_RE = /^[a-z0-9]{6,20}$/;
const N_LAMPE = 6, N_VENT = 7, K_MIN = 2700, K_MAX = 6500, VITESSES = 6;
export const elementId = (rid, n) => 'tuya-' + rid + '-' + n;
export function elementDe(id) { const m = /^tuya-([a-z0-9]{6,20})-([0-7])$/.exec(String(id)); return m ? { rid: m[1], n: Number(m[2]) } : null; }
const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const bo = (v) => (typeof v === 'boolean' ? v : null);
const borner = (v, a, b) => Math.min(b, Math.max(a, v));

// Canaux d'après les points présents : [{n, genre, points: [numéro]}] ; [] : appareil non pris en charge
export function canauxDe(dps) {
  const a = (k) => dps && Object.hasOwn(dps, k), garder = (l) => l.filter(a).map(Number), r = [];
  const lampe = bo(dps && dps[20]) !== null, vent = bo(dps && dps[60]) !== null;
  if (!lampe && !vent) for (let k = 1; k <= 6; k++) if (bo(dps && dps[k]) !== null) r.push({ n: k - 1, genre: 'relais', points: [k] });
  if (lampe) r.push({ n: N_LAMPE, genre: 'lumiere', points: garder(['20', '21', '22', '23']) });
  if (vent) r.push({ n: N_VENT, genre: 'ventilateur', points: garder(['60', '62', '63']) });
  return r;
}
export const usageDe = (app, c) => { const u = app.usages && app.usages[c.n]; return c.genre === 'ventilateur' ? 'appareil' : USAGES.includes(u) ? u : c.genre === 'lumiere' ? 'eclairage' : 'appareil'; };
export const nomCanal = (c) => (c.genre === 'lumiere' ? 'Lampe' : c.genre === 'ventilateur' ? 'Ventilateur' : 'Sortie ' + (c.n + 1));
export const LAMPE = '-lampe';
export const ridDe = (id) => { const s = String(id); return s.endsWith(LAMPE) ? s.slice(0, -LAMPE.length) : s; };
export const nomLampe = (app) => app.nomLampe || (app.nom.slice(0, 52) + ' · Lampe');
// Équipements d'un appareil : un seul, ou le ventilateur et sa lampe
function parts(app) {
  const v = app.canaux.filter((c) => c.genre === 'ventilateur'), l = app.canaux.filter((c) => c.genre !== 'ventilateur');
  return v.length && l.length ? [{ id: app.rid, nom: app.nom, canaux: v }, { id: app.rid + LAMPE, nom: nomLampe(app), canaux: l, second: true }] : [{ id: app.rid, nom: app.nom, canaux: app.canaux }];
}
export const versPct = (v) => (nb(v) === null ? null : borner(Math.round(1 + ((v - 10) * 99) / 990), 1, 100));
export const versKelvin = (v) => (nb(v) === null ? null : borner(Math.round(K_MIN + (v * (K_MAX - K_MIN)) / 1000), K_MIN, K_MAX));

// Réglage d'un canal -> points à écrire (null : rien à faire). OFF : seul l'interrupteur
export function points(c, set) {
  const a = (k) => c.points.includes(k), r = {};
  if (c.genre === 'relais') { if (typeof set.on === 'boolean') r[c.points[0]] = set.on; }
  else if (c.genre === 'ventilateur') {
    if (typeof set.on === 'boolean') r[60] = set.on;
    if (set.on !== false && a(62) && Number.isInteger(set.vitesse) && set.vitesse >= 1 && set.vitesse <= VITESSES) { r[60] = true; r[62] = set.vitesse; }
    if (set.on !== false && a(63) && ['forward', 'reverse'].includes(set.sens)) r[63] = set.sens;
  } else {
    if (set.on === false) return { 20: false };
    const niveau = a(22) && nb(set.level) !== null, blanc = a(23) && nb(set.kelvin) !== null;
    if (set.on === true || niveau || blanc) r[20] = true;
    if ((niveau || blanc) && a(21)) r[21] = 'white';
    if (niveau) r[22] = Math.round(10 + ((borner(set.level, 1, 100) - 1) * 990) / 99);
    if (blanc) r[23] = Math.round(((borner(set.kelvin, K_MIN, K_MAX) - K_MIN) * 1000) / (K_MAX - K_MIN));
  }
  return Object.keys(r).length ? r : null;
}

// app : enregistrement du registre ; dps : points lus, ou null (injoignable)
export function decrire(app, dps, canaux = app.canaux) {
  const joignable = !!dps, d = dps || {}, plusieurs = canaux.length > 1, capacites = [], inconnues = [], pris = new Set(app.canaux.flatMap((c) => c.points.map(String)));
  const premier = elementId(app.rid, canaux[0].n);
  for (const c of canaux) {
    const lib = plusieurs ? { libelle: nomCanal(c) } : {}, a = (k) => c.points.includes(k);
    const aj = (cap, valeur, o = {}) => capacites.push({ cap, element: elementId(app.rid, c.n), lecture: true, ecriture: true, disponible: joignable, valeur, ...o });
    aj('onoff', bo(d[c.points[0]]), { role: usageDe(app, c), ...lib });
    if (c.genre === 'ventilateur') {
      if (a(62)) aj('vitesse', nb(d[62]), { min: 1, max: VITESSES, pas: 1, unite: '' });
      if (a(63)) aj('sens', typeof d[63] === 'string' ? d[63] : null, { options: [{ code: 'forward', libelle: 'Avant' }, { code: 'reverse', libelle: 'Arrière' }] });
    } else if (c.genre === 'lumiere') {
      if (a(22)) aj('luminosite', versPct(d[22]), { min: 1, max: 100, ...lib });
      if (a(23)) aj('temperature_couleur', versKelvin(d[23]), { min: K_MIN, max: K_MAX, ...lib });
    }
  }
  if (app.canaux.every((c) => c.genre === 'relais')) {
    for (const [k, cap, div, unite] of [['18', 'courant', 1000, 'A'], ['19', 'puissance', 10, 'W'], ['20', 'tension', 10, 'V']]) {
      if (nb(d[k]) === null) continue;
      pris.add(k); capacites.push({ cap, element: premier, lecture: true, ecriture: false, disponible: true, valeur: d[k] / div, unite });
    }
  }
  capacites.push({ cap: 'fabricant', element: premier, lecture: true, ecriture: false, disponible: true, valeur: 'Tuya' });
  for (const k of Object.keys(d)) if (!pris.has(k)) inconnues.push({ cle: 'point ' + k, valeur: copie(d[k]), element: premier });
  return { capacites, inconnues };
}

// Lampes et prises (lister, relire) : canal d'usage eclairage ou prise ; un ventilateur jamais
export function versModele(app, dps, n, room = null) {
  const c = app.canaux.find((x) => x.n === n), u = c && usageDe(app, c);
  if (!c || u === 'appareil') return null;
  const element = elementId(app.rid, n);
  const caps = decrire(app, dps).capacites.filter((k) => k.element === element && (k.cap === 'onoff' || (u === 'eclairage' && ['luminosite', 'temperature_couleur'].includes(k.cap))));
  const nom = (app.canaux.some((x) => x.genre === 'ventilateur') ? nomLampe(app) : app.canaux.length > 1 ? app.nom + ' · ' + nomCanal(c) : app.nom).slice(0, 60);
  return projeter({ id: element, type: u === 'eclairage' ? 'light' : 'outlet', name: nom, room, reachable: !!dps, capacites: caps, inconnues: [], modeCouleur: c.points.includes(23) ? 'temperature' : null });
}
export function versEquipements(app, dps, pieceDe = () => null, vu = null) {
  return parts(app).map((p) => {
    const d = decrire(app, dps, p.canaux), genre = p.canaux[0].genre;
    return {
      id: 'tuya:' + p.id, hub: 'tuya', idNatif: p.id, nom: p.nom, type: 'tuya-' + (genre === 'relais' ? 'prise' : genre === 'lumiere' ? 'lampe' : genre), piece: pieceDe(elementId(app.rid, p.canaux[0].n)),
      joignable: !!dps, vu_le: vu, elements: p.canaux.map((c) => elementId(app.rid, c.n)), capacites: d.capacites, inconnues: p.second ? [] : d.inconnues, renommable: true,
    };
  });
}
// FIN
