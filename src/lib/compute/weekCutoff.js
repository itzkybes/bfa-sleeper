// Shared cutoff for completed fantasy weeks across every BFA stat page.
// During an active season, Sleeper's settings.last_scored_leg is the
// authoritative marker for the latest week with finalized scores. Do not
// infer completion from settings.leg, which can advance before scores settle.
// A finished season exposes only its configured season weeks; pre-draft,
// drafting, and unknown seasons expose no stats.
export function getCompletedWeekForLeague(leagueMeta, seasonEndWeek = 25) {
  const endWeek = Number(seasonEndWeek);
  const maxWeek = Number.isInteger(endWeek) && endWeek > 0 ? endWeek : 25;

  if (!leagueMeta) return 0;
  if (leagueMeta.status === 'complete') return maxWeek;
  if (leagueMeta.status !== 'in_season') return 0;

  const lastScoredWeek = Number(leagueMeta?.settings?.last_scored_leg);
  if (!Number.isInteger(lastScoredWeek) || lastScoredWeek < 1) return 0;

  return Math.min(lastScoredWeek, maxWeek);
}
