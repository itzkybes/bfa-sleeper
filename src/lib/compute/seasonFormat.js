// Canonical BFA season formats. Keep historical changes explicit and validate
// every live Sleeper override before using a bracket layout or final standings.
const SEASON_FORMATS = {
  2022: { regularSeasonWeeks: 19, playoffStart: 20, playoffTeams: 6, toiletBowlTeams: 8, playoffWeeks: 3, fillMissingBracketSlots: false, winnersRoundTwoPlacementStyle: 'finish-place' },
  2023: { regularSeasonWeeks: 20, playoffStart: 21, playoffTeams: 8, toiletBowlTeams: 6, playoffWeeks: 3, fillMissingBracketSlots: true, winnersRoundTwoPlacementStyle: 'finish-place' },
  2024: { regularSeasonWeeks: 20, playoffStart: 21, playoffTeams: 8, toiletBowlTeams: 6, playoffWeeks: 3, fillMissingBracketSlots: true, winnersRoundTwoPlacementStyle: 'finish-place' },
  2025: { regularSeasonWeeks: 19, playoffStart: 20, playoffTeams: 8, toiletBowlTeams: 6, playoffWeeks: 3, fillMissingBracketSlots: true, winnersRoundTwoPlacementStyle: 'finish-place' },
};
const FUTURE_FORMAT = {
  regularSeasonWeeks: 18, playoffStart: 19, playoffTeams: 8, toiletBowlTeams: 6,
  playoffWeeks: 3, fillMissingBracketSlots: true,
  winnersRoundTwoPlacementStyle: 'compact',
};

function positiveInteger(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number > 0 ? number : null;
}

function nonNegativeInteger(value) {
  if (value == null || value === '') return null;
  const number = Number(value);
  return Number.isInteger(number) && number >= 0 ? number : null;
}

/**
 * The bracket resolver supports two BFA field shapes and three playoff weeks.
 * Unsupported live settings are surfaced instead of being drawn with the
 * wrong bracket or treated as confirmed final placements.
 */
export function validateSeasonFormat(format) {
  const errors = [];
  const supportedPair =
    (format?.playoffTeams === 6 && format?.toiletBowlTeams === 8) ||
    (format?.playoffTeams === 8 && format?.toiletBowlTeams === 6);

  if (!Number.isInteger(format?.regularSeasonWeeks) || format.regularSeasonWeeks < 1) {
    errors.push('The regular-season length must be a positive whole number.');
  }
  if (format?.playoffStart !== format?.regularSeasonWeeks + 1) {
    errors.push('The playoff start week must immediately follow the regular season.');
  }
  if (!supportedPair) {
    errors.push('The bracket currently supports either 6 playoff teams with 8 Toilet Bowl teams, or 8 playoff teams with 6 Toilet Bowl teams.');
  }
  if (format?.playoffWeeks !== 3) {
    errors.push('The current bracket layout supports three playoff weeks. This season is configured for ' + format?.playoffWeeks + '.');
  }
  if (!['compact', 'finish-place'].includes(format?.winnersRoundTwoPlacementStyle)) {
    errors.push('The Sleeper placement marker style is not recognized.');
  }
  if (format?.leagueTeams != null &&
      format.playoffTeams + format.toiletBowlTeams !== format.leagueTeams) {
    errors.push('The playoff and Toilet Bowl counts do not add up to the league team count.');
  }

  return { isSupported: errors.length === 0, configurationErrors: errors };
}

export function getSeasonFormat(season, sleeperSettings = {}) {
  const year = Number(season);
  let base = Number.isInteger(year) ? SEASON_FORMATS[year] : null;
  if (!base && Number.isInteger(year) && year >= 2026) base = FUTURE_FORMAT;

  if (!base) {
    const sleeperStart = positiveInteger(sleeperSettings?.playoff_week_start);
    if (!sleeperStart) return null;
    const sleeperPlayoffTeams = positiveInteger(sleeperSettings?.playoff_teams);
    const sleeperWeeks = positiveInteger(sleeperSettings?.playoff_weeks ?? sleeperSettings?.playoff_rounds);
    base = {
      regularSeasonWeeks: sleeperStart - 1,
      playoffStart: sleeperStart,
      playoffTeams: sleeperPlayoffTeams || 8,
      toiletBowlTeams: null,
      playoffWeeks: sleeperWeeks || 3,
      fillMissingBracketSlots: true,
      winnersRoundTwoPlacementStyle: 'finish-place',
    };
  }

  const settingsStart = positiveInteger(sleeperSettings?.playoff_week_start);
  const settingsPlayoffTeams = positiveInteger(sleeperSettings?.playoff_teams);
  const settingsPlayoffWeeks = positiveInteger(sleeperSettings?.playoff_weeks ?? sleeperSettings?.playoff_rounds);
  const explicitToiletTeams = nonNegativeInteger(sleeperSettings?.toilet_bowl_teams);
  const leagueTeams = positiveInteger(sleeperSettings?.num_teams ?? sleeperSettings?.total_rosters);

  const playoffStart = settingsStart || base.playoffStart;
  const playoffTeams = settingsPlayoffTeams || base.playoffTeams;
  const playoffWeeks = settingsPlayoffWeeks || base.playoffWeeks;
  const inferredToiletTeams = leagueTeams != null && leagueTeams >= playoffTeams
    ? leagueTeams - playoffTeams
    : null;
  const toiletBowlTeams = explicitToiletTeams ?? inferredToiletTeams ?? base.toiletBowlTeams;

  const normalized = {
    ...base,
    regularSeasonWeeks: playoffStart - 1,
    playoffStart,
    playoffTeams,
    toiletBowlTeams,
    playoffWeeks,
    playoffEnd: playoffStart + playoffWeeks - 1,
    leagueTeams,
  };
  const validation = validateSeasonFormat(normalized);
  const settingErrors = [];
  const supplied = (key) => sleeperSettings?.[key] != null && sleeperSettings[key] !== '';
  if (supplied('playoff_week_start') && !settingsStart) settingErrors.push('Sleeper playoff_week_start must be a positive whole number.');
  if (supplied('playoff_teams') && !settingsPlayoffTeams) settingErrors.push('Sleeper playoff_teams must be a positive whole number.');
  if ((supplied('playoff_weeks') || supplied('playoff_rounds')) && !settingsPlayoffWeeks) settingErrors.push('Sleeper playoff week count must be a positive whole number.');
  if (supplied('toilet_bowl_teams') && explicitToiletTeams == null) settingErrors.push('Sleeper toilet_bowl_teams must be a non-negative whole number.');
  if ((supplied('num_teams') || supplied('total_rosters')) && leagueTeams == null) settingErrors.push('Sleeper league team count must be a positive whole number.');
  const configurationErrors = [...validation.configurationErrors, ...settingErrors];
  return { ...normalized, isSupported: configurationErrors.length === 0, configurationErrors };
}
