// @zone appareils equipements | Ecriture generique DIRIGERA (V2.1 etape ecriture-generique) : ecrire(element, cap, valeur, descripteur) = traductions de traductions.mjs (liste fermee, formats et
// documentation de la bibliotheque : en-tete de traductions.mjs) executees sur le vrai hub (auHub, sansRenvoyer, sansRenvoi de connexion.mjs). appliquer (lumieres, prises) : appliquerAvec.
import { sansRenvoi, auHub, sansRenvoyer } from './connexion.mjs';
import { ecrireAvec, appliquerAvec, renommerAvec } from './traductions.mjs';

export const HUB = { auHub, sansRenvoyer, sansRenvoi };
export const ecrire = (element, cap, valeur, descripteur) => ecrireAvec(HUB, element, cap, valeur, descripteur);
export const appliquerHub = (n, st, o) => appliquerAvec(HUB, n, st, o);
// V2.5 etape equipement-nom : renommer un equipement (tous ses appareils, renommerAvec de traductions.mjs) ; contrat « Renommer un équipement »
export const renommerEquipement = (idNatif, nom, e) => renommerAvec(HUB, Array.isArray(e && e.elements) ? e.elements : [], nom);
// FIN
