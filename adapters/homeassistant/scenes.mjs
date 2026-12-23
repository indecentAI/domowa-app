// @zone homeassistant scenarios | Creation d'une scene dans Home Assistant (V2.6 etape scenes-dans-hub ; contrat « Scènes du hub » de .claude/rules/hubs.md) : entitesScene (contenu d'une scene de Domowa
// {lights, equipements} -> entites et etats voulus de la scene) et creerScene (POST /api/config/scene/config/<id>, celui de l'editeur de scenes de Home Assistant). Aussi employe par la source simulee.
// Lu dans le code de Home Assistant 2026.2.3 (paquet officiel) le 23/12/2026, absent de la documentation REST : components/config/scene.py et view.py (require_admin ; corps {name, entities: {entite:
// {state, attributs}}, metadata} ; ecrit scenes.yaml puis recharge les scenes en arriere-plan ; meme id = scene remplacee), components/<domaine>/reproduce_state.py (etat et attributs que chaque
// domaine sait rejouer) et editeur (identifiant = heure en ms ; metadata entity_only : l'entite seule, pas tout son appareil). scene.create n'est pas employe : sa scene disparait au redemarrage.
// Un reglage que Home Assistant ne sait pas rejouer n'est pas envoye et se retrouve dans ignores. Fondu : jamais enregistre dans une scene (choisi au lancement, scene.turn_on).
import { HttpError } from '../../core/http.mjs';
import { sleep } from '../../core/outils.mjs';
import { entiteDe, nomScene, SCENE_ENTITE } from './modele.mjs';

const objet = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const defini = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== null));
const onoff = (caps) => (v, st) => {
  const on = v.has('onoff') ? v.get('onoff') === true : st.state === 'on' ? true : st.state === 'off' ? false : null;
  if (on === null) return null;
  return on ? { state: 'on', ...(caps ? caps(v, objet(st.attributes)) : {}) } : { state: 'off' };
};
const luminosite = (pct) => (pct === undefined ? undefined : Math.round(Math.max(1, Math.min(100, pct)) * 255 / 100));
const teinte = (hue, sat) => ({ color_mode: 'hs', hs_color: [Math.round(hue) % 360, Math.min(100, Math.max(0, Math.round(sat * 100)))] });
const blanc = (k) => ({ color_mode: 'color_temp', color_temp_kelvin: Math.round(k) });
const texteEtat = (cap) => (v) => (v.has(cap) ? { state: String(v.get(cap)) } : null);
// Etats que water_heater sait rejouer (VALID_STATES de son reproduce_state.py)
const CHAUFFE_EAU = ['eco', 'electric', 'gas', 'heat_pump', 'high_demand', 'off', 'on', 'performance'];

// Domaine -> {caps gardees, f(valeurs par capacite, etat actuel) -> {state, ...attributs} | null}. OFF : aucun reglage (Home Assistant n'en rejoue pas) ; domaine absent : rien (valve, siren : non
// rejoues ; vacuum : son etat ferait partir ou rentrer le robot).
const D = {
  light: { caps: ['onoff', 'luminosite', 'couleur', 'temperature_couleur', 'prereglage'], f: onoff((v, a) => {
    const c = v.get('couleur'), k = v.get('temperature_couleur');
    const mode = c && (k === undefined || a.color_mode !== 'color_temp') ? teinte(c.hue, c.sat) : k !== undefined ? blanc(k) : {};
    return { ...defini({ brightness: luminosite(v.get('luminosite')), effect: v.get('prereglage') }), ...mode };
  }) },
  switch: { caps: ['onoff'], f: onoff() },
  input_boolean: { caps: ['onoff'], f: onoff() },
  remote: { caps: ['onoff'], f: onoff() },
  climate: { caps: ['onoff', 'mode', 'consigne_temperature', 'consigne_plage', 'consigne_humidite', 'vitesse_predefinie', 'prereglage', 'sens'], f: (v, st) => {
    const state = v.has('mode') ? String(v.get('mode')) : v.get('onoff') === false ? 'off' : st.state;
    if (!state || state === 'unavailable' || state === 'unknown') return null;
    if (state === 'off') return { state };
    const p = v.get('consigne_plage'), plage = p && (state === 'heat_cool' || !v.has('consigne_temperature'));
    return { state, ...(plage ? { target_temp_low: p.bas, target_temp_high: p.haut } : defini({ temperature: v.get('consigne_temperature') })),
      ...defini({ humidity: v.get('consigne_humidite'), fan_mode: v.get('vitesse_predefinie'), preset_mode: v.get('prereglage'), swing_mode: v.get('sens') }) };
  } },
  water_heater: { caps: ['onoff', 'mode', 'consigne_temperature', 'absence'], f: (v, st) => {
    const state = v.has('mode') ? String(v.get('mode')) : v.has('onoff') ? (v.get('onoff') ? 'on' : 'off') : st.state;
    if (!CHAUFFE_EAU.includes(state)) return null;
    return state === 'off' ? { state } : { state, ...defini({ temperature: v.get('consigne_temperature'), away_mode: v.has('absence') ? (v.get('absence') ? 'on' : 'off') : undefined }) };
  } },
  humidifier: { caps: ['onoff', 'mode', 'consigne_humidite'], f: onoff((v) => defini({ mode: v.get('mode'), humidity: v.get('consigne_humidite') })) },
  // direction et oscillating absents de la scene : Home Assistant les enverrait vides (erreur) ; donc toujours ceux de l'etat actuel quand la scene ne les choisit pas
  fan: { caps: ['onoff', 'vitesse', 'prereglage', 'oscillation', 'sens'], f: onoff((v, a) => defini({ percentage: v.get('vitesse') > 0 ? Math.round(v.get('vitesse')) : undefined, preset_mode: v.get('prereglage'),
    oscillating: v.has('oscillation') ? v.get('oscillation') : a.oscillating, direction: v.has('sens') ? v.get('sens') : a.direction })) },
  // position 100 = ouvert pour Home Assistant (0 % = ouvert dans l'application) ; position ou lamelles non choisies : celles de l'etat actuel (sinon Home Assistant ouvrirait ou fermerait en entier)
  cover: { caps: ['position', 'inclinaison'], f: (v, st) => {
    const a = objet(st.attributes), p = v.has('position') ? 100 - v.get('position') : a.current_position;
    const state = typeof p === 'number' ? (p > 0 ? 'open' : 'closed') : ['open', 'closed'].includes(st.state) ? st.state : null;
    return state && { state, ...defini({ current_position: p, current_tilt_position: v.has('inclinaison') ? v.get('inclinaison') : a.current_tilt_position }) };
  } },
  // etat « on » : jamais la lecture ni l'arret en cours (une scene ne les garde pas)
  media_player: { caps: ['onoff', 'volume', 'muet', 'source', 'mode'], f: (v) => (v.get('onoff') === false ? { state: 'off' } : { state: 'on',
    ...defini({ volume_level: v.has('volume') ? Math.round(v.get('volume')) / 100 : undefined, is_volume_muted: v.get('muet'), source: v.get('source'), sound_mode: v.get('mode') }) }) },
  number: { caps: ['niveau'], f: texteEtat('niveau') },
  input_number: { caps: ['niveau'], f: texteEtat('niveau') },
  select: { caps: ['source'], f: texteEtat('source') },
  input_select: { caps: ['source'], f: texteEtat('source') },
};

// {lights, equipements} (format de scenarios.json) et etats actuels (GET /api/states) -> {entities, ignores: [{nom, libelle}]}
export function entitesScene({ lights = [], equipements = [] }, etats) {
  const actuel = new Map((Array.isArray(etats) ? etats : []).filter((s) => s && typeof s.entity_id === 'string').map((s) => [s.entity_id, s]));
  const entities = {}, ignores = [];
  for (const l of lights) {
    const e = entiteDe(l.id);
    if (!e || !actuel.has(e) || !/^(light|switch)\./.test(e)) { ignores.push({ nom: l.name, libelle: '' }); continue; }
    if (!l.on) { entities[e] = { state: 'off' }; continue; }
    if (l.seul || e.startsWith('switch.')) { entities[e] = { state: 'on' }; continue; }
    entities[e] = { state: 'on', ...defini({ brightness: luminosite(l.level) }), ...(l.mode === 'color' ? teinte(l.hue, l.sat) : l.mode === 'temperature' ? blanc(l.kelvin) : {}) };
  }
  const parEntite = new Map();
  for (const l of equipements) { const e = entiteDe(l.element) || l.element; if (!parEntite.has(e)) parEntite.set(e, []); parEntite.get(e).push(l); }
  for (const [e, ls] of parEntite) {
    const d = Object.hasOwn(D, e.split('.')[0]) && entiteDe(ls[0].element) ? D[e.split('.')[0]] : null, st = actuel.get(e);
    const gardees = d && st ? ls.filter((l) => d.caps.includes(l.cap)) : [];
    const r = gardees.length ? d.f(new Map(gardees.map((l) => [l.cap, l.valeur])), st) : null;
    if (r) entities[e] = r;
    for (const l of ls) if (!r || !gardees.includes(l)) ignores.push({ nom: l.nom, libelle: l.libelle || '' });
  }
  return { entities, ignores };
}

// acces : {etats() -> GET /api/states, poster(chemin, corps)} ; POST envoye une seule fois, puis liste relue jusqu'a voir la scene (rechargement en arriere-plan) :
// id null = enregistree mais pas (encore) visible (configuration.yaml sans « scene: !include scenes.yaml », ou Home Assistant lent)
export async function creerScene(acces, contenu, { cle = Date.now(), essais = 5, pause = 800 } = {}) {
  const name = nomScene(contenu.nom), avant = await acces.etats();
  const { entities, ignores } = entitesScene(contenu, avant);
  const noms = Object.keys(entities);
  if (!noms.length) throw new HttpError(400, 'Home Assistant ne sait garder aucun de ces réglages dans une scène.');
  const est = (s, k) => s && SCENE_ENTITE.test(String(s.entity_id)) && String(objet(s.attributes).id) === String(k);
  while (avant.some((s) => est(s, cle))) cle++; // jamais une scene existante remplacee
  await acces.poster('/api/config/scene/config/' + cle, { name, entities, metadata: Object.fromEntries(noms.map((e) => [e, { entity_only: true }])) });
  for (let i = 0; i < essais; i++) {
    if (i) await sleep(pause);
    const l = await Promise.resolve(acces.etats()).catch(() => []), s = (Array.isArray(l) ? l : []).find((x) => est(x, cle));
    if (s) return { id: s.entity_id, ignores };
  }
  return { id: null, ignores };
}
// FIN
