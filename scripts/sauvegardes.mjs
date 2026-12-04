// @zone serveur | Sauvegardes des donnees (V2.4 etape serveur-sauvegardes) : liste des archives de sauvegardes/ (donnees-AAAAMMJJ-HHMMSS[-motif].tgz, faites par sauvegarde.sh), controle d'une archive (noms de la liste fermee LISTE seulement, fichiers ordinaires, JSON lisible) et restauration, serveur ARRETE : fichiers de l'archive ecrits par ecrireAtomique, fichiers de LISTE absents de l'archive retires (etat de l'archive ; l'etat d'avant est dans la sauvegarde « avant-restauration » faite juste avant). Jamais un secret (jetons, camera-secrets/, smartthings.json, clients.json, tls/, serveur.json : hors de LISTE, jamais lus ; seuls les reglages d'usine effacent les connexions aux hubs et camera-secrets/).
// Ligne de commande (lancee detachee par modules/serveur.mjs entre stop.sh et start.sh) : node scripts/sauvegardes.mjs restaurer <nom> | reinitialiser (V2.4 etape serveur-reinitialiser) ; sortie : une ligne de journal, sans adresse.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { DIR, DONNEES, ecrireAtomique, syncDossier } from '../core/outils.mjs';

// Liste fermee : la meme que sauvegarde.sh (verifiee par banc/unitaires/sauvegardes.test.mjs)
export const LISTE = ['scenarios.json', 'layout.json', 'colors.json', 'cameras.json', 'animations.json', 'animations-v2.json', 'pieces.json', 'pieces-creees.json', 'pieces-vues.json',
  'dirigera.json', 'accueil.json', 'equipements.json', 'stores-positions.json', 'icones.json', 'categories.json', 'themes.json', 'simulateur.json', 'smartthings-reglage.json', 'journal.json', 'sources.json'];
export const NOM_RE = /^donnees-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})(?:-([a-z][a-z-]{0,29}))?\.tgz$/;

// Archives de sauvegardes/, plus recentes d'abord : {nom, le (ISO, heure locale de la machine lue dans le nom), motif | null, taille}
export function lister(dir = DIR) {
  const sauv = path.join(dir, 'sauvegardes');
  let noms = [];
  try { noms = fs.readdirSync(sauv); } catch { return []; }
  const out = [];
  for (const nom of noms) {
    const m = NOM_RE.exec(nom);
    if (!m) continue;
    let st;
    try { st = fs.lstatSync(path.join(sauv, nom)); } catch { continue; }
    if (!st.isFile()) continue;
    const le = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
    out.push({ nom, le: isNaN(le) ? null : le.toISOString(), motif: m[7] || null, taille: st.size, t: st.mtimeMs });
  }
  out.sort((a, b) => (b.nom.slice(8, 23) > a.nom.slice(8, 23) ? 1 : b.nom.slice(8, 23) < a.nom.slice(8, 23) ? -1 : b.t - a.t));
  return out.map(({ t, ...x }) => x);
}
export const chemin = (nom, dir = DIR) => {
  if (typeof nom !== 'string' || !NOM_RE.test(nom)) return null;
  return path.join(dir, 'sauvegardes', nom);
};

// Controle d'une archive : noms (tar tzf) tous dans LISTE, sans dossier ni doublon ; extraite dans un dossier temporaire ; fichiers ordinaires et JSON lisible.
// Rend {ok: true, fichiers: {nom: Buffer}} ou {ok: false, motif}. Rien n'est ecrit dans donnees/.
export function controler(fichier) {
  let noms;
  try { noms = execFileSync('tar', ['tzf', fichier], { encoding: 'utf8', maxBuffer: 1 << 20, stdio: ['ignore', 'pipe', 'ignore'] }).split('\n').map((l) => l.trim()).filter(Boolean); } catch { return { ok: false, motif: 'Archive illisible.' }; }
  if (!noms.length) return { ok: false, motif: 'Archive vide.' };
  const vus = new Set();
  for (const n of noms) {
    const b = n.replace(/^\.\//, '');
    if (!LISTE.includes(b) || vus.has(b)) return { ok: false, motif: 'Archive refusée : elle contient autre chose que des réglages connus.' };
    vus.add(b);
  }
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'domowa-restauration-'));
  try {
    try { execFileSync('tar', ['xzf', fichier, '-C', tmp], { stdio: 'ignore' }); } catch { return { ok: false, motif: 'Archive illisible.' }; }
    const fichiers = {};
    for (const n of fs.readdirSync(tmp)) {
      const p = path.join(tmp, n), st = fs.lstatSync(p);
      if (!LISTE.includes(n) || !st.isFile()) return { ok: false, motif: 'Archive refusée : elle contient autre chose que des réglages connus.' };
      const buf = fs.readFileSync(p);
      try { JSON.parse(buf.toString('utf8')); } catch { return { ok: false, motif: 'Archive refusée : ' + n + ' est illisible.' }; }
      fichiers[n] = buf;
    }
    if (!Object.keys(fichiers).length) return { ok: false, motif: 'Archive vide.' };
    return { ok: true, fichiers };
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

// Restauration (serveur arrete) : controle, puis fichiers de l'archive ecrits (atomique), fichiers de LISTE absents de l'archive retires. Rend {ok, ecrits, retires} ou {ok: false, motif}.
// fichier : copie faite par le serveur avant sa sauvegarde « avant-restauration » (COPIE : la rotation des 10 dernieres ne peut pas l'emporter), sinon l'archive elle-meme.
export const COPIE = 'a-restaurer.tgz';
export function restaurer(nom, { dir = DIR, donnees = DONNEES, fichier } = {}) {
  const f = fichier || chemin(nom, dir);
  if (!f || !fs.existsSync(f)) return { ok: false, motif: 'Sauvegarde introuvable.' };
  const c = controler(f);
  if (!c.ok) return c;
  fs.mkdirSync(donnees, { recursive: true, mode: 0o700 });
  const ecrits = [], retires = [];
  for (const [n, buf] of Object.entries(c.fichiers)) { ecrireAtomique(path.join(donnees, n), buf); ecrits.push(n); }
  for (const n of LISTE) {
    if (c.fichiers[n]) continue;
    try { fs.unlinkSync(path.join(donnees, n)); retires.push(n); } catch { /* absent */ }
  }
  if (retires.length) syncDossier(donnees);
  return { ok: true, ecrits, retires };
}

// Reglages d'usine (V2.4 etape serveur-reinitialiser ; serveur arrete) : fichiers de LISTE retires (absent = reglage par defaut), sauf GARDES (fonction SmartThings ON / OFF).
// Etape serveur-usine-connexions (choix de l'utilisateur) : connexions aux hubs et mots de passe des cameras effaces aussi (CONNEXIONS, DOSSIERS : supprimes, jamais lus ;
// jamais sauvegardes, donc a refaire : reappairage) ; gardes : compte SmartThings (smartthings.json, identifiants non retrouvables), clients.json, serveur.json, tls/
// (appareils autorises et mode distant : l'appareil qui lance la remise garde l'acces). Les reglages de LISTE reviennent par la sauvegarde « avant-reinitialisation ». Rend {ok, retires}.
export const GARDES = ['smartthings-reglage.json'];
export const CONNEXIONS = ['dirigera-token.txt', 'homeassistant-token.txt', 'homeassistant.json'];
export const DOSSIERS = ['camera-secrets'];
export const A_EFFACER = LISTE.filter((n) => !GARDES.includes(n)).concat(CONNEXIONS, DOSSIERS);
export const resteAEffacer = (donnees = DONNEES) => A_EFFACER.some((n) => fs.existsSync(path.join(donnees, n)));
export function reinitialiser({ donnees = DONNEES } = {}) {
  const retires = [];
  for (const n of A_EFFACER) {
    const f = path.join(donnees, n);
    if (!fs.existsSync(f)) continue;
    try { if (DOSSIERS.includes(n)) fs.rmSync(f, { recursive: true, force: true }); else fs.unlinkSync(f); retires.push(n); } catch { /* deja retire */ }
  }
  if (retires.length) syncDossier(donnees);
  return { ok: true, retires };
}
// Fichier de resultat (relu par GET /api/serveur/sauvegardes apres le redemarrage ; sans secret)
function noter(o) { try { ecrireAtomique(path.join(DIR, 'sauvegardes', 'restauration-resultat.json'), JSON.stringify({ ...o, le: new Date().toISOString() })); } catch { /* sauvegardes/ absent */ } }

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [quoi, nom] = process.argv.slice(2);
  if (quoi === 'reinitialiser') {
    const r = reinitialiser();
    noter({ nom: null, ok: true, motif: null, quoi: 'reinitialisation' });
    console.log(new Date().toISOString(), 'sauvegardes : réglages d\'usine remis (' + r.retires.length + ' fichier(s) retiré(s), SmartThings et appareils autorisés gardés)');
    process.exit(0);
  }
  if (quoi !== 'restaurer') { console.log('Usage : node scripts/sauvegardes.mjs restaurer <donnees-…tgz> | reinitialiser (serveur arrêté)'); process.exit(2); }
  const copie = path.join(DIR, 'sauvegardes', COPIE);
  const r = restaurer(nom, fs.existsSync(copie) ? { fichier: copie } : {});
  try { fs.unlinkSync(copie); } catch { /* absente */ }
  noter({ nom: chemin(nom) ? nom : null, ok: r.ok, motif: r.ok ? null : r.motif, quoi: 'restauration' });
  console.log(new Date().toISOString(), r.ok ? 'sauvegardes : restauration de ' + nom + ' faite (' + r.ecrits.length + ' fichier(s) remis, ' + r.retires.length + ' retiré(s))' : 'sauvegardes : restauration refusée : ' + r.motif);
  process.exit(r.ok ? 0 : 1);
}
// FIN
