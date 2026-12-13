<script>
  import { onMount } from 'svelte';
  import { BASE_LEAGUE_ID, getLeague, getSeasonsChain, pickActiveLeague } from '$lib/api/sleeper';
  import { getNbaPlayerTotals } from '$lib/api/nbaStats';
  import {
    aggregateNbaPlayerTotals,
    buildScoringComparison,
    PROPOSED_CORE_SCORING,
    SCORING_LAB_FIELDS,
    summarizePositionScoring
  } from '$lib/compute/scoringLab';
  import SkeletonLoader from '$lib/components/SkeletonLoader.svelte';
  import ErrorBoundary from '$lib/components/ErrorBoundary.svelte';

  let loading = true;
  let error = null;
  let seasons = [];
  let selectedSeason = '';
  let players = [];
  let leagueName = '';
  let currentSettings = {};
  let proposedSettings = {};
  let mode = 'totals';

  $: comparison = buildScoringComparison(players, currentSettings, proposedSettings, mode);
  $: visiblePlayers = comparison.slice(0, 50);
  $: positionSummary = summarizePositionScoring(comparison);
  $: risers = [...comparison].sort((a, b) => b.rankChange - a.rankChange).slice(0, 5);
  $: fallers = [...comparison].sort((a, b) => a.rankChange - b.rankChange).slice(0, 5);
  $: currentLeader = comparison.length ? [...comparison].sort((a, b) => a.currentRank - b.currentRank)[0] : null;
  $: proposedLeader = comparison.length ? [...comparison].sort((a, b) => a.proposedRank - b.proposedRank)[0] : null;

  function makeProposal(settings) {
    return {
      ...settings,
      pts: PROPOSED_CORE_SCORING.pts,
      reb: PROPOSED_CORE_SCORING.reb,
      ast: PROPOSED_CORE_SCORING.ast,
      stl: PROPOSED_CORE_SCORING.stl,
      blk: PROPOSED_CORE_SCORING.blk,
      to: PROPOSED_CORE_SCORING.to,
      tpm: PROPOSED_CORE_SCORING.tpm,
      oreb: 0,
      dreb: 0,
      fgm: 0,
      fga: 0,
      fgmi: 0,
      ftm: 0,
      fta: 0,
      ftmi: 0,
      tpa: 0,
      tpmi: 0,
      pf: 0,
      min: 0,
      gp: 0
    };
  }

  async function loadSeason(year) {
    loading = true;
    error = null;
    players = [];
    try {
      const season = seasons.find((item) => String(item.season) === String(year));
      if (!season?.league_id) throw new Error('No BFA Sleeper league was found for season ' + year + '.');
      const [league, totals] = await Promise.all([
        getLeague(season.league_id),
        getNbaPlayerTotals(year)
      ]);
      leagueName = league?.name || 'Badger Fantasy Association';
      currentSettings = league?.scoring_settings || {};
      proposedSettings = makeProposal(currentSettings);
      players = aggregateNbaPlayerTotals(totals);
      if (!players.length) {
        throw new Error('The NBA statistics provider did not return regular-season player totals for ' + year + '.');
      }
    } catch (err) {
      error = err;
    } finally {
      loading = false;
    }
  }

  function changeSeason(event) {
    const year = event.currentTarget.value;
    selectedSeason = year;
    loadSeason(year);
  }

  function updateProposal(key, event) {
    const next = Number(event.currentTarget.value);
    proposedSettings = {
      ...proposedSettings,
      [key]: Number.isFinite(next) ? next : 0
    };
  }

  function resetProposal() {
    proposedSettings = makeProposal(currentSettings);
  }

  function formatScore(value) {
    return Number(value || 0).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function changeLabel(value) {
    if (value > 0) return '+' + value;
    return value < 0 ? String(value) : '—';
  }

  function movementClass(value) {
    return value > 0 ? 'positive' : value < 0 ? 'negative' : 'neutral';
  }

  onMount(async () => {
    try {
      const { seasons: chain } = await getSeasonsChain(BASE_LEAGUE_ID);
      seasons = chain.filter((season) => season.season).sort((a, b) => Number(b.season) - Number(a.season));
      const active = pickActiveLeague(chain);
      selectedSeason = String(active?.season || seasons[0]?.season || '');
      if (!selectedSeason) throw new Error('No BFA seasons were found in Sleeper.');
      await loadSeason(selectedSeason);
    } catch (err) {
      error = err;
      loading = false;
    }
  });
</script>

<div class="page wrap">
  <header class="page-head rise">
    <div class="eyebrow">League tools · Analytics</div>
    <h1 class="page-title">Scoring Lab</h1>
    <p class="page-sub">Compare the current Sleeper scoring weights with a proposed BFA baseline and see how the player leaderboard changes.</p>
  </header>

  <div class="toolbar">
    <label class="control">
      <span>NBA season</span>
      <select value={selectedSeason} on:change={changeSeason} disabled={loading}>
        {#each seasons as season}
          <option value={season.season}>{season.season} · {season.status || 'historical'}</option>
        {/each}
      </select>
    </label>
    <label class="control">
      <span>Ranking view</span>
      <select bind:value={mode}>
        <option value="totals">Season totals</option>
        <option value="perGame">Per game</option>
      </select>
    </label>
    <div class="source-meta">{players.length.toLocaleString()} players · {leagueName || 'BFA'}</div>
  </div>

  {#if loading}
    <SkeletonLoader variant="text" count={8} />
  {:else if error}
    <ErrorBoundary {error} context="scoring lab" onRetry={() => loadSeason(selectedSeason)} />
  {:else}
    <section class="summary-grid">
      <article class="summary-card">
        <div class="summary-label">Current scoring leader</div>
        <div class="summary-value">{currentLeader?.playerName || '—'}</div>
        <div class="summary-detail">{currentLeader ? formatScore(currentLeader.currentScore) + ' fantasy points' : 'No ranking available'}</div>
      </article>
      <article class="summary-card">
        <div class="summary-label">Proposed scoring leader</div>
        <div class="summary-value">{proposedLeader?.playerName || '—'}</div>
        <div class="summary-detail">{proposedLeader ? formatScore(proposedLeader.proposedScore) + ' fantasy points' : 'No ranking available'}</div>
      </article>
      <article class="summary-card">
        <div class="summary-label">Players evaluated</div>
        <div class="summary-value">{comparison.length.toLocaleString()}</div>
        <div class="summary-detail">{mode === 'totals' ? 'Regular-season totals' : 'Average points per game'}</div>
      </article>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Proposed core scoring</h2>
          <p>Adjust these seven weights to test different player-value profiles.</p>
        </div>
        <button class="btn secondary" type="button" on:click={resetProposal}>Reset recommendation</button>
      </div>
      <div class="weights-grid">
        {#each SCORING_LAB_FIELDS as field}
          <label class="weight-field">
            <span>{field.label}</span>
            <input
              type="number"
              step="0.05"
              value={Number(proposedSettings[field.key] ?? 0)}
              on:change={(event) => updateProposal(field.key, event)}
            />
            <small>Current: {Number(currentSettings[field.key] || 0).toFixed(2)}</small>
          </label>
        {/each}
      </div>
      <p class="fine-print">Other categories retain their current values in the proposal, except duplicate offensive/defensive rebound values and the extra shooting-attempt categories, which are set to zero by the recommended baseline.</p>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Position balance</h2>
          <p>Average score per player in each listed position group.</p>
        </div>
      </div>
      <div class="position-grid">
        {#each positionSummary as position}
          <article class="position-card">
            <div class="position-name">{position.position}</div>
            <div class="position-count">{position.players} players</div>
            <div class="position-values">
              <span>Current <b>{formatScore(position.currentAverage)}</b></span>
              <span>Proposed <b>{formatScore(position.proposedAverage)}</b></span>
            </div>
            <div class="position-delta" class:positive={position.delta > 0} class:negative={position.delta < 0}>
              {position.delta > 0 ? '+' : ''}{formatScore(position.delta)} average change
            </div>
          </article>
        {/each}
      </div>
    </section>

    <section class="movement-grid">
      <article class="panel">
        <div class="panel-head"><div><h2>Biggest risers</h2><p>Players gaining the most ranking spots.</p></div></div>
        {#each risers as player}
          <div class="movement-row">
            <span class="movement-rank">#{player.proposedRank}</span>
            <span class="movement-name">{player.playerName}</span>
            <span class="movement-change positive">{changeLabel(player.rankChange)}</span>
          </div>
        {/each}
      </article>
      <article class="panel">
        <div class="panel-head"><div><h2>Biggest fallers</h2><p>Players losing the most ranking spots.</p></div></div>
        {#each fallers as player}
          <div class="movement-row">
            <span class="movement-rank">#{player.proposedRank}</span>
            <span class="movement-name">{player.playerName}</span>
            <span class="movement-change negative">{changeLabel(player.rankChange)}</span>
          </div>
        {/each}
      </article>
    </section>

    <section class="panel">
      <div class="panel-head">
        <div>
          <h2>Player ranking comparison</h2>
          <p>Top 50 by current BFA scoring, with the proposed rank and movement.</p>
        </div>
      </div>
      <div class="table-wrap">
        <table class="bfa-table ranking-table">
          <thead>
            <tr>
              <th>Current</th>
              <th>Player</th>
              <th class="hide-mobile">Team</th>
              <th class="hide-mobile">Pos</th>
              <th class="hide-mobile">GP</th>
              <th class="num">Current pts</th>
              <th class="num">Proposed pts</th>
              <th class="num">New rank</th>
              <th class="num">Change</th>
            </tr>
          </thead>
          <tbody>
            {#each visiblePlayers as player}
              <tr>
                <td class="rank-cell">#{player.currentRank}</td>
                <td class="player-name">{player.playerName}</td>
                <td class="hide-mobile">{player.team || '—'}</td>
                <td class="hide-mobile">{player.position || '—'}</td>
                <td class="hide-mobile">{player.games || 0}</td>
                <td class="num">{formatScore(player.currentScore)}</td>
                <td class="num">{formatScore(player.proposedScore)}</td>
                <td class="num">#{player.proposedRank}</td>
                <td class="num"><span class={'rank-change ' + movementClass(player.rankChange)}>{changeLabel(player.rankChange)}</span></td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    </section>

    <section class="notice">
      <strong>Data and scoring limitations</strong>
      The source provides NBA regular-season aggregate box-score totals, not BFA's manually selected weekly games. The scores here are league-wide season simulations, not a re-grade of historical BFA rosters or matchups. The feed does not include game-level double-double/triple-double counts, scoring milestones, technical fouls, or flagrant fouls, so those categories are excluded from both comparisons. Treat ranking changes as directional evidence before changing Sleeper settings.
      <div class="source-link">Statistics source: <a href="https://api.server.nbaapi.com/swagger/index.html" target="_blank" rel="noreferrer">NBA API community data service</a> · not affiliated with the NBA or Sleeper.</div>
    </section>
  {/if}
</div>

<style>
  .page { padding: 2.5rem 0 4rem; }
  .page-head { margin-bottom: 1.75rem; }
  .page-title { font-family: var(--font-display); font-size: clamp(2.5rem, 5vw, 4rem); line-height: 1; text-transform: uppercase; margin: .35rem 0 .65rem; }
  .page-sub { color: var(--text-secondary); max-width: 72ch; line-height: 1.55; }
  .toolbar { display: flex; align-items: end; gap: 1rem; flex-wrap: wrap; margin-bottom: 1.2rem; }
  .control { display: grid; gap: .35rem; min-width: 175px; color: var(--text-secondary); font-size: .75rem; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; }
  .control select, .weight-field input { background: var(--surface-2); color: var(--text-primary); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); padding: .65rem .75rem; min-height: 40px; }
  .source-meta { color: var(--text-tertiary); font-size: .8rem; margin-left: auto; padding-bottom: .6rem; }
  .summary-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .8rem; margin-bottom: 1rem; }
  .summary-card, .panel { background: var(--surface-1); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); }
  .summary-card { padding: 1rem 1.15rem; }
  .summary-label { color: var(--text-tertiary); font-size: .7rem; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; }
  .summary-value { color: var(--text-primary); font-family: var(--font-display); font-size: 1.35rem; margin-top: .35rem; }
  .summary-detail { color: var(--text-secondary); font-size: .8rem; margin-top: .15rem; }
  .panel { padding: 1.15rem; margin-bottom: 1rem; }
  .panel-head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .panel-head h2 { color: var(--text-primary); font-family: var(--font-display); font-size: 1.2rem; margin: 0; text-transform: uppercase; }
  .panel-head p { color: var(--text-tertiary); font-size: .8rem; margin: .2rem 0 0; }
  .btn { border-radius: var(--r-sm); padding: .55rem .85rem; border: 1px solid var(--border-strong); cursor: pointer; font: inherit; font-size: .8rem; font-weight: 700; }
  .btn.secondary { color: var(--text-primary); background: var(--surface-2); }
  .weights-grid { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: .7rem; }
  .weight-field { display: grid; gap: .35rem; color: var(--text-secondary); font-size: .78rem; }
  .weight-field input { width: 100%; font-variant-numeric: tabular-nums; }
  .weight-field small { color: var(--text-tertiary); font-size: .7rem; }
  .fine-print { color: var(--text-tertiary); font-size: .76rem; line-height: 1.5; margin: .9rem 0 0; }
  .position-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: .7rem; }
  .position-card { background: var(--surface-2); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); padding: .85rem; }
  .position-name { color: var(--text-primary); font-weight: 800; text-transform: uppercase; letter-spacing: .07em; }
  .position-count { color: var(--text-tertiary); font-size: .75rem; margin-top: .15rem; }
  .position-values { display: grid; gap: .35rem; margin-top: .7rem; font-size: .78rem; color: var(--text-secondary); }
  .position-values span { display: flex; justify-content: space-between; gap: .5rem; }
  .position-values b { color: var(--text-primary); font-variant-numeric: tabular-nums; }
  .position-delta { color: var(--text-tertiary); font-size: .72rem; margin-top: .5rem; }
  .positive { color: #69c5a1 !important; }
  .negative { color: #e28d84 !important; }
  .movement-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: .8rem; }
  .movement-row { display: grid; grid-template-columns: 3.3rem 1fr 2.3rem; gap: .5rem; align-items: center; padding: .45rem 0; border-top: 1px solid var(--border-subtle); font-size: .84rem; }
  .movement-rank { color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
  .movement-name { color: var(--text-primary); font-weight: 650; }
  .movement-change { text-align: right; font-weight: 800; font-variant-numeric: tabular-nums; }
  .table-wrap { width: 100%; }
  .ranking-table { width: 100%; table-layout: fixed; font-size: .78rem; }
  .ranking-table th, .ranking-table td { padding: .62rem .45rem; }
  .ranking-table th:nth-child(1) { width: 5.5%; }
  .ranking-table th:nth-child(2) { width: 20%; }
  .ranking-table th:nth-child(3) { width: 9%; }
  .ranking-table th:nth-child(4) { width: 7%; }
  .ranking-table th:nth-child(5) { width: 6%; }
  .ranking-table th:nth-child(6), .ranking-table th:nth-child(7) { width: 13%; }
  .ranking-table th:nth-child(8) { width: 9%; }
  .ranking-table th:nth-child(9) { width: 8%; }
  .ranking-table .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
  .rank-cell { color: var(--text-tertiary); font-variant-numeric: tabular-nums; }
  .player-name { color: var(--text-primary); font-weight: 700; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .rank-change { font-weight: 800; }
  .neutral { color: var(--text-tertiary); }
  .notice { border: 1px solid var(--border-subtle); background: var(--surface-2); color: var(--text-secondary); padding: 1rem 1.15rem; border-radius: var(--r-sm); font-size: .8rem; line-height: 1.6; }
  .notice strong { display: block; color: var(--text-primary); font-size: .9rem; margin-bottom: .35rem; }
  .source-link { margin-top: .55rem; color: var(--text-tertiary); font-size: .75rem; }
  .source-link a { color: var(--accent); }
  @media (max-width: 900px) {
    .weights-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); }
    .position-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .ranking-table th:nth-child(2) { width: 24%; }
  }
  @media (max-width: 650px) {
    .summary-grid { grid-template-columns: 1fr; }
    .movement-grid { grid-template-columns: 1fr; }
    .weights-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .source-meta { width: 100%; margin-left: 0; }
    .hide-mobile { display: none; }
    .ranking-table th:nth-child(2) { width: 29%; }
    .ranking-table th:nth-child(6), .ranking-table th:nth-child(7) { width: 18%; }
    .ranking-table th:nth-child(8), .ranking-table th:nth-child(9) { width: 10%; }
    .ranking-table th, .ranking-table td { padding: .55rem .25rem; font-size: .68rem; }
  }
</style>
