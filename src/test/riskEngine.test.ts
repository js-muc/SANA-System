import { describe, it, expect } from 'vitest';
import { analyzeStudent, getSubLevelInfo } from '../lib/riskEngine';
import type { Score } from '../lib/supabase';

let n = 0;
/** A score row; created in call order so trends follow the order of the marks. */
function score(subject: string, value: number, max = 100): Score {
  n += 1;
  return {
    id: `${n}`,
    student_id: 'amina',
    subject_id: subject,
    score: value,
    max_score: max,
    term: 'Term 1',
    year: '2026',
    assessment: 'Assessment 1',
    teacher_id: 't',
    school_id: 's',
    created_at: new Date(2026, 0, n).toISOString(),
    subject: { id: subject, name: subject === 'cre' ? 'CRE' : 'Maths', school_id: 's' },
  };
}

describe('getSubLevelInfo', () => {
  it.each([
    [100, 'EE1'],
    [90, 'EE1'],
    [89, 'EE2'],
    [75, 'EE2'],
    [74, 'ME1'],
    [58, 'ME1'],
    [41, 'ME2'],
    [31, 'AE1'],
    [21, 'AE2'],
    [11, 'BE1'],
    [1, 'BE2'],
    [0, 'BE2'],
  ])('keeps whole-number percentages as before: %s → %s', (percent, subLevel) => {
    expect(getSubLevelInfo(percent).subLevel).toBe(subLevel);
  });

  it.each([
    [89.5, 'EE2'],
    [82.35, 'EE2'], // 28 out of 34
    [74.9, 'ME1'],
    [57.5, 'ME2'],
    [40.5, 'AE1'],
    [10.5, 'BE2'],
    [0.5, 'BE2'],
  ])('puts a percentage between the old ranges in the lower band: %s → %s', (p, subLevel) => {
    expect(getSubLevelInfo(p).subLevel).toBe(subLevel);
  });
});

describe('analyzeStudent with different out-of marks', () => {
  it('uses percentages for subject averages, levels and the overall average', () => {
    // Maths out of 100, CRE out of 30
    const risk = analyzeStudent('amina', [score('maths', 60), score('cre', 27, 30)]);
    const cre = risk.subjectPerformances.find((s) => s.subjectId === 'cre')!;
    expect(cre).toMatchObject({ average: 90, cbcSubLevel: 'EE1', points: 8 });
    expect(risk).toMatchObject({
      overallAverage: 75,
      cbcSubLevel: 'EE2',
      totalPoints: 6 + 8,
      riskLevel: 'safe',
    });
  });

  it('does not mark a learner at risk for a high raw mark on a short test', () => {
    // 27 would look like a failing mark out of 100
    const risk = analyzeStudent('amina', [score('maths', 70), score('cre', 27, 30)]);
    expect(risk.riskLevel).toBe('safe');
  });

  it('flags a low percentage even when the raw mark looks fine', () => {
    const risk = analyzeStudent('amina', [score('maths', 45, 150), score('cre', 9, 30)]);
    expect(risk.overallAverage).toBe(30);
    expect(risk.riskLevel).toBe('critical');
  });

  it('averages the percentages of several assessments and finds the trend from them', () => {
    // 66.7% then 80%: raw marks rise by 4, the percentage by 13.3
    const risk = analyzeStudent('amina', [score('cre', 20, 30), score('cre', 24, 30)]);
    expect(risk.subjectPerformances[0]).toMatchObject({ average: 73.3, trend: 'improving' });
  });

  it('gives the same results as before when everything is out of 100', () => {
    const rows = [score('maths', 70), score('maths', 80), score('cre', 66)];
    const risk = analyzeStudent('amina', rows);
    expect(risk).toMatchObject({
      overallAverage: 72,
      totalPoints: 13,
      riskLevel: 'safe',
      cbcLevel: 'ME',
      cbcSubLevel: 'ME1',
      reasons: ['Performance within acceptable range'],
    });
    expect(
      risk.subjectPerformances.map((s) => [s.subjectId, s.scores, s.average, s.trend])
    ).toEqual([
      ['maths', [70, 80], 75, 'improving'],
      ['cre', [66], 66, 'stable'],
    ]);
    // Rows saved before max_score existed count as out of 100.
    const legacy = rows.map((row) => {
      const copy: Partial<Score> = { ...row };
      delete copy.max_score;
      return copy as Score;
    });
    expect(analyzeStudent('amina', legacy)).toEqual(risk);
  });
});
