import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { ProtectedRoutes } from '../App';
import * as AuthContext from '../contexts/AuthContext';

const { updateUser, updateProfile, eq } = vi.hoisted(() => ({
  updateUser: vi.fn(),
  updateProfile: vi.fn(),
  eq: vi.fn(),
}));

vi.mock('../contexts/AuthContext', () => ({ useAuth: vi.fn() }));
vi.mock('../components/Layout', () => ({ default: () => <div>App content</div> }));
vi.mock('../lib/supabase', () => ({
  supabase: { auth: { updateUser }, from: () => ({ update: updateProfile }) },
}));

const refreshProfile = vi.fn();

function renderApp(mustChangePassword: boolean) {
  vi.mocked(AuthContext.useAuth).mockReturnValue({
    user: { id: 'u1' },
    profile: {
      id: 'u1',
      name: 'Jane',
      role: 'teacher',
      approval_status: 'approved',
      school_id: 's1',
      must_change_password: mustChangePassword,
      created_at: '',
    },
    loading: false,
    refreshProfile,
    signOut: vi.fn(),
  } as unknown as ReturnType<typeof AuthContext.useAuth>);
  render(
    <MemoryRouter>
      <ProtectedRoutes />
    </MemoryRouter>
  );
}

function submit(password: string, confirm = password) {
  fireEvent.change(screen.getByLabelText('New password'), { target: { value: password } });
  fireEvent.change(screen.getByLabelText('Confirm new password'), { target: { value: confirm } });
  fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
}

describe('first login', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateUser.mockResolvedValue({ error: null });
    updateProfile.mockReturnValue({ eq });
    eq.mockResolvedValue({ error: null });
  });

  it('blocks the app until the temporary password is replaced', () => {
    renderApp(true);
    expect(screen.getByText('Set your password')).toBeInTheDocument();
    expect(screen.queryByText('App content')).not.toBeInTheDocument();
  });

  it('does not interrupt users who already have their own password', () => {
    renderApp(false);
    expect(screen.getByText('App content')).toBeInTheDocument();
  });

  it('saves the password, clears the flag and reloads the profile', async () => {
    renderApp(true);
    submit('my-own-password');
    await waitFor(() => expect(refreshProfile).toHaveBeenCalled());
    expect(updateUser).toHaveBeenCalledWith({ password: 'my-own-password' });
    expect(updateProfile).toHaveBeenCalledWith({ must_change_password: false });
    expect(eq).toHaveBeenCalledWith('id', 'u1');
  });

  it('rejects short or mismatched passwords', () => {
    renderApp(true);
    submit('short');
    expect(screen.getByRole('alert')).toHaveTextContent('at least 8');
    submit('my-own-password', 'different-one');
    expect(screen.getByRole('alert')).toHaveTextContent('do not match');
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('keeps the flag when the password is refused', async () => {
    updateUser.mockResolvedValue({ error: { code: 'same_password', message: 'same' } });
    renderApp(true);
    submit('my-own-password');
    expect(await screen.findByRole('alert')).toHaveTextContent('different from the temporary');
    expect(updateProfile).not.toHaveBeenCalled();
  });

  it('can retry clearing the flag without setting the password twice', async () => {
    eq.mockResolvedValueOnce({ error: { message: 'offline' } });
    renderApp(true);
    submit('my-own-password');
    await screen.findByRole('alert');
    fireEvent.click(screen.getByRole('button', { name: 'Save and continue' }));
    await waitFor(() => expect(refreshProfile).toHaveBeenCalled());
    expect(updateUser).toHaveBeenCalledTimes(1);
  });
});
