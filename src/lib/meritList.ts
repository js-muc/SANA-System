import type { Student, Subject } from './supabase';
import { getSubLevelInfo, type CBCSubLevel } from './riskEngine';
import { average, averagePercent, round1, type Mark } from './marks';

export type MeritRow = {
  student: Student;
  /** subjectId → the raw mark (averaged when the term has several assessments). */
  marks: Record<string, number>;
  /** subjectId → the subject percentage, used for levels, means and ranking. */
  percents: Record<string, number>;
  subLevels: Record<string, CBCSubLevel>; // subjectId → sub-level
  /** The learner's percentage: the average of their subject percentages. */
  mean: number;
  totalPoints: number;
  /** null when the student has no scores at all (shown unranked). */
  position: number | null;
  /** true when some, but not all, subjects have a score. */
  incomplete: boolean;
};

/**
 * Build ranked merit-list rows from each learner's marks per subject.
 *
 * - A subject's percentage is the average of its assessments' percentages.
 * - The mean is the average of the subject percentages over all the level's
 *   subjects, so subjects count equally and a missing subject counts as 0%.
 * - Ties (same mean and total points) share a position: 1, 2, 2, 4.
 * - Students with no scores at all are put last with position null.
 */
export function buildMeritRows(
  students: Student[],
  subjects: Subject[],
  markMap: Record<string, Record<string, Mark[]>>
): MeritRow[] {
  const built: MeritRow[] = students.map((student) => {
    const marks: Record<string, number> = {};
    const percents: Record<string, number> = {};
    const subLevels: Record<string, CBCSubLevel> = {};
    let sum = 0;
    let totalPoints = 0;

    for (const sub of subjects) {
      const subjectMarks = markMap[student.id]?.[sub.id];
      if (!subjectMarks?.length) continue;
      const percent = round1(averagePercent(subjectMarks));
      const info = getSubLevelInfo(percent);
      marks[sub.id] = round1(average(subjectMarks.map((m) => Number(m.score))));
      percents[sub.id] = percent;
      subLevels[sub.id] = info.subLevel;
      sum += percent;
      totalPoints += info.points;
    }

    const entered = Object.keys(percents).length;
    return {
      student,
      marks,
      percents,
      subLevels,
      mean: subjects.length > 0 ? round1(sum / subjects.length) : 0,
      totalPoints,
      position: null as number | null,
      incomplete: entered > 0 && entered < subjects.length,
    };
  });

  const hasScores = (r: MeritRow) => Object.keys(r.percents).length > 0;
  const ranked = built
    .filter(hasScores)
    .sort((a, b) => b.mean - a.mean || b.totalPoints - a.totalPoints);

  ranked.forEach((r, i) => {
    const prev = ranked[i - 1];
    const tied = prev && prev.mean === r.mean && prev.totalPoints === r.totalPoints;
    r.position = tied ? prev.position : i + 1;
  });

  return [...ranked, ...built.filter((r) => !hasScores(r))];
}

/**
 * The out-of mark shared by every mark of a subject, for the column header.
 * null when the subject has no marks yet or its marks have different maximums;
 * the page then shows percentages for that subject instead of raw marks.
 */
export function sharedMaxScore(
  subjectId: string,
  markMap: Record<string, Record<string, Mark[]>>
): number | null {
  const maxes = new Set<number>();
  for (const bySubject of Object.values(markMap)) {
    for (const m of bySubject[subjectId] ?? []) maxes.add(Number(m.max));
  }
  return maxes.size === 1 ? [...maxes][0] : null;
}

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
}
