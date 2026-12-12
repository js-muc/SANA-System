import type { Student, Subject } from './supabase';
import { getSubLevelInfo, type CBCSubLevel } from './riskEngine';

export type MeritRow = {
  student: Student;
  scores: Record<string, number>; // subjectId → score
  subLevels: Record<string, CBCSubLevel>; // subjectId → sub-level
  mean: number;
  totalPoints: number;
  /** null when the student has no scores at all (shown unranked). */
  position: number | null;
  /** true when some, but not all, subjects have a score. */
  incomplete: boolean;
};

const round1 = (n: number) => Math.round(n * 10) / 10;

/**
 * Build ranked merit-list rows.
 *
 * - The mean is the sum of entered scores ÷ the number of subjects for the
 *   level, so a missing subject counts as 0.
 * - Ties (same mean and total points) share a position: 1, 2, 2, 4.
 * - Students with no scores at all are put last with position null.
 */
export function buildMeritRows(
  students: Student[],
  subjects: Subject[],
  scoreMap: Record<string, Record<string, number>>
): MeritRow[] {
  const built: MeritRow[] = students.map((student) => {
    const scores: Record<string, number> = {};
    const subLevels: Record<string, CBCSubLevel> = {};
    let sum = 0;
    let totalPoints = 0;

    for (const sub of subjects) {
      const score = scoreMap[student.id]?.[sub.id];
      if (score === undefined) continue;
      const info = getSubLevelInfo(score);
      scores[sub.id] = score;
      subLevels[sub.id] = info.subLevel;
      sum += score;
      totalPoints += info.points;
    }

    const entered = Object.keys(scores).length;
    return {
      student,
      scores,
      subLevels,
      mean: subjects.length > 0 ? round1(sum / subjects.length) : 0,
      totalPoints,
      position: null as number | null,
      incomplete: entered > 0 && entered < subjects.length,
    };
  });

  const hasScores = (r: MeritRow) => Object.keys(r.scores).length > 0;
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
