// 서울교통공사 역사심도정보(CSV)와 OpenStreetMap 노선 선형을 합쳐
// pages/seoul-metro/assets/network.json을 만든다.
//
//   node scripts/generate-seoul-metro-data.mjs            캐시가 있으면 캐시로 생성
//   node scripts/generate-seoul-metro-data.mjs --refresh  원본을 다시 내려받아 생성
//   node scripts/generate-seoul-metro-data.mjs --validate 실측 구간을 가려 추정 오차를 잰다(파일은 그대로)
//
// 레일 높이가 공개되지 않은 구간은 지형과 터널·다리 정보로 추정하고 guess로 표시한다.
// 원본은 .cache/seoul-metro/에 두고 커밋하지 않는다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { MODEL, solveProfile } from './seoul-metro/profile.mjs';
import { loadTerrain } from './seoul-metro/terrain.mjs';
import { readRows } from './seoul-metro/workbook.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, '.cache/seoul-metro');
const OUTPUT = join(ROOT, 'pages/seoul-metro/assets/network.json');
const REFRESH = process.argv.includes('--refresh');

// 심도정보의 지반고·레일면고는 해발고도에 100.3m를 더한 값이다.
const DATUM = 100.3;
const ORIGIN = { lat: 37.53, lon: 126.99 };
const SAMPLE_SPACING = 0.07; // km
const BOUNDS = { minX: -36, maxX: 32, minY: -32, maxY: 28 };

const OVERPASS = [
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
];

const LINES = [
  ...Array.from({ length: 9 }, (_, index) => ({ id: `${index + 1}`, name: `${index + 1}호선`, short: `${index + 1}` })),
  { id: 'bundang', name: '수인분당선', short: '수인분당' },
  { id: 'sinbundang', name: '신분당선', short: '신분당' },
  { id: 'gyeongui', name: '경의중앙선', short: '경의중앙' },
  { id: 'airport', name: '공항철도', short: '공항' },
  { id: 'gyeongchun', name: '경춘선', short: '경춘' },
  { id: 'ui', name: '우이신설선', short: '우이신설' },
  { id: 'sillim', name: '신림선', short: '신림' },
];

// 서울에서 멀리 벗어나는 끝은 자른다. join은 다음 관계를 이어 붙여 한 노선으로 만든다.
const ROUTES = [
  { line: '1', relation: 10776760, from: '인천', to: '의정부' },
  { line: '1', relation: 14181832, from: '구로', to: '수원', branch: '구로~수원' },
  { line: '2', relation: 2404374, loop: true },
  { line: '2', relation: 4729405, branch: '성수지선' },
  { line: '2', relation: 4729407, branch: '신정지선' },
  { line: '3', relation: 443803 },
  { line: '4', relation: 15870297, from: '오이도', to: '사당', join: { relation: 13675922, from: '사당', to: '진접' } },
  { line: '5', relation: 12497486 },
  { line: '5', relation: 4744338, branch: '마천지선' },
  { line: '6', relation: 12080315 },
  { line: '7', relation: 12746493 },
  { line: '8', relation: 2718901 },
  { line: '9', relation: 2718888 },
  { line: 'bundang', relation: 11625555 },
  { line: 'sinbundang', relation: 6060963 },
  { line: 'gyeongui', relation: 5993212, from: '운정', to: '덕소' },
  { line: 'gyeongui', relation: 8667956, from: '서울역', to: '가좌', branch: '서울역 방면' },
  { line: 'airport', relation: 7919000, from: '서울역', to: '청라국제도시' },
  { line: 'gyeongchun', relation: 8656357, from: '청량리', to: '평내호평' },
  { line: 'ui', relation: 7533583 },
  { line: 'sillim', relation: 14191877 },
];

// 심도정보의 옛 이름·약칭 → 지금 역 이름
const RENAMED = {
  '1:서울': '서울역', '2:을지3가': '을지로3가', '2:을지4가': '을지로4가', '2:구로디지털': '구로디지털단지',
  '4:당고개': '불암산', '4:미아삼거리': '미아사거리', '5:애오게': '애오개', '5:동대문운동장': '동대문역사문화공원',
  '5:둔촌': '둔촌동', '6:DMC': '디지털미디어시티', '7:뚝섬유원지': '자양', '7:숭실대': '숭실대입구',
  '7:신대방': '신대방삼거리', '7:광명': '광명사거리',
};
// OSM에 영문 이름이 없거나 잘못 적힌 역
const ENGLISH = {
  을지로입구: 'Euljiro 1-ga',
  부천시청: 'Bucheon City Hall',
  정부과천청사: 'Government Complex Gwacheon',
  서울숲: 'Seoul Forest',
  압구정로데오: 'Apgujeong Rodeo',
  매탄권선: 'Maetan-Gwonseon',
  평내호평: 'Pyeongnae-Hopyeong',
};
// OSM에 이름이 빠진 정차 위치
const STOP_NAMES = { 5919544693: '디지털미디어시티' };
// 이름은 다르지만 갈아탈 수 있는 역
// 국가철도공단 레일포털(data.kric.go.kr)의 노선별 승강장 정보. 승강장이 지하 몇 층인지 적혀 있다.
const PLATFORMS = {
  1: 252, 2: 255, 3: 253, 4: 254, 5: 258, 6: 259, 7: 260, 8: 261, 9: 262,
  bundang: [248, 250], sinbundang: 241, gyeongui: 251, airport: 229, gyeongchun: 249, ui: 204,
};
// 승강장 정보에 없는 역은 전국 엘리베이터 현황(933)에서 가장 깊이 내려가는 층을 승강장으로 본다.
const ELEVATORS = 933;
const ELEVATOR_LINES = {
  진접선: '4', 분당선: 'bundang', 수인선: 'bundang', 신분당선: 'sinbundang', 경의중앙선: 'gyeongui',
  공항철도선: 'airport', 경춘선: 'gyeongchun', 우이신설선: 'ui', 신림선: 'sillim',
};
const TRANSFER_ALIAS = { 이수: '총신대입구' };
// 이름은 같지만 갈아탈 수 없는 역
const NOT_TRANSFER = new Set(['신촌']);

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

/** first로 시작 서버를 달리해 여러 요청을 나눠 보낸다. */
async function overpass(query, first = 0) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    for (let order = 0; order < OVERPASS.length; order += 1) {
      const host = OVERPASS[(first + order) % OVERPASS.length];
      try {
        const response = await fetch(`${host}?${new URLSearchParams({ data: query })}`, { signal: AbortSignal.timeout(40_000) });
        const body = await response.text();
        if (response.ok && body.startsWith('{') && !body.includes('"remark"')) return Buffer.from(body);
      } catch { /* 다음 서버로 넘어간다 */ }
    }
  }
  throw new Error('Overpass 서버가 모두 응답하지 않습니다.');
}

async function download(url) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const response = await fetch(url, { signal: AbortSignal.timeout(40_000) });
      if (response.ok) return Buffer.from(await response.arrayBuffer());
    } catch { /* 연결이 끊기면 다시 받는다 */ }
  }
  throw new Error(`내려받지 못했습니다: ${url}`);
}

function parseDepth(buffer) {
  const text = new TextDecoder('euc-kr').decode(buffer);
  const rows = text.split(/\r?\n/).slice(1).filter(Boolean);
  const stations = new Map();
  for (const row of rows) {
    const cells = row.match(/("([^"]*)"|[^,]*)(,|$)/g).map((cell) => cell.replace(/,$/, '').replace(/^"|"$/g, '').trim());
    const [, line, rawName, level, , ground, rail, depth] = cells;
    const name = RENAMED[`${line}:${rawName}`] ?? rawName;
    if (!Number.isFinite(Number.parseFloat(rail))) {
      stations.set(`${line}:${name}`, { depth: Number(depth) });
      continue;
    }
    stations.set(`${line}:${name}`, { level, ground: Number(ground) - DATUM, rail: Number(rail) - DATUM });
  }
  return stations;
}

/** 역 이름별 승강장 지하 층수. 상하행 승강장의 층이 다르면 평균을 쓴다. */
function parseFloors(buffer) {
  const [head, ...rows] = readRows(buffer);
  const [nameAt, sideAt, floorAt] = ['역명', '지상구분', '역층'].map((title) => head.indexOf(title));
  const wholeStation = !head.includes('승강장번호');
  const floors = new Map();
  for (const row of rows) {
    const floor = Number.parseInt(row[floorAt], 10);
    if (row[sideAt] !== '지하' || !floor) continue;
    const name = cleanName(row[nameAt]);
    floors.set(name, [...(floors.get(name) ?? []), floor]);
  }
  // 승강장이 따로 적히지 않은 역 구조 자료에서는 맨 아래층을 승강장으로 본다.
  return new Map([...floors].map(([name, list]) => [name, wholeStation ? Math.max(...list) : list.reduce((sum, floor) => sum + floor, 0) / list.length]));
}

/** '호선:역'마다 엘리베이터가 내려가는 가장 깊은 지하 층. */
function parseElevators(buffer) {
  const rows = readRows(buffer);
  const top = rows.findIndex((row) => row.includes('역명'));
  const at = (title) => rows[top].indexOf(title);
  const [lineAt, nameAt] = [at('운영노선명'), at('역명')];
  const ends = [[at('지상/지하'), at('시작(운행역)')], [at('종료(지상/지하)'), at('종료(운행역)')]];
  const deepest = new Map();
  for (const row of rows.slice(top + 1)) {
    const line = ELEVATOR_LINES[row[lineAt]] ?? /^(\d)호선$/.exec(row[lineAt])?.[1];
    if (!line) continue;
    const name = cleanName(row[nameAt]);
    const key = `${line}:${name === '서울역' ? name : name.replace(/역$/, '')}`;
    for (const [side, floor] of ends) {
      const number = Number.parseInt(/\d+/.exec(row[floor])?.[0], 10);
      if (!number || !(row[side]?.startsWith('지하') || /^(B|-)/.test(row[floor]))) continue;
      deepest.set(key, Math.max(deepest.get(key) ?? 0, number));
    }
  }
  return deepest;
}

const project = ({ lat, lon }) => [
  (lon - ORIGIN.lon) * 111.320 * Math.cos((ORIGIN.lat * Math.PI) / 180),
  (lat - ORIGIN.lat) * 110.574,
];
const distance = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const round = (value, digits = 3) => Number(value.toFixed(digits));
const cleanName = (name) => name.replace(/\s*\(.*\)\s*/, '').replace(/(?<!^Seoul) Station$/, '').trim();

const wayKind = (tags = {}) => (tags.tunnel && tags.tunnel !== 'no' ? 'tunnel' : tags.bridge && tags.bridge !== 'no' ? 'bridge' : 'ground');

/** 관계에 나열된 way를 끝점이 이어지도록 뒤집어 하나의 선으로 만든다. 구간마다 터널·다리 여부를 함께 남긴다. */
function stitch(ways, tags) {
  const same = (a, b) => a.lat === b.lat && a.lon === b.lon;
  const output = [];
  const segments = [];
  ways.forEach((way, index) => {
    let points = way.geometry;
    const next = ways[index + 1]?.geometry;
    const reversed = output.length > 0
      ? !same(points[0], output.at(-1))
      : next && (same(points[0], next[0]) || same(points[0], next.at(-1)));
    if (reversed) points = [...points].reverse();
    if (output.length > 0 && !same(points[0], output.at(-1))) throw new Error(`선형이 끊겼습니다: way ${way.ref}`);
    output.push(...(output.length > 0 ? points.slice(1) : points));
    const info = { kind: wayKind(tags.get(way.ref)), layer: Number.parseInt(tags.get(way.ref)?.layer, 10) || 0 };
    while (segments.length < output.length - 1) segments.push(info);
  });
  return { points: output.map(project), segments };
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
  return { segment: low, point: [points[low][0] + (points[high][0] - points[low][0]) * t, points[low][1] + (points[high][1] - points[low][1]) * t] };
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

/** 뒤집거나 이어 붙인 뒤에도 거리가 늘 앞에서부터 커지도록 다시 잰다. */
function measure(trace) {
  const lengths = chainages(trace.samples.map(({ point }) => point));
  trace.samples.forEach((sample, index) => { sample.at = lengths[index]; });
  return trace;
}

/** 관계 하나를 역과 일정한 간격의 점으로 바꾼다. 높이는 아직 없다. */
function traceRoute(route, sources) {
  const { relations, wayTags, stopTags, depth, floors, elevators, english } = sources;
  const relation = relations.get(route.relation);
  const { points, segments } = stitch(relation.members.filter((member) => member.type === 'way' && ['', 'forward', 'backward'].includes(member.role)), wayTags);
  const stops = relation.members
    .filter((member) => member.type === 'node' && member.role.startsWith('stop'))
    .map((member) => ({ point: project(member), name: cleanName(STOP_NAMES[member.ref] ?? stopTags.get(member.ref)?.name ?? stopTags.get(member.ref)?.['name:ko'] ?? '') }));
  const nameless = stops.findIndex((stop) => !stop.name);
  if (nameless >= 0) throw new Error(`${route.line}: ${stops[nameless - 1]?.name} 다음 역의 이름이 없습니다.`);
  // way 나열 순서가 역 순서와 반대인 관계가 있다.
  if (!route.loop && distance(points[0], stops[0].point) > distance(points.at(-1), stops[0].point)) {
    points.reverse();
    segments.reverse();
  }
  const lengths = chainages(points);

  let cursor = 0;
  let previous = null;
  const located = stops.map((stop) => {
    const limit = previous ? distance(previous, stop.point) * 1.9 + 0.6 : Infinity;
    const { gap, at } = locate(stop.point, points, lengths, cursor, limit);
    if (gap > 0.15) throw new Error(`${route.line} ${stop.name}: 선형에서 ${round(gap * 1000, 0)}m 떨어져 있습니다.`);
    cursor = at + 0.05;
    previous = stop.point;
    return { name: stop.name, en: english.get(stop.name), at };
  });

  const index = (name) => located.findIndex((stop) => stop.name === name);
  const ends = [route.from ? index(route.from) : 0, route.to ? index(route.to) : located.length - 1];
  if (ends.some((end) => end < 0)) throw new Error(`${route.line}: 구간 끝 역 ${route.from}~${route.to}를 찾지 못했습니다. ${located.map((stop) => stop.name)}`);
  const kept = located.slice(Math.min(...ends), Math.max(...ends) + 1);

  const samples = [];
  const sample = (at) => {
    const { segment, point } = pointAt(at, points, lengths);
    samples.push({ at, point, ...segments[Math.min(segment, segments.length - 1)] });
  };
  const stations = kept.map((station, order) => {
    if (!station.en) throw new Error(`${station.name}: 영문 이름이 없습니다.`);
    const at = samples.length;
    sample(station.at);
    const next = kept[order + 1];
    const steps = next ? Math.max(1, Math.round((next.at - station.at) / SAMPLE_SPACING)) : 0;
    for (let step = 1; step < steps; step += 1) sample(station.at + ((next.at - station.at) * step) / steps);
    return { name: station.name, en: station.en, at, info: depth.get(`${route.line}:${station.name}`), floor: floors.get(route.line)?.get(station.name) ?? elevators.get(`${route.line}:${station.name}`) };
  });
  const trace = { ...route, samples, stations };
  if (ends[0] > ends[1]) {
    samples.reverse();
    stations.reverse();
    for (const station of stations) station.at = samples.length - 1 - station.at;
  }
  if (!route.join) return measure(trace);
  const rest = traceRoute({ line: route.line, ...route.join }, sources);
  const offset = samples.length - 1;
  if (distance(samples.at(-1).point, rest.samples[0].point) > 0.05) throw new Error(`${route.line}: ${route.to}에서 이어지지 않습니다.`);
  return measure({
    ...trace,
    samples: [...samples, ...rest.samples.slice(1)],
    stations: [...stations, ...rest.stations.slice(1).map((station) => ({ ...station, at: station.at + offset }))],
  });
}

const unproject = ([x, y]) => [ORIGIN.lat + y / 110.574, ORIGIN.lon + x / (111.320 * Math.cos((ORIGIN.lat * Math.PI) / 180))];
const median = (values) => [...values].sort((a, b) => a - b)[values.length >> 1];

/**
 * 모든 노선의 레일 높이를 채운다. hidden(노선 순서, 역 순서)이 참인 역은 실측값을 모르는 것으로 친다.
 */
function estimate(traces, transfers, terrain, river, hidden = () => false) {
  const measured = (route, station) => {
    const { info } = traces[route].stations[station];
    return info?.rail !== undefined && !hidden(route, station) ? info : null;
  };

  // 지형 자료와 실측 땅 높이의 차이를 동네마다 보정한다.
  const offsets = traces.flatMap((trace, route) => trace.stations.flatMap((station, order) => {
    const info = measured(route, order);
    const { point } = trace.samples[station.at];
    return info ? [{ point, gap: terrain(...unproject(point)) - info.ground }] : [];
  }));
  const usual = median(offsets.map(({ gap }) => gap));
  const groundAt = (point) => {
    let [sum, weight] = [usual, 1];
    for (const offset of offsets) {
      const near = Math.exp(-(distance(offset.point, point) ** 2) / 2);
      sum += Math.min(usual + 6, Math.max(usual - 6, offset.gap)) * near;
      weight += near;
    }
    return terrain(...unproject(point)) - sum / weight;
  };

  const partners = new Map();
  for (const members of transfers) for (const [route, station] of members) partners.set(`${route}:${station}`, members.filter(([other]) => other !== route));

  // 같은 호선의 실측 지하역이 있으면 그 호선의 평소 깊이 쪽으로 옮긴다.
  const usualDepth = (line) => {
    const depths = traces.flatMap((trace, route) => (trace.line !== line ? [] : trace.stations.flatMap((_, order) => {
      const info = measured(route, order);
      return info && info.ground - info.rail > 4 ? [info.ground - info.rail] : [];
    })));
    return (MODEL.depth * 5 + depths.reduce((sum, value) => sum + value, 0)) / (5 + depths.length);
  };

  // 실측 지하역에서 층수와 깊이의 관계를 직선으로 구한다.
  const known = traces.flatMap((trace, route) => trace.stations.flatMap((station, order) => {
    const info = measured(route, order);
    return info && station.floor && info.ground - info.rail > 4 ? [[station.floor, info.ground - info.rail]] : [];
  }));
  const [meanFloor, meanDepth] = [0, 1].map((axis) => known.reduce((sum, pair) => sum + pair[axis], 0) / known.length);
  const perFloor = known.reduce((sum, [floor, depth]) => sum + (floor - meanFloor) * (depth - meanDepth), 0) / known.reduce((sum, [floor]) => sum + (floor - meanFloor) ** 2, 0);
  const depthOfFloor = (floor) => meanDepth + (floor - meanFloor) * perFloor;

  const solved = [];
  traces.forEach((trace, route) => {
    const typical = usualDepth(trace.line);
    const points = trace.samples.map(({ at, point, kind }) => ({ at, kind, ground: groundAt(point), river: contains(river, point) }));
    trace.stations.forEach((station, order) => {
      const point = points[station.at];
      const info = measured(route, order);
      if (info) {
        point.rail = info.rail;
        point.ground = info.ground;
        return;
      }
      if (point.kind !== 'tunnel') return;
      point.surveyed = station.info?.depth !== undefined;
      point.depth = station.info?.depth ?? (station.floor ? depthOfFloor(station.floor) : typical);
      if (point.surveyed) return;
      if (station.floor) {
        point.floor = station.floor;
        return;
      }
      // 높이를 아는 지하 노선과 갈아타면 그 위나 아래로 비켜 지나간다.
      // 위아래는 OSM의 layer를 따르고, 적혀 있지 않으면 나중에 생긴 노선이 아래라고 본다.
      for (const [other, otherStation] of partners.get(`${route}:${order}`) ?? []) {
        const at = traces[other].stations[otherStation].at;
        const crossed = traces[other].samples[at];
        const rail = measured(other, otherStation)?.rail ?? solved[other]?.heights[at];
        if (rail === undefined || crossed.kind !== 'tunnel' || traces[other].line === trace.line) continue;
        const depth = point.ground - rail;
        const own = trace.samples[station.at].layer;
        const above = own < 0 && crossed.layer < 0 && own > crossed.layer;
        point.crossing = true;
        point.depth = above ? Math.max(MODEL.cover, Math.min(point.depth, depth - MODEL.crossing)) : Math.max(point.depth, depth + MODEL.crossing);
      }
    });
    solved.push({ points, heights: solveProfile(points) });
  });
  return solved;
}

/** 실측 역 사이는 단조 곡선으로, 나머지는 추정한 높이로 경로를 만든다. */
function buildRoute(trace, { points, heights }, route, isMeasured) {
  const { samples, stations } = trace;
  const rails = stations.map((station, order) => (isMeasured(route, order) ? station.info.rail : heights[station.at]));
  const curve = monotoneCurve(stations.map((station) => samples[station.at].at), rails);
  let segment = 0;
  const path = samples.map(({ at, point }, index) => {
    while (segment < stations.length - 2 && index > stations[segment + 1].at) segment += 1;
    const between = isMeasured(route, segment) && isMeasured(route, segment + 1);
    return [round(point[0]), round(point[1]), round(between ? curve(at) : heights[index], 2)];
  });
  return {
    line: trace.line,
    branch: trace.branch,
    loop: trace.loop,
    path,
    stations: stations.map((station, order) => {
      const known = isMeasured(route, order);
      const ground = known ? station.info.ground : points[station.at].ground;
      return {
        name: station.name,
        en: station.en,
        at: station.at,
        rail: round(rails[order], 2),
        ground: round(ground, 2),
        above: known ? !/^B/.test(station.info.level) || station.info.rail > ground : samples[station.at].kind !== 'tunnel',
        guess: known ? undefined : true,
      };
    }),
  };
}

/**
 * 선로를 함께 쓰거나 바로 옆에서 나란히 달리는 노선은 그대로 그리면 한 줄로 겹친다.
 * 뒤에 오는 노선을 옆으로 밀어 두 줄로 보이게 한다.
 */
function separate(routes) {
  const [GAP, TAPER, SHORTEST] = [0.13, 10, 10];
  routes.forEach((route, order) => {
    for (const [turn, other] of routes.slice(0, order).entries()) {
      if (other.line === route.line) continue;
      const beside = route.path.map(([x, y, height], index) => {
        let best = null;
        for (let i = 1; i < other.path.length; i += 1) {
          const [a, b] = [other.path[i - 1], other.path[i]];
          if (Math.abs(a[0] - x) > 0.3 || Math.abs(a[1] - y) > 0.3) continue;
          const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
          const length = Math.hypot(dx, dy);
          const t = Math.min(1, Math.max(0, ((x - a[0]) * dx + (y - a[1]) * dy) / (length * length)));
          const [gx, gy] = [x - a[0] - dx * t, y - a[1] - dy * t];
          const gap = Math.hypot(gx, gy);
          if (!best || gap < best.gap) best = { gap, across: (gy * dx - gx * dy) / length, normal: [-dy / length, dx / length], along: [dx / length, dy / length], rise: height - a[2] - (b[2] - a[2]) * t };
        }
        if (!best || best.gap > 0.11 || Math.abs(best.rise) > 5) return null;
        const [before, after] = [route.path[Math.max(0, index - 1)], route.path[Math.min(route.path.length - 1, index + 1)]];
        const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
        return Math.abs(dx * best.along[0] + dy * best.along[1]) > 0.9 * Math.hypot(dx, dy) ? best : null;
      });
      const shifts = route.path.map(() => [0, 0]);
      for (let start = 0; start < beside.length; start += 1) {
        if (!beside[start]) continue;
        let end = start;
        for (let index = start; index < beside.length && index <= end + 6; index += 1) if (beside[index]) end = index;
        if (end - start >= SHORTEST) {
          const run = beside.slice(start, end + 1).filter(Boolean);
          // 앞서 비켜 간 노선과 다시 겹치지 않는 쪽으로 민다. 둘 다 비었으면 원래 있던 쪽이다.
          const natural = Math.sign(run.reduce((sum, { across }) => sum + across, 0)) || 1;
          const crowd = (direction) => {
            let count = 0;
            for (let index = start; index <= end; index += 1) {
              if (!beside[index]) continue;
              const push = direction * GAP - beside[index].across;
              const [x, y, height] = route.path[index];
              const moved = [x + beside[index].normal[0] * push, y + beside[index].normal[1] * push];
              if (routes.slice(0, turn).some((third) => third.line !== route.line && third.path.some((point) => distance(point, moved) < 0.1 && Math.abs(point[2] - height) < 5))) count += 1;
            }
            return count;
          };
          const side = crowd(-natural) < crowd(natural) ? -natural : natural;
          let last = beside[start];
          for (let index = start; index <= end; index += 1) {
            last = beside[index] ?? last;
            const push = side * GAP - last.across;
            shifts[index] = [last.normal[0] * push, last.normal[1] * push];
          }
          for (let step = 1; step < TAPER; step += 1) {
            const ease = (1 + Math.cos((Math.PI * step) / TAPER)) / 2;
            for (const [from, index] of [[start, start - step], [end, end + step]]) {
              if (shifts[index]) shifts[index] = shifts[from].map((value) => value * ease);
            }
          }
        }
        start = end;
      }
      // 미는 폭이 점마다 들쭉날쭉하지 않게 고른다.
      shifts.forEach((_, index) => {
        const near = shifts.slice(Math.max(0, index - 3), index + 4);
        const [dx, dy] = [0, 1].map((axis) => near.reduce((sum, shift) => sum + shift[axis], 0) / near.length);
        if (dx || dy) route.path[index] = [round(route.path[index][0] + dx), round(route.path[index][1] + dy), route.path[index][2]];
      });
    }
  });
}

/** 실측 노선을 parts 토막으로 나눠 한 토막씩 가리고 추정해, 가린 역의 실제 높이와 비교한다. 1이면 노선을 통째로 가린다. */
function validate(traces, transfers, terrain, river, parts) {
  const errors = [];
  traces.forEach((trace, target) => {
    const known = trace.stations.flatMap((station, order) => (station.info?.rail === undefined ? [] : [order]));
    if (known.length < 12) return;
    for (let part = 0; part < parts; part += 1) {
      const hiddenStations = known.slice(Math.floor((known.length * part) / parts), Math.floor((known.length * (part + 1)) / parts));
      const secret = new Set(hiddenStations);
      const { points, heights } = estimate(traces, transfers, terrain, river, (route, station) => route === target && secret.has(station))[target];
      for (const order of hiddenStations) {
        const { at, info, name } = trace.stations[order];
        errors.push({
          line: trace.line, name, kind: trace.samples[at].kind,
          rail: heights[at] - info.rail,
          depth: (points[at].ground - heights[at]) - (info.ground - info.rail),
          flat: (info.ground - MODEL.depth) - info.rail,
        });
      }
    }
  });
  const mean = (values) => values.reduce((sum, value) => sum + Math.abs(value), 0) / values.length;
  const report = (label, rows) => {
    const sorted = rows.map((row) => Math.abs(row.rail)).sort((a, b) => a - b);
    console.log(`${label.padEnd(8)} ${String(rows.length).padStart(3)}역  레일 높이 평균 오차 ${mean(rows.map((row) => row.rail)).toFixed(1)}m, 가운데값 ${sorted[sorted.length >> 1].toFixed(1)}m, 90% ${sorted[Math.floor(sorted.length * 0.9)].toFixed(1)}m  깊이 평균 오차 ${mean(rows.map((row) => row.depth)).toFixed(1)}m  (깊이를 모두 ${MODEL.depth}m로 두면 ${mean(rows.map((row) => row.flat)).toFixed(1)}m)`);
  };
  for (const line of new Set(errors.map((row) => row.line))) report(`${line}호선`, errors.filter((row) => row.line === line));
  report('지하역', errors.filter((row) => row.kind === 'tunnel'));
  report('지상역', errors.filter((row) => row.kind !== 'tunnel'));
  report('전체', errors);
  console.log('크게 빗나간 역:', errors.sort((a, b) => Math.abs(b.rail) - Math.abs(a.rail)).slice(0, 12).map((row) => `${row.line} ${row.name} ${row.rail.toFixed(0)}`).join(', '));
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

const depth = new Map([
  ...parseDepth(await cached('depth-1-8.csv', () => downloadDepth('OA-13305', '11', '1'))),
  ...parseDepth(await cached('depth-9.csv', () => downloadDepth('OA-22446', '2', '2'))),
]);

const floors = new Map();
for (const [line, ids] of Object.entries(PLATFORMS)) {
  const books = await Promise.all([ids].flat().map((id) => cached(`platform-${id}.xlsx`, () => download(`https://data.kric.go.kr/rips/dataset/download.file?type=filedata&id=${id}&operation=1`))));
  floors.set(line, new Map(books.flatMap((book) => [...parseFloors(book)])));
}

const elevators = parseElevators(await cached('elevators.xlsx', () => download(`https://data.kric.go.kr/rips/dataset/download.file?type=filedata&id=${ELEVATORS}&operation=1`)));

const ids = [...new Set(ROUTES.flatMap((route) => [route.relation, route.join?.relation ?? []].flat()))];
const batches = Array.from({ length: Math.ceil(ids.length / 6) }, (_, index) => ids.slice(index * 6, index * 6 + 6).join(','));
const load = (name, query) => Promise.all(batches.map(async (batch, index) => JSON.parse(await cached(`${name}-${index}.json`, () => overpass(query(batch), index))).elements)).then((parts) => parts.flat());
const [routes, tags, stationNodes, water] = await Promise.all([
  load('routes', (batch) => `[out:json][timeout:35];relation(id:${batch});out geom;`),
  load('tags', (batch) => `[out:json][timeout:35];relation(id:${batch})->.r;(way(r.r);node(r.r););out tags;`),
  cached('stations.json', () => overpass('[out:json][timeout:30];node["railway"="station"]["name:en"](37.22,126.55,37.80,127.32);out;', 1)).then((body) => JSON.parse(body).elements),
  cached('water.json', () => overpass('[out:json][timeout:30];relation["natural"="water"]["name"~"한강|탄천|중랑천|안양천"](37.45,126.78,37.62,127.22);out geom;', 2)).then((body) => JSON.parse(body).elements),
]);

const relations = new Map(routes.map((element) => [element.id, element]));
const stopTags = new Map(tags.filter((element) => element.type === 'node').map((element) => [element.id, element.tags]));
const wayTags = new Map(tags.filter((element) => element.type === 'way').map((element) => [element.id, element.tags]));
// 정차 위치에는 영문 이름이 빠진 역이 많아 역 노드의 이름으로 채운다.
const english = new Map(stationNodes.map(({ tags: names }) => [cleanName(names.name), cleanName(names['name:en'])]));
for (const names of stopTags.values()) if (names?.name && names['name:en']) english.set(cleanName(names.name), cleanName(names['name:en']));
for (const [name, text] of Object.entries(ENGLISH)) english.set(name, text);

const traces = ROUTES.map((route) => traceRoute(route, { relations, wayTags, stopTags, depth, floors, elevators, english }));

// 지선 역 가운데 본선과 이름이 같은 역은 같은 호선 안에서도 갈아타는 역이 된다.
const sameName = new Map();
traces.forEach((trace, route) => trace.stations.forEach((station, order) => {
  const key = TRANSFER_ALIAS[station.name] ?? station.name;
  if (NOT_TRANSFER.has(key)) return;
  sameName.set(key, [...(sameName.get(key) ?? []), [route, order]]);
}));
const transfers = [...sameName.values()].filter((members) => members.length > 1);

const waterAreas = buildWater(water);
const river = waterAreas.reduce((a, b) => (ringArea(b.outer) > ringArea(a.outer) ? b : a)).outer;
const terrain = await loadTerrain(join(CACHE, 'terrain'), traces.flatMap((trace) => trace.samples.map(({ point }) => unproject(point))));

if (process.argv.includes('--validate')) {
  for (const [title, parts] of [['노선을 반씩 가렸을 때', 2], ['노선을 통째로 가렸을 때', 1]]) {
    console.log(`\n[${title}]`);
    validate(traces, transfers, terrain, river, parts);
  }
  const pairs = [...floors].flatMap(([line, names]) => [...names].map(([name, floor]) => [floor, elevators.get(`${line}:${name}`)])).filter(([, floor]) => floor);
  console.log(`\n승강장 정보와 엘리베이터 최하층이 모두 있는 역 ${pairs.length}곳 가운데 ${pairs.filter(([a, b]) => Math.abs(a - b) < 1).length}곳이 일치`);
  const blank = traces.flatMap((trace) => trace.stations.filter((station) => !station.info && !station.floor && trace.samples[station.at].kind === 'tunnel').map((station) => `${trace.line} ${station.name}`));
  console.log(`\n층수를 모르는 추정 지하역 ${blank.length}곳: ${blank.join(', ')}`);
  const odd = traces.flatMap((trace) => trace.stations.filter((station) => !station.info && station.floor && trace.samples[station.at].kind !== 'tunnel').map((station) => `${trace.line} ${station.name} ${station.floor}층`));
  console.log(`승강장은 지하인데 OSM에서 터널이 아닌 역: ${odd.join(', ') || '없음'}`);
} else {
  const isMeasured = (route, station) => traces[route].stations[station].info?.rail !== undefined;
  const estimated = estimate(traces, transfers, terrain, river);
  const built = traces.map((trace, route) => buildRoute(trace, estimated[route], route, isMeasured));
  separate(built);
  const network = {
    lines: LINES.map((line) => ({ ...line, color: relations.get(ROUTES.find((route) => route.line === line.id).relation).tags.colour })),
    routes: built,
    transfers,
    water: waterAreas,
  };
  writeFileSync(OUTPUT, `${JSON.stringify(network)}\n`);
  const all = built.flatMap((route) => route.stations);
  console.log(`역 ${all.length}개(실측 ${all.filter((station) => !station.guess).length}, 추정 ${all.filter((station) => station.guess).length}), 갈아타는 역 ${transfers.length}곳 → ${OUTPUT}`);
}
