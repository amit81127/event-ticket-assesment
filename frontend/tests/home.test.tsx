import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api/client';
import * as eventsApi from '../src/api/events.api';
import type { PublicEvent } from '../src/api/types';
import { HomePage } from '../src/pages/HomePage';

const FIRST_EVENT: PublicEvent = {
  id: 'evt-1',
  code: 'ROCK-1',
  name: 'Rockfest Night',
  venue: 'Madison Hall',
  category: 'concert',
  startsAt: '2027-05-01T19:00:00.000Z',
  price: 7500,
  totalSeats: 100,
  availableSeats: 45,
  version: 1,
};

const SECOND_EVENT: PublicEvent = {
  id: 'evt-2',
  code: 'CONF-1',
  name: 'Cloud Summit',
  venue: 'Convention Center',
  category: 'conference',
  startsAt: '2027-05-10T09:00:00.000Z',
  price: 2500,
  totalSeats: 200,
  availableSeats: 0,
  version: 1,
};

const SAMPLE_EVENTS: PublicEvent[] = [FIRST_EVENT, SECOND_EVENT];

function renderHome() {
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
      <MemoryRouter>
        <HomePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('HomePage Public Catalog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('renders loading state, event cards with formatted details, and Sold out status', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: SAMPLE_EVENTS,
      nextCursor: null,
      hasMore: false,
    });

    renderHome();
    expect(screen.getByRole('status')).toHaveTextContent(/loading upcoming events/i);

    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();
    expect(screen.getByText('Madison Hall')).toBeInTheDocument();
    expect(screen.getByText('$75.00')).toBeInTheDocument();
    expect(screen.getByText('45 / 100 seats left')).toBeInTheDocument();

    expect(screen.getByText('Cloud Summit')).toBeInTheDocument();
    expect(screen.getByText('Sold out')).toBeInTheDocument();
  });

  it('shows empty state when no events match and resets filters', async () => {
    const fetchSpy = vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });

    renderHome();
    expect(await screen.findByText(/no upcoming events found/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/search/i), { target: { value: 'jazz' } });
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenLastCalledWith({ limit: 12, q: 'jazz' });
    });

    fireEvent.click(screen.getByRole('button', { name: /reset/i }));
    await waitFor(() => {
      expect(screen.getByLabelText(/search/i)).toHaveValue('');
    });
  });

  it('shows ErrorBanner on API failure and retries when Retry is clicked', async () => {
    const fetchSpy = vi
      .spyOn(eventsApi, 'fetchEvents')
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Failed to load events'))
      .mockResolvedValueOnce({
        items: SAMPLE_EVENTS,
        nextCursor: null,
        hasMore: false,
      });

    renderHome();
    expect(await screen.findByRole('alert')).toHaveTextContent('Failed to load events');

    fireEvent.click(screen.getByRole('button', { name: /retry/i }));
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('filters by category/price, sorts events, and loads more via cursor pagination', async () => {
    const page2Event: PublicEvent = {
      id: 'evt-3',
      code: 'SPRT-1',
      name: 'City Derby',
      venue: 'National Stadium',
      category: 'sports',
      startsAt: '2027-06-01T15:00:00.000Z',
      price: 5000,
      totalSeats: 500,
      availableSeats: 300,
      version: 1,
    };

    const fetchSpy = vi
      .spyOn(eventsApi, 'fetchEvents')
      .mockResolvedValueOnce({
        items: SAMPLE_EVENTS,
        nextCursor: 'cursor-page-2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [page2Event],
        nextCursor: null,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        items: [FIRST_EVENT],
        nextCursor: null,
        hasMore: false,
      });

    renderHome();
    expect(await screen.findByText('Rockfest Night')).toBeInTheDocument();

    // Sort by price ascending: Cloud Summit ($25) should appear before Rockfest ($75)
    fireEvent.change(screen.getByLabelText(/sort by/i), { target: { value: 'price-asc' } });
    const headingsAsc = screen.getAllByRole('heading', { level: 2 }).map((el) => el.textContent);
    expect(headingsAsc).toEqual(['Cloud Summit', 'Rockfest Night']);

    // Load More cursor pagination
    fireEvent.click(screen.getByRole('button', { name: /load more/i }));
    const derbyCards = await screen.findAllByText('City Derby');
    expect(derbyCards.length).toBeGreaterThan(0);
    expect(screen.getByRole('heading', { name: /popular events/i })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /events near you/i })).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenNthCalledWith(2, { limit: 12, cursor: 'cursor-page-2' });
    expect(screen.queryByRole('button', { name: /load more/i })).not.toBeInTheDocument();

    // Apply category & price filters
    fireEvent.change(screen.getByLabelText(/category/i), { target: { value: 'concert' } });
    fireEvent.change(screen.getByLabelText(/min price/i), { target: { value: '50' } });
    fireEvent.change(screen.getByLabelText(/max price/i), { target: { value: '100' } });
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenLastCalledWith({
        limit: 12,
        category: 'concert',
        minPrice: 5000,
        maxPrice: 10000,
      });
    });
  });

  it('prefetches event details on EventCard hover', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [FIRST_EVENT],
      nextCursor: null,
      hasMore: false,
    });
    const prefetchSpy = vi.spyOn(eventsApi, 'fetchEventById').mockResolvedValue(FIRST_EVENT);

    renderHome();
    const cardTitle = await screen.findByText('Rockfest Night');
    const article = cardTitle.closest('article');
    expect(article).not.toBeNull();
    if (article) {
      fireEvent.mouseEnter(article);
    }

    await waitFor(() => {
      expect(prefetchSpy).toHaveBeenCalledWith('evt-1');
    });
  });
});
