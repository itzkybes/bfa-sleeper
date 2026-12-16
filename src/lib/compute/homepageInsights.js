import {
  computeParticipantPoints,
  hasAuthoritativeTeamScore,
  hasCompleteTeamScoreCoverage,
  starterPointsByPid
} from './scoring.js';

/**
 * Find the latest completed week with a score for every roster in the league.
 * Partial snapshots are skipped so the homepage never presents an incomplete
 * week as the previous week's final results.
 */
export function getLatestFullyScoredWeek(standings) {
  if (!standings) return null;
  const completedThroughWeek = Number(standings.completedThroughWeek) || 0;
  const expectedRosterIds = Object.keys(standings.rosterMap || {});
  if (!expectedRosterIds.length || completedThroughWeek < 1) return null;

  return Object.keys(standings.collectedMatchups || {})
    .map(Number)
    .filter((week) =>
      Number.isInteger(week) &&
      week >= 1 &&
      week <= completedThroughWeek &&
      hasCompleteTeamScoreCoverage(
        standings.collectedMatchups[String(week)],
        expectedRosterIds
      )
    )
    .sort((a, b) => b - a)[0] ?? null;
}

/**
 * Summarize completed matchup rows. Player leaders use selected starter
 * scores only; team totals remain the authoritative saved team scores.
 */
export function buildWeeklySpotlight(matchupRows = []) {
  const teams = [];
  const playerScores = [];
  let biggestWin = null;
  let closestMatchup = null;

  for (const row of Array.isArray(matchupRows) ? matchupRows : []) {
    const sides = [row?.teamA, row?.teamB].filter((team) =>
      team && team.name !== 'BYE' && Number.isFinite(Number(team.points))
    );

    for (const team of sides) {
      teams.push(team);
      const starterMap = starterPointsByPid(team);
      if (!starterMap) continue;
      for (const [playerId, pointsValue] of Object.entries(starterMap)) {
        const points = Number(pointsValue);
        if (!Number.isFinite(points) || points <= 0) continue;
        playerScores.push({
          playerId,
          points,
          teamName: team.name,
          ownerName: team.ownerName,
          rosterId: team.rosterId,
          avatar: team.avatar
        });
      }
    }

    if (sides.length !== 2) continue;
    const [teamA, teamB] = sides;
    const margin = Math.abs(Number(teamA.points) - Number(teamB.points));
    if (!Number.isFinite(margin) || margin <= 0.01) continue;

    const winner = Number(teamA.points) > Number(teamB.points) ? teamA : teamB;
    const loser = winner === teamA ? teamB : teamA;
    if (!biggestWin || margin > biggestWin.margin) {
      biggestWin = { winner, loser, margin };
    }
    if (!closestMatchup || margin < closestMatchup.margin) {
      closestMatchup = { winner, loser, margin };
    }
  }

  const topTeam = teams.slice().sort((a, b) => Number(b.points) - Number(a.points))[0] || null;
  const topPlayer = playerScores.sort((a, b) => b.points - a.points)[0] || null;

  return {
    topTeam,
    topPlayer,
    biggestWin,
    closestMatchup,
    teamCount: teams.length
  };
}

/**
 * Collect complete team-week scores from regular-season games and the
 * championship playoff field. Toilet Bowl teams are deliberately excluded
 * from playoff scoring records, matching the existing Records pages.
 */
export function buildTeamWeekScores(standingsResults = []) {
  const scores = [];

  for (const result of Array.isArray(standingsResults) ? standingsResults : []) {
    if (!result) continue;
    const rosterMap = result.rosterMap || {};
    const allRosterIds = Object.keys(rosterMap);
    const playoffRosterIds = Array.isArray(result.playoffRosterIds)
      ? result.playoffRosterIds.map(String)
      : [];
    const playoffStart = Number(result.playoffStart);
    const playoffEnd = Number(result.playoffEnd);

    if (
      !Number.isInteger(playoffStart) ||
      playoffStart < 1 ||
      !Number.isInteger(playoffEnd) ||
      playoffEnd < playoffStart
    ) continue;

    for (const [weekText, regularEntries] of Object.entries(result.collectedMatchups || {})) {
      const week = Number(weekText);
      if (!Number.isInteger(week) || week < 1 || week > playoffEnd) continue;

      const isPlayoffWeek = week >= playoffStart;
      const entries = isPlayoffWeek
        ? (result.playoffMatchups?.[weekText] || [])
        : regularEntries;
      const expectedRosterIds = isPlayoffWeek ? playoffRosterIds : allRosterIds;

      if (
        !expectedRosterIds.length ||
        !hasCompleteTeamScoreCoverage(entries, expectedRosterIds)
      ) continue;

      for (const entry of entries) {
        if (!hasAuthoritativeTeamScore(entry)) continue;
        const rosterId = String(entry.roster_id ?? entry.rosterId ?? '');
        const meta = rosterMap[rosterId] || {};
        const points = computeParticipantPoints(entry);
        if (!Number.isFinite(points)) continue;

        scores.push({
          key: String(result.season) + '-' + week + '-' + rosterId,
          season: result.season,
          week,
          phase: isPlayoffWeek ? 'Playoffs' : 'Regular Season',
          points: Math.round(points * 100) / 100,
          rosterId,
          teamName: meta.team_name || entry.__team_name || 'Unknown team',
          ownerName: meta.owner_name || entry.__owner_name || '',
          avatar: meta.team_avatar || meta.owner_avatar || null
        });
      }
    }
  }

  return scores.sort((a, b) =>
    b.points - a.points ||
    Number(b.season) - Number(a.season) ||
    b.week - a.week
  );
}

/** Compare the active season's best team score with the all-time BFA high. */
export function buildRecordWatch(teamWeekScores = [], currentSeason = null) {
  const sorted = (Array.isArray(teamWeekScores) ? teamWeekScores : [])
    .filter((row) => Number.isFinite(Number(row.points)))
    .slice()
    .sort((a, b) => b.points - a.points);

  const allTimeBest = sorted[0] || null;
  const currentSeasonBest = sorted.find(
    (row) => String(row.season) === String(currentSeason)
  ) || null;

  return {
    allTimeBest,
    currentSeasonBest,
    pointsToRecord: allTimeBest && currentSeasonBest
      ? Math.max(0, Math.round((allTimeBest.points - currentSeasonBest.points) * 100) / 100)
      : null
  };
}

/**
 * Week-based historical lookback. Season snapshots store fantasy week
 * numbers and scores, but not calendar dates, so this avoids inventing an
 * exact "on this date" event.
 */
export function buildSameWeekHistory(teamWeekScores = [], week = null, currentSeason = null) {
  const targetWeek = Number(week);
  if (!Number.isInteger(targetWeek) || targetWeek < 1) return [];

  const olderSeasons = new Map();
  for (const row of Array.isArray(teamWeekScores) ? teamWeekScores : []) {
    if (
      Number(row.week) !== targetWeek ||
      String(row.season) === String(currentSeason)
    ) continue;
    const key = String(row.season);
    const prior = olderSeasons.get(key);
    if (!prior || Number(row.points) > Number(prior.points)) {
      olderSeasons.set(key, row);
    }
  }

  return [...olderSeasons.values()].sort(
    (a, b) => Number(b.season) - Number(a.season)
  );
}
