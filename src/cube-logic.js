// Pure cube model (no three.js) so it can be tested in node.
// Coordinates are doubled: every position on an n-cube is an integer in
// {-(n-1), …, n-1} (step 2), so quarter turns stay exact.

// face: [axis, side, dir of a clockwise turn seen from outside that face]
export const FACE_DEF = {
  R: [0, 1, -1], L: [0, -1, 1],
  U: [1, 1, -1], D: [1, -1, 1],
  F: [2, 1, -1], B: [2, -1, 1],
};
const SLICE = { M: [0, 1], E: [1, 1], S: [2, -1] }; // follow L, D, F
const ROT = { x: [0, -1], y: [1, -1], z: [2, -1] }; // follow R, U, F

// Quarter turns about an axis, positive = right-hand rule.
export function rotateVec([x, y, z], axis, quarters) {
  for (let i = 0, q = ((quarters % 4) + 4) % 4; i < q; i++) {
    if (axis === 0) [y, z] = [-z, y];
    else if (axis === 1) [x, z] = [z, -x];
    else [x, y] = [-y, x];
  }
  return [x, y, z];
}

export function createCube(n) {
  const m = n - 1, stickers = [];
  for (const [face, [axis, side]] of Object.entries(FACE_DEF)) {
    const [i, j] = [0, 1, 2].filter((k) => k !== axis);
    for (let a = -m; a <= m; a += 2) for (let b = -m; b <= m; b += 2) {
      const pos = [0, 0, 0], normal = [0, 0, 0];
      pos[axis] = side * m; pos[i] = a; pos[j] = b; normal[axis] = side;
      stickers.push({ face, pos, normal });
    }
  }
  return { n, stickers };
}

// "R", "R'", "R2", "2R" (2nd layer), "M", "x" … → { axis, layers, dir } or null.
export function parseMove(token, n) {
  const mt = /^(\d*)([URFDLBMESxyz])(2|')?$/.exec(token);
  if (!mt) return null;
  const depth = mt[1] ? +mt[1] : 1, L = mt[2], m = n - 1;
  const q = mt[3] === '2' ? 2 : mt[3] === "'" ? -1 : 1;
  if (FACE_DEF[L]) {
    if (depth < 1 || depth > n - 1) return null;
    const [axis, side, dir] = FACE_DEF[L];
    return { axis, layers: [side * (m - 2 * (depth - 1))], dir: dir * q };
  }
  if (mt[1]) return null;
  if (SLICE[L]) {
    if (n % 2 === 0) return null;
    const [axis, dir] = SLICE[L];
    return { axis, layers: [0], dir: dir * q };
  }
  const [axis, dir] = ROT[L];
  return { axis, layers: Array.from({ length: n }, (_, i) => 2 * i - m), dir: dir * q };
}

export function toToken({ axis, layers, dir }, n) {
  const m = n - 1, q = ((dir % 4) + 4) % 4;
  const sfx = (base) => (q === 2 ? '2' : (q === 1 ? 1 : -1) === base ? '' : "'");
  if (layers.length === n) return 'xyz'[axis] + sfx(-1);
  const layer = layers[0];
  if (layer === 0) { const L = 'MES'[axis]; return L + sfx(SLICE[L][1]); }
  const face = layer > 0 ? 'RUF'[axis] : 'LDB'[axis];
  const depth = (m - Math.abs(layer)) / 2 + 1;
  return (depth > 1 ? depth : '') + face + sfx(FACE_DEF[face][2]);
}

export function applyMove(cube, { axis, layers, dir }) {
  for (const s of cube.stickers) {
    if (!layers.includes(s.pos[axis])) continue;
    s.pos = rotateVec(s.pos, axis, dir);
    s.normal = rotateVec(s.normal, axis, dir);
  }
}

export function isSolved(cube) {
  const seen = new Map();
  for (const s of cube.stickers) {
    const k = s.normal.join();
    if (seen.has(k) && seen.get(k) !== s.face) return false;
    seen.set(k, s.face);
  }
  return true;
}

export const invertToken = (t) => (t.endsWith("'") ? t.slice(0, -1) : t.endsWith('2') ? t : t + "'");

// Maps a local hit point on the n×n×n outer bounding box to doubled cubie coordinates.
export function hitToGridPos(point, normalAxis, normalSign, n) {
  const m = n - 1, out = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    if (k === normalAxis) out[k] = normalSign * m;
    else {
      const idx = Math.max(0, Math.min(m, Math.floor(point[k] + n / 2)));
      out[k] = 2 * idx - m;
    }
  }
  return out;
}

// Tangent direction (e_axis × faceNormal) on a face for a positive right-hand turn about `axis`.
export function faceTurnTangent(axis, normalAxis, normalSign) {
  const a = [0, 0, 0], b = [0, 0, 0];
  a[axis] = 1; b[normalAxis] = normalSign;
  return [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
}

export const scrambleLength = (n) => (n === 2 ? 11 : n === 3 ? 22 : 20 * (n - 2));

export function randomScramble(n, len, rnd = Math.random) {
  const out = [];
  let lastAxis = -1;
  while (out.length < len) {
    const f = 'URFDLB'[(rnd() * 6) | 0], axis = FACE_DEF[f][0];
    if (axis === lastAxis) continue;
    lastAxis = axis;
    const depth = n > 3 ? 1 + ((rnd() * Math.floor(n / 2)) | 0) : 1;
    out.push((depth > 1 ? depth : '') + f + ['', "'", '2'][(rnd() * 3) | 0]);
  }
  return out;
}
