// src/lib/compute/brackets.js
//
// Resolve final BFA standings from the completed placement games in Sleeper's
// championship and Toilet Bowl brackets. Earlier rounds determine who reaches
// each placement game, but they never determine a team's final league rank.

export const HARDCODED_CHAMPIONS = {
  2022: 'riguy506',
  2023: 'armyjunior',
  2024: 'riguy506',
};

const DEFAULT_PLAYOFF_ROUNDS = 3;

function asRosterId(value) {
  return value == null ? null : String(value);
}

function validCompletedMatch(match) {
  if (!match || match.w == null || match.l == null) return false;
  const winner = asRosterId(match.w);
  const loser = asRosterId(match.l);
  if (!winner || !loser || winner === loser) return false;

  const participants = [asRosterId(match.t1), asRosterId(match.t2)].filter(Boolean);
  return participants.length === 2 && participants.includes(winner) && participants.includes(loser);
}

function getFinalRound(matches) {
  const rounds = (Array.isArray(matches) ? matches : [])
    .map((match) => Number(match?.r))
    .filter((round) => Number.isInteger(round) && round > 0);
  return rounds.length ? Math.max(...rounds) : 0;
}

function getChampionshipMatch(winnersBracket, expectedFinalRound = DEFAULT_PLAYOFF_ROUNDS) {
  const matches = Array.isArray(winnersBracket) ? winnersBracket : [];
  const finalRound = getFinalRound(matches);

  // BFA playoffs always run three rounds. A p=1 game in round one or two is
  // a quarterfinal or semifinal, not the championship.
  if (finalRound !== Number(expectedFinalRound)) return null;

  return matches.find((match) =>
    Number(match?.r) === finalRound &&
    Number(match?.p) === 1 &&
    validCompletedMatch(match)
  ) ?? null;
}

/**
 * Sleeper normally labels placement games with their first finishing place
 * (1, 3, 5, 7). Some historical payloads use ordinal game labels (1, 2, 3, 4).
 * An even p value in the final round identifies the ordinal format.
 */
function getWinnersPlacementStart(match, finalRoundMatches) {
  const place = Number(match?.p);
  if (!Number.isInteger(place) || place < 1) return null;
  const usesOrdinalLabels = finalRoundMatches.some((item) => {
    const value = Number(item?.p);
    return Number.isInteger(value) && value > 0 && value % 2 === 0;
  });
  return usesOrdinalLabels ? (place * 2) - 1 : place;
}

function assignPlacementPair(assignments, usedRanks, usedRosters, match, winnerRank, totalRosters, knownRosters) {
  if (!validCompletedMatch(match)) return false;
  const winner = asRosterId(match.w);
  const loser = asRosterId(match.l);
  const loserRank = winnerRank + 1;

  if (
    !Number.isInteger(winnerRank) ||
    winnerRank < 1 ||
    loserRank > totalRosters ||
    !knownRosters.has(winner) ||
    !knownRosters.has(loser) ||
    usedRanks.has(winnerRank) ||
    usedRanks.has(loserRank) ||
    usedRosters.has(winner) ||
    usedRosters.has(loser)
  ) {
    return false;
  }

  // Keep a game atomic. If either position or team is already assigned, leave
  // both slots to the regular-season fallback instead of creating duplicates.
  assignments.set(winner, winnerRank);
  assignments.set(loser, loserRank);
  usedRanks.add(winnerRank);
  usedRanks.add(loserRank);
  usedRosters.add(winner);
  usedRosters.add(loser);
  return true;
}

function assignWinnersBracketPlacements(winnersBracket, context) {
  const matches = Array.isArray(winnersBracket) ? winnersBracket : [];
  const finalRound = getFinalRound(matches);
  if (finalRound !== context.playoffRounds) return;

  // In the six-team championship format, the 5th/6th game is played in
  // the semifinal round. For the eight-team format, those positions are
  // decided by the final-round p=5 and p=7 games.
  if (context.playoffTeamCount === 6) {
    const priorRoundPlacement = matches.filter((match) =>
      Number(match?.r) === finalRound - 1 && Number(match?.p) > 1
    );
    for (const match of priorRoundPlacement) {
      assignPlacementPair(
        context.assignments, context.usedRanks, context.usedRosters,
        match, 5, context.totalRosters, context.knownRosters
      );
    }
  }

  const finalMatches = matches.filter((match) => Number(match?.r) === finalRound);
  for (const match of finalMatches) {
    const winnerRank = getWinnersPlacementStart(match, finalMatches);
    if (winnerRank == null || winnerRank > context.playoffTeamCount) continue;
    assignPlacementPair(
      context.assignments,
      context.usedRanks,
      context.usedRosters,
      match,
      winnerRank,
      context.totalRosters,
      context.knownRosters
    );
  }
}

function assignSixTeamToiletBowlPlacements(losersBracket, context) {
  const matches = Array.isArray(losersBracket) ? losersBracket : [];
  const finalRound = getFinalRound(matches);
  if (finalRound !== context.playoffRounds) return;
  const finalRoundMatches = matches.filter((match) => Number(match?.r) === finalRound);
  const usesOrdinalFinalLabels = finalRoundMatches.some((match) => {
    const value = Number(match?.p);
    return Number.isInteger(value) && value > 0 && value % 2 === 0;
  });

  for (const match of matches) {
    const round = Number(match?.r);
    const place = Number(match?.p);
    let winnerRank = null;

    // Round two's p>1 game is the 9th/10th placement game. The p=1 games
    // in that round are the Toilet Bowl semifinals.
    if (round === finalRound - 1 && place > 1) {
      winnerRank = context.playoffTeamCount + 1;
    } else if (round === finalRound && (place === 3 || (usesOrdinalFinalLabels && place === 2))) {
      // The semifinal winners play for 11th/12th.
      winnerRank = context.playoffTeamCount + 3;
    } else if (round === finalRound && place === 1) {
      // The Toilet Bowl championship loser finishes last. Its winner is 13th.
      winnerRank = context.playoffTeamCount + 5;
    }

    if (winnerRank != null) {
      assignPlacementPair(
        context.assignments,
        context.usedRanks,
        context.usedRosters,
        match,
        winnerRank,
        context.totalRosters,
        context.knownRosters
      );
    }
  }
}

function assignEightTeamToiletBowlPlacements(losersBracket, context) {
  const matches = Array.isArray(losersBracket) ? losersBracket : [];
  const finalRound = getFinalRound(matches);
  if (finalRound !== context.playoffRounds) return;

  const finalMatches = matches.filter((match) => Number(match?.r) === finalRound);
  const usesOrdinalLabels = finalMatches.some((match) => {
    const value = Number(match?.p);
    return Number.isInteger(value) && value > 0 && value % 2 === 0;
  });

  for (const match of finalMatches) {
    const place = Number(match?.p);
    if (!Number.isInteger(place) || place < 1) continue;
    const relativePlacement = usesOrdinalLabels ? (place * 2) - 1 : place;
    const winnerRank = context.totalRosters - relativePlacement;
    assignPlacementPair(
      context.assignments,
      context.usedRanks,
      context.usedRosters,
      match,
      winnerRank,
      context.totalRosters,
      context.knownRosters
    );
  }
}

/**
 * Resolve every roster to one unique final position.
 *
 * Final championship placements come from the configured final round.
 * The supported BFA formats have either six or eight playoff teams and six
 * or eight Toilet Bowl teams. Their placement rules are selected from those
 * configured field sizes, not inferred from one another.
 *
 * Any uncompleted or unavailable placement falls back to regular-season
 * order, while preserving completed placements and guaranteeing unique ranks.
 */
export function resolveFinalStandingsFromBrackets(
  winnersBracket,
  losersBracket,
  regularStandings,
  playoffTeamCount,
  bracketFormat = {}
) {
  const regularRows = Array.isArray(regularStandings) ? regularStandings : [];
  const uniqueRows = [];
  const knownRosters = new Set();
  for (const row of regularRows) {
    const rosterId = asRosterId(row?.rosterId ?? row?.roster_id);
    if (rosterId == null || knownRosters.has(rosterId)) continue;
    knownRosters.add(rosterId);
    uniqueRows.push({ ...row, rosterId });
  }

  const totalRosters = uniqueRows.length;
  const assignments = new Map();
  const usedRanks = new Set();
  const usedRosters = new Set();
  const playoffCount = playoffTeamCount != null &&
    Number.isInteger(Number(playoffTeamCount)) && Number(playoffTeamCount) > 0
    ? Number(playoffTeamCount)
    : 8;
  const playoffRounds = Number.isInteger(Number(bracketFormat.playoffWeeks)) && Number(bracketFormat.playoffWeeks) > 0
    ? Number(bracketFormat.playoffWeeks)
    : DEFAULT_PLAYOFF_ROUNDS;
  const inferredToiletBowlCount = Math.max(0, totalRosters - playoffCount);
  const toiletBowlCount = bracketFormat.toiletBowlTeams != null &&
    Number.isInteger(Number(bracketFormat.toiletBowlTeams)) && Number(bracketFormat.toiletBowlTeams) >= 0
    ? Number(bracketFormat.toiletBowlTeams)
    : inferredToiletBowlCount;
  const context = {
    assignments,
    usedRanks,
    usedRosters,
    knownRosters,
    totalRosters,
    playoffTeamCount: playoffCount,
    toiletBowlTeamCount: toiletBowlCount,
    playoffRounds,
  };

  const supportedShape = (playoffCount === 6 && toiletBowlCount === 8) ||
    (playoffCount === 8 && toiletBowlCount === 6);
  const bracketSupported = bracketFormat.isSupported !== false && supportedShape && playoffRounds === 3;
  if (bracketSupported) {
    assignWinnersBracketPlacements(winnersBracket, context);
    if (toiletBowlCount === 8) {
      assignEightTeamToiletBowlPlacements(losersBracket, context);
    } else {
      assignSixTeamToiletBowlPlacements(losersBracket, context);
    }
  }

  // Keep partial results useful for display, but do not mark them final.
  // Completed bracket placements take precedence over regular-season fallback.
  const remainingRanks = [];
  for (let rank = 1; rank <= totalRosters; rank += 1) {
    if (!usedRanks.has(rank)) remainingRanks.push(rank);
  }
  const remainingRows = uniqueRows.filter((row) => !usedRosters.has(row.rosterId));
  for (let index = 0; index < remainingRows.length; index += 1) {
    const row = remainingRows[index];
    const rank = remainingRanks[index];
    if (rank == null) break;
    assignments.set(row.rosterId, rank);
    usedRosters.add(row.rosterId);
    usedRanks.add(rank);
  }

  const finalRanking = [...assignments.entries()]
    .map(([rosterId, rank]) => ({ rosterId, rank }))
    .sort((a, b) => a.rank - b.rank);

  const championshipMatch = bracketSupported
    ? getChampionshipMatch(winnersBracket, playoffRounds)
    : null;
  const championDecided = championshipMatch != null;
  const champion = championDecided ? asRosterId(championshipMatch.w) : null;

  const winners = Array.isArray(winnersBracket) ? winnersBracket : [];
  const losers = Array.isArray(losersBracket) ? losersBracket : [];
  const countRound = (matches, round) =>
    matches.filter((match) => Number(match?.r) === round);
  const allComplete = (matches) => matches.length > 0 && matches.every(validCompletedMatch);
  const finalWinnersGames = countRound(winners, playoffRounds);
  const priorWinnersGames = countRound(winners, playoffRounds - 1);
  const winnersExpectedFinal = playoffCount === 8 ? 4 : playoffCount === 6 ? 2 : 0;
  const winnersExpectedPrior = playoffCount === 8 ? 4 : playoffCount === 6 ? 3 : 0;
  const winnersPlacementsComplete =
    winnersExpectedFinal > 0 &&
    finalWinnersGames.length === winnersExpectedFinal &&
    allComplete(finalWinnersGames) &&
    priorWinnersGames.length === winnersExpectedPrior &&
    allComplete(priorWinnersGames);

  let toiletBowlPlacementsComplete = toiletBowlCount === 0;
  if (toiletBowlCount === 6) {
    const priorGames = countRound(losers, playoffRounds - 1);
    const finalGames = countRound(losers, playoffRounds);
    toiletBowlPlacementsComplete =
      priorGames.length === 3 && allComplete(priorGames) &&
      finalGames.length === 2 && allComplete(finalGames);
  } else if (toiletBowlCount === 8) {
    const openingGames = countRound(losers, 1);
    const finalGames = countRound(losers, playoffRounds);
    toiletBowlPlacementsComplete =
      openingGames.length === 4 && allComplete(openingGames) &&
      finalGames.length === 4 && allComplete(finalGames);
  }

  const placementsComplete = bracketSupported && winnersPlacementsComplete && toiletBowlPlacementsComplete;
  const bracketComplete = championDecided && placementsComplete;
  return {
    finalRanking,
    champion,
    championDecided,
    placementsComplete,
    bracketComplete,
    championshipMatch,
  };
}

/**
 * Return the actual configured final-round championship matchup for Finals MVP.
 * A completed semifinal is never treated as the championship game.
 */
export function getChampionshipGame(winnersBracket, playoffStart, playoffWeeks = DEFAULT_PLAYOFF_ROUNDS) {
  const champMatch = getChampionshipMatch(winnersBracket, playoffWeeks);
  if (!champMatch) return null;

  const round = Number(champMatch.r);
  const week = Number.isInteger(round) ? Number(playoffStart) + (round - 1) : null;
  const winner = asRosterId(champMatch.w);
  const loser = asRosterId(champMatch.l);
  const t1 = asRosterId(champMatch.t1) ?? winner;
  const t2 = asRosterId(champMatch.t2) ?? loser;

  return {
    week,
    rosterIds: [t1, t2].filter(Boolean),
    winnerRosterId: winner,
    loserRosterId: loser,
    match: champMatch,
  };
}
