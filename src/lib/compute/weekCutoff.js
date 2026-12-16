// Shared cutoff for completed fantasy weeks across every BFA stat page.
// Sleeper's last_scored_leg is the authoritative live-season marker. The
// selected season's configured end week caps that marker, when available.
export function getCompletedWeekForLeague(leagueMeta, seasonEndWeek = null) {
  if (!leagueMeta) return 0;

  const configuredEnd = Number(seasonEndWeek);
  const hasConfiguredEnd =
    seasonEndWeek != null && Number.isInteger(configuredEnd) && configuredEnd > 0;
  const lastScoredWeek = Number(leagueMeta?.settings?.last_scored_leg);
  const hasLastScored =
    leagueMeta?.settings?.last_scored_leg != null &&
    Number.isInteger(lastScoredWeek) &&
    lastScoredWeek > 0;
  const maxWeek = hasConfiguredEnd ? configuredEnd : hasLastScored ? lastScoredWeek : 0;

  if (leagueMeta.status === 'complete') return maxWeek;
  if (leagueMeta.status !== 'in_season' || !hasLastScored || !maxWeek) return 0;

  return Math.min(lastScoredWeek, maxWeek);
}
