import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter, Routes, Route } from 'react-router-dom';
import { SuperAdminRoute, PublicRoute } from '../App';
import * as AuthContext from '../contexts/AuthContext';

// Mock the AuthContext
vi.mock('../contexts/AuthContext', () => ({
  useAuth: vi.fn(),
}));

describe('Route Guards', () => {
  it('SuperAdminRoute should NOT render children if profile is null (Security Fix)', () => {
    // Arrange: Set auth state to have a user, but NO profile
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      user: { id: '123' } as any,
      profile: null,
      loading: false,
      isPasswordRecovery: false,
      session: null,
      school: null,
      signIn: vi.fn(),
      signOut: vi.fn(),
      refreshProfile: vi.fn(),
      signOutIdle: vi.fn(),
      idleSignedOut: false,
      resetPasswordForEmail: vi.fn(),
      updatePassword: vi.fn(),
      clearPasswordRecovery: vi.fn(),
    });

    // Act: Render the SuperAdminRoute with a fake child
    render(
      <MemoryRouter>
        <SuperAdminRoute>
          <div>Super Admin Dashboard</div>
        </SuperAdminRoute>
      </MemoryRouter>
    );

    // Assert: The child should NOT be in the document
    // Currently, the buggy code WILL render it, so this test will fail.
    expect(screen.queryByText('Super Admin Dashboard')).not.toBeInTheDocument();
  });
});

describe('PublicRoute', () => {
  const baseAuth = {
    session: null,
    school: null,
    isPasswordRecovery: false,
    signIn: vi.fn(),
    refreshProfile: vi.fn(),
    signOut: vi.fn(),
    signOutIdle: vi.fn(),
    idleSignedOut: false,
    resetPasswordForEmail: vi.fn(),
    updatePassword: vi.fn(),
    clearPasswordRecovery: vi.fn(),
  };

  it('renders login (no redirect loop) when user exists but profile has not loaded', () => {
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      ...baseAuth,
      user: { id: '123' } as any,
      profile: null,
      loading: false,
    });
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<PublicRoute><div>Login Page</div></PublicRoute>} />
          <Route path="/" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('Login Page')).toBeInTheDocument();
    expect(screen.queryByText('Dashboard')).not.toBeInTheDocument();
  });

  it('redirects to / when user and profile are both present', () => {
    vi.mocked(AuthContext.useAuth).mockReturnValue({
      ...baseAuth,
      user: { id: '123' } as any,
      profile: { id: '123', role: 'admin' } as any,
      loading: false,
    });
    render(
      <MemoryRouter initialEntries={['/login']}>
        <Routes>
          <Route path="/login" element={<PublicRoute><div>Login Page</div></PublicRoute>} />
          <Route path="/" element={<div>Dashboard</div>} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('Dashboard')).toBeInTheDocument();
    expect(screen.queryByText('Login Page')).not.toBeInTheDocument();
  });
});
