// Pure helpers for the Scoring Lab. These intentionally score only box-score
// categories available from the season-totals provider; game-level bonuses
// (double-doubles, 40-point games, etc.) are excluded and disclosed in the UI.

export const PROPOSED_CORE_SCORING = {
  pts: 0.7,
  reb: 0.84,
  ast: 1.05,
  stl: 2.1,
  blk: 2.1,
  to: -0.7,
  tpm: 0.35
};

export const SCORING_LAB_FIELDS = [
  { key: 'pts', label: 'Points scored', stat: 'points' },
  { key: 'reb', label: 'Total rebounds', stat: 'totalRb' },
  { key: 'ast', label: 'Assists', stat: 'assists' },
  { key: 'stl', label: 'Steals', stat: 'steals' },
  { key: 'blk', label: 'Blocks', stat: 'blocks' },
  { key: 'to', label: 'Turnovers', stat: 'turnovers' },
  { key: 'tpm', label: '3-pointers made', stat: 'threeFg' }
];

const ADDITIVE_FIELDS = [
  'games', 'gamesStarted', 'minutesPg', 'fieldGoals', 'fieldAttempts',
  'threeFg', 'threeAttempts', 'twoFg', 'twoAttempts', 'ft', 'ftAttempts',
  'offensiveRb', 'defensiveRb', 'totalRb', 'assists', 'steals', 'blocks',
  'turnovers', 'personalFouls', 'points'
];

function finite(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function isCombinedTeamLine(team) {
  return ['TOT', '2TM', '3TM', '4TM'].includes(String(team || '').toUpperCase());
}

/**
 * Collapse team-split rows into one player-season row. When a combined total
 * row exists, prefer it; otherwise add the player's team rows together.
 */
export function aggregateNbaPlayerTotals(records) {
  const grouped = new Map();
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || record.isPlayoff !== false) continue;
    const id = String(record.playerId || record.playerName || '').trim();
    if (!id) continue;
    const rows = grouped.get(id) || [];
    rows.push(record);
    grouped.set(id, rows);
  }

  const players = [];
  for (const [id, rows] of grouped.entries()) {
    const combined = rows.filter((row) => isCombinedTeamLine(row.team));
    if (combined.length) {
      const best = combined.sort((a, b) => finite(b.games) - finite(a.games))[0];
      players.push({ ...best, playerId: id });
      continue;
    }

    if (rows.length === 1) {
      players.push({ ...rows[0], playerId: id });
      continue;
    }

    const total = { ...rows[0], playerId: id };
    for (const key of ADDITIVE_FIELDS) {
      total[key] = rows.reduce((sum, row) => sum + finite(row[key]), 0);
    }
    total.team = 'MULTI';
    // Percentages are recomputed where possible rather than summed.
    total.fieldPercent = total.fieldAttempts ? total.fieldGoals / total.fieldAttempts : 0;
    total.threePercent = total.threeAttempts ? total.threeFg / total.threeAttempts : 0;
    total.ftPercent = total.ftAttempts ? total.ft / total.ftAttempts : 0;
    total.effectFgPercent = total.fieldAttempts
      ? (total.fieldGoals + 0.5 * total.threeFg) / total.fieldAttempts
      : 0;
    players.push(total);
  }

  return players.sort((a, b) => finite(b.points) - finite(a.points));
}

export function playerBoxScoreCategories(player) {
  const fieldGoals = finite(player?.fieldGoals);
  const fieldAttempts = finite(player?.fieldAttempts);
  const freeThrows = finite(player?.ft);
  const freeThrowAttempts = finite(player?.ftAttempts);
  const threes = finite(player?.threeFg);
  const threeAttempts = finite(player?.threeAttempts);

  return {
    pts: finite(player?.points),
    reb: finite(player?.totalRb),
    oreb: finite(player?.offensiveRb),
    dreb: finite(player?.defensiveRb),
    ast: finite(player?.assists),
    stl: finite(player?.steals),
    blk: finite(player?.blocks),
    to: finite(player?.turnovers),
    fgm: fieldGoals,
    fga: fieldAttempts,
    fgmi: Math.max(0, fieldAttempts - fieldGoals),
    ftm: freeThrows,
    fta: freeThrowAttempts,
    ftmi: Math.max(0, freeThrowAttempts - freeThrows),
    tpm: threes,
    tpa: threeAttempts,
    tpmi: Math.max(0, threeAttempts - threes),
    pf: finite(player?.personalFouls),
    gp: finite(player?.games),
    min: finite(player?.minutesPg)
  };
}

/** Score season totals using only category totals represented by the data feed. */
export function scorePlayerSeason(player, scoringSettings = {}) {
  const categories = playerBoxScoreCategories(player);
  let score = 0;
  for (const [key, rawWeight] of Object.entries(scoringSettings || {})) {
    if (!(key in categories)) continue;
    const weight = Number(rawWeight);
    if (!Number.isFinite(weight)) continue;
    score += categories[key] * weight;
  }
  return Math.round(score * 100) / 100;
}

/**
 * Return a single player list with current/proposed scores and ranks.
 * mode can be "totals" or "perGame".
 */
export function buildScoringComparison(players, currentSettings, proposedSettings, mode = 'totals') {
  const rows = (Array.isArray(players) ? players : []).map((player) => {
    const games = Math.max(1, finite(player.games));
    const currentTotal = scorePlayerSeason(player, currentSettings);
    const proposedTotal = scorePlayerSeason(player, proposedSettings);
    const divisor = mode === 'perGame' ? games : 1;
    return {
      ...player,
      currentScore: Math.round((currentTotal / divisor) * 100) / 100,
      proposedScore: Math.round((proposedTotal / divisor) * 100) / 100,
      games: finite(player.games)
    };
  });

  const currentSorted = [...rows].sort((a, b) =>
    b.currentScore - a.currentScore || String(a.playerName).localeCompare(String(b.playerName))
  );
  const proposedSorted = [...rows].sort((a, b) =>
    b.proposedScore - a.proposedScore || String(a.playerName).localeCompare(String(b.playerName))
  );

  const currentRanks = new Map(currentSorted.map((row, index) => [String(row.playerId), index + 1]));
  const proposedRanks = new Map(proposedSorted.map((row, index) => [String(row.playerId), index + 1]));

  return rows.map((row) => ({
    ...row,
    currentRank: currentRanks.get(String(row.playerId)),
    proposedRank: proposedRanks.get(String(row.playerId)),
    rankChange: currentRanks.get(String(row.playerId)) - proposedRanks.get(String(row.playerId))
  })).sort((a, b) => a.currentRank - b.currentRank);
}

export function positionGroup(position) {
  const value = String(position || '').toUpperCase();
  if (value.includes('C')) return 'Center';
  if (value.includes('F')) return 'Forward';
  if (value.includes('G')) return 'Guard';
  return 'Other';
}

export function summarizePositionScoring(comparisonRows) {
  const groups = new Map();
  for (const row of Array.isArray(comparisonRows) ? comparisonRows : []) {
    const group = positionGroup(row.position);
    const current = groups.get(group) || { position: group, players: 0, current: 0, proposed: 0 };
    current.players += 1;
    current.current += finite(row.currentScore);
    current.proposed += finite(row.proposedScore);
    groups.set(group, current);
  }
  return [...groups.values()].map((row) => ({
    ...row,
    currentAverage: row.players ? row.current / row.players : 0,
    proposedAverage: row.players ? row.proposed / row.players : 0,
    delta: row.players ? (row.proposed - row.current) / row.players : 0
  })).sort((a, b) => a.position.localeCompare(b.position));
}
