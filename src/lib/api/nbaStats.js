// Browser-side access to aggregated NBA season box-score totals.
// This source is an independent community API, not an official NBA or Sleeper feed.
// Keep requests batched and cached; if the provider is unavailable the Scoring Lab
// reports the failure instead of silently substituting BFA fantasy-point totals.
import { fetchWithCache } from './cache.js';

const BASE_URL = 'https://api.server.nbaapi.com/api';
const CACHE_12_HOURS = 12 * 60 * 60 * 1000;
const PAGE_SIZE = 1000;

export async function getNbaPlayerTotals(season) {
  const year = Number(season);
  if (!Number.isInteger(year) || year < 1947) {
    throw new Error('A valid NBA season ending year is required.');
  }

  const firstUrl = BASE_URL + '/playertotals?season=' + year + '&pageSize=' + PAGE_SIZE + '&page=1';
  const first = await fetchWithCache(firstUrl, {}, CACHE_12_HOURS);
  if (!first || !Array.isArray(first.data)) {
    throw new Error('The NBA statistics provider returned an unexpected response.');
  }

  const pages = Math.max(1, Number(first.pagination?.pages) || 1);
  const rows = [...first.data];

  for (let page = 2; page <= pages; page += 1) {
    const url = BASE_URL + '/playertotals?season=' + year + '&pageSize=' + PAGE_SIZE + '&page=' + page;
    const payload = await fetchWithCache(url, {}, CACHE_12_HOURS);
    if (!payload || !Array.isArray(payload.data)) {
      throw new Error('The NBA statistics provider returned an incomplete page (' + page + ').');
    }
    rows.push(...payload.data);
  }

  // Regular-season rows only. The provider stores postseason rows in the same
  // endpoint and marks them with isPlayoff=true.
  return rows.filter((row) => row && row.isPlayoff === false);
}
