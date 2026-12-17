// @zone matter | Pilote Matter (règle « Matter » de .claude/rules/ajout.md) : seul fichier qui parle à matter.js (projet libre project-chip, version figée VERSION, installée à part par
// l'utilisateur dans ~/domowa-matter, jamais dans le projet ; DOMOWA_MATTER : autre dossier, chemin absolu, pour le banc). API lue dans les .d.ts du paquet 0.18.2 :
// CommissioningController (start, commissionNode, getCommissionedNodes, getNode, removeNode, close ; dite legacy, retirée en 0.19), PairedNode (connect, connectionState,
// basicInformation, getDevices, events.attributeChanged / stateChanged), Endpoint (getNumber, getChildEndpoints, endpoint = ClientEndpoint de @matter/node : maybeStateOf,
// maybeFeaturesOf, commandsOf), ManualPairingCodeCodec et QrPairingCodeCodec (@matter/main/types), GeneralCommissioning (@matter/main/clusters). Le code d'appairage n'est jamais
// gardé ni journalisé ; le stockage du contrôleur (clés de la structure Matter, secret) est dans donnees/matter/ (700).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const VERSION = '0.18.2';
export const PAQUETS = ['@matter/main', '@project-chip/matter.js'];
export const COMMANDE = 'mkdir -p ~/domowa-matter && cd ~/domowa-matter && npm init -y && npm install @matter/main@' + VERSION + ' @project-chip/matter.js@' + VERSION;
export function dossier() { const d = process.env.DOMOWA_MATTER; return d && path.isAbsolute(d) ? d : path.join(os.homedir(), 'domowa-matter'); }
const racine = (nom) => path.join(dossier(), 'node_modules', ...nom.split('/'));
const lirePj = (nom) => { try { return JSON.parse(fs.readFileSync(path.join(racine(nom), 'package.json'), 'utf8')); } catch { return null; } };

// -> {installe, version (trouvée ou null), attendue}
export function installation() {
  const v = PAQUETS.map((p) => { const j = lirePj(p); return j && typeof j.version === 'string' ? j.version : null; });
  return { installe: v.every((x) => x === VERSION), version: v[0], attendue: VERSION };
}
// Entrée ESM d'un paquet (exports : clé exacte, sinon motif « ./* »)
async function charger(nom, sous = '.') {
  const pj = lirePj(nom);
  if (!pj) throw Object.assign(new Error('matter.js absent'), { code: 'MT_ABSENT' });
  const ex = pj.exports || {};
  let x = ex[sous], f = null;
  if (!x && sous !== '.' && ex['./*']) { x = ex['./*']; f = sous.slice(2); }
  const imp = x && (x.import || x);
  let cible = imp && (typeof imp === 'string' ? imp : imp.default);
  if (!cible) throw Object.assign(new Error('entrée introuvable'), { code: 'MT_ABSENT' });
  if (f) cible = cible.replace('*', f);
  return import(pathToFileURL(path.join(racine(nom), cible)).href);
}

// Code d'appairage : 11 ou 21 chiffres (tirets et espaces ignorés), ou charge utile de QR « MT:… » -> {passcode, short?|long?} ; null si invalide
export function lireCode(T, texte) {
  const t = String(texte || '').trim();
  try {
    if (/^MT:[0-9A-Z.\-]{10,200}$/.test(t)) { const d = T.QrPairingCodeCodec.decode(t)[0]; return d && Number.isInteger(d.passcode) && Number.isInteger(d.discriminator) ? { passcode: d.passcode, long: d.discriminator } : null; }
    const c = t.replace(/[\s-]/g, '');
    if (!/^([0-9]{11}|[0-9]{21})$/.test(c)) return null;
    const d = T.ManualPairingCodeCodec.decode(c);
    return d && Number.isInteger(d.passcode) && Number.isInteger(d.shortDiscriminator) ? { passcode: d.passcode, short: d.shortDiscriminator } : null;
  } catch { return null; }
}

// Point (endpoint) d'un nœud -> lecture brute {n, types, nom?, onoff?, niveau?, hue?, sat?, x?, y?, mireds?, mode?, mMin?, mMax?, fonctions: {hs, xy, ct}}
function point(ep) {
  const e = ep.endpoint, st = (t) => { try { return e.maybeStateOf(t) || null; } catch { return null; } }, ft = (t) => { try { return e.maybeFeaturesOf(t) || null; } catch { return null; } };
  const d = st('descriptor'), oo = st('onOff'), lv = st('levelControl'), cc = st('colorControl'), bi = st('bridgedDeviceBasicInformation'), f = ft('colorControl') || {};
  const p = { n: ep.getNumber(), types: Array.isArray(d && d.deviceTypeList) ? d.deviceTypeList.map((x) => x.deviceType).filter(Number.isInteger) : [], fonctions: { hs: !!f.hueSaturation, xy: !!f.xy, ct: !!f.colorTemperature } };
  if (bi && typeof bi.nodeLabel === 'string' && bi.nodeLabel.trim()) p.nom = bi.nodeLabel.trim();
  else if (bi && typeof bi.productName === 'string' && bi.productName.trim()) p.nom = bi.productName.trim();
  if (oo && typeof oo.onOff === 'boolean') p.onoff = oo.onOff;
  if (lv) { p.niveau = typeof lv.currentLevel === 'number' ? lv.currentLevel : null; p.nMin = lv.minLevel; p.nMax = lv.maxLevel; }
  if (cc) Object.assign(p, { hue: cc.currentHue, sat: cc.currentSaturation, x: cc.currentX, y: cc.currentY, mireds: cc.colorTemperatureMireds, mode: cc.colorMode, mMin: cc.colorTempPhysicalMinMireds, mMax: cc.colorTempPhysicalMaxMireds });
  return p;
}
const aplatir = (eps) => eps.flatMap((ep) => [ep, ...aplatir(typeof ep.getChildEndpoints === 'function' ? ep.getChildEndpoints() : [])]);

// Ouvre le contrôleur : -> {noeuds(), appairer(code), commander(nid, n, cluster, commande, args), retirer(nid), fermer()} ; change() à chaque changement d'attribut ou d'état
export async function ouvrir(stockage, change = () => {}) {
  const M = await charger('@matter/main'), T = await charger('@matter/main', './types'), CL = await charger('@matter/main', './clusters'), P = await charger('@project-chip/matter.js');
  const env = M.Environment.default;
  env.vars.set('storage.path', stockage);
  env.vars.set('log.level', 'error');
  const ctrl = new P.CommissioningController({ environment: { environment: env, id: 'domowa' }, autoConnect: false, adminFabricLabel: 'Domowa' });
  await ctrl.start();
  const ouverts = new Map(); // nid -> PairedNode
  const relier = async (id) => {
    const k = String(id);
    if (ouverts.has(k)) return ouverts.get(k);
    const nd = await ctrl.getNode(id);
    nd.events.attributeChanged.on(() => change());
    nd.events.stateChanged.on(() => change());
    nd.connect();
    ouverts.set(k, nd);
    return nd;
  };
  const idDe = (nid) => ctrl.getCommissionedNodes().find((x) => String(x) === String(nid));
  for (const id of ctrl.getCommissionedNodes()) relier(id).catch(() => {});
  return {
    // -> [{nid, joignable (true | false | null : connexion en cours), info: {fabricant, produit, label}, points}]
    noeuds() {
      return ctrl.getCommissionedNodes().map((id) => {
        const nd = ouverts.get(String(id));
        if (!nd) return { nid: String(id), joignable: null, info: {}, points: [] };
        let info = {}, points = [];
        try { const b = nd.basicInformation || {}; info = { fabricant: b.vendorName, produit: b.productName, label: b.nodeLabel }; } catch { info = {}; }
        try { points = nd.initialized ? aplatir(nd.getDevices()).map(point) : []; } catch { points = []; }
        const s = nd.connectionState;
        return { nid: String(id), joignable: s === 0 ? true : s === 1 ? false : null, info, points };
      });
    },
    // code -> nid ; sur le réseau IP seulement (appareil déjà relié : Wi-Fi, Ethernet, ou Thread par un routeur de bordure, partagé depuis une autre application)
    async appairer(code) {
      const c = lireCode(T, code);
      if (!c) throw Object.assign(new Error('code'), { code: 'MT_CODE' });
      const id = await ctrl.commissionNode({
        commissioning: { regulatoryLocation: CL.GeneralCommissioning.RegulatoryLocationType.IndoorOutdoor, regulatoryCountryCode: 'XX' },
        discovery: { identifierData: c.long !== undefined ? { longDiscriminator: c.long } : { shortDiscriminator: c.short }, discoveryCapabilities: { onIpNetwork: true } },
        passcode: c.passcode,
      });
      await relier(id).catch(() => {});
      return String(id);
    },
    async commander(nid, n, cluster, commande, args) {
      const id = idDe(nid), nd = id !== undefined && ouverts.get(String(id));
      if (!nd || !nd.initialized) throw Object.assign(new Error('injoignable'), { code: 'MT_INJOIGNABLE' });
      const ep = aplatir(nd.getDevices()).find((x) => x.getNumber() === n);
      if (!ep) throw Object.assign(new Error('point'), { code: 'MT_ABSENT_POINT' });
      const f = ep.endpoint.commandsOf(cluster)[commande];
      if (typeof f !== 'function') throw Object.assign(new Error('commande'), { code: 'MT_COMMANDE' });
      await f(args);
    },
    // Retrait de la structure Matter de Domowa (l'appareil quitte seulement Domowa ; les autres contrôleurs le gardent)
    async retirer(nid) {
      const id = idDe(nid);
      if (id === undefined) return;
      ouverts.delete(String(id));
      await ctrl.removeNode(id, true); // tente le retrait de la structure sur l'appareil, l'oublie dans tous les cas (CommissioningController.d.ts)
    },
    async fermer() { ouverts.clear(); await ctrl.close(); },
  };
}
// FIN
