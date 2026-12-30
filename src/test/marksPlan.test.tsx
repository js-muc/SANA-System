import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { planSubjectSave, type ColumnRow } from '../lib/scoreSheet';
import { levelTone } from '../lib/riskEngine';
import { typedPercent } from '../lib/marks';
import LevelBadge from '../components/marks/LevelBadge';

const maths = { id: 'math', name: 'Mathematics' };
const row = (studentId: string, value: string): ColumnRow => ({
  studentId,
  studentName: studentId.toUpperCase(),
  value,
});

describe('planSubjectSave', () => {
  it('never saves a mark above the out-of mark, but still saves the valid ones', () => {
    const plan = planSubjectSave(maths, [row('amy', '35'), row('ben', '25')], '30', {});
    expect(plan.blocked).toBeNull();
    expect(plan.invalid).toEqual({ amy: '35 is above the "out of" mark of 30' });
    expect(plan.upserts).toEqual([
      { student_id: 'ben', subject_id: 'math', score: 25, max_score: 30 },
    ]);
  });

  it('never saves negative or non-numeric marks', () => {
    const plan = planSubjectSave(maths, [row('amy', '-1'), row('ben', 'abc')], '30', {});
    expect(Object.keys(plan.invalid).sort()).toEqual(['amy', 'ben']);
    expect(plan.upserts).toEqual([]);
  });

  it('saves nothing for an empty box', () => {
    const plan = planSubjectSave(maths, [row('amy', ''), row('ben', '   ')], '30', {});
    expect(plan).toEqual({ blocked: null, invalid: {}, upserts: [], deletes: [] });
  });

  it('deletes a saved mark when its box is cleared', () => {
    const plan = planSubjectSave(maths, [row('amy', '')], '30', { amy: { score: 20, max: 30 } });
    expect(plan.deletes).toEqual(['amy']);
    expect(plan.upserts).toEqual([]);
  });

  it('only writes marks that changed', () => {
    const plan = planSubjectSave(maths, [row('amy', '20'), row('ben', '21')], '30', {
      amy: { score: 20, max: 30 },
      ben: { score: 18, max: 30 },
    });
    expect(plan.upserts.map((e) => e.student_id)).toEqual(['ben']);
  });

  it('re-saves the column when the out-of mark goes up', () => {
    const plan = planSubjectSave(maths, [row('amy', '20')], '40', { amy: { score: 20, max: 30 } });
    expect(plan.upserts).toEqual([
      { student_id: 'amy', subject_id: 'math', score: 20, max_score: 40 },
    ]);
  });

  it('blocks the whole column when the out-of mark goes below a saved mark', () => {
    const plan = planSubjectSave(maths, [row('amy', '25'), row('ben', '10')], '20', {
      amy: { score: 25, max: 30 },
    });
    expect(plan.blocked).toMatch(/can't be out of 20: AMY already has 25 saved/);
    expect(plan.upserts).toEqual([]);
    expect(plan.deletes).toEqual([]);
  });

  it('allows a lower out-of mark once that saved mark is changed to fit', () => {
    const plan = planSubjectSave(maths, [row('amy', '18')], '20', { amy: { score: 25, max: 30 } });
    expect(plan.blocked).toBeNull();
    expect(plan.upserts).toEqual([
      { student_id: 'amy', subject_id: 'math', score: 18, max_score: 20 },
    ]);
  });

  it('blocks everything when the out-of mark is not a number above 0', () => {
    const plan = planSubjectSave(maths, [row('amy', '5')], '0', {});
    expect(plan.blocked).toMatch(/must be a number above 0/);
    expect(plan.upserts).toEqual([]);
  });
});

describe('typedPercent', () => {
  it('gives the % for valid marks only', () => {
    expect(typedPercent('24', 30)).toBe(80);
    expect(typedPercent('', 30)).toBeNull();
    expect(typedPercent('31', 30)).toBeNull();
    expect(typedPercent('5', null)).toBeNull();
  });
});

describe('level badge', () => {
  it.each([
    [95, 'EE1', 'neutral'],
    [80, 'EE2', 'neutral'],
    [60, 'ME1', 'neutral'],
    [45, 'ME2', 'neutral'],
    [35, 'AE1', 'yellow'],
    [25, 'AE2', 'yellow'],
    [15, 'BE1', 'red'],
    [5, 'BE2', 'red'],
    [0, 'BE2', 'red'],
  ])('%s%% shows %s in %s', (percent, level, tone) => {
    render(<LevelBadge percent={percent} />);
    const badge = screen.getByText(level);
    expect(badge).toHaveAttribute('data-tone', tone);
  });

  it('colours BE red, AE yellow and the rest neutral', () => {
    expect(levelTone('BE1')).toBe('red');
    expect(levelTone('AE2')).toBe('yellow');
    expect(levelTone('ME1')).toBe('neutral');
    expect(levelTone('EE1')).toBe('neutral');
  });
});
