/*
 * GGgames — jeux 3D : les messages courts (docs/JEUX-3D.md, § 8).
 *
 *   var m = GG.sim.messages.creer({ montre: fonction (texte, genre), cache: fonction () [, heure: fonction () → secondes] }) → m
 *   m.dit(texte, genre [, silence]) → vrai si le joueur va le lire (un son qui l’accompagne ne se répète donc pas non plus)
 *                          ce qui arrive : '' | 'long' | 'or' (gagné) | 'rate' (manqué) | 'mal' (mauvaise nouvelle : elle ne se laisse pas chasser tout de suite) |
 *                          'aide' (ce que fait le copilote : chacun son tour, comme une nouvelle, mais jamais deux fois de suite) ;
 *                          la réponse à ce que le joueur vient de toucher : 'refus' (non, et pourquoi) | 'geste' (c’est fait) | 'etat' (la vue, le cran choisi)
 *                          silence : secondes pendant lesquelles le même texte ne revient pas, pour un conseil que le jeu redonne tout seul
 *   m.maj()                une fois par image, tant que m.texte
 *   m.obei([quoi])         la commande refusée a fini par obéir : le refus s’efface. quoi (expression) : elle seule, celle dont parle le texte
 *   m.tait(quoi)           ce texte n’est plus vrai : il s’en va, affiché ou dans la file, et le suivant passe
 *   m.confirme()           la deuxième touche a été donnée : « touchez encore » s’en va
 *   m.neuf()               nouveau départ : on oublie tout      m.texte   ce qui est à l’écran, ou ''      m.genre
 *
 * Une ligne, une seule : un message prend la place du précédent, rien ne s’empile. Dix appuis de suite ont une réponse, pas dix : tant que l’on insiste, un refus
 * déjà lu ne revient pas (c’est au bouton de dire non à chaque fois : commandes.refuse). Chacun a le temps d’être lu : ce qui arrive trop tôt attend son tour, et
 * une réponse partie avant d’avoir été lue revient si on la redemande. Le ralenti et la pause ne mangent pas le temps de lecture.
 * Où la ligne se pose, c’est l’affaire de chaque jeu ; en haut, jamais au milieu de l’image.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var REPONSE = { refus: 1, geste: 1, etat: 1 }, SILENCE = 7, LIRE = 1.1, GRAVE = 2, ATTENTE = 5;

  /* le temps du joueur : le ralenti ne l’étire pas */
  function horloge() { return (root.performance && root.performance.now ? root.performance.now() : Date.now()) / 1000; }
  function redite(g) { return REPONSE[g] || g === 'aide'; }

  function creer(o) {
    var heure = o.heure || horloge, m = { texte: '', genre: '' }, debut = 0, fin = 0, vu = 0, suite = null, dits = {}, nonLus = {};
    function pasLu(h) { if (m.texte && REPONSE[m.genre] && h - debut < 1) nonLus[m.texte] = true; }
    function ecris(t, g, h, silence) {
      pasLu(h); nonLus[t] = false;
      if (silence || redite(g)) dits[t] = h;
      m.texte = t; m.genre = g; debut = vu = h; suite = null;
      fin = h + Math.max(1.7, Math.min(4.2, 1.15 + t.length * 0.05)) + (g === 'mal' || g === 'long' ? 0.6 : 0);
      o.montre(t, g);
    }
    function efface() { var y = m.texte; m.texte = m.genre = ''; fin = 0; suite = null; if (y) o.cache(); }
    m.dit = function (t, genre, silence) {
      var g = genre || '', h = heure(), calme = silence || (redite(g) && g !== 'etat' ? SILENCE : 0), avant;
      t = t ? String(t) : ''; if (!t) return false;
      if (m.texte === t) { if (silence || redite(g)) dits[t] = h; if (!redite(g)) fin = Math.max(fin, h + 1.4); return false; }
      if (calme) {
        avant = dits[t];
        if (avant !== undefined && h - avant < calme && !(nonLus[t] && (!m.texte || h - debut >= LIRE))) { if (redite(g)) dits[t] = h; return false; }      /* chaque appui de plus prolonge le silence */
      }
      /* la réponse à un bouton s’efface devant tout le reste ; une mauvaise nouvelle passe tout de suite, et se lit jusqu’au bout */
      if (m.texte && h - debut < (REPONSE[m.genre] ? 0 : m.genre === 'mal' ? GRAVE : g === 'mal' ? 0 : LIRE)) {
        if (REPONSE[g] || suite && (suite.t === t || suite.g === 'mal' && g !== 'mal')) return false;
        suite = { t: t, g: g, h: h, silence: silence }; return true;
      }
      ecris(t, g, h, silence); return true;
    };
    m.maj = function () {
      if (!m.texte) return;
      var h = heure(), s = suite, d = h - vu;
      vu = h; if (d > 0.5) { debut += d; fin += d; if (s) s.h += d; }      /* la pause ne mange pas le temps de lecture, ni la mauvaise nouvelle qui attend */
      if (s && h - debut >= (m.genre === 'mal' ? GRAVE : LIRE)) { if (h - s.h < ATTENTE) ecris(s.t, s.g, h, s.silence); else suite = null; }
      if (h > fin) efface();
    };
    m.obei = function (quoi) { if (m.texte && m.genre === 'refus' && (!quoi || quoi.test(m.texte))) { pasLu(heure()); efface(); } };
    m.tait = function (quoi) {
      var s = suite; if (s && quoi.test(s.t)) s = suite = null;
      if (m.texte && quoi.test(m.texte)) { efface(); if (s) ecris(s.t, s.g, heure(), s.silence); }
    };
    m.confirme = function () { m.tait(/touchez encore$/); };
    m.neuf = function () { efface(); dits = {}; nonLus = {}; };
    return m;
  }

  GG.sim.messages = { creer: creer };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.messages;
})(typeof window !== 'undefined' ? window : globalThis);
