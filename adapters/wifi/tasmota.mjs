// @zone wifi | Protocole Tasmota (documentation officielle tasmota.github.io : « Commands » (with Web Requests, Power<x>, Dimmer, HSBColor, CT, Backlog, Status) et « JSON Status
// Responses ») : GET /cm?cmnd=<commande encodée>, identifiants en paramètres user et password quand l'interface web est protégée (WebPassword ; utilisateur admin par défaut).
// Lecture : Status 0 (StatusSTS : POWER ou POWER1..n, Dimmer, HSBColor, CT ; StatusSNS : ENERGY et capteurs ; Status : DeviceName, FriendlyName, Module ; StatusFWR.Version). Canaux :
// une sortie par clé POWER<x> ; avec Dimmer, la dernière est la lumière (relais d'abord, puis la lumière : SetOption68 de « Commands »). Écriture : Power<x> On|Off, Dimmer, HSBColor, CT
// (Backlog pour plusieurs). Réseau, MQTT, Wi-Fi : privés. Jamais l'adresse ni les identifiants dans un journal.
// Étape openbeken : OpenBeken (puces Tuya reflashées ; dépôt officiel openshwprojects/OpenBK7231T_App, lu le 14/12 : docs/commands.md, src/httpserver/json_interface.c et http_basic_auth.c)
// répond au même /cm?cmnd= (Status 0 au format Tasmota, StatusFWR.SDK = "obk", Power<x>, Dimmer, HSBColor, CT, Backlog) ; protégé : HTTP Basic, utilisateur admin (401, royaume
// « OpenBeken HTTP Server ») au lieu des paramètres user et password : les identifiants sont donc aussi donnés au client (Basic sur 401).
import { requete, erreurCode } from './client.mjs';
import { versKelvin, versMired, borner } from './modele.mjs';

const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const PRIVES = ['StatusNET', 'StatusMQT', 'StatusLOG', 'StatusPRM', 'StatusMEM', 'StatusTIM'];
// Chemin d'une commande ; identifiants (protégé) en paramètres, comme la documentation l'exige
export function chemin(cmd, id) {
  const p = id ? 'user=' + encodeURIComponent(id.utilisateur) + '&password=' + encodeURIComponent(id.mdp) + '&' : '';
  return '/cm?' + p + 'cmnd=' + encodeURIComponent(cmd);
}
// Réponse « mot de passe requis » : 401, ou JSON {WARNING: "Need user=...&password=..."}
const demandeMdp = (r) => r.statut === 401 || (r.json && typeof r.json.WARNING === 'string' && /user=.*password=/i.test(r.json.WARNING));
async function cmd(adresse, commande, id, delai) {
  const r = await requete(adresse, 'GET', chemin(commande, id), { delai, rendre401: true, id }); // id : Basic d'OpenBeken sur 401
  if (demandeMdp(r)) throw erreurCode(id ? 'WF_MDP_FAUX' : 'WF_MDP');
  if (r.statut !== 200 || !r.json || typeof r.json !== 'object') throw erreurCode('WF_HTTP', { statut: r.statut });
  return r.json;
}
const nomDe = (s) => {
  const st = (s && s.Status) || {};
  const f = Array.isArray(st.FriendlyName) ? st.FriendlyName[0] : st.FriendlyName;
  return [st.DeviceName, f].find((v) => typeof v === 'string' && v.trim()) || 'Tasmota';
};
const estObk = (s) => !!(s && s.StatusFWR && s.StatusFWR.SDK === 'obk');
// Modèle affiché : Tasmota (module n) ou OpenBeken (puce)
export const modeleDe = (s) => (estObk(s) ? 'OpenBeken' + (typeof s.StatusFWR.Hardware === 'string' && s.StatusFWR.Hardware ? ' (' + s.StatusFWR.Hardware.slice(0, 20) + ')' : '') : 'Tasmota' + (nb(s.Status.Module) !== null ? ' (module ' + s.Status.Module + ')' : ''));
// -> {protocole, nom, modele, ver, motDePasse, utilisateur?} | null (pas un Tasmota ni un OpenBeken)
export async function identifier(adresse, delai) {
  let r;
  try { r = await requete(adresse, 'GET', chemin('Status 0', null), { delai, rendre401: true }); } catch (e) { if (['WF_RESEAU', 'WF_DELAI', 'WF_TROP', 'WF_HTTP'].includes(e && e.code)) return null; throw e; }
  if (r.json && typeof r.json.WARNING === 'string' && /user=.*password=/i.test(r.json.WARNING)) return { protocole: 'tasmota', nom: 'Tasmota', modele: 'Tasmota', ver: null, motDePasse: true, utilisateur: 'admin' };
  if (r.statut === 401 && r.defi && r.defi.schema === 'basic' && /OpenBeken/i.test(r.defi.realm || '')) return { protocole: 'tasmota', nom: 'OpenBeken', modele: 'OpenBeken', ver: null, motDePasse: true, utilisateur: 'admin' };
  const s = r.json;
  if (r.statut !== 200 || !s || typeof s !== 'object' || !s.Status || !s.StatusFWR) return null;
  return { protocole: 'tasmota', nom: String(nomDe(s)).trim().slice(0, 60), modele: modeleDe(s), ver: typeof s.StatusFWR.Version === 'string' ? s.StatusFWR.Version.slice(0, 40) : null, motDePasse: false, _s: s };
}
// Status 0 -> {s, nom, ver}
export async function statut(adresse, id, delai) {
  const s = await cmd(adresse, 'Status 0', id, delai);
  if (!s.Status) throw erreurCode('WF_HTTP');
  return s;
}
const MESURES = { Temperature: 'temperature', Humidity: 'humidite', Pressure: 'pression', Illuminance: 'lux', CarbonDioxide: 'co2', eCO2: 'co2', PM2_5: 'pm25', 'PM2.5': 'pm25', PM10: 'pm10', PM1: 'pm1' };
// Status 0 -> lecture normalisée (modele.mjs)
export function lecture(s) {
  const sts = (s && s.StatusSTS) || {}, sns = (s && s.StatusSNS) || {};
  const cles = Object.keys(sts).filter((k) => /^POWER\d*$/.test(k)).sort((a, b) => (Number(a.slice(5)) || 1) - (Number(b.slice(5)) || 1)).slice(0, 16);
  const lum = nb(sts.Dimmer) !== null;
  const canaux = cles.map((k, i) => {
    const c = { n: i, cle: k, genre: lum && i === cles.length - 1 ? 'lumiere' : 'relais', on: sts[k] === 'ON' ? true : sts[k] === 'OFF' ? false : null };
    if (c.genre === 'lumiere') {
      c.niveau = sts.Dimmer > 0 ? sts.Dimmer : null; c.ecrNiveau = true;
      if (typeof sts.HSBColor === 'string') { const [h, sa] = sts.HSBColor.split(',').map(Number); if (Number.isFinite(h) && Number.isFinite(sa)) { c.couleur = { hue: borner(Math.round(h), 0, 359), sat: borner(sa / 100, 0, 1) }; c.ecrCouleur = true; } }
      if (nb(sts.CT) !== null) { c.kelvin = versKelvin(sts.CT); c.kMin = 2000; c.kMax = 6535; c.ecrKelvin = true; }
      if (c.ecrCouleur && c.ecrKelvin) c.mode = c.couleur && c.couleur.sat > 0 ? 'color' : 'temperature';
    }
    return c;
  });
  const mesures = [];
  const e = sns.ENERGY;
  if (e && typeof e === 'object') {
    const v = (x) => (Array.isArray(x) ? nb(x[0]) : nb(x));
    if (v(e.Power) !== null) mesures.push({ cap: 'puissance', valeur: v(e.Power) });
    if (v(e.Total) !== null) mesures.push({ cap: 'energie', valeur: Math.round(v(e.Total) * 1000) / 1000 });
    if (v(e.Voltage) !== null) mesures.push({ cap: 'tension', valeur: v(e.Voltage) });
    if (v(e.Current) !== null) mesures.push({ cap: 'courant', valeur: v(e.Current) });
  }
  const f = sns.TempUnit === 'F';
  for (const [capteur, o] of Object.entries(sns)) {
    if (capteur === 'ENERGY' || !o || typeof o !== 'object' || Array.isArray(o)) continue;
    for (const [k, val] of Object.entries(o)) {
      const cap = MESURES[k];
      if (!cap || nb(val) === null) continue;
      const valeur = cap === 'temperature' && f ? Math.round(((val - 32) * 5 / 9) * 10) / 10 : val;
      mesures.push({ cap, valeur, libelle: capteur.slice(0, 30) });
    }
  }
  const brut = {};
  for (const k of Object.keys(s || {})) brut[k] = s[k];
  return { canaux, mesures, brut, prives: PRIVES };
}
// Commande d'un canal : set {on?, level?, hue?, sat?, kelvin?, mode?} -> une requête (Backlog si plusieurs)
export function commandes(canal, set) {
  const l = [];
  const p = canal.cle === 'POWER' ? 'Power' : 'Power' + canal.cle.slice(5);
  if (set.on === false) return [p + ' Off'];
  if (canal.genre === 'lumiere') {
    if (Number.isFinite(set.level)) l.push('Dimmer ' + borner(Math.round(set.level), 1, 100));
    if (Number.isFinite(set.hue) && Number.isFinite(set.sat) && set.mode !== 'temperature') l.push('HSBColor ' + borner(Math.round(set.hue), 0, 359) + ',' + borner(Math.round(set.sat * 100), 0, 100) + ',' + (Number.isFinite(set.level) ? borner(Math.round(set.level), 1, 100) : borner(Math.round(canal.niveau || 100), 1, 100)));
    if (Number.isFinite(set.kelvin) && set.mode !== 'color') l.push('CT ' + borner(versMired(set.kelvin), 153, 500));
  }
  if (set.on === true) l.unshift(p + ' On');
  return l;
}
export async function commander(adresse, canal, set, id, delai) {
  const l = commandes(canal, set);
  if (!l.length) return;
  await cmd(adresse, l.length > 1 ? 'Backlog ' + l.join('; ') : l[0], id, delai);
}
// FIN
