import { createHash } from 'node:crypto';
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

const TEST_JWT_SECRET = 'cloudinary-test-secret-with-at-least-32-chars';
const ALLOWED_ORIGIN = 'https://app.example.com';

function signToken(userId: string, role: UserRole): string {
  return jwt.sign({ role }, TEST_JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: '1h',
  });
}

describe('Event Image Upload Signature & imageUrl Persistence', () => {
  let replSet: MongoMemoryReplSet;

  const buildTestApp = (withCloudinary: boolean) => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const eventRepository = new MongooseEventRepository();
    const eventService = new EventService({ eventRepository, clock });
    const eventRouter = createEventRouter({
      eventService,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigins: [ALLOWED_ORIGIN],
      clock,
      ...(withCloudinary
        ? {
            cloudinary: {
              cloudName: 'demo-cloud',
              apiKey: 'demo-key',
              apiSecret: 'demo-secret',
            },
          }
        : {}),
    });

    return createApp({
      corsOrigins: [ALLOWED_ORIGIN],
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
    await EventModel.syncIndexes();
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  });

  beforeEach(async () => {
    await EventModel.deleteMany({});
  });

  it('requires admin role and returns 503 if Cloudinary is not configured', async () => {
    const app = buildTestApp(false);

    const userRes = await request(app)
      .post('/api/events/upload-signature')
      .set('Authorization', `Bearer ${signToken('user-1', 'user')}`);
    expect(userRes.status).toBe(403);

    const adminRes = await request(app)
      .post('/api/events/upload-signature')
      .set('Authorization', `Bearer ${signToken('admin-1', 'admin')}`);
    expect(adminRes.status).toBe(503);
    expect((adminRes.body as { error: { code: string } }).error.code).toBe(
      'CLOUDINARY_NOT_CONFIGURED',
    );
  });

  it('returns valid Cloudinary upload signature and persists imageUrl on event create/list', async () => {
    const app = buildTestApp(true);
    const adminToken = signToken('admin-1', 'admin');

    const sigRes = await request(app)
      .post('/api/events/upload-signature')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sigRes.status).toBe(200);

    const sigBody = sigRes.body as {
      cloudName: string;
      apiKey: string;
      timestamp: number;
      signature: string;
      folder: string;
    };
    const expectedTimestamp = Math.floor(new Date('2026-12-12T10:00:00.000Z').getTime() / 1000);
    const expectedSig = createHash('sha1')
      .update(`folder=event-tickets/events&timestamp=${String(expectedTimestamp)}demo-secret`)
      .digest('hex');

    expect(sigBody).toEqual({
      cloudName: 'demo-cloud',
      apiKey: 'demo-key',
      timestamp: expectedTimestamp,
      signature: expectedSig,
      folder: 'event-tickets/events',
    });

    const imageUrl = 'https://res.cloudinary.com/demo-cloud/image/upload/v1/event.jpg';
    const createRes = await request(app)
      .post('/api/events')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        code: 'IMG-2027',
        name: 'Visual Show',
        venue: 'Main Arena',
        category: 'concert',
        startsAt: '2027-06-01T19:00:00.000Z',
        price: 4000,
        totalSeats: 100,
        imageUrl,
      });

    expect(createRes.status).toBe(201);
    expect((createRes.body as { event: PublicEvent }).event.imageUrl).toBe(imageUrl);

    const listRes = await request(app).get('/api/events');
    expect(listRes.status).toBe(200);
    const listBody = listRes.body as { items: PublicEvent[] };
    expect(listBody.items[0]?.imageUrl).toBe(imageUrl);
  });
});
