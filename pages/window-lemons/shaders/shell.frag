// 껍질의 거리와 노멀. w의 소수부는 비교 화면의 삼각형 선이다.
in vec3 vP, vN, vB;
out vec4 o;
void main() {
  vec3 n = normalize(vN),
    d = vP - uCameraPosition;
  vec3 w = fwidth(vB),
    e3 = smoothstep(vec3(0), w * 1.6, vB);
  float e = (1.0 - min(e3.x, min(e3.y, e3.z))) * (1.0 - smoothstep(0.1, 0.42, max(w.x, max(w.y, w.z))));
  if (dot(n, d) > 0.0) n = -n;
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 e2 = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  o = vec4(length(d), e2, 2.0 + e);
}
