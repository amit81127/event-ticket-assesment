import { useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { fetchEventById } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

interface EventCardProps {
  event: PublicEvent;
  layout?: 'carousel' | 'grid';
}

export function EventCard({ event, layout = 'carousel' }: EventCardProps) {
  const queryClient = useQueryClient();
  const isSoldOut = event.availableSeats === 0;

  const prefetchEvent = () => {
    void queryClient
      .query({
        queryKey: ['event', event.id],
        queryFn: () => fetchEventById(event.id),
        staleTime: 15_000,
      })
      .catch(() => undefined);
  };

  return (
    <article
      onMouseEnter={prefetchEvent}
      onFocus={prefetchEvent}
      className={`group flex flex-col justify-between rounded-2xl border border-slate-100 bg-white p-3 shadow-sm transition-all duration-300 hover:-translate-y-1 hover:shadow-xl ${
        layout === 'carousel' ? 'w-[260px] shrink-0 snap-start sm:w-[280px]' : 'w-full'
      }`}
    >
      <div>
        <Link
          to={`/events/${event.id}`}
          className="relative block aspect-[4/3] w-full overflow-hidden rounded-xl bg-[#142B3B]"
        >
          {event.imageUrl ? (
            <img
              src={event.imageUrl}
              alt={event.name}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center bg-gradient-to-br from-[#142B3B] via-[#1c3d52] to-[#258F91] p-4 text-center text-white">
              <span className="rounded-full bg-white/15 px-3 py-1 text-xs font-semibold uppercase tracking-wider">
                {event.category}
              </span>
              <span className="mt-2 font-mono text-xs text-white/80">{event.code}</span>
            </div>
          )}

          <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
            <span className="rounded-full bg-[#DDF3EA] px-2.5 py-0.5 text-[11px] font-semibold capitalize text-[#258F91] shadow-sm">
              {event.category}
            </span>
          </div>

          {isSoldOut ? (
            <span className="absolute top-2.5 right-2.5 rounded-full bg-[#E63946] px-2.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
              Full
            </span>
          ) : null}
        </Link>

        <div className="mt-3 px-1">
          <h2 className="line-clamp-1 text-base font-bold text-[#17212B] transition-colors group-hover:text-[#E63946]">
            <Link to={`/events/${event.id}`}>{event.name}</Link>
          </h2>

          <p className="mt-1 flex items-center gap-1.5 text-xs text-[#718096]">
            <span aria-hidden="true" className="text-[#258F91]">
              📍
            </span>
            <span className="truncate">{event.venue}</span>
          </p>

          <p className="mt-1 flex items-center gap-1.5 text-xs text-[#718096]">
            <span aria-hidden="true" className="text-[#258F91]">
              📅
            </span>
            <span className="truncate">{formatEventDateTime(event.startsAt)}</span>
          </p>
        </div>
      </div>

      <div className="mt-3 flex items-center justify-between border-t border-slate-100 px-1 pt-3">
        <div>
          <p className="text-sm font-bold text-[#17212B]">{formatPriceCents(event.price)}</p>
          <p
            className={`text-[11px] font-medium ${isSoldOut ? 'text-[#E63946]' : 'text-[#258F91]'}`}
          >
            {isSoldOut
              ? 'Sold out'
              : `${String(event.availableSeats)} / ${String(event.totalSeats)} seats left`}
          </p>
        </div>

        <Link
          to={`/events/${event.id}`}
          className="rounded-full bg-[#F5F7F8] px-3.5 py-1.5 text-xs font-semibold text-[#142B3B] transition-colors hover:bg-[#E63946] hover:text-white"
        >
          View Event
        </Link>
      </div>
    </article>
  );
}
