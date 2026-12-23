// @zone appareils equipements | Traductions DIRIGERA sans la bibliotheque (V2.3 simu-dirigera : sorties de ecriture.mjs et index.mjs, comportement inchange ; aussi employees par la source simulee) ; ecriture generique (V2.1 etape ecriture-generique ; cartes du 21/11, section 18) : ecrire(element, cap, valeur, descripteur) traduit une capacite
// deja validee par le coeur (core/capacites.mjs valider : ecriture declaree, bornes, options) vers UNE fonction de la bibliotheque, liste fermee ci-dessous (node_modules/dirigera/dist/api/*.js lus :
// devices.setAttributes et startIdentifying / stopIdentifying, outlets.resetEnergyConsumption, blinds.setTargetLevel et setState, airPurifiers.setFanMode et setMotorState, speakers.setPlayback et
// setVolume, motionSensors.setOnDuration, setScheduleOn et setSchedule, controllers.setControlMode, deviceSets.setIsOn, hub.checkFirmwareUpdate et installFirmwareUpdate ; V2.1 etape
// telecommande-lampes : deviceSets.setAttributes (luminosite, blanc du groupe), create, updateConfiguration, delete (lier)).
// Formats : PATCH /devices/:id [{attributes}] (jamais renvoye par got) ; PUT (identifier, mise a jour du hub) : instance sans renvoi (connexion.mjs, sansRenvoi : got renvoie PUT apres un 5xx).
// Capacite sans traduction : 400 « Commande non prise en charge » (jamais de route generique vers le hub). Aucune valeur ni identifiant journalise.
import { HttpError } from '../../core/http.mjs';
import { withTimeout, sleep } from '../../core/outils.mjs';
import { horaire, planLier } from './modele.mjs';

// x : executant {auHub(fn), sansRenvoyer(fn), sansRenvoi()} (fn recoit un client de la bibliotheque dirigera, ou son double de la source simulee : adapters/simulateur/dirigera.mjs)
export function traductions(x) {
const { auHub, sansRenvoyer, sansRenvoi } = x;
const attr = (id, attributes) => auHub((c) => c.devices.setAttributes({ id, attributes }));

// Traductions (element = identifiant DIRIGERA de l'appareil, ou du hub, ou du groupe pour groupe_onoff : d.groupe)
const T = {
  onoff: (id, v) => attr(id, { isOn: v }),
  demarrage: (id, v) => attr(id, { startupOnOff: v }),
  verrou_enfant: (id, v) => attr(id, { childLock: v }),
  voyant: (id, v) => attr(id, { statusLight: v }),
  muet: (id, v) => attr(id, { isMuted: v }),
  identifier: (id) => sansRenvoyer((c) => c.devices.startIdentifying({ id })),
  identifier_arret: (id) => sansRenvoyer((c) => c.devices.stopIdentifying({ id })),
  remise_energie: (id) => auHub((c) => c.outlets.resetEnergyConsumption({ id })),
  position: (id, v) => auHub((c) => c.blinds.setTargetLevel({ id, blindsTargetLevel: v })),
  ouverture: (id, v) => auHub((c) => c.blinds.setState({ id, blindsState: v })),
  vitesse_predefinie: (id, v) => auHub((c) => c.airPurifiers.setFanMode({ id, fanMode: v })),
  niveau: (id, v) => auHub((c) => c.airPurifiers.setMotorState({ id, motorState: v })),
  lecture: (id, v) => auHub((c) => c.speakers.setPlayback({ id, playback: v })),
  volume: (id, v) => auHub((c) => c.speakers.setVolume({ id, volume: v })),
  // playbackModes : objet complet relu sur le hub, seul shuffle change (format partiel non documente)
  aleatoire: async (id, v) => {
    const d = await auHub((c) => c.devices.get({ id }));
    const m = d && d.attributes && d.attributes.playbackModes;
    if (!m || typeof m !== 'object') throw new HttpError(409, 'Modes de lecture inconnus : relisez l\'enceinte.');
    return attr(id, { playbackModes: { ...m, shuffle: v } });
  },
  duree_allumage: (id, v) => auHub((c) => c.motionSensors.setOnDuration({ id, onDuration: v })),
  programmation: (id, v) => auHub((c) => c.motionSensors.setScheduleOn({ id, scheduleOn: v })),
  horaire: (id, v) => auHub((c) => c.motionSensors.setSchedule({ id, schedule: horaire(v) })),
  mode_commande: (id, v) => auHub((c) => c.controllers.setControlMode({ id, controlMode: v })),
  groupe_onoff: (id, v, d) => auHub((c) => c.deviceSets.setIsOn({ id: groupe(d), isOn: v })),
  groupe_luminosite: (id, v, d) => auHub((c) => c.deviceSets.setAttributes({ id: groupe(d), attributes: { lightLevel: v } })),
  groupe_temperature: (id, v, d) => auHub((c) => c.deviceSets.setAttributes({ id: groupe(d), attributes: { colorTemperature: v } })),
  lier: (element, id) => lier(element, id),
  maj_rechercher: () => sansRenvoyer((c) => c.hub.checkFirmwareUpdate()),
  maj_installer: () => sansRenvoyer((c) => c.hub.installFirmwareUpdate()),
};

const groupe = (d) => { if (!d || typeof d.groupe !== 'string') throw new HttpError(409, 'Aucun groupe du hub.'); return d.groupe; };

// V2.1 etape telecommande-lampes : ajout de l'appareil v aux appareils commandes par l'element (mode) de telecommande id. Groupe temporaire « Domo-wa liens » (deviceSets.create), l'appareil
// seul dedans avec remoteLinkIds [element] (updateConfiguration), lien relu sur le hub (jusqu'a 3 s), puis TOUJOURS : groupe temporaire supprime et groupes d'origine de l'appareil remis avec
// leur liste complete (planLier). Requetes sans renvoi (sansRenvoi : un POST ou DELETE renvoye creerait ou supprimerait deux fois). Aucun nom ni identifiant journalise.
async function lier(element, id) {
  const c = await sansRenvoi();
  const p = planLier(await withTimeout(c.devices.list()), element, id);
  if (p.erreur === 'telecommande') throw new HttpError(404, 'Télécommande introuvable sur le hub.');
  if (p.erreur === 'appareil') throw new HttpError(404, 'Appareil introuvable sur le hub.');
  if (p.erreur === 'deja') throw new HttpError(409, 'Déjà commandé par ce mode.');
  const g = await withTimeout(c.deviceSets.create({ name: 'Domo-wa liens', icon: 'lighting_table_lamp' }));
  if (!g || typeof g.id !== 'string') throw new HttpError(502, 'Le hub n\'a pas créé le groupe temporaire.');
  let lie = false, restes = 0;
  try {
    await withTimeout(c.deviceSets.updateConfiguration({ id: g.id, deviceIds: [id], remoteLinkIds: [element] }));
    for (let i = 0; i < 3 && !lie; i++) {
      await sleep(1000);
      const d = (await withTimeout(c.devices.list())).find((x) => x && x.id === id);
      lie = !!(d && Array.isArray(d.remoteLinks) && d.remoteLinks.includes(element));
    }
  } finally {
    try { await withTimeout(c.deviceSets.delete({ id: g.id })); } catch (e) { restes++; }
    for (const x of p.groupes) { try { await withTimeout(c.deviceSets.updateConfiguration({ id: x.id, deviceIds: x.deviceIds })); } catch (e) { restes++; } }
  }
  if (restes) throw new HttpError(502, lie ? 'Lampe ajoutée, mais un groupe du hub est à vérifier dans l\'application IKEA (« Domo-wa liens » ou groupe d\'origine).' : 'Lampe non ajoutée ; un groupe du hub est à vérifier dans l\'application IKEA.');
  if (!lie) throw new HttpError(502, 'Le hub n\'a pas ajouté la lampe à ce mode.');
}
return T;
}

// Valeur deja validee par le coeur ; la duree du capteur est refusee (400) si elle n'est pas en minutes entieres. options (V2.2, parametres d'une commande) : aucune commande DIRIGERA n'en prend, elles sont ignorees
export async function ecrireAvec(x, element, cap, valeur, descripteur) {
  const f = traductions(x)[cap];
  if (!f) throw new HttpError(400, 'Commande non prise en charge pour cet appareil.');
  if (cap === 'duree_allumage' && (!Number.isInteger(valeur) || valeur < 60 || valeur % 60)) throw new HttpError(400, 'Durée en minutes entières attendue.');
  await f(element, valeur, descripteur);
}
// V2.5 etape equipement-nom : nom d'un equipement = customName de chacun de ses appareils (devices.setCustomName de la bibliotheque, api/devices.js lu le 10/12/2026 :
// PATCH devices/:id [{attributes: {customName}}], comme l'application IKEA ; jamais renvoye par got) ; le hub n'a pas de nom d'origine (null : 400). Element du hub lui-meme : jamais (versEquipements).
export async function renommerAvec(x, elements, nom) {
  if (typeof nom !== 'string' || !nom) throw new HttpError(400, 'Le hub DIRIGERA n\'a pas de nom d\'origine : choisissez un nom.');
  for (const id of elements) await x.auHub((c) => c.devices.setCustomName({ id, customName: nom }));
}
// V2.6 etape scenes-dans-hub : contenu d'une scene de Domowa {lights, equipements} -> actions d'une scene du hub (types/Scene.d.ts et README de la bibliotheque 2.2.1 : {type: 'device', enabled,
// deviceId, attributes}, une par appareil, memes attributs que les commandes ci-dessus) ; reglage sans attribut equivalent : ignores. OFF : isOn seul. Purificateur : fanMode l'emporte sur motorState
// (deux facons de choisir la meme vitesse). Fondu : absent d'une scene du hub.
const ATTR_SCENE = { onoff: 'isOn', position: 'blindsTargetLevel', vitesse_predefinie: 'fanMode', niveau: 'motorState', volume: 'volume', muet: 'isMuted' };
export function actionsScene({ lights = [], equipements = [] }) {
  const actions = [], ignores = [], ajouter = (deviceId, attributes) => actions.push({ type: 'device', enabled: true, deviceId, attributes });
  for (const l of lights) {
    const a = { isOn: l.on === true };
    if (l.on && !l.seul) {
      if (l.level !== undefined) a.lightLevel = l.level;
      if (l.mode === 'color') { a.colorHue = l.hue; a.colorSaturation = l.sat; } else if (l.mode === 'temperature') a.colorTemperature = l.kelvin;
    }
    ajouter(l.id, a);
  }
  const par = new Map();
  for (const l of equipements) { if (!par.has(l.element)) par.set(l.element, []); par.get(l.element).push(l); }
  for (const [id, ls] of par) {
    const off = ls.some((l) => l.cap === 'onoff' && l.valeur === false), modes = ls.some((l) => l.cap === 'vitesse_predefinie'), a = {};
    for (const l of ls) {
      if (off && l.cap !== 'onoff') continue;
      if (!Object.hasOwn(ATTR_SCENE, l.cap) || (l.cap === 'niveau' && modes)) { ignores.push({ nom: l.nom, libelle: l.libelle || '' }); continue; }
      a[ATTR_SCENE[l.cap]] = l.valeur;
    }
    if (Object.keys(a).length) ajouter(id, a);
  }
  return { actions, ignores };
}
// Commande d'une lumiere ou d'une prise (format ancien, core/appareils.mjs appliquer) : ON puis niveau puis couleur ou temperature ; x : executant comme ci-dessus.
// V2.4 etape scenes-modele : o.transition (s, entier > 0) = transitionTime (ms) de setLightLevel, setLightColor, setLightTemperature (api/lights.js de la bibliotheque) ;
// setIsOn n'en a pas : ON/OFF immediat.
export async function appliquerAvec(x, n, st, o = {}) {
  const id = n.id, { auHub } = x;
  const tt = Number.isInteger(o && o.transition) && o.transition > 0 ? { transitionTime: o.transition * 1000 } : {};
  if (n.type === 'outlet') {
    if (st.level !== undefined || st.mode !== undefined || st.on === undefined) return;
    await auHub((c) => c.outlets.setIsOn({ id, isOn: st.on }));
    return;
  }
  if (st.on === false) { await auHub((c) => c.lights.setIsOn({ id, isOn: false })); return; }
  if (st.on === true) await auHub((c) => c.lights.setIsOn({ id, isOn: true }));
  if (st.level !== undefined) await auHub((c) => c.lights.setLightLevel({ id, lightLevel: st.level, ...tt }));
  if (st.mode === 'color') {
    if (!n.caps.color) throw new Error('couleur non gérée');
    await auHub((c) => c.lights.setLightColor({ id, colorHue: st.hue, colorSaturation: st.sat, ...tt }));
  } else if (st.mode === 'temperature') {
    if (!n.caps.ctemp) throw new Error('température non gérée');
    await auHub((c) => c.lights.setLightTemperature({ id, colorTemperature: st.kelvin, ...tt }));
  }
}
// FIN
