export interface Box { left: number; top: number; right: number; bottom: number }

/** Gap between the drawn legs and the marks, arm length, and narrowest marked width (CSS px). */
const PADDING = 9;
const ARM = 13;
const MIN_WIDTH = 62;
/** The marks start this far outside the person and close in. */
const TRAVEL = 12;
const APPEAR_SECONDS = .2;
const FADE_SECONDS = .15;
const FOLLOW_SECONDS = .07;

export const emptyBox = (): Box => ({ left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });

/** Grow the box until it holds an ellipse of the given radii around a point. */
export function includePoint(box: Box, x: number, y: number, radiusX: number, radiusY = radiusX): void {
  box.left = Math.min(box.left, x - radiusX);
  box.top = Math.min(box.top, y - radiusY);
  box.right = Math.max(box.right, x + radiusX);
  box.bottom = Math.max(box.bottom, y + radiusY);
}

/** Add breathing room and keep a person seen edge-on from getting a sliver of a frame. */
export function frameAround(box: Box): Box {
  const extra = PADDING + Math.max(0, MIN_WIDTH - (box.right - box.left) - PADDING * 2) / 2;
  return { left: box.left - extra, top: box.top - PADDING, right: box.right + extra, bottom: box.bottom + PADDING };
}

/** Only the four corners of a rectangle, as one SVG path. */
export function cornerPath({ left, top, right, bottom }: Box, arm = ARM): string {
  return `M${left} ${top + arm}V${top}H${left + arm}`
    + `M${right - arm} ${top}H${right}V${top + arm}`
    + `M${right} ${bottom - arm}V${bottom}H${right - arm}`
    + `M${left + arm} ${bottom}H${left}V${bottom - arm}`;
}

export interface SelectionMarks { index: number; shown: number; box: Box | null }

/**
 * Move the marks on by one frame. `index` is the marked person or -1, and `outline`
 * is their drawn outline relative to their ground point. The last person keeps the
 * marks while they fade.
 */
export function advanceMarks(marks: SelectionMarks, index: number, outline: Box | null, dt: number, instant = false): void {
  if (index >= 0 && outline) {
    const target = frameAround(outline);
    const near = 1 - Math.exp(-dt / FOLLOW_SECONDS);
    const { box } = marks;
    marks.box = box && marks.index === index && marks.shown > 0 && !instant ? {
      left: box.left + (target.left - box.left) * near,
      top: box.top + (target.top - box.top) * near,
      right: box.right + (target.right - box.right) * near,
      bottom: box.bottom + (target.bottom - box.bottom) * near,
    } : target;
    if (marks.index !== index) marks.shown = 0;
    marks.index = index;
  }
  const change = index >= 0 ? dt / APPEAR_SECONDS : -dt / FADE_SECONDS;
  marks.shown = instant ? Number(index >= 0) : Math.max(0, Math.min(1, marks.shown + change));
  if (marks.shown === 0 && index < 0) { marks.index = -1; marks.box = null; }
}

/** Screen-space path and opacity for the current frame, or null when nothing is marked. */
export function drawMarks(marks: SelectionMarks, anchor: { x: number; y: number }): { path: string; opacity: number } | null {
  if (!marks.box || marks.shown <= 0) return null;
  const outside = (1 - marks.shown) ** 3 * TRAVEL;
  return {
    path: cornerPath({
      left: anchor.x + marks.box.left - outside,
      top: anchor.y + marks.box.top - outside,
      right: anchor.x + marks.box.right + outside,
      bottom: anchor.y + marks.box.bottom + outside,
    }),
    opacity: Math.min(1, marks.shown * 1.6),
  };
}
