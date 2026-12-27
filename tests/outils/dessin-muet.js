/*
 * Compter une image sans la peindre. Sans carte graphique, une image du jeu prend une à quatre secondes, presque toutes passées à remplir des points ; or les appels, les triangles et la mémoire se
 * comptent dans le moteur, avant que la puce ne s’en mêle. Tant que window.__muet est vrai, les ordres de dessin s’arrêtent ici : les chiffres restent exacts, l’image coûte quelques millisecondes.
 *
 * À poser avant la page (addInitScript), et avant memoire-safari.js, qui doit continuer de voir passer les ordres. Pendant le chargement et pour regarder une image : __muet = false.
 */
module.exports = function () {
  const P = window.WebGL2RenderingContext && WebGL2RenderingContext.prototype; if (!P || window.__muet !== undefined) return;
  window.__muet = false;
  const taire = (o, noms) => noms.forEach(n => { const f = o[n]; if (f) o[n] = function () { if (!window.__muet) return f.apply(this, arguments); }; });
  taire(P, ['drawElements', 'drawElementsInstanced', 'drawArrays', 'drawArraysInstanced', 'drawRangeElements']);
  const ge = P.getExtension;
  P.getExtension = function (n) {
    const x = ge.apply(this, arguments);
    if (n === 'WEBGL_multi_draw' && x && !x.tait) { x.tait = true; taire(x, ['multiDrawElementsWEBGL', 'multiDrawElementsInstancedWEBGL', 'multiDrawArraysWEBGL', 'multiDrawArraysInstancedWEBGL']); }
    return x;
  };
};
