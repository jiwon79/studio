// 2단계. 가로세로 절반 크기에서 간접광과 반사를 구해 지난 프레임과 섞는다.
// 색을 뺀 빛만 누적하므로 움직여도 질감이 뭉개지지 않는다.
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
layout(location = 2) out vec4 o2;
uniform sampler2D uHistoryLight, uHistoryGeometry, uHistoryReflection;
uniform vec3 uPrevPosition, uPrevRight, uPrevUp, uPrevForward;
uniform vec2 uPrevTanHalfFov,
  uPrevLensOffset,
  uPrevJitter,
  uSampleOffset,
  uPrevLightResolution,
  uLightTextureSize,
  uPrevResolution,
  uPrevSampleOffset;
uniform float uPrevFocusDistance, uPrevDepthOrigin, uHistoryLimit;
uniform int uReuseHistory;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy),
    q = min(px * 2 + ivec2(uSampleOffset), ivec2(uResolution) - 1);
  vec4 g = texelFetch(uGeometry, q, 0);
  o1 = g;
  o0 = o2 = vec4(0);
  int id = int(g.w);
  if (id == 20) return;
  seedRandom(px);
  float t = g.x + uDepthOrigin;
  vec3 rd = cameraRay(vec2(q) + 0.5),
    p = uCameraPosition + rd * t,
    n = decodeNormal(g.yz),
    gn = id == 10 ? vec3(0, 0, 1) : id == 11 ? vec3(0, 1, 0) : n,
    E = vec3(0);
  vec3 o = p + gn * (0.004 + (id < 4 ? max(-volumeDistance(p), 0.0) : 0.0));
  float tr = id == 4 ? 0.55 : 0.0;
  vec4 H = vec4(0),
    h2 = vec4(0);
  bool gl = id == 3 || id < 2 && texelFetch(uMaterial, q, 0).w <= 0.25;
  if (uHistoryLimit > 0.0) {
    vec3 v = p - uPrevPosition;
    float z = dot(v, uPrevForward);
    vec2 c =
      ((vec2(dot(v, uPrevRight), dot(v, uPrevUp)) + uPrevLensOffset / uPrevFocusDistance * z) / uPrevTanHalfFov / z -
        uPrevJitter * 2.0 / uPrevResolution) *
        0.5 +
      0.5;
    if (z > 0.0 && all(greaterThan(c, vec2(0))) && all(lessThan(c, vec2(1)))) {
      vec2 s = (c * uPrevResolution - 0.5 - uPrevSampleOffset) * 0.5;
      ivec2 Z = ivec2(uPrevLightResolution) - 1,
        a = clamp(ivec2(floor(s)), ivec2(0), Z),
        b = clamp(ivec2(floor(s)) + 1, ivec2(0), Z);
      vec4 k = texelFetch(uHistoryGeometry, a, 0),
        l = texelFetch(uHistoryGeometry, b, 0);
      float D = length(v) - uPrevDepthOrigin,
        m = 0.03 * z;
      // 이웃한 두 칸이 모두 같은 면일 때만 섞고, 한쪽만 맞으면 그 칸만 쓴다: 모서리에서 빛이 번지지 않는다
      bool A = int(k.w) == id && abs(k.x - D) < m && dot(decodeNormal(k.yz), n) > 0.7,
        B = int(l.w) == id && abs(l.x - D) < m && dot(decodeNormal(l.yz), n) > 0.7;
      if (A && B) {
        vec2 e = clamp(s + 0.5, vec2(0.5), uPrevLightResolution - 0.5) / uLightTextureSize;
        H = texture(uHistoryLight, e);
        h2 = texture(uHistoryReflection, e);
      } else if (A || B) {
        if (B) a = b;
        H = texelFetch(uHistoryLight, a, 0);
        h2 = texelFetch(uHistoryReflection, a, 0);
      }
      if (gl) {
        vec2 f = fract(s);
        float w = 0.0;
        h2 = vec4(0);
        for (int i = 0; i < 4; i++) {
          ivec2 e = ivec2(i & 1, i >> 1),
            y = clamp(ivec2(floor(s)) + e, ivec2(0), Z);
          vec4 x = texelFetch(uHistoryGeometry, y, 0);
          if (int(x.w) == id && abs(x.x - D) < m && dot(decodeNormal(x.yz), n) > 0.7) {
            vec2 u = mix(1.0 - f, f, vec2(e));
            float v = u.x * u.y + 1e-4;
            h2 += texelFetch(uHistoryReflection, y, 0) * v;
            w += v;
          }
        }
        if (w > 0.0) h2 /= w;
        else H.w = 0.0;
      }
    }
  }
  ivec2 bk = px >> 1;
  bool old = uReuseHistory == 1 && H.w >= 14.0 && (bk.x & 1) + (bk.y & 1) * 2 != (uFrame & 3);
  if (id != 10 && id != 4 && id != 5) {
    float r = texelFetch(uMaterial, q, 0).w,
      al = r * r;
    if (r > 0.25 && id != 3) {
      vec3 d = reflect(rd, id == 11 ? normalize(mix(gn, n, 0.35)) : n);
      if (dot(d, gn) < 0.0) d = reflect(d, gn);
      if (old && h2.w > 0.5) o2 = h2;
      else o2 = vec4(min(roughReflection(o, d, al), vec3(14)), 1);
    } else {
      // 유약과 황동: 거칠기만큼 흩은 반사를 지난 프레임과 섞는다. a는 물체에 맞은 비율이고, 황동은 창과 방까지 여기서 모두 더한다
      float N = min(min(H.w, uHistoryLimit), id == 3 ? 12.0 : 8.0);
      int K = uHistoryLimit < 1.0 ? 3 : N < 1.0 ? 8 : N < 4.0 ? 4 : 2;
      vec4 S = vec4(0);
      vec3 T = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))),
        B = cross(n, T);
      for (int i = 0; i < K; i++) {
        vec2 u = random2();
        float c = sqrt((1.0 - u.x) / (1.0 + (al * al - 1.0) * u.x)),
          k = sqrt(max(0.0, 1.0 - c * c)),
          a = u.y * 2.0 * PI;
        vec3 d = reflect(rd, normalize(n * c + (T * cos(a) + B * sin(a)) * k)),
          e;
        if (dot(d, gn) < 0.0) d = reflect(d, gn);
        if (traceBounce(o, d, e)) S += vec4(min(e, vec3(14)), 1);
        else if (id == 3) {
          e = roomLight(d);
          float w = windowSunlight(o, d, 0.02);
          if (w > 0.0) e = mix(e, skyLight(o.y + d.y * (WINDOW_MIN.x - o.x) / d.x), w);
          S += vec4(min(e, vec3(14)), 1);
        }
      }
      o2 = mix(S / float(K), h2, N / (N + 1.0));
    }
  }
  if (id == 3) {
    o0 = vec4(0, 0, 0, min(H.w, uHistoryLimit) + 1.0);
    return;
  }

  int NS = old ? 0 : uHistoryLimit < 1.0 || id == 4 || id == 5 ? 1 : H.w < 1.0 ? 6 : H.w < 7.0 ? 2 : 1;
  for (int s = 0; s < NS; s++) {
    {
      vec2 u = random2();
      vec3 w = vec3(WINDOW_MIN.x, mix(WINDOW_MIN.yz, WINDOW_MAX.yz, u)),
        l = w - o;
      float d2 = dot(l, l);
      l /= sqrt(d2);
      float nl = dot(n, l),
        e = nl > 0.0 ? nl : -nl * tr;
      if (e > 0.0 && windowPane(w.yz) > 0.0 && marchVolume(o, l, 9.0) < 0.0)
        E += e / PI * skyLight(w.y) * max(-l.x, 0.0) * 7.26 / d2;
    }
    {
      vec2 u = random2();
      float a = u.x * 2.0 * PI,
        z = u.y * 2.0 - 1.0,
        r = sqrt(max(0.0, 1.0 - z * z));
      vec3 d = normalize(n * 1.0001 + vec3(r * cos(a), r * sin(a), z)),
        c;
      if (tr > 0.0 && random() < 0.3) d = -d;
      else if (dot(d, gn) < 0.0) d = reflect(d, gn);
      E += traceBounce(o, d, c) ? c : roomLight(d);
    }
  }
  E = min(E / float(max(NS, 1)), vec3(8));
  float N = min(H.w, uHistoryLimit);
  float M = float(NS);
  if (old) o0 = H;
  else o0 = vec4(mix(E, H.xyz, N / (N + M)), N + M);
}
