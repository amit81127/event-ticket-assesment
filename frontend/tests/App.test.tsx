import { QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as eventsApi from '../src/api/events.api';
import { ApiError } from '../src/api/client';
import { createAppQueryClient } from '../src/api/queryClient';
import { App, AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';
import { ErrorBanner } from '../src/components/ErrorBanner';
import { LoadingSpinner } from '../src/components/LoadingSpinner';

describe('Frontend Shell & Shared Components', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Not signed in'),
    );
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValue({
      id: 'evt-1',
      code: 'EVT-1',
      name: 'Event Details Sample',
      venue: 'Main Hall',
      category: 'concert',
      startsAt: '2027-05-01T19:00:00.000Z',
      price: 2500,
      totalSeats: 100,
      availableSeats: 50,
      version: 1,
    });
  });

  it('renders Layout header, footer, navigation links, and HomePage', () => {
    render(<App />);

    expect(screen.getByRole('link', { name: /event ticket booking/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: /main navigation/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /upcoming events/i })).toBeInTheDocument();
    expect(
      screen.getByText(/all event times displayed in your local timezone/i),
    ).toBeInTheDocument();
  });

  it('navigates to lazy placeholder routes and 404 fallback', async () => {
    render(
      <QueryClientProvider client={createAppQueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/events/evt-1']}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(
      await screen.findByRole('heading', { name: /event details sample/i }),
    ).toBeInTheDocument();

    render(
      <QueryClientProvider client={createAppQueryClient()}>
        <AuthProvider>
          <MemoryRouter initialEntries={['/unknown-route']}>
            <AppRoutes />
          </MemoryRouter>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(await screen.findByRole('heading', { name: /page not found/i })).toBeInTheDocument();
  });

  it('renders LoadingSpinner and ErrorBanner with ApiError message and retry action', () => {
    const onRetry = vi.fn();
    render(
      <div>
        <LoadingSpinner label="Fetching events..." />
        <ErrorBanner
          error={new ApiError(503, 'UNAVAILABLE', 'Service temporarily unavailable')}
          onRetry={onRetry}
        />
      </div>,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Fetching events...');
    expect(screen.getByRole('alert')).toHaveTextContent('Service temporarily unavailable');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });
});
