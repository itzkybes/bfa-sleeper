import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateNbaPlayerTotals,
  buildScoringComparison,
  playerBoxScoreCategories,
  scorePlayerSeason,
  summarizePositionScoring
} from './scoringLab.js';

test('maps box-score totals to Sleeper categories and derives misses', () => {
  const categories = playerBoxScoreCategories({
    points: 30, totalRb: 10, offensiveRb: 2, defensiveRb: 8,
    fieldGoals: 10, fieldAttempts: 20, ft: 5, ftAttempts: 6,
    threeFg: 5, threeAttempts: 10, games: 2
  });
  assert.equal(categories.pts, 30);
  assert.equal(categories.reb, 10);
  assert.equal(categories.fgmi, 10);
  assert.equal(categories.ftmi, 1);
  assert.equal(categories.tpmi, 5);
});

test('scores supported categories using the supplied weighting', () => {
  const player = {
    points: 20, totalRb: 10, assists: 5, steals: 2,
    blocks: 1, turnovers: 3, threeFg: 4, games: 1
  };
  const points = scorePlayerSeason(player, {
    pts: 0.7, reb: 0.84, ast: 1.05, stl: 2.1, blk: 2.1, to: -0.7, tpm: 0.35
  });
  assert.equal(points, 33.25);
});

test('uses a combined player row instead of double-counting team splits', () => {
  const players = aggregateNbaPlayerTotals([
    { playerId: 'p1', playerName: 'Player One', team: 'AAA', games: 10, points: 100, isPlayoff: false },
    { playerId: 'p1', playerName: 'Player One', team: 'BBB', games: 10, points: 120, isPlayoff: false },
    { playerId: 'p1', playerName: 'Player One', team: 'TOT', games: 20, points: 220, isPlayoff: false },
    { playerId: 'p2', playerName: 'Player Two', team: 'CCC', games: 20, points: 200, isPlayoff: true }
  ]);
  assert.equal(players.length, 1);
  assert.equal(players[0].points, 220);
});

test('calculates ranking movement and position averages', () => {
  const players = [
    { playerId: 'a', playerName: 'Guard A', position: 'PG', games: 10, points: 100, assists: 50, totalRb: 10 },
    { playerId: 'b', playerName: 'Center B', position: 'C', games: 10, points: 80, assists: 10, totalRb: 100 }
  ];
  const comparison = buildScoringComparison(
    players,
    { pts: 1, ast: 1, reb: 0.1 },
    { pts: 0.7, ast: 0.5, reb: 1 },
    'totals'
  );
  assert.equal(comparison.find((row) => row.playerId === 'b').rankChange, 1);
  assert.equal(comparison.find((row) => row.playerId === 'a').rankChange, -1);
  assert.equal(summarizePositionScoring(comparison).length, 2);
});
