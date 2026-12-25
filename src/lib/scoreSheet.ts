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
