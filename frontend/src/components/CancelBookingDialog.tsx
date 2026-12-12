import type { BookingRecord } from '../api/types';
import { ErrorBanner } from './ErrorBanner';

interface CancelBookingDialogProps {
  booking: BookingRecord | null;
  isPending: boolean;
  error: unknown;
  onConfirm: (booking: BookingRecord) => void;
  onClose: () => void;
}

export function CancelBookingDialog({
  booking,
  isPending,
  error,
  onConfirm,
  onClose,
}: CancelBookingDialogProps) {
  if (!booking) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cancel-dialog-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <h2 id="cancel-dialog-title" className="text-lg font-bold text-slate-900">
          Cancel Booking?
        </h2>
        <p className="mt-2 text-sm text-slate-600">
          Are you sure you want to cancel your{' '}
          <span className="font-semibold text-slate-900">
            {booking.tickets} ticket{booking.tickets === 1 ? '' : 's'}
          </span>{' '}
          for <span className="font-semibold text-slate-900">{booking.eventSnapshot.name}</span>?
          Your seats will be released immediately.
        </p>

        {error !== null && error !== undefined && (
          <div className="mt-4">
            <ErrorBanner error={error} />
          </div>
        )}

        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
          >
            Keep Booking
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => {
              onConfirm(booking);
            }}
            className="rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white hover:bg-rose-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPending ? 'Cancelling...' : 'Confirm Cancel'}
          </button>
        </div>
      </div>
    </div>
  );
}
