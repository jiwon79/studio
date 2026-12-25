// 가까이서 겹치는 촘촘한 질감 타일: (기울기 두 축, 높이, 나뭇결).
out vec4 o;
vec2 hash2(vec2 p) {
  return vec2(hash13(vec3(p, 1.7)), hash13(vec3(p, 8.3)));
}
mat2 rotation(float a) {
  float c = cos(a),
    s = sin(a);
  return mat2(c, -s, s, c);
}
float plasterPits(vec2 p) {
  vec2 c = floor(p);
  float v = 0.0;
  for (int y = -1; y < 2; y++)
    for (int x = -1; x < 2; x++) {
      vec2 k = c + vec2(x, y),
        o = hash2(k);
      float r = hash13(vec3(k, 4.1));
      if (r < 0.72) continue;
      v = max(v, smoothstep(1.0, 0.45, length(p - k - o) / ((r - 0.68) * 0.9)));
    }
  return v;
}
float plasterHeight(vec2 p) {
  return noise(vec3(rotation(0.5) * p * 110.0, 1.0)) * 0.45 +
  noise(vec3(rotation(1.3) * p * 270.0, 5.0)) * 0.3 +
  noise(vec3(rotation(2.2) * p * 640.0, 9.0)) * 0.25 -
  0.45 * plasterPits(p * 95.0) -
  0.25 * plasterPits(p * 210.0 + 7.0);
}
void main() {
  vec2 p = gl_FragCoord.xy / 1024.0 * 0.4;
  const float e = 0.0005;
  float h = plasterHeight(p);
  vec2 g = vec2(plasterHeight(p + vec2(e, 0)) - h, plasterHeight(p + vec2(0, e)) - h) / e;
  float pore =
    smoothstep(0.6, 0.82, noise(vec3(p.x * 26.0, p.y * 640.0, 2.0))) * 0.6 +
    noise(vec3(p.x * 55.0, p.y * 1150.0, 7.0)) * 0.4;
  o = vec4(clamp(g * 0.0011 + 0.5, 0.0, 1.0), clamp(h * 0.6 + 0.35, 0.0, 1.0), pore);
}
