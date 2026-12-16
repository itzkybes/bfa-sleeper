// src/lib/compute/streaks.js
//
// Tiny pure helper for streak math. Lives by itself so it's easy to find
// and easy to unit-test.

/**
 * Compute the longest winning and losing streaks. Results may be legacy
 * strings or { week, result } entries. A missing week always breaks a streak.
 */
export function computeStreaks(resultsArray) {
  let maxW = 0;
  let maxL = 0;
  let curW = 0;
  let curL = 0;
  let previousWeek = null;
  if (!Array.isArray(resultsArray)) return { maxW, maxL };

  for (const item of resultsArray) {
    const week = item && typeof item === 'object' ? Number(item.week) : null;
    const result = item && typeof item === 'object' ? item.result : item;
    if (week != null && Number.isFinite(week) && previousWeek != null && week !== previousWeek + 1) {
      curW = 0;
      curL = 0;
    }
    if (week != null && Number.isFinite(week)) previousWeek = week;

    if (result === 'W') {
      curW += 1;
      curL = 0;
      maxW = Math.max(maxW, curW);
    } else if (result === 'L') {
      curL += 1;
      curW = 0;
      maxL = Math.max(maxL, curL);
    } else {
      curW = 0;
      curL = 0;
    }
  }
  return { maxW, maxL };
}
