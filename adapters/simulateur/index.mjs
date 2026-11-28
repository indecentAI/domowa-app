// @zone source-simulee | Source simulée (V2.3, demande du 27/11 : équipements fictifs dans le vrai serveur, à côté des vrais appareils) : désactivée par défaut, activée d'un appui (fenêtre « Simulateur »,
// donnees/simulateur.json {v: 1, actif, change_le} : sans secret ; absent = désactivée ; illisible : désactivée, jamais réécrit, 409). Désactivée : lister() et equipements() rendent [] (équipements « Absent »
// dans la vue Équipements, comme un appareil retiré du hub ; rien n'est effacé). État des appareils fictifs en mémoire (repart de l'état initial au redémarrage). Manifeste simule: true : le cœur marque
// appareils et équipements (simule) : jamais dans la commande native d'une pièce (commandés un par un : ON/OFF de pièce, Tout OFF), ni ne masquent « Hors ligne ». Rangement local (rangement, pieces.json). Aucun réseau. Routes : GET /api/simulateur -> {actif, lisible, equipements}, POST /api/simulateur {actif},
// POST /api/simulateur/action {id, action} (modele.mjs : ACTIONS, joignable pour tous) -> même réponse.
import fs from 'node:fs';
import path from 'node:path';
import { DONNEES, lireJson, ecrireJson, log } from '../../core/outils.mjs';
import { HttpError } from '../../core/http.mjs';
import { invalider, invaliderEquipements, pieces } from '../../core/appareils.mjs';
import { lireRegistre, estLocale } from '../../modules/pieces-registre.mjs';
import * as M from './modele.mjs';

const FICHIER = 'simulateur.json';
let etat = M.etatInitial();
let vu = null;
// Réglage : {actif, lisible}
export function reglage() {
  if (!fs.existsSync(path.join(DONNEES, FICHIER))) return { actif: false, lisible: true };
  const j = lireJson(FICHIER, null);
  if (!j || typeof j !== 'object' || Array.isArray(j) || typeof j.actif !== 'boolean') return { actif: false, lisible: false };
  return { actif: j.actif, lisible: true };
}
const actif = () => reglage().actif;

// Pièce d'un appareil simulé (V2.3, demande du 27/11 : rangement dans les pièces) : registre local (donnees/pieces.json, comme un appareil indépendant ; jamais le hub).
// Pièce locale : son nom du registre ; pièce du hub : nom lu par pieces() du cœur, gardé 30 s (hub injoignable : dernier nom connu, sinon « Autres »).
let noms = { t: 0, m: new Map() };
async function salles() {
  const r = lireRegistre(), loc = new Map(r.locales.map((p) => [p.id, p.nom]));
  const ids = M.FICTIFS.map((f) => f.id).filter((id) => r.rangement[id]);
  if (ids.some((id) => !estLocale(r.rangement[id])) && Date.now() - noms.t > 30000) {
    try { const l = await pieces(); noms = { t: Date.now(), m: new Map(l.filter((p) => p && typeof p.id === 'string').map((p) => [p.id, String(p.name || p.id)])) }; } catch (e) { noms.t = Date.now(); }
  }
  return (id) => { const p = r.rangement[id], n = p && (loc.get(p) || noms.m.get(p)); return n ? { id: p, name: n } : null; };
}
export async function lister() { return actif() ? M.appareils(etat, await salles()) : []; }
// Appareils rangeables (pieces-registre.mjs) : source désactivée, aucun (leur rangement est gardé pour la réactivation)
export const rangement = { nom: 'Simulé', appareils: () => (actif() ? M.rangeables() : []) };
export async function relire(d) {
  const a = actif() ? M.appareils(etat, await salles()).find((x) => x.id === d.id) : null;
  if (!a) throw new HttpError(404, 'Appareil simulé absent (source désactivée).');
  return a;
}
export async function appliquer(d, set) {
  if (!actif()) throw new HttpError(404, 'Appareil simulé absent (source désactivée).');
  M.appliquer(etat, d.id, set || {});
}
export async function equipements() {
  if (!actif()) return [];
  if (!vu) vu = new Date().toISOString();
  return M.equipements(etat, vu);
}
const reponse = () => { const r = reglage(); return { actif: r.actif, lisible: r.lisible, equipements: r.actif ? M.panneau(etat) : [], time: new Date().toISOString() }; };
export const routes = [
  ['GET', '/api/simulateur', async () => reponse()],
  ['POST', '/api/simulateur', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.actif !== 'boolean') throw new HttpError(400, 'Réglage invalide.');
    const r = reglage();
    if (!r.lisible) throw new HttpError(409, 'donnees/simulateur.json illisible : réglage non modifié.');
    if (r.actif !== b.actif) {
      ecrireJson(FICHIER, { v: 1, actif: b.actif, change_le: new Date().toISOString() });
      if (b.actif) { etat = M.etatInitial(); vu = new Date().toISOString(); }
      log('source simulée :', b.actif ? 'activée' : 'désactivée');
      invalider(); invaliderEquipements('simulateur');
    }
    return reponse();
  }, { droit: 'admin' }],
  ['POST', '/api/simulateur/action', async (c) => {
    const b = await c.corps();
    if (!b || typeof b.id !== 'string' || typeof b.action !== 'string') throw new HttpError(400, 'Action invalide.');
    if (!actif()) throw new HttpError(409, 'Source simulée désactivée.');
    M.agir(etat, b.id, b.action, new Date().toISOString());
    invalider(); invaliderEquipements('simulateur');
    return reponse();
  }, { droit: 'admin' }],
];
// FIN
