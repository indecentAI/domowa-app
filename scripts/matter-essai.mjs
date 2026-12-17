// @zone ajout | Essai Matter (étape matter-preuve, barrière avant le socle Matter) : vérifie sur l'appareil du serveur que matter.js (bibliothèque libre du projet
// project-chip, installée à part par l'utilisateur, hors du projet : npm install @matter/main@0.18.2 @project-chip/matter.js@0.18.2 dans ~/domowa-matter, le module Matter de Domowa) se charge, crée
// sa structure de contrôleur (clés, chiffrement) et voit les appareils Matter en mode appairage du réseau local (DNS-SD _matterc._udp, multicast). API lue dans les fichiers
// .d.ts du paquet 0.18.2 (CommissioningController : start, discoverCommissionableDevices, close ; API dite « legacy », retirée en 0.19 : suffisante pour un essai).
// N'appaire rien, n'écrit rien dans donnees/ (stockage temporaire effacé à la fin), aucun accès Internet. Sortie masquée : ni identifiant, ni adresse, ni discriminateur ;
// seulement des nombres et des étapes (MATTER_JOURNAL=1 : journal détaillé de matter.js, non masqué, à ne pas coller). Usage : node scripts/matter-essai.mjs [dossier de matter.js, défaut ~/domowa-matter, le module Matter de Domowa, sinon ~/matter-essai] ; durée de recherche : 20 s.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const defaut = () => { const d = path.join(os.homedir(), 'domowa-matter'); return fs.existsSync(d) ? d : path.join(os.homedir(), 'matter-essai'); };
const dossier = path.resolve(process.argv[2] || defaut());
const etape = (n, t) => console.log('[' + n + '] ' + t);
const fin = (ok, t) => { console.log(ok ? 'RESULTAT : OK' : 'RESULTAT : ECHEC (' + t + ')'); process.exit(ok ? 0 : 1); };
// Cause la plus profonde (matter.js chaîne ses erreurs) ; causes connues dites en clair
const profonde = (e) => { let x = e; for (let i = 0; i < 8 && x && x.cause; i++) x = x.cause; return x; };
const CONNUES = { EAFNOSUPPORT: 'IPv6 absent sur ce réseau ou cet appareil (Matter l\'exige)', EADDRINUSE: 'port 5353 (mDNS) déjà pris', EACCES: 'réseau refusé à Termux' };
const clair = (e) => { const t = String((e && e.message) || '') + ' ' + String((profonde(e) || {}).message || ''); const k = Object.keys(CONNUES).find((c) => t.includes(c)); return k ? CONNUES[k] : masque(profonde(e)); };
const masque = (e) => String((e && (e.code || e.name)) || 'erreur') + ' : ' + String((e && e.message) || '').replace(/([0-9a-f]{2}[:.-]?){4,}|\d{1,3}(\.\d{1,3}){3}|[0-9a-f:]{8,}/gi, '…').slice(0, 160);

const [maj] = process.versions.node.split('.').map(Number);
etape(1, 'Node ' + process.versions.node + ' (' + process.platform + ' ' + process.arch + ')');
if (maj < 20) fin(false, 'Node 20 ou plus requis');

let M, P;
try {
  // entrée ESM du paquet (exports « . » import), lue dans son package.json
  const charger = async (nom) => {
    const racine = path.join(dossier, 'node_modules', ...nom.split('/')), pj = JSON.parse(fs.readFileSync(path.join(racine, 'package.json'), 'utf8'));
    const x = pj.exports && pj.exports['.'] && pj.exports['.'].import;
    return import(pathToFileURL(path.join(racine, (x && (x.default || x)) || pj.module || pj.main)).href);
  };
  M = await charger('@matter/main');
  P = await charger('@project-chip/matter.js');
  const v = JSON.parse(fs.readFileSync(path.join(dossier, 'node_modules', '@matter', 'main', 'package.json'), 'utf8')).version;
  etape(2, 'matter.js ' + v + ' chargé depuis ' + (dossier.startsWith(os.homedir()) ? '~' + dossier.slice(os.homedir().length) : 'le dossier donné'));
} catch (e) {
  etape(2, 'matter.js introuvable : ' + masque(e));
  fin(false, 'installer : mkdir -p ~/domowa-matter && cd ~/domowa-matter && npm init -y && npm install @matter/main@0.18.2 @project-chip/matter.js@0.18.2');
}

const stockage = fs.mkdtempSync(path.join(os.tmpdir(), 'matter-essai-'));
let ctrl = null;
const nettoyer = async () => { try { if (ctrl) await ctrl.close(); } catch { /* fermeture best effort */ } fs.rmSync(stockage, { recursive: true, force: true }); };
try {
  const env = M.Environment.default;
  env.vars.set('storage.path', stockage);
  env.vars.set('log.level', process.env.MATTER_JOURNAL ? 'debug' : 'error');
  ctrl = new P.CommissioningController({ environment: { environment: env, id: 'essai' }, autoConnect: false, adminFabricLabel: 'Domowa essai' });
  await ctrl.start();
  etape(3, 'contrôleur démarré (clés et chiffrement : OK)');
} catch (e) {
  etape(3, 'démarrage impossible : ' + clair(e));
  await nettoyer(); fin(false, 'contrôleur');
}

try {
  let n = 0;
  const vus = await ctrl.discoverCommissionableDevices({}, { onIpNetwork: true }, () => { n++; }, M.Seconds(20));
  const appairage = (vus || []).filter((d) => d && d.CM >= 1).length;
  etape(4, 'recherche de 20 s : ' + (vus || []).length + ' appareil(s) Matter vu(s), dont ' + appairage + ' en mode appairage');
  await nettoyer();
  fin(true);
} catch (e) {
  etape(4, 'recherche impossible : ' + clair(e));
  await nettoyer(); fin(false, 'recherche (multicast)');
}
// FIN
