import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Login from '../pages/Login';
import ForgotPassword from '../pages/ForgotPassword';
import ResetPassword from '../pages/ResetPassword';
import * as AuthContext from '../contexts/AuthContext';

vi.mock('../contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: vi.fn(() => ({
      select: vi.fn(() => ({
        order: vi.fn().mockResolvedValue({ data: [], error: null }),
      })),
    })),
  },
}));

function mockAuth(overrides: Partial<ReturnType<typeof AuthContext.useAuth>> = {}) {
  const defaults: ReturnType<typeof AuthContext.useAuth> = {
    user: null,
    session: null,
    profile: null,
    school: null,
    loading: false,
    isPasswordRecovery: false,
    signIn: vi.fn().mockResolvedValue({ error: null }),
    signUp: vi.fn().mockResolvedValue({ error: null }),
    signOut: vi.fn().mockResolvedValue(undefined),
    resetPasswordForEmail: vi.fn().mockResolvedValue({ error: null }),
    updatePassword: vi.fn().mockResolvedValue({ error: null }),
    clearPasswordRecovery: vi.fn(),
  };
  const value = { ...defaults, ...overrides };
  vi.mocked(AuthContext.useAuth).mockReturnValue(value);
  return value;
}

describe('Password Recovery Flow', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('shows Forgot password link on Login in Sign In mode and hides it in Create Account mode', () => {
    mockAuth();
    render(
      <MemoryRouter>
        <Login />
      </MemoryRouter>
    );

    const forgotLink = screen.getByRole('link', { name: /forgot password\?/i });
    expect(forgotLink).toHaveAttribute('href', '/forgot-password');

    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(screen.queryByRole('link', { name: /forgot password\?/i })).not.toBeInTheDocument();
  });

  it('submits email on ForgotPassword and shows confirmation', async () => {
    const auth = mockAuth();
    render(
      <MemoryRouter>
        <ForgotPassword />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'teacher@school.ac.ke' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    await waitFor(() => {
      expect(auth.resetPasswordForEmail).toHaveBeenCalledWith('teacher@school.ac.ke');
    });
    expect(screen.getByText(/check your email/i)).toBeInTheDocument();
    expect(screen.getByText('teacher@school.ac.ke')).toBeInTheDocument();
  });

  it('displays error on ForgotPassword when resetPasswordForEmail fails', async () => {
    mockAuth({
      resetPasswordForEmail: vi.fn().mockResolvedValue({ error: 'Rate limit exceeded' }),
    });
    render(
      <MemoryRouter>
        <ForgotPassword />
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'teacher@school.ac.ke' },
    });
    fireEvent.click(screen.getByRole('button', { name: /send reset link/i }));

    expect(await screen.findByText('Rate limit exceeded')).toBeInTheDocument();
  });

  it('shows invalid/expired link state on ResetPassword without a recovery session', () => {
    mockAuth({ loading: false, session: null, isPasswordRecovery: false });
    render(
      <MemoryRouter>
        <ResetPassword />
      </MemoryRouter>
    );

    expect(screen.getByText(/invalid or expired link/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /request new reset link/i })).toHaveAttribute(
      'href',
      '/forgot-password'
    );
  });

  it('validates password match and updates password on ResetPassword', async () => {
    const auth = mockAuth({ isPasswordRecovery: true });
    render(
      <MemoryRouter>
        <ResetPassword />
      </MemoryRouter>
    );

    const newPasswordInput = screen.getByLabelText(/^new password$/i);
    const confirmInput = screen.getByLabelText(/^confirm new password$/i);

    fireEvent.change(newPasswordInput, { target: { value: 'newpass123' } });
    fireEvent.change(confirmInput, { target: { value: 'different123' } });
    fireEvent.click(screen.getByRole('button', { name: /update password/i }));

    expect(screen.getByText(/passwords do not match/i)).toBeInTheDocument();
    expect(auth.updatePassword).not.toHaveBeenCalled();

    fireEvent.change(confirmInput, { target: { value: 'newpass123' } });
    fireEvent.click(screen.getByRole('button', { name: /update password/i }));

    await waitFor(() => {
      expect(auth.updatePassword).toHaveBeenCalledWith('newpass123');
    });
    expect(screen.getByText(/password updated/i)).toBeInTheDocument();
  });
});
