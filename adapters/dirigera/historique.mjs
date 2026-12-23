// @zone appareils equipements | Historique d'un capteur de presence DIRIGERA (etape historique-presence, contrat « Historique » de .claude/rules/equipements.md) : journal d'activite du hub
// (activityLog.list({deviceId, limit}) de la bibliotheque 2.2.1, dist/api/activityLog.js : GET activitylog ; entree {id, name, deviceType, deviceId, timestamp, value?}), sinon memoire du serveur
// (evenements.mjs : passages). La documentation de la bibliotheque ne cite que les capteurs d'ouverture : le journal n'est retenu pour un capteur que s'il donne des valeurs booleennes
// dans les deux sens (vrai et faux) ; sinon, ou si le hub ne connait pas la route, memoire. Contenu jamais journalise.
import { log, borne } from '../../core/outils.mjs';
import { passages } from './evenements.mjs';

const LIMITE = 1000, DELAI_JOURNAL = 5000;
const TYPES = ['motionSensor', 'occupancySensor'];
// Pur : entrees du journal -> [{t, v}] ou null (inutilisable pour ce capteur)
export function pointsDe(entrees, id) {
  const l = (Array.isArray(entrees) ? entrees : []).filter((e) => e && e.deviceId === id && TYPES.includes(e.deviceType) && typeof e.value === 'boolean' && Number.isFinite(Date.parse(e.timestamp)))
    .map((e) => ({ t: Date.parse(e.timestamp), v: e.value }));
  return l.some((p) => p.v) && l.some((p) => !p.v) ? l : null;
}
let signale = false;
async function journal(id) {
  try {
    const { auHub } = await import('./connexion.mjs'); // charge a l'usage : pointsDe reste essayable sans la bibliotheque dirigera (controle GitHub sans npm)
    return pointsDe(await borne(() => auHub((c) => c.activityLog.list({ deviceId: id, limit: LIMITE })), DELAI_JOURNAL), id);
  } catch (e) {
    if (!signale) { signale = true; log('dirigera : journal d\'activité du hub illisible, historique tenu par le serveur'); }
    return null;
  }
}
export async function historique(demandes, debut, fin) {
  return Promise.all(demandes.filter((d) => d.cap === 'presence').map(async (d) => {
    const p = await journal(d.element);
    return p ? { element: d.element, cap: d.cap, source: 'hub', points: p } : { element: d.element, cap: d.cap, source: 'memoire', ...passages.lire(d.element, debut, fin) };
  }));
}
// FIN
