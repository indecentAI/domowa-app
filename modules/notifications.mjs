// @zone apk | Notifications de l'application Android (étape notifications) : GET /api/notifications?rev=<rev>&attente=<s> -> {rev, alertes: [{id, type, nom?, piece?, texte?, le}], veille, time} ;
// répond dès que la liste diffère de rev, sinon après attente secondes (0 à 50) : l'application garde une demande ouverte (service Veilleur.java). Lecture seule, tout rôle ; la mise à jour
// disponible n'est rendue qu'à un appareil Admin. Sources et rythmes : declarerAlertes (core/alertes.mjs), appelée par adapters/cameras, modules/equipements.mjs, modules/maj.mjs et modules/automatisations.mjs.
import { ATTENTE_MAX, attendreAlertes } from '../core/alertes.mjs';
import { roleDemande } from '../core/routeur.mjs';

export const routes = [
  ['GET', '/api/notifications', async (c) => {
    const p = new URL(c.req.url, 'http://x').searchParams, n = Number(p.get('attente'));
    const r = await attendreAlertes({
      rev: /^[0-9a-f]{16}$/.test(p.get('rev') || '') ? p.get('rev') : null,
      attente: Number.isInteger(n) && n > 0 ? Math.min(n, ATTENTE_MAX) : 0,
      admin: roleDemande(c.req) === 'admin',
      abandon: (fin) => c.res.on('close', fin),
    });
    return { ...r, time: new Date().toISOString() };
  }],
];
// FIN
