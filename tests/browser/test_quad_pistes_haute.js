/*
 * « Crampons » : toutes les pistes des trois terrains, en « haute » (la « normale » et les explications : test_quad_pistes.js).
 *   GG_URL=http://localhost:8642/index.html node tests/browser/test_quad_pistes_haute.js [barnabe] [esterel] [esteron]
 */
process.argv.push('haute');
require('./test_quad_pistes.js');
