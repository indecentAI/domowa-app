// @zone automatisations | Routes des automatisations (règle « Automatisations » de .claude/rules/automatisations.md) : GET /api/automatisations (règles, état, bandeaux),
// /api/automatisations/historique ; POST /api/automatisations (créer, Admin), /api/automatisations/general {actif} (Admin), /api/automatisations/:id/modifier|supprimer|actif (Admin),
// /api/automatisations/:id/lancer|tester (Usage), /api/automatisations/bandeaux/fermer {id} (Usage). Moteur démarré au chargement (automatisations-moteur.mjs), première évaluation
// 5 s après : elle fixe la référence sans rien déclencher.
import { HttpError } from '../core/http.mjs';
import { moteur } from './automatisations-moteur.mjs';
import { ID_REGLE, formeTexte, lisible, ecrivable, MESURES_METEO, CIELS, PREVISIONS, DOMOWA } from './automatisations-regles.mjs';
import { equipements, lister, scenesHub } from '../core/appareils.mjs';
import { estOnOff } from '../core/modele.mjs';
import { declarerAlertes } from '../core/alertes.mjs';
import { avecPieces } from './equipements.mjs';
import { lireMasques, masquerTous } from './capacites-masquees.mjs';

// Catalogue de l'éditeur (étape auto-ecran) : ce qui peut servir de condition ou d'action, lu au moment de l'ouverture ; jamais de capacité secrète ni privée, ni de
// commande réservée ; panne d'une source : ses appareils absents (l'éditeur garde les lignes déjà enregistrées, nommées par leur identifiant).
const aplatir = (l) => (Array.isArray(l) ? l : []).flatMap((k) => [k, ...aplatir(k && k.absorbees)]);
// Étape auto-clair-sombre : une mesure qui porte un état en texte est proposée en choix (Clair / Sombre, options déclarées) ou en texte (formeTexte)
const champ = (k) => { const f = formeTexte(k); return decrire(f ? { ...k, ...f } : k); };
const decrire = (k) => ({ element: String(k.element), cap: k.cap, libelle: String(k.libelle || k.cap).slice(0, 60), type: k.type, ...(k.unite ? { unite: k.unite } : {}), ...(k.role ? { role: k.role } : {}),
  ...(Array.isArray(k.options) ? { options: k.options.slice(0, 40).map((o) => ({ code: String(o.code), libelle: String(o.libelle || o.code).slice(0, 40) })) } : {}),
  ...(typeof k.min === 'number' ? { min: k.min } : {}), ...(typeof k.max === 'number' ? { max: k.max } : {}), ...(typeof k.pas === 'number' ? { pas: k.pas } : {}),
  ...(['nombre', 'booleen', 'choix', 'texte'].includes(typeof k.valeur === 'object' ? '' : k.type) && k.valeur !== undefined && k.valeur !== null && typeof k.valeur !== 'object' ? { valeur: k.valeur } : {}) });
export async function catalogue() {
  const [eq, dev, sh, sc, an, me] = await Promise.allSettled([equipements(false), lister(), scenesHub(), import('./scenarios.mjs'), import('./animations-donnees.mjs'), import('./meteo.mjs')]);
  const liste = eq.status === 'fulfilled' ? avecPieces(masquerTous(eq.value.equipements, lireMasques().masques)) : [];
  const appareils = liste.filter((e) => !e.systeme || e.famille === 'hub').map((e) => {
    const caps = aplatir(e.capacites);
    const conditions = caps.filter((k) => lisible(k) && !k.prive).map(champ);
    const commandes = caps.filter((k) => ecrivable(k) && ['booleen', 'nombre', 'choix'].includes(k.type)).map(champ);
    return { id: e.id, nom: String(e.nom || e.id).slice(0, 60), piece: e.piece ? String(e.piece.name || '') : '', conditions, commandes };
  }).filter((a) => a.conditions.length || a.commandes.length).sort((a, b) => a.piece.localeCompare(b.piece, 'fr') || a.nom.localeCompare(b.nom, 'fr'));
  const d = dev.status === 'fulfilled' ? dev.value.filter(estOnOff) : [];
  const pieces = new Map();
  for (const x of d) if (x.room && x.room.id) pieces.set(x.room.id, String(x.room.name || x.room.id));
  let scenes = [];
  try { scenes = sc.status === 'fulfilled' ? (await sc.value.listeScenes()).map((s) => ({ id: s.id, nom: String(s.name || s.id) })) : []; } catch (e) { scenes = []; }
  let animations = [];
  try { animations = an.status === 'fulfilled' ? an.value.lireAnimations().liste.map((a) => ({ id: a.id, nom: String(a.nom || a.id) })) : []; } catch (e) { animations = []; }
  let transports = [];
  try { transports = (await import('./transports.mjs')).suivisPourConditions(); } catch (e) { transports = []; }
  let lieux = [];
  try { lieux = me.status === 'fulfilled' ? (await me.value.meteo()).lieux : []; } catch (e) { lieux = []; }
  return {
    appareils,
    lumieres: d.map((x) => ({ id: x.id, nom: String(x.name || x.id), piece: x.room ? String(x.room.name || '') : '' })),
    pieces: [...pieces].map(([id, nom]) => ({ id, nom })).sort((a, b) => a.nom.localeCompare(b.nom, 'fr')),
    scenes, scenes_hub: sh.status === 'fulfilled' ? sh.value.scenes.map((s) => ({ id: s.id, nom: s.nom })) : [], animations, lieux, transports,
    regles: moteur().public().regles.map((r) => ({ id: r.id, nom: r.nom })),
    meteo: { mesures: MESURES_METEO, ciels: CIELS, previsions: PREVISIONS }, domowa: DOMOWA,
  };
}


// Corps d'une règle au pire cas : 10 conditions, 20 + 20 actions de 30 lampes (essai unitaire : banc/unitaires/automatisations.test.mjs)
export const CORPS_REGLE = 131072;
const LONG = { corps: CORPS_REGLE, droit: 'admin' };
const idDe = (c) => { const id = c.m[1]; if (!ID_REGLE.test(id)) throw new HttpError(400, 'Automatisation invalide.'); return id; };

moteur().demarrer();
// Action « Notification » (étape notif-auto) : rendue à l'application Android par GET /api/notifications ; lecture de la mémoire du moteur
declarerAlertes('automatisations', { pas: 1000, lire: async () => ({ alertes: moteur().notifications() }) });

export const routes = [
  ['GET', '/api/automatisations', async () => moteur().public()],
  ['GET', '/api/automatisations/sources', async () => catalogue()],
  ['GET', '/api/automatisations/historique', async () => ({ historique: moteur().historique() })],
  ['POST', '/api/automatisations', async (c) => {
    const b = await c.corps();
    const r = moteur().creer(b && b.automatisation);
    c.envoyer(201, { automatisation: r, ...moteur().public() });
  }, LONG],
  ['POST', '/api/automatisations/general', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Valeur attendue : ON ou OFF.');
    moteur().general(b.actif);
    return moteur().public();
  }, { droit: 'admin' }],
  ['POST', '/api/automatisations/bandeaux/fermer', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.id !== 'string' || b.id.length > 40) throw new HttpError(400, 'Bandeau invalide.');
    return { bandeaux: moteur().fermerBandeau(b.id) };
  }, { droit: 'usage' }],
  ['POST', /^\/api\/automatisations\/([a-z0-9]{1,20})\/modifier$/, async (c) => {
    const id = idDe(c), b = await c.corps();
    const r = moteur().modifier(id, b && b.automatisation);
    return { automatisation: r, ...moteur().public() };
  }, LONG],
  ['POST', /^\/api\/automatisations\/([a-z0-9]{1,20})\/supprimer$/, async (c) => { moteur().supprimer(idDe(c)); return moteur().public(); }, { droit: 'admin' }],
  ['POST', /^\/api\/automatisations\/([a-z0-9]{1,20})\/actif$/, async (c) => {
    const id = idDe(c), b = await c.corps();
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Valeur attendue : ON ou OFF.');
    moteur().activer(id, b.actif);
    return moteur().public();
  }, { droit: 'admin' }],
  ['POST', /^\/api\/automatisations\/([a-z0-9]{1,20})\/lancer$/, async (c) => ({ ...(await moteur().lancer(idDe(c))), ...moteur().public() }), { droit: 'usage' }],
  ['POST', /^\/api\/automatisations\/([a-z0-9]{1,20})\/tester$/, async (c) => moteur().tester(idDe(c)), { droit: 'usage' }],
];
// FIN
