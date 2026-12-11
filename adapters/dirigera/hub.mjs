// @zone hubs | Contrat hub de l'adaptateur DIRIGERA (contrat « Hubs » de .claude/rules/hubs.md) : un seul hub (id dirigera-1), etat (sonde GET /v1/hub/status, 4 s), adresses, deconnexion, recherche et appairage (appairage.mjs). Sans secret.
import { HttpError } from '../../core/http.mjs';
import { withTimeout } from '../../core/outils.mjs';
import { lire, client, etatLocal, deconnecter, erreur, jetonPresent, ID } from './connexion.mjs';
import { rechercher, identifier, champs, verifier, appairer } from './appairage.mjs';

export const hub = {
  nom: 'IKEA DIRIGERA',
  max: 1,
  priorite: 2, // V2.0 : Home Assistant d'abord (connexion transparente)
  identifier,
  adresses() { const a = lire().adresse; return a ? [a] : []; },
  utilise: () => jetonPresent(), // V2.0 : un hub a la fois (core/appareils.mjs, enRetrait)
  async etat() {
    const c = lire(), e = etatLocal();
    if (e === 'non_configure') return [];
    const h = { id: ID, nom: 'Hub IKEA DIRIGERA', adresse: c.adresse, etat: 'deconnecte', motif: null };
    if (e === 'deconnecte') return [h];
    try {
      const s = await withTimeout(client().then((x) => x.hub.status()), 4000);
      h.etat = 'connecte';
      const n = s && s.attributes && s.attributes.customName;
      if (typeof n === 'string' && n.trim()) h.nom = n.trim();
    } catch (err) {
      const r = erreur(err);
      h.etat = 'erreur';
      h.motif = r ? r[1] : 'Lecture impossible.';
    }
    return [h];
  },
  rechercher,
  // Aide de la fenetre « Hubs » (a tenir a jour avec appairage.mjs et les routes /api/hubs/*).
  // Aide (étape guide-reglages) : rubriques du guide, chapitre Hubs (ou Dépannage si depannage), court = texte de l'aide « ? » de l'écran Hubs si essentiel.
  aide: [
    { titre: 'Connecter le hub IKEA DIRIGERA', essentiel: true,
      court: 'Le hub et cet appareil sur le même Wi-Fi : « Connecter un hub », puis appuyez une fois sur le bouton sous le hub pendant le compte à rebours.',
      lignes: [
        '« Rechercher sur le réseau » choisit le hub trouvé. Sinon, tapez son adresse : la box l\'affiche parmi les appareils connectés (réservez-la dans la box).',
        'Au compte à rebours (60 secondes), un appui bref sur le bouton sous le hub. L\'état passe à « Connecté » : lumières et prises apparaissent.',
      ] },
    { titre: 'Reconnecter, changer ou déconnecter le hub', court: 'Reconnecter si l\'état indique « Déconnecté » ou « Jeton refusé » ; Changer de hub avec la nouvelle adresse ; Déconnecter efface la connexion, l\'adresse est gardée.',
      lignes: [
        'Reconnecter : même parcours, avec le bouton sous le hub (après une réinitialisation du hub, par exemple).',
        'Changer de hub : le hub actuel reste utilisé si l\'appairage échoue ou est annulé.',
        'Déconnecter (confirmation demandée) : lumières et prises disparaissent jusqu\'à la reconnexion.',
      ] },
    { titre: 'Sécurité du hub DIRIGERA', court: 'Connexion chiffrée, acceptée seulement d\'un appareil portant un certificat IKEA. La clé d\'accès reste sur cet appareil, jamais affichée.',
      lignes: ['Recherche et adresses limitées au réseau local.'] },
    { titre: 'Le hub DIRIGERA ne se connecte pas', depannage: true, erreurs: ['Bouton non appuyé', 'Hub inaccessible', 'certificat TLS', 'Configuration du hub illisible', 'Jeton refusé par le hub'], court: 'Vérifiez l\'adresse, le Wi-Fi et que le hub est sous tension, puis recommencez avec un seul appui bref sur le bouton.',
      lignes: [
        '« Bouton non appuyé dans les 60 secondes » : recommencez, un appui bref.',
        '« Erreur de certificat TLS » : l\'appareil à cette adresse n\'est pas un hub IKEA.',
        'Recherche sans résultat : Android bloque parfois la recherche ; tapez l\'adresse.',
        '« Configuration du hub illisible » : donnees/dirigera.json est abîmé et n\'est jamais réécrit ; serveur arrêté, restaurez-le depuis sauvegardes/ ou supprimez-le, puis connectez le hub.',
      ] },
  ],
  appairage: { champs, verifier, appairer },
  async deconnecter(id) {
    if (id !== ID) throw new HttpError(404, 'Hub inconnu.');
    deconnecter();
  },
};
// FIN
