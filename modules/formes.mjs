// @zone plan | Modeles 3D choisis pour les appareils (vue d'une piece en volume) : formes-3d.json {v: 1, appareils: {id: "type.modele"}} : GET /api/formes (Usage), POST /api/formes {id, forme | null} (Admin) ; catalogue des modeles : public/formes-modeles.js ; expose FORME_RE, FORMES_MAX, analyserFormes.
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { ID_RE } from '../core/modele.mjs';
import { EQ_RE } from './plan.mjs';

// Etape formes-3d (demande du 29/12) : par appareil et non par piece : le modele suit l'appareil range ailleurs. Cle : comme layout.json (ID_RE ou EQ_RE). Seule la forme de « type.modele » est
// verifiee : un modele d'une version suivante est garde (le client montre alors celui d'office). Fichier a part, ignore par une version precedente ; absent = modeles d'office ;
// illisible : jamais reecrit, POST refuse (409).
const FICHIER = 'formes-3d.json';
export const FORME_RE = /^[a-z]{2,20}\.[a-z]{2,20}$/;
export const FORMES_MAX = 2000;
const ILLISIBLE = 'Modèles 3D illisibles sur le serveur (formes-3d.json) : rien n\'a été enregistré.';
const idOk = (k) => typeof k === 'string' && (ID_RE.test(k) || EQ_RE.test(k)) && k !== '__proto__';
const objet = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
/** Contenu lu -> {id: "type.modele"} (entrees invalides ignorees), null si ce n'est pas ce format. */
export function analyserFormes(v) {
  if (!objet(v) || v.v !== 1 || !objet(v.appareils)) return null;
  return Object.fromEntries(Object.entries(v.appareils).filter(([k, f]) => idOk(k) && typeof f === 'string' && FORME_RE.test(f)).slice(0, FORMES_MAX));
}
function lire() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { appareils: {}, brut: {}, lisible: true };
  const a = r.etat === 'ok' ? analyserFormes(r.valeur) : null;
  if (r.etat === 'ok' && !a) signalerIllisible(FICHIER);
  return a ? { appareils: a, brut: r.valeur.appareils, lisible: true } : // brut : entrées inconnues de cette version, gardées à l'écriture
    { appareils: {}, lisible: false };
}

export const routes = [
  ['GET', '/api/formes', async () => { const f = lire(); return f.lisible ? { appareils: f.appareils } : { appareils: {}, lisible: false, motif: ILLISIBLE }; }],
  // {id, forme: "type.modele" | null (modele d'office)}
  ['POST', '/api/formes', async (c) => {
    const { id, forme } = await c.corps();
    if (!idOk(id)) throw new HttpError(400, 'Appareil invalide.');
    if (forme !== null && (typeof forme !== 'string' || !FORME_RE.test(forme))) throw new HttpError(400, 'Modèle invalide.');
    const f = lire();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    if (forme && !Object.hasOwn(f.appareils, id) && Object.keys(f.appareils).length >= FORMES_MAX) throw new HttpError(400, 'Trop de modèles choisis.');
    if ((f.appareils[id] || null) !== forme) {
      for (const t of [f.appareils, f.brut]) { if (forme) t[id] = forme; else delete t[id]; }
      ecrireJson(FICHIER, { v: 1, appareils: f.brut });
    }
    return { appareils: f.appareils };
  }, { droit: 'admin' }],
];
// FIN
