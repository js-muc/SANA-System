import { describe, it, expect } from 'vitest';
import { checkScoreSheet, type SheetRow } from '../lib/scoreSheet';

const subjects = [
  { id: 'maths', name: 'Maths' },
  { id: 'cre', name: 'CRE' },
];
const row = (studentName: string, scores: Record<string, string>): SheetRow => ({
  studentId: studentName.toLowerCase(),
  studentName,
  scores,
});
const outOf = { maths: '100', cre: '30' };

describe('checkScoreSheet', () => {
  it('saves raw marks with their column out-of mark (Maths out of 100, CRE out of 30)', () => {
    const result = checkScoreSheet(subjects, [row('Amina', { maths: '95', cre: '27' })], outOf, {});
    expect(result.errors).toEqual([]);
    expect(result.entries).toEqual([
      { student_id: 'amina', subject_id: 'maths', score: 95, max_score: 100 },
      { student_id: 'amina', subject_id: 'cre', score: 27, max_score: 30 },
    ]);
  });

  it('rejects a mark above the subject maximum or below 0', () => {
    const result = checkScoreSheet(
      subjects,
      [row('Amina', { maths: '95', cre: '31' }), row('Brian', { maths: '-2', cre: '' })],
      outOf,
      {}
    );
    expect(result.errors).toEqual([
      'Brian, Maths: -2 is below 0.',
      'Amina, CRE: 31 is above the "out of" mark of 30.',
    ]);
    expect(result.invalidCells).toEqual({ amina: { cre: true }, brian: { maths: true } });
  });

  it('blocks lowering the out-of mark below a saved score', () => {
    const saved = { amina: { cre: 28 } };
    const message =
      "CRE can't be out of 25: Amina already has 28 saved. " +
      'Change that mark first, or keep CRE out of 28 or more.';
    // The saved mark is still in its cell…
    const kept = checkScoreSheet(
      subjects,
      [row('Amina', { cre: '28' })],
      { ...outOf, cre: '25' },
      saved
    );
    expect(kept.errors).toEqual([message]);
    // …or its cell was cleared, which does not delete it.
    const cleared = checkScoreSheet(subjects, [row('Amina', {})], { ...outOf, cre: '25' }, saved);
    expect(cleared.errors).toEqual([message]);
  });

  it('allows lowering the out-of mark when the saved mark is changed to fit', () => {
    const result = checkScoreSheet(
      subjects,
      [row('Amina', { cre: '20' })],
      { ...outOf, cre: '25' },
      { amina: { cre: 28 } }
    );
    expect(result.errors).toEqual([]);
    expect(result.entries).toEqual([
      { student_id: 'amina', subject_id: 'cre', score: 20, max_score: 25 },
    ]);
  });

  it('gives every saved mark in a column the same out-of mark', () => {
    const result = checkScoreSheet(
      subjects,
      [row('Amina', { cre: '20' }), row('Brian', {})],
      { ...outOf, cre: '40' },
      { amina: { cre: 18 }, brian: { cre: 22 } }
    );
    expect(result.entries).toEqual([
      { student_id: 'amina', subject_id: 'cre', score: 20, max_score: 40 },
      { student_id: 'brian', subject_id: 'cre', score: 22, max_score: 40 },
    ]);
  });

  it('rejects an out-of mark that is not above 0', () => {
    const result = checkScoreSheet(
      subjects,
      [row('Amina', { cre: '5' })],
      { ...outOf, cre: '0' },
      {}
    );
    expect(result.errors).toEqual(['CRE: the "out of" mark must be a number above 0.']);
    expect(result.invalidMaxes).toEqual({ cre: true });
    expect(result.entries.some((e) => e.subject_id === 'cre')).toBe(false);
  });
});
