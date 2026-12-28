import { HOME_POSE, MAX_ELEVATION, POSE_KEYS, type Pose } from './view';

/** 화면을 돌릴 때와 손가락으로 벌릴 때는 손에 바로 붙고, 휠로 확대할 때는 미끄러지듯 따라온다. */
const DIRECT = 18;
const GLIDE = 11;

const STILL: Readonly<Pose> = { azimuth: 0, elevation: 0, zoom: 0, x: 0, y: 0, z: 0 };

/** CSS의 cubic-bezier(0.45, 0, 0.2, 1). 천천히 떠나 길게 내려앉는다. */
export function ease(time: number): number {
  if (time <= 0) return 0;
  if (time >= 1) return 1;
  let low = 0;
  let high = 1;
  for (let i = 0; i < 24; i++) {
    const s = (low + high) / 2;
    const x = 3 * (1 - s) * s * ((1 - s) * 0.45 + s * 0.2) + s ** 3;
    if (x < time) low = s;
    else high = s;
  }
  return low * low * (3 - 2 * low);
}

/** 두 구도 사이를 살짝 떠올랐다가 내려앉는 호로 잇는다. */
class Flight {
  private readonly from: Pose;
  private readonly to: Pose;
  private readonly duration: number;
  private readonly lift: number;
  private time = 0;

  constructor(from: Readonly<Pose>, to: Readonly<Pose>) {
    this.from = { ...from };
    this.to = { ...to };
    const travel = Math.abs(Math.log(to.zoom / from.zoom));
    this.duration = 0.55 + 0.35 * travel;
    this.lift = Math.min(0.05 * travel, Math.max(0, MAX_ELEVATION - Math.max(from.elevation, to.elevation)));
  }

  get landed() {
    return this.time >= this.duration;
  }

  /** 도착할 구도에서 아직 얼마나 떨어져 있는지 */
  advance(seconds: number): Pose {
    this.time += seconds;
    const { from, to } = this;
    const progress = ease(this.time / this.duration);
    // 거리를 같은 비율로 줄여야 화면이 고르게 커진다.
    const zoom = from.zoom * (to.zoom / from.zoom) ** progress;
    const zoomChange = to.zoom - from.zoom;
    // 바라보는 점은 거리에 맞춰 옮긴다. 그래야 짚은 곳이 화면에서 벗어나지 않는다.
    const left = Math.abs(zoomChange) > 1e-6 ? (to.zoom - zoom) / zoomChange : 1 - progress;
    return {
      azimuth: (from.azimuth - to.azimuth) * (1 - progress),
      elevation: (from.elevation - to.elevation) * (1 - progress) + this.lift * 4 * progress * (1 - progress),
      zoom: zoom - to.zoom,
      x: (from.x - to.x) * left,
      y: (from.y - to.y) * left,
      z: (from.z - to.z) * left,
    };
  }
}

/** 조작한 구도(pose)를 실제 카메라(current)가 부드럽게 따라가게 한다. */
export class CameraMotion {
  readonly pose: Pose = { ...HOME_POSE };
  readonly current: Pose = { ...HOME_POSE };

  private readonly followed: Pose = { ...HOME_POSE };
  private readonly velocity: Pose = { ...STILL };
  /** 방금 프레임에서 카메라가 실제로 움직인 빠르기 */
  private readonly speed: Pose = { ...STILL };
  private flight: Flight | null = null;
  private zoomRate = GLIDE;
  private moved = false;

  /** 버튼이나 두 번 탭처럼 한 번에 멀리 갈 때. 움직이던 중이면 그 빠르기를 이어받는다. */
  flyTo(pose: Readonly<Pose>) {
    this.flight = new Flight(this.current, pose);
    this.zoomRate = GLIDE;
    Object.assign(this.pose, pose);
    Object.assign(this.followed, pose);
    Object.assign(this.velocity, this.speed);
  }

  /** 사용자가 직접 확대하기 시작하면 날아가던 것을 그 자리에서 멈추고 손을 따라간다. */
  takeOver(byFingers: boolean) {
    this.zoomRate = byFingers ? DIRECT : GLIDE;
    if (!this.flight) return;
    this.flight = null;
    Object.assign(this.pose, this.current);
    Object.assign(this.followed, this.current);
    Object.assign(this.velocity, this.speed);
  }

  /** 카메라가 움직였으면 true */
  update(seconds: number): boolean {
    if (seconds <= 0) return this.moved;
    this.moved = this.flight !== null;
    const offset = this.flight?.advance(seconds) ?? STILL;
    if (this.flight?.landed) this.flight = null;

    // 이만큼 남으면 한 번에 붙인다. 가까이서는 각도가 조금만 달라져도 배경이 크게 움직인다.
    const tolerance = 0.0004 * this.current.zoom;
    for (const key of POSE_KEYS) {
      const rate = key === 'azimuth' || key === 'elevation' ? DIRECT : this.zoomRate;
      const gap = this.followed[key] - this.pose[key];
      if (Math.abs(gap) > tolerance || Math.abs(this.velocity[key]) > tolerance * rate) {
        // 임계 감쇠 용수철. 멈춰 있다가 떠날 때 튀지 않고, 목표를 지나치지도 않는다.
        const pull = (this.velocity[key] + rate * gap) * seconds;
        const decay = Math.exp(-rate * seconds);
        this.followed[key] = this.pose[key] + (gap + pull) * decay;
        this.velocity[key] = (this.velocity[key] - rate * pull) * decay;
        this.moved = true;
      } else {
        if (gap) this.moved = true;
        this.followed[key] = this.pose[key];
        this.velocity[key] = 0;
      }
      const next = this.followed[key] + offset[key];
      this.speed[key] = (next - this.current[key]) / seconds;
      this.current[key] = next;
    }
    return this.moved;
  }
}
