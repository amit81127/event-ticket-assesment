import type { EventCategory } from '../api/types';

export type EventSortOption = 'soonest' | 'price-asc' | 'price-desc';

export interface EventFilterValues {
  q: string;
  category: EventCategory | '';
  fromDate: string;
  toDate: string;
  minPriceDollars: string;
  maxPriceDollars: string;
  sortBy: EventSortOption;
}

export const INITIAL_FILTER_VALUES: EventFilterValues = {
  q: '',
  category: '',
  fromDate: '',
  toDate: '',
  minPriceDollars: '',
  maxPriceDollars: '',
  sortBy: 'soonest',
};
