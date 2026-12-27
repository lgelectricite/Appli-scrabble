/*
 * Crampons : les nuages de js/sim/quad-ciel.js, calcules hors ligne. Deux commandes, appelees par ciel.py :
 *
 *   ciel simule  sortie n h pas duree graine genre        un vrai cumulus : ascendances chaudes et humides, condensation, melange avec l'air sec (Boussinesq, 3D)
 *                                                          ecrit sortie-MM.bin (eau liquide, g/kg) toutes les minutes
 *   ciel eclaire entree sortie l h rayons azimut site cadre...   lancer de rayons : diffusions multiples dans la vapeur, une image par direction du soleil
 *
 * gcc -O3 -march=native -ffast-math -fopenmp ciel.c -o ciel -lm
 */
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <omp.h>

typedef struct { float x, y, z; } v3;
static double maintenant(void) { return omp_get_wtime(); }
static void *zone(size_t n) { void *p = calloc(n, 4); if (!p) { fprintf(stderr, "memoire\n"); exit(1); } return p; }

/* ------------------------------------------------------------------ hasard */
typedef struct { uint64_t s; } hz;
static inline uint32_t hasard(hz *h) { uint64_t o = h->s; h->s = o * 6364136223846793005ULL + 1442695040888963407ULL; uint32_t x = (uint32_t)(((o >> 18u) ^ o) >> 27u), r = (uint32_t)(o >> 59u); return (x >> r) | (x << ((-r) & 31)); }
static inline float alea(hz *h) { return (hasard(h) >> 8) * (1.f / 16777216.f); }

/* ================================================================== 1. simulation */
static int NX, NY, NZ, MX, MZ;                 /* NX et NZ : puissances de deux ; NY : etages */
static float DX;
#define I(i, j, k) ((size_t)(i) + (size_t)NX * ((size_t)(k) + (size_t)NZ * (size_t)(j)))

/* lecture trilineaire : periodique en x et z, bornee en y ; donne aussi le plus petit et le plus grand des huit voisins */
static inline float lire(const float *f, float x, float y, float z, int ny, float *mi, float *ma) {
  float fx = floorf(x), fz = floorf(z), fy; int i = (int)fx, k = (int)fz, j;
  if (y < 0) y = 0; if (y > ny - 1.001f) y = ny - 1.001f; fy = floorf(y); j = (int)fy;
  float a = x - fx, b = y - fy, c = z - fz; int i1 = (i + 1) & MX, k1 = (k + 1) & MZ; i &= MX; k &= MZ;
  const float *p = f + I(0, j, k), *q = f + I(0, j, k1), *r = f + I(0, j + 1, k), *s = f + I(0, j + 1, k1);
  float A = p[i], B = p[i1], C = q[i], D = q[i1], E = r[i], F = r[i1], G = s[i], H = s[i1];
  if (mi) { float m = A, M = A;
#define T(v) if (v < m) m = v; if (v > M) M = v;
    T(B) T(C) T(D) T(E) T(F) T(G) T(H)
#undef T
    *mi = m; *ma = M; }
  float x0 = A + (B - A) * a, x1 = C + (D - C) * a, x2 = E + (F - E) * a, x3 = G + (H - G) * a;
  float z0 = x0 + (x1 - x0) * c, z1 = x2 + (x3 - x2) * c;
  return z0 + (z1 - z0) * b;
}

/* transport aller, retour, corrige et borne (MacCormack). (ox, oy, oz) : decalage du champ dans la grille decalee ; d : deplacement en mailles au centre des mailles */
static void transporter(float *f, float *t1, float *lo, float *hi, const float *dx, const float *dy, const float *dz, int ny, int comp) {
  int j;
#pragma omp parallel for schedule(static, 4)
  for (j = 0; j < ny; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) {
    size_t o = I(i, j, k); float X, Y, Z;
    if (comp < 0) { X = dx[o]; Y = dy[o]; Z = dz[o]; }
    else {
      int a = comp == 0 ? (i - 1) & MX : i, c = comp == 2 ? (k - 1) & MZ : k, b = comp == 1 ? j - 1 : j, jj = j; if (b < 0) b = 0; if (jj > NY - 1) jj = NY - 1; if (b > NY - 1) b = NY - 1;
      size_t p = I(a, b, c), q = I(i, jj, k); X = .5f * (dx[p] + dx[q]); Y = .5f * (dy[p] + dy[q]); Z = .5f * (dz[p] + dz[q]);
    }
    t1[o] = lire(f, i - X, j - Y, k - Z, ny, lo + o, hi + o);
  }
  static float *t2 = 0; static size_t nt2 = 0; size_t n = (size_t)NX * NZ * ny; if (nt2 < n) { free(t2); t2 = zone(n); nt2 = n; }
#pragma omp parallel for schedule(static, 4)
  for (j = 0; j < ny; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) {
    size_t o = I(i, j, k); float X, Y, Z;
    if (comp < 0) { X = dx[o]; Y = dy[o]; Z = dz[o]; }
    else {
      int a = comp == 0 ? (i - 1) & MX : i, c = comp == 2 ? (k - 1) & MZ : k, b = comp == 1 ? j - 1 : j, jj = j; if (b < 0) b = 0; if (jj > NY - 1) jj = NY - 1; if (b > NY - 1) b = NY - 1;
      size_t p = I(a, b, c), q = I(i, jj, k); X = .5f * (dx[p] + dx[q]); Y = .5f * (dy[p] + dy[q]); Z = .5f * (dz[p] + dz[q]);
    }
    float v = t1[o] + .5f * (f[o] - lire(t1, i + X, j + Y, k + Z, ny, 0, 0));
    if (v < lo[o]) v = lo[o]; if (v > hi[o]) v = hi[o]; t2[o] = v;
  }
  memcpy(f, t2, n * 4);
}

/* deux champs du centre des mailles d'un coup : memes places, memes poids */
static void transporter2(float *f, float *g, float *t1, float *s1, float *lo, float *hi, float *lp, float *hp, const float *dx, const float *dy, const float *dz) {
  static float *t2 = 0, *s2 = 0; size_t n = (size_t)NX * NZ * NY; if (!t2) { t2 = zone(n); s2 = zone(n); }
#define PLACE(X, Y, Z) float x_ = X, y_ = Y, z_ = Z, fx = floorf(x_), fz = floorf(z_), fy; if (y_ < 0) y_ = 0; if (y_ > NY - 1.001f) y_ = NY - 1.001f; fy = floorf(y_); \
  int i0 = (int)fx, k0 = (int)fz, j0 = (int)fy, i1 = (i0 + 1) & MX, k1 = (k0 + 1) & MZ; float a = x_ - fx, b = y_ - fy, c = z_ - fz; i0 &= MX; k0 &= MZ; size_t p = I(0, j0, k0), q = I(0, j0, k1), r = p + (size_t)NX * NZ, s = q + (size_t)NX * NZ;
#define MEL(F, A, B, C, D, E, G, H, K) float A = F[p + i0], B = F[p + i1], C = F[q + i0], D = F[q + i1], E = F[r + i0], G = F[r + i1], H = F[s + i0], K = F[s + i1];
#define VAL(A, B, C, D, E, G, H, K) (((A + (B - A) * a) * (1 - c) + (C + (D - C) * a) * c) * (1 - b) + ((E + (G - E) * a) * (1 - c) + (H + (K - H) * a) * c) * b)
#pragma omp parallel for schedule(static, 4)
  for (int j = 0; j < NY; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) {
    size_t o = I(i, j, k); PLACE(i - dx[o], j - dy[o], k - dz[o]) MEL(f, A, B, C, D, E, G, H, K) MEL(g, A2, B2, C2, D2, E2, G2, H2, K2)
    lo[o] = fminf(fminf(fminf(A, B), fminf(C, D)), fminf(fminf(E, G), fminf(H, K))); hi[o] = fmaxf(fmaxf(fmaxf(A, B), fmaxf(C, D)), fmaxf(fmaxf(E, G), fmaxf(H, K)));
    lp[o] = fminf(fminf(fminf(A2, B2), fminf(C2, D2)), fminf(fminf(E2, G2), fminf(H2, K2))); hp[o] = fmaxf(fmaxf(fmaxf(A2, B2), fmaxf(C2, D2)), fmaxf(fmaxf(E2, G2), fmaxf(H2, K2)));
    t1[o] = VAL(A, B, C, D, E, G, H, K); s1[o] = VAL(A2, B2, C2, D2, E2, G2, H2, K2);
  }
#pragma omp parallel for schedule(static, 4)
  for (int j = 0; j < NY; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) {
    size_t o = I(i, j, k); PLACE(i + dx[o], j + dy[o], k + dz[o]) MEL(t1, A, B, C, D, E, G, H, K) MEL(s1, A2, B2, C2, D2, E2, G2, H2, K2)
    float v = t1[o] + .5f * (f[o] - VAL(A, B, C, D, E, G, H, K)), w = s1[o] + .5f * (g[o] - VAL(A2, B2, C2, D2, E2, G2, H2, K2));
    t2[o] = fminf(fmaxf(v, lo[o]), hi[o]); s2[o] = fminf(fmaxf(w, lp[o]), hp[o]);
  }
  memcpy(f, t2, n * 4); memcpy(g, s2, n * 4);
}

/* transformee de Fourier, puissances de deux ; w : lignes traitees ensemble */
static void fft(float *re, float *im, int n, int saut, int w, int pasw, int inv) {
  int i, j, m, k, q;
  for (i = 1, j = 0; i < n; i++) { int b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) for (q = 0; q < w; q++) { size_t a = (size_t)i * saut + (size_t)q * pasw, c = (size_t)j * saut + (size_t)q * pasw; float t = re[a]; re[a] = re[c]; re[c] = t; t = im[a]; im[a] = im[c]; im[c] = t; } }
  for (m = 2; m <= n; m <<= 1) {
    double an = (inv ? 2 : -2) * M_PI / m;
    for (k = 0; k < m / 2; k++) {
      float c = (float)cos(an * k), s = (float)sin(an * k);
      for (i = k; i < n; i += m) {
        float *ar = re + (size_t)i * saut, *ai = im + (size_t)i * saut, *br = re + (size_t)(i + m / 2) * saut, *bi = im + (size_t)(i + m / 2) * saut;
        if (pasw == 1) { for (q = 0; q < w; q++) { float xr = br[q] * c - bi[q] * s, xi = br[q] * s + bi[q] * c; br[q] = ar[q] - xr; bi[q] = ai[q] - xi; ar[q] += xr; ai[q] += xi; } }
        else for (q = 0; q < w; q++) { size_t o = (size_t)q * pasw; float xr = br[o] * c - bi[o] * s, xi = br[o] * s + bi[o] * c; br[o] = ar[o] - xr; bi[o] = ai[o] - xi; ar[o] += xr; ai[o] += xi; }
      }
    }
  }
}
static void plan2(float *re, float *im, int inv) { fft(re, im, NZ, NX, NX, 1, inv); float *t = malloc((size_t)NX * NZ * 8), *u = t + (size_t)NX * NZ; int i, k; for (k = 0; k < NZ; k++) for (i = 0; i < NX; i++) { t[(size_t)i * NZ + k] = re[(size_t)k * NX + i]; u[(size_t)i * NZ + k] = im[(size_t)k * NX + i]; } fft(t, u, NX, NZ, NZ, 1, inv); for (k = 0; k < NZ; k++) for (i = 0; i < NX; i++) { re[(size_t)k * NX + i] = t[(size_t)i * NZ + k]; im[(size_t)k * NX + i] = u[(size_t)i * NZ + k]; } free(t); }

static void projeter(float *u, float *v, float *w, float *re, float *im) {
  size_t np = (size_t)NX * NZ; int j;
#pragma omp parallel for schedule(static, 4)
  for (j = 0; j < NY; j++) {
    for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) { size_t o = I(i, j, k); re[o] = u[I((i + 1) & MX, j, k)] - u[o] + v[I(i, j + 1, k)] - v[o] + w[I(i, j, (k + 1) & MZ)] - w[o]; im[o] = 0; }
    plan2(re + np * j, im + np * j, 0);
  }
#pragma omp parallel for schedule(static, 4)
  for (int k = 0; k < NZ; k++) {
    float *c = malloc((size_t)NX * NY * 4), *b = malloc(NX * 4);
    for (int i = 0; i < NX; i++) b[i] = 2 * cosf(2 * M_PI * i / NX) + 2 * cosf(2 * M_PI * k / NZ) - 4;
    /* etages : p[j-1] + (b - n) p[j] + p[j+1] = d ; n voisins verticaux */
    for (int jj = 0; jj < NY; jj++) for (int i = 0; i < NX; i++) {
      size_t o = I(i, jj, k); float di = b[i] - (jj > 0) - (jj < NY - 1), m; if (!i && !k && !jj) di -= 1e-3f;
      if (jj) { m = 1.f / (di - c[(size_t)(jj - 1) * NX + i]); re[o] = (re[o] - re[o - np]) * m; im[o] = (im[o] - im[o - np]) * m; } else { m = 1.f / di; re[o] *= m; im[o] *= m; }
      c[(size_t)jj * NX + i] = m;
    }
    for (int jj = NY - 2; jj >= 0; jj--) for (int i = 0; i < NX; i++) { size_t o = I(i, jj, k); float m = c[(size_t)jj * NX + i]; re[o] -= m * re[o + np]; im[o] -= m * im[o + np]; }
    free(c); free(b);
  }
  float e = 1.f / np;
#pragma omp parallel for schedule(static, 4)
  for (j = 0; j < NY; j++) { plan2(re + np * j, im + np * j, 1); for (size_t o = np * j; o < np * (j + 1); o++) re[o] *= e; }
#pragma omp parallel for schedule(static, 4)
  for (j = 0; j < NY; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) { size_t o = I(i, j, k); u[o] -= re[o] - re[I((i - 1) & MX, j, k)]; w[o] -= re[o] - re[I(i, j, (k - 1) & MZ)]; if (j) v[o] -= re[o] - re[o - np]; }
}

static inline float lisse(float a, float b, float x) { x = (x - a) / (b - a); x = x < 0 ? 0 : x > 1 ? 1 : x; return x * x * (3 - 2 * x); }

/* l'air de Provence un matin d'ete : couche brassee jusqu'a la base (300 m au-dessus du bas du domaine), puis air un peu plus sec, instable s'il condense, coiffe par une inversion */
typedef struct { float base, instable, plafond, sec; int bulles; float force, rayon, vent, fin; } genre;
static const genre GENRES[] = {
  /*  base  dth/dz   plafond  hum   n  force rayon  vent  fin */
  { 230, 3.9f, 430, .76f, 10, 2.6f, 200, 2.0f, 720 },          /* 0 : cumulus bien forme */
  { 230, 4.1f, 330, .74f, 9, 2.4f, 210, 2.2f, 660 },          /* 1 : etale, peu epais */
  { 230, 2.9f, 800, .78f, 5, 3.6f, 230, 3.2f, 780 },          /* 2 : bourgeonnant */
  { 150, 4.3f, 200, .78f, 10, 2.0f, 95, 1.2f, 560 },          /* 3 : petit nuage de beau temps (domaine d'un kilometre) */
  { 130, 4.4f, 170, .80f, 15, 2.1f, 125, 2.6f, 700 },         /* 4 : rangee plate de beau temps, plusieurs bourgeons sur une meme base (deux kilometres et demi) */
};
static void simule(const char *sortie, int n, int h, float pas, float duree, int graine, int ge) {
  genre G = GENRES[ge]; NX = NZ = n; NY = h; MX = NX - 1; MZ = NZ - 1; DX = pas;
  size_t N = (size_t)NX * NZ * NY, NV = (size_t)NX * NZ * (NY + 1); int i, j, k, b, pasn = 0, minute = 0; float t = 0, dt = 1.5f; char nom[512];
  float *u = zone(N), *v = zone(NV), *w = zone(N), *th = zone(N), *q = zone(N), *ql = zone(N), *a = zone(NV), *lo = zone(NV), *hi = zone(NV), *dx = zone(N), *dy = zone(N), *dz = zone(N), *re = zone(N), *im = zone(N), *tp = zone(N);
  float *te = zone(NY), *qe = zone(NY), *tve = zone(NY), *pi = zone(NY), *pr = zone(NY), *ue = zone(NY), *we = zone(NY); hz H = { 1234567ULL * (graine + 11) + 99 }; for (i = 0; i < 20; i++) hasard(&H);
  for (j = 0; j < NY; j++) {
    float z = (j + .5f) * DX, d = z - G.base; pr[j] = 81500.f * expf(-z / 8200.f); pi[j] = powf(pr[j] / 1e5f, .2857f);
    te[j] = 300.f + (d < 0 ? .1f * d / 1000 : G.instable * d / 1000 + (d > G.plafond ? 14.f * (d - G.plafond) / 1000 : 0));
    float T = te[j] * pi[j], es = 611.2f * expf(17.67f * (T - 273.15f) / (T - 29.65f)), qs = .622f * es / (pr[j] - es);
    qe[j] = d < 0 ? 0 : qs * (G.sec + (1 - G.sec) * .8f * expf(-d / 60.f)) * (d > G.plafond ? .6f : 1);
    ue[j] = G.vent * (z / 1000 - .35f); we[j] = .35f * G.vent * (z / 1000 - .35f);
    if (d < 0) qe[j] = -1;
  }
  /* couche brassee : humidite telle que la vapeur sature juste a la base */
  { float z = G.base, p = 81500.f * expf(-z / 8200.f), P = powf(p / 1e5f, .2857f), T = 300.f * P, es = 611.2f * expf(17.67f * (T - 273.15f) / (T - 29.65f)), qs = .622f * es / (p - es); for (j = 0; j < NY; j++) if (qe[j] < 0) qe[j] = qs * .985f; }
  for (j = 0; j < NY; j++) tve[j] = te[j] * (1 + .61f * qe[j]);
  for (j = 0; j < NY; j++) for (k = 0; k < NZ; k++) for (i = 0; i < NX; i++) { size_t o = I(i, j, k); th[o] = te[j] + .06f * (alea(&H) - .5f); q[o] = qe[j]; u[o] = ue[j]; w[o] = we[j]; }
  /* les ascendances : centres, rayons, heures */
  float bx[16], bz[16], br[16], bt[16], bf[16], ba[16];
  H = (hz){ 1234567ULL * (graine + 11) + 99 }; for (i = 0; i < 20 + 1048576; i++) hasard(&H);      /* la meme distribution des ascendances, quelle que soit la finesse de la grille */
  /* la plus forte et la plus large au milieu, les autres autour : le nuage monte en son coeur et s'abaisse vers ses bords */
  float etendue = .255f * NX * DX * (ge == 1 ? 1.25f : ge == 4 ? 1.15f : 1);
  for (b = 0; b < G.bulles; b++) {
    float an = 6.2832f * (b * .381966f + .12f * alea(&H)), c = b ? sqrtf((b - .35f + .5f * alea(&H)) / G.bulles) : 0, r = etendue * c;
    bx[b] = .5f * NX * DX + r * cosf(an) * 1.25f - 48 * G.vent * .8f; bz[b] = .5f * NZ * DX + r * sinf(an) * .75f;
    br[b] = G.rayon * (1.12f - .34f * c) * (.80f + .40f * alea(&H)); bt[b] = 24.f * b * (.5f + alea(&H)); bf[b] = (1.10f - .30f * c) * (.82f + .36f * alea(&H)); ba[b] = 6.2832f * alea(&H);
  }
  bt[0] = 0; double t0 = maintenant();
  while (t < duree) {
    float vm = 0;
    /* 1. eau condensee, poussee */
#pragma omp parallel for schedule(static, 4)
    for (j = 0; j < NY; j++) { float P = pi[j], p = pr[j]; for (size_t o = (size_t)NX * NZ * j; o < (size_t)NX * NZ * (j + 1); o++) {
      float T = th[o] * P, l = 0; for (int it = 0; it < 2; it++) { float Tc = T + 2490.f * l, es = 611.2f * expf(17.67f * (Tc - 273.15f) / (Tc - 29.65f)), qs = .622f * es / (p - es), f = q[o] - l - qs; l += f / (1 + 2490.f * qs * 5417.f / (Tc * Tc)); if (l < 0) l = 0; }
      ql[o] = l; } }
#pragma omp parallel for schedule(static, 4) reduction(max:vm)
    for (j = 1; j < NY; j++) for (size_t o = (size_t)NX * NZ * j, m = o - (size_t)NX * NZ, e = o + (size_t)NX * NZ; o < e; o++, m++) {
      float A = (th[o] + 2490.f * ql[o] / pi[j]) * (1 + .61f * (q[o] - ql[o]) - ql[o]) - tve[j], B = (th[m] + 2490.f * ql[m] / pi[j - 1]) * (1 + .61f * (q[m] - ql[m]) - ql[m]) - tve[j - 1];
      v[o] += dt * 9.81f / 300.f * .5f * (A + B); float x = fabsf(v[o]); if (x > vm) vm = x;
    }
    /* 2. le bas du domaine : bouffees d'air chaud et humide, une legere descente partout ailleurs */
    { double mo = 0; size_t np = (size_t)NX * NZ; float fin = 1 - lisse(G.fin * .55f, G.fin, t);
      for (k = 0; k < NZ; k++) for (i = 0; i < NX; i++) { float s = 0, x = (i + .5f) * DX, z = (k + .5f) * DX; for (b = 0; b < G.bulles; b++) { if (t < bt[b]) continue; float X = x - bx[b] - 35 * sinf(t * .011f + ba[b]), Z = z - bz[b] - 35 * cosf(t * .013f + ba[b] * 2), r = sqrtf(X * X + Z * Z) / br[b], c = atan2f(Z, X); r *= 1 + .16f * sinf(3 * c + ba[b] + t * .02f) + .09f * sinf(5 * c + 2 * ba[b] - t * .031f); if (r < 1.6f) s = fmaxf(s, bf[b] * lisse(0, 60, t - bt[b]) * (1 - lisse(.35f, 1.25f, r))); } a[(size_t)k * NX + i] = s * fin; mo += s * fin; }
      mo /= np; for (size_t o = 0; o < np; o++) { float s = a[o]; v[o] = G.force * (s - mo) * (.85f + .3f * alea(&H)); for (j = 0; j < 3; j++) { size_t c = o + np * j; float m = .35f * lisse(.02f, .3f, s); th[c] += m * (te[j] + .42f * s + .25f * (alea(&H) - .5f) - th[c]); q[c] += m * (qe[j] + 6.5e-4f * s + 2.0e-4f * (alea(&H) - .5f) - q[c]); } }
      for (size_t o = np * NY; o < NV; o++) v[o] = 0; }
    /* 3. haut du domaine : tout s'y calme */
#pragma omp parallel for schedule(static, 4)
    for (j = 0; j < NY; j++) { float s = lisse(.86f * NY, NY, j) * .12f, y = (j + .5f); (void)y; if (s > 0) for (size_t o = (size_t)NX * NZ * j; o < (size_t)NX * NZ * (j + 1); o++) { u[o] += s * (ue[j] - u[o]); w[o] += s * (we[j] - w[o]); v[o] *= 1 - s; th[o] += s * (te[j] - th[o]); q[o] += s * (qe[j] - q[o]); } }
    projeter(u, v, w, re, im);
    /* 4. deplacement au centre des mailles, au milieu du pas de temps */
    dt = fminf(2.2f, 1.6f * DX / fmaxf(vm, 1.f)); float e = dt / DX;
#pragma omp parallel for schedule(static, 4)
    for (j = 0; j < NY; j++) for (int kk = 0; kk < NZ; kk++) for (int ii = 0; ii < NX; ii++) { size_t o = I(ii, j, kk); lo[o] = .5f * e * (u[o] + u[I((ii + 1) & MX, j, kk)]); hi[o] = .5f * e * (v[o] + v[I(ii, j + 1, kk)]); a[o] = .5f * e * (w[o] + w[I(ii, j, (kk + 1) & MZ)]); }
#pragma omp parallel for schedule(static, 4)
    for (j = 0; j < NY; j++) for (int kk = 0; kk < NZ; kk++) for (int ii = 0; ii < NX; ii++) { size_t o = I(ii, j, kk); float X = ii - .5f * lo[o], Y = j - .5f * hi[o], Z = kk - .5f * a[o]; dx[o] = lire(lo, X, Y, Z, NY, 0, 0); dy[o] = lire(hi, X, Y, Z, NY, 0, 0); dz[o] = lire(a, X, Y, Z, NY, 0, 0); }
    transporter2(th, q, a, re, lo, hi, im, tp, dx, dy, dz);
    transporter(u, a, lo, hi, dx, dy, dz, NY, 0); transporter(w, a, lo, hi, dx, dy, dz, NY, 2); transporter(v, a, lo, hi, dx, dy, dz, NY + 1, 1);
    t += dt; pasn++;
    if (t >= (minute + 1) * 60) {
      minute++; double s = 0; float mx = 0; int jh = 0; for (size_t o = 0; o < N; o++) { s += ql[o]; if (ql[o] > mx) mx = ql[o]; if (ql[o] > 2e-5f) { int jj = o / ((size_t)NX * NZ); if (jj > jh) jh = jj; } }
      printf("%2d min  pas %d  dt %.2f  w max %.1f  eau max %.2f g/kg  somme %.0f  sommet %.0f m au-dessus de la base  (%.0f s)\n", minute, pasn, dt, vm, mx * 1000, s, (jh + .5f) * DX - G.base, maintenant() - t0); fflush(stdout);
      if (minute >= 5) { snprintf(nom, sizeof nom, "%s-%02d.bin", sortie, minute); FILE *f = fopen(nom, "wb"); int e2[4] = { NX, NY, NZ, 0 }; float r[2] = { DX, G.base }; for (size_t o = 0; o < N; o++) a[o] = ql[o] * 1000; fwrite(e2, 4, 4, f); fwrite(r, 4, 2, f); fwrite(a, 4, N, f); fclose(f); }
    }
  }
}

/* ================================================================== 2. lumiere */
/*
 * On part de l'oeil : la vapeur ne prend rien a la lumiere, elle la renvoie ailleurs, des dizaines de fois. A chaque rencontre, ce que chaque soleil envoie la, a travers le nuage
 * (table calculee d'avance), part vers l'oeil. Fonction de phase adoucie, densite reduite d'autant (similitude) : la pointe vive vers l'avant se rajoute dans le jeu, au bon angle.
 */
static int GX, GY, GZ; static float *RHO, GM, *BLOC; static int BX, BY, BZ;  /* densite optique par maille, sommets par blocs de 8 */
#define D(i, j, k) ((size_t)(i) + (size_t)GX * ((size_t)(k) + (size_t)GZ * (size_t)(j)))
static inline float dens(float x, float y, float z) {
  x -= .5f; y -= .5f; z -= .5f; if (x < 0 || y < 0 || z < 0 || x >= GX - 1 || y >= GY - 1 || z >= GZ - 1) return 0;
  int i = (int)x, j = (int)y, k = (int)z; float a = x - i, b = y - j, c = z - k; const float *p = RHO + D(i, j, k), *q = p + GX, *r = p + (size_t)GX * GZ, *s = r + GX;
  float A = p[0] + (p[1] - p[0]) * a, B = q[0] + (q[1] - q[0]) * a, C = r[0] + (r[1] - r[0]) * a, E = s[0] + (s[1] - s[0]) * a; A += (B - A) * c; C += (E - C) * c; return A + (C - A) * b;
}
#define NS 9
static int nsol; static v3 SOL[NS]; static float *OMB[NS]; static int OX, OY, OZ;
static inline float ombre(int n, float x, float y, float z) {
  x = x * .5f - .5f; y = y * .5f - .5f; z = z * .5f - .5f; if (x < 0) x = 0; if (y < 0) y = 0; if (z < 0) z = 0; if (x > OX - 1.001f) x = OX - 1.001f; if (y > OY - 1.001f) y = OY - 1.001f; if (z > OZ - 1.001f) z = OZ - 1.001f;
  int i = (int)x, j = (int)y, k = (int)z; float a = x - i, b = y - j, c = z - k; const float *p = OMB[n] + (size_t)i + (size_t)OX * (k + (size_t)OZ * j), *q = p + OX, *r = p + (size_t)OX * OZ, *s = r + OX;
  float A = p[0] + (p[1] - p[0]) * a, B = q[0] + (q[1] - q[0]) * a, C = r[0] + (r[1] - r[0]) * a, E = s[0] + (s[1] - s[0]) * a; A += (B - A) * c; C += (E - C) * c; return A + (C - A) * b;
}
static inline float phase(float c, float g) { float d = 1 + g * g - 2 * g * c; return (1 - g * g) / (d * sqrtf(d)) * .0795775f; }
static inline int boite(v3 o, v3 d, float *t0, float *t1) {
  float a = 0, b = 1e9f; float O[3] = { o.x, o.y, o.z }, E[3] = { d.x, d.y, d.z }, G[3] = { GX, GY, GZ };
  for (int i = 0; i < 3; i++) { if (fabsf(E[i]) < 1e-7f) { if (O[i] < 0 || O[i] > G[i]) return 0; continue; } float p = -O[i] / E[i], q = (G[i] - O[i]) / E[i]; if (p > q) { float s = p; p = q; q = s; } if (p > a) a = p; if (q < b) b = q; }
  *t0 = a; *t1 = b; return b > a;
}
/* avance jusqu'a la prochaine rencontre (pistage de Woodcock, bloc par bloc) ; rend 0 si l'on sort */
static inline int rencontre(v3 *p, v3 d, hz *h) {
  float t0, t1; if (!boite(*p, d, &t0, &t1)) return 0; float t = t0 + 1e-4f;
  for (int garde = 0; garde < 4000; garde++) {
    float x = p->x + d.x * t, y = p->y + d.y * t, z = p->z + d.z * t; int i = (int)(x * .125f), j = (int)(y * .125f), k = (int)(z * .125f);
    if (t >= t1 || i < 0 || j < 0 || k < 0 || i >= BX || j >= BY || k >= BZ) return 0;
    /* sortie du bloc */
    float s = 1e9f, q; if (d.x > 1e-7f) { q = ((i + 1) * 8 - x) / d.x; if (q < s) s = q; } else if (d.x < -1e-7f) { q = (i * 8 - x) / d.x; if (q < s) s = q; }
    if (d.y > 1e-7f) { q = ((j + 1) * 8 - y) / d.y; if (q < s) s = q; } else if (d.y < -1e-7f) { q = (j * 8 - y) / d.y; if (q < s) s = q; }
    if (d.z > 1e-7f) { q = ((k + 1) * 8 - z) / d.z; if (q < s) s = q; } else if (d.z < -1e-7f) { q = (k * 8 - z) / d.z; if (q < s) s = q; }
    float m = BLOC[i + BX * (k + BZ * j)], fin = t + (s > 0 ? s : 0) + 1e-3f;
    if (m > 1e-5f) for (;;) { t -= logf(1 - alea(h)) / m; if (t >= fin) break; float r = dens(p->x + d.x * t, p->y + d.y * t, p->z + d.z * t); if (alea(h) * m < r) { if (t >= t1) return 0; p->x += d.x * t; p->y += d.y * t; p->z += d.z * t; return 1; } }
    t = fin;
  }
  return 0;
}
static inline v3 devie(v3 d, float g, hz *h) {
  float e = alea(h), c, s, a = 6.2831853f * alea(h); if (fabsf(g) < 1e-3f) c = 1 - 2 * e; else { float q = (1 - g * g) / (1 - g + 2 * g * e); c = (1 + g * g - q * q) / (2 * g); } if (c > 1) c = 1; if (c < -1) c = -1; s = sqrtf(1 - c * c);
  v3 u, w; if (fabsf(d.y) < .99f) { float l = 1 / sqrtf(d.x * d.x + d.z * d.z); u = (v3){ -d.z * l, 0, d.x * l }; } else u = (v3){ 1, 0, 0 }; w = (v3){ d.y * u.z - d.z * u.y, d.z * u.x - d.x * u.z, d.x * u.y - d.y * u.x };
  float x = s * cosf(a), y = s * sinf(a); v3 r = { d.x * c + u.x * x + w.x * y, d.y * c + u.y * x + w.y * y, d.z * c + u.z * x + w.z * y }; float l = 1 / sqrtf(r.x * r.x + r.y * r.y + r.z * r.z); r.x *= l; r.y *= l; r.z *= l; return r;
}
/* bruit de gradient, pour le grain plus fin que la simulation */
static inline float grad(int x, int y, int z, float a, float b, float c) { uint32_t h = (uint32_t)x * 374761393u + (uint32_t)y * 668265263u + (uint32_t)z * 2147483647u; h = (h ^ (h >> 13)) * 1274126177u; h ^= h >> 16; switch (h & 15) { case 0: case 12: return a + b; case 1: case 13: return -a + b; case 2: return a - b; case 3: return -a - b; case 4: return a + c; case 5: return -a + c; case 6: return a - c; case 7: return -a - c; case 8: return b + c; case 9: case 14: return -b + c; case 10: return b - c; default: return -b - c; } }
static float perlin(float x, float y, float z) {
  float X = floorf(x), Y = floorf(y), Z = floorf(z), a = x - X, b = y - Y, c = z - Z; int i = (int)X, j = (int)Y, k = (int)Z; float u = a * a * a * (a * (a * 6 - 15) + 10), v = b * b * b * (b * (b * 6 - 15) + 10), w = c * c * c * (c * (c * 6 - 15) + 10), s = 0;
  for (int q = 0; q < 8; q++) { int e = q & 1, f = q >> 1 & 1, g = q >> 2; s += (e ? u : 1 - u) * (f ? v : 1 - v) * (g ? w : 1 - w) * grad(i + e, j + f, k + g, a - e, b - f, c - g); } return s;
}

/* entree sortie l h rayons azimut site finesse opaque grain x0 y0 z0 x1 y1 z1 (cadre en mailles de la simulation) */
static void eclaire(int c, char **v) {
  const char *ent = v[0], *sor = v[1]; int L = atoi(v[2]), H = atoi(v[3]), NR = atoi(v[4]); float az = atof(v[5]) * M_PI / 180, si = atof(v[6]) * M_PI / 180, fi = atof(v[7]), opaque = atof(v[8]), grain = atof(v[9]); int C[6]; for (int i = 0; i < 6; i++) C[i] = atoi(v[10 + i]);
  float larg = atof(v[16]), cy = atof(v[17]), cote = atof(v[18]), prof = 0; (void)c;     /* largeur de l'image (m), hauteur visee au-dessus du bas du cadre (m), decalage lateral (m) */
  FILE *f = fopen(ent, "rb"); int e[4]; float r[2]; if (!f || fread(e, 4, 4, f) != 4 || fread(r, 4, 2, f) != 2) { fprintf(stderr, "lecture %s\n", ent); exit(1); }
  size_t N = (size_t)e[0] * e[1] * e[2]; float *S = zone(N); if (fread(S, 4, N, f) != N) exit(1); fclose(f); NX = e[0]; NY = e[1]; NZ = e[2]; MX = NX - 1; MZ = NZ - 1; float dx = r[0];
  /* le domaine se repete en x et en z : on le fait tourner pour que le nuage soit au milieu et que la coupure passe la ou il y a le moins d'eau */
  { double *sx = calloc(NX, 8), *sz = calloc(NZ, 8), m, best; int rx = 0, rz = 0; for (int j = 0; j < NY; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) { float q = S[I(i, j, k)]; sx[i] += q; sz[k] += q; }
    int w = NX / 16; best = 1e30; for (int i = 0; i < NX; i++) { m = 0; for (int a = -w; a <= w; a++) m += sx[(i + a) & MX]; if (m < best) { best = m; rx = i; } } best = 1e30; w = NZ / 16; for (int k = 0; k < NZ; k++) { m = 0; for (int a = -w; a <= w; a++) m += sz[(k + a) & MZ]; if (m < best) { best = m; rz = k; } }
    float *T = zone(N); for (int j = 0; j < NY; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) T[I(i, j, k)] = S[I((i + rx) & MX, j, (k + rz) & MZ)]; free(S); S = T; free(sx); free(sz);
    /* puis le centre de gravite au centre du cadre */
    double gx = 0, gz = 0, g0 = 0; for (int j = 0; j < NY; j++) for (int k = 0; k < NZ; k++) for (int i = 0; i < NX; i++) { float q = S[I(i, j, k)]; gx += q * i; gz += q * k; g0 += q; } gx /= g0; gz /= g0; cote += (gx + .5 - NX * .5) * cosf(az) * dx - (gz + .5 - NZ * .5) * sinf(az) * dx; prof = (gx + .5 - NX * .5) * sinf(az) * dx + (gz + .5 - NZ * .5) * cosf(az) * dx; }
  int lx = C[3] - C[0], ly = C[4] - C[1], lz = C[5] - C[2]; GX = (int)(lx * fi); GY = (int)(ly * fi); GZ = (int)(lz * fi); GM = dx / fi; RHO = zone((size_t)GX * GY * GZ);
  /* extinction (par maille fine) : 1,5 LWC / (rho_eau r_eff), r_eff 9 microns ; reduite par similitude (g 0,85 -> 0,5) */
  float K = 1.5f * 1e-3f / (1000 * 9e-6f) * (.15f / .5f) * opaque * GM;
#pragma omp parallel for schedule(dynamic, 2)
  for (int j = 0; j < GY; j++) for (int k = 0; k < GZ; k++) for (int i = 0; i < GX; i++) {
    float x = C[0] + (i + .5f) / fi - .5f, y = C[1] + (j + .5f) / fi - .5f, z = C[2] + (k + .5f) / fi - .5f, X = x, Y = y, Z = z, q;
    if (grain > 0) { for (int o = 0; o < 3; o++) { float F = .11f * (1 << o) * dx / 9.f, a = grain * .62f / (F * 1.9f) * .22f; X += a * perlin(x * F + 3.1f, y * F, z * F + 7.7f * o); Y += a * perlin(x * F + 31.7f, y * F + 11.3f, z * F + o); Z += a * perlin(x * F - 17.3f, y * F + 5.9f * o, z * F + 41.1f); } }
    q = lire(S, X, Y, Z, NY, 0, 0);
    if (grain > 0 && q > 0) { float n = perlin(x * .42f, y * .42f, z * .42f) * .6f + perlin(x * .93f, y * .93f + 9, z * .93f) * .4f; q = fmaxf(0, q + grain * n * .16f * (1 - lisse(.1f, .55f, q))); }
    /* bords nets la ou l'air monte encore : la vapeur mince s'efface */
    q = q * lisse(.004f, .10f, q); RHO[D(i, j, k)] = q * K;
  }
  free(S);
  BX = (GX + 7) / 8; BY = (GY + 7) / 8; BZ = (GZ + 7) / 8; BLOC = zone((size_t)BX * BY * BZ);
  for (int j = 0; j < GY; j++) for (int k = 0; k < GZ; k++) for (int i = 0; i < GX; i++) { float q = RHO[D(i, j, k)]; if (q <= 0) continue; for (int b = (j ? j - 1 : 0) / 8; b <= (j + 1) / 8 && b < BY; b++) for (int g = (k ? k - 1 : 0) / 8; g <= (k + 1) / 8 && g < BZ; g++) for (int a = (i ? i - 1 : 0) / 8; a <= (i + 1) / 8 && a < BX; a++) { float *m = BLOC + a + BX * (g + BZ * b); if (q > *m) *m = q; } }
  /* repere de l'image : z' vers l'oeil, x' a droite ; l'oeil est plus bas que le nuage (site) */
  v3 vers = { sinf(az) * cosf(si), -sinf(si), cosf(az) * cosf(si) }, dro = { cosf(az), 0, -sinf(az) }, hau = { vers.y * dro.z - vers.z * dro.y, vers.z * dro.x - vers.x * dro.z, vers.x * dro.y - vers.y * dro.x };
  /* soleils : quatre azimuts par rapport au regard (0 face eclairee, 90 droite, 180 contre-jour, 270 gauche), deux hauteurs */
  static const float SI[2] = { 7, 40 }; nsol = 8; for (int n = 0; n < 8; n++) { float a = az + (n & 3) * M_PI / 2, h = SI[n >> 2] * M_PI / 180; SOL[n] = (v3){ sinf(a) * cosf(h), sinf(h), cosf(a) * cosf(h) }; }
  OX = GX / 2; OY = GY / 2; OZ = GZ / 2; double t0 = maintenant();
  for (int n = 0; n < nsol; n++) {
    OMB[n] = zone((size_t)OX * OY * OZ); v3 d = SOL[n];
#pragma omp parallel for schedule(dynamic, 2)
    for (int j = 0; j < OY; j++) for (int k = 0; k < OZ; k++) for (int i = 0; i < OX; i++) { float x = 2 * i + 1, y = 2 * j + 1, z = 2 * k + 1, s = 0, t = .7f; for (; s < 12; t += 1.5f) { float X = x + d.x * t, Y = y + d.y * t, Z = z + d.z * t; if (X < 0 || Y < 0 || Z < 0 || X >= GX || Y >= GY || Z >= GZ) break; int bi = (int)(X * .125f), bj = (int)(Y * .125f), bk = (int)(Z * .125f); if (BLOC[bi + BX * (bk + BZ * bj)] <= 0) { t += 2.5f; continue; } s += 1.5f * dens(X, Y, Z); } OMB[n][(size_t)i + (size_t)OX * (k + (size_t)OZ * j)] = expf(-s); }
  }
  printf("ombres %.0f s, grille %d x %d x %d\n", maintenant() - t0, GX, GY, GZ); fflush(stdout);
  /* images : 8 soleils, ciel, sol, opacite, profondeur */
  int NC = 12; float *im = zone((size_t)L * H * NC), pm = larg / L / GM; v3 cen = { GX * .5f, cy / GM, GZ * .5f }; cen.x += dro.x * cote / GM; cen.z += dro.z * cote / GM; if (si > 1) { cen.x += prof * sinf(az) / GM; cen.z += prof * cosf(az) / GM; }     /* vu d'en dessous : centre dans les deux sens */
  const float g = .5f; int faites = 0;
#pragma omp parallel for schedule(dynamic, 1)
  for (int y = 0; y < H; y++) {
    hz h = { 77777ULL * (y + 1) + 13 }; for (int i = 0; i < 9; i++) hasard(&h);
    for (int x = 0; x < L; x++) {
      float *o = im + ((size_t)y * L + x) * NC; double som[12] = { 0 }; int touche = 0;
      for (int n = 0; n < NR; n++) {
        float a = (x - L * .5f + alea(&h)) * pm, b = (H * .5f - y - alea(&h)) * pm; v3 p = { cen.x + dro.x * a + hau.x * b + vers.x * 900, cen.y + hau.y * b + vers.y * 900, cen.z + dro.z * a + hau.z * b + vers.z * 900 }, d = { -vers.x, -vers.y, -vers.z }, q = p;
        if (n == 24 && !touche) break;
        if (!rencontre(&p, d, &h)) continue;
        touche++; som[10] += 1; som[11] += sqrtf((p.x - q.x) * (p.x - q.x) + (p.y - q.y) * (p.y - q.y) + (p.z - q.z) * (p.z - q.z)) - 900;
        for (int k = 0; k < 600; k++) {
          for (int s = 0; s < nsol; s++) { v3 S2 = SOL[s]; float T = ombre(s, p.x, p.y, p.z); if (T > 1e-4f) som[s] += T * phase(d.x * S2.x + d.y * S2.y + d.z * S2.z, g); }
          d = devie(d, g, &h);
          if (!rencontre(&p, d, &h)) { if (d.y > 0) som[8] += .55f + .9f * expf(-d.y * 3.2f) * .5f + .1f; else som[9] += 1; break; }
        }
      }
      for (int k = 0; k < NC; k++) o[k] = som[k] / NR; if (som[10] > 0) o[11] = som[11] / som[10] * GM;
    }
#pragma omp critical
    { faites++; if (faites % 32 == 0) { printf("ligne %d / %d  %.0f s\n", faites, H, maintenant() - t0); fflush(stdout); } }
  }
  f = fopen(sor, "wb"); int e2[4] = { L, H, NC, 0 }; fwrite(e2, 4, 4, f); fwrite(im, 4, (size_t)L * H * NC, f); fclose(f);
}

int main(int c, char **v) {
  if (c >= 9 && !strcmp(v[1], "simule")) simule(v[2], atoi(v[3]), atoi(v[4]), atof(v[5]), atof(v[6]) * 60, atoi(v[7]), atoi(v[8]));
  else if (c >= 21 && !strcmp(v[1], "eclaire")) eclaire(c - 2, v + 2);
  else { fprintf(stderr, "ciel simule sortie n h pas minutes graine genre | ciel eclaire entree sortie l h rayons azimut site finesse opaque grain x0 y0 z0 x1 y1 z1 largeur hauteur decalage\n"); return 1; }
  return 0;
}
