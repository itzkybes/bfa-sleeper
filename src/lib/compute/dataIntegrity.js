// Structural validation for the checked-in BFA season matchup snapshots.

function addIssue(issues, severity, code, message, week = null) {
  issues.push({ severity, code, message, week });
}

function teamId(team) {
  const value = team?.rosterId ?? team?.roster_id ?? null;
  return value == null || value === '' ? null : String(value);
}

function validScore(value) {
  return value !== null && value !== undefined && value !== '' && Number.isFinite(Number(value));
}

/**
 * Validate only weeks the site considers complete. The active scoring week
 * is deliberately excluded, matching the common site-wide week cutoff.
 */
export function auditSeasonSnapshot({
  season,
  snapshot,
  expectedFormat,
  leagueStatus = 'complete',
  completedThroughWeek = 0,
  teamCount = 14
} = {}) {
  const issues = [];
  const expectedTeams = Math.max(1, Number(teamCount) || 14);

  // Pre-draft / drafting / inactive future league records do not have a
  // completed schedule to validate yet. Keep them visible as pending instead
  // of reporting an expected missing-snapshot error.
  if (!['complete', 'in_season'].includes(String(leagueStatus || ''))) {
    addIssue(issues, 'info', 'season-not-active', 'Snapshot checks will begin when this season enters its active schedule.');
    return {
      season: String(season || ''),
      status: 'pending',
      checkedWeeks: 0,
      expectedWeeks: 0,
      teamCount: expectedTeams,
      issues
    };
  }
  const finalWeek = leagueStatus === 'complete'
    ? Number(expectedFormat?.playoffEnd) || Number(completedThroughWeek) || 0
    : Math.min(Number(completedThroughWeek) || 0, Number(expectedFormat?.playoffEnd) || 99);

  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    addIssue(issues, 'error', 'snapshot-missing', 'The season matchup JSON snapshot is missing or invalid.');
    return { season: String(season || ''), status: 'error', checkedWeeks: 0, teamCount: expectedTeams, issues };
  }

  if (!expectedFormat) {
    addIssue(issues, 'warning', 'format-missing', 'No canonical BFA season format is available for this season.');
  } else {
    const storedStart = Number(snapshot.playoff_week_start ?? snapshot.meta?.playoff_week_start);
    if (Number.isFinite(storedStart) && storedStart > 0 && storedStart !== Number(expectedFormat.playoffStart)) {
      addIssue(issues, 'error', 'playoff-start-mismatch', 'Snapshot playoff start does not match the configured season format.');
    }
    const storedTeams = Number(snapshot.playoff_teams ?? snapshot.meta?.playoff_teams);
    if (Number.isFinite(storedTeams) && storedTeams > 0 && storedTeams !== Number(expectedFormat.playoffTeams)) {
      addIssue(issues, 'error', 'playoff-team-mismatch', 'Snapshot playoff team count does not match the configured season format.');
    }
  }

  if (finalWeek <= 0) {
    addIssue(issues, 'info', 'no-completed-weeks', 'No completed fantasy weeks are available to audit yet.');
  }

  let checkedWeeks = 0;
  for (let week = 1; week <= finalWeek; week += 1) {
    const entries = snapshot[String(week)];
    if (!Array.isArray(entries) || entries.length === 0) {
      addIssue(issues, 'error', 'week-missing', 'Completed week ' + week + ' has no matchup rows.', week);
      continue;
    }

    checkedWeeks += 1;
    const seenTeams = new Set();
    const seenMatchups = new Set();
    const isRegularWeek = !Number.isFinite(Number(expectedFormat?.playoffStart)) ||
      week < Number(expectedFormat.playoffStart);
    const expectedMatchups = Math.ceil(expectedTeams / 2);
    // The championship playoff / Toilet Bowl can contain byes and placement
    // paths, so postseason rows are structurally checked without requiring
    // every roster to appear in a played matchup that week.
    if (isRegularWeek && entries.length !== expectedMatchups) {
      addIssue(
        issues,
        'warning',
        'matchup-count',
        'Regular-season week ' + week + ' has ' + entries.length + ' matchup rows; expected ' + expectedMatchups + '.',
        week
      );
    }

    for (const [index, row] of entries.entries()) {
      if (!row || typeof row !== 'object') {
        addIssue(issues, 'error', 'row-invalid', 'Week ' + week + ' contains a non-object matchup row.', week);
        continue;
      }
      const matchupId = row.matchup_id == null ? null : String(row.matchup_id);
      if (matchupId && seenMatchups.has(matchupId)) {
        addIssue(issues, 'error', 'duplicate-matchup', 'Week ' + week + ' repeats matchup ID ' + matchupId + '.', week);
      }
      if (matchupId) seenMatchups.add(matchupId);

      for (const side of ['A', 'B']) {
        const team = row['team' + side];
        if (!team || typeof team !== 'object') {
          addIssue(issues, 'error', 'team-missing', 'Week ' + week + ', matchup row ' + (index + 1) + ' is missing team ' + side + '.', week);
          continue;
        }

        const id = teamId(team);
        if (!id) {
          addIssue(issues, 'error', 'roster-id-missing', 'Week ' + week + ' contains a team without a roster ID.', week);
        } else if (seenTeams.has(id)) {
          addIssue(issues, 'error', 'duplicate-roster', 'Roster ' + id + ' appears more than once in week ' + week + '.', week);
        } else {
          seenTeams.add(id);
        }

        if (!validScore(row['team' + side + 'Score'])) {
          addIssue(issues, 'warning', 'score-missing', 'Week ' + week + ' is missing a numeric team ' + side + ' score.', week);
        }

        const starters = team.starters;
        const starterPoints = team.starters_points;
        if (!Array.isArray(starters) || !Array.isArray(starterPoints)) {
          addIssue(issues, 'warning', 'starter-data-missing', 'Week ' + week + ' team ' + side + ' is missing selected-starter score arrays.', week);
        } else if (starters.length !== starterPoints.length) {
          addIssue(issues, 'error', 'starter-array-mismatch', 'Week ' + week + ' team ' + side + ' starter IDs and scores are not aligned.', week);
        }
      }
    }

    if (isRegularWeek && seenTeams.size !== expectedTeams) {
      addIssue(
        issues,
        'warning',
        'team-count',
        'Regular-season week ' + week + ' includes ' + seenTeams.size + ' unique teams; expected ' + expectedTeams + '.',
        week
      );
    }
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error');
  const hasWarnings = issues.some((issue) => issue.severity === 'warning');
  return {
    season: String(season || ''),
    status: hasErrors ? 'error' : hasWarnings ? 'warning' : 'ok',
    checkedWeeks,
    expectedWeeks: finalWeek,
    teamCount: expectedTeams,
    issues
  };
}
