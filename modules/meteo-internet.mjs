// @zone meteo | Météo par Internet (exception « Météo » de CLAUDE.md, règle « Météo » de .claude/rules/meteo.md) : client du service public Open-Meteo (gratuit, sans clé ni compte,
// données CC BY 4.0, à citer), hôte unique api.open-meteo.com, HTTPS strict (rejectUnauthorized par défaut), GET seul, aucun en-tête d'identité ; seules données envoyées : latitude et
// longitude arrondies à 0,01° (environ 1 km). Fonctions pures (adresse, analyser, libelleCode) et requete(lat, lon) bornée (10 s, 256 Ko). Rien de journalisé qui contienne la position.
import https from 'node:https';
import http from 'node:http';

export const HOTE = 'api.open-meteo.com';
export const ATTRIBUTION = 'Données météo : Open-Meteo.com (licence CC BY 4.0)';
export const DELAI = 10000, TAILLE_MAX = 262144, HEURES = 12, JOURS = 3;
// Arrondi de la position envoyée (0,01° : environ 1 km) ; null si hors bornes
export const arrondi = (x) => Math.round(x * 100) / 100;
export const latValide = (x) => typeof x === 'number' && Number.isFinite(x) && x >= -90 && x <= 90;
export const lonValide = (x) => typeof x === 'number' && Number.isFinite(x) && x >= -180 && x <= 180;
const COURANT = ['temperature_2m', 'relative_humidity_2m', 'apparent_temperature', 'is_day', 'precipitation', 'weather_code', 'cloud_cover', 'pressure_msl', 'wind_speed_10m', 'wind_direction_10m', 'wind_gusts_10m'];
const HORAIRE = ['temperature_2m', 'precipitation_probability', 'weather_code'];
const JOURNALIER = ['weather_code', 'temperature_2m_max', 'temperature_2m_min', 'precipitation_sum', 'precipitation_probability_max', 'sunrise', 'sunset'];
// Chemin de la requête (documentation officielle : open-meteo.com/en/docs, /v1/forecast) ; unités par défaut : °C, km/h, mm, hPa
export function chemin(lat, lon) {
  if (!latValide(lat) || !lonValide(lon)) throw new Error('position invalide');
  return '/v1/forecast?latitude=' + arrondi(lat).toFixed(2) + '&longitude=' + arrondi(lon).toFixed(2) + '&current=' + COURANT.join(',') + '&hourly=' + HORAIRE.join(',')
    + '&daily=' + JOURNALIER.join(',') + '&timezone=auto&forecast_days=' + JOURS;
}
// Codes météo OMM (WMO) de la documentation Open-Meteo -> libellé et groupe d'icône (soleil, nuage, brouillard, pluie, neige, orage)
const CODES = {
  0: ['Ciel dégagé', 'soleil'], 1: ['Plutôt dégagé', 'soleil'], 2: ['Partiellement nuageux', 'eclaircie'], 3: ['Couvert', 'nuage'], 45: ['Brouillard', 'brouillard'], 48: ['Brouillard givrant', 'brouillard'],
  51: ['Bruine légère', 'pluie'], 53: ['Bruine', 'pluie'], 55: ['Bruine dense', 'pluie'], 56: ['Bruine verglaçante', 'pluie'], 57: ['Bruine verglaçante dense', 'pluie'],
  61: ['Pluie faible', 'pluie'], 63: ['Pluie', 'pluie'], 65: ['Pluie forte', 'pluie'], 66: ['Pluie verglaçante', 'pluie'], 67: ['Pluie verglaçante forte', 'pluie'],
  71: ['Neige faible', 'neige'], 73: ['Neige', 'neige'], 75: ['Neige forte', 'neige'], 77: ['Grains de neige', 'neige'],
  80: ['Averses faibles', 'pluie'], 81: ['Averses', 'pluie'], 82: ['Averses violentes', 'pluie'], 85: ['Averses de neige', 'neige'], 86: ['Fortes averses de neige', 'neige'],
  95: ['Orage', 'orage'], 96: ['Orage avec grêle', 'orage'], 99: ['Orage avec forte grêle', 'orage'],
};
export const libelleCode = (c) => (Number.isInteger(c) && CODES[c] ? { code: c, libelle: CODES[c][0], icone: CODES[c][1] } : null);
const nb = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const tx = (v) => (typeof v === 'string' && /^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(v) ? v : null);
const a = (o, k) => (o && Array.isArray(o[k]) ? o[k] : []);
// Réponse JSON -> {actuel, heures, jours} (position de la réponse jamais gardée) ; lève si la forme n'est pas celle attendue
export function analyser(j) {
  if (!j || typeof j !== 'object' || j.error === true || !j.current || typeof j.current !== 'object') throw new Error('réponse inattendue');
  const c = j.current, t0 = tx(c.time);
  const actuel = {
    temperature: nb(c.temperature_2m), humidite: nb(c.relative_humidity_2m), ressentie: nb(c.apparent_temperature), precipitation: nb(c.precipitation),
    nuages: nb(c.cloud_cover), pression: nb(c.pressure_msl), vent: nb(c.wind_speed_10m), rafales: nb(c.wind_gusts_10m), direction: nb(c.wind_direction_10m),
    jour: c.is_day === 1 ? true : c.is_day === 0 ? false : null, ciel: libelleCode(c.weather_code), mesure_le: t0,
  };
  const h = j.hourly || {}, ht = a(h, 'time'), debut = t0 ? t0.slice(0, 13) : '';
  const heures = [];
  for (let i = 0; i < ht.length && heures.length < HEURES; i++) {
    const t = tx(ht[i]);
    if (!t || t.slice(0, 13) < debut) continue;
    heures.push({ t, temperature: nb(a(h, 'temperature_2m')[i]), pluie_prob: nb(a(h, 'precipitation_probability')[i]), ciel: libelleCode(a(h, 'weather_code')[i]) });
  }
  const d = j.daily || {}, jours = a(d, 'time').slice(0, JOURS).map((t, i) => ({
    date: tx(t), min: nb(a(d, 'temperature_2m_min')[i]), max: nb(a(d, 'temperature_2m_max')[i]), pluie: nb(a(d, 'precipitation_sum')[i]),
    pluie_prob: nb(a(d, 'precipitation_probability_max')[i]), ciel: libelleCode(a(d, 'weather_code')[i]), lever: tx(a(d, 'sunrise')[i]), coucher: tx(a(d, 'sunset')[i]),
  })).filter((x) => x.date);
  return { actuel, heures, jours };
}
// Banc seulement : DOMOWA_METEO_ESSAI = http://127.0.0.1:<port> (faux service, boucle locale exclusivement ; toute autre valeur ignorée)
function cible() {
  const e = process.env.DOMOWA_METEO_ESSAI, m = /^http:\/\/127\.0\.0\.1:(\d{2,5})$/.exec(e || '');
  return m ? { mod: http, hostname: '127.0.0.1', port: Number(m[1]) } : { mod: https, hostname: HOTE, port: 443 };
}
// GET borné -> objet analysé ; erreurs : messages courts sans position ni adresse (journal sûr)
export function requete(lat, lon, o = {}) {
  const c = o.cible || cible(), p = chemin(lat, lon);
  return new Promise((res, rej) => {
    let fini = false;
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(t); e ? rej(e) : res(v); };
    const req = c.mod.request({ hostname: c.hostname, port: c.port, path: p, method: 'GET', headers: { accept: 'application/json', 'user-agent': 'domowa' }, agent: false }, (r) => {
      let n = 0; const morceaux = [];
      r.on('data', (x) => { n += x.length; if (n > TAILLE_MAX) { req.destroy(); fin(new Error('réponse trop longue')); } else morceaux.push(x); });
      r.on('end', () => {
        if (r.statusCode !== 200) return fin(new Error('service météo : réponse ' + r.statusCode));
        try { fin(null, analyser(JSON.parse(Buffer.concat(morceaux).toString('utf8')))); } catch (e) { fin(new Error('service météo : réponse illisible')); }
      });
      r.on('error', () => fin(new Error('service météo injoignable')));
    });
    const t = setTimeout(() => { req.destroy(); fin(new Error('service météo : délai dépassé')); }, o.delai || DELAI);
    req.on('error', (e) => fin(new Error(e && /CERT|SSL|TLS/i.test(String(e.code || '')) ? 'service météo : certificat refusé' : 'service météo injoignable')));
    req.end();
  });
}
// FIN
