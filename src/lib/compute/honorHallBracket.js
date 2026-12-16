// Shared Honor Hall bracket classification and format-driven empty templates.
import { getSeasonFormat } from './seasonFormat.js';

function getBracketFormat(season, override = null) {
  const base = getSeasonFormat(season) || getSeasonFormat(2026);
  return { ...base, ...(override || {}) };
}

function bracketFeed(match, side) {
  const source = match?.[side === 't1' ? 't1_from' : 't2_from'];
  if (!source || typeof source !== 'object') return null;
  if (source.w != null) return { matchId: String(source.w), outcome: 'winner' };
  if (source.l != null) return { matchId: String(source.l), outcome: 'loser' };
  return null;
}

function isWinnersPlacementMatch(match, matches, format) {
  const round = Number(match.r) || 1;
  if (round === 1) return false;
  if (typeof match.__placement === 'boolean') return match.__placement;

  const finalRound = Number(format.playoffWeeks) || 3;
  const semiRound = finalRound - 1;
  const marker = Number(match.p);
  const usesCompactMarkers = format.winnersRoundTwoPlacementStyle === 'compact';
  if (round === semiRound && (
    (usesCompactMarkers && marker > 1) ||
    (!usesCompactMarkers && marker >= 5)
  )) return true;

  const roundOneLosers = new Set(
    matches
      .filter((candidate) => (Number(candidate.r) || 1) === 1)
      .map((candidate) => candidate.l)
      .filter((rosterId) => rosterId != null)
      .map(String)
  );

  const isFirstRoundLoserMatch = (candidate) => {
    if (typeof candidate.__placement === 'boolean') return candidate.__placement;
    const feeds = [bracketFeed(candidate, 't1'), bracketFeed(candidate, 't2')];
    if (feeds.every(Boolean)) return feeds.every((feed) => feed.outcome === 'loser');
    const teams = [candidate.t1, candidate.t2];
    return teams.every((rosterId) =>
      rosterId != null && roundOneLosers.has(String(rosterId))
    );
  };

  if (round === semiRound) return isFirstRoundLoserMatch(match);
  if (round >= finalRound) {
    const placementMatches = matches.filter((candidate) =>
      Number(candidate.r) === semiRound && isFirstRoundLoserMatch(candidate)
    );
    const placementTeams = new Set(
      placementMatches
        .flatMap((candidate) => [candidate.t1, candidate.t2])
        .filter((rosterId) => rosterId != null)
        .map(String)
    );
    if ([match.t1, match.t2].some((rosterId) =>
      rosterId != null && placementTeams.has(String(rosterId))
    )) return true;

    const placementMatchIds = new Set(
      placementMatches
        .map((candidate) => candidate.m)
        .filter((matchId) => matchId != null)
        .map(String)
    );
    const feeds = [bracketFeed(match, 't1'), bracketFeed(match, 't2')];
    if (feeds.some((feed) => feed && placementMatchIds.has(feed.matchId))) return true;
    return marker >= 5;
  }

  return false;
}

function isToiletBowlPlacementMatch(match, matches, format) {
  const round = Number(match.r) || 1;
  if (typeof match.__placement === 'boolean') return match.__placement;

  if (Number(format.toiletBowlTeams) === 8 && round === 2) {
    const roundOneWinners = new Set(
      matches
        .filter((candidate) => (Number(candidate.r) || 1) === 1)
        .map((candidate) => candidate.w)
        .filter((rosterId) => rosterId != null)
        .map(String)
    );
    return ![match.t1, match.t2].every(
      (rosterId) => rosterId != null && roundOneWinners.has(String(rosterId))
    );
  }
  return round > 1 && Number(match.p) > 1;
}

/**
 * Returns true when a matchup belongs in the placement/consolation area.
 */
export function isBracketPlacementMatch(
  match,
  bracketType,
  matches = [],
  season = null,
  formatOverride = null
) {
  if (!match) return false;
  const allMatches = Array.isArray(matches) ? matches : [];
  if ((Number(match.r) || 1) === 1) return false;
  const format = getBracketFormat(season, formatOverride);

  if (bracketType === 'winners') {
    return isWinnersPlacementMatch(match, allMatches, format);
  }
  return isToiletBowlPlacementMatch(match, allMatches, format);
}

function groupBracketRounds(matches) {
  const grouped = new Map();
  for (const match of matches) {
    const round = Number(match.r) || 1;
    if (!grouped.has(round)) grouped.set(round, []);
    grouped.get(round).push(match);
  }
  return [...grouped.entries()]
    .sort(([a], [b]) => a - b)
    .map(([round, roundMatches]) => ({
      round,
      matches: roundMatches.slice().sort((a, b) => (Number(a.m) || 0) - (Number(b.m) || 0)),
    }));
}

/**
 * Split every bracket into the same planned main and placement sections.
 * For 2023 onward, complete missing matchup slots with empty cards from the
 * standard template. This keeps every round and the placement section
 * visible while future games have not yet been played or published.
 */
export function getBracketDisplaySections(matches = [], bracketType = 'winners', season = null, formatOverride = null) {
  const allMatches = Array.isArray(matches) ? matches : [];
  const format = getBracketFormat(season, formatOverride);
  if (!format.isSupported) {
    return { mainMatches: allMatches, placementMatches: [], mainRounds: groupBracketRounds(allMatches), placementRounds: [] };
  }
  let mainMatches = allMatches.filter(
    (match) => !isBracketPlacementMatch(match, bracketType, allMatches, season, format)
  );
  let placementMatches = allMatches.filter(
    (match) => isBracketPlacementMatch(match, bracketType, allMatches, season, format)
  );

  if (format.fillMissingBracketSlots) {
    const template = createEmptyBracketTemplate(
      bracketType, format.playoffTeams, format.toiletBowlTeams, format.playoffWeeks
    );
    const expectedMain = template.filter(
      (match) => !isBracketPlacementMatch(match, bracketType, template, season, format)
    );
    const expectedPlacement = template.filter(
      (match) => isBracketPlacementMatch(match, bracketType, template, season, format)
    );

    const countRounds = (list) => {
      const counts = new Map();
      for (const match of list) {
        const round = Number(match.r) || 1;
        counts.set(round, (counts.get(round) || 0) + 1);
      }
      return counts;
    };
    const mainCounts = countRounds(expectedMain);
    const placementCounts = countRounds(expectedPlacement);
    const rounds = [...new Set([...mainCounts.keys(), ...placementCounts.keys()])]
      .sort((a, b) => a - b);
    const byMatchId = (a, b) => {
      const left = Number(a.m), right = Number(b.m);
      if (Number.isFinite(left) && Number.isFinite(right)) return left - right;
      return String(a.m ?? '').localeCompare(String(b.m ?? ''));
    };

    const completedMain = [];
    const completedPlacement = [];

    for (const round of rounds) {
      const mainLimit = mainCounts.get(round) || 0;
      const placementLimit = placementCounts.get(round) || 0;
      let roundMain = mainMatches
        .filter((match) => (Number(match.r) || 1) === round)
        .slice()
        .sort(byMatchId);
      let roundPlacement = placementMatches
        .filter((match) => (Number(match.r) || 1) === round)
        .slice()
        .sort(byMatchId);

      // Sleeper can publish empty round-two / round-three matchup shells
      // without p or feeder metadata. In that case the simple classifier
      // cannot distinguish them, so more than the expected number of games
      // can land in the main bracket. Cap each section to the configured
      // structure and move overflow into the corresponding placement slots.
      const overflowMain = roundMain.splice(mainLimit);
      const overflowPlacement = roundPlacement.splice(placementLimit);

      while (roundMain.length < mainLimit && overflowPlacement.length) {
        roundMain.push(overflowPlacement.shift());
      }
      while (roundPlacement.length < placementLimit && overflowMain.length) {
        roundPlacement.push(overflowMain.shift());
      }

      // Fill any remaining missing slots with blank template cards. This
      // keeps partial API responses visually identical to complete brackets.
      const mainSlots = expectedMain.filter((match) => (Number(match.r) || 1) === round);
      while (roundMain.length < mainLimit) {
        const index = roundMain.length;
        const slot = mainSlots[index];
        if (!slot) break;
        roundMain.push({
          ...slot,
          m: `empty-${bracketType}-main-r${round}-${index + 1}`,
          t1: null,
          t2: null,
          w: null,
          l: null,
        });
      }

      const placementSlots = expectedPlacement.filter((match) => (Number(match.r) || 1) === round);
      while (roundPlacement.length < placementLimit) {
        const index = roundPlacement.length;
        const slot = placementSlots[index];
        if (!slot) break;
        roundPlacement.push({
          ...slot,
          m: `empty-${bracketType}-placement-r${round}-${index + 1}`,
          t1: null,
          t2: null,
          w: null,
          l: null,
        });
      }

      completedMain.push(...roundMain.slice(0, mainLimit));
      completedPlacement.push(...roundPlacement.slice(0, placementLimit));
    }

    mainMatches = completedMain;
    placementMatches = completedPlacement;
  }

  return {
    mainMatches,
    placementMatches,
    mainRounds: groupBracketRounds(mainMatches),
    placementRounds: groupBracketRounds(placementMatches),
  };
}

function createMatch(round, matchId, placement, t1From = null, t2From = null, placementNumber = 1) {
  return {
    r: round,
    m: matchId,
    p: placementNumber,
    t1: null,
    t2: null,
    w: null,
    l: null,
    t1_from: t1From,
    t2_from: t2From,
    __placement: placement,
  };
}

/**
 * Build blank bracket games with the same 2025 structure:
 * - Championship: 4 first-round games, 2 semifinals + 2 placement games,
 *   then championship/third-place + 5th/6th and 7th/8th placement games.
 * - Six-team Toilet Bowl: 2 opening games (seeds 9-12), 2 semifinals
 *   (against seeds 13 and 14) + a 9th/10th game, then 11th/12th and
 *   Toilet Bowl championship games. The championship loser finishes last.
 *
 * Feed references preserve the bracket paths and connector lines even when
 * team IDs, winners, and scores have not been published by Sleeper yet.
 */
export function createEmptyBracketTemplate(
  bracketType,
  playoffTeams = 8,
  toiletBowlTeams = 6,
  playoffWeeks = 3
) {
  const finalRound = Number(playoffWeeks) || 3;
  const semiRound = finalRound - 1;
  if (finalRound !== 3 || !((Number(playoffTeams) === 6 && Number(toiletBowlTeams) === 8) || (Number(playoffTeams) === 8 && Number(toiletBowlTeams) === 6))) return [];

  if (bracketType === 'winners') {
    if (Number(playoffTeams) === 8) {
      const roundOne = [
        createMatch(1, 1, false),
        createMatch(1, 2, false),
        createMatch(1, 3, false),
        createMatch(1, 4, false),
      ];
      const roundTwo = [
        createMatch(semiRound, 5, false, { w: 1 }, { w: 2 }, 1),
        createMatch(semiRound, 6, false, { w: 3 }, { w: 4 }, 1),
        createMatch(semiRound, 7, true, { l: 1 }, { l: 2 }, 5),
        createMatch(semiRound, 8, true, { l: 3 }, { l: 4 }, 7),
      ];
      const finalMatches = [
        createMatch(finalRound, 9, false, { w: 5 }, { w: 6 }, 1),
        createMatch(finalRound, 10, false, { l: 5 }, { l: 6 }, 3),
        createMatch(finalRound, 11, true, { w: 7 }, { w: 8 }, 5),
        createMatch(finalRound, 12, true, { l: 7 }, { l: 8 }, 7),
      ];
      return [...roundOne, ...roundTwo, ...finalMatches];
    }

    if (Number(playoffTeams) === 6) {
      return [
        createMatch(1, 1, false),
        createMatch(1, 2, false),
        createMatch(semiRound, 3, false, null, { w: 1 }, 1),
        createMatch(semiRound, 4, false, null, { w: 2 }, 1),
        createMatch(semiRound, 5, true, { l: 1 }, { l: 2 }, 5),
        createMatch(finalRound, 6, false, { w: 3 }, { w: 4 }, 1),
        createMatch(finalRound, 7, false, { l: 3 }, { l: 4 }, 3),
      ];
    }
    return [];
  }

  if (bracketType === 'losers') {
    if (Number(toiletBowlTeams) === 6) {
      return [
        createMatch(1, 1, false),
        createMatch(1, 2, false),
        createMatch(semiRound, 3, false, null, { l: 1 }, 1),
        createMatch(semiRound, 4, false, null, { l: 2 }, 1),
        createMatch(semiRound, 5, true, { w: 1 }, { w: 2 }, 3),
        createMatch(finalRound, 6, true, { w: 3 }, { w: 4 }, 3),
        createMatch(finalRound, 7, false, { l: 3 }, { l: 4 }, 1),
      ];
    }

    if (Number(toiletBowlTeams) === 8) {
      return [
        createMatch(1, 1, false),
        createMatch(1, 2, false),
        createMatch(1, 3, false),
        createMatch(1, 4, false),
        createMatch(finalRound, 5, false, null, null, 1),
        createMatch(finalRound, 6, true, null, null, 3),
        createMatch(finalRound, 7, true, null, null, 5),
        createMatch(finalRound, 8, true, null, null, 7),
      ];
    }
  }

  return [];
}

/**
 * Return saved bracket data unchanged when teams have been assigned.
 * Empty modern brackets use the season's configured team counts and rounds.
 * Historical 2022 display continues to use the saved bracket payload.
 */
export function getBracketMatchesForDisplay(
  season,
  bracketType,
  savedMatches = [],
  playoffTeams = 8,
  toiletBowlTeams = 6,
  playoffWeeks = 3,
  formatSupported = null
) {
  const matches = Array.isArray(savedMatches) ? savedMatches : [];
  const format = {
    ...getBracketFormat(season),
    playoffTeams,
    toiletBowlTeams,
    playoffWeeks,
    ...(formatSupported == null ? {} : { isSupported: formatSupported }),
  };
  if (!format.isSupported) return matches;
  if (format.fillMissingBracketSlots) {
    const hasAssignedTeams = matches.some((match) =>
      match.t1 != null || match.t2 != null || match.w != null || match.l != null
    );
    if (!hasAssignedTeams) {
      return createEmptyBracketTemplate(
        bracketType, format.playoffTeams, format.toiletBowlTeams, format.playoffWeeks
      );
    }
  }
  return matches;
}


/**
 * Keep the bracket's displayed seed (regular-season finish) separate from
 * final playoff placement. Regular standings are already sorted by wins and
 * points for, so their array order is the official seed order for that year.
 */
export function buildBracketSeedMaps(regularStandings = [], finalStandings = []) {
  const regularRows = Array.isArray(regularStandings) ? regularStandings : [];
  const finalRows = Array.isArray(finalStandings) ? finalStandings : [];

  const regularSeasonSeeds = Object.fromEntries(
    regularRows
      .map((row, index) => {
        const rosterId = row?.rosterId ?? row?.roster_id;
        return rosterId == null ? null : [String(rosterId), index + 1];
      })
      .filter(Boolean)
  );

  const finalPlacements = Object.fromEntries(
    finalRows
      .map((row, index) => {
        const rosterId = row?.rosterId ?? row?.roster_id;
        if (rosterId == null) return null;
        return [String(rosterId), Number(row.rank) || index + 1];
      })
      .filter(Boolean)
  );

  return { regularSeasonSeeds, finalPlacements };
}
