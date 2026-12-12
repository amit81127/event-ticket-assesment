import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { EventModel } from '../../src/modules/events/event.model.js';
import {
  MongooseEventRepository,
  type PublicEvent,
} from '../../src/modules/events/event.repository.js';
import { createEventRouter } from '../../src/modules/events/event.routes.js';
import { EventService } from '../../src/modules/events/event.service.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';
import type { UserRole } from '../../src/shared/middleware/auth.js';

const TEST_JWT_SECRET = 'admin-events-test-secret-with-32-plus-chars';
const ALLOWED_ORIGIN = 'https://app.example.com';

interface EventResponseBody {
  event: PublicEvent;
}

interface EventListBody {
  items: PublicEvent[];
}

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
  };
}

function signToken(userId: string, role: UserRole): string {
  return jwt.sign({ role }, TEST_JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: '1h',
  });
}

describe('Admin Event Create, Update & Seat Math (HTTP + replica set integration)', () => {
  let replSet: MongoMemoryReplSet;

  const buildTestApp = () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const eventRepository = new MongooseEventRepository();
    const eventService = new EventService({ eventRepository, clock });
    const eventRouter = createEventRouter({
      eventService,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigins: [ALLOWED_ORIGIN],
    });

    return createApp({
      corsOrigins: [ALLOWED_ORIGIN],
      registerRoutes: (router) => {
        router.use('/api/events', eventRouter);
      },
    });
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({ replSet: { count: 1 } });
    await connectToDatabase(replSet.getUri());
    await EventModel.syncIndexes();
  }, 120_000);

  beforeEach(async () => {
    await EventModel.deleteMany({});
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  }, 30_000);

  it('enforces admin-only authorization (401 unauthenticated, 403 non-admin)', async () => {
    const app = buildTestApp();
    const userToken = signToken('user-1', 'user');

    const payload = {
      code: 'AUTH-1',
      name: 'Auth Event',
      venue: 'Hall',
      category: 'concert',
      startsAt: '2027-05-01T18:00:00.000Z',
      price: 2000,
      totalSeats: 50,
    };

    const unauth = await request(app).post('/api/events').send(payload);
    expect(unauth.status).toBe(401);

    const nonAdmin = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${userToken}`)
      .send(payload);
    expect(nonAdmin.status).toBe(403);
  });

  it('creates an event, normalizes code, rejects duplicates (409), and invalidates catalog cache', async () => {
    const app = buildTestApp();
    const adminToken = signToken('admin-1', 'admin');

    // Warm empty catalog cache
    const initialList = await request(app).get('/api/events');
    expect((initialList.body as EventListBody).items).toHaveLength(0);

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: ' conf-2027 ',
        name: 'Cloud Conf',
        venue: 'Main Hall',
        category: 'conference',
        startsAt: '2027-05-01T09:00:00.000Z',
        price: 15000,
        totalSeats: 100,
      });

    expect(created.status).toBe(201);
    const createdEvent = (created.body as EventResponseBody).event;
    expect(createdEvent.code).toBe('CONF-2027');
    expect(createdEvent.availableSeats).toBe(100);
    expect(createdEvent.version).toBe(1);

    // Cache was cleared on create, so GET /api/events immediately includes the new event
    const afterCreateList = await request(app).get('/api/events');
    expect((afterCreateList.body as EventListBody).items.map((e) => e.code)).toEqual(['CONF-2027']);

    const duplicate = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'CONF-2027',
        name: 'Duplicate',
        venue: 'Other Hall',
        category: 'conference',
        startsAt: '2027-06-01T09:00:00.000Z',
        price: 10000,
        totalSeats: 50,
      });
    expect(duplicate.status).toBe(409);
    expect((duplicate.body as ErrorResponseBody).error.code).toBe('DUPLICATE_EVENT_CODE');
  });

  it('updates event details, enforces version concurrency (409), and calculates seat deltas accurately', async () => {
    const app = buildTestApp();
    const adminToken = signToken('admin-1', 'admin');

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'SEAT-1',
        name: 'Seat Math Show',
        venue: 'Arena',
        category: 'sports',
        startsAt: '2027-05-10T18:00:00.000Z',
        price: 3000,
        totalSeats: 100,
      });
    const evt = (created.body as EventResponseBody).event;

    // Simulate 30 seats already sold
    await EventModel.updateOne({ _id: evt.id }, { $set: { availableSeats: 70 } });

    // Increasing totalSeats 100 -> 120 adds +20 to availableSeats (70 -> 90) and bumps version
    const increase = await request(app)
      .put(`/api/events/${evt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 1, totalSeats: 120, name: 'Updated Show' });
    expect(increase.status).toBe(200);
    const updated = (increase.body as EventResponseBody).event;
    expect(updated.totalSeats).toBe(120);
    expect(updated.availableSeats).toBe(90);
    expect(updated.version).toBe(2);
    expect(updated.name).toBe('Updated Show');

    // Stale version -> 409 VERSION_CONFLICT
    const stale = await request(app)
      .put(`/api/events/${evt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 1, name: 'Stale Edit' });
    expect(stale.status).toBe(409);
    expect((stale.body as ErrorResponseBody).error.code).toBe('VERSION_CONFLICT');

    // Reducing totalSeats below sold count (30) -> 409 SEATS_BELOW_SOLD
    const belowSold = await request(app)
      .put(`/api/events/${evt.id}`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ version: 2, totalSeats: 25 });
    expect(belowSold.status).toBe(409);
    expect((belowSold.body as ErrorResponseBody).error.code).toBe('SEATS_BELOW_SOLD');

    // Parallel updates with the same version: only one wins, the other gets 409
    const [p1, p2] = await Promise.all([
      request(app)
        .put(`/api/events/${evt.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: 2, price: 3500 }),
      request(app)
        .put(`/api/events/${evt.id}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: 2, price: 4000 }),
    ]);
    expect([p1.status, p2.status].sort()).toEqual([200, 409]);
  });

  it('POST /api/events/:id/add-seats atomically increments totalSeats & availableSeats and clears cache', async () => {
    const app = buildTestApp();
    const adminToken = signToken('admin-1', 'admin');

    const created = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'ADD-1',
        name: 'Expandable Show',
        venue: 'Theater',
        category: 'theatre',
        startsAt: '2027-07-01T19:00:00.000Z',
        price: 4500,
        totalSeats: 50,
      });
    const evt = (created.body as EventResponseBody).event;

    // Warm catalog cache
    await request(app).get('/api/events');

    const added = await request(app)
      .post(`/api/events/${evt.id}/add-seats`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ seats: 25 });
    expect(added.status).toBe(200);
    const updated = (added.body as EventResponseBody).event;
    expect(updated.totalSeats).toBe(75);
    expect(updated.availableSeats).toBe(75);
    expect(updated.version).toBe(2);

    // Cache reflects updated seats
    const listAfter = await request(app).get('/api/events');
    expect((listAfter.body as EventListBody).items[0]?.availableSeats).toBe(75);
  });
});
