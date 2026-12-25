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
    { id: 'connecter', titre: 'Connecter le hub IKEA DIRIGERA', essentiel: true, court: 'Le hub et cet appareil doivent être sur le même Wi-Fi. Vous aurez 60 secondes pour appuyer sur le bouton sous le hub.',
      etapes: [
        'Ouvrez Plus › Hubs et touchez « Connecter un hub ».',
        'Touchez « Rechercher sur le réseau » et choisissez le hub, ou tapez son adresse : la box l\'affiche parmi les appareils connectés.',
        'Pendant le compte à rebours, appuyez une fois, brièvement, sur le bouton sous le hub.',
        'Attendez « Connecté » : lampes et prises apparaissent.',
      ],
      savoir: ['Réservez l\'adresse du hub dans la box.'],
      voir: ['hub-dirigera-panne', 'hubs', 'secrets'], mots: ['ikea', 'appairer', 'appairage', 'bouton', 'tradfri', 'connexion', 'ajouter un hub', 'passerelle'] },
    { id: 'panne', titre: 'Le hub DIRIGERA ne se connecte pas', depannage: true, erreurs: ['Bouton non appuyé', 'Hub inaccessible', 'certificat TLS', 'Configuration du hub illisible', 'Jeton refusé par le hub'], court: 'Vérifiez l\'adresse, le Wi-Fi et que le hub est sous tension, puis recommencez avec un seul appui bref sur le bouton.',
      savoir: [
        'Recherche sans résultat : Android bloque parfois la recherche ; tapez l\'adresse.',
        '« Jeton refusé » : touchez « Reconnecter », par exemple après une réinitialisation du hub.',
        '« Erreur de certificat TLS » : l\'appareil à cette adresse n\'est pas un hub IKEA.',
        '« Configuration du hub illisible » : serveur arrêté, restaurez donnees/dirigera.json depuis sauvegardes/ ou supprimez-le, puis connectez le hub.',
      ],
      voir: ['hub-dirigera-connecter', 'hubs-adresse'], mots: ['ikea', 'hors ligne', 'injoignable', 'refusé', 'bouton', 'connexion'] },
  ],
  appairage: { champs, verifier, appairer },
  async deconnecter(id) {
    if (id !== ID) throw new HttpError(404, 'Hub inconnu.');
    deconnecter();
  },
};
// FIN
