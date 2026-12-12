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
  const [showAdvanced, setShowAdvanced] = useState(false);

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
      className="rounded-2xl border border-slate-100 bg-white p-4 shadow-xl sm:p-5"
    >
      <div className="grid grid-cols-1 items-center gap-4 md:grid-cols-12">
        <div className="flex items-center gap-3 md:col-span-3 md:border-r md:border-slate-200 md:pr-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DDF3EA] text-[#258F91]"
          >
            📅
          </span>
          <div className="min-w-0 flex-1">
            <label
              htmlFor="filter-from-date"
              className="block text-xs font-semibold text-[#17212B]"
            >
              From Date
            </label>
            <input
              id="filter-from-date"
              type="date"
              value={draft.fromDate}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, fromDate: e.target.value }));
              }}
              className="mt-0.5 block w-full border-0 bg-transparent p-0 text-xs text-[#718096] focus:outline-none focus:ring-0"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 md:col-span-4 md:border-r md:border-slate-200 md:pr-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#DDF3EA] text-[#258F91]"
          >
            📍
          </span>
          <div className="min-w-0 flex-1">
            <label htmlFor="filter-q" className="block text-xs font-semibold text-[#17212B]">
              Search
            </label>
            <input
              id="filter-q"
              type="text"
              value={draft.q}
              onChange={(e) => {
                setDraft((prev) => ({ ...prev, q: e.target.value }));
              }}
              placeholder="Location, venue, or event..."
              className="mt-0.5 block w-full border-0 bg-transparent p-0 text-xs text-[#17212B] placeholder:text-[#718096] focus:outline-none focus:ring-0"
            />
          </div>
        </div>

        <div className="flex items-center gap-3 md:col-span-3">
          <span
            aria-hidden="true"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#FDE8EA] text-[#E63946]"
          >
            ⊞
          </span>
          <div className="min-w-0 flex-1">
            <label htmlFor="filter-category" className="block text-xs font-semibold text-[#17212B]">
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
              className="mt-0.5 block w-full border-0 bg-transparent p-0 text-xs text-[#718096] focus:outline-none focus:ring-0"
            >
              <option value="">All Categories</option>
              <option value="concert">Concert</option>
              <option value="conference">Conference</option>
              <option value="sports">Sports</option>
              <option value="theatre">Theatre</option>
            </select>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 md:col-span-2">
          <button
            type="submit"
            className="w-full rounded-xl bg-[#E63946] px-5 py-3 text-sm font-semibold text-white shadow-sm transition-all hover:bg-[#cf2e3a] hover:shadow-md"
          >
            Search
          </button>
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <button
          type="button"
          onClick={() => {
            setShowAdvanced((prev) => !prev);
          }}
          className="text-xs font-semibold text-[#258F91] hover:underline"
        >
          {showAdvanced ? 'Hide price & sort options ▲' : 'Price range, end date & sort ▼'}
        </button>

        <button
          type="button"
          onClick={handleReset}
          className="text-xs font-semibold text-[#718096] hover:text-[#17212B]"
        >
          Reset
        </button>
      </div>

      <div
        className={`mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2 lg:grid-cols-4 ${
          showAdvanced ? '' : 'hidden sm:grid'
        }`}
      >
        <div>
          <label
            htmlFor="filter-to-date"
            className="block text-[11px] font-semibold uppercase text-[#718096]"
          >
            To Date
          </label>
          <input
            id="filter-to-date"
            type="date"
            value={draft.toDate}
            onChange={(e) => {
              setDraft((prev) => ({ ...prev, toDate: e.target.value }));
            }}
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-[#F5F7F8] px-3 py-1.5 text-xs text-[#17212B] focus:border-[#258F91] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="filter-min-price"
            className="block text-[11px] font-semibold uppercase text-[#718096]"
          >
            Min Price ($)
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
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-[#F5F7F8] px-3 py-1.5 text-xs text-[#17212B] focus:border-[#258F91] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="filter-max-price"
            className="block text-[11px] font-semibold uppercase text-[#718096]"
          >
            Max Price ($)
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
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-[#F5F7F8] px-3 py-1.5 text-xs text-[#17212B] focus:border-[#258F91] focus:outline-none"
          />
        </div>

        <div>
          <label
            htmlFor="filter-sort"
            className="block text-[11px] font-semibold uppercase text-[#718096]"
          >
            Sort By
          </label>
          <select
            id="filter-sort"
            value={draft.sortBy}
            onChange={(e) => {
              const nextSort = e.target.value as EventSortOption;
              setDraft((prev) => ({ ...prev, sortBy: nextSort }));
              onSortChange(nextSort);
            }}
            className="mt-1 block w-full rounded-lg border border-slate-200 bg-[#F5F7F8] px-3 py-1.5 text-xs text-[#17212B] focus:border-[#258F91] focus:outline-none"
          >
            <option value="soonest">Soonest Date</option>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
          </select>
        </div>
      </div>
    </form>
  );
}
