/** One wingbeat, shared by every specimen. The same curve is evaluated on the
 * CPU for the body and, through FLAP_GLSL, for every point of the wings. */
export const flap = {
  /** Seconds for one full beat. */
  period: 1.15,
  /** Wing angle halfway through the stroke, and how far it swings, in degrees.
   * The wings never close, so the silhouette stays wider than it is tall. */
  middle: 7,
  swing: 34,
  /** Fraction of a beat by which the wing tip and the hindwing trail the root. */
  tipLag: .1,
  hindLag: .07,
};

const SKEW = .045;

/** +1 with the wings together above the body, −1 at the bottom of the stroke.
 * The skew lingers at the top and pushes down faster than it recovers. */
export function stroke(phase: number): number {
  const turn = phase * Math.PI * 2;
  return Math.cos(turn - SKEW * Math.PI * 2 * Math.sin(turn));
}

/** The body sinks as the wings rise and is pushed up by the downstroke. */
export function bodyLift(phase: number): number {
  return -.055 * stroke(phase - .08);
}

/** The nose tips up slightly while the wings push down. */
export function bodyPitch(phase: number): number {
  return .07 * stroke(phase - .3);
}

export const FLAP_GLSL = /* glsl */`
  uniform float uPhase;
  uniform vec2 uStroke;   // middle, swing in radians
  uniform vec2 uLag;      // tip, hindwing

  float strokeAt(float phase) {
    float turn = phase * 6.28318530718;
    return cos(turn - ${(SKEW * Math.PI * 2).toFixed(6)} * sin(turn));
  }

  float wingAngle(float span, float back) {
    return uStroke.x + uStroke.y * strokeAt(uPhase - uLag.x * span * span - uLag.y * back);
  }
`;
