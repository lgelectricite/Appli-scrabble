/*
 * « Toute l’Europe » au menu de Ciel d’Azur, dans un vrai navigateur et au doigt (docs/EUROPE.md, § 5.10) : la première visite, le téléchargement
 * coupé puis repris, la carte, les trois gestes, la fiche d’un aéroport, la recherche, l’avion trop grand, l’approche à l’ILS, le vrai temps, le
 * réseau absent, le vol laissé en route, les réglages, l’appli qui change de version, un premier vol loin de chez nous. Chaque page est mesurée à trois tailles d’écran : rien ne
 * dépasse, tout se lit et se touche.
 *
 *   GG_URL=http://localhost:8707/index.html node tests/browser/test_avion_plan.js
 *
 * Le simulateur est remplacé par un témoin qui note la mission reçue, et le temps qu’il fait est fabriqué ici : aucun appel ne sort de la machine.
 * Il suffit de la base (data/europe/base.bin) ; sans les photos fines, la carte est plus floue, voilà tout. GG_CAPTURES=dossier garde les images.
 */
const path = require('path');
const { chromium } = require('playwright');
const ADRESSE = process.env.GG_URL || 'http://localhost:8642/index.html', CAPTURES = process.env.GG_CAPTURES || '', TAILLES = [[320, 568], [844, 390], [390, 844]];
let failures = 0;
function check(n, c, e) {
  if (c) console.log('  OK  ' + n);
  else { failures++; console.log('  FAIL ' + n + (e !== undefined ? ' -> ' + JSON.stringify(e) : '')); }
}
const attends = ms => new Promise(ok => setTimeout(ok, ms));

/* les vignettes des routes ont la forme de leur cadre : le téléphone tourné, elles se redessinent au lieu de s’étirer */
function vignettes() { return [...document.querySelectorAll('.azur .az-vig canvas')].every(c => c.width && Math.abs(c.width / c.height * c.clientHeight / c.clientWidth - 1) < .02); }
/* ce qui dépasse, se coupe, se lit mal ou se touche mal sur la page affichée */
function defauts() {
  const L = innerWidth, mal = [];
  if (document.documentElement.scrollWidth > L) mal.push('la page déborde de ' + (document.documentElement.scrollWidth - L));
  document.querySelectorAll('.azur *').forEach(e => {
    if (e.closest('svg, canvas, .az-toile, .az-vig')) return;
    const r = e.getBoundingClientRect(), s = getComputedStyle(e), glisse = e.closest('.az-chaps, .az-avions'), dit = e.textContent.trim().slice(0, 24);
    if (!r.width || !r.height || s.visibility === 'hidden') return;
    if (!glisse && (r.right > L + 1 || r.left < -1)) mal.push('dehors : ' + (e.className || e.tagName) + ' ' + dit);
    if (e.matches('button, input') && (r.height < 43.5 || r.width < 43.5)) mal.push('petite touche : ' + dit + ' ' + Math.round(r.width) + ' × ' + Math.round(r.height));
    if ([...e.childNodes].some(q => q.nodeType === 3 && q.textContent.trim()) && parseFloat(s.fontSize) < 14) mal.push('texte minuscule : ' + dit);
    if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth && s.display !== 'inline' && (s.overflowX === 'hidden' || e.matches('button')) && s.textOverflow !== 'ellipsis' && !e.matches('.az-plan-carte, .az-planc-im, .az-invite-im, .az-av')) mal.push('mot coupé : ' + dit);
  });
  if (!vignettes()) mal.push('vignette étirée');
  document.querySelectorAll('.azur .az-bas-tx.non').forEach(e => {      // la raison d’un refus se lit sans chercher : entière à l’écran, sur un fond plein
    const r = e.getBoundingClientRect(); if (r.top < 0 || r.bottom > innerHeight || !/^rgb\(/.test(getComputedStyle(e).backgroundColor)) mal.push('raison cachée ou brouillée : ' + e.textContent.slice(0, 24));
  });
  return [...new Set(mal)].slice(0, 8);
}

(async () => {
  const debut = Date.now(), chezNous = new URL(ADRESSE).origin, dehors = [], europe = [], azur = [], ciels = [], gestes = [];
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, hasTouch: true, isMobile: true, serviceWorkers: 'block' }), p = await ctx.newPage();
  p.setDefaultTimeout(60000);
  p.on('pageerror', e => { failures++; console.log('  FAIL JS : ' + e.message); });
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|n’est plus dans la carte/.test(m.text())) { failures++; console.log('  FAIL console : ' + m.text().slice(0, 300)); } });
  p.on('request', r => { const u = r.url(); if (/\/data\/europe\//.test(u)) europe.push(u); else if (/\/data\/cote-azur\//.test(u)) azur.push(u.split('/cote-azur/')[1]); else if (/^(https?|wss?):/.test(u) && u.indexOf(chezNous) !== 0 && !/open-meteo\.com/.test(u)) dehors.push(u.slice(0, 120)); });
  /* l’iPhone n’accepte sa question d’inclinaison que dans le geste même : on note si elle part pendant le clic, et pas après une attente */
  await ctx.addInitScript(() => { window.QUESTIONS = []; if (window.DeviceOrientationEvent) window.DeviceOrientationEvent.requestPermission = () => { window.QUESTIONS.push(!!window.event && window.event.type === 'click' && window.event.isTrusted); return Promise.resolve('granted'); }; });
  /* au nord il fait frais et le vent vient de l’ouest, au sud il fait chaud */
  await p.route(/open-meteo\.com/, r => {
    const lat = +/latitude=([\d.-]+)/.exec(r.request().url())[1], nord = lat > 47; ciels.push(lat);
    return r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify({ current: { time: '2026-06-22T18:45', temperature_2m: nord ? 12.2 : 24.3, relative_humidity_2m: 58, precipitation: 0, weather_code: 2, cloud_cover: 40, wind_speed_10m: nord ? 9 : 4, wind_direction_10m: nord ? 265 : 110, wind_gusts_10m: nord ? 12 : 5 }, hourly: { visibility: [30000], cloud_cover_low: [30], cloud_cover_mid: [10], cloud_cover_high: [0], freezing_level_height: [3600] } }) });
  });

  /* ---------- outils ---------- */
  const texte = s => p.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText.replace(/\s+/g, ' ').trim() : ''; }, s || '.azur');
  const dit = (s, re) => p.waitForFunction(q => { const e = document.querySelector(q[0]); return !!e && new RegExp(q[1], 'i').test(e.innerText.replace(/\s+/g, ' ')); }, [s, re.source], { timeout: 20000 }).then(() => true, () => false);
  const onglet = v => p.click('.az-onglets [data-v="' + v + '"]');
  const libre = (c, v) => p.click('[data-a="libre"][data-c="' + c + '"][data-v="' + v + '"]');
  const lis = () => p.evaluate(() => JSON.parse(localStorage.getItem('gg-avion') || '{}'));
  const entre = async () => { await p.waitForFunction(() => window.GG && GG.sim && GG.sim.charge); await p.waitForSelector('.game-tile[data-g="avion"], .azur'); if (!await p.locator('.azur').count()) await p.click('.game-tile[data-g="avion"]'); await p.waitForSelector('.az-onglets, .az-plan'); };
  /* un vrai doigt, là où la carte montre cet aéroport. Elle les fait paraître peu à peu : on attend de le voir, comme le joueur */
  const doigt = async id => {
    await p.waitForFunction(id => GG.byId.avion._plan.E.carte._aeros().some(e => e.a.id === id), id);
    const q = await p.evaluate(id => {
      const b = document.querySelector('.az-toile canvas').getBoundingClientRect(), v = GG.byId.avion._plan.E.carte.vue(), a = GG.sim.europe.charge.prete().aeroport(id);
      return [b.left + b.width / 2 + (a.x - v.x) / v.mpp, b.top + b.height / 2 + (a.z - v.z) / v.mpp];
    }, id);
    await p.touchscreen.tap(q[0], q[1]);
  };
  /* les épingles du plan, 42 pixels de haut et 34 de large, tiennent sur la carte, sous la consigne et à gauche des boutons */
  const epingles = () => p.evaluate(() => {
    const M = GG.byId.avion, B = GG.sim.europe.charge.prete(), q = M._vue().prog.libre.plan, z = document.querySelector('.az-toile'), v = M._plan.E.carte.vue(), c = document.querySelector('.az-consigne'), haut = c.offsetHeight ? c.offsetTop + c.offsetHeight : 0;
    return [q.debut === 'approche' ? '' : q.de, q.vers].filter(Boolean).map(id => { const a = B.aeroport(id); return [id, Math.round(z.clientWidth / 2 + (a.x - v.x) / v.mpp), Math.round(z.clientHeight / 2 + (a.z - v.z) / v.mpp)]; })
      .filter(e => e[1] < 17 || e[1] > z.clientWidth - 71 || e[2] - 42 < haut || e[2] > z.clientHeight).map(e => 'épingle coupée : ' + e.join(' '));
  });
  /* la carte qui s’ouvre est déjà à sa place, épingles comprises : tant qu’elle glisse, un doigt l’arrête, et l’aéroport touché ne compte pas */
  const enPlace = async () => {
    const vue = () => p.evaluate(() => { const v = GG.byId.avion._plan.E.carte.vue(); return [v.x, v.z, v.mpp].map(Math.round).join(' '); }), a = await vue(); await attends(300); const b = await vue();
    return a !== b ? ['elle glisse : ' + a + ' puis ' + b] : ((await lis()).libre || {}).plan ? await epingles() : [];
  };
  /* le nom et les touches de la fiche qui ne sont pas entiers entre le haut de la page et la barre du bas */
  const cachees = () => p.evaluate(() => { const b = document.querySelector('.az-bas').getBoundingClientRect().top; return [...document.querySelectorAll('.az-aero h3, .az-aero-b button')].filter(e => { const r = e.getBoundingClientRect(); return r.top < 0 || r.bottom > b + 1; }).map(e => e.innerText.trim()); });
  /* la vignette du plan : combien de pixels des deux bouts de la route, le vert et l’orange, au-dessus du titre, et combien dessous */
  const bouts = () => p.evaluate(() => {
    const z = document.querySelector('.az-planc-im'), c = z.querySelector('canvas'), t = z.querySelector('.az-tete-tx').offsetTop * c.height / z.clientHeight, d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, r = [0, 0], pres = (i, a, b, e) => Math.abs(d[i] - a) + Math.abs(d[i + 1] - b) + Math.abs(d[i + 2] - e) < 9;
    for (let i = 0; i < d.length; i += 4) if (pres(i, 47, 214, 123) || pres(i, 255, 122, 47)) r[i / 4 / c.width < t ? 0 : 1]++;
    return r;
  });
  /* la page affichée, aux trois tailles : on retrouve la première en partant */
  const mesure = async (nom, route) => {
    for (const [l, h] of TAILLES) {
      await p.setViewportSize({ width: l, height: h }); await attends(route ? 1200 : 250); await p.waitForFunction(vignettes, null, { timeout: 5000 }).catch(() => null);
      const mal = (await p.evaluate('(() => { ' + vignettes + '\n return (' + defauts + ')(); })()')).concat(route ? await epingles() : []);
      if (mal.length) { mesure.mal++; check(nom + ' à ' + l + ' × ' + h, false, mal); }
      if (CAPTURES) await p.screenshot({ path: path.join(CAPTURES, 'plan-' + nom.replace(/[^a-zà-ÿ]+/gi, '-') + '-' + l + 'x' + h + '.png') });
      mesure.n++;
    }
  };
  mesure.n = mesure.mal = 0;
  /* touche, attend que le témoin ait reçu la mission, puis que le menu soit revenu */
  const vole = async s => {
    const n = await p.evaluate(() => { window.QUESTIONS = []; return window.LANCES.length; });
    await p.click(s); await p.waitForFunction(n => window.LANCES.length > n, n); await p.waitForFunction(() => !document.getElementById('sim-plein')); await attends(150);
    gestes.push([s, await p.evaluate(() => window.LANCES[window.LANCES.length - 1].accord)].concat(await p.evaluate(() => window.QUESTIONS)));
    return p.evaluate(() => { const o = window.LANCES[window.LANCES.length - 1], m = o.mission, N = m.navigation; return { nom: m.nom, lieu: m.lieu, avion: m.avion, heure: m.heure, europe: m.europe, libre: m.libre, plan: m.plan, points: N && N.vol ? N.vol.points.length : 0, vent: m.meteo && m.meteo.vent, reprise: o.reprise }; });
  };

  /* ---------- la première visite ---------- */
  console.log('--- La première visite ---');
  await p.goto(ADRESSE); await entre(); await onglet('libre');
  await p.waitForSelector('[data-a="eu-prend"]');
  check('Vol libre s’ouvre sur l’Europe : plus rien à choisir entre elle et la Côte d’Azur, et rien n’est encore pris que son sommaire', !await p.locator('[data-c="ou"], [data-c="depart"]').count() && europe.every(u => /\/europe\.json/.test(u)), europe);
  await p.route(/\/data\/europe\/base\.bin/, r => r.abort());
  check('« Toute l’Europe » se télécharge une seule fois, et l’on sait combien elle pèse', /Télécharger l’Europe \d+(,\d)? Mo, une seule fois/.test(await texte('.az-invite')), await texte('.az-invite'));
  await mesure('invitation');
  await p.click('[data-a="eu-prend"]'); await p.waitForSelector('.az-invite .az-bas [role="alert"]');
  check('réseau coupé : c’est dit, et l’on peut réessayer', await texte('.az-invite .az-bas [role="alert"]').then(t => t.length > 20) && /Réessayer/.test(await texte('.az-invite .az-go')), await texte('.az-invite'));
  await mesure('réseau coupé');
  await p.unroute(/\/data\/europe\/base\.bin/);
  await p.click('[data-a="eu-prend"]'); await p.waitForSelector('.az-plan'); let place = await enPlace();
  check('la carte qui s’ouvre ne glisse pas : un doigt posé tout de suite compte', !place.length, place);
  check('téléchargée, la carte s’ouvre d’elle-même et dit quoi toucher', await dit('.az-consigne', /Touchez votre aéroport de départ/) && await p.locator('.az-toile canvas').isVisible(), await texte('.az-plan'));
  await mesure('carte');

  /* ---------- trois gestes ---------- */
  console.log('--- Trois gestes : départ, arrivée, décoller ---');
  await doigt('LFPG');
  check('un doigt sur Paris : c’est le départ, et l’on demande l’arrivée', await dit('.az-bout.de', /Paris CDG · piste \d\d/) && await dit('.az-consigne', /votre arrivée/), [await texte('.az-bouts'), await texte('.az-consigne')]);
  await doigt('LFMN');
  check('un doigt sur Nice : c’est l’arrivée, le vol est prêt', await dit('.az-bout.vers', /Nice NCE · piste \d\d/) && await dit('.az-bas', /Paris → Nice \d+ km · ≈ \d h \d\d Décoller/) && await texte('.az-consigne') === '', [await texte('.az-bouts'), await texte('.az-bas')]);
  const fiche = await p.evaluate(() => ({ bouts: [...document.querySelectorAll('.az-pistes .az-bt')].map(e => e.innerText.replace(/\s+/g, ' ').trim()), pistes: document.querySelectorAll('.az-pistes li').length, base: GG.sim.europe.charge.prete().pistes('LFMN').length }));
  check('la fiche de Nice : la ville, le pays, l’altitude, et toutes ses pistes, chacune avec sa longueur, son sol et son ILS aux deux bouts', /Nice.*France · \d+ m d’altitude/i.test(await texte('.az-aero')) && fiche.pistes === fiche.base && fiche.bouts.length === 2 * fiche.base && fiche.bouts.every(t => /^\d\d[LCR]? ILS/.test(t)) && /\d \d{3} m en dur/.test(await texte('.az-pistes')), [fiche, await texte('.az-aero')]);
  check('le résumé : distance, durée, carburant, temps qu’il fait', /📏 \d+ km ⏱️ ≈ \d h \d\d ⛽ [\d,]+ (kg|t)/.test(await texte('.az-resume')) && /vent/i.test(await texte('.az-quand')), await texte('.az-resume'));
  await mesure('plan', true);
  await p.setViewportSize({ width: 390, height: 797 }); await attends(1200); await doigt('LFLL'); await dit('.az-aero', /Lyon/); await attends(700); const sous = await cachees();
  check('la hauteur d’un iPhone : un autre aéroport touché montre ses quatre touches, au-dessus de la barre du bas', !sous.length && await p.locator('.az-aero-b button').count() === 4, sous); await p.setViewportSize({ width: 390, height: 844 }); await attends(300);
  await p.click('.az-bas [data-a="decoller"]'); await p.waitForSelector('[data-a="telecharger"]');
  check('le tout premier vol prend d’abord le simulateur, en une fois', /Avant le premier vol/.test(await texte('.az-prep')) && /Télécharger \(\d+(,\d)? Mo\)/.test(await texte('.az-prep')), await texte('.az-prep'));
  await mesure('avant le premier vol');
  await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="decoller"]', { timeout: 120000 });
  await p.evaluate(() => { window.LANCES = []; GG.sim.avionJeu.lancer = o => { window.LANCES.push(o); setTimeout(() => o.surFin({ issue: 'quitte', temps: 40 }), 60); }; });
  let o = await vole('[data-a="decoller"]');
  check('… puis c’est bien Paris → Nice qui décolle, avec sa route', o.europe && o.libre && o.nom === 'Paris → Nice' && o.plan.de === 'LFPG' && o.plan.vers === 'LFMN' && o.points > 1 && /^Paris, piste\s\d\d/.test(o.lieu) && o.reprise === null, o);
  check('au retour, Vol libre montre ce plan', await dit('.az-planc', /Votre plan de vol Paris → Nice/), await texte('.az-planc'));
  await p.evaluate(() => scrollTo(0, 0)); await mesure('vol libre');
  const ronds = []; for (const [l, h] of [[320, 568], [844, 390], [390, 844]]) { await p.setViewportSize({ width: l, height: h }); await attends(1500); ronds.push(await bouts()); }
  check('la route de la vignette se lit entière au-dessus du titre, à chaque taille', ronds.every(q => q[0] > 60 && !q[1]), ronds);

  /* ---------- les voyages, l’avion qu’il faut ---------- */
  console.log('--- Voyages tout prêts, avion trop grand ---');
  await p.click('.az-voyages [data-v="santorin"]'); await dit('.az-planc', /Athènes → Santorin/);
  o = await vole('.az-bas [data-a="decoller"]');
  check('un voyage tout prêt : une touche pour le choisir, une pour décoller, avec son avion et son heure', o.nom === 'Athènes → Santorin' && o.avion === 'comete' && o.heure === 18.75 && o.points > 1, o);
  await p.click('.az-voyages [data-v="lofoten"]'); await dit('.az-planc', /Narvik → Lofoten/); await p.click('.az-avions [data-v="zenith"]');
  check('avion trop grand : la raison, et l’avion qui convient sur la grande touche', await dit('.az-bas', /piste de [\d ]+ m, il en faut [\d ]+.* Prendre le Pélican/), await texte('.az-bas'));
  await mesure('avion trop grand');
  await p.click('.az-bas .az-go'); await dit('.az-bas', /Décoller/);
  check('une touche plus tard, on part', (await lis()).libre.avion === 'pelican' && (o = await vole('.az-bas [data-a="decoller"]')).avion === 'pelican' && o.plan.vers === 'ENLK', o);
  await p.click('.az-planc [data-a="plan-hasard"]'); await attends(200); const un = await texte('.az-planc-im'); let deux; await p.click('.az-planc [data-a="plan-hasard"]'); await attends(200); deux = await texte('.az-planc-im');
  check('« Au hasard » : un autre vol à chaque fois, pour l’avion choisi', un !== deux && / → /.test(deux) && (await lis()).libre.avion === 'pelican' && await p.locator('.az-bas [data-a="decoller"]').count() === 1, [un, deux]);

  await p.evaluate(() => { const M = GG.byId.avion; M._vue().prog.libre.avion = 'mistral'; M._plan.prend('de', 'LFLP'); M._plan.prend('vers', 'LTAI'); M._plan.action('plan-ferme'); });
  check('aucun avion ne va d’Annecy à Antalya : la grande touche propose le plus petit changement', await dit('.az-bas', /Trop loin.*Partir de Genève en Comète/), await texte('.az-bas'));
  await mesure('le plus petit changement'); await p.click('.az-bas .az-go');
  check('… et le vol est prêt', await dit('.az-planc', /Genève → Antalya/) && await dit('.az-bas', /Décoller/) && (await lis()).libre.avion === 'comete', await texte('.azur'));
  /* téléphone couché, la page en haut : le plan se lit et se change sans rien faire défiler. La grande touche, qui reste en bas, couvrait les chiffres, les deux boutons et d’abord les avertissements */
  const dessous = quoi => p.evaluate(quoi => { const g = document.querySelector('.az-bas .az-go').getBoundingClientRect(); return [...document.querySelectorAll(quoi)].filter(e => { const r = e.getBoundingClientRect(); return !r.width || r.top < 0 || r.bottom > g.top + 1 && r.left < g.right; }).map(e => e.innerText.trim()); }, quoi), couche = [], prevenu = [];
  const ecrans = async f => { for (const [l, h] of [[956, 440], [844, 390]]) { await p.setViewportSize({ width: l, height: h }); await p.evaluate(() => scrollTo(0, 0)); await attends(400); await f(); } await p.setViewportSize({ width: 390, height: 844 }); await attends(300); };
  await ecrans(async () => couche.push(...await dessous('.az-planc-im b, .az-planc .az-chiffres span, .az-planc-b button')));
  check('téléphone couché : la route, la distance, la durée, « Changer le plan » et « Au hasard » au-dessus de la grande touche', !couche.length && await p.locator('.az-planc .az-chiffres span').count() >= 2, couche);
  await p.evaluate(() => { const M = GG.byId.avion; M._plan.prend('de', 'LFMN'); M._plan.prend('vers', 'LIPB'); M._vue().prog.libre.plan.versP = '19'; M._plan.action('plan-ferme'); }); const averti = await dit('.az-planc .az-alertes', /posez-vous à la main.*Pilote automatique : choisissez la piste 01/);
  await ecrans(async () => prevenu.push(...await dessous('.az-planc-im b, .az-planc .az-alertes p:nth-child(-n+2)')));
  check('… et pour Bolzano, « posez-vous à la main » et la piste à choisir se lisent avant de décoller', averti && !prevenu.length, [await texte('.az-planc'), prevenu]);
  await p.evaluate(() => { const M = GG.byId.avion; M._plan.prend('de', 'LSGG'); M._plan.prend('vers', 'LTAI'); M._plan.action('plan-ferme'); }); await dit('.az-planc', /Genève → Antalya/);

  /* ---------- la recherche, la fiche, l’approche ---------- */
  console.log('--- Chercher une ville, se poser à l’ILS ---');
  const ouvre = async () => { await p.click('.az-planc-b [data-a="plan"]'); await p.waitForSelector('.az-plan'); return enPlace(); };
  place = await ouvre(); check('« Changer le plan » : la carte s’ouvre sur toute la route', !place.length, place);
  await p.click('[data-a="retour"]'); await p.click('.az-planc [data-a="plan-hasard"]'); await attends(200); deux = await texte('.az-planc-im');
  place = await ouvre(); check('un autre plan choisi hors de la page : elle s’ouvre sur la nouvelle route', !place.length, place);
  await p.evaluate(() => { GG.byId.avion._plan.E.carte.vue({ x: 2e6, z: 2e6, mpp: 900 }); document.querySelector('[data-a="plan-cadre"]').click(); }); await vole('.az-bas [data-a="decoller"]');
  place = await ouvre(); check('on décolle pendant qu’elle file vers la route : au retour, elle y est', !place.length, place);
  await p.click('[data-a="retour"]'); await p.setViewportSize({ width: 844, height: 390 }); await attends(300); place = await ouvre();
  check('le téléphone a tourné entre-temps : la carte se rouvre sur toute la route', !place.length, place); await p.click('[data-a="retour"]'); await p.setViewportSize({ width: 390, height: 844 }); await attends(300); await ouvre();
  await p.click('.az-cherche');
  check('le champ touché : des exemples, et la carte laisse la place aux réponses', await dit('.az-trouve', /Par exemple/) && !await p.locator('.az-toile canvas').isVisible(), await texte('.az-trouve'));
  await mesure('recherche');
  await p.keyboard.type('geneve', { delay: 20 });
  check('« geneve », sans accent : Genève d’abord', await dit('.az-trouve .az-res', /GVA Genève/), await texte('.az-trouve'));
  await p.fill('.az-cherche', 'monaco'); check('« monaco » n’a pas d’aéroport : on propose Nice', await dit('.az-trouve', /Monaco, aux alentours .*Nice/), await texte('.az-trouve'));
  await p.fill('.az-cherche', 'marseile'); check('« marseile » : on demande si c’est Marseille', await dit('.az-trouve', /Vouliez-vous dire Marseille.\? .*MRS/), await texte('.az-trouve'));
  await mesure('réponses');
  await p.fill('.az-cherche', 'egll'); check('un code de pilote : Londres', await dit('.az-trouve .az-res', /LHR Londres/), await texte('.az-trouve'));
  await p.keyboard.press('Enter');
  check('« Entrée » ouvre la fiche, sans toucher au plan', await dit('.az-aero', /Londres Heathrow.*Royaume-Uni/) && !await p.locator('.az-plan.cherche').count() && await texte('.az-planc-im, .az-bas').then(t => t.indexOf(deux.replace(/^Votre plan de vol /i, '')) >= 0), [await texte('.az-aero'), await texte('.az-bas'), deux]);
  await p.click('.az-avions [data-v="zenith"]'); await p.click('.az-aero [data-a="plan-ils"]');
  check('« M’y poser à l’ILS » : en finale, la fréquence est dite', await dit('.az-bas', /Commencer l’approche/) && /En finale, à \d+ km de la piste \d\d/.test(await texte('.az-debut')) && /Guidage ILS \d\d[LCR]? : 1\d\d,\d\d MHz, pente de 3°/.test(await texte('.az-pistes')), [await texte('.az-resume'), await texte('.az-pistes')]);
  await mesure('approche', true);
  o = await vole('.az-bas [data-a="decoller"]');
  check('… et le vol commence là', o.plan.debut === 'approche' && o.plan.vers === 'EGLL' && o.nom === 'Arrivée à Londres' && /^En approche, piste\s\d\d/.test(o.lieu), o);

  /* ---------- le vrai temps, le réseau absent ---------- */
  console.log('--- Le vrai temps, puis plus de réseau ---');
  await p.click('.az-voyages [data-v="montblanc"]'); await dit('.az-planc', /Nice → Genève/);
  check('le temps qu’il fait n’est demandé à personne tant qu’on ne le veut pas', !ciels.length, ciels);
  await libre('ciel', 'reelle'); await dit('.az-vrai', /24 °C.*(12|24) °C/);
  check('« Le vrai temps » : celui du départ et celui de l’arrivée, jamais celui du joueur', ciels.length === 2 && ciels.some(l => Math.abs(l - 43.66) < 0.1) && ciels.some(l => Math.abs(l - 46.24) < 0.1) && /À Nice .*À Genève/.test(await texte('.az-vrai')), [ciels, await texte('.az-vrai')]);
  await p.evaluate(() => document.querySelector('.az-vrai').scrollIntoView({ block: 'center' })); await mesure('le vrai temps');
  await ctx.setOffline(true); await p.evaluate(() => scrollTo(0, 0));
  await p.click('.az-planc-b [data-a="plan"]'); await p.waitForSelector('.az-plan'); await p.click('.az-inv');
  check('sans réseau, la carte s’ouvre et le plan se change encore', await dit('.az-bas', /Genève → Nice .*Décoller/) && await p.locator('.az-toile canvas').isVisible(), await texte('.az-bas'));
  check('… on dit ce qui manquera au paysage, plus rien à télécharger', await dit('.az-eu-poids', /Pas de réseau : il manque ≈ [\d,]+ (Mo|Ko) à cette route|est sur ce téléphone/) && !/Garder cette route/.test(await texte('.az-eu-poids')), await texte('.az-eu-poids'));
  o = await vole('.az-bas [data-a="decoller"]');
  check('… et l’on décolle quand même', o.plan.de === 'LSGG' && o.plan.vers === 'LFMN' && o.points > 1, o);
  await ctx.setOffline(false);

  /* ---------- le vol laissé en route, le bouton retour ---------- */
  console.log('--- Un vol laissé en route ---');
  await p.evaluate(() => { const m = window.LANCES[1].mission; localStorage.setItem('gg-avion-vol', JSON.stringify({ v: 1, quand: Date.now() - 5400000, cible: m, reste: 128000, temoin: 'intact' })); });
  await p.reload(); await entre(); await p.waitForSelector('.az-reprise');
  check('l’appli rouverte propose d’elle-même de reprendre le vol, et dit ce qu’il restait', /Athènes → Santorin Comète · il restait 128 km/.test(await texte('.az-reprise')), await texte('.az-reprise'));
  await mesure('vol à reprendre');
  await p.evaluate(() => GG.sim.charge.jeu('avion')); await p.evaluate(() => { window.LANCES = []; GG.sim.avionJeu.lancer = o => { window.LANCES.push(o); setTimeout(() => o.surFin({ issue: 'quitte', temps: 40 }), 60); }; });
  o = await vole('[data-a="reprend"]');
  check('« Reprendre ce vol » rend au simulateur ce qu’il avait noté', o.nom === 'Athènes → Santorin' && o.reprise && o.reprise.temoin === 'intact' && o.reprise.reste === 128000, o);
  await p.click('[data-a="oublie"]'); await p.waitForSelector('.az-reprise', { state: 'detached' });
  check('« L’oublier » : il ne revient plus', await p.evaluate(() => localStorage.getItem('gg-avion-vol')) === null);
  /* les données ont changé entre-temps : le simulateur oublie ce vol-là et dit pourquoi */
  await p.evaluate(() => {
    localStorage.setItem('gg-avion-vol', JSON.stringify({ v: 1, quand: Date.now() - 6e4, cible: window.LANCES[0].mission, reste: 90000 }));
    GG.sim.avionJeu.lancer = () => { localStorage.removeItem('gg-avion-vol'); return Promise.reject(new Error('Une piste de ce vol n’est plus dans la carte de l’Europe. Choisissez un autre plan de vol.')); };
  });
  await onglet('missions'); await onglet('libre'); await p.click('[data-a="reprend"]');
  check('un vol gardé qui ne peut plus se faire : la raison se lit, il n’est plus proposé, et l’on peut repartir', await dit('.az-bas', /Une piste de ce vol n’est plus dans la carte de l’Europe\. .*Décoller/) && !await p.locator('.az-reprise, #sim-plein').count(), await texte('.az-bas'));
  await mesure('vol refusé');
  await p.click('.az-planc-b [data-a="plan"]'); await p.waitForSelector('.az-plan'); await p.click('.az-bas [data-a="decoller"]');
  check('… de même depuis la page du plan, où l’on revient', await dit('.az-plan .az-bas', /Une piste de ce vol n’est plus dans la carte de l’Europe\. .*Décoller/) && await p.locator('.az-toile canvas').isVisible(), await texte('.azur'));
  await mesure('plan refusé', true);
  await p.click('.az-cherche'); await p.waitForSelector('.az-plan.cherche');
  const pas = []; for (let i = 0; i < 2; i++) { pas.push(await p.evaluate(() => GG.sim.retour() !== false)); await attends(150); pas.push(await p.evaluate(() => (document.querySelector('.az-plan.cherche') ? 'recherche' : document.querySelector('.az-plan') ? 'plan' : 'vol libre'))); }
  check('le bouton retour du téléphone ferme la recherche, puis la page', pas[1] === 'plan' && pas[3] === 'vol libre', pas);

  const carte = () => p.evaluate(() => !!GG.byId.avion._plan.E.carte), tenue = await carte(); await p.click('#btn-mini-menu'); await p.click('#btn-menu-quit'); await p.waitForSelector('.azur', { state: 'hidden' });
  check('de retour à l’accueil de l’appli, la mémoire de la carte est rendue', tenue && !await carte());
  await p.click('.game-tile[data-g="avion"]'); await p.waitForSelector('.az-onglets');

  /* ---------- les réglages ---------- */
  console.log('--- L’Europe dans les réglages ---');
  await onglet('reglages');
  check('la place occupée, le plafond, tout garder, vider', await dit('.az-eu', /\d Mo sur ce téléphone.*80 Mo 150 Mo 300 Mo 600 Mo Garder toute l’Europe \(\d+ Mo\) Vider/), await texte('.az-eu'));
  await p.evaluate(() => document.querySelector('.az-eu').scrollIntoView({ block: 'center' })); await mesure('réglages');
  await p.click('[data-a="eu-vide"]'); check('« Vider » demande d’abord', await dit('.az-eu', /Effacer toute l’Europe de ce téléphone \? .*Effacer Non/), await texte('.az-eu'));
  await p.click('[data-a="eu-vide-oui"]'); check('… puis il ne reste rien', await dit('.az-eu', /Pas encore sur ce téléphone/), await texte('.az-eu'));
  /* l’Europe effacée, le réseau coupé, un vol à reprendre */
  const coince = async () => {
    await p.evaluate(() => localStorage.setItem('gg-avion-vol', JSON.stringify({ v: 1, quand: Date.now() - 6e4, cible: window.LANCES[0].mission, reste: 90000 })));
    await p.route(/\/data\/europe\/base\.bin/, r => r.abort()); await onglet('missions'); await onglet('libre'); await p.click('[data-a="reprend"]');
    const la = await dit('.az-reprise .az-bas-tx.non', /Internet|connexion|réseau/); await p.unroute(/\/data\/europe\/base\.bin/); return la;
  };
  check('sans l’Europe ni réseau, le vol gardé ne peut pas reprendre : on dit pourquoi, et il attend toujours', await coince() && /Reprendre ce vol/.test(await texte('.az-reprise')) && !await p.locator('#sim-plein').count(), await texte('.azur'));
  await mesure('sans Europe ni réseau');
  await p.click('[data-a="oublie"]'); await p.waitForSelector('.az-reprise', { state: 'detached' });
  check('l’Europe se propose de nouveau, et le plan attend', await dit('.az-invite', /Votre plan « Athènes → Santorin » vous attend.*Télécharger l’Europe/) && !await p.locator('.az-bas-tx.non').count(), await texte('.az-invite'));
  await coince(); await p.click('[data-a="eu-prend"]'); await p.waitForSelector('.az-planc');
  check('le réseau revenu, elle se télécharge, et plus rien ne parle de panne', await p.locator('.az-reprise').count() === 1 && !await p.locator('.az-bas-tx.non').count() && await p.locator('.az-bas [data-a="decoller"]').count() === 1, await texte('.azur'));

  /* l’appli a changé de version pendant qu’on préparait son vol : la page se recharge avant de mêler les fichiers des deux, et l’on y revient */
  console.log('--- Une nouvelle version de l’appli ---');
  const recharge = async (s, vue, sel, re) => {
    await p.waitForSelector('.az-planc, .az-plan .az-bas [data-a="decoller"]'); await p.waitForFunction(() => GG.sim.ecran && GG.sim.commandes);      // l’Europe dépliée, et ce que le menu prend d’avance : c’est le geste qui doit recharger, pas eux
    await p.evaluate(() => { window.AVANT = true; GG.versionNeuve = true; }); await p.click(s);
    const la = await p.waitForFunction(() => !window.AVANT && document.querySelector('.azur'), null, { timeout: 30000 }).then(() => true, () => false);
    return la && await dit(sel, re) && await p.evaluate(v => { const V = GG.byId.avion._vue(); return V.vue === v && V.onglet === 'libre' && !V.erreur && !document.getElementById('sim-plein'); }, vue);
  };
  await p.reload(); await entre();
  check('« Reprendre ce vol » : il est toujours là, à reprendre', await recharge('[data-a="reprend"]', 'accueil', '.az-reprise', /Athènes → Santorin.*il restait 90 km Reprendre ce vol/), await texte('.azur'));
  await p.click('[data-a="plan"]'); await p.waitForSelector('.az-plan .az-bas [data-a="decoller"]');
  check('« Décoller » : on retrouve la page du plan, prête à décoller', await recharge('.az-bas [data-a="decoller"]', 'plan', '.az-plan .az-bas', /Athènes → Santorin.*Décoller/), await texte('.azur'));

  /* un téléphone neuf, un premier vol qui ne passe pas chez nous */
  console.log('--- Un premier vol loin de la Côte d’Azur ---');
  await p.evaluate(async () => { localStorage.clear(); for (const c of await caches.keys()) await caches.delete(c); }); await p.reload(); await entre(); await onglet('libre'); await p.click('[data-a="eu-prend"]'); await p.waitForSelector('.az-plan'); await enPlace();
  await doigt('LFPG'); await dit('.az-bout.de', /Paris/); await doigt('EGLL'); await dit('.az-bas', /Paris → Londres .*Décoller/); azur.length = 0; await p.click('.az-bas [data-a="decoller"]'); await p.waitForSelector('[data-a="telecharger"]');
  check('Paris → Londres : on n’annonce que les avions et leurs postes', /Les avions et leurs postes de pilotage/.test(await texte('.az-prep')) && !/Côte d’Azur/.test(await texte('.az-prep')), await texte('.az-prep'));
  await mesure('avant un premier vol lointain'); await p.click('[data-a="telecharger"]'); await p.waitForSelector('[data-a="decoller"]', { timeout: 120000 });
  check('… et ni les photos ni les aéroports de la Côte d’Azur ne se font attendre', azur.length > 0 && !azur.some(u => /^(aero|sol)\/|^loin\.webp/.test(u)), azur);

  /* un téléphone neuf encore : « Tout garder hors ligne », puis plus de réseau du tout */
  console.log('--- « Tout garder hors ligne », puis le vol libre sans réseau ---');
  const neuf = async () => { await p.evaluate(async () => { localStorage.clear(); for (const c of await caches.keys()) await caches.delete(c); }); await p.reload(); await entre(); };
  const temoin = async garde => { await p.evaluate(() => GG.sim.charge.scripts(['avion-jeu'], 'avion')); await p.evaluate(garde => { window.LANCES = []; GG.sim.avionJeu.lancer = o => { window.LANCES.push(o); if (!garde) setTimeout(() => o.surFin({ issue: 'quitte', temps: 40 }), 60); }; }, !!garde); };
  await neuf(); await onglet('reglages'); check('la carte de l’Europe manque : c’est dit, elle est dans le poids annoncé, et rien n’est promis sans elle', await dit('.az-decor', /Le vol libre demande aussi la carte de l’Europe\. Tout garder hors ligne \(\d+ Mo\)/) && !/même sans réseau/.test(await texte('.az-decor')), await texte('.az-decor'));
  await p.click('.az-decor [data-a="tout"]'); check('tout est gardé : missions, urgences et vol libre', await p.waitForSelector('.az-decor .az-ok', { timeout: 120000 }).then(() => true, () => false) && /vol libre marchent même sans réseau/.test(await texte('.az-decor')), await texte('.az-decor'));
  await p.route(/\/data\//, r => r.abort()); await p.reload(); await entre(); await onglet('libre'); await p.waitForSelector('[data-a="voyage"][data-v="riviera"], .az-invite .az-bas');
  check('sans réseau, Vol libre s’ouvre', await p.locator('.az-planc').count() === 1 && !await p.locator('.az-invite').count(), await texte('.azur'));
  await p.click('[data-a="voyage"][data-v="riviera"]'); await temoin(); o = await vole('.az-bas [data-a="decoller"]'); check('… et l’on décolle, de Nice à Cannes', o.europe && o.libre && o.nom === 'Nice → Cannes', o);
  /* jamais prise, et pas de réseau : on ne parle pas d’un téléchargement que personne n’a demandé */
  await p.evaluate(() => caches.delete('gggames-europe-1')); await p.reload(); await entre(); await onglet('libre');
  check('sans la carte ni réseau : il faut Internet une première fois', await dit('.az-invite', /L’Europe n’est pas encore sur ce téléphone : il faut Internet une première fois\. Réessayer/), await texte('.azur')); await mesure('sans Europe, jamais prise');

  /* « Il se pose tout seul » pendant que l’Europe se télécharge : elle arrive derrière le vol, sans carte ni son */
  await p.unroute(/\/data\//); let lache; const retenue = new Promise(ok => { lache = ok; }); await p.route(/\/data\/europe\/base\.bin/, async r => { await retenue; await r.continue(); });
  await temoin(true); await p.click('[data-a="eu-prend"]'); await p.waitForSelector('[data-a="eu-stop"]'); await p.click('[data-a="demo"]'); await p.waitForFunction(() => window.LANCES.length === 1);
  await p.evaluate(() => { window.SONS = []; const j = GG.sfx.play; GG.sfx.play = function (n) { window.SONS.push(n); return j.apply(this, arguments); }; }); lache(); await p.waitForFunction(() => GG.sim.europe.charge.prete()); await attends(1500);
  o = await p.evaluate(() => ({ vue: GG.byId.avion._vue().vue, carte: !!GG.byId.avion._plan.E.carte, sons: window.SONS, toiles: document.querySelectorAll('.azur canvas').length })); check('l’Europe arrive pendant la démonstration : ni carte, ni son, ni mémoire prise derrière le vol', o.vue === 'accueil' && !o.carte && !o.sons.length && !o.toiles, o);
  await p.evaluate(() => window.LANCES[0].surFin({ issue: 'quitte', temps: 40 })); check('… et le menu la montre au retour', await dit('.az-planc', /Votre plan de vol Nice → Cannes/) && await p.locator('[data-a="voyage"]').count() > 5, await texte('.azur')); await p.unroute(/\/data\/europe\/base\.bin/);

  check('« Décoller », « Commencer l’approche », « Reprendre ce vol » : à chacun de ces ' + gestes.length + ' départs, la question de l’iPhone part pendant le geste, une fois, et la réponse suit le vol', gestes.length > 5 && gestes.every(g => g.length === 3 && g[1] === 'ok' && g[2] === true), gestes);
  check(mesure.n + ' pages mesurées, à trois tailles d’écran : rien ne dépasse, tout se lit et se touche', !mesure.mal, mesure.mal);
  check('aucun appel ne sort de la machine', !dehors.length, dehors.slice(0, 4));
  await browser.close();
  console.log('(' + Math.round((Date.now() - debut) / 1000) + ' s)');
  console.log(failures ? '\n' + failures + ' ÉCHEC(S)' : '\nLe plan de vol (navigateur) OK.');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error('FATAL', e); process.exit(1); });
