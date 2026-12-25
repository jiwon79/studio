// 물체의 거리 함수. FLAT을 정의하면 레몬 껍질의 요철을 뺀 매끈한 형태가 된다.
// 물체 묶음은 비트로 나타낸다: 0–4 레몬, 5 화병, 6 그릇, 7 컵.
precision highp float;
precision highp int;
precision highp sampler3D;
const float PI = 3.14159265;
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
float noise(vec3 p) {
  vec3 i = floor(p),
    f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(
      mix(hash13(i), hash13(i + vec3(1, 0, 0)), f.x),
      mix(hash13(i + vec3(0, 1, 0)), hash13(i + vec3(1, 1, 0)), f.x),
      f.y
    ),
    mix(
      mix(hash13(i + vec3(0, 0, 1)), hash13(i + vec3(1, 0, 1)), f.x),
      mix(hash13(i + vec3(0, 1, 1)), hash13(i + vec3(1, 1, 1)), f.x),
      f.y
    ),
    f.z
  );
}
float fbm(vec3 p) {
  return noise(p) * 0.5 + noise(p * 2.03 + 7.0) * 0.27 + noise(p * 4.1 + 3.0) * 0.15 + noise(p * 8.3) * 0.08;
}

float smoothMin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
float ellipsoid(vec3 p, vec3 r) {
  float a = length(p / r),
    b = length(p / (r * r));
  return a * (a - 1.0) / max(b, 1e-4);
}
const vec3 BOWL_CENTER = vec3(0.42, 0.0, 0.04);
#ifndef FLAT
float peelPit = 0.0;
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.103, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float peelPores(vec3 p) {
  vec3 c = floor(p - 0.5);
  float v = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 k = c + vec3(i & 1, (i >> 1) & 1, i >> 2),
      h = hash33(k),
      d = p - k - 0.5 - (h - 0.5) * 0.7;
    float e = 0.06 + 0.3 * h.z * h.z,
      q = max(1.0 - dot(d, d) / e, 0.0);
    v += q * q * (0.35 + 0.65 * h.x) * sqrt(e * 2.8);
  }
  return v / (1.0 + 0.45 * v);
}
#endif
const vec3 LEMON_CENTER[5] = vec3[5](
  vec3(-0.02, 0.081, 0.37),
  vec3(0.53, 0.14, 0.04),
  vec3(0.365, 0.14, 0.135),
  vec3(0.365, 0.14, -0.055),
  vec3(0.43, 0.293, 0.052)
);
const float LEMON_YAW[5] = float[5](0.5, 1.5, 0.5, 2.7, 0.25);
const vec4 LEMON_ROTATION[5] = vec4[5](
  vec4(0.8775826, 0.4794255, 0.9992001, 0.0399893),
  vec4(0.0707372, 0.997495, 0.9950042, 0.0998334),
  vec4(0.8775826, 0.4794255, 0.9928086, -0.1197122),
  vec4(-0.9040721, 0.4273799, 0.9950042, 0.0998334),
  vec4(0.9689124, 0.247404, 0.9758974, 0.2182296)
);
vec3 toLemonSpace(vec3 p, int i) {
  p -= LEMON_CENTER[i];
  vec4 cs = LEMON_ROTATION[i];
  p.xz = vec2(cs.x * p.x + cs.y * p.z, -cs.y * p.x + cs.x * p.z);
  p.xy = vec2(cs.z * p.x + cs.w * p.y, -cs.w * p.x + cs.z * p.y);
  return p;
}
float lemon(vec3 p, int i) {
  p = toLemonSpace(p, i);
  float a = LEMON_YAW[i];
  float d = ellipsoid(p, vec3(0.103, 0.083, 0.081));
  d = smoothMin(d, length(p - vec3(0.104, 0, 0)) - 0.014, 0.05);
  d = smoothMin(d, length(p + vec3(0.1, 0, 0)) - 0.012, 0.03);
  #ifndef FLAT
  if (d < 0.0045) {
    float o = peelPores(
      p * 250.0 +
        a * 7.0 +
        0.17 * sin(p.yzx * 210.0 + p.zxy * 130.0 + a * 5.0) +
        0.07 * sin(p.zxy * 830.0 + p.yzx * 610.0) +
        0.17
    );
    if (d < 0.003) peelPit = o;
    d += o * 0.0006 - (noise(p * 46.0 + a * 9.0) - 0.5) * 0.0034 - (noise(p * 118.0 + a * 3.0) - 0.5) * 0.0012;
    return d * 0.8;
  }
  return d - 0.0024;
  #endif
  return d;
}
float vase(vec3 p) {
  p -= vec3(-0.3, 0, -0.2);
  float r = length(p.xz) + 0.00045 * sin(p.y * 110.0 + p.x * 3.0);
  float d = ellipsoid(vec3(r, p.y - 0.215, 0), vec3(0.225, 0.24, 0.225));
  float nr = 0.052 + 0.028 * smoothstep(0.56, 0.68, p.y);
  vec2 q = vec2(r - nr, abs(p.y - 0.5) - 0.17);
  float n = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.008;
  d = smoothMin(d, n, 0.16);
  return max(d * 0.9, -max(r - nr + 0.006, 0.42 - p.y));
}
float bowl(vec3 p) {
  p -= BOWL_CENTER;
  p.xz *= 1.0 + 0.012 * sin(atan(p.z, p.x) * 3.0);
  vec2 q = vec2(length(p.xz), p.y - 0.33);
  const float R = 0.318,
    h = -0.1;
  float w = sqrt(R * R - h * h);
  float d = (h * q.x < w * q.y ? length(q - vec2(w, h)) : abs(length(q) - R)) - 0.0095;
  vec2 f = abs(vec2(q.x - 0.1, p.y - 0.012)) - vec2(0.008, 0.014);
  return smoothMin(d, length(max(f, 0.0)) + min(max(f.x, f.y), 0.0) - 0.003, 0.02) * 0.95;
}
#ifndef CUP_THICKNESS
#define CUP_THICKNESS 0.0022
#endif
float cup(vec3 p) {
  p -= vec3(-0.63, 0, 0.14);
  float r = length(p.xz) - 0.066 - 0.05 * p.y;
  vec2 q = vec2(abs(r) - CUP_THICKNESS, abs(p.y - 0.09) - 0.09);
  float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 0.002;
  return min(d, max(r, abs(p.y - 0.008) - 0.006));
}
float lemons(vec3 p) {
  float d = lemon(p, 0);
  float g = length(p - BOWL_CENTER - vec3(0, 0.2, 0)) - 0.27;
  if (g > 0.06) return min(d, g);
  return min(min(d, lemon(p, 1)), min(min(lemon(p, 2), lemon(p, 3)), lemon(p, 4)));
}
float sceneDistance(vec3 p) {
  return min(min(vase(p), bowl(p)), min(cup(p), lemons(p)));
}
float maskedDistance(vec3 p, int m) {
  float d = 1e9;
  for (int i = 0; i < 8; i++) {
    if (m == 0) break;
    if ((m & 1) == 1) d = min(d, i < 5 ? lemon(p, i) : i == 5 ? vase(p) : i == 6 ? bowl(p) : cup(p));
    m >>= 1;
  }
  return d;
}
const int OBJECT_MASK[5] = int[5](32, 64, 31, 128, 255);
int nearestObject(vec3 p, int m) {
  if (m < 32) return 2;
  if (m == 32) return 0;
  if (m == 64) return 1;
  if (m == 128) return 3;
  float d = 1e9;
  int k = 0;
  for (int i = 0; i < 8; i++)
    if (((m >> i) & 1) == 1) {
      float h = i < 5 ? lemon(p, i) : i == 5 ? vase(p) : i == 6 ? bowl(p) : cup(p);
      if (h < d) {
        d = h;
        k = i;
      }
    }
  return k < 5
    ? 2
    : k == 5
      ? 0
      : k == 6
        ? 1
        : 3;
}
int objectAt(vec3 p) {
  float a = vase(p),
    b = bowl(p),
    c = cup(p),
    d = lemons(p),
    m = min(min(a, b), min(c, d));
  return m == a
    ? 0
    : m == b
      ? 1
      : m == d
        ? 2
        : 3;
}
const vec3 BOX_MIN = vec3(-0.76, 0, -0.47),
  BOX_MAX = vec3(0.8, 0.72, 0.53);
vec2 clipToBox(vec3 o, vec3 d) {
  vec3 i = 1.0 / d,
    a = (BOX_MIN - o) * i,
    b = (BOX_MAX - o) * i,
    n = min(a, b),
    f = max(a, b);
  return vec2(max(max(n.x, n.y), max(n.z, 0.0)), min(min(f.x, f.y), f.z));
}
vec3 surfaceNormal(vec3 p, int k, float s) {
  vec2 e = vec2(1, -1) * s;
  return normalize(
    e.xyy * maskedDistance(p + e.xyy, k) +
      e.yyx * maskedDistance(p + e.yyx, k) +
      e.yxy * maskedDistance(p + e.yxy, k) +
      e.xxx * maskedDistance(p + e.xxx, k)
  );
}
