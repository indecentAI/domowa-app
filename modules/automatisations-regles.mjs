// @zone automatisations | Règles des automatisations (règle « Automatisations » de .claude/rules/automatisations.md) : format d'une règle (valider), lecture d'une donnée dans
// l'instantané (valeurDe), évaluation pure (evaluerRegle : conditions, écart de retour, « depuis », plage, front, « Sinon »), sans réseau ni horloge réelle : tout passe en paramètre.
// Essais : banc/unitaires/automatisations.test.mjs. Aucune marque ni type d'appareil ici : une capacité lisible du référentiel est une condition possible.
import { HttpError } from '../core/http.mjs';
import { definition, secrete, privee, reservee, ENVELOPPES, valider as validerValeur } from '../core/capacites.mjs';
import { reglage, ID_RE } from '../core/modele.mjs';

export const LIMITES = Object.freeze({ regles: 50, conditions: 10, actions: 20, delai: 5 * 3600, depuis: 86400, repos: 86400, reposMin: 10, reposDefaut: 60, nom: 40, texte: 120, ids: 30, parmi: 20, decalage: 180, heures: 12, creneaux: 7 });
export const ID_REGLE = /^[a-z0-9]{1,20}$/;
export const ID_EQUIP = /^[a-z0-9_-]{1,40}:[A-Za-z0-9_.:-]{1,160}$/;
const ID_ELEMENT = /^[A-Za-z0-9_.:-]{1,201}$/;
const ID_LIEU = /^l[a-z0-9]{3,11}$/;
const HEURE = /^([01]\d|2[0-3]):[0-5]\d$/;
// Mesures météo de la maison (fusion stations puis Internet) et d'un lieu (Internet seul) ; ciel : groupe d'icône ; jour : soleil levé (Open-Meteo is_day)
export const MESURES_METEO = Object.freeze(['temperature', 'humidite', 'pression', 'lux', 'ressentie', 'vent', 'rafales', 'direction', 'precipitation', 'nuages']);
export const CIELS = Object.freeze(['soleil', 'eclaircie', 'nuage', 'brouillard', 'pluie', 'neige', 'orage']);
// Prévisions : sur les N prochaines heures (heures 1-12) ou pour un jour (0 aujourd'hui, 1 demain)
export const PREVISIONS = Object.freeze(['temperature_max', 'temperature_min', 'pluie_prob']);
export const DOMOWA = Object.freeze(['source_panne', 'meteo_panne', 'animation_en_cours']);
// Transports (demande du 21/12 : « les rendre accessibles en conditions ») : minutes jusqu'au prochain départ d'un arrêt suivi (horaires théoriques), ligne en option
export const MESURES_TRANSPORT = Object.freeze(['prochain']);
const ID_SUIVI = /^s[a-f0-9]{8}$/;
// Clé d'une condition de transport dans l'instantané (inst.transports)
export const cleTransport = (c) => c.suivi + '|' + (c.ligne || '');
export const OPS_NOMBRE = Object.freeze(['<', '>', '<=', '>=', '=', '!=', 'entre', 'change']);
export const OPS_CHOIX = Object.freeze(['=', '!=', 'parmi', 'change']);
export const OPS_TEXTE = Object.freeze(['=', '!=', 'contient', 'change']);
export const OPS_BOOLEEN = Object.freeze(['=', 'change']);
export const TYPES_ACTION = Object.freeze(['capacite', 'lumieres', 'piece', 'tout_off', 'scene', 'scene_hub', 'animation', 'delai', 'automatisation', 'bandeau', 'notification']);

const err = (m) => new HttpError(400, m);
const nombre = (v) => typeof v === 'number' && Number.isFinite(v);
const entier = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
const texte = (v, n) => typeof v === 'string' && v.trim().length >= 1 && [...v.trim()].length <= n && !/[\u0000-\u001f\u007f]/.test(v);
const minutes = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));

// Type de comparaison d'une capacité (référentiel) : nombre, booleen, choix, texte ; plage : nombre sur sa partie bas ou haut ; couleur et aucune : pas de condition
export function typeCondition(cap) {
  const d = definition(cap);
  if (!d || secrete(cap) || privee(cap)) return null;
  if (['nombre', 'booleen', 'choix', 'texte'].includes(d.type)) return d.type;
  if (d.type === 'plage') return 'plage';
  return null;
}
// Étape auto-clair-sombre (demande du 23/12) : une mesure générique (et une capacité enveloppée) peut porter un état en texte (« Dernier état d'illumination » : Light / Dark) ;
// -> null (nombre, comme avant) | {type: 'choix', options} (options déclarées par la source, ou paire connue écrite comme la source l'écrit) | {type: 'texte'}
const MOTS = Object.freeze({ light: 'Clair', dark: 'Sombre' }); // mêmes mots que public/historique.js
const mot = (x) => (Object.hasOwn(MOTS, String(x).toLowerCase()) ? MOTS[String(x).toLowerCase()] : null);
export function formeTexte(k) {
  if (!k || !(k.cap === 'mesure' || ENVELOPPES.includes(k.cap))) return null;
  if (Array.isArray(k.options) && k.options.length) return { type: 'choix', options: k.options.map((o) => ({ code: String(o.code), libelle: mot(o.code) || String(o.libelle || o.code) })) };
  if (typeof k.valeur !== 'string' || !k.valeur) return null;
  if (!mot(k.valeur)) return { type: 'texte' };
  const v = k.valeur, casse = (m) => (v === v.toLowerCase() ? m : v === v.toUpperCase() ? m.toUpperCase() : m[0].toUpperCase() + m.slice(1));
  return { type: 'choix', options: Object.keys(MOTS).map((m) => ({ code: casse(m), libelle: MOTS[m] })) };
}
// Type d'une comparaison d'équipement : celui de la capacité, sauf une valeur en texte sur une mesure générique ou enveloppée
const enTexte = (c) => typeof c.valeur === 'string' || (Array.isArray(c.valeur) && c.valeur.length > 0 && c.valeur.every((v) => typeof v === 'string'));
const typeCompare = (c, t) => ((c.cap === 'mesure' || ENVELOPPES.includes(c.cap)) && enTexte(c) ? (c.op === 'parmi' ? 'choix' : 'texte') : t === 'plage' ? 'nombre' : t);
const opsDe = (t) => (t === 'booleen' ? OPS_BOOLEEN : t === 'choix' ? OPS_CHOIX : t === 'texte' ? OPS_TEXTE : OPS_NOMBRE);

// Comparaison d'une condition (op, valeur, retour) selon son type ; rend la forme gardée
function comparaison(c, t, o) {
  const ops = opsDe(t);
  if (!ops.includes(c.op)) throw err('Opérateur invalide.');
  o.op = c.op;
  if (c.op === 'change') return o;
  if (t === 'booleen') { if (typeof c.valeur !== 'boolean') throw err('Valeur attendue : ON ou OFF.'); o.valeur = c.valeur; return o; }
  if (t === 'choix' || t === 'texte') {
    if (c.op === 'parmi') {
      if (!Array.isArray(c.valeur) || !c.valeur.length || c.valeur.length > LIMITES.parmi || !c.valeur.every((v) => texte(v, 64))) throw err('Liste de valeurs invalide.');
      o.valeur = [...new Set(c.valeur)]; return o;
    }
    if (!texte(c.valeur, 64)) throw err('Valeur invalide.');
    o.valeur = c.valeur; return o;
  }
  if (c.op === 'entre') {
    if (!Array.isArray(c.valeur) || c.valeur.length !== 2 || !c.valeur.every(nombre) || c.valeur[0] > c.valeur[1]) throw err('Plage de valeurs invalide.');
    o.valeur = [c.valeur[0], c.valeur[1]]; return o;
  }
  if (!nombre(c.valeur)) throw err('Valeur numérique attendue.');
  o.valeur = c.valeur;
  if (c.retour !== undefined && c.retour !== null) {
    // Écart de retour : « < X » reste vrai jusqu'à retour (> X) ; « > X » jusqu'à retour (< X)
    if (!nombre(c.retour) || !['<', '>', '<=', '>='].includes(c.op)) throw err('Écart de retour invalide.');
    const bas = c.op[0] === '<';
    if (bas ? c.retour <= c.valeur : c.retour >= c.valeur) throw err(bas ? 'Le retour doit être au-dessus du seuil.' : 'Le retour doit être au-dessous du seuil.');
    o.retour = c.retour;
  }
  return o;
}
const lieu = (c, o) => { if (c.lieu !== undefined) { if (typeof c.lieu !== 'string' || !ID_LIEU.test(c.lieu)) throw err('Lieu météo invalide.'); o.lieu = c.lieu; } return o; };

// Condition reçue -> forme gardée (champs connus seulement) ; HttpError 400 sinon
export function validerCondition(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) throw err('Condition invalide.');
  let o;
  switch (c.source) {
    case 'equipement': {
      if (typeof c.id !== 'string' || !ID_EQUIP.test(c.id) || typeof c.element !== 'string' || !ID_ELEMENT.test(c.element)) throw err('Appareil invalide.');
      const t = typeCondition(c.cap);
      if (!t) throw err('Cette donnée ne peut pas servir de condition.');
      o = { source: 'equipement', id: c.id, element: c.element, cap: c.cap };
      if (t === 'plage') { if (!['bas', 'haut'].includes(c.partie)) throw err('Partie de la plage attendue (bas ou haut).'); o.partie = c.partie; }
      if (c.op === 'disponible') { o.op = 'disponible'; if (typeof c.valeur !== 'boolean') throw err('Valeur attendue : oui ou non.'); o.valeur = c.valeur; break; }
      comparaison(c, typeCompare(c, t), o);
      break;
    }
    case 'meteo': {
      if (c.mesure === 'ciel') { o = lieu(c, { source: 'meteo', mesure: 'ciel' }); comparaison(c, 'choix', o); if ([].concat(o.valeur || []).some((v) => !CIELS.includes(v))) throw err('Ciel inconnu.'); break; }
      if (c.mesure === 'jour') { o = lieu(c, { source: 'meteo', mesure: 'jour' }); comparaison(c, 'booleen', o); break; }
      if (!MESURES_METEO.includes(c.mesure)) throw err('Mesure météo inconnue.');
      if (c.mesure === 'lux' && c.lieu !== undefined) throw err('La luminosité vient seulement des stations de la maison.');
      o = lieu(c, { source: 'meteo', mesure: c.mesure });
      comparaison(c, 'nombre', o);
      break;
    }
    case 'prevision': {
      if (!PREVISIONS.includes(c.mesure)) throw err('Prévision inconnue.');
      o = lieu(c, { source: 'prevision', mesure: c.mesure });
      if (c.heures !== undefined && c.jour === undefined) { if (!entier(c.heures, 1, LIMITES.heures)) throw err('Nombre d\'heures invalide (1 à 12).'); o.heures = c.heures; }
      else if (c.jour !== undefined && c.heures === undefined) { if (c.jour !== 0 && c.jour !== 1) throw err('Jour invalide (aujourd\'hui ou demain).'); o.jour = c.jour; }
      else throw err('Horizon attendu : heures ou jour.');
      comparaison(c, 'nombre', o);
      if (o.op === 'change') throw err('Opérateur invalide.');
      break;
    }
    case 'transport': {
      if (typeof c.suivi !== 'string' || !ID_SUIVI.test(c.suivi)) throw err('Arrêt suivi invalide.');
      if (!MESURES_TRANSPORT.includes(c.mesure)) throw err('Mesure des transports inconnue.');
      o = { source: 'transport', suivi: c.suivi, mesure: c.mesure };
      if (c.ligne !== undefined && c.ligne !== null) { if (!texte(c.ligne, 120)) throw err('Ligne invalide.'); o.ligne = c.ligne; }
      comparaison(c, 'nombre', o);
      if (o.op === 'change') throw err('Opérateur invalide.');
      break;
    }
    case 'heure': {
      if (typeof c.a !== 'string' || !HEURE.test(c.a)) throw err('Heure invalide (HH:MM).');
      o = { source: 'heure', a: c.a };
      break;
    }
    case 'soleil': {
      if (c.etat !== undefined) { if (!['jour', 'nuit'].includes(c.etat) || c.evenement !== undefined) throw err('État du soleil invalide.'); o = lieu(c, { source: 'soleil', etat: c.etat }); break; }
      if (!['lever', 'coucher'].includes(c.evenement)) throw err('Lever ou coucher attendu.');
      const d = c.decalage === undefined ? 0 : c.decalage;
      if (!entier(d, -LIMITES.decalage, LIMITES.decalage)) throw err('Décalage invalide (-180 à 180 min).');
      o = lieu(c, { source: 'soleil', evenement: c.evenement, decalage: d });
      break;
    }
    case 'domowa': {
      if (!DOMOWA.includes(c.quoi) || typeof c.valeur !== 'boolean') throw err('État de Domowa invalide.');
      o = { source: 'domowa', quoi: c.quoi, op: '=', valeur: c.valeur };
      break;
    }
    default: throw err('Source de condition inconnue.');
  }
  if (c.depuis !== undefined && c.depuis !== null && c.depuis !== 0) {
    if (!entier(c.depuis, 60, LIMITES.depuis) || ['heure', 'soleil'].includes(o.source) && o.evenement !== undefined || o.source === 'heure' || o.op === 'change') throw err('Durée « depuis » invalide (1 min à 24 h, pas pour un instant ni un changement).');
    o.depuis = c.depuis;
  }
  return o;
}

// Action reçue -> forme gardée ; la capacité visée est revérifiée à l'exécution (descripteur du moment)
export function validerAction(a) {
  if (!a || typeof a !== 'object' || Array.isArray(a) || !TYPES_ACTION.includes(a.type)) throw err('Action invalide.');
  switch (a.type) {
    case 'capacite':
      if (typeof a.id !== 'string' || !ID_EQUIP.test(a.id) || typeof a.element !== 'string' || !ID_ELEMENT.test(a.element) || !definition(a.cap) || secrete(a.cap)) throw err('Commande invalide.');
      if (reservee({ cap: a.cap })) throw err('Commande de sécurité : jamais dans une automatisation.');
      if (a.valeur === undefined || (typeof a.valeur === 'object' && a.valeur !== null && JSON.stringify(a.valeur).length > 200)) throw err('Valeur de commande invalide.');
      return { type: 'capacite', id: a.id, element: a.element, cap: a.cap, valeur: a.valeur };
    case 'lumieres': {
      if (!Array.isArray(a.ids) || !a.ids.length || a.ids.length > LIMITES.ids || !a.ids.every((i) => typeof i === 'string' && ID_RE.test(i))) throw err('Liste de lumières invalide.');
      const set = reglage(a.set);
      if (!Object.keys(set).length) throw err('Réglage des lumières vide.');
      return { type: 'lumieres', ids: [...new Set(a.ids)], set };
    }
    case 'piece':
      if (typeof a.piece !== 'string' || !ID_RE.test(a.piece) || typeof a.on !== 'boolean') throw err('Pièce invalide.');
      return { type: 'piece', piece: a.piece, on: a.on };
    case 'tout_off': return { type: 'tout_off' };
    case 'scene':
      if (typeof a.id !== 'string' || !/^[a-z0-9]{1,20}$/.test(a.id)) throw err('Scène invalide.');
      return { type: 'scene', id: a.id };
    case 'scene_hub':
      if (typeof a.id !== 'string' || !ID_EQUIP.test(a.id)) throw err('Scène du hub invalide.');
      return { type: 'scene_hub', id: a.id };
    case 'animation':
      if (typeof a.id !== 'string' || !/^[a-z0-9]{1,20}$/.test(a.id) || typeof a.marche !== 'boolean') throw err('Animation invalide.');
      return { type: 'animation', id: a.id, marche: a.marche };
    case 'delai':
      if (!entier(a.s, 1, LIMITES.delai)) throw err('Délai invalide (1 s à 5 h).');
      return { type: 'delai', s: a.s };
    case 'automatisation':
      if (typeof a.id !== 'string' || !ID_REGLE.test(a.id) || typeof a.actif !== 'boolean') throw err('Automatisation visée invalide.');
      return { type: 'automatisation', id: a.id, actif: a.actif };
    case 'bandeau':
      if (!texte(a.texte, LIMITES.texte)) throw err('Message du bandeau : 1 à 120 caractères.');
      return { type: 'bandeau', texte: a.texte.trim() };
    case 'notification': // étape notif-auto : reçue par l'application Android (règle « Notifications » de android/CLAUDE.md)
      if (!texte(a.texte, LIMITES.texte)) throw err('Message de la notification : 1 à 120 caractères.');
      return { type: 'notification', texte: a.texte.trim() };
  }
  throw err('Action invalide.');
}

const liste = (l, n, f, vide) => {
  if (l === undefined && vide) return [];
  if (!Array.isArray(l) || (!vide && !l.length) || l.length > n) throw err(vide ? 'Liste d\'actions invalide.' : 'Au moins une condition et une action sont nécessaires.');
  return l.map(f);
};
// Règle reçue -> forme gardée (id et dates posés par l'appelant)
export function valider(r) {
  if (!r || typeof r !== 'object' || Array.isArray(r)) throw err('Automatisation attendue.');
  if (!texte(r.nom, LIMITES.nom)) throw err('Le nom doit faire 1 à 40 caractères.');
  const quand = validerQuand(r.quand, 1);
  const conditions = feuilles(quand);
  if (!conditions.length || conditions.length > LIMITES.conditions) throw err('1 à ' + LIMITES.conditions + ' conditions.');
  const alors = liste(r.alors, LIMITES.actions, validerAction, false);
  const sinon = liste(r.sinon, LIMITES.actions, validerAction, true);
  const o = { nom: r.nom.trim(), actif: r.actif !== false, quand, alors };
  if (sinon.length) o.sinon = sinon;
  // Pendant : un créneau (champ plage, forme d'avant) ou plusieurs (plages, étape auto-creneaux, demande du 18/12 : « plusieurs plages sur une même journée,
  // différentes selon les jours ») ; la règle est active dès qu'un créneau est ouvert. Un seul créneau est toujours écrit dans plage (lisible par une version précédente).
  if (r.plage != null && r.plages != null) throw err('Plage et plages : l\'un ou l\'autre.');
  const lp = r.plages != null ? r.plages : r.plage != null ? [r.plage] : [];
  if (!Array.isArray(lp) || lp.length > LIMITES.creneaux) throw err('Pendant : ' + LIMITES.creneaux + ' créneaux au plus.');
  const cr = lp.map(validerPlage).filter((g) => Object.keys(g).length);
  if (cr.length === 1) o.plage = cr[0]; else if (cr.length > 1) o.plages = cr;
  const repos = r.repos === undefined ? LIMITES.reposDefaut : r.repos;
  if (!entier(repos, LIMITES.reposMin, LIMITES.repos)) throw err('Repos invalide (10 s à 24 h).');
  o.repos = repos;
  o.execution = r.execution === 'redemarrer' ? 'redemarrer' : 'unique';
  if (r.execution !== undefined && !['unique', 'redemarrer'].includes(r.execution)) throw err('Mode d\'exécution invalide.');
  // Contre les boucles (règle de Tuya) : un appareil n'est jamais à la fois condition et action d'une même règle
  const vus = new Set(), elements = new Set();
  for (const c of conditions) if (c.source === 'equipement') { vus.add(c.id); elements.add(c.element); }
  for (const a of alors.concat(sinon)) {
    if (a.type === 'capacite' && vus.has(a.id)) throw err('Un appareil ne peut pas être à la fois condition et action.');
    if (a.type === 'lumieres' && a.ids.some((i) => elements.has(i))) throw err('Un appareil ne peut pas être à la fois condition et action.');
  }
  return o;
}
// Valeur d'une action capacité contre le descripteur actuel (enregistrement ou exécution) ; refus d'une commande réservée (sécurité, sensible)
export function validerContre(descripteur, a) {
  if (!descripteur || descripteur.ecriture !== true) throw err('Commande indisponible.');
  if (reservee(descripteur)) throw err('Commande de sécurité : jamais dans une automatisation.');
  return validerValeur(descripteur, a.valeur);
}

// Capacité d'un équipement (absorbées comprises : consigne avec sa mesure, ON/OFF tenu par un mode)
export function capaciteDe(e, element, cap) {
  const cherche = (l) => {
    for (const k of Array.isArray(l) ? l : []) {
      if (!k || typeof k !== 'object') continue;
      if (k.element === element && k.cap === cap) return k;
      const s = cherche(k.absorbees);
      if (s) return s;
    }
    return null;
  };
  return cherche(e && e.capacites);
}
// Minute du jour d'un texte « AAAA-MM-JJTHH:MM » (heure locale du lieu, Open-Meteo timezone=auto) ; null sinon
const minuteDe = (t) => (typeof t === 'string' && /T\d\d:\d\d/.test(t) ? minutes(t.slice(11, 16)) : null);
const meteoDe = (inst, c) => (c.lieu ? (inst.lieux || {})[c.lieu] : inst.meteo) || null;
const jourIso = (d) => ((d.getDay() + 6) % 7) + 1; // 1 lundi … 7 dimanche
const minuteLocale = (d) => d.getHours() * 60 + d.getMinutes();
const dateLocale = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

// Valeur courante d'une condition dans l'instantané -> valeur, ou undefined (inconnue : source absente, en panne, indisponible)
// inst = {equipements: Map id -> équipement composé, meteo: résultat de meteo() .meteo | null, lieux: {id: .meteo | null}, internet: {etat}, pannes: [..], animations: bool,
//   transports: {cleTransport(c): minutes | undefined}}
export function valeurDe(c, inst, maintenant) {
  switch (c.source) {
    case 'equipement': {
      const e = inst.equipements && inst.equipements.get(c.id);
      if (c.op === 'disponible') return !!e && e.joignable !== false && (capaciteDe(e, c.element, c.cap) || {}).disponible !== false;
      if (!e || e.joignable === false) return undefined;
      const k = capaciteDe(e, c.element, c.cap);
      if (!k || k.disponible === false || k.lecture === false) return undefined;
      const v = c.partie ? (k.valeur && typeof k.valeur === 'object' ? k.valeur[c.partie] : undefined) : k.valeur;
      return v === null || v === undefined ? undefined : v;
    }
    case 'meteo': {
      const m = meteoDe(inst, c);
      if (!m) return undefined;
      if (c.mesure === 'ciel') return m.ciel && typeof m.ciel.icone === 'string' ? m.ciel.icone : undefined;
      if (c.mesure === 'jour') return typeof m.jour === 'boolean' ? m.jour : undefined;
      const x = m.actuel && m.actuel[c.mesure];
      return x && nombre(x.valeur) ? x.valeur : undefined;
    }
    case 'prevision': {
      const m = meteoDe(inst, c);
      if (!m) return undefined;
      const champ = c.mesure === 'pluie_prob' ? 'pluie_prob' : c.mesure === 'temperature_max' ? 'max' : 'min';
      if (c.jour !== undefined) {
        const j = (m.jours || [])[c.jour];
        const v = j && j[champ];
        return nombre(v) ? v : undefined;
      }
      const hs = (m.heures || []).slice(0, c.heures).map((h) => (c.mesure === 'pluie_prob' ? h.pluie_prob : h.temperature)).filter(nombre);
      if (hs.length < c.heures) return undefined;
      return c.mesure === 'temperature_min' ? Math.min(...hs) : Math.max(...hs);
    }
    case 'transport': { const v = (inst.transports || {})[cleTransport(c)]; return nombre(v) ? v : undefined; }
    case 'heure': return minuteLocale(maintenant) === minutes(c.a);
    case 'soleil': {
      const m = meteoDe(inst, c), aujourdhui = dateLocale(maintenant);
      const j = ((m && m.jours) || []).find((x) => x && x.date === aujourdhui);
      const lever = j && minuteDe(j.lever), coucher = j && minuteDe(j.coucher), t = minuteLocale(maintenant);
      if (lever === null || coucher === null || lever === undefined || coucher === undefined) return undefined;
      if (c.etat) return c.etat === 'jour' ? t >= lever && t < coucher : t < lever || t >= coucher;
      return t === (c.evenement === 'lever' ? lever : coucher) + c.decalage;
    }
    case 'domowa':
      if (c.quoi === 'source_panne') return Array.isArray(inst.pannes) ? inst.pannes.length > 0 : undefined;
      if (c.quoi === 'meteo_panne') return inst.internet ? inst.internet.etat === 'panne' : undefined;
      if (c.quoi === 'animation_en_cours') return typeof inst.animations === 'boolean' ? inst.animations : undefined;
  }
  return undefined;
}
const egal = (a, b) => (a === b) || (typeof a === 'object' && a !== null && JSON.stringify(a) === JSON.stringify(b));

// Comparaison brute (sans « depuis ») ; mc : mémoire de la condition {precedent, vraie, connu} -> true | false | null (inconnue)
export function comparer(c, v, mc) {
  if (c.op === 'change') {
    if (v === undefined) return null;
    const ch = mc.connu === true && !egal(mc.precedent, v);
    mc.precedent = v; mc.connu = true;
    return ch;
  }
  if (c.source === 'heure' || (c.source === 'soleil' && c.evenement)) return typeof v === 'boolean' ? v : null;
  if (v === undefined) return null;
  let r;
  switch (c.op) {
    case undefined: case '=': r = egal(v, c.valeur); break;
    case 'disponible': r = v === c.valeur; break;
    case '!=': r = !egal(v, c.valeur); break;
    case 'parmi': r = c.valeur.includes(v); break;
    case 'contient': r = typeof v === 'string' && v.toLowerCase().includes(String(c.valeur).toLowerCase()); break;
    case 'entre': r = nombre(v) && v >= c.valeur[0] && v <= c.valeur[1]; break;
    case '<': case '<=': case '>': case '>=': {
      if (!nombre(v)) return null;
      const seuil = (op, s) => (op === '<' ? v < s : op === '<=' ? v <= s : op === '>' ? v > s : v >= s);
      r = seuil(c.op, c.valeur);
      // Écart de retour : déjà vraie, elle le reste tant que la valeur n'a pas franchi le retour
      if (!r && c.retour !== undefined && mc.vraie === true) r = c.op[0] === '<' ? v < c.retour : v > c.retour;
      break;
    }
    default: return null;
  }
  mc.vraie = r;
  return r;
}
// Condition complète : comparaison puis « depuis » (vraie sans interruption depuis N s ; à la première vue, l'heure de départ est maintenant : jamais d'heure inventée)
export function evaluerCondition(c, inst, mc, t, maintenant) {
  const v = valeurDe(c, inst, maintenant);
  const r = comparer(c, v, mc);
  mc.valeur = v;
  if (!c.depuis) return r;
  if (r !== true) { mc.vraieDepuis = null; return r; }
  if (!nombre(mc.vraieDepuis)) mc.vraieDepuis = t;
  return t - mc.vraieDepuis >= c.depuis * 1000;
}
// Plage d'activité ouverte ? (jours 1-7, de/a : plage qui peut passer minuit, « a » exclu)
export function plageOuverte(p, maintenant) {
  if (!p) return true;
  const t = minuteLocale(maintenant);
  let jour = jourIso(maintenant);
  if (p.de && p.a) {
    const de = minutes(p.de), a = minutes(p.a);
    if (de < a) { if (t < de || t >= a) return false; }
    else {
      if (t >= a && t < de) return false;
      if (t < a) jour = jour === 1 ? 7 : jour - 1; // après minuit : la plage appartient au jour où elle a commencé
    }
  }
  return !p.jours || p.jours.includes(jour);
}
// Si : groupe {mode: 'tous' (ET) | 'un' (OU), conditions: [condition | {groupe: groupe}]} (demande du 18/12 : « Si (A ou B) et (C ou (D et E)) ») ;
// PROFONDEUR niveaux au plus (le Si compris), 1 élément au moins par groupe ; feuilles() : les conditions dans l'ordre de lecture (mémoire du moteur, Tester).
// Règle sans groupe : forme d'avant inchangée (une version précédente la lit telle quelle).
export const PROFONDEUR = 3;
function validerPlage(p) {
  const g = {};
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw err('Plage invalide.');
  if (p.jours !== undefined) {
    if (!Array.isArray(p.jours) || !p.jours.length || !p.jours.every((j) => entier(j, 1, 7))) throw err('Jours invalides (1 lundi à 7 dimanche).');
    g.jours = [...new Set(p.jours)].sort();
  }
  if (p.de !== undefined || p.a !== undefined) {
    if (typeof p.de !== 'string' || !HEURE.test(p.de) || typeof p.a !== 'string' || !HEURE.test(p.a) || p.de === p.a) throw err('Horaires de la plage invalides.');
    g.de = p.de; g.a = p.a;
  }
  return g;
}
// Règle active maintenant d'après « Pendant » (aucun créneau : toujours)
export const pendantOuvert = (r, maintenant) => (r.plages ? r.plages.some((p) => plageOuverte(p, maintenant)) : plageOuverte(r.plage, maintenant));
export function validerQuand(q, niveau) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) throw err('Conditions attendues.');
  if (!['tous', 'un'].includes(q.mode)) throw err('Choisissez ET ou OU.');
  if (!Array.isArray(q.conditions) || !q.conditions.length || q.conditions.length > LIMITES.conditions) throw err('Au moins une condition et une action sont nécessaires.');
  return { mode: q.mode, conditions: q.conditions.map((x) => {
    if (x && typeof x === 'object' && x.groupe !== undefined) {
      if (niveau >= PROFONDEUR) throw err('Trois niveaux de groupes au plus.');
      return { groupe: validerQuand(x.groupe, niveau + 1) };
    }
    return validerCondition(x);
  }) };
}
export const feuilles = (q) => q.conditions.flatMap((x) => (x && x.groupe ? feuilles(x.groupe) : [x]));
// Résultat d'un groupe d'après les résultats de ses feuilles (rs, dans l'ordre de feuilles()) ; i : position courante
export function evaluerQuand(q, rs, i = { n: 0 }) {
  return combiner(q.mode, q.conditions.map((x) => (x && x.groupe ? evaluerQuand(x.groupe, rs, i) : rs[i.n++])));
}
// Combinaison : tous (un faux -> faux, sinon une inconnue -> inconnue) ; un (un vrai -> vrai, sinon une inconnue -> inconnue)
export function combiner(mode, rs) {
  if (mode === 'tous') return rs.includes(false) ? false : rs.includes(null) ? null : true;
  return rs.includes(true) ? true : rs.includes(null) ? null : false;
}
// Évaluation d'une règle (pure, mémoire m modifiée) : m = {conditions: [mc], resultat: true | false | null | undefined (référence à fixer), dernier: ms}
// -> {resultat, conditions: [true|false|null], declencher: 'alors' | 'sinon' | null, motif?}
// Front : faux -> vrai = « Alors » (plage ouverte, repos écoulé) ; vrai -> faux = « Sinon » s'il existe ; inconnue : jamais de front, et la valeur suivante refixe la référence
// (redémarrage, retour d'une source : rien n'est déclenché pour un état déjà là).
export function evaluerRegle(r, inst, m, t, maintenant) {
  if (!Array.isArray(m.conditions)) m.conditions = [];
  const rs = feuilles(r.quand).map((c, i) => evaluerCondition(c, inst, m.conditions[i] || (m.conditions[i] = {}), t, maintenant));
  let res = evaluerQuand(r.quand, rs);
  if (res === true && !pendantOuvert(r, maintenant)) res = false;
  const prec = m.resultat;
  m.resultat = res;
  let declencher = null, motif;
  if (prec === true || prec === false) {
    if (prec === false && res === true) {
      if (nombre(m.dernier) && t - m.dernier < r.repos * 1000) motif = 'repos';
      else { declencher = 'alors'; m.dernier = t; }
    } else if (prec === true && res === false && Array.isArray(r.sinon) && r.sinon.length) declencher = 'sinon';
  }
  return { resultat: res, conditions: rs, declencher, ...(motif ? { motif } : {}) };
}
// Emballement : plus de MAX déclenchements dans FENETRE ms -> la règle est suspendue (réactivée par l'utilisateur)
export const EMBALLEMENT = Object.freeze({ max: 10, fenetre: 10 * 60000 });
export function emballee(historique, t) {
  const l = (historique || []).filter((x) => t - x < EMBALLEMENT.fenetre);
  return { liste: l, emballee: l.length > EMBALLEMENT.max };
}
// Pour le contrôle à l'enregistrement : capacités qu'une action peut écrire (écrivable, ni réservée, ni secrète)
export const ecrivable = (k) => !!(k && k.ecriture === true && k.disponible !== false && !reservee(k) && !k.secret && !secrete(k.cap));
export const lisible = (k) => !!(k && k.lecture !== false && typeCondition(k.cap) && !k.secret && !k.prive);
// FIN
