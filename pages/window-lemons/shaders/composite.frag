// 3단계. 햇빛과 그림자를 계산하고 간접광, 반사와 합친다. 알파에는 둘레에서 가장 가까운 깊이를 담는다.
out vec4 o;
uniform sampler2D uLight, uLightGeometry, uReflection;
uniform vec2 uSampleOffset;
uniform float uStill;
uniform int uView, uCompress;
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy);
  seedRandom(px);
  vec4 g = texelFetch(uGeometry, px, 0),
    b = texelFetch(uMaterial, px, 0);
  int id = int(g.w);
  vec3 n = decodeNormal(g.yz),
    A = b.xyz * b.xyz,
    rd = cameraRay(gl_FragCoord.xy),
    L;
  if (uView > 0) {
    vec3 c = n * 0.5 + 0.5;
    if (uView == 2) {
      float k = fract(g.w);
      c = mix(
        mix(vec3(0.02, 0.03, 0.12), vec3(0.75, 0.16, 0.3), smoothstep(0.0, 0.45, k)),
        vec3(1.0, 0.93, 0.55),
        smoothstep(0.4, 0.95, k)
      );
    }
    if (uView == 3)
      c =
        (id == 4 || id == 5
          ? vec3(0.95, 0.62, 0.08)
          : id < 10
            ? vec3(0.13, 0.42, 0.75)
            : vec3(0.42, 0.4, 0.37)) *
        (0.35 + 0.65 * max(dot(n, normalize(vec3(-0.6, 0.7, 0.7))), 0.0));
    o = vec4(c, g.x);
    return;
  }
  if (id == 20) L = roomLight(rd);
  else {
    float t = g.x + uDepthOrigin,
      r = b.w;
    vec3 p = uCameraPosition + rd * t;
    if (id == 10) p = uCameraPosition - rd * (uCameraPosition.z + 0.9) / rd.z;
    if (id == 11) p = uCameraPosition - rd * uCameraPosition.y / rd.y;
    vec3 gn = id == 10 ? vec3(0, 0, 1) : id == 11 ? vec3(0, 1, 0) : n,
      E = vec3(0);
    p += gn * (0.003 + (id < 4 ? max(-volumeDistance(p), 0.0) : 0.0));
    bool met = id == 3;
    float tr = id == 4 ? 0.55 : 0.0;
    float f0 =
        id == 10
          ? 0.0
          : id == 0
            ? mix(0.02, 0.05, step(r, 0.5))
            : id == 1
              ? 0.055
              : id == 2
                ? 0.045
                : id == 11
                  ? 0.035
                  : id < 6
                    ? 0.04
                    : 0.0,
      nv = max(dot(n, -rd), 0.02),
      F = met ? 1.0 : f0 > 0.0 ? f0 + (1.0 - f0) * pow(1.0 - nv, 5.0) * (1.0 - r) * (1.0 - r * 0.3) : 0.0;
    bool lf = id == 4 || id == 5,
      ez = !met && !lf && r > 0.25,
      low = F > 0.004 && !lf && (ez || uStill < 0.5);
    vec4 Q = vec4(0);
    if (!met || low) {
      vec2 u = (gl_FragCoord.xy - 0.5 - uSampleOffset) * 0.5;
      ivec2 i = ivec2(floor(u)),
        S = (ivec2(uResolution) + 1) / 2 - 1;
      vec2 f = fract(u);
      float w = 0.0;
      if (uStill < 0.5) {
        float h = fract(52.9829 * fract(dot(gl_FragCoord.xy + float(uFrame & 63) * 5.588, vec2(0.06711, 0.00584))));
        ivec2 c = clamp(i + ivec2(h < f.x ? 1 : 0, fract(h * 7.31 + 0.37) < f.y ? 1 : 0), ivec2(0), S);
        vec4 k = texelFetch(uLightGeometry, c, 0);
        if (
          abs(k.x - g.x) * 116.0 < 0.5 * uDepthOrigin &&
          dot(decodeNormal(k.yz), n) > 0.86 &&
          int(k.w) == 3 == met &&
          k.w < 19.0
        ) {
          w = 1.0;
          if (!met) E = texelFetch(uLight, c, 0).xyz;
          if (low) Q = texelFetch(uReflection, c, 0);
        }
      }
      if (w == 0.0)
        for (int k = 0; k < 4; k++) {
          ivec2 q = ivec2(k & 1, k >> 1),
            c = clamp(i + q, ivec2(0), S);
          vec4 h = texelFetch(uLightGeometry, c, 0);
          vec2 m = mix(1.0 - f, f, vec2(q));
          float z = (h.x - g.x) * 116.0 / uDepthOrigin,
            v = max(dot(decodeNormal(h.yz), n), 0.0);
          v *= v;
          v =
            (m.x * m.y + 0.02) *
            (v * v / (1.0 + z * z * 1.6) * (int(h.w) == 3 != met || h.w > 19.0 ? 0.0 : 1.0) + 1e-5);
          if (!met) E += texelFetch(uLight, c, 0).xyz * v;
          if (low) Q += texelFetch(uReflection, c, 0) * v;
          w += v;
        }
      E /= w;
      Q /= w;
    }
    L = A * (1.0 - F) * E;
    float nl = dot(n, uSunDirection);
    if (uSunColor.x > 0.0 && (nl > 0.0 || tr > 0.0 || id == 2) && (nl < 0.0 || dot(gn, uSunDirection) > 0.0)) {
      vec3 q = id == 4 || id == 5 ? p + uSunDirection * 0.012 : p;
      float v = 0.0,
        nd = max(nl, 0.0);
      bool mp = id > 9 && bakedSunlight(id, p, v);
      if (!mp) v = windowSunlight(q, uSunDirection, uSunRadius);
      if (id == 2) {
        vec3 ng = volumeNormal(p);
        float w = max(dot(ng, uSunDirection) + 0.32, 0.0) / 1.32;
        nd = w * w * mix(1.0, clamp(0.5 + nl / max(dot(ng, uSunDirection), 0.25) * 0.5, 0.55, 1.35), 0.85);
        q += ng * 0.013;
      }
      if (!mp && v > 0.0) v *= softShadow(q, uSunDirection);
      shadowNoise = uStill;
      if (!mp && v > 0.0)
        v *= leafShadow(
          q,
          14,
          uStill > 0.5
            ? random() * 6.283
            : fract(52.9829 * fract(dot(gl_FragCoord.xy + float(uFrame % 64) * 5.588, vec2(0.06711, 0.00584)))) * 6.283
        );
      if (v > 0.0) {
        vec3 k = met ? vec3(0) : A / PI * (1.0 - F) * nd;
        if (tr > 0.0) k += A * vec3(1.5, 1.7, 0.6) / PI * tr * max(-nl, 0.0);
        if (nl > 0.0 && f0 + float(met) > 0.0) {
          vec3 h = normalize(uSunDirection - rd);
          float nh = max(dot(n, h), 0.0),
            al = max(r * r, 0.03),
            q2 = nh * nh * (al * al - 1.0) + 1.0,
            D = al * al / (PI * q2 * q2),
            fh = met ? 1.0 : f0 + (1.0 - f0) * pow(1.0 - max(dot(h, uSunDirection), 0.0), 5.0);
          k += (met ? A : vec3(1)) * min(D * fh / (4.0 * max(nv, 0.15)), 25.0);
        }
        L += uSunColor * k * v;
      }
    }
    float pr = id == 11 && !ez ? mix(1.0, 0.4, uStill) : 1.0;
    if (F > 0.004 && (pr >= 1.0 || random() < pr)) {
      F /= pr;
      float al = r * r,
        js = ez ? 0.0 : uStill;
      vec2 u = random2();
      float c = sqrt((1.0 - u.x) / (1.0 + (al * al - 1.0) * u.x)),
        s = sqrt(max(0.0, 1.0 - c * c)) * js,
        a = u.y * 2.0 * PI;
      vec3 T = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0, 1, 0)) : cross(n, vec3(1, 0, 0))),
        d = reflect(rd, normalize(n * mix(1.0, c, js) + (T * cos(a) + cross(n, T) * sin(a)) * s)),
        q;
      if (dot(d, gn) < 0.0) d = reflect(d, gn);
      if (ez) q = Q.w > 0.002 ? Q.xyz / Q.w : roomLight(d);
      else if (lf || low || !traceBounce(p, d, q)) {
        q = roomLight(d);
        float w = windowSunlight(p, d, js > 0.0 ? 0.02 : al * 1.1);
        if (w > 0.0) q = mix(q, skyLight(p.y + d.y * (WINDOW_MIN.x - p.x) / d.x), w);
        if (low) q = q * (1.0 - Q.w) + Q.xyz;
      }
      L += (met ? A : vec3(1)) * F * min(q, vec3(14));
    }
  }
  if (any(isnan(L)) || any(isinf(L))) L = vec3(0);
  L = min(L, vec3(14));
  ivec2 Z = ivec2(uResolution) - 1;
  float zm = g.x;
  for (int k = 0; k < 4; k++)
    zm = min(zm, texelFetch(uGeometry, clamp(px + ivec2(k & 1, k >> 1) * 2 - 1, ivec2(0), Z), 0).x);
  if (uCompress == 1) L /= 1.0 + max(L.x, max(L.y, L.z));
  o = vec4(L * (1.0 + (random() - 0.5) * 0.0011), zm);
}
