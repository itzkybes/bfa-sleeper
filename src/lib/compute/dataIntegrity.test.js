import test from 'node:test';
import assert from 'node:assert/strict';
import { auditSeasonSnapshot } from './dataIntegrity.js';

const format = { playoffStart: 19, playoffEnd: 21, playoffTeams: 8 };

function makeWeek() {
  const rows = [];
  for (let index = 0; index < 7; index += 1) {
    const rosterA = index * 2 + 1;
    const rosterB = index * 2 + 2;
    rows.push({
      matchup_id: index + 1,
      teamA: { rosterId: String(rosterA), starters: ['p1'], starters_points: [10] },
      teamB: { rosterId: String(rosterB), starters: ['p2'], starters_points: [12] },
      teamAScore: 100,
      teamBScore: 110
    });
  }
  return rows;
}

test('passes a complete snapshot with aligned starter data', () => {
  const snapshot = {};
  for (let week = 1; week <= 21; week += 1) snapshot[String(week)] = makeWeek();
  snapshot.playoff_week_start = 19;
  snapshot.playoff_teams = 8;
  const report = auditSeasonSnapshot({
    season: 2026, snapshot, expectedFormat: format,
    leagueStatus: 'complete', completedThroughWeek: 21, teamCount: 14
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.checkedWeeks, 21);
});

test('reports missing completed weeks and duplicate teams', () => {
  const snapshot = { '1': makeWeek(), '2': makeWeek() };
  snapshot['2'][1].teamA.rosterId = snapshot['2'][0].teamA.rosterId;
  const report = auditSeasonSnapshot({
    season: 2026, snapshot, expectedFormat: format,
    leagueStatus: 'complete', completedThroughWeek: 21, teamCount: 14
  });
  assert.equal(report.status, 'error');
  assert.ok(report.issues.some((issue) => issue.code === 'week-missing'));
  assert.ok(report.issues.some((issue) => issue.code === 'duplicate-roster'));
});

test('does not inspect the active scoring week or future weeks', () => {
  const snapshot = { '1': makeWeek(), '2': [] };
  const report = auditSeasonSnapshot({
    season: 2026, snapshot, expectedFormat: format,
    leagueStatus: 'in_season', completedThroughWeek: 1, teamCount: 14
  });
  assert.equal(report.checkedWeeks, 1);
  assert.equal(report.status, 'ok');
});


test('marks pre-draft future seasons pending instead of treating missing files as errors', () => {
  const report = auditSeasonSnapshot({
    season: 2027,
    snapshot: null,
    expectedFormat: format,
    leagueStatus: 'pre_draft',
    completedThroughWeek: 0,
    teamCount: 14
  });
  assert.equal(report.status, 'pending');
  assert.equal(report.issues[0].code, 'season-not-active');
});


test('allows postseason byes and placement brackets to omit some rosters', () => {
  const snapshot = {};
  for (let week = 1; week <= 18; week += 1) snapshot[String(week)] = makeWeek();
  snapshot['19'] = makeWeek().slice(0, 6);
  snapshot['20'] = makeWeek().slice(0, 6);
  snapshot['21'] = makeWeek().slice(0, 6);
  const report = auditSeasonSnapshot({
    season: 2026, snapshot,
    expectedFormat: format,
    leagueStatus: 'complete',
    completedThroughWeek: 21,
    teamCount: 14
  });
  assert.equal(report.status, 'ok');
  assert.equal(report.checkedWeeks, 21);
});
