/*
 * Le vrai décor de la Côte d’Azur, sans écran, pour des parties jouées dans Node. Une partie sans image ne connaît que le relief ; or, dans le jeu, l’avion se casse
 * aussi sur un paquebot au mouillage devant Cannes, un immeuble du bord de mer, un pin de dix mètres. Une mission pouvait donc se finir ici et mener là-bas droit sur un
 * bateau. js/sim/decor.js est construit pour de bon (vrai THREE, vraies données, moteur de rendu factice), moins ce qui ne se heurte pas.
 *
 *   const decor = await require('./outils/decor-noeud.js')(donnees);        (les données lues par le test : monde.json et les paquets)
 *   const P = J.partie({ …, monde: decor.monde(monde) }); decor.saute(P); puis, à chaque pas, decor.suit(P, dt)
 *
 * Comparé à la vraie page sur 91 584 points (vallée de La Napoule, baie de Cannes, Nice, cap Ferrat) : les mêmes immeubles, tours et bateaux, sans une exception.
 * La photo aérienne manque ici, et c’est elle qui éclaircit les bois : les arbres sont aussi nombreux, dans les mêmes bois, mais pas un par un à la même place.
 * Il n’y a pas de voitures sur les routes.
 */
const path = require('path'), ROOT = path.join(__dirname, '..', '..');

/* une toile factice : le contenu des images ne compte pas ici */
function toile() {
  const rien = { addColorStop() {} };
  return new Proxy({}, { get: (o, k) => k in o ? o[k] : k === 'getImageData' ? (x, y, l, h) => ({ data: new Uint8ClampedArray(l * h * 4) }) : () => rien, set: (o, k, v) => { o[k] = v; return true; } });
}

module.exports = async function (donnees, qualite) {
  const sans = typeof document === 'undefined', dit = console.warn;
  if (sans) global.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: toile }) };
  console.warn = () => {}; global.THREE = global.THREE || require(ROOT + '/vendor/three.min.js'); console.warn = dit;      /* il annonce à chaque chargement que ce fichier sera retiré un jour */
  const THREE = global.THREE, MO = require(ROOT + '/js/sim/monde.js'), D = require(ROOT + '/js/sim/decor.js'), V3 = THREE.Vector3, V4 = THREE.Vector4, v = x => ({ value: x });
  const don = Object.assign({ image: () => Promise.reject(new Error('sans image')) }, donnees), m = Object.assign({}, MO.physique(don)), Z = don.monde.zone;
  const grain = { width: 64, data: new Uint8Array(64 * 64 * 4) };
  Object.assign(m, { pistes: don.monde.pistes, zone: Z, soleil: { x: 0.4, y: 0.7, z: 0.5 }, nuit: 0, glsl: MO.glsl, vent: (x, y, z, t, s) => { s.x = s.y = s.z = 0; return s; },
    uniformes: { mNuages: v(new V4(0.93, -0.4, 1 / 9300, 0.3)), mNuagesB: v(new V3(0.45, 1200, 0.12)), mGrain: v({ image: grain }), uSoleil: v(new V3(0.4, 0.7, 0.5)), uCimeS: v(new V3(1, 1, 1)), uLumDir: v(new V3(0.4, 0.7, 0.5)),
      uHaut: v(null), uGrille: v(new V4(1792, 1280, 32, 0)), mZone: v(new V4(Z.x0, Z.z0, Z.l, Z.h)), uPhare: v(new V4()), uPhareDir: v(new V3(0, 0, -1)) } });
  const rendu = { autoClear: true, shadowMap: { autoUpdate: true }, xr: { enabled: false }, capabilities: {}, getClearAlpha: () => 1, getClearColor: c => c, setClearColor() {}, getRenderTarget: () => null, setRenderTarget() {}, clear() {}, render() {},
    getDrawingBufferSize: w => w.set(956, 440) };
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(50, 956 / 440, 1, 330000); scene.add(new THREE.DirectionalLight(0xffffff, 2), new THREE.HemisphereLight(0xffffff, 0xffffff, 1));
  const d = await D.creer({ monde: m, donnees: don, renderer: rendu, scene, qualite: qualite || 'normale', sans: 'ombres,lumieres,circulation,nuages,pluie,effets' }), A = d.atelier;
  /* les arbres attendent la photo sous eux : on la demande toute d’avance, elle échoue, ils se passent d’elle */
  for (let x = Z.x0 + 10; x < Z.x0 + Z.l; x += don.monde.tuile) for (let z = Z.z0 + 10; z < Z.z0 + Z.h; z += don.monde.tuile) A.photo.pret(x, z);
  await Promise.all(A.photo.attente);
  if (sans) delete global.document;                       /* le jeu se croirait dans une page */

  let depuis = 0;
  /* une image : la caméra derrière l’avion, tout ce qui l’entoure est posé (A.rapide : les arbres poussent d’un coup) */
  function image(P, dt) {
    const a = P.a, c = a.cap * Math.PI / 180, x = Math.sin(c), z = -Math.cos(c);
    camera.position.set(a.x - x * 40, a.y + 9, a.z - z * 40); camera.lookAt(a.x + x * 100, a.y, a.z + z * 100); camera.updateMatrixWorld(); A.rapide = 2; d.maj(dt, camera, null);
  }
  return {
    decor: d, obstacle: d.obstacle,
    /* le monde du test, et ce qui s’y heurte */
    monde: M => Object.assign({}, M, { obstacle: d.obstacle }),
    /* une partie commence : les bateaux en route reprennent leur place du départ */
    saute(P) { A.t = 0; depuis = 0; image(P, 1 / 30); image(P, 1 / 30); },
    /* quatre images par seconde près du sol ; plus haut que 190 m, le jeu ne cherche plus d’obstacle */
    suit(P, dt) { depuis += dt; if (depuis >= (P.a.hauteur < 500 ? 0.25 : 2)) { image(P, depuis); depuis = 0; } }
  };
};
