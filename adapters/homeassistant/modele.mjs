// @zone homeassistant equipements | Home Assistant, fonctions pures (sans reseau ni fichier) : identifiant d'appareil <-> entite (domaines integres), description en capacites de toute entite (decrire, V2.1 :
// cadre commun ; la description de chaque domaine est dans domaines.mjs, DESCRIPTIONS), lumieres et prises vers le modele commun (versModele : caps/state calcules par projeter de core/modele.mjs),
// equipements (versEquipements : regroupement par appareil du registre), commandes de la vue Lumieres (actionLumiere ; ecriture generique : actionDe de ecriture.mjs). Essais : banc/unitaires/homeassistant.test.mjs, capacites.test.mjs.
// Etat d'une entite (API REST) : {entity_id, state, attributes, last_updated...}. Lecture et ecriture d'apres les declarations de l'entite, jamais d'apres le domaine seul (domaines.mjs).
// Rien n'est jete : tout attribut sans capacite va dans inconnues [{cle, valeur}] (copie, 8 Ko au plus) ; image d'entite (jeton dans l'adresse) : {masque: true} ; position et identifiants reseau
// d'un traceur : capacite ou inconnue privee (contrat « Données sensibles »). Identifiant : « ha-<domaine>-<objet> » (ID_RE : ni point ni plus de 80 caracteres).
import { projeter } from '../../core/modele.mjs';
import { HttpError } from '../../core/http.mjs';
import { sansSecret, groupe, tx, copieInconnue as copie } from '../../core/capacites.mjs';
import { DESCRIPTIONS as D, inconnu, objet, horodatage } from './domaines.mjs';
import { typeHubDe } from './types.mjs';

// Domaines integres (conception v2.1 §9 ; V2.2 ha-ecriture : entrees de Home Assistant input_boolean, input_number, input_select, input_text, input_button et script, jusque-la
// en lecture seule comme domaines inconnus, memes identifiants) ; exclus : calendar, todo, notify, tts, stt, conversation, assist_satellite, wake_word, ai_task, image_processing, geo_location, weather,
// infrared, radio_frequency, zone ; camera et image : plus tard. Ordre : choix de l'element principal d'un equipement.
export const DOMAINES = Object.freeze(['light', 'switch', 'climate', 'water_heater', 'humidifier', 'fan', 'cover', 'valve', 'lock', 'alarm_control_panel', 'siren', 'media_player', 'remote',
  'vacuum', 'lawn_mower', 'number', 'select', 'text', 'date', 'time', 'datetime', 'button', 'scene', 'input_boolean', 'input_number', 'input_select', 'input_text', 'input_button', 'script',
  'sensor', 'binary_sensor', 'air_quality', 'event', 'update', 'device_tracker', 'person']);
const DOM = DOMAINES.join('|');
const ENTITE = new RegExp('^(' + DOM + ')\\.([a-z0-9_]{1,70})$');
const ID = new RegExp('^ha-(' + DOM + ')-([a-z0-9_]{1,70})$');
export const MAX_APPAREILS = 500;
const MAX_ENTITES = 3000;

export function idDe(entite) { const m = ENTITE.exec(String(entite)); const id = m ? 'ha-' + m[1] + '-' + m[2] : null; return id && id.length <= 80 ? id : null; }
// Repli des domaines inconnus (decision du 19/11, etape equipements-vue) : entite d'un domaine hors DOMAINES et hors EXCLUS -> equipement en lecture seule (etat en capacite mesure,
// attributs dans inconnues) ; meme forme d'identifiant (ha-<domaine>-<objet>), jamais converti en entite par entiteDe : jamais commandable, jamais dans lister ni /api/devices.
export const EXCLUS = Object.freeze(['calendar', 'todo', 'notify', 'tts', 'stt', 'conversation', 'assist_satellite', 'wake_word', 'ai_task', 'image_processing', 'geo_location', 'weather',
  'infrared', 'radio_frequency', 'zone', 'camera', 'image']);
const ENTITE_TOUT = /^([a-z0-9_]{1,40})\.([a-z0-9_]{1,70})$/;
export function idLecture(entite) {
  const m = ENTITE_TOUT.exec(String(entite));
  if (!m || DOMAINES.includes(m[1]) || EXCLUS.includes(m[1])) return null;
  const id = 'ha-' + m[1] + '-' + m[2];
  return id.length <= 80 ? id : null;
}
export function entiteDe(id) { const m = String(id).length <= 80 ? ID.exec(String(id)) : null; return m ? m[1] + '.' + m[2] : null; }

const domaineDe = (e) => String(e).split('.')[0];
const nomDe = (st) => { const a = objet(st.attributes); return typeof a.friendly_name === 'string' && a.friendly_name.trim() ? a.friendly_name.trim().slice(0, 60) : String(st.entity_id); };

// Entite gardee par lister : lumiere qui n'est pas un groupe (ses lampes sont deja listees) ; interrupteur declare comme prise (device_class outlet : les autres
// switch.* sont souvent des reglages d'integrations) ; identifiant convertible.
export function retenue(st) {
  if (!st || typeof st !== 'object' || !idDe(st.entity_id)) return false;
  const a = objet(st.attributes), d = domaineDe(st.entity_id);
  if (d === 'light') return !Array.isArray(a.entity_id);
  return d === 'switch' && a.device_class === 'outlet';
}

// Declarations consommees mais gardees aussi en copie (rien n'est jete) ; adresses d'image (jeton d'acces dans l'URL) masquees ; donnees de position et identifiants reseau : prives
const GARDES = ['supported_features', 'supported_color_modes', 'device_class'];
const MASQUES = ['entity_picture', 'entity_picture_local', 'access_token'];
const COORDONNEES = ['latitude', 'longitude', 'gps_accuracy']; // toujours privees
const PRIVEES = ['latitude', 'longitude', 'gps_accuracy', 'altitude', 'course', 'speed', 'vertical_accuracy', 'ip', 'mac', 'host_name', 'user_id', 'in_zones'];
const TRACEURS = ['device_tracker', 'person'];
// Capacites dont le sens tient au nom de l'entite (number, select, mesure quelconque...) : libelle = nom de l'entite
const GENERIQUES = ['mesure', 'niveau', 'source', 'texte', 'date_heure', 'action', 'probleme', 'appui'];

// Capacites, inconnues et mode de couleur d'une entite d'un domaine integre (ctx : {uniteTemp} de /api/config). Domaine inconnu (idLecture) : etat en mesure, lecture seule.
// Domaine exclu ou identifiant invalide : rien.
export function decrire(st, ctx = {}) {
  const e = String(st && st.entity_id), dom = domaineDe(e), element = idDe(e) || idLecture(e);
  if (!element) return { capacites: [], inconnues: [], modeCouleur: null };
  const a = objet(st.attributes), s = st.state;
  const f = Number.isInteger(a.supported_features) ? a.supported_features : 0;
  const disponible = s !== 'unavailable', nom = nomDe(st);
  const capacites = [], vus = new Set(['friendly_name', ...GARDES]);
  const x = {
    a, s, f, ctx: ctx || {}, nom, on: s === 'on' ? true : s === 'off' ? false : null, change: horodatage(st.last_changed),
    pris: (...k) => k.forEach((c) => vus.add(c)),
    aj: (cap, valeur, o = {}) => capacites.push({ cap, element, lecture: true, ecriture: false, disponible, valeur, ...(GENERIQUES.includes(cap) && !o.libelle ? { libelle: nom } : {}), ...o }),
  };
  // table lue par cle propre seulement : un domaine nomme comme une propriete d'Object (constructor, __proto__) est un domaine inconnu, jamais une fonction heritee
  const desc = Object.hasOwn(D, dom) ? D[dom] : null;
  const r = (desc || inconnu)(x) || {};
  const prive = TRACEURS.includes(dom) || !desc; // domaine inconnu : identifiants reseau et position prives, comme un traceur
  const inconnues = Object.keys(a).filter((k) => !vus.has(k) || GARDES.includes(k)).sort().map((k) => {
    if (MASQUES.includes(k)) return { cle: k, valeur: { masque: true } };
    const i = { cle: k, valeur: copie(a[k]) };
    return (prive ? PRIVEES : COORDONNEES).includes(k) ? { ...i, prive: true } : i;
  });
  return { capacites, inconnues, modeCouleur: r.modeCouleur || null };
}

// Lumieres et prises (lister, relire) : caps et state calcules par projeter (capacites seule source), sans capacite secrete
export function versModele(st) {
  const { capacites, inconnues, modeCouleur } = decrire(st);
  return projeter({
    id: idDe(st.entity_id), type: domaineDe(st.entity_id) === 'light' ? 'light' : 'outlet', name: nomDe(st), room: null, reachable: st.state !== 'unavailable',
    capacites: sansSecret(capacites), inconnues, modeCouleur,
  });
}

// Commande du modele commun (reglage valide par core/modele.mjs, capacites controlees par la route) -> action de Home Assistant {chemin, corps} | null (rien a envoyer).
// Documentation (home-assistant.io, actions light.turn_on, light.turn_off, switch.turn_on ; API REST : corps = donnees de l'action, entity_id compris) : brightness_pct 0-100,
// hs_color [teinte 0-360, saturation 0-100] entiers, color_temp_kelvin entier ; une seule couleur par action. Une seule action par commande : ON, luminosite et couleur ensemble
// (Home Assistant ignore ce qu'une lampe ne sait pas faire). Prise (switch) : ON/OFF seulement. Jamais de ON implicite : luminosite ou couleur sans on: true sur une lampe OFF -> rien
// (Home Assistant la passerait ON). Couleur ou blanc demandes a une lampe qui ne les a pas : erreur (la route le refuse deja). Entite hors light et switch : rien (ecriture generique : actionDe de ecriture.mjs).
// V2.4 etape scenes-modele : o.transition (s, entier > 0) -> champ transition de light.turn_on et light.turn_off (entier, secondes ; documentation des actions,
// home-assistant.io/actions/light.turn_on et turn_off : ignore sans erreur par une lampe qui ne le gere pas) ; jamais pour switch.
export function actionLumiere(n, st, o = {}) {
  const e = entiteDe(n && n.id);
  const tr = Number.isInteger(o && o.transition) && o.transition > 0 ? { transition: o.transition } : {};
  if (!e || !st || !/^(light|switch)\./.test(e)) return null;
  if (e.startsWith('switch.')) return st.on === undefined ? null : { chemin: '/api/services/switch/' + (st.on ? 'turn_on' : 'turn_off'), corps: { entity_id: e } };
  if (st.on === false) return { chemin: '/api/services/light/turn_off', corps: { entity_id: e, ...tr } };
  const corps = { entity_id: e }, caps = (n && n.caps) || {};
  if (st.level !== undefined) corps.brightness_pct = Math.min(100, Math.max(1, Math.round(st.level)));
  if (st.mode === 'color') {
    if (!caps.color) throw new Error('couleur non gérée');
    corps.hs_color = [Math.round(st.hue) % 360, Math.min(100, Math.max(0, Math.round(st.sat * 100)))];
  } else if (st.mode === 'temperature') {
    if (!caps.ctemp) throw new Error('température non gérée');
    corps.color_temp_kelvin = Math.round(st.kelvin);
  }
  const reglages = Object.keys(corps).length > 1;
  if (st.on !== true && (!reglages || (n.state && n.state.on === false))) return null;
  return { chemin: '/api/services/light/turn_on', corps: { ...corps, ...tr } };
}

// V2.4 etape scenes-ha (contrat « Scènes du hub » de .claude/rules/hubs.md ; documentation de l'action home-assistant.io/actions/scene.turn_on : entity_id, transition en secondes,
// fondu des seules lumieres qui le gerent ; aucune action pour defaire une scene) : etats scene.* disponibles -> scenes du hub {id: entite, nom, annulable: 0, lance_le (etat horodate), fondu: true}.
export const SCENE_ENTITE = /^scene\.[a-z0-9_]{1,70}$/;
export function scenesDepuisEtats(etats) {
  return (Array.isArray(etats) ? etats : []).filter((st) => st && SCENE_ENTITE.test(String(st.entity_id)) && st.state !== 'unavailable').slice(0, 200).map((st) => {
    const a = st.attributes && typeof st.attributes === 'object' ? st.attributes : {}, n = typeof a.friendly_name === 'string' && a.friendly_name.trim() ? a.friendly_name.trim() : st.entity_id.slice(6);
    return { id: st.entity_id, nom: n.slice(0, 60), annulable: 0, lance_le: horodatage(st.state), fondu: true };
  });
}
// V2.5 etape scenes-ha-nom : nom d'une scene renommee depuis l'application : texte de 1 a 60 caracteres imprimables (espaces repliees), ou null (nom d'origine) ; sinon 400
export function nomScene(nom) {
  if (nom === null) return null;
  const n = typeof nom === 'string' ? nom.replace(/\s+/g, ' ').trim() : '';
  if (!n || n.length > 60 || /[\x00-\x1f\x7f]/.test(n)) throw new HttpError(400, 'Nom invalide (1 à 60 caractères).');
  return n;
}
// Lancer une scene : scene.turn_on {entity_id, transition? (entier 1-600 s)} ; entite hors forme : 404
export function lancerScene(entite, o = {}) {
  if (!SCENE_ENTITE.test(String(entite))) throw new HttpError(404, 'Scène inconnue.');
  const t = o && Number.isInteger(o.transition) && o.transition > 0 && o.transition <= 600 ? { transition: o.transition } : {};
  return { chemin: '/api/services/scene/turn_on', corps: { entity_id: entite, ...t } };
}

// Liste de GET /api/states -> appareils (entites retenues, identifiants uniques, MAX_APPAREILS au plus).
export function depuisEtats(etats) {
  const vus = new Set(), out = [];
  for (const st of Array.isArray(etats) ? etats : []) {
    if (!retenue(st)) continue;
    const d = versModele(st);
    if (vus.has(d.id) || out.length >= MAX_APPAREILS) continue;
    vus.add(d.id); out.push(d);
  }
  return out;
}

// Elements systeme (V2.5 etape ha-systeme, demande du 09/12/2026) : appareil du registre de type service (entry_type 'service' de helpers/device_registry.py, dict_repr ; pose par
// Home Assistant lui-meme : modules complementaires, Core, Supervisor, OS, hote (components/hassio), et services comme Soleil, Meteo ou Sauvegardes ; lu dans le code de HA le 09/12/2026).
// Rendus a part (systeme de GET /api/equipements, fenetre Hubs) ; jamais une lumiere ni une prise : l'interrupteur d'un module complementaire n'a pas la classe outlet (retenue).
export const estSysteme = (dev) => !!dev && dev.entry_type === 'service';
// V2.5 etape ha-pieces (demande du 09/12/2026 : un radiateur tombait dans « Autres ») : zones de Home Assistant lues comme pieces (V2.6 etape zones-ha : gerees, index.mjs gestionPieces).
// Cle generique d'icone (dessin local, public/pieces.js) -> icone Material Design Icons de Home Assistant ; autre icone : null (gardee telle quelle a la modification)
export const ICONES_ZONE = Object.freeze({ maison: 'mdi:home', canape: 'mdi:sofa', lit: 'mdi:bed', cuisine: 'mdi:pot', repas: 'mdi:silverware-fork-knife', bain: 'mdi:bathtub', bureau: 'mdi:desk',
  porte: 'mdi:door', enfant: 'mdi:teddy-bear', voiture: 'mdi:car', plante: 'mdi:flower', escalier: 'mdi:stairs', linge: 'mdi:washing-machine', atelier: 'mdi:wrench' });
const CLES_ZONE = new Map(Object.entries(ICONES_ZONE).map(([k, v]) => [v, k]));
// zonesDe(registre) -> [{id: area_id, name, icone (cle generique ou null)}] (registre config/area_registry/list ; identifiant de piece valide, jamais « none » (Autres), doublons ecartes, 100 au plus, ordre du nom).
const PIECE_RE = /^[A-Za-z0-9_-]{1,80}$/;
export function zonesDe(registre) {
  const vus = new Set(), out = [];
  for (const z of Array.isArray(objet(registre).zones) ? registre.zones : []) {
    const id = z && z.area_id;
    if (typeof id !== 'string' || !PIECE_RE.test(id) || id === 'none' || vus.has(id) || out.length >= 100) continue;
    vus.add(id); out.push({ id, name: (tx(z.name) || id).slice(0, 60), icone: CLES_ZONE.get(z.icon) || null });
  }
  return out.sort((a, b) => a.name.localeCompare(b.name, 'fr') || a.id.localeCompare(b.id));
}
// Une configuration (automatisation ou script de Home Assistant) vise-t-elle la zone {id, name} ? area_id (cible, condition, declencheur), valeur d'un plan (use_blueprint) egale a son identifiant, ou
// modele Jinja qui la cite entre guillemets par son identifiant ou son nom (area_entities('Salon')).
export function viseZone(config, zone) {
  const cites = [zone.id, zone.name].map((x) => String(x).toLowerCase());
  const cite = (v) => /\{\{|\{%/.test(v) && [...v.matchAll(/'([^']*)'|"([^"]*)"/g)].some((m) => cites.includes((m[1] || m[2] || '').trim().toLowerCase()));
  const voir = (v, cle, plan, n) => {
    if (typeof v === 'string') return ((cle === 'area_id' || plan) && v === zone.id) || cite(v);
    if (!v || typeof v !== 'object' || n > 40) return false;
    return Array.isArray(v) ? v.some((x) => voir(x, cle, plan, n + 1)) : Object.entries(v).some(([k, x]) => voir(x, k, plan || k === 'use_blueprint', n + 1));
  };
  return voir(config, '', false, 0);
}
// Elements principaux des equipements dont Home Assistant peut changer la zone : appareil du registre, ou entite seule du registre (identifiant unique) ; Set
export function zonablesDe(equipements, registre) {
  const R = objet(registre), ent = new Set((Array.isArray(objet(R.entites).entities) ? R.entites.entities : []).filter((x) => x && typeof x.ei === 'string').map((x) => x.ei)), out = new Set();
  for (const e of Array.isArray(equipements) ? equipements : []) if (e && !e.systeme && Array.isArray(e.elements) && typeof e.elements[0] === 'string' && (!e.idNatif.includes('.') || ent.has(e.idNatif))) out.add(e.elements[0]);
  return out;
}
// Appareils rangeables a la main dans une piece locale (rangement des adaptateurs Home Assistant et simule) : un par equipement hors elements systeme, identifiant = son
// element principal ; genre lumiere, prise (switch de classe outlet), traceur (personne, traceur : fixes, toujours dans « Autres ») ou capteur ; zone : sa zone de Home Assistant
// {id, name} (piece par defaut quand il n'est pas range a la main ; fenetre « Ranger »).
const ELEMENT = /^ha-([a-z0-9_]+)-([a-z0-9_]+)$/;
export function rangeablesDe(equipements, etats) {
  const par = new Map((Array.isArray(etats) ? etats : []).filter((s) => s && typeof s.entity_id === 'string').map((s) => [s.entity_id, s]));
  const out = [];
  for (const e of Array.isArray(equipements) ? equipements : []) {
    if (!e || e.systeme || !Array.isArray(e.elements) || typeof e.elements[0] !== 'string') continue;
    const m = ELEMENT.exec(e.elements[0]), d = m ? m[1] : '', st = m ? par.get(d + '.' + m[2]) : null;
    const fixe = d === 'person' || d === 'device_tracker';
    out.push({ id: e.elements[0], nom: e.nom, genre: d === 'light' ? 'lumiere' : d === 'switch' && st && objet(st.attributes).device_class === 'outlet' ? 'prise' : fixe ? 'traceur' : 'capteur', ...(fixe ? { fixe: true } : {}),
      ...(!fixe && e.piece && e.piece.id ? { zone: { id: e.piece.id, name: e.piece.name } } : {}) });
  }
  return out;
}
// Piece de Home Assistant de chaque element d'equipement (zone de l'appareil, sinon de l'entite) : Map(element -> {id, name}) ; lampes et prises de lister (room par defaut).
export function piecesParElement(equipements) {
  const m = new Map();
  for (const e of Array.isArray(equipements) ? equipements : []) if (e && e.piece && e.piece.id && Array.isArray(e.elements)) for (const x of e.elements) m.set(x, { id: e.piece.id, name: e.piece.name });
  return m;
}

// Registre indexe : {cat (libelles des categories d'entite), ent (entite), app (appareil), zones (nom)}, vides sans registre
function indexer(registre) {
  const R = objet(registre), RE = objet(R.entites);
  const cat = objet(RE.entity_categories);
  const ent = new Map((Array.isArray(RE.entities) ? RE.entities : []).filter((x) => x && typeof x.ei === 'string').map((x) => [x.ei, x]));
  const app = new Map((Array.isArray(R.appareils) ? R.appareils : []).filter((d) => d && typeof d.id === 'string').map((d) => [d.id, d]));
  const zones = new Map((Array.isArray(R.zones) ? R.zones : []).filter((z) => z && typeof z.area_id === 'string').map((z) => [z.area_id, tx(z.name) || z.area_id]));
  return { entites: !!R.entites, cat, ent, app, zones };
}
// Entites retenues, groupees par appareil du registre (« a:<device_id> »), sinon seules (« e:<entity_id> ») -> Map(cle -> [{st, r, di, dom, id, categorie, nom}])
function grouper(etats, { cat, ent, app }) {
  const groupes = new Map(), vus = new Set();
  let n = 0;
  for (const st of Array.isArray(etats) ? etats : []) {
    if (!st || typeof st !== 'object') continue;
    const e = st.entity_id, id = idDe(e) || idLecture(e);
    if (!id || vus.has(id) || n >= MAX_ENTITES) continue;
    const dom = domaineDe(e), a = objet(st.attributes);
    if (dom === 'light' && Array.isArray(a.entity_id)) continue;
    if (dom === 'scene') continue; // V2.5 etape scenes-ha-appareils : scenes dans l'onglet Scenes seulement (comme celles de DIRIGERA), jamais une tuile
    const r = ent.get(e) || null;
    if (r && r.hb) continue;
    const di = r && typeof r.di === 'string' ? r.di : null;
    if (di && app.has(di) && app.get(di).disabled_by) continue;
    const categorie = r && r.ec !== undefined && r.ec !== null ? (tx(cat[r.ec]) || 'diagnostic') : null;
    if (categorie && !di) continue;
    vus.add(id); n++;
    const k = di ? 'a:' + di : 'e:' + e;
    if (!groupes.has(k)) groupes.set(k, []);
    groupes.get(k).push({ st, r, di, dom, id, categorie, nom: (r && tx(r.en)) || nomDe(st) });
  }
  return groupes;
}
// Capacites et inconnues de toutes les entites d'un equipement ; meme capacite portee par plusieurs entites : libelle = nom de l'entite (sinon deux « ON / OFF » sans nom)
function contenuDe(membres, ctx) {
  const capacites = [], inconnues = [];
  for (const m of membres) {
    const d = decrire(m.st, ctx);
    for (const c of d.capacites) {
      // installer une mise a jour : jamais enveloppee (commande de l'equipement, entite update souvent de categorie config)
      if (m.categorie && groupe(c.cap) !== 'informations' && c.cap !== 'maj_installer') capacites.push({ ...c, cap: m.categorie === 'config' ? 'configuration' : 'diagnostic', nature: c.cap, categorie: m.categorie, libelle: c.libelle || m.nom });
      else capacites.push(m.categorie ? { ...c, categorie: m.categorie } : c);
    }
    inconnues.push(...d.inconnues.map((x) => ({ ...x, element: m.id })));
    if (m.r) {
      const { ei, di: _d, ai, ec, hb, ...reste } = m.r;
      if (Object.keys(reste).length) inconnues.push({ cle: 'registre', valeur: copie(reste), element: m.id });
    }
  }
  const compte = {};
  for (const c of capacites) compte[c.cap] = (compte[c.cap] || 0) + 1;
  for (let i = 0; i < capacites.length; i++) {
    const c = capacites[i];
    if (compte[c.cap] > 1 && !c.libelle) { const m = membres.find((x) => x.id === c.element); capacites[i] = { ...c, libelle: m ? m.nom : undefined }; }
  }
  return { capacites, inconnues };
}
// Identite (registre des appareils, code de HA helpers/device_registry.py dict_repr) : capacites 65x en lecture, element principal ; le reste (identifiants, connexions) : inconnue privee
function identite(dev, element) {
  const capacites = [];
  for (const [c, cap] of [['manufacturer', 'fabricant'], ['model', 'modele'], ['serial_number', 'serie'], ['hw_version', 'materiel'], ['model_id', 'code_produit'], ['sw_version', 'logiciel']]) {
    if (tx(dev[c])) capacites.push({ cap, element, lecture: true, ecriture: false, disponible: true, valeur: dev[c] });
  }
  const { id, name, name_by_user, manufacturer, model, serial_number, hw_version, model_id, sw_version, area_id, disabled_by, ...reste } = dev;
  const inconnue = { cle: 'appareil', valeur: copie(reste), element, prive: true };
  return { capacites, inconnue };
}
const rangDom = (d) => (DOMAINES.includes(d) ? DOMAINES.indexOf(d) : DOMAINES.length); // domaine inconnu : apres les domaines integres
function versEquipement(membres, { entites, app, zones }, ctx) {
  membres.sort((x, y) => (!!x.categorie - !!y.categorie) || rangDom(x.dom) - rangDom(y.dom) || x.id.localeCompare(y.id));
  const p = membres[0], di = p.di, dev = di ? app.get(di) || null : null;
  const parent = (dev && typeof dev.parent_device_id === 'string' && app.get(dev.parent_device_id)) || null;
  const zoneParent = parent ? tx(parent.area_id) : null, nomParent = parent ? tx(parent.name_by_user) || tx(parent.name) : null;
  const origine = dev && tx(dev.name) ? (nomParent ? nomParent + ', ' : '') + dev.name : nomParent;
  const systeme = estSysteme(dev) || estSysteme(parent);
  const principaux = membres.filter((m) => !m.categorie);
  const { capacites, inconnues } = contenuDe(membres, ctx);
  if (dev) { const i = identite(dev, p.id); capacites.push(...i.capacites); inconnues.push(i.inconnue); }
  const zone = (dev && tx(dev.area_id)) || zoneParent || (p.r && tx(p.r.ai)) || null;
  const vu = membres.map((m) => tx(m.st.last_updated)).filter(Boolean).sort().pop() || null;
  return {
    id: 'homeassistant:' + (di || p.st.entity_id), hub: 'homeassistant', idNatif: di || p.st.entity_id,
    nom: (dev && (tx(dev.name_by_user) || origine)) || nomDe(p.st), type: p.dom,
    piece: zone ? { id: zone, name: zones.get(zone) || zone } : null,
    joignable: (principaux.length ? principaux : membres).every((m) => m.st.state !== 'unavailable'), vu_le: vu,
    elements: membres.map((m) => m.id), capacites, inconnues, ...(systeme ? { systeme: true } : {}), ...(zoneParent ? { zoneHeritee: true } : {}),
    // V2.5 etape equipement-nom : appareil du registre (hors systeme) renommable (name_by_user) ; nom d'origine (name) annonce quand un nom choisi le remplace
    ...(dev && !systeme ? { renommable: true, ...(tx(dev.name_by_user) && tx(dev.name) && dev.name_by_user !== origine ? { nomOrigine: origine } : {}) } : {}),
    ...(entites && !systeme ? { typeHub: typeHubDe(principaux, !!dev) } : {}), // etape type-hub
  };
}
// Equipements (conception v2.1 §3, §6) : un par appareil du registre (device_id), sans registre une entite = un equipement. Exclus : domaines EXCLUS (domaine inconnu : lecture seule, idLecture), entites masquees (hb),
// groupes de lumieres, entites d'un appareil desactive (les entites desactivees ne sont ni dans /api/states ni dans list_for_display). Entite de categorie config ou diagnostic (ec) :
// ses capacites vont en 35x/6xx de son appareil (configuration, diagnostic, capacite d'origine dans nature, sauf si elle y est deja), jamais une carte (sans appareil : ecartee).
// Appareil enfant (parent_device_id : un canal d'un module a plusieurs relais, ZHA depuis Home Assistant 2026.12 ; etape appareils-enfants) : equipement a part, zone du module s'il n'a pas la sienne
// (zoneHeritee : le module a une zone), nom « <module>, <canal> » sans nom choisi.
// registre : {entites: resultat de config/entity_registry/list_for_display, appareils: config/device_registry/list, zones: config/area_registry/list} | null. Ordre stable (nom puis id).
// Equipement : {id, hub: 'homeassistant', idNatif, nom, type, piece, joignable, vu_le, elements, capacites, inconnues, systeme? (V2.5 : true, appareil de type service, estSysteme), renommable?, nomOrigine? (V2.5 etape equipement-nom)}. En memoire seulement (capacites privees comprises : jamais journalise).
export function versEquipements(etats, registre, ctx = {}) {
  const index = indexer(registre);
  return [...grouper(etats, index).values()].map((membres) => versEquipement(membres, index, ctx))
    .sort((x, y) => x.nom.localeCompare(y.nom, 'fr') || x.id.localeCompare(y.id));
}
// FIN
