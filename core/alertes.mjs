// @zone socle | Alertes importantes (étape notifications) : registre des sources, lues seulement tant qu'un appareil attend, et attente d'un changement (GET /api/notifications, modules/notifications.mjs)
// Une source se déclare elle-même (declarer) : le cœur ne connaît ni marque ni type d'alerte. lire() -> {alertes: [{id, type, nom?, piece?, texte?, le?}], veille?} ; id stable tant que l'alerte dure,
// absente de la liste dès qu'elle est finie ; veille : une surveillance dont la perte est elle-même une alerte est en cours. Règle « Notifications » de android/CLAUDE.md.
import crypto from 'node:crypto';
import { log, borne } from './outils.mjs';

export const ATTENTE_MAX = 50; // s
const ACTIF_MS = 90000; // sources lues tant qu'une demande est en cours ou date de moins de 90 s
const PREMIERE_MS = 4000; // première lecture d'une source : attendue 4 s au plus (une source lente ne retarde jamais les autres)
const LIRE_MS = 35000, ECART_MS = 2000, MAX = 30;

const texte = (t, max = 80) => (typeof t === 'string' ? [...t.replace(/[\u0000-\u001f\u007f]/g, ' ').trim()].slice(0, max).join('') : '');
function propre(a) {
  if (!a || typeof a.id !== 'string' || !a.id || a.id.length > 300 || !/^[a-z]{1,20}$/.test(String(a.type))) return null;
  const o = { id: a.id, type: a.type, le: Number.isFinite(a.le) ? a.le : null };
  if (texte(a.nom)) o.nom = texte(a.nom);
  if (texte(a.piece)) o.piece = texte(a.piece);
  if (texte(a.texte)) o.texte = texte(a.texte, 120); // message écrit par l'utilisateur (action « Notification » d'une automatisation)
  return o;
}

export function creerAlertes({ horloge = Date.now, journal = log, minuterie = (fn, ms) => setInterval(fn, ms) } = {}) {
  const sources = new Map(); // nom -> {lire, pas, admin, alertes, veille, le, lu, lecture, presse, panne}
  const attentes = new Set();
  let tour = null, derniere = 0;

  // pas : ms entre deux lectures ; admin : alertes rendues aux seuls appareils Admin
  function declarer(nom, { lire, pas = 15000, admin = false }) {
    sources.set(nom, { lire, pas, admin, alertes: [], veille: false, le: -Infinity, lu: false, lecture: null, presse: false, panne: false });
  }
  const reveiller = () => { for (const f of [...attentes]) f(); };
  function rafraichir(nom) {
    const s = sources.get(nom);
    if (!s.lecture) {
      s.le = horloge(); s.presse = false;
      s.lecture = borne(() => s.lire(), LIRE_MS).then((r) => {
        s.alertes = (Array.isArray(r && r.alertes) ? r.alertes : []).map(propre).filter(Boolean).slice(0, MAX);
        s.veille = !!(r && r.veille === true); s.lu = true; s.panne = false;
      }, () => { if (!s.panne) journal('alertes : source illisible, dernière liste gardée (' + nom + ')'); s.panne = true; }) // jamais le message de l'erreur
        .then(() => { s.lecture = null; reveiller(); });
    }
    return s.lecture;
  }
  function pas() {
    const t = horloge();
    if (!attentes.size && t - derniere > ACTIF_MS) { clearInterval(tour); tour = null; return; }
    for (const [nom, s] of sources) if (!s.lecture && t - s.le >= (s.presse ? Math.min(ECART_MS, s.pas) : s.pas)) rafraichir(nom);
  }
  // Changement connu de la source : relue à la prochaine seconde, 2 s au moins après la lecture précédente ; sans appareil qui attend : rien
  function signaler(nom) { const s = sources.get(nom); if (s) s.presse = true; }

  function vue(admin) {
    const l = [...sources.values()].filter((s) => admin || !s.admin);
    const o = { alertes: l.flatMap((s) => s.alertes), veille: l.some((s) => s.veille) };
    return { rev: crypto.createHash('sha256').update(JSON.stringify(o)).digest('hex').slice(0, 16), ...o };
  }
  // Rend la vue dès qu'elle diffère de rev, sinon après attente secondes ; abandon(fn) : fn appelée si l'appareil est parti
  async function attendre({ rev = null, attente = 0, admin = false, abandon = () => {} } = {}) {
    derniere = horloge();
    if (!tour) { tour = minuterie(pas, 1000); if (tour && tour.unref) tour.unref(); }
    const neuves = [...sources].filter(([, s]) => !s.lu || derniere - s.le > ACTIF_MS).map(([nom]) => rafraichir(nom));
    if (neuves.length) { let t; await Promise.race([Promise.all(neuves), new Promise((r) => { t = setTimeout(r, PREMIERE_MS); })]); clearTimeout(t); }
    const v = vue(admin);
    if (v.rev !== rev || !(attente > 0)) return v;
    return new Promise((resolve) => {
      const fin = () => { clearTimeout(limite); attentes.delete(voir); derniere = horloge(); resolve(vue(admin)); };
      const voir = () => { if (vue(admin).rev !== rev) fin(); };
      const limite = setTimeout(fin, Math.min(attente, ATTENTE_MAX) * 1000);
      attentes.add(voir);
      abandon(fin);
    });
  }
  return { declarer, signaler, attendre, vue, pas, enAttente: () => attentes.size };
}

const commun = creerAlertes();
export const declarerAlertes = commun.declarer;
export const signalerAlertes = commun.signaler;
export const attendreAlertes = commun.attendre;
// FIN
