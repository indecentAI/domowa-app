// @zone scenarios | Scenarios (scenarios.json, 30 max) : GET et POST /api/scenarios (capture l'etat des lumieres et des equipements choisis), POST /api/scenarios/:id/apply|rename|delete|icon|fav|transition. SCENE_ICONS = ICONS de public/scenes.js (aussi icones des animations).
// V2.4 etape scenes-modele (regle « Scènes » de .claude/rules/scenes.md) : champs facultatifs equipements [{id, element, cap, valeur, nom, libelle}] (capturerScene, jouerScene de
// core/appareils.mjs) et transition (s, entier 1-600 ; fondu des lampes) ; lights toujours present (liste, vide permise) : une version precedente lit la scene (lumieres seules) et garde ces champs.
// V1.5 : un scenario n'a pas d'animation (l'animation porte tout : lampes, etats, favori) ; un champ animation laisse par une version de travail est ignore.
import { HttpError } from '../core/http.mjs';
import { lireStrict, signalerIllisible, ecrireJson, nouvelId } from '../core/outils.mjs';
import { lister, capturerScene, jouerScene, MAX_LIGNES_SCENE, equipements, estMasque, texteScene } from '../core/appareils.mjs';
import { pourScene, phaseScene, valider, definition, bornes } from '../core/capacites.mjs';
import { avecPieces } from './equipements.mjs';
import { lireMasques, masquerTous, estMasquee, parElement } from './capacites-masquees.mjs';
import { pourClient, reglage, KELVIN_MIN, KELVIN_MAX, ID_RE } from '../core/modele.mjs';
import { executer, repondre } from './lots.mjs';

export const SCENE_ICONS = ['sun', 'moon', 'meal', 'tv', 'film', 'book', 'music', 'heart', 'sparkles', 'bed', 'laptop', 'flame', 'home', 'door', 'bulb', 'leaf', 'coffee', 'wine', 'gift', 'gamepad', 'sofa', 'bath', 'sunrise', 'sunset', 'phone', 'power', 'lock', 'bell', 'clock', 'palette', 'cloud', 'zap', 'users', 'dumbbell', 'tree', 'wind', 'camera', 'chef', 'plug'];

// V2.3 etape donnees-durables : scenarios.json illisible (vide, JSON invalide, autre chose qu'une liste) = liste vide affichee (lisible false, motif),
// jamais reecrit, toute ecriture refusee (409 ILLISIBLE) ; absent = aucun scenario. Appliquer un scenario n'ecrit rien.
const ILLISIBLE = 'Scènes illisibles sur le serveur (scenarios.json) : rien n\'a été enregistré.';
function lireFichier() {
  const r = lireStrict('scenarios.json');
  if (r.etat === 'absent') return { liste: [], lisible: true };
  if (r.etat === 'ok' && Array.isArray(r.valeur)) return { liste: r.valeur, lisible: true };
  if (r.etat === 'ok') signalerIllisible('scenarios.json');
  return { liste: [], lisible: false };
}
const lire = () => lireFichier().liste;
// Liste a modifier : refus 409 si le fichier est illisible
function modifiables() { const f = lireFichier(); if (!f.lisible) throw new HttpError(409, ILLISIBLE); return f.liste; }
const ecrire = (list) => ecrireJson('scenarios.json', list, 1);

function cleanName(v) {
  if (typeof v !== 'string') throw new HttpError(400, 'Nom requis.');
  const n = v.trim();
  if (n.length < 1 || n.length > 40) throw new HttpError(400, 'Le nom doit faire 1 à 40 caractères.');
  return n;
}
// Fondu d'une scene : absent ou 0 = aucun ; entier de 1 a 600 s (champ transition de Home Assistant, transitionTime de DIRIGERA)
const TRANSITION_MAX = 600;
export function transitionDe(v) {
  if (v === undefined || v === null || v === 0) return 0;
  if (!Number.isInteger(v) || v < 0 || v > TRANSITION_MAX) throw new HttpError(400, 'Fondu invalide (0 à ' + TRANSITION_MAX + ' s).');
  return v;
}
const ID_EQUIP = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
// Choix d'une nouvelle scene : ids (lampes et prises, 30 au plus) et equipements (identifiants d'equipements, 30 au plus), au moins un en tout
export function verifierChoix(ids, equipements) {
  const liste = (l, re) => l === undefined || (Array.isArray(l) && l.length <= 30 && l.every((i) => typeof i === 'string' && re.test(i)));
  if (!liste(ids, ID_RE)) throw new HttpError(400, 'Liste de lumières invalide.');
  if (!liste(equipements, ID_EQUIP)) throw new HttpError(400, 'Liste d\'appareils invalide.');
  if (!(ids || []).length && !(equipements || []).length) throw new HttpError(400, 'Choisissez au moins un appareil.');
  return { ids: [...new Set(ids || [])], equipements: [...new Set(equipements || [])] };
}
// Reglage d'une lampe sans ses capacites masquees (luminosite ; couleur et temperature_couleur : mode retire)
export function sansMasquees(o, caps) {
  if (!caps.length) return o;
  const r = { ...o };
  if (caps.includes('luminosite')) delete r.level;
  if ((r.mode === 'color' && caps.includes('couleur')) || (r.mode === 'temperature' && caps.includes('temperature_couleur'))) { delete r.mode; delete r.hue; delete r.sat; delete r.kelvin; }
  return r;
}
function capture(n, seul) {
  const o = { id: n.id, name: n.name, on: n.isOn === true };
  if (seul) return { ...o, seul: true }; // V2.4 etape scenes-editeur : ON/OFF seul (comme l'etat seul d'une entite de Home Assistant)
  if (n.level !== null) o.level = Math.max(1, Math.min(100, Math.round(n.level)));
  if (n.colorMode === 'color' && n.hue !== null && n.sat !== null) {
    o.mode = 'color';
    o.hue = Math.min(359, Math.round(n.hue));
    o.sat = Math.min(1, Math.round(n.sat * 100) / 100);
  } else if (n.colorMode === 'temperature' && n.temp !== null) {
    o.mode = 'temperature';
    o.kelvin = Math.max(KELVIN_MIN, Math.min(KELVIN_MAX, Math.round(n.temp)));
  }
  return o;
}
// ON/OFF seul d'un equipement : lignes de commande (1xx) ; sans commande, le mode (un mode qui a « off » tient le ON/OFF) ; lignes marquees seul
export function seulement(lignes) {
  const c = lignes.filter((l) => phaseScene(l.cap) === 0), r = c.length ? c : lignes.filter((l) => l.cap === 'mode');
  return r.map((l) => ({ ...l, seul: true }));
}
const listeIds = (l, re, msg) => { if (l === undefined) return []; if (!Array.isArray(l) || l.length > 60 || !l.every((i) => typeof i === 'string' && re.test(i))) throw new HttpError(400, msg); return [...new Set(l)]; };
// Contenu capture maintenant : {lights, equipements} des choix (seuls : ON/OFF seul) ; lampes ou appareils inconnus : 404 (tolerant : ignores, et rien leve si le hub est injoignable)
// masquer (scene enregistree seulement ; jamais l'instantane ni le retour, qui remettent tout) : capacites masquees non capturees
async function capturer(choix, seuls = new Set(), tolerant = false, masquer = false) {
  let lights = [];
  try { lights = pourClient(await lister()); } catch (e) { if (choix.ids.length && !tolerant) throw e; } // equipements seuls : un hub sans lampe ni prise n'empeche rien
  let chosen = choix.ids.map((id) => lights.find((l) => l.id === id));
  if (tolerant) chosen = chosen.filter((x) => x);
  if (chosen.some((x) => !x)) throw new HttpError(404, 'Lumière inconnue.');
  const eq = choix.equipements.length ? await capturerScene(choix.equipements, new Set(lights.map((l) => l.id))) : { lignes: [], absents: [] };
  if (eq.absents.length && !tolerant) throw new HttpError(404, 'Appareil inconnu.');
  // V2.5 etape capacites-masquees : capacite masquee jamais capturee (equipement : ligne ; lampe : luminosite, couleur, blanc)
  const mq = masquer ? lireMasques().masques : {}, pe = parElement(mq), lignes = [];
  for (const id of choix.equipements) { const l = eq.lignes.filter((x) => x.id === id && !estMasquee(mq, id, x.element, x.cap)); lignes.push(...(seuls.has(id) ? seulement(l) : l)); }
  return { lights: chosen.map((n) => sansMasquees(capture(n, seuls.has(n.id)), pe[n.id] || [])), equipements: lignes };
}
// V2.6 etape scenes-reglages (demande du 19/12) : valeurs choisies dans l'editeur, sans toucher a l'appareil : valeurs = {lights: [{id, on, level?, mode?, hue?, sat?, kelvin?}],
// equipements: [{id, element, cap, valeur}]} ; un appareil present ici n'est ni garde ni capture ; lampe : reglage() puis ce que la lampe sait faire (canDim, canColor, canTemp, bornes du blanc),
// capacites masquees retirees ; ligne : capacite pourScene de l'equipement (descripteur actuel, hors lampes et prises, jamais masquee), valeur validee comme une ecriture (disponibilite ignoree) ;
// ON/OFF seul : lampe {on, seul}, equipement seulement(). -> {lights: Map id -> entree, equipements: Map id -> lignes}.
export async function manuels(v, choix, seuls = new Set(), ancienne = null) {
  const r = { lights: new Map(), equipements: new Map() };
  if (v === undefined || v === null) return r;
  const L = v.lights === undefined ? [] : v.lights, E = v.equipements === undefined ? [] : v.equipements;
  if (typeof v !== 'object' || !Array.isArray(L) || L.length > 30 || !Array.isArray(E) || E.length > MAX_LIGNES_SCENE) throw new HttpError(400, 'Réglages invalides.');
  const mq = lireMasques().masques, pe = parElement(mq);
  let lights = null;
  try { lights = pourClient(await lister()); } catch (e) { lights = null; }
  const anc = new Map((ancienne && Array.isArray(ancienne.lights) ? ancienne.lights : []).map((l) => [l && l.id, l]));
  for (const x of L) {
    if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !choix.ids.includes(x.id) || r.lights.has(x.id)) throw new HttpError(400, 'Réglages de lampe invalides.');
    const st = reglage({ on: x.on, level: x.level, mode: x.mode, hue: x.hue, sat: x.sat, kelvin: x.kelvin });
    if (typeof st.on !== 'boolean') throw new HttpError(400, 'ON ou OFF requis.');
    const d = lights && lights.find((l) => l.id === x.id), a = anc.get(x.id);
    if (!d && !(a && lights === null)) throw new HttpError(404, 'Lumière inconnue.'); // hub injoignable : nom de la scene enregistree
    const o = { id: x.id, name: d ? d.name : String(a.name || x.id), on: st.on };
    if (seuls.has(x.id)) { r.lights.set(x.id, { ...o, seul: true }); continue; }
    if (st.level !== undefined && (!d || d.canDim)) o.level = st.level;
    if (st.mode === 'color' && (!d || d.canColor)) { o.mode = 'color'; o.hue = Math.min(359, Math.round(st.hue)); o.sat = Math.min(1, Math.round(st.sat * 100) / 100); }
    else if (st.mode === 'temperature' && (!d || d.canTemp)) {
      const lo = d && d.tempLo ? d.tempLo : KELVIN_MIN, hi = d && d.tempHi ? d.tempHi : KELVIN_MAX;
      o.mode = 'temperature'; o.kelvin = Math.max(lo, Math.min(hi, Math.round(st.kelvin)));
    }
    r.lights.set(x.id, sansMasquees(o, pe[x.id] || []));
  }
  if (E.length) {
    const { equipements: eq } = await equipements();
    const exclus = new Set((lights || []).map((l) => l.id));
    for (const x of E) {
      if (!x || typeof x !== 'object' || typeof x.id !== 'string' || !choix.equipements.includes(x.id) || typeof x.element !== 'string' || typeof x.cap !== 'string') throw new HttpError(400, 'Réglages invalides.');
      const e = eq.find((y) => y && y.id === x.id);
      if (!e) throw new HttpError(404, 'Appareil inconnu.');
      const c = (Array.isArray(e.capacites) ? e.capacites : []).find((k) => k && String(k.element) === x.element && k.cap === x.cap);
      if (!c || !pourScene(c) || exclus.has(x.element) || estMasquee(mq, x.id, x.element, x.cap)) throw new HttpError(400, 'Réglage impossible dans une scène : ' + String(e.nom || x.id).slice(0, 60) + '.');
      const val = valider({ ...c, disponible: true }, x.valeur);
      if (!r.equipements.has(x.id)) r.equipements.set(x.id, []);
      const ls = r.equipements.get(x.id);
      if (ls.some((l) => l.element === x.element && l.cap === x.cap)) throw new HttpError(400, 'Réglage en double.');
      ls.push({ id: x.id, element: x.element, cap: x.cap, valeur: val, nom: String(e.nom || x.id).slice(0, 60), libelle: String(c.libelle || '').slice(0, 40), texte: texteScene(c, val) });
    }
    for (const [id, ls] of r.equipements) if (seuls.has(id)) r.equipements.set(id, seulement(ls));
  }
  return r;
}
function verifierContenu(t) {
  if (t.equipements.length > MAX_LIGNES_SCENE) throw new HttpError(400, 'Trop de réglages dans une scène (' + MAX_LIGNES_SCENE + ' au plus).');
  if (!t.lights.length && !t.equipements.length) throw new HttpError(400, 'Aucun réglage à enregistrer pour ces appareils.');
}
// Nouvelle scene {name, ids, equipements, seul?, valeurs?} (scene de Domowa, ou du hub : modules/scenes-hub.mjs) : demande verifiee, puis contenu {lights, equipements} (valeurs choisies, sinon etat actuel)
export function demandeScene(body) {
  return { name: cleanName(body && body.name), choix: verifierChoix(body.ids, body.equipements), seuls: new Set(listeIds(body.seul, /^[A-Za-z0-9_.:-]{1,201}$/, 'Liste « ON/OFF seul » invalide.')) };
}
export async function nouveauContenu(choix, seuls, valeurs) {
  const man = await manuels(valeurs, choix, seuls);
  const n = await capturer({ ids: choix.ids.filter((id) => !man.lights.has(id)), equipements: choix.equipements.filter((id) => !man.equipements.has(id)) }, seuls, false, true);
  const t = {
    lights: choix.ids.map((id) => man.lights.get(id) || n.lights.find((l) => l.id === id)),
    equipements: choix.equipements.flatMap((id) => man.equipements.get(id) || n.equipements.filter((l) => l.id === id)),
  };
  verifierContenu(t);
  return t;
}
const avecContenu = (s, t, transition) => {
  const o = { ...s, lights: t.lights };
  delete o.equipements; delete o.transition;
  if (t.equipements.length) o.equipements = t.equipements;
  if (transition) o.transition = transition;
  return o;
};
// V2.4 etape scenes-retour (regle « Scènes ») : avant chaque scene appliquee, instantane de ses appareils (tolerant), garde en memoire RETOUR_MS (un seul, commun a tous les appareils,
// perdu au redemarrage) ; POST /api/scenarios/retour le rejoue (sans fondu) et l'efface ; GET /api/scenarios et la reponse d'un apply le donnent (retour: {scene, nom, le, expire} ; GET : absent sans retour).
export const RETOUR_MS = 10 * 60 * 1000;
let retour = null;
const retourPublic = (t = Date.now()) => (retour && retour.expire > t ? { scene: retour.scene, nom: retour.nom, le: new Date(retour.le).toISOString(), expire: new Date(retour.expire).toISOString() } : null);
async function noterRetour(s) {
  const ids = [...new Set((Array.isArray(s.lights) ? s.lights : []).map((l) => l && l.id).filter((id) => typeof id === 'string' && ID_RE.test(id)))];
  const eqs = [...new Set((Array.isArray(s.equipements) ? s.equipements : []).map((l) => l && l.id).filter((id) => typeof id === 'string' && ID_EQUIP.test(id)))];
  let t = null;
  try { t = await capturer({ ids, equipements: eqs }, new Set(), true); } catch (e) { t = null; } // hub injoignable : pas de retour (la scene part quand meme)
  const now = Date.now();
  retour = t && (t.lights.length || t.equipements.length) ? { scene: s.id, nom: String(s.name || ''), contenu: t, le: now, expire: now + RETOUR_MS } : null;
}
// Rejeu d'un contenu {lights, equipements, transition} (scene enregistree, instantane) : lampes par executer, equipements par jouerScene, en parallele
// -> {failed, devices, requested} ; o.priorite : file du service (automatisations : PRIORITE.automatisation), sinon commande manuelle
async function contenuJoue(s, o = {}) {
  const items = (Array.isArray(s.lights) ? s.lights : []).filter((l) => l && typeof l.id === 'string').map((l) => ({
    id: l.id, name: l.name,
    st: reglage({ on: l.on, level: l.level, mode: l.mode, hue: l.hue, sat: l.sat, kelvin: l.kelvin }),
  }));
  let transition = 0;
  try { transition = transitionDe(s.transition); } catch (e) { transition = 0; } // fichier modifie a la main : sans fondu
  const lignes = Array.isArray(s.equipements) ? s.equipements.filter((l) => l && typeof l.id === 'string' && typeof l.element === 'string' && typeof l.cap === 'string').slice(0, MAX_LIGNES_SCENE) : [];
  const [r, q] = await Promise.all([
    items.length ? executer(items, { transition, priorite: o.priorite }) : lister().then((d) => ({ failed: [], devices: pourClient(d), requested: 0 }), () => ({ failed: [], devices: [], requested: 0 })),
    lignes.length ? jouerScene(lignes.map((l) => ({ ...l, nom: String(l.nom || l.id), libelle: String(l.libelle || '') })), o.priorite) : { failed: [], requested: 0 },
  ]);
  return { failed: r.failed.concat(q.failed), devices: r.devices, requested: r.requested + q.requested };
}
async function rejouer(c, s, plus) { repondre(c, await contenuJoue(s), plus); }
// Scenes enregistrees (catalogue des automatisations)
export const listeScenes = async () => lire();
// Scene enregistree jouee par une automatisation (etape auto-moteur) : sans retour (« Annuler » reste pour les scenes lancees a la main) ; 404 si elle n'existe plus
export async function jouerEnregistree(id, priorite) {
  const s = lire().find((x) => x && x.id === id);
  if (!s) throw new HttpError(404, 'Scène introuvable.');
  return contenuJoue(s, { priorite });
}
// Contenu recu pour POST /api/scenarios/jouer (instantane rendu par /api/scenarios/instantane) : forme seulement ; valeurs revalidees au rejeu (reglage, jouerScene)
const TEXTE_COURT = (v, n) => v === undefined || (typeof v === 'string' && v.length <= n);
export function verifierInstantane(b) {
  const L = b && b.lights, E = b && b.equipements;
  const okL = Array.isArray(L) && L.length <= 30 && L.every((l) => l && typeof l === 'object' && typeof l.id === 'string' && ID_RE.test(l.id) && typeof l.on === 'boolean' && TEXTE_COURT(l.name, 80));
  const okE = E === undefined || (Array.isArray(E) && E.length <= MAX_LIGNES_SCENE && E.every((l) => l && typeof l === 'object' && typeof l.id === 'string' && ID_EQUIP.test(l.id)
    && typeof l.element === 'string' && l.element.length <= 160 && typeof l.cap === 'string' && l.cap.length <= 40 && TEXTE_COURT(l.nom, 60) && TEXTE_COURT(l.libelle, 40) && TEXTE_COURT(l.texte, 40)
    && l.valeur !== undefined && JSON.stringify(l.valeur).length <= 256));
  if (!okL || !okE) throw new HttpError(400, 'Instantané invalide.');
  return { lights: L, equipements: E || [] };
}

// Corps (pire cas du format, essai unitaire scenes.test.mjs) : choix d'appareils (30 lampes, 30 appareils, seul et capturer de 60, valeurs : 30 lampes et 100 lignes) ; instantane (30 lampes, 100 lignes)
export const CORPS_CHOIX = 196608, CORPS_INSTANTANE = 196608;
export const routes = [
  ['GET', '/api/scenarios', async () => { const f = lireFichier(), r = retourPublic(), plus = r ? { retour: r } : {}; return f.lisible ? { scenarios: f.liste, ...plus } : { scenarios: [], lisible: false, motif: ILLISIBLE, ...plus }; }],
  ['POST', '/api/scenarios/retour', async (c) => {
    if (!retourPublic()) throw new HttpError(409, 'Plus rien à annuler : l\'état d\'avant n\'est gardé que 10 minutes.');
    const t = retour.contenu;
    retour = null;
    await rejouer(c, t, { retour: null });
  }, { droit: 'usage' }],
  // V2.4 etape scenes-editeur : appareils qu'une scene peut garder (lampes et prises ; equipements qui ont au moins une capacite pourScene hors lampes et prises), avec leur piece
  ['GET', '/api/scenarios/candidats', async () => {
    let lights = [], source = new Map(); // source (V2.6 etape scenes-dans-hub) : adaptateur de chaque lampe ou prise ; une scene du hub ne garde que les appareils du hub
    try { const l = await lister(); source = new Map(l.map((d) => [d.id, d.adapter])); lights = pourClient(l); } catch (e) { lights = []; }
    const ids = new Set(lights.map((l) => l.id));
    const { equipements: eq } = await equipements();
    // V2.6 etape scenes-reglages : ce que l'editeur peut regler (lampe : canDim, canColor, canTemp, bornes du blanc, etat ; equipement : capacites gardees avec type, bornes, options, valeur actuelle)
    const mq = lireMasques().masques, pe = parElement(mq);
    const appareils = lights.map((l) => ({ id: l.id, nom: l.name, piece: l.room ? l.room.name : 'Autres', genre: 'lumiere', source: source.get(l.id),
      reglable: { canDim: !!l.canDim && !(pe[l.id] || []).includes('luminosite'), canColor: !!l.canColor && !(pe[l.id] || []).includes('couleur'), canTemp: !!l.canTemp && !(pe[l.id] || []).includes('temperature_couleur'),
        tempLo: l.tempLo || KELVIN_MIN, tempHi: l.tempHi || KELVIN_MAX, etat: sansMasquees(capture(l, false), pe[l.id] || []) } }));
    for (const e of avecPieces(masquerTous(eq, mq).filter((x) => !x.systeme && (x.capacites || []).some((k) => pourScene(k) && !ids.has(String(k.element)))))) {
      const vus = new Set(), caps = [];
      for (const k of e.capacites) {
        const cle = k.element + '|' + k.cap;
        if (vus.has(cle) || !pourScene(k) || ids.has(String(k.element))) continue;
        vus.add(cle);
        let v = null;
        try { v = valider({ ...k, disponible: true }, k.valeur); } catch (err) { v = null; }
        const def = definition(k.cap) || {}, b = bornes(k);
        caps.push({ element: String(k.element), cap: k.cap, libelle: String(k.libelle || def.libelle || k.cap).slice(0, 40), type: def.type, unite: k.unite || def.unite || '', min: b.min, max: b.max, pas: b.pas,
          options: Array.isArray(k.options) ? k.options.filter((o) => o && o.code !== undefined).map((o) => ({ code: o.code, libelle: String(o.libelle || o.code) })) : undefined, valeur: v });
      }
      appareils.push({ id: e.id, nom: e.nom, piece: e.piece ? e.piece.name : 'Autres', genre: 'equipement', source: e.id.split(':')[0], caps });
    }
    return { appareils };
  }],
  ['POST', '/api/scenarios', async (c) => {
    const body = await c.corps();
    const { name, choix, seuls } = demandeScene(body);
    const transition = transitionDe(body.transition);
    const scenes = modifiables();
    if (scenes.length >= 30) throw new HttpError(400, 'Maximum 30 scènes.');
    const t = await nouveauContenu(choix, seuls, body.valeurs);
    const scene = avecContenu({ id: nouvelId(), name }, t, transition);
    scenes.push(scene);
    ecrire(scenes);
    return { scene, scenarios: scenes };
  }, { droit: 'usage', corps: CORPS_CHOIX }],
  // V2.4 etape scenes-editeur : instantane (etat actuel des appareils choisis, rien d'enregistre) et rejeu d'un instantane (annuler un reglage en direct)
  ['POST', '/api/scenarios/instantane', async (c) => {
    const body = await c.corps();
    return capturer(verifierChoix(body.ids, body.equipements));
  }, { droit: 'usage' }],
  ['POST', '/api/scenarios/jouer', async (c) => {
    const t = verifierInstantane(await c.corps());
    await rejouer(c, t);
  }, { droit: 'usage', corps: CORPS_INSTANTANE }],
  ['POST', /^\/api\/scenarios\/([a-z0-9]{1,20})\/(apply|rename|delete|icon|fav|transition|modifier)$/, async (c) => {
    const action = c.m[2];
    const scenes = action === 'apply' ? lire() : modifiables();
    const idx = scenes.findIndex((s) => s.id === c.m[1]);
    if (idx < 0) throw new HttpError(404, 'Scène inconnue.');
    if (action === 'apply') { await noterRetour(scenes[idx]); await rejouer(c, scenes[idx], { retour: retourPublic() }); return; }
    if (action === 'delete') scenes.splice(idx, 1);
    else {
      const body = await c.corps();
      if (action === 'rename') scenes[idx].name = cleanName(body.name);
      else if (action === 'icon') {
        if (body.icon === null || body.icon === '') delete scenes[idx].icon;
        else if (typeof body.icon === 'string' && SCENE_ICONS.includes(body.icon)) scenes[idx].icon = body.icon;
        else throw new HttpError(400, 'Icône inconnue.');
      } else if (action === 'transition') {
        const t = transitionDe(body.transition);
        if (t) scenes[idx].transition = t; else delete scenes[idx].transition;
      } else if (action === 'modifier') {
        // V2.4 etape scenes-editeur : nom, fondu, appareils ; garde l'etat enregistre d'un appareil gardé tel quel, capture les nouveaux, ceux de capturer et ceux dont ON/OFF seul change
        const s = scenes[idx], name = cleanName(body.name), choix = verifierChoix(body.ids, body.equipements), transition = transitionDe(body.transition);
        const seuls = new Set(listeIds(body.seul, /^[A-Za-z0-9_.:-]{1,201}$/, 'Liste « ON/OFF seul » invalide.'));
        const tous = body.capturer === true, aCapturer = new Set(tous ? [] : listeIds(body.capturer, /^[A-Za-z0-9_.:-]{1,201}$/, 'Liste à capturer invalide.'));
        const anciensL = new Map((Array.isArray(s.lights) ? s.lights : []).map((l) => [l.id, l]));
        const anciensE = new Map();
        for (const l of Array.isArray(s.equipements) ? s.equipements : []) { if (!anciensE.has(l.id)) anciensE.set(l.id, []); anciensE.get(l.id).push(l); }
        const garder = (id, anc, seul) => !tous && !aCapturer.has(id) && anc !== undefined && seul === anc.some((x) => x && x.seul === true);
        const man = await manuels(body.valeurs, choix, seuls, s); // V2.6 etape scenes-reglages : valeurs choisies dans l'editeur
        const gL = choix.ids.filter((id) => !man.lights.has(id) && garder(id, anciensL.has(id) ? [anciensL.get(id)] : undefined, seuls.has(id)));
        const gE = choix.equipements.filter((id) => !man.equipements.has(id) && garder(id, anciensE.get(id), seuls.has(id)));
        const n = await capturer({ ids: choix.ids.filter((id) => !gL.includes(id) && !man.lights.has(id)), equipements: choix.equipements.filter((id) => !gE.includes(id) && !man.equipements.has(id)) }, seuls, false, true);
        // V2.5 etape appareils-visibles : appareil masque (absent de l'editeur) garde tel quel dans la scene, revu s'il redevient visible
        const mL = [...anciensL.keys()].filter((id) => !choix.ids.includes(id) && estMasque(id)), mE = [...anciensE.keys()].filter((id) => !choix.equipements.includes(id) && estMasque(id));
        const t = {
          lights: choix.ids.map((id) => man.lights.get(id) || (gL.includes(id) ? anciensL.get(id) : n.lights.find((l) => l.id === id))).concat(mL.map((id) => anciensL.get(id))),
          equipements: choix.equipements.flatMap((id) => man.equipements.get(id) || (gE.includes(id) ? anciensE.get(id) : n.equipements.filter((l) => l.id === id))).concat(mE.flatMap((id) => anciensE.get(id))),
        };
        verifierContenu(t);
        scenes[idx] = avecContenu({ ...s, name }, t, transition);
      } else {
        if (typeof body.fav !== 'boolean') throw new HttpError(400, 'Valeur "fav" booléenne requise.');
        if (body.fav) scenes[idx].fav = true; else delete scenes[idx].fav;
      }
    }
    ecrire(scenes);
    return { scenarios: scenes };
  }, { droit: (m) => (m[2] === 'delete' ? 'admin' : 'usage'), corps: CORPS_CHOIX }],
];
// FIN
