import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { FunctionsHttpError } from '@supabase/supabase-js';
import AdminTeachers from '../pages/admin/AdminTeachers';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@supabase/supabase-js', () => ({
  FunctionsHttpError: class extends Error {
    constructor(public context: Response) {
      super('non-2xx');
    }
  },
}));
vi.mock('../contexts/AuthContext', () => ({
  useAuth: () => ({ profile: { school_id: 's1' } }),
}));
vi.mock('../lib/supabase', () => {
  const query = {
    select: () => query,
    eq: () => query,
    order: () => query,
    then: (resolve: (r: object) => void) => resolve({ data: [], error: null }),
  };
  return { supabase: { from: () => query, functions: { invoke } } };
});

async function submitTeacher() {
  render(
    <MemoryRouter>
      <AdminTeachers />
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole('button', { name: 'Add teacher' }));
  fireEvent.change(screen.getByLabelText('Full name'), { target: { value: 'Jane' } });
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'jane@school.ke' } });
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

beforeEach(() => invoke.mockReset());

it('shows the temporary password and lists the new teacher', async () => {
  invoke.mockResolvedValue({
    data: {
      profile: { id: 't1', name: 'Jane', role: 'teacher' },
      email: 'jane@school.ke',
      delivery: 'temporary_password',
      temporaryPassword: 'ABCD-EFGH-JKLM',
    },
    error: null,
  });
  await submitTeacher();
  expect(await screen.findByText('ABCD-EFGH-JKLM')).toBeInTheDocument();
  expect(screen.getByText('Jane')).toBeInTheDocument();
  expect(invoke).toHaveBeenCalledWith('create-account', {
    body: { name: 'Jane', email: 'jane@school.ke', role: 'teacher', schoolId: 's1' },
  });
});

it('shows the server’s reason when creation fails', async () => {
  const response = new Response(JSON.stringify({ error: 'Email already exists.' }), {
    status: 409,
  });
  invoke.mockResolvedValue({ data: null, error: new FunctionsHttpError(response) });
  await submitTeacher();
  expect(await screen.findByRole('alert')).toHaveTextContent('Email already exists.');
});
