// @zone plan | Soleil à l'instant présent (étape maquette, demande du 30/12 : « simuler la position du soleil dans le ciel à l'instant T ») : sa direction et sa hauteur, pour la lumière du jour des pièces en 3D (public/soleil.js, rayons.js).
// Calculé ici : la position de la maison (réglage Météo, Admin) ne sort jamais du serveur. Elle est arrondie au degré avant le calcul (environ 100 km ; le soleil n'y change que d'un demi-degré au plus) et l'angle renvoyé l'est aussi :
// la réponse, lue par un appareil Usage, ne dit donc rien de plus précis. Sans position : jour ou nuit seulement, d'après le centre de la France. Aucune requête Internet propre ; nuages : ceux de la météo, si elle est ON.
import { ciel } from './meteo.mjs';

const RAD = Math.PI / 180, CENTRE = { lat: 47, lon: 2 };
/** Formules simplifiées de l'Almanach astronomique (à 0,01° environ jusqu'en 2050) -> az : direction, degrés depuis le nord vers l'est ; h : hauteur au-dessus de l'horizon, degrés
 * @param {number} t (ms) @param {number} lat @param {number} lon */
export function positionSoleil(t, lat, lon) {
  const n = t / 864e5 + 2440587.5 - 2451545, g = (357.528 + 0.9856003 * n) * RAD, l = (280.46 + 0.9856474 * n + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD, e = (23.439 - 4e-7 * n) * RAD;
  const ad = Math.atan2(Math.cos(e) * Math.sin(l), Math.cos(l)), d = Math.asin(Math.sin(e) * Math.sin(l)), H = ((18.697374558 + 24.06570982441908 * n) * 15 + lon) * RAD - ad, p = lat * RAD;
  const h = Math.asin(Math.sin(p) * Math.sin(d) + Math.cos(p) * Math.cos(d) * Math.cos(H)), az = Math.atan2(-Math.sin(H), Math.tan(d) * Math.cos(p) - Math.sin(p) * Math.cos(H));
  return { az: ((az / RAD) % 360 + 360) % 360, h: h / RAD };
}
/** @param {{position: {lat: number, lon: number} | null, nuages: number | null}} c (meteo.mjs) @param {number} t (ms) */
export function lire(c, t) {
  const q = c.position ? { lat: Math.round(c.position.lat), lon: Math.round(c.position.lon) } : CENTRE, s = positionSoleil(t, q.lat, q.lon);
  return { jour: s.h > 0, soleil: c.position ? { az: Math.round(s.az) % 360, h: Math.round(s.h) } : null, nuages: typeof c.nuages === 'number' ? Math.round(Math.max(0, Math.min(100, c.nuages)) / 10) / 10 : null };
}
export const routes = [
  // {jour, soleil: {az, h} | null (position de la maison non réglée), nuages: 0 à 1 | null}
  ['GET', '/api/soleil', async () => lire(ciel(), Date.now()), { droit: 'usage' }],
];
// FIN
