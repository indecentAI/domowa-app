// @zone source-simulee | Source simulée (V2.3), fonctions pures : équipements fictifs fixes (lampe, prise, porte, mouvement, fuite, thermomètre), état initial, description en capacités (contrat « Capacités »),
// appareils ON/OFF projetés (projeter de core/modele.mjs), commande (reglage déjà validé), actions du panneau (bouton physique, capteurs, joignable / hors ligne). Aucun réseau, aucun fichier.
import { projeter } from '../../core/modele.mjs';
import { HttpError } from '../../core/http.mjs';

const KMIN = 2202, KMAX = 4000;
// Équipements fictifs (identifiants fixes : un scénario ou une icône qui en cite un le retrouve à la réactivation). genre : ce que le panneau montre.
export const FICTIFS = [
  { id: 'simu-lampe', nom: 'Lampe simulée', genre: 'lampe', type: 'light' },
  { id: 'simu-prise', nom: 'Prise simulée', genre: 'prise', type: 'outlet' },
  { id: 'simu-porte', nom: 'Porte simulée', genre: 'porte', type: 'openCloseSensor' },
  { id: 'simu-mouvement', nom: 'Mouvement simulé', genre: 'mouvement', type: 'motionSensor' },
  { id: 'simu-fuite', nom: 'Fuite simulée', genre: 'fuite', type: 'waterSensor' },
  { id: 'simu-air', nom: 'Thermomètre simulé', genre: 'air', type: 'environmentSensor' },
];
// Actions du panneau par genre (liste fermée) ; joignable pour tous.
export const ACTIONS = { lampe: ['bouton'], prise: ['bouton'], porte: ['porte'], mouvement: ['presence'], fuite: ['fuite'], air: ['plus', 'moins'] };

export function etatInitial() {
  const e = {};
  for (const f of FICTIFS) e[f.id] = { joignable: true };
  Object.assign(e['simu-lampe'], { on: false, level: 80, kelvin: 2700 });
  Object.assign(e['simu-prise'], { on: false });
  Object.assign(e['simu-porte'], { ouvert: false, depuis: null, batterie: 87 });
  Object.assign(e['simu-mouvement'], { presence: false, derniere: null, batterie: 64 });
  Object.assign(e['simu-fuite'], { fuite: false, depuis: null, batterie: 92 });
  Object.assign(e['simu-air'], { temperature: 20.5, humidite: 45 });
  return e;
}

const L = (cap, element, valeur, x) => ({ cap, element, lecture: true, ecriture: false, disponible: true, valeur, ...(x || {}) });
// Capacités d'un équipement fictif (descripteurs du contrat « Capacités »)
export function capacites(f, s) {
  const id = f.id;
  if (f.genre === 'lampe') return [
    L('onoff', id, s.on, { ecriture: true, role: 'eclairage' }),
    L('luminosite', id, s.level, { ecriture: true, min: 1, max: 100, pas: 1, unite: '%' }),
    L('temperature_couleur', id, s.kelvin, { ecriture: true, min: KMIN, max: KMAX, pas: 1, unite: 'K' }),
  ];
  if (f.genre === 'prise') return [L('onoff', id, s.on, { ecriture: true, role: 'prise' })];
  if (f.genre === 'porte') return [L('ouvert', id, s.ouvert, s.depuis ? { depuis: s.depuis } : {}), L('batterie', id, s.batterie)];
  if (f.genre === 'mouvement') return [L('presence', id, s.presence, s.derniere ? { derniere: s.derniere } : {}), L('batterie', id, s.batterie)];
  if (f.genre === 'fuite') return [L('fuite', id, s.fuite, s.depuis ? { depuis: s.depuis } : {}), L('batterie', id, s.batterie)];
  return [L('temperature', id, s.temperature, { unite: '°C' }), L('humidite', id, s.humidite, { unite: '%' })];
}
const fictif = (id) => FICTIFS.find((f) => f.id === id) || null;
// Appareils ON/OFF (lampe, prise) au modèle commun, caps et state calculés par projeter
// room : pièce où l'appareil est rangé (registre local, index.mjs), sinon null (« Autres »)
export function appareil(f, s, room) {
  return projeter({ id: f.id, type: f.type, name: f.nom, room: room || null, reachable: s.joignable, capacites: capacites(f, s), modeCouleur: f.genre === 'lampe' ? 'temperature' : undefined });
}
export const appareils = (etat, salle) => FICTIFS.filter((f) => f.genre === 'lampe' || f.genre === 'prise').map((f) => appareil(f, etat[f.id], salle ? salle(f.id) : null));
// Équipements de la vue Équipements : un par appareil fictif ; pièce : rangement local (modules/equipements.mjs, pieces.json), comme un appareil indépendant
export const equipements = (etat, vu) => FICTIFS.map((f) => ({
  id: 'simulateur:' + f.id, hub: 'simulateur', idNatif: f.id, nom: f.nom, type: f.type, piece: null, joignable: etat[f.id].joignable,
  vu_le: vu || null, elements: [f.id], capacites: capacites(f, etat[f.id]), inconnues: [],
}));
// Commande (set validé par reglage de core/modele.mjs) : lampe ou prise joignable ; couleur jamais (caps.color faux : refusée avant)
export function appliquer(etat, id, set) {
  const f = fictif(id), s = f && etat[id];
  if (!s || (f.genre !== 'lampe' && f.genre !== 'prise')) throw new HttpError(404, 'Appareil simulé inconnu.');
  if (!s.joignable) throw new HttpError(503, 'Appareil simulé hors ligne (fenêtre « Simulateur »).');
  if (typeof set.on === 'boolean') s.on = set.on;
  if (f.genre === 'lampe') {
    if (Number.isInteger(set.level)) s.level = set.level;
    if (set.mode === 'temperature' && Number.isInteger(set.kelvin)) s.kelvin = Math.max(KMIN, Math.min(KMAX, set.kelvin));
  }
}
// Action du panneau : {id, action} -> état modifié ; maintenant : heure ISO du serveur (depuis, derniere)
export function agir(etat, id, action, maintenant) {
  const f = fictif(id), s = f && etat[id];
  if (!s) throw new HttpError(404, 'Équipement simulé inconnu.');
  if (action === 'joignable') { s.joignable = !s.joignable; return; }
  if (!(ACTIONS[f.genre] || []).includes(action)) throw new HttpError(400, 'Action inconnue pour cet équipement.');
  if (!s.joignable) throw new HttpError(409, 'Équipement simulé hors ligne : remettez-le en ligne d\'abord.');
  if (action === 'bouton') s.on = !s.on; // bouton physique : bascule sans passer par l'application
  else if (action === 'porte') { s.ouvert = !s.ouvert; s.depuis = maintenant; }
  else if (action === 'fuite') { s.fuite = !s.fuite; s.depuis = maintenant; }
  else if (action === 'presence') { s.presence = !s.presence; if (s.presence) s.derniere = maintenant; }
  else if (action === 'plus' || action === 'moins') s.temperature = Math.max(5, Math.min(35, Math.round((s.temperature + (action === 'plus' ? 0.5 : -0.5)) * 10) / 10));
}
// Rangement dans les pièces (V2.3, demande du 27/11) : genre déclaré au registre local (pieces-choix.js : lumiere, prise, capteur)
export const rangeables = () => FICTIFS.map((f) => ({ id: f.id, nom: f.nom, genre: f.genre === 'lampe' ? 'lumiere' : f.genre === 'prise' ? 'prise' : 'capteur' }));
// Vue du panneau (GET /api/simulateur) : sans secret ni donnée de la maison
export const panneau = (etat) => FICTIFS.map((f) => ({ id: f.id, nom: f.nom, genre: f.genre, actions: ACTIONS[f.genre], ...etat[f.id] }));
// FIN
