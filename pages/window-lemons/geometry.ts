import * as THREE from 'three';

type Point = [x: number, y: number, z: number];
type LeafCoordinate = [along: number, across: number];

const vec3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** 화병에 꽂은 올리브 가지. 잎맥을 그리도록 정점마다 잎 위의 좌표를 함께 담는다. */
export function createBranchGeometry(): THREE.BufferGeometry {
  let seed = 11;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  const positions: number[] = [];
  const normals: number[] = [];
  /** (색 농도, 잎 길이 방향 0–1, 잎 너비 방향 −1–1). 농도가 음수면 나무껍질이다. */
  const surfaces: number[] = [];

  function addTriangle(
    corners: THREE.Vector3[],
    cornerNormals: THREE.Vector3[],
    shade: number,
    coordinates: LeafCoordinate[] = [[0, 0], [0, 0], [0, 0]],
  ) {
    for (const corner of corners) positions.push(corner.x, corner.y, corner.z);
    for (const normal of cornerNormals) normals.push(normal.x, normal.y, normal.z);
    for (const [along, across] of coordinates) surfaces.push(shade, along, across);
  }

  function addStem(curve: THREE.Curve<THREE.Vector3>, startRadius: number, endRadius: number) {
    const segments = 60;
    const sides = 12;
    const tube = new THREE.TubeGeometry(curve, segments, 1, sides, false);
    const { position, normal } = tube.attributes;
    const index = tube.index!.array;
    const points: THREE.Vector3[] = [];
    const directions: THREE.Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      const progress = Math.floor(i / (sides + 1)) / segments;
      const radius = startRadius + (endRadius - startRadius) * progress;
      const direction = vec3().fromBufferAttribute(normal, i);
      directions.push(direction);
      points.push(vec3().fromBufferAttribute(position, i).addScaledVector(direction, radius - 1));
    }
    for (let i = 0; i < index.length; i += 3) {
      const corners = [index[i], index[i + 1], index[i + 2]];
      addTriangle(corners.map(c => points[c]), corners.map(c => directions[c]), -1);
    }
    tube.dispose();
  }

  function addLeaf(
    origin: THREE.Vector3,
    direction: THREE.Vector3,
    up: THREE.Vector3,
    length: number,
    width: number,
    shade: number,
  ) {
    const rows = 18;
    const columns = 4;
    const along = direction.clone().normalize();
    const across = vec3().crossVectors(along, up).normalize();
    const outward = vec3().crossVectors(across, along);
    const bend = 0.12 + 0.25 * random();
    const points: THREE.Vector3[][] = [];
    const directions: THREE.Vector3[][] = [];
    for (let row = 0; row <= rows; row++) {
      const u = row / rows;
      const halfWidth = width * Math.pow(Math.sin(Math.PI * Math.min(1, u * 0.96 + 0.02)), 0.8) * (1 - 0.25 * u);
      const rowPoints: THREE.Vector3[] = [];
      const rowDirections: THREE.Vector3[] = [];
      for (let column = 0; column <= columns; column++) {
        const s = column / 2 - 1;
        rowPoints.push(origin.clone()
          .addScaledVector(along, length * u)
          .addScaledVector(outward, -bend * length * u * u + Math.abs(s) * halfWidth * 0.35)
          .addScaledVector(across, s * halfWidth));
        rowDirections.push(outward.clone()
          .addScaledVector(along, 2 * bend * u)
          .addScaledVector(across, -s * 0.35)
          .normalize());
      }
      points.push(rowPoints);
      directions.push(rowDirections);
    }
    for (let row = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++) {
        const u = row / rows;
        const nextU = (row + 1) / rows;
        const s = column / 2 - 1;
        const nextS = s + 0.5;
        const corner = (r: number, c: number) => [points[r][c], directions[r][c]] as const;
        const near = corner(row, column);
        const far = corner(row + 1, column);
        const farSide = corner(row + 1, column + 1);
        const nearSide = corner(row, column + 1);
        addTriangle([near[0], far[0], farSide[0]], [near[1], far[1], farSide[1]], shade, [[u, s], [nextU, s], [nextU, nextS]]);
        addTriangle([near[0], farSide[0], nearSide[0]], [near[1], farSide[1], nearSide[1]], shade, [[u, s], [nextU, nextS], [u, nextS]]);
      }
    }
  }

  function addBranch(points: THREE.Vector3[], radius: number, leafPairs: number, leafSize: number, firstLeaf: number) {
    const curve = new THREE.CatmullRomCurve3(points);
    addStem(curve, radius, radius * 0.35);
    for (let i = 0; i < leafPairs; i++) {
      const progress = firstLeaf + (1 - firstLeaf) * (i + 0.4 * random()) / leafPairs;
      const origin = curve.getPoint(Math.min(progress, 1));
      const tangent = curve.getTangent(Math.min(progress, 1));
      const angle = i * 1.7 + random() * 0.8;
      for (const opposite of [0, Math.PI]) {
        const side = vec3(Math.cos(angle + opposite), 0, Math.sin(angle + opposite));
        side.addScaledVector(tangent, -side.dot(tangent)).normalize();
        const direction = tangent.clone().multiplyScalar(0.55 + 0.5 * random()).add(side).add(vec3(0, -0.12 * random(), 0));
        const up = tangent.clone().add(vec3((random() - 0.5) * 0.9, 0.5, (random() - 0.5) * 0.9));
        const length = leafSize * (0.75 + 0.45 * random()) * (1 - 0.3 * progress);
        const width = leafSize * 0.125 * (0.85 + 0.3 * random());
        const shade = random() < 0.3 ? 0.6 + 0.4 * random() : 0.35 * random();
        addLeaf(origin, direction, up, length, width, shade);
      }
    }
    addLeaf(curve.getPoint(1), curve.getTangent(1), vec3(0.3, 1, 0.4), leafSize * 0.75, leafSize * 0.09, 0.2);
    return curve;
  }

  const right = addBranch(
    [vec3(-0.3, 0.44, -0.2), vec3(-0.285, 0.68, -0.2), vec3(-0.2, 0.95, -0.23), vec3(0, 1.17, -0.2), vec3(0.24, 1.27, -0.12)],
    0.0075, 15, 0.185, 0.28,
  );
  const left = addBranch(
    [vec3(-0.31, 0.44, -0.2), vec3(-0.33, 0.7, -0.2), vec3(-0.4, 0.98, -0.16), vec3(-0.42, 1.23, -0.2), vec3(-0.36, 1.46, -0.27)],
    0.007, 14, 0.18, 0.28,
  );
  addBranch([right.getPoint(0.45), vec3(-0.1, 1.2, -0.3), vec3(-0.03, 1.42, -0.34)], 0.0045, 8, 0.155, 0.2);
  addBranch([left.getPoint(0.45), vec3(-0.55, 1, -0.05), vec3(-0.7, 1.05, 0.02)], 0.004, 7, 0.15, 0.2);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('surface', new THREE.Float32BufferAttribute(surfaces, 3));
  return geometry;
}

/** 물체 순서: 화병, 그릇, 레몬 다섯 개, 컵. 셰이더의 OBJECT_MASK와 순서가 같다. */
export type ObjectShell = {
  /** xyz가 이어진 삼각형 꼭짓점 */
  positions: number[];
  /** 꼭짓점이 어느 물체에 속하는지 */
  objects: number[];
};

type Profile = [radius: number, height: number][];

const LEMONS = [
  { center: [-0.02, 0.081, 0.37], yaw: 0.5, tilt: 0.04 },
  { center: [0.53, 0.14, 0.04], yaw: 1.5, tilt: 0.1 },
  { center: [0.365, 0.14, 0.135], yaw: 0.5, tilt: -0.12 },
  { center: [0.365, 0.14, -0.055], yaw: 2.7, tilt: 0.1 },
  { center: [0.43, 0.293, 0.052], yaw: 0.25, tilt: 0.22 },
] as const;

/**
 * 물체를 대강 감싸는 폴리곤. 꼭짓점은 렌더러가 거리 함수의 표면으로 끌어다 붙인다.
 * 살짝 부풀려 그리면 광선의 출발점이 되고, 그대로 그리면 비교용 폴리곤 모델이 된다.
 */
export function createObjectShell(): ObjectShell {
  const positions: number[] = [];
  const objects: number[] = [];

  function addGrid(object: number, at: (u: number, v: number) => Point, rows: number, columns: number) {
    for (let i = 0; i < rows; i++) {
      for (let j = 0; j < columns; j++) {
        const a = at(i / rows, j / columns);
        const b = at((i + 1) / rows, j / columns);
        const c = at((i + 1) / rows, (j + 1) / columns);
        const d = at(i / rows, (j + 1) / columns);
        positions.push(...a, ...b, ...c, ...a, ...c, ...d);
        for (let k = 0; k < 6; k++) objects.push(object);
      }
    }
  }

  function addLathe(object: number, x: number, z: number, profile: Profile, segments: number) {
    addGrid(object, (u, v) => {
      const [radius, height] = profile[Math.round(u * (profile.length - 1))];
      const angle = v * 2 * Math.PI;
      return [x + radius * Math.cos(angle), height, z + radius * Math.sin(angle)];
    }, profile.length - 1, segments);
  }

  addLathe(0, -0.3, -0.2, [
    [0.1, 0.004], [0.15, 0.03], [0.19, 0.08], [0.215, 0.14], [0.225, 0.21], [0.215, 0.28], [0.18, 0.35],
    [0.13, 0.41], [0.085, 0.46], [0.066, 0.52], [0.063, 0.58], [0.08, 0.64], [0.09, 0.67], [0.082, 0.68],
    [0.07, 0.67], [0.05, 0.6], [0.045, 0.52], [0.045, 0.45], [0.03, 0.42], [0.001, 0.42],
  ], 24);

  const outerBowl = [0.045, 0.075, 0.11, 0.15, 0.19];
  const innerBowl = [0.19, 0.15, 0.11, 0.075, 0.045, 0.028, 0.022];
  const sphereRadiusAt = (radius: number, height: number) => Math.sqrt(Math.max(radius ** 2 - (0.33 - height) ** 2, 0));
  addLathe(1, 0.42, 0.04, [
    [0.1, 0.004], [0.113, 0.006], [0.112, 0.022],
    ...outerBowl.map((height): Profile[number] => [sphereRadiusAt(0.3275, height), height]),
    [0.3114, 0.23], [0.3086, 0.2367], [0.3019, 0.2395], [0.2952, 0.2367], [0.2924, 0.23],
    ...innerBowl.map((height): Profile[number] => [sphereRadiusAt(0.3085, height), height]),
    [0.001, 0.0215],
  ], 28);

  for (const { center: [x, y, z], yaw, tilt } of LEMONS) {
    addGrid(2, (u, v) => {
      const polar = u * Math.PI;
      const around = v * 2 * Math.PI;
      const length = 0.112 * Math.cos(polar);
      const radius = 0.083 * Math.sin(polar);
      const height = radius * Math.cos(around);
      const depth = radius * Math.sin(around);
      const tiltedLength = Math.cos(tilt) * length - Math.sin(tilt) * height;
      const tiltedHeight = Math.sin(tilt) * length + Math.cos(tilt) * height;
      return [
        x + Math.cos(yaw) * tiltedLength - Math.sin(yaw) * depth,
        y + tiltedHeight,
        z + Math.sin(yaw) * tiltedLength + Math.cos(yaw) * depth,
      ];
    }, 12, 18);
  }

  addLathe(3, -0.63, 0.14, [
    [0.068, 0.002], [0.072, 0.06], [0.075, 0.12], [0.0775, 0.179], [0.0735, 0.181],
    [0.071, 0.12], [0.068, 0.06], [0.064, 0.02], [0.04, 0.014], [0.001, 0.014],
  ], 20);

  return { positions, objects };
}
