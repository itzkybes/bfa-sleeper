import test from 'node:test';
import assert from 'node:assert/strict';
import { BFA_COMMISSIONER_RULES, getLeagueRuleSections } from '../src/lib/compute/leagueRules.js';
import { getSeasonFormat } from '../src/lib/compute/seasonFormat.js';

function section(sections, title) {
  return sections.find((item) => item.title === title);
}

test('rules use the selected season schedule and actual Sleeper team count', () => {
  const format = getSeasonFormat(2026, { num_teams: 14, playoff_teams: 8 });
  const sections = getLeagueRuleSections({
    season: 2026,
    format,
    league: { settings: { num_teams: 14 } },
  });
  assert.ok(section(sections, 'League Format').bullets.includes('14-team head-to-head NBA fantasy league.'));
  assert.ok(section(sections, 'League Format').bullets.includes('The selected season has a 18-week regular season.'));
  assert.ok(section(sections, 'Playoffs & Toilet Bowl').bullets.includes(
    'The playoffs run for 3 weeks, with one week per round and the championship in the final round.'
  ));
});

test('trade deadline text changes when the regular-season length changes', () => {
  const sections = getLeagueRuleSections({
    season: 2025,
    format: getSeasonFormat(2025),
    league: { settings: { num_teams: 14 } },
  });
  assert.ok(section(sections, 'Trades').bullets.includes(
    'The trade deadline is the end of the regular season (Week 19 for this season format).'
  ));
});

test('unsupported season formats do not claim a confirmed playoff structure', () => {
  const format = getSeasonFormat(2026, { num_teams: 14, playoff_teams: 10 });
  const bullets = section(
    getLeagueRuleSections({ season: 2026, format, league: {} }),
    'Playoffs & Toilet Bowl'
  ).bullets;
  assert.ok(bullets.some((item) => item.includes('has not passed')));
  assert.ok(!bullets.some((item) => item.startsWith('The top 10 teams')));
});

test('commissioner-owned rules are held in one editable configuration', () => {
  assert.equal(BFA_COMMISSIONER_RULES.keeper.firstYear, 2022);
  assert.equal(BFA_COMMISSIONER_RULES.keeper.intervalYears, 3);
  assert.equal(BFA_COMMISSIONER_RULES.keeper.keptPlayerCount, 5);
  assert.equal(BFA_COMMISSIONER_RULES.waivers.startingFaab, 50);
  assert.equal(BFA_COMMISSIONER_RULES.trades.samePlayerPairTradeLimit, 1);
  assert.equal(BFA_COMMISSIONER_RULES.playoffs.weeksPerRound, 1);
  assert.equal(BFA_COMMISSIONER_RULES.matchup.toiletBowlLineupRule, 'Toilet Bowl matchup scores use each team’s best possible lineup.');
});
