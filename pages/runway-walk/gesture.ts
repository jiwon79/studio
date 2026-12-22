type Wheel = Pick<WheelEvent, 'deltaX' | 'deltaY' | 'deltaMode' | 'timeStamp'>;
const DEGREES_PER_PIXEL = .12, LINE_PIXELS = 33, WHEEL_IDLE_MS = 250, SWIPE_START = 10;

/** Scrolling down turns right. A sideways swipe matches a drag, where the
 * person follows the fingers, so its scroll delta has the opposite sign. */
export function wheelDegrees(event: Wheel, pageHeight: number) {
  const unit = event.deltaMode === 1 ? LINE_PIXELS : event.deltaMode === 2 ? pageHeight : 1;
  const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? -event.deltaX : event.deltaY;
  return delta * unit * DEGREES_PER_PIXEL;
}

/** Trackpads send many deltas smaller than one 5° step. Keep the unrounded
 * angle during one scroll, bounded so overscroll never has to be undone. */
export class WheelTurn {
  private yaw = 0;
  private last = -Infinity;
  move(event: Wheel, current: number, pageHeight: number, min: number, max: number) {
    if (event.timeStamp - this.last > WHEEL_IDLE_MS) this.yaw = current;
    this.last = event.timeStamp;
    this.yaw = Math.max(min, Math.min(max, this.yaw + wheelDegrees(event, pageHeight)));
    return this.yaw;
  }
}

/** Lock a touch to one axis so the arc of a thumb does not cancel its turn. */
export function swipeAxis(dx: number, dy: number): 'x' | 'y' | undefined {
  if (Math.hypot(dx, dy) < SWIPE_START) return;
  return Math.abs(dy) > Math.abs(dx) ? 'y' : 'x';
}
