/**
 * Newly created or regenerated matchup rows always require a fresh manual
 * validation pass. Validation is never inferred from Sleeper data or copied
 * forward from a previous generation.
 */
export function withUnvalidatedMatchup(matchup) {
  if (!matchup || typeof matchup !== 'object' || Array.isArray(matchup)) {
    throw new TypeError('A matchup object is required.');
  }
  return { ...matchup, validated: false };
}

/**
 * Carry saved team totals forward by roster identity, not Sleeper's A/B order.
 * A prior score is copied only when exactly one prior side belongs to the
 * same roster. Unknown or duplicate roster identities are never guessed.
 */
export function preserveMatchupScoresByRosterId(matchup, previousMatchup) {
  if (!matchup || typeof matchup !== 'object' || Array.isArray(matchup)) {
    throw new TypeError('A matchup object is required.');
  }
  if (!previousMatchup || typeof previousMatchup !== 'object' || Array.isArray(previousMatchup)) {
    return matchup;
  }

  const rosterId = (team) => {
    const value = team?.rosterId ?? team?.roster_id;
    return value == null || value === '' ? null : String(value);
  };
  const nextRosterIds = ['A', 'B'].map((side) => rosterId(matchup[`team${side}`]));
  const output = { ...matchup };

  for (const side of ['A', 'B']) {
    const nextId = rosterId(matchup[`team${side}`]);
    if (!nextId || nextRosterIds.filter((id) => id === nextId).length !== 1) continue;

    const priorSides = ['A', 'B'].filter(
      (priorSide) => rosterId(previousMatchup[`team${priorSide}`]) === nextId
    );
    if (priorSides.length !== 1) continue;

    const priorScoreKey = `team${priorSides[0]}Score`;
    const nextScoreKey = `team${side}Score`;
    if (
      Object.prototype.hasOwnProperty.call(previousMatchup, priorScoreKey) &&
      !Object.prototype.hasOwnProperty.call(output, nextScoreKey)
    ) {
      output[nextScoreKey] = previousMatchup[priorScoreKey];
    }
  }

  return output;
}
