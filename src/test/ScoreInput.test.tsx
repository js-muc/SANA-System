import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ScoreInput from '../pages/ScoreInput';
import { AUTOSAVE_DELAY_MS } from '../hooks/useMarksSheet';

// ── A small fake of the Supabase query builder ───────────────────────────────

const h = vi.hoisted(() => {
  const state = {
    tables: {} as Record<string, unknown[]>,
    upserts: [] as { table: string; rows: Record<string, unknown>[] }[],
    deletes: [] as { table: string; filters: [string, string, unknown][] }[],
  };
  function builder(table: string) {
    let op: 'select' | 'delete' = 'select';
    const filters: [string, string, unknown][] = [];
    const b: Record<string, unknown> = {
      select: () => b,
      order: () => b,
      single: () => b,
      eq: (col: string, v: unknown) => (filters.push(['eq', col, v]), b),
      in: (col: string, v: unknown) => (filters.push(['in', col, v]), b),
      delete: () => ((op = 'delete'), b),
      insert: () => b,
      update: () => b,
      upsert: (rows: Record<string, unknown>[]) => {
        state.upserts.push({ table, rows });
        return Promise.resolve({ error: null });
      },
      then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) => {
        if (op === 'delete') {
          state.deletes.push({ table, filters });
          return Promise.resolve({ error: null }).then(resolve, reject);
        }
        return Promise.resolve({ data: state.tables[table] ?? [], error: null }).then(
          resolve,
          reject
        );
      },
    };
    return b;
  }
  return { state, builder };
});

vi.mock('../lib/supabase', () => ({ supabase: { from: (t: string) => h.builder(t) } }));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({
    user: { id: 't1' },
    profile: { id: 't1', role: 'teacher', school_id: 's1' },
  }),
}));

function setPhone(isPhone: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: isPhone,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
}

// Generous timeouts: the suite runs beside slow database tests.
const SLOW = { timeout: 5000 };
const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));
const upsertedRows = () => h.state.upserts.flatMap((u) => u.rows);

beforeEach(() => {
  h.state.upserts = [];
  h.state.deletes = [];
  h.state.tables = {
    classes: [{ id: 'c1', name: 'Grade 4 East', level_id: 'l1', teacher_id: 't1' }],
    level_subjects: [{ subject: { id: 'math', name: 'Mathematics' } }],
    students: [
      { id: 'amy', name: 'Amy Wanjiru' },
      { id: 'ben', name: 'Ben Otieno' },
      { id: 'cara', name: 'Cara Njeri' },
    ],
    // Cara already has 20 out of 30, so the out-of box loads as 30.
    scores: [{ student_id: 'cara', score: 20, max_score: 30 }],
  };
});

afterEach(() => {
  // @ts-expect-error reset between tests
  delete window.matchMedia;
});

async function renderLaptop() {
  setPhone(false);
  render(<ScoreInput />);
  return screen.findByLabelText('Score for Amy Wanjiru, out of 30', {}, SLOW);
}

describe('marks grid on a laptop', () => {
  it('shows a mark above the out-of mark as not saved and never sends it', async () => {
    const amy = await renderLaptop();
    fireEvent.change(amy, { target: { value: '35' } });
    fireEvent.change(screen.getByLabelText('Score for Ben Otieno, out of 30'), {
      target: { value: '25' },
    });

    expect(amy).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/Not saved: 35 is above the "out of" mark of 30/)).toBeInTheDocument();

    await waitFor(() => expect(screen.getByText('All changes saved')).toBeInTheDocument(), SLOW);
    const rows = upsertedRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      student_id: 'ben',
      subject_id: 'math',
      score: 25,
      max_score: 30,
      term: 'Term 1',
      assessment: 'Assessment 1',
      teacher_id: 't1',
    });
    expect(rows.some((r) => r.student_id === 'amy')).toBe(false);
  });

  it('saves nothing for an empty box', async () => {
    const amy = await renderLaptop();
    fireEvent.change(amy, { target: { value: '5' } });
    fireEvent.change(amy, { target: { value: '' } });
    await wait(AUTOSAVE_DELAY_MS + 200);
    expect(h.state.upserts).toEqual([]);
    expect(h.state.deletes).toEqual([]);
  });

  it('deletes a saved mark when its box is cleared', async () => {
    await renderLaptop();
    const cara = screen.getByLabelText('Score for Cara Njeri, out of 30');
    expect(cara).toHaveValue('20');
    fireEvent.change(cara, { target: { value: '' } });
    await waitFor(() => expect(h.state.deletes).toHaveLength(1), SLOW);
    expect(h.state.deletes[0].filters).toContainEqual(['in', 'student_id', ['cara']]);
    expect(h.state.upserts).toEqual([]);
  });

  it('moves to the next learner on Enter and ArrowDown, and back on ArrowUp', async () => {
    const amy = await renderLaptop();
    const ben = screen.getByLabelText('Score for Ben Otieno, out of 30');
    const cara = screen.getByLabelText('Score for Cara Njeri, out of 30');

    amy.focus();
    fireEvent.keyDown(amy, { key: 'Enter' });
    expect(document.activeElement).toBe(ben);
    fireEvent.keyDown(ben, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(cara);
    fireEvent.keyDown(cara, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(ben);
  });

  it('shows the %, level badge and summary cards', async () => {
    const amy = await renderLaptop();
    fireEvent.change(amy, { target: { value: '3' } }); // 10% → BE2
    expect(screen.getByText('10%')).toBeInTheDocument();
    expect(screen.getByText('BE2')).toHaveAttribute('data-tone', 'red');
    expect(screen.getByText('2 of 3')).toBeInTheDocument(); // Amy + Cara
    expect(screen.getByText('Below expectation').nextSibling).toHaveTextContent('1');
  });

  it('blocks saving when the out-of mark goes below a saved mark', async () => {
    await renderLaptop();
    fireEvent.change(screen.getByLabelText('Out of'), { target: { value: '15' } });
    expect(
      await screen.findByText(
        /Mathematics can't be out of 15: Cara Njeri already has 20 saved/,
        {},
        SLOW
      )
    ).toBeInTheDocument();
    await wait(AUTOSAVE_DELAY_MS + 200);
    expect(h.state.upserts).toEqual([]);
  });
});

describe('marks entry on a phone', () => {
  async function renderPhone() {
    setPhone(true);
    render(<ScoreInput />);
    await screen.findByText('Learner 1 of 3', {}, SLOW);
  }

  it('Next saves the mark and moves to the next learner', async () => {
    await renderPhone();
    expect(screen.getByTestId('phone-learner-name')).toHaveTextContent('Amy Wanjiru');

    fireEvent.click(screen.getByRole('button', { name: '2' }));
    fireEvent.click(screen.getByRole('button', { name: '4' }));
    expect(screen.getByLabelText('Mark for Amy Wanjiru')).toHaveTextContent('24 / 30');
    expect(screen.getByText('80%')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(screen.getByText('Learner 2 of 3')).toBeInTheDocument();
    expect(screen.getByTestId('phone-learner-name')).toHaveTextContent('Ben Otieno');
    await waitFor(() => expect(upsertedRows()).toHaveLength(1), SLOW);
    expect(upsertedRows()[0]).toMatchObject({ student_id: 'amy', score: 24, max_score: 30 });
  });

  it('disables Next while the mark is above the out-of mark', async () => {
    await renderPhone();
    fireEvent.click(screen.getByRole('button', { name: '3' }));
    fireEvent.click(screen.getByRole('button', { name: '5' }));
    expect(screen.getByText(/Not saved: 35 is above/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', { name: 'Delete last digit' }));
    expect(screen.getByRole('button', { name: 'Next' })).toBeEnabled();
  });

  it('the skip arrow moves on without saving', async () => {
    await renderPhone();
    fireEvent.click(screen.getByRole('button', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip to next learner without saving' }));
    expect(screen.getByTestId('phone-learner-name')).toHaveTextContent('Ben Otieno');
    await wait(AUTOSAVE_DELAY_MS + 200);
    expect(h.state.upserts).toEqual([]);
  });
});
