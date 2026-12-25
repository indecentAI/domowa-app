// @zone matter equipements | Matter, fonctions pures (sans réseau ni fichier) : nœud lu par pilote.mjs ({nid, joignable, info, points}) -> capacités (contrat « Capacités »),
// équipement de la vue Appareils (versEquipement), lampes et prises de la vue Lumières (versModele, caps/state par projeter de core/modele.mjs), commandes Matter d'une capacité
// (commandes : [cluster, commande, arguments], noms et bornes des clusters de @matter/types 0.18.2). Types d'appareil (spécification Matter, ids de @matter/node/devices) :
// lumières 256 (On/Off), 257 (variable), 268 (blanc réglable), 269 (couleur) ; prises 266, 267 ; autre point avec onOff : relais. Valeurs Matter : niveau 1-254, teinte et
// saturation 0-254, x et y 0-65279 (sur 65536), température en mireds. Identifiants : équipement « matter:<rid> », élément « matter-<rid>-<n> » (n : numéro du point).
import { texte } from '../../core/outils.mjs';
import { projeter } from '../../core/modele.mjs';
import { versXy, deXy, versKelvin, versMired } from '../../core/couleur-xy.mjs';
export { versXy, deXy, versKelvin, versMired };

export const USAGES = Object.freeze(['eclairage', 'prise', 'appareil']);
export const RID_RE = /^[a-z0-9]{6,20}$/;
export const LUMIERES = Object.freeze([256, 257, 268, 269]);
const PRISES = Object.freeze([266, 267]);
export const elementId = (rid, n) => 'matter-' + rid + '-' + n;
const ELEMENT = /^matter-([a-z0-9]{6,20})-([0-9]{1,5})$/;
export function elementDe(id) { const m = ELEMENT.exec(String(id)); return m && Number(m[2]) <= 65534 ? { rid: m[1], n: Number(m[2]) } : null; }
const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const borner = (v, a, b) => Math.min(b, Math.max(a, v));

// Sorties : points ON / OFF (hors racine 0) ; genre lumiere | prise | relais
export function genreDe(p) { return p.types.some((t) => LUMIERES.includes(t)) ? 'lumiere' : p.types.some((t) => PRISES.includes(t)) ? 'prise' : 'relais'; }
export const sorties = (noeud) => (noeud && Array.isArray(noeud.points) ? noeud.points : []).filter((p) => p.n > 0 && typeof p.onoff === 'boolean');
export const usageDe = (app, p) => { const u = app.usages && app.usages[p.n]; if (USAGES.includes(u)) return u; const g = genreDe(p); return g === 'lumiere' ? 'eclairage' : g === 'prise' ? 'prise' : 'appareil'; };
export const nomSortie = (app, p, plusieurs) => (plusieurs ? (app.noms && app.noms[p.n]) || p.nom || 'Sortie ' + p.n : app.nom);
// Nom d'un nœud : local, sinon étiquette de l'appareil, sinon fabricant et produit
export const nomNoeud = (app, noeud) => app.nom || texte(noeud && noeud.info && noeud.info.label, 60) || texte([noeud && noeud.info && noeud.info.fabricant, noeud && noeud.info && noeud.info.produit].filter(Boolean).join(' '), 60) || 'Appareil Matter';

function couleurDe(p) {
  if (p.mode === 0 && nb(p.hue) !== null && nb(p.sat) !== null) return { hue: borner(Math.round((p.hue * 360) / 254), 0, 359), sat: Math.round((borner(p.sat, 0, 254) / 254) * 100) / 100 };
  if (nb(p.x) !== null && nb(p.y) !== null) return deXy(p.x / 65536, p.y / 65536);
  if (nb(p.hue) !== null && nb(p.sat) !== null) return { hue: borner(Math.round((p.hue * 360) / 254), 0, 359), sat: Math.round((borner(p.sat, 0, 254) / 254) * 100) / 100 };
  return null;
}
export function decrire(app, noeud) {
  const joignable = !!noeud && noeud.joignable === true, capacites = [], inconnues = [];
  const so = sorties(noeud), plusieurs = so.length > 1, premier = elementId(app.rid, so.length ? so[0].n : 1);
  for (const p of so) {
    const element = elementId(app.rid, p.n), lib = plusieurs ? { libelle: nomSortie(app, p, true).slice(0, 60) } : {};
    const aj = (cap, valeur, o = {}) => capacites.push({ cap, element, lecture: true, ecriture: true, disponible: joignable, valeur, ...lib, ...o });
    aj('onoff', p.onoff, { role: usageDe(app, p) });
    if ('niveau' in p) aj('luminosite', nb(p.niveau) !== null && p.niveau > 0 ? borner(Math.round((p.niveau * 100) / 254), 1, 100) : null, { min: 1, max: 100 });
    if (p.fonctions && (p.fonctions.hs || p.fonctions.xy)) aj('couleur', couleurDe(p));
    if (p.fonctions && p.fonctions.ct) aj('temperature_couleur', versKelvin(p.mireds), { min: versKelvin(p.mMax) || 2000, max: versKelvin(p.mMin) || 6535 });
  }
  const i = noeud && noeud.info ? noeud.info : {};
  if (texte(i.fabricant, 60)) capacites.push({ cap: 'fabricant', element: premier, lecture: true, ecriture: false, disponible: true, valeur: texte(i.fabricant, 60) });
  if (texte(i.produit, 60)) capacites.push({ cap: 'modele', element: premier, lecture: true, ecriture: false, disponible: true, valeur: texte(i.produit, 60) });
  for (const p of (noeud && noeud.points) || []) if (p.n > 0 && !so.includes(p)) inconnues.push({ cle: 'point ' + p.n, valeur: 'types ' + p.types.join(', '), element: premier });
  return { capacites, inconnues };
}
const opts = { transitionTime: 0, optionsMask: {}, optionsOverride: {} };
// Capacité et valeur -> [[cluster, commande, arguments]] (vide : non prise en charge)
export function commandes(p, cap, v) {
  if (!p) return [];
  const f = p.fonctions || {};
  if (cap === 'onoff' && typeof v === 'boolean') return [['onOff', v ? 'on' : 'off', undefined]];
  if (cap === 'luminosite' && Number.isFinite(v) && 'niveau' in p) return [['levelControl', 'moveToLevelWithOnOff', { level: borner(Math.round((borner(v, 1, 100) * 254) / 100), 1, 254), transitionTime: null, optionsMask: {}, optionsOverride: {} }]];
  if (cap === 'couleur' && v && Number.isFinite(v.hue) && Number.isFinite(v.sat)) {
    if (f.hs) return [['colorControl', 'moveToHueAndSaturation', { hue: borner(Math.round((((v.hue % 360) + 360) % 360) * 254 / 360), 0, 254), saturation: borner(Math.round(borner(v.sat, 0, 1) * 254), 0, 254), ...opts }]];
    if (f.xy) { const c = versXy(v.hue, v.sat); return [['colorControl', 'moveToColor', { colorX: borner(Math.round(c.x * 65536), 0, 65279), colorY: borner(Math.round(c.y * 65536), 0, 65279), ...opts }]]; }
  }
  if (cap === 'temperature_couleur' && Number.isFinite(v) && f.ct) {
    let m = versMired(v);
    if (nb(p.mMin) && nb(p.mMax) && p.mMin <= p.mMax) m = borner(m, p.mMin, p.mMax);
    return [['colorControl', 'moveToColorTemperature', { colorTemperatureMireds: m, ...opts }]];
  }
  return [];
}

export function versModele(app, noeud, n, room = null) {
  const so = sorties(noeud), p = so.find((x) => x.n === n);
  if (!p) return null;
  const u = usageDe(app, p);
  if (u === 'appareil') return null;
  const element = elementId(app.rid, n);
  const caps = decrire(app, noeud).capacites.filter((k) => k.element === element && ['onoff', 'luminosite', 'couleur', 'temperature_couleur'].includes(k.cap) && (k.cap === 'onoff' || u === 'eclairage'));
  const nom = (so.length > 1 ? app.nom + ' · ' + nomSortie(app, p, true) : app.nom).slice(0, 60);
  const mode = p.mode === 2 ? 'temperature' : p.fonctions && (p.fonctions.hs || p.fonctions.xy) ? 'color' : p.fonctions && p.fonctions.ct ? 'temperature' : null;
  return projeter({ id: element, type: u === 'eclairage' ? 'light' : 'outlet', name: nom, room, reachable: noeud.joignable === true, capacites: caps, inconnues: [], modeCouleur: mode });
}
export function versEquipement(app, noeud, piece = null, vu = null) {
  const { capacites, inconnues } = decrire(app, noeud), so = sorties(noeud);
  return {
    id: 'matter:' + app.rid, hub: 'matter', idNatif: app.rid, nom: app.nom, type: 'matter', piece, joignable: !!noeud && noeud.joignable === true, vu_le: vu,
    elements: (so.length ? so.map((p) => p.n) : [1]).map((n) => elementId(app.rid, n)), capacites, inconnues, renommable: true,
  };
}
// FIN
