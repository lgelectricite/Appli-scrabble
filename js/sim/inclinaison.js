/*
 * GGgames — jeux 3D : piloter en inclinant le téléphone (docs/JEUX-3D.md, § 11.8). La commande principale sur iPhone.
 *
 *   GG.sim.inclinaison.possible() → bool             le téléphone a-t-il (a priori) un capteur utilisable ?
 *   GG.sim.inclinaison.demander() → Promise<'ok'|'refuse'|'absent'>   à appeler DIRECTEMENT dans le geste, à chaque lancement
 *   var n = GG.sim.inclinaison.creer({ type:'avion'|'voiture', reglages, horloge })
 *   n.brancher(ecran) / n.debrancher()               écoute le capteur du téléphone
 *   n.lire(t, sortie) → { roulis −1..1, tangage −1..1, direction (= roulis), vivant, centre,
 *                         brut:{ roulis°, assiette°, tenue° } }        une fois par image, sans rien allouer
 *        roulis > 0 : volant tourné à droite ; tangage > 0 : nez vers le haut (« inverse » compris)
 *        brut.assiette > 0 : haut du téléphone ramené vers soi ; brut.tenue : 0 = écran dressé, 90 = à plat
 *        vivant : le capteur parle ; centre : le neutre est pris (sinon les ordres restent à zéro)
 *   n.centrer() → bool                               la tenue actuelle devient le neutre
 *   n.reprendre()                                    après une pause : le neutre est repris dès que la main est calme
 *   n.garder(ecart) (voiture)                        après une pause : le neutre d'avant, sauf si la tenue s'en écarte de plus de 35°
 *   n.regler({ sensibilite, roulisMax, tangageMax, inverse, douceur, avion, assistance|realiste, gaucher })
 *        avion + assistance choisissent la course et la courbe de PROFILS ; roulisMax et tangageMax (degrés) priment
 *   n.mesure(beta, gamma, angleImage, t) → bool      une mesure à la main (bancs d'essai, autre capteur)
 *   n.muet(delai) → bool                             branché, mais aucune mesure valable depuis « delai » secondes (1,2)
 *   GG.sim.inclinaison.essai(ecran, n) → Promise<'incliner'|'doigt'|'ferme'>    « Prenez votre avion en main »
 *        ('doigt' avec raison vide : le joueur a choisi ; raison 'refus', 'geste', 'absent' ou 'muet' : le capteur manquait)
 *        ('ferme' : l'écran 3D a été refermé entre-temps, il n'y a plus rien à lancer)
 *   GG.sim.inclinaison.repere(ecran, parent) → { el, maj(sortie), visible(bool), detruire() }     le petit point du § 11.8
 *   GG.sim.inclinaison.orienteur() → o               contre-rotation de l'image, pur calcul (voir plus bas)
 *   Si l'écran sait le faire (ecran.tenir(bool), ecran.gravite(x, y)), n.lire() lui dit à chaque image s'il doit rester fixe par rapport au
 *   téléphone (neutre pris) et où est le haut : rien d'autre à brancher.
 *
 * Les temps sont en SECONDES. Une fois n.brancher() appelé, n.lire() suit sa propre horloge : le t reçu est ignoré (celui du jeu
 * s'arrête en pause, celui du capteur non).
 *
 * LE CALCUL. Le capteur donne deux angles, beta et gamma, qui sautent de 180° quand le téléphone est dressé ou à plat. On n'en garde
 * que la direction du « haut » vue du téléphone, un vecteur qui, lui, ne saute jamais. Au moment de « Centrer », on fabrique
 * un repère lié à la main : un axe droite-gauche horizontal (même si l'on tient le téléphone un peu de travers) et un axe de
 * volant. Le roulis est l'angle autour de cet axe, l'assiette est la hauteur par rapport à lui : comme longitude et latitude, l'un ne
 * déborde jamais sur l'autre. L'axe du volant est à mi-chemin entre l'horizontale et la perpendiculaire à l'écran : dressé, on
 * tourne un volant ; à plat sur les genoux, on penche un plateau ; entre les deux, la main fait un peu des deux.
 *
 * CE QUE FAIT iOS (lu dans les sources publiques de WebKit, décembre 2026)
 *   - une mesure tous les 1/60 s, jamais plus vite, même quand l'écran est à 120 Hz : d'où la courte prédiction entre deux mesures ;
 *   - la réponse à la demande d'accès est gardée en mémoire vive seulement, pour tout le site : elle dure tant que l'application n'est
 *     pas fermée, un refus aussi (la fenêtre ne revient pas) ; il faut fermer complètement l'application pour être redemandé ;
 *   - hors d'un geste, la première demande échoue (NotAllowedError) : pas de téléchargement ni d'attente entre l'appui et demander() ;
 *   - screen.orientation.angle : 90 quand le haut du téléphone est à gauche, 270 quand il est à droite (window.orientation : 90, −90) ;
 *   - screen.orientation.lock() exige le plein écran, que l'iPhone n'offre pas aux pages : on ne peut pas bloquer la rotation.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};

  var PI = Math.PI, RAD = PI / 180, DEG = 180 / PI;
  var sin = Math.sin, cos = Math.cos, abs = Math.abs, sqrt = Math.sqrt, max = Math.max, min = Math.min, atan2 = Math.atan2;

  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function lisse(a, b, v) { var t = borne((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  function fini(v) { return typeof v === 'number' && v - v === 0; }
  function quart(a) { a = Math.round((fini(a) ? a : 0) / 90) * 90 % 360; return a < 0 ? a + 360 : a; }     /* 0, 90, 180 ou 270 */
  function maintenant() {
    var p = root.performance;
    return (p && p.now ? p.now() : Date.now()) / 1000;
  }

  /* le « haut » du monde vu du téléphone : x vers sa droite, y vers son haut, z vers l'œil */
  function hautDe(beta, gamma, s) {
    var cb = cos(beta * RAD);
    s.x = -cb * sin(gamma * RAD); s.y = sin(beta * RAD); s.z = cb * cos(gamma * RAD);
    return s;
  }

  /* ================================================================== course et courbe */

  /*
   * roulis, tangage : course en degrés (inclinaison du téléphone qui donne l'ordre maximal)
   * kr, kt          : part de cube dans la réponse, 0 = droite, 0,8 = très doux au centre et franc au bout ; négatif : plus vif au centre
   *                   (la Comète assistée, dont la loi de vol est déjà douce : sinon 3° de descente demanderaient toute la course)
   * Assisté, l'ordre demande une inclinaison de l'avion : la pente au centre est choisie pour que l'avion penche dans le même
   * sens et un peu plus que le téléphone : l'œil relie tout de suite l'un à l'autre, sans avoir à tordre les poignets.
   * Réaliste, l'ordre demande une VITESSE de roulis : plus doux au centre, la main dose. En tangage, il demande des g, et la loi de vol est
   * déjà douce au centre (loiRealiste, avion-vol.js) : la courbe n'en rajoute presque pas, sinon les cinq premiers degrés ne feraient rien ;
   * le Mistral, si vif, garde la sienne.
   * Réglages trouvés par les pilotes simulés de tests/test_inclinaison.js (retard humain, tremblement, demi-course).
   */
  var PROFILS = {
    avion: { assiste: { roulis: 32, tangage: 20, kr: 0.20, kt: 0.10 }, realiste: { roulis: 38, tangage: 22, kr: 0.30, kt: 0.20 } },
    cigale: { assiste: { roulis: 32, tangage: 20, kr: 0.20, kt: 0.10 }, realiste: { roulis: 38, tangage: 26, kr: 0.30, kt: 0.10 } },
    mistral: { assiste: { roulis: 32, tangage: 20, kr: 0.30, kt: 0.10 }, realiste: { roulis: 40, tangage: 26, kr: 0.55, kt: 0.60 } },
    pelican: { assiste: { roulis: 30, tangage: 20, kr: 0.10, kt: 0.05 }, realiste: { roulis: 38, tangage: 24, kr: 0.10, kt: 0.10 } },
    comete: { assiste: { roulis: 30, tangage: 20, kr: 0.10, kt: -0.10 }, realiste: { roulis: 38, tangage: 24, kr: 0.05, kt: 0.10 } },
    zenith: { assiste: { roulis: 30, tangage: 20, kr: 0.10, kt: -0.10 }, realiste: { roulis: 38, tangage: 24, kr: 0.05, kt: 0 } },
    voiture: { assiste: { roulis: 38, tangage: 18, kr: 0.45, kt: 0.40 }, realiste: { roulis: 45, tangage: 18, kr: 0.40, kt: 0.40 } }
  };
  var ZONE_R = 1.5, ZONE_T = 1.2;                /* zone morte, en degrés de téléphone (indépendante de la sensibilité) */

  /*
   * x : part de la course (−1..1 et au-delà) ; zone : part morte. Trois raccords doux : rien avant « zone », un départ en parabole
   * jusqu'à deux fois la zone, puis la courbe. Ni marche, ni coin : aucun endroit où l'avion « accroche ».
   */
  function reponse(x, zone, k) {
    var a = abs(x), y;
    if (!(a > zone)) return 0;
    if (zone > 0) {
      y = a < 2 * zone ? (a - zone) * (a - zone) / (2 * zone) : a - 1.5 * zone;
      a = y / (1 - 1.5 * zone);
    }
    if (a > 1) a = 1;
    y = a * (1 - k + k * a * a);
    return x < 0 ? -y : y;
  }

  /* ================================================================== le filtre
   *
   * Un filtre à vitesse variable (l'idée du « One Euro ») sur le vecteur, pas sur des angles : au repos la coupure est basse et le
   * tremblement disparaît ; dès que la main part, elle s'ouvre et le retard tombe. La vitesse mesurée sert deux fois : à ouvrir la
   * coupure, et à avancer un peu le résultat (anticipation), ce qui rend aussi l'image fluide entre deux mesures.
   */
  var REPOS = 1.8;          /* Hz, coupure main immobile */
  var OUVRE = 0.25;         /* Hz par degré/seconde */
  var VIF = 10;             /* Hz, coupure de la vitesse */
  var AVANCE = 0.003;       /* s, compense une part du trajet capteur → page */
  var PRED = 0.034;         /* s, prédiction maximale au-delà de la dernière mesure */
  var TROU = 0.30;          /* s sans mesure : le filtre repart de zéro */
  var LONG = 2.5;           /* s entre deux images : au-delà, ce n'est plus un accroc, le jeu était arrêté */
  var MORT = 0.50;          /* s sans mesure : le capteur ne répond plus, l'ordre revient au neutre */
  var ANNEAU = 24;          /* mesures gardées pour prendre le neutre */
  var ATTEND_ANGLE = 0.35;  /* s, une rotation de l'image doit durer pour être crue */
  var PLAT = 0.96;          /* à moins de 16° de l'horizontale, écran au ciel ou contre la table */
  var POSE = 1.5;           /* s sans bouger, à plat, loin du neutre : le téléphone est posé, personne ne le tient */

  function creer(o) {
    o = o || {};
    var type = o.type === 'voiture' ? 'voiture' : 'avion', horloge = o.horloge || maintenant;
    var R = { sensibilite: 1, roulisMax: null, tangageMax: null, douceur: null, inverse: false, avion: type, assistance: 'assiste', gaucher: false, axe: 0.5 };
    var courseR = 32, courseT = 18, kR = 0.42, kT = 0.4, zR = 0.05, zT = 0.07;

    /* le filtre */
    var u = { x: 0, y: 1, z: 0 }, vu = false, s = 0, per = 1 / 60, vit = 0, rejet = 0, valables = 0, tBranche = 0;
    var fx = 0, fy = 1, fz = 0, vx = 0, vy = 0, vz = 0, bx = 0, by = 1, bz = 0;
    var AX = new Float64Array(ANNEAU), AY = new Float64Array(ANNEAU), AZ = new Float64Array(ANNEAU), AT = new Float64Array(ANNEAU), iA = 0, nA = 0;
    /* le sens de l'image */
    var angle = 0, candidat = 0, tCandidat = 0;
    /* le neutre, en repère image : axe droit, axe « haut » du volant, axe du volant */
    var N = { r: new Float64Array([1, 0, 0]), b: new Float64Array([0, 1, 0]), a: new Float64Array([0, 0, 1]), lat: 0 };
    var gardeA = 0, centre = false, attente = true, tAttente = -1, tTravers = -9, tDebout = -9, m = new Float64Array(4);
    /* posé sur une table : depuis quand il n'a plus bougé, et dans quelle position */
    var tPose = -1, qx = 0, qy = 0, qz = 0, hx = 0, hy = 1, hz = 0;
    /* la sortie */
    var tLu = -1, cr = 0, ct = 0, saut = 0, dr = 0, dt0 = 0, tSaut = 0, dSaut = 0.3, poids = 1, sens = 0, br = 0, bt = 0, tenue = 0, net = 1;
    var S0 = { roulis: 0, tangage: 0, direction: 0, vivant: false, centre: false, brut: { roulis: 0, assiette: 0, tenue: 0 } };
    var branche = null, n = {};

    function applique() {
      var P = PROFILS[R.avion] || PROFILS[type], p = P[R.assistance === 'realiste' ? 'realiste' : 'assiste'], v = borne(fini(R.sensibilite) ? R.sensibilite : 1, 0.4, 2.5);
      courseR = borne((R.roulisMax || p.roulis) / v, 8, 80); courseT = borne((R.tangageMax || p.tangage) / v, 5, 60);
      kR = fini(R.douceur) ? borne(R.douceur, 0, 0.85) : p.kr; kT = fini(R.douceur) ? borne(R.douceur, 0, 0.85) : p.kt;
      zR = min(0.2, ZONE_R / courseR); zT = min(0.2, ZONE_T / courseT);
    }

    /* l'ordre va changer d'un coup (neutre, reprise, image tournée) : on garde l'ancien et on glisse vers le nouveau */
    function raccorde(duree) { saut = 1; dSaut = duree; }

    /* --- une mesure du capteur --- */
    function mesure(beta, gamma, angleImage, t) {
      if (!fini(beta) || !fini(gamma)) return false;
      if (!fini(t)) t = horloge();
      hautDe(beta, gamma, u);
      var x = u.x, y = u.y, z = u.z, dt = t - s, a, k;
      valables++;
      if (vu && dt < -0.5) vu = false;                                  /* horloge repartie en arrière */
      if (vu && dt < TROU) {
        /* plusieurs mesures livrées d'un bloc après une image longue : elles étaient en réalité espacées */
        if (dt < 0.4 * per) dt = 0.4 * per; else if (dt < 0.12) per += (dt - per) * 0.05;
        /* une mesure isolée, à des lieues de la précédente : raté du capteur, on attend la suivante pour y croire */
        a = x * bx + y * by + z * bz;
        if (a < cos(min(2.6, 0.7 + 26 * dt)) && !rejet) { rejet = 1; return false; }
        rejet = 0;
        k = 1 - Math.exp(-2 * PI * VIF * dt);
        vx += k * ((x - bx) / dt - vx); vy += k * ((y - by) / dt - vy); vz += k * ((z - bz) / dt - vz);
        vit = sqrt(vx * vx + vy * vy + vz * vz) * DEG;
        k = 1 - Math.exp(-2 * PI * (REPOS + OUVRE * vit) * dt);
        fx += k * (x - fx); fy += k * (y - fy); fz += k * (z - fz);
        a = sqrt(fx * fx + fy * fy + fz * fz);
        if (a > 0.05) { fx /= a; fy /= a; fz /= a; }
        s = max(t, min(s + dt, t + per));
      } else {
        if (vu) raccorde(0.35);                                          /* reprise après un trou : pas de bond */
        fx = x; fy = y; fz = z; vx = vy = vz = vit = 0; rejet = 0;
        if (!vu) { angle = candidat = quart(angleImage); per = 1 / 60; }
        s = t; vu = true; nA = 0;
      }
      bx = x; by = y; bz = z;
      AX[iA] = x; AY[iA] = y; AZ[iA] = z; AT[iA] = s; iA = (iA + 1) % ANNEAU; if (nA < ANNEAU) nA++;

      /* l'image a-t-elle tourné par rapport au téléphone ? Pendant que le système tourne la page, l'angle et la taille n'arrivent pas
         ensemble : on garde l'ancien sens le temps que tout se pose. */
      a = quart(angleImage);
      if (a === angle) candidat = a;
      else if (a !== candidat) { candidat = a; tCandidat = t; }
      else if (t - tCandidat >= ATTEND_ANGLE) {
        angle = a;
        raccorde(0.4);
        /* téléphone retourné, image retournée : la même tenue, vue de l'image, reste valable ; sinon on reprend le neutre */
        if (centre) { calcule(0); if (abs(br) > 70 || abs(bt) > 60) { centre = false; prendreNeutre(); } }
      }
      if (attente) essaieNeutre(t);
      return true;
    }

    /* --- le neutre --- */
    /* moyenne des mesures récentes, en repère image, dans m ; m[3] = plus grand écart en degrés. Rend leur étendue en secondes. */
    function moyenne(duree) {
      var i, j, c = 0, x = 0, y = 0, z = 0, t0 = s, l, pire = 1, d;
      for (i = 0; i < nA; i++) {
        j = (iA - 1 - i + ANNEAU) % ANNEAU;
        if (s - AT[j] > duree) break;
        x += AX[j]; y += AY[j]; z += AZ[j]; t0 = AT[j]; c++;
      }
      if (!c) return -1;
      l = sqrt(x * x + y * y + z * z) || 1; x /= l; y /= l; z /= l;
      for (i = 0; i < c; i++) {
        j = (iA - 1 - i + ANNEAU) % ANNEAU;
        d = AX[j] * x + AY[j] * y + AZ[j] * z;
        if (d < pire) pire = d;
      }
      var ca = cos(angle * RAD), sa = sin(angle * RAD);
      m[0] = x * ca - y * sa; m[1] = x * sa + y * ca; m[2] = z; m[3] = Math.acos(borne(pire, -1, 1)) * DEG;
      return s - t0;
    }
    /* m → repère du volant. Faux si le téléphone est tenu debout : il n'y a pas d'horizontale à prendre. */
    function pose() {
      var d = m[0], h = m[1], z = m[2], l = 1 - d * d;
      if (l < 0.12) return false;                                        /* plus de 70° de travers */
      l = sqrt(l);
      var rx = l, ry = -d * h / l, rz = -d * z / l;                       /* e1 − d·haut, normé */
      var gx = ry * z - rz * h, gy = rz * d - rx * z, gz = rx * h - ry * d;       /* horizontale vers l'œil : droite × haut */
      N.lat = borne(R.axe * atan2(z, h), -50 * RAD, 50 * RAD);
      var c = cos(N.lat), q = sin(N.lat);
      N.r[0] = rx; N.r[1] = ry; N.r[2] = rz;
      N.a[0] = c * gx + q * d; N.a[1] = c * gy + q * h; N.a[2] = c * gz + q * z;
      N.b[0] = c * d - q * gx; N.b[1] = c * h - q * gy; N.b[2] = c * z - q * gz;
      hx = d; hy = h; hz = z; tPose = -1;
      return true;
    }
    function prendreNeutre() { attente = true; tAttente = -1; tTravers = tDebout = -9; }           /* dès que la main est posée */
    function essaieNeutre(t) {
      if (tAttente < 0) { tAttente = t; if (!centre) nA = min(nA, 1); }
      var long = moyenne(0.2), d = abs(m[0]), attendu;
      /* téléphone encore debout, l'image couchée (à plus de 65°) : pas de neutre, on attend qu'il soit tourné. De travers de plus de 27° : on est en
         train de le redresser, et on attend de nouveau la main calme ; cinq secondes ainsi, c'est que l'on joue penché, et cette tenue-là est la bonne */
      if (d > 0.8 || d > 0.35 && m[1] < 0.47 * d) tDebout = t;
      if (tDebout === t || d > 0.45) { tTravers = t; attendu = t - max(tAttente, tDebout) - 3.5; } else attendu = t - max(tAttente, tTravers);
      /* téléphone en paysage, main calme un cinquième de seconde, avant que le joueur n'ait eu le temps de réagir à l'image (0,3 s) : plus
         tard, il aurait déjà commencé à braquer, et le neutre serait faux. Au bout d'une seconde et demie, on fait avec ce qu'on a : une seule
         mesure récente suffit, sinon un téléphone qui rame (moins de dix images par seconde) n'aurait jamais de neutre. */
      if (long < (attendu > 1.5 ? 0 : 0.15) || tDebout === t || d > 0.45 && attendu < 1.5 || m[3] > (tTravers < 0 ? 4 : 1.5) && attendu < 1.5) return;
      if (m[1] < -0.35 && attendu < 1.5) return;                          /* image à l'envers : l'écran va la retourner, on l'attend */
      if (pose()) { attente = false; centre = true; sens = 0; raccorde(0.3); }
    }
    function centrer() {
      if (!vu || horloge2() - s > MORT || moyenne(0.2) < 0 || !pose()) { prendreNeutre(); return false; }
      attente = false; centre = true; sens = 0;
      raccorde(0.25);
      return true;
    }
    function horloge2() { return branche ? horloge() : s; }

    function ecartNeutre() { var ca = cos(angle * RAD), sa = sin(angle * RAD); return Math.acos(borne((fx * ca - fy * sa) * hx + (fx * sa + fy * ca) * hy + fz * hz, -1, 1)) * DEG; }

    /* immobile (à 0,8° près) et à plat, à plus de 35° du neutre : une main ne tient pas un téléphone ainsi. Le neutre pris à plat reste permis */
    function veillePose(t, vivant) {
      var ca = cos(angle * RAD), sa = sin(angle * RAD), d = fx * ca - fy * sa, h = fx * sa + fy * ca;
      if (!vivant || !centre || abs(fz) < PLAT || d * hx + h * hy + fz * hz > cos(35 * RAD)) { tPose = -1; return; }
      if (tPose < 0 || fx * qx + fy * qy + fz * qz < cos(0.8 * RAD)) { tPose = t; qx = fx; qy = fy; qz = fz; }
    }
    /* l'image est à l'envers pour celui qui la regarde : le téléphone est en train de changer de côté, et l'image va le suivre */
    function retourne() {
      var h = fx * sin(angle * RAD) + fy * cos(angle * RAD), l = sqrt(fx * fx + fy * fy);
      return centre && (quart(candidat - angle) === 180 || abs(br) > 100 && l > 0.35 && h < -0.5 * l);
    }

    /* --- vecteur filtré → angles br et bt (degrés), p secondes plus tard --- */
    function calcule(p) {
      var x = fx + vx * p, y = fy + vy * p, z = fz + vz * p, l = sqrt(x * x + y * y + z * z) || 1;
      x /= l; y /= l; z /= l;
      var ca = cos(angle * RAD), sa = sin(angle * RAD), d = x * ca - y * sa, h = x * sa + y * ca;
      tenue = atan2(z, h) * DEG;
      var gr = d * N.r[0] + h * N.r[1] + z * N.r[2], gb = d * N.b[0] + h * N.b[1] + z * N.b[2], ga = d * N.a[0] + h * N.a[1] + z * N.a[2];
      bt = (N.lat - Math.asin(borne(ga, -1, 1))) * DEG;
      br = atan2(-gr, gb) * DEG;
      /* presque tête en bas : le côté choisi reste choisi, l'ordre ne bondit pas de +1 à −1 */
      if (abs(br) > 140) { if (!sens) sens = br > 0 ? 1 : -1; if (br * sens < 0) br += 360 * sens; } else { if (br * sens < 0) raccorde(0.4); sens = 0; }
      /* téléphone basculé jusque dans l'axe du volant : « à gauche » et « à droite » n'y veulent plus rien dire, le roulis s'efface avant */
      net = lisse(0.05, 0.42, sqrt(gr * gr + gb * gb));
    }

    /* --- lecture, une fois par image --- */
    function lire(t, sortie) {
      if (t && typeof t === 'object') { sortie = t; t = null; }
      if (branche || !fini(t)) t = horloge();
      var S = sortie || S0, dt = tLu < 0 ? 0 : t - tLu, r = 0, g = 0, age = t - s, vivant = vu && age < MORT && age > -1, k;
      /* départ, retour de pause : la main a pu bouger, on reprend le neutre. Une image en retard d'une ou deux secondes (chargement, accroc) n'est
         pas une pause : en plein virage, elle ferait passer la main penchée pour « tout droit » ; après une vraie pause, le jeu appelle reprendre() */
      if (tLu < 0 || dt > LONG || dt < -0.5) {
        if (gardeA && centre) raccorde(0.3);
        else { prendreNeutre(); if (centre) { centre = false; raccorde(0.3); } }
        dt = 0;
      }
      var ecoule = dt;
      if (dt > 0.1) dt = 0.1;                                             /* l'accroc fini, l'ordre revient sans avoir eu le temps de s'effacer */
      tLu = t;
      if (gardeA && vivant) { if (centre && ecartNeutre() > gardeA) { centre = false; raccorde(0.3); prendreNeutre(); } gardeA = 0; }
      if (vu) {
        calcule((borne(age, 0, PRED) + AVANCE) * lisse(4, 22, vit));
        if (centre) {
          r = reponse(br / courseR, zR, kR) * net;
          g = type === 'voiture' ? 0 : reponse(bt / courseT, zT, kT) * (R.inverse ? -1 : 1);
        }
      }
      /* capteur perdu : l'ordre s'efface en une demi-seconde (l'avion assisté se remet à plat), et revient de même.
         Demi-tour du téléphone : les ordres lus à l'envers s'effacent en deux dixièmes, et reviennent quand l'image a suivi */
      poids = borne(poids + (!vivant ? -dt / 0.5 : retourne() ? -dt / 0.2 : dt / 0.25), 0, 1);
      veillePose(t, vivant);
      if (poids < 1) { k = poids * poids * (3 - 2 * poids); r *= k; g *= k; }
      if (saut) {
        if (saut === 1) { dr = cr - r; dt0 = ct - g; tSaut = t - ecoule; saut = 2; }      /* le raccord part de l'image d'avant : images rares, il avance quand même */
        k = 1 - lisse(0, dSaut, t - tSaut);
        if (k <= 0) saut = 0;
        r += dr * k; g += dt0 * k;
      }
      cr = r = borne(r, -1, 1); ct = g = borne(g, -1, 1);
      S.roulis = r; S.tangage = g; S.direction = r; S.vivant = vivant; S.centre = centre;
      if (!S.brut) S.brut = { roulis: 0, assiette: 0, tenue: 0 };
      /* le neutre pris, l'image se fixe au téléphone ; et l'écran apprend de quel côté est le haut */
      if (branche && vu) {
        if (branche.tenir) branche.tenir(centre);
        if (vivant && branche.gravite) branche.gravite(fx, fy);
      }
      S.brut.roulis = centre ? br : 0; S.brut.assiette = centre ? bt : 0; S.brut.tenue = tenue;
      return S;
    }

    /* --- le capteur du téléphone --- */
    function surCapteur(e) {
      var t = null, ts, p;
      if (!o.horloge) {                                                  /* l'heure de la mesure, si elle est crédible */
        p = maintenant() * 1000; ts = e.timeStamp;
        t = (ts > 0 && ts <= p + 1 && p - ts < 120 ? ts : p) / 1000;
      }
      mesure(e.beta, e.gamma, angleImage(branche), t);
    }
    n.brancher = function (ecran) {
      if (branche) { branche = ecran || branche; return n; }
      branche = ecran || {};
      vu = false; valables = 0; tLu = -1; poids = 0; centre = false; tBranche = horloge();
      if (root.addEventListener) root.addEventListener('deviceorientation', surCapteur);
      return n;
    };
    n.debrancher = function () {
      if (!branche) return;
      if (root.removeEventListener) root.removeEventListener('deviceorientation', surCapteur);
      if (branche.tenir) branche.tenir(false);
      branche = null; vu = false; centre = false; cr = ct = 0; tLu = -1;
    };
    n.regler = function (r) {
      for (var k in (r || {})) if (r[k] !== undefined && R.hasOwnProperty(k)) R[k] = r[k];
      if (r && r.realiste !== undefined) R.assistance = r.realiste ? 'realiste' : 'assiste';
      applique();
      return n;
    };
    n.muet = function (delai) { var t = horloge(); return !!branche && t - tBranche > (delai || 1.2) && (!vu || t - s > (delai || 1.2)); };
    n.branche = function () { return !!branche; };
    /* depuis combien de secondes le téléphone est tenu trop couché sur le côté pour donner un neutre (debout, ou joueur allongé) : jusque-là l'ordre reste nul, au jeu de le dire */
    n.attend = function () { return branche && vu && attente && tAttente >= 0 ? max(0, s - tAttente) : 0; };
    /* vrai quand le téléphone a été posé à plat en plein vol (le joueur ne le tient plus) */
    n.pose = function () { return tPose >= 0 && tLu - tPose >= POSE; };
    /* le haut du monde vu du téléphone, filtré (pour l'orienteur) */
    n.haut = function (sortie) { sortie.x = fx; sortie.y = fy; sortie.z = fz; return sortie; };
    /* l'inverse de la courbe : combien de degrés pour cet ordre (tests, réglages) */
    n.degres = function (ordre, axe) {
      var c = axe === 'tangage' ? courseT : courseR, z = axe === 'tangage' ? zT : zR, k = axe === 'tangage' ? kT : kR, a = 0, b = 1, i, v = min(1, abs(ordre));
      if (v < 1e-9) return 0;
      for (i = 0; i < 40; i++) { var q = 0.5 * (a + b); if (reponse(q, z, k) < v) a = q; else b = q; }
      return (ordre < 0 ? -b : b) * c;
    };
    /* la voiture, après une pause ou une remise sur la route : une main qui tient un virage est calme, elle aussi. Le neutre d'avant reste bon, sauf
       si le téléphone est maintenant tenu à plus de « ecart » degrés de lui : alors seulement, la prochaine main calme le redonne */
    n.garder = function (ecart) { gardeA = centre ? ecart || 35 : 0; if (!gardeA) tLu = -1; };
    n.reprendre = function () { gardeA = 0; tLu = -1; };                              /* après une pause : la prochaine lecture reprend le neutre, main calme */
    n.mesure = mesure; n.lire = lire; n.centrer = centrer; n.type = type; n.reglages = R;
    n.regler(o.reglages || {});
    return n;
  }

  /* ================================================================== le sens de l'image */

  /* angle de l'écran : de combien la page est tournée par rapport au téléphone tenu droit (90 = haut du téléphone à gauche) */
  function angleEcran() {
    var so = root.screen && root.screen.orientation;
    if (so && fini(so.angle)) return quart(so.angle);
    return fini(root.orientation) ? quart(root.orientation) : null;       /* iOS avant 16.4 */
  }
  /* angle total de l'image : celui de la page, plus la rotation CSS posée par ecran.js */
  function angleImage(ecran) {
    if (ecran && fini(ecran.angleImage)) return ecran.angleImage;
    return (angleEcran() || 0) + (ecran && fini(ecran.angleCss) ? ecran.angleCss : ecran && ecran.tourne ? 90 : 0);
  }

  /*
   * La contre-rotation. L'iPhone tourne la page quand il veut ; l'image du jeu, elle, doit rester fixe par rapport au TÉLÉPHONE
   * pendant un vol. L'orienteur dit de combien tourner l'image en CSS (sens des aiguilles d'une montre, comme rotate()).
   *
   *   var o = GG.sim.inclinaison.orienteur()
   *   o.page(W, H, angle, t) → true s'il faut reposer l'image     W, H : taille de la page ; angle : angleEcran() ; t en secondes
   *   o.tenir(oui)       vrai pendant le vol : l'image ne suit plus que le téléphone ; faux au menu et en pause
   *   o.gravite(x, y, t) → true s'il faut reposer l'image     à nourrir avec n.haut(), une fois par image : quand le verrou de rotation est
   *                      allumé, le système ne tourne rien, et l'image se retourne d'elle-même si le téléphone est tenu de l'autre côté
   *   o.css 0|90|180|270   o.image (angle total, à passer à mesure())   o.l, o.h (taille de l'image, l ≥ h)   o.transform (texte CSS)
   *   o.enAttente        la page est en train de tourner : taille et angle ne vont pas encore ensemble, rappeler page() sous peu
   *   o.point(cx, cy, sortie) → {x, y}   page → image
   */
  function orienteur() {
    var o = { css: 0, image: 0, l: 0, h: 0, W: 0, H: 0, transform: 'none', enAttente: false, tenu: false };
    var neuf = true, cote = 90, dernier = 0, doute = -1, envers = -1;

    function calque(css, W, H) {
      if (!neuf && css === o.css && W === o.W && H === o.H) return false;
      neuf = false;
      o.css = css; o.W = W; o.H = H;
      if (css % 180) { o.l = H; o.h = W; } else { o.l = W; o.h = H; }
      o.transform = css === 90 ? 'translate(' + W + 'px, 0) rotate(90deg)' : css === 180 ? 'translate(' + W + 'px, ' + H + 'px) rotate(180deg)' :
        css === 270 ? 'translate(0, ' + H + 'px) rotate(270deg)' : 'none';
      return true;
    }
    o.page = function (W, H, angle, t) {
      if (!(W > 0) || !(H > 0)) return false;
      var debout = H > W, css, ch;
      if (!fini(angle)) angle = debout ? 0 : dernier % 180 ? dernier : 90;           /* téléphone muet sur son angle : la forme suffit */
      dernier = angle = quart(angle);
      if (o.tenu && !neuf) {
        css = quart(o.image - angle);
        if ((css % 180 !== 0) === debout) { doute = -1; o.enAttente = false; return calque(css, W, H); }
        /* l'angle est arrivé avant la taille, ou l'inverse : on ne touche à rien pendant une demi-seconde */
        if (doute < 0) doute = t;
        if (t - doute < 0.6) { o.enAttente = true; return false; }
      }
      doute = -1; o.enAttente = false;
      if (debout && !neuf && quart(o.image - angle) % 180) cote = quart(o.image - angle);      /* la page se redresse : l'image reste où elle était */
      ch = calque(debout ? cote : 0, W, H);
      o.image = quart(angle + o.css);
      return ch;
    };
    o.tenir = function (oui) {
      o.tenu = !!oui; envers = -1; doute = -1; o.enAttente = false;
      if (o.css % 180) cote = o.css;                                                /* la page est debout : le côté choisi pendant le vol reste le bon */
    };
    o.gravite = function (x, y, t) {
      var h = x * sin(o.image * RAD) + y * cos(o.image * RAD);                      /* le haut de l'image regarde-t-il vers le haut ? */
      /* hors vol, page debout : on retourne l'image dès qu'elle est à l'envers. En vol, seulement si elle l'est franchement et longtemps :
         le vol a commencé avant que le téléphone soit tourné, ou il a changé de mains. Page couchée hors vol : c'est l'affaire du système. */
      if (neuf || h > (o.tenu ? -0.5 : -0.35) || (!o.tenu && o.css % 180 === 0)) { envers = -1; return false; }
      if (envers < 0) envers = t;
      if (t - envers < (o.tenu ? 1.2 : 0.4)) return false;
      envers = -1;
      o.image = quart(o.image + 180);
      if (o.css % 180) cote = quart(o.css + 180);
      return calque(quart(o.css + 180), o.W, o.H);
    };
    o.point = function (cx, cy, p) {
      if (o.css === 90) { p.x = cy; p.y = o.W - cx; } else if (o.css === 180) { p.x = o.W - cx; p.y = o.H - cy; } else if (o.css === 270) { p.x = o.H - cy; p.y = cx; } else { p.x = cx; p.y = cy; }
      return p;
    };
    return o;
  }

  /* ================================================================== l'autorisation */

  function possible() {
    var E = root.DeviceOrientationEvent, nav = root.navigator || {};
    if (!E || root.isSecureContext === false) return false;
    return typeof E.requestPermission === 'function' || nav.maxTouchPoints > 0;      /* un ordinateur a l'événement, pas le capteur */
  }
  function demander() {
    var E = root.DeviceOrientationEvent, p;
    MOD.raison = '';
    if (!possible()) { MOD.raison = 'absent'; return Promise.resolve('absent'); }
    if (typeof E.requestPermission !== 'function') return Promise.resolve('ok');
    try { p = E.requestPermission(); } catch (x) { MOD.raison = 'geste'; return Promise.resolve('refuse'); }
    return Promise.resolve(p).then(function (r) {
      if (r === 'granted') return 'ok';
      MOD.raison = 'refus';
      return 'refuse';
    }, function () { MOD.raison = 'geste'; return 'refuse'; });                      /* demandé hors d'un geste */
  }

  /* ================================================================== à l'écran : « Prenez votre avion en main » */

  var STYLE = '' +
    '.sim-incl{--u:1;position:absolute;inset:0;z-index:25;overflow:hidden;background:#2f86cf;color:#fff;font-family:var(--f-texte,system-ui,sans-serif);touch-action:none;animation:simInclVoir .35s ease both}' +
    '.sim-incl.parti{opacity:0;transition:opacity .3s;pointer-events:none}' +
    '@keyframes simInclVoir{from{opacity:0}}' +
    '.sim-incl-monde{position:absolute;left:0;top:0;will-change:transform;transform-origin:0 0}' +
    '.sim-incl-pose{position:absolute;left:0;top:0;width:0;height:0;will-change:transform}' +
    '.sim-incl-avion svg{position:absolute;display:block;overflow:visible;filter:drop-shadow(0 7px 7px rgba(4,26,66,.32))}' +
    '.sim-incl-but svg{position:absolute;left:-52px;top:-52px;width:104px;height:104px;overflow:visible;animation:simInclPouls 1.1s ease-in-out infinite alternate}' +
    '.sim-incl-but{opacity:0;transition:opacity .22s}.sim-incl-but.la{opacity:1}.sim-incl-but.pris svg{animation:simInclPris .5s ease-out both}' +
    '@keyframes simInclPouls{from{transform:scale(.93)}to{transform:scale(1.05)}}' +
    '@keyframes simInclPris{from{transform:scale(1)}40%{opacity:1}to{transform:scale(1.95);opacity:0}}' +
    '.sim-incl-vers{opacity:0;transition:opacity .25s}.sim-incl-vers.la{opacity:1}' +
    '.sim-incl-vers i{position:absolute;left:-9px;top:-9px;width:13px;height:13px;border:solid #fff;border-width:4px 4px 0 0;border-radius:2px;filter:drop-shadow(0 1px 3px rgba(0,30,80,.6));animation:simInclVers 1.05s linear infinite;opacity:.2}' +
    '.sim-incl-vers i:nth-child(1){transform:translateX(0) rotate(45deg)}.sim-incl-vers i:nth-child(2){transform:translateX(20px) rotate(45deg);animation-delay:.16s}.sim-incl-vers i:nth-child(3){transform:translateX(40px) rotate(45deg);animation-delay:.32s}' +
    '@keyframes simInclVers{0%,100%{opacity:.2}35%{opacity:1}}' +
    /* la consigne, en haut */
    '.sim-incl-haut{position:absolute;left:0;right:0;top:0;display:flex;justify-content:center;padding:calc(var(--sa-h,0px) + 9px) calc(var(--sa-d,0px) + 12px) 0 calc(var(--sa-g,0px) + 12px);pointer-events:none}' +
    '.sim-incl-carte{display:flex;align-items:center;gap:14px;box-sizing:border-box;width:min(560px,100%);min-height:80px;padding:8px 16px 9px 12px;border-radius:22px;background:rgba(7,24,58,.74);box-shadow:inset 0 0 0 1px rgba(255,255,255,.2),0 10px 30px rgba(4,24,66,.3)}' +
    '.sim-incl-tx{flex:1;min-width:0}.sim-incl-tx small{display:block;font-size:14px;font-weight:800;line-height:1.2;color:#ffd987}' +
    '.sim-incl-tx b{display:block;margin-top:1px;font:600 21px/1.14 var(--f-titre,system-ui,sans-serif)}.sim-incl-tx span{display:block;margin-top:2px;font-size:15px;font-weight:700;line-height:1.25;color:#dcebff}' +
    '.sim-incl-tx.neuf{animation:simInclTx .3s ease-out both}@keyframes simInclTx{from{opacity:0;transform:translateY(7px)}}' +
    '.sim-incl-geste{flex:none;width:74px;height:58px;perspective:150px;display:grid;place-items:center}' +
    '.sim-incl-geste svg{width:66px;height:40px;display:block;overflow:visible}' +
    '.sim-incl-geste.d svg{animation:simInclD 1.7s ease-in-out infinite}.sim-incl-geste.g svg{animation:simInclG 1.7s ease-in-out infinite}' +
    '.sim-incl-geste.h svg{animation:simInclH 1.7s ease-in-out infinite}.sim-incl-geste.b svg{animation:simInclB 1.7s ease-in-out infinite}' +
    '@keyframes simInclD{0%,12%,100%{transform:none}45%,70%{transform:rotate(24deg)}}@keyframes simInclG{0%,12%,100%{transform:none}45%,70%{transform:rotate(-24deg)}}' +
    '@keyframes simInclH{0%,12%,100%{transform:none}45%,70%{transform:rotateX(-46deg) scale(1.04)}}@keyframes simInclB{0%,12%,100%{transform:none}45%,70%{transform:rotateX(46deg) scale(.96)}}' +
    '.sim-incl.doigt .sim-incl-geste.d svg{animation-name:simInclMd}.sim-incl.doigt .sim-incl-geste.g svg{animation-name:simInclMg}.sim-incl.doigt .sim-incl-geste.h svg{animation-name:simInclMh}.sim-incl.doigt .sim-incl-geste.b svg{animation-name:simInclMb}' +
    '@keyframes simInclMd{0%,12%,100%{transform:none}45%,70%{transform:translateX(17px)}}@keyframes simInclMg{0%,12%,100%{transform:none}45%,70%{transform:translateX(-17px)}}' +
    '@keyframes simInclMh{0%,12%,100%{transform:none}45%,70%{transform:translateY(-13px)}}@keyframes simInclMb{0%,12%,100%{transform:none}45%,70%{transform:translateY(13px)}}' +
    '.sim-incl-pas{flex:none;display:grid;grid-template-columns:22px 22px;gap:6px}.sim-incl-pas i{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;box-sizing:border-box;border:2px solid rgba(255,255,255,.42);font:900 13px/1 var(--f-texte,system-ui);font-style:normal;color:transparent;transition:background .2s,border-color .2s}' +
    '.sim-incl-pas i.ici{border-color:#ffd76a}.sim-incl-pas i.ok{border-color:#58d98b;background:#23a862;color:#fff}' +
    /* la barre du bas ; en miroir pour un gaucher */
    '.sim-incl-bas{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-between;gap:10px;padding:26px calc(var(--sa-d,0px) + 14px) calc(var(--sa-b,0px) + 11px) calc(var(--sa-g,0px) + 14px);background:linear-gradient(0deg,rgba(4,26,62,.62),transparent)}' +
    '.sim-incl.gaucher .sim-incl-bas{flex-direction:row-reverse}' +
    '.sim-incl .sim-incl-bt{min-height:50px;min-width:112px;box-sizing:border-box;padding:6px 18px;border-radius:17px;border:1.5px solid rgba(255,255,255,.4);background:rgba(7,24,58,.66);color:#fff;font:600 17px/1.1 var(--f-titre,system-ui,sans-serif);cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.sim-incl .sim-incl-bt:active{transform:scale(.96)}.sim-incl .sim-incl-bt.go{border-color:rgba(255,255,255,.6);background:linear-gradient(180deg,#f3891a,#d35a06);box-shadow:0 6px 18px rgba(60,24,0,.4);text-shadow:0 1px 2px rgba(90,30,0,.45);animation:simInclGo 1s ease-in-out infinite alternate}' +
    '@keyframes simInclGo{from{transform:none}to{transform:scale(1.045)}}' +
    '.sim-incl-choix{display:flex;gap:4px;padding:4px;border-radius:19px;background:rgba(7,24,58,.66);box-shadow:inset 0 0 0 1.5px rgba(255,255,255,.26)}' +
    '.sim-incl .sim-incl-choix button{min-height:46px;box-sizing:border-box;padding:4px 14px;border:0;border-radius:15px;background:none;color:#d8e8ff;font:800 15.5px/1.1 var(--f-texte,system-ui,sans-serif);cursor:pointer;-webkit-tap-highlight-color:transparent}' +
    '.sim-incl-choix small{display:block;margin-top:1px;font-size:14px;font-weight:700;opacity:.86}.sim-incl .sim-incl-choix button.on{background:linear-gradient(180deg,#c4ecff,#74d0ff);color:#06203f!important}' +
    '.sim-incl.mince .sim-incl-carte{min-height:70px;padding-top:6px;padding-bottom:7px}.sim-incl.mince .sim-incl-tx b{font-size:20px}.sim-incl.mince .sim-incl-geste{height:48px}.sim-incl.mince .sim-incl-bas{padding-top:18px}' +
    /* capteur muet ou refusé */
    '.sim-incl-souci{position:absolute;inset:0;display:grid;place-items:center;padding:calc(var(--sa-h,0px) + 8px) calc(var(--sa-d,0px) + 12px) calc(var(--sa-b,0px) + 8px) calc(var(--sa-g,0px) + 12px);background:rgba(4,16,42,.6)}' +
    '.sim-incl-souci>div{box-sizing:border-box;width:min(560px,100%);max-height:100%;overflow:auto;padding:18px 22px 18px;border-radius:24px;text-align:center;background:rgba(10,28,64,.96);box-shadow:inset 0 0 0 1px rgba(255,255,255,.2),0 24px 60px rgba(0,8,30,.5)}' +
    '.sim-incl-souci h2{margin:0 0 6px;font:600 23px/1.15 var(--f-titre,system-ui,sans-serif)}.sim-incl-souci p{margin:0 0 8px;font-size:16px;font-weight:600;line-height:1.42;color:#dbe8fb}' +
    '.sim-incl-souci ol{margin:0 auto 10px;padding:0;list-style:none;counter-reset:n;display:inline-block;text-align:left;font-size:16px;font-weight:700;line-height:1.3}.sim-incl-souci li{counter-increment:n;display:flex;gap:9px;align-items:center;margin:5px 0}' +
    '.sim-incl-souci li::before{content:counter(n);flex:none;width:24px;height:24px;border-radius:50%;background:#1d6fd0;font:800 14px/24px var(--f-texte,system-ui);text-align:center}' +
    '.sim-incl-souci .rang{display:flex;flex-wrap:wrap;justify-content:center;gap:10px;margin-top:6px}' +
    /* le repère en vol */
    '.sim-incl-rep{position:absolute;left:50%;bottom:calc(var(--sa-b,0px) + 92px);width:58px;height:44px;margin-left:-29px;border-radius:15px;box-sizing:border-box;border:1.5px solid rgba(255,255,255,.42);background:rgba(6,18,44,.26);pointer-events:none;opacity:.55;transition:opacity .25s}' +
    '.sim-incl-rep.vif{opacity:1}.sim-incl-rep.non{opacity:0}.sim-incl-rep::before,.sim-incl-rep::after{content:"";position:absolute;background:rgba(255,255,255,.4)}' +
    '.sim-incl-rep::before{left:50%;top:5px;bottom:5px;width:1px;margin-left:-.5px}.sim-incl-rep::after{top:50%;left:5px;right:5px;height:1px;margin-top:-.5px}' +
    '.sim-incl-rep i{position:absolute;z-index:1;left:50%;top:50%;width:12px;height:12px;margin:-6px 0 0 -6px;border-radius:50%;background:#6fd2ff;box-shadow:0 0 0 2px rgba(4,20,52,.55);will-change:transform}.sim-incl-rep.butee i{background:#ffb52e}' +
    '@media (prefers-reduced-motion:reduce){.sim-incl,.sim-incl-but svg,.sim-incl-bt.go,.sim-incl-tx.neuf{animation:none!important}}';

  function habille() {
    var d = root.document;
    if (d.getElementById('sim-incl-style')) return;
    var s = d.createElement('style');
    s.id = 'sim-incl-style'; s.textContent = STYLE;
    (d.head || d.documentElement).appendChild(s);
  }
  function boite(cls, parent, tag) {
    var x = root.document.createElement(tag || 'div');
    x.className = cls;
    if (parent) parent.appendChild(x);
    return x;
  }
  function son(nom) { try { GG.sfx.play(nom); } catch (x) { /* sans son */ } }
  function vibre(t) { try { GG.haptic(t); } catch (x) { /* pas de vibreur */ } }

  /* un biréacteur de tourisme vu de derrière, un peu d'en haut (dessin original) */
  var AVION = '<svg viewBox="-130 -52 260 84" aria-hidden="true"><defs>' +
    '<linearGradient id="siA" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset=".55" stop-color="#e2ebf5"/><stop offset="1" stop-color="#8ea6c1"/></linearGradient>' +
    '<linearGradient id="siG" x1="1" y1="0" x2="0" y2="0"><stop offset="0" stop-color="#f7fafd"/><stop offset=".7" stop-color="#cfdceb"/><stop offset="1" stop-color="#b3c6db"/></linearGradient>' +
    '<linearGradient id="siD" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#e4ecf6"/><stop offset=".7" stop-color="#f4f8fc"/><stop offset="1" stop-color="#ffffff"/></linearGradient>' +
    '<linearGradient id="siB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c74d8"/><stop offset="1" stop-color="#0f4a9e"/></linearGradient>' +
    '<radialGradient id="siM" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#1a222d"/><stop offset=".62" stop-color="#39434f"/><stop offset=".64" stop-color="#aab6c4"/><stop offset="1" stop-color="#7c8b9c"/></radialGradient></defs>' +
    /* ailes : dièdre, bord de fuite sombre, saumons relevés */
    '<path d="M-10 6 L-116 -9 Q-121 -10 -121 -13 L-119 -15.5 L-10 -5 Z" fill="url(#siG)"/><path d="M10 6 L116 -9 Q121 -10 121 -13 L119 -15.5 L10 -5 Z" fill="url(#siD)"/>' +
    '<path d="M-10 6 L-116 -9 L-120 -11.5 L-120 -9.8 L-116 -7 L-10 9.4 Z" fill="#7f95ae"/><path d="M10 6 L116 -9 L120 -11.5 L120 -9.8 L116 -7 L10 9.4 Z" fill="#8ba0b8"/>' +
    '<path d="M-116 -9.5 Q-122 -13 -125 -28 L-122.6 -28.4 Q-120 -17 -115 -13.5 Z" fill="url(#siB)"/><path d="M116 -9.5 Q122 -13 125 -28 L122.6 -28.4 Q120 -17 115 -13.5 Z" fill="url(#siB)"/>' +
    '<path d="M-36 1.7 L-70 -3.1 M36 1.7 L70 -3.1 M-76 -4 L-108 -8.4 M76 -4 L108 -8.4" stroke="#6d84a0" stroke-width=".9" fill="none"/>' +
    '<circle cx="-124" cy="-28" r="2.3" fill="#ff4b55"/><circle cx="124" cy="-28" r="2.3" fill="#37e07c"/>' +
    /* fuselage, moteurs */
    '<path d="M-15 1 C-15 -12 -8 -17 0 -17 C8 -17 15 -12 15 1 C15 12 8 17.5 0 17.5 C-8 17.5 -15 12 -15 1 Z" fill="url(#siA)"/>' +
    '<path d="M-14.6 4 C-9 7.4 9 7.4 14.6 4 L13.5 8 C8 11.4 -8 11.4 -13.5 8 Z" fill="url(#siB)"/>' +
    '<path d="M-14 -3 L-23 -5 L-23 -1 L-14 2 Z M14 -3 L23 -5 L23 -1 L14 2 Z" fill="#9fb2c7"/>' +
    '<circle cx="-27" cy="-4" r="9.4" fill="url(#siA)"/><circle cx="27" cy="-4" r="9.4" fill="url(#siA)"/><circle cx="-27" cy="-3.4" r="6.6" fill="url(#siM)"/><circle cx="27" cy="-3.4" r="6.6" fill="url(#siM)"/>' +
    '<circle cx="-27" cy="-3.4" r="2.6" fill="#ffb36a" opacity=".75"/><circle cx="27" cy="-3.4" r="2.6" fill="#ffb36a" opacity=".75"/>' +
    '<ellipse cx="0" cy="4" rx="4.4" ry="4" fill="#5d7087"/><circle cx="0" cy="4.2" r="1.5" fill="#fff"/>' +
    /* dérive et plan fixe, au plus près de l'œil */
    '<path d="M-2.6 2 L-1.5 -42 Q0 -44.5 1.5 -42 L2.6 2 Z" fill="url(#siB)"/><path d="M-.5 1 L-.3 -42.8 L.3 -42.8 L.5 1 Z" fill="#8fc4ff" opacity=".7"/>' +
    '<path d="M0 -44.6 L-39 -40 Q-42 -39.4 -42 -37.6 L-1.6 -39 Z" fill="url(#siG)"/><path d="M0 -44.6 L39 -40 Q42 -39.4 42 -37.6 L1.6 -39 Z" fill="url(#siD)"/><path d="M-42 -37.6 L0 -39.1 L42 -37.6 L42 -36.4 L0 -37 L-42 -36.4 Z" fill="#7f95ae"/>' +
    '<circle cx="0" cy="-45" r="1.7" fill="#ff5a5f"/></svg>';

  var CIBLE = '<svg viewBox="-52 -52 104 104" aria-hidden="true"><circle r="40" fill="rgba(255,226,130,.13)"/><circle r="40" fill="none" stroke="rgba(90,46,0,.35)" stroke-width="11"/>' +
    '<circle r="40" fill="none" stroke="#ffc53a" stroke-width="8"/><circle r="40" fill="none" stroke="#fff3c4" stroke-width="2.4" stroke-dasharray="10 7.95"/><circle r="4.5" fill="#fff" opacity=".9"/></svg>';
  var TEL = '<svg viewBox="-33 -20 66 40" aria-hidden="true"><rect x="-31" y="-16" width="62" height="32" rx="6.5" fill="#0a1a38" stroke="#fff" stroke-width="2.6"/><rect x="-26.5" y="-12" width="53" height="24" rx="3" fill="#5fb7f2"/><path d="M-26.5 2 L26.5 2 L26.5 9 Q26.5 12 23.5 12 L-23.5 12 Q-26.5 12 -26.5 9 Z" fill="#1d6fb8"/>' +
    '<path d="M-14 0 L-3 -1.5 L-1.4 -6 L1.4 -6 L3 -1.5 L14 0 L3 2.4 L-3 2.4 Z" fill="#fff"/><path d="M-22 -19.4 L22 -19.4" stroke="#ffd76a" stroke-width="2.6" stroke-linecap="round"/></svg>';
  var DOIGT = '<svg viewBox="-33 -20 66 40" aria-hidden="true"><circle r="17" fill="rgba(255,255,255,.14)" stroke="rgba(255,255,255,.55)" stroke-width="2"/><circle r="9.5" fill="#8fdcff" stroke="#fff" stroke-width="2.6"/></svg>';

  /* le paysage, peint une seule fois dans un carré plus grand que l'écran : la carte graphique le tourne ensuite toute seule */
  function peint(c, cote, ech) {
    var g, i, j, x, y, r, n = Math.round(cote * ech), H = cote / 2, k = cote / 1280, a = 71;
    function alea() { a = (a * 16807) % 2147483647; return a / 2147483647; }
    function relief(base, haut, grain, graine, couleurs) {
      var q, z, gr = g.createLinearGradient(0, H - haut * 1.25, 0, H);
      gr.addColorStop(0, couleurs[0]); gr.addColorStop(1, couleurs[1]);
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, H + 2);
      for (q = 0; q <= cote; q += 4) {
        z = q / cote * grain + graine;
        z = 0.5 + 0.27 * sin(z) + 0.16 * sin(z * 2.3 + 1.1) + 0.09 * abs(sin(z * 5.1 + 0.6)) + 0.05 * abs(sin(z * 12.7)) + 0.025 * sin(z * 31);
        g.lineTo(q, H - base - haut * max(0, z) * (0.35 + 0.65 * lisse(0, 0.34, abs(q / cote - 0.64))));
      }
      g.lineTo(cote, H + 2); g.closePath(); g.fill();
    }
    c.width = c.height = n;
    g = c.getContext('2d');
    if (!g) return;
    g.setTransform(n / cote, 0, 0, n / cote, 0, 0);
    /* ciel, soleil */
    var ciel = g.createLinearGradient(0, 0, 0, H), sx = cote * 0.64, sy = H - 74 * k;
    ciel.addColorStop(0, '#0f4c9c'); ciel.addColorStop(0.5, '#2f86d3'); ciel.addColorStop(0.8, '#8cc7ee'); ciel.addColorStop(0.95, '#dfeef2'); ciel.addColorStop(1, '#fbeccb');
    g.fillStyle = ciel; g.fillRect(0, 0, cote, H + 1);
    r = g.createRadialGradient(sx, sy, 0, sx, sy, 430 * k);
    r.addColorStop(0, 'rgba(255,250,225,1)'); r.addColorStop(0.055, 'rgba(255,246,208,.98)'); r.addColorStop(0.085, 'rgba(255,238,186,.55)'); r.addColorStop(0.4, 'rgba(255,232,180,.18)'); r.addColorStop(1, 'rgba(255,232,180,0)');
    g.fillStyle = r; g.fillRect(0, 0, cote, H + 1);
    /* nuages : des amas de boules, l'ombre dessous */
    for (i = 0; i < 26; i++) {
      var nx = alea() * cote, ny = H - (120 + 400 * alea()) * k, t = (26 + 52 * alea()) * k * (0.5 + (H - ny) / H), m = 13;
      if (abs(nx - sx) < 90 * k && ny > H - 230 * k) continue;
      for (j = 0; j < m * 2; j++) {
        var bas = j < m, u = ((j % m) + 0.5) / m * 2 - 1;
        x = nx + u * t * 2.1; r = t * (0.34 + 0.5 * (1 - u * u)) * (0.75 + 0.5 * alea()); y = ny + (bas ? 0.17 : -0.12) * t - (1 - u * u) * t * 0.22;
        var b = g.createRadialGradient(x, y, 0, x, y, r);
        b.addColorStop(0, bas ? 'rgba(150,184,214,.20)' : 'rgba(255,255,255,.34)'); b.addColorStop(0.55, bas ? 'rgba(160,192,220,.11)' : 'rgba(255,255,255,.2)'); b.addColorStop(1, bas ? 'rgba(170,200,226,0)' : 'rgba(255,255,255,0)');
        g.fillStyle = b; g.fillRect(x - r, y - r * 0.8, r * 2, r * 1.6);
      }
    }
    /* sommets enneigés, collines, côte */
    relief(16 * k, 74 * k, 19, 2.2, ['#e9f1f7', '#a9c6dd']);
    relief(6 * k, 56 * k, 15, 7.4, ['#7fa3bf', '#a4c0cf']);
    relief(1 * k, 34 * k, 23, 4.1, ['#4f7f86', '#86a99f']);
    for (i = 0; i < 260; i++) {                                              /* les villages blancs au bord de l'eau */
      x = (i % 3 ? 0.18 + 0.12 * alea() : 0.8 + 0.16 * alea()) * cote; y = H - (1.5 + 9 * alea() * alea()) * k;
      g.fillStyle = ['#fff6e6', '#ffe2c4', '#f3c7a4', '#e58f6c'][Math.floor(alea() * 4)]; g.fillRect(x, y, (1.6 + 2.4 * alea()) * k, (1.4 + 2.2 * alea()) * k);
    }
    /* la mer */
    var mer = g.createLinearGradient(0, H, 0, cote);
    mer.addColorStop(0, '#9cd3e0'); mer.addColorStop(0.035, '#4aa6cb'); mer.addColorStop(0.16, '#1c7db8'); mer.addColorStop(0.5, '#0f5a97'); mer.addColorStop(1, '#0a3d72');
    g.fillStyle = mer; g.fillRect(0, H, cote, cote - H);
    for (i = 0; i < 1500; i++) {                                             /* clapot, puis reflets sous le soleil */
      u = alea(); y = H + (2 + 520 * u * u) * k; r = (y - H) / k;
      var eclat = i % 3 === 0; x = eclat ? sx + (alea() + alea() - 1) * (26 + r * 0.55) * k : alea() * cote;
      g.fillStyle = eclat ? 'rgba(255,244,206,' + (0.75 - min(0.55, r / 700)).toFixed(2) + ')' : i % 2 ? 'rgba(255,255,255,.13)' : 'rgba(6,50,98,.16)';
      g.fillRect(x, y, (3 + r * 0.075) * k * (0.6 + alea()), max(0.7, (0.6 + r * 0.008) * k));
    }
    /* deux îles boisées, un voilier et son sillage */
    [[0.36, 11, 120, 9], [0.45, 17, 74, 7]].forEach(function (q) {
      x = q[0] * cote; y = H + q[1] * k;
      g.fillStyle = 'rgba(240,226,190,.9)'; g.beginPath(); g.ellipse(x, y, q[2] / 2 * k, 2.6 * k, 0, 0, 7); g.fill();
      for (j = 0; j < 40; j++) { u = alea() * 2 - 1; g.fillStyle = j % 2 ? '#2f6b4d' : '#3d7f58'; g.beginPath(); g.ellipse(x + u * q[2] * 0.45 * k, y - 2 * k, 5 * k, (2 + q[3] * (1 - u * u) * (0.5 + 0.5 * alea())) * k, 0, 0, 7); g.fill(); }
    });
    [[0.57, 52, 1], [0.78, 34, 0.7], [0.29, 96, 1.6]].forEach(function (q) {
      x = q[0] * cote; y = H + q[1] * k; r = q[2] * k;
      g.fillStyle = 'rgba(255,255,255,.4)'; g.fillRect(x + 6 * r, y, 46 * r, 1.4 * r);
      g.fillStyle = '#fff'; g.beginPath(); g.moveTo(x, y); g.lineTo(x, y - 17 * r); g.lineTo(x + 10 * r, y - 1 * r); g.closePath(); g.fill();
      g.fillStyle = '#e8f1fa'; g.beginPath(); g.moveTo(x - 1.4 * r, y - 1 * r); g.lineTo(x - 1.4 * r, y - 14 * r); g.lineTo(x - 7 * r, y - 1 * r); g.closePath(); g.fill();
      g.fillStyle = '#28425f'; g.fillRect(x - 7 * r, y, 17 * r, 2 * r);
    });
    /* brume à l'horizon : les plans se fondent */
    r = g.createLinearGradient(0, H - 26 * k, 0, H + 22 * k);
    r.addColorStop(0, 'rgba(255,244,222,0)'); r.addColorStop(0.55, 'rgba(255,244,222,.42)'); r.addColorStop(1, 'rgba(255,244,222,0)');
    g.fillStyle = r; g.fillRect(0, H - 26 * k, cote, 48 * k);
  }

  /* chaque cible : direction, puis les consignes (inclinaison, inclinaison inversée s'il y a lieu, doigt) */
  var ETAPES = [
    { x: 1, y: 0, g: 'd', t: 'Penchez le téléphone à droite', s: 'Comme un volant\u00a0: l’avion penche avec lui.', dt: 'Glissez le doigt vers la droite', ds: 'L’avion penche et tourne.' },
    { x: -1, y: 0, g: 'g', t: 'Et maintenant, à gauche', s: 'L’horizon, lui, reste toujours bien droit.', dt: 'Et maintenant, vers la gauche', ds: 'Relâchez\u00a0: il se remet à plat.' },
    { x: 0, y: 1, g: 'h', t: 'Ramenez le haut du téléphone vers vous', s: 'Le nez se lève, l’avion monte.', dt: 'Glissez vers le haut de l’écran', ds: 'Le nez se lève, l’avion monte.' },
    { x: 0, y: -1, g: 'b', t: 'Repoussez-le vers l’avant', s: 'Le nez s’abaisse, l’avion descend.', dt: 'Glissez vers le bas de l’écran', ds: 'Le nez s’abaisse, l’avion descend.' }
  ];

  /*
   * L'écran du premier vol. Quatre anneaux en une dizaine de secondes : droite et gauche, puis haut et bas.
   * L'horizon tourne d'autant que le téléphone, en sens inverse : il reste horizontal pour de vrai, et l'avion, c'est le téléphone.
   * Rend 'incliner' (neutre repris à l'instant de l'appui sur « C'est parti ») ou 'doigt' (capteur débranché). Écran fermé entre-temps : 'ferme'.
   */
  function essai(ecran, n) {
    habille();
    var d = root.document, R = n.reglages || {}, cadre = ecran.el || ecran, L = 0, Hh = 0, MG = { h: 0, d: 0, b: 0, g: 0 };
    var gaucher = !!(R.gaucher || (GG.sim.reglages && GG.sim.reglages.gaucher)), mode = 'incliner', etape = -1, pris = 0, souci = null, fini_ = false, raf = 0, tp = -1, tPret = 0, tEt = 0;
    var S = { roulis: 0, tangage: 0, direction: 0, vivant: false, centre: false, brut: { roulis: 0, assiette: 0, tenue: 0 } };
    var px = 0, py = 0, vx = 0, vy = 0, bx = 0, by = 0, ra = 0, as = 0, or = 0, ot = 0, doigt = { id: null, x: 0, y: 0, r: 0, t: 0 }, P = { x: 0, y: 0 }, cx = 0, cy = 0, ampX = 0, ampY = 0, cote = 0, fleche = false, rend = null, retireTaille = null;

    var el = boite('sim-incl' + (gaucher ? ' gaucher' : ''), cadre);
    el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Prenez votre avion en main');
    var monde = boite('sim-incl-monde', el, 'canvas'), but = boite('sim-incl-pose sim-incl-but', el), avion = boite('sim-incl-pose sim-incl-avion', el), demi = 100;
    var vers = boite('sim-incl-pose sim-incl-vers', el);
    but.innerHTML = CIBLE; vers.innerHTML = '<i></i><i></i><i></i>'; avion.innerHTML = AVION;
    var haut = boite('sim-incl-haut', el), carte = boite('sim-incl-carte', haut), geste = boite('sim-incl-geste', carte), tx = boite('sim-incl-tx', carte), pas = boite('sim-incl-pas', carte);
    tx.setAttribute('aria-live', 'polite');
    pas.innerHTML = '<i>✓</i><i>✓</i><i>✓</i><i>✓</i>';
    var bas = boite('sim-incl-bas', el), bCentrer = bouton('Centrer', centre, bas), choix = boite('sim-incl-choix', bas), bGo = bouton('Passer', conclure, bas);
    var cIncl = segment('Incliner', '(conseillé)', 'incliner'), cDoigt = segment('Au doigt', '(sur l’écran)', 'doigt');

    function bouton(texte, f, parent, cls) {
      var b = boite('sim-incl-bt' + (cls ? ' ' + cls : ''), parent, 'button');
      b.type = 'button'; b.textContent = texte;
      b.addEventListener('click', function () { son('tap'); f(b); });
      return b;
    }
    function segment(a, b, m) {
      var x = boite('', choix, 'button');
      x.type = 'button'; x.innerHTML = a + '<small>' + b + '</small>';
      x.addEventListener('click', function () { son('toggle'); if (m !== mode) choisit(m); });
      return x;
    }
    function taille() {
      var l = ecran.l || cadre.clientWidth, h = ecran.h || cadre.clientHeight, a, q;
      if (!l || !h || (l === L && h === Hh)) return;
      L = l; Hh = h; MG = ecran.marges || MG;
      el.classList.toggle('mince', h < 400);
      a = (MG.h || 0) + (h < 400 ? 84 : 96); q = (MG.b || 0) + 70;
      cx = L / 2; cy = (a + h - q) / 2;
      ampX = min(L * 0.28, 270); ampY = max(40, (h - a - q) / 2 - 38);
      cote = Math.ceil(sqrt(L * L + h * h) * 1.34);
      peint(monde, cote, min(1.5, root.devicePixelRatio || 1));
      monde.style.width = monde.style.height = cote + 'px';
      a = avion.firstChild; q = Math.round(min(L * 0.3, h * 0.62)); demi = q / 2;
      a.style.width = q + 'px'; a.style.height = Math.round(q * 84 / 260) + 'px'; a.style.left = -q / 2 + 'px'; a.style.top = -Math.round(q * 52 / 260) + 'px';
    }
    function dit(petit, gros, sous) {
      tx.innerHTML = '';
      boite('', tx, 'small').textContent = petit; boite('', tx, 'b').textContent = gros; boite('', tx, 'span').textContent = sous;
      tx.classList.remove('neuf'); void tx.offsetWidth; tx.classList.add('neuf');
    }
    function pions() { for (var i = 0; i < 4; i++) pas.children[i].className = i < etape ? 'ok' : i === etape ? 'ici' : ''; }
    function vise(i) {
      var E = ETAPES[i], tact = mode === 'doigt', G = E, cl;
      etape = i; pris = 0; tEt = tp;
      if (!tact && R.inverse && E.y) G = ETAPES[E.y > 0 ? 3 : 2];                    /* tangage inversé : le geste contraire, le même effet */
      cl = 'sim-incl-geste ' + G.g;
      geste.className = cl; geste.innerHTML = tact ? DOIGT : TEL;
      dit(i < 2 ? 'À droite, à gauche' : 'En haut, en bas', tact ? E.dt : R.inverse && E.y > 0 ? 'Repoussez le haut du téléphone' : R.inverse && E.y < 0 ? 'Ramenez-le vers vous' : E.t, tact ? E.ds : E.s);
      bx = E.x * ampX; by = -E.y * ampY;
      but.classList.remove('pris'); but.classList.add('la');
      pions();
    }
    function bravo() {
      etape = 4; pions();
      geste.className = 'sim-incl-geste'; geste.innerHTML = mode === 'doigt' ? DOIGT : TEL;
      dit('Bravo', 'L’avion est à vous', mode === 'doigt' ? 'Glissez le doigt n’importe où\u00a0: il vous suit.' : 'Installez-vous bien, puis touchez «\u00a0C’est parti\u00a0».');
      bGo.textContent = 'C’est parti'; bGo.classList.add('go');
      son('success'); vibre('success');
    }
    function attend() {
      etape = -1; pions();
      geste.className = 'sim-incl-geste'; geste.innerHTML = TEL;
      dit('Prenez votre avion en main', 'Tenez le téléphone comme il vous plaît', 'Cette position deviendra le neutre.');
      but.classList.remove('la');
    }
    function centre() {
      if (mode === 'doigt') { px = py = vx = vy = 0; return; }
      n.centrer(); px = py = vx = vy = 0; vibre('light');
      bCentrer.textContent = 'Centré ✓';
      setTimeout(function () { bCentrer.textContent = 'Centrer'; }, 900);
    }
    function choisit(m) {
      var i = etape;
      mode = m; px = py = vx = vy = doigt.r = doigt.t = 0; doigt.id = null;
      cIncl.className = m === 'incliner' ? 'on' : ''; cDoigt.className = m === 'doigt' ? 'on' : '';
      cIncl.setAttribute('aria-pressed', String(m === 'incliner')); cDoigt.setAttribute('aria-pressed', String(m === 'doigt'));
      el.classList.toggle('doigt', m === 'doigt');
      bCentrer.style.visibility = m === 'doigt' ? 'hidden' : '';
      if (m === 'incliner') {
        if (!n.branche || !n.branche()) n.brancher(ecran);
        n.centrer();
        if (i >= 0 && i < 4) vise(i); else if (i === 4) bravo(); else attend();
      } else if (i === 4) bravo(); else vise(max(0, i));
    }
    /* le capteur ne dit rien : pourquoi, et comment faire */
    function panne() {
      if (souci) return;
      if (!MOD.raison) MOD.raison = possible() ? 'muet' : 'absent';                      /* l'appelant distingue ainsi un choix d'une panne */
      souci = boite('sim-incl-souci', el);
      var c = boite('', souci), refus = MOD.raison === 'refus', absent = MOD.raison === 'absent' || !possible(), h = boite('', c, 'h2'), p = boite('', c, 'p'), o, rang;
      h.textContent = refus ? 'L’inclinaison est bloquée' : absent ? 'Pas de capteur d’inclinaison ici' : 'Le téléphone ne dit pas comment vous le tenez';
      p.textContent = refus ? 'Le téléphone garde le refus en mémoire tant que GGgames reste ouvert. Pour piloter en inclinant\u00a0:' :
        absent ? 'Cet appareil ne sait pas dire comment il est penché. Au doigt, tout le jeu reste ouvert.' : 'L’accès au mouvement n’a pas été donné, ou le capteur dort. Touchez «\u00a0Réessayer\u00a0», puis «\u00a0Autoriser\u00a0». Sinon\u00a0:';
      if (!absent) {
        o = boite('', c, 'ol');
        ['Fermez complètement GGgames (balayez-le vers le haut).', 'Rouvrez-le et touchez «\u00a0Décoller\u00a0».', 'À la question du téléphone, touchez «\u00a0Autoriser\u00a0».'].forEach(function (s) { boite('', boite('', o, 'li'), 'span').textContent = s; });
      }
      rang = boite('rang', c);
      if (!absent) bouton('Réessayer', function () {
        demander().then(function (r) {                                              /* dans le geste : la question peut revenir */
          if (fini_) return;
          if (r === 'ok') { n.debrancher(); n.brancher(ecran); ote(); tPret = tp; choisit('incliner'); attend(); } else { ote(); panne(); }
        });
      }, rang);
      bouton('Jouer au doigt', function () { ote(); choisit('doigt'); }, rang, 'go');
    }
    function ote() { if (souci && souci.parentNode) souci.parentNode.removeChild(souci); souci = null; }

    function conclure() {
      if (fini_) return;
      if (mode === 'doigt') { n.debrancher(); termine('doigt'); return; }
      if (n.muet && n.muet()) { panne(); return; }
      n.centrer();
      termine('incliner');
    }
    function termine(r) {
      if (fini_) return;
      fini_ = true;
      cancelAnimationFrame(raf);
      if (retireTaille) retireTaille();
      el.classList.add('parti');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 320);
      rend(r);
    }

    /* le doigt : on glisse n'importe où dans le ciel */
    function ou(e) { if (ecran.point) return ecran.point(e, P); P.x = e.clientX; P.y = e.clientY; return P; }
    function lache(e) { if (doigt.id === e.pointerId) { doigt.id = null; doigt.r = doigt.t = 0; } }
    el.addEventListener('pointerdown', function (e) {
      if (mode !== 'doigt' || doigt.id !== null || (e.target.closest && e.target.closest('button'))) return;
      var p = ou(e); doigt.id = e.pointerId; doigt.x = p.x; doigt.y = p.y;
      try { el.setPointerCapture(e.pointerId); } catch (x) { /* souris simulée */ }
    });
    el.addEventListener('pointermove', function (e) {
      if (doigt.id !== e.pointerId) return;
      var p = ou(e); doigt.r = borne((p.x - doigt.x) / 70, -1, 1); doigt.t = borne((doigt.y - p.y) / 60, -1, 1);
    });
    el.addEventListener('pointerup', lache); el.addEventListener('pointercancel', lache);

    function image(ms) {
      raf = 0;
      if (fini_) return;
      if (el.isConnected === false || (ecran.ouvert && !ecran.ouvert())) { n.debrancher(); termine('ferme'); return; }
      raf = requestAnimationFrame(image);
      avance(ms / 1000);
    }
    function avance(t) {
      var dt = tp < 0 ? 0 : borne(t - tp, 0, 0.1), i, k, a, dist;
      if (tp < 0) tPret = t;
      tp = t;
      taille();
      if (!L) return;
      n.lire(null, S);
      if (mode === 'doigt') { k = 1 - Math.exp(-dt / 0.07); or += (doigt.r - or) * k; ot += (doigt.t - ot) * k; ra += (or * 34 - ra) * k; as += (ot * 9 - as) * k; }
      else {
        or = S.roulis; ot = S.tangage; ra = borne(S.brut.roulis, -80, 80); as = borne(S.brut.assiette, -20, 20) * (R.inverse ? -1 : 1);
        if (etape < 0 && !souci) {
          if (S.vivant && S.centre && t - tPret > 1.5) vise(0);
          else if (n.muet && n.muet() && t - tPret > 1.2) panne();
        } else if (etape >= 0 && etape < 4 && !souci && n.muet && n.muet(2)) panne();
        else if (souci && S.vivant) { ote(); MOD.raison = ''; if (etape < 0) tPret = t; }                                                                   /* le capteur s'est réveillé */
      }
      /* l'avion glisse vers où il penche ; près de l'anneau, un petit coup de pouce */
      i = etape >= 0 && etape < 4 && !pris; dist = sqrt((bx - px) * (bx - px) + (by - py) * (by - py));
      a = i && dist < 70 ? 1.6 : 0;
      k = 1 - Math.exp(-dt / 0.13);
      /* une chose à la fois : pendant « à droite, à gauche », la hauteur revient seule au milieu, et inversement */
      vx += (or * ampX * (etape === 2 || etape === 3 ? 0.6 : 2.5) + a * (bx - px) - (etape === 2 || etape === 3 ? 2.6 * px : 0) - vx) * k;
      vy += (-ot * ampY * (etape === 0 || etape === 1 ? 0.6 : 2.9) + a * (by - py) - (etape === 0 || etape === 1 ? 2.6 * py : 0) - vy) * k;
      px = borne(px + vx * dt, -ampX * 1.25, ampX * 1.25); py = borne(py + vy * dt, -ampY * 1.2, ampY * 1.2);
      if (i && t - tEt > 0.35 && dist < 26) {
        pris = t; but.classList.add('pris'); pas.children[etape].className = 'ok';
        son('coin'); vibre('medium');
      }
      if (pris && t - pris > 0.45) { pris = 0; if (etape < 3) vise(etape + 1); else { but.classList.remove('la'); bravo(); } }

      /* l'image : l'horizon reste vraiment horizontal */
      k = mode === 'doigt' ? 0.3 : 1;
      monde.style.transform = 'translate(' + (cx - px * 0.22).toFixed(1) + 'px,' + (cy + as * Hh * 0.0135 - py * 0.16 + Hh * 0.05).toFixed(1) + 'px) rotate(' + (-ra * k).toFixed(2) + 'deg) translate(-50%,-50%)';
      avion.style.transform = 'translate(' + (cx + px).toFixed(1) + 'px,' + (cy + py).toFixed(1) + 'px) rotate(' + (ra * (mode === 'doigt' ? 0.75 : 0.28)).toFixed(2) + 'deg)';
      but.style.transform = 'translate(' + (cx + bx).toFixed(1) + 'px,' + (cy + by).toFixed(1) + 'px) scale(' + (Hh < 400 ? 0.8 : 0.92) + ')';
      /* les trois chevrons : entre le bout de l'aile et l'anneau, tant qu'il y a la place */
      a = i && !pris && abs(bx - px) - demi > 92;
      if (a !== fleche) { fleche = a; vers.classList.toggle('la', a); }
      if (a) vers.style.transform = 'translate(' + (cx + px + (bx > px ? 1 : -1) * (demi + (abs(bx - px) - demi - 36) / 2)).toFixed(1) + 'px,' + (cy + by).toFixed(1) + 'px) scaleX(' + (bx > px ? 1 : -1) + ') translateX(-20px)';
    }

    pions(); taille();
    if (ecran.surTaille) retireTaille = ecran.surTaille(function () { if (!fini_) taille(); });
    if (!n.branche || !n.branche()) n.brancher(ecran);
    choisit('incliner');
    avance(maintenant());
    if (MOD.raison === 'refus' || MOD.raison === 'absent' || !possible()) panne();
    raf = requestAnimationFrame(image);
    return new Promise(function (f) { rend = f; });
  }

  /* Le petit point du vol : où en est la main par rapport au neutre. Posé en bas au centre ; ecran.hud ou tout autre parent. */
  function repere(ecran, parent) {
    habille();
    var el = boite('sim-incl-rep', parent || ecran.hud || ecran.el || ecran), p = boite('', el, 'i'), x0 = 1e9, y0 = 1e9, c0 = '';
    el.setAttribute('aria-hidden', 'true');
    return {
      el: el,
      maj: function (s) {
        var x = Math.round(s.roulis * 42) / 2, y = Math.round(-s.tangage * 28) / 2, f = max(abs(s.roulis), abs(s.tangage)), c = !s.vivant ? ' non' : f > 0.98 ? ' vif butee' : f > 0.02 ? ' vif' : '';
        if (x !== x0 || y !== y0) { x0 = x; y0 = y; p.style.transform = 'translate(' + x + 'px,' + y + 'px)'; }      /* rien à redessiner si rien n'a bougé */
        if (c !== c0) { c0 = c; el.className = 'sim-incl-rep' + c; }
      },
      visible: function (oui) { el.style.display = oui ? '' : 'none'; },
      detruire: function () { if (el.parentNode) el.parentNode.removeChild(el); }
    };
  }

  var MOD = {
    possible: possible, demander: demander, creer: creer, orienteur: orienteur, angleEcran: angleEcran, angleImage: angleImage, essai: essai, repere: repere,
    PROFILS: PROFILS, raison: '', _reponse: reponse, _haut: hautDe
  };
  GG.sim.inclinaison = MOD;
  if (typeof module !== 'undefined' && module.exports) module.exports = MOD;
})(typeof self !== 'undefined' ? self : globalThis);
