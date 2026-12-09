// @zone scenarios | Scenes du hub (V2.1 etape scenes-hub ; cartes §17, contrat « Scènes du hub » de .claude/rules/hubs.md) : GET /api/scenes-hub -> {scenes: [{id, adapter, nom,
// annulable (s), lance_le, fondu?, renommable?}], pannes, time} ; POST /api/scenes-hub/lancer {id, transition? (V2.4 etape scenes-ha)}, POST /api/scenes-hub/annuler {id} -> {ok, time}. Vue Scenarios : tuiles marquees « hub » (public/scenes.js).
// V2.5 etape scenes-ha-nom : POST /api/scenes-hub/renommer {id, nom} (Admin ; scenes renommable). Rien d'autre ne se modifie (application du hub). Le coeur (core/appareils.mjs) ne connait aucune marque.
import { HttpError } from '../core/http.mjs';
import { scenesHub, actionScene } from '../core/appareils.mjs';
import { transitionDe } from './scenarios.mjs';

const action = (nom) => async (c) => {
  const b = await c.corps();
  if (!b || typeof b.id !== 'string' || b.id.length > 220) throw new HttpError(400, 'Scène invalide.');
  await actionScene(b.id, nom, nom === 'lancer' ? { transition: transitionDe(b.transition) } : {}); // V2.4 etape scenes-ha : fondu (0-600 s) d'une scene qui le declare
  return { ok: true, time: new Date().toISOString() };
};
export const routes = [
  ['GET', '/api/scenes-hub', async () => ({ ...(await scenesHub()), time: new Date().toISOString() })],
  ['POST', '/api/scenes-hub/lancer', action('lancer'), { droit: 'usage' }],
  ['POST', '/api/scenes-hub/annuler', action('annuler'), { droit: 'usage' }],
  // V2.5 etape scenes-ha-nom : {id, nom (texte 1-60, ou null = nom d'origine)} ; nom gere par le hub (Home Assistant : registre), reglage : Admin
  ['POST', '/api/scenes-hub/renommer', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.id !== 'string' || b.id.length > 220 || !(b.nom === null || typeof b.nom === 'string')) throw new HttpError(400, 'Scène invalide.');
    await actionScene(b.id, 'renommer', { nom: b.nom });
    return { ok: true, time: new Date().toISOString() };
  }, { droit: 'admin' }],
];
// FIN
