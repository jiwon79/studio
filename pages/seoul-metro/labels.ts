import { depthLabel, isUnderground, type LineId, type Network, type PathPoint, type Route, type Station } from './network';
import { type MetroScene, RIVER_LEVEL, type Spot, STATION_RADIUS, stationPoint } from './scene';
import { clamp } from './tour';

const FONT = "'Metro Label', 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
const INK = '#17191f';
const GUESS = '#7a7f8c';
const PAPER = 'rgba(253, 253, 254, 0.94)';

/** 제목과 단추가 놓이는 화면 위쪽 높이 px */
const TOP_MARGIN = 100;

type Member = { line: LineId; station: Station; point: PathPoint };
type Label = { name: string; en: string; members: Member[]; transfer: boolean };
type Badge = { line: LineId; name: string; color: string; point: PathPoint };
type Box = [left: number, top: number, right: number, bottom: number];
type Placed = Spot & { rank: number; member: Member; label: Label };

/** 한강 글자를 놓는 자리: 가양, 마포, 반포, 잠실 */
const RIVER_SPOTS: PathPoint[] = [[-11.6, 5.1, RIVER_LEVEL], [-4, 0.5, RIVER_LEVEL], [0.9, -1.6, RIVER_LEVEL], [8.8, -0.35, RIVER_LEVEL]];

const overlaps = (a: Box, b: Box): boolean => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];

function collectLabels({ routes, transfers }: Network): Label[] {
  const member = (route: Route, index: number): Member => ({ line: route.line, station: route.stations[index], point: stationPoint(route, index) });
  const grouped = new Set<string>();
  const labels: Label[] = transfers.map((members) => {
    for (const [route, station] of members) grouped.add(`${route}:${station}`);
    const all = members.map(([route, station]) => member(routes[route], station));
    return { name: all[0].station.name, en: all[0].station.en, members: all, transfer: new Set(all.map(({ line }) => line)).size > 1 };
  });
  routes.forEach((route, routeIndex) => route.stations.forEach((station, index) => {
    if (grouped.has(`${routeIndex}:${index}`)) return;
    labels.push({ name: station.name, en: station.en, members: [member(route, index)], transfer: false });
  }));
  return labels;
}

/** 노선 번호판은 양 끝 역에, 순환선은 네 방향에 나눠 단다. */
function collectBadges({ routes, lines }: Network): Badge[] {
  return routes.filter((route) => !route.branch).flatMap((route) => {
    const last = route.stations.length - 1;
    const stops = route.loop ? [0, 0.25, 0.5, 0.75].map((part) => Math.round(last * part)) : [0, last];
    const line = lines.find(({ id }) => id === route.line);
    if (!line) return [];
    return stops.map((stop) => ({ line: line.id, name: line.name, color: line.color, point: stationPoint(route, stop) }));
  });
}

export class Labels {
  private readonly context: CanvasRenderingContext2D;
  private readonly labels: Label[];
  private readonly badges: Badge[];
  private readonly widths = new Map<string, number>();
  private width = 1;
  private height = 1;
  private pixelRatio = 1;

  constructor(private readonly canvas: HTMLCanvasElement, network: Network) {
    const context = canvas.getContext('2d');
    if (!context) throw new Error('2D 캔버스를 만들 수 없습니다.');
    this.context = context;
    this.labels = collectLabels(network);
    this.badges = collectBadges(network);
  }

  resize(width: number, height: number, pixelRatio: number): void {
    this.width = width;
    this.height = height;
    this.pixelRatio = pixelRatio;
    this.canvas.width = Math.round(width * pixelRatio);
    this.canvas.height = Math.round(height * pixelRatio);
  }

  /** 글꼴을 다 받은 뒤 글자 폭을 다시 잰다. */
  remeasure(): void {
    this.widths.clear();
  }

  private measure(text: string, weight: number): number {
    const key = `${weight}${text}`;
    let width = this.widths.get(key);
    if (width === undefined) {
      this.context.font = `${weight} 100px ${FONT}`;
      width = this.context.measureText(text).width / 100;
      this.widths.set(key, width);
    }
    return width;
  }

  private text(content: string, x: number, y: number, size: number, weight: number, color: string): void {
    const { context } = this;
    context.font = `${weight} ${size}px ${FONT}`;
    context.lineWidth = Math.max(2.5, size * 0.24);
    context.strokeStyle = PAPER;
    context.strokeText(content, x, y);
    context.fillStyle = color;
    context.fillText(content, x, y);
  }

  draw(scene: MetroScene, active: LineId | null, distance: number, lineColor: string): void {
    const { context } = this;
    context.setTransform(this.pixelRatio, 0, 0, this.pixelRatio, 0, 0);
    context.clearRect(0, 0, this.width, this.height);
    context.textAlign = 'center';
    context.textBaseline = 'alphabetic';
    context.lineJoin = 'round';

    this.drawRiver(scene, active, distance);
    const taken: Box[] = [];
    this.drawBadges(scene, active, distance, taken);
    const limit = active ? distance * 2.6 + 1 : Infinity;
    const placed: Placed[] = [];
    for (const label of this.labels) {
      const mine = label.members.find(({ line }) => line === active);
      const member = mine ?? label.members.reduce((a, b) => (b.point[2] > a.point[2] ? b : a));
      const spot = scene.locate(member.point);
      if (!spot || spot.depth > limit || spot.x < -60 || spot.x > this.width + 60 || spot.y < -20 || spot.y > this.height + 60) continue;
      placed.push({ ...spot, member, label, rank: (mine ? 0 : 1000) + (label.transfer ? 0 : 400) + spot.depth * (active ? 60 : 1) });
    }
    placed.sort((a, b) => a.rank - b.rank);

    for (const { x, y, depth, scale, member, label } of placed) {
      const mine = member.line === active;
      const near = distance / depth;
      const size = clamp((mine ? 17 : 13) * near ** 0.9, mine ? 11 : 9.5, mine ? 30 : 24);
      const small = size * 0.62;
      const showDetail = small >= 7.5;
      const tall = size + (showDetail ? small * 1.15 : 0);
      const half = Math.max(this.measure(label.name, 750) * size, showDetail ? this.measure(label.en, 550) * small : 0) / 2;
      const ball = Math.max(STATION_RADIUS * scale, 1.5);
      // 지금 보는 노선의 지하역은 위로 땅까지의 길이를 재므로 이름을 아래에 둔다.
      const measured = mine && isUnderground(member.station);
      const options = measured ? [y + ball + tall + size * 0.1, y - ball - size * 0.3] : [y - ball - size * 0.3];
      const fit = options.map((bottom) => ({ bottom, box: [x - half - 2, bottom - tall, x + half + 2, bottom + 2] as Box }))
        .find(({ box }) => !taken.some((other) => overlaps(box, other)));
      if (!fit) continue;
      taken.push(fit.box);
      context.globalAlpha = clamp(1.25 - depth / (distance * 3.2), mine ? 0.75 : 0.35, mine || !active ? 1 : 0.85);
      if (showDetail) this.text(label.en, x, fit.bottom - small * 0.12, small, 550, '#5a5f6b');
      this.text(label.name, x, showDetail ? fit.bottom - small * 1.15 : fit.bottom, size, 750, INK);
      if (measured) this.drawDepth(scene, member, { x, y: y - ball }, size * 0.74, lineColor, taken);
    }
    context.globalAlpha = 1;
  }

  /** 땅에서 레일까지의 깊이를 재는 선 위에 숫자를 적는다. */
  private drawDepth(scene: MetroScene, { station, point }: Member, rail: { x: number; y: number }, size: number, color: string, taken: Box[]): void {
    const top = scene.locate([point[0], point[1], station.ground]);
    if (!top || size < 8.5) return;
    const content = depthLabel(station);
    const half = (this.measure(content, 700) * size) / 2;
    // 아주 깊은 역은 선이 화면 위로 벗어난다. 그때는 선을 따라 내려와 보이는 곳에 적는다.
    const end = top.y - size * 0.35;
    const bottom = Math.max(end, TOP_MARGIN);
    if (bottom > rail.y - size) return;
    const x = bottom === end ? top.x : top.x + ((rail.x - top.x) * (bottom - top.y)) / (rail.y - top.y);
    const box: Box = [x - half, bottom - size, x + half, bottom];
    if (taken.some((other) => overlaps(box, other))) return;
    taken.push(box);
    this.text(content, x, bottom, size, 700, station.guess ? GUESS : color);
  }

  private drawRiver(scene: MetroScene, active: LineId | null, distance: number): void {
    const { context } = this;
    for (const point of RIVER_SPOTS) {
      const spot = scene.locate(point);
      if (!spot || (active && spot.depth > distance * 1.9)) continue;
      const size = clamp(spot.scale * 0.34, 11, 64);
      context.globalAlpha = clamp(1.3 - spot.depth / (distance * 3), 0.25, 0.8);
      context.font = `700 ${size}px ${FONT}`;
      context.fillStyle = '#4fb3bf';
      context.fillText('한강', spot.x, spot.y + size * 0.35);
    }
    context.globalAlpha = 1;
  }

  private drawBadges(scene: MetroScene, active: LineId | null, distance: number, taken: Box[]): void {
    const { context } = this;
    const order = [...this.badges].sort((a, b) => Number(b.line === active) - Number(a.line === active));
    for (const badge of order) {
      const spot = scene.locate(badge.point);
      if (!spot || (active && spot.depth > distance * 3.4)) continue;
      const size = clamp((15 * distance) / spot.depth, 10, 24);
      const text = badge.name;
      const width = this.measure(text, 800) * size + size * 0.9;
      const height = size * 1.55;
      const left = spot.x + size * 0.7;
      const top = spot.y + size * 0.3;
      const box: Box = [left, top, left + width, top + height];
      if (taken.some((other) => overlaps(box, other))) continue;
      taken.push(box);
      context.globalAlpha = active && badge.line !== active ? 0.7 : 1;
      context.fillStyle = badge.color;
      context.beginPath();
      context.roundRect(left, top, width, height, size * 0.35);
      context.fill();
      context.fillStyle = '#fff';
      context.font = `800 ${size}px ${FONT}`;
      context.fillText(text, left + width / 2, top + height / 2 + size * 0.36);
    }
    context.globalAlpha = 1;
  }
}
