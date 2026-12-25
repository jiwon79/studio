// 1단계. 화면의 점마다 거리, 노멀, 재질, 색을 구한다.
layout(location = 0) out vec4 o0;
layout(location = 1) out vec4 o1;
uniform sampler2D uMeshDepth, uWallTexture, uTableTexture, uDetailTexture;
uniform int uPolygons;
uniform sampler2D uShellDepth, uPatchTexture;
uniform vec4 uPatchRect;
uniform int uPatchReady;
uniform float uTextureSharpness;
float footprint = 1.0,
  peelShade = 1.0;
uniform int uStepView;
vec4 microDetail(vec2 u, float k) {
  u *= 2.5 * k;
  vec4 d = textureLod(uDetailTexture, u, log2(max(footprint * 2560.0 * k * uTextureSharpness, 0.01)));
  d.xy = (d.xy - 0.5) * (1.0 - 2.0 * mod(floor(u), 2.0));
  return d;
}
vec4 surfaceDetail(vec2 u, vec2 ux, vec2 uy) {
  u *= 2.5;
  vec4 d = textureGrad(uDetailTexture, u, ux * 2.5, uy * 2.5);
  d.xy = (d.xy - 0.5) * (1.0 - 2.0 * mod(floor(u), 2.0));
  return d;
}
// 화면 가운데 둘레만 다시 촘촘히 구운 질감
void blendPatch(inout vec4 c, vec2 u, vec2 ux, vec2 uy) {
  vec2 q = (u - uPatchRect.xy) / uPatchRect.zw;
  float m = 1.0 - smoothstep(0.8, 0.97, max(abs(q.x), abs(q.y)));
  if (m > 0.0)
    c = mix(
      c,
      textureGrad(
        uPatchTexture,
        q * 0.5 + 0.5,
        ux * 0.5 / uPatchRect.zw * uTextureSharpness,
        uy * 0.5 / uPatchRect.zw * uTextureSharpness
      ),
      m
    );
}
struct Material {
  vec3 a;
  float r, f;
};
Material materialAt(int id, vec3 p, inout vec3 n) {
  Material m = Material(vec3(0.7), 0.4, 0.04);
  float mz = smoothstep(0.0008, 0.00022, footprint);
  if (id == 0) {
    // 화병
    vec3 q = p - vec3(-0.3, 0, -0.2);
    float ed = 0.12 + 0.035 * noise(vec3(normalize(q.xz) * 2.6, 2.0)) + 0.008 * noise(q * 40.0),
      gl = smoothstep(ed - 0.002, ed + 0.003, p.y);
    float j = mz > 0.0 ? mz * (0.03 * (noise(p * 700.0 + noise(p * 300.0) * 2.0) - 0.5)) : 0.0,
      sw = mix(1.0, 0.3, mz),
      sp =
        smoothstep(0.825 - 0.035 * sw, 0.825 + 0.035 * sw, noise(p * 95.0) + j) * 0.6 +
        smoothstep(0.835 - 0.035 * sw, 0.835 + 0.035 * sw, noise(p * 48.0 + 9.0) + j) * 0.5 +
        smoothstep(0.83 - 0.03 * sw, 0.83 + 0.03 * sw, noise(p * 230.0) + j) * 0.45;
    if (mz > 0.0)
      sp +=
        mz *
        smoothstep(
          0.845,
          0.885,
          noise(p * 520.0 + 1.6 * vec3(noise(p * 190.0), noise(p * 190.0 + 4.0), noise(p * 190.0 + 8.0)))
        ) *
        0.4;
    vec3 cl = vec3(0.44, 0.255, 0.165) * (0.8 + 0.35 * noise(p * 70.0)),
      wh = mix(vec3(0.8, 0.77, 0.69), vec3(0.3, 0.2, 0.13), clamp(sp, 0.0, 0.8)) * (0.93 + 0.1 * noise(p * 11.0));
    m.a = mix(cl, wh, gl);
    m.r = mix(0.8, 0.2, gl);
    m.f = mix(0.02, 0.05, gl);
    if (p.y > 0.45 && length(q.xz) < 0.045) m.a *= 0.25;
    if (mz > 0.0) {
      float an = atan(q.z, q.x);
      vec2 u = vec2(an * 0.2, p.y);
      vec4 d = microDetail(u, 1.0),
        e = microDetail(u.yx + 0.3, 5.7);
      vec2 g = d.xy + 0.6 * e.yx;
      float k = mz * mix(1.0, 0.13, gl);
      n = normalize(n - (vec3(-sin(an), 0, cos(an)) * g.x + vec3(0, g.y, 0)) * k);
      m.a *= 1.0 + mz * mix(0.75, 0.16, gl) * (d.z - 0.55 + 0.7 * (e.z - 0.55));
      m.r += mz * 0.12 * gl * (e.z - 0.55);
    }
  } else if (id == 1) {
    // 그릇
    vec3 q = p - BOWL_CENTER;
    float rim = smoothstep(0.214, 0.232, p.y + 0.008 * noise(p * 30.0)),
      v = fbm(p * 9.0);
    m.a = mix(vec3(0.035, 0.085, 0.16) * (0.6 + 1.1 * v), vec3(0.36, 0.23, 0.13), rim * 0.85);
    m.r = 0.16;
    m.f = 0.055;
    if (p.y < 0.02) {
      m.a = vec3(0.4, 0.24, 0.16);
      m.r = 0.8;
    }
    if (mz > 0.0) {
      float an = atan(q.z, q.x);
      vec4 d = microDetail(vec2(an * 0.3, p.y + length(q.xz)), 2.0),
        e = microDetail(vec2(p.y + length(q.xz), an * 0.3), 7.1);
      m.a *= 1.0 + mz * (0.3 + 0.5 * rim) * (d.z - 0.55 + 0.7 * (e.z - 0.55));
      n = normalize(
        n - (vec3(-sin(an), 0, cos(an)) * (d.x + 0.5 * e.y) + vec3(0, d.y + 0.5 * e.x, 0)) * mz * (0.05 + 0.5 * rim)
      );
    }
  } else if (id == 2) {
    // 레몬
    int K = nearbyObjects(p) & 31,
      li = 0;
    if (K == 0) K = 31;
    float bl = 1e9,
      pit = peelPit;
    vec3 q = vec3(0);
    for (int i = 0; i < 5; i++)
      if (((K >> i) & 1) == 1) {
        vec3 w = toLemonSpace(p, i);
        float l = length(w * vec3(8.9, 12.0, 12.3));
        if (l < bl) {
          bl = l;
          li = i;
          q = w;
        }
      }
    float sd = LEMON_YAW[li] * 7.0;
    m.a = mix(vec3(0.945, 0.575, 0.03), vec3(0.95, 0.68, 0.065), noise(q * 13.0 + sd));
    m.a = mix(m.a, vec3(0.76, 0.63, 0.085), 0.22 * smoothstep(0.6, 0.9, noise(q * 6.0 + sd + 5.0)));
    m.r = 0.35;
    m.f = 0.045;
    // 양 끝에 남은 초록빛, 기름샘이 비치는 구멍
    m.a = mix(
      m.a,
      vec3(0.5, 0.55, 0.07),
      smoothstep(0.066, 0.12, abs(q.x)) * (0.06 + 0.42 * noise(q * 24.0 + sd)) * (q.x < 0.0 ? 1.0 : 0.6)
    );
    m.a *= mix(vec3(1), vec3(0.84, 0.79, 0.45), pit * 0.6);
    m.r += 0.12 * pit;
    // 가지에 쓸린 자국과 갈색 반점
    {
      float l = abs(noise(q * vec3(26, 44, 44) + sd + 0.5 * noise(q * 70.0)) - 0.5),
        k =
          smoothstep(0.024, 0.004, l) *
          smoothstep(0.56, 0.68, noise(q * 11.0 + sd * 3.0)) *
          (0.6 + 0.4 * noise(q * 300.0));
      m.a = mix(m.a, vec3(0.52, 0.35, 0.13), k * 0.6);
      m.r += 0.25 * k;
      vec3 u = q * 90.0 + sd,
        c = floor(u),
        h = hash33(c);
      float R = 0.07 + 0.1 * h.z,
        d = length(u - c - 0.5 - (h - 0.5) * 0.6) + 0.05 * (noise(q * 700.0) - 0.5);
      m.a = mix(m.a, vec3(0.34, 0.2, 0.06), h.y > 0.5 ? (1.0 - smoothstep(R * 0.55, R, d)) * (0.35 + 0.5 * h.x) : 0.0);
    }
    // 꼭지가 떨어진 자리
    if (q.x < -0.1) {
      float th = atan(q.z, q.y),
        d = length(q.yz) / 0.0105 + 0.1 * sin(th * 5.0 + 1.0) + 0.22 * (noise(q * 420.0) - 0.5),
        w = 1.0 - smoothstep(0.85, 1.1, d);
      m.a =
        mix(m.a, mix(vec3(0.15, 0.1, 0.045), vec3(0.36, 0.33, 0.14), noise(q * 380.0 + 4.0)), w * 0.92) *
        (1.0 - 0.4 * exp(-(d - 1.2) * (d - 1.2) * 30.0));
      m.r = mix(m.r, 0.85, w);
    }
    if (mz > 0.0) {
      // 큰 구멍 사이의 잔구멍: 기울기를 함께 구해 노멀만 바꾼다
      vec3 u = q * 470.0 + sd,
        c = floor(u - 0.5),
        G = vec3(0);
      float v = 0.0;
      for (int i = 0; i < 8; i++) {
        vec3 k = c + vec3(i & 1, (i >> 1) & 1, i >> 2),
          h = hash33(k + 7.0),
          d = u - k - 0.5 - (h - 0.5) * 0.8;
        float e = 0.04 + 0.2 * h.z,
          t = max(1.0 - dot(d, d) / e, 0.0),
          w = 0.3 + 0.7 * h.x;
        v += t * t * w;
        G += d * (t * w / e);
      }
      vec4 cs = LEMON_ROTATION[li];
      G.xy = vec2(cs.z * G.x - cs.w * G.y, cs.w * G.x + cs.z * G.y);
      G.xz = vec2(cs.x * G.x - cs.y * G.z, cs.y * G.x + cs.x * G.z);
      G -= n * dot(n, G);
      n = normalize(n - G * 0.11 * mz);
      m.a *= mix(vec3(1), vec3(0.88, 0.8, 0.52), min(v, 1.0) * 0.5 * mz);
    }
    // 구멍의 그늘: 해 쪽으로 몇 걸음 나가며 울퉁불퉁한 껍질에 가리는지 본다
    float sf = smoothstep(0.0017, 0.0006, footprint);
    if (sf > 0.0 && uSunColor.x > 0.0 && uPolygons == 0) {
      vec3 o = p + n * 0.00008;
      float l = max(dot(volumeNormal(p), uSunDirection), 0.0),
        S = 1.0,
        s = 0.0006;
      for (int i = 0; i < 4; i++) {
        S = min(S, 0.85 + (lemon(o + uSunDirection * s, li) * 1.25 - s * l * 0.9) / (s * 0.6));
        s *= 1.75;
      }
      peelShade = mix(1.0, smoothstep(0.0, 1.0, S), sf * smoothstep(-0.1, 0.15, l));
    }
    if (mz > 0.0) {
      vec3 b = abs(n);
      bool Y = b.y > max(b.x, b.z),
        X = !Y && b.x > b.z;
      vec2 u = Y ? p.xz : X ? p.zy : p.xy;
      vec4 d = microDetail(u, 3.0),
        e = microDetail(u.yx, 9.0);
      vec2 g = (d.xy + 0.7 * e.yx) * 0.26 * mz;
      n = normalize(n - (Y ? vec3(g.x, 0, g.y) : X ? vec3(0, g.y, g.x) : vec3(g, 0)));
      m.a *= 1.0 + mz * 0.22 * (d.z - 0.55 + 0.7 * (e.z - 0.55));
      m.r += mz * 0.1 * (d.z - 0.55);
    }
  } else if (id == 3) {
    m.a = vec3(0.86, 0.6, 0.27) * (0.85 + 0.2 * noise(p * vec3(20, 60, 20)));
    m.r = 0.2 + 0.12 * noise(p * 25.0);
    m.f = 1.0;
    if (mz > 0.0) {
      vec3 q = p - vec3(-0.63, 0, 0.14);
      vec4 d = microDetail(vec2(atan(q.z, q.x) * 0.08, p.y), 1.6);
      m.r = clamp(m.r + mz * 0.12 * (d.w - 0.3), 0.14, 0.5);
      m.a *= 1.0 + mz * 0.16 * (d.w - 0.3);
      n = normalize(n + vec3(0, (d.w - 0.3) * 0.03 * mz, 0));
    }
  }
  return m;
}
int steps;
uniform float uHitTolerance;
float traceSurface(vec3 o, vec3 d, float tm) {
  float t0 = texelFetch(uShellDepth, ivec2(gl_FragCoord.xy), 0).x;
  if (t0 <= 0.0 || t0 > tm) return -1.0;
  vec2 b = clipToBox(o, d);
  b.y = min(b.y, tm);
  if (b.x >= b.y) return -1.0;
  float t = max(b.x, t0 * 0.999 - 0.0005);
  for (int i = 0; i < 130; i++) {
    steps++;
    vec3 p = o + d * t;
    float h = volumeDistance(p);
    if (h < 0.018) {
      h = maskedDistance(p, nearbyObjects(p));
      if (
        h <
        (uHitTolerance * t + 0.00002) * (uHitTolerance > 0.0002 ? min(1.0 + 0.15 * float(max(i - 16, 0)), 3.0) : 1.0)
      ) {
        return t + h;
      }
    } else h -= 0.004;
    t += h;
    if (t > b.y) break;
  }
  return -1.0;
}
void main() {
  vec2 f = gl_FragCoord.xy;
  vec3 rd = cameraRay(f),
    ro = uCameraPosition;
  steps = 0;
  float t = 30.0;
  int id = -1;
  vec3 n = vec3(0, 0, 1),
    a = vec3(0);
  float r = 1.0;
  if (rd.y < 0.0) {
    t = -ro.y / rd.y;
    id = 11;
  }
  if (rd.z < 0.0) {
    float s = (-0.9 - ro.z) / rd.z;
    if (s < t) {
      t = s;
      id = 10;
    }
  }
  float s = uPolygons == 1 ? -1.0 : traceSurface(ro, rd, t),
    fp = 2.0 * uTanHalfFov.y / uResolution.y;
  vec4 g = texelFetch(uMeshDepth, ivec2(f), 0);
  if (g.w > 1.5 && g.x > 0.0 && g.x < t) {
    t = g.x;
    footprint = t * fp;
    vec3 p = ro + rd * t;
    id = objectAt(p);
    n = decodeNormal(g.yz);
    if (id == 2) n = surfaceNormal(p, 31, clamp(t * 0.00032, 0.0001, 0.0011));
    Material m = materialAt(id, p, n);
    a = mix(m.a, vec3(0.9, 0.25, 0.05), (g.w - 2.0) * 0.7);
    r = m.r;
  } else if (g.x > 0.0 && g.x < (s > 0.0 ? s : t)) {
    t = g.x;
    id = g.w < 0.0 ? 5 : 4;
    n = decodeNormal(g.yz);
    a = id == 5 ? vec3(0.2, 0.13, 0.08) : mix(vec3(0.085, 0.125, 0.045), vec3(0.27, 0.31, 0.17), g.w);
    r = 0.42;
    footprint = t * fp;
    float mz = smoothstep(0.0008, 0.00022, footprint);
    if (mz > 0.0) {
      vec3 p = ro + rd * t;
      a *=
        1.0 +
        mz *
          (id == 5
            ? 1.1 * (noise(p * vec3(700, 160, 700)) - 0.5) + 0.7 * (noise(p * 1900.0) - 0.5)
            : 0.16 * (noise(p * 1500.0) - 0.5) + 0.12 * (noise(p * 4200.0) - 0.5));
    }
  } else if (s > 0.0) {
    t = s;
    footprint = t * fp;
    vec3 p = ro + rd * t;
    int k = nearbyObjects(p);
    id = nearestObject(p, k);
    n = surfaceNormal(p, k, id == 2 ? clamp(t * 0.00032, 0.0001, 0.0011) : clamp(t * 0.0003, 0.00012, 0.0007));
    Material m = materialAt(id, p, n);
    a = m.a;
    r = m.r;
  } else if (id > 0) {
    vec3 p = ro + rd * t,
      dx = uCameraRight * (2.0 * uTanHalfFov.x / uResolution.x),
      dy = uCameraUp * (2.0 * uTanHalfFov.y / uResolution.y);
    float fw = t * dot(rd, uCameraForward);
    vec2 u, ux, uy;
    dx *= fw;
    dy *= fw;
    if (id == 10) {
      u = p.xy;
      vec2 k0 = rd.xy / min(rd.z, -0.01);
      ux = dx.xy - k0 * dx.z;
      uy = dy.xy - k0 * dy.z;
      const vec2 k = 1.0 / vec2(4.4, 2.6);
      vec4 c = textureGrad(uWallTexture, (u + vec2(2, 0)) * k, ux * k * uTextureSharpness, uy * k * uTextureSharpness);
      vec4 d = surfaceDetail(u, ux * uTextureSharpness, uy * uTextureSharpness);
      footprint = length(ux);
      float mz = smoothstep(0.0008, 0.00022, footprint);
      if (mz > 0.0) {
        const mat2 R = mat2(
           0.8,  0.6,
          -0.6,  0.8
        );
        vec4 e = microDetail(R * u + 0.37, 6.7);
        d.xy += e.xy * R * 0.75 * mz;
        d.z += (e.z - 0.55) * 0.7 * mz;
      }
      a = vec3(0.74, 0.685, 0.6) * (c.x + 0.3) * (0.74 + 0.52 * d.z);
      n.xy = (c.yz * 2.0 - 1.0) * 1.25 - d.xy * 0.95;
      n.z = sqrt(max(1.0 - dot(n.xy, n.xy), 0.1));
      r = 0.9;
    } else {
      u = p.xz;
      vec2 k0 = rd.xz / min(rd.y, -0.01);
      ux = dx.xz - k0 * dx.y;
      uy = dy.xz - k0 * dy.y;
      const vec2 k = 1.0 / vec2(4.4, 2.5);
      vec4 c = textureGrad(
        uTableTexture,
        (u + vec2(2, 0.9)) * k,
        ux * k * uTextureSharpness,
        uy * k * uTextureSharpness
      );
      if (uPatchReady == 1) blendPatch(c, u, ux, uy);
      a = mix(vec3(0.31, 0.175, 0.09), vec3(0.53, 0.34, 0.19), c.x) * c.w / 0.85;
      vec4 d = surfaceDetail(u, ux * uTextureSharpness, uy * uTextureSharpness);
      n.xz = vec2(0);
      float z = smoothstep(0.0008, 0.00022, length(ux));
      if (z > 0.0) {
        vec4 e = surfaceDetail(
          u * vec2(4.3, 6.1) + 0.21,
          ux * vec2(4.3, 6.1) * uTextureSharpness,
          uy * vec2(4.3, 6.1) * uTextureSharpness
        );
        d.w += (e.w - 0.3) * 0.62 * z;
        a *= 1.0 + z * 0.3 * (e.z - 0.55);
        n.xz -= e.xy * 0.16 * z;
      }
      a *= 1.27 - 0.85 * d.w;
      n.xz += c.yz * 2.0 - 1.0 - vec2(0, (d.w - 0.3) * 0.09);
      n.y = sqrt(max(1.0 - dot(n.xz, n.xz), 0.1));
      r = 0.31 + 0.2 * c.x + 0.22 * d.w;
    }
  }
  o0 = vec4(
    t - uDepthOrigin,
    encodeNormal(n),
    id < 0
      ? 20.0
      : float(id) + (id == 2 && uStepView == 0 ? peelShade * 0.98 : min(float(steps) / 80.0, 0.98))
  );
  o1 = vec4(sqrt(a), r);
}
