<!-- src/routes/+page.svelte - Home: weekly recap, playoff picture, league activity, and BFA history -->
<script>
  import { onMount } from 'svelte';
  import {
    fetchWithCache,
    getSeasonsChain, BASE_LEAGUE_ID,
    pickActiveLeague, getRecentTransactions,
    getPlayersNba, getRosterMapWithOwners, playerHeadshot
  } from '$lib/api';
  import { computeStandingsForLeague, computeMatchupsForLeagueWeek } from '$lib/compute';
  import {
    getLatestFullyScoredWeek,
    buildWeeklySpotlight,
    buildTeamWeekScores,
    buildHistoricalMatchupRecords,
    buildRecordWatch,
    buildSameWeekHistory
  } from '$lib/compute/homepageInsights';
  import SkeletonLoader from '$lib/components/SkeletonLoader.svelte';
  import SectionHeader from '$lib/components/SectionHeader.svelte';
  import ErrorBoundary from '$lib/components/ErrorBoundary.svelte';

  const urlParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  // URL override > env override > resolved-at-runtime "live" league
  // (resolved inside loadData via pickActiveLeague). Falls back to BASE_LEAGUE_ID.
  const leagueOverride = (urlParams && urlParams.get('league')) || import.meta.env.VITE_LEAGUE_ID || null;
  let leagueId = leagueOverride || BASE_LEAGUE_ID;
  let seasonLabel = '';
  let recentTransactions = [];
  let transactionsLoading = true;
  let activityFilter = 'all';
  const ALL_ACTIVITY_LIMIT = 18;
  let playersMap = {};
  let rosterMap = {};
  let rawRecentTransactions = [];
  let seasonChain = [];
  let insightsLoading = true;
  let insightsError = null;
  let previousWeek = null;
  let previousMatchups = [];
  let playoffPicture = null;
  let weeklySpotlight = null;
  let recordWatch = null;
  let historyRows = [];

  $: playoffField = playoffPicture
    ? playoffPicture.rows.slice(0, playoffPicture.playoffTeams)
    : [];
  $: toiletBowlField = playoffPicture
    ? playoffPicture.rows.slice(
        playoffPicture.playoffTeams,
        playoffPicture.playoffTeams + playoffPicture.toiletBowlTeams
      )
    : [];
  $: activityCounts = {
    all: Math.min(recentTransactions.length, ALL_ACTIVITY_LIMIT),
    trade: recentTransactions.filter((transaction) => transaction.type === 'trade').length,
    waiver: recentTransactions.filter((transaction) => transaction.type === 'waiver').length,
    free_agent: recentTransactions.filter((transaction) => transaction.type === 'free_agent').length
  };
  $: visibleTransactions = activityFilter === 'all'
    ? recentTransactions.slice(0, ALL_ACTIVITY_LIMIT)
    : recentTransactions.filter((transaction) => transaction.type === activityFilter);

  const CACHE_10_MIN = 10 * 60 * 1000;

  let loading = true;
  let error = null;
  let rosters = [];
  let users = [];
  let potw = null;

  function findUserByOwner(ownerId) {
    if (!users || !ownerId) return null;
    return users.find((u) => String(u.user_id) === String(ownerId)) || null;
  }

  function displayNameForRoster(roster) {
    if (!roster) return 'Roster';
    const md = roster.metadata || {};
    const settings = roster.settings || {};
    const candidates = [
      md.team_name, md.teamName, md.team, md.name,
      settings.team_name, settings.teamName, settings.team, settings.name
    ];
    for (const c of candidates) if (c && String(c).trim()) return String(c).trim();
    const u = findUserByOwner(roster.owner_id);
    if (u) {
      if (u.metadata && u.metadata.team_name) return u.metadata.team_name;
      if (u.display_name) return u.display_name;
      if (u.username) return u.username;
    }
    return 'Roster ' + roster.roster_id;
  }

  function ownerNameForRoster(roster) {
    if (!roster) return null;
    const u = findUserByOwner(roster.owner_id);
    if (!u) return null;
    return u.display_name || u.username || (u.metadata && u.metadata.team_name) || null;
  }

  // Owner's Hub routes are keyed by the Sleeper username, not roster_id.
  function ownerUsernameForRoster(roster) {
    if (!roster) return null;
    const u = findUserByOwner(roster.owner_id);
    // Keep the route segment human-readable; ownerId in the query is the
    // authoritative identifier used by the Owner's Hub lookup.
    return u?.username || u?.display_name || String(roster.owner_id || '') || null;
  }

  function getHeadshot(playerId) {
    return playerHeadshot(playerId);
  }

  function prettyNameFromId(id) {
    if (!id) return '';
    let s = String(id).replace(/[_-]+/g, ' ').replace(/\d+/g, '').trim();
    if (!s) return id;
    return s.split(/\s+/).map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  }

  function getPlayerName(info, id) {
    if (!info) return prettyNameFromId(id);
    if (info.full_name) return info.full_name;
    if (info.first_name || info.last_name) return `${info.first_name ?? ''} ${info.last_name ?? ''}`.trim();
    return prettyNameFromId(id);
  }

  function chooseRandom(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null;
    return arr[Math.floor(Math.random() * arr.length)];
  }

  async function pickRandoPlayer() {
    potw = null;
    try {
      const candidates = (rosters || []).filter((r) => Array.isArray(r.players) && r.players.length > 0);
      if (!candidates.length) return;
      const r = chooseRandom(candidates);
      const pid = chooseRandom(r.players);
      if (!pid) return;
      const playerInfo = playersMap[pid] || {
        player_id: pid,
        full_name: prettyNameFromId(pid) || ('Player ' + pid),
        team: '',
        position: ''
      };
      potw = {
        playerId: pid,
        playerInfo,
        roster: r,
        rosterName: displayNameForRoster(r),
        ownerName: ownerNameForRoster(r),
        ownerUsername: ownerUsernameForRoster(r)
      };
    } catch (e) {
      console.warn('rando player error', e);
    }
  }

  async function loadData() {
    loading = true;
    error = null;
    try {
      // Keep the full season chain for the historical sections. An explicit
      // URL or environment override still wins over automatic season selection.
      try {
        const { seasons } = await getSeasonsChain(BASE_LEAGUE_ID);
        seasonChain = Array.isArray(seasons) ? seasons : [];
        if (!leagueOverride) {
          const active = pickActiveLeague(seasonChain);
          if (active?.league_id) leagueId = String(active.league_id);
          if (active?.season) seasonLabel = String(active.season);
        } else {
          const selected = seasonChain.find(
            (season) => String(season.league_id) === String(leagueId)
          );
          if (selected?.season) seasonLabel = String(selected.season);
        }
      } catch (_) {
        // Keep the configured league ID and use whatever data it can provide.
      }

      const [_rosters, _users] = await Promise.all([
        fetchWithCache(`https://api.sleeper.app/v1/league/${encodeURIComponent(leagueId)}/rosters`, {}, CACHE_10_MIN),
        fetchWithCache(`https://api.sleeper.app/v1/league/${encodeURIComponent(leagueId)}/users`, {}, CACHE_10_MIN)
      ]);
      rosters = _rosters;
      users = _users;
      await pickRandoPlayer();

      // Defer the large NBA player directory until after the hero can render.
      // It is shared with transaction enrichment and persisted by the cache.
      loadPlayersMap().catch((e) => console.warn('[Home] player directory failed', e));
      loadRecentTransactions().catch((e) => console.warn('[Home] transactions failed', e));
      loadHomepageInsights().catch((e) => console.warn('[Home] homepage insights failed', e));
    } catch (err) {
      error = err;
      console.error('[Home] load error:', err);
    } finally {
      loading = false;
    }
  }

  async function loadPlayersMap() {
    const map = await getPlayersNba();
    playersMap = map || {};
    if (potw) {
      const playerInfo = playersMap[potw.playerId];
      if (playerInfo) potw = { ...potw, playerInfo };
    }
    if (rawRecentTransactions.length) {
      recentTransactions = rawRecentTransactions.map((transaction) =>
        enrichTransaction(transaction, rosterMap, playersMap)
      );
    }
  }

  async function loadRecentTransactions() {
    transactionsLoading = true;
    try {
      const [transactions, rmap] = await Promise.all([
        getRecentTransactions(leagueId, { limit: 18 }),
        getRosterMapWithOwners(leagueId).catch(() => ({}))
      ]);
      rawRecentTransactions = transactions;
      rosterMap = rmap;
      recentTransactions = rawRecentTransactions.map((transaction) =>
        enrichTransaction(transaction, rosterMap, playersMap)
      );
    } finally {
      transactionsLoading = false;
    }
  }

  async function loadHomepageInsights() {
    insightsLoading = true;
    insightsError = null;
    try {
      const seasonsToLoad = [...seasonChain];
      if (!seasonsToLoad.some((season) => String(season.league_id) === String(leagueId))) {
        seasonsToLoad.push({ league_id: leagueId, season: seasonLabel });
      }
      const seasonResults = await Promise.all(
        seasonsToLoad.map((season) =>
          computeStandingsForLeague(season.league_id).catch((err) => {
            console.warn('[Home] season insight unavailable:', season.season, err);
            return null;
          })
        )
      );
      const availableResults = seasonResults.filter(Boolean);
      const activeStandings = availableResults.find(
        (result) => String(result.leagueId) === String(leagueId)
      );

      if (!activeStandings) {
        throw new Error('The selected season standings are not available yet.');
      }
      if (activeStandings.season) seasonLabel = String(activeStandings.season);

      previousWeek = getLatestFullyScoredWeek(activeStandings);
      previousMatchups = [];
      weeklySpotlight = null;
      if (previousWeek != null) {
        const recap = await computeMatchupsForLeagueWeek(
          leagueId,
          previousWeek,
          activeStandings.rosterMap || {}
        );
        previousMatchups = recap.matchupsRows || [];
        weeklySpotlight = buildWeeklySpotlight(previousMatchups);
      }

      const completedThroughWeek = Number(activeStandings.completedThroughWeek) || 0;
      const regularSeasonWeeks = Number(activeStandings.regularSeasonWeeks) || 0;
      playoffPicture = {
        rows: activeStandings.regularStandings || [],
        playoffTeams: Number(activeStandings.playoffTeams) || 8,
        toiletBowlTeams: Number(activeStandings.toiletBowlTeams) || 6,
        completedThroughWeek,
        regularSeasonWeeks,
        season: activeStandings.season,
        locked: regularSeasonWeeks > 0 && completedThroughWeek >= regularSeasonWeeks
      };

      const teamWeekScores = buildTeamWeekScores(availableResults);
      const historicalRecords = buildHistoricalMatchupRecords(availableResults);
      recordWatch = buildRecordWatch(
        teamWeekScores,
        activeStandings.season,
        historicalRecords
      );
      historyRows = buildSameWeekHistory(
        teamWeekScores,
        previousWeek,
        activeStandings.season,
        historicalRecords.matchups
      );
    } catch (err) {
      insightsError = err;
      console.error('[Home] insight load error:', err);
    } finally {
      insightsLoading = false;
    }
  }

  function formatScore(value) {
    if (value == null || value === '') return '—';
    const number = Number(value);
    return Number.isFinite(number) ? number.toFixed(2) : '—';
  }

  function teamInitials(name) {
    const parts = String(name || 'BFA').trim().split(/\\s+/).filter(Boolean);
    return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase() || 'BFA';
  }

  function enrichTransaction(transaction, rmap, pmap) {
    const rosterIds = new Set((transaction.roster_ids || []).map(String));
    const addRoster = (id) => { if (id != null) rosterIds.add(String(id)); };
    for (const id of Object.values(transaction.adds || {})) addRoster(id);
    for (const id of Object.values(transaction.drops || {})) addRoster(id);
    for (const pick of transaction.draft_picks || []) {
      addRoster(pick.owner_id);
      addRoster(pick.previous_owner_id);
    }
    for (const budget of transaction.waiver_budget || []) {
      addRoster(budget.receiver);
      addRoster(budget.sender);
    }

    const sides = {};
    for (const rosterId of rosterIds) {
      sides[rosterId] = {
        rosterId,
        meta: rmap[rosterId] || { team_name: 'Roster ' + rosterId, owner_name: null, team_avatar: null },
        adds: [], drops: [], picksIn: [], picksOut: [], cashIn: 0
      };
    }

    const playerSummary = (pid) => {
      const player = pmap[pid];
      return {
        pid,
        name: player?.full_name || ((player?.first_name || '') + ' ' + (player?.last_name || '')).trim() || 'Player ' + pid,
        team: player?.team || '',
        position: (player?.fantasy_positions && player.fantasy_positions[0]) || player?.position || ''
      };
    };
    for (const [pid, rosterId] of Object.entries(transaction.adds || {})) {
      if (sides[String(rosterId)]) sides[String(rosterId)].adds.push(playerSummary(pid));
    }
    for (const [pid, rosterId] of Object.entries(transaction.drops || {})) {
      if (sides[String(rosterId)]) sides[String(rosterId)].drops.push(playerSummary(pid));
    }
    for (const pick of transaction.draft_picks || []) {
      if (sides[String(pick.owner_id)]) sides[String(pick.owner_id)].picksIn.push({ season: pick.season, round: pick.round });
      if (sides[String(pick.previous_owner_id)]) sides[String(pick.previous_owner_id)].picksOut.push({ season: pick.season, round: pick.round });
    }
    for (const budget of transaction.waiver_budget || []) {
      if (sides[String(budget.receiver)]) sides[String(budget.receiver)].cashIn += Number(budget.amount) || 0;
    }

    const typeLabels = { trade: 'Trade', waiver: 'Waiver Claim', free_agent: 'Free Agent' };
    return {
      id: String(transaction.transaction_id || transaction.created || transaction._week + '-' + [...rosterIds].join('-')),
      type: transaction.type || 'transaction',
      typeLabel: typeLabels[transaction.type] || 'Transaction',
      week: transaction._week,
      timestamp: Number(transaction.status_updated || transaction.created) || 0,
      sides: [...rosterIds].map((rosterId) => sides[rosterId])
    };
  }

  function formatTransactionDate(ms) {
    if (!ms) return 'Date unavailable';
    return new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  }

  function relativeTime(ms) {
    if (!ms) return '';
    const now = Date.now();
    const diff = Math.max(0, now - ms);
    const sec = Math.floor(diff / 1000);
    if (sec < 60) return `${sec}s ago`;
    const min = Math.floor(sec / 60);
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const days = Math.floor(hr / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
  }

  onMount(loadData);
</script>

<section class="hero" data-testid="hero-section">
  <div class="hero-bg" aria-hidden="true"></div>
  <div class="hero-grid-overlay" aria-hidden="true"></div>

  <div class="wrap hero-inner">
    <div class="hero-copy rise">
      <div class="eyebrow">{seasonLabel ? `Season ${seasonLabel} to ${String(Number(seasonLabel) + 1).slice(-2)} Live` : 'Live'}</div>
      <h1 class="hero-title">
        Welcome to the<br />
        <span class="title-accent">Badger Bowl</span>
      </h1>
      <p class="hero-sub">
        Keep up with rosters, standings, matchups, and league records. Everything comes straight from Sleeper. No fluff. Just the cold hard buckets.
      </p>
      <div class="hero-actions">
        <a class="btn primary" href="/rosters" data-testid="hero-cta-rosters">View Rosters →</a>
        <a class="btn" href="/standings" data-testid="hero-cta-standings">See Standings</a>
      </div>
    </div>

    <aside class="rando rise" aria-label="Rando Player spotlight" data-testid="rando-card">
      <div class="rando-label">
        <span class="rando-dot"></span>
        Rando Player
      </div>

      {#if potw}
        <div class="rando-body">
          {#if potw.playerInfo.player_id}
            <img
              class="rando-headshot"
              src={getHeadshot(potw.playerInfo.player_id)}
              alt={getPlayerName(potw.playerInfo, potw.playerId)}
              on:error={(e) => (e.currentTarget.style.opacity = '0')}
              loading="lazy"
              data-testid="rando-headshot"
            />
          {:else}
            <div class="rando-headshot placeholder">🏀</div>
          {/if}

          <div class="rando-info">
            <div class="rando-name" title={getPlayerName(potw.playerInfo, potw.playerId)} data-testid="rando-name">
              {getPlayerName(potw.playerInfo, potw.playerId)}
            </div>
            <div class="rando-meta">
              {#if potw.playerInfo.position}<span class="meta-tag">{potw.playerInfo.position}</span>{/if}
              {#if potw.playerInfo.team}<span class="meta-sep">·</span><span>{potw.playerInfo.team}</span>{/if}
            </div>
            <div class="rando-owner" title={potw.rosterName}>
              {potw.rosterName}
              {#if potw.ownerName}<span class="meta-sep">·</span><span>{potw.ownerName}</span>{/if}
            </div>
          </div>
        </div>

        <div class="rando-actions">
          {#if potw.ownerUsername}
            <a class="btn sm" href={`/rosters?rosterId=${encodeURIComponent(potw.roster.roster_id)}`} data-testid="rando-view-roster">Owner's Hub</a>
          {:else}
            <a class="btn sm" href="/rosters" data-testid="rando-view-roster">View Rosters</a>
          {/if}
          <button class="btn sm primary" on:click={pickRandoPlayer} data-testid="rando-shuffle" aria-label="Shuffle">
            ⟲ Shuffle
          </button>
        </div>
      {:else if loading}
        <div class="rando-body">
          <div class="shimmer rando-headshot" style="opacity:0.5"></div>
          <div style="flex:1;">
            <div class="shimmer" style="height:18px; width:60%; margin-bottom:8px;"></div>
            <div class="shimmer" style="height:12px; width:40%;"></div>
          </div>
        </div>
      {:else if error}
        <ErrorBoundary {error} onRetry={loadData} context="home" />
      {:else}
        <div class="rando-empty">No player available.</div>
      {/if}
    </aside>
  </div>
</section>

<section class="wrap home-overview-grid" aria-label="Weekly league overview" data-testid="home-weekly-overview">
  <section class="home-panel previous-matchups-panel" aria-labelledby="previous-matchups-heading" data-testid="previous-week-matchups">
    <div class="home-panel-head">
      <div>
        <span class="home-eyebrow">Previous Week</span>
        <h2 id="previous-matchups-heading">{previousWeek != null ? `Week ${previousWeek} Matchups` : 'Previous Week Matchups'}</h2>
        <p>Final scores from the most recently completed week.</p>
      </div>
      {#if previousWeek != null}
        <a class="home-panel-link" href={`/matchups?season=${encodeURIComponent(seasonLabel)}&week=${previousWeek}`}>Full recap <span aria-hidden="true">→</span></a>
      {/if}
    </div>

    {#if insightsLoading}
      <SkeletonLoader variant="row" count={4} />
    {:else if insightsError}
      <div class="home-empty">Weekly results are unavailable right now.</div>
    {:else if previousMatchups.length}
      <div class="previous-matchup-grid">
        {#each previousMatchups as matchup, index (matchup.matchup_id ?? index)}
          <article class="previous-matchup-card">
            <div class="previous-matchup-card-head">
              <span>Matchup {index + 1}</span>
              <span class="final-tag">Final</span>
            </div>
            <div class="previous-matchup-team" class:winner={Number(matchup.teamA?.points) > Number(matchup.teamB?.points)}>
              {#if matchup.teamA?.avatar}
                <img src={matchup.teamA.avatar} alt="" loading="lazy" />
              {:else}
                <span class="home-team-mark">{teamInitials(matchup.teamA?.name)}</span>
              {/if}
              <span class="previous-team-name">{matchup.teamA?.name || 'Team A'}</span>
              <strong class="previous-team-score">{formatScore(matchup.teamA?.points)}</strong>
            </div>
            {#if matchup.teamB?.name === 'BYE'}
              <div class="previous-matchup-team bye-team">
                <span class="home-team-mark">BYE</span>
                <span class="previous-team-name">Bye week</span>
                <strong class="previous-team-score">—</strong>
              </div>
            {:else}
              <div class="previous-matchup-team" class:winner={Number(matchup.teamB?.points) > Number(matchup.teamA?.points)}>
                {#if matchup.teamB?.avatar}
                  <img src={matchup.teamB.avatar} alt="" loading="lazy" />
                {:else}
                  <span class="home-team-mark">{teamInitials(matchup.teamB?.name)}</span>
                {/if}
                <span class="previous-team-name">{matchup.teamB?.name || 'Team B'}</span>
                <strong class="previous-team-score">{formatScore(matchup.teamB?.points)}</strong>
              </div>
            {/if}
          </article>
        {/each}
      </div>
    {:else}
      <div class="home-empty">The most recent completed week does not have a full set of saved scores yet.</div>
    {/if}
  </section>

  <section class="home-panel playoff-picture-panel" aria-labelledby="playoff-picture-heading" data-testid="home-playoff-picture">
    <div class="home-panel-head">
      <div>
        <span class="home-eyebrow">Season Race</span>
        <h2 id="playoff-picture-heading">Playoff Picture</h2>
        <p>
          {#if playoffPicture?.locked}
            Final regular-season seeds
          {:else if playoffPicture}
            Projected seeds · Through Week {playoffPicture.completedThroughWeek}
          {:else}
            Current playoff race
          {/if}
        </p>
      </div>
      <a class="home-panel-link" href="/standings">Standings <span aria-hidden="true">→</span></a>
    </div>

    {#if insightsLoading}
      <SkeletonLoader variant="row" count={5} />
    {:else if insightsError || !playoffPicture}
      <div class="home-empty">The playoff picture is unavailable right now.</div>
    {:else}
      <div class="picture-group">
        <div class="picture-group-head">
          <strong>Playoff Field</strong>
          <span>Top {playoffPicture.playoffTeams}</span>
        </div>
        {#each playoffField as team, index (team.rosterId)}
          <div class="seed-row">
            <span class="seed-number">{index + 1}</span>
            {#if team.avatar}
              <img src={team.avatar} alt="" loading="lazy" />
            {:else}
              <span class="home-team-mark compact">{teamInitials(team.team_name)}</span>
            {/if}
            <div class="seed-team">
              <strong>{team.team_name}</strong>
              <small>{team.wins}-{team.losses}</small>
            </div>
            <span class="seed-points">{formatScore(team.pf)} PF</span>
          </div>
        {/each}
      </div>
      <div class="picture-group toilet-group">
        <div class="picture-group-head">
          <strong>Toilet Bowl</strong>
          <span>Next {playoffPicture.toiletBowlTeams}</span>
        </div>
        {#each toiletBowlField as team, index (team.rosterId)}
          <div class="seed-row toilet-seed-row">
            <span class="seed-number">{playoffPicture.playoffTeams + index + 1}</span>
            {#if team.avatar}
              <img src={team.avatar} alt="" loading="lazy" />
            {:else}
              <span class="home-team-mark compact">{teamInitials(team.team_name)}</span>
            {/if}
            <div class="seed-team">
              <strong>{team.team_name}</strong>
              <small>{team.wins}-{team.losses}</small>
            </div>
            <span class="seed-points">{formatScore(team.pf)} PF</span>
          </div>
        {/each}
      </div>
    {/if}
  </section>
</section>

<!-- Recent completed league activity across trades, waivers, and free-agent moves. -->
<section class="wrap activity-section" aria-labelledby="activity-h" data-testid="recent-transactions">
  <SectionHeader
    eyebrow="League Activity"
    title="League Activity"
    description="Trades, waiver claims, and free-agent moves from around the league."
    titleId="activity-h"
    meta={!transactionsLoading && visibleTransactions.length ? `${visibleTransactions.length} latest moves` : ''}
  />

  <div class="activity-filters" role="group" aria-label="Filter transactions">
    <button class:active={activityFilter === 'all'} aria-pressed={activityFilter === 'all'} on:click={() => (activityFilter = 'all')}>All Activity <span class="filter-count">{activityCounts.all}</span></button>
    <button class:active={activityFilter === 'trade'} aria-pressed={activityFilter === 'trade'} on:click={() => (activityFilter = 'trade')}>Trades <span class="filter-count">{activityCounts.trade}</span></button>
    <button class:active={activityFilter === 'waiver'} aria-pressed={activityFilter === 'waiver'} on:click={() => (activityFilter = 'waiver')}>Waivers <span class="filter-count">{activityCounts.waiver}</span></button>
    <button class:active={activityFilter === 'free_agent'} aria-pressed={activityFilter === 'free_agent'} on:click={() => (activityFilter = 'free_agent')}>Free Agents <span class="filter-count">{activityCounts.free_agent}</span></button>
  </div>

  {#if transactionsLoading}
    <SkeletonLoader variant="row" count={3} />
  {:else if !recentTransactions.length}
    <div class="empty-card" data-testid="transactions-empty">No one has made a move yet.</div>
  {:else if !visibleTransactions.length}
    <div class="empty-card">Nothing to show here just yet.</div>
  {:else}
    <div class="activity-list" data-testid="transactions-list">
      {#each visibleTransactions as transaction (transaction.id)}
        <article class="activity-card rise" data-testid={'transaction-' + transaction.id}>
          <header class="activity-card-head">
            <div class="activity-tags">
              <span class="activity-type" class:trade-type={transaction.type === 'trade'}>{transaction.typeLabel}</span>
              <span class="activity-week">Week {transaction.week}</span>
            </div>
            <time class="activity-when" datetime={transaction.timestamp ? new Date(transaction.timestamp).toISOString() : undefined} title={formatTransactionDate(transaction.timestamp)}>{relativeTime(transaction.timestamp)}</time>
          </header>
          <div class="activity-sides" class:multi-side={transaction.sides.length > 1}>
            {#each transaction.sides as side, i (side.rosterId)}
              <div class="activity-side">
                <div class="activity-team">
                  <img
                    class="activity-avatar"
                    src={side.meta.team_avatar || side.meta.owner_avatar || ('https://ui-avatars.com/api/?name=' + encodeURIComponent((side.meta.team_name || 'T')[0]) + '&background=1a1a1e&color=a1a1aa&size=48&format=svg')}
                    alt={side.meta.team_name}
                    on:error={(e) => (e.currentTarget.style.visibility = 'hidden')}
                    loading="lazy"
                  />
                  <div class="activity-team-meta">
                    {#if side.meta.owner_username}
                      <a class="activity-team-name" href={'/team/' + encodeURIComponent(side.meta.owner_username)}>{side.meta.team_name}</a>
                    {:else}
                      <div class="activity-team-name">{side.meta.team_name}</div>
                    {/if}
                    {#if side.meta.owner_name}<div class="activity-owner">{side.meta.owner_name}</div>{/if}
                  </div>
                </div>
                <div class="activity-details">
                  {#if side.adds.length || side.picksIn.length || side.cashIn > 0}
                    <div class="activity-detail-group">
                      <span class="detail-label positive">Added / Received</span>
                      {#each side.adds as player (player.pid)}
                        <div class="activity-player">
                          <img src={playerHeadshot(player.pid)} alt="" on:error={(e) => (e.currentTarget.style.visibility = 'hidden')} loading="lazy" />
                          <span>{player.name}<small>{player.position}{player.team ? ' · ' + player.team : ''}</small></span>
                        </div>
                      {/each}
                      {#each side.picksIn as pick ('in-' + pick.season + '-' + pick.round)}
                        <div class="activity-asset">{pick.season} Round {pick.round} pick</div>
                      {/each}
                      {#if side.cashIn > 0}<div class="activity-asset">+{side.cashIn} FAAB</div>{/if}
                    </div>
                  {/if}
                  {#if side.drops.length || side.picksOut.length}
                    <div class="activity-detail-group">
                      <span class="detail-label negative">Dropped / Sent</span>
                      {#each side.drops as player (player.pid)}
                        <div class="activity-player">
                          <img src={playerHeadshot(player.pid)} alt="" on:error={(e) => (e.currentTarget.style.visibility = 'hidden')} loading="lazy" />
                          <span>{player.name}<small>{player.position}{player.team ? ' · ' + player.team : ''}</small></span>
                        </div>
                      {/each}
                      {#each side.picksOut as pick ('out-' + pick.season + '-' + pick.round)}
                        <div class="activity-asset">{pick.season} Round {pick.round} pick</div>
                      {/each}
                    </div>
                  {/if}
                  {#if !side.adds.length && !side.drops.length && !side.picksIn.length && !side.picksOut.length && !side.cashIn}
                    <span class="activity-no-details">Transaction details aren’t available.</span>
                  {/if}
                </div>
              </div>
              {#if i < transaction.sides.length - 1}<div class="activity-swap" aria-hidden="true">⇄</div>{/if}
            {/each}
          </div>
        </article>
      {/each}
    </div>
  {/if}
</section>

<section class="wrap home-insights-grid" aria-label="Weekly spotlight and record watch" data-testid="home-insights">
  <section class="home-panel weekly-spotlight-panel" aria-labelledby="weekly-spotlight-heading" data-testid="previous-week-spotlight">
    <div class="home-panel-head">
      <div>
        <span class="home-eyebrow">Week {previousWeek ?? '—'} Recap</span>
        <h2 id="weekly-spotlight-heading">Previous Weekly Spotlight</h2>
        <p>The standout player, team, and matchup from last week.</p>
      </div>
    </div>

    {#if insightsLoading}
      <SkeletonLoader variant="row" count={3} />
    {:else if weeklySpotlight?.topPlayer || weeklySpotlight?.topTeam}
      {#if weeklySpotlight.topPlayer}
        <div class="spotlight-player">
          <img
            src={getHeadshot(weeklySpotlight.topPlayer.playerId)}
            alt={getPlayerName(playersMap[weeklySpotlight.topPlayer.playerId], weeklySpotlight.topPlayer.playerId)}
            on:error={(e) => (e.currentTarget.style.visibility = 'hidden')}
            loading="lazy"
          />
          <div class="spotlight-player-info">
            <span class="spotlight-kicker">Player of the Week</span>
            <strong>{getPlayerName(playersMap[weeklySpotlight.topPlayer.playerId], weeklySpotlight.topPlayer.playerId)}</strong>
            <small>{weeklySpotlight.topPlayer.teamName}{weeklySpotlight.topPlayer.ownerName ? ` · ${weeklySpotlight.topPlayer.ownerName}` : ''}</small>
          </div>
          <div class="spotlight-player-points">
            <strong>{formatScore(weeklySpotlight.topPlayer.points)}</strong>
            <small>PTS</small>
          </div>
        </div>
      {:else}
        <div class="home-empty">Selected starter scores are not available for this week.</div>
      {/if}

      {#if weeklySpotlight.topTeam}
        <div class="spotlight-feature-row">
          <span class="spotlight-kicker">Top Team Score</span>
          <strong>{weeklySpotlight.topTeam.name}</strong>
          <span>{formatScore(weeklySpotlight.topTeam.points)} points</span>
        </div>
      {/if}
      <div class="spotlight-stats">
        {#if weeklySpotlight.biggestWin}
          <div class="spotlight-stat">
            <span>Biggest Win</span>
            <strong>{formatScore(weeklySpotlight.biggestWin.margin)} pts</strong>
            <small>
              {weeklySpotlight.biggestWin.winner.name}
              {formatScore(weeklySpotlight.biggestWin.winner.points)} to
              {weeklySpotlight.biggestWin.loser.name}
              {formatScore(weeklySpotlight.biggestWin.loser.points)}
            </small>
          </div>
        {/if}
        {#if weeklySpotlight.closestMatchup}
          <div class="spotlight-stat">
            <span>Closest Matchup</span>
            <strong>{formatScore(weeklySpotlight.closestMatchup.margin)} pts</strong>
            <small>
              {weeklySpotlight.closestMatchup.winner.name}
              {formatScore(weeklySpotlight.closestMatchup.winner.points)} to
              {weeklySpotlight.closestMatchup.loser.name}
              {formatScore(weeklySpotlight.closestMatchup.loser.points)}
            </small>
          </div>
        {/if}
      </div>
    {:else if insightsError}
      <div class="home-empty">The weekly spotlight is unavailable right now.</div>
    {:else}
      <div class="home-empty">No completed-week spotlight is available yet.</div>
    {/if}
  </section>

  <section class="home-panel record-watch-panel" aria-labelledby="record-watch-heading" data-testid="home-record-watch">
    <div class="home-panel-head">
      <div>
        <span class="home-eyebrow">BFA Records</span>
        <h2 id="record-watch-heading">Record Watch</h2>
        <p>How this season's best team score compares with the all-time mark.</p>
      </div>
      <a class="home-panel-link" href="/records-team">Team Records <span aria-hidden="true">→</span></a>
    </div>

    {#if insightsLoading}
      <SkeletonLoader variant="row" count={3} />
    {:else if recordWatch?.allTimeBest || recordWatch?.biggestWin || recordWatch?.closestMatchup || recordWatch?.highestScoringMatchup || recordWatch?.highestPlayerScore}
      <div class="record-watch-grid">
        {#if recordWatch.allTimeBest}
          <article class="record-watch-card">
            <span class="spotlight-kicker">Highest Team Score</span>
            <strong class="record-watch-value">{formatScore(recordWatch.allTimeBest.points)} <small>PTS</small></strong>
            <div class="record-watch-record">
              {#if recordWatch.allTimeBest.avatar}
                <img src={recordWatch.allTimeBest.avatar} alt="" loading="lazy" />
              {:else}
                <span class="home-team-mark">{teamInitials(recordWatch.allTimeBest.teamName)}</span>
              {/if}
              <div>
                <strong>{recordWatch.allTimeBest.teamName}</strong>
                <small>{recordWatch.allTimeBest.season} · Week {recordWatch.allTimeBest.week} · {recordWatch.allTimeBest.phase}</small>
              </div>
            </div>
          </article>
        {/if}

        {#if recordWatch.biggestWin}
          <article class="record-watch-card">
            <span class="spotlight-kicker">Biggest Win</span>
            <strong class="record-watch-value">{formatScore(recordWatch.biggestWin.margin)} <small>PTS</small></strong>
            <div class="record-matchup-line">
              <span>{recordWatch.biggestWin.winner.name}</span>
              <strong>{formatScore(recordWatch.biggestWin.winner.points)}</strong>
            </div>
            <div class="record-matchup-line">
              <span>{recordWatch.biggestWin.loser.name}</span>
              <strong>{formatScore(recordWatch.biggestWin.loser.points)}</strong>
            </div>
            <small class="record-watch-meta">{recordWatch.biggestWin.season} · Week {recordWatch.biggestWin.week} · {recordWatch.biggestWin.phase}</small>
          </article>
        {/if}

        {#if recordWatch.closestMatchup}
          <article class="record-watch-card">
            <span class="spotlight-kicker">Closest Matchup</span>
            <strong class="record-watch-value">{formatScore(recordWatch.closestMatchup.margin)} <small>PTS</small></strong>
            <div class="record-matchup-line">
              <span>{recordWatch.closestMatchup.teamA.name}</span>
              <strong>{formatScore(recordWatch.closestMatchup.teamA.points)}</strong>
            </div>
            <div class="record-matchup-line">
              <span>{recordWatch.closestMatchup.teamB.name}</span>
              <strong>{formatScore(recordWatch.closestMatchup.teamB.points)}</strong>
            </div>
            <small class="record-watch-meta">{recordWatch.closestMatchup.season} · Week {recordWatch.closestMatchup.week} · {recordWatch.closestMatchup.phase}</small>
          </article>
        {/if}

        {#if recordWatch.highestScoringMatchup}
          <article class="record-watch-card">
            <span class="spotlight-kicker">Highest Combined Matchup</span>
            <strong class="record-watch-value">{formatScore(recordWatch.highestScoringMatchup.totalPoints)} <small>PTS</small></strong>
            <div class="record-matchup-line">
              <span>{recordWatch.highestScoringMatchup.teamA.name}</span>
              <strong>{formatScore(recordWatch.highestScoringMatchup.teamA.points)}</strong>
            </div>
            <div class="record-matchup-line">
              <span>{recordWatch.highestScoringMatchup.teamB.name}</span>
              <strong>{formatScore(recordWatch.highestScoringMatchup.teamB.points)}</strong>
            </div>
            <small class="record-watch-meta">{recordWatch.highestScoringMatchup.season} · Week {recordWatch.highestScoringMatchup.week} · {recordWatch.highestScoringMatchup.phase}</small>
          </article>
        {/if}

        {#if recordWatch.highestPlayerScore}
          <article class="record-watch-card">
            <span class="spotlight-kicker">Highest Player Week</span>
            <strong class="record-watch-value">{formatScore(recordWatch.highestPlayerScore.points)} <small>PTS</small></strong>
            <div class="record-watch-record">
              <img src={getHeadshot(recordWatch.highestPlayerScore.playerId)} alt="" loading="lazy" on:error={(e) => (e.currentTarget.style.visibility = 'hidden')} />
              <div>
                <strong>{getPlayerName(playersMap[recordWatch.highestPlayerScore.playerId], recordWatch.highestPlayerScore.playerId)}</strong>
                <small>{recordWatch.highestPlayerScore.teamName}</small>
                <small>{recordWatch.highestPlayerScore.season} · Week {recordWatch.highestPlayerScore.week} · {recordWatch.highestPlayerScore.phase}</small>
              </div>
            </div>
          </article>
        {/if}
      </div>

      {#if recordWatch.currentSeasonBest}
        <div class="record-chase">
          <div class="record-chase-heading">
            <span>{activeSeasonLabel(recordWatch.currentSeasonBest.season)} Best Team Score</span>
            <strong>{formatScore(recordWatch.currentSeasonBest.points)} pts</strong>
          </div>
          <div class="record-progress" aria-label="Current season best compared with the all-time team score record">
            <span style={`width: ${Math.min(100, (recordWatch.currentSeasonBest.points / recordWatch.allTimeBest.points) * 100)}%`}></span>
          </div>
          <small>
            {#if recordWatch.pointsToRecord === 0}
              The current season has matched the BFA team score record.
            {:else}
              {formatScore(recordWatch.pointsToRecord)} points away from the BFA team score record.
            {/if}
          </small>
        </div>
      {:else}
        <div class="home-empty compact-empty">No complete team-score week is available for this season yet.</div>
      {/if}
    {:else if insightsError}
      <div class="home-empty">BFA scoring records are unavailable right now.</div>
    {:else}
      <div class="home-empty">No completed scoring records are available yet.</div>
  </section>
</section>

<section class="wrap home-history-section" aria-labelledby="bfa-history-heading" data-testid="home-bfa-history">
  <div class="home-panel">
    <div class="home-panel-head">
      <div>
        <span class="home-eyebrow">BFA Almanac · Fantasy Week {previousWeek ?? '—'}</span>
        <h2 id="bfa-history-heading">This Week in BFA History</h2>
        <p>The highest-scoring matchup from this fantasy week in earlier BFA seasons.</p>
      </div>
    </div>

    {#if insightsLoading}
      <SkeletonLoader variant="row" count={3} />
    {:else if historyRows.length}
      <div class="history-grid">
        {#each historyRows as row (row.key)}
          <article class="history-card">
            <span class="history-season">{row.season} Season</span>
            {#if row.teamA && row.teamB}
              <div class="history-matchup">
                <div class="history-score-row">
                  {#if row.teamA.avatar}
                    <img src={row.teamA.avatar} alt="" loading="lazy" />
                  {:else}
                    <span class="home-team-mark compact">{teamInitials(row.teamA.name)}</span>
                  {/if}
                  <strong>{row.teamA.name}</strong>
                  <b>{formatScore(row.teamA.points)}</b>
                </div>
                <div class="history-score-row">
                  {#if row.teamB.avatar}
                    <img src={row.teamB.avatar} alt="" loading="lazy" />
                  {:else}
                    <span class="home-team-mark compact">{teamInitials(row.teamB.name)}</span>
                  {/if}
                  <strong>{row.teamB.name}</strong>
                  <b>{formatScore(row.teamB.points)}</b>
                </div>
              </div>
              <div class="history-total">Combined {formatScore(row.totalPoints)} PTS</div>
              <span class="history-detail">Week {row.week} · {row.phase}</span>
            {:else}
              <div class="history-team">
                {#if row.avatar}
                  <img src={row.avatar} alt="" loading="lazy" />
                {:else}
                  <span class="home-team-mark compact">{teamInitials(row.teamName)}</span>
                {/if}
                <strong>{row.teamName}</strong>
              </div>
              <div class="history-score">{formatScore(row.points)} <small>PTS</small></div>
              <span class="history-detail">Week {row.week} · {row.phase}</span>
            {/if}
          </article>
        {/each}
      </div>
    {:else if insightsError}
      <div class="home-empty">Historical results are unavailable right now.</div>
    {:else}
      <div class="home-empty">There are no saved results for this fantasy week in earlier seasons yet.</div>
    {/if}
    <p class="history-note">BFA season archives store results by fantasy week rather than calendar date, so these comparisons use the same week from previous seasons instead of assigning an unverified date to an old matchup.</p>
  </div>
</section>

<style>
  .home-overview-grid,
  .home-insights-grid {
    display: grid;
    grid-template-columns: minmax(0, 1.2fr) minmax(330px, 0.8fr);
    gap: 1.15rem;
    margin-top: 2rem;
    margin-bottom: 2rem;
    align-items: start;
  }
  .home-panel {
    min-width: 0;
    padding: 1.25rem;
    background: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--r-sm);
  }
  .home-panel-head {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    margin-bottom: 1.1rem;
  }
  .home-eyebrow {
    display: inline-block;
    color: var(--accent);
    font-size: 0.67rem;
    font-weight: 850;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    margin-bottom: 0.35rem;
  }
  .home-panel-head h2 {
    margin: 0;
    color: var(--text-primary);
    font-family: var(--font-display);
    font-size: clamp(1.45rem, 2.7vw, 2rem);
    line-height: 1;
    letter-spacing: 0.025em;
    text-transform: uppercase;
  }
  .home-panel-head p {
    margin: 0.4rem 0 0;
    color: var(--text-secondary);
    font-size: 0.82rem;
    line-height: 1.45;
  }
  .home-panel-link {
    flex: 0 0 auto;
    color: var(--accent);
    font-size: 0.76rem;
    font-weight: 800;
    text-decoration: none;
    white-space: nowrap;
    padding-top: 0.3rem;
  }
  .home-panel-link:hover { text-decoration: underline; }
  .home-empty {
    padding: 1.4rem 1rem;
    border: 1px dashed var(--border-strong);
    border-radius: var(--r-sm);
    color: var(--text-secondary);
    text-align: center;
    font-size: 0.84rem;
    line-height: 1.5;
  }
  .previous-matchup-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 0.7rem;
  }
  .previous-matchup-card {
    min-width: 0;
    padding: 0.78rem 0.85rem;
    background: var(--surface-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--r-sm);
  }
  .previous-matchup-card-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
    margin-bottom: 0.52rem;
    color: var(--text-tertiary);
    font-size: 0.63rem;
    font-weight: 800;
    letter-spacing: 0.1em;
    text-transform: uppercase;
  }
  .final-tag { color: var(--success, #22c55e); letter-spacing: 0.08em; }
  .previous-matchup-team {
    display: grid;
    grid-template-columns: 31px minmax(0, 1fr) auto;
    gap: 0.55rem;
    align-items: center;
    min-width: 0;
    padding: 0.34rem 0;
    color: var(--text-secondary);
  }
  .previous-matchup-team + .previous-matchup-team { border-top: 1px solid var(--border-subtle); }
  .previous-matchup-team img,
  .home-team-mark {
    width: 30px;
    height: 30px;
    display: grid;
    place-items: center;
    object-fit: cover;
    border-radius: 50%;
    background: var(--surface-1);
    border: 1px solid var(--border-subtle);
    color: var(--text-secondary);
    font-size: 0.62rem;
    font-weight: 850;
  }
  .previous-team-name {
    min-width: 0;
    font-size: 0.78rem;
    font-weight: 700;
    line-height: 1.2;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
  }
  .previous-team-score {
    color: var(--text-primary);
    font-size: 0.82rem;
    font-variant-numeric: tabular-nums;
  }
  .previous-matchup-team.winner .previous-team-name,
  .previous-matchup-team.winner .previous-team-score { color: var(--text-primary); }
  .previous-matchup-team.winner .previous-team-score { color: var(--accent); }
  .bye-team { opacity: 0.65; }
  .picture-group + .picture-group {
    margin-top: 0.85rem;
    padding-top: 0.8rem;
    border-top: 1px solid var(--border-subtle);
  }
  .picture-group-head {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 0.5rem;
    padding-bottom: 0.42rem;
    color: var(--text-primary);
    font-size: 0.72rem;
  }
  .picture-group-head span { color: var(--text-tertiary); font-size: 0.66rem; font-weight: 700; }
  .seed-row {
    display: grid;
    grid-template-columns: 22px 27px minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.48rem;
    padding: 0.29rem 0;
    min-width: 0;
  }
  .seed-number {
    color: var(--text-tertiary);
    font-size: 0.69rem;
    font-weight: 850;
    font-variant-numeric: tabular-nums;
    text-align: center;
  }
  .seed-row img,
  .home-team-mark.compact {
    width: 25px;
    height: 25px;
    display: grid;
    place-items: center;
    object-fit: cover;
    border-radius: 50%;
    background: var(--surface-2);
    border: 1px solid var(--border-subtle);
    color: var(--text-secondary);
    font-size: 0.52rem;
    font-weight: 850;
  }
  .seed-team { min-width: 0; display: flex; flex-direction: column; gap: 0.05rem; }
  .seed-team strong { color: var(--text-primary); font-size: 0.72rem; line-height: 1.15; overflow-wrap: anywhere; }
  .seed-team small { color: var(--text-tertiary); font-size: 0.62rem; }
  .seed-points { color: var(--text-tertiary); font-size: 0.65rem; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .home-insights-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .spotlight-player {
    display: grid;
    grid-template-columns: 70px minmax(0, 1fr) auto;
    align-items: center;
    gap: 0.85rem;
    padding: 0.9rem;
    background: var(--surface-2);
    border: 1px solid var(--border-subtle);
    border-radius: var(--r-sm);
  }
  .spotlight-player > img { width: 70px; height: 70px; border-radius: var(--r-sm); object-fit: cover; background: var(--surface-1); }
  .spotlight-player-info { min-width: 0; display: flex; flex-direction: column; gap: 0.22rem; }
  .spotlight-kicker { color: var(--accent); font-size: 0.62rem; font-weight: 850; letter-spacing: 0.12em; text-transform: uppercase; }
  .spotlight-player-info strong {
    color: var(--text-primary);
    font-family: var(--font-display);
    font-size: 1.15rem;
    line-height: 1.05;
    text-transform: uppercase;
    overflow-wrap: anywhere;
  }
  .spotlight-player-info small,
  .spotlight-player-points small { color: var(--text-tertiary); font-size: 0.68rem; }
  .spotlight-player-points { text-align: right; }
  .spotlight-player-points strong { display: block; color: var(--text-primary); font-size: 1.2rem; font-variant-numeric: tabular-nums; }
  .spotlight-feature-row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.4rem 0.65rem;
    padding: 0.85rem 0.15rem 0.65rem;
    border-bottom: 1px solid var(--border-subtle);
    color: var(--text-primary);
    font-size: 0.78rem;
  }
  .spotlight-feature-row .spotlight-kicker { flex-basis: 100%; }
  .spotlight-feature-row > span:last-child { margin-left: auto; color: var(--accent); font-weight: 800; font-variant-numeric: tabular-nums; }
  .spotlight-stats { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.65rem; margin-top: 0.7rem; }
  .spotlight-stat {
    min-width: 0;
    padding: 0.75rem;
    border: 1px solid var(--border-subtle);
    border-radius: var(--r-sm);
    background: var(--surface-2);
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }
  .spotlight-stat span { color: var(--text-tertiary); font-size: 0.62rem; font-weight: 850; letter-spacing: 0.09em; text-transform: uppercase; }
  .spotlight-stat strong { color: var(--text-primary); font-size: 1.05rem; font-variant-numeric: tabular-nums; }
  .spotlight-stat small { color: var(--text-secondary); font-size: 0.67rem; line-height: 1.35; overflow-wrap: anywhere; }
  .record-watch-highlight { padding: 0.95rem; border: 1px solid var(--border-subtle); border-radius: var(--r-sm); background: var(--surface-2); }
  .record-watch-points {
    display: block;
    margin: 0.15rem 0 0.55rem;
    color: var(--text-primary);
    font-family: var(--font-display);
    font-size: clamp(2.4rem, 5vw, 3.35rem);
    line-height: 0.95;
    font-variant-numeric: tabular-nums;
  }
  .record-watch-record { display: flex; align-items: center; gap: 0.6rem; min-width: 0; }
  .record-watch-record img { width: 38px; height: 38px; border-radius: 50%; object-fit: cover; }
  .record-watch-record > div { min-width: 0; display: flex; flex-direction: column; gap: 0.12rem; }
  .record-watch-record strong { color: var(--text-primary); font-size: 0.78rem; overflow-wrap: anywhere; }
  .record-watch-record small { color: var(--text-tertiary); font-size: 0.65rem; }
  .record-watch-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.65rem; }
  .record-watch-card { min-width: 0; padding: 0.78rem; border: 1px solid var(--border-subtle); border-radius: var(--r-sm); background: var(--surface-2); }
  .record-watch-value { display: block; margin: 0.18rem 0 0.55rem; color: var(--text-primary); font-family: var(--font-display); font-size: 1.45rem; line-height: 1; font-variant-numeric: tabular-nums; }
  .record-watch-value small { color: var(--text-tertiary); font-family: var(--font-body); font-size: 0.62rem; }
  .record-watch-meta { display: block; margin-top: 0.45rem; color: var(--text-tertiary); font-size: 0.63rem; }
  .record-matchup-line { display: flex; justify-content: space-between; gap: 0.5rem; padding: 0.22rem 0; color: var(--text-secondary); font-size: 0.68rem; }
  .record-matchup-line span { min-width: 0; overflow-wrap: anywhere; }
  .record-matchup-line strong { flex: 0 0 auto; color: var(--text-primary); font-variant-numeric: tabular-nums; }
  .record-chase { padding: 0.95rem 0.15rem 0; }
  .record-chase-heading { display: flex; justify-content: space-between; gap: 0.65rem; align-items: center; color: var(--text-secondary); font-size: 0.7rem; }
  .record-chase-heading strong { color: var(--text-primary); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .record-progress { height: 8px; margin: 0.55rem 0 0.42rem; border-radius: 999px; overflow: hidden; background: var(--surface-2); }
  .record-progress span { display: block; height: 100%; border-radius: inherit; background: var(--accent); }
  .record-chase > small { color: var(--text-tertiary); font-size: 0.67rem; }
  .compact-empty { margin-top: 0.85rem; padding: 0.8rem; }
  .home-history-section { margin: 0 auto 3.5rem; }
  .history-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
  .history-card { min-width: 0; padding: 0.85rem; border: 1px solid var(--border-subtle); background: var(--surface-2); border-radius: var(--r-sm); }
  .history-season { color: var(--accent); font-size: 0.63rem; font-weight: 850; letter-spacing: 0.1em; text-transform: uppercase; }
  .history-team { display: flex; align-items: center; gap: 0.55rem; margin: 0.65rem 0; min-width: 0; }
  .history-matchup { display: grid; gap: 0.32rem; margin-top: 0.55rem; }
  .history-score-row { display: grid; grid-template-columns: 23px minmax(0, 1fr) auto; align-items: center; gap: 0.4rem; min-width: 0; }
  .history-score-row img,
  .history-score-row .home-team-mark { width: 23px; height: 23px; }
  .history-score-row strong { min-width: 0; color: var(--text-secondary); font-size: 0.68rem; line-height: 1.15; overflow-wrap: anywhere; }
  .history-score-row b { color: var(--text-primary); font-size: 0.71rem; font-variant-numeric: tabular-nums; }
  .history-total { margin-top: 0.55rem; color: var(--accent); font-size: 0.78rem; font-weight: 850; font-variant-numeric: tabular-nums; }
  .history-team img { width: 32px; height: 32px; flex: 0 0 auto; border-radius: 50%; object-fit: cover; }
  .history-team strong { min-width: 0; color: var(--text-primary); font-size: 0.75rem; line-height: 1.2; overflow-wrap: anywhere; }
  .history-score { color: var(--text-primary); font-family: var(--font-display); font-size: 1.55rem; line-height: 1; font-variant-numeric: tabular-nums; }
  .history-score small { color: var(--text-tertiary); font-family: var(--font-body); font-size: 0.62rem; }
  .history-detail { display: block; margin-top: 0.35rem; color: var(--text-tertiary); font-size: 0.65rem; }
  .history-note { margin: 0.85rem 0 0; color: var(--text-tertiary); font-size: 0.67rem; line-height: 1.5; }

  /* ----- HERO ----- */
  .hero {
    position: relative;
    isolation: isolate;
    background:
      radial-gradient(ellipse 780px 440px at 78% 42%, rgba(21, 84, 209, .42), transparent 72%),
      linear-gradient(112deg, #101f3d 0%, #0d1931 56%, #11172a 100%);
    border-bottom: 2px solid var(--accent);
    box-shadow: inset 0 -1px 0 rgba(255,255,255,.05), 0 18px 48px rgba(0,0,0,.24);
    overflow: hidden;
    padding-top: 2.7rem;
    padding-bottom: 2.7rem;
  }

  .hero-bg {
    position: absolute;
    inset: 0;
    background:
      radial-gradient(800px 400px at 80% 30%, rgba(40, 110, 220, 0.18), transparent 70%),
      radial-gradient(600px 500px at 10% 90%, rgba(212, 122, 53, 0.12), transparent 70%);
    z-index: 0;
  }

  .hero-grid-overlay {
    position: absolute;
    inset: 0;
    background-image:
      linear-gradient(rgba(255, 255, 255, 0.025) 1px, transparent 1px),
      linear-gradient(90deg, rgba(255, 255, 255, 0.025) 1px, transparent 1px);
    background-size: 48px 48px;
    mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.5), transparent 80%);
    -webkit-mask-image: linear-gradient(180deg, rgba(0, 0, 0, 0.5), transparent 80%);
    z-index: 0;
  }

  .hero-inner {
    position: relative;
    z-index: 1;
    display: grid;
    grid-template-columns: 1.4fr 1fr;
    gap: 2rem;
    align-items: center;
  }

  .hero-copy { max-width: 640px; }

  .hero-copy > .eyebrow {
    display: inline-flex;
    align-items: center;
    margin-bottom: .9rem;
    padding: .38rem .68rem;
    color: #fff;
    background: linear-gradient(100deg, #174fae, #123875);
    border: 1px solid rgba(255,255,255,.24);
    border-left: 3px solid var(--accent);
    border-radius: 4px;
    font-size: .68rem;
    font-weight: 850;
    letter-spacing: .16em;
    text-shadow: 0 1px 2px rgba(0,0,0,.45);
    box-shadow: 0 8px 22px rgba(0,0,0,.2);
  }

  .hero-title {
    font-family: var(--font-display);
    font-size: clamp(2.45rem, 5.4vw, 4.7rem);
    line-height: 0.9;
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: #fff;
    text-shadow: 0 4px 24px rgba(0,0,0,.42);
    margin-bottom: 1rem;
  }

  .title-accent {
    color: #f0a064;
    display: inline-block;
    position: relative;
  }

  .title-accent::after {
    content: '';
    position: absolute;
    left: 0;
    right: 0;
    bottom: -5px;
    height: 4px;
    background: linear-gradient(90deg, #f0a064, #d87935);
    box-shadow: 0 2px 12px rgba(207,118,47,.38);
  }

  .hero-sub {
    font-size: .94rem;
    color: var(--text-secondary);
    margin-bottom: 1.15rem;
    max-width: 52ch;
    line-height: 1.5;
  }

  .hero-actions {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  /* ----- RANDO ----- */
  .rando {
    position: relative;
    background: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-left: 3px solid var(--accent);
    padding: 1.1rem;
    border-radius: var(--r-sm);
  }

  .rando-label {
    display: inline-flex;
    align-items: center;
    gap: 0.5rem;
    font-family: var(--font-body);
    font-weight: 800;
    text-transform: uppercase;
    font-size: 0.7rem;
    letter-spacing: 0.2em;
    color: var(--accent);
    margin-bottom: .8rem;
  }

  .rando-dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--accent);
    box-shadow: 0 0 0 4px var(--accent-soft);
    animation: pulse 2s infinite;
  }

  @keyframes pulse {
    0%, 100% { opacity: 1; }
    50% { opacity: 0.4; }
  }

  .rando-body {
    display: flex;
    gap: 1rem;
    align-items: center;
  }

  .rando-headshot {
    width: 82px;
    height: 82px;
    border-radius: var(--r-sm);
    object-fit: cover;
    background: var(--surface-2);
    flex-shrink: 0;
    border: 1px solid var(--border-subtle);
  }

  .rando-headshot.placeholder {
    display: grid;
    place-items: center;
    font-size: 2.5rem;
  }

  .rando-info { min-width: 0; flex: 1; }

  .rando-name {
    font-family: var(--font-display);
    font-size: 1.38rem;
    line-height: 1;
    letter-spacing: 0.03em;
    color: var(--text-primary);
    text-transform: uppercase;
    margin-bottom: 0.4rem;
    word-break: break-word;
  }

  .rando-meta {
    display: flex;
    gap: 0.4rem;
    align-items: center;
    font-size: 0.85rem;
    color: var(--text-secondary);
    margin-bottom: 0.4rem;
    font-weight: 500;
  }

  .meta-tag {
    display: inline-block;
    background: var(--accent);
    color: #fff;
    padding: 0.1rem 0.45rem;
    border-radius: var(--r-sm);
    font-weight: 800;
    font-size: 0.7rem;
    letter-spacing: 0.08em;
  }

  .meta-sep { opacity: 0.5; }

  .rando-owner {
    font-size: 0.85rem;
    color: var(--text-tertiary);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .rando-actions {
    margin-top: .85rem;
    display: flex;
    gap: 0.5rem;
  }

  .rando-empty {
    color: var(--text-secondary);
    padding: 2rem 0;
    text-align: center;
  }

  /* ----- SECTION HEAD + RECENT ACTIVITY ----- */
  .section-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1.25rem;
    flex-wrap: wrap;
  }
  .section-title {
    font-family: var(--font-display);
    font-size: clamp(2rem, 4vw, 3rem);
    letter-spacing: 0.02em;
    text-transform: uppercase;
    color: var(--text-primary);
    margin-top: 0.35rem;
  }
  .section-description { color: var(--text-secondary); margin-top: 0.35rem; font-size: 0.92rem; }
  .empty-card {
    padding: 2rem;
    text-align: center;
    background: var(--surface-1);
    border: 1px dashed var(--border-strong);
    border-radius: var(--r-sm);
    color: var(--text-secondary);
  }
  .activity-section { padding-top: 3rem; padding-bottom: 3.5rem; }
  .activity-count { color: var(--text-tertiary); font-size: 0.75rem; text-transform: uppercase; letter-spacing: 0.12em; font-weight: 700; }
  .activity-filters { display: flex; flex-wrap: wrap; gap: 0.5rem; margin: 0 0 1.1rem; }
  .activity-filters button {
    border: 1px solid var(--border-subtle);
    background: var(--surface-1);
    color: var(--text-secondary);
    border-radius: 999px;
    padding: 0.48rem 0.85rem;
    font: inherit;
    font-size: 0.78rem;
    font-weight: 750;
    cursor: pointer;
    transition: background var(--t-fast), border-color var(--t-fast), color var(--t-fast);
  }
  .activity-filters button:hover { border-color: var(--border-strong); color: var(--text-primary); }
  .activity-filters button.active { background: var(--accent-soft); border-color: var(--accent); color: var(--text-primary); }
  .filter-count { display: inline-flex; align-items: center; justify-content: center; min-width: 1.25rem; height: 1.25rem; margin-left: 0.2rem; padding: 0 0.25rem; border-radius: 999px; background: var(--surface-2); color: var(--text-tertiary); font-size: 0.68rem; font-variant-numeric: tabular-nums; }
  .activity-filters button.active .filter-count { background: rgba(255,255,255,0.12); color: var(--text-primary); }
  .activity-list { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.9rem; }
  .activity-card {
    min-width: 0;
    background: var(--surface-1);
    border: 1px solid var(--border-subtle);
    border-radius: var(--r-sm);
    padding: 1rem 1.1rem;
    transition: border-color var(--t-fast), transform var(--t-fast);
  }
  .activity-card:hover { border-color: var(--border-strong); transform: translateY(-1px); }
  .activity-card-head { display: flex; align-items: center; justify-content: space-between; gap: 0.7rem; margin-bottom: 0.85rem; padding-bottom: 0.7rem; border-bottom: 1px solid var(--border-subtle); }
  .activity-tags { display: flex; flex-wrap: wrap; align-items: center; gap: 0.45rem; }
  .activity-type { border-radius: 999px; background: var(--surface-2); color: var(--text-primary); padding: 0.28rem 0.58rem; font-size: 0.67rem; font-weight: 850; letter-spacing: 0.08em; text-transform: uppercase; }
  .activity-type.trade-type { background: var(--accent-soft); color: var(--accent); }
  .activity-week { color: var(--text-tertiary); font-size: 0.72rem; font-weight: 700; }
  .activity-when { color: var(--text-tertiary); font-size: 0.75rem; white-space: nowrap; }
  .activity-sides { display: grid; grid-template-columns: minmax(0, 1fr); gap: 0.75rem; }
  .activity-sides.multi-side { grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); align-items: stretch; }
  .activity-side { min-width: 0; display: flex; flex-direction: column; gap: 0.65rem; }
  .activity-team { display: flex; align-items: center; gap: 0.6rem; min-width: 0; }
  .activity-avatar { width: 38px; height: 38px; border-radius: var(--r-sm); object-fit: cover; background: var(--surface-2); border: 1px solid var(--border-subtle); flex-shrink: 0; }
  .activity-team-meta { min-width: 0; }
  .activity-team-name { display: block; font-family: var(--font-display); font-size: 0.98rem; text-transform: uppercase; letter-spacing: 0.035em; color: var(--text-primary); text-decoration: none; line-height: 1.15; overflow-wrap: anywhere; }
  a.activity-team-name:hover { color: var(--accent); }
  .activity-owner { color: var(--text-tertiary); font-size: 0.7rem; margin-top: 0.15rem; }
  .activity-details { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.6rem; }
  .activity-detail-group { min-width: 0; background: var(--surface-2); border-radius: var(--r-sm); padding: 0.58rem 0.65rem; display: flex; flex-direction: column; gap: 0.4rem; }
  .detail-label { font-size: 0.61rem; font-weight: 850; letter-spacing: 0.12em; text-transform: uppercase; }
  .detail-label.positive { color: var(--success, #22c55e); }
  .detail-label.negative { color: var(--text-tertiary); }
  .activity-player { display: flex; align-items: center; gap: 0.45rem; min-width: 0; }
  .activity-player img { width: 28px; height: 28px; border-radius: 50%; object-fit: cover; background: var(--surface-1); flex-shrink: 0; }
  .activity-player span { min-width: 0; color: var(--text-primary); font-size: 0.76rem; font-weight: 700; line-height: 1.2; overflow-wrap: anywhere; }
  .activity-player small { display: block; color: var(--text-tertiary); font-size: 0.64rem; font-weight: 500; margin-top: 0.12rem; }
  .activity-asset { color: var(--text-secondary); font-size: 0.75rem; font-weight: 700; }
  .activity-no-details { color: var(--text-tertiary); font-size: 0.75rem; }
  .activity-swap { align-self: center; color: var(--accent); font-size: 1.25rem; padding: 0 0.1rem; }

  @media (max-width: 980px) {
    .history-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .hero-inner { grid-template-columns: 1fr; gap: 2rem; }
    .rando { max-width: 100%; }
    .activity-list { grid-template-columns: 1fr; }
  }

  @media (max-width: 720px) {
    .home-overview-grid, .home-insights-grid { grid-template-columns: 1fr; gap: 0.85rem; }
    .previous-matchup-grid { grid-template-columns: 1fr; }
    .history-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .record-watch-grid { grid-template-columns: 1fr; }
    .home-panel { padding: 1rem; }
    .hero { padding: 2rem 0 2.2rem; }
    .activity-card { padding: 0.85rem; }
    .activity-sides.multi-side { grid-template-columns: 1fr; }
    .activity-swap { transform: rotate(90deg); justify-self: center; }
    .activity-details { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    /* Buttons stack full-width on phones so they never overflow the viewport */
    .hero-actions { flex-direction: column; align-items: stretch; gap: 0.6rem; }
    .hero-actions :global(.btn) { width: 100%; }
    .hero-sub { font-size: 0.95rem; }
    .section-head { flex-direction: column; align-items: flex-start; gap: 0.75rem; }
    .activity-filters { gap: 0.4rem; }
    .activity-filters button { padding: 0.42rem 0.68rem; font-size: 0.72rem; }
    .activity-details { grid-template-columns: 1fr; }
    .rando { padding: 1.1rem; }
    .rando-headshot { width: 68px; height: 68px; }
    .rando-name { font-size: 1.35rem; }
  }

  @media (max-width: 480px) {
    .spotlight-player { grid-template-columns: 56px minmax(0, 1fr) auto; gap: 0.6rem; padding: 0.7rem; }
    .spotlight-player > img { width: 56px; height: 56px; }
    .spotlight-player-info strong { font-size: 1rem; }
    .spotlight-stats { grid-template-columns: 1fr 1fr; }
    .history-grid { grid-template-columns: 1fr 1fr; gap: 0.5rem; }
    .record-watch-grid { grid-template-columns: 1fr; }
    .home-panel-head { gap: 0.6rem; }
    .home-panel-link { font-size: 0.68rem; }
    .hero-title { font-size: clamp(2.2rem, 10vw, 3rem); }
    .hero-sub { font-size: 0.9rem; }
    .activity-card-head { align-items: flex-start; flex-wrap: wrap; }
    .activity-when { margin-left: auto; }
    .activity-team-name { font-size: 0.92rem; }
    .activity-player img { width: 32px; height: 32px; }
    .activity-player span { font-size: 0.8rem; }
    .activity-filters {
      flex-wrap: nowrap;
      overflow-x: auto;
      padding: 0.15rem 0.1rem 0.55rem;
      margin-right: calc(-1 * var(--page-gutter));
      scrollbar-width: thin;
      -webkit-overflow-scrolling: touch;
    }
    .activity-filters button { flex: 0 0 auto; }
  }
</style>
