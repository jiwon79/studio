import { comparisonControls, type PhotoVersion } from './comparison-controls';
import { directionPhotos } from './direction-photos';
import { qualityLibrary } from './quality-library';
import data from './angles.json';
import { prepareLiveDirection } from './live-direction';
import { startupProgress } from './startup-progress';
import { ANGLE_STEP, snapYaw } from './direction-step';
import { swipeAxis, WheelTurn } from './gesture';
import type { AngleFrame } from './angle-match';
import {WalkCoverageError,rebaseWalkState} from './walk-sequencer';
import {clockPhase,createWalkState} from './reference-clock';
import { ReferenceSequencer,cutIndex,cutIndices, type ReferenceCut } from './reference-sequencer';
import referenceMatches from './reference-matches.json';
import {cutPhotoTransform,applyPhotoTransform,IDENTITY_PHOTO} from './photo-registration';

const frames: AngleFrame[] = data.frames;
const sequencer = new ReferenceSequencer(frames, data.holdFrames);
const frameIndices=new Map(frames.map((frame,index)=>[frame,index]));
const surface = document.querySelector<HTMLElement>('#surface')!;
const canvas = document.querySelector<HTMLCanvasElement>('#person')!;
const context = canvas.getContext('2d')!;
const direction = document.querySelector<HTMLOutputElement>('#direction')!;
const status = document.querySelector<HTMLElement>('#status')!;
const loading = document.querySelector<HTMLElement>('#loading')!;
const startup = startupProgress(loading);
const [minYaw, maxYaw] = data.yawRange;
surface.setAttribute('aria-valuemin', String(minYaw));
surface.setAttribute('aria-valuemax', String(maxYaw));
const storageKey = 'runway-walk-direction-v1';
let target = 0, saved: Record<string, unknown> = {};
try {
  const stored = JSON.parse(localStorage.getItem(storageKey) || '{}');
  if (stored && typeof stored === 'object') saved = stored;
  if (typeof saved.angle === 'number' && Number.isFinite(saved.angle)) target = snapYaw(saved.angle, minYaw, maxYaw);
} catch { /* Storage is optional. */ }
const linkedAngle = new URLSearchParams(location.search).get('angle');
if (linkedAngle?.trim() && Number.isFinite(Number(linkedAngle))) target = snapYaw(Number(linkedAngle), minYaw, maxYaw);
function persist() {
  try { localStorage.setItem(storageKey, JSON.stringify({ ...saved, angle: target })); } catch { /* Optional local persistence. */ }
}
function label(value: number) { return `${value < 0 ? '−' : value > 0 ? '+' : ''}${Math.abs(value)}°`; }

const variants = {
  enhanced: qualityLibrary(() => { if (!ready) startup.update(variants.enhanced.statsFor(directionPhotos(target))); }),
  original: qualityLibrary(() => {
    if (ready && pendingVersion === 'original') {
      const stats = variants.original.statsFor(directionPhotos(renderedTarget));
      comparison.progress(Math.floor(stats.loaded / stats.total * 100));
    }
  }, 'original'),
};
let activeVersion: PhotoVersion = 'enhanced';
let photographs = variants.enhanced;
context.imageSmoothingQuality = 'high';
let ready = false;
let playing = !matchMedia('(prefers-reduced-motion: reduce)').matches;
let phase = 0, clock = 0, offset = 0;
let block = sequencer.plan(target, createWalkState());
let renderedTarget = target;
const LOOKAHEAD_CUTS = 8;
let decodeWaits = 0;
let upcoming: ReferenceCut[] = [], planned: ReferenceCut[] = [], bufferPlanned: ReferenceCut[] = [];
let directionLoading: number | undefined;
let generation = 0, stream = 0, filling: number | undefined;
let lastTime = 0, carry = 0;
let drag: { id: number; x: number; y: number; start: number; axis?: 'x' | 'y' } | undefined;
const wheel = new WheelTurn();
let versionRequest = 0;
let pendingVersion: PhotoVersion | undefined;
const comparison = comparisonControls(changeVersion, playing, setPlaying);
function setPlaying(value: boolean) {
  playing = value; carry = 0; lastTime = 0;
  surface.dataset.playing = String(playing);
  status.textContent = playing ? '재생' : '일시정지';
  comparison.playback(playing);
}

/** Keep the current edit moving while the other version downloads. Handoff
 * changes only pixels: the frame ID, live tick and appearance history stay put. */
async function changeVersion(version: PhotoVersion) {
  const epoch = ++versionRequest;
  pendingVersion = undefined;
  const current = () => epoch === versionRequest;
  if (!ready || version === activeVersion) {
    comparison.pending(false); comparison.selected(activeVersion); return;
  }
  pendingVersion = version;
  comparison.pending(true);
  let didFail = false;
  const next = variants[version];
  try {
    while (current()) {
      const yaw = renderedTarget;
      await next.preloadDirection(yaw, () => current() && renderedTarget === yaw);
      if (!current()) return;
      if (yaw !== renderedTarget) continue;
      const indices = [block, ...upcoming].flatMap(cut => cutIndices(cut));
      next.retain(indices);
      await next.prepare(indices);
      if (!current()) return;
      if (yaw !== renderedTarget || ![block, ...upcoming].every(cut => next.available(cutIndices(cut)))) continue;
      generation++; stream++;
      directionLoading = undefined; setBusy(false);
      planned = []; bufferPlanned = [];
      activeVersion = version; photographs = next;
      retainPhotos(); draw();
      comparison.selected(activeVersion);
      void fillBuffer();
      if (target !== renderedTarget) void turn();
      return;
    }
  } catch {
    if (current()) {
      didFail = true;
      status.textContent = '비교 사진을 준비하지 못했어요. 다시 선택해 주세요.';
      comparison.selected(activeVersion);
    }
  } finally {
    if (current()) {
      pendingVersion = undefined;
      if (didFail) comparison.failed(); else comparison.pending(false);
    }
  }
}
function beginFrame(width: number, height: number) {
  const scale = width / data.tileWidth;
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  context.setTransform(scale, 0, 0, height / data.tileHeight, 0, 0);
  context.imageSmoothingQuality = 'high';
  context.clearRect(0, 0, data.tileWidth, data.tileHeight);
  canvas.dataset.pixelScale = String(scale);
}
function paint(row: AngleFrame, yaw: number) {
  const index = frameIndices.get(row)!;
  const image = photographs.image(index);
  if (!image) throw new Error(`Photograph not decoded: ${index}`);
  beginFrame(image.width, image.height);
  const transform = row.posture ? cutPhotoTransform(block, offset, row.posture, phase, yaw) : IDENTITY_PHOTO;
  context.save(); applyPhotoTransform(context, transform);
  context.save(); applyPhotoTransform(context, photographs.registration(index));
  context.drawImage(image, 0, 0, image.width, image.height, 0, 0, data.tileWidth, data.tileHeight);
  context.restore();
  context.restore();canvas.dataset.photoTransform=JSON.stringify(transform);
  direction.value = label(yaw);
  canvas.dataset.sourceFrame = String(row.sourceFrame);
  canvas.dataset.frameIndex = String(frameIndices.get(row)!);
  canvas.dataset.clip = row.clip;
  canvas.dataset.actualYaw = String(row.yaw);
  canvas.dataset.phase = String(phase);
  canvas.dataset.sourcePhase = String(referenceMatches.frames[frameIndices.get(row)!].phase);
  canvas.dataset.referenceError = String(block.referenceError);
  canvas.dataset.selector = referenceMatches.version;
  canvas.dataset.phaseError = String(block.phaseError);
  canvas.dataset.swapped = String(block.swapped);
  canvas.dataset.halfCycle = String(block.halfCycle);
  canvas.dataset.relaxed = String(block.relaxed);
  canvas.dataset.continuation = String(block.sourceContinuation);
  canvas.dataset.cutTick = String(block.before.tick);
  canvas.dataset.clock = String(clock);
  canvas.dataset.quality = activeVersion;
  canvas.dataset.imageFormat = photographs.format;
  canvas.dataset.gptRestored = String(!['original', 'sharpened'].includes(photographs.provider(index)));
  canvas.dataset.qualityProvider = photographs.provider(index);
  canvas.dataset.decodedPhotos = String(photographs.decoded);
  canvas.dataset.bufferedFrames = String(upcoming.reduce((sum,cut)=>sum+cut.count,0));
  canvas.dataset.directionLoading = String(directionLoading !== undefined);
  canvas.dataset.requestedYaw = String(target);
}
function draw() {
  paint(frames[cutIndex(block, Math.min(offset, block.count - 1))], renderedTarget);
}
async function prepare(candidate: typeof block) {
  await photographs.prepare(cutIndices(candidate));
}
function retainPhotos() {
  photographs.retain([block, ...upcoming, ...planned, ...bufferPlanned].flatMap(candidate => cutIndices(candidate)));
}
/** Keep almost a second of complete appearances decoded ahead of playback. */
async function fillBuffer() {
  const epoch = stream;
  if (filling === epoch) return;
  filling = epoch;
  try {
    while (upcoming.length < LOOKAHEAD_CUTS && epoch === stream) {
      const candidate = sequencer.plan(renderedTarget, (upcoming[upcoming.length - 1] ?? block).after);
      bufferPlanned = [candidate]; retainPhotos();
      await prepare(candidate);
      if (epoch !== stream) return;
      upcoming.push(candidate); bufferPlanned = []; retainPhotos();
    }
  } catch(error) { if (epoch === stream) failed(error); }
  finally { if (filling === epoch) filling = undefined; }
}
function failed(error?:unknown) {
  playing = false; comparison.playback(false);
  surface.dataset.playing = 'false';
  surface.setAttribute('aria-busy', 'false');
  status.textContent = error instanceof WalkCoverageError?'이 각도의 보행 소스가 부족해 재생을 멈췄어요. 다른 각도를 선택해 주세요.':'프레임을 불러오지 못했어요. 새로고침해 주세요.';
  if (!ready) startup.fail();
}
function setBusy(value: boolean) { surface.setAttribute('aria-busy', String(value)); }
function announceAngle() {
  surface.setAttribute('aria-valuenow', String(target));
  surface.setAttribute('aria-valuetext', label(target));
}
function candidateAvailable(candidate: ReferenceCut) {
  return photographs.available(cutIndices(candidate));
}
/** Decode the new view while the current HD sequence keeps playing. Only the
 * small entry window is needed to turn; the regular buffer fills afterwards. */
async function startDirection() {
  const epoch = ++generation, requested = target;
  directionLoading = epoch;
  try {
    // The current direction keeps walking until every photo of the next is here.
    const { loaded, total } = photographs.statsFor(directionPhotos(requested));
    setBusy(!ready || loaded < total);
    await photographs.preloadDirection(requested, () => epoch === generation);
    if (epoch !== generation) return;
    const sequence = await prepareLiveDirection({
      current: () => epoch === generation && requested === target,
      plan: () => {
        // Re-plan at the live tick after decoding. Speculative frames never
        // become displayed history, and a slow decode cannot rewind the gait.
        let state = ready ? rebaseWalkState(sequencer.afterFrames(block, offset + 1), clock) : createWalkState();
        const sequence: ReferenceCut[] = [];
        for (let index = 0; index <= (ready ? 1 : LOOKAHEAD_CUTS); index++) {
          const candidate = sequencer.plan(requested, state);
          sequence.push(candidate); state = candidate.after;
        }
        planned = sequence; retainPhotos();
        if (!ready) startup.prepare(sequence.filter(candidate => candidateAvailable(candidate)).length, sequence.length);
        return sequence;
      },
      available: candidate => candidateAvailable(candidate),
      prepare: async candidate => {
        await prepare(candidate);
        if (!ready && epoch === generation) startup.prepare(planned.filter(cut => candidateAvailable(cut)).length, planned.length);
      },
    });
    // Await itself yields, so recheck cancellation before installing the edit.
    if (!sequence || epoch !== generation || requested !== target) return;
    block = sequence[0]; upcoming = sequence.slice(1);
    planned = []; bufferPlanned = []; stream++;
    renderedTarget = requested;
    directionLoading = undefined;
    offset = 0; phase = clockPhase(clock);
    retainPhotos();
    if (ready) { draw(); loading.hidden = true; }
    void fillBuffer();
  } catch (error) { if (epoch === generation) throw error; }
  finally {
    if (directionLoading === epoch) directionLoading = undefined;
    if (ready && epoch === generation) setBusy(false);
  }
}
/** A failed download must not stop the direction that is already playing. */
async function turn() {
  try { await startDirection(); }
  catch (error) {
    if (error instanceof WalkCoverageError) { failed(error); return; }
    target = renderedTarget; announceAngle(); persist();
    status.textContent = '이 각도의 사진을 불러오지 못했어요. 다시 돌려 주세요.';
  }
}
function setAngle(value: number) {
  const next = snapYaw(value, minYaw, maxYaw);
  const changed = next !== target;
  target = next;
  announceAngle();
  if (ready && changed) {
    surface.dataset.turned = 'true';
    void turn();
  }
  return changed;
}
surface.addEventListener('pointerdown', event => {
  if (!ready || !event.isPrimary || (event.pointerType === 'mouse' && event.button !== 0)) return;
  drag = { id: event.pointerId, x: event.clientX, y: event.clientY, start: target, axis: event.pointerType === 'mouse' ? 'x' : undefined };
  surface.dataset.dragging = 'true';
  surface.setPointerCapture(event.pointerId);
});
surface.addEventListener('pointermove', event => {
  if (!drag || drag.id !== event.pointerId) return;
  const dx = event.clientX - drag.x, dy = event.clientY - drag.y;
  drag.axis ??= swipeAxis(dx, dy);
  if (!drag.axis) return;
  const distance = Math.min(640, Math.max(320, surface.clientWidth * .85));
  // Swiping up is scrolling down, so both turn the same way.
  setAngle(drag.start + (drag.axis === 'x' ? dx : -dy) / distance * (maxYaw - minYaw));
});
surface.addEventListener('wheel', event => {
  if (event.ctrlKey) return; // Browser zoom.
  event.preventDefault();
  if (!ready || drag) return;
  if (setAngle(wheel.move(event, target, surface.clientHeight, minYaw, maxYaw))) persist();
}, { passive: false });
function endDrag(event: PointerEvent) {
  if (drag?.id !== event.pointerId) return;
  drag = undefined;
  surface.dataset.dragging = 'false';
  persist();
}
surface.addEventListener('pointerup', endDrag);
surface.addEventListener('pointercancel', endDrag);
surface.addEventListener('lostpointercapture', endDrag);
surface.addEventListener('keydown', event => {
  if (!ready) return;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
    event.preventDefault();
    setAngle(target + (event.key === 'ArrowRight' ? 1 : -1) * ANGLE_STEP);
    persist();
  } else if (event.key === 'Home') {
    event.preventDefault(); setAngle(0); persist();
  } else if (event.code === 'Space') {
    event.preventDefault(); setPlaying(!playing);
  }
});
window.addEventListener('blur', () => {
  drag = undefined;
  surface.dataset.dragging = 'false';
});
document.addEventListener('visibilitychange', () => { lastTime = 0; carry = 0; });
function tick(time: number) {
  if (ready && playing && !document.hidden) {
    carry += lastTime ? Math.min((time - lastTime) / 1000, 0.12) : 0;
    while (carry >= 1 / data.fps) {
      carry -= 1 / data.fps;
      if (offset + 1 < block.count) {
        offset++;
      } else {
        const next = upcoming.shift();
        // Slow decoding never advances the clock behind a repeated still.
        if (!next) { canvas.dataset.decodeWaits = String(++decodeWaits); carry = 0; void fillBuffer(); break; }
        block = next; offset = 0;
        retainPhotos(); void fillBuffer();
      }
      clock++; phase = clockPhase(clock);
      draw();
    }
  }
  lastTime = time;
  requestAnimationFrame(tick);
}
async function load() {
  try {
    surface.dataset.playing = 'false';
    document.body.dataset.booting = 'true'; loading.hidden = false;
    startup.update(photographs.statsFor(directionPhotos(target)));
    await photographs.open();
    await startDirection();
    startup.update(photographs.statsFor(directionPhotos(target)));
    if (!photographs.image(block.start)) throw new Error('Initial frame decode failed');
    ready = true;
    surface.dataset.readyAt = String(performance.now());
    draw();
    setBusy(false);
    startup.finish();
    surface.dataset.playing = String(playing);
    requestAnimationFrame(tick);
    void variants.enhanced.preloadRest(() => target);
  } catch(error) { failed(error); }
}
document.querySelector('#loading-retry')!.addEventListener('click', () => location.reload());
setAngle(target); void load();
