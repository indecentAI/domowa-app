// @zone distribution outils | Application Home Assistant : prepare le dossier d'une version publiee (domo-wa/ a l'etiquette, version, nom, port et nouveautes poses) et l'envoie sur la branche home-assistant du depot public, celle que Home Assistant lit. Lance par .github/workflows/publier.yml apres le code et l'APK, et par banc/essais-ha-app.sh.
// Usage : node outils/publier-ha.mjs preparer <etiquette> <depot> <dossier vide> ; node outils/publier-ha.mjs pousser <etiquette> <depot> <dossier prepare>
//   - une seule adresse a ajouter dans Home Assistant (URL#home-assistant) et deux applications, comme l'APK : « Domowa » (dossier domowa/, versions finales) et
//     « Domowa essai » (domowa_essai/, versions d'essai, donnees et port a part) ; une publication ne touche que la sienne ;
//   - version : v3.0-10 -> 3.0.10 ; v3.0-10-essai2 -> 3.0.10-essai2 (forme X.Y.Z comparee par Home Assistant) ;
//   - sources lues dans le depot public a l'etiquette publiee, jamais dans le depot de travail : l'application correspond toujours au code publie ;
//   - jamais de --force ni de version plus ancienne que celle en place ; dossier identique : rien n'est envoye (relance sans risque, rattrapage).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const BRANCHE = 'home-assistant';
const URL_DEPOT = 'https://github.com/indecentAI/domowa-app';
const FICHIERS = ['config.yaml', 'Dockerfile', 'telecharger.sh', 'lancer.sh', 'DOCS.md', 'README.md', 'icon.png', 'logo.png', 'translations/fr.yaml', 'translations/en.yaml'];

// « v3.0-10-essai2 » -> {version: '3.0.10-essai2', dossier: 'domowa_essai', ordre: [3, 0, 10, 0, 2], ...} ; autre : null
export function versionHA(etiquette) {
  const m = /^v(\d+)\.(\d+)-(\d+)(?:-essai(\d+))?$/.exec(String(etiquette || ''));
  if (!m) return null;
  const essai = m[4] ? Number(m[4]) : null, version = m[1] + '.' + m[2] + '.' + m[3] + (essai ? '-essai' + essai : '');
  return { etiquette, essai, version, base: m[1] + '.' + m[2], revision: Number(m[3]), dossier: essai ? 'domowa_essai' : 'domowa', ordre: [m[1], m[2], m[3]].map(Number).concat(essai ? [0, essai] : [1, 0]) };
}
export function plusAncienne(a, b) { for (let i = 0; i < 5; i++) if (a.ordre[i] !== b.ordre[i]) return a.ordre[i] < b.ordre[i]; return false; }

// Remplace la seule ligne qui correspond au motif ; absente ou en double : erreur (modele change sans ce script)
function poser(txt, motif, ligne) {
  const n = (txt.match(motif) || []).length;
  if (n !== 1) throw new Error('modele : ' + n + ' ligne(s) pour ' + motif + ' (1 attendue)');
  return txt.replace(motif, () => ligne);
}
export function configPour(txt, v) {
  let t = poser(txt, /^version: .*# posé$/gm, 'version: "' + v.version + '"');
  t = poser(t, /^name: .*# posé$/gm, 'name: "' + (v.essai ? 'Domowa essai' : 'Domowa') + '"');
  t = poser(t, /^slug: .*# posé$/gm, 'slug: "' + v.dossier + '"');
  t = poser(t, /^stage: .*# posé$/gm, 'stage: ' + (v.essai ? 'experimental' : 'stable'));
  return poser(t, /^ {2}port: .*# posé$/gm, '  port: ' + (v.essai ? 8444 : 8443));
}
export function dockerfilePour(txt, v) {
  const t = poser(txt, /^ARG DOMOWA_ETIQUETTE=.*$/gm, 'ARG DOMOWA_ETIQUETTE=' + v.etiquette);
  return poser(t, /DOMOWA_PORT_LOCAL=\d+/g, 'DOMOWA_PORT_LOCAL=' + (v.essai ? 18081 : 18080));
}
// Nouveautes (CHANGELOG.md, montre par Home Assistant avant une mise a jour) : premiere section d'HISTORIQUE.md, une rubrique par revision (« ## 3.0.9 »), la plus recente en haut
export function nouveautes(historique, v) {
  const par = new Map(); let dans = false;
  for (const l of String(historique || '').split('\n')) {
    if (l.startsWith('## ')) { if (dans || !l.startsWith('## V' + v.base + ' ')) break; dans = true; continue; }
    if (!dans || !l.startsWith('- ')) continue;
    const m = /^- Révision (\d+)(?: \(([\d/]+)\))? : (.*)$/.exec(l), n = m ? Number(m[1]) : 1;
    if (!par.has(n)) par.set(n, []);
    par.get(n).push('- ' + (m ? m[3].charAt(0).toUpperCase() + m[3].slice(1) + (m[2] ? ' (' + m[2] + ')' : '') : l.slice(2)));
  }
  const out = [...par.keys()].sort((x, y) => y - x).flatMap((n) => ['', '## ' + v.base + '.' + n, '', ...par.get(n)]);
  const tete = v.essai ? ['', '## ' + v.version, '', '- Version d\'essai de la prochaine révision : pour vérifier avant la version finale, à côté de « Domowa ».']
    : par.has(v.revision) ? [] : ['', '## ' + v.version, '', '- Corrections et améliorations.'];
  return ['# Nouveautés', ...tete, ...out, ''].join('\n');
}
export const repertoire = () => 'name: "Domowa"\nurl: "' + URL_DEPOT + '"\nmaintainer: "Domowa <domowa.support@gmail.com>"\n';
const accueil = () => ['# Domowa pour Home Assistant', '', 'Cette branche est lue par Home Assistant : elle est écrite par la publication, jamais à la main. Dans Home Assistant : Paramètres › Applications › « Installer une application » › menu ⋮ › Dépôts › Ajouter, puis coller :',
  '', '    ' + URL_DEPOT + '#' + BRANCHE, '', '- Domowa : versions finales.', '- Domowa essai : versions d\'essai, à côté de la première (données et port à part).', '', 'Installation et réglages : onglet Documentation de chaque application.', ''].join('\n');

const git = (args, cwd) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, maxBuffer: 1 << 26 });
function temporaire(fn) { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'domowa-ha-')); try { return fn(d); } finally { fs.rmSync(d, { recursive: true, force: true }); } }

export function preparer(etiquette, depot, dest) {
  const v = versionHA(etiquette);
  if (!v) throw new Error('etiquette invalide : ' + etiquette);
  if (fs.existsSync(dest) && fs.readdirSync(dest).length) throw new Error('dossier non vide : ' + dest);
  return temporaire((d) => {
    git(['-c', 'advice.detachedHead=false', 'clone', '-q', '--depth', '1', '--branch', etiquette, depot, d + '/code']);
    const lire = (r) => fs.readFileSync(path.join(d, 'code', r));
    const ecrire = (r, c) => { const f = path.join(dest, r); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, c); if (r.endsWith('.sh')) fs.chmodSync(f, 0o755); };
    for (const r of FICHIERS) {
      const c = lire('domo-wa/' + r);
      ecrire(r, r === 'config.yaml' ? configPour(c.toString('utf8'), v) : r === 'Dockerfile' ? dockerfilePour(c.toString('utf8'), v) : c);
    }
    ecrire('cle-publique.pem', lire('distribution/cle-publique.pem'));
    ecrire('CHANGELOG.md', nouveautes(lire('HISTORIQUE.md').toString('utf8'), v));
    return v;
  });
}

// Rend « rien » (dossier identique) ou le commit envoye
export function pousser(etiquette, depot, source) {
  const v = versionHA(etiquette);
  if (!v || !fs.readFileSync(path.join(source, 'config.yaml'), 'utf8').includes('version: "' + v.version + '"')) throw new Error('dossier prepare pour une autre version que ' + etiquette);
  return temporaire((d) => {
    const r = d + '/depot';
    git(['init', '-q', r]);
    const existe = git(['ls-remote', '--heads', depot, 'refs/heads/' + BRANCHE]).trim();
    if (existe) { git(['fetch', '-q', '--depth', '1', depot, 'refs/heads/' + BRANCHE], r); git(['checkout', '-q', '-B', BRANCHE, 'FETCH_HEAD'], r); } else git(['checkout', '-q', '--orphan', BRANCHE], r);
    const dossier = path.join(r, v.dossier);
    if (fs.existsSync(path.join(dossier, 'Dockerfile'))) {
      const la = versionHA((/^ARG DOMOWA_ETIQUETTE=(\S+)$/m.exec(fs.readFileSync(path.join(dossier, 'Dockerfile'), 'utf8')) || [])[1]);
      if (la && plusAncienne(v, la)) throw new Error('version ' + la.version + ' deja en place, plus recente que ' + v.version);
    }
    fs.rmSync(dossier, { recursive: true, force: true });
    fs.cpSync(source, dossier, { recursive: true });
    fs.writeFileSync(path.join(r, 'repository.yaml'), repertoire());
    fs.writeFileSync(path.join(r, 'README.md'), accueil());
    git(['add', '-A', '-f', '.'], r);
    if (!git(['status', '--porcelain'], r).trim()) return 'rien';
    const nom = process.env.PUBLIER_AUTEUR || 'Domowa', courriel = process.env.PUBLIER_COURRIEL || 'domowa@users.noreply.github.com';
    git(['-c', 'user.name=' + nom, '-c', 'user.email=' + courriel, 'commit', '-q', '-m', (v.essai ? 'Domowa essai ' : 'Domowa ') + v.version], r);
    git(['push', '-q', depot, 'HEAD:refs/heads/' + BRANCHE], r);
    return git(['rev-parse', '--short', 'HEAD'], r).trim();
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const [cmd, etiquette, depot, dossier] = process.argv.slice(2);
  try {
    if (!dossier || !['preparer', 'pousser'].includes(cmd)) throw new Error('usage : node outils/publier-ha.mjs preparer|pousser <etiquette> <depot> <dossier>');
    if (cmd === 'preparer') { const v = preparer(etiquette, depot, dossier); console.log('Application Home Assistant ' + v.version + ' (' + v.dossier + ') prête.'); }
    else { const r = pousser(etiquette, depot, dossier), v = versionHA(etiquette); console.log(r === 'rien' ? 'Home Assistant : ' + v.version + ' déjà en place, rien à envoyer.' : 'Home Assistant : ' + v.version + ' publiée (branche ' + BRANCHE + ', ' + r + ').'); }
  } catch (e) { console.log('ECHEC : ' + String((e && e.stderr) || (e && e.message) || e).trim().split('\n').pop()); process.exit(1); }
}
// FIN
