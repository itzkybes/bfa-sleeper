// Commissioner-owned BFA rules live here. Sleeper-owned values such as
// team count, roster slots, scoring, and schedule are read from league data.
export const BFA_COMMISSIONER_RULES = Object.freeze({
  keeper: Object.freeze({
    firstYear: 2022,
    intervalYears: 3,
    keptPlayerCount: 5,
    rookieEligibility: 'qualifying rookies drafted since the previous keeper draft',
  }),
  draft: Object.freeze({
    pickTimerHours: 24,
    orderRule: 'Draft order follows reverse final standings: last place picks first and the league champion picks last.',
    draftPicksTradable: true,
  }),
  waivers: Object.freeze({
    startingFaab: 50,
    clearingDays: 2,
    dailyRunTime: '9:00 PM',
    freeAgentRule: 'Outside waivers, players are added first-come, first-served as free agents.',
    faabTradable: true,
  }),
  trades: Object.freeze({
    processingRule: 'Trades process once both sides accept in Sleeper; there is no routine commissioner review.',
    samePlayerPairTradeLimit: 1,
    limitIncludesOffseason: true,
    collusionRule: 'Collusion is grounds for league action; report concerns to the commissioner.',
  }),
  matchup: Object.freeze({
    selectedLineupRule: 'Each weekly matchup compares the points from each team’s selected starting lineup.',
    gameSelectionRule: 'Owners use Sleeper’s game-selection feature to choose which player game counts toward the weekly total.',
    taxiPolicy: 'Taxi is intended for younger players, although veterans are permitted.',
    toiletBowlLineupRule: 'Toilet Bowl matchup scores use each team’s best possible lineup.',
  }),
  playoffs: Object.freeze({
    tiebreaker: 'points for',
    weeksPerRound: 1,
  }),
  scoring: Object.freeze({
    liveSource: 'Sleeper’s scoring engine is the source of truth during the live season.',
    historicalSnapshotPath: '/static/season_matchups/{year}.json',
    overrideRule: 'The site preserves manual BFA score overrides when season matchup snapshots are regenerated.',
  }),
});

function keeperCycle(season) {
  const { firstYear, intervalYears } = BFA_COMMISSIONER_RULES.keeper;
  if (!Number.isInteger(season) || season < firstYear) return null;
  const offset = season - firstYear;
  return {
    isKeeperYear: offset % intervalYears === 0,
    nextKeeperYear: firstYear + Math.ceil(offset / intervalYears) * intervalYears,
  };
}

export function getLeagueRuleSections({ season, format, league } = {}) {
  const { keeper, draft, waivers, trades, matchup, playoffs, scoring } = BFA_COMMISSIONER_RULES;
  const seasonYear = Number(season);
  const validYear = Number.isInteger(seasonYear) ? seasonYear : null;
  const teamCount = Number(league?.settings?.num_teams);
  const regularWeeks = Number.isInteger(format?.regularSeasonWeeks) && format.regularSeasonWeeks > 0
    ? format.regularSeasonWeeks
    : null;
  const keeperInfo = keeperCycle(validYear);

  const leagueBullets = [];
  if (Number.isInteger(teamCount) && teamCount > 0) {
    leagueBullets.push(`${teamCount}-team head-to-head NBA fantasy league.`);
  } else {
    leagueBullets.push('Head-to-head NBA fantasy league. Team count is not available from Sleeper for this season.');
  }
  leagueBullets.push(matchup.selectedLineupRule, matchup.gameSelectionRule);
  if (regularWeeks != null) {
    leagueBullets.push(`The selected season has a ${regularWeeks}-week regular season.`);
  }

  const sections = [
    { title: 'League Format', bullets: leagueBullets },
    {
      title: 'Roster Policy',
      bullets: [
        'Roster slots, bench, IR, and Taxi counts above are loaded from Sleeper for the selected season.',
        matchup.taxiPolicy,
      ],
    },
    {
      title: 'Draft & Keeper Format',
      bullets: [
        `The draft is asynchronous with a ${draft.pickTimerHours}-hour pick timer.`,
        draft.orderRule,
        `The first keeper draft was in ${keeper.firstYear}; full keeper drafts recur every ${keeper.intervalYears} seasons.`,
        `At a keeper draft, each team keeps ${keeper.keptPlayerCount} players plus ${keeper.rookieEligibility}.`,
        keeperInfo
          ? keeperInfo.isKeeperYear
            ? `Season ${seasonYear} is a keeper-draft cycle year.`
            : `The next scheduled keeper-draft cycle is ${keeperInfo.nextKeeperYear}.`
          : 'Keeper cycle details are not available for this season.',
        draft.draftPicksTradable ? 'Draft picks may be traded.' : 'Draft picks may not be traded.',
      ],
    },
    {
      title: 'Waivers & Free Agency',
      bullets: [
        `Each owner starts the season with $${waivers.startingFaab} FAAB.`,
        `Waivers run daily at ${waivers.dailyRunTime} with a ${waivers.clearingDays}-day clearing period.`,
        waivers.freeAgentRule,
        waivers.faabTradable ? 'FAAB may be included in trade packages.' : 'FAAB may not be included in trade packages.',
      ],
    },
    {
      title: 'Trades',
      bullets: [
        regularWeeks != null
          ? `The trade deadline is the end of the regular season (Week ${regularWeeks} for this season format).`
          : 'The trade deadline is the end of the regular season.',
        trades.processingRule,
        `The same player cannot be traded between the same two teams more than once in a season${trades.limitIncludesOffseason ? ' or offseason' : ''}.`,
        trades.collusionRule,
      ],
    },
  ];

  const playoffBullets = [];
  if (format?.isSupported) {
    playoffBullets.push(
      `The top ${format.playoffTeams} teams qualify for the championship playoffs; ties are broken by ${playoffs.tiebreaker}.`,
      `The playoffs run for ${format.playoffWeeks} weeks, with ${playoffs.weeksPerRound === 1 ? 'one week' : `${playoffs.weeksPerRound} weeks`} per round and the championship in the final round.`,
      `The remaining ${format.toiletBowlTeams} teams compete in the Toilet Bowl for final non-playoff placement.`
    );
  } else {
    playoffBullets.push(
      'The playoff configuration for this season has not passed the site’s bracket-format checks.',
      'Confirm the playoff field sizes and number of playoff weeks before relying on final placement calculations.'
    );
  }
  playoffBullets.push(matchup.toiletBowlLineupRule);
  sections.push({ title: 'Playoffs & Toilet Bowl', bullets: playoffBullets });
  sections.push({
    title: 'Score Overrides & Historical Data',
    bullets: [
      scoring.liveSource,
      `For finalized seasons on this site, a manual correction is stored in ${scoring.historicalSnapshotPath}.`,
      scoring.overrideRule,
    ],
  });

  return sections;
}
