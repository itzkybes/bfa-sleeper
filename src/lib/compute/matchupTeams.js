// Pure matchup adapters. Saved year JSON supplies all scores and
// per-player starter data; live Sleeper fallback is display context only.

export function buildTeamFromLive(rid, rosterMap = {}, _entry = null) {
  const meta = rosterMap[String(rid)] || {};
  return {
    rosterId: String(rid),
    name: meta.team_name || meta.owner_name || 'Roster ' + rid,
    ownerName: meta.owner_name || null,
    avatar: meta.team_avatar || meta.owner_avatar || null,
    points: null,
    starters: null,
    starters_points: null,
  };
}

export function buildTeamFromStatic(team, score, rosterMap = {}) {
  const rid = String(team.rosterId ?? team.roster_id ?? '');
  const meta = rid && rosterMap[rid] ? rosterMap[rid] : {};
  // A top-level matchup score is the saved BFA override. Otherwise prefer
  // Sleeper's commissioner total, then its league-calculated team total.
  // Player starter scores are never added to reconstruct a team total.
  const explicitScore = [score, team.custom_points, team.points, team.score]
    .find((candidate) => candidate != null && candidate !== '' && Number.isFinite(Number(candidate)));
  const value = explicitScore != null ? Number(explicitScore) : null;
  return {
    rosterId: rid,
    name: team.name ?? meta.team_name ?? null,
    ownerName: team.ownerName ?? meta.owner_name ?? null,
    avatar: team.avatar ?? meta.team_avatar ?? meta.owner_avatar ?? null,
    points: Number.isFinite(value) ? Math.round(value * 100) / 100 : null,
    starters: team.starters ?? null,
    starters_points: team.starters_points ?? null,
  };
}
