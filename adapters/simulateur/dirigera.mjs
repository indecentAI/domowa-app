// @zone source-simulee | Hub DIRIGERA simulé (V2.3 étape simu-dirigera, demande du 29/11 : un appareil de chaque type connectable au hub, et le hub lui-même) : appareils bruts au format du hub
// (attributs, capabilities.canReceive, relationId, remoteLinks, deviceSet), double en mémoire du client de la bibliothèque dirigera (sous-ensemble employé par adapters/dirigera/traductions.mjs :
// devices, lights, outlets, blinds, airPurifiers, speakers, motionSensors, controllers, deviceSets, hub), décrits et commandés par le VRAI code de l'adaptateur DIRIGERA (modele.mjs : versModele,
// versEquipements ; traductions.mjs : ecrireAvec, appliquerAvec), sans la bibliothèque, sans réseau ni fichier. Identifiants bruts simu-dg-… ; équipements simulateur:<relationId ou id>.
// Écriture refusée comme par le hub : attribut hors canReceive (400), appareil injoignable (503) ; hub injoignable (action du panneau) : toute lecture et commande en 503 (panne « Simulé »).
// Mouvements simulés à la lecture (horloge) : store 10 %/s vers sa position visée, mise à jour du logiciel du hub en 20 s. Panneau : panneau() et agir(cle, action) (ACTIONS, liste fermée).
import { HttpError } from '../../core/http.mjs';
import { versModele, versEquipements } from '../dirigera/modele.mjs';
import { ecrireAvec, appliquerAvec, renommerAvec } from '../dirigera/traductions.mjs';

const P = 'simu-dg-';
const IKEA = 'IKEA of Sweden';
const ident = () => ({ identifyPeriod: 0, identifyStarted: '2000-01-01T00:00:00.000Z' });
// Appareil brut : k (suffixe), type et deviceType du hub, nom, attributs, canReceive, extra (relationId, remoteLinks, deviceSet)
const brut = (k, type, deviceType, nom, model, attr, cr, x) => ({
  id: P + k, type, deviceType, createdAt: '2026-11-29T00:00:00.000Z', isReachable: true, lastSeen: null,
  attributes: { customName: nom, model, manufacturer: IKEA, firmwareVersion: '1.0.0', hardwareVersion: '1', serialNumber: 'SIMU-' + k.toUpperCase(), ...attr },
  capabilities: { canSend: [], canReceive: ['customName'].concat(cr) }, room: null, deviceSet: [], remoteLinks: [], isHidden: false, ...(x || {}),
});
const LUM = ['isOn', 'lightLevel', 'startupOnOff', 'identifyPeriod'];
const BLANC = { colorTemperature: 2700, colorTemperatureMin: 4000, colorTemperatureMax: 2202, colorMode: 'temperature' };
const GROUPE = { id: P + 'groupe', name: 'Groupe simulé', icon: 'lighting_table_lamp' };
// État de départ : un appareil de chaque deviceType de la bibliothèque (lightSensor : élément du capteur de mouvement, même relationId), variantes de lampes et de prises
export function inventaire() {
  const g = () => [{ ...GROUPE }];
  return [
    brut('lampe-couleur', 'light', 'light', 'Lampe couleur', 'TRADFRI bulb E27 CWS', { isOn: false, lightLevel: 80, startupOnOff: 'startPrevious', colorHue: 30, colorSaturation: 0.8, ...BLANC, ...ident() },
      LUM.concat(['colorHue', 'colorSaturation', 'colorTemperature']), { deviceSet: g(), remoteLinks: [P + 'telecommande'] }),
    brut('lampe-blanc', 'light', 'light', 'Lampe blanc', 'TRADFRI bulb E14 WS', { isOn: false, lightLevel: 60, startupOnOff: 'startOn', ...BLANC, colorTemperature: 3000, ...ident() },
      LUM.concat(['colorTemperature']), { deviceSet: g(), remoteLinks: [P + 'telecommande'] }),
    brut('lampe-simple', 'light', 'light', 'Lampe simple', 'TRADFRI bulb E27 W', { isOn: false, lightLevel: 100, startupOnOff: 'startPrevious', ...ident() }, LUM, { remoteLinks: [P + 'mouvement'] }),
    brut('prise', 'outlet', 'outlet', 'Prise', 'TRETAKT smart plug', { isOn: false, startupOnOff: 'startPrevious', statusLight: true, childLock: false }, ['isOn', 'startupOnOff', 'statusLight', 'childLock'], { remoteLinks: [P + 'bouton'] }),
    brut('prise-mesure', 'outlet', 'outlet', 'Prise à mesure', 'INSPELNING smart plug', { isOn: false, startupOnOff: 'startPrevious', currentActivePower: 0, energyConsumedAtLastReset: 12.34, timeOfLastEnergyReset: '2026-11-01T08:00:00.000Z',
      totalEnergyConsumed: 321.5, currentAmps: 0, currentVoltage: 231, childLock: false, statusLight: true, ...ident() }, ['isOn', 'startupOnOff', 'energyConsumedAtLastReset', 'childLock', 'statusLight', 'identifyPeriod']),
    brut('store', 'blinds', 'blinds', 'Store', 'PRAKTLYSING cellular blind', { blindsCurrentLevel: 0, blindsTargetLevel: 0, blindsState: 'stopped', batteryPercentage: 80, ...ident() },
      ['blindsTargetLevel', 'blindsState', 'identifyPeriod'], { remoteLinks: [P + 'telecommande-store'] }),
    brut('purificateur', 'airPurifier', 'airPurifier', 'Purificateur', 'STARKVIND air purifier', { isOn: true, fanMode: 'auto', fanModeSequence: 'lowMediumHighAuto', motorState: 10, motorRuntime: 600,
      filterElapsedTime: 120000, filterAlarmStatus: false, filterLifetime: 259200, childLock: false, statusLight: true, currentPM25: 4, ...ident() }, ['isOn', 'fanMode', 'motorState', 'childLock', 'statusLight', 'identifyPeriod']),
    brut('enceinte', 'speaker', 'speaker', 'Enceinte', 'SYMFONISK speaker', { playback: 'playbackPaused', volume: 30, isMuted: false, playbackModes: { crossfade: false, repeat: 'off', shuffle: false },
      playbackAudio: { playItem: { title: 'Morceau simulé 1', artist: 'Artiste simulé' } }, ...ident() }, ['playback', 'volume', 'isMuted', 'playbackModes', 'identifyPeriod'], { remoteLinks: [P + 'telecommande-son'] }),
    brut('air', 'sensor', 'environmentSensor', 'Capteur d\'air', 'VINDSTYRKA air quality sensor', { currentTemperature: 20.5, currentRH: 45, currentPM25: 6, vocIndex: 100, ...ident() }, ['identifyPeriod']),
    brut('porte', 'sensor', 'openCloseSensor', 'Porte', 'PARASOLL door sensor', { isOpen: false, batteryPercentage: 87, ...ident() }, ['identifyPeriod']),
    brut('mouvement', 'sensor', 'motionSensor', 'Mouvement', 'VALLHORN motion sensor', { isOn: true, isDetected: false, batteryPercentage: 64,
      sensorConfig: { scheduleOn: false, onDuration: 180, schedule: { onCondition: { time: 'sunset' }, offCondition: { time: 'sunrise' } } }, ...ident() }, ['sensorConfig', 'identifyPeriod'], { relationId: P + 'rel-mouvement' }),
    brut('mouvement-lux', 'unknown', 'lightSensor', 'Mouvement', 'VALLHORN motion sensor', { illuminance: 120 }, [], { relationId: P + 'rel-mouvement' }),
    brut('occupation', 'sensor', 'occupancySensor', 'Présence', 'MYGGSPRAY presence sensor', { isDetected: false, batteryPercentage: 92, ...ident() }, ['identifyPeriod']),
    brut('fuite', 'sensor', 'waterSensor', 'Fuite', 'BADRING water leak sensor', { waterLeakDetected: false, batteryPercentage: 92, ...ident() }, ['identifyPeriod']),
    brut('telecommande', 'controller', 'lightController', 'Télécommande', 'STYRBAR remote control', { batteryPercentage: 70, ...ident() }, ['identifyPeriod']),
    brut('bouton', 'controller', 'genericSwitch', 'Bouton', 'SOMRIG shortcut button', { switchLabel: 'Bouton 1', controlMode: 'light', batteryPercentage: 90, ...ident() }, ['controlMode', 'identifyPeriod'], { relationId: P + 'rel-bouton' }),
    brut('bouton-2', 'controller', 'genericSwitch', 'Bouton', 'SOMRIG shortcut button', { switchLabel: 'Bouton 2', controlMode: 'light', batteryPercentage: 90, ...ident() }, ['controlMode', 'identifyPeriod'], { relationId: P + 'rel-bouton' }),
    brut('raccourci', 'controller', 'shortcutController', 'Raccourci', 'TRADFRI shortcut button', { batteryPercentage: 55, ...ident() }, ['identifyPeriod']),
    brut('telecommande-son', 'controller', 'soundController', 'Télécommande son', 'SYMFONISK sound remote', { batteryPercentage: 60, ...ident() }, ['identifyPeriod']),
    brut('telecommande-store', 'controller', 'blindsController', 'Télécommande store', 'TRADFRI open/close remote', { batteryPercentage: 75, ...ident() }, ['identifyPeriod']),
    brut('repeteur', 'repeater', 'repeater', 'Répéteur', 'TRADFRI signal repeater', { ...ident() }, ['identifyPeriod']),
  ];
}
// Le hub (hub.status) : codes et coordonnées fictifs (contrat « Données sensibles » : affichés sur demande seulement)
const statutInitial = () => ({ id: P + 'hub', type: 'gateway', deviceType: 'gateway', isReachable: true, attributes: { customName: 'Hub simulé', model: 'DIRIGERA Hub for smart products', manufacturer: IKEA,
  firmwareVersion: '2.620.0', otaStatus: 'upToDate', otaState: 'readyToCheck', otaProgress: 0, setupCode: 'CODE-FICTIF-0000', coordinates: { latitude: 1.11111, longitude: 2.22222, accuracy: 10 },
  timezone: 'Europe/Paris', nextSunSet: null, nextSunRise: null }, capabilities: { canSend: [], canReceive: [] } });

// Panneau : actions par deviceType (liste fermée) ; joignable pour tous, pile pour ceux qui ont une batterie
const ACT = {
  light: [['bouton', 'Bouton physique']], outlet: [['bouton', 'Bouton physique']], blinds: [['bouton', 'Bouton physique']], airPurifier: [['bouton', 'Bouton physique']],
  speaker: [['bouton', 'Lecture / pause']], environmentSensor: [['moins', '−'], ['plus', '+'], ['pollution', 'Pollution']], openCloseSensor: [['porte', 'Ouvrir / fermer']],
  motionSensor: [['presence', 'Mouvement'], ['sombre', 'Jour / nuit']], occupancySensor: [['presence', 'Présence']], waterSensor: [['fuite', 'Fuite / sèche']],
  lightController: [['appui', 'Appui']], genericSwitch: [['appui', 'Appui']], soundController: [['appui', 'Appui']], blindsController: [['appui', 'Appui']],
  gateway: [['maj', 'Annoncer une mise à jour']],
};
export const ACTIONS = [...new Set(Object.values(ACT).flat().map((a) => a[0]).concat(['pile', 'joignable']))];

const copie = (x) => JSON.parse(JSON.stringify(x));
const nombre = (v, n) => String(Math.round(v * 10 ** n) / 10 ** n).replace('.', ',');

// Hub simulé : etat en mémoire ; horloge () => ms (essais)
export function creerHub(horloge = () => Date.now()) {
  let appareils = inventaire(), statut = statutInitial(), hubJoignable = true;
  const groupes = new Map([[GROUPE.id, { ...GROUPE }]]);
  const mouv = new Map(), heures = new Map();
  let ota = null, piste = 1;
  const iso = () => new Date(horloge()).toISOString();
  // Store en mouvement et mise à jour du hub : avancés à la lecture
  function avancer() {
    const t = horloge();
    for (const [id, m] of mouv) {
      const d = appareils.find((x) => x.id === id); if (!d) { mouv.delete(id); continue; }
      const fait = Math.min(Math.abs(m.vers - m.de), Math.floor((t - m.t0) / 100));
      d.attributes.blindsCurrentLevel = m.de + Math.sign(m.vers - m.de) * fait;
      if (d.attributes.blindsCurrentLevel === m.vers) { d.attributes.blindsState = 'stopped'; mouv.delete(id); }
    }
    if (ota) {
      const p = Math.min(100, Math.floor((t - ota) / 200));
      Object.assign(statut.attributes, { otaProgress: p });
      if (p >= 100) { Object.assign(statut.attributes, { firmwareVersion: '2.621.0', otaStatus: 'upToDate', otaState: 'readyToCheck', otaProgress: 0 }); ota = null; }
    }
  }
  const trouver = (id) => { const d = appareils.find((x) => x.id === id); if (!d) throw new HttpError(404, 'Appareil absent du hub simulé.'); return d; };
  const noter = (d, k, v) => {
    const h = heures.get(d.id) || {};
    if (k === 'isDetected' && v) h.isDetected = { derniere: iso() };
    if ((k === 'isOpen' || k === 'waterLeakDetected') && d.attributes[k] !== v) h[k] = { depuis: iso() };
    heures.set(d.id, h);
  };
  function bouger(d, vers) {
    avancer();
    const de = d.attributes.blindsCurrentLevel;
    d.attributes.blindsTargetLevel = vers;
    if (vers === de) { d.attributes.blindsState = 'stopped'; mouv.delete(d.id); return; }
    d.attributes.blindsState = vers > de ? 'down' : 'up';
    mouv.set(d.id, { de, vers, t0: horloge() });
  }
  // Écriture d'attributs comme le hub (PATCH /devices/:id) : canReceive, bornes de la bibliothèque ; effets (couleur, mesure, store, morceau)
  function poser(d, attrs, libre) {
    if (d.isReachable === false) throw new HttpError(503, 'Appareil simulé injoignable.');
    const cr = d.capabilities.canReceive, a = d.attributes;
    for (const [k, v] of Object.entries(attrs)) {
      if (!libre && !cr.includes(k)) throw new HttpError(400, 'Commande refusée par le hub simulé.');
      if (k === 'isOn' && typeof v !== 'boolean') throw new HttpError(400, 'Valeur refusée par le hub simulé.');
      if (k === 'lightLevel' && !(Number.isInteger(v) && v >= 1 && v <= 100)) throw new HttpError(400, 'Valeur refusée par le hub simulé.');
      if (k === 'colorTemperature') { const lo = Math.min(a.colorTemperatureMin, a.colorTemperatureMax), hi = Math.max(a.colorTemperatureMin, a.colorTemperatureMax); if (!(Number.isInteger(v) && v >= lo && v <= hi)) throw new HttpError(400, 'Valeur refusée par le hub simulé.'); }
    }
    const x = { ...attrs };
    if (x.sensorConfig && typeof x.sensorConfig === 'object') x.sensorConfig = { ...(a.sensorConfig || {}), ...x.sensorConfig };
    if (x.energyConsumedAtLastReset === 0) x.timeOfLastEnergyReset = iso();
    if (x.playback === 'playbackNext' || x.playback === 'playbackPrevious') {
      piste = ((piste - 1 + (x.playback === 'playbackNext' ? 1 : 2)) % 3) + 1;
      x.playback = 'playbackPlaying'; x.playbackAudio = { playItem: { title: 'Morceau simulé ' + piste, artist: 'Artiste simulé' } };
    }
    if ('blindsTargetLevel' in x) { bouger(d, x.blindsTargetLevel); delete x.blindsTargetLevel; }
    if ('blindsState' in x) { avancer(); bouger(d, x.blindsState === 'up' ? 0 : x.blindsState === 'down' ? 100 : a.blindsCurrentLevel); delete x.blindsState; }
    for (const k of Object.keys(x)) noter(d, k, x[k]);
    Object.assign(a, x);
    if ('colorHue' in x || 'colorSaturation' in x) a.colorMode = 'color';
    if ('colorTemperature' in x) a.colorMode = 'temperature';
    if ('isOn' in x && 'currentActivePower' in a) Object.assign(a, a.isOn ? { currentActivePower: 60.2, currentAmps: 0.4 } : { currentActivePower: 0, currentAmps: 0 });
  }
  const membres = (g) => appareils.filter((d) => d.deviceSet.some((s) => s.id === g));
  const set = (id, attributes) => poser(trouver(id), attributes);
  // Double du client de la bibliothèque (mêmes noms et paramètres que node_modules/dirigera/dist/api/*.js)
  const client = {
    devices: {
      list: async () => { avancer(); return copie(appareils); },
      get: async ({ id }) => { avancer(); return copie(trouver(id)); },
      setAttributes: async ({ id, attributes }) => set(id, attributes),
      setCustomName: async ({ id, customName }) => set(id, { customName }), // V2.5 etape equipement-nom (api/devices.js : PATCH [{attributes: {customName}}])
      startIdentifying: async ({ id }) => poser(trouver(id), { identifyStarted: iso(), identifyPeriod: 30 }, true),
      stopIdentifying: async ({ id }) => poser(trouver(id), { identifyPeriod: 0 }, true),
    },
    lights: {
      setIsOn: async ({ id, isOn }) => set(id, { isOn }),
      setLightLevel: async ({ id, lightLevel }) => set(id, { lightLevel }),
      setLightColor: async ({ id, colorHue, colorSaturation }) => set(id, { colorHue, colorSaturation }),
      setLightTemperature: async ({ id, colorTemperature }) => set(id, { colorTemperature }),
    },
    outlets: { setIsOn: async ({ id, isOn }) => set(id, { isOn }), resetEnergyConsumption: async ({ id }) => set(id, { energyConsumedAtLastReset: 0 }) },
    blinds: { setTargetLevel: async ({ id, blindsTargetLevel }) => set(id, { blindsTargetLevel }), setState: async ({ id, blindsState }) => set(id, { blindsState }) },
    airPurifiers: { setFanMode: async ({ id, fanMode }) => set(id, { fanMode }), setMotorState: async ({ id, motorState }) => set(id, { motorState }) },
    speakers: { setPlayback: async ({ id, playback }) => set(id, { playback }), setVolume: async ({ id, volume }) => set(id, { volume }) },
    motionSensors: {
      setOnDuration: async ({ id, onDuration }) => set(id, { sensorConfig: { onDuration } }),
      setScheduleOn: async ({ id, scheduleOn }) => set(id, { sensorConfig: { scheduleOn } }),
      setSchedule: async ({ id, schedule }) => set(id, { sensorConfig: { schedule } }),
    },
    controllers: { setControlMode: async ({ id, controlMode }) => set(id, { controlMode }) },
    deviceSets: {
      setIsOn: async ({ id, isOn }) => { if (!groupes.has(id)) throw new HttpError(404, 'Groupe absent du hub simulé.'); for (const d of membres(id)) if (d.isReachable !== false) poser(d, { isOn }); },
      setAttributes: async ({ id, attributes }) => { if (!groupes.has(id)) throw new HttpError(404, 'Groupe absent du hub simulé.'); for (const d of membres(id)) if (d.isReachable !== false) poser(d, attributes); },
      create: async ({ name, icon }) => { const g = { id: P + 'groupe-' + (groupes.size + 1) + '-' + horloge().toString(36), name, icon }; groupes.set(g.id, g); return { id: g.id }; },
      // deviceIds remplace la liste ; une lampe n'est que dans un groupe ; remoteLinkIds ajoutés aux liens des membres (mesures du 22/11, contrat « Groupes DIRIGERA »)
      updateConfiguration: async ({ id, deviceIds, remoteLinkIds }) => {
        const g = groupes.get(id); if (!g) throw new HttpError(404, 'Groupe absent du hub simulé.');
        if (Array.isArray(deviceIds)) for (const d of appareils) {
          if (deviceIds.includes(d.id)) d.deviceSet = [{ id: g.id, name: g.name, icon: g.icon }];
          else d.deviceSet = d.deviceSet.filter((s) => s.id !== id);
        }
        if (Array.isArray(remoteLinkIds)) for (const d of membres(id)) d.remoteLinks = [...new Set(d.remoteLinks.concat(remoteLinkIds))];
      },
      delete: async ({ id }) => { groupes.delete(id); for (const d of appareils) d.deviceSet = d.deviceSet.filter((s) => s.id !== id); },
    },
    hub: {
      status: async () => { avancer(); return copie(statut); },
      checkFirmwareUpdate: async () => { avancer(); },
      installFirmwareUpdate: async () => { if (statut.attributes.otaStatus === 'updateAvailable' && !ota) { ota = horloge(); Object.assign(statut.attributes, { otaState: 'updateInProgress', otaProgress: 0 }); } },
    },
  };
  const joint = () => { if (!hubJoignable) throw new HttpError(503, 'Hub DIRIGERA simulé injoignable.'); };
  // Exécutant de traductions.mjs (même forme que HUB de adapters/dirigera/ecriture.mjs)
  const X = { auHub: async (fn) => { joint(); return fn(client); }, sansRenvoyer: async (fn) => { joint(); return fn(client); }, sansRenvoi: async () => { joint(); return client; } };
  const versSimu = (e) => ({ ...e, id: 'simulateur:' + e.idNatif, hub: 'simulateur' });
  const cle = (d) => d.relationId || d.id;

  // Panneau : une ligne par équipement (relationId), état lisible, actions
  function etatDe(l) {
    const d = l[0], a = d.attributes;
    switch (d.deviceType) {
      case 'light': return { texte: a.isOn ? 'ON · ' + a.lightLevel + ' %' + (a.colorMode === 'color' && 'colorHue' in a ? ' · couleur' : 'colorTemperature' in a ? ' · ' + a.colorTemperature + ' K' : '') : 'OFF', on: a.isOn };
      case 'outlet': return { texte: a.isOn ? 'ON' + ('currentActivePower' in a ? ' · ' + nombre(a.currentActivePower, 1) + ' W' : '') : 'OFF', on: a.isOn };
      case 'blinds': return { texte: 'Position ' + a.blindsCurrentLevel + ' %' + (a.blindsState === 'down' ? ' · descend' : a.blindsState === 'up' ? ' · monte' : ''), on: a.blindsState !== 'stopped' };
      case 'airPurifier': return { texte: a.isOn ? 'ON · ' + a.fanMode : 'OFF', on: a.isOn };
      case 'speaker': return { texte: (a.playback === 'playbackPlaying' ? 'Lecture' : 'Pause') + ' · ' + (a.isMuted ? 'muet' : a.volume + ' %'), on: a.playback === 'playbackPlaying' };
      case 'environmentSensor': return { texte: nombre(a.currentTemperature, 1) + ' °C · PM2,5 ' + a.currentPM25, alarme: a.currentPM25 > 85 };
      case 'openCloseSensor': return { texte: a.isOpen ? 'Ouverte' : 'Fermée', on: a.isOpen };
      case 'motionSensor': { const lx = l.find((x) => 'illuminance' in x.attributes); return { texte: (a.isDetected ? 'Mouvement' : 'Calme') + (lx ? ' · ' + lx.attributes.illuminance + ' lx' : ''), on: a.isDetected }; }
      case 'occupancySensor': return { texte: a.isDetected ? 'Présence' : 'Personne', on: a.isDetected };
      case 'waterSensor': return { texte: a.waterLeakDetected ? 'Fuite' : 'Sèche', alarme: a.waterLeakDetected };
      case 'repeater': return { texte: 'Répète le signal' };
      default: { const lies = appareils.filter((x) => l.some((e) => x.remoteLinks.includes(e.id))).map((x) => x.attributes.customName); return { texte: lies.length ? 'Commande : ' + lies.join(', ') : 'Aucun appareil commandé' }; }
    }
  }
  const pile = (l) => l.map((d) => d.attributes.batteryPercentage).find((b) => typeof b === 'number');
  function panneau() {
    avancer();
    const lignes = [];
    const a = statut.attributes, enCours = a.otaState === 'updateInProgress';
    lignes.push({ id: statut.id, nom: a.customName, type: 'Hub', joignable: hubJoignable, actions: hubJoignable && !enCours ? [{ code: 'maj', libelle: a.otaStatus === 'updateAvailable' ? 'Retirer la mise à jour' : 'Annoncer une mise à jour' }] : [],
      etat: { texte: 'Logiciel ' + a.firmwareVersion + (enCours ? ' · installation ' + a.otaProgress + ' %' : a.otaStatus === 'updateAvailable' ? ' · mise à jour disponible' : ' · à jour') } });
    const vus = new Map();
    for (const d of appareils) { const k = cle(d); if (!vus.has(k)) vus.set(k, []); vus.get(k).push(d); }
    for (const [k, l] of vus) {
      const t = l[0].deviceType, b = pile(l), joignable = l.every((d) => d.isReachable !== false);
      const actions = (ACT[t] || []).map(([code, libelle]) => ({ code, libelle }));
      if (typeof b === 'number') actions.push({ code: 'pile', libelle: b < 20 ? 'Pile neuve' : 'Pile faible' });
      const e = etatDe(l);
      lignes.push({ id: k, nom: l[0].attributes.customName, type: [...new Set(l.map((d) => d.deviceType))].join(' + '), joignable, actions, etat: { ...e, texte: e.texte + (typeof b === 'number' ? ' · pile ' + b + ' %' : '') } });
    }
    return lignes;
  }
  // Appui sur le vrai appareil (sans passer par l'application) : l'application le voit à sa lecture suivante
  const basculer = (d) => poser(d, { isOn: !d.attributes.isOn }, true);
  function store(d) { avancer(); if (d.attributes.blindsState !== 'stopped') bouger(d, d.attributes.blindsCurrentLevel); else bouger(d, d.attributes.blindsCurrentLevel >= 50 ? 0 : 100); }
  function agir(k, action) {
    if (!ACTIONS.includes(action)) throw new HttpError(400, 'Action inconnue.');
    if (k === statut.id) {
      if (action === 'joignable') { hubJoignable = !hubJoignable; return; }
      if (action !== 'maj') throw new HttpError(400, 'Action non prévue pour le hub.');
      joint(); avancer();
      if (statut.attributes.otaState === 'updateInProgress') throw new HttpError(409, 'Installation en cours.');
      statut.attributes.otaStatus = statut.attributes.otaStatus === 'updateAvailable' ? 'upToDate' : 'updateAvailable';
      return;
    }
    const l = appareils.filter((d) => cle(d) === k);
    if (!l.length) throw new HttpError(404, 'Appareil absent du hub simulé.');
    if (action === 'joignable') { const v = !l.every((d) => d.isReachable !== false); for (const d of l) d.isReachable = v; return; }
    joint();
    if (l.some((d) => d.isReachable === false)) throw new HttpError(409, 'Appareil hors ligne : remettez-le en ligne.');
    const d = l[0], a = d.attributes, t = d.deviceType;
    if (action === 'pile') { for (const x of l) if (typeof x.attributes.batteryPercentage === 'number') x.attributes.batteryPercentage = x.attributes.batteryPercentage < 20 ? 90 : 15; return; }
    if (!(ACT[t] || []).some((x) => x[0] === action)) throw new HttpError(400, 'Action non prévue pour cet appareil.');
    if (action === 'bouton') {
      if (t === 'blinds') return store(d);
      if (t === 'speaker') return poser(d, { playback: a.playback === 'playbackPlaying' ? 'playbackPaused' : 'playbackPlaying' }, true);
      return basculer(d);
    }
    if (action === 'plus' || action === 'moins') { a.currentTemperature = Math.round((a.currentTemperature + (action === 'plus' ? 0.5 : -0.5)) * 10) / 10; return; }
    if (action === 'pollution') { a.currentPM25 = a.currentPM25 > 85 ? 6 : 92; a.vocIndex = a.currentPM25 > 85 ? 280 : 100; return; }
    if (action === 'porte') return poser(d, { isOpen: !a.isOpen }, true);
    if (action === 'fuite') return poser(d, { waterLeakDetected: !a.waterLeakDetected }, true);
    if (action === 'sombre') { const lx = l.find((x) => 'illuminance' in x.attributes); if (lx) lx.attributes.illuminance = lx.attributes.illuminance > 20 ? 5 : 120; return; }
    if (action === 'presence') {
      const v = !a.isDetected; poser(d, { isDetected: v }, true);
      // Capteur de mouvement : ses lampes liées passent ON à la détection (comme le hub)
      if (v) for (const x of appareils) if (x.remoteLinks.includes(d.id) && x.isReachable !== false && 'isOn' in x.attributes) poser(x, { isOn: true }, true);
      return;
    }
    // appui : appareils liés au premier mode (lampes et prises : bascule commune ; store : monte / descend / arrêt ; enceinte : lecture / pause)
    const lies = appareils.filter((x) => x.remoteLinks.includes(d.id) && x.isReachable !== false);
    if (!lies.length) return;
    if (lies.some((x) => 'isOn' in x.attributes)) { const v = !lies.some((x) => x.attributes.isOn === true); for (const x of lies) if ('isOn' in x.attributes) poser(x, { isOn: v }, true); }
    for (const x of lies) { if (x.deviceType === 'blinds') store(x); if (x.deviceType === 'speaker') poser(x, { playback: x.attributes.playback === 'playbackPlaying' ? 'playbackPaused' : 'playbackPlaying' }, true); }
  }

  return {
    X, client, panneau, agir, joignable: () => hubJoignable,
    // Lumières et prises au modèle commun (versModele de l'adaptateur DIRIGERA) ; salle(id) : pièce du rangement local
    lister: async (salle) => (await X.auHub((c) => c.devices.list())).filter((d) => d.type === 'light' || d.type === 'outlet').map((d) => ({ ...versModele(d), room: salle ? salle(d.id) : null })),
    relire: async (id, salle) => ({ ...versModele(await X.auHub((c) => c.devices.get({ id }))), room: salle ? salle(id) : null }),
    appliquer: (n, st, o) => appliquerAvec(X, n, st, o),
    ecrire: (element, cap, valeur, descripteur) => ecrireAvec(X, element, cap, valeur, descripteur),
    renommerEquipement: (idNatif, nom, e) => renommerAvec(X, e.elements, nom),
    // Équipements (versEquipements de l'adaptateur DIRIGERA), identifiants simulateur:… ; heures des capteurs tenues par le hub simulé
    equipements: async () => {
      const l = await X.auHub((c) => c.devices.list()), h = await X.auHub((c) => c.hub.status());
      return versEquipements(l, h, (id) => heures.get(id) || {}).map(versSimu);
    },
    // Appareils rangeables (pieces-registre.mjs) : premier élément de chaque équipement, hub exclu
    rangeables: () => {
      const vus = new Map();
      for (const d of [...appareils].sort((x, y) => x.id.localeCompare(y.id))) if (!vus.has(cle(d))) vus.set(cle(d), d);
      return [...vus.values()].map((d) => ({ id: d.id, nom: d.attributes.customName, genre: d.type === 'light' ? 'lumiere' : d.type === 'outlet' ? 'prise' : 'capteur' }));
    },
    ids: () => appareils.map((d) => d.id),
  };
}
// FIN
