// 올리브 가지: Three.js 메시를 광선과 같은 카메라로 투영한다.
in vec3 position, normal;
in vec3 surface;
out vec3 vP, vN, vS;
void main() {
  vP = position;
  vN = normal;
  vS = surface;
  vec3 q = position - uCameraPosition,
    v = vec3(dot(q, uCameraRight), dot(q, uCameraUp), dot(q, uCameraForward));
  vec2 c = (v.xy + uLensOffset / uFocusDistance * v.z) / uTanHalfFov - uJitter * 2.0 / uResolution * v.z;
  gl_Position = vec4(c, (20.01 * v.z - 0.4) / 19.99, v.z);
}
