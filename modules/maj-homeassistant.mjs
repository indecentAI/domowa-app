// @zone distribution | Mise a jour du serveur installe comme application de Home Assistant (etape maj-ha), depuis Domowa (navigateur ou APK) : version disponible (GET /addons/self/info du Superviseur), nouveautes (WebSocket update/release_notes), recherche (homeassistant.update_entity) et installation (update.install) par l'API de Home Assistant. Sans route : employe par modules/maj.mjs.
// Regle « Application Home Assistant » de .claude/rules/distribution.md. Le Superviseur refuse qu'une application se mette a jour elle-meme : c'est Home Assistant qui
// installe, par son action documentee update.install. Acces unique : le Superviseur de cette machine (socket Unix, sinon http://supervisor), jeton SUPERVISOR_TOKEN : jamais journalise, rendu ni
// ecrit. Liste fermee d'appels (APPELS) : rien d'autre de Home Assistant n'est lu ni commande ici ; le hub Home Assistant garde sa propre connexion (adresse et jeton).
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { log, ecrireAtomique } from '../core/outils.mjs';

// DOMOWA_SUPERVISEUR : faux Superviseur du banc, sur cette machine seulement
const HOTE = /^http:\/\/127\.0\.0\.1:\d{4,5}$/.test(process.env.DOMOWA_SUPERVISEUR || '') ? process.env.DOMOWA_SUPERVISEUR : 'http://supervisor';
const MINUTE = 60 * 1000, DUREE_MAX = 30 * MINUTE, RECHERCHE = 40 * 1000, INCONNUE = 15 * MINUTE, SUIVI = 20 * 1000;
const SLUG = /^[a-z0-9_-]{1,100}$/, ENTITE = /^update\.[a-z0-9_]{1,250}$/;
const APPELS = {
  infos: ['GET', '/addons/self/info', 10000],
  modele: ['POST', '/core/api/template', 15000],
  chercher: ['POST', '/core/api/services/homeassistant/update_entity', 30000],
  installer: ['POST', '/core/api/services/update/install', DUREE_MAX],
};
export const ECHEC = 'La mise à jour a échoué dans Home Assistant. La version en place reste.';
const SANS_REPONSE = 'Home Assistant ne répond pas : réessayer, ou mettre à jour dans Home Assistant.';
const PAS_ENCORE = 'Home Assistant ne suit pas encore Domowa : réessayer dans un quart d\'heure, ou mettre à jour dans Home Assistant.'; // application installee depuis moins de 15 min (cycle de lecture de HA), ou entite desactivee
const INTROUVABLE = 'Mise à jour introuvable dans Home Assistant : la lancer depuis Home Assistant.';

// « 3.1.2 » -> « v3.1-2 » ; « 3.1.2-essai1 » -> « v3.1-2-essai1 » (inverse de versionHA, outils/publier-ha.mjs) ; autre : null
export function etiquetteDe(version) {
  const m = /^(\d+\.\d+)\.(\d+)(-essai\d+)?$/.exec(String(version || ''));
  return m ? 'v' + m[1] + '-' + m[2] + (m[3] || '') : null;
}

// Resultat de update/release_notes : texte, ou {release_notes, messages} (lu dans le code de Home Assistant 2026.12) ; autre : ''
export function texteNotes(r) {
  const t = r && typeof r === 'object' ? r.release_notes : r;
  return typeof t === 'string' ? t.slice(0, 64 * 1024) : '';
}

// Acces : socket Unix donnee au conteneur (SUPERVISOR_SOCKET, Superviseur recent : elle identifie l'application, sans jeton ; TCP y est annonce comme retire
// un jour), sinon http://supervisor avec le jeton. Relu a chaque appel : la socket peut manquer (Superviseur plus ancien, redemarrage)
const parSocket = (socket) => /^\/[\w./-]{1,100}\.sock$/.test(socket || '') && fs.existsSync(socket);
// Appel reel : {status, json, texte} ; status 0 : pas de reponse (hote absent, delai)
function appelReel(jeton, socket) {
  return (nom, corps) => new Promise((resolve) => {
    const [methode, chemin, ms] = APPELS[nom], envoi = corps ? JSON.stringify(corps) : '', local = parSocket(socket), u = new URL(HOTE);
    const fin = (status, texte) => { clearTimeout(m); let json = null; try { json = JSON.parse(texte); } catch { /* texte */ } resolve({ status, json, texte }); };
    const req = http.request({ ...(local ? { socketPath: socket } : { host: u.hostname, port: u.port || 80 }), agent: false, method: methode, path: chemin,
      headers: { ...(local ? {} : { Authorization: 'Bearer ' + jeton }), 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(envoi) } }, (res) => {
      let t = ''; res.setEncoding('utf8');
      res.on('data', (x) => { if (t.length < 256 * 1024) t += x; }).on('end', () => fin(res.statusCode || 0, t)).on('error', () => fin(0, ''));
    });
    const m = setTimeout(() => { req.destroy(); fin(0, ''); }, ms); m.unref();
    req.on('error', () => fin(0, ''));
    req.end(envoi);
  });
}
// Nouveautes entre la version installee et la disponible (CHANGELOG.md) : texte, ou '' sans reponse en 8 s. ws : deja livre (dependance de dirigera) ; le WebSocket de Node ne sait pas ouvrir une socket Unix
function notesReelles(jeton, socket) {
  return async (entite) => {
    const WS = await import('ws').then((x) => x.default, () => null);
    if (!WS) return '';
    return new Promise((resolve) => {
      const local = parSocket(socket);
      const ws = new WS((local ? 'ws+unix:' + socket + ':' : HOTE.replace('http', 'ws')) + '/core/websocket', { maxPayload: 1024 * 1024, followRedirects: false });
      const fin = (t) => { clearTimeout(m); resolve(t); ws.terminate(); };
      const m = setTimeout(() => fin(''), 8000);
      ws.on('error', () => fin('')).on('close', () => fin(''));
      ws.on('message', (t) => {
        let x; try { x = JSON.parse(String(t)); } catch { return; }
        if (x.type === 'auth_required') ws.send(JSON.stringify({ type: 'auth', access_token: local ? '' : jeton }));
        else if (x.type === 'auth_ok') ws.send(JSON.stringify({ id: 1, type: 'update/release_notes', entity_id: entite }));
        else if (x.type === 'auth_invalid') fin('');
        else if (x.id === 1) fin(x.success ? texteNotes(x.result) : '');
      });
    });
  };
}

/**
 * Dependances remplacables (essais : banc/unitaires/maj-homeassistant.test.mjs).
 * @param {{sauv: string, installee: () => string, jeton?: string, socket?: string, horloge?: () => number, journal?: (...a: any[]) => void, appeler?: Function, nouveautes?: Function, attendre?: (fn: () => void, ms: number) => void}} d
 */
export function creerMajHA(d) {
  const horloge = d.horloge || Date.now, journal = d.journal || log, possible = !!(d.jeton || d.appeler || parSocket(d.socket));
  const appeler = d.appeler || appelReel(d.jeton, d.socket), nouveautes = d.nouveautes || notesReelles(d.jeton, d.socket);
  const attendre = d.attendre || ((fn, ms) => { setTimeout(fn, ms).unref(); });
  const DEMANDE = path.join(d.sauv, 'maj-ha.json'), RESULTAT = path.join(d.sauv, 'maj-resultat.json');
  const iso = (t) => new Date(t).toISOString();
  let entite = null;     // entite update de cette application, une fois trouvee
  let notes = null;      // {version, liste, le} : liste vide relue apres une minute
  let recherche = null;  // {le} : derniere recherche demandee
  let absente = null;    // derniere recherche sans entite (ms)
  let operation = null;  // {debut, vers}
  let echec = null;      // {message, le}
  const enCours = () => !!operation && horloge() - operation.debut < DUREE_MAX;

  // Seuls ces champs sont gardes (le reste de la reponse decrit la machine)
  async function infos() {
    const r = await appeler('infos'), x = r.status === 200 && r.json && r.json.data;
    return x && SLUG.test(x.slug) ? { slug: x.slug, version: String(x.version || ''), derniere: String(x.version_latest || ''), disponible: x.update_available === true } : null;
  }
  // Un seul modele Jinja : l'entite update dont l'image est celle de cette application (son nom et sa langue changent, pas son image) ; aucune autre entite n'est lue
  async function chercherEntite(slug) {
    if (entite) return entite;
    const r = await appeler('modele', { template: "{{ states.update | selectattr('attributes.entity_picture', 'in', ['/api/hassio/addons/" + slug + "/icon', '/api/hassio/apps/" + slug + "/icon']) | map(attribute='entity_id') | first | default('') }}" });
    const t = String(r.texte || '').trim();
    if (r.status === 200 && ENTITE.test(t)) entite = t;
    return entite;
  }
  // La demande est ecrite avant l'arret : la nouvelle version, au demarrage, y lit qu'elle vient de Domowa (« Derniere operation reussie », page rechargee)
  function conclure(nomDe) {
    let x; try { x = JSON.parse(fs.readFileSync(DEMANDE, 'utf8')); } catch { return; }
    if (enCours()) return;
    const ici = d.installee();
    if (x && x.vers === ici && ici) ecrireAtomique(RESULTAT, JSON.stringify({ de: nomDe(x.de), vers: nomDe(x.vers), resultat: 'ok', le: iso(horloge()) }), 0o600);
    else if (x && !echec) echec = { message: ECHEC, le: String(x.le || iso(horloge())) }; // conteneur relance dans la meme version
    fs.rmSync(DEMANDE, { force: true });
  }
  function rater(op, motif) {
    if (operation !== op) return;
    operation = null; echec = { message: ECHEC, le: iso(horloge()) };
    fs.rmSync(DEMANDE, { force: true });
    journal('mise à jour : refusée ou en échec dans Home Assistant (' + motif + ')');
  }
  // Reponse perdue pendant une longue construction (le relais du Superviseur s'arrete a 5 min) : la suite se lit dans l'etat de l'entite
  async function suivre(op, calmes) {
    if (operation !== op || !enCours()) { rater(op, 'délai'); return; }
    const r = await appeler('modele', { template: "{{ state_attr('" + entite + "', 'in_progress') }}" });
    const fini = r.status === 200 && !/^(True|\d+)$/.test(String(r.texte).trim());
    if (fini && calmes >= 2) { rater(op, 'arrêtée'); return; } // version changee : ce conteneur n'existe plus
    attendre(() => suivre(op, fini ? calmes + 1 : 0), SUIVI);
  }

  return {
    possible: () => possible,
    enCours,
    // Complete l'etat rendu par GET /api/maj ; lireNotes et lireEtiquette : ceux de modules/maj.mjs
    async etat(base, { lireEtiquette, lireNotes }) {
      const nom = (e) => { const x = lireEtiquette(e); return x ? x.nom : String(e || '').slice(0, 40); };
      conclure(nom);
      base.ici = true;
      if (echec) base.dernier = { de: '', vers: '', resultat: 'echec', message: echec.message, le: echec.le };
      if (enCours()) { base.etat = 'en_cours'; return base; }
      if (operation) rater(operation, 'délai');
      const i = await infos();
      if (!i) { base.motif = SANS_REPONSE; return base; }
      if (recherche) base.verifie_le = iso(recherche.le);
      if (!i.disponible) {
        if (absente !== null && horloge() - absente < INCONNUE) { base.motif = PAS_ENCORE; return base; }
        base.verification = !!recherche && horloge() - recherche.le < RECHERCHE;
        base.etat = base.verification ? 'inconnu' : 'a_jour';
        return base;
      }
      const cle = etiquetteDe(i.derniere), v = cle && lireEtiquette(cle);
      if (!v) { base.motif = INTROUVABLE; return base; }
      if (!notes || notes.version !== i.derniere || (!notes.liste.length && horloge() - notes.le >= MINUTE)) {
        const e = await chercherEntite(i.slug);
        const t = e ? lireNotes(await nouveautes(e)) : [];
        notes = { version: i.derniere, liste: t.length ? [v.nom, ...t.slice(1)] : [], le: horloge() };
      }
      base.disponible = { ...v, cle, notes: notes.liste };
      base.etat = 'disponible';
      return base;
    },
    // Home Assistant relit le depot 10 s apres la demande (regroupement des demandes) : l'etat suivant porte verification
    async verifier() {
      const i = await infos(), e = i && await chercherEntite(i.slug);
      absente = i && !e ? horloge() : null;
      if (!e) return;
      const r = await appeler('chercher', { entity_id: e });
      if (r.status === 200) recherche = { le: horloge() };
      echec = null; notes = null;
    },
    // Sauvegarde de l'application par Home Assistant (« backup ») : retour en arriere en la restaurant. Refus : message, sinon null
    async installer(cle, de) {
      const i = await infos();
      if (!i) return SANS_REPONSE;
      if (!i.disponible || etiquetteDe(i.derniere) !== cle) return 'La version disponible n\'est plus celle affichée : relire.';
      const e = await chercherEntite(i.slug);
      if (!e) return INTROUVABLE;
      if (enCours()) return 'Une mise à jour est déjà en cours.';
      const op = { debut: horloge(), vers: cle };
      operation = op; echec = null;
      fs.mkdirSync(d.sauv, { recursive: true, mode: 0o700 });
      ecrireAtomique(DEMANDE, JSON.stringify({ de, vers: cle, le: iso(op.debut) }), 0o600);
      journal('mise à jour : demandée à Home Assistant');
      appeler('installer', { entity_id: e, backup: true }).then((r) => {
        if (operation !== op) return;
        if ((r.status >= 400 && r.status < 502) || (r.status !== 200 && horloge() - op.debut < MINUTE)) rater(op, String(r.status || 'sans réponse'));
        else attendre(() => suivre(op, 0), SUIVI); // reussie : ce conteneur va s'arreter ; relais interrompu : construction en cours
      });
      return null;
    },
  };
}
// FIN
