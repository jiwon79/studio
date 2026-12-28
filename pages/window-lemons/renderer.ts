import * as THREE from 'three';
import { createBranchGeometry, createObjectShell } from './geometry';
import { shaders } from './shaders';
import { HOME_POSE, POSE_KEYS, clamp, halton, homeTarget, placeCamera, type Camera, type Pose } from './view';

export const WEATHER = {
  afternoon: { sun: [34, 23, 11.5], sky: [1.9, 2.3, 3], room: [0.42, 0.33, 0.24], height: 0.5, radius: 0.0115, exposure: 1.08 },
  morning: { sun: [23, 21.5, 19.5], sky: [3.2, 3.8, 4.7], room: [0.4, 0.42, 0.45], height: 0.78, radius: 0.01, exposure: 1.08 },
  cloudy: { sun: [0, 0, 0], sky: [5, 5.5, 6.1], room: [0.36, 0.38, 0.4], height: 0.6, radius: 0.02, exposure: 1.25 },
} as const;
export type Weather = keyof typeof WEATHER;

/** 셰이더의 uView와 순서가 같다 */
export const VIEWS = ['final', 'normals', 'steps', 'sources'] as const;
export type View = (typeof VIEWS)[number];

export type SceneOptions = { weather: Weather; sun: number; view: View; polygons: boolean };

/** 멈춘 화면은 이만큼 모은 뒤 렌더링을 쉰다 */
const MAX_STILL_FRAMES = 420;
/**
 * 초점이나 렌즈가 바뀌는 동안 이어 쓰는 지난 화면의 양.
 * 한 프레임은 렌즈의 한 점에서만 찍으므로, 이보다 적으면 흐린 배경이 렌즈를 따라 떨린다.
 */
const REFOCUS_HISTORY = 36;
/** 멈춘 뒤 렌즈를 다 여는 데 걸리는 시간(초) */
const LENS_SECONDS = 0.7;
/** 이만큼 모은 뒤에는 흐림 없이 표본을 그대로 쌓는다 */
const FILTERED_FRAMES = 48;
/** 껍질을 물체보다 이만큼 부풀려 광선의 출발점으로 쓴다(m) */
const SHELL_OFFSET = 0.006;

const VOLUME_SIZE = [208, 96, 136] as const;
const SHADOW_SIZE = 2048;
const SUNLIGHT_SIZE = 2048;
const SUNLIGHT_TILES = { raw: 256, checked: 512 } as const;
const PATCH_SIZE = 1536;
const PATCH_TILES_PER_SIDE = 4;

const { NearestFilter, LinearFilter } = THREE;
const smoothstep = (t: number) => t * t * (3 - 2 * t);

type Uniforms = Record<string, THREE.IUniform>;
type Patch = { target: THREE.WebGLRenderTarget; x: number; z: number; half: number };
type InternalTargets = {
  branch: THREE.WebGLRenderTarget;
  shell: THREE.WebGLRenderTarget;
  /** [거리·노멀·물체, 색·거칠기] */
  geometry: THREE.WebGLRenderTarget;
  /** 각각 [간접광, 거리·노멀·물체, 반사]. 앞이 지난 프레임이다. */
  light: [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  filtered: THREE.WebGLRenderTarget;
  composite: THREE.WebGLRenderTarget;
};

const uniform = <T>(value: T) => ({ value });
const texture = () => uniform<THREE.Texture | null>(null);
const vector2 = () => uniform(new THREE.Vector2());
const vector3 = () => uniform(new THREE.Vector3());

function targetOptions(filter: THREE.MagnificationTextureFilter): THREE.RenderTargetOptions {
  return {
    type: THREE.HalfFloatType,
    format: THREE.RGBAFormat,
    minFilter: filter,
    magFilter: filter,
    depthBuffer: false,
    generateMipmaps: false,
  };
}

function limitTo(target: THREE.WebGLRenderTarget, x: number, y: number, width: number, height: number) {
  target.scissorTest = true;
  target.viewport.set(x, y, width, height);
  target.scissor.set(x, y, width, height);
}

const half = (size: number) => (size + 1) >> 1;

/**
 * 메시(올리브 가지)와 거리 함수(화병, 그릇, 레몬, 컵)를 한 G버퍼에 모아 함께 비춘다.
 *
 * 표면 찾기 → 간접광(절반 크기) → 합성 → 화면 해상도로 올리기 순서로 그린다.
 * 멈추면 매 프레임 어긋난 표본을 쌓아 정답에 다가가고, 움직이면 지난 화면을 옮겨 와 재사용한다.
 */
export class WindowLemonsRenderer {
  /** 카메라가 향해 가는 목표. 실제 카메라는 부드럽게 따라간다. */
  readonly pose: Pose = { ...HOME_POSE };
  readonly options: SceneOptions = { weather: 'afternoon', sun: 0.45, view: 'final', polygons: false };
  readonly triangleCount: number;

  moving = false;
  outputWidth = 0;
  outputHeight = 0;
  scale = 0.62;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly gl: WebGL2RenderingContext;
  private readonly anisotropy: number;
  private readonly surfaceSize: number;

  // ───────── 화면을 덮는 패스와 메시
  private readonly passCamera = new THREE.Camera();
  private readonly passScene = new THREE.Scene();
  private readonly passQuad = new THREE.Mesh<THREE.PlaneGeometry, THREE.Material>(new THREE.PlaneGeometry(2, 2));
  private readonly branchScene = new THREE.Scene();
  private readonly branch: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly shellScene = new THREE.Scene();
  private readonly shell: THREE.Mesh<THREE.BufferGeometry, THREE.RawShaderMaterial>;

  // ───────── 여러 셰이더가 함께 쓰는 유니폼
  private readonly camera = {
    uCameraPosition: vector3(),
    uCameraRight: vector3(),
    uCameraUp: vector3(),
    uCameraForward: vector3(),
    uTanHalfFov: vector2(),
    uLensOffset: vector2(),
    uJitter: vector2(),
    uResolution: vector2(),
    uFocusDistance: uniform(3),
  };
  private readonly sun = {
    uSunDirection: vector3(),
    uSunRight: vector3(),
    uSunUp: vector3(),
    uShadowCenter: uniform(new THREE.Vector3(-0.2, 1, -0.18)),
  };
  private readonly light = {
    ...this.sun,
    uSunColor: vector3(),
    uSkyColor: vector3(),
    uRoomColor: vector3(),
    uAmbientColor: vector3(),
    uSunRadius: uniform(0.012),
    /** 거리는 이 값을 뺀 차이로 저장해 half float의 정밀도를 아낀다 */
    uDepthOrigin: uniform(3),
    uFrame: uniform(0),
    uSdfVolume: texture(),
    uShadowMap: texture(),
    uGeometry: texture(),
    uMaterial: texture(),
    uSunlightMap: texture(),
    uSunlightReady: uniform(0),
  };

  // ───────── 패스
  private readonly branchMaterial = this.material(shaders.branch.vertex, shaders.branch.fragment, this.camera, true);
  private readonly shadowMaterial = this.material(shaders.leafShadow.vertex, shaders.leafShadow.fragment, this.sun, true);
  private readonly geometryUniforms = {
    ...this.camera,
    ...this.light,
    uMeshDepth: texture(),
    uShellDepth: texture(),
    uWallTexture: texture(),
    uTableTexture: texture(),
    uDetailTexture: texture(),
    uPatchTexture: texture(),
    uPatchRect: uniform(new THREE.Vector4()),
    uPatchReady: uniform(0),
    uTextureSharpness: uniform(0.8),
    uHitTolerance: uniform(0.00013),
    /** 물체 번호의 소수부에 레몬 구멍의 그늘 대신 광선의 걸음 수를 담는다 */
    uStepView: uniform(0),
    uPolygons: uniform(0),
  };
  private readonly lightUniforms = {
    ...this.camera,
    ...this.light,
    uHistoryLight: texture(),
    uHistoryGeometry: texture(),
    uHistoryReflection: texture(),
    uPrevPosition: vector3(),
    uPrevRight: vector3(),
    uPrevUp: vector3(),
    uPrevForward: vector3(),
    uPrevTanHalfFov: vector2(),
    uPrevLensOffset: vector2(),
    uPrevJitter: vector2(),
    uPrevResolution: vector2(),
    uPrevLightResolution: vector2(),
    uPrevSampleOffset: vector2(),
    uPrevFocusDistance: uniform(3),
    uPrevDepthOrigin: uniform(3),
    uSampleOffset: vector2(),
    uLightTextureSize: vector2(),
    uHistoryLimit: uniform(0),
    uReuseHistory: uniform(0),
  };
  private readonly filterUniforms = {
    uLight: texture(),
    uLightGeometry: texture(),
    uFrame: uniform(0),
    uDepthWeight: uniform(14),
    uLastPixel: vector2(),
  };
  private readonly compositeUniforms = {
    ...this.camera,
    ...this.light,
    uLight: texture(),
    uLightGeometry: texture(),
    uReflection: texture(),
    uSampleOffset: this.lightUniforms.uSampleOffset,
    uStill: uniform(0),
    uCompress: uniform(0),
    uView: uniform(0),
  };
  private readonly upsampleUniforms = {
    ...this.camera,
    uDepthOrigin: this.light.uDepthOrigin,
    uGeometry: this.light.uGeometry,
    uColor: texture(),
    uHistory: texture(),
    uExposure: texture(),
    uExposureScale: uniform(1),
    uOutputSize: vector2(),
    uHistoryLimit: uniform(0),
    uMoving: uniform(0),
    uSeed: uniform(0),
    uView: uniform(0),
    uPrevPosition: vector3(),
    uPrevRight: vector3(),
    uPrevUp: vector3(),
    uPrevForward: vector3(),
    uPrevTanHalfFov: vector2(),
    uReprojection: uniform(new THREE.Matrix3()),
    uReprojectionOffset: vector3(),
  };
  private readonly exposureUniforms = { uSource: texture(), uPrevious: texture(), uRate: uniform(1) };
  private readonly pickUniforms = { uSource: texture(), uPoint: vector2(), uResolution: this.camera.uResolution };

  private readonly geometryPass = this.pass(shaders.geometry, this.geometryUniforms);
  private readonly lightPass = this.pass(shaders.indirectLight, this.lightUniforms);
  private readonly filterPass = this.pass(shaders.filterLight, this.filterUniforms);
  private readonly compositePass = this.pass(shaders.composite, this.compositeUniforms);
  private readonly stillPass = this.pass(shaders.upsampleStill, this.upsampleUniforms);
  private readonly movingPass = this.pass(shaders.upsampleMoving, this.upsampleUniforms);
  private readonly exposurePass = this.pass(shaders.exposure, this.exposureUniforms);
  private readonly pickPass = this.pass(shaders.pickDepth, this.pickUniforms);

  // ───────── 크기가 고정된 렌더 타깃
  private readonly shadowMap = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, {
    ...targetOptions(NearestFilter),
    format: THREE.RedFormat,
    depthBuffer: true,
  });
  private readonly picked = new THREE.WebGLRenderTarget(1, 1, targetOptions(NearestFilter));
  private exposure = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, targetOptions(NearestFilter)));

  // ───────── 조각으로 나눠 프레임마다 조금씩 굽는 것
  private readonly sunlightRaw = new THREE.WebGLRenderTarget(SUNLIGHT_SIZE, SUNLIGHT_SIZE, {
    ...targetOptions(NearestFilter),
    type: THREE.UnsignedByteType,
    format: THREE.RedFormat,
  });
  private readonly sunlight = new THREE.WebGLRenderTarget(SUNLIGHT_SIZE, SUNLIGHT_SIZE, {
    ...targetOptions(LinearFilter),
    type: THREE.UnsignedByteType,
    format: THREE.RGFormat,
  });
  private readonly sunlightUniforms = {
    ...this.light,
    uSunlightMap: texture(),
    uSunlightRaw: texture(),
    uPass: uniform(0),
  };
  private readonly sunlightPass = this.pass(shaders.bakeSunlight, this.sunlightUniforms);
  private sunlightTile = -1;
  private sunlightDelay = 0;

  private readonly patchUniforms = {
    uWall: uniform(0),
    uSize: uniform(PATCH_SIZE),
    uOrigin: vector2(),
    uExtent: vector2(),
  };
  private readonly patchPass = this.pass(shaders.bakeSurface, this.patchUniforms);
  private patch: Patch | null = null;
  private sparePatch: Patch | null = null;
  private patchReady = false;
  private patchTile = -1;

  // ───────── 화면 크기에 따라 다시 만드는 렌더 타깃
  private internal: InternalTargets | null = null;
  /** 각각 [선형 색과 쌓인 양, 화면 색]. 앞이 지난 프레임이다. */
  private output: THREE.WebGLRenderTarget[] = [];
  private capacity = 0;
  private width = 0;
  private height = 0;

  // ───────── 프레임 사이에 이어지는 상태
  private readonly current: Pose = { ...HOME_POSE };
  private readonly focus = new THREE.Vector3();
  private readonly focusTarget = new THREE.Vector3();
  private readonly previousResolution = new THREE.Vector2(2, 2);
  private frame = 0;
  private stillFrames = 0;
  /** 렌즈를 연 정도(0–1). 표본이 아직 적을 때 활짝 열면 배경이 덜컥 움직인다. */
  private lensOpening = 0;
  private lightHistory = 0;
  /** 흐림 없이 표본을 쌓는 동안 true. 이때는 마지막 간접광을 덮어쓰지 않아서 다시 움직일 때 이어 쓸 수 있다. */
  private keepingLight = false;
  private outputHistory = 0;
  private exposureRate = 1;
  private lightChanged = true;
  /** 지금 화면의 해 위치. options.sun까지 미끄러지듯 따라간다. */
  private sunPosition = this.options.sun;

  constructor(canvas: HTMLCanvasElement, options: { touch: boolean }) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.autoClear = false;
    this.renderer.setPixelRatio(1);
    this.gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.gl.getExtension('EXT_color_buffer_float');
    this.gl.getExtension('EXT_color_buffer_half_float');
    this.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    this.surfaceSize = options.touch ? 2048 : 4096;

    this.passQuad.frustumCulled = false;
    this.passScene.add(this.passQuad);
    this.branch = new THREE.Mesh(createBranchGeometry(), this.branchMaterial);
    this.branch.frustumCulled = false;
    this.branchScene.add(this.branch);

    this.bakeVolume();
    this.bakeSurfaces();
    const shell = this.snapShell();
    this.triangleCount = shell.attributes.position.count / 3;
    this.shell = new THREE.Mesh(
      shell,
      this.material(shaders.shell.vertex, shaders.shell.fragment, { ...this.camera, uInflate: uniform(0) }, true),
    );
    this.shell.frustumCulled = false;
    this.shellScene.add(this.shell);

    this.light.uSunlightMap.value = this.sunlight.texture;
    this.light.uShadowMap.value = this.shadowMap.texture;
  }

  get aspect() {
    return this.outputWidth / this.outputHeight;
  }

  /** 빛이 바뀌어 다음 프레임에 그림자를 다시 그려야 하는가 */
  get relighting() {
    return this.lightChanged || this.sunPosition !== this.options.sun;
  }

  /** 화면에 그리는 픽셀 수. 내부 해상도는 setScale로 따로 고른다. */
  resize(width: number, height: number) {
    this.outputWidth = width;
    this.outputHeight = height;
    this.renderer.setSize(width, height, false);
    this.output.forEach(target => target.dispose());
    this.output = [0, 1].map(() => {
      const target = this.multipleTargets(width, height, 2);
      target.textures[0].minFilter = target.textures[0].magFilter = LinearFilter;
      target.textures[1].type = THREE.UnsignedByteType;
      return target;
    });
    this.upsampleUniforms.uOutputSize.value.set(width, height);
    if (this.frame === 0) this.focusOn(homeTarget(this.aspect), true);
    this.allocate(Math.max(this.capacity, 0.8));
    this.applyScale(this.scale);
    this.restart();
  }

  /** 버퍼를 새로 잡았으면 true. 움직이는 동안에는 이미 잡아 둔 크기 안에서만 바꾼다. */
  setScale(scale: number, canGrow: boolean): boolean {
    const grow = canGrow && scale > this.capacity;
    if (grow) this.allocate(1);
    if (grow || Math.abs(scale - this.scale) > 0.004) this.applyScale(scale);
    return grow;
  }

  /** 빛이나 보기가 바뀌었을 때 부른다. keepLight만큼은 지난 간접광을 이어 써서 덜 깜빡인다. */
  restart(keepLight = 0) {
    this.stillFrames = 0;
    this.outputHistory = 0;
    this.lightHistory = Math.min(this.lightHistory, keepLight);
    this.lightChanged = true;
  }

  focusOn(point: THREE.Vector3, immediately = false) {
    this.focusTarget.copy(point);
    if (immediately) this.focus.copy(point);
  }

  /** 화면의 한 점(0–1, 왼쪽 위가 원점) 아래에 있는 표면의 위치 */
  pick(x: number, y: number): THREE.Vector3 | null {
    if (!this.internal) return null;
    this.pickUniforms.uSource.value = this.internal.geometry.textures[0];
    this.pickUniforms.uPoint.value.set(x, 1 - y);
    this.run(this.pickPass, this.picked);
    const pixel = new Uint16Array(4);
    this.renderer.readRenderTargetPixels(this.picked, 0, 0, 1, 1, pixel);
    const distance = THREE.DataUtils.fromHalfFloat(pixel[0]) + this.light.uDepthOrigin.value;
    if (!(distance > 0.02 && distance < 20)) return null;
    const camera = placeCamera(this.current, this.aspect);
    const direction = camera.forward.clone()
      .addScaledVector(camera.right, (x * 2 - 1) * camera.tanX)
      .addScaledVector(camera.up, (1 - y * 2) * camera.tanY)
      .normalize();
    return camera.position.clone().addScaledVector(direction, distance);
  }

  /** 한 프레임을 그린다. 더 모을 것이 없어 쉬었으면 false. */
  draw(seconds: number): boolean {
    const { internal, options } = this;
    if (!internal) return false;
    const follow = 1 - Math.exp(-seconds * 9);
    const camera = this.follow(follow);
    this.followFocus(follow, camera);
    this.followSun(follow);
    if (this.lightChanged) {
      this.updateLight();
      this.lightChanged = false;
    }
    const final = options.view === 'final';
    const baking = final && this.continueBaking(camera);
    if (this.stillFrames >= MAX_STILL_FRAMES && !this.moving && !baking) return false;

    const { moving } = this;
    /** 표본을 흩지 않고 초점 흐림도 없는 한 장 */
    const sharp = moving || !final || this.stillFrames === 0;
    this.keepPreviousCamera();
    this.frame++;
    this.lensOpening = sharp ? 0 : Math.min(1, this.lensOpening + seconds / LENS_SECONDS);
    this.updateCamera(camera, final);

    this.drawGeometry(internal);
    if (final) this.drawIndirectLight(internal, camera, sharp);

    const composite = this.compositeUniforms;
    composite.uStill.value = sharp ? 0 : 1;
    composite.uCompress.value = moving && final ? 1 : 0;
    composite.uView.value = VIEWS.indexOf(options.view);
    this.run(this.compositePass, internal.composite);

    this.drawOutput(internal, camera, final);
    if (final) this.adaptExposure(seconds);
    this.present();
    return true;
  }

  // ───────────────────────── 카메라

  private follow(amount: number): Camera {
    let changed = false;
    // 이만큼 남으면 한 번에 붙인다. 가까이서는 각도가 조금만 달라져도 배경이 크게 움직인다.
    const tolerance = 0.0004 * this.current.zoom;
    for (const key of POSE_KEYS) {
      const difference = this.pose[key] - this.current[key];
      if (Math.abs(difference) > tolerance) this.current[key] += difference * amount;
      else if (difference) this.current[key] = this.pose[key];
      else continue;
      changed = true;
    }
    const wasMoving = this.moving;
    this.moving = changed;
    if (changed) {
      this.stillFrames = 0;
      this.outputHistory = Math.min(this.outputHistory, 4);
    } else if (wasMoving) {
      this.stillFrames = 10;
      this.outputHistory = 4;
    }
    return placeCamera(this.current, this.aspect);
  }

  private followFocus(amount: number, camera: Camera) {
    const gap = this.focus.distanceTo(this.focusTarget);
    if (gap > 1e-7) {
      if (gap < 0.0006 * camera.distance) this.focus.copy(this.focusTarget);
      else this.focus.lerp(this.focusTarget, amount);
      this.stillFrames = Math.min(this.stillFrames, 10);
      this.outputHistory = Math.min(this.outputHistory, REFOCUS_HISTORY);
    }
  }

  /** 슬라이더는 값이 끊겨서 들어오므로 그대로 쓰면 그림자가 한 칸씩 튄다. */
  private followSun(amount: number) {
    const gap = this.options.sun - this.sunPosition;
    if (gap === 0) return;
    this.sunPosition = Math.abs(gap) < 0.0005 ? this.options.sun : this.sunPosition + gap * amount;
    this.restart(6);
  }

  /** 마지막으로 남긴 간접광이 어느 카메라에서 나온 것인지 기억한다. */
  private keepPreviousCamera() {
    const { camera, lightUniforms: previous } = this;
    if (!this.keepingLight) {
      previous.uPrevPosition.value.copy(camera.uCameraPosition.value);
      previous.uPrevRight.value.copy(camera.uCameraRight.value);
      previous.uPrevUp.value.copy(camera.uCameraUp.value);
      previous.uPrevForward.value.copy(camera.uCameraForward.value);
      previous.uPrevTanHalfFov.value.copy(camera.uTanHalfFov.value);
      previous.uPrevLensOffset.value.copy(camera.uLensOffset.value);
      previous.uPrevJitter.value.copy(camera.uJitter.value);
      previous.uPrevFocusDistance.value = camera.uFocusDistance.value;
      previous.uPrevDepthOrigin.value = this.light.uDepthOrigin.value;
      previous.uPrevResolution.value.copy(this.previousResolution);
      previous.uPrevLightResolution.value.set(half(this.previousResolution.x), half(this.previousResolution.y));
      previous.uPrevSampleOffset.value.copy(previous.uSampleOffset.value);
    }
    this.previousResolution.set(this.width, this.height);
  }

  private updateCamera(view: Camera, jitter: boolean) {
    const { camera, light } = this;
    const index = (this.frame % 4096) + 1;
    const aperture = 0.013 * smoothstep(this.lensOpening) * Math.min(1, Math.pow(view.distance / 2.9, 1.15));
    const angle = halton(index, 2) * 6.2832;
    const radius = Math.sqrt(halton(index, 3)) * aperture;
    const lens = camera.uLensOffset.value.set(Math.cos(angle) * radius, Math.sin(angle) * radius);
    camera.uJitter.value.set(jitter ? halton(index, 5) - 0.5 : 0, jitter ? halton(index, 7) - 0.5 : 0);
    camera.uCameraPosition.value.copy(view.position).addScaledVector(view.right, lens.x).addScaledVector(view.up, lens.y);
    camera.uCameraRight.value.copy(view.right);
    camera.uCameraUp.value.copy(view.up);
    camera.uCameraForward.value.copy(view.forward);
    camera.uTanHalfFov.value.set(view.tanX, view.tanY);
    camera.uFocusDistance.value = Math.max(0.05, this.focus.clone().sub(view.position).dot(view.forward));
    light.uDepthOrigin.value = view.distance;
    light.uFrame.value = this.frame;
  }

  // ───────────────────────── 빛

  private updateLight() {
    const { sun, light, renderer, gl } = this;
    const weather = WEATHER[this.options.weather];
    const direction = sun.uSunDirection.value.set(-1, weather.height, 0.5 + 0.85 * this.sunPosition).normalize();
    sun.uSunRight.value.set(0, 1, 0).cross(direction).normalize();
    sun.uSunUp.value.crossVectors(direction, sun.uSunRight.value);
    light.uSunColor.value.fromArray(weather.sun);
    light.uSkyColor.value.fromArray(weather.sky);
    light.uRoomColor.value.fromArray(weather.room);
    light.uAmbientColor.value.copy(light.uRoomColor.value).multiplyScalar(0.62)
      .addScaledVector(light.uSunColor.value, 0.0075)
      .addScaledVector(light.uSkyColor.value, 0.012);
    light.uSunRadius.value = weather.radius;
    this.upsampleUniforms.uExposureScale.value = 0.3 * weather.exposure;

    light.uSunlightReady.value = 0;
    this.sunlightTile = weather.sun[0] > 0 ? 0 : -1;
    this.sunlightDelay = 9;

    this.branch.material = this.shadowMaterial;
    renderer.setRenderTarget(this.shadowMap);
    renderer.setClearColor(0x000000, 1);
    gl.clearColor(-100, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    renderer.render(this.branchScene, this.passCamera);
  }

  private continueBaking(camera: Camera): boolean {
    const sunlight = this.bakeSunlightTile();
    if (sunlight) this.bakeSunlightTile();
    return this.bakePatchTile(camera) || sunlight;
  }

  /** 해가 멈춘 뒤에만 벽과 상판의 햇빛 지도를 굽는다. 그동안은 픽셀마다 직접 계산한다. */
  private bakeSunlightTile(): boolean {
    if (this.sunlightDelay > 0) {
      this.sunlightDelay--;
      return true;
    }
    if (this.sunlightTile < 0) return false;
    const rawTiles = (SUNLIGHT_SIZE / SUNLIGHT_TILES.raw) ** 2;
    const checkedTiles = (SUNLIGHT_SIZE / SUNLIGHT_TILES.checked) ** 2;
    const checking = this.sunlightTile >= rawTiles;
    const size = checking ? SUNLIGHT_TILES.checked : SUNLIGHT_TILES.raw;
    const tile = checking ? this.sunlightTile - rawTiles : this.sunlightTile;
    const columns = SUNLIGHT_SIZE / size;
    const target = checking ? this.sunlight : this.sunlightRaw;
    this.sunlightUniforms.uPass.value = checking ? 1 : 0;
    this.sunlightUniforms.uSunlightRaw.value = checking ? this.sunlightRaw.texture : null;
    limitTo(target, (tile % columns) * size, Math.floor(tile / columns) * size, size, size);
    this.run(this.sunlightPass, target);
    if (++this.sunlightTile === rawTiles + checkedTiles) {
      this.sunlightTile = -1;
      this.light.uSunlightReady.value = 1;
    }
    return true;
  }

  /** 상판에 가까이 가면 보고 있는 자리의 나뭇결만 촘촘하게 다시 굽는다. */
  private bakePatchTile(camera: Camera): boolean {
    if (this.patchTile < 0) {
      const size = camera.distance * camera.tanX * 2.4;
      if (size > 0.62) {
        this.patchReady = false;
        this.geometryUniforms.uPatchReady.value = 0;
        return false;
      }
      if (this.focus.z < -0.88) return false;
      const x = this.focus.x - camera.forward.x * size * 0.25;
      const z = this.focus.z - camera.forward.z * size * 0.25;
      if (this.patch && this.patchReady) {
        const ratio = size / this.patch.half;
        const slack = 0.3 * this.patch.half;
        if (ratio < 1.5 && ratio > 0.62 && Math.abs(x - this.patch.x) < slack && Math.abs(z - this.patch.z) < slack) return false;
      }
      this.sparePatch = { target: this.sparePatch?.target ?? this.patchTarget(), x, z, half: size };
      this.patchUniforms.uOrigin.value.set(x - size, z - size);
      this.patchUniforms.uExtent.value.set(2 * size, 2 * size);
      this.patchTile = 0;
    }

    const next = this.sparePatch!;
    const size = PATCH_SIZE / PATCH_TILES_PER_SIDE;
    const lastTile = PATCH_TILES_PER_SIDE ** 2 - 1;
    limitTo(next.target, (this.patchTile % PATCH_TILES_PER_SIDE) * size, Math.floor(this.patchTile / PATCH_TILES_PER_SIDE) * size, size, size);
    next.target.texture.generateMipmaps = this.patchTile === lastTile;
    this.run(this.patchPass, next.target);
    if (this.patchTile++ === lastTile) {
      this.patchTile = -1;
      this.sparePatch = this.patch;
      this.patch = next;
      this.patchReady = true;
      this.geometryUniforms.uPatchTexture.value = next.target.texture;
      this.geometryUniforms.uPatchRect.value.set(next.x, next.z, next.half, next.half);
      this.geometryUniforms.uPatchReady.value = 1;
      this.stillFrames = Math.min(this.stillFrames, 14);
      this.outputHistory = Math.min(this.outputHistory, REFOCUS_HISTORY);
    }
    return true;
  }

  // ───────────────────────── 그리기

  private drawGeometry(internal: InternalTargets) {
    const { renderer, geometryUniforms, light } = this;
    const { polygons } = this.options;
    geometryUniforms.uStepView.value = this.options.view === 'steps' ? 1 : 0;
    geometryUniforms.uHitTolerance.value = this.moving ? 0.0003 : 0.00013;
    geometryUniforms.uTextureSharpness.value = this.moving ? Math.max(0.72, this.scale) : Math.max(0.5, this.scale * 0.9);

    this.branch.material = this.branchMaterial;
    renderer.setClearColor(0, 0);
    renderer.setRenderTarget(internal.branch);
    renderer.clear();
    renderer.render(this.branchScene, this.passCamera);
    this.shell.material.uniforms.uInflate.value = polygons ? 0 : SHELL_OFFSET;
    if (!polygons) {
      renderer.setRenderTarget(internal.shell);
      renderer.clear();
    }
    renderer.render(this.shellScene, this.passCamera);

    geometryUniforms.uPolygons.value = polygons ? 1 : 0;
    geometryUniforms.uMeshDepth.value = internal.branch.texture;
    geometryUniforms.uShellDepth.value = internal.shell.texture;
    light.uGeometry.value = null;
    light.uMaterial.value = null;
    this.run(this.geometryPass, internal.geometry);
    light.uGeometry.value = internal.geometry.textures[0];
    light.uMaterial.value = internal.geometry.textures[1];
  }

  private drawIndirectLight(internal: InternalTargets, camera: Camera, sharp: boolean) {
    const { lightUniforms, filterUniforms, compositeUniforms, frame } = this;
    const unfiltered = this.stillFrames > FILTERED_FRAMES;
    const [previous, next] = internal.light;
    lightUniforms.uHistoryLight.value = previous.textures[0];
    lightUniforms.uHistoryGeometry.value = previous.textures[1];
    lightUniforms.uHistoryReflection.value = previous.textures[2];
    lightUniforms.uHistoryLimit.value = unfiltered ? 0 : this.lightHistory;
    lightUniforms.uSampleOffset.value.set(sharp ? 0 : frame & 1, sharp ? 0 : (frame >> 1) & 1);
    lightUniforms.uReuseHistory.value = this.moving ? 1 : 0;
    this.run(this.lightPass, next);
    this.keepingLight = unfiltered;

    if (!unfiltered) {
      internal.light = [next, previous];
      this.lightHistory = Math.min(this.lightHistory + 1, 40);
      filterUniforms.uLight.value = next.textures[0];
      filterUniforms.uLightGeometry.value = next.textures[1];
      filterUniforms.uFrame.value = frame % 64;
      filterUniforms.uDepthWeight.value = 41 / camera.distance;
      this.run(this.filterPass, internal.filtered);
    }
    compositeUniforms.uLight.value = unfiltered ? next.textures[0] : internal.filtered.texture;
    compositeUniforms.uLightGeometry.value = next.textures[1];
    compositeUniforms.uReflection.value = next.textures[2];
  }

  private drawOutput(internal: InternalTargets, camera: Camera, final: boolean) {
    const { upsampleUniforms: uniforms, moving } = this;
    const [previous, next] = this.output;
    uniforms.uColor.value = internal.composite.texture;
    uniforms.uHistory.value = previous.textures[0];
    uniforms.uExposure.value = this.exposure[0].texture;
    uniforms.uView.value = VIEWS.indexOf(this.options.view);
    uniforms.uHistoryLimit.value = final ? this.outputHistory : 0;
    uniforms.uMoving.value = moving ? 1 : 0;
    uniforms.uSeed.value = this.frame % 97;
    this.updateReprojection(camera);
    this.run(moving && final ? this.movingPass : this.stillPass, next);
    this.output = [next, previous];
    this.stillFrames++;
    this.outputHistory = moving ? 4 : clamp(this.outputHistory + 1, 1, this.lensOpening < 1 ? REFOCUS_HISTORY : 160);

    uniforms.uPrevPosition.value.copy(camera.position);
    uniforms.uPrevRight.value.copy(camera.right);
    uniforms.uPrevUp.value.copy(camera.up);
    uniforms.uPrevForward.value.copy(camera.forward);
    uniforms.uPrevTanHalfFov.value.set(camera.tanX, camera.tanY);
  }

  /** 지금 카메라의 광선을 지난 화면의 좌표로 옮기는 행렬 */
  private updateReprojection(camera: Camera) {
    const uniforms = this.upsampleUniforms;
    const right = uniforms.uPrevRight.value;
    const up = uniforms.uPrevUp.value;
    const forward = uniforms.uPrevForward.value;
    const tanX = uniforms.uPrevTanHalfFov.value.x || 1;
    const tanY = uniforms.uPrevTanHalfFov.value.y || 1;
    const offset = camera.position.clone().sub(uniforms.uPrevPosition.value);
    uniforms.uReprojection.value.set(
      camera.right.dot(right) / tanX, camera.up.dot(right) / tanX, camera.forward.dot(right) / tanX,
      camera.right.dot(up) / tanY, camera.up.dot(up) / tanY, camera.forward.dot(up) / tanY,
      camera.right.dot(forward), camera.up.dot(forward), camera.forward.dot(forward),
    );
    uniforms.uReprojectionOffset.value.set(offset.dot(right) / tanX, offset.dot(up) / tanY, offset.dot(forward));
  }

  private adaptExposure(seconds: number) {
    const [previous, next] = this.exposure;
    this.exposureUniforms.uSource.value = this.output[0].textures[0];
    this.exposureUniforms.uPrevious.value = previous.texture;
    this.exposureUniforms.uRate.value = this.exposureRate;
    this.exposureRate = 1 - Math.exp(-seconds * 2.2);
    this.run(this.exposurePass, next);
    this.exposure = [next, previous];
  }

  /** 업샘플 패스가 함께 만든 화면 색을 캔버스로 복사한다. */
  private present() {
    const { renderer, gl, outputWidth, outputHeight } = this;
    const { state } = renderer;
    const { __webglFramebuffer: framebuffer } = renderer.properties.get(this.output[0]) as { __webglFramebuffer: WebGLFramebuffer };
    renderer.setRenderTarget(null);
    state.setScissorTest(false);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, framebuffer);
    state.bindFramebuffer(gl.DRAW_FRAMEBUFFER, null);
    gl.readBuffer(gl.COLOR_ATTACHMENT1);
    gl.blitFramebuffer(0, 0, outputWidth, outputHeight, 0, 0, outputWidth, outputHeight, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.readBuffer(gl.COLOR_ATTACHMENT0);
    state.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
  }

  // ───────────────────────── 시작할 때 한 번 굽는 것

  private bakeVolume() {
    const [width, height, depth] = VOLUME_SIZE;
    const target = new THREE.WebGL3DRenderTarget(width, height, depth, { depthBuffer: false });
    const volume = target.texture;
    volume.format = THREE.RGFormat;
    volume.type = THREE.HalfFloatType;
    volume.minFilter = volume.magFilter = LinearFilter;
    volume.generateMipmaps = false;
    const slice = uniform(0);
    const pass = this.pass(shaders.bakeVolume, {
      uSlice: slice,
      uVolumeSize: uniform(new THREE.Vector3(width, height, depth)),
    });
    this.passQuad.material = pass;
    for (let z = 0; z < depth; z++) {
      slice.value = z + 0.5;
      this.renderer.setRenderTarget(target, z);
      this.renderer.render(this.passScene, this.passCamera);
    }
    this.light.uSdfVolume.value = volume;
    pass.dispose();
  }

  private bakeSurfaces() {
    const bake = (size: number, fragment: string, uniforms: Uniforms) => {
      const target = new THREE.WebGLRenderTarget(size, size, {
        depthBuffer: false,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: LinearFilter,
        wrapS: THREE.MirroredRepeatWrapping,
        wrapT: THREE.MirroredRepeatWrapping,
        anisotropy: this.anisotropy,
      });
      const pass = this.pass(fragment, uniforms);
      this.run(pass, target);
      pass.dispose();
      return target.texture;
    };
    const surface = (wall: boolean) => bake(this.surfaceSize, shaders.bakeSurface, {
      uWall: uniform(wall ? 1 : 0),
      uSize: uniform(this.surfaceSize),
      uOrigin: uniform(new THREE.Vector2(-2, wall ? 0 : -0.9)),
      uExtent: uniform(new THREE.Vector2(4.4, wall ? 2.6 : 2.5)),
    });
    this.geometryUniforms.uDetailTexture.value = bake(1024, shaders.bakeDetail, {});
    this.geometryUniforms.uWallTexture.value = surface(true);
    this.geometryUniforms.uTableTexture.value = surface(false);
  }

  /** 대강 잡은 껍질의 꼭짓점을 거리 함수의 표면으로 끌어다 붙이고 노멀을 읽어 온다. */
  private snapShell(): THREE.BufferGeometry {
    const { positions, objects } = createObjectShell();
    const count = objects.length;
    const width = 256;
    const height = Math.ceil(count / width);
    const data = new Float32Array(width * height * 4);
    for (let i = 0; i < count; i++) data.set([positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2], objects[i]], i * 4);
    const points = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.FloatType);
    points.needsUpdate = true;

    const output = uniform(0);
    const pass = this.pass(shaders.snapShell, { uPoints: uniform(points), uOutput: output });
    const target = new THREE.WebGLRenderTarget(width, height, targetOptions(NearestFilter));
    const pixels = new Uint16Array(width * height * 4);
    const read = (kind: 'offset' | 'normal') => {
      output.value = kind === 'normal' ? 1 : 0;
      this.run(pass, target);
      this.renderer.readRenderTargetPixels(target, 0, 0, width, height, pixels);
      const result = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        for (let axis = 0; axis < 3; axis++) {
          const base = kind === 'offset' ? positions[i * 3 + axis] : 0;
          result[i * 3 + axis] = base + THREE.DataUtils.fromHalfFloat(pixels[i * 4 + axis]);
        }
      }
      return result;
    };
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(read('offset'), 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(read('normal'), 3));
    points.dispose();
    target.dispose();
    pass.dispose();
    return geometry;
  }

  // ───────────────────────── 렌더 타깃과 패스

  /** 내부 버퍼는 넉넉히 한 번만 잡는다. 해상도를 바꿀 때는 그중 쓰는 넓이만 바꿔 끊김이 없다. */
  private allocate(capacity: number) {
    this.capacity = capacity;
    if (this.internal) {
      const { light, ...targets } = this.internal;
      [...Object.values(targets), ...light].forEach(target => target.dispose());
    }
    const width = Math.max(2, Math.ceil(this.outputWidth * capacity));
    const height = Math.max(2, Math.ceil(this.outputHeight * capacity));
    const nearest = targetOptions(NearestFilter);
    const geometry = this.multipleTargets(width, height, 2);
    geometry.textures[1].type = THREE.UnsignedByteType;
    const light = () => {
      const target = this.multipleTargets(half(width), half(height), 3);
      for (const filtered of [target.textures[0], target.textures[2]]) filtered.minFilter = filtered.magFilter = LinearFilter;
      return target;
    };
    this.internal = {
      branch: new THREE.WebGLRenderTarget(width, height, { ...nearest, depthBuffer: true }),
      shell: new THREE.WebGLRenderTarget(width, height, { ...nearest, format: THREE.RedFormat, depthBuffer: true }),
      geometry,
      light: [light(), light()],
      filtered: new THREE.WebGLRenderTarget(half(width), half(height), nearest),
      composite: new THREE.WebGLRenderTarget(width, height, nearest),
    };
    this.lightUniforms.uLightTextureSize.value.set(half(width), half(height));
    this.lightHistory = 0;
  }

  private applyScale(scale: number) {
    this.scale = Math.min(scale, this.capacity);
    this.width = Math.max(2, Math.round(this.outputWidth * this.scale));
    this.height = Math.max(2, Math.round(this.outputHeight * this.scale));
    const { branch, shell, geometry, composite, light, filtered } = this.internal!;
    for (const target of [branch, shell, geometry, composite]) limitTo(target, 0, 0, this.width, this.height);
    for (const target of [...light, filtered]) limitTo(target, 0, 0, half(this.width), half(this.height));
    this.filterUniforms.uLastPixel.value.set(half(this.width) - 1, half(this.height) - 1);
    this.camera.uResolution.value.set(this.width, this.height);
  }

  private multipleTargets(width: number, height: number, count: number) {
    return new THREE.WebGLRenderTarget(width, height, { ...targetOptions(NearestFilter), count });
  }

  private patchTarget() {
    return new THREE.WebGLRenderTarget(PATCH_SIZE, PATCH_SIZE, {
      depthBuffer: false,
      generateMipmaps: false,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: LinearFilter,
      anisotropy: this.anisotropy,
    });
  }

  private material(vertexShader: string, fragmentShader: string, uniforms: Uniforms, depth = false) {
    return new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      vertexShader,
      fragmentShader,
      uniforms,
      depthTest: depth,
      depthWrite: depth,
      side: depth ? THREE.DoubleSide : THREE.FrontSide,
    });
  }

  private pass(fragmentShader: string, uniforms: Uniforms) {
    return this.material(shaders.fullscreen, fragmentShader, uniforms);
  }

  private run(pass: THREE.Material, target: THREE.WebGLRenderTarget) {
    this.passQuad.material = pass;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.passScene, this.passCamera);
  }
}
