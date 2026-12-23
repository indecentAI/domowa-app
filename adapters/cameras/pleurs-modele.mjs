// @zone cameras | Reconnaissance d'un pleur de bébé (surveillance bébé), entièrement sur l'appareil : modèle YAMNet (Google, licence Apache-2.0, dépôt tensorflow/models), poids réduits dans pleurs-modele.bin (outils/pleurs-convertir.py). creerModele(poids) -> {analyser(son)} : son = 15 600 échantillons (0,975 s, 16 kHz mono, de -1 à 1) -> Float32Array des scores de 0 à 1, dans l'ordre de CLASSES. Calcul pur, sans dépendance ni réseau ; lancé hors du fil principal (pleurs-fil.mjs).
export const FREQ = 16000;
export const FENETRE = 15600; // 96 trames de 25 ms tous les 10 ms
export const CLASSES = ['pleurs', 'bebe', 'geignement', 'enfant_parle', 'babillage', 'enfants_crient', 'cri', 'rire', 'rire_bebe', 'chat', 'miaulement', 'miaulement_fort', 'parole', 'musique'];
const TRAMES = 96, BANDES = 64, FFT = 512, TRAME = 400, PAS = 160;
// Couches après la première (3x3, pas de 2, 32 canaux) : [canaux de sortie, pas] ; chacune = convolution 3x3 par canal puis 1x1.
const COUCHES = [[64, 1], [128, 2], [128, 1], [256, 2], [256, 1], [512, 2], [512, 1], [512, 1], [512, 1], [512, 1], [512, 1], [1024, 2], [1024, 1]];

// Calcul SIMD (WebAssembly, environ 6 fois plus rapide) : outils/pleurs-noyau.wat compilé ; absent ou refusé par la machine : même calcul en JavaScript.
const NOYAU = 'AGFzbQEAAAABDAFgCH9/f39/f39/AAIOAQFtB21lbW9pcmUCAAEDAgEABwkBBXBvaW50AAAKsAQBrQQCC38EeyADQQJ0IQwgAkECdCENAkADQCABRQ0BIAYgBSAM/AoAAEEAIQhBACEJA0AgByAJQQJ0aiAINgIAIAkgACAIQQJ0aioCAEMAAAAAXGohCSAIQQFqIgggAkkNAAtBACEKAkADQCAKQQRqIAlLDQEgByAKQQJ0aiESIAAgEigCAEECdGr9CQIAIRMgACASKAIEQQJ0av0JAgAhFCAAIBIoAghBAnRq/QkCACEVIAAgEigCDEECdGr9CQIAIRYgBCASKAIAIAxsaiEOIAQgEigCBCAMbGohDyAEIBIoAgggDGxqIRAgBCASKAIMIAxsaiERQQAhCwNAIAYgC2ogBiALav0ABAAgEyAOIAtq/QAEAP3mASAUIA8gC2r9AAQA/eYB/eQBIBUgECALav0ABAD95gEgFiARIAtq/QAEAP3mAf3kAf3kAf3kAf0LBAAgC0EQaiILIAxJDQALIApBBGohCgwACwsCQANAIAogCU8NASAHIApBAnRqKAIAIRIgACASQQJ0av0JAgAhEyAEIBIgDGxqIQ5BACELA0AgBiALaiAGIAtq/QAEACATIA4gC2r9AAQA/eYB/eQB/QsEACALQRBqIgsgDEkNAAsgCkEBaiEKDAALC0EAIQsDQCAGIAtq/QwAAAAAAAAAAAAAAAAAAAAAIAYgC2r9AAQA/esB/QsEACALQRBqIgsgDEkNAAsgACANaiEAIAYgDGohBiABQQFrIQEMAAsLCw==';
function noyau(memoire) {
  try { return new WebAssembly.Instance(new WebAssembly.Module(Buffer.from(NOYAU, 'base64')), { m: { memoire } }).exports.point; } catch (e) { return null; }
}

// ---------- spectre (log mel, mêmes constantes que l'original) ----------
const mel = (f) => 1127 * Math.log(1 + f / 700);
function filtres() { // par bande : premier point du spectre et ses poids
  const bas = mel(125), haut = mel(7500), pas = (haut - bas) / (BANDES + 1), r = [];
  for (let b = 0; b < BANDES; b++) {
    const g = bas + b * pas, poids = [];
    let debut = -1;
    for (let k = 1; k <= FFT / 2; k++) {
      const m = mel(k * FREQ / FFT), p = Math.min((m - g) / pas, (g + 2 * pas - m) / pas);
      if (p > 0) { if (debut < 0) debut = k; poids.push(p); }
    }
    r.push({ debut: Math.max(debut, 0), poids: Float32Array.from(poids) });
  }
  return r;
}
function creerSpectre() {
  const F = filtres(), hann = new Float64Array(TRAME), cos = new Float64Array(FFT / 2), sin = new Float64Array(FFT / 2), inv = new Uint16Array(FFT);
  for (let i = 0; i < TRAME; i++) hann[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / TRAME);
  for (let i = 0; i < FFT / 2; i++) { cos[i] = Math.cos(2 * Math.PI * i / FFT); sin[i] = -Math.sin(2 * Math.PI * i / FFT); }
  for (let i = 0; i < FFT; i++) { let x = i, y = 0; for (let b = 1; b < FFT; b <<= 1) { y = (y << 1) | (x & 1); x >>= 1; } inv[i] = y; }
  const re = new Float64Array(FFT), im = new Float64Array(FFT), mod = new Float64Array(FFT / 2 + 1), sortie = new Float32Array(TRAMES * BANDES);
  return (son) => {
    for (let t = 0; t < TRAMES; t++) {
      im.fill(0);
      for (let i = 0; i < FFT; i++) re[inv[i]] = i < TRAME ? son[t * PAS + i] * hann[i] : 0;
      for (let n = 2; n <= FFT; n <<= 1) {
        const d = n >> 1, saut = FFT / n;
        for (let i = 0; i < FFT; i += n) for (let j = 0; j < d; j++) {
          const c = cos[j * saut], s = sin[j * saut], a = i + j, b = a + d;
          const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
          re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
        }
      }
      for (let k = 0; k <= FFT / 2; k++) mod[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      for (let b = 0; b < BANDES; b++) {
        const f = F[b]; let s = 0;
        for (let k = 0; k < f.poids.length; k++) s += mod[f.debut + k] * f.poids[k];
        sortie[t * BANDES + b] = Math.log(s + 0.001);
      }
    }
    return sortie;
  };
}

// ---------- poids ----------
// Par couche : échelle float32 par sortie, biais float32 par sortie, puis poids int8 [sortie][entrée] ; rendus en float32 [entrée][sortie].
function lireur(buf, reserver) {
  let o = 0;
  const reels = (n) => { const r = new Float32Array(n); for (let i = 0; i < n; i++) r[i] = buf.readFloatLE(o + 4 * i); o += 4 * n; return r; };
  return {
    couche(sorties, entrees) {
      const e = reels(sorties), biais = reserver(sorties), poids = reserver(sorties * entrees);
      biais.set(reels(sorties));
      for (let s = 0; s < sorties; s++) for (let i = 0; i < entrees; i++) poids[i * sorties + s] = buf.readInt8(o + s * entrees + i) * e[s];
      o += sorties * entrees;
      return { poids, biais };
    },
    fini: () => o === buf.length,
  };
}

// ---------- couches (images [ligne][colonne][canal], bord complété par des zéros : 1 de chaque côté au pas 1, à droite et en bas au pas 2) ----------
function parCanal(e, h, l, c, pas, P, s) { // convolution 3x3 par canal, puis max(0, .)
  const w = P.poids, d = pas === 1 ? 1 : 0, H = h / pas, L = l / pas;
  let o = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < L; x++, o += c) {
    for (let k = 0; k < c; k++) s[o + k] = P.biais[k];
    for (let j = 0; j < 3; j++) {
      const yy = y * pas + j - d;
      if (yy < 0 || yy >= h) continue;
      for (let i = 0; i < 3; i++) {
        const xx = x * pas + i - d;
        if (xx < 0 || xx >= l) continue;
        const a = (yy * l + xx) * c, b = (j * 3 + i) * c;
        for (let k = 0; k < c; k++) s[o + k] += e[a + k] * w[b + k];
      }
    }
    for (let k = 0; k < c; k++) if (s[o + k] < 0) s[o + k] = 0;
  }
}
function parPoint(e, n, c, P, C, s) { // convolution 1x1 (n points, c -> C canaux), puis max(0, .) ; les entrées nulles (nombreuses) sont sautées, les autres prises par 4
  const w = P.poids, I = new Int32Array(c + 4);
  for (let p = 0; p < n; p++) {
    const a = p * c, o = p * C;
    for (let k = 0; k < C; k++) s[o + k] = P.biais[k];
    let m = 0;
    for (let i = 0; i < c; i++) if (e[a + i] !== 0) I[m++] = i;
    let q = 0;
    for (; q + 4 <= m; q += 4) {
      const i0 = I[q], i1 = I[q + 1], i2 = I[q + 2], i3 = I[q + 3];
      const x0 = e[a + i0], x1 = e[a + i1], x2 = e[a + i2], x3 = e[a + i3], w0 = i0 * C, w1 = i1 * C, w2 = i2 * C, w3 = i3 * C;
      for (let k = 0; k < C; k++) s[o + k] += x0 * w[w0 + k] + x1 * w[w1 + k] + x2 * w[w2 + k] + x3 * w[w3 + k];
    }
    for (; q < m; q++) { const x = e[a + I[q]], w0 = I[q] * C; for (let k = 0; k < C; k++) s[o + k] += x * w[w0 + k]; }
    for (let k = 0; k < C; k++) if (s[o + k] < 0) s[o + k] = 0;
  }
}
function premiere(e, P, s) { // 3x3, pas de 2, 1 -> 32 canaux
  const w = P.poids;
  let o = 0;
  for (let y = 0; y < TRAMES; y += 2) for (let x = 0; x < BANDES; x += 2, o += 32) {
    for (let k = 0; k < 32; k++) s[o + k] = P.biais[k];
    for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) {
      if (y + j >= TRAMES || x + i >= BANDES) continue;
      const v = e[(y + j) * BANDES + x + i], b = (j * 3 + i) * 32;
      for (let k = 0; k < 32; k++) s[o + k] += v * w[b + k];
    }
    for (let k = 0; k < 32; k++) if (s[o + k] < 0) s[o + k] = 0;
  }
}

// simd : false force le calcul en JavaScript (essais).
export function creerModele(poids, { simd = true } = {}) {
  let place = 16, memoire = null;
  try { memoire = new WebAssembly.Memory({ initial: 256 }); } catch (e) { /* mémoire ordinaire */ } // 16 Mo : poids et images
  const tampon = memoire ? memoire.buffer : new ArrayBuffer(256 * 65536);
  const reserver = (n) => { const r = new Float32Array(tampon, place, n); place += (n * 4 + 15) & ~15; return r; };
  const point = simd && memoire ? noyau(memoire) : null;
  const lire = lireur(poids, reserver), spectre = creerSpectre();
  const P0 = lire.couche(32, 9), couches = [];
  let c = 32;
  for (const [C, pas] of COUCHES) { couches.push({ c, C, pas, canal: lire.couche(c, 9), point: lire.couche(C, c) }); c = C; }
  const fin = lire.couche(CLASSES.length, c);
  if (!lire.fini()) throw new Error('pleurs-modele.bin : taille inattendue');
  const A = reserver(48 * 32 * 64), B = reserver(48 * 32 * 64), I = reserver(1028);
  const ad = (x) => x.byteOffset;
  return {
    simd: !!point,
    analyser(son) {
      let h = TRAMES / 2, l = BANDES / 2;
      premiere(spectre(son), P0, A);
      for (const k of couches) {
        parCanal(A, h, l, k.c, k.pas, k.canal, B);
        h /= k.pas; l /= k.pas;
        if (point) point(ad(B), h * l, k.c, k.C, ad(k.point.poids), ad(k.point.biais), ad(A), ad(I));
        else parPoint(B, h * l, k.c, k.point, k.C, A);
      }
      const n = h * l, r = Float32Array.from(fin.biais);
      for (let i = 0; i < c; i++) {
        let m = 0;
        for (let p = 0; p < n; p++) m += A[p * c + i];
        m /= n;
        for (let s = 0; s < r.length; s++) r[s] += m * fin.poids[i * r.length + s];
      }
      return r.map((x) => 1 / (1 + Math.exp(-x)));
    },
  };
}
// FIN
