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
import { SearchFilters } from '../components/SearchFilters';
import { SkeletonRow } from '../components/SkeletonCard';
import { usePageMeta } from '../utils/usePageMeta';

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
  if (filters.sortBy === 'price-asc') {
    params.sort = 'price_asc';
  } else if (filters.sortBy === 'price-desc') {
    params.sort = 'price_desc';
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

export function EventsPage() {
  usePageMeta(
    'All Events — Eventix',
    'Browse all upcoming concerts, conferences, sports, and theatre events and book tickets online.',
  );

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
    queryKey: ['events', 'catalog', queryParams],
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

  const events = useMemo(() => {
    const raw = data?.pages.flatMap((page) => page.items) ?? [];
    return sortEvents(raw, filters.sortBy);
  }, [data, filters.sortBy]);

  return (
    <section className="space-y-8">
      <div className="space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight text-[#17212B]">All Events</h1>
        <p className="text-sm text-[#718096]">
          Filter and explore all upcoming concerts, conferences, sports, and theatre events.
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

      {isLoading ? (
        <SkeletonRow label="Loading events..." />
      ) : isError ? (
        <ErrorBanner
          error={error}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-[#F5F7F8] p-10 text-center">
          <p className="text-base font-semibold text-[#17212B]">No events found</p>
          <p className="mt-1 text-sm text-[#718096]">
            Try adjusting or resetting your search filters.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {events.map((event) => (
              <EventCard key={event.id} event={event} layout="grid" />
            ))}
          </div>

          {hasNextPage ? (
            <div className="flex justify-center pt-2">
              <button
                type="button"
                onClick={() => {
                  void fetchNextPage();
                }}
                disabled={isFetchingNextPage}
                className="rounded-full border border-slate-300 bg-white px-6 py-2.5 text-sm font-semibold text-[#142B3B] shadow-sm transition-colors hover:bg-[#F5F7F8] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {isFetchingNextPage ? 'Loading more...' : 'Load More'}
              </button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}

export default EventsPage;
