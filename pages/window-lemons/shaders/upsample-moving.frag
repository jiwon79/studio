// 4단계(움직일 때). 조금씩 어긋난 샘플을 지난 화면과 합쳐 화면 해상도로 올린다.
uniform sampler2D uColor, uHistory;
uniform vec3 uPrevPosition, uPrevRight, uPrevUp, uPrevForward;
uniform vec2 uPrevTanHalfFov;
uniform float uDepthOrigin, uHistoryLimit;
uniform mat3 uReprojection;
uniform vec3 uReprojectionOffset;
vec4 sampleBicubic(sampler2D t, vec2 u) {
  vec2 S = uOutputSize,
    p = u * S,
    c = floor(p - 0.5) + 0.5,
    f = p - c,
    w0 = f * (-0.5 + f * (1.0 - 0.5 * f)),
    w1 = 1.0 + f * f * (-2.5 + 1.5 * f),
    w2 = f * (0.5 + f * (2.0 - 1.5 * f)),
    w3 = f * f * (-0.5 + 0.5 * f),
    w = w1 + w2;
  vec2 a = (c - 1.0) / S,
    b = (c + w2 / w) / S,
    d = (c + 2.0) / S;
  vec4 r = textureLod(t, b, 0.0) * w.x * w.y;
  float k = w.x * w.y;
  vec4 q = vec4(w.x * w0.y, w0.x * w.y, w3.x * w.y, w.x * w3.y);
  r +=
    textureLod(t, vec2(b.x, a.y), 0.0) * q.x +
    textureLod(t, vec2(a.x, b.y), 0.0) * q.y +
    textureLod(t, vec2(d.x, b.y), 0.0) * q.z +
    textureLod(t, vec2(b.x, d.y), 0.0) * q.w;
  return max(r / (k + q.x + q.y + q.z + q.w), 0.0);
}
#define COMPRESSED(c) ((c).xyz / (1.0 + max((c).x, max((c).y, (c).z))))
void main() {
  vec2 u = gl_FragCoord.xy / uOutputSize,
    x = u * uResolution,
    sc = uOutputSize / uResolution;
  ivec2 S = ivec2(uResolution) - 1,
    c = clamp(ivec2(floor(x - uJitter)), ivec2(0), S);
  vec2 d = vec2(c) + 0.5 + uJitter - x;
  vec4 A = texelFetch(uColor, c, 0),
    l = texelFetch(uColor, ivec2(max(c.x - 1, 0), c.y), 0),
    r = texelFetch(uColor, ivec2(min(c.x + 1, S.x), c.y), 0),
    b = texelFetch(uColor, ivec2(c.x, max(c.y - 1, 0)), 0),
    t = texelFetch(uColor, ivec2(c.x, min(c.y + 1, S.y)), 0);
  vec3 a = A.xyz,
    L = l.xyz,
    R = r.xyz,
    B = b.xyz,
    U = t.xyz,
    m = (a + L + R + B + U) * 0.2,
    q = sqrt(max((a * a + L * L + R * R + B * B + U * U) * 0.2 - m * m, 0.0)) * 1.12 + 0.003;
  vec2 e = d * d,
    p = (d + 1.0) * (d + 1.0),
    n = (d - 1.0) * (d - 1.0),
    k = sc * sc * 0.96;
  vec4 g = max(
    1.0 - vec4(dot(vec2(n.x, e.y), k), dot(vec2(p.x, e.y), k), dot(vec2(e.x, n.y), k), dot(vec2(e.x, p.y), k)),
    0.0
  );
  g = g * g + 0.004;
  float g0 = max(1.0 - dot(e, k), 0.0);
  g0 = g0 * g0 + 0.012;
  float ws = g0 + g.x + g.y + g.z + g.w;
  vec3 C = (a * g0 + L * g.x + R * g.y + B * g.z + U * g.w) / ws;
  vec4 H = vec4(0);
  float lost = 1.0;
  if (uHistoryLimit > 0.0) {
    vec2 s = (u * 2.0 - 1.0) * uTanHalfFov;
    float z = (A.w + uDepthOrigin) * inversesqrt(1.0 + dot(s, s));
    vec3 v = uReprojection * vec3(s, 1) * z + uReprojectionOffset;
    vec2 h = v.xy / max(v.z, 0.01) * 0.5 + 0.5;
    if (h.x > 0.0 && h.y > 0.0 && h.x < 1.0 && h.y < 1.0) {
      H = max(q.x, max(q.y, q.z)) > 0.012 ? sampleBicubic(uHistory, h) : textureLod(uHistory, h, 0.0);
      vec3 y = COMPRESSED(H),
        z = clamp(y, m - q, m + q);
      lost = smoothstep(0.02, 0.12, length(y - z));
      H.w *= 1.0 - 0.75 * lost;
      H.xyz = z;
    }
  }
  if (lost > 0.0) {
    vec4 y = max(1.0 - 0.42 * vec4(n.x + e.y, p.x + e.y, e.x + n.y, e.x + p.y), 0.0);
    y *= y;
    float y0 = 1.0 - 0.42 * (e.x + e.y);
    y0 *= y0;
    C = mix(C, (a * y0 + L * y.x + R * y.y + B * y.z + U * y.w) / (y0 + y.x + y.y + y.z + y.w), lost);
  }
  float w0 = min(H.w, uHistoryLimit);
  C = (H.xyz * w0 + C * ws) / (w0 + ws);
  C /= max(1.0 - max(C.x, max(C.y, C.z)), 0.02);
  float f = fract(52.9829 * fract(dot(gl_FragCoord.xy + float(uSeed), vec2(0.06711, 0.00584)))) - 0.5;
  o = vec4(C * (1.0 + f * 0.0011), w0 + ws);
  o1 = vec4(displayColor(C, m / max(1.0 - max(m.x, max(m.y, m.z)), 0.02)), 1);
}
