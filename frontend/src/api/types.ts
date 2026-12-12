export type UserRole = 'user' | 'admin';

export interface AuthUser {
  id: string;
  email: string;
  role: UserRole;
}

export interface AuthResponse {
  token: string;
  user: AuthUser;
}

export type EventCategory = 'concert' | 'conference' | 'sports' | 'theatre';

export interface PublicEvent {
  id: string;
  code: string;
  name: string;
  venue: string;
  category: EventCategory;
  startsAt: string;
  price: number;
  totalSeats: number;
  availableSeats: number;
  imageUrl?: string;
  version: number;
}

export type BookingStatus = 'confirmed' | 'cancelled';

export interface EventSnapshot {
  code: string;
  name: string;
  venue: string;
  startsAt: string;
}

export interface BookingRecord {
  id: string;
  userId: string;
  eventId: string;
  eventSnapshot: EventSnapshot;
  tickets: number;
  unitPrice: number;
  totalPrice: number;
  status: BookingStatus;
  idempotencyKey?: string;
  bookedAt: string;
  cancelledAt?: string;
}

export interface AdminBookingAuditRecord extends BookingRecord {
  userEmail?: string;
  userRole?: UserRole;
}

export interface PaginatedResponse<T> {
  items: T[];
  nextCursor: string | null;
  hasMore: boolean;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
  };
}
