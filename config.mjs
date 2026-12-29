// @zone socle | Constantes LOCAL_HOST, LOCAL_PORT (8080 ; DOMOWA_PORT_LOCAL : autre port de l'ecoute locale, conteneur de l'application Home Assistant seulement). L'adresse du hub DIRIGERA (ancienne constante HUB_IP) est dans donnees/dirigera.json depuis la V1.2 (migration : adapters/dirigera/connexion.mjs).
export const LOCAL_HOST = '127.0.0.1';
const choisi = Number(process.env.DOMOWA_PORT_LOCAL);
export const LOCAL_PORT = Number.isInteger(choisi) && choisi >= 1024 && choisi <= 65535 ? choisi : 8080;
// FIN
