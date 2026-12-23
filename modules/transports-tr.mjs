// @zone transports | Temps réel GTFS-RT (étape transports-temps-reel, demande du 23/12 : « passer aux horaires temps réel de chaque réseau qui les partage ») : lecteur protobuf
// sans bibliothèque des messages de gtfs-realtime.proto (google/transit, proto2 : FeedMessage, FeedEntity, TripUpdate, Alert ; VehiclePosition ignoré) et application aux départs
// théoriques d'un paquet (retard, suppression, arrêt sauté) selon la spécification « Trip Updates » (retard d'un arrêt propagé aux arrêts suivants jusqu'à la mise à jour suivante ;
// NO_DATA : inconnu ensuite ; retard de la course à défaut). Alertes en cours (active_period) d'une ligne, d'un arrêt, d'une course affichée ou du réseau entier.
export const ENTITES_MAX = 300000, ALERTES_MAX = 3, ALERTE_TITRE = 160, ALERTE_TEXTE = 400;

// ---------- Protobuf (encodage binaire, types 0 varint, 1 fixe 64, 2 longueur, 5 fixe 32) ----------
// Varint en deux moitiés de 32 bits : entiers négatifs (int32/int64 sur 10 octets) exacts
function varint(b, st) {
  let lo = 0, hi = 0, i = 0, x;
  do {
    if (st.p >= b.length) throw new Error('flux temps réel tronqué');
    x = b[st.p++];
    if (i < 28) lo |= (x & 0x7f) << i;
    else if (i === 28) { lo |= (x & 0x0f) << 28; hi |= (x & 0x7f) >> 4; }
    else if (i < 64) hi |= (x & 0x7f) << (i - 32);
    i += 7;
    if (i > 70) throw new Error('flux temps réel illisible');
  } while (x & 0x80);
  return { lo: lo >>> 0, hi: hi >>> 0 };
}
const nombre = (x) => (x.hi & 0x80000000 ? -((~x.hi >>> 0) * 4294967296 + (~x.lo >>> 0) + 1) : x.hi * 4294967296 + x.lo);
// Champs d'un message -> Map(numéro -> [valeurs]) ; varint : {lo, hi} ; longueur : Buffer (sous-message ou texte)
export function champs(b) {
  const st = { p: 0 }, m = new Map();
  while (st.p < b.length) {
    const t = varint(b, st), cle = t.lo + t.hi * 4294967296, n = Math.floor(cle / 8), type = cle % 8;
    let val;
    if (type === 0) val = varint(b, st);
    else if (type === 1) { st.p += 8; val = null; }
    else if (type === 5) { st.p += 4; val = null; }
    else if (type === 2) { const l = nombre(varint(b, st)); if (l < 0 || st.p + l > b.length) throw new Error('flux temps réel tronqué'); val = b.subarray(st.p, st.p + l); st.p += l; }
    else throw new Error('flux temps réel illisible');
    if (st.p > b.length) throw new Error('flux temps réel tronqué');
    if (val === null) continue;
    let l = m.get(n); if (!l) { l = []; m.set(n, l); } l.push(val);
  }
  return m;
}
const un = (m, n) => { const l = m.get(n); return l ? l[l.length - 1] : undefined; };
const txt = (m, n) => { const x = un(m, n); return x && Buffer.isBuffer(x) ? x.toString('utf8') : null; };
const ent = (m, n) => { const x = un(m, n); return x && !Buffer.isBuffer(x) ? nombre(x) : null; };
const sous = (m, n) => { const x = un(m, n); return x && Buffer.isBuffer(x) ? champs(x) : null; };
const tous = (m, n) => (m.get(n) || []).filter(Buffer.isBuffer).map(champs);
const propre = (s, n) => (typeof s === 'string' ? s.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '');
// TranslatedString : texte français, sinon sans langue, sinon le premier
function traduit(m) {
  if (!m) return '';
  const l = tous(m, 1).map((t) => ({ t: txt(t, 1) || '', l: (txt(t, 2) || '').toLowerCase() }));
  const x = l.find((y) => y.l === 'fr' || y.l.startsWith('fr-')) || l.find((y) => !y.l) || l[0];
  return x ? x.t : '';
}
const evenement = (m) => (m ? { delai: ent(m, 1), heure: ent(m, 2), prevue: ent(m, 4) } : null);

// FeedMessage -> {temps (s, en-tête), courses: Map(trip_id -> {date?, annulee, delai?, arrets: [{seq?, stop?, saute, sans, dep, arr}]}), alertes: [...]}
export function analyserFlux(b) {
  const f = champs(b), h = sous(f, 1), r = { temps: h ? ent(h, 3) : null, courses: new Map(), alertes: [] };
  const liste = f.get(2) || [];
  if (liste.length > ENTITES_MAX) throw new Error('flux temps réel trop grand');
  for (const e0 of liste) {
    if (!Buffer.isBuffer(e0)) continue;
    const e = champs(e0);
    if (ent(e, 2) === 1) continue; // is_deleted
    const tu = sous(e, 3);
    if (tu) {
      const td = sous(tu, 1), id = td && txt(td, 1);
      if (id) {
        const rel = td ? ent(td, 4) : null;
        r.courses.set(id, { date: (td && txt(td, 3)) || null, annulee: rel === 3 || rel === 7, delai: ent(tu, 5),
          arrets: tous(tu, 2).map((s) => { const rs = ent(s, 5); return { seq: ent(s, 1), stop: txt(s, 4), saute: rs === 1, sans: rs === 2, arr: evenement(sous(s, 2)), dep: evenement(sous(s, 3)) }; }) });
      }
    }
    const al = sous(e, 5);
    if (al && r.alertes.length < 500) {
      r.alertes.push({ periodes: tous(al, 1).map((p) => [ent(p, 1), ent(p, 2)]),
        cibles: tous(al, 5).map((s) => { const td = sous(s, 4); return { agence: txt(s, 1), route: txt(s, 2), stop: txt(s, 5), trip: td ? txt(td, 1) : null }; }),
        effet: ent(al, 7), titre: propre(traduit(sous(al, 10)), ALERTE_TITRE), texte: propre(traduit(sous(al, 11)), ALERTE_TEXTE) });
    }
  }
  return r;
}
// Plusieurs flux d'un réseau (mises à jour et alertes souvent séparées) -> un seul
export function fusionner(l) {
  const r = { temps: null, courses: new Map(), alertes: [] };
  for (const x of l) { if (x.temps && (!r.temps || x.temps > r.temps)) r.temps = x.temps; for (const [k, v] of x.courses) r.courses.set(k, v); r.alertes.push(...x.alertes); }
  return r;
}

// ---------- Application aux départs ----------
// Retard (s) d'un départ prévu à prevu (secondes Unix) au rang seq, arrêt parmi quais ; -> {supprime} | {retard} | null (inconnu)
export function retardDe(c, seq, quais, prevu) {
  if (!c) return null;
  if (c.annulee) return { supprime: true };
  const de = (u) => { const e = (u.dep && (u.dep.delai !== null || u.dep.heure !== null)) ? u.dep : u.arr; if (!e) return null;
    if (e.delai !== null) return e.delai; if (e.heure !== null && prevu !== null) return e.heure - prevu; return null; };
  const ici = c.arrets.find((u) => (u.seq !== null && seq !== null ? u.seq === seq : !!u.stop && quais.has(u.stop)));
  if (ici) { if (ici.saute) return { supprime: true }; if (ici.sans) return null; const d = de(ici); if (d !== null) return { retard: d }; }
  // propagation : dernière mise à jour d'un rang inférieur (spécification : retard propagé aux arrêts suivants ; NO_DATA : inconnu)
  let av = null;
  if (seq !== null) for (const u of c.arrets) if (u.seq !== null && u.seq < seq && (!av || u.seq > av.seq)) av = u;
  if (av) { if (av.sans) return null; const e = (av.dep && av.dep.delai !== null) ? av.dep : av.arr; if (e && e.delai !== null) return { retard: e.delai };
    if (e && e.heure !== null && e.prevue !== null) return { retard: e.heure - e.prevue }; }
  return c.delai !== null ? { retard: c.delai } : null;
}
const EFFETS = { 1: 'interrompu', 2: 'reduit', 3: 'retards', 4: 'deviation', 6: 'modifie', 9: 'deplace' };
// Alertes en cours qui touchent l'arrêt suivi : ligne affichable, arrêt (quais), course affichée, ou réseau entier (agence seule) -> [{titre, texte, effet, lignes}]
export function alertesDe(tr, maintenant, routes, quais, trips, lignes) {
  const t = Math.floor(maintenant.getTime() / 1000), r = [], vus = new Set();
  for (const a of tr.alertes) {
    if (a.periodes.length && !a.periodes.some(([d, f]) => (d === null || d <= t) && (f === null || f === 0 || t < f))) continue;
    if (!a.titre && !a.texte) continue;
    const touche = a.cibles.filter((c) => (c.route && routes.has(c.route)) || (c.stop && quais.has(c.stop)) || (c.trip && trips.has(c.trip)) || (c.agence && !c.route && !c.stop && !c.trip));
    if (!touche.length) continue;
    const k = a.titre + '|' + a.texte; if (vus.has(k)) continue; vus.add(k);
    const ls = [...new Set(touche.map((c) => c.route).filter((x) => x && routes.has(x)).map((x) => (lignes[x] && lignes[x].court) || ''))].filter(Boolean).slice(0, 6);
    r.push({ titre: a.titre || a.texte.slice(0, ALERTE_TITRE), texte: a.titre ? a.texte : '', effet: EFFETS[a.effet] || 'info', lignes: ls });
    if (r.length >= ALERTES_MAX) break;
  }
  return r;
}
// ---------- Île-de-France Mobilités : prochains passages PRIM (SIRI Lite JSON ; étape transports-prim) ----------
// Arrêt du GTFS IDFM -> MonitoringRef (documentation GTFS IDFM : RER et Transilien « IDFM:monomodalStopPlace:<ZdA> », stations « IDFM:<ZdC> », arrêts « IDFM:<ArR> » ;
// documentation PRIM : ZdA et ZdC « STIF:StopArea:SP:<id>: », ArR « STIF:StopPoint:Q:<id>: », SNCF : ZdA ou ZdC seulement) ; station = arrêt qui a des quais
export function refPrim(id, station) {
  let m = /^IDFM:monomodalStopPlace:(\d+)$/.exec(id || '');
  if (m) return 'STIF:StopArea:SP:' + m[1] + ':';
  m = /^IDFM:(\d+)$/.exec(id || '');
  return m ? (station ? 'STIF:StopArea:SP:' : 'STIF:StopPoint:Q:') + m[1] + ':' : null;
}
export const PASSAGES_MAX = 500, ECART_PRIM = 90;
const val = (x) => (x == null ? null : Array.isArray(x) ? val(x[0]) : typeof x === 'object' ? val(x.value) : String(x));
const quand = (x) => { const t = Date.parse(val(x) || ''); return Number.isFinite(t) ? Math.floor(t / 1000) : null; };
// Réponse stop-monitoring -> {passages: [{route (route_id du GTFS IDFM : IDFM:Cxxxxx), prevu, reel (s Unix), annule}]}
export function analyserPrim(j) {
  const d = j && j.Siri && j.Siri.ServiceDelivery && j.Siri.ServiceDelivery.StopMonitoringDelivery;
  if (!Array.isArray(d)) throw new Error('temps réel IDF : réponse inattendue');
  const passages = [];
  for (const x of d) for (const v of (x && Array.isArray(x.MonitoredStopVisit) ? x.MonitoredStopVisit : [])) {
    const mvj = v && v.MonitoredVehicleJourney, mc = mvj && mvj.MonitoredCall;
    if (!mc || passages.length >= PASSAGES_MAX) continue;
    const l = /C\d{5}/.exec(val(mvj.LineRef) || '');
    if (!l) continue;
    const statut = String(val(mc.DepartureStatus) || val(mc.ArrivalStatus) || '').toLowerCase();
    passages.push({ route: 'IDFM:' + l[0], prevu: quand(mc.AimedDepartureTime) ?? quand(mc.AimedArrivalTime), reel: quand(mc.ExpectedDepartureTime) ?? quand(mc.ExpectedArrivalTime), annule: statut === 'cancelled' });
  }
  return { passages };
}
// Départ prévu à prevu (s Unix) sur route -> passage PRIM de même ligne dont l'heure prévue est la plus proche (ECART_PRIM s au plus, une fois chacun) ; sans heure prévue : non rapproché
export function retardPrim(tr, route, prevu, pris) {
  let b = null;
  for (const p of tr.passages) if (p.route === route && p.prevu !== null && !pris.has(p) && Math.abs(p.prevu - prevu) <= ECART_PRIM && (!b || Math.abs(p.prevu - prevu) < Math.abs(b.prevu - prevu))) b = p;
  if (!b) return null;
  pris.add(b);
  return b.annule ? { supprime: true } : b.reel !== null ? { retard: b.reel - b.prevu } : null;
}
// Messages d'information trafic PRIM (Navitia line_reports ; objet Disruption : status past | active | future, severity.effect (énumération GTFS-RT), messages [{text, channel
// {content_type, types}}] ; texte parfois en HTML) -> alertes [{titre, texte, effet, lignes}] des perturbations actives
const EFFETS_TEXTE = { NO_SERVICE: 'interrompu', REDUCED_SERVICE: 'reduit', SIGNIFICANT_DELAYS: 'retards', DETOUR: 'deviation', MODIFIED_SERVICE: 'modifie', STOP_MOVED: 'deplace' };
const sansHtml = (t) => String(t || '').replace(/<br\s*\/?>|<\/p>/gi, ' ').replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'");
export function analyserAlertesPrim(j, court) {
  if (!j || !Array.isArray(j.disruptions)) throw new Error('temps réel IDF : réponse inattendue');
  const r = [], vus = new Set();
  for (const d of j.disruptions) {
    if (!d || d.status !== 'active' || !Array.isArray(d.messages)) continue;
    const ms = d.messages.filter((m) => m && typeof m.text === 'string');
    const types = (m) => (m.channel && Array.isArray(m.channel.types) ? m.channel.types : []);
    const titreM = ms.find((m) => types(m).includes('title')), texteM = ms.find((m) => m !== titreM && m.channel && m.channel.content_type === 'text/plain') || ms.find((m) => m !== titreM);
    const titre = propre(sansHtml(titreM ? titreM.text : texteM ? texteM.text : ''), ALERTE_TITRE), texte = propre(sansHtml(titreM && texteM ? texteM.text : ''), ALERTE_TEXTE);
    if (!titre || vus.has(titre + '|' + texte)) continue;
    vus.add(titre + '|' + texte);
    r.push({ titre, texte: texte === titre ? '' : texte, effet: EFFETS_TEXTE[d.severity && d.severity.effect] || 'info', lignes: court ? [court] : [] });
  }
  return r;
}
// FIN
