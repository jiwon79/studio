// 해가 바라본 가지.
in vec3 position;
uniform vec3 uSunDirection, uSunRight, uSunUp, uShadowCenter;
out float h;
void main() {
  vec3 q = position - uShadowCenter;
  h = dot(q, uSunDirection);
  gl_Position = vec4(dot(q, uSunRight), dot(q, uSunUp), -h * 0.5, 1.0);
}
