/*
 * Corniche, carrosseries : les trois calculs lourds de forme.py (appelés par ctypes, compilés à la première utilisation).
 *   simplifier : réduit un maillage en ne gardant que des sommets d'origine (donc exactement sur la surface, avec leur normale exacte).
 *                Mesure d'erreur : quadriques à six dimensions (position et normale), pour que les reflets ne se cassent pas.
 *                Les frontières de matière (étiquettes différentes de part et d'autre) et le bord ouvert ne bougent que le long d'eux-mêmes.
 *   occulter   : part de ciel vue par chaque point (rayons cosinus dans l'hémisphère, sol facultatif).
 *   toucher    : distance au premier obstacle d'un rayon.
 */
#include <cmath>
#include <cstdint>
#include <cstdlib>
#include <algorithm>
#include <queue>
#include <vector>
#include <unordered_map>
using std::vector;
typedef double D;

struct Q6 { D a[21], b[6], c; Q6() { for (auto &x : a) x = 0; for (auto &x : b) x = 0; c = 0; }
  void plus(const Q6 &o) { for (int i = 0; i < 21; i++) a[i] += o.a[i]; for (int i = 0; i < 6; i++) b[i] += o.b[i]; c += o.c; }
  D val(const D *p) const { D s = c; int k = 0; for (int i = 0; i < 6; i++) { s += 2 * b[i] * p[i]; for (int j = i; j < 6; j++, k++) s += a[k] * p[i] * p[j] * (i == j ? 1 : 2); } return s; } };

static void quadTri(Q6 &q, const D *p, const D *r, const D *s, D w) {
  D e1[6], e2[6], l = 0, d = 0; for (int i = 0; i < 6; i++) { e1[i] = r[i] - p[i]; l += e1[i] * e1[i]; } l = sqrt(l); if (l < 1e-12) return; for (auto &x : e1) x /= l;
  for (int i = 0; i < 6; i++) d += e1[i] * (s[i] - p[i]); l = 0; for (int i = 0; i < 6; i++) { e2[i] = s[i] - p[i] - d * e1[i]; l += e2[i] * e2[i]; } l = sqrt(l); if (l < 1e-12) return; for (auto &x : e2) x /= l;
  D pe1 = 0, pe2 = 0, pp = 0; for (int i = 0; i < 6; i++) { pe1 += p[i] * e1[i]; pe2 += p[i] * e2[i]; pp += p[i] * p[i]; }
  int k = 0; for (int i = 0; i < 6; i++) { for (int j = i; j < 6; j++, k++) q.a[k] += w * ((i == j) - e1[i] * e1[j] - e2[i] * e2[j]); q.b[i] += w * (pe1 * e1[i] + pe2 * e2[i] - p[i]); } q.c += w * (pp - pe1 * pe1 - pe2 * pe2);
}
static void quadPlan(Q6 &q, const D *n, D d, D w) {       /* plan de l'espace seul : n.x + d = 0 */
  int k = 0; for (int i = 0; i < 6; i++) { D ni = i < 3 ? n[i] : 0; for (int j = i; j < 6; j++, k++) q.a[k] += w * ni * (j < 3 ? n[j] : 0); q.b[i] += w * ni * d; } q.c += w * d * d;
}

struct Arete { D cout; int a, b; uint32_t va, vb; bool operator<(const Arete &o) const { return cout > o.cout; } };

static D SEUIL = 0.35;                       /* accord minimal entre une facette et les normales de ses sommets */
extern "C" void souplesse(D s) { SEUIL = s; }

extern "C" int simplifier(int nv, const D *pos, const D *nor, int nt, int *tri, int *lab, int cible, D erreurMax, D poidsN, D poidsBord, const D *poidsV) {
  vector<D> P(nv * 6); for (int i = 0; i < nv; i++) for (int k = 0; k < 3; k++) { P[i * 6 + k] = pos[i * 3 + k]; P[i * 6 + 3 + k] = nor[i * 3 + k] * poidsN; }
  vector<Q6> Q(nv); vector<vector<int>> VT(nv); vector<uint32_t> ver(nv, 0); vector<char> vivT(nt, 1), vivV(nv, 1);
  for (int t = 0; t < nt; t++) for (int k = 0; k < 3; k++) VT[tri[t * 3 + k]].push_back(t);
  auto cr = [&](int a, int b, int c, D *n) { const D *p = &P[a * 6], *q = &P[b * 6], *r = &P[c * 6]; D u[3] = {q[0]-p[0], q[1]-p[1], q[2]-p[2]}, v[3] = {r[0]-p[0], r[1]-p[1], r[2]-p[2]}; n[0] = u[1]*v[2]-u[2]*v[1]; n[1] = u[2]*v[0]-u[0]*v[2]; n[2] = u[0]*v[1]-u[1]*v[0]; return sqrt(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]); };
  for (int t = 0; t < nt; t++) { int a = tri[t*3], b = tri[t*3+1], c = tri[t*3+2]; D n[3], ar = cr(a, b, c, n) * 0.5; D w = ar * (poidsV ? (poidsV[a] + poidsV[b] + poidsV[c]) / 3 : 1); Q6 q; quadTri(q, &P[a*6], &P[b*6], &P[c*6], w); Q[a].plus(q); Q[b].plus(q); Q[c].plus(q); }
  /* arêtes : frontière si un seul triangle ou deux étiquettes */
  std::unordered_map<uint64_t, int> E; E.reserve(nt * 2); vector<int> t1, t2; vector<std::pair<int,int>> ab;
  auto cle = [](int a, int b) { if (a > b) std::swap(a, b); return ((uint64_t)a << 32) | (uint32_t)b; };
  for (int t = 0; t < nt; t++) for (int k = 0; k < 3; k++) { int a = tri[t*3+k], b = tri[t*3+(k+1)%3]; auto r = E.emplace(cle(a, b), (int)ab.size()); if (r.second) { ab.push_back({a, b}); t1.push_back(t); t2.push_back(-1); } else if (t2[r.first->second] < 0) t2[r.first->second] = t; else t2[r.first->second] = -2; }
  vector<vector<int>> bordV(nv);            /* voisins le long d'une frontière */
  for (size_t e = 0; e < ab.size(); e++) {
    int a = ab[e].first, b = ab[e].second; bool bord = t2[e] < 0 || lab[t1[e]] != lab[t2[e]]; if (!bord) continue; bordV[a].push_back(b); bordV[b].push_back(a);
    D *p = &P[a*6], *q = &P[b*6], u[3] = {q[0]-p[0], q[1]-p[1], q[2]-p[2]}, l2 = u[0]*u[0]+u[1]*u[1]+u[2]*u[2];
    for (int s = 0; s < 2; s++) { int t = s ? t2[e] : t1[e]; if (t < 0) continue; D n[3], ar = cr(tri[t*3], tri[t*3+1], tri[t*3+2], n); if (ar < 1e-14) continue; D m[3] = {u[1]*n[2]-u[2]*n[1], u[2]*n[0]-u[0]*n[2], u[0]*n[1]-u[1]*n[0]}, l = sqrt(m[0]*m[0]+m[1]*m[1]+m[2]*m[2]); if (l < 1e-14) continue; for (auto &x : m) x /= l; D d = -(m[0]*p[0]+m[1]*p[1]+m[2]*p[2]); quadPlan(Q[a], m, d, poidsBord * l2); quadPlan(Q[b], m, d, poidsBord * l2); }
  }
  vector<char> cl(nv, 0); for (int i = 0; i < nv; i++) { size_t n = bordV[i].size(); cl[i] = n == 0 ? 0 : n == 2 ? 1 : 2; }
  std::priority_queue<Arete> tas;
  /* demi-effondrement a → b (a disparaît) */
  auto permis = [&](int a, int b) { if (cl[a] == 2) return false; if (cl[a] == 1) { bool v = false; for (int x : bordV[a]) v |= x == b; return v; } return true; };
  auto coutDe = [&](int a, int b) { Q6 q = Q[a]; q.plus(Q[b]); D c = std::max(0.0, q.val(&P[b*6])), l = 0; for (int k = 0; k < 3; k++) l += (P[a*6+k]-P[b*6+k])*(P[a*6+k]-P[b*6+k]); return c + 1e-9 * l; };
  auto pousser = [&](int a, int b) { D ca = permis(a, b) ? coutDe(a, b) : 1e30, cb = permis(b, a) ? coutDe(b, a) : 1e30; if (std::min(ca, cb) > 1e29) return; if (ca <= cb) tas.push({ca, a, b, ver[a], ver[b]}); else tas.push({cb, b, a, ver[b], ver[a]}); };
  for (auto &e : ab) pousser(e.first, e.second);
  int reste = nt; vector<int> vo, vb; vector<int> marque(nv, 0); int tour = 0;
  while (reste > cible && !tas.empty()) {
    Arete e = tas.top(); tas.pop(); int a = e.a, b = e.b; if (!vivV[a] || !vivV[b] || ver[a] != e.va || ver[b] != e.vb) continue; if (e.cout > erreurMax) break; if (!permis(a, b)) continue;
    /* voisins communs : deux au plus (un sur un bord ouvert), sinon le maillage se pince */
    tour++; vo.clear(); int communs = 0, tCom = 0; bool ok = true;
    for (int t : VT[a]) if (vivT[t]) for (int k = 0; k < 3; k++) { int x = tri[t*3+k]; if (x != a && marque[x] != tour) { marque[x] = tour; vo.push_back(x); } }
    for (int t : VT[a]) if (vivT[t]) { bool c = false; for (int k = 0; k < 3; k++) c |= tri[t*3+k] == b; tCom += c; }
    if (!tCom) continue;
    int t0 = tour; tour++; for (int t : VT[b]) if (vivT[t]) for (int k = 0; k < 3; k++) { int x = tri[t*3+k]; if (x != b && x != a && marque[x] == t0) { marque[x] = tour; communs++; } }
    if (communs != tCom) continue;
    /* ni retournement, ni lame de rasoir */
    for (int t : VT[a]) { if (!vivT[t]) continue; int v[3]; bool c = false; for (int k = 0; k < 3; k++) { v[k] = tri[t*3+k]; c |= v[k] == b; } if (c) continue; D n0[3], n1[3]; D s0 = cr(v[0], v[1], v[2], n0); for (int k = 0; k < 3; k++) if (v[k] == a) v[k] = b; D s = cr(v[0], v[1], v[2], n1); if (s < 1e-12) { ok = false; break; }
      D l = 0; for (int k = 0; k < 3; k++) { D dx = 0; for (int j = 0; j < 3; j++) { D g = P[v[k]*6+j]-P[v[(k+1)%3]*6+j]; dx += g*g; } l = std::max(l, dx); D m = 0; for (int j = 0; j < 3; j++) m += n1[j] / s * P[v[k]*6+3+j] / poidsN; if (m < SEUIL) ok = false; }
      D dd = (n0[0]*n1[0]+n0[1]*n1[1]+n0[2]*n1[2]) / (std::max(s0, 1e-14) * s); if (dd < 0.2) ok = false; if (s / l < 0.035 && s / l < 0.9 * s0 / l) ok = false; if (!ok) break; }
    if (!ok) continue;
    /* on effondre */
    for (int t : VT[a]) { if (!vivT[t]) continue; bool c = false; for (int k = 0; k < 3; k++) c |= tri[t*3+k] == b; if (c) { vivT[t] = 0; reste--; } else { for (int k = 0; k < 3; k++) if (tri[t*3+k] == a) tri[t*3+k] = b; VT[b].push_back(t); } }
    vivV[a] = 0; Q[b].plus(Q[a]); VT[a].clear(); VT[a].shrink_to_fit();
    if (cl[a] == 1) { int autre = bordV[a][0] == b ? bordV[a][1] : bordV[a][0]; for (int &x : bordV[b]) if (x == a) x = autre; for (int &x : bordV[autre]) if (x == a) x = b; }
    vector<int> &L = VT[b]; L.erase(std::remove_if(L.begin(), L.end(), [&](int t) { return !vivT[t]; }), L.end());
    ver[b]++; tour++; for (int t : L) for (int k = 0; k < 3; k++) { int x = tri[t*3+k]; if (x != b && marque[x] != tour) { marque[x] = tour; pousser(b, x); } }
  }
  int n = 0; for (int t = 0; t < nt; t++) if (vivT[t]) { for (int k = 0; k < 3; k++) tri[n*3+k] = tri[t*3+k]; lab[n] = lab[t]; n++; }
  return n;
}

/* ------------------------------------------------------------------ rayons : arbre de boîtes */
struct Noeud { float a[3], b[3]; int g, d, deb, n; };
struct Arbre {
  vector<Noeud> N; vector<int> o; vector<float> T;
  void bati(int nt, const float *t) {
    T.assign(t, t + nt * 9); o.resize(nt); vector<float> c(nt * 3); for (int i = 0; i < nt; i++) { o[i] = i; for (int k = 0; k < 3; k++) c[i*3+k] = (t[i*9+k]+t[i*9+3+k]+t[i*9+6+k]) / 3; }
    N.clear(); N.reserve(nt * 2); faire(0, nt, c);
  }
  int faire(int deb, int fin, vector<float> &c) {
    int id = N.size(); N.push_back(Noeud()); float a[3] = {1e9f,1e9f,1e9f}, b[3] = {-1e9f,-1e9f,-1e9f}; for (int i = deb; i < fin; i++) for (int k = 0; k < 9; k++) { a[k%3] = std::min(a[k%3], T[o[i]*9+k]); b[k%3] = std::max(b[k%3], T[o[i]*9+k]); }
    for (int k = 0; k < 3; k++) { N[id].a[k] = a[k]; N[id].b[k] = b[k]; } N[id].deb = deb; N[id].n = fin - deb; N[id].g = N[id].d = -1; if (fin - deb <= 4) return id;
    int ax = 0; for (int k = 1; k < 3; k++) if (b[k]-a[k] > b[ax]-a[ax]) ax = k; int m = (deb + fin) / 2; std::nth_element(o.begin()+deb, o.begin()+m, o.begin()+fin, [&](int i, int j) { return c[i*3+ax] < c[j*3+ax]; });
    int g = faire(deb, m, c), d = faire(m, fin, c); N[id].g = g; N[id].d = d; N[id].n = 0; return id;
  }
  float tire(const float *p, const float *d, float tmax, bool un) const {
    float inv[3] = {1/(std::fabs(d[0])<1e-9f?1e-9f:d[0]), 1/(std::fabs(d[1])<1e-9f?1e-9f:d[1]), 1/(std::fabs(d[2])<1e-9f?1e-9f:d[2])}; int pile[64], s = 0; pile[s++] = 0;
    while (s) { const Noeud &n = N[pile[--s]]; float t0 = 0, t1 = tmax; for (int k = 0; k < 3; k++) { float u = (n.a[k]-p[k])*inv[k], v = (n.b[k]-p[k])*inv[k]; if (u > v) std::swap(u, v); t0 = std::max(t0, u); t1 = std::min(t1, v); } if (t0 > t1) continue;
      if (n.g < 0) { for (int i = n.deb; i < n.deb + n.n; i++) { const float *q = &T[o[i]*9]; float e1[3] = {q[3]-q[0],q[4]-q[1],q[5]-q[2]}, e2[3] = {q[6]-q[0],q[7]-q[1],q[8]-q[2]}, h[3] = {d[1]*e2[2]-d[2]*e2[1], d[2]*e2[0]-d[0]*e2[2], d[0]*e2[1]-d[1]*e2[0]}, det = e1[0]*h[0]+e1[1]*h[1]+e1[2]*h[2]; if (std::fabs(det) < 1e-12f) continue; float f = 1/det, z[3] = {p[0]-q[0],p[1]-q[1],p[2]-q[2]}, u = f*(z[0]*h[0]+z[1]*h[1]+z[2]*h[2]); if (u < 0 || u > 1) continue; float r[3] = {z[1]*e1[2]-z[2]*e1[1], z[2]*e1[0]-z[0]*e1[2], z[0]*e1[1]-z[1]*e1[0]}, v = f*(d[0]*r[0]+d[1]*r[1]+d[2]*r[2]); if (v < 0 || u+v > 1) continue; float t = f*(e2[0]*r[0]+e2[1]*r[1]+e2[2]*r[2]); if (t > 1e-5f && t < tmax) { tmax = t; if (un) return t; } } }
      else { pile[s++] = n.g; pile[s++] = n.d; } }
    return tmax;
  }
};

extern "C" void occulter(int nt, const float *tris, int np, const float *pts, const float *nor, int nr, float dmax, float sol, float avance, float *out) {
  Arbre A; A.bati(nt, tris);
  #pragma omp parallel for schedule(dynamic, 256)
  for (int i = 0; i < np; i++) {
    const float *n = nor + i * 3; float t[3], b[3]; if (std::fabs(n[1]) < 0.9f) { t[0] = n[2]; t[1] = 0; t[2] = -n[0]; } else { t[0] = 0; t[1] = -n[2]; t[2] = n[1]; } float l = 1/std::sqrt(t[0]*t[0]+t[1]*t[1]+t[2]*t[2]); for (auto &x : t) x *= l; b[0] = n[1]*t[2]-n[2]*t[1]; b[1] = n[2]*t[0]-n[0]*t[2]; b[2] = n[0]*t[1]-n[1]*t[0];
    float p[3]; for (int k = 0; k < 3; k++) p[k] = pts[i*3+k] + n[k] * avance; float vu = 0, rot = (float)((i * 0.61803398875) - std::floor(i * 0.61803398875));
    for (int j = 0; j < nr; j++) { float u = (j + 0.5f) / nr, ph = 6.2831853f * (float)((j * 0.61803398875 + rot) - std::floor(j * 0.61803398875 + rot)), r = std::sqrt(u), z = std::sqrt(1 - u), x = r * std::cos(ph), y = r * std::sin(ph), d[3]; for (int k = 0; k < 3; k++) d[k] = t[k]*x + b[k]*y + n[k]*z;
      float m = dmax, w = 1; if (sol > -9 && d[1] < -1e-4f) { float ts = (sol - p[1]) / d[1]; if (ts < dmax) { m = ts; w = 0.42f; } } float h = A.tire(p, d, m, true); vu += h < m ? 0 : w; }
    out[i] = vu / nr;
  }
}
extern "C" void toucher(int nt, const float *tris, int np, const float *pts, const float *dir, float dmax, float *out) { Arbre A; A.bati(nt, tris); for (int i = 0; i < np; i++) out[i] = A.tire(pts + i*3, dir + i*3, dmax, false); }

/* ------------------------------------------------------------------ aperçu : lancer de rayons sommaire, pour juger une forme en deux secondes
 * mats : 8 nombres par matière { r, v, b, métal, brillance du vernis 0..1, rugosité, éclat propre, verre 0..1 } ; cam : 12 nombres { position, droite, haut, avant } ; fov : demi-hauteur (tangente)
 * decor 0 : fin d'après-midi ; 1 : bandes de contrôle (les reflets doivent couler sans cassure) */
static inline float mixf(float a, float b, float t) { return a + (b - a) * t; }
static inline float lisse(float a, float b, float v) { float t = std::min(1.f, std::max(0.f, (v - a) / (b - a))); return t * t * (3 - 2 * t); }
static void ciel(const float *d, const float *S, int decor, float flou, float *c) {
  if (decor == 1) { float a = std::atan2(d[1], std::fabs(d[0]) + 1e-6f) * 14.f; float s = lisse(-0.25f, 0.25f, std::sin(a)); for (int k = 0; k < 3; k++) c[k] = 0.05f + 1.1f * s; return; }
  float y = d[1], h = lisse(-0.02f - flou, 0.02f + flou, y), az = d[0]*S[0]+d[2]*S[2];
  float up = std::sqrt(std::max(y, 0.f)), ci[3] = {mixf(1.05f + 0.35f*az, 0.16f, up), mixf(0.98f + 0.12f*az, 0.34f, up), mixf(0.92f - 0.15f*az, 0.78f, up)}; float dep = std::max(0.f, -y), so[3] = {0.19f, 0.175f, 0.155f}; float col = lisse(0.0f, 0.10f, -y);
  for (int k = 0; k < 3; k++) { float g = mixf(so[k] * 0.55f, so[k], col) * (1 - 0.25f * dep); c[k] = mixf(g, ci[k], h); }
  /* une colline et un mur, pour que les flancs aient de quoi refléter */
  float el = 0.10f + 0.05f * std::sin(d[0]*7) + 0.04f * std::sin(d[2]*11+1); if (d[0] > 0) { float m = lisse(el + 0.02f + flou, el - 0.02f - flou, y) * h; float v[3] = {0.13f, 0.15f, 0.10f}; for (int k = 0; k < 3; k++) c[k] = mixf(c[k], v[k], m); }
}
extern "C" void rendre(int nt, const float *tris, const float *nors, const int *lab, const float *mats, const float *cam, float fov, int L, int H, int spp, const float *S, int decor, const float *ao, float *img) {
  Arbre A; A.bati(nt, tris); float SC[3] = {3.1f, 2.65f, 2.1f}, CE[3] = {0.42f, 0.52f, 0.70f}, GE[3] = {0.20f, 0.18f, 0.15f};
  auto coup = [&](const float *p, const float *d, float tmax, int &ti, float &u, float &v) { /* plus proche, avec coordonnées */
    float t = A.tire(p, d, tmax, false); ti = -1; if (t >= tmax) return tmax; float q[3] = {p[0]+d[0]*t, p[1]+d[1]*t, p[2]+d[2]*t}; int pile[64], s = 0; pile[s++] = 0; float best = 1e9f;
    while (s) { const Noeud &n = A.N[pile[--s]]; bool dans = true; for (int k = 0; k < 3; k++) dans &= q[k] > n.a[k]-1e-4f && q[k] < n.b[k]+1e-4f; if (!dans) continue; if (n.g >= 0) { pile[s++] = n.g; pile[s++] = n.d; continue; }
      for (int i = n.deb; i < n.deb+n.n; i++) { const float *z = &A.T[A.o[i]*9]; float e1[3], e2[3], w[3]; for (int k = 0; k < 3; k++) { e1[k] = z[3+k]-z[k]; e2[k] = z[6+k]-z[k]; w[k] = q[k]-z[k]; } float a = 0, b = 0, c = 0, x = 0, y = 0; for (int k = 0; k < 3; k++) { a += e1[k]*e1[k]; b += e1[k]*e2[k]; c += e2[k]*e2[k]; x += w[k]*e1[k]; y += w[k]*e2[k]; } float de = a*c-b*b; if (de < 1e-18f) continue; float uu = (c*x-b*y)/de, vv = (a*y-b*x)/de, m = 0; for (int k = 0; k < 3; k++) { float r = w[k]-uu*e1[k]-vv*e2[k]; m += r*r; } if (uu < -0.01f || vv < -0.01f || uu+vv > 1.01f) m += 1; if (m < best) { best = m; ti = A.o[i]; u = uu; v = vv; } } }
    return t; };
  #pragma omp parallel for schedule(dynamic, 8)
  for (int py = 0; py < H; py++) for (int px = 0; px < L; px++) {
    float som[3] = {0,0,0};
    for (int s = 0; s < spp; s++) {
      float jx = std::fmod(0.5f + s * 0.7548777f, 1.f), jy = std::fmod(0.5f + s * 0.5698403f, 1.f), x = ((px + jx) / L * 2 - 1) * fov * L / H, y = (1 - (py + jy) / H * 2) * fov, d[3], p[3]; for (int k = 0; k < 3; k++) { p[k] = cam[k]; d[k] = cam[9+k] + cam[3+k]*x + cam[6+k]*y; } float l = std::sqrt(d[0]*d[0]+d[1]*d[1]+d[2]*d[2]); for (auto &q : d) q /= l;
      float poids[3] = {1,1,1};
      for (int saut = 0; saut < 6; saut++) {
        float ts = d[1] < -1e-5f ? -p[1]/d[1] : 1e9f, u = 0, v = 0; int ti; float tm = std::min(ts, 200.f), t = coup(p, d, tm, ti, u, v), c[3];
        if (ti < 0) { if (ts < 200.f && decor == 0) { float q[3] = {p[0]+d[0]*ts, 0.0005f, p[2]+d[2]*ts}, vu = 0; for (int j = 0; j < 6; j++) { float uu = (j+0.5f)/6, ph = 6.2832f*std::fmod(j*0.618f + s*0.37f + px*0.71f + py*0.43f, 1.f), r = std::sqrt(uu), e[3] = {r*std::cos(ph), std::sqrt(1-uu), r*std::sin(ph)}; vu += A.tire(q, e, 3.f, true) < 3.f ? 0 : 1; } vu /= 6; bool om = A.tire(q, S, 20.f, true) < 20.f; float al = 0.155f; float fd = lisse(6.f, 60.f, ts); float h[3]; ciel(d, S, 0, 0.0f, h); for (int k = 0; k < 3; k++) c[k] = mixf(al * (CE[k]*vu + (om ? 0 : SC[k]*S[1])) / 1.35f, h[k], fd); } else ciel(d, S, decor, 0, c); for (int k = 0; k < 3; k++) som[k] += c[k]*poids[k]; break; }
        const float *N = nors + ti*9, *M = mats + lab[ti]*8; float n[3], w = 1-u-v; for (int k = 0; k < 3; k++) n[k] = N[k]*w + N[3+k]*u + N[6+k]*v; l = std::sqrt(n[0]*n[0]+n[1]*n[1]+n[2]*n[2]); float cv = 0; for (int k = 0; k < 3; k++) { n[k] /= l; cv -= n[k]*d[k]; } if (cv < 0) { if (M[7] > 0.5f) { for (int k = 0; k < 3; k++) n[k] = -n[k]; cv = -cv; } else cv = 0.02f; }
        float q[3], r[3]; for (int k = 0; k < 3; k++) { q[k] = p[k]+d[k]*t; r[k] = d[k]+2*cv*n[k]; } float F = 0.04f + 0.96f*std::pow(1-cv, 5.f); float re[3]; float qo[3] = {q[0]+n[0]*0.002f, q[1]+n[1]*0.002f, q[2]+n[2]*0.002f};
        ciel(r, S, decor, 0.01f, re); int tr; float ur, vr; if (decor == 0 && M[4] > 0.3f) { float tg = r[1] < -1e-5f ? -qo[1]/r[1] : 1e9f; coup(qo, r, std::min(tg, 6.f), tr, ur, vr); if (tr >= 0) { const float *m2 = mats + lab[tr]*8; for (int k = 0; k < 3; k++) re[k] = m2[k]*0.30f; } else if (tg < 1.2f) for (int k = 0; k < 3; k++) re[k] *= mixf(0.35f, 1, tg/1.2f); }
        bool om = decor == 0 && A.tire(qo, S, 20.f, true) < 20.f; float nl = std::max(0.f, n[0]*S[0]+n[1]*S[1]+n[2]*S[2]); float occ = 1; if (ao) occ = ao[ti*3]*w + ao[ti*3+1]*u + ao[ti*3+2]*v; float hy = 0.5f + 0.5f*n[1], rs = std::max(0.f, r[0]*S[0]+r[1]*S[1]+r[2]*S[2]);
        for (int k = 0; k < 3; k++) { float dif = M[k]*(1-M[3])*((mixf(GE[k], CE[k], hy))*occ + (om ? 0 : SC[k]*nl*0.55f)); float met = M[k]*M[3]*re[k]*1.0f*occ + M[k]*M[3]*0.35f*(mixf(GE[k], CE[k], hy)*occ + (om ? 0 : SC[k]*nl*0.6f)); c[k] = dif + met + re[k]*F*M[4]*occ + M[6]*M[k] + (om ? 0 : SC[k]*M[4]*(std::pow(rs, 1400.f)*14.f + std::pow(rs, 90.f)*0.10f)*(0.3f+F)); if (decor == 1) c[k] = M[7] > 0.5f ? 0.02f : re[k]; }
        if (M[7] > 0.f) { for (int k = 0; k < 3; k++) { som[k] += (re[k]*F*occ + (om ? 0 : SC[k]*std::pow(rs, 1400.f)*4.f)) * poids[k]; poids[k] *= (1-F) * mixf(1, M[k], M[7]); p[k] = q[k] + d[k]*0.0015f; } if (saut == 5) break; continue; }
        for (int k = 0; k < 3; k++) som[k] += c[k]*poids[k]; break;
      }
    }
    for (int k = 0; k < 3; k++) img[(py*L+px)*3+k] = som[k]/spp;
  }
}
