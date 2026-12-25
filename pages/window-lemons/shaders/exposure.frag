// 눈이 천천히 적응하듯 노출을 맞춘다.
precision highp float;
out vec4 o;
uniform sampler2D uSource, uPrevious;
uniform float uRate;
void main() {
  float s = 0.0,
    w = 0.0;
  for (int y = 0; y < 14; y++)
    for (int x = 0; x < 14; x++) {
      vec2 u = (vec2(x, y) + 0.5) / 14.0;
      float k = exp(-dot(u - 0.5, u - 0.5) * 4.0);
      s += k * log(dot(textureLod(uSource, u, 0.0).xyz, vec3(0.21, 0.72, 0.07)) + 0.004);
      w += k;
    }
  float t = s / w;
  o = vec4(mix(texelFetch(uPrevious, ivec2(0), 0).x, t, uRate), 0, 0, 1);
}
