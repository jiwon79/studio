/// <reference types="vite/client" />
import GUI from 'lil-gui';
import { exposeGuiInDebugMode } from '../../common/debug';
import data from './specimens.json';
import { flap } from './flap';
import { Library } from './library';
import { Player } from './player';
import { Renderer } from './renderer';
import { hueOrder, mixOrder, type Order, type Specimen } from './sequence';
import { START_TILT, Turn, wheelPixels } from './turn';

const files = import.meta.glob<string>('./assets/specimens/*.webp', { eager: true, query: '?url', import: 'default' });
const urls = Object.fromEntries(Object.entries(files).map(([path, url]) => [path.split('/').pop()!.replace('.webp', ''), url]));
const specimens: Specimen[] = data.specimens;

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const surface = element('surface'), species = element<HTMLOutputElement>('species'), status = element('status');
const progress = element<HTMLProgressElement>('progress'), error = element('error');

const START_COUNT = 12;
const orders: Record<Order, Specimen[]> = { mix: mixOrder(specimens), hue: hueOrder(specimens) };
const settings = { order: 'mix' as Order, hold: 3 };
const library = new Library(urls);
const renderer = new Renderer(element<HTMLCanvasElement>('view'), data);
const player = new Player(library, renderer, data, specimen => { species.value = specimen.name; });
const turn = new Turn();

let ready = false, last = 0, phase = 0;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let resting = false;

function resize() {
  const span = renderer.resize(surface.clientWidth, surface.clientHeight);
  player.scale = Math.min(1, Math.max(.4, span / (data.halfSpan * 2) * 1.1));
}

function download() {
  error.hidden = true;
  library.download(orders[settings.order]);
}

library.onProgress = () => {
  const count = library.readyCount(orders[settings.order]);
  progress.value = Math.min(100, count / START_COUNT * 100);
  player.available = count;
  if (count < Math.min(START_COUNT, specimens.length) || ready) return;
  ready = true;
  void player.start(orders[settings.order], count).then(() => {
    document.body.dataset.booting = 'false';
    requestAnimationFrame(frame);
  });
};
library.onFailure = () => { if (!ready) error.hidden = false; };

function announce() {
  const tilt = Math.round(turn.target);
  surface.setAttribute('aria-valuenow', String(tilt));
  surface.setAttribute('aria-valuetext', `${tilt}°`);
  surface.dataset.turned = 'true';
}

function rest(value: boolean) {
  resting = value;
  surface.dataset.resting = String(value);
  surface.dataset.turned = 'true';
  status.textContent = value ? `${player.current?.name}에서 멈춤` : '다시 바뀌는 중';
}

function play(value: boolean) {
  playing = value;
  status.textContent = value ? '재생' : '일시정지';
}

function frame(time: number) {
  requestAnimationFrame(frame);
  const seconds = last ? Math.min((time - last) / 1000, .1) : 0;
  last = time;
  turn.step(seconds);
  if (playing) phase = (phase + seconds / flap.period) % 1;
  player.step(playing && !resting ? seconds : 0, settings.hold / 25);
  renderer.draw(phase, turn.tilt, turn.swing);
}

let drag: { id: number; x: number; y: number; time: number; began: number; moved: number } | undefined;

surface.addEventListener('pointerdown', event => {
  if (!ready || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, began: event.timeStamp, moved: 0 };
  surface.setPointerCapture(event.pointerId);
  surface.dataset.dragging = 'true';
  turn.grab();
});

surface.addEventListener('pointermove', event => {
  if (drag?.id !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.moved += Math.hypot(dx, dy);
  turn.drag(dx, dy, (event.timeStamp - drag.time) / 1000, Math.min(surface.clientWidth, surface.clientHeight));
  Object.assign(drag, { x: event.clientX, y: event.clientY, time: event.timeStamp });
  if (drag.moved > 6) announce();
});

function endDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  const tapped = event.type === 'pointerup' && drag.moved < 6 && event.timeStamp - drag.began < 400;
  turn.release((event.timeStamp - drag.time) / 1000);
  drag = undefined;
  surface.dataset.dragging = 'false';
  if (tapped) rest(!resting);
}
surface.addEventListener('pointerup', endDrag);
surface.addEventListener('pointercancel', endDrag);
surface.addEventListener('lostpointercapture', endDrag);

surface.addEventListener('wheel', event => {
  if (event.ctrlKey) return; // Browser zoom.
  event.preventDefault();
  if (!ready || drag) return;
  turn.scroll(wheelPixels(event, surface.clientHeight));
  announce();
}, { passive: false });

surface.addEventListener('keydown', event => {
  if (!ready) return;
  const moves: Record<string, [number, number]> = { ArrowUp: [-10, 0], ArrowDown: [10, 0], ArrowLeft: [0, -10], ArrowRight: [0, 10] };
  if (moves[event.key]) { turn.nudge(...moves[event.key]); announce(); }
  else if (event.key === 'Home') { turn.reset(); announce(); }
  else if (event.key === 'Enter') rest(!resting);
  else if (event.code === 'Space') play(!playing);
  else return;
  event.preventDefault();
});

const gui = new GUI({ title: 'Butterfly Flap' });
gui.add(settings, 'order', { '섞기': 'mix', '색 순서': 'hue' }).name('순서').onChange((order: Order) => {
  library.download(orders[order]);
  player.reorder(orders[order], library.readyCount(orders[order]));
});
gui.add(settings, 'hold', 1, 12, 1).name('한 마리 길이 (1/25초)');
gui.add(flap, 'period', .5, 3, .05).name('날갯짓 (초)');
gui.add(flap, 'middle', -10, 45, 1).name('날개 중심 각도');
gui.add(flap, 'swing', 0, 70, 1).name('날개 폭');
gui.add(flap, 'tipLag', 0, .3, .01).name('날개 끝 휘어짐');
gui.add(flap, 'hindLag', 0, .3, .01).name('뒷날개 지연');
gui.add(renderer.look, 'shadow', 0, 1, .01).name('그림자');
gui.add(renderer.look, 'depth', 0, 2, .01).name('종이와의 거리');
exposeGuiInDebugMode(gui);

element('retry').addEventListener('click', download);
window.addEventListener('resize', resize);
surface.setAttribute('aria-valuenow', String(START_TILT));
resize();
download();
