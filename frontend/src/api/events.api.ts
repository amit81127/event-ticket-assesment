import { apiDelete, apiGet, apiPost, apiPut } from './client';
import type { EventCategory, PaginatedResponse, PublicEvent } from './types';

export interface EventSearchParams {
  q?: string;
  category?: EventCategory;
  from?: string;
  to?: string;
  minPrice?: number;
  maxPrice?: number;
  cursor?: string;
  limit?: number;
}

export interface CreateEventPayload {
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  price: number;
  totalSeats: number;
}

export interface UpdateEventPayload {
  version: number;
  code?: string;
  name?: string;
  venue?: string;
  category?: EventCategory;
  startsAt?: string;
  price?: number;
  totalSeats?: number;
}

function hasSearchFilters(params: EventSearchParams): boolean {
  return Boolean(
    params.q ||
    params.category ||
    params.from ||
    params.to ||
    params.minPrice !== undefined ||
    params.maxPrice !== undefined,
  );
}

export function fetchEvents(
  params: EventSearchParams = {},
): Promise<PaginatedResponse<PublicEvent>> {
  const endpoint = hasSearchFilters(params) ? '/events/search' : '/events';
  return apiGet<PaginatedResponse<PublicEvent>>(endpoint, {
    params: {
      ...(params.q ? { q: params.q } : {}),
      ...(params.category ? { category: params.category } : {}),
      ...(params.from ? { from: params.from } : {}),
      ...(params.to ? { to: params.to } : {}),
      ...(params.minPrice !== undefined ? { minPrice: params.minPrice } : {}),
      ...(params.maxPrice !== undefined ? { maxPrice: params.maxPrice } : {}),
      ...(params.cursor ? { cursor: params.cursor } : {}),
      ...(params.limit !== undefined ? { limit: params.limit } : {}),
    },
  });
}

export async function fetchEventById(id: string): Promise<PublicEvent> {
  const data = await apiGet<{ event: PublicEvent }>(`/events/${id}`);
  return data.event;
}

export async function createEvent(payload: CreateEventPayload): Promise<PublicEvent> {
  const data = await apiPost<{ event: PublicEvent }>('/events', payload);
  return data.event;
}

export async function updateEvent(id: string, payload: UpdateEventPayload): Promise<PublicEvent> {
  const data = await apiPut<{ event: PublicEvent }>(`/events/${id}`, payload);
  return data.event;
}

export async function addEventSeats(id: string, seats: number): Promise<PublicEvent> {
  const data = await apiPost<{ event: PublicEvent }>(`/events/${id}/add-seats`, { seats });
  return data.event;
}

export function deleteEvent(id: string): Promise<{ action: 'deleted' | 'archived' }> {
  return apiDelete<{ action: 'deleted' | 'archived' }>(`/events/${id}`);
}
