<script>
  import { onMount } from 'svelte';
  import { getLeague, getSeasonsChain, pickActiveLeague, BASE_LEAGUE_ID } from '$lib/api';
  import { getSeasonFormat } from '$lib/compute/seasonFormat';
  import { labelForScoringKey, groupForScoringKey, GROUP_ORDER, GROUP_LABELS } from '$lib/utils/scoringLabels';
  import SkeletonLoader from '$lib/components/SkeletonLoader.svelte';
  import ErrorBoundary from '$lib/components/ErrorBoundary.svelte';

  let loading = true;
  let error = null;
  let seasons = [];
  let selectedSeasonId = '';
  let league = null;
  let groupedScoring = {};
  let rosterSlots = [];

  $: selectedSeason = seasons.find((season) => String(season.league_id) === String(selectedSeasonId)) || null;
  $: seasonYear = Number(selectedSeason?.season || league?.season);
  $: seasonFormat = getSeasonFormat(seasonYear, league?.settings || {});
  $: houseRules = buildHouseRules(seasonYear, seasonFormat);

  async function loadSelectedSeason() {
    if (!selectedSeasonId) return;
    loading = true;
    error = null;
    try {
      league = await getLeague(selectedSeasonId);
      groupedScoring = groupScoring(league?.scoring_settings || {});
      rosterSlots = parseRosterSlots(league?.roster_positions || []);
    } catch (err) {
      error = err;
    } finally {
      loading = false;
    }
  }

  async function loadData() {
    loading = true;
    error = null;
    try {
      const { seasons: chain } = await getSeasonsChain(BASE_LEAGUE_ID);
      seasons = [...chain].sort((a, b) => Number(b.season) - Number(a.season));
      const active = pickActiveLeague(chain);
      selectedSeasonId = String(active?.league_id || seasons[0]?.league_id || BASE_LEAGUE_ID);
      await loadSelectedSeason();
    } catch (err) {
      error = err;
      loading = false;
    }
  }

  function onSeasonChange(event) {
    selectedSeasonId = event.currentTarget.value;
    loadSelectedSeason();
  }

  function groupScoring(settings) {
    const groups = {};
    for (const key of Object.keys(settings || {})) {
      const value = settings[key];
      if (value == null || value === 0) continue;
      const group = groupForScoringKey(key);
      if (!groups[group]) groups[group] = [];
      groups[group].push({ key, label: labelForScoringKey(key), value: Number(value) });
    }
    for (const group of Object.keys(groups)) {
      groups[group].sort((a, b) => {
        if ((a.value >= 0) !== (b.value >= 0)) return a.value >= 0 ? -1 : 1;
        return Math.abs(b.value) - Math.abs(a.value);
      });
    }
    return groups;
  }

  function parseRosterSlots(positions) {
    const counts = {};
    for (const position of positions || []) counts[position] = (counts[position] || 0) + 1;
    const order = ['PG', 'SG', 'G', 'SF', 'PF', 'F', 'C', 'UTIL', 'BN', 'IR', 'TAXI'];
    return order
      .filter((position) => counts[position])
      .map((position) => ({ pos: position, count: counts[position] }))
      .concat(
        Object.keys(counts)
          .filter((position) => !order.includes(position))
          .map((position) => ({ pos: position, count: counts[position] }))
      );
  }

  function fmtVal(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return '0';
    if (number === Math.trunc(number)) return String(number);
    return number.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }

  function buildHouseRules(year, format) {
    const season = Number.isInteger(year) ? year : 2026;
    const previousKeeperYear = season < 2022 ? 2022 : 2022 + Math.floor((season - 2022) / 3) * 3;
    const nextKeeperYear = previousKeeperYear === season ? season + 3 : previousKeeperYear + 3;
    const isKeeperYear = season >= 2022 && (season - 2022) % 3 === 0;
    const regularWeeks = format?.regularSeasonWeeks ?? 18;
    const playoffTeams = format?.playoffTeams ?? 8;
    const toiletTeams = format?.toiletBowlTeams ?? 6;
    return [
      {
        title: 'League Format',
        bullets: [
          '14-team head-to-head NBA fantasy league.',
          'Each weekly matchup compares the total points from each team’s selected starting lineup.',
          'Owners use Sleeper’s game-selection feature to choose which player game counts toward the weekly total.',
          'The selected season uses a ' + regularWeeks + '-week regular season.'
        ]
      },
      {
        title: 'Roster Construction',
        bullets: [
          'Starters: PG · SG · G · SF · PF · F · C · UTIL · UTIL.',
          'Bench: 4 slots; IR: 2 slots; Taxi: 2 slots.',
          'Taxi is intended for younger players, although veterans are permitted.'
        ]
      },
      {
        title: 'Draft & Keeper Format',
        bullets: [
          'The draft is asynchronous with a 24-hour pick timer.',
          'Draft order follows reverse final standings: last place picks first and the league champion picks last.',
          'The first keeper draft was in 2022; full keeper drafts recur every three seasons (2022, 2025, 2028, and so on).',
          'At a keeper draft, each team keeps five players plus qualifying rookies drafted since the previous keeper draft.',
          isKeeperYear ? 'Season ' + season + ' is a keeper-draft cycle year.' : 'The next scheduled keeper-draft cycle is ' + nextKeeperYear + '.',
          'Draft picks may be traded.'
        ]
      },
      {
        title: 'Waivers & Free Agency',
        bullets: [
          'Each owner starts the season with $50 FAAB.',
          'Waivers run daily at 9:00 PM with a two-day clearing period.',
          'Outside waivers, players are added first-come, first-served as free agents.',
          'FAAB may be included in trade packages.'
        ]
      },
      {
        title: 'Trades',
        bullets: [
          'The trade deadline is the end of the regular season (Week ' + regularWeeks + ' for this season format).',
          'Trades process once both sides accept in Sleeper; there is no routine commissioner review.',
          'The same player cannot be traded between the same two teams more than once in a season or offseason.',
          'Collusion is grounds for league action; report concerns to the commissioner.'
        ]
      },
      {
        title: 'Playoffs & Toilet Bowl',
        bullets: [
          'The top ' + playoffTeams + ' teams qualify for the championship playoffs; ties are broken by points for.',
          'The playoffs run for three weeks, with one week per round and the championship in the final round.',
          'The remaining ' + toiletTeams + ' teams compete in the Toilet Bowl for final non-playoff placement.',
          'Toilet Bowl matchup scores use each team’s best possible lineup.'
        ]
      },
      {
        title: 'Score Overrides & Historical Data',
        bullets: [
          'Sleeper’s scoring engine is the source of truth during the live season.',
          'For finalized seasons on this site, a manual correction is stored in the season snapshot at /static/season_matchups/{year}.json.',
          'The site preserves manual BFA score overrides when season matchup snapshots are regenerated.'
        ]
      }
    ];
  }

  onMount(loadData);
</script>

<div class="page wrap">
  <header class="page-head rise">
    <div class="eyebrow">League · Documentation</div>
    <h1 class="page-title">Rules &amp; Scoring</h1>
    <p class="page-sub">Everything you need to know about how BFA works, how scoring is set up, and how the league has changed over the years. Choose a season to see its schedule and playoff format.</p>
  </header>

  {#if loading}
    <SkeletonLoader variant="text" count={8} />
  {:else if error}
    <ErrorBoundary {error} onRetry={loadData} context="rules" />
  {:else}
    <section class="season-toolbar">
      <label>
        <span>Season</span>
        <select value={selectedSeasonId} on:change={onSeasonChange}>
          {#each seasons as season}
            <option value={season.league_id}>{season.season}</option>
          {/each}
        </select>
      </label>
      <div class="season-summary">
        {#if seasonFormat}
          <span>{seasonFormat.regularSeasonWeeks} regular weeks</span>
          <span>{seasonFormat.playoffTeams} playoff teams</span>
          <span>{seasonFormat.toiletBowlTeams} Toilet Bowl teams</span>
        {/if}
      </div>
    </section>

    {#if rosterSlots.length}
      <section class="block" data-testid="rules-roster">
        <div class="block-head">
          <h2 class="block-title">Roster Configuration</h2>
          <div class="meta-line">{league?.settings?.num_teams ?? '?'} owners · {league?.name ?? 'Badger Fantasy Association'}</div>
        </div>
        <div class="slots">
          {#each rosterSlots as slot}
            <div class="slot" data-testid={'roster-slot-' + slot.pos}>
              <span class="slot-pos">{slot.pos}</span>
              <span class="slot-count">×{slot.count}</span>
            </div>
          {/each}
        </div>
      </section>
    {/if}

    <section class="block" data-testid="rules-scoring">
      <div class="block-head">
        <h2 class="block-title">Scoring System</h2>
        <div class="meta-line">Sleeper settings · Season {league?.season ?? '-'}</div>
      </div>
      {#if Object.keys(groupedScoring).length}
        <div class="scoring-grid">
          {#each GROUP_ORDER as group}
            {#if groupedScoring[group]?.length}
              <div class="scoring-group" data-testid={'scoring-group-' + group}>
                <div class="group-title">{GROUP_LABELS[group]}</div>
                <table class="bfa-table scoring-table">
                  <tbody>
                    {#each groupedScoring[group] as row}
                      <tr class:negative={row.value < 0}>
                        <td class="lbl">{row.label}</td>
                        <td class="val">
                          <span class="pill" class:neg={row.value < 0} class:pos={row.value > 0}>
                            {row.value > 0 ? '+' : ''}{fmtVal(row.value)}
                          </span>
                        </td>
                      </tr>
                    {/each}
                  </tbody>
                </table>
              </div>
            {/if}
          {/each}
        </div>
      {:else}
        <p class="empty-note">Sleeper did not return active scoring categories for this season.</p>
      {/if}
    </section>

    {#each houseRules as section, index}
      <section class="block" data-testid={'house-rule-' + index}>
        <div class="block-head">
          <h2 class="block-title">{section.title}</h2>
        </div>
        <ul class="rules-list">
          {#each section.bullets as bullet}
            <li>{bullet}</li>
          {/each}
        </ul>
      </section>
    {/each}

    <p class="rules-note">Season selection updates the regular-season length and the number of playoff and Toilet Bowl teams. Keeper, trade, and waiver rules apply to the league.</p>
  {/if}
</div>

<style>
  .page { padding: 2.5rem 0 4rem; }
  .page-head { margin-bottom: 1.75rem; }
  .page-title { font-family: var(--font-display); font-size: clamp(2.5rem, 5vw, 4rem); letter-spacing: .02em; text-transform: uppercase; color: var(--text-primary); margin: .25rem 0 .75rem; }
  .page-sub { color: var(--text-secondary); font-size: 1rem; max-width: 68ch; line-height: 1.6; }
  .season-toolbar { display: flex; align-items: end; justify-content: space-between; gap: 1rem; flex-wrap: wrap; padding: 1rem 1.15rem; background: var(--surface-1); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); margin-bottom: 1rem; }
  .season-toolbar label { display: grid; gap: .35rem; color: var(--text-secondary); font-size: .72rem; font-weight: 800; letter-spacing: .12em; text-transform: uppercase; min-width: 210px; }
  .season-toolbar select { background: var(--surface-2); color: var(--text-primary); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); padding: .65rem .8rem; }
  .season-summary { display: flex; flex-wrap: wrap; gap: .5rem; }
  .season-summary span { background: var(--surface-2); border: 1px solid var(--border-subtle); border-radius: 999px; padding: .4rem .65rem; color: var(--text-secondary); font-size: .72rem; font-weight: 750; }
  .block { background: var(--surface-1); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); margin-bottom: 1rem; padding: 1.35rem; }
  .block-head { display: flex; justify-content: space-between; align-items: baseline; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; padding-bottom: .8rem; border-bottom: 1px solid var(--border-subtle); }
  .block-title { font-family: var(--font-display); font-size: 1.3rem; letter-spacing: .04em; text-transform: uppercase; color: var(--text-primary); margin: 0; }
  .meta-line { color: var(--text-tertiary); font-size: .72rem; letter-spacing: .1em; text-transform: uppercase; font-weight: 700; }
  .slots { display: flex; flex-wrap: wrap; gap: .55rem; }
  .slot { display: inline-flex; align-items: baseline; gap: .4rem; padding: .55rem .8rem; background: var(--surface-2); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); }
  .slot-pos { font-family: var(--font-display); font-weight: 600; text-transform: uppercase; color: var(--accent); font-size: .95rem; }
  .slot-count { color: var(--text-secondary); font-weight: 600; font-size: .85rem; }
  .scoring-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 1rem; }
  .scoring-group { background: var(--surface-2); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); padding: .85rem 1rem 1rem; }
  .group-title { font-weight: 800; text-transform: uppercase; letter-spacing: .14em; font-size: .68rem; color: var(--brand); margin-bottom: .55rem; padding-bottom: .45rem; border-bottom: 1px solid var(--border-subtle); }
  .scoring-table { font-size: .86rem; }
  .scoring-table tbody td { padding: .5rem .65rem; }
  .scoring-table tbody tr:last-child td { border-bottom: 0; }
  .scoring-table .lbl { color: var(--text-secondary); font-size: .88rem; }
  .scoring-table .val { text-align: right; width: 1%; white-space: nowrap; }
  .pill { display: inline-block; min-width: 3.2rem; text-align: center; padding: .2rem .5rem; border-radius: 999px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: .8rem; font-weight: 700; font-variant-numeric: tabular-nums; }
  .pill.pos { color: var(--win, #5eead4); background: rgba(94,234,212,.1); border: 1px solid rgba(94,234,212,.25); }
  .pill.neg { color: #fca5a5; background: rgba(252,165,165,.1); border: 1px solid rgba(252,165,165,.25); }
  .rules-list { margin: 0; padding-left: 1.3rem; list-style: square; }
  .rules-list li { color: var(--text-secondary); padding: .34rem 0; line-height: 1.55; }
  .rules-note { color: var(--text-tertiary); font-size: .82rem; line-height: 1.55; margin-top: 1.3rem; }
  .rules-note a { color: var(--accent); }
  .empty-note { color: var(--text-tertiary); }
  @media (max-width: 640px) {
    .scoring-grid { grid-template-columns: 1fr; }
    .block { padding: 1rem; }
    .season-toolbar { align-items: stretch; }
  }

  @media (max-width: 760px) {
    .page { padding: 1.5rem var(--s-3) 2.5rem; }
    .season-toolbar { align-items: stretch; padding: .85rem; }
    .season-toolbar label, .season-toolbar select { width: 100%; min-width: 0; }
    .season-summary { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .season-summary span { text-align: center; font-size: .66rem; }
    .block { padding: .95rem; }
    .block-head { align-items: flex-start; }
    .meta-line { font-size: .64rem; letter-spacing: .06em; }
    .slots { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
    .slot { justify-content: space-between; padding: .5rem .55rem; }
    .slot-pos { font-size: .82rem; }
    .slot-count { font-size: .75rem; }
    .scoring-grid { grid-template-columns: minmax(0, 1fr); }
    .scoring-group { min-width: 0; padding: .75rem; }
    .scoring-table { width: 100%; }
    .rules-list { padding-left: 1.05rem; }
    .rules-list li { font-size: .88rem; }
  }
  @media (max-width: 400px) {
    .season-summary { grid-template-columns: 1fr; }
    .slots { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    .block-title { font-size: 1.12rem; }
  }

</style>
