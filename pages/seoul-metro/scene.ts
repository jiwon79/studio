import * as THREE from 'three';
import { isUnderground, type LineId, type Network, type PathPoint, type Route } from './network';
import type { View } from './tour';

const TUBE_SIDES = 12;
const TUBE_RADIUS = 0.06; // km
export const STATION_RADIUS = 0.1;
const PILLAR_RADIUS = 0.042;
/** 한강 하류의 평균 수면 높이 m */
export const RIVER_LEVEL = 3;
const FIELD_OF_VIEW = 38;

const COMMON = /* glsl */ `
  uniform float uLift;
  uniform float uPixel;
  varying vec3 vNormal;
  varying vec3 vToEye;
  varying float vDepth;
  vec3 place(vec3 point) { return vec3(point.x, point.y * uLift, point.z); }
  float thickness(vec3 center, float radius, float pixels) {
    float depth = -(viewMatrix * vec4(center, 1.0)).z;
    return max(radius, depth * uPixel * pixels);
  }
  void emit(vec3 world, vec3 normal) {
    vec4 eye = viewMatrix * vec4(world, 1.0);
    vNormal = normal;
    vToEye = cameraPosition - world;
    vDepth = -eye.z;
    gl_Position = projectionMatrix * eye;
  }
`;

const SURFACE = /* glsl */ `
  uniform vec2 uFog;
  varying vec3 vNormal;
  varying vec3 vToEye;
  varying float vDepth;
  const vec3 PAPER = vec3(0.992, 0.992, 0.996);
  vec3 haze(vec3 color) { return mix(color, PAPER, smoothstep(uFog.x, uFog.y, vDepth) * 0.9); }
  float facing() { return abs(dot(normalize(vNormal), normalize(vToEye))); }
`;

const tubeVertex = /* glsl */ `
  ${COMMON}
  attribute vec3 aTangent;
  attribute float aAngle;
  uniform float uRadius;
  void main() {
    vec3 center = place(position);
    vec3 forward = normalize(place(aTangent));
    vec3 side = normalize(vec3(-forward.z, 0.0, forward.x));
    vec3 outward = side * cos(aAngle) + cross(side, forward) * sin(aAngle);
    emit(center + outward * thickness(center, uRadius, 1.8), outward);
  }
`;

const tubeFragment = /* glsl */ `
  ${SURFACE}
  uniform vec3 uColor;
  uniform float uMute;
  void main() {
    float light = 0.9 + 0.16 * normalize(vNormal).y;
    float edge = smoothstep(0.12, 0.5, facing());
    vec3 color = uColor * light * mix(0.62, 1.0, edge);
    gl_FragColor = vec4(haze(mix(color, PAPER, uMute)), 1.0);
  }
`;

const stationVertex = /* glsl */ `
  ${COMMON}
  attribute vec3 aCenter;
  uniform float uRadius;
  void main() {
    vec3 center = place(aCenter);
    emit(center + position * thickness(center, uRadius, 1.5), position);
  }
`;

const pillarVertex = /* glsl */ `
  ${COMMON}
  attribute vec3 aFrom;
  attribute vec3 aTo;
  uniform float uRadius;
  void main() {
    vec3 from = place(aFrom);
    vec3 to = place(aTo);
    vec3 axis = normalize(to - from);
    vec3 side = normalize(cross(axis, abs(axis.y) > 0.9 ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 1.0, 0.0)));
    vec3 outward = side * position.x + cross(axis, side) * position.z;
    vec3 center = mix(from, to, position.y + 0.5);
    emit(center + outward * thickness(center, uRadius, 0.7), outward);
  }
`;

const whiteFragment = /* glsl */ `
  ${SURFACE}
  void main() {
    float edge = smoothstep(0.3, 0.48, facing());
    vec3 color = mix(vec3(0.2, 0.21, 0.24), vec3(1.0), edge) * (0.95 + 0.05 * normalize(vNormal).y);
    gl_FragColor = vec4(haze(color), 1.0);
  }
`;

const stemVertex = /* glsl */ `
  ${COMMON}
  void main() { emit(place(position), vec3(0.0, 1.0, 0.0)); }
`;

const stemFragment = /* glsl */ `
  ${SURFACE}
  uniform vec3 uColor;
  void main() { gl_FragColor = vec4(haze(uColor), 0.7); }
`;

const waterFragment = /* glsl */ `
  ${SURFACE}
  void main() {
    float fade = 1.0 - smoothstep(uFog.x, uFog.y, vDepth) * 0.8;
    gl_FragColor = vec4(0.66, 0.93, 0.95, 0.62 * fade);
  }
`;

const toWorld = ([east, north, height]: PathPoint): [number, number, number] => [east, height, -north];

function hexToVector(hex: string): THREE.Vector3 {
  const value = Number.parseInt(hex.slice(1), 16);
  return new THREE.Vector3((value >> 16) / 255, ((value >> 8) & 255) / 255, (value & 255) / 255);
}

function createTube(route: Route): THREE.BufferGeometry {
  const { path } = route;
  const positions: number[] = [];
  const tangents: number[] = [];
  const angles: number[] = [];
  const indices: number[] = [];
  path.forEach((point, index) => {
    const a = path[Math.max(0, index - 1)];
    const b = path[Math.min(path.length - 1, index + 1)];
    const tangent = toWorld([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    for (let side = 0; side < TUBE_SIDES; side += 1) {
      positions.push(...toWorld(point));
      tangents.push(...tangent);
      angles.push((side / TUBE_SIDES) * Math.PI * 2);
      if (index === path.length - 1) continue;
      const here = index * TUBE_SIDES + side;
      const beside = index * TUBE_SIDES + ((side + 1) % TUBE_SIDES);
      indices.push(here, beside, here + TUBE_SIDES, beside, beside + TUBE_SIDES, here + TUBE_SIDES);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('aTangent', new THREE.Float32BufferAttribute(tangents, 3));
  geometry.setAttribute('aAngle', new THREE.Float32BufferAttribute(angles, 1));
  geometry.setIndex(indices);
  return geometry;
}

function instanced(base: THREE.BufferGeometry, attributes: Record<string, number[]>): THREE.InstancedBufferGeometry {
  const geometry = new THREE.InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  for (const [name, values] of Object.entries(attributes)) {
    geometry.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(values), 3));
  }
  return geometry;
}

export const stationPoint = (route: Route, station: number): PathPoint => route.path[route.stations[station].at];

/** scale은 그 자리에서 1km가 차지하는 픽셀 수 */
export type Spot = { x: number; y: number; depth: number; scale: number };

export class MetroScene {
  readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.05, 220);
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly shared = { uLift: { value: 0.03 }, uPixel: { value: 0.001 }, uFog: { value: new THREE.Vector2(10, 40) } };
  private readonly tubes: { line: LineId; mute: { value: number } }[] = [];
  private readonly stems = new Map<LineId, THREE.LineSegments>();
  private readonly projected = new THREE.Vector3();
  private width = 1;
  private height = 1;

  constructor(canvas: HTMLCanvasElement, network: Network) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setClearColor(new THREE.Color().setRGB(0.992, 0.992, 0.996, THREE.SRGBColorSpace));
    const colors = new Map(network.lines.map((line) => [line.id, hexToVector(line.color)]));

    for (const route of network.routes) {
      const mute = { value: 0 };
      this.tubes.push({ line: route.line, mute });
      this.add(createTube(route), tubeVertex, tubeFragment, {
        uRadius: { value: TUBE_RADIUS }, uColor: { value: colors.get(route.line) }, uMute: mute,
      });
    }
    this.addStations(network);
    this.addPillars(network);
    this.addStems(network, colors);
    this.addWater(network);
  }

  private add(geometry: THREE.BufferGeometry, vertexShader: string, fragmentShader: string, uniforms: Record<string, THREE.IUniform>, options: THREE.ShaderMaterialParameters = {}): THREE.Mesh {
    const material = new THREE.ShaderMaterial({ vertexShader, fragmentShader, uniforms: { ...this.shared, ...uniforms }, side: THREE.DoubleSide, ...options });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private addStations({ routes }: Network): void {
    const centers = routes.flatMap((route) => route.stations.flatMap((_, index) => toWorld(stationPoint(route, index))));
    this.add(instanced(new THREE.SphereGeometry(1, 20, 14), { aCenter: centers }), stationVertex, whiteFragment, { uRadius: { value: STATION_RADIUS } });
  }

  /** 갈아타는 역은 높이 순서로 이어 흰 기둥을 세운다. */
  private addPillars({ routes, transfers }: Network): void {
    const from: number[] = [];
    const to: number[] = [];
    for (const members of transfers) {
      const points = members.map(([route, station]) => stationPoint(routes[route], station)).sort((a, b) => a[2] - b[2]);
      for (let index = 1; index < points.length; index += 1) {
        const [a, b] = [points[index - 1], points[index]];
        if (Math.hypot(a[0] - b[0], a[1] - b[1], (a[2] - b[2]) / 30) < 0.03) continue;
        from.push(...toWorld(a));
        to.push(...toWorld(b));
      }
    }
    const cylinder = new THREE.CylinderGeometry(1, 1, 1, 12, 1, true);
    this.add(instanced(cylinder, { aFrom: from, aTo: to }), pillarVertex, whiteFragment, { uRadius: { value: PILLAR_RADIUS } });
  }

  /** 지하역 위의 가는 선은 땅까지의 거리다. 지금 보는 노선에만 켠다. */
  private addStems({ routes, lines }: Network, colors: Map<LineId, THREE.Vector3>): void {
    for (const { id } of lines) {
      const points: number[] = [];
      for (const route of routes) {
        if (route.line !== id) continue;
        route.stations.forEach((station, index) => {
          if (!isUnderground(station)) return;
          const [east, north, rail] = stationPoint(route, index);
          const tick = 0.05;
          // 추정한 깊이는 점선으로 잰다.
          const dash = station.guess ? 3 : station.ground - rail;
          for (let from = rail; from < station.ground; from += dash * 2) {
            points.push(...toWorld([east, north, from]), ...toWorld([east, north, Math.min(station.ground, from + dash)]));
          }
          points.push(...toWorld([east - tick, north, station.ground]), ...toWorld([east + tick, north, station.ground]));
          points.push(...toWorld([east, north - tick, station.ground]), ...toWorld([east, north + tick, station.ground]));
        });
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
      const stem = new THREE.LineSegments(geometry, new THREE.ShaderMaterial({
        vertexShader: stemVertex, fragmentShader: stemFragment, transparent: true,
        uniforms: { ...this.shared, uColor: { value: colors.get(id) } },
      }));
      stem.frustumCulled = false;
      stem.visible = false;
      this.stems.set(id, stem);
      this.scene.add(stem);
    }
  }

  private addWater({ water }: Network): void {
    const toVectors = (ring: [number, number][]) => ring.map(([x, y]) => new THREE.Vector2(x, y));
    const shapes = water.map(({ outer, holes }) => {
      const shape = new THREE.Shape(toVectors(outer));
      shape.holes = holes.map((hole) => new THREE.Path(toVectors(hole)));
      return shape;
    });
    const geometry = new THREE.ShapeGeometry(shapes);
    const position = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let index = 0; index < position.count; index += 1) {
      position.setXYZ(index, position.getX(index), RIVER_LEVEL, -position.getY(index));
    }
    const mesh = this.add(geometry, stemVertex, waterFragment, {}, { transparent: true, depthWrite: false });
    mesh.renderOrder = 1;
  }

  /** bottomInset은 화면 아래를 가리는 안내문 높이다. 그만큼 바라보는 점을 위로 올린다. */
  resize(width: number, height: number, pixelRatio: number, bottomInset: number): void {
    this.width = width;
    this.height = height;
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // 세로 화면에서도 노선이 좁아 보이지 않도록 짧은 변을 기준으로 화각을 넓힌다.
    const half = Math.tan((FIELD_OF_VIEW * Math.PI) / 360) * Math.min(1.45, Math.max(1, height / width));
    this.camera.fov = (Math.atan(half) * 360) / Math.PI;
    this.camera.setViewOffset(width, height, 0, bottomInset * 0.35, width, height);
    this.shared.uPixel.value = (2 * half) / height;
  }

  focus(line: LineId | null, seconds: number): void {
    for (const tube of this.tubes) {
      const goal = line === null || tube.line === line ? 0 : 0.14;
      tube.mute.value += (goal - tube.mute.value) * (1 - Math.exp(-seconds * 4));
    }
    this.stems.forEach((stem, id) => { stem.visible = id === line; });
  }

  /** lift는 높이를 몇 배로 늘려 그리는지를 뜻한다. */
  render(view: View, lift: number): void {
    this.shared.uLift.value = lift / 1000;
    this.shared.uFog.value.set(view.distance * 1.5, view.distance * 4.2 + 14);
    const [x, height, z] = toWorld(view.target);
    const y = (height * lift) / 1000;
    const flat = Math.cos(view.pitch) * view.distance;
    this.camera.position.set(x - Math.sin(view.azimuth) * flat, y + Math.sin(view.pitch) * view.distance, z + Math.cos(view.azimuth) * flat);
    this.camera.lookAt(x, y, z);
    this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
  }

  /** 화면 좌표와 카메라까지의 거리. 화면 뒤쪽이면 null. */
  locate(point: PathPoint): Spot | null {
    const [x, height, z] = toWorld(point);
    this.projected.set(x, height * this.shared.uLift.value, z).applyMatrix4(this.camera.matrixWorldInverse);
    const depth = -this.projected.z;
    if (depth < this.camera.near) return null;
    this.projected.applyMatrix4(this.camera.projectionMatrix);
    return { x: ((this.projected.x + 1) / 2) * this.width, y: ((1 - this.projected.y) / 2) * this.height, depth, scale: 1 / (this.shared.uPixel.value * depth) };
  }
}
