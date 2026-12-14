// @zone wifi | Protocole ESPHome, composant web_server (documentation officielle esphome.io « Web Server API » et « Web Server Component ») : flux /events (EventSource : ping,
// state ; à l'ouverture, l'état de toutes les entités), actions en POST /<domaine>/<entité>/<action> (switch : turn_on, turn_off ; light : turn_on avec brightness 0-255, r, g, b,
// color_temp en mireds, turn_off). Identifiant d'entité : name_id (nouvelle forme domaine/nom, 2026.1.3 et plus) sinon id (forme domaine-object_id, ancienne) ; chemin de l'action tiré
// de la même forme. Authentification : auth basic ou digest (client.mjs). Un flux ouvert par appareil ajouté, gardé ouvert (reprise après 5 s, puis 30 s) : l'état est tenu à jour
// sans interroger l'appareil. Canaux : switch et light ; sensor : mesures (unité lue dans l'état) ; le reste : informations en lecture seule.
import { flux, requete, erreurCode } from './client.mjs';
import { deRvb, versRvb, versKelvin, versMired, borner } from './modele.mjs';
import { log } from '../../core/outils.mjs';

const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const DOMAINES = ['switch', 'light', 'sensor', 'binary_sensor', 'text_sensor', 'fan', 'cover', 'select', 'number', 'button', 'lock', 'climate', 'alarm_control_panel', 'valve', 'event', 'update', 'datetime', 'date', 'time', 'text', 'media_player'];
// Entité d'un événement state -> {cle, domaine, segments (chemin de l'action, sans encodage)} | null
export function entite(d) {
  if (!d || typeof d !== 'object') return null;
  const neuf = typeof d.name_id === 'string' && d.name_id.includes('/') ? d.name_id : typeof d.id === 'string' && d.id.includes('/') ? d.id : null;
  if (neuf) {
    const p = neuf.split('/');
    if (p.length < 2 || p.length > 3 || !DOMAINES.includes(p[0]) || p.slice(1).some((x) => !x || x.length > 100)) return null;
    return { cle: neuf.slice(0, 200), domaine: p[0], segments: p.slice(1) };
  }
  if (typeof d.id !== 'string') return null;
  const m = /^([a-z_]+)-([A-Za-z0-9_.-]{1,100})$/.exec(d.id);
  if (!m || !DOMAINES.includes(m[1])) return null;
  return { cle: d.id, domaine: m[1], segments: [m[2]] };
}
export const cheminAction = (e, action, params) => '/' + e.domaine + '/' + e.segments.map(encodeURIComponent).join('/') + '/' + action + (params ? '?' + params : '');
const UNITES = { '°C': 'temperature', '°F': 'temperature', W: 'puissance', kWh: 'energie', Wh: 'energie', V: 'tension', A: 'courant', lx: 'lux', hPa: 'pression', ppm: 'co2', 'µg/m³': 'pm25', dB: 'son' };
const uniteDe = (texte) => { const m = /^\s*-?[0-9.]+\s*(.+)$/.exec(String(texte || '')); return m ? m[1].trim().slice(0, 12) : null; };
const nomDe = (d, e) => (typeof d.name === 'string' && d.name.trim() ? d.name.trim() : e.segments[e.segments.length - 1]).slice(0, 40);

// États reçus (Map cle -> données) -> lecture normalisée ; canaux : ceux du registre (cle -> n), sinon dans l'ordre d'arrivée
// Boutons (domaine button : touches d'une télécommande infrarouge ou radio définies dans ESPHome, redémarrage...) : n de BOUTON_BASE à BOUTON_BASE + 15, ceux du
// registre (cle -> n), sinon dans l'ordre des clés ; un bouton n'a pas d'état (web_server.cpp : id et nom seulement).
export const BOUTON_BASE = 20;
export function lecture(etats, canauxConnus = null, boutonsConnus = null) {
  const canaux = [], mesures = [], brut = {}, boutons = [];
  const connus = new Map((canauxConnus || []).map((c) => [c.cle, c.n]));
  let suivant = canauxConnus ? Math.max(-1, ...canauxConnus.map((c) => c.n)) + 1 : 0;
  for (const [cle, d] of etats) {
    const e = entite(d);
    if (!e) continue;
    if (e.domaine === 'switch' || e.domaine === 'light') {
      let n = connus.has(cle) ? connus.get(cle) : null;
      if (n === null) { if (canauxConnus || suivant >= 16) continue; n = suivant++; }
      const on = typeof d.value === 'boolean' ? d.value : d.state === 'ON' ? true : d.state === 'OFF' ? false : null;
      const c = { n, cle, nom: nomDe(d, e), genre: e.domaine === 'light' ? 'lumiere' : 'relais', on };
      if (e.domaine === 'light') {
        if (nb(d.brightness) !== null) { c.niveau = d.brightness > 0 ? borner(Math.round(d.brightness * 100 / 255), 1, 100) : null; c.ecrNiveau = true; }
        if (d.color && typeof d.color === 'object' && nb(d.color.r) !== null) { c.couleur = deRvb(d.color.r, d.color.g, d.color.b); c.ecrCouleur = true; }
        if (nb(d.color_temp) !== null) { c.kelvin = versKelvin(d.color_temp); c.ecrKelvin = true; c.kMin = nb(d.max_mireds) ? versKelvin(d.max_mireds) : 2000; c.kMax = nb(d.min_mireds) ? versKelvin(d.min_mireds) : 6535; }
        if (c.ecrCouleur && c.ecrKelvin) c.mode = /white|temp/i.test(String(d.color_mode || '')) ? 'temperature' : 'color';
      }
      canaux.push(c);
    } else if (e.domaine === 'button') {
      boutons.push({ cle, nom: nomDe(d, e), e });
    } else if (e.domaine === 'sensor' && nb(d.value) !== null) {
      const u = uniteDe(d.state), cap = UNITES[u] || 'mesure';
      let v = d.value;
      if (u === '°F') v = Math.round(((v - 32) * 5 / 9) * 10) / 10;
      if (u === 'Wh') v = Math.round(v) / 1000;
      mesures.push({ cap, valeur: Math.round(v * 1000) / 1000, libelle: nomDe(d, e), ...(cap === 'mesure' && u ? { unite: u } : {}) });
    } else brut[cle] = typeof d.state === 'string' ? d.state.slice(0, 200) : d.value;
  }
  canaux.sort((a, b) => a.n - b.n);
  return { canaux, mesures, brut, boutons: numeroter(boutons, boutonsConnus) };
}
function numeroter(boutons, connus) {
  if (Array.isArray(connus)) { const m = new Map(connus.map((b) => [b.cle, b.n])); return boutons.filter((b) => m.has(b.cle)).map((b) => ({ ...b, n: m.get(b.cle) })).sort((a, b) => a.n - b.n); }
  return boutons.sort((a, b) => (a.cle < b.cle ? -1 : a.cle > b.cle ? 1 : 0)).slice(0, 16).map((b, i) => ({ ...b, n: BOUTON_BASE + i }));
}

// Instantané (ajout) : ouvre le flux, garde les états reçus pendant 1,2 s de calme (3,5 s au plus) -> {etats: Map, titre}
export async function instantane(adresse, id, delai = 3500) {
  try { return await instantane1(adresse, id, delai); } catch (e) { if (e && e.code === 'WF_DEFI') return instantane1(adresse, id, delai); throw e; }
}
function instantane1(adresse, id, delai) {
  return new Promise((resolve, reject) => {
    const etats = new Map(); let titre = null, calme = null, vu = false;
    const fini = (e) => { clearTimeout(calme); clearTimeout(total); f.fermer(); if (e) reject(e); else resolve({ etats, titre, vu }); };
    const f = flux(adresse, '/events', {
      id,
      rappel: (type, data) => {
        vu = true;
        let d; try { d = JSON.parse(data); } catch (x) { return; }
        if (type === 'ping' && d && typeof d.title === 'string') titre = d.title.slice(0, 60);
        if (type === 'state') { const e = entite(d); if (e) etats.set(e.cle, d); }
        clearTimeout(calme); calme = setTimeout(() => fini(null), 1200);
      },
      fin: (e) => { if (e) fini(e); else fini(null); },
      delaiOuverture: Math.min(delai, 3000),
    });
    const total = setTimeout(() => fini(null), delai);
  });
}
// -> {protocole, nom, modele, ver, motDePasse, utilisateur?} | null
export async function identifier(adresse, delai) {
  let s;
  try { s = await instantane(adresse, null, Math.max(1500, delai - 500)); } catch (e) {
    if (e && e.code === 'WF_MDP') return { protocole: 'esphome', nom: 'ESPHome', modele: 'ESPHome', ver: null, motDePasse: true, utilisateur: '' };
    if (['WF_RESEAU', 'WF_DELAI', 'WF_TROP', 'WF_HTTP', 'WF_ABSENT', 'WF_DEFI'].includes(e && e.code)) return null;
    throw e;
  }
  if (!s.titre && !s.etats.size) return null;
  return { protocole: 'esphome', nom: s.titre || 'ESPHome', modele: 'ESPHome', ver: null, motDePasse: false, _s: s };
}

// Flux gardés ouverts : rid -> {etats, ouvert, f, attente, echecs, vu}
const suivis = new Map();
export function suivre(app, id) {
  let s = suivis.get(app.rid);
  if (s && s.adresse === app.adresse) return s;
  if (s) arreter(app.rid);
  s = { adresse: app.adresse, etats: new Map(), ouvert: false, f: null, attente: null, echecs: 0, vu: null, arrete: false, code: null };
  suivis.set(app.rid, s);
  const ouvrir = () => {
    if (s.arrete) return;
    s.f = flux(app.adresse, '/events', {
      id: id(),
      rappel: (type, data) => {
        s.ouvert = true; s.echecs = 0; s.vu = new Date().toISOString();
        if (type !== 'state') return;
        let d; try { d = JSON.parse(data); } catch (x) { return; }
        const e = entite(d);
        if (e) s.etats.set(e.cle, { ...(s.etats.get(e.cle) || {}), ...d });
      },
      fin: (e) => {
        s.ouvert = false; s.f = null;
        if (s.arrete) return;
        const code = (e && e.code) || 'WF_FERME';
        if (code !== s.code) log('wifi : flux ESPHome', app.rid, 'fermé (' + code + ')');
        s.code = code;
        s.attente = setTimeout(ouvrir, code === 'WF_DEFI' && s.echecs < 2 ? (s.echecs++, 200) : ++s.echecs > 3 ? 30000 : 5000);
      },
    });
  };
  ouvrir();
  return s;
}
export function amorcer(app, etats, id) { const s = suivre(app, id); for (const [k, v] of etats) s.etats.set(k, v); }
export function arreter(rid) { const s = suivis.get(rid); if (!s) return; s.arrete = true; clearTimeout(s.attente); if (s.f) s.f.fermer(); suivis.delete(rid); }
export const etatSuivi = (rid) => suivis.get(rid) || null;

// Commande d'un canal : {on?, level?, hue?, sat?, kelvin?, mode?} -> un POST (documentation : turn_on avec paramètres, turn_off)
export function action(canal, set) {
  const e = entite({ name_id: canal.cle.includes('/') ? canal.cle : undefined, id: canal.cle });
  if (!e) throw erreurCode('WF_HTTP');
  if (set.on === false) return cheminAction(e, 'turn_off');
  const p = [];
  if (canal.genre === 'lumiere') {
    if (Number.isFinite(set.level)) p.push('brightness=' + borner(Math.round(set.level * 255 / 100), 1, 255));
    if (Number.isFinite(set.hue) && Number.isFinite(set.sat) && set.mode !== 'temperature') { const [r, g, b] = versRvb(set.hue, set.sat); p.push('r=' + r, 'g=' + g, 'b=' + b); }
    if (Number.isFinite(set.kelvin) && set.mode !== 'color') p.push('color_temp=' + versMired(set.kelvin));
  }
  if (set.on !== true && !p.length) return null;
  return cheminAction(e, 'turn_on', p.join('&') || null);
}
// Appui sur un bouton (documentation « Web Server API » : POST /button/<nom>/press ; web_server.cpp : 200 sans corps)
export async function presser(adresse, bouton, id, delai) {
  const r = await requete(adresse, 'POST', cheminAction(bouton.e, 'press'), { id, delai });
  if (r.statut !== 200) throw erreurCode(r.statut === 404 ? 'WF_ABSENT' : 'WF_REFUS', { statut: r.statut });
}
export async function commander(adresse, canal, set, id, delai) {
  const c = action(canal, set);
  if (!c) return;
  const r = await requete(adresse, 'POST', c, { id, delai });
  if (r.statut !== 200) throw erreurCode(r.statut === 404 ? 'WF_ABSENT' : 'WF_REFUS', { statut: r.statut });
}
// FIN
