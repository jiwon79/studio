// 4단계(멈췄을 때). 샘플을 계속 모아 정답에 다가간다.
uniform sampler2D uColor, uGeometry, uHistory;
uniform vec3 uPrevPosition, uPrevRight, uPrevUp, uPrevForward;
uniform vec2 uPrevTanHalfFov;
uniform float uDepthOrigin, uHistoryLimit;
uniform int uMoving;
vec3 compress(vec3 c) {
  return c / (1.0 + max(c.x, max(c.y, c.z)));
}
vec3 expand(vec3 c) {
  return c / max(1.0 - max(c.x, max(c.y, c.z)), 0.02);
}
vec4 sampleBicubic(sampler2D t, vec2 u) {
  vec2 S = uOutputSize,
    p = u * S,
    c = floor(p - 0.5) + 0.5,
    f = p - c,
    w0 = f * (-0.5 + f * (1.0 - 0.5 * f)),
    w1 = 1.0 + f * f * (-2.5 + 1.5 * f),
    w2 = f * (0.5 + f * (2.0 - 1.5 * f)),
    w3 = f * f * (-0.5 + 0.5 * f),
    w = w1 + w2,
    a = (c - 1.0) / S,
    b = (c + w2 / w) / S,
    d = (c + 2.0) / S;
  vec4 r = texture(t, b) * w.x * w.y;
  float k = w.x * w.y;
  r +=
    texture(t, vec2(b.x, a.y)) * w.x * w0.y +
    texture(t, vec2(a.x, b.y)) * w0.x * w.y +
    texture(t, vec2(d.x, b.y)) * w3.x * w.y +
    texture(t, vec2(b.x, d.y)) * w.x * w3.y;
  k += w.x * w0.y + w0.x * w.y + w3.x * w.y + w.x * w3.y;
  return max(r / k, 0.0);
}
void main() {
  vec2 u = gl_FragCoord.xy / uOutputSize,
    x = u * uResolution,
    sc = uOutputSize / uResolution;
  ivec2 S = ivec2(uResolution) - 1,
    c = ivec2(floor(x - uJitter));
  vec3 C = vec3(0),
    W = vec3(0),
    m = vec3(0),
    m2 = vec3(0);
  float wn = 0.0,
    ws = 0.0,
    z = 1e9;
  ivec2 zi = c;
  for (int j = -1; j < 2; j++)
    for (int i = -1; i < 2; i++) {
      ivec2 q = clamp(c + ivec2(i, j), ivec2(0), S);
      vec3 v = texelFetch(uColor, q, 0).xyz;
      vec2 d = vec2(c + ivec2(i, j)) + 0.5 + uJitter - x,
        e = d * sc;
      float a = exp(-dot(e, e) * 2.2),
        b = exp(-dot(d, d) * 2.3);
      if (uMoving == 1) v = compress(v);
      C += v * (a + 0.012 * b);
      wn += a;
      ws += a + 0.012 * b;
      if (uMoving == 1) {
        m += v;
        m2 += v * v;
        float t = texelFetch(uGeometry, q, 0).x;
        if (t < z) {
          z = t;
          zi = q;
        }
      }
    }
  C /= ws;
  vec4 H = vec4(0);
  if (uHistoryLimit > 0.0) {
    if (uMoving == 0) H = texelFetch(uHistory, ivec2(gl_FragCoord.xy), 0);
    else {
      vec2 s = ((vec2(zi) + 0.5 + uJitter) / uResolution * 2.0 - 1.0) * uTanHalfFov;
      vec3 p =
        uCameraPosition +
        normalize(uCameraForward + uCameraRight * s.x + uCameraUp * s.y) * (z + uDepthOrigin) -
        uPrevPosition;
      vec2 h =
        vec2(dot(p, uPrevRight), dot(p, uPrevUp)) / max(dot(p, uPrevForward), 0.01) / uPrevTanHalfFov * 0.5 + 0.5;
      h += u - (vec2(zi) + 0.5 + uJitter) / uResolution;
      if (all(greaterThan(h, vec2(0))) && all(lessThan(h, vec2(1)))) {
        H = sampleBicubic(uHistory, h);
        m /= 9.0;
        vec3 sd = sqrt(max(m2 / 9.0 - m * m, 0.0)) * 0.95 + 0.003,
          k = compress(H.xyz),
          q = clamp(k, m - sd, m + sd);
        H.w *= 1.0 - 0.75 * smoothstep(0.02, 0.12, length(k - q));
        H.xyz = q;
      }
    }
  }
  float a = min(H.w, uHistoryLimit),
    w = max(ws, 0.004);
  vec3 r = (H.xyz * a + C * w) / (a + w);
  if (uMoving == 1) r = expand(r);
  float n = fract(sin(dot(gl_FragCoord.xy + float(uSeed), vec2(12.98, 78.23))) * 43758.5) - 0.5;
  o = vec4(r * (1.0 + n * 0.0011), a + w);
  ivec2 P = ivec2(gl_FragCoord.xy),
    Z = ivec2(uOutputSize) - 1;
  vec3 b = r;
  if (uHistoryLimit > 0.0 && uMoving == 0)
    b =
      (texelFetch(uHistory, ivec2(min(P.x + 1, Z.x), P.y), 0).xyz +
        texelFetch(uHistory, ivec2(max(P.x - 1, 0), P.y), 0).xyz +
        texelFetch(uHistory, ivec2(P.x, min(P.y + 1, Z.y)), 0).xyz +
        texelFetch(uHistory, ivec2(P.x, max(P.y - 1, 0)), 0).xyz) *
      0.25;
  o1 = vec4(displayColor(r, b), 1);
}
