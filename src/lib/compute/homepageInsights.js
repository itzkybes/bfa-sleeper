import {
  computeParticipantPoints,
  hasAuthoritativeTeamScore,
  hasCompleteTeamScoreCoverage,
  starterPointsByPid,
  aggregatePlayerPoints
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


/**
 * Build all-time homepage records from complete saved BFA matchup snapshots.
 * Regular-season matchups use the full league; playoff records use only the
 * championship field, excluding all Toilet Bowl games.
 */
export function buildHistoricalMatchupRecords(standingsResults = []) {
  const matchups = [];
  const playerScores = [];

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

      const phase = isPlayoffWeek ? 'Playoffs' : 'Regular Season';

      for (const entry of entries) {
        const rosterId = String(entry.roster_id ?? entry.rosterId ?? '');
        const meta = rosterMap[rosterId] || {};
        const playerMap = starterPointsByPid(entry);
        if (!playerMap) continue;

        for (const [playerId, rawPoints] of Object.entries(playerMap)) {
          const points = Number(rawPoints);
          if (!playerId || !Number.isFinite(points) || points <= 0) continue;
          playerScores.push({
            playerId,
            points: Math.round(points * 100) / 100,
            rosterId,
            teamName: meta.team_name || entry.__team_name || 'Unknown team',
            ownerName: meta.owner_name || entry.__owner_name || '',
            avatar: meta.team_avatar || meta.owner_avatar || null,
            season: result.season,
            week,
            phase
          });
        }
      }

      const byMatchup = new Map();
      for (const entry of entries) {
        const matchupId = entry.matchup_id ?? entry.matchupId;
        if (matchupId == null) continue;
        const key = String(matchupId);
        if (!byMatchup.has(key)) byMatchup.set(key, []);
        byMatchup.get(key).push(entry);
      }

      for (const [matchupId, participants] of byMatchup) {
        if (
          participants.length !== 2 ||
          participants.some((entry) => !hasAuthoritativeTeamScore(entry))
        ) continue;

        const toTeam = (entry) => {
          const rosterId = String(entry.roster_id ?? entry.rosterId ?? '');
          const meta = rosterMap[rosterId] || {};
          return {
            rosterId,
            name: meta.team_name || entry.__team_name || 'Unknown team',
            ownerName: meta.owner_name || entry.__owner_name || '',
            avatar: meta.team_avatar || meta.owner_avatar || null,
            points: computeParticipantPoints(entry)
          };
        };
        const [teamA, teamB] = participants.map(toTeam);
        const margin = Math.round(Math.abs(teamA.points - teamB.points) * 100) / 100;
        const winner = teamA.points >= teamB.points ? teamA : teamB;
        const loser = winner === teamA ? teamB : teamA;

        matchups.push({
          key: String(result.season) + '-' + week + '-' + matchupId,
          season: result.season,
          week,
          phase,
          teamA,
          teamB,
          winner,
          loser,
          margin,
          totalPoints: Math.round((teamA.points + teamB.points) * 100) / 100
        });
      }
    }
  }

  matchups.sort((a, b) =>
    b.totalPoints - a.totalPoints ||
    Number(b.season) - Number(a.season) ||
    b.week - a.week
  );
  playerScores.sort((a, b) =>
    b.points - a.points ||
    Number(b.season) - Number(a.season) ||
    b.week - a.week
  );

  return {
    matchups,
    highestPlayerScore: playerScores[0] || null
  };
}

/** Compare the active season's team score with several all-time BFA records. */

/**
 * Rank the current season's Regular Season MVP contenders using the same
 * selected-starter scoring source as the Player Records page. Only completed
 * regular-season weeks are included; playoff weeks and future weeks are not.
 */
export function buildCurrentSeasonMvpRace(standings, limit = 5) {
  const empty = {
    players: [],
    throughWeek: 0,
    regularSeasonWeeks: 0,
    regularSeasonComplete: false
  };
  if (!standings) return empty;

  const completedThroughWeek = Number(standings.completedThroughWeek) || 0;
  const regularSeasonWeeks = Number(standings.regularSeasonWeeks) || 0;
  const playoffStart = Number(standings.playoffStart) || regularSeasonWeeks + 1;
  const rosterMap = standings.rosterMap || {};
  const regularEntries = [];
  let throughWeek = 0;

  for (const [weekText, entries] of Object.entries(standings.collectedMatchups || {})) {
    const week = Number(weekText);
    if (
      !Number.isInteger(week) ||
      week < 1 ||
      week > completedThroughWeek ||
      week >= playoffStart ||
      (regularSeasonWeeks > 0 && week > regularSeasonWeeks) ||
      !Array.isArray(entries) ||
      entries.length === 0
    ) continue;

    regularEntries.push(...entries);
    throughWeek = Math.max(throughWeek, week);
  }

  const playerTotals = Object.values(aggregatePlayerPoints(regularEntries));
  const safeLimit = Number.isInteger(Number(limit)) && Number(limit) > 0
    ? Math.min(20, Number(limit))
    : 5;
  const players = playerTotals
    .filter((player) => player.playerId && Number.isFinite(Number(player.points)) && player.points > 0)
    .sort((a, b) =>
      b.points - a.points ||
      String(a.playerId).localeCompare(String(b.playerId))
    )
    .slice(0, safeLimit)
    .map((player, index) => {
      const rosterId = String(player.rosterId ?? '');
      const meta = rosterMap[rosterId] || {};
      return {
        rank: index + 1,
        playerId: String(player.playerId),
        points: Math.round(Number(player.points) * 100) / 100,
        rosterId,
        teamName: meta.team_name || meta.teamName || 'Unknown team',
        ownerName: meta.owner_name || meta.ownerName || '',
        avatar: meta.team_avatar || meta.owner_avatar || null
      };
    });

  return {
    players,
    throughWeek,
    regularSeasonWeeks,
    regularSeasonComplete: regularSeasonWeeks > 0 &&
      completedThroughWeek >= regularSeasonWeeks &&
      throughWeek >= regularSeasonWeeks
  };
}

export function buildRecordWatch(teamWeekScores = [], currentSeason = null, historicalRecords = {}) {
  const sorted = (Array.isArray(teamWeekScores) ? teamWeekScores : [])
    .filter((row) => Number.isFinite(Number(row.points)))
    .slice()
    .sort((a, b) => b.points - a.points);

  const allTimeBest = sorted[0] || null;
  const currentSeasonBest = sorted.find(
    (row) => String(row.season) === String(currentSeason)
  ) || null;
  const matchups = Array.isArray(historicalRecords.matchups)
    ? historicalRecords.matchups
    : [];

  const biggestWin = matchups.reduce(
    (best, row) => (!best || row.margin > best.margin ? row : best),
    null
  );
  const closestMatchup = matchups.reduce(
    (best, row) => (!best || row.margin < best.margin ? row : best),
    null
  );
  const highestScoringMatchup = matchups[0] || null;

  return {
    allTimeBest,
    currentSeasonBest,
    biggestWin,
    closestMatchup,
    highestScoringMatchup,
    highestPlayerScore: historicalRecords.highestPlayerScore || null,
    pointsToRecord: allTimeBest && currentSeasonBest
      ? Math.max(0, Math.round((allTimeBest.points - currentSeasonBest.points) * 100) / 100)
      : null
  };
}

/**
 * Return two useful history notes for the selected fantasy week in every
 * prior season: the highest combined score and the closest finish.
 */
export function buildSameWeekHistory(teamWeekScores = [], week = null, currentSeason = null, historicalMatchups = []) {
  const targetWeek = Number(week);
  if (!Number.isInteger(targetWeek) || targetWeek < 1) return [];

  const matchupsBySeason = new Map();
  for (const row of Array.isArray(historicalMatchups) ? historicalMatchups : []) {
    if (
      Number(row.week) !== targetWeek ||
      String(row.season) === String(currentSeason)
    ) continue;
    const key = String(row.season);
    if (!matchupsBySeason.has(key)) matchupsBySeason.set(key, []);
    matchupsBySeason.get(key).push(row);
  }

  if (matchupsBySeason.size) {
    return [...matchupsBySeason.entries()]
      .map(([season, matchups]) => ({
        key: season + '-' + targetWeek,
        season,
        highestScoring: matchups.slice().sort(
          (a, b) => b.totalPoints - a.totalPoints || b.margin - a.margin
        )[0] || null,
        closestGame: matchups.slice().sort(
          (a, b) => a.margin - b.margin || b.totalPoints - a.totalPoints
        )[0] || null
      }))
      .sort((a, b) => Number(b.season) - Number(a.season));
  }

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

  return [...olderSeasons.values()]
    .sort((a, b) => Number(b.season) - Number(a.season))
    .map((row) => ({
      key: String(row.season) + '-' + targetWeek,
      season: row.season,
      fallback: row,
      highestScoring: null,
      closestGame: null
    }));
}
