// 벽과 상판의 질감을 굽는다: (농담, 노멀 두 축, 밝기).
uniform int uWall;
uniform float uSize;
uniform vec2 uOrigin, uExtent;
out vec4 o;
float woodHeight(vec3 p) {
  return fbm(vec3(p.x * 2.2, p.z * 46.0, floor(p.z / 0.31) * 9.0));
}
void main() {
  vec2 u = uOrigin + uExtent * gl_FragCoord.xy / uSize;
  if (uWall == 1) {
    vec3 p = vec3(u, -0.9);
    float f = fbm(vec3(p.xy * 2.3, 1.0)),
      g = fbm(vec3(p.xy * vec2(9.0, 13.0), 4.0));
    const float e = 0.004;
    vec3 q = vec3(p.xy * 16.0, 2.0);
    float h = fbm(q);
    vec3 n = normalize(
      vec3(0, 0, 1) - vec3(fbm(q + vec3(e * 16.0, 0, 0)) - h, fbm(q + vec3(0, e * 16.0, 0)) - h, 0) * 0.0042 / e
    );
    o = vec4(0.8 + 0.27 * f + 0.1 * g - 0.3, n.xy * 0.5 + 0.5, 1);
  } else {
    vec3 p = vec3(u.x, 0, u.y);
    float k = p.z / 0.31,
      pl = floor(k),
      s = hash13(vec3(pl, 3.0, 1.0));
    vec3 q = p + vec3(pl * 3.7, 0, 0);
    float w = fbm(vec3(q.x * 0.9, q.z * 7.0, pl)),
      r = 0.5 + 0.5 * sin((q.z * 26.0 + w * 13.0 + q.x * 0.8) * 2.0),
      g = woodHeight(q);
    const float e = 0.0015;
    vec3 n = normalize(
      vec3(0, 1, 0) -
        vec3((woodHeight(q + vec3(e * 6.0, 0, 0)) - g) / 6.0, 0, woodHeight(q + vec3(0, 0, e)) - g) * 0.00035 / e
    );
    o = vec4(
      clamp(r * 0.4 + g * 0.75, 0.0, 1.0),
      n.xz * 0.5 + 0.5,
      (0.82 + 0.3 * s) * (1.0 - 0.8 * smoothstep(0.492, 0.497, abs(fract(k) - 0.5))) * 0.85
    );
  }
}
