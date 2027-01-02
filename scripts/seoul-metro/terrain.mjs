// AWS Terrain Tiles(SRTM 기반, 약 30m 간격)에서 땅 높이를 읽는다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';

const ZOOM = 12;
const SIZE = 256;
const WORLD = 2 ** ZOOM * SIZE;
/** 위성 고도에는 건물과 나무 높이가 섞인다. 주변에서 낮은 쪽 값을 골라 땅에 가깝게 읽는다. */
const REACH = 4; // 픽셀, 약 100m
const LOW = 0.2;

const toPixel = (lat, lon) => [
  ((lon + 180) / 360) * WORLD,
  ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * WORLD,
];

/** 8비트 RGB(A) PNG만 읽는다. */
function decodePng(buffer) {
  const chunks = [];
  let channels = 3;
  let width = 0;
  for (let offset = 8; offset < buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    const body = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      if (body[8] !== 8 || ![2, 6].includes(body[9]) || body[12] !== 0) throw new Error('지원하지 않는 PNG 형식입니다.');
      channels = body[9] === 2 ? 3 : 4;
    } else if (type === 'IDAT') chunks.push(body);
    offset += length + 12;
  }
  const data = inflateSync(Buffer.concat(chunks));
  const stride = width * channels;
  const pixels = Buffer.alloc((data.length / (stride + 1)) * stride);
  for (let row = 0; row * (stride + 1) < data.length; row += 1) {
    const filter = data[row * (stride + 1)];
    for (let column = 0; column < stride; column += 1) {
      const at = row * stride + column;
      const left = column >= channels ? pixels[at - channels] : 0;
      const up = row > 0 ? pixels[at - stride] : 0;
      const corner = column >= channels && row > 0 ? pixels[at - stride - channels] : 0;
      const guess = left + up - corner;
      const [dl, du, dc] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
      const paeth = dl <= du && dl <= dc ? left : du <= dc ? up : corner;
      const add = [0, left, up, (left + up) >> 1, paeth][filter];
      pixels[at] = (data[row * (stride + 1) + 1 + column] + add) & 255;
    }
  }
  return { pixels, channels };
}

async function loadTile(cache, key) {
  const path = join(cache, `${key.replaceAll('/', '_')}.png`);
  if (!existsSync(path)) {
    const response = await fetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${key}.png`, { signal: AbortSignal.timeout(30_000) });
    if (!response.ok) throw new Error(`지형 타일을 받지 못했습니다: ${key} ${response.status}`);
    writeFileSync(path, Buffer.from(await response.arrayBuffer()));
  }
  const { pixels, channels } = decodePng(readFileSync(path));
  const heights = new Float32Array(SIZE * SIZE);
  for (let index = 0; index < heights.length; index += 1) {
    const at = index * channels;
    heights[index] = pixels[at] * 256 + pixels[at + 1] + pixels[at + 2] / 256 - 32768;
  }
  return heights;
}

/** 좌표 목록이 걸치는 타일을 미리 받아 두고, 땅 높이를 돌려주는 함수를 만든다. */
export async function loadTerrain(cache, coordinates) {
  mkdirSync(cache, { recursive: true });
  const keys = new Set();
  for (const [lat, lon] of coordinates) {
    const [x, y] = toPixel(lat, lon);
    for (const dx of [-REACH, REACH]) for (const dy of [-REACH, REACH]) keys.add(`${Math.floor((x + dx) / SIZE)}/${Math.floor((y + dy) / SIZE)}`);
  }
  const list = [...keys];
  const tiles = new Map();
  await Promise.all(Array.from({ length: 12 }, async () => {
    for (let key = list.pop(); key; key = list.pop()) tiles.set(key, await loadTile(cache, key));
  }));
  return (lat, lon) => {
    const [x, y] = toPixel(lat, lon).map(Math.floor);
    const around = [];
    for (let dx = -REACH; dx <= REACH; dx += 1) {
      for (let dy = -REACH; dy <= REACH; dy += 1) {
        if (dx * dx + dy * dy > REACH * REACH) continue;
        const [px, py] = [x + dx, y + dy];
        const tile = tiles.get(`${Math.floor(px / SIZE)}/${Math.floor(py / SIZE)}`);
        around.push(tile[(py % SIZE) * SIZE + (px % SIZE)]);
      }
    }
    return around.sort((a, b) => a - b)[Math.floor(around.length * LOW)];
  };
}
