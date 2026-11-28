import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createCube, applyMove, parseMove, isSolved, invertToken, toToken, randomScramble, hitToGridPos, faceTurnTangent } from '../src/cube-logic.js';

const run = (cube, seq) => seq.forEach((t) => applyMove(cube, parseMove(t, cube.n)));

test('four quarter turns are identity', () => {
  for (const [n, toks] of [[3, ['R', 'U', 'F', 'L', 'D', 'B', 'M', 'E', 'S']], [4, ['2R', '2U', 'F']]]) {
    for (const t of toks) {
      const c = createCube(n);
      run(c, [t]);
      assert.ok(!isSolved(c), `${t} should scramble`);
      run(c, [t, t, t]);
      assert.ok(isSolved(c), `${t}x4 should solve`);
    }
  }
});

test("(R U R' U') has order 6", () => {
  const c = createCube(3);
  for (let i = 0; i < 6; i++) run(c, ['R', 'U', "R'", "U'"]);
  assert.ok(isSolved(c));
});

test('scramble followed by its inverse solves', () => {
  for (const n of [2, 3, 4, 5, 7]) {
    const c = createCube(n), s = randomScramble(n, 40);
    run(c, s);
    assert.ok(!isSolved(c));
    run(c, [...s].reverse().map(invertToken));
    assert.ok(isSolved(c));
  }
});

test('whole-cube rotations keep it solved', () => {
  const c = createCube(3);
  run(c, ['x', "y'", 'z2']);
  assert.ok(isSolved(c));
});

test('toToken round-trips parseMove', () => {
  for (const [n, toks] of [[3, ['R', "L'", 'U2', 'M', "E'", 'S2', 'x', "y'", 'z2']], [5, ['2R', '2L2', 'M', '2B2', "D'"]]]) {
    for (const t of toks) assert.equal(toToken(parseMove(t, n), n), t);
  }
});

test('hitToGridPos maps bounding-box hits to exact cubie coordinates', () => {
  assert.deepEqual(hitToGridPos([1.5, 0.9, -0.9], 0, 1, 3), [2, 2, -2]);
  assert.deepEqual(hitToGridPos([0.0, 0.0, 1.5], 2, 1, 3), [0, 0, 2]);
  assert.deepEqual(hitToGridPos([-1.0, 0.4, -0.4], 0, -1, 2), [-1, 1, -1]);
  assert.deepEqual(hitToGridPos([1.5, 1.5, 1.5], 1, 1, 3), [2, 2, 2]); // boundary clamp
});

test('faceTurnTangent is orthogonal to face normal and follows right-hand rule', () => {
  assert.deepEqual(faceTurnTangent(0, 2, 1), [0, -1, 0]); // +X turn moves +Z face down
  assert.deepEqual(faceTurnTangent(1, 2, 1), [1, 0, 0]);  // +Y turn moves +Z face right
  assert.deepEqual(faceTurnTangent(0, 1, 1), [0, 0, 1]);  // +X turn moves +Y face toward +Z
  assert.deepEqual(faceTurnTangent(2, 0, 1), [0, 1, 0]);  // +Z turn moves +X face up
});
