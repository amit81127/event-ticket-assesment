import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import { ApiError } from '../src/api/client';
import * as eventsApi from '../src/api/events.api';
import type { PublicEvent } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const SAMPLE_EVENT: PublicEvent = {
  id: 'evt-catalog-1',
  code: 'CAT-2027',
  name: 'Summer Jazz Fest',
  venue: 'Harbor Stage',
  category: 'concert',
  startsAt: '2027-07-15T19:00:00.000Z',
  price: 6000,
  totalSeats: 120,
  availableSeats: 80,
  version: 1,
};

function renderRoute(initialEntry: string) {
  const testQueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 0,
        gcTime: 0,
      },
    },
  });

  return render(
    <QueryClientProvider client={testQueryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('EventsPage, Clean Navbar & SEO', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Not signed in'),
    );
  });

  it('renders only Home and Events in guest navbar without Categories, Location, or About Us', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [SAMPLE_EVENT],
      nextCursor: null,
      hasMore: false,
    });

    renderRoute('/');

    const nav = screen.getByRole('navigation', { name: /main navigation/i });
    expect(within(nav).getByRole('link', { name: 'Home' })).toHaveAttribute('href', '/');
    expect(within(nav).getByRole('link', { name: 'Events' })).toHaveAttribute('href', '/events');
    expect(within(nav).queryByText(/categories/i)).not.toBeInTheDocument();
    expect(within(nav).queryByText(/location/i)).not.toBeInTheDocument();
    expect(within(nav).queryByText(/about us/i)).not.toBeInTheDocument();

    await waitFor(() => {
      expect(document.title).toContain('Eventix');
    });
  });

  it('renders dedicated EventsPage at /events showing only events and updates SEO title', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [SAMPLE_EVENT],
      nextCursor: null,
      hasMore: false,
    });

    renderRoute('/events');

    expect(await screen.findByRole('heading', { name: 'All Events' })).toBeInTheDocument();
    expect(await screen.findByText('Summer Jazz Fest')).toBeInTheDocument();
    expect(document.title).toBe('All Events — Eventix');
  });
});
