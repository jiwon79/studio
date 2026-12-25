// 폴리곤 껍질: 광선의 출발점이자 비교용 폴리곤 모델.
in vec3 position, normal;
uniform float uInflate;
out vec3 vP, vN, vB;
void main() {
  vP = position + normal * uInflate;
  vN = normal;
  int k = gl_VertexID % 3;
  vB = vec3(k == 0, k == 1, k == 2);
  vec3 q = vP - uCameraPosition,
    v = vec3(dot(q, uCameraRight), dot(q, uCameraUp), dot(q, uCameraForward));
  gl_Position = vec4(
    (v.xy + uLensOffset / uFocusDistance * v.z) / uTanHalfFov - uJitter * 2.0 / uResolution * v.z,
    (20.01 * v.z - 0.4) / 19.99,
    v.z
  );
}
