// @zone appareils | Route Tout OFF {confirm: true} : une commande de piece par piece pour les lumieres, puis appareil par appareil (prises, sans piece, pieces en echec), relue apres 1 s, reprise une fois (core/confirmation.mjs) ; V2.3 file-commune : priorite Tout OFF dans la file de chaque service ; journal "all-off".
import { HttpError } from '../core/http.mjs';
import { log } from '../core/outils.mjs';
import { lister, listerEtat, pannesReelles, appliquer, piece, pieceMasquee, PRIORITE } from '../core/appareils.mjs';
import { estOnOff, estReel } from '../core/modele.mjs';
import { confirmer } from '../core/confirmation.mjs';
import { toutArreter } from './animations-moteur.mjs';

// Tout OFF (route et automatisations, etape auto-moteur) -> {status, corps} ; leve « Hors ligne » sans aucun appareil
export async function toutOff(origine = 'all-off') {
    toutArreter('Tout OFF'); // V1.5 : toutes les animations arretees, sans retour a l'etat de depart
    const etat = await listerEtat();
    if (etat.horsLigne && !etat.liste.some(estOnOff)) throw etat.horsLigne; // aucun appareil : « Hors ligne » comme avant
    const targets = etat.liste.filter((d) => estOnOff(d) && d.state.on === true); // appareils ON/OFF seulement (CLAUDE.md, estOnOff) ; V2.3 (demande du 27/11) : appareils simules compris
    // Lumieres : UNE commande par piece (le hub les applique toutes ensemble : ~90 ms mesure).
    const parPiece = new Map();
    // V2.3 : un appareil simule (estReel faux) n'est jamais couvert par la commande native d'une piece : commande a lui
    // V2.5 etape appareils-visibles : piece qui contient une lampe masquee (absente de la liste) : un par un, la lampe masquee n'est pas touchee
  const natif = (t) => t.type === 'light' && t.reachable && t.room && estReel(t) && !pieceMasquee(t);
    for (const t of targets) if (natif(t) && !parPiece.has(t.room.id)) parPiece.set(t.room.id, t);
    const roomOk = {};
    await Promise.all([...parPiece].map(async ([rid, d0]) => {
      try { await piece(d0, 'light', { on: false }, PRIORITE.toutOff); roomOk[rid] = true; } catch (e) { roomOk[rid] = false; }
    }));
    const failed = [];
    let individuels = 0;
    for (const t of targets) { // prises, lumieres sans piece, pieces en echec : une commande par appareil
      if (natif(t) && roomOk[t.room.id]) continue;
      individuels++;
      try {
        if (!t.reachable) throw new Error('indisponible');
        await appliquer(t, { on: false }, PRIORITE.toutOff);
      } catch (e) { failed.push({ id: t.id, name: t.name, reason: e && e.code === 'FILE_OCCUPEE' ? 'commande non envoyée : file occupée' : 'commande non reçue' }); }
    }
    // Commande de piece partielle : reprise appareil par appareil (une fois), apres une relecture 1 s apres l'envoi
    const { apres: after, restants, relances } = await confirmer({
      cibles: targets,
      enEcart: (t, cur) => !!cur && cur.isOn === true && !failed.some((f) => f.id === t.id),
      reprendre: (t) => appliquer(t, { on: false }, PRIORITE.toutOff),
    });
    restants.forEach((t) => failed.push({ id: t.id, name: t.name, reason: 'toujours ON' }));
    // V2.3 etape simu-hors-ligne : vrai hub hors ligne, simules commandes : chaque adaptateur reel en panne signale en echec (id « hub:<adaptateur> »)
    if (etat.horsLigne) pannesReelles().forEach((p) => failed.push({ id: 'hub:' + p.adapter, name: p.libelle, reason: p.motif }));
    log(origine + ' pièces:', parPiece.size, 'individuels:', individuels, 'relances:', relances, 'échecs:', failed.length);
    return { status: failed.length ? 207 : 200, corps: { ok: failed.length === 0, requested: targets.length, failed, devices: after } };
}
export const routes = [
  ['POST', '/api/actions/all-off', async (c) => {
    const body = await c.corps();
    if (body.confirm !== true) throw new HttpError(400, 'Confirmation requise.');
    const r = await toutOff();
    c.envoyer(r.status, r.corps);
  }, { droit: 'usage' }],
];
// FIN
