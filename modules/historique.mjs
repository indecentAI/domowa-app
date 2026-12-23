// @zone equipements | Historique d'un capteur de presence (etape historique-presence, demande du 23/12) : GET /api/equipements/:id/historique (Usage) -> {id, debut, fin, series: [{element, cap, libelle?,
// genre: presence | texte, source: hub | memoire, tronque, points: [{t, v, i?, a?}]}], time} : 24 dernieres heures, lues a la demande par l'adaptateur (contrat historique de
// core/appareils.mjs) ; rien n'est ecrit ni journalise. Capacite ou appareil masque : jamais rendu ; equipement sans presence, ou source sans historique : series vide.
import { HttpError } from '../core/http.mjs';
import { equipements, historiqueDe } from '../core/appareils.mjs';
import { demandes, fenetre, DUREE_MS } from '../core/historique.mjs';
import { lireMasques, masquerTous } from './capacites-masquees.mjs';

export function presenter(voulues, rendues, debut, fin) {
  return voulues.map((d) => {
    const s = (Array.isArray(rendues) ? rendues : []).find((x) => x && x.element === d.element && x.cap === d.cap && Array.isArray(x.points));
    if (!s) return null;
    const f = fenetre(s.points, debut, fin);
    return { ...d, source: s.source === 'hub' ? 'hub' : 'memoire', tronque: f.tronque || s.tronque === true, points: f.points.map((p) => ({ ...p, t: new Date(p.t).toISOString() })) };
  }).filter(Boolean);
}
export const routes = [
  ['GET', /^\/api\/equipements\/([^/]{1,220})\/historique$/, async (c) => {
    let id;
    try { id = decodeURIComponent(c.m[1]); } catch (e) { throw new HttpError(400, 'Appareil invalide.'); }
    const r = await equipements(false), e = masquerTous(r.equipements, lireMasques().masques).find((x) => x.id === id);
    if (!e) throw new HttpError(404, 'Appareil inconnu.');
    const fin = Date.now(), debut = fin - DUREE_MS, l = demandes(e.capacites);
    const series = l.length ? presenter(l, await historiqueDe(id, l, debut, fin), debut, fin) : [];
    return { id, debut: new Date(debut).toISOString(), fin: new Date(fin).toISOString(), series, time: new Date().toISOString() };
  }],
];
// FIN
