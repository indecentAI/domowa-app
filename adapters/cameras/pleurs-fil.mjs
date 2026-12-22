// @zone cameras | Fil de calcul de la surveillance bébé (worker_threads : le serveur reste réactif pendant une analyse) : reçoit {n, son: Float32Array de FENETRE échantillons}, rend {n, score (pleur, de 0 à 1), ms} ou {n, erreur}. Modèle : pleurs-modele.mjs. Lancé par creerAnalyseur (surveillance.mjs), arrêté quand plus aucune caméra n'est surveillée.
import fs from 'node:fs';
import { parentPort } from 'node:worker_threads';
import { creerModele } from './pleurs-modele.mjs';

const modele = creerModele(fs.readFileSync(new URL('./pleurs-modele.bin', import.meta.url)));
parentPort.postMessage({ pret: true, simd: modele.simd });
parentPort.on('message', ({ n, son }) => {
  const t = performance.now();
  try { const s = modele.analyser(son); parentPort.postMessage({ n, score: Math.max(s[0], s[1]), ms: performance.now() - t }); } // CLASSES : pleurs, bebe
  catch (e) { parentPort.postMessage({ n, erreur: true }); }
});
// FIN
