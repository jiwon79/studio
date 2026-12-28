import type { Vector3 } from 'three';
import { AdaptiveResolution } from './adaptive-resolution';
import { WindowLemonsRenderer, type View, type Weather } from './renderer';
import { HOME_POSE, LEMON_POINT, clamp, homeTarget, lemonCloseUp, orbit, zoomPose } from './view';

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const canvas = element<HTMLCanvasElement>('artwork');
const status = element('status');
const hint = element('hint');
const stats = element('stats');
const focusRing = element('focus-ring');
const closeUp = element<HTMLButtonElement>('close-up');
const lightTools = element('light-tools');
const sun = element<HTMLInputElement>('sun');
const polygons = element<HTMLButtonElement>('polygons');
const more = element<HTMLButtonElement>('more');
const morePanel = element('more-panel');

const MAX_PIXEL_RATIO = 3;
const TOUCH_PIXELS = 3.6e6;
const DESKTOP_PIXELS = 7e6;
/** 조작이 끝난 뒤에도 이만큼은 움직이는 화면으로 보고 속도를 우선한다 */
const RELIGHT_FRAMES = 12;

/** 그래픽 연결이 끊기면 구워 둔 텍스처가 사라져 이어 그릴 수 없다 */
let connectionLost = false;

function start(renderer: WindowLemonsRenderer, touch: boolean) {
  const { pose, options } = renderer;
  const pointers = new Map<number, { x: number; y: number }>();

  // ───────── 화면 크기
  function resize() {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const pixelRatio = Math.min(
      window.devicePixelRatio || 1,
      MAX_PIXEL_RATIO,
      Math.sqrt((touch ? TOUCH_PIXELS : DESKTOP_PIXELS) / (width * height)),
    );
    renderer.resize(Math.max(2, Math.round(width * pixelRatio)), Math.max(2, Math.round(height * pixelRatio)));
  }
  resize();
  window.addEventListener('resize', resize);

  // ───────── 시점
  const hideHint = () => hint.classList.add('is-hidden');
  const zoomedIn = () => pose.zoom <= 0.9;
  const syncCloseUp = () => { closeUp.textContent = zoomedIn() ? 'Reset view' : 'Lemon close-up'; };
  const pickAt = (x: number, y: number) => renderer.pick(x / window.innerWidth, y / window.innerHeight);

  let anchor: Vector3 | null = null;
  let anchoredAt = 0;
  let ringTimer = 0;

  function zoomTo(zoom: number, x: number, y: number, surface?: Vector3) {
    hideHint();
    if (zoom < pose.zoom) {
      // 한 번의 확대 동작이 이어지는 동안에는 처음 짚은 점을 붙잡는다.
      const now = performance.now();
      if (surface) anchor = surface;
      else if (!anchor || now - anchoredAt > 350) anchor = pickAt(x, y);
      anchoredAt = now;
      zoomPose(pose, zoom, anchor, renderer.aspect);
      if (anchor) renderer.focusOn(anchor);
    } else {
      anchor = null;
      zoomPose(pose, zoom, null, renderer.aspect);
      if (pose.zoom > 0.6) {
        const target = homeTarget(renderer.aspect);
        target.x += pose.x;
        target.y += pose.y;
        target.z += pose.z;
        renderer.focusOn(target);
      }
    }
    syncCloseUp();
  }

  function focusAt(x: number, y: number) {
    hideHint();
    const point = pickAt(x, y);
    if (!point) return null;
    renderer.focusOn(point);
    focusRing.style.left = `${x}px`;
    focusRing.style.top = `${y}px`;
    focusRing.classList.add('is-visible');
    window.clearTimeout(ringTimer);
    ringTimer = window.setTimeout(() => focusRing.classList.remove('is-visible'), 700);
    return point;
  }

  let tapStart: { x: number; y: number } | null = null;
  let lastTap = 0;
  let pinchDistance = 0;

  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    const point = { x: event.clientX, y: event.clientY };
    pointers.set(event.pointerId, point);
    tapStart = pointers.size === 1 ? point : null;
    pinchDistance = 0;
  });

  canvas.addEventListener('pointermove', (event) => {
    const previous = pointers.get(event.pointerId);
    if (!previous) return;
    const point = { x: event.clientX, y: event.clientY };
    if (pointers.size === 1) {
      if (tapStart && Math.hypot(point.x - tapStart.x, point.y - tapStart.y) < 7) return;
      tapStart = null;
      hideHint();
      orbit(pose, point.x - previous.x, point.y - previous.y);
    }
    pointers.set(event.pointerId, point);
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const distance = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinchDistance) zoomTo(pose.zoom * pinchDistance / distance, (a.x + b.x) / 2, (a.y + b.y) / 2);
      pinchDistance = distance;
    }
  });

  function releasePointer(event: PointerEvent) {
    if (event.type === 'pointerup' && tapStart) {
      const point = focusAt(event.clientX, event.clientY);
      if (point && event.timeStamp - lastTap < 350) {
        zoomTo(pose.zoom * 0.35, event.clientX, event.clientY, point);
        lastTap = 0;
      } else {
        lastTap = event.timeStamp;
      }
    }
    pointers.delete(event.pointerId);
    tapStart = null;
    pinchDistance = 0;
  }
  canvas.addEventListener('pointerup', releasePointer);
  canvas.addEventListener('pointercancel', releasePointer);

  canvas.addEventListener('wheel', (event) => {
    event.preventDefault();
    // 트랙패드 핀치는 ctrlKey가 켜진 wheel로 들어오고 deltaY가 훨씬 작다.
    const speed = event.ctrlKey ? 0.008 : 0.0018;
    zoomTo(pose.zoom * Math.exp(clamp(event.deltaY, -120, 120) * speed), event.clientX, event.clientY);
  }, { passive: false });

  // ───────── 버튼
  closeUp.addEventListener('click', () => {
    hideHint();
    const reset = zoomedIn();
    Object.assign(pose, reset ? HOME_POSE : lemonCloseUp(renderer.aspect));
    renderer.focusOn(reset ? homeTarget(renderer.aspect) : LEMON_POINT);
    syncCloseUp();
  });

  more.addEventListener('click', () => {
    hideHint();
    morePanel.hidden = !morePanel.hidden;
    more.setAttribute('aria-expanded', String(!morePanel.hidden));
  });

  polygons.addEventListener('click', () => {
    options.polygons = !options.polygons;
    polygons.setAttribute('aria-pressed', String(options.polygons));
    polygons.textContent = options.polygons ? `${renderer.triangleCount.toLocaleString('en')} triangles` : 'Polygons';
    renderer.restart(6);
  });

  function connectChoices(groupId: string, onSelect: (button: HTMLButtonElement) => void) {
    const buttons = [...element(groupId).querySelectorAll('button')];
    for (const button of buttons) {
      button.addEventListener('click', () => {
        for (const other of buttons) other.setAttribute('aria-pressed', String(other === button));
        onSelect(button);
        renderer.restart();
      });
    }
  }
  connectChoices('weather', (button) => {
    options.weather = button.dataset.weather as Weather;
    lightTools.dataset.weather = options.weather;
    sun.disabled = options.weather === 'cloudy';
  });
  connectChoices('views', (button) => { options.view = button.dataset.view as View; });

  sun.addEventListener('input', () => {
    options.sun = sun.valueAsNumber;
    lightTools.style.setProperty('--sun', sun.value);
  });

  // ───────── 실행
  const resolution = new AdaptiveResolution();
  let previousTime = performance.now();
  let relightFrames = 0;
  let countedFrames = 0;
  let countedSeconds = 0;

  function tick(time: number) {
    if (connectionLost) return;
    requestAnimationFrame(tick);
    const seconds = (time - previousTime) / 1000;
    previousTime = time;
    if (document.hidden) return;

    relightFrames = renderer.relighting ? RELIGHT_FRAMES : Math.max(0, relightFrames - 1);
    const interacting = renderer.moving || pointers.size > 0 || relightFrames > 0;
    if (renderer.setScale(resolution.select(interacting), !interacting)) resolution.skip(6);

    const drawn = renderer.draw(Math.min(0.05, seconds));
    status.hidden = true;
    document.body.classList.add('is-ready');
    if (!drawn || seconds > 1) {
      resolution.skip(3);
      return;
    }
    resolution.record(seconds);

    countedSeconds += seconds;
    if (++countedFrames === 20) {
      const framesPerSecond = Math.round(countedFrames / countedSeconds);
      stats.textContent = `${framesPerSecond} fps, ${renderer.outputWidth} × ${renderer.outputHeight} at ${Math.round(renderer.scale * 100)}%`;
      countedFrames = 0;
      countedSeconds = 0;
    }
  }
  requestAnimationFrame(tick);
}

canvas.addEventListener('webglcontextlost', (event) => {
  event.preventDefault();
  connectionLost = true;
  status.hidden = false;
  status.textContent = 'The graphics connection was lost. Reload the page.';
});

try {
  const touch = window.matchMedia('(pointer: coarse)').matches;
  start(new WindowLemonsRenderer(canvas, { touch }), touch);
} catch (error) {
  console.error(error);
  status.textContent = 'This browser can’t run WebGL 2, so the scene can’t be drawn. Try another browser.';
}
