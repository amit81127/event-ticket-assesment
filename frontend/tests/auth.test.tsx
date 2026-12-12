import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as bookingsApi from '../src/api/bookings.api';
import * as eventsApi from '../src/api/events.api';
import { ApiError, getAccessToken, setAccessToken } from '../src/api/client';
import { createAppQueryClient } from '../src/api/queryClient';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

function renderWithRouter(initialPath: string) {
  return render(
    <QueryClientProvider client={createAppQueryClient()}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialPath]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Auth Context, Route Guards & Auth Pages', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    setAccessToken(null);
    sessionStorage.clear();
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
    vi.spyOn(bookingsApi, 'fetchMyBookings').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
  });

  it('redirects unauthenticated users from /bookings and /admin to /login', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Authentication required'),
    );

    renderWithRouter('/bookings');
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();

    renderWithRouter('/admin');
    expect((await screen.findAllByRole('heading', { name: /sign in/i })).length).toBeGreaterThan(0);
  });

  it('allows authenticated users to access /bookings, hides Admin link, and redirects non-admins from /admin', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: 'user',
    });

    renderWithRouter('/bookings');
    expect(await screen.findByRole('heading', { name: /my bookings/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^admin$/i })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /logout/i })).toBeInTheDocument();

    renderWithRouter('/admin');
    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
  });

  it('allows admin users to access /admin and shows Admin nav link', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });

    renderWithRouter('/admin');
    expect(await screen.findByRole('heading', { name: /admin dashboard/i })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /^admin$/i })).toBeInTheDocument();
  });

  it('LoginPage validates inputs, surfaces API errors, and signs in successfully', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Not signed in'),
    );
    const loginSpy = vi
      .spyOn(authApi, 'loginUser')
      .mockRejectedValueOnce(new ApiError(401, 'INVALID_CREDENTIALS', 'Invalid email or password'))
      .mockResolvedValueOnce({
        token: 'jwt-login-token',
        user: { id: 'user-2', email: 'alice@example.com', role: 'user' },
      });

    renderWithRouter('/login');
    await screen.findByRole('heading', { name: /sign in/i });

    // Client-side validation: invalid email
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'bad-email' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/valid email/i);
    expect(loginSpy).not.toHaveBeenCalled();

    // Server error surfaced
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'alice@example.com' } });
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrongpass' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');

    // Successful login redirects to /
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'correctpass' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in/i }));

    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
    expect(getAccessToken()).toBe('jwt-login-token');
  });

  it('RegisterPage validates password rules, surfaces 409 error, and registers + logs out', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Not signed in'),
    );
    const registerSpy = vi
      .spyOn(authApi, 'registerUser')
      .mockRejectedValueOnce(new ApiError(409, 'DUPLICATE_EMAIL', 'Email is already registered'))
      .mockResolvedValueOnce({
        token: 'jwt-register-token',
        user: { id: 'user-3', email: 'new@example.com', role: 'user' },
      });
    const logoutSpy = vi.spyOn(authApi, 'logoutUser').mockResolvedValue({ message: 'Logged out' });

    renderWithRouter('/register');
    await screen.findByRole('heading', { name: /create account/i });

    // Short password blocked client-side
    fireEvent.change(screen.getByLabelText(/^email$/i), { target: { value: 'new@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: '123' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 8 characters/i);
    expect(registerSpy).not.toHaveBeenCalled();

    // 409 API error surfaced
    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Email is already registered');

    // Successful registration redirects to /
    fireEvent.click(screen.getByRole('button', { name: /create account/i }));
    expect(await screen.findByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
    expect(getAccessToken()).toBe('jwt-register-token');

    // Logout clears token and redirects to /login
    fireEvent.click(screen.getByRole('button', { name: /logout/i }));
    await waitFor(() => {
      expect(logoutSpy).toHaveBeenCalledTimes(1);
    });
    expect(getAccessToken()).toBeNull();
    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
  });
});
