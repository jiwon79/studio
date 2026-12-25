import * as THREE from 'three';
import { FLAP_GLSL, bodyLift, bodyPitch, flap } from './flap';
import type { Specimen } from './sequence';

export type Sheet = { halfSpan: number; xRange: number[]; yRange: number[]; body: number; pivot: number };

const PAPER = new THREE.Color(0xe2e0da).convertLinearToSRGB();
const FOV = 22;
const CENTRE = .24;        // the point of the body that stays in the middle of the screen
const CLOSER = .88;        // camera distance once the wings are foreshortened, relative to the flat view
const SHADOW_SIZE = 320;

/** All coordinates are in wing-span units: x across, y from head to abdomen. */
const vertex = /* glsl */`
  ${FLAP_GLSL}
  uniform mat4 uPose;
  uniform float uBody;
  uniform float uTail;
  uniform vec4 uShadow;    // offset x, offset y, distance behind, 1 when drawing the shadow
  attribute float part;    // 0 body, 1 wing, 2 antenna
  attribute float face;    // body shell: +1 upper, -1 lower
  varying vec2 vPoint;
  varying float vPart;
  varying float vFace;
  varying vec3 vNormal;

  void main() {
    vPoint = position.xy;
    vPart = part;
    vFace = face;
    float side = sign(position.x), back = clamp(position.y, 0., 1.2);
    vec3 p = vec3(position.x, -position.y, 0.), n = vec3(0., 0., 1.);

    if (part == 1.) {
      // Add up short segments, each at its own angle, so the wing bends without stretching.
      float span = abs(position.x) - uBody, x = 0., z = 0., angle = 0.;
      for (int i = 0; i < 8; i++) {
        angle = wingAngle((float(i) + .5) / 8. * span, back);
        x += cos(angle); z += sin(angle);
      }
      angle = wingAngle(span, back);
      p.x = side * (uBody + x * span / 8.);
      p.z = z * span / 8.;
      n = vec3(-side * sin(angle), 0., cos(angle));
    } else if (part == 0.) {
      float along = position.y / uTail, across = position.x / uBody;
      float girth = uBody * smoothstep(-.03, .1, position.y) * (1. - .4 * smoothstep(.3, 1., along)) * (1. - smoothstep(.9, 1.03, along));
      float round = sqrt(max(0., 1. - across * across));
      p.z = face * girth * round;
      n = normalize(vec3(across, 0., face * (round + .25)));
    } else {
      float reach = max(0., -position.y);
      p.z = .35 * reach * reach + .06 * reach;
    }

    vec4 view = modelViewMatrix * (uPose * vec4(p, 1.));
    if (uShadow.w > .5) {
      // Cast straight onto a sheet of paper behind the butterfly.
      float height = view.z - (modelViewMatrix * vec4(0., 0., 0., 1.)).z + uShadow.z;
      view.xy += uShadow.xy * height;
      view.z -= height;
    }
    vNormal = normalize(mat3(modelViewMatrix) * mat3(uPose) * n);
    gl_Position = projectionMatrix * view;
  }
`;

const fragment = /* glsl */`
  uniform sampler2D uMap;
  uniform vec4 uRange;     // x start, y start, width, height
  uniform vec2 uAntennae;
  uniform float uBody;
  uniform float uPivot;
  uniform vec4 uShadow;
  varying vec2 vPoint;
  varying float vPart;
  varying float vFace;
  varying vec3 vNormal;

  void main() {
    if (vPart > .5) {
      float line = vPoint.x < 0. ? uAntennae.x : uAntennae.y;
      bool antenna = vPoint.y < uPivot && atan(abs(vPoint.x) - uBody, uPivot - vPoint.y) < line;
      if (antenna != (vPart > 1.5)) discard;
    }
    bool upper = vPart < .5 ? vFace > 0. : gl_FrontFacing;
    vec2 uv = (vPoint - uRange.xy) / uRange.zw;
    uv.y = uv.y * .5 + (upper ? 0. : .5);
    vec4 ink = texture2D(uMap, uv);
    if (uShadow.w > .5) { gl_FragColor = vec4(ink.a); return; }
    if (ink.a < .02) discard;
    vec3 n = vNormal * (gl_FrontFacing || vPart < .5 ? 1. : -1.);
    // The photographs carry their own light; this only models the changing angle.
    float light = .8 + .3 * max(0., dot(n, normalize(vec3(-.25, .55, .8))));
    float glint = pow(max(0., dot(n, normalize(vec3(-.13, .3, 1.)))), 24.) * .05;
    gl_FragColor = vec4(ink.rgb * light + glint, ink.a);
  }
`;

const screenVertex = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const blurFragment = /* glsl */`
  uniform sampler2D uMap; uniform vec2 uStep; varying vec2 vUv;
  void main() {
    float sum = 0., weight = 0.;
    for (int i = -12; i <= 12; i++) {
      float w = exp(-float(i * i) / 60.);
      sum += texture2D(uMap, vUv + uStep * float(i)).r * w; weight += w;
    }
    gl_FragColor = vec4(sum / weight);
  }
`;
const paperFragment = /* glsl */`
  uniform sampler2D uMap; uniform vec3 uPaper; uniform float uStrength; varying vec2 vUv;
  float noise(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    float shade = texture2D(uMap, vUv).r * uStrength;
    float glow = 1. + .035 * (1. - 1.6 * distance(vUv, vec2(.5, .55)));
    vec3 colour = uPaper * glow * mix(vec3(1.), vec3(.52, .5, .47), shade);
    gl_FragColor = vec4(colour + (noise(gl_FragCoord.xy) - .5) / 255., 1.);
  }
`;

function grid(xs: [number, number, number], ys: [number, number, number], part: number, face: number) {
  const [x0, x1, columns] = xs, [y0, y1, rows] = ys;
  const position: number[] = [], index: number[] = [];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      position.push(x0 + (x1 - x0) * column / columns, y0 + (y1 - y0) * row / rows, 0);
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * (columns + 1) + column, b = a + columns + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1); // Upper side faces +z after y is flipped.
    }
  }
  const geometry = new THREE.BufferGeometry();
  const count = position.length / 3;
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(new Float32Array(count).fill(part), 1));
  geometry.setAttribute('face', new THREE.Float32BufferAttribute(new Float32Array(count).fill(face), 1));
  geometry.setIndex(index);
  return geometry;
}

export class Renderer {
  private gl: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private paper = new THREE.Scene();
  private blur = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(FOV, 1, .1, 60);
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private material: THREE.ShaderMaterial;
  private blurMaterial: THREE.ShaderMaterial;
  private paperMaterial: THREE.ShaderMaterial;
  private left: THREE.Mesh;
  private right: THREE.Mesh;
  private shadowTargets: THREE.WebGLRenderTarget[];
  private pose = new THREE.Matrix4();
  private euler = new THREE.Euler();
  private reach = [1, 1];
  readonly look = { shadow: .5, depth: .75 };

  constructor(canvas: HTMLCanvasElement, sheet: Sheet) {
    this.gl = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.gl.outputColorSpace = THREE.LinearSRGBColorSpace; // Shaders work directly in sRGB values.
    this.gl.autoClear = false;
    const [x0, x1] = sheet.xRange, [y0, y1] = sheet.yRange, { body, pivot } = sheet;
    this.material = new THREE.ShaderMaterial({
      vertexShader: vertex, fragmentShader: fragment, transparent: true, side: THREE.DoubleSide,
      uniforms: {
        uPhase: { value: 0 }, uStroke: { value: new THREE.Vector2() }, uLag: { value: new THREE.Vector2() },
        uPose: { value: this.pose }, uBody: { value: body }, uPivot: { value: pivot }, uTail: { value: .8 },
        uMap: { value: null }, uRange: { value: new THREE.Vector4(x0, y0, x1 - x0, y1 - y0) },
        uAntennae: { value: new THREE.Vector2() }, uShadow: { value: new THREE.Vector4(.1, -.34, .5, 0) },
      },
    });
    const add = (geometry: THREE.BufferGeometry, order: number) => {
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.frustumCulled = false; mesh.renderOrder = order;
      this.scene.add(mesh);
      return mesh;
    };
    this.left = add(grid([x0, -body, 28], [y0, y1, 26], 1, 0), 0);
    this.right = add(grid([body, x1, 28], [y0, y1, 26], 1, 0), 0);
    add(grid([-body, body, 14], [y0, y1, 90], 0, -1), 1);
    add(grid([-body, body, 14], [y0, y1, 90], 0, 1), 1);
    add(grid([-.8, -body, 6], [y0, pivot, 12], 2, 0), 1);
    add(grid([body, .8, 6], [y0, pivot, 12], 2, 0), 1);

    this.shadowTargets = [0, 1].map(() => new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, { depthBuffer: false }));
    const quad = (material: THREE.ShaderMaterial, scene: THREE.Scene) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
      mesh.frustumCulled = false; scene.add(mesh);
      return material;
    };
    const screen = { vertexShader: screenVertex, depthTest: false, depthWrite: false };
    this.blurMaterial = quad(new THREE.ShaderMaterial({ ...screen, fragmentShader: blurFragment, uniforms: { uMap: { value: null }, uStep: { value: new THREE.Vector2() } } }), this.blur);
    this.paperMaterial = quad(new THREE.ShaderMaterial({ ...screen, fragmentShader: paperFragment, uniforms: { uMap: { value: this.shadowTargets[0].texture }, uPaper: { value: PAPER }, uStrength: { value: .5 } } }), this.paper);
  }

  /** Returns how many screen pixels the open wings cover. */
  resize(width: number, height: number): number {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    this.gl.setPixelRatio(ratio);
    this.gl.setSize(width, height, false);
    this.camera.aspect = width / height;
    // Fit the whole insect when seen flat, or the wing span on a narrow screen.
    const visible = Math.max(2.06, 2.22 / this.camera.aspect);
    const nearest = Math.max(2.06 * CLOSER, 2.22 / this.camera.aspect);
    const distance = (size: number) => size / 2 / Math.tan(FOV * Math.PI / 360);
    this.reach = [distance(visible), distance(nearest)];
    this.camera.updateProjectionMatrix();
    return 2 * height / nearest * ratio;
  }

  texture(bitmap: ImageBitmap): THREE.Texture {
    const texture = new THREE.Texture(bitmap as unknown as HTMLImageElement);
    texture.flipY = false;
    texture.generateMipmaps = true;
    texture.minFilter = THREE.LinearMipmapLinearFilter;
    texture.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
    texture.needsUpdate = true;
    this.gl.initTexture(texture);
    return texture;
  }

  show(specimen: Specimen, texture: THREE.Texture) {
    const { uniforms } = this.material;
    uniforms.uMap.value = texture;
    uniforms.uTail.value = specimen.tail;
    uniforms.uAntennae.value.set(...specimen.antennae.map(THREE.MathUtils.degToRad));
  }

  draw(phase: number, tilt: number, swing: number) {
    const { uniforms } = this.material, radians = THREE.MathUtils.degToRad;
    uniforms.uPhase.value = phase;
    uniforms.uStroke.value.set(radians(flap.middle), radians(flap.swing));
    uniforms.uLag.value.set(flap.tipLag, flap.hindLag);
    this.euler.set(-radians(tilt) + bodyPitch(phase), radians(swing), 0, 'YXZ');
    // Wings rise more than they sink, so lower the hinge to keep the beat centred.
    this.pose.makeTranslation(0, .03 - .1 * Math.sin(radians(tilt)), 0)
      .multiply(new THREE.Matrix4().makeRotationFromEuler(this.euler))
      .multiply(new THREE.Matrix4().makeTranslation(0, CENTRE, bodyLift(phase)));

    // A tilted butterfly is shallow; come closer so its width fills a wide screen.
    const tilted = Math.sin(radians(tilt)) ** 2;
    this.camera.position.z = this.reach[0] + (this.reach[1] - this.reach[0]) * tilted;

    // Paint the farther wing first so soft edges blend over what is behind them.
    const tip = (x: number) => new THREE.Vector3(x, -.2, .35).applyMatrix4(this.pose).z;
    const leftFirst = tip(-.6) < tip(.6);
    this.left.renderOrder = leftFirst ? 0 : 2;
    this.right.renderOrder = leftFirst ? 2 : 0;

    const { gl, material, shadowTargets } = this;
    uniforms.uShadow.value.z = this.look.depth; uniforms.uShadow.value.w = 1;
    material.blending = THREE.CustomBlending; material.blendEquation = THREE.MaxEquation;
    material.blendSrc = material.blendDst = THREE.OneFactor; material.depthTest = false;
    gl.setRenderTarget(shadowTargets[0]); gl.setClearColor(0, 0); gl.clear(); gl.render(this.scene, this.camera);
    for (const [from, to, x, y] of [[0, 1, 1 / this.camera.aspect, 0], [1, 0, 0, 1]]) {
      this.blurMaterial.uniforms.uMap.value = shadowTargets[from].texture;
      this.blurMaterial.uniforms.uStep.value.set(x * .0055, y * .0055);
      gl.setRenderTarget(shadowTargets[to]); gl.render(this.blur, this.flat);
    }
    gl.setRenderTarget(null);
    uniforms.uShadow.value.w = 0;
    material.blending = THREE.NormalBlending; material.depthTest = true;
    this.paperMaterial.uniforms.uStrength.value = this.look.shadow;
    gl.clear(); gl.render(this.paper, this.flat); gl.render(this.scene, this.camera);
  }
}
