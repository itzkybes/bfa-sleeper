<script>
  import { onMount } from 'svelte';
  import {
    BASE_LEAGUE_ID,
    getDraftPicks,
    getDraftsForLeague,
    getLeague,
    getLeagueTradedPicks,
    getPlayersNba,
    playerHeadshot,
    getRosterMapWithOwners,
    getSeasonsChain,
    pickActiveLeague
  } from '$lib/api/sleeper';
  import { computeStandingsForLeague } from '$lib/compute/standings';
  import SkeletonLoader from '$lib/components/SkeletonLoader.svelte';
  import ErrorBoundary from '$lib/components/ErrorBoundary.svelte';

  let loading = true;
  let error = null;
  let archives = [];
  let selectedSeason = '';
  let playersMap = {};
  let activeSeason = null;
  let projectionSeason = '';
  let projectedOrder = [];
  let futureTradedPicks = [];
  let projectionIsFinal = false;
  let projectionNote = '';
  let projectionRoundCount = 1;
  let projectionType = 'unknown';
  let selectedProjectionRound = 1;
  let projectionFormatNote = '';

  $: selectedArchive = archives.find((archive) => String(archive.season) === String(selectedSeason)) || null;
  $: selectedDraft = selectedArchive?.drafts?.[0] || null;
  $: orderedFuturePicks = [...futureTradedPicks].sort((a, b) => Number(a.round) - Number(b.round) || Number(a.roster_id) - Number(b.roster_id));
  $: projectionRoundNumbers = Array.from({ length: projectionRoundCount }, (_, index) => index + 1);
  $: projectedRoundOrder = projectionType === 'snake' && selectedProjectionRound % 2 === 0
    ? [...projectedOrder].reverse()
    : projectedOrder;
  $: projectedRoundPicks = projectedRoundOrder.map((row, index) => ({
    ...row,
    overallPick: (selectedProjectionRound - 1) * projectedOrder.length + index + 1,
    currentHolder: pickHolder(row.rosterId, selectedProjectionRound),
    currentHolderMeta: pickHolderMeta(row.rosterId, selectedProjectionRound)
  }));
  $: draftRounds = (() => {
    const picks = selectedDraft?.picks || [];
    const rounds = [...new Set(picks.map((pick) => Number(pick.round)).filter((round) => Number.isInteger(round) && round > 0))].sort((a, b) => a - b);
    return rounds.map((round) => ({
      round,
      picks: picks.filter((pick) => Number(pick.round) === round).sort((a, b) => Number(a.pick_no) - Number(b.pick_no))
    }));
  })();

  function teamMetaForPick(pick) {
    const rid = String(pick?.roster_id ?? '');
    return selectedArchive?.rosterMap?.[rid] || {};
  }

  function teamForPick(pick) {
    const rid = String(pick?.roster_id ?? '');
    return teamMetaForPick(pick).team_name || (rid ? 'Roster ' + rid : 'Unknown team');
  }

  function teamLogo(meta) {
    return meta?.team_avatar || meta?.owner_avatar || '';
  }

  function initials(value) {
    return String(value || '')
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0])
      .join('')
      .toUpperCase() || 'BFA';
  }

  function playerIdForPick(pick) {
    return pick?.player_id || pick?.metadata?.player_id || '';
  }

  function playerInitials(pick) {
    return initials(playerForPick(pick));
  }

  function playerForPick(pick) {
    const metadata = pick?.metadata || {};
    const fromMetadata = [metadata.first_name, metadata.last_name].filter(Boolean).join(' ').trim();
    const player = playersMap[String(playerIdForPick(pick))];
    return fromMetadata || player?.full_name || (player ? [player.first_name, player.last_name].filter(Boolean).join(' ') : '') || ('Player ' + (playerIdForPick(pick) || 'unknown'));
  }

  function pickHolderMeta(originalRosterId, round) {
    const traded = futureTradedPicks.find((pick) =>
      String(pick.season) === String(projectionSeason) &&
      Number(pick.round) === Number(round) &&
      String(pick.roster_id) === String(originalRosterId)
    );
    const holderId = String(traded?.owner_id ?? originalRosterId);
    return projectedOrder.find((row) => String(row.rosterId) === holderId)?.meta || {};
  }

  function pickHolder(originalRosterId, round) {
    const meta = pickHolderMeta(originalRosterId, round);
    const traded = futureTradedPicks.find((pick) =>
      String(pick.season) === String(projectionSeason) &&
      Number(pick.round) === Number(round) &&
      String(pick.roster_id) === String(originalRosterId)
    );
    const holderId = String(traded?.owner_id ?? originalRosterId);
    return meta?.team_name || (holderId ? 'Roster ' + holderId : '-');
  }

  async function loadAll() {
    loading = true;
    error = null;
    try {
      const { seasons } = await getSeasonsChain(BASE_LEAGUE_ID);
      const reversedSeasons = [...seasons].sort((a, b) => Number(b.season) - Number(a.season));

      const history = await Promise.all(reversedSeasons.map(async (season) => {
        const [drafts, rosterMap] = await Promise.all([
          getDraftsForLeague(season.league_id),
          getRosterMapWithOwners(season.league_id)
        ]);
        const draftRecords = await Promise.all(drafts.map(async (info) => ({
          info,
          picks: await getDraftPicks(info.draft_id)
        })));
        return {
          season: String(season.season),
          leagueId: season.league_id,
          leagueStatus: season.status,
          rosterMap,
          drafts: draftRecords.sort((a, b) => Number(b.info.start_time || 0) - Number(a.info.start_time || 0))
        };
      }));
      archives = history.filter((archive) => archive.season);
      const latestCompletedDraft = history
        .flatMap((archive) => archive.drafts)
        .filter((draft) => String(draft.info?.status || '').toLowerCase() === 'complete')
        .sort((a, b) => Number(b.info?.start_time || b.info?.created || 0) - Number(a.info?.start_time || a.info?.created || 0))[0];
      projectionRoundCount = Math.max(1, Number(latestCompletedDraft?.info?.settings?.rounds) || 1);
      projectionType = String(latestCompletedDraft?.info?.type || 'unknown').toLowerCase();
      projectionFormatNote = latestCompletedDraft
        ? 'Format based on the most recent completed BFA draft: ' + projectionType + ', ' + projectionRoundCount + ' rounds.'
        : 'No completed historical draft settings were available; showing a first-round-only projection.';
      selectedProjectionRound = 1;
      const active = pickActiveLeague(seasons);
      activeSeason = active;
      const latestArchive = archives.find((archive) => archive.drafts.length > 0);
      selectedSeason = String(latestArchive?.season || active?.season || archives[0]?.season || '');

      const activeId = active?.league_id || BASE_LEAGUE_ID;
      const [standings, tradedPicks, activeRosterMap, leagueMeta, players] = await Promise.all([
        computeStandingsForLeague(activeId),
        getLeagueTradedPicks(activeId),
        getRosterMapWithOwners(activeId),
        getLeague(activeId),
        getPlayersNba().catch(() => ({}))
      ]);
      playersMap = players || {};
      projectionSeason = String(Number(active?.season || standings.season || new Date().getFullYear()) + 1);
      futureTradedPicks = (tradedPicks || []).filter((pick) => String(pick.season) === projectionSeason);

      projectionIsFinal = Boolean(standings.seasonStatus === 'complete' && standings.bracketComplete && standings.finalStandings?.length);
      if (projectionIsFinal) {
        projectedOrder = [...standings.finalStandings]
          .sort((a, b) => Number(b.rank) - Number(a.rank))
          .map((row) => ({
            rosterId: String(row.rosterId),
            teamName: row.team_name,
            ownerName: row.owner_name,
            seed: row.seed,
            finalRank: row.rank,
            meta: activeRosterMap[String(row.rosterId)] || standings.rosterMap?.[String(row.rosterId)] || {}
          }));
        projectionNote = 'Final order based on the completed playoff and Toilet Bowl placements.';
      } else {
        projectedOrder = [...(standings.regularStandings || [])]
          .reverse()
          .map((row) => ({
            rosterId: String(row.rosterId),
            teamName: row.team_name,
            ownerName: row.owner_name,
            seed: null,
            finalRank: null,
            meta: activeRosterMap[String(row.rosterId)] || standings.rosterMap?.[String(row.rosterId)] || {}
          }));
        projectionNote = 'Provisional order only. This reverses the current regular-season standings; playoff and Toilet Bowl finishes can still change the final order.';
      }
      if (!leagueMeta?.settings?.num_teams && !activeRosterMap) {
        projectionNote += ' Current roster metadata was incomplete.';
      }
    } catch (err) {
      error = err;
    } finally {
      loading = false;
    }
  }

  function changeSeason(event) {
    selectedSeason = event.currentTarget.value;
  }

  function dateLabel(timestamp) {
    const value = Number(timestamp);
    return Number.isFinite(value) && value > 0 ? new Date(value).toLocaleDateString() : 'Date unavailable';
  }

  function formatPickType(info) {
    const type = info?.type ? String(info.type).replace(/_/g, ' ') : 'Draft';
    const status = info?.status ? String(info.status).replace(/_/g, ' ') : 'unknown status';
    return type + ' · ' + status;
  }

  onMount(loadAll);
</script>

<div class="page wrap">
  <header class="page-head rise">
    <div class="eyebrow">League history · Future planning</div>
    <h1 class="page-title">Drafts</h1>
    <p class="page-sub">Look through past BFA drafts and get a preview of next season’s draft order, including picks that have changed hands.</p>
  </header>

  {#if loading}
    <SkeletonLoader variant="text" count={8} />
  {:else if error}
    <ErrorBoundary {error} context="draft history" onRetry={loadAll} />
  {:else}
    <div class="tabs">
      <a href="#draft-history" class="tab active">Historical drafts</a>
      <a href="#projected-draft" class="tab">Next-year projection</a>
    </div>

    <section class="panel" id="draft-history">
      <div class="panel-head">
        <div>
          <h2>Historical drafts</h2>
          <p>See each season’s draft picks, organized by round.</p>
        </div>
      </div>
      <div class="filters">
        <label>
          <span>Season</span>
          <select value={selectedSeason} on:change={changeSeason}>
            {#each archives as archive}
              <option value={archive.season}>{archive.season}</option>
            {/each}
          </select>
        </label>
      </div>

      {#if !selectedArchive?.drafts?.length}
        <div class="empty-state">Sleeper hasn’t provided draft details for this season yet. Past drafts appear here when Sleeper has a draft record available.</div>
      {:else if !selectedDraft?.picks?.length}
        <div class="empty-state">Sleeper hasn’t provided the pick details for this draft.</div>
      {:else}
        <div class="draft-meta">
          <span>{formatPickType(selectedDraft.info)}</span>
          <span>{selectedDraft.picks.length} picks</span>
          <span>{selectedDraft.info.settings?.rounds || draftRounds.length || '-'} rounds</span>
          <span>Draft date: {dateLabel(selectedDraft.info.start_time)}</span>
        </div>
        {#each draftRounds as round}
          <div class="round-block">
            <div class="round-title">Round {round.round}</div>
            <div class="pick-list">
              {#each round.picks as pick}
                <article class="pick-row">
                  <span class="pick-number">#{pick.pick_no || '-'}</span>
                  <div class="pick-player">
                    <span class="player-avatar">
                      <span class="avatar-fallback">{playerInitials(pick)}</span>
                      {#if playerIdForPick(pick)}
                        <img class="player-headshot" src={playerHeadshot(playerIdForPick(pick))} alt="" aria-hidden="true" on:error={(event) => (event.currentTarget.style.display = 'none')} />
                      {/if}
                    </span>
                    <span class="pick-player-name">{playerForPick(pick)}</span>
                  </div>
                  <div class="pick-team">
                    <span class="team-avatar">
                      <span class="avatar-fallback">{initials(teamForPick(pick))}</span>
                      {#if teamLogo(teamMetaForPick(pick))}
                        <img src={teamLogo(teamMetaForPick(pick))} alt="" aria-hidden="true" on:error={(event) => (event.currentTarget.style.display = 'none')} />
                      {/if}
                    </span>
                    <span class="pick-team-name">{teamForPick(pick)}</span>
                  </div>
                  {#if pick.is_keeper}
                    <span class="keeper-tag">Keeper</span>
                  {/if}
                </article>
              {/each}
            </div>
          </div>
        {/each}
      {/if}
    </section>

    <section class="panel" id="projected-draft">
      <div class="panel-head">
        <div>
          <h2>{projectionSeason} projected draft</h2>
          <p>{projectionRoundCount} rounds · {projectionIsFinal ? 'Finalized' : 'Provisional'}</p>
        </div>
        <span class="projection-tag" class:final={projectionIsFinal}>{projectionIsFinal ? 'Final order' : 'Live projection'}</span>
      </div>
      <p class="projection-note">{projectionNote} {projectionFormatNote}</p>
      {#if projectedOrder.length}
        <div class="projection-controls">
          <label>
            <span>Draft round</span>
            <select bind:value={selectedProjectionRound}>
              {#each projectionRoundNumbers as round}
                <option value={round}>Round {round}</option>
              {/each}
            </select>
          </label>
          <span class="round-style">{projectionType === 'snake' ? 'Snake order' : projectionType === 'linear' ? 'Linear order' : 'Order based on last completed draft'}</span>
        </div>
        <div class="projection-table">
          <div class="projection-header">
            <span>Pick</span>
            <span>Original slot</span>
            <span>Pick currently held by</span>
          </div>
          {#each projectedRoundPicks as pick}
            <div class="projection-row">
              <span class="projection-number">{pick.overallPick}</span>
              <span class="projection-team">
                <span class="team-avatar">
                  <span class="avatar-fallback">{initials(pick.teamName || pick.meta?.team_name)}</span>
                  {#if teamLogo(pick.meta)}
                    <img src={teamLogo(pick.meta)} alt="" aria-hidden="true" on:error={(event) => (event.currentTarget.style.display = 'none')} />
                  {/if}
                </span>
                <span>{pick.teamName || pick.meta?.team_name || 'Unknown team'}</span>
              </span>
              <span class="projection-holder">
                <span class="team-avatar">
                  <span class="avatar-fallback">{initials(pick.currentHolder)}</span>
                  {#if teamLogo(pick.currentHolderMeta)}
                    <img src={teamLogo(pick.currentHolderMeta)} alt="" aria-hidden="true" on:error={(event) => (event.currentTarget.style.display = 'none')} />
                  {/if}
                </span>
                <span>{pick.currentHolder}</span>
              </span>
            </div>
          {/each}
        </div>
      {:else}
        <div class="empty-state">The draft order preview will be available once standings are ready.</div>
      {/if}

      <div class="future-picks">
        <h3>Future pick trades</h3>
        {#if futureTradedPicks.length}
          {#each orderedFuturePicks as pick}
            <div class="future-pick-row">
              <span>Round {pick.round}</span>
              <span class="future-team-cell">
                Original:
                <span class="team-avatar">
                  <span class="avatar-fallback">{initials(projectedOrder.find((row) => row.rosterId === String(pick.roster_id))?.teamName || 'Roster ' + pick.roster_id)}</span>
                  {#if teamLogo(projectedOrder.find((row) => row.rosterId === String(pick.roster_id))?.meta)}
                    <img src={teamLogo(projectedOrder.find((row) => row.rosterId === String(pick.roster_id))?.meta)} alt="" aria-hidden="true" on:error={(event) => (event.currentTarget.style.display = 'none')} />
                  {/if}
                </span>
                <span>{pick.roster_id ? (projectedOrder.find((row) => row.rosterId === String(pick.roster_id))?.teamName || 'Roster ' + pick.roster_id) : 'Unknown'}</span>
              </span>
              <span class="future-team-cell">
                Current holder:
                <span class="team-avatar">
                  <span class="avatar-fallback">{initials(projectedOrder.find((row) => row.rosterId === String(pick.owner_id))?.teamName || 'Roster ' + pick.owner_id)}</span>
                  {#if teamLogo(projectedOrder.find((row) => row.rosterId === String(pick.owner_id))?.meta)}
                    <img src={teamLogo(projectedOrder.find((row) => row.rosterId === String(pick.owner_id))?.meta)} alt="" aria-hidden="true" on:error={(event) => (event.currentTarget.style.display = 'none')} />
                  {/if}
                </span>
                <span>{projectedOrder.find((row) => row.rosterId === String(pick.owner_id))?.teamName || 'Roster ' + pick.owner_id}</span>
              </span>
            </div>
          {/each}
        {:else}
          <p class="empty-inline">Sleeper hasn’t reported any traded picks for {projectionSeason}.</p>
        {/if}
      </div>
      <p class="fine-print">This preview follows the BFA draft order: the last-place team picks first and the champion picks last. It uses the format and number of rounds from the most recent completed Sleeper draft, so the actual draft may look different. Snake drafts reverse the order each round. “Original slot” shows where a team started based on the standings. “Pick currently held by” shows who owns that pick now, including any trades.</p>
    </section>
  {/if}
</div>

<style>
  .page { padding: 2.5rem 0 4rem; }
  .page-head { margin-bottom: 1.5rem; }
  .page-title { font-family: var(--font-display); font-size: clamp(2.5rem, 5vw, 4rem); line-height: 1; text-transform: uppercase; margin: .35rem 0 .65rem; }
  .page-sub { color: var(--text-secondary); max-width: 72ch; line-height: 1.55; }
  .tabs { display: flex; gap: .4rem; margin-bottom: 1rem; border-bottom: 1px solid var(--border-subtle); }
  .tab { color: var(--text-secondary); text-decoration: none; padding: .7rem .9rem; font-size: .78rem; font-weight: 800; text-transform: uppercase; letter-spacing: .1em; border-bottom: 2px solid transparent; }
  .tab.active, .tab:hover { color: var(--accent); border-color: var(--accent); }
  .panel { background: var(--surface-1); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); padding: 1.2rem; margin-bottom: 1rem; }
  .panel-head { display: flex; justify-content: space-between; align-items: center; gap: 1rem; flex-wrap: wrap; margin-bottom: 1rem; }
  .panel-head h2 { font: 1.25rem var(--font-display); color: var(--text-primary); text-transform: uppercase; margin: 0; }
  .panel-head p { color: var(--text-tertiary); font-size: .78rem; margin: .2rem 0 0; }
  .filters { display: flex; flex-wrap: wrap; gap: .8rem; margin: 0 0 1rem; }
  .filters label { display: grid; gap: .35rem; min-width: 190px; color: var(--text-secondary); font-size: .72rem; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
  .filters select { border: 1px solid var(--border-subtle); background: var(--surface-2); color: var(--text-primary); border-radius: var(--r-sm); padding: .65rem .75rem; }
  .draft-meta { display: flex; flex-wrap: wrap; gap: .65rem 1rem; padding: .7rem .8rem; background: var(--surface-2); border-radius: var(--r-sm); color: var(--text-tertiary); font-size: .74rem; margin-bottom: 1rem; }
  .round-block { margin-top: 1.1rem; }
  .round-title { color: var(--accent); font-family: var(--font-display); font-size: 1rem; text-transform: uppercase; margin-bottom: .4rem; }
  .pick-list { border-top: 1px solid var(--border-subtle); }
  .pick-row { display: grid; grid-template-columns: 3.2rem minmax(0, 1fr) minmax(8rem, 14rem) 4rem; gap: .6rem; align-items: center; padding: .55rem .3rem; border-bottom: 1px solid var(--border-subtle); }
  .pick-number { color: var(--text-tertiary); font-variant-numeric: tabular-nums; font-size: .77rem; }
  .pick-player, .pick-team { display: flex; align-items: center; min-width: 0; gap: .55rem; }
  .pick-player { color: var(--text-primary); font-size: .84rem; font-weight: 700; }
  .pick-player-name, .pick-team-name { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .pick-team { color: var(--text-secondary); font-size: .78rem; justify-content: flex-end; text-align: right; }
  .player-avatar, .team-avatar { position: relative; display: inline-flex; align-items: center; justify-content: center; flex: 0 0 auto; overflow: hidden; border-radius: 50%; background: var(--surface-2); border: 1px solid var(--border-subtle); }
  .player-avatar { width: 2.15rem; height: 2.15rem; }
  .team-avatar { width: 1.8rem; height: 1.8rem; }
  .player-avatar img, .team-avatar img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }
  .player-avatar img { object-position: center top; }
  .avatar-fallback { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: var(--text-tertiary); font-size: .55rem; font-weight: 850; letter-spacing: -.03em; }
  .player-avatar .avatar-fallback { font-size: .62rem; }
  .team-avatar .avatar-fallback { font-size: .5rem; }
  .keeper-tag { justify-self: end; font-size: .64rem; font-weight: 800; color: var(--accent); text-transform: uppercase; }
  .empty-state { color: var(--text-tertiary); background: var(--surface-2); border-radius: var(--r-sm); padding: 1.2rem; font-size: .84rem; line-height: 1.5; }
  .empty-inline { color: var(--text-tertiary); font-size: .8rem; }
  .projection-tag { border: 1px solid var(--border-subtle); border-radius: 999px; padding: .35rem .7rem; color: #e6b15e; font-size: .7rem; font-weight: 850; text-transform: uppercase; }
  .projection-tag.final { color: #78c9a7; }
  .projection-note { color: var(--text-secondary); font-size: .8rem; line-height: 1.5; }
  .projection-controls { display: flex; align-items: end; flex-wrap: wrap; gap: .8rem; margin: .8rem 0; }
  .projection-controls label { display: grid; gap: .3rem; color: var(--text-secondary); font-size: .7rem; font-weight: 800; letter-spacing: .1em; text-transform: uppercase; }
  .projection-controls select { background: var(--surface-2); border: 1px solid var(--border-subtle); border-radius: var(--r-sm); color: var(--text-primary); padding: .55rem .7rem; }
  .round-style { color: var(--text-tertiary); font-size: .75rem; padding-bottom: .55rem; }
  .projection-table { margin-top: .8rem; }
  .projection-header, .projection-row { display: grid; grid-template-columns: 3.6rem minmax(0,1fr) minmax(0,1fr); gap: .7rem; align-items: center; padding: .65rem .4rem; }
  .projection-header { color: var(--text-tertiary); font-size: .66rem; font-weight: 850; text-transform: uppercase; letter-spacing: .1em; border-bottom: 1px solid var(--border-strong); }
  .projection-row { border-bottom: 1px solid var(--border-subtle); font-size: .82rem; }
  .projection-number { color: var(--accent); font-family: var(--font-display); font-size: 1rem; }
  .projection-team, .projection-holder { display: flex; align-items: center; min-width: 0; gap: .55rem; }
  .projection-team { color: var(--text-primary); font-weight: 700; }
  .projection-holder { color: var(--text-secondary); }
  .projection-team > span:last-child, .projection-holder > span:last-child { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .future-picks { border-top: 1px solid var(--border-subtle); margin-top: 1.2rem; padding-top: 1rem; }
  .future-picks h3 { font: 1rem var(--font-display); color: var(--text-primary); text-transform: uppercase; margin: 0 0 .6rem; }
  .future-pick-row { display: grid; grid-template-columns: 5rem 1fr 1fr; gap: .6rem; padding: .45rem .2rem; border-bottom: 1px solid var(--border-subtle); color: var(--text-secondary); font-size: .76rem; }
  .future-team-cell { display: flex; align-items: center; flex-wrap: wrap; gap: .4rem; min-width: 0; }
  .fine-print { margin: .8rem 0 0; color: var(--text-tertiary); font-size: .74rem; line-height: 1.5; }
  @media (max-width: 620px) {
    .pick-row { grid-template-columns: 2.4rem minmax(0,1fr) 8rem; gap: .4rem; }
    .keeper-tag { grid-column: 3; }
    .projection-header, .projection-row { grid-template-columns: 2.5rem 1fr 1fr; gap: .4rem; font-size: .7rem; }
    .future-pick-row { grid-template-columns: 4rem 1fr; }
    .future-pick-row span:last-child { grid-column: 2; }
    .pick-team { font-size: .7rem; }
  }

  /* Small-screen draft layout */
  .tabs { flex-wrap: nowrap; overflow-x: auto; white-space: nowrap; scrollbar-width: none; -webkit-overflow-scrolling: touch; }
  .tabs::-webkit-scrollbar { display: none; }
  .tab { flex: 0 0 auto; white-space: nowrap; }
  .panel { min-width: 0; }
  .pick-row, .projection-row, .projection-header, .future-pick-row { min-width: 0; }
  @media (max-width: 760px) {
    .page { padding: 1.5rem var(--s-3) 2.5rem; }
    .panel { padding: .9rem; }
    .filters { display: grid; grid-template-columns: minmax(0, 1fr); gap: .65rem; }
    .filters label, .filters select { width: 100%; min-width: 0; }
    .projection-controls { align-items: stretch; display: grid; grid-template-columns: minmax(0, 1fr); }
    .projection-controls label, .projection-controls select { width: 100%; min-width: 0; }
    .draft-meta { gap: .45rem .7rem; font-size: .7rem; }
    .panel-head { align-items: flex-start; }
    .pick-row { grid-template-columns: 2.35rem minmax(0, 1fr) minmax(0, 7.5rem) auto; gap: .35rem; }
    .pick-player { font-size: .78rem; gap: .4rem; }
    .pick-team { font-size: .7rem; gap: .35rem; }
    .player-avatar { width: 1.9rem; height: 1.9rem; }
    .team-avatar { width: 1.55rem; height: 1.55rem; }
    .projection-header, .projection-row { grid-template-columns: 2.2rem minmax(0, 1fr) minmax(0, 1fr); gap: .35rem; }
    .projection-header { font-size: .58rem; letter-spacing: .04em; }
    .projection-row { font-size: .72rem; }
    .projection-team, .projection-holder { gap: .35rem; }
    .future-pick-row { grid-template-columns: 3.6rem minmax(0, 1fr) minmax(0, 1fr); gap: .35rem; font-size: .68rem; }
  }
  @media (max-width: 480px) {
    .page-title { font-size: clamp(2rem, 10vw, 2.8rem); }
    .page-sub { font-size: .88rem; }
    .pick-row { grid-template-columns: 2rem minmax(0, 1fr) minmax(0, 6rem); }
    .keeper-tag { grid-column: 3; grid-row: 2; justify-self: end; }
    .pick-team { grid-column: 3; grid-row: 1; }
    .pick-player { grid-column: 2; grid-row: 1 / span 2; align-self: center; }
    .projection-header, .projection-row { grid-template-columns: 1.8rem minmax(0, 1fr) minmax(0, 1fr); }
    .projection-team, .projection-holder { font-size: .68rem; }
    .projection-team .team-avatar, .projection-holder .team-avatar { width: 1.35rem; height: 1.35rem; }
    .future-pick-row { grid-template-columns: 3.1rem minmax(0, 1fr); }
    .future-pick-row span:last-child { grid-column: 2; }
    .round-title { font-size: .9rem; }
  }

</style>
