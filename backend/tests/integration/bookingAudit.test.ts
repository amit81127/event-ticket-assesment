import jwt from 'jsonwebtoken';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { BookingModel } from '../../src/modules/bookings/booking.model.js';
import {
  MongooseBookingRepository,
  type AdminBookingAuditRecord,
} from '../../src/modules/bookings/booking.repository.js';
import { createBookingRouter } from '../../src/modules/bookings/booking.routes.js';
import { BookingService } from '../../src/modules/bookings/booking.service.js';
import { EventModel } from '../../src/modules/events/event.model.js';
import { UserModel } from '../../src/modules/users/user.model.js';
import { createFixedClock } from '../../src/shared/clock.js';
import { connectToDatabase, disconnectFromDatabase } from '../../src/shared/db.js';
import type { UserRole } from '../../src/shared/middleware/auth.js';

const TEST_JWT_SECRET = 'audit-test-secret-with-at-least-32-chars!!';
const ALLOWED_ORIGIN = 'https://app.example.com';

interface AuditListBody {
  items: AdminBookingAuditRecord[];
  nextCursor: string | null;
  hasMore: boolean;
}

function signToken(userId: string, role: UserRole): string {
  return jwt.sign({ role }, TEST_JWT_SECRET, {
    algorithm: 'HS256',
    subject: userId,
    expiresIn: '1h',
  });
}

describe('Admin Booking Audit Log (GET /api/bookings/audit)', () => {
  let replSet: MongoMemoryReplSet;

  const buildTestApp = () => {
    const clock = createFixedClock('2026-12-12T10:00:00.000Z');
    const bookingRepository = new MongooseBookingRepository();
    const bookingService = new BookingService({ bookingRepository, clock });
    const bookingRouter = createBookingRouter({
      bookingService,
      jwtSecret: TEST_JWT_SECRET,
      corsOrigins: [ALLOWED_ORIGIN],
      clock,
    });

    return createApp({
      corsOrigins: [ALLOWED_ORIGIN],
      registerRoutes: (app) => {
        app.use('/api', bookingRouter);
      },
    });
  };

  beforeAll(async () => {
    replSet = await MongoMemoryReplSet.create({
      replSet: { count: 1, storageEngine: 'wiredTiger' },
    });
    await connectToDatabase(replSet.getUri(), { autoIndex: true });
    await Promise.all([
      UserModel.syncIndexes(),
      EventModel.syncIndexes(),
      BookingModel.syncIndexes(),
    ]);
  });

  afterAll(async () => {
    await disconnectFromDatabase();
    await replSet.stop();
  });

  beforeEach(async () => {
    await Promise.all([
      UserModel.deleteMany({}),
      EventModel.deleteMany({}),
      BookingModel.deleteMany({}),
    ]);
  });

  it('rejects non-admin users with 403 and returns enriched user + ticket audit records for admins', async () => {
    const app = buildTestApp();

    const [alice, bob, admin, event] = await Promise.all([
      UserModel.create({ email: 'alice@example.com', passwordHash: 'hash-1', role: 'user' }),
      UserModel.create({ email: 'bob@example.com', passwordHash: 'hash-2', role: 'user' }),
      UserModel.create({ email: 'admin@example.com', passwordHash: 'hash-3', role: 'admin' }),
      EventModel.create({
        code: 'AUDIT-2027',
        name: 'Audit Concert',
        venue: 'Grand Hall',
        category: 'concert',
        startsAt: new Date('2027-06-01T18:00:00.000Z'),
        price: 4500,
        totalSeats: 50,
        availableSeats: 47,
        isArchived: false,
        version: 1,
      }),
    ]);

    await BookingModel.create({
      userId: alice._id,
      eventId: event._id,
      eventSnapshot: {
        code: event.code,
        name: event.name,
        venue: event.venue,
        startsAt: event.startsAt,
      },
      tickets: 2,
      unitPrice: 4500,
      totalPrice: 9000,
      status: 'confirmed',
      bookedAt: new Date('2026-12-12T09:00:00.000Z'),
    });

    await BookingModel.create({
      userId: bob._id,
      eventId: event._id,
      eventSnapshot: {
        code: event.code,
        name: event.name,
        venue: event.venue,
        startsAt: event.startsAt,
      },
      tickets: 1,
      unitPrice: 4500,
      totalPrice: 4500,
      status: 'cancelled',
      bookedAt: new Date('2026-12-12T10:00:00.000Z'),
      cancelledAt: new Date('2026-12-12T10:30:00.000Z'),
    });

    const userRes = await request(app)
      .get('/api/bookings/audit')
      .set('Authorization', `Bearer ${signToken(alice._id.toString(), 'user')}`);
    expect(userRes.status).toBe(403);

    const page1Res = await request(app)
      .get('/api/bookings/audit?limit=1')
      .set('Authorization', `Bearer ${signToken(admin._id.toString(), 'admin')}`);
    expect(page1Res.status).toBe(200);
    const page1 = page1Res.body as AuditListBody;
    expect(page1.hasMore).toBe(true);
    expect(page1.nextCursor).toBeTruthy();
    expect(page1.items).toHaveLength(1);
    expect(page1.items[0]?.userEmail).toBe('bob@example.com');
    expect(page1.items[0]?.userRole).toBe('user');
    expect(page1.items[0]?.status).toBe('cancelled');

    const page2Res = await request(app)
      .get(`/api/bookings/audit?limit=1&cursor=${encodeURIComponent(page1.nextCursor ?? '')}`)
      .set('Authorization', `Bearer ${signToken(admin._id.toString(), 'admin')}`);
    expect(page2Res.status).toBe(200);
    const page2 = page2Res.body as AuditListBody;
    expect(page2.hasMore).toBe(false);
    expect(page2.items).toHaveLength(1);
    expect(page2.items[0]?.userEmail).toBe('alice@example.com');
    expect(page2.items[0]?.tickets).toBe(2);
    expect(page2.items[0]?.totalPrice).toBe(9000);

    const confirmedRes = await request(app)
      .get('/api/bookings/audit?status=confirmed')
      .set('Authorization', `Bearer ${signToken(admin._id.toString(), 'admin')}`);
    expect(confirmedRes.status).toBe(200);
    const confirmedBody = confirmedRes.body as AuditListBody;
    expect(confirmedBody.items).toHaveLength(1);
    expect(confirmedBody.items[0]?.userEmail).toBe('alice@example.com');
  });
});
