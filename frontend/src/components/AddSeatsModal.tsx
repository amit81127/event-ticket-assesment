import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type SyntheticEvent } from 'react';
import { addEventSeats } from '../api/events.api';
import type { PublicEvent } from '../api/types';
import { ErrorBanner } from './ErrorBanner';

interface AddSeatsModalProps {
  event: PublicEvent | null;
  onClose: () => void;
  onSuccess: (updated: PublicEvent, addedSeats: number) => void;
}

export function AddSeatsModal({ event, onClose, onSuccess }: AddSeatsModalProps) {
  const queryClient = useQueryClient();
  const [seatsInput, setSeatsInput] = useState('10');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);

  const mutation = useMutation({
    mutationFn: ({ id, seats }: { id: string; seats: number }) => addEventSeats(id, seats),
    onSuccess: (updated, variables) => {
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['event', updated.id] });
      onSuccess(updated, variables.seats);
    },
  });

  if (!event) {
    return null;
  }

  const bookedSeats = event.totalSeats - event.availableSeats;
  const parsedSeats = Number(seatsInput);
  const validSeats = Number.isInteger(parsedSeats) && parsedSeats >= 1 ? parsedSeats : 0;

  const handleContinue = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setValidationError(null);

    if (!Number.isInteger(parsedSeats) || parsedSeats < 1) {
      setValidationError('Please enter at least 1 seat to add.');
      return;
    }

    if (!confirming) {
      setConfirming(true);
      return;
    }

    mutation.mutate({ id: event.id, seats: parsedSeats });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-seats-modal-title"
    >
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="add-seats-modal-title" className="text-lg font-bold text-slate-900">
              Add Seats — {event.name}
            </h2>
            <p className="mt-1 text-xs text-slate-500">
              Total: {event.totalSeats} • Booked: {bookedSeats} • Available: {event.availableSeats}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close add seats modal"
            className="rounded-md px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <form noValidate onSubmit={handleContinue} className="mt-5 space-y-4">
          {validationError && <ErrorBanner message={validationError} />}
          {mutation.isError && <ErrorBanner error={mutation.error} />}

          <div>
            <label htmlFor="add-seats-count" className="block text-sm font-medium text-slate-700">
              Seats to add
            </label>
            <input
              id="add-seats-count"
              type="number"
              min={1}
              step={1}
              value={seatsInput}
              onChange={(e) => {
                setSeatsInput(e.target.value);
                setValidationError(null);
                setConfirming(false);
              }}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            New total capacity:{' '}
            <span className="font-semibold text-slate-900">{event.totalSeats + validSeats}</span> •
            New available seats:{' '}
            <span className="font-semibold text-emerald-700">
              {event.availableSeats + validSeats}
            </span>
          </div>

          {confirming && (
            <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs font-medium text-amber-900">
              Confirm adding {validSeats} seat{validSeats === 1 ? '' : 's'} to{' '}
              <span className="font-semibold">{event.code}</span>?
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              disabled={mutation.isPending}
              onClick={() => {
                if (confirming) {
                  setConfirming(false);
                } else {
                  onClose();
                }
              }}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              {confirming ? 'Back' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={mutation.isPending}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {mutation.isPending ? 'Adding...' : confirming ? 'Confirm Add Seats' : 'Add Seats'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
