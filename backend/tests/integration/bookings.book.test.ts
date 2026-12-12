import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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

const TEST_JWT_SECRET = 'booking-test-jwt-secret-with-at-least-32-chars';
const ALLOWED_ORIGIN = 'https://app.example.com';

interface BookingResponseBody {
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

describe('Bookings 2-Op Transaction (HTTP + replica set integration)', () => {
  let replSet: MongoMemoryReplSet;

  const buildTestApp = () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const eventRepository = new MongooseEventRepository();
    const eventService = new EventService({ eventRepository, clock });
    const eventRouter = createEventRouter({ eventService });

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

  it('books tickets atomically, snapshots price/event, decrements seats, and works without Idempotency-Key', async () => {
    const app = buildTestApp();
    const userId = '507f1f77bcf86cd799439011';
    const token = signToken(userId);

    const event = await EventModel.create({
      code: 'ROCK-2027',
      name: 'Rock Night',
      venue: 'Main Arena',
      category: 'concert',
      startsAt: new Date('2027-05-01T19:00:00.000Z'),
      price: 2500,
      totalSeats: 10,
      availableSeats: 10,
    });

    // Warm catalog cache before booking
    await request(app).get('/api/events');

    const res = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 3 });

    expect(res.status).toBe(201);
    const body = res.body as BookingResponseBody;
    expect(body.booking).toMatchObject({
      userId,
      eventId: event._id.toString(),
      tickets: 3,
      unitPrice: 2500,
      totalPrice: 7500,
      status: 'confirmed',
      eventSnapshot: {
        code: 'ROCK-2027',
        name: 'Rock Night',
        venue: 'Main Arena',
      },
    });

    const refreshedEvent = await EventModel.findById(event._id).lean().exec();
    expect(refreshedEvent?.availableSeats).toBe(7);

    // Catalog cache was invalidated so GET /api/events shows 7 seats
    const listAfter = await request(app).get('/api/events');
    expect(
      (listAfter.body as { items: Array<{ availableSeats: number }> }).items[0]?.availableSeats,
    ).toBe(7);
  });

  it('deduplicates retries with Idempotency-Key (200) and rejects payload mismatches (409)', async () => {
    const app = buildTestApp();
    const userId = '507f1f77bcf86cd799439012';
    const token = signToken(userId);
    const key = '11111111-1111-4111-8111-111111111111';

    const event = await EventModel.create({
      code: 'IDEM-1',
      name: 'Idempotent Show',
      venue: 'Hall',
      category: 'theatre',
      startsAt: new Date('2027-06-01T19:00:00.000Z'),
      price: 4000,
      totalSeats: 10,
      availableSeats: 10,
    });

    const first = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ tickets: 2 });
    expect(first.status).toBe(201);

    const retry = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ tickets: 2 });
    expect(retry.status).toBe(200);
    expect((retry.body as BookingResponseBody).booking.id).toBe(
      (first.body as BookingResponseBody).booking.id,
    );

    // Seats were decremented only once (10 -> 8)
    const afterRetry = await EventModel.findById(event._id).lean().exec();
    expect(afterRetry?.availableSeats).toBe(8);

    // Reusing key with different ticket count -> 409
    const mismatch = await request(app)
      .post(`/api/events/${event._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', key)
      .send({ tickets: 4 });
    expect(mismatch.status).toBe(409);
    expect((mismatch.body as ErrorResponseBody).error.code).toBe('IDEMPOTENCY_KEY_MISMATCH');
  });

  it('rejects insufficient seats (409), past/archived events (422), and missing events (404)', async () => {
    const app = buildTestApp();
    const token = signToken('507f1f77bcf86cd799439013');

    const limited = await EventModel.create({
      code: 'LOW-1',
      name: 'Almost Sold Out',
      venue: 'Club',
      category: 'concert',
      startsAt: new Date('2027-05-01T19:00:00.000Z'),
      price: 1000,
      totalSeats: 10,
      availableSeats: 2,
    });

    const oversell = await request(app)
      .post(`/api/events/${limited._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 3 });
    expect(oversell.status).toBe(409);
    expect((oversell.body as ErrorResponseBody).error.code).toBe('INSUFFICIENT_SEATS');

    const past = await EventModel.create({
      code: 'PAST-1',
      name: 'Started Event',
      venue: 'Club',
      category: 'concert',
      startsAt: new Date('2026-12-12T09:00:00.000Z'),
      price: 1000,
      totalSeats: 10,
      availableSeats: 10,
    });
    const pastRes = await request(app)
      .post(`/api/events/${past._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 1 });
    expect(pastRes.status).toBe(422);
    expect((pastRes.body as ErrorResponseBody).error.code).toBe('EVENT_STARTED');

    const archived = await EventModel.create({
      code: 'ARCH-1',
      name: 'Archived Event',
      venue: 'Club',
      category: 'concert',
      startsAt: new Date('2027-05-01T19:00:00.000Z'),
      price: 1000,
      totalSeats: 10,
      availableSeats: 10,
      isArchived: true,
    });
    const archRes = await request(app)
      .post(`/api/events/${archived._id.toString()}/book`)
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 1 });
    expect(archRes.status).toBe(422);
    expect((archRes.body as ErrorResponseBody).error.code).toBe('EVENT_ARCHIVED');

    const missingRes = await request(app)
      .post('/api/events/507f1f77bcf86cd799439099/book')
      .set('Authorization', `Bearer ${token}`)
      .send({ tickets: 1 });
    expect(missingRes.status).toBe(404);
  });

  it('rolls back Event.availableSeats if Booking persistence fails mid-transaction', async () => {
    const app = buildTestApp();
    const token = signToken('507f1f77bcf86cd799439014');

    const event = await EventModel.create({
      code: 'ROLLBACK-1',
      name: 'Rollback Show',
      venue: 'Hall',
      category: 'sports',
      startsAt: new Date('2027-05-01T19:00:00.000Z'),
      price: 2000,
      totalSeats: 10,
      availableSeats: 10,
    });

    const createSpy = vi
      .spyOn(BookingModel, 'create')
      .mockRejectedValueOnce(new Error('Simulated DB write failure'));

    try {
      const res = await request(app)
        .post(`/api/events/${event._id.toString()}/book`)
        .set('Authorization', `Bearer ${token}`)
        .send({ tickets: 4 });
      expect(res.status).toBe(500);
    } finally {
      createSpy.mockRestore();
    }

    const afterFailure = await EventModel.findById(event._id).lean().exec();
    expect(afterFailure?.availableSeats).toBe(10);
    expect(await BookingModel.countDocuments({ eventId: event._id })).toBe(0);
  });

  it('prevents overselling under parallel booking bursts', async () => {
    const app = buildTestApp();
    const event = await EventModel.create({
      code: 'BURST-1',
      name: 'Hot Ticket',
      venue: 'Stadium',
      category: 'concert',
      startsAt: new Date('2027-08-01T19:00:00.000Z'),
      price: 5000,
      totalSeats: 5,
      availableSeats: 5,
    });

    const requests = Array.from({ length: 10 }, (_, idx) => {
      const userId = `507f1f77bcf86cd7994391${String(idx).padStart(2, '0')}`;
      return request(app)
        .post(`/api/events/${event._id.toString()}/book`)
        .set('Authorization', `Bearer ${signToken(userId)}`)
        .send({ tickets: 2 });
    });

    const responses = await Promise.all(requests);
    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);

    expect(successes).toHaveLength(2);
    expect(conflicts).toHaveLength(8);

    const finalEvent = await EventModel.findById(event._id).lean().exec();
    expect(finalEvent?.availableSeats).toBe(1);
    expect(await BookingModel.countDocuments({ eventId: event._id, status: 'confirmed' })).toBe(2);
  });
});
