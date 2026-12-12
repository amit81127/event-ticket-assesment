import { apiDelete, apiGet, apiPost, apiPut } from './client';
import type { EventCategory, PaginatedResponse, PublicEvent } from './types';

export interface EventSearchParams {
  q?: string;
  category?: EventCategory;
  from?: string;
  to?: string;
  minPrice?: number;
  maxPrice?: number;
  sort?: 'startsAt' | 'price_asc' | 'price_desc';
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
  imageUrl?: string;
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
  imageUrl?: string;
}

export interface CloudinaryUploadSignature {
  cloudName: string;
  apiKey: string;
  timestamp: number;
  signature: string;
  folder: string;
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
      ...(params.sort ? { sort: params.sort } : {}),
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

export function getEventImageUploadSignature(): Promise<CloudinaryUploadSignature> {
  return apiPost<CloudinaryUploadSignature>('/events/upload-signature');
}

export async function uploadEventImage(file: File): Promise<string> {
  const sig = await getEventImageUploadSignature();
  const formData = new FormData();
  formData.append('file', file);
  formData.append('api_key', sig.apiKey);
  formData.append('timestamp', String(sig.timestamp));
  formData.append('signature', sig.signature);
  formData.append('folder', sig.folder);

  const response = await fetch(`https://api.cloudinary.com/v1_1/${sig.cloudName}/image/upload`, {
    method: 'POST',
    body: formData,
  });

  if (!response.ok) {
    throw new Error('Failed to upload image to Cloudinary');
  }

  const data = (await response.json()) as { secure_url?: string };
  if (!data.secure_url) {
    throw new Error('Cloudinary upload did not return an image URL');
  }
  return data.secure_url;
}
