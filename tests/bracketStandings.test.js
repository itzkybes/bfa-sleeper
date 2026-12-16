import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveFinalStandingsFromBrackets,
  getChampionshipGame,
} from '../src/lib/compute/brackets.js';

function makeRegularStandings() {
  return Array.from({ length: 14 }, (_, index) => ({
    rosterId: String(index + 1),
    wins: 14 - index,
    losses: index,
    pf: 2000 - index * 10,
  }));
}

function makeCompletedWinnersBracket() {
  return [
    { r: 1, m: 1, t1: '1', t2: '8', w: '1', l: '8' },
    { r: 1, m: 2, t1: '4', t2: '5', w: '4', l: '5' },
    { r: 1, m: 3, t1: '2', t2: '7', w: '2', l: '7' },
    { r: 1, m: 4, t1: '3', t2: '6', w: '3', l: '6' },
    { r: 2, m: 5, p: 1, t1: '1', t2: '4', w: '1', l: '4' },
    { r: 2, m: 6, p: 1, t1: '2', t2: '3', w: '2', l: '3' },
    { r: 2, m: 7, p: 5, t1: '8', t2: '5', w: '8', l: '5' },
    { r: 2, m: 8, p: 7, t1: '7', t2: '6', w: '7', l: '6' },
    { r: 3, m: 9, p: 1, t1: '1', t2: '2', w: '1', l: '2' },
    { r: 3, m: 10, p: 3, t1: '4', t2: '3', w: '3', l: '4' },
    { r: 3, m: 11, p: 5, t1: '8', t2: '6', w: '8', l: '6' },
    { r: 3, m: 12, p: 7, t1: '7', t2: '5', w: '5', l: '7' },
  ];
}

function makeCompletedSixTeamToiletBowl() {
  return [
    { r: 1, m: 1, t1: '9', t2: '12', w: '9', l: '12' },
    { r: 1, m: 2, t1: '10', t2: '11', w: '10', l: '11' },
    { r: 2, m: 3, p: 1, t1: '12', t2: '13', w: '12', l: '13' },
    { r: 2, m: 4, p: 1, t1: '11', t2: '14', w: '14', l: '11' },
    { r: 2, m: 5, p: 3, t1: '9', t2: '10', w: '10', l: '9' },
    { r: 3, m: 6, p: 3, t1: '12', t2: '14', w: '14', l: '12' },
    { r: 3, m: 7, p: 1, t1: '13', t2: '11', w: '13', l: '11' },
  ];
}

test('completed 8-team championship and 6-team Toilet Bowl produce unique 1st-14th places', () => {
  const { finalRanking, champion, championDecided, placementsComplete, bracketComplete } = resolveFinalStandingsFromBrackets(
    makeCompletedWinnersBracket(),
    makeCompletedSixTeamToiletBowl(),
    makeRegularStandings(),
    8
  );

  const rankByRoster = Object.fromEntries(finalRanking.map(({ rosterId, rank }) => [rosterId, rank]));
  assert.equal(finalRanking.length, 14);
  assert.deepEqual(finalRanking.map((row) => row.rank), Array.from({ length: 14 }, (_, index) => index + 1));
  assert.equal(new Set(finalRanking.map((row) => row.rosterId)).size, 14);
  assert.equal(champion, '1');
  assert.equal(championDecided, true);
  assert.equal(placementsComplete, true);
  assert.equal(bracketComplete, true);

  assert.deepEqual(rankByRoster, {
    '1': 1, '2': 2, '3': 3, '4': 4,
    '5': 7, '6': 6, '7': 8, '8': 5,
    '9': 10, '10': 9, '11': 14, '12': 12,
    '13': 13, '14': 11,
  });
});

test('semifinal winners are not declared champion before the actual championship game', () => {
  const semifinalsOnly = makeCompletedWinnersBracket().filter((match) => Number(match.r) <= 2);
  const result = resolveFinalStandingsFromBrackets(
    semifinalsOnly,
    [],
    makeRegularStandings(),
    8
  );

  assert.equal(result.bracketComplete, false);
  assert.equal(result.champion, null);
  assert.equal(result.championshipMatch, null);
  assert.equal(getChampionshipGame(semifinalsOnly, 19), null);
});

test('Finals MVP matchup comes only from the completed third-round championship', () => {
  const bracket = makeCompletedWinnersBracket();
  const game = getChampionshipGame(bracket, 19);
  assert.equal(game.week, 21);
  assert.deepEqual(game.rosterIds, ['1', '2']);
  assert.equal(game.winnerRosterId, '1');
  assert.equal(game.loserRosterId, '2');
});

test('completed championship game can coexist with unfinished placement games without duplicate ranks', () => {
  const winners = makeCompletedWinnersBracket().map((match) =>
    Number(match.r) === 3 && Number(match.p) !== 1
      ? { ...match, w: null, l: null }
      : match
  );
  const result = resolveFinalStandingsFromBrackets(
    winners,
    [],
    makeRegularStandings(),
    8
  );

  assert.equal(result.championDecided, true);
  assert.equal(result.placementsComplete, false);
  assert.equal(result.bracketComplete, false);
  assert.equal(result.champion, '1');
  assert.equal(result.finalRanking.length, 14);
  assert.deepEqual(result.finalRanking.map((row) => row.rank), Array.from({ length: 14 }, (_, index) => index + 1));
});

test('ordinal final-round placement labels map to 1st/2nd, 3rd/4th, 5th/6th and 7th/8th', () => {
  const ordinalBracket = [
    { r: 3, m: 9, p: 1, t1: '1', t2: '2', w: '1', l: '2' },
    { r: 3, m: 10, p: 2, t1: '3', t2: '4', w: '4', l: '3' },
    { r: 3, m: 11, p: 3, t1: '5', t2: '6', w: '5', l: '6' },
    { r: 3, m: 12, p: 4, t1: '7', t2: '8', w: '8', l: '7' },
  ];
  const { finalRanking } = resolveFinalStandingsFromBrackets(
    ordinalBracket,
    [],
    makeRegularStandings(),
    8
  );
  const ranks = Object.fromEntries(finalRanking.map(({ rosterId, rank }) => [rosterId, rank]));
  assert.deepEqual(
    [ranks['1'], ranks['4'], ranks['5'], ranks['8']],
    [1, 3, 5, 7]
  );
  assert.deepEqual(
    [ranks['2'], ranks['3'], ranks['6'], ranks['7']],
    [2, 4, 6, 8]
  );
});

test('2022 eight-team Toilet Bowl assigns the championship loser to last place', () => {
  const eightTeamToiletBowl = [
    { r: 1, m: 1, t1: '7', t2: '14', w: '7', l: '14' },
    { r: 1, m: 2, t1: '8', t2: '13', w: '8', l: '13' },
    { r: 1, m: 3, t1: '9', t2: '12', w: '9', l: '12' },
    { r: 1, m: 4, t1: '10', t2: '11', w: '10', l: '11' },
    { r: 3, m: 5, p: 1, t1: '13', t2: '14', w: '13', l: '14' },
    { r: 3, m: 6, p: 3, t1: '11', t2: '12', w: '11', l: '12' },
    { r: 3, m: 7, p: 5, t1: '9', t2: '10', w: '10', l: '9' },
    { r: 3, m: 8, p: 7, t1: '7', t2: '8', w: '8', l: '7' },
  ];
  const { finalRanking } = resolveFinalStandingsFromBrackets(
    [],
    eightTeamToiletBowl,
    makeRegularStandings(),
    6
  );
  const ranks = Object.fromEntries(finalRanking.map(({ rosterId, rank }) => [rosterId, rank]));
  assert.deepEqual(
    [ranks['13'], ranks['14'], ranks['11'], ranks['12'], ranks['10'], ranks['9'], ranks['8'], ranks['7']],
    [13, 14, 11, 12, 9, 10, 7, 8]
  );
});

test('invalid or duplicated bracket results fall back without producing duplicate final positions', () => {
  const corrupted = [
    { r: 3, m: 9, p: 1, t1: '1', t2: '2', w: '1', l: '2' },
    { r: 3, m: 10, p: 3, t1: '3', t2: '4', w: '1', l: '4' },
  ];
  const { finalRanking } = resolveFinalStandingsFromBrackets(
    corrupted,
    [],
    makeRegularStandings(),
    8
  );
  assert.equal(finalRanking.length, 14);
  assert.deepEqual(finalRanking.map((row) => row.rank), Array.from({ length: 14 }, (_, index) => index + 1));
});


test('six-team playoffs with eight-team Toilet Bowl resolve against separate field sizes', () => {
  const sixTeamWinners = [
    { r: 1, m: 1, t1: '3', t2: '6', w: '3', l: '6' },
    { r: 1, m: 2, t1: '4', t2: '5', w: '4', l: '5' },
    { r: 2, m: 3, p: 1, t1: '1', t2: '3', w: '1', l: '3' },
    { r: 2, m: 4, p: 1, t1: '2', t2: '4', w: '2', l: '4' },
    { r: 2, m: 5, p: 5, t1: '6', t2: '5', w: '5', l: '6' },
    { r: 3, m: 6, p: 1, t1: '1', t2: '2', w: '1', l: '2' },
    { r: 3, m: 7, p: 3, t1: '3', t2: '4', w: '3', l: '4' },
  ];
  const eightTeamToilet = [
    { r: 1, m: 1, t1: '7', t2: '14', w: '7', l: '14' },
    { r: 1, m: 2, t1: '8', t2: '13', w: '8', l: '13' },
    { r: 1, m: 3, t1: '9', t2: '12', w: '9', l: '12' },
    { r: 1, m: 4, t1: '10', t2: '11', w: '10', l: '11' },
    { r: 3, m: 5, p: 1, t1: '13', t2: '14', w: '13', l: '14' },
    { r: 3, m: 6, p: 3, t1: '11', t2: '12', w: '11', l: '12' },
    { r: 3, m: 7, p: 5, t1: '9', t2: '10', w: '9', l: '10' },
    { r: 3, m: 8, p: 7, t1: '7', t2: '8', w: '8', l: '7' },
  ];
  const result = resolveFinalStandingsFromBrackets(
    sixTeamWinners,
    eightTeamToilet,
    makeRegularStandings(),
    6,
    { toiletBowlTeams: 8, playoffWeeks: 3 }
  );
  const ranks = Object.fromEntries(result.finalRanking.map(({ rosterId, rank }) => [rosterId, rank]));
  assert.equal(result.champion, '1');
  assert.deepEqual(
    [ranks['1'], ranks['2'], ranks['3'], ranks['4'], ranks['5'], ranks['6']],
    [1, 2, 3, 4, 5, 6]
  );
  assert.deepEqual(
    [ranks['13'], ranks['14'], ranks['11'], ranks['12'], ranks['9'], ranks['10'], ranks['8'], ranks['7']],
    [13, 14, 11, 12, 9, 10, 7, 8]
  );
  assert.equal(result.bracketComplete, true);
});


test('null Toilet Bowl format falls back to the number of remaining league teams', () => {
  const { bracketComplete, champion } = resolveFinalStandingsFromBrackets(
    makeCompletedWinnersBracket(),
    makeCompletedSixTeamToiletBowl(),
    makeRegularStandings(),
    8,
    { toiletBowlTeams: null, playoffWeeks: 3 }
  );
  assert.equal(bracketComplete, true);
  assert.equal(champion, '1');
});
