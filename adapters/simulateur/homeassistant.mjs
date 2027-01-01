// @zone source-simulee | Home Assistant simulé (V2.3 étape simu-ha, demande du 29/11 : une entité de chaque domaine géré par l'adaptateur Home Assistant, et Home Assistant lui-même) : états au
// format de GET /api/states (entity_id, state, attributes, last_changed), registre au format de registre.mjs (entites, appareils, zones : un radiateur et une lampe regroupent plusieurs entités,
// dont une de configuration et une de diagnostic), actions de l'API REST (POST /api/services/<domaine>/<action>) appliquées comme Home Assistant 2026.2.3 (reprises de banc/faux-ha.mjs : drapeau
// requis, champs du schéma, valeur dans la liste ou les bornes, sinon 400). Décrits et commandés par le VRAI code de l'adaptateur Home Assistant (modele.mjs : depuisEtats, versModele,
// versEquipements, actionLumiere ; ecriture.mjs : actionDe, masquer), sans réseau ni fichier. Entités <domaine>.simu_… (identifiants ha-<domaine>-simu_…) ; équipements simulateur:<device_id ou entité>.
// Codes fictifs de la serrure (1357) et de l'alarme (2468), dits dans l'aide. Panneau : panneau() et agir(cle, action) (liste fermée ACTIONS).
import { HttpError } from '../../core/http.mjs';
import { depuisEtats, versModele, versEquipements, actionLumiere, entiteDe, DOMAINES, rangeablesDe } from '../homeassistant/modele.mjs';
import { actionDe, masquer } from '../homeassistant/ecriture.mjs';
import { serieAvec } from '../homeassistant/historique.mjs';
import { creerPasse } from './historique-ha.mjs';

export const CODE_ALARME = '2468', CODE_SERRURE = '1357';
const F = (entity_id, state, attributes) => ({ entity_id, state, attributes, last_changed: '2026-11-29T08:00:00+00:00', last_updated: '2026-11-29T08:00:00+00:00' });
// État de départ : une entité de chaque domaine intégré (DOMAINES), variantes de lumières, climats, volets et capteurs
export const depart = () => [
  F('light.simu_couleur', 'off', { friendly_name: 'Lampe couleur HA', supported_color_modes: ['color_temp', 'hs'], color_mode: null, brightness: null, hs_color: [30, 60], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6500 }),
  F('light.simu_blanc', 'off', { friendly_name: 'Lampe blanc HA', supported_color_modes: ['color_temp'], color_mode: null, brightness: null, min_color_temp_kelvin: 2200, max_color_temp_kelvin: 4000 }),
  F('light.simu_variateur', 'off', { friendly_name: 'Lampe variateur HA', supported_color_modes: ['brightness'], color_mode: null, brightness: null }),
  F('light.simu_simple', 'off', { friendly_name: 'Lampe simple HA', supported_color_modes: ['onoff'], color_mode: null }),
  F('button.simu_lampe_identifier', 'unknown', { friendly_name: 'Lampe couleur HA Identifier', device_class: 'identify' }),
  F('switch.simu_prise', 'off', { friendly_name: 'Prise HA', device_class: 'outlet' }),
  F('climate.simu_radiateur', 'heat', { friendly_name: 'Radiateur', supported_features: 401, hvac_modes: ['off', 'heat', 'auto'], min_temp: 7, max_temp: 30, temperature: 20, current_temperature: 19.5, preset_modes: ['frost_protection', 'eco', 'comfort'], preset_mode: 'comfort', hvac_action: 'heating' }),
  F('sensor.simu_radiateur_temperature', '19.5', { friendly_name: 'Radiateur Température', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' }),
  F('sensor.simu_radiateur_signal', '-60', { friendly_name: 'Radiateur Signal', device_class: 'signal_strength', unit_of_measurement: 'dBm', state_class: 'measurement' }),
  F('switch.simu_radiateur_verrou', 'off', { friendly_name: 'Radiateur Verrou enfant' }),
  F('climate.simu_clim', 'cool', { friendly_name: 'Climatiseur', supported_features: 2 | 8 | 32 | 128 | 256, hvac_modes: ['off', 'heat_cool', 'cool'], min_temp: 16, max_temp: 30, target_temp_step: 1, target_temp_low: 19, target_temp_high: 24, current_temperature: 26, fan_modes: ['low', 'high'], fan_mode: 'low', swing_modes: ['on', 'off'], swing_mode: 'off', hvac_action: 'cooling' }),
  F('water_heater.simu_ballon', 'eco', { friendly_name: 'Ballon d\'eau chaude', supported_features: 1 | 2 | 8, min_temp: 40, max_temp: 65, temperature: 55, current_temperature: 52, operation_mode: 'eco', operation_list: ['off', 'eco', 'performance'] }),
  F('humidifier.simu_deshu', 'on', { friendly_name: 'Déshumidificateur', supported_features: 1, humidity: 50, min_humidity: 30, max_humidity: 80, current_humidity: 62, mode: 'auto', available_modes: ['auto', 'sleep'], action: 'drying' }),
  F('fan.simu_ventilo', 'off', { friendly_name: 'Ventilateur', supported_features: 1 | 2 | 16 | 32, percentage: 0, percentage_step: 33.33, oscillating: false }),
  F('fan.simu_plafond', 'off', { friendly_name: 'Ventilateur de plafond', supported_features: 1 | 4 | 8 | 16 | 32, percentage: 0, percentage_step: 16.67, direction: 'forward', preset_modes: ['auto', 'sleep'], preset_mode: null }),
  F('cover.simu_volet', 'open', { friendly_name: 'Volet', device_class: 'shutter', supported_features: 1 | 2 | 4 | 8, current_position: 100 }),
  F('cover.simu_garage', 'closed', { friendly_name: 'Porte de garage', device_class: 'garage', supported_features: 1 | 2 | 8 }),
  F('valve.simu_arrosage', 'closed', { friendly_name: 'Arrosage', supported_features: 1 | 2 }),
  F('lock.simu_porte', 'locked', { friendly_name: 'Serrure', supported_features: 0, code_format: '^\\d{4}$' }),
  F('alarm_control_panel.simu_alarme', 'disarmed', { friendly_name: 'Alarme', supported_features: 1 | 2 | 4, code_format: 'number', code_arm_required: true }),
  F('siren.simu_sirene', 'off', { friendly_name: 'Sirène', supported_features: 1 | 2 | 4 | 8 | 16, available_tones: ['bip', 'alarme'] }),
  F('media_player.simu_tele', 'paused', { friendly_name: 'Télé', device_class: 'tv', supported_features: 1 | 4 | 8 | 16 | 32 | 128 | 256 | 2048 | 4096 | 16384 | 32768 | 262144, volume_level: 0.25, is_volume_muted: false,
    source: 'HDMI 1', source_list: ['HDMI 1', 'HDMI 2'], media_title: 'Titre simulé', media_artist: 'Artiste simulé', repeat: 'off', shuffle: false }),
  F('remote.simu_telecommande', 'on', { friendly_name: 'Télécommande HA', supported_features: 4, current_activity: 'Film', activity_list: ['Film', 'Musique'] }),
  F('vacuum.simu_robot', 'docked', { friendly_name: 'Aspirateur', supported_features: 4 | 8 | 16 | 32 | 512 | 1024 | 8192, fan_speed: 'max', fan_speed_list: ['eco', 'max'], battery_level: 90 }),
  F('lawn_mower.simu_tondeuse', 'docked', { friendly_name: 'Tondeuse', supported_features: 1 | 2 | 4 }),
  F('number.simu_minuterie', '15', { friendly_name: 'Minuterie', min: 0, max: 60, step: 5, unit_of_measurement: 'min', mode: 'slider' }),
  F('select.simu_mode', 'normal', { friendly_name: 'Mode éco', options: ['normal', 'eco'] }),
  F('text.simu_message', 'Bonjour', { friendly_name: 'Message', min: 0, max: 100, mode: 'text' }),
  F('date.simu_vacances', '2026-12-20', { friendly_name: 'Vacances' }),
  F('time.simu_reveil', '07:00:00', { friendly_name: 'Réveil' }),
  F('datetime.simu_rdv', '2026-12-01T09:00:00+00:00', { friendly_name: 'Rendez-vous' }),
  F('button.simu_redemarrer', 'unknown', { friendly_name: 'Redémarrer la box', device_class: 'restart' }),
  F('scene.simu_soiree', 'unknown', { friendly_name: 'Soirée' }),
  F('input_boolean.simu_vacances', 'off', { friendly_name: 'Mode vacances', editable: true }),
  F('input_number.simu_consigne', '20', { friendly_name: 'Consigne bureau', min: 5, max: 30, step: 0.5, mode: 'slider', unit_of_measurement: '°C', editable: true }),
  F('input_select.simu_ambiance', 'Calme', { friendly_name: 'Ambiance', options: ['Calme', 'Fête', 'Nuit'], editable: true }),
  F('input_text.simu_note', 'Courses', { friendly_name: 'Note', min: 0, max: 20, mode: 'text', editable: true }),
  F('input_button.simu_sonnette', 'unknown', { friendly_name: 'Sonnette', editable: true }),
  F('script.simu_bonne_nuit', 'off', { friendly_name: 'Bonne nuit', last_triggered: null, mode: 'single', current: 0 }),
  F('sensor.simu_temperature', '21.5', { friendly_name: 'Température salon', device_class: 'temperature', unit_of_measurement: '°C', state_class: 'measurement' }),
  F('sensor.simu_puissance', '120.5', { friendly_name: 'Puissance', device_class: 'power', unit_of_measurement: 'W', state_class: 'measurement' }),
  F('binary_sensor.simu_porte', 'off', { friendly_name: 'Porte d\'entrée', device_class: 'door' }),
  F('binary_sensor.simu_fuite', 'off', { friendly_name: 'Fuite', device_class: 'moisture' }),
  F('binary_sensor.simu_mouvement', 'off', { friendly_name: 'Mouvement', device_class: 'motion' }),
  F('air_quality.simu_air', '8', { friendly_name: 'Qualité de l\'air', particulate_matter_10: 12, carbon_dioxide: 600, unit_of_measurement: 'µg/m³' }),
  F('event.simu_bouton', 'unknown', { friendly_name: 'Bouton', event_type: null, event_types: ['single', 'double'] }),
  F('update.simu_logiciel', 'off', { friendly_name: 'Logiciel de la box', supported_features: 1, installed_version: '1.0', latest_version: '1.0', in_progress: false }),
  F('device_tracker.simu_telephone', 'home', { friendly_name: 'Téléphone', source_type: 'gps', latitude: 1.234567, longitude: 2.345678, gps_accuracy: 12, battery_level: 80 }),
  // V2.5 etape ha-systeme : elements systeme (appareils de type service du registre) : module complementaire (mise a jour, interrupteur de demarrage, processeur) et Home Assistant Core
  F('update.simu_mosquitto', 'on', { friendly_name: 'Mosquitto broker', supported_features: 1 | 4 | 16, installed_version: '6.4.1', latest_version: '6.5.0', in_progress: false, title: 'Mosquitto broker' }),
  F('switch.simu_mosquitto', 'on', { friendly_name: 'Mosquitto broker' }),
  F('sensor.simu_mosquitto_cpu', '0.4', { friendly_name: 'Mosquitto broker Processeur', unit_of_measurement: '%', state_class: 'measurement' }),
  F('update.simu_ha_core', 'off', { friendly_name: 'Home Assistant Core', supported_features: 1 | 4 | 16, installed_version: '2026.12.1', latest_version: '2026.12.1', in_progress: false, title: 'Home Assistant Core' }),
  F('person.simu_occupant', 'home', { friendly_name: 'Occupant', latitude: 1.234567, longitude: 2.345678, gps_accuracy: 20, user_id: 'UTILISATEUR-FICTIF', device_trackers: ['device_tracker.simu_telephone'] }),
];
// Registre (formats de registre.mjs) : radiateur = un appareil (climat, température, signal en diagnostic, verrou enfant en configuration), lampe couleur avec son bouton Identifier ; aucune zone
// (le rangement des simulés est local, comme un appareil indépendant)
const registre = () => ({
  entites: { entity_categories: { 0: 'config', 1: 'diagnostic' }, entities: [
    { ei: 'climate.simu_radiateur', pl: 'simu', lb: [], di: 'simu-ha-radiateur' },
    { ei: 'sensor.simu_radiateur_temperature', pl: 'simu', lb: [], di: 'simu-ha-radiateur', en: 'Température' },
    { ei: 'sensor.simu_radiateur_signal', pl: 'simu', lb: [], di: 'simu-ha-radiateur', ec: 1, en: 'Signal' },
    { ei: 'switch.simu_radiateur_verrou', pl: 'simu', lb: [], di: 'simu-ha-radiateur', ec: 0, en: 'Verrou enfant' },
    { ei: 'light.simu_couleur', pl: 'simu', lb: [], di: 'simu-ha-lampe' },
    { ei: 'button.simu_lampe_identifier', pl: 'simu', lb: [], di: 'simu-ha-lampe', ec: 1, en: 'Identifier' },
    { ei: 'update.simu_mosquitto', pl: 'hassio', lb: [], di: 'simu-ha-mosquitto', ec: 0 },
    { ei: 'switch.simu_mosquitto', pl: 'hassio', lb: [], di: 'simu-ha-mosquitto' },
    { ei: 'sensor.simu_mosquitto_cpu', pl: 'hassio', lb: [], di: 'simu-ha-mosquitto', en: 'Processeur' },
    { ei: 'update.simu_ha_core', pl: 'hassio', lb: [], di: 'simu-ha-core', ec: 0 },
  ] },
  appareils: [
    { id: 'simu-ha-radiateur', name: 'Radiateur', manufacturer: 'Fabricant simulé', model: 'Radiateur connecté', sw_version: '2.0', area_id: null, disabled_by: null, identifiers: [], connections: [] },
    { id: 'simu-ha-lampe', name: 'Lampe couleur HA', manufacturer: 'Fabricant simulé', model: 'Ampoule couleur', area_id: null, disabled_by: null, identifiers: [], connections: [] },
    { id: 'simu-ha-mosquitto', name: 'Mosquitto broker', manufacturer: 'Official add-ons', model: 'Home Assistant Add-on', sw_version: '6.4.1', entry_type: 'service', area_id: null, disabled_by: null, identifiers: [], connections: [] },
    { id: 'simu-ha-core', name: 'Home Assistant Core', manufacturer: 'Home Assistant', model: 'Home Assistant Core', sw_version: '2026.12.1', entry_type: 'service', area_id: null, disabled_by: null, identifiers: [], connections: [] },
  ],
  zones: [],
});

const champs = (c, permis) => Object.keys(c).every((k) => k === 'entity_id' || permis.includes(k));
const pct = (v) => Number.isInteger(v) && v >= 0 && v <= 100;
const drap = (st, b) => ((st.attributes.supported_features || 0) & b) === b;
const pose = (st, p) => { if ('current_position' in st.attributes) st.attributes.current_position = p; st.state = p > 0 ? 'open' : 'closed'; };
const ouvr = (st, c, b, permis, f) => (drap(st, b) && champs(c, permis) ? f() : false);
function liste(st, b, cle, attr, v) { if ((b && !drap(st, b)) || !(st.attributes[cle] || []).includes(v)) return false; st.attributes[attr] = v; }
function nombre(st, c) { const v = c.value, a = st.attributes; if (typeof v !== 'number' || v < a.min || v > a.max) return false; st.state = String(v); }
function option(st, c) { if (!(st.attributes.options || []).includes(c.option)) return false; st.state = c.option; }
function texte(st, c) { if (typeof c.value !== 'string' || c.value.length > st.attributes.max || c.value.length < (st.attributes.min || 0)) return false; st.state = c.value; }
function serrure(st, c, etat) {
  if (!champs(c, ['code'])) return false;
  const cf = st.attributes.code_format;
  if (cf && (!new RegExp(cf).test(typeof c.code === 'string' ? c.code : '') || c.code !== CODE_SERRURE)) return false;
  st.state = etat;
}
function alarme(st, c, b, etat) {
  if ((b && !drap(st, b)) || !champs(c, ['code'])) return false;
  const a = st.attributes, requis = a.code_format && (etat === 'disarmed' || a.code_arm_required !== false);
  if ((requis || c.code !== undefined) && c.code !== CODE_ALARME) return false;
  st.state = etat;
}
// Lumière (light.turn_on / turn_off) : luminosité 0-255, couleur hs ou blanc, comme les intégrations
function lumiere(st, act, c) {
  const a = st.attributes;
  if (!champs(c, ['brightness_pct', 'hs_color', 'color_temp_kelvin', 'transition']) || (c.transition !== undefined && !(Number.isInteger(c.transition) && c.transition >= 0))) return false; // V2.4 scenes-modele : transition (s, entier) acceptee, fondu non simule
  if (act === 'turn_off') { st.state = 'off'; a.brightness = null; a.color_mode = null; return; }
  const modes = a.supported_color_modes || [];
  if (Array.isArray(c.hs_color) && !modes.includes('hs')) return false;
  if (c.color_temp_kelvin !== undefined && (!modes.includes('color_temp') || c.color_temp_kelvin < a.min_color_temp_kelvin || c.color_temp_kelvin > a.max_color_temp_kelvin)) return false;
  st.state = 'on';
  if (modes.some((m) => m !== 'onoff')) a.brightness = typeof c.brightness_pct === 'number' ? Math.round(c.brightness_pct * 255 / 100) : (a.brightness == null ? 255 : a.brightness);
  if (Array.isArray(c.hs_color)) { a.hs_color = c.hs_color; a.color_mode = 'hs'; }
  else if (typeof c.color_temp_kelvin === 'number') { a.color_temp_kelvin = c.color_temp_kelvin; a.color_mode = 'color_temp'; }
  else if (!a.color_mode) a.color_mode = modes.includes('hs') && a.hs_color ? 'hs' : modes[0];
}
// Actions (chemin sans /api/services/) -> fonction(état, corps, horodatage) ; false = refus (400)
const GEN = {
  'light/turn_on': (st, c) => lumiere(st, 'turn_on', c), 'light/turn_off': (st, c) => lumiere(st, 'turn_off', c),
  'switch/turn_on': (st) => { st.state = 'on'; }, 'switch/turn_off': (st) => { st.state = 'off'; },
  'input_boolean/turn_on': (st) => { st.state = 'on'; }, 'input_boolean/turn_off': (st) => { st.state = 'off'; },
  'number/set_value': (st, c) => nombre(st, c), 'input_number/set_value': (st, c) => nombre(st, c),
  'select/select_option': (st, c) => option(st, c), 'input_select/select_option': (st, c) => option(st, c),
  'text/set_value': (st, c) => texte(st, c), 'input_text/set_value': (st, c) => texte(st, c),
  'date/set_value': (st, c) => { if (!/^\d{4}-\d{2}-\d{2}$/.test(c.date || '')) return false; st.state = c.date; },
  'time/set_value': (st, c) => { if (!/^\d{1,2}:\d{2}(:\d{2})?$/.test(c.time || '')) return false; st.state = c.time.length === 5 ? c.time + ':00' : c.time; },
  'datetime/set_value': (st, c) => { if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?$/.test(c.datetime || '')) return false; st.state = c.datetime + '+00:00'; },
  'button/press': (st, c, h) => { st.state = h; }, 'input_button/press': (st, c, h) => { st.state = h; },
  'scene/turn_on': (st, c, h) => { st.state = h; }, 'script/turn_on': (st, c, h) => { st.attributes.last_triggered = h; },
  'update/install': (st) => { if (st.state !== 'on') return false; st.attributes.installed_version = st.attributes.latest_version; st.state = 'off'; },
  'climate/turn_on': (st) => { if (!drap(st, 128)) return false; st.state = st.attributes.hvac_modes.find((m) => m !== 'off') || 'heat'; },
  'climate/turn_off': (st) => { if (!drap(st, 256)) return false; st.state = 'off'; },
  'climate/set_hvac_mode': (st, c) => { if (!(st.attributes.hvac_modes || []).includes(c.hvac_mode)) return false; st.state = c.hvac_mode; },
  'climate/set_temperature': (st, c) => {
    const a = st.attributes, dans = (v) => typeof v === 'number' && v >= a.min_temp && v <= a.max_temp;
    if (c.temperature !== undefined) { if (!drap(st, 1) || !dans(c.temperature)) return false; a.temperature = c.temperature; return; }
    if (!drap(st, 2) || !dans(c.target_temp_low) || !dans(c.target_temp_high)) return false; a.target_temp_low = c.target_temp_low; a.target_temp_high = c.target_temp_high;
  },
  'climate/set_humidity': (st, c) => { if (!drap(st, 4) || !Number.isInteger(c.humidity)) return false; st.attributes.humidity = c.humidity; },
  'climate/set_fan_mode': (st, c) => liste(st, 8, 'fan_modes', 'fan_mode', c.fan_mode),
  'climate/set_preset_mode': (st, c) => liste(st, 16, 'preset_modes', 'preset_mode', c.preset_mode),
  'climate/set_swing_mode': (st, c) => liste(st, 32, 'swing_modes', 'swing_mode', c.swing_mode),
  'water_heater/turn_on': (st) => { if (!drap(st, 8)) return false; st.state = st.attributes.operation_mode && st.attributes.operation_mode !== 'off' ? st.attributes.operation_mode : 'eco'; },
  'water_heater/turn_off': (st) => { if (!drap(st, 8)) return false; st.state = 'off'; },
  'water_heater/set_operation_mode': (st, c) => { if (liste(st, 2, 'operation_list', 'operation_mode', c.operation_mode) === false) return false; st.state = c.operation_mode; },
  'water_heater/set_temperature': (st, c) => { const a = st.attributes; if (!drap(st, 1) || typeof c.temperature !== 'number' || c.temperature < a.min_temp || c.temperature > a.max_temp) return false; a.temperature = c.temperature; },
  'water_heater/set_away_mode': (st, c) => { if (!drap(st, 4) || typeof c.away_mode !== 'boolean') return false; st.attributes.away_mode = c.away_mode ? 'on' : 'off'; },
  'humidifier/turn_on': (st) => { st.state = 'on'; }, 'humidifier/turn_off': (st) => { st.state = 'off'; },
  'humidifier/set_humidity': (st, c) => { const a = st.attributes; if (!Number.isInteger(c.humidity) || c.humidity < a.min_humidity || c.humidity > a.max_humidity) return false; a.humidity = c.humidity; },
  'humidifier/set_mode': (st, c) => liste(st, 1, 'available_modes', 'mode', c.mode),
  'fan/turn_on': (st) => { if (!drap(st, 32)) return false; st.state = 'on'; if (!st.attributes.percentage) st.attributes.percentage = 33; },
  'fan/turn_off': (st) => { if (!drap(st, 16)) return false; st.state = 'off'; },
  'fan/set_percentage': (st, c) => { if (!drap(st, 1) || !Number.isInteger(c.percentage) || c.percentage < 0 || c.percentage > 100) return false; st.attributes.percentage = c.percentage; st.state = c.percentage ? 'on' : 'off'; },
  'fan/oscillate': (st, c) => { if (!drap(st, 2) || typeof c.oscillating !== 'boolean') return false; st.attributes.oscillating = c.oscillating; },
  'fan/set_direction': (st, c) => { if (!drap(st, 4)) return false; st.attributes.direction = c.direction; },
  'fan/set_preset_mode': (st, c) => liste(st, 8, 'preset_modes', 'preset_mode', c.preset_mode),
  'cover/open_cover': (st, c) => ouvr(st, c, 1, [], () => pose(st, 100)), 'cover/close_cover': (st, c) => ouvr(st, c, 2, [], () => pose(st, 0)),
  'cover/stop_cover': (st, c) => ouvr(st, c, 8, [], () => {}),
  'cover/set_cover_position': (st, c) => ouvr(st, c, 4, ['position'], () => (pct(c.position) ? pose(st, c.position) : false)),
  'cover/set_cover_tilt_position': (st, c) => ouvr(st, c, 128, ['tilt_position'], () => { if (!pct(c.tilt_position)) return false; st.attributes.current_tilt_position = c.tilt_position; }),
  'valve/open_valve': (st, c) => ouvr(st, c, 1, [], () => pose(st, 100)), 'valve/close_valve': (st, c) => ouvr(st, c, 2, [], () => pose(st, 0)),
  'valve/stop_valve': (st, c) => ouvr(st, c, 8, [], () => {}),
  'valve/set_valve_position': (st, c) => ouvr(st, c, 4, ['position'], () => (pct(c.position) ? pose(st, c.position) : false)),
  'lock/lock': (st, c) => serrure(st, c, 'locked'), 'lock/unlock': (st, c) => serrure(st, c, 'unlocked'),
  'alarm_control_panel/alarm_disarm': (st, c) => alarme(st, c, 0, 'disarmed'),
  'alarm_control_panel/alarm_arm_home': (st, c) => alarme(st, c, 1, 'armed_home'), 'alarm_control_panel/alarm_arm_away': (st, c) => alarme(st, c, 2, 'armed_away'),
  'alarm_control_panel/alarm_arm_night': (st, c) => alarme(st, c, 4, 'armed_night'), 'alarm_control_panel/alarm_arm_vacation': (st, c) => alarme(st, c, 32, 'armed_vacation'),
  'alarm_control_panel/alarm_arm_custom_bypass': (st, c) => alarme(st, c, 16, 'armed_custom_bypass'),
  'siren/turn_on': (st, c) => {
    const t = st.attributes.available_tones;
    if (!drap(st, 1) || !champs(c, ['tone', 'volume_level', 'duration'])) return false;
    if (c.tone !== undefined && !(Array.isArray(t) ? t.includes(c.tone) : Object.values(t || {}).includes(c.tone))) return false;
    if (c.volume_level !== undefined && !(typeof c.volume_level === 'number' && c.volume_level >= 0 && c.volume_level <= 1)) return false;
    if (c.duration !== undefined && !(Number.isInteger(c.duration) && c.duration > 0)) return false;
    st.state = 'on';
  },
  'siren/turn_off': (st, c) => { if (!drap(st, 2) || !champs(c, [])) return false; st.state = 'off'; },
  'media_player/turn_on': (st, c) => ouvr(st, c, 128, [], () => { st.state = 'on'; }), 'media_player/turn_off': (st, c) => ouvr(st, c, 256, [], () => { st.state = 'off'; }),
  'media_player/media_play': (st, c) => ouvr(st, c, 16384, [], () => { st.state = 'playing'; }), 'media_player/media_pause': (st, c) => ouvr(st, c, 1, [], () => { st.state = 'paused'; }),
  'media_player/media_stop': (st, c) => ouvr(st, c, 4096, [], () => { st.state = 'idle'; }),
  'media_player/media_next_track': (st, c) => ouvr(st, c, 32, [], () => { st.attributes.media_title = 'Morceau suivant'; }),
  'media_player/media_previous_track': (st, c) => ouvr(st, c, 16, [], () => { st.attributes.media_title = 'Morceau précédent'; }),
  'media_player/volume_set': (st, c) => ouvr(st, c, 4, ['volume_level'], () => { if (!(typeof c.volume_level === 'number' && c.volume_level >= 0 && c.volume_level <= 1)) return false; st.attributes.volume_level = c.volume_level; }),
  'media_player/volume_mute': (st, c) => ouvr(st, c, 8, ['is_volume_muted'], () => { if (typeof c.is_volume_muted !== 'boolean') return false; st.attributes.is_volume_muted = c.is_volume_muted; }),
  'media_player/select_source': (st, c) => ouvr(st, c, 2048, ['source'], () => liste(st, 0, 'source_list', 'source', c.source)),
  'media_player/select_sound_mode': (st, c) => ouvr(st, c, 65536, ['sound_mode'], () => liste(st, 0, 'sound_mode_list', 'sound_mode', c.sound_mode)),
  'media_player/repeat_set': (st, c) => ouvr(st, c, 262144, ['repeat'], () => { if (!['off', 'all', 'one'].includes(c.repeat)) return false; st.attributes.repeat = c.repeat; }),
  'media_player/shuffle_set': (st, c) => ouvr(st, c, 32768, ['shuffle'], () => { if (typeof c.shuffle !== 'boolean') return false; st.attributes.shuffle = c.shuffle; }),
  'remote/turn_on': (st, c) => { if (!champs(c, ['activity'])) return false; if (c.activity !== undefined && liste(st, 4, 'activity_list', 'current_activity', c.activity) === false) return false; st.state = 'on'; },
  'remote/turn_off': (st, c) => { if (!champs(c, ['activity'])) return false; st.state = 'off'; },
  'vacuum/start': (st, c) => ouvr(st, c, 8192, [], () => { st.state = 'cleaning'; }), 'vacuum/pause': (st, c) => ouvr(st, c, 4, [], () => { st.state = 'paused'; }),
  'vacuum/stop': (st, c) => ouvr(st, c, 8, [], () => { st.state = 'idle'; }), 'vacuum/return_to_base': (st, c) => ouvr(st, c, 16, [], () => { st.state = 'returning'; }),
  'vacuum/clean_spot': (st, c) => ouvr(st, c, 1024, [], () => { st.state = 'cleaning'; }), 'vacuum/locate': (st, c) => ouvr(st, c, 512, [], () => {}),
  'vacuum/set_fan_speed': (st, c) => ouvr(st, c, 32, ['fan_speed'], () => liste(st, 0, 'fan_speed_list', 'fan_speed', c.fan_speed)),
  'lawn_mower/start_mowing': (st, c) => ouvr(st, c, 1, [], () => { st.state = 'mowing'; }), 'lawn_mower/pause': (st, c) => ouvr(st, c, 2, [], () => { st.state = 'paused'; }),
  'lawn_mower/dock': (st, c) => ouvr(st, c, 4, [], () => { st.state = 'docked'; }),
};
export const SERVICES = Object.freeze(Object.keys(GEN));

// Panneau : actions physiques par domaine (liste fermée) ; joignable pour tous
const ACT = {
  light: [['bouton', 'Interrupteur']], switch: [['bouton', 'Bouton physique']], fan: [['bouton', 'Bouton physique']], humidifier: [['bouton', 'Bouton physique']],
  cover: [['bouton', 'Ouvrir / fermer']], valve: [['bouton', 'Ouvrir / fermer']], lock: [['bouton', 'Clé']], alarm_control_panel: [['declencher', 'Intrusion']],
  media_player: [['bouton', 'Lecture / pause']], vacuum: [['bouton', 'Départ / base']], lawn_mower: [['bouton', 'Départ / base']],
  climate: [['moins', '−'], ['plus', '+']], water_heater: [['moins', '−'], ['plus', '+']], sensor: [['moins', '−'], ['plus', '+']],
  binary_sensor: [['bascule', 'Basculer']], air_quality: [['pollution', 'Pollution']], event: [['appui', 'Appui']], update: [['maj', 'Annoncer une mise à jour']],
  device_tracker: [['presence', 'Part / revient']], person: [['presence', 'Part / revient']],
};
export const ACTIONS = [...new Set(Object.values(ACT).flat().map((a) => a[0]).concat(['joignable']))];
const MOTS = { on: 'ON', off: 'OFF', home: 'À la maison', not_home: 'Absent', locked: 'Verrouillée', unlocked: 'Déverrouillée', open: 'Ouvert', closed: 'Fermé', disarmed: 'Désarmée',
  triggered: 'Déclenchée', armed_home: 'Armée (présence)', armed_away: 'Armée', armed_night: 'Armée (nuit)', docked: 'À la base', cleaning: 'Nettoie', mowing: 'Tond', returning: 'Retour à la base',
  playing: 'Lecture', paused: 'Pause', idle: 'Arrêt', heat: 'Chauffe', cool: 'Clim', heat_cool: 'Auto', auto: 'Auto', eco: 'Éco', performance: 'Performance', unknown: '—' };
const virgule = (v) => String(v).replace('.', ',');
const dom = (e) => e.split('.')[0];

export function creerHa(horloge = () => Date.now()) {
  const etats = depart(), reg = registre(), avant = new Map(), origines = new Map(), scenes = new Map(), passe = creerPasse(etats, horloge());
  let joint = true;
  const iso = () => new Date(horloge()).toISOString();
  const trouver = (e) => { const st = etats.find((x) => x.entity_id === e); if (!st) throw new HttpError(404, 'Entité absente de Home Assistant simulé.'); return st; };
  const accessible = () => { if (!joint) throw new HttpError(503, 'Home Assistant simulé injoignable.'); };
  const copie = (x) => JSON.parse(JSON.stringify(x));
  const changer = (st, f) => { const s0 = st.state; const r = f(); if (st.state !== s0) st.last_changed = iso(); st.last_updated = iso(); passe.suivre(etats, horloge()); return r; };
  // POST /api/services/<domaine>/<action> : entité du même domaine, disponible ; refus = 400 comme Home Assistant
  function service(chemin, corps) {
    accessible();
    const k = String(chemin).replace(/^\/api\/services\//, ''), f = GEN[k];
    const st = corps && etats.find((x) => x.entity_id === corps.entity_id);
    if (!f || !st || dom(st.entity_id) !== k.split('/')[0]) throw new HttpError(400, 'Commande refusée par Home Assistant simulé.');
    if (st.state === 'unavailable') throw new HttpError(503, 'Appareil simulé injoignable.');
    if (changer(st, () => f(st, corps, iso())) === false) throw new HttpError(400, 'Commande refusée par Home Assistant simulé.');
    if (k === 'scene/turn_on') for (const [e, v] of Object.entries(scenes.get(st.entity_id) || {})) {
      const x = etats.find((y) => y.entity_id === e);
      if (x && x.state !== 'unavailable') changer(x, () => { const { state, ...attributs } = v; x.state = state; Object.assign(x.attributes, attributs, dom(e) === 'light' && state === 'off' ? { brightness: null, color_mode: null } : {}); });
    }
  }
  // V2.6 etape scenes-dans-hub : POST /api/config/scene/config/<id> {name, entities, metadata} (adapters/homeassistant/scenes.mjs) ; la scene creee rejoue ses entites a scene.turn_on
  function creerScene(chemin, corps) {
    accessible();
    const id = String(chemin).split('/').pop(), base = 'scene.' + (corps.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'scene');
    let e = base; for (let i = 2; etats.some((x) => x.entity_id === e); i++) e = base + '_' + i;
    scenes.set(e, copie(corps.entities));
    etats.push({ entity_id: e, state: 'unknown', attributes: { friendly_name: corps.name, id, entity_id: Object.keys(corps.entities) }, last_changed: iso(), last_updated: iso() });
    passe.suivre(etats, horloge());
  }
  const lire = () => { accessible(); return copie(etats); };
  const versSimu = (e) => ({ ...e, ...(e.typeHub ? { typeHub: { motif: 'Appareil simulé : son type ne se change pas.' } } : {}), id: 'simulateur:' + e.idNatif, hub: 'simulateur' });
  const equipementsBruts = () => masquer(versEquipements(lire(), reg, { uniteTemp: '°C' })).map(versSimu);

  function etatDe(st) {
    const a = st.attributes, d = dom(st.entity_id), m = MOTS[st.state] || st.state;
    if (d === 'light') return { texte: st.state === 'on' && a.brightness != null ? 'ON · ' + Math.round(a.brightness * 100 / 255) + ' %' : m, on: st.state === 'on' };
    if (d === 'climate' || d === 'water_heater') return { texte: m + ' · ' + virgule(a.current_temperature) + ' °C', on: st.state !== 'off' };
    if (d === 'cover' || d === 'valve') return { texte: m + ('current_position' in a ? ' · ' + a.current_position + ' %' : ''), on: st.state === 'open' };
    if (d === 'sensor') return { texte: virgule(st.state) + ' ' + (a.unit_of_measurement || '') };
    if (d === 'binary_sensor') { const al = a.device_class === 'moisture'; return { texte: st.state === 'on' ? (al ? 'Fuite' : a.device_class === 'motion' ? 'Mouvement' : 'Ouverte') : (al ? 'Sèche' : a.device_class === 'motion' ? 'Calme' : 'Fermée'), on: st.state === 'on' && !al, alarme: st.state === 'on' && al }; }
    if (d === 'media_player') return { texte: m + ' · ' + Math.round((a.volume_level || 0) * 100) + ' %', on: st.state === 'playing' };
    if (d === 'air_quality') return { texte: 'PM2,5 ' + st.state + ' µg/m³', alarme: Number(st.state) > 85 };
    if (d === 'update') return { texte: st.state === 'on' ? 'Mise à jour ' + a.latest_version + ' disponible' : 'Version ' + a.installed_version + ' à jour' };
    if (d === 'event') return { texte: a.event_type ? 'Appui ' + a.event_type : 'Aucun appui' };
    if (d === 'alarm_control_panel') return { texte: m, alarme: st.state === 'triggered', on: st.state !== 'disarmed' };
    return { texte: m, on: st.state === 'on' || st.state === 'home' || st.state === 'playing' || st.state === 'cleaning' || st.state === 'mowing' };
  }
  // Une ligne par équipement (comme la vue Équipements) : entité principale (premier élément) pour l'état et les actions ; ordre des domaines de DOMAINES
  function panneau() {
    const lignes = [{ id: 'simu-ha', nom: 'Home Assistant simulé', type: 'Home Assistant', joignable: joint, actions: [], etat: { texte: joint ? etats.length + ' entités' : 'Injoignable' } }];
    if (!joint) return lignes;
    const eqs = masquer(versEquipements(copie(etats), reg, {}));
    const rang = (e) => DOMAINES.indexOf(dom(entiteDe(e.elements[0]) || 'x.x'));
    for (const e of eqs.sort((x, y) => rang(x) - rang(y) || x.nom.localeCompare(y.nom, 'fr'))) {
      const st = etats.find((x) => x.entity_id === entiteDe(e.elements[0]));
      if (!st) continue;
      const j = st.state !== 'unavailable', d = dom(st.entity_id);
      lignes.push({ id: e.idNatif, nom: e.nom, type: d, joignable: j, actions: (ACT[d] || []).map(([code, libelle]) => ({ code, libelle: code === 'maj' && st.state === 'on' ? 'Retirer la mise à jour' : libelle })), etat: j ? etatDe(st) : { texte: 'Hors ligne' } });
    }
    return lignes;
  }
  // Action physique sur l'appareil réel (hors application ; l'application le voit à sa lecture suivante)
  function agir(cle, action) {
    if (!ACTIONS.includes(action)) throw new HttpError(400, 'Action inconnue.');
    if (cle === 'simu-ha') { if (action !== 'joignable') throw new HttpError(400, 'Action non prévue pour Home Assistant.'); joint = !joint; return; }
    accessible();
    const e = masquer(versEquipements(copie(etats), reg, {})).find((x) => x.idNatif === cle);
    if (!e) throw new HttpError(404, 'Entité absente de Home Assistant simulé.');
    const sts = e.elements.map((id) => trouver(entiteDe(id)));
    const st = sts[0], a = st.attributes, d = dom(st.entity_id);
    if (action === 'joignable') {
      const hs = st.state === 'unavailable';
      for (const x of sts) changer(x, () => { if (hs) { x.state = avant.get(x.entity_id) || 'off'; avant.delete(x.entity_id); } else if (x.state !== 'unavailable') { avant.set(x.entity_id, x.state); x.state = 'unavailable'; } });
      return;
    }
    if (st.state === 'unavailable') throw new HttpError(409, 'Appareil hors ligne : remettez-le en ligne.');
    if (!(ACT[d] || []).some((x) => x[0] === action)) throw new HttpError(400, 'Action non prévue pour cet appareil.');
    changer(st, () => {
      if (action === 'bouton') {
        if (d === 'light') { if (st.state === 'on') { st.state = 'off'; a.brightness = null; a.color_mode = null; } else lumiere(st, 'turn_on', {}); }
        else if (d === 'switch' || d === 'humidifier') st.state = st.state === 'on' ? 'off' : 'on';
        else if (d === 'fan') { st.state = st.state === 'on' ? 'off' : 'on'; a.percentage = st.state === 'on' ? (a.percentage || 33) : 0; }
        else if (d === 'cover' || d === 'valve') pose(st, st.state === 'open' ? 0 : 100);
        else if (d === 'lock') st.state = st.state === 'locked' ? 'unlocked' : 'locked';
        else if (d === 'media_player') st.state = st.state === 'playing' ? 'paused' : 'playing';
        else if (d === 'vacuum') st.state = st.state === 'docked' ? 'cleaning' : 'docked';
        else if (d === 'lawn_mower') st.state = st.state === 'docked' ? 'mowing' : 'docked';
      } else if (action === 'plus' || action === 'moins') {
        const s = action === 'plus' ? 0.5 : -0.5;
        if (d === 'sensor') st.state = String(Math.round((Number(st.state) + s) * 10) / 10);
        else a.current_temperature = Math.round((a.current_temperature + s) * 10) / 10;
        for (const x of sts.slice(1)) if (x.attributes.device_class === 'temperature') x.state = String(a.current_temperature);
      } else if (action === 'declencher') st.state = st.state === 'triggered' ? 'disarmed' : 'triggered';
      else if (action === 'bascule') st.state = st.state === 'on' ? 'off' : 'on';
      else if (action === 'pollution') { st.state = Number(st.state) > 85 ? '8' : '92'; }
      else if (action === 'appui') { a.event_type = a.event_type === 'single' ? 'double' : 'single'; st.state = iso(); }
      else if (action === 'maj') { if (st.state === 'on') { a.latest_version = a.installed_version; st.state = 'off'; } else { a.latest_version = '1.' + (Number(String(a.installed_version).split('.')[1] || 0) + 1); st.state = 'on'; } }
      else if (action === 'presence') {
        st.state = st.state === 'home' ? 'not_home' : 'home';
        // Personne : suit son traceur ; traceur : sa personne
        for (const p of etats) if (dom(p.entity_id) === 'person' && (p.attributes.device_trackers || []).includes(st.entity_id)) { p.state = st.state; p.last_changed = iso(); }
        if (d === 'person') for (const t of a.device_trackers || []) { const x = etats.find((y) => y.entity_id === t); if (x) { x.state = st.state; x.last_changed = iso(); } }
      }
    });
  }

  return {
    panneau, agir, service, creerScene, etats: () => copie(etats), joignable: () => joint,
    // V2.5 etape scenes-ha-nom : config/entity_registry/update {name} simule (nom choisi, null = nom d'origine)
    renommer: (e, nom) => { accessible(); const st = trouver(e); if (!origines.has(e)) origines.set(e, st.attributes.friendly_name); st.attributes.friendly_name = nom === null ? origines.get(e) : nom; st.last_updated = iso(); },
    // V2.5 etape equipement-nom : config/device_registry/update {name_by_user} simule (null = nom d'origine) ; appareil absent du registre : 404 comme not_found
    renommerEquipement: (idNatif, nom) => { accessible(); const d = reg.appareils.find((x) => x.id === idNatif); if (!d) throw new HttpError(404, 'Appareil introuvable dans le registre de Home Assistant.'); d.name_by_user = nom; },
    lister: async (salle) => depuisEtats(lire()).map((d) => ({ ...d, room: salle ? salle(d.id) : null })),
    relire: async (id, salle) => { accessible(); return { ...versModele(copie(trouver(entiteDe(id)))), room: salle ? salle(id) : null }; },
    appliquer: async (n, st, o) => { const x = actionLumiere(n, st, o); if (x) service(x.chemin, x.corps); },
    ecrire: async (element, cap, valeur, descripteur, options) => { const x = actionDe(element, cap, valeur, descripteur, options); service(x.chemin, x.corps); },
    equipements: async () => equipementsBruts(),
    // Etape historique-simule : ecran « Historique » par le vrai code de l'adaptateur (serieAvec), sur un passe fictif suivi des vrais changements
    serie: async (d, debut, fin, opts) => {
      accessible();
      const e = entiteDe(d.element), t = horloge();
      return serieAvec(d, debut, fin, { ...opts, etat: copie(etats.find((x) => x.entity_id === e) || null), lire: async (c) => passe.lire(c, t), lireStat: async (x, dem) => passe.lireStat(x, dem, t) });
    },
    // V2.4 etape piece-plan : personne et traceur (presence) fixes, toujours dans « Autres » ; V2.5 etape ha-pieces : meme fonction que le vrai adaptateur (rangeablesDe)
    rangeables: () => rangeablesDe(masquer(versEquipements(copie(etats), reg, {})), etats),
    ids: () => depuisEtats(copie(etats)).map((d) => d.id),
  };
}
// FIN
