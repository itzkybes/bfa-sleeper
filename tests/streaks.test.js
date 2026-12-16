import test from 'node:test';
import assert from 'node:assert/strict';
import { computeStreaks } from '../src/lib/compute/streaks.js';

test('a missing week breaks a winning streak', () => {
  assert.deepEqual(computeStreaks([
    { week: 1, result: 'W' },
    { week: 3, result: 'W' },
  ]), { maxW: 1, maxL: 0 });
});

test('a missing week breaks a losing streak', () => {
  assert.deepEqual(computeStreaks([
    { week: 2, result: 'L' },
    { week: 3, result: 'L' },
    { week: 5, result: 'L' },
  ]), { maxW: 0, maxL: 2 });
});

test('a completed week with no win or loss resets both streaks', () => {
  assert.deepEqual(computeStreaks([
    { week: 1, result: 'W' },
    { week: 2, result: null },
    { week: 3, result: 'W' },
    { week: 4, result: 'L' },
  ]), { maxW: 1, maxL: 1 });
});

test('legacy chronological W/L arrays remain supported', () => {
  assert.deepEqual(computeStreaks(['W', 'W', 'L', 'L', 'L']), { maxW: 2, maxL: 3 });
});
