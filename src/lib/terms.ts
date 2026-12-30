export const TERMS = ['Term 1', 'Term 2', 'Term 3'];

/** scores.year is a text column in the database (e.g. '2026'). */
export const CURRENT_YEAR = new Date().getFullYear().toString();

/** Assessments a teacher can enter marks for (scores.assessment). */
export const ASSESSMENTS = ['Assessment 1', 'Assessment 2', 'Assessment 3'];

/** Default value of scores.assessment; marks saved before #34 are all this one. */
export const DEFAULT_ASSESSMENT = ASSESSMENTS[0];

/** Previous, current and next academic year, for year selectors. */
export function yearOptions(): string[] {
  const y = Number(CURRENT_YEAR);
  return [y - 1, y, y + 1].map(String);
}
