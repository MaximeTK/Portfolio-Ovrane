/** Fond vivant de la Bande 16 : nappes, détails en flaques, ondes de l'œil */
import type { ColorPalette } from './colorPalettes';

type Rgb = [number, number, number];
interface Teinte {
  arc: boolean;
  base: Rgb;
  stops: Rgb[];
}
interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const NOIR: Rgb = [5, 5, 6];
const hexa = (h: string): Rgb => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as Rgb;
const melange = (a: Rgb, b: Rgb, f: number): Rgb => a.map((v, k) => v + (b[k] - v) * f) as Rgb;
const css = (c: Rgb, a = 1) => `rgb(${c.map(Math.round).join(' ')} / ${a})`;

/** Teinte d'une palette : fond assombri, nappes du bas vers la lumière */
export function teinteDe(p: ColorPalette, vif = false): Teinte {
  if (p.arc) return { arc: true, base: NOIR, stops: vif ? VIF : [] };
  const lumiere = hexa(p.lumiere);
  return { arc: false, base: melange(NOIR, hexa(p.topColor), 0.55), stops: [hexa(p.bottomColor), lumiere, melange(lumiere, [255, 255, 255], 0.5)] };
}

/** Couleur de base d'une palette, pour le fond avant le premier dessin */
export const baseDe = (p: ColorPalette) => css(teinteDe(p).base);

// Thème sombre : dégradé du logo en boucle, avivé car les nappes le pâlissent
const VIF: Rgb[] = [[255, 108, 253], [255, 193, 153], [215, 239, 0], [44, 253, 181], [0, 234, 251], [168, 170, 255]];

// Couleur : dégradé du logo, arc-en-ciel d'avant en clair, ou aller-retour
function couleur(c: Teinte, u: number, t: number): Rgb {
  if (c.arc && c.stops.length) {
    const n = c.stops.length, x = (((((u * 300 + t * 24) / 360) % 1) + 1) % 1) * n, i = Math.floor(x);
    return melange(c.stops[i], c.stops[(i + 1) % n], x - i);
  }
  if (c.arc) {
    const h = (((u * 300 + t * 24) % 360) + 360) % 360, l = 0.62, q = 0.95 * Math.min(l, 1 - l);
    const k = (n: number) => (n + h / 30) % 12;
    return [0, 8, 4].map((n) => 255 * (l - q * Math.max(-1, Math.min(k(n) - 3, 9 - k(n), 1)))) as Rgb;
  }
  let x = (((u + t * 0.05) % 1) + 1) % 1;
  x = x < 0.5 ? x * 2 : 2 - x * 2;
  const n = c.stops.length - 1, i = Math.min(n - 1, Math.floor(x * n));
  return melange(c.stops[i], c.stops[i + 1], x * n - i);
}

// Réglages retenus sur la Bande 16
const G = 10, IPS = 60, ALPHA = 0.8, FS = 10, CW = 6.5, CH = 13;
const T_ONDE = 3, S0 = 1.14, NB_ONDES = 4, EXTINCTION = 0.55, LARGEUR = 1.05, FONDU = 2.5;
// Pointes de la protection de l'œil un peu rentrées ; bokeh qui naissent en 2,4 s
const POINTE = 1.1, ARRIVEE = 2.4;
// Silhouette du logo d'Illusion : demi-colonne, pente et départ des pieds
const COLONNE = 0.401, PENTE = 0.9286, PIED = 0.1049;
const V6 = [[0, -0.5], [0.5, -0.262], [0.5, 0.262], [0, 0.5], [-0.5, 0.262], [-0.5, -0.262]];
const ENCRE = 'rgb(204 204 204)';
const MOTS = ['const', 'let', '=>', 'onde', 'œil', 'teinte(u)', 'S.bruit(x,', 'y)', 'hex(o,', '3.37)', 'return', '{', '}', 'for', '(i=0;',
  'i<n;', 'i++)', 'if', '(d<3.5)', 'ctx.fill()', '0.476', 'nappes(t)', 'masque', 'alpha', '0x3F', 'await', 'appel()', 'jade', 'rejeu',
  'arbre', '+=', '*', '//', 'ok'];
// Panneaux du calque du milieu et pas des repères en croix
const PW = 18 * CW, PH = 7 * CH, PC = 190;

// Le même dessin sur le GPU : un triangle couvre l'écran, chaque pixel se calcule
const f = (v: number) => (Number.isInteger(v) ? v.toFixed(1) : String(v));
const SOMMET = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 0.0, 1.0); }`;
const ENTETE = `#version 300 es
precision highp float;
precision highp int;
out vec4 sortie;
vec2 pd;
float couvre(vec2 a, vec2 b) {
  vec2 d = max(min(b, pd + 0.5) - max(a, pd - 0.5), 0.0);
  return d.x * d.y;
}
`;
// Coulisses : trame, points, binaire, panneaux et repères, comme le canvas d'origine
const COULISSES = ENTETE + `
uniform sampler2D tM;
uniform sampler2D tQ;
uniform sampler2D tA;
uniform highp usampler2D tL;
uniform highp usampler2D tP;
uniform vec2 uWH;
uniform float uK;
uniform float uDh;
uniform ivec2 uCR;
uniform vec2 uAt;
uniform vec2 uAtT;
uniform int uHex[16];
uniform int uDeux;
uniform int uXY[2];
uniform ivec4 uN;
uniform vec4 uF;
uniform ivec2 uN3;
uniform vec2 uF3;
uniform ivec4 uTi;
uniform vec4 uTf;
uniform int uDq;
uniform float uDr;
uniform sampler2D tPa;
uniform ivec2 uP0;
uniform ivec2 uPN;
const float G = ${f(G)}, CW = ${f(CW)}, CH = ${f(CH)}, PW = ${f(PW)}, PH = ${f(PH)}, PC = ${f(PC)};
const int BAYER[16] = int[16](0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5);
float lis(float a, float b, float x) {
  float v = clamp((x - a) / (b - a), 0.0, 1.0);
  return v * v * (3.0 - 2.0 * v);
}
float lin(float a, float b, float f) { return a + (b - a) * f; }
uint hu(int a, int b, int c) {
  uint n = uint(a) * 374761393u + uint(b) * 668265263u + uint(c) * 1274126177u;
  n = (n ^ (n >> 13)) * 1274126177u;
  return n ^ (n >> 16);
}
float hf(int a, int b) { return float(hu(a, b, 0)) / 4294967296.0; }
float e(vec2 p) {
  float fx = min(float(uCR.x) - 1.001, max(0.0, p.x / G - 0.5)), fy = min(float(uCR.y) - 1.001, max(0.0, p.y / G - 0.5));
  ivec2 q = ivec2(fx, fy);
  float a = fx - float(q.x), b = fy - float(q.y);
  return (texelFetch(tM, q, 0).r * (1.0 - a) + texelFetch(tM, q + ivec2(1, 0), 0).r * a) * (1.0 - b)
    + (texelFetch(tM, q + ivec2(0, 1), 0).r * (1.0 - a) + texelFetch(tM, q + ivec2(1, 1), 0).r * a) * b;
}
float glyphe(int i, vec2 o, float s) {
  if (s <= 0.02) return 0.0;
  s = min(s, 1.0);
  vec2 a = vec2(o.x + CW * (1.0 - s) * 0.5, o.y) * uK;
  float c = couvre(a, a + uAt * vec2(s, 1.0));
  if (c <= 0.0) return 0.0;
  vec2 t = clamp(vec2((pd.x - a.x) / s, pd.y - a.y), vec2(0.5), uAt - 0.5);
  return c * texture(tA, (t + vec2(float(i) * uAt.x, 0.0)) / uAtT).a;
}
// Pixel hors de la case d'un glyphe posé en o, même ouvert au plus large
bool hors(vec2 o) {
  vec2 a = o * uK;
  return any(lessThanEqual(pd + 0.5, a)) || any(greaterThanEqual(pd - 0.5, a + uAt));
}
int pv(int i) { return int(texelFetch(tP, ivec2(i & 255, 0), 0).r); }
float h3(int x, int y, int z) { return float(pv(pv(pv(x) + y) + z)) / 127.5 - 1.0; }
float doux(float u) { return u * u * (3.0 - 2.0 * u); }
float bruit(vec2 p) {
  int X = int(floor(p.x)), Y = int(floor(p.y)), Z = uTi.w;
  float u = doux(p.x - float(X)), v = doux(p.y - float(Y)), w = doux(uTf.w);
  return lin(lin(lin(h3(X, Y, Z), h3(X + 1, Y, Z), u), lin(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v),
    lin(lin(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), lin(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v), w);
}
float ovale(vec2 c, vec2 r) {
  if (r.x < 1e-4) return 0.0;
  float n = 0.0;
  for (int j = 0; j < 4; j++) for (int i = 0; i < 4; i++) {
    vec2 d = (pd - 0.5 + (vec2(i, j) + 0.5) * 0.25 - c) / r;
    n += step(dot(d, d), 1.0);
  }
  return n / 16.0;
}
// Panneau ouvert : sorte et ouverture, calculées une fois par panneau en JS
vec2 panneau(int bi, int bj) {
  ivec2 q = ivec2(bi, bj) - uP0;
  return any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, uPN)) ? vec2(0.0) : texelFetch(tPa, q, 0).rg;
}
int chiffre(int v, int n) {
  int p = 3 - n;
  for (int w = v / 10000; w > 0; w /= 10) p++;
  for (int z = 0; z < p; z++) v /= 10;
  return v % 10;
}
void main() {
  pd = vec2(gl_FragCoord.x, uDh - gl_FragCoord.y);
  vec2 P = pd / uK;
  // Aucune case voisine au seuil : rien ne se dessine ici
  float mx = texelFetch(tM, clamp(ivec2(P / G - 0.5), ivec2(0), uCR - 1), 0).g;
  if (mx < 0.04) {
    sortie = vec4(0.0);
    return;
  }
  float reste = 1.0, cov = 0.0;
  ivec2 l0 = ivec2(floor((P - 0.5 / uK) / 4.0));
  for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    ivec2 l = l0 + ivec2(i, j);
    vec2 q = vec2(l) * 4.0;
    if (l.x < 0 || l.y < 0 || q.x >= uWH.x || q.y >= uWH.y) continue;
    float c = couvre(q * uK, (q + 3.2) * uK);
    if (c <= 0.0) continue;
    float v = e(q);
    if (v >= 0.04 && v <= 0.7 && 14.0 * (v < 0.35 ? v / 0.35 : (0.7 - v) / 0.35) > float(BAYER[(l.y & 3) * 4 + (l.x & 3)]) + 0.5) cov += c;
  }
  reste *= 1.0 - min(cov, 1.0);
  // Chaque calque a son seuil : sous lui partout autour, il est sauté
  mx += 1e-5;
  // Un point ne dépasse pas 2,7 px de son centre
  vec2 gp = 7.0 + 14.0 * floor((P - 7.0) / 14.0 + 0.5);
  if (mx >= 0.7 && gp.x >= 7.0 && gp.y >= 7.0 && gp.x < uWH.x && gp.y < uWH.y && all(lessThan(abs(P - gp), vec2(2.7 + 1.0 / uK)))) {
    float v = e(gp);
    if (v >= 0.7) {
      float s = lis(0.7, 0.8, v), b = bruit(gp * 0.02), r = 1.0 + 2.4 * (b - 0.3);
      reste *= 1.0 - (b > 0.3 ? ovale(gp * uK, vec2(r * s, r) * uK) : couvre((gp - vec2(0.75 * s, 0.75)) * uK, (gp + vec2(0.75 * s, 0.75)) * uK));
    }
  }
  ivec2 L = ivec2(floor((P - uF.xy) / vec2(CW, CH)));
  if (mx >= 0.65) for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
    ivec2 l = L - ivec2(i, j);
    vec2 o = vec2(l) * vec2(CW, CH) + uF.xy;
    if (l.x < (uF.x > 0.0 ? -1 : 0) || l.y < (uF.y > 0.0 ? -1 : 0) || o.x >= uWH.x || o.y >= uWH.y || hors(o)) continue;
    int cc = l.x - uN.x, r = l.y - uN.y;
    if (hu(cc >> 3, r >> 2, 5) > 773094113u) continue;
    float v = e(o + vec2(CW, CH) * 0.5);
    if (v < 0.65) continue;
    bool un = hu(cc, r, uTi.x + int(floor(uTf.x + hf(r, cc) * 9.0))) > 2147483648u;
    reste *= 1.0 - glyphe(uHex[un ? 1 : 0], o, lis(0.65, 0.75, v)) * (un ? 0.8 : 0.3);
  }
  // Un journal occupe aussi la case du dessous : elle lui revient
  ivec2 B = ivec2(floor((P - uF.zw) / vec2(PW, PH)));
  vec2 pan = mx >= 0.5 ? panneau(B.x - uN.z, B.y - uN.w) : vec2(0.0);
  int bas = B.y;
  if (mx >= 0.5 && pan.x == 0.0 && panneau(B.x - uN.z, B.y - 1 - uN.w).x == 2.0) {
    pan = panneau(B.x - uN.z, B.y - 1 - uN.w);
    bas = B.y - 1;
  }
  int so = int(pan.x);
  if (so > 0) {
    int bi = B.x - uN.z, bj = bas - uN.w;
    vec2 X0 = vec2(float(B.x) * PW + uF.z, float(bas) * PH + uF.w);
    float ou = pan.y;
    vec2 a = vec2(X0.x + (PW - CW) * (1.0 - ou) * 0.5, X0.y);
    float clip = couvre(a * uK, (a + vec2((PW - CW) * ou, (so == 2 ? 2.0 * PH : PH) - CH)) * uK);
    if (clip > 0.0 && so == 2) {
      float d = uDr + float(bi) * 40.0, y0 = X0.y - (d - floor(d / CH) * CH);
      int n0 = int(floor((P.y - y0) / CH)), c0 = int(floor((P.x - X0.x) / CW)), l = uDq + int(floor(d / CH)) + bj * 11;
      for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
        int n = n0 - j, ci = c0 - i;
        vec2 o = vec2(X0.x + float(ci) * CW, y0 + float(n) * CH);
        if (n < 0 || n > 14 || ci < 0 || ci > 16 || hors(o)) continue;
        uint car = texelFetch(tL, ivec2(ci, (l + n) & 63), 0).r;
        float v = e(o + vec2(CW, CH) * 0.5);
        if (car != 255u && v > 0.5) reste *= 1.0 - glyphe(int(car), o, lis(0.5, 0.6, v)) * 0.9 * clip;
      }
    } else if (clip > 0.0) {
      int r0 = int(floor((P.y - X0.y) / CH)), c0 = int(floor((P.x - X0.x) / CW));
      for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
        int lr = r0 - j, lc = c0 - i, car = -1;
        vec2 o = X0 + vec2(float(lc) * CW, float(lr) * CH);
        if (lr < 0 || lr > 5 || lc < 0 || lc > 16 || hors(o)) continue;
        float v = e(o + vec2(CW, CH) * 0.5);
        int r = bj * 7 + lr;
        if (lc < 4) {
          uint h = hu(bi, bj, 0);
          car = uHex[((int((h >> 18) * 3u + (((h & 262143u) * 3u) >> 18)) + abs(r) * 16) >> (12 - lc * 4)) & 15];
        } else if (lc == 4) car = uDeux;
        else if (lc >= 6 && (lc - 6) % 3 != 2) {
          int q = lc - 6, o8 = int(hu(bi * 8 + q / 3, r, uTi.z + int(floor(uTf.z + hf(r, bi) * 5.0))) >> 24);
          car = uHex[q % 3 != 0 ? o8 & 15 : o8 >> 4];
        }
        if (car >= 0 && v >= 0.5) reste *= 1.0 - glyphe(car, o, lis(0.5, 0.6, v)) * (lc < 5 ? 0.5 : 1.0) * clip;
      }
    }
  }
  ivec2 C = ivec2(floor((P + vec2(6.5, 26.0) - uF3) / PC));
  vec2 c = vec2(C) * PC + uF3;
  if (mx >= 0.4 && c.x >= P.x - 39.0 && c.y >= P.y - 6.5 && C.x >= (uF3.x > 0.0 ? -1 : 0) && C.y >= (uF3.y > 0.0 ? -1 : 0) && c.x < uWH.x && c.y < uWH.y) {
    int i = C.x - uN3.x, j = C.y - uN3.y;
    float v = hu(i, j, 9) <= 2362232012u ? e(c) : 0.0;
    if (v >= 0.4) {
      float s = lis(0.4, 0.5, v);
      vec2 h0 = c - vec2(6.0 * s, 0.5), h1 = c + vec2(6.0 * s, 0.5), v0 = c - vec2(0.5, 6.0), v1 = c + vec2(0.5, 6.0);
      reste *= 1.0 - clamp(couvre(h0 * uK, h1 * uK) + couvre(v0 * uK, v1 * uK) - couvre(max(h0, v0) * uK, min(h1, v1) * uK), 0.0, 1.0);
      if (hu(j, i, 9) <= 2147483648u && s > 0.02) {
        int n0 = int(floor((P.x - c.x - 5.0 * s - CW * (1.0 - s) * 0.5) / (CW * s)));
        ivec2 xy = abs(ivec2(floor(c + 0.5)));
        for (int ligne = 0; ligne < 2; ligne++) for (int dn = 0; dn < 2; dn++) {
          int n = n0 - dn;
          if (n < 0 || n > 4) continue;
          int car = n == 0 ? uXY[ligne] : uHex[chiffre(xy[ligne], n - 1)];
          reste *= 1.0 - glyphe(car, vec2(c.x + (5.0 + float(n) * CW) * s, c.y - (ligne == 0 ? 26.0 : 15.0)), s);
        }
      }
    }
  }
  // Calque sur 8 bits comme le canvas, puis masqué par cases
  float A = 1.0 - reste;
  sortie = vec4(vec3(floor(${f(204 / 255)} * A * 255.0 + 0.5)), floor(A * 255.0 + 0.5)) / 255.0 * texture(tQ, pd / (G * uK) / vec2(uCR)).a;
}`;
// Fond complet : nappes en écran, fond dessous, coulisses en densité, puis ondes
const FOND = ENTETE + `
uniform sampler2D tD;
uniform float uK;
uniform float uCh;
uniform vec2 uDest;
uniform vec4 uN[16];
uniform vec4 uS[24];
uniform vec3 uBase;
uniform int uDet;
uniform int uNZ;
uniform vec4 uZ[16];
uniform int uNO;
uniform vec4 uO[4];
uniform vec4 uOeil;
vec4 q8(vec4 v) { return floor(v * 255.0 + 0.5) / 255.0; }
vec3 q8(vec3 v) { return floor(v * 255.0 + 0.5) / 255.0; }
float densite(float s, float a, float d) {
  if (d == 0.0) return 0.0;
  // Couleur égale à l'alpha : le filtrage peut la faire passer d'un rien au-dessus
  float e = a - s;
  return e <= 0.0 ? a + d * (1.0 - a) : min(1.0, d * a / e) * a + d * (1.0 - a);
}
const vec2 V[6] = vec2[6](${V6.map(([x, y]) => `vec2(${f(x)}, ${f(y)})`).join(', ')});
void main() {
  pd = vec2(gl_FragCoord.x, uCh - gl_FragCoord.y);
  vec2 p = pd / uK;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < 8; i++) {
    vec4 a = uN[2 * i], b = uN[2 * i + 1];
    vec2 d = p - a.xy;
    float u = (d.x * a.z + d.y * a.w) * b.x, w = (d.y * a.z - d.x * a.w) * b.y, r = u * u + w * w;
    if (r >= 1.0) continue;
    r = sqrt(r);
    int k = 3 * i + (r < 0.45 ? 0 : 1);
    vec4 c = mix(uS[k], uS[k + 1], r < 0.45 ? r / 0.45 : (r - 0.45) / 0.55);
    acc = q8(acc + vec4(c.rgb * c.a, c.a) - acc * vec4(c.rgb * c.a, c.a));
  }
  vec3 col = q8(acc.rgb + uBase * (1.0 - acc.a));
  if (uDet == 1) {
    vec4 s = texture(tD, vec2(pd.x / uDest.x, 1.0 - pd.y / uDest.y)) * ${f(ALPHA)};
    float cov = clamp(uDest.x - pd.x + 0.5, 0.0, 1.0) * clamp(uDest.y - pd.y + 0.5, 0.0, 1.0);
    for (int z = 0; z < 16; z++) {
      if (z >= uNZ) break;
      vec4 r = uZ[z] * uK;
      cov *= 1.0 - couvre(r.xy, r.xy + r.zw);
    }
    col = q8(mix(col, vec3(densite(s.r, s.a, col.r), densite(s.g, s.a, col.g), densite(s.b, s.a, col.b)), cov));
    // Ondes : un même hexagone à chaque taille, ses côtés calculés une fois
    float cote[6], pas[6];
    for (int j = 0; j < 6 && uNO > 0; j++) {
      vec2 a = V[j] * uOeil.zw * uK, b = V[(j + 1) % 6] * uOeil.zw * uK, n = normalize(vec2(b.y - a.y, a.x - b.x));
      n = dot(n, a) < 0.0 ? -n : n;
      cote[j] = dot(n, pd - uOeil.xy * uK);
      pas[j] = dot(n, a);
    }
    for (int i = 0; i < 4; i++) {
      if (i >= uNO) break;
      float t = uO[i].x, sd = -1e9;
      for (int j = 0; j < 6; j++) sd = max(sd, cote[j] - t * pas[j]);
      col = q8(mix(col, vec3(1.0), 0.85 * uO[i].y * clamp((1.2 + 0.12 * t) * uK * 0.5 + 0.5 - abs(sd), 0.0, 1.0)));
    }
  }
  sortie = vec4(col, 1.0);
}`;

const lis = (a: number, b: number, x: number) => {
  const v = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return v * v * (3 - 2 * v);
};
const hache = (a: number, b: number, c = 0) => {
  let n = Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
};

/** Fond lancé : `lent`, une image sur deux ; `eveil`, bokeh nés ; `details`, coulisses */
// `cache` : sous le noir du hub, posé d'un coup ; `peinte` : image à l'écran
export function lancerFond(toile: HTMLCanvasElement, lirePalette: () => ColorPalette, actif: () => boolean, lent: () => boolean, eveil: () => boolean,
  details: () => boolean, cache: () => boolean, peinte: () => void): () => void {
  // WebGL 2 d'abord ; sans lui, ou s'il se perd, le même dessin en Canvas 2D
  let gl = toile.getContext('webgl2', { antialias: false, depth: false, stencil: false, failIfMajorPerformanceCaveat: true });
  let ecran = toile, ctx = (gl ? null : toile.getContext('2d')) as CanvasRenderingContext2D;
  // Bruit de valeur en 3D, lissé, entre -1 et 1, tiré d'une graine fixe
  let graine = 1234567;
  const alea = () => (graine = (graine * 1103515245 + 12345) % 2147483648) / 2147483648;
  const P = Array.from({ length: 512 }, () => Math.floor(alea() * 256));
  const h3 = (x: number, y: number, z: number) => P[(P[(P[x & 255] + y) & 255] + z) & 255] / 127.5 - 1;
  const doux = (u: number) => u * u * (3 - 2 * u);
  const bruit = (x: number, y: number, z = 0) => {
    const X = Math.floor(x), Y = Math.floor(y), Z = Math.floor(z), u = doux(x - X), v = doux(y - Y), w = doux(z - Z);
    const m = (a: number, b: number, f: number) => a + (b - a) * f;
    return m(m(m(h3(X, Y, Z), h3(X + 1, Y, Z), u), m(h3(X, Y + 1, Z), h3(X + 1, Y + 1, Z), u), v),
      m(m(h3(X, Y, Z + 1), h3(X + 1, Y, Z + 1), u), m(h3(X, Y + 1, Z + 1), h3(X + 1, Y + 1, Z + 1), u), v), w);
  };

  let W = 1, H = 1, k = 1, t = 0, t0 = NaN, croit = 1;
  // L'œil et sa présence : effacé, sa protection s'estompe en 0,8 s
  let oeil: Rect = { x: 0, y: 0, w: 0, h: 0 }, present = false, vu = 0;
  // Bas de la barre de titre du logiciel ; sans elle, le haut reste net pour le menu
  let barre = -1;
  // Palette en cours et fondu depuis la précédente ; bokeh vifs hors thème clair
  const vifs = () => !['givre', 'clair'].includes(document.documentElement.dataset.theme ?? '');
  let palette = lirePalette(), vif = vifs(), cible = teinteDe(palette, vif), depuis = cible, fondu = 1, debutFondu = 0;
  const ton = (u: number) => {
    const A = couleur(cible, u, t);
    return fondu < 1 ? melange(couleur(depuis, u, t), A, fondu) : A;
  };
  const teinte = (u: number, a: number) => css(ton(u), a);
  const fondBase = () => (fondu < 1 ? melange(depuis.base, cible.base, fondu) : cible.base);
  const base = () => css(fondBase());

  // Nappes de dégradé floues qui se déforment et se fondent
  const nappes = () => {
    const M = Math.min(W, H);
    ctx.clearRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'screen';
    for (let i = 0; i < 8; i++) {
      const u = i / 8, s = i * 4.7;
      const x = W * (0.5 + 0.75 * bruit(s, t * 0.05)), y = H * (0.5 + 0.75 * bruit(s + 20, t * 0.05));
      const rx = M * 0.46 * croit * (1 + 0.3 * bruit(s + 3, t * 0.09)), ry = M * 0.3 * croit * (1 + 0.3 * bruit(s + 6, t * 0.09));
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, teinte(u, 0.65));
      g.addColorStop(0.45, teinte(u + 0.05, 0.325));
      g.addColorStop(1, teinte(u + 0.1, 0));
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(s + t * 0.07);
      ctx.scale(rx, ry);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, 1, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.globalCompositeOperation = 'source-over';
  };

  // Lumières des nappes, placées comme les nappes elles-mêmes
  const NP: number[][] = [];
  const lumieres = (M: number) => {
    NP.length = 0;
    for (let i = 0; i < 8; i++) {
      const s = i * 4.7, a = s + t * 0.07;
      NP.push([W * (0.5 + 0.75 * bruit(s, t * 0.05)), H * (0.5 + 0.75 * bruit(s + 20, t * 0.05)), Math.cos(a), Math.sin(a),
        1 / (M * 0.46 * croit * (1 + 0.3 * bruit(s + 3, t * 0.09))), 1 / (M * 0.3 * croit * (1 + 0.3 * bruit(s + 6, t * 0.09)))]);
    }
  };
  const lum = (x: number, y: number) => {
    let r = 1;
    for (const [cx, cy, co, si, iu, iw] of NP) {
      // Hors de l'ellipse d'une nappe, elle n'éclaire rien : pas de racine
      const dx = x - cx, dy = y - cy, u = (dx * co + dy * si) * iu, w = (dy * co - dx * si) * iw, d2 = u * u + w * w;
      if (d2 >= 1) continue;
      const d = Math.sqrt(d2);
      r *= 1 - (d < 0.45 ? 1 - d / 0.9 : (0.5 * (1 - d)) / 0.55);
    }
    return 1 - r;
  };

  // Une onde naît de chaque onde de l'œil, quand Ovrane parle, à 0,75 s d'écart
  const vues = new WeakSet<Element>();
  let naissances: number[] = [];
  const ecouter = () => {
    for (const el of document.querySelectorAll('.hexagon-wave')) {
      if (vues.has(el)) continue;
      vues.add(el);
      if (!naissances.length || t - naissances[naissances.length - 1] >= T_ONDE / NB_ONDES) naissances.push(t);
    }
    naissances = naissances.filter((n) => t - n < T_ONDE);
  };
  // Ondes de l'œil : taille et éclat de chacune, calculés une fois par instant
  let smax = 30, ct = -1, oc: [number, number][] = [];
  const ondes = () => {
    if (t !== ct) {
      ct = t;
      oc = naissances.map((n) => {
        const f = (t - n) / T_ONDE, s = S0 * Math.pow(smax / S0, f);
        return [s, lis(1.14, 1.6, s) * (1 - lis(0.05, EXTINCTION, f))];
      });
    }
    return oc;
  };
  // Rien derrière l'œil, selon `de` ; une bande autour de chaque onde vive
  const protege = (d: number, de: number) => {
    if (de < 1.2) return 0;
    let p = lis(1.2, 1.5, de);
    for (const [s, b] of ondes()) {
      if (b <= 0.02) continue;
      const w = (0.16 + 0.035 * s) * b * LARGEUR;
      p *= lis(w, w * 1.4, Math.abs(d - s));
    }
    return p;
  };
  // Les ondes partent de l'œil, grossissent et s'éteignent en route
  const ondesAuBord = (o: Rect) => {
    const dc = (x: number, y: number) => {
      const u = Math.abs(x - o.x) / (o.w / 2);
      return Math.max(u, Math.abs(y - o.y) / (o.h / 2) + 0.476 * u);
    };
    smax = Math.max(dc(0, 0), dc(W, 0), dc(0, H), dc(W, H)) * 1.25 + 2;
    return ondes();
  };
  const dessinerOndes = (o: Rect) => {
    for (const [s, b] of ondesAuBord(o)) {
      if (b < 0.01) continue;
      ctx.strokeStyle = `rgb(255 255 255 / ${0.85 * b})`;
      ctx.lineWidth = 1.2 + 0.12 * s;
      ctx.beginPath();
      V6.forEach(([x, y], i) => (i ? ctx.lineTo(o.x + x * o.w * s, o.y + y * o.h * s) : ctx.moveTo(o.x + x * o.w * s, o.y + y * o.h * s)));
      ctx.closePath();
      ctx.stroke();
    }
  };

  // Zones protégées : bande, boîte ou logo, chacune ouverte en largeur en 0,8 s
  type Zone = Rect & { boite: boolean; logo: boolean };
  const zones = new Map<Element, { r: Zone; k: number; e: number }>();
  let lues = new Map<Element, Zone>(), zt = -1;
  const avance = (calme: boolean) => {
    if (t === zt && !calme) return;
    const dt = zt < 0 ? 0 : Math.min(0.1, Math.max(0, t - zt));
    zt = t;
    for (const [el, r] of lues) if (!zones.has(el)) zones.set(el, { r, k: 0, e: 0 });
    for (const [el, z] of zones) {
      const r = lues.get(el);
      if (r) z.r = r;
      z.k = calme ? (r ? 1 : 0) : Math.min(1, Math.max(0, z.k + (r ? dt : -dt) / 0.8));
      z.e = 1 - Math.pow(1 - z.k, 3);
      if (!r && !z.k) zones.delete(el);
    }
    vu = calme ? +present : Math.min(1, Math.max(0, vu + (present ? dt : -dt) / 0.8));
  };
  // Écart au bord d'une zone ouverte d'une part e, négatif dedans
  const ecart = ({ r, e }: { r: Zone; e: number }, x: number, y: number) => {
    const ax = Math.abs(x - r.x - r.w / 2), dx = ax - (r.w / 2) * e;
    if (r.logo) {
      // Colonne ou pieds, le plus proche, avec les 16 px d'air des boîtes
      const a = (r.w / 2) * e, b = r.h / 2, dy = y - r.y - b, k = (PENTE * b) / a;
      return Math.min(Math.max(ax - COLONNE * a, Math.abs(dy) - b), Math.max(dx, dy - b, (k * ax - PIED * b - dy) / Math.hypot(1, k))) - 16;
    }
    return r.boite ? Math.max(dx, Math.abs(y - r.y - r.h / 2) - r.h / 2) : dx;
  };
  const zone = (x: number, y: number) => {
    let p = 1;
    for (const z of zones.values()) if (z.e > 0) p *= lis(-16, 40, ecart(z, x, y));
    return p;
  };

  // Détails en flaques : jeu de glyphes, masque par cases, calques de coulisses
  const LIGNES: string[] = [];
  for (let L = 0; L < 64; L++) {
    let s = ' '.repeat(((hache(L, 1) * 4) | 0) * 2);
    const n = 2 + ((hache(L, 2) * 5) | 0);
    for (let i = 0; i < n; i++) s += MOTS[(hache(L, i, 3) * MOTS.length) | 0] + ' ';
    LIGNES.push(s);
  }
  const JEU = [...new Set(LIGNES.join('') + '0123456789ABCDEF:xy')].join('');
  const ix = (car: string) => Math.max(0, JEU.indexOf(car));
  let Wd = 0, Hd = 0, kd = 0, cols = 0, rows = 0, der = -1, pw = 1, ph = 1, cle = '';
  // Masque par cases et ses bornes : une case hors d'un seuil est sautée
  let m = new Float32Array(0), lo = new Float32Array(0), hi = new Float32Array(0);
  let mk = document.createElement('canvas'), mx = mk.getContext('2d')!, img = mx.createImageData(1, 1);
  let off = document.createElement('canvas'), c = off.getContext('2d')!, at = document.createElement('canvas');
  // Intensité du masque en un point, interpolée entre les cases
  const e = (x: number, y: number) => {
    const fx = Math.min(cols - 1.001, Math.max(0, x / G - 0.5)), fy = Math.min(rows - 1.001, Math.max(0, y / G - 0.5));
    const i = fx | 0, j = fy | 0, a = fx - i, b = fy - j, q = j * cols + i;
    return (m[q] * (1 - a) + m[q + 1] * a) * (1 - b) + (m[q + cols] * (1 - a) + m[q + cols + 1] * a) * b;
  };
  // Case d'interpolation d'un point, la même que celle de e
  const cas = (x: number, y: number) =>
    (Math.min(rows - 1.001, Math.max(0, y / G - 0.5)) | 0) * cols + (Math.min(cols - 1.001, Math.max(0, x / G - 0.5)) | 0);
  // Panneaux ouverts du calque du milieu : vidage (1) ou journal (2), et ouverture
  const panneaux = (rappel: (bi: number, bj: number, so: number, ou: number, X0: number, Y0: number) => void) => {
    const x2 = t * 7 * 0.7, y2 = t * 2 * 0.7;
    const sorte = (bi: number, bj: number) => {
      const ep = Math.floor(t / 9 + hache(bj, bi) * 3);
      return hache(bi, bj, ep) > 0.3 || e(bi * PW + x2 + PW / 2, bj * PH + y2 + PH / 2) < 0.55 ? 0 : hache(bj, bi, ep + 1) < 0.5 ? 2 : 1;
    };
    for (let bj = Math.floor(-y2 / PH) - 1; bj * PH + y2 < H; bj++) {
      for (let bi = Math.floor(-x2 / PW); bi * PW + x2 < W; bi++) {
        // Un journal est deux fois plus haut : la case du dessous lui revient
        const so = sorte(bi, bj), X0 = bi * PW + x2, Y0 = bj * PH + y2;
        if (!so || sorte(bi, bj - 1) === 2) continue;
        // Ouverture puis fermeture horizontales en 0,6 s, et selon la lumière
        const u = t / 9 + hache(bj, bi) * 3, f = (u - Math.floor(u)) * 9;
        const ou = lis(0, 0.6, f) * lis(0, 0.6, 9 - f) * lis(0.55, 0.65, e(X0 + PW / 2, Y0 + PH / 2));
        if (ou > 0.01) rappel(bi, bj, so, ou, X0, Y0);
      }
    }
  };
  // Atlas des glyphes, rendu une fois par densité ; vrai s'il vient d'être refait
  const atlas = () => {
    if (cle === String(k)) return false;
    cle = String(k);
    pw = Math.ceil(CW * k);
    ph = Math.ceil(CH * k);
    at = document.createElement('canvas');
    at.width = pw * JEU.length;
    at.height = ph;
    const a = at.getContext('2d')!;
    a.font = `500 ${FS * k}px "Geist Mono", "JetBrains Mono", Consolas, ui-monospace, monospace`;
    a.textAlign = 'center';
    a.textBaseline = 'middle';
    a.fillStyle = ENCRE;
    for (let n = 0; n < JEU.length; n++) a.fillText(JEU[n], n * pw + pw / 2, ph / 2);
    return true;
  };
  // Glyphe n° i du jeu, tiré de l'atlas
  const g = (i: number, x: number, y: number) => {
    atlas();
    c.drawImage(at, i * pw, 0, pw, ph, x, y, pw / k, ph / k);
  };
  // Glyphe ouvert en largeur sur une part s, centré dans sa case
  const gs = (i: number, x: number, y: number, s: number) => {
    if (s >= 1) return g(i, x, y);
    if (s <= 0.02) return;
    c.setTransform(k * s, 0, 0, k, k * (x + (CW * (1 - s)) / 2), k * y);
    g(i, 0, 0);
    c.setTransform(k, 0, 0, k, 0, 0);
  };
  const motif = () => {
    // Tramage ordonné en lisière des flaques, fixé aux lumières, case par case
    const B = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5], X = '0123456789ABCDEF';
    c.beginPath();
    for (let j = 0; j < rows - 1; j++) {
      const ya = j ? (j + 0.5) * G : 0, yb = Math.min(H, (j + 1.5) * G);
      for (let i = 0; i < cols - 1; i++) {
        const q = j * cols + i;
        if (hi[q] < 0.04 || lo[q] > 0.7) continue;
        const xa = i ? (i + 0.5) * G : 0, xb = Math.min(W, (i + 1.5) * G);
        for (let y = Math.ceil(ya / 4) * 4; y < yb; y += 4) {
          const rang = ((y / 4) & 3) * 4;
          for (let x = Math.ceil(xa / 4) * 4; x < xb; x += 4) {
            const v = e(x, y);
            if (v < 0.04 || v > 0.7) continue;
            if (14 * (v < 0.35 ? v / 0.35 : (0.7 - v) / 0.35) > B[rang + ((x / 4) & 3)] + 0.5) c.rect(x, y, 3.2, 3.2);
          }
        }
      }
    }
    c.fill();
    // Grille de points au cœur des lumières : le point s'élargit en y entrant
    c.beginPath();
    for (let y = 7; y < H; y += 14) {
      for (let x = 7; x < W; x += 14) {
        if (hi[cas(x, y)] < 0.7) continue;
        const v = e(x, y);
        if (v < 0.7) continue;
        const s = lis(0.7, 0.8, v), b = bruit(x * 0.02, y * 0.02, t * 0.6);
        if (b > 0.3) {
          const r = 1 + 2.4 * (b - 0.3);
          c.moveTo(x + r * s, y);
          c.ellipse(x, y, r * s, r, 0, 0, 6.2832);
        } else c.rect(x - 0.75 * s, y - 0.75, 1.5 * s, 1.5);
      }
    }
    c.fill();
    // Décalage d'un calque selon sa profondeur : lente dérive
    const cal = (z: number) => [t * 7 * z, t * 2 * z];
    // Calque profond : quelques amas de binaire
    const [x1, y1] = cal(0.35);
    for (let r = Math.floor(-y1 / CH); r * CH + y1 < H; r++) {
      for (let cc = Math.floor(-x1 / CW); cc * CW + x1 < W; cc++) {
        const x = cc * CW + x1, y = r * CH + y1;
        if (hache(cc >> 3, r >> 2, 5) > 0.18 || hi[cas(x + CW / 2, y + CH / 2)] < 0.65) continue;
        const v = e(x + CW / 2, y + CH / 2);
        if (v < 0.65) continue;
        const b = hache(cc, r, Math.floor(t * 2.5 + hache(r, cc) * 9)) > 0.5;
        c.globalAlpha = b ? 0.8 : 0.3;
        gs(ix(b ? '1' : '0'), x, y, lis(0.65, 0.75, v));
      }
    }
    // Calque du milieu : panneaux de vidage mémoire ou de journal qui défile
    panneaux((bi, bj, so, ou, X0, Y0) => {
      c.save();
      c.beginPath();
      c.rect(X0 + ((PW - CW) * (1 - ou)) / 2, Y0, (PW - CW) * ou, (so === 2 ? 2 * PH : PH) - CH);
      c.clip();
      if (so === 2) {
        const d = t * 9 + bi * 40, L0 = Math.floor(d / CH), y0 = Y0 - (d % CH);
        c.globalAlpha = 0.9;
        for (let n = 0; n < 15; n++) {
          const s = LIGNES[((((L0 + n + bj * 11) % 64) + 64) % 64)], y = y0 + n * CH;
          for (let i = 0; i < Math.min(17, s.length); i++) {
            const v = e(X0 + i * CW + CW / 2, y + CH / 2);
            if (s[i] !== ' ' && v > 0.5) gs(ix(s[i]), X0 + i * CW, y, lis(0.5, 0.6, v));
          }
        }
      } else {
        for (let lr = 0; lr < 6; lr++) {
          for (let lc = 0; lc < 17; lc++) {
            const x = X0 + lc * CW, y = Y0 + lr * CH, r = bj * 7 + lr, v = e(x + CW / 2, y + CH / 2);
            if (v < 0.5) continue;
            let car = '';
            if (lc < 4) car = X[((hache(bi, bj) * 49152 + Math.abs(r) * 16) >> (12 - lc * 4)) & 15];
            else if (lc === 4) car = ':';
            else {
              const q = lc - 6;
              if (q >= 0 && q % 3 !== 2) {
                const o = (hache(bi * 8 + ((q / 3) | 0), r, Math.floor(t * 1.5 + hache(r, bi) * 5)) * 256) | 0;
                car = X[q % 3 ? o & 15 : o >> 4];
              }
            }
            if (car) {
              c.globalAlpha = lc < 5 ? 0.5 : 1;
              gs(ix(car), x, y, lis(0.5, 0.6, v));
            }
          }
        }
      }
      c.restore();
    });
    c.globalAlpha = 1;
    // Calque proche : de rares repères en croix avec leurs coordonnées écran
    const [x3, y3] = cal(1.1);
    c.beginPath();
    for (let j = Math.floor(-y3 / PC); j * PC + y3 < H; j++) {
      for (let i = Math.floor(-x3 / PC); i * PC + x3 < W; i++) {
        const x = i * PC + x3, y = j * PC + y3, v = e(x, y);
        if (hache(i, j, 9) > 0.55 || v < 0.4) continue;
        const s = lis(0.4, 0.5, v);
        c.moveTo(x - 6 * s, y);
        c.lineTo(x + 6 * s, y);
        c.moveTo(x, y - 6);
        c.lineTo(x, y + 6);
        if (hache(j, i, 9) > 0.5) continue;
        const a = 'x' + String(Math.abs(Math.round(x))).padStart(4, '0'), b = 'y' + String(Math.abs(Math.round(y))).padStart(4, '0');
        for (let n = 0; n < 5; n++) {
          gs(ix(a[n]), x + (5 + n * CW) * s, y - 26, s);
          gs(ix(b[n]), x + (5 + n * CW) * s, y - 15, s);
        }
      }
    }
    c.stroke();
  };

  // Le dessin par le GPU : les coulisses à leur cadence, puis le fond complet
  const monter = (g: WebGL2RenderingContext) => {
    const programme = (source: string) => {
      const p = g.createProgram()!;
      for (const [type, texte] of [[g.VERTEX_SHADER, SOMMET], [g.FRAGMENT_SHADER, source]] as const) {
        const s = g.createShader(type)!;
        g.shaderSource(s, texte);
        g.compileShader(s);
        g.attachShader(p, s);
      }
      g.linkProgram(p);
      return p;
    };
    const pc = programme(COULISSES), pf = programme(FOND), parallele = g.getExtension('KHR_parallel_shader_compile');
    const lieux = (p: WebGLProgram) => {
      const l: Record<string, WebGLUniformLocation | null> = {};
      for (let i = 0, n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i < n; i++) {
        const nom = g.getActiveUniform(p, i)!.name.replace('[0]', '');
        l[nom] = g.getUniformLocation(p, nom);
      }
      return l;
    };
    // Une unité par texture, liée une fois pour toutes
    const textures = [false, true, true, false, false, true, false].map((lisse, unite) => {
      const x = g.createTexture()!, filtre = lisse ? g.LINEAR : g.NEAREST;
      g.activeTexture(g.TEXTURE0 + unite);
      g.bindTexture(g.TEXTURE_2D, x);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, filtre);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, filtre);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      return x;
    });
    g.pixelStorei(g.UNPACK_ALIGNMENT, 1);
    g.activeTexture(g.TEXTURE2);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, 1, 1, 0, g.RGBA, g.UNSIGNED_BYTE, new Uint8Array(4));
    g.activeTexture(g.TEXTURE3);
    g.texImage2D(g.TEXTURE_2D, 0, g.R8UI, 17, 64, 0, g.RED_INTEGER, g.UNSIGNED_BYTE,
      Uint8Array.from({ length: 17 * 64 }, (_, n) => (LIGNES[(n / 17) | 0][n % 17] ?? ' ') !== ' ' ? ix(LIGNES[(n / 17) | 0][n % 17]) : 255));
    g.activeTexture(g.TEXTURE4);
    g.texImage2D(g.TEXTURE_2D, 0, g.R8UI, 256, 1, 0, g.RED_INTEGER, g.UNSIGNED_BYTE, Uint8Array.from(P.slice(0, 256)));
    const fb = g.createFramebuffer(), vao = g.createVertexArray();
    const UN = new Float32Array(64), US = new Float32Array(96), UZ = new Float32Array(64), UO = new Float32Array(16);
    let lc: Record<string, WebGLUniformLocation | null> = {}, lf = lc, pret = false, Dw = 0, Dh = 0, tc = 0, tr = 0;
    let vois = new Float32Array(0), md = new Float32Array(0), tab = new Float32Array(0);
    const part = (v: number, p = 1) => {
      const n = Math.floor(v / p);
      return [n, v - n * p];
    };
    return {
      // Programmes compilés en parallèle ; refusés, la toile passe en 2D
      pret: () => {
        if (pret) return true;
        if (parallele && !(g.getProgramParameter(pc, parallele.COMPLETION_STATUS_KHR) && g.getProgramParameter(pf, parallele.COMPLETION_STATUS_KHR))) return false;
        if (!g.getProgramParameter(pc, g.LINK_STATUS) || !g.getProgramParameter(pf, g.LINK_STATUS)) {
          repli();
          return true;
        }
        lc = lieux(pc);
        lf = lieux(pf);
        g.useProgram(pc);
        ['tM', 'tQ', 'tA', 'tL', 'tP'].forEach((n, i) => g.uniform1i(lc[n], i));
        g.uniform1i(lc.tPa, 6);
        g.uniform1iv(lc.uHex, [...'0123456789ABCDEF'].map(ix));
        g.uniform1i(lc.uDeux, ix(':'));
        g.uniform1iv(lc.uXY, [ix('x'), ix('y')]);
        g.useProgram(pf);
        g.uniform1i(lf.tD, 5);
        return (pret = true);
      },
      coulisses: () => {
        if (vois.length !== cols * rows) {
          vois = new Float32Array(cols * rows);
          md = new Float32Array(cols * rows * 2);
        }
        // Le plus fort voisin à cinq cases : au-delà, rien ne dessine ici
        let haut = 0;
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < cols; i++) {
            let v = 0;
            for (let d = Math.max(0, i - 5), fin = Math.min(cols - 1, i + 5); d <= fin; d++) if (m[j * cols + d] > v) v = m[j * cols + d];
            vois[j * cols + i] = v;
          }
        }
        for (let j = 0; j < rows; j++) {
          for (let i = 0; i < cols; i++) {
            let v = 0;
            for (let d = Math.max(0, j - 5), fin = Math.min(rows - 1, j + 5); d <= fin; d++) if (vois[d * cols + i] > v) v = vois[d * cols + i];
            md[(j * cols + i) * 2] = m[j * cols + i];
            md[(j * cols + i) * 2 + 1] = v;
            if (v > haut) haut = v;
          }
        }
        g.activeTexture(g.TEXTURE0);
        if (cols !== tc || rows !== tr) g.texImage2D(g.TEXTURE_2D, 0, g.RG32F, cols, rows, 0, g.RG, g.FLOAT, md);
        else g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, cols, rows, g.RG, g.FLOAT, md);
        g.activeTexture(g.TEXTURE1);
        if (cols !== tc || rows !== tr) g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, cols, rows, 0, g.RGBA, g.UNSIGNED_BYTE, img.data);
        else g.texSubImage2D(g.TEXTURE_2D, 0, 0, 0, cols, rows, g.RGBA, g.UNSIGNED_BYTE, img.data);
        tc = cols;
        tr = rows;
        // Atlas rendu quand les premiers glyphes peuvent paraître, comme en 2D
        if (haut >= 0.4 && atlas()) {
          g.activeTexture(g.TEXTURE2);
          g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, g.RGBA, g.UNSIGNED_BYTE, at);
        }
        // Le calque a la taille du canvas des coulisses d'origine
        const w = Math.ceil(W * k), h = Math.ceil(H * k);
        g.bindFramebuffer(g.FRAMEBUFFER, fb);
        if (w !== Dw || h !== Dh) {
          Dw = w;
          Dh = h;
          g.activeTexture(g.TEXTURE5);
          g.texImage2D(g.TEXTURE_2D, 0, g.RGBA8, w, h, 0, g.RGBA, g.UNSIGNED_BYTE, null);
          g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, textures[5], 0);
        }
        g.viewport(0, 0, w, h);
        g.useProgram(pc);
        g.uniform2f(lc.uWH, W, H);
        g.uniform1f(lc.uK, k);
        g.uniform1f(lc.uDh, h);
        g.uniform2i(lc.uCR, cols, rows);
        g.uniform2f(lc.uAt, pw, ph);
        g.uniform2f(lc.uAtT, at.width, at.height);
        // Dérives et époques coupées en partie entière et reste : précises sans fin
        const [n1, f1] = part(t * 7 * 0.35, CW), [m1, g1] = part(t * 2 * 0.35, CH);
        const [n2, f2] = part(t * 7 * 0.7, PW), [m2, g2] = part(t * 2 * 0.7, PH);
        const [n3, f3] = part(t * 7 * 1.1, PC), [m3, g3] = part(t * 2 * 1.1, PC);
        const [a, fa] = part(t * 2.5), [b, fb2] = part(t / 9), [d, fd] = part(t * 1.5), [z, fz] = part(t * 0.6), [dq, dr] = part(t * 9, CH);
        g.uniform4i(lc.uN, n1, m1, n2, m2);
        g.uniform4f(lc.uF, f1, g1, f2, g2);
        g.uniform2i(lc.uN3, n3, m3);
        g.uniform2f(lc.uF3, f3, g3);
        g.uniform4i(lc.uTi, a, b, d, z);
        g.uniform4f(lc.uTf, fa, fb2, fd, fz);
        g.uniform1i(lc.uDq, dq);
        g.uniform1f(lc.uDr, dr);
        // Panneaux ouverts, une case chacun : les mêmes que ceux du canvas 2D
        const i0 = Math.floor(-(t * 7 * 0.7) / PW), j0 = Math.floor(-(t * 2 * 0.7) / PH) - 1;
        const nI = Math.ceil((W - t * 7 * 0.7) / PW) - i0 + 1, nJ = Math.ceil((H - t * 2 * 0.7) / PH) - j0 + 1;
        if (tab.length !== nI * nJ * 2) tab = new Float32Array(nI * nJ * 2);
        else tab.fill(0);
        panneaux((bi, bj, so, ou) => tab.set([so, ou], ((bj - j0) * nI + bi - i0) * 2));
        g.activeTexture(g.TEXTURE6);
        g.texImage2D(g.TEXTURE_2D, 0, g.RG32F, nI, nJ, 0, g.RG, g.FLOAT, tab);
        g.uniform2i(lc.uP0, i0, j0);
        g.uniform2i(lc.uPN, nI, nJ);
        g.bindVertexArray(vao);
        g.drawArrays(g.TRIANGLES, 0, 3);
      },
      fond: (voit: boolean) => {
        NP.forEach(([cx, cy, co, si, iu, iw], i) => UN.set([cx, cy, co, si, iu, iw], i * 8));
        for (let i = 0; i < 8; i++) [0.65, 0.325, 0].forEach((a, j) => US.set([...ton(i / 8 + [0, 0.05, 0.1][j]).map((v) => Math.round(v) / 255), a], (i * 3 + j) * 4));
        let nz = 0, no = 0;
        if (voit) {
          for (const { r, e } of zones.values()) {
            if (e <= 0 || r.logo || nz === 16) continue;
            const w = r.w * e;
            UZ.set([r.x + (r.w - w) / 2, r.boite ? r.y : 0, w, r.boite ? r.h : H], nz++ * 4);
          }
          if (oeil.w) for (const [s, b] of ondesAuBord(oeil)) if (b >= 0.01 && no < 4) UO.set([s, b], no++ * 4);
        }
        g.bindFramebuffer(g.FRAMEBUFFER, null);
        g.viewport(0, 0, ecran.width, ecran.height);
        g.useProgram(pf);
        g.uniform1f(lf.uK, k);
        g.uniform1f(lf.uCh, ecran.height);
        g.uniform2f(lf.uDest, W * k, H * k);
        g.uniform4fv(lf.uN, UN);
        g.uniform4fv(lf.uS, US);
        g.uniform3fv(lf.uBase, fondBase().map((v) => Math.round(v) / 255));
        g.uniform1i(lf.uDet, voit ? 1 : 0);
        g.uniform1i(lf.uNZ, nz);
        g.uniform4fv(lf.uZ, UZ);
        g.uniform1i(lf.uNO, no);
        g.uniform4fv(lf.uO, UO);
        g.uniform4f(lf.uOeil, oeil.x, oeil.y, oeil.w, oeil.h);
        g.bindVertexArray(vao);
        g.drawArrays(g.TRIANGLES, 0, 3);
      },
    };
  };
  let gpu = gl ? monter(gl) : null, miroir: MutationObserver | null = null;
  // Contexte perdu ou programme refusé : une toile 2D prend la place de celle-ci
  const repli = () => {
    if (ecran !== toile) return;
    gpu = null;
    gl = null;
    const neuve = toile.cloneNode(false) as HTMLCanvasElement;
    toile.after(neuve);
    toile.style.visibility = 'hidden';
    miroir = new MutationObserver(() => {
      neuve.toggleAttribute('data-eteint', toile.hasAttribute('data-eteint'));
      neuve.style.transition = toile.style.transition;
    });
    miroir.observe(toile, { attributes: true, attributeFilter: ['data-eteint', 'style'] });
    ecran = neuve;
    ctx = neuve.getContext('2d')!;
    Wd = 0;
    taille();
  };
  toile.addEventListener('webglcontextlost', repli);

  // Cases et calques à la taille de l'écran
  const cases = () => {
    if (W === Wd && H === Hd && k === kd) return;
    Wd = W;
    Hd = H;
    kd = k;
    cols = Math.ceil(W / G) + 1;
    rows = Math.ceil(H / G) + 1;
    m = new Float32Array(cols * rows);
    lo = new Float32Array(cols * rows);
    hi = new Float32Array(cols * rows);
    der = -1;
    img = new ImageData(cols, rows);
    if (gpu) return;
    mk = document.createElement('canvas');
    mk.width = cols;
    mk.height = rows;
    mx = mk.getContext('2d')!;
    off = document.createElement('canvas');
    off.width = Math.ceil(W * k);
    off.height = Math.ceil(H * k);
    c = off.getContext('2d')!;
  };
  // Masque par cases : lumière des nappes, protection de l'œil, zones et barre
  const masquer = () => {
    der = t;
    const o = oeil, ve = vu * vu * (3 - 2 * vu);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        // Distance hexagonale à l'œil ; le haut de l'écran reste net
        const x = (i + 0.5) * G, y = (j + 0.5) * G, q = j * cols + i;
        const u = o.w ? Math.abs(x - o.x) / (o.w / 2) : Infinity, ay = Math.abs(y - o.y) / (o.h / 2);
        const d = Math.max(u, ay + 0.476 * u), de = Math.max(u, ay * POINTE + 0.476 * u);
        const p = (o.w && ve ? 1 - ve * (1 - protege(d, de)) : 1) * zone(x, y), v = p > 0 ? lis(0.25, 0.55, lum(x, y)) * p * (barre < 0 ? lis(40, 100, y) : lis(barre - 6, barre + 6, y)) : 0;
        m[q] = v;
        img.data[q * 4 + 3] = v * 255;
      }
    }
    // Bornes de chaque case : l'interpolation reste entre ses quatre coins
    for (let j = 0; j < rows - 1; j++) {
      for (let i = 0; i < cols - 1; i++) {
        const q = j * cols + i, a = m[q], b = m[q + 1], n = m[q + cols], s = m[q + cols + 1];
        lo[q] = Math.min(a, b, n, s);
        hi[q] = Math.max(a, b, n, s);
      }
    }
  };

  const dessiner = (calme: boolean) => {
    if (gpu) {
      lumieres(Math.min(W, H));
      const voit = details();
      if (voit) {
        cases();
        avance(calme);
        if (der < 0 || t < der || t - der >= 0.9 / IPS || calme) {
          masquer();
          gpu.coulisses();
        }
      }
      return gpu.fond(voit);
    }
    ctx.setTransform(k, 0, 0, k, 0, 0);
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    nappes();
    // Bokeh seuls : le fond opaque dessous, ni détails ni ondes
    if (!details()) {
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = base();
      ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      return;
    }
    cases();
    avance(calme);
    if (der < 0 || t < der || t - der >= 0.9 / IPS || calme) {
      lumieres(Math.min(W, H));
      masquer();
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.globalCompositeOperation = 'source-over';
      c.globalAlpha = 1;
      c.clearRect(0, 0, off.width, off.height);
      c.setTransform(k, 0, 0, k, 0, 0);
      c.fillStyle = c.strokeStyle = ENCRE;
      c.lineWidth = 1;
      motif();
      mx.putImageData(img, 0, 0);
      c.setTransform(k, 0, 0, k, 0, 0);
      c.globalCompositeOperation = 'destination-in';
      c.imageSmoothingEnabled = true;
      c.drawImage(mk, 0, 0, cols * G, rows * G);
      c.globalCompositeOperation = 'source-over';
    }
    // Fond opaque dessous : le mélange colore les détails au lieu de les griser
    ctx.save();
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = base();
    ctx.fillRect(0, 0, W, H);
    ctx.globalCompositeOperation = 'color-dodge';
    ctx.globalAlpha = ALPHA;
    // Détails coupés net au bord des zones ; autour du logo, le masque suffit
    for (const { r, e } of zones.values()) {
      if (e <= 0 || r.logo) continue;
      const w = r.w * e;
      ctx.beginPath();
      ctx.rect(0, 0, W, H);
      ctx.rect(r.x + (r.w - w) / 2, r.boite ? r.y : 0, w, r.boite ? r.h : H);
      ctx.clip('evenodd');
    }
    ctx.drawImage(off, 0, 0, W, H);
    ctx.restore();
    if (oeil.w) dessinerOndes(oeil);
  };

  const calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let anim = 0, sale = true, signe = '', sautee = false;
  const taille = () => {
    k = Math.min(1.5, window.devicePixelRatio || 1);
    W = toile.clientWidth || 1;
    H = toile.clientHeight || 1;
    ecran.width = Math.round(W * k);
    ecran.height = Math.round(H * k);
    sale = true;
  };
  const suivi = new ResizeObserver(taille);
  suivi.observe(toile);
  taille();

  const tour = (ms: number) => {
    anim = requestAnimationFrame(tour);
    if (document.hidden) return;
    // Éteint, seul le dégradé est à l'écran
    if (!actif()) return peinte();
    // Sous les fenêtres d'une page, leur flou suit chaque image : une sur deux
    if (lent() && (sautee = !sautee)) return;
    const p = lirePalette(), v = vifs();
    if (p !== palette || v !== vif) {
      palette = p;
      vif = v;
      depuis = cible;
      cible = teinteDe(p, v);
      debutFondu = ms / 1000;
      fondu = calme || cache() ? 1 : 0;
      sale = true;
    }
    if (fondu < 1) fondu = Math.min(1, (ms / 1000 - debutFondu) / FONDU);
    // Bokeh seuls : aucune lecture, elle forcerait la page à chaque image
    const voit = details();
    if (voit) {
      // L'œil et les zones protégées : lus à l'écran, à l'échelle de la toile
      const b = toile.getBoundingClientRect(), z = b.width / W || 1;
      // L'emblème du site, ou l'œil du hub du logiciel, tant qu'il est là
      const r = document.querySelector('.z-\\[45\\] svg[fill="none"]:not([data-cache]) > polygon, .hub-oeil:not([data-cache]) [data-o="exterieur"]')?.getBoundingClientRect();
      present = !!r?.width;
      // Effacé, l'œil garde sa dernière place le temps que sa protection s'estompe
      if (r?.width) {
        if (!oeil.w) vu = 1;
        oeil = { x: (r.left - b.left + r.width / 2) / z, y: (r.top - b.top + r.height / 2) / z, w: r.width / z, h: r.height / z };
      }
      lues = new Map();
      for (const el of document.querySelectorAll<HTMLElement>('[data-tchat], [data-protege]')) {
        // Une boîte garde 16 px d'air autour de ce qu'elle protège
        const rt = el.closest('[inert]') ? null : el.getBoundingClientRect(), forme = el.dataset.protege, marge = forme === 'boite' ? 16 : 0;
        if (rt?.width) lues.set(el, { x: (rt.left - b.left) / z - marge, y: (rt.top - b.top) / z - marge, w: rt.width / z + 2 * marge, h: rt.height / z + 2 * marge, boite: marge > 0, logo: forme === 'logo' });
      }
      const rb = document.querySelector('.bande-logiciel')?.getBoundingClientRect();
      barre = rb?.height ? (rb.bottom - b.top) / z : -1;
    }
    // Mouvement réduit : image fixe, redessinée quand la scène change
    if (calme) {
      const s = [+details(), +present, barre, oeil.x, oeil.y, oeil.w, ...[...lues.values()].flatMap((q) => [q.x, q.y, q.w, q.h])].join();
      if (!sale && s === signe) return peinte();
      signe = s;
    }
    sale = false;
    t = calme ? 8 : ms / 1000;
    // Arrivée : au réveil du site, les bokeh naissent petits et grossissent
    if (Number.isNaN(t0) && eveil()) t0 = cache() ? t - ARRIVEE : t;
    croit = calme ? 1 : Number.isNaN(t0) ? 0.02 : Math.max(0.02, 1 - Math.pow(1 - Math.min(1, (t - t0) / ARRIVEE), 3));
    // Mouvement réduit : pas d'ondes, comme pour celles de l'œil
    if (!calme && voit) ecouter();
    // Programmes du GPU encore en compilation : rien de neuf à l'écran
    if (gpu && !gpu.pret()) {
      sale = true;
      return;
    }
    dessiner(calme);
    peinte();
  };
  anim = requestAnimationFrame(tour);

  return () => {
    cancelAnimationFrame(anim);
    suivi.disconnect();
    miroir?.disconnect();
    toile.removeEventListener('webglcontextlost', repli);
    if (ecran !== toile) ecran.remove();
  };
}
