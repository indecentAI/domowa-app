// @zone scenarios | Scenes du hub (V2.1 etape scenes-hub ; cartes §17, contrat « Scènes du hub » de .claude/rules/hubs.md) : GET /api/scenes-hub -> {scenes: [{id, adapter, nom,
// annulable (s), lance_le, fondu?, renommable?}], pannes, time} ; POST /api/scenes-hub/lancer {id, transition? (V2.4 etape scenes-ha)}, POST /api/scenes-hub/annuler {id} -> {ok, time}. Vue Scenarios : tuiles marquees « hub » (public/scenes.js).
// V2.5 etape scenes-ha-nom : POST /api/scenes-hub/renommer {id, nom} (Admin ; scenes renommable). Rien d'autre ne se modifie sur le hub (application du hub). Le coeur (core/appareils.mjs) ne connait aucune marque.
// V2.5 etape scenes-hub-fav : icone et favori d'une scene du hub, gardes par Domowa (donnees/scenes-hub.json ; le hub n'en sait rien) : icon?, fav? de GET /api/scenes-hub,
// POST /api/scenes-hub/icone {id, icon | null}, POST /api/scenes-hub/favori {id, fav} (Usage, comme ceux des scenes de Domowa).
// V2.6 etape scenes-dans-hub : POST /api/scenes-hub/creer {name, ids, equipements, seul?, valeurs?} (Admin : ecrit dans le hub) = nouvelle scene enregistree dans le hub, pas dans Domowa ;
// POST /api/scenes-hub/execution {actif} (Admin) : false = aucune scene du hub lancee depuis Domowa (tuiles, favoris, automatisations : 409) ; GET : execution, creation (adaptateurs).
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson } from '../core/outils.mjs';
import { scenesHub, actionScene, creationScenes, creerSceneHub } from '../core/appareils.mjs';
import { transitionDe, SCENE_ICONS, CORPS_CHOIX, demandeScene, nouveauContenu } from './scenarios.mjs';

// donnees/scenes-hub.json {v: 1, execution? (false seulement ; absent = scenes du hub executees), scenes: {id de scene du hub: {icon?, fav?, le}}} : absent = rien ; illisible : lecture vide, jamais reecrit, ecritures 409 ;
// 200 entrees au plus (les plus anciennes retirees) ; une scene disparue du hub garde son entree (elle peut revenir) ; sans secret ; dans sauvegarde.sh ; ignore par une version precedente.
const FICHIER = 'scenes-hub.json', MAX_ENTREES = 200;
const ILLISIBLE = 'Réglages des scènes du hub illisibles sur le serveur (scenes-hub.json) : rien n\'a été enregistré.';
function lirePrefs() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { scenes: {}, execution: true, lisible: true };
  const v = r.valeur;
  if (r.etat === 'ok' && v && typeof v === 'object' && v.scenes && typeof v.scenes === 'object' && !Array.isArray(v.scenes)) return { scenes: v.scenes, execution: v.execution !== false, lisible: true };
  if (r.etat === 'ok') signalerIllisible(FICHIER);
  return { scenes: {}, execution: true, lisible: false };
}
// Entree propre (icone connue, fav true) ou null
function propre(e) {
  if (!e || typeof e !== 'object') return null;
  const o = {};
  if (typeof e.icon === 'string' && SCENE_ICONS.includes(e.icon)) o.icon = e.icon;
  if (e.fav === true) o.fav = true;
  return o.icon || o.fav ? o : null;
}
export function avecPrefs(scenes, prefs) {
  return scenes.map((s) => { const p = propre(Object.prototype.hasOwnProperty.call(prefs, s.id) ? prefs[s.id] : null); return p ? { ...s, ...p } : s; });
}
// Change l'entree d'une scene (changer(entree) -> entree), retire une entree vide, garde les 200 plus recentes
export function ecrirePref(id, changer, maintenant = new Date().toISOString()) {
  const f = lirePrefs();
  if (!f.lisible) throw new HttpError(409, ILLISIBLE);
  const scenes = {};
  for (const [k, e] of Object.entries(f.scenes)) { const p = propre(e); if (p && k !== id) scenes[k] = { ...p, le: typeof e.le === 'string' ? e.le : '' }; }
  const n = propre(changer({ ...(propre(f.scenes[id]) || {}) }));
  if (n) scenes[id] = { ...n, le: maintenant };
  const cles = Object.keys(scenes).sort((a, b) => (scenes[b].le > scenes[a].le ? 1 : scenes[b].le < scenes[a].le ? -1 : 0)).slice(0, MAX_ENTREES);
  const garde = {};
  for (const k of cles) garde[k] = scenes[k];
  enregistrer(f.execution, garde);
}
const enregistrer = (execution, scenes) => ecrireJson(FICHIER, { v: 1, ...(execution ? {} : { execution: false }), scenes }, 1);
export const SANS_EXECUTION = 'Scènes du hub désactivées dans Domowa (onglet Scènes).';
// Lancer une scene du hub, seul chemin (tuile, favori, automatisation) : refuse quand l'execution est coupee
export async function lancerSceneHub(id, options) {
  if (!lirePrefs().execution) throw new HttpError(409, SANS_EXECUTION);
  await actionScene(id, 'lancer', options);
}
// Scene presente dans la liste du hub (sinon 404 : rien de note pour une scene inconnue)
async function verifierScene(b) {
  if (!b || typeof b.id !== 'string' || b.id.length > 220) throw new HttpError(400, 'Scène invalide.');
  const { scenes } = await scenesHub();
  if (!scenes.some((s) => s.id === b.id)) throw new HttpError(404, 'Scène inconnue.');
  return b.id;
}
const liste = async () => { const [r, creation] = await Promise.all([scenesHub(), creationScenes()]), f = lirePrefs(); return { ...r, scenes: avecPrefs(r.scenes, f.scenes), execution: f.execution, creation, ...(f.lisible ? {} : { lisible: false, motif: ILLISIBLE }) }; };

const action = (nom) => async (c) => {
  const b = await c.corps();
  if (!b || typeof b.id !== 'string' || b.id.length > 220) throw new HttpError(400, 'Scène invalide.');
  if (nom === 'lancer') await lancerSceneHub(b.id, { transition: transitionDe(b.transition) }); else await actionScene(b.id, nom, {}); // V2.4 etape scenes-ha : fondu (0-600 s) d'une scene qui le declare
  return { ok: true, time: new Date().toISOString() };
};
export const routes = [
  ['GET', '/api/scenes-hub', async () => ({ ...(await liste()), time: new Date().toISOString() })],
  ['POST', '/api/scenes-hub/lancer', action('lancer'), { droit: 'usage' }],
  ['POST', '/api/scenes-hub/annuler', action('annuler'), { droit: 'usage' }],
  // V2.5 etape scenes-ha-nom : {id, nom (texte 1-60, ou null = nom d'origine)} ; nom gere par le hub (Home Assistant : registre), reglage : Admin
  ['POST', '/api/scenes-hub/renommer', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.id !== 'string' || b.id.length > 220 || !(b.nom === null || typeof b.nom === 'string')) throw new HttpError(400, 'Scène invalide.');
    await actionScene(b.id, 'renommer', { nom: b.nom });
    return { ok: true, time: new Date().toISOString() };
  }, { droit: 'admin' }],
  // V2.5 etape scenes-hub-fav : icone (une de SCENE_ICONS, null retire) et favori d'une scene du hub, notes par Domowa -> liste a jour (comme GET)
  ['POST', '/api/scenes-hub/icone', async (c) => {
    const b = await c.corps(), id = await verifierScene(b);
    if (!(b.icon === null || (typeof b.icon === 'string' && SCENE_ICONS.includes(b.icon)))) throw new HttpError(400, 'Icône inconnue.');
    ecrirePref(id, (e) => { if (b.icon) e.icon = b.icon; else delete e.icon; return e; });
    return { ...(await liste()), time: new Date().toISOString() };
  }, { droit: 'usage' }],
  ['POST', '/api/scenes-hub/favori', async (c) => {
    const b = await c.corps(), id = await verifierScene(b);
    if (typeof b.fav !== 'boolean') throw new HttpError(400, 'Valeur "fav" booléenne requise.');
    ecrirePref(id, (e) => { if (b.fav) e.fav = true; else delete e.fav; return e; });
    return { ...(await liste()), time: new Date().toISOString() };
  }, { droit: 'usage' }],
  // V2.6 etape scenes-dans-hub -> liste a jour, avec cree {id | null (enregistree mais pas encore visible), nom} et ignores [{nom, libelle}] (reglages que le hub ne sait pas garder)
  ['POST', '/api/scenes-hub/creer', async (c) => {
    const b = await c.corps(), { name, choix, seuls } = demandeScene(b);
    const r = await creerSceneHub({ nom: name, ...(await nouveauContenu(choix, seuls, b.valeurs)) });
    return { ...(await liste()), cree: { id: r.id, nom: name }, ignores: r.ignores, time: new Date().toISOString() };
  }, { droit: 'admin', corps: CORPS_CHOIX }],
  ['POST', '/api/scenes-hub/execution', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Valeur "actif" booléenne requise.');
    const f = lirePrefs();
    if (!f.lisible) throw new HttpError(409, ILLISIBLE);
    enregistrer(b.actif, f.scenes);
    return { ...(await liste()), time: new Date().toISOString() };
  }, { droit: 'admin' }],
];
// FIN
