/*
 * « Crampons » sur un téléphone lent : la machine est encombrée exprès pendant que la partie s’ouvre ; l’image ne doit pas se couper.
 *   node tests/safari/crampons_lent.js mac|iphone      le reste est celui de crampons.js, sur une partie
 */
'use strict';
process.env.GG_FREIN = process.env.GG_FREIN || '9'; process.env.GG_PARTIES = process.env.GG_PARTIES || 'riviere'; process.env.GG_SECONDES = process.env.GG_SECONDES || '10';
require('./crampons.js');
