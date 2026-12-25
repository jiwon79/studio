// 간접광의 잡음을 같은 면의 이웃과 섞어 지운다.
precision highp float;
out vec4 o;
uniform sampler2D uLight, uLightGeometry;
uniform float uFrame, uDepthWeight;
uniform ivec2 uLastPixel;
vec3 decodeNormal(vec2 e) {
  vec3 n = vec3(e, 1.0 - abs(e.x) - abs(e.y));
  if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  return normalize(n);
}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy),
    S = uLastPixel;
  vec4 a = texelFetch(uLight, p, 0),
    g = texelFetch(uLightGeometry, p, 0);
  vec3 n = decodeNormal(g.yz),
    c = a.xyz;
  float w = 1.0,
    r = mix(13.0, 4.0, smoothstep(1.0, 28.0, a.w)),
    ph = fract(52.98 * fract(dot(gl_FragCoord.xy + uFrame * 5.588, vec2(0.0671, 0.00584)))) * 6.283;
  int K = a.w > 18.0 ? 6 : a.w < 7.0 ? 18 : 13;
  vec2 v = vec2(cos(ph), sin(ph)) * r / sqrt(float(K));
  const mat2 G = mat2(
    -0.7373688,  0.6754903,
    -0.6754903, -0.7373688
  );
  for (int i = 1; i <= K; i++) {
    v = G * v;
    float f = float(i);
    ivec2 k = clamp(p + ivec2(round(v * sqrt(f))), ivec2(0), S);
    vec4 h = texelFetch(uLightGeometry, k, 0);
    if (int(h.w) == 3 || h.w > 19.0) continue;
    float d = max(dot(decodeNormal(h.yz), n), 0.0),
      z = (h.x - g.x) * uDepthWeight;
    d *= d;
    d *= d;
    d *= d;
    d /= (1.0 + z * z * 1.6) * (1.0 + 1.6 * f / float(K));
    c += texelFetch(uLight, k, 0).xyz * d;
    w += d;
  }
  o = vec4(c / w, 1);
}
