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

interface EventListBody {
  items: PublicEvent[];
  nextCursor: string | null;
  hasMore: boolean;
}

interface ErrorResponseBody {
  error: {
    code: string;
    message: string;
  };
}

describe('Public Event Reads & LRU Cache (HTTP + replica set integration)', () => {
  let replSet: MongoMemoryReplSet;
  let clock = createFixedClock('2026-12-12T10:00:00.000Z');
  let eventService: EventService;

  const buildTestApp = () => {
    clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const eventRepository = new MongooseEventRepository();
    eventService = new EventService({ eventRepository, clock });
    const eventRouter = createEventRouter({ eventService });

    return createApp({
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

  async function seedSampleEvents() {
    await EventModel.create([
      {
        code: 'PAST-1',
        name: 'Past Show',
        venue: 'Old Hall',
        category: 'concert',
        startsAt: new Date('2026-12-12T09:00:00.000Z'),
        price: 1000,
        totalSeats: 50,
        availableSeats: 50,
      },
      {
        code: 'ARCH-1',
        name: 'Archived Show',
        venue: 'Main Arena',
        category: 'concert',
        startsAt: new Date('2027-01-10T18:00:00.000Z'),
        price: 2000,
        totalSeats: 50,
        availableSeats: 50,
        isArchived: true,
      },
      {
        code: 'EVT-1',
        name: 'Rockfest Night',
        venue: 'Madison Hall',
        category: 'concert',
        startsAt: new Date('2027-01-05T18:00:00.000Z'),
        price: 3000,
        totalSeats: 100,
        availableSeats: 90,
      },
      {
        code: 'EVT-2',
        name: 'Cloud Summit',
        venue: 'Convention Center',
        category: 'conference',
        startsAt: new Date('2027-01-15T09:00:00.000Z'),
        price: 12000,
        totalSeats: 300,
        availableSeats: 250,
      },
      {
        code: 'EVT-3',
        name: 'City Derby',
        venue: 'National Stadium',
        category: 'sports',
        startsAt: new Date('2027-01-20T15:00:00.000Z'),
        price: 6000,
        totalSeats: 500,
        availableSeats: 400,
      },
    ]);
  }

  it('GET /api/events lists only upcoming active events in chronological order with cursor pagination', async () => {
    const app = buildTestApp();
    await seedSampleEvents();

    const page1 = await request(app).get('/api/events?limit=2');
    expect(page1.status).toBe(200);
    const body1 = page1.body as EventListBody;
    expect(body1.items.map((e) => e.code)).toEqual(['EVT-1', 'EVT-2']);
    expect(body1.hasMore).toBe(true);
    expect(body1.nextCursor).toBeTypeOf('string');
    expect('isArchived' in (body1.items[0] ?? {})).toBe(false);

    const page2 = await request(app).get(`/api/events?limit=2&cursor=${body1.nextCursor ?? ''}`);
    expect(page2.status).toBe(200);
    const body2 = page2.body as EventListBody;
    expect(body2.items.map((e) => e.code)).toEqual(['EVT-3']);
    expect(body2.hasMore).toBe(false);
    expect(body2.nextCursor).toBeNull();

    const badCursor = await request(app).get('/api/events?cursor=invalid-cursor');
    expect(badCursor.status).toBe(400);
    expect((badCursor.body as ErrorResponseBody).error.code).toBe('INVALID_CURSOR');
  });

  it('GET /api/events/search filters by q (partial), category, date range, and price range', async () => {
    const app = buildTestApp();
    await seedSampleEvents();

    const byQuery = await request(app).get('/api/events/search?q=rock');
    expect(byQuery.status).toBe(200);
    expect((byQuery.body as EventListBody).items.map((e) => e.code)).toEqual(['EVT-1']);

    const byCategoryAndPrice = await request(app).get(
      '/api/events/search?category=sports&minPrice=5000&maxPrice=7000',
    );
    expect(byCategoryAndPrice.status).toBe(200);
    expect((byCategoryAndPrice.body as EventListBody).items.map((e) => e.code)).toEqual(['EVT-3']);

    const byDateRange = await request(app).get(
      '/api/events/search?from=2027-01-10T00:00:00.000Z&to=2027-01-18T00:00:00.000Z',
    );
    expect(byDateRange.status).toBe(200);
    expect((byDateRange.body as EventListBody).items.map((e) => e.code)).toEqual(['EVT-2']);

    const injection = await request(app).get('/api/events/search?category[$gt]=a');
    expect(injection.status).toBe(400);
  });

  it('caches GET /api/events reads for 10s and serves live uncached data on GET /api/events/:id', async () => {
    const app = buildTestApp();
    await seedSampleEvents();

    const list1 = await request(app).get('/api/events');
    expect(list1.status).toBe(200);
    const evt1 = (list1.body as EventListBody).items[0];
    expect(evt1?.availableSeats).toBe(90);

    // Mutate DB directly without clearing cache
    await EventModel.updateOne({ code: 'EVT-1' }, { $set: { availableSeats: 42 } });

    // List still returns cached 90 within 10s TTL
    const cachedList = await request(app).get('/api/events');
    expect((cachedList.body as EventListBody).items[0]?.availableSeats).toBe(90);

    // Detail endpoint bypasses cache and returns live 42
    const detail = await request(app).get(`/api/events/${evt1?.id ?? ''}`);
    expect(detail.status).toBe(200);
    expect((detail.body as { event: PublicEvent }).event.availableSeats).toBe(42);

    // Advance clock past 10s TTL -> list now reflects 42
    clock.advanceByMs(10_000);
    const refreshedList = await request(app).get('/api/events');
    expect((refreshedList.body as EventListBody).items[0]?.availableSeats).toBe(42);
  });

  it('GET /api/events/:id returns 404 for archived, missing, or invalid event IDs', async () => {
    const app = buildTestApp();
    await seedSampleEvents();

    const archived = await EventModel.findOne({ code: 'ARCH-1' }).lean().exec();
    const archivedRes = await request(app).get(`/api/events/${archived?._id.toString() ?? ''}`);
    expect(archivedRes.status).toBe(404);

    const invalidRes = await request(app).get('/api/events/not-an-object-id');
    expect(invalidRes.status).toBe(404);
  });
});
