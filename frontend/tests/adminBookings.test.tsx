import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as bookingsApi from '../src/api/bookings.api';
import { ApiError } from '../src/api/client';
import * as eventsApi from '../src/api/events.api';
import type { BookingRecord, PublicEvent } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const SAMPLE_EVENT: PublicEvent = {
  id: 'evt-1',
  code: 'ROCK-2027',
  name: 'Rockfest Night',
  venue: 'Madison Hall',
  category: 'concert',
  startsAt: '2027-05-01T19:00:00.000Z',
  price: 5000,
  totalSeats: 100,
  availableSeats: 65,
  version: 2,
};

const SAMPLE_BOOKING_1: BookingRecord = {
  id: 'bkg-1',
  userId: 'user-101',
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
  bookedAt: '2027-04-01T10:00:00.000Z',
};

const SAMPLE_BOOKING_2: BookingRecord = {
  id: 'bkg-2',
  userId: 'user-202',
  eventId: 'evt-1',
  eventSnapshot: {
    code: 'ROCK-2027',
    name: 'Rockfest Night',
    venue: 'Madison Hall',
    startsAt: '2027-05-01T19:00:00.000Z',
  },
  tickets: 1,
  unitPrice: 5000,
  totalPrice: 5000,
  status: 'cancelled',
  bookedAt: '2027-04-02T12:00:00.000Z',
  cancelledAt: '2027-04-03T09:00:00.000Z',
};

function renderWithRoute(initialEntry: string) {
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

describe('AdminBookingsPage & DeleteEventDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });
  });

  it('displays event bookings with user info, handles error retry, and supports empty state', async () => {
    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValue(SAMPLE_EVENT);
    const bookingsSpy = vi
      .spyOn(bookingsApi, 'fetchEventBookings')
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Failed to load event bookings'))
      .mockResolvedValueOnce({
        items: [SAMPLE_BOOKING_1],
        nextCursor: null,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        items: [],
        nextCursor: null,
        hasMore: false,
      });

    renderWithRoute('/admin/events/evt-1/bookings');

    await waitFor(() => {
      expect(screen.getByText(/Failed to load event bookings/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByText(/Bookings — Rockfest Night/i)).toBeInTheDocument();
    });

    expect(screen.getByText(/user-101/i)).toBeInTheDocument();
    expect(screen.getByText(/Booking bkg-1/i)).toBeInTheDocument();
    expect(
      screen.getByText(
        (_, element) => element?.tagName === 'P' && /2 tickets/i.test(element.textContent),
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('$100.00')).toBeInTheDocument();
    expect(screen.getByText('confirmed')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Filter by status'), {
      target: { value: 'cancelled' },
    });

    await waitFor(() => {
      expect(bookingsSpy).toHaveBeenLastCalledWith('evt-1', {
        limit: 10,
        status: 'cancelled',
      });
    });

    await waitFor(() => {
      expect(screen.getByText(/No bookings found for this event\./i)).toBeInTheDocument();
    });
  });

  it('supports cursor pagination and bulk cancelling confirmed bookings with confirmation', async () => {
    vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValue(SAMPLE_EVENT);
    const bookingsSpy = vi
      .spyOn(bookingsApi, 'fetchEventBookings')
      .mockResolvedValueOnce({
        items: [SAMPLE_BOOKING_1],
        nextCursor: 'cursor-2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [SAMPLE_BOOKING_2],
        nextCursor: null,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        items: [{ ...SAMPLE_BOOKING_1, status: 'cancelled' }, SAMPLE_BOOKING_2],
        nextCursor: null,
        hasMore: false,
      });

    const bulkCancelSpy = vi.spyOn(bookingsApi, 'cancelEventBookings').mockResolvedValue({
      cancelledCount: 1,
      restoredSeats: 2,
    });

    renderWithRoute('/admin/events/evt-1/bookings');

    await waitFor(() => {
      expect(screen.getByText(/Booking bkg-1/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Load More/i }));

    await waitFor(() => {
      expect(bookingsSpy).toHaveBeenCalledWith('evt-1', {
        limit: 10,
        cursor: 'cursor-2',
      });
      expect(screen.getByText(/Booking bkg-2/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Cancel All Confirmed Bookings/i }));

    const confirmRegion = screen.getByRole('region', { name: /Confirm bulk cancellation/i });
    expect(
      within(confirmRegion).getByText(/Cancel all confirmed bookings for this event\?/i),
    ).toBeInTheDocument();

    fireEvent.click(within(confirmRegion).getByRole('button', { name: /Confirm Cancel All/i }));

    await waitFor(() => {
      expect(bulkCancelSpy).toHaveBeenCalledWith('evt-1');
    });

    await waitFor(() => {
      expect(
        screen.getByText(/Cancelled 1 confirmed booking \(restored 2 seats\)\./i),
      ).toBeInTheDocument();
    });
  });

  it('handles 409 EVENT_HAS_CONFIRMED_BOOKINGS in DeleteEventDialog by cancelling confirmed bookings then archiving', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [SAMPLE_EVENT],
      nextCursor: null,
      hasMore: false,
    });

    const deleteSpy = vi
      .spyOn(eventsApi, 'deleteEvent')
      .mockRejectedValueOnce(
        new ApiError(
          409,
          'EVENT_HAS_CONFIRMED_BOOKINGS',
          'Event has confirmed bookings that must be cancelled first.',
        ),
      )
      .mockResolvedValueOnce({ action: 'archived' });

    const bulkCancelSpy = vi.spyOn(bookingsApi, 'cancelEventBookings').mockResolvedValue({
      cancelledCount: 3,
      restoredSeats: 35,
    });

    renderWithRoute('/admin');

    await waitFor(() => {
      expect(screen.getByText('Rockfest Night')).toBeInTheDocument();
    });

    expect(screen.getByRole('link', { name: 'Bookings' })).toHaveAttribute(
      'href',
      '/admin/events/evt-1/bookings',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/Delete or Archive Event/i)).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /Delete \/ Archive Event/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledWith('evt-1');
      expect(
        within(dialog).getByText(
          /This event has confirmed bookings\. Cancel all confirmed bookings before deleting or archiving\./i,
        ),
      ).toBeInTheDocument();
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /Cancel All Confirmed Bookings/i }));

    await waitFor(() => {
      expect(bulkCancelSpy).toHaveBeenCalledWith('evt-1');
      expect(
        within(dialog).getByText(
          /Cancelled 3 confirmed bookings \(restored 35 seats\)\. You can now delete or archive this event\./i,
        ),
      ).toBeInTheDocument();
    });

    fireEvent.click(within(dialog).getByRole('button', { name: /Delete \/ Archive Event/i }));

    await waitFor(() => {
      expect(deleteSpy).toHaveBeenCalledTimes(2);
      expect(
        screen.getByText(/Archived event "Rockfest Night" \(ROCK-2027\)/i),
      ).toBeInTheDocument();
    });
  });
});
