// @zone equipements scenarios | Scènes du hub (lister, lancer, créer) et lignes d'équipements d'une scène (capturer, rejouer)
import { borne, sleep } from './outils.mjs';
import { HttpError } from './http.mjs';
import { definition, pourScene, valider, secrete, phaseScene } from './capacites.mjs';
import { charger, adaptateurs, retrait, DELAI, panne, ID_ADAPTE } from './registre-adaptateurs.mjs';
import { envoyer, PRIORITE } from './file-service.mjs';
import { lister, masques } from './liste-appareils.mjs';
import { equipements, proprietaire, equipUn, RELECTURE_MS } from './equipements-hub.mjs';

// Scenes du hub (V2.1 etape scenes-hub ; contrat « Scènes du hub ») : adaptateurs qui exportent scenesHub {lister, lancer(id), annuler(id)}, hors retrait.
// scenesHub() -> {scenes: [{id: '<adaptateur>:<id>', adapter, nom, annulable (s), lance_le, fondu? (V2.4 : lancer accepte {transition}), renommable? (V2.5 : renommer(id, nom) exporte)}], pannes} (jamais d'erreur levee) ; actionScene(id, 'lancer' | 'annuler' | 'renommer') : 404 inconnue, borne 10 s.
export async function scenesHub() {
  await charger();
  const choisis = adaptateurs.filter((x) => x.a.scenesHub && typeof x.a.scenesHub.lister === 'function' && !retrait(x));
  const res = await Promise.allSettled(choisis.map((x) => borne(() => x.a.scenesHub.lister(), DELAI)));
  const scenes = [], pannesS = [];
  res.forEach((r, i) => {
    const x = choisis[i];
    if (r.status === 'rejected') { pannesS.push(panne(x, r.reason)); return; }
    for (const s of Array.isArray(r.value) ? r.value : []) {
      const id = s && typeof s.id === 'string' ? x.id + ':' + s.id : '';
      if (!ID_ADAPTE.test(id) || typeof s.nom !== 'string') continue;
      scenes.push({ id, adapter: x.id, nom: s.nom.slice(0, 60), annulable: Number.isFinite(s.annulable) ? Math.max(0, Math.min(600, s.annulable)) : 0, lance_le: typeof s.lance_le === 'string' ? s.lance_le : null, ...(s.fondu === true ? { fondu: true } : {}), ...(typeof x.a.scenesHub.renommer === 'function' ? { renommable: true } : {}) });
    }
  });
  scenes.sort((a, b) => a.nom.localeCompare(b.nom, 'fr') || a.id.localeCompare(b.id));
  return { scenes, pannes: pannesS };
}
// V2.4 etape scenes-ha : options {transition} transmises a lancer(id, options) (scene qui declare fondu) ; lancer et annuler passent par la file du service (priorite manuelle).
export async function actionScene(id, action, options = {}) {
  await charger();
  if (typeof id !== 'string' || !ID_ADAPTE.test(id) || !['lancer', 'annuler', 'renommer'].includes(action)) throw new HttpError(400, 'Scène invalide.');
  const x = adaptateurs.find((y) => y.a.scenesHub && !retrait(y) && id.startsWith(y.id + ':'));
  if (!x || typeof x.a.scenesHub[action] !== 'function') throw new HttpError(404, 'Scène inconnue.');
  const natif = id.slice(x.id.length + 1);
  const l = await borne(() => x.a.scenesHub.lister(), DELAI);
  if (!(Array.isArray(l) ? l : []).some((s) => s && s.id === natif)) throw new HttpError(404, 'Scène inconnue.');
  // V2.5 etape scenes-ha-nom : renommer(natif, nom) (nom : texte ou null, valide par l'adaptateur), par la file du service comme lancer
  if (action === 'renommer') { await envoyer(x, id, PRIORITE.manuel, () => borne(() => x.a.scenesHub.renommer(natif, options.nom === undefined ? '' : options.nom), DELAI)); return; }
  const o = action === 'lancer' && Number.isInteger(options.transition) && options.transition > 0 ? { transition: options.transition } : undefined;
  await envoyer(x, id, options.priorite || PRIORITE.manuel, () => borne(() => (o ? x.a.scenesHub[action](natif, o) : x.a.scenesHub[action](natif)), DELAI)); // priorite : automatisations
}
// V2.6 etape scenes-dans-hub : creer une scene dans le hub (scenesHub.creer(contenu) -> {id | null, ignores: [{nom, libelle}]} ; creable?() synchrone). creationScenes() -> identifiants des
// adaptateurs qui le permettent (hub utilise, hors retrait) ; creerSceneHub({nom, lights, equipements}) (format de scenarios.json) : tous les appareils doivent etre au meme hub
// (400 qui nomme les autres), un seul envoi par la file du service, 20 s au plus -> {id: '<adaptateur>:<id>' | null, ignores}.
const createurs = () => adaptateurs.filter((x) => x.a.scenesHub && typeof x.a.scenesHub.creer === 'function' && !retrait(x) && (typeof x.a.scenesHub.creable !== 'function' || x.a.scenesHub.creable())
  && !(x.a.hub && typeof x.a.hub.utilise === 'function' && !x.a.hub.utilise()));
export async function creationScenes() { await charger(); return createurs().map((x) => x.id); }
export async function creerSceneHub({ nom, lights = [], equipements: lignes = [] }) {
  await charger();
  const par = new Map(lights.length ? (await lister()).map((d) => [d.id, d.adapter]) : []);
  const app = lights.map((l) => ({ nom: l.name, x: par.get(l.id) })).concat(lignes.map((l) => ({ nom: l.nom, x: (proprietaire(l.id) || {}).id })));
  const possibles = createurs().filter((x) => app.some((a) => a.x === x.id)), x = possibles[0];
  if (!x) throw new HttpError(409, createurs().length ? 'Aucun de ces appareils n\'est sur le hub.' : 'Le hub ne permet pas de créer une scène.');
  const hors = [...new Set(app.filter((a) => a.x !== x.id).map((a) => a.nom))];
  if (hors.length) throw new HttpError(400, 'Une scène du hub ne garde que les appareils du hub. À retirer : ' + hors.join(', ') + '.');
  const r = await envoyer(x, 'scene-creation', PRIORITE.manuel, () => borne(() => x.a.scenesHub.creer({ nom, lights, equipements: lignes }), 20000));
  const id = r && typeof r.id === 'string' && ID_ADAPTE.test(x.id + ':' + r.id) ? x.id + ':' + r.id : null;
  return { id, ignores: r && Array.isArray(r.ignores) ? r.ignores : [] };
}
// Scenes (V2.4 etape scenes-modele ; regle « Scènes » de .claude/rules/scenes.md) : lignes d'equipements {id, element, cap, valeur, nom, libelle}, sans marque.
// capturerScene(ids, exclus) : etat actuel (lecture fraiche) des capacites pourScene de chaque equipement, une ligne par element et capacite (la premiere : celle qu'ecrit
// ecrireCapacite), elements de exclus ignores (lampes et prises : lights de la scene), valeur validee comme une ecriture ; -> {lignes, absents}.
export const MAX_LIGNES_SCENE = 100;
// Valeur lisible d'une ligne (editeur de scene ; V2.4 etape scenes-editeur) : ON / OFF, libelle de l'option, nombre et unite, plage, « Couleur » ; 40 caracteres au plus
export function texteScene(c, v) {
  const u = c.unite || (definition(c.cap) || {}).unite || '', su = u ? ' ' + u : '';
  let t;
  if (typeof v === 'boolean') t = v ? 'ON' : 'OFF';
  else if (v && typeof v === 'object' && 'bas' in v) t = v.bas + '–' + v.haut + su;
  else if (v && typeof v === 'object') t = 'Couleur';
  else { const o = Array.isArray(c.options) ? c.options.find((x) => x && x.code === v) : null; t = o && o.libelle ? String(o.libelle) : String(v) + (typeof v === 'number' ? su : ''); }
  return t.slice(0, 40);
}
export async function capturerScene(ids, exclus = new Set()) {
  const { equipements: eq } = await equipements(true);
  const lignes = [], absents = [];
  for (const id of ids) {
    const e = eq.find((y) => y.id === id);
    if (!e) { absents.push(id); continue; }
    const vus = new Set();
    for (const c of e.capacites) { // composees : une capacite absorbee (mesure, ON/OFF tenu par un mode qui a « off ») n'est pas gardee
      const k = c.element + '|' + c.cap;
      if (vus.has(k)) continue;
      vus.add(k);
      if (exclus.has(String(c.element)) || !pourScene(c)) continue;
      let v;
      try { v = valider(c, c.valeur); } catch (err) { continue; }
      lignes.push({ id, element: String(c.element), cap: c.cap, valeur: v, nom: String(e.nom || id).slice(0, 60), libelle: String(c.libelle || '').slice(0, 40), texte: texteScene(c, v) });
    }
  }
  return { lignes, absents };
}
const pareil = (a, b) => (a !== null && typeof a === 'object' ? JSON.stringify(a) === JSON.stringify(b) : a === b);
// jouerScene(lignes) : par equipement (en parallele ; la file du service fait la cadence), phases 1xx, 3xx puis 2xx (equipement relu avant les 2xx si une commande est partie) ;
// chaque ligne revalidee contre le descripteur actuel (pourScene, valider) ; deja a la valeur : rien envoye ; envoyee une fois par la file (priorite manuelle), jamais renvoyee ;
// verification seule 1 s apres (booleen et choix). -> {failed: [{id, name, reason}], requested}. Jamais d'erreur levee.
export async function jouerScene(lignes, priorite = PRIORITE.manuel) { // priorite : etape auto-moteur (scene jouee par une automatisation)
  await charger();
  const failed = [], parEq = new Map(), envoyees = [];
  const echec = (l, reason) => failed.push({ id: l.id, name: l.nom + (l.libelle ? ' · ' + l.libelle : ''), reason });
  for (const l of lignes) { if (!parEq.has(l.id)) parEq.set(l.id, []); const ls = parEq.get(l.id); if (!ls.some((m) => m.element === l.element && m.cap === l.cap)) ls.push(l); }
  const motif = (err) => (err instanceof HttpError ? err.message : err && err.code === 'FILE_OCCUPEE' ? 'commande non envoyée : file occupée' : 'commande non reçue');
  const trouve = (e, l) => (Array.isArray(e.capacites) ? e.capacites : []).find((k) => k && k.element === l.element && k.cap === l.cap && !(k.secret || secrete(k.cap)));
  const mq = masques(); // V2.5 etape appareils-visibles : equipement masque saute (ni commande, ni echec), ses lignes gardees dans la scene
  await Promise.all([...parEq].map(async ([id, ls]) => {
    if (mq && mq.equipements.has(id)) return;
    const x = proprietaire(id);
    if (!x || typeof x.a.ecrire !== 'function') { ls.forEach((l) => echec(l, 'appareil introuvable')); return; }
    let e;
    try { e = (await equipUn(x, true)).find((y) => y.id === id); } catch (err) { ls.forEach((l) => echec(l, 'hub injoignable')); return; }
    if (!e) { ls.forEach((l) => echec(l, 'appareil introuvable')); return; }
    let parti = false;
    for (const p of [0, 1, 2]) {
      const phase = ls.filter((l) => phaseScene(l.cap) === p);
      if (!phase.length) continue;
      if (p === 2 && parti) { try { e = (await equipUn(x, true)).find((y) => y.id === id) || e; } catch (err) { /* lecture manquee : descripteurs d'avant */ } }
      for (const l of phase) {
        const c = trouve(e, l);
        if (!c || !pourScene(c)) { echec(l, 'commande inconnue'); continue; }
        let v;
        try { v = valider(c, l.valeur); } catch (err) { echec(l, motif(err)); continue; }
        if (pareil(c.valeur, v)) continue;
        try { await envoyer(x, id, priorite, () => borne(() => x.a.ecrire(l.element, l.cap, v, c, {}), DELAI)); parti = true; envoyees.push({ x, l, v }); }
        catch (err) { echec(l, motif(err)); }
      }
    }
  }));
  const aVerifier = envoyees.filter((s) => ['booleen', 'choix'].includes((definition(s.l.cap) || {}).type));
  if (aVerifier.length) {
    await sleep(RELECTURE_MS);
    const relus = new Map();
    for (const s of aVerifier) {
      if (!relus.has(s.x.id)) relus.set(s.x.id, equipUn(s.x, true).catch(() => null));
      const l2 = await relus.get(s.x.id);
      const e = l2 && l2.find((y) => y.id === s.l.id), c = e && trouve(e, s.l);
      if (c && !pareil(c.valeur, s.v)) echec(s.l, 'état non confirmé');
    }
  }
  return { failed, requested: [...parEq].reduce((n, [id, ls]) => n + (mq && mq.equipements.has(id) ? 0 : ls.length), 0) };
}
// FIN
