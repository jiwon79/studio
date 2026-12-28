// 가지의 거리와 노멀을 쓴다. 가까이서는 잎맥을 더한다.
in vec3 vP, vN, vS;
out vec4 o;
void main() {
  vec3 n = normalize(vN),
    d = vP - uCameraPosition;
  if (dot(n, d) > 0.0) n = -n;
  float sh = vS.x,
    fw = fwidth(vS.z) + fwidth(vS.y) * 2.0;
  if (sh >= 0.0 && fw < 0.5) {
    float s = vS.z,
      b = abs(s),
      k = 1.0 - smoothstep(0.1, 0.45, fw),
      w0 = 0.055 + fw * 0.5,
      w1 = 0.075 + fw * 2.0,
      mid = exp(-s * s / (w0 * w0)),
      x = fract(vS.y * 9.0 - b * 1.7) - 0.5,
      g = smoothstep(0.05, 0.25, b) * (1.0 - 0.55 * b) * smoothstep(0.02, 0.12, vS.y) * k,
      lat = exp(-x * x / (w1 * w1)) * g;
    mid *= k;
    sh = clamp(sh + mid * 0.38 + lat * 0.13, 0.0, 1.0);
    // 잎맥의 볼록함: 높이를 잎 위의 두 좌표로 미분해 노멀을 기울인다
    vec3 X = dFdx(vP),
      Y = dFdy(vP),
      r1 = cross(Y, n),
      r2 = cross(n, X);
    float dt = dot(X, r1),
      hx = -2.0 * x / (w1 * w1) * lat * 0.00007,
      hs = -2.0 * s / (w0 * w0) * mid * 0.00028 - hx * 1.7 * sign(s),
      hu = hx * 9.0;
    if (abs(dt) > 1e-14)
      n = normalize(n - (hs * (dFdx(vS.z) * r1 + dFdy(vS.z) * r2) + hu * (dFdx(vS.y) * r1 + dFdy(vS.y) * r2)) / dt);
  }
  n /= abs(n.x) + abs(n.y) + abs(n.z);
  vec2 e = n.z >= 0.0 ? n.xy : (1.0 - abs(n.yx)) * vec2(n.x < 0.0 ? -1.0 : 1.0, n.y < 0.0 ? -1.0 : 1.0);
  o = vec4(length(d), e, sh);
}
