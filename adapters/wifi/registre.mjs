// @zone wifi | Registre des appareils Wi-Fi ajoutés (règle « Wi-Fi local » de .claude/rules/ajout.md) : donnees/wifi.json {v: 1, appareils: [{rid, protocole: tasmota | esphome | wled,
// adresse, nom, modele, ver, canaux: [{n, cle, genre, nom?}], usages: {n: usage}, noms?, mdp, ajoute_le}]} (sans secret ; 50 au plus ; absent = vide ; illisible : lecture vide, jamais
// réécrit, écritures refusées par 409, règle commune de CLAUDE.md « Données »). Secret : donnees/wifi-secrets/<rid>.json {utilisateur, mdp} (l'appareil l'exige à chaque requête : Basic,
// Digest ou paramètres de Tasmota ; dossier 700, fichier 600, écriture atomique), lu par le serveur seul, effacé au retrait.
import { texte } from '../../core/outils.mjs';
import { privee } from '../../core/reseau.mjs';
import { creerRegistre, creerSecrets } from '../../core/registre-appareils.mjs';
import { RID_RE, USAGES, CANAUX_MAX, PROTOCOLES, estBouton } from './modele.mjs';

export const FICHIER = 'wifi.json';
export const MAX_APPAREILS = 50;

export function valide(a) {
  if (!a || typeof a !== 'object' || !RID_RE.test(String(a.rid)) || !Object.hasOwn(PROTOCOLES, a.protocole) || !privee(a.adresse) || !texte(a.nom, 60)) return null;
  const vus = new Set(), canaux = [];
  for (const c of Array.isArray(a.canaux) ? a.canaux : []) {
    if (!c || !Number.isInteger(c.n) || c.n < 0 || c.n >= CANAUX_MAX || vus.has(c.n) || !texte(c.cle, 200) || !['relais', 'lumiere'].includes(c.genre)) continue;
    vus.add(c.n);
    canaux.push({ n: c.n, cle: texte(c.cle, 200), genre: c.genre, ...(texte(c.nom, 40) ? { nom: texte(c.nom, 40) } : {}) });
  }
  canaux.sort((x, y) => x.n - y.n);
  // boutons ESPHome (étape infrarouge) : [{n, cle, nom?}] ; absent (appareil ajouté avant) = ordre des clés
  let boutons = null;
  if (Array.isArray(a.boutons)) {
    const bv = new Set(); boutons = [];
    for (const b of a.boutons) {
      if (!b || !Number.isInteger(b.n) || !estBouton(b.n) || bv.has(b.n) || !texte(b.cle, 200)) continue;
      bv.add(b.n); boutons.push({ n: b.n, cle: texte(b.cle, 200), ...(texte(b.nom, 40) ? { nom: texte(b.nom, 40) } : {}) });
    }
    boutons.sort((x, y) => x.n - y.n);
  }
  const usages = {}, noms = {};
  for (const c of canaux) {
    if (a.usages && USAGES.includes(a.usages[c.n])) usages[c.n] = a.usages[c.n];
    if (a.noms && texte(a.noms[c.n], 40)) noms[c.n] = texte(a.noms[c.n], 40);
  }
  return {
    rid: a.rid, protocole: a.protocole, adresse: a.adresse, nom: texte(a.nom, 60), modele: texte(a.modele, 60), ver: texte(a.ver, 40), canaux, ...(boutons ? { boutons } : {}), usages,
    ...(Object.keys(noms).length ? { noms } : {}), mdp: a.mdp === true, ajoute_le: texte(a.ajoute_le, 40),
  };
}
export const { lire, modifier } = creerRegistre({ fichier: FICHIER, max: MAX_APPAREILS, valide });
const secrets = creerSecrets({ dossier: 'wifi-secrets', extension: '.json', rid: RID_RE });
export function ecrireId(rid, id) {
  if (!id || typeof id.utilisateur !== 'string' || typeof id.mdp !== 'string' || id.utilisateur.length > 64 || id.mdp.length > 200) throw new Error('identifiants invalides');
  secrets.ecrire(rid, JSON.stringify({ utilisateur: id.utilisateur, mdp: id.mdp }));
}
export const lireId = (rid) => secrets.lire(rid, (t) => { const j = JSON.parse(t); return j && typeof j.utilisateur === 'string' && typeof j.mdp === 'string' ? { utilisateur: j.utilisateur, mdp: j.mdp } : null; });
export const effacerId = secrets.effacer;
// FIN
