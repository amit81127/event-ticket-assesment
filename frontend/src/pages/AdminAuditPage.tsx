import { useInfiniteQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { fetchAdminBookingAudit } from '../api/bookings.api';
import type { BookingStatus } from '../api/types';
import { ErrorBanner } from '../components/ErrorBanner';
import { AdminLayout } from '../components/AdminLayout';
import { LoadingSpinner } from '../components/LoadingSpinner';
import { formatEventDateTime, formatPriceCents } from '../utils/format';

export function AdminAuditPage() {
  const [statusFilter, setStatusFilter] = useState<BookingStatus | ''>('');

  const auditQuery = useInfiniteQuery({
    queryKey: ['bookings', 'audit', statusFilter],
    queryFn: ({ pageParam }) =>
      fetchAdminBookingAudit({
        limit: 20,
        ...(statusFilter ? { status: statusFilter } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.nextCursor ? lastPage.nextCursor : undefined,
    staleTime: 10_000,
  });

  const records = useMemo(
    () => auditQuery.data?.pages.flatMap((page) => page.items) ?? [],
    [auditQuery.data],
  );

  return (
    <AdminLayout>
      <section className="space-y-6">
        <div className="space-y-1">
          <Link to="/admin" className="text-sm font-medium text-indigo-600 hover:text-indigo-500">
            ← Back to Admin Dashboard
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">
            User &amp; Ticket Audit Log
          </h1>
          <p className="text-sm text-slate-600">
            Complete audit trail of users, ticket purchases, cancellations, and booking metadata.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex items-center gap-3">
            <label htmlFor="audit-status-filter" className="text-sm font-medium text-slate-700">
              Status
            </label>
            <select
              id="audit-status-filter"
              aria-label="Filter audit log by status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value as BookingStatus | '');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">All statuses</option>
              <option value="confirmed">Confirmed</option>
              <option value="cancelled">Cancelled</option>
            </select>
          </div>

          <p className="text-sm text-slate-600">
            Showing <span className="font-semibold text-slate-900">{records.length}</span> record
            {records.length === 1 ? '' : 's'}
          </p>
        </div>

        {auditQuery.isLoading ? (
          <LoadingSpinner label="Loading ticket audit log..." />
        ) : auditQuery.isError ? (
          <ErrorBanner
            message={
              auditQuery.error instanceof Error
                ? auditQuery.error.message
                : 'Failed to load ticket audit log.'
            }
            onRetry={() => {
              void auditQuery.refetch();
            }}
          />
        ) : records.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <p className="text-base font-semibold text-slate-900">No ticket audit records found.</p>
            <p className="mt-1 text-sm text-slate-600">
              {statusFilter
                ? 'Try clearing the status filter to view all ticket activity.'
                : 'Ticket bookings and cancellations will appear here.'}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
              <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
                <thead className="bg-slate-50 text-xs font-semibold uppercase text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-3">
                      User
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Event
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Tickets &amp; Total
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-3">
                      Audit Details
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {records.map((record) => (
                    <tr key={record.id} className="align-top hover:bg-slate-50">
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {record.userEmail ?? 'Unknown user'}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500">
                          <span className="font-mono">{record.userId}</span>
                          {record.userRole ? (
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium capitalize text-slate-700">
                              {record.userRole}
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {record.eventSnapshot.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          <span className="font-mono">{record.eventSnapshot.code}</span> ·{' '}
                          {record.eventSnapshot.venue}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatEventDateTime(record.eventSnapshot.startsAt)}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {record.tickets} ticket{record.tickets === 1 ? '' : 's'}
                        </div>
                        <div className="text-xs text-slate-500">
                          {formatPriceCents(record.unitPrice)} each
                        </div>
                        <div className="font-medium text-slate-900">
                          {formatPriceCents(record.totalPrice)}
                        </div>
                      </td>

                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${
                            record.status === 'confirmed'
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {record.status}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-xs text-slate-600">
                        <div>
                          Booking: <span className="font-mono">{record.id}</span>
                        </div>
                        <div>Booked: {formatEventDateTime(record.bookedAt)}</div>
                        {record.cancelledAt ? (
                          <div>Cancelled: {formatEventDateTime(record.cancelledAt)}</div>
                        ) : null}
                        {record.idempotencyKey ? (
                          <div>
                            Idempotency: <span className="font-mono">{record.idempotencyKey}</span>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {auditQuery.hasNextPage ? (
              <div className="flex justify-center pt-2">
                <button
                  type="button"
                  onClick={() => {
                    void auditQuery.fetchNextPage();
                  }}
                  disabled={auditQuery.isFetchingNextPage}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  {auditQuery.isFetchingNextPage ? 'Loading more...' : 'Load More'}
                </button>
              </div>
            ) : null}
          </div>
        )}
      </section>
    </AdminLayout>
  );
}

export default AdminAuditPage;
