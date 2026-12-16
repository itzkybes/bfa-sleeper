import test from 'node:test';
import assert from 'node:assert/strict';
import { withUnvalidatedMatchup } from '../src/lib/compute/matchupValidation.js';

test('new matchups default to unvalidated, including future-season weeks', () => {
  const matchup = { matchup_id: 1, week: 24, teamA: { rosterId: '1' } };

  assert.deepEqual(withUnvalidatedMatchup(matchup), { ...matchup, validated: false });
});

test('regenerated matchups reset prior validation so they can be manually checked again', () => {
  const matchup = { matchup_id: 2, week: 24, validated: true, teamAScore: 100 };

  assert.deepEqual(withUnvalidatedMatchup(matchup), { ...matchup, validated: false });
});

test('the helper does not mutate the original matchup', () => {
  const matchup = { matchup_id: 3, validated: true };
  const generated = withUnvalidatedMatchup(matchup);

  assert.equal(matchup.validated, true);
  assert.equal(generated.validated, false);
  assert.notEqual(generated, matchup);
});

test('invalid values are rejected', () => {
  assert.throws(() => withUnvalidatedMatchup(null), TypeError);
  assert.throws(() => withUnvalidatedMatchup([]), TypeError);
});
