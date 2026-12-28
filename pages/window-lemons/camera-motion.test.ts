import { expect, test } from 'vitest';
import { CameraMotion, ease } from './camera-motion';
import { HOME_POSE, LEMON_POINT, POSE_KEYS, homeTarget, lemonCloseUp, orbit, placeCamera, zoomPose, type Pose } from './view';
import type { Vector3 } from 'three';

const PHONE = 390 / 844;
const DESKTOP = 16 / 9;
const FRAME = 1 / 60;

function screen(point: Vector3, pose: Pose, aspect: number) {
  const camera = placeCamera(pose, aspect);
  const offset = point.clone().sub(camera.position);
  const depth = offset.dot(camera.forward);
  return [offset.dot(camera.right) / depth / camera.tanX, offset.dot(camera.up) / depth / camera.tanY];
}

/** 멈출 때까지 프레임마다의 구도를 모은다 */
function record(motion: CameraMotion, seconds = FRAME) {
  const poses: Pose[] = [{ ...motion.current }];
  while (motion.update(seconds)) {
    poses.push({ ...motion.current });
    if (poses.length > 2000) throw new Error('the camera never came to rest');
  }
  return poses;
}

const zoomSpeeds = (poses: Pose[]) => poses.slice(1).map((pose, i) => Math.log(poses[i].zoom / pose.zoom));

test('the easing curve starts and lands gently', () => {
  expect([ease(0), ease(1)]).toEqual([0, 1]);
  expect(ease(0.1)).toBeLessThan(0.03);
  expect(1 - ease(0.9)).toBeLessThan(0.01);
});

test.each([PHONE, DESKTOP])('the close-up speeds up, slows down and ends exactly on the lemon (aspect %f)', (aspect) => {
  const motion = new CameraMotion();
  motion.flyTo(lemonCloseUp(aspect));
  const poses = record(motion);
  const speeds = zoomSpeeds(poses);
  const fastest = speeds.indexOf(Math.max(...speeds));
  expect(speeds[0]).toBeLessThan(speeds[fastest] * 0.05);
  expect(speeds[speeds.length - 2]).toBeLessThan(speeds[fastest] * 0.05);
  expect(fastest / speeds.length).toBeGreaterThan(0.2);
  expect(fastest / speeds.length).toBeLessThan(0.5);
  for (let i = 1; i < speeds.length; i++) expect(Math.abs(speeds[i] - speeds[i - 1])).toBeLessThan(speeds[fastest] * 0.15);
  expect(poses[poses.length - 1]).toEqual(lemonCloseUp(aspect));
});

test.each([PHONE, DESKTOP])('the camera rises over a straight path on the way in and out (aspect %f)', (aspect) => {
  const motion = new CameraMotion();
  for (const goal of [lemonCloseUp(aspect), HOME_POSE]) {
    const start = motion.current.elevation;
    motion.flyTo(goal);
    const highest = Math.max(...record(motion).map(pose => pose.elevation));
    expect(highest).toBeGreaterThan(Math.max(start, goal.elevation) + 0.05);
  }
});

test.each([PHONE, DESKTOP])('the camera never touches anything while flying (aspect %f)', (aspect) => {
  const motion = new CameraMotion();
  for (const goal of [lemonCloseUp(aspect), HOME_POSE]) {
    motion.flyTo(goal);
    for (const pose of record(motion)) {
      const camera = placeCamera(pose, aspect);
      const wanted = camera.target.clone().addScaledVector(camera.forward, -camera.distance);
      expect(camera.position.distanceTo(wanted)).toBeLessThan(1e-9);
    }
  }
});

test('a double tap brings the tapped point closer without letting it wander', () => {
  const motion = new CameraMotion();
  const before = screen(LEMON_POINT, motion.current, DESKTOP);
  const goal = { ...motion.pose };
  zoomPose(goal, 0.35, LEMON_POINT, DESKTOP);
  motion.flyTo(goal);
  const poses = record(motion);
  for (const pose of poses) {
    const [x, y] = screen(LEMON_POINT, pose, DESKTOP);
    expect(Math.hypot(x - before[0], y - before[1])).toBeLessThan(0.08);
  }
  const after = screen(LEMON_POINT, poses[poses.length - 1], DESKTOP);
  expect(after[0]).toBeCloseTo(before[0], 5);
  expect(after[1]).toBeCloseTo(before[1], 5);
});

test('turning back, dragging or scrolling mid-flight carries the speed over', () => {
  const interruptions: ((motion: CameraMotion) => void)[] = [
    motion => motion.flyTo(HOME_POSE),
    motion => orbit(motion.pose, 12, -8),
    motion => { motion.takeOver(false); zoomPose(motion.pose, motion.pose.zoom * 1.2, null, DESKTOP); },
  ];
  for (const interrupt of interruptions) {
    for (const frame of [10, 25, 40, 60]) {
      const motion = new CameraMotion();
      motion.flyTo(lemonCloseUp(DESKTOP));
      const poses = [{ ...motion.current }];
      for (let i = 0; i < frame; i++) { motion.update(FRAME); poses.push({ ...motion.current }); }
      const cruising = Math.max(...zoomSpeeds(poses).map(Math.abs));
      interrupt(motion);
      const rest = record(motion);
      expect(Math.min(...rest.map(pose => pose.zoom))).toBeGreaterThan(0.03);
      const joined = zoomSpeeds([...poses, ...rest.slice(1)]);
      expect(Math.abs(joined[frame] - joined[frame - 1])).toBeLessThan(cruising * 0.45);
      for (const key of POSE_KEYS) expect(motion.current[key]).toBeCloseTo(motion.pose[key], 12);
    }
  }
});

test('scrolling starts softly, does not overshoot and keeps the point under the pointer', () => {
  const motion = new CameraMotion();
  const before = screen(LEMON_POINT, motion.current, DESKTOP);
  motion.takeOver(false);
  zoomPose(motion.pose, 0.7, LEMON_POINT, DESKTOP);
  const poses = record(motion);
  const speeds = zoomSpeeds(poses);
  expect(speeds[0]).toBeLessThan(Math.max(...speeds) * 0.6);
  for (const pose of poses) {
    expect(pose.zoom).toBeGreaterThanOrEqual(0.7 - 1e-9);
    const [x, y] = screen(LEMON_POINT, pose, DESKTOP);
    expect(Math.hypot(x - before[0], y - before[1])).toBeLessThan(0.002);
  }
});

test('the movement takes the same time at 60 and 120 frames per second', () => {
  const at = (rate: number) => {
    const motion = new CameraMotion();
    motion.flyTo(lemonCloseUp(DESKTOP));
    for (let i = 0; i < rate / 2; i++) motion.update(1 / rate);
    return motion.current;
  };
  for (const key of POSE_KEYS) expect(at(120)[key]).toBeCloseTo(at(60)[key], 6);
});

test('the lemon moves steadily to the middle of the screen', () => {
  const motion = new CameraMotion();
  motion.flyTo(lemonCloseUp(DESKTOP));
  const distances = record(motion).map(pose => Math.hypot(...screen(LEMON_POINT, pose, DESKTOP) as [number, number]));
  expect(Math.max(...distances)).toBeLessThan(1);
  expect(distances[distances.length - 1]).toBeCloseTo(0, 6);
  expect(homeTarget(DESKTOP).distanceTo(LEMON_POINT)).toBeGreaterThan(0.5);
});
