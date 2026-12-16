import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregatePlayerPoints } from '../src/lib/compute/scoring.js';

test('aggregatePlayerPoints preserves total points and attributes scoring to each roster', () => {
  const result = aggregatePlayerPoints([
    { roster_id: '1', starters: ['player-a', 'player-b'], starters_points: [20, 8] },
    { roster_id: '2', starters: ['player-a'], starters_points: [35] },
    { roster_id: '1', starters: ['player-a'], starters_points: [15] },
  ]);

  assert.equal(result['player-a'].points, 70);
  assert.deepEqual(result['player-a'].pointsByRoster, { '1': 35, '2': 35 });
  assert.equal(result['player-a'].rosterId, '1');
  assert.equal(result['player-b'].points, 8);
  assert.deepEqual(result['player-b'].pointsByRoster, { '1': 8 });
});

test('aggregatePlayerPoints ignores noncanonical starter aliases and raw player points', () => {
  const result = aggregatePlayerPoints([
    {
      roster_id: '4',
      starters: ['player-a'],
      starter_points: [12],
      player_points: { 'player-a': 999 },
    },
  ]);

  assert.deepEqual(result, {});
});

import {
  computeParticipantPoints,
  hasAuthoritativeTeamScore,
  hasCompleteTeamScoreCoverage,
  readAuthoritativeTeamScore,
} from '../src/lib/compute/scoring.js';

test('computeParticipantPoints prefers Sleeper team points over a starter sum', () => {
  const result = computeParticipantPoints({
    starters: ['starter-a', 'starter-b'],
    starters_points: [24.5, 18],
    players_points: { 'starter-a': 24.5, 'starter-b': 18, 'bench-c': 42 },
    points: 84.5,
  });

  assert.equal(result, 84.5);
});

test('computeParticipantPoints uses Sleeper team points when starter data is missing', () => {
  assert.equal(computeParticipantPoints({
    starters: ['starter-a'],
    player_points: { 'starter-a': 20, 'bench-b': 35 },
    points: 55,
  }), 55);
});

test('computeParticipantPoints preserves explicit historical score overrides', () => {
  assert.equal(computeParticipantPoints({
    __final_score: 91.25,
    starters: ['starter-a'],
    starters_points: [20],
    points: 120,
  }), 91.25);
});


test('computeParticipantPoints prefers Sleeper totals when starter arrays are misaligned', () => {
  assert.equal(computeParticipantPoints({
    starters: ['starter-a'],
    starters_points: [20, 45],
    points: 65,
  }), 65);
  assert.equal(computeParticipantPoints({
    starters_points: [20, 45],
    points: 65,
  }), 65);
});

test('computeParticipantPoints does not build team totals from starter scores', () => {
  assert.equal(computeParticipantPoints({
    starters: ['starter-a', 'starter-b'],
    starters_points: [24.5, 18],
  }), 0);
  assert.equal(computeParticipantPoints({
    starters: ['starter-a'],
    starter_points: [20],
  }), 0);
});


test('authoritative team-score validation accepts zero and rejects missing values', () => {
  assert.equal(hasAuthoritativeTeamScore({ points: 0 }), true);
  assert.equal(hasAuthoritativeTeamScore({ custom_points: 0, points: 12 }), true);
  assert.equal(hasAuthoritativeTeamScore({ starters: ['a'], starters_points: [25] }), false);
  assert.equal(hasAuthoritativeTeamScore({}), false);
  assert.equal(hasAuthoritativeTeamScore({ points: 'unknown' }), false);
  assert.equal(hasAuthoritativeTeamScore({ __final_score: 'invalid', points: 18 }), true);
  assert.equal(hasAuthoritativeTeamScore({ custom_points: 'invalid', points: 18 }), true);
});


test('complete score coverage requires every expected roster exactly once', () => {
  const expected = ['1', '2'];
  assert.equal(hasCompleteTeamScoreCoverage([
    { roster_id: '1', points: 100 },
    { roster_id: '2', points: 90 },
  ], expected), true);
  assert.equal(hasCompleteTeamScoreCoverage([
    { roster_id: '1', points: 100 },
    { roster_id: '2' },
  ], expected), false);
  assert.equal(hasCompleteTeamScoreCoverage([
    { roster_id: '1', points: 100 },
  ], expected), false);
  assert.equal(hasCompleteTeamScoreCoverage([
    { roster_id: '1', points: 100 },
    { roster_id: '1', points: 90 },
    { roster_id: '2', points: 80 },
  ], expected), false);
  assert.equal(hasCompleteTeamScoreCoverage([
    { roster_id: '1', points: 100 },
    { roster_id: '1' },
    { roster_id: '2', points: 80 },
  ], expected), false);
  assert.equal(hasCompleteTeamScoreCoverage([
    { roster_id: '1', points: 100 },
    { roster_id: '2', points: 90 },
    { roster_id: '3', points: 80 },
  ], expected), false);
  assert.equal(hasCompleteTeamScoreCoverage([], expected), false);
});


test('team score parsing skips invalid values and preserves valid zero overrides', () => {
  assert.equal(readAuthoritativeTeamScore('bad', 98.5, 101), 98.5);
  assert.equal(readAuthoritativeTeamScore(0, 98.5), 0);
  assert.equal(readAuthoritativeTeamScore(null, '', undefined), null);
  assert.equal(readAuthoritativeTeamScore('   ', true, 'bad'), null);
});
