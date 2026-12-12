import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { ensureAdminUser, syncAllIndexes } from '../../src/shared/productionTasks.js';
import { createApp } from '../../src/app.js';
import { EventModel } from '../../src/modules/events/event.model.js';
import {
  MongooseEventRepository,
  type PublicEvent,
} from '../../src/modules/events/event.repository.js';
import { createEventRouter } from '../../src/modules/events/event.routes.js';
import { EventService } from '../../src/modules/events/event.service.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';

interface EventListBody {
  items: PublicEvent[];
  nextCursor: string | null;
  hasMore: boolean;
}

describe('Production Readiness: Compression, Code Search, Server Sort & Scripts', () => {
  let replSet: MongoMemoryReplSet;

  const buildTestApp = () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const eventRepository = new MongooseEventRepository();
    const eventService = new EventService({ eventRepository, clock });
    const eventRouter = createEventRouter({ eventService });

    return createApp({
      registerRoutes: (app) => {
        app.use('/api/events', eventRouter);
      },
    });
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await connectToDatabase(replSet.getUri(), { autoIndex: true });
    await syncAllIndexes();
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([EventModel.deleteMany({}), UserModel.deleteMany({})]);
  });

  it('searches events by code and sorts server-side by price with cursor pagination', async () => {
    await EventModel.create([
      {
        code: 'ALPHA-100',
        name: 'Alpha Show',
        venue: 'Venue A',
        category: 'concert',
        startsAt: new Date('2027-06-01T18:00:00.000Z'),
        price: 9000,
        totalSeats: 50,
        availableSeats: 50,
      },
      {
        code: 'BETA-200',
        name: 'Beta Conf',
        venue: 'Venue B',
        category: 'conference',
        startsAt: new Date('2027-05-01T18:00:00.000Z'),
        price: 2000,
        totalSeats: 50,
        availableSeats: 50,
      },
      {
        code: 'GAMMA-300',
        name: 'Gamma Match',
        venue: 'Venue C',
        category: 'sports',
        startsAt: new Date('2027-07-01T18:00:00.000Z'),
        price: 5000,
        totalSeats: 50,
        availableSeats: 50,
      },
    ]);

    const app = buildTestApp();

    const codeSearchRes = await request(app).get('/api/events/search?q=BETA-200');
    expect(codeSearchRes.status).toBe(200);
    expect((codeSearchRes.body as EventListBody).items.map((e) => e.code)).toEqual(['BETA-200']);

    const ascPage1 = await request(app).get('/api/events?sort=price_asc&limit=2');
    expect(ascPage1.status).toBe(200);
    const ascBody1 = ascPage1.body as EventListBody;
    expect(ascBody1.items.map((e) => e.code)).toEqual(['BETA-200', 'GAMMA-300']);
    expect(ascBody1.hasMore).toBe(true);

    const ascPage2 = await request(app).get(
      `/api/events?sort=price_asc&limit=2&cursor=${encodeURIComponent(ascBody1.nextCursor ?? '')}`,
    );
    expect(ascPage2.status).toBe(200);
    const ascBody2 = ascPage2.body as EventListBody;
    expect(ascBody2.items.map((e) => e.code)).toEqual(['ALPHA-100']);
    expect(ascBody2.hasMore).toBe(false);

    const descRes = await request(app).get('/api/events?sort=price_desc&limit=3');
    expect(descRes.status).toBe(200);
    expect((descRes.body as EventListBody).items.map((e) => e.code)).toEqual([
      'ALPHA-100',
      'GAMMA-300',
      'BETA-200',
    ]);
  });

  it('compresses large responses with gzip when Accept-Encoding includes gzip', async () => {
    const bulkEvents = Array.from({ length: 15 }, (_, idx) => ({
      code: `COMP-${String(idx + 1).padStart(3, '0')}`,
      name: `Compression Festival Event Number ${String(idx + 1)}`,
      venue: 'Grand Arena Complex',
      category: 'concert' as const,
      startsAt: new Date(Date.now() + (idx + 10) * 86_400_000),
      price: 3000 + idx * 100,
      totalSeats: 100,
      availableSeats: 100,
    }));
    await EventModel.create(bulkEvents);

    const app = buildTestApp();
    const res = await request(app).get('/api/events?limit=15').set('Accept-Encoding', 'gzip');

    expect(res.status).toBe(200);
    expect(res.headers['content-encoding']).toBe('gzip');
  });

  it('creates and promotes an admin user via ensureAdminUser', async () => {
    const created = await ensureAdminUser('admin-script@example.com', 'StrongPass123!');
    expect(created.action).toBe('created');
    expect(created.role).toBe('admin');

    const promoted = await ensureAdminUser('admin-script@example.com', 'StrongPass456!');
    expect(promoted.action).toBe('promoted');
    expect(promoted.id).toBe(created.id);
  });
});
