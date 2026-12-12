import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import gsap from 'gsap';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchEvents, type EventSearchParams } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import heroFestivalImg from '../assets/hero-festival.jpg';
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

export function HomePage() {
  usePageMeta(
    'Eventix — Your Gateway to Festivals & Events',
    'Discover and book tickets for upcoming live concerts, music festivals, conferences, sports, and theatre events.',
  );

  const [filters, setFilters] = useState<EventFilterValues>(INITIAL_FILTER_VALUES);
  const queryParams = useMemo(() => toSearchParams(filters), [filters]);
  const heroRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = heroRef.current;
    if (!container) {
      return;
    }
    try {
      const ctx = gsap.context(() => {
        gsap.fromTo(
          '.hero-stagger',
          { y: 22, opacity: 0 },
          { y: 0, opacity: 1, duration: 0.7, stagger: 0.12, ease: 'power3.out' },
        );
      }, container);
      return () => {
        ctx.revert();
      };
    } catch {
      return undefined;
    }
  }, []);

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

  const popularEvents = useMemo(
    () =>
      [...allEvents].sort(
        (a, b) => b.totalSeats - b.availableSeats - (a.totalSeats - a.availableSeats),
      ),
    [allEvents],
  );

  const nearbyEvents = useMemo(() => [...allEvents].reverse(), [allEvents]);

  const hasActiveFilters = Boolean(
    filters.q.trim() ||
    filters.category ||
    filters.fromDate ||
    filters.toDate ||
    filters.minPriceDollars.trim() ||
    filters.maxPriceDollars.trim(),
  );

  return (
    <div ref={heroRef} className="bg-[#FFFFFF]">
      <section className="relative flex min-h-[520px] items-center justify-center overflow-hidden bg-[#142B3B] px-4 pt-24 pb-28 sm:min-h-[560px]">
        <img
          src={heroFestivalImg}
          alt="Live festival concert crowd"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-[#142B3B]/80 via-[#142B3B]/55 to-[#142B3B]/85"
        />

        <div className="relative z-10 mx-auto max-w-4xl text-center text-white">
          <h1 className="hero-stagger text-3xl font-extrabold tracking-tight sm:text-5xl lg:text-6xl">
            Your Gateway to Festivals &amp; Events
          </h1>
          <p className="hero-stagger mx-auto mt-4 max-w-2xl text-base text-white/90 sm:text-lg">
            From music festivals to local fairs, discover unforgettable experiences near you
          </p>
        </div>
      </section>

      <div className="hero-stagger relative z-20 mx-auto -mt-14 max-w-5xl px-4 sm:px-6">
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
      </div>

      <div className="mx-auto max-w-7xl space-y-14 px-4 py-12 sm:px-6">
        <section id="upcoming-events" className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-2xl font-bold tracking-tight text-[#17212B]">Upcoming Events</h3>
              <p className="text-sm text-[#718096]">
                {hasActiveFilters
                  ? 'Filtered live event catalog'
                  : 'Curated live concerts, conferences, sports, and theatre'}
              </p>
            </div>
            <div className="flex items-center gap-4">
              {hasNextPage ? (
                <button
                  type="button"
                  onClick={() => {
                    void fetchNextPage();
                  }}
                  disabled={isFetchingNextPage}
                  className="text-sm font-semibold text-[#142B3B] hover:text-[#E63946] disabled:opacity-60"
                >
                  {isFetchingNextPage ? 'Loading more...' : 'View more →'}
                </button>
              ) : (
                <Link
                  to="/events"
                  className="text-sm font-semibold text-[#142B3B] hover:text-[#E63946]"
                >
                  View all events →
                </Link>
              )}
            </div>
          </div>

          {isLoading ? (
            <SkeletonRow label="Loading upcoming events..." />
          ) : isError ? (
            <ErrorBanner
              error={error}
              onRetry={() => {
                void refetch();
              }}
            />
          ) : allEvents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-[#F5F7F8] p-10 text-center">
              <p className="text-base font-semibold text-[#17212B]">No upcoming events found</p>
              <p className="mt-1 text-sm text-[#718096]">
                {hasActiveFilters
                  ? 'Try adjusting or resetting your search filters.'
                  : 'Check back soon for new upcoming events.'}
              </p>
            </div>
          ) : (
            <>
              <div
                className={
                  hasActiveFilters
                    ? 'grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4'
                    : 'no-scrollbar flex snap-x gap-5 overflow-x-auto pb-2'
                }
              >
                {allEvents.map((event) => (
                  <EventCard
                    key={event.id}
                    event={event}
                    layout={hasActiveFilters ? 'grid' : 'carousel'}
                  />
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

        {!isLoading && !isError && !hasActiveFilters && allEvents.length > 2 ? (
          <>
            <section id="categories" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-2xl font-bold tracking-tight text-[#17212B]">
                    Popular Events
                  </h3>
                  <p className="text-sm text-[#718096]">Most booked experiences filling up fast</p>
                </div>
              </div>
              <div className="no-scrollbar flex snap-x gap-5 overflow-x-auto pb-2">
                {popularEvents.map((event) => (
                  <EventCard key={`popular-${event.id}`} event={event} layout="carousel" />
                ))}
              </div>
            </section>

            <section id="events-near-you" className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-2xl font-bold tracking-tight text-[#17212B]">
                    Events Near You
                  </h3>
                  <p className="text-sm text-[#718096]">
                    Discover live venues and stages across your city
                  </p>
                </div>
              </div>
              <div className="no-scrollbar flex snap-x gap-5 overflow-x-auto pb-2">
                {nearbyEvents.map((event) => (
                  <EventCard key={`nearby-${event.id}`} event={event} layout="carousel" />
                ))}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </div>
  );
}

export default HomePage;
