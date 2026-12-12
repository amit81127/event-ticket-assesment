import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as authApi from '../src/api/auth.api';
import * as bookingsApi from '../src/api/bookings.api';
import { ApiError } from '../src/api/client';
import * as eventsApi from '../src/api/events.api';
import type { AdminBookingAuditRecord } from '../src/api/types';
import { AppRoutes } from '../src/App';
import { AuthProvider } from '../src/auth/AuthProvider';

const AUDIT_RECORD_1: AdminBookingAuditRecord = {
  id: 'bkg-audit-1',
  userId: 'user-1',
  userEmail: 'alice@example.com',
  userRole: 'user',
  eventId: 'evt-1',
  eventSnapshot: {
    code: 'ROCK-2027',
    name: 'Rockfest Night',
    venue: 'Madison Hall',
    startsAt: '2027-05-01T19:00:00.000Z',
  },
  tickets: 2,
  unitPrice: 5000,
  totalPrice: 10000,
  status: 'confirmed',
  idempotencyKey: '11111111-1111-4111-8111-111111111111',
  bookedAt: '2027-04-01T10:00:00.000Z',
};

const AUDIT_RECORD_2: AdminBookingAuditRecord = {
  id: 'bkg-audit-2',
  userId: 'user-2',
  userEmail: 'bob@example.com',
  userRole: 'user',
  eventId: 'evt-2',
  eventSnapshot: {
    code: 'JAZZ-2027',
    name: 'Jazz Evening',
    venue: 'Blue Note',
    startsAt: '2027-06-10T20:00:00.000Z',
  },
  tickets: 1,
  unitPrice: 7500,
  totalPrice: 7500,
  status: 'cancelled',
  bookedAt: '2027-04-02T12:00:00.000Z',
  cancelledAt: '2027-04-03T08:00:00.000Z',
};

function renderWithRoute(initialEntry: string) {
  const testQueryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
        staleTime: 0,
        gcTime: 0,
      },
    },
  });

  return render(
    <QueryClientProvider client={testQueryClient}>
      <AuthProvider>
        <MemoryRouter initialEntries={[initialEntry]}>
          <AppRoutes />
        </MemoryRouter>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('AdminAuditPage (User & Ticket Audit Log)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(authApi, 'fetchCurrentUser').mockResolvedValue({
      id: 'admin-1',
      email: 'admin@example.com',
      role: 'admin',
    });
  });

  it('links to User & Ticket Audit Log from AdminPage', async () => {
    vi.spyOn(eventsApi, 'fetchEvents').mockResolvedValue({
      items: [],
      nextCursor: null,
      hasMore: false,
    });

    renderWithRoute('/admin');

    await waitFor(() => {
      expect(screen.getByRole('link', { name: /User & Ticket Audit Log/i })).toHaveAttribute(
        'href',
        '/admin/audit',
      );
    });
  });

  it('renders user email, ticket data, handles error retry, status filter, and Load More pagination', async () => {
    const auditSpy = vi
      .spyOn(bookingsApi, 'fetchAdminBookingAudit')
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Failed to load audit log'))
      .mockResolvedValueOnce({
        items: [AUDIT_RECORD_1],
        nextCursor: 'cursor-2',
        hasMore: true,
      })
      .mockResolvedValueOnce({
        items: [AUDIT_RECORD_2],
        nextCursor: null,
        hasMore: false,
      })
      .mockResolvedValueOnce({
        items: [],
        nextCursor: null,
        hasMore: false,
      });

    renderWithRoute('/admin/audit');

    await waitFor(() => {
      expect(screen.getByText(/Failed to load audit log/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Retry/i }));

    await waitFor(() => {
      expect(screen.getByText('alice@example.com')).toBeInTheDocument();
    });

    expect(screen.getByText('Rockfest Night')).toBeInTheDocument();
    expect(screen.getByText('2 tickets')).toBeInTheDocument();
    expect(screen.getByText('$100.00')).toBeInTheDocument();
    expect(screen.getByText('bkg-audit-1')).toBeInTheDocument();
    expect(screen.getByText('11111111-1111-4111-8111-111111111111')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Load More/i }));

    await waitFor(() => {
      expect(auditSpy).toHaveBeenCalledWith({ limit: 20, cursor: 'cursor-2' });
      expect(screen.getByText('bob@example.com')).toBeInTheDocument();
      expect(screen.getByText('Jazz Evening')).toBeInTheDocument();
    });

    fireEvent.change(screen.getByLabelText('Filter audit log by status'), {
      target: { value: 'cancelled' },
    });

    await waitFor(() => {
      expect(auditSpy).toHaveBeenLastCalledWith({ limit: 20, status: 'cancelled' });
      expect(screen.getByText(/No ticket audit records found\./i)).toBeInTheDocument();
    });
  });
});
