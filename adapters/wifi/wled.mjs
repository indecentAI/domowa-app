// @zone wifi | Protocole WLED (documentation officielle kno.wled.ge « JSON API ») : GET /json/info (brand « WLED », name, ver, arch, leds.count ; mac : privée, jamais gardée),
// GET /json/state (on, bri 0-255, seg[0].col[0] = [r, g, b(, w)]), POST /json/state avec l'état partiel (on, bri 1-255, seg: [{id: 0, col: [[r, g, b]]}]). Pas d'authentification dans
// l'API. Un canal : la lumière (luminosité, couleur du segment 0 ; la luminosité reste celle de bri).
import { json, erreurCode } from './client.mjs';
import { deRvb, versRvb, borner } from './modele.mjs';

const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
// -> {protocole, nom, modele, ver, motDePasse: false} | null
export async function identifier(adresse, delai) {
  let r;
  try { r = await json(adresse, 'GET', '/json/info', { delai }); } catch (e) { if (['WF_RESEAU', 'WF_DELAI', 'WF_TROP', 'WF_HTTP', 'WF_ABSENT', 'WF_MDP'].includes(e && e.code)) return null; throw e; }
  const i = r.json;
  if (!i || typeof i !== 'object' || i.brand !== 'WLED') return null;
  const leds = i.leds && nb(i.leds.count);
  return { protocole: 'wled', nom: (typeof i.name === 'string' && i.name.trim() ? i.name.trim() : 'WLED').slice(0, 60), modele: 'WLED' + (leds ? ' · ' + leds + ' LED' : ''), ver: typeof i.ver === 'string' ? i.ver.slice(0, 40) : null, motDePasse: false };
}
export async function etat(adresse, delai) {
  const r = await json(adresse, 'GET', '/json/state', { delai });
  if (!r.json || typeof r.json !== 'object' || typeof r.json.on !== 'boolean') throw erreurCode('WF_HTTP');
  return r.json;
}
export function lecture(st) {
  const seg = Array.isArray(st.seg) && st.seg[0] && typeof st.seg[0] === 'object' ? st.seg[0] : {};
  const col = Array.isArray(seg.col) && Array.isArray(seg.col[0]) ? seg.col[0] : null;
  const c = { n: 0, cle: 'main', genre: 'lumiere', on: st.on, niveau: nb(st.bri) !== null && st.bri > 0 ? borner(Math.round(st.bri * 100 / 255), 1, 100) : null, ecrNiveau: true, ecrCouleur: true, mode: 'color' };
  if (col && col.length >= 3) c.couleur = deRvb(col[0], col[1], col[2]);
  const brut = {};
  for (const k of Object.keys(st).slice(0, 60)) if (k !== 'seg') brut[k] = st[k];
  brut.segments = Array.isArray(st.seg) ? st.seg.length : 0;
  return { canaux: [c], mesures: [], brut };
}
// set {on?, level?, hue?, sat?} -> état partiel (documentation : bri 1-255 et on:false pour OFF)
export function corps(set) {
  if (set.on === false) return { on: false };
  const b = {};
  if (set.on === true) b.on = true;
  if (Number.isFinite(set.level)) { b.bri = borner(Math.round(set.level * 255 / 100), 1, 255); b.on = true; }
  if (Number.isFinite(set.hue) && Number.isFinite(set.sat) && set.mode !== 'temperature') b.seg = [{ id: 0, col: [versRvb(set.hue, set.sat)] }];
  return b;
}
export async function commander(adresse, canal, set, id, delai) {
  const b = corps(set);
  if (!Object.keys(b).length) return;
  await json(adresse, 'POST', '/json/state', { corps: b, delai });
}
// FIN
