/* GGgames — Crampons : « Rouler ensemble », le salon, du code au podium et au départ suivant (docs/JEU-QUAD.md, § 8.3).
 * Chargé en ouvrant « À plusieurs », ou sur une invitation, avec css/games/quad-salon.css : qui joue seul n’en porte pas le poids. Le réseau est dans js/sim/quad-ensemble.js.
 *
 *   GG.sim.quadSalon.feuille() → Promise     sa feuille de style, à attendre avant la première page
 *   GG.sim.quadSalon(mod, …) → L             une seule fois ; mod : GG.byId.quad ; ensuite ce que le menu nous prête de ses dessins, de ses gestes et de ses mots. Mêmes noms, même ordre
 *                                            que l’appel, dans installe() de js/games/quad.js : tests/test_quad.js compare les deux listes
 *   L.entre(vue)            « Rouler ensemble », une invitation ('rejoindre'), un rechargement de la page : on arrive ici
 *   L.page(vue)             'plusieurs' | 'rejoindre' | 'salon' | 'arrivee', en texte          L.pose(r, h, garde)     la poser ; vrai si elle y était déjà, et que seul ce qui change a bougé
 *   L.recule()              « Retour » : vrai si c’est réglé ici                               L.pese()                le menu a fini de peser : vrai si c’est au salon de le dire
 *   L.revient(c)            la 3D n’a pas pu s’ouvrir                                          L.rentre(c, res, o)     elle s’est refermée
 *   L.quitte()              la question à poser avant de quitter Crampons par le menu ☰, ou '' L.ferme()               tout s’arrête
 *   L.faux(E, plus)         essais : un salon sans réseau */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {}, feuille = null;
  GG.sim = GG.sim || {};
  GG.sim.quadSalon = function (mod, CASQUES, GESTES, ICONES, LIBRE, LUMIERES, PRUDENTS, QUATRE, RETOUR, TERRES, abandonne, affiche, aller, apporte, arreteTout, astre, bas, cadreSur, casque, choixCouleur, choixMachine, choixTerrain, cible, ciel, corps, de,
    demandeCapteur, demandeSur, distance, enHaut, enregistre, enumere, erreurDe, esc, fige, go, hasard, horsLigne, ic, ici, info, lance, leDepart, leParcours, leTerrain, lien, liens, lointains, lumiereDe, mele, meteoDe, metres, mo, moment, montre,
    morceau, nombre, objet, option, penche, peser, possede, pris, propre, punaise, question, reste, segments, son, teinteDe, uneFois, veille, vibre, vignette, visible) {
  var V = mod._V, D = mod._D, CARTES = mod.CARTES, CIELS = mod.CIELS, COTES = mod._COTES, DEPARTS = mod.DEPARTS, HEURES = mod.HEURES, MACHINES = mod.MACHINES, PARCOURS = mod.PARCOURS, messageDe = mod._messageDe;
  /* V.nom : son prénom ; V.mot : la phrase qui explique un retour à l’entrée ; V.code, V.de : le code tapé ou reçu, et qui invite.
     S : la sortie ouverte, ou null. E, son lien (quadEnsemble) ; off, qui retire notre écoute ; hote ; ouvert : on y est entré ; reprise : on y revient après un rechargement ; code et de : ce que l’on
     a tapé, et qui invite ; choix : la machine préférée ; dite : ce que les autres savent de nous ; veut : « C’est bon pour moi » ; accord : la réponse du capteur, demandée dans ce geste ; parti : la
     dernière sortie où ce téléphone est allé ; attend : un départ vient d’être donné sans nous ; roulent : combien d’autres roulaient au dernier signe ; terrain : celui qui est en route vers ce
     téléphone ; tenus : ceux qu’il a reçus ici (en mémoire, s’il n’a plus de place) ; mot : l’ennui du moment ; loin : c’est l’hôte que l’on attend ; bonjour : une phrase au retour ; fin : la phrase de la fin, gardée tant que l’on roule ;
     casques, arrives, noms : par joueur, sa teinte, l’heure de son arrivée, son prénom ; doigt, tard : un doigt est posé, la page attendra qu’il se lève ; vu : ce que la page montre ;
     encore : un terrain que le réseau a coupé, à reprendre à son retour ; silence : la minuterie qui guette s’il arrive toujours ; vif, sommeil : l’écran tenu allumé ; ecrit, bat : quand la place a été gardée pour la dernière fois,
     et la minuterie qui y veille ; jouee : l’épreuve du dernier départ, { k, nom, jeu } ; partants : ceux qui ont dit « J’en suis ! » au podium ; suivi : le genre et le terrain déjà annoncés ; accepte : un terrain a déjà été pris ici, le suivant viendra sans redemander ; invite : l’invitation est partie ; courait : on roulait quand la page s’est rechargée */
  var S = null;
  var GENRES = [['balade', 'Balade', 'On flâne, on s’attend, on se sort du bourbier. Chacun vient et repart quand il veut.'],
    ['course', 'Course', 'Une spéciale, le même départ pour tous, et le classement en direct.'],
    ['zone', 'Trial', 'Une zone à portes, chacun son passage\u00a0: les autres regardent. Le moins de pénalités gagne\u00a0; à égalité, le plus rapide.']];
  var PAGES = { plusieurs: vuePlusieurs, rejoindre: vueRejoindre, salon: vueSalon, arrivee: vueArrivee };
  var PLACE = 'gg-quad-salon', ECRAN = 6e5;                    // la place gardée dix minutes (mod._gardee) : sessionStorage si la page se recharge, localStorage si le téléphone ferme l’appli ; l’écran reste allumé dix minutes après le dernier signe de vie
  V.nom = null; V.mot = ''; V.livree = '';
  ICONES.inviter = ic('<path d="M12 15V4M8 7.500l4-4 4 4M7 11H5.500v9h13v-9H17"/>');

  /* ---------- le prénom : celui que l’appli connaît déjà ---------- */
  function prenom() {
    if (V.nom == null) { try { V.nom = propre(objet(JSON.parse(root.localStorage.getItem('gg-profil'))).nom, 14); } catch (e) { V.nom = ''; } }
    return V.nom;
  }
  function gardePrenom(n) { // « online-name » est le champ de la coque : ce que l’on y écrit, elle le retient pour tous les jeux (retiensNom, js/app.js)
    var e = document.getElementById('online-name');
    if (e && n && e.value !== n) { e.value = n; e.dispatchEvent(new Event('change', { bubbles: true })); }
  }
  function champPrenom() {
    return '<h3>Votre prénom</h3><div class="qd-noms"><div>' + casque(0) + '<input type="text" maxlength="14" autocomplete="off" autocapitalize="words" spellcheck="false" enterkeyhint="done" data-s="nom" value="' + esc(prenom()) + '" placeholder="Prénom" aria-label="Votre prénom"></div></div>';
  }

  /* ---------- le code, le lien ---------- */
  function codePropre(t) { // ce que l’on tape, ou une invitation collée entière
    var m = /#c=([a-z0-9]{4,8})/i.exec(String(t || ''));
    return (m ? m[1] : String(t || '')).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  }
  function largeurDe(c) { return (0.45 + c.split('').reduce(function (n, x) { return n + (x === 'W' ? 0.96 : x === 'M' ? 0.83 : /[QGADNUXHT]/.test(x) ? 0.71 : 0.64); }, 0)).toFixed(2); }   // un W tient la place de deux 5 : le code s’écrit aussi grand que la plaque le permet
  function codeDit(c) { c = codePropre(c); return c.length > 3 ? c.slice(0, 3) + '\u00a0' + c.slice(3) : c; }
  function invitation() { // la même forme de lien que les autres jeux (lienDePartie, js/app.js)
    var c = S.E.code, n = prenom();
    return n + ' vous invite à rouler dans Crampons, sur GGgames\u00a0! 🏁\n\nTouchez ce lien pour entrer dans la sortie\u00a0: ' + location.origin + location.pathname + '?jeu=quad&de=' + encodeURIComponent(n) + '#c=' + c + '\n\n' +
      '(ou, dans l’appli\u00a0: Crampons, «\u00a0À plusieurs\u00a0», «\u00a0Rejoindre avec un code\u00a0» → ' + c + ')';
  }
  function inviter() {
    var s = S, t = invitation(), c = codeDit(S.E.code);
    function parti() { s.invite = true; }
    function sinon() { parti(); info('Le code à donner\u00a0: ' + c); }
    if (navigator.share) navigator.share({ title: 'Crampons, rouler ensemble', text: t }).then(parti, function (e) { if (!e || e.name !== 'AbortError') sinon(); });
    else if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(function () { parti(); info('Invitation copiée\u00a0: il ne reste qu’à l’envoyer.'); }, sinon);
    else sinon();
  }

  /* ---------- ce que disent les autres téléphones, relu avant de servir ---------- */
  function parcoursDe(jeu) { return PARCOURS.filter(function (m) { return (m.chapitre === 'trial') === (jeu === 'zone'); }); }
  function sortie() { // les réglages de l’hôte, en choses que ce téléphone connaît
    var r = objet(S.E.reglages), jeu = r.jeu === 'course' || r.jeu === 'zone' ? r.jeu : 'balade', l = parcoursDe(jeu), m = jeu === 'balade' ? null : l.filter(function (x) { return x.id === r.parcours; })[0] || l[0], c, k;
    c = m ? m.carte : possede(CARTES, r.carte) ? r.carte : LIBRE.carte;
    k = possede(CIELS, r.meteo) ? r.meteo : m ? m.ciel : LIBRE.ciel;
    return { jeu: jeu, m: m, carte: c, depart: m ? null : leDepart(c, r.depart), heure: nombre(r.heure, 0, 24), ciel: k, meteo: meteoDe(k) };
  }
  function permisIci() { var m = sortie().m; return m ? m.permis : QUATRE; }
  function machineIci() { var l = permisIci(); return l.indexOf(S.choix) !== -1 ? S.choix : l[0]; }   // un parcours peut refuser la machine préférée : on prend la première qu’il admet, sans oublier l’autre
  function casqueDe(j) { // la teinte que donne l’hôte ; à défaut, la première libre, et la même tant qu’il est là
    var k = S.casques, n = 0, pris;
    if (typeof j.casque === 'number' && j.casque >= 0 && j.casque < CASQUES.length) k[j.id] = Math.floor(j.casque);
    else if (!possede(k, j.id)) {
      pris = S.E.joueurs.map(function (x) { return k[x.id]; });
      while (n < CASQUES.length - 1 && pris.indexOf(n) !== -1) n++;
      k[j.id] = n;
    }
    return k[j.id];
  }
  /* la sortie en cours, ou qui vient de finir : l’hôte a pu régler la suivante depuis, c’est celle du dernier départ qui compte */
  function enCours() { return (S.jouee || sortie()).jeu; }
  function lignes() { return enCours() !== 'balade' && Array.isArray(S.E.classement) ? S.E.classement : []; }
  function equipe() {
    var c = lignes();
    return (Array.isArray(S.E.joueurs) ? S.E.joueurs : []).slice(0, 6).map(function (j) {
      var v = possede(MACHINES, j.vehicule) ? j.vehicule : 'sanglier', dehors = j.ou === 'sortie', fini = dehors && c.some(function (x) { return x.id === j.id && x.etat !== 'roule'; });      // fini : la course est derrière lui, il regarde les autres ou le podium ; il ne retient plus personne
      return { id: String(j.id), nom: propre(j.nom, 14) || 'Pilote', vehicule: v, couleur: /^#[0-9a-f]{6}$/i.test(j.couleur) ? j.couleur : MACHINES[v].couleur, casque: casqueDe(j), hote: !!j.hote, pret: !!j.pret, charge: Math.round(nombre(j.charge, 0, 1) * 100) / 100, la: j.la !== false && !(j.hote && S.loin), dehors: dehors && !fini, podium: fini, partant: fini && !!S.partants[j.id], moi: j.id === S.E.moi };
    });
  }
  function guide(l) { l = l.filter(function (j) { return j.hote; })[0]; return l ? l.nom : S.de || 'Votre guide'; }
  function dehors(l) { return l.filter(function (j) { return j.dehors && j.la && !j.moi; }); }     // ceux qui roulent en ce moment
  function lesNoms(l) { return enumere(l.map(function (j) { return esc(j.nom); })); }
  function quiRoule(l) { return lesNoms(l) + (l.length > 1 ? ' roulent' : ' roule'); }
  function manquent(l) { // qui n’est pas prêt : ceux qui se préparent encore ; ceux que le réseau a perdus
    return [l.filter(function (j) { return !j.moi && j.la && !j.pret && !j.dehors && !j.podium; }), l.filter(function (j) { return !j.moi && !j.la; })];
  }
  function ditManque(m) { // « Léa se prépare encore, Papi a perdu le réseau » ; vide : personne ne manque
    function qui(l, un, tous) { return l.length ? (l.length < 3 ? lesNoms(l) : l.length) + (l.length > 1 ? tous : un) : ''; }
    var a = qui(m[0], ' se prépare encore', ' se préparent encore'), b = qui(m[1], ' a perdu le réseau', ' ont perdu le réseau');
    return a + (a && b ? ', ' : '') + b;
  }
  function epreuve() { var r = objet(S.E.reglages), q = sortie(); return { k: [r.carte, r.heure, r.meteo, r.jeu, r.parcours, r.depart].join(), nom: q.m ? q.m.nom : '', jeu: q.jeu }; }
  /* « balade de nuit, Estérel », « course, Le tour du plateau (Saint-Barnabé) » : ce que l’hôte a réglé depuis le dernier départ ; vide : la même. Le podium de la 3D le dit aussi (cibleSortie) */
  function suivante() {
    var q = S && S.ouvert && S.E && S.jouee && !memeEpreuve() ? sortie() : null; if (!q) return '';
    return { balade: 'balade', course: 'course', zone: 'trial' }[q.jeu] + { matin: ' du matin', midi: '', soir: ' du soir', nuit: ' de nuit' }[moment(q.heure)] + ', ' + (q.m ? q.m.nom + ' (' + CARTES[q.carte].court + ')' : CARTES[q.carte].court);
  }
  function memeEpreuve() { return !!S.jouee && S.jouee.k === epreuve().k; }                       // l’hôte n’a rien changé depuis le dernier départ
  /* la page s’est rechargée en pleine course : l’hôte tient toujours notre ligne et notre chronomètre (inscrire, js/sim/quad-ensemble.js), on peut y retourner. Pas dans une zone : le tour est passé */
  function aReprendre() {
    return !!S.courait && sortie().jeu === 'course' && !!S.E.depart && S.parti !== S.E.sortie && memeEpreuve() && Array.isArray(S.E.classement) && S.E.classement.some(function (x) { return x.id === S.E.moi && x.etat !== 'arrive'; });
  }
  /* peut-on encore entrer dans la sortie en cours ? Une balade, tant que quelqu’un roule. Une course ou une zone, tant que le départ n’est pas donné, ou si l’on y était */
  function ouverte(f) { return aReprendre() || (f.length > 0 || S.attend) && (sortie().jeu === 'balade' || !S.E.depart && S.parti !== S.E.sortie); }

  /* ---------- la ligne de départ : l’horizon et le ciel de la sortie, et chacun sur sa machine, son casque à sa couleur ---------- */
  function reservePilotes() { // les quatre machines et leur pilote : posées une fois dans la page, reprises par <use>
    var s = '', k;
    for (k in COTES) s += '<g id="qd-p-' + k + '" transform="scale(1 -1)">' + corps(k, { pilote: true }) + '</g>';
    return '<svg class="qd-reserve qd-pilotes" width="0" height="0" aria-hidden="true" focusable="false"><defs><linearGradient id="qd-phare"><stop stop-color="#fff3c9" stop-opacity=".85"/><stop offset="1" stop-color="#fff3c9" stop-opacity="0"/></linearGradient>' + s + '</defs></svg>';
  }
  var PHARES = { sanglier: [101, 80], grillon: [90, 70], sauterelle: [88, 74], tarasque: [149, 83] };
  function pilotee(v, phare) {
    var c = v === 'tarasque' ? [-166, -243, 330, 249] : [-134, -199, 270, 204], p = PHARES[v], k = c[2] / 270;
    return '<svg class="qd-pilote" viewBox="' + c.join(' ') + '" preserveAspectRatio="xMidYMax meet" aria-hidden="true"><ellipse cy="1" rx="' + (c[2] * 0.42).toFixed(0) + '" ry="7" fill="#000" opacity=".28"/>' +
      (phare ? '<path class="qd-phare" fill="url(#qd-phare)" d="M' + p[0] + ' ' + (-p[1] - 4) + 'l' + (104 * k).toFixed(0) + ' ' + (-25 * k).toFixed(0) + 'v' + (76 * k).toFixed(0) + 'l' + (-104 * k).toFixed(0) + ' ' + (-43 * k).toFixed(0) + 'z"/>' : '') + '<use href="#qd-p-' + v + '"/></svg>';
  }
  /* un morceau de piste vu de côté. Ses deux bords se raccordent (une case sur deux est retournée) : posé sous chacun, il fait un seul sol. flanc : sur deux étages, la colline descend d’une piste à l’autre */
  function terrasse(q, flanc) {
    var k = lumiereDe(q.heure, q.meteo), L = LUMIERES[k], t = TERRES[q.carte], r = hasard(q.carte === 'esteron' ? 29 : 41), s = '', i, x, y, d, n, c;
    function teinte(c, f) { return mele(c, L[5], Math.min(0.9, L[4] * (f || 1))); }
    if (flanc) for (i = 0; i < 4; i++) {
      y = 20 + i * 44; c = mele(mele(t.loin[0], t.sol[3], 0.18), '#1d1b12', 0.05 + i * 0.1);
      s += '<path d="M0 ' + y + 'C' + (40 + r() * 20).toFixed(0) + ' ' + y + ' ' + (62 + r() * 20).toFixed(0) + ' ' + (y + 6 + r() * 24).toFixed(0) + ' ' + (100 + r() * 16).toFixed(0) + ' ' + (y + 9 + r() * 12).toFixed(0) + 'S' + (150 + r() * 10).toFixed(0) + ' ' + y + ' 200 ' + y + 'V420H0z" fill="' + teinte(c, 1 + i * 0.05) + '"/>';
      for (n = 0; n < 5; n++) { x = 10 + n * 40 + r() * 24; d = y + 26 + r() * 20; s += n % 2 ? '<path d="M' + x.toFixed(0) + ' ' + d.toFixed(0) + 'q-1 -5 -4 -8m4 8q0 -6 1 -11m-1 11q2 -5 5 -7" fill="none" stroke="' + teinte(t.plante[(n + i) % 3]) + '" stroke-width="2" stroke-linecap="round"/>' : '<ellipse cx="' + x.toFixed(0) + '" cy="' + d.toFixed(0) + '" rx="' + (3 + r() * 5).toFixed(1) + '" ry="' + (2 + r() * 2).toFixed(1) + '" fill="' + teinte(t.sol[1 + n / 2 % 2]) + '" opacity=".55"/>'; }
    }
    for (i = 0; i < (flanc ? 2 : t.sol.length); i++) {
      y = [0, 11, 28, 54, 92, 146][i]; d = 'M0 ' + y;
      for (x = 16 + r() * 18; x < 186; x += 18 + r() * 26) d += 'L' + x.toFixed(0) + ' ' + (y + (r() - 0.5) * (i ? 10 : 2.4)).toFixed(1);
      d += 'L200 ' + y;
      s += '<path d="' + d + (flanc && i ? 'V24H0z' : flanc ? 'V13H0z' : 'V420H0z') + '" fill="' + teinte(t.sol[i], 1 + i * 0.06) + '"/><path d="' + d + '" fill="none" stroke="#fff" stroke-opacity="' + (k === 'nuit' ? 0.1 : 0.42 - i * 0.06).toFixed(2) + '" stroke-width="1.4"/>';
      if (i < 2) for (n = 0; n < 4; n++) s += '<path d="M' + (14 + n * 48 + r() * 26).toFixed(0) + ' ' + (y + 1) + 'l' + (r() * 4 - 1).toFixed(1) + ' ' + (4 + r() * 4).toFixed(1) + 'l' + (r() * 5 - 3).toFixed(1) + ' ' + (3 + r() * 4).toFixed(1) + '" fill="none" stroke="' + teinte(t.fente) + '" stroke-width="1.5" stroke-linecap="round"/>';
    }
    for (n = 0; n < 5; n++) s += '<path d="M' + (4 + n * 3) + ' 1q' + ((n - 2) * 0.8).toFixed(1) + ' -6 ' + ((n - 2) * 2.6).toFixed(1) + ' -' + (12 - Math.abs(n - 2) * 2.5).toFixed(1) + '" fill="none" stroke="' + teinte(t.plante[n % 3]) + '" stroke-width="2" stroke-linecap="round"/>';
    return s;
  }
  function ligne(q, l, haut, plus) { // l : { vehicule, couleur, casque, et s’il y a lieu cls, depuis (ms déjà passées de son entrée), etiquette, phare } ; plus : une case à la suite
    var nuit = lumiereDe(q.heure, q.meteo) === 'nuit', sol = '<svg class="qd-sol" viewBox="0 0 200 420" preserveAspectRatio="none" aria-hidden="true"><use href="#qd-etage"/></svg>';
    return '<div class="qd-ligne n' + (l.length + (plus ? 1 : 0)) + '"><div class="qd-decor" style="background:' + ciel(q.heure, q.meteo) + '"><svg class="qd-lointain" viewBox="0 0 1000 1000" preserveAspectRatio="xMidYMid slice" aria-hidden="true">' + astre(q.heure, q.meteo) + lointains(q.carte, q.heure, q.meteo, 455) + '</svg></div>' +
      '<svg class="qd-reserve" width="0" height="0" aria-hidden="true" focusable="false"><defs><g id="qd-etage">' + terrasse(q, l.length + (plus ? 1 : 0) > 3) + '</g></defs></svg>' + haut + '<ul>' + l.map(function (j) {
        return '<li class="' + (j.cls || '') + '" style="--qd-casque:' + CASQUES[j.casque] + ';color:' + (nuit ? mele(j.couleur, '#0c1522', 0.4) : j.couleur) + (j.depuis ? ';--depuis:-' + j.depuis + 'ms' : '') + '">' + (j.etiquette || '') + pilotee(j.vehicule, j.phare) + sol + '</li>';
      }).join('') + (plus ? '<li class="libre">' + plus + sol + '</li>' : '') + '</ul>' + (q.meteo.pluie > 0.25 ? '<i class="qd-pluie"></i>' : q.meteo.visibilite < 5000 ? '<i class="qd-brume"></i>' : '') + '</div>';
  }

  /* ---------- l’entrée : chacun son téléphone, ou un seul pour tous ---------- */
  var VITRINE = [{ vehicule: 'sauterelle', couleur: '#a93a2a', casque: 3 }, { vehicule: 'sanglier', couleur: '#d8662c', casque: 2 }, { vehicule: 'tarasque', couleur: '#7f9468', casque: 1 }];
  function nouvelle(txt, alerte) { return txt ? '<p class="qd-mot qd-nouvelle' + (alerte ? ' alerte' : '') + '" role="status">' + esc(txt) + '</p>' : ''; }
  function vuePlusieurs() {
    var off = horsLigne() && !S, g = !S && mod._gardee('localStorage');
    return RETOUR + nouvelle(V.mot, true) + '<div class="qd-deux"><div>' +
      ligne({ carte: 'esterel', heure: 18.6, meteo: meteoDe('beau') }, VITRINE, '<i class="qd-voile"></i><div class="qd-titre"><h2>Rouler ensemble</h2><p>Chacun sur son téléphone, jusqu’à\u00a0six, sur le même terrain.</p></div>') + '</div><div>' +
      (off ? '<p class="qd-mot alerte">Pas d’Internet pour l’instant, et il en faut un peu pour rouler ensemble. À un seul téléphone, on s’en passe très bien.</p>' :
        champPrenom() + '<button type="button" class="qd-ensemble" data-a="chacun">' + ICONES.passer + '<span><b>Chacun son tour</b><small>Un seul téléphone pour tous.</small></span>' + ICONES.fleche + '</button>') + '</div></div>' +
      (S ? attente(S.reprise ? 'On retrouve votre sortie…' : 'On ouvre la sortie…') : off ? bas(go('Chacun son tour', 'chacun', '', 'De deux à six sur ce téléphone')) :
        g ? bas(go('Reprendre la sortie', 's-reprendre', '', codeDit(g.c) + (g.d ? ', avec ' + esc(propre(g.d, 14)) : '')) + '<div class="qd-duo">' + second('Créer une sortie', 's-creer') + second('Avec un code', 's-code') + '</div>') :
        bas(go('Créer une sortie', 's-creer') + second('Rejoindre avec un code', 's-code')));
  }
  function second(txt, geste) { return '<button type="button" class="btn big qd-second" data-a="' + geste + '">' + txt + '</button>'; }
  function attente(txt) { // le temps d’ouvrir la sortie, ou de la trouver
    return '<div class="qd-bas"><div class="qd-patience" role="status"><i></i><p>' + txt + '<small>' + esc(S.mot) + '</small></p></div><button type="button" class="btn big qd-annule" data-a="s-annuler">Annuler</button></div>';
  }
  function vueRejoindre() { // le lien reçu dit déjà qui invite, et où
    var c = codePropre(V.code), qui = V.de;
    return RETOUR + '<div class="qd-deux"><div>' + (qui ? '<div class="qd-carton qd-main">' + affiche({ carte: 'esterel', heure: 18.6, meteo: meteoDe('beau'), vehicule: 'sanglier', casque: CASQUES[2] }) + '<i class="qd-voile"></i><div class="qd-main-tx"><small>Une place vous attend</small><h2>' + esc(qui) + ' vous invite</h2></div></div>' :
      '<div class="qd-tete"><h2>Rejoindre</h2></div><label class="qd-plaque qd-saisie"><small>Le code de la sortie</small><input type="text" maxlength="400" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" enterkeyhint="go" data-s="code" value="' + esc(c) + '" placeholder="ABC234" aria-label="Le code de la sortie, six lettres ou chiffres"></label>' +
      '<p class="qd-note">Six lettres ou chiffres, écrits en grand chez la personne qui vous invite.</p>') + '</div><div>' + champPrenom() + '</div></div>' +
      (S ? attente('On cherche la sortie ' + codeDit(S.code) + '…') : bas(go(qui ? 'Rejoindre ' + esc(qui) : 'Rejoindre', 's-rejoindre', '', qui ? 'Sortie ' + codeDit(c) : '') + (qui ? liens(lien('Taper un autre code', 's-code')) : '')));
  }

  /* ---------- le salon ---------- */
  function enChemin(j) { return j.la && !j.dehors && j.charge > 0 && j.charge < 1; }       // son terrain se télécharge
  function etiquette(j) {
    var part = enChemin(j), bon = j.la && !j.dehors && !part && (j.podium ? j.partant : j.pret || j.hote);
    return '<span class="qd-nom' + (bon ? ' bon' : '') + (j.nom.length > 10 ? ' long' : '') + '"><b>' + esc(j.nom) + '</b><small>' + (bon && (j.podium || !j.hote) ? ICONES.coche : '') + (!j.la ? 'on l’attend…' : j.dehors ? enCours() === 'balade' ? 'en balade' : 'en piste' : j.podium ? j.partant ? 'en est\u00a0!' : lignes().some(function (x) { return x.etat === 'roule'; }) ? 'regarde' : 'au podium' : part ? 'terrain ' + Math.round(j.charge * 100) + '\u00a0%' : j.hote ? 'guide' : j.pret ? 'c’est bon' : 'se prépare') + '</small>' +
      (part ? '<i class="qd-part"><i style="transform:scaleX(' + j.charge + ')"></i></i>' : '') + '</span>';
  }
  var RELAIE = 'Gardez l’appli ouverte\u00a0: elle relie les autres.';      // l’hôte rentré le premier
  function leGenre(jeu) { return GENRES.filter(function (g) { return g[0] === jeu; })[0]; }
  function vueSalon() {
    var l = equipe(), q = sortie(), f = dehors(l), v = machineIci(), t = Date.now(), c = String(S.E.code), un, deux, dit;
    S.vu = empreinte();
    un = '<div>' + (S.hote && !f.length ? choixSortie(q) : feuille(q, l, f)) + '</div>';
    deux = '<div><h3>Votre machine</h3>' + choixMachine(v, permisIci(), 's-machine') + (q.jeu === 'zone' ? '<p class="qd-note">Le trial se roule à quatre roues motrices.</p>' : '') + '<h3>Couleur</h3>' + choixCouleur(v) + '</div>';
    dit = nouvelle(S.mot, true) || nouvelle(S.hote && f.length ? S.bonjour + (S.bonjour ? ' ' : '') + RELAIE : S.bonjour || (!f.length || ouverte(f) ? '' : S.parti === S.E.sortie ? 'Les autres finissent ' + (enCours() === 'zone' ? 'le trial.' : 'la course.') : enCours() === 'zone' ? 'Le trial est commencé. Vous serez du prochain.' : 'La course est commencée. Vous serez de la prochaine.'));
    return '<div class="qd-entree"><button type="button" class="qd-retour" data-a="s-quitter">' + ICONES.retour + 'Quitter</button><div class="qd-plaque"><p><small>Le code de la sortie</small><b class="qd-code" style="--l:' + largeurDe(c) + '" role="img" aria-label="' + esc(c.split('').join(' ')) + '">' + esc(c.slice(0, 3)) + '<i></i>' + esc(c.slice(3)) + '</b></p>' +
      (l.length < 6 ? '<button type="button" data-a="s-inviter">' + ICONES.inviter + '<span>Inviter</span></button>' : '<span class="qd-complet">Au complet</span>') + '</div></div>' + dit +
      ligne(q, l.map(function (j) {
        var d = t - (S.arrives[j.id] || 0);
        return { vehicule: j.vehicule, couleur: j.couleur, casque: j.casque, etiquette: etiquette(j), phare: j.la && !enChemin(j) && (j.pret || j.dehors || j.hote), depuis: d < 1200 ? d : 0, cls: (j.moi ? 'moi' : '') + (d < 1200 ? ' neuf' : '') + (j.la ? '' : ' loin') + (j.dehors ? ' parti' : '') };
      }), '<button type="button" class="qd-lieu" data-a="s-voir">' + (q.m ? q.m.nom : CARTES[q.carte].nom) + '<small>' + leGenre(q.jeu)[1] + ', ' + { matin: 'le matin', midi: 'à midi', soir: 'le soir', nuit: 'la nuit' }[moment(q.heure)] + ', ' + CIELS[q.ciel].nom.toLowerCase() + '</small></button>',
      l.length < 3 && !f.length ? '<button type="button" data-a="s-inviter"><span class="qd-nom"><b>' + ICONES.plus + 'Inviter</b></span>' + pilotee('sanglier') + '</button>' : '') +
      '<div class="qd-deux">' + (S.hote ? un + deux : deux + un) + '</div>' + basSalon(l, q, f);
  }
  function choixSortie(q) { // l’hôte choisit, les autres le voient changer
    var d = q.depart, w;
    function fleche(pas, vers, icone) { return '<button type="button" data-a="s-pas" data-v="' + pas + '" aria-label="Départ\u00a0: ' + d[1] + '. Plus à l’' + vers + '">' + icone + '</button>'; }
    return '<h3>La sortie</h3>' + segments('jeu', GENRES, q.jeu, 's-regle') + '<p class="qd-note">' + leGenre(q.jeu)[2] + '</p>' + (q.m ? '<h3>Parcours</h3><div class="qd-bande">' + parcoursDe(q.jeu).map(function (x) {
      return option(x === q.m, 's-regle', 'parcours', x.id, vignette(x) + '<b>' + x.nom + '</b><small>' + CARTES[x.carte].court + ' · ' + x.minutes + '\u00a0min</small>');
    }).join('') + '</div>' : '<h3>Terrain</h3>' + choixTerrain(q.carte, 's-regle') + '<h3>Départ</h3><div class="qd-ou"><div class="qd-pas">' + fleche(-1, 'ouest', ICONES.retour) + '<p><b>' + d[1] + '</b><small>' + metres(d[4]) + ' d’altitude</small></p>' + fleche(1, 'est', ICONES.fleche) + '</div>' +
      '<div class="qd-carte qd-bout" aria-hidden="true">' + morceau(q.carte, w = cadreSur(d[2], d[3], 420, 182)) + punaise(w, d[2], d[3], 'ici') + '</div></div>') +
      '<h3>Heure</h3>' + segments('heure', HEURES, HEURES.filter(function (h) { return moment(h[0]) === moment(q.heure); })[0][0], 's-regle', HEURES.map(function (h) { return ICONES[h[1].toLowerCase()]; })) +
      '<h3>Temps</h3>' + segments('meteo', Object.keys(CIELS).map(function (k) { return [k, CIELS[k].court]; }), q.ciel, 's-regle', Object.keys(CIELS).map(function (k) { return ICONES[k]; }));
  }
  function feuille(q, l, f) { // la feuille de route : ce que l’hôte a choisi, à lire d’un coup d’œil
    var i = q.m ? q.m.ici : [q.depart[2], q.depart[3]], w = cadreSur(i[0], i[1], 420, 182);
    return '<h3>La sortie</h3><div class="qd-carte qd-bout">' + morceau(q.carte, w) + punaise(w, i[0], i[1], 'ici') + '<span class="qd-lieu">' + (q.m ? q.m.nom : q.depart[1]) + '<small>' + CARTES[q.carte].nom + '</small></span></div>' +
      '<ul class="qd-apercu qd-feuille"><li>' + leGenre(q.jeu)[1] + '</li><li>' + ICONES[moment(q.heure)] + HEURES.filter(function (h) { return moment(h[0]) === moment(q.heure); })[0][1] + '</li><li>' + ICONES[q.ciel] + CIELS[q.ciel].nom + '</li></ul>' +
      '<p class="qd-note">' + (S.hote ? quiRoule(f) + ' encore. Vous pourrez changer de terrain ' + { balade: 'au retour de tout le monde.', course: 'à la fin de la course.', zone: 'à la fin du trial.' }[enCours()] : leGenre(q.jeu)[2] + ' ' + esc(guide(l)) + ' choisit le terrain et l’heure.') + '</p>';
  }
  /* ce qu’il manque à ce téléphone pour partir : le terrain et sa machine. Celles des autres pèsent peu : elles viennent avec, ou pendant l’écran de chargement */
  function manqueIci() { var c = sortie().carte, v = machineIci(); return S.tenus[c + v] ? 0 : reste(c, [v]).n; }
  /* ce qui revient sur un geste se tient à droite : le doigt qui tapote la grande touche, au milieu, ne le trouve pas */
  function rang(h, l) { return '<div class="qd-rang">' + h + l + '</div>'; }
  /* le bas du salon : une seule grande touche, celle du moment ; plus : les liens de la page, à la suite */
  function basSalon(l, q, f, plus) {
    var n = manqueIci(), t = reste(q.carte, cibleSortie().vehicules).n, p = n <= 0 ? '' : horsLigne() ? 'Hors ligne\u00a0: il manque ' + mo(t) : mo(t) + ' à télécharger' + uneFois(), x = plus || [], m = ditManque(manquent(l)), h;
    if (V.sur === 'repartir' && !f.length || V.sur === 'sans' && !m) V.sur = '';                   // la question n’a plus d’objet : ils sont rentrés, ou prêts
    if (V.sur === 'quitter') return bas(question(pourQuitter(l, f), S.hote ? 'Fermer' : 'Quitter', 's-quitter-oui', 'Rester'), true);
    if (V.sur === 'repartir') return bas(question(quiRoule(f) + ' encore. Donner un nouveau départ\u00a0?', 'Repartir', 's-partir-oui', 'Attendre'), true);
    if (V.sur === 'sans') return bas(question(m + '. Partir quand\u00a0même\u00a0?', 'Partir', 's-partir-oui', 'Attendre'), true);
    if (V.sur === 'autre') return bas(question('Quitter cette sortie pour ' + (V.de ? 'celle ' + de(esc(V.de)) : 'la sortie ' + codeDit(V.code)) + '\u00a0?', 'Y aller', 's-autre-oui', 'Rester'), true);
    if (D.occupe) h = rang('<div class="qd-arrive"><p><span>' + esc(D.txt) + '</span><b>' + (D.total < 2 ? '' : D.total - D.recu < 1e5 ? 'Presque fini' : mo(D.recu) + ' sur ' + mo(D.total)) + '</b></p><div class="qd-jauge"><i style="transform:scaleX(' + D.part.toFixed(3) + ')"></i></div></div>', lien('Annuler', 's-stop'));
    else if (ouverte(f)) {
      h = aReprendre() ? go('Reprendre la course', 's-rejoint', '', p || 'Votre temps court toujours') : go('Les rejoindre', 's-rejoint', '', p || (f.length ? quiRoule(f) + ' déjà' : esc(guide(l)) + ' a donné le départ'));
      if (S.hote) x = [lien('Nouveau départ', 's-partir')].concat(x);
    } else if (S.hote && n > 0) h = go('Télécharger le terrain', 's-pret', '', p);
    else if (S.hote) {
      h = go(f.length ? 'Nouveau départ' : S.E.sortie && memeEpreuve() ? 'On en refait une' : 'En route', 's-partir', '', S.mot ? 'On retrouve le réseau…' : f.length ? quiRoule(f) + ' encore' : l.length < 2 ? q.jeu === 'balade' ? 'Les autres vous rejoindront en chemin' : 'Personne d’autre pour l’instant' : m || 'Tout le monde est là');
    } else if (S.veut) {
      h = S.loin ? ['On attend ' + esc(guide(l)) + '…', 'Votre place est gardée'] : S.mot ? ['On retrouve le réseau…', 'Votre place est gardée'] : ['C’est bon pour vous', esc(guide(l)) + ' va donner le départ'];
      h = rang('<div class="qd-dit' + (S.mot ? ' coupe' : '') + '" role="status">' + (S.mot ? '' : ICONES.coche) + '<p><b>' + h[0] + '</b><small>' + h[1] + '</small></p></div>', S.mot ? '' : lien('Attendez-moi', 's-attendez'));
    } else h = go('C’est bon pour moi', 's-pret', '', p || esc(guide(l)) + ' donnera le départ');
    m = plus ? suivante() : '';                                 // sur la page des résultats, on ne dit pas « C’est bon pour moi » à l’aveugle
    return bas((m ? '<p class="qd-ensuite">Prochaine sortie\u00a0: <b>' + m + '</b></p>' : '') + h + (x.length ? liens(x.join('')) : ''), true);
  }
  function pourQuitter(l, f) { // la question avant de quitter : ce que cela change pour les autres
    l = l.filter(function (j) { return !j.moi; });
    if (!S.hote) return 'Quitter la sortie\u00a0? Le code reste bon pour revenir.';
    return f.length ? quiRoule(f) + ' encore. Fermer la sortie quand même\u00a0?' : !l.length ? 'Votre invitation ne marchera plus. Fermer la sortie\u00a0?' : 'Fermer la sortie\u00a0? ' + (l.length > 1 ? 'Les autres reviendront' : lesNoms(l) + ' reviendra') + ' au menu.';
  }

  /* ---------- l’arrivée : le podium, le classement, et l’on repart ---------- */
  /* un temps s’écrit ici comme en piste (duree et secondes, js/sim/quad-jeu.js) : « 1:09,1 », « 14,5 s », au dixième arrondi */
  function dixieme(t) { return Math.round(Math.round(t * 100) / 10) / 10; }                          // par le centième, comme elle
  function temps(t) { t = dixieme(t); var m = Math.floor(t / 60), s = (t - m * 60).toFixed(1); return m + ':' + (s.length < 4 ? '0' : '') + s.replace('.', ','); }
  function ecart(t) { if (t < 59.95) return t.toFixed(1).replace('.', ',') + '\u00a0s'; t = Math.round(t); return Math.floor(t / 60) + '\u00a0min\u00a0' + ('0' + t % 60).slice(-2) + '\u00a0s'; }
  function fautes(p) { p = Math.round(p / 5); return p + '\u00a0' + (p > 1 ? 'pénalités' : 'pénalité'); }      // cinq secondes chacune, dans tous les trials (js/sim/quad-missions.js)
  /* t : son temps. En course, il comprend les pénalités ; au trial on les compte à part, comme en vrai : le moins de pénalités gagne, et à égalité le plus rapide */
  function places() { // le classement de l’hôte, relu : les arrivés dans l’ordre, puis ceux qui roulent encore, puis les autres
    var zone = enCours() === 'zone', l = (Array.isArray(S.E.classement) ? S.E.classement : []).slice(0, 6).map(function (x, i) {
      var ok = x.etat === 'arrive', j = S.E.joueurs.filter(function (y) { return y.id === x.id; })[0], p = ok ? nombre(x.penalites, 0, 7200) : 0;
      return { nom: propre(x.nom, 14) || 'Pilote', casque: j ? casqueDe(j) : possede(S.casques, x.id) ? S.casques[x.id] : i, t: ok ? Math.max(0.1, dixieme(nombre(x.temps, 0.1, 7200) - (zone ? p : 0))) : 0, p: p, roule: x.etat === 'roule', quitte: x.etat === 'abandon', moi: x.id === S.E.moi, i: i, place: 0 };
    });
    l.sort(function (a, b) { return (a.t ? 0 : a.roule ? 1 : 2) - (b.t ? 0 : b.roule ? 1 : 2) || (zone ? a.p - b.p : 0) || a.t - b.t || a.i - b.i; });
    l.forEach(function (x, i) { x.place = i && x.t && l[i - 1].t === x.t && (!zone || l[i - 1].p === x.p) ? l[i - 1].place : i + 1; });
    return l;
  }
  function vueArrivee() {
    var l = equipe(), q = sortie(), k = S.jouee || epreuve(), zone = k.jeu === 'zone', f = dehors(l), c = places(), a = c.filter(function (x) { return x.t; }), garde = S.hote && f.length > 0, encore = c.some(function (x) { return x.roule; });      // k : l’épreuve courue, même si l’hôte règle déjà la suivante ; garde : on compte sur son téléphone, et la phrase passe avant les marches
    S.vu = empreinte();
    return '<div class="qd-podium"><p class="qd-surtitre">' + (esc(k.nom) || 'La sortie') + (S.E.sortie > 1 ? ' · sortie ' + S.E.sortie : '') + '</p><h2>' + (!a.length ? encore ? (zone ? 'Le trial continue' : 'La course continue') : 'Personne au bout\u00a0: le terrain gagne' : a.length > 1 && a[1].place === 1 ? 'Égalité parfaite en tête' : esc(a[0].nom) + (encore ? ' est en tête' : (zone ? ' gagne le trial' : ' gagne la course'))) + '</h2>' + (nouvelle(S.mot, true) || nouvelle(garde ? RELAIE : '')) +
      (a.length > 1 && !garde ? '<div class="qd-marches" aria-hidden="true">' + [a[1], a[0], a[2]].map(function (x) { return x ? '<div class="m' + x.place + '">' + casque(x.casque) + '<b' + (x.nom.length > 10 ? ' class="long"' : '') + '>' + esc(x.nom) + '</b><small>' + (zone ? fautes(x.p) + '<br>' : '') + temps(x.t) + '</small><i>' + x.place + '</i></div>' : '<div class="vide"></div>'; }).join('') + '</div>' : '') +
      '<ol class="qd-tableau' + (c.length > 3 ? ' serre' : '') + '">' + c.map(function (x) {
        return '<li class="' + (x.t && x.place === 1 ? 'un' : x.roule ? 'attend' : '') + '"><i>' + (x.t ? x.place : x.roule ? '' : '–') + '</i>' + casque(x.casque) + '<b>' + esc(x.nom) + '</b><span>' + (x.t ? zone ? fautes(x.p) + '<small>en ' + temps(x.t) + '</small>' : temps(x.t) + (x.p || x.t > a[0].t ? '<small>' + (x.t > a[0].t ? '+\u00a0' + ecart(x.t - a[0].t) : '') + (x.p ? (x.t > a[0].t ? ', dont ' : 'dont ') + Math.round(x.p) + '\u00a0s de pénalité' : '') + '</small>' : '') : x.roule ? 'en piste' : x.quitte ? 'a abandonné' : 'pas au bout') + '</span></li>';
      }).join('') + '</ol></div>' + basSalon(l, q, f, [lien(S.hote ? 'Changer la sortie' : 'Voir la sortie', 's-salon'), lien('Quitter', 's-quitter')]);
  }

  /* ---------- la vie du salon ---------- */
  function salon(o) { // ouvre une sortie (role 'h') ou en rejoint une (role 'g', code) ; garde : la place retenue avant un rechargement de la page
    var s, n = prenom(), e;
    if (S || pris()) return;
    V.erreur = !n ? 'Votre prénom d’abord\u00a0: c’est lui que les autres verront.' : horsLigne() ? 'Pas d’Internet pour l’instant, et il en faut un peu pour rouler ensemble.' : '';
    if (V.erreur) {
      son('error'); montre(true);
      if (!n && (e = V.racine.querySelector('[data-s="nom"]'))) e.focus();
      return;
    }
    gardePrenom(n);
    V.mot = ''; V.livree = /^#[0-9a-f]{6}$/i.test(o.livree) ? o.livree : '';                      // la couleur prêtée avant un rechargement : « c’est lequel, le mien ? »
    s = S = { E: null, off: null, hote: o.role === 'h', ouvert: false, reprise: !!o.garde, code: o.code || '', de: o.de || '', choix: V.prog.libre.vehicule, dite: '', veut: false, accord: null, parti: -1, attend: false, roulent: 0, terrain: '', tenus: {},
      mot: '', loin: false, bonjour: '', fin: '', casques: {}, arrives: {}, noms: {}, vu: '', doigt: false, tard: false, encore: '', silence: 0, vif: false, sommeil: 0, ecrit: 0, bat: 0, jouee: o.jouee || null, suivi: null, accepte: false, invite: !!o.garde, courait: !!o.courait, partants: {} };
    montre(true);
    GG.sim.charge.scripts(['quad-ensemble']).then(function (absents) {
      if (S !== s) return;                                     // annulé entre-temps
      if (absents.length || !GG.sim.quadEnsemble) throw erreurDe('script', absents);
      s.dite = [n, s.choix, teinteDe(s.choix)].join();
      s.E = GG.sim.quadEnsemble.creer({ role: o.role, code: o.code || '', nom: n, vehicule: s.choix, couleur: teinteDe(s.choix), souvenir: o.garde || (DEJA && o.role === 'g' && DEJA.c === o.code ? DEJA.s : null) });
      s.off = s.E.sur(recoit);
      ecoute(true); vif(); s.bat = setInterval(gardeVite, 3e4);
      if (s.hote && !o.garde) s.E.regler({ jeu: 'balade', carte: V.prog.libre.carte, depart: V.prog.libre.depart, parcours: '', heure: V.prog.libre.heure, meteo: V.prog.libre.ciel });
      if (s.E.etat === 'fini') finit(s.E.mot);
    }).catch(function (x) {
      if (S !== s) return;
      if (!x || !x.code) console.error(x);
      fermeSalon();
      V.erreur = messageDe(x, true); montre(true); son('error');
    });
  }
  function enClair(t) { // js/online.js parle à tous les jeux d’une « partie » et de son « hôte ». Ici, c’est une sortie, et l’on sait souvent le prénom de qui l’a ouverte
    var n = S && S.E ? guide(equipe()) : 'Votre guide';
    t = propre(t, 200);
    if (/^Reconnexion/.test(t)) return S && S.ouvert ? 'Le réseau s’est coupé\u00a0: on se reconnecte…' : S && S.reprise ? 'Elle ne répond pas encore\u00a0: on insiste…' : 'Le réseau se fait attendre\u00a0: on insiste…';
    if (/^Connexion au serveur perdue/.test(t)) return 'Le réseau n’est pas revenu. Si la sortie dure encore, vous pouvez la reprendre.';
    if (/^Impossible/.test(t) && S && S.reprise) return 'La sortie ne répond plus. Elle est peut-être fermée.';
    if (/serveur/.test(t)) return 'Le réseau ne répond pas. Vérifiez votre connexion Internet, puis réessayez.';
    if (/^Aucune partie sur ce code/.test(t)) return 'Aucune sortie sur ce code. Vérifiez-le auprès ' + (S && S.de ? de(S.de) : 'de la personne qui vous invite') + '\u00a0: il ne sert plus une fois la sortie fermée.';
    return t.replace(/\bpartie\b/g, 'sortie').replace(/L’hôte|Votre guide/g, n).replace(/l’hôte/g, n === 'Votre guide' ? 'votre guide' : n);
  }
  function recoit(genre, id, d) { // un signe du réseau
    var s = S, t = typeof d === 'string' ? enClair(d) : '', n;
    if (!s || !s.E) return;
    if (genre === 'fin') { finit(t); return; }
    if (genre === 'etat') { s.mot = t; s.loin = /^L’hôte a perdu/.test(d); if (s.ouvert) redessine(); else montre(true); return; }
    if (!s.ouvert) { if (s.E.etat !== 'salon' && s.E.etat !== 'sortie') return; entre(); }
    if (genre === 'entre' && id !== s.E.moi) { s.arrives[id] = Date.now(); s.bonjour = ''; vif(); if (visible()) { son('notify'); vibre('light'); } }
    else if (genre === 'sort' && s.noms[id]) { vif(); if (visible()) { son('close'); info(s.noms[id] + ' a quitté la sortie.'); } }
    else if (genre === 'partez') { vif(); s.jouee = epreuve(); s.partants = {}; part(); }
    else if (genre === 'geste' && d && d.encore) s.partants[id] = 1;                             // « J’en suis ! », au podium
    else if (genre === 'klaxon' && id === 'h' && !s.hote && !s.veut && !D.occupe && visible() && !dehors(equipe()).length) { son('bell'); vibre('heavy'); info(guide(equipe()) + ' vous attend pour partir.'); }      // l’hôte a voulu partir, et nous n’étions pas prêts
    if (S !== s) return;
    n = dehors(equipe()).length;
    if (s.roulent && !n) { s.attend = false; vif(); }          // tout le monde est rentré : il n’y a plus personne à rejoindre
    s.roulent = n;
    if (s.hote && n && !s.vif) tiens(true);                    // les autres passent par ce téléphone : son écran ne s’éteint pas tant qu’ils roulent
    s.E.joueurs.forEach(function (j) { s.noms[j.id] = propre(j.nom, 14); });
    garde(/^(entre|sort|reglages|partez|pret|feu|tour|classement|porte|arrivee)$/.test(genre));      // le départ et les temps aussi : l’hôte qui se recharge en pleine course ne doit pas donner un second départ
    if (D.lance) return;
    nuance();
    if (genre === 'reglages') { vif(); suit(); }
    if (s.vu !== empreinte()) redessine();
  }
  function entre() { // la porte s’ouvre
    S.ouvert = true; S.mot = ''; V.mot = '';
    if (visible()) { son('open'); vibre('success'); }
    aller('salon');
    garde(true);
    peser().catch(function () {});                             // majPoids dira ce qui manque à ce téléphone
  }
  /* six machines du même orange ne se distinguent pas : qui n’a jamais choisi sa couleur roule, le temps de la sortie, dans une couleur encore libre. Celui qui porte le plus petit casque garde la sienne */
  function nuance() {
    var v = machineIci(), l = equipe(), m = l.filter(function (j) { return j.moi; })[0], c = teinteDe(v), i, k;
    if (S.hote || !m || V.prog.couleurs[v] !== MACHINES[v].couleur || !l.some(function (j) { return j.casque < m.casque && j.couleur === c; })) return;
    for (i = 0; i < 6; i++) { k = mod.COULEURS[(m.casque + i) % 6][0]; if (!l.some(function (j) { return !j.moi && j.couleur === k; })) { V.livree = k; annonce(); return; } }
  }
  function empreinte() { // tout ce que le réseau peut changer sur la page
    var E = S.E;
    return JSON.stringify([V.vue, E.code, E.sortie, !!E.depart, S.attend, E.reglages, E.classement, equipe()]);
  }
  function redessine() { // le salon bouge tout seul, mais jamais sous un doigt posé : il manquerait sa touche
    if (!S || !S.ouvert || D.lance || V.vue !== 'salon' && V.vue !== 'arrivee' || !ici()) return;
    if (S.doigt) { S.tard = true; return; }
    var t = V.quand, y = root.pageYOffset, h = hauteur(), k;
    montre(true);
    V.quand = t;                                               // ce n’est pas le joueur qui a changé de page : sa touche répond tout de suite
    k = hauteur();
    if (y > 0 && h && k && k !== h) root.scrollTo(0, y + k - h);         // le tableau du haut a changé d’étage : ce que l’on touche, plus bas, reste sous le doigt
  }
  function hauteur() { var e = V.racine.querySelector('.o-salon .qd-deux'); return e ? Math.round(e.getBoundingClientRect().top + root.pageYOffset) : 0; }
  /* rend l’élément a pareil au b en ne touchant qu’à ce qui change : les machines ne clignotent pas, les animations continuent, le clavier reste ouvert */
  function greffe(a, b) {
    var i, l = b.attributes, x, y;
    for (i = 0; i < l.length; i++) if (a.getAttribute(l[i].name) !== l[i].value) a.setAttribute(l[i].name, l[i].value);
    for (l = a.attributes, i = l.length - 1; i >= 0; i--) if (!b.hasAttribute(l[i].name)) a.removeAttribute(l[i].name);
    while (a.childNodes.length > b.childNodes.length) a.removeChild(a.lastChild);
    for (i = 0; i < b.childNodes.length; i++) {
      x = a.childNodes[i]; y = b.childNodes[i];
      if (!x) a.appendChild(y.cloneNode(true));
      else if (x.isEqualNode(y)) continue;
      else if (x.nodeName !== y.nodeName || x.nodeType !== 1) a.replaceChild(y.cloneNode(true), x);
      else greffe(x, y);
    }
  }
  /* les réglages ont changé, ou l’on vient de peser : sa machine, son terrain et son « C’est bon » suivent */
  function suit() {
    var s = S, q = sortie(), avant = s.suivi, n;
    s.suivi = [q.jeu, q.carte];
    annonce();
    if (D.occupe && s.terrain && s.terrain !== q.carte) { abandonne(); clearTimeout(s.silence); s.terrain = ''; s.E.pret(false, 0); }      // le terrain a changé pendant qu’on prenait l’autre
    n = manqueIci();
    if (!s.hote && avant && visible() && (avant[0] !== q.jeu || avant[1] !== q.carte)) nouveauChoix(avant[0] !== q.jeu, avant[1] !== q.carte, q, n);
    if (D.occupe || n < 0) return;
    if (s.hote) s.E.pret(!n, n ? 0 : 1);
    else if (n && s.veut && s.accepte) apporteIci();           // il avait dit oui au téléchargement : on enchaîne sur le bon terrain, et son « C’est bon » tient toujours
    else { if (n) s.veut = false; s.E.pret(s.veut, n ? 0 : 1); }
  }
  function nouveauChoix(jeu, carte, q, n) { // « Marc a choisi une course dans l’Estérel : 16 Mo à télécharger »
    info(guide(equipe()) + ' a choisi ' + (jeu ? { balade: 'une balade', course: 'une course', zone: 'un trial' }[q.jeu] + (carte ? q.carte === 'barnabe' ? ' à ' : ' dans ' : '') : '') + (carte ? leTerrain(q.carte) : '') +
      (n > 0 ? '\u00a0: ' + mo(reste(q.carte, cibleSortie().vehicules).n) + ' à télécharger.' : '.'));
    son('notify'); vibre('medium');
  }
  function annonce() { // dire aux autres sa machine, telle que le parcours l’admet
    var v = machineIci(), c = teinteDe(v), k = [prenom(), v, c].join();
    if (S.dite === k) return;
    S.dite = k;
    S.E.presenter({ nom: prenom(), vehicule: v, couleur: c });
  }

  /* ---------- le terrain, sans quitter le salon ---------- */
  function apporteIci() {
    var s = S, c = cibleSortie(), n, a, dit = 0, vu = 0;
    if (pris()) return;
    n = ++D.fois; a = D.stop = typeof AbortController !== 'undefined' ? new AbortController() : null;
    D.occupe = true; D.pret = false; D.part = D.recu = D.deja = 0; D.total = 1; D.txt = 'C’est parti…'; V.erreur = '';
    s.terrain = c.carte; s.encore = ''; s.accepte = true;
    montre(true); arreteTout(); tiens(true);
    s.E.pret(false, 0.01);
    function guette() { // plus rien n’arrive depuis six secondes, et il en manque : on le dit
      clearTimeout(s.silence);
      s.silence = setTimeout(function () { if (n === D.fois && S === s && D.occupe && D.recu < D.total) { D.txt = 'Le réseau se fait attendre\u00a0: on insiste…'; redessine(); } }, 6000);
    }
    function avance(recu, txt) {
      var t = Date.now();
      if (n !== D.fois || S !== s) return;
      if (recu > D.recu) guette();
      D.recu = Math.min(D.total, recu); D.part = D.recu / D.total; if (txt) D.txt = txt;
      if (t - dit > 900) { dit = t; s.E.pret(false, Math.max(0.01, Math.min(0.99, D.part))); }   // les autres le voient avancer, sans noyer le réseau
      if (t - vu > 180) { vu = t; redessine(); }
    }
    peser(c.carte, c.vehicules).then(function (w) {
      if (w.manquants > 0 && horsLigne()) throw erreurDe('hors-ligne');
      if (n !== D.fois) return null;
      D.total = Math.max(1, w.manquants);
      guette();
      return apporte(c, w, a && a.signal, avance);
    }).then(function () { return peser().catch(function () {}); }).then(function () {
      if (n !== D.fois || S !== s) return;
      clearTimeout(s.silence);
      D.occupe = false; s.terrain = ''; s.tenus[c.carte + c.vehicule] = 1; tiens(false);
      if (manqueIci() > 0) { apporteIci(); return; }           // la machine a changé pendant ce temps
      s.E.pret(s.hote || s.veut, 1);
      if (visible()) { son('success'); vibre('success'); }
      if (s.attend && s.veut && visible() && !document.hidden) rejoint(); else redessine();
    }, function (e) {
      if (n !== D.fois || S !== s) return;
      if (!e || !e.code) console.error(e);
      clearTimeout(s.silence);
      s.accepte = false;
      s.encore = e && /^(reseau|hors-ligne)$/.test(e.code) ? s.veut ? 'veut' : 'oui' : '';       // le réseau reviendra : le terrain repartira tout seul (reseau)
      D.occupe = false; s.terrain = ''; s.veut = false; tiens(false);
      s.E.pret(false, 0);
      V.cible = c; V.erreur = messageDe(e);
      if (visible()) son('error');
      peser().catch(function () {}).then(redessine);
    });
  }

  /* ---------- le départ, et le retour ---------- */
  function cibleSortie() {
    var q = sortie(), v = machineIci(), m = q.m, d = q.depart, l = equipe();
    return cible('ensemble', q.carte, v, q.heure, q.meteo, { nom: m ? m.nom : 'Balade ensemble', lieu: m ? CARTES[q.carte].nom : d[1], ici: m ? m.ici : [d[2], d[3]], depart: m ? '' : d[0], parcours: m ? m.id : '', ensemble: S.E,
      hors: !!m && (q.heure !== m.heure || q.ciel !== m.ciel), avec: lesNoms(l.filter(function (j) { return !j.moi; })), sortie: S.E.sortie, epreuve: q.jeu, prochaine: suivante, vehicules: l.reduce(function (o, j) { if (o.indexOf(j.vehicule) === -1) o.push(j.vehicule); return o; }, [v]) });
  }
  function neuve() { return !!(GG.versionNeuve && GG.recharger && !GG.sim.quadJeu && GG.recharger('quad')); }      // une version neuve attend : la page se recharge avant la question du capteur, pas après, et l’on retrouve sa place
  function capteurIci() { S.accord = penche() ? demandeCapteur() : null; }
  /* « C’est bon pour moi ». Le départ viendra d’un autre téléphone, sans geste ici : c’est donc maintenant que l’iPhone peut demander l’accès à son capteur */
  function dispose() {
    var s = S;
    if (pris() || neuve()) return;
    if (!s.hote) { capteurIci(); s.veut = true; }
    s.bonjour = '';
    vif();
    if (manqueIci() !== 0) { son('tap'); apporteIci(); return; }
    s.E.pret(true, 1);
    son('success'); vibre('success');
    montre(true);
  }
  function donneDepart(geste) { // l’hôte
    var s = S;
    if (pris() || geste && neuve()) return;
    if (geste) capteurIci();
    V.sur = '';
    vif(); fige(true);
    s.E.partir();
    if (S === s && s.parti !== s.E.sortie) part();
  }
  function sansPersonne() { // une course part pour tout le monde à la fois : on ne laisse personne sans le savoir, et son téléphone le lui dit. Vrai : la question est posée
    if (sortie().jeu === 'balade' || !ditManque(manquent(equipe()))) return false;
    S.E.dire('klaxon'); demandeSur('sans'); return true;
  }
  function part() { // le départ est donné : ce téléphone suit s’il est prêt ; sinon la touche « Les rejoindre » l’attend
    var s = S;
    if (D.lance || s.parti === s.E.sortie) return;
    s.bonjour = '';
    if ((s.hote || s.veut) && !D.occupe && manqueIci() <= 0 && visible() && !document.hidden) { rejoint(); return; }
    s.attend = true;
    if (V.vue === 'arrivee') V.vue = 'salon';
    son('bell'); vibre('medium');
    redessine();
  }
  function rejoint() {
    var s = S;
    s.parti = s.E.sortie; s.attend = false; s.veut = false; s.bonjour = '';
    s.E.pret(true, 1);                                         // la grille m’attend, même si j’ai répondu après le départ
    D.accord = s.accord;
    V.sur = ''; V.erreur = ''; V.cible = cibleSortie();
    son('whoosh'); vibre('medium');
    fige(true);
    lance(V.cible);
    garde(true);
  }
  /* la 3D s’est refermée, ou n’a pas pu s’ouvrir : les autres ne nous attendent plus en piste. Rend faux si la sortie s’est terminée pendant ce temps */
  function revientAuSalon(c) {
    var s = S;
    if (!s || s.E !== c.ensemble || s.fin) {
      if (s && s.E === c.ensemble) { fermeSalon(s.reste); V.mot = s.fin; }
      if (!S) V.vue = 'plusieurs';
      return false;
    }
    s.E.revenir(); s.E.terrain(null);                          // le sol de la sortie, des dizaines de Mo, ne reste pas dans la poche du salon
    if (s.hote) s.E.pret(true, 1);
    s.attend = s.E.sortie > s.parti;                           // un nouveau départ a été donné pendant que l’on roulait
    vif(); garde(true);
    return true;
  }
  function rentre(c, res, o) { // la fin d’une partie à plusieurs
    var la = revientAuSalon(c), s = S;
    V.sauteBilan = true;
    if (la) {
      V.vue = c.parcours && s.E.classement && s.E.classement.length ? 'arrivee' : 'salon';
      s.bonjour = !c.parcours && res.distance > 50 ? 'Belle balade\u00a0: ' + distance(nombre(res.distance, 0, 2e5)) + ' parcourus.' : '';
    }
    else if (c.parcours && res.reussi && res.temps > 0) V.mot = (V.mot + (c.epreuve === 'zone' ? monTemps(res.temps - nombre(res.penalites, 0, 7200), nombre(res.penalites, 0, 7200)) : monTemps(res.temps))).trim();
    V.erreur = la && res.cause ? propre(res.cause, 160) : '';
    V.ctx.act(res.note ? { type: 'vu' } : o);
    root.scrollTo(0, 0);
    if (!la || res.suite !== 'encore') return;
    if (s.hote) { if (!sansPersonne()) donneDepart(false); }
    else if (s.attend && ouverte(dehors(equipe())) && manqueIci() <= 0) rejoint();                // le terrain manque ? La touche « Les rejoindre » le dit, avec son poids : rien ne se télécharge sans un geste
  }
  function monTemps(t, p) { return ' Votre temps\u00a0: ' + temps(nombre(t, 0.1, 7200)) + (typeof p === 'number' ? ', ' + fautes(p) : '') + '.'; }
  var DEJA = null;                                             // j’ai déjà frappé à cette porte, le guide n’a pas répondu : je reviens avec la même clé, il ne me comptera qu’une fois
  function finit(txt) { // la sortie est fermée : le guide est parti, le code est inconnu, le réseau ne revient pas
    var s = S, moi, q = s.E && s.E.panne ? s.E.panne() : '';
    txt = enClair(txt) || 'La sortie est terminée.';
    s.reste = /a fermé la sortie|^Aucune sortie/.test(txt) ? 'rien' : 'tout';                      // fermée pour de bon, ou seulement perdue de vue ?
    if (!s.hote && s.ouvert && s.reste === 'tout' && (q === 'hote' || q === 'veille')) txt = guide(equipe()) + ' n’a pas retrouvé le réseau. Sa sortie est gardée\u00a0: reprenez-la dès son retour.';      // js/online.js dit la même chose, « a quitté la partie », d’un hôte qui s’en va et d’un hôte que l’on n’entend plus
    if (D.lance) { s.fin = txt; return; }                      // on finit sa balade ; la phrase attend au retour
    if (V.vue === 'arrivee' && (moi = places().filter(function (x) { return x.moi && x.t; })[0])) txt += monTemps(moi.t, enCours() === 'zone' ? moi.p : null);      // le podium s’en va : on garde au moins son temps
    fermeSalon(s.reste);
    if (visible()) son(s.ouvert ? 'close' : 'error');
    if (s.ouvert || s.reprise) { V.mot = txt; aller('plusieurs'); } else { V.erreur = txt; montre(true); }
  }
  function fermeSalon(reste) { // plus rien ne tourne : ni lien, ni écoute, ni minuterie, ni écran tenu allumé. reste : ce que le téléphone garde de sa place (range)
    var s = S;
    V.mot = '';
    if (!s) return;
    if (s.terrain) abandonne();
    range(reste);
    DEJA = !s.hote && s.E && !s.ouvert ? { c: s.code, s: s.E.souvenir() } : null;
    S = null; V.livree = '';
    if (V.vue === 'salon' || V.vue === 'arrivee') V.vue = 'plusieurs';
    if (V.cible && V.cible.ensemble) V.cible = null;           // rien ne retient la sortie finie, ni son terrain
    clearTimeout(s.sommeil); clearTimeout(s.silence); clearInterval(s.bat);
    ecoute(false); tiens(false);
    if (s.off) s.off();
    if (s.E) try { s.E.quitter(); } catch (e) { console.error(e); }
  }
  /* la sortie que l’on quitte. 'tout' : c’est le réseau qui l’a perdue, la place attend dix minutes. 'rien' : elle est fermée. Sinon on s’en va soi-même : l’hôte la ferme, un invité garde le code pour revenir */
  function range(reste) {
    var s = S, g;
    try {
      root.sessionStorage.removeItem(PLACE);
      g = mod._gardee('localStorage');
      if (!s.ouvert) { if (reste === 'rien' && g && codePropre(g.c) === codePropre(s.code)) root.localStorage.removeItem(PLACE); return; }
      if (reste === 'tout') garde(true, 'localStorage');
      else if (reste === 'rien' || s.hote) root.localStorage.removeItem(PLACE);
      else root.localStorage.setItem(PLACE, JSON.stringify({ t: Date.now(), r: 'g', c: s.E.code, d: guide(equipe()) }));
    } catch (e) {}
  }

  /* ---------- le téléphone autour du salon ---------- */
  var eveil = null;
  function tiens(oui) { // l’écran allumé : tant que le salon vit, ou qu’un terrain arrive
    if (!oui) veille(false);                                   // si le menu l’a tenu de son côté pendant un téléchargement
    if (eveil && eveil.released) eveil = null;                 // l’appli est passée derrière un moment : le téléphone l’a repris
    try {
      if (oui && !eveil && navigator.wakeLock) navigator.wakeLock.request('screen').then(function (w) { if (utile() && !eveil) eveil = w; else w.release(); }, function () {});
      else if (!oui && eveil && !utile()) { eveil.release(); eveil = null; }
    } catch (e) {}
  }
  function utile() { return !!S && (S.vif || D.occupe || S.hote && S.roulent > 0); }
  function vif() { // l’écran reste allumé tant que le salon vit, et dix minutes de plus
    var s = S;
    clearTimeout(s.sommeil);
    s.vif = true; tiens(true);
    s.sommeil = setTimeout(function () { s.vif = false; tiens(false); }, ECRAN);
  }
  function appuie() { S.doigt = true; vif(); }
  function leve() { var s = S; setTimeout(function () { s.doigt = false; if (s.tard && S === s) { s.tard = false; redessine(); } }, 60); }   // le toucher d’abord, la page ensuite
  function revoit() { if (document.hidden) garde(true); else if (utile()) tiens(true); }          // derrière une autre appli, le téléphone peut fermer celle-ci sans prévenir
  function garde(vite, ou) { // de quoi reprendre sa place : si la page se recharge, ou si le téléphone ferme l’appli
    var s = S, t = Date.now();
    if (!s || !s.ouvert || vite !== true && t - s.ecrit < 3e4) return;
    s.ecrit = t;
    t = JSON.stringify({ t: t, r: s.hote ? 'h' : 'g', c: s.E.code, d: s.hote ? '' : s.de || guide(equipe()), s: s.E.souvenir(), q: s.jouee, l: D.lance ? 1 : 0, v: V.livree });
    (ou === 'localStorage' ? [ou] : ['sessionStorage', 'localStorage']).forEach(function (k) { try { root[k].setItem(PLACE, t); } catch (e) { /* mémoire refusée : il restera le code */ } });
  }
  function gardeVite() { garde(true); }
  function lisGarde(code) { // la place d’avant un rechargement, si elle est fraîche ; code : celui que l’on tape ou que l’on reçoit. C’est peut-être le nôtre, celui d’une sortie que le téléphone a fermée : on y retrouve son rôle
    var g = mod._gardee('sessionStorage');
    if (code && !(g && codePropre(g.c) === code)) g = mod._gardee('localStorage');
    return g && (!code || g.s && codePropre(g.c) === code) ? g : null;
  }
  function reprend(g) { salon({ role: g.r, code: codePropre(g.c), de: propre(g.d, 14), garde: objet(g.s), jouee: g.q && typeof g.q.k === 'string' ? { k: g.q.k, nom: propre(g.q.nom, 40), jeu: g.q.jeu } : null, courait: g.l, livree: g.v }); }
  function ecoute(oui) {
    var f = oui ? 'addEventListener' : 'removeEventListener';
    document[f]('pointerdown', appuie, true); document[f]('pointerup', leve, true); document[f]('pointercancel', leve, true);
    document[f]('visibilitychange', revoit); root[f]('pagehide', gardeVite);
  }
  /* ---------- ce que le menu nous demande ---------- */
  function accueille(vue) { // la porte s’ouvre : sur la page demandée, ou sur mieux, la sortie où l’on est, ou celle que la page a perdue en se rechargeant
    var code = vue === 'rejoindre' ? codePropre(V.code) : '', g = lisGarde(code);
    GG.sim.charge.scripts(['quad-ensemble']);                  // d’avance : le réseau sera prêt au premier geste
    if (S && S.ouvert) {
      if (code && code !== codePropre(S.E.code)) { if (V.vue !== 'salon') aller('salon'); demandeSur('autre'); }
      else if (!possede(PAGES, V.vue)) aller('salon');
      else if (V.sur) { V.sur = ''; montre(true); }            // le lien de la sortie où l’on est : on y reste, sans question (le navigateur l’a parfois fait passer pour un « retour »)
      return;
    }
    if (S && !code) return;                                    // on y entre déjà
    if (!V.nom) V.nom = null;                                  // un prénom écrit ailleurs dans l’appli entre-temps
    fermeSalon();
    if (D.occupe) abandonne();
    aller(g || vue !== 'rejoindre' ? 'plusieurs' : vue);
    if (g) reprend(g);
  }
  function page(vue) { // une de nos quatre pages, en texte
    if (/^(salon|arrivee)$/.test(vue) && !(S && S.ouvert)) vue = V.vue = 'plusieurs';
    return PAGES[vue]();
  }
  function pose(r, h, garde) { // la page est-elle déjà là ? Seul ce qui change bouge. Rend faux quand c’est au menu de la poser
    var b;
    if (!possede(PAGES, V.vue)) return false;
    if (!r.querySelector('.qd-pilotes')) {
      r.insertAdjacentHTML('afterbegin', reservePilotes());
      r.addEventListener('input', saisit); r.addEventListener('change', saisit); r.addEventListener('keydown', touche);
    }
    if (!garde || r.className !== 'qd o-' + V.vue) return false;
    b = document.createElement('div'); b.className = 'qd-vue'; b.setAttribute('tabindex', '-1'); b.innerHTML = h;
    greffe(r.lastChild, b);
    return true;
  }
  function recule() { // « Retour », ou le geste du téléphone : vrai si c’est réglé ici
    if (V.vue === 'salon') { GESTES['s-quitter'](); return true; }
    if (V.vue === 'arrivee') { aller('salon'); return true; }
    if (V.vue === 'rejoindre') { fermeSalon(); aller('plusieurs'); return true; }
    if (V.vue === 'plusieurs') fermeSalon();
    return false;
  }
  function pese() { // le menu a fini de peser : vrai si c’est au salon de le dire
    if (!S || !S.ouvert) return false;
    suit(); redessine();
    return true;
  }
  function saisit(ev) { // un de nos champs change
    var e = ev.target, quoi = e.getAttribute('data-s');
    if (quoi === 'nom') { V.nom = propre(e.value, 14); if (ev.type === 'change') gardePrenom(V.nom); }
    else if (quoi === 'code') { V.code = codePropre(e.value); if (e.value.length > 6) e.value = V.code; }        // une invitation collée entière : on n’en garde que le code
  }
  function touche(ev) { // Entrée, dans le code : on y va
    if (ev.key === 'Enter' && ev.target.getAttribute('data-s') === 'code') GESTES['s-rejoindre']();
  }
  function reseau() { // Internet s’en va, ou revient
    var s = S;
    if (!visible()) return;
    if (s && s.ouvert && s.encore && !horsLigne() && !pris()) { s.veut = s.encore === 'veut' && !s.hote; apporteIci(); return; }
    if (V.vue !== 'plusieurs') return;
    if (!s && !horsLigne() && lisGarde()) accueille(V.vue); else montre(true);
  }
  function faux(E, plus) { // essais : un salon sans réseau ; E, un faux quadEnsemble ; null : on le retire
    S = E ? { E: E, hote: E.role === 'h', ouvert: true, code: E.code, de: '', choix: 'sanglier', dite: '', veut: false, parti: -1, attend: false, tenus: {}, mot: '', bonjour: '', casques: {}, arrives: {}, noms: {}, roulent: 0, partants: {} } : null;
    if (S && E.sortie) S.jouee = epreuve();
    for (var k in plus) S[k] = plus[k];
    return S;
  }

  /* ---------- les gestes du salon ---------- */
  function decide(r) { son('select'); S.E.regler(r); suit(); montre(true); }
  function quitteSalon() { son('back'); fermeSalon(); aller('plusieurs'); }
  var SEUL = GESTES.chacun, DU_SALON = {
    couleur: function (v, c) { son('select'); V.livree = ''; V.prog.couleurs[c] = v; enregistre(); if (S && S.ouvert) annonce(); montre(true); },       // les autres la voient changer
    chacun: function () { fermeSalon(); SEUL(); },
    's-creer': function () { son('tap'); salon({ role: 'h' }); },
    's-code': function () { var e; son('open'); V.de = ''; V.code = ''; V.mot = ''; aller('rejoindre'); if ((e = V.racine.querySelector('[data-s="code"]'))) e.focus(); },
    's-reprendre': function () { son('tap'); mod.rappelle(true); accueille('plusieurs'); },
    's-rejoindre': function () {
      var c = codePropre(V.code), g = lisGarde(c);
      if (c.length < 6) { V.erreur = 'Il faut les six lettres ou chiffres du code.'; son('error'); montre(true); return; }
      son('tap');
      if (g) reprend(g); else salon({ role: 'g', code: c, de: V.de });
    },
    's-annuler': function () { son('back'); fermeSalon(); montre(true); },
    's-inviter': function () { son('tap'); inviter(); },
    's-voir': function () { var e = V.racine.querySelector('.qd-deux'); son('tap'); if (e) enHaut(root.pageYOffset + e.getBoundingClientRect().top - 78); },      // du tableau aux réglages, juste en dessous
    's-regle': function (v, c) { // un parcours vient avec son terrain, son heure et son temps
      var q = sortie(), r = { jeu: q.jeu, carte: q.carte, depart: q.depart ? q.depart[0] : '', parcours: q.m ? q.m.id : '', heure: q.heure, meteo: q.ciel }, m = null, l;
      if (c === 'jeu') {
        if (v === q.jeu) return;
        l = parcoursDe(v); m = v === 'balade' ? null : l.filter(function (x) { return x.carte === q.carte; })[0] || l[0];
        S.bonjour = ''; r.jeu = v; r.parcours = ''; r.depart = m ? '' : CARTES[r.carte].depart;
      } else if (c === 'parcours') m = leParcours(v);
      else if (c === 'carte') { r.carte = v; r.depart = CARTES[v].depart; }
      else r[c] = c === 'heure' ? +v : v;
      if (m) { r.parcours = m.id; r.carte = m.carte; r.heure = m.heure; r.meteo = m.ciel; }
      decide(r);
    },
    's-pas': function (v) { var q = sortie(), l = DEPARTS[q.carte]; decide({ jeu: q.jeu, carte: q.carte, depart: l[(l.indexOf(q.depart) + +v + l.length) % l.length][0], parcours: '', heure: q.heure, meteo: q.ciel }); },
    's-machine': function (v) { son('select'); S.choix = V.prog.libre.vehicule = v; enregistre(); suit(); montre(true); },
    's-pret': dispose,
    's-attendez': function () { son('back'); S.veut = false; S.E.pret(false, 1); montre(true); },
    's-stop': function () { son('back'); abandonne(); S.accepte = false; S.terrain = ''; S.veut = false; S.E.pret(false, 0); montre(true); peser().catch(function () {}); },
    's-partir': function () { if (dehors(equipe()).length) demandeSur('repartir'); else if (!sansPersonne()) donneDepart(true); },
    's-partir-oui': function () { donneDepart(true); },
    's-rejoint': function () { if (pris() || neuve()) return; capteurIci(); if (manqueIci() > 0) { S.veut = S.attend = true; son('tap'); apporteIci(); } else rejoint(); },
    's-quitter': function () { if (S.hote && S.invite || equipe().length > 1) demandeSur('quitter'); else quitteSalon(); },
    's-quitter-oui': quitteSalon,
    's-autre-oui': function () { fermeSalon(); aller('rejoindre'); salon({ role: 'g', code: codePropre(V.code), de: V.de }); },
    's-salon': function () { son('tap'); aller('salon'); }
  };
  Object.keys(DU_SALON).forEach(function (k) { GESTES[k] = DU_SALON[k]; if (!/^(couleur|s-(regle|pas|machine))$/.test(k)) PRUDENTS.push(k); });
  PRUDENTS.push('ensemble');
  if (root.addEventListener) ['online', 'offline'].forEach(function (k) { root.addEventListener(k, reseau); });
  function quitte() { // le menu ☰ de la coque, « Quitter la partie » : la même question que notre « Quitter », en texte simple
    var e = document.createElement('i'), l;
    if (!S || !S.ouvert || (l = equipe()).length < 2 && !(S.hote && S.invite)) return '';
    e.innerHTML = pourQuitter(l, dehors(l));
    return e.textContent;
  }
  return { entre: accueille, page: page, pose: pose, recule: recule, pese: pese, rentre: rentre, revient: function (c) { revientAuSalon(c); redessine(); }, quitte: quitte, ferme: function () { fermeSalon(); }, faux: faux };
  };
  GG.sim.quadSalon.feuille = function () {
    return feuille || (feuille = new Promise(function (oui, non) {
      var l = document.createElement('link');
      l.rel = 'stylesheet'; l.href = 'css/games/quad-salon.css';
      l.onload = function () { oui(); };
      l.onerror = function () { var e = new Error('feuille'); e.code = 'script'; e.quoi = ['quad-salon.css']; feuille = null; document.head.removeChild(l); non(e); };
      document.head.appendChild(l);
    }));
  };
})(typeof self !== 'undefined' ? self : globalThis);
