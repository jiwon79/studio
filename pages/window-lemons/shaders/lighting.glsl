// 빛 계산 공통부: 창, 해, 그림자, 간접광.
uniform sampler3D uSdfVolume;
uniform sampler2D uShadowMap, uGeometry, uMaterial;
uniform vec3 uSunDirection, uSunRight, uSunUp, uShadowCenter, uSunColor, uSkyColor, uRoomColor, uAmbientColor;
uniform float uSunRadius, uDepthOrigin;
uniform int uFrame;
uint randomState;
float random() {
  randomState = randomState * 747796405u + 2891336453u;
  uint w = ((randomState >> (randomState >> 28u) + 4u) ^ randomState) * 277803737u;
  return float((w >> 22u) ^ w) / 4294967296.0;
}
vec2 random2() {
  float a = random();
  return vec2(a, random());
}
void seedRandom(ivec2 p) {
  randomState = uint(p.x) * 1973u + uint(p.y) * 9277u + uint(uFrame) * 26699u;
  random();
  random();
}
int firstObject(int m) {
  return (m & 31) != 0
    ? 2
    : (m & 32) != 0
      ? 0
      : (m & 64) != 0
        ? 1
        : 3;
}
int nearbyObjects(vec3 p) {
  ivec3 S = textureSize(uSdfVolume, 0);
  return int(
    texelFetch(uSdfVolume, clamp(ivec3((p - BOX_MIN) / (BOX_MAX - BOX_MIN) * vec3(S)), ivec3(0), S - 1), 0).y + 0.5
  );
}
float volumeDistance(vec3 p) {
  return textureLod(uSdfVolume, (p - BOX_MIN) / (BOX_MAX - BOX_MIN), 0.0).x;
}
vec3 volumeNormal(vec3 p) {
  vec2 e = vec2(1, -1) * 0.006;
  return normalize(
    e.xyy * volumeDistance(p + e.xyy) +
      e.yyx * volumeDistance(p + e.yyx) +
      e.yxy * volumeDistance(p + e.yxy) +
      e.xxx * volumeDistance(p + e.xxx)
  );
}
float marchVolume(vec3 o, vec3 d, float tm) {
  vec2 b = clipToBox(o, d);
  b.y = min(b.y, tm);
  if (b.x >= b.y) return -1.0;
  float t = max(b.x, 0.006);
  for (int i = 0; i < 32; i++) {
    float h = volumeDistance(o + d * t);
    if (h < 0.0025) return t;
    t += max(h, 0.004);
    if (t > b.y) return -1.0;
  }
  return -1.0;
}
vec2 encodeNormal(vec3 n) {
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  return n.z >= 0.0
    ? n.xy
    : (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
}
vec3 decodeNormal(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  return normalize(n);
}
vec3 cameraRay(vec2 f) {
  vec2 s = ((f + uJitter) / uResolution * 2.0 - 1.0) * uTanHalfFov;
  return normalize(
    (uCameraForward + uCameraRight * s.x + uCameraUp * s.y) * uFocusDistance -
      uCameraRight * uLensOffset.x -
      uCameraUp * uLensOffset.y
  );
}
const vec3 WINDOW_MIN = vec3(-2.3, 0.3, -0.5),
  WINDOW_MAX = vec3(-2.3, 2.5, 2.8);
// 창살을 통과하는 비율을 해석적으로 적분: 노이즈 없는 반그림자
float paneCoverage(float x, float len, float N, float m, float e) {
  float a = clamp((min(x + e, len) - max(x - e, 0.0)) / (2.0 * e), 0.0, 1.0),
    c = len / N,
    d = (0.5 - abs(fract(x / c) - 0.5)) * c,
    h = m * c;
  return a * (1.0 - clamp((min(d + e, h) - max(d - e, -h)) / (2.0 * e), 0.0, 1.0));
}
float windowSunlight(vec3 p, vec3 l, float R) {
  if (l.x > -0.01) return 0.0;
  float s = (WINDOW_MIN.x - p.x) / l.x,
    e = max(s * R, 0.003);
  vec2 q = (p + l * s).yz - WINDOW_MIN.yz;
  return paneCoverage(q.x, 2.2, 3.0, 0.04, e) * paneCoverage(q.y, 3.3, 4.0, 0.035, e);
}
float windowPane(vec2 yz) {
  vec2 u = (yz - WINDOW_MIN.yz) / (WINDOW_MAX.yz - WINDOW_MIN.yz),
    g = abs(fract(u * vec2(3, 4)) - 0.5);
  return g.x < 0.46 && g.y < 0.465
    ? 1.0
    : 0.0;
}
vec3 skyLight(float y) {
  return uSkyColor * (0.75 + 0.35 * smoothstep(0.3, 2.4, y));
}
vec3 roomLight(vec3 d) {
  vec3 c = uRoomColor * (0.55 + 0.45 * d.y) * mix(1.0, 0.55, smoothstep(0.1, 0.9, d.z));
  return d.x > 0.3
    ? c * 1.25
    : c;
}
float softShadow(vec3 o, vec3 l) {
  vec2 b = clipToBox(o, l);
  if (b.x >= b.y) return 1.0;
  float t = max(b.x, 0.012),
    r = 1.0;
  for (int i = 0; i < 30; i++) {
    float h = volumeDistance(o + l * t);
    r = min(r, h / (uSunRadius * 1.6 * t));
    if (r < 0.0) return 0.0;
    t += clamp(h, 0.008, 0.14);
    if (t > b.y) break;
  }
  return r * r * (3.0 - 2.0 * r);
}
float shadowNoise = 0.0;
float leafShadow(vec3 p, int N, float ph) {
  vec3 q = p - uShadowCenter;
  float h = dot(q, uSunDirection),
    r = max(-h * uSunRadius, 0.0011),
    v = 0.0;
  vec2 c = vec2(dot(q, uSunRight), dot(q, uSunUp));
  if (max(abs(c.x), abs(c.y)) > 0.97) return 1.0;
  if (N > 4 && shadowNoise > 0.5) {
    for (int i = 0; i < 5; i++) {
      float a = ph + float(i) * 2.39996,
        k = sqrt((float(i) + random()) / 5.0) * r;
      v += textureLod(uShadowMap, (c + k * vec2(cos(a), sin(a))) * 0.5 + 0.5, 0.0).x > h + 0.018 ? 0.0 : 1.0;
    }
    return v * 0.2;
  }
  if (N > 4) {
    for (int i = 0; i < 4; i++) {
      float a = ph + float(i) * 1.5708;
      v += textureLod(uShadowMap, (c + r * vec2(cos(a), sin(a))) * 0.5 + 0.5, 0.0).x > h + 0.018 ? 0.0 : 1.0;
    }
    if (v == 0.0 || v == 4.0) return v * 0.25;
    v = 0.0;
    N = 10;
  }
  for (int i = 0; i < N; i++) {
    float a = float(i) * 2.39996 + ph,
      k = N > 1 ? sqrt((float(i) + 0.5) / float(N)) * r : 0.0;
    v += textureLod(uShadowMap, (c + k * vec2(cos(a), sin(a))) * 0.5 + 0.5, 0.0).x > h + 0.018 ? 0.0 : 1.0;
  }
  return v / float(N);
}
vec3 flatAlbedo(int id, vec3 p) {
  return id == 10
    ? vec3(0.73, 0.675, 0.59)
    : id == 11
      ? vec3(0.41, 0.25, 0.136)
      : id == 0
        ? p.y < 0.137
          ? vec3(0.43, 0.25, 0.16)
          : vec3(0.78, 0.74, 0.66)
        : id == 1
          ? vec3(0.05, 0.11, 0.2)
          : id == 2
            ? vec3(0.95, 0.62, 0.045)
            : vec3(0.7, 0.48, 0.2);
}
vec3 windowIrradiance(vec3 p, vec3 n) {
  vec3 l = vec3(-2.3, 1.4, 1.15) - p;
  float d = dot(l, l);
  l /= sqrt(d);
  return uSkyColor * 0.95 * 7.26 * 0.85 / PI * max(dot(n, l) * 0.85 + 0.15, 0.0) * max(-l.x, 0.0) / d;
}
// 움직이는 동안의 거친 상판 반사: 한 번의 원뿔 추적으로 흐린 반사를 근사
vec3 roughReflection(vec3 o, vec3 d, float al) {
  vec3 c = roomLight(d);
  float hz = d.z < 0.0 ? (-0.9 - o.z) / d.z : 1e9,
    hy = d.y < 0.0 ? -o.y / d.y : 1e9;
  if (hy < hz) {
    vec3 p = o + d * hy,
      n = vec3(0, 1, 0);
    float v = uSunColor.x > 0.0 ? windowSunlight(p, uSunDirection, 0.09) * 0.9 : 0.0;
    c = flatAlbedo(11, p) * (uAmbientColor + windowIrradiance(p, n) + uSunColor / PI * max(uSunDirection.y, 0.0) * v);
  } else if (hz > 1e8) {
    float w = windowSunlight(o, d, al * 1.1);
    if (w > 0.0) c = mix(c, skyLight(o.y + d.y * (WINDOW_MIN.x - o.x) / d.x), w);
  } else {
    vec3 p = o + d * (-0.9 - o.z) / d.z,
      n = vec3(0, 0, 1);
    float v = uSunColor.x > 0.0 ? windowSunlight(p, uSunDirection, 0.09) * 0.9 : 0.0;
    c = flatAlbedo(10, p) * (uAmbientColor + windowIrradiance(p, n) + uSunColor / PI * max(uSunDirection.z, 0.0) * v);
  }
  vec2 b = clipToBox(o, d);
  if (b.x < b.y) {
    float t = max(b.x, 0.01),
      r = 1.0,
      tb = t;
    for (int i = 0; i < 18; i++) {
      float h = volumeDistance(o + d * t),
        v = 0.5 + 0.5 * h / (0.17 * t);
      if (v < r) {
        r = v;
        tb = t;
      }
      if (r < 0.0) break;
      t += clamp(h, 0.015, 0.14);
      if (t > b.y) break;
    }
    r = clamp(r, 0.0, 1.0);
    r = r * r * (3.0 - 2.0 * r);
    if (r < 0.98) {
      vec3 p = o + d * tb;
      c = mix(
        flatAlbedo(firstObject(nearbyObjects(p)), p) *
          (uAmbientColor * 0.75 + windowIrradiance(p, vec3(-0.45, 0.75, 0.48)) * 0.7 + uSunColor * 0.02),
        c,
        r
      );
    }
  }
  return c;
}
// 벽·상판의 햇빛 지도. y=1인 곳은 보간만으로 정확하고, 그림자 경계처럼 y=0인 곳만 그 자리에서 다시 계산한다
uniform sampler2D uSunlightMap;
uniform int uSunlightReady;
bool bakedSunlight(int id, vec3 p, out float v) {
  v = 0.0;
  if (uSunlightReady == 0) return false;
  vec2 u = vec2(p.x + 2.0, id == 10 ? p.y : p.z + 0.9) / vec2(4.4, id == 10 ? 2.6 : 2.5);
  if (u.x < 0.001 || u.x > 0.999 || u.y < 0.001 || u.y > 0.999) return false;
  u.y = u.y * 0.5 + (id == 10 ? 0.5 : 0.0);
  vec2 s = textureLod(uSunlightMap, u, 0.0).xy;
  v = s.x;
  return s.y > 0.99;
}
// 광선 하나가 만난 면의 밝기 (간접광·반사용)
bool traceBounce(vec3 o, vec3 d, out vec3 c) {
  float t = 1e9;
  int id = -1;
  if (d.y < 0.0) {
    t = -o.y / d.y;
    id = 11;
  }
  if (d.z < 0.0) {
    float s = (-0.9 - o.z) / d.z;
    if (s > 0.0 && s < t) {
      t = s;
      id = 10;
    }
  }
  float s = marchVolume(o, d, min(t, 9.0));
  if (s > 0.0) {
    t = s;
    id = 0;
  }
  if (id < 0) {
    c = vec3(0);
    return false;
  }
  vec3 p = o + d * t,
    n;
  if (id < 10) {
    id = nearestObject(p, nearbyObjects(p));
    n = volumeNormal(p);
  } else n = id == 10 ? vec3(0, 0, 1) : vec3(0, 1, 0);
  p += n * 0.004;
  float nl = max(dot(n, uSunDirection), 0.0),
    v = 0.0;
  if (nl > 0.0 && uSunColor.x > 0.0 && (id < 10 || !bakedSunlight(id, p, v))) {
    v = windowSunlight(p, uSunDirection, uSunRadius);
    if (v > 0.0) v *= leafShadow(p, 1, 0.0);
    if (v > 0.0) v *= marchVolume(p, uSunDirection, 9.0) < 0.0 ? 1.0 : 0.0;
  }
  c = flatAlbedo(id, p) * (uAmbientColor + windowIrradiance(p, n) + uSunColor / PI * nl * v);
  return true;
}
