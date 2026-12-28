// 화면 전체를 덮는 사각형.
in vec3 position;
void main() {
  gl_Position = vec4(position.xy, 0.0, 1.0);
}
