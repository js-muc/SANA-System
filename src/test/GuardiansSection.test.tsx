import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import GuardiansSection from '../components/GuardiansSection';
import { NO_EMAIL_NOTE } from '../lib/guardians';
import { PHONE_ERROR } from '../lib/phone';
import type { Guardian } from '../lib/supabase';

const db = vi.hoisted(() => ({
  rows: [] as object[],
  insert: vi.fn(),
  update: vi.fn(),
  remove: vi.fn(),
  rpc: vi.fn(),
  insertResult: { data: { id: 'new' } as object | null, error: null as object | null },
}));

vi.mock('../lib/supabase', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/supabase')>();
  const done = (value: object) => ({
    eq: () => Promise.resolve(value),
  });
  const table = {
    select: () => ({
      eq: () => ({ order: () => Promise.resolve({ data: db.rows, error: null }) }),
    }),
    insert: (payload: object) => {
      db.insert(payload);
      return { select: () => ({ single: () => Promise.resolve(db.insertResult) }) };
    },
    update: (payload: object) => {
      db.update(payload);
      return done({ error: null });
    },
    delete: () => {
      db.remove();
      return done({ error: null });
    },
  };
  return {
    ...actual,
    supabase: {
      from: () => table,
      rpc: (...args: unknown[]) => {
        db.rpc(...args);
        return Promise.resolve({ error: null });
      },
    },
  };
});

function guardian(overrides: Partial<Guardian> = {}): Guardian {
  return {
    id: 'g1',
    school_id: 'school',
    student_id: 'student',
    name: 'Mary Wanjiku',
    relationship: 'Mother',
    phone: '+254712345678',
    phone_alt: null,
    email: 'mary@example.com',
    can_message: true,
    is_primary: true,
    created_at: '2026-01-01',
    ...overrides,
  };
}

function renderSection(canEdit = true) {
  render(<GuardiansSection studentId="student" schoolId="school" canEdit={canEdit} />);
}

async function openAddForm() {
  renderSection();
  fireEvent.click(await screen.findByRole('button', { name: 'Add guardian' }));
  return screen.getByRole('form', { name: 'Add guardian' });
}

beforeEach(() => {
  db.rows = [];
  db.insert.mockReset();
  db.update.mockReset();
  db.remove.mockReset();
  db.rpc.mockReset();
  db.insertResult = { data: { id: 'new' }, error: null };
});

describe('adding a guardian', () => {
  it('requires a name and phone', async () => {
    const form = await openAddForm();
    fireEvent.click(within(form).getByRole('button', { name: 'Add guardian' }));
    expect(await screen.findByText('Enter the guardian’s name.')).toBeInTheDocument();
    expect(screen.getByText('Enter a phone number.')).toBeInTheDocument();
    expect(screen.getByLabelText(/^Name/)).toHaveAttribute('aria-invalid', 'true');
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('rejects a phone number in the wrong format', async () => {
    const form = await openAddForm();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Mary' } });
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '0812 345 678' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add guardian' }));
    expect(await screen.findByText(PHONE_ERROR)).toBeInTheDocument();
    expect(db.insert).not.toHaveBeenCalled();
  });

  it('saves with no email, normalising the phone, and shows the no-email note', async () => {
    const form = await openAddForm();
    expect(within(form).getByText(NO_EMAIL_NOTE)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Mary' } });
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '0712 345 678' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add guardian' }));

    await waitFor(() => expect(db.insert).toHaveBeenCalledTimes(1));
    expect(db.insert).toHaveBeenCalledWith({
      name: 'Mary',
      relationship: null,
      phone: '+254712345678',
      phone_alt: null,
      email: null,
      can_message: true,
      is_primary: false,
      school_id: 'school',
      student_id: 'student',
    });
    // The first guardian becomes primary, through the function that clears any old one.
    expect(db.rpc).toHaveBeenCalledWith('set_primary_guardian', { p_guardian_id: 'new' });
  });

  it('hides the no-email note once an email is typed', async () => {
    const form = await openAddForm();
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'a@b.co' } });
    expect(within(form).queryByText(NO_EMAIL_NOTE)).not.toBeInTheDocument();
  });

  it('cannot add a third guardian', async () => {
    db.rows = [guardian(), guardian({ id: 'g2', name: 'John Kamau', is_primary: false })];
    renderSection();
    const add = await screen.findByRole('button', { name: 'Add guardian' });
    await screen.findByText('John Kamau');
    expect(add).toBeDisabled();
    expect(screen.getByText(/at most 2 guardians/)).toBeInTheDocument();
  });

  it('shows the database’s reason when it refuses', async () => {
    db.insertResult = {
      data: null,
      error: { code: '23514', message: 'A learner can have at most 2 guardians' },
    };
    const form = await openAddForm();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: 'Mary' } });
    fireEvent.change(screen.getByLabelText(/^Phone/), { target: { value: '0712345678' } });
    fireEvent.click(within(form).getByRole('button', { name: 'Add guardian' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A learner can have at most 2 guardians'
    );
    expect(db.rpc).not.toHaveBeenCalled();
  });
});

describe('existing guardians', () => {
  it('lists them with their details', async () => {
    db.rows = [guardian({ phone_alt: '+254112345678', can_message: false })];
    renderSection();
    expect(await screen.findByText('Mary Wanjiku')).toBeInTheDocument();
    expect(screen.getByText('Primary')).toBeInTheDocument();
    expect(screen.getByText('No messages')).toBeInTheDocument();
    expect(screen.getByText(/\+254 712 345 678/)).toBeInTheDocument();
    expect(screen.getByText(/backup \+254 112 345 678/)).toBeInTheDocument();
  });

  it('makes another guardian primary', async () => {
    db.rows = [guardian(), guardian({ id: 'g2', name: 'John Kamau', is_primary: false })];
    renderSection();
    fireEvent.click(
      await screen.findByRole('button', { name: 'Make John Kamau the primary contact' })
    );
    await waitFor(() =>
      expect(db.rpc).toHaveBeenCalledWith('set_primary_guardian', { p_guardian_id: 'g2' })
    );
  });

  it('edits a guardian', async () => {
    db.rows = [guardian()];
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Edit Mary Wanjiku' }));
    fireEvent.change(screen.getByLabelText('Email'), { target: { value: '' } });
    expect(screen.getByText(NO_EMAIL_NOTE)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(db.update).toHaveBeenCalledTimes(1));
    expect(db.update).toHaveBeenCalledWith(
      expect.objectContaining({ email: null, is_primary: true })
    );
  });

  it('asks before removing a guardian', async () => {
    db.rows = [guardian()];
    renderSection();
    fireEvent.click(await screen.findByRole('button', { name: 'Remove Mary Wanjiku' }));
    expect(db.remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    await waitFor(() => expect(db.remove).toHaveBeenCalledTimes(1));
  });

  it('is read-only for teachers', async () => {
    db.rows = [guardian(), guardian({ id: 'g2', name: 'John Kamau', is_primary: false })];
    renderSection(false);
    expect(await screen.findByText('John Kamau')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
