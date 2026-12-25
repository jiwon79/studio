// 벽과 상판에 떨어지는 햇빛 지도. 두 번째 패스는 보간만으로 정확한 칸을 표시한다.
out vec4 o;
uniform sampler2D uSunlightRaw;
uniform int uPass;
const int MAP_SIZE = 2048;
float rawSunlight(ivec2 p, int y0) {
  return texelFetch(uSunlightRaw, ivec2(clamp(p.x, 0, MAP_SIZE - 1), clamp(p.y, y0, y0 + MAP_SIZE / 2 - 1)), 0).x;
}
void main() {
  ivec2 q = ivec2(gl_FragCoord.xy);
  if (uPass == 0) {
    vec2 u = gl_FragCoord.xy / vec2(MAP_SIZE, MAP_SIZE / 2);
    bool w = u.y > 1.0;
    vec3 p = w ? vec3(-2.0 + 4.4 * u.x, 2.6 * (u.y - 1.0), -0.897) : vec3(-2.0 + 4.4 * u.x, 0.003, -0.9 + 2.5 * u.y);
    float v = windowSunlight(p, uSunDirection, uSunRadius);
    if (v > 0.0) v *= softShadow(p, uSunDirection);
    if (v > 0.0) {
      vec3 g = p - uShadowCenter;
      float h = dot(g, uSunDirection),
        r = max(-h * uSunRadius, 0.0011),
        k = 0.0;
      vec2 c = vec2(dot(g, uSunRight), dot(g, uSunUp));
      if (max(abs(c.x), abs(c.y)) < 0.97) {
        for (int i = 0; i < 56; i++) {
          float a = float(i) * 2.39996;
          k +=
            textureLod(uShadowMap, (c + sqrt((float(i) + 0.5) / 56.0) * r * vec2(cos(a), sin(a))) * 0.5 + 0.5, 0.0).x >
            h + 0.018
              ? 0.0
              : 1.0;
        }
        v *= k / 56.0;
      }
    }
    o = vec4(v, 0, 0, 1);
    return;
  }
  int y0 = q.y < MAP_SIZE / 2 ? 0 : MAP_SIZE / 2;
  float e = 0.0;
  for (int j = -1; j < 2; j++)
    for (int i = -1; i < 2; i++) {
      ivec2 c = q + ivec2(i, j);
      float m = 2.0 * rawSunlight(c, y0);
      e = max(
        e,
        max(
          abs(rawSunlight(c - ivec2(1, 0), y0) + rawSunlight(c + ivec2(1, 0), y0) - m),
          abs(rawSunlight(c - ivec2(0, 1), y0) + rawSunlight(c + ivec2(0, 1), y0) - m)
        )
      );
    }
  o = vec4(rawSunlight(q, y0), e < 0.07 ? 1.0 : 0.0, 0, 1);
}
