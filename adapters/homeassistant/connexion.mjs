// @zone homeassistant | Connexion a Home Assistant : adresse et port (donnees/homeassistant.json, sans secret), jeton d'acces longue duree (donnees/homeassistant-token.txt, 600, jamais renvoye ni journalise), requetes de l'API REST en liste fermee (GET : obtenir ; POST d'une action de ACTIONS : envoyer, jamais renvoyee), deconnexion, traduction des erreurs.
// HTTP local seulement (choix de l'utilisateur, V2.0 ; exception ecrite dans CLAUDE.md « Home Assistant ») : adresse IPv4 privee (core/reseau.mjs, privee), aucune redirection suivie,
// reponse JSON de 8 Mo au plus, delai borne, sans connexion persistante. En-tetes : Authorization: Bearer <jeton> (documentation REST de Home Assistant). Erreurs : codes HA_* sans message
// d'origine (jamais e.message : il peut porter l'adresse).
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { HttpError } from '../../core/http.mjs';
import { DONNEES, lireStrict, signalerIllisible, ecrireJson, ecrireSecret, log } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';

const JETON = path.join(DONNEES, 'homeassistant-token.txt');
const FICHIER = 'homeassistant.json'; // { adresse, port, appaire_le?, deconnecte_le? } : sans secret
export const PORT_DEFAUT = 8123;
const MAX = 8 * 1024 * 1024;
export const portValide = (p) => Number.isInteger(p) && p >= 1 && p <= 65535;
export const jetonValide = (j) => typeof j === 'string' && /^[\x21-\x7e]{20,4096}$/.test(j);
export const erreurCode = (code, extra) => Object.assign(new Error(code), { code }, extra || {});

export function lire() {
  const f = path.join(DONNEES, FICHIER);
  if (!fs.existsSync(f)) return { adresse: null, port: PORT_DEFAUT, illisible: false, deconnecte_le: null };
  const r = lireStrict(FICHIER), j = r.etat === 'ok' ? r.valeur : null; // V2.3 etape donnees-durables : illisible journalise une fois
  if (!j || typeof j !== 'object' || !privee(j.adresse)) return { adresse: null, port: PORT_DEFAUT, illisible: true, deconnecte_le: null };
  return { adresse: j.adresse, port: portValide(j.port) ? j.port : PORT_DEFAUT, illisible: false, deconnecte_le: typeof j.deconnecte_le === 'string' ? j.deconnecte_le : null };
}
export const jetonPresent = () => fs.existsSync(JETON);
// non_configure : aucune adresse ni jeton ; deconnecte : deconnexion demandee, jeton efface ; pret : sinon.
export function etatLocal() {
  const c = lire();
  if (!c.adresse && !c.illisible && !jetonPresent()) return 'non_configure';
  if (c.deconnecte_le && !jetonPresent()) return 'deconnecte';
  return 'pret';
}
// Adresse, port et jeton relus a chaque appel (aussi pour le registre WebSocket, registre.mjs) ; sans jeton : erreur, aucune requete.
export function cible() {
  const c = lire();
  if (!c.adresse) throw erreurCode(c.illisible ? 'HA_ADRESSE' : 'HA_NON_CONFIGURE');
  let jeton;
  try { jeton = fs.readFileSync(JETON, 'utf8').trim(); } catch (e) { throw erreurCode(e.code === 'ENOENT' && c.deconnecte_le ? 'HA_DECONNECTE' : 'HA_JETON_ABSENT'); }
  return { adresse: c.adresse, port: c.port, jeton };
}

// Chemins permis (listes fermees) : GET /api/config, /api/states, /api/states/<light|switch>.<objet>, /api/history/period/<debut> (historique.mjs) ; POST (V2.0 etape 3, documentation REST : corps = donnees de l'action,
// entity_id compris ; reponse = etats changes ; 400 si donnees invalides, 500 si l'action echoue) : une action par ligne, jamais de joker (V2.0 : lumieres et prises ; V2.2 ha-ecriture :
// ecriture generique, ecriture.mjs ; chaque action lue dans le code de Home Assistant avant d'etre ajoutee).
// Domaines dont l'historique se lit (DOMAINES de modele.mjs, moins les actions, textes et dates)
export const SUIVIS = Object.freeze(['light', 'switch', 'climate', 'water_heater', 'humidifier', 'fan', 'cover', 'valve', 'lock', 'alarm_control_panel', 'siren', 'media_player', 'remote', 'vacuum', 'lawn_mower',
  'number', 'select', 'input_boolean', 'input_number', 'input_select', 'sensor', 'binary_sensor', 'air_quality', 'device_tracker', 'person']);
const CHEMINS = [/^\/api\/config$/, /^\/api\/states$/, /^\/api\/states\/(light|switch)\.[a-z0-9_]{1,70}$/,
  // historique (historique.mjs) : une entite d'un domaine integre, etats reduits, ou avec attributs (luminosite, consigne...)
  new RegExp('^/api/history/period/[0-9TZ:.-]{20,24}\\?filter_entity_id=(' + SUIVIS.join('|') + ')\\.[a-z0-9_]{1,70}&end_time=[0-9TZ%A.-]{20,30}&(minimal_response&no_attributes|significant_changes_only=0)$')];
export const ACTIONS = Object.freeze([
  '/api/services/light/turn_on', '/api/services/light/turn_off',
  '/api/services/switch/turn_on', '/api/services/switch/turn_off',
  '/api/services/input_boolean/turn_on', '/api/services/input_boolean/turn_off',
  '/api/services/number/set_value', '/api/services/input_number/set_value',
  '/api/services/select/select_option', '/api/services/input_select/select_option',
  '/api/services/text/set_value', '/api/services/input_text/set_value',
  '/api/services/date/set_value', '/api/services/time/set_value', '/api/services/datetime/set_value',
  '/api/services/button/press', '/api/services/input_button/press',
  '/api/services/scene/turn_on', '/api/services/script/turn_on',
  '/api/services/update/install',
  // V2.2 ha-climat
  '/api/services/climate/turn_on', '/api/services/climate/turn_off', '/api/services/climate/set_hvac_mode', '/api/services/climate/set_temperature',
  '/api/services/climate/set_humidity', '/api/services/climate/set_fan_mode', '/api/services/climate/set_preset_mode', '/api/services/climate/set_swing_mode',
  '/api/services/water_heater/turn_on', '/api/services/water_heater/turn_off', '/api/services/water_heater/set_operation_mode', '/api/services/water_heater/set_temperature',
  '/api/services/water_heater/set_away_mode',
  '/api/services/humidifier/turn_on', '/api/services/humidifier/turn_off', '/api/services/humidifier/set_humidity', '/api/services/humidifier/set_mode',
  '/api/services/fan/turn_on', '/api/services/fan/turn_off', '/api/services/fan/set_percentage', '/api/services/fan/oscillate', '/api/services/fan/set_direction',
  '/api/services/fan/set_preset_mode',
  // V2.2 ha-ouvrants
  '/api/services/cover/open_cover', '/api/services/cover/close_cover', '/api/services/cover/stop_cover', '/api/services/cover/set_cover_position',
  '/api/services/cover/set_cover_tilt_position',
  '/api/services/valve/open_valve', '/api/services/valve/close_valve', '/api/services/valve/stop_valve', '/api/services/valve/set_valve_position',
  '/api/services/lock/lock', '/api/services/lock/unlock',
  '/api/services/alarm_control_panel/alarm_disarm', '/api/services/alarm_control_panel/alarm_arm_home', '/api/services/alarm_control_panel/alarm_arm_away',
  '/api/services/alarm_control_panel/alarm_arm_night', '/api/services/alarm_control_panel/alarm_arm_vacation', '/api/services/alarm_control_panel/alarm_arm_custom_bypass',
  '/api/services/siren/turn_on', '/api/services/siren/turn_off',
  // V2.2 ha-media-robots
  '/api/services/media_player/turn_on', '/api/services/media_player/turn_off', '/api/services/media_player/media_play', '/api/services/media_player/media_pause',
  '/api/services/media_player/media_stop', '/api/services/media_player/media_next_track', '/api/services/media_player/media_previous_track',
  '/api/services/media_player/volume_set', '/api/services/media_player/volume_mute', '/api/services/media_player/select_source', '/api/services/media_player/select_sound_mode',
  '/api/services/media_player/repeat_set', '/api/services/media_player/shuffle_set',
  '/api/services/remote/turn_on', '/api/services/remote/turn_off',
  '/api/services/vacuum/start', '/api/services/vacuum/pause', '/api/services/vacuum/stop', '/api/services/vacuum/return_to_base', '/api/services/vacuum/clean_spot',
  '/api/services/vacuum/locate', '/api/services/vacuum/set_fan_speed',
  '/api/services/lawn_mower/start_mowing', '/api/services/lawn_mower/pause', '/api/services/lawn_mower/dock',
]);
// V2.6 etape scenes-dans-hub : creer une scene (scenes.mjs) ; identifiant = heure en ms, comme l'editeur de Home Assistant ; seule ecriture REST hors actions
export const SCENE_CONFIG = /^\/api\/config\/scene\/config\/\d{13}$/;
// Etape type-hub (types.mjs, code de HA components/config/config_entries.py lu le 24/12/2026, require_admin) : dialogue de configuration (ouvrir, repondre, annuler) et suppression d'une entree
const CONFIG = { POST: /^\/api\/config\/config_entries\/flow(\/[A-Za-z0-9_-]{1,64})?$/, DELETE: /^\/api\/config\/config_entries\/(flow|entry)\/[A-Za-z0-9_-]{1,64}$/ };
// GET vers une adresse donnee (appairage) ou celle du fichier ; -> JSON. Codes : HA_RESEAU, HA_DELAI, HA_JETON (401, 403), HA_REDIRECTION (3xx), HA_HTTP (autre statut, statut),
// HA_REPONSE (pas du JSON), HA_TROP (plus de 8 Mo).
export const obtenir = (chemin, opts = {}) => demande('GET', chemin, null, opts);
// POST d'une action (une seule fois : aucune connexion gardee, aucun renvoi, meme sur delai depasse : resultat inconnu, l'appelant relit). Statut hors 2xx : HA_REFUS (statut).
// Corps de la reponse ignore (seul le statut compte) ; 10 s au plus (Home Assistant repond quand l'action est faite).
export const envoyer = (chemin, corps, opts = {}) => demande('POST', chemin, corps, Object.assign({ delai: 10000 }, opts));
// Reponse lue en JSON ; 401 : jeton accepte en lecture mais non administrateur ; jamais renvoyee
export const configurer = (methode, chemin, corps) => demande(methode, chemin, corps, { delai: 10000, configuration: true }).catch((e) => { throw e && e.code === 'HA_JETON' ? erreurCode('HA_ADMIN') : e && e.code === 'HA_REFUS' && e.statut === 404 ? erreurCode('HA_TYPE') : e; });
function demande(methode, chemin, corps, { adresse, port, jeton, delai = 8000, configuration = false } = {}) {
  return new Promise((resolve, reject) => {
    let t, texte = null;
    try {
      if (configuration ? !(CONFIG[methode] && CONFIG[methode].test(chemin)) : methode === 'GET' ? !CHEMINS.some((re) => re.test(chemin)) : !(ACTIONS.includes(chemin) || SCENE_CONFIG.test(chemin))) throw erreurCode('HA_CHEMIN');
      if (methode === 'POST') texte = JSON.stringify(corps);
      t = adresse ? { adresse, port, jeton } : cible();
      if (!privee(t.adresse) || !portValide(t.port)) throw erreurCode('HA_ADRESSE');
    } catch (e) { reject(e); return; }
    let fini = false;
    const fin = (e, v) => { if (fini) return; fini = true; clearTimeout(minuteur); if (e) reject(e); else resolve(v); };
    const entetes = { Authorization: 'Bearer ' + t.jeton, Accept: 'application/json' };
    if (texte !== null) Object.assign(entetes, { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(texte) });
    const req = http.request({ host: t.adresse, port: t.port, path: chemin, method: methode, agent: false, headers: entetes }, (res) => {
      const s = res.statusCode;
      if (s >= 300 && s < 400) { res.resume(); fin(erreurCode('HA_REDIRECTION', { statut: s })); req.destroy(); return; }
      if (s === 401 || s === 403) { res.resume(); fin(erreurCode('HA_JETON', { statut: s })); return; }
      const morceaux = []; let taille = 0;
      res.on('data', (c) => { taille += c.length; if (taille > MAX) { fin(erreurCode('HA_TROP')); req.destroy(); return; } morceaux.push(c); });
      res.on('end', () => {
        if (s < 200 || s >= 300) { fin(erreurCode(methode !== 'GET' ? 'HA_REFUS' : 'HA_HTTP', { statut: s })); return; }
        if (methode === 'POST' && !configuration) { fin(null, true); return; }
        try { fin(null, JSON.parse(Buffer.concat(morceaux).toString('utf8'))); } catch (e) { fin(erreurCode('HA_REPONSE')); }
      });
      res.on('error', () => fin(erreurCode('HA_RESEAU')));
    });
    const minuteur = setTimeout(() => { fin(erreurCode('HA_DELAI')); req.destroy(); }, delai);
    req.on('error', () => fin(erreurCode('HA_RESEAU')));
    req.end(texte === null ? undefined : texte);
  });
}

// V2.3 etape donnees-durables : configuration a modifier (appairage, deconnexion) : objet du fichier ({} s'il est absent) ; illisible (vide, JSON invalide,
// autre chose qu'un objet) : refus 409 avant toute ecriture ou suppression (jeton compris), fichier jamais reecrit. Aussi verifie avant l'appairage.
const ILLISIBLE = 'Configuration de Home Assistant illisible sur le serveur (homeassistant.json) : rien n\'a été enregistré.';
export function modifiable() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return {};
  if (r.etat === 'ok' && r.valeur && typeof r.valeur === 'object' && !Array.isArray(r.valeur)) return r.valeur;
  if (r.etat === 'ok') signalerIllisible(FICHIER);
  throw new HttpError(409, ILLISIBLE);
}
// Appairage reussi (hub.mjs) : jeton ecrit par le serveur seul, 600, atomique ; adresse et port notes, deconnecte_le retire. Un echec ou une annulation ne touche a rien.
export function enregistrer(adresse, port, jeton) {
  if (!privee(adresse) || !portValide(port) || !jetonValide(jeton)) throw erreurCode('HA_JETON_FORME');
  const c = modifiable(); // avant le jeton : rien n'est ecrit si la configuration est illisible
  ecrireSecret(JETON, jeton);
  const n = Object.assign({}, c, { adresse, port, appaire_le: new Date().toISOString() });
  delete n.deconnecte_le;
  ecrireJson(FICHIER, n);
  log('homeassistant : connecte, jeton enregistre');
}
export function deconnecter() {
  const c = modifiable(); // illisible : refus, jeton garde
  try { fs.unlinkSync(JETON); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  ecrireJson(FICHIER, Object.assign({}, c, { deconnecte_le: new Date().toISOString() }));
  log('homeassistant : deconnecte (jeton efface)');
}

export function erreur(e) {
  const code = (e && e.code) || '';
  if (code === 'HA_DECONNECTE') return [409, 'Hub non connecté.'];
  if (code === 'HA_NON_CONFIGURE') return [409, 'Aucun hub configuré.'];
  if (code === 'HA_ADRESSE') return [500, 'Adresse de Home Assistant illisible (donnees/homeassistant.json).'];
  if (code === 'HA_JETON_ABSENT') return [500, 'Fichier jeton introuvable.'];
  if (code === 'HA_JETON_FORME') return [400, 'Jeton mal formé.'];
  if (code === 'HA_JETON') return [502, 'Jeton refusé par Home Assistant.'];
  if (code === 'HA_DELAI') return [504, 'Home Assistant ne répond pas (délai dépassé).'];
  if (code === 'HA_RESEAU') return [502, 'Home Assistant injoignable (adresse, port, Wi-Fi ?).'];
  if (code === 'HA_REDIRECTION') return [502, 'Home Assistant a répondu par une redirection (refusée).'];
  if (code === 'HA_HTTP') return [502, 'Réponse inattendue de Home Assistant (code ' + e.statut + ').'];
  if (code === 'HA_REFUS') return [502, e.statut ? 'Home Assistant a refusé la commande (erreur ' + e.statut + ').' : 'Home Assistant a refusé la commande.'];
  // V2.5 etape scenes-ha-nom : renommer une scene (registre.mjs, renommerEntite)
  if (code === 'HA_HORS_REGISTRE') return [409, 'Cette scène n\'a pas d\'identifiant unique dans Home Assistant : renommez-la dans Home Assistant.'];
  if (code === 'HA_APPAREIL_ABSENT') return [404, 'Appareil introuvable dans le registre de Home Assistant.'];
  if (code === 'HA_ADMIN') return [502, 'Home Assistant refuse : le jeton doit être celui d\'un utilisateur administrateur.'];
  if (code === 'HA_SCENES') return [502, 'Home Assistant ne propose pas son éditeur de scènes (« default_config: » absent de configuration.yaml ?).'];
  if (code === 'HA_ENTITE') return [409, 'Appareil introuvable dans le registre de Home Assistant : son type ne peut pas y être changé.'];
  if (code === 'HA_TYPE') return [502, 'Home Assistant ne trouve pas ce changement de type (déjà modifié, ou intégration « switch_as_x » absente).'];
  if (code === 'HA_ZONE') return [409, 'Home Assistant refuse de changer la zone de cet appareil.'];
  if (code === 'HA_ZONE_ENTITE') return [409, 'Cet appareil n\'a pas d\'identifiant unique dans Home Assistant : il ne peut pas y être rangé dans une zone.'];
  if (code === 'HA_ZONE_NOM') return [409, 'Home Assistant refuse ce nom de zone (déjà pris ?).'];
  if (code === 'HA_ZONE_ABSENTE') return [404, 'Zone introuvable dans Home Assistant.'];
  if (code === 'HA_WEBSOCKET') return [501, 'Modifier le registre de Home Assistant demande Node 22 sur cet appareil.'];
  if (code === 'HA_REPONSE') return [502, 'Réponse illisible : est-ce bien Home Assistant ?'];
  if (code === 'HA_TROP') return [502, 'Réponse de Home Assistant trop volumineuse.'];
  if (code === 'HA_CHEMIN') return [500, 'Chemin refusé.'];
  return null;
}
// FIN
