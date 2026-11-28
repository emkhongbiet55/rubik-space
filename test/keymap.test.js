import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clonePreset, setBinding, resolveKey, formatKey } from '../src/keymap.js';

test('resolves clockwise and Shift-inverted moves', () => {
  const b = clonePreset('notation');
  assert.deepEqual(resolveKey(b, 'r', false), { kind: 'move', token: 'R', base: 'R' });
  assert.deepEqual(resolveKey(b, 'R', true), { kind: 'move', token: "R'", base: 'R' });
  assert.deepEqual(resolveKey(b, ' ', false), { kind: 'action', action: 'scramble' });
});

test('cstimer preset maps separate keys for inverse faces', () => {
  const b = clonePreset('cstimer');
  assert.deepEqual(resolveKey(b, 'i', false), { kind: 'move', token: 'R', base: 'R' });
  assert.deepEqual(resolveKey(b, 'k', false), { kind: 'move', token: "R'", base: "R'" });
  assert.deepEqual(resolveKey(b, 'k', true), { kind: 'move', token: 'R', base: "R'" });
});

test('setBinding clears conflicting command and rejects modifier-only keys', () => {
  const b = clonePreset('notation');
  const res = setBinding(b, 'U', 'r');
  assert.equal(res.rejected, false);
  assert.equal(res.cleared, 'R');
  assert.equal(res.bindings.U, 'r');
  assert.equal(res.bindings.R, '');

  const bad = setBinding(res.bindings, 'U', 'Shift');
  assert.equal(bad.rejected, true);
  assert.equal(bad.bindings.U, 'r');
});

test('formatKey formats special and single keys cleanly', () => {
  assert.equal(formatKey(' '), 'Space');
  assert.equal(formatKey('ArrowUp'), '↑');
  assert.equal(formatKey('r'), 'R');
  assert.equal(formatKey(''), '');
});
