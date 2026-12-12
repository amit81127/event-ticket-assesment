import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as bookingsApi from '../src/api/bookings.api';
import { ApiError } from '../src/api/client';
import * as eventsApi from '../src/api/events.api';
import type { PublicEvent } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const FUTURE_EVENT: PublicEvent = {
  id: 'evt-1',
  code: 'ROCK-2027',
  name: 'Rockfest Night',
  venue: 'Madison Hall',
  category: 'concert',
  startsAt: '2027-05-01T19:00:00.000Z',
  price: 5000,
  totalSeats: 100,
  availableSeats: 5,
  version: 1,
};

function renderEventDetail(path = '/events/evt-1') {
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
        <MemoryRouter initialEntries={[path]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('EventDetailPage & BookModal', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('displays loading state, event details, and error retry', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Not signed in'),
    );
    const fetchSpy = vi
      .spyOn(eventsApi, 'fetchEventById')
      .mockRejectedValueOnce(new ApiError(404, 'EVENT_NOT_FOUND', 'Event not found'))
      .mockResolvedValueOnce(FUTURE_EVENT);

    renderEventDetail();
    expect(screen.getByRole('status')).toHaveTextContent(/loading/i);
    expect(await screen.findByRole('alert')).toHaveTextContent('Event not found');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByRole('heading', { name: 'Rockfest Night' })).toBeInTheDocument();
    expect(screen.getByText('Code: ROCK-2027')).toBeInTheDocument();
    expect(screen.getByText('$50.00')).toBeInTheDocument();
    expect(screen.getByText('5 of 100 seats available')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('disables booking when sold out or event has already started', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: 'user',
    });

    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValueOnce({
      ...FUTURE_EVENT,
      availableSeats: 0,
    });
    const { unmount } = renderEventDetail();
    const soldOutBtn = await screen.findByRole('button', { name: /sold out/i });
    expect(soldOutBtn).toBeDisabled();
    unmount();

    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValueOnce({
      ...FUTURE_EVENT,
      startsAt: '2020-01-01T10:00:00.000Z',
    });
    renderEventDetail();
    const startedBtn = await screen.findByRole('button', { name: /event started/i });
    expect(startedBtn).toBeDisabled();
  });

  it('redirects unauthenticated user to /login when clicking Book Tickets', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockRejectedValue(
      new ApiError(401, 'UNAUTHORIZED', 'Not signed in'),
    );
    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValue(FUTURE_EVENT);

    renderEventDetail();
    const bookBtn = await screen.findByRole('button', { name: /book tickets/i });
    fireEvent.click(bookBtn);

    expect(await screen.findByRole('heading', { name: /sign in/i })).toBeInTheDocument();
  });

  it('validates ticket quantity, reuses Idempotency-Key on retry, and confirms booking', async () => {
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: 'user',
    });
    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValue(FUTURE_EVENT);

    const bookSpy = vi
      .spyOn(bookingsApi, 'bookEvent')
      .mockRejectedValueOnce(new ApiError(503, 'UNAVAILABLE', 'Temporary timeout'))
      .mockResolvedValueOnce({
        id: 'booking-123',
        userId: 'user-1',
        eventId: 'evt-1',
        eventSnapshot: {
          code: 'ROCK-2027',
          name: 'Rockfest Night',
          venue: 'Madison Hall',
          startsAt: '2027-05-01T19:00:00.000Z',
        },
        tickets: 3,
        unitPrice: 5000,
        totalPrice: 15000,
        status: 'confirmed',
        bookedAt: '2026-12-12T11:30:00.000Z',
      });

    renderEventDetail();
    fireEvent.click(await screen.findByRole('button', { name: /book tickets/i }));

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    const input = screen.getByLabelText(/number of tickets/i);

    // Rejects 0 tickets
    fireEvent.change(input, { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/at least 1 ticket/i);
    expect(bookSpy).not.toHaveBeenCalled();

    // Rejects > availableSeats (5)
    fireEvent.change(input, { target: { value: '6' } });
    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/only 5 seats available/i);
    expect(bookSpy).not.toHaveBeenCalled();

    // Valid quantity (3) -> preview $150.00 -> first attempt fails
    fireEvent.change(input, { target: { value: '3' } });
    expect(screen.getByText('$150.00')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Temporary timeout');

    // Retry reuses the exact same Idempotency-Key UUID
    fireEvent.click(screen.getByRole('button', { name: /confirm booking/i }));
    expect(await screen.findByRole('heading', { name: /booking confirmed/i })).toBeInTheDocument();
    expect(screen.getByText('booking-123')).toBeInTheDocument();

    await waitFor(() => {
      expect(bookSpy).toHaveBeenCalledTimes(2);
    });
    const firstKey = bookSpy.mock.calls[0]?.[2];
    const secondKey = bookSpy.mock.calls[1]?.[2];
    expect(firstKey).toBeTypeOf('string');
    expect(firstKey).toBe(secondKey);
  });
});
