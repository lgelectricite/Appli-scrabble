/*
 * GGgames — jeux 3D : l’Europe entière (contrat : docs/EUROPE.md, § 3 à 5.1).
 *
 *   1. repère ; 2. la base (aéroports, pistes et leurs ILS, villes, sommets, index des tuiles) ; 3. familles de tuiles, hauteurs finales, détails d’aéroports ;
 *   4. le chargeur (réseau, téléphone, ouvrier de décodage) ; 5. le sol physique d’une partie.
 *   Ni THREE ni DOM au chargement : tout marche dans Node, images exceptées (tests/aide_europe.js ouvre une vraie Europe).
 *
 *   X, Z majuscules : mètres absolus (docs/EUROPE.md, § 1) ; x, z minuscules : locaux, absolus − origine.
 */
(function (root) {
  'use strict';
  var GG = root.GG = root.GG || {};
  GG.sim = GG.sim || {};
  var RAD = Math.PI / 180, DECALE = 4000000, DEMI = 128, CACHE = 'gggames-europe-1', DOSSIER = 'data/europe/';
  function outils() { return GG.sim.outils; }
  function borne(v, a, b) { return v < a ? a : v > b ? b : v; }
  function erreur(code, texte) { var e = new Error(texte); e.code = code; return e; }

  /* ================================================================== 1. repère : Lambert 93 prolongé (mêmes formules que outils/europe/sources.py) */
  var OX = 1038672, OZ = 6293480, AP = 1 / 298.257222101, EX = Math.sqrt(2 * AP - AP * AP);
  var NL = 0.7256077650532670, CL = 11754255.4260960, XS = 700000, YS = 12655612.0498760, L0 = 3;
  function versMonde(lon, lat) {
    var p = lat * RAD, s = EX * Math.sin(p), iso = Math.log(Math.tan(Math.PI / 4 + p / 2) * Math.pow((1 - s) / (1 + s), EX / 2));
    var r = CL * Math.exp(-NL * iso), g = NL * (lon - L0) * RAD;
    return { x: XS + r * Math.sin(g) - OX, z: OZ - (YS - r * Math.cos(g)) };
  }
  function versGeo(X, Z) {
    var dx = X + OX - XS, dy = YS - (OZ - Z), r = Math.sqrt(dx * dx + dy * dy), g = Math.atan2(dx, dy), iso = -Math.log(r / CL) / NL;
    var p = 2 * Math.atan(Math.exp(iso)) - Math.PI / 2, i, s;
    for (i = 0; i < 7; i++) { s = EX * Math.sin(p); p = 2 * Math.atan(Math.pow((1 + s) / (1 - s), EX / 2) * Math.exp(iso)) - Math.PI / 2; }
    return { lon: L0 + g / NL / RAD, lat: p / RAD };
  }
  function gamma(lon) { return NL * (lon - L0); }
  /* déclinaison magnétique approchée (2026) ; elle file vers l’ouest à l’approche de l’Islande */
  var DLON = [-30, -20, -10, 0, 10, 20, 30, 45], DVAL = [-8, -6, -1.5, 1, 4, 6.5, 8.5, 9];
  function declinaison(lon, lat) {
    var k = 0, l = borne(lon, -30, 45);
    while (k < 6 && l > DLON[k + 1]) k++;
    return DVAL[k] + (DVAL[k + 1] - DVAL[k]) * (l - DLON[k]) / (DLON[k + 1] - DLON[k]) + (lat - 48) * 0.03 * (lon + 10) / 20 - 0.025 * Math.max(0, lat - 55) * Math.max(0, -lon);
  }
  function dansZone(X, Z) { return Math.abs(X) <= 28672 && Math.abs(Z) <= 20480; }
  function nord(X, Z) { if (dansZone(X, Z)) return 0; var g = versGeo(X, Z); return gamma(g.lon) - declinaison(g.lon, g.lat); }

  /* ================================================================== 2. la base */
  /* les cinq pistes de la Côte d’Azur détaillée : celles de data/cote-azur/monde.json (un essai le vérifie) */
  var ZONE = {
    LFMN: [
      { id: 'nice-04r', aero: 'nice', noms: ['04R', '22L'], a: { x: 326, z: 1379, y: 2.8 }, b: { x: 2302.5, z: -825, y: 3.3 }, largeur: 45, longueur: 2960.4, cap: 41.89, surface: 'dur' },
      { id: 'nice-04l', aero: 'nice', noms: ['04L', '22R'], a: { x: 479.8, z: 743.8, y: 3.2 }, b: { x: 2137.5, z: -1102.8, y: 2.8 }, largeur: 45, longueur: 2481.5, cap: 41.91, surface: 'dur' }],
    LFMD: [
      { id: 'cannes-17', aero: 'cannes', noms: ['17', '35'], a: { x: -19515.5, z: 12798.9, y: 3.8 }, b: { x: -19313.9, z: 13917.8, y: 2.4 }, largeur: 45, longueur: 1136.9, cap: 169.79, surface: 'dur' },
      { id: 'cannes-04', aero: 'cannes', noms: ['04', '22'], a: { x: -19118.6, z: 13820, y: 2.2 }, b: { x: -18682.6, z: 13340, y: 2.9 }, largeur: 18, longueur: 648.5, cap: 42.25, surface: 'dur' }],
    'FR-0254': [
      { id: 'cipieres-07', aero: 'cipieres', noms: ['07', '25'], a: { x: -27958, z: -11838, y: 1111.2 }, b: { x: -27368, z: -12014, y: 1139.5 }, largeur: 30, longueur: 615.7, cap: 73.39, surface: 'herbe' }]
  };
  var SURFACES = ['dur', 'herbe', 'terre', 'neige'];
  /* aéroports fermés pour de bon dont les pistes se voient encore, et qui restent donc dans le relevé : Donetsk, Nicosie, Manston, Doncaster, Tripoli International, Séville Tablada ;
     et une piste du désert d’Irak que rien ne confirme */
  var FERMES = ' X4808E3773 X3515E3328 X5134E0135 X5348W0100 X3266E1315 X3735W0601 X3167E4245 ';
  var CARDINAUX = { East: 'Est', West: 'Ouest', North: 'Nord', South: 'Sud', Northeast: 'Nord-Est', Northwest: 'Nord-Ouest', Southeast: 'Sud-Est', Southwest: 'Sud-Ouest' };
  /* noms que l’on tape d’habitude (langue du pays, anglais, ancien nom, grande ville voisine) → la ville telle que la base la nomme */
  var USUELS = 'londres:london|rome:roma|florence:firenze,florenz|munich:munchen,muenchen,monaco di baviera|vienne:wien,vienna|prague:praha,prag|lisbonne:lisboa,lisbon|naples:napoli,neapel|venise:venezia,venice,venedig|' +
    'copenhague:kobenhavn,copenhagen,kopenhagen|varsovie:warszawa,warsaw,warschau|LGAV:athenes,athina,athens|LIMC LIML:milano,mailand|LIMF:turin,torino|genes:genova,genoa|bologne:bologna|EBBR:bruxelles,brussel,brussels|' +
    'anvers:antwerpen,antwerp|EBLG:liege,luik,luttich|cologne:koln,koeln,bonn|EDDF EDFH:francfort,frankfurt|hambourg:hamburg|dusseldorf:duesseldorf|dresde:dresden|nuremberg:nurnberg,nuernberg|breme:bremen|hanovre:hannover,hanover|' +
    'geneve:geneva,genf,ginevra|bale:basel,basle|zurich:zuerich,zurigo|sion:sitten|moscou:moskva,moscow|ULLI:saint petersbourg,sankt peterburg,petersbourg,leningrad|UKBB UKKK:kiev,kyiv|odessa:odesa|lviv:lvov,lwow,lemberg|' +
    'goteborg:gothenburg|EGPH:edimbourg,edinburgh|luxembourg:luxemburg|barcelone:barcelona|seville:sevilla|LEVC:valencia|saragosse:zaragoza,saragossa|LEPA:majorque,majorca,mallorca|LEMH:minorque,menorca|porto:oporto|' +
    'LPMA:madere,madeira|LPPD LPLA:acores,azores|EPKK:cracovie,krakow,krakau|gdansk:danzig|wroclaw:breslau|bratislava:pressburg|LROP:bucarest,bucuresti,bucharest,bukarest|sofia:sofija|belgrade:beograd,belgrad|LDZA:zagreb,agram|' +
    'split:spalato|LJLJ:ljubljana,laibach,lubiana|LWSK:skopje,skoplje|LATI:tirana,tirane|thessalonique:thessaloniki,salonique,saloniki|heraklion:iraklio|LGIR LGSA:crete,kriti|rhodes:rodos|LGKR:corfou,corfu|' +
    'LGSR:santorin,santorini,thira|istanbul:istamboul,constantinople|LTBJ:izmir,smyrne|LCLK:larnaka|LCLK LCEN:nicosie,nicosia|LCLK LCPH:chypre,cyprus|LMML:malte,malta,valletta|catane:catania|palerme:palermo|' +
    'LICC LICJ:sicile,sicilia|LIEE LIEO LIEA:sardaigne,sardegna|LFKJ LFKB LFKF LFKC:corse,corsica|pise:pisa|LIPX:verone,verona|LIME:bergame,bergamo|trevise:treviso|perouse:perugia|LIPY:ancone,ancona|LIPO:brescia|' +
    'salzbourg:salzburg|LFPG:roissy|alger:algiers|marrakech:marrakesh|HECA:cairo|beyrouth:beirut|tbilissi:tbilisi|erevan:yerevan|EGJB:guernesey,guernsey|chisinau:kichinev|kaliningrad:konigsberg|LECO:la corogne,coruna,a coruna|' +
    'LEAS:oviedo,asturies,asturias|LEST:saint jacques de compostelle,compostelle|xeres:jerez|grenade:granada|LEMI:murcie,murcia|gerone:girona,gerona|pampelune:pamplona|LESO:saint sebastien,san sebastian,donostia|' +
    'GCLP:las palmas,grande canarie|GCLP GCXO GCTS GCFV GCRR:canaries,canarias|ostende:oostende,ostend|augsbourg:augsburg|mayence:mainz|sarrebruck:saarbrucken|EDRT:treves,trier|EDSB:karlsruhe,baden baden|brunswick:braunschweig|' +
    'fribourg en brisgau:freiburg|EPRZ:rzeszow|LKMT:ostrava';
  function lignes(octets) { return octets && octets.length ? new TextDecoder('utf-8').decode(octets).split('\n') : []; }
  /* minuscules sans accents, pour chercher */
  var LETTRES = { 'ø': 'o', 'ł': 'l', 'đ': 'd', 'ß': 'ss', 'æ': 'ae', 'œ': 'oe', 'ı': 'i', 'þ': 'th', 'ð': 'd' };
  function simple(t) {
    t = String(t || '').toLowerCase();
    if (/[^\x00-\x7f]/.test(t)) {
      if (t.normalize) t = t.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
      t = t.replace(/[øłđßæœıþð]/g, function (c) { return LETTRES[c]; });
    }
    return t.replace(/[^a-z0-9]+/g, ' ').trim();
  }
  /* le lieu connu, quand ni le nom de l’aéroport ni sa commune ne le disent en français */
  var CONNUS = {
    UUBW: 'Moscou', UUDD: 'Moscou', ULLI: 'Saint-Pétersbourg', UKBB: 'Kiev', EDDF: 'Francfort', EDFH: 'Francfort-Hahn', EDXH: 'Heligoland', EDXW: 'Sylt', EGNS: 'Île de Man', EGNT: 'Newcastle', EGPO: 'Stornoway', EIKN: 'Knock',
    EGJB: 'Guernesey', BIKF: 'Keflavik', ENSO: 'Stord', ESKS: 'Sälen', ESMS: 'Malmö', ESNZ: 'Östersund', EEKE: 'Kuressaare', EETU: 'Tartu', EPKK: 'Cracovie', EPRZ: 'Rzeszów', LKKV: 'Karlovy Vary',
    LFAT: 'Le Touquet', LFFC: 'Mantes', LFGY: 'Saint-Dié', LFHP: 'Le Puy-en-Velay', LFHU: 'L’Alpe d’Huez', LFJL: 'Metz-Nancy', LFLH: 'Chalon-sur-Saône', LFMA: 'Aix-en-Provence', LFMC: 'Le Luc', LFMR: 'Barcelonnette',
    LFOK: 'Châlons-en-Champagne', LFQE: 'Étain', LFQK: 'Châlons-en-Champagne', LFSX: 'Luxeuil', LFTZ: 'Saint-Tropez', LECH: 'Castellón', LEAS: 'Oviedo', LEMH: 'Minorque', LEPA: 'Palma de Majorque',
    LEST: 'Saint-Jacques-de-Compostelle', LESU: 'La Seu d’Urgell', LEVT: 'Vitoria', GCLA: 'La Palma', GCLP: 'Grande Canarie', GCRR: 'Lanzarote', LPFR: 'Faro', LPLA: 'Terceira', LPPS: 'Porto Santo', LIME: 'Bergame', LIML: 'Milan',
    LIPO: 'Brescia', LIPY: 'Ancône', LIRA: 'Rome', LMML: 'Malte', LGBL: 'Volos', LGHI: 'Chios', LGKC: 'Cythère', LGKF: 'Céphalonie', LGKR: 'Corfou', LGLM: 'Lemnos', LGSA: 'La Canée', LGSR: 'Santorin', LGSY: 'Skyros',
    LTBJ: 'Izmir', LTDB: 'Adana', LTFE: 'Bodrum', UGSS: 'Soukhoumi', URMM: 'Mineralnye Vody', ULAA: 'Arkhangelsk', OITR: 'Ourmia', OEKK: 'Hafr Al Batin', HESX: 'Le Caire', HLLB: 'Benghazi', DTTJ: 'Djerba',
    DAAE: 'Béjaïa', DAAS: 'Sétif', DAAV: 'Jijel', DABC: 'Constantine', DABS: 'Tébessa', DAON: 'Tlemcen', DAOO: 'Oran', DAUA: 'Adrar', DAUG: 'Ghardaïa', DAUO: 'El Oued', GMFO: 'Oujda', GMMW: 'Nador', GMTA: 'Al Hoceïma', GMTN: 'Tétouan',
    HEIS: 'Ismaïlia', HE32: 'Mansourah', UMNB: 'Babrouïsk', UMMA: 'Baranavitchy', UMOO: 'Moguilev', UKDB: 'Berdiansk'
  };
  /* les villes et les repères de la carte dont la fiche donne un nom que l’on ne dit plus, coupé ou écrit autrement ; l’aéroport d’à côté porte le même */
  var SUR_CARTE = {
    'Résovie': 'Rzeszów', 'Brèche': 'Brescia', 'Coni': 'Cuneo', 'Castelló de la Plana': 'Castellón', 'Elx': 'Elche', 'Dort': 'Dordrecht', 'Mahiliow': 'Moguilev', 'Kamechli': 'Qamishli', 'Orumie': 'Ourmia', 'Ha’il': 'Hail',
    'Al-Nadjaf': 'Najaf', 'Al Qurayyat': 'Gurayat', 'Al Ismailiya': 'Ismaïlia', '10ème Ramadan': 'Dix-de-Ramadan', '10th of Ramadan City': 'Dix-de-Ramadan', 'Le quinze Mai': 'Quinze-Mai', 'Abou Kebir City': 'Abou Kebir', 'Abu Kabir': 'Abou Kebir',
    'Municipalité de Qaboune': 'Qaboune', 'District métropolitain de Barnsl': 'Barnsley', 'Cité de Westminster': 'Westminster', 'Cité de Londres': 'La City', 'Arroyo de la Miel-Benalmádena Co': 'Arroyo de la Miel',
    'Santa María de Guía de Gran Cana': 'Santa María de Guía', 'Villarcayo de Merindad de Castil': 'Villarcayo', 'Santu Giuanni Suèrgiu/San Giovan': 'San Giovanni Suergiu', 'นีนา': 'Nina',
    'Santu Antiogu/Sant’Antióccu/Sant': 'Sant’Antioco', 'Cim del Plà de Pujalts o Costa P': 'Cim del Plà de Pujalts', 'Torre del Telégranfo en Cabeza M': 'Torre del Telégrafo', 'Golyam name:Bogdan': 'Bogdan'
  };
  /* les aéroports dont le nom répète la ville dans une autre langue, ou se dit autrement chez nous */
  var TITRES = {
    ORBD: 'Balad', LFCI: 'Albi Le Séquestre', LFHO: 'Aubenas Ardèche Méridionale', LFHP: 'Le Puy-Loudes', LFHU: 'L’Alpe d’Huez', LFKC: 'Calvi Sainte-Catherine', LFLB: 'Chambéry Aix-les-Bains', LFLH: 'Chalon Champforgeuil', LFMA: 'Aix-Les Milles',
    LFMC: 'Le Luc-Le Cannet', LFNE: 'Salon-Eyguières', LFOK: 'Châlons Vatry', LFQE: 'Étain-Rouvres', LFRH: 'Lorient Bretagne Sud', LFTZ: 'Saint-Tropez La Môle', EBCI: 'Charleroi Bruxelles-Sud', LSZR: 'Saint-Gall Altenrhein', LGBL: 'Volos Nea Anchialos', EDXH: 'Heligoland',
    EDDB: 'Berlin Brandebourg', EDDF: 'Francfort', EDDK: 'Cologne-Bonn', EDDP: 'Leipzig-Halle', EDFH: 'Francfort-Hahn', EDFM: 'Mannheim', EDJA: 'Memmingen', EDNY: 'Friedrichshafen', ETMN: 'Cuxhaven Nordholz',
    EGAC: 'Belfast George Best', EGAE: 'Derry', EGHQ: 'Newquay Cornouailles', EGJB: 'Guernesey', EGNS: 'Île de Man', EGPO: 'Stornoway', EHKD: 'Le Helder De Kooy', EIKN: 'Knock', EKKA: 'Karup Midtjylland', ENAN: 'Andenes', ENBN: 'Brønnøysund',
    ENEV: 'Harstad-Narvik', ENSO: 'Stord', ESKS: 'Sälen', ESMS: 'Malmö Sturup', ESNV: 'Vilhelmina', ESNZ: 'Östersund', ESSL: 'Linköping', EEKE: 'Kuressaare', EETN: 'Tallinn Lennart Meri', EETU: 'Tartu',
    LEBL: 'Barcelone-El Prat', LEMD: 'Madrid-Barajas', LEAS: 'Oviedo Asturies', LEGR: 'Grenade-Jaén', LEMH: 'Minorque', LEMI: 'Murcie Corvera', LEPA: 'Palma de Majorque', LEST: 'Saint-Jacques-de-Compostelle', LESU: 'La Seu d’Urgell',
    LEXJ: 'Santander Seve Ballesteros', GCLP: 'Grande Canarie', GCRR: 'Lanzarote César Manrique', GCTS: 'Tenerife Sud', GCXO: 'Tenerife Nord', LPFR: 'Faro Gago Coutinho', LPVZ: 'Viseu Gonçalves Lobato',
    LIBC: 'Crotone Pythagore', LIBP: 'Pescara Abruzzes', LICT: 'Trapani-Birgi', LIML: 'Milan Linate', LIPO: 'Brescia Montichiari', LIPY: 'Ancône Falconara', LIRZ: 'Pérouse San Francesco d’Assisi', LMML: 'Malte',
    LGAL: 'Alexandroúpoli Démocrite', LGHI: 'Chios', LGIO: 'Ioánnina Pyrrhus', LGKA: 'Kastoria Aristote', LGKC: 'Cythère', LGKF: 'Céphalonie', LGKR: 'Corfou Ioannis Kapodistrias', LGKV: 'Kavala Alexandre le Grand',
    LGKZ: 'Kozani Filippos', LGLM: 'Lemnos', LGMK: 'Mykonos', LGNX: 'Naxos', LGPA: 'Paros', LGPZ: 'Preveza Aktion', LGSA: 'La Canée', LGSK: 'Skiathos', LGSR: 'Santorin', LGSY: 'Skyros', LGTS: 'Thessalonique Macédoine',
    LATI: 'Tirana Mère Teresa', LDSP: 'Split Saint-Jérôme', LWOH: 'Ohrid Saint-Paul', LYNI: 'Niš Constantin le Grand', LYPG: 'Podgorica Golubovci', LKCS: 'České Budějovice', LKKV: 'Karlovy Vary', LKMT: 'Ostrava Leoš Janáček',
    LKPR: 'Prague Václav Havel', EPBY: 'Bydgoszcz Ignacy Jan Paderewski', EPKK: 'Cracovie Jean-Paul II', EPRA: 'Varsovie Radom', EPSC: 'Szczecin-Goleniów', EPWR: 'Wroclaw Nicolas Copernic', LRCL: 'Cluj-Napoca Avram Iancu',
    LRTM: 'Târgu Mureș Transylvanie', LTAZ: 'Nevşehir Cappadoce', LTFE: 'Bodrum Milas', UMMS: 'Minsk', ULMM: 'Mourmansk', ULOO: 'Pskov', UUBI: 'Ivanovo Sud', UUDL: 'Iaroslavl', URMG: 'Grozny Akhmat Kadyrov',
    UGKO: 'Koutaïssi', UGMS: 'Mestia Reine Tamar', UGSB: 'Batoumi', UGSS: 'Soukhoumi Vladislav Ardzinba', OITR: 'Ourmia', ORBI: 'Bagdad', ORNI: 'Najaf', OJAI: 'Amman Reine Alia', OJAQ: 'Aqaba Roi Hussein', OETB: 'Tabouk',
    OEKK: 'Hafr Al Batin King Khaled', HECP: 'Nouveau Caire', HEMM: 'Marsa Matruh', DTNH: 'Enfidha-Hammamet', DABS: 'Tébessa Cheikh Larbi Tébessi', DAON: 'Tlemcen Messali El Hadj', DAUA: 'Adrar Touat', DAUG: 'Ghardaïa Noumérat',
    DAUO: 'El Oued Guemar', DAUZ: 'In Amenas', GMTA: 'Al Hoceïma Cherif Al Idrissi',
    HEIS: 'Ismaïlia', HE32: 'Mansourah', UMNB: 'Babrouïsk', UMMA: 'Baranavitchy', UMOO: 'Moguilev', UKDB: 'Berdiansk'
  };
  /*
   * Deux pistes d’un même terrain qui se croisent ou se touchent ont la même altitude là où elles se rencontrent. Les relevés de leurs bouts, eux, se contredisent
   * (0,4 m le plus souvent, 11 m au pire) : on retouche ces bouts le moins possible, les petites pistes plutôt que les grandes, et un croisement passe avant deux bouts qui
   * se frôlent. Une pente de plus de 20 % est une erreur de relevé.
   */
  function accorde(l) {
    var liens = [], i, j, c, r;
    function bout(p, t) { var u = t / p.longueur; return { x: p.a.x + (p.b.x - p.a.x) * u, z: p.a.z + (p.b.z - p.a.z) * u }; }
    function relie(p, t, q, u, croise) {
      var a = t / p.longueur, b = u / q.longueur, wp = 1 / (p.longueur * (p.surface === 'dur' ? 4 : 1)), wq = 1 / (q.longueur * (q.surface === 'dur' ? 4 : 1));
      liens.push({ croise: croise, p: p, q: q, a: a, b: b, wp: wp, wq: wq, n: wp * ((1 - a) * (1 - a) + a * a) + wq * ((1 - b) * (1 - b) + b * b) });
    }
    function rencontre(p, q) {
      var ux = (p.b.x - p.a.x) / p.longueur, uz = (p.b.z - p.a.z) / p.longueur, vx = (q.b.x - q.a.x) / q.longueur, vz = (q.b.z - q.a.z) / q.longueur, wx = q.a.x - p.a.x, wz = q.a.z - p.a.z, det = ux * vz - uz * vx, pres = (p.largeur + q.largeur) / 2 + 60, t, u;
      if (Math.abs(det) > 0.05) {
        t = (wx * vz - wz * vx) / det; u = (wx * uz - wz * ux) / det;
        if (t > -p.avant[0] && t < p.longueur + p.avant[1] && u > -q.avant[0] && u < q.longueur + q.avant[1]) relie(p, t, q, u, true);
      }
      function voisin(g, t, h, hx, hz, dit) {           // un bout de g tout près de h
        var o = bout(g, t), v = borne((o.x - h.a.x) * hx + (o.z - h.a.z) * hz, -h.avant[0], h.longueur + h.avant[1]), m = bout(h, v);
        if (Math.pow(o.x - m.x, 2) + Math.pow(o.z - m.z, 2) < pres * pres) dit(t, v);
      }
      function pq(t, v) { relie(p, t, q, v); }
      function qp(t, v) { relie(p, v, q, t); }
      voisin(p, -p.avant[0], q, vx, vz, pq); voisin(p, p.longueur + p.avant[1], q, vx, vz, pq); voisin(q, -q.avant[0], p, ux, uz, qp); voisin(q, q.longueur + q.avant[1], p, ux, uz, qp);
    }
    for (i = 0; i < l.length; i++) {
      r = l[i].b.y - l[i].a.y; c = 0.2 * l[i].longueur;
      if (Math.abs(r) > c) { r = (r - (r > 0 ? c : -c)) / 2; l[i].a.y += r; l[i].b.y -= r; }
      for (j = i + 1; j < l.length; j++) rencontre(l[i], l[j]);
    }
    function retouche(fois, croise) {
      for (var k = 0, pire = 1; k < fois && pire > 0.002; k++) for (i = 0, pire = 0; i < liens.length; i++) {
        c = liens[i]; if (croise && !c.croise) continue;
        r = c.p.a.y * (1 - c.a) + c.p.b.y * c.a - c.q.a.y * (1 - c.b) - c.q.b.y * c.b; pire = Math.max(pire, Math.abs(r)); r /= c.n;
        c.p.a.y -= r * c.wp * (1 - c.a); c.p.b.y -= r * c.wp * c.a; c.q.a.y += r * c.wq * (1 - c.b); c.q.b.y += r * c.wq * c.b;
      }
    }
    retouche(100, false); retouche(400, true);
  }
  function lireBase(tampon) {
    var p = outils().lirePaquet(tampon), B = { meta: p.meta, version: p.meta.version, limites: p.meta.limites }, L, i, k, f, A = B.aeroports = [], parId = {}, grille = {}, PAS = 65536;
    function gros(h, l, i) { return (h[i] * 65536 + l[i]) / 4 - DECALE; }
    function loin(t) { var s = new Float64Array(t.length), i; for (i = 0; i < s.length; i++) s[i] = t[i] * DEMI - DECALE; return s; }

    /* --- aéroports, rangés aussi par carrés de 65 km --- */
    L = lignes(p.atexte);
    for (i = 0, k = 0; i < L.length; i++) {
      f = L[i].split('\t');
      var a = { id: f[0], iata: f[1], nom: f[2], ville: f[3] || f[2], pays: f[4], x: gros(p.axh, p.axl, i), z: gros(p.azh, p.azl, i), genre: p.aq[i] & 3, zone: !!(p.aq[i] & 8), ligne: !!(p.aq[i] & 16),
        sur: p.as[i] * 50, detail: p.al[i] > 0, n: p.ap[i], rang: A.length, _p: k, _octets: p.al[i], _controle: p.ac[i] };
      if (ZONE[a.id]) a.n = ZONE[a.id].length;
      k += p.ap[i]; if (FERMES.indexOf(' ' + a.id + ' ') >= 0) continue;
      A.push(a); parId[a.id] = a;
      f = Math.floor(a.x / PAS) + '/' + Math.floor(a.z / PAS); (grille[f] = grille[f] || []).push(a);
    }
    B.aeroport = function (id) { return parId[id] || null; };
    function autour(X, Z, rayon, f) {
      var i, j, l, k, d;
      for (i = Math.floor((X - rayon) / PAS); i <= Math.floor((X + rayon) / PAS); i++) for (j = Math.floor((Z - rayon) / PAS); j <= Math.floor((Z + rayon) / PAS); j++) {
        l = grille[i + '/' + j]; if (!l) continue;
        for (k = 0; k < l.length; k++) { d = Math.sqrt(Math.pow(l[k].x - X, 2) + Math.pow(l[k].z - Z, 2)); if (d <= rayon) f(l[k], d); }
      }
    }
    B.pres = function (X, Z, rayon, max) {
      var r = [];
      autour(X, Z, rayon, function (a, d) { r.push({ a: a, d: d }); });
      r.sort(function (u, v) { return u.d - v.d; });
      return max && r.length > max ? r.slice(0, max) : r;
    };

    /* --- pistes : fabriquées à la demande, puis gardées ; partagées, à ne jamais modifier --- */
    var noms = lignes(p.ptexte), dePiste = {}, faites = {};
    function complete(q, a) {
      q.terrain = a.id; q.sur = a.sur;
      if (q.avant === undefined) q.avant = [0, 0];
      return q;
    }
    function pistes(a) {
      if (typeof a === 'string') a = parId[a];
      if (!a) return [];
      if (faites[a.id]) return faites[a.id];
      var l = [], j, k, m, q, dx, dz;
      if (ZONE[a.id]) for (j = 0; j < ZONE[a.id].length; j++) { q = {}; for (k in ZONE[a.id][j]) q[k] = ZONE[a.id][j][k]; q.a = { x: q.a.x, y: q.a.y, z: q.a.z }; q.b = { x: q.b.x, y: q.b.y, z: q.b.z }; dx = q.b.x - q.a.x; dz = q.b.z - q.a.z; q.longueur = Math.sqrt(dx * dx + dz * dz); q.balisee = q.surface === 'dur'; l.push(complete(q, a)); }          /* longueur : de bout en bout, comme les autres ; l’arrondi de la table affichait 649 m ici et 648 m là */
      else for (j = 0; j < a.n; j++) {
        k = a._p + j; m = noms[k].split('/');
        q = { id: a.id + '-' + m[0] + '-' + m[1], aero: a.id, noms: m, a: { x: a.x + p.pax[k] / 4, y: p.pya[k] / 10, z: a.z + p.paz[k] / 4 }, b: { x: a.x + p.pbx[k] / 4, y: p.pyb[k] / 10, z: a.z + p.pbz[k] / 4 },
          largeur: p.pl[k], surface: SURFACES[p.ps[k] & 3], balisee: !!(p.ps[k] & 8), avant: [p.pva[k], p.pvb[k]], pentes: [p.pga[k] / 10, p.pgb[k] / 10], portees: [p.pta[k] * 100, p.ptb[k] * 100] };
        dx = q.b.x - q.a.x; dz = q.b.z - q.a.z; q.longueur = Math.sqrt(dx * dx + dz * dz); q.cap = (Math.atan2(dx, -dz) / RAD + 360) % 360; q.papi = q.pentes;
        l.push(complete(q, a));
      }
      if (!ZONE[a.id]) accorde(l);
      for (j = 0; j < l.length; j++) dePiste[l[j].id] = l[j];
      return (faites[a.id] = l);
    }
    B.pistes = pistes;
    B.piste = function (id) {
      if (dePiste[id]) return dePiste[id];
      var k, m = /^(.+)-\d\d[LRCW]?-\d\d[LRCW]?$/.exec(id || '');
      if (m && parId[m[1]]) pistes(parId[m[1]]); else for (k in ZONE) pistes(k);
      return dePiste[id] || null;
    };
    B.pistesPres = function (X, Z, rayon, max) {
      var l = B.pres(X, Z, rayon), r = [], i, j, q;
      for (i = 0; i < l.length && r.length < (max || 160); i++) for (q = pistes(l[i].a), j = 0; j < q.length; j++) r.push(q[j]);
      return r;
    };

    /*
     * Les mêmes en chiffres à la file, dix par piste (voir fabriqueTuiles, bandes) : ce qui façonne le relief d’une tuile de niveau n. Le dernier dit si c’est elle que l’on verra de près : à l’un des
     * bouts de la piste, ou en son milieu, rien n’existe de plus fin (toujours 1 aux deux premiers niveaux ; aucune n’attend le septième). Sous une tuile large, des milliers : les autres y sont telles que
     * relevées, sans rien fabriquer.
     */
    B.bandesPres = function (X, Z, rayon, n) {
      var L = [], c = 2048 * Math.pow(2, n);
      function seule(x, z) { return B.tuile(n - 1, Math.floor(x / c), Math.floor(z / c)) !== 2; }
      function vue(x, z, u, v) { return n < 2 || n < 7 && (seule(x, z) || seule(u, v) || seule((x + u) / 2, (z + v) / 2)); }
      autour(X, Z, rayon, function (a) {
        var k, l = n < 5 || ZONE[a.id];
        for (k = a._p; !l && k < a._p + a.n; k++) l = vue(a.x + p.pax[k] / 4, a.z + p.paz[k] / 4, a.x + p.pbx[k] / 4, a.z + p.pbz[k] / 4);
        if (l) pistes(a).forEach(function (q) { L.push(q.a.x, q.a.z, q.a.y, q.b.x, q.b.z, q.b.y, q.largeur, q.avant[0], q.avant[1], vue(q.a.x, q.a.z, q.b.x, q.b.z) ? 1 : 0); });
        else for (k = a._p; k < a._p + a.n; k++) L.push(a.x + p.pax[k] / 4, a.z + p.paz[k] / 4, p.pya[k] / 10, a.x + p.pbx[k] / 4, a.z + p.pbz[k] / 4, p.pyb[k] / 10, p.pl[k], p.pva[k], p.pvb[k], 0);
      });
      return L;
    };

    /* --- recherche : code, ville, nom ; sans accents ni casse ; les grands d’abord --- */
    var mots = null, usuels = null;
    function autresNoms(t) {                             // ce que désigne un nom usuel, entier (2) ou commencé (1) : { ville ou identifiant: 1 | 2 }
      var o = {};
      if (!usuels) usuels = USUELS.split('|').map(function (l) { var k = l.indexOf(':'), c = l.slice(0, k); return { cibles: /^[A-Z]{4}( |$)/.test(c) ? c.split(' ') : [c], formes: l.slice(k + 1).split(',') }; });
      if (t.length > 2) usuels.forEach(function (u) {
        u.formes.forEach(function (f) { if (f.indexOf(t) === 0) u.cibles.forEach(function (c) { o[c] = Math.max(o[c] || 0, f === t ? 2 : 1); }); });
      });
      return o;
    }
    B.chercher = function (texte, max) {
      var t = simple(texte), r = [], i, m, s, a, o;
      if (!t) return r;
      if (!mots) mots = A.map(function (a) { return { id: simple(a.id), iata: simple(a.iata), ville: ' ' + simple(a.ville), lieu: ' ' + simple(B.lieu(a)), nom: ' ' + simple(a.nom) }; });
      o = autresNoms(t);
      for (i = 0; i < A.length; i++) {
        m = mots[i]; a = A[i]; s = 0;
        if (m.id === t || m.iata === t) s = 6;
        else if (o[a.id] || o[m.ville.slice(1)]) s = 3 + Math.max(o[a.id] || 0, o[m.ville.slice(1)] || 0);
        else if (m.ville === ' ' + t || m.lieu === ' ' + t) s = 5;
        else if (m.ville.indexOf(' ' + t) === 0 || m.lieu.indexOf(' ' + t) === 0) s = 4;
        else if (m.ville.indexOf(' ' + t) >= 0 || m.nom.indexOf(' ' + t) >= 0) s = 3;
        else if (m.id.indexOf(t) === 0) s = 2;
        else if (t.length > 2 && (m.ville.indexOf(t) >= 0 || m.nom.indexOf(t) >= 0)) s = 1;
        if (s) r.push([s * 10 + a.genre * 4 + (a.ligne ? 3 : 0) + (m.nom === ' ' + t ? 1 : 0), i]);
      }
      r.sort(function (u, v) { return v[0] - u[0] || u[1] - v[1]; });
      return r.slice(0, max || 8).map(function (q) { return A[q[1]]; });
    };

    /* --- la carte : villes, repères, pays, frontières --- */
    /* un lieu tel qu’on le dit : un seul nom quand la fiche en donne plusieurs (en Sardaigne, l’italien vient après le sarde), sans « mairie de » ni « ville de » dans la langue du pays */
    var MAIRIE = / (Belediyesi|İl Merkezi|İlçe Merkezi|linn)$/;
    function dit(t, x, z) {
      if (SUR_CARTE[t]) return SUR_CARTE[t];
      if (!/[\/,`‘\u202a-\u202e]| ou | $| (Belediyesi|Merkezi|linn)$/.test(t)) return t;
      var l = t.replace(/[`‘\u202a-\u202e]/g, '').split(/\/| ou |, /);
      return l[l.length > 1 && x > 0 && x < 300000 && z > 250000 && z < 600000 ? 1 : 0].replace(MAIRIE, '').trim();
    }
    function table(texte, x, z, champs) {                // champs : { nom: [les nombres du fichier, ce qu’on en tire] }
      var l = lignes(texte), X = loin(x), Z = loin(z), dits = {}, garde = [], r, k, j, t;
      function suite(v, f) { var s = new v.constructor(garde.length), k; for (k = 0; k < s.length; k++) s[k] = f(v[garde[k]]); return s; }
      function tel(q) { return q; }
      for (k = 0; k < l.length; k++) if ((t = dit(l[k], X[k], Z[k])) !== l[k]) { l[k] = t; dits[t] = []; }
      for (k = 0; k < l.length; k++) {                   // la ville et sa mairie, dans deux fiches et au même endroit : la première seule, la plus peuplée
        t = dits[l[k]] || [];
        for (j = 0; j < t.length && Math.abs(X[t[j]] - X[k]) + Math.abs(Z[t[j]] - Z[k]) > 20000; j++);
        if (j === t.length) { t.push(k); garde.push(k); }
      }
      r = { n: garde.length, nom: function (k) { return l[garde[k]]; }, x: suite(X, tel), z: suite(Z, tel) };
      for (k in champs) r[k] = suite(champs[k][0], champs[k][1] || tel);
      return r;
    }
    function bas(q) { return q & 7; }
    function haut(q) { return q >> 3; }
    var v0 = B.villes = table(p.vtexte, p.vx, p.vz, { rang: [p.vq, bas], capitale: [p.vq, haut] });
    /* --- le lieu que le joueur reconnaît : `ville` est la commune du terrain (Lyon Saint-Exupéry : Colombier-Saugnieu), et `nom` oublie parfois la ville (Charles de Gaulle) ---
       B.lieu(A) → 'Paris', 'Lyon', 'Milan' : points d’une route, messages, petits écrans ; B.titre(A) → 'Paris Charles de Gaulle', 'Lyon Saint-Exupéry' : l’aéroport en entier */
    var cites = null;
    function connue(t, A, rang) {                        // la ville de ce nom, jusqu’à ce rang, qui est à côté de l’aéroport ; une grande ville prête son nom de plus loin
      if (!cites) for (cites = {}, i = 0; i < v0.n; i++) { var k = simple(v0.nom(i)); (cites[k] = cites[k] || []).push(i); }
      var l = cites[t] || [], j, d;
      for (j = 0; j < l.length; j++) { d = v0.rang[l[j]] < 2 ? 120000 : 50000; if (v0.rang[l[j]] <= rang && Math.abs(v0.x[l[j]] - A.x) < d && Math.abs(v0.z[l[j]] - A.z) < d) return v0.nom(l[j]); }
      return '';
    }
    function cite(A) {                                   // la ville connue qui est dans le nom de l’aéroport, au début de préférence
      var m = simple(A.nom).split(' '), i, k, t, v;
      for (i = 0; i < m.length; i++) for (k = Math.min(m.length, i + 4); k > i; k--) { t = m.slice(i, k).join(' '); v = !i || t.length > 4 ? connue(t, A, 4) : ''; if (v) return v; }
      return '';
    }
    function net(t, A) {                                 // sans la ponctuation des fiches, ce qu’elles répètent ou mettent entre parenthèses, ni le « De » ou le « D’ » resté de « Aérodrome de… »
      var l = t.replace(/ \([^)]*\)?/g, '').replace(MAIRIE, '').split(/, | \/ | - /);
      t = l.filter(function (q, k) { return !k || (' ' + simple(l.slice(0, k).join(' ')) + ' ').indexOf(' ' + simple(q) + ' ') < 0; }).join(' ');
      if (/^(FR|ES|PT)$/.test(A.pays)) t = t.replace(/^(D’|De )(?=[^a-z])/, '');
      /* loin des îles Britanniques, l’anglais des fiches : un point cardinal se traduit, « Field », « Army » ou « Private » n’apprennent rien */
      if (!/^(GB|IE|IM|JE|GG|GI|MT)$/.test(A.pays)) t = t.replace(/(\S)( (Hellenic|Army|Navy|Naval|Flying|Emergency|Gas|Forest|Aerial|Agricultural|Aviation|Cropduster|Highway|Field|AFB|Heliport|Station|Private|Strip|New|(Air|Force|Fire|Firefighting)( Base)?))+$/, '$1').replace(/(^|[ -])((North|South)?(east|west)|East|West|North|South)(?![\wÀ-ž])/g, function (m, a, c) { return a + (CARDINAUX[c] || c); });
      if (A.pays === 'FR' && t.length > 4 && t === t.toUpperCase()) t = t.charAt(0) + t.slice(1).toLowerCase();
      return A.pays === 'FR' ? t.replace(/\bSt (?=[A-Z])/g, 'Saint-').replace(/\bSte (?=[A-Z])/g, 'Sainte-') : t;
    }
    function nomNet(A) {                                 // et avec l’article de la commune : « Havre-Octeville », c’est Le Havre
      var t = net(A.nom, A), a = /^(Le|La|Les) (\S+)/.exec(A.ville);
      return a && simple(t).split(' ')[0] === simple(a[2]).split(' ')[0] ? a[1] + ' ' + t : t;
    }
    B.lieu = function (A) {
      if (CONNUS[A.id]) return CONNUS[A.id];
      var c = net(dit(A.ville, A.x, A.z), A), v = simple(c), m = ' ' + simple(nomNet(A)) + ' ', ou = v ? m.indexOf(' ' + v + ' ') : -1;
      return ou > 0 && connue(m.slice(1, ou), A, 5) || (ou >= 0 ? c : cite(A) || connue(v, A, 4) || net(A.nom.split(/, | \/ | - /)[0], A));      // ou > 0 : « Valence-Chabeuil », c’est Valence
    };
    B.titre = function (A) {
      if (TITRES[A.id]) return TITRES[A.id];
      var l = B.lieu(A), t = nomNet(A), m = simple(l), k = m.split(' ')[0];
      return simple(t.slice(0, l.length)) === m ? l + t.slice(l.length) : (' ' + simple(t)).indexOf(' ' + (k.length > 3 && !/^sainte?$/.test(k) ? k : m)) >= 0 ? t : l + ' ' + t;
    };
    B.reperes = table(p.rtexte, p.rx, p.rz, { genre: [p.rg, bas], rang: [p.rg, haut], alt: [p.ra] });
    var pays = lignes(p.ctexte).map(function (l) { return l.split('\t'); }), dePays = {};
    pays.forEach(function (q) { dePays[q[0]] = q[1]; });
    B.pays = { n: pays.length, code: function (k) { return pays[k][0]; }, nom: function (k) { return pays[k][1]; }, x: loin(p.cx), z: loin(p.cz), rang: p.cr };
    B.nomPays = function (code) { return dePays[code] || ''; };
    var debut = new Uint32Array(p.bn.length + 1); for (i = 0; i < p.bn.length; i++) debut[i + 1] = debut[i] + p.bn[i];
    B.frontieres = { n: p.bn.length, debut: debut, x: loin(p.bx), z: loin(p.bz) };

    /* --- plus haut sommet le long d’une route : grille de 8 192 m --- */
    var S = p.meta.sommets;
    B.sommet = function (X0, Z0, X1, Z1, demi) {
      var dx = X1 - X0, dz = Z1 - Z0, l = Math.sqrt(dx * dx + dz * dz), n = Math.max(1, Math.ceil(l / 4096)), k, h = 0, i, j, i0, i1, j0, j1, v;
      demi = demi || 0;
      for (k = 0; k <= n; k++) {
        i0 = Math.max(0, Math.floor((X0 + dx * k / n - demi - S.x0) / S.cote)); i1 = Math.min(S.l - 1, Math.floor((X0 + dx * k / n + demi - S.x0) / S.cote));
        j0 = Math.max(0, Math.floor((Z0 + dz * k / n - demi - S.z0) / S.cote)); j1 = Math.min(S.h - 1, Math.floor((Z0 + dz * k / n + demi - S.z0) / S.cote));
        for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) { v = p.sm[j * S.l + i]; if (v > h) h = v; }
      }
      return h * S.pas;
    };

    /* --- index des familles de tuiles --- */
    var rang = {};
    for (i = 0; i < p.fn.length; i++) rang[p.fn[i] + '/' + p.fi[i] + '/' + p.fj[i]] = i;
    B.famille = function (n, i, j) {
      var k = rang[n + '/' + i + '/' + j]; if (k === undefined) return null;
      var e = p.fe[k];
      return { etats: [e & 3, (e >> 2) & 3, (e >> 4) & 3, e >> 6], octets: p.fl[k] + 65536 * p.fh[k], controle: p.fc[k] };
    };
    B.tuile = function (n, i, j) { var k = rang[(n + 1) + '/' + (i >> 1) + '/' + (j >> 1)]; return k === undefined ? 0 : (p.fe[k] >> (2 * ((i & 1) + 2 * (j & 1)))) & 3; };
    B.plusFine = function (X, Z) {
      for (var n = 9, r = -1; n >= 0; n--) { var c = 4096 * Math.pow(2, n); if (B.tuile(n, Math.floor(X / c), Math.floor(Z / c)) !== 2) break; r = n; }
      return r;
    };
    B.familles = { n: p.fn.length, niveau: p.fn, i: p.fi, j: p.fj };
    return B;
  }

  /* ================================================================== 3. familles de tuiles et détails d’aéroports */
  /* Tout ce que fait cette fonction se fait aussi dans l’ouvrier, qui en reçoit la source : elle ne se sert de rien d’autre que de son argument (GG.sim.outils). */
  function fabriqueTuiles(O) {
    function erreur(code, texte) { var e = new Error(texte); e.code = code; return e; }

    /* contrôle d’un fichier : son crc32, dont on garde 16 bits */
    var restes = null;
    function controle(u) {
      var c, i, k;
      if (!restes) for (restes = new Int32Array(256), i = 0; i < 256; i++) { for (c = i, k = 0; k < 8; k++) c = c & 1 ? c >>> 1 ^ 0xEDB88320 : c >>> 1; restes[i] = c; }
      for (c = -1, i = 0; i < u.length; i++) c = c >>> 8 ^ restes[(c ^ u[i]) & 255];
      return ~c & 65535;
    }

    /* l’inverse de serre() (outils/europe/tuile.py) : prédicteur du plan ; deux : valeurs de 16 bits */
    function desserre(octets, h, l, deux) {
      var n = h * l, b = O.degonfle(octets, deux ? 2 * n : n), v = deux ? new Uint16Array(n) : b, i, j, k, g;
      for (j = 0, k = 0; j < h; j++) for (i = 0, g = 0; i < l; i++, k++) {           // g : somme de la ligne ; plus la valeur du dessus
        g += deux ? b[k] + (b[n + k] << 8) : b[k];
        v[k] = g + (j ? v[k - l] : 0);
      }
      return v;
    }

    /*
     * Les quatre filles d’une famille : null (rien de plus fin), 'mer', ou la tuile brute { cle, n, i, j, C, x0, z0, mere, cote, octetsPhoto, typePhoto, relief: {points, base, pas, v} | null, eau, bati,
     * batiCote, bois, champs }, et les étapes qui la remplissent, à faire dans l’ordre : d’un trait dans l’ouvrier, par tranches ailleurs. sorte : 'photos', 'reliefs', ou tout ; masque : les seules filles voulues, un bit par fille
     * (les autres : null).
     */
    function ouvre(tampon, n, i, j, sorte, masque) {
      var u = new Uint8Array(tampon), etapes = [], m = n - 1, C = 4096 * Math.pow(2, m), d, t;
      if (u.length < 12 || u[0] !== 71 || u[1] !== 71 || u[2] !== 69 || u[3] !== 49) throw erreur('abime', 'Tuile illisible');
      d = 8 + new DataView(u.buffer, u.byteOffset, 8).getUint32(4, true);
      if (d > u.length) throw erreur('abime', 'Tuile incomplète');
      try { t = JSON.parse(new TextDecoder('utf-8').decode(u.subarray(8, d))); } catch (e) { throw erreur('abime', 'Tuile illisible'); }
      function part(q) { if (d + q[0] + q[1] > u.length) throw erreur('abime', 'Tuile incomplète'); return u.subarray(d + q[0], d + q[0] + q[1]); }
      return { etapes: etapes, filles: t.k.map(function (e, k) {
        if (!e.e || masque && !(masque >> k & 1)) return null;
        if (e.e === 1) return 'mer';
        var a = 2 * i + (k & 1), b = 2 * j + (k >> 1), r = { cle: m + '/' + a + '/' + b, n: m, i: a, j: b, C: C, x0: a * C, z0: b * C, mere: n + '/' + i + '/' + j, mer: false, cote: e.photo[2], octetsPhoto: part(e.photo), typePhoto: 'image/' + e.photo[3], relief: null, eau: null, bati: null, batiCote: 0, bois: null, champs: null };
        if (sorte === 'photos') return r;
        if (e.relief) etapes.push(function () { r.relief = { points: e.relief[2], base: e.relief[3], pas: e.relief[4], v: desserre(part(e.relief), e.relief[2], e.relief[2], true) }; });
        if (sorte === 'reliefs') return r;
        if (e.eau) etapes.push(function () { r.eau = desserre(part(e.eau), e.eau[2], e.eau[2]); });
        if (e.bati) etapes.push(function () { r.batiCote = e.bati[2]; r.bati = desserre(part(e.bati), e.bati[2], e.bati[2]); });
        if (e.bois) etapes.push(function () { r.bois = desserre(part(e.bois), e.bois[2], e.bois[2]); });
        if (e.champs) etapes.push(function () { r.champs = desserre(part(e.champs), e.champs[2], e.champs[2]); });
        return r;
      }) };
    }
    function lireFamille(tampon, n, i, j, o) {
      var f = ouvre(tampon, n, i, j, o && o.photos ? 'photos' : '');
      try { f.etapes.forEach(function (e) { e(); }); } catch (x) { throw x.code ? x : erreur('abime', String(x.message || x)); }
      return f.filles;
    }

    /* ---------- les hauteurs finales d’une tuile ---------- */
    /*
     * Un relief relu plus finement : courbe douce (Catmull-Rom) dans les deux sens, qui passe par les points d’origine. (u0, v0) : coin de la tuile dans la grille
     * d’origine ; k : mailles d’origine par maille d’arrivée. Sur un bord, le résultat ne dépend que des points du bord : deux voisines tombent d’accord.
     */
    function relis(src, u0, v0, k, np) {
      var n = src.points, v = src.v, H = new Float32Array(np * np), ligne = new Float32Array(np * n), poids = new Float32Array(np * 4), ou = new Int32Array(np * 4), i, j, q, s, a, f, o, p, y0, y1, de;
      function noyau(d0) {
        for (q = 0; q < np; q++) {
          s = d0 + q * k; a = Math.min(Math.floor(s), n - 2); f = s - a; p = q * 4;
          poids[p] = f * (-0.5 + f * (1 - 0.5 * f)); poids[p + 1] = 1 + f * f * (1.5 * f - 2.5); poids[p + 2] = f * (0.5 + f * (2 - 1.5 * f)); poids[p + 3] = f * f * (0.5 * f - 0.5);
          for (o = 0; o < 4; o++) ou[p + o] = Math.max(0, Math.min(n - 1, a - 1 + o));
        }
      }
      noyau(u0);
      y0 = Math.max(0, Math.floor(v0) - 1); y1 = Math.min(n - 1, Math.ceil(v0 + (np - 1) * k) + 2);
      for (j = y0; j <= y1; j++) for (i = 0, o = j * n; i < np; i++) { p = i * 4; ligne[j * np + i] = poids[p] * v[o + ou[p]] + poids[p + 1] * v[o + ou[p + 1]] + poids[p + 2] * v[o + ou[p + 2]] + poids[p + 3] * v[o + ou[p + 3]]; }
      noyau(v0);
      for (j = 0; j < np; j++) for (p = j * 4, i = 0, de = j * np; i < np; i++) H[de + i] = src.base + src.pas * (poids[p] * ligne[ou[p] * np + i] + poids[p + 1] * ligne[ou[p + 1] * np + i] + poids[p + 2] * ligne[ou[p + 2] * np + i] + poids[p + 3] * ligne[ou[p + 3] * np + i]);
      return H;
    }
    /* distance au rivage aux sommets du relief (coins des cases de `eau`), en C / 512 mètres, négative dans l’eau ; sur un bord, prolongée depuis les deux dernières cases, pour que deux voisines tombent d’accord */
    function rivage(eau, np) {
      var e = new Float32Array(np * np), c = 128 / (np - 1), i, j, a, b, fx, fz;
      for (j = 0; j < np; j++) for (b = Math.max(0, Math.min(126, j * c - 1)), fz = j * c - 0.5 - b, b *= 128, i = 0; i < np; i++) {
        a = Math.max(0, Math.min(126, i * c - 1)); fx = i * c - 0.5 - a;
        e[j * np + i] = (eau[b + a] * (1 - fx) + eau[b + a + 1] * fx) * (1 - fz) + (eau[b + a + 128] * (1 - fx) + eau[b + a + 129] * fx) * fz - 16;
      }
      return e;
    }
    /* L : [ax, az, ay, bx, bz, by, largeur, avant a, avant b, vue de près] par piste, à la file (absolu) → les mêmes, prêtes au calcul, avec leur rectangle élargi de `marge` */
    function bandes(L, marge) {
      var R = [], k, dx, dz, lg, ux, uz, d0, d1, m, r;
      for (k = 0; k < L.length; k += 10) {
        dx = L[k + 3] - L[k]; dz = L[k + 4] - L[k + 1]; lg = Math.sqrt(dx * dx + dz * dz); ux = dx / lg; uz = dz / lg; d0 = -L[k + 7] - marge; d1 = lg + L[k + 8] + marge; m = L[k + 6] / 2 + marge;
        r = { ax: L[k], az: L[k + 1], ay: L[k + 2], p: (L[k + 5] - L[k + 2]) / lg, ux: ux, uz: uz, demi: L[k + 6] / 2, s0: -L[k + 7], s1: lg + L[k + 8], vue: L[k + 9] };
        r.x0 = L[k] + Math.min(ux * d0, ux * d1) - Math.abs(uz) * m; r.x1 = L[k] + Math.max(ux * d0, ux * d1) + Math.abs(uz) * m;
        r.z0 = L[k + 1] + Math.min(uz * d0, uz * d1) - Math.abs(ux) * m; r.z1 = L[k + 1] + Math.max(uz * d0, uz * d1) + Math.abs(ux) * m;
        R.push(r);
      }
      return R;
    }
    /*
     * Le sol sous les pistes (docs/EUROPE.md, § 4) : plat en travers jusqu’à 90 m du bord, 60 m au-delà des bouts, puis raccordé au terrain sur 160 m. `coeur` : si près d’une
     * piste, un sommet est exactement sur son plan, si bien que tout triangle qui la touche y est aussi. Là où deux pistes se disputent un sommet, la plus basse l’emporte :
     * le sol ne passe jamais au-dessus d’une piste ; plus loin elles se partagent le terrain. À partir de 131 km de côté (mailles d’un kilomètre et plus), on se contente
     * d’abaisser les sommets les plus proches, sauf pour une piste que rien de plus fin ne montre (vue). Un sommet dans l’eau y reste, sauf sous la piste elle-même et, sur une maille large,
     * s’il porte une piste vue. Rend les sommets qu’une piste tient à son altitude (1 ; 2 : il était dans l’eau). `libre` : passe à 0 où elle a la main.
     */
    function aplanit(H, np, C, x0, z0, L, e, libre) {
      var pas = C / (np - 1), gros = C > 70000, coeur = Math.max(20, 1.42 * pas), cote = Math.max(90, coeur), bout = Math.max(60, coeur), fondu = Math.max(160, 2.5 * pas), R, i, j, q, r, o, i0, i1, j0, j1, X, Z, t, s, dl, db, ds, w, y, bas, som, pds, fort, vue, tient, tenu = null;
      R = bandes(L, gros ? coeur : bout + fondu + 90).filter(function (r) { return r.x1 >= x0 && r.x0 <= x0 + C && r.z1 >= z0 && r.z0 <= z0 + C; });
      if (!R.length) return null;
      /* un des six triangles d’un sommet (X, Z, depuis le bout a) touche-t-il la chaussée, à 20 m près ? L’hexagone qu’ils forment et elle : aucune droite ne les sépare */
      function touche(r, X, Z) {
        var h = (r.s1 - r.s0) / 2 + 20, l = r.demi + 20, m = (r.s0 + r.s1) / 2, x = X - r.ux * m, z = Z - r.uz * m, a = r.ux, b = r.uz, A = Math.abs(a), B = Math.abs(b), D = Math.abs(a - b), S = Math.abs(a + b);
        return Math.abs(x) < pas + h * A + l * B && Math.abs(z) < pas + h * B + l * A && Math.abs(x - z) < pas + h * D + l * S && Math.abs(x * a + z * b) < h + pas * Math.max(A, B, S) && Math.abs(z * a - x * b) < l + pas * Math.max(A, B, D);
      }
      i0 = j0 = np; i1 = j1 = 0;
      R.forEach(function (r) {
        r.i0 = Math.max(0, Math.ceil((r.x0 - x0) / pas)); r.i1 = Math.min(np - 1, Math.floor((r.x1 - x0) / pas)); r.j0 = Math.max(0, Math.ceil((r.z0 - z0) / pas)); r.j1 = Math.min(np - 1, Math.floor((r.z1 - z0) / pas));
        i0 = Math.min(i0, r.i0); i1 = Math.max(i1, r.i1); j0 = Math.min(j0, r.j0); j1 = Math.max(j1, r.j1);
      });
      for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) {
        o = j * np + i; bas = 1e9; som = pds = fort = vue = 0;
        for (q = 0; q < R.length; q++) {
          r = R[q]; if (i < r.i0 || i > r.i1 || j < r.j0 || j > r.j1) continue;
          X = x0 + i * pas - r.ax; Z = z0 + j * pas - r.az; t = X * r.ux + Z * r.uz; s = Math.abs(Z * r.ux - X * r.uz);
          dl = Math.max(s - r.demi, 0); db = Math.max(r.s0 - t, t - r.s1, 0); ds = Math.sqrt(dl * dl + db * db);       // distance au bord de la chaussée
          tient = ds <= coeur && touche(r, X, Z);
          if (e && e[o] < 0 && ds > 15 && !(tient && r.vue && pas > 100)) continue;
          y = r.ay + r.p * Math.max(r.s0 - 60 - coeur, Math.min(r.s1 + 60 + coeur, t));
          if (tient) { if (y < bas) bas = y; if (r.vue) vue = 1; continue; }
          if (gros) continue;
          dl = Math.max(s - r.demi - cote, 0); db = Math.max(db - bout, 0); w = Math.sqrt(dl * dl + db * db) / fondu;
          if (w >= 1) continue;
          w = 1 - w * w * (3 - 2 * w); if (w > fort) fort = w;
          ds = Math.max(1, ds - coeur + 1); w /= ds * ds; som += w * y; pds += w;
        }
        if (libre && (bas < 1e9 || pds)) libre[o] = 0;
        if (bas < 1e9) {
          if (gros && !vue) { H[o] = Math.min(H[o], bas); continue; }
          H[o] = bas;
          if (!tenu) tenu = new Uint8Array(np * np);
          tenu[o] = e && e[o] < 0 ? 2 : 1;
        } else if (pds) H[o] += (som / pds - H[o]) * fort;
      }
      return tenu;
    }
    /*
     * Une piste au bord de l’eau est sur un remblai : à moins de deux mailles du bord de la chaussée, les cases d’eau deviennent de la terre. Une tuile large (cases de 128 m et plus) n’en porte que
     * pour les pistes que rien de plus fin ne montre : sans lui, elles y pendraient au-dessus de l’eau. Le rivage y passe au plus près, à moins d’une case de la chaussée, et en arrondi : un îlot reste un îlot.
     */
    function remblai(eau, C, x0, z0, L) {
      var c = C / 128, fin = C < 10000, large = fin ? 1.42 * c + 0.71 * c : 0.71 * c + 15, R = bandes(L, fin ? large : large + 4 * c), i, j, X, Z, dl, db, t, v;
      R.forEach(function (r) {
        if (!r.vue) return;
        for (j = Math.max(0, Math.floor((r.z0 - z0) / c)); j <= Math.min(127, (r.z1 - z0) / c); j++) for (i = Math.max(0, Math.floor((r.x0 - x0) / c)); i <= Math.min(127, (r.x1 - x0) / c); i++) {
          if (eau[j * 128 + i] > 30) continue;
          X = x0 + (i + 0.5) * c - r.ax; Z = z0 + (j + 0.5) * c - r.az; t = X * r.ux + Z * r.uz;
          dl = Math.max(Math.abs(Z * r.ux - X * r.uz) - r.demi, 0); db = Math.max(r.s0 - t, t - r.s1, 0); v = large - Math.sqrt(dl * dl + db * db);
          if (v >= 0 || !fin) eau[j * 128 + i] = Math.max(eau[j * 128 + i], Math.min(30, 16 + Math.ceil(v * 512 / C)));
        }
      });
    }
    /*
     * De l’eau qui penche n’en est pas : l’ombre d’une paroi ou la glace grise d’un glacier passent pour de l’eau sur les images d’où vient la carte. On regarde chaque nappe d’un seul tenant, berges
     * comprises : ce qu’elle penche d’un bout à l’autre (la moyenne de ses pentes : celles des deux rives d’une rivière s’annulent), et ce que penchent ses seules cases d’eau, que le modèle d’altitude
     * aplatit dans un vrai lac. Les fausses, et leurs alentours, redeviennent de la terre. Plus bas que les glaciers, le doute profite aux rivières encaissées et aux petits lacs,
     * sauf si leurs cases d’eau elles-mêmes sont posées en pleine pente ; et partout à la trace d’une rivière qui passe chez la voisine, sauf en travers d’un versant raide.
     */
    function asseche(eau, H, np, C) {
      var file = new Int16Array(16384), nappe = new Uint8Array(16384), m = (np - 1) / 128, w = Math.max(1, m), l = 2 * w * C / (np - 1), fausse = false, d, f, o, i, j, k, q, u, v, a, gx, gz, sx, sz, ex, ez, n, bas, som, y, penche, eaux, bout;
      function voisines(suite) {                          // les cases voisines de o, pas encore rangées, à moins de `suite`
        for (j = Math.max(0, (o >> 7) - 1); j <= Math.min(127, (o >> 7) + 1); j++) for (i = Math.max(0, (o & 127) - 1); i <= Math.min(127, (o & 127) + 1); i++) { q = j << 7 | i; if (!nappe[q] && eau[q] <= suite) { nappe[q] = nappe[o]; file[f++] = q; } }
      }
      for (k = 0; k < 16384; k++) {
        if (nappe[k] || eau[k] > 19) continue;
        for (nappe[k] = 1, file[0] = k, d = 0, f = 1, n = sx = sz = ex = ez = som = 0, bas = 1e9, bout = false; d < f; d++) {
          o = file[d]; voisines(19); if (!((o & 127) % 127 && (o >> 7) % 127)) bout = true;
          u = Math.min(Math.floor((o & 127) * m), np - 1 - w); v = Math.min(Math.floor((o >> 7) * m), np - 1 - w); a = v * np + u; y = H[a];
          gx = (H[a + w] + H[a + w * np + w] - y - H[a + w * np]) / l; gz = (H[a + w * np] + H[a + w * np + w] - y - H[a + w]) / l;
          sx += gx; sz += gz; som += y; if (y < bas) bas = y;
          if (eau[o] < 16) { n++; ex += gx; ez += gz; }
        }
        penche = Math.sqrt(sx * sx + sz * sz) / f; eaux = n ? Math.sqrt(ex * ex + ez * ez) / n : 1; som /= f;
        if (bas < 30 || !n && bout && penche < 0.3 || eaux < (n > 3 ? 0.085 : 0.05) || penche <= (!n ? 0.25 - 0.19 * Math.min(1, Math.max(0, (som - 800) / 600)) : som < 1200 ? (n < 13 && eaux > 0.3 ? 0.2 : 0.5) : n > 7 ? 0.2 : 0.1)) continue;
        for (d = 0; d < f; d++) nappe[file[d]] = 2;
        fausse = true;
      }
      if (!fausse) return;
      /* chaque case des alentours suit la nappe la plus proche */
      for (k = f = 0; k < 16384; k++) if (nappe[k]) file[f++] = k;
      for (d = 0; d < f; d++) { o = file[d]; voisines(30); if (nappe[o] === 2) eau[o] = 31; }
    }
    /*
     * Un étang de quelques cases, que la maille n’a pas creusé, serait peint moitié sur l’eau, moitié sur la pente. Rend, pour chacun, les coins de ses cases d’eau et le niveau où les mettre : le plus
     * bas s’il est ramassé ; pas de niveau pour un bout de rivière, que `apaiser` descendra. Une rivière étroite qui ne fait que toucher le zéro de la carte, sans une case en dessous, n’en est pas un.
     * Les coins du bord de la tuile restent en place, la voisine a les mêmes. Un lac que le relief porte déjà n’y gagnerait rien, et une nappe qui penche trop garde sa pente.
     */
    function etangs(eau, H, np, C) {
      var file = new Int16Array(16384), vue = new Uint8Array(16384), seuil = 0.6 + 0.00024 * C, r = [], coins, bas, haut, hauts, creux, i0, i1, j0, j1, d, f, o, i, j, k, q, a;
      function coin(a) { var i = a % np; if (H[a] < bas) bas = H[a]; if (H[a] > haut) haut = H[a]; if (i && i < np - 1 && a > np && a < np * (np - 1)) coins.push(a); }
      for (k = 0; k < 16384; k++) {
        if (vue[k] || eau[k] > 16) continue;
        for (vue[k] = 1, file[0] = k, d = 0, f = 1, coins = [], bas = 1e9, creux = 16, haut = hauts = 0, i0 = j0 = 128, i1 = j1 = 0; d < f; d++) {
          o = file[d]; i = o & 127; j = o >> 7; a = j * np + i; if (eau[o] < creux) creux = eau[o];
          if (d < 41) { i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); coin(a); coin(a + 1); coin(a + np); coin(a + np + 1); }
          for (j = Math.max(0, (o >> 7) - 1); j <= Math.min(127, (o >> 7) + 1); j++) for (i = Math.max(0, (o & 127) - 1); i <= Math.min(127, (o & 127) + 1); i++) { q = j << 7 | i; if (!vue[q] && eau[q] <= 16) { vue[q] = 1; file[f++] = q; } }
        }
        if (f > 40 || bas < 4 || creux > 15) continue;
        for (d = 0; d < f; d++) { a = (file[d] >> 7) * np + (file[d] & 127); if (Math.max(H[a] + H[a + np + 1], H[a + 1] + H[a + np]) / 2 > bas + seuil) hauts++; }
        if (hauts > f / 5 && haut - bas < 0.3 * C / 128 * Math.sqrt(Math.pow(i1 - i0 + 1, 2) + Math.pow(j1 - j0 + 1, 2))) r.push({ coins: coins, y: Math.max(i1 - i0, j1 - j0) < 6 ? bas : 1e9 });
      }
      return r;
    }
    /*
     * Le lit d’une rivière plus étroite qu’une case, ou à peine plus large : la maille passe d’une rive à l’autre sans le voir, et l’eau s’arrêterait partout où elle passe au-dessus d’elle. Ajoute à
     * `r` les coins des cases qu’elle traverse, à descendre à son niveau : là où l’eau n’a que deux cases, et là où la carte, sans toucher zéro, garde un creux en V que le sol recoud jusqu’au
     * niveau 3 (« cote » d’europe-sol.js). Rend les hauteurs à ne pas dépasser (null : aucune). Le versant suit de moitié, sans paroi au ras de l’eau. Sur le bord de la tuile, la voisine doit
     * trouver la même chose de son côté : un sommet y descend vers le plus bas de ses deux voisins le long du bord, d’autant plus que la rivière franchit ce bord près de lui.
     */
    function lits(eau, H, np, C, r) {
      var coins = [], cible = null, plafond = C < 40000 ? 19 : 16, i, j, k, v, a, b, c, d, m, x, y;
      function large() { for (var q = Math.max(0, j - 2), u; q <= Math.min(127, j + 2); q++) for (u = Math.max(0, i - 2); u <= Math.min(127, i + 2); u++) if (eau[q << 7 | u] < 14) return true; return false; }
      /* p et q, les deux voisines dans un sens, r et s, dans l’autre ; f : à quelle distance. m : de combien la carte remonte des deux côtés, x : l’écart entre eux, y : ce qu’elle remonte devant et derrière */
      function sens(p, q, r, s, f) { var t = ((p + q) / 2 - v) * f; if (t > m) { m = t; x = Math.abs(p - q) * f; y = (Math.max(r, s) - v) * f; } }
      function vise(o, h) { if (!cible) { cible = new Float32Array(np * np); for (var q = 0; q < cible.length; q++) cible[q] = 1e9; } if (h < cible[o]) cible[o] = h; }
      function coin(u, w, bas) {                          // un coin de la case : à l’eau, et ses voisins descendent de la moitié de ce qu’il perd
        var o = w * np + u, h = (H[o] - bas) / 2, p, q;
        if (u % 128 && w % 128) coins.push(o);
        if (h > 1) for (q = Math.max(1, w - 1); q <= Math.min(127, w + 1); q++) for (p = Math.max(1, u - 1); p <= Math.min(127, u + 1); p++) vise(q * np + p, Math.max(bas, H[q * np + p] - h));
      }
      function bord(p, d, c, f) {                         // p : le premier sommet du bord ; d : d’un sommet au suivant ; c : la première case du bord ; f : d’elle à celle de derrière
        var q = d > 1 ? 128 : 1, n, h, bas, w;
        for (n = 1, p += d, c += q; n < 128; n++, p += d, c += q) {
          w = 0.75 * (eau[c] + eau[c - q]) - 0.25 * (eau[c + f] + eau[c + f - q]) - 16; if (w < 0 && eau[c] > 15 && eau[c - q] > 15) w = -w;
          h = H[p]; bas = Math.min(H[p - d], h, H[p + d]);
          if (w > 5.4 || bas < 4) continue;
          w = Math.max(0, w - 2.5) / 3; w = 1 - w * w * (3 - 2 * w); vise(p, h + (bas - h) * w);
          if (w === 1 && Math.min(H[p - d], H[p + d]) < bas + 0.04 * C / 128) coins.push(p);
        }
      }
      for (j = 0; j < 128; j++) for (i = 0; i < 128; i++) {
        k = j << 7 | i; v = eau[k]; if (v > plafond || v < 14) continue;
        a = i ? eau[k - 1] : 31; b = i < 127 ? eau[k + 1] : 31; c = j ? eau[k - 128] : 31; d = j < 127 ? eau[k + 128] : 31;
        if (v < 17) { if (large()) continue; }
        else if (i % 127 && j % 127) {
          m = -1; sens(a, b, c, d, 1); sens(c, d, a, b, 1); a = eau[k - 129]; b = eau[k + 129]; c = eau[k - 127]; d = eau[k + 127]; sens(a, b, c, d, 0.707); sens(c, d, a, b, 0.707);
          if (m < 0.8 || x > 4.5 || v + y > 19) continue;
        } else if (large()) continue;
        a = j * np + i; b = Math.min(H[a], H[a + 1], H[a + np], H[a + np + 1]); coin(i, j, b); coin(i + 1, j, b); coin(i, j + 1, b); coin(i + 1, j + 1, b);
      }
      bord(0, np, 0, 1); bord(128, np, 127, -1); bord(0, 1, 0, 128); bord(128 * np, 1, 127 * 128, -128);
      if (coins.length) r.push({ coins: coins, y: 1e9 });
      return cible;
    }
    /*
     * Le modèle d’altitude descend les fleuves par marches, et la carte de l’eau mord parfois sur une berge ou sur le remblai d’une piste : à l’écran, des murs d’eau. Là où l’eau penche, chaque
     * sommet prend le niveau le plus bas à quatre mailles à la ronde dans l’eau, puis le plus haut de ceux-là à deux mailles : les bosses s’en vont, une chute remonte à peine. Quatre moyennes en
     * font une pente douce, et la mer reste à 0. Les quatre bords d’abord, chacun le long de sa ligne et sans regarder dedans : la tuile voisine, qui a la même, en fait autant.
     */
    var calme = [new Float32Array(16641), new Float32Array(16641)];
    function apaiser(lac, H, e, np, pas) {
      var l = [[], [], [], [], []], penche = [], raide = 0.04 * pas, m = np - 1, a = calme[0], b = calme[1], x0 = np, x1 = 0, z0 = np, z1 = 0, i, j, o, u, v;      // l : les sommets d’eau douce de chaque bord (sans les coins), puis ceux du dedans
      function vaguer(l, dx, dz) {
        var tour, k, o, p, q, t, y, n;
        for (tour = 0; tour < 10; tour++, t = a, a = b, b = t) for (k = 0; k < l.length; k++) {
          o = l[k]; y = a[o]; n = 1;
          for (q = o - dz * np; q <= o + dz * np; q += np) for (p = q - dx; p <= q + dx; p++) if (e[p] < 0 && p !== o) { if (tour > 5) { y += a[p]; n++; } else if (tour < 4 ? a[p] < y : a[p] > y) y = a[p]; }
          b[o] = y / n;
        }
        for (k = 0; k < l.length; k++) { o = l[k]; b[o] = a[o]; if (a[o] < 0.8) { H[o] = 0; lac[o] = NaN; } else H[o] = lac[o] = a[o]; }
      }
      function pente(u) { penche[u] = true; if (u > 3) { x0 = Math.min(x0, i); x1 = Math.max(x1, i); z0 = Math.min(z0, j); z1 = Math.max(z1, j); } }
      for (o = j = 0; j < np; j++) for (i = 0; i < np; i++, o++) {
        if (e[o] >= 0) continue;
        a[o] = b[o] = H[o]; u = i % m ? 4 : i ? 1 : 0; v = j % m ? 4 : j ? 3 : 2;
        if (H[o] && Math.max(u, v) > 3) l[Math.min(u, v)].push(o);
        if (i < m && e[o + 1] < 0 && Math.abs(H[o + 1] - H[o]) > raide) pente(v);
        if (j < m && e[o + np] < 0 && Math.abs(H[o + np] - H[o]) > raide) pente(u);
      }
      if (!penche.length) return;
      for (i = 0; i < 4; i++) if (penche[i]) vaguer(l[i], i > 1 ? 1 : 0, i > 1 ? 0 : 1);
      /* dedans, seulement autour des pentes : un grand lac est déjà plat */
      if (penche[4]) vaguer(l[4].filter(function (o) { var i = o % np, j = (o - i) / np; return i >= x0 - 10 && i <= x1 + 10 && j >= z0 - 10 && j <= z1 + 10; }), 1, 1);
    }
    /*
     * Une eau pour laquelle il faut creuser le versant n’y est pas : l’ombre d’une paroi, un glacier, une rivière que la carte pose à flanc de montagne. Le relief y reste ce qu’il est (`vrai`), et
     * l’eau s’en va ; de même une eau perchée au-dessus de sa propre rive. Sans cela, des cratères à parois droites. Au bord de la tuile on creuse moins encore, et l’on ne regarde que
     * le long de ce bord : la voisine, qui n’a peut-être pas vu d’eau là, trouve la même hauteur.
     */
    function rends(H, vrai, lac, e, np, pas) {
      var m = np - 1, i, j, o, p, u, v, bord, y;
      function terre() { H[o] = vrai[o]; lac[o] = NaN; e[o] = 0.5; }
      for (o = j = 0; j < np; j++) for (i = 0; i < np; i++, o++) if (vrai[o] > 30 && Math.abs(vrai[o] - H[o]) > (i % m && j % m ? 25 + 0.4 * pas : 10 + 0.04 * pas)) terre();
      for (o = j = 0; j < np; j++) for (i = 0; i < np; i++, o++) {
        if (e[o] >= 0 || !(H[o] > 30)) continue;
        bord = !(i % m && j % m); y = H[o] - (bord ? 10 + 0.04 * pas : 12 + 0.2 * pas);
        for (v = Math.max(0, j - 1); v <= Math.min(m, j + 1); v++) for (u = Math.max(0, i - 1); u <= Math.min(m, i + 1); u++) {
          p = v * np + u; if (e[p] >= 0 && H[p] < y && (!bord || u === i && !(i % m) || v === j && !(j % m))) { terre(); u = v = np; }
        }
      }
    }
    /*
     * De la tuile brute à celle du contrat : h (hauteurs finales), points, pas, mini, maxi (de ce qui se voit : l’eau est à 0) ; lac : niveau de l’eau aux sommets d’un lac ou d’un fleuve et à leurs voisins, NaN
     * ailleurs (absent sans lac) ; tenu : les sommets qu’une piste tient à son altitude (absent sans piste). `ancetre` : {n, i, j, relief} de la plus proche ancêtre qui a un relief, pour une tuile qui n’en a pas ; `L` : les pistes, voir bandes().
     */
    function finir(r, ancetre, L) {
      var q = r.relief, np, H, e, c, i, j, k, o, n, v, y, creux, sec, plafond, bords = [], libre = null, cible = null, lac = null, tenu = null, vrai = null, bas = 1e9, haut = -1e9, fin = r.C < 70000;
      if (L.length && r.eau) remblai(r.eau, r.C, r.x0, r.z0, L);
      if (q && (q.points === 129 || !fin || !L.length && !(r.eau && r.C < 40000))) { np = q.points; n = np * np; H = new Float32Array(n); for (i = 0; i < n; i++) H[i] = q.base + q.v[i] * q.pas; }
      else if (q) { np = 129; H = relis(q, 0, 0, (q.points - 1) / 128, 129); }
      else if (ancetre) { np = 129; q = ancetre.relief; c = Math.pow(2, ancetre.n - r.n); k = (q.points - 1) / c; H = relis(q, (r.i - ancetre.i * c) * k, (r.j - ancetre.j * c) * k, k / 128, 129); }
      else { np = 65; H = new Float32Array(np * np); }
      if (r.eau) { asseche(r.eau, H, np, r.C); if (np === 129) { bords = etangs(r.eau, H, np, r.C); if (fin) cible = lits(r.eau, H, np, r.C, bords); } }
      n = np * np; e = r.eau ? rivage(r.eau, np) : null;
      if (L.length) { if (bords.length || cible) for (libre = new Uint8Array(n), i = 0; i < n; i++) libre[i] = 1; tenu = aplanit(H, np, r.C, r.x0, r.z0, L, e, libre); }
      if (e && np === 129) vrai = new Float32Array(H);
      bords.forEach(function (q) { q.coins.forEach(function (o) { if (!libre || libre[o]) { H[o] = Math.min(H[o], q.y); e[o] = Math.min(e[o], -0.25); } }); });          // pas au pied d’une piste
      if (cible) for (i = 0; i < n; i++) if (cible[i] < H[i] && (!libre || libre[i])) H[i] = cible[i];
      /* la terre ne descend pas sous 0,8 m, sauf où une piste la tient : son plan, prolongé au-delà d’un bout qui baisse, passe sous zéro, et l’y arrêter relèverait le sol au-dessus d’elle */
      if (!e) for (i = 0; i < n; i++) { if (!(H[i] >= 0.8) && !(tenu && tenu[i])) H[i] = 0.8; }
      else {
        if (tenu) for (i = 0; i < n; i++) if (tenu[i] > 1) e[i] = 1;
        for (i = 0; i < n; i++) {
          if (e[i] >= 0) { if (!(H[i] >= 0.8) && !(tenu && tenu[i])) H[i] = 0.8; }
          else if (!(H[i] >= 4)) H[i] = 0;
          else { if (!lac) for (lac = new Float32Array(n), k = 0; k < n; k++) lac[k] = NaN; lac[i] = H[i]; }
        }
        if (lac) { apaiser(lac, H, e, np, r.C / (np - 1)); if (vrai) rends(H, vrai, lac, e, np, r.C / (np - 1)); }
        /* le rivage : un sommet dans l’eau voisin de la terre descend sous le niveau de l’eau, de sorte que la surface coupe ce niveau là où est le vrai rivage
           (sauf un lac ou un fleuve au bord de la tuile : la voisine peut y voir la rive un rien plus loin) */
        plafond = 45 * Math.max(1, r.C / (np - 1) / 32); sec = new Float32Array(H);
        for (j = 0; j < np; j++) for (i = 0; i < np; i++) {
          o = j * np + i; if (e[o] >= 0) continue;
          for (y = sec[o], creux = 0, c = Math.max(0, j - 1); c <= Math.min(np - 1, j + 1); c++) for (k = Math.max(0, i - 1); k <= Math.min(np - 1, i + 1); k++) {
            v = c * np + k; if (e[v] < 0) continue;
            if (y > 0 && !(lac[v] < y) && !(tenu && tenu[v] && sec[v] < y)) lac[v] = y;          // un lac plus haut que la piste qui le borde ne la couvre pas
            if (sec[v] > y + 0.2) creux = Math.max(creux, (sec[v] - y) * -e[o] / Math.max(e[v], 0.25));
          }
          if (creux > 0 && (!y || i && j && i < np - 1 && j < np - 1)) H[o] = y - Math.min(plafond, Math.max(creux, 0.3));
        }
      }
      for (i = 0; i < n; i++) { if (H[i] < bas) bas = H[i]; if (H[i] > haut) haut = H[i]; }
      r.h = H; r.points = np; r.pas = r.C / (np - 1); r.mini = Math.max(0, bas); r.maxi = Math.max(0, haut); r.lac = lac; r.tenu = tenu; r.relief = null;
      return r;
    }
    /*
     * D’après la photo réduite à 128 × 128 (px : ses RVBA) : t.teinte, la couleur du sol tel qu’on le dessine (RVB 565) ; t.sombre, ce que chaque point a de plus sombre que ses alentours
     * (127 : comme eux), d’où vegetation() tire la lisière des bois.
     */
    var clair = null;
    /* un point de la photo, en RVB 565 ; à l’ombre le jour de la photo, il retrouve sa clarté et ses tons : le même calcul que jour(), dans le nuanceur d’europe-sol.js */
    function teinte(r, v, b) {
      var R, V, B, y, o, q, k, f, n, i;
      function vu(x, vers) { x = Math.max(0, x + (vers - x) * o); return 255 * (x < 0.0031308 ? 12.92 * x : 1.055 * Math.pow(x, 1 / 2.4) - 0.055); }
      if (b > r && b > 0.9 * v && v > 0.98 * r) {
        if (!clair) for (clair = new Float32Array(256), i = 0; i < 256; i++) clair[i] = i < 11 ? i / 3294.6 : Math.pow((i / 255 + 0.055) / 1.055, 2.4);
        R = clair[r]; V = clair[v]; B = clair[b]; y = 0.3 * R + 0.59 * V + 0.11 * B; q = (B + 0.002) / (R + 0.002);
        o = 0.9 * O.lisse(1.08, 1.36, q) * (1 - O.lisse(3, 4.5, q)) * O.lisse(0.88, 1.04, B / (V + 0.001)) * O.lisse(0.98, 1.08, (V + 0.002) / (R + 0.002));
        k = y * (2.1 - 1.1 * O.lisse(0.03, 0.5, y)); f = O.lisse(0.03, 0.1, y); n = O.lisse(0.14, 0.32, y);
        r = vu(R, k * ((0.90 + 0.18 * f) * (1 - n) + 0.99 * n)); v = vu(V, k * ((1.08 - 0.08 * f) * (1 - n) + n)); b = vu(B, k * ((0.64 + 0.22 * f) * (1 - n) + 1.03 * n));
      }
      return r >> 3 << 11 | v >> 2 << 5 | b >> 3;
    }
    function couleurs(t, px) {
      var n = 16384, c = t.teinte = new Uint16Array(n), s = t.sombre = new Uint8Array(n), l = new Float32Array(n), moy = new Float32Array(64), ec = new Float32Array(64), i, j, k, a, b, q, fx, fz, m, e;
      for (k = 0; k < n; k++) {
        c[k] = teinte(px[4 * k], px[4 * k + 1], px[4 * k + 2]);
        l[k] = 0.3 * px[4 * k] + 0.59 * px[4 * k + 1] + 0.11 * px[4 * k + 2]; b = (k >> 11 << 3) + ((k & 127) >> 4); moy[b] += l[k] / 256; ec[b] += l[k] * l[k] / 256;
      }
      for (b = 0; b < 64; b++) ec[b] = Math.max(5, Math.sqrt(Math.max(0, ec[b] - moy[b] * moy[b])));
      for (j = 0, k = 0; j < 128; j++) for (b = Math.max(0, Math.min(6, (j - 8) >> 4)), fz = Math.max(0, Math.min(1, (j - 7.5) / 16 - b)), i = 0; i < 128; i++, k++) {
        a = Math.max(0, Math.min(6, (i - 8) >> 4)); fx = Math.max(0, Math.min(1, (i - 7.5) / 16 - a)); q = b * 8 + a;
        m = (moy[q] * (1 - fx) + moy[q + 1] * fx) * (1 - fz) + (moy[q + 8] * (1 - fx) + moy[q + 9] * fx) * fz; e = (ec[q] * (1 - fx) + ec[q + 1] * fx) * (1 - fz) + (ec[q + 8] * (1 - fx) + ec[q + 9] * fx) * fz;
        s[k] = Math.max(0, Math.min(254, 127 + 90 * (m - l[k]) / e));
      }
    }

    /* { id, tour, voies: [{l, nom, p}], aires: [{s, p}], batiments: [{g, h, p}], postes: [{x, z, cap, t, nom}] }, en mètres depuis la position de l’aéroport */
    function lireDetail(tampon) {
      var p = O.lirePaquet(tampon), D = { id: p.meta.id, tour: p.meta.tour || null, voies: [], aires: [], batiments: [], postes: [] }, k, i, n, noms;
      function lignes(octets) { return octets && octets.length ? new TextDecoder('utf-8').decode(octets).split('\n') : []; }
      function points(x, z, de, nb) { var r = new Float32Array(nb * 2), i; for (i = 0; i < nb; i++) { r[2 * i] = x[de + i] / 4; r[2 * i + 1] = z[de + i] / 4; } return r; }
      if (p.vn) for (i = 0, k = 0, noms = lignes(p.vr); i < p.vn.length; i++) { n = p.vn[i]; D.voies.push({ l: p.vl[i], nom: noms[i] || '', p: points(p.vx, p.vz, k, n) }); k += n; }
      if (p.en) for (i = 0, k = 0; i < p.en.length; i++) { n = p.en[i]; D.aires.push({ s: p.es[i], p: points(p.ex, p.ez, k, n) }); k += n; }
      if (p.bn) for (i = 0, k = 0; i < p.bn.length; i++) { n = p.bn[i]; D.batiments.push({ g: p.bg[i], h: p.bh[i] / 2, p: points(p.bx, p.bz, k, n) }); k += n; }
      if (p.gx) for (i = 0, noms = lignes(p.gr); i < p.gx.length; i++) D.postes.push({ x: p.gx[i] / 4, z: p.gz[i] / 4, cap: p.gc[i] / 256 * 360, t: p.gt[i], nom: noms[i] || '' });
      return D;
    }

    /*
     * Tout le travail d’un fichier. d : { t: tampon, sorte: 'tuiles' | 'photos' | 'reliefs' | 'detail', n, i, j, filles: masque, ancetre, pistes: [une liste par fille], couleurs } ; m, ce que l’endroit sait faire :
     * derouler(étapes) → Promise ; image(octets, type) → Promise<image | null> ; crayon() → contexte 2D de 128 × 128, ou null.
     * Rend { filles, bruts: [{n, i, j, relief}] }, ou { detail }. Une photo que l’endroit ne sait pas lire reste en octets.
     */
    function deplie(d, m) {
      var r = { filles: [], bruts: [] }, f, photos;
      if (d.sorte === 'detail') return m.derouler([function () { r.detail = lireDetail(d.t); }]).then(function () { return r; });
      f = ouvre(d.t, d.n, d.i, d.j, d.sorte, d.filles); r.filles = f.filles;
      if (d.sorte !== 'photos') f.filles.forEach(function (t, k) {
        if (!t || t === 'mer') return;
        f.etapes.push(function () {
          if (t.relief && (d.sorte === 'reliefs' || t.n === 2)) r.bruts.push({ n: t.n, i: t.i, j: t.j, relief: t.relief });
          if (d.sorte === 'tuiles') finir(t, d.ancetre, d.pistes[k]);
        });
      });
      photos = f.filles.map(function (t) { return t && t !== 'mer' && d.sorte !== 'reliefs' ? m.image(t.octetsPhoto, t.typePhoto) : null; });
      function fini(ok) {
        return Promise.all(photos).then(function (l) {
          l.forEach(function (im, k) {
            var t = f.filles[k], c;
            if (!im) { if (t && t.octetsPhoto) t.octetsPhoto = d.sorte === 'reliefs' ? null : t.octetsPhoto.slice(); return; }
            if (!ok) { if (im.close) im.close(); return; }
            t.photo = im; t.octetsPhoto = t.octetsPhoto.slice();          // Safari perd parfois l’image en chemin : la page a de quoi la relire (complete)
            if (d.couleurs && (c = m.crayon())) { c.drawImage(im, 0, 0, 128, 128); couleurs(t, c.getImageData(0, 0, 128, 128).data); }
          });
          return r;
        });
      }
      return m.derouler(f.etapes).then(function () { return fini(true); }, function (e) { return fini(false).then(function () { throw e; }); });
    }
    return { controle: controle, desserre: desserre, lireFamille: lireFamille, lireDetail: lireDetail, finir: finir, couleurs: couleurs, deplie: deplie };
  }
  var calcul = null;
  function tuiles() { return calcul || (calcul = fabriqueTuiles(outils())); }
  function lireFamille(tampon, n, i, j, o) { return tuiles().lireFamille(tampon, n, i, j, o); }
  function lireDetail(tampon) { return tuiles().lireDetail(tampon); }
  /* les pistes qui façonnent le relief d’une tuile : prises dans la base, jamais dans la liste vivante, pour que deux voisines aient le même bord */
  function pistesDeTuile(B, n, i, j) {
    var C = 4096 * Math.pow(2, n);
    return n < 8 ? B.bandesPres((i + 0.5) * C, (j + 0.5) * C, C * 0.7072 + 6000, n) : [];
  }
  /* la pleine mer. L’index appelle aussi « pleine mer » le milieu d’un grand lac, ou le bout d’une île : `mere`, la tuile d’au-dessus (facultative), en sait plus et garde sa place (null) */
  function tuileMer(n, i, j, mere) {
    var C = 4096 * Math.pow(2, n), h = mere && mere.h, a, o, x, z;
    if (h) for (a = (mere.points - 1) / 2, z = 1; z < a; z++) for (o = ((j & 1) * a + z) * mere.points + (i & 1) * a, x = 1; x < a; x++) if (h[o + x] > 0.5) return null;
    return { cle: n + '/' + i + '/' + j, n: n, i: i, j: j, C: C, x0: i * C, z0: j * C, mer: true, mere: (n + 1) + '/' + (i >> 1) + '/' + (j >> 1) };
  }

  /* ================================================================== 4. le chargeur */
  /*
   * GG.sim.europe.charge, comme au contrat, et en plus :
   *   famille, images : `priorite` : le plus petit passe d’abord (500 à défaut) ; `filles` : les seules voulues, un bit par fille (1, 2, 4, 8), les autres reviennent null
   *   images : de nouvelles images à chaque appel ; qui les demande les ferme. Un téléphone qui ne lit pas l’AVIF n’a que celles de l’étage 5 et au-dessus ; ses tuiles en reçoivent un morceau agrandi
   *   place() → {octets, fichiers, plafond, tout, toutManquants}      tout : l’Europe entière ; ce qu’il en manque sur ce téléphone
   *   plafond(octets) → Promise ; vider() → Promise : tout s’en va, base comprise, et prete() rend null
   *   refusee(n, i, j) → bool        rien de plus fin ne viendra, pour l’instant au moins : hors ligne, fichier abîmé
   *   autour(X, Z)                   où est l’avion (E.suivre le dit) : ce qui l’entoure ne s’efface pas du téléphone
   *
   * Le cache « gggames-europe-1 » n’est rempli qu’ici, et sw.js le garde d’une version de l’appli à l’autre. Un fichier y entre dès qu’il est arrivé et vérifié, sous une adresse qui porte sa taille et
   * son contrôle : un téléchargement coupé reprend où il en était. europe.json n’y entre que quand la base y est tout entière : c’est elle qui sert hors ligne. Si une version plus neuve ne peut pas
   * arriver, on vole avec l’ancienne. usage.json, jamais demandé au réseau : quand chaque fichier a servi, les routes gardées, la place permise.
   *
   * Codes des refus : 'absent' (rien de plus fin ici, ou rien que ce téléphone sache lire), 'annule', 'hors-ligne', 'reseau' (réessayer plus tard), 'change' (le site vient d’être mis à jour), 'abime' (en route : à redemander), 'place'.
   */
  var PLAFOND = 150e6, DE_FRONT = 6, ETAGES = 2.6e6;      // ETAGES : familles 8 à 10 et azur.webp, à peu près (exact dès que base.bin est là)
  /* le sol affine une tuile de niveau n à moins de PORTEE[n] fois son côté (GG.sim.europeSol.portee) */
  var PORTEE = [0, 1.25, 1.25, 1.12, 0.92, 0.78, 0.58, 0.64];
  var AVIF = 'AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADrbWV0YQAAAAAAAAAhaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAAAAAAAOcGl0bQAAAAAAAQAAAB5pbG9jAAAAAEQAAAEAAQAAAAEAAAETAAAAIQAAAChpaW5mAAAAAAABAAAAGmluZmUCAAAAAAEAAGF2MDFDb2xvcgAAAABqaXBycAAAAEtpcGNvAAAAFGlzcGUAAAAAAAAACAAAAAgAAAAQcGl4aQAAAAADCAgIAAAADGF2MUOBAAwAAAAAE2NvbHJuY2x4AAEADQAGgAAAABdpcG1hAAAAAAAAAAEAAQQBAoMEAAAAKW1kYXQSAAoIGAi/bICGg0IyExxHh4XdwAAsAAAAkDWOPGdH3aw=';

  var M = null, ECOUTE = false;
  /* tout repart de zéro : ce qui se télécharge ou se déplie encore s’arrête */
  function oublier() {
    var m = M, k;
    M = { table: null, rate: 0, garde: null, base: null, ouverte: null, ouverture: null, rayon: null, cache: null, la: {}, octets: 0, usage: usageNeuf(PLAFOND), plein: false, sature: 0, menage: null, montre: null, enMain: {}, tient: {},
      file: [], actifs: 0, enCours: {}, refus: {}, fiches: {}, reliefs: {}, larges: {}, details: {}, tour: 0, avif: null, testeAvif: null, avion: null, ouvrier: null, attentes: {}, numero: 0 };
    if (!m) return;
    if (m.ouverture) m.ouverture.arrete();
    for (k in m.enCours) m.enCours[k].arrete();
    for (k in m.attentes) m.attentes[k].non(annule());
    if (m.ouvrier) m.ouvrier.then(function (w) { if (w) w.terminate(); });
  }
  function usageNeuf(plafond) { return { t: {}, g: {}, tout: false, azur: 0, plafond: plafond }; }      // t : seconde du dernier usage ; g : fichiers des routes gardées ; tout : le joueur a voulu l’Europe entière, rien ne s’efface
  oublier();

  /* ---------- de petits riens ---------- */
  function ch() { return GG.sim.charge; }
  function rien() { return null; }
  function horsLigne() { return typeof navigator !== 'undefined' && navigator.onLine === false; }
  function annule() { return erreur('annule', 'Téléchargement annulé.'); }
  function manqueReseau(octets) {
    if (horsLigne()) return erreur('hors-ligne', 'Vous êtes hors ligne, et l’Europe' + (octets ? ' (' + ch().mo(octets) + ')' : '') + ' n’est pas encore sur ce téléphone. Reconnectez-vous un instant\u00a0: elle se télécharge une seule fois.');
    return erreur('reseau', 'Le téléchargement de l’Europe s’est interrompu. Vérifiez votre connexion et réessayez\u00a0: ce qui est déjà arrivé est gardé.');
  }
  function maintenant() { return typeof performance !== 'undefined' ? performance.now() : Date.now(); }
  function secondes() { return Math.floor(Date.now() / 1000); }
  function stoppe() { return typeof AbortController !== 'undefined' ? new AbortController() : { signal: null, abort: rien }; }
  /* une barre qui n’avance que dans un sens, même quand le poids estimé se précise en route */
  function barreDe(progres) {
    var haut = 0;
    return function (part, texte, d) { haut = Math.max(haut, Math.min(1, part)); if (progres) { try { progres(haut, texte, d); } catch (e) {} } };
  }
  /* une tâche d = {p, n, arrete} que plusieurs attendent : elle ne s’arrête que quand tous ont renoncé */
  function attend(d, signal) {
    return new Promise(function (oui, non) {
      function fini() { if (signal) signal.removeEventListener('abort', renonce); }
      function renonce() { fini(); non(annule()); if (!--d.n) d.arrete(); }
      d.n++;
      if (signal) { if (signal.aborted) { renonce(); return; } signal.addEventListener('abort', renonce); }
      d.p.then(function (v) { fini(); oui(v); }, function (e) { fini(); non(e); });
    });
  }

  /* ---------- les fichiers : une clé (« base », « azur », « t/3/-2/5 », « a/LFPG »), une adresse ---------- */
  function adresse(chemin) { return ch()._adresse(DOSSIER + chemin); }
  function clef(url) {
    var m = /\/data\/europe\/([^?]+)/.exec(url), c = m ? m[1] : '';
    return c === 'base.bin' ? 'base' : c === 'azur.webp' ? 'azur' : c.charAt(0) === 't' ? c.slice(0, -4) : c.charAt(0) === 'a' ? 'a/' + c.slice(5, -4) : '';
  }
  /* la fiche { cle, url, octets, controle } d’une famille ou d’un détail, d’après l’index ; null s’il n’existe pas */
  function fiche(B, c) {
    var f = M.fiches[c], p, a, o;
    if (f !== undefined) return f;
    p = c.split('/'); f = null;
    if (p[0] === 't') { o = B.famille(+p[1], +p[2], +p[3]); if (o) f = { cle: c, octets: o.octets, controle: o.controle, url: adresse(c + '.bin?v=' + o.octets + '-' + o.controle) }; }
    else { a = B.aeroport(p[1]); if (a && a.detail) f = { cle: c, octets: a._octets, controle: a._controle, url: adresse('a/' + a.id.slice(0, 2) + '/' + a.id + '.bin?v=' + a._octets + '-' + a._controle) }; }
    return (M.fiches[c] = f);
  }
  function ficheBase(T) { return { cle: 'base', octets: T.base, controle: T.controle, url: adresse('base.bin?v=' + T.version + '-' + T.controle) }; }
  function ficheAzur(T) { return { cle: 'azur', octets: 0, url: adresse('azur.webp?v=' + T.version) }; }
  function duSocle(c) { return c === 'base' || c === 'azur' || /^t\/(8|9|10)\//.test(c); }
  function etages(B, T) {
    var F = B.familles, l = [], k;
    for (k = F.n - 1; k >= 0; k--) if (F.niveau[k] > 7) l.push(fiche(B, 't/' + F.niveau[k] + '/' + F.i[k] + '/' + F.j[k]));
    return l.sort(function (a, b) { return +b.cle.split('/')[1] - +a.cle.split('/')[1]; }).concat([ficheAzur(T)]);
  }
  function total(l, manquants) { var s = 0, i; for (i = 0; i < l.length; i++) if (!manquants || !dejaLa(l[i])) s += l[i].octets; return s; }
  function dejaLa(f) { return M.la[f.url] !== undefined || !!M.enMain[f.url]; }

  /* ---------- le téléphone ---------- */
  function lisJson(c, nom) { return c.match(adresse(nom)).then(function (r) { return r ? r.json() : null; }).catch(rien); }
  function rangeJson(nom, o) { return M.cache.put(adresse(nom), new Response(JSON.stringify(o), { headers: { 'content-type': 'application/json' } })); }
  /* ce qui est déjà là : le cache se lit une fois, puis on tient la liste */
  function ouvreRayon() {
    if (M.rayon) return M.rayon;
    return (M.rayon = Promise.resolve(typeof caches === 'undefined' || !caches.open ? null : caches.open(CACHE)).then(function (c) {
      if (!c) return null;
      return Promise.all([c.keys(), lisJson(c, 'usage.json'), lisJson(c, 'europe.json')]).then(function (x) {
        var u = x[1] || {}, k;
        for (k in M.usage) if (u[k] !== undefined) M.usage[k] = u[k];
        M.garde = x[2] && x[2].base ? x[2] : null; M.cache = c;
        x[0].forEach(function (q) {
          var c = clef(q.url), m = /\?v=(\d+)-\d+$/.exec(q.url);
          if (c) note(q.url, c === 'base' ? (M.garde ? M.garde.base : 1e6) : c === 'azur' ? M.usage.azur : m ? +m[1] : 0);
        });
      });
    }).catch(rien));
  }
  function note(url, octets) { if (M.la[url] === undefined) { M.la[url] = octets; M.octets += octets; } }
  function jette(url) {
    if (M.la[url] !== undefined) { M.octets -= M.la[url]; delete M.la[url]; delete M.usage.t[clef(url)]; }
    return M.cache ? M.cache.delete(url).catch(rien) : Promise.resolve(null);
  }
  /* ce qui vient de servir ; noté sur le téléphone de temps en temps */
  function servi(c) { M.usage.t[c] = secondes(); salit(); }
  function salit() {
    if (M.montre || !M.cache) return;
    M.montre = setTimeout(sauve, 20000);
    if (M.montre.unref) M.montre.unref();
    if (!ECOUTE && root.addEventListener) { ECOUTE = true; root.addEventListener('pagehide', function () { if (M.montre) sauve(); }); }
  }
  function sauve() { clearTimeout(M.montre); M.montre = null; return M.cache ? rangeJson('usage.json', M.usage).catch(rien) : Promise.resolve(null); }
  function autourAvion(c) {
    var p = c.split('/'), a, C;
    if (!M.avion) return false;
    if (p[0] === 'a') { a = M.base && M.base.aeroport(p[1]); return !!a && Math.pow(a.x - M.avion.x, 2) + Math.pow(a.z - M.avion.z, 2) < 1.6e9; }
    C = 4096 * Math.pow(2, +p[1]);
    return p[0] === 't' && ecartCarre(M.avion, M.avion, p[2] * C, p[3] * C, C) < PORTEE[+p[1]] * C + 10000;
  }
  /* Libère la place jusqu’à `cible` octets : ce qui n’a pas servi depuis le plus longtemps d’abord ; jamais la base, une route gardée, ni ce qui entoure l’avion */
  function allege(cible) {
    if (M.menage) return M.menage;
    var l = Object.keys(M.la).map(function (u) { return { u: u, c: clef(u) }; }).filter(function (q) { return !M.usage.tout && !duSocle(q.c) && !M.usage.g[q.c] && !M.tient[q.c] && !autourAvion(q.c); }), i = 0, s = M.octets;
    l.sort(function (a, b) { return (M.usage.t[a.c] || 0) - (M.usage.t[b.c] || 0); });
    while (i < l.length && s > cible) s -= M.la[l[i++].u];
    M.menage = Promise.all(l.slice(0, i).map(function (q) { return jette(q.u); }));
    return M.menage.then(function () { M.menage = null; M.sature = s > cible ? M.octets : 0; salit(); });          // sature : ce qui reste quand on ne peut pas faire mieux
  }
  function ranger(f, u) {
    var b = new Blob([u], { type: f.cle === 'azur' ? 'image/webp' : 'application/octet-stream' }), n = u.length, m = M;
    function met() { return m.cache.put(f.url, new Response(b, { headers: { 'content-type': b.type, 'content-length': String(n) } })); }
    function sans() { if (duSocle(f.cle)) m.enMain[f.url] = u.slice(); return false; }          // sans place où la mettre, la base reste en mémoire le temps de la partie
    if (!m.cache || m.plein) return Promise.resolve(sans());
    return met().catch(function () { return allege(M.octets * 0.8).then(met); }).then(function () {
      if (m !== M) return false;
      if (f.cle === 'azur') M.usage.azur = n;
      note(f.url, n); servi(f.cle);
      if (M.octets > M.usage.plafond && M.octets > M.sature + 5e6) allege(M.usage.plafond * 0.9);
      return true;
    }, function () { m.plein = true; return sans(); });                                          // plus de place : on joue quand même, sans garder
  }

  /* ---------- le réseau : au plus six demandes à la fois, les plus pressées d’abord ---------- */
  /* o : { signal, priorite, surOctets(n), garder : attendre qu’il soit rangé sur le téléphone ('tout' : et refuser s’il n’y a plus de place) } */
  function reseau(f, o) {
    var m = M, d = m.enCours[f.url], prio = o.priorite === undefined ? 500 : o.priorite, dit = o.surOctets, p;
    if (!d) {
      if (horsLigne()) return Promise.reject(manqueReseau(0));
      d = m.enCours[f.url] = { f: f, prio: prio, n: 0, recu: 0, ecoutes: [], stop: stoppe(), arrete: function () {
        var k = m.file.indexOf(d);
        if (m.enCours[f.url] === d) delete m.enCours[f.url];
        if (k >= 0) { m.file.splice(k, 1); d.non(annule()); } else d.stop.abort();
      } };
      d.p = new Promise(function (oui, non) { d.oui = oui; d.non = non; });
      d.range = d.p.then(function (u) { return ranger(f, u); });
      p = function () { if (m.enCours[f.url] === d) delete m.enCours[f.url]; };
      d.range.then(p, p);
      m.file.push(d);
      avance();
    } else d.prio = Math.min(d.prio, prio);
    if (dit) { d.ecoutes.push(dit); if (d.recu) dit(d.recu); }
    return attend(d, o.signal).then(function (u) {
      var t = u.slice().buffer;                                                                  // à chacun le sien : l’ouvrier prend ce qu’on lui donne
      return !o.garder ? t : d.range.then(function (ok) {
        if (!ok && o.garder === 'tout') throw erreur('place', 'Il n’y a plus assez de place sur ce téléphone pour tout garder.');
        return t;
      });
    });
  }
  function avance() {
    var k, i, d;
    while (M.actifs < DE_FRONT && M.file.length) {
      for (k = 0, i = 1; i < M.file.length; i++) if (M.file[i].prio < M.file[k].prio) k = i;
      d = M.file.splice(k, 1)[0]; M.actifs++;
      lance(d);
    }
  }
  function lance(d) { var m = M; function fini() { m.actifs--; if (m === M) avance(); } recoit(d).then(d.oui, d.non).then(fini, fini); }
  /* trois essais, de plus en plus espacés ; un fichier qui n’est pas celui de l’index est repris une fois, sans se fier à la mémoire du navigateur */
  function recoit(d) {
    var essai = 0, repris = false;
    function tente(neuf) {
      return unEssai(d, neuf).catch(function (e) {
        if (d.recu) dire(d, -d.recu);
        if (d.stop.signal && d.stop.signal.aborted) throw annule();
        if (e.code === 'absent') throw e;
        if (e.code === 'change') { if (repris) return tranche(e); repris = true; return tente(true); }
        if (++essai >= 3 || horsLigne()) throw manqueReseau(0);
        return new Promise(function (oui) { setTimeout(oui, 700 * essai * essai); }).then(function () { if (d.stop.signal && d.stop.signal.aborted) throw annule(); return tente(false); });
      });
    }
    return tente(false);
  }
  /* deux fois de suite, un fichier qui n’est pas celui de l’index : si europe.json a changé, le site vient d’être mis à jour ; sinon il arrive abîmé, et il se redemandera bientôt (e.passe) */
  function tranche(e) {
    var T = M.ouverte || M.table || M.garde;
    return Promise.race([fetch(adresse('europe.json'), { cache: 'no-cache', headers: { 'x-gg-charge': '1' } }).then(function (r) { return r.ok ? r.json() : null; }), new Promise(function (oui) { setTimeout(oui, 5000); })]).catch(rien).then(function (N) {
      if (!T || !N || !N.version || meme(N, T)) { e = erreur('abime', 'Un fichier de l’Europe est arrivé abîmé. Réessayez dans un moment.'); e.passe = true; }
      else if (!M.ouverte) M.table = null;                     // « Réessayer » lira le nouveau
      throw e;
    });
  }
  function dire(d, n) { d.recu += n; d.ecoutes.forEach(function (f) { f(n); }); }
  function bon(f, u) { return f.controle === undefined ? u[0] === 82 && u[8] === 87 : u.length === f.octets && tuiles().controle(u) === f.controle; }       // azur.webp n’a pas de contrôle : « RIFF…WEBP »
  function unEssai(d, neuf) {
    var f = d.f, veille = null, coupe = stoppe(), signal = d.stop.signal;
    function repousse() { clearTimeout(veille); veille = setTimeout(function () { coupe.abort(); }, 25000); }          // plus rien depuis 25 s : la connexion est morte
    function arret() { coupe.abort(); }
    function fini() { clearTimeout(veille); if (signal) signal.removeEventListener('abort', arret); }
    if (signal) signal.addEventListener('abort', arret);
    repousse();
    var o = { headers: { 'x-gg-charge': '1' }, credentials: 'same-origin' };
    if (coupe.signal) o.signal = coupe.signal;
    if (neuf) o.cache = 'reload';
    if (d.prio >= 1e9) o.priority = 'low';
    return Promise.resolve(fetch(f.url, o)).then(function (r) {
      if (r.status === 404 || r.status === 410) throw erreur('absent', 'Ce morceau de paysage n’existe plus.');
      if (!r.ok) throw new Error('HTTP ' + r.status);
      var annonce = r.headers.get('content-encoding') ? 0 : +r.headers.get('content-length') || 0, l = [], n = 0, lecteur;
      function complet() {
        var u = new Uint8Array(n), k = 0;
        l.forEach(function (m) { u.set(m, k); k += m.length; });
        if (annonce && n < annonce) throw new Error('coupé');
        if (!bon(f, u) && u[0] !== (f.cle === 'azur' ? 82 : 71)) throw new Error('autre chose');          // la page d’accueil du wifi d’un hôtel, une panne du site : rien de chez nous n’est arrivé, c’est le réseau
        if (!bon(f, u)) throw erreur('change', 'Les données de l’Europe viennent d’être mises à jour. Relancez l’application pour en profiter.');
        return u;
      }
      if (!r.body || !r.body.getReader) return r.arrayBuffer().then(function (t) { l.push(new Uint8Array(t)); n = t.byteLength; dire(d, n); return complet(); });
      lecteur = r.body.getReader();
      return (function suite() {
        return lecteur.read().then(function (m) {
          if (m.done) return complet();
          l.push(m.value); n += m.value.length; dire(d, m.value.length); repousse();
          return suite();
        });
      })();
    }).then(function (u) { fini(); return u; }, function (e) { fini(); throw e; });
  }
  /* un fichier rangé qui ne se lit pas ne se jette que si le réseau peut le rendre : illisible une fois n’est pas perdu (la mémoire a pu manquer un instant), et sans Internet plus rien ne viendrait */
  function jetable(f, o) {
    return (ch()._repond ? ch()._repond(adresse('europe.json')) : Promise.resolve(!horsLigne())).then(function (oui) {
      var e;
      if (o.signal && o.signal.aborted) throw annule();
      if (oui) return;
      e = erreur('abime', 'Un fichier de l’Europe n’a pas pu être lu. Réessayez\u00a0; si cela recommence, reconnectez-vous un instant\u00a0: il sera repris.'); e.passe = true; throw e;
    });
  }
  /* le contenu d’un fichier : téléphone d’abord, réseau sinon, et on le garde */
  function contenu(f, o) {
    return ouvreRayon().then(function () {
      if (o.signal && o.signal.aborted) throw annule();
      if (M.enMain[f.url]) return M.enMain[f.url].slice().buffer;
      if (M.la[f.url] === undefined) return reseau(f, o);
      var parti = false;
      return M.cache.match(f.url).then(function (r) { parti = !r; return r ? r.arrayBuffer() : null; }).catch(rien).then(function (t) {
        var u = t && new Uint8Array(t);
        if (u && bon(f, u)) { servi(f.cle); return t; }
        return (parti ? Promise.resolve() : jetable(f, o)).then(function () { return jette(f.url); }).then(function () { return reseau(f, o); });          // effacé ou abîmé sur le téléphone : on le reprend
      });
    });
  }
  /* plusieurs fichiers à avoir sur le téléphone, n de front ; ceux qui y sont déjà ne sont pas relus */
  function lot(l, n, o) {
    var i = 0, files = [];
    function un() {
      var f;
      while (i < l.length && dejaLa(l[i])) i++;
      if (i >= l.length) return Promise.resolve();
      f = l[i++];
      return contenu(f, o).then(null, function (e) { if (f.cle !== 'azur' || e.code === 'annule') { i = l.length; throw e; } }).then(un);          // sans azur.webp, on vole
    }
    while (n--) files.push(un());
    return Promise.all(files);
  }

  /* ---------- déplier : dans un ouvrier qui reste là, sinon ici, jamais plus de 3 ms d’affilée ---------- */
  /* ce qui tourne dans l’ouvrier : ne se sert que de ses arguments (T : fabriqueTuiles) et de ce que tout ouvrier possède */
  function ouvrage(soi, T) {
    var crayon, m = {
      derouler: function (l) { return Promise.resolve().then(function () { l.forEach(function (f) { f(); }); }); },
      image: function (u, type) {
        if (!soi.createImageBitmap) return Promise.resolve(null);
        var b = new Blob([u], { type: type });
        return soi.createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }).catch(function () { return soi.createImageBitmap(b); }).catch(function () { return null; });
      },
      crayon: function () {
        if (crayon === undefined) { try { crayon = new soi.OffscreenCanvas(128, 128).getContext('2d', { willReadFrequently: true }); crayon.imageSmoothingQuality = 'medium'; } catch (e) { crayon = null; } }
        return crayon;
      }
    };
    soi.onmessage = function (e) {
      var k = e.data.k;
      Promise.resolve().then(function () { return T.deplie(e.data, m); }).then(function (r) {
        var cede = [];
        r.filles.forEach(function (t) { var c; if (t && t !== 'mer') for (c in t) if (t[c] && t[c].buffer) cede.push(t[c].buffer); else if (c === 'photo' && t[c]) cede.push(t[c]); });
        soi.postMessage({ k: k, r: r }, cede);
      }).catch(function (x) { soi.postMessage({ k: k, e: String(x && x.message || x) }); });
    };
  }
  function ouvrier() {
    var m = M;
    if (m.ouvrier) return m.ouvrier;
    if (typeof Worker === 'undefined' || typeof URL === 'undefined' || !URL.createObjectURL) return (m.ouvrier = Promise.resolve(null));
    return (m.ouvrier = fetch(ch()._adresse('js/sim/outils.js')).then(function (r) { if (!r.ok) throw new Error('outils'); return r.text(); }).then(function (src) {
      var url = URL.createObjectURL(new Blob([src, '\n(' + ouvrage + ')(self,(' + fabriqueTuiles + ')(self.GG.sim.outils));'], { type: 'text/javascript' })), w = new Worker(url);
      w.onmessage = function (e) {
        var a = m.attentes[e.data.k];
        delete m.attentes[e.data.k];
        if (a) { if (e.data.e) a.non(erreur('abime', e.data.e)); else a.oui(e.data.r); }
      };
      w.onerror = function (e) {                      // il ne marche pas ici : tout se fait désormais sur le fil principal
        var l = m.attentes, k;
        if (e.preventDefault) e.preventDefault();
        m.attentes = {}; m.ouvrier = Promise.resolve(null);
        try { w.terminate(); } catch (x) {}
        for (k in l) l[k].non(erreur('ouvrier', 'ouvrier'));
      };
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
      return w;
    }).catch(rien));
  }
  var travaux = [], auTravail = false;
  function travaille() {
    var t = maintenant();
    while (travaux.length && maintenant() - t < 3) travaux.shift()();
    if (travaux.length) setTimeout(travaille, 4); else auTravail = false;
  }
  function parTranches(l) {
    return new Promise(function (oui, non) {
      var vivant = true;
      l.forEach(function (f) { travaux.push(function () { if (vivant) try { f(); } catch (e) { vivant = false; non(e); } }); });
      travaux.push(function () { if (vivant) oui(); });
      if (!auTravail) { auTravail = true; setTimeout(travaille, 0); }
    });
  }
  var ICI = { derouler: parTranches, image: function () { return Promise.resolve(null); }, crayon: rien }, toile;        // les photos : complete()
  function crayonIci() {
    if (toile === undefined) { try { toile = document.createElement('canvas'); toile.width = toile.height = 128; toile = toile.getContext('2d', { willReadFrequently: true }); toile.imageSmoothingQuality = 'medium'; } catch (e) { toile = null; } }
    return toile;
  }
  /* les photos et les couleurs que l’ouvrier n’a pas su faire (vieux iPhone, ou pas d’ouvrier), et les photos qui ne sont pas arrivées jusqu’ici */
  function complete(d, r) {
    return Promise.all(r.filles.map(function (t) {
      if (!t || t === 'mer' || d.sorte === 'reliefs') return null;
      if (t.photo && !t.photo.width) t.photo = null;
      if (t.photo && (!d.couleurs || t.teinte)) { t.octetsPhoto = null; return null; }
      return Promise.resolve(t.photo || (M.avif === false && t.typePhoto === 'image/avif' ? agrandie(t) : ch()._bitmap(new Blob([t.octetsPhoto], { type: t.typePhoto })))).then(function (im) {
        t.photo = im; t.octetsPhoto = null;
        return d.couleurs && crayonIci() ? parTranches([function () { toile.drawImage(im, 0, 0, 128, 128); tuiles().couleurs(t, toile.getImageData(0, 0, 128, 128).data); }]) : null;
      }).then(function () { return null; }, function () { return true; });
    })).then(function (l) { if (l.indexOf(true) >= 0) { ferme(r.filles); throw erreur('abime', 'Photo illisible'); } return r; });
  }
  function ferme(filles) { filles.forEach(function (t) { if (t && t.photo && t.photo.close) t.photo.close(); }); }
  /* un iPhone d’avant iOS 16 ne lit pas l’AVIF : la photo d’une tuile fine est alors un morceau de celle de l’étage 5 (WebP), agrandi. Son relief, ses eaux, ses villes et ses bois restent les siens */
  function agrandie(t) {
    var m = M, e = 5 - t.n, i = t.i >> e, j = t.j >> e, k = (i & 1) + 2 * (j & 1), c = i + '/' + j, l = Object.keys(m.larges), trop;
    if (!m.larges[c]) {
      if (l.length > 5) { trop = m.larges[l[0]]; delete m.larges[l[0]]; trop.then(function (g) { setTimeout(function () { ferme([g]); }, 0); }, rien); }
      m.larges[c] = famille(6, i >> 1, j >> 1, 'photos', { priorite: 0, filles: 1 << k }).then(function (f) { return f[k]; });
      m.larges[c].catch(function () { delete m.larges[c]; });
    }
    return m.larges[c].then(function (g) {
      var q = document.createElement('canvas'), x = q.getContext('2d'), s, z;
      q.width = q.height = 256; x.fillStyle = '#0e2b40'; x.fillRect(0, 0, 256, 256);
      q.close = function () { q.width = q.height = 0; };          // comme une ImageBitmap : sa mémoire se rend aussitôt envoyée à la puce
      if (g && g.photo) { s = g.photo.width >> e; z = 256 / s; x.drawImage(g.photo, (t.i - (i << e)) * s - 1, (t.j - (j << e)) * s - 1, s + 2, s + 2, -z, -z, 256 + 2 * z, 256 + 2 * z); }      // un point de plus tout autour : deux tuiles voisines se raccordent
      return q;
    });
  }
  function deplier(d) {
    var m = M;
    return ouvrier().then(function (w) {
      if (m !== M) throw annule();
      if (!w) return tuiles().deplie(d, ICI);
      return new Promise(function (oui, non) { d.k = ++m.numero; m.attentes[d.k] = { oui: oui, non: non }; w.postMessage(d, [d.t]); });
    }).catch(function (e) { throw e.code ? e : erreur('abime', String(e.message || e)); }).then(function (r) { return complete(d, r); });
  }

  /* ---------- familles, photos, détails ---------- */
  /* travail(tampon) → Promise ; un fichier qui ne se déplie pas est repris une fois, puis refusé dix minutes (la base, elle, se redemande autant que le joueur veut). Ce qui passe tout seul (coupure, fichier abîmé en route) : 45 secondes */
  function lu(f, o, travail) {
    var r = f.cle !== 'base' && M.refus[f.cle];
    if (r && r.ferme && Date.now() < r.jusque) return Promise.reject(erreur(r.code, r.texte));
    function tente(reprise) {
      return contenu(f, o).then(travail).catch(function (e) {
        if (reprise || e.passe || e.code !== 'abime' && e.code !== 'ouvrier') throw e;
        return (e.code === 'abime' ? jetable(f, o).then(function () { return jette(f.url); }) : Promise.resolve()).then(function () { return tente(true); });
      });
    }
    return tente(false).catch(function (e) {
      var passe = e.passe || e.code === 'reseau' || e.code === 'hors-ligne';
      if (e.code !== 'annule') M.refus[f.cle] = { code: e.code, texte: e.message, ferme: !passe, jusque: Date.now() + (passe ? 45000 : 6e5) };
      throw e;
    });
  }
  function famille(n, i, j, sorte, o) {
    var B = M.base, f = B && fiche(B, 't/' + n + '/' + i + '/' + j), m = Math.pow(2, 2 - n), ancetre;
    if (!f || sorte === 'photos' && n < 6 && M.avif === false) return Promise.reject(erreur('absent', 'Rien de plus fin ici.'));
    ancetre = sorte === 'tuiles' && n < 3 ? reliefDe(2, Math.floor(i / m), Math.floor(j / m), o) : Promise.resolve(null);      // aux niveaux 0 et 1, une tuile sans relief à elle lit celui de son ancêtre de niveau 2
    ancetre.catch(rien);
    return lu(f, o, function (t) {
      return ancetre.then(function (a) {
        var pistes = sorte !== 'tuiles' ? null : [0, 1, 2, 3].map(function (k) { return o.filles && !(o.filles >> k & 1) ? [] : pistesDeTuile(B, n - 1, 2 * i + (k & 1), 2 * j + (k >> 1)); });
        return deplier({ t: t, sorte: sorte, n: n, i: i, j: j, filles: sorte === 'reliefs' ? 0 : o.filles, ancetre: a, pistes: pistes, couleurs: sorte === 'tuiles' && n < 5 });
      });
    }).then(function (r) {
      r.bruts.forEach(rangeRelief);
      if (o.signal && o.signal.aborted) { ferme(r.filles); throw annule(); }
      return r.filles;
    });
  }
  /* les reliefs bruts de niveau 2, où les tuiles plus fines lisent leurs hauteurs : les cent derniers */
  function rangeRelief(q) {
    var l, k;
    M.reliefs[q.n + '/' + q.i + '/' + q.j] = q; q.tour = ++M.tour;
    l = Object.keys(M.reliefs);
    if (l.length > 100) { for (k = 1, q = l[0]; k < l.length; k++) if (M.reliefs[l[k]].tour < M.reliefs[q].tour) q = l[k]; delete M.reliefs[q]; }
  }
  function reliefDe(n, i, j, o) {
    var c = n + '/' + i + '/' + j;
    function trouve() { if (M.reliefs[c]) M.reliefs[c].tour = ++M.tour; return M.reliefs[c]; }
    if (n > 9 || trouve()) return Promise.resolve(M.reliefs[c] || null);
    return famille(n + 1, i >> 1, j >> 1, 'reliefs', o).then(function () { return trouve() || reliefDe(n + 1, i >> 1, j >> 1, o); });
  }
  function testeAvif() {
    return M.testeAvif || (M.testeAvif = new Promise(function (oui) {
      var s = atob(AVIF), u = new Uint8Array(s.length), k;
      for (k = 0; k < u.length; k++) u[k] = s.charCodeAt(k);
      oui(ch()._bitmap(new Blob([u], { type: 'image/avif' })));
    }).then(function (im) { var ok = im.width === 8; if (im.close) im.close(); return ok; }).catch(function () { return false; }).then(function (ok) { return (M.avif = ok); }));
  }

  /* ---------- europe.json : réseau d’abord (délai court si l’on a déjà de quoi voler), téléphone sinon ---------- */
  function meme(a, b) { return a.version === b.version && a.base === b.base && a.controle === b.controle; }
  function table() {
    if (M.table) return Promise.resolve(M.table);
    return ouvreRayon().then(function () {
      var garde = M.garde, horloge;
      if (horsLigne() || garde && Date.now() - M.rate < 30000) { if (garde) return garde; throw manqueReseau(0); }
      return Promise.race([fetch(adresse('europe.json'), { cache: 'no-cache', headers: { 'x-gg-charge': '1' } }).then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); }),
        new Promise(function (oui, non) { horloge = setTimeout(function () { non(new Error('délai')); }, garde ? 2500 : 15000); })]).then(function (T) {
        if (!T || !T.version || !T.base) throw new Error('europe.json illisible');
        clearTimeout(horloge);
        return (M.table = T);
      }).catch(function () {
        clearTimeout(horloge); M.rate = Date.now();
        if (garde) return garde;
        throw manqueReseau(0);
      });
    });
  }
  /* ouvre la version T : tout son socle sur le téléphone, puis l’index en mémoire */
  function ouvreVersion(T, signal, dire) {
    var f = ficheBase(T), recu = 0, du = dejaLa(f) ? 0 : T.base + ETAGES, o = { signal: signal, priorite: -1, garder: 'si possible', surOctets: function (n) { recu += n; dit(); } };
    function dit() { if (du) dire(0.95 * Math.min(1, recu / du), 'Téléchargement de l’Europe…', { octets: Math.min(recu, du), total: du }); else dire(0.1, 'On déplie l’Europe…'); }
    dit();
    return lu(f, o, function (t) { return new Promise(function (oui) { M.fiches = {}; oui(lireBase(t)); }).catch(function (e) { throw erreur('abime', String(e.message || e)); }); }).then(function (B) {
      var l = etages(B, T), reste = total(l, true);
      du = recu + reste + ((recu || reste) && !dejaLa(l[l.length - 1]) ? 330000 : 0); dit();
      return lot(l, DE_FRONT, o).then(function () { return B; });
    }).then(function (B) {
      if (signal && signal.aborted) throw annule();
      M.base = B; M.ouverte = T;
      return adopte(T, B).then(function () { dire(1, 'Prête'); return B; });
    });
  }
  /* cette version est maintenant celle qui sert hors ligne : les fichiers des précédentes s’en vont */
  function adopte(T, B) {
    if (!M.cache || M.plein || M.garde && meme(M.garde, T)) return Promise.resolve();
    M.garde = T;
    return rangeJson('europe.json', T).then(function () {
      return Promise.all(Object.keys(M.la).filter(function (u) {
        var c = clef(u), f = c === 'base' ? ficheBase(T) : c === 'azur' ? ficheAzur(T) : fiche(B, c);
        return !f || f.url !== u;
      }).map(jette));
    }).catch(rien);
  }

  /* ---------- d’avance : une route, ou tout ---------- */
  /* distance d’un segment à un carré : elle n’a qu’un creux le long du segment, on resserre autour */
  function ecartCarre(a, b, x0, z0, C) {
    var u = 0, v = 1, k, p, q;
    function d(t) { var x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, dx = x < x0 ? x0 - x : x > x0 + C ? x - x0 - C : 0, dz = z < z0 ? z0 - z : z > z0 + C ? z - z0 - C : 0; return Math.sqrt(dx * dx + dz * dz); }
    if (a !== b) for (k = 0; k < 30; k++) { p = u + (v - u) / 3; q = v - (v - u) / 3; if (d(p) < d(q)) v = q; else u = p; }
    return d((u + v) / 2);
  }
  /*
   * Les fichiers qu’un vol le long de la route (points absolus) demandera : ce que le sol affine de là (PORTEE), sans s’écarter de plus de `rayon` mètres pour les étages fins, un peu plus large
   * aux deux bouts, où l’on tourne ; et les détails des aéroports longés. Les étages larges d’abord.
   */
  function deRoute(B, route, rayon) {
    var F = B.familles, l = [], bouts = route.length ? [route[0], route[route.length - 1]] : [], vus = {}, k, n, C, x0, z0, porte;
    function pres(p, porte) {
      for (var k = 0, a, b; k < p.length; k++) {
        a = p[k]; b = p[k + 1] || (k ? null : a);
        if (!b || Math.max(a.x, b.x) < x0 - porte || Math.min(a.x, b.x) > x0 + C + porte || Math.max(a.z, b.z) < z0 - porte || Math.min(a.z, b.z) > z0 + C + porte) continue;
        if (ecartCarre(a, b, x0, z0, C) < porte) return true;
      }
      return false;
    }
    for (k = F.n - 1; k >= 0; k--) {
      n = F.niveau[k]; if (n > 7) continue;
      C = 4096 * Math.pow(2, n); x0 = F.i[k] * C; z0 = F.j[k] * C; porte = PORTEE[n] * C;
      if (pres(route, n < 4 && rayon ? Math.min(porte, rayon) : porte) || n < 3 && bouts.some(function (p) { return ecartCarre(p, p, x0, z0, C) < porte + 12000; })) l.push(fiche(B, 't/' + n + '/' + F.i[k] + '/' + F.j[k]));
    }
    l.sort(function (a, b) { return +b.cle.split('/')[1] - +a.cle.split('/')[1]; });
    route.forEach(function (a, k) {
      var b = route[k + 1] || a, d = Math.sqrt(Math.pow(b.x - a.x, 2) + Math.pow(b.z - a.z, 2)), m = Math.ceil(d / 15000), i;
      for (i = 0; i <= m; i++) B.pres(a.x + (b.x - a.x) * i / (m || 1), a.z + (b.z - a.z) * i / (m || 1), 16000).forEach(function (e) { if (e.a.detail && !vus[e.a.id]) { vus[e.a.id] = 1; l.push(fiche(B, 'a/' + e.a.id)); } });
    });
    return l;
  }
  function garde(o, texte, liste, retient) {
    var dire = barreDe(o.progres), recu = 0, p;
    p = charge.base({ signal: o.signal }).then(function (B) {
      var l = liste(B).filter(Boolean), du = total(l, true);
      if (!M.cache) throw erreur('place', 'Ce navigateur ne sait pas garder l’Europe hors ligne.');
      M.plein = false; l.forEach(function (f) { M.tient[f.cle] = 1; });
      function dit() { dire(du ? recu / du : 1, texte, { octets: Math.min(recu, du), total: du }); }
      function fini() { l.forEach(function (f) { delete M.tient[f.cle]; }); }
      dit();
      return lot(l, 4, { signal: o.signal, priorite: 1e9, garder: 'tout', surOctets: function (n) { recu += n; dit(); } }).then(function () { retient(l); fini(); return sauve(); }, function (e) {
        fini();          // la carte et les terrains, eux, sont là : on ne dit pas que l’Europe manque
        throw horsLigne() && (!e || !e.code || e.code === 'hors-ligne') ? erreur('hors-ligne', 'Vous êtes hors ligne\u00a0: relancez le téléchargement quand le réseau sera revenu. Ce qui est déjà arrivé est gardé.') : e;
      })
        .then(function () { dire(1, texte, { octets: du, total: du }); return { octets: du, total: total(l), complet: true }; });
    });
    return ch().tenir ? ch().tenir(p) : p;
  }

  var charge = {
    CACHE: CACHE,
    base: function (o) {
      var d = M.ouverture, m = M;
      o = o || {};
      if (M.base) { if (o.progres) o.progres(1, 'Prête'); return Promise.resolve(M.base); }
      if (!d) {
        d = M.ouverture = { n: 0, barres: [], stop: stoppe(), arrete: function () { d.stop.abort(); if (m.ouverture === d) m.ouverture = null; } };
        d.p = Promise.all([table(), testeAvif()]).then(function (x) {
          var dire = barreDe(function (part, texte, q) { d.barres.forEach(function (b) { b(part, texte, q); }); }), T = x[0], garde = M.garde;
          return ouvreVersion(T, d.stop.signal, dire).catch(function (e) {
            if (!garde || meme(garde, T) || e.code === 'annule') throw e;
            return ouvreVersion(garde, d.stop.signal, dire);          // la nouvelle version ne peut pas arriver, mais l’ancienne est complète
          });
        });
        d.fini = function () { if (m.ouverture === d) m.ouverture = null; };
        d.p.then(d.fini, d.fini);
        if (ch().tenir) ch().tenir(d.p);
      }
      if (o.progres) d.barres.push(o.progres);
      return attend(d, o.signal);
    },
    prete: function () { return M.base; },
    famille: function (n, i, j, o) { return famille(n, i, j, 'tuiles', o || {}); },
    images: function (n, i, j, o) { return famille(n, i, j, 'photos', o || {}).then(function (l) { return l.map(function (t) { return t && t.photo || t; }); }); },
    /* le même objet pour tous ceux qui le demandent */
    detail: function (id) {
      var f = M.base && fiche(M.base, 'a/' + id), l = Object.keys(M.details), m = M;
      if (!f) return Promise.resolve(null);
      if (m.details[id]) return m.details[id];
      if (l.length > 15) delete m.details[l[0]];
      m.details[id] = lu(f, {}, function (t) { return deplier({ t: t, sorte: 'detail' }); }).then(function (r) { return r.detail; });
      m.details[id].catch(function () { delete m.details[id]; });
      return m.details[id];
    },
    azur: function () {
      return table().then(function (T) { return contenu(ficheAzur(M.ouverte || T), { priorite: 0 }); }).then(function (t) { return ch()._bitmap(new Blob([t], { type: 'image/webp' })); });
    },
    avif: testeAvif,
    refusee: function (n, i, j) {
      var c = 't/' + n + '/' + i + '/' + j, f = M.base && fiche(M.base, c), r = M.refus[c];
      return !!f && (!!r && Date.now() < r.jusque || horsLigne() && !dejaLa(f));
    },
    autour: function (X, Z) { M.avion = { x: X, z: Z }; },
    poids: function (o) {
      var route = o && o.route || [];
      return table().then(function (T) { return route.length && !M.base && M.garde ? charge.base().then(function () { return T; }) : T; }).then(function (T) {
        var B = M.base, r = { base: T.base + ETAGES, baseManquants: 0, route: 0, routeManquants: 0, garde: M.octets, plafond: M.usage.plafond }, l;
        if (B) { l = etages(B, M.ouverte).concat([ficheBase(M.ouverte)]); r.base = total(l) + M.usage.azur; r.baseManquants = total(l, true); }
        else if (!M.garde) r.baseManquants = Math.max(1e5, r.base - M.octets);                   // déjà commencé : ce qui est arrivé est gardé
        if (B && route.length) { l = deRoute(B, route, o.rayon); r.route = total(l); r.routeManquants = total(l, true); }
        return r;
      });
    },
    garderRoute: function (o) { return garde(o, 'Paysage de la route…', function (B) { return deRoute(B, o.route, o.rayon); }, function (l) { l.forEach(function (f) { M.usage.g[f.cle] = 1; }); }); },
    toutGarder: function (o) {
      o = o || {};
      if (!o.force && ch().connexionLente()) return Promise.resolve({ octets: 0, total: 0, complet: false, attend: true });
      return garde(o, 'Toute l’Europe…', function (B) {
        var F = B.familles, l = [], k;
        M.usage.tout = true; sauve();          // dès le départ : si le téléchargement s’arrête en route, ce qui est arrivé reste, jusqu’à ce que le joueur choisisse une place
        for (k = F.n - 1; k >= 0; k--) l.push(fiche(B, 't/' + F.niveau[k] + '/' + F.i[k] + '/' + F.j[k]));
        return l.sort(function (a, b) { return +b.cle.split('/')[1] - +a.cle.split('/')[1]; }).concat(B.aeroports.map(function (a) { return fiche(B, 'a/' + a.id); }));
      }, rien).catch(function (e) {
        if (e.code !== 'place') throw e;
        return charge.plafond(M.usage.plafond).then(function () { throw e; });          // le téléphone est plein : on rend la place prise
      });
    },
    place: function () {
      return ouvreRayon().then(function () {
        var T = M.ouverte || M.table || M.garde, tout = T ? T.octets + T.base + (M.base ? M.base.meta.octetsDetails : 7.5e6) : 0;
        return { octets: M.octets, fichiers: Object.keys(M.la).length, plafond: M.usage.plafond, tout: tout, toutManquants: Math.max(0, tout - M.octets + M.usage.azur) };
      });
    },
    plafond: function (octets) {
      return ouvreRayon().then(function () { M.usage.plafond = octets; M.usage.tout = false; M.plein = false; return allege(octets); }).then(sauve).then(charge.place);
    },
    vider: function () {
      return ouvreRayon().then(function () { return M.cache ? caches.delete(CACHE) : null; }).then(function () {
        var plafond = M.usage.plafond;
        oublier(); M.usage.plafond = plafond;
        return ouvreRayon();
      }).then(sauve);
    },
    oublier: oublier, _deRoute: deRoute, _portee: PORTEE
  };

  /* ================================================================== 5. le sol d’une partie */
  /*
   * creer({base, physique, origine?, detail?}) → E. `origine` : l’objet vivant du monde (absent : E en fait un, à (0, 0)) ; E.deplacer est seule à le modifier.
   * `detail` : function (id) → Promise<D | null>, charge.detail à défaut : les voies de circulation et les aires des aéroports proches, pour le type de sol 'voie'.
   *
   * Le monde est découpé en cases de 4 096 m (les tuiles les plus fines) ; chaque case retient la tuile la plus fine posée chez elle et les pistes qui la touchent.
   * Tout se calcule en absolu : un glissement de l’origine ne change pas un bit des hauteurs. Dans la zone détaillée, sa physique répond.
   */
  var CASE = 4096, LARGE_ZONE = 28672, HAUT_ZONE = 20480, RACCORD = 3000, COUTURE = 24, LISIERE = 24;
  /* part construite (tuile `bati`, 0 à 15) → densité de ville au sens de la zone (routes et bâtiments, 0 à 1) : calé sur les tuiles qui couvrent la zone */
  var VILLE = [0, 0.17, 0.23, 0.28, 0.32, 0.36, 0.4, 0.44, 0.48, 0.52, 0.56, 0.6, 0.64, 0.69, 0.75, 0.85];
  /* rivage de la Méditerranée et de ses voisines, à grands traits (longitude, latitude), et ce que la mer y adoucit : 1 en plein sud, moins au fond de l’Adriatique ou en mer Noire */
  var COTES = [[-9, 37, 0.75], [-6, 36.5, 0.9], [-2, 36.8, 1], [-0.3, 39, 1], [0.8, 40.8, 1], [3.1, 42.2, 1], [4.2, 43.4, 1], [6.5, 43.2, 1], [8.3, 44.2, 1], [10.2, 43.5, 1], [12, 42, 1], [14.3, 40.7, 1], [16, 38.5, 1], [18, 40.2, 1], [16, 42, 0.95],
    [13.5, 43.8, 0.85], [12.4, 45.3, 0.6], [13.8, 45.2, 0.65], [16.4, 43.5, 0.95], [19.3, 41.5, 1], [21, 38.5, 1], [23, 36.6, 1], [23.8, 38, 1], [23, 40.4, 0.95], [26, 40.7, 0.9], [29, 41, 0.75], [27, 38.4, 1], [28.3, 36.8, 1], [30.7, 36.8, 1], [34, 36.2, 1], [35.8, 35, 1],
    [34.8, 32, 1], [30, 31.3, 1], [22, 32.5, 1], [13, 32.8, 1], [10.5, 34.5, 1], [10, 37, 1], [3, 36.8, 1], [-3, 35.2, 1], [-7.6, 33.6, 0.8], [2.8, 39.6, 1], [9, 42, 1], [9, 40, 1], [14, 37.5, 1], [25, 35.2, 1], [33.2, 35, 1], [34, 44.6, 0.55], [39.7, 43.6, 0.5], [28, 43, 0.55]];
  var cotes = null;
  function latitude(l) { return l < 36 ? 0.1 : l > 66 ? 1 : 0.1 + 0.9 * (l - 36) / 30; }
  /* climat au niveau de la mer : 0 Méditerranée … 1 grand nord */
  function climatDe(X, Z) {
    var g = versGeo(X, Z), k, d, m = 0;
    if (!cotes) cotes = COTES.map(function (c) { var p = versMonde(c[0], c[1]); return [p.x, p.z, c[2]]; });
    for (k = 0; k < cotes.length; k++) { d = Math.sqrt(Math.pow(X - cotes[k][0], 2) + Math.pow(Z - cotes[k][1], 2)); if (d < 420000) m = Math.max(m, cotes[k][2] * (1 - outils().lisse(120000, 420000, d))); }
    k = latitude(g.lat);
    return k + (0.12 * k - k) * m;
  }

  function creer(o) {
    var B = o.base, ph = o.physique, prendDetail = o.detail === undefined ? charge.detail : o.detail, O = o.origine || { x: 0, z: 0 }, lisse = outils().lisse;
    var posees = [], version = 1, cases = [], k;
    for (k = 0; k < 10; k++) posees.push({});
    function cleDe(i, j) { return (i + 2048) * 4096 + j + 2048; }
    function couvre(X, Z) { return X >= -LARGE_ZONE && X <= LARGE_ZONE && Z >= -HAUT_ZONE && Z <= HAUT_ZONE; }

    /* ---------- les pistes, en absolu, prêtes au calcul ---------- */
    var fiches = {};
    function fiche(q) {
      var f = fiches[q.id], dx, dz, lg;
      if (f) return f;
      dx = q.b.x - q.a.x; dz = q.b.z - q.a.z; lg = Math.sqrt(dx * dx + dz * dz);
      f = fiches[q.id] = { id: q.id, aero: q.aero, X: q.a.x, Z: q.a.z, ax: 0, az: 0, ay: q.a.y, by: q.b.y, ux: dx / lg, uz: dz / lg, lg: lg, demi: q.largeur / 2, av0: q.avant[0] || 0, av1: q.avant[1] || 0, surface: q.surface };
      return f;
    }
    /* distance (m) d’un point absolu à la chaussée, bouts compris ; négative dessus ; AXE : sa position le long de la piste */
    var AXE = 0;
    function ecart(f, X, Z) {
      var x = X - f.X, z = Z - f.Z, t = x * f.ux + z * f.uz, s = Math.abs(z * f.ux - x * f.uz) - f.demi, e = Math.max(-f.av0 - t, t - f.lg - f.av1);
      AXE = t;
      return s > 0 && e > 0 ? Math.sqrt(s * s + e * e) : s > e ? s : e;
    }
    function altitude(f, t) { return f.ay + (f.by - f.ay) * (t < -f.av0 - 60 ? -f.av0 - 60 : t > f.lg + f.av1 + 60 ? f.lg + f.av1 + 60 : t) / f.lg; }

    /* ---------- les cases ---------- */
    for (k = 0; k < 4096; k++) cases.push({ version: 0, i: 1e9, j: 0, x0: 0, z0: 0, x1: 0, z1: 0, t: null, h: null, np: 0, p: 0, tx: 0, tz: 0, fx: 0, fz: 0, lac: null, zone: false, bord: false, exact: 0, pistes: null, fine: 0, climat: -1 });
    var main = cases[0];
    function trouve(c) {
      var i, j, n, t, l;
      for (n = 0, t = null; n < 10 && !t; n++) t = posees[n][cleDe(c.i >> n, c.j >> n)] || null;
      c.t = t; c.h = t && t.h || null; c.lac = t && t.lac || null; c.exact = 0;
      if (c.h) { c.np = t.points; c.p = (t.points - 1) / t.C; c.tx = t.x0; c.tz = t.z0; c.fx = t.x0 + t.C; c.fz = t.z0 + t.C; }
      if (!c.zone && c.pistes) {
        /* une piste que la grille ne porte pas exactement (mailles larges, eau toute proche), ou qui en touche une autre : son altitude se calcule */
        if (!c.h || t.n > 2 || t.n === 2 && t.eau) c.exact = 2;
        else for (l = c.pistes, i = 0; i < l.length && !c.exact; i++) for (j = i + 1; j < l.length; j++) if (proches(l[i], l[j], 3 * t.pas)) { c.exact = 1; break; }
      }
      c.version = version;
      return c;
    }
    function proches(a, b, m) {
      var k, t;
      m += a.demi;
      for (k = 0; k <= 8; k++) { t = -a.av0 + (a.lg + a.av0 + a.av1) * k / 8; if (ecart(b, a.X + a.ux * t, a.Z + a.uz * t) < m + (a.lg + a.av0 + a.av1) / 16) return true; }
      return false;
    }
    function caseDe(X, Z) {
      var i = Math.floor(X / CASE), j = Math.floor(Z / CASE), c = cases[(i & 63) | (j & 63) << 6], l;
      if (c.i !== i || c.j !== j) {
        c.i = i; c.j = j; c.x0 = i * CASE; c.z0 = j * CASE; c.x1 = c.x0 + CASE; c.z1 = c.z0 + CASE; c.version = 0; c.climat = -1; c.fine = -2;
        c.zone = i >= -7 && i < 7 && j >= -5 && j < 5; c.bord = !c.zone && i >= -8 && i <= 7 && j >= -6 && j <= 5;
        c.pistes = null;
        if (!c.zone) {
          l = B.pistesPres(c.x0 + CASE / 2, c.z0 + CASE / 2, 9000, 1e9).map(fiche).filter(function (f) { return ecart(f, c.x0 + CASE / 2, c.z0 + CASE / 2) < CASE * 0.7072 + 400; });
          if (l.length) c.pistes = l;
        }
      }
      return c.version === version ? c : trouve(c);
    }
    function ici(X, Z) {
      var c = main;
      return X >= c.x0 && X < c.x1 && Z >= c.z0 && Z < c.z1 && c.version === version ? c : (main = caseDe(X, Z));
    }
    /* sans tuile : le relief lointain de la zone s’il va jusque-là, la mer sinon */
    function sans(X, Z) { return Math.abs(X) < 102400 && Math.abs(Z) < 102400 ? ph.hauteur(X, Z) : 0; }

    /* ---------- hauteur ---------- */
    /*
     * L’eau d’un lac, au-dessus de la maille. À côté de lui, un sommet sans niveau connu porte celui du lac, ou le sien s’il est plus bas : c’est ce que reçoit le nuanceur (europe-sol.js,
     * serrer). Au pied d’un lac plus haut que la vallée, on marche donc sur le talus que l’on voit, pas au fond.
     */
    function rive(L, H, q, n, fx, fz, r) {
      var k = fz >= fx ? q + n : q + 1, m = q + n + 1, a = L[q], b = L[k], d = L[m], l = a === a ? a : b === b ? b : d;
      if (l !== l) return r;
      if (a !== a) a = H[q] > 0 ? Math.min(l, H[q]) : 0;
      if (b !== b) b = H[k] > 0 ? Math.min(l, H[k]) : 0;
      if (d !== d) d = H[m] > 0 ? Math.min(l, H[m]) : 0;
      l = fz >= fx ? a + (b - a) * fz + (d - b) * fx : a + (b - a) * fx + (d - b) * fz;
      return l > r ? l : r;
    }
    function grille(c, X, Z) {
      var H = c.h, gx = (X - c.tx) * c.p, gz = (Z - c.tz) * c.p, m = c.np - 2, a = gx | 0, b = gz | 0, q, fx, fz, h0, h, h2, r;
      if (a > m) a = m; if (b > m) b = m;
      fx = gx - a; fz = gz - b; q = b * c.np + a; h0 = H[q]; h2 = H[q + c.np + 1];
      if (fz >= fx) { h = H[q + c.np]; r = h0 + (h - h0) * fz + (h2 - h) * fx; } else { h = H[q + 1]; r = h0 + (h - h0) * fx + (h2 - h) * fz; }
      if (c.lac) r = rive(c.lac, H, q, c.np, fx, fz, r);
      return r > 0 ? r : 0;
    }
    /*
     * D’une tuile à l’autre, les altitudes sont arrondies chacune à sa façon : un mètre d’écart en plaine, davantage en montagne. Une roue ne doit pas y buter : sur les derniers mètres chacune fait
     * la moitié du chemin. L’eau, elle, reste où elle est.
     */
    function auBord(c, X, Z) { return X - c.tx < LISIERE || c.fx - X < LISIERE || Z - c.tz < LISIERE || c.fz - Z < LISIERE; }
    function marche(c, X, Z, sx, sz) {                 // de combien la voisine est plus haute, à ce point du bord
      var v = caseDe(X + sx, Z + sz), a, b;
      if (v.zone || !v.h || v.t === c.t) return 0;
      a = grille(c, X, Z); b = grille(v, X, Z);
      return a > 0 && b > 0 ? b - a : 0;
    }
    function lisiere(c, X, Z, h) {
      var ex = X - c.tx < LISIERE ? c.tx : c.fx, ez = Z - c.tz < LISIERE ? c.tz : c.fz, u = 0.5 - Math.abs(X - ex) / (2 * LISIERE), v = 0.5 - Math.abs(Z - ez) / (2 * LISIERE), sx = ex > X ? 1 : -1, sz = ez > Z ? 1 : -1;
      if (u < 0) u = 0; if (v < 0) v = 0;
      if (u) h += u * (1 - v) * marche(c, ex, Z, sx, 0);
      if (v) h += v * (1 - u) * marche(c, X, ez, 0, sz);
      if (u && v) h += u * v * marche(c, ex, ez, sx, sz);
      return h;
    }
    /* au bord de la zone les deux reliefs n’ont pas les mêmes mailles : sur les derniers mètres, l’Europe épouse exactement celui de la zone */
    function couture(c, X, Z, h) {
      var px = borne(X, -LARGE_ZONE, LARGE_ZONE), pz = borne(Z, -HAUT_ZONE, HAUT_ZONE), d = Math.sqrt((X - px) * (X - px) + (Z - pz) * (Z - pz));
      return d < COUTURE ? Math.max(0, h + (ph.hauteur(px, pz) - (c.h ? grille(c, px, pz) : 0)) * (1 - d / COUTURE)) : h;
    }
    /* sur une chaussée, son altitude ; là où deux se croisent, de l’une à l’autre en quelques mètres, sans marche ; autour, le terrain reprend ses droits */
    function surPiste(c, X, Z, h) {
      var l = c.pistes, plein = c.exact === 2 ? 90 : 0, fondu = c.exact === 2 ? 160 : 15, bout = Math.exp(-(plein + fondu) / 6), som = 0, pds = 0, fort = 0, k, d, w;
      for (k = 0; k < l.length; k++) {
        d = ecart(l[k], X, Z); if (d >= plein + fondu) continue;
        w = 1 - lisse(plein, plein + fondu, d); if (w > fort) fort = w;
        w = Math.exp(-d / 6) - bout; som += w * altitude(l[k], AXE); pds += w;                   // « bout » : là où l’on cesse de la compter, une piste ne pèse déjà plus rien ; sinon, une marche
      }
      return fort ? h + (som / pds - h) * fort : h;
    }
    function hauteurAbs(X, Z) {
      var c = ici(X, Z), h;
      if (c.zone) return ph.hauteur(X, Z);
      h = c.h ? grille(c, X, Z) : c.t ? 0 : sans(X, Z);
      if (h > 0 && c.h && auBord(c, X, Z)) h = lisiere(c, X, Z, h);
      if (c.exact) h = surPiste(c, X, Z, h);
      return c.bord ? couture(c, X, Z, h) : h;
    }
    function hauteur(x, z) { return hauteurAbs(x + O.x, z + O.z); }
    function normale(x, z, s) {
      var X = x + O.x, Z = z + O.z, c = ici(X, Z), H = c.h, gx, gz, a, b, q, fx, fz, h0, h, h2, dx = 0, dz = 0, l;
      s = s || { x: 0, y: 1, z: 0 };
      if (c.zone) return ph.normale(X, Z, s);
      if (c.exact || c.bord || !H || auBord(c, X, Z)) { dx = (hauteurAbs(X + 1, Z) - hauteurAbs(X - 1, Z)) / 2; dz = (hauteurAbs(X, Z + 1) - hauteurAbs(X, Z - 1)) / 2; }
      else {
        gx = (X - c.tx) * c.p; gz = (Z - c.tz) * c.p; a = Math.min(gx | 0, c.np - 2); b = Math.min(gz | 0, c.np - 2); fx = gx - a; fz = gz - b; q = b * c.np + a; h0 = H[q]; h2 = H[q + c.np + 1];
        if (fz >= fx) { h = H[q + c.np]; dx = h2 - h; dz = h - h0; } else { h = H[q + 1]; dx = h - h0; dz = h2 - h; }
        h = h0 + dx * fx + dz * fz;
        if (h <= 0 || c.lac && grille(c, X, Z) > h + 1e-6) dx = dz = 0;                      // le plan d’eau
        dx *= c.p; dz *= c.p;
      }
      l = 1 / Math.sqrt(1 + dx * dx + dz * dz);
      s.x = -dx * l; s.y = l; s.z = -dz * l;
      return s;
    }

    /* ---------- les couches ---------- */
    /* lecture douce d’une couche de n × n cases, à travers une table : entre les centres des cases, prolongée jusqu’au bord de la tuile */
    function couche(v, n, table, t, X, Z) {
      var p = n / t.C, gx = (X - t.x0) * p - 0.5, gz = (Z - t.z0) * p - 0.5, a = gx | 0, b = gz | 0, fx, fz, q;
      if (a > n - 2) a = n - 2; if (b > n - 2) b = n - 2;
      fx = gx - a; fz = gz - b; q = b * n + a;
      return (table[v[q]] * (1 - fx) + table[v[q + 1]] * fx) * (1 - fz) + (table[v[q + n]] * (1 - fx) + table[v[q + n + 1]] * fx) * fz;
    }
    /* distance au rivage, en mètres, bornée à ± 254 comme dans la zone : une table par niveau */
    var RIVE = [], n, v;
    for (n = 0; n < 10; n++) for (RIVE.push(new Float32Array(32)), v = 0; v < 32; v++) RIVE[n][v] = v === 0 ? -254 : v === 31 ? 254 : borne((v - 16) * CASE * Math.pow(2, n) / 512, -254, 254);
    function rivageAbs(X, Z) {
      var c = ici(X, Z), t = c.t;
      if (c.zone) return ph.distRivage(X, Z);
      if (!t) return sans(X, Z) > 0.5 ? 254 : -254;
      return t.mer ? -254 : t.eau ? borne(couche(t.eau, 128, RIVE[t.n], t, X, Z), -254, 254) : 254;
    }
    function distRivage(x, z) { return rivageAbs(x + O.x, z + O.z); }
    function densiteVille(x, z) {
      var X = x + O.x, Z = z + O.z, c = ici(X, Z), t = c.t;
      if (c.zone) return ph.densiteVille(X, Z);
      return t && t.bati ? borne(couche(t.bati, t.batiCote, VILLE, t, X, Z), 0, 1) : 0;
    }
    function climatCase(c) { return c.climat >= 0 ? c.climat : (c.climat = climatDe(c.x0 + CASE / 2, c.z0 + CASE / 2)); }
    function climat(x, z) {
      var X = x + O.x, Z = z + O.z, k = climatCase(ici(X, Z)) + hauteurAbs(X, Z) / 2600;
      return k < 1 ? k : 1;
    }
    /*
     * Couvert d’arbres : 0 à 63, plus l’essence × 64 (0 feuillus, 1 conifères, 2 vergers, 3 maquis), comme dans la zone. Les bois viennent de la tuile ; leur lisière suit
     * les taches sombres de la photo quand on l’a. L’essence se tire du climat et de l’altitude, par bosquets de 128 m.
     */
    var BOIS = [0, 0.1, 0.2, 0.32, 0.45, 0.6, 0.78, 1];
    function hache(i, j) { var h = Math.imul(i, 0x27d4eb2d) ^ Math.imul(j, 0x165667b1); h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d); h = Math.imul(h ^ (h >>> 12), 0x297a2d39); return ((h ^ (h >>> 15)) >>> 0) / 4294967296; }
    function vegetation(x, z) {
      var X = x + O.x, Z = z + O.z, c = ici(X, Z), t = c.t, p, k, h, u;
      if (c.zone) return ph.vegetation(X, Z);
      if (!t || !t.bois) return 0;
      p = borne(couche(t.bois, 64, BOIS, t, X, Z), 0, 1);
      if (p > 0.02 && p < 0.98 && t.sombre) p = borne(p + (t.sombre[(Math.floor((Z - t.z0) * 128 / t.C) << 7) + Math.floor((X - t.x0) * 128 / t.C)] / 127 - 1) * 0.9 * Math.min(1, 4 * p * (1 - p) + 0.3), 0, 1);
      p = Math.round(p * 63);
      if (!p) return 0;
      h = hauteurAbs(X, Z); k = climatCase(c); u = hache(Math.floor(X / 128), Math.floor(Z / 128));
      if (k > 0.2) return p | (u < 0.06 + 0.92 * lisse(0.48, 0.85, k + h / 1800) ? 64 : 0);
      return p | (u < (h > 1400 ? 0.8 : h > 900 ? 0.5 : 0.4) ? 64 : h < 900 && p < 40 ? 192 : 0);
    }
    /* couleur moyenne du sol à cet endroit, d’après la photo (RVB 565), −1 sans photo. Fondue : entre les quatre points les plus proches, comme le sol à l’écran (RVB 888) */
    function couleurSol(x, z, fondue) {
      var X = x + O.x, Z = z + O.z, t = ici(X, Z).t, c = t && t.teinte, a, b, i, j, p, q, d, e;
      if (!c) return -1;
      a = (X - t.x0) * 128 / t.C; b = (Z - t.z0) * 128 / t.C;
      if (!fondue) return c[(Math.floor(b) << 7) + Math.floor(a)];
      a = Math.max(0, Math.min(127, a - 0.5)); b = Math.max(0, Math.min(127, b - 0.5)); i = Math.min(126, Math.floor(a)); j = Math.min(126, Math.floor(b)); a -= i; b -= j; i += j << 7;
      p = c[i]; q = c[i + 1]; d = c[i + 128]; e = c[i + 129];
      return Math.round(8 * entre(p >> 11, q >> 11, d >> 11, e >> 11, a, b) + 3.5) << 16 | Math.round(4 * entre(p >> 5 & 63, q >> 5 & 63, d >> 5 & 63, e >> 5 & 63, a, b) + 1.5) << 8 |
        Math.round(8 * entre(p & 31, q & 31, d & 31, e & 31, a, b) + 3.5);
    }
    function entre(p, q, d, e, a, b) { return (p * (1 - a) + q * a) * (1 - b) + (d * (1 - a) + e * a) * b; }

    /* ---------- pistes, voies, type de sol ---------- */
    function pisteAbs(X, Z, m) {
      var c = ici(X, Z), l, k, q;
      if (c.zone) { q = ph.piste(X, Z, m); if (q) return fiche(B.piste(q.id)); }
      for (l = c.pistes, k = 0; l && k < l.length; k++) if (Math.abs((Z - l[k].Z) * l[k].ux - (X - l[k].X) * l[k].uz) <= l[k].demi + m && (q = (X - l[k].X) * l[k].ux + (Z - l[k].Z) * l[k].uz) >= -l[k].av0 - m && q <= l[k].lg + l[k].av1 + m) return l[k];
      return null;
    }
    function piste(x, z, m) {
      var f = pisteAbs(x + O.x, z + O.z, m || 0);
      if (f) { f.ax = f.X - O.x; f.az = f.Z - O.z; }
      return f;
    }
    /* les voies et les aires d’un aéroport, rangées par carrés de 64 m : numéro de carré → [segment ou contour…] */
    var terrains = {}, TOURNE = 0;
    function poserDetail(D) {
      var a = D && B.aeroport(D.id), g = {}, k;
      if (!a) return;
      function dans(x0, z0, x1, z1, q) { var i, j, c; for (i = Math.floor(x0 / 64); i <= Math.floor(x1 / 64); i++) for (j = Math.floor(z0 / 64); j <= Math.floor(z1 / 64); j++) { c = cleDe(i, j); (g[c] = g[c] || []).push(q); } }
      D.voies.forEach(function (v) {
        var p = v.p, r = v.l / 2, k, q;
        for (k = 0; k + 3 < p.length; k += 2) { q = { x: p[k], z: p[k + 1], dx: p[k + 2] - p[k], dz: p[k + 3] - p[k + 1], r2: r * r, p: null }; dans(Math.min(p[k], p[k + 2]) - r, Math.min(p[k + 1], p[k + 3]) - r, Math.max(p[k], p[k + 2]) + r, Math.max(p[k + 1], p[k + 3]) + r, q); }
      });
      D.aires.forEach(function (s) {
        var p = s.p, k, x0 = 1e9, z0 = 1e9, x1 = -1e9, z1 = -1e9;
        for (k = 0; k < p.length; k += 2) { x0 = Math.min(x0, p[k]); x1 = Math.max(x1, p[k]); z0 = Math.min(z0, p[k + 1]); z1 = Math.max(z1, p[k + 1]); }
        if (p.length > 5) dans(x0, z0, x1, z1, { p: p });
      });
      terrains[D.id] = { x: a.x, z: a.z, g: g };
      for (k in terrains) if (Math.pow(terrains[k].x - a.x, 2) + Math.pow(terrains[k].z - a.z, 2) > 1.6e9) delete terrains[k];          // à plus de 40 km de celui-ci : loin derrière
    }
    function voie(X, Z) {
      var id, T, l, k, q, x, z, u, dx, dz, p, i, j, dedans;
      for (id in terrains) {
        T = terrains[id]; x = X - T.x; z = Z - T.z;
        if (x > 9000 || x < -9000 || z > 9000 || z < -9000) continue;
        l = T.g[cleDe(Math.floor(x / 64), Math.floor(z / 64))];
        for (k = 0; l && k < l.length; k++) {
          q = l[k]; p = q.p;
          if (!p) { dx = x - q.x; dz = z - q.z; u = q.dx * q.dx + q.dz * q.dz; u = u ? borne((dx * q.dx + dz * q.dz) / u, 0, 1) : 0; dx -= q.dx * u; dz -= q.dz * u; if (dx * dx + dz * dz <= q.r2) return true; continue; }
          for (dedans = false, i = 0, j = p.length - 2; i < p.length; j = i, i += 2) if (p[i + 1] > z !== p[j + 1] > z && x < (p[j] - p[i]) * (z - p[i + 1]) / (p[j + 1] - p[i + 1]) + p[i]) dedans = !dedans;
          if (dedans) return true;
        }
      }
      return false;
    }
    /*
     * De l’eau, telle que js/sim/europe-sol.js la montre. La carte de l’eau déborde sur la berge, que les mailles adoucissent : nettement plus haut que l’eau, c’est de la terre. Un fleuve plus étroit
     * qu’une de ses cases, lui, n’y laisse qu’un creux en V, sans toucher zéro : là où la distance remonte des deux côtés mais reste basse devant et derrière, l’axe est au milieu ; ce qui manque de
     * distance sur les côtés donne la largeur. y : altitude du sol ; raide : sa pente.
     */
    var COS = [], SIN = [], bouts = new Float64Array(8);
    for (k = 0; k < 8; k++) { COS.push(Math.cos(k * Math.PI / 8)); SIN.push(Math.sin(k * Math.PI / 8)); }
    function nappe(c, k) {                               // le niveau de l’eau à un sommet : le lac ; à défaut la mer, ou le sol lui-même loin d’elle
      var H = c.h, n = c.np, l = c.lac ? c.lac[k] : NaN;
      return l === l ? l : H[k] > 0 && !(H[k - 1] <= 0 || H[k + 1] <= 0 || H[k - n] <= 0 || H[k + n] <= 0 || H[k - n - 1] <= 0 || H[k + n + 1] <= 0) ? H[k] : 0;
    }
    function mouille(c, X, Z, y, raide) {
      var t = c.t, d = rivageAbs(X, Z), k, i, l, m, u, v, f, g, e, n;
      if (d < 0) {
        if (!c.h) return true;
        u = (X - c.tx) * c.p; v = (Z - c.tz) * c.p; i = Math.min(u | 0, c.np - 2); k = Math.min(v | 0, c.np - 2); u -= i; v -= k; k = k * c.np + i;
        l = nappe(c, k) * (1 - Math.max(u, v)) + nappe(c, v >= u ? k + c.np : k + 1) * Math.abs(u - v) + nappe(c, k + c.np + 1) * Math.min(u, v);
        return y - l < 0.6 + 0.00024 * t.C;
      }
      if (!t || !t.eau || t.n > 3 || raide > 0.2) return false;
      n = 1 << t.n; l = Math.max(60, 27.2 * n);
      if (d > l) return false;
      for (m = -1e9, k = 0; k < 8; k++) {
        u = COS[k] * l; v = SIN[k] * l; f = rivageAbs(X + u, Z + v); g = rivageAbs(X - u, Z - v); bouts[k] = Math.max(f, g);
        if (f + g > m) { m = f + g; e = Math.abs(f - g) / 2; i = k; }
      }
      n = Math.max(9, 8.8 * n);
      return d + (Math.min(0, e - n - d)) * lisse(0.12, 0.3, (m / 2 - d) / l) * (1 - lisse(0.5, 0.8, bouts[(i + 4) & 7] / l)) * (1 - lisse(2, 3, e / n)) < 0;
    }
    /* sol() rend un objet d’une petite réserve : aucun déchet, valable le temps d’une image */
    var reserve = [], nn = { x: 0, y: 1, z: 0 };
    for (k = 0; k < 24; k++) reserve.push({ y: 0, nx: 0, ny: 1, nz: 0, type: 'terre', piste: null, surface: null });
    function sol(x, z, s) {
      var X = x + O.x, Z = z + O.z, c = ici(X, Z), f, g;
      s = s || reserve[TOURNE = (TOURNE + 1) % 24];
      if (c.zone) { ph.sol(X, Z, s); s.surface = s.piste ? B.piste(s.piste).surface : null; return s; }
      s.y = hauteurAbs(X, Z); normale(x, z, nn); s.nx = nn.x; s.ny = nn.y; s.nz = nn.z;
      f = pisteAbs(X, Z, 0); s.piste = f ? f.id : null; s.surface = f ? f.surface : null;
      if (f) s.type = 'piste';
      else if (voie(X, Z)) { s.type = 'voie'; s.surface = 'dur'; }                            // avant la mer : le bord d’un quai peut passer pour de l’eau
      else if (mouille(c, X, Z, s.y, Math.sqrt(1 / (s.ny * s.ny) - 1))) s.type = 'mer';
      else if (pisteAbs(X, Z, 170)) s.type = 'herbe';
      else { g = vegetation(x, z); f = (g & 63) / 63; s.type = f > 0.45 && g >> 6 < 2 ? 'foret' : densiteVille(x, z) > 0.42 ? 'ville' : f > 0.12 ? 'herbe' : 'terre'; }
      return s;
    }

    /* ---------- les tuiles ---------- */
    /* la surface d’une tuile, H : ses hauteurs ; mêmes triangles que grille() ; l’eau est à 0 */
    function surface(H, t, X, Z) {
      var np = t.points, gx = (X - t.x0) / t.pas, gz = (Z - t.z0) / t.pas, a = Math.min(np - 2, Math.floor(gx)), b = Math.min(np - 2, Math.floor(gz)), q = b * np + a;
      gx -= a; gz -= b;
      return Math.max(0, gz >= gx ? H[q] * (1 - gz) + H[q + np] * (gz - gx) + H[q + np + 1] * gx : H[q] * (1 - gx) + H[q + 1] * (gx - gz) + H[q + np + 1] * gz);
    }
    /*
     * Là où la voisine de même niveau n’existe pas, un étage plus large prend le relais pour toujours : la tuile le rejoint exactement au bord, sur un quart de son côté. Chaque point se règle sur toutes
     * les cases manquantes autour de lui, si bien que deux tuiles voisines font la même chose à leur bord commun. Ni l’eau ni les abords des pistes ne bougent. La mère est toujours posée avant.
     */
    var som = new Float32Array(16641), pds = new Float32Array(16641), fort = new Float32Array(16641), marches = new Float32Array(129);
    function rejoint(t) {
      var H = t.h, np = t.points, p = t.pas, n = t.n, tenu = t.tenu, nk = (np - 1) / 4, di, dj, a, b, m, A, i, j, i0, i1, j0, j1, d, w, h, v, k, l, fait = false;
      if (t.rejoint) return;
      t.rejoint = true; t.tenu = null;
      function manque(di, dj) {                        // l’ancêtre à rejoindre au-delà de ce bord ou de ce coin, s’il y a lieu
        a = t.i + di; b = t.j + dj; m = B.tuile(n, a, b); A = m === 1 && tuile(n + 1, a >> 1, b >> 1);          // une fausse pleine mer n’est pas une voisine : sa mère la garde
        if (m === 2 || m === 1 && (!A || tuileMer(n, a, b, A)) || couvre(a * t.C + 1, b * t.C + 1) && couvre((a + 1) * t.C - 1, (b + 1) * t.C - 1)) return null;
        for (m = 1; n + m < 10 && !B.tuile(n + m, a >> m, b >> m); m++);
        A = n + m < 10 && B.tuile(n + m, a >> m, b >> m) === 2 ? tuile(n + m, t.i >> m, t.j >> m) : null;
        return A && A.h ? A : null;
      }
      for (dj = -1; dj < 2; dj++) for (di = -1; di < 2; di++) {
        if (!di && !dj || !manque(di, dj)) continue;
        if (!fait) { fait = true; for (k = np * np; k--;) som[k] = pds[k] = fort[k] = 0; }
        for (m = 0; m < (di && dj ? 1 : np); m++) {    // la marche à effacer, le long de ce bord
          a = di < 0 ? 0 : di > 0 ? np - 1 : m; b = dj < 0 ? 0 : dj > 0 ? np - 1 : m; h = H[b * np + a]; v = h > 0 ? surface(A.h, A, t.x0 + a * p, t.z0 + b * p) : 0;
          marches[m] = v > 0 ? v - h : 0;
        }
        i0 = di > 0 ? np - 1 - nk : 0; i1 = di < 0 ? nk : np - 1; j0 = dj > 0 ? np - 1 - nk : 0; j1 = dj < 0 ? nk : np - 1;
        for (j = j0; j <= j1; j++) for (b = dj < 0 ? j : dj > 0 ? np - 1 - j : 0, i = i0; i <= i1; i++) {
          a = di < 0 ? i : di > 0 ? np - 1 - i : 0; d = a * a + b * b;
          if (d >= nk * nk) continue;
          k = j * np + i; w = 1 - lisse(0, nk, Math.sqrt(d)); if (w > fort[k]) fort[k] = w;
          w /= d + 1e-5; pds[k] += w; som[k] += w * marches[di && dj ? 0 : di ? j : i];
        }
      }
      if (!fait) return;
      a = t.x0 + t.C / 2; b = t.z0 + t.C / 2;
      l = n > 4 ? [] : B.pistesPres(a, b, t.C * 0.7072 + 6000, 1e9);
      for (m = 0; m < l.length; m++) {                 // rien ne bouge à moins de 110 m d’une piste, ni aucun des sommets qu’elle tient (une maille large en a plus loin)
        A = fiche(l[m]); a = A.av0 + 420; b = A.lg + A.av1 + 420; d = A.demi + 420;
        i0 = Math.max(0, Math.ceil((A.X + Math.min(-A.ux * a, A.ux * b) - d - t.x0) / p)); i1 = Math.min(np - 1, Math.floor((A.X + Math.max(-A.ux * a, A.ux * b) + d - t.x0) / p));
        j0 = Math.max(0, Math.ceil((A.Z + Math.min(-A.uz * a, A.uz * b) - d - t.z0) / p)); j1 = Math.min(np - 1, Math.floor((A.Z + Math.max(-A.uz * a, A.uz * b) + d - t.z0) / p));
        for (j = j0; j <= j1; j++) for (i = i0; i <= i1; i++) { k = j * np + i; if (pds[k]) fort[k] *= lisse(110, 420, ecart(A, t.x0 + i * p, t.z0 + j * p)); }
      }
      for (k = np * np; k--;) if (pds[k] && H[k] > 0 && !(tenu && tenu[k])) { d = Math.max(0.8, H[k] + som[k] / pds[k] * fort[k]) - H[k]; H[k] += d; if (t.lac) t.lac[k] += d; }
    }
    function bornes(t) {
      for (var H = t.h, k = 0, bas = 1e9, haut = 0; k < H.length; k++) { if (H[k] < bas) bas = H[k]; if (H[k] > haut) haut = H[k]; }
      t.mini = Math.max(0, bas); t.maxi = haut;
    }
    /* le bord de la zone : dedans, les sommets de la zone ; dehors, l’écart au bord s’efface sur 3 km */
    function raccorde(t) {
      var G = ph.grille, H = t.h, np = t.points, p = t.pas, own, i, j, X, Z, px, pz, d, k;
      if (t.raccord || t.x0 > LARGE_ZONE + RACCORD || t.x0 + t.C < -LARGE_ZONE - RACCORD || t.z0 > HAUT_ZONE + RACCORD || t.z0 + t.C < -HAUT_ZONE - RACCORD) return;
      function zone(X, Z) { return G.H[Math.round((Z + HAUT_ZONE) / G.pas) * G.nx + Math.round((X + LARGE_ZONE) / G.pas)]; }
      own = new Float32Array(H);
      for (j = 0; j < np; j++) for (i = 0; i < np; i++) {
        X = t.x0 + i * p; Z = t.z0 + j * p; k = j * np + i; px = borne(X, -LARGE_ZONE, LARGE_ZONE); pz = borne(Z, -HAUT_ZONE, HAUT_ZONE); d = Math.sqrt((X - px) * (X - px) + (Z - pz) * (Z - pz));
        if (!d) { H[k] = zone(X, Z); if (t.lac) t.lac[k] = NaN; }
        else if (d < RACCORD && own[k] > 0) { d = (ph.hauteur(px, pz) - surface(own, t, px, pz)) * (1 - lisse(0, RACCORD, d)); H[k] = Math.max(0.8, own[k] + d); if (t.lac) t.lac[k] += H[k] - own[k]; }
      }
      t.raccord = true;
    }
    function poser(t) {
      if (!t || !t.cle) return;
      if (t.h) { rejoint(t); raccorde(t); bornes(t); }
      posees[t.n][cleDe(t.i, t.j)] = t; version++;
    }
    function oter(n, i, j) { if (posees[n] && posees[n][cleDe(i, j)]) { delete posees[n][cleDe(i, j)]; version++; } }
    function tuile(n, i, j) { return posees[n] && posees[n][cleDe(i, j)] || null; }
    /* niveau de la tuile qui répond ici : 0 dans la zone, −1 sans rien */
    function niveau(x, z) { var c = ici(x + O.x, z + O.z); return c.zone ? 0 : c.t ? c.t.n : -1; }
    /* la tuile la plus fine qui existe ici est-elle là (ou refusée pour de bon : hors ligne, abîmée) ? */
    function solPret(x, z) {
      var c = ici(x + O.x, z + O.z), t = c.t, f;
      if (c.zone) return true;
      if (!t) return false;
      if (t.mer) return true;
      if (c.fine === -2) c.fine = B.plusFine(c.x0 + CASE / 2, c.z0 + CASE / 2);
      if (t.n <= c.fine || charge.refusee(t.n, t.i, t.j)) return true;
      f = B.famille(t.n, t.i, t.j);                                                      // « pleine mer » plus bas, et pourtant c’est elle qui répond : rien de plus fin (voir tuileMer)
      return !!f && f.etats[(x + O.x - t.x0 >= t.C / 2 ? 1 : 0) + (z + O.z - t.z0 >= t.C / 2 ? 2 : 0)] === 1;
    }

    /* ---------- la liste vivante des pistes : copies locales, refaites depuis l’absolu ---------- */
    var liste = [], parId = {}, vuX = 1e9, vuZ = 1e9, vues = {}, relance = 0;          // relance : l’heure de redemander un détail que le réseau a perdu
    function place(q, p) { q.a.x = p.a.x - O.x; q.a.z = p.a.z - O.z; q.b.x = p.b.x - O.x; q.b.z = p.b.z - O.z; }
    function copie(p) { var q = {}, k; for (k in p) q[k] = p[k]; q.a = { x: 0, y: p.a.y, z: 0 }; q.b = { x: 0, y: p.b.y, z: 0 }; place(q, p); return q; }
    function voirDetails(X, Z) {
      if (!prendDetail) return;
      B.pres(X, Z, 9000).forEach(function (e) {
        var a = e.a, p;
        if (!a.detail || a.zone || vues[a.id] || terrains[a.id]) return;
        vues[a.id] = true;
        p = prendDetail(a.id);
        if (p && p.then) p.then(function (D) { vues[a.id] = false; if (D) poserDetail(D); else vues[a.id] = true; }, function () { vues[a.id] = false; relance = Date.now() + 8000; });
      });
    }
    function suivre(x, z) {
      var X = x + O.x, Z = z + O.z, neuves, ids, change, k;
      if (relance && Date.now() > relance) { relance = 0; voirDetails(X, Z); }
      if (Math.pow(X - vuX, 2) + Math.pow(Z - vuZ, 2) < 2.5e7) return false;
      vuX = X; vuZ = Z; charge.autour(X, Z); voirDetails(X, Z);
      neuves = B.pistesPres(X, Z, 60000, 160).slice(0, 160); ids = {}; change = neuves.length !== liste.length;
      for (k = 0; k < neuves.length; k++) { ids[neuves[k].id] = parId[neuves[k].id] || copie(neuves[k]); if (!parId[neuves[k].id]) change = true; }
      parId = ids; liste.length = 0;
      for (k = 0; k < neuves.length; k++) liste.push(ids[neuves[k].id]);
      return change;
    }
    function deplacer(dx, dz) {
      O.x += dx; O.z += dz;
      for (var k = 0; k < liste.length; k++) place(liste[k], B.piste(liste[k].id));
    }

    return {
      origine: O, base: B, ph: ph, pistes: liste, hauteur: hauteur, normale: normale, sol: sol, distRivage: distRivage, vent: ph.ventSur({ hauteur: hauteur, distRivage: distRivage, origine: O }), vegetation: vegetation, densiteVille: densiteVille,
      piste: piste, dedans: function (x, z) { return couvre(x + O.x, z + O.z); }, couleurSol: couleurSol, climat: climat, solPret: solPret, niveau: niveau,
      poser: poser, oter: oter, tuile: tuile, poserDetail: poserDetail, suivre: suivre, deplacer: deplacer
    };
  }

  GG.sim.europe = {
    versMonde: versMonde, versGeo: versGeo, gamma: gamma, declinaison: declinaison, nord: nord, dansZone: dansZone, simple: simple,
    lireBase: lireBase, lireFamille: lireFamille, lireDetail: lireDetail, tuileMer: tuileMer, charge: charge, creer: creer, PISTES_ZONE: ZONE,
    /* de la tuile brute à la tuile finie (hauteurs) : ce que fait l’ouvrier ; ancetre : {n, i, j, relief} d’une ancêtre, pour une tuile sans relief */
    finir: function (B, brute, ancetre) { return tuiles().finir(brute, ancetre || null, pistesDeTuile(B, brute.n, brute.i, brute.j)); }
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = GG.sim.europe;
})(typeof self !== 'undefined' ? self : globalThis);
