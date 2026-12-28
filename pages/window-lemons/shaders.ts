import bakeDetail from './shaders/bake-detail.frag?raw';
import bakeSunlight from './shaders/bake-sunlight.frag?raw';
import bakeSurface from './shaders/bake-surface.frag?raw';
import bakeVolume from './shaders/bake-volume.frag?raw';
import branchFragment from './shaders/branch.frag?raw';
import branchVertex from './shaders/branch.vert?raw';
import camera from './shaders/camera.glsl?raw';
import composite from './shaders/composite.frag?raw';
import display from './shaders/display.glsl?raw';
import exposure from './shaders/exposure.frag?raw';
import filterLight from './shaders/filter-light.frag?raw';
import fullscreen from './shaders/fullscreen.vert?raw';
import geometry from './shaders/geometry.frag?raw';
import indirectLight from './shaders/indirect-light.frag?raw';
import leafShadowFragment from './shaders/leaf-shadow.frag?raw';
import leafShadowVertex from './shaders/leaf-shadow.vert?raw';
import lighting from './shaders/lighting.glsl?raw';
import objects from './shaders/objects.glsl?raw';
import shellFragment from './shaders/shell.frag?raw';
import shellVertex from './shaders/shell.vert?raw';
import snapShell from './shaders/snap-shell.frag?raw';
import upsampleMoving from './shaders/upsample-moving.frag?raw';
import upsampleStill from './shaders/upsample-still.frag?raw';

const PRECISION = 'precision highp float;\n';
/** 레몬 껍질의 요철을 뺀다. 빛 계산과 굽기에는 매끈한 형태로 충분하다. */
const FLAT = '#define FLAT\n';
/** 황동 컵의 벽은 볼륨 한 칸보다 얇아서 구울 때만 두껍게 만든다. */
const THICK_CUP = '#define CUP_THICKNESS .007\n';
const LIT_SCENE = objects + camera + lighting;

export const shaders = {
  fullscreen,
  branch: { vertex: camera + branchVertex, fragment: camera + branchFragment },
  leafShadow: { vertex: PRECISION + leafShadowVertex, fragment: PRECISION + leafShadowFragment },
  shell: { vertex: camera + shellVertex, fragment: camera + shellFragment },

  bakeVolume: FLAT + THICK_CUP + objects + bakeVolume,
  bakeDetail: FLAT + objects + bakeDetail,
  bakeSurface: FLAT + objects + bakeSurface,
  bakeSunlight: FLAT + LIT_SCENE + bakeSunlight,
  snapShell: FLAT + objects + snapShell,

  geometry: LIT_SCENE + geometry,
  indirectLight: FLAT + LIT_SCENE + indirectLight,
  filterLight,
  composite: FLAT + LIT_SCENE + composite,
  upsampleStill: camera + display + upsampleStill,
  upsampleMoving: camera + display + upsampleMoving,
  exposure,
  pickDepth: `${PRECISION}uniform sampler2D uSource; uniform vec2 uPoint, uResolution; out vec4 o;
void main() { o = vec4(texelFetch(uSource, ivec2(uPoint * uResolution), 0).x, 0, 0, 1); }`,
} as const;
