import test from 'node:test';
import assert from 'node:assert/strict';
import { preserveMatchupScoresByRosterId } from '../src/lib/compute/matchupValidation.js';

test('saved totals stay with the same teams when A/B order changes', () => {
  const previous = {
    teamA: { rosterId: '10' }, teamB: { rosterId: '20' },
    teamAScore: 100, teamBScore: 200,
  };
  const next = {
    teamA: { rosterId: '20' }, teamB: { rosterId: '10' },
  };
  assert.deepEqual(preserveMatchupScoresByRosterId(next, previous), {
    teamA: { rosterId: '20' }, teamB: { rosterId: '10' },
    teamAScore: 200, teamBScore: 100,
  });
});

test('does not move scores to unrelated or unidentified teams', () => {
  const previous = {
    teamA: { rosterId: '10' }, teamB: { rosterId: '20' },
    teamAScore: 100, teamBScore: 200,
  };
  const next = { teamA: { rosterId: '30' }, teamB: {} };
  assert.deepEqual(preserveMatchupScoresByRosterId(next, previous), next);
});

test('does not guess when a previous or next roster identity is duplicated', () => {
  const previous = {
    teamA: { rosterId: '10' }, teamB: { rosterId: '10' },
    teamAScore: 100, teamBScore: 110,
  };
  const next = { teamA: { rosterId: '10' }, teamB: { rosterId: '20' } };
  assert.deepEqual(preserveMatchupScoresByRosterId(next, previous), next);
});

test('does not overwrite scores already placed on a newly built matchup', () => {
  const previous = {
    teamA: { rosterId: '10' }, teamAScore: 100,
  };
  const next = {
    teamA: { rosterId: '10' }, teamAScore: 150,
  };
  assert.deepEqual(preserveMatchupScoresByRosterId(next, previous), next);
});
