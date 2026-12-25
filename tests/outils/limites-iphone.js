/*
 * Les limites d’un iPhone, vérifiées par la vraie carte graphique. Un nuanceur de sommets ou de fragments y lit seize images au plus ; au-delà il ne se relie pas, et ce qu’il peint reste noir. Le navigateur
 * d’essai en permet trente-deux : tout y marche, et l’on n’en saurait rien. On relie donc chaque nuanceur du jeu une seconde fois, avec assez d’images de plus pour qu’il n’en reste que seize : celui
 * qui en lit dix-sept échoue ici comme là-bas. Seul ce qui est vraiment lu compte (les #ifdef et les fonctions mortes sont écartés par le compilateur, pas par nous). De même pour les 1 024 vecteurs d’uniformes.
 *
 * Dans la page : __limites(renderer) → { nuanceurs, images: [noms refusés], uniformes: [noms refusés] }
 */
module.exports = function () {
  const IMAGES = 16, VECTEURS = 1024;
  window.__limites = R => {
    const gl = R.getContext(), o = { nuanceurs: 0, images: [], uniformes: [] }, l = R.info.programs || [];
    const surplus = (entete, corps) => src => { const k = src.lastIndexOf('void main()'), a = src.indexOf('{', k); return src.slice(0, k) + entete + '\n' + src.slice(k, a + 1) + corps + src.slice(a + 1); };
    const images = (etage, n) => { let e = '', c = 'vec4 zz_ = vec4( 0.0 );'; for (let i = 0; i < n; i++) { e += 'uniform sampler2D zz' + i + ';'; c += 'zz_ += textureLod( zz' + i + ', vec2( 0.5 ), 0.0 );'; } return surplus(e, c + (etage ? 'if ( zz_.x > 1e9 ) discard;' : 'if ( zz_.x > 1e9 ) { gl_Position = zz_; return; }')); };
    const vecteurs = (etage, n) => surplus('uniform highp vec4 zv[ ' + n + ' ]; uniform highp int zi;', etage ? 'if ( zv[ zi ].x > 1e9 ) discard;' : 'if ( zv[ zi ].x > 1e9 ) { gl_Position = zv[ zi ]; return; }');
    const relie = (q, etage, change) => {
      const pr = gl.createProgram(), s = gl.getAttachedShaders(q.program).map(x => {
        const t = gl.getShaderParameter(x, gl.SHADER_TYPE), f = t === gl.FRAGMENT_SHADER, y = gl.createShader(t), src = gl.getShaderSource(x); gl.shaderSource(y, change && f === etage ? change(src) : src); gl.compileShader(y); gl.attachShader(pr, y); return y; });
      if (q.attributs) q.attributs.forEach((n, i) => gl.bindAttribLocation(pr, i, n));
      gl.linkProgram(pr); const bon = gl.getProgramParameter(pr, gl.LINK_STATUS), dit = bon ? '' : (gl.getProgramInfoLog(pr) || s.map(y => gl.getShaderInfoLog(y)).join(' ')).slice(0, 200); s.forEach(y => gl.deleteShader(y)); gl.deleteProgram(pr); return dit;
    };
    const place = [gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS) - IMAGES, gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS) - IMAGES], large = [gl.getParameter(gl.MAX_VERTEX_UNIFORM_VECTORS) - VECTEURS, gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) - VECTEURS];
    l.forEach(q => {
      if (!gl.isProgram(q.program) || (gl.getAttachedShaders(q.program) || []).length !== 2) return;
      o.nuanceurs++;
      [false, true].forEach(etage => {
        const nom = (q.name || q.type || '?') + (etage ? ', fragments' : ', sommets'); let d;
        if (place[+etage] > 0 && (d = relie(q, etage, images(etage, place[+etage])))) o.images.push(nom + ' : ' + d);
        if (large[+etage] > 1 && (d = relie(q, etage, vecteurs(etage, large[+etage] - 1)))) o.uniformes.push(nom + ' : ' + d);
      });
    });
    return o;
  };
};
