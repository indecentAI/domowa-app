// @zone homeassistant hubs | Contrat hub de l'adaptateur Home Assistant (contrat « Hubs » de .claude/rules/hubs.md) : un hub (id homeassistant-1), utilise (jeton present), etat (sonde GET /api/config, 4 s), adresses, deconnexion, recherche mDNS _home-assistant._tcp, appairage par jeton d'acces longue duree (champ secret), aide de la fenetre. Sans secret.
import net from 'node:net';
import { texte } from '../../core/outils.mjs';
import { HttpError } from '../../core/http.mjs';
import { privee, rechercherMdns, ADRESSE_REFUSEE } from '../../core/reseau.mjs';
import { modifiable, lire, etatLocal, obtenir, enregistrer, deconnecter, erreur, jetonPresent, PORT_DEFAUT, portValide, jetonValide } from './connexion.mjs';

const ID = 'homeassistant-1';

// Recherche : annonce mDNS de Home Assistant (_home-assistant._tcp ; rechercherMdns de core/reseau.mjs : IPv4 privees, 5 s).
const rechercher = ({ signal }) => rechercherMdns('home-assistant', { signal });

// Reconnaissance d'une adresse (contrat identifier, etape ergonomie) : le port de Home Assistant s'ouvre-t-il ? Connexion TCP seule, fermee aussitot, sans requete ni jeton
// (Home Assistant peut noter, voire bannir, une adresse apres des echecs d'authentification) ; port deja enregistre, puis 8123. L'appairage verifie ensuite que c'est bien lui.
const ouvre = (host, port, signal) => new Promise((ok) => {
  const s = net.connect({ host, port }), fin = (v) => { s.destroy(); ok(v); };
  s.setTimeout(3000, () => fin(false));
  s.once('connect', () => fin(true)); s.once('error', () => fin(false));
  if (signal) signal.addEventListener('abort', () => fin(false), { once: true });
});
async function identifier(adresse, { signal } = {}) {
  if (!privee(adresse)) return false;
  const c = lire(), ports = new Set([PORT_DEFAUT, ...(portValide(c.port) ? [c.port] : [])]);
  return (await Promise.all([...ports].map((p) => ouvre(adresse, p, signal)))).includes(true);
}

const champs = [
  { cle: 'adresse', libelle: 'Adresse du hub', type: 'adresse' }, // V2.0 : libelle neutre (aucun type de hub nomme)
  { cle: 'port', libelle: 'Port (vide : 8123)', type: 'texte', court: true }, // court : a droite de l'adresse (fenetre Hubs)
  { cle: 'jeton', libelle: 'Jeton d\'accès longue durée', type: 'secret' },
];
function verifier(ch) {
  const a = typeof ch.adresse === 'string' ? ch.adresse.trim() : '';
  if (!privee(a)) throw new HttpError(400, ADRESSE_REFUSEE);
  modifiable(); // V2.3 etape donnees-durables : homeassistant.json illisible : refus 409 avant tout contact
  const p = typeof ch.port === 'string' ? ch.port.trim() : '';
  const port = p === '' ? PORT_DEFAUT : (/^\d{1,5}$/.test(p) ? Number(p) : NaN);
  if (!portValide(port)) throw new HttpError(400, 'Port refusé : un nombre de 1 à 65535 (8123 par défaut).');
  const jeton = typeof ch.jeton === 'string' ? ch.jeton.trim() : '';
  if (!jetonValide(jeton)) throw new HttpError(400, 'Jeton absent ou mal formé : collez le jeton d\'accès longue durée créé dans votre profil Home Assistant.');
  return { adresse: a, port, jeton };
}
// Appairage : GET /api/config avec le jeton saisi (8 s) ; reponse attendue : objet JSON portant version (texte). Jeton ecrit seulement apres cette reponse.
async function appairer({ adresse, port, jeton }, { etape, signal }) {
  etape({ texte: 'Connexion à Home Assistant…' });
  const c = await obtenir('/api/config', { adresse, port, jeton, delai: 8000 });
  if (!c || typeof c !== 'object' || typeof c.version !== 'string') throw new HttpError(502, 'Réponse illisible : est-ce bien Home Assistant ?');
  if (signal.aborted) return null;
  enregistrer(adresse, port, jeton);
  return { id: ID };
}

export const hub = {
  nom: 'Home Assistant',
  max: 1,
  priorite: 1, // V2.0 : propose avant DIRIGERA
  identifier,
  utilise: () => jetonPresent(),
  adresses() { const a = lire().adresse; return a ? [a] : []; },
  async etat() {
    const c = lire(), e = etatLocal();
    if (e === 'non_configure') return [];
    const h = { id: ID, nom: 'Home Assistant', adresse: c.adresse, etat: 'deconnecte', motif: null };
    if (e === 'deconnecte') return [h];
    try {
      const conf = await obtenir('/api/config', { delai: 4000 });
      h.etat = 'connecte';
      const n = conf && texte(conf.location_name, 40);
      if (n) h.nom = 'Home Assistant (' + n + ')';
    } catch (err) {
      const r = erreur(err);
      h.etat = 'erreur';
      h.motif = r ? r[1] : 'Lecture impossible.';
    }
    return [h];
  },
  rechercher,
  // Aide de la fenetre « Hubs » (a tenir a jour avec ce fichier et les routes /api/hubs/*).
  // Aide (étape guide-reglages) : rubriques du guide, chapitre Hubs (ou Dépannage si depannage), court = texte de l'aide « ? » de l'écran Hubs si essentiel.
  aide: [
    { id: 'connecter', titre: 'Connecter Home Assistant', essentiel: true, court: 'Il faut un jeton d\'accès longue durée, créé dans votre profil Home Assistant. Prenez de préférence un compte administrateur.',
      etapes: [
        'Dans Home Assistant, ouvrez votre profil (en bas à gauche), onglet Sécurité.',
        'Dans « Jetons d\'accès longue durée », créez un jeton et copiez-le : il ne sera plus affiché.',
        'Dans Domowa, ouvrez Plus › Hubs et touchez « Connecter un hub ».',
        'Touchez « Rechercher sur le réseau », ou tapez l\'adresse. Port vide = 8123.',
        'Collez le jeton, puis touchez Connecter.',
      ],
      savoir: [
        'Lampes, prises et autres entités apparaissent dans Appareils ; les zones deviennent des pièces.',
        'Une entité que Domowa ne sait pas commander est en lecture seule. Les groupes de lumières ne sont pas repris.',
        'Sans administrateur, vous ne pourrez ni gérer les pièces, ni renommer, ni créer de scène dans le hub.',
      ],
      voir: ['hub-homeassistant-panne', 'hubs', 'hub-homeassistant-liaison'], mots: ['jeton', 'token', 'ha', 'hass', 'connexion', 'ajouter un hub', 'entités', 'administrateur'] },
    { id: 'liaison', titre: 'La liaison avec Home Assistant est-elle protégée ?', securite: true, court: 'Non chiffrée : le jeton circule en HTTP sur le Wi-Fi de la maison. Il reste sur cet appareil, jamais affiché.',
      savoir: ['Pour retirer l\'accès : « Déconnecter » ici, puis supprimez le jeton dans votre profil Home Assistant.'],
      voir: ['hub-homeassistant-connecter', 'secrets'], mots: ['sécurité', 'chiffré', 'http', 'https', 'jeton'] },
    { id: 'panne', titre: 'Home Assistant ne se connecte pas', depannage: true, erreurs: ['Jeton refusé', 'Jeton absent', 'injoignable', 'Redirection refusée', 'Réponse illisible', 'Port refusé', 'Configuration de Home Assistant illisible'], court: 'Vérifiez l\'adresse, le port et le Wi-Fi. « Jeton refusé » : créez un nouveau jeton et collez-le en entier.',
      savoir: [
        'Recherche sans résultat : Android bloque parfois la recherche ; tapez l\'adresse.',
        '« Redirection refusée » ou « Réponse illisible » : l\'adresse ne mène pas à Home Assistant (mauvais port, ou HTTPS seulement).',
        '« Configuration de Home Assistant illisible » : serveur arrêté, restaurez donnees/homeassistant.json depuis sauvegardes/ ou supprimez-le, puis connectez Home Assistant.',
      ],
      voir: ['hub-homeassistant-connecter', 'hubs-adresse'], mots: ['hors ligne', 'connexion', 'token', '8123', 'port'] },
    { id: 'modele', titre: 'Un appareil Home Assistant est mal lu', depannage: true, court: 'Un court diagnostic, sans nom ni valeur, aide à le corriger.',
      etapes: [
        'Dans Home Assistant, ouvrez Outils de développement › Modèle.',
        'Collez le contenu de scripts/homeassistant-diagnostic.txt.',
        'Joignez le résultat à un signalement.',
      ],
      voir: ['signaler', 'eq-categorie'], mots: ['diagnostic', 'mauvaise valeur', 'entité', 'manquant', 'type'] },
  ],
  appairage: { champs, verifier, appairer },
  async deconnecter(id) {
    if (id !== ID) throw new HttpError(404, 'Hub inconnu.');
    deconnecter();
  },
};
// FIN
