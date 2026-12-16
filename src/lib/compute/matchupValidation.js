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
