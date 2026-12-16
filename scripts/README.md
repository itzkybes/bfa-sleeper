# Scripts

## Regenerate season matchup files

The canonical snapshots live at `static/season_matchups/{year}.json`. The
generator discovers BFA seasons through Sleeper's previous-league chain and
keeps each season in its own file.

### Manual full-season generation

Use the full-season mode when intentionally rebuilding one or more seasons:

```bash
node scripts/regenerate-season-matchups.mjs
node scripts/regenerate-season-matchups.mjs 2025 2026
```

The first command regenerates every discovered season. Passing years limits the
run to those seasons. Full-season generation fetches only weeks 1 through that
season's configured final playoff week (`playoffEnd`); it never saves stray
Sleeper weeks beyond the BFA season format.

The browser Admin page at `/admin/generate-season-matchups` remains a manual
full-season generator. It displays the generated JSON for copying into GitHub;
it does not write repository files itself. It uses fresh Sleeper matchup
responses and merges the existing snapshot so manual scores are not lost.

### Scheduled and manual single-week generation

The GitHub Actions workflow is located at
`.github/workflows/sync-season-matchups.yml` and is named
**Sync season matchup files**. It runs every Monday at 09:20 UTC, after the BFA
fantasy week closes at 2:59 AM Eastern. The scheduled run executes:

```bash
node scripts/regenerate-season-matchups.mjs --current-week
```

That mode discovers the BFA league chain from the configured anchor and
selects the newest Sleeper league marked `in_season`. It reads that league's
`settings.leg`, then refreshes only the latest week that has passed the
generator's one-week finalization buffer. It does not rebuild other weeks.
The same sync also runs once when a change to the generator or this workflow
reaches `main`, so the season can catch up immediately after an update.

To manually regenerate one completed week, use:

```bash
node scripts/regenerate-season-matchups.mjs --week 2026 5
```

The same operation is available in the repository's **Actions** tab:
1. Open **Sync season matchup files** and choose **Run workflow**.
2. Select **week** as the operation.
3. Enter the season year (for example, `2026`) and week number (for example,
   `5`).
4. Run the workflow. The job updates only that week's rows in the matching
   season JSON and commits the changed file to `main`.

The other operation choices are **current-week** (the same logic as the
scheduled run) and **full-season**. For full-season mode, enter comma-separated
years to limit the rebuild (for example, `2025,2026`), or leave the years field
blank to regenerate all discovered seasons. A single-week run requires both
the year and week fields; it will fail safely if either is missing.

### Scoring and override handling

Each saved matchup contains selected starter IDs and their matching
`starters_points` values. Player records use these aligned starter arrays for
weekly player scoring.

Team totals use Sleeper's `custom_points` when present. Otherwise, they use
Sleeper's `points`. Starter scores are never added together as a team-score
fallback. If Sleeper provides neither team-level value, the sync leaves the
team total unset.

Any existing `teamAScore` or `teamBScore` value is preserved during a weekly
sync. This protects BFA corrections and historical scores that have already
been saved. New team totals are added only when no saved value exists and
Sleeper provides a team-level total. The generator does not write
`teamAScoreSource`, `teamBScoreSource`, `player_points`, or
`players_points` fields.
