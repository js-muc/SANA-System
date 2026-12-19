import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { MemoryRouter } from 'react-router-dom';
import Login from '../pages/Login';

const { signIn } = vi.hoisted(() => ({ signIn: vi.fn() }));
vi.mock('../contexts/AuthContext', () => ({ useAuth: () => ({ signIn }) }));

function renderLogin() {
  render(
    <MemoryRouter>
      <Login />
    </MemoryRouter>
  );
}

it('offers sign-in only, with no way to create an account', () => {
  renderLogin();
  expect(screen.getByRole('button', { name: 'Sign In' })).toBeInTheDocument();
  expect(screen.queryByText(/create account/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
});

it('signs in and shows the reason when it fails', async () => {
  signIn.mockResolvedValue({ error: 'Invalid login credentials' });
  renderLogin();
  fireEvent.change(screen.getByPlaceholderText('teacher@school.ac.ke'), {
    target: { value: 'jane@school.ke' },
  });
  fireEvent.change(screen.getByPlaceholderText('••••••••'), { target: { value: 'secret-pass' } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign In' }));
  await waitFor(() => expect(signIn).toHaveBeenCalledWith('jane@school.ke', 'secret-pass'));
  expect(await screen.findByText('Invalid login credentials')).toBeInTheDocument();
});
