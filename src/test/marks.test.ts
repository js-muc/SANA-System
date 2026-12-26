import { describe, it, expect } from 'vitest';
import { formatMark, markError, parseMaxScore, toPercent } from '../lib/marks';

describe('toPercent', () => {
  it('returns a mark out of 100 exactly as entered', () => {
    for (let tenths = 0; tenths <= 1000; tenths++) {
      const score = tenths / 10;
      expect(toPercent(score, 100)).toBe(score);
    }
  });

  it('converts other out-of marks', () => {
    expect(toPercent(24, 30)).toBe(80);
    expect(toPercent(15, 50)).toBe(30);
    expect(toPercent(20, 30)).toBe(66.666667);
  });
});

describe('markError', () => {
  it.each([
    ['', null],
    ['0', null],
    ['30', null],
    ['29.5', null],
    ['31', '31 is above the "out of" mark of 30'],
    ['-1', '-1 is below 0'],
  ])('checks %j out of 30', (value, error) => {
    expect(markError(value, 30)).toBe(error);
  });
});

describe('parseMaxScore', () => {
  it.each([
    ['30', 30],
    ['100', 100],
    ['0', null],
    ['-5', null],
    ['', null],
  ])('reads %j', (value, max) => {
    expect(parseMaxScore(value)).toBe(max);
  });
});

describe('formatMark', () => {
  it('shows marks out of 100 as before, others as raw/max', () => {
    expect(formatMark({ score: 72, max_score: 100 })).toBe('72%');
    expect(formatMark({ score: 72 })).toBe('72%');
    expect(formatMark({ score: 24, max_score: 30 })).toBe('24/30');
  });
});
