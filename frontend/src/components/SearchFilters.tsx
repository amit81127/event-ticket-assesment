import { useEffect, useState, type SyntheticEvent } from 'react';
import type { EventCategory } from '../api/types';
import {
  INITIAL_FILTER_VALUES,
  type EventFilterValues,
  type EventSortOption,
} from './eventFilters';

interface SearchFiltersProps {
  values: EventFilterValues;
  onApply: (next: EventFilterValues) => void;
  onSortChange: (sortBy: EventSortOption) => void;
  onReset: () => void;
}

export function SearchFilters({ values, onApply, onSortChange, onReset }: SearchFiltersProps) {
  const [draft, setDraft] = useState<EventFilterValues>(values);

  useEffect(() => {
    setDraft(values);
  }, [values]);

  const handleSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    onApply(draft);
  };

  const handleReset = () => {
    setDraft(INITIAL_FILTER_VALUES);
    onReset();
  };

  return (
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
    >
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2">
          <label
            htmlFor="filter-q"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            Search
          </label>
          <input
            id="filter-q"
            type="text"
            value={draft.q}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, q: e.target.value }));
            }}
            placeholder="Event name or venue..."
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label
            htmlFor="filter-category"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            Category
          </label>
          <select
            id="filter-category"
            value={draft.category}
            onChange={(e) => {
              setDraft((prev) => ({
                ...prev,
                category: e.target.value as EventCategory | '',
              }));
            }}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="">All categories</option>
            <option value="concert">Concert</option>
            <option value="conference">Conference</option>
            <option value="sports">Sports</option>
            <option value="theatre">Theatre</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-sort"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            Sort by
          </label>
          <select
            id="filter-sort"
            value={values.sortBy}
            onChange={(e) => {
              const nextSort = e.target.value as EventSortOption;
              setDraft((prev) => ({ ...prev, sortBy: nextSort }));
              onSortChange(nextSort);
            }}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="soonest">Soonest first</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-from"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            From date
          </label>
          <input
            id="filter-from"
            type="date"
            value={draft.fromDate}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, fromDate: e.target.value }));
            }}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label
            htmlFor="filter-to"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            To date
          </label>
          <input
            id="filter-to"
            type="date"
            value={draft.toDate}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, toDate: e.target.value }));
            }}
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label
            htmlFor="filter-min-price"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            Min price ($)
          </label>
          <input
            id="filter-min-price"
            type="number"
            min="0"
            step="0.01"
            value={draft.minPriceDollars}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, minPriceDollars: e.target.value }));
            }}
            placeholder="0.00"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>

        <div>
          <label
            htmlFor="filter-max-price"
            className="block text-xs font-semibold uppercase text-slate-600"
          >
            Max price ($)
          </label>
          <input
            id="filter-max-price"
            type="number"
            min="0"
            step="0.01"
            value={draft.maxPriceDollars}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, maxPriceDollars: e.target.value }));
            }}
            placeholder="500.00"
            className="mt-1 block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-end gap-2">
        <button
          type="button"
          onClick={handleReset}
          className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100"
        >
          Reset
        </button>
        <button
          type="submit"
          className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700"
        >
          Apply Filters
        </button>
      </div>
    </form>
  );
}
