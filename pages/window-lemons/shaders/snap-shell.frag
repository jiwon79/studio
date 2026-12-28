// 대강 잡은 꼭짓점을 거리 함수의 표면으로 끌어다 붙인다.
uniform sampler2D uPoints;
uniform int uOutput;
out vec4 o;
void main() {
  vec4 a = texelFetch(uPoints, ivec2(gl_FragCoord.xy), 0);
  int k = int(a.w);
  vec3 p = a.xyz;
  k = OBJECT_MASK[k];
  for (int i = 0; i < 8; i++) p -= surfaceNormal(p, k, 0.0007) * maskedDistance(p, k);
  o = vec4(uOutput == 0 ? p - a.xyz : surfaceNormal(p, k, 0.0007), 1);
}
