export const TERMS = ['Term 1', 'Term 2', 'Term 3'];

export const CURRENT_YEAR = new Date().getFullYear();

/** Previous, current and next academic year, for year selectors. */
export function yearOptions(): number[] {
  return [CURRENT_YEAR - 1, CURRENT_YEAR, CURRENT_YEAR + 1];
}
