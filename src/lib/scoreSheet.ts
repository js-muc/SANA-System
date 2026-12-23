// Rules for the score entry grid: one out-of mark per subject column, raw marks
// from 0 up to it, and no lowering the out-of mark below a mark already saved.

import { markError, parseMaxScore } from './marks';

export type SheetSubject = { id: string; name: string };

export type SheetRow = {
  studentId: string;
  studentName: string;
  scores: Record<string, string>; // subjectId → current input value
};

export type SheetEntry = {
  student_id: string;
  subject_id: string;
  score: number;
  max_score: number;
};

export type SheetResult = {
  /** Messages to show; nothing may be saved while there are any. */
  errors: string[];
  /** studentId → subjectId → true for cells with an invalid mark. */
  invalidCells: Record<string, Record<string, boolean>>;
  /** subjectId → true for out-of inputs that are not a number above 0. */
  invalidMaxes: Record<string, boolean>;
  /** The rows to save when there are no errors. */
  entries: SheetEntry[];
};

/**
 * Checks the grid and lists what to save.
 *
 * Every saved mark in a column is written again with the column's out-of mark,
 * including marks whose cell was cleared, so that one subject column always
 * shares one out-of mark.
 */
export function checkScoreSheet(
  subjects: SheetSubject[],
  rows: SheetRow[],
  maxInputs: Record<string, string>,
  saved: Record<string, Record<string, number>>
): SheetResult {
  const errors: string[] = [];
  const invalidCells: SheetResult['invalidCells'] = {};
  const invalidMaxes: SheetResult['invalidMaxes'] = {};
  const entries: SheetEntry[] = [];

  for (const sub of subjects) {
    const max = parseMaxScore(maxInputs[sub.id] ?? '');
    if (max === null) {
      invalidMaxes[sub.id] = true;
      errors.push(`${sub.name}: the "out of" mark must be a number above 0.`);
      continue;
    }

    for (const row of rows) {
      const value = (row.scores[sub.id] ?? '').trim();
      const savedScore = saved[row.studentId]?.[sub.id];
      const markInvalid = () => ((invalidCells[row.studentId] ??= {})[sub.id] = true);

      if (value === '') {
        if (savedScore === undefined) continue;
        if (savedScore > max) {
          markInvalid();
          errors.push(lowerThanSaved(sub.name, max, row.studentName, savedScore));
          continue;
        }
        entries.push(entry(row.studentId, sub.id, savedScore, max));
        continue;
      }

      const error = markError(value, max);
      if (error) {
        markInvalid();
        errors.push(
          savedScore !== undefined && Number(value) === savedScore && savedScore > max
            ? lowerThanSaved(sub.name, max, row.studentName, savedScore)
            : `${row.studentName}, ${sub.name}: ${error}.`
        );
        continue;
      }
      entries.push(entry(row.studentId, sub.id, Number(value), max));
    }
  }

  return { errors, invalidCells, invalidMaxes, entries };
}

function entry(studentId: string, subjectId: string, score: number, max: number): SheetEntry {
  return { student_id: studentId, subject_id: subjectId, score, max_score: max };
}

function lowerThanSaved(subject: string, max: number, student: string, score: number): string {
  return (
    `${subject} can't be out of ${max}: ${student} already has ${score} saved. ` +
    `Change that mark first, or keep ${subject} out of ${score} or more.`
  );
}

// ── One subject column, saved as you type ────────────────────────────────────

export type SavedMark = { score: number; max: number };

export type ColumnRow = {
  studentId: string;
  studentName: string;
  /** What is in the learner's box right now; '' means no mark (absent). */
  value: string;
};

export type SubjectSavePlan = {
  /** Why nothing in the column can be saved right now, or null. */
  blocked: string | null;
  /** studentId → what is wrong with that learner's mark. Never saved. */
  invalid: Record<string, string>;
  /** Rows to upsert: new or changed marks, and saved marks that need the new out-of mark. */
  upserts: SheetEntry[];
  /** Learners whose saved mark was cleared; their score row is deleted. */
  deletes: string[];
};

/**
 * Works out what autosave should write for one subject column, compared with
 * what is already saved.
 *
 * - An empty box saves nothing; if the learner had a saved mark, it is deleted.
 * - A mark that is not a number, below 0 or above the out-of mark is never
 *   saved, but the rest of the column still is.
 * - Every saved mark is kept on the column's out-of mark, so changing it
 *   re-saves the column.
 * - The out-of mark can't go below a saved mark that is still in its box:
 *   while it does, nothing in the column is saved.
 */
export function planSubjectSave(
  subject: SheetSubject,
  rows: ColumnRow[],
  maxInput: string,
  saved: Record<string, SavedMark>
): SubjectSavePlan {
  const plan: SubjectSavePlan = { blocked: null, invalid: {}, upserts: [], deletes: [] };

  const max = parseMaxScore(maxInput);
  if (max === null) {
    plan.blocked = `${subject.name}: the "out of" mark must be a number above 0.`;
    return plan;
  }

  for (const row of rows) {
    const value = row.value.trim();
    const prev = saved[row.studentId];

    if (value === '') {
      if (prev) plan.deletes.push(row.studentId);
      continue;
    }

    const error = markError(value, max);
    if (error) {
      plan.invalid[row.studentId] = error;
      if (prev && prev.score > max) {
        plan.blocked ??= lowerThanSaved(subject.name, max, row.studentName, prev.score);
      } else if (prev && prev.max !== max) {
        // Keep the saved mark on the column's out-of mark until the box is fixed.
        plan.upserts.push(entry(row.studentId, subject.id, prev.score, max));
      }
      continue;
    }

    const score = Number(value);
    if (!prev || prev.score !== score || prev.max !== max) {
      plan.upserts.push(entry(row.studentId, subject.id, score, max));
    }
  }

  if (plan.blocked) {
    plan.upserts = [];
    plan.deletes = [];
  }
  return plan;
}
