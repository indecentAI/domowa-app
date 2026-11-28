// @zone lumieres | Couleurs personnalisees (colors.json [{id, hue 0-359, sat 0-100}], 7 max) : GET et POST /api/colors, POST /api/colors/:id/delete.
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson, nouvelId } from '../core/outils.mjs';

// V2.3 etape donnees-durables : colors.json illisible (vide, JSON invalide, autre chose qu'une liste) = aucune couleur affichee (lisible false, motif),
// jamais reecrit, ajout et suppression refuses (409 ILLISIBLE) ; absent = aucune couleur ; entrees invalides ignorees (comme avant).
const ILLISIBLE = 'Couleurs personnalisées illisibles sur le serveur (colors.json) : rien n\'a été enregistré.';
function lireFichier() {
  const r = lireStrict('colors.json');
  if (r.etat === 'absent') return { liste: [], lisible: true };
  if (r.etat === 'ok' && Array.isArray(r.valeur)) return { liste: r.valeur.filter((c) => c && typeof c.id === 'string' && Number.isInteger(c.hue) && Number.isInteger(c.sat)).slice(0, 7), lisible: true };
  if (r.etat === 'ok') signalerIllisible('colors.json');
  return { liste: [], lisible: false };
}
function lire() { const f = lireFichier(); if (!f.lisible) throw new HttpError(409, ILLISIBLE); return f.liste; } // liste a modifier

export const routes = [
  ['GET', '/api/colors', async () => { const f = lireFichier(); return f.lisible ? { colors: f.liste } : { colors: [], lisible: false, motif: ILLISIBLE }; }],
  ['POST', '/api/colors', async (c) => {
    const body = await c.corps();
    if (!Number.isInteger(body.hue) || body.hue < 0 || body.hue > 359 || !Number.isInteger(body.sat) || body.sat < 0 || body.sat > 100) {
      throw new HttpError(400, 'Couleur invalide.');
    }
    const list = lire();
    if (list.length >= 7) throw new HttpError(400, 'Maximum 7 couleurs personnalisées.');
    if (list.some((x) => x.hue === body.hue && x.sat === body.sat)) throw new HttpError(400, 'Cette couleur est déjà enregistrée.');
    list.push({ id: nouvelId(), hue: body.hue, sat: body.sat });
    ecrireJson('colors.json', list);
    return { colors: list };
  }, { droit: 'usage' }],
  ['POST', /^\/api\/colors\/([a-z0-9]{1,20})\/delete$/, async (c) => {
    const list = lire();
    const idx = list.findIndex((x) => x.id === c.m[1]);
    if (idx < 0) throw new HttpError(404, 'Couleur inconnue.');
    list.splice(idx, 1);
    ecrireJson('colors.json', list);
    return { colors: list };
  }, { droit: 'admin' }],
];
// FIN
