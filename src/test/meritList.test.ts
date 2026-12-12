import { describe, it, expect } from 'vitest';
import { buildMeritRows, escapeHtml } from '../lib/meritList';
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
const all = (score: number) => Object.fromEntries(subjects.map((s) => [s.id, score]));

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
      one: { a: 90 },
      full: all(85),
    });
    expect(rows[0].student.id).toBe('full');
    expect(rows[0].mean).toBe(85);
    expect(rows[1]).toMatchObject({ mean: 18, incomplete: true, position: 2 });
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
