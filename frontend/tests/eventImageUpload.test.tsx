import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as eventsApi from '../src/api/events.api';
import type { PublicEvent } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const CLOUDINARY_URL = 'https://res.cloudinary.com/demo/image/upload/v1/rockfest.jpg';

const EVENT_WITH_IMAGE: PublicEvent = {
  id: 'evt-img-1',
  code: 'ROCK-2027',
  name: 'Rockfest Night',
  venue: 'Madison Hall',
  category: 'concert',
  startsAt: '2027-05-01T19:00:00.000Z',
  price: 5000,
  totalSeats: 100,
  availableSeats: 65,
  imageUrl: CLOUDINARY_URL,
  version: 1,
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

describe('Cloudinary Event Image Upload & Listing Display', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });
  });

  it('uploads event image to Cloudinary in AdminEventModal and includes imageUrl on create', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });

    const uploadSpy = vi.spyOn(eventsApi, 'uploadEventImage').mockResolvedValue(CLOUDINARY_URL);
    const createSpy = vi.spyOn(eventsApi, 'createEvent').mockResolvedValue(EVENT_WITH_IMAGE);

    renderWithRoute('/admin');

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Admin Dashboard' })).toBeInTheDocument();
    });

    const [createButton] = screen.getAllByRole('button', { name: 'Create Event' });
    if (!createButton) {
      throw new Error('Missing Create Event button');
    }
    fireEvent.click(createButton);

    const dialog = screen.getByRole('dialog');
    const file = new File(['image-bytes'], 'poster.png', { type: 'image/png' });
    fireEvent.change(within(dialog).getByLabelText('Event Image (Cloudinary)'), {
      target: { files: [file] },
    });

    await waitFor(() => {
      expect(uploadSpy).toHaveBeenCalledWith(file);
      expect(within(dialog).getByAltText('Event preview')).toHaveAttribute('src', CLOUDINARY_URL);
    });

    fireEvent.change(within(dialog).getByLabelText('Event Code'), {
      target: { value: 'ROCK-2027' },
    });
    fireEvent.change(within(dialog).getByLabelText('Event Name'), {
      target: { value: 'Rockfest Night' },
    });
    fireEvent.change(within(dialog).getByLabelText('Venue'), {
      target: { value: 'Madison Hall' },
    });
    fireEvent.change(within(dialog).getByLabelText('Date & Time (Local)'), {
      target: { value: '2027-05-01T19:00' },
    });
    fireEvent.change(within(dialog).getByLabelText('Price ($)'), { target: { value: '50' } });
    fireEvent.change(within(dialog).getByLabelText('Total Seats'), { target: { value: '100' } });

    fireEvent.click(within(dialog).getByRole('button', { name: 'Create Event' }));

    await waitFor(() => {
      expect(createSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          code: 'ROCK-2027',
          imageUrl: CLOUDINARY_URL,
        }),
      );
    });
  });

  it('displays event image in public EventCard listing on HomePage', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [EVENT_WITH_IMAGE],
      nextCursor: null,
      hasMore: false,
    });

    renderWithRoute('/');

    await waitFor(() => {
      const img = screen.getByAltText('Rockfest Night');
      expect(img).toBeInTheDocument();
      expect(img).toHaveAttribute('src', CLOUDINARY_URL);
    });
  });
});
