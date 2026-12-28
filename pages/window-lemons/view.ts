import * as THREE from 'three';

/** 카메라가 향한 방향과 확대 정도, 처음 초점에서 옮겨 간 거리 */
export type Pose = {
  azimuth: number;
  elevation: number;
  /** 1이면 처음 거리, 작을수록 가깝다 */
  zoom: number;
  x: number;
  y: number;
  z: number;
};

export type Camera = {
  position: THREE.Vector3;
  forward: THREE.Vector3;
  right: THREE.Vector3;
  up: THREE.Vector3;
  target: THREE.Vector3;
  tanX: number;
  tanY: number;
  distance: number;
};

export const POSE_KEYS = ['azimuth', 'elevation', 'zoom', 'x', 'y', 'z'] as const;
export const HOME_POSE: Readonly<Pose> = { azimuth: 0.1, elevation: 0.13, zoom: 1, x: 0, y: 0, z: 0 };
export const LEMON_POINT = new THREE.Vector3(0.075, 0.088, 0.42);

const MIN_ZOOM = 0.035;
const MAX_ZOOM = 1.15;
export const MAX_ELEVATION = 0.62;
const HALF_HEIGHT = 0.215;
const PORTRAIT_ASPECT = 1.05;

/** 카메라가 파고들지 못하는 물체 둘레: [x, y, z, 반지름] */
const OBSTACLES = [
  [-0.3, 0.215, -0.2, 0.265],
  [-0.3, 0.5, -0.2, 0.11],
  [-0.3, 0.62, -0.2, 0.12],
  [0.42, 0.07, 0.04, 0.335],
  [0.43, 0.293, 0.052, 0.125],
  [-0.02, 0.081, 0.37, 0.125],
  [-0.63, 0.05, 0.14, 0.11],
  [-0.63, 0.14, 0.14, 0.115],
] as const;

export const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

/** 아무것도 옮기지 않았을 때 카메라가 바라보는 점 */
export function homeTarget(aspect: number): THREE.Vector3 {
  return new THREE.Vector3(0.03, aspect < PORTRAIT_ASPECT ? 0.62 : 0.63, -0.1);
}

export function placeCamera(pose: Readonly<Pose>, aspect: number): Camera {
  const portrait = aspect < PORTRAIT_ASPECT;
  const tanX = portrait ? Math.max(0.17, HALF_HEIGHT * aspect / PORTRAIT_ASPECT) : HALF_HEIGHT * aspect;
  const tanY = tanX / aspect;
  const distance = (portrait ? Math.max(0.86 / tanX, 0.8 / tanY) : 0.86 / tanY) * pose.zoom;

  const forward = new THREE.Vector3(
    -Math.sin(pose.azimuth) * Math.cos(pose.elevation),
    -Math.sin(pose.elevation),
    -Math.cos(pose.azimuth) * Math.cos(pose.elevation),
  );
  const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(right, forward);
  const target = homeTarget(aspect).add(new THREE.Vector3(pose.x, pose.y, pose.z));

  const position = target.clone().addScaledVector(forward, -distance);
  for (const [x, y, z, radius] of OBSTACLES) {
    const center = new THREE.Vector3(x, y, z);
    const gap = position.distanceTo(center);
    if (gap < radius) position.sub(center).multiplyScalar(radius / Math.max(gap, 0.01)).add(center);
  }
  position.y = Math.max(position.y, 0.03);
  position.z = Math.max(position.z, -0.85);
  return { position, forward, right, up, target, tanX, tanY, distance };
}

export function orbit(pose: Pose, dx: number, dy: number) {
  pose.azimuth = clamp(pose.azimuth - dx * 0.0035, -0.62, 0.72);
  pose.elevation = clamp(pose.elevation + dy * 0.003, 0.03, MAX_ELEVATION);
}

/** 다가갈 때는 anchor가 화면의 같은 자리에 머물고, 멀어질 때는 처음 구도로 돌아간다. */
export function zoomPose(pose: Pose, zoom: number, anchor: THREE.Vector3 | null, aspect: number) {
  const next = clamp(zoom, MIN_ZOOM, MAX_ZOOM);
  if (next < pose.zoom) {
    if (anchor) {
      const ratio = next / pose.zoom;
      const offset = anchor.clone().sub(homeTarget(aspect));
      pose.x = offset.x + (pose.x - offset.x) * ratio;
      pose.y = offset.y + (pose.y - offset.y) * ratio;
      pose.z = offset.z + (pose.z - offset.z) * ratio;
    }
  } else {
    const remaining = pose.zoom < 1 ? clamp((1 - next) / (1 - pose.zoom), 0, 1) : 0;
    pose.x *= remaining;
    pose.y *= remaining;
    pose.z *= remaining;
  }
  pose.zoom = next;
}

export function lemonCloseUp(aspect: number): Pose {
  const offset = LEMON_POINT.clone().sub(homeTarget(aspect));
  return { azimuth: 0.42, elevation: 0.2, zoom: 0.085, x: offset.x, y: offset.y, z: offset.z };
}

/** 저불일치 수열. 픽셀과 렌즈 안의 표본 자리를 고르게 흩는다. */
export function halton(index: number, base: number): number {
  let fraction = 1;
  let result = 0;
  for (let i = index; i > 0; i = Math.floor(i / base)) {
    fraction /= base;
    result += fraction * (i % base);
  }
  return result;
}
