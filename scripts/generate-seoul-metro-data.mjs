// 서울교통공사 역사심도정보(CSV)와 OpenStreetMap 노선 선형을 합쳐
// pages/seoul-metro/assets/network.json을 만든다.
//
//   node scripts/generate-seoul-metro-data.mjs            캐시가 있으면 캐시로 생성
//   node scripts/generate-seoul-metro-data.mjs --refresh  원본을 다시 내려받아 생성
//
// 원본은 .cache/seoul-metro/에 두고 커밋하지 않는다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache/seoul-metro');
const OUTPUT = join(ROOT, 'pages/seoul-metro/assets/network.json');
const REFRESH = process.argv.includes('--refresh');

// 심도정보의 지반고·레일면고는 해발고도에 100.3m를 더한 값이다.
const DATUM = 100.3;
const ORIGIN = { lat: 37.53, lon: 126.99 };
const SAMPLE_SPACING = 0.06; // km
const BOUNDS = { minX: -24, maxX: 27, minY: -17, maxY: 24 };

const OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

// 심도정보가 있는 구간만 그린다. 1·3·4·8·9호선은 서울교통공사 구간으로 자른다.
const ROUTES = [
  { line: '1', relation: 11079448, from: '서울역', to: '청량리', reverse: true },
  { line: '2', relation: 2404374, loop: true },
  { line: '2', relation: 4729405, branch: '성수지선' },
  { line: '2', relation: 4729407, branch: '신정지선' },
  { line: '3', relation: 443803, from: '지축', to: '오금' },
  { line: '4', relation: 13675922, from: '남태령', to: '불암산', reverse: true },
  { line: '5', relation: 12497486 },
  { line: '5', relation: 4744338, branch: '마천지선' },
  { line: '6', relation: 12080315 },
  { line: '7', relation: 10727493 },
  { line: '8', relation: 2718901, from: '암사', to: '모란' },
  { line: '9', relation: 2718888, from: '언주', to: '중앙보훈병원' },
];

// 심도정보의 옛 이름·약칭 → 지금 역 이름
const RENAMED = {
  '1:서울': '서울역', '2:을지3가': '을지로3가', '2:을지4가': '을지로4가', '2:구로디지털': '구로디지털단지',
  '4:당고개': '불암산', '4:미아삼거리': '미아사거리', '5:애오게': '애오개', '5:동대문운동장': '동대문역사문화공원',
  '5:둔촌': '둔촌동', '6:DMC': '디지털미디어시티', '7:뚝섬유원지': '자양', '7:숭실대': '숭실대입구',
  '7:신대방': '신대방삼거리', '7:광명': '광명사거리',
};
// 이름은 다르지만 갈아탈 수 있는 역
const TRANSFER_ALIAS = { 이수: '총신대입구' };

async function cached(name, load) {
  const path = join(CACHE, name);
  if (!REFRESH && existsSync(path)) return readFileSync(path);
  mkdirSync(CACHE, { recursive: true });
  const body = await load();
  writeFileSync(path, body);
  return body;
}

async function downloadDepth(infId, seq, infSeq) {
  const response = await fetch('https://datafile.seoul.go.kr/bigfile/iot/inf/nio_download.do?&useCache=false', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', referer: 'https://data.seoul.go.kr/' },
    body: new URLSearchParams({ infId, seqNo: '', seq, infSeq }),
  });
  if (!response.ok) throw new Error(`심도정보 다운로드 실패: ${infId} ${response.status}`);
  return Buffer.from(await response.arrayBuffer());
}

async function overpass(query) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    for (const host of OVERPASS) {
      try {
        const response = await fetch(`${host}?${new URLSearchParams({ data: query })}`, { signal: AbortSignal.timeout(40_000) });
        const body = await response.text();
        if (response.ok && body.startsWith('{') && !body.includes('"remark"')) return Buffer.from(body);
      } catch { /* 다음 서버로 넘어간다 */ }
    }
  }
  throw new Error('Overpass 서버가 모두 응답하지 않습니다.');
}

function parseDepth(buffer) {
  const text = new TextDecoder('euc-kr').decode(buffer);
  const rows = text.split(/\r?\n/).slice(1).filter(Boolean);
  const stations = new Map();
  for (const row of rows) {
    const cells = row.match(/("([^"]*)"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, '').replace(/^"|"$/g, '').trim());
    const [, line, rawName, level, , ground, rail] = cells;
    if (!Number.isFinite(Number.parseFloat(rail))) continue;
    const name = RENAMED[`${line}:${rawName}`] ?? rawName;
    stations.set(`${line}:${name}`, { level, ground: Number(ground) - DATUM, rail: Number(rail) - DATUM });
  }
  return stations;
}

const project = ({ lat, lon }) => [
  (lon - ORIGIN.lon) * 111.320 * Math.cos((ORIGIN.lat * Math.PI) / 180),
  (lat - ORIGIN.lat) * 110.574,
];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (value, digits = 3) => Number(value.toFixed(digits));
const cleanName = (name) => name.replace(/\s*\(.*\)\s*/, '').replace(/(?<!^Seoul) Station$/, '').trim();

/** 관계에 나열된 way를 끝점이 이어지도록 뒤집어 하나의 선으로 만든다. */
function stitch(ways) {
  const same = (a, b) => a.lat === b.lat && a.lon === b.lon;
  const output = [];
  ways.forEach((way, index) => {
    let points = way.geometry;
    if (output.length > 0) {
      if (!same(points[0], output.at(-1))) points = [...points].reverse();
      if (!same(points[0], output.at(-1))) throw new Error(`선형이 끊겼습니다: way ${way.ref}`);
      output.push(...points.slice(1));
      return;
    }
    const next = ways[index + 1]?.geometry;
    if (next && (same(points[0], next[0]) || same(points[0], next.at(-1)))) points = [...points].reverse();
    output.push(...points);
  });
  return output.map(project);
}

function chainages(points) {
  const result = [0];
  for (let index = 1; index < points.length; index += 1) result.push(result[index - 1] + distance(points[index], points[index - 1]));
  return result;
}

/** from 이후에서 역에 가장 가까운 선형 위 거리. 6호선 응암처럼 두 번 지나는 역이 있어 순서를 지킨다. */
function locate(point, points, lengths, from, limit) {
  let best = { gap: Infinity, at: from };
  for (let index = 1; index < points.length; index += 1) {
    if (lengths[index] < from) continue;
    if (lengths[index - 1] > from + limit) break;
    const a = points[index - 1];
    const b = points[index];
    const length = lengths[index] - lengths[index - 1] || 1e-9;
    const t = Math.min(1, Math.max(0, ((point[0] - a[0]) * (b[0] - a[0]) + (point[1] - a[1]) * (b[1] - a[1])) / (length * length)));
    const gap = distance(point, [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    if (gap < best.gap - 1e-6) best = { gap, at: lengths[index - 1] + length * t };
  }
  return best;
}

function pointAt(at, points, lengths) {
  let low = 0;
  let high = lengths.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (lengths[middle] <= at) low = middle;
    else high = middle;
  }
  const t = Math.min(1, Math.max(0, (at - lengths[low]) / (lengths[high] - lengths[low] || 1)));
  return [points[low][0] + (points[high][0] - points[low][0]) * t, points[low][1] + (points[high][1] - points[low][1]) * t];
}

/** 역 높이를 지나면서 역 사이에서 더 솟거나 꺼지지 않는 단조 3차 보간(PCHIP). */
function monotoneCurve(xs, ys) {
  const slopes = xs.slice(1).map((x, index) => (ys[index + 1] - ys[index]) / (x - xs[index]));
  const tangents = xs.map((_, index) => {
    if (index === 0 || index === xs.length - 1) return 0;
    const before = slopes[index - 1];
    const after = slopes[index];
    if (before * after <= 0) return 0;
    const h0 = xs[index] - xs[index - 1];
    const h1 = xs[index + 1] - xs[index];
    return (3 * (h0 + h1)) / ((2 * h1 + h0) / before + (h1 + 2 * h0) / after);
  });
  return (x) => {
    let index = 0;
    while (index < xs.length - 2 && x > xs[index + 1]) index += 1;
    const h = xs[index + 1] - xs[index];
    const t = Math.min(1, Math.max(0, (x - xs[index]) / h));
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[index] + (t3 - 2 * t2 + t) * h * tangents[index]
      + (-2 * t3 + 3 * t2) * ys[index + 1] + (t3 - t2) * h * tangents[index + 1];
  };
}

function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [a, b] = [points[0], points.at(-1)];
  const length = distance(a, b);
  let worst = 0;
  let split = 0;
  for (let index = 1; index < points.length - 1; index += 1) {
    const p = points[index];
    const gap = length === 0 ? distance(p, a) : Math.abs((b[0] - a[0]) * (a[1] - p[1]) - (a[0] - p[0]) * (b[1] - a[1])) / length;
    if (gap > worst) { worst = gap; split = index; }
  }
  if (worst < tolerance) return [a, b];
  return [...simplify(points.slice(0, split + 1), tolerance).slice(0, -1), ...simplify(points.slice(split), tolerance)];
}

function buildRoute(route, relations, stopTags, depth, english) {
  const relation = relations.get(route.relation);
  const points = stitch(relation.members.filter((member) => member.type === 'way' && ['', 'forward', 'backward'].includes(member.role)));
  const stops = relation.members
    .filter((member) => member.type === 'node' && member.role.startsWith('stop'))
    .map((member) => ({ point: project(member), tags: stopTags.get(member.ref) }));
  // way 나열 순서가 역 순서와 반대인 관계가 있다.
  if (!route.loop && distance(points[0], stops[0].point) > distance(points.at(-1), stops[0].point)) points.reverse();
  const lengths = chainages(points);

  let cursor = 0;
  let previous = null;
  const located = stops.map((stop) => {
    const limit = previous ? distance(previous, stop.point) * 1.9 + 0.6 : Infinity;
    const { gap, at } = locate(stop.point, points, lengths, cursor, limit);
    if (gap > 0.12) throw new Error(`${route.line}호선 ${stop.tags.name}: 선형에서 ${round(gap * 1000, 0)}m 떨어져 있습니다.`);
    cursor = at + 0.05;
    previous = stop.point;
    const name = cleanName(stop.tags.name);
    if (!english.has(name)) throw new Error(`${name}: 영문 이름이 없습니다.`);
    return { name, en: english.get(name), at };
  });

  const index = (name) => located.findIndex((stop) => stop.name === name);
  const ends = [route.from ? index(route.from) : 0, route.to ? index(route.to) : located.length - 1].sort((a, b) => a - b);
  if (ends[0] < 0) throw new Error(`${route.line}호선 구간 끝 역을 찾지 못했습니다.`);
  const stations = located.slice(ends[0], ends[1] + 1).map((stop) => {
    const info = depth.get(`${route.line}:${stop.name}`) ?? (route.branch && depth.get(`5:${stop.name}`));
    if (!info) throw new Error(`${route.line}호선 ${stop.name}: 심도정보가 없습니다.`);
    return { ...stop, ...info };
  });

  const height = monotoneCurve(stations.map((station) => station.at), stations.map((station) => station.rail));
  const path = [];
  const marks = [];
  stations.forEach((station, order) => {
    marks.push(path.length);
    path.push([...pointAt(station.at, points, lengths), station.rail]);
    const next = stations[order + 1];
    if (!next) return;
    const steps = Math.max(1, Math.round((next.at - station.at) / SAMPLE_SPACING));
    for (let step = 1; step < steps; step += 1) {
      const at = station.at + ((next.at - station.at) * step) / steps;
      path.push([...pointAt(at, points, lengths), height(at)]);
    }
  });

  const result = {
    line: route.line,
    branch: route.branch,
    loop: route.loop,
    path: path.map(([x, y, z]) => [round(x), round(y), round(z, 2)]),
    stations: stations.map((station, order) => ({
      name: station.name,
      en: station.en,
      at: marks[order],
      rail: round(station.rail, 2),
      ground: round(station.ground, 2),
      above: !/^B/.test(station.level) || station.rail > station.ground,
    })),
  };
  if (route.reverse) {
    result.path.reverse();
    result.stations.reverse();
    for (const station of result.stations) station.at = result.path.length - 1 - station.at;
  }
  return result;
}

/** 다각형 고리를 화면에 쓰는 범위로 자른다(Sutherland–Hodgman). */
function clipRing(ring) {
  const edges = [
    [(p) => p[0] >= BOUNDS.minX, 0, BOUNDS.minX], [(p) => p[0] <= BOUNDS.maxX, 0, BOUNDS.maxX],
    [(p) => p[1] >= BOUNDS.minY, 1, BOUNDS.minY], [(p) => p[1] <= BOUNDS.maxY, 1, BOUNDS.maxY],
  ];
  return edges.reduce((points, [inside, axis, value]) => points.flatMap((point, order) => {
    const before = points[(order + points.length - 1) % points.length];
    const output = [];
    if (inside(point) !== inside(before)) {
      const t = (value - before[axis]) / (point[axis] - before[axis]);
      const crossing = [before[0] + (point[0] - before[0]) * t, before[1] + (point[1] - before[1]) * t];
      crossing[axis] = value;
      output.push(crossing);
    }
    if (inside(point)) output.push(point);
    return output;
  }), ring);
}

function joinRings(members) {
  const key = (p) => `${p.lat},${p.lon}`;
  const open = members.filter((member) => member.geometry?.length > 1).map((member) => member.geometry);
  const rings = [];
  while (open.length > 0) {
    let ring = [...open.pop()];
    while (key(ring[0]) !== key(ring.at(-1))) {
      const index = open.findIndex((way) => [key(way[0]), key(way.at(-1))].includes(key(ring.at(-1))));
      if (index < 0) break;
      const [way] = open.splice(index, 1);
      ring = ring.concat((key(way[0]) === key(ring.at(-1)) ? way : [...way].reverse()).slice(1));
    }
    if (key(ring[0]) === key(ring.at(-1))) rings.push(ring.slice(0, -1).map(project));
  }
  return rings;
}

const ringArea = (ring) => Math.abs(ring.reduce((sum, p, index) => {
  const q = ring[(index + 1) % ring.length];
  return sum + p[0] * q[1] - q[0] * p[1];
}, 0)) / 2;

function buildWater(elements) {
  const shape = (ring) => {
    const clipped = clipRing(ring);
    if (clipped.length < 3) return [];
    const half = clipped.length >> 1;
    return [...simplify(clipped.slice(0, half + 1), 0.012).slice(0, -1), ...simplify([...clipped.slice(half), clipped[0]], 0.012).slice(0, -1)];
  };
  const keep = (ring, area) => ring.length > 2 && ringArea(ring) > area;
  const tidy = (ring) => ring.map(([x, y]) => [round(x), round(y)]);
  return elements.flatMap((element) => {
    const outers = joinRings(element.members.filter((member) => member.role !== 'inner')).map(shape).filter((ring) => keep(ring, 0.03));
    const inners = joinRings(element.members.filter((member) => member.role === 'inner')).map(shape).filter((ring) => keep(ring, 0.02));
    return outers.map((outer) => ({ outer: tidy(outer), holes: inners.filter((inner) => contains(outer, inner[0])).map(tidy) }));
  });
}

function contains(ring, [x, y]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    if ((ring[i][1] > y) !== (ring[j][1] > y) && x < ((ring[j][0] - ring[i][0]) * (y - ring[i][1])) / (ring[j][1] - ring[i][1]) + ring[i][0]) inside = !inside;
  }
  return inside;
}

const ids = ROUTES.map((route) => route.relation).join(',');
const depth = new Map([
  ...parseDepth(await cached('depth-1-8.csv', () => downloadDepth('OA-13305', '11', '1'))),
  ...parseDepth(await cached('depth-9.csv', () => downloadDepth('OA-22446', '2', '2'))),
]);
const routes = JSON.parse(await cached('routes.json', () => overpass(`[out:json][timeout:35];relation(id:${ids});out geom;`)));
const stops = JSON.parse(await cached('stops.json', () => overpass(`[out:json][timeout:25];relation(id:${ids});node(r);out;`)));
const nodes = JSON.parse(await cached('stations.json', () => overpass(
  '[out:json][timeout:30];node["railway"="station"]["name:en"](37.42,126.75,37.72,127.25);out;',
)));
const water = JSON.parse(await cached('water.json', () => overpass(
  '[out:json][timeout:30];relation["natural"="water"]["name"~"한강|탄천|중랑천|안양천"](37.45,126.78,37.62,127.22);out geom;',
)));

const relations = new Map(routes.elements.map((element) => [element.id, element]));
const stopTags = new Map(stops.elements.map((element) => [element.id, element.tags]));
// 정차 위치에는 영문 이름이 빠진 역이 많아 역 노드의 이름으로 채운다.
const english = new Map(nodes.elements.map(({ tags }) => [cleanName(tags.name), cleanName(tags['name:en'])]));
for (const { tags } of stops.elements) if (tags['name:en']) english.set(cleanName(tags.name), cleanName(tags['name:en']));
english.set('을지로입구', 'Euljiro 1-ga');
const built = ROUTES.map((route) => buildRoute(route, relations, stopTags, depth, english));
const colors = Object.fromEntries(ROUTES.map((route) => [route.line, relations.get(route.relation).tags.colour]));

// 지선 역 가운데 본선과 이름이 같은 역은 같은 호선 안에서도 갈아타는 역이 된다.
const transfers = new Map();
built.forEach((route, routeIndex) => route.stations.forEach((station, stationIndex) => {
  const key = TRANSFER_ALIAS[station.name] ?? station.name;
  if (!transfers.has(key)) transfers.set(key, []);
  transfers.get(key).push([routeIndex, stationIndex]);
}));

const network = {
  lines: Object.entries(colors).map(([id, color]) => ({ id, color })),
  routes: built,
  transfers: [...transfers.values()].filter((members) => members.length > 1),
  water: buildWater(water.elements),
};
writeFileSync(OUTPUT, `${JSON.stringify(network)}\n`);

const count = built.reduce((sum, route) => sum + route.stations.length, 0);
console.log(`역 ${count}개, 갈아타는 역 ${network.transfers.length}곳, 물 ${network.water.length}조각 → ${OUTPUT}`);
