import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { cancelEventBookings } from '../api/bookings.api';
import { ApiError } from '../api/client';
import { deleteEvent } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import { ErrorBanner } from './ErrorBanner';

interface DeleteEventDialogProps {
  event: PublicEvent | null;
  onClose: () => void;
  onSuccess: (event: PublicEvent, action: 'deleted' | 'archived') => void;
}

export function DeleteEventDialog({ event, onClose, onSuccess }: DeleteEventDialogProps) {
  const queryClient = useQueryClient();
  const [bulkCancelInfo, setBulkCancelInfo] = useState<string | null>(null);

  const deleteMutation = useMutation({
    mutationFn: (eventId: string) => deleteEvent(eventId),
    onSuccess: (result) => {
      if (!event) {
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['event', event.id] });
      onSuccess(event, result.action);
    },
  });

  const bulkCancelMutation = useMutation({
    mutationFn: (eventId: string) => cancelEventBookings(eventId),
    onSuccess: (result) => {
      deleteMutation.reset();
      setBulkCancelInfo(
        `Cancelled ${String(result.cancelledCount)} confirmed booking${result.cancelledCount === 1 ? '' : 's'} (restored ${String(result.restoredSeats)} seats). You can now delete or archive this event.`,
      );
      void queryClient.invalidateQueries({ queryKey: ['bookings'] });
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      if (event) {
        void queryClient.invalidateQueries({ queryKey: ['event', event.id] });
      }
    },
  });

  if (!event) {
    return null;
  }

  const hasConfirmedBookingsConflict =
    deleteMutation.error instanceof ApiError &&
    deleteMutation.error.code === 'EVENT_HAS_CONFIRMED_BOOKINGS';
  const isPending = deleteMutation.isPending || bulkCancelMutation.isPending;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-event-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <h2 id="delete-event-dialog-title" className="text-lg font-bold text-slate-900">
          Delete or Archive Event?
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Are you sure you want to delete{' '}
          <span className="font-semibold text-slate-900">{event.name}</span> (
          <span className="font-mono text-xs">{event.code}</span>)? Events with zero bookings are
          permanently deleted; events with cancelled bookings are archived.
        </p>

        {bulkCancelInfo && (
          <div
            role="status"
            className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800"
          >
            {bulkCancelInfo}
          </div>
        )}

        {deleteMutation.isError && !hasConfirmedBookingsConflict && (
          <div className="mt-4">
            <ErrorBanner error={deleteMutation.error} />
          </div>
        )}

        {bulkCancelMutation.isError && (
          <div className="mt-4">
            <ErrorBanner error={bulkCancelMutation.error} />
          </div>
        )}

        {hasConfirmedBookingsConflict && (
          <div
            role="alert"
            className="mt-4 space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900"
          >
            <p className="font-semibold">
              This event has confirmed bookings. Cancel all confirmed bookings before deleting or
              archiving.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={isPending}
                onClick={() => {
                  bulkCancelMutation.mutate(event.id);
                }}
                className="rounded-md bg-amber-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-amber-800 disabled:opacity-60"
              >
                {bulkCancelMutation.isPending
                  ? 'Cancelling bookings...'
                  : 'Cancel All Confirmed Bookings'}
              </button>
              <Link
                to={`/admin/events/${event.id}/bookings`}
                onClick={onClose}
                className="rounded-md border border-amber-300 bg-white px-3 py-1.5 text-xs font-semibold text-amber-900 hover:bg-amber-100"
              >
                View Event Bookings
              </Link>
            </div>
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              deleteMutation.mutate(event.id);
            }}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {deleteMutation.isPending ? 'Deleting...' : 'Delete / Archive Event'}
          </button>
        </div>
      </div>
    </div>
  );
}
