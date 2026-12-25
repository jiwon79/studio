/** Tilt turns around the wing-to-wing axis, so the silhouette stays wide all the
 * way round. Swing is a limited sideways turn on top of it. */
export const START_TILT = 56;
export const MAX_SWING = 36;
const DRAG_DEGREES = 210;   // for a drag across the shorter side of the screen
const WHEEL_DEGREES = .16;  // per wheel pixel
const GLIDE = 3.2;          // how quickly momentum fades, per second
const FOLLOW = 16;          // how quickly the picture catches up with the input

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));

/** Any angle as −180…180. */
export function wrapDegrees(value: number): number {
  return ((value + 180) % 360 + 360) % 360 - 180;
}

export function wheelPixels(event: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, pageHeight: number): number {
  const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? pageHeight : 1;
  return clamp(event.deltaY * unit, 240);
}

export class Turn {
  tilt = START_TILT;
  swing = 0;
  private targetTilt = START_TILT;
  private targetSwing = 0;
  private momentum = 0;
  private held = false;

  grab() { this.held = true; this.momentum = 0; }

  /** Dragging down rolls the near side down, like turning a ball. */
  drag(dx: number, dy: number, seconds: number, size: number) {
    const scale = DRAG_DEGREES / size;
    this.targetTilt -= dy * scale;
    this.targetSwing = clamp(this.targetSwing + dx * scale, MAX_SWING);
    const speed = -dy * scale / Math.max(seconds, 1 / 240);
    this.momentum += (speed - this.momentum) * Math.min(1, seconds * 24);
  }

  release(idleSeconds: number) {
    this.held = false;
    if (idleSeconds > .08) this.momentum = 0;
    this.momentum = clamp(this.momentum, 540);
  }

  /** Scrolling down matches swiping up. */
  scroll(pixels: number) {
    this.momentum = 0;
    this.targetTilt += pixels * WHEEL_DEGREES;
  }

  nudge(tilt: number, swing: number) {
    this.momentum = 0;
    this.targetTilt += tilt;
    this.targetSwing = clamp(this.targetSwing + swing, MAX_SWING);
  }

  /** Return to the opening view by the shortest way round. */
  reset() {
    this.momentum = 0;
    this.targetTilt += wrapDegrees(START_TILT - this.targetTilt);
    this.targetSwing = 0;
  }

  step(seconds: number) {
    if (!this.held) {
      this.targetTilt += this.momentum * seconds;
      this.momentum *= Math.exp(-GLIDE * seconds);
    }
    const follow = 1 - Math.exp(-FOLLOW * seconds);
    this.tilt += (this.targetTilt - this.tilt) * follow;
    this.swing += (this.targetSwing - this.swing) * follow;
  }

  get target() { return wrapDegrees(this.targetTilt); }
}
