import { getErrorMessage } from '../api/client';

interface ErrorBannerProps {
  error?: unknown;
  message?: string;
  onRetry?: () => void;
}

export function ErrorBanner({ error, message, onRetry }: ErrorBannerProps) {
  const displayMessage = message ?? getErrorMessage(error);

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
    >
      <p className="font-medium">{displayMessage}</p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-rose-300 bg-white px-3 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
        >
          Retry
        </button>
      )}
    </div>
  );
}
