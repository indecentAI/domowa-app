// @zone ajout | Routes génériques de l'écran « Ajouter un appareil » (contrat « Ajout d'appareils » de .claude/rules/ajout.md ; aucun nom de marque) : familles déclarées par les adaptateurs
// (export ajout), recherche sur le réseau local (toutes les familles en parallèle, 6 s, une à la fois), identification d'une adresse IPv4 privée, ajout, usage d'une sortie (rôle de son ON / OFF),
// retrait. Toutes Admin (V2.3 : règle des deux rôles). Le mot de passe saisi n'est jamais renvoyé, gardé ici ni journalisé ; message d'échec : HttpError ou traduction (describe), jamais e.message.
import { HttpError } from '../core/http.mjs';
import { log, borne } from '../core/outils.mjs';
import { ajouts, invalider, invaliderEquipements } from '../core/appareils.mjs';
import { privee, ADRESSE_REFUSEE } from '../core/reseau.mjs';

const maintenant = () => new Date().toISOString();

const texte = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);
const ID_EQUIP = /^([a-z0-9_-]{1,40}):([A-Za-z0-9_.-]{1,160})$/;
const famille = (f) => ajouts().find((x) => x.id === f) || null;
// Équipement « <famille>:<id> » d'une famille d'ajout, ou 404
function equipementDe(id) {
  const m = ID_EQUIP.exec(String(id || ''));
  const x = m && famille(m[1]);
  if (!x) throw new HttpError(404, 'Appareil inconnu.');
  return { x, id: m[2] };
}
let recherche = null;
async function chercher() {
  const ac = new AbortController();
  try {
    const fs = ajouts().filter((x) => typeof x.a.rechercher === 'function');
    const r = await Promise.allSettled(fs.map((x) => borne(() => x.a.rechercher({ signal: ac.signal }), 6000)));
    const resultats = [], pannes = [], vus = new Set();
    r.forEach((y, i) => {
      if (y.status !== 'fulfilled') { pannes.push(fs[i].id); return; }
      for (const d of Array.isArray(y.value) ? y.value : []) {
        if (!d || !privee(d.adresse) || vus.has(fs[i].id + d.adresse)) continue;
        vus.add(fs[i].id + d.adresse);
        resultats.push({ famille: fs[i].id, adresse: d.adresse, nom: texte(d.nom, 60) || texte(fs[i].a.nom, 40), modele: texte(d.modele, 60), connu: d.connu === true });
      }
    });
    return { resultats: resultats.slice(0, 40), pannes, time: maintenant() };
  } finally { ac.abort(); }
}
const apres = (f) => { invalider(); invaliderEquipements(f); };

export const routes = [
  // -> {familles: [{famille, nom, recherche, parAdresse (false : famille sans adresse, ajout par sa propre fenêtre, étape zigbee), retrait? (libellé du bouton de retrait)}], time}
  ['GET', '/api/ajout', async () => ({ familles: ajouts().map((x) => ({ famille: x.id, nom: texte(x.a.nom, 40) || x.id, recherche: typeof x.a.rechercher === 'function', parAdresse: x.a.parAdresse !== false, ...(texte(x.a.retrait, 40) ? { retrait: texte(x.a.retrait, 40) } : {}) })), time: maintenant() }), { droit: 'admin' }],
  // -> {resultats: [{famille, adresse, nom, modele, connu}], pannes: [famille], time} ; une recherche à la fois (une demande pendant une recherche en reçoit le résultat),
  // 6 s au plus par famille, 40 résultats
  ['POST', '/api/ajout/recherche', async () => {
    if (!recherche) recherche = chercher().finally(() => { recherche = null; });
    return recherche;
  }, { droit: 'admin' }],
  // {adresse} -> {famille, nom, modele, motDePasse, utilisateur? (nom d'utilisateur à proposer, appareil qui en demande un), mdpGarde (mot de passe gardé par le serveur, 600), saisie? {intro, utilisateur, motDePasse} (libellés propres à la famille, étape tuya), connu} : première famille (ordre de chargement) qui reconnaît l'adresse, 5 s ; 404 si aucune
  ['POST', '/api/ajout/identifier', async (c) => {
    const b = await c.corps();
    const adresse = b && b.adresse;
    if (!privee(adresse)) throw new HttpError(400, ADRESSE_REFUSEE);
    const fs = ajouts().filter((x) => x.a.parAdresse !== false);
    const r = await Promise.allSettled(fs.map((x) => borne(() => x.a.identifier(adresse), 5000)));
    for (let i = 0; i < r.length; i++) {
      const y = r[i];
      if (y.status === 'rejected' && y.reason instanceof HttpError) throw y.reason; // réponse claire d'une famille (ex. génération non prise en charge)
      if (y.status === 'fulfilled' && y.value) {
        const v = y.value;
        return { famille: fs[i].id, nom: texte(v.nom, 60), modele: texte(v.modele, 60), motDePasse: v.motDePasse === true, ...(typeof v.utilisateur === 'string' ? { utilisateur: v.utilisateur.slice(0, 64) } : {}), mdpGarde: v.mdpGarde === true, ...(v.saisie && typeof v.saisie === 'object' ? { saisie: { intro: texte(v.saisie.intro, 200), utilisateur: texte(v.saisie.utilisateur, 60), motDePasse: texte(v.saisie.motDePasse, 60) } } : {}), connu: v.connu === true };
      }
    }
    throw new HttpError(404, 'Aucun appareil reconnu à cette adresse.');
  }, { droit: 'admin' }],
  // {famille, adresse, motDePasse?, utilisateur?} -> {equipement, nom, sorties: [{element, nom, usage}], time}
  ['POST', '/api/ajout/ajouter', async (c) => {
    const b = await c.corps();
    const x = famille(b && b.famille);
    if (!x || x.a.parAdresse === false) throw new HttpError(400, 'Famille inconnue.');
    if (!privee(b.adresse)) throw new HttpError(400, ADRESSE_REFUSEE);
    if (b.motDePasse !== undefined && b.motDePasse !== null && typeof b.motDePasse !== 'string') throw new HttpError(400, 'Mot de passe invalide.');
    if (b.utilisateur !== undefined && b.utilisateur !== null && (typeof b.utilisateur !== 'string' || b.utilisateur.length > 64)) throw new HttpError(400, 'Nom d\'utilisateur invalide.');
    const r = await borne(() => x.a.ajouter({ adresse: b.adresse, motDePasse: b.motDePasse || null, utilisateur: b.utilisateur || null }), 12000);
    apres(x.id);
    log('ajout : appareil ajouté (' + x.id + ')');
    const sorties = (Array.isArray(r && r.sorties) ? r.sorties : []).map((s) => ({ element: String(s.element), nom: texte(s.nom, 60), usage: texte(s.usage, 20) }));
    return { equipement: String(r && r.equipement), nom: texte(r && r.nom, 60), sorties, time: maintenant() };
  }, { droit: 'admin' }],
  // {equipement, element, usage} -> {usages: [{element, usage}], time}
  ['POST', '/api/ajout/usage', async (c) => {
    const b = await c.corps();
    const { x, id } = equipementDe(b && b.equipement);
    if (typeof x.a.usage !== 'function') throw new HttpError(400, 'Cet appareil n\'a pas d\'usage à choisir.');
    await borne(() => x.a.usage(id, String(b.element || ''), b.usage), 5000);
    apres(x.id);
    return { usages: typeof x.a.usages === 'function' ? x.a.usages(id) : null, time: maintenant() };
  }, { droit: 'admin' }],
  // {equipement, confirm: true} -> {ok, time}
  ['POST', '/api/ajout/retirer', async (c) => {
    const b = await c.corps();
    if (!b || b.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    const { x, id } = equipementDe(b.equipement);
    await borne(() => x.a.retirer(id), 5000);
    apres(x.id);
    log('ajout : appareil retiré (' + x.id + ')');
    return { ok: true, time: maintenant() };
  }, { droit: 'admin' }],
];
// FIN
