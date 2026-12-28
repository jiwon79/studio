import { expect, test } from 'vitest';
import { HOME_POSE, LEMON_POINT, homeTarget, lemonCloseUp, orbit, placeCamera, zoomPose, type Camera, type Pose } from './view';
import type { Vector3 } from 'three';

const PHONE = 390 / 844;
const DESKTOP = 16 / 9;

function project(point: Vector3, camera: Camera) {
  const offset = point.clone().sub(camera.position);
  const depth = offset.dot(camera.forward);
  return [offset.dot(camera.right) / depth / camera.tanX, offset.dot(camera.up) / depth / camera.tanY];
}

test.each([PHONE, DESKTOP])('the home view keeps the vase, bowl and cup inside the frame (aspect %f)', (aspect) => {
  const camera = placeCamera(HOME_POSE, aspect);
  const target = homeTarget(aspect);
  for (const [x, y, z] of [[-0.3, 0.68, -0.2], [0.72, 0.2, 0.04], [-0.7, 0.09, 0.14]]) {
    const [screenX, screenY] = project(target.clone().set(x, y, z), camera);
    expect(Math.abs(screenX)).toBeLessThan(1);
    expect(Math.abs(screenY)).toBeLessThan(1);
  }
});

test('zooming in keeps the touched point under the finger', () => {
  const pose: Pose = { ...HOME_POSE };
  const before = project(LEMON_POINT, placeCamera(pose, PHONE));
  zoomPose(pose, 0.4, LEMON_POINT, PHONE);
  const after = project(LEMON_POINT, placeCamera(pose, PHONE));
  expect(after[0]).toBeCloseTo(before[0], 5);
  expect(after[1]).toBeCloseTo(before[1], 5);
});

test('zooming all the way out returns to the home framing', () => {
  const pose: Pose = { ...HOME_POSE };
  zoomPose(pose, 0.1, LEMON_POINT, PHONE);
  zoomPose(pose, 0.5, null, PHONE);
  zoomPose(pose, 1, null, PHONE);
  for (const key of ['x', 'y', 'z', 'zoom'] as const) expect(pose[key]).toBeCloseTo(HOME_POSE[key], 10);
});

test('zoom and orbit stay within their limits', () => {
  const pose: Pose = { ...HOME_POSE };
  zoomPose(pose, 0, null, PHONE);
  expect(pose.zoom).toBe(0.035);
  zoomPose(pose, 10, null, PHONE);
  expect(pose.zoom).toBe(1.15);
  orbit(pose, 1e5, 1e5);
  expect([pose.azimuth, pose.elevation]).toEqual([-0.62, 0.62]);
  orbit(pose, -1e5, -1e5);
  expect([pose.azimuth, pose.elevation]).toEqual([0.72, 0.03]);
});

test('the camera never enters an object, the table or the wall', () => {
  for (let azimuth = -0.62; azimuth <= 0.72; azimuth += 0.1) {
    const camera = placeCamera({ ...HOME_POSE, azimuth, elevation: 0.03, zoom: 0.035, x: -0.33, y: -0.4, z: -0.1 }, PHONE);
    expect(Math.hypot(camera.position.x + 0.3, camera.position.y - 0.215, camera.position.z + 0.2)).toBeGreaterThan(0.22);
    expect(camera.position.y).toBeGreaterThanOrEqual(0.03);
    expect(camera.position.z).toBeGreaterThanOrEqual(-0.85);
  }
});

test('the close-up aims at the front lemon', () => {
  const camera = placeCamera(lemonCloseUp(PHONE), PHONE);
  expect(camera.target.distanceTo(LEMON_POINT)).toBeCloseTo(0, 10);
});
