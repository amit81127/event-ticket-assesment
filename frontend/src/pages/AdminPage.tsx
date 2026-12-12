import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminBookingAudit } from '../api/bookings.api';
import { fetchEvents } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import { AddSeatsModal } from '../components/AddSeatsModal';
import { AdminEventModal } from '../components/AdminEventModal';
import { AdminLayout } from '../components/AdminLayout';
import { DeleteEventDialog } from '../components/DeleteEventDialog';
import { ErrorBanner } from '../components/ErrorBanner';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { useToast } from '../components/toastContext';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

export function AdminPage() {
  const [eventModalOpen, setEventModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<PublicEvent | null>(null);
  const [modalKey, setModalKey] = useState(0);
  const [addSeatsTarget, setAddSeatsTarget] = useState<PublicEvent | null>(null);
  const [addSeatsKey, setAddSeatsKey] = useState(0);
  const [deleteTarget, setDeleteTarget] = useState<PublicEvent | null>(null);
  const [deleteKey, setDeleteKey] = useState(0);
  const [successNotice, setSuccessNotice] = useState<string | null>(null);
  const { showToast } = useToast();

  const auditStatsQuery = useQuery({
    queryKey: ['bookings', 'audit', 'stats'],
    queryFn: () => fetchAdminBookingAudit({ limit: 50 }),
    staleTime: 15_000,
    retry: false,
  });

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
    queryKey: ['events', 'admin'],
    queryFn: ({ pageParam }) =>
      fetchEvents({
        limit: 20,
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 10_000,
  });

  const events = useMemo(() => data?.pages.flatMap((page) => page.items) ?? [], [data]);
  const totalAvailableSeats = useMemo(
    () => events.reduce((sum, evt) => sum + evt.availableSeats, 0),
    [events],
  );
  const auditItems = useMemo(() => auditStatsQuery.data?.items ?? [], [auditStatsQuery.data]);
  const totalBookingsStat = auditItems.length;
  const uniqueUsersStat = useMemo(
    () => new Set(auditItems.map((item) => item.userId)).size,
    [auditItems],
  );

  const openCreateModal = () => {
    setEditingEvent(null);
    setModalKey((prev) => prev + 1);
    setEventModalOpen(true);
  };

  const openEditModal = (event: PublicEvent) => {
    setEditingEvent(event);
    setModalKey((prev) => prev + 1);
    setEventModalOpen(true);
  };

  const openAddSeatsModal = (event: PublicEvent) => {
    setAddSeatsTarget(event);
    setAddSeatsKey((prev) => prev + 1);
  };

  const openDeleteDialog = (event: PublicEvent) => {
    setDeleteTarget(event);
    setDeleteKey((prev) => prev + 1);
  };

  return (
    <AdminLayout>
      <section className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold tracking-tight text-[#17212B]">Admin Dashboard</h1>
            <p className="text-sm text-[#718096]">
              Create and update events, and manage seat capacity.
            </p>
          </div>

          <button
            type="button"
            onClick={openCreateModal}
            className="rounded-xl bg-[#E63946] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-[#cf2e3a]"
          >
            Create Event
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#718096]">Events</p>
            <p className="mt-1 text-2xl font-extrabold text-[#17212B]">{events.length}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#718096]">
              Available Seats
            </p>
            <p className="mt-1 text-2xl font-extrabold text-[#258F91]">
              {totalAvailableSeats} seats
            </p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#718096]">Bookings</p>
            <p className="mt-1 text-2xl font-extrabold text-[#17212B]">{totalBookingsStat}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-xs font-semibold uppercase tracking-wide text-[#718096]">Users</p>
            <p className="mt-1 text-2xl font-extrabold text-[#142B3B]">{uniqueUsersStat}</p>
          </div>
        </div>

        {successNotice && (
          <div
            role="status"
            className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"
          >
            {successNotice}
          </div>
        )}

        {isLoading && <LoadingSpinner label="Loading events..." />}

        {isError && (
          <ErrorBanner
            error={error}
            onRetry={() => {
              void refetch();
            }}
          />
        )}

        {!isLoading && !isError && events.length === 0 && (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-base font-semibold text-slate-900">No upcoming events yet</p>
            <p className="mt-1 text-sm text-slate-600">
              Create your first event to open ticket bookings.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-4 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
            >
              Create Event
            </button>
          </div>
        )}

        {events.length > 0 && (
          <>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      Event
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Starts At
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Price
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Total
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Booked
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Available
                    </th>
                    <th scope="col" className="px-4 py-3 text-right">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {events.map((event) => {
                    const bookedSeats = event.totalSeats - event.availableSeats;
                    return (
                      <tr key={event.id} className="hover:bg-slate-50">
                        <td className="px-4 py-3">
                          <div className="font-semibold text-slate-900">{event.name}</div>
                          <div className="text-xs text-slate-500">
                            <span className="font-mono">{event.code}</span> • {event.venue} •{' '}
                            <span className="capitalize">{event.category}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-600">
                          {formatEventDateTime(event.startsAt)}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 font-medium text-slate-900">
                          {formatPriceCents(event.price)}
                        </td>
                        <td className="px-4 py-3 text-slate-700">{event.totalSeats}</td>
                        <td className="px-4 py-3 text-slate-700">{bookedSeats}</td>
                        <td className="px-4 py-3 font-semibold text-emerald-700">
                          {event.availableSeats}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-2">
                            <Link
                              to={`/admin/events/${event.id}/bookings`}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              Bookings
                            </Link>
                            <button
                              type="button"
                              onClick={() => {
                                openEditModal(event);
                              }}
                              className="rounded-md border border-slate-300 bg-white px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                openAddSeatsModal(event);
                              }}
                              className="rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                            >
                              Add Seats
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                openDeleteDialog(event);
                              }}
                              className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {hasNextPage && (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  disabled={isFetchingNextPage}
                  onClick={() => {
                    void fetchNextPage();
                  }}
                  className="rounded-lg border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-60"
                >
                  {isFetchingNextPage ? 'Loading more...' : 'Load More'}
                </button>
              </div>
            )}
          </>
        )}

        <AdminEventModal
          key={`event-modal-${String(modalKey)}`}
          event={editingEvent}
          isOpen={eventModalOpen}
          onClose={() => {
            setEventModalOpen(false);
          }}
          onSuccess={(saved, mode) => {
            setEventModalOpen(false);
            const msg =
              mode === 'create'
                ? `Created event "${saved.name}" (${saved.code}).`
                : `Updated event "${saved.name}" (v${String(saved.version)}).`;
            setSuccessNotice(msg);
            showToast(msg, 'success');
          }}
        />

        <AddSeatsModal
          key={`seats-modal-${String(addSeatsKey)}`}
          event={addSeatsTarget}
          onClose={() => {
            setAddSeatsTarget(null);
          }}
          onSuccess={(updated, added) => {
            setAddSeatsTarget(null);
            setSuccessNotice(
              `Added ${String(added)} seats to "${updated.name}". Available: ${String(updated.availableSeats)}.`,
            );
          }}
        />

        <DeleteEventDialog
          key={`delete-modal-${String(deleteKey)}`}
          event={deleteTarget}
          onClose={() => {
            setDeleteTarget(null);
          }}
          onSuccess={(deletedEvent, action) => {
            setDeleteTarget(null);
            const msg =
              action === 'deleted'
                ? `Deleted event "${deletedEvent.name}" (${deletedEvent.code}).`
                : `Archived event "${deletedEvent.name}" (${deletedEvent.code}) while preserving booking history.`;
            setSuccessNotice(msg);
            showToast(msg, 'success');
          }}
        />
      </section>
    </AdminLayout>
  );
}

export default AdminPage;
