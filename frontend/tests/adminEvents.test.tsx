import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import { ApiError } from '../src/api/client';
import * as eventsApi from '../src/api/events.api';
import type { PublicEvent } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const SAMPLE_ADMIN_EVENT: PublicEvent = {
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

function renderAdminPage() {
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
        <MemoryRouter initialEntries={['/admin']}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('AdminPage Event CRUD & Seat Management', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });
  });

  it('displays event table with total, booked, and available seats and handles error retry', async () => {
    const fetchSpy = vi
      .spyOn(eventsApi, 'fetchEvents')
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Failed to load admin events'))
      .mockResolvedValueOnce({
        items: [SAMPLE_ADMIN_EVENT],
        nextCursor: null,
        hasMore: false,
      });

    renderAdminPage();
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load admin events');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();
    expect(screen.getByText('100')).toBeInTheDocument();
    expect(screen.getByText('35')).toBeInTheDocument();
    expect(screen.getByText('65')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('validates and creates a new event with UTC conversion and price in cents', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });
    const createSpy = vi.spyOn(eventsApi, 'createEvent').mockResolvedValue({
      ...SAMPLE_ADMIN_EVENT,
      id: 'evt-new',
      code: 'JAZZ-2027',
      name: 'Jazz Evening',
      version: 1,
    });

    renderAdminPage();
    expect(await screen.findByText(/no upcoming events yet/i)).toBeInTheDocument();

    const [createBtn] = screen.getAllByRole('button', { name: /create event/i });
    if (!createBtn) {
      throw new Error('Expected create event button');
    }
    fireEvent.click(createBtn);
    const dialog = screen.getByRole('dialog');

    // Missing required fields
    fireEvent.click(within(dialog).getByRole('button', { name: /^create event$/i }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      /code, name, and venue are required/i,
    );
    expect(createSpy).not.toHaveBeenCalled();

    fireEvent.change(within(dialog).getByLabelText(/event code/i), {
      target: { value: 'JAZZ-2027' },
    });
    fireEvent.change(within(dialog).getByLabelText(/event name/i), {
      target: { value: 'Jazz Evening' },
    });
    fireEvent.change(within(dialog).getByLabelText(/venue/i), { target: { value: 'Blue Note' } });
    fireEvent.change(within(dialog).getByLabelText(/category/i), { target: { value: 'concert' } });
    fireEvent.change(within(dialog).getByLabelText(/date & time/i), {
      target: { value: '2027-09-01T20:00' },
    });
    fireEvent.change(within(dialog).getByLabelText(/price/i), { target: { value: '49.99' } });
    fireEvent.change(within(dialog).getByLabelText(/total seats/i), { target: { value: '150' } });

    fireEvent.click(within(dialog).getByRole('button', { name: /^create event$/i }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith({
        code: 'JAZZ-2027',
        name: 'Jazz Evening',
        venue: 'Blue Note',
        category: 'concert',
        startsAt: new Date('2027-09-01T20:00').toISOString(),
        price: 4999,
        totalSeats: 150,
      });
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Created event "Jazz Evening" (JAZZ-2027).',
    );
  });

  it('edits an event, blocks reducing totalSeats below sold count, and handles 409 version conflict', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [SAMPLE_ADMIN_EVENT],
      nextCursor: null,
      hasMore: false,
    });
    const updateSpy = vi
      .spyOn(eventsApi, 'updateEvent')
      .mockRejectedValueOnce(
        new ApiError(409, 'VERSION_CONFLICT', 'Event was modified by another request'),
      )
      .mockResolvedValueOnce({
        ...SAMPLE_ADMIN_EVENT,
        name: 'Rockfest Updated',
        version: 3,
      });

    renderAdminPage();
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /^edit$/i }));

    // Reducing totalSeats below soldSeats (35) fails client validation
    fireEvent.change(screen.getByLabelText(/total seats/i), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/35 seats already sold/i);
    expect(updateSpy).not.toHaveBeenCalled();

    // Valid edit hits 409 conflict, then succeeds on retry
    fireEvent.change(screen.getByLabelText(/total seats/i), { target: { value: '100' } });
    fireEvent.change(screen.getByLabelText(/event name/i), {
      target: { value: 'Rockfest Updated' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Event was modified by another request',
    );

    fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Updated event "Rockfest Updated" (v3).',
    );
  });

  it('adds seats with preview and two-step confirmation', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [SAMPLE_ADMIN_EVENT],
      nextCursor: null,
      hasMore: false,
    });
    const addSeatsSpy = vi.spyOn(eventsApi, 'addEventSeats').mockResolvedValue({
      ...SAMPLE_ADMIN_EVENT,
      totalSeats: 125,
      availableSeats: 90,
      version: 3,
    });

    renderAdminPage();
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /add seats/i }));
    const dialog = screen.getByRole('dialog');

    fireEvent.change(within(dialog).getByLabelText(/seats to add/i), { target: { value: '25' } });
    expect(within(dialog).getByText('125')).toBeInTheDocument();
    expect(within(dialog).getByText('90')).toBeInTheDocument();

    // First click moves to confirmation step without calling API
    fireEvent.click(within(dialog).getByRole('button', { name: /^add seats$/i }));
    expect(within(dialog).getByText(/confirm adding 25 seats/i)).toBeInTheDocument();
    expect(addSeatsSpy).not.toHaveBeenCalled();

    // Confirm submits API call
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm add seats/i }));
    await waitFor(() => {
      expect(addSeatsSpy).toHaveBeenCalledWith('evt-1', 25);
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Added 25 seats to "Rockfest Night". Available: 90.',
    );
  });
});
