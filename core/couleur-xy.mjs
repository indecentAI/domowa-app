// @zone equipements | Conversions de couleur des protocoles à coordonnées CIE xy (Zigbee, Matter) : teinte 0-359 et saturation 0-1 <-> xy (sRGB, D65, gamma sRGB), mired <-> kelvin (1801-6535). Fonctions pures.
// versXy n'arrondit pas : zigbee arrondit lui-même à 4 décimales (format attendu par Zigbee2MQTT), matter convertit en entiers.
const borner = (v, a, b) => Math.min(b, Math.max(a, v));
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const gam = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
function hsVersRvb(h, s) {
  const x = (((h % 360) + 360) % 360) / 60, c = borner(s, 0, 1), y = c * (1 - Math.abs((x % 2) - 1)), m = 1 - c;
  const [r, g, b] = x < 1 ? [c, y, 0] : x < 2 ? [y, c, 0] : x < 3 ? [0, c, y] : x < 4 ? [0, y, c] : x < 5 ? [y, 0, c] : [c, 0, y];
  return [r + m, g + m, b + m];
}
export function versXy(h, s) {
  const [r, g, b] = hsVersRvb(h, s).map(lin);
  const X = r * 0.4124 + g * 0.3576 + b * 0.1805, Y = r * 0.2126 + g * 0.7152 + b * 0.0722, Z = r * 0.0193 + g * 0.1192 + b * 0.9505, t = X + Y + Z;
  return t ? { x: X / t, y: Y / t } : { x: 0.3127, y: 0.329 };
}
export function deXy(x, y) {
  if (!(y > 0)) return null;
  const Y = 1, X = (x / y) * Y, Z = ((1 - x - y) / y) * Y;
  let rgb = [X * 3.2406 - Y * 1.5372 - Z * 0.4986, -X * 0.9689 + Y * 1.8758 + Z * 0.0415, X * 0.0557 - Y * 0.204 + Z * 1.057].map((v) => Math.max(0, v));
  const mx = Math.max(...rgb) || 1;
  rgb = rgb.map((v) => gam(v / mx));
  const [R, G, B] = rgb, M = Math.max(R, G, B), mn = Math.min(R, G, B), d = M - mn;
  let h = 0;
  if (d) h = M === R ? ((G - B) / d) % 6 : M === G ? (B - R) / d + 2 : (R - G) / d + 4;
  return { hue: Math.round((h * 60 + 360) % 360) % 360, sat: M ? Math.round((d / M) * 100) / 100 : 0 };
}
export const versKelvin = (mired) => (typeof mired === 'number' && Number.isFinite(mired) && mired > 0 ? borner(Math.round(1e6 / mired), 1801, 6535) : null);
export const versMired = (k) => Math.round(1e6 / borner(Number(k), 1801, 6535));
// FIN
