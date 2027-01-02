import GUI from 'lil-gui';
import { exposeGuiInDebugMode } from '../../common/debug';
import { Labels } from './labels';
import { describeLine, type LineId, network, type PathPoint } from './network';
import { MetroScene } from './scene';
import { clamp, createRail, follow, railHeading, railPoint, type View } from './tour';

const LIFT = 30;
const OVERVIEW_CENTER: PathPoint = [-3, -8.5, 10];
const TAP_RADIUS = 26; // px

const find = <T extends Element>(selector: string): T => {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`${selector} 요소가 없습니다.`);
  return element;
};

const main = find<HTMLElement>('main');
const canvas = find<HTMLCanvasElement>('.scene');
const title = find<HTMLElement>('h1');
const caption = find<HTMLElement>('.caption');
const nav = find<HTMLElement>('nav');
const liftButton = find<HTMLButtonElement>('.lift');
const playButton = find<HTMLButtonElement>('.play');
const scene = new MetroScene(canvas, network);
const labels = new Labels(find<HTMLCanvasElement>('.labels'), network);

const rails = new Map(network.routes.filter((route) => !route.branch).map((route) => [route.line, createRail(route, OVERVIEW_CENTER)]));
const colors = new Map(network.lines.map((line) => [line.id, line.color]));
const names = new Map(network.lines.map((line) => [line.id, line.name]));
const order = network.lines.map((line) => line.id);
const settings = { speed: 1.05, distance: 6.2, pitch: 24, side: 48 };

let active: LineId | null = null;
let playing = true;
let progress = 0;
let held = false;
let lift = LIFT;
let liftGoal = LIFT;
/** 드래그와 확대로 바꾼 만큼. 노선이 바뀌어도 유지한다. */
const hand = { azimuth: 0, pitch: 0, zoom: 1 };
let spin = 0;
let view: View = { target: OVERVIEW_CENTER, azimuth: -0.5, pitch: 0.9, distance: 90 };

const portrait = (): number => clamp(innerHeight / innerWidth, 1, 2.2);
const overviewDistance = (): number => 57 * portrait() ** 1.4;

/** 세로 화면에서는 더 내려다봐서 남북으로 긴 공간을 채운다. */
const overviewPitch = (): number => 0.5 + (portrait() - 1) * 0.28;

function goalView(): View {
  const rail = active && rails.get(active);
  const pitch = clamp((active ? (settings.pitch * Math.PI) / 180 : overviewPitch()) + hand.pitch, 0.06, 1.5);
  if (!rail) {
    return { target: OVERVIEW_CENTER, azimuth: -0.35 + spin + hand.azimuth, pitch, distance: clamp(overviewDistance() * hand.zoom, 2, 130) };
  }
  return {
    target: railPoint(rail, progress),
    azimuth: railHeading(rail, progress) + (rail.inward * settings.side * Math.PI) / 180 + hand.azimuth,
    pitch,
    distance: clamp(settings.distance * Math.min(1.4, portrait()) * hand.zoom, 1.2, 90),
  };
}

const PAUSE = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d="M2 1h3.6v12H2zM8.4 1H12v12H8.4z"/></svg>';
const PLAY = '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true"><path fill="currentColor" d="M3 1l10 6-10 6z"/></svg>';

const chips = new Map<LineId | null, HTMLButtonElement>();
for (const id of [null, ...order]) {
  const chip = document.createElement('button');
  chip.type = 'button';
  chip.textContent = network.lines.find((line) => line.id === id)?.short ?? '전체';
  if (id) {
    chip.style.setProperty('--color', colors.get(id) ?? '');
    chip.setAttribute('aria-label', names.get(id) ?? '');
  }
  if (chip.textContent.length > 1) chip.className = 'wide';
  chip.addEventListener('click', () => select(id));
  chips.set(id, chip);
  nav.append(chip);
}
playButton.addEventListener('click', () => setPlaying(!playing));

function setPlaying(next: boolean): void {
  playing = next;
  playButton.innerHTML = playing ? PAUSE : PLAY;
  playButton.setAttribute('aria-label', playing ? '멈추기' : '이어 보기');
}

function select(line: LineId | null, at = 0): void {
  active = line;
  progress = at;
  chips.forEach((chip, id) => chip.setAttribute('aria-pressed', String(id === line)));
  chips.get(line)?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  title.textContent = line ? names.get(line) ?? '' : '서울 지하철';
  main.style.setProperty('--line', line ? colors.get(line) ?? '' : '#3b3f4a');
  const lines = line
    ? describeLine(line)
    : ['레일 높이대로 그린 서울 지하철·전철 16개 노선.', '노선을 누르면 그 노선을 따라갑니다.'];
  caption.replaceChildren(...lines.map((text) => Object.assign(document.createElement('span'), { textContent: text })));
}

function setLift(next: number): void {
  liftGoal = next;
  liftButton.textContent = next === 1 ? '높이 실제 비율' : `높이 ${next}배`;
  liftButton.setAttribute('aria-pressed', String(next !== 1));
}
liftButton.addEventListener('click', () => setLift(liftGoal === 1 ? LIFT : 1));

/** 누른 자리에서 가장 가까운 노선과 그 노선 위의 위치를 찾는다. */
function pick(x: number, y: number): { line: LineId; at: number } | null {
  let best: { line: LineId; at: number } | null = null;
  let nearest = TAP_RADIUS;
  for (const route of network.routes) {
    const rail = rails.get(route.line);
    if (!rail) continue;
    route.path.forEach((point, index) => {
      const spot = scene.locate(point);
      if (!spot) return;
      const gap = Math.hypot(spot.x - x, spot.y - y);
      if (gap >= nearest) return;
      nearest = gap;
      best = { line: route.line, at: route.branch ? 0 : (rail.length * index) / (route.path.length - 1) };
    });
  }
  return best;
}

const pointers = new Map<number, { x: number; y: number }>();
let travelled = 0;
let pinch = 0;

const spread = (): number => {
  const [a, b] = [...pointers.values()];
  return Math.hypot(a.x - b.x, a.y - b.y);
};

canvas.addEventListener('pointerdown', (event) => {
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 1) travelled = 0;
  if (pointers.size === 2) pinch = spread();
  held = true;
});

canvas.addEventListener('pointermove', (event) => {
  const last = pointers.get(event.pointerId);
  if (!last) return;
  const [dx, dy] = [event.clientX - last.x, event.clientY - last.y];
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  travelled += Math.hypot(dx, dy);
  if (pointers.size === 2) {
    const next = spread();
    zoom(pinch / Math.max(1, next));
    pinch = next;
    return;
  }
  hand.azimuth -= dx * 0.006;
  hand.pitch = clamp(hand.pitch + dy * 0.005, -1, 1.2);
});

function release(event: PointerEvent): void {
  const last = pointers.get(event.pointerId);
  pointers.delete(event.pointerId);
  held = pointers.size > 0;
  if (!last || held || event.type !== 'pointerup' || travelled > 8) return;
  const hit = pick(event.clientX, event.clientY);
  if (hit) select(hit.line, hit.at);
}
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);

function zoom(ratio: number): void {
  hand.zoom = clamp(hand.zoom * ratio, 0.25, 8);
}
canvas.addEventListener('wheel', (event) => {
  event.preventDefault();
  zoom(Math.exp(event.deltaY * 0.0012));
}, { passive: false });

window.addEventListener('keydown', (event) => {
  if (event.target instanceof HTMLInputElement || event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === ' ' && !(event.target instanceof HTMLButtonElement)) {
    event.preventDefault();
    setPlaying(!playing);
  } else if (event.key === '0') select(null);
  else if (order.includes(event.key)) select(event.key);
});

function advance(seconds: number): void {
  if (!playing || held) return;
  const rail = active && rails.get(active);
  if (!rail || !active) {
    spin += seconds * 0.05;
    return;
  }
  // 노선을 바꾼 직후에는 카메라가 도착한 다음 출발한다.
  const [x, y] = railPoint(rail, progress);
  if (Math.hypot(view.target[0] - x, view.target[1] - y) > 2.5) return;
  // 긴 노선은 조금 빨리 달린다.
  progress += seconds * settings.speed * Math.sqrt(hand.zoom * Math.max(1, rail.length / 45));
  if (progress > rail.length + 1.5) select(order[(order.indexOf(active) + 1) % order.length]);
}

function resize(): void {
  const pixelRatio = Math.min(devicePixelRatio, 2);
  scene.resize(innerWidth, innerHeight, pixelRatio, find<HTMLElement>('footer').offsetHeight);
  labels.resize(innerWidth, innerHeight, Math.min(devicePixelRatio, 3));
}
window.addEventListener('resize', resize);

const gui = exposeGuiInDebugMode(new GUI({ title: 'Seoul Metro' }));
gui.add(settings, 'speed', 0, 4, 0.05).name('속도 km/초');
gui.add(settings, 'distance', 2, 20, 0.1).name('거리 km');
gui.add(settings, 'pitch', 5, 80, 1).name('내려다보는 각도');
gui.add(settings, 'side', -180, 180, 1).name('진행 방향과의 각도');
gui.add({ lift: LIFT }, 'lift', 1, 60, 1).name('높이 배율').onChange(setLift);

const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
setPlaying(!calm);
setLift(LIFT);
// ?line=5&at=20 은 5호선 20km 지점에서 시작한다. line=0은 전체 보기.
const query = new URLSearchParams(location.search);
const asked = query.get('line');
const known = order.find((id) => id === asked);
select(known ?? (calm || asked !== null ? null : '1'), Number(query.get('at')) || 0);
resize();
if (known) view = goalView();
document.fonts.load("800 20px 'Metro Label'", '서울').then(() => labels.remeasure());

let before = performance.now();
function frame(now: number): void {
  // 첫 프레임의 시각은 스크립트를 시작한 시각보다 앞설 수 있다.
  const seconds = Math.min(0.05, Math.max(0, (now - before) / 1000));
  before = now;
  advance(seconds);
  view = follow(view, goalView(), held ? seconds * 6 : seconds);
  lift += (liftGoal - lift) * (1 - Math.exp(-seconds * 3));
  scene.focus(active, seconds);
  scene.render(view, lift);
  labels.draw(scene, active, view.distance, active ? colors.get(active) ?? '' : '');
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
