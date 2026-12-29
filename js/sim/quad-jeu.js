/*
 * GGgames — Crampons (quads et buggys) : la partie, du rideau au bilan (docs/JEU-QUAD.md, § 7 et 8.1).
 *
 *   GG.sim.quadJeu.lancer(o) → Promise      o et res : § 8.1 ; o.surFin(res) une seule fois, à la toute fin. Refusée avec un code à nous ('annule', 'abime')
 *   GG.sim.quadJeu.oublier()                rend le terrain gardé en réserve (voir « La réserve »)
 *
 *   GG.sim.test, pendant la partie (rétabli à la sortie) :
 *     etat() → un objet simple                     avancer(secondes, muet)      calcule sans attendre l’horloge ; muet : sans dessiner
 *     commander(fn(dt, joueur, v)) ou (null)       un conducteur à la place des doigts : il remplit « joueur » (§ 5)
 *     camera(nom) → nom                            aller(x, z, cap) → Promise   le véhicule ailleurs, terrain prêt
 *     jeu() → tout ce qui vit                      finir(res)
 *
 * QUI FAIT QUOI. Le sol (quad-sol), la conduite (quad-physique), les règles (quad-missions), l’image (quad-decor, quad-nature, quad-effets), les machines (quad-modeles),
 * les bruits (quad-sons) et la carte (quad-carte) savent chacun leur métier. Ce fichier les réunit, dans un ordre qui ne change jamais, et ajoute ce qui n’est à personne :
 * les doigts, les caméras, l’affichage, les messages, le treuil, les fanions, les panneaux.
 *
 * L’ORDRE D’UNE IMAGE : commandes, aides, conduite, fenêtre fine du sol (un peu en avance sur la vitesse), règles, caméra, machines, décor, sons, affichage, rendu.
 *
 * IDÉES DIRECTRICES
 *   1. Les machines vivent dans une liste ; la première est la mienne. Un véhicule à dépanner, un rival, demain un ami au bout du réseau : chacun se lit comme v (§ 5).
 *   2. La caméra fait la moitié de la sensation. Un bras souple suit le mouvement plus que le nez, voit par-dessus les crêtes, ne prend qu’un quart du dévers ; elle filtre
 *      ce qui tremble et garde ce qui cogne. Au pas, en courte, elle descend regarder les roues. Elle n’entre jamais dans la terre, un tronc ou un mur.
 *   3. Un seul message, en haut, court ; c’est le bouton qui répond au doigt (docs/JEUX-3D.md, § 8). Une seule porte d’entrée : H.toast(texte, genre).
 *   4. L’affichage dit la vérité de la machine (ce qui est engagé, ce qui tient, ce qui patine), les boutons disent l’ordre donné. Toujours une forme avec la couleur.
 *   5. Un échec ne punit pas : un fondu de 0,35 s, et l’on repart du dernier passage.
 *   6. Rien ne se crée en roulant : ni objet, ni nuanceur. Tout ce qui est ouvert est refermé, dans l’ordre inverse.
 *
 * LA RÉSERVE. Décoder un terrain prend une à deux secondes. Le dernier reste en mémoire (60 Mo environ, relief fin compris) quatre minutes après la partie : « Recommencer » depuis le menu, ou
 * changer de machine sur la même carte, repart sans l’attendre. Ensuite, ou dès qu’une autre carte se charge, il est rendu.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var THREE = null;

  /* ================================================================== 1. petits outils */
  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI, ESP = '\u00a0';
  var sin = Math.sin, cos = Math.cos, tan = Math.tan, atan = Math.atan, atan2 = Math.atan2, exp = Math.exp, sqrt = Math.sqrt, abs = Math.abs, min = Math.min, max = Math.max, floor = Math.floor, rond = Math.round;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function nb(v, d) { return typeof v === 'number' && v - v === 0 ? v : d; }                          /* nombre fini, sinon défaut */
  function glisse(v, but, dt, tau) { return but + (v - but) * exp(-dt / tau); }                       /* va vers « but », sans jamais dépasser, quelle que soit la cadence */
  function vers(v, but, pas) { return v < but ? min(but, v + pas) : max(but, v - pas); }
  function angle(a) { a = (a + PI) % (2 * PI); return a < 0 ? a + PI : a - PI; }                      /* ramené entre −π et π */
  function virgule(v, n) { return v.toFixed(n).replace('.', ','); }
  function heure() { return (root.performance && root.performance.now ? root.performance.now() : Date.now()) / 1000; }
  function esc(t) { return GG.esc ? GG.esc(t) : String(t === undefined || t === null ? '' : t).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function deNom(n) { return (/^[aeiouyhâàéèêëîïôöùûü]/i.test(n) ? 'd’' : 'de ') + n; }                      /* « de Léa », « d’Hugo », comme au menu */
  function duree(t, fin) {                                                                             /* 83,46 → « 1:23,5 » (fin) ou « 1:23 » */
    t = max(0, nb(t, 0)); if (fin) t = dix(t); var m = floor(t / 60), s = t - m * 60, x = fin ? virgule(s, 1) : String(floor(s));
    return m + ':' + (s < 10 ? '0' : '') + x;
  }
  function metres(d) { return d < 995 ? (d < 20 ? rond(d) : rond(d / 5) * 5) + ESP + 'm' : virgule(d / 1000, 1) + ESP + 'km'; }
  function erreur(code, texte, chemin) { var e = new Error(texte); e.code = code; if (chemin) e.chemin = chemin; return e; }
  function attends(ms) { return new Promise(function (ok) { setTimeout(ok, ms); }); }
  function vibre(t) { try { GG.haptic(t); } catch (x) { /* pas de vibreur */ } }
  function tape() { try { GG.sfx.play('tap'); } catch (x) { /* sans son */ } vibre('light'); }
  function cree(classe, parent, html, balise) { var d = document.createElement(balise || 'div'); d.className = classe; if (html) d.innerHTML = html; if (parent) parent.appendChild(d); return d; }

  /* un repère d’un modèle (§ 6.5), dans l’axe du véhicule : [x, y, z], un vecteur, ou un objet attaché au modèle */
  function repere(m, nom, v, sortie) {
    var r = m && m.reperes ? m.reperes[nom] : null;
    if (!r) return false;
    if (r.length === 3) { sortie.x = r[0]; sortie.y = r[1]; sortie.z = r[2]; } else if (r.isObject3D) { r.updateWorldMatrix(true, false); sortie.setFromMatrixPosition(r.matrixWorld); auRepere(v, sortie); } else { sortie.x = r.x; sortie.y = r.y; sortie.z = r.z; }
    return sortie.x === sortie.x;
  }
  /* un point du véhicule vers le monde, et retour */
  /* la hauteur du relief, sans les pierres ; sur un pont, celle du tablier, pour qui roule dessus (y : son altitude) */
  function relief(S, x, z, y) { var h = S.base(x, z), t; if (S.ponts && S.ponts.length && (t = S.hauteur(x, z, y + 1)) > h + 1.5) h = t; return h; }
  function auMonde(v, x, y, z, s) {
    var q = v.q, a = 2 * (q.y * z - q.z * y), b = 2 * (q.z * x - q.x * z), c = 2 * (q.x * y - q.y * x);
    s.x = v.x + x + q.w * a + q.y * c - q.z * b; s.y = v.y + y + q.w * b + q.z * a - q.x * c; s.z = v.z + z + q.w * c + q.x * b - q.y * a;
    return s;
  }
  function auRepere(v, s) {
    var q = v.q, x = s.x - v.x, y = s.y - v.y, z = s.z - v.z, a = 2 * (q.z * y - q.y * z), b = 2 * (q.x * z - q.z * x), c = 2 * (q.y * x - q.x * y);      /* la rotation inverse */
    s.x = x + q.w * a - (q.y * c - q.z * b); s.y = y + q.w * b - (q.z * a - q.x * c); s.z = z + q.w * c - (q.x * b - q.y * a);
    return s;
  }

  /* angle où cette machine se couche, moteur au ralenti, sur le côté puis vers l’arrière (degrés ; mesurés par les essais de la physique) */
  var BASCULE = { sanglier: [35, 44], grillon: [32, 42], sauterelle: [37, 44], tarasque: [46, 58] };

  /* ================================================================== 2. les styles : posés au lancement, retirés à la fin */
  /*
   * Verre sombre, chiffres nets. Trois couleurs qui portent un sens, chacune doublée d’une forme : l’ambre (patine, attention : hachures, triangle), le bleu clair
   * (engagé : trait plein, cadenas), le rouge (bascule proche : arc épais et point d’exclamation). Rien au centre ; aucun texte sous 14 px.
   */
  var STYLES = [
    '.qj-hud { position: absolute; inset: 0; z-index: 4; pointer-events: none; --u: 1; --verre: rgba(9, 13, 18, .60); --bord: rgba(255, 255, 255, .17); --ambre: #ffb52e; --bleu: #8fdcff; --rouge: #ff5b49; font: 700 15px/1.2 var(--f-texte, sans-serif); color: #fff; transition: opacity .3s; }',
    '.qj-hud.cache { opacity: 0; } .en-pause .qj-hud { opacity: .2; } .qj-hud svg { display: block; overflow: visible; } .qj-hud small { font-size: 14px; font-weight: 700; color: #cfdbe6; }',
    '.qj-verre { background: var(--verre); box-shadow: inset 0 0 0 1px var(--bord), 0 3px 14px rgba(0, 0, 0, .22); border-radius: 15px; box-sizing: border-box; }',

    /* en haut à gauche : où aller, depuis combien de temps */
    '.qj-cap { position: absolute; left: calc(var(--sa-g) + 12px); top: calc(var(--sa-h) + var(--u) * 10px); display: flex; align-items: center; gap: 9px; min-width: 128px; max-width: 262px; padding: calc(var(--u) * 7px) 13px calc(var(--u) * 7px) 8px; transition: opacity .25s; }',
    '.qj-cap.vide { opacity: 0; } .qj-fleche { flex: none; width: 38px; height: 38px; } .qj-fleche svg { width: 100%; height: 100%; will-change: transform; } .qj-cap.sanscible .qj-fleche { display: none; } .qj-cap.sanscible { padding-left: 13px; }',
    '.qj-cap-t { min-width: 0; } .qj-cap-1 { display: flex; align-items: baseline; gap: 10px; white-space: nowrap; font: 600 20px/1.1 var(--f-titre, sans-serif); font-variant-numeric: tabular-nums; } .qj-cap-1 i { font-style: normal; font-size: 17px; color: #ffe2a6; } .qj-cap-1 i:empty { display: none; } .qj-cap-1 i.mieux, .qj-cap-1 i.moins { padding: 1px 7px; border-radius: 8px; color: #06140a; background: #7ee08a; } .qj-cap-1 i.moins { color: #251500; background: var(--ambre); } .qj-hud.court .qj-cap { max-width: 238px; }',
    '.qj-cap-2 { margin-top: 2px; font-size: 14px; line-height: 1.18; color: #dbe6ef; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; } .qj-cap-2.fin { -webkit-line-clamp: 3; } .qj-cap-2:empty { display: none; } .qj-cap-2.clin { animation: qjClin .9s ease-out; } @keyframes qjClin { 0%, 45% { color: #251500; background: var(--ambre); box-shadow: 0 0 0 4px var(--ambre); border-radius: 3px; } }',

    /* le compteur d’images, pour qui le demande : sous le cartouche, jamais sur les chiffres de la machine */
    '.sim-ips { left: calc(var(--sa-g) + 14px); top: var(--sous, calc(var(--sa-h) + 90px)); bottom: auto; transform: none; }',

    /* la ligne des messages : une seule, en haut */
    '.qj-mot { position: absolute; left: 0; top: 0; box-sizing: border-box; padding: 6px 15px 7px; border-radius: 16px; font-size: 16px; line-height: 1.2; text-align: center; background: rgba(9, 13, 18, .82); box-shadow: inset 0 0 0 1px var(--bord); opacity: 0; transform: translateY(-6px); transition: opacity .18s, transform .22s; }',
    '.message .qj-mot { opacity: 1; transform: none; } .qj-mot.or { color: #ffd877; } .qj-mot.mal { background: rgba(116, 22, 14, .90); } .qj-mot.refus { color: #ffe0b0; } .qj-mot.deux { padding: 5px 12px 6px; font-size: 15px; line-height: 1.18; } .qj-mot.compte { padding: 4px 24px 6px; font-size: 38px; font-weight: 800; } .qj-mot.neuf { animation: qjNeuf .28s ease-out; } @keyframes qjNeuf { 0% { box-shadow: inset 0 0 0 2px #fff; } }',

    /* en bas au milieu : la machine. Le plus bas et le plus petit possible : au-dessus, ce sont ses roues que l’on regarde */
    '.qj-bloc { position: absolute; bottom: calc(var(--sa-b) * .5 + 4px); left: 50%; display: flex; align-items: center; gap: calc(var(--u) * 8px); height: calc(var(--u) * 54px); padding: 0 calc(var(--u) * 10px); transform: translateX(-50%); white-space: nowrap; }',
    '.qj-vit { display: grid; justify-items: end; min-width: calc(var(--u) * 48px); } .qj-vit b { font: 600 calc(var(--u) * 31px)/.95 var(--f-titre, sans-serif); font-variant-numeric: tabular-nums; } .qj-vit small { line-height: 1; }',
    '.qj-boite { display: grid; justify-items: center; gap: 3px; } .qj-boite b { min-width: 27px; padding: 2px 5px 1px; box-sizing: border-box; border-radius: 8px; text-align: center; font: 700 calc(var(--u) * 19px)/1 var(--f-titre, sans-serif); color: #0a1016; background: #f3f6f8; } .qj-boite b.ar { background: var(--ambre); }',
    '.qj-boite small { min-width: 40px; text-align: center; line-height: 1; color: #fff; } .qj-boite.attend small { animation: qjAttend .5s linear infinite alternate; } @keyframes qjAttend { to { opacity: .3; } }',
    '.qj-plan { width: calc(var(--u) * 40px); height: calc(var(--u) * 50px); } .qj-plan .r { fill: #fff; stroke: #0a1016; stroke-width: 1; } .qj-plan .r.p { fill: url(#qjHach); stroke: var(--ambre); stroke-width: 2; } .qj-plan .r.v { fill: rgba(0, 0, 0, .35); stroke: #fff; stroke-width: 1.8; stroke-dasharray: 3 2.4; }',
    '.qj-plan .a { stroke: rgba(255, 255, 255, .5); stroke-width: 2; fill: none; } .qj-plan .a.on { stroke: #fff; stroke-width: 3.2; } .qj-plan .a.b { stroke: var(--bleu); stroke-width: 5; } .qj-plan .d { fill: #10171d; stroke: rgba(255, 255, 255, .6); stroke-width: 1.6; } .qj-plan .d.b { fill: var(--bleu); stroke: #fff; } .qj-plan .k { display: none; fill: none; stroke: #0a1016; stroke-width: 1.7; } .qj-plan .k.b { display: inline; }',
    '.qj-incl { position: relative; width: calc(var(--u) * 53px); height: calc(var(--u) * 50px); } .qj-incl svg { width: 100%; height: 100%; } .qj-incl b { position: absolute; left: 0; right: 0; bottom: calc(var(--u) * -1px); text-align: center; font: 700 15px/1 var(--f-titre, sans-serif); font-variant-numeric: tabular-nums; text-shadow: 0 0 4px #0a1016, 0 0 3px #0a1016; }',
    '.qj-incl .arc { fill: none; stroke: rgba(255, 255, 255, .42); stroke-width: 3; } .qj-incl .danger { fill: none; stroke: var(--rouge); stroke-width: 3.4; opacity: .9; } .qj-incl .mark { fill: #fff; stroke: #0a1016; stroke-width: .8; } .qj-incl .corps { fill: #f3f6f8; } .qj-incl .sombre { fill: #aeb9c2; }',
    '.qj-incl.pres .mark { fill: var(--ambre); } .qj-incl.pres b { color: #ffd37c; } .qj-incl.risque .danger { stroke-width: 7; opacity: 1; } .qj-incl.risque b { color: #fff; } .qj-incl.risque b::after { content: \'\\a0!\'; } .qj-incl.risque .corps { fill: #ffb3a9; } .qj-incl.risque { animation: qjRisque .3s linear infinite alternate; } @keyframes qjRisque { to { transform: scale(1.05); } }',
    /* le câble d’une machine que l’on tire, ou du treuil : l’aiguille monte, le vert, l’orange, le rouge ; il prend la place de l’assiette */
    '.qj-incl.tend, .qj-bloc.cable .qj-incl.tan { display: none; } .qj-bloc.cable .qj-incl.tend { display: block; } .qj-incl.tend path { fill: none; stroke-width: 6; stroke: #6fd17c; } .qj-incl.tend .o { stroke: var(--ambre); } .qj-incl.tend .d { stroke: var(--rouge); stroke-width: 7.5; } #sim-plein .qj-incl.tend .mark { fill: #fff; stroke: #0a1016; stroke-width: 1; } .qj-incl.tend b { font-size: 14px; }',
    /* dans l’œil du pilote, la machine montre elle-même sa vitesse, son rapport et ses roues motrices : ne restent que les deux assiettes (ou le câble), au-dessus du pouce de direction (voir ranger). Le bas de l’image est à ses mains.
       « chiffres » : sur le Grillon et la Sauterelle, au compteur trop petit (huit ou neuf points de haut à l’image), la vitesse et le rapport restent avec elles */
    '.qj-hud.oeil:not(.chiffres) .qj-vit, .qj-hud.oeil:not(.chiffres) .qj-boite, .qj-hud.oeil .qj-plan { display: none; } .qj-hud.oeil .qj-bloc { bottom: auto; transform: none; gap: calc(var(--u) * 6px); padding: 0 calc(var(--u) * 6px); }',
    '.qj-hud.serre:not(.oeil) .qj-bloc { gap: calc(var(--u) * 5px); padding: 0 calc(var(--u) * 7px); } .qj-hud.serre:not(.oeil) .qj-incl { width: calc(var(--u) * 47px); } .qj-hud.serre .qj-vit { min-width: calc(var(--u) * 42px); } .qj-hud.serre .qj-vit b { font-size: calc(var(--u) * 28px); } .qj-hud.etroit:not(.oeil) .qj-incl.tan { display: none; }',

    /* le point d’ancrage proposé au treuil */
    '.qj-ancre { position: absolute; left: 0; top: 0; width: 0; height: 0; opacity: 0; transition: opacity .2s; } .qj-ancre.on { opacity: 1; } .qj-ancre svg { position: absolute; left: -17px; top: -44px; width: 34px; height: 44px; overflow: visible; } .qj-ancre.on { will-change: transform; }',

    /* au doigt : la direction ne va que de côté, le socle du pouce est une barre (la règle de la voiture, dans avion.css) */
    '.qj .sim-manche::before { height: calc(var(--u) * 70px); top: calc(var(--u) * -35px); border-radius: 40px; }',
    /* les pédales dosent : le doigt monte, la réserve monte */
    '.qj .sim-pedale { overflow: hidden; background: rgba(9, 13, 18, .52); } .qj .sim-pedale.actif { background: rgba(9, 13, 18, .60); transform: none; } .qj .sim-pedale span { position: relative; z-index: 1; text-shadow: 0 0 5px #000, 0 0 3px #000; }',
    '.qj-dose { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; transform-origin: 50% 100%; transform: scaleY(0); background: linear-gradient(0deg, rgba(124, 211, 122, .42), rgba(124, 211, 122, .82)); } .frein .qj-dose { background: linear-gradient(0deg, rgba(255, 110, 90, .42), rgba(255, 110, 90, .82)); } .frein.recule .qj-dose { background: linear-gradient(0deg, rgba(255, 181, 46, .42), rgba(255, 181, 46, .85)); }',
    '.qj-trait { position: absolute; left: 0; right: 0; bottom: 0; height: 100%; opacity: 0; } .qj-trait::after { content: \'\'; position: absolute; left: 0; right: 0; bottom: -1.5px; height: 3px; background: #fff; box-shadow: 0 0 5px rgba(0, 0, 0, .7); } .actif .qj-trait { opacity: 1; } .qj .sim-pedale::before { content: \'\'; position: absolute; left: 26%; right: 26%; top: 12%; bottom: 26%; background: repeating-linear-gradient(0deg, rgba(255, 255, 255, .22) 0 2px, transparent 2px 11px); }',

    /* les boutons propres au jeu */
    '#sim-plein .qj .sim-rond { background: rgba(9, 13, 18, .56); } #sim-plein .qj .sim-rond.appui { background: rgba(120, 190, 225, .6); } #sim-plein .qj .sim-rond.on { background: rgba(22, 92, 132, .74); border-color: var(--bleu, #8fdcff); }',
    '#sim-plein .qj .sim-rond[data-id="mode"], #sim-plein .qj .sim-rond[data-id="gamme"], #sim-plein .qj .sim-rond[data-id="treuil"], #sim-plein .qj .sim-rond[data-id="redresser"] { overflow: visible; } .qj .sim-rond-ic b { font: 700 24px/25px var(--f-titre, sans-serif); }',
    '#sim-plein .qj .sim-rond.bat, #sim-plein .qj .sim-pedale.bat:not(.actif) { animation: qjBat 1.15s ease-in-out infinite; border-color: var(--ambre, #ffb52e); } @keyframes qjBat { 50% { box-shadow: 0 0 0 8px rgba(255, 181, 46, .42); transform: scale(1.05); } } #sim-plein .qj .sim-rond.seul { border-style: dashed; }',
    '#sim-plein .qj .sim-rond.secours { background: linear-gradient(135deg, rgba(255, 150, 60, .92), rgba(214, 78, 26, .92)); border: 2px solid rgba(255, 255, 255, .6); } #sim-plein .qj .sim-rond.tire { background: rgba(22, 92, 132, .84); border-color: #fff; }',
    '.qj .sim-rond::after { content: \'\'; position: absolute; inset: -5px; border-radius: 50%; }',

    /* la prise en main du guidon */
    '#sim-plein .qj-panneau.qj-p-essai { background: linear-gradient(0deg, rgba(5, 8, 11, .92) 0, rgba(5, 8, 11, .72) 84px, rgba(5, 8, 11, 0) 156px); } .qj-essai { position: absolute; left: 50%; top: calc(var(--sa-h) + 10px); width: min(540px, calc(100% - var(--sa-g) - var(--sa-d) - 24px)); padding: 11px 18px; display: flex; align-items: center; gap: 18px; transform: translateX(-50%); } .qj-essai .tel { flex: none; width: 84px; } .qj-essai .tx b { display: block; font: 600 21px/1.15 var(--f-titre, sans-serif); } .qj-essai .tx span { display: block; margin-top: 2px; font-size: 15.5px; line-height: 1.3; color: #dde6ed; }',
    '.qj-essai .tel.d svg { animation: qjPenche 1.5s ease-in-out infinite; } .qj-essai .tel.g svg { animation: qjPenche 1.5s ease-in-out infinite; --k: -1; } @keyframes qjPenche { 0%, 15% { transform: none; } 55%, 80% { transform: rotate(calc(var(--k, 1) * 27deg)); } }',
    '.qj-jauge { position: absolute; left: 50%; bottom: calc(var(--sa-b) + 78px); width: 310px; height: 30px; margin-left: -155px; border-radius: 15px; background: rgba(9, 13, 18, .62); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .2); } .qj-jauge::before { content: \'\'; position: absolute; left: 50%; top: 5px; bottom: 5px; width: 2px; margin-left: -1px; background: rgba(255, 255, 255, .55); } .qj-jauge u { position: absolute; left: 50%; top: 4px; width: 22px; height: 22px; margin-left: -11px; border-radius: 50%; background: #fff; box-shadow: 0 1px 5px rgba(0, 0, 0, .6); }',
    '.qj-jauge i { position: absolute; top: 3px; bottom: 3px; width: 74px; border-radius: 12px; font: 800 18px/24px var(--f-texte, sans-serif); text-align: center; color: transparent; border: 2px dashed rgba(255, 255, 255, .30); box-sizing: border-box; line-height: 20px; } .qj-jauge .g { left: 4px; } .qj-jauge .d { right: 4px; } .qj-jauge i.ici { border: 2px solid #ffc23d; background: rgba(255, 194, 61, .24); } .qj-jauge i.ok { border: 2px solid #7ed87c; background: rgba(76, 175, 80, .42); color: #fff; }',
    '.qj-essai-bas { position: absolute; left: 50%; bottom: calc(var(--sa-b) + 14px); display: flex; gap: 12px; transform: translateX(-50%); } #sim-plein .qj-essai-bas .sim-btn { min-width: 146px; min-height: 52px; background: rgba(9, 13, 18, .74); } #sim-plein .qj-panneau .qj-essai-bas .sim-btn.jeu { background: linear-gradient(135deg, #e97a2f, #b23f14); } .souci .qj-jauge { display: none; }',

    /* rideaux et panneaux */
    '.qj-voile { position: absolute; inset: 0; z-index: 3; background: #0b0f13; opacity: 0; pointer-events: none; transition: opacity .16s linear; display: grid; place-items: center; font: 700 17px/1.3 var(--f-texte, sans-serif); color: #cfdbe6; } .qj-voile.on { opacity: 1; }',
    '#sim-plein .qj-panneau { background: linear-gradient(90deg, rgba(5, 8, 11, .30), rgba(5, 8, 11, .46)); } .qj-carte { box-sizing: border-box; max-height: calc(100% - 16px); overflow: auto; padding: 16px 20px; border-radius: 22px; text-align: left; background: rgba(13, 19, 25, .93); border: 1px solid rgba(255, 255, 255, .17); box-shadow: 0 22px 60px rgba(0, 0, 0, .5); touch-action: pan-x pan-y; scrollbar-width: none; }',
    '.qj-carte small { display: block; font-size: 15px; font-weight: 700; color: #ffc766; } .sim-panneau .qj-carte h2 { margin: 1px 0 7px; font-size: 26px; line-height: 1.08; } .sim-panneau .qj-carte p { margin: 0 0 9px; font-size: 16px; line-height: 1.38; color: #dde6ed; } #sim-plein .qj-carte .sim-btn { min-height: 48px; min-width: 0; padding: 8px 16px; }',
    '#sim-plein .qj-panneau .sim-btn.jeu { background: linear-gradient(135deg, #e97a2f, #b23f14); }',
    '.qj-obj { list-style: none; margin: 0 0 10px; padding: 0; display: grid; gap: 6px; } .qj-obj li { display: grid; grid-template-columns: 24px 1fr auto; align-items: start; gap: 6px; font-size: 16px; line-height: 1.28; color: #e6edf2; } .qj-obj i { font-style: normal; font-size: 21px; line-height: 1; color: rgba(255, 255, 255, .30); -webkit-text-stroke: 1px rgba(255, 255, 255, .55); } .qj-obj li.ok i { color: #ffc23d; -webkit-text-stroke-color: #ffc23d; } .qj-obj li.non { color: #8d9aa5; } .qj-obj li.non i { color: transparent; -webkit-text-stroke-color: rgba(255, 255, 255, .28); } .qj-obj li.non span { text-decoration: line-through; text-decoration-thickness: 1.5px; } .qj-obj em { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } .qj-obj b { font-variant-numeric: tabular-nums; }',
    '#sim-plein .qj-panneau.qj-p-depart, #sim-plein .qj-panneau.qj-p-fin { place-items: center end; padding-right: calc(var(--sa-d) + 12px); background: linear-gradient(90deg, rgba(5, 8, 11, 0) 34%, rgba(5, 8, 11, .52) 78%); }',
    '.qj-depart, .qj-fin { width: min(424px, calc(56% - var(--sa-d))); display: flex; flex-direction: column; gap: 10px; overflow: hidden; } .qj-carte .corps { min-height: 0; overflow-y: auto; touch-action: pan-x pan-y; scrollbar-width: none; } .qj-depart > .sim-btn { flex: none; width: 100%; min-height: 56px !important; font-size: 20px !important; } .sim-panneau .qj-depart .battre { margin: 0 0 4px; font-weight: 700; color: #ffd9a0; }',
    '.qj-gestes { list-style: none; margin: 8px 0 0; padding: 0; display: grid; gap: 9px; } .qj-gestes li { display: grid; grid-template-columns: 38px 1fr; align-items: center; gap: 11px; font-size: 16px; line-height: 1.26; color: #dde6ed; } .qj-gestes span b { color: #fff; } .qj-gestes i { display: grid; place-items: center; width: 38px; height: 38px; border-radius: 50%; color: #fff; background: rgba(255, 255, 255, .10); box-shadow: inset 0 0 0 1.5px rgba(255, 255, 255, .45); font: 700 20px/1 var(--f-titre, sans-serif); } .qj-gestes i svg { width: 23px; height: 23px; } .qj-gestes i b { color: #fff; } .serre .qj-gestes { gap: 5px; } .serre .qj-gestes li { font-size: 15px; line-height: 1.2; }',
    '.qj-pause { width: min(760px, calc(100% - var(--sa-g) - var(--sa-d) - 20px)); height: calc(100% - 12px); max-height: 420px; padding: 11px 18px 12px; display: grid; grid-template: minmax(0, 1fr) auto / 1fr 1.25fr; gap: 6px 22px; overflow: hidden; } .qj-pause > div { min-width: 0; overflow-y: auto; touch-action: pan-x pan-y; scrollbar-width: none; } .qj-pause .bas { grid-column: 1 / 3; display: flex; gap: 8px; overflow: visible; padding-top: 8px; border-top: 1px solid rgba(255, 255, 255, .16); } .qj-pause .bas .sim-btn { flex: 1 1 0; } .qj-pause .bas .jeu { flex: 1.5 1 0; }',
    '.qj-regle { display: grid; grid-template-columns: 92px minmax(0, 1fr); align-items: center; gap: 8px; margin-bottom: 3px; font-size: 15px; font-weight: 700; color: #dde6ed; } .serre .qj-regle { margin-bottom: 1px; } .qj-regle:last-child { margin-bottom: 0; } .qj-seg { display: flex; gap: 3px; padding: 0 2px; border-radius: 13px; background: rgba(255, 255, 255, .09); } #sim-plein .qj-seg button { flex: 1 1 0; min-width: 0; min-height: 44px; padding: 2px 3px; border: 0; border-radius: 10px; background: none; font: 700 14.5px/1.1 var(--f-texte, sans-serif); color: #dde6ed; touch-action: manipulation; position: relative; } .qj-seg button::after { content: \'\'; position: absolute; inset: -2px 0; } #sim-plein .qj-seg button.on { color: #1b1005; background: linear-gradient(180deg, #ffd79a, #ffb052); }',
    /* une ligne coupée se voit : le bas s’efface, et l’on sait qu’il y a une suite */
    '.qj-carte > .suite { padding-bottom: 14px; -webkit-mask-image: linear-gradient(180deg, #000 calc(100% - 20px), transparent); mask-image: linear-gradient(180deg, #000 calc(100% - 20px), transparent); }',
    '.qj-note { min-height: 18px; margin: 0 !important; font-size: 14.5px !important; color: #ffd9a0 !important; }',
    '.qj-fin .bas { flex: none; display: flex; gap: 8px; } .qj-fin .bas .sim-btn { flex: 1 1 0; } .qj-fin .rang { display: flex; align-items: center; gap: 18px; margin: 2px 0 9px; } .qj-fin em { display: block; font-style: normal; font-size: 15px; line-height: 1.25; color: #cfdbe6; } .sim-panneau .qj-fin .faits { margin: 0; font-size: 15px; color: #b9c7d2; }',
    '.qj-etoiles { display: flex; gap: 5px; font-size: 46px; line-height: 1; } .qj-etoiles i { font-style: normal; color: rgba(255, 255, 255, .16); -webkit-text-stroke: 1.5px rgba(255, 255, 255, .5); } .qj-etoiles i.ok { color: #ffc23d; -webkit-text-stroke-color: #ffe5a3; animation: qjEtoile .42s backwards; animation-delay: calc(var(--i) * .16s + .1s); } .qj-etoiles i.deja { color: rgba(255, 194, 61, .35); } @keyframes qjEtoile { 0% { transform: scale(2.1) rotate(-25deg); opacity: 0; } }',
    '.qj-temps { font: 600 25px/1.1 var(--f-titre, sans-serif); font-variant-numeric: tabular-nums; } .qj-record { display: inline-block; margin-top: 6px; padding: 4px 11px; border-radius: 11px; font-size: 15px; font-weight: 800; color: #251500; background: #ffc23d; }',
    '.qj-topo { width: calc(100% - var(--sa-g) - var(--sa-d) - 20px); height: calc(100% - 16px); max-height: none; padding: 0; overflow: hidden; position: relative; } .qj-topo canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: none; } #sim-plein .qj-topo .cote { position: absolute; right: 10px; top: 10px; display: flex; flex-direction: column; gap: 8px; } #sim-plein .qj-topo .sim-btn { background: rgba(13, 19, 25, .88); } .qj-topo p { position: absolute; left: 12px; top: 12px; pointer-events: none; padding: 7px 12px; border-radius: 12px; background: rgba(13, 19, 25, .86); }',
    '#sim-plein.petit .qj-carte { padding: 11px 14px; } #sim-plein.petit .qj-carte h2 { font-size: 22px; } #sim-plein.petit .qj-carte p, #sim-plein.petit .qj-obj li { font-size: 15px; line-height: 1.26; } #sim-plein.petit .qj-etoiles { font-size: 40px; } #sim-plein.petit .qj-carte .sim-btn { min-height: 48px; font-size: 16px; } #sim-plein.mince .qj-regle { grid-template-columns: 74px minmax(0, 1fr); font-size: 14px; }'
  ].join('\n');
  function poserStyles() { var s = document.createElement('style'); s.id = 'qj-styles'; s.textContent = STYLES + '\n' + STYLES_MAINS + '\n' + STYLES_ENSEMBLE; document.head.appendChild(s); return function () { if (s.parentNode) s.parentNode.removeChild(s); }; }

  /* ================================================================== 3. les messages : une ligne, une seule */
  /*
   * La règle est commune aux trois jeux (js/sim/messages.js : genres, file d’attente, refus que l’on ne répète pas). Ici, seulement la ligne à l’écran, et un genre de plus :
   * 'compte' (trois, deux, un), qui ne fait pas la queue. toast(texte, genre, silence) rend vrai si le joueur va le lire.
   */
  var TOUT = /^/, REPONSE = { refus: 1, geste: 1, etat: 1 };
  function creerLigne(racine, ligne, placer) {
    var minuterie = 0, m = GG.sim.messages.creer({
      heure: heure,
      montre: function (t, g) { clearTimeout(minuterie); ligne.textContent = t; ligne.className = 'qj-mot ' + g; void ligne.offsetWidth; ligne.classList.add('neuf'); racine.classList.add('message'); placer(true); },
      /* le texte s’en va aussi, une fois fondu : le lecteur d’écran ne lit pas une nouvelle périmée */
      cache: function () { racine.classList.remove('message'); clearTimeout(minuterie); minuterie = setTimeout(function () { if (!m.texte) ligne.textContent = ''; }, 250); }
    });
    return {
      toast: function (t, g, silence) { if (g === 'compte' || m.genre === 'compte' && !REPONSE[g] && g !== 'aide') m.tait(TOUT); return m.dit(t, g, silence); },
      obei: m.obei, tait: m.tait, maj: m.maj, neuf: m.neuf, dit: function () { return m.texte; }, detruire: function () { clearTimeout(minuterie); }
    };
  }

  /* ================================================================== 4. l’affichage */
  /* silhouettes de l’inclinomètre, dessinées pour cette page : de dos, puis de profil (nez à droite) ; le quad porte son pilote, le buggy son arceau */
  var DOS = {
    quad: '<path class="sombre" d="M-14 3h7v11h-7zM7 3h7v11H7z"/><path class="corps" d="M-9 1Q-8-4-4-4h8q4 0 5 5l-1 6H-8z"/><path class="corps" d="M-6-3-7-12Q-7-16-3-16h6q4 0 4 4L6-3z"/><circle class="corps" cx="0" cy="-20" r="4.6"/>',
    buggy: '<path class="sombre" d="M-17 2h8v12h-8zM9 2h8v12H9z"/><path class="corps" d="M-11 3h22l-1 7h-20z"/><path class="corps" d="M-10 3-7-14H7l3 17H7.4L5-11.4H-5L-7.4 3z"/><circle class="corps" cx="-3.4" cy="-4" r="3"/><circle class="corps" cx="3.4" cy="-4" r="3"/>'
  };
  var PROFIL = {
    quad: '<circle class="sombre" cx="-11" cy="9" r="6"/><circle class="sombre" cx="11" cy="9" r="6"/><path class="corps" d="M-17 1Q-12-3-6-2L4-2Q8-5 12-3L17 1 15 3Q8 1 5 7H-5Q-8 1-17 3z"/><path class="corps" d="M-5-2-6-11Q-5-15-1-14L3-9 9-7 8.4-5.4 1.8-6.6-0.6-9 1-2z"/><circle class="corps" cx="-0.6" cy="-18.4" r="4.3"/>',
    buggy: '<circle class="sombre" cx="-13" cy="9" r="6"/><circle class="sombre" cx="13" cy="9" r="6"/><path class="corps" d="M-19 1-6 0H8L20 4 18 7H7L5 9H-6L-9 6z"/><path class="corps" d="M-12 1-7-12H3L10 1H7.4L2-9.6H-5.4L-9.4 1z"/><circle class="corps" cx="-1.4" cy="-3.6" r="3"/>'
  };
  function arc(r, a, b, cx, cy, tour) {                                                                 /* de a à b degrés, comptés depuis le haut ; tour : depuis la droite */
    var d = tour ? 90 : 0, x0 = cx + r * sin((a + d) * RAD), y0 = cy - r * cos((a + d) * RAD), x1 = cx + r * sin((b + d) * RAD), y1 = cy - r * cos((b + d) * RAD);
    return 'M' + x0.toFixed(1) + ' ' + y0.toFixed(1) + 'A' + r + ' ' + r + ' 0 0 1 ' + x1.toFixed(1) + ' ' + y1.toFixed(1);
  }

  /*
   * H = creerAffichage(e, {vehicule, reglages, ensemble : à plusieurs}). H.lire(etat) prend des nombres et des mots (jamais un objet à garder) ; H.image(dt) une fois par image ; H.textes() une douzaine de
   * fois par seconde, et n’écrit dans la page que ce qui a changé.
   */
  function creerAffichage(e, o) {
    var F = GG.sim.quadPhysique.VEHICULES[o.vehicule], R = o.reglages, genre = F.genre === 'buggy' ? 'buggy' : 'quad', B = BASCULE[o.vehicule] || [36, 44], quatre = F.motrices === '4', rigide = F.pontAr === 'rigide', H = {}, cache = {}, tT = 1, k;
    var r = cree('qj-hud' + (/^(grillon|sauterelle)$/.test(o.vehicule) ? ' chiffres' : ''), e.el, null), E = {};
    r.innerHTML =
      '<div class="qj-cap qj-verre vide"><div class="qj-fleche"><svg viewBox="-20 -20 40 40"><path d="M0-17 13 14 0 7-13 14Z" fill="none" stroke="#000" stroke-opacity=".34" stroke-width="5.6" stroke-linejoin="round"/><path d="M0-17 13 14 0 7-13 14Z" fill="#ffc23d" stroke="#1a1206" stroke-width="2.4" stroke-linejoin="round"/></svg></div><div class="qj-cap-t"><div class="qj-cap-1"><b></b><i></i></div><div class="qj-cap-2"></div></div></div>' +
      '<div class="qj-mot" role="status" aria-live="polite"></div>' +
      '<div class="qj-bloc qj-verre" aria-hidden="true"><div class="qj-vit"><b>0</b><small>km/h</small></div><div class="qj-boite"><b>H</b><small>2RM</small></div>' +
      '<div class="qj-plan"><svg viewBox="0 0 50 62" width="100%" height="100%"><defs><pattern id="qjHach" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="5" height="5" fill="#ffb52e"/><rect width="2" height="5" fill="#3a2500"/></pattern></defs>' +
      '<path class="a ax" d="M25 15V47"/><path class="a av" d="M12 15H38"/><path class="a ar on" d="M12 47H38"/><g class="dav"><circle class="d" cx="25" cy="15" r="5"/><path class="k" d="M22.4 12.4 27.6 17.6M27.6 12.4 22.4 17.6"/></g><g class="dar"><circle class="d" cx="25" cy="47" r="5"/><path class="k" d="M22.4 44.4 27.6 49.6M27.6 44.4 22.4 49.6"/></g>' +
      '<g class="w0"><rect class="r" x="2" y="5" width="10" height="20" rx="3"/></g><g class="w1"><rect class="r" x="38" y="5" width="10" height="20" rx="3"/></g><rect class="r w2" x="2" y="37" width="10" height="20" rx="3"/><rect class="r w3" x="38" y="37" width="10" height="20" rx="3"/></svg></div>' +
      '<div class="qj-incl rou"><svg viewBox="-33 -32 66 62"><path class="arc" d="' + arc(29, -58, 58, 0, 6) + '"/><path class="danger" d="' + arc(29, 0.8 * B[0], 58, 0, 6) + arc(29, -58, -0.8 * B[0], 0, 6) + '"/><g class="t"><path class="mark" d="M0-27.5-4.6-19H4.6z"/><g transform="translate(0 6) scale(.74)">' + DOS[genre] + '</g></g></svg><b>0°</b></div>' +
      '<div class="qj-incl tan"><svg viewBox="-33 -32 66 62"><path class="arc" d="' + arc(29, -50, 50, 0, 0, true) + '"/><path class="danger" d="' + arc(29, 0.8 * B[1], 50, 0, 0, true) + arc(29, -50, -0.8 * B[1], 0, 0, true) + '"/><g class="t"><path class="mark" d="M27.5 0 19-4.6V4.6z"/><g transform="translate(-3 0) scale(.78)">' + PROFIL[genre] + '</g></g></svg><b>0°</b></div><div class="qj-incl tend"><svg viewBox="-33 -32 66 62"><path class="b" d="' + arc(29, -58, 12, 0, 6) + '"/><path class="o" d="' + arc(29, 12, 36, 0, 6) + '"/><path class="d" d="' + arc(29, 36, 58, 0, 6) + '"/><g class="t"><path class="mark" d="M0-23-2.6 6H2.6z"/></g><circle class="corps" cx="0" cy="6" r="4.4"/></svg><b>câble</b></div></div>' +
      '<div class="qj-ancre"><svg viewBox="0 0 34 44"><path d="M17 43 6 27A14 14 0 1 1 28 27Z" fill="none" stroke="#000" stroke-opacity=".3" stroke-width="6" stroke-linejoin="round"/><path d="M17 43 6 27A14 14 0 1 1 28 27Z" fill="#8fdcff" stroke="#0a1016" stroke-width="2"/><path d="M17 9v7m0 0a5 5 0 1 1-5 5" fill="none" stroke="#0a1016" stroke-width="3" stroke-linecap="round"/></svg></div>';
    function q(s) { return r.querySelector(s); }
    E.cap = q('.qj-cap'); E.fleche = q('.qj-fleche svg'); E.dist = q('.qj-cap-1 b'); E.chrono = q('.qj-cap-1 i'); E.etape = q('.qj-cap-2'); E.mot = q('.qj-mot'); E.bloc = q('.qj-bloc'); E.vit = q('.qj-vit b'); E.boite = q('.qj-boite'); E.rap = q('.qj-boite b'); E.mode = q('.qj-boite small');
    E.w = [q('.w0 .r'), q('.w1 .r'), q('.w2'), q('.w3')]; E.g0 = q('.w0'); E.g1 = q('.w1'); E.ax = q('.ax'); E.av = q('.av'); E.ar = q('.ar'); E.dav = q('.dav'); E.dar = q('.dar'); E.rou = q('.qj-incl.rou'); E.tan = q('.qj-incl.tan'); E.rouT = q('.rou .t'); E.tanT = q('.tan .t'); E.rouB = q('.rou b'); E.tanB = q('.tan b'); E.tendT = q('.tend .t'); E.tend = q('.qj-incl.tend'); E.ancre = q('.qj-ancre');
    if (!quatre) { E.dav.style.display = 'none'; E.ax.style.display = 'none'; } if (rigide) E.dar.style.display = 'none';

    var S = H.etat = { vitesse: 0, rapport: 'H', mode: '2rm', ordre: '2rm', engage: 0, avant: false, arriere: false, braquage: 0, roulis: 0, tangage: 0, w0: 0, w1: 0, w2: 0, w3: 0, cible: false, distance: 0, chrono: -1, compte: '', ecart: 0, etape: '', titre: '', cable: -1, oeil: false };      /* compte : « 3 sur 9 » ; ecart : l’avance (< 0) ou le retard sur la référence, quand on vient d’en franchir une (0 : rien) ; cable : sa tension, 1 là où il claque, −1 sans câble ; oeil : on est dans l’œil du pilote */
    function texte(cle, el, v) { if (cache[cle] !== v) { cache[cle] = v; el.textContent = v; return true; } return false; }
    function classe(cle, el, c, v) { v = !!v; if (cache[cle] !== v) { cache[cle] = v; el.classList.toggle(c, v); return true; } return false; }
    function tourne(cle, el, a, cx, cy) { if (cache[cle] !== a) { cache[cle] = a; el.setAttribute('transform', 'rotate(' + a + ' ' + cx + ' ' + cy + ')'); } }
    var MODES = { '2rm': '2RM', '4rm': '4RM', bloque: 'BLOC' };
    H.fleche = 0;                                                                                       /* radians, vers où pointer par rapport au haut de l’image */

    H.textes = function () {
      var i, w, a, bouge = classe('oe', r, 'oeil', S.oeil);
      texte('vit', E.vit, String(rond(abs(S.vitesse) * 3.6)));
      texte('rap', E.rap, String(S.rapport)); classe('rar', E.rap, 'ar', S.rapport === 'R');
      texte('mode', E.mode, quatre ? MODES[S.mode] || '2RM' : '2RM'); classe('att', E.boite, 'attend', quatre && S.ordre !== S.mode);
      classe('aav', E.av, 'on', S.engage > 0.5); classe('aax', E.ax, 'on', S.engage > 0.5); classe('bav', E.av, 'b', S.avant); classe('dav', E.dav.firstChild, 'b', S.avant); classe('kav', E.dav.lastChild, 'b', S.avant);
      if (!rigide) { classe('bar', E.ar, 'b', S.arriere); classe('dar', E.dar.firstChild, 'b', S.arriere); classe('kar', E.dar.lastChild, 'b', S.arriere); }
      for (i = 0; i < 4; i++) { w = i === 0 ? S.w0 : i === 1 ? S.w1 : i === 2 ? S.w2 : S.w3; classe('wp' + i, E.w[i], 'p', w === 1); classe('wv' + i, E.w[i], 'v', w === 2); }
      a = rond(S.braquage * DEG / 3) * 3; tourne('g0', E.g0, a, 7, 15); tourne('g1', E.g1, a, 43, 15);
      incl('rou', E.rou, E.rouT, E.rouB, S.roulis, B[0], 1); incl('tan', E.tan, E.tanT, E.tanB, S.tangage, B[1], -1);
      /* où aller */
      bouge = classe('vide', E.cap, 'vide', !S.cible && !S.etape && !S.titre && S.chrono < 0) || bouge; classe('sans', E.cap, 'sanscible', !S.cible);
      texte('dist', E.dist, S.cible ? metres(S.distance) : S.titre); texte('chr', E.chrono, S.ecart ? (S.ecart < 0 ? '−' : '+') + virgule(abs(S.ecart), 1) + ESP + 's' : S.chrono >= 0 ? duree(S.chrono, false) : S.compte); texte('eta', E.etape, S.etape);
      if (cache.etT !== S.etape || cache.etL !== e.l) { cache.etT = S.etape; cache.etL = e.l; bouge = true; w = E.etape.classList; w.remove('fin'); if (E.etape.scrollHeight > E.etape.clientHeight + 1) w.add('fin'); }      /* une consigne longue sur un petit téléphone : sur trois lignes, entière */
      classe('mie', E.chrono, 'mieux', S.ecart < 0); classe('moi', E.chrono, 'moins', S.ecart > 0);
      classe('cab', E.bloc, 'cable', S.cable >= 0); if (S.cable >= 0) tourne('ten', E.tendT, rond(borne(S.cable, 0, 1.14) * 94 - 58), 0, 6);
      if (bouge) ranger();
      if (mots.dit()) placer(false);
    };
    function incl(cle, el, g, b, v, limite, sens) {
      var a = rond(v), n = abs(a);
      texte(cle + 't', b, n + '°'); if (cle === 'rou') tourne(cle + 'g', g, borne(a, -90, 90) * sens, 0, 6); else tourne(cle + 'g', g, borne(a, -90, 90) * sens, 0, 0);
      classe(cle + 'p', el, 'pres', n >= 0.6 * limite && n < 0.8 * limite); classe(cle + 'r', el, 'risque', n >= 0.8 * limite);
    }
    H.image = function (dt) {
      tT += dt; if (tT > 0.08) { tT = 0; H.textes(); }
      if (S.cible) { var a = rond(H.fleche * DEG); if (cache.fl !== a) { cache.fl = a; E.fleche.style.transform = 'rotate(' + a + 'deg)'; } }
      mots.maj();
    };
    /* le point d’ancrage proposé, là où il est dans l’image (points de l’écran) ; null : rien à proposer */
    H.ancre = function (oui, x, y) {
      classe('anc', E.ancre, 'on', oui);
      if (oui) { x = rond(x); y = rond(y); if (cache.ax !== x || cache.ay !== y) { cache.ax = x; cache.ay = y; E.ancre.style.transform = 'translate(' + x + 'px,' + y + 'px)'; } }
    };

    /* ---------- la place du message : entre le carton d’étape et les boutons, sur deux lignes s’il le faut, jamais plus bas que le carton : dessous, c’est la porte suivante ---------- */
    var cleP = '';
    function placer(force) {
      var L = e.l, M = e.marges, u = borne(e.h / 400, 0.88, 1.25), c = E.cap, vu = !cache.vide, q = vu ? c : cache.oe && !R.gaucher ? E.bloc : null, g = q ? q.offsetLeft + q.offsetWidth + 9 : M.g + 12, d = L - M.d - 138 * u, cle = L + '/' + e.h + '/' + g + '/' + vu, w, y, st = E.mot.style;
      if (!force && cle === cleP) return;
      cleP = cle; st.whiteSpace = 'nowrap'; st.width = ''; E.mot.classList.remove('deux'); w = E.mot.offsetWidth; y = M.h + 14 * u;      /* sur une ligne d’abord : le même message peut déjà être sur deux, en plus petit */
      if (w > d - g) {
        E.mot.classList.add('deux'); w = E.mot.offsetWidth; y = M.h + 8 * u;
        if (w > d - g) { st.whiteSpace = 'normal'; w = floor(min(d - g, w * 0.56 + 30)); st.width = w + 'px'; if (E.mot.offsetHeight > 54) { w = floor(d - g); st.width = w + 'px'; } }
      }
      H.mx = rond(borne((L - w) / 2, g, max(g, d - w))); H.mw = w; st.left = H.mx + 'px'; st.top = rond(y) + 'px';
    }
    var mots = creerLigne(r, E.mot, placer);
    H.toast = mots.toast; H.obei = mots.obei; H.tait = mots.tait; H.dit = mots.dit;

    /* le bloc de la machine : au milieu de la place que laissent le pouce de direction et les pédales */
    H.placer = function () {
      var u = borne(e.h / 400, 0.88, 1.25), M = e.marges, pouce = (R.inclinaison ? 166 : 172) * u, pedales = 206 * u, g = M.g + (R.gaucher ? pedales : pouce), d = e.l - M.d - (R.gaucher ? pouce : pedales), l = d - g, k;
      r.style.setProperty('--u', u.toFixed(3)); classe('ser', r, 'serre', l < 330 * u); classe('etr', r, 'etroit', l < 268 * u); classe('pet', r, 'court', e.l < 720);
      r.classList.remove('oeil'); E.bloc.style.top = '';                                                /* mesuré en bas, même vu de l’œil du pilote : c’est là que la caméra le retrouvera */
      k = E.bloc.offsetWidth / 2 + 4; gauche = rond(borne(e.l / 2, g + k, max(g + k, d - k))) + 'px'; E.bloc.style.left = gauche; k = E.bloc.offsetTop / max(1, e.h); H.bas = k > 0.6 && k < 1 ? k : 0.82;                          /* où il commence : la caméra garde la machine au-dessus */
      r.classList.toggle('oeil', !!cache.oe); ranger(); cleP = ''; placer(true);
    };
    /* dans l’œil du pilote, il se range au-dessus du pouce de direction : à gauche, sous la carte de l’objectif, là où finit sa consigne ; pour un gaucher, à droite, sous « Vue » et « Pause » (et sous le klaxon, à plusieurs).
       Avec ses chiffres, il dépasse des deux boutons : il commence sous un message de trois lignes. H.sous : où il finit ; à gauche, la liste des amis et le compteur d’images commencent là (--sous). H.large : sa largeur */
    var gauche = ''; H.sous = H.large = 0;
    function ranger() {
      var u = borne(e.h / 400, 0.88, 1.25), M = e.marges, st = E.bloc.style, oe = !!cache.oe, d = !!R.gaucher, y = rond(d ? M.h + max(72 * u, r.classList.contains('chiffres') ? 74 : 0) + (o.ensemble ? max(48, 52 * u) + 7 : 0) : cache.vide ? M.h + 10 * u : E.cap.offsetTop + E.cap.offsetHeight + 7);
      st.top = oe ? y + 'px' : ''; st.left = !oe ? gauche : d ? 'auto' : rond(M.g + 12) + 'px'; st.right = oe && d ? rond(M.d + 14 * u) + 'px' : '';
      H.sous = oe ? y + E.bloc.offsetHeight + 6 : 0; H.large = oe ? E.bloc.offsetWidth : 0; e.el.classList.toggle('dans-oeil', oe && !d); if (oe && !d) e.el.style.setProperty('--sous', H.sous + 'px'); else e.el.style.removeProperty('--sous');
    }
    H.neuf = function () { mots.neuf(); tT = 1; };
    H.clin = function () { E.etape.classList.remove('clin'); void E.etape.offsetWidth; E.etape.classList.add('clin'); };      /* une pénalité : la ligne bat une fois */
    H.visible = function (oui) { classe('cac', r, 'cache', !oui); };
    H.el = r; H.detruire = function () { mots.detruire(); if (r.parentNode) r.parentNode.removeChild(r); };
    for (k in E) if (!E[k]) throw new Error('affichage : ' + k);
    return H;
  }

  /* ================================================================== 5. les mains : guidon, pédales qui dosent, boutons */
  function picto(d) { return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>'; }
  var PICTOS = {
    /* la machine vue de dessus : roue pleine = motrice, pont épais = bloqué (le style suit data-m) */
    mode: picto('<path class="qx" d="M12 6v12" stroke-width="1.6"/><path class="qv" d="M7 5.5h10"/><path class="qr" d="M7 18.500h10"/><rect class="qf" x="3" y="2" width="4.400" height="7.400" rx="1.300"/><rect class="qf" x="16.600" y="2" width="4.400" height="7.400" rx="1.300"/><rect x="3" y="14.700" width="4.400" height="7.400" rx="1.300" fill="currentColor"/><rect x="16.600" y="14.700" width="4.400" height="7.400" rx="1.300" fill="currentColor"/>'),
    gamme: '<b>H</b>',
    treuil: picto('<path d="M12 2.500v6.500"/><circle cx="12" cy="11" r="2"/><path d="M12 13v2.200a3.600 3.600 0 1 0 3.600 3.600"/><path d="M8.300 5h7.400" stroke-width="1.700"/>'),
    /* quelqu’un qui pousse, bras tendus */
    pousser: picto('<circle cx="8.500" cy="4.600" r="1.900"/><path d="M8.300 8.600 6.300 14l3.400 2.600-.8 4.700M6.300 14 3 19.800M8.300 8.600l3.700 2.800 4.800-.7"/><path d="M19.300 6v15" stroke-width="3"/>'),
    redresser: picto('<path d="M4.500 13.500A8 8 0 1 1 12 20"/><path d="M1.700 10.800l2.800 3 3-2.600"/><path d="M8.500 14.500h7M9 14.500v2M15 14.500v2M10 11.500h4l1 3"/>'),
    plus: picto('<path d="M12 19V6M6.500 11.500 12 6l5.500 5.500" stroke-width="3"/>'), moins: picto('<path d="M12 5v13M6.500 12.500 12 18l5.500-5.500" stroke-width="3"/>')
  };
  var STYLES_MAINS = [
    '.qj .sim-rond[data-id="mode"] .qf { fill: none; } .qj .sim-rond[data-id="mode"][data-m="4rm"] .qf, .qj .sim-rond[data-id="mode"][data-m="bloque"] .qf { fill: currentColor; } .qj .sim-rond[data-id="mode"][data-m="bloque"] .qv, .qj .sim-rond[data-id="mode"][data-m="bloque"] .qr { stroke-width: 4.6; } .qj .sim-rond[data-id="mode"][data-m="2rm"] .qx { opacity: .35; }',
    /* en inclinant, le pouce gauche ne tient plus le guidon : les boutons de la machine passent dessous, et « Centrer » avec eux (en haut, il est sur le chemin des messages) */
    ['centrer', 16, 98, 'mode', 16, 16, 'gamme', 98, 16, 'treuil', 98, 86, 'pousser', 16, 16, 'rapport+', 98, 86, 'rapport-', 98, 16].reduce(function (s, x, i, l) {
      if (i % 3) return s;
      var b = l[i + 1], h = l[i + 2], d = 'top: auto !important; bottom: calc(var(--sa-b) + var(--u) * ' + h + 'px) !important;';
      return s + '#sim-plein .qj.penche .sim-rond[data-id="' + x + '"] { ' + d + ' right: auto !important; left: calc(var(--sa-g) + var(--u) * ' + b + 'px) !important; } #sim-plein .qj.penche.gaucher .sim-rond[data-id="' + x + '"] { left: auto !important; right: calc(var(--sa-d) + var(--u) * ' + b + 'px) !important; }\n';
    }, ''),
    '#sim-plein .qj.penche .sim-rond[data-id="centrer"] { width: calc(var(--u) * 66px) !important; height: calc(var(--u) * 66px) !important; }',
    '#sim-plein .qj.penche .sim-rond[data-id="redresser"] { bottom: calc(var(--sa-b) + var(--u) * 160px) !important; }',      /* du côté des pédales : la place des boutons qui viennent de partir */
    /* écran très bas (affichage agrandi) : « Relever » se range à côté du treuil, pas sous « Pause » ; pour un gaucher, toujours : de son côté, c’est la carte de l’objectif qui est en haut */
    '#sim-plein .qj.bas:not(.penche) .sim-rond[data-id="redresser"] { right: calc(var(--sa-d) + var(--u) * 232px) !important; bottom: calc(var(--sa-b) + var(--u) * 160px) !important; } #sim-plein .qj.gaucher:not(.penche) .sim-rond[data-id="redresser"] { right: auto !important; left: calc(var(--sa-g) + var(--u) * 232px) !important; bottom: calc(var(--sa-b) + var(--u) * 160px) !important; }'
  ].join('\n');

  /* Un conseil de la physique (§ 5.4) : le bouton qui bat, et sa raison (voir raison() pour ce qui dépend du moment). Le texte s’en va dès qu’il n’est plus vrai. */
  var CONSEILS = {
    '4rm': ['mode', 'Ça patine\u00a0: passez en 4RM'], bloque: ['mode', 'Une roue tourne à vide\u00a0: bloquez (BLOC)'], L: ['gamme', 'Ça force\u00a0: gamme courte (L)'], H: ['gamme', 'Terrain roulant\u00a0: gamme longue (H)'],
    '2rm': ['mode', 'Terrain roulant\u00a0: 2RM suffit'], treuil: ['treuil', 'Planté\u00a0: sortez le treuil'], balancer: ['', 'Planté\u00a0: balancez, avant puis arrière'], recule: ['frein', 'Reculez, puis prenez de l’élan'],
    pousser: ['pousser', 'Planté\u00a0: descendez, et poussez'], contourne: ['frein', 'Trop raide\u00a0: reculez, et passez ailleurs'], profond: ['frein', 'Trop profond\u00a0: reculez'], avance: ['gaz', 'Ça bute derrière vous\u00a0: avancez'],
    /* et ceux de la partie : quand rien de tout cela ne peut servir ; un câble qui tire pour rien ; à terre */
    rien: ['redresser', 'Rien où accrocher le câble\u00a0: «\u00a0Repartir\u00a0»'], vain: ['redresser', 'Rien n’y fait\u00a0: touchez «\u00a0Repartir\u00a0»'],
    cable: ['treuil', 'Le câble n’y fait rien\u00a0: touchez «\u00a0Décrocher\u00a0»'], couche: ['redresser', 'Touchez «\u00a0Relever\u00a0»'], selle: ['redresser', 'Touchez «\u00a0En selle\u00a0»']
  }, PLANTE = /^(?:treuil|pousser|recule|avance|contourne|profond|balancer|rien|vain|cable|couche|selle)$/;      /* bloqué : la phrase reste à l’écran tant que c’est vrai, et chaque fois que ça l’est */

  /*
   * C = creerMains(e, {F (fiche), R (réglages), H, treuil: {appui(), tient(oui), peut(), pris()}, redresser(), vue(), actif()})
   *   C.joueur            les ordres, à la forme du § 5            C.lire(dt, v)       une fois par image
   *   C.montrer(v)        ce que montrent les boutons (dix fois par seconde)
   */
  function creerMains(e, o) {
    var F = o.F, R = o.R, H = o.H, quatre = F.motrices === '4', aPied = F.genre === 'quad' && !F.treuil, courte = F.boite.genre === 'variateur' && F.boite.gammeL > 1, rapports = F.boite.genre === 'rapports', C = {}, retire = [], i;
    var j = C.joueur = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: false, monter: false, descendre: false, pousser: false };
    var boutons = [
      { id: 'mode', icone: '', texte: '2RM', nom: 'Roues motrices et blocage', maintien: true, place: [18, 160, 64] }, { id: 'gamme', icone: '', texte: 'Longue', nom: 'Gamme longue ou courte', place: [92, 160, 58] },
      { id: 'rapport+', icone: '', texte: 'Monter', nom: 'Rapport supérieur', place: [18, 160, 64] }, { id: 'rapport-', icone: '', texte: 'Rétro', nom: 'Rapport inférieur', place: [92, 160, 58] },
      { id: 'treuil', icone: '', texte: 'Treuil', nom: 'Treuil\u00a0: toucher pour accrocher, tenir pour enrouler', maintien: true, place: [160, 160, 58] }, { id: 'pousser', icone: '', texte: 'Pousser', nom: 'Descendre et pousser', place: [160, 160, 58] }, { id: 'redresser', icone: '', texte: 'Relever', nom: 'Se remettre en route', place: [15, 226, 70] },
      { id: 'camera', icone: 'camera', texte: 'Vue', nom: 'Changer de vue' }, { id: 'pause', icone: 'pause', texte: '' }
    ];
    var c = C.cmd = GG.sim.commandes.creer({ ecran: e, type: 'voiture', reglages: R, boutons: boutons }), el = c.el, B = {};
    el.classList.add('qj'); el.classList.remove('voiture');                                             /* cette classe habille aujourd’hui le jeu de voitures : son frein, sous l’autre pouce, tomberait sur nos boutons */
    function ecoute(cible, t, f, opt) { cible.addEventListener(t, f, opt); retire.push(function () { cible.removeEventListener(t, f, opt); }); }
    boutons.forEach(function (b) { B[b.id] = el.querySelector('.sim-rond[data-id="' + b.id + '"]'); });
    [['mode', 'mode'], ['gamme', 'gamme'], ['treuil', 'treuil'], ['pousser', 'pousser'], ['redresser', 'redresser'], ['rapport+', 'plus'], ['rapport-', 'moins']].forEach(function (x) { B[x[0]].firstChild.innerHTML = PICTOS[x[1]]; });
    B.redresser.classList.add('secours');
    retire.push(e.surTaille(function (l, h) { el.classList.toggle('bas', h < 328); }));

    /* ---------- les pédales : la hauteur du doigt dose ---------- */
    function pedale(nom) {
      var q = { el: el.querySelector('.sim-pedale.' + nom), id: null, doigts: [], but: 0, v: 0, suite: false, cran: 0, dose: null, trait: null, vu: -1, dit: null };
      q.dose = document.createElement('i'); q.dose.className = 'qj-dose'; q.trait = document.createElement('i'); q.trait.className = 'qj-trait'; q.dit = q.el.querySelector('span'); q.el.insertBefore(q.dose, q.dit); q.el.appendChild(q.trait);      /* devant : la réserve de commandes.js, qui n’est plus dessinée */
      return q;
    }
    var G = pedale('gaz'), P = pedale('frein'), pt = { x: 0, y: 0 }; B.frein = P.el; B.gaz = G.el;
    function quelle(ev) { var t = ev.target; return !t || !t.nodeType ? null : G.el === t || G.el.contains(t) ? G : P.el === t || P.el.contains(t) ? P : null; }
    function vise(q, ev) {                                                                              /* 8 % de la hauteur : un filet ; 85 % : à fond */
      var p = e.point(ev, pt), y = (p || pt).y, t = q.el, haut = 0;
      while (t && t !== e.el) { haut += t.offsetTop; t = t.offsetParent; }
      p = borne(((haut + q.el.offsetHeight - y) / q.el.offsetHeight - 0.08) / 0.77, 0.06, 1); q.doigts.forEach(function (d) { if (d.id === ev.pointerId) d.but = p; });
      if (q.id !== ev.pointerId) return; q.but = p;
      y = q.but >= 1 ? 2 : q.but <= 0.06 ? 1 : 0; if (y !== q.cran) { q.cran = y; if (y && ev.type === 'pointermove') vibre('light'); }      /* un petit coup en haut et en bas : on sent la course sans la regarder */
    }
    /* Le dernier doigt posé commande ; levé, il rend la main à celui qui était là avant lui. Un doigt dont le lever ne nous est jamais arrivé (une alerte, un geste du téléphone) ne
       garde pas les gaz ouverts : dès que l’écran ne compte plus qu’un doigt, ou aucun, les autres sont oubliés ; la pause aussi remet tout à zéro */
    function lache(q) { q.doigts.length = 0; if (q.id !== null) { q.id = null; q.suite = true; } }
    C.lacher = function () { lache(G); lache(P); tenues = 0; };
    var dernier = null;
    function seul(q) { q.doigts = q.doigts.filter(function (d) { return d.id === dernier; }); if (q.id !== null && q.id !== dernier) { q.id = null; q.suite = true; } }
    ecoute(root, 'pointerdown', function (ev) { dernier = ev.pointerId; }, true);
    ecoute(root, 'touchstart', function (ev) { if (ev.touches && ev.touches.length === 1) { seul(G); seul(P); } }, { capture: true, passive: true });
    function sur(ev) { return G.doigts.some(function (d) { return d.id === ev.pointerId; }) ? G : P.doigts.some(function (d) { return d.id === ev.pointerId; }) ? P : null; }
    ecoute(el, 'pointerdown', function (ev) {
      var q = quelle(ev); if (!q || ev.pointerType === 'mouse' && ev.button !== 0) return;
      q.doigts.push({ id: ev.pointerId, but: 0 }); q.id = ev.pointerId; vise(q, ev); q.v = max(q.v, min(q.but, 0.10));
    }, true);
    ecoute(el, 'pointermove', function (ev) { var q = sur(ev); if (q) { ev.stopPropagation(); vise(q, ev); } }, true);      /* c’est nous qui dosons : commandes.js n’a pas à compter aussi */
    function leve(ev) {
      var q = sur(ev), d; if (!q) return;
      q.doigts = q.doigts.filter(function (x) { return x.id !== ev.pointerId; }); if (q.id !== ev.pointerId) return;
      d = q.doigts[q.doigts.length - 1]; if (d) { q.id = d.id; q.but = d.but; } else { q.id = null; q.suite = true; }
    }
    ecoute(el, 'pointerup', leve, true); ecoute(el, 'pointercancel', leve, true); ecoute(el, 'lostpointercapture', leve, true);
    /* commandes.js garde aussi ses doigts : le cacher un instant les lui fait lâcher */
    var voit = false, voile = c.visible; c.visible = function (oui) { voit = oui !== false; if (!voit) C.lacher(); return voile.call(c, oui); };
    function toutLeve(ev) { if (!ev.touches || ev.touches.length) return; C.lacher(); if (voit) { voile.call(c, false); voile.call(c, true); } }
    ecoute(root, 'touchend', toutLeve); ecoute(root, 'touchcancel', toutLeve); ecoute(root, 'blur', C.lacher);
    function dose(q, brut, dt) {
      if (q.id !== null) q.v = glisse(q.v, q.but, dt, 0.04);
      else if (q.suite) { q.v = max(0, q.v - 9 * dt); if (brut < 0.02) q.suite = false; }               /* la pédale de commandes.js redescend toute seule : on l’attend */
      else q.v = brut;
      var a = rond(q.v * 50);
      if (a !== q.vu) { q.vu = a; q.dose.style.transform = 'scaleY(' + (a / 50) + ')'; q.trait.style.transform = 'translateY(' + (-a * 2) + '%)'; }
      return q.v;
    }

    /* ---------- les touches et la manette de la machine : commandes.js garde pour la voiture V, G, F, K et Espace (frein à main), X et la croix ----------
     * V : roues motrices (avec Maj : dans l’autre sens), G : gamme, Espace ou T : treuil, ou descendre pousser, R : se remettre sur ses roues. À la manette : croix, X, A.
     * Les rapports (A et E, gâchettes hautes), la vue et la pause arrivent de commandes.js */
    var tenues = 0, A = { roulis: 0, tangage: 0, direction: 0, vivant: false, centre: false, brut: { roulis: 0, assiette: 0, tenue: 0 } };
    ecoute(root, 'keydown', function (ev) {
      var k = String(ev.key).toLowerCase(), c2 = ev.target;
      if (ev.ctrlKey || ev.altKey || ev.metaKey || e.enPause || c2 && /^(INPUT|TEXTAREA|SELECT)$/.test(c2.tagName)) return;
      if (k === ' ' || k === 't') { if (!tenues && !ev.repeat) agir('treuil'); tenues = 1; }
      else if (ev.repeat) return;
      else if (k === 'v') agir(ev.shiftKey ? 'mode-' : 'mode+');
      else if (k === 'g') agir('gamme');
      else if (k === 'r') o.redresser();
    });
    ecoute(root, 'keyup', function (ev) { var k = String(ev.key).toLowerCase(); if (k === ' ' || k === 't') tenues = 0; });
    var PADN = [0, 2, 12, 13], PADI = ['treuil', 'gamme', 'mode+', 'mode-'], Mb = [false, false, false, false], pad = !!manette();
    ecoute(root, 'gamepadconnected', function () { pad = true; });
    function manette() { var g = navigator.getGamepads ? navigator.getGamepads() : null, k; for (k = 0; g && k < g.length; k++) if (g[k] && g[k].connected && g[k].axes.length >= 2) return g[k]; return null; }
    function lirePad() { var g = manette(), k, b, on; for (k = 0; k < 4; k++) { b = g && g.buttons[PADN[k]]; on = !!b && b.pressed; if (on && !Mb[k]) agir(PADI[k]); Mb[k] = on; } }

    /* ---------- les ordres ---------- */
    var MODES = ['2rm', '4rm', 'bloque'], NOMS = { '2rm': 'Deux roues motrices', '4rm': 'Quatre roues motrices', bloque: 'Différentiels bloqués' }, tMode = -1, tTreuil = -1, tire = false, vit = 0;
    /* la réponse à un toucher prend la place du conseil affiché, sans attendre qu’il ait été lu */
    function reponds(texte, genre) { if (dit) H.tait({ test: function (x) { return x === dit; } }); H.toast(texte, genre); vibre(genre === 'refus' ? 'warning' : 'medium'); }
    function refuse(id, texte) { c.refuse(id); reponds(texte, 'refus'); }
    /* où mène un toucher : au cran que conseille le bouton qui bat, ou que demande la leçon ; à celui que la machine a engagé d’elle-même, et que la touche montre ; sinon, au suivant */
    function suivant() { var q = bat === 'mode' ? avis : o.cran && o.cran() || seule; return MODES.indexOf(q) >= 0 && q !== j.mode ? q : MODES[(MODES.indexOf(j.mode) + 1) % 3]; }
    function passe(m) {
      if (!quatre) return;
      if (m === 'bloque' && abs(vit) > 8.2) { refuse('mode', 'BLOC\u00a0: seulement sous 30\u00a0km/h'); return; }
      if (j.mode === m) { if (seule) reponds('Lancée, elle repassera en 2RM', 'etat'); return; }      /* la machine a engagé ses ponts d’elle-même : elle les rend dès que ça roule */
      j.mode = m; H.obei(/BLOC/); reponds(NOMS[m], 'etat'); if (o.fait) o.fait('mode', m);
    }
    function gamme(g) {
      if (!courte) return;
      if (abs(vit) > 1.25) { refuse('gamme', 'Gamme\u00a0: arrêtez-vous d’abord'); return; }
      j.gamme = g; H.obei(/Gamme/); reponds(g === 'L' ? 'Gamme courte\u00a0: lente et puissante' : 'Gamme longue', 'etat'); if (o.fait) o.fait('gamme', g);
    }
    /* sans treuil : descendre de la selle, et pousser. Il remonte tout seul dès que la machine file */
    function pousse(oui) {
      if (oui && abs(vit) > 1.1) { refuse('pousser', 'Arrêtez-vous pour descendre'); return; }
      j.pousser = oui; H.obei(/descendre|descendez/); reponds(oui ? 'Vous poussez\u00a0: un filet de gaz' : 'En selle', 'geste');
    }
    function agir(id) {
      if (!o.actif()) return;
      switch (id) {
        case 'mode+': passe(suivant()); break;
        case 'mode-': passe(MODES[(MODES.indexOf(j.mode) + 2) % 3]); break;
        case 'gamme': gamme(j.gamme === 'H' ? 'L' : 'H'); break;
        case 'rapport+': j.monter = true; break;
        case 'rapport-': j.descendre = true; break;
        case 'monter': case 'descendre': if (rapports) j[id] = true; break;
        case 'treuil': case 'pousser': if (o.treuil.tenu && o.treuil.tenu()) { o.treuil.delivrer(); break; } if (F.treuil) { tTreuil = 0; tire = o.treuil.appui(); } else if (aPied) pousse(!j.pousser); break;
        case 'redresser': o.redresser(); break;
        case 'klaxon': if (o.klaxon) o.klaxon(); break;                                                  /* à plusieurs : la touche K */
        case 'camera': o.vue(); break;
        case 'centrer': H.toast(c.inclinaison && c.inclinaison.centrer() ? 'Direction recentrée' : 'Tenez le téléphone moins de travers', 'geste'); break;
      }
    }
    C.passer = passe; C.changerGamme = gamme; C.agir = agir;                                            /* comme si l’on touchait le bouton : essais */
    C.lire = function (dt, v) {
      var s = c.lire(dt), a = s.actions, m = s.maintenus, k, t;
      vit = v.vitesse; j.monter = j.descendre = false; if (j.pousser && (abs(vit) > 1.9 || v.retourne > 0)) { j.pousser = false; H.tait(/poussez/); }
      j.direction = s.direction; j.gaz = dose(G, s.gaz, dt); j.freins = dose(P, s.freins, dt);
      for (k = 0; k < a.length; k++) if (a[k] !== 'mode') agir(a[k]);
      if (pad) lirePad();
      /* transmission : un appui passe au cran suivant (voir suivant), un appui long ramène en deux roues motrices */
      if (m.mode) { t = tMode < 0 ? 0 : tMode + dt; if (tMode < 0.5 && t >= 0.5 && o.actif()) passe('2rm'); tMode = t; }
      else if (tMode >= 0) { if (tMode < 0.5 && o.actif()) passe(suivant()); tMode = -1; }
      /* treuil : le premier appui accroche ; tenir enroule ; un appui bref, une fois accroché, décroche */
      j.treuil = 0;
      if (tTreuil >= 0) {
        t = m.treuil || tenues || Mb[0]; tTreuil += dt;
        if (t) { if (tTreuil > 0.26 && o.treuil.pris()) { j.treuil = 1; tire = true; } } else { if (!tire && o.treuil.pris()) o.treuil.lacher(); tTreuil = -1; }
      }
      /* posture : seule, ou avec l’avant et l’arrière du téléphone */
      if (R.posture === 'incliner' && R.aide === 'realiste' && c.penche() && c.inclinaison) { c.inclinaison.lire(null, A); t = A.centre ? borne(-(A.brut.assiette || 0) / 16, -1, 1) : 0; j.penche.avant = abs(t) < 0.12 ? 0 : t; } else j.penche.avant = 0;
      return j;
    };

    /* ---------- ce que montrent les boutons ---------- */
    var bat = '', dit = null, avis = null, seule = '', vu = {}, DITS = [], iDit = 0, BUTE = { arbre: 'Un arbre\u00a0: reculez en braquant', mur: 'Un mur vous arrête\u00a0: reculez', rocher: 'Un rocher vous arrête\u00a0: reculez' }, DOS = { arbre: 'Un arbre derrière vous\u00a0: avancez', mur: 'Un mur derrière vous\u00a0: avancez', rocher: 'Un rocher derrière vous\u00a0: avancez' };
    function montre(id, oui) { oui = !!oui; if (vu[id] !== oui) { vu[id] = oui; c.montrer(id, oui); } }
    function raison(code, v) {
      var a = v ? abs(v.vitesse) : 0;
      if (code === 'L') return a > 1.2 ? 'Arrêtez-vous, puis gamme courte (L)' : v && v.tangage < -8 ? 'Descente raide\u00a0: gamme courte (L)' : CONSEILS.L[1];
      if (code === 'H') return a > 1.2 ? 'Arrêtez-vous, puis gamme longue (H)' : CONSEILS.H[1];
      if (code === '4rm' && j.mode === 'bloque') return 'Terrain roulant\u00a0: 4RM suffit';
      if (code === 'pousser' && v && v.tangage > 12) return 'Ça patine\u00a0: descendez, et poussez';
      return v && (code === 'recule' ? BUTE[v.bute] : code === 'avance' ? DOS[v.bute] : '') || CONSEILS[code][1];
    }
    /* le bouton obéirait-il, là, maintenant ? Les mêmes seuils que ses refus */
    function touchable(id, code, v) { var a = v ? abs(v.vitesse) : 0; return id === 'gamme' ? a <= 1.25 : id === 'pousser' ? a <= 1.1 : id !== 'mode' || code !== 'bloque' || a <= 8.2; }
    /* déjà dit ici ? Au même endroit (vingt mètres), un conseil ne revient qu’une fois, trente secondes plus tard ; ensuite, plus un mot */
    function redit(code, v) {
      var h = heure(), i, q, x, z; if (!v) return false;
      for (i = 0; i < DITS.length; i++) { q = DITS[i]; x = v.x - q.x; z = v.z - q.z; if (q.code !== code || x * x + z * z > 400) continue; if (q.n > 1 || h - q.h < 30) return true; q.n++; q.h = h; return false; }
      DITS[iDit] = { code: code, x: v.x, z: v.z, h: h, n: 1 }; iDit = (iDit + 1) % 8; return false;
    }
    /* le bon bouton bat doucement, s’il peut obéir ; sa raison est choisie une fois, à l’apparition, et ne change plus de texte en route */
    C.conseille = function (code, v) {
      var q = code ? CONSEILS[code] : null, id = q && B[q[0]] && touchable(q[0], code, v) ? q[0] : '', vieux = dit;
      if (bat !== id) { if (bat) B[bat].classList.remove('bat'); bat = id; if (bat) B[bat].classList.add('bat'); }
      if ((code || null) === avis) { if (dit && PLANTE.test(avis) && (!H.dit() || H.dit() === dit)) H.toast(dit, ''); return; }      /* un autre message passe devant ; elle revient ensuite */
      avis = code || null;
      if (dit) { dit = null; H.tait({ test: function (x) { return x === vieux; } }); }
      if (q && (PLANTE.test(code) || !redit(code, v))) { dit = raison(code, v); if (PLANTE.test(code)) H.toast(dit, ''); else H.toast(dit, 'aide', 30); }
    };
    C.oublie = function () { DITS.length = iDit = 0; };
    C.montrer = function (v, choix) {
      var manuel = rapports && R.boite === 'manuelle' && R.aide !== 'assiste', t = o.treuil.pris(), ar, k;
      montre('mode', quatre); montre('gamme', courte); montre('rapport+', manuel); montre('rapport-', manuel);
      montre('treuil', choix.tenu || !!F.treuil && (t || o.treuil.peut())); montre('pousser', aPied && !choix.tenu && (j.pousser || choix.plante || v.conseil === 'pousser'));      /* au bout du câble d’un ami, « Lâcher » a cette place */ montre('redresser', choix.secours);
      seule = v.transmission.auto && j.mode !== 'bloque' && v.transmission.mode !== j.mode ? v.transmission.mode : ''; k = seule || j.mode;      /* la machine les a engagées d’elle-même : la touche dit le même mot que le tableau, dans un anneau en pointillé */
      if (vu.m !== k + !!seule) { vu.m = k + !!seule; B.mode.setAttribute('data-m', k); B.mode.classList.toggle('seul', !!seule); c.etat('mode', k === '2rm' ? '2RM' : k === '4rm' ? '4RM' : 'BLOC'); c.etat('mode', k !== '2rm'); }
      if (vu.g !== j.gamme) { vu.g = j.gamme; B.gamme.firstChild.firstChild.textContent = j.gamme; c.etat('gamme', j.gamme === 'L' ? 'Courte' : 'Longue'); c.etat('gamme', j.gamme === 'L'); }
      ar = t ? choix.decroche ? 'Décrocher' : 'Tenir' : choix.tenu ? 'Lâcher' : 'Treuil'; if (vu.t !== ar) { vu.t = ar; c.etat('treuil', ar); c.etat('treuil', t); }
      if (vu.tire !== j.treuil) { vu.tire = j.treuil; B.treuil.classList.toggle('tire', j.treuil > 0); }
      if (vu.p !== j.pousser) { vu.p = j.pousser; c.etat('pousser', j.pousser ? 'En selle' : 'Pousser'); c.etat('pousser', j.pousser); }
      if (vu.s !== choix.texte) { vu.s = choix.texte; c.etat('redresser', choix.texte); }
      c.bute('gamme', abs(v.vitesse) > 1.25); c.bute('mode', j.mode === '4rm' && abs(v.vitesse) > 8.2 && bat !== 'mode');
      ar = choix.recule ? 'Arrière' : 'Frein'; if (vu.r !== ar) { vu.r = ar; P.dit.textContent = ar; P.el.classList.toggle('recule', choix.recule); }
    };
    C.neuf = function (mode, g) { j.mode = quatre ? mode || '2rm' : '2rm'; j.gamme = courte && g === 'L' ? 'L' : 'H'; j.pousser = false; H.tait(/poussez/); tMode = tTreuil = -1; C.conseille(null); };
    C.detruire = function () { for (i = 0; i < retire.length; i++) retire[i](); retire.length = 0; c.detruire(); };
    return C;
  }

  /* ================================================================== 6. les caméras */
  /*
   * Une vue extérieure tient en six nombres : azimut (où elle regarde), hauteur du bras au-dessus de l’horizon, longueur du bras, champ, inclinaison du regard, penchée. Changer
   * de vue, c’est changer leurs cibles : le passage fondu vient tout seul. La vue du pilote est à part ; on glisse de l’une à l’autre.
   *
   *   Le pivot suit la machine à l’aplomb exactement, en hauteur à travers un filtre qui connaît la pente (position et vitesse) : les cailloux s’effacent, une côte ne traîne pas.
   *   L’azimut suit surtout le mouvement : en glisse, on voit la machine de travers, et l’on voit où elle va.
   *   Le regard prend les deux tiers de la pente qui vient, et le bras monte en descente : on voit par-dessus la crête, et le fond du ravin.
   *   Un ressort d’un tiers de seconde rend les chocs, jamais plus de douze centimètres.
   *   Rien ne traverse : la terre et les murets la font monter ; une maison : elle cherche d’abord le côté dégagé, à vingt puis quarante degrés, ou monte ; ce n’est qu’ensuite que
   *   le bras raccourcit, vite dans un sens, doucement dans l’autre. Les arbres, eux, ne la dérangent pas : ils s’ouvrent et pâlissent entre elle et la machine (quad-nature.js). Avant,
   *   le moindre tronc la collait au porte-bagages, face contre terre : dans un bois, on ne voyait plus devant soi. Seuls les films les évitent, pour le cadre.
   *   Une machine en remorque : elle recule, monte, et tient les deux machines et le câble dans l’image.
   *
   * K.maj(dt, v)      K.choisir(nom)      K.suivante() → nom      K.tourner(da, db)      K.saut()      K.film(genre)      K.choc(force)      K.vite() : la vue suivante se place en une demi-seconde
   * K.film : 'depart' et 'fin' (la machine de trois quarts, à gauche du carton), 'essai' (l’œil du pilote sur le guidon), 'spectateur' (de côté, du côté dégagé : on regarde un ami) ; K.carton : le bilan est ouvert ; K.libre : la part de l’image que le carton laisse
   * K.bas : où commence le bloc des chiffres (part de la hauteur de l’image)
   * K.oeil : hauteur et recul derrière l’œil du pilote (m), regard vers le bas (rad), champ (°), plan proche (m) : assez loin pour ne pas voir l’intérieur de son col ;
   *          l’horizon tient en haut de l’image, le guidon, les mains et l’écran en bas. K.suit : part de la pente qui vient ajoutée à ce regard. K.assis : part de la montée du bras rendue au regard
   * K.nom : la vue choisie ('poursuite' : elle descend toute seule au ras des roues, au pas en gamme courte, quand ça patine et dans l’eau ; 'franchir' ; 'pilote')      K.vue : celle que l’on voit
   */
  var VUES = ['poursuite', 'franchir', 'pilote'], NOMS_VUES = { poursuite: 'Vue de poursuite', franchir: 'Vue près des roues', pilote: 'Vue du pilote' };

  function creerCameras(o) {
    var S = o.sol, F = o.F, cam = new THREE.PerspectiveCamera(58, 2, 0.15, 60000), K = { cam: cam, nom: 'poursuite', vue: 'poursuite', azimut: 0, tourne: 0, libre: 0.5, bas: 0.82, assis: 0.74, oeil: F.genre === 'buggy' ? [0.04, 0.10, 0.35, 74, 0.10] : [0.02, 0.10, 0.52, 80, 0.10], suit: F.genre === 'buggy' ? 0.35 : 0.25, decale: 0 }, taille = Math.pow(F.gabarit.l / 2.12, 0.75);
    var Q1 = new THREE.Quaternion(), Q2 = new THREE.Quaternion(), E1 = new THREE.Euler(0, 0, 0, 'YXZ'), V1 = new THREE.Vector3(), V2 = new THREE.Vector3(), PT = { x: 0, y: 0, z: 0 }, TR = [], MU = [];
    var neuf = true, az = 0, vaz = 0, cible0 = 0, rCap = 0, el = 0.3, plat = 0.3, bras = 4, fov = 58, pen = 0, reg = 0, px = 0, py = 0, vy = 0, pz = 0, hp = 0.85, av = 0, pente = 0, acc = 0, vPrec = 0, haus = 0, court = 1, ch = 0, vch = 0, kp = 0, oy = 0, ovy = 0, ox = 0, oz = 0;
    var tournA = 0, tournB = 0, tLache = 9, tient = false, cote = 1, tCote = 9, tEnvie = 0, tAuto = 0, basse = false, film = '', tFilm = 0, tBu = 9, bx = 1e9, bz = 1e9, nBu = 0, BU = new Float32Array(6 * 64), tRug = 0, tBasc = 9, tVite = 0, dev = 0, lev = 0, devV = 0, levV = 0, tVoie = 9, nLibre = 0, rx = 0, ry = 0, rz = 0, coteR = 0, pat = 0, assis = 0, rugG = 0, rugD = 0, lat = 0, kBas = 1, bord = 1, tBordure = 9, tAutre = 0, tVise = 9, tSort = 0, tRec = 0;

    K.choisir = function (n) { if (VUES.indexOf(n) < 0) n = 'poursuite'; K.nom = n; basse = false; tAuto = 0; tournA = tournB = 0; return n; };
    K.suivante = function () { return K.choisir(VUES[(VUES.indexOf(K.nom) + 1) % VUES.length]); };
    K.film = function (g, sujet) { film = g || ''; K.carton = false; tFilm = 0; tournA = tournB = 0; taille = Math.pow((sujet || F).gabarit.l / 2.12, 0.75); };      /* sujet : la fiche de la machine que l’on regarde, si ce n’est pas la mienne */
    K.saut = function () { neuf = true; bx = 1e9; };
    K.vite = function () { tVite = 0.9; };
    K.tourner = function (da, db) { tournA = angle(tournA + da); tournB = borne(tournB + db, -0.5, 1.0); tLache = 0; };
    K.tenir = function (oui) { tient = oui; tLache = 0; };
    K.choc = function (f) { vch -= borne(f, 0, 3.2) * 0.55; };                                             /* m/s : un coup sec vers le bas, puis le ressort ramène */

    /* les buissons du voisinage, et le feuillage bas des arbres : relus tous les trois mètres. BAS : à quelle part de sa hauteur chaque essence commence à être touffue ; au-delà
       de trois mètres et demi du sol, la caméra passe dessous */
    var BAS = [0, 0.34, 0.42, 0.20, 0.26, 0.28, 0.04, 0.20];
    function buissons(x, z) {
      var i, j, k, n, b, L, i0 = floor((x - 9 - S.x0) / 32), i1 = floor((x + 9 - S.x0) / 32), j0 = floor((z - 9 - S.z0) / 32), j1 = floor((z + 9 - S.z0) / 32), dx, dz, r;
      nBu = 0; bx = x; bz = z; if (!S.plantesDe) return;
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        L = S.plantesDe(i, j); if (!L) continue;
        for (k = 0; k < L.n && nBu < 64; k++) {
          b = L.essence[k] < 8 ? BAS[L.essence[k]] * L.h[k] : -1; if (b > 3.5) continue;
          dx = L.x[k] - x; dz = L.z[k] - z; r = L.r[k]; if (dx * dx + dz * dz > (9 + r) * (9 + r) || L.h[k] < 0.5) continue;
          n = nBu * 6; BU[n] = L.x[k]; BU[n + 1] = L.z[k]; BU[n + 2] = r * 0.78; BU[n + 3] = L.y[k] + L.h[k] * 0.92; BU[n + 4] = L.h[k]; BU[n + 5] = b < 0 ? -1e9 : L.y[k] + b; nBu++;
        }
      }
    }
    /* longueur permise, à plat, derrière le pivot, dans la direction (ux, uz) ; te : tangente de la montée du bras */
    function permise(ux, uz, te, L) {
      var i, k, n, t, d, r, s, a, b, t1, R = L; if (!film) return murs(ux, uz, te, L, L);
      n = S.troncs ? S.troncs(px + ux * L / 2, pz + uz * L / 2, L / 2 + 0.6, TR) : 0;
      for (i = 0; i < n; i++) {
        a = TR[i].x - px; b = TR[i].z - pz; t = a * ux + b * uz; if (t < 0.9) continue;
        d = abs(a * uz - b * ux); r = TR[i].r + 0.24; if (d >= r) continue;
        s = t - sqrt(r * r - d * d); if (TR[i].r > 0.15 ? s < R : s < R && t + r + 0.12 > L) R = max(s, 0);      /* un tronc mince entre deux passe ; dans l’œil, non */
      }
      for (i = 0; i < nBu; i++) {
        k = i * 6; a = BU[k] - px; b = BU[k + 1] - pz; r = BU[k + 2]; t = a * ux + b * uz; d = abs(a * uz - b * ux);
        if (a * a + b * b < r * r) { if (BU[k + 5] < -1e8 || t < 0) continue; }                          /* la machine est dans le buisson : elle le traverse */
        if (t < 0.6 || d >= r) continue;
        s = max(0.6, t - sqrt(r * r - d * d)); t1 = t + sqrt(r * r - d * d); if (s >= R || py + te * min(t1, L) > BU[k + 3] && py + te * s > BU[k + 3] - 0.35) continue;
        if (py + te * min(t1, L) < BU[k + 5] - 0.15) continue;                                           /* on passe sous les branches */
        if (t1 < L - 0.5 && BU[k + 4] < 1.3) continue;                                                   /* un buisson bas, loin de l’objectif, ne cache que les roues */
        R = max(s - 0.1, 0);
      }
      return murs(ux, uz, te, L, R);
    }
    function murs(ux, uz, te, L, R) {
      var i, m, c, s, a, b, u, v, uu, vv, r, d, t0, t1, n = S.murs ? S.murs(px + ux * L / 2, pz + uz * L / 2, L / 2 + 0.6, MU) : 0;
      for (i = 0; i < n; i++) {
        m = MU[i]; if (!m) continue; c = m._c !== undefined ? m._c : cos(m.cap * RAD); s = m._s !== undefined ? m._s : sin(m.cap * RAD); a = px - m.x; b = pz - m.z;
        u = a * c + b * s; v = a * s - b * c; uu = ux * c + uz * s; vv = ux * s - uz * c; r = m.l / 2 + 0.3; d = m.L / 2 + 0.3; t0 = 0; t1 = R;
        if (abs(uu) < 1e-6) { if (abs(u) > r) continue; } else { a = (-r - u) / uu; b = (r - u) / uu; t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b)); }
        if (abs(vv) < 1e-6) { if (abs(v) > d) continue; } else { a = (-d - v) / vv; b = (d - v) / vv; t0 = max(t0, min(a, b)); t1 = min(t1, max(a, b)); }
        if (t0 < t1 && t0 > 0.05 && py + te * t0 < nb(m.y1, 1e9) + 0.25) R = max(t0, 0);
      }
      return R;
    }
    /* au bord d’une piste, ce qui passe un instant devant l’œil ne le dérange pas : le bras du spectateur ne raccourcit que pour ne pas se mettre lui-même dans un tronc, un buisson ou derrière un mur */
    function recul(ux, uz, te, L) {
      var l, i, k, a, b, r, n = S.troncs ? S.troncs(px + ux * L * 0.65, pz + uz * L * 0.65, L * 0.4 + 0.8, TR) : 0;
      for (l = murs(ux, uz, te, L, L); l > 2.6 * taille; l -= 0.4) {
        for (i = 0; i < n; i++) { a = TR[i].x - px - ux * l; b = TR[i].z - pz - uz * l; r = TR[i].r + 0.55; if (a * a + b * b < r * r) break; }
        if (i < n) continue;
        for (i = 0; i < nBu; i++) { k = i * 6; a = BU[k] - px - ux * l; b = BU[k + 1] - pz - uz * l; r = 1.28 * BU[k + 2] + 0.25; if (a * a + b * b < r * r && py + te * l < BU[k + 3] + 0.3 && py + te * l > BU[k + 5] - 0.3) break; }
        if (i === nBu) return l;
      }
      return permise(ux, uz, te, L);
    }
    /* le sol, ou l’eau : elle passe trente centimètres plus haut qu’au-dessus de la terre, pour ne pas y tremper à la première vague */
    function sousTerre(x, z) { var h = S.hauteur(x, z, py + 1), e = o.eau ? nb(o.eau(x, z), -1e9) : -1e9; return max(h, e + 0.3); }

    /* Moins de trois mètres devant l’objectif : où mettre le bras ? Tout droit, sinon où l’on est déjà, sinon à vingt degrés, plus haut, à quarante degrés, plus haut encore. Cinq fois
       par seconde, et l’on ne revient tout droit qu’une seconde après que c’est libre. Rend rien : écrit devV et levV, que la vue rejoint en douceur */
    var ESSAIS = [0, 0, 0, 0, 0.35, 0, -0.35, 0, 0, 0.30, 0.70, 0, -0.70, 0, 0, 0.60];
    function voie(A, B, L3) {
      var i, a, b, c, d, m = -1, q = 0, s = devV < 0 ? -1 : 1;
      ESSAIS[2] = devV; ESSAIS[3] = levV; py += hp;
      for (i = 0; i < 16; i += 2) {
        a = A + (i > 2 ? s : 1) * ESSAIS[i]; b = min(1.2, B + ESSAIS[i + 1]); c = bras * cos(b); d = permise(-sin(a), cos(a), tan(b), c);
        if (d >= min(c - 0.01, L3)) { q = i; break; }
        if (d > m + 0.5) { m = d; q = i; }
      }
      py -= hp;
      if (!q && (devV || levV) && !neuf && ++nLibre < 5) return; nLibre = 0;
      a = (q > 2 ? s : 1) * ESSAIS[q]; b = ESSAIS[q + 1]; devV = a; levV = b;
    }

    /* de quel côté se mettre pour voir les roues chercher : là où le sol est le plus tourmenté ; dans un dévers, du côté bas */
    function choisirCote(v, dt) {
      var c = v.cap * RAD, s = sin(c), k = cos(c), w = F.voies[0], i, g0 = 0, d0 = 0, g1, d1, x, z, pg = 0, pd = 0, veut;
      tCote += dt; tRug += dt;
      if (tRug > 0.35) {
        tRug = 0; rugG = rugD = 0;
        for (i = 0; i < 5; i++) {                                                                        /* deux mètres devant l’essieu avant, une trace de chaque côté */
          x = v.x + s * (0.4 + i * 0.45); z = v.z - k * (0.4 + i * 0.45); g1 = S.hauteur(x - k * w, z - s * w, v.y + 0.5); d1 = S.hauteur(x + k * w, z + s * w, v.y + 0.5);
          if (i) { rugG += abs(g1 - g0 - pg); rugD += abs(d1 - d0 - pd); pg = g1 - g0; pd = d1 - d0; } g0 = g1; d0 = d1;
        }
        rugG += 0.05 + 0.6 * abs(v.roues[0].course) + 0.6 * abs(v.roues[2].course); rugD += 0.05 + 0.6 * abs(v.roues[1].course) + 0.6 * abs(v.roues[3].course);
      }
      veut = abs(v.roulis) > 13 ? (v.roulis > 0 ? -1 : 1) : rugG > 1.35 * rugD ? 1 : rugD > 1.35 * rugG ? -1 : cote;      /* cote 1 : l’œil à gauche de la machine */
      tEnvie = veut !== cote ? tEnvie + dt : 0;
      if (tEnvie > 1.2 && tCote > 3.5) { cote = veut; tCote = 0; tEnvie = 0; }
    }

    /* où se mettre pour regarder un ami passer : de côté, là où rien ne le cache, au besoin d’un peu plus haut. Ce bord est bouché, l’autre non : on y passe d’un coup, comme à la télévision, et
       pas plus d’une fois toutes les cinq secondes. Il lui faut quatre fois et demie la largeur de la machine pour la voir en entier (voir voie) */
    function vueDe(b) { var i, d, m = 0; for (i = 0; i < 3; i++) { d = permise(-sin(b), cos(b), 0.2 + 0.32 * i, 6 * taille) - 0.7 * i; if (d > m) m = d; } return m; }
    function choisirBord(cap, dt) {
      var g, d; tBordure += dt; tVise += dt; if (!neuf && tVise < 0.4) return;
      if (neuf || abs(px - bx) + abs(pz - bz) > 3) { tBu = 0; buissons(px, pz); }
      py += 0.6; g = vueDe(cap + 1.2); d = vueDe(cap - 1.2); py -= 0.6;
      if (neuf) { bord = d > g + 0.5 ? -1 : 1; tBordure = tAutre = 0; }
      else { tAutre = (bord > 0 ? g : d) < 3.6 * taille && (bord > 0 ? d - g : g - d) > 1.4 ? tAutre + tVise : 0; if (tAutre > 0.7 && tBordure > 5) { bord = -bord; tBordure = tAutre = 0; neuf = true; } }
      tVise = 0;
    }

    K.maj = function (dt, v, m, decor) {
      var vit = v.vitesse, a = abs(vit), cap = v.cap * RAD, couche = v.retourne > 0.6, w = K.remorque, rem, pilote, vue, x, y, z, k, t, om, but, e0, q0, l0, f0, p0, r0, h0, a0, tau, ux, uz, L, te, need, rl;
      /* ---- quelle vue */
      tBasc += dt; pat = glisse(pat, max(v.roues[0].patine, v.roues[1].patine, v.roues[2].patine, v.roues[3].patine), dt, 0.3);
      /* dans son œil, la vue sort dès qu’on n’y voit plus rien. Il est tombé : son œil roule par terre avec lui ; ou la machine est sur le toit. Elle ne rentre qu’une fois, lui en selle, elle posée depuis une seconde.
         Une marche arrière de plus d’une demi-seconde se conduit aussi de derrière, jusqu’à ce que la boîte quitte « R » : tourner la tête mettrait la direction à l’envers de l’image, et le dossier du buggy boucherait tout */
      if (couche || v.pilote && v.pilote.ejecte) tSort = 1; else if (neuf) tSort = 0; else if (v.auSol > 1 && abs(v.roulis) < 50) tSort = max(0, tSort - dt);
      if (K.nom === 'pilote') { couche = tSort > 0; tRec = !v.boite || v.boite.rapport !== 'R' ? 0 : vit < -0.4 ? tRec + dt : tRec; }
      if (K.nom === 'poursuite') {
        /* au ras des roues quand il y a quelque chose à y voir : au pas en courte, une roue qui patine, un gué. Une seconde pour se décider, trois au moins avant de changer d’avis */
        if (a < 1.7 && v.boite.gamme === 'L' || a < 2 && pat > 0.35 || a < 4 && v.eau.profondeur > 0.25) tAuto = min(1.2, tAuto + dt);
        else if (a > 2.7 && !(a < 5 && v.eau.profondeur > 0.12) || v.boite.gamme !== 'L' && pat < 0.2 && v.eau.profondeur < 0.12) tAuto = max(0, tAuto - 2 * dt);
        if (basse ? tAuto <= 0 && tBasc > 3 : tAuto >= 1.2 && tBasc > 3) { basse = !basse; tBasc = 0; }
        vue = basse && !w ? 'franchir' : 'poursuite';
      } else vue = K.nom === 'pilote' && tRec > 0.6 ? 'poursuite' : K.nom;
      if (v.pilote && v.pilote.apied > 0.3) vue = 'franchir';                         /* il est descendu pousser : on le regarde faire */
      if (couche && !film) vue = 'couche'; if (film) vue = 'film';
      K.vue = vue; pilote = vue === 'pilote' || film === 'essai'; tFilm += dt; tVite = max(0, tVite - dt); rem = !!w && (vue === 'poursuite' || film === 'fin');

      /* ---- le pivot, la pente qui vient, l’accélération */
      t = vue === 'franchir' ? -0.3 : 0; av = neuf ? t : glisse(av, t, dt, 0.35); auMonde(v, 0, 0.5, av, PT); px = PT.x; pz = PT.z; y = PT.y - 0.5;
      if (neuf) { py = y; vy = 0; ch = vch = 0; pente = v.tangage; acc = 0; haus = 0; court = 1; vPrec = vit; rCap = 0; oy = 1e9; }
      else {
        t = v.auSol ? 0.15 : 0.08; k = exp(-dt / t); py += vy * dt; e0 = y - py; py += (1 - k * k) * e0; if (dt > 0) vy += (1 - k) * (1 - k) * e0 / dt; py = borne(py, y - 0.45, y + 0.45);
        acc = glisse(acc, dt > 0 ? borne((vit - vPrec) / dt, -9, 9) : 0, dt, 0.35); vPrec = vit;
      }
      x = sin(cap); z = -cos(cap); t = atan((relief(S, v.x + x * 9, v.z + z * 9, v.y) - relief(S, v.x - x * 3, v.z - z * 3, v.y)) / 12) * DEG;
      pente = glisse(pente, couche ? 0 : 0.6 * borne(v.tangage, -50, 50) + 0.4 * t, dt, 0.5);
      if (vue === 'franchir') choisirCote(v, dt);
      /* une machine en remorque : le pivot va vers elle, aux deux cinquièmes du câble */
      x = rem ? 0.42 * (w.x - v.x) : 0; z = rem ? 0.42 * (w.z - v.z) : 0; y = rem ? borne(0.42 * (w.y - v.y), -2.5, 2.5) : 0; if (neuf) { rx = x; ry = y; rz = z; } else { rx = glisse(rx, x, dt, 0.45); ry = glisse(ry, y, dt, 0.45); rz = glisse(rz, z, dt, 0.45); }
      px += rx; pz += rz;

      /* ---- les cibles de chaque vue : hauteur du bras, longueur, champ, regard, penchée, hauteur du pivot */
      p0 = pente * RAD; q0 = 0; tau = 0.35; om = 3.2 + 1.8 * lisse(3, 14, a);
      if (vue === 'franchir') { a0 = cap + cote * 34 * RAD; e0 = 0.17; q0 = -0.55 * p0; l0 = 3.95 * taille; f0 = 52; r0 = (p0 > 0 ? 0.65 : 0.40) * p0 - 0.10; h0 = 0.55; rl = 0.15; om = 2.8; }
      else if (vue === 'couche') { a0 = az; e0 = 0.42; l0 = 6 * taille; f0 = 52; r0 = 0; h0 = 0.5; rl = 0; tau = 0.8; }
      else if (vue === 'film' && film === 'spectateur') {                                                 /* elle le suit de côté, sans se presser : on voit les roues travailler, et la porte qui vient */
        choisirBord(cap, dt); t = lisse(3, 12, a); a0 = cap + bord * (1.2 - 0.45 * t); e0 = 0.17; l0 = (6.4 + 1.6 * t) * taille; f0 = 46 + 6 * t; r0 = 0.25 * p0 - 0.04; h0 = 0.6; rl = 0; tau = 0.8; om = 1.25 + 0.9 * t;
      } else if (vue === 'film') {
        a0 = film === 'fin' ? az + 0.24 * 2 / 2.2 : cap + (film === 'depart' ? 2.35 + 0.05 * tFilm : 2.2); e0 = film === 'fin' ? 0.20 : 0.15; l0 = (film !== 'fin' ? 6.3 : K.carton ? 5.9 : 5.0) * taille; f0 = 46; r0 = 0; h0 = 0.62; rl = 0; tau = 0.9; om = 2.2;
      } else {
        t = vit > 0 ? angle(atan2(v.v.x, -v.v.z) - cap) : 0; a0 = cap + borne(0.75 * lisse(1.2, 5, vit) * t, -0.6, 0.6);
        e0 = vit < -0.5 ? 0.46 : 0.37; q0 = -(p0 > 0 ? 0.45 : 0.90) * p0; l0 = (4.2 + 1.0 * lisse(3, 22, a) + (vit < -0.5 ? 0.6 : 0)) * taille + borne(0.06 * acc, -0.5, 0.5); f0 = 58 + 12 * lisse(2, 24, a); r0 = 0.62 * p0 - 0.05; h0 = 0.85; rl = 0.25;
      }
      if (rem) {                                                                                         /* de plus loin, de plus haut, de trois quarts : les deux machines, et le câble entre elles */
        if (!coteR) coteR = angle(az - cap) < 0 ? -1 : 1;
        t = sqrt((w.x - v.x) * (w.x - v.x) + (w.z - v.z) * (w.z - v.z)); l0 = 6.2 + 0.42 * borne(t, 4, 15); q0 = -0.5 * max(0, p0); if (vue === 'film') e0 = 0.34; else { a0 = cap + coteR * 0.5; e0 = 0.44; f0 = 58; r0 = 0.5 * p0 - 0.02; }
      } else coteR = 0;
      if (tVite > 0 && vue !== 'film' && vue !== 'couche') { om = 11; tau = 0.11; }                       /* les gaz ouverts pendant le film du départ : derrière elle, tout de suite */

      /* ---- l’azimut : un ressort amorti juste ce qu’il faut, qui devine la moitié du virage */
      if (neuf) { az = a0; vaz = 0; cible0 = a0; plat = e0; el = e0 + q0; bras = l0; fov = f0; reg = r0; hp = h0; pen = rl * v.roulis * RAD; }
      if (dt > 0) { rCap = glisse(rCap, borne(angle(a0 - cible0) / dt, -2.5, 2.5), dt, 0.16); cible0 = a0; }
      but = vue === 'film' || vue === 'couche' ? a0 : a0 + 1.1 * rCap / om; x = angle(az - but); t = (vaz + om * x) * dt; k = exp(-om * dt); az = angle(but + (x + t) * k); vaz = (vaz - om * t) * k;
      plat = glisse(plat, e0, dt, tau); el = glisse(el, e0 + q0, dt, tau); bras = glisse(bras, l0, dt, tau); fov = glisse(fov, f0, dt, tau); reg = glisse(reg, r0, dt, tau); hp = glisse(hp, h0, dt, tau); pen = glisse(pen, rl * borne(v.roulis, -60, 60) * RAD, dt, 0.22);

      /* ---- le doigt sur l’image : on regarde où l’on veut ; lâché, le regard revient en douceur, dès que l’on roule */
      tLache = tient ? 0 : tLache + dt; if (tLache > 1.6 && (a > 0.6 || tLache > 5)) { tournA = glisse(tournA, 0, dt, 0.5); tournB = glisse(tournB, 0, dt, 0.5); }

      /* ---- les chocs */
      t = 2 * PI * 3.2; vch += (-t * t * ch - 2 * 0.35 * t * vch) * dt; ch = borne(ch + vch * dt, -0.12, 0.12);

      /* ---- le bras, dehors */
      kp = vers(kp, pilote ? 1 : 0, dt / 0.45); if (neuf) kp = pilote ? 1 : 0;
      var A = az + tournA, B = borne(el + tournB, -0.45, 1.25);
      if (kp < 1) {
        tBu += dt; if (film && (tBu > 0.5 || abs(px - bx) + abs(pz - bz) > 3)) { tBu = 0; buissons(px, pz); }
        tVoie += dt; if (tient || abs(tournA) + abs(tournB) > 0.05) devV = levV = 0; else if (neuf || tVoie > 0.2) { tVoie = 0; voie(A, B, film === 'spectateur' ? 4.5 * taille : rem ? 6 : 3); }
        if (neuf) { dev = devV; lev = levV; } else { dev = glisse(dev, devV, dt, 0.35); lev = glisse(lev, levV, dt, 0.35); } A += dev; B = min(1.25, B + lev);
        py += ry; ux = -sin(A); uz = cos(A); y = py + hp; L = bras * cos(B); te = tan(B); need = -1;
        /* couchée, elle est basse : la moindre bosse la cacherait ; on regarde le sol tous les soixante-dix centimètres, et l’objectif reste à hauteur de genou */
        l0 = vue === 'couche' ? 8 : 3; for (k = 1; k <= l0; k++) { t = L * (l0 > 3 ? k / 8 : k === 1 ? 0.4 : k === 2 ? 0.72 : 1); x = atan2(sousTerre(px + ux * t, pz + uz * t) + (l0 > 3 ? 0.25 + 0.07 * k : k === 1 ? 0.30 : k === 2 ? 0.42 : 0.55) - y, t); if (x > need) need = x; }
        t = min(1.15, max(0, need - B)); haus = neuf ? t : glisse(haus, t, dt, t > haus ? 0.06 : 0.55); B += haus;
        L = bras * cos(B); te = tan(B); py += hp;
        if (film !== 'spectateur') t = permise(ux, uz, te, L); else { t = recul(ux, uz, te, L); px += 0.35 * v.v.x; pz += 0.35 * v.v.z; t = min(t, recul(ux, uz, te, L)); px -= 0.35 * v.v.x; pz -= 0.35 * v.v.z; }
        t /= L; py -= hp; t = max(t, min(1, 1.9 * taille / L)); court = neuf ? t : glisse(court, t, dt, t > court ? 0.7 : film === 'spectateur' ? 0.18 : 0.07); L *= court;
        x = px + ux * L; z = pz + uz * L; y = max(y + te * L, sousTerre(x, z) + 0.32) + ch;
        V1.set(x, y, z);
        py -= ry; t = reg - K.assis * (plat + tournB + haus + lev);
        /* la machine reste au-dessus du bloc des chiffres : dans une forte pente, le regard descend juste assez pour que le bas des roues, du côté de l’objectif, n’y entre pas */
        kBas = vers(kBas, vue === 'film' || vue === 'couche' || rem ? 0 : 1, dt / 0.6); if (neuf) kBas = vue === 'film' ? 0 : 1;
        if (kBas > 0) {
          x = cos(A - cap); k = borne(pente, -45, 45) * RAD; l0 = F.essieux[1] + 0.1; r0 = abs(x) * l0 * cos(k) - x * 0.5 * sin(k) + sqrt(1 - x * x) * F.gabarit.L / 2; e0 = py - x * l0 * sin(k) + 0.5 * (1 - cos(k));
          t += kBas * lisse(0.55, 0.85, court) * min(0, atan((2 * K.bas - 1.04) * tan(fov * RAD / 2)) - atan2(y - e0, max(0.6, L - r0)) - t);
        }
        E1.set(borne(t + ch * 0.25, -1.35, 0.9), -A, -pen); Q1.setFromEuler(E1);
      }

      /* ---- l’œil du pilote : la tête suit le corps, mais n’encaisse que les deux cinquièmes du tangage ; le regard, lui, se lève aussi avec la pente qui vient : sans cela, dans une côte, on ne verrait que le porte-bagages. Il tombe : la vue s’en va d’où sa tête était, sans la suivre jusque dans la terre */
      if (kp > 0 && (pilote || !couche)) {
        if (!(m && repere(m, 'oeil', v, PT))) { PT.x = 0; PT.y = F.assise.y + 0.72; PT.z = F.assise.z - 0.16; }
        auMonde(v, PT.x, PT.y + K.oeil[0], PT.z + K.oeil[1], PT);
        if (oy > 1e8) { oy = PT.y; ovy = 0; }
        k = exp(-dt / 0.07); oy += ovy * dt; t = PT.y - oy; oy += (1 - k * k) * t; if (dt > 0) ovy += (1 - k) * (1 - k) * t / dt; oy = borne(oy, PT.y - 0.05, PT.y + 0.05);
        V2.set(PT.x, max(oy, sousTerre(PT.x, PT.z) + 0.35), PT.z); lat = glisse(lat, o.direction ? o.direction() : 0, dt, 0.35);      /* au pas, il tourne la tête jusqu’à 29° vers l’intérieur du virage : une épingle se voit en entier ; en vitesse, 9° */
        assis = glisse(assis, 0.10 * lisse(0.25, 0.9, v.pilote ? nb(+v.pilote.debout, 0) : 0), dt, 0.3);      /* debout, il baisse un peu les yeux : assez pour garder ses mains, sans perdre la piste */
        E1.set((0.4 * v.tangage + K.suit * pente) * RAD - K.oeil[2] - (film === 'essai' ? F.genre === 'buggy' ? 0.09 : 0.26 : 0) - assis - tournB * 0.9, -(cap + (0.16 + 0.34 * lisse(0.3, 1.5, vit) * (1 - lisse(3, 9, vit))) * lat + tournA), -0.5 * v.roulis * RAD); Q2.setFromEuler(E1);
      }
      if (kp <= 0) { cam.position.copy(V1); cam.quaternion.copy(Q1); t = fov; } else if (kp >= 1) { cam.position.copy(V2); cam.quaternion.copy(Q2); t = K.oeil[3]; } else { k = kp * kp * (3 - 2 * kp); cam.position.lerpVectors(V1, V2, k); cam.position.y = max(cam.position.y, sousTerre(cam.position.x, cam.position.z) + 0.32); cam.quaternion.slerpQuaternions(Q1, Q2, k); t = fov + (K.oeil[3] - fov) * k; }
      /* ni casque ni dos tant que l’objectif est dans sa tête ; dès qu’il en sort (25 cm ; à moins, le casque serait coupé), le pilote est entier : de derrière, on verrait sa veste vide. K.tete : la machine dont le pilote
         a ôté son casque ; on le lui rend, même si l’on en regarde déjà une autre */
      m = kp > 0 && m && m.vue && cam.position.distanceToSquared(V2) < 0.0625 ? m : null; K.casque = !!m;
      if (m !== K.tete) { if (K.tete) K.tete.vue('dehors'); if (m) m.vue('pilote'); K.tete = m; }
      E1.setFromQuaternion(cam.quaternion); K.azimut = -E1.y; K.tourne = tournA;

      /* ---- l’objectif */
      k = decor && decor.precision ? decor.precision(cam.position.y - S.base(cam.position.x, cam.position.z), false) : null; x = kp > 0.4 ? K.oeil[4] : min(k ? k.proche : 0.15, 0.15); y = k ? k.loin : 60000;
      if (abs(cam.fov - t) > 0.02 || abs(cam.near - x) > 0.004 || abs(cam.far - y) > 0.02 * y) { cam.fov = t; cam.near = x; cam.far = y; cam.updateProjectionMatrix(); }
      /* avant le départ et à l’arrivée, le carton est à droite : la machine se tient au milieu de ce qui reste */
      t = glisse(K.decale, vue === 'film' && (film === 'depart' || K.carton) ? 0.5 - K.libre / 2 : 0, dt, 0.35); if (neuf) t = film === 'depart' ? 0.5 - K.libre / 2 : 0; if (t < 0.002) t = 0;
      if (t !== K.decale) { K.decale = t; x = cam.aspect; if (t) cam.setViewOffset(x, 1, t * x, 0, x, 1); else cam.clearViewOffset(); }      /* setViewOffset change aussi les proportions : on lui rend les vraies */
      cam.updateMatrixWorld(); neuf = false;
    };
    K.enPilote = function () { return kp > 0.55; };
    return K;
  }

  /* ================================================================== 7. le treuil */
  /*
   * L’ancre se propose toute seule : un véhicule à tirer, un tronc, un gros rocher, devant (60° de chaque côté), à portée du câble (15 m sur ces machines). On touche : c’est
   * accroché. On tient : il enroule. On lâche : il tient. Un appui bref : on décroche. Le câble est un tube de treize anneaux, qui pend quand il est mou et se pose par terre.
   */
  function creerTreuil(o) {
    var S = o.sol, F = o.F, U = F.treuil, QP = GG.sim.quadPhysique, T = { ancre: null }, PORTE = { y: 0.5, z: -0.9, cable: 0 }, A = { x: 0, y: 0, z: 0, r: 0, tx: 0, tz: 0, vehicule: null, genre: '' }, B = { x: 0, y: 0, z: 0 }, P = { x: 0, y: 0, z: 0 }, TR = [], tCherche = 0, tVu = 0, propose = false, tT = 0;
    var N = 12, C = 5, pos = new Float32Array((N + 1) * C * 3), nor = new Float32Array((N + 1) * C * 3), idx = [], i, k;
    for (i = 0; i < N; i++) for (k = 0; k < C; k++) { var a = i * C + k, b = i * C + (k + 1) % C; idx.push(a, a + C, b, b, a + C, b + C); }
    var geo = new THREE.BufferGeometry(), aP = new THREE.BufferAttribute(pos, 3), aN = new THREE.BufferAttribute(nor, 3); aP.setUsage(THREE.DynamicDrawUsage); aN.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', aP); geo.setAttribute('normal', aN); geo.setIndex(idx);
    var mat = o.habiller(new THREE.MeshStandardMaterial({ color: 0x6f7472, roughness: 0.55, metalness: 0.35 })), sangleM = o.habiller(new THREE.MeshStandardMaterial({ color: 0xd8791e, roughness: 0.85, metalness: 0 }));
    var cable = new THREE.Mesh(geo, mat), sangleG = new THREE.TorusGeometry(1, 0.05, 5, 16), sangle = new THREE.Mesh(sangleG, sangleM), crocG = new THREE.TorusGeometry(0.045, 0.014, 5, 10), croc = new THREE.Mesh(crocG, sangleM), G = new THREE.Group();
    sangleG.rotateX(PI / 2); cable.frustumCulled = false; cable.castShadow = true; G.add(cable, sangle, croc); o.scene.add(G);
    G.visible = false; T.groupe = G;

    function note(x, y, z, r, bonus, genre, w, tx, tz) {
      var dx = x - B.x, dy = y - B.y, dz = z - B.z, d = sqrt(dx * dx + dy * dy + dz * dz), c = o.v.cap * RAD, u = dx * sin(c) - dz * cos(c), l = dx * cos(c) + dz * sin(c), al = abs(atan2(l, u)), n;
      if (d < 1.4 || d > U.cable - 0.4 || al > (w ? 1.3 : 1.05)) return;
      n = bonus + al * 1.1 + abs(d - 9) / 9;
      if (n < T.note) { T.note = n; A.x = x; A.y = y; A.z = z; A.r = r; A.vehicule = w; A.genre = genre; A.tx = tx; A.tz = tz; }
    }
    function chercher(v) {
      if (!U) return false;
      var n, q, j, L, t, d, l = o.autres(), M = o.ancres ? o.ancres() : null;
      auMonde(v, 0, U.y, U.z, B); T.note = 1e9;
      if (M) for (q = 0; q < M.length; q++) note(M[q].x, M[q].y, M[q].z, 0, -4, 'ancre', null, 0, 0);
      for (q = 1; q < l.length; q++) if (l[q].v && l[q].role !== 'fantome' && (l[q].role !== 'ami' || l[q].qui && l[q].v.present > 0.9)) note(l[q].v.x, l[q].v.y + 0.4, l[q].v.z, 0, -3, 'vehicule', l[q].v, 0, 0);
      c0 = v.cap * RAD; n = S.troncs ? S.troncs(B.x + sin(c0) * 7, B.z - cos(c0) * 7, 9, TR) : 0;
      for (q = 0; q < n; q++) { t = TR[q]; if (t.r < 0.055) continue; d = sqrt((t.x - B.x) * (t.x - B.x) + (t.z - B.z) * (t.z - B.z)) || 1; note(t.x + (B.x - t.x) / d * (t.r + 0.02), S.base(t.x, t.z) + 0.48, t.z + (B.z - t.z) / d * (t.r + 0.02), t.r, 6 * max(0, 0.13 - t.r), 'tronc', null, t.x, t.z); }
      if (S.rochesDe) for (q = -1; q <= 1; q++) for (j = -1; j <= 1; j++) {
        var ci = floor((B.x + q * 13 - S.x0) / 32), cj = floor((B.z + j * 13 - S.z0) / 32); if (q && ci === floor((B.x - S.x0) / 32) || j && cj === floor((B.z - S.z0) / 32)) continue;
        L = S.rochesDe(ci, cj); if (L) for (i = 0; i < L.length; i++) { t = L[i]; if (t.a > 0.95 && t.b > 0.45 && abs(t.x - B.x) < 15 && abs(t.z - B.z) < 15) note(t.x, t.y + t.b * 0.6, t.z, t.a / 2, 0.7, 'rocher', null, 0, 0); }
      }
      return T.note < 1e8;
    }
    var c0 = 0;
    T.pris = function () { return !!o.v.treuil; };
    /* proposé seulement quand il sert : planté pour de bon, conseillé, ou parce que la mission le demande. Au clavier et à la manette, toujours */
    T.peut = function () { return propose; }; T.propose = T.peut;
    T.appui = function () {
      if (!U) return true; if (o.v.treuil) return false;
      if ((T.ancre || chercher(o.v) && (T.ancre = A)) && (o.accrocher ? o.accrocher(o.v, A) : QP.accrocher(o.v, A.vehicule ? { vehicule: A.vehicule } : { x: A.x, y: A.y, z: A.z }))) { o.H.obei(/accrocher/); o.H.toast(o.premier && o.premier() ? 'Tenez pour enrouler, touchez pour décrocher' : 'Accroché\u00a0: tenez pour enrouler', 'geste'); vibre('medium'); if (o.surPrise) o.surPrise(A); }
      else { o.refuse(); o.H.toast('Rien à quoi s’accrocher ici', 'refus'); vibre('warning'); }
      return true;
    };
    T.lacher = function () { if (!o.v.treuil) return; if (o.decrocher) o.decrocher(o.v); else QP.decrocher(o.v); o.H.toast('Décroché', 'geste'); vibre('light'); if (o.surPrise) o.surPrise(null); };

    T.maj = function (dt) {
      var v = o.v, w = U || PORTE, a = abs(v.vitesse), t = v.treuil, j, l, s, d, x, y, z, ux, uy, uz, nx, nz, bx, by, bz, r, f, c, h;
      tT += dt;
      if (!t) {
        G.visible = false; tCherche -= dt;
        if (tCherche <= 0) { tCherche = 0.5; T.ancre = a < 2.6 && !v.retourne && chercher(v) ? A : null; }
        s = !!T.ancre && (v.conseil === 'treuil' || o.voulu && o.voulu(A) || o.plante && o.plante());
        tVu = s ? min(0.6, tVu + dt) : max(-0.8, tVu - dt); if (tVu >= 0.3) propose = true; else if (tVu <= -0.5) propose = false;
        /* le câble d’un autre : celui que l’on dépanne l’a accroché à notre attelage ; celui d’un ami, le mien d’abord s’il me tient */
        l = o.tireur ? o.tireur() : null; if (l) { v = l.v; t = v.treuil; w = l.F.treuil || PORTE; }
        l = o.autres(); for (i = 1; i < l.length && !t; i++) if (l[i].v && l[i].v.treuil && l[i].role !== 'fantome') { v = l[i].v; t = v.treuil; w = l[i].F.treuil || PORTE; }
        if (!t) return;
      } else propose = true;
      /* le câble : droit s’il tire, en chaînette s’il pend ; posé par terre plutôt que dessous */
      auMonde(v, 0, w.y, w.z, B); G.visible = true; G.position.set(v.x, v.y, v.z);
      x = t.x - B.x; y = t.y - B.y; z = t.z - B.z; d = sqrt(x * x + y * y + z * z) || 1; ux = x / d; uy = y / d; uz = z / d; nx = -uz; nz = ux; l = sqrt(nx * nx + nz * nz) || 1; nx /= l; nz /= l; bx = uy * nz; by = uz * nx - ux * nz; bz = -uy * nx;
      s = min(1.6, sqrt(max(0, 0.375 * d * ((t.cable || d) - d)))); f = t.force || 0; if (f > 60) s = 0.03 * exp(-f / 900); h = f > 60 ? 0.004 * min(1, f / 3000) : 0;
      for (i = 0; i <= N; i++) {
        r = i / N; c = 4 * r * (1 - r); P.x = B.x + x * r + nx * h * sin(tT * 90 + i) * c; P.y = B.y + y * r - s * c; P.z = B.z + z * r + nz * h * sin(tT * 90 + i) * c;
        if (s > 0.05 && i && i < N) { l = S.hauteur(P.x, P.z, P.y + 0.3) + 0.015; if (P.y < l) P.y = l; }
        for (k = 0; k < C; k++) { j = (i * C + k) * 3; l = k / C * 2 * PI; c = cos(l); r = sin(l); nor[j] = nx * c + bx * r; nor[j + 1] = by * r; nor[j + 2] = nz * c + bz * r; pos[j] = P.x - v.x + nor[j] * 0.006; pos[j + 1] = P.y - v.y + nor[j + 1] * 0.006; pos[j + 2] = P.z - v.z + nor[j + 2] * 0.006; r = i / N; }
      }
      aP.needsUpdate = aN.needsUpdate = true;
      croc.position.set(t.x - v.x, t.y - v.y, t.z - v.z);
      sangle.visible = v === o.v && A.genre === 'tronc'; if (sangle.visible) { sangle.position.set(A.tx - v.x, A.y - v.y, A.tz - v.z); sangle.scale.set(A.r + 0.012, 1, A.r + 0.012); }
    };
    T.montrerTout = function () { G.visible = sangle.visible = true; G.position.set(o.v.x, o.v.y, o.v.z); };
    T.detruire = function () { o.scene.remove(G); geo.dispose(); sangleG.dispose(); crocG.dispose(); mat.dispose(); sangleM.dispose(); };
    return T;
  }

  /* ================================================================== 8. ce que la mission pose sur le terrain */
  function toile(l, h) { var c = document.createElement('canvas'); c.width = l; c.height = h; return c; }
  function texture(c) { var t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t; }

  /*
   * Les fanions : deux piquets souples plantés dans la terre, un pennon chacun. À droite, l’orange, en pointe ; à gauche, le blanc rayé de bleu, en queue d’hirondelle : on sait
   * dans quel sens passer sans lire, même sans distinguer les couleurs. La porte à prendre se dresse plus haut, et grandit au loin ; les suivantes sont plus basses ; une porte
   * passée amène ses couleurs ; un piquet touché se couche. Les zones d’arrêt : quatre petits fanions jaunes à damier. Le vent est celui du ciel.
   */
  function creerFanions(o) {
    var MAX = 28, G = { groupe: new THREE.Group() }, c = toile(512, 256), g = c.getContext('2d'), i, k, UT = { value: 0 }, UV = { value: new THREE.Vector3(1, 0.5, 0) }, tex, mat, maillages = [], cle = '', M4 = new THREE.Matrix4();
    /* à gauche, des barres penchées, blanches sur bleu ; à droite, des chevrons noirs sur orange : on les distingue par la forme autant que par la couleur */
    function bande(x, fond, trait, sens) {
      g.save(); g.beginPath(); g.rect(x, 0, 64, 128); g.clip(); g.fillStyle = fond; g.fillRect(x, 0, 64, 128); g.strokeStyle = trait; g.lineWidth = sens ? 17 : 21;
      for (i = -1; i < 4; i++) { g.beginPath(); if (sens) { g.moveTo(x + 6 + i * 30, -6); g.lineTo(x + 34 + i * 30, 64); g.lineTo(x + 6 + i * 30, 134); } else { g.moveTo(x - 20, 14 + i * 58); g.lineTo(x + 84, -48 + i * 58); } g.stroke(); } g.restore();
    }
    g.scale(2, 2); bande(64, '#1c62c0', '#f6f8f9', 0); bande(128, '#ff6a13', '#2a1204', 1);
    g.fillStyle = '#f5f5ee'; g.fillRect(0, 0, 64, 128); g.fillStyle = '#e8591a'; for (i = 0; i < 4; i++) g.fillRect(0, i * 32 + 6, 64, 11);
    g.fillStyle = '#ffd21f'; g.fillRect(192, 0, 64, 128); g.fillStyle = '#1b1b1b'; for (i = 0; i < 4; i++) for (k = 0; k < 4; k++) if ((i + k) % 2) g.fillRect(192 + i * 16, k * 32, 16, 32);
    tex = texture(c); tex.generateMipmaps = true;

    /* un piquet et son pennon ; celui de la porte à prendre devient une oriflamme de trois mètres et demi ; souple : distance au piquet (m), 0 pour le piquet lui-même */
    function modele(sorte) {
      var P = [], N = [], T = [], X = [], I = [], a, b, n, y, r, u, v, W = sorte === 2 ? 0.40 : 0.66, H = sorte === 2 ? 1.25 : 2.35, h0 = sorte === 2 ? 0.80 : 1.42, h1 = H - 0.04;
      for (a = 0; a <= 6; a++) for (b = 0; b <= 5; b++) { y = H * a / 6; r = 0.017 - 0.009 * a / 6; u = b / 5 * 2 * PI; P.push(cos(u) * r, y, sin(u) * r); N.push(cos(u), 0, sin(u)); T.push(0.02 + 0.2 * b / 5, y / 2.35); X.push(0); }
      for (a = 0; a < 6; a++) for (b = 0; b < 5; b++) { n = a * 6 + b; I.push(n, n + 6, n + 1, n + 1, n + 6, n + 7); }
      n = P.length / 3;
      for (a = 0; a <= 4; a++) for (b = 0; b <= 8; b++) {
        v = a / 4; r = 1 - abs(2 * v - 1); u = b / 8 * W * (sorte === 0 ? 1 - 0.34 * r : sorte === 1 ? 0.10 + 1.18 * r : 1);
        P.push(u, h0 + (h1 - h0) * v, 0); N.push((h1 - h0) * (1 - v), 0, 1);      /* normale.x : distance au haut du pennon, pour l’allonger */ T.push((sorte + 1) * 0.25 + 0.01 + 0.23 * b / 8, v); X.push(0.012 + u);
      }
      for (a = 0; a < 4; a++) for (b = 0; b < 8; b++) { r = n + a * 9 + b; I.push(r, r + 1, r + 9, r + 1, r + 10, r + 9); }
      var q = new THREE.InstancedBufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); q.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); q.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); q.setAttribute('souple', new THREE.Float32BufferAttribute(X, 1)); q.setIndex(I);
      q.setAttribute('aFan', new THREE.InstancedBufferAttribute(new Float32Array(MAX * 4), 4));
      return q;
    }
    mat = new THREE.MeshLambertMaterial({ map: tex, side: THREE.DoubleSide });
    mat.onBeforeCompile = function (sh) {
      sh.uniforms.uFT = UT; sh.uniforms.uFV = UV;
      sh.vertexShader = 'attribute float souple; attribute vec4 aFan; uniform float uFT; uniform vec3 uFV; varying float vFan;\n' + sh.vertexShader
        .replace('#include <beginnormal_vertex>', [
          'float fE = aFan.x, fPhi = aFan.y, fH = position.y, fU = position.x, fGros;',
          'vec3 fPied = ( modelMatrix * instanceMatrix * vec4( 0.0, 0.0, 0.0, 1.0 ) ).xyz; float fD = distance( fPied, cameraPosition );',
          'float fPro = step( 0.5, fE ) * step( fE, 1.5 ), fPas = step( 1.5, fE ) * step( fE, 2.5 ), fTou = step( 2.5, fE );',
          'fGros = aFan.w * ( 0.86 + 0.64 * fPro ) * ( 1.0 + ( 0.35 + 0.85 * fPro ) * smoothstep( 30.0, 280.0, fD ) ); if ( souple > 0.0 ) fH -= 0.80 * normal.x * fPro;',
          'fGros *= smoothstep( 0.8, 2.0, distance( fPied.xz, cameraPosition.xz ) );',      /* celui que l’objectif va traverser se replie : sinon, un ruban barre toute l’image */
          'float fA = atan( uFV.z, uFV.x ) + 0.30 * sin( uFT * 0.9 + fPhi ) + 0.12 * sin( uFT * 2.3 + fPhi * 2.0 ), fF = uFV.y * ( 0.8 + 0.2 * sin( uFT * 1.7 + fPhi ) );',
          'vec3 fDir = vec3( cos( fA ), 0.0, sin( fA ) ), fCo = vec3( - fDir.z, 0.0, fDir.x );',
          'float fO = 7.5 * fU - uFT * ( 5.0 + 5.0 * fF ) + fPhi, fAmp = 0.17 * fU * ( 0.45 + fF ), fPente = 0.17 * ( 0.45 + fF ) * ( sin( fO ) + fU * 7.5 * cos( fO ) );',
          'vec3 objectNormal = souple > 0.0 ? normalize( fCo - fDir * fPente ) : normal;'].join('\n'))
        .replace('#include <begin_vertex>', [
          'vec3 transformed;',
          'if ( souple > 0.0 ) {',
          '  float fL = 1.0 - 0.45 * fPas; transformed = fDir * fU * fL * ( 0.80 + 0.20 * fF ) + fCo * fAmp * sin( fO ); transformed.y = fH - fPas * 0.72 - fU * ( 0.62 - 0.52 * fF ) * fL;',
          '} else transformed = vec3( position.x * ( 1.0 + fD * 0.022 ), fH, position.z * ( 1.0 + fD * 0.022 ) );',
          'transformed += fDir * ( 0.20 * fF * fH * fH / 5.5 );',
          'if ( fTou > 0.5 ) { float fB = 1.12; vec3 fV = vec3( cos( aFan.z ), 0.0, sin( aFan.z ) ); float fY = transformed.y; transformed.y = fY * cos( fB ) + 0.03; transformed += fV * fY * sin( fB ); }',
          'transformed *= fGros; vFan = fPro * 1.0 + fPas * 2.0;'].join('\n'));
      sh.fragmentShader = 'varying float vFan;\n' + sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n  diffuseColor.rgb = vFan > 1.5 ? mix( diffuseColor.rgb, vec3( 0.30 ), 0.55 ) : diffuseColor.rgb * ( vFan > 0.5 ? 1.0 : 0.74 );');
    };
    mat = o.habiller(mat);
    for (k = 0; k < 3; k++) { var gm = modele(k), im = new THREE.InstancedMesh(gm, mat, MAX); im.frustumCulled = false; im.count = 0; im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); G.groupe.add(im); maillages.push(im); }
    o.scene.add(G.groupe);

    var n = [0, 0, 0], qui = null, ETAT = { avenir: 0, prochaine: 1, passee: 2, manquee: 2, touchee: 3 };
    function plante(sorte, x, y, z, e, taille, penche) {
      var m = maillages[sorte], q = n[sorte], a = m.geometry.attributes.aFan; if (q >= MAX) return;
      M4.makeTranslation(x - G.groupe.position.x, y - 0.12 - G.groupe.position.y, z - G.groupe.position.z); m.setMatrixAt(q, M4); a.setXYZW(q, e, (x * 1.7 + z * 2.3) % 6.28, penche || 0, taille || 1); n[sorte] = q + 1;
    }
    /* ne garde que l’utile : ce que l’on vient de passer, la suite sur une dizaine de passages ; refait seulement quand quelque chose change */
    G.regler = function (M) {
      var P = M && M.passages || M && (M.portes || []).concat(M.zones || []) || [], q = M && M.passage || 0, s, p, a, t = '';
      for (s = max(0, q - 2); s < min(P.length, q + 11); s++) t += s + P[s].etat;
      if (t === cle && M === qui) return; cle = t; qui = M; n[0] = n[1] = n[2] = 0;                       /* en balade, chaque franchissement a les siens, et ils se replantent selon le côté d’où l’on vient */
      if (P.length) { p = P[min(q, P.length - 1)]; G.groupe.position.set(p.x, p.y, p.z); G.groupe.updateMatrixWorld(true); }
      for (s = max(0, q - 2); s < min(P.length, q + 11); s++) {
        p = P[s]; a = p.etat === 'touchee' ? 3 : s === q && M.etat !== 'gagne' ? 1 : nb(ETAT[p.etat], 0);
        if (p.a && p.b) { plante(0, p.a.x, p.a.y, p.a.z, a, 1, (p.cap - 90) * RAD); plante(1, p.b.x, p.b.y, p.b.z, a, 1, (p.cap - 90) * RAD); }
        else for (i = 0; i < 4; i++) { t = (p.cap + 45 + i * 90) * RAD; k = p.rayon || 4; plante(2, p.x + sin(t) * k, o.sol.hauteur(p.x + sin(t) * k, p.z - cos(t) * k, p.y + 1), p.z - cos(t) * k, a, 1, 0); }
      }
      for (k = 0; k < 3; k++) { maillages[k].count = n[k]; maillages[k].visible = n[k] > 0; maillages[k].instanceMatrix.needsUpdate = maillages[k].geometry.attributes.aFan.needsUpdate = true; }
    };
    G.vent = function (de, force) { var a = (nb(de, 300) + 180) * RAD; UV.value.set(sin(a), borne(0.28 + nb(force, 3) / 9, 0.3, 1), -cos(a)); };
    G.maj = function (dt) { UT.value = (UT.value + dt) % 6283; };
    G.montrerTout = function (x, y, z) { cle = '?'; n[0] = n[1] = n[2] = 0; G.groupe.position.set(x, y, z); for (k = 0; k < 3; k++) { plante(k, x, y, z, 1, 1, 0); maillages[k].count = 1; maillages[k].visible = true; } };
    G.vider = function () { cle = ''; for (k = 0; k < 3; k++) { maillages[k].count = 0; maillages[k].visible = false; } };
    G.vider();
    G.detruire = function () { o.scene.remove(G.groupe); maillages.forEach(function (m) { m.geometry.dispose(); m.dispose(); }); mat.dispose(); tex.dispose(); };
    return G;
  }

  /* ---------- ce que l’on porte : bottes de foin, auge d’eau, bidons, bornes ; sur le porte-bagages, ou par terre quand c’est tombé. Le colis, lui, est dans le sac du pilote : rien à poser ---------- */
  var PLATEAUX = {                                                                                      /* dessus des porte-bagages, dans le repère du véhicule : arrière, puis avant */
    sanglier: [[0, 0.90, 0.70], [0, 0.90, -0.70]], grillon: [[0, 0.80, 0.60], [0, 0.80, -0.62]], sauterelle: [[0, 0.80, 0.56], [0, 0.80, 0.56]], tarasque: [[0, 0.93, 1.02], [0, 0.93, 1.02], [0.64, 0.60, 0.39]]
  };                                                                                                    /* en troisième, le bac d’eau qui tient dans la benne : entre ses nervures, et sous les tubes de la cage */
  /*
   * Ôter une pièce faite pour (§ 6.5 : la roue de secours). Elle suit d’ordinaire la caisse ; on lui fait suivre la dernière place de la table, toujours vide : douze zéros, donc un
   * seul point, et rien à dessiner, ni de près, ni de loin, ni dans l’ombre. Rend de quoi la remettre : la table des pièces sert à toutes les machines du même nom.
   */
  function oter(m, nom) {
    var t = m && m.interne, i = t && t.mec && t.mec.rang ? t.mec.rang[nom] : -1, vide = t && t.X ? t.X.length / 12 - 1 : -1, la;
    if (!(i >= 0) || !(vide >= t.mec.n)) return null;
    la = t.mec.par[i]; t.mec.par[i] = vide; return function () { t.mec.par[i] = la; };
  }
  /* l’établi : des caisses et des sangles réunies en une seule géométrie, donc un seul appel ; la couleur est dans les sommets */
  function etabli() {
    var pos = [], nor = [], uv = [], col = [], idx = [], E = { idx: idx };
    E.sommet = function (px, py, pz, nx, ny, nz, u, v, R, V, L) { pos.push(px, py, pz); nor.push(nx, ny, nz); uv.push(u, v); col.push(R, V, L); return pos.length / 3 - 1; };
    E.caisse = function (L, H, l, x, y, z, R, V, B) {
      var q = new THREE.BoxGeometry(L, H, l), P = q.attributes.position, N = q.attributes.normal, X = q.index.array, b = pos.length / 3, i;
      for (i = 0; i < P.count; i++) E.sommet(P.getX(i) + x, P.getY(i) + y, P.getZ(i) + z, N.getX(i), N.getY(i), N.getZ(i), 0.5, 0.5, R, V, B);
      for (i = 0; i < X.length; i++) idx.push(X[i] + b); q.dispose();
    };
    /* une sangle plate le long des points p ; w : sa demi-largeur, en travers ; elle regarde du côté de w × avance */
    E.sangle = function (p, wx, wy, wz, R, V, B, u, v) {
      var i, n = p.length / 3, a, b, tx, ty, tz, x, y, z, d, l = -1, h;
      for (i = 0; i < n; i++) {
        a = max(0, i - 1) * 3; b = min(n - 1, i + 1) * 3; tx = p[b] - p[a]; ty = p[b + 1] - p[a + 1]; tz = p[b + 2] - p[a + 2]; x = wy * tz - wz * ty; y = wz * tx - wx * tz; z = wx * ty - wy * tx; d = sqrt(x * x + y * y + z * z) || 1; x /= d; y /= d; z /= d;
        h = E.sommet(p[i * 3] - wx, p[i * 3 + 1] - wy, p[i * 3 + 2] - wz, x, y, z, u, v, R, V, B); E.sommet(p[i * 3] + wx, p[i * 3 + 1] + wy, p[i * 3 + 2] + wz, x, y, z, u, v, R, V, B);
        if (l >= 0) idx.push(l, l + 1, h, h, l + 1, h + 1); l = h;
      }
    };
    E.finir = function () { var B = new THREE.BufferGeometry(), F = THREE.Float32BufferAttribute; B.setAttribute('position', new F(pos, 3)); B.setAttribute('normal', new F(nor, 3)); B.setAttribute('uv', new F(uv, 2)); B.setAttribute('color', new F(col, 3)); B.setIndex(idx); return B; };
    return E;
  }
  /*
   * Une petite botte : huit galettes de paille tassées par deux ficelles dans la longueur. Les arêtes sont rondes, chaque galette dépasse un peu, l’ombre se tient entre elles
   * et dessous, et des brins sortent de partout : c’est ce bord ébouriffé qui dit « foin » à l’œil, plus que la couleur. Un seul maillage, une seule matière.
   */
  function botte(g) {
    var a = 0.42, b = 0.175, c = 0.22, r = 0.045, B = new THREE.BoxGeometry(2 * a, 2 * b, 2 * c, 16, 5, 6), P = B.attributes.position, N = B.attributes.normal, X = B.index.array, E = etabli(), sommet = E.sommet, idx = E.idx, i, k, t, x, y, z, dx, dy, dz, d, q, w, l, h, f;
    function rang(j) { var u = sin(j * 127.1 + 3.7) * 43758.5453; return u - floor(u); }
    /* la toile : des tiges en tous sens, serrées ; elle se répète tous les 42 cm */
    g.fillStyle = '#8d7443'; g.fillRect(0, 0, 256, 256); g.lineCap = 'round';
    for (i = 0; i < 2600; i++) {
      x = Math.random() * 256; y = Math.random() * 256; t = (Math.random() - 0.5) * 1.5; l = 12 + Math.random() * 40; dx = sin(t) * l; dy = cos(t) * l; k = Math.random();
      g.strokeStyle = i < 700 ? (k < 0.5 ? '#6b5329' : '#83683a') : k < 0.22 ? '#a4874c' : k < 0.55 ? '#c6a862' : k < 0.86 ? '#d9c07e' : '#efdca4'; g.lineWidth = 0.8 + Math.random() * 1.1;
      for (q = -1; q < 2; q++) for (w = -1; w < 2; w++) if (x + q * 256 > -60 && x + q * 256 < 316 && y + w * 256 > -60 && y + w * 256 < 316) { g.beginPath(); g.moveTo(x + q * 256, y + w * 256); g.lineTo(x + q * 256 + dx, y + w * 256 + dy); g.stroke(); }
    }
    g.fillStyle = '#e8d49a'; g.fillRect(0, 0, 4, 4);                                                    /* un coin uni : la ficelle le lit, et le teinte */
    for (i = 0; i < P.count; i++) {
      x = P.getX(i); y = P.getY(i); z = P.getZ(i); k = rond((x + a) / (2 * a) * 16); t = k >> 1; h = (k & 1) === 0 && k > 0 && k < 16; if (k > 0 && k < 16) x += (rang(k + 31) - 0.5) * 0.034;
      dx = x - borne(x, r - a, a - r); dy = y - borne(y, r - b, b - r); dz = z - borne(z, r - c, c - r); d = sqrt(dx * dx + dy * dy + dz * dz); x += dx * (r / d - 1); y += dy * (r / d - 1); z += dz * (r / d - 1); dx /= d; dy /= d; dz /= d;
      w = h ? -0.002 - 0.011 * rang(k + 50) : (rang(t + (dy > 0.5 ? 20 : dz > 0.5 ? 40 : dz < -0.5 ? 60 : 80)) - 0.4) * 0.022 + (rang(i) - 0.5) * 0.008; if (abs(abs(P.getZ(i)) - 0.147) < 0.02 && abs(dz) < 0.5) w -= 0.014;
      x += dx * w; y += dy * w; z += dz * w;
      q = (h ? 0.90 - 0.45 * rang(k + 50) : 1) * (0.62 + 0.38 * borne((y + b) / (1.3 * b), 0, 1)) * (0.90 + 0.18 * rang(t * 3 + 7));
      sommet(x, y, z, dx, dy, dz, (abs(N.getX(i)) > 0.5 ? P.getZ(i) : P.getX(i)) / 0.42 + rang(t) * 0.7, (abs(N.getY(i)) > 0.5 ? P.getZ(i) : P.getY(i)) / 0.42 + rang(t + 9), q, q, q);
    }
    for (i = 0; i < X.length; i++) idx.push(X[i]);
    B.dispose();
    /* les deux ficelles : un ruban de six millimètres qui fait le tour dans la longueur */
    for (k = -1; k < 2; k += 2) {
      f = [];
      for (i = 0; i <= 28; i++) {
        t = i % 28; q = t < 7 ? 0 : t < 14 ? 1 : t < 21 ? 2 : 3; w = (t % 7) / 7; x = q === 0 ? -a + 2 * a * w : q === 1 ? a : q === 2 ? a - 2 * a * w : -a; y = q === 0 ? b : q === 1 ? b - 2 * b * w : q === 2 ? -b : -b + 2 * b * w;
        dx = x - borne(x, r - a, a - r); dy = y - borne(y, r - b, b - r); d = (r + 0.004) / sqrt(dx * dx + dy * dy) - 1; f.push(x + dx * d, y + dy * d, k * 0.147);
      }
      E.sangle(f, 0, 0, 0.005, 1.05, 0.36, 0.17, 0.006, 0.994);
    }
    /* les brins : des triangles minces, vus des deux côtés */
    for (i = 0; i < 150; i++) {
      t = rang(i + 200); q = t < 0.34 ? 0 : t < 0.60 ? 1 : t < 0.86 ? 2 : t < 0.93 ? 3 : 4; x = (rang(i * 3 + 1) * 2 - 1) * a; y = (rang(i * 3 + 2) * 2 - 1) * b; z = (rang(i * 3 + 3) * 2 - 1) * c; dx = dy = dz = 0;
      if (rang(i + 900) < 0.55) { if (q === 0) z = z < 0 ? -c : c; else if (q < 3) y = b; else z = z < 0 ? -c : c; }                                              /* surtout aux arêtes : c’est là que cela se voit */
      if (q === 0) { y = b - 0.01; dy = 1; } else if (q === 1) { z = c - 0.01; dz = 1; } else if (q === 2) { z = 0.01 - c; dz = -1; } else if (q === 3) { x = a - 0.01; dx = 1; } else { x = 0.01 - a; dx = -1; }
      l = 0.035 + 0.06 * rang(i + 400); h = l * (rang(i + 500) - 0.5) * 2.2; w = l * (rang(i + 600) - 0.5) * 2.2; t = l * (0.25 + 0.5 * rang(i + 700)); d = 0.8 + 0.5 * rang(i + 800);
      k = sommet(x, y, z, dx, dy, dz, 0.006, 0.994, d * 0.95, d * 0.86, d * 0.62); sommet(x + (dx ? 0 : 0.004), y + (dx ? 0.004 : 0), z, dx, dy, dz, 0.006, 0.994, d * 0.95, d * 0.86, d * 0.62);
      sommet(x + (dx ? dx * t : h), y + (dy ? t : (dx ? h : w) - 0.012), z + (dz ? dz * t : w), dx, dy, dz, 0.006, 0.994, d, d * 0.93, d * 0.72); idx.push(k, k + 1, k + 2, k, k + 2, k + 1);
    }
    return E.finir();
  }
  /* l’auge : tôle galvanisée, bord roulé, nervures ; ouverte, on voit l’eau vivre */
  function auge(L, l, H) {
    var E = etabli(), i, k, x, t = 0.62, b = 0.70;
    E.caisse(L, 0.015, l, 0, 0.008, 0, 0.30, 0.32, 0.33);
    for (k = -1; k < 2; k += 2) {
      E.caisse(L + 0.02, H, 0.012, 0, H / 2, k * (l / 2 + 0.006), t, t, t); E.caisse(0.012, H, l, k * (L / 2 + 0.006), H / 2, 0, t, t, t);
      E.caisse(L + 0.075, 0.028, 0.034, 0, H, k * (l / 2 + 0.018), b, b, b); E.caisse(0.034, 0.028, l + 0.004, k * (L / 2 + 0.018), H, 0, b, b, b);
      for (i = 0; i < 4; i++) { x = (i - 1.5) / 4; E.caisse(0.030, H - 0.03, 0.012, x * L, H / 2 - 0.01, k * (l / 2 + 0.017), 0.52, 0.52, 0.52); E.caisse(0.012, H - 0.03, 0.030, k * (L / 2 + 0.017), H / 2 - 0.01, x * l, 0.52, 0.52, 0.52); }
    }
    return E.finir();
  }
  function creerCharge(o, C, def) {
    if (!/^(foin|eau|bidons|bornes)$/.test(C.genre)) return null;
    var G = new THREE.Group(), jet = [], K = { groupe: G }, PL = PLATEAUX[o.F_id] || PLATEAUX.sanglier, m = o.modele, r = { x: 0, y: 0, z: 0 }, ar = PL[0], av = PL[1], bac = def && def.bac || C.bac, n = max(1, rond(C.plein || C.n || 1)), M4 = new THREE.Matrix4(), M5 = new THREE.Matrix4(), QQ = new THREE.Quaternion(), VV = new THREE.Vector3(), V3 = new THREE.Vector3(1, 1, 1), im = null, eau = null, remets = null, c, g, i, k, t, places = [], restent = -1, tEau = 0;
    if (C.genre === 'eau' && PL[2] && repere(m, 'plateau', o.v, r)) { ar = [r.x, r.y, r.z]; remets = oter(m, 'secours'); } else if (repere(m, 'porteBagagesAr', o.v, r) || repere(m, 'plateau', o.v, r) || repere(m, 'charge', o.v, r)) ar = [r.x, r.y, r.z]; if (repere(m, 'porteBagagesAv', o.v, r)) av = [r.x, r.y, r.z];
    function garde(x) { jet.push(x); return x; }
    function mat(p) { return garde(o.habiller(new THREE.MeshStandardMaterial(p))); }
    if (C.genre === 'eau') {
      var T = remets && PL[2], L = T ? T[0] : bac && bac.L || 0.8, l = T ? T[1] : bac && bac.l || 0.6, H = T ? T[2] : min(0.5, (bac && bac.max || 120) / 1000 / (L * l)), cuve = new THREE.Mesh(garde(auge(L, l, H)), mat({ color: 0xc4cbcc, roughness: 0.46, metalness: 0.45, vertexColors: true })); cuve.castShadow = cuve.receiveShadow = true; G.add(cuve);
      eau = new THREE.Mesh(garde(new THREE.PlaneGeometry(L, l, 10, 10)), mat({ color: 0x2a4a48, roughness: 0.05, metalness: 0, envMapIntensity: 1.4 })); eau.geometry.rotateX(-PI / 2); eau.geometry.attributes.position.setUsage(THREE.DynamicDrawUsage); eau.geometry.attributes.normal.setUsage(THREE.DynamicDrawUsage); eau.frustumCulled = false; G.add(eau); K.h = H; K.max = bac && bac.max || C.plein;
    } else {
      i = C.genre === 'foin' ? 256 : 128; c = toile(i, i); g = c.getContext('2d');
      if (C.genre === 'foin') {
        places = [[ar[0], ar[1] + 0.18, ar[2]], [ar[0], ar[1] + 0.53, ar[2] + 0.02], [av[0], av[1] + 0.18, av[2]], [ar[0], ar[1] + 0.88, ar[2]], [av[0], av[1] + 0.5, av[2]]]; k = botte(g);
      } else if (C.genre === 'bidons') { g.fillStyle = '#466b3a'; g.fillRect(0, 0, 128, 128); g.strokeStyle = '#2c4725'; g.lineWidth = 6; g.strokeRect(16, 16, 96, 96); g.beginPath(); g.moveTo(16, 16); g.lineTo(112, 112); g.moveTo(112, 16); g.lineTo(16, 112); g.stroke(); k = new THREE.BoxGeometry(0.17, 0.46, 0.34); for (i = 0; i < n; i++) places.push([ar[0] + ((i % 4) - (min(n, 4) - 1) / 2) * 0.2, ar[1] + 0.23, ar[2] + (i > 3 ? -0.36 : 0)]); }
      else if (C.genre === 'bornes') { g.fillStyle = '#ecebe4'; g.fillRect(0, 0, 128, 128); g.fillStyle = '#d8a21a'; g.fillRect(0, 88, 128, 40); k = new THREE.BoxGeometry(0.13, 0.62, 0.13); for (i = 0; i < n; i++) places.push([ar[0] + ((i % 4) - (min(n, 4) - 1) / 2) * 0.17, ar[1] + 0.08 + 0.15 * floor(i / 4), ar[2]]); }
      n = min(n, places.length); t = garde(texture(c)); if (C.genre === 'foin') t.wrapS = t.wrapT = THREE.RepeatWrapping;
      im = new THREE.InstancedMesh(garde(k), mat({ map: t, roughness: 0.92, metalness: 0, vertexColors: C.genre === 'foin' }), n); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; jet.push(im); G.add(im);
    }
    o.scene.add(G);
    K.maj = function (v, dt) {
      var q, d, n1 = rond(C.n), t;
      G.position.set(v.x, v.y, v.z); QQ.set(v.q.x, v.q.y, v.q.z, v.q.w);
      if (im) {
        for (q = 0; q < n; q++) {
          if (q < n1) { VV.set(places[q][0], places[q][1], places[q][2]).applyQuaternion(QQ); M4.compose(VV, QQ, V3); if (C.genre === 'bornes') { M5.makeRotationX(PI / 2 - 0.08); M4.multiply(M5); } else if (C.genre === 'foin') { M5.makeRotationY((q & 1 ? PI : 0) + (q - 1) * 0.022); M4.multiply(M5); } im.setMatrixAt(q, M4); }
          else if (C.tombees && C.tombees[n - 1 - q]) { t = C.tombees[n - 1 - q]; if (t.y === undefined) t.y = o.sol.hauteur(t.x, t.z, v.y + 1); M4.makeRotationY(-t.cap * RAD); M4.setPosition(t.x - v.x, t.y + 0.16 - v.y, t.z - v.z); im.setMatrixAt(q, M4); } else { M4.makeScale(0, 0, 0); im.setMatrixAt(q, M4); }
        }
        im.instanceMatrix.needsUpdate = true; restent = n1;
      } else {
        G.quaternion.copy(QQ); VV.set(ar[0], ar[1], ar[2]).applyQuaternion(QQ); G.position.add(VV);
        if (eau) {                                                                                      /* la surface penche, clapote un peu quand on est secoué, et lèche le bord sans jamais passer au travers */
          d = borne(C.n / K.max, 0.02, 1) * K.h - 0.005; tEau = (tEau + nb(dt, 0) * (8 + min(12, abs(nb(v.vitesse, 0)) * 2))) % 628.3; var P = eau.geometry.attributes.position, N = eau.geometry.attributes.normal, X = P.array, Y = N.array, px = C.penche ? borne(nb(C.penche.x, 0), -0.7, 0.7) : 0, pz = C.penche ? borne(nb(C.penche.z, 0), -0.7, 0.7) : 0, w = 0.0015 + min(0.006, abs(nb(v.vitesse, 0)) * 0.0012), u;
          for (q = 0; q < X.length; q += 3) {
            u = X[q] * 13 + tEau * 0.9; t = X[q + 2] * 17 - tEau * 0.7; X[q + 1] = borne(d + X[q] * px + X[q + 2] * pz + w * (sin(u) + cos(t)), 0.02, K.h + 0.004); Y[q] = -px - 13 * w * cos(u); Y[q + 1] = 1; Y[q + 2] = -pz + 17 * w * sin(t); u = 1 / sqrt(1 + Y[q] * Y[q] + Y[q + 2] * Y[q + 2]); Y[q] *= u; Y[q + 1] = u; Y[q + 2] *= u;
          }
          P.needsUpdate = N.needsUpdate = true;
        }
      }
    };
    K.recharge = function (x) { C = x; };                                                                 /* on recommence : la même charge, remise à neuf */
    K.detruire = function () { if (remets) remets(); o.scene.remove(G); jet.forEach(function (x) { if (x.dispose) x.dispose(); }); };
    return K;
  }

  /* ---------- le fantôme : son meilleur passage, ou celui d’un ami ---------- */
  /*
   * Huit lettres par relevé, cinq relevés par seconde : place à huit centimètres, cap à sept dixièmes de degré, hauteur au-dessus du sol au centimètre. Passé 580 secondes,
   * un relevé sur deux s’en va : la chaîne ne dépasse jamais 24 000 lettres (§ 8.1).
   */
  var LETTRES = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_', IDS = ['sanglier', 'grillon', 'sauterelle', 'tarasque'];
  function enregistreur(S, id) {
    var L = new Float32Array(2950 * 4), n = 0, pas = 0.2, t = 0, R = {};
    function range(v) { L[n * 4] = v.x - S.x0; L[n * 4 + 1] = v.z - S.z0; L[n * 4 + 2] = v.cap; L[n * 4 + 3] = v.y - relief(S, v.x, v.z, v.y); n++; }
    R.maj = function (v, dt) {
      var i, k; t += dt;
      while (t >= pas) { t -= pas; if (n >= 2950) { for (i = 0; i * 2 < n; i++) for (k = 0; k < 4; k++) L[i * 4 + k] = L[i * 8 + k]; n = i; pas *= 2; } range(v); }
    };
    R.neuf = function (v) { n = 0; t = 0; pas = 0.2; if (v) range(v); };
    R.texte = function () {
      var s = 'F1' + LETTRES[max(0, IDS.indexOf(id))] + LETTRES[rond(pas / 0.2) & 63], i, k, x, z, c, h, q;
      for (i = 0; i < n; i++) {
        x = borne(rond(L[i * 4] * 12.8), 0, 32767); z = borne(rond(L[i * 4 + 1] * 12.8), 0, 32767); c = rond(((L[i * 4 + 2] % 360 + 360) % 360) / 360 * 512) & 511; h = borne(rond((L[i * 4 + 3] + 0.5) * 80), 0, 511);
        q = [x >> 9, (x >> 3) & 63, (x & 7) << 3 | z >> 12, (z >> 6) & 63, z & 63, c >> 3, (c & 7) << 3 | h >> 6, h & 63]; for (k = 0; k < 8; k++) s += LETTRES[q[k]];
      }
      return s;
    };
    return R;
  }
  function lireFantome(S, s) {
    if (typeof s !== 'string' || s.length < 12 || s.length > 24010 || s.slice(0, 2) !== 'F1') return null;
    var id = IDS[LETTRES.indexOf(s.charAt(2))], pas = 0.2 * LETTRES.indexOf(s.charAt(3)), n = floor((s.length - 4) / 8), L = new Float32Array(n * 4), i, k, q = [], x, z;
    if (!id || !(pas > 0) || n < 2) return null;
    for (i = 0; i < n; i++) {
      for (k = 0; k < 8; k++) { q[k] = LETTRES.indexOf(s.charAt(4 + i * 8 + k)); if (q[k] < 0) return null; }
      x = q[0] << 9 | q[1] << 3 | q[2] >> 3; z = (q[2] & 7) << 12 | q[3] << 6 | q[4]; L[i * 4] = S.x0 + x / 12.8; L[i * 4 + 1] = S.z0 + z / 12.8; L[i * 4 + 2] = (q[5] << 3 | q[6] >> 3) * 360 / 512; L[i * 4 + 3] = ((q[6] & 7) << 6 | q[7]) / 80 - 0.5;
    }
    return { id: id, pas: pas, n: n, L: L, duree: (n - 1) * pas };
  }
  /* rejoue : remplit w (une machine à la forme du § 5) à l’instant t ; faux quand c’est fini */
  var HR = [0, 0, 0, 0];
  function rejouer(S, f, t, w, dt) {
    var i = floor(t / f.pas), u = t / f.pas - i, L = f.L, a, b, F = GG.sim.quadPhysique.VEHICULES[f.id], c, s, k, x, z, h = HR, dx, dz, n, q = w.q, X, Y, Z, l;
    if (i >= f.n - 1 || i < 0) return false;
    a = i * 4; b = a + 4; dx = L[b] - L[a]; dz = L[b + 1] - L[a + 1]; w.x = L[a] + dx * u; w.z = L[a + 1] + dz * u; w.cap = (L[a + 2] + (((L[b + 2] - L[a + 2]) % 360 + 540) % 360 - 180) * u + 360) % 360; n = L[a + 3] + (L[b + 3] - L[a + 3]) * u; w.vitesse = sqrt(dx * dx + dz * dz) / f.pas;
    c = cos(w.cap * RAD); s = sin(w.cap * RAD); w.y = relief(S, w.x, w.z, w.y) + n; w.v.x = dx / f.pas; w.v.z = dz / f.pas;
    for (k = 0; k < 4; k++) { x = (k & 1 ? 1 : -1) * F.voies[k >> 1]; z = F.essieux[k >> 1]; h[k] = relief(S, w.x + x * c - z * s, w.z + x * s + z * c, w.y) + n; }
    /* l’assiette : celle du sol sous ses quatre roues */
    Y = (h[1] + h[3] - h[0] - h[2]) / 2 / (F.voies[0] + F.voies[1]); X = (h[0] + h[1] - h[2] - h[3]) / 2 / (F.essieux[1] - F.essieux[0]); Y = atan(Y); X = atan(X); w.tangage = X * DEG; w.roulis = -Y * DEG;
    Z = -w.cap * RAD / 2; x = X / 2; z = Y / 2; dx = sin(x); dz = sin(z); X = cos(x); Y = cos(z); l = sin(Z); k = cos(Z);
    q.x = dx * k * Y + X * l * dz; q.y = X * l * Y - dx * k * dz; q.z = X * k * dz - dx * l * Y; q.w = X * k * Y + dx * l * dz;
    for (k = 0; k < 4; k++) { x = w.roues[k]; auMonde(w, (k & 1 ? 1 : -1) * F.voies[k >> 1], F.axe[k >> 1], F.essieux[k >> 1], x); x.angle += w.vitesse * dt / F.rayon[k >> 1]; }
    return true;
  }

  /* ================================================================== 9. les panneaux : départ, pause, carte, bilan */
  function panneau(e, classe, html, actions) {
    var d = document.createElement('div'), arme = false, second = null, tSecond = -9;
    d.className = 'sim-panneau qj-panneau ' + classe; d.setAttribute('role', 'dialog'); d.innerHTML = html;
    /* le doigt qui vient d’appuyer sur « Pause » se relève sur le panneau tout juste ouvert : on n’écoute que les appuis commencés ici (ou au clavier, detail = 0) */
    function lequel(ev) { var b = ev.target && ev.target.closest ? ev.target.closest('[data-a]') : null; return b && !b.disabled ? b : null; }
    function fait(b) { tape(); actions(b.getAttribute('data-a'), b); }
    d.addEventListener('pointerdown', function (ev) { arme = true; second = ev.isPrimary === false ? { id: ev.pointerId, b: lequel(ev) } : null; });
    d.addEventListener('click', function (ev) { var b = lequel(ev); if (!b || !arme && ev.detail !== 0 || heure() - tSecond < 0.5) return; fait(b); });
    /* l’autre pouce est resté posé, sur les gaz par exemple : le téléphone ne fait alors pas de « clic » pour ce doigt-ci. C’est son lever qui compte */
    d.addEventListener('pointerup', function (ev) { var q = second, b = q && q.id === ev.pointerId ? q.b : null; second = null; if (b && lequel(ev) === b) { tSecond = heure(); fait(b); } });
    e.el.appendChild(d);
    var h = d.querySelector('h2, .tx'); d.setAttribute('aria-label', h && h.textContent || 'Panneau'); d.setAttribute('aria-modal', 'true'); d.tabIndex = -1; d.style.outline = 'none'; d.focus({ preventScroll: true });
    return { el: d, fermer: function () { if (d.parentNode) d.parentNode.removeChild(d); } };
  }
  function bouton(a, texte, genre) { return '<button type="button" class="sim-btn ' + (genre || '') + '" data-a="' + a + '">' + texte + '</button>'; }
  function segments(nom, titre, choix, actuel) {
    return '<div class="qj-regle"><span>' + titre + '</span><div class="qj-seg" role="group" aria-label="' + titre + '">' + choix.map(function (c) { return '<button type="button" data-a="' + nom + ':' + c[0] + '" aria-pressed="' + (c[0] === actuel) + '" class="' + (c[0] === actuel ? 'on' : '') + '">' + c[1] + '</button>'; }).join('') + '</div></div>';
  }
  /* pause : une étoile déjà perdue s’y reconnaît sans lire ; au bilan d’une mission perdue, elles le seraient toutes */
  function objectifs(l, valeurs, pause) { return '<ul class="qj-obj">' + l.map(function (q, i) { var t = typeof q === 'string' ? q : q.texte, non = pause && q.tenu === false; return '<li class="' + (q.tenu === true ? 'ok' : non ? 'non' : '') + '"><i aria-hidden="true">★</i><span>' + esc(t) + '</span>' + (non ? '<em>\u00a0: étoile perdue</em>' : '') + (valeurs && valeurs[i] ? '<b>' + esc(valeurs[i]) + '</b>' : '') + '</li>'; }).join('') + '</ul>'; }

  /*
   * Avant de partir. L’histoire et les étoiles sont sur la fiche du menu, le conseil du moniteur sur le rideau : ici, les commandes dont cette mission-là a besoin, trois au plus,
   * avec le dessin de leur bouton. On part en touchant n’importe où ; dès le deuxième essai, on part sans carton.
   */
  var PEDALES = picto('<rect x="4.500" y="3" width="6" height="18" rx="2"/><rect x="13.500" y="3" width="6" height="18" rx="2"/><path d="M13.500 13h6v6a2 2 0 0 1-2 2h-2a2 2 0 0 1-2-2z" fill="currentColor" stroke="none"/>');
  function gestes(g) {
    var M = g.M, F = g.F, l = [], t = '';
    if (M) M.etapes.forEach(function (e) { t += ' ' + e.texte; }); if (g.fiche) t += ' ' + (g.fiche.conseil || '');
    if (F.motrices === '4' && (/4RM|2RM|quatre roues|bloqu/i.test(t) || M && (M.genre === 'trial' || M.genre === 'franchir'))) l.push([PICTOS.mode, '2RM, 4RM, BLOC', 'un toucher pour changer, tenu pour revenir en 2RM']);
    if (F.boite.gammeL > 1 && F.boite.genre === 'variateur' && /courte|longue/i.test(t)) l.push(['<b>L</b>', 'Longue ou courte', 'seulement à l’arrêt\u00a0; la courte pousse fort et retient en descente']);
    if (F.treuil && /treuil/i.test(t)) l.push([PICTOS.treuil, 'Treuil', 'un toucher accroche, tenu il enroule, un toucher décroche']);
    l.push([PEDALES, 'Pédales', 'plus le pouce est haut, plus elles poussent\u00a0; à l’arrêt, frein tenu\u00a0: marche arrière']);
    if (l.length < 3) l.push([picto('<rect x="3" y="7" width="18" height="12.500" rx="3"/><path d="M8 7l1.500-2.500h5L16 7"/><circle cx="12" cy="13.200" r="3.600"/>'), 'Vue', 'trois caméras\u00a0; glissez sur l’image pour regarder autour']);
    return '<ul class="qj-gestes">' + l.slice(0, 3).map(function (q) { return '<li><i aria-hidden="true">' + q[0] + '</i><span><b>' + q[1] + '</b>\u00a0: ' + q[2] + '</span></li>'; }).join('') + '</ul>';
  }
  function htmlDepart(g, tour) {
    var f = g.fiche || {}, haut = tour ? 'Au tour ' + deNom(tour.nom) + (tour.sur > 1 ? ' · passage ' + tour.rang + ' sur ' + tour.sur : '') : f.lieu || g.lieu || '';
    return '<div class="qj-carte qj-depart" data-a="partir"><div class="corps sim-defile"><small>' + esc(haut) + '</small><h2>' + esc(f.nom || g.titre) + '</h2>' + (g.etoilesTemps ? '<p class="battre">' + esc(g.etoilesTemps) + '</p>' : '') + gestes(g) + '</div>' + bouton('partir', 'C’est parti', 'jeu') + '</div>';
  }

  function htmlPause(g, mot) {
    var X = g.ens, route = !X || g.phase === 'route', R = g.R, M = g.M, F = g.F, f = g.fiche, l = !X && M && M.objectifs && M.objectifs.length > 1 ? M.objectifs : [], manuel = F.boite.genre === 'rapports' && R.aide !== 'assiste';
    var tete = '<small>' + esc(mot || (X ? X.titre() : f ? f.lieu || 'Pause' : 'Sortie libre')) + '</small><h2>' + esc(f ? f.nom : (X ? (g.lieu || '').replace(/^Vers (le |la |les |l’)?/, '') : g.lieu) || 'Pause') + '</h2>', note = '<p class="qj-note" role="status"></p>';
    return '<div class="qj-carte qj-pause' + (X ? ' plusieurs' : '') + '"><div class="sim-defile">' + (X ? '<div class="qj-tete"><div>' + tete + '</div>' + (g.carte ? bouton('carte', 'La carte') : '') + '</div>' + note + X.gens() : tete + (l.length ? objectifs(l, null, true) : '') + (g.balade ? '<p>' + esc(g.balade.resume()) + '</p>' : '') + note + (g.carte ? bouton('carte', 'Voir la carte') : '')) + '</div><div class="sim-defile">' +
      segments('commande', 'Direction', [['incliner', 'En inclinant'], ['doigt', 'Au doigt']], R.inclinaison ? 'incliner' : 'doigt') +
      segments('sonore', 'Sons', [['1', 'Forts'], ['0.5', 'Doux'], ['0', 'Coupés']], String(R.son <= 0 ? 0 : R.son < 0.75 ? 0.5 : 1)) +
      segments('aide', 'Conduite', [['assiste', 'Assistée'], ['normal', 'Normale'], ['realiste', 'Réaliste']], R.aide) +
      (manuel ? segments('boite', 'Boîte', [['auto', 'Automatique'], ['manuelle', 'Manuelle']], R.boite) : '') +
      segments('vue', 'Vue', [['poursuite', 'Poursuite'], ['franchir', 'Les roues'], ['pilote', 'Pilote']], g.K.nom) +
      segments('sensibilite', 'Guidon', [['0.75', 'Doux'], ['1', 'Normal'], ['1.3', 'Vif']], String(R.sensibilite <= 0.85 ? 0.75 : R.sensibilite >= 1.2 ? 1.3 : 1)) +
      segments('gaucher', 'Pédales', [['non', 'À droite'], ['oui', 'À gauche']], R.gaucher ? 'oui' : 'non') +
      '</div><div class="bas">' + bouton('reprendre', 'Reprendre', 'jeu') + (!route ? '' : g.libre ? bouton('passage', 'Me dégager') : M && M.passage > 0 ? bouton('passage', 'Dernière porte') : '') + (X ? X.boutonTour() : '') + (g.tour || X && !g.libre ? '' : bouton('recommencer', g.libre ? 'Au départ' : 'Recommencer')) + bouton('quitter', X && !X.seul ? 'Au salon' : 'Quitter') + '</div></div>';
  }

  /* ---------- la prise en main : la vraie machine, par les yeux du pilote ; le guidon et les mains suivent le téléphone. À droite, à gauche, et c’est tout ---------- */
  var TELEPHONE = '<svg viewBox="-34 -22 68 44" aria-hidden="true"><rect x="-31" y="-16" width="62" height="32" rx="6.5" fill="#0c1319" stroke="#fff" stroke-width="2.6"/><rect x="-26.5" y="-12" width="53" height="24" rx="3" fill="#6d5a3e"/><path d="M-26.5 -1 -12-7 2-2 14-8 26.5-3V9a3 3 0 0 1-3 3h-47a3 3 0 0 1-3-3z" fill="#a98d5f"/><path d="M-9-3H9M-9-3v3M9-3v3M0-3v8" stroke="#fff" stroke-width="2.4" stroke-linecap="round" fill="none"/></svg>';
  function creerEssai(e, n, refuse, fin) {
    var I = GG.sim.inclinaison, A = { roulis: 0, tangage: 0, direction: 0, vivant: false, centre: false, brut: { roulis: 0, assiette: 0, tenue: 0 } }, etape = -1, t = 0, tenu = 0, souci = false, clos = false, X = { direction: 0 }, xVu = 1e9,
      p = panneau(e, 'qj-p-essai', '<div class="qj-carte qj-essai"><div class="tel">' + TELEPHONE + '</div><div class="tx" aria-live="polite"><small></small><b></b><span></span></div></div><div class="qj-jauge" aria-hidden="true"><i class="g">✓</i><i class="d">✓</i><u></u></div><div class="qj-essai-bas"><button type="button" class="sim-btn" data-a="doigt">Au doigt</button><button type="button" class="sim-btn va" data-a="passer">Passer</button></div>', agir), el = p.el, L = {};
    ['.tel', 'small', '.tx b', '.tx span', '.qj-jauge', '.g', '.d', 'u', '.va', '.qj-essai'].forEach(function (s) { L[s] = el.querySelector(s); });
    function dit(a, b, c, cls) { L.small.textContent = a; L['.tx b'].textContent = b; L['.tx span'].textContent = c; L['.tel'].className = 'tel ' + (cls || ''); }
    function montre() {
      if (etape < 0) dit('Le guidon, c’est le téléphone', 'Tenez-le comme il vous plaît', 'Cette position sera la ligne droite.');
      else if (etape === 0) dit('À droite', 'Penchez le téléphone à droite', 'Le guidon de la machine suit vos mains.', 'd');
      else if (etape === 1) dit('À gauche', 'Et maintenant, à gauche', 'Au milieu, la machine va tout droit.', 'g');
      else { dit('Bravo', 'Le guidon est à vous', 'Installez-vous bien, puis touchez «\u00a0C’est parti\u00a0».'); L['.va'].textContent = 'C’est parti'; L['.va'].classList.add('jeu'); }
      L['.g'].className = 'g' + (etape > 1 ? ' ok' : etape === 1 ? ' ici' : ''); L['.d'].className = 'd' + (etape > 0 ? ' ok' : etape === 0 ? ' ici' : '');
    }
    /* le capteur ne dit rien : pourquoi, et comment faire */
    function panne() {
      var r;
      if (souci) return; souci = true;
      if (!I.raison) I.raison = I.possible() ? 'muet' : 'absent';                                       /* on distingue ainsi un choix d’une panne */
      r = I.raison; el.classList.add('souci');
      if (r === 'refus') dit('Direction', 'L’inclinaison est refusée', 'Le téléphone garde ce refus tant que GGgames reste ouvert\u00a0: fermez-le complètement, rouvrez-le, touchez «\u00a0En route\u00a0», puis «\u00a0Autoriser\u00a0».');
      else if (r === 'absent' || !I.possible()) dit('Direction', 'Pas de capteur d’inclinaison ici', 'Vous conduirez au doigt\u00a0: tout le jeu reste ouvert.');
      else dit('Direction', 'Le capteur du téléphone se tait', 'Touchez «\u00a0Réessayer\u00a0», puis «\u00a0Autoriser\u00a0» si le téléphone le demande.');
      L['.va'].textContent = 'Réessayer'; L['.va'].style.display = r === 'absent' ? 'none' : ''; L['.va'].classList.remove('jeu'); el.querySelector('[data-a="doigt"]').classList.add('jeu');
    }
    function reveil() { souci = false; I.raison = ''; t = 0; etape = -1; el.classList.remove('souci'); L['.va'].textContent = 'Passer'; L['.va'].style.display = ''; el.querySelector('[data-a="doigt"]').classList.remove('jeu'); montre(); }
    function agir(a) {
      if (clos) return;
      if (a === 'doigt') { clore('doigt'); return; }
      if (souci) { I.demander().then(function (r) { if (clos) return; if (r === 'ok') { n.debrancher(); n.brancher(e); reveil(); } else { souci = false; panne(); } }); return; }      /* dans le geste : la question peut revenir */
      if (n.muet && n.muet()) { panne(); return; }
      n.centrer(); clore('incliner');
    }
    function clore(m) { clos = true; p.fermer(); fin(m); }
    /* l’appli est passée derrière une autre : on reprend d’un toucher */
    el.addEventListener('pointerdown', function () { if (e.enPause) e.pause(false); });
    X.pause = function (oui) { if (oui) dit('Pause', 'Touchez l’écran pour continuer', ''); else if (souci) { souci = false; panne(); } else montre(); };
    X.maj = function (dt) {
      var a;
      if (clos) return;
      n.lire(null, A); t += dt; X.direction = A.direction; a = rond(A.direction * 100);
      if (a !== xVu) { xVu = a; L.u.style.transform = 'translateX(' + borne(a * 2.57, -139, 139).toFixed(1) + 'px)'; }
      if (souci) { if (A.vivant && I.raison !== 'absent') reveil(); return; }
      if (t > 1.2 && n.muet && n.muet(etape < 0 ? undefined : 2)) { panne(); return; }
      if (etape < 0) { if (A.vivant && A.centre && t > 1.6) { etape = 0; montre(); } return; }
      if (etape > 1) return;
      tenu = (etape ? -A.direction : A.direction) > 0.30 ? tenu + dt : 0;
      if (tenu > 0.18) { tenu = 0; etape++; montre(); try { GG.sfx.play(etape > 1 ? 'success' : 'coin'); } catch (x) { /* sans son */ } vibre(etape > 1 ? 'success' : 'medium'); }
    };
    X.fermer = function () { clos = true; p.fermer(); }; X.el = el; X.panneau = p;
    montre(); if (refuse || I.raison === 'refus' || I.raison === 'absent' || !I.possible()) panne();
    return X;
  }

  /* un échec ne fait jamais la leçon : ce qui s’est passé, et comment faire mieux */
  function htmlFin(g, res, note) {
    var gagne = res.reussi, M = g.M, h = '', k, or = g.etoilesTemps, deja = note && note.etoiles, l = M && M.objectifs || [], s = res.stats || {}, faits = [];
    for (k = 0; k < 3; k++) h += '<i class="' + (res.etoiles[k] ? 'ok' : deja && deja[k] ? 'deja' : '') + '" style="--i:' + k + '">★</i>';
    if (s.vmax) faits.push(s.vmax + ESP + 'km/h au plus'); if (s.air > 0.5) faits.push(virgule(s.air, 1) + ESP + 's en l’air'); if (s.tonneaux) faits.push(s.tonneaux + (s.tonneaux > 1 ? ' tonneaux' : ' tonneau'));
    return '<div class="qj-carte qj-fin' + (gagne ? ' gagne' : '') + '"><div class="corps sim-defile"><small>' + esc(g.titre) + '</small><h2>' + (gagne ? 'Bien joué' : esc(res.cause || 'À refaire')) + '</h2><div class="rang"><div class="qj-etoiles" role="img" aria-label="' + (res.etoiles[0] + res.etoiles[1] + res.etoiles[2]) + ' étoiles sur 3">' + h + '</div>' +
      '<div><div class="qj-temps">' + duree(res.temps, true) + '</div>' + (res.penalites ? '<em>dont ' + virgule(res.penalites, 0) + ESP + 's de pénalité</em>' : '') + (res.moniteur ? '<div class="qj-record">Temps d’or battu</div>' : note && note.record && gagne ? '<div class="qj-record">Votre meilleur temps</div>' : or ? '<em>' + esc(gagne && !g.tour && M && M.or && res.temps <= M.or ? 'Pour l’or\u00a0: la deuxième étoile, et toutes les portes' : or) + '</em>' : '') + '</div></div>' +
      objectifs(l) + (faits.length ? '<p class="faits">' + esc(faits.join(' · ')) + '</p>' : '') + '</div>' +
      '<div class="bas">' + (gagne && note && note.suivante ? bouton('suivante', 'Suivante', 'jeu') : '') + bouton('recommencer', gagne ? 'Refaire' : 'Réessayer', gagne && note && note.suivante ? '' : 'jeu') + bouton('terminer', 'Terminer') + '</div></div>';
  }

  /* ================================================================== 10. la balade : neuf franchissements à trouver, et ce que l’on a fait de beau en chemin */
  /*
   * Il y a toujours un but : le franchissement non réussi le plus proche, son nom et sa flèche, où qu’il soit. En approchant, deux fanions marquent son entrée, deux sa sortie ;
   * traversé d’un bord à l’autre, il est coché, et il le reste de sortie en sortie (« 3 sur 9 »). Rien n’oblige : on peut passer à côté toute la journée.
   * Une prouesse n’est dite que si elle dépasse nettement la précédente du même genre ; une montée, seulement une fois en haut.
   */
  /* les franchissements remarquables d’un terrain, leur ligne et leur mare : une seule table, au menu (js/games/quad.js, FRANCHIS), qui les montre aussi sur sa carte */
  function defisDe(carte) { var q = GG.byId && GG.byId.quad; return q && q.FRANCHIS && q.FRANCHIS[carte] || []; }
  /* les mares à creuser pour les sorties libres, en coordonnées du monde : à joindre aux options du sol */
  function mares(carte, x0, z0) { return defisDe(carte).filter(function (q) { return q[6]; }).map(function (q) { return { x: x0 + q[1], z: z0 + q[2], r: 2.6, L: q[6], cap: q[4] }; }); }
  /* où regarder en partant de q : le long du chemin, dans le sens prévu ; dans l’autre si le premier franchissement à trouver est tout près dans le dos, ou s’il n’y en a aucun devant. Plus loin, la route prévue est la
     bonne : retourné, « Le Hameau » s’ouvrait sur un sentier de 1,5 m entre des arbres et le vide, « Le Petit Plan » sur un cul-de-sac. La flèche en montre alors un devant : voir B.partir */
  function versLeBut(S, q, faits) {
    var f = String(faits || ''), m = 1e9, dos = false, devant = false;
    defisDe(S.id).forEach(function (d, i) { var x = S.x0 + d[1] - q.x, z = S.z0 + d[2] - q.z, k = x * x + z * z, b = cos(atan2(x, -z) - q.cap * RAD) < 0; if (f.charAt(i) === '1') return; if (!b) devant = true; if (k < m) { m = k; dos = b; } });
    return dos && (m < 160000 || !devant) ? (q.cap + 180) % 360 : q.cap;
  }
  /* o : {sol, H, v, faits : « 0101… », ceux des sorties d’avant, garde(faits) : à retenir} */
  function creerBalade(o) {
    var S = o.sol, H = o.H, B = { distance: 0, defi: null, vise: null, d: 0, passes: 0, total: 0, v: o.v, fanions: null }, meilleur = { devers: 22, saut: 3, montee: 22, descente: 24, gue: 0.3 }, pas = { devers: 3, saut: 1, montee: 3, descente: 3, gue: 0.1 }, tenu = { devers: 0, montee: 0, descente: 0 }, plancher = { devers: 0, montee: 0, descente: 0 }, faits = {},
      x0 = 0, z0 = 0, vol = false, sx = 0, sz = 0, eau = 0, tDefi = 0, dans = null, ex = 0, ez = 0, pres = 0, cote = 0, tHaut = 0, premier = null, poids = 1, l = defisDe(S.id).map(function (q, i) { return { nom: q[0], x: S.x0 + q[1], y: 0, z: S.z0 + q[2], r: q[3], cap: q[4], sens: q[5], fait: (o.faits || '').charAt(i) === '1', portes: null, n: i + 1 }; });
    B.liste = l; B.sur = l.length; l.forEach(function (q) { if (q.fait) B.total++; });
    function note(cle, val, texte) { if (val < meilleur[cle] + (faits[cle] ? pas[cle] : 0)) return false; meilleur[cle] = val; faits[cle] = texte; H.toast(texte, ''); return true; }
    /* un angle ne compte que tenu trois quarts de seconde, et pour ce que l’on a tenu tout du long ; rend l’angle, ou 0 */
    function tient(cle, val, dt) {
      if (val < meilleur[cle]) { tenu[cle] = 0; return 0; }
      plancher[cle] = tenu[cle] ? min(plancher[cle], val) : val; tenu[cle] += dt; if (tenu[cle] < 0.75) return 0;
      tenu[cle] = 0; return floor(plancher[cle]);
    }
    /* ses quatre fanions, le long de la ligne qui passe ; dans le sens où l’on arrive, sauf si elle ne se fait que dans un sens */
    function planter(q, v) {
      var r = S.pistePres ? S.pistePres(q.x, q.z, 3, {}) : null, dx = q.x - v.x, dz = q.z - v.z, c = atan2(dx, -dz) * DEG, k = q.cap, w = max(2.4, r && r.largeur ? r.largeur / 2 + 0.7 : 0), s, u, i, g;
      if (!q.sens && cos((k - c) * RAD) < 0) k += 180; k = (k + 360) % 360; s = sin(k * RAD); u = cos(k * RAD); g = [];
      function pied(x, z) { return { x: x, y: S.hauteur(x, z), z: z }; }
      for (i = -1; i < 2; i += 2) { dx = q.x + s * i * q.r; dz = q.z - u * i * q.r; g.push({ x: dx, y: S.base(dx, dz), z: dz, cap: k, etat: 'avenir', a: pied(dx - u * w, dz - s * w), b: pied(dx + u * w, dz + s * w) }); }
      q.portes = { passages: g, passage: 0, etat: 'encours', cap: k };
    }
    B.maj = function (dt) {
      var v = B.v, i, e, a = abs(v.vitesse), d = sqrt((v.x - x0) * (v.x - x0) + (v.z - z0) * (v.z - z0)), q, k;
      if (d < 4) B.distance += d; x0 = v.x; z0 = v.z;
      if (v.retourne) { dans = null; cote = 0; return; }
      if (a > 0.5 && v.auSol >= 2) {
        if ((k = tient('devers', abs(v.roulis), dt))) note('devers', k, 'Dévers de ' + k + '°');
        if ((k = tient('descente', v.vitesse > 0 ? -v.tangage : 0, dt))) note('descente', k, 'Descente à ' + k + '°');
        cote = max(cote, tient('montee', v.vitesse > 0 ? v.tangage : 0, dt));
      }
      /* la côte se fête en haut : la pente s’adoucit, et l’on roule encore ; redescendue en marche arrière, elle ne compte pas */
      if (cote) { if (v.vitesse < -0.8) cote = 0; tHaut = v.tangage < 0.55 * cote && v.auSol >= 3 && v.vitesse > 0.4 ? tHaut + dt : 0; if (tHaut > 0.4) { note('montee', cote, 'Montée à ' + cote + '°'); cote = tHaut = 0; } }
      for (i = 0; i < v.evenements.length; i++) {
        e = v.evenements[i];
        if (e.t === 'saut') { vol = true; sx = v.x; sz = v.z; } else if (e.t === 'reception' && vol) { vol = false; q = sqrt((v.x - sx) * (v.x - sx) + (v.z - sz) * (v.z - sz)); if (q > 2 && q < 60) note('saut', rond(q * 2) / 2, 'Saut de ' + (q < 5 ? virgule(rond(q * 2) / 2, 1) : rond(q)) + ESP + 'm'); }
      }
      q = v.eau.profondeur; if (q > 0.2) eau = max(eau, q); else if (eau > 0 && q < 0.05) { if (v.moteur.marche) note('gue', eau, 'Gué passé\u00a0: ' + rond(eau * 100) + ESP + 'cm d’eau'); eau = 0; }
      /* traversé d’un bord à l’autre, en passant près du milieu : coché, pour toujours */
      if (dans) {
        d = sqrt((v.x - dans.x) * (v.x - dans.x) + (v.z - dans.z) * (v.z - dans.z)); pres = min(pres, d);
        if (d > dans.r + 0.5) {
          k = (ex * (v.x - dans.x) + ez * (v.z - dans.z)) / (dans.r * d);
          if (k < -0.2 && pres < 0.65 * dans.r) { dans.fait = true; B.passes++; B.total++; H.toast(B.total === B.sur ? 'Les ' + B.sur + ' franchissements sont faits\u00a0!' : 'Franchi\u00a0: ' + dans.nom.charAt(0).toLowerCase() + dans.nom.slice(1), 'or'); vibre('success'); if (o.garde) o.garde(l.map(function (x) { return x.fait ? '1' : '0'; }).join('')); }
          else if (dans.portes) dans.portes = null;                                                      /* ressorti par où l’on est entré : les fanions se replantent dans le bon sens */
          dans = null; tDefi = 0;
        }
      }
      tDefi -= dt;
      if (tDefi <= 0) {
        tDefi = 0.4; B.d = 1e9; q = null;
        for (i = 0; i < l.length; i++) { e = l[i]; if (e.fait) continue; d = sqrt((v.x - e.x) * (v.x - e.x) + (v.z - e.z) * (v.z - e.z)); if (e === B.proche) d *= 0.85; if (e === premier) d *= poids; if (d < B.d) { B.d = d; q = e; } }      /* celui que l’on suit garde l’avantage : la flèche n’hésite pas entre deux voisins */
        if (q !== premier) premier = null;                                                                /* il est allé vers un autre : celui du départ n’a plus d’avantage, sans quoi la flèche l’y renvoyait ensuite, même bien plus loin */
        B.proche = dans && !dans.fait ? dans : q; if (B.choisi && B.choisi.fait) B.choisi = null; B.vise = B.defi = B.choisi || B.proche; B.fanions = null;      /* les fanions, et ce que l’on traverse : le plus proche ; la flèche : celui que l’on a choisi */
        if ((q = B.proche)) {
          d = B.d = sqrt((v.x - q.x) * (v.x - q.x) + (v.z - q.z) * (v.z - q.z));
          if (d < 130 && d > q.r + 3 && dans !== q) { k = atan2(q.x - v.x, v.z - q.z) * DEG; if (!q.portes || !q.sens && d < 45 && cos((k - q.portes.cap) * RAD) < -0.3) planter(q, v); }
          if (d < q.r && dans !== q) { dans = q; pres = d; ex = (v.x - q.x) / d * q.r; ez = (v.z - q.z) / d * q.r; if (!q.portes) planter(q, v); }
          if (d < 150 && q.portes) { B.fanions = q.portes; q.portes.passage = dans === q ? 1 : 0; q.portes.passages[0].etat = dans === q ? 'passee' : 'avenir'; e = q.portes.passages[1]; if (B.defi === q) B.vise = dans === q && ex * (e.x - q.x) + ez * (e.z - q.z) < 0 ? e : q.portes.passages[0]; }      /* tout près, la flèche montre l’entrée ; dedans, l’autre bord */
        }
      }
    };
    /* touché sur la carte : c’est lui que montrent la flèche et les fanions, jusqu’à ce qu’il soit franchi ; null : de nouveau le plus proche */
    B.choisi = null;
    B.choisir = function (q) { B.choisi = q && !q.fait ? q : null; tDefi = 0; B.maj(0); };
    B.neuf = function () { x0 = B.v.x; z0 = B.v.z; vol = false; eau = cote = tHaut = 0; dans = null; tDefi = 0; };
    /* au départ, celui que montre la flèche est devant, même si un autre, dans le dos, est plus près ; il garde l’avantage tant que l’on ne va pas vers l’autre */
    B.partir = function () {
      var v = B.v, m = 1e9, n = 1e9; premier = B.proche = null; tDefi = 0;
      l.forEach(function (e) { var x = e.x - v.x, z = e.z - v.z, d = sqrt(x * x + z * z); if (e.fait) return; m = min(m, d); if (d < n && cos(atan2(x, -z) - v.cap * RAD) > 0) { n = d; premier = e; } }); poids = min(1, 0.9 * m / n);
    };
    B.compte = function () { return B.sur ? B.total + ' sur ' + B.sur : ''; };
    B.accueil = function () { var n = B.sur - B.total; return !B.sur || !n ? '' : B.total ? 'Encore ' + n + (n > 1 ? ' franchissements' : ' franchissement') + '\u00a0: suivez la flèche' : n + ' franchissements à trouver\u00a0: suivez la flèche'; };
    B.resume = function () { var t = [metres(B.distance) + ' parcourus'], k; if (B.sur) t.push(B.total ? B.total + (B.total > 1 ? ' franchissements' : ' franchissement') + ' sur\u00a0' + B.sur : B.sur + ' franchissements à trouver'); for (k in faits) t.push(faits[k].charAt(0).toLowerCase() + faits[k].slice(1)); return t.join(', ') + '.'; };
    B.neuf();
    return B;
  }
  /* ================================================================== 11. la partie */
  var MOD = {}, jeu = null, refusDit = false, vibreur = true;
  function secoue(t) { if (vibreur) vibre(t); }

  /* la réserve : le dernier terrain décodé, quelques minutes ; ou celui qui est en train de l’être (pret), que la partie qui l’attendait soit encore là ou non */
  var RES = { id: '', carte: null, formes: null, pret: null, suit: null, minuteur: 0 };
  function oublier() { clearTimeout(RES.minuteur); RES.id = ''; RES.carte = RES.formes = RES.pret = RES.suit = null; }
  MOD.oublier = oublier;
  MOD.defis = function (carte) { return defisDe(carte).length; };                                  /* combien de franchissements à trouver : le menu les annonce */
  MOD._defis = defisDe; MOD._mares = mares; MOD._balade = creerBalade; MOD._vers = versLeBut;                                     /* pour tests/test_quad_jeu.js, qui roule chaque ligne */
  MOD._cameras = function (o) { THREE = root.THREE; return creerCameras(o); };                        /* de même : il tombe et recule, dans l’œil du pilote */
  /*
   * La netteté, image après image. L’écran commun (js/sim/ecran.js) sait la régler, mais il vise toujours 60 images par seconde. Or un iPhone en économie d’énergie, ou qui a chaud,
   * n’en donne que 30, quoi que l’on dessine : celui-là baissait, baissait, et n’avait plus jamais de raison de remonter. L’image restait au plus flou, et le téléphone passait
   * une semaine pour trop lent. Ici, on juge une baisse sur ce qu’elle rapporte depuis son point de départ :
   *   q.but     60, ou 30 quand baisser ne change rien : le téléphone est bridé, ou le processeur peine. La netteté du départ est rendue, et l’on ne vise plus que 30 images bien
   *             régulières ; de temps en temps (q.sonde), ou dès que des images plus vives reviennent, on regarde s’il ne sait pas de nouveau aller plus vite
   *   q.d       d’où l’on descend {v, m} : la netteté, et le temps d’une image à cette netteté-là
   *   q.essai   en bas, on remonte un instant voir si cela coûte : sinon, on y reste
   *   q.vain    des images trop longues, et la netteté n’y est pour rien : surPeine() allège l’herbe et le lointain
   * r.lent (« ce téléphone est trop lent » : une semaine un cran plus bas) ne se dit donc plus que si les points comptent vraiment. dt : des millisecondes ; rend vrai si r.v a changé.
   */
  function nettete(surPeine) {
    var r, q, v, m, g;                                                                                    /* à part, avec ces quatre gestes : rien ne se crée à chaque image */
    function plafonne(x) { r.plafond = max(r.min, x); q.finPlafond = q.t + q.plafond; q.plafond = min(48e4, 2 * q.plafond); }
    function compare() { if (q.d && q.d.v > v && q.t > q.tEssai) { q.essai = { v: v, m: m }; r.v = q.d.v; } }
    function trente() { q.but = 30; q.vif = g; q.tEssai = q.t + 3000; q.sonde = q.t + q.attend60; q.attend60 = min(24e4, 4 * q.attend60); }
    function vain() { if (q.but > 30) { trente(); return; } q.gel = q.t + q.attend30; q.attend30 = min(48e4, 4 * q.attend30); if (m > 38 && ++q.vain > 1) { q.vain = 0; surPeine(); } }
    return function (dt) {
      var d, k, seuil, avant; r = this; q = r.q; v = r.v;
      if (!q) q = r.q = { t: 0, n: 0, somme: 0, vives: 0, passe: 0, but: 60, depart: v, d: null, sonde: 0, gel: 0, attend60: 3e4, attend30: 3e4, vif: 0, aise: 0, haut: -1e9, leve: 0, plafond: 45e3, finPlafond: 0, essai: null, tEssai: 0, dEssai: 6e3, vain: 0, m: 0 };
      if (!(dt > 0) || dt > 400) return false;                                                            /* un accroc ne compte pas */
      q.t += dt; if (q.passe > 0) { q.passe--; return false; }                                            /* changer de netteté coûte une image ou deux : elles non plus */
      q.n++; q.somme += dt; if (dt < 25) q.vives++;
      if (q.n < 40 && q.somme < 900) return false;
      m = q.m = q.somme / q.n; g = q.vives / q.n; q.n = q.somme = q.vives = 0;
      if (r.plafond < r.max && q.t > q.finPlafond) r.plafond = r.max;
      if (q.but < 60 && (g > q.vif + 0.3 || q.t > q.sonde)) { if (g > q.vif + 0.3) q.attend60 = 3e4; q.but = 60; q.d = q.essai = null; }
      seuil = q.but < 60 ? 36.5 : 19.6; avant = q.leve; q.leve = 0;
      if (q.essai) {
        if (m > max(34.3, q.essai.m * 1.04)) { r.v = q.essai.v; q.d.v = sqrt(q.d.v * r.v); if (q.d.v < r.v * 1.05) q.d = null; q.dEssai *= 1.5; } else { q.d = null; vain(); }
        q.tEssai = q.t + q.dEssai; q.essai = null;
      } else if (m > seuil) {
        q.aise = 0; r.lent = v > r.min + 1e-6 ? 0 : m > 36 ? r.lent + 1 : r.lent;
        if (q.but < 60 && q.t < q.gel && q.t - q.haut > 7000) return false;
        d = q.d || (q.d = { v: v, m: m }); k = 1 - v * v / d.v / d.v;                                     /* k : la part des points que l’on ne dessine plus */
        if (q.t - q.haut < 7000) plafonne(v * 0.93);                                                      /* on venait de remonter, et c’est trop */
        if (k > 0.3 && 1 - m / d.m < 0.3 * k) { r.v = d.v; q.d = null; vain(); }
        else if (v > r.min + 1e-6) r.v = max(r.min, v * (m > (q.but < 60 ? 45 : 30) ? 0.8 : 0.9));
        else if (q.but > 30) trente(); else compare();
      } else if (avant && m > avant + 1.2) { plafonne(v / 1.08); r.v = r.plafond; q.aise = 0; }             /* cela passe encore, mais ce cran de plus coûte des images */
      else {
        r.lent = 0; if (q.but > 30) q.d = null; else compare();
        if (q.but > 30 && m > 17.7 || q.d) q.aise = 0; else q.aise++;
        if (q.aise > 4 && v < (q.but < 60 ? min(r.plafond, q.depart) : r.plafond)) { r.v = min(r.plafond, v * 1.08); q.aise = 2; q.haut = q.t; q.leve = m; }
      }
      if (abs(r.v - v) < 0.004) return false;
      q.passe = 2; return true;
    };
  }
  /* seul le régulateur de cette partie-ci change de méthode : il la prend à sa première image, et l’écran commun retrouve aussitôt la sienne pour les autres jeux */
  function regleNettete(surPeine) {
    var c = GG.sim.ecran._Regulateur && GG.sim.ecran._Regulateur.prototype, f = c && c.image; if (!c) return function () { };
    c.image = function (dt) { c.image = f; this.image = nettete(surPeine); return this.image(dt); };
    return function () { c.image = f; };
  }
  /* ce que cette erreur avait appris au téléphone (« trop lent », pour une semaine) s’oublie, une seule fois ; une image coupée, elle, compte toujours */
  function pardonne() {
    var CLE = 'gg-sim-mesure-2', FAIT = 'gg-quad-nettete', l, m;
    try { l = root.localStorage; if (l.getItem(FAIT)) return; l.setItem(FAIT, '1'); m = JSON.parse(l.getItem(CLE) || 'null'); if (m && m.max) { m.max = null; l.setItem(CLE, JSON.stringify(m)); } } catch (x) { /* stockage fermé : rien à oublier */ }
  }
  MOD._nettete = { regle: nettete, pose: regleNettete, pardonne: pardonne };                              /* pour tests/test_quad_jeu.js : des téléphones de toutes sortes */

  /* le chargement en cours, s’il y en a un : quitté avant la fin, il rend ce qu’il tenait avant que le suivant ne commence, derrière le rideau de celui-ci */
  var encours = null;

  /* la fiche d’une mission, dans la table du menu : une sortie chronométrée ne donne que son nom de code */
  function ficheDe(id) { var t = GG.byId && GG.byId.quad && GG.byId.quad.MISSIONS || [], i; for (i = 0; i < t.length; i++) if (t[i].id === id) return t[i]; return null; }
  var TONS = { etape: 'long', info: 'aide', attention: 'mal', bien: 'or', compte: 'compte' };
  var RESULTAT_VIDE = { mission: null, reussi: false, etoiles: [0, 0, 0], temps: 0, penalites: 0, distance: 0, quitte: true, stats: { vmax: 0, air: 0, tonneaux: 0, treuil: false, patine: 0 }, fantome: '' };
  function resultatVide() { return JSON.parse(JSON.stringify(RESULTAT_VIDE)); }

  MOD.lancer = function (o) {
    THREE = root.THREE;
    var sim = GG.sim, QP = sim.quadPhysique, R = o.reglages || {}, L = o.libre || null, f = o.fiche || (L && L.jeu === 'chrono' ? ficheDe(L.parcours) : null), qui = o.mission || { libre: L };
    var idCarte = L ? L.carte : f && f.carte, idVeh = L ? L.vehicule : f && f.vehicule, F = QP && QP.VEHICULES[idVeh], couleur = L ? L.couleur : f && f.couleur, heureJ = nb(L ? L.heure : f && f.heure, 11), meteo = (L ? L.meteo : f && f.meteo) || null;
    var vivant = true, e = null, scene = null, retire = [], testAvant = sim.test, S = null, D = null, n = null, K = null, H = null, C = null, T = null, G = null, moi = null, M = null, OT = null, ENS = o.ensemble || null, X = null;      /* ENS : la salle (quadEnsemble), quand on roule à plusieurs ; X : ce que la partie en fait (§ 13) */
    if (jeu) jeu.finir(null);
    if (!F || !idCarte) return Promise.reject(erreur('mission', 'Cette mission n’est pas disponible.'));
    if (R.inclinaison === undefined) R.inclinaison = R.commande !== 'doigt';
    R.aide = R.aide || 'assiste'; R.boite = R.boite || 'auto'; R.sensibilite = nb(+R.sensibilite, 1); R.son = nb(R.son, 1); R.vus = R.vus || {}; vibreur = R.vibre !== false;

    /* P : tout ce qui vit pendant la partie ; les panneaux y lisent ce qu’ils montrent */
    var P = {
      phase: 'charge', libre: !!L && L.jeu !== 'chrono', fiche: L && L.jeu !== 'chrono' ? null : f, titre: L && L.jeu !== 'chrono' ? (ENS ? 'Balade' : 'Sortie libre') : f ? f.nom : 'Chrono', lieu: f ? f.lieu : '', etoilesTemps: '', M: null, F: F, R: R, K: null, machines: [], charge: null,
      balade: null, fantome: null, rec: null, carte: !!sim.quadCarte, topo: null, but: null, regl: { niveau: R.aide, boite: R.boite }, ordres: undefined, forcer: null, ralenti: 1, tFin: 0, fige: null, panneau: null, pause: null, ens: null, halte: false, cache: false, arret: false,
      tour: !!o.tour, secours: false, note: null, noteFaite: false, res: null, sons: null, bruits: null, phare: false, allege: 0, mesure: { commandes: 0, physique: 0, sol: 0, mission: 0, camera: 0, machines: 0, nature: 0, decor: 0, sons: 0, affichage: 0, rendu: 0 }, mesurer: false
    };
    function quitte() { return erreur('annule', 'Partie quittée.'); }
    /* l’image coupée le reste, pour toute la partie : l’iPhone rend souvent la carte graphique aussitôt, mais vide, et nos images, rendues sitôt envoyées, n’y retourneraient pas */
    var coupure = false;
    function coupee() { var g = vivant && e.renderer && e.renderer.getContext(); return !!g && (coupure || g.isContextLost()); }
    function vit() { return vivant && !coupure; }
    function ouvert() { if (!vivant || !e.ouvert() || coupee()) throw quitte(); }
    function rend(fn) { if (vivant) { retire.push(fn); return; } try { fn(); } catch (x) { console.error(x); } }      /* arrivé après la sortie : rendu aussitôt */
    function ecoute(c, t, g, opt) { c.addEventListener(t, g, opt); rend(function () { c.removeEventListener(t, g, opt); }); }
    function joue(nom, opt) { var q = { volume: 1 }, k; if (!P.sons || !(R.son > 0)) return; for (k in opt) q[k] = opt[k]; q.volume *= R.son; P.sons.jouer(nom, q); }

    /* ---------------------------------------------------------------- la sortie : tout ce qui a été ouvert se referme, dans l’ordre inverse */
    function finir(res, enchaine) {
      if (!vivant) return;
      vivant = false; if (jeu === P) { jeu = null; sim.test = testAvant; }
      fermePanneaux(); clearInterval(bar.m);
      try { sim.sons.taire(); } catch (x) { /* rien à taire */ }
      while (retire.length) { try { retire.pop()(); } catch (y) { console.error(y); } }
      if (RES.suit === avancement) RES.suit = null;
      if (RES.id) { clearTimeout(RES.minuteur); RES.minuteur = setTimeout(oublier, 240000); }
      if (e && e.ouvert()) e.fermer(enchaine);
      /* plus rien de lourd au bout de nos fils : si quelqu’un en garde un (un écouteur, un canevas détaché), il ne garde pas deux cents mégaoctets avec */
      var fin = o.surFin, k;
      for (k in P) if (P[k] && typeof P[k] === 'object') P[k] = null;
      if (FEN) FEN.length = 0;
      o = {}; S = D = n = K = H = C = T = G = M = moi = OT = scene = X = ENS = null;
      if (res && fin) fin(res);
    }
    function fermePanneaux() { if (P.essai) { P.essai.fermer(); P.essai = null; } if (P.panneau) { P.panneau.fermer(); P.panneau = null; } if (P.pause) { P.pause.fermer(); P.pause = null; } }
    function bilanDe(fini) {
      var r = P.res || (M && !P.libre ? M.resultat(!fini) : resultatVide());
      if (P.libre && moi) { r = M ? M.resultat(true) : r; if (P.balade) r.distance = max(r.distance, rond(P.balade.distance)); r.mission = null; }
      return r;
    }
    function passe() { var r; if (P.phase !== 'fin' || P.res || !M) return null; r = M.resultat(false); r.fantome = P.rec && r.reussi && !o.garde ? P.rec.texte() : ''; return r; }
    function quitter(panne) {
      var q = passe(), r = q || bilanDe(false); if (!panne) efface();
      if (X) { r = X.resultat(r); r.quitte = !r.reussi; finir(r); return; }                              /* on rentre au salon ; les autres continuent */
      if (P.res) { r.affiche = true; if (P.noteFaite) r.note = true; } else if (!q) { r.quitte = true; if (o.tour && P.phase === 'route' && M && M.parti) { r.quitte = r.reussi = false; r.cause = 'Pas arrivé'; } }      /* chacun son tour : parti, c’est parti ; un tour abandonné compte */
      finir(r);
    }
    /* à plusieurs : fermer, et rejoindre la sortie suivante */
    function encore() { var r = X ? X.resultat(bilanDe(false)) : resultatVide(); r.quitte = false; r.suite = 'encore'; finir(r); }
    /* image perdue en route : on referme tout, on rouvre un cran plus léger, sous le rideau ; dans le geste du bouton. Une sortie libre repart d’où elle était */
    function relancer() {
      var x = {}, k, avant = P.phase === 'charge' || P.phase === 'pret';
      if (ENS && o.sortie && ENS.sortie !== o.sortie && ENS.etat !== 'fini') { encore(); return Promise.resolve(null); }      /* l’hôte a ouvert une autre sortie pendant ce temps : on la rejoint, sans rien y emporter de celle-ci */
                                                                                                           /* coupée avant d’avoir roulé : l’exposé reste à lire, et ce qu’une première coupure avait mis de côté reste gardé */
      for (k in o) x[k] = o[k];
      if (!avant) {
        x.dejaEssaye = true; x.garde = M && !P.libre && M.emporter ? M.emporter() : null;
        x.reprise = P.libre && moi ? { x: moi.v.x, y: moi.v.y, z: moi.v.z, cap: moi.v.cap, mode: C.joueur.mode, gamme: C.joueur.gamme, distance: P.balade.distance, franchis: P.balade.passes, but: P.but, choisi: P.balade.liste.indexOf(P.balade.choisi) } : x.garde ? x.garde.reprise : null;
      }
      function menu() { if (x.surFin) x.surFin(resultatVide()); }
      function rideau() { return sim.ecran.preparer({ titre: P.titre, sousTitre: P.lieu, surAnnuler: menu }); }
      /* l’affichage refuse encore ? on le dit, et ce qui est gardé attend, un essai après l’autre, tant que l’on n’a pas choisi le menu */
      function rouvre() {
        rideau();
        return MOD.lancer(x).then(null, function (z) {
          var q = rideau(); console.error(z); q.chargement(false);
          q.panneau({ titre: 'L’image n’est pas revenue', texte: (z && typeof z.code === 'string' && z.message || 'L’affichage 3D n’a pas pu démarrer. Fermez les autres applications, puis réessayez.') + (x.garde || x.reprise ? P.libre ? ' Votre sortie est gardée.' : ' Votre mission est gardée.' : ''), boutons: [
            { texte: 'Réessayer', genre: 'jeu', action: function () { q.fermer(true); rouvre(); } }, { texte: 'Revenir au menu', action: function () { q.fermer(); menu(); } }] });
        });
      }
      finir(null, true);
      return rouvre();
    }

    /*
     * Seul, en mission : à chaque porte, on note dans le téléphone où l’on en est. Un appel, une application gourmande, et l’iPhone ferme la page ; au retour, le menu propose de
     * reprendre là (js/games/quad.js, coupee). Effacé à l’arrivée, à « Quitter » et à « Recommencer » ; pas si l’on revient au menu après une panne (surQuitter).
     */
    var SEUL = !!o.mission && !L && !o.tour && !ENS, nGarde = o.garde ? o.garde.passage : 0, garde = !!o.garde;
    function range() {
      var g = M.emporter(); nGarde = M.passage; if (!g) return;
      try { root.localStorage.setItem('gg-quad-mission', JSON.stringify({ t: Date.now(), m: M.id, a: R.aide, n: M.passages.length, g: g })); garde = true; } catch (x) { /* navigation privée */ }
    }
    function efface() { nGarde = 0; if (!SEUL || !garde) return; garde = false; try { root.localStorage.removeItem('gg-quad-mission'); } catch (x) { /* navigation privée */ } }

    /* ---------------------------------------------------------------- la barre : chaque étape a sa part ; pendant un long calcul elle avance encore, de moins en moins vite, sans jamais dépasser l’étape */
    var bar = { v: 0.55, a: 0.55, b: 0.6, t: 'Le relief se déplie…', m: 0 };
    function etape(a, b, t) { ouvert(); bar.v = max(bar.v, a); bar.a = a; bar.b = b; bar.t = t; e.chargement(bar.v, t); }
    /* l’image vient de se couper : on fait taire le moteur, on arrête la jauge ; et que peut-on reprendre ? */
    function aReprendre() {
      if (P.bruits) P.bruits.pause(true); if (P.sons && P.sons.pause) P.sons.pause(true);
      if (P.phase === 'charge' || P.phase === 'pret') clearInterval(bar.m);
      return P.phase === 'bilan' || P.phase === 'fin' ? '' : P.phase === 'route' && (P.libre || M && M.emporter && M.emporter()) ? 'vol' : 'debut';
    }
    function avancement(p, t) { if (!vivant || !e.ouvert() || coupee()) return; bar.v = max(bar.v, bar.a + (bar.b - bar.a) * borne(nb(p, 0), 0, 1)); if (t) bar.t = t; e.chargement(bar.v, bar.t); }

    pardonne(); var rendNettete = regleNettete(alleger); rend(rendNettete);
    try {
      e = sim.ecran.ouvrir({ titre: P.titre, reglages: R, qualite: o.qualite, echelleFixe: o.echelleFixe, surQuitter: function () { quitter(true); }, surPause: surPause, surLent: alleger,
        surReprendre: relancer, peutReprendre: aReprendre, motReprise: P.libre ? 'Reprendre la sortie' : 'Reprendre à la dernière porte', motGarde: P.libre ? 'Votre sortie est gardée' : 'Votre mission est gardée' });
    } catch (x) { rendNettete(); return Promise.reject(x); }
    e._annuleJeu = true; P.e = e; ecoute(e.canvas, 'webglcontextlost', function () { coupure = true; if (X) X.cache(); });
    var fermeEcran = e.fermer, glEcran = e.renderer.getContext(), creeTexture = glEcran.createTexture, texturesFaites = [];
    glEcran.createTexture = function () { var t = creeTexture.call(glEcran); texturesFaites.push(t); return t; };
    e.fermer = function (x) {
      if (vivant) { finir(null, x); return; }
      if (e.renderer) { texturesFaites.forEach(function (t) { glEcran.deleteTexture(t); }); e.canvas.width = e.canvas.height = 1; }
      texturesFaites.length = 0; fermeEcran.call(e, x);
    };
    /*
     * À plusieurs, « Pause » n’arrête que ma machine (P.halte) : l’image, les amis et mes nouvelles continuent. Seul un téléphone verrouillé, ou une autre appli par-dessus, arrête
     * l’écran pour de bon : chez les autres, ma machine s’arrête là, net. Au retour, on la retrouve de même, à l’arrêt, avec le panneau, et les autres.
     */
    var pauseEcran = e.pause;
    if (ENS) {
      e.pause = function (oui, cause) {
        if (!X || !vivant || P.phase === 'charge' || P.phase === 'pret') { pauseEcran.call(e, oui, cause); return; }
        if (P.halte && (!oui || cause === 'bouton')) { halte(false); if (e.enPause) pauseEcran.call(e, false); return; }
        if (oui && !e.enPause && !P.essai) { halte(true, cause); return; }
        pauseEcran.call(e, oui, cause);
      };
      ecoute(document, 'visibilitychange', function () { if (!document.hidden) setTimeout(versHalte, 0); });
    }
    function versHalte() { if (!vivant || !X || !e.enPause || document.hidden || coupee() || P.essai || P.phase === 'charge' || P.phase === 'pret') return; if (P.cache) QP.immobiliser(moi.v); P.cache = false; P.halte = !P.panneau; pauseEcran.call(e, false, 'halte'); C.cmd.visible(false); }
    /* l’hôte, tant qu’un autre est en piste : c’est par son téléphone que tout passe, il ne s’éteint pas */
    function porteLesAutres() { return ENS.role === 'h' && ENS.joueurs.some(function (j) { return !j.moi && j.la && j.ou === 'sortie'; }); }
    function halte(oui, cause) {
      if (P.halte === oui || !C) return;
      if (oui && (P.panneau || P.phase === 'podium')) { if (cause === 'retour') setTimeout(quitter, 0); return; }
      P.halte = oui; lacheRegard(); C.cmd.visible(!oui && P.phase === 'route' && !P.panneau); X.visible(!oui && P.phase !== 'podium');
      if (!oui) { P.arret = true; fermerCarte(); if (P.pause) { P.pause.fermer(); P.pause = null; } return; }
      C.conseille(null); if (cause === 'pose') P.neutre = true; ouvrirPause(cause === 'pose' ? 'Téléphone posé' : '');
      if (cause === 'pose') noter('Reprenez le téléphone en main\u00a0: cette position sera la ligne droite.'); else if (!R.inclinaison && perdu) noter(pourquoiDoigt());
    }
    function reveille() { if (e.enPause || P.halte) e.pause(false); }

    /*
     * La barre avance seule. Et deux fois par seconde, on attend que la carte graphique ait fini ce qu’on lui a déjà donné : sur un téléphone lent, des secondes de travail s’empilent devant elle, et
     * Safari tient l’image pour perdue dès qu’une réponse tarde plus de quinze secondes (mesuré : tests/safari/crampons_puce.js).
     */
    bar.m = setInterval(function () {
      var x; bar.v += (bar.b - bar.v) * 0.05; if (!e.ouvert()) return; e.chargement(bar.v, bar.t); if (coupee()) return;
      glEcran.finish(); x = glEcran.getError(); if (x && !coupee()) console.error('Crampons : la carte graphique refuse (' + x + ')');
    }, 500);
    scene = P.scene = new THREE.Scene();
    e.renderer.info.autoReset = false; rend(function () { e.renderer.info.autoReset = true; });                /* une image fait plusieurs rendus (ombres, reflets) : on les compte ensemble */

    /* ================================================================ le chargement */
    var prepSon = sim.quadSons && sim.quadSons.preparer ? Promise.resolve(sim.quadSons.preparer(idVeh)).then(null, function () { }) : null;
    function charger() {
    return Promise.resolve().then(function () {
      etape(0.55, 0.64, 'Le relief se déplie…');
      return terrain();
    }).then(function () {
      var q = { humidite: meteo ? nb(meteo.humidite, 0) : 0, formes: RES.formes }, s = sim.quadMissions && sim.quadMissions.sol ? sim.quadMissions.sol(qui) : null, k, d;
      ouvert(); for (k in s) q[k] = s[k]; if (L && !s) q.bourbiers = mares(idCarte, RES.carte.x0, RES.carte.z0);
      S = P.S = sim.quadSol.creer(RES.carte, q); rend(function () { if (S && S.detruire) S.detruire(); });
      return attends(0);
    }).then(function () {
      ouvert(); nouvelleMission();
      if (!M && !P.libre) throw erreur('mission', 'Cette mission n’est pas encore prête.');
      if (ENS) {
        P.paquets = o.paquets;
        X = P.ens = creerEnsemble({ E: ENS, P: P, modele: function (id, q) { return Promise.resolve().then(function () { return monte(id, q); }); }, essuyer: essuyer, sauter: sauter, poser: poserLa, joue: joue, secoue: secoue, bruit: function (nom, q) { if (P.bruits && P.bruits.jouer) P.bruits.jouer(nom, q); },
          panneau: function (classe, html) { if (P.pause) reveille(); if (P.panneau) P.panneau.fermer(); P.panneau = panneau(e, classe, html, agir); return P.panneau; }, encore: encore, sortie: o.sortie, epreuve: o.epreuve, prochaine: o.prochaine, repris: !!o.reprise });
        rend(X.detruire); if (M && !o.garde && (o.garde = X.garde(M))) { o.reprise = o.garde.reprise; o.dejaEssaye = true; }
      }
      if (M && o.garde && o.garde.etats.length !== M.passages.length) { efface(); o.garde = o.reprise = null; o.dejaEssaye = false; }      /* gardée avant une mise à jour qui a changé le parcours : on repart du départ */
      if (M && o.garde) M.retrouver(o.garde);
      var d = o.reprise || (X ? X.depart(M, depart()) : depart());
      return new Promise(function (ok, non) {
        (function pas() { try { ouvert(); S.fenetre.suivre(d.x, d.z, 12, 0, 0); } catch (x) { non(x); return; } if (S.fenetre.reste) (sim.charge && sim.charge.ceder || setTimeout)(pas, 0); else ok(d); })();
      });
    }).then(function (d) {
      ouvert();
      moi = P.moi = { role: 'moi', id: idVeh, nom: '', v: naitre(d), m: null, F: F }; P.machines.push(moi);
      if (o.reprise) QP.replacer(moi.v, d);
      if (M) { poser(); if (prepSon) prepSon = Promise.resolve(sim.quadSons.preparer([idVeh].concat(M.autres.map(function (a) { return a.id; }), X ? X.machines() : []))).then(null, function () { }); }
      else if (X && prepSon) prepSon = Promise.resolve(sim.quadSons.preparer([idVeh].concat(X.machines()))).then(null, function () { });
      if (P.libre) P.lieu = lieuDe(d);
      etape(0.64, 0.83, 'Le paysage s’installe…');
      return sim.quadDecor.creer({ THREE: THREE, renderer: e.renderer, scene: scene, donnees: o.donnees, paquets: o.paquets, sol: S, carte: RES.carte, qualite: e.qualite, heure: heureJ, meteo: meteo, depart: { x: moi.v.x, z: moi.v.z }, vivant: vit, progres: avancement });
    }).then(function (d) {
      D = P.D = d; rend(function () { d.detruire(); }); ouvert();
      if (D.gabarit) D.gabarit(F.gabarit.L / 2, F.gabarit.l / 2, F.garde);
      etape(0.83, 0.92, 'La garrigue se prépare…');
      return sim.quadNature.creer({ THREE: THREE, renderer: e.renderer, scene: scene, monde: D.monde, sol: S, paquets: o.paquets, habiller: D.habiller, qualite: e.qualite, fenetre: D.fenetre, x: moi.v.x, z: moi.v.z, vivant: vit, progres: avancement });
    }).then(function (x) {
      var l, p = Promise.resolve();
      n = P.n = x; rend(function () { x.detruire(); }); ouvert(); D.nature = n;
      etape(0.92, 0.95, 'On sort la machine du garage…');
      p = p.then(function () { return habit(moi, { couleur: couleur, tenue: X ? X.tenue() : undefined, pilote: true, passager: !!(L && L.passager) }); });
      l = M ? M.autres : [];
      l.forEach(function (a) { p = p.then(function () { var w = { role: a.role, id: a.id, nom: a.nom, v: a.v, m: null, F: QP.VEHICULES[a.id] }; P.machines.push(w); return habit(w, { couleur: a.couleur, pilote: a.pilote !== false, loin: a.role === 'rival' }); }); });
      if (X) { rend(X.detruire); p = p.then(function () { ouvert(); X.amis.forEach(function (a) { P.machines.push(a); }); return X.preparer(); }); }
      return p.then(fantomeDe);
    }).then(function () { ouvert(); installer(); return chauffer(); }).then(function () { return prepSon ? Promise.race([prepSon, attends(4000)]) : null; }).then(function () {
      ouvert(); jeu = P; P.phase = 'pret'; glEcran.createTexture = creeTexture; texturesFaites.length = 0;      /* prête : chaque pièce rend désormais les siennes */ P.finir = finir; P.H = H; P.C = C; P.T = T; P.G = G; P.image = image; P.dessiner = dessiner; sim.test = TEST;
      return R.inclinaison ? Promise.race([Promise.resolve(o.accord || 'ok').then(null, function () { return 'refuse'; }), attends(20000)]) : '';
    }).then(function (accord) {
      ouvert(); clearInterval(bar.m); e.chargement(1, 'En route');
      priseEnMain(accord || 'refuse', function () { if (X || P.libre || o.dejaEssaye || o.connue && !o.tour) partir(); else exposer(); });
      e.boucle(function (dt) { try { image(dt); } catch (x) { aReprendre(); if (X) X.cache(); throw x; } });      /* une avarie : le moteur se tait avant que l’écran ne le dise, et ma machine s’arrête chez les autres */
    }).then(null, function (x) { if (!vivant) return; if (coupee()) { clearInterval(bar.m); return; } finir(null); throw x; });
    }

    /* ---------- le terrain : ce qui attend le réseau d’abord, puis le calcul ; ou la réserve ---------- */
    function terrain() {
      var p = o.paquets, base = 'cartes/' + idCarte, fin = !!(p.a && p.a(base + '-fin.bin')), id = idCarte + (fin ? '+' : '');
      clearTimeout(RES.minuteur);
      if (RES.id !== id || !RES.pret) {
        oublier(); RES.id = id; RES.suit = avancement;
        RES.pret = Promise.all([p.tampon(base + '-relief.bin'), p.tampon(base + '-sol.bin'), p.tampon('nature/roches.bin'), fin ? p.tampon(base + '-fin.bin') : null]).then(function (t) {
          if (RES.id !== id || !RES.suit) throw quitte();                                                /* plus personne ne l’attend : le calcul ne commence pas */
          function lire(relief, sol, fine) { return sim.quadSol.decoder({ id: idCarte, relief: relief, sol: sol, fin: fine }, { surPart: function (a, b) { if (RES.id === id && RES.suit) RES.suit(a, b); } }); }
          return lire(t[0], t[1], t[3]).then(null, function (x) {                                        /* la haute finesse n’est qu’un plus : illisible, elle s’en va, et l’on roule sans */
            if (!t[3] || RES.id !== id) throw x;
            console.error(x); if (sim.quadCharge && sim.quadCharge.jeter) sim.quadCharge.jeter({ chemin: base + '-fin.bin' });
            return Promise.all([p.tampon(base + '-relief.bin'), p.tampon(base + '-sol.bin')]).then(function (u) { return lire(u[0], u[1], null); });
          }).then(function (c) {
            if (RES.id === id) { RES.carte = c; RES.formes = sim.quadNature.formes ? sim.quadNature.formes(t[2]) : null; }
          });
        }).then(null, function (x) {
          if (RES.id === id) oublier();
          if (x && typeof x.code === 'string') throw x;
          console.error(x);                                                                              /* un fichier entier, mais illisible : lequel ? On le nomme, le menu le reprendra */
          return p.tampon(base + '-relief.bin').then(function (t) { return sim.quadRelief.decoder(t); }).then(function () { return '-sol.bin'; }, function () { return '-relief.bin'; }).then(function (q) { throw erreur('abime', 'Un fichier du terrain est abîmé. Touchez encore une fois pour le reprendre.', base + q); });
        });
      }
      RES.suit = avancement;
      return RES.pret;
    }
    function nouvelleMission() {
      M = P.M = sim.quadMissions ? sim.quadMissions.creer(qui, S, { vehicule: idVeh, couleur: couleur, ms: 0.6, aide: P.regl.niveau }) : null;      /* ses rivaux roulent avec la même aide que lui */
      P.regl.seul = !!(M && M.def && M.def.seul);                                                          /* les leçons qui apprennent ces touches : la machine n’engage rien d’elle-même */
      P.etoilesTemps = o.tour && o.tour.meilleur ? 'À battre\u00a0: ' + duree(o.tour.meilleur.t, true) + ', par ' + o.tour.meilleur.nom : M && M.or ? 'Temps d’or\u00a0: ' + duree(M.or, false) : '';
    }
    function depart() {
      var l = S.departs, q = l[0], i;
      if (M) q = M.depart; else for (i = 0; i < l.length; i++) if (L && l[i].id === L.depart) q = l[i];
      return { x: q.x, z: q.z, cap: P.libre && !X ? versLeBut(S, q, o.franchis) : q.cap, mode: q.mode || (F.motrices === '4' ? '4rm' : '2rm'), gamme: q.gamme || 'H' };
    }
    function lieuDe(d) { var l = S.departs.concat(S.lieux || []), i, q = '', m = 500 * 500, t; for (i = 0; i < l.length; i++) { t = (l[i].x - d.x) * (l[i].x - d.x) + (l[i].z - d.z) * (l[i].z - d.z); if (t < m) { m = t; q = l[i].nom; } } return q; }
    function naitre(d) { return QP.creer(idVeh, S, { x: d.x, z: d.z, cap: d.cap, charge: M && M.charge ? M.charge.kg : 0, passager: !!(L && L.passager) }); }
    /* le modèle d’une machine ; s’il faut la retirer en cours de route, elle rend tout */
    function habit(w, q) { return monte(w.id, q).then(function (m) { w.m = m; rend(function () { w.m = null; m.detruire(); }); }); }
    function monte(id, q) {
      ouvert(); q.THREE = THREE; q.renderer = e.renderer; q.paquets = o.paquets; q.habiller = D.habiller; q.qualite = e.qualite; q.sol = S; q.carte = D.monde.quad.uniformes; if (q.pilote === undefined) q.pilote = true;
      return Promise.resolve(sim.quadModeles.creer(id, q)).then(function (m) { if (!vivant) { m.detruire(); throw quitte(); } scene.add(m.groupe); if (m.mouiller && meteo && meteo.pluie) m.mouiller(min(1, meteo.pluie)); else if (m.salir && !q.fantome) m.salir(0, 0.05, piste()); if (m.groupe.parent === null) scene.add(m.groupe); return m; });
    }
    function piste() { var l = sim.quadSol.NATURES, n = l[S.sonde(moi.v.x, moi.v.z, {}).t]; return (n && n.poussiere > 0.5 ? n : l[3]).couleur; }      /* elle est venue par la piste : un voile de sa poussière au bas de caisse */
    /* le fantôme : une machine de loin, translucide, menée par son relevé */
    function fantomeDe() {
      var t = o.fantome && !P.libre ? lireFantome(S, o.fantome) : null, w;
      if (!t) return null;
      w = { role: 'fantome', id: t.id, nom: '', v: QP.creer(t.id, S, { x: moi.v.x, z: moi.v.z, cap: moi.v.cap, detail: 'leger' }), m: null, F: QP.VEHICULES[t.id] };
      return habit(w, { fantome: '#9fdcff', loin: true, couleur: '#9fdcff' }).then(function () { P.fantome = { releve: t, w: w }; P.machines.push(w); }, function (x) { if (x && x.code === 'annule') throw x; console.error(x); });
    }

    /* ---------- tout ce qui est à nous ---------- */
    function installer() {
      var d = M && o.garde ? M.reprise : P.libre && o.reprise && o.reprise.mode ? o.reprise : depart(), i;
      etape(0.95, 0.955, 'Derniers réglages…');
      rend(poserStyles());
      H = creerAffichage(e, { vehicule: idVeh, reglages: R, ensemble: !!X }); rend(H.detruire);
      C = creerMains(e, { F: F, R: R, H: H, treuil: { appui: function () { return X && X.retenu() ? true : T.appui(); }, peut: function () { return T.peut(); }, pris: function () { return T.pris(); }, lacher: function () { T.lacher(); }, tenu: function () { return !!X && !!X.tire && !moi.v.treuil; }, delivrer: function () { X.lacher(moi.v); } }, redresser: redresser, vue: vueSuivante, actif: function () { return P.phase === 'route' && !P.fige && !P.halte; }, cran: function () { return /^Débloquez/.test(consigne()) ? '4rm' : ''; }, klaxon: X ? X.klaxonner : null }); rend(C.detruire); if (X) C.cmd.el.classList.add('ensemble');
      K = P.K = creerCameras({ sol: S, F: F, eau: function (x, z) { return D.effets && D.effets.surfaceEau ? D.effets.surfaceEau(x, z) : S.eau(x, z); }, direction: function () { return C.joueur.direction; } });
      K.choisir(R.vue);
      OT = { sol: S, F: F, v: moi.v, H: H, scene: scene, habiller: D.habiller, autres: function () { return P.machines; }, ancres: function () { return M && M.ancres || null; }, refuse: function () { C.cmd.refuse('treuil'); }, voulu: function (A) { var a = X && X.enPeine(); if (a) return A.vehicule === a.v; return !!M && !P.libre && (!!(M.cible && M.cible.genre === 'vehicule' && M.cible.distance < 16) || TREUIL.test(consigne())); }, plante: function () { return tPlante > 1.5 && !barre && !ecole(); }, premier: function () { if (R.vus.treuil) return false; vu('treuil'); return true; } };
      if (X) { OT.accrocher = X.accrocher; OT.decrocher = X.lacher; OT.tireur = X.tireur; }
      T = creerTreuil(OT); rend(T.detruire);
      G = creerFanions({ habiller: D.habiller, scene: scene, sol: S }); rend(G.detruire); if (meteo && meteo.vent) G.vent(meteo.vent.de, meteo.vent.force);
      if (M && M.charge) { P.charge = creerCharge({ habiller: D.habiller, scene: scene, sol: S, modele: moi.m, F_id: idVeh, v: moi.v }, M.charge, M.def && M.def.charge); rend(function () { if (P.charge) P.charge.detruire(); }); }
      if (M && !P.libre && f && f.chrono && !X) { P.rec = enregistreur(S, idVeh); P.rec.neuf(null); }
      if (P.libre) { P.balade = creerBalade({ sol: S, H: H, v: moi.v, faits: o.franchis, garde: function (t) { o.franchis = t; if (o.regler) o.regler('franchis:' + idCarte, t); } }); if (!o.reprise) P.balade.partir(); else { P.balade.distance = o.reprise.distance || 0; P.balade.passes = o.reprise.franchis || 0; P.but = o.reprise.but || null; if (o.reprise.choisi >= 0) P.balade.choisir(P.balade.liste[o.reprise.choisi]); } }
      if (sim.sons) {
        try { if (root.navigator.audioSession) { root.navigator.audioSession.type = 'playback'; rend(function () { root.navigator.audioSession.type = 'auto'; }); } } catch (x) { /* iPhone plus ancien */ }
        P.sons = sim.sons.creer(); rend(function () { P.sons.detruire(); P.sons = null; });
        if (sim.quadSons) { P.bruits = sim.quadSons.creer({ sons: P.sons, vehicule: idVeh, passager: !!(L && L.passager), sol: S, heure: heureJ, meteo: meteo, volume: R.son }); rend(function () { P.bruits.detruire(); P.bruits = null; }); }
      }
      P.voile = cree('qj-voile', e.el); rend(function () { if (P.voile.parentNode) P.voile.parentNode.removeChild(P.voile); });
      rend(function () { if (P.topo && P.topo.detruire) P.topo.detruire(); });
      if (X) X.poser();
      C.neuf(d.mode, d.gamme); C.cmd.visible(false); H.visible(false);
      for (i = 0; i < P.machines.length; i++) if (P.machines[i].role === 'fantome') P.machines[i].m.groupe.visible = false;
      rend(e.surTaille(function (l, h) { if (!vivant) return; K.cam.aspect = l / max(1, h); K.cam.updateProjectionMatrix(); H.placer(); K.bas = H.bas; cadrer(); if (P.volet) P.volet.taille(); }));
      regardLibre(); ecoute(root, 'deviceorientation', capteurRevenu);
    }

    /* ---------- derrière le rideau : le sol autour de la machine, tous les nuanceurs, une première image ---------- */
    var EFFETS = ['poussiere', 'boue', 'eau', 'cailloux', 'fumee', 'vapeur', 'feuilles', 'etincelles'];
    function pret(x, z) { return Promise.all([Promise.resolve(n.preparer ? n.preparer(x, z) : true), Promise.resolve(D.preparer(x, z, K.cam))]).then(null, function (y) { if (vivant && !(y && y.code === 'annule')) console.error(y); }); }      /* abandonnée (reparti ailleurs, ou jeu quitté) : ce n’est pas une faute */
    /* la carte graphique ne prépare une matière qu’à son premier dessin : ici, une fois chacune, dans quatre pixels, même cachées ou hors de vue ; puis tout est remis */
    function revue(r, scene, cam, seul) {      /* seul : cet objet-là, le reste de la scène étant caché (essuyer) */
      var fait = [], vus = {}, v = r.getViewport(new THREE.Vector4()), c = r.getScissor(new THREE.Vector4()), t = r.getScissorTest(), k, q;
      function mets(o, n, x) { if (o[n] !== x) { fait.push(o, n, o[n]); o[n] = x; } }
      (seul || scene).traverse(function (ob) {
        var g = ob.geometry, a = ob.material, p, b; if (!g || !g.attributes || !a || !a.uuid || !ob.layers.mask) return;
        b = g.index || g.attributes.position; if (b && !b.count) return;
        k = a.uuid + (ob.isInstancedMesh ? 'i' : '') + (ob.receiveShadow ? 'o' : ''); for (p in g.attributes) k += p + g.attributes[p].itemSize + (g.attributes[p].normalized ? 'n' : '');
        if (vus[k]) return; vus[k] = 1;
        for (p = ob; p; p = p.parent) mets(p, 'visible', true);
        mets(ob, 'frustumCulled', false);
        if (ob.isInstancedMesh) mets(ob, 'count', Math.max(1, ob.count)); else if (g.isInstancedBufferGeometry) mets(g, 'instanceCount', Math.max(1, g.instanceCount));
        if (g.drawRange.count < 3) mets(g, 'drawRange', { start: 0, count: 3 });
      });
      try { r.setViewport(0, 0, 2, 2); r.setScissor(0, 0, 2, 2); r.setScissorTest(true); r.render(scene, cam); }
      catch (x) { console.error(x); } finally { while (fait.length) { q = fait.pop(); k = fait.pop(); fait.pop()[k] = q; } r.setViewport(v); r.setScissor(c); r.setScissorTest(t); }
    }
    /* une machine arrivée en route : elle seule passe devant la carte graphique, avec les lumières ; ni le terrain, ni les ombres */
    function essuyer(m) {
      var r = e.renderer, l = scene.children, k = [], i, a = r.shadowMap.autoUpdate, b = r.shadowMap.needsUpdate;
      for (i = 0; i < l.length; i++) if (l[i] !== m.groupe && !l[i].isLight && l[i].visible) { k.push(l[i]); l[i].visible = false; }
      r.shadowMap.autoUpdate = r.shadowMap.needsUpdate = false; revue(r, scene, K.cam, m.groupe); r.shadowMap.autoUpdate = a; r.shadowMap.needsUpdate = b;
      while (k.length) k.pop().visible = true;
    }
    function chauffer() {
      var v = moi.v, r = e.renderer, i;
      etape(0.955, 0.975, 'Le terrain se pose…');
      K.film(P.libre ? '' : 'depart'); K.saut(); K.maj(0.016, v, moi.m, D.monde);
      return pret(v.x, v.z).then(function () {
        ouvert(); etape(0.975, 1, 'Prêt à rouler');
        for (i = 0; i < 4; i++) { S.fenetre.suivre(v.x, v.z, 8, 0, 0); anime(0.05); }
        /* tout ce qui pourra se montrer un jour se montre maintenant : c’est là que la carte graphique apprend à le dessiner, pas au premier gué */
        T.montrerTout(); G.montrerTout(v.x, v.y, v.z);
        for (i = 0; i < EFFETS.length; i++) D.effet(EFFETS[i], v.x + 1, v.y + 0.6, v.z + 1, 0.5, 0, 1, 0);
        var tous = P.machines.map(function (w) { return w.m; }).concat(X ? X.reserve() : []).filter(Boolean);
        tous.forEach(function (m) { m.groupe.visible = true; });
        return Promise.race([Promise.all(tous.map(function (m) { return m.compiler ? m.compiler(K.cam, scene) : null; }).concat(r.compileAsync ? [r.compileAsync(scene, K.cam)] : [])), attends(8000)]).then(null, function (x) { console.error(x); });
      }).then(function () {
        ouvert(); D.maj(0.016, K.cam, v); revue(r, scene, K.cam); r.render(scene, K.cam);
        return attends(30);
      }).then(function () {
        ouvert(); if (D.effets && D.effets.vider) D.effets.vider();
        P.machines.forEach(function (w) { if (w.m && (w.role === 'fantome' || w.role === 'ami')) w.m.groupe.visible = false; }); if (X) X.reserve().forEach(function (m) { m.groupe.visible = false; });
        T.maj(0); G.vider(); G.regler(M); K.saut(); dessiner(0.016);
      });
    }

    /* ================================================================ l’inclinaison : autorisation, prise en main du premier départ, capteur perdu */
    /* accord : la réponse du téléphone, demandée dans le geste « En route ». Un refus ou un capteur absent ne changent pas le choix gardé du joueur : cette sortie se fait au doigt */
    function priseEnMain(accord, suite) {
      var I = sim.inclinaison, non = accord !== 'ok';
      if (!R.inclinaison) { suite(); return; }
      if (!C.cmd.inclinaison) { auDoigt(''); suite(); return; }
      if (non && refusDit) { auDoigt('Inclinaison refusée\u00a0: vous conduisez au doigt'); suite(); return; }
      if (!non && (R.vus['prise-en-main'] || o.dejaEssaye)) { suite(); return; }
      refusDit = non; P.phase = 'essai'; K.film('essai'); K.saut();
      P.essai = creerEssai(e, C.cmd.inclinaison, non, function (m) {
        P.essai = null; if (!vivant) return;
        if (m === 'incliner') vu('prise-en-main');
        else { if (!I.raison || (I.raison === 'muet' && !(root.DeviceOrientationEvent && root.DeviceOrientationEvent.requestPermission))) { vu('prise-en-main'); garder('inclinaison', false); } auDoigt(''); }
        suite();
      });
    }
    function vu(nom) { if (R.vus[nom]) return; R.vus[nom] = 1; if (o.regler) o.regler('vu:' + nom, true); }
    function garder(cle, val) { R[cle] = val; if (o.regler) o.regler(cle, val); }
    function auDoigt(texte) { R.inclinaison = false; C.cmd.regler({ inclinaison: false }); H.placer(); if (texte) P.mot = texte; }
    var tMuet = 0, perdu = false, capDe = -9, capVu = -9, pouce = false, tTravers = 0;
    function veilleCapteur(dt) {
      var i = C.cmd.inclinaison;
      tMuet = R.inclinaison && i && i.muet() ? tMuet + dt : 0;
      if (tMuet > 1.4) { tMuet = 0; perdu = true; pouce = false; secoue('medium'); auDoigt(''); H.toast('Capteur muet\u00a0: vous conduisez au doigt', 'mal'); }
      if (R.inclinaison && i && i.pose && i.pose() && P.phase === 'route' && !P.forcer && abs(moi.v.vitesse) > 1) e.pause(true, 'pose');
      tTravers = R.inclinaison && i && P.phase === 'route' && !i.muet() && !C.cmd.capteur.centre ? tTravers + dt : 0;
      if (tTravers > 3) { tTravers = -60; H.toast('Redressez l’image pour conduire', 'aide'); }
    }
    /* le capteur reparle : une seconde de mesures suivies, et l’on reprend l’inclinaison, sauf si le joueur s’est mis au pouce entre-temps */
    function capteurRevenu(ev) {
      var t = heure();
      if (!perdu || !vivant || e.enPause || P.phase !== 'route' || typeof ev.beta !== 'number') return;
      if (t - capVu > 1.2) capDe = t; capVu = t; if (t - capDe < 1) return;
      perdu = false;
      if (pouce) { H.toast('L’inclinaison est revenue\u00a0: voyez la pause', 'long'); return; }
      R.inclinaison = true; C.cmd.regler({ inclinaison: true }); P.neutre = P.arret = true; H.placer(); H.toast('L’inclinaison est revenue', 'long');
    }

    /* ================================================================ l’exposé, le départ */
    function exposer() {
      P.phase = 'expose'; K.film('depart'); K.saut(); C.cmd.visible(false); H.visible(false);
      P.panneau = panneau(e, 'qj-p-depart', htmlDepart(P, o.tour), agir); cadrer();
    }
    /* le carton est posé : la machine se met au milieu de ce qu’il laisse */
    function cadrer() { var c = P.panneau && P.panneau.el.querySelector('.qj-carte'); if (c && c.offsetWidth) K.libre = borne(c.offsetLeft / max(1, e.l), 0.36, 0.7); suite(c && c.querySelector('.corps')); if (P.pause) { c = P.pause.el.querySelectorAll('.sim-defile'); suite(c[0]); suite(c[1]); } }
    /* un carton trop long pour l’écran : le conseil s’en va d’abord ; s’il en reste, le bas s’efface, et l’on voit qu’il y a une suite */
    function suite(q) { if (!q) return; q.classList.remove('serre'); q.classList.remove('suite'); if (q.scrollHeight > q.clientHeight + 2) q.classList.add('serre'); if (q.scrollHeight > q.clientHeight + 2) q.classList.add('suite'); }
    function partir() {
      fermePanneaux(); reveille();
      P.phase = 'route'; K.film(''); C.cmd.visible(true); P.neutre = P.arret = lance = true; H.visible(true); H.neuf(); joue('declic', { volume: 0.5 });
      if (P.rec) P.rec.neuf(null);
      if (X) { K.saut(); if (!X.partir()) { P.res = null; X.encore(); return; } }                         /* l’hôte a déjà ouvert une autre sortie : on la rejoint */
      if (P.mot) { H.toast(P.mot, 'mal'); P.mot = ''; } else if (X) { lecon = 0; return; } else if (P.libre) H.toast(P.balade.accueil() || P.lieu || 'Bonne route', 'long');
      lecon = R.vus.pedales ? 0 : 1; references();
    }

    /* ================================================================ une image */
    var PT = { x: 0, y: 0, z: 0 }, PU = { x: 0, y: 0, z: 0 }, V3 = new THREE.Vector3(), NO = { x: 0, y: 1, z: 0 }, tB = 0, tLent = 0, tVib = 0, tPlante = 0, tCouche = 0, couche = false, COUCHE = /^Couché/, tBord = 0, bAvant = 1e9, pres = false, tRoute = 0, lance = false, lecon = 0, tLecon = 0, choix = { secours: false, plante: false, texte: 'Relever', recule: false, decroche: false }, wAir = [0, 0, 0, 0], wPat = [0, 0, 0, 0];
    var ARRET = { direction: 0, gaz: 0, freins: 0, arriere: false, mode: '2rm', blocageAr: false, gamme: 'H', treuil: 0, penche: { avant: 0, cote: 0 }, debout: 0, monter: false, descendre: false, parking: true, neutre: false, boite: 'auto', glisse: 0 };
    var MI = new Float64Array(24 * 4), nMi = 0, iMi = 0;                                                  /* les miettes : les derniers endroits où elle roulait bien, tous les deux mètres */
    var top = 0;
    function chrono(poste) { var t = heure() * 1000; if (poste) P.mesure[poste] += (t - top - P.mesure[poste]) * 0.05; top = t; }      /* moyennes glissantes, seulement à l’atelier */

    function image(dt) {
      if (!vivant) return;
      if (P.gel) { if (P.gel !== e.echelle) { P.gel = e.echelle; dessiner(0); } return; }                 /* l’écran a changé de finesse : il s’est vidé */
      var k;
      if (dt > 0 && P.arret) { P.arret = false; k = C.cmd.inclinaison; if (k && P.neutre) k.reprendre(); else if (k) k.garder(35); P.neutre = false; }      /* pause : le « tout droit » d’avant reste le bon, sauf si le téléphone n’est plus tenu pareil */
      if (dt > 0 && P.reprend > 0) {
        P.reprend -= dt; k = P.reprend > 0 ? Math.ceil(P.reprend * 2) : 0;
        if (k !== P.nReprend) { P.nReprend = k; if (k) { H.toast(String(k), 'compte'); joue('bip', { volume: 0.4 }); } }
        if (k) { C.lire(dt, moi.v); dessiner(0); return; }
      }
      if (dt > 0) avance(dt, 2.2);
      if (vivant) dessiner(dt);
      if (!vivant || !(dt > 0)) return;
      peine(dt);
      /* une carte oubliée une minute (dix au podium, où l’on attend la course d’après, comme au salon) : seul, l’écran s’arrête ; à plusieurs l’image continue, mais le téléphone peut s’éteindre. On roule de nouveau, par un bouton, une manette ou parce que l’hôte repart, ou un ami arrive chez l’hôte : il reste allumé */
      if (!P.panneau && !P.essai && !P.halte || oubli && porteLesAutres()) { tCarton = 0; if (oubli) { oubli = false; e.repos(false); } }
      else if ((tCarton += dt) > (X && P.phase === 'podium' ? 600 : 60)) { tCarton = 0; if (!X) e.pause(true, 'carton'); else if (!porteLesAutres()) { oubli = true; e.repos(); } }
    }
    /* ce que l’étape demande, et quelques mots que l’on y cherche */
    var TREUIL = /treuil|accrochez/i, DEJA = /2RM|4RM|bloqu|gamme|courte|longue|touchez [HL]\b/i, BOITE = /^(4rm|2rm|bloque|L|H)$/, GESTE = /^(balancer|recule|avance|treuil|contourne|pousser)$/;
    function consigne() { var q = M && !P.libre && M.etapes[M.etape]; return q ? q.texte : ''; }
    /* une leçon qui n’a pas parlé du treuil : le proposer là dérouterait */
    function ecole() { return !!M && !P.libre && M.genre === 'ecole' && !TREUIL.test(consigne()); }
    /* commandes, conduite, sol, règles */
    function avance(dt, ms) {
      var v = moi.v, j, d = dt * P.ralenti, roule = P.phase === 'route' && !(M && M.compte > 0), q, i, tenu, court, rangee = !!X && P.phase !== 'route' && P.phase !== 'essai';      /* rangée : on regarde un ami, ou le podium ; pendant la prise en main, elle suit les mains */
      if (P.mesurer) chrono('');
      j = C.lire(dt, v); if (perdu && abs(j.direction) > 0.08) pouce = true;
      if (P.forcer) { q = P.forcer(dt, j, v); if (q && q !== j) for (i in q) j[i] = q[i]; }                /* le conducteur du banc d’essai peut ne dire que ce qu’il change */
      if (P.mesurer) chrono('commandes');
      if (X) { X.lire(dt); X.regles(dt); if (!vivant) return; if (P.fige) X.envoyer(v, true); }            /* les amis d’abord, et ce qui vient de changer ; eux n’attendent pas la fin de mon fondu : ma machine s’y arrête */
      if (P.fige) return;                                                                                  /* pendant un fondu, le monde attend */
      tenu = !!X && (P.halte || P.phase !== 'route' || X.retenu()); if (tenu) roule = false;
      court = tenu && P.halte && P.phase === 'route' && !X.retenu() && abs(v.vitesse) > 0.3;                /* « Pause » en plein élan : elle freine, et court encore cinq à quinze mètres. Une porte, l’arrivée franchies là comptent */
      if (P.phase === 'fin' || P.phase === 'bilan' || X && P.halte || rangee) { j.gaz = 0; j.treuil = 0; j.direction = 0; j.freins = 0.7; roule = v.vitesse > 0.8; }
      if (roule) { P.ordres = QP.aider(v, j, P.regl, d, P.ordres); q = X ? X.tient(j, d) : ''; if (q) { P.ordres.freins = 1; P.ordres.gaz = 0; P.ordres.parking = q === 'cable'; } contacts(); if (X) X.toucher(v); QP.pas(v, P.ordres, d); }
      else if (rangee && (tCale = v.vitesse < 0.05 && v.vitesse > -0.05 ? tCale + d : 0) > 1.5) v.evenements.length = 0;      /* elle ne bouge plus : on ne la calcule plus */
      else { ARRET.direction = P.phase === 'bilan' ? 0 : j.direction; ARRET.mode = j.mode; ARRET.gamme = j.gamme; if (X) { retenir(ARRET, v, tenu, d); X.toucher(v, tenu); } ARRET.neutre = P.phase === 'route' && !P.halte; ARRET.gaz = ARRET.neutre ? j.gaz : 0; QP.pas(v, ARRET, d); }      /* le guidon répond toujours ; pendant « trois, deux, un », le moteur aussi, au point mort */
      v.feux = v.freins > 0.04; v.plante = tPlante > 2;                                                            /* le feu stop, et « il ne s’en sort pas », tels que les autres téléphones les verront (§ 8.3) ; à l’écran, quad-modeles.js allume le feu au même seuil */
      if (X) X.envoyer(v);
      if (P.essai) P.essai.maj(dt);
      if (P.mesurer) chrono('physique');
      fenetres(ici(), ms);
      if (P.mesurer) chrono('sol');
      if (P.phase === 'route' && (!tenu || court)) {
        tRoute += d;
        if (lance && j.gaz > 0.05) { lance = false; K.vite(); if (C.cmd.inclinaison && C.cmd.inclinaison.garder) C.cmd.inclinaison.garder(20); }      /* premier coup de gaz : la caméra est derrière tout de suite, et le guidon est bien où sont les mains */
        if (M) { M.conduire(d, v); if (X) X.heure(M, d); q = M.maj(v, j, d); if (X) X.apres(); else if (SEUL && M.passage > nGarde) range(); annonce(); if (q !== 'encours') { if (X) { halte(false); X.arrive(q === 'gagne'); } else arrivee(q === 'gagne'); } }
        if (P.balade) P.balade.maj(d);
        if (P.rec && M.parti) P.rec.maj(v, d);
        if (!vivant) return;
        if (P.phase === 'route' && !court) { surveiller(d, j); bords(d); enseigner(d, j); }
      } else if (P.phase === 'fin') { if (M) M.conduire(d, v); P.tFin += dt; if (P.tFin > 0.9) P.ralenti = min(1, P.ralenti + dt * 1.4); if (P.tFin > 1.5) bilan(); }
      if (!vivant) return;
      if (P.fantome) { i = M && M.parti && P.phase === 'route' && rejouer(S, P.fantome.releve, M.temps, P.fantome.w.v, d); P.fantome.w.m.groupe.visible = i; }
      T.maj(d); secousses(d);
      if (P.mesurer) chrono('mission');
    }
    /* Le sol fin sous chaque machine. Les fenêtres se partagent un seul brouillon (quad-sol.js) : deux qui avancent dans la même image effacent chacune le travail de l’autre, et aucune ne finit.
       Une seule à la fois, donc : la mienne d’abord ; pleine, elle laisse la place aux autres, à tour de rôle. D’elles-mêmes, elles ne se remplissent plus que d’un coup, sous un fondu */
    var FEN = [], iFen = 0, tCale = 0;
    function ici() { return X && X.vu && P.phase === 'spectacle' ? X.vu.v : moi.v; }                          /* autour de qui le monde se tient prêt : moi, ou l’ami que je regarde */
    function poser() {
      M.placer(); FEN.length = iFen = 0;
      M.autres.forEach(function (a) { var f = a.fenetre, s; if (!f) return; if (!f.peuAPeu) { s = f.peuAPeu = f.suivre; f.suivre = function (x, z, ms, vx, vz) { return ms > 1e6 ? s.call(f, x, z, ms, vx, vz) : 0; }; } FEN.push(a); });
    }
    function fenetres(v, ms) {
      var t = heure(), i, a;
      S.fenetre.suivre(v.x, v.z, ms, v.v.x, v.v.z);
      for (i = 0; i < FEN.length && S.fenetre.prete; i++) {
        a = FEN[iFen % FEN.length];
        if (a.v && a.fenetre) { a.fenetre.peuAPeu(a.v.x, a.v.z, max(0.5, ms - (heure() - t) * 1000), a.v.v.x, a.v.v.z); if (!a.fenetre.prete) return; }
        iFen++;
      }
    }
    /* avant pas() : chacun est repoussé par ceux qui le touchent, deux à deux. Le fantôme passe au travers ; les amis, eux, sont l’affaire de quadEnsemble.toucher (§ 8.3) */
    function contacts() {
      var l = P.machines, i, k, a, b;
      for (i = 0; i < l.length; i++) for (a = l[i], k = i + 1; k < l.length; k++) { b = l[k]; if (a.role === 'fantome' || b.role === 'fantome' || a.role === 'ami' || b.role === 'ami' || !a.v || !b.v) continue; QP.toucher(a.v, b.v, 0); QP.toucher(b.v, a.v, 0); }
    }
    /* tout ce qui bouge à l’écran, sans dessiner */
    function anime(dt) {
      var v = moi.v, i, k, w, r, c = ici();
      K.maj(dt, c, c === v ? moi.m : X.vu.m, D.monde);
      if (P.mesurer) chrono('camera');
      for (i = 0; i < P.machines.length; i++) { w = P.machines[i]; if (!w.m || !w.v || !w.m.groupe.visible) continue; if (w.role === 'ami') { r = w.v.present; w.v.present = r * X.voile(w, dt); w.m.maj(w.v, dt, K.cam); w.v.present = r; } else w.m.maj(w.v, dt, K.cam); }
      if (P.charge) P.charge.maj(v, dt);
      phares(c, c === v ? moi.m : X.vu.m); G.maj(dt);
      if (P.mesurer) chrono('machines');
      for (i = 0; i < 4; i++) { r = v.roues[i]; D.roue(i, r, v); if (r.contact && abs(v.vitesse) > 0.2 && n.pousser) n.pousser(r.px, r.pz, 0.24, 1); }
      if (X) for (i = 0; i < 5; i++) { w = X.amis[i]; if (w.m && w.m.groupe.visible && (w.d < 170 || w === X.vu)) for (k = 0; k < 4; k++) D.roue(k, w.v.roues[k], w.v); }      /* la poussière, la boue et les traces des amis */
      for (i = 1; n.pousser && i < P.machines.length; i++) {                                               /* ceux qui roulent tout près couchent l’herbe, eux aussi */
        w = P.machines[i]; if (w.role === 'fantome' || !w.v || w.role === 'ami' && !(w.v.present > 0.5) || abs(w.v.vitesse) < 0.2 || abs(w.v.x - c.x) > 16 || abs(w.v.z - c.z) > 16) continue;
        for (k = 0; k < 4; k++) { r = w.v.roues[k]; if (r.contact) n.pousser(r.px, r.pz, 0.24, 1); }
      }
      n.maj(dt, K.cam, c);
      if (P.mesurer) chrono('nature');
      D.maj(dt, K.cam, c);
      if (P.mesurer) chrono('decor');
    }
    function dessiner(dt) {
      var d = dt * P.ralenti;
      if (P.mesurer) chrono('');
      e.renderer.info.reset(); anime(d);
      if (dt > 0 && P.bruits) { if (X && P.bruits.cable) P.bruits.cable(X.tireur() ? X.tire.v.treuil : null); P.bruits.maj(moi.v, d, K.cam); if (P.bruits.autre) for (var i = 1, k = 0; i < P.machines.length; i++) if (P.machines[i].role !== 'fantome') P.bruits.autre(k++, P.machines[i].v, K.cam); }
      if (P.mesurer) chrono('sons');
      montrer(dt); if (X) X.dessiner(dt);
      if (P.mesurer) chrono('affichage');
      e.renderer.render(scene, K.cam);
      if (P.mesurer) chrono('rendu');
    }

    /* ---------- l’affichage lit la machine ; les boutons, dix fois par seconde ---------- */
    function montrer(dt) {
      var v = ici(), E = H.etat, t = v.transmission, i, r, k, c, x, y, z;
      E.oeil = K.casque === true; E.vitesse = v.vitesse; E.rapport = v.boite.rapport; E.mode = t.mode; E.ordre = t.auto ? t.mode : C.joueur.mode; E.engage = t.engage; E.avant = t.avant; E.arriere = t.arriere; E.braquage = (v.roues[0].braquage + v.roues[1].braquage) / 2; E.roulis = v.roulis; E.tangage = v.tangage;
      /* une roue n’est dite en l’air, ou en train de patiner, que si cela dure un peu : sinon tout clignote dans les cailloux */
      for (i = 0; i < 4; i++) { r = v.roues[i]; wAir[i] = r.contact ? 0 : wAir[i] + dt; wPat[i] = r.patine > 0.35 && r.contact ? min(0.3, wPat[i] + dt) : max(0, wPat[i] - dt * 0.8); k = wAir[i] > 0.12 ? 2 : wPat[i] > 0.09 ? 1 : 0; if (i === 0) E.w0 = k; else if (i === 1) E.w1 = k; else if (i === 2) E.w2 = k; else E.w3 = k; }
      /* où aller : la mission, sinon l’endroit choisi sur la carte, sinon le franchissement voisin */
      c = M && M.cible; E.cible = false;
      if (M && !c && !P.libre && P.phase === 'route') for (i = 1; i < P.machines.length; i++) if (P.machines[i].role === 'panne' && !P.machines[i].v.treuil) c = P.machines[i].v;      /* parti sans elle : la flèche ramène à la machine en panne */
      if (X && (P.phase === 'spectacle' || P.phase === 'attente')) E.cible = false;
      else if (c && !P.libre) { E.cible = true; E.distance = c.distance || sqrt((c.x - v.x) * (c.x - v.x) + (c.z - v.z) * (c.z - v.z)); }
      else if (P.but) { c = P.but; E.cible = true; E.distance = sqrt((c.x - v.x) * (c.x - v.x) + (c.z - v.z) * (c.z - v.z)); if (E.distance < 8) { P.but = null; H.toast('Vous y êtes', 'or'); } }
      else if (P.balade && P.balade.vise) { c = P.balade.vise; E.cible = true; E.distance = sqrt((c.x - v.x) * (c.x - v.x) + (c.z - v.z) * (c.z - v.z)); }
      if (E.cible) H.fleche = angle(atan2(c.x - v.x, v.z - c.z) - v.cap * RAD - K.tourne);      /* de combien braquer : elle se lit depuis le guidon, pas depuis la caméra, qui se met de trois quarts dans les passages lents ; elle ne suit que le doigt qui tourne le regard */
      tB -= dt;
      if (tB <= 0 || dt === 0) {
        tB = 0.1; E.chrono = -1; E.compte = '';                          /* ici, avec ce qui les remplit : effacés à chaque image, le chronomètre et « 2 sur 9 » clignotaient */
        if (X && (P.phase === 'spectacle' || P.phase === 'attente')) X.cartouche(E);
        else if (P.libre) { E.titre = metres(P.balade.distance); E.compte = P.balade.compte(); E.etape = P.but ? P.but.nom || 'Votre repère' : P.balade.defi ? P.balade.defi.nom : 'parcourus'; }
        else if (M) { suivreMission(E, dt === 0 ? 0 : 0.1); }
        attelage(v, E);
        choix.secours = P.secours; choix.plante = tPlante > 1.5 && !tCouche; choix.texte = v.retourne > 0 ? 'Relever' : v.pilote.ejecte ? 'En selle' : 'Repartir'; choix.recule = !!(P.ordres && P.ordres.arriere); choix.decroche = !!v.treuil && (tCable > 3.5 || /décroch/i.test(consigne())); choix.tenu = !!X && !!X.tire && !moi.v.treuil;
        C.montrer(moi.v, choix); C.conseille(conseil(moi.v), moi.v); if (X) { if (P.volet) carteVivante(); if (P.pause) pauseVivante(); }
        G.regler(P.libre ? P.balade.fanions : M);
        if (dt > 0) veilleCapteur(0.1);
      }
      /* l’ancre proposée, là où elle est dans l’image */
      c = P.phase === 'route' && !T.pris() && !choix.tenu && T.peut() ? T.ancre : null;      /* tenu par le câble d’un ami : la touche dit « Lâcher », rien n’est à accrocher */
      if (c) { V3.set(c.x, c.y + 0.1, c.z).project(K.cam); x = (V3.x * 0.5 + 0.5) * e.l; y = (0.5 - V3.y * 0.5) * e.h; c = V3.z < 1 && x > 40 && x < e.l - 40 && y > 80 && y < e.h - 90 ? c : null; P.ax = x; P.ay = y; }
      P.ancre = !!c; H.ancre(!!c, x, y);
      H.image(dt);
    }
    function balises() { var q = M.passages.length; return q > 1 ? 'Porte ' + min(M.passage + 1, q) + ' sur ' + q : ''; }
    /*
     * Le cartouche d’une mission. Contre la montre : la porte et le chronomètre, toujours ; la consigne n’est qu’un message. En trial : la porte et les pénalités. Ailleurs : la
     * consigne ; et, quand un message la dit déjà, la porte. L’eau d’une benne : les litres qui restent, et le temps à côté de la porte. Toutes les trois portes, une seconde et
     * demie, l’écart avec la référence : le fantôme, sinon le temps à battre.
     */
    var nPas = 0, nPen = 0, tEcart = 0, REF = null;
    function suivreMission(E, dt) {
      var k = M.vide() || consigne(), c = !!(f && f.chrono), p = M.penalites, eau = !!M.charge && M.charge.genre === 'eau', q;
      tEcart = max(0, tEcart - dt); if (!tEcart) E.ecart = 0;
      if (M.passage < nPas) nPas = M.passage;
      if (M.passage > nPas) { nPas = M.passage; if (c && REF && M.genre !== 'trial' && nPas % 3 === 0 && REF[nPas - 1] > 0) { E.ecart = M.temps + p - REF[nPas - 1]; if (abs(E.ecart) < 0.05) E.ecart = -0.05; tEcart = 1.55; } }
      if (M.genre === 'trial') { q = rond(p / nb(M.def && M.def.faute, 5)); E.etape = M.passage > 0 || q || H.dit() === k ? balises() + ' · ' + q + (q > 1 ? ' fautes' : ' faute') : k; E.titre = 'Trial'; if (p > nPen) H.clin(); nPen = p; }
      else if (eau) { q = rond(M.charge.n); E.compte = q + ESP + (q > 1 ? 'litres' : 'litre'); E.etape = M.charge.vide() || !M.passage && q === M.charge.plein && H.dit() !== k ? k : balises() + ' · ' + duree(M.temps, false); E.titre = 'Objectif'; }
      else { E.etape = c || H.dit() === k ? balises() || k : k || balises(); E.titre = 'Objectif'; }
      if ((M.or || c) && !eau) E.chrono = M.temps + (c ? p : 0);
    }
    /* le temps de référence à chaque porte : celui du fantôme quand il y roule ; sinon le temps à battre, réparti selon l’allure que la piste permet (une épingle prend plus que sa longueur) */
    function references() {
      var L, V, T, i, k, p, q, d, b, R0, s, Q = sim.quadMissions; nPas = nPen = tEcart = 0; REF = null;
      if (!M || !f || !f.chrono || M.genre === 'trial' || !M.passages.length) return;
      REF = new Float32Array(M.passages.length);
      if (P.fantome) {
        R0 = P.fantome.releve;
        for (i = 0, k = 0; i < REF.length; i++) {
          p = M.passages[i]; b = 1e9; q = -1;
          for (s = k; s < R0.n; s++) { d = (R0.L[s * 4] - p.x) * (R0.L[s * 4] - p.x) + (R0.L[s * 4 + 1] - p.z) * (R0.L[s * 4 + 1] - p.z); if (d < b) { b = d; q = s; } else if (b < 200 && d > b + 900) break; }
          if (b < 200) { REF[i] = q * R0.pas; k = q; }
        }
      } else if (M.or && M.ligne && Q.allures) {
        try {
          L = M.ligne; V = Q.allures(S, L, idVeh, 1); T = new Float32Array(L.n); for (i = 1; i < L.n; i++) T[i] = T[i - 1] + 1 / max(1, V[i]);
          p = M.passages[REF.length - 1]; k = T[borne(rond(p.s), 0, L.n - 1)]; q = T[borne(rond(M.reprise && M.reprise.s || 0), 0, L.n - 1)];
          for (i = 0; i < REF.length; i++) REF[i] = M.or * (T[borne(rond(M.passages[i].s), 0, L.n - 1)] - q) / max(1, k - q);
        } catch (x) { REF = null; console.error(x); }
      }
    }
    /* une machine en remorque, ou notre treuil : la caméra recule pour montrer les deux, et l’aiguille dit la tension du câble (1 : là où il claque) */
    function attelage(v, E) {
      var i, w, r = null;
      if (P.phase === 'fin' || P.phase === 'bilan' || X && P.phase !== 'route') { E.cable = -1; if (X) K.remorque = null; return; }
      for (i = 1; i < P.machines.length; i++) { w = P.machines[i]; if (w.role !== 'fantome' && w.role !== 'ami' && w.v && w.v.treuil && w.v.treuil.tendu !== undefined && w.v.treuil.longueur < 25) r = w.v; }
      if (X && (w = X.attele())) { K.remorque = w.v; i = nb((v.treuil || w.v.treuil).force, 0) / (v.treuil && F.treuil ? F.treuil.force : 11000); E.cable = max(i, E.cable - 0.12, 0); return; }      /* un ami et moi au bout du même câble : on voit les deux */
      K.remorque = r; i = r ? nb(r.treuil.force, 0) / 5200 : v.treuil ? nb(v.treuil.force, 0) / (F.treuil ? F.treuil.force : 11000) : -1; E.cable = i < 0 ? -1 : max(i, E.cable - 0.12, 0);      /* un à-coup reste lisible une demi-seconde */
    }

    /* ---------- ce que dit la mission ---------- */
    var phraseDe = -1, phrase = '';                                                                       /* la dernière consigne dite, et son étape */
    function annonce() {
      var q, g; if (X && X.grave && H.dit() === X.grave) return;                                             /* « Léa a fermé la sortie » se lit jusqu’au bout : la suite attend */
      if (phrase && M.etape !== phraseDe) { g = phrase; phrase = ''; H.tait({ test: function (x) { return x === g; } }); }      /* l’étape est faite : ce qu’elle demandait n’est plus à lire, ni à l’écran, ni dans la file */
      q = M.message(); if (q && q.ton === 'etape') { phrase = q.texte; phraseDe = M.etape; }
      if (!q || X && X.jeu === 'zone' && q.ton === 'etape' && !M.passage) return;                          /* « À vous ! » tient l’écran, et le cartouche dit déjà la consigne */
      g = TONS[q.ton] || ''; H.toast(q.texte, g);
      if (q.ton === 'compte') { joue('bip', { volume: 0.7 }); secoue('light'); } else if (q.ton === 'bien') { joue('etape', { volume: 0.7 }); secoue('success'); } else if (q.ton === 'attention') { joue('declic', { hauteur: 0.6, volume: 0.6 }); secoue('warning'); } else if (q.ton === 'etape' && M.etape > 0) joue('etape', { volume: 0.55 });
    }
    /* au tout premier départ : comment on dose, comment on recule. Une fois chacun, au moment où cela sert */
    function enseigner(dt, j) {
      var v = moi.v;
      if (tCouche > 0) return;
      if (lecon === 1) {
        if (j.gaz > 0.6 && v.vitesse > 3) { lecon = 0; vu('pedales'); return; }                            /* le pouce est déjà en haut, et la machine file : il a trouvé tout seul */
        tLecon += dt; if ((j.gaz > 0.05 && tLecon > 1 || tLecon > 7) && v.vitesse < 3 && (!H.dit() || tLecon > 12)) { lecon = 0; vu('pedales'); H.toast('Plus le pouce monte sur la pédale, plus elle pousse', 'aide'); }
      }
      else if (!R.vus.ponts && !H.dit() && v.transmission.auto && C.joueur.mode !== 'bloque' && v.transmission.mode === 'bloque') { vu('ponts'); H.toast('Les roues se bloquent ensemble, toutes seules', 'aide'); }
      else if (!R.vus.roue && !K.casque && !H.dit() && v.auSol > 1 && v.eau.profondeur < 0.1 && max(wAir[0], wAir[1], wAir[2], wAir[3]) > 0.35 && v.auSol < 4) { vu('roue'); H.toast('Pointillé\u00a0: cette roue est en l’air', 'aide'); }
      else if (!R.vus.reculer && !(P.ordres && P.ordres.arriere)) { tLent = abs(v.vitesse) < 0.15 && j.freins > 0.4 && j.gaz < 0.05 && v.auSol > 2 ? tLent + dt : 0; if (tLent > 2.2) { vu('reculer'); tLent = 0; H.toast('Pour reculer\u00a0: relâchez le frein, puis tenez-le', 'aide'); } }
    }

    /* ---------- les chocs : dans l’image, et dans la main ---------- */
    var calme = !!(GG.fx && GG.fx.reduced && GG.fx.reduced());                                             /* « Réduire les animations » : la main sent le choc, l’image reste posée */
    function secousses(dt) {
      var l = moi.v.evenements, i, q, c = 0;
      tVib = max(0, tVib - dt);
      for (i = 0; i < l.length; i++) { q = l[i]; if (q.t === 'choc' || q.t === 'touche') c = max(c, q.force); else if (q.t === 'reception') c = max(c, 0.9 * q.force); else if (!M && q.t === 'cale') H.toast('Le moteur a calé', 'mal'); else if (!M && q.t === 'noye') H.toast('Le moteur a bu la tasse', 'mal'); }
      if (c > 0.7) { if (!calme) K.choc(c); if (!tVib && c > 1.1) { tVib = 0.16; secoue(c > 3.5 ? 'heavy' : c > 2 ? 'medium' : 'light'); } }
    }
    function phares(v, m) {
      var k = lisse(0, 0.16, nb(D.monde.nuit, 0)), i, j = meteo && (meteo.pluie > 0.25 || meteo.visibilite < 2500) ? 0.7 : 0;
      j = max(k, j); if (P.feux !== j) { P.feux = j; for (i = 0; i < P.machines.length; i++) if (P.machines[i].m && P.machines[i].m.phares && P.machines[i].role !== 'fantome') P.machines[i].m.phares(j); }
      if (k > 0.01 && D.phares) {
        if (!m || !repere(m, 'phareG', v, PT)) { PT.y = F.gabarit.h * 0.62; PT.z = F.essieux[0] - 0.3; } PT.x = 0;
        i = PT.y; j = PT.z; auMonde(v, 0, i, j, PT); auMonde(v, 0, i - 0.10, j - 1, PU); D.phares(PT.x, PT.y, PT.z, PU.x - PT.x, PU.y - PT.y, PU.z - PT.z, 14 * k); P.phare = true;
      } else if (P.phare) { P.phare = false; D.phares(0, 0, 0, 0, 0, -1, 0); }
    }

    /* ================================================================ se remettre sur ses roues, repartir, ne pas sortir du terrain */
    /* le conseil de la physique, vu d’ici : rien où s’accrocher, ou dix secondes à pousser pour rien, et c’est « Repartir » qui bat */
    var tPied = 0, xPied = 0, zPied = 0, essaie = false,                                                  /* essaie : l’école vient de dire quelle touche toucher ; on laisse le temps de le faire */
      barre = false, xBarre = 0, zBarre = 0, tCable = 0, xCable = 0, zCable = 0, lCable = 0,             /* barre : un arbre ou un mur est devant ; tCable : depuis quand le câble tire, ou les gaz, sans que rien ne vienne */
      nPris = 0, pris = false, xPris = 0, zPris = 0;                                                     /* combien de fois déjà planté ici, à huit mètres près */
    function conseil(v) {
      var c = v.conseil;
      if (P.phase !== 'route' || M && M.compte > 0) return null;
      if (tCouche > 1.2) return v.retourne > 0 ? 'couche' : 'selle';
      if (v.retourne) return null;
      if (v.treuil) return tCable > 3.5 ? 'cable' : null;
      if (C.joueur.pousser || X && X.tire) return P.secours && tPied > 10 ? 'vain' : null;      /* à pied, ou au bout du câble d’un ami : dix secondes sans avancer d’un mètre */
      if (!c && !v.moteur.marche && v.eau.profondeur > 0.3) return P.secours ? 'vain' : null;                         /* noyé, et pas de treuil : il ne repartira pas dans l’eau */
      /* la boîte et les ponts : c’est au pilote de choisir en trial, à la consigne quand elle en parle déjà et que la machine avance ; et l’on ne touche à rien avec une machine au bout du câble. Ce que
         souffle la leçon passe devant, tant que l’on n’est pas planté pour de bon */
      if (BOITE.test(c) && (M && M.genre === 'trial' || K.remorque || DEJA.test(consigne()) && tPlante < 3.5) || GESTE.test(c) && (essaie || M && !P.libre && M.souffle && tPlante < 6)) return null;
      if (c === 'treuil' && ecole()) c = 'recule';
      if (c === 'treuil' && !T.ancre) c = v.tangage > 14 ? 'contourne' : P.secours ? 'rien' : null;
      /* planté pour de bon, et rien d’autre à dire ; ou pour la troisième fois au même endroit : le même conseil ne l’en sortira pas. Jamais pendant qu’il s’en dégage */
      if (P.secours && (c ? nPris > 2 && GESTE.test(c) && !(M && M.genre === 'trial') : tPlante > 5.5 && abs(v.vitesse) < 0.3)) c = 'vain';
      return c === 'contourne' && M && !P.libre ? 'recule' : c;                                                         /* en mission, le chemin passe par là */
    }
    function surveiller(dt, j) {
      var v = moi.v, a = abs(v.vitesse), k, dx, dz;
      traine();
      tCouche = v.retourne > 0 || v.pilote.ejecte ? tCouche + dt : 0;                                      /* la machine peut être retombée sur ses roues, et lui par terre */
      if (tCouche > 0) couche = true; else if (couche) { couche = false; H.tait(COUCHE); }         /* de nouveau en route : le conseil n’est plus vrai */
      if (v.treuil || a > 0.9 || tCouche > 0) tPlante = max(0, tPlante - 2 * dt); else if (a < 0.3 && (j.gaz > 0.3 || P.ordres && P.ordres.arriere && j.freins > 0.3)) tPlante += dt;
      if (a > 1.5) tPlante = 0;                                                                              /* reparti : la prochaine prise se compte à neuf, au bout d’une seconde et demie elle aussi */
      if (tPlante <= 0) pris = false; else if (!pris && tPlante > 1.2) { pris = true; dx = v.x - xPris; dz = v.z - zPris; if (!nPris || dx * dx + dz * dz > 64) { nPris = 0; xPris = v.x; zPris = v.z; } nPris++; }
      /* un arbre ou un mur lui barre la route : le treuil ne ferait que l’y serrer. On s’en souvient jusqu’à ce qu’il ait reculé d’un mètre */
      dx = v.x - xBarre; dz = v.z - zBarre;
      if (v.conseil !== 'avance' && (v.bute === 'arbre' || v.bute === 'mur')) { barre = true; xBarre = v.x; zBarre = v.z; } else if (barre && dx * dx + dz * dz > 1) barre = false;
      /* le câble est tendu, ou les gaz ouverts, et rien ne vient depuis trois secondes et demie, ni la machine, ni le câble : il ne la sortira pas. Sauf dans la leçon : là, il la sort */
      k = v.treuil ? nb(v.treuil.cable, 0) : 0; dx = v.x - xCable; dz = v.z - zCable;
      if (!v.treuil || M && M.sansSecours) tCable = 0;
      else if (!tCable || dx * dx + dz * dz > 0.09 || abs(k - lCable) > 0.3) { tCable = 0.001; xCable = v.x; zCable = v.z; lCable = k; }
      else if (j.treuil > 0 || j.gaz > 0.3 || P.ordres && P.ordres.arriere && j.freins > 0.3) tCable += dt;
      k = !!M && M.genre === 'ecole' && /[Tt]ouchez (?:2RM|4RM|[HL]\b)|[Bb]loquez/.test(consigne()) && !(/^Débloquez/.test(consigne()) && j.mode !== 'bloque'); if (essaie && !k) tPlante = 0; essaie = k; k = k ? 12 : 3;      /* la touche faite, la consigne change, et l’on recompte */
      P.secours = tCouche > 1.2 || tCable > 3.5 || tPlante > (nPris > 2 ? min(k, 1.2) : k) && !(M && M.sansSecours); if (tPlante > k + 6) tPlante = k + 6;      /* là où l’on apprend le treuil, « Repartir » ne se propose pas : il ne sortirait personne */
      if (!j.pousser && !(X && X.tire && tPlante > 0)) tPied = 0; else { dx = v.x - xPied; dz = v.z - zPied; if (!tPied || dx * dx + dz * dz > 1) { if (tPied && !j.pousser) tPlante = 0; xPied = v.x; zPied = v.z; tPied = 0; } tPied += dt; }
      dx = v.x - xPris; dz = v.z - zPris; if (v.auSol > 3 && (nPris < 2 || dx * dx + dz * dz > 64) && !v.retourne && a > 0.6 && abs(v.tangage) < 22 && abs(v.roulis) < 17 && v.eau.profondeur < 0.3) {
        k = (iMi + 23) % 24 * 4; dx = MI[k] - v.x; dz = MI[k + 1] - v.z;
        if (!nMi || dx * dx + dz * dz > 4) { k = iMi * 4; MI[k] = v.x; MI[k + 1] = v.z; MI[k + 2] = v.cap; MI[k + 3] = v.y; iMi = (iMi + 1) % 24; nMi = min(24, nMi + 1); }
      }
    }
    /* le chemin fait, pour la carte : un point tous les six mètres ; quand le tableau est plein, un point sur deux s’en va et l’on espace */
    P.trace = new Float32Array(2 * 1200); P.nTrace = 0; var pasT = 6;
    function traine() {
      var T = P.trace, k = P.nTrace, i, dx, dz, v = moi.v;
      if (k) { dx = v.x - T[k - 2]; dz = v.z - T[k - 1]; dx = dx * dx + dz * dz; if (dx < pasT * pasT) return; if (dx > (pasT + 30) * (pasT + 30)) k = 0; }     /* reposé loin de là : le chemin repart d’ici, sans trait en travers de la carte */
      if (k >= T.length) { for (i = 0, k = 0; i < T.length; i += 4, k += 2) { T[k] = T[i]; T[k + 1] = T[i + 1]; } pasT *= 2; }
      T[k] = v.x; T[k + 1] = v.z; P.nTrace = k + 2;
    }
    /* la dernière bonne place, à « loin » mètres au moins ; null s’il n’y en a pas */
    function miette(loin) { var i, k, dx, dz; for (i = 1; i <= nMi; i++) { k = (iMi + 24 - i) % 24 * 4; dx = MI[k] - moi.v.x; dz = MI[k + 1] - moi.v.z; if (dx * dx + dz * dz >= loin * loin) return { x: MI[k], z: MI[k + 1], y: MI[k + 3], cap: MI[k + 2], vitesse: 0, i: i }; } return null; }
    function redresser() { if (P.phase !== 'route' || P.fige) return; if (!P.secours) { C.cmd.refuse('redresser'); return; } degager(); }
    /* planté sans avoir roulé : le chemin le plus proche, dans le sens où l’on regardait ; si l’on y est déjà, huit mètres plus loin */
    function voisine() {
      var v = moi.v, r = S.pistePres(v.x, v.z, 150, {}), k, q; if (!r) return null;
      k = cos((r.cap - v.cap) * RAD) >= 0 ? 1 : -1; q = abs(r.ecart) < 5 ? S.surPiste(r.piste, r.s + 8 * k, {}) : r; if (!q || S.bord(q.x, q.z) < 2) return null;      /* des chemins sortent du terrain */
      return { x: q.x, z: q.z, cap: (q.cap + (k > 0 ? 0 : 180)) % 360, vitesse: 0 };
    }
    /* couché, là où le sol le permet : sur ses roues, sur place ; sinon, et planté : au dernier endroit où elle roulait bien ; en mission, faute de mieux, au dernier passage. La mission le voit
       sous le voile : si elle repose la machine ailleurs (deux chutes au même endroit), cela ne se remarque pas. Encore planté au même piège : douze mètres plus tôt, pour l’élan ; puis vingt-cinq ; puis au dernier passage, ou, en sortie libre, sur le chemin le plus proche (le
       « dernier passage » y est le départ, à des kilomètres peut-être). Un autre piège compte pour lui-même, si proche soit-il : qui avance d’obstacle en obstacle ne refait que quatre mètres à chaque fois */
    var pieges = [];                                                                                      /* ceux des deux dernières minutes : x, z ; la : où l’on a été reposé ; n : combien de fois de plus */
    function loinDe(v, q) { return sqrt((v.x - q.x) * (v.x - q.x) + (v.z - q.z) * (v.z - q.z)); }
    function piege(v) {
      var i, p; for (i = pieges.length; i--;) { p = pieges[i]; if (tRoute - p.t > 120) pieges.splice(i, 1); else if (loinDe(v, p) < 5 || p.la && loinDe(v, p.la) < 3) { p.n++; return p; } }
      pieges.push(p = { x: v.x, z: v.z, la: null, n: 0, t: 0 }); return p;
    }
    function degager() {
      var v = moi.v, ici, q = null, p, r;
      S.normale(v.x, v.z, 0.7, NO); ici = (v.retourne > 0 || v.pilote.ejecte) && NO.y > 0.905 && S.profondeur(v.x, v.z) < 0.5;
      if (!ici) {
        p = piege(v); p.t = tRoute; r = P.libre || !M ? voisine() : M.reprise; if (nPris > 2) p.n = max(p.n, 2);      /* pris ici pour la troisième fois : quatre mètres n’y feraient rien */
        q = p.n > 2 ? r && loinDe(v, r) > 8 && r || miette(25) || miette(12) : p.n ? miette(p.n > 1 ? 25 : 12) || M && !P.libre && miette(12) : miette(4) || miette(2);      /* ses élans ont rempli les miettes : douze mètres, plutôt que la dernière porte */
        q = q || r || miette(4) || miette(2) || (M ? M.reprise : null);
        if (q) { p.la = { x: q.x, z: q.z }; r = q.i ? q : miette(loinDe(v, q)); if (r) { iMi = (iMi + 25 - r.i) % 24; nMi -= r.i - 1; } else nMi = iMi = 0; }      /* les miettes plus fraîches que l’endroit où l’on repart mènent au piège : on les oublie */
      }
      sauter(function () { if (X) X.lacher(v); else if (v.treuil) QP.decrocher(v); if (q) QP.replacer(v, X && M && q === M.reprise && X.decale(q) || q); else QP.redresser(v); if (M) M.maj(v, C.joueur, 0); });
    }
    /* à plusieurs : ma machine ailleurs, le câble lâché des deux bouts, le chemin neuf */
    function poserLa(q) { X.lacher(moi.v); QP.replacer(moi.v, q); nMi = iMi = 0; pres = false; }
    function bords(dt) {
      tBord -= dt; if (tBord > 0) return; tBord = 0.3;
      var v = moi.v, b = S.bord(v.x, v.z), l = P.libre ? 20 : 16, gx, gz, q = P.libre ? P.but || P.balade.vise || P.balade.defi : M && M.cible;
      /* on ne prévient que celui qui s’en va : le bord se rapproche, et le but (la sortie de ce que l’on franchit) n’est pas de ce côté-là, à un mètre près. Quatre missions et trois franchissements le longent */
      if (b < l && !pres && b < bAvant - 0.12 && tRoute > 10 && !(q && S.bord(q.x, q.z) < b + 1)) { pres = true; H.toast('Le terrain s’arrête ici\u00a0: faites demi-tour', 'long'); } else if (b > l + 20) pres = false;
      bAvant = b;
      if (b > 1.5) return;
      gx = S.bord(v.x + 3, v.z) - S.bord(v.x - 3, v.z); gz = S.bord(v.x, v.z + 3) - S.bord(v.x, v.z - 3); q = miette(9) || { x: v.x + gx * 2, z: v.z + gz * 2, cap: 0, vitesse: 0 };
      q.cap = (atan2(gx, -gz) * DEG + 360) % 360;                                                          /* tourné vers l’intérieur */
      sauter(function () { if (X) X.lacher(v); QP.replacer(v, q); if (M) M.maj(v, C.joueur, 0); }); H.toast('Demi-tour', 'long');
    }

    /* un saut de place, sous un fondu de 0,35 s : le terrain est prêt avant que le voile ne se lève */
    function sauter(fn, apres, juste) {                                                                     /* juste : rappelé juste avant que le voile ne se lève (l’ami que l’on rejoint a roulé) */
      if (P.fige) return P.fige.then(function () { return vivant ? sauter(fn, apres, juste) : null; });          /* « Recommencer » touché pendant un fondu : son tour vient */
      P.reprend = 0; P.voile.textContent = ''; P.voile.classList.add('on'); var mot = setTimeout(function () { if (vivant && P.fige) P.voile.textContent = 'Le terrain se pose…'; }, 1300);
      P.fige = attends(170).then(function () {
        if (!vivant) return null;
        fn(); if (!vivant) return null; var v = ici();
        S.fenetre.suivre(v.x, v.z, 60, 0, 0); if (P.balade) P.balade.neuf(); tPlante = tCouche = tCable = nPris = 0; P.secours = barre = pris = false; bAvant = 0; T.ancre = null; T.maj(0);
        return Promise.race([pret(v.x, v.z), attends(12000)]);                                             /* une seconde d’habitude ; levé trop tôt, la nature finirait de se poser en roulant, par à-coups */
      }).then(function () {
        clearTimeout(mot); if (!vivant) return;
        if (juste) juste();
        var i, w = ici(); K.saut(); for (i = 0; i < 2; i++) { S.fenetre.suivre(w.x, w.z, 8, 0, 0); anime(0.05); }
        P.fige = null; P.voile.classList.remove('on'); if (apres) apres();
      }).then(null, function (x) { console.error(x); if (!vivant) return; P.fige = null; P.voile.classList.remove('on'); });
      return P.fige;
    }
    function reprendre() {
      if (P.phase !== 'route') return;
      if (P.libre) { degager(); return; }
      sauter(function () { if (X) X.lacher(moi.v); var q = M.reprendre(moi.v) || M.reprise, w = X && X.decale(q); if (w) QP.replacer(moi.v, w); C.neuf(q.mode, q.gamme); H.neuf(); nMi = iMi = 0; });
    }
    function recommencer() {
      if (X) { reveille(); if (P.libre && P.phase === 'route') sauter(function () { poserLa(X.depart(null, depart())); }, function () { P.neutre = P.arret = true; }); return; }      /* « Au départ » : le terrain, ses ornières et les amis restent tels quels */
      var q = passe(); if (q && o.noter && !o.tour) { P.res = q; P.note = o.noter(q); }
      fermePanneaux(); if (e.enPause) e.pause(false);
      sauter(function () {
        var d, i, k = 1, g = P.note && P.note.record && P.res ? P.res.fantome : '', t = g && P.fantome ? lireFantome(S, g) : null;
        if (t && t.id === P.fantome.w.id) { P.fantome.releve = t; o.fantome = g; }
        efface(); o.garde = null; if (M) { M.detruire(); nouvelleMission(); }
        if (S.neuf) S.neuf(); d = depart(); S.fenetre.suivre(d.x, d.z, 60, 0, 0); moi.v = OT.v = naitre(d);      /* un essai neuf part d’un terrain sans ornières */
        if (M) { poser(); for (i = 0; i < M.autres.length; i++) P.machines[k++].v = M.autres[i].v; if (P.charge) P.charge.recharge(M.charge); }
        if (P.balade) { P.balade.v = moi.v; P.balade.neuf(); P.balade.partir(); } tRoute = 0; pieges.length = 0; pres = false; C.oublie(); K.remorque = null;
        nMi = iMi = 0; P.nTrace = 0; pasT = 6; P.phase = 'route'; P.ralenti = 1; P.tFin = 0; P.res = P.note = null; P.noteFaite = false; P.ordres = undefined; P.but = null; tVib = 0;
        K.film(''); K.choisir(K.nom); C.neuf(d.mode, d.gamme); C.cmd.visible(true); P.neutre = P.arret = true; H.visible(true); H.neuf(); if (P.rec) P.rec.neuf(null); G.vider(); if (D.ombresFixes) D.ombresFixes(); references();
      });
    }

    /* ================================================================ l’arrivée et le bilan */
    function arrivee(gagne) {
      efface(); P.phase = 'fin'; P.tFin = 0; P.ralenti = 0.3; P.secours = false; C.conseille(null); C.cmd.visible(false); K.film('fin');
      joue(gagne ? 'reussite' : 'echec', { volume: gagne ? 1 : 0.6 }); secoue(gagne ? 'success' : 'warning');
    }
    function bilan() {
      var r = P.res = M.resultat(false), i, k = 0;
      P.phase = 'bilan'; K.carton = !o.tour; H.visible(false); r.fantome = P.rec && r.reussi && !o.garde ? P.rec.texte() : '';
      if (o.tour) { finir(r); return; }                                                                  /* chacun son tour : le téléphone passe au suivant */
      P.note = o.noter ? o.noter(r) : null; P.noteFaite = !!o.noter;
      P.panneau = panneau(e, 'qj-p-fin', htmlFin(P, r, P.note), agir); cadrer(); if (e.repos) e.repos();      /* carte de fin oubliée : le téléphone a le droit de s’éteindre */
      for (i = 0; i < 3; i++) if (r.etoiles[i]) joue('bip', { delai: 0.15 + 0.16 * i, hauteur: 1 + 0.16 * k++, volume: 0.6 });
    }

    /* ================================================================ la pause, les réglages, la carte */
    function surPause(oui, cause) {
      if (!vivant || !C) return;
      if (cause === 'halte') { if (P.bruits) P.bruits.pause(false); if (P.sons && P.sons.pause) P.sons.pause(false); P.arret = true; X.visible(false); return; }      /* l’écran repart, le panneau reste */
      /* le geste de retour, au bord de l’écran, ne passe pas par e.pause : ici, il ouvre la pause, la referme, ou, du podium, rentre au salon */
      if (X && oui && cause === 'retour' && !P.essai && P.phase !== 'charge' && P.phase !== 'pret') { setTimeout(function () { var h = P.halte; if (!vivant) return; pauseEcran.call(e, false, 'halte'); if (h) halte(false); else { X.visible(P.phase !== 'podium'); halte(true, 'retour'); } }, 0); return; }
      if (X && oui) { if (cause === 'cache') { P.cache = true; X.cache(); } if (!document.hidden) setTimeout(versHalte, 0); }
      if (P.bruits) P.bruits.pause(oui); if (P.sons && P.sons.pause) P.sons.pause(oui);
      lacheRegard(); C.cmd.visible(!oui && P.phase === 'route');                                           /* un doigt dont le lever se perd (une alerte, le bord de l’écran) ne garde ni les gaz ni le regard */
      if (P.essai) { P.arret = oui; P.essai.pause(oui); return; }
      if (oui) {
        P.arret = true; try { sim.sons.taire(); } catch (x) { /* rien */ }
        if (P.panneau) { if (P.phase === 'bilan' && cause === 'retour') setTimeout(quitter, 0); return; }     /* un panneau est déjà là : il sert de pause */
        if (cause === 'pose') P.neutre = true;
        ouvrirPause(cause === 'pose' ? 'Téléphone posé' : '');
        if (cause === 'pose') noter('Reprenez le téléphone en main\u00a0: cette position sera la ligne droite.'); else if (!R.inclinaison && perdu) noter(pourquoiDoigt());
      } else { P.reprend = P.phase === 'route' && !X && !P.fige && abs(moi.v.vitesse) > 3 ? 1.5 : 0; P.nReprend = 0; fermerCarte(); if (P.pause) { P.pause.fermer(); P.pause = null; } }
    }
    function ouvrirPause(mot) { motPause = mot; quand = ''; if (P.pause) P.pause.fermer(); P.pause = panneau(e, 'qj-p-pause', htmlPause(P, mot), agir); cadrer(); }
    function noter(t) { var q = P.pause && P.pause.el.querySelector('.qj-note'); if (q) { q.textContent = t; cadrer(); } }
    function choisi(b, val) { var l = b.parentNode.children, i, on; for (i = 0; i < l.length; i++) { on = l[i].getAttribute('data-a').split(':')[1] === val; l[i].classList.toggle('on', on); l[i].setAttribute('aria-pressed', String(on)); } }
    /* plus d’une minute de mission et un passage tenu : un doigt de travers ne doit pas tout effacer. Le bouton qui efface n’est jamais sous le doigt qui vient de toucher */
    function longue() { return !!P.pause && !!M && !P.libre && M.passage > 0 && (M.temps > 60 || !!X) && !(X && P.phase !== 'route'); }
    function demande(t, a, mot) { P.pause.el.querySelector('.bas').innerHTML = bouton(a, mot) + (P.tour || X ? bouton('reprendre', 'Continuer', 'jeu') : bouton('passage', 'Dernière porte', 'jeu') + bouton('non', 'Annuler')); noter(t); }
    function agir(a, b) {
      var i = a.indexOf(':'), val = i > 0 ? a.slice(i + 1) : '', r;
      if (i > 0) a = a.slice(0, i);
      switch (a) {
        case 'partir': partir(); break;
        case 'reprendre': e.pause(false); break;
        case 'passage': reveille(); reprendre(); break;
        case 'rejoindre': reveille(); X.rejoindre(val); break;
        case 'passer': reveille(); X.passer(true); break;
        case 'abandonner': demande('Abandonner\u00a0? Votre passage s’arrêtera là.', 'abandon', 'Abandonner'); break;
        case 'abandon': reveille(); X.passer(false); break;
        case 'partant': X.partant(); break;
        case 'encore': X.encore(); break;
        case 'recommencer': if (longue()) { demande('Repartir du tout début\u00a0?', 'debut', 'Du tout début'); break; } recommencer(); break;
        case 'debut': recommencer(); break;
        case 'non': ouvrirPause(''); break;
        case 'quitter': if (P.tour && P.phase === 'route' && M && M.parti && P.pause) { demande('Quitter\u00a0? Ce tour comptera comme «\u00a0pas arrivé\u00a0».', 'terminer', 'Quitter'); break; } if (longue()) { demande(X ? (X.seul ? 'Quitter' : 'Rentrer au salon') + '\u00a0? ' + (X.roule() ? 'Les autres finiront sans vous.' : X.jeu === 'zone' ? 'Votre passage s’arrêtera là.' : 'Votre course s’arrêtera là.') : 'Quitter\u00a0? Il faudra repartir du début.', 'terminer', X && !X.seul ? 'Au salon' : 'Quitter'); break; } quitter(); break;
        case 'terminer': quitter(); break;
        case 'suivante': r = bilanDe(true); r.affiche = true; r.note = P.noteFaite; r.suite = 'suivante'; finir(r); break;
        case 'carte': ouvrirCarte(); break;
        case 'carte-fermer': fermerCarte(); break;
        case 'carte-moi': if (P.volet) P.volet.moi(); break;
        case 'aide': garder('aide', val); P.regl.niveau = val; R.realiste = val === 'realiste'; C.cmd.regler({ realiste: R.realiste }); ouvrirPause(''); noter(val === 'assiste' ? 'La machine retient vos excès, le pilote se penche tout seul.' : val === 'normal' ? 'Le pilote se penche seul. La machine ne retient que le tête-à-queue et la culbute en arrière\u00a0: braquée trop fort, elle se couche.' : 'Gaz et freins bruts\u00a0: c’est la vraie machine, avec ses colères.'); break;
        case 'boite': garder('boite', val); P.regl.boite = val; choisi(b, val); noter(val !== 'manuelle' ? '' : P.regl.niveau === 'assiste' ? 'En conduite assistée, elle reste automatique.' : 'Deux boutons de plus\u00a0: monter, descendre un rapport.'); break;
        case 'vue': noter(''); K.choisir(val); garder('vue', val); choisi(b, val); break;
        case 'sensibilite': noter(''); garder('sensibilite', +val); C.cmd.regler({ sensibilite: +val }); choisi(b, val); break;
        case 'gaucher': noter(''); garder('gaucher', val === 'oui'); C.cmd.regler({ gaucher: R.gaucher }); H.placer(); choisi(b, val); break;
        case 'sonore': noter(''); garder('son', +val); if (P.bruits && P.bruits.reglages) P.bruits.reglages({ volume: +val }); choisi(b, val); break;
        case 'commande':
          if (val === 'doigt') { garder('inclinaison', false); auDoigt(''); choisi(b, val); noter(''); break; }
          (C.cmd.inclinaison ? sim.inclinaison.demander() : Promise.resolve('absent')).then(function (x) {     /* dans le geste : l’iPhone l’exige */
            if (!vivant) return;
            if (x !== 'ok') { noter(pourquoiDoigt()); return; }
            perdu = refusDit = false; H.tait(/Capteur|au doigt/); garder('inclinaison', true); C.cmd.regler({ inclinaison: true }); P.neutre = true; H.placer(); choisi(b, val); noter('Tenez le téléphone comme il vous plaît\u00a0: à la reprise, cette position sera la ligne droite.');
          });
          break;
      }
    }
    function pourquoiDoigt() {
      var r = sim.inclinaison ? sim.inclinaison.raison : 'absent';
      if (r === 'absent') return 'Cet appareil n’a pas de capteur d’inclinaison.';
      if (r === 'refus') return 'Inclinaison refusée. Fermez complètement GGgames, rouvrez-le, touchez «\u00a0En route\u00a0» puis «\u00a0Autoriser\u00a0».';
      return 'Le capteur ne répondait plus. Touchez «\u00a0En inclinant\u00a0» pour réessayer.';
    }
    function vueSuivante() { var q = K.suivante(); H.toast(NOMS_VUES[q], 'etat'); joue('declic', { volume: 0.4 }); garder('vue', q); }

    /* la carte : les doigts (glisser, pincer, toucher) sont son affaire ; ici, seulement ce qu’elle montre. En sortie libre, un toucher pose un repère */
    var VC = { x: 0, z: 0, echelle: 1.6, densite: 2, cap: 0, vehicule: { x: 0, z: 0, cap: 0 }, cible: null, repere: null, portes: null, ligne: null, avance: 0, trace: null, nTrace: 0, autres: null, marges: { g: 30, d: 90, h: 30, b: 30 } };
    /* en sortie libre, une phrase occupe le haut : on recule un peu et l’on descend d’autant, sans quoi, sur un petit iPhone, elle repousse la machine hors de sa propre carte */
    function ouvrirCarte() {
      var p, c, v = moi.v, topo, l;
      if (P.volet) return;
      try { topo = P.topo = P.topo || sim.quadCarte.creer({ sol: S, table: o.paquets.table }); } catch (x) { console.error(x); noter('La carte ne s’ouvre pas sur ce téléphone.'); return; }
      p = P.volet = panneau(e, 'qj-p-carte', '<div class="qj-carte qj-topo"><canvas></canvas>' + (P.libre ? '<p>' + (X ? 'Touchez un ami pour le rejoindre, ou un endroit\u00a0: la flèche vous y mène' : 'Touchez un losange, ou un endroit\u00a0: la flèche vous y mène') + '</p>' : '') + '<div class="cote">' + bouton('carte-fermer', 'Fermer') + bouton('carte-moi', 'Où suis-je') + '</div></div>', agir); c = p.el.querySelector('canvas');
      function ou(ev) { var q = e.point(ev), t = c, X = q.x, Y = q.y; while (t && t !== e.el) { X -= t.offsetLeft; Y -= t.offsetTop; t = t.offsetParent; } return { x: X, y: Y }; }
      p.taille = function () { var q = VC.densite = min(2, root.devicePixelRatio || 1); c.width = rond(c.clientWidth * q); c.height = rond(c.clientHeight * q); p.coin(); if (p.doigts) p.doigts.redessiner(); };
      p.coin = function () { var q = p.el.querySelector('.cote'); VC.marges.d = c.clientWidth - q.offsetLeft - 4; VC.marges.coin = q.offsetTop + q.offsetHeight; return VC.marges; };      /* les boutons ne cachent que leur coin : plus bas, la carte se voit jusqu’au bord */
      p.moi = function () { p.doigts.aller(v.x, v.z, 1.2); };
      VC.x = v.x; VC.z = v.z; VC.vehicule.x = v.x; VC.vehicule.z = v.z; VC.vehicule.cap = VC.cap = v.cap; VC.franchir = P.libre ? P.balade.liste : null; VC.portes = M && !P.libre ? M.passages : null; VC.ligne = M && M.ligne || null; VC.avance = M && M.avance || 0; VC.repere = P.but; VC.cible = P.but || (P.libre ? P.balade.defi : M && M.cible) || null;
      VC.trace = P.trace; VC.nTrace = P.nTrace; VC.autres = M && M.autres && M.autres.length ? M.autres.map(function (a) { var w = a.v || a; return { x: w.x, z: w.z, cap: w.cap, nom: a.nom, couleur: a.couleur }; }) : null; if (X) VC.autres = X.surCarte();
      VC.marges.h = P.libre ? 56 : 30; p.taille(); if (P.libre && topo.montrer) { topo.montrer(VC, c); VC.echelle *= 1.12; VC.z -= 13 * VC.echelle; } else if (VC.portes && VC.portes.length && topo.cadrer) { l = VC.portes.map(function (q) { return { x: q.x, z: q.z }; }); l.push({ x: v.x, z: v.z }); topo.cadrer(VC, l, c); }
      p.doigts = topo.mener(c, VC, { point: ou, surPose: function (q, px, py) {      /* q : l’endroit touché, ou le franchissement tout proche (nom, franchir) ; deja : la flèche y mène, on l’éteint */
        if (X && P.libre && viseAmi(topo.toucher ? topo.toucher(px, py, c, VC) : q)) return;      /* un ami : là où est le doigt, pas au franchissement voisin */
        var f = q.franchir, B = P.balade, ote = q.deja && (P.but || B.choisi), mot = p.el.querySelector('p'); if (!P.libre || !S.dedans(q.x, q.z, 0)) return;
        if (mot) { mot.remove(); VC.marges.h = 30; }                      /* compris : la phrase rend la place qu’elle prenait */
        P.but = ote || f && !f.fait ? null : { x: q.x, y: S.base(q.x, q.z), z: q.z, genre: 'repere', distance: 0, nom: q.nom || '' };
        B.choisir(ote || !f ? null : f); VC.repere = f ? null : P.but; VC.cible = P.but || B.defi || null; joue('declic', { volume: 0.4 }); p.doigts.redessiner();
      } });
      if (topo.pret && topo.pret.then) topo.pret.then(function () { if (vivant && P.volet === p) p.doigts.redessiner(); });
    }
    /* à plusieurs, la carte vit : chacun y roule, trois fois par seconde. Toucher un ami propose de le rejoindre */
    var tCarte = 0;
    function carteVivante() { if ((tCarte += 0.1) < 0.35 || !P.volet || !P.volet.doigts) return; tCarte = 0; VC.vehicule.x = moi.v.x; VC.vehicule.z = moi.v.z; VC.vehicule.cap = moi.v.cap; VC.autres = X.surCarte(); P.volet.doigts.redessiner(); }
    /* la pause aussi : elle dure, et les autres roulent. Deux fois par seconde, ligne par ligne, et seulement ce qui a changé : « Rejoindre » ne bouge jamais sous le doigt. Le feu passe au vert, mon tour vient : toute la page change */
    var tGens = 0, quand = '', motPause = '';
    function pauseVivante() {
      var g = P.pause.el.querySelector('.qj-gens'), q = P.phase !== 'route' ? 'voir' : X.retenu() ? 'attendre' : 'rouler', n, i, a, b, s;
      if (P.volet) { if (q !== 'rouler' || !quand || !quand.indexOf(q)) return; fermerCarte(); }           /* la carte est ouverte par-dessus : elle ne se referme que si c’est à moi de rouler */
      n = q + X.seul + X.boutonTour(); if (quand !== n) { s = quand; quand = n; if (s) { ouvrirPause(''); if (q === 'rouler' && s.indexOf(q)) noter(X.jeu === 'zone' ? 'À vous\u00a0! Les autres vous regardent.' : 'Le feu est au vert.'); return; } }
      if ((tGens += 0.1) < 0.45 || !g) return; tGens = 0;
      a = P.pause.el.querySelector('.qj-tete small'); s = X.titre(); if (a && !motPause && a.textContent !== s) a.textContent = s;
      n = document.createElement('div'); n.innerHTML = X.gens(); n = n.firstChild; if (n.innerHTML === g.innerHTML) return;
      if (n.children.length !== g.children.length) { g.parentNode.replaceChild(n, g); cadrer(); return; }
      for (i = g.children.length - 1; i >= 0; i--) {
        a = g.children[i]; b = n.children[i]; if (a.innerHTML === b.innerHTML) continue;
        if (a.tagName === b.tagName && a.querySelector('b').textContent === b.querySelector('b').textContent && !a.querySelector('button') === !b.querySelector('button')) a.querySelector('small').textContent = b.querySelector('small').textContent;
        else { g.replaceChild(b, a); cadrer(); }
      }
    }
    function viseAmi(q) {
      var a = X.touche(q.x, q.z, 26 * VC.echelle), c = P.volet.el.querySelector('.cote'), b = c.querySelector('[data-a^="rejoindre"]'); if (b) c.removeChild(b); if (a) { c.insertAdjacentHTML('beforeend', bouton('rejoindre:' + a.qui, 'Rejoindre ' + esc(a.nom), 'jeu')); joue('declic', { volume: 0.4 }); }
      P.volet.coin(); return !!a;
    }
    function fermerCarte() { var p = P.volet; if (!p) return; P.volet = null; if (p.doigts) p.doigts.fermer(); if (P.topo && P.topo.reposer) P.topo.reposer(); p.fermer(); }
    rend(fermerCarte);

    /* ================================================================ regarder autour de soi : glisser sur l’image. Un toucher sur l’ancre proposée accroche le câble */
    var lacheRegard = function () { };
    function regardLibre() {
      var id = null, x = 0, y = 0, x0 = 0, y0 = 0, t0 = 0, c = e.canvas;
      lacheRegard = function () { id = null; if (K) { K.touche = false; K.tenir(false); } };
      function lache(ev) { if (ev.pointerId === id) lacheRegard(); }
      ecoute(c, 'pointerdown', function (ev) { if (e.enPause) return; if (id !== null) lacheRegard(); var q = e.point(ev); id = ev.pointerId; x = x0 = q.x; y = y0 = q.y; t0 = ev.timeStamp; K.tenir(true); try { c.setPointerCapture(id); } catch (z) { /* sans capture */ } });
      ecoute(c, 'pointermove', function (ev) { if (ev.pointerId !== id) return; var q = e.point(ev); if (abs(q.x - x0) + abs(q.y - y0) > 7 || K.touche) { K.touche = true; K.tourner(-(q.x - x) * 0.0062, (q.y - y) * 0.0045); } x = q.x; y = q.y; });
      ecoute(c, 'pointerup', function (ev) { if (ev.pointerId === id) { if (P.ancre && !K.touche && ev.timeStamp - t0 < 450 && abs(x0 - P.ax) < 46 && abs(y0 - P.ay + 18) < 50) T.appui(); } lache(ev); }); ecoute(c, 'pointercancel', lache); ecoute(c, 'lostpointercapture', lache);
    }

    /* ================================================================ trop lourd pour ce téléphone : la résolution a déjà baissé (écran commun) ; ensuite l’herbe, les arbres, les ombres. Jamais la conduite */
    function alleger() {
      P.allege++;
      if (n && n.alleger) n.alleger(P.allege); if (D && D.alleger) D.alleger(P.allege);
    }
    var tPeine = 0, nPeine = 0, tCarton = 0, oubli = false;
    function peine(dt) { if (P.allege !== 1) return; tPeine += dt; nPeine++; if (tPeine > 18) { if (tPeine / nPeine > 0.036) alleger(); tPeine = nPeine = 0; } }
    P.avance = avance; P.anime = anime; P.sauter = sauter; P.redresser = redresser; P.recommencer = recommencer; P.reprendre = reprendre; P.quitter = quitter; P.partir = partir; P.exposer = exposer;
    var tour = encours ? Promise.race([encours, attends(12000)]).then(charger) : charger(), rendu = tour.then(rendre, rendre);
    function rendre() { if (encours === rendu) encours = null; }
    encours = rendu;
    return tour;
  };

  /* ================================================================== 12. le banc d’essai : sans effet tant qu’on ne l’appelle pas */
  var TEST = {
    etat: function () {
      if (!jeu) return null;
      var P = jeu, v = P.moi.v, M = P.M, E = P.H.etat, s = P.D.stats(), q = P.n.stats(), i = P.e.renderer.info;
      return {
        phase: P.phase, ensemble: P.ens ? P.ens.etat() : null, titre: P.titre, vehicule: P.moi.id, x: v.x, y: v.y, z: v.z, cap: v.cap, tangage: v.tangage, roulis: v.roulis, vitesse: v.vitesse, auSol: v.auSol, retourne: v.retourne, rapport: v.boite.rapport, gamme: v.boite.gamme, mode: v.transmission.mode, conseil: v.conseil, treuil: !!v.treuil, secours: P.secours,
        ordre: P.C.joueur.mode, arriere: !!(P.ordres && P.ordres.arriere), camera: P.K.nom, vue: P.K.vue, pause: P.e.enPause, panneau: !!(P.panneau || P.pause), fige: !!P.fige, message: P.H.dit(), cible: E.cible, distance: E.distance,
        mission: M ? { id: M.id, etat: M.etat, etape: M.etape, etapes: M.etapes.length, passage: M.passage, passages: M.passages.length, temps: M.temps, penalites: M.penalites, cause: M.cause } : null, machines: P.machines.length,
        appels: i.render.calls, triangles: i.render.triangles, textures: i.memory.textures, geometries: i.memory.geometries, programmes: i.programs ? i.programs.length : 0, megaoctets: s.memoire ? s.memoire.total : s.megaoctets, monde: s.monde, nature: q.mo, qualite: P.e.qualite, ips: P.e.ips, mesure: P.mesure
      };
    },
    avancer: function (secondes, muet) {
      var P = jeu, k = max(1, rond(secondes * 30)), i; if (!P) return null;
      for (i = 0; i < k && P === jeu; i++) { P.avance(1 / 30, 40); if (P !== jeu) break; if (k - i < 45 && i % 3 === 0) P.anime(0.1); }
      if (jeu === P && !muet) { P.dessiner(0); P.H.image(0.1); }
      return TEST.etat();
    },
    commander: function (fn) { if (jeu) jeu.forcer = fn || null; },
    camera: function (nom) { if (!jeu) return null; if (nom) jeu.K.choisir(nom); return jeu.K.nom; },
    aller: function (x, z, cap) { var P = jeu; if (!P) return Promise.resolve(false); return P.sauter(function () { GG.sim.quadPhysique.replacer(P.moi.v, { x: x, z: z, cap: cap || 0, vitesse: 0 }); }); },
    geler: function (oui) { if (jeu) jeu.gel = oui ? jeu.e.echelle : 0; },                                                 /* l’horloge s’arrête : seul « avancer » fait passer le temps */
    jeu: function () { return jeu; },
    finir: function (res) { if (jeu) jeu.finir(res || null); }
  };

  GG.sim.quadJeu = MOD;
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;

  /* ================================================================== 13. rouler ensemble : les amis à l’écran, la balade, la course, la zone (docs/JEU-QUAD.md, § 8.3) */
  /*
   * X = creerEnsemble(o) : ce que la partie ajoute quand on lui donne « ensemble: E ». Le réseau (quad-ensemble.js) dit où sont les autres et qui a franchi quoi ; ici, ce que l’on en
   * voit, ce que l’on en entend, et ce que l’on a le droit de faire. Rien n’écoute le réseau pour décider : à chaque image on relit E (départ, tour, sortie, classement), si bien
   * qu’un message perdu, un téléphone verrouillé ou une image à refaire ne laissent jamais la partie en plan. Les nouvelles qui arrivent ne servent qu’aux phrases et aux bruits.
   *
   *   X.jeu 'balade'|'course'|'zone'      X.amis : cinq places, toujours les mêmes objets, à la suite de ma machine dans P.machines ; libre : qui vaut ''
   *   X.vu : l’ami que l’on regarde (phase 'spectacle'), ou null      X.retenu() : le feu n’est pas passé, ou ce n’est pas mon tour
   *   X.lire()  avant tout le reste, même pendant un fondu      X.regles(dt)  ce qui change d’état      X.apres()  après M.maj      X.dessiner(dt)  noms, flèches, liste
   *
   * Un seul départ, une seule heure : en course, M.temps est l’heure commune moins celle du feu ; elle court pendant une pause ou un appel, comme chez les autres.
   */
  var CASQUES = ['#ea7a3f', '#8fae66', '#4f9ab1', '#e8bc52', '#c65341', '#9f95c9'];                      /* les teintes que donne l’hôte, les mêmes qu’au salon (js/games/quad.js) */
  var SIGNES = { ici: 'Par ici\u00a0!', attends: 'Attendez-moi', merci: 'Merci\u00a0!', bravo: 'Bravo\u00a0!', atoi: 'À toi\u00a0!' }, MOTS_DE = { balade: ['ici', 'attends', 'merci'], course: ['bravo', 'attends', 'merci'], zone: ['atoi', 'bravo', 'merci'] };
  var PICTO_KLAXON = picto('<path d="M4 9.500v5h3.200L14 19V5L7.200 9.500z"/><path d="M17 9a4.500 4.500 0 0 1 0 6M19.600 6.400a8.200 8.200 0 0 1 0 11.200"/>'), PICTO_SIGNE = picto('<path d="M4 4.500h16v11H11l-4.500 4v-4H4z"/><path d="M8.200 10h.01M12 10h.01M15.800 10h.01" stroke-width="2.800"/>'), PICTO_PAUSE = picto('<path d="M9 6v12M15 6v12" stroke-width="3"/>'), PICTO_AUTRE = picto('<path d="M4 8h13l-3.500-3.500M20 16H7l3.500 3.500"/>');
  /* le casque de chacun, à sa teinte (--c) */
  var CASQUE = '<svg viewBox="0 0 72 60" aria-hidden="true"><path d="M7 37C5 17 19 5 36 5c15 0 25 8 28 21l1 6-9 2 1 14c0 5-3 8-8 8H31C17 56 9 49 7 37Z" fill="#f4f6f7" stroke="#0d1318" stroke-width="2.2" stroke-linejoin="round"/><path d="M8.3 31C9 14 21 6 36 6c14 0 23 7 26.5 18L38 24c-6 0-9 3-10 8z" fill="var(--c)"/><path d="M29 47h27v2c0 4-3 6-7 6H33c-3 0-5-4-4-8Z" fill="var(--c)"/><path d="M34 27c1-3 3-4 6-4h21l3 9-9 2v6H38c-5 0-6-8-4-13Z" fill="#10171d"/><path d="M39 27h20l1 3-22 2z" fill="#9fdcf5" opacity=".9"/><path d="M34 8.5C44 3 57 3 69 9l-3 8-9-2-24 1z" fill="var(--c)" stroke="#0d1318" stroke-width="2.2" stroke-linejoin="round"/><path d="M42 44v6M47 44v6M52 44v6" stroke="#0d1318" stroke-width="2" stroke-linecap="round"/><path d="M13 40c2 6 7 10 14 11" fill="none" stroke="#0d1318" stroke-opacity=".28" stroke-width="2"/></svg>';
  var MEMOIRE = 'gg-quad-course';                                                                       /* ma course en cours, pour une page qui se recharge : portes, pénalités, reprise */

  var STYLES_ENSEMBLE = [
    '.qj-amis { position: absolute; inset: 0; z-index: 6; pointer-events: none; font: 700 14px/1.15 var(--f-texte, sans-serif); color: #fff; } .qj-amis.cache, .en-pause .qj-amis { visibility: hidden; } .qj-noms { position: absolute; inset: 0; z-index: 2; pointer-events: none; overflow: hidden; font: 700 14px/1.15 var(--f-texte, sans-serif); color: #fff; } .qj-noms.cache { visibility: hidden; }',
    '.qj-nom { position: absolute; left: 0; top: 0; display: flex; align-items: center; gap: 5px; padding: 2px 8px 3px 7px; border-radius: 10px; white-space: nowrap; background: rgba(9, 13, 18, .50); opacity: 0; } .qj-nom i, .qj-liste i { flex: none; width: 9px; height: 9px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 1.5px rgba(255, 255, 255, .85); } .qj-nom span { font-weight: 600; color: #dbe6ef; } .qj-nom span:empty { display: none; } .qj-nom.sonne { background: rgba(233, 122, 47, .92); }',
    '.qj-liste { position: absolute; left: calc(var(--sa-g) + 12px); top: var(--sous, calc(var(--sa-h) + var(--u) * 94px)); display: grid; justify-items: start; gap: 3px; } .qj-liste > div { display: flex; align-items: center; gap: 6px; height: 21px; padding: 0 10px 0 7px; border-radius: 11px; white-space: nowrap; background: rgba(9, 13, 18, .54); } .qj-liste > div.non { display: none; } .qj-liste svg { width: 15px; height: 15px; overflow: visible; } .qj-liste u { min-width: 10px; text-align: center; text-decoration: none; color: #ffe2a6; font-variant-numeric: tabular-nums; } .qj-liste u:empty { display: none; } .qj-liste span { font-weight: 600; color: #dbe6ef; font-variant-numeric: tabular-nums; } .qj-liste .la { background: rgba(142, 70, 12, .80); } .qj-liste .pale { opacity: .55; } .qj-liste .sans svg { display: none; } .qj-liste .ligne { background: rgba(116, 22, 14, .82); } .qj-liste.dense { gap: 1px; } .qj-liste.dense > div { height: 18px; }',
    '#sim-plein .qj-signe { position: absolute; top: calc(var(--sa-h) + var(--u) * 72px); display: grid; place-items: center; width: calc(var(--u) * 52px); height: calc(var(--u) * 52px); min-width: 48px; min-height: 48px; padding: 0; border: 1.5px solid rgba(255, 255, 255, .32); border-radius: 50%; color: #fff; background: rgba(9, 13, 18, .52); pointer-events: auto; touch-action: none; -webkit-user-select: none; user-select: none; } #sim-plein .qj-signe svg { width: 25px; height: 25px; pointer-events: none; } #sim-plein .qj-signe.appui { transform: scale(.93); background: rgba(233, 122, 47, .85); } #sim-plein .qj-signe.non { display: none; } #sim-plein .qj-signe.gris { opacity: .42; }',
    '#sim-plein .qj-signe[data-s="klaxon"] { right: calc(var(--sa-d) + 14px); } #sim-plein .qj-signe[data-s="signe"] { right: calc(var(--sa-d) + 14px + var(--u) * 61px); } #sim-plein .qj-signe[data-s="pause"], #sim-plein .qj-signe[data-s="autre"] { top: calc(var(--sa-h) + var(--u) * 10px); right: calc(var(--sa-d) + 14px); } #sim-plein .qj-signe[data-s="autre"] { right: calc(var(--sa-d) + 14px + var(--u) * 61px); }',
    '.qj-mots { position: absolute; top: calc(var(--sa-h) + var(--u) * 72px); right: calc(var(--sa-d) + 14px + var(--u) * 122px); display: flex; gap: 7px; opacity: 0; visibility: hidden; transition: opacity .14s; } .qj-mots.on { opacity: 1; visibility: visible; } #sim-plein .qj-mots button { min-height: max(48px, calc(var(--u) * 52px)); padding: 0 15px; border: 1.5px solid rgba(255, 255, 255, .38); border-radius: 26px; font: 700 16px/1.1 var(--f-texte, sans-serif); color: #fff; background: rgba(9, 13, 18, .82); white-space: nowrap; pointer-events: auto; touch-action: none; } #sim-plein .qj-mots button.sur { color: #1b1005; background: linear-gradient(180deg, #ffd79a, #ffb052); }',
    /* « Relever », d’ordinaire sous « Pause », se range à côté du treuil : sa place est prise par le klaxon */
    '#sim-plein .qj.ensemble:not(.penche) .sim-rond[data-id="redresser"] { right: calc(var(--sa-d) + var(--u) * 232px) !important; bottom: calc(var(--sa-b) + var(--u) * 160px) !important; } #sim-plein .qj.ensemble.gaucher:not(.penche) .sim-rond[data-id="redresser"] { right: auto !important; left: calc(var(--sa-g) + var(--u) * 232px) !important; }',
    /* le feu : trois lampes qui s’allument, puis tout au vert */
    '.qj-feu { position: absolute; left: 50%; top: calc(var(--sa-h) + var(--u) * 62px); transform: translateX(-50%); display: flex; align-items: center; gap: 13px; padding: 8px 15px; border-radius: 24px; background: rgba(9, 13, 18, .82); box-shadow: inset 0 0 0 1px rgba(255, 255, 255, .17); white-space: nowrap; opacity: 0; transition: opacity .3s; } .qj-feu.on { opacity: 1; } .qj-feu.bas { top: calc(var(--sa-h) + var(--u) * 98px); } .qj-feu div { display: flex; gap: 11px; } .qj-feu b { width: 30px; height: 30px; border-radius: 50%; background: #2a3138; box-shadow: inset 0 0 0 2px rgba(255, 255, 255, .18); } .qj-feu b.r { background: radial-gradient(circle at 38% 34%, #ffb0a0, #ff3b22 55%, #c51f0c); box-shadow: 0 0 18px rgba(255, 70, 40, .85); } .qj-feu.vert b { background: radial-gradient(circle at 38% 34%, #d4ffd2, #3fd45c 55%, #1c9b38); box-shadow: 0 0 20px rgba(80, 235, 110, .9); } .qj-feu p { margin: 0 2px 1px 0; max-width: 300px; overflow: hidden; text-overflow: ellipsis; font-size: 17px; } .qj-feu p:empty { display: none; }',
    /* les amis, dans la pause */
    '.qj-tete { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 10px; margin-bottom: 5px; } #sim-plein .qj-tete h2 { margin: 1px 0 0; font-size: 19px; line-height: 1.15; } #sim-plein.petit .qj-tete h2 { font-size: 18px; } .plusieurs .qj-note:empty { display: none; } .qj-gens { display: grid; gap: 2px; } .qj-gens > div { display: grid; grid-template-columns: 11px minmax(0, 1fr) auto; align-items: center; gap: 9px; min-height: 45px; padding-left: 2px; font-size: 16px; line-height: 1.2; } #sim-plein .qj-gens .sim-btn { position: relative; min-height: 43px; padding: 6px 14px; } .qj-gens .sim-btn::after { content: \'\'; position: absolute; inset: -3px 0; } .qj-gens i { width: 11px; height: 11px; border-radius: 50%; background: var(--c); box-shadow: 0 0 0 1.5px rgba(255, 255, 255, .85); } .qj-gens b { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .qj-gens small { font-size: 14px; color: #cfdbe6; }',
    /* le podium : trois marches qui montent l’une après l’autre, la première en dernier */
    '#sim-plein .qj-panneau.qj-p-podium { place-items: end center; background: linear-gradient(0deg, rgba(5, 8, 11, .88) 0%, rgba(5, 8, 11, .46) 62%, rgba(5, 8, 11, .20) 100%); } .qj-podium { width: min(780px, calc(100% - var(--sa-g) - var(--sa-d) - 24px)); height: calc(100% - var(--sa-b) - 14px); display: grid; grid-template: minmax(0, 1fr) / 1.16fr 1fr; gap: 26px; align-items: end; padding-bottom: calc(var(--sa-b) + 6px); box-sizing: border-box; }',
    '.qj-marches { height: 100%; display: grid; grid-template-columns: 1fr 1.12fr 1fr; align-items: end; gap: 7px; min-width: 0; } .qj-marches > div { display: flex; flex-direction: column; align-items: center; min-width: 0; text-align: center; } .neuf .qj-marches > div { animation: qjMarche .55s cubic-bezier(.2, 1.25, .4, 1) backwards; } .neuf .qj-marches .m1 { animation-delay: .95s; } .neuf .qj-marches .m2 { animation-delay: .5s; } .neuf .qj-marches .m3 { animation-delay: .1s; } @keyframes qjMarche { 0% { transform: translateY(70%); opacity: 0; } }',
    '.qj-marches svg { width: 48px; height: 40px; filter: drop-shadow(0 3px 6px rgba(0, 0, 0, .55)); } .qj-marches b { max-width: 100%; margin-top: 5px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font: 700 18px/1.15 var(--f-titre, sans-serif); text-shadow: 0 1px 6px #000; } .qj-marches span { font: 600 16px/1.2 var(--f-titre, sans-serif); font-variant-numeric: tabular-nums; color: #ffe2a6; text-shadow: 0 1px 5px #000; } .qj-marches u { display: grid; place-items: start center; width: 100%; margin-top: 7px; padding-top: 7px; box-sizing: border-box; border-radius: 11px 11px 0 0; text-decoration: none; font: 700 34px/1 var(--f-titre, sans-serif); color: rgba(30, 18, 2, .82); }',
    '.qj-marches .m1 u { height: 40vh; height: calc(var(--ph, 390px) * .40); background: linear-gradient(180deg, #ffd766, #d99a1c); } .qj-marches .m2 u { height: calc(var(--ph, 390px) * .29); background: linear-gradient(180deg, #e9eef2, #a2adb6); } .qj-marches .m3 u { height: calc(var(--ph, 390px) * .20); background: linear-gradient(180deg, #e6a873, #a9622c); } .qj-marches .m1 svg { width: 66px; height: 55px; }',
    /* à six, tout tient ; sinon c’est la liste qui défile, et ma ligne y reste en vue */
    '.qj-verdict { align-self: center; display: flex; flex-direction: column; min-width: 0; max-height: 100%; } .qj-verdict > * { flex: none; } .qj-verdict h2 { margin: 0 0 5px; font: 700 28px/1.08 var(--f-titre, sans-serif); text-shadow: 0 2px 10px #000; } .sim-panneau .qj-verdict p { margin: 0 0 9px; font-size: 16px; line-height: 1.32; color: #e6edf2; } #sim-plein .qj-rangs { flex: 0 1 auto; list-style: none; margin: 0 0 11px; padding: 0; display: grid; gap: 3px; min-height: 51px; overflow-y: auto; touch-action: pan-x pan-y; scrollbar-width: none; } .qj-rangs li { display: grid; grid-template-columns: 20px 11px minmax(0, 1fr) auto; align-items: center; gap: 8px; min-height: 24px; padding: 0 9px; border-radius: 9px; font-size: 15px; background: rgba(255, 255, 255, .08); } .qj-rangs li.moi { background: rgba(255, 194, 61, .26); } .qj-rangs i { width: 11px; height: 11px; border-radius: 50%; background: var(--c); } .qj-rangs b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .qj-rangs span, .qj-rangs em { font-style: normal; font-variant-numeric: tabular-nums; } .qj-rangs small { color: #ffd9a0; font-size: 14px; } .qj-verdict p small { font-size: 14px; color: #ffd9a0; } .sim-panneau .qj-verdict p.ensuite { font-size: 15px; } .sim-panneau .qj-verdict p.ensuite:empty, #sim-plein .qj-rangs:empty { display: none; }',
    '.qj-verdict .bas { display: flex; gap: 8px; } #sim-plein .qj-verdict .bas .sim-btn { flex: 1 1 0; min-width: 0; min-height: 52px !important; padding-left: 10px; padding-right: 10px; } #sim-plein .qj-verdict .bas .jeu { flex: 1.6 1 0; font-size: 19px !important; }'
  ].join('\n');

  /*
   * La case de chacun au départ : la même place pour le même casque (0 à 5) sur tous les téléphones, sans se parler. En course, une grille, deux par deux, vers l’avant de la ligne ;
   * en balade, le long de la piste ; en zone, autour, à cinq mètres au moins du tracé, tournés vers lui. Jamais dans un tronc, un mur, l’eau ou une pente raide.
   */
  function casesDe(S, M, jeu, d) {
    var Q = GG.sim.quadMissions, l = [], k, i, a, n, r, q, u, s, x, z, L = M && M.ligne, cx = 0, cz = 0, OK_ = [];
    function plat(x, z) { var h = S.base(x + 1.1, z) - S.base(x - 1.1, z), g = S.base(x, z + 1.1) - S.base(x, z - 1.1); return sqrt(h * h + g * g) / 2.2; }
    function loin(x, z, m) { for (i = 0; i < l.length; i++) if ((l[i].x - x) * (l[i].x - x) + (l[i].z - z) * (l[i].z - z) < m * m) return false; return true; }
    function bon(x, z, m, p) { return loin(x, z, m) && S.dedans(x, z, 6) && plat(x, z) < p && Q.libre(S, x, z, 1.15); }
    function pose(x, z, c) { l.push({ x: x, z: z, cap: (c % 360 + 360) % 360, vitesse: 0, mode: d.mode, gamme: d.gamme }); }
    if (jeu === 'course' && L) {
      for (k = 0; k < 6; k++) {
        a = k % 2 ? 1 : -1; r = 9.4 - 4.7 * (k >> 1);
        for (n = 0, q = null; n < 10 && !q; n++) {                                                       /* gênée, une case glisse un peu le long de la ligne, puis vers le milieu de la piste */
          s = r + (n % 5) * 0.45 * (n % 2 ? 1 : -1); u = L.en(max(0, s), {}); x = min(1.2, max(0.98, u.w - 0.95)) * a * (n < 5 ? 1 : 0.9);
          q = bon(u.x + cos(u.cap * RAD) * x, u.z + sin(u.cap * RAD) * x, 1.85, 0.42) ? u : null; if (n === 0) OK_ = [u.x + cos(u.cap * RAD) * x, u.z + sin(u.cap * RAD) * x, u.cap];
        }
        if (q) pose(q.x + cos(q.cap * RAD) * x, q.z + sin(q.cap * RAD) * x, q.cap); else pose(OK_[0], OK_[1], OK_[2]);
      }
      return l;
    }
    if (jeu === 'zone' && L) {
      for (i = 0; i < L.n; i++) { cx += L.x[i] / L.n; cz += L.z[i] / L.n; }
      for (r = 6; r <= 26 && l.length < 6; r += 1.6) for (a = 0; a < 360 && l.length < 6; a += 24) {
        x = d.x + sin((d.cap + 180 + (a % 48 ? 1 : -1) * a / 2) * RAD) * r; z = d.z - cos((d.cap + 180 + (a % 48 ? 1 : -1) * a / 2) * RAD) * r;      /* d’abord derrière la ligne, puis de plus en plus sur les côtés */
        for (n = 0, q = 1e9; n < L.n; n += 2) q = min(q, (L.x[n] - x) * (L.x[n] - x) + (L.z[n] - z) * (L.z[n] - z));
        if (q > 25 && bon(x, z, 4.2, 0.30)) pose(x, z, atan2(cx - x, z - cz) * DEG);
      }
    } else {
      pose(d.x, d.z, d.cap); r = S.pistePres(d.x, d.z, 14, {});
      if (r) for (k = 1, a = cos((r.cap - d.cap) * RAD) >= 0 ? 1 : -1; k < 12 && l.length < 6; k++) {
        q = S.surPiste(r.piste, r.s + (k % 2 ? -1 : 1) * a * 5.2 * ((k + 1) >> 1), {}); x = (k % 4 < 2 ? 1 : -1) * min(0.9, max(0, q.largeur / 2 - 1)); s = q.cap + (a > 0 ? 0 : 180);
        if (bon(q.x + cos(s * RAD) * x, q.z + sin(s * RAD) * x, 4.4, 0.34)) pose(q.x + cos(s * RAD) * x, q.z + sin(s * RAD) * x, s);
      }
    }
    for (r = 5.5; r < 40 && l.length < 6; r += 2) for (a = 0; a < 360 && l.length < 6; a += 30) { x = d.x + sin(a * RAD) * r; z = d.z - cos(a * RAD) * r; if (bon(x, z, 4.4, 0.4)) pose(x, z, d.cap); }
    while (l.length < 6) pose(d.x, d.z, d.cap);
    return l;
  }
  MOD._cases = casesDe;                                                                                 /* pour les essais */

  /* où se poser près d’un ami : sur une piste, de sept à vingt-quatre mètres de lui, tourné vers lui ; derrière lui d’abord : il s’éloigne, on le voit partir. Sans piste, un endroit plat. null : nulle part.
     rang : la énième bonne place est pour moi. Deux qui rejoignent le même ami au même instant ne se savent pas : chacun compte les mêmes places, et prend la sienne */
  function presDe(S, w, autres, rang) {
    var Q = GG.sim.quadMissions, D_ = [10, 13.6, 17.2, 20.8, 6.6, 23.9], r = S.pistePres(w.x, w.z, 23, {}), l = [], k, i, n, q, a, d, sens, vx = nb(w.v && w.v.x, 0), vz = nb(w.v && w.v.z, 0); rang = nb(rang, 0);
    function va(x, z, plat) {
      var h, g; d = sqrt((x - w.x) * (x - w.x) + (z - w.z) * (z - w.z)); if (d < 6.5 || d > 24 || !S.dedans(x, z, 8) || !Q.libre(S, x, z, 1.15)) return false;
      h = (S.base(x + 1.1, z) - S.base(x - 1.1, z)) / 2.2; g = (S.base(x, z + 1.1) - S.base(x, z - 1.1)) / 2.2; if (h * h + g * g > plat * plat) return false;
      for (i = 0; i < autres.length; i++) if (autres[i].v && autres[i].v !== w && autres[i].role !== 'moi' && autres[i].qui && (autres[i].v.x - x) * (autres[i].v.x - x) + (autres[i].v.z - z) * (autres[i].v.z - z) < 20) return false;
      for (i = 0; i < l.length; i++) if ((l[i].x - x) * (l[i].x - x) + (l[i].z - z) * (l[i].z - z) < 10) return false;
      return l.push({ x: x, z: z, cap: (atan2(w.x - x, z - w.z) * DEG + 360) % 360, vitesse: 0 }) > rang;
    }
    if (r) {
      sens = vx * vx + vz * vz > 1 ? (vx * sin(r.cap * RAD) - vz * cos(r.cap * RAD) >= 0 ? -1 : 1) : cos((r.cap - w.cap) * RAD) >= 0 ? -1 : 1;
      for (k = 0; k < 2; k++, sens = -sens) for (n = 0; n < 6; n++) {
        q = S.surPiste(r.piste, r.s + sens * D_[n], {}); a = min(0.8, max(0, q.largeur / 2 - 1)) * (n % 2 ? 1 : -1);
        if (va(q.x + cos(q.cap * RAD) * a, q.z + sin(q.cap * RAD) * a, 0.42) || va(q.x, q.z, 0.42)) return l[rang];
      }
    }
    for (n = 0; n < 6; n++) for (a = 0; a < 360; a += 30) if (va(w.x - sin((w.cap + a) * RAD) * D_[n], w.z + cos((w.cap + a) * RAD) * D_[n], 0.28)) return l[rang];
    return l.length ? l[rang % l.length] : null;
  }
  /* à l’arrêt au milieu des autres (A : ses ordres) : le frein de parc ; bousculée, elle freine ; et s’il ne la tient pas (nez en bas, au-delà de 30 %), le pied reste sur la pédale jusqu’à ce qu’elle reparte */
  function retenir(A, v, tenu, d) { A.parking = Math.abs(v.vitesse) < 0.5; if (!tenu) A.glisse = 0; else if (A.parking && Math.abs(v.vitesse) > 0.1) A.glisse += d; A.freins = !A.parking || A.glisse > 0.4 ? 0.8 : 0; }
  MOD._presDe = presDe; MOD._retenir = retenir;

  function etCie(l) { return l.length < 2 ? l[0] || '' : l.slice(0, -1).join(', ') + ' et ' + l[l.length - 1]; }      /* « Léa, Tom et Zoé » */
  function gens(l) { var t = etCie(l); return l.length > 2 && t.length > 22 ? l.length + ' joueurs' : t; }              /* là où il faut tenir sur une ligne : « 5 joueurs » */
  /* au dixième, comme on le lit : l’écart écrit est bien la différence des temps écrits. En passant par le centième, celui que garde l’hôte : sinon, une fois sur vingt, l’arrivée et le podium ne diraient pas le même */
  function dix(t) { return rond(rond(t * 100) / 10) / 10; }
  function secondes(t) { t = abs(t); if (t < 59.95) return virgule(t, 1) + ESP + 's'; t = rond(t); return floor(t / 60) + ESP + 'min ' + ('0' + t % 60).slice(-2) + ESP + 's'; }      /* « 2,4 s », « 2 min 05 s » */

  /*
   * o : {E, P, idVeh, modele(id, options) → Promise<m>, essuyer(m) : le montrer une fois à la carte graphique, sauter(fn, apres, juste), bruit(nom, options), joue(nom, options), secoue(t),
   *      encore() : fermer pour la sortie suivante, panneau(classe, html), poser(q) : ma machine là, cable lâché,
   *      sortie, epreuve : le numéro et le genre de la sortie, tels qu’ils étaient au lancement ; repris : l’image s’était perdue, on repart d’où l’on était ; prochaine() → ce que l’hôte prépare, ou ''}
   */
  function creerEnsemble(o) {
    var E = o.E, P = o.P, e = P.e, S = P.S, SORTIE = o.sortie || E.sortie, QP = GG.sim.quadPhysique, jeu = o.epreuve || E.reglages.jeu; if (jeu !== 'course' && jeu !== 'zone') jeu = 'balade';
    var X = { E: E, jeu: jeu, amis: [], vu: null, go: false, seul: false, tire: null, tirant: '', cases: null, dejaArrive: false, retard: 0, rangTour: 0, ancre: false }, amis = X.amis, chrono = jeu !== 'balade', clos = false, retire = [], i, k; X.encore = o.encore;
    var NOMS = null, BOITE = null, LISTE = null, FEU = null, MOTS = null, B = {}, V3 = new THREE.Vector3(), rangs = [], ordre = [], prets = {}, enRoute = {}, aFaire = [], reserve = null, occupe = false, pretes = false, casques = {};
    var portes = 0, pen = 0, mesT = new Float64Array(80), tListe = 0, tCalme = 0, nFeu = -1, tVert = 0, phrase = '', tFin = 0, partants = {}, tOuvert = 0, tKlaxon = 0, tSpectacle = 0, nLignes = 0, dense = false, tPlace = 0, place = 1e9, ronds = null, attendre = '', dernierDit = 0, aide = 0, visible = false, monTour = null;
    var tAccueil = 0, tCoupure = 0, tRetour = 0, cause = '', guide = 'Votre guide', conclu = false, reporte = false, passe = false, tourDe = '', bonne = '', tBonne = 0, tFige = 0, xFige = 0, zFige = 0, tMuet = 0;

    function moi() { return P.moi; }
    function joueur(id) { var l = E.joueurs, i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
    function ami(id) { var i; if (id) for (i = 0; i < 5; i++) if (amis[i].qui === id) return amis[i]; return null; }
    function ligne(id) { var l = E.classement, i; for (i = 0; i < l.length; i++) if (l[i].id === id) return l[i]; return null; }
    function nomDe(id) { var j = joueur(id), l = ligne(id); return j ? j.nom : l ? l.nom : 'Un ami'; }
    function teinteDe(j) { return CASQUES[j && j.casque >= 0 && j.casque < 6 ? j.casque : 0]; }
    function teinteId(id) { var j = joueur(id); return CASQUES[j ? j.casque : casques[id]] || '#8a97a3'; }      /* même s’il est parti depuis : le podium garde sa couleur */
    function dit(t, g, s) { return P.H ? P.H.toast(t, g, s) : false; }
    X.ami = ami; X.nomDe = nomDe;

    /* ---------------------------------------------------------------- les amis : cinq places fixes. Un état relu à chaque image, un modèle, un nom, une ligne */
    for (i = 0; i < 5; i++) amis.push({ role: 'ami', k: i, qui: '', id: '', nom: '', j: null, v: E.lire('', {}), m: null, F: null, cle: '', pret: false, ou: '', la: true, dit: 0, d: 1e9, hors: 0, ecran: false, x: 0, y: 0, w: 60, gros: 0, peine: 0, appel: 0, sonne: 0, pen: 0, portes: 0, T: new Float64Array(80), ecart: 0, ditEcart: 0, devant: 0, tDevant: 0, tDouble: 0, tAbsent: 0, tAide: 0, tLache: 0, perdu: 0, adieu: 0, clair: 1, coince: 0, tire: false, xc: 0, zc: 0, couche: 0, mots: {}, place: false, lu: 0, haut: 0, oy: 0, liste: false, el: null, t: null, s: null, c: { o: -1, x: -1, y: -1, n: '', s: '', k: -1 } });
    /* il s’en va : sa dernière image s’efface en une demi-seconde (X.lire), immobile */
    function oublie(a) {
      var v = a.v, qui = a.qui, i; a.adieu = a.m && a.m.groupe.visible ? min(1, v.present) : 0; if (!a.adieu) { v.present = 0; if (a.m) a.m.groupe.visible = false; }
      v.vitesse = 0; if (v.v) v.v.x = v.v.y = v.v.z = 0; for (i = 0; i < 4 && v.roues; i++) v.roues[i].omega = v.roues[i].patine = 0; v.treuil = null;
      a.qui = a.ou = ''; a.j = null; a.dit = a.pen = a.portes = a.peine = a.appel = a.sonne = a.ecart = a.ditEcart = a.devant = a.tDevant = a.tDouble = a.tAbsent = a.tLache = a.perdu = a.coince = a.couche = 0; a.tire = false; a.mots = {}; a.T.fill(0); if (X.tire === a) X.tire = null; if (X.tirant === qui) X.tirant = '';
    }
    /* qui est là : relu quand une nouvelle arrive. Les phrases : quelqu’un prend la piste, rentre, s’en va ; jamais au chargement */
    function equipe(muet) {
      var l = E.joueurs, i, a, j, avant;
      for (i = 0; i < 5; i++) if (amis[i].qui && !joueur(amis[i].qui)) oublie(amis[i]);
      for (i = 0; i < l.length; i++) {
        j = l[i]; casques[j.id] = j.casque; if (j.id === E.moi) continue;
        a = ami(j.id); if (!a) { for (k = 0; k < 5 && (amis[k].qui || amis[k].adieu > 0); k++); if (k > 4) for (k = 0; k < 5 && amis[k].qui; k++); a = amis[k]; if (!a) continue; a.adieu = 0; a.clair = 1; a.qui = j.id; a.ou = j.ou; a.la = j.la; }
        if (j.hote) guide = j.nom; a.j = j; a.nom = j.nom; a.F = QP.VEHICULES[j.vehicule] || moi().F; a.id = j.vehicule; avant = a.ou; a.ou = j.ou;
        if (!muet && !chrono && avant !== a.ou) { if (a.ou === 'sortie') { dit(a.nom + ' prend la piste', 'long'); o.joue('etape', { volume: 0.5 }); } else dit(a.nom + ' rentre au salon', 'long'); }
        if (pretes && (a.cle !== '' || a.ou === 'sortie')) habille(a);                                   /* derrière le rideau, c’est l’affaire de X.preparer ; qui est venu depuis s’habille au lever du rideau */
      }
    }

    /* ---------- les modèles : de loin, tous ; quad-modeles.js donne de lui-même de vraies roues aux deux plus grands à l’écran. Un type de machine jamais préparé attend un moment calme :
       d’ici là, l’ami roule sur une machine comme la mienne : on le voit, et rien ne se fige ---------- */
    function habille(a, debut) {
      var j = a.j, type = j && QP.VEHICULES[j.vehicule] ? j.vehicule : moi().id, cle;
      if (!j) return Promise.resolve();
      if (!prets[type]) { apporter(type); type = moi().id; }
      cle = type + ' ' + j.couleur + ' ' + j.casque; if (a.cle === cle) return Promise.resolve();
      a.cle = cle;
      return o.modele(type, debut ? { couleur: j.couleur, tenue: teinteDe(j), loin: true } : { couleur: j.couleur, tenue: teinteDe(j), loin: true, serrer: false }).then(function (m) {
        var vieux = a.m;
        if (clos || a.cle !== cle) { m.detruire(); return null; }
        m.groupe.visible = false; if (P.feux && m.phares) m.phares(P.feux);
        if (debut) { a.m = m; a.pret = true; return null; }
        return Promise.resolve(m.compiler ? m.compiler(P.K.cam, P.scene) : null).then(null, function () { /* il se compilera en se montrant */ }).then(function () {
          if (clos || a.cle !== cle) { m.detruire(); return; }
          o.essuyer(m); a.m = m; a.pret = true; if (vieux) vieux.detruire();
        });
      }, function (x) { a.cle = ''; if (!clos) console.error(x); });
    }
    function apporter(type) {
      var c = 'vehicules/' + type + '.bin', q = P.paquets;
      if (enRoute[type]) return; enRoute[type] = 1;
      (q.a && !q.a(c) && GG.sim.quadCharge ? GG.sim.quadCharge.jeu({ carte: S.id, vehicules: [type], suite: false }) : Promise.resolve()).then(function () { if (!clos) aFaire.push(type); }, function () { enRoute[type] = 0; });
    }
    /* une dizaine de millisecondes de carte graphique : sous un fondu, en pause, ou à l’arrêt ; jamais en roulant */
    function calme(dt) {
      var v = moi().v, t, i;
      tCalme = P.fige || P.halte || P.phase !== 'route' || abs(v.vitesse) < 0.2 ? tCalme + dt : 0;
      if (!aFaire.length || occupe || tCalme < 0.7 && !P.fige) return;
      t = aFaire.shift(); prets[t] = true; occupe = true;
      for (i = 0, k = Promise.resolve(); i < 5; i++) if (amis[i].qui && amis[i].id === t) k = k.then(habille.bind(null, amis[i], false));
      k.then(function () { occupe = false; }, function () { occupe = false; });
    }
    /* derrière le rideau : tous ceux du salon, partis ou non ; seul pour l’instant, une machine cachée comme la mienne garde les nuanceurs prêts pour le premier qui viendra */
    X.preparer = function () {
      var p = Promise.resolve(), q = P.paquets;
      prets[moi().id] = true; E.joueurs.forEach(function (j) { if (QP.VEHICULES[j.vehicule] && (!q.a || q.a('vehicules/' + j.vehicule + '.bin'))) prets[j.vehicule] = true; });
      equipe(true);
      amis.forEach(function (a) { if (a.qui) p = p.then(function () { return habille(a, true); }); });
      if (!amis[0].qui) p = p.then(function () { return o.modele(moi().id, { couleur: '#d8662c', loin: true }); }).then(function (m) { if (clos) { m.detruire(); return; } reserve = m; m.groupe.visible = false; });
      return p;
    };
    X.machines = function () { var l = E.joueurs.map(function (j) { return j.vehicule; }); return l.filter(function (v, i) { return QP.VEHICULES[v] && l.indexOf(v) === i; }); };
    X.reserve = function () { return reserve ? [reserve] : []; };
    X.tenue = function () { var j = joueur(E.moi); return teinteDe(j); };                                  /* chacun en combinaison à la teinte de son casque : c’est elle que porte la pastille devant son prénom */

    /* ---------------------------------------------------------------- à chaque image */
    X.lire = function (dt) {
      var i, a, w, r, m, k;
      for (i = 0; i < 5; i++) {
        a = amis[i];
        if (!a.qui) { if (a.adieu > 0) { a.adieu = max(0, a.adieu - 2 * dt); a.v.present = a.adieu; if (a.m) a.m.groupe.visible = a.pret && a.adieu > 0.02; } continue; }
        w = E.lire(a.qui, a.v); a.d = a.j ? a.j.distance : 1e9;
        if (a.m) a.m.groupe.visible = a.pret && w.present > 0.02;
        a.perdu = w.present < 0.1 && a.ou === 'sortie' ? a.perdu + dt : 0;                                 /* depuis quand on ne le voit plus : son téléphone est coupé, ou c’est l’hôte, et ses nouvelles avec */
        /* planté : c’est son téléphone qui le dit (w.plante). L’aide à la conduite coupe les gaz quand ça patine : des roues qui tournent dans le vide, on n’en voit guère */
        for (k = 0, m = 0; k < 4; k++) { r = w.roues[k]; m = max(m, abs(nb(r.omega, 0))); }
        a.peine = w.present > 0.9 && w.plante ? max(a.peine, 2.1) : w.present > 0.9 && abs(w.vitesse) < 0.5 && (m > 5 || w.retourne > 0.5) ? min(6, a.peine + dt) : max(0, a.peine - 0.5 * dt);
        a.appel = max(0, a.appel - dt); a.sonne = max(0, a.sonne - dt); a.tAide = max(0, a.tAide - dt);
        if (a.tLache > 0 && (a.tLache -= dt) <= 0) { if (a.v.present > 0.5 && !E.mot && a.j && a.j.nouvelles > 0.5) dit(a.nom + ' a décroché', 'long'); o.bruit('crabot', { volume: 0.7 }); }      /* perdu dans une coupure, le câble n’a été décroché par personne */
      }
    };
    X.toucher = function (v, mur) { E.toucher(v, mur); };
    X.envoyer = function (v, arret) { E.envoyer(v, arret); };
    X.cache = function () { E.pause(); };      /* ma page se cache, mon image est perdue : ma machine s’arrête chez les autres, tout de suite */
    X.retenu = function () { return chrono && (!X.go || !!X.vu || X.dejaArrive); };
    /* le chronomètre est celui de tout le monde, celui de l’hôte : depuis le feu, ou depuis que mon tour a commencé, que je bouge ou non. On le pose juste avant que la mission n’ajoute son pas */
    X.heure = function (M, dt) {
      var h = jeu === 'course' ? E.depart : monTour, t = E.heure(); if (!X.go || h === null) return;
      if (jeu === 'zone' && h > t && abs(moi().v.vitesse) > 0.4) h = monTour = t;                          /* parti avant la fin de l’annonce : son chronomètre aussi */
      M.parti = true; M.temps = max(0, (t - h) / 1000 - dt);
    };

    /* ---------------------------------------------------------------- se placer, reprendre */
    X.depart = function (M, d) {
      var j = joueur(E.moi), k;
      if (!X.cases) X.cases = casesDe(S, M, jeu, d);
      k = X.cases[j && j.casque >= 0 && j.casque < 6 ? j.casque : 0]; return { x: k.x, z: k.z, cap: k.cap, vitesse: 0, mode: d.mode, gamme: d.gamme };
    };
    /* la page s’est rechargée en pleine course : même feu, mêmes portes ; ce que l’on avait gardé, sinon ce que l’hôte sait. null : rien à reprendre */
    X.garde = function (M) {
      var l = ligne(E.moi), g = null, n, p, q;
      if (jeu !== 'course' || !M || E.depart === null || !l || E.sortie !== SORTIE) return null;
      if (l.etat === 'arrive') { X.dejaArrive = true; return null; }
      try { g = JSON.parse(root.sessionStorage.getItem(MEMOIRE)); } catch (x) { g = null; }
      if (g && g.c === E.code && g.d === E.depart && g.g && g.g.passage >= l.portes && g.g.passage < M.passages.length && g.g.etats && g.g.etats.length === M.passages.length) return g.g;
      n = min(l.portes, M.passages.length - 1); if (!(n > 0)) return null;
      M.passage = n; g = M.emporter(); M.passage = 0; if (!g) return null;
      p = M.passages[n - 1]; q = p.reprise || p; g.etape = M.passages[n].etape; g.temps = (E.heure() - E.depart) / 1000; g.reprise.x = q.x; g.reprise.z = q.z; g.reprise.cap = q.cap; if (q.s !== undefined) g.reprise.s = q.s;
      for (k = 0; k < n; k++) g.etats[k] = 'passee'; return g;
    };
    function range(g) { try { if (g) root.sessionStorage.setItem(MEMOIRE, JSON.stringify({ c: E.code, d: E.depart, g: g })); else root.sessionStorage.removeItem(MEMOIRE); } catch (x) { /* navigation privée */ } }

    /* le rideau est levé, ma machine est posée : on le dit. Faux : l’hôte a déjà ouvert une autre sortie */
    X.partir = function () {
      var M = P.M, l; portes = M && M.passage || 0; pen = M && M.penalites || 0; mesT[portes] = M ? M.temps + pen : 0;
      E.classement.forEach(function (q) { var a = ami(q.id); if (a) { a.portes = q.portes; a.T[min(79, q.portes)] = q.temps; } });
      if (!E.place(M ? M.passages.length : 0, SORTIE) && E.etat !== 'fini') return false;                  /* l’hôte s’en est allé pendant ce temps : la piste reste à moi */
      X.visible(true); E.envoyer(moi().v); pretes = true; equipe(true);
      if (chrono) { l = ligne(E.moi); X.dejaArrive = !!l && l.etat === 'arrive'; } else if (E.etat !== 'fini') tAccueil = 3;
      return true;
    };
    function presents() { var l = [], i; for (i = 0; i < 5; i++) if (amis[i].qui && amis[i].j && amis[i].j.la && amis[i].ou === 'sortie') l.push(amis[i].nom); return l; }
    /* les premiers mots d’une balade : où sont les autres ? On attend, trois secondes au plus, que chacun l’ait dit. Tous partis plus loin : on me pose près d’eux, là où ils sont le plus nombreux ; c’est ce que promettait « Les rejoindre » */
    function accueil(dt) {
      var l = [], tous = presents(), i, k, n, a, q = null, pres = null, plus = 0;
      for (i = 0; i < 5; i++) {
        a = amis[i]; if (!a.qui || !a.j || !a.j.la || a.ou !== 'sortie') continue;
        if (!(a.v.present > 0.3)) { if (tAccueil > dt) { tAccueil -= dt; return; } continue; }
        if (!pres || a.d < pres.d) pres = a; if (a.d < 60) l.push(a.nom);
        for (k = n = 0; k < 5; k++) if (amis[k].qui && amis[k].v.present > 0.3 && (amis[k].v.x - a.v.x) * (amis[k].v.x - a.v.x) + (amis[k].v.z - a.v.z) * (amis[k].v.z - a.v.z) < 3600) n++;
        if (n > plus || n === plus && a.d < q.d) { plus = n; q = a; }
      }
      tAccueil = 0;
      if (!tous.length) dit('Personne encore\u00a0: les autres vous rejoindront ici', 'long');
      else if (pres && pres.d > 60 && !o.repris) X.rejoindre(q.qui);
      else if (!pres || pres.d > 25) dit(pres ? pres.nom + ' est à ' + metres(pres.d) + '\u00a0: «\u00a0Pause\u00a0», puis «\u00a0Rejoindre\u00a0»' : gens(tous) + (tous.length > 1 ? ' roulent déjà' : ' roule déjà') + '\u00a0: «\u00a0Pause\u00a0», puis «\u00a0Rejoindre\u00a0»', 'long');
      else dit(l.length > 1 && l.length === E.joueurs.length - 1 ? 'Tout le monde est là' : gens(l) + (l.length > 1 ? ' sont là' : ' est là'), 'long');
    }

    /* ---------------------------------------------------------------- ce qui change d’état : relu à chaque image */
    X.regles = function (dt) {
      if (clos) return;
      if (E.sortie !== SORTIE && E.etat !== 'fini') { o.encore(); return; }
      if (P.phase === 'essai') return;                                                                     /* mon premier départ : je prends le guidon en main. Le feu, le tour, l’ami à regarder se rattrapent en la quittant */
      if (E.etat === 'fini' && !X.seul) seul();
      calme(dt); aider(dt); reseau(dt); raconter(dt); if (tAccueil > 0 && !P.fige && P.phase === 'route') accueil(dt);
      if (tOuvert > 0 && (tOuvert -= dt) <= 0) ouvrirMots(false); tKlaxon = max(0, tKlaxon - dt); if (tMuet > 0 && (tMuet -= dt) <= 0) B.signe.classList.remove('gris');
      if (!chrono || X.seul && !X.go) { if (X.seul && chrono && !X.go) { X.go = true; feu(-1, ''); if (X.dejaArrive) suite(); else if (jeu === 'zone') jouer(); } return; }
      tourne(dt); if (!X.go) attente(); else if (tVert > 0 && (tVert -= dt) <= 0) feu(-1, '');
      if (P.phase === 'spectacle' && !P.fige) { tSpectacle += dt; if (tSpectacle > 1) spectacle(); }
      if (P.phase === 'attente' && !P.fige) { tFin += dt; if (tFin > 1.5 && (jeu === 'course' || X.seul)) suite(); }
    };

    /* ---------- le réseau, dit avec des prénoms ---------- */
    /* la sortie s’est refermée : pourquoi. js/online.js ne connaît qu’un « hôte », et dit « a quitté » même de qui n’a pas retrouvé le réseau */
    function motFin() {
      var c = E.panne ? E.panne() : ''; if (c === 'hote' || c === 'veille') return guide + ' n’a pas retrouvé le réseau';
      return c === 'moi' || c === 'doute' ? 'Le réseau n’est pas revenu' : (E.mot || 'La sortie est terminée').replace(/^L’hôte/, guide).replace(/\.$/, '');
    }
    function seul() {
      var i; X.seul = true; X.tire = null; phrase = bonne = ''; tAccueil = 0; for (i = 0; i < 5; i++) if (amis[i].qui) oublie(amis[i]); ouvrirMots(false); boutons(); X.grave = motFin() + '\u00a0: la piste est à vous'; dit(X.grave, 'long');
      if (P.phase === 'spectacle') finale(); else if (P.phase === 'podium') podium();
    }
    /* un ami sans réseau : on le dit au bout de six secondes, une fois ; et son retour. Plus personne ne parle ? C’est peut-être moi : on attend d’en être sûr. Quand la coupure est chez moi, ou chez
       l’hôte par qui tout passe, on ne juge personne, ni les quatre secondes d’après : leurs nouvelles se sont perdues avec les miennes */
    function reseau(dt) {
      var i, a, n = 0, m = 0;
      if (E.mot) { tCoupure += dt; tRetour = 4; } else if (tRetour > 0) tRetour -= dt; if (bonne && (tBonne -= dt) <= 0) { dit(bonne, 'long'); bonne = ''; }
      for (i = 0; i < 5; i++) if ((a = amis[i]).qui && a.j) { m++; if (a.j.la && a.j.nouvelles > 0.2) n++; }
      if (tRetour <= 0 && tCoupure) { if (m && !n && tCoupure > 100 && E.role === 'h') { dit('Les autres sont partis pendant la coupure', 'long'); for (i = 0; i < 5; i++) amis[i].dit = 2; } tCoupure = 0; }
      for (i = 0; i < 5; i++) {
        a = amis[i]; if (!a.qui || !a.j || a.ou !== 'sortie') continue;
        if (tRetour > 0) { a.tAbsent = 0; continue; }
        a.tAbsent = a.j.la && a.j.nouvelles > 0.2 ? 0 : a.tAbsent + dt;
        if (a.tAbsent > (n || !a.j.la ? 6 : 12) && !a.dit) { a.dit = 1; dit(a.nom + ' n’a plus de réseau', 'long'); } else if (a.dit && !a.tAbsent) { a.dit = 0; dit(a.nom + ' est de retour', 'long'); }
      }
    }

    /* ---------- ce que l’on raconterait à table : un ami s’est retourné ; un ami planté est enfin sorti. Une fois. D’un prénom, on ne sait pas s’il est d’un garçon ou d’une fille : rien ne s’accorde ---------- */
    function raconter(dt) {
      var i, a, w, d;
      for (i = 0; i < 5; i++) {
        a = amis[i]; w = a.v; if (!a.qui || !(w.present > 0.9)) continue;
        d = w.retourne > 0.5 ? ' fait la culbute' : w.pilote && w.pilote.ejecte ? ' mord la poussière' : '';
        if (!d) a.couche = min(0, a.couche + dt); else if (a.couche >= 0 && (a.couche += dt) > 0.8) { a.couche = -20; dit(a.nom + d, 'long'); o.joue('declic', { hauteur: 0.6, volume: 0.6 }); } else if (a.couche < 0) a.couche = -20;
        if (w.plante || a.peine > 2) { if (!a.coince) { a.xc = w.x; a.zc = w.z; } a.coince += dt; a.tire = a.tire || X.tirant === a.qui || X.tire === a; continue; }
        if (!a.coince) continue; d = (w.x - a.xc) * (w.x - a.xc) + (w.z - a.zc) * (w.z - a.zc);
        if (d > 9 && abs(w.vitesse) > 0.8) { if (a.tire || a.coince > 6 && !chrono) { dit(a.nom + (a.tire ? ' est hors d’affaire\u00a0!' : ' repart\u00a0!'), 'or'); o.joue('etape', { volume: 0.7 }); } a.coince = 0; a.tire = false; }
      }
    }

    /* ---------- le feu : trois lampes, à l’heure commune ---------- */
    function feu(n, texte) {
      var b, i; if (!FEU) return;
      if (n !== nFeu) { nFeu = n; b = FEU.querySelectorAll('b'); FEU.classList.toggle('on', n >= 0); FEU.classList.toggle('vert', n === 4); for (i = 0; i < 3; i++) b[i].className = n > i && n < 4 ? 'r' : ''; }
      if (FEU.lastChild.textContent !== texte) FEU.lastChild.textContent = texte;
    }
    function attente() {
      var r, n, l, i;
      if (X.dejaArrive) { X.go = true; suite(); return; }
      if (E.depart === null) {
        l = E.joueurs; for (i = 0, n = ''; i < l.length; i++) if (l[i].attendu && l[i].ou !== 'sortie') n += l[i].id;
        if (n !== attendre || nFeu < 0) { attendre = n; n = []; for (i = 0; i < l.length; i++) if (l[i].attendu && l[i].ou !== 'sortie') n.push(l[i].nom); feu(0, n.length ? 'On attend ' + gens(n) : 'Tout le monde est là'); }
        return;
      }
      r = (E.depart - E.heure()) / 1000;
      if (r > 0) { n = r > 3 ? 0 : 4 - Math.ceil(r); if (n > 0 && n !== nFeu) { o.joue('bip', { volume: 0.7 }); o.secoue('light'); } feu(n, n || jeu === 'zone' ? '' : 'Au vert, tout le monde part'); return; }
      X.go = true; X.retard = -r;
      if (jeu === 'course') { P.M.parti = true; if (P.M.passage > 0) { dit('La course continue\u00a0: porte ' + (P.M.passage + 1) + ' sur ' + P.M.passages.length, 'long'); feu(-1, ''); return; } if (X.retard > 3) { dit('Ils sont partis depuis ' + rond(X.retard) + ' secondes\u00a0: foncez\u00a0!', 'long'); feu(-1, ''); return; } }
      if (X.retard > 3) { feu(-1, ''); return; }                                                           /* arrivé après le feu, en zone : les tours sont commencés */
      feu(4, ''); tVert = 1.3; o.joue('bip', { volume: 0.9, hauteur: 1.6 }); o.secoue('success'); if (jeu === 'course') P.K.vite();
    }

    /* ---------- la zone : à qui le tour ---------- */
    function tourne(dt) {
      var t = E.tour, a = null, l, j;
      if (jeu !== 'zone' || P.fige || P.phase === 'charge' || E.depart === null) return;
      if (!t) { if (X.go && (X.rangTour || X.dejaArrive) && P.phase !== 'podium') finale(); return; }
      if (t.rang === X.rangTour) { immobile(dt); return; }
      if (P.phase === 'attente' && tFin < 1.5 && X.rangTour) return;                                     /* le film de mon arrivée va à son terme */
      if (t.id !== E.moi && !(a = ami(t.id))) { if (P.phase === 'route') { P.phase = 'spectacle'; P.C.cmd.visible(false); boutons(); } return; }      /* on ne l’a pas encore dans l’équipe */
      l = tourDe && X.rangTour ? ligne(tourDe) : null; j = joueur(tourDe);
      if (tourDe === E.moi) { if (l && l.etat === 'roule' && !reporte) reporte = passe = true; }      /* l’hôte a passé mon tour : je roulerai en dernier */
      else if (l && j && l.etat !== 'arrive') dit(l.nom + (!j.la ? ' n’a plus de réseau\u00a0: au suivant' : l.etat === 'abandon' ? ' abandonne' : ' passe son tour'), 'long');
      X.rangTour = t.rang; tourDe = t.id; tFige = 0; if (a) regarder(a); else jouer();
    }
    /* personne ne bouge depuis vingt ou trente secondes : à moi, on me le rappelle ; à un autre, on le dit, et l’hôte peut passer son tour */
    function immobile(dt) {
      var a = X.vu, mien = E.tour.id === E.moi, v = mien ? moi().v : a && a.qui === E.tour.id && roulent(a) ? a.v : null;
      if (!X.go || !v || (v.x - xFige) * (v.x - xFige) + (v.z - zFige) * (v.z - zFige) > 1) { if (v) { xFige = v.x; zFige = v.z; } tFige = 0; return; }
      tFige += dt;
      if (mien) { if (tFige > 20 && tFige - dt <= 20 && !P.M.passage && !P.halte) { dit('C’est à vous\u00a0! Les autres attendent', 'or'); o.secoue('medium'); } }
      else if (tFige > 30 && tFige - dt <= 30) dit(a.nom + (a.portes ? ' ne bouge plus' : ' ne part pas') + (E.role === 'h' ? '\u00a0: «\u00a0Pause\u00a0», puis «\u00a0Passer son tour\u00a0»' : ''), 'long');
    }
    /* le chronomètre part trois secondes après « À vous ! », ou dès que je bouge ; pour qui ouvre, c’est le feu qui le donne. Revenu après avoir passé mon tour : tout à zéro */
    function jouer() {
      var M = P.M, q = M.passage > 0 && M.reprise || M.depart; monTour = null;
      o.sauter(function () { X.vu = null; P.phase = 'route'; E.regarder(null); if (!M.passage) M.penalites = 0; o.poser({ x: q.x, z: q.z, cap: q.cap, vitesse: 0 }); P.C.neuf(q.mode, q.gamme); P.K.film(''); P.C.cmd.visible(!P.halte); boutons(); }, function () {
        var h = E.heure(), ouvre = E.depart !== null && E.depart > h; monTour = ouvre ? E.depart : h + 3000; P.neutre = P.arret = true; P.H.neuf();
        dit(ouvre ? 'Vous ouvrez le trial' : 'À vous\u00a0! Les autres vous regardent', 'or'); o.joue('etape', { volume: 0.7 }); o.secoue('success');
      });
    }
    /* « Passer mon tour » (plusTard : sans avoir commencé, je repasserai en dernier, une fois), « Abandonner » ; pour l’hôte, le tour de celui qui ne bouge plus */
    X.passer = function (plusTard) { if (jeu !== 'zone' || !E.tour) return; if (E.tour.id === E.moi) { P.M.etat = 'encours'; if (plusTard) { reporte = true; dit('Vous passerez en dernier', 'long'); } } E.suivant(plusTard); };
    X.boutonTour = function () {
      var t = jeu === 'zone' && E.tour, a = t && ami(t.id); if (!t || !X.go) return '';
      if (t.id === E.moi) return P.phase !== 'route' || X.retenu() ? '' : t.puis && !reporte && !P.M.passage ? bouton('passer', 'Passer mon tour') : bouton('abandonner', 'Abandonner');
      return E.role === 'h' && !X.seul && a && (tFige > 30 || a.perdu > 3 || !a.j.la) ? bouton('passer', 'Passer son tour') : '';
    };

    /* ---------- regarder un ami : la caméra va près de lui, le terrain aussi ; ma machine est rangée. Tout change au noir, jamais avant ---------- */
    function regarder(a) {
      if (P.phase === 'spectacle' && X.vu === a && a.qui) { tSpectacle = 0; return; }
      o.sauter(function () {
        var k; tSpectacle = 0; X.vu = a; P.phase = 'spectacle'; P.C.cmd.visible(false); P.C.conseille(null); E.regarder(a.qui);
        if (jeu === 'zone') { k = X.depart(P.M, P.M.depart); if ((moi().v.x - k.x) * (moi().v.x - k.x) + (moi().v.z - k.z) * (moi().v.z - k.z) > 4) o.poser(k); }
        P.K.film('spectateur', a.F); boutons();
      }, function () { P.H.neuf(); boutons(); dit((jeu === 'zone' ? 'Au tour ' + deNom(a.nom) : 'Vous regardez ' + a.nom) + (E.tour && E.tour.puis === E.moi ? '\u00a0; ensuite, c’est à vous' : passe ? '\u00a0; vous passerez en dernier' : ''), 'long'); passe = false; });
    }
    /* son téléphone est coupé, ou dort. Quand c’est le mien, ou celui de l’hôte par qui tout passe, on n’accuse personne d’autre, ni juste après */
    function coupe(a, s) { return cause ? a.qui === 'h' && (cause === 'hote' || cause === 'veille') : tRetour <= 0 && (a.perdu > s || !a.j || !a.j.la); }
    /* il roule encore, et on le voit : trois secondes sans rien de lui, et la caméra ne filmerait plus qu’un paysage */
    function roulent(a) { var l = a && a.qui && ligne(a.qui); return !!l && l.etat === 'roule' && !!a.j && a.j.la && a.ou === 'sortie' && a.perdu < 3; }
    X.roule = function () { var i; for (i = 0; i < 5; i++) if (roulent(amis[i])) return true; return false; };
    /* en course : qui regarder ? Le mieux placé qui roule encore ; personne : c’est fini */
    function spectacle() {
      var l = E.classement, i, a;
      if (jeu === 'zone') { if (X.seul) finale(); return; }
      if (roulent(X.vu)) return;
      for (i = 0; i < l.length; i++) { a = ami(l[i].id); if (roulent(a)) { if (tSpectacle > (X.vu ? 2.2 : 0)) regarder(a); return; } }
      if (tSpectacle > 2.4 || !X.vu) finale();
    }
    function autre() { var i, n = X.vu ? X.vu.k : -1, a; if (P.fige) return; for (i = 1; i <= 5; i++) { a = amis[(n + i + 5) % 5]; if (a !== X.vu && jeu === 'course' && roulent(a)) { regarder(a); return; } } dit('Personne d’autre ne roule', 'refus'); }

    /* ---------- mon arrivée ---------- */
    X.arrive = function (gagne) {
      var M = P.M, l; P.phase = 'attente'; tFin = 0; P.res = M.resultat(false); P.C.conseille(null); P.C.cmd.visible(false); P.K.film('fin'); boutons(); range(null);
      if (gagne) { E.dire('porte', { portes: M.passages.length, temps: M.temps }); E.dire('arrivee', { temps: M.temps + M.penalites, penalites: M.penalites }); }
      l = maPlace();
      dit(!gagne ? 'Fin de votre passage' : jeu === 'zone' ? (M.penalites ? compteFautes(M.penalites) + ', en ' + duree(M.temps, true) : 'Sans faute\u00a0! ' + duree(M.temps, true)) : (X.seul ? 'À l’arrivée\u00a0: ' : l > 1 ? l + 'e, en ' : 'En tête à l’arrivée\u00a0! ') + duree(M.temps + M.penalites, true), 'or');
      o.joue(gagne ? 'reussite' : 'echec', { volume: gagne ? 1 : 0.6 }); o.secoue(gagne ? 'success' : 'warning');
      if (jeu === 'zone') setTimeout(function () { if (!clos) E.suivant(); }, 1200);
    };
    function suite() { tSpectacle = 9; X.vu = null; if (jeu === 'zone') P.phase = 'spectacle'; spectacle(); }
    function compteFautes(p) { var n = rond(p / nb(P.M && P.M.def && P.M.def.faute, 5)); return n + (n > 1 ? ' pénalités' : ' pénalité'); }

    /* ---------- le podium ---------- */
    /* Au trial, le moins de pénalités gagne ; à égalité, le plus rapide : on écrit donc le temps de conduite, sans elles. En course, le temps les comprend */
    function brut(q) { return dix(q.temps) - (jeu === 'zone' ? q.penalites : 0); }
    function devant(q, r) { return jeu === 'zone' && q.penalites !== r.penalites ? q.penalites < r.penalites : q.temps <= r.temps; }
    /* le classement, avec mon arrivée dès que j’ai passé la ligne : l’hôte ne l’a pas encore lue, son téléphone est coupé, ou il est parti pour de bon, et personne ne la lira plus */
    function tableau() {
      var l = E.classement, q = ligne(E.moi), r = P.res, i;
      if (!r || !r.reussi || q && q.etat === 'arrive') return l;
      l = l.filter(function (x) { return x.id !== E.moi; }); r = { id: E.moi, nom: 'Vous', temps: r.temps, penalites: r.penalites, portes: P.M.passages.length, etat: 'arrive', attend: !X.seul && !!E.mot };
      for (i = 0; i < l.length && l[i].etat === 'arrive' && devant(l[i], r); i++); l.splice(i, 0, r); return l;
    }
    function maPlace() { var l = tableau(), i; for (i = 0; i < l.length; i++) if (l[i].id === E.moi) return i + 1; return l.length + 1; }
    function finale() {
      if (P.phase === 'podium' || conclu) return; conclu = true;
      function la() { P.phase = 'podium'; X.vu = null; E.regarder(null); P.C.cmd.visible(false); P.H.visible(false); P.K.film('fin'); boutons(); X.visible(false); feu(-1, ''); }
      if (!X.vu && !P.fige) { la(); podium(true); } else o.sauter(la, function () { podium(true); });      /* de l’ami que je regardais à ma machine, sous un fondu */
    }
    function podium(neuf) {
      var l, p = P.panneau, q;
      if (!neuf && !p) return;
      if (!neuf) { q = document.createElement('div'); q.innerHTML = htmlPodium(false); accorde(p.el.firstChild, q.firstChild); return; }
      p = o.panneau('qj-p-podium', htmlPodium(true)); p.el.style.setProperty('--ph', e.h + 'px');
      l = p.el.querySelector('.qj-rangs .moi'); if (l) l.parentNode.scrollTop = l.offsetTop - l.parentNode.offsetTop - (l.parentNode.clientHeight - l.offsetHeight) / 2;
      l = tableau(); q = l[0] && l[0].id === E.moi && l[0].etat === 'arrive'; o.joue(q ? 'reussite' : 'etape', { volume: 0.9 }); if (q) o.secoue('success');
    }
    /* y remplace x, morceau par morceau, et seulement là où il a changé : ni le bouton sous le doigt, ni la liste que l’on fait défiler ne bougent */
    function accorde(x, y) {
      var a = x.children, b = y.children, i, n = b.length;
      if (x.innerHTML === y.innerHTML) return;
      for (i = 0; i < n && a.length === n && a[i].tagName === b[i].tagName && a[i].className === b[i].className && !b[i].hasAttribute('data-a'); i++);
      if (!n || i < n || y.childNodes.length !== n || x.childNodes.length !== n) { x.innerHTML = y.innerHTML; return; }
      for (i = 0; i < n; i++) { if (a[i].getAttribute('style') !== b[i].getAttribute('style')) a[i].setAttribute('style', b[i].getAttribute('style') || ''); accorde(a[i], b[i]); }
    }
    function ditEcart(p, q) { return jeu === 'zone' && p.penalites !== q.penalites ? compteFautes(q.penalites - p.penalites) : secondes(brut(q) - brut(p)); }      /* de q à celui qui le devance */
    function htmlPodium(neuf) {
      var l = tableau(), a = l.filter(function (q) { return q.etat === 'arrive'; }), n = a.length, r = a.map(function (q) { return q.id; }).indexOf(E.moi), hote = E.role === 'h', zone = jeu === 'zone', p = n > 1 && a[0].penalites !== a[1].penalites && zone, titre, mot, oui = [], id, q;
      if (X.seul) l = l.filter(function (q) { return q.etat !== 'roule'; });                               /* la sortie refermée, on ne sait plus où en sont ceux qui roulaient */
      function marche(q, i) { return '<div class="m' + i + '"' + (q ? ' style="--c:' + teinteId(q.id) + '">' + CASQUE + '<b>' + esc(q.id === E.moi ? 'Vous' : q.nom) + '</b><span>' + (zone ? compteFautes(q.penalites) + '</span><span>' : '') + duree(brut(q), true) + '</span><u>' + i + '</u>' : '>') + '</div>'; }
      titre = !n ? 'Personne à l’arrivée' : r === 0 ? (n > 1 ? 'Vous gagnez\u00a0!' : 'Parcours bouclé\u00a0!') : esc(a[0].nom) + ' l’emporte\u00a0!';
      mot = n < 2 ? (n ? duree(brut(a[0]), true) : 'La prochaine sera la bonne.') : r === 0 ? (!p && brut(a[1]) - brut(a[0]) < 1 ? 'D’un cheveu\u00a0: ' : '') + ditEcart(a[0], a[1]) + (p ? ' de moins que ' : ' devant ') + esc(a[1].nom) :
        r > 0 ? 'Vous êtes ' + (r + 1) + 'e, à ' + ditEcart(a[0], a[r]) + (r > 1 && ditEcart(a[r - 1], a[r]) !== ditEcart(a[0], a[r]) && brut(a[r]) - brut(a[r - 1]) < 15 ? ' ; ' + esc(a[r - 1].nom) + ' n’était qu’à ' + ditEcart(a[r - 1], a[r]) : '. La revanche\u00a0?') : esc(a[1].nom) + ' suit, à ' + ditEcart(a[0], a[1]);
      if (r >= 0 && a[r].attend) mot += ' <small>À confirmer quand ' + (cause === 'moi' ? 'le réseau' : esc(guide)) + ' sera de retour.</small>'; else if (X.seul) mot += ' <small>' + esc(motFin()) + '.</small>';
      for (id in partants) if (id !== E.moi && joueur(id)) oui.push(esc(nomDe(id))); if (partants[E.moi] && oui.length) oui.push('vous'); q = !X.seul && o.prochaine && o.prochaine();
      q = (q ? '<b>' + (hote ? 'Prochaine sortie' : esc(guide) + ' a choisi') + '\u00a0:</b> ' + esc(q) + '. ' : '') + (oui.length ? (oui.length > 1 ? 'Repartent\u00a0: ' : 'Repart\u00a0: ') + etCie(oui) + '. ' : partants[E.moi] ? 'Vous en êtes. ' : '') + (partants[E.moi] && !hote ? esc(guide) + ' donne le départ.' : '');
      return '<div class="qj-podium' + (neuf ? ' neuf' : '') + '"><div class="qj-marches">' + marche(a[1], 2) + marche(a[0], 1) + marche(a[2], 3) + '</div><div class="qj-verdict"><h2>' + titre + '</h2><p>' + mot + '</p>' +
        '<ul class="qj-rangs">' + (l.length > 1 ? l.map(function (q, i) { var ok = q.etat === 'arrive'; return '<li class="' + (q.id === E.moi ? 'moi' : '') + '"><em>' + (ok ? i + 1 : '–') + '</em><i style="--c:' + teinteId(q.id) + '"></i><b>' + esc(q.id === E.moi ? 'Vous' : q.nom) + '</b><span>' + (ok ? (zone ? '<small>' + compteFautes(q.penalites) + '</small> ' : '') + duree(brut(q), true) + (q.penalites && !zone ? ' <small>dont ' + rond(q.penalites) + ESP + 's</small>' : '') : q.etat === 'roule' ? 'en piste' : 'abandon') + '</span></li>'; }).join('') : '') + '</ul>' +
        '<p class="ensuite">' + q + '</p><div class="bas">' + (X.seul ? '' : hote ? bouton('encore', 'On remet ça\u00a0!', 'jeu') : partants[E.moi] ? '' : bouton('partant', 'J’en suis\u00a0!', 'jeu')) + bouton('quitter', X.seul ? 'Revenir' : 'Au salon') + '</div></div></div>';
    }
    X.partant = function () { partants[E.moi] = 1; E.dire('geste', { encore: 1 }); podium(false); };

    /* ---------------------------------------------------------------- les portes, les écarts : « Léa, 2,4 s devant » */
    X.apres = function () {
      var M = P.M, n, a, i, b = null, t;
      if (M.penalites !== pen) { pen = M.penalites; E.dire('geste', { pen: rond(pen) }); }
      if (M.passage <= portes || M.etat !== 'encours') return;
      n = portes = M.passage; mesT[min(79, n)] = M.temps + M.penalites; E.dire('porte', { portes: n, temps: M.temps }); if (jeu !== 'course') return;
      range(M.emporter());
      for (i = 0; i < 5; i++) { a = amis[i]; if (!roulent(a) || !ecart(a)) continue; if (!b || abs(a.ecart) < abs(b.ecart)) b = a; }
      /* la liste le montre à chaque instant : on ne le dit que s’il a fondu d’un tiers, ou grandi de moitié, depuis la dernière fois */
      t = heure(); if (!b || t - dernierDit < 6 || b.ditEcart * b.ecart > 0 && abs(b.ecart) > 0.7 * abs(b.ditEcart) && abs(b.ecart) < 1.5 * abs(b.ditEcart) + 2) return;
      dernierDit = t; b.ditEcart = b.ecart; dit(b.nom + ', ' + secondes(b.ecart) + (b.ecart < 0 ? ' devant' : ' derrière'), 'etat');
    };
    /* l’écart à la dernière porte que nous avons franchie tous les deux, pénalités comprises ; > 0 : il est derrière. Celui qui en a une de plus en a au moins le temps écoulé depuis : l’écart
       vit entre deux portes, et ne dit jamais « derrière » de celui qui vient de passer devant. Faux : on n’en sait rien encore */
    function ecart(a) {
      var n = min(79, a.portes, portes), t = P.M.temps, k = false; while (n > 0 && !(a.T[n] > 0 && mesT[n] > 0)) n--;
      if (n) { a.ecart = a.T[n] - mesT[n] || 0.01; k = true; } if (P.phase !== 'route' || P.M.etat !== 'encours') return k;
      if (a.portes > portes && (n = a.T[min(79, portes + 1)]) > 0) { n = min(-0.1, n - t - P.M.penalites); a.ecart = k ? min(a.ecart, n) : n; k = true; }
      else if (portes > a.portes && (n = mesT[min(79, a.portes + 1)]) > 0 && t + a.pen > n) { n = max(0.1, t + a.pen - n); a.ecart = k ? max(a.ecart, n) : n; k = true; }
      return k;
    }
    function porteDe(id, d) {
      var a = ami(id); if (a && d.portes > a.portes) { a.portes = d.portes; a.T[min(79, d.portes)] = d.temps + a.pen; }
    }
    /* qui double qui : dit au bout d’une seconde, le temps que la nouvelle de sa porte ait rattrapé la mienne ; et au coude à coude, pas plus d’une fois en huit secondes, si c’est toujours vrai. Lu dix fois par seconde, avec la liste */
    function double(a) {
      var d = a.ecart < 0 ? 1 : -1; if (d === a.devant) { a.tDevant = 0; return; } if (a.devant && ((a.tDevant += 0.1) < 1 || heure() - a.tDouble < 8)) return;
      if (a.devant) { dernierDit = a.tDouble = heure(); a.ditEcart = a.ecart; dit(d > 0 ? a.nom + ' passe devant' : 'Vous passez devant ' + a.nom, d > 0 ? 'mal' : 'or'); } a.devant = d; a.tDevant = 0;
    }

    /* ---------------------------------------------------------------- les signes : reçus, envoyés */
    function entendre(a, fort) {                                                                         /* son klaxon : placé, atténué, à sa note */
      var c = P.K.cam.matrixWorld.elements, x = a.v.x - c[12], z = a.v.z - c[14], d = sqrt(x * x + z * z) + 0.1;
      o.bruit('klaxon', { volume: fort / (1 + max(0, d - 6) / 26), pan: 0.85 * (x * c[0] + z * c[2]) / d, hauteur: 0.92 + 0.045 * nb(a.j && a.j.casque, 0) }); return d;
    }
    function nouvelle(genre, id, d) {
      var a = id && id !== E.moi ? ami(id) : null, q, t;
      if (clos) return;
      if (genre === 'joueurs' || genre === 'entre' || genre === 'sort') {
        if (genre === 'sort' && a && a.dit !== 2) dit(a.nom + ' s’en va', 'long'); equipe(genre === 'sort');
        if (genre === 'entre' && (a = ami(id)) && a.ou !== 'sortie' && P.phase !== 'podium') dit(a.nom + ' arrive au salon', 'long'); if (P.phase === 'podium') podium(false);
      }
      else if (genre === 'klaxon' && a) { a.sonne = 1.4; if (entendre(a, 1) > 90) dit(a.nom + ' klaxonne', 'long'); }
      else if (genre === 'geste' && a) {
        q = d && typeof d === 'object' ? d : null;
        /* le même mot, du même ami : pas deux fois en neuf secondes. Un enfant qui tapote ne couvre ni l’écran ni les oreilles des autres */
        if (typeof d === 'string' && SIGNES.hasOwnProperty(d)) { t = heure(); if (t - (a.mots[d] || -99) < 9) return; a.mots[d] = t; a.sonne = 2.5; if (d === 'ici') a.appel = 20; dit(a.nom + '\u00a0: ' + SIGNES[d].charAt(0).toLowerCase() + SIGNES[d].slice(1), 'or'); o.joue('etape', { volume: 0.6 }); if (d === 'atoi' && E.tour && E.tour.id === E.moi) o.secoue('medium'); }
        else if (q && typeof q.pen === 'number') { t = a.pen; a.pen = borne(q.pen, 0, 3600); if (X.vu === a && a.pen > t) { o.joue('declic', { hauteur: 0.6, volume: 0.6 }); P.H.clin(); } }
        else if (q && q.rejoint === E.moi) dit(a.nom + ' vous rejoint', 'long');
        else if (q && q.encore) { partants[id] = 1; podium(false); }
      }
      else if (genre === 'porte') porteDe(id, d);
      else if (genre === 'arrivee' && a) {
        a.pen = nb(d && d.penalites, a.pen); t = jeu === 'zone' ? (a.pen ? compteFautes(a.pen) + ', en ' : 'sans faute, en ') + duree(brut({ temps: d.temps, penalites: a.pen }), true) : duree(d.temps, true);
        if (X.vu === a) tSpectacle = 0;                                                                    /* deux secondes encore : à l’image, il n’a pas tout à fait passé la ligne */
        if (P.phase === 'route' && jeu === 'course') dit(a.nom + ' à l’arrivée\u00a0: ' + t, 'long'); else if (P.phase === 'spectacle') { dit(a.nom + '\u00a0: ' + t, 'or'); o.joue('reussite', { volume: 0.6 }); }
      }
      else if (genre === 'classement' || genre === 'reglages') { if (P.phase === 'podium') podium(false); }
      else if (genre === 'etat') {                                                                         /* le réseau : à qui la faute, et avec son prénom */
        t = cause; cause = E.panne ? E.panne() : ''; q = GG.sim.quadEnsemble.mots(cause, guide); phrase = d ? q[0] || String(d) : '';
        /* la bonne nouvelle attend une seconde : un téléphone qui se réveille retombe souvent une fois encore, et l’on lirait trois phrases pour une. Coupure passée pendant le chargement, sans que rien ne s’affiche (tCoupure nul) : on n’en dit rien */
        if (d) { if (!bonne || cause === 'moi' || cause === 'doute' || bonne.indexOf(guide)) dit(q[1] || String(d), 'long'); bonne = ''; } else if (t && t !== 'doute' && tCoupure > 0) { bonne = t === 'moi' ? 'Le réseau est revenu' : guide + ' est de retour'; tBonne = 1; }
        if (P.phase === 'podium') podium(false);
      }
      else if (genre === 'cable' && a) {
        if (d.a === E.moi) { t = a.tLache; a.tLache = 0; X.tire = a; X.ancre = a.peine > 0.3 && !plante(); if (t > 0) return; dit(X.ancre ? a.nom + ' s’accroche à vous\u00a0: ' + (P.regl.niveau === 'realiste' ? 'freinez' : 'vos freins tiennent') : a.nom + ' vous tire avec son treuil\u00a0: un filet de gaz', 'long'); o.bruit('levier', { volume: 1 }); o.secoue('medium'); }
        else if (X.tire === a) { X.tire = null; a.tLache = 3; }                                            /* un trou du réseau le suspend aussi : trois secondes pour voir si le même câble se retend. On n’en dit rien alors */
      }
      else if (genre === 'lache' && a) { X.tirant = ''; dit(a.nom + ' a lâché le câble', 'long'); o.bruit('crabot', { volume: 0.7 }); }
    }
    X.klaxonner = function () { var k; if (tKlaxon > 0 || !visible) return; tKlaxon = 0.45; E.dire('klaxon'); k = joueur(E.moi); o.bruit('klaxon', { volume: 0.9, hauteur: 0.92 + 0.045 * nb(k && k.casque, 0) }); o.secoue('light'); };
    /* un mot, puis la bulle se repose huit secondes, grisée : le temps que l’on vous lise */
    X.signer = function (mot) {
      if (!SIGNES[mot] || !visible || tMuet > 0) return; ouvrirMots(false); if (!presents().length) { dit('Personne pour vous lire', 'refus'); return; }
      tMuet = 8; B.signe.classList.add('gris'); E.dire('geste', mot); dit('Envoyé\u00a0: ' + SIGNES[mot].charAt(0).toLowerCase() + SIGNES[mot].slice(1), 'geste'); o.secoue('light');
    };

    /* ---------- un ami planté tout près : on propose le treuil, une fois ---------- */
    X.enPeine = function () { var i, a; for (i = 0; i < 5; i++) { a = amis[i]; if (a.qui && a.peine > 2 && a.d < 14.5) return a; } return null; };
    function aider(dt) {
      var a = P.phase === 'route' && !P.fige && !moi().v.treuil && abs(moi().v.vitesse) < 2.5 ? X.enPeine() : null; if (a && a.d < 3.5) a = null;      /* tout contre moi, les gaz ouverts : il me pousse */
      aide = a ? aide + dt : 0; if (aide > 0.8 && a.tAide <= 0 && moi().F.treuil) { a.tAide = 45; dit(a.nom + ' n’avance plus\u00a0: «\u00a0Treuil\u00a0» pour l’aider', 'aide'); }
    }
    X.lacher = function (v) { X.tirant = ''; E.decrocher(v); if (X.tire) { X.tire = null; dit('Câble décroché', 'geste'); } };
    X.accrocher = function (v, A) {
      var a = null, i, ok; for (i = 0; i < 5; i++) if (A.vehicule && amis[i].v === A.vehicule) a = amis[i];
      ok = a ? E.accrocher(v, a.qui) : QP.accrocher(v, A.vehicule ? { vehicule: A.vehicule } : { x: A.x, y: A.y, z: A.z }); X.tirant = ok && a ? a.qui : ''; if (ok && a) { a.tAide = 45; X.ancre = !plante(); } return ok;
    };
    /* un câble tire les deux bouts : celui qui n’est pas planté tient ses freins, comme en vrai ; sinon c’est lui qui glisserait vers l’autre. Un doigt sur les gaz les rend ; en « Réaliste », à chacun son pied */
    function plante() { var v = moi().v; return P.secours || v.conseil === 'treuil' || v.conseil === 'pousser' || v.retourne > 0; }
    /* et l’on freine quand un ami nous rentre dedans à l’arrêt : l’aide ne tient qu’une machine déjà presque immobile, celle-là partait rouler seule sur dix à quarante mètres. De l’arrêt à un mètre par seconde, à plus de
       0,6 g et sans gaz, c’est un choc : la plus raide des pentes n’en fait pas autant, une poussée au pas non plus. Quatre dixièmes pour réagir, comme un vrai pilote (freiner sous le choc même retourne la machine et
       l’enferre dans l’autre), puis jusqu’à l’arrêt, ou au premier appui */
    var tPose = 9, tChoc = -1;
    X.tient = function (j, dt) {
      var v = moi().v, u = sqrt(v.v.x * v.v.x + v.v.z * v.v.z), libre = j.gaz < 0.06;
      if (!libre || j.freins > 0.06) { tChoc = -1; tPose = 9; } else if (u < 0.25) { tChoc = -1; tPose = 0; } else if (tChoc >= 0) tChoc += dt; else { tPose += dt; if (tPose < 0.5 && u > max(1, 6 * tPose)) tChoc = 0; }
      if (!libre || P.regl.niveau === 'realiste') return ''; if (X.attele()) return X.ancre ? 'cable' : ''; return tChoc > 0.4 ? 'choc' : '';
    };
    X.tireur = function () { return X.tire && X.tire.v.treuil ? X.tire : null; };                         /* celui qui me tire : c’est son câble que l’on dessine d’abord */
    X.attele = function () { var a = X.tireur() || (X.tirant && moi().v.treuil ? ami(X.tirant) : null); return a && a.v.present > 0.5 ? a : null; };

    /* ---------- rejoindre ---------- */
    X.rejoindre = function (id) {
      var a = ami(id), q = null; if (!a || a.v.present < 0.3 || jeu !== 'balade') { dit((a ? a.nom : 'Cet ami') + ' n’est plus en piste', 'refus'); return; }
      E.dire('geste', { rejoint: id });
      function la() { var j = joueur(E.moi), k = j ? j.casque : 0, p = a.qui ? presDe(S, a.v, amis, a.j && a.j.casque < k ? k - 1 : k) : null; if (p) { q = p; o.poser(p); } }
      o.sauter(la, function () { P.neutre = P.arret = true; if (a.qui !== id) return; if (q) dit('Vous voilà près ' + deNom(a.nom), 'or'); else dit('Pas de place près ' + deNom(a.nom), 'refus'); }, function () { var v = moi().v; if (a.qui && (v.x - a.v.x) * (v.x - a.v.x) + (v.z - a.v.z) * (v.z - a.v.z) > 24 * 24) la(); });      /* il a roulé pendant le fondu : on se repose près de lui, là où il est */
    };
    /* « Dernière porte », en course : chacun à sa place, comme sur la grille (la teinte de son casque) : deux qui s’y remettent au même instant ne se retrouvent pas l’un dans l’autre. null : là où la mission l’a posé */
    X.decale = function (q) {
      var L = P.M && P.M.ligne, j = joueur(E.moi), n, k, u, a, x, z, i, w; if (jeu !== 'course' || !L || X.seul || typeof q.s !== 'number') return null;
      for (n = 0; n < 6; n++) {
        k = ((j ? j.casque : 0) + n) % 6; u = L.en(max(0, q.s - 3.8 * (k >> 1)), {}); a = min(1.2, max(0.98, u.w - 0.95)) * (k % 2 ? 1 : -1); x = u.x + cos(u.cap * RAD) * a; z = u.z + sin(u.cap * RAD) * a;
        for (i = 0, w = GG.sim.quadMissions.libre(S, x, z, 1.15) && S.profondeur(x, z) < 0.5; w && i < 5; i++) if (amis[i].qui && amis[i].v.present > 0.3 && (amis[i].v.x - x) * (amis[i].v.x - x) + (amis[i].v.z - z) * (amis[i].v.z - z) < 11) w = false;
        if (w) return { x: x, z: z, cap: u.cap, vitesse: 0 };
      }
      return null;
    };
    /* un ami qui passe tout contre la caméra remplirait l’écran : il s’efface le temps de passer (1 : on le voit tout entier). Jamais celui que l’on regarde, ni par les yeux du pilote : là, on est vraiment à côté de lui */
    X.voile = function (a, dt) {
      var c = P.K.cam.position, v = a.v, m = X.vu && P.phase === 'spectacle' ? X.vu.v : P.moi.v, g = a.F && a.F.gabarit, dx = c.x - v.x, dz = c.z - v.z, s = sin(v.cap * RAD), k = cos(v.cap * RAD), q = 1, u, w, h, t;
      if (g && P.K.vue !== 'pilote' && a !== X.vu) {
        u = max(0, abs(dx * s - dz * k) - g.l / 2); w = max(0, abs(dx * k + dz * s) - g.L / 2); h = max(0, c.y - v.y - 1.55); q = lisse(0.55, 1.45, sqrt(u * u + w * w + h * h));      /* de la caméra à la boîte où tiennent sa machine et son pilote */
        u = m.x - c.x; w = m.z - c.z; h = u * u + w * w; t = h > 1 ? -(dx * u + dz * w) / h : 0;      /* il me colle : entre la caméra et moi, à demi effacé (pas plus : il garde son ombre), je vois ma machine */
        if (t > 0 && t < 0.95) q = min(q, 1 - 0.48 * lisse(1.1, 0.5, abs(dx * w - dz * u) / sqrt(h)) * lisse(0.95, 0.75, t) * lisse(0.3, 0, c.y + (m.y + 0.6 - c.y) * t - v.y - 1.55));
      }
      a.clair += (q - a.clair) * min(1, dt * 9); if (a.clair > 0.98) a.clair = 1; return a.clair;
    };
    var CARTE = [];
    /* un toucher sur la carte : l’ami le plus près du doigt, là où on le voit ; hors du cadre, c’est sa pastille au bord (bx, bz : posés par quad-carte.js) */
    X.touche = function (x, z, r) { var i, q, d, dx, dz, m = r * r, a = null; for (i = 0; i < CARTE.length; i++) { q = CARTE[i]; dx = (q.bord ? q.bx : q.x) - x; dz = (q.bord ? q.bz : q.z) - z; d = dx * dx + dz * dz; if (d < m && ami(q.qui)) { m = d; a = ami(q.qui); } } return a; };
    X.surCarte = function () { var i, n = 0, a, q; for (i = 0; i < 5; i++) { a = amis[i]; if (!a.qui || a.v.present < 0.3) continue; q = CARTE[n] = CARTE[n] || {}; n++; q.x = a.v.x; q.z = a.v.z; q.cap = a.v.cap; q.nom = a.nom; q.couleur = CASQUES[nb(a.j && a.j.casque, 0)] || CASQUES[0]; q.qui = a.qui; } CARTE.length = n; return n ? CARTE : null; };

    /* ---------------------------------------------------------------- ce que l’on voit : noms, liste, boutons */
    function rangee() { var d = cree('sans non', LISTE, '<svg viewBox="-20 -20 40 40" aria-hidden="true"><path d="M0-18 14 15 0 7-14 15Z" fill="#ffc23d" stroke="#1a1206" stroke-width="3" stroke-linejoin="round"/></svg><u></u><i></i><b></b><span></span>'), q = { el: d, f: d.firstChild, u: d.childNodes[1], i: d.childNodes[2], b: d.childNodes[3], s: d.childNodes[4], a: null, c: { n: '', s: '', u: '', c: -1, cl: 'sans non', r: 999 } }; rangs.push(q); return q; }
    X.poser = function () {
      var t, H = P.H;
      NOMS = cree('qj-noms cache', e.el, null); BOITE = cree('qj-amis cache', e.el, null); retire.push(function () { [NOMS, BOITE].forEach(function (d) { if (d.parentNode) d.parentNode.removeChild(d); }); });
      for (i = 0; i < 5; i++) { t = amis[i]; t.el = cree('qj-nom', NOMS, '<i></i><b></b><span></span>'); t.t = t.el.childNodes[1]; t.s = t.el.childNodes[2]; }
      LISTE = cree('qj-liste', BOITE, null); for (i = 0; i < 7; i++) rangee();
      FEU = cree('qj-feu' + (jeu === 'zone' ? ' bas' : ''), BOITE, '<div><b></b><b></b><b></b></div><p role="status"></p>');
      MOTS = cree('qj-mots', BOITE, MOTS_DE[jeu].map(function (m) { return '<button type="button" data-m="' + m + '">' + SIGNES[m] + '</button>'; }).join(''));
      [['klaxon', PICTO_KLAXON, 'Klaxon'], ['signe', PICTO_SIGNE, 'Un mot aux autres'], ['pause', PICTO_PAUSE, 'Pause'], ['autre', PICTO_AUTRE, 'Regarder un autre pilote']].forEach(function (b) { var d = B[b[0]] = cree('qj-signe non', BOITE, b[1], 'button'); d.type = 'button'; d.setAttribute('data-s', b[0]); d.setAttribute('aria-label', b[2]); });
      function taille() { t = borne(e.h / 400, 0.88, 1.25).toFixed(3); BOITE.style.setProperty('--u', t); } retire.push(e.surTaille(taille)); taille();
      doigts(); function clavier(ev) { var q = ev.target; if (ev.repeat || e.enPause || P.halte || q && /^(INPUT|TEXTAREA|SELECT)$/.test(q.tagName)) return; k = MOTS_DE[jeu][+ev.key - 1]; if (k) X.signer(k); }
      root.addEventListener('keydown', clavier); retire.push(function () { root.removeEventListener('keydown', clavier); });
      void H;
    };
    function boutons() {
      var s = P.phase === 'spectacle' || P.phase === 'attente'; if (!BOITE) return;
      B.klaxon.classList.toggle('non', P.phase === 'podium'); B.signe.classList.toggle('non', P.phase === 'podium' || X.seul); B.pause.classList.toggle('non', !s); B.autre.classList.toggle('non', !(P.phase === 'spectacle' && jeu === 'course'));
    }
    X.visible = function (oui) { visible = !!oui; if (!BOITE) return; BOITE.classList.toggle('cache', !oui); NOMS.classList.toggle('cache', !oui); if (!oui) ouvrirMots(false); boutons(); };
    function ouvrirMots(oui) { tOuvert = oui ? 5 : 0; MOTS.classList.toggle('on', !!oui); if (!oui) sur(null); }
    function sur(b) { var l = MOTS.children, i; for (i = 0; i < l.length; i++) l[i].classList.toggle('sur', l[i] === b); }
    /* un toucher : le klaxon part tout de suite. Un mot : le doigt posé sur la bulle, glissé jusqu’au mot, levé ; ou un toucher sur la bulle, un autre sur le mot */
    function doigts() {
      var id = null, but = null, bouge = false;
      function sous(ev) { var b = MOTS.children, p = e.point(ev), i, x, y, t; for (i = 0; i < b.length; i++) { x = 0; y = 0; t = b[i]; while (t && t !== e.el) { x += t.offsetLeft; y += t.offsetTop; t = t.offsetParent; } if (p.x > x - 4 && p.x < x + b[i].offsetWidth + 4 && p.y > y - 26 && p.y < y + b[i].offsetHeight + 26) return b[i]; } return null; }
      function baisse(ev) {
        var b = ev.target && ev.target.closest ? ev.target.closest('button') : null, s; if (!b || !visible) return; ev.preventDefault(); ev.stopPropagation(); s = b.getAttribute('data-s'); if (s) { b.classList.add('appui'); setTimeout(function () { b.classList.remove('appui'); }, 160); }
        if (s === 'klaxon') X.klaxonner(); else if (s === 'pause') e.pause(true, 'bouton'); else if (s === 'autre') autre();
        else if (s === 'signe') { if (tMuet > 0) return; if (tOuvert > 0) { ouvrirMots(false); return; } ouvrirMots(true); id = ev.pointerId; bouge = false; try { b.setPointerCapture(id); } catch (x) { /* sans capture */ } }
        else if (b.getAttribute('data-m')) X.signer(b.getAttribute('data-m'));
      }
      function glisse_(ev) { if (ev.pointerId !== id) return; ev.stopPropagation(); but = sous(ev); if (but) bouge = true; tOuvert = 5; sur(but); }
      function leve(ev) { if (ev.pointerId !== id) return; id = null; if (ev.type === 'pointerup' && but) X.signer(but.getAttribute('data-m')); else if (bouge) ouvrirMots(false); but = null; }
      BOITE.addEventListener('pointerdown', baisse); BOITE.addEventListener('pointermove', glisse_); BOITE.addEventListener('pointerup', leve); BOITE.addEventListener('pointercancel', leve);
      BOITE.addEventListener('click', function (ev) { var b = ev.target && ev.target.closest ? ev.target.closest('button') : null, s; ev.stopPropagation(); if (!b || ev.detail !== 0) return; s = b.getAttribute('data-s'); if (s === 'klaxon') X.klaxonner(); else if (s === 'signe') ouvrirMots(tOuvert <= 0 && tMuet <= 0); else if (s === 'pause') e.pause(true, 'bouton'); else if (s === 'autre') autre(); else X.signer(b.getAttribute('data-m')); });      /* au clavier, au lecteur d’écran */
    }

    X.dessiner = function (dt) {
      var K = P.K, cam = K.cam, L = e.l, H = e.h, i, a, w, d, x, y, o_, dx, dz, n = 0, c, j, q, sx, sy, sr, vu = !!X.vu && P.phase === 'spectacle';
      if (!visible) return;
      for (i = 0; i < 5; i++) {
        a = amis[i]; w = a.v; a.ecran = false; o_ = 0;
        if (a.qui && w.present > 0.02) {
          dx = w.x - cam.position.x; dz = w.z - cam.position.z; d = sqrt(dx * dx + dz * dz + (w.y - cam.position.y) * (w.y - cam.position.y));
          V3.set(w.x, w.y + 0.7, w.z).project(cam); a.ecran = V3.z < 1 && abs(V3.x) < 0.98 && V3.y > -1 && V3.y < 1.02;
          if (a.ecran) {                                                                                 /* posé au-dessus de son casque, ou de son arceau : jamais sur la machine */
            V3.set(w.x, w.y + max(a.F.gabarit.h, a.F.assise ? a.F.assise.y + 1.02 : 0) + 0.34, w.z).project(cam); x = (V3.x * 0.5 + 0.5) * L; y = (0.5 - V3.y * 0.5) * H - 3;
            o_ = X.vu === a ? 0 : lisse(8.5, 13, d) * (chrono ? 1 - lisse(90, 130, d) : 1) * w.present * (0.3 + 0.7 * nb(a.j && a.j.nouvelles, 1));      /* en course, plus de nom au loin : la liste dit déjà qui est devant */
            if (a.sonne > 0) o_ = max(o_, 0.95 * w.present); a.x = borne(x, a.w / 2 + 6, L - a.w / 2 - 6); a.y = y; a.gros = 1.2 / (d * Math.tan(cam.fov * RAD / 2)) * H / 2;
          }
        }
        a.op = o_; a.dc = d; a.place = a.ecran; if (o_ > 0.02) { for (j = n; j > 0 && ordre[j - 1].dc > d; j--) ordre[j] = ordre[j - 1]; ordre[j] = a; n++; } else { a.lu = 0; nommer(a, 0); }      /* du plus près au plus loin */
      }
      /* la machine que l’on suit, la mienne ou celle que je regarde : aucun nom ne passe dessus. Sa place à l’écran, en rond (sx, sy, sr). Au-dessus de ma tête, on sait que ce n’est pas le mien ; au-dessus de celui que je regarde, on le lirait comme le sien : il s’efface */
      w = vu ? X.vu.v : moi().v; dx = w.x - cam.position.x; dz = w.z - cam.position.z; d = sqrt(dx * dx + dz * dz); V3.set(w.x, w.y + 0.75, w.z).project(cam);
      sx = (V3.x * 0.5 + 0.5) * L; sy = (0.5 - V3.y * 0.5) * H; sr = d > 2.2 && V3.z < 1 ? 1.25 / (d * Math.tan(cam.fov * RAD / 2)) * H / 2 : 0;
      /* serrés, le plus lointain monte, de deux noms au plus, sans couvrir ni un nom ni une machine plus proches ; jamais sous un bouton, un message, la liste. Qui n’a pas la place s’efface, et passe dans la liste */
      for (i = 0; i < n; i++) {
        a = ordre[i]; y = a.y; d = vu && a !== X.vu; c = !!sr && abs(a.x - sx) < 0.8 * sr + a.w / 2 && y > sy - sr - (d ? 34 : 0) && y < sy + sr + 20; if (c && !d) y = sy - sr;
        for (j = 0; j < i; j++) { q = ordre[j]; if (q.place && abs(q.x - a.x) < (q.w + a.w) / 2 + 4 && y > q.oy - 23 && y < q.oy + 23 || abs(q.x - a.x) < q.gros + a.w / 2 && y > q.y && y < q.y + 1.9 * q.gros + 23) { y = q.place ? q.oy - 23 : q.y; j = -1; } }
        a.oy = y; a.place = !(c && d) && a.y - y < 48 && !pris(a.x, y, a.w);
        c = dt > 0 ? min(1, dt * 8) : 1; a.haut = a.lu > 0.05 ? a.haut + (y - a.y - a.haut) * c : y - a.y; a.lu += ((a.place ? 1 : 0) - a.lu) * c; nommer(a, a.lu < 0.04 ? 0 : a.op * a.lu);
      }
      for (i = 0; i < rangs.length; i++) if ((q = rangs[i].a) && rangs[i].fl) { dx = q.v.x - cam.position.x; dz = q.v.z - cam.position.z; c = rond(angle(atan2(dx, -dz) - K.azimut) * DEG / 2) * 2; if (rangs[i].c.r !== c) { rangs[i].c.r = c; rangs[i].f.style.transform = 'rotate(' + c + 'deg)'; } }
      tListe -= dt; if (tListe > 0 && dt > 0) return; tListe = 0.1; textes();
    };
    /* les endroits déjà occupés de l’image : le message du moment, « Vue », « Pause », les signes et leurs mots, les pédales et leurs boutons, le cartouche, la liste */
    function pris(x, y, w) {
      var M = e.marges, u = borne(e.h / 400, 0.88, 1.25), g = x - w / 2 - 3, d = x + w / 2 + 3, h = y - 23, B_ = P.H, r, s;
      if (h < M.h + 3) return true;
      if (B_ && B_.dit() && h < M.h + 14 * u + 38 && d > B_.mx && g < B_.mx + B_.mw) return true;
      r = !!P.R.gaucher; s = B_ && B_.sous; if (d > e.l - M.d - (r && s ? B_.large + 17 * u : 14 + 113 * u) && h < (r && s || M.h + 125 * u)) return true; if (tOuvert > 0 && d > e.l - M.d - 350 - 122 * u && h < M.h + 125 * u && y > M.h + 70 * u) return true;
      if (y > e.h - M.b - 226 * u && (r ? g < M.g + 218 * u : d > e.l - M.d - 218 * u)) return true;
      if (r) s = 0; return g < M.g + 274 && h < M.h + 66 * u || s && g < M.g + B_.large + 15 && h < s || g < M.g + 190 && h < (s || M.h + 94 * u) + 24 * nLignes && y > M.h + (s ? 66 : 92) * u;
    }
    function nommer(a, op) {
      var c = a.c, x, y; op = rond(op * 20) / 20; if (c.o !== op) { c.o = op; a.el.style.opacity = op; } if (!op) return;
      x = rond(a.x * 2) / 2; y = rond((a.y + a.haut) * 2) / 2; if (c.x !== x || c.y !== y) { c.x = x; c.y = y; a.el.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%,-100%)'; }
    }
    /* la place de la liste, d’où elle commence jusqu’au premier bouton de son côté (« Centrer » en inclinant, le rond de direction au doigt, les pédales d’un gaucher) ; ils changent avec les réglages : remesurée chaque seconde.
       En places posées (offset), jamais en places vues : le cadre peut être tourné d’un quart de tour */
    function mesurer() {
      var c = P.C.cmd, M = e.marges, y = LISTE.offsetTop, b = e.h - M.b - 4, i; ronds = ronds || c.el.querySelectorAll('.sim-rond, .sim-pedale');
      if (!c.el.classList.contains('cache')) {
        if (!P.R.gaucher && !c.penche()) b -= 136 * borne(e.h / 400, 0.88, 1.25);
        for (i = 0; i < ronds.length; i++) if (ronds[i].offsetWidth && ronds[i].offsetLeft < M.g + 190 && ronds[i].offsetTop > y) b = min(b, ronds[i].offsetTop);
      } place = b - y - 2;
    }
    function aDire(a) { return a.qui && a.v.present > 0.3 && (a.liste || a.appel > 0); }
    function muet(q) { return q.id === E.moi && jeu !== 'zone' && !X.go || X.seul && q.etat !== 'arrive'; }      /* la sortie refermée, on ne sait plus rien des autres : seuls restent les temps déjà faits */
    function textes() {
      var i, a, c, t, n = 0, l, q, j, z = jeu === 'zone', s = P.phase !== 'route', k, saut;
      if (--tPlace < 0) { tPlace = 10; mesurer(); } k = borne(floor(place / 19), 2, 7);                          /* serrées, combien de lignes tiennent ; s’il en faut plus, moi et mes voisins */
      for (i = 0; i < 5; i++) {
        a = amis[i]; if (!a.qui) continue; c = a.c; t = a.v.present > 0.3 && a.d > 60 && !z ? metres(a.d) : '';
        if (c.n !== a.nom || c.s !== t) { c.n = a.nom; c.s = t; a.t.textContent = a.nom; a.s.textContent = t; a.w = a.el.offsetWidth || 70; }
        if (a.j && c.k !== a.j.casque) { c.k = a.j.casque; a.el.style.setProperty('--c', CASQUES[c.k] || CASQUES[0]); } if (c.z !== a.sonne > 0) { c.z = a.sonne > 0; a.el.classList.toggle('sonne', c.z); }
        a.hors = borne(a.hors + (a.ecran && a.place ? -0.1 : 0.1), 0, 0.6); a.liste = a.hors > 0.35 || a.liste && a.hors > 0.05;      /* une demi-seconde pour y entrer, autant pour en sortir : rien ne clignote */
      }
      if (phrase) rang(n++, null, '', '', phrase, cause === 'moi' ? 'ligne' : 'la', false);              /* rouge : c’est mon réseau ; orange : on attend quelqu’un */
      if (!chrono) {
        for (i = c = 0; i < 5; i++) if (aDire(amis[i])) c++;
        for (i = 0; i < 5; i++) { a = amis[i]; if (!aDire(a)) continue; if (n < k && (c <= k - n || a.appel > 0)) rang(n++, a, '', a.nom, metres(a.d), a.appel > 0 ? 'la' : a.j && a.j.nouvelles < 0.3 ? 'pale' : '', true); c--; }      /* celui qui appelle d’abord */
      } else for (l = tableau(), i = c = j = 0; i < l.length; i++) if (!muet(l[i])) { if (l[i].id === E.moi) c = j; j++; }
      if (chrono) for (saut = borne(c - floor((k - n) / 2), 0, max(0, j - k + n)), i = 0; i < l.length; i++) {      /* le classement, à jour, moi compris : « je suis combien ? » */
        q = l[i]; if (muet(q)) continue; j = q.id === E.moi; a = j ? null : ami(q.id);
        t = q.etat === 'abandon' ? (j ? 'avez abandonné' : 'a abandonné') : q.etat === 'arrive' ? (z ? compteFautes(q.penalites) + ' · ' : '') + duree(brut(q), true) : z ? (E.tour && E.tour.id === q.id ? compteFautes(j ? pen : a ? a.pen : 0) : E.tour && E.tour.puis === q.id ? (j ? 'passez ensuite' : 'passe ensuite') : j ? 'attendez' : 'attend') :
          j ? (s ? porte(q) : '') : a && coupe(a, 3) ? 'sans réseau' : s || !a || a.perdu > 3 ? porte(q) : ecart(a) ? secondes(a.ecart) + (a.ecart < 0 ? ' devant' : ' derrière') : '';
        if (a && !s && !z && q.etat === 'roule' && a.perdu < 3 && ecart(a)) double(a);
        if (saut-- <= 0 && n < k) rang(n++, a, z || !X.go || X.seul ? '' : String(i + 1), j ? 'Vous' : q.nom, t, E.tour && E.tour.id === q.id || X.vu && X.vu === a ? 'la' : '', false, j ? E.moi : q.id);
      }
      i = n * 24 > place; if (i !== dense) LISTE.classList.toggle('dense', dense = i);
      for (nLignes = n; n < 7; n++) rang(n, null, '', '', '', 'non', false);
    }
    function rang(n, a, u, nom, t, cl, fl, id) {
      var r = rangs[n], c = r.c, j; cl = (fl ? '' : 'sans ') + cl; r.a = a; r.fl = fl;
      if (c.cl !== cl) { c.cl = cl; r.el.className = cl; } if (c.u !== u) { c.u = u; r.u.textContent = u; } if (c.n !== nom) { c.n = nom; r.b.textContent = nom; r.i.style.display = nom ? '' : 'none'; } if (c.s !== t) { c.s = t; r.s.textContent = t; }
      j = a ? a.j : id ? joueur(id) : null; j = j ? j.casque : -1; if (c.c !== j) { c.c = j; r.el.style.setProperty('--c', CASQUES[j] || '#8a97a3'); }
    }
    /* la porte que l’on vise, partout la même : dans la liste, dans le cartouche, dans la pause */
    function porte(q) { return 'porte ' + min(q.portes + 1, P.M.passages.length); }
    /* le cartouche de celui qui arrive, ou qui regarde */
    X.cartouche = function (H_) {
      var a = X.vu, l = a && ligne(a.qui), n = P.M.passages.length, i, k; H_.cible = false; H_.compte = ''; H_.chrono = -1;
      if (P.phase === 'attente') { i = maPlace(); H_.titre = 'Arrivée'; H_.etape = (jeu === 'zone' ? compteFautes(P.res.penalites) + ' · ' : '') + (i > 1 ? i + 'e' : '1re') + ' place sur ' + max(i, tableau().length); H_.chrono = P.res.reussi ? brut(P.res) : -1; return; }
      H_.titre = a ? a.nom : E.tour ? nomDe(E.tour.id) : 'On attend';
      if (jeu === 'zone') {
        for (i = 0, k = 1; i < E.classement.length; i++) if (E.classement[i].etat !== 'roule') k++;
        H_.compte = E.tour ? 'passage ' + min(k, E.tour.sur) + ' sur ' + E.tour.sur : '';
        H_.etape = !l ? 'Trial, chacun son tour' : coupe(a, 1) ? 'Son téléphone est coupé\u00a0: on l’attend' : 'P' + porte(l).slice(1) + ' sur ' + n + ' · ' + compteFautes(a.pen);
      } else { H_.etape = l ? 'P' + porte(l).slice(1) + ' sur ' + n : ''; if (E.depart !== null) H_.chrono = max(0, (E.heure() - E.depart) / 1000); }
    };

    /* ---------- la pause : les autres roulent toujours. Qui est là, à combien, et « Rejoindre » ---------- */
    X.titre = function () { var r = chrono && P.phase === 'route'; return r && !X.retenu() ? 'Votre chrono tourne' : r && !X.go ? 'Avant le départ' : presents().length ? 'Les autres roulent' : 'Pause'; };
    X.gens = function () {
      return '<div class="qj-gens">' + (amis.map(function (a) {
        if (!a.qui || !a.j) return ''; var ici = a.ou === 'sortie' && a.v.present > 0.3, l = ligne(a.qui);
        return '<div><i style="--c:' + (CASQUES[a.j.casque] || CASQUES[0]) + '"></i><span><b>' + esc(a.nom) + '</b><small>' + (coupe(a, 3) ? 'sans réseau' : a.ou !== 'sortie' ? 'au salon' : !chrono ? (ici ? 'à ' + metres(a.d) : cause ? 'en balade' : 'arrive…') : l && l.etat === 'arrive' ? (jeu === 'zone' ? compteFautes(l.penalites) + ', en ' : 'à l’arrivée, ') + duree(brut(l), true) : l && l.etat === 'abandon' ? 'a abandonné' :
          jeu === 'zone' && !(E.tour && E.tour.id === a.qui) ? (E.tour && E.tour.puis === a.qui ? 'passe ensuite' : 'attend son tour') : l && l.portes ? porte(l) : 'en piste') + '</small></span>' + (!chrono && ici && a.d > 25 ? bouton('rejoindre:' + a.qui, 'Rejoindre') : '') + '</div>';
      }).join('') || (X.seul ? '<p><b>' + esc(motFin()) + '.</b> La piste est à vous.</p>' : '<p>Personne d’autre pour l’instant. Le code du salon\u00a0: <b>' + esc(E.code || '') + '</b></p>')) + '</div>';
    };
    X.fini = function () { var l = ligne(E.moi); return !!l && l.etat === 'arrive'; };
    /* ce que le salon attend au retour : reussi et temps, même si l’hôte est parti */
    X.resultat = function (r) { var l = ligne(E.moi); if (!chrono) return r; if (P.res) { r.reussi = P.res.reussi; r.temps = P.res.temps; r.penalites = P.res.penalites; } else if (l && l.etat === 'arrive') { r.reussi = true; r.temps = l.temps; r.penalites = l.penalites; } return r; };

    X.etat = function () {
      return { jeu: jeu, go: X.go, seul: X.seul, retenu: X.retenu(), vu: X.vu ? X.vu.nom : '', feu: nFeu, attente: FEU ? FEU.lastChild.textContent : '', tour: E.tour ? E.tour.id : '', tire: X.tire ? X.tire.nom : '', tirant: X.tirant, halte: P.halte, place: P.res ? maPlace() : 0, phrase: phrase, immobile: tFige, chrono: monTour, liste: LISTE ? rangs.filter(function (r) { return !/non/.test(r.c.cl); }).map(function (r) { return (r.c.u + ' ' + r.c.n + ' ' + r.c.s).trim(); }) : [],
        amis: amis.filter(function (a) { return a.qui; }).map(function (a) { return { id: a.qui, nom: a.nom, ou: a.ou, type: a.id, modele: a.cle, pret: a.pret, visible: !!a.m && a.m.groupe.visible, present: a.v.present, distance: a.d, x: a.v.x, z: a.v.z, nom_vu: a.c.o, portes: a.portes, ecart: a.ecart, pen: a.pen, peine: a.peine, perdu: a.perdu }; }) };
    };

    retire.push(E.sur(nouvelle)); E.terrain(S); retire.push(function () { E.terrain(null); });
    X.detruire = function () { if (clos) return; clos = true; while (retire.length) { try { retire.pop()(); } catch (x) { console.error(x); } } amis.forEach(function (a) { if (a.m) { a.m.detruire(); a.m = null; } a.j = null; a.el = a.t = a.s = null; }); if (reserve) { reserve.detruire(); reserve = null; } NOMS = BOITE = LISTE = FEU = MOTS = null; rangs.length = ordre.length = 0; };
    return X;
  }
})(typeof window !== 'undefined' ? window : globalThis);
