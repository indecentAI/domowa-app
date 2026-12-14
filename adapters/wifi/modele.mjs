// @zone wifi equipements | Wi-Fi local, fonctions pures (sans réseau ni fichier) : lecture normalisée d'un appareil (tasmota.mjs, esphome.mjs, wled.mjs la produisent) -> capacités
// (contrat « Capacités »), équipement de la vue Appareils (versEquipement), lampes et prises de la vue Lumières (versModele, caps/state par projeter de core/modele.mjs), conversions de
// couleur. Lecture : {canaux: [{n, nom?, genre: relais|lumiere, on, niveau?, couleur? {hue, sat}, kelvin?, kMin?, kMax?, mode?, ecrNiveau?, ecrCouleur?, ecrKelvin?}],
// mesures: [{cap, valeur, libelle?, unite?, nature?, n?}], brut: {clé: valeur}, prives?: [clé]}. Rôle de onoff : usage choisi (eclairage | prise | appareil ;
// défaut : lumiere -> eclairage, relais -> appareil). Identifiants : équipement « wifi:<rid> », élément « wifi-<rid>-<n> » (rid : identifiant local tiré à l'ajout).
import { projeter } from '../../core/modele.mjs';
import { copieInconnue as copie } from '../../core/capacites.mjs';

export const USAGES = Object.freeze(['eclairage', 'prise', 'appareil']);
export const PROTOCOLES = Object.freeze({ tasmota: 'Tasmota', esphome: 'ESPHome', wled: 'WLED' });
export const RID_RE = /^[a-z0-9]{6,20}$/;
export const CANAUX_MAX = 16;
export const elementId = (rid, n) => 'wifi-' + rid + '-' + n;
const ELEMENT = /^wifi-([a-z0-9]{6,20})-([0-9]{1,2})$/;
// Élément : canal (n de 0 à 15) ou bouton ESPHome (n de 20 à 35, étape infrarouge)
export const BOUTONS = Object.freeze({ base: 20, max: 16 });
export const estBouton = (n) => n >= BOUTONS.base && n < BOUTONS.base + BOUTONS.max;
export function elementDe(id) { const m = ELEMENT.exec(String(id)); return m && (Number(m[2]) < CANAUX_MAX || estBouton(Number(m[2]))) ? { rid: m[1], n: Number(m[2]) } : null; }
const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
export const borner = (v, a, b) => Math.min(b, Math.max(a, v));

// Couleurs : teinte 0-359, saturation 0-1 <-> rouge, vert, bleu 0-255 (valeur pleine : la luminosité est réglée à part)
export function versRvb(hue, sat) {
  const h = (((Number(hue) % 360) + 360) % 360) / 60, s = borner(Number(sat) || 0, 0, 1), c = s, x = c * (1 - Math.abs((h % 2) - 1)), m = 1 - c;
  const [r, g, b] = h < 1 ? [c, x, 0] : h < 2 ? [x, c, 0] : h < 3 ? [0, c, x] : h < 4 ? [0, x, c] : h < 5 ? [x, 0, c] : [c, 0, x];
  return [r, g, b].map((v) => Math.round((v + m) * 255));
}
export function deRvb(r, g, b) {
  const [R, G, B] = [r, g, b].map((v) => borner(Number(v) || 0, 0, 255) / 255), mx = Math.max(R, G, B), mn = Math.min(R, G, B), d = mx - mn;
  if (mx === 0) return { hue: 0, sat: 0 };
  let h = 0;
  if (d) h = mx === R ? ((G - B) / d) % 6 : mx === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { hue: Math.round(((h * 60) + 360) % 360) % 360, sat: Math.round((d / mx) * 100) / 100 };
}
// Mireds <-> kelvins (bornes du référentiel : 1801-6535)
export const versKelvin = (mired) => (nb(mired) && mired > 0 ? borner(Math.round(1e6 / mired), 1801, 6535) : null);
export const versMired = (k) => Math.round(1e6 / borner(Number(k), 1801, 6535));

export const usageDe = (app, canal) => { const u = app.usages && app.usages[canal.n]; return USAGES.includes(u) ? u : canal.genre === 'lumiere' ? 'eclairage' : 'appareil'; };
const nomCanal = (app, c) => (app.noms && typeof app.noms[c.n] === 'string' && app.noms[c.n]) || c.nom || 'Sortie ' + (c.n + 1);
// Canaux : ceux de la lecture, sinon ceux notés à l'ajout (appareil injoignable)
const canauxDe = (app, lecture) => (lecture && Array.isArray(lecture.canaux) ? lecture.canaux : (Array.isArray(app.canaux) ? app.canaux.map((c) => ({ ...c, on: null })) : []));

// app : enregistrement du registre ; lecture : normalisée ou null (injoignable)
export function decrire(app, lecture) {
  const joignable = !!lecture;
  const cs = canauxDe(app, lecture), plusieurs = cs.length > 1, capacites = [], inconnues = [];
  const premier = elementId(app.rid, cs.length ? cs[0].n : 0);
  cs.forEach((c) => {
    const element = elementId(app.rid, c.n), lib = plusieurs ? { libelle: nomCanal(app, c) } : {};
    const aj = (cap, valeur, o = {}) => capacites.push({ cap, element, lecture: true, ecriture: false, disponible: joignable, valeur, ...lib, ...o });
    aj('onoff', typeof c.on === 'boolean' ? c.on : null, { ecriture: true, role: usageDe(app, c) });
    if (c.genre === 'lumiere') {
      if (c.ecrNiveau || nb(c.niveau) !== null) aj('luminosite', nb(c.niveau) !== null ? borner(Math.round(c.niveau), 1, 100) : null, { ecriture: !!c.ecrNiveau, min: 1, max: 100 });
      if (c.ecrCouleur) aj('couleur', c.couleur && nb(c.couleur.hue) !== null ? { hue: borner(Math.round(c.couleur.hue), 0, 359), sat: borner(c.couleur.sat, 0, 1) } : null, { ecriture: true });
      if (c.ecrKelvin) aj('temperature_couleur', nb(c.kelvin), { ecriture: true, min: nb(c.kMin) || 2000, max: nb(c.kMax) || 6535 });
    }
  });
  // Boutons (étape infrarouge) : capacité action, un élément chacun, sans état
  for (const b of (lecture && Array.isArray(lecture.boutons) ? lecture.boutons : [])) {
    if (estBouton(b.n)) capacites.push({ cap: 'action', element: elementId(app.rid, b.n), lecture: true, ecriture: true, disponible: joignable, valeur: null, libelle: String(b.nom).slice(0, 60) });
  }
  for (const m of (lecture && Array.isArray(lecture.mesures) ? lecture.mesures : [])) {
    const element = Number.isInteger(m.n) ? elementId(app.rid, m.n) : premier;
    capacites.push({ cap: m.cap, element, lecture: true, ecriture: false, disponible: true, valeur: m.valeur, ...(m.libelle ? { libelle: String(m.libelle).slice(0, 60) } : {}), ...(m.unite ? { unite: m.unite } : {}), ...(m.nature ? { nature: m.nature, categorie: 'diagnostic' } : {}) });
  }
  capacites.push({ cap: 'fabricant', element: premier, lecture: true, ecriture: false, disponible: true, valeur: PROTOCOLES[app.protocole] || 'Wi-Fi' });
  if (typeof app.modele === 'string' && app.modele) capacites.push({ cap: 'modele', element: premier, lecture: true, ecriture: false, disponible: true, valeur: app.modele.slice(0, 60) });
  if (typeof app.ver === 'string' && app.ver) capacites.push({ cap: 'logiciel', element: premier, lecture: true, ecriture: false, disponible: true, valeur: app.ver.slice(0, 40) });
  if (lecture && lecture.brut && typeof lecture.brut === 'object') {
    const prives = new Set(Array.isArray(lecture.prives) ? lecture.prives : []);
    for (const k of Object.keys(lecture.brut).sort().slice(0, 200)) inconnues.push({ cle: k, valeur: copie(lecture.brut[k]), element: premier, ...(prives.has(k) ? { prive: true } : {}) });
  }
  return { capacites, inconnues };
}

// Lampes et prises (lister, relire) : un canal d'usage eclairage ou prise
export function versModele(app, lecture, n, room = null) {
  const c = canauxDe(app, lecture).find((x) => x.n === n);
  if (!c) return null;
  const u = usageDe(app, c);
  if (u === 'appareil') return null;
  const element = elementId(app.rid, n);
  const caps = decrire(app, lecture).capacites.filter((k) => k.element === element && ['onoff', 'luminosite', 'couleur', 'temperature_couleur'].includes(k.cap) && (k.cap === 'onoff' || u === 'eclairage'));
  const nom = (canauxDe(app, lecture).length > 1 ? app.nom + ' · ' + nomCanal(app, c) : app.nom).slice(0, 60);
  const mode = c.mode === 'color' || c.mode === 'temperature' ? c.mode : (c.ecrCouleur ? 'color' : c.ecrKelvin ? 'temperature' : null);
  return projeter({ id: element, type: u === 'eclairage' ? 'light' : 'outlet', name: nom, room, reachable: !!lecture, capacites: caps, inconnues: [], modeCouleur: mode });
}

export function versEquipement(app, lecture, piece = null, vu = null) {
  const { capacites, inconnues } = decrire(app, lecture);
  const cs = canauxDe(app, lecture);
  return {
    id: 'wifi:' + app.rid, hub: 'wifi', idNatif: app.rid, nom: app.nom, type: 'wifi-' + app.protocole, piece, joignable: !!lecture, vu_le: vu,
    elements: (cs.length ? cs.map((c) => c.n) : [0]).map((n) => elementId(app.rid, n)), capacites, inconnues, renommable: true,
  };
}
// FIN
