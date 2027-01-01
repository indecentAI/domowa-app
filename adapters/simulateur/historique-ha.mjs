// @zone source-simulee | Passé du Home Assistant simulé (étape historique-simule, demande du 31/12 : l'écran « Historique » sur chaque appareil simulé, « des données fictives sur 12 mois, calculées à
// partir d'aléatoires en gaussienne plutôt qu'enregistrées ») : douze mois d'états et de statistiques fictifs, calculés à la demande : une journée type par entité, heures et valeurs écartées par un
// tirage gaussien (gauss) dont la graine est la date : toujours les mêmes pour une même heure ; puis les vrais changements faits depuis l'activation (journal, en mémoire). Rendus au format de GET /api/history/period et de recorder/statistics_during_period : lus par le VRAI code de l'adaptateur Home Assistant (historique.mjs : serieAvec).
// Rien n'est écrit sur le disque ni journalisé.
const HEURE = 3600000, JOUR = 24 * HEURE, GARDE = 365 * JOUR, PAS = HEURE / 2, MAX_JOURNAL = 5000;
// Nombre de 0 à 1 tiré d'un texte (toujours le même)
function hasard(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); h = Math.imul(h ^ (h >>> 15), 2246822507); return ((h ^ (h >>> 13)) >>> 0) / 4294967296; }
// Écart gaussien : moyenne 0, écart type 1 (Box-Muller), borné à ± 3
const gauss = (s) => Math.max(-3, Math.min(3, Math.sqrt(-2 * Math.log(1 - hasard(s))) * Math.cos(2 * Math.PI * hasard(s + '~'))));
const heure = (t) => { const d = new Date(t); return d.getHours() + d.getMinutes() / 60; };
const bosse = (h, c, l) => Math.exp(-(((h - c) / l) ** 2));
// Mesures : entité -> {clé (state ou attribut) : [valeur de (heure du jour, saison -1 été à 1 hiver, écart gaussien), décimales]}
const MESURES = {
  'sensor.simu_temperature': { state: [(h, s, b) => 21.4 - 1.6 * s + 0.9 * bosse(h, 17, 5) - 0.7 * bosse(h, 5, 3) + 0.14 * b, 1] },
  'sensor.simu_radiateur_temperature': { state: [(h, s, b) => 20 - 0.8 * s + 1 * bosse(h, 19, 3.5) - 1.4 * bosse(h, 4, 3) + 0.14 * b, 1] },
  'sensor.simu_radiateur_signal': { state: [(h, s, b) => -64 + 2.8 * b, 0] },
  'sensor.simu_puissance': { state: [(h, s, b) => 85 + 40 * s + 160 * bosse(h, 7.5, 1.2) + 420 * bosse(h, 19.5, 2) + 21 * b, 1] },
  'sensor.simu_mosquitto_cpu': { state: [(h, s, b) => 0.2 + 0.17 * b, 1] },
  'climate.simu_radiateur': { current_temperature: [(h, s, b) => 19.6 + 0.9 * bosse(h, 19, 3.5) - 1.4 * bosse(h, 4, 3) + 0.1 * b, 1] },
  'climate.simu_clim': { current_temperature: [(h, s, b) => 24 + 2.4 * bosse(h, 16, 4) + 0.14 * b, 1] },
  'water_heater.simu_ballon': { current_temperature: [(h, s, b) => 50 + 5 * bosse(h, 5, 3) - 6 * bosse(h, 20.5, 2) + 0.21 * b, 0] },
  'humidifier.simu_deshu': { current_humidity: [(h, s, b) => 57 + 8 * bosse(h, 8, 1.5) + 5 * bosse(h, 20, 2) + 0.7 * b, 0] },
  'air_quality.simu_air': { state: [(h, s, b) => 6 + 24 * bosse(h, 19.5, 1) + 1.75 * b, 0], particulate_matter_10: [(h, s, b) => 11 + 30 * bosse(h, 19.5, 1) + 2.1 * b, 0], carbon_dioxide: [(h, s, b) => 520 + 520 * bosse(h, 21.5, 3) + 260 * bosse(h, 6, 3) + 17.5 * b, 0] },
  'device_tracker.simu_telephone': { battery_level: [(h, s, b) => 100 - 3.2 * ((h - 7 + 24) % 24) + 0.7 * b, 0] },
};
// Journée type : entité -> (r : tirage gaussien ramené entre 0 et 1, centré sur 0,5, selon le jour et un numéro, j : jour de la semaine, 0 = dimanche) => [[heure, changements {state?, attributs}]], heures croissantes
const LAMPE = (allume) => (r) => [[6.8 + r(1) * 0.5, allume], [8 + r(2) * 0.6, { state: 'off', brightness: null, color_mode: null }], [17.6 + r(3), allume], [22.5 + r(4), { state: 'off', brightness: null, color_mode: null }]];
const onOff = (l) => (r) => l.flatMap(([h, duree], k) => { const a = h + r(k); return [[a, { state: 'on' }], [a + duree * (0.5 + r(k + 20)), { state: 'off' }]]; });
const TOURNEE = { mouvement: [[6.5, 0.1], [7.6, 0.2], [12.1, 0.1], [17.8, 0.3], [19.2, 0.2], [21.4, 0.1]], porte: [[7.9, 0.03], [12.3, 0.02], [17.7, 0.04], [19.9, 0.02]] };
const semaine = (j) => j > 0 && j < 6, chaqueN = (r, n) => r.un(9) * n < 1; // r.un : tirage uniforme (un jour sur n)
const JOURNEE = {
  'light.simu_couleur': (r) => { const c = LAMPE({ state: 'on', brightness: Math.round(120 + 135 * r(5)), color_mode: 'color_temp', color_temp_kelvin: 2700 + 100 * Math.round(20 * r(6)) })(r); c.splice(3, 0, [20.6 + r(7), { state: 'on', brightness: 90, color_mode: 'hs' }]); return c; },
  'light.simu_blanc': (r) => LAMPE({ state: 'on', brightness: Math.round(100 + 155 * r(5)), color_mode: 'color_temp', color_temp_kelvin: 2300 + 100 * Math.round(14 * r(6)) })(r),
  'light.simu_variateur': (r) => LAMPE({ state: 'on', brightness: Math.round(60 + 195 * r(5)), color_mode: 'brightness' })(r),
  'light.simu_simple': (r) => LAMPE({ state: 'on', color_mode: 'onoff' })(r),
  'switch.simu_prise': onOff([[7, 1], [18.5, 4]]),
  'switch.simu_radiateur_verrou': (r) => (chaqueN(r, 4) ? [[10 + r(1), { state: 'on' }], [18 + r(2), { state: 'off' }]] : []),
  'switch.simu_mosquitto': (r) => (chaqueN(r, 6) ? [[3, { state: 'off' }], [3.05, { state: 'on' }]] : []),
  'climate.simu_radiateur': (r, j) => [[0, { state: 'heat', temperature: 17, preset_mode: 'eco', hvac_action: 'idle' }], [6 + r(1) * 0.3, { temperature: 20, preset_mode: 'comfort', hvac_action: 'heating' }], [8.5, { hvac_action: 'idle' }],
    ...(semaine(j) ? [[8.7, { state: 'auto', temperature: 18, preset_mode: 'eco' }]] : []), [17 + r(2) * 0.4, { state: 'heat', temperature: 20.5, preset_mode: 'comfort', hvac_action: 'heating' }], [20 + r(3), { hvac_action: 'idle' }], [22.5, { temperature: 17, preset_mode: 'eco' }]],
  'climate.simu_clim': (r) => [[0, { state: 'off' }], [12.5 + r(1), { state: 'cool', fan_mode: 'high', swing_mode: 'on' }], [15 + r(2), { fan_mode: 'low' }], [18.5 + r(3), { state: 'heat_cool', target_temp_low: 19 + Math.round(2 * r(4)), swing_mode: 'off' }], [22 + r(5), { state: 'off' }]],
  'water_heater.simu_ballon': (r) => [[2, { state: 'performance', operation_mode: 'performance', temperature: 60 }], [6 + r(1) * 0.5, { state: 'eco', operation_mode: 'eco', temperature: 55 }]],
  'humidifier.simu_deshu': (r) => [[0, { state: 'off', action: 'off' }], [7.5 + r(1) * 0.5, { state: 'on', mode: 'auto', action: 'drying' }], [11 + r(2), { action: 'idle' }], [19.5, { action: 'drying', humidity: 45 + 5 * Math.round(2 * r(3)) }], [22, { mode: 'sleep' }]],
  'fan.simu_ventilo': (r) => [[13 + r(1), { state: 'on', percentage: 33, oscillating: false }], [15 + r(2), { percentage: 66, oscillating: true }], [18 + r(3), { state: 'off', percentage: 0, oscillating: false }]],
  'fan.simu_plafond': (r) => [[7 + r(1), { state: 'on', percentage: 33, preset_mode: null }], [9 + r(2), { state: 'off', percentage: 0 }], [16 + r(3), { state: 'on', percentage: 50, direction: chaqueN(r, 3) ? 'reverse' : 'forward' }], [20 + r(4), { percentage: 83 }], [22.5 + r(5) * 0.5, { percentage: 17, preset_mode: 'sleep' }]],
  'cover.simu_volet': (r) => [[7.2 + r(1) * 0.4, { state: 'open', current_position: 100 }], [13 + r(2), { current_position: 40 + 10 * Math.round(3 * r(4)) }], [16.5, { current_position: 100 }], [20 + r(3), { state: 'closed', current_position: 0 }]],
  'cover.simu_garage': (r, j) => (semaine(j) ? [[8, { state: 'open' }], [8.1, { state: 'closed' }], [18 + r(1) * 0.5, { state: 'open' }], [18.7, { state: 'closed' }]] : []),
  'valve.simu_arrosage': (r) => (chaqueN(r, 2) ? [] : [[6, { state: 'open' }], [6.4 + r(1) * 0.3, { state: 'closed' }]]),
  'lock.simu_porte': (r) => [[7.9 + r(1) * 0.1, { state: 'unlocked' }], [8.1, { state: 'locked' }], [17.7 + r(2) * 0.2, { state: 'unlocked' }], [22 + r(3), { state: 'locked' }]],
  'alarm_control_panel.simu_alarme': (r, j) => [[6.5 + r(1) * 0.2, { state: 'disarmed' }], ...(semaine(j) ? [[8.2, { state: 'armed_away' }], [17.6 + r(2) * 0.1, { state: 'disarmed' }]] : []), [23, { state: 'armed_night' }]],
  'siren.simu_sirene': (r) => (chaqueN(r, 5) ? [[11 + r(1), { state: 'on' }], [11.02 + r(1), { state: 'off' }]] : []),
  'media_player.simu_tele': (r) => [[0, { state: 'off' }], [18.8 + r(1) * 0.5, { state: 'playing', source: 'HDMI 1', volume_level: 0.25 }], [20.4, { state: 'paused' }], [20.7, { state: 'playing', source: 'HDMI 2', volume_level: 0.3 + Math.round(3 * r(2)) / 20 }], [22.6 + r(3), { state: 'off' }]],
  'remote.simu_telecommande': (r) => [[0, { state: 'off' }], [18.8 + r(1) * 0.5, { state: 'on', current_activity: 'Musique' }], [20.7, { current_activity: 'Film' }], [22.6 + r(3), { state: 'off' }]],
  'vacuum.simu_robot': (r, j) => (semaine(j) ? [[10, { state: 'cleaning', battery_level: 90 }], [11 + r(1) * 0.4, { state: 'returning', battery_level: 45 }], [11.5, { state: 'docked' }], [14, { battery_level: 100 }]] : []),
  'lawn_mower.simu_tondeuse': (r) => (chaqueN(r, 2) ? [[14, { state: 'mowing' }], [15 + r(1), { state: 'docked' }]] : []),
  'number.simu_minuterie': (r) => (chaqueN(r, 2) ? [[19 + r(1), { state: String(5 * Math.round(1 + 8 * r(2))) }]] : []),
  'select.simu_mode': () => [[8.5, { state: 'eco' }], [17, { state: 'normal' }]],
  'input_boolean.simu_vacances': (r) => (chaqueN(r, 5) ? [[9, { state: 'on' }], [20, { state: 'off' }]] : []),
  'input_number.simu_consigne': (r) => [[8 + r(1), { state: String(19 + Math.round(4 * r(2)) / 2) }], [18, { state: '17' }]],
  'input_select.simu_ambiance': (r, j) => [[7, { state: 'Calme' }], ...(j === 6 ? [[20, { state: 'Fête' }]] : []), [22.8 + r(1) * 0.5, { state: 'Nuit' }]],
  'binary_sensor.simu_porte': onOff(TOURNEE.porte),
  'binary_sensor.simu_mouvement': onOff(TOURNEE.mouvement),
  'binary_sensor.simu_fuite': (r) => (chaqueN(r, 8) ? [[15 + r(1), { state: 'on' }], [15.4 + r(1), { state: 'off' }]] : []),
};
const PRESENCE = (r, j) => (semaine(j) ? [[8.1 + r(1) * 0.1, { state: 'not_home' }], [17.6 + r(2) * 0.1, { state: 'home' }]] : [[14 + r(1), { state: 'not_home' }], [16.5 + r(2), { state: 'home' }]]);
const graine = (e) => (e === 'person.simu_occupant' || e === 'device_tracker.simu_telephone' ? 'presence' : e);
const journee = (e) => (graine(e) === 'presence' ? PRESENCE : JOURNEE[e]);
export const ENTITES_PASSEES = Object.freeze([...new Set([...Object.keys(MESURES), ...Object.keys(JOURNEE), 'person.simu_occupant', 'device_tracker.simu_telephone'])]);

const poser = (s, patch) => { const { state, ...a } = patch; return { state: state === undefined ? s.state : state, attributes: { ...s.attributes, ...a } }; };
// Passé d'un Home Assistant simulé, activé à t0 : suivre(etats) note les changements ; lire et lireStat : mêmes réponses que obtenir (GET /api/history/period) et lireStatistiques (registre.mjs)
export function creerPasse(etats, t0) {
  const journal = new Map(), copie = (x) => JSON.parse(JSON.stringify(x)), empreintes = new Map();
  function suivre(l, t) {
    for (const s of l) {
      const x = JSON.stringify([s.state, s.attributes]);
      if (empreintes.get(s.entity_id) === x) continue;
      empreintes.set(s.entity_id, x);
      const j = journal.get(s.entity_id) || [];
      j.push({ t, state: s.state, attributes: copie(s.attributes) });
      if (j.length > MAX_JOURNAL) j.splice(1, j.length - MAX_JOURNAL);
      journal.set(s.entity_id, j);
    }
  }
  suivre(etats, t0);
  // Mesure à l'heure t, avant t0 : elle rejoint la valeur de départ dans les trois dernières heures
  function mesure(e, cle, t) {
    const [f, dec] = MESURES[e][cle], v = (x) => f(heure(x), Math.cos(((x / JOUR - 15) / 365.25) * 2 * Math.PI), gauss(e + cle + Math.floor(x / PAS)));
    const d = journal.get(e)[0], fin = Number(cle === 'state' ? d.state : d.attributes[cle]), k = 10 ** dec;
    return Math.round((v(t) + (Number.isFinite(fin) ? (fin - v(t0)) * Math.exp(-(t0 - t) / (3 * HEURE)) : 0)) * k) / k;
  }
  // États enregistrés d'une entité, du plus ancien au plus récent : [{t, state, attributes}]
  function passe(e, maintenant) {
    const j = journal.get(e);
    if (!j) return [];
    const debut = maintenant - GARDE, m = MESURES[e], f = journee(e), l = [];
    if (m || f) {
      const ev = [], d = new Date(debut); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 1); // la veille : état en cours au début
      if (f) for (; d.getTime() < t0; d.setDate(d.getDate() + 1)) {
        const jour = d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate(), r = Object.assign((n) => 0.5 + gauss(graine(e) + jour + '#' + n) / 6, { un: (n) => hasard(graine(e) + jour + '#' + n) }), minuit = d.getTime();
        for (const [h, patch] of f(r, d.getDay())) ev.push([Math.round(minuit + h * HEURE), patch]);
      }
      if (m) for (let t = Math.floor(debut / JOUR) * JOUR; t < t0; t += maintenant - t > 32 * JOUR ? 4 * PAS : maintenant - t > 10 * JOUR ? 2 * PAS : PAS) ev.push([t, null]); // plus espacées dans le passé lointain
      ev.sort((a, b) => a[0] - b[0]);
      let s = { state: j[0].state, attributes: j[0].attributes };
      for (const [t, patch] of ev) {
        if (t >= t0) break;
        if (patch) s = poser(s, patch);
        if (m) s = poser(s, Object.fromEntries(Object.keys(m).map((c) => [c, c === 'state' ? String(mesure(e, c, t)) : mesure(e, c, t)])));
        l.push({ t, ...s });
      }
    }
    const tout = l.concat(j), k = tout.findLastIndex((x) => x.t <= debut);
    return k < 0 ? tout : [{ ...tout[k], t: debut }, ...tout.slice(k + 1)];
  }
  const iso = (t) => new Date(t).toISOString();
  // GET /api/history/period/<début>?filter_entity_id=&end_time= : l'état en cours au début, puis les changements
  let memo = { e: null, t: 0, l: [] }; // tranches d'une même lecture : passé calculé une fois
  function lire(chemin, maintenant) {
    const u = new URL(chemin, 'http://simule'), a = Date.parse(decodeURIComponent(u.pathname.split('/').pop())), b = Date.parse(u.searchParams.get('end_time')), e = u.searchParams.get('filter_entity_id');
    const l = memo.e === e && memo.t === maintenant ? memo.l : passe(e, maintenant), k = l.findLastIndex((x) => x.t <= a), r = (k < 0 ? [] : [{ ...l[k], t: a }]).concat(l.filter((x) => x.t > a && x.t <= b));
    memo = b - a > 0 && a > maintenant - GARDE ? { e, t: maintenant, l } : { e: null, t: 0, l: [] };
    return r.length ? [r.map((x) => ({ entity_id: e, state: x.state, attributes: x.attributes, last_changed: iso(x.t), last_updated: iso(x.t) }))] : [];
  }
  // recorder/get_statistics_metadata et recorder/statistics_during_period : capteur à state_class seulement
  function lireStat(e, demandes, maintenant) {
    const j = journal.get(e), a = j && j[0].attributes;
    const s = { meta: a && a.state_class && MESURES[e] ? { statistic_id: e, has_sum: false, display_unit_of_measurement: a.unit_of_measurement } : null };
    const valeur = (t) => (t < t0 ? mesure(e, 'state', t) : Number((j.findLast((x) => x.t <= t) || j[0]).state));
    for (const d of demandes) {
      const l = s[d.cle] = [], pas = d.periode === '5minute' ? HEURE / 12 : HEURE;
      if (!s.meta) continue;
      const x = new Date(Math.max(d.debut, maintenant - (d.periode === '5minute' ? 10 * JOUR : GARDE)));
      if (d.periode === 'day') x.setHours(0, 0, 0, 0); else x.setTime(Math.floor(x.getTime() / pas) * pas);
      for (;;) {
        const t = x.getTime();
        if (d.periode === 'day') x.setDate(x.getDate() + 1); else x.setTime(t + pas);
        const z = x.getTime(), n = d.periode === 'day' ? 24 : d.periode === 'hour' ? 4 : 1;
        if (t >= d.fin || (d.periode !== 'day' && z > maintenant)) break; // une ligne n'existe qu'une fois sa période finie (jour en cours : partiel)
        const v = Array.from({ length: n }, (_, k) => t + ((z - t) * k) / n).filter((y) => y <= maintenant).map(valeur).filter(Number.isFinite);
        if (v.length) l.push({ start: t, end: z, mean: v.reduce((p, y) => p + y, 0) / v.length, min: Math.min(...v), max: Math.max(...v) });
      }
    }
    return s;
  }
  return { suivre, lire, lireStat, passe };
}
// Hub DIRIGERA simulé : 24 heures fictives, notées en mémoire à la première lecture (comme si le serveur tournait depuis la veille). passages : [{t, v}] d'un capteur de présence ;
// consommation : un point toutes les 5 min d'une prise à mesure (7 h à 8 h et 18 h 30 à 22 h 30), jusqu'à la valeur actuelle : puissance (W) ou énergie (kWh, compteur)
export function passages(element, maintenant) {
  const l = [{ t: maintenant - JOUR, v: false }], d = new Date(maintenant); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 1);
  for (let k = 0; k < 2; k++, d.setDate(d.getDate() + 1)) {
    const g = element + d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate() + '#', r = (n) => 0.5 + gauss(g + n) / 6;
    for (const [h, p] of onOff(TOURNEE.mouvement)(r)) l.push({ t: Math.round(d.getTime() + h * HEURE), v: p.state === 'on' });
  }
  const avant = l.filter((x) => x.t >= maintenant - JOUR && x.t < maintenant - 60000).sort((a, b) => a.t - b.t);
  return avant;
}
export function consommation(element, genre, valeur, maintenant) {
  const pas = HEURE / 12, l = [];
  for (let t = maintenant - JOUR + pas; t < maintenant - pas / 2; t += pas) {
    const h = heure(t), on = (h >= 7 && h < 8) || (h >= 18.5 && h < 22.5);
    l.push({ t: Math.round(t), v: on ? Math.max(0, Math.round((60 + 12 * gauss(element + Math.floor(t / pas))) * 10) / 10) : 0 });
  }
  if (genre !== 'energie') return l;
  let reste = l.reduce((s, x) => s + x.v, 0) / 12000;
  const fin = Number(valeur) || 0;
  return l.map((x) => { const v = Math.max(0, Math.round((fin - reste) * 1000) / 1000); reste -= x.v / 12000; return { t: x.t, v }; });
}
// FIN
