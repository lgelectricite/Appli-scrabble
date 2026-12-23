/*
 * GGgames — Corniche : fabrique les tracés du menu (js/games/voiture.js, entre les deux repères « TRACÉS »). À relancer si les routes ou les trajets changent :
 *   node tests/outils/carte-voiture.js            récrit le bloc dans js/games/voiture.js
 *   node tests/outils/carte-voiture.js voir       dit seulement ce qu’il pèse
 * Rivage et relief : data/cote-azur ; axes et altitudes : data/corniche/reseau.bin ; trajets : les 26 missions et les 14 coins du défi du jour.
 */
'use strict';
const fs = require('fs'), path = require('path'), RAC = path.join(__dirname, '..', '..');
globalThis.GG = globalThis.GG || { byId: {}, register() {} };
const MV = require(RAC + '/js/sim/voiture-missions.js'), O = require(RAC + '/js/sim/outils.js'), J = require(RAC + '/js/games/voiture.js');
const INDEX = JSON.parse(fs.readFileSync(RAC + '/data/corniche/corniche.json', 'utf8')), CIBLE = RAC + '/js/games/voiture.js';
const l=f=>{const b=fs.readFileSync(RAC + '/data/'+f);return O.lirePaquet(b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength));};
const X0=5200,X1=18900,Z0=-12200,Z1=-1900,U=8;const W=(X1-X0)/U,H=(Z1-Z0)/U;const cx=x=>(x-X0)/U,cy=z=>(z-Z0)/U;
const riv=l('cote-azur/rivage.bin'),rel=l('cote-azur/relief.bin');
const D=(i,j)=>(riv.d[j*3584+i]-128)*2, Y=(i,j)=>rel.y[j*1793+i]*0.25;
function dp(P,t){if(P.length<3)return P;const G=new Uint8Array(P.length);G[0]=G[P.length-1]=1;const S=[[0,P.length-1]];while(S.length){const [a,b]=S.pop();let m=0,k=-1;const ax=P[a][0],ay=P[a][1],dx=P[b][0]-ax,dy=P[b][1]-ay,L=dx*dx+dy*dy;for(let i=a+1;i<b;i++){let u=L?((P[i][0]-ax)*dx+(P[i][1]-ay)*dy)/L:0;u=Math.max(0,Math.min(1,u));const e=Math.hypot(P[i][0]-ax-u*dx,P[i][1]-ay-u*dy);if(e>m){m=e;k=i;}}if(m>t){G[k]=1;S.push([a,k],[k,b]);}}return P.filter((_,i)=>G[i]);}
function chemin(P,ferme,n){const q=v=>Math.round(v*n)/n;let x=q(P[0][0]),y=q(P[0][1]),s='M'+x+' '+y+'l',t='';for(let i=1;i<P.length;i++){const a=q(P[i][0]),b=q(P[i][1]),dx=q(a-x),dy=q(b-y);if(!dx&&!dy)continue;const f=v=>String(v).replace(/^(-?)0\./,'$1.');t+=(t&&dx>=0?' ':'')+f(dx)+(dy>=0?' ':'')+f(dy);x=a;y=b;}return s+t+(ferme?'z':'');}
// isolignes fermées (carrés de marche), les bords comptent comme « dehors »
function iso(F,pas,ox,oz,niv,minA,tol){
  const i0=Math.floor((X0-ox)/pas),i1=Math.ceil((X1-ox)/pas),j0=Math.floor((Z0-oz)/pas),j1=Math.ceil((Z1-oz)/pas);
  const V=(i,j)=>i<=i0||i>=i1||j<=j0||j>=j1?-1e-3:F(i,j)-niv;const seg=new Map();const key=p=>p[0].toFixed(3)+','+p[1].toFixed(3);
  const E=(i,j,a,b,c,d)=>{const u=a/(a-b);return [cx(ox+(i+c*u)*pas),cy(oz+(j+d*u)*pas)];};
  for(let j=j0;j<j1;j++)for(let i=i0;i<i1;i++){const a=V(i,j),b=V(i+1,j),c=V(i+1,j+1),d=V(i,j+1);const k=(a>0)|(b>0)<<1|(c>0)<<2|(d>0)<<3;if(!k||k===15)continue;
    const T=()=>E(i,j,a,b,1,0),R=()=>E(i+1,j,b,c,0,1),Bb=()=>E(i,j+1,d,c,1,0),Lg=()=>E(i,j,a,d,0,1);
    const S=(p,q)=>{seg.set(key(p),(seg.get(key(p))||[]).concat([[p,q]]));};
    switch(k){case 1:S(Lg(),T());break;case 2:S(T(),R());break;case 3:S(Lg(),R());break;case 4:S(R(),Bb());break;case 5:S(Lg(),T());S(R(),Bb());break;case 6:S(T(),Bb());break;case 7:S(Lg(),Bb());break;
      case 8:S(Bb(),Lg());break;case 9:S(Bb(),T());break;case 10:S(T(),R());S(Bb(),Lg());break;case 11:S(Bb(),R());break;case 12:S(R(),Lg());break;case 13:S(R(),T());break;case 14:S(T(),Lg());break;}}
  let out='',n=0;for(const [k0] of seg){let L=seg.get(k0);if(!L||!L.length)continue;const P=[];let s=L.pop();P.push(s[0]);while(s){P.push(s[1]);const nx=seg.get(key(s[1]));s=nx&&nx.length?nx.pop():null;}
    let A=0;for(let i=0;i<P.length;i++){const p=P[i],q=P[(i+1)%P.length];A+=p[0]*q[1]-q[0]*p[1];}if(Math.abs(A/2)<minA)continue;const m=Math.floor(P.length/2);const Q=dp(P.slice(0,m+1),tol).concat(dp(P.slice(m),tol).slice(1));n+=Q.length;out+=chemin(Q,true,1);}
  console.error('niveau',niv,n,'points',out.length,'octets');return out;}
const terre=iso(D,16,-28672,-20480,0,24,0.8);
const lv={n120:120,n260:260,n400:400,n540:540};const C={terre};for(const k in lv)C[k]=iso(Y,32,-28672,-20480,lv[k],160,3.2);
// routes : les tronçons des classes A et B, par classe
const r=require('./defis.js').charge();const s=r.nouveau();const RT={A:'',B:''};let np=0;
const vus={};for(const it of INDEX.itineraires){const P=MV.trajet({trajet:{it:it.id},etapes:[]},r);if(!P){console.error('sans',it.id);continue;}const c=/^(basse|moyenne|grande)$/.test(it.id)?'A':'B';const Q=[];for(let q=0;q<=P.long;q+=4){P.lire(Math.min(q,P.long),s);Q.push([cx(s.x),cy(s.z)]);}
  // on coupe ce qui a déjà été tracé
  let run=[];const pose=()=>{if(run.length>3){const R=dp(run,0.5);np+=R.length;RT[c]+=chemin(R,false,2);}run=[];};
  for(const p of Q){const k=Math.round(p[0]/1.5)+','+Math.round(p[1]/1.5);let deja=false;for(let a=-1;a<2&&!deja;a++)for(let b=-1;b<2;b++){const v=vus[(Math.round(p[0]/1.5)+a)+','+(Math.round(p[1]/1.5)+b)];if(v&&v!==it.id){deja=true;break;}}if(deja){run.push(p);pose();run=[p];continue;}vus[k]=it.id;run.push(p);}pose();}
console.error('routes',np,RT.A.length,RT.B.length);
const TR={},CA={};for(const M of J.MISSIONS){if(!M.trajet){let z=M.zone;if(z.lieu)z=Object.assign({},r.lieu(z.lieu));CA[M.id]=[Math.round(z.x),Math.round(z.z)];continue;}
  const P=MV.trajet(M,r);const Q=[];const fin=P.long-(M.trajet.apres||0);for(let q=0;q<=fin;q+=4){P.lire(q,s);Q.push([cx(s.x),cy(s.z)]);}TR[M.id]=chemin(dp(Q,0.6),false,2);P.lire(P.long*0.5,s);CA[M.id]=[Math.round(s.x),Math.round(s.z)];}
console.error('trajets',Object.values(TR).join('').length);
const CO={};MV.COINS.forEach(c=>{const P=MV.trajet({trajet:{it:c[1],de:{q:c[2]},a:{q:c[3]},sens:c[4]},etapes:[]},r);const Q=[];for(let q=0;q<=P.long;q+=4){P.lire(q,s);Q.push([cx(s.x),cy(s.z)]);}CO[c[0]]=chemin(dp(Q,0.6),false,2);});
console.error('coins', Object.values(CO).join('').length);
// le profil : longueur (km) et 40 hauteurs (m), du départ à l’arrivée
const PR = {};
for (const M of J.MISSIONS) if (M.trajet) {
  const P = MV.trajet(M, r), fin = P.long - (M.trajet.apres || 0), h = [];
  for (let i = 0; i <= 39; i++) { P.lire(fin * i / 39, s); h.push(Math.round(s.y)); }
  PR[M.id] = [Math.round(fin / 100) / 10, h];
}
// la voiture part d’un lieu : deux missions au même endroit gardent chacune leur repère, au départ du trajet
const BV = INDEX.lieux.filter((l) => /^bv-/.test(l.id)).map((l) => [l.id, l.nom]);
const lignes = (o) => '{\n' + Object.keys(o).map((k) => '    ' + k + ': ' + (typeof o[k] === 'string' ? "'" + o[k] + "'" : JSON.stringify(o[k]).replace(/,/g, ', '))).join(',\n') + '\n  }';
const bloc = '/* TRACÉS : début (tests/outils/carte-voiture.js) */\n' +
  '  var TERRE = [' + ['terre', 'n120', 'n260', 'n400', 'n540'].map((k) => "\n    '" + C[k] + "'").join(',') + '\n  ];\n' +
  "  var ROUTES = [\n    '" + RT.A + "',\n    '" + RT.B + "'\n  ];\n" +
  '  var TRAJETS = ' + lignes(TR) + ';\n  var COINTRACES = ' + lignes(CO) + ';\n' +
  '  /* le repère de chaque mission sur la carte, en mètres du décor */\n  var REPERES = { ' + Object.keys(CA).map((k) => k + ': [' + CA[k].join(', ') + ']').join(', ') + ' };\n' +
  '  /* longueur (km) et quarante hauteurs (m), du départ à l’arrivée */\n  var PROFILS = ' + lignes(PR) + ';\n' +
  '  /* une carte postale par belvédère */\n  var BELVEDERES = [' + BV.map((b) => "['" + b[0] + "', '" + b[1].replace(/'/g, '’') + "']").join(', ') + '];\n  /* TRACÉS : fin */';
console.error('bloc', bloc.length, 'octets', W, H);
if (process.argv[2] !== 'voir') {
  const t = fs.readFileSync(CIBLE, 'utf8'), a = t.indexOf('/* TRACÉS : début'), fin2 = '/* TRACÉS : fin */', b = t.indexOf(fin2);
  if (a < 0 || b < 0) throw new Error('repères « TRACÉS » introuvables');
  fs.writeFileSync(CIBLE, t.slice(0, a) + bloc + t.slice(b + fin2.length));
}
