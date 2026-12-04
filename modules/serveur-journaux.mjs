// @zone serveur | Journaux du panneau « Serveur » (V2.4 etape serveur-journaux, Admin) : GET /api/serveur/journaux (dernieres lignes de server.log, et de server.log.old au besoin, MASQUEES : adresses, URL, courriels, identifiants, jetons, positions), POST /api/serveur/journaux/niveau {niveau: normal | detaille} (donnees/journal.json ; detaille : une ligne par requete, chemins sans identifiant, core/routeur.mjs). Regle « Serveur » de .claude/rules/serveur.md.
import fs from 'node:fs';
import path from 'node:path';
import { HttpError } from '../core/http.mjs';
import { DIR, lireStrict, ecrireJson, journalDetaille, log } from '../core/outils.mjs';

export const FICHIER = 'journal.json';
export const NIVEAUX = ['normal', 'detaille'];
export const MAX_LIGNES = 300, MAX_CAR = 400, LECTURE = 262144; // lignes rendues, caracteres par ligne, octets lus a la fin de chaque fichier

// Domaines d'entites Home Assistant (entity_id : domaine.nom, qui peut nommer une piece ou un appareil)
const DOMAINES = 'light|switch|sensor|binary_sensor|cover|climate|lock|fan|media_player|camera|alarm_control_panel|vacuum|button|number|select|scene|script|automation|device_tracker|person|zone|water_heater|humidifier|valve|siren|update|event|weather|text|time|date|datetime|lawn_mower|remote|input_[a-z]+';
// Masquage, dans cet ordre (le plus precis d'abord). Jamais de retour en arriere : une ligne masquee ne contient plus la valeur.
const REGLES = [
  [/\b[a-z][a-z0-9+.-]{1,9}:\/\/\S+/gi, '[url]'],
  [/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[courriel]'],
  [/\b(bearer)\s+\S+/gi, '$1 [masqué]'],
  [/\b(token|jeton|secret|password|pwd|code|cookie|authorization|client_id|client_secret)("?\s*[:=]\s*)("[^"]*"|[^\s,;)}]+)/gi, '$1$2[masqué]'],
  [/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:_\d+)?\b/gi, '[id]'],
  [/\b(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}\b/gi, '[adresse]'],
  [/\b(?:\d{1,3}\.){3}\d{1,3}(?::\d{1,5})?\b/g, '[adresse]'],
  [/\b(?:[0-9a-f]{1,4}:){3,7}[0-9a-f]{1,4}\b/gi, '[adresse]'],
  [new RegExp('\\b(?:' + DOMAINES + ')\\.[a-z0-9_]+\\b', 'g'), '[entité]'],
  [/-?\b\d{1,3}\.\d{4,}\b/g, '[position]'],
  [/\b[0-9a-f]{12,}\b/gi, '[id]'],
  // longue chaine qui ressemble a un jeton (24 caracteres au moins, 4 chiffres au moins), sauf des mots en minuscules separes par des tirets (nom d'archive)
  [/[A-Za-z0-9_+=-]{24,}/g, (x) => ((x.match(/\d/g) || []).length >= 4 && !/^[a-z0-9]+(?:-[a-z0-9]+)+$/.test(x) ? '[masqué]' : x)],
];
export function masquer(ligne) {
  let t = String(ligne).replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '');
  for (const [re, par] of REGLES) t = t.replace(re, par);
  return t.length > MAX_CAR ? t.slice(0, MAX_CAR) + '…' : t;
}

// Fin d'un fichier (LECTURE octets au plus), en lignes ; la premiere ligne, coupee, est retiree quand la lecture ne part pas du debut
function fin(f) {
  let fd;
  try {
    fd = fs.openSync(f, 'r');
    const taille = fs.fstatSync(fd).size, n = Math.min(taille, LECTURE), b = Buffer.alloc(n);
    fs.readSync(fd, b, 0, n, taille - n);
    const l = b.toString('utf8').split('\n');
    if (taille > n) l.shift();
    return l.filter((x) => x.trim());
  } catch { return []; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* deja ferme */ } }
}

export function lireNiveau() {
  const r = lireStrict(FICHIER);
  if (r.etat === 'absent') return { niveau: 'normal', lisible: true };
  const v = r.valeur;
  if (r.etat === 'ok' && v && typeof v === 'object' && NIVEAUX.includes(v.niveau)) return { niveau: v.niveau, lisible: true, change_le: v.change_le || null };
  return { niveau: 'normal', lisible: false };
}

/** @param {{dir?: string, ecrire?: (nom: string, o: object) => void, lire?: () => object, horloge?: () => number}} [d] */
export function creerJournaux(d = {}) {
  const dir = d.dir || DIR, ecrire = d.ecrire || ecrireJson, lire = d.lire || lireNiveau, horloge = d.horloge || Date.now;
  journalDetaille(lire().niveau === 'detaille');
  function journaux() {
    const max = MAX_LIGNES;
    let l = fin(path.join(dir, 'server.log'));
    if (l.length < max) l = fin(path.join(dir, 'server.log.old')).concat(l);
    const niv = lire();
    return { lignes: l.slice(-max).map(masquer), niveau: niv.niveau, lisible: niv.lisible, max: MAX_LIGNES, time: new Date(horloge()).toISOString() };
  }
  function niveau(b) {
    if (!b || !NIVEAUX.includes(b.niveau)) throw new HttpError(400, 'Niveau inconnu : normal ou detaille.');
    if (!lire().lisible) throw new HttpError(409, 'Fichier journal.json illisible : rien n\'a été enregistré.');
    ecrire(FICHIER, { v: 1, niveau: b.niveau, change_le: new Date(horloge()).toISOString() });
    journalDetaille(b.niveau === 'detaille');
    log('journal : niveau ' + (b.niveau === 'detaille' ? 'détaillé' : 'normal') + ' choisi depuis l\'application');
    return journaux();
  }
  return { journaux, niveau };
}

const j = creerJournaux();
export const routes = [
  ['GET', '/api/serveur/journaux', async () => j.journaux(), { droit: 'admin' }],
  ['POST', '/api/serveur/journaux/niveau', async (c) => j.niveau(await c.corps()), { droit: 'admin' }],
];
// FIN
