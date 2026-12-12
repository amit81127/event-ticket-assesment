import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { BookingModel } from '../../src/modules/bookings/booking.model.js';
import {
  MongooseBookingRepository,
  type BookingRecord,
} from '../../src/modules/bookings/booking.repository.js';
import { createBookingRouter } from '../../src/modules/bookings/booking.routes.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import { EventModel } from '../../src/modules/events/event.model.js';
import { MongooseEventRepository } from '../../src/modules/events/event.repository.js';
import { createEventRouter } from '../../src/modules/events/event.routes.js';
import { EventService } from '../../src/modules/events/event.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';
import type { UserRole } from '../../src/shared/middleware/auth.js';

const TEST_JWT_SECRET = 'lifecycle-test-secret-with-at-least-32-chars';
const ALLOWED_ORIGIN = 'https://app.example.com';

interface BookingListBody {
  items: BookingRecord[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface BookingDetailBody {
  booking: BookingRecord;
}

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
  };
}

function signToken(userId: string, role: UserRole = 'user'): string {
  return jwt.sign({ role }, TEST_JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: '1h',
  });
}

describe('Booking Reads, Cancel & Snapshot/Delete Sync (HTTP + replica set integration)', () => {
  let replSet: MongoMemoryReplSet;
  let clock = createFixedClock('2026-12-12T10:00:00.000Z');

  const buildTestApp = () => {
    clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const eventRepository = new MongooseEventRepository();
    const eventService = new EventService({ eventRepository, clock });
    const eventRouter = createEventRouter({
      eventService,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigins: [ALLOWED_ORIGIN],
    });

    const bookingRepository = new MongooseBookingRepository();
    const bookingService = new BookingService({
      bookingRepository,
      clock,
      onCatalogMutated: () => {
        eventService.invalidateCatalogCache();
      },
    });
    const bookingRouter = createBookingRouter({
      bookingService,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigins: [ALLOWED_ORIGIN],
      clock,
    });

    return createApp({
      corsOrigins: [ALLOWED_ORIGIN],
      registerRoutes: (router) => {
        router.use('/api/events', eventRouter);
        router.use('/api', bookingRouter);
      },
    });
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectToDatabase(replSet.getUri());
    await EventModel.syncIndexes();
    await BookingModel.syncIndexes();
  }, 120_000);

  beforeEach(async () => {
    await BookingModel.deleteMany({});
    await EventModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  }, 30_000);

  it('lists logged-in user bookings with cursor pagination and enforces owner/admin access on GET /api/bookings/:id', async () => {
    const app = buildTestApp();
    const user1 = '507f1f77bcf86cd799439011';
    const user2 = '507f1f77bcf86cd799439012';
    const adminId = '507f1f77bcf86cd799439099';

    const event = await EventModel.create({
      code: 'READ-1',
      name: 'Concert',
      venue: 'Arena',
      category: 'concert',
      startsAt: new Date('2027-05-01T19:00:00.000Z'),
      price: 3000,
      totalSeats: 100,
      availableSeats: 100,
    });

    // Create 3 bookings for user1 at distinct timestamps
    const b1Res = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(user1)}`)
      .send({ tickets: 1 });
    clock.advanceByMs(1000);
    await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(user1)}`)
      .send({ tickets: 2 });
    clock.advanceByMs(1000);
    await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(user1)}`)
      .send({ tickets: 3 });

    // Create 1 booking for user2
    await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(user2)}`)
      .send({ tickets: 1 });

    const page1 = await request(app)
      .get('/api/bookings/me?limit=2')
      .set('Authorization', `Bearer ${signToken(user1)}`);
    expect(page1.status).toBe(200);
    const body1 = page1.body as BookingListBody;
    expect(body1.items.map((b) => b.tickets)).toEqual([3, 2]);
    expect(body1.hasMore).toBe(true);
    expect(body1.nextCursor).toBeTypeOf('string');

    const page2 = await request(app)
      .get(`/api/bookings/me?limit=2&cursor=${body1.nextCursor ?? ''}`)
      .set('Authorization', `Bearer ${signToken(user1)}`);
    expect(page2.status).toBe(200);
    const body2 = page2.body as BookingListBody;
    expect(body2.items.map((b) => b.tickets)).toEqual([1]);
    expect(body2.hasMore).toBe(false);

    const b1Id = (b1Res.body as BookingDetailBody).booking.id;

    // Owner and admin can read booking details; another user gets 403
    expect(
      (
        await request(app)
          .get(`/api/bookings/${b1Id}`)
          .set('Authorization', `Bearer ${signToken(user1)}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/bookings/${b1Id}`)
          .set('Authorization', `Bearer ${signToken(adminId, 'admin')}`)
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/bookings/${b1Id}`)
          .set('Authorization', `Bearer ${signToken(user2)}`)
      ).status,
    ).toBe(403);
  });

  it('cancels owner booking, restores seats, invalidates cache, and blocks non-owner/admin/double/past cancels', async () => {
    const app = buildTestApp();
    const ownerId = '507f1f77bcf86cd799439021';
    const adminId = '507f1f77bcf86cd799439099';

    const event = await EventModel.create({
      code: 'CANC-1',
      name: 'Cancel Show',
      venue: 'Theater',
      category: 'theatre',
      startsAt: new Date('2026-12-12T12:00:00.000Z'),
      price: 2000,
      totalSeats: 10,
      availableSeats: 10,
    });

    const booked = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(ownerId)}`)
      .send({ tickets: 4 });
    const bookingId = (booked.body as BookingDetailBody).booking.id;

    // Warm catalog cache (shows 6 seats)
    await request(app).get('/api/events');

    // Admin cannot cancel another user's booking via /bookings/:id/cancel -> 403
    const adminAttempt = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${signToken(adminId, 'admin')}`);
    expect(adminAttempt.status).toBe(403);

    // Owner cancels -> 200, seats restored to 10, cache cleared
    const cancelled = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${signToken(ownerId)}`);
    expect(cancelled.status).toBe(200);
    const cancelledBody = cancelled.body as BookingDetailBody;
    expect(cancelledBody.booking.status).toBe('cancelled');
    expect(cancelledBody.booking.cancelledAt).toBeTruthy();

    const refreshedEvent = await EventModel.findById(event._id).lean().exec();
    expect(refreshedEvent?.availableSeats).toBe(10);

    const listAfterCancel = await request(app).get('/api/events');
    expect(
      (listAfterCancel.body as { items: Array<{ availableSeats: number }> }).items[0]
        ?.availableSeats,
    ).toBe(10);

    // Second cancel -> 409 BOOKING_ALREADY_CANCELLED
    const doubleCancel = await request(app)
      .post(`/api/bookings/${bookingId}/cancel`)
      .set('Authorization', `Bearer ${signToken(ownerId)}`);
    expect(doubleCancel.status).toBe(409);
    expect((doubleCancel.body as ErrorResponseBody).error.code).toBe('BOOKING_ALREADY_CANCELLED');

    // Book again, advance clock past event start, then try to cancel -> 422 EVENT_STARTED
    const booked2 = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(ownerId)}`)
      .send({ tickets: 1 });
    clock.set('2026-12-12T12:05:00.000Z');
    const pastCancel = await request(app)
      .post(`/api/bookings/${(booked2.body as BookingDetailBody).booking.id}/cancel`)
      .set('Authorization', `Bearer ${signToken(ownerId)}`);
    expect(pastCancel.status).toBe(422);
    expect((pastCancel.body as ErrorResponseBody).error.code).toBe('EVENT_STARTED');
  });

  it('synchronizes Booking.eventSnapshot transactionally when admin updates event details', async () => {
    const app = buildTestApp();
    const userId = '507f1f77bcf86cd799439031';
    const adminToken = signToken('507f1f77bcf86cd799439099', 'admin');

    const event = await EventModel.create({
      code: 'SYNC-1',
      name: 'Original Name',
      venue: 'Original Venue',
      category: 'conference',
      startsAt: new Date('2027-06-01T09:00:00.000Z'),
      price: 5000,
      totalSeats: 50,
      availableSeats: 50,
    });

    await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(userId)}`)
      .send({ tickets: 2 });

    const updated = await request(app)
      .put(`/api/events/${event._id.toString()}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        version: 1,
        code: 'SYNC-2',
        name: 'Renamed Conference',
        venue: 'Grand Hall',
        startsAt: '2027-07-01T10:00:00.000Z',
      });
    expect(updated.status).toBe(200);

    const myBookings = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${signToken(userId)}`);
    const snapshot = (myBookings.body as BookingListBody).items[0]?.eventSnapshot;
    expect(snapshot).toEqual({
      code: 'SYNC-2',
      name: 'Renamed Conference',
      venue: 'Grand Hall',
      startsAt: '2027-07-01T10:00:00.000Z',
    });
  });

  it('enforces DELETE /api/events/:id rules: 409 on confirmed bookings, admin bulk-cancel, soft-archive, and hard-delete', async () => {
    const app = buildTestApp();
    const userId = '507f1f77bcf86cd799439041';
    const adminToken = signToken('507f1f77bcf86cd799439099', 'admin');

    const eventWithBooking = await EventModel.create({
      code: 'DEL-1',
      name: 'Booked Event',
      venue: 'Hall',
      category: 'sports',
      startsAt: new Date('2027-08-01T18:00:00.000Z'),
      price: 2500,
      totalSeats: 20,
      availableSeats: 20,
    });

    const emptyEvent = await EventModel.create({
      code: 'DEL-EMPTY',
      name: 'Empty Event',
      venue: 'Hall',
      category: 'sports',
      startsAt: new Date('2027-08-02T18:00:00.000Z'),
      price: 2500,
      totalSeats: 20,
      availableSeats: 20,
    });

    await request(app)
      .post(`/api/events/${eventWithBooking._id.toString()}/book`)
      .set('Authorization', `Bearer ${signToken(userId)}`)
      .send({ tickets: 5 });

    // Confirmed booking exists -> DELETE returns 409
    const blockedDelete = await request(app)
      .delete(`/api/events/${eventWithBooking._id.toString()}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(blockedDelete.status).toBe(409);
    expect((blockedDelete.body as ErrorResponseBody).error.code).toBe(
      'EVENT_HAS_CONFIRMED_BOOKINGS',
    );

    // Admin views event bookings
    const eventBookings = await request(app)
      .get(`/api/events/${eventWithBooking._id.toString()}/bookings?status=confirmed`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(eventBookings.status).toBe(200);
    expect((eventBookings.body as BookingListBody).items).toHaveLength(1);

    // Admin bulk-cancels confirmed bookings
    const bulkCancel = await request(app)
      .post(`/api/events/${eventWithBooking._id.toString()}/cancel-bookings`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(bulkCancel.status).toBe(200);
    expect(bulkCancel.body).toEqual({ cancelledCount: 1, restoredSeats: 5 });

    // Now only cancelled bookings exist -> DELETE soft-archives the event
    const archivedDelete = await request(app)
      .delete(`/api/events/${eventWithBooking._id.toString()}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(archivedDelete.status).toBe(200);
    expect(archivedDelete.body).toEqual({ action: 'archived' });

    const archivedDoc = await EventModel.findById(eventWithBooking._id).lean().exec();
    expect(archivedDoc?.isArchived).toBe(true);

    // User's booking history remains intact
    const myBookings = await request(app)
      .get('/api/bookings/me')
      .set('Authorization', `Bearer ${signToken(userId)}`);
    expect((myBookings.body as BookingListBody).items[0]?.status).toBe('cancelled');

    // Event with 0 bookings -> hard-deleted
    const hardDelete = await request(app)
      .delete(`/api/events/${emptyEvent._id.toString()}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(hardDelete.status).toBe(200);
    expect(hardDelete.body).toEqual({ action: 'deleted' });
    expect(await EventModel.findById(emptyEvent._id).lean().exec()).toBeNull();
  });
});
