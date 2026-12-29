// @zone distant | Code d'appairage en terminal (V1.8, machine sans ecran), serveur demarre en mode distant : node scripts/appairage.mjs affiche l'adresse a ouvrir, l'empreinte du certificat et un code a 8 chiffres (usage unique, 5 min), demande a l'ecoute locale (POST /api/appairage/code). Option « seul » : le code seulement s'il n'y a encore aucun appareil autorise (journal d'un conteneur).
// V2.3 etape droits : role du futur appareil, « admin » ou « usage » en argument ; sans argument : Admin pour le premier appareil (machine sans ecran : sans lui, aucun appareil
// ne pourrait regler le serveur), Usage ensuite (comme la fenetre « Clients autorisés »).
import { LOCAL_HOST, LOCAL_PORT } from '../config.mjs';

const HA = process.env.DOMOWA_GERE_PAR === 'home_assistant'; // journal de l'application Home Assistant : pas de terminal, un nouveau code vient d'un redemarrage (domo-wa/lancer.sh)
const BASE = 'http://' + LOCAL_HOST + ':' + LOCAL_PORT;
const fin = (m) => { console.log(m); process.exit(1); };
async function appel(methode, chemin, corps) {
  let r;
  try { r = await fetch(BASE + chemin, { method: methode, headers: { 'X-Requested-With': 'tablette', 'Content-Type': 'application/json' }, body: methode === 'POST' ? JSON.stringify(corps || {}) : undefined, signal: AbortSignal.timeout(10000) }); }
  catch (e) { fin('Serveur injoignable sur ' + BASE + ' : le démarrer d\'abord (bash start.sh, ou le service).'); }
  let j = null; try { j = await r.json(); } catch (e) { /* reponse sans JSON */ }
  if (!r.ok) fin((j && j.error) || 'Erreur ' + r.status);
  return j;
}
const c = await appel('GET', '/api/clients');
if (!c.serveur || c.serveur.mode !== 'distant') fin('Mode local : aucun autre appareil ne peut se connecter. Pour ouvrir l\'accès, serveur arrêté : node scripts/serveur.mjs distant');
if (!c.serveur.ecoute) fin('L\'accès réseau n\'est pas ouvert : ' + (c.serveur.motif || 'voir server.log') + ' Correction, serveur arrêté : node scripts/serveur.mjs distant');
const args = process.argv.slice(2), choisi = args.find((a) => a === 'admin' || a === 'usage');
if (args.includes('seul') && c.clients.length) { console.log(c.clients.length + ' appareil(s) autorisé(s) : nouveau code depuis la fenêtre « Clients autorisés » d\'un appareil autorisé.'); process.exit(0); }
const role = choisi || (c.clients.length ? 'usage' : 'admin');
const k = await appel('POST', '/api/appairage/code', { role });
console.log('Sur l\'appareil à autoriser, ouvrir : ' + c.serveur.url);
console.log('Le navigateur avertit que le certificat n\'est pas reconnu (il est créé par ce serveur) : vérifier son empreinte SHA-256, puis continuer :');
console.log('  ' + c.serveur.empreinte);
console.log('Code d\'appairage : ' + k.code.slice(0, 4) + ' ' + k.code.slice(4) + '   (valable 5 minutes, une seule fois)');
console.log('Rôle de l\'appareil : ' + (k.role === 'admin' ? 'Admin (tous les droits)' : 'Usage (usage courant, sans les réglages)') + '.' + (HA ? '' : ' Autre choix : node scripts/appairage.mjs ' + (k.role === 'admin' ? 'usage' : 'admin')));
if (HA) console.log(c.clients.length ? 'Remettre maintenant l\'option « code_admin » sur OFF.' : 'Code expiré : redémarrer l\'application Domowa dans Home Assistant, un nouveau code s\'affiche ici.');
console.log('Appareils déjà autorisés : ' + c.clients.length + ' sur ' + c.max + '.');
// FIN
