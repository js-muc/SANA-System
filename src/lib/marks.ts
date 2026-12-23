// Raw marks and their "out of" mark (scores.max_score).
//
// Teachers enter marks as marked (e.g. 24 out of 30). Every calculation works on
// percentages, and subjects are weighted equally:
//   - a subject's % over several assessments is the average of their percentages;
//   - a learner's % is the average of their subject percentages.
// When everything is out of 100 these give exactly the same numbers as before.

export const DEFAULT_MAX_SCORE = 100;

export type Mark = { score: number; max: number };

/**
 * A raw mark as a percentage of its out-of mark.
 * Rounded to 6 decimals so that a mark out of 100 comes back exactly as entered
 * (57 / 100 × 100 is 56.99999999999999 in floating point).
 */
export function toPercent(score: number, max: number = DEFAULT_MAX_SCORE): number {
  return Math.round((Number(score) / Number(max)) * 100 * 1e6) / 1e6;
}

/** The percentage of a score row; rows saved before max_score existed count as out of 100. */
export function scorePercent(row: { score: number; max_score?: number | null }): number {
  return toPercent(row.score, row.max_score ?? DEFAULT_MAX_SCORE);
}

export const round1 = (n: number) => Math.round(n * 10) / 10;

export function average(values: number[]): number {
  return values.length > 0 ? values.reduce((a, b) => a + b, 0) / values.length : 0;
}

/** Average of the marks' percentages, unrounded. 0 when there are no marks. */
export function averagePercent(marks: Mark[]): number {
  return average(marks.map((m) => toPercent(m.score, m.max)));
}

/**
 * Checks a mark typed into the score form against its subject's out-of mark.
 * Returns what is wrong (e.g. `35 is above the "out of" mark of 30`), or null
 * when the mark is valid.
 * An empty value is not an error.
 */
export function markError(value: string, max: number): string | null {
  const text = value.trim();
  if (text === '') return null;
  const n = Number(text);
  if (!Number.isFinite(n)) return `"${text}" is not a number`;
  if (n < 0) return `${text} is below 0`;
  if (n > max) return `${text} is above the "out of" mark of ${max}`;
  return null;
}

/** Parses an out-of mark typed into the form; null when it is not a number above 0. */
export function parseMaxScore(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/**
 * A single mark for display: "72%" when it is out of 100 (as before), else "24/30".
 */
export function formatMark(row: { score: number; max_score?: number | null }): string {
  const max = Number(row.max_score ?? DEFAULT_MAX_SCORE);
  return max === DEFAULT_MAX_SCORE ? `${row.score}%` : `${row.score}/${max}`;
}

/**
 * The % for a mark typed into a box, or null when the box is empty, the mark
 * is invalid, or the out-of mark itself is not valid.
 */
export function typedPercent(value: string, max: number | null): number | null {
  if (max === null || value.trim() === '' || markError(value, max) !== null) return null;
  return toPercent(Number(value), max);
}
