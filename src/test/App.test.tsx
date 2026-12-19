import { render, screen } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import { SuperAdminRoute } from '../App';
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
      signUp: vi.fn(),
      signOut: vi.fn(),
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
