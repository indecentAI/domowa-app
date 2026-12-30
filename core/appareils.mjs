// @zone appareils equipements | Façade des adaptateurs : seul point d'entrée des modules (réexports, sans code) ; contrat d'un adaptateur ci-dessous. Ne connaît aucune marque.
// Un adaptateur exporte : lister() -> [appareil] ; appliquer(appareil, set) ; facultatifs : relire(appareil), pieces() -> [{id, name}],
// piece(roomId, type, set) (commande groupee native), equipements() -> [equipement] (V2.1, contrat « Capacités » de .claude/rules/equipements.md), erreur(e) -> [statut, message] | null, routes (routes propres, chargees par le routeur ; l'ancien handle n'est plus lu, journal),
// animer(appareil, cible, ms) (V1.5, animations : une ecriture d'une seule valeur, {on} | {level} | {hue, sat 0-1} | {kelvin}, avec fondu de ms fait par l'appareil ; erreur avec appareil: true
// et motif si le refus ne concerne que cet appareil), hub (contrat « Hubs » de .claude/rules/hubs.md : routes generiques de modules/hubs.mjs), gestionPieces (creation de pieces, contrat « Pièces » de .claude/rules/pieces.md :
// {nom, icones: [cles generiques], creer({nom, icone}) -> {id}, deplacer(pieceId, ids)} ; exige pieces() ; routes de modules/pieces-creation.mjs).
// Delais : lister, pieces, equipements, scenesHub et ecrire sont bornes ici (borne, 10 s) ; appliquer, relire, piece et animer non : l'adaptateur borne lui-meme ses commandes.
// Manifeste : { id, nom, module, types (informatif : jamais lu), zone?, actif?, libelle? (nom affiche dans le bandeau de panne, sinon id), cadence? (V2.3 file-commune : ecritures par seconde de la file du service, 1 a 100, defaut 10) }. Refuse au chargement (journal) :
// manifeste illisible, identifiant invalide (ID_RE) ou deja pris, module illisible, lister ou appliquer absent ; erreur ignore s'il n'est pas une fonction.
export {
  charger, surChangement, signalerChangement, ecouteActive, actifs, extensions, hubs, adressesHubs, pause, coupe, enRetrait, hubBloque, DELAI_DEFAUT,
  DELAI_MIN, DELAI_MAX, invalider, reglerSources, delaiLecture, rangeables, ajouts, invaliderEquipements,
} from './registre-adaptateurs.mjs';
export {
  PRIORITE, cadenceDe, CADENCE_MIN, cadenceEffective, envoyer,
} from './file-service.mjs';
export {
  pannes, piecesEnPanne, etatHubs, uniques, listerEtat, poserSourceMasques, elementsDe, masquable, masques, estMasque, pieceMasquee, lister, pannesReelles, trouver, appliquer,
  relire, peutAnimer, animer, pieceNative, piece, gestionsPieces, pieces,
} from './liste-appareils.mjs';
export {
  CACHE_EQUIP, nomEquipement, equipements, equipementsDe, serieDe, sourceHistorique, entretenirConso, codeAppairage, optionsCommande, ecrireCapacite,
  renommerEquipement, changerTypeEquipement,
} from './equipements-hub.mjs';
export {
  scenesHub, actionScene, creationScenes, creerSceneHub, MAX_LIGNES_SCENE, texteScene, capturerScene, jouerScene,
} from './scenes-equipements.mjs';
// FIN
