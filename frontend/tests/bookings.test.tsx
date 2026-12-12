import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as bookingsApi from '../src/api/bookings.api';
import { ApiError } from '../src/api/client';
import type { BookingRecord } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const CONFIRMED_FUTURE_BOOKING: BookingRecord = {
  id: 'bk-1',
  userId: 'user-1',
  eventId: 'evt-1',
  eventSnapshot: {
    code: 'ROCK-2027',
    name: 'Rockfest Night',
    venue: 'Madison Hall',
    startsAt: '2027-05-01T19:00:00.000Z',
  },
  tickets: 2,
  unitPrice: 5000,
  totalPrice: 10000,
  status: 'confirmed',
  bookedAt: '2026-12-12T10:00:00.000Z',
};

const CANCELLED_BOOKING: BookingRecord = {
  id: 'bk-2',
  userId: 'user-1',
  eventId: 'evt-2',
  eventSnapshot: {
    code: 'CONF-2027',
    name: 'Cloud Summit',
    venue: 'Convention Center',
    startsAt: '2027-06-01T09:00:00.000Z',
  },
  tickets: 1,
  unitPrice: 7500,
  totalPrice: 7500,
  status: 'cancelled',
  bookedAt: '2026-12-11T10:00:00.000Z',
  cancelledAt: '2026-12-11T12:00:00.000Z',
};

const STARTED_BOOKING: BookingRecord = {
  id: 'bk-3',
  userId: 'user-1',
  eventId: 'evt-3',
  eventSnapshot: {
    code: 'PAST-2020',
    name: 'Past Show',
    venue: 'Old Theater',
    startsAt: '2020-01-01T18:00:00.000Z',
  },
  tickets: 1,
  unitPrice: 3000,
  totalPrice: 3000,
  status: 'confirmed',
  bookedAt: '2020-01-01T10:00:00.000Z',
};

function renderBookingsRoute(path = '/bookings') {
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

describe('MyBookingsPage & BookingDetailPage', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'user-1',
      email: 'user@example.com',
      role: 'user',
    });
  });

  it('shows empty state and error retry on MyBookingsPage', async () => {
    const fetchSpy = vi
      .spyOn(bookingsApi, 'fetchMyBookings')
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Could not load bookings'))
      .mockResolvedValueOnce({
        items: [],
        nextCursor: null,
        hasMore: false,
      });

    renderBookingsRoute('/bookings');
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not load bookings');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText(/no bookings found/i)).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('displays bookings, disables cancel for cancelled/started events, and confirms before cancelling', async () => {
    vi.spyOn(bookingsApi, 'fetchMyBookings')
      .mockResolvedValueOnce({
        items: [CONFIRMED_FUTURE_BOOKING, CANCELLED_BOOKING, STARTED_BOOKING],
        nextCursor: null,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        items: [
          { ...CONFIRMED_FUTURE_BOOKING, status: 'cancelled' },
          CANCELLED_BOOKING,
          STARTED_BOOKING,
        ],
        nextCursor: null,
        hasMore: false,
      });

    const cancelSpy = vi.spyOn(bookingsApi, 'cancelBooking').mockResolvedValue({
      ...CONFIRMED_FUTURE_BOOKING,
      status: 'cancelled',
      cancelledAt: '2026-12-12T11:30:00.000Z',
    });

    renderBookingsRoute('/bookings');
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();
    expect(screen.getByText('Cloud Summit')).toBeInTheDocument();
    expect(screen.getByText('Past Show')).toBeInTheDocument();

    const cancelButtons = screen.getAllByRole('button', { name: /cancel booking/i });
    const [firstCancelBtn, secondCancelBtn, thirdCancelBtn] = cancelButtons;
    expect(firstCancelBtn).toBeEnabled();
    expect(secondCancelBtn).toBeDisabled();
    expect(thirdCancelBtn).toBeDisabled();

    // Clicking Cancel Booking opens confirmation dialog; Keep Booking aborts
    if (!firstCancelBtn) {
      throw new Error('Expected first cancel button');
    }
    fireEvent.click(firstCancelBtn);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /keep booking/i }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(cancelSpy).not.toHaveBeenCalled();

    // Confirm Cancel invokes API and shows notice
    fireEvent.click(firstCancelBtn);
    fireEvent.click(screen.getByRole('button', { name: /confirm cancel/i }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith('bk-1');
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      /cancelled booking for rockfest night/i,
    );
  });

  it('supports status filtering and Load More cursor pagination', async () => {
    const fetchSpy = vi
      .spyOn(bookingsApi, 'fetchMyBookings')
      .mockResolvedValueOnce({
        items: [CONFIRMED_FUTURE_BOOKING],
        nextCursor: 'cursor-2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [CANCELLED_BOOKING],
        nextCursor: null,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        items: [CANCELLED_BOOKING],
        nextCursor: null,
        hasMore: false,
      });

    renderBookingsRoute('/bookings');
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    expect(await screen.findByText('Cloud Summit')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenNthCalledWith(2, { limit: 10, cursor: 'cursor-2' });

    fireEvent.change(screen.getByLabelText(/filter by status/i), {
      target: { value: 'cancelled' },
    });
    await waitFor(() => {
      expect(fetchSpy).toHaveBeenLastCalledWith({ limit: 10, status: 'cancelled' });
    });
  });

  it('BookingDetailPage displays booking details and supports cancellation', async () => {
    vi.spyOn(bookingsApi, 'fetchBookingById').mockResolvedValue(CONFIRMED_FUTURE_BOOKING);
    const cancelSpy = vi.spyOn(bookingsApi, 'cancelBooking').mockResolvedValue({
      ...CONFIRMED_FUTURE_BOOKING,
      status: 'cancelled',
      cancelledAt: '2026-12-12T11:35:00.000Z',
    });

    renderBookingsRoute('/bookings/bk-1');
    expect(await screen.findByRole('heading', { name: 'Rockfest Night' })).toBeInTheDocument();
    expect(screen.getByText('Booking ID: bk-1')).toBeInTheDocument();
    expect(screen.getByText('$100.00')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /cancel booking/i }));
    fireEvent.click(screen.getByRole('button', { name: /confirm cancel/i }));

    await waitFor(() => {
      expect(cancelSpy).toHaveBeenCalledWith('bk-1');
    });
    expect(await screen.findByText('cancelled')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /cancel booking/i })).toBeDisabled();
  });
});
