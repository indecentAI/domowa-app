// @zone zigbee equipements | Zigbee (par Zigbee2MQTT), fonctions pures : appareil de bridge/devices + état publié -> capacités (documentation officielle zigbee2mqtt.io « Exposes » :
// types light, switch, cover, lock, climate, fan et génériques numeric, binary, enum, text ; access bit 1 = dans l'état, bit 2 = /set ; endpoint -> property suffixée), plan d'écriture
// (élément + capacité -> clés du message /set), conversions de couleur (teinte / saturation <-> CIE xy). Identifiants : équipement « zigbee:<rid> », élément « zigbee-<rid>-<n> »
// (rid local tiré à la première vue : jamais l'adresse IEEE, qui identifie l'appareil). Rôle de onoff : usage choisi (défaut : lumière -> eclairage, le reste -> appareil).
import { projeter } from '../../core/modele.mjs';
import { copieInconnue as copie } from '../../core/capacites.mjs';
import { versXy as xyDe, deXy, versKelvin, versMired } from '../../core/couleur-xy.mjs';
export { deXy, versKelvin, versMired };

export const USAGES = Object.freeze(['eclairage', 'prise', 'appareil']);
export const RID_RE = /^[a-z0-9]{6,20}$/;
export const elementId = (rid, n) => 'zigbee-' + rid + '-' + n;
const ELEMENT = /^zigbee-([a-z0-9]{6,20})-([0-9]{1,2})$/;
export function elementDe(id) { const m = ELEMENT.exec(String(id)); return m ? { rid: m[1], n: Number(m[2]) } : null; }
const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const borner = (v, a, b) => Math.min(b, Math.max(a, v));
const lit = (f) => !f || f.access === undefined || (f.access & 1) === 1;
const ecr = (f) => !!f && (f.access & 2) === 2;
// Zigbee2MQTT attend xy à 4 décimales
export function versXy(h, s) { const c = xyDe(h, s), r4 = (v) => Math.round(v * 10000) / 10000; return { x: r4(c.x), y: r4(c.y) }; }

const MESURES = { temperature: 'temperature', humidity: 'humidite', pressure: 'pression', illuminance: 'lux', illuminance_lux: 'lux', co2: 'co2', voc: 'cov', pm25: 'pm25', pm10: 'pm10',
  power: 'puissance', energy: 'energie', voltage: 'tension', current: 'courant', battery: 'batterie', linkquality: 'signal' };
const BINAIRES = { occupancy: 'presence', presence: 'presence', water_leak: 'fuite', smoke: 'fumee', gas: 'gaz', carbon_monoxide: 'monoxyde', tamper: 'probleme', battery_low: 'probleme' };
const LIBELLES = { off: 'Arrêt', heat: 'Chauffage', cool: 'Froid', auto: 'Auto', dry: 'Déshumidification', fan_only: 'Ventilation', low: 'Faible', medium: 'Moyenne', high: 'Forte', on: 'Marche', smart: 'Intelligent' };
const options = (l) => (Array.isArray(l) ? l.filter((v) => typeof v === 'string').slice(0, 30).map((code) => ({ code, libelle: LIBELLES[code] || code })) : []);
const SPECIFIQUES = ['light', 'switch', 'cover', 'lock', 'climate', 'fan'];
const feat = (e, nom) => (Array.isArray(e.features) ? e.features.find((f) => f && f.name === nom) : null);

// Groupes d'un appareil : exposes spécifiques (un élément chacun, ordre de la définition), puis les génériques (élément 0)
export function groupes(def) {
  const ex = def && Array.isArray(def.exposes) ? def.exposes : [];
  const specs = ex.filter((e) => e && SPECIFIQUES.includes(e.type)).slice(0, 16).map((e, n) => ({ n, type: e.type, e, ep: typeof e.endpoint === 'string' ? e.endpoint : null }));
  return { specs, generiques: ex.filter((e) => e && !SPECIFIQUES.includes(e.type) && e.property) };
}
export const usageDe = (app, g) => { const u = app.usages && app.usages[g.n]; return USAGES.includes(u) ? u : g.type === 'light' ? 'eclairage' : 'appareil'; };

// Traduction d'un expose spécifique g ({type, n, ep, e, mode?}), une fonction par type ; contexte : app, st (état publié), aj(n, cap, valeur, champs, plan) ajoute une capacité,
// v(feature) lit sa valeur dans st, P(feature) note sa propriété comme prise (hors inconnues), lib : libellé s'il y a plusieurs exposes
function interrupteur(g, { app, aj, v, P, lib }) {
  const s = feat(g.e, 'state'); P(s);
  if (s) aj(g.n, 'onoff', v(s) === s.value_on ? true : v(s) === s.value_off ? false : null, { ecriture: ecr(s), role: usageDe(app, g), ...lib }, { genre: 'onoff', prop: s.property, on: s.value_on, off: s.value_off });
}
function lampe(g, z) {
  interrupteur(g, z);
  const { st, aj, v, P, lib } = z;
  const b = feat(g.e, 'brightness'); P(b);
  if (b) { const max = nb(b.value_max) || 254, x = nb(v(b)); aj(g.n, 'luminosite', x !== null && x > 0 ? borner(Math.round(x * 100 / max), 1, 100) : null, { ecriture: ecr(b), min: 1, max: 100, ...lib }, { genre: 'niveau', prop: b.property, max }); }
  const hs = feat(g.e, 'color_hs'), xy = feat(g.e, 'color_xy'), c = hs || xy;
  if (c) {
    P(c); const cv = v(c);
    let val = null;
    if (cv && typeof cv === 'object') { if (nb(cv.hue) !== null && nb(cv.saturation) !== null) val = { hue: borner(Math.round(cv.hue), 0, 359), sat: borner(cv.saturation / 100, 0, 1) }; else if (nb(cv.x) !== null && nb(cv.y) !== null) val = deXy(cv.x, cv.y); }
    aj(g.n, 'couleur', val, { ecriture: ecr(c) || ecr(feat(c, 'hue')) || ecr(feat(c, 'x')), ...lib }, { genre: hs ? 'hs' : 'xy', prop: c.property });
  }
  const k = feat(g.e, 'color_temp'); P(k);
  if (k) aj(g.n, 'temperature_couleur', versKelvin(nb(v(k))), { ecriture: ecr(k), min: versKelvin(nb(k.value_max) || 500) || 2000, max: versKelvin(nb(k.value_min) || 153) || 6535, ...lib }, { genre: 'mired', prop: k.property });
  const mode = st[g.ep ? 'color_mode_' + g.ep : 'color_mode'];
  if (typeof mode === 'string') g.mode = mode === 'color_temp' ? 'temperature' : 'color';
}
function ouvrant(g, { aj, v, P, lib }) {
  const s = feat(g.e, 'state'), p = feat(g.e, 'position'), t = feat(g.e, 'tilt'); P(s); P(p); P(t);
  if (s) aj(g.n, 'ouverture', v(s) === s.value_on ? 'open' : v(s) === s.value_off ? 'close' : null, { ecriture: ecr(s), options: [{ code: 'open', libelle: 'Ouvrir' }, { code: 'close', libelle: 'Fermer' }], ...lib }, { genre: 'choix', prop: s.property, valeurs: { open: s.value_on, close: s.value_off } });
  // Position : 0 % = remonté (convention Domowa) ; Zigbee2MQTT : 100 = ouvert -> inversée
  if (p) aj(g.n, 'position', nb(v(p)) === null ? null : 100 - v(p), { ecriture: ecr(p), min: 0, max: 100, pas: 1, unite: '%', sens: 'inverse', ...lib }, { genre: 'inverse', prop: p.property });
  if (t) aj(g.n, 'inclinaison', nb(v(t)), { ecriture: ecr(t), min: 0, max: 100, pas: 1, unite: '%', ...lib }, { genre: 'nombre', prop: t.property });
}
function serrure(g, { aj, v, P, lib }) {
  const s = feat(g.e, 'state'); P(s); P(feat(g.e, 'lock_state'));
  if (s) aj(g.n, 'verrou', v(s) === s.value_on ? 'locked' : v(s) === s.value_off ? 'unlocked' : null, { ecriture: ecr(s), options: [{ code: 'locked', libelle: 'Verrouillé' }, { code: 'unlocked', libelle: 'Déverrouillé' }], ...lib }, { genre: 'choix', prop: s.property, valeurs: { locked: s.value_on, unlocked: s.value_off } });
}
function thermostat(g, { aj, v, P, lib }) {
  const sp = feat(g.e, 'occupied_heating_setpoint') || feat(g.e, 'current_heating_setpoint'), lt = feat(g.e, 'local_temperature'), sm = feat(g.e, 'system_mode'), rs = feat(g.e, 'running_state');
  for (const f of g.e.features || []) P(f);
  if (sp) aj(g.n, 'consigne_temperature', nb(v(sp)), { ecriture: ecr(sp), unite: '°C', ...(nb(sp.value_min) !== null ? { min: sp.value_min } : {}), ...(nb(sp.value_max) !== null ? { max: sp.value_max } : {}), pas: nb(sp.value_step) || 0.5, associee: 'temperature', ...lib }, { genre: 'nombre', prop: sp.property });
  if (lt) aj(g.n, 'temperature', nb(v(lt)), { unite: '°C', ...lib });
  if (sm) aj(g.n, 'mode', typeof v(sm) === 'string' ? v(sm) : null, { ecriture: ecr(sm), options: options(sm.values), ...lib }, { genre: 'texte', prop: sm.property });
  if (rs) aj(g.n, 'activite', typeof v(rs) === 'string' ? v(rs) : null, lib);
}
function ventilateur(g, { aj, v, P, lib }) {
  const s = feat(g.e, 'state'), m = feat(g.e, 'mode'); P(s); P(m);
  if (s) aj(g.n, 'onoff', v(s) === s.value_on ? true : v(s) === s.value_off ? false : null, { ecriture: ecr(s), role: 'appareil', ...lib }, { genre: 'onoff', prop: s.property, on: s.value_on, off: s.value_off });
  if (m) aj(g.n, 'vitesse_predefinie', typeof v(m) === 'string' ? v(m) : null, { ecriture: ecr(m), options: options(m.values), ...lib }, { genre: 'texte', prop: m.property });
}
const PAR_TYPE = { light: lampe, switch: interrupteur, cover: ouvrant, lock: serrure, climate: thermostat, fan: ventilateur };
// Expose générique f (mesure, état à deux valeurs, action) : capacité ajoutée à l'élément n0 ; non reconnu : rien (sa valeur va dans inconnues)
function generique(f, n0, { st, aj, P }) {
  if (!lit(f) || f.category === 'config') return;
  const val = st[f.property], base = String(f.name || '');
  if (f.type === 'numeric') {
    let cap = MESURES[base];
    if (base === 'device_temperature') { P(f); aj(n0, 'diagnostic', nb(val), { nature: 'temperature', categorie: 'diagnostic', unite: '°C', libelle: 'Température interne' }); return; }
    if (!cap) cap = 'mesure';
    P(f);
    aj(n0, cap, nb(val), { ...(cap === 'mesure' ? { libelle: String(f.label || base).slice(0, 40), ...(f.unit ? { unite: String(f.unit).slice(0, 12) } : {}) } : {}), ...(f.endpoint ? { libelle: String(f.label || base).slice(0, 40) + ' (' + f.endpoint + ')' } : {}) });
  } else if (f.type === 'binary') {
    const on = val === f.value_on ? true : val === f.value_off ? false : null;
    if (base === 'contact') { P(f); aj(n0, 'ouvert', on === null ? null : !on); }
    else if (BINAIRES[base]) { P(f); aj(n0, BINAIRES[base], on, BINAIRES[base] === 'probleme' ? { libelle: String(f.label || base).slice(0, 40) } : {}); }
  } else if (f.type === 'enum' && base === 'action') { P(f); aj(n0, 'appui', typeof val === 'string' && val ? val : null); }
}
// Identité (fabricant, modèle, logiciel) d'après la définition Zigbee2MQTT
function identite(def, dev, element) {
  const l = [], info = (cap, valeur) => l.push({ cap, element, lecture: true, ecriture: false, disponible: true, valeur });
  if (typeof def.vendor === 'string') info('fabricant', def.vendor.slice(0, 60));
  if (typeof def.model === 'string') info('modele', (def.model + (typeof def.description === 'string' ? ' · ' + def.description : '')).slice(0, 60));
  if (typeof dev.software_build_id === 'string') info('logiciel', dev.software_build_id.slice(0, 40));
  return l;
}

// app : {rid, nom, usages, noms?} ; dev : entrée de bridge/devices ; etat : dernier état publié (objet) ou null ; joignable : availability (true | false | null)
// -> {capacites, inconnues, plan: Map('<n>:<cap>' -> {genre, ...clés /set})}
export function decrire(app, dev, etat, joignable = true) {
  const def = dev && dev.definition, st = etat && typeof etat === 'object' ? etat : {}, dispo = joignable !== false;
  const { specs, generiques } = groupes(def);
  const capacites = [], inconnues = [], plan = new Map(), pris = new Set();
  const plusieurs = specs.filter((g) => g.type === 'light' || g.type === 'switch').length > 1;
  const aj = (n, cap, valeur, o = {}, p = null) => { const element = elementId(app.rid, n); capacites.push({ cap, element, lecture: true, ecriture: false, disponible: dispo, valeur, ...o }); if (p && o.ecriture) plan.set(n + ':' + cap, p); };
  const P = (f) => { if (f && f.property) pris.add(f.property); return f ? f.property : null; }, v = (f) => (f && f.property ? st[f.property] : undefined);
  for (const g of specs) {
    const lib = plusieurs || specs.length > 1 ? { libelle: (app.noms && app.noms[g.n]) || (g.ep ? g.ep : g.type + ' ' + (g.n + 1)) } : {};
    PAR_TYPE[g.type](g, { app, st, aj, v, P, lib });
  }
  const n0 = specs.length ? specs[0].n : 0;
  for (const f of generiques) generique(f, n0, { st, aj, P });
  for (const k of Object.keys(st).sort().slice(0, 200)) if (!pris.has(k)) inconnues.push({ cle: k, valeur: copie(st[k]), element: elementId(app.rid, n0) });
  if (def) capacites.push(...identite(def, dev, elementId(app.rid, n0)));
  return { capacites, inconnues, plan, specs };
}

// Message /set d'une écriture (plan de decrire) ; null si la capacité n'est pas écrivable
export function messageSet(p, valeur) {
  if (!p) return null;
  switch (p.genre) {
    case 'onoff': return typeof valeur === 'boolean' ? { [p.prop]: valeur ? p.on : p.off } : null;
    case 'niveau': return Number.isFinite(valeur) ? { [p.prop]: borner(Math.round(valeur * p.max / 100), 1, p.max) } : null;
    case 'hs': return valeur && Number.isFinite(valeur.hue) && Number.isFinite(valeur.sat) ? { [p.prop]: { hue: borner(Math.round(valeur.hue), 0, 359), saturation: borner(Math.round(valeur.sat * 100), 0, 100) } } : null;
    case 'xy': return valeur && Number.isFinite(valeur.hue) && Number.isFinite(valeur.sat) ? { [p.prop]: versXy(valeur.hue, valeur.sat) } : null;
    case 'mired': return Number.isFinite(valeur) ? { [p.prop]: versMired(valeur) } : null;
    case 'inverse': return Number.isFinite(valeur) ? { [p.prop]: borner(100 - Math.round(valeur), 0, 100) } : null;
    case 'nombre': return Number.isFinite(valeur) ? { [p.prop]: valeur } : null;
    case 'texte': return typeof valeur === 'string' ? { [p.prop]: valeur } : null;
    case 'choix': return Object.hasOwn(p.valeurs, valeur) ? { [p.prop]: p.valeurs[valeur] } : null;
    default: return null;
  }
}

// Lampes et prises (lister) : groupe light ou switch d'usage eclairage ou prise
export function versModele(app, dev, etat, joignable, n, room = null) {
  const d = decrire(app, dev, etat, joignable), g = d.specs.find((x) => x.n === n);
  if (!g || (g.type !== 'light' && g.type !== 'switch')) return null;
  const u = usageDe(app, g);
  if (u === 'appareil') return null;
  const element = elementId(app.rid, n);
  const caps = d.capacites.filter((k) => k.element === element && ['onoff', 'luminosite', 'couleur', 'temperature_couleur'].includes(k.cap) && (k.cap === 'onoff' || u === 'eclairage'));
  if (!caps.some((k) => k.cap === 'onoff')) return null;
  const nom = (d.specs.filter((x) => x.type === 'light' || x.type === 'switch').length > 1 ? app.nom + ' · ' + ((app.noms && app.noms[n]) || g.ep || 'Sortie ' + (n + 1)) : app.nom).slice(0, 60);
  return projeter({ id: element, type: u === 'eclairage' ? 'light' : 'outlet', name: nom, room, reachable: joignable !== false && !!etat, capacites: caps, inconnues: [], modeCouleur: g.mode || (caps.some((k) => k.cap === 'couleur') ? 'color' : caps.some((k) => k.cap === 'temperature_couleur') ? 'temperature' : null) });
}
export function versEquipement(app, dev, etat, joignable, piece = null, vu = null) {
  const { capacites, inconnues, specs } = decrire(app, dev, etat, joignable);
  return {
    id: 'zigbee:' + app.rid, hub: 'zigbee', idNatif: app.rid, nom: app.nom, type: 'zigbee', piece, joignable: joignable !== false, vu_le: vu,
    elements: (specs.length ? specs.map((g) => g.n) : [0]).map((n) => elementId(app.rid, n)), capacites, inconnues, renommable: true,
  };
}
// FIN
