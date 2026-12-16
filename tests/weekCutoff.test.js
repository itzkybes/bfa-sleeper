import test from 'node:test';
import assert from 'node:assert/strict';
import { getCompletedWeekForLeague } from '../src/lib/compute/weekCutoff.js';

test('active season exposes only weeks Sleeper marks as scored', () => {
  assert.equal(getCompletedWeekForLeague({
    status: 'in_season', settings: { leg: 10, last_scored_leg: 8 }
  }, 21), 8);
  assert.equal(getCompletedWeekForLeague({
    status: 'in_season', settings: { leg: '4', last_scored_leg: '2' }
  }, 21), 2);
});

test('an advanced active leg does not imply that the prior week is finalized', () => {
  assert.equal(getCompletedWeekForLeague({
    status: 'in_season', settings: { leg: 10 }
  }, 21), 0);
  assert.equal(getCompletedWeekForLeague({
    status: 'in_season', settings: { leg: 1, last_scored_leg: 0 }
  }, 21), 0);
});

test('completed seasons expose only their configured season weeks', () => {
  assert.equal(getCompletedWeekForLeague({ status: 'complete', settings: { leg: 10 } }, 21), 21);
  assert.equal(getCompletedWeekForLeague({ status: 'complete' }, 23), 23);
});

test('pre-draft, drafting, and unknown seasons expose no stats', () => {
  assert.equal(getCompletedWeekForLeague({ status: 'pre_draft', settings: { leg: 1 } }, 21), 0);
  assert.equal(getCompletedWeekForLeague({ status: 'drafting', settings: { leg: 1 } }, 21), 0);
  assert.equal(getCompletedWeekForLeague(null, 21), 0);
});

test('active season cutoff is capped at the configured final week', () => {
  assert.equal(getCompletedWeekForLeague({
    status: 'in_season', settings: { leg: 25, last_scored_leg: 25 }
  }, 21), 21);
});

test('missing or invalid last-scored markers conservatively expose no weeks', () => {
  assert.equal(getCompletedWeekForLeague({ status: 'in_season', settings: {} }, 21), 0);
  assert.equal(getCompletedWeekForLeague({ status: 'in_season', settings: { last_scored_leg: 0 } }, 21), 0);
  assert.equal(getCompletedWeekForLeague({ status: 'in_season', settings: { last_scored_leg: 'unknown' } }, 21), 0);
});


test('missing format end falls back to Sleeper last-scored marker, not a fixed week count', () => {
  assert.equal(getCompletedWeekForLeague({
    status: 'complete',
    settings: { last_scored_leg: 22 },
  }), 22);
  assert.equal(getCompletedWeekForLeague({ status: 'complete', settings: {} }), 0);
});
