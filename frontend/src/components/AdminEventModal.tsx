import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type ChangeEvent, type SyntheticEvent } from 'react';
import { ApiError } from '../api/client';
import { createEvent, updateEvent, uploadEventImage } from '../api/events.api';
import type { EventCategory, PublicEvent } from '../api/types';
import { toLocalDateTimeInputValue } from '../utils/format';
import { ErrorBanner } from './ErrorBanner';

interface AdminEventModalProps {
  event: PublicEvent | null;
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (saved: PublicEvent, mode: 'create' | 'edit') => void;
}

export function AdminEventModal({ event, isOpen, onClose, onSuccess }: AdminEventModalProps) {
  const queryClient = useQueryClient();
  const isEdit = event !== null;
  const soldSeats = event ? event.totalSeats - event.availableSeats : 0;

  const [code, setCode] = useState(event?.code ?? '');
  const [name, setName] = useState(event?.name ?? '');
  const [venue, setVenue] = useState(event?.venue ?? '');
  const [category, setCategory] = useState<EventCategory>(event?.category ?? 'concert');
  const [startsAtLocal, setStartsAtLocal] = useState(
    event ? toLocalDateTimeInputValue(event.startsAt) : '',
  );
  const [priceDollars, setPriceDollars] = useState(event ? (event.price / 100).toFixed(2) : '');
  const [totalSeatsInput, setTotalSeatsInput] = useState(event ? String(event.totalSeats) : '100');
  const [imageUrl, setImageUrl] = useState(event?.imageUrl ?? '');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [validationError, setValidationError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: (payload: {
      code: string;
      name: string;
      venue: string;
      category: EventCategory;
      startsAt: string;
      price: number;
      totalSeats: number;
      imageUrl?: string;
    }) =>
      event ? updateEvent(event.id, { version: event.version, ...payload }) : createEvent(payload),
    onSuccess: (saved) => {
      void queryClient.invalidateQueries({ queryKey: ['events'] });
      void queryClient.invalidateQueries({ queryKey: ['event', saved.id] });
      onSuccess(saved, isEdit ? 'edit' : 'create');
    },
    onError: (err) => {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        void queryClient.invalidateQueries({ queryKey: ['events'] });
      }
    },
  });

  if (!isOpen) {
    return null;
  }

  const handleImageFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) {
      return;
    }
    setUploadError(null);
    setIsUploadingImage(true);
    try {
      const uploadedUrl = await uploadEventImage(file);
      setImageUrl(uploadedUrl);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Failed to upload event image.');
    } finally {
      setIsUploadingImage(false);
    }
  };

  const handleSubmit = (e: SyntheticEvent<HTMLFormElement>) => {
    e.preventDefault();
    setValidationError(null);

    const trimmedCode = code.trim();
    const trimmedName = name.trim();
    const trimmedVenue = venue.trim();
    if (!trimmedCode || !trimmedName || !trimmedVenue) {
      setValidationError('Code, name, and venue are required.');
      return;
    }

    const parsedDate = new Date(startsAtLocal);
    if (!startsAtLocal || Number.isNaN(parsedDate.getTime())) {
      setValidationError('Please enter a valid event date and time.');
      return;
    }
    if (parsedDate.getTime() <= Date.now()) {
      setValidationError('Event start time must be in the future.');
      return;
    }

    const parsedPrice = Number(priceDollars);
    if (priceDollars.trim() === '' || !Number.isFinite(parsedPrice) || parsedPrice < 0) {
      setValidationError('Please enter a valid non-negative ticket price.');
      return;
    }

    const parsedSeats = Number(totalSeatsInput);
    if (!Number.isInteger(parsedSeats) || parsedSeats < 1) {
      setValidationError('Total seats must be a whole number of at least 1.');
      return;
    }
    if (isEdit && parsedSeats < soldSeats) {
      setValidationError(
        `Total seats cannot be less than ${String(soldSeats)} seats already sold.`,
      );
      return;
    }

    mutation.mutate({
      code: trimmedCode,
      name: trimmedName,
      venue: trimmedVenue,
      category,
      startsAt: parsedDate.toISOString(),
      price: Math.round(parsedPrice * 100),
      totalSeats: parsedSeats,
      ...(imageUrl.trim() ? { imageUrl: imageUrl.trim() } : isEdit ? { imageUrl: '' } : {}),
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-event-modal-title"
    >
      <div className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="admin-event-modal-title" className="text-xl font-bold text-slate-900">
              {isEdit ? `Edit ${event.name}` : 'Create Event'}
            </h2>
            {isEdit && (
              <p className="mt-1 text-xs text-slate-500">
                Version {event.version} • {soldSeats} booked / {event.availableSeats} available
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close event modal"
            className="rounded-md px-2 py-1 text-sm font-semibold text-slate-500 hover:bg-slate-100"
          >
            ✕
          </button>
        </div>

        <form noValidate onSubmit={handleSubmit} className="mt-5 space-y-4">
          {validationError && <ErrorBanner message={validationError} />}
          {mutation.isError && <ErrorBanner error={mutation.error} />}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="event-code" className="block text-sm font-medium text-slate-700">
                Event Code
              </label>
              <input
                id="event-code"
                type="text"
                value={code}
                onChange={(e) => {
                  setCode(e.target.value);
                }}
                placeholder="ROCK-2027"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="event-category" className="block text-sm font-medium text-slate-700">
                Category
              </label>
              <select
                id="event-category"
                value={category}
                onChange={(e) => {
                  setCategory(e.target.value as EventCategory);
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              >
                <option value="concert">Concert</option>
                <option value="conference">Conference</option>
                <option value="sports">Sports</option>
                <option value="theatre">Theatre</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="event-name" className="block text-sm font-medium text-slate-700">
              Event Name
            </label>
            <input
              id="event-name"
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
              }}
              placeholder="Summer Rock Festival"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="event-venue" className="block text-sm font-medium text-slate-700">
              Venue
            </label>
            <input
              id="event-venue"
              type="text"
              value={venue}
              onChange={(e) => {
                setVenue(e.target.value);
              }}
              placeholder="Madison Square Garden"
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div>
            <label htmlFor="event-starts-at" className="block text-sm font-medium text-slate-700">
              Date &amp; Time (Local)
            </label>
            <input
              id="event-starts-at"
              type="datetime-local"
              value={startsAtLocal}
              onChange={(e) => {
                setStartsAtLocal(e.target.value);
              }}
              className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="event-price" className="block text-sm font-medium text-slate-700">
                Price ($)
              </label>
              <input
                id="event-price"
                type="number"
                min="0"
                step="0.01"
                value={priceDollars}
                onChange={(e) => {
                  setPriceDollars(e.target.value);
                }}
                placeholder="49.99"
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <div>
              <label
                htmlFor="event-total-seats"
                className="block text-sm font-medium text-slate-700"
              >
                Total Seats
              </label>
              <input
                id="event-total-seats"
                type="number"
                min={isEdit ? Math.max(1, soldSeats) : 1}
                step={1}
                value={totalSeatsInput}
                onChange={(e) => {
                  setTotalSeatsInput(e.target.value);
                }}
                className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>
          </div>

          <div>
            <label htmlFor="event-image-file" className="block text-sm font-medium text-slate-700">
              Event Image (Cloudinary)
            </label>
            <input
              id="event-image-file"
              type="file"
              accept="image/*"
              disabled={isUploadingImage || mutation.isPending}
              onChange={(e) => {
                void handleImageFileChange(e);
              }}
              className="mt-1 block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-indigo-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-indigo-700 hover:file:bg-indigo-100"
            />
            {isUploadingImage ? (
              <p className="mt-1 text-xs text-indigo-600">Uploading image...</p>
            ) : null}
            {uploadError ? <p className="mt-1 text-xs text-rose-600">{uploadError}</p> : null}
            {imageUrl ? (
              <div className="mt-2 flex items-center gap-3">
                <img
                  src={imageUrl}
                  alt="Event preview"
                  className="h-16 w-24 rounded-lg border border-slate-200 object-cover"
                />
                <button
                  type="button"
                  onClick={() => {
                    setImageUrl('');
                  }}
                  className="text-xs font-medium text-rose-600 hover:underline"
                >
                  Remove image
                </button>
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={onClose}
              disabled={mutation.isPending || isUploadingImage}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-60"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={mutation.isPending || isUploadingImage}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {mutation.isPending ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Event'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
