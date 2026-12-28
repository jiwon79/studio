// 거리 함수를 3D 텍스처로 굽는다: (가장 가까운 거리, 근처 물체의 비트).
uniform float uSlice;
uniform vec3 uVolumeSize;
out vec4 o;
void main() {
  vec3 p = mix(BOX_MIN, BOX_MAX, vec3(gl_FragCoord.xy, uSlice) / uVolumeSize);
  float g[8];
  for (int i = 0; i < 5; i++) g[i] = lemon(p, i);
  g[5] = vase(p);
  g[6] = bowl(p);
  g[7] = cup(p);
  float m = g[0];
  for (int i = 1; i < 8; i++) m = min(m, g[i]);
  int b = 0;
  for (int i = 0; i < 8; i++) if (g[i] - m < 0.021) b |= 1 << i;
  o = vec4(m, float(b), 0, 1);
}
