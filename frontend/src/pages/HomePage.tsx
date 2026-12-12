import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { fetchEvents, type EventSearchParams } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import { ErrorBanner } from '../components/ErrorBanner';
import { EventCard } from '../components/EventCard';
import {
  INITIAL_FILTER_VALUES,
  type EventFilterValues,
  type EventSortOption,
} from '../components/eventFilters';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { SearchFilters } from '../components/SearchFilters';

const PAGE_LIMIT = 12;

function toSearchParams(filters: EventFilterValues): EventSearchParams {
  const params: EventSearchParams = { limit: PAGE_LIMIT };

  const q = filters.q.trim();
  if (q) {
    params.q = q;
  }
  if (filters.category) {
    params.category = filters.category;
  }
  if (filters.fromDate) {
    const from = new Date(`${filters.fromDate}T00:00:00`);
    if (!Number.isNaN(from.getTime())) {
      params.from = from.toISOString();
    }
  }
  if (filters.toDate) {
    const to = new Date(`${filters.toDate}T23:59:59.999`);
    if (!Number.isNaN(to.getTime())) {
      params.to = to.toISOString();
    }
  }
  if (filters.minPriceDollars.trim() !== '') {
    const num = Number(filters.minPriceDollars);
    if (Number.isFinite(num) && num >= 0) {
      params.minPrice = Math.round(num * 100);
    }
  }
  if (filters.maxPriceDollars.trim() !== '') {
    const num = Number(filters.maxPriceDollars);
    if (Number.isFinite(num) && num >= 0) {
      params.maxPrice = Math.round(num * 100);
    }
  }

  return params;
}

function sortEvents(events: PublicEvent[], sortBy: EventSortOption): PublicEvent[] {
  if (sortBy === 'soonest') {
    return events;
  }
  return [...events].sort((a, b) =>
    sortBy === 'price-asc' ? a.price - b.price : b.price - a.price,
  );
}

export function HomePage() {
  const [filters, setFilters] = useState<EventFilterValues>(INITIAL_FILTER_VALUES);
  const queryParams = useMemo(() => toSearchParams(filters), [filters]);

  const {
    data,
    isLoading,
    isError,
    error,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    refetch,
  } = useInfiniteQuery({
    queryKey: ['events', queryParams],
    queryFn: ({ pageParam }) =>
      fetchEvents({
        ...queryParams,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 15_000,
    placeholderData: keepPreviousData,
  });

  const allEvents = useMemo(() => {
    const raw = data?.pages.flatMap((page) => page.items) ?? [];
    return sortEvents(raw, filters.sortBy);
  }, [data, filters.sortBy]);

  return (
    <section className="space-y-6">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl">
          Upcoming Events
        </h1>
        <p className="text-sm text-slate-600">
          Browse upcoming concerts, conferences, sports, and theatre events.
        </p>
      </div>

      <SearchFilters
        values={filters}
        onApply={(next) => {
          setFilters(next);
        }}
        onSortChange={(sortBy) => {
          setFilters((prev) => ({ ...prev, sortBy }));
        }}
        onReset={() => {
          setFilters(INITIAL_FILTER_VALUES);
        }}
      />

      {isLoading && <LoadingSpinner label="Loading upcoming events..." />}

      {isError && (
        <ErrorBanner
          error={error}
          onRetry={() => {
            void refetch();
          }}
        />
      )}

      {!isLoading && !isError && allEvents.length === 0 && (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
          <p className="text-base font-semibold text-slate-900">No upcoming events found</p>
          <p className="mt-1 text-sm text-slate-600">
            Try adjusting your search keywords, category, dates, or price range.
          </p>
          <button
            type="button"
            onClick={() => {
              setFilters(INITIAL_FILTER_VALUES);
            }}
            className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
          >
            Clear filters
          </button>
        </div>
      )}

      {allEvents.length > 0 && (
        <>
          <div className="grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
            {allEvents.map((event) => (
              <EventCard key={event.id} event={event} />
            ))}
          </div>

          {hasNextPage && (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                disabled={isFetchingNextPage}
                onClick={() => {
                  void fetchNextPage();
                }}
                className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Loading more...' : 'Load More'}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
