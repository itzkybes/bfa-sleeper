import test from 'node:test';
import assert from 'node:assert/strict';
import { getSeasonFormat, validateSeasonFormat } from '../src/lib/compute/seasonFormat.js';

const expected = {
  2022: [19, 20, 6, 8],
  2023: [20, 21, 8, 6],
  2024: [20, 21, 8, 6],
  2025: [19, 20, 8, 6],
};

for (const [season, [regularSeasonWeeks, playoffStart, playoffTeams, toiletBowlTeams]] of Object.entries(expected)) {
  test(`${season} keeps its historical BFA format`, () => {
    assert.deepEqual(getSeasonFormat(season), {
      regularSeasonWeeks,
      playoffStart,
      playoffTeams,
      toiletBowlTeams,
      playoffWeeks: 3,
      fillMissingBracketSlots: Number(season) >= 2023,
      winnersRoundTwoPlacementStyle: 'finish-place',
      playoffEnd: playoffStart + 2,
      leagueTeams: null,
      isSupported: true,
      configurationErrors: [],
    });
  });
}

test('2026 and future seasons use the current BFA format', () => {
  for (const season of [2026, 2027, 2035]) {
    const format = getSeasonFormat(season);
    assert.equal(format.regularSeasonWeeks, 18);
    assert.equal(format.playoffStart, 19);
    assert.equal(format.playoffEnd, 21);
    assert.equal(format.playoffTeams, 8);
    assert.equal(format.toiletBowlTeams, 6);
    assert.equal(format.playoffWeeks, 3);
    assert.equal(format.isSupported, true);
    assert.deepEqual(format.configurationErrors, []);
  }
});

test('Sleeper schedule settings override the defaults and keep week bounds aligned', () => {
  const format = getSeasonFormat(2026, {
    playoff_week_start: 20,
    playoff_teams: 6,
    toilet_bowl_teams: 8,
    num_teams: 14,
    playoff_weeks: 3,
  });
  assert.equal(format.regularSeasonWeeks, 19);
  assert.equal(format.playoffStart, 20);
  assert.equal(format.playoffEnd, 22);
  assert.equal(format.playoffTeams, 6);
  assert.equal(format.toiletBowlTeams, 8);
  assert.equal(format.isSupported, true);
});

test('unsupported bracket sizes and playoff lengths are explicitly rejected', () => {
  const unsupportedSize = getSeasonFormat(2026, {
    playoff_teams: 10, num_teams: 14, playoff_week_start: 19,
  });
  assert.equal(unsupportedSize.isSupported, false);
  assert.ok(unsupportedSize.configurationErrors.some((message) => message.includes('supports either 6 playoff teams')));

  const unsupportedLength = getSeasonFormat(2026, {
    playoff_weeks: 4, num_teams: 14,
  });
  assert.equal(unsupportedLength.isSupported, false);
  assert.ok(unsupportedLength.configurationErrors.some((message) => message.includes('supports three playoff weeks')));
});

test('inconsistent field sizes do not pass format validation', () => {
  const format = getSeasonFormat(2026, {
    playoff_teams: 8, toilet_bowl_teams: 8, num_teams: 14,
  });
  assert.equal(format.isSupported, false);
  assert.ok(format.configurationErrors.some((message) => message.includes('do not add up')));
});

test('unknown seasons use Sleeper schedule settings without inventing the Toilet Bowl size', () => {
  const format = getSeasonFormat(2021, { playoff_week_start: 18, playoff_teams: 4 });
  assert.equal(format.regularSeasonWeeks, 17);
  assert.equal(format.playoffStart, 18);
  assert.equal(format.playoffEnd, 20);
  assert.equal(format.toiletBowlTeams, null);
  assert.equal(format.isSupported, false);
});

test('missing settings and invalid schedule starts return null', () => {
  assert.equal(getSeasonFormat(2021, {}), null);
  assert.equal(getSeasonFormat(2021, { playoff_week_start: 0 }), null);
});

test('validateSeasonFormat catches invalid direct format objects', () => {
  assert.equal(validateSeasonFormat({
    regularSeasonWeeks: 19, playoffStart: 20, playoffTeams: 6, toiletBowlTeams: 8,
    playoffWeeks: 3, winnersRoundTwoPlacementStyle: 'finish-place', leagueTeams: 14,
  }).isSupported, true);
  assert.equal(validateSeasonFormat({
    regularSeasonWeeks: 19, playoffStart: 20, playoffTeams: 8, toiletBowlTeams: 8,
    playoffWeeks: 3, winnersRoundTwoPlacementStyle: 'finish-place', leagueTeams: 16,
  }).isSupported, false);
});


test('invalid explicit Sleeper settings cannot silently fall back to valid defaults', () => {
  for (const settings of [
    { playoff_week_start: 0 },
    { playoff_teams: 0 },
    { playoff_weeks: 0 },
    { toilet_bowl_teams: 'invalid' },
    { num_teams: -2 },
  ]) {
    const format = getSeasonFormat(2026, settings);
    assert.equal(format.isSupported, false);
    assert.ok(format.configurationErrors.length > 0);
  }
});
