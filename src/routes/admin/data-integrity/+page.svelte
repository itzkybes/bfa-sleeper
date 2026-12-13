<script>
  import { onMount } from 'svelte';
  import { BASE_LEAGUE_ID, getLeague, getSeasonsChain } from '$lib/api/sleeper';
  import { loadSeasonMatchups } from '$lib/api/staticSeasons';
  import { getSeasonFormat } from '$lib/compute/seasonFormat';
  import { getCompletedWeekForLeague } from '$lib/compute/weekCutoff';
  import { auditSeasonSnapshot } from '$lib/compute/dataIntegrity';
  import SkeletonLoader from '$lib/components/SkeletonLoader.svelte';
  import ErrorBoundary from '$lib/components/ErrorBoundary.svelte';

  let loading = true;
  let error = null;
  let reports = [];
  let selectedSeason = 'all';
  let lastRun = null;

  $: visibleReports = selectedSeason === 'all'
    ? reports
    : reports.filter((report) => String(report.season) === String(selectedSeason));
  $: errorCount = reports.reduce((sum, report) => sum + report.issues.filter((issue) => issue.severity === 'error').length, 0);
  $: warningCount = reports.reduce((sum, report) => sum + report.issues.filter((issue) => issue.severity === 'warning').length, 0);
  $: healthyCount = reports.filter((report) => report.status === 'ok').length;

  async function runAudit() {
    loading = true;
    error = null;
    try {
      const { seasons } = await getSeasonsChain(BASE_LEAGUE_ID);
      const results = await Promise.all(seasons.map(async (season) => {
        const [league, snapshot] = await Promise.all([
          getLeague(season.league_id).catch(() => null),
          loadSeasonMatchups(season.season)
        ]);
        const format = getSeasonFormat(season.season, league?.settings || {});
        const completedThroughWeek = getCompletedWeekForLeague(league, format?.playoffEnd || 25);
        const report = auditSeasonSnapshot({
          season: season.season,
          snapshot,
          expectedFormat: format,
          leagueStatus: league?.status || season.status,
          completedThroughWeek,
          teamCount: league?.settings?.num_teams || 14
        });
        return {
          ...report,
          leagueStatus: league?.status || season.status || 'unknown',
          leagueName: league?.name || season.name || 'BFA',
          completedThroughWeek,
          regularSeasonWeeks: format?.regularSeasonWeeks || null
        };
      }));
      reports = results.sort((a, b) => Number(b.season) - Number(a.season));
      lastRun = new Date();
    } catch (err) {
      error = err;
    } finally {
      loading = false;
    }
  }

  function statusLabel(status) {
    return status === 'ok' ? 'Healthy' : status === 'warning' ? 'Warnings' : status === 'error' ? 'Needs attention' : 'Not started';
  }

  onMount(runAudit);
</script>

<div class="page wrap">
  <header class="page-head rise">
    <div class="eyebrow">Commissioner tools · Quality checks</div>
    <h1 class="page-title">Data Integrity</h1>
    <p class="page-sub">Read-only checks for the season matchup snapshots used across BFA standings, records, player leaders, and historical recaps.</p>
  </header>

  {#if loading}
    <SkeletonLoader variant="text" count={7} />
  {:else if error}
    <ErrorBoundary {error} context="data integrity" onRetry={runAudit} />
  {:else}
    <div class="toolbar">
      <label class="filter">
        <span>Season</span>
        <select bind:value={selectedSeason}>
          <option value="all">All seasons</option>
          {#each reports as report}
            <option value={report.season}>{report.season}</option>
          {/each}
        </select>
      </label>
      <div class="last-run">Last checked: {lastRun ? lastRun.toLocaleString() : '—'}</div>
      <button class="btn" type="button" on:click={runAudit}>Run checks again</button>
    </div>

    <section class="summary-grid">
      <article class="summary-card">
        <span>Healthy seasons</span>
        <strong>{healthyCount}</strong>
      </article>
      <article class="summary-card warning-card">
        <span>Warnings</span>
        <strong>{warningCount}</strong>
      </article>
      <article class="summary-card error-card">
        <span>Errors</span>
        <strong>{errorCount}</strong>
      </article>
    </section>

    {#each visibleReports as report}
      <section class="report-card">
        <div class="report-head">
          <div>
            <h2>{report.season} season</h2>
            <p>{report.leagueName} · {report.leagueStatus} · {report.checkedWeeks}/{report.expectedWeeks || 0} completed weeks checked</p>
          </div>
          <span class="status" class:ok={report.status === 'ok'} class:warning={report.status === 'warning'} class:error={report.status === 'error'}>
            {statusLabel(report.status)}
          </span>
        </div>
        {#if report.issues.length}
          <div class="issue-list">
            {#each report.issues as issue}
              <div class="issue-row" class:error={issue.severity === 'error'} class:warning={issue.severity === 'warning'}>
                <span class="issue-severity">{issue.severity.toUpperCase()}</span>
                <span class="issue-message">{issue.message}</span>
                {#if issue.week}<span class="issue-week">W{issue.week}</span>{/if}
              </div>
            {/each}
          </div>
        {:else}
          <div class="healthy-note">No structural issues found in the completed snapshot weeks.</div>
        {/if}
      </section>
    {/each}

    <div class="notice">
      <strong>What these checks cover</strong>
      Missing snapshots and completed weeks, matchup row counts, duplicate matchup IDs and team roster appearances, missing numeric team scores, missing starter score arrays, starter/score array alignment, and snapshot playoff metadata. The in-progress fantasy week and future weeks are intentionally excluded. This is a public, read-only diagnostic page—not an authenticated commissioner console—and it does not change files or Sleeper data.
    </div>
  {/if}
</div>

<style>
  .page { padding: 2.5rem 0 4rem; }
  .page-head { margin-bottom: 1.6rem; }
  .page-title { font-family: var(--font-display); font-size: clamp(2.5rem, 5vw, 4rem); line-height: 1; text-transform: uppercase; margin: .35rem 0 .65rem; }
  .page-sub { max-width: 72ch; color: var(--text-secondary); line-height: 1.55; }
  .toolbar { display: flex; align-items: end; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .filter { display: grid; gap: .35rem; min-width: 170px; color: var(--text-secondary); font-size: .75rem; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; }
  .filter select { background: var(--surface-2); color: var(--text-primary); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); padding: .65rem .75rem; }
  .last-run { color: var(--text-tertiary); font-size: .76rem; padding-bottom: .65rem; margin-right: auto; }
  .btn { background: var(--surface-2); color: var(--text-primary); border: 1px solid var(--border-strong); border-radius: var(--r-sm); padding: .65rem .9rem; cursor: pointer; font-weight: 750; }
  .summary-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .8rem; margin-bottom: 1rem; }
  .summary-card { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .9rem 1rem; border: 1px solid var(--border-subtle); border-radius: var(--r-sm); background: var(--surface-1); color: var(--text-secondary); }
  .summary-card strong { color: var(--text-primary); font-family: var(--font-display); font-size: 1.5rem; }
  .warning-card strong { color: #e6b15e; }
  .error-card strong { color: #e28d84; }
  .report-card { border: 1px solid var(--border-subtle); border-radius: var(--r-sm); background: var(--surface-1); margin-bottom: .8rem; overflow: hidden; }
  .report-head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: 1rem 1.1rem; border-bottom: 1px solid var(--border-subtle); }
  .report-head h2 { margin: 0; font-family: var(--font-display); color: var(--text-primary); text-transform: uppercase; font-size: 1.2rem; }
  .report-head p { margin: .25rem 0 0; color: var(--text-tertiary); font-size: .76rem; }
  .status { padding: .35rem .65rem; border-radius: 999px; font-size: .7rem; font-weight: 850; text-transform: uppercase; white-space: nowrap; color: var(--text-secondary); background: var(--surface-2); }
  .status.ok { color: #78c9a7; }
  .status.warning { color: #e6b15e; }
  .status.error { color: #e28d84; }
  .issue-list { padding: .4rem 1.1rem .65rem; }
  .issue-row { display: grid; grid-template-columns: 4.8rem minmax(0, 1fr) 2rem; gap: .65rem; align-items: start; padding: .55rem 0; border-bottom: 1px solid var(--border-subtle); font-size: .8rem; }
  .issue-row:last-child { border-bottom: 0; }
  .issue-severity { color: var(--text-tertiary); font-size: .65rem; font-weight: 850; letter-spacing: .1em; }
  .issue-row.error .issue-severity { color: #e28d84; }
  .issue-row.warning .issue-severity { color: #e6b15e; }
  .issue-message { color: var(--text-secondary); line-height: 1.45; }
  .issue-week { color: var(--text-tertiary); text-align: right; }
  .healthy-note { color: #78c9a7; padding: 1rem 1.1rem; font-size: .82rem; }
  .notice { margin-top: 1rem; padding: 1rem 1.1rem; border: 1px solid var(--border-subtle); border-radius: var(--r-sm); background: var(--surface-2); color: var(--text-secondary); font-size: .8rem; line-height: 1.6; }
  .notice strong { display: block; color: var(--text-primary); margin-bottom: .3rem; }
  @media (max-width: 600px) {
    .summary-grid { grid-template-columns: 1fr; }
    .report-head { align-items: flex-start; }
    .issue-row { grid-template-columns: 3.8rem minmax(0,1fr); }
    .issue-week { grid-column: 2; text-align: left; }
  }

  @media (max-width: 760px) {
    .page { padding: 1.5rem var(--s-3) 2.5rem; }
    .toolbar { display: grid; grid-template-columns: minmax(0, 1fr); align-items: stretch; gap: .7rem; }
    .filter, .filter select, .btn { width: 100%; min-width: 0; }
    .last-run { padding: 0; margin: 0; }
    .summary-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .45rem; }
    .summary-card { display: grid; justify-items: center; text-align: center; gap: .25rem; padding: .65rem .35rem; font-size: .68rem; }
    .summary-card strong { font-size: 1.25rem; }
    .report-head { align-items: flex-start; padding: .85rem; }
    .report-head h2 { font-size: 1.05rem; }
    .report-head p { font-size: .68rem; line-height: 1.4; }
    .issue-list { padding: .3rem .85rem .55rem; }
    .issue-row { grid-template-columns: 3.5rem minmax(0, 1fr) auto; gap: .4rem; font-size: .76rem; }
    .notice { padding: .85rem; font-size: .76rem; }
  }
  @media (max-width: 420px) {
    .summary-grid { grid-template-columns: 1fr; }
    .summary-card { display: flex; justify-content: space-between; text-align: left; padding: .7rem .85rem; }
    .report-head { flex-direction: column; gap: .55rem; }
    .issue-row { grid-template-columns: 3.1rem minmax(0, 1fr); }
    .issue-week { grid-column: 2; }
  }

</style>
