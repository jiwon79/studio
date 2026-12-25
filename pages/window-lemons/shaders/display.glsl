// 선형 색을 화면 색으로 바꾼다.
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 o1;
uniform sampler2D uExposure;
uniform int uView, uSeed;
uniform vec2 uOutputSize;
uniform float uExposureScale;
vec3 acesFilm(vec3 x) {
  x =
    mat3(
      0.59719, 0.076  , 0.0284 ,
      0.35458, 0.90834, 0.13383,
      0.04823, 0.01566, 0.83777
    ) *
    x;
  x = (x * (x + 0.0245786) - 0.000090537) / (x * (0.983729 * x + 0.432951) + 0.238081);
  return clamp(
    mat3(
       1.60475, -0.10208, -0.00327,
      -0.53108,  1.10813, -0.07276,
      -0.07367, -0.00605,  1.07602
    ) *
      x,
    0.0,
    1.0
  );
}
// 화면에 보일 색: 둘레 평균 b와의 차이를 조금 키우고 노출, 톤, 필름 입자를 입힌다
vec3 displayColor(vec3 x, vec3 b) {
  if (uView > 0) return uView == 1 ? x : pow(x, vec3(0.4545));
  vec2 c = gl_FragCoord.xy / uOutputSize - 0.5;
  float as = uOutputSize.x / uOutputSize.y;
  c.x *= as;
  float r2 = dot(c, c) / max(as * as, 1.0);
  x *= 1.0 + clamp((x - b) / (x + b + 0.05) * 0.8, -0.18, 0.18);
  x *= exp(-texelFetch(uExposure, ivec2(0), 0).x * 0.72) * uExposureScale * (1.0 - 0.75 * r2);
  x = pow(acesFilm(x), vec3(1.0 / 2.2));
  uvec2 z = uvec2(gl_FragCoord.xy) * uvec2(1597334677u, 3812015801u);
  uint y = (z.x ^ z.y ^ (uint(uSeed) * 2654435769u)) * 1597334677u;
  return x + (float(y >> 8) / 16777216.0 - 0.5) * 0.012 * (1.0 - 0.5 * x.y);
}
