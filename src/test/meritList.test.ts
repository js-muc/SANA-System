import { describe, it, expect } from 'vitest';
import { buildMeritRows, escapeHtml, sharedMaxScore } from '../lib/meritList';
import type { Student, Subject } from '../lib/supabase';

const subj = (id: string): Subject => ({ id, name: id.toUpperCase(), school_id: 's' });
const stu = (id: string): Student => ({
  id,
  name: id,
  class_id: 'c',
  teacher_id: 't',
  school_id: 's',
  parent_email: '',
  created_at: '',
});

const subjects = ['a', 'b', 'c', 'd', 'e'].map(subj);
/** One mark out of 100 (or out of `max`). */
const mark = (score: number, max = 100) => [{ score, max }];
const all = (score: number) => Object.fromEntries(subjects.map((s) => [s.id, mark(score)]));

describe('buildMeritRows', () => {
  it('gives tied students the same position (1, 2, 2, 4)', () => {
    const rows = buildMeritRows(['w', 'x', 'y', 'z'].map(stu), subjects, {
      w: all(90),
      x: all(70),
      y: all(70),
      z: all(50),
    });
    expect(rows.map((r) => [r.student.id, r.position])).toEqual([
      ['w', 1],
      ['x', 2],
      ['y', 2],
      ['z', 4],
    ]);
  });

  it('lists students with no scores last and unranked', () => {
    const rows = buildMeritRows([stu('none'), stu('some')], subjects, { some: all(60) });
    expect(rows.map((r) => [r.student.id, r.position])).toEqual([
      ['some', 1],
      ['none', null],
    ]);
  });

  it('counts missing subjects as 0 so one high score does not top the list', () => {
    const rows = buildMeritRows([stu('one'), stu('full')], subjects, {
      one: { a: mark(90) },
      full: all(85),
    });
    expect(rows[0].student.id).toBe('full');
    expect(rows[0].mean).toBe(85);
    expect(rows[1]).toMatchObject({ mean: 18, incomplete: true, position: 2 });
  });
});

describe('buildMeritRows with different out-of marks', () => {
  const maths = subj('maths');
  const cre = subj('cre');

  it('ranks by the average of subject percentages (Maths out of 100, CRE out of 30)', () => {
    const rows = buildMeritRows([stu('amina'), stu('brian')], [maths, cre], {
      // 80% and 80%
      amina: { maths: mark(80), cre: mark(24, 30) },
      // 90% and 50%: more raw marks in total (105 vs 104), but a lower average
      brian: { maths: mark(90), cre: mark(15, 30) },
    });
    expect(rows.map((r) => [r.student.id, r.mean, r.position])).toEqual([
      ['amina', 80, 1],
      ['brian', 70, 2],
    ]);
  });

  it('keeps raw marks for display and uses percentages for levels', () => {
    const [row] = buildMeritRows([stu('amina')], [maths, cre], {
      amina: { maths: mark(60), cre: mark(27, 30) },
    });
    expect(row.marks).toEqual({ maths: 60, cre: 27 });
    expect(row.percents).toEqual({ maths: 60, cre: 90 });
    // 27 as a percentage would be AE2; 27/30 = 90% is EE1
    expect(row.subLevels).toEqual({ maths: 'ME1', cre: 'EE1' });
    expect(row.totalPoints).toBe(6 + 8);
    expect(row.mean).toBe(75);
  });

  it('rounds the subject percentage to one decimal before the level and mean', () => {
    const [row] = buildMeritRows([stu('amina')], [maths, cre], {
      amina: { maths: mark(70), cre: mark(26, 30) }, // 86.666…%
    });
    expect(row.percents.cre).toBe(86.7);
    expect(row.subLevels.cre).toBe('EE2');
    expect(row.mean).toBe(78.4); // (70 + 86.7) / 2 = 78.35
  });

  it('averages the percentages of several assessments in a subject', () => {
    const [row] = buildMeritRows([stu('amina')], [cre], {
      amina: {
        cre: [
          { score: 15, max: 30 },
          { score: 40, max: 50 },
        ],
      }, // 50% and 80%
    });
    expect(row.percents.cre).toBe(65); // not 55 / 80 = 68.75%
    expect(row.marks.cre).toBe(27.5);
  });

  it('counts a missing subject as 0%', () => {
    const [row] = buildMeritRows([stu('amina')], [maths, cre], {
      amina: { cre: mark(30, 30) },
    });
    expect(row).toMatchObject({ mean: 50, incomplete: true, position: 1 });
  });

  it('gives the same results as before when everything is out of 100', () => {
    const three = [subj('math'), subj('eng'), subj('kis')];
    const rows = buildMeritRows([stu('cal'), stu('ben'), stu('amy')], three, {
      amy: { math: mark(80), eng: mark(70), kis: mark(66) },
      ben: { math: mark(72), eng: mark(72), kis: mark(72) },
      cal: {
        math: [
          { score: 40, max: 100 },
          { score: 51, max: 100 },
        ],
        eng: mark(30),
      },
    });
    expect(
      rows.map((r) => [r.student.id, r.marks, r.subLevels, r.mean, r.totalPoints, r.position])
    ).toEqual([
      ['amy', { math: 80, eng: 70, kis: 66 }, { math: 'EE2', eng: 'ME1', kis: 'ME1' }, 72, 19, 1],
      ['ben', { math: 72, eng: 72, kis: 72 }, { math: 'ME1', eng: 'ME1', kis: 'ME1' }, 72, 18, 2],
      ['cal', { math: 45.5, eng: 30 }, { math: 'ME2', eng: 'AE2' }, 25.2, 8, 3],
    ]);
    // Raw marks and percentages are the same numbers out of 100.
    for (const r of rows) expect(r.percents).toEqual(r.marks);
  });
});

describe('sharedMaxScore', () => {
  it('returns the out-of mark shared by a subject, or null', () => {
    const markMap = {
      a: { cre: mark(20, 30), maths: mark(50) },
      b: { cre: mark(25, 30), maths: mark(40, 50) },
    };
    expect(sharedMaxScore('cre', markMap)).toBe(30);
    expect(sharedMaxScore('maths', markMap)).toBeNull();
    expect(sharedMaxScore('kis', markMap)).toBeNull();
  });
});

describe('escapeHtml', () => {
  it('escapes HTML special characters', () => {
    expect(escapeHtml('<script>alert("x")</script> & \'y\'')).toBe(
      '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;y&#39;'
    );
    expect(escapeHtml(undefined)).toBe('');
  });
});
