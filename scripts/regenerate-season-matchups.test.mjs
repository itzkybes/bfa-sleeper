import test from 'node:test';
import assert from 'node:assert/strict';
import { buildWeekRows, getLatestFinalizedWeek, selectCurrentSeason } from './regenerate-season-matchups.mjs';

const rosterMap = {
  '1': { team_name: 'Team One', owner_name: 'Owner One' },
  '2': { team_name: 'Team Two', owner_name: 'Owner Two' },
};

function makeEntry(rosterId, overrides = {}) {
  return {
    matchup_id: 1,
    roster_id: rosterId,
    starters: [`player-${rosterId}-1`, `player-${rosterId}-2`],
    starters_points: [12.5, 7.5],
    ...overrides,
  };
}

function generate(raw, options = {}) {
  return buildWeekRows(raw, {
    week: 5,
    completedThroughWeek: 5,
    rosterMap,
    ...options,
  });
}

test('full-season and one-week generation share the same Sleeper score precedence', () => {
  const raw = [
    makeEntry('1', { custom_points: 105.25, points: 99.5 }),
    makeEntry('2', { points: 88.75 }),
  ];

  const { rows } = generate(raw);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].teamAScore, 105.25);
  assert.equal(rows[0].teamBScore, 88.75);
  assert.equal(rows[0].validated, false);
  assert.equal(rows[0].teamA.name, 'Team One');
  assert.deepEqual(rows[0].teamA.starters, ['player-1-1', 'player-1-2']);
  assert.deepEqual(rows[0].teamA.starters_points, [12.5, 7.5]);
});

test('custom_points takes precedence over points and points is the fallback', () => {
  const raw = [
    makeEntry('1', { custom_points: 0, points: 99.5 }),
    makeEntry('2', { custom_points: null, points: 88.75 }),
  ];

  const { rows } = generate(raw);

  assert.equal(rows[0].teamAScore, 0);
  assert.equal(rows[0].teamBScore, 88.75);
});

test('legacy saved scores without roster identities are ignored while current totals are used', () => {
  const previousRows = [{
    matchup_id: 1,
    teamAScore: 262.18,
    teamBScore: 77.77,
    validated: true,
  }];
  const raw = [
    makeEntry('1', { custom_points: 105.25 }),
    makeEntry('2', { points: 88.75 }),
  ];

  const { rows } = generate(raw, { previousRows });
  assert.equal(rows[0].teamAScore, 105.25);
  assert.equal(rows[0].teamBScore, 88.75);
  assert.equal(rows[0].validated, false);
});

test('starter points are never used as a fallback for team totals', () => {
  const unmatchedPrevious = { matchup_id: 2, week: 5, teamAScore: 10, teamBScore: 11, validated: true };
  const raw = [
    makeEntry('1'),
    makeEntry('2', { starters_points: [4.25, 3.5] }),
  ];

  const { rows, teamTotalsFromSleeper, teamTotalsMissing } = generate(raw, {
    previousRows: [unmatchedPrevious],
  });

  assert.equal(Object.hasOwn(rows[0], 'teamAScore'), false);
  assert.equal(Object.hasOwn(rows[0], 'teamBScore'), false);
  assert.deepEqual(rows[1], { ...unmatchedPrevious, validated: false });
  assert.equal(rows[1].validated, false);
  assert.equal(teamTotalsFromSleeper, 0);
  assert.equal(teamTotalsMissing, 2);
});

test('incomplete API matchups do not count as rebuilt matchups', () => {
  const { rows, rebuiltMatchups } = generate(
    [makeEntry('1')],
    { previousRows: [{ matchup_id: 2, week: 5 }] },
  );

  assert.equal(rebuiltMatchups, 0);
  assert.deepEqual(rows, [{ matchup_id: 2, week: 5, validated: false }]);
});

test('only weeks Sleeper marks as scored are eligible for refresh', () => {
  const format = { playoffEnd: 21 };

  // Sleeper can move the active leg before the final-score marker advances.
  assert.equal(getLatestFinalizedWeek({
    status: 'in_season',
    current_leg: 7,
    last_scored_leg: 5,
  }, format), 5);

  // Once Sleeper finalizes another week, that week becomes eligible.
  assert.equal(getLatestFinalizedWeek({
    status: 'in_season',
    current_leg: 8,
    last_scored_leg: 6,
  }, format), 6);
});

test('completed seasons expose the final configured week for explicit manual refreshes', () => {
  const format = { playoffEnd: 21 };
  assert.equal(getLatestFinalizedWeek({ status: 'complete', current_leg: 21 }, format), 21);
});

test('missing or invalid final-score markers do not make a week eligible', () => {
  const format = { playoffEnd: 21 };
  assert.equal(getLatestFinalizedWeek({ status: 'in_season', current_leg: 8 }, format), 0);
  assert.equal(getLatestFinalizedWeek({ status: 'in_season', last_scored_leg: 0 }, format), 0);
  assert.equal(getLatestFinalizedWeek({ status: 'in_season', last_scored_leg: null }, format), 0);
  assert.equal(getLatestFinalizedWeek({ status: 'in_season', last_scored_leg: 25 }, format), 21);
  assert.equal(getLatestFinalizedWeek({ status: 'pre_draft', last_scored_leg: 18 }, format), 0);
  assert.equal(getLatestFinalizedWeek({ status: 'drafting', last_scored_leg: 18 }, format), 0);
});

test('scheduled sync selects the active season instead of a completed anchor season', () => {
  const seasons = [
    { season: '2022', league_id: 'oldest', status: 'complete' },
    { season: '2025', league_id: 'anchor', status: 'complete' },
    { season: '2026', league_id: 'current', status: 'in_season', current_leg: 9 },
  ];

  assert.equal(selectCurrentSeason(seasons)?.league_id, 'current');
});

test('scheduled sync chooses the newest season when more than one is active', () => {
  const seasons = [
    { season: '2026', league_id: 'older-active', status: 'in_season' },
    { season: '2027', league_id: 'newer-active', status: 'in_season' },
  ];

  assert.equal(selectCurrentSeason(seasons)?.league_id, 'newer-active');
});

test('scheduled sync falls back to the newest discovered season when none is active', () => {
  const seasons = [
    { season: '2025', league_id: 'completed', status: 'complete' },
    { season: '2026', league_id: 'upcoming', status: 'pre_draft' },
  ];

  assert.equal(selectCurrentSeason(seasons)?.league_id, 'upcoming');
  assert.equal(selectCurrentSeason([]), null);
});


test('saved scores follow roster IDs when Sleeper reverses matchup sides', () => {
  const previousRows = [{
    matchup_id: 1,
    teamA: { rosterId: '1' },
    teamB: { rosterId: '2' },
    teamAScore: 262.18,
    teamBScore: 251.95,
    validated: true,
  }];
  const raw = [
    makeEntry('2', { points: 88.75 }),
    makeEntry('1', { points: 105.25 }),
  ];

  const { rows } = generate(raw, { previousRows });
  assert.equal(rows[0].teamA.rosterId, '2');
  assert.equal(rows[0].teamB.rosterId, '1');
  assert.equal(rows[0].teamAScore, 251.95);
  assert.equal(rows[0].teamBScore, 262.18);
  assert.equal(rows[0].validated, false);
});

test('saved score is not copied when the prior roster identity does not match', () => {
  const previousRows = [{
    matchup_id: 1,
    teamA: { rosterId: 'old-a' },
    teamB: { rosterId: 'old-b' },
    teamAScore: 262.18,
    teamBScore: 251.95,
  }];
  const { rows } = generate([
    makeEntry('1', { points: 105.25 }),
    makeEntry('2', { points: 88.75 }),
  ], { previousRows });

  assert.equal(rows[0].teamAScore, 105.25);
  assert.equal(rows[0].teamBScore, 88.75);
});
