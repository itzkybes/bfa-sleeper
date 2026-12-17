import test from 'node:test';
import assert from 'node:assert/strict';
import {
  getLatestFullyScoredWeek,
  buildWeeklySpotlight,
  buildTeamWeekScores,
  buildHistoricalMatchupRecords,
  buildCurrentSeasonMvpRace,
  buildRecordWatch,
  buildSameWeekHistory
} from '../src/lib/compute/homepageInsights.js';

const entry = (rosterId, points, starters = [], starters_points = []) => ({
  roster_id: String(rosterId),
  __final_score: points,
  starters,
  starters_points
});

test('latest week skips partial score snapshots', () => {
  const standings = {
    completedThroughWeek: 3,
    rosterMap: { 1: {}, 2: {} },
    collectedMatchups: {
      1: [entry(1, 100), entry(2, 90)],
      2: [entry(1, 120), entry(2, null)],
      3: [entry(1, 130), entry(2, 125)]
    }
  };
  assert.equal(getLatestFullyScoredWeek(standings), 3);
  standings.collectedMatchups[3][1].__final_score = null;
  assert.equal(getLatestFullyScoredWeek(standings), 1);
});

test('weekly spotlight uses selected starter points and finds matchup highlights', () => {
  const rows = [
    {
      teamA: { name: 'Alpha', points: 220, starters: ['p1'], starters_points: [45], avatar: 'a' },
      teamB: { name: 'Beta', points: 180, starters: ['p2'], starters_points: [32], avatar: 'b' }
    },
    {
      teamA: { name: 'Gamma', points: 205, starters: ['p3'], starters_points: [50] },
      teamB: { name: 'Delta', points: 203, starters: ['p4'], starters_points: [20] }
    }
  ];
  const spotlight = buildWeeklySpotlight(rows);
  assert.equal(spotlight.topTeam.name, 'Alpha');
  assert.equal(spotlight.topPlayer.playerId, 'p3');
  assert.equal(spotlight.topPlayer.points, 50);
  assert.equal(spotlight.biggestWin.margin, 40);
  assert.equal(spotlight.closestMatchup.margin, 2);
});

test('record scores include the playoff field but exclude Toilet Bowl teams', () => {
  const standings = [{
    season: '2025',
    playoffStart: 2,
    playoffEnd: 2,
    rosterMap: { 1: { team_name: 'One' }, 2: { team_name: 'Two' }, 3: { team_name: 'Three' }, 4: { team_name: 'Four' } },
    playoffRosterIds: ['1', '2'],
    collectedMatchups: {
      1: [entry(1, 300), entry(2, 250), entry(3, 310), entry(4, 240)]
    },
    playoffMatchups: {
      2: [entry(1, 280), entry(2, 270)]
    }
  }];
  const scores = buildTeamWeekScores(standings);
  assert.equal(scores.some((row) => row.rosterId === '3' && row.week === 2), false);
  assert.equal(scores[0].points, 310);
  const watch = buildRecordWatch(scores, '2025');
  assert.equal(watch.allTimeBest.points, 310);
  assert.equal(watch.currentSeasonBest.points, 310);
  assert.equal(watch.pointsToRecord, 0);
});

test('same-week history fallback compares prior seasons only and keeps each season high score', () => {
  const scores = [
    { season: '2026', week: 8, points: 330 },
    { season: '2025', week: 8, points: 280 },
    { season: '2025', week: 8, points: 290 },
    { season: '2024', week: 8, points: 300 },
    { season: '2024', week: 7, points: 350 }
  ];
  const history = buildSameWeekHistory(scores, 8, '2026');
  assert.deepEqual(history.map((row) => [row.season, row.fallback.points]), [['2025', 290], ['2024', 300]]);
});


test('historical records include player and matchup scorelines while excluding Toilet Bowl games', () => {
  const matchupEntry = (rosterId, points, playerId, playerPoints, matchupId, teamName) => ({
    ...entry(rosterId, points, [playerId], [playerPoints]),
    matchup_id: matchupId,
    __team_name: teamName
  });
  const standings = [{
    season: '2025',
    playoffStart: 2,
    playoffEnd: 2,
    rosterMap: {
      1: { team_name: 'Alpha' },
      2: { team_name: 'Beta' },
      3: { team_name: 'Gamma' },
      4: { team_name: 'Delta' }
    },
    playoffRosterIds: ['1', '2'],
    collectedMatchups: {
      1: [
        matchupEntry(1, 300, 'p1', 88, 1, 'Alpha'),
        matchupEntry(2, 250, 'p2', 67, 1, 'Beta'),
        matchupEntry(3, 310, 'p3', 99, 2, 'Gamma'),
        matchupEntry(4, 240, 'p4', 60, 2, 'Delta')
      ],
      2: [
        matchupEntry(1, 280, 'p1', 70, 3, 'Alpha'),
        matchupEntry(2, 270, 'p2', 80, 3, 'Beta'),
        matchupEntry(3, 400, 'toilet-player', 120, 4, 'Gamma'),
        matchupEntry(4, 100, 'other-toilet-player', 55, 4, 'Delta')
      ]
    },
    playoffMatchups: {
      2: [
        matchupEntry(1, 280, 'p1', 70, 3, 'Alpha'),
        matchupEntry(2, 270, 'p2', 80, 3, 'Beta')
      ]
    }
  }];

  const historical = buildHistoricalMatchupRecords(standings);
  assert.equal(historical.matchups.length, 3);
  assert.equal(historical.matchups.some((row) => row.teamA.name === 'Gamma' && row.week === 2), false);
  assert.equal(historical.highestPlayerScore.playerId, 'p3');
  assert.equal(historical.highestPlayerScore.points, 99);

  const scores = buildTeamWeekScores(standings);
  const watch = buildRecordWatch(scores, '2025', historical);
  assert.equal(watch.biggestWin.margin, 70);
  assert.equal(watch.closestMatchup.margin, 10);
  assert.equal(watch.highestScoringMatchup.totalPoints, 550);
});

test('same-week history shows each prior season high-scoring and closest matchups', () => {
  const historicalMatchups = [
    {
      key: '2025-8-1', season: '2025', week: 8, totalPoints: 510, margin: 10,
      teamA: { name: 'One', points: 260 }, teamB: { name: 'Two', points: 250 }
    },
    {
      key: '2025-8-2', season: '2025', week: 8, totalPoints: 540, margin: 60,
      teamA: { name: 'Three', points: 300 }, teamB: { name: 'Four', points: 240 }
    },
    {
      key: '2025-8-3', season: '2025', week: 8, totalPoints: 500, margin: 2,
      teamA: { name: 'Five', points: 251 }, teamB: { name: 'Six', points: 249 }
    },
    {
      key: '2024-8-1', season: '2024', week: 8, totalPoints: 500, margin: 10,
      teamA: { name: 'Seven', points: 255 }, teamB: { name: 'Eight', points: 245 }
    },
    {
      key: '2024-8-2', season: '2024', week: 8, totalPoints: 490, margin: 4,
      teamA: { name: 'Nine', points: 247 }, teamB: { name: 'Ten', points: 243 }
    },
    {
      key: '2024-7-1', season: '2024', week: 7, totalPoints: 600, margin: 0,
      teamA: { name: 'Eleven', points: 300 }, teamB: { name: 'Twelve', points: 300 }
    }
  ];
  const history = buildSameWeekHistory([], 8, '2026', historicalMatchups);
  assert.deepEqual(
    history.map((row) => [
      row.season,
      row.highestScoring.totalPoints,
      row.closestGame.margin
    ]),
    [
      ['2025', 540, 2],
      ['2024', 500, 4]
    ]
  );
});

test('same-week history fallback keeps prior season highs when matchup rows are missing', () => {
  const scores = [
    { season: '2025', week: 8, points: 280 },
    { season: '2025', week: 8, points: 290 },
    { season: '2024', week: 8, points: 300 }
  ];
  const history = buildSameWeekHistory(scores, 8, '2026');
  assert.deepEqual(
    history.map((row) => [row.season, row.fallback.points]),
    [['2025', 290], ['2024', 300]]
  );
});

test('current-season MVP race uses completed regular-season selected-starter totals only', () => {
  const standings = {
    completedThroughWeek: 2,
    regularSeasonWeeks: 3,
    playoffStart: 4,
    rosterMap: {
      1: { team_name: 'Alpha', team_avatar: 'alpha.png' },
      2: { team_name: 'Beta', owner_avatar: 'beta.png' }
    },
    collectedMatchups: {
      1: [
        entry(1, 200, ['p1', 'p2'], [30, 5]),
        entry(2, 150, ['p3'], [40])
      ],
      2: [
        entry(1, 210, ['p1'], [20]),
        entry(2, 160, ['p1', 'p3'], [15, 25])
      ],
      3: [
        entry(1, 190, ['p2'], [100]),
        entry(2, 180, ['p3'], [100])
      ],
      4: [
        entry(1, 300, ['p2'], [900]),
        entry(2, 280, ['p3'], [800])
      ]
    }
  };

  const race = buildCurrentSeasonMvpRace(standings);

  assert.equal(race.throughWeek, 2);
  assert.equal(race.regularSeasonWeeks, 3);
  assert.equal(race.regularSeasonComplete, false);
  assert.deepEqual(
    race.players.map((player) => [player.rank, player.playerId, player.points]),
    [[1, 'p1', 65], [2, 'p3', 65], [3, 'p2', 5]]
  );
  assert.equal(race.players[0].teamName, 'Alpha');
  assert.equal(race.players[0].avatar, 'alpha.png');
  assert.equal(race.players[1].teamName, 'Beta');
  assert.equal(race.players[1].avatar, 'beta.png');
});

