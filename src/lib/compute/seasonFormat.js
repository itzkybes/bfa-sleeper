// Canonical BFA season format. Bracket counts and marker interpretation live
// here so standings, bracket placement, and historical displays stay aligned.
const SEASON_FORMATS = {
  2022: {
    regularSeasonWeeks: 19, playoffStart: 20, playoffTeams: 6, toiletBowlTeams: 8,
    playoffWeeks: 3, fillMissingBracketSlots: false,
    winnersRoundTwoPlacementStyle: 'finish-place',
  },
  2023: {
    regularSeasonWeeks: 20, playoffStart: 21, playoffTeams: 8, toiletBowlTeams: 6,
    playoffWeeks: 3, fillMissingBracketSlots: true,
    winnersRoundTwoPlacementStyle: 'finish-place',
  },
  2024: {
    regularSeasonWeeks: 20, playoffStart: 21, playoffTeams: 8, toiletBowlTeams: 6,
    playoffWeeks: 3, fillMissingBracketSlots: true,
    winnersRoundTwoPlacementStyle: 'finish-place',
  },
  2025: {
    regularSeasonWeeks: 19, playoffStart: 20, playoffTeams: 8, toiletBowlTeams: 6,
    playoffWeeks: 3, fillMissingBracketSlots: true,
    winnersRoundTwoPlacementStyle: 'finish-place',
  },
};
const FUTURE_FORMAT = {
  regularSeasonWeeks: 18, playoffStart: 19, playoffTeams: 8, toiletBowlTeams: 6,
  playoffWeeks: 3, fillMissingBracketSlots: true,
  winnersRoundTwoPlacementStyle: 'compact',
};

export function getSeasonFormat(season, sleeperSettings = {}) {
  const year = Number(season);
  let format = Number.isInteger(year) ? SEASON_FORMATS[year] : null;
  if (!format && Number.isInteger(year) && year >= 2026) format = FUTURE_FORMAT;
  if (!format) {
    const sleeperStart = Number(sleeperSettings?.playoff_week_start);
    if (!Number.isInteger(sleeperStart) || sleeperStart < 1) return null;
    const sleeperTeams = Number(sleeperSettings?.playoff_teams);
    format = {
      regularSeasonWeeks: sleeperStart - 1,
      playoffStart: sleeperStart,
      playoffTeams: Number.isInteger(sleeperTeams) && sleeperTeams > 0 ? sleeperTeams : 8,
      toiletBowlTeams: null,
      playoffWeeks: 3,
      fillMissingBracketSlots: true,
      winnersRoundTwoPlacementStyle: 'finish-place',
    };
  }

  const settingsPlayoffTeams = Number(sleeperSettings?.playoff_teams);
  const playoffTeams = Number.isInteger(settingsPlayoffTeams) && settingsPlayoffTeams > 0
    ? settingsPlayoffTeams
    : format.playoffTeams;
  const totalTeams = Number(sleeperSettings?.num_teams ?? sleeperSettings?.total_rosters);
  const inferredToiletBowlTeams = Number.isInteger(totalTeams) && totalTeams >= playoffTeams
    ? totalTeams - playoffTeams
    : null;
  const settingsToiletBowlTeams = Number(sleeperSettings?.toilet_bowl_teams);
  const toiletBowlTeams = Number.isInteger(settingsToiletBowlTeams) && settingsToiletBowlTeams >= 0
    ? settingsToiletBowlTeams
    : inferredToiletBowlTeams ?? format.toiletBowlTeams;

  return {
    ...format,
    playoffTeams,
    toiletBowlTeams,
    playoffEnd: format.playoffStart + format.playoffWeeks - 1,
  };
}
