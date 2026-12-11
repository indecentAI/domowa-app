// @zone homeassistant hubs | Contrat hub de l'adaptateur Home Assistant (contrat « Hubs » de .claude/rules/hubs.md) : un hub (id homeassistant-1), utilise (jeton present), etat (sonde GET /api/config, 4 s), adresses, deconnexion, recherche mDNS _home-assistant._tcp, appairage par jeton d'acces longue duree (champ secret), aide de la fenetre. Sans secret.
import { HttpError } from '../../core/http.mjs';
import { privee, rechercherMdns, ADRESSE_REFUSEE } from '../../core/reseau.mjs';
import { modifiable, lire, etatLocal, obtenir, enregistrer, deconnecter, erreur, jetonPresent, PORT_DEFAUT, portValide, jetonValide } from './connexion.mjs';

const ID = 'homeassistant-1';
const texte = (v, n) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, n) : null);

// Recherche : annonce mDNS de Home Assistant (_home-assistant._tcp ; rechercherMdns de core/reseau.mjs : IPv4 privees, 5 s).
const rechercher = ({ signal }) => rechercherMdns('home-assistant', { signal });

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
  priorite: 1, // V2.0 : propose avant DIRIGERA ; pas de sonde identifier : jamais de requete sans jeton valide (Home Assistant peut noter, voire bannir, une adresse apres des echecs d'authentification)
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
    { titre: 'Connecter Home Assistant', essentiel: true,
      court: 'Créez un jeton d\'accès longue durée dans votre profil Home Assistant, puis « Connecter un hub » ici et collez-le.',
      lignes: [
        'Dans Home Assistant : profil (en bas à gauche), onglet Sécurité, « Jetons d\'accès longue durée », Créer un jeton. Copiez-le : il ne sera plus affiché.',
        'Ici : « Rechercher sur le réseau » propose Home Assistant ; sinon tapez son adresse. Port vide = 8123. Collez le jeton, puis Connecter.',
      ] },
    { titre: 'Ce que Home Assistant apporte', court: 'Lumières et prises dans la vue Lumières (ON, OFF, luminosité, couleur), les autres entités dans la vue Appareils.',
      lignes: [
        'Les groupes de lumières ne sont pas repris ; une prise est un interrupteur de classe « outlet ».',
        'Entités que l\'application ne sait pas commander : en lecture seule.',
        'Chaque commande est envoyée une seule fois : sans réponse, l\'état est relu, jamais renvoyé.',
        'Les zones de Home Assistant deviennent les pièces de la vue Appareils.',
      ] },
    { titre: 'Sécurité de Home Assistant', court: 'Liaison en HTTP sur le réseau local : le jeton circule sans chiffrement sur le Wi-Fi de la maison. Il reste sur cet appareil, jamais affiché.',
      lignes: ['Pour retirer l\'accès : Déconnecter ici, puis supprimez le jeton dans votre profil Home Assistant.'] },
    { titre: 'Home Assistant ne se connecte pas', depannage: true, erreurs: ['Jeton refusé', 'Jeton absent', 'injoignable', 'Redirection refusée', 'Réponse illisible', 'Port refusé', 'Configuration de Home Assistant illisible'], court: 'Vérifiez l\'adresse, le port et le Wi-Fi ; « Jeton refusé » : créez un nouveau jeton et collez-le en entier.',
      lignes: [
        '« Redirection refusée » ou « Réponse illisible » : l\'adresse ne mène pas à Home Assistant (mauvais port, ou HTTPS seulement).',
        'Recherche sans résultat : Android bloque parfois la recherche ; tapez l\'adresse.',
        '« Configuration de Home Assistant illisible » : donnees/homeassistant.json est abîmé et n\'est jamais réécrit ; serveur arrêté, restaurez-le depuis sauvegardes/ ou supprimez-le, puis connectez Home Assistant.',
      ] },
    { titre: 'Un appareil Home Assistant est mal lu', depannage: true, court: 'Dans Home Assistant, Outils de développement › Modèle : collez scripts/homeassistant-diagnostic.txt et transmettez le résultat, sans nom ni valeur.',
      lignes: [] },
  ],
  appairage: { champs, verifier, appairer },
  async deconnecter(id) {
    if (id !== ID) throw new HttpError(404, 'Hub inconnu.');
    deconnecter();
  },
};
// FIN
