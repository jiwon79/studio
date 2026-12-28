type Mode = 'still' | 'moving';

/** 프레임 시간(초)의 한계: 넘으면 낮추고, 밑돌면 올린다 */
const LIMITS = {
  still: { slow: 0.036, fast: 0.026, target: 0.029, samples: 12 },
  moving: { slow: 0.0192, fast: 0.0179, target: 0.0162, samples: 5 },
} as const;

const MIN_SCALE = 0.5;

/** 화면 해상도는 그대로 두고 내부 렌더링 비율만 기기 속도에 맞춘다. 움직일 때와 멈췄을 때를 따로 기억한다. */
export class AdaptiveResolution {
  private readonly scales: Record<Mode, number> = { still: 0.68, moving: 0.62 };
  private readonly ceilings: Record<Mode, number> = { still: 1, moving: 1 };
  private mode: Mode = 'still';
  private total = 0;
  /** 음수인 동안의 프레임은 전환 직후라 재지 않는다 */
  private count = -6;

  select(moving: boolean): number {
    const mode = moving ? 'moving' : 'still';
    if (mode !== this.mode) {
      this.mode = mode;
      this.skip(3);
    }
    return this.scales[mode];
  }

  skip(frames: number) {
    this.total = 0;
    this.count = -frames;
  }

  record(seconds: number) {
    if (++this.count < 1) return;
    this.total += seconds;
    const { slow, fast, target, samples } = LIMITS[this.mode];
    if (this.count < samples) return;

    const average = this.total / this.count;
    const scale = this.scales[this.mode];
    this.total = 0;
    this.count = 0;
    if (average > slow) {
      if (scale > MIN_SCALE) this.ceilings[this.mode] = Math.max(MIN_SCALE, scale * 0.95);
      this.scales[this.mode] = Math.max(MIN_SCALE, scale * Math.max(0.7, Math.sqrt(target / average)));
      this.count = -2;
    } else if (average < fast) {
      this.scales[this.mode] = Math.min(this.ceilings[this.mode], scale * 1.08);
      this.ceilings[this.mode] = Math.min(1, this.ceilings[this.mode] * 1.002);
    }
  }
}
