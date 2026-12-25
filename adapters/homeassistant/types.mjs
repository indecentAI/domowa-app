// @zone homeassistant equipements | Type d'un appareil dans Home Assistant (étape type-hub, demande du 24/12/2026 ; contrat « Type sur le hub » de .claude/rules/equipements.md), sans réseau ni fichier : typeHubDe
// (choix proposés), changerTypeAvec (écritures, par un exécutant), creerEnveloppe (dialogue de configuration switch_as_x), enveloppesDe (interrupteurs remplacés). Équivalent de « Afficher en tant que » de Home Assistant,
// lu dans son code le 24/12/2026 (components/config/entity_registry.py, config_entries.py, components/switch_as_x, frontend entity-registry-settings-editor.ts) :
// - capteur à deux états, interrupteur <-> prise : device_class de l'entité dans le registre (null = classe d'origine) ; même entité ;
// - interrupteur -> lumière, volet, ventilateur, serrure, vanne, sirène : entrée de configuration switch_as_x {entity_id, invert, target_domain}, qui crée une entité du nouveau domaine sur le même appareil et
//   masque l'interrupteur ; retour : entrée supprimée, Home Assistant réaffiche lui-même l'interrupteur. Seulement pour un appareil du registre : l'identifiant de l'équipement Domowa ne change pas.
import { HttpError } from '../../core/http.mjs';

const REFAIRE = 'Les scènes, animations et automatisations de Domowa qui l\'utilisent sont à refaire.';
const nouveau = (quoi) => 'Il devient ' + quoi + ' dans Home Assistant, où l\'interrupteur d\'origine est masqué, pas supprimé. ' + REFAIRE;
const TYPES_INTERRUPTEUR = Object.freeze([
  ['switch', 'Interrupteur', 'Il devient un simple interrupteur : il sort des prises et des lumières de Domowa, « Tout OFF » compris.'],
  ['outlet', 'Prise', 'Il devient une prise : « Tout OFF » et les commandes de sa pièce la passent aussi OFF.'],
  ['light', 'Lumière', nouveau('une lumière')],
  ['cover', 'Volet', nouveau('un volet')],
  ['fan', 'Ventilateur', nouveau('un ventilateur')],
  ['lock', 'Serrure', nouveau('une serrure')],
  ['valve', 'Vanne', nouveau('une vanne')],
  ['siren', 'Sirène', nouveau('une sirène')],
]);
const DOMAINES_ENVELOPPE = Object.freeze(['light', 'cover', 'fan', 'lock', 'valve', 'siren']);
const INVERSABLES = ['cover', 'lock', 'valve']; // sens inversé, réglé dans Home Assistant : gardé d'un type à l'autre
const TYPES_CAPTEUR = Object.freeze([
  ['door', 'Porte'], ['window', 'Fenêtre'], ['garage_door', 'Porte de garage'], ['opening', 'Ouverture'], ['motion', 'Mouvement'], ['occupancy', 'Occupation'], ['presence', 'Présence'],
  ['moisture', 'Fuite d\'eau'], ['smoke', 'Fumée'], ['gas', 'Gaz'], ['carbon_monoxide', 'Monoxyde de carbone'], ['problem', 'Problème'],
]);
const ALARMES = ['moisture', 'smoke', 'gas', 'carbon_monoxide'];
const ORIGINE = 'origine';
const domaine = (e) => String(e).split('.')[0];

// Choix d'un équipement : membres = ses entités principales [{st, r (entrée de list_for_display ou null), id, nom}] ; appareil : il est dans le registre des appareils.
// -> {choix: [{element, nom, type (code actuel ou null), options: [{code, libelle, avis}]}]} ou {motif}
export function typeHubDe(membres, appareil) {
  const choix = [];
  let sansId = false;
  for (const m of membres) {
    const dom = domaine(m.st.entity_id), enveloppe = !!m.r && m.r.pl === 'switch_as_x' && DOMAINES_ENVELOPPE.includes(dom);
    if (dom !== 'switch' && dom !== 'binary_sensor' && !enveloppe) continue;
    if (!m.r) { sansId = true; continue; }
    const classe = m.st.attributes && m.st.attributes.device_class;
    if (dom === 'binary_sensor') {
      const perdue = ALARMES.includes(classe) ? 'Domowa ne signalera plus d\'alarme pour ce capteur, sauf si son nouveau type en est une.' : 'Son affichage et sa catégorie automatique suivent ce type.';
      choix.push({ element: m.id, nom: m.nom, type: TYPES_CAPTEUR.some(([k]) => k === classe) ? classe : null,
        options: [...TYPES_CAPTEUR, [ORIGINE, 'Type d\'origine']].map(([code, libelle]) => ({ code, libelle, avis: perdue })) });
    } else {
      const type = enveloppe ? dom : classe === 'outlet' ? 'outlet' : 'switch';
      const l = TYPES_INTERRUPTEUR.filter(([k]) => appareil || !DOMAINES_ENVELOPPE.includes(k));
      choix.push({ element: m.id, nom: m.nom, type, options: l.map(([code, libelle, avis]) => ({ code, libelle, avis: enveloppe && !DOMAINES_ENVELOPPE.includes(code) ? avis + ' ' + REFAIRE : avis })) });
    }
  }
  if (choix.length) return { choix: choix.slice(0, 8) };
  return { motif: sansId ? 'Cet appareil n\'a pas d\'identifiant unique dans Home Assistant : son type ne peut pas y être changé.'
    : 'Home Assistant ne change que le type des interrupteurs, des prises et des capteurs à deux états.' };
}
// Interrupteurs masqués qu'une entité switch_as_x remplace sur le même appareil (registre list_for_display) : Set d'entités, à ne plus rendre comme prises
export function enveloppesDe(entites) {
  const l = Array.isArray(entites) ? entites.filter((x) => x && typeof x.ei === 'string' && typeof x.di === 'string') : [];
  const appareils = new Set(l.filter((x) => x.pl === 'switch_as_x').map((x) => x.di));
  return new Set(l.filter((x) => x.hb && x.ei.startsWith('switch.') && appareils.has(x.di)).map((x) => x.ei));
}

const refus = (m) => new HttpError(409, m);
// x : exécutant {entree(entite) -> entrée complète du registre (config/entity_registry/get_entries) ou null, classe(entite, classe | null), creer(interrupteur, domaine, inverse), retirer(entrée de configuration)}
export async function changerTypeAvec(x, entite, code) {
  const dom = domaine(entite), r = await x.entree(entite);
  if (!r) throw refus('Cet appareil n\'a pas d\'identifiant unique dans Home Assistant : son type ne peut pas y être changé.');
  const poser = async (e, s, classe) => { const c = classe === (s.original_device_class || null) ? null : classe; if (c !== (s.device_class || null)) await x.classe(e, c); };
  if (dom === 'binary_sensor') {
    if (code !== ORIGINE && !TYPES_CAPTEUR.some(([k]) => k === code)) throw new HttpError(400, 'Type inconnu.');
    await poser(entite, r, code === ORIGINE ? null : code);
    return;
  }
  if (!TYPES_INTERRUPTEUR.some(([k]) => k === code)) throw new HttpError(400, 'Type inconnu.');
  const enveloppe = r.platform === 'switch_as_x';
  if (dom !== 'switch' && !enveloppe) throw refus('Home Assistant ne permet pas de changer le type de cet appareil.');
  if (enveloppe && code === dom) return;
  const o = enveloppe ? (r.options && r.options.switch_as_x) || {} : null, source = enveloppe ? o.entity_id : entite;
  if (enveloppe && (typeof source !== 'string' || !/^switch\.[a-z0-9_]{1,250}$/.test(source) || typeof r.config_entry_id !== 'string')) throw refus('Interrupteur d\'origine introuvable : changez son type dans Home Assistant.');
  const s = enveloppe ? await x.entree(source) : r, cible = DOMAINES_ENVELOPPE.includes(code);
  if (!s) throw refus('Interrupteur d\'origine introuvable : changez son type dans Home Assistant.');
  if (cible && !s.device_id) throw refus('Home Assistant ne rattache cet interrupteur à aucun appareil : changez son type dans Home Assistant.');
  if (!enveloppe && s.hidden_by === 'integration') throw refus('Le type de cet interrupteur vient d\'être changé : actualisez.');
  if (enveloppe) await x.retirer(r.config_entry_id);
  if (!cible) { await poser(source, s, code === 'outlet' ? 'outlet' : s.original_device_class === 'outlet' ? 'switch' : null); return; }
  try { await x.creer(source, code, !!o && o.invert === true && INVERSABLES.includes(code)); }
  catch (e) { if (!enveloppe) throw e; throw new HttpError(502, 'Nouveau type refusé par Home Assistant : l\'appareil y est redevenu un interrupteur.'); }
}
// Dialogue de configuration de switch_as_x (POST /api/config/config_entries/flow puis /flow/<id>) ; demander(methode, chemin, corps) -> JSON ; dialogue inachevé : annulé (DELETE), rien n'est créé
const FLUX = '/api/config/config_entries/flow';
export async function creerEnveloppe(demander, entite, cible, inverse, erreur) {
  const f = await demander('POST', FLUX, { handler: 'switch_as_x' });
  if (!f || typeof f.flow_id !== 'string') throw erreur();
  let fait = false;
  try {
    const r = await demander('POST', FLUX + '/' + f.flow_id, { entity_id: entite, invert: inverse, target_domain: cible });
    fait = !!r && r.type === 'create_entry';
    if (!fait) throw erreur();
  } finally { if (!fait) await demander('DELETE', FLUX + '/' + f.flow_id, null).catch(() => {}); }
}
// FIN
